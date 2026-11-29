/**
 * 任务状态机（04 §3.6，T2/T3/T4/T5/T6）。
 *
 * 纯函数：(状态, 动作, 事实) → 新状态 | 拒绝码。不知道存储、不知道时间、不知道谁在调。
 *
 * ## 三件容易做错的事，这里都不做
 *
 * 1. **`ready` 不是状态。** 它不是存储态，是"依赖是否全部 done"派生出来的视图列（D1′）。
 *    存下来就要同步，同步就会漂移。
 * 2. **`cancelled` 不解除下游。** 任务被取消 ≠ 目标达成。只有 `done` 能解锁下游（T6）。
 * 3. **`done` 不是"队长觉得行"。** 必须有证据（EV4）且越界核对通过（T4）——
 *    缺证据就给 `TASK_NOT_READY`，不是"下次再说"。
 *
 * ## 一处对文档的澄清（04 §3.6 转移表没写全）
 *
 * 表里 `assign` 只列了 `planned → running`，但 `gate --fail--> running` 的结果写的是
 * "旧 attempt 结束，等新分配"。如果 assign 只能从 planned 发起，那句话就无路可走。
 * 所以这里把 **`assign` 也允许从 `running` 发起，前提是没有活跃 Attempt**：
 *  - 同一成员重做 → 新的一次 attempt（generation+1）；
 *  - 换人接手 → assignee 换成新成员。
 * 仍有活跃 Attempt 时再 assign 就是 T5（同一任务只能有一个活跃 Attempt）→ `ATTEMPT_STALE`。
 * 这条已经写回 04 §3.6，不是代码里的私货。
 */

import { fail, ok } from './result.js'

/** 存储态。`ready` / `blocked` 不在这里 —— 它们是派生的（D1′）。 */
export const TASK_STATUSES = Object.freeze(['planned', 'running', 'gate', 'done', 'cancelled'])

/** 终态：进去就出不来。 */
export const FINAL_STATUSES = Object.freeze(['done', 'cancelled'])

/**
 * 动作 → 允许的来源状态 / 目标状态。
 * 这是 T2 的唯一实现：表里没有的边一律 `INVALID_TRANSITION`。
 */
export const TRANSITIONS = Object.freeze({
  assign: Object.freeze({ from: Object.freeze(['planned', 'running']), to: 'running' }),
  submit: Object.freeze({ from: Object.freeze(['running']), to: 'gate' }),
  pass: Object.freeze({ from: Object.freeze(['gate']), to: 'done' }),
  fail: Object.freeze({ from: Object.freeze(['gate']), to: 'running' }),
  revoke: Object.freeze({ from: Object.freeze(['running']), to: 'planned' }),
  cancel: Object.freeze({ from: Object.freeze(['planned', 'running', 'gate']), to: 'cancelled' }),
})

/** @type {readonly string[]} */
export const ACTIONS = Object.freeze(Object.keys(TRANSITIONS))

/** @param {string} status */
export function isFinal(status) {
  return FINAL_STATUSES.includes(status)
}

/**
 * 这条边存在吗？（只看表，不看前置条件）
 * @param {string} status
 * @param {string} action
 */
export function canApply(status, action) {
  const rule = TRANSITIONS[action]
  return Boolean(rule) && rule.from.includes(status)
}

/**
 * 应用一个动作。
 *
 * @param {{ status: string, assignee?: string | null }} state 当前投影
 * @param {string} action
 * @param {{ depsReady?: boolean, assignee?: string, hasActiveAttempt?: boolean, evidence?: number, scopeOk?: boolean }} [facts]
 *   调度方（用例层）负责去查这些事实并传进来。状态机自己**不查库**，
 *   所以它能在守卫热路径上被调用，也能 100% 单测。
 * @returns {{ ok: true, status: string, assignee: string | null } | { ok: false, error: { code: string, message: string, retryable: boolean } }}
 */
export function applyAction(state, action, facts = {}) {
  const rule = TRANSITIONS[action]
  if (!rule) {
    return fail('INVALID_PAYLOAD', `unknown action "${action}"; expected one of: ${ACTIONS.join(', ')}`)
  }
  if (!canApply(state.status, action)) {
    return fail(
      'INVALID_TRANSITION',
      `cannot ${action} a task in "${state.status}"; this action is only allowed from: ${rule.from.join(' / ')}`,
    )
  }

  switch (action) {
    case 'assign': {
      if (facts.depsReady !== true) {
        // T6：只有 done 能解锁。message 指向真问题，不说"不能这么做"
        return fail('TASK_NOT_READY', 'dependencies are not all done yet; finish them first (see blockedTasks for who)', true)
      }
      if (!facts.assignee) {
        // T3：running 必须有 assignee，没有指派对象就不能进入 running
        return fail('INVALID_PAYLOAD', 'assign requires a memberId; a running task must have an assignee')
      }
      if (state.status === 'running' && facts.hasActiveAttempt === true) {
        // T5：同一任务只能有一个活跃 Attempt
        return fail('ATTEMPT_STALE', 'this task already has a live attempt; revoke it first or report through the queue')
      }
      return ok({ status: 'running', assignee: facts.assignee })
    }

    case 'submit': {
      if (facts.hasActiveAttempt !== true) {
        // 没有活跃 attempt 的 submit 是陈旧世代（T5）
        return fail('ATTEMPT_STALE', 'no live attempt for this task; it was probably revoked - ask the captain to reassign')
      }
      return ok({ status: 'gate', assignee: state.assignee ?? null })
    }

    case 'pass': {
      // EV4 是硬规则：没有证据的 done 一律不算完成
      if ((facts.evidence ?? 0) < 1) {
        return fail('TASK_NOT_READY', 'a task cannot be done without evidence; record it first (myteam_report)', true)
      }
      if (facts.scopeOk !== true) {
        // T4 / C24：核对没过就是越界，不给"没查也算过"的余地
        return fail('OUT_OF_SCOPE_WRITE', 'the out-of-scope check did not pass; resolve it with the LCA owner before closing')
      }
      return ok({ status: 'done', assignee: state.assignee ?? null })
    }

    case 'fail':
      // 旧 attempt 结束，任务留在 running（T3 要求 running 有 assignee，所以不清空）
      return ok({ status: 'running', assignee: state.assignee ?? null })

    case 'revoke':
      // 退回 planned 就必须清 assignee（T3：planned 必须没有）
      return ok({ status: 'planned', assignee: null })

    case 'cancel':
      // 终态，不解除下游；assignee 保留为历史，由事件记录负责讲故事
      return ok({ status: 'cancelled', assignee: state.assignee ?? null })

    default:
      // 表里加过但 switch 忘了加分支 —— 这是代码 bug，不是业务错误
      throw new Error(`transition table has "${action}" but applyAction does not handle it`)
  }
}

/**
 * T3 的落地检查。投影 fold 完一个任务后调用；不满足就是数据坏了，不是业务错误。
 * @param {{ status: string, assignee?: string | null }} state
 * @returns {{ ok: true } | { ok: false, error: { code: string, message: string, retryable: boolean } }}
 */
export function checkStateInvariants(state) {
  if (!TASK_STATUSES.includes(state.status)) {
    return fail('ENTITY_UNAVAILABLE', `task projection has an unknown status "${state.status}"; data is corrupted`)
  }
  const needsAssignee = state.status === 'running' || state.status === 'gate'
  if (needsAssignee && !state.assignee) {
    return fail('ENTITY_UNAVAILABLE', `a "${state.status}" task has no assignee; that state is not reachable through the machine`)
  }
  if (state.status === 'planned' && state.assignee) {
    return fail('ENTITY_UNAVAILABLE', 'a "planned" task has an assignee; revoke should have cleared it')
  }
  return { ok: true }
}

/**
 * 给看板用的派生视图：把存储态翻成五列（就绪/进行/待裁决/完成/取消）。
 * `ready` 需要依赖信息，所以由调用方先算好传进来（dag.readyTasks）。
 *
 * @param {{ status: string }} state
 * @param {boolean} isReady
 * @returns {'ready' | 'running' | 'gate' | 'done' | 'cancelled' | 'blocked'}
 */
export function viewColumn(state, isReady) {
  if (state.status === 'planned') return isReady ? 'ready' : 'blocked'
  return /** @type {any} */ (state.status)
}
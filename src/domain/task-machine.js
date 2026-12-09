/**
 * 任务状态机（04 §3.6，T2/T3/T4/T5/T6）—— 对齐 [contracts/01](../docs/contracts/01-事件目录.md)。
 *
 * 纯函数：(状态, 动作, 事实) → 新状态 | 拒绝码。不知道存储、不知道时间、不知道谁在调。
 *
 * ## 动作与事件一一对应（这是本文件最要紧的一条）
 *
 * 状态机的动作**不是**我发明的动词，而是事件目录里的那几条 `task.*`：
 *
 * | 动作 | 事件 | 状态效果 |
 * |---|---|---|
 * | `assign` | `task.assigned` | `planned → running` |
 * | `submit` | `task.submitted` | `running → gate` |
 * | `verdict` | `task.verdict` | `gate → gate`（pass/blocked）或 `gate → planned`（fail） |
 * | `complete` | `task.completed` | `gate → done` |
 * | `revoke` | `task.revoked` | `running → planned` |
 * | `cancel` | `task.cancelled` | 任意非终态 → `cancelled` |
 *
 * 第一版把 `verdict` 和 `complete` 揉成一个 `pass`（gate → done），
 * 结果是"裁决即完成"：目录里明明是两条事件，一次业务动作只能写一条（C3），
 * 于是要么丢裁决、要么丢完成。写投影时必然撞出来，所以在这里先拆开。
 *
 * ## 一处曾经定错、现在改回来的边
 *
 * 早先我让 `assign` 也能从 `running` 发起，理由是 04 表里 `gate --fail--> running`
 * 写着"等新分配"。这条路有两个问题：
 *
 *  - 目录 #17 明写 `fail → status='planned'`，而它是事件的唯一权威；
 *  - 更根本：`fail` 后若留在 `running`，就出现「有 assignee、无活跃 attempt」的状态——
 *    T3 允许它，但**没有任何一条边能描述它**，是个游魂。
 *
 * 现在 `fail` 回 `planned` 并清空 assignee（任务回池子），下一次 `assign` 开新 attempt。
 */

import { fail, ok } from '../kernel/result.js'

/** 存储态。`ready` / `blocked` 不在这里 —— 它们是派生的（D1′）。 */
export const TASK_STATUSES = Object.freeze(['planned', 'running', 'gate', 'done', 'cancelled'])

/** 终态：进去就出不来。 */
export const FINAL_STATUSES = Object.freeze(['done', 'cancelled'])

/** `task.verdict` 的三种结局（目录 #17）。`fail` 会改变状态，另两种不会。 */
export const VERDICT_OUTCOMES = Object.freeze(['pass', 'fail', 'blocked'])

/**
 * 审查结论（可选，目录 #17 的 `decision`）—— **对被审查对象**的判定，与 `outcome`（这个任务本身
 * 合不合格）正交。审查任务的产出是一份报告：报告合格（`outcome: 'pass'`）也可以写"AC-4 FAIL"。
 * Run 完成前用它判断"有没有哪次审查判了 fail"。
 */
export const VERDICT_DECISIONS = Object.freeze(['pass', 'fail'])

/**
 * 动作 → 允许的来源状态 / 目标状态。
 * 这是 T2 的唯一实现：表里没有的边一律 `INVALID_TRANSITION`。
 */
export const TRANSITIONS = Object.freeze({
  assign: Object.freeze({ from: Object.freeze(['planned']), to: 'running' }),
  submit: Object.freeze({ from: Object.freeze(['running']), to: 'gate' }),
  verdict: Object.freeze({ from: Object.freeze(['gate']), to: 'gate' }),
  complete: Object.freeze({ from: Object.freeze(['gate']), to: 'done' }),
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
 * @param {{ depsReady?: boolean, assignee?: string, hasActiveAttempt?: boolean, outcome?: string, hasPassVerdict?: boolean, evidence?: number, scopeOk?: boolean }} [facts]
 *   调度方（用例层）负责去查这些事实并传进来。状态机自己**不查库**，
 *   所以它能在守卫热路径上被调用，也能 100% 单测。
 * @returns {{ ok: true, value: { status: string, assignee: string | null } } | { ok: false, error: { code: string, message: string, retryable: boolean } }}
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
        // T6：只有 done 能解锁
        return fail('TASK_NOT_READY', 'dependencies are not all done yet; finish them first (see blockedTasks for who)', true)
      }
      if (!facts.assignee) {
        // T3：running 必须有 assignee
        return fail('INVALID_PAYLOAD', 'assign requires a memberId; a running task must have an assignee')
      }
      if (facts.hasActiveAttempt === true) {
        // T5：同一任务只能有一个活跃 Attempt
        return fail('ATTEMPT_STALE', 'this task already has a live attempt; revoke it before assigning again')
      }
      return ok({ status: 'running', assignee: facts.assignee })
    }

    case 'submit': {
      if (facts.hasActiveAttempt !== true) {
        return fail('ATTEMPT_STALE', 'no live attempt for this task; it was probably revoked - ask the captain to reassign')
      }
      return ok({ status: 'gate', assignee: state.assignee ?? null })
    }

    case 'verdict': {
      if (!VERDICT_OUTCOMES.includes(/** @type {string} */ (facts.outcome))) {
        return fail('INVALID_PAYLOAD', `verdict outcome must be one of: ${VERDICT_OUTCOMES.join(', ')}`)
      }
      // 目录 #17：只有 fail 改变状态；pass / blocked 留在 gate 等后续动作
      if (facts.outcome === 'fail') {
        return ok({ status: 'planned', assignee: null })
      }
      return ok({ status: 'gate', assignee: state.assignee ?? null })
    }

    case 'complete': {
      // T4 / EV4：完成不是"队长觉得行"，是"有裁决、有证据、核对过"
      if (facts.hasPassVerdict !== true) {
        return fail('TASK_NOT_READY', 'a task cannot be completed without a passing verdict; write one first', true)
      }
      if ((facts.evidence ?? 0) < 1) {
        return fail('TASK_NOT_READY', 'a task cannot be done without evidence; record it first (myteam_report)', true)
      }
      if (facts.scopeOk !== true) {
        return fail('OUT_OF_SCOPE_WRITE', 'the out-of-scope check did not pass; resolve it with the LCA owner before closing')
      }
      return ok({ status: 'done', assignee: state.assignee ?? null })
    }

    case 'revoke':
      // 退回 planned 就必须清 assignee（T3：planned 必须没有）
      return ok({ status: 'planned', assignee: null })

    case 'cancel':
      // 终态，不解除下游；assignee 保留为历史，由事件记录负责讲故事
      return ok({ status: 'cancelled', assignee: state.assignee ?? null })

    default:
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
    return fail('ENTITY_UNAVAILABLE', 'a "planned" task has an assignee; revoke or a failed verdict should have cleared it')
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
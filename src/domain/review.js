/**
 * 裁决与完成（F13 / F14）的规则 —— 纯函数。
 *
 * ## 裁决只能发生在 gate，而且一个 attempt 只能被裁一次
 *
 * `fail` 是把任务**放回池子**（`gate → planned`，assignee 清空），不是"再改改"；
 * 再改改意味着同一个 attempt 继续干，那样 `toSeq` 就不再有意义了。
 * 所以第二次裁决同一个 attempt 一律 `ATTEMPT_STALE`——它已经结束了。
 *
 * ## 完成的三个条件必须**分开报**，不能合成一句"还不满足"
 *
 * | 缺什么 | 码 | 谁该动 |
 * |---|---|---|
 * | 没有 pass 裁决 | `TASK_NOT_READY` | 队长 |
 * | 没有证据（EV4） | `TASK_NOT_READY` | 成员 |
 * | 越界核对没过（C24） | `OUT_OF_SCOPE_WRITE` | 队长看那次会话 |
 *
 * 合成一句"条件不满足"，三种情况的下一步完全不同，等于让人自己猜。
 *
 * ## `scopeOk` 是**入参**，不是这一层能算出来的
 *
 * 越界核对要读会话的变更集（P7 ChangeLog），那是批 6 的事。所以这里要求调用方
 * 显式给出结论：给 `false` 就拒，**不给就报错**——绝不默认 true。
 */

import { fail, ok } from '../kernel/result.js'
import { canApply } from './task-machine.js'
import { requireTask } from './task-plan.js'
import { ENTITY_STATE, listOf } from './projection/core.js'

export const VERDICT_OUTCOMES = Object.freeze(['pass', 'fail', 'blocked'])

/** @param {unknown} value */
const isNonEmptyString = (value) => typeof value === 'string' && value.trim() !== ''

/**
 * @param {import('./projection/core.js').Projection} projection
 * @param {{ taskId: string, attemptId: string, outcome: string, note: string }} spec
 * @returns {{ ok: true, value: { attemptId: string, outcome: string, note: string } } | { ok: false, error: { code: string, message: string, retryable: boolean } }}
 */
export function planVerdict(projection, spec) {
  if (!VERDICT_OUTCOMES.includes(spec.outcome)) {
    return fail('INVALID_PAYLOAD', `verdict outcome must be one of: ${VERDICT_OUTCOMES.join(', ')}`)
  }
  if (!isNonEmptyString(spec.note)) {
    // 模型里 Verdict.note 是必填：没有理由的驳回，成员不知道改什么
    return fail('INVALID_PAYLOAD', 'a verdict needs a note - "fail" without a reason leaves the member guessing')
  }

  const found = requireTask(projection, spec.taskId, 'task')
  if (!found.ok) return found
  const task = /** @type {any} */ (found).value

  if (!canApply(task.status, 'verdict')) {
    return fail(
      'INVALID_TRANSITION',
      `task "${spec.taskId}" is ${task.status}; only a task waiting at the gate can be judged`,
    )
  }

  const attempt = (task.attempts ?? []).find((item) => item.id === spec.attemptId)
  if (!attempt) {
    return fail('ATTEMPT_STALE', `no attempt "${spec.attemptId}" on task "${spec.taskId}"`)
  }
  if (attempt.outcome !== 'submitted') {
    return fail(
      'ATTEMPT_STALE',
      `attempt "${spec.attemptId}" is ${attempt.outcome ?? 'still running'}; there is nothing to judge yet`,
    )
  }
  const judged = (task.verdicts ?? []).some((verdict) => verdict.attemptId === spec.attemptId)
  if (judged) {
    return fail(
      'ATTEMPT_STALE',
      `attempt "${spec.attemptId}" has already been judged; a re-work is a new attempt, not a second verdict`,
    )
  }

  return ok({ attemptId: spec.attemptId, outcome: spec.outcome, note: spec.note.trim() })
}

/**
 * @param {import('./projection/core.js').Projection} projection
 * @param {{ taskId: string, attemptId: string, scopeOk: boolean }} spec
 * @returns {{ ok: true, value: { attemptId: string } } | { ok: false, error: { code: string, message: string, retryable: boolean } }}
 */
export function planCompletion(projection, spec) {
  if (typeof spec.scopeOk !== 'boolean') {
    // 不给结论 ≠ 结论是"没问题"。越界核对的结果由批 6 的守卫产出，这一层只收结论。
    return fail(
      'INVALID_PAYLOAD',
      'completing a task needs the out-of-scope result (scopeOk: boolean); ' +
        'the guard produces it, and this layer will not assume it passed (C24)',
    )
  }

  const found = requireTask(projection, spec.taskId, 'task')
  if (!found.ok) return found
  const task = /** @type {any} */ (found).value

  if (!canApply(task.status, 'complete')) {
    return fail(
      'INVALID_TRANSITION',
      `task "${spec.taskId}" is ${task.status}; only a task at the gate can be completed`,
    )
  }

  const attempt = (task.attempts ?? []).find((item) => item.id === spec.attemptId)
  if (!attempt || attempt.outcome !== 'submitted') {
    return fail(
      'ATTEMPT_STALE',
      `attempt "${spec.attemptId}" is not a submitted attempt on task "${spec.taskId}"; ` +
        'complete the attempt that was actually reviewed',
    )
  }

  const passed = (task.verdicts ?? []).some(
    (verdict) => verdict.attemptId === spec.attemptId && verdict.outcome === 'pass',
  )
  if (!passed) {
    return fail('TASK_NOT_READY', `attempt "${spec.attemptId}" has no pass verdict yet; the captain needs to judge it`)
  }

  const evidence = listOf(projection, 'evidence').filter(
    (record) => record.state === ENTITY_STATE.OK && record.data?.taskId === spec.taskId,
  ).length
  if (evidence === 0) {
    // EV4：done 而没有证据，等于"信我"。
    // 按**任务**数，与 fold 的 evidenceCountOf 一致——两处口径不同的话，
    // 会出现"用例层放行、fold 把它打成 unavailable"这种最难查的错。
    return fail('TASK_NOT_READY', 'a task cannot be completed without evidence (EV4); ask the member to record some')
  }

  if (spec.scopeOk !== true) {
    return fail(
      'OUT_OF_SCOPE_WRITE',
      `attempt "${spec.attemptId}" wrote outside its write set; ` +
        'the completion is refused and the change stays for the captain to inspect (C24/C26)',
    )
  }

  return ok({ attemptId: spec.attemptId })
}
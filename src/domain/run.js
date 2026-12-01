/**
 * Run 的状态机（04 §3.14 RN2）—— 只有这一处定义边。
 *
 * 四条边：planned → running → completed，planned / running → cancelled。
 * 终态没有出口；`updated` 不是状态变化，它只改条件 / 任务映射。
 */

import { fail } from '../kernel/result.js'

export const RUN_STATUSES = Object.freeze(['planned', 'running', 'completed', 'cancelled'])

export const RUN_TRANSITIONS = Object.freeze({
  start: Object.freeze({ from: Object.freeze(['planned']), to: 'running' }),
  complete: Object.freeze({ from: Object.freeze(['running']), to: 'completed' }),
  cancel: Object.freeze({ from: Object.freeze(['planned', 'running']), to: 'cancelled' }),
})

/**
 * @param {unknown} status
 * @param {unknown} action
 */
export function canApplyRun(status, action) {
  if (typeof status !== 'string' || typeof action !== 'string') return false
  const edge = RUN_TRANSITIONS[action]
  return Boolean(edge && edge.from.includes(status))
}

/**
 * @param {unknown} status
 * @param {unknown} action
 * @returns {{ ok: true, value: string } | { ok: false, error: { code: string, message: string, retryable: boolean } }}
 */
export function runTransition(status, action) {
  if (!canApplyRun(status, action)) {
    const edge = RUN_TRANSITIONS[action]
    return fail(
      'INVALID_TRANSITION',
      `run action "${String(action)}" is not allowed from "${String(status)}"; ` +
        `allowed from: ${edge?.from.join(' / ') ?? '(unknown action)'}`,
    )
  }
  return { ok: true, value: RUN_TRANSITIONS[action].to }
}
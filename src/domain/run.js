/**
 * Run 的状态机（04 §3.14 RN2）—— 只有这一处定义边。
 *
 * 四条边：planned → running → completed，planned / running → cancelled。
 * 终态没有出口；`updated` 不是状态变化，它只改条件 / 任务映射。
 */

import { fail, ok } from '../kernel/result.js'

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

/**
 * v1 的完成判定：**taskMap 里每个任务都 done**。
 *
 * `completionCondition` 仍是给人看的摘要，不解析（Q5 已于 2026-12-04 拍板：条件表达式等真有
 * workflow 定义再做）。所以这里刻意只依赖结构化的 taskMap——只要映射存在，判定就是可重复的；
 * 映射为空时拒绝"完成"，不许把空数组当成"所有任务都完成"。
 *
 * @param {{ taskMap?: readonly { taskIds?: readonly string[] }[] }} run
 * @param {(taskId: string) => string | null} statusOf 返回 null 表示任务不存在 / 不可读
 */
export function completionOf(run, statusOf) {
  const taskIds = [...new Set((run.taskMap ?? []).flatMap((entry) => entry.taskIds ?? []))]
  if (taskIds.length === 0) {
    return fail('RUN_NOT_READY', 'this run has no mapped tasks; refusing to complete an empty run')
  }
  for (const taskId of taskIds) {
    const status = statusOf(taskId)
    if (status !== 'done') {
      return fail(
        'RUN_NOT_READY',
        `task "${taskId}" is ${status ?? 'missing or unreadable'}; every mapped task must be done before the run can complete`,
      )
    }
  }
  return ok({ taskIds })
}
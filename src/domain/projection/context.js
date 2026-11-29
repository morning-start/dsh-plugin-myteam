/**
 * reducer 共用的判断 —— **跨实体的只读检查**住在这里。
 *
 * 为什么集中：`task.completed` 要数证据、`member.paused` 要查有没有活跃 attempt，
 * 这两件事都得看**别的实体**。把这类检查散进各个 reducer，谁都能顺手写一个新的，
 * 然后"一个 reducer 只改自己那份数据"这条边界就没了。
 *
 * 这些函数只**读** `ctx`，不写。写别处只能由 fold 主循环决定。
 * 失败结果一律走 `fail()` —— 手拼 `{ ok: false, error: ... }` 就是少写一个字段的开始。
 */

import { fail } from '../../kernel/result.js'
import { canApply, TRANSITIONS } from '../task-machine.js'
import { ENTITY_STATE } from './core.js'

/** @typedef {{ entities: Map<string, import('./core.js').EntityRecord> }} Ctx */

/** @param {string} message */
export const bad = (message) => fail('INVALID_PAYLOAD', message)

/**
 * 校验事件里的转移，并返回目标状态。
 * 边只有一处定义（task-machine 的 TRANSITIONS），这里只是使用它。
 * @param {{ status: string }} data
 * @param {string} action
 */
export function transition(data, action) {
  if (!canApply(data.status, action)) {
    return fail(
      'INVALID_TRANSITION',
      `event says ${action}, but the task is in "${data.status}"; ` +
        `this action is only allowed from: ${TRANSITIONS[action]?.from.join(' / ') ?? '(unknown)'}`,
    )
  }
  return { ok: true, value: TRANSITIONS[action].to }
}

/** @param {any} attempt */
export const attemptIsLive = (attempt) => attempt && attempt.outcome === undefined

/**
 * 成员身上还有没有可执行的 attempt（M4/K4 的 fold 侧核对）。
 * 判据用任务状态：`running` ⟺ 有一个还没收敛的 attempt。
 * @param {Ctx} ctx
 * @param {string} memberId
 */
export function hasLiveAttempt(ctx, memberId) {
  for (const record of ctx.entities.values()) {
    if (record.kind !== 'task' || record.state !== ENTITY_STATE.OK) continue
    const data = record.data
    if (data?.status !== 'running') continue
    if (data.assignee?.memberId === memberId) return true
  }
  return false
}

/**
 * 某个任务有几条证据（EV4 的 fold 侧核对）。
 * @param {Ctx} ctx
 * @param {string} taskId
 */
export function evidenceCountOf(ctx, taskId) {
  let count = 0
  for (const record of ctx.entities.values()) {
    if (record.kind !== 'evidence' || record.state !== ENTITY_STATE.OK) continue
    if (record.data?.taskId === taskId) count += 1
  }
  return count
}
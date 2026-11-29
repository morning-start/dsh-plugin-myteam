/**
 * 成员的**工作量**判据（M4 / K4）—— fold 与用例层共用同一份判断。
 *
 * 为什么单独一个文件：`member.paused/released` 的"有没有活跃 attempt"这件事，
 * 折事件的时候要查（历史是可能被手改的），聘任/释放的用例层也要查（用户点按钮的时候）。
 * 两处各写一遍，等于允许"按钮说能停、折进来却说非法"。
 *
 * 判据不是"这个成员有没有 Attempt 记录"，而是**有没有一个还没收敛的 attempt**：
 * 提交之后 attempt 就结束了（G6：提交后不再可执行），那时候暂停是合法的。
 */

import { ENTITY_STATE } from './projection/core.js'

/**
 * 这个成员手上有没有一个可执行的任务。
 * 判据用任务状态：`running` ⟺ 有一个还没收敛的 attempt。
 * @param {{ entities: Map<string, any> }} projection
 * @param {string} memberId
 * @returns {any | null} 那个任务的数据（有的话）
 */
export function liveAttemptTask(projection, memberId) {
  for (const record of projection.entities.values()) {
    if (record.kind !== 'task' || record.state !== ENTITY_STATE.OK) continue
    const data = record.data
    if (data?.status !== 'running') continue
    if (data.assignee?.memberId === memberId) return data
  }
  return null
}

/** @param {{ entities: Map<string, any> }} projection @param {string} memberId */
export function hasLiveAttempt(projection, memberId) {
  return liveAttemptTask(projection, memberId) !== null
}

/**
 * 这个**本体**手下还有几个活跃分身的（K3/K4）。
 * 分身的 `parentId` 指向本体；归档/释放本体之前必须先把它们收掉。
 * @param {{ entities: Map<string, any> }} projection
 * @param {string} memberId
 */
export function liveClonesOf(projection, memberId) {
  /** @type {any[]} */
  const clones = []
  for (const record of projection.entities.values()) {
    if (record.kind !== 'member' || record.state !== ENTITY_STATE.OK) continue
    const data = record.data
    if (data?.parentId !== memberId) continue
    if (data.status === 'active' || data.status === 'paused') clones.push(data)
  }
  return clones
}
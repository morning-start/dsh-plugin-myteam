import { applyEvent, ENTITY_STATE } from '../domain/projection/index.js'
import { fail, ok } from '../kernel/result.js'

/**
 * 用例层唯一的写入口：**先纯折一遍、确认能落再写**。
 *
 * 为什么不是「先写后折」：reducer 拒绝的事件一旦写进日志，历史就永久带着一条读不出来的记录
 * （旧用例层踩过；契约 C3 与「不猜」都要求坏事件不落盘）。折不过就返回失败，**一个字节都不写**。
 *
 * 实体被折成 UNAVAILABLE 也拒绝：那条事件会把实体打坏，不能落盘。
 *
 * @param {{ append: (event: any) => Promise<any> }} store
 */
export function createAppendOne(store) {
  /**
   * @param {import('../domain/projection/core.js').Projection} projection
   * @param {any} event
   */
  return async function appendOne(projection, event) {
    const checked = applyEvent(projection, event)
    if (!checked.ok) return checked
    const record = checked.value.entities.get(`${event.entity.kind}__${event.entity.id}`)
    if (record?.state === ENTITY_STATE.UNAVAILABLE) {
      return fail(record.reason.code, record.reason.message)
    }
    const written = await store.append(event)
    if (!written.ok) return written
    return ok({ event, projection: checked.value })
  }
}
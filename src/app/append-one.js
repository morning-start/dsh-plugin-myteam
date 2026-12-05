import { applyEvent } from '../domain/projection/index.js'
import { fail, ok } from '../kernel/result.js'

/**
 * 用例层唯一的写入口：**先写事件、再折投影**。
 *
 * 三份逐字相同的实现（member / task / team commands）收到这里；knowledge / run 的
 * `appendOne` 是「先折后写」的另一种语义，不合并——合并会改变"坏事件落不落盘"。
 *
 * 写成功但折叠失败 = 造事件的代码有 bug：返回 INTERNAL，并把原因说清楚（不静默）。
 *
 * @param {{ append: (event: any) => Promise<any> }} store
 */
export function createAppendOne(store) {
  /**
   * @param {import('../domain/projection/core.js').Projection} projection
   * @param {any} event
   */
  return async function appendOne(projection, event) {
    const written = await store.append(event)
    if (!written.ok) return written
    const next = applyEvent(projection, event)
    if (!next.ok) {
      return fail('INTERNAL', `the event just written cannot be folded: ${next.error.message}`)
    }
    return ok({ event, projection: next.value })
  }
}
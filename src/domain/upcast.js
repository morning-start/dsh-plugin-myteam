/**
 * 事件升级（04 E5 / G5）—— 纯函数，读的时候先过它。
 *
 * payload **只增不改**：老事件躺在库里，新代码读它。所以"读旧写新"必须经过一层显式升级，
 * 而不是在 fold 里到处 `if (event.schemaVersion < 2)`——那种写法三个月后就没人敢删了。
 *
 * 一条纪律：**升不上去就说升不上去**。不给默认值、不猜字段，
 * 让那个实体变成 `unavailable`（P4/契约 02 纪律 5：数据不可用时不许返回"看起来正常"的东西）。
 *
 * 现在只有 v1，所以这张表是空的——但它的形状已经定死，
 * 加 v2 时只需要往 `UPCASTS` 里加一步，不用碰 fold。
 */

import { fail, ok } from '../kernel/result.js'

/** 当前信封与 payload 版本。改形状时先加一步 upgrade，再改这个数。 */
export const CURRENT_EVENT_SCHEMA = 1

/**
 * 版本 n → n+1 的升级函数表。
 * 键是**源版本**，值是纯函数：拿到 v(n) 的事件，返回 v(n+1) 的事件。
 * @type {Map<number, (event: import('../kernel/types.js').EventRecord) => import('../kernel/types.js').EventRecord>}
 */
export const UPCASTS = new Map()

/**
 * 把一条事件升到当前版本。
 *
 * @param {import('../kernel/types.js').EventRecord} event
 * @returns {{ ok: true, value: import('../kernel/types.js').EventRecord } | { ok: false, error: { code: string, message: string, retryable: boolean } }}
 */
export function upcastEvent(event) {
  let current = event

  if (typeof current.schemaVersion !== 'number' || !Number.isInteger(current.schemaVersion) || current.schemaVersion < 1) {
    return fail('ENTITY_UNAVAILABLE', `event ${current.key} has an unusable schemaVersion: ${String(current.schemaVersion)}`)
  }

  if (current.schemaVersion > CURRENT_EVENT_SCHEMA) {
    return fail(
      'ENTITY_UNAVAILABLE',
      `event ${current.key} was written by schemaVersion ${current.schemaVersion}, but this build understands ` +
        `${CURRENT_EVENT_SCHEMA}; upgrade the plugin instead of guessing what the extra fields mean`,
    )
  }

  while (current.schemaVersion < CURRENT_EVENT_SCHEMA) {
    const step = UPCASTS.get(current.schemaVersion)
    if (!step) {
      return fail(
        'ENTITY_UNAVAILABLE',
        `event ${current.key} is schemaVersion ${current.schemaVersion} and no upgrade path to ` +
          `${CURRENT_EVENT_SCHEMA} is registered; the history cannot be read safely`,
      )
    }
    current = step(current)
    if (current.schemaVersion <= event.schemaVersion) {
      // 升级函数不推进版本 = 死循环的入口，宁可在这里炸掉
      throw new Error(`upcast step for v${event.schemaVersion} did not advance schemaVersion`)
    }
  }

  return ok(current)
}
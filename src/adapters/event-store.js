/**
 * P1 `EventStore` 的真实现 —— 盖在宿主的 `storageDomain` 上（D16/D18/D20）。
 *
 * ## 为什么这件事只有一个写入口
 *
 * 一次业务动作 = 一条事件 = 一次 `put`。没有第二次写，所以没有"崩在两次写之间"的窗口。
 * 这不是省事，这是 D18 的全部理由：把"半截状态"这个失败形态从设计里删掉，
 * 而不是在代码里到处 try/catch 地防它。
 *
 * ## 从探针（08）继承的三条硬事实
 *
 * | 事实 | 这里怎么应对 |
 * |---|---|
 * | F1 `per-record` key 必须 `^[a-zA-Z0-9_-]+$` | key 由 `events.createEvent` 算，写前再核一遍 |
 * | F2 宿主**只在加载时**校验，写入不校验 | `append` 之前自己 `validateEvent`，挡住"写得进、打不开" |
 * | U-5 崩溃会留下 `.{uuid}.tmp` | `scanAll` 过滤掉，`open` 时顺手清掉；不当坏记录 |
 *
 * ## 一件事故意没做
 *
 * `appendMany` **不是事务**（01 §3.3.1）。它先全量校验再逐条写：
 * 校验不过就一条都不写（fail closed）；写了一半失败就如实报告"写了几条"，
 * 上层按"整个域作废"处理。假装它能原子提交才是真正的坑。
 */

import { isTmpName } from './atomic.js'
import { createFileTable } from './file-table.js'
import { isKnownEventType, validateEvent } from '../domain/events.js'
import { sortEvents } from '../kernel/order.js'
import { fail, ok } from '../kernel/result.js'

/**
 * 域与表的名字。
 *
 * 域名换成 `myteam_events` 而不是 `myteam_data`：以后真换 SQLite（D21）时，
 * 名字里不该还带着"这是个 KV 域"的暗示。
 */
export const EVENTS_DOMAIN = 'myteam_events'
export const EVENTS_TABLE = 'events'

/**
 * 宿主的 open 规格。
 *
 * `layout: 'per-record'` 是一 key 一文件 —— 换来"单条写天然原子"，
 * 代价是事件多到几万条时 open 要逐文件加载。这就是 D21 那条阈值的来源，
 * 阈值不是拍的，是这一行规格的代价。
 *
 * ## `tables` 是**对象映射**，不是数组（这一条是真机教我的）
 *
 * 第一版写的是 `tables: ['events']`。替身照收，真宿主当场报
 * `invalid table name '0' in unit 'myteam_events'`——它把数组当 Map 迭代，
 * 于是"表名"变成了下标 `0`。沙盒里一启动就红，而单测全绿：
 * **替身比宿主宽容，就等于没测**。
 *
 * 现在 `test/fakes/kv.js` 的 `open()` 会像宿主一样拒绝数组形式，这个坑不会再回来。
 *
 * ## `valueSchema` 是什么
 *
 * 每个表都要一个 schema。我们**不在存储层校验事件**——校验在 `domain/events.js`
 * 的 `validateEvent` 里，那里有完整的语义（类型、动作、写入集）。所以这里给一个
 * **全放行**的 schema 对象（形状取自 08 的探针实测：`parse`/`safeParse`/`optional`）。
 */
export const PERMISSIVE_SCHEMA = Object.freeze({
  parse: (value) => value,
  safeParse: (value) => ({ success: true, data: value }),
  optional: () => PERMISSIVE_SCHEMA,
})

export const EVENTS_SPEC = Object.freeze({
  name: EVENTS_DOMAIN,
  version: 1,
  layout: 'per-record',
  tables: Object.freeze({ [EVENTS_TABLE]: Object.freeze({ valueSchema: PERMISSIVE_SCHEMA }) }),
})

/**
 * D21 的可观测阈值。到了就告警，**不自动换引擎**（换引擎是人的决定）。
 */
export const EVENT_COUNT_WARN = 30_000
export const OPEN_DURATION_WARN_MS = 1_500

/**
 * 窄表接口 —— 宿主 `KvTable` 的**唯一**依赖面（06 B1：宿主类型不越过端口）。
 *
 * 只有这四个方法。宿主若还有别的能力（update/deleteMany/size），我们不接：
 * 接了就说明适配器开始依赖宿主的具体实现，而 D20 还留着换 SQLite 的可能。
 *
 * @typedef {object} KvTable
 * @property {(key: string) => Promise<unknown>} get
 * @property {(key: string, value: unknown) => Promise<void>} put
 * @property {() => Promise<string[]>} keys
 * @property {(key: string) => Promise<unknown>} remove
 */

/**
 * 从存储域拿到事件表（宿主的 `Domain.table(name)`）。
 * @param {{ table: (name: string) => KvTable }} domain
 * @returns {KvTable}
 */
export function eventsTableOf(domain) {
  const table = domain.table(EVENTS_TABLE)
  if (!table) throw new Error(`storage domain did not provide a "${EVENTS_TABLE}" table`)
  return table
}

/**
 * 崩溃残留的临时文件。
 *
 * 两种形状都挡：`keys()` 可能报 `.{uuid}.tmp`，也可能报别的。
 * 我们**不知道**宿主的 `keys()` 到底报不报临时文件（U-9 未验），所以宽一点挡。
 * 宽一点是安全的：这些名字不可能是我们写的正经 key。
 *
 * @param {string} key
 */
export function isTmpArtifactKey(key) {
  return isTmpName(key) || key.endsWith('.tmp')
}

/**
 * 造一个事件存储。
 *
 * @param {KvTable} table 窄表接口
 * @param {{ onWarn?: (warning: { code: string, message: string, detail?: unknown }) => void, eventCountWarn?: number, openDurationWarnMs?: number }} [options]
 *   两个阈值可以覆盖，只为了能在用例里用很小的数验证告警确实会响 ——
 *   不能为了可测就把阈值写死成"测不了的常量"。
 * @returns {import('../ports/ports.js').EventStore & { cleanupTmp: () => Promise<number> }}
 */
export function createEventStore(table, options = {}) {
  const onWarn = options.onWarn ?? (() => {})
  const eventCountWarn = options.eventCountWarn ?? EVENT_COUNT_WARN
  const openDurationWarnMs = options.openDurationWarnMs ?? OPEN_DURATION_WARN_MS

  /** @param {import('../kernel/types.js').EventRecord} event */
  async function putOne(event) {
    try {
      await table.put(event.key, event)
    } catch (cause) {
      throw storeError('STORE_WRITE_FAILED', `could not write event ${event.key}`, cause)
    }
  }

  return {
    /**
     * 追加一条事件。校验不过就**一条都不写** —— 坏记录写进去，
     * 下次 open 就打不开域了（F2）。
     * @param {import('../kernel/types.js').EventRecord} event
     */
    async append(event) {
      const valid = validateEvent(event)
      if (!valid.ok) return valid
      try {
        await putOne(event)
      } catch (error) {
        return asResult(error)
      }
      return ok(undefined)
    },

    /**
     * 追加多条（导入/迁移用）。**不是事务**。
     * @param {readonly import('../kernel/types.js').EventRecord[]} events
     */
    async appendMany(events) {
      for (const event of events) {
        const valid = validateEvent(event)
        if (!valid.ok) {
          return fail(
            valid.error.code,
            `${valid.error.message} (appendMany wrote nothing: a partial import is worse than no import)`,
            valid.error.retryable,
          )
        }
      }

      let written = 0
      for (const event of events) {
        try {
          await putOne(event)
          written += 1
        } catch (error) {
          const mapped = asResult(error)
          return fail(
            mapped.error.code,
            `${mapped.error.message}; ${written} of ${events.length} events were already written, ` +
              'so this domain must be treated as invalid (import is not a transaction)',
            mapped.error.retryable,
          )
        }
      }
      return ok(undefined)
    },

    /**
     * 全量扫描，按 `orderKey` 排好（E3）。
     *
     * 一条坏记录就整次失败并指出是哪条 —— 不返回"看起来正常"的子集（P4/纪律 5）。
     */
    async scanAll() {
      const startedAt = Date.now()
      let keys
      try {
        keys = await table.keys()
      } catch (error) {
        return asResult(storeError('STORE_READ_FAILED', 'could not list event keys', error))
      }

      const realKeys = keys.filter((key) => !isTmpArtifactKey(key))
      /** @type {import('../kernel/types.js').EventRecord[]} */
      const events = []

      for (const key of realKeys) {
        let record
        try {
          record = await table.get(key)
        } catch (error) {
          return asResult(storeError('STORE_READ_FAILED', `could not read event ${key}`, error))
        }
        if (record === undefined) {
          // keys() 报了它，get 却拿不到：并发删除或读取不一致，报出来别猜
          return asResult(storeError('STORE_READ_FAILED', `event ${key} disappeared between keys() and get()`))
        }
        const valid = validateEvent(record)
        if (!valid.ok) {
          return asResult(
            storeError(
              'STORE_READ_FAILED',
              `event ${key} is not a valid envelope (${valid.error.message}); the domain needs human repair (C29)`,
            ),
          )
        }
        events.push(/** @type {import('../kernel/types.js').EventRecord} */ (record))
      }

      const durationMs = Date.now() - startedAt
      if (events.length > eventCountWarn) {
        onWarn({
          code: 'STORE_GROWING',
          message: `event count ${events.length} passed ${eventCountWarn}; open cost grows linearly from here (D21)`,
          detail: { eventCount: events.length, durationMs },
        })
      }
      if (durationMs > openDurationWarnMs) {
        onWarn({
          code: 'STORE_SLOW_OPEN',
          message: `scanAll took ${durationMs}ms, past the ${openDurationWarnMs}ms budget (D21)`,
          detail: { eventCount: events.length, durationMs },
        })
      }

      return ok(sortEvents(events))
    },

    /**
     * 清掉崩溃残留的临时文件计数。open 时调一次。
     * 删不掉不算错：残留名永远不会被 `scanAll` 命中。
     * @returns {Promise<number>}
     */
    async cleanupTmp() {
      let keys
      try {
        keys = await table.keys()
      } catch {
        return 0
      }
      let removed = 0
      for (const key of keys) {
        if (!isTmpArtifactKey(key)) continue
        try {
          await table.remove(key)
          removed += 1
        } catch {
          // 故意为空：见上面的注释
        }
      }
      return removed
    },
  }
}

/**
 * 打开事件域，得到 `{ store, domain, removedTmp }`。
 *
 * 域已被占用（另一个实例开着同一个 DSH_HOME，或同一个工作区的第二个实例）时，
 * 不给"打不开就崩"，而是 `PROJECT_WRITE_BLOCKED` —— 只读降级是一条设计好的路（D4/PJ2）。
 *
 * @param {{ open: (spec: object) => Promise<{ table: (name: string) => KvTable }> }} storageDomain
 * @param {{ onWarn?: (warning: { code: string, message: string, detail?: unknown }) => void }} [options]
 * @returns {Promise<{ ok: true, value: { store: ReturnType<typeof createEventStore>, domain: unknown, removedTmp: number } }
 *   | { ok: false, error: { code: string, message: string, retryable: boolean } }>}
 */
export async function openEventStore(storageDomain, options = {}) {
  let domain
  try {
    domain = await storageDomain.open(EVENTS_SPEC)
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause)
    if (/already open/i.test(message)) {
      return fail(
        'PROJECT_WRITE_BLOCKED',
        `the event domain "${EVENTS_DOMAIN}" is already open in this host; this instance stays read-only`,
      )
    }
    return asResult(storeError('STORE_READ_FAILED', `could not open the event domain: ${message}`, cause))
  }

  const store = createEventStore(eventsTableOf(domain), options)
  const removedTmp = await store.cleanupTmp()
  return ok({ store, domain, removedTmp })
}

/**
 * 打开**项目目录**里的事件日志（一个工作区一份）。
 *
 * 与 `openEventStore` 的区别只在表：这里是工作区 `.myteam/events/` 下的文件，
 * 宿主 profile 里那份共享域不再承载项目级运行态。
 *
 * @param {string} dir 事件目录（`<root>/.myteam/events`）
 * @param {{ onWarn?: (warning: { code: string, message: string, detail?: unknown }) => void }} [options]
 * @returns {Promise<{ ok: true, value: { store: ReturnType<typeof createEventStore>, domain: string, removedTmp: number } }
 *   | { ok: false, error: { code: string, message: string, retryable: boolean } }>}
 */
export async function openFileEventStore(dir, options = {}) {
  const store = createEventStore(createFileTable(dir), options)
  const removedTmp = await store.cleanupTmp()
  return ok({ store, domain: dir, removedTmp })
}

/**
 * 关闭事件域。
 *
 * 为什么要显式 close：宿主的域是**单开**的（08 §1）。不关就再 open 会撞
 * `already open`，那个实例就只能只读。会话结束、项目释放（D30 的空闲超时）都要走到这里。
 *
 * 关不掉用 `INTERNAL`：契约 02 里它专管"未分类异常"，而"关不掉的域"确实没有更准的码。
 *
 * @param {{ close?: () => Promise<void> | void }} domain
 * @returns {Promise<import('../kernel/result.js').Result<void>>}
 */
export async function closeEventStore(domain) {
  if (typeof domain?.close !== 'function') return ok(undefined)
  try {
    await domain.close()
  } catch (cause) {
    return fail('INTERNAL', `could not close the event domain: ${cause instanceof Error ? cause.message : String(cause)}`, true)
  }
  return ok(undefined)
}

/**
 * @param {string} code
 * @param {string} message
 * @param {unknown} [cause]
 */
function storeError(code, message, cause) {
  const error = Object.assign(new Error(message), { code, cause })
  return error
}

/** @param {unknown} error */
function asResult(error) {
  const withCode = /** @type {{ code?: string, message?: string }} */ (error)
  const code = withCode?.code
  if (code === 'STORE_WRITE_FAILED' || code === 'STORE_READ_FAILED') {
    return fail(code, withCode.message ?? code, true)
  }
  return fail('STORE_READ_FAILED', withCode?.message ?? String(error), true)
}

/**
 * 事件表里的类型必须都在目录里 —— 导出给测试与迁移脚本用。
 * @param {readonly import('../kernel/types.js').EventRecord[]} events
 * @returns {string[]} 未登记的类型
 */
export function unknownEventTypes(events) {
  return [...new Set(events.map((event) => event.type).filter((type) => !isKnownEventType(type)))]
}
/**
 * 运行时接线（D30 的 `ProjectRuntime` 最小版）：把"宿主服务"翻译成"我们的对象图"。
 *
 * ## 为什么它在 `adapters/` 而不是 `app/`
 *
 * 分层规则（`checks.json` 的 `arch:layers`）是"`layers[key]` 列出**谁可以 import 我**"：
 * `app` 的值是 `['adapters']`，意思是只有 adapters 能 import app。所以"同时要 adapter 和 app 的"
 * 这段接线只能住在 adapters 里。放进 app 会被门禁当场拦下——这不是风格，是方向。
 *
 * ## 它**不**做的事（诚实划界）
 *
 * - 不注册工具（批 8 的面板/RPC 才需要）
 * - 不建真会话（那是 `Agents`，要 `agents.create` 与 `sessions.fork`）
 * - 不订阅宿主事件：`refresh()` 是显式的，调用方在每次 myteam 动作之后叫它一次。
 *   原因是热路径上不许 scanAll（D9），而"什么时候变了"只有调用方知道。
 */

import { fail, ok } from '../kernel/result.js'
import { foldEvents } from '../domain/projection/index.js'
import { createToolGuard } from '../app/tool-guard.js'
import { closeEventStore, openEventStore } from './event-store.js'

/**
 * @param {{ storageDomain: { open: (spec: object) => Promise<{ table: (name: string) => any }> },
 *           onWarn?: (warning: { code: string, message: string, detail?: unknown }) => void }} deps
 */
export async function createRuntime(deps) {
  const opened = await openEventStore(deps.storageDomain, { onWarn: deps.onWarn })
  if (!opened.ok) return opened

  const { store, domain, removedTmp } = /** @type {any} */ (opened).value

  const folded = await foldFromStore(store)
  if (!folded.ok) {
    // 打不开就关掉，别让域卡在"已打开"上——宿主的域是单开的（08 §1）
    await closeEventStore(domain)
    return folded
  }

  const guard = createToolGuard({ projection: /** @type {any} */ (folded).value })

  return ok({
    store,
    domain,
    removedTmp,
    guard,
    /** 当前投影（调用方只读） */
    get projection() {
      return /** @type {any} */ (folded).value
    },
    /**
     * 重新扫一遍事件、重折、重建守卫索引。
     * **每次改了事件之后调它**；它不做缓存，也不做节流——节流是调用方的事。
     */
    async refresh() {
      const again = await foldFromStore(store)
      if (!again.ok) return again
      guard.refresh(/** @type {any} */ (again).value)
      return ok(again.value)
    },
    async dispose() {
      return closeEventStore(domain)
    },
  })
}

/**
 * @param {ReturnType<typeof import('./event-store.js').createEventStore>} store
 */
async function foldFromStore(store) {
  const scanned = await store.scanAll()
  if (!scanned.ok) return scanned
  const folded = foldEvents(/** @type {any} */ (scanned).value)
  if (!folded.ok) {
    return fail('STORE_READ_FAILED', `the event log cannot be folded: ${folded.error.message}`)
  }
  return folded
}
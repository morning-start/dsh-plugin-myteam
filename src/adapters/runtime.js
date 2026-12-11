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
import { sortEvents } from '../kernel/order.js'
import { foldEvents } from '../domain/projection/index.js'
import { validateProject, zoneMapOf } from '../domain/project.js'
import { createRoleRepository } from '../app/role-store.js'
import { createToolGuard } from '../app/tool-guard.js'
import { closeEventStore, openEventStore } from './event-store.js'
import { createDefinitionStore } from './definition-store.js'

/**
 * @param {{ storageDomain: { open: (spec: object) => Promise<{ table: (name: string) => any }> },
 *           root?: string,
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

  // 定义存储是**按项目根**的：角色、团队定义、project.json 都住在那个根下的文件里（D18）。
  // 一个进程里可能有多个会话、各自不同的根，所以这里按根缓存，而不是开机时绑死一个。
  /** @type {Map<string, any>} */
  const definitionsByRoot = new Map()
  /** @type {Map<string, any>} */
  const rolesByRoot = new Map()

  /** @param {string} root */
  function definitionsFor(root) {
    if (typeof root !== 'string' || root === '') return null
    if (!definitionsByRoot.has(root)) definitionsByRoot.set(root, createDefinitionStore(root))
    return definitionsByRoot.get(root)
  }

  /** @param {string} root */
  function rolesFor(root) {
    const definitions = definitionsFor(root)
    if (!definitions) return null
    if (!rolesByRoot.has(root)) rolesByRoot.set(root, createRoleRepository(definitions))
    return rolesByRoot.get(root)
  }

  // **必须跟着 refresh 走**：第一版这里直接闭包了 `folded`，于是 `refresh()` 重折了投影、
  // 重建了守卫索引，而 `runtime.projection` 永远还是开机那一刻的空投影。
  // 表现是"工具永远说你不是成员"——不报错，只是谁都不认识。
  let current = /** @type {any} */ (folded).value

  return ok({
    store,
    domain,
    removedTmp,
    guard,
    definitionsFor,
    rolesFor,
    /**
     * 读某个项目根下的 `project.json` 拿 zone 映射（D15）。**每次现读**，因为它是文件、
     * 可能被人改过；缓存住就等于让 zone 映射与人手里的文件漂移。
     *
     * 根由**调用方按会话**给出（`workingDirectory.get(session)`）。第一版在 `apply` 时用
     * `workingDirectory.defaultDirectory` 绑死了一个根，而那在真机里是
     * `<home>\.dsh\profiles\desktop`——部署级兜底，不是任何人的工作区。
     *
     * @param {string} root
     * @returns {Promise<{ ok: true, value: { zones: Record<string, readonly string[]> } } | { ok: false, error: object }>}
     */
    async zoneMap(root = /** @type {any} */ (deps).root) {
      const definitions = definitionsFor(root)
      if (!definitions) {
        return fail('PROJECT_NOT_INITIALIZED', 'no project root is known for this session, so project.json cannot be read')
      }
      let raw
      try {
        raw = await definitions.read('project.json')
      } catch (cause) {
        return fail(
          'PROJECT_NOT_INITIALIZED',
          `project.json could not be read under ${root}: ${cause instanceof Error ? cause.message : String(cause)}`,
        )
      }
      const checked = validateProject(raw)
      if (!checked.ok) return checked
      // `validateProject` 是**校验器**：成功时返回 `{ ok: true }`，不带值。
      // 所以这里传的是刚读到的那份 `raw`——别再想着从 `checked.value` 拿。
      return ok(zoneMapOf(raw))
    },
    /** 当前投影（调用方只读；refresh 之后才变） */
    get projection() {
      return current
    },
    /**
     * 最近的事件尾巴（审计页用）。**显式请求才读全量**：它不在任何热路径上，
     * 只在人打开审计页 / 发 `/myteam_panel` 时被调用一次。
     *
     * @param {number} limit
     * @returns {Promise<{ ok: true, value: Array<{ seq: number, type: string, at: number, actorKind: string | null, entityKind: string | null, entityId: string | null }> } | { ok: false, error: { code: string, message: string, retryable: boolean } }>}
     */
    async recentEvents(limit = 100) {
      const scanned = await store.scanAll()
      if (!scanned.ok) return scanned
      const events = sortEvents(/** @type {any} */ (scanned).value)
      const tail = events.slice(-Math.max(1, Math.floor(limit)))
      const offset = events.length - tail.length
      return ok(
        tail.map((event, index) => ({
          // 事件记录不一定带 seq（存储实现只保证顺序）；序号按**位置**给，保证审计表能对上。
          seq: event.seq ?? offset + index + 1,
          type: event.type,
          at: event.at,
          actorKind: event.actor?.kind ?? null,
          // 实体在 `entity: {kind, id}` 上（顶层 kind/id 从来是空的，审计页因此一直不知道一条事件动了谁）
          entityKind: event.entity?.kind ?? event.kind ?? null,
          entityId: event.entity?.id ?? event.id ?? null,
        })),
      )
    },
    /**
     * 原始事件（迁移检查用）。与 `recentEvents` 的区别：这里**不裁剪字段**，
     * 因为迁移要看 `schemaVersion`。同样只在显式请求时读全量（D9：热路径不许 scanAll）。
     *
     * @param {number} limit
     * @returns {Promise<{ ok: true, value: any[] } | { ok: false, error: { code: string, message: string, retryable: boolean } }>}
     */
    async rawEvents(limit = 100000) {
      const scanned = await store.scanAll()
      if (!scanned.ok) return scanned
      const events = sortEvents(/** @type {any} */ (scanned).value)
      const keep = Math.max(1, Math.floor(limit))
      return ok(events.slice(-keep))
    },
    /**
     * 重新扫一遍事件、重折、重建守卫索引。
     * **每次改了事件之后调它**；它不做缓存，也不做节流——节流是调用方的事。
     */
    async refresh() {
      const again = await foldFromStore(store)
      if (!again.ok) return again
      current = /** @type {any} */ (again).value
      guard.refresh(current)
      return ok(current)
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
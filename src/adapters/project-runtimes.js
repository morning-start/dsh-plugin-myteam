/**
 * 按**工作区**打开的 `ProjectRuntime`（D30）注册表。
 *
 * ## 为什么不是"进程一个 runtime"
 *
 * 旧实现开机就 `openEventStore(ctx.storageDomain)` 一次，事件域落在 profile 下，
 * 于是同一进程里两个工作区的会话折的是同一份事件——团队 / 任务 / 审计会串。
 * 这里改成：
 *
 * - 每个工作区根一份事件日志（`<root>/.myteam/events/`）；
 * - 一份投影、一份守卫、一份 `project.json` / `roles/`（都在 `<root>/.myteam/`）；
 * - 调用方用 `withRoot(root, fn)` 把一次工具 / 命令执行包进对应项目的上下文，
 *   工具代码继续写 `runtime.projection`，但拿到的是**当前工作区**的那份。
 *
 * 全局层（`<DSH_HOME>/myteam/global`）不在这里：它是定义，不是运行态。
 */

import { AsyncLocalStorage } from 'node:async_hooks'
import { copyFile, mkdir, readdir, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { fail, ok } from '../kernel/result.js'
import { sortEvents } from '../kernel/order.js'
import { emptyProjection, foldEvents } from '../domain/projection/index.js'
import { validateProject, zoneMapOf } from '../domain/project.js'
import { createRoleRepository } from '../app/role-store.js'
import { createToolGuard } from '../app/tool-guard.js'
import { openFileEventStore } from './event-store.js'
import { createDefinitionStore } from './definition-store.js'

export const PROJECT_DIR = '.myteam'
const LAYOUT_MARKER = '.layout.json'

/** @param {string} root */
export function projectDirOf(root) {
  return join(root, PROJECT_DIR)
}

/**
 * 把旧布局（`<root>/project.json`、`<root>/roles/`）复制进 `.myteam/`。
 * 只复制、不删除：旧文件留着，出问题还能对照；`.layout.json` 做 marker，只迁一次。
 * @param {string} root
 */
async function migrateLegacyLayout(root) {
  const dir = projectDirOf(root)
  const marker = join(dir, LAYOUT_MARKER)
  try {
    await stat(marker)
    return
  } catch {
    /* 没 marker，继续 */
  }
  await mkdir(dir, { recursive: true })
  const copies = []
  for (const name of ['project.json']) {
    const from = join(root, name)
    try {
      await stat(from)
      copies.push([from, join(dir, name)])
    } catch {
      /* 旧文件不存在 */
    }
  }
  try {
    const names = await readdir(join(root, 'roles'))
    await mkdir(join(dir, 'roles'), { recursive: true })
    for (const name of names) {
      if (!name.endsWith('.json')) continue
      copies.push([join(root, 'roles', name), join(dir, 'roles', name)])
    }
  } catch {
    /* 旧 roles 目录不存在 */
  }
  for (const [from, to] of copies) {
    try {
      await stat(to)
      continue
    } catch {
      /* 目标不存在才复制 */
    }
    await copyFile(from, to)
  }
  await writeFile(marker, JSON.stringify({ layout: '.myteam/v1', migratedAt: Date.now() }, null, 2), 'utf8')
}

/**
 * @param {{ onWarn?: (warning: { code: string, message: string, detail?: unknown }) => void }} [deps]
 */
export function createProjectRuntimes(deps = {}) {
  const onWarn = deps.onWarn ?? (() => {})
  /** @type {Map<string, { promise: Promise<any> | null, project: any }>} */
  const entries = new Map()
  /** @type {Map<string, any>} */
  const definitions = new Map()
  /** @type {Map<string, any>} */
  const roles = new Map()
  const als = new AsyncLocalStorage()

  /** @param {string} root */
  function definitionsFor(root) {
    if (typeof root !== 'string' || root === '') return null
    if (!definitions.has(root)) definitions.set(root, createDefinitionStore(projectDirOf(root)))
    return definitions.get(root)
  }

  /** @param {string} root */
  function rolesFor(root) {
    const store = definitionsFor(root)
    if (!store) return null
    if (!roles.has(root)) roles.set(root, createRoleRepository(store))
    return roles.get(root)
  }

  /** @param {string} root */
  async function ensure(root) {
    if (typeof root !== 'string' || root === '') {
      return fail('PROJECT_NOT_INITIALIZED', 'no working directory is known for this session, so the project cannot be opened')
    }
    let entry = entries.get(root)
    if (!entry) {
      entry = { promise: null, project: null }
      entries.set(root, entry)
    }
    if (entry.project) return ok(entry.project)
    if (!entry.promise) {
      entry.promise = (async () => {
        await migrateLegacyLayout(root)
        const opened = await openFileEventStore(join(projectDirOf(root), 'events'), { onWarn })
        if (!opened.ok) return opened
        const { store, domain, removedTmp } = /** @type {any} */ (opened).value
        const scanned = await store.scanAll()
        if (!scanned.ok) return scanned
        const folded = foldEvents(/** @type {any} */ (scanned).value)
        if (!folded.ok) {
          return fail('STORE_READ_FAILED', `the project event log cannot be folded: ${folded.error.message}`)
        }
        let current = /** @type {any} */ (folded).value
        const guard = createToolGuard({ projection: current })
        const project = {
          root,
          store,
          domain,
          removedTmp,
          guard,
          get projection() {
            return current
          },
          async zoneMap() {
            let raw
            try {
              raw = await definitionsFor(root).read('project.json')
            } catch (cause) {
              return fail(
                'PROJECT_NOT_INITIALIZED',
                `project.json could not be read under ${projectDirOf(root)}: ${cause instanceof Error ? cause.message : String(cause)}`,
              )
            }
            const checked = validateProject(raw)
            if (!checked.ok) return checked
            return ok(zoneMapOf(raw))
          },
          async recentEvents(limit = 100) {
            const again = await store.scanAll()
            if (!again.ok) return again
            const events = sortEvents(/** @type {any} */ (again).value)
            const tail = events.slice(-Math.max(1, Math.floor(limit)))
            const offset = events.length - tail.length
            return ok(
              tail.map((event, index) => ({
                seq: event.seq ?? offset + index + 1,
                type: event.type,
                at: event.at,
                actorKind: event.actor?.kind ?? null,
                // 事件里的实体在 `entity: {kind, id}` 上，不在顶层 `kind/id`——
                // 顶层那两个从来是空的，于是审计页一直不知道一条事件动了谁。
                entityKind: event.entity?.kind ?? event.kind ?? null,
                entityId: event.entity?.id ?? event.id ?? null,
              })),
            )
          },
          async rawEvents(limit = 100000) {
            const again = await store.scanAll()
            if (!again.ok) return again
            const events = sortEvents(/** @type {any} */ (again).value)
            return ok(events.slice(-Math.max(1, Math.floor(limit))))
          },
          async refresh() {
            const again = await store.scanAll()
            if (!again.ok) return again
            const foldedAgain = foldEvents(/** @type {any} */ (again).value)
            if (!foldedAgain.ok) return foldedAgain
            current = /** @type {any} */ (foldedAgain).value
            guard.refresh(current)
            return ok(current)
          },
          async dispose() {
            return ok(undefined)
          },
        }
        entry.project = project
        return ok(project)
      })()
    }
    return entry.promise
  }

  /** 当前 ALS 上下文里已经打开的项目（同步读，所以只能拿已加载的那份）。 */
  function current() {
    const store = als.getStore()
    if (!store) return null
    return entries.get(store.root)?.project ?? null
  }

  function requireCurrent() {
    const project = current()
    if (!project) {
      return fail('PROJECT_NOT_INITIALIZED', 'no project is active in this execution context; wrap the call with withRoot()')
    }
    return ok(project)
  }

  /** 事件存储的代理：写入 / 全量读都落到当前项目。 */
  const storeProxy = {
    async append(event) {
      const project = requireCurrent()
      if (!project.ok) return project
      return project.value.store.append(event)
    },
    async appendMany(events) {
      const project = requireCurrent()
      if (!project.ok) return project
      return project.value.store.appendMany(events)
    },
    async scanAll() {
      const project = requireCurrent()
      if (!project.ok) return project
      return project.value.store.scanAll()
    },
    async cleanupTmp() {
      const project = requireCurrent()
      if (!project.ok) return project
      return project.value.store.cleanupTmp()
    },
  }

  return {
    ensure,
    forRoot: ensure,
    /** 把一次执行绑到某个工作区；之后投影 / store / guard 都是它那一份。 */
    withRoot(root, fn) {
      return als.run({ root }, fn)
    },
    definitionsFor,
    rolesFor,
    /**
     * 宿主守卫只拿得到 execution（`agent.id`），拿不到我们的 ALS。
     * 所以这里用 `resolveRootSync` 现查会话的工作区，再落到那份项目上。
     * 项目还没打开时返回 undefined（放行）：打开发生在工具 / 面板那次执行之前。
     */
    guardFor(execution) {
      const root = deps.resolveRootSync?.(execution?.agent?.id ?? execution?.agentId ?? null) ?? null
      const project = root ? entries.get(root)?.project : current()
      if (!project || typeof project.guard !== 'function') return undefined
      return project.guard(execution)
    },
    /** 挂在函数上的三个方法（`tools.guard` 的契约）都按"当前上下文"转发。 */
    get guard() {
      const project = current()
      if (project) return project.guard
      const fallback = (execution) => this.guardFor(execution)
      fallback.refresh = (projection) => current()?.guard?.refresh?.(projection)
      fallback.violationsOf = (memberId) => current()?.guard?.violationsOf?.(memberId) ?? 0
      fallback.knownMembers = () => current()?.guard?.knownMembers?.() ?? []
      return fallback
    },
    get projection() {
      return current()?.projection ?? emptyProjection()
    },
    /** 当前执行绑定的工作区根（没有绑定时 null）。 */
    get currentRoot() {
      return als.getStore()?.root ?? null
    },
    store: storeProxy,
    async zoneMap(root) {
      if (typeof root === 'string' && root !== '') {
        const project = await ensure(root)
        if (!project.ok) return project
        return project.value.zoneMap()
      }
      const project = requireCurrent()
      if (!project.ok) return project
      return project.value.zoneMap()
    },
    async recentEvents(limit = 100) {
      const project = requireCurrent()
      if (!project.ok) return project
      return project.value.recentEvents(limit)
    },
    async rawEvents(limit = 100000) {
      const project = requireCurrent()
      if (!project.ok) return project
      return project.value.rawEvents(limit)
    },
    async refresh() {
      const project = requireCurrent()
      if (!project.ok) return project
      return project.value.refresh()
    },
    async dispose() {
      return ok(undefined)
    },
    /** 暴露给测试：打开过的工作区根。 */
    get roots() {
      return [...entries.keys()]
    },
  }
}
/**
 * `tools.guard` 的适配层（F15 的真实入口）。
 *
 * ## 契约（实测，不是猜）
 *
 * `cordis_inspect` 给出的签名：
 *
 * ```ts
 * guard(guard: (execution) => string | { reason, info? } | undefined): () => void
 * // execution = { callId, name, arguments, agent?, parent?, toolSet?, signal }
 * ```
 *
 * 返回 `undefined` = 放行；返回字符串或 `{reason}` = 拒绝。**单调**：一旦拒绝，这一批调用里不会翻案。
 *
 * ## 守卫真正难的地方：路径藏在各个工具的参数里
 *
 * 守卫拿到的是 `name` + 已经解析好的 `arguments`，**没有统一的"target path"字段**。
 * `write` 是 `{path}`，`edit` 也是 `{path}`，`move` 是 `{from, to}`…… 每个工具一套。
 *
 * 所以这里采取**保守扫描**：在参数里递归找已知的路径字段名，**全部**检查，任何一个越界就拒。
 * 少检查比多检查危险得多——漏掉的那个就是越界写入。
 *
 * ## 三条诚实的边界
 *
 * 1. **读与写都拦**：`READ_TOOLS`（read / glob / grep）按聘任时落的 `readSet` 判，
 * 2. **认不出的写工具不拦**。比如 `bash` 里 `rm x.ts`，参数里根本没有路径字段。
 *    这种靠事后核（F16）抓，因为那时能从会话变更集里看到结果。**守卫不是唯一防线，这是设计。**
 * 3. **不是成员就放行**（C30/D32）：`guard.check` 自己已经这么做，这里只负责把会话 id 递进去。
 */

import { createWriteGuard } from './write-guard.js'

/** 参数里可能装着写入目标的字段名。**宁可多查**。 */
export const PATH_KEYS = Object.freeze([
  'path',
  'file_path',
  'filePath',
  'filepath',
  'file',
  'target',
  'to',
  'dest',
  'destination',
  // move 的源端也是一次写（删除）
  'from',
  'source',
])

/** 有写意图的工具名。认不出的写工具会落到 F16 的事后核。 */
export const WRITE_TOOLS = Object.freeze(['write', 'edit', 'delete', 'remove', 'move', 'rename', 'create_file', 'write_file', 'apply_patch'])

/**
 * 读类工具（2026-12-05 起也拦）：读边界由聘任时落的 `readSet` 决定。
 * `glob` / `grep` 的模式串也拿去做匹配——保守做法：模式不在读集里就拒，宁可让人收窄模式。
 */
export const READ_TOOLS = Object.freeze(['read', 'glob', 'grep'])

/**
 * 在参数里递归收集路径。
 *
 * @param {unknown} args
 * @param {number} [depth]
 * @returns {string[]}
 */
export function collectPaths(args, depth = 0) {
  if (depth > 4 || args === null || args === undefined) return []
  if (Array.isArray(args)) return args.flatMap((item) => collectPaths(item, depth + 1))
  if (typeof args !== 'object') return []

  /** @type {string[]} */
  const out = []
  for (const [key, value] of Object.entries(/** @type {Record<string, unknown>} */ (args))) {
    if (typeof value === 'string') {
      // 只认白名单字段名：随便一个字符串就当路径，会把 normal 的参数当文件
      if (PATH_KEYS.includes(key) && value.trim() !== '') out.push(value)
      continue
    }
    if (value && typeof value === 'object') out.push(...collectPaths(value, depth + 1))
  }
  return out
}

/**
 * 造一个可以直接交给 `ctx.tools.guard(...)` 的函数。
 *
 * @param {{ projection: import('../domain/projection/core.js').Projection, clock?: { now: () => number } }} deps
 */
export function createToolGuard(deps) {
  const guard = createWriteGuard(deps)

  /**
   * @param {{ name?: string, arguments?: unknown, agent?: { id?: string }, parent?: unknown }} execution
   * @returns {{ reason: string, info: { name: string, code: string, reason?: string } } | undefined}
   */
  function toolGuard(execution) {
    const name = execution?.name
    if (typeof name !== 'string') return undefined

    const sessionId = execution?.agent?.id ?? null
    const sessionRef = sessionId ? { host: 'dsh', id: sessionId } : null

    if (READ_TOOLS.includes(name)) {
      const readPaths = collectPaths(execution.arguments)
      const pattern = /** @type {any} */ (execution.arguments)?.pattern
      if (typeof pattern === 'string' && pattern.trim() !== '') readPaths.push(pattern)
      for (const path of readPaths) {
        const decision = guard.checkRead(sessionRef, path)
        if (!decision.allowed) {
          return {
            reason: decision.reason ?? `reading ${path} is outside this member's read set`,
            info: { name: 'READ_OUT_OF_SCOPE', code: 'READ_OUT_OF_SCOPE', reason: decision.reason },
          }
        }
      }
      return undefined
    }

    if (!WRITE_TOOLS.includes(name)) return undefined

    const paths = collectPaths(execution.arguments)
    if (paths.length === 0) {
      // 没有可检的路径：不猜，放行，交给 F16。拦下来会让合法的写入也过不去。
      return undefined
    }

    for (const path of paths) {
      const decision = guard.check(sessionRef, path)
      if (!decision.allowed) {
        return {
          reason: decision.reason ?? `writing ${path} is outside this member's write set`,
          info: { name: 'OUT_OF_SCOPE_WRITE', code: 'OUT_OF_SCOPE_WRITE', reason: decision.reason },
        }
      }
    }
    return undefined
  }

  // 挂在函数上而不是改成返回对象：`ctx.tools.guard()` 要的就是一个函数
  toolGuard.refresh = (projection) => guard.refresh(projection)
  toolGuard.violationsOf = (memberId) => guard.violationsOf(memberId)
  toolGuard.knownMembers = () => guard.knownMembers()

  return toolGuard
}

export { createWriteGuard }
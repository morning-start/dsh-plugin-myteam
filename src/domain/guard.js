/**
 * 写文件守卫的**判定**（F15）—— 纯函数，热路径上不许查库。
 *
 * ## 三句话概括
 *
 * 1. **不是成员就放行**（C30）。这个插件只约束它自己任命的成员，不管别人的会话。
 *    反过来做（拦所有未知会话）会让装了插件的仓库里别的 agent 全写不了文件。
 * 2. **成员必须落在自己的写集里**，路径先归一化（与事后核共用 `scope.js` 的那一份）。
 * 3. **成员不许写 `.dsh-myteam/`**——那里是事件日志本身，让他写等于让他改自己的历史。
 *    注意这与事后核**相反**（那里豁免），因为两个时刻的风险不同，理由写在 C24 里。
 *
 * ## 这个计数不是判据
 *
 * 守卫被绕过就不计数（子会话、直接写盘、另一个工具）。所以这里的违规数只是
 * **面板上的即时提示**；真正的判据是事后核（F16）从会话变更集里数出来的。
 * 把两者混为一谈，会出现"守卫说 0 次、事后核说越界"时不知道该信谁。
 */

import { ENTITY_STATE, listOf } from './projection/core.js'
import { isPluginPath, normalizePath, pathAllowed } from './scope.js'
import { covers } from './writeset.js'

/**
 * 从投影建一个"会话 → 成员"的内存索引。运行时打开时建一次，任命/释放后重建（D30）。
 *
 * 只收**有会话绑定**的成员：没有会话就没有东西可以对应，硬塞一个空键会让
 * 所有 `sessionId === null` 的调用互相冒充。
 *
 * @param {import('./projection/core.js').Projection} projection
 * @returns {{ memberOf: (session: unknown) => any | null, rebuild: (projection: import('./projection/core.js').Projection) => void, size: () => number }}
 */
export function createMemberIndex(projection) {
  /** @type {Map<string, any>} */
  let bySession = new Map()

  /** @param {import('./projection/core.js').Projection} next */
  function rebuild(next) {
    const map = new Map()
    for (const record of listOf(next, 'member')) {
      if (record.state !== ENTITY_STATE.OK) continue
      const sessionId = record.data?.sessionRef?.id
      // 会话换绑时以最新绑定为准；同一个 id 两个成员是数据错误，但守卫不能因此崩
      if (typeof sessionId === 'string' && !map.has(sessionId)) {
        map.set(sessionId, {
          id: record.id,
          teamId: record.data.teamId,
          status: record.data.status,
          writeSet: record.data.writeSet ?? { zones: [], patterns: [] },
          // 读边界：老事件没带 readSet 的成员按"不限制"处理（兼容），不是按空集
          readSet: record.data.readSet ?? { patterns: [], wildcard: true },
        })
      }
    }
    bySession = map
  }

  rebuild(projection)

  return {
    /**
     * @param {unknown} session `{host, id}` 或裸的 id 字符串
     */
    memberOf(session) {
      const id = typeof session === 'string' ? session : /** @type {any} */ (session)?.id
      if (typeof id !== 'string') return null
      return bySession.get(id) ?? null
    },
    rebuild,
    size: () => bySession.size,
  }
}

/**
 * 守卫的判定本体。
 *
 * @param {any | null} member `createMemberIndex` 给出的成员，或 null（不是成员）
 * @param {unknown} rawPath 工具要写的路径
 * @returns {{ allowed: boolean, code?: string, path: string | null, reason?: string }}
 */
export function decideWrite(member, rawPath) {
  // C30：不是成员 → 放行。插件不管别人的会话。
  if (!member) return { allowed: true, path: null, reason: 'not a member: the guard only polices its own members (C30)' }

  const path = normalizePath(rawPath)
  if (path === null) {
    return {
      allowed: false,
      code: 'OUT_OF_SCOPE_WRITE',
      path: null,
      reason:
        `path "${String(rawPath)}" cannot be normalised (absolute, escapes the repository, or empty); ` +
        'the guard will not guess where it lands',
    }
  }

  if (isPluginPath(path)) {
    return {
      allowed: false,
      code: 'OUT_OF_SCOPE_WRITE',
      path,
      reason: `${path} is inside the plugin directory, which holds the event log; a member may not write it`,
    }
  }

  if (!pathAllowed(member.writeSet, path)) {
    const patterns = member.writeSet?.patterns ?? []
    return {
      allowed: false,
      code: 'OUT_OF_SCOPE_WRITE',
      path,
      reason: patterns.length === 0
        ? `member "${member.id}" is read-only: it may not write ${path}`
        : `${path} is outside member "${member.id}"'s write set (${patterns.join(', ')})`,
    }
  }

  return { allowed: true, path }
}

/**
 * 读守卫的判定（能力与责任边界解耦之后，读边界也要真的拦）。
 *
 * 与写守卫的差别：**读不拦插件目录**（成员读自己的日志没有破坏性），只拦"读集之外"。
 * `wildcard`（老成员 / 未指定读边界）= 不限制；「读集为空但非 wildcard」= 什么都读不到。
 *
 * @param {any | null} member
 * @param {unknown} rawPath
 * @returns {{ allowed: boolean, code?: string, path: string | null, reason?: string }}
 */
export function decideRead(member, rawPath) {
  if (!member) return { allowed: true, path: null, reason: 'not a member: the guard only polices its own members (C30)' }

  const readSet = member.readSet ?? { patterns: [], wildcard: true }
  if (readSet.wildcard) return { allowed: true, path: normalizePath(rawPath) }

  const path = normalizePath(rawPath)
  if (path === null) {
    return {
      allowed: false,
      code: 'READ_OUT_OF_SCOPE',
      path: null,
      reason: `path "${String(rawPath)}" cannot be normalised (absolute, escapes the repository, or empty)`,
    }
  }

  if (covers({ patterns: readSet.patterns }, path)) return { allowed: true, path }

  const patterns = readSet.patterns ?? []
  return {
    allowed: false,
    code: 'READ_OUT_OF_SCOPE',
    path,
    reason: patterns.length === 0
      ? `member "${member.id}" has no read set: it may not read ${path}`
      : `${path} is outside member "${member.id}"'s read set (${patterns.join(', ')})`,
  }
}
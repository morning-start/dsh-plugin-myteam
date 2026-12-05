/**
 * 写文件守卫的**用例层**（F15）。
 *
 * 与其它用例层不同，它**不写事件、不碰存储、全同步**——它在工具 dispatch 之前跑，
 * 每个写操作一次。所以它只持有两样内存里的东西：成员索引与违规计数。
 *
 * ## 计数是提示，不是判据
 *
 * 守卫可能被绕过（子会话、直接写盘、别的工具）。这里数出来的违规数只用于面板上的即时提示；
 * 真正的判据是完成时的事后核（F16），它从会话变更集里数。两处口径不同**是被允许的**，
 * 因为它们的证据来源不同；混用会让"守卫说 0、事后核说越界"时没人知道该信谁。
 *
 * ## 现在的边界（诚实记录）
 *
 * 没有会话绑定的成员**不在索引里**，于是守卫把他当"非成员"放行（C30）。
 * 批 7 接真会话之前，成员大多没有会话，所以这个守卫实际上只拦"有会话的成员"。
 * 这不是缺陷，是目前能诚实做到的极限：没有会话就没有"是谁在写"。
 */

import { createMemberIndex, decideRead, decideWrite } from '../domain/guard.js'

/**
 * @param {{ projection: import('../domain/projection/core.js').Projection, clock?: { now: () => number } }} deps
 */
export function createWriteGuard(deps) {
  const index = createMemberIndex(deps.projection)
  /** @type {Map<string, number>} */
  const counts = new Map()
  /** @type {{ at: number | null, memberId: string, sessionId: string | null, path: string | null, rawPath: unknown, reason: string }[]} */
  const recent = []
  const MAX_RECENT = 50

  return {
    /** 任命/释放/换绑之后重建索引；运行时开着的时候不能靠重新 fold */
    refresh(projection) {
      index.rebuild(projection)
    },

    /**
     * 读工具（read / glob / grep）dispatch 前调用。读越界不参与写违规计数。
     * @param {{ host?: string, id: string } | string | null} session
     * @param {unknown} rawPath
     */
    checkRead(session, rawPath) {
      return decideRead(index.memberOf(session), rawPath)
    },

    /**
     * 工具 dispatch 前调用。**同步**，因为它在热路径上。
     *
     * @param {{ host?: string, id: string } | string | null} session
     * @param {unknown} rawPath
     */
    check(session, rawPath) {
      const member = index.memberOf(session)
      const decision = decideWrite(member, rawPath)
      if (decision.allowed) return decision

      const sessionId = typeof session === 'string' ? session : (/** @type {any} */ (session)?.id ?? null)
      const memberId = member?.id ?? 'unknown'
      counts.set(memberId, (counts.get(memberId) ?? 0) + 1)

      recent.push({
        at: deps.clock ? deps.clock.now() : null,
        memberId,
        sessionId,
        path: decision.path,
        rawPath,
        reason: decision.reason ?? '',
      })
      if (recent.length > MAX_RECENT) recent.shift()

      return decision
    },

    /** 某个成员被拦过几次（面板显示用） */
    violationsOf(memberId) {
      return counts.get(memberId) ?? 0
    },

    /** 最近的拦截记录，新的在后 */
    recentViolations() {
      return [...recent]
    },

    /** 索引里有多少个可识别的成员会话 */
    knownMembers() {
      return index.size()
    },
  }
}
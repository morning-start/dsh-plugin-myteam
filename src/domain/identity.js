/**
 * 主体解析（C6 / C30 / D32）—— 纯函数：**会话 id → 这个会话是谁**。
 *
 * 这是所有工具的第一句。写错它的后果不是报错，是**静默地认错人**：
 * 成员的命令被当成别人的、队长被当成路人、或者守卫放行了一个本该拦住的会话。
 *
 * 三条规则：
 *
 * | 会话是谁 | 判定 | 用法 |
 * |---|---|---|
 * | 队长 | 某个 active 团队的 `captain.sessionId` 等于它 | 能派活、能裁决 |
 * | 成员 | 某个 active 成员的 `sessionRef.id` 等于它 | 只能投命令与证据 |
 * | 都不是 | 人类会话 / 别的插件 / 陌生会话 | **放行**（C30），不拦 |
 *
 * **都命中的时候队长优先**：同一个会话既当队长又当成员，是某个环节写错了数据，
 * 而"按队长处理"至少让人看见他能干队长的事；按成员处理会让他莫名其妙失去权限，
 * 那种故障更难查。
 *
 * 为什么"都不是"不报错：`tools.guard` 与成员工具是**全局**生效的，人类会话也会过。
 * 在这里抛 `NO_BINDING`，等于插件第一次真机就把用户自己拦在门外（C30/D32）。
 */

import { ENTITY_STATE, listOf } from './projection/core.js'

/**
 * @param {import('./projection/core.js').Projection} projection
 * @param {{ host?: string, id: string } | string | null | undefined} session
 * @returns {
 *   | { kind: 'captain', teamId: string, session: { host: string, id: string }, generation: number }
 *   | { kind: 'member', teamId: string, memberId: string, session: { host: string, id: string } }
 *   | null
 * }
 */
export function resolvePrincipal(projection, session) {
  const id = typeof session === 'string' ? session : session?.id
  if (typeof id !== 'string' || id === '') return null
  const host = (typeof session === 'object' && session?.host) || 'dsh'

  // 队长优先（见文件头：两个都命中说明数据错了，按权限更全的那个处理）
  for (const record of listOf(projection, 'team')) {
    if (record.state !== ENTITY_STATE.OK) continue
    const team = record.data
    if (team.status !== 'active') continue
    if (team.captain?.sessionId !== id) continue
    if (team.captain.status !== 'active') continue
    return {
      kind: 'captain',
      teamId: team.id,
      session: { host: team.captain.host ?? host, id },
      generation: team.captain.generation,
    }
  }

  for (const record of listOf(projection, 'member')) {
    if (record.state !== ENTITY_STATE.OK) continue
    const member = record.data
    if (member.status !== 'active') continue
    if (member.sessionRef?.id !== id) continue
    const team = projection.entities.get(`team__${member.teamId}`)
    // 团队散了，成员也就不再是这个会话的身份了
    if (!team || team.state !== ENTITY_STATE.OK || team.data?.status !== 'active') continue
    return {
      kind: 'member',
      teamId: member.teamId,
      memberId: member.id,
      session: { host: member.sessionRef.host ?? host, id },
    }
  }

  return null
}
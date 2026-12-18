/**
 * 工具层共用的小件：成功 / 失败的文本块与角色解析。
 * 每个领域的工具都从这里拿，不各自复制一份——共享执行规则只有一份。
 */

/** 文本块，`render` 用它把结果变成模型看得见的东西 */
export const text = (value) => [{ type: 'text', text: value }]

/**
 * 统一的失败出口：**不抛**，返回一个带码的值。
 * @param {string} code @param {string} message
 */
export const failure = (code, message) => ({ ok: false, code, message })

/**
 * 消息工具的共用件（成员与队长两侧都用这一份）：
 * 收件人会话解析、**尽力投递**、消息行格式。三件事都不该有两份实现——
 * 两份就会有一份忘记"送不到只降级、不改写事实"。
 */
import { ENTITY_STATE } from '../../domain/projection/index.js'
import { CAPTAIN_ADDRESS } from '../../domain/projection/message.js'

/** 一条消息在回话里的样子：短、带方向、带类型。 */
export function messageLine(message) {
  const task = message.taskId ? ` · ${message.taskId}` : ''
  return `[${message.kind}] ${message.from} → ${message.to}${task}：${message.body}`
}

/**
 * 收件人的会话 id：队长取 `team.captain.sessionId`，成员取 `member.sessionRef.id`。
 * 没有会话就返回 null——**投递不到不等于消息没发出去**，调用方据此只降级文案。
 * @param {import('../../domain/projection/core.js').Projection} projection
 * @param {string} teamId
 * @param {string} to
 */
export function recipientSessionOf(projection, teamId, to) {
  if (to === CAPTAIN_ADDRESS) {
    const team = projection.entities.get(`team__${teamId}`)
    const id = team?.state === ENTITY_STATE.OK ? team.data?.captain?.sessionId : null
    return typeof id === 'string' ? id : null
  }
  const member = projection.entities.get(`member__${to}`)
  const id = member?.state === ENTITY_STATE.OK ? member.data?.sessionRef?.id : null
  return typeof id === 'string' ? id : null
}

/**
 * 尝试把消息送进对方会话。**不抛、不阻断业务**：失败只变成一句文案。
 * 消息已经在收件箱里了，送不到只说明"对方下一次醒来才会看见"。
 * @param {{ agents?: { deliver?: Function } }} deps
 * @param {{ from: string | null, toSession: string | null, message: any }} spec
 * @returns {Promise<{ delivered: boolean, reason: string | null }>}
 */
export async function tryDeliverMessage(deps, spec) {
  if (typeof spec.toSession !== 'string' || spec.toSession === '') {
    return { delivered: false, reason: '对方当前没有会话（空闲成员会被宿主卸载），消息留在收件箱里' }
  }
  if (!deps.agents || typeof deps.agents.deliver !== 'function') {
    return { delivered: false, reason: '这个运行环境没有接投递通道，消息留在收件箱里' }
  }
  const sent = await deps.agents.deliver({
    from: spec.from,
    to: spec.toSession,
    text: `【团队消息 · ${spec.message.kind}】来自 ${spec.message.from}：${spec.message.body}`,
  })
  if (sent?.ok) return { delivered: true, reason: null }
  return { delivered: false, reason: `${sent?.error?.message ?? '投递失败'}（消息留在收件箱里）` }
}

/**
 * 角色定义按 TM1 解析：项目库优先，项目里没有就回退到全局库（内置角色在那里）。
 * 返回 repository.read 的形状；没有角色库时返回 null。失败**不在这里吞**，交回调用方决定。
 * @param {{ runtime: { rolesFor: (root: string) => any }, globalRoles?: () => any }} deps
 * @param {string | null} root
 * @param {string} roleId
 */
export async function loadRole(deps, root, roleId) {
  const roles = deps.runtime.rolesFor(root)
  let loaded = roles ? await roles.read(roleId) : null
  if (loaded && !loaded.ok && loaded.error?.code === 'NOT_FOUND' && deps.globalRoles) {
    const globalRoles = deps.globalRoles()
    if (globalRoles) loaded = await globalRoles.read(roleId)
  }
  return loaded
}

/**
 * 把角色定义压成 spawn / 聘任要的形状（只带注入需要的三样）。
 * @param {any} loaded `loadRole` 的返回，或 null
 */
export function roleForSpawn(loaded) {
  return loaded?.ok
    ? {
        id: loaded.value.id,
        profile: loaded.value.profile,
        toolPolicy: loaded.value.capability?.toolPolicy ?? { allow: [], deny: [] },
      }
    : null
}

/**
 * @param {{ runtime: { refresh: () => Promise<any>, projection: any },
 *           member: { report: Function, recordEvidence: Function },
 *           knowledge: { proposeKnowledge: Function },
 *           teams?: { cloneSelf: Function },
 *           agents?: { spawn: Function, release?: Function },
 *           ids?: { next: (kind: string) => string },
 *           rootOf?: (sessionId: string) => Promise<string | null>,
 *           globalRoles?: () => any }} deps
 */

/**
 * 消息的用例层（契约 01 #36）。
 *
 * 这里只回答三件事：**谁能发给谁、目标在不在、写哪一条事件**。
 * 形状（kind / 正文长度 / 不能发给自己）在 reducer 里判——不重复第二遍，
 * 否则同一个错误会有两个发现点、两种报错。
 *
 * 与 `command.reported` 的区别：那是"向队长报告、进队列等 drain"；
 * 这是**点对点**的一句话，收件人自己从收件箱里读，不经过队列，也不需要队长转述。
 */

import { fail, ok } from '../kernel/result.js'
import { createEvent } from '../domain/events.js'
import { ENTITY_STATE } from '../domain/projection/index.js'
import { CAPTAIN_ADDRESS, MESSAGE_KINDS } from '../domain/projection/message.js'
import { createAppendOne } from './append-one.js'

/** 收件箱一次最多回多少条。它只是"别把整段历史塞回模型"，不是业务上限。 */
export const INBOX_DEFAULT_LIMIT = 20
export const INBOX_MAX_LIMIT = 100

/**
 * @param {{ store: import('../ports/ports.js').EventStore, ids: { next: (prefix: string) => string }, clock: { now: () => number } }} deps
 */
export function createMessageCommands(deps) {
  const appendOne = createAppendOne(deps.store)

  /** @param {any} actor */
  function requirePrincipal(actor) {
    if (actor?.kind !== 'member' && actor?.kind !== 'captain') {
      return fail('FORBIDDEN', 'only a member or the captain sends team messages; a human talks to the session, not to the roster')
    }
    return ok(undefined)
  }

  /** 我在收件箱里的地址：成员用 memberId，队长用 `'captain'`。 */
  function addressOf(actor) {
    return actor.kind === 'member' ? actor.memberId : CAPTAIN_ADDRESS
  }

  /**
   * 收件人必须**同团队**且可读。不做"先存下、以后也许有人收"——那会让收件箱里
   * 出现永远没人能读的消息，而面板读不出来的东西等于没写。
   *
   * @param {import('../domain/projection/core.js').Projection} projection
   * @param {any} actor
   * @param {string} to
   */
  function requireRecipient(projection, actor, to) {
    if (to === CAPTAIN_ADDRESS) {
      if (actor.kind === 'captain') {
        return fail('FORBIDDEN', 'the captain cannot address itself; give a member id')
      }
      const team = projection.entities.get(`team__${actor.teamId}`)
      if (!team || team.state !== ENTITY_STATE.OK) {
        return fail('NOT_FOUND', `team "${actor.teamId}" does not exist or cannot be read`)
      }
      return ok(undefined)
    }

    const record = projection.entities.get(`member__${to}`)
    if (!record || record.state !== ENTITY_STATE.OK) {
      return fail('NOT_FOUND', `member "${to}" does not exist or cannot be read`)
    }
    if (record.data.teamId !== actor.teamId) {
      // 消息是**团队内**的；跨队要说事，走人类或另建团队。放行会变成一条读不出来的影子通道。
      return fail('FORBIDDEN', `member "${to}" belongs to another team; a team message stays inside one team`)
    }
    if (record.data.status !== 'active') {
      return fail('MEMBER_NOT_ACTIVE', `member "${to}" is ${record.data.status}; it will not read the inbox until it is active again`)
    }
    return ok(undefined)
  }

  /** @param {import('../domain/projection/core.js').Projection} projection @param {unknown} taskId */
  function requireTask(projection, taskId) {
    if (taskId === undefined || taskId === null) return ok(undefined)
    if (typeof taskId !== 'string') return fail('INVALID_PAYLOAD', 'taskId must be a string when given')
    const record = projection.entities.get(`task__${taskId}`)
    if (!record || record.state !== ENTITY_STATE.OK) {
      // 不做"存一个指不到的引用"：消息里挂着的任务必须是此刻真的存在的那个。
      return fail('NOT_FOUND', `task "${taskId}" does not exist or cannot be read`)
    }
    return ok(undefined)
  }

  /**
   * 从投影里挑出**我的**消息。只读，不写事件。
   * @param {import('../domain/projection/core.js').Projection} projection
   * @param {any} actor
   * @param {(message: any) => boolean} match
   * @param {number | undefined} limit
   */
  function pick(projection, actor, match, limit) {
    const cap = Math.min(Math.max(Number.isInteger(limit) && limit > 0 ? limit : INBOX_DEFAULT_LIMIT, 1), INBOX_MAX_LIMIT)
    return [...projection.entities.values()]
      .filter((record) => record.kind === 'message' && record.state === ENTITY_STATE.OK)
      .map((record) => record.data)
      .filter((message) => message.teamId === actor.teamId && match(message))
      // 新的在前；同一毫秒按 id 倒序，保证两次读的顺序一样（面板不能跳）
      .sort((left, right) => (right.at - left.at) || (left.id < right.id ? 1 : left.id > right.id ? -1 : 0))
      .slice(0, cap)
  }

  return {
    /**
     * 发一条消息：写一条 `message.sent`，返回新投影。
     * **投递不在这一层**（要看会话活没活，那是适配器的事）。
     *
     * @param {import('../domain/projection/core.js').Projection} projection
     * @param {any} actor
     * @param {{ to: string, kind: string, body: string, taskId?: string | null, messageId?: string }} input
     */
    async sendMessage(projection, actor, input) {
      const authorized = requirePrincipal(actor)
      if (!authorized.ok) return authorized
      if (typeof input?.to !== 'string' || input.to.trim() === '') {
        return fail('INVALID_PAYLOAD', 'a message needs a recipient: a member id, or "captain"')
      }
      const to = input.to.trim()
      if (!MESSAGE_KINDS.includes(input?.kind)) {
        return fail('INVALID_PAYLOAD', `message kind must be one of: ${MESSAGE_KINDS.join(', ')}`)
      }
      const recipient = requireRecipient(projection, actor, to)
      if (!recipient.ok) return recipient
      const task = requireTask(projection, input?.taskId)
      if (!task.ok) return task

      const messageId = input.messageId ?? deps.ids.next('message')
      const event = createEvent({
        type: 'message.sent',
        actor,
        at: deps.clock.now(),
        entity: { kind: 'message', id: messageId },
        revision: 1,
        payload: {
          to,
          kind: input.kind,
          body: input.body,
          ...(typeof input.taskId === 'string' ? { taskId: input.taskId } : {}),
        },
      })
      const written = await appendOne(projection, event)
      if (!written.ok) return written
      const stored = /** @type {any} */ (written).value.projection.entities.get(`message__${messageId}`)
      return ok({ messageId, message: stored?.data ?? null, projection: /** @type {any} */ (written).value.projection })
    },

    /**
     * 我的收件箱（只读）。
     * @param {import('../domain/projection/core.js').Projection} projection
     * @param {any} actor
     * @param {{ limit?: number }} [options]
     */
    inbox(projection, actor, options = {}) {
      const authorized = requirePrincipal(actor)
      if (!authorized.ok) return authorized
      const me = addressOf(actor)
      return ok({ address: me, messages: pick(projection, actor, (message) => message.to === me, options.limit) })
    },

    /**
     * 我发出去的消息（只读）。队长用它复盘"我到底交代过什么"。
     * @param {import('../domain/projection/core.js').Projection} projection
     * @param {any} actor
     * @param {{ limit?: number }} [options]
     */
    sentBy(projection, actor, options = {}) {
      const authorized = requirePrincipal(actor)
      if (!authorized.ok) return authorized
      const me = addressOf(actor)
      return ok({ address: me, messages: pick(projection, actor, (message) => message.from === me, options.limit) })
    },
  }
}
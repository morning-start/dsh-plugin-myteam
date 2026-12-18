/**
 * 队长侧的消息工具（2 个）：`myteam_message` / `myteam_messages`。
 *
 * 成员那一对（`myteam_tell` / `myteam_inbox`）住在 `member.js`——成员工具都在那里，
 * 而两个作用域的收件箱**必须不同名**：成员 setup 会 `deny` 掉队长工具名，
 * 同名会把成员自己的收件箱摘掉（`test/member-setup.test.js` 钉过同一类坑）。
 *
 * 共享件（收件人会话解析、投递、消息行格式）在 `shared.js`，成员侧用的是同一份。
 */

import { MESSAGE_KINDS } from '../../domain/projection/message.js'
import { messageLine, recipientSessionOf, tryDeliverMessage } from './shared.js'

export function createCaptainMessageTools(ctx) {
  const { build, deps } = ctx

  const messageTool = build({
    name: 'myteam_message',
    description:
      'Send one directed message to a member of your team. Use it when a member needs one fact now and you do not ' +
      'want to open a task for it; the message is stored first, then delivery is attempted.',
    parameters: {
      type: 'object',
      properties: {
        to: { type: 'string', description: 'a member id in your team' },
        kind: { type: 'string', enum: [...MESSAGE_KINDS], description: 'what this message is for' },
        body: { type: 'string', description: 'one or two sentences' },
        taskId: { type: 'string', description: 'optional: the task this message is about' },
      },
      required: ['to', 'kind', 'body'],
    },
    async run(args, actor) {
      const result = await deps.messages.sendMessage(deps.runtime.projection, actor, {
        to: args.to,
        kind: args.kind,
        body: args.body,
        ...(typeof args.taskId === 'string' ? { taskId: args.taskId } : {}),
      })
      if (!result.ok) return { ok: false, code: result.error.code, message: result.error.message }
      const value = /** @type {any} */ (result).value
      const delivered = await tryDeliverMessage(deps, {
        from: actor.session?.id ?? null,
        toSession: recipientSessionOf(value.projection, actor.teamId, value.message.to),
        message: value.message,
      })
      return {
        ok: true,
        message: delivered.delivered
          ? `已送达 ${value.message.to}（消息 ${value.messageId}）。`
          : `已记入 ${value.message.to} 的收件箱（${value.messageId}）；${delivered.reason}`,
        messageId: value.messageId,
      }
    },
  })

  const messagesTool = build({
    name: 'myteam_messages',
    description:
      'Read the messages members addressed to you ("captain"), newest first. A read-only view: it writes no event ' +
      'and marks nothing as read.',
    parameters: {
      type: 'object',
      properties: { limit: { type: 'number', description: 'how many to return, newest first (default 20)' } },
    },
    async run(args, actor) {
      const result = deps.messages.inbox(deps.runtime.projection, actor, { limit: args.limit })
      if (!result.ok) return { ok: false, code: result.error.code, message: result.error.message }
      const value = /** @type {any} */ (result).value
      if (!value.messages.length) return { ok: true, message: '队长收件箱是空的。' }
      return {
        ok: true,
        message: [`队长收件箱（${value.messages.length} 条，新→旧）：`, ...value.messages.map(messageLine)].join('\n'),
      }
    },
  })

  return [messageTool, messagesTool]
}
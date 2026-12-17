/**
 * message 的 reducer（目录 #36，11 §2 A）。
 *
 * 一条消息 = 一个实体，**只有一条事件**：`message.sent`。没有"已读"状态——
 * 标记已读要么写 N 条事件（一次动作写很多条，违反 C3 的初衷），要么落进非事件存储
 * （那就先得证明"谁读过"值得长期留档）。批 1 只回答"能不能送到"，见台账 §5。
 *
 * 收件人的**存在性**不在这里校验：reducer 只看 shape，引用解析在用例层（与 knowledge 的
 * `requireRefs` 同一条纪律），否则同一件事会有两个发现点、两种报错。
 */

import { fail, ok } from '../../kernel/result.js'
import { bad } from './context.js'

/** 消息类型（可以理解为"这条消息要对方做什么"）。 */
export const MESSAGE_KINDS = Object.freeze(['note', 'question', 'answer', 'blocker', 'result', 'control'])

/** 正文上限：发给人的一段话，不是交付物。超了说明该走任务或证据。 */
export const MESSAGE_BODY_MAX = 4000

/** 队长在收件箱里的地址（成员用 memberId）。 */
export const CAPTAIN_ADDRESS = 'captain'

export const messageReducers = {
  'message.sent'(data, payload, event) {
    if (data) return bad('message.sent on a message that already exists')
    const actor = event.actor ?? {}
    if (actor.kind !== 'member' && actor.kind !== 'captain') {
      return fail('FORBIDDEN', 'only a member or the captain can send a team message')
    }
    if (!MESSAGE_KINDS.includes(payload?.kind)) {
      return bad(`message kind must be one of: ${MESSAGE_KINDS.join(', ')}`)
    }
    if (typeof payload?.to !== 'string' || payload.to.trim() === '') {
      return bad('message.sent needs a recipient (a member id, or "captain")')
    }
    if (typeof payload?.body !== 'string' || payload.body.trim() === '') {
      return bad('a message needs a non-empty body')
    }
    if (payload.body.trim().length > MESSAGE_BODY_MAX) {
      return bad(`a message body is at most ${MESSAGE_BODY_MAX} characters`)
    }
    if (payload?.taskId !== undefined && payload.taskId !== null && typeof payload.taskId !== 'string') {
      return bad('message.sent taskId must be a string when given')
    }

    const from = actor.kind === 'member' ? actor.memberId : CAPTAIN_ADDRESS
    const to = payload.to.trim()
    if (from === to) return bad('a principal cannot send a message to itself')

    return ok({
      id: event.entity.id,
      teamId: actor.teamId,
      from,
      to,
      kind: payload.kind,
      body: payload.body.trim(),
      taskId: typeof payload.taskId === 'string' ? payload.taskId : null,
      at: event.at,
    })
  },
}
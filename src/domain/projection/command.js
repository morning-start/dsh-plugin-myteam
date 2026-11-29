/**
 * command 的 reducer（目录 #20–#22）。
 *
 * 命令是**请求**，不是状态：成员投一条，队长处理一条。所以它有三种结局，
 * 而且 `applied` 不总是由 `command.applied` 表达 —— `submit` 那类的"已处理"
 * 由消费它的 `task.submitted` 带 `consumedCommandId` 说明（目录 §3）。
 * fold 不替它做推导：这里只认显式事件，推导是查询层的事。
 */

import { fail, ok } from '../../kernel/result.js'
import { bad } from './context.js'

/** 命令类型（目录 #20）。 */
export const COMMAND_KINDS = Object.freeze(['progress', 'submit', 'blocked', 'question'])

export const commandReducers = {
  'command.reported'(data, payload, event) {
    if (data) return bad('command.reported on a command that already exists')
    if (event.actor.kind !== 'member') {
      return fail('FORBIDDEN', 'only a member can report a command (the event actor is not a member)')
    }
    if (!COMMAND_KINDS.includes(payload?.kind)) {
      return bad(`command kind must be one of: ${COMMAND_KINDS.join(', ')}`)
    }
    if (typeof payload?.taskId !== 'string' || typeof payload?.attemptId !== 'string') {
      return bad('command.reported needs taskId and attemptId')
    }
    return ok({
      id: event.entity.id,
      taskId: payload.taskId,
      attemptId: payload.attemptId,
      // 作者来自 actor：这是"谁做的"，不是"关于谁"，所以这里用 actor 是对的
      fromMemberId: event.actor.memberId,
      kind: payload.kind,
      payload: payload.payload ?? {},
      status: 'pending',
      expiresAt: payload.expiresAt ?? null,
      createdAt: event.at,
    })
  },

  'command.applied'(data, payload, event) {
    if (!data) return bad('command.applied on a command that does not exist')
    if (data.status !== 'pending') return bad(`command is already ${data.status}`)
    return ok({ ...data, status: 'applied', appliedAt: event.at })
  },

  'command.rejected'(data, payload, event) {
    if (!data) return bad('command.rejected on a command that does not exist')
    if (data.status === 'rejected') return bad('command is already rejected')
    if (typeof payload?.reason !== 'string' || payload.reason.trim() === '') {
      // C-4：驳回必须给原因，否则成员不知道该改什么
      return bad('command.rejected needs a reason')
    }
    return ok({ ...data, status: 'rejected', reason: payload.reason, rejectedAt: event.at })
  },
}
/**
 * evidence 的 reducer（目录 #23）。
 *
 * 证据是**事实**，不是请求：它不进命令队列（Q2），成员直接 append。
 * 所以它只有一个类型、只有一个结局——"记下了"。
 *
 * 它独立成实体是有代价的（`task.completed` 要跨实体数它），换来的是
 * "证据属于某个 attempt、可以被单独引用"这件事不必挤在 task 的 payload 里。
 */

import { fail, ok } from '../../kernel/result.js'
import { bad } from './context.js'

/** 证据类型（目录 #23）。 */
export const EVIDENCE_KINDS = Object.freeze(['command-output', 'file', 'session', 'note'])

export const evidenceReducers = {
  'evidence.recorded'(data, payload, event) {
    if (data) return bad('evidence.recorded on evidence that already exists')
    if (event.actor.kind !== 'member') {
      return fail('FORBIDDEN', 'only a member can record evidence for their own attempt')
    }
    if (!EVIDENCE_KINDS.includes(payload?.kind)) {
      return bad(`evidence kind must be one of: ${EVIDENCE_KINDS.join(', ')}`)
    }
    if (typeof payload?.summary !== 'string' || payload.summary.trim() === '') {
      // 空摘要等于"我做了点什么"——那种证据不能用来说服任何人
      return bad('evidence needs a non-empty summary')
    }
    if (typeof payload?.taskId !== 'string' || typeof payload?.attemptId !== 'string') {
      return bad('evidence.recorded needs taskId and attemptId')
    }
    return ok({
      id: event.entity.id,
      taskId: payload.taskId,
      attemptId: payload.attemptId,
      kind: payload.kind,
      ref: payload.ref ?? null,
      summary: payload.summary.trim(),
      addedBy: event.actor.memberId,
      at: event.at,
    })
  },
}
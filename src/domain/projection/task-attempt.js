/**
 * task 的**执行**那一半（目录 #14–#18）：派活、提交、裁决、完成。
 *
 * 这四条是全系统唯一会让任务跨状态的事件，也是唯独需要回头看别处的四条：
 * 完成要数证据（EV4），裁决要认 outcome 而不是转移表的目标态。
 *
 * 一条判据：**状态从 `TRANSITIONS` 取，不许在这里写死字符串。**
 * 动作对应的目标态只有一个来源，抄一遍就会有两份。
 */

import { fail, ok } from '../../kernel/result.js'
import { VERDICT_DECISIONS, VERDICT_OUTCOMES } from '../task-machine.js'
import { attemptIsLive, bad, evidenceCountOf, transition } from './context.js'

export const taskAttemptReducers = {
  'task.assigned'(data, payload, event) {
    if (!data) return bad('task.assigned on a task that does not exist')
    const target = transition(data, 'assign')
    if (!target.ok) return target
    if (data.assignee) return fail('ATTEMPT_STALE', 'task already has an assignee; a second attempt needs a revoke first')
    const { memberId, attemptId, fromSeq } = payload ?? {}
    if (typeof memberId !== 'string' || typeof attemptId !== 'string') {
      return bad('task.assigned needs memberId and attemptId')
    }
    const attempt = {
      id: attemptId,
      memberId,
      // 世代由历史长度推：AttemptId 是 `${taskId}#${generation}`（G7），所以它天然可数
      generation: data.attempts.length + 1,
      sessionId: payload?.sessionRef?.id ?? payload?.sessionRef ?? null,
      fromSeq: Number.isInteger(fromSeq) ? fromSeq : 0,
      startedAt: event.at,
      consumedCommandId: payload?.consumedCommandId ?? null,
    }
    return ok({
      ...data,
      status: target.value,
      assignee: { memberId, attemptId },
      attempts: [...data.attempts, attempt],
      updatedAt: event.at,
    })
  },

  'task.revoked'(data, payload, event) {
    if (!data) return bad('task.revoked on a task that does not exist')
    const target = transition(data, 'revoke')
    if (!target.ok) return target
    if (typeof payload?.attemptId !== 'string') {
      // 目录 #15 的 payload 是 {attemptId, toSeq, reason}；缺了它，报错只能说
      // "没有名为 undefined 的 attempt"，那句话对用户毫无用处
      return bad('task.revoked needs attemptId - say which attempt you are revoking (catalog #15)')
    }
    const attempt = data.attempts.find((/** @type {any} */ item) => item.id === payload.attemptId)
    if (!attempt) return fail('ATTEMPT_STALE', `no attempt ${payload.attemptId} on this task`)
    if (!attemptIsLive(attempt)) return fail('ATTEMPT_STALE', `attempt ${attempt.id} already ended`)
    return ok({
      ...data,
      status: target.value,
      // T3：planned 必须没有 assignee —— 撤销就是把任务收回池子
      assignee: null,
      attempts: data.attempts.map((/** @type {any} */ item) =>
        item.id === attempt.id
          ? { ...item, outcome: 'revoked', toSeq: payload?.toSeq ?? null, endedAt: event.at }
          : item,
      ),
      revokedReason: payload?.reason ?? null,
      updatedAt: event.at,
    })
  },

  /**
   * 派活没送到（契约 01 #35）：**只记原因，不改状态**。
   *
   * 任务仍是 `planned`（assign 已被 revoke 回滚），下游也没被解锁——这条事件存在的意义
   * 是让"为什么一直没动"有落盘答案，而不是让面板去猜。保留最近 3 次，够看趋势又不撑爆实体。
   */
  'task.dispatch_failed'(data, payload, event) {
    if (!data) return bad('task.dispatch_failed on a task that does not exist')
    if (typeof payload?.memberId !== 'string' || payload.memberId.trim() === '') {
      return bad('task.dispatch_failed needs memberId - say who the work order was meant for')
    }
    if (typeof payload?.reason !== 'string' || payload.reason.trim() === '') {
      return bad('task.dispatch_failed needs a reason - "it failed" is not a reason')
    }
    const previous = Array.isArray(data.dispatchFailures) ? data.dispatchFailures : []
    /** @type {any} */
    const entry = {
      memberId: payload.memberId.trim(),
      attemptId: typeof payload.attemptId === 'string' && payload.attemptId !== '' ? payload.attemptId : null,
      reason: payload.reason.trim().slice(0, 500),
      at: event.at,
    }
    return ok({
      ...data,
      dispatchFailures: [...previous, entry].slice(-3),
      updatedAt: event.at,
    })
  },

  'task.submitted'(data, payload, event) {
    if (!data) return bad('task.submitted on a task that does not exist')
    const target = transition(data, 'submit')
    if (!target.ok) return target
    const attempt = data.attempts.find((/** @type {any} */ item) => item.id === payload?.attemptId)
    if (!attempt) return fail('ATTEMPT_STALE', `no attempt ${String(payload?.attemptId)} on this task`)
    if (!attemptIsLive(attempt)) return fail('ATTEMPT_STALE', `attempt ${attempt.id} already ended`)
    return ok({
      ...data,
      status: target.value,
      attempts: data.attempts.map((/** @type {any} */ item) =>
        item.id === attempt.id ? { ...item, outcome: 'submitted', toSeq: payload?.toSeq ?? null } : item,
      ),
      updatedAt: event.at,
      lastConsumedCommandId: payload?.consumedCommandId ?? null,
    })
  },

  'task.verdict'(data, payload, event) {
    if (!data) return bad('task.verdict on a task that does not exist')
    const target = transition(data, 'verdict')
    if (!target.ok) return target
    const { attemptId, outcome } = payload ?? {}
    if (!VERDICT_OUTCOMES.includes(outcome)) return bad(`verdict outcome must be one of: ${VERDICT_OUTCOMES.join(', ')}`)
    if (!data.attempts.some((/** @type {any} */ item) => item.id === attemptId)) {
      return fail('ATTEMPT_STALE', `no attempt ${String(attemptId)} on this task`)
    }
    // 审查结论（可选）：与 outcome 正交——报告本身合格，但报告里可以判"被审查对象 fail"。
    const decision = payload?.decision
    if (decision !== undefined) {
      if (!VERDICT_DECISIONS.includes(decision)) return bad(`verdict decision must be one of: ${VERDICT_DECISIONS.join(', ')}`)
    }
    const verdict = {
      id: `${attemptId}#verdict-${data.verdicts.length + 1}`,
      attemptId,
      outcome,
      ...(decision === undefined ? {} : { decision }),
      note: payload?.note ?? '',
      at: event.at,
    }
    // 目录 #17：只有 fail 回 planned（并清 assignee）；pass / blocked 留在 gate 等 complete。
    // 判据是 outcome，不是转移表的目标态 —— 表里 verdict 的目标永远是 gate，
    // 因为"回池子"是 outcome 带来的后果，不是一条独立的边。
    const backToPool = outcome === 'fail'
    return ok({
      ...data,
      verdicts: [...data.verdicts, verdict],
      status: backToPool ? 'planned' : data.status,
      assignee: backToPool ? null : data.assignee,
      updatedAt: event.at,
    })
  },

  'task.completed'(data, payload, event, ctx) {
    if (!data) return bad('task.completed on a task that does not exist')
    const target = transition(data, 'complete')
    if (!target.ok) return target
    if (!data.verdicts.some((/** @type {any} */ verdict) => verdict.outcome === 'pass')) {
      // T4：没有 pass 裁决就完成 —— 这条在 fold 侧也要挡住，不能只靠用例层
      return fail('TASK_NOT_READY', 'task.completed without a passing verdict; the history cannot be trusted')
    }
    if (evidenceCountOf(ctx, data.id) < 1) {
      // EV4：没有证据的 done 一律不算完成
      return fail('TASK_NOT_READY', 'task.completed without any evidence recorded for it (EV4)')
    }
    return ok({
      ...data,
      status: target.value,
      assignee: data.assignee,
      attempts: data.attempts.map((/** @type {any} */ item) =>
        item.id === payload?.attemptId ? { ...item, endedAt: event.at } : item,
      ),
      updatedAt: event.at,
    })
  },
}
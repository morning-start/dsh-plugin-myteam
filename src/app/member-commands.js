/**
 * 成员侧用例（F11 / F11b）。与队长的三条命令分开放，**因为写的事件不是一类**：
 *
 * - 队长写的：`team.*` / `member.*` / `task.*`（都是"决定"）
 * - 成员写的：`command.reported` / `evidence.recorded`（都是"报告"）
 *
 * 混在一个文件里，最容易发生的事是某个成员侧入口忘了断言 actor 是成员——
 * 而 fold 里只有这两条 reducer 会检查 actor.kind，漏了就会在很远的将来炸。
 */

import { fail, ok } from '../kernel/result.js'
import { createEvent } from '../domain/events.js'
import { applyEvent } from '../domain/projection/index.js'
import { planCommandReport, planEvidenceRecord } from '../domain/report.js'

/**
 * @param {{ store: import('../ports/ports.js').EventStore, ids: { next: (prefix: string) => string }, clock: { now: () => number } }} deps
 */
export function createMemberCommands(deps) {
  /** @param {any} actor */
  function requireMember(actor) {
    if (actor?.kind !== 'member') {
      return fail('FORBIDDEN', 'only a member reports progress, questions and evidence; the captain uses the queue (drain)')
    }
    return ok(undefined)
  }

  /**
   * @param {import('../domain/projection/core.js').Projection} projection
   * @param {any} event
   */
  async function appendOne(projection, event) {
    const written = await deps.store.append(event)
    if (!written.ok) return written
    const next = applyEvent(projection, event)
    if (!next.ok) {
      return fail('INTERNAL', `the event just written cannot be folded: ${next.error.message}`)
    }
    return ok({ event, projection: next.value })
  }

  return {
    /**
     * F11 投命令。重复 `submit` 返回 `{ duplicate: true }` 并且**不写事件**。
     * @param {import('../domain/projection/core.js').Projection} projection
     * @param {any} actor
     * @param {{ taskId: string, attemptId: string, kind: string, payload?: unknown, ttlMs?: number, commandId?: string }} input
     */
    async report(projection, actor, input) {
      const authorized = requireMember(actor)
      if (!authorized.ok) return authorized

      const commandId = input.commandId ?? deps.ids.next('command')
      const planned = planCommandReport(projection, {
        ...input,
        commandId,
        memberId: actor.memberId,
        now: deps.clock.now(),
      })
      if (!planned.ok) return planned
      if (/** @type {any} */ (planned).value.duplicate) {
        // 幂等：客户端以为"已经交过了"，不该炸，也不该写第二条
        return ok({ duplicate: true, commandId: null, projection })
      }

      const event = createEvent({
        type: 'command.reported',
        actor,
        at: deps.clock.now(),
        entity: { kind: 'command', id: commandId },
        revision: 1,
        payload: /** @type {any} */ (planned).value.command,
      })
      const written = await appendOne(projection, event)
      if (!written.ok) return written
      return ok({ duplicate: false, commandId, .../** @type {any} */ (written).value })
    },

    /**
     * F11b 记证据。**不进队列**（Q2）：它是事实，不是请求。
     * @param {import('../domain/projection/core.js').Projection} projection
     * @param {any} actor
     * @param {{ taskId: string, attemptId: string, kind: string, summary: string, ref?: { path: string, hash?: string }, contentBytes?: number, evidenceId?: string }} input
     */
    async recordEvidence(projection, actor, input) {
      const authorized = requireMember(actor)
      if (!authorized.ok) return authorized

      const evidenceId = input.evidenceId ?? deps.ids.next('evidence')
      const planned = planEvidenceRecord(projection, { ...input, memberId: actor.memberId })
      if (!planned.ok) return planned

      const event = createEvent({
        type: 'evidence.recorded',
        actor,
        at: deps.clock.now(),
        entity: { kind: 'evidence', id: evidenceId },
        revision: 1,
        payload: /** @type {any} */ (planned).value,
      })
      const written = await appendOne(projection, event)
      if (!written.ok) return written
      return ok({ evidenceId, .../** @type {any} */ (written).value })
    },
  }
}
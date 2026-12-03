/**
 * Run 的用例层（04 §3.14 / 01 #24–#28）。
 *
 * 只做三件事：读投影 → 做最粗的授权 / 团队状态检查 → 写一条事件。
 *
 * `completeRun` 是 v1 的判定：**`taskMap` 里每个任务都 `done`**（`domain/run.js` 的 `completionOf`），
 * `completionCondition` 字符串只是给人看的摘要，不解析。所以「队长点完成」仍然不是条件满足的证据，
 * 只是"我确认映射的任务都做完了"——别把它当成自动验收。
 */

import { fail, ok } from '../kernel/result.js'
import { createEvent } from '../domain/events.js'
import { applyEvent, ENTITY_STATE } from '../domain/projection/index.js'
import { completionOf } from '../domain/run.js'

/**
 * @param {{ store: import('../ports/ports.js').EventStore, ids: { next: (prefix: string) => string }, clock: { now: () => number } }} deps
 */
export function createRunCommands(deps) {
  /** @param {any} actor */
  function requireCaptain(actor) {
    if (actor?.kind !== 'captain') return fail('FORBIDDEN', 'only the captain can create or change a run')
    return ok(undefined)
  }

  /** @param {any} actor */
  function requireHuman(actor) {
    if (actor?.kind !== 'human') return fail('HUMAN_ONLY', 'run.started is the human plan approval')
    return ok(undefined)
  }

  /**
   * @param {import('../domain/projection/core.js').Projection} projection
   * @param {import('../kernel/types.js').EventRecord} event
   */
  async function appendOne(projection, event) {
    // 先纯折一遍：reducer 拒绝时**不写**，而不是"写了再 poison"。
    // 旧用例层是写后折；新模型不沿用——一个坏事件写进去，历史就永久坏了。
    const checked = applyEvent(projection, event)
    if (!checked.ok) return checked
    const record = checked.value.entities.get(`${event.entity.kind}__${event.entity.id}`)
    if (record?.state === ENTITY_STATE.UNAVAILABLE) {
      return fail(record.reason.code, record.reason.message)
    }
    const written = await deps.store.append(event)
    if (!written.ok) return written
    return ok({ event, projection: checked.value })
  }

  /**
   * @param {import('../domain/projection/core.js').Projection} projection
   * @param {string} runId
   */
  function requireRun(projection, runId) {
    const record = projection.entities.get(`run__${runId}`)
    if (!record || record.state !== ENTITY_STATE.OK) {
      return fail('NOT_FOUND', `run "${runId}" does not exist or cannot be read`)
    }
    return ok(record)
  }

  return {
    /**
     * 建一个 `planned` Run。工作流是否可解析由调用方先做（这里没有 DefinitionStore）。
     * @param {import('../domain/projection/core.js').Projection} projection
     * @param {any} actor
     * @param {{ runId?: string, teamId: string, workflowId: string, workflowRevision: number, workflowHash: string, configRev: number, completionCondition: string }} input
     */
    async createRun(projection, actor, input) {
      const authorized = requireCaptain(actor)
      if (!authorized.ok) return authorized

      const team = projection.entities.get(`team__${input.teamId}`)
      if (!team || team.state !== ENTITY_STATE.OK) {
        return fail('NOT_FOUND', `team "${input.teamId}" does not exist or cannot be read`)
      }
      if (team.data?.status !== 'active') {
        return fail('CONFLICT', `team "${input.teamId}" is ${String(team.data?.status)}; a dissolved team cannot start a run`)
      }

      const runId = input.runId ?? deps.ids.next('run')
      const event = createEvent({
        type: 'run.created',
        actor,
        at: deps.clock.now(),
        entity: { kind: 'run', id: runId },
        revision: 1,
        payload: {
          teamId: input.teamId,
          workflowId: input.workflowId,
          workflowRevision: input.workflowRevision,
          workflowHash: input.workflowHash,
          configRev: input.configRev,
          completionCondition: input.completionCondition,
        },
      })
      const written = await appendOne(projection, event)
      if (!written.ok) return written
      return ok({ runId, .../** @type {any} */ (written).value })
    },

    /**
     * 人类批准计划：`planned → running`。
     * @param {import('../domain/projection/core.js').Projection} projection
     * @param {any} actor
     * @param {{ runId: string }} input
     */
    async startRun(projection, actor, input) {
      const authorized = requireHuman(actor)
      if (!authorized.ok) return authorized
      const existing = requireRun(projection, input.runId)
      if (!existing.ok) return existing

      const event = createEvent({
        type: 'run.started',
        actor,
        at: deps.clock.now(),
        entity: { kind: 'run', id: input.runId },
        revision: existing.value.revision + 1,
        payload: {},
      })
      const written = await appendOne(projection, event)
      if (!written.ok) return written
      return ok({ runId: input.runId, .../** @type {any} */ (written).value })
    },

    /**
     * 调整任务映射 / 完成条件 / configRev；条件变化必须自带 `completionRevision + 1`。
     * @param {import('../domain/projection/core.js').Projection} projection
     * @param {any} actor
     * @param {{ runId: string, completionCondition?: string, completionRevision?: number, taskMapDelta?: { set?: readonly { templateKey: string, taskIds: readonly string[] }[], remove?: readonly string[] }, configRev?: number }} input
     */
    async updateRun(projection, actor, input) {
      const authorized = requireCaptain(actor)
      if (!authorized.ok) return authorized
      const existing = requireRun(projection, input.runId)
      if (!existing.ok) return existing

      const { runId, ...payload } = input
      const event = createEvent({
        type: 'run.updated',
        actor,
        at: deps.clock.now(),
        entity: { kind: 'run', id: runId },
        revision: existing.value.revision + 1,
        payload,
      })
      const written = await appendOne(projection, event)
      if (!written.ok) return written
      return ok({ runId, .../** @type {any} */ (written).value })
    },

    /**
     * 完成 Run（v1：taskMap 里每个任务都 done）。条件字符串只是摘要，不解析。
     * @param {import('../domain/projection/core.js').Projection} projection
     * @param {any} actor
     * @param {{ runId: string }} input
     */
    async completeRun(projection, actor, input) {
      const authorized = requireCaptain(actor)
      if (!authorized.ok) return authorized
      const existing = requireRun(projection, input.runId)
      if (!existing.ok) return existing

      const completion = completionOf(existing.value.data, (taskId) => {
        const record = projection.entities.get(`task__${taskId}`)
        return record?.state === ENTITY_STATE.OK ? record.data?.status ?? null : null
      })
      if (!completion.ok) return completion

      const event = createEvent({
        type: 'run.completed',
        actor,
        at: deps.clock.now(),
        entity: { kind: 'run', id: input.runId },
        revision: existing.value.revision + 1,
        payload: { completionRevision: existing.value.data.completionRevision },
      })
      const written = await appendOne(projection, event)
      if (!written.ok) return written
      return ok({ runId: input.runId, .../** @type {any} */ (written).value })
    },

    /**
     * 终止 Run；任务与事件不动。
     * @param {import('../domain/projection/core.js').Projection} projection
     * @param {any} actor
     * @param {{ runId: string, reason: string }} input
     */
    async cancelRun(projection, actor, input) {
      const authorized = requireCaptain(actor)
      if (!authorized.ok) return authorized
      const existing = requireRun(projection, input.runId)
      if (!existing.ok) return existing

      const event = createEvent({
        type: 'run.cancelled',
        actor,
        at: deps.clock.now(),
        entity: { kind: 'run', id: input.runId },
        revision: existing.value.revision + 1,
        payload: { reason: input.reason },
      })
      const written = await appendOne(projection, event)
      if (!written.ok) return written
      return ok({ runId: input.runId, .../** @type {any} */ (written).value })
    },
  }
}
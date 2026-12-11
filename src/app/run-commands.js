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
import { ENTITY_STATE } from '../domain/projection/index.js'
import { createAppendOne } from './append-one.js'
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
   * 收口与终止：**人和队长都能做**（设计 02 §二，唯一放开的一处边界）。
   *
   * 理由：这两件事的后果由人承担（Run 停在 running，面板一直骗人），而队长是模型。
   * 两个入口都写同一种事件，`actor.kind` 让人与模型在审计里分得开。
   * @param {any} actor
   */
  function requireHumanOrCaptain(actor) {
    if (actor?.kind !== 'human' && actor?.kind !== 'captain') {
      return fail('FORBIDDEN', 'only the human or the captain can close or cancel a run')
    }
    return ok(undefined)
  }

  /** 用例层唯一的写入口（实现见 append-one.js）。 */
  const appendOne = createAppendOne(deps.store)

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
      const authorized = requireHumanOrCaptain(actor)
      if (!authorized.ok) return authorized
      const existing = requireRun(projection, input.runId)
      if (!existing.ok) return existing

      const completion = completionOf(
        existing.value.data,
        (taskId) => {
          const record = projection.entities.get(`task__${taskId}`)
          return record?.state === ENTITY_STATE.OK ? record.data?.status ?? null : null
        },
        // 最新一次裁决里的审查结论（契约 07 §八-1）：任务 done 不代表审查报告没问题
        (taskId) => {
          const record = projection.entities.get(`task__${taskId}`)
          if (!record || record.state !== ENTITY_STATE.OK) return null
          const verdicts = record.data?.verdicts ?? []
          const latest = verdicts[verdicts.length - 1]
          if (!latest || latest.decision === undefined) return null
          return { decision: latest.decision, note: latest.note }
        },
      )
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
      const authorized = requireHumanOrCaptain(actor)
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
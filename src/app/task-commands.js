/**
 * 任务的用例层（F8 / F9）。
 *
 * 与 `team-commands.js` 同一套约定：读（投影）→ 校验（交给 `domain/task-plan.js`）→ 写一条事件。
 * 事件类型都是 `task.*`，目录里的触发者都是**队长**。
 *
 * 一个细节：`addDependency` 在"本来就有"时不写事件。
 * 用例层的返回里带 `changed`，调用方据此决定要不要报"已存在"——
 * 幂等不等于"再做一遍写一遍"（C22）。
 */

import { fail, ok } from '../kernel/result.js'
import { planAssignment } from '../domain/assignment.js'
import { decideCommand, pendingCommands } from '../domain/drain.js'
import { createEvent } from '../domain/events.js'
import { planCompletion, planVerdict } from '../domain/review.js'
import { planDependency, planDependencyRemoval, planTaskCreation } from '../domain/task-plan.js'
import { applyEvent, ENTITY_STATE } from '../domain/projection/index.js'

/**
 * @param {{ store: import('../ports/ports.js').EventStore, ids: { next: (prefix: string) => string }, clock: { now: () => number } }} deps
 */
export function createTaskCommands(deps) {
  /** @param {any} actor */
  function requireCaptain(actor) {
    if (actor?.kind !== 'captain') return fail('FORBIDDEN', 'only the captain can create tasks or change their dependencies')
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
     * F8 建任务。
     * @param {import('../domain/projection/core.js').Projection} projection
     * @param {any} actor
     * @param {{ taskId?: string, title: string, acceptance: readonly string[], priority?: number, zone?: string | null, deps?: readonly string[], zoneMap: { zones: Record<string, readonly string[]> } }} input
     */
    async createTask(projection, actor, input) {
      const authorized = requireCaptain(actor)
      if (!authorized.ok) return authorized

      const taskId = input.taskId ?? deps.ids.next('task')
      const planned = planTaskCreation(projection, { ...input, taskId })
      if (!planned.ok) return planned

      const event = createEvent({
        type: 'task.created',
        actor,
        at: deps.clock.now(),
        entity: { kind: 'task', id: taskId },
        revision: 1,
        payload: /** @type {any} */ (planned).value,
      })
      const written = await appendOne(projection, event)
      if (!written.ok) return written
      return ok({ taskId, .../** @type {any} */ (written).value })
    },

    /**
     * F10 分配：派一条 `planned` 任务给某个成员，开一个 Attempt。
     *
     * `fromSeq` 由调用方从 P10 `Sessions.currentSeq` 读来——它是事后越界核对的区间起点（T9），
     * 这一层不替它猜。
     * @param {import('../domain/projection/core.js').Projection} projection
     * @param {any} actor
     * @param {{ taskId: string, memberId: string, fromSeq: number, sessionRef?: unknown, zoneMap: { zones: Record<string, readonly string[]> } }} input
     */
    async assignTask(projection, actor, input) {
      const authorized = requireCaptain(actor)
      if (!authorized.ok) return authorized

      const planned = planAssignment(projection, input)
      if (!planned.ok) return planned

      const record = projection.entities.get(`task__${input.taskId}`)
      if (!record || record.state !== ENTITY_STATE.OK) {
        return fail('INTERNAL', `task "${input.taskId}" passed the rules but is unreadable in the projection`)
      }

      const event = createEvent({
        type: 'task.assigned',
        actor,
        at: deps.clock.now(),
        entity: { kind: 'task', id: input.taskId },
        revision: record.revision + 1,
        payload: /** @type {any} */ (planned).value,
      })
      const written = await appendOne(projection, event)
      if (!written.ok) return written
      return ok({ taskId: input.taskId, attemptId: /** @type {any} */ (planned).value.attemptId, .../** @type {any} */ (written).value })
    },

    /**
     * F9 连依赖。环路径在 message 里，用户能自己照着修。
     * @param {import('../domain/projection/core.js').Projection} projection
     * @param {any} actor
     * @param {{ taskId: string, dep: string }} input
     */
    async addDependency(projection, actor, input) {
      const authorized = requireCaptain(actor)
      if (!authorized.ok) return authorized

      const planned = planDependency(projection, input)
      if (!planned.ok) return planned
      if (!/** @type {any} */ (planned).value.changed) {
        // 幂等：已经有这条依赖，不写第二条事件
        return ok({ ...input, changed: false, projection })
      }

      const record = /** @type {any} */ (projection.entities.get(`task__${input.taskId}`))
      const event = createEvent({
        type: 'task.dep.added',
        actor,
        at: deps.clock.now(),
        entity: { kind: 'task', id: input.taskId },
        revision: record.revision + 1,
        payload: { dep: input.dep },
      })
      const written = await appendOne(projection, event)
      if (!written.ok) return written
      return ok({ ...input, changed: true, .../** @type {any} */ (written).value })
    },

    /**
     * F9 的另一半：断开一条依赖。
     * @param {import('../domain/projection/core.js').Projection} projection
     * @param {any} actor
     * @param {{ taskId: string, dep: string }} input
     */
    async removeDependency(projection, actor, input) {
      const authorized = requireCaptain(actor)
      if (!authorized.ok) return authorized

      const planned = planDependencyRemoval(projection, input)
      if (!planned.ok) return planned
      if (!/** @type {any} */ (planned).value.changed) {
        return ok({ ...input, changed: false, projection })
      }

      const record = /** @type {any} */ (projection.entities.get(`task__${input.taskId}`))
      const event = createEvent({
        type: 'task.dep.removed',
        actor,
        at: deps.clock.now(),
        entity: { kind: 'task', id: input.taskId },
        revision: record.revision + 1,
        payload: { dep: input.dep },
      })
      const written = await appendOne(projection, event)
      if (!written.ok) return written
      return ok({ ...input, changed: true, .../** @type {any} */ (written).value })
    },

    /**
     * F12 drain：消费命令队列。**一条命令一条事件**。
     *
     * D9：队长在每个工具调用之前 drain 一次。这里不做"全成功或全失败"——
     * 每条命令互相独立，崩在中间就崩了：已经写下的那几条是 `applied`/`rejected`，
     * 剩下的仍然是 `pending`，下一次 drain 会接着处理（这就是它为什么可以重入）。
     *
     * @param {import('../domain/projection/core.js').Projection} projection
     * @param {any} actor
     * @param {{ now?: number, toSeqOf?: (attempt: any) => number | null }} [options]
     */
    async drain(projection, actor, options = {}) {
      const authorized = requireCaptain(actor)
      if (!authorized.ok) return authorized

      const now = typeof options.now === 'number' ? options.now : deps.clock.now()
      let current = projection
      /** @type {{ commandId: string, action: string }[]} */
      const drained = []

      for (const command of pendingCommands(current)) {
        const decided = decideCommand(current, command, { now, toSeqOf: options.toSeqOf })
        if (!decided.ok) {
          // 半截事实必须说清楚：否则队长以为一条都没动，而实际上前面几条已经写进去了
          const done = drained.length > 0 ? drained.map((item) => item.commandId).join(', ') : 'none'
          return fail(
            decided.error.code,
            `${decided.error.message} (already consumed in this call: ${done}; the rest are still pending)`,
          )
        }

        const built = buildDrainEvent(current, command, /** @type {any} */ (decided).value, actor, now)
        if (!built.ok) return built
        const written = await appendOne(current, built.value)
        if (!written.ok) return written

        current = /** @type {any} */ (written).value.projection
        drained.push({ commandId: command.id, action: /** @type {any} */ (decided).value.action })
      }

      return ok({ drained, projection: current })
    },

    /**
     * F13 裁决。`fail` 把任务放回池子（`gate → planned`），`pass` 留在 gate 等完成。
     * @param {import('../domain/projection/core.js').Projection} projection
     * @param {any} actor
     * @param {{ taskId: string, attemptId: string, outcome: string, note: string }} input
     */
    async review(projection, actor, input) {
      const authorized = requireCaptain(actor)
      if (!authorized.ok) return authorized

      const planned = planVerdict(projection, input)
      if (!planned.ok) return planned

      const record = projection.entities.get(`task__${input.taskId}`)
      const event = createEvent({
        type: 'task.verdict',
        actor,
        at: deps.clock.now(),
        entity: { kind: 'task', id: input.taskId },
        revision: /** @type {any} */ (record).revision + 1,
        payload: /** @type {any} */ (planned).value,
      })
      const written = await appendOne(projection, event)
      if (!written.ok) return written
      return ok({ taskId: input.taskId, outcome: input.outcome, .../** @type {any} */ (written).value })
    },

    /**
     * F14 完成。`scopeOk` 由守卫（批 6）给出，这一层只收结论、不替它猜。
     * @param {import('../domain/projection/core.js').Projection} projection
     * @param {any} actor
     * @param {{ taskId: string, attemptId: string, scopeOk: boolean }} input
     */
    async completeTask(projection, actor, input) {
      const authorized = requireCaptain(actor)
      if (!authorized.ok) return authorized

      const planned = planCompletion(projection, input)
      if (!planned.ok) return planned

      const record = projection.entities.get(`task__${input.taskId}`)
      const event = createEvent({
        type: 'task.completed',
        actor,
        at: deps.clock.now(),
        entity: { kind: 'task', id: input.taskId },
        revision: /** @type {any} */ (record).revision + 1,
        payload: /** @type {any} */ (planned).value,
      })
      const written = await appendOne(projection, event)
      if (!written.ok) return written
      return ok({ taskId: input.taskId, .../** @type {any} */ (written).value })
    },
  }

  /**
   * 把 drain 的决定变成事件。**状态变更类命令不写 `command.applied`**（T8）：
   * "这条命令被处理过"由 `task.submitted.consumedCommandId` 表达，不是第二条事件。
   */
  function buildDrainEvent(projection, command, decision, actor, at) {
    if (decision.action === 'submitted') {
      const taskRecord = projection.entities.get(`task__${decision.taskId}`)
      if (!taskRecord) {
        return fail('NOT_FOUND', `task "${decision.taskId}" disappeared between the decision and the write`)
      }
      return ok(
        createEvent({
          type: 'task.submitted',
          actor,
          at,
          entity: { kind: 'task', id: decision.taskId },
          revision: taskRecord.revision + 1,
          payload: {
            attemptId: decision.attemptId,
            toSeq: decision.toSeq,
            // T8：这条字段是"命令已被消费"的唯一证据
            consumedCommandId: command.id,
          },
        }),
      )
    }

    const commandRecord = projection.entities.get(`command__${command.id}`)
    const applied = decision.action === 'applied'
    return ok(
      createEvent({
        type: applied ? 'command.applied' : 'command.rejected',
        actor,
        at,
        entity: { kind: 'command', id: command.id },
        revision: (commandRecord?.revision ?? 0) + 1,
        payload: applied ? { commandId: command.id } : { commandId: command.id, reason: decision.reason },
      }),
    )
  }
}
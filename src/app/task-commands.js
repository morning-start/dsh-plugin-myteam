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
import { createEvent } from '../domain/events.js'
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
  }
}
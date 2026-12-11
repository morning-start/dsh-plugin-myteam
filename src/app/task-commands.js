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
import { decideCommand, filterByReporter, pendingCommands } from '../domain/drain.js'
import { createEvent } from '../domain/events.js'
import { planCompletion, planVerdict } from '../domain/review.js'
import { checkScope } from '../domain/scope.js'
import { planDependency, planDependencyRemoval, planTaskCreation } from '../domain/task-plan.js'
import { ENTITY_STATE } from '../domain/projection/index.js'
import { createAppendOne } from './append-one.js'
import { listOf } from '../domain/projection/core.js'
import { canApply } from '../domain/task-machine.js'

/**
 * F16 事后核的实现（**模块级**，不是对象方法）。
 *
 * 写成对象方法、内部用 `this.scopeOf`，一旦有人 `const { completeTask } = commands`
 * 解构出来调用就会静默失效——那种错只在生产里出现，测试里永远绿的。
 *
 * @param {import('../domain/projection/core.js').Projection} projection
 * @param {{ taskId: string, attemptId: string }} input
 * @param {{ changeLog?: import('../ports/ports.js').ChangeLog }} deps
 */
async function scopeOfImpl(projection, input, deps) {
  if (!deps.changeLog) {
    return fail(
      'INTERNAL',
      'no ChangeLog port is wired, so the out-of-scope check cannot be computed; ' +
        'either pass the port or let the caller supply scopeOk explicitly',
    )
  }

  const taskRecord = projection.entities.get(`task__${input.taskId}`)
  if (!taskRecord || taskRecord.state !== ENTITY_STATE.OK) {
    return fail('NOT_FOUND', `task "${input.taskId}" does not exist or cannot be read`)
  }
  const attempt = (taskRecord.data.attempts ?? []).find((item) => item.id === input.attemptId)
  if (!attempt) return fail('ATTEMPT_STALE', `no attempt "${input.attemptId}" on task "${input.taskId}"`)
  if (!Number.isInteger(attempt.toSeq)) {
    // 没有右边界就核不了：区间开放意味着"整段历史都算这次改的"（T9）
    return fail('TASK_NOT_READY', `attempt "${input.attemptId}" has no toSeq yet; it has not been submitted`)
  }

  const memberRecord = projection.entities.get(`member__${attempt.memberId}`)
  const sessionRef = memberRecord?.state === ENTITY_STATE.OK ? memberRecord.data.sessionRef : null
  if (!sessionRef) {
    return fail('NOT_FOUND', `member "${attempt.memberId}" has no session, so its changes cannot be inspected`)
  }

  let changed
  try {
    changed = await deps.changeLog.changedFiles(sessionRef, attempt.fromSeq, attempt.toSeq)
  } catch (error) {
    return fail(
      'STORE_READ_FAILED',
      `cannot read the change log for session ${String(sessionRef.id)}: ${/** @type {Error} */ (error).message}`,
    )
  }

  // 证据里引用的文件也算"改了什么"：artifacts 之外的东西被当证据塞进来，同样要拦
  const evidenceFiles = []
  for (const record of listOf(projection, 'evidence')) {
    if (record.state !== ENTITY_STATE.OK || record.data?.taskId !== input.taskId) continue
    const path = record.data?.ref?.path
    if (typeof path === 'string') evidenceFiles.push(path)
  }

  const result = checkScope({
    writeSet: memberRecord.data.writeSet ?? { patterns: [] },
    changedFiles: changed,
    evidenceFiles,
  })
  return ok({ ...result, changedFiles: [...changed], evidenceFiles })
}

/**
 * @param {{ store: import('../ports/ports.js').EventStore, ids: { next: (prefix: string) => string }, clock: { now: () => number }, changeLog?: import('../ports/ports.js').ChangeLog }} deps
 */
export function createTaskCommands(deps) {
  /** @param {any} actor */
  function requireCaptain(actor) {
    if (actor?.kind !== 'captain') return fail('FORBIDDEN', 'only the captain can create tasks or change their dependencies')
    return ok(undefined)
  }

  /** 写一条事件并返回新投影（实现见 append-one.js）。 */
  const appendOne = createAppendOne(deps.store)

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
     * @param {{ taskId: string, memberId: string, fromSeq: number, sessionRef?: unknown, zoneMap: { zones: Record<string, readonly string[]> }, concurrency?: number, force?: boolean }} input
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

      const queue = filterByReporter(pendingCommands(current), options.memberIds ?? null)
      for (const command of queue) {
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
     * F16 越界事后核：把这次 attempt **实际改了什么**与它**被允许改什么**对一遍。
     *
     * 这是判据，不是建议——守卫可以被绕过（子会话、直接写文件、另一个工具），
     * 事后核不会（C24）。所以完成时用它给出的结论，而不是调用方说了算。
     *
     * @param {import('../domain/projection/core.js').Projection} projection
     * @param {{ taskId: string, attemptId: string }} input
     */
    async scopeOf(projection, input) {
      return scopeOfImpl(projection, input, deps)
    },

    /**
     * F14 完成。`scopeOk` 由守卫（批 6）给出，这一层只收结论、不替它猜。
     * @param {import('../domain/projection/core.js').Projection} projection
     * @param {any} actor
     * @param {{ taskId: string, attemptId: string, scopeOk?: boolean }} input
     */
    /**
     * F15 归档一个已完成的任务（目录 #34）。
     *
     * 归档**不改状态**：它仍然是 `done`，只是 `archivedAt` 被回填，默认看板不再显示它。
     * 这一点是刻意的——"归档"是收起来，不是"撤销完成"；把它变成第六种状态会让所有
     * 判 `status === 'done'` 的地方（Run 完成条件、依赖就绪）都要跟着改。
     *
     * @param {import('../domain/projection/core.js').Projection} projection
     * @param {any} actor
     * @param {{ taskId: string }} input
     */
    async archiveTask(projection, actor, input) {
      const authorized = requireCaptain(actor)
      if (!authorized.ok) return authorized

      const record = projection.entities.get(`task__${input.taskId}`)
      if (!record || record.state !== ENTITY_STATE.OK) {
        return fail('NOT_FOUND', `task "${input.taskId}" does not exist or is unreadable`)
      }
      const task = record.data
      if (task.status !== 'done') {
        return fail('INVALID_TRANSITION', `task "${input.taskId}" is ${task.status}; only a done task can be archived`)
      }
      if (task.archivedAt) {
        return fail('INVALID_TRANSITION', `task "${input.taskId}" is already archived`)
      }

      const event = createEvent({
        type: 'task.archived',
        actor,
        at: deps.clock.now(),
        entity: { kind: 'task', id: input.taskId },
        revision: record.revision + 1,
        payload: {},
      })
      const written = await appendOne(projection, event)
      if (!written.ok) return written
      return ok({ taskId: input.taskId, archivedAt: event.at })
    },

    /**
     * T2 撤销一次尝试（目录 #15）：把 running 退回 planned，attempt 记 outcome='revoked'。
     *
     * 为什么必须有它：`myteam_interrupt` 只是**停掉会话**，attempt 还开着。
     * 于是"取消任务"和"释放成员"都会被 MEMBER_BUSY 挡住，人只能干看着——
     * 真机上就这么卡住过一次。撤销是收口那一步，`toSeq` 必须由调用方读准（T9 越界窗口的终点）。
     *
     * @param {import('../domain/projection/core.js').Projection} projection
     * @param {any} actor
     * @param {{ taskId: string, attemptId?: string, toSeq: number, reason?: string }} input
     */
    async revokeTask(projection, actor, input) {
      const authorized = requireCaptain(actor)
      if (!authorized.ok) return authorized

      const record = projection.entities.get(`task__${input.taskId}`)
      if (!record || record.state !== ENTITY_STATE.OK) {
        return fail('NOT_FOUND', `task "${input.taskId}" does not exist or is unreadable`)
      }
      const task = record.data
      const live = (task.attempts ?? []).find((/** @type {any} */ attempt) => attempt.outcome === undefined)
      if (!live) {
        return fail('ATTEMPT_STALE', `task "${input.taskId}" has no live attempt to revoke`)
      }
      if (input.attemptId && input.attemptId !== live.id) {
        return fail('ATTEMPT_STALE', `attempt "${input.attemptId}" is not the live one (${live.id})`)
      }
      if (typeof input.toSeq !== 'number' || !Number.isFinite(input.toSeq)) {
        return fail('INVALID_PAYLOAD', 'revoke needs toSeq: the member session seq at the moment of revoking')
      }

      const event = createEvent({
        type: 'task.revoked',
        actor,
        at: deps.clock.now(),
        entity: { kind: 'task', id: input.taskId },
        revision: record.revision + 1,
        payload: { attemptId: live.id, toSeq: input.toSeq, reason: input.reason ?? null },
      })
      const written = await appendOne(projection, event)
      if (!written.ok) return written
      return ok({ taskId: input.taskId, attemptId: live.id, status: 'planned' })
    },

    /**
     * 记一次"派活没送到"（契约 01 #35）：只写原因，**不改任务状态**。
     *
     * 它由 `myteam_task_assign` 在回滚之后调用——那时 `task.revoked` 已经把任务收回 `planned`，
     * 这一条只是让原因留下来。写失败不应把"派活失败"变成"派活失败且数据坏了"，
     * 所以调用方会吞掉它的错误并附一句说明（见 tools/task.js）。
     *
     * @param {import('../domain/projection/core.js').Projection} projection
     * @param {any} actor
     * @param {{ taskId: string, memberId: string, attemptId?: string | null, reason: string }} input
     */
    async noteDispatchFailure(projection, actor, input) {
      const authorized = requireCaptain(actor)
      if (!authorized.ok) return authorized
      const record = projection.entities.get(`task__${input.taskId}`)
      if (!record || record.state !== ENTITY_STATE.OK) {
        return fail('NOT_FOUND', `task "${input.taskId}" does not exist or is unreadable`)
      }
      const event = createEvent({
        type: 'task.dispatch.failed',
        actor,
        at: deps.clock.now(),
        entity: { kind: 'task', id: input.taskId },
        revision: record.revision + 1,
        payload: {
          memberId: input.memberId,
          attemptId: input.attemptId ?? null,
          reason: input.reason,
        },
      })
      const written = await appendOne(projection, event)
      if (!written.ok) return written
      return ok({ taskId: input.taskId, .../** @type {any} */ (written).value })
    },

    /**
     * T6 取消任务：非终态才能取消；**不解除下游**（下游会一直等一个永远不会 done 的前置——
     * 这是事实，面板把 cancelled 画成终态而不是"没做"）。
     *
     * 有活跃 Attempt 时拒绝：成员还在干活，先 interrupt 或等它交卷，
     * 否则"取消"只是把状态改了、人还在写文件。
     *
     * @param {import('../domain/projection/core.js').Projection} projection
     * @param {any} actor
     * @param {{ taskId: string, reason?: string }} input
     */
    async cancelTask(projection, actor, input) {
      const authorized = requireCaptain(actor)
      if (!authorized.ok) return authorized

      const record = projection.entities.get(`task__${input.taskId}`)
      if (!record || record.state !== ENTITY_STATE.OK) {
        return fail('NOT_FOUND', `task "${input.taskId}" does not exist or is unreadable`)
      }
      const task = record.data
      if (!canApply(task.status, 'cancel')) {
        return fail(
          'INVALID_TRANSITION',
          `task "${input.taskId}" is ${task.status}; only a non-done task can be cancelled`,
        )
      }
      const live = (task.attempts ?? []).find((/** @type {any} */ attempt) => attempt.outcome === undefined)
      if (live) {
        return fail(
          'INVALID_TRANSITION',
          `task "${input.taskId}" still has a live attempt (${live.id}); interrupt it or wait for the verdict, then cancel`,
        )
      }

      const event = createEvent({
        type: 'task.cancelled',
        actor,
        at: deps.clock.now(),
        entity: { kind: 'task', id: input.taskId },
        revision: record.revision + 1,
        payload: { reason: input.reason ?? null },
      })
      const written = await appendOne(projection, event)
      if (!written.ok) return written
      return ok({ taskId: input.taskId, status: 'cancelled' })
    },

    async completeTask(projection, actor, input) {
      const authorized = requireCaptain(actor)
      if (!authorized.ok) return authorized

      // 有 ChangeLog 就**自己算**；没有才退回到"调用方给了结论"。
      // 顺序不能反：先信调用方再算，等于给自己留了一个"忘了就默认通过"的口子。
      let scopeOk = input.scopeOk
      let scope = null
      if (deps.changeLog) {
        const checked = await scopeOfImpl(projection, { taskId: input.taskId, attemptId: input.attemptId }, deps)
        if (!checked.ok) return checked
        scope = /** @type {any} */ (checked).value
        scopeOk = scope.ok
      }

      const planned = planCompletion(projection, { ...input, scopeOk: /** @type {any} */ (scopeOk) })
      if (!planned.ok) {
        if (scope && !scope.ok) {
          // 越界时把"越了哪些"带上，否则队长只知道"不行"
          return fail(
            'OUT_OF_SCOPE_WRITE',
            `${planned.error.message} — violations: ${scope.violations
              .map((item) => `${String(item.path ?? item.rawPath)} (${item.source})`)
              .join(', ')}`,
          )
        }
        return planned
      }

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
/**
 * 分配（F10）的规则 —— 纯函数。
 *
 * 一条分配要同时过五关，而这五关来自五个不同的地方：
 *
 * | 关 | 判据 | 依据 |
 * |---|---|---|
 * | 状态 | 只有 `planned` 能派 | T2（`task-machine.TRANSITIONS`） |
 * | 依赖 | 依赖全 `done` | T6 —— **`cancelled` 不算 done** |
 * | 成员 | 存在、可读、`active` | M4 |
 * | 并发 | 在跑/gate 任务数 < 团队 `concurrency`（可 `force` 绕过） | 契约 07 §7.2 R3 |
 * | 边界 | 任务 zone ⊆ 成员写集 | C18 |
 * | 会话 | 有会话才能开工 | G3（没有会话的 Attempt 事后审不了） |
 *
 * ## 为什么"边界"这一关要过 zone 映射
 *
 * 任务的 `zone` 是**名字**，成员的 `writeSet` 是**路径**。中间必须过一遍项目的 zone 映射，
 * 否则 C18 就退化成字符串比较（`'frontend' === 'src/web/**'`，永远假）。
 * 这也是为什么这条规则要 `zoneMap` —— 它不是在读项目配置，是在做**类型转换**。
 *
 * ## `fromSeq` 必填，不默认 0
 *
 * T9 的越界核对区间是 `[attempt.fromSeq, attempt.toSeq]`。给它默认 0 的后果不是"少查一点"，
 * 而是**每次核对都会把整个会话历史当成这次 attempt 改的**——误报，而且报得很有说服力。
 * 所以宁可让人显式传（真实现里从 P10 `Sessions.currentSeq` 读）。
 */

import { depsSatisfied } from './dag.js'
import { fail, ok } from '../kernel/result.js'
import { canApply } from './task-machine.js'
import { requireCompleteGraph, requireTask } from './task-plan.js'
import { isWithin, resolveWriteSet } from './writeset.js'
import { ENTITY_STATE, listOf } from './projection/core.js'

/**
 * 分配前的全部判定，成功时返回 `task.assigned` 的 payload。
 *
 * @param {import('./projection/core.js').Projection} projection
 * @param {{ taskId: string, memberId: string, sessionRef?: unknown, fromSeq?: number, zoneMap: { zones: Record<string, readonly string[]> }, concurrency?: number, force?: boolean }} spec
 * @returns {{ ok: true, value: object } | { ok: false, error: { code: string, message: string, retryable: boolean } }}
 */
export function planAssignment(projection, spec) {
  if (!Number.isInteger(spec.fromSeq) || /** @type {number} */ (spec.fromSeq) < 0) {
    return fail(
      'INVALID_PAYLOAD',
      'assign needs the session seq this attempt starts at (fromSeq, integer >= 0); ' +
        'defaulting it to 0 would make the later out-of-scope check compare against the whole history (T9)',
    )
  }

  const found = requireTask(projection, spec.taskId, 'task')
  if (!found.ok) return found
  const task = /** @type {any} */ (found).value

  if (!canApply(task.status, 'assign')) {
    return fail(
      'INVALID_TRANSITION',
      `task "${spec.taskId}" is ${task.status}; only a planned task can be assigned ` +
        '(a running one already has an attempt, a finished one is closed)',
    )
  }

  const complete = requireCompleteGraph(projection)
  if (!complete.ok) return complete

  // T6：只有 done 能解锁；cancelled 的上游不解除下游
  const statusById = new Map(
    listOf(projection, 'task')
      .filter((record) => record.state === ENTITY_STATE.OK)
      .map((record) => [record.id, record.data.status]),
  )
  if (!depsSatisfied({ id: task.id, deps: task.deps ?? [] }, statusById)) {
    const waiting = (task.deps ?? []).filter((dep) => statusById.get(dep) !== 'done')
    return fail(
      'TASK_NOT_READY',
      `task "${spec.taskId}" still waits on ${waiting.join(', ')}; ` +
        'a task can only start when every dependency is done',
      true,
    )
  }

  const memberRecord = projection.entities.get(`member__${spec.memberId}`)
  if (!memberRecord) return fail('NOT_FOUND', `member "${spec.memberId}" does not exist`)
  if (memberRecord.state !== ENTITY_STATE.OK) {
    return fail(
      'ENTITY_UNAVAILABLE',
      `member "${spec.memberId}" exists but cannot be read (${memberRecord.reason?.message ?? 'no reason recorded'}); ` +
        'repair it first (C29)',
    )
  }
  const member = memberRecord.data
  if (member.status !== 'active') {
    return fail('MEMBER_NOT_ACTIVE', `member "${spec.memberId}" is ${member.status}; cannot take new work`)
  }

  // 并发闸门（契约 07 §7.2 R3）：成员手上在跑/待裁决的任务数 < 团队 concurrency（默认 1）。
  // 这是**真闸门**，不是建议——一个人同时压太多活，每一件都做不深。队长确实要超载时用 force 显式绕过，
  // 返回里写明绕过了哪一条（模型把它当一次有意的超载记录，而不是无意的重复派活）。
  // 上限从这支队的 concurrency 读（建队时从蓝图固化）；调用方显式传了 `spec.concurrency` 则听调用方的。
  const teamRecord = projection.entities.get(`team__${member.teamId}`)
  const teamConcurrency = teamRecord?.state === ENTITY_STATE.OK ? /** @type {any} */ (teamRecord).data?.concurrency : null
  const concurrency =
    Number.isInteger(spec.concurrency) && /** @type {number} */ (spec.concurrency) >= 1
      ? /** @type {number} */ (spec.concurrency)
      : Number.isInteger(teamConcurrency) && /** @type {number} */ (teamConcurrency) >= 1
        ? /** @type {number} */ (teamConcurrency)
        : 1
  let active = 0
  for (const record of listOf(projection, 'task')) {
    if (record.state !== ENTITY_STATE.OK) continue
    const data = record.data
    if (data.assignee?.memberId !== spec.memberId) continue
    // 在跑 / 待裁决才算占位；done / cancelled / archived 不占
    if (data.status === 'running' || data.status === 'gate') active += 1
  }
  if (active >= concurrency && spec.force !== true) {
    return fail(
      'CONCURRENCY_EXCEEDED',
      `member "${spec.memberId}" already has ${active}/${concurrency} task(s) running or waiting for review; ` +
        `assigning another would exceed the team's concurrency. Pick a different member, or pass force:true to ` +
        'overload this one on purpose',
      true,
    )
  }

  // C18：任务 zone ⊆ 成员写集。任务没写 zone 就表示"不限定区域"，直接过。
  if (task.zone !== null && task.zone !== undefined) {
    const zonePatterns = resolveWriteSet([task.zone], spec.zoneMap)
    if (!zonePatterns.ok) return zonePatterns
    const needed = /** @type {any} */ (zonePatterns).value
    if (!isWithin(needed, { zones: [], patterns: member.writeSet?.patterns ?? [] })) {
      return fail(
        'OUT_OF_SCOPE_WRITE',
        `task "${spec.taskId}" is in zone "${task.zone}" (${needed.patterns.join(', ')}), which is outside ` +
          `member "${spec.memberId}"'s write set (${(member.writeSet?.patterns ?? []).join(', ') || 'read-only'}); ` +
          'appoint someone whose role covers that area, or narrow the task',
      )
    }
  }

  const sessionRef = spec.sessionRef ?? member.sessionRef ?? null
  if (!sessionRef) {
    return fail(
      'NOT_FOUND',
      `member "${spec.memberId}" has no session bound and none was given; ` +
        'an attempt without a session cannot be audited afterwards (G3), so it is not created',
    )
  }

  const generation = (task.attempts ?? []).length + 1
  return ok({
    memberId: spec.memberId,
    // G7：AttemptId = `${taskId}#${generation}`，天然唯一、可排序、看得出第几次
    attemptId: `${task.id}#${generation}`,
    sessionRef,
    fromSeq: spec.fromSeq,
  })
}
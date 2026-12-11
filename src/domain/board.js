/**
 * 看板查询（04 §3.6 / D1′）—— 纯派生视图，不落任何东西。
 *
 * `ready` 和 `blocked` **不是存储态**：一个任务是否就绪，完全由"依赖是否全部 done"决定。
 * 存下来就要同步，同步就会漂移——所以它们只在这里算出来，一次也不写回。
 *
 * ## 坏实体必须看得见
 *
 * 一个 `unavailable` 的任务**不能**从看板上消失。消失的后果是队长以为"没人干这个"，
 * 于是重复派活；而真相是"这条记录坏了，需要人修"（C29）。所以它单独一栏，
 * 并且 `degraded: true` 让面板有机会说清楚。
 */

import { blockedTasks, readyTasks } from './dag.js'
import { ENTITY_STATE, listOf } from './projection/core.js'
import { viewColumn } from './task-machine.js'

/** 看板的六列：五列静态 + 一个"卡住"（它其实是 planned 的细分）。 */
export const BOARD_COLUMNS = Object.freeze(['ready', 'blocked', 'running', 'gate', 'done', 'cancelled'])

/**
 * @param {import('./projection/core.js').Projection} projection
 * @returns {{
 *   degraded: boolean,
 *   unavailable: { id: string, reason: unknown }[],
 *   columns: Record<string, string[]>,
 *   tasks: any[],
 *   totals: Record<string, number>,
 * }}
 */
export function buildBoard(projection) {
  const records = listOf(projection, 'task')
  const readable = records.filter((record) => record.state === ENTITY_STATE.OK)
  const unavailable = records
    .filter((record) => record.state !== ENTITY_STATE.OK)
    .map((record) => ({ id: record.id, reason: record.reason ?? null }))

  const nodes = readable.map((record) => ({
    id: record.id,
    deps: [...(record.data.deps ?? [])],
    status: record.data.status,
  }))

  const ready = new Set(readyTasks(nodes))
  const waiting = new Map(blockedTasks(nodes).map((entry) => [entry.id, entry.waitingFor]))

  // 详情页要的东西一次带全：验收标准、尝试、裁决、证据（证据是独立实体）。
  const evidence = listOf(projection, 'evidence')
    .filter((record) => record.state === ENTITY_STATE.OK)
    .map((record) => ({
      id: record.id,
      taskId: record.data?.taskId ?? null,
      attemptId: record.data?.attemptId ?? null,
      kind: record.data?.kind ?? null,
      summary: record.data?.summary ?? null,
    }))

  const tasks = readable.map((record) => ({
    id: record.id,
    title: record.data.title,
    status: record.data.status,
    view: viewColumn(record.data, ready.has(record.id)),
    // 来源：任务是从哪条工作流模板、哪个 Run 铺出来的。派活时工作单会告诉成员，
    // 面板也得说——否则人在任务页看不出它属于哪条链（契约 07 §五）。
    templateKey: record.data.templateKey ?? null,
    templateRoleId: record.data.templateRoleId ?? null,
    runId: record.data.runId ?? null,
    // 派活没送到时的最近一次原因（契约 01 #35）。没有就是 null——面板据此决定画不画那一行。
    lastDispatchFailure: Array.isArray(record.data.dispatchFailures) && record.data.dispatchFailures.length > 0
      ? record.data.dispatchFailures[record.data.dispatchFailures.length - 1]
      : null,
    dispatchFailureCount: Array.isArray(record.data.dispatchFailures) ? record.data.dispatchFailures.length : 0,
    dispatchFailures: (Array.isArray(record.data.dispatchFailures) ? record.data.dispatchFailures : []).map((item) => ({
      memberId: item.memberId ?? null,
      attemptId: item.attemptId ?? null,
      reason: item.reason ?? '',
      at: item.at ?? null,
    })),
    // 卡在谁身上要比"卡住了"具体：面板直接显示这一串 id
    waitingFor: waiting.get(record.id) ?? [],
    assignee: record.data.assignee?.memberId ?? null,
    zone: record.data.zone ?? null,
    deps: [...(record.data.deps ?? [])],
    revision: record.revision,
    priority: record.data.priority ?? null,
    acceptance: [...(record.data.acceptance ?? [])],
    archivedAt: record.data.archivedAt ?? null,
    attempts: (record.data.attempts ?? []).map((attempt) => ({
      id: attempt.id,
      generation: attempt.generation ?? null,
      sessionId: attempt.sessionId ?? null,
      startedAt: attempt.startedAt ?? null,
      endedAt: attempt.endedAt ?? null,
      outcome: attempt.outcome ?? null,
    })),
    verdicts: (record.data.verdicts ?? []).slice(-3).map((verdict) => ({
      attemptId: verdict.attemptId ?? null,
      outcome: verdict.outcome ?? null,
      note: verdict.note ?? null,
    })),
    evidence: evidence.filter((entry) => entry.taskId === record.id),
    createdAt: record.data.createdAt ?? null,
  }))

  /** @type {Record<string, string[]>} */
  const columns = Object.fromEntries(BOARD_COLUMNS.map((column) => [column, []]))
  for (const task of tasks) columns[task.view].push(task.id)

  /** @type {Record<string, number>} */
  const totals = Object.fromEntries(BOARD_COLUMNS.map((column) => [column, columns[column].length]))
  totals.total = tasks.length
  totals.unavailable = unavailable.length

  return { degraded: unavailable.length > 0, unavailable, columns, tasks, totals }
}
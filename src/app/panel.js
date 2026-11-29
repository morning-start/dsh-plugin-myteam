/**
 * 面板数据（批 8 的"面板"一半）—— 纯派生，一次给全。
 *
 * 面板要的不是"一个查询一个接口"，而是**同一时刻的一整张图**：
 * 团队、成员、任务、命令、坏实体。分成多个接口必然出现"队伍已经变了、任务还是旧的"，
 * 而面板最擅长的就是把这种不一致显示成"看起来正常"。
 *
 * ## 一个 `rev` 让轮询有意义
 *
 * D31 说过面板用轮询 + `projectionRevision`，不用流式。所以快照带一个 `rev`：
 * 事件条数。面板每次轮询比这个数，变了才重渲染——**没有它，轮询就只能整页重画**。
 *
 * ## 坏实体永远在顶层
 *
 * `unavailable` 不与正常数据混在一起，也不被过滤掉：它是"这份快照不完整"的证据，
 * 面板必须有能力把它显示出来（P4）。
 */

import { buildBoard } from '../domain/board.js'
import { commandView } from '../domain/drain.js'
import { ENTITY_STATE, listOf } from '../domain/projection/core.js'

/**
 * @param {import('../domain/projection/core.js').Projection} projection
 * @param {{ now?: number }} [options]
 */
export function buildPanelSnapshot(projection, options = {}) {
  /** @param {string} kind */
  const rows = (kind) => listOf(projection, kind)

  const unavailable = []
  for (const kind of ['team', 'member', 'task', 'command', 'evidence', 'project']) {
    for (const record of rows(kind)) {
      if (record.state === ENTITY_STATE.OK) continue
      unavailable.push({
        kind,
        id: record.id,
        code: record.reason?.code ?? 'ENTITY_UNAVAILABLE',
        message: record.reason?.message ?? 'cannot be folded',
      })
    }
  }

  const teams = rows('team')
    .filter((record) => record.state === ENTITY_STATE.OK)
    .map((record) => ({
      id: record.id,
      name: record.data.name,
      goal: record.data.goal,
      status: record.data.status,
      captain: { sessionId: record.data.captain?.sessionId ?? null, status: record.data.captain?.status ?? null },
    }))

  const members = rows('member')
    .filter((record) => record.state === ENTITY_STATE.OK)
    .map((record) => ({
      id: record.id,
      teamId: record.data.teamId,
      roleId: record.data.roleId,
      instanceName: record.data.instanceName,
      status: record.data.status,
      readOnly: (record.data.writeSet?.patterns ?? []).length === 0,
      patterns: [...(record.data.writeSet?.patterns ?? [])],
      parentId: record.data.parentId ?? null,
      hasSession: Boolean(record.data.sessionRef),
      // 违规计数是**提示**：真正的判据是完成时的事后核（F16）
      violations: record.data.violations ?? 0,
    }))

  const commands = rows('command')
    .filter((record) => record.state === ENTITY_STATE.OK)
    .map((record) => ({
      id: record.id,
      taskId: record.data.taskId,
      attemptId: record.data.attemptId,
      fromMemberId: record.data.fromMemberId,
      kind: record.data.kind,
      // 显示态要推导：`submit` 被消费时不写 command.applied（T8）
      view: commandView(record, projection, options.now),
      expiresAt: record.data.expiresAt ?? null,
    }))

  const board = buildBoard(projection)

  return {
    // 轮询用它判断"变了没有"（D31）
    rev: [...projection.entities.values()].reduce((sum, record) => sum + (record.revision ?? 0), 0),
    degraded: unavailable.length > 0,
    unavailable,
    teams,
    members,
    commands,
    board,
    totals: {
      teams: teams.length,
      members: members.length,
      membersActive: members.filter((member) => member.status === 'active').length,
      commandsPending: commands.filter((command) => command.view === 'pending').length,
      tasks: board.totals.total,
      unavailable: unavailable.length,
    },
  }
}
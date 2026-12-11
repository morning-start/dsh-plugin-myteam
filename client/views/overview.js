/**
 * 概览页：四块计数 + 计划横幅 + 团队卡。
 *
 * 签名 `renderOverview({ h, snapshot, go, ui })`：
 * - `h` 由入口注入（生成物里是 React.createElement）；
 * - `ui` 是共享组件（`ChipRow` / `Unavailable`），避免视图之间互相 import。
 * 数据只来自快照；点击只通过 `go(pageId)` 切页。
 */

import { STATUS_ZH, statusDot } from '../format.js'

/** 四块计数：团队 / 任务 / 在册成员 / 待处理命令。 */
export function StatCards({ h, snapshot }) {
  const totals = snapshot.totals ?? {}
  const board = snapshot.board ?? { columns: {} }
  const running = (board.columns?.running ?? []).length
  const waiting = (board.columns?.gate ?? []).length
  const allTeams = snapshot.teams ?? []
  const dissolved = allTeams.filter((team) => team.status === 'dissolved').length
  const items = [
    {
      label: '团队',
      // 只报在册：解散是终态，混进总数会让"4 个团队"里两支其实已经没了（台账 §4.6）
      value: totals.teamsActive ?? allTeams.filter((team) => team.status === 'active').length,
      note: dissolved > 0 ? `另有 ${dissolved} 支已解散` : `${(snapshot.members ?? []).length} 名成员`,
    },
    { label: '任务', value: totals.tasks ?? 0, note: `${running} 个在跑 · ${waiting} 个待裁决` },
    { label: '在册成员', value: totals.membersActive ?? 0, note: '可接活的人' },
    { label: '待处理命令', value: totals.commandsPending ?? 0, note: '工作单队列' },
  ]
  return h(
    'div',
    { className: 'mt-grid mt-c4' },
    items.map((item) =>
      h(
        'div',
        { key: item.label, className: 'mt-card mt-stat' },
        h('div', { className: 'mt-desc' }, item.label),
        h('div', { className: 'mt-num' }, String(item.value)),
        h('div', { className: 'mt-desc', style: { marginTop: 2, marginBottom: 0 } }, item.note),
      ),
    ),
  )
}

export function renderOverview({ h, snapshot, go, ui }) {
  const allTeams = snapshot.teams ?? []
  // 概览只铺在册团队：已解散的留在团队页看历史，不占这里的位置
  const teams = allTeams.filter((team) => team.status !== 'dissolved')
  const dissolved = allTeams.length - teams.length
  const planned = (snapshot.runs ?? []).filter((run) => run.status === 'planned')
  return h(
    'div',
    null,
    StatCards({ h, snapshot }),
    planned.length > 0
      ? h(
          'div',
          { className: 'mt-banner plan' },
          h('span', { className: 'mt-banner-ic' }, '!'),
          h(
            'div',
            null,
            h('b', null, `${planned.length} 个计划等你确认`),
            h('span', null, '计划批准只有人能点；批准之后 Run 才会开始。'),
          ),
          h('span', { className: 'mt-grow' }),
          h('button', { type: 'button', className: 'mt-btn', onClick: () => go('runs') }, '去确认'),
        )
      : null,
    h(ui.Unavailable, { snapshot }),
    h(
      'div',
      { className: 'mt-layer' },
      h('b', null, '团队'),
      h('span', null, dissolved > 0 ? `${teams.length} 个在册 · ${dissolved} 支已解散` : `${teams.length} 个`),
      h('i'),
      h('button', { type: 'button', className: 'mt-ibtn', onClick: () => go('team') }, '看名册'),
    ),
    teams.length === 0
      ? h('div', { className: 'mt-empty' }, '还没有团队。让队长在会话里调用 myteam_create_team。')
      : h(
          'div',
          { className: 'mt-grid mt-c2' },
          teams.map((team) => {
            const roster = (snapshot.members ?? []).filter((member) => member.teamId === team.id)
            // 名册只算在册的人：released / archived 归「已离开」，由团队页单独列，别让总览数字虚高。
            const members = roster.filter((member) => member.status !== 'released' && member.status !== 'archived')
            const left = roster.length - members.length
            return h(
              'div',
              { key: team.id, className: 'mt-card' },
              h(
                'div',
                { style: { display: 'flex', alignItems: 'center', gap: 8 } },
                h('span', { className: statusDot(team.status) }),
                h('span', { className: 'mt-nm' }, team.name || team.id),
                h('span', { className: 'mt-tag' }, STATUS_ZH[team.status] ?? team.status),
                h('span', { className: 'mt-grow' }),
                h('span', { className: 'mt-tag' }, `${members.length} 人`),
                left > 0 ? h('span', { className: 'mt-tag' }, `${left} 已离开`) : null,
              ),
              h(
                'div',
                { className: 'mt-mono', style: { marginTop: 4, opacity: 0.75 } },
                team.goal || '（没有目标）',
              ),
              members.length === 0
                ? null
                : h(
                    'div',
                    { className: 'mt-kws' },
                    members
                      .slice(0, 6)
                      .map((member) =>
                        h('span', { key: member.id, className: 'mt-kw' }, member.instanceName || member.roleId),
                      ),
                  ),
            )
          }),
        ),
  )
}
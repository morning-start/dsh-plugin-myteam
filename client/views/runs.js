/**
 * 运行列表：每个 Run 一张卡（状态 / 工作流 / 完成条件 / 进度 / 三个 rev）。
 * 详情在 `run-detail.js`；这里只负责列表与 `onOpen(runId)`。
 */

import { RUN_STATUS_ZH, statusDot } from '../format.js'

export function renderRuns({ h, snapshot, onOpen, ui }) {
  const runs = snapshot.runs ?? []
  const taskById = new Map((snapshot.board?.tasks ?? []).map((task) => [task.id ?? task.taskId, task]))
  const running = runs.filter((run) => run.status === 'running').length
  const planned = runs.filter((run) => run.status === 'planned').length

  return h(
    'div',
    null,
    h(ui.Unavailable, { snapshot }),
    runs.length === 0
      ? h('div', { className: 'mt-empty' }, '还没有 Run。让队长在会话里调用 myteam_run_create。')
      : h(
          'div',
          null,
          h(
            'p',
            { className: 'mt-mem-sub' },
            h('span', null, `${runs.length} 个 Run`),
            h('i', { className: 'mt-sep' }),
            h('span', null, `${running} 个进行中`),
            h('i', { className: 'mt-sep' }),
            h('span', null, `${planned} 个待批准`),
          ),
          h(
            'div',
            { className: 'mt-runs', style: { marginTop: 12 } },
            runs.map((run) => {
              const mappedIds = [...new Set((run.taskMap ?? []).flatMap((entry) => entry.taskIds ?? []))]
              const done = mappedIds.filter((id) => taskById.get(id)?.status === 'done').length
              const pct = mappedIds.length > 0 ? Math.round((done / mappedIds.length) * 100) : 0
              return h(
                'button',
                {
                  key: run.id,
                  type: 'button',
                  className: 'mt-card mt-run',
                  onClick: () => onOpen(run.id),
                  style: { textAlign: 'left', width: '100%' },
                },
                h(
                  'div',
                  { className: 'mt-mcard-h' },
                  h('span', { className: statusDot(run.status) }),
                  h('span', { className: 'mt-nm' }, run.id),
                  h('span', { className: 'mt-tag' }, RUN_STATUS_ZH[run.status] ?? run.status),
                  h('span', { className: 'mt-grow' }),
                  h(
                    'span',
                    { className: 'mt-mono', style: { opacity: 0.7, maxWidth: '42%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } },
                    run.workflowId,
                  ),
                ),
                h('p', { className: 'mt-purpose', title: run.completionCondition }, run.completionCondition || '（未写完成条件）'),
                h('div', { className: 'mt-progress' }, h('i', { style: { width: `${pct}%` } })),
                h(
                  'div',
                  { className: 'mt-run-meta' },
                  h('span', null, `${done} / ${mappedIds.length} 完成`),
                  h('span', null, `定义 rev ${run.workflowRevision ?? '—'}`),
                  h('span', null, `完成条件 rev ${run.completionRevision ?? '—'}`),
                  h('span', null, `configRev ${run.configRev ?? '—'}`),
                ),
              )
            }),
          ),
        ),
  )
}
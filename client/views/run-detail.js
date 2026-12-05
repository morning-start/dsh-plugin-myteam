/**
 * Run 详情：状态头、人类专属的「批准并开跑」两步确认、定义快照与任务映射。
 *
 * 批准只对 `planned` 出现——`run.started` 是人专属事件，按钮走会话命令而不是工具。
 */

import { RUN_STATUS_ZH, STATUS_ZH, statusDot, timeOf } from '../format.js'

export function renderRunDetail({ h, run, snapshot, onBack, approval }) {
  const row = (label, value) =>
    [h('dt', { key: `${label}-k` }, label), h('dd', { key: `${label}-v` }, value)]
  const map = run.taskMap ?? []
  const taskById = new Map((snapshot.board?.tasks ?? []).map((task) => [task.id ?? task.taskId, task]))
  const planned = run.status === 'planned'
  return h(
    'div',
    null,
    h('button', { type: 'button', className: 'mt-back', onClick: onBack }, '‹ 返回运行'),
    h(
      'div',
      { className: 'mt-mcard-h', style: { marginBottom: 10 } },
      h('span', { className: statusDot(run.status) }),
      h('span', { className: 'mt-nm', style: { fontSize: 15 } }, run.id),
      h('span', { className: 'mt-tag' }, RUN_STATUS_ZH[run.status] ?? run.status),
      h('span', { className: 'mt-grow' }),
      h('span', { className: 'mt-mono', style: { opacity: 0.7 } }, `configRev ${run.configRev ?? '—'}`),
    ),
    planned
      ? h(
          'div',
          { className: 'mt-actions' },
          approval?.confirming
            ? h(
                'button',
                {
                  type: 'button',
                  className: 'mt-btn primary',
                  disabled: approval.busy,
                  onClick: () => approval.onApprove(run.id),
                },
                approval.busy ? '批准中…' : '确认批准（不可撤回）',
              )
            : h(
                'button',
                {
                  type: 'button',
                  className: 'mt-btn primary',
                  disabled: approval?.busy,
                  onClick: () => approval?.onAsk(run.id),
                },
                '批准并开跑',
              ),
          approval?.confirming
            ? h('button', { type: 'button', className: 'mt-btn', onClick: approval.onCancel }, '取消')
            : null,
          h('span', { className: 'mt-note' }, '批准后不能回到计划中；这一步只有人能点。'),
        )
      : null,
    approval?.error ? h('div', { className: 'mt-action-err' }, approval.error) : null,
    h(
      'dl',
      { className: 'mt-dl' },
      row('团队', run.teamId ?? '—'),
      row('工作流', run.workflowId ?? '—'),
      row('定义 rev', String(run.workflowRevision ?? '—')),
      row('定义 hash', h('span', { className: 'mt-mono', style: { wordBreak: 'break-all' } }, run.workflowHash ?? '—')),
      row('完成条件', run.completionCondition || '（未写）'),
      row('完成条件 rev', String(run.completionRevision ?? '—')),
      row('创建 / 更新', `${timeOf(run.createdAt)} / ${timeOf(run.updatedAt)}`),
    ),
    h(
      'div',
      { className: 'mt-layer' },
      h('b', null, '任务映射'),
      h('span', null, `${map.length} 个模板键`),
      h('i'),
    ),
    map.length === 0
      ? h('div', { className: 'mt-empty' }, '还没有任务映射。')
      : h(
          'div',
          { className: 'mt-runs' },
          map.map((entry) =>
            h(
              'div',
              { key: entry.templateKey, className: 'mt-card' },
              h('div', { className: 'mt-mono' }, entry.templateKey),
              h(
                'div',
                { className: 'mt-kws' },
                (entry.taskIds ?? []).map((id) =>
                  h(
                    'span',
                    { key: id, className: 'mt-kw mt-mono' },
                    `${id} · ${STATUS_ZH[taskById.get(id)?.status] ?? taskById.get(id)?.status ?? '未找到'}`,
                  ),
                ),
              ),
            ),
          ),
        ),
  )
}
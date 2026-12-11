/**
 * 「待确认」页：计划批准 / 待裁决任务 / 知识提案 / 待处理命令。
 *
 * 纯展示：批准的两步状态（confirmingId / busy / error）由入口持有，
 * 这里只按 props 渲染并回调 `onAsk` / `onApprove` / `onCancel` / `onOpenRun` / `onOpenTask`。
 *
 * **为什么「待裁决任务」也在这里**：成员交卷后任务停在 `gate`，只有队长 review 才往下走。
 * 它是最容易让人以为"系统卡住了"的一种状态——任务页上它只是看板一列，
 * 而这一页的承诺是"等你确认的事都在这里"。
 */

import { shortId } from '../format.js'

export function renderApproval({
  h,
  snapshot,
  confirmingId,
  busy,
  error,
  onAsk,
  onApprove,
  onCancel,
  onOpenRun,
  onOpenTask,
}) {
  const planned = (snapshot.runs ?? []).filter((run) => run.status === 'planned')
  const waiting = (snapshot.board?.tasks ?? []).filter((task) => task.status === 'gate')
  const proposed = (snapshot.knowledge ?? []).filter((entry) => entry.status === 'proposed')
  const pending = (snapshot.commands ?? []).filter((command) => command.view === 'pending')
  const total = planned.length + waiting.length + proposed.length + pending.length

  if (total === 0) {
    return h('div', { className: 'mt-empty' }, '没有等你确认的事。计划批准、待裁决任务、知识提案、成员命令都会在这里出现。')
  }

  return h(
    'div',
    null,
    h(
      'p',
      { className: 'mt-mem-sub' },
      h('span', null, `计划待批准 ${planned.length}`),
      h('i', { className: 'mt-sep' }),
      h('span', null, `待裁决 ${waiting.length}`),
      h('i', { className: 'mt-sep' }),
      h('span', null, `知识提案 ${proposed.length}`),
      h('i', { className: 'mt-sep' }),
      h('span', null, `待处理命令 ${pending.length}`),
    ),
    error ? h('div', { className: 'mt-action-err', style: { marginTop: 10 } }, error) : null,
    planned.length > 0
      ? h(
          'div',
          null,
          h('div', { className: 'mt-layer' }, h('b', null, '计划批准'), h('span', null, '只有人能点'), h('i')),
          planned.map((run) =>
            h(
              'div',
              { key: run.id, className: 'mt-card', style: { marginTop: 8 } },
              h(
                'div',
                { className: 'mt-team-h' },
                h('span', { className: 'mt-dot gate' }),
                h('b', { className: 'mt-mono' }, run.id),
                h('span', { className: 'mt-tag' }, '计划中'),
                h('span', { className: 'mt-grow' }),
                h('button', { type: 'button', className: 'mt-btn', onClick: () => onOpenRun(run.id) }, '看详情'),
              ),
              h('div', { className: 'mt-task-m', style: { marginTop: 6 } }, run.workflowId),
              h('div', { className: 'mt-muted-sm', style: { marginTop: 4 } }, run.completionCondition || '（未写完成条件）'),
              h(
                'div',
                { className: 'mt-actions', style: { marginTop: 8 } },
                confirmingId === run.id
                  ? [
                      h(
                        'button',
                        { key: 'yes', type: 'button', className: 'mt-btn primary', disabled: busy, onClick: () => onApprove(run.id) },
                        busy ? '批准中…' : '确认批准',
                      ),
                      h('button', { key: 'no', type: 'button', className: 'mt-btn', onClick: onCancel }, '取消'),
                    ]
                  : h(
                      'button',
                      { key: 'ask', type: 'button', className: 'mt-btn primary', onClick: () => onAsk(run.id) },
                      '批准并开跑',
                    ),
              ),
            ),
          ),
        )
      : null,
    waiting.length > 0
      ? h(
          'div',
          null,
          h(
            'div',
            { className: 'mt-layer' },
            h('b', null, '待裁决任务'),
            h('span', null, '成员已交卷，等队长 myteam_review'),
            h('i'),
          ),
          waiting.map((task) => {
            const attempts = Array.isArray(task.attempts) ? task.attempts.length : 0
            const evidence = Array.isArray(task.evidence) ? task.evidence.length : 0
            return h(
              'div',
              { key: task.id, className: 'mt-card', style: { marginTop: 8 } },
              h(
                'div',
                { className: 'mt-team-h' },
                h('span', { className: 'mt-dot gate' }),
                h('b', null, task.title || task.id),
                h('span', { className: 'mt-tag' }, '待裁决'),
                h('span', { className: 'mt-mono', style: { opacity: 0.7 } }, shortId(task.id)),
                h('span', { className: 'mt-grow' }),
                h(
                  'button',
                  { type: 'button', className: 'mt-btn', onClick: () => onOpenTask?.(task.id) },
                  '去裁决',
                ),
              ),
              h(
                'div',
                { className: 'mt-muted-sm', style: { marginTop: 4 } },
                `${task.assignee ? shortId(task.assignee) : '未指派'} · ${attempts} 次尝试 · ${evidence} 条证据` +
                  (task.zone ? ` · ${task.zone}` : ''),
              ),
            )
          }),
        )
      : null,
    proposed.length > 0
      ? h(
          'div',
          null,
          h('div', { className: 'mt-layer' }, h('b', null, '知识提案'), h('span', null, '采纳由队长决定'), h('i')),
          proposed.map((entry) =>
            h(
              'div',
              { key: entry.id, className: 'mt-card', style: { marginTop: 8 } },
              h(
                'div',
                { className: 'mt-team-h' },
                h('span', { className: 'mt-dot idle' }),
                h('b', null, entry.title),
                h('span', { className: 'mt-tag' }, '待采纳'),
                h('span', { className: 'mt-team-n' }, `${(entry.evidenceIds ?? []).length} 条证据`),
              ),
              h('div', { className: 'mt-muted-sm', style: { marginTop: 4 } }, entry.body),
            ),
          ),
        )
      : null,
    pending.length > 0
      ? h(
          'div',
          null,
          h('div', { className: 'mt-layer' }, h('b', null, '待处理命令'), h('span', null, '队长 drain 之后才生效'), h('i')),
          h(
            'div',
            { className: 'mt-card', style: { marginTop: 8 } },
            pending.map((command) =>
              h(
                'div',
                { key: command.id, className: 'mt-line' },
                h('span', { className: 'mt-line-tx' }, `${command.kind} · ${command.taskId}`),
                h('span', { className: 'mt-line-meta' }, command.fromMemberId ?? ''),
              ),
            ),
          ),
        )
      : null,
  )
}
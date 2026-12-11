/**
 * Run 详情：状态头、人类专属的「批准并开跑」两步确认、定义快照，以及**编排**。
 *
 * 编排是给队长看的那一屏：按依赖层级分组（同层可以并行），每张卡写状态、在谁手上，
 * 以及"建议派给谁、为什么"。建议来自 `rankCandidates`（`planRun` 复用同一份排序），
 * 所以面板推荐的和 `myteam_plan` 说的是同一件事——两条口径分叉时人会先信面板。
 */

import { RUN_STATUS_ZH, STATUS_ZH, shortId, statusDot, timeOf } from '../format.js'

export function renderRunDetail({ h, run, snapshot, onBack, approval, actions }) {
  const row = (label, value) =>
    [h('dt', { key: `${label}-k` }, label), h('dd', { key: `${label}-v` }, value)]
  const map = run.taskMap ?? []
  const taskById = new Map((snapshot.board?.tasks ?? []).map((task) => [task.id ?? task.taskId, task]))
  const members = new Map((snapshot.members ?? []).map((member) => [member.id, member]))
  /** 成员在面板上写作「短号（角色）」，模型给的 id 太长，人只认角色名。 */
  const memberLabel = (id) => {
    const member = members.get(id)
    return member ? `${shortId(id)}（${member.instanceName || member.roleId || '成员'}）` : shortId(id)
  }
  const planned = run.status === 'planned'
  const plan = run.plan ?? null
  const totals = plan?.totals ?? null
  const layers = plan?.layers ?? []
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
    // 收口 / 终止：人拥有这两个动作（设计 02 §二）。它们不是"再喂一条指令给队长"——
    // 队长忘了收口时，Run 会永远停在 running，面板一直骗人。
    run.status === 'running' || run.status === 'planned'
      ? h(
          'div',
          { className: 'mt-actions', style: { marginTop: 10 } },
          ...(run.status === 'running'
            ? [
                actions?.pending?.runId === run.id && actions.pending.kind === 'close'
                  ? h(
                      'button',
                      { key: 'close-yes', type: 'button', className: 'mt-btn primary', disabled: actions.busy, onClick: () => actions.onConfirm('close', run.id) },
                      actions.busy ? '收口中…' : '确认收口',
                    )
                  : h(
                      'button',
                      { key: 'close', type: 'button', className: 'mt-btn', disabled: actions?.busy, onClick: () => actions?.onAsk('close', run.id) },
                      '收口（任务全 done 时）',
                    ),
              ]
            : []),
          actions?.pending?.runId === run.id && actions.pending.kind === 'cancel'
            ? h(
                'button',
                { key: 'cancel-yes', type: 'button', className: 'mt-btn primary', disabled: actions.busy, onClick: () => actions.onConfirm('cancel', run.id) },
                actions.busy ? '终止中…' : '确认终止（不可撤回）',
              )
            : h(
                'button',
                { key: 'cancel', type: 'button', className: 'mt-btn', disabled: actions?.busy, onClick: () => actions?.onAsk('cancel', run.id) },
                '终止这条 Run',
              ),
          actions?.pending?.runId === run.id
            ? h('button', { key: 'back', type: 'button', className: 'mt-btn', onClick: actions.onCancel }, '取消')
            : null,
          h('span', { className: 'mt-note' }, '任务与事件都会留着；收口要完成条件满足，终止要写原因。'),
        )
      : null,
    actions?.error ? h('div', { className: 'mt-action-err' }, actions.error) : null,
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
      h('b', null, '编排'),
      h(
        'span',
        null,
        totals
          ? `已完成 ${totals.done}/${totals.total} · 待派 ${totals.ready} · 等依赖 ${totals.blocked} · 在跑 ${totals.running} · 待裁决 ${totals.gate}`
          : `${map.length} 个模板键`,
      ),
      h('i'),
    ),
    plan?.error ? h('div', { className: 'mt-action-err' }, `编排读不出来：${plan.error}`) : null,
    plan?.suggestionError
      ? h('div', { className: 'mt-action-err' }, `派活建议读不出来：${plan.suggestionError}`)
      : null,
    plan && layers.length > 0
      ? layers.map((layer) =>
          h(
            'div',
            { key: `layer-${layer.index}` },
            h(
              'div',
              { className: 'mt-layer' },
              h('b', null, `第 ${layer.index + 1} 层`),
              h('span', null, `${layer.tasks.length} 个${layer.tasks.length > 1 ? ' · 同一层可以并行' : ''}`),
              h('i'),
            ),
            h('div', { className: 'mt-cards' }, layer.tasks.map((task) => cardOf(task))),
          ),
        )
      : map.length === 0
        ? h('div', { className: 'mt-empty' }, '还没有任务映射。让队长用 myteam_workflow_apply 实例化。')
        : // 老快照没有 plan 时退回平铺的模板映射：宁可少画一层，也不编一个层级
          h(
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

  /** 一张任务卡：标题 / 状态、模板键与 zone、在谁手上、以及建议（只对 planned 有意义）。 */
  function cardOf(task) {
    return h(
      'div',
      { key: task.id, className: 'mt-card', style: { cursor: 'default' } },
      h(
        'div',
        { className: 'mt-mcard-h' },
        h('span', { className: 'mt-nm', style: { fontSize: 13 } }, task.title || task.id),
        h('span', { className: 'mt-grow' }),
        h('span', { className: 'mt-tag' }, STATUS_ZH[task.status] ?? task.status),
      ),
      h(
        'div',
        { className: 'mt-kws' },
        task.templateKey ? h('span', { key: 'k', className: 'mt-kw mt-mono' }, task.templateKey) : null,
        task.zone ? h('span', { key: 'z', className: 'mt-kw mt-mono' }, task.zone) : null,
        task.roleId ? h('span', { key: 'r', className: 'mt-kw' }, task.roleId) : null,
        task.assignee ? h('span', { key: 'a', className: 'mt-kw' }, `在 ${memberLabel(task.assignee)}`) : null,
        ...(task.waitingFor ?? []).slice(0, 3).map((dep) => h('span', { key: `d-${dep}`, className: 'mt-kw mt-mono' }, `等 ${dep}`)),
      ),
      task.status === 'planned'
        ? h(
            'div',
            { className: 'mt-muted-sm', style: { marginTop: 6 } },
            task.suggestion
              ? `建议派给 ${memberLabel(task.suggestion.memberId)}${task.suggestion.reason ? ` — ${task.suggestion.reason}` : ''}`
              : task.noSuggestion
                ? `暂时没有合适的人：${task.noSuggestion}`
                : task.ready
                  ? '就绪，等人派'
                  : // 上游 ≤3 个时 chips 已经把 id 说全了，不重复一句"等 N 个"
                    (task.waitingFor ?? []).length > 3
                    ? `等 ${(task.waitingFor ?? []).length} 个上游完成`
                    : null,
          )
        : null,
    )
  }
}
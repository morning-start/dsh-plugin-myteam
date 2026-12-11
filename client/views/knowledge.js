/**
 * 知识页：按状态分组的卡片列表 + 详情（提案人 / 采纳人 / 证据 / 来源任务 / 正文）。
 */

import { KNOWLEDGE_STATUS_ZH, timeOf } from '../format.js'

export function KnowledgeCard({ h, entry, onOpen }) {
  return h(
    'button',
    {
      type: 'button',
      className: 'mt-card mt-kcard',
      onClick: () => onOpen(entry.id),
      style: { textAlign: 'left', width: '100%' },
    },
    h(
      'div',
      { className: 'mt-khead' },
      h('span', { className: 'mt-nm', title: entry.title }, entry.title),
      h('span', { className: 'mt-tag' }, KNOWLEDGE_STATUS_ZH[entry.status] ?? entry.status),
      h('span', { className: 'mt-mono', style: { opacity: 0.65 } }, `rev ${entry.revision ?? '—'}`),
    ),
    h('p', { className: 'mt-purpose', title: entry.body }, entry.body || '（没有正文）'),
    h(
      'div',
      { className: 'mt-kws' },
      h('span', { className: 'mt-kw' }, `证据 ${(entry.evidenceIds ?? []).length}`),
      h('span', { className: 'mt-kw' }, `来源任务 ${(entry.sourceTaskIds ?? []).length}`),
      entry.supersededBy ? h('span', { className: 'mt-kw' }, `→ ${entry.supersededBy}`) : null,
    ),
  )
}

export function renderKnowledge({ h, snapshot, onOpen, ui }) {
  const entries = snapshot.knowledge ?? []
  const groups = [
    ['proposed', '待采纳'],
    ['adopted', '已采纳'],
    ['rejected', '已拒绝'],
    ['superseded', '已被取代'],
  ]
  const shown = groups
    .map(([status, label]) => [status, label, entries.filter((entry) => entry.status === status)])
    .filter(([, , list]) => list.length > 0)

  const proposed = entries.filter((entry) => entry.status === 'proposed').length
  const adopted = entries.filter((entry) => entry.status === 'adopted').length

  return h(
    'div',
    null,
    h(ui.Unavailable, { snapshot }),
    entries.length === 0
      ? h('div', { className: 'mt-empty' }, '还没有知识。成员或队长可以用 myteam_knowledge_propose 提案。')
      : h(
          'div',
          null,
          h(
            'p',
            { className: 'mt-mem-sub' },
            h('span', null, `${entries.length} 条知识`),
            h('i', { className: 'mt-sep' }),
            h('span', null, `${proposed} 条待采纳`),
            h('i', { className: 'mt-sep' }),
            h('span', null, `${adopted} 条已采纳`),
          ),
          proposed > 0
            ? h(
                'div',
                { className: 'mt-banner plan' },
                h('span', { className: 'mt-banner-ic' }, '!'),
                h(
                  'div',
                  null,
                  h('b', null, `${proposed} 条知识提案待确认`),
                  h('span', null, '采纳后才进入已采纳条目；采纳需要至少一条证据。'),
                ),
              )
            : null,
          shown.map(([status, label, list]) =>
            h(
              'div',
              { key: status },
              h(
                'div',
                { className: 'mt-layer' },
                h('b', null, label),
                h('span', null, `${list.length} 条`),
                h('i'),
              ),
              h(
                'div',
                { className: 'mt-grid mt-c2' },
                list.map((entry) => h(KnowledgeCard, { key: entry.id, entry, onOpen, h })),
              ),
            ),
          ),
        ),
  )
}

export function renderKnowledgeDetail({ h, entry, onBack, onOpenTask }) {
  const row = (label, value) =>
    [h('dt', { key: `${label}-k` }, label), h('dd', { key: `${label}-v` }, value)]
  const who = (actor) => {
    if (!actor) return '—'
    if (actor.kind === 'member') return `成员 ${actor.memberId ?? '—'}`
    if (actor.kind === 'captain') return `队长 ${actor.teamId ?? '—'}`
    if (actor.kind === 'human') return `人类 ${actor.userId ?? '—'}`
    return String(actor.kind ?? '—')
  }
  const ids = (list) => (list.length === 0 ? '（无）' : h('span', null, list.map((id) => h('span', { key: id, className: 'mt-kw mt-mono', style: { marginRight: 4 } }, id))))
  // 来源任务要能点进去：知识是"从哪条任务学到的"，光给 id 等于让人自己去翻
  const taskIds = (list) =>
    (list ?? []).length === 0
      ? '（无）'
      : h(
          'span',
          null,
          (list ?? []).map((id) =>
            typeof onOpenTask === 'function'
              ? h(
                  'button',
                  { key: id, type: 'button', className: 'mt-kw mt-mono', style: { marginRight: 4, cursor: 'pointer' }, onClick: () => onOpenTask(id) },
                  id,
                )
              : h('span', { key: id, className: 'mt-kw mt-mono', style: { marginRight: 4 } }, id),
          ),
        )
  return h(
    'div',
    null,
    h('button', { type: 'button', className: 'mt-back', onClick: onBack }, '‹ 返回知识'),
    h(
      'div',
      { className: 'mt-khead', style: { marginBottom: 10 } },
      h('span', { className: 'mt-nm mt-kdetail', style: { fontSize: 15 } }, entry.title),
      h('span', { className: 'mt-tag' }, KNOWLEDGE_STATUS_ZH[entry.status] ?? entry.status),
      h('span', { className: 'mt-grow' }),
      h('span', { className: 'mt-mono', style: { opacity: 0.7 } }, `rev ${entry.revision ?? '—'}`),
    ),
    h(
      'dl',
      { className: 'mt-dl' },
      row('状态', KNOWLEDGE_STATUS_ZH[entry.status] ?? entry.status),
      row('证据', ids(entry.evidenceIds ?? [])),
      row('来源任务', taskIds(entry.sourceTaskIds ?? [])),
      row('提案人', who(entry.proposedBy)),
      row('采纳人', who(entry.adoptedBy)),
      row('被谁取代', entry.supersededBy ?? '—'),
      row('创建 / 更新', `${timeOf(entry.createdAt)} / ${timeOf(entry.updatedAt)}`),
    ),
    h('div', { className: 'mt-layer' }, h('b', null, '正文'), h('i')),
    h(
      'div',
      { className: 'mt-card', style: { whiteSpace: 'pre-wrap', lineHeight: 1.65 } },
      entry.body || '（没有正文）',
    ),
  )
}
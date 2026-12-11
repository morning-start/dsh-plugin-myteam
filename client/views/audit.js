/**
 * 审计页：最近事件按 seq 倒序（最新在上）。
 *
 * 79 条事件平铺的时候，这一页只能"从头读到尾"。所以给两个筛子——**事件类型**和**触发者**——
 * 以及每条事件的**实体**：审计要回答的两个问题是"这类事件什么时候发生过"和"这条事件动了谁"。
 */

import { shortId, timeOf } from '../format.js'

/**
 * 纯筛选：空串 = 不过滤。抽出来单测，不依赖 React。
 * @param {any[]} events
 * @param {{ type?: string, actorKind?: string }} [filter]
 */
export function filterAudit(events, filter = {}) {
  const type = filter.type ?? ''
  const actorKind = filter.actorKind ?? ''
  return (events ?? []).filter((event) => {
    if (type !== '' && event.type !== type) return false
    if (actorKind !== '' && (event.actorKind ?? '') !== actorKind) return false
    return true
  })
}

/** 类型 / 触发者的可选值，按出现次数从多到少——先给最常见的。 */
function choicesOf(events, key) {
  /** @type {Map<string, number>} */
  const counts = new Map()
  for (const event of events ?? []) {
    const value = event[key]
    if (typeof value !== 'string' || value === '') continue
    counts.set(value, (counts.get(value) ?? 0) + 1)
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
}

export function renderAudit({ h, snapshot, useState }) {
  const audit = snapshot.audit
  const [type, setType] = useState('')
  const [actorKind, setActorKind] = useState('')
  if (!audit) {
    return h('div', { className: 'mt-empty' }, snapshot.auditError ? `审计读不到：${snapshot.auditError}` : '没有审计数据。')
  }
  if (audit.length === 0) return h('div', { className: 'mt-empty' }, '事件日志是空的。')

  const shown = filterAudit(audit, { type, actorKind })
  const typeChoices = choicesOf(audit, 'type')
  const actorChoices = choicesOf(audit, 'actorKind')
  const filtered = type !== '' || actorKind !== ''

  return h(
    'div',
    null,
    h(
      'p',
      { className: 'mt-mem-sub' },
      h('span', null, filtered ? `${shown.length} / ${audit.length} 条事件` : `最近 ${audit.length} 条事件`),
      h('i', { className: 'mt-sep' }),
      h('span', null, '按 seq 倒序，最新在上'),
      h('span', { className: 'mt-grow' }),
      h(
        'select',
        {
          className: 'mt-input',
          style: { width: 'auto', maxWidth: 240 },
          value: type,
          'aria-label': '按事件类型筛选',
          onChange: (event) => setType(event.target.value),
        },
        h('option', { value: '' }, `全部类型（${audit.length}）`),
        typeChoices.map(([value, count]) => h('option', { key: value, value }, `${value}（${count}）`)),
      ),
      h(
        'select',
        {
          className: 'mt-input',
          style: { width: 'auto', maxWidth: 160 },
          value: actorKind,
          'aria-label': '按触发者筛选',
          onChange: (event) => setActorKind(event.target.value),
        },
        h('option', { value: '' }, '全部触发者'),
        actorChoices.map(([value, count]) => h('option', { key: value, value }, `${value}（${count}）`)),
      ),
    ),
    shown.length === 0
      ? h('div', { className: 'mt-empty', style: { marginTop: 10 } }, '这个筛子下没有事件。')
      : h(
          'div',
          { className: 'mt-card', style: { marginTop: 12 } },
          [...shown].reverse().map((event, index) =>
            h(
              'div',
              { key: event.seq ?? `ev-${index}`, className: 'mt-line' },
              h('span', { className: 'mt-mono', style: { minWidth: 46 } }, `#${event.seq}`),
              h('span', { className: 'mt-line-tx' }, event.type),
              event.entityKind
                ? h(
                    'span',
                    { className: 'mt-mono', style: { opacity: 0.75, marginRight: 8 } },
                    `${event.entityKind} ${event.entityId ? shortId(event.entityId) : '—'}`,
                  )
                : null,
              h('span', { className: 'mt-line-meta' }, `${event.actorKind ?? '—'} · ${timeOf(event.at)}`),
            ),
          ),
        ),
  )
}
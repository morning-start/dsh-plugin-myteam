/**
 * 审计页：最近事件按 seq 倒序（最新在上）。
 */

import { timeOf } from '../format.js'

export function renderAudit({ h, snapshot }) {
  const audit = snapshot.audit
  if (!audit) {
    return h('div', { className: 'mt-empty' }, snapshot.auditError ? `审计读不到：${snapshot.auditError}` : '没有审计数据。')
  }
  if (audit.length === 0) return h('div', { className: 'mt-empty' }, '事件日志是空的。')
  return h(
    'div',
    null,
    h(
      'p',
      { className: 'mt-mem-sub' },
      h('span', null, `最近 ${audit.length} 条事件`),
      h('i', { className: 'mt-sep' }),
      h('span', null, '按 seq 倒序，最新在上'),
    ),
    h(
      'div',
      { className: 'mt-card', style: { marginTop: 12 } },
      [...audit].reverse().map((event, index) =>
        h(
          'div',
          { key: event.seq ?? `ev-${index}`, className: 'mt-line' },
          h('span', { className: 'mt-mono', style: { minWidth: 46 } }, `#${event.seq}`),
          h('span', { className: 'mt-line-tx' }, event.type),
          h('span', { className: 'mt-line-meta' }, `${event.actorKind ?? '—'} · ${timeOf(event.at)}`),
        ),
      ),
    ),
  )
}
/**
 * 记忆页：长期记忆库列表与最近条目。
 *
 * 记忆不在事件流里（独立存储）；读不到时写明原因，不显示成"没有记忆"。
 */

import { timeOf } from '../format.js'

export function renderMemory({ h, snapshot, ui }) {
  const memory = snapshot.memory
  if (!memory) return h('div', { className: 'mt-empty' }, '记忆存储没有打开，面板读不到记忆。')
  if (memory.error) return h('div', { className: 'mt-empty' }, `记忆读不到：${memory.error}`)

  const banks = memory.banks ?? []
  const entries = memory.entries ?? []
  const teamCount = banks.filter((bank) => bank.scope === 'team').length
  const byBank = new Map(banks.map((bank) => [bank.id, entries.filter((entry) => entry.bankId === bank.id)]))

  return h(
    'div',
    null,
    h(ui.Unavailable, { snapshot }),
    h(
      'div',
      { className: 'mt-mem-hd' },
      h(
        'div',
        null,
        h('h2', { className: 'mt-h2' }, '长期记忆', h('span', { className: 'mt-h2-tag' }, '团队视图 · Memory')),
        h(
          'p',
          { className: 'mt-mem-sub' },
          h('span', null, `${banks.length} 个 bank`),
          h('i', { className: 'mt-sep' }),
          h('span', null, `团队 ${teamCount} · 成员 ${banks.length - teamCount}`),
          h('i', { className: 'mt-sep' }),
          h('span', null, `${entries.length} 条`),
        ),
      ),
    ),
    h(
      'div',
      { className: 'mt-banner info' },
      h('span', { className: 'mt-banner-ic' }, 'i'),
      h('div', null, h('b', null, '记忆不属于知识'), h('span', null, '记忆在独立存储里，事件流不复制正文；会话释放不会丢，成员也不能凭 entry id 删别人的 bank。')),
    ),
    banks.length === 0
      ? h('div', { className: 'mt-empty' }, '还没有记忆库。队长可以用 myteam_memory_open 开一个；完成任务时带 lesson 会自动写入。')
      : banks.map((bank) => {
          const list = byBank.get(bank.id) ?? []
          return h(
            'section',
            { key: bank.id, className: 'mt-bank' },
            h(
              'div',
              { className: 'mt-bank-h' },
              h('span', { className: 'mt-dot run' }),
              h('b', null, bank.title || (bank.scope === 'team' ? `团队 · ${bank.teamId}` : `成员 · ${bank.ownerId}`)),
              bank.archivedAt ? h('span', { className: 'mt-tag' }, '已归档') : null,
              h('span', { className: 'mt-bank-n' }, `${list.length} 条`),
            ),
            list.slice(0, 5).map((entry) =>
              h(
                'div',
                { key: entry.id, className: 'mt-line' },
                h('span', { className: 'mt-line-tx' }, entry.body),
                h(
                  'span',
                  { className: 'mt-line-meta' },
                  `${entry.actorKind === 'member' ? '成员' : '队长'} · ${timeOf(entry.createdAt)}`,
                ),
              ),
            ),
            h(
              'div',
              { className: 'mt-bank-f' },
              bank.archivedAt
                ? '已归档：仍可读，不再接受新记忆'
                : bank.writers?.length
                  ? `可写：${bank.writers.join('、')}`
                  : '只有队长可写',
            ),
          )
        }),
  )
}
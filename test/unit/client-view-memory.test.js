import test from 'node:test'
import assert from 'node:assert/strict'

import { renderMemory } from '../../client/views/memory.js'
import { makeCoreComponents } from '../../client/components/core.js'
import { makeSnapshot } from '../fakes/client-snapshot.js'
import { byClass, fakeUseState, h, textOf } from '../fakes/fake-h.js'

const ui = makeCoreComponents({ h, useState: fakeUseState })

const bank = {
  id: 'bank-team-1',
  scope: 'team',
  teamId: 'team-1-1a2b3c4d',
  title: '团队 · 内置队',
  writers: ['member-5-987875e6b'],
}
const entry = (index, bankId = 'bank-team-1') => ({
  id: `entry-${index}`,
  bankId,
  body: `经验 ${index}`,
  actorKind: index % 2 === 0 ? 'member' : 'captain',
  createdAt: Date.UTC(2026, 11, 5, 8, index),
})

test('a closed or unreadable memory store is reported, not shown as empty', () => {
  assert.match(textOf(renderMemory({ h, snapshot: makeSnapshot({ memory: null }), ui })), /记忆存储没有打开/)
  assert.match(textOf(renderMemory({ h, snapshot: makeSnapshot({ memory: { error: 'disk full' } }), ui })), /记忆读不到：disk full/)
})

test('no banks yet explains how the first one is opened', () => {
  const text = textOf(renderMemory({ h, snapshot: makeSnapshot({ memory: { banks: [], entries: [] } }), ui }))
  assert.match(text, /0 个 bank/)
  assert.match(text, /团队 0 · 成员 0/)
  assert.match(text, /0 条/)
  assert.match(text, /记忆不属于知识/)
  assert.match(text, /还没有记忆库。队长可以用 myteam_memory_open 开一个；完成任务时带 lesson 会自动写入。/)
})

test('a bank shows its title, count, newest five entries and writer footer', () => {
  const entries = [0, 1, 2, 3, 4, 5, 6].map((index) => entry(index))
  const node = renderMemory({ h, snapshot: makeSnapshot({ memory: { banks: [bank], entries } }), ui })
  const text = textOf(node)
  assert.match(text, /1 个 bank/)
  assert.match(text, /团队 1 · 成员 0/)
  assert.match(text, /7 条/)
  assert.match(text, /团队 · 内置队/)
  assert.match(text, /7 条/)
  assert.equal(byClass(node, 'mt-line').length, 5)
  assert.match(text, /经验 0/)
  assert.match(text, /经验 4/)
  assert.doesNotMatch(text, /经验 5/)
  assert.match(text, /成员 · /)
  assert.match(text, /队长 · /)
  assert.match(text, /可写：member-5-987875e6b/)
})

test('an archived bank and a captain-only bank say what they accept', () => {
  const archived = textOf(
    renderMemory({
      h,
      snapshot: makeSnapshot({ memory: { banks: [{ ...bank, archivedAt: 1 }], entries: [entry(0)] } }),
      ui,
    }),
  )
  assert.match(archived, /已归档/)
  assert.match(archived, /已归档：仍可读，不再接受新记忆/)

  const captainOnly = textOf(
    renderMemory({
      h,
      snapshot: makeSnapshot({
        memory: { banks: [{ ...bank, title: undefined, scope: 'member', ownerId: 'member-9', writers: [] }], entries: [] },
      }),
      ui,
    }),
  )
  assert.match(captainOnly, /团队 0 · 成员 1/)
  assert.match(captainOnly, /成员 · member-9/)
  assert.match(captainOnly, /只有队长可写/)
})
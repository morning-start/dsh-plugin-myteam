import test from 'node:test'
import assert from 'node:assert/strict'

import { filterAudit, renderAudit } from '../../client/views/audit.js'
import { makeSnapshot } from '../fakes/client-snapshot.js'
import { byClass, byTag, fakeUseState, h, textOf } from '../fakes/fake-h.js'

const events = [
  { seq: 21, type: 'command.applied', actorKind: 'captain', at: Date.UTC(2026, 11, 5, 5, 42, 31) },
  { seq: 22, type: 'command.reported', actorKind: 'member', at: Date.UTC(2026, 11, 5, 5, 42, 55) },
]

const render = (snapshot) => renderAudit({ h, snapshot, useState: fakeUseState })

test('missing audit data is reported with its reason', () => {
  assert.match(textOf(render(makeSnapshot({ audit: null }))), /没有审计数据。/)
  assert.match(textOf(render(makeSnapshot({ audit: null, auditError: 'store closed' }))), /审计读不到：store closed/)
})

test('an empty event log says so', () => {
  assert.match(textOf(render(makeSnapshot({ audit: [] }))), /事件日志是空的。/)
})

test('events render newest first with seq, type and actor', () => {
  const node = render(makeSnapshot({ audit: events }))
  const text = textOf(node)
  assert.match(text, /最近 2 条事件/)
  assert.match(text, /按 seq 倒序，最新在上/)
  assert.equal(byClass(node, 'mt-line').length, 2)
  const first = byClass(node, 'mt-line')[0]
  assert.match(textOf(first), /#22/)
  assert.match(textOf(first), /command\.reported/)
  assert.match(textOf(first), /member · /)
  const second = byClass(node, 'mt-line')[1]
  assert.match(textOf(second), /#21/)
  assert.match(textOf(second), /command\.applied/)
})

test('the audit filter is a pure selection over type and actor', () => {
  assert.equal(filterAudit(events).length, 2)
  assert.deepEqual(filterAudit(events, { type: 'command.applied' }).map((event) => event.seq), [21])
  assert.deepEqual(filterAudit(events, { actorKind: 'member' }).map((event) => event.seq), [22])
  // 两个筛子是与关系；都没有的触发者按空串匹配，不会被 '' 放行
  assert.deepEqual(filterAudit(events, { type: 'command.applied', actorKind: 'member' }), [])
})

test('the page offers every type and actor with its count', () => {
  const node = render(makeSnapshot({ audit: events }))
  const selects = byTag(node, 'select')
  assert.equal(selects.length, 2)
  const typeLabels = selects[0].children.map((option) => textOf(option))
  assert.ok(typeLabels.some((label) => /command\.applied（1）/.test(label)), typeLabels.join(' | '))
  const actorLabels = selects[1].children.map((option) => textOf(option))
  assert.ok(actorLabels.some((label) => /member（1）/.test(label)), actorLabels.join(' | '))
})

test('an event says which entity it touched, using the short id', () => {
  const withEntity = [
    { seq: 7, type: 'task.assigned', actorKind: 'captain', entityKind: 'task', entityId: 'task-8-397539aa', at: 0 },
  ]
  const text = textOf(render(makeSnapshot({ audit: withEntity })))
  assert.match(text, /task 7539aa/)
})
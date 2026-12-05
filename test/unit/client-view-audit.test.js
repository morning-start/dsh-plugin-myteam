import test from 'node:test'
import assert from 'node:assert/strict'

import { renderAudit } from '../../client/views/audit.js'
import { makeSnapshot } from '../fakes/client-snapshot.js'
import { byClass, h, textOf } from '../fakes/fake-h.js'

const events = [
  { seq: 21, type: 'command.applied', actorKind: 'captain', at: Date.UTC(2026, 11, 5, 5, 42, 31) },
  { seq: 22, type: 'command.reported', actorKind: 'member', at: Date.UTC(2026, 11, 5, 5, 42, 55) },
]

test('missing audit data is reported with its reason', () => {
  assert.match(textOf(renderAudit({ h, snapshot: makeSnapshot({ audit: null }) })), /没有审计数据。/)
  assert.match(
    textOf(renderAudit({ h, snapshot: makeSnapshot({ audit: null, auditError: 'store closed' }) })),
    /审计读不到：store closed/,
  )
})

test('an empty event log says so', () => {
  assert.match(textOf(renderAudit({ h, snapshot: makeSnapshot({ audit: [] }) })), /事件日志是空的。/)
})

test('events render newest first with seq, type and actor', () => {
  const node = renderAudit({ h, snapshot: makeSnapshot({ audit: events }) })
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
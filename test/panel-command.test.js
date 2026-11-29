import test from 'node:test'
import assert from 'node:assert/strict'

import { handlePanelRequest } from '../src/app/panel.js'
import { foldEvents } from '../src/domain/projection/index.js'
import { makeEvent, memberAppointed, teamCreated } from './fakes/events.js'

function projectionOf(events) {
  const folded = foldEvents(events)
  assert.equal(folded.ok, true, JSON.stringify(folded))
  return folded.value
}

const sample = () =>
  projectionOf([
    teamCreated('core', 100),
    memberAppointed({ id: 'm1', at: 110, sessionRef: { host: 'dsh', id: 's-m1', generation: 1 } }),
    makeEvent({
      type: 'task.created',
      kind: 'task',
      id: 't1',
      revision: 1,
      at: 120,
      payload: { title: '改首页', acceptance: ['能跑'], priority: 1, deps: [] },
    }),
  ])

test('the panel command answers with a JSON snapshot the client can parse', () => {
  const result = handlePanelRequest(sample(), '{"op":"snapshot"}')

  assert.equal(result.kind, 'success')
  const parsed = JSON.parse(result.text)
  assert.equal(parsed.teams.length, 1)
  assert.equal(parsed.members.length, 1)
  assert.equal(typeof parsed.rev, 'number')
  assert.ok(parsed.board, 'the board travels with the same snapshot')
})

test('an empty argument still means "snapshot": a human typing the command bare gets data', () => {
  const result = handlePanelRequest(sample(), '')
  assert.equal(result.kind, 'success')
  assert.equal(JSON.parse(result.text).teams.length, 1)
})

test('bad JSON is refused with the syntax it wanted, not a stack trace', () => {
  const result = handlePanelRequest(sample(), '{op:snapshot}')
  assert.equal(result.kind, 'error')
  assert.match(result.text, /\{"op":"snapshot"\}/)
})

test('an unknown op is refused by name', () => {
  const result = handlePanelRequest(sample(), '{"op":"drop-everything"}')
  assert.equal(result.kind, 'error')
  assert.match(result.text, /drop-everything/)
})

test('a non-object argument is refused instead of being coerced', () => {
  const result = handlePanelRequest(sample(), '[1,2,3]')
  assert.equal(result.kind, 'error')
  assert.match(result.text, /JSON 对象/)
})
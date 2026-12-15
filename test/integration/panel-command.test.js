import test from 'node:test'
import assert from 'node:assert/strict'

import { handlePanelRequest } from '../../src/app/panel.js'
import { foldEvents } from '../../src/domain/projection/index.js'
import { makeEvent, memberAppointed, teamCreated } from '../fakes/events.js'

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

test('the panel command answers with a JSON snapshot the client can parse', async () => {
  const result = await handlePanelRequest(sample(), '{"op":"snapshot"}')

  assert.equal(result.kind, 'success')
  const parsed = JSON.parse(result.text)
  assert.equal(parsed.teams.length, 1)
  assert.equal(parsed.members.length, 1)
  assert.equal(typeof parsed.rev, 'number')
  assert.ok(parsed.board, 'the board travels with the same snapshot')
})

test('a quiet snapshot says so, so the wiring can keep it out of the repeat counter', async () => {
  const quiet = await handlePanelRequest(sample(), '{"op":"snapshot","quiet":true}')
  assert.equal(quiet.kind, 'success')
  assert.equal(JSON.parse(quiet.text).quiet, true)

  const normal = await handlePanelRequest(sample(), '{"op":"snapshot"}')
  assert.equal(JSON.parse(normal.text).quiet, undefined, 'a human read stays a normal read')
})

test('an empty argument still means "snapshot": a human typing the command bare gets data', async () => {
  const result = await handlePanelRequest(sample(), '')
  assert.equal(result.kind, 'success')
  assert.equal(JSON.parse(result.text).teams.length, 1)
})

test('bad JSON is refused with the syntax it wanted, not a stack trace', async () => {
  const result = await handlePanelRequest(sample(), '{op:snapshot}')
  assert.equal(result.kind, 'error')
  assert.match(result.text, /\{"op":"snapshot"\}/)
})

test('an unknown op is refused by name', async () => {
  const result = await handlePanelRequest(sample(), '{"op":"drop-everything"}')
  assert.equal(result.kind, 'error')
  assert.match(result.text, /drop-everything/)
})

test('a non-object argument is refused instead of being coerced', async () => {
  const result = await handlePanelRequest(sample(), '[1,2,3]')
  assert.equal(result.kind, 'error')
  assert.match(result.text, /JSON 对象/)
})
test('the snapshot carries memory when a store is wired, and leaves it out when there is none', async () => {
  const memory = {
    async listBanks() {
      return { ok: true, value: [{ id: 'bank-1', scope: 'team', teamId: 'team-1', ownerId: 'team-1', writers: ['m1'], createdAt: 1 }] }
    },
    async listEntries() {
      return { ok: true, value: [{ id: 'entry-1', bankId: 'bank-1', body: 'x', createdAt: 2, actorKind: 'member', source: 'task-1' }] }
    },
  }

  const withMemory = await handlePanelRequest(sample(), '', { memory })
  const parsed = JSON.parse(withMemory.text)
  assert.equal(parsed.memory.banks.length, 1)
  assert.equal(parsed.memory.entries[0].source, 'task-1')

  const without = await handlePanelRequest(sample(), '')
  assert.equal(JSON.parse(without.text).memory, undefined)
})

test('a memory store that fails is reported inside the snapshot, not turned into an empty memory', async () => {
  const memory = { async listBanks() { return { ok: false, error: { code: 'STORE_READ_FAILED', message: 'boom' } } } }

  const result = await handlePanelRequest(sample(), '', { memory })
  const parsed = JSON.parse(result.text)
  assert.match(parsed.memory.error, /boom/)
  assert.deepEqual(parsed.memory.banks, [])
})

import test from 'node:test'
import assert from 'node:assert/strict'

import { createLifecycleLog } from '../../src/app/lifecycle-log.js'

test('entries keep the order they happened, oldest first, with the injected clock', () => {
  let tick = 100
  const log = createLifecycleLog({ now: () => (tick += 1) })
  log.record({ stage: 'S0', sessionId: 's1', root: '/r', outcome: 'created' })
  log.record({ stage: 'S1', sessionId: 's1', root: '/r', outcome: 'skipped', reason: 'ALREADY_INITIALIZED' })

  const entries = log.list()
  assert.equal(entries.length, 2)
  assert.deepEqual(
    entries.map((entry) => [entry.stage, entry.outcome, entry.at]),
    [
      ['S0', 'created', 101],
      ['S1', 'skipped', 102],
    ],
  )
  assert.equal(entries[1].reason, 'ALREADY_INITIALIZED')
})

test('the log is bounded: it keeps only the newest N entries', () => {
  const log = createLifecycleLog({ limit: 3, now: () => 0 })
  for (let index = 0; index < 5; index += 1) log.record({ stage: 'S1', outcome: 'skipped', reason: `r${index}` })
  const entries = log.list()
  assert.equal(entries.length, 3)
  assert.deepEqual(entries.map((entry) => entry.reason), ['r2', 'r3', 'r4'], 'oldest dropped first')
})

test('list returns a copy, so a caller cannot mutate the log through it', () => {
  const log = createLifecycleLog({ now: () => 0 })
  log.record({ stage: 'S0', outcome: 'created' })
  const first = log.list()
  first[0].outcome = 'tampered'
  first.push({ stage: 'fake' })
  assert.equal(log.list().length, 1)
  assert.equal(log.list()[0].outcome, 'created')
})

test('missing optional fields become null instead of undefined', () => {
  const log = createLifecycleLog({ now: () => 0 })
  log.record({ stage: 'S0', outcome: 'skipped' })
  const entry = log.list()[0]
  assert.equal(entry.sessionId, null)
  assert.equal(entry.root, null)
  assert.equal(entry.reason, null)
})
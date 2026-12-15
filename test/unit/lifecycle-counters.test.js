import test from 'node:test'
import assert from 'node:assert/strict'

import { STAGES, createLifecycleCounters } from '../../src/app/lifecycle-counters.js'

test('every stage starts at zero and counts independently', () => {
  const counters = createLifecycleCounters()
  assert.deepEqual(counters.snapshot(), Object.fromEntries(STAGES.map((stage) => [stage, 0])))

  counters.hit('L0')
  counters.hit('S1')
  counters.hit('S1')
  assert.deepEqual(counters.snapshot(), { L0: 1, L1: 0, L2: 0, S0: 0, S1: 2 })
})

test('an unknown stage is ignored instead of creating a new key', () => {
  const counters = createLifecycleCounters()
  counters.hit('S9')
  assert.equal('S9' in counters.snapshot(), false)
  assert.deepEqual(Object.keys(counters.snapshot()).sort(), [...STAGES].sort())
})

test('the snapshot is a copy: later hits do not rewrite a snapshot already handed out', () => {
  const counters = createLifecycleCounters()
  counters.hit('L2')
  const first = counters.snapshot()
  counters.hit('L2')
  assert.equal(first.L2, 1)
  assert.equal(counters.snapshot().L2, 2)
})
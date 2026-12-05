import test from 'node:test'
import assert from 'node:assert/strict'

import { openEffectReceipts } from '../../src/adapters/effect-receipts.js'
import { MemoryStorageDomain } from '../fakes/kv.js'

/** @returns {Promise<any>} */
async function open() {
  const opened = await openEffectReceipts(new MemoryStorageDomain())
  assert.equal(opened.ok, true, JSON.stringify(opened))
  return opened.value
}

test('a first request is registered as requested', async () => {
  const receipts = await open()
  const decided = await receipts.request({ requestKey: 'effect-e1-1', payloadHash: 'sha256:aaa' })

  assert.equal(decided.ok, true, JSON.stringify(decided))
  assert.equal(decided.value.kind, 'new')
  assert.equal(decided.value.receipt.status, 'requested')
})

test('the same key with the same payload returns the first receipt and is not replayed', async () => {
  const receipts = await open()
  const first = await receipts.request({ requestKey: 'effect-e1-1', payloadHash: 'sha256:aaa' })
  const again = await receipts.request({ requestKey: 'effect-e1-1', payloadHash: 'sha256:aaa' })

  assert.equal(again.ok, true)
  assert.equal(again.value.kind, 'duplicate')
  assert.equal(again.value.receipt.createdAt, first.value.receipt.createdAt)
})

test('the same key with a different payload is EFFECT_CONFLICT, never a silent replay', async () => {
  const receipts = await open()
  await receipts.request({ requestKey: 'effect-e1-1', payloadHash: 'sha256:aaa' })

  const conflict = await receipts.request({ requestKey: 'effect-e1-1', payloadHash: 'sha256:bbb' })
  assert.equal(conflict.ok, false)
  assert.equal(conflict.error.code, 'EFFECT_CONFLICT')
})

test('a different key is a new request even when the payload is identical', async () => {
  const receipts = await open()
  await receipts.request({ requestKey: 'effect-e1-1', payloadHash: 'sha256:aaa' })

  const other = await receipts.request({ requestKey: 'effect-e1-2', payloadHash: 'sha256:aaa' })
  assert.equal(other.ok, true)
  assert.equal(other.value.kind, 'new')
})

test('receipts only take the documented edges', async () => {
  const receipts = await open()
  await receipts.request({ requestKey: 'effect-e1-1', payloadHash: 'sha256:aaa' })

  const accepted = await receipts.transition({ requestKey: 'effect-e1-1', to: 'accepted' })
  assert.equal(accepted.ok, true)

  const completed = await receipts.transition({ requestKey: 'effect-e1-1', to: 'completed', result: { ok: true } })
  assert.equal(completed.ok, true)
  assert.equal(completed.value.status, 'completed')

  const reopen = await receipts.transition({ requestKey: 'effect-e1-1', to: 'failed' })
  assert.equal(reopen.ok, false)
  assert.equal(reopen.error.code, 'INVALID_TRANSITION')
})

test('a receipt that does not exist is NOT_FOUND, and a missing key is a payload error', async () => {
  const receipts = await open()
  assert.equal((await receipts.transition({ requestKey: 'nope', to: 'accepted' })).error.code, 'NOT_FOUND')
  assert.equal((await receipts.request({ requestKey: '', payloadHash: 'x' })).error.code, 'INVALID_PAYLOAD')
  assert.equal((await receipts.request({ requestKey: 'k', payloadHash: '' })).error.code, 'INVALID_PAYLOAD')
})

test('a second open of the effect domain is reported, not crashed', async () => {
  const domain = new MemoryStorageDomain()
  assert.equal((await openEffectReceipts(domain)).ok, true)

  const second = await openEffectReceipts(domain)
  assert.equal(second.ok, false)
  assert.equal(second.error.code, 'PROJECT_WRITE_BLOCKED')
})
test('list shows what was claimed, including the settled status', async () => {
  const receipts = await open()
  await receipts.request({ requestKey: 'release_a_1', payloadHash: 'sha256:aaa' })
  await receipts.request({ requestKey: 'release_b_1', payloadHash: 'sha256:bbb' })
  await receipts.transition({ requestKey: 'release_b_1', to: 'accepted' })

  const listed = await receipts.list(10)
  assert.equal(listed.ok, true, JSON.stringify(listed))
  const keys = listed.value.map((receipt) => receipt.requestKey)
  assert.deepEqual(keys, ['release_a_1', 'release_b_1'], 'sorted by key, so the panel order is stable')
  assert.equal(listed.value[0].status, 'requested')
  assert.equal(listed.value[1].status, 'accepted')
})

import test from 'node:test'
import assert from 'node:assert/strict'

import { canRead, canWrite, memoryAccess } from '../../src/domain/memory.js'
import { canTransition, decideRequest, EFFECT_STATUSES, isDuplicateRequest, isTerminal } from '../../src/domain/effect.js'

const captain = { kind: 'captain', teamId: 'core', session: { host: 'dsh', id: 's-cap' }, generation: 1 }
const member = (id, teamId = 'core') => ({ kind: 'member', teamId, memberId: id, session: { host: 'dsh', id: `s-${id}` } })

const teamBank = { scope: 'team', teamId: 'core', ownerId: 'core', writers: ['m1'] }
const memberBank = { scope: 'member', teamId: 'core', ownerId: 'm1', writers: [] }

test('team memory: captain writes, listed members write, other members read only', () => {
  assert.deepEqual(memoryAccess(teamBank, captain), { read: true, write: true })
  assert.deepEqual(memoryAccess(teamBank, member('m1')), { read: true, write: true })
  assert.deepEqual(memoryAccess(teamBank, member('m2')), { read: true, write: false })
  assert.deepEqual(memoryAccess(teamBank, member('m1', 'other')), { read: false, write: false })
})

test('member memory: the owner writes, the team captain can only read, other members see nothing', () => {
  assert.deepEqual(memoryAccess(memberBank, member('m1')), { read: true, write: true })
  assert.deepEqual(memoryAccess(memberBank, captain), { read: true, write: false })
  assert.deepEqual(memoryAccess(memberBank, member('m2')), { read: false, write: false })
  assert.equal(canWrite(memberBank, { kind: 'human', userId: 'u1' }), false)
})

test('an archived bank is still readable where allowed, but never writable', () => {
  const archived = { ...teamBank, archivedAt: 100 }
  assert.equal(canRead(archived, captain), true)
  assert.equal(canWrite(archived, captain), false)
})

test('effect receipts only take the four documented edges', () => {
  assert.deepEqual([...EFFECT_STATUSES], ['requested', 'accepted', 'completed', 'failed'])
  assert.equal(canTransition('requested', 'accepted'), true)
  assert.equal(canTransition('requested', 'failed'), true)
  assert.equal(canTransition('accepted', 'completed'), true)
  assert.equal(canTransition('accepted', 'failed'), true)
  assert.equal(canTransition('requested', 'completed'), false)
  assert.equal(canTransition('completed', 'failed'), false)
  assert.equal(canTransition('nope', 'accepted'), false)
})

test('terminal statuses have no exit, and the same requestKey is a duplicate', () => {
  assert.equal(isTerminal('completed'), true)
  assert.equal(isTerminal('failed'), true)
  assert.equal(isTerminal('accepted'), false)
  assert.equal(isDuplicateRequest('member__m1__1', 'member__m1__1'), true)
  assert.equal(isDuplicateRequest('member__m1__1', 'member__m1__2'), false)
})

test('Q7: same requestKey + same payload is a duplicate, and the first receipt is returned', () => {
  const existing = { requestKey: 'effect__e1__1', payloadHash: 'sha256:aaa' }
  const decision = decideRequest(existing, { requestKey: 'effect__e1__1', payloadHash: 'sha256:aaa' })
  assert.deepEqual(decision, { kind: 'duplicate' })
})

test('Q7: same requestKey with a different payload is a conflict, never a silent replay', () => {
  const existing = { requestKey: 'effect__e1__1', payloadHash: 'sha256:aaa' }
  const decision = decideRequest(existing, { requestKey: 'effect__e1__1', payloadHash: 'sha256:bbb' })
  assert.deepEqual(decision, { kind: 'conflict', code: 'EFFECT_CONFLICT' })
})

test('Q7: a different requestKey is a new request, even if the payload is identical', () => {
  const existing = { requestKey: 'effect__e1__1', payloadHash: 'sha256:aaa' }
  assert.deepEqual(decideRequest(existing, { requestKey: 'effect__e1__2', payloadHash: 'sha256:aaa' }), { kind: 'new' })
  assert.deepEqual(decideRequest(undefined, { requestKey: 'effect__e1__1', payloadHash: 'sha256:aaa' }), { kind: 'new' })
})
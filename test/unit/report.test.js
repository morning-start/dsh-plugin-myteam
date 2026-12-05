import test from 'node:test'
import assert from 'node:assert/strict'

import {
  COMMAND_TTL_MS,
  EVIDENCE_INLINE_LIMIT_BYTES,
  planCommandReport,
  planEvidenceRecord,
} from '../../src/domain/report.js'
import { foldEvents } from '../../src/domain/projection/index.js'
import { makeEvent, memberAppointed, teamCreated } from '../fakes/events.js'

/** @param {string} id @param {number} [at] */
const task = (id, at = 120) =>
  makeEvent({
    type: 'task.created',
    kind: 'task',
    id,
    revision: 1,
    at,
    payload: { title: `任务 ${id}`, acceptance: ['能跑'], priority: 1 },
  })

/** 分配事件（running） */
const assigned = (id, memberId, at = 130) =>
  makeEvent({
    type: 'task.assigned',
    kind: 'task',
    id,
    revision: 2,
    at,
    payload: { memberId, attemptId: `${id}#1`, fromSeq: 0 },
  })

/** 提交事件（gate） */
const submitted = (id, at = 140) =>
  makeEvent({ type: 'task.submitted', kind: 'task', id, revision: 3, at, payload: { attemptId: `${id}#1`, toSeq: 4 } })

/** @param {any[]} events */
function projectOf(events) {
  const folded = foldEvents(events)
  assert.equal(folded.ok, true, `fold failed: ${JSON.stringify(folded)}`)
  return /** @type {any} */ (folded).value
}

const base = () => [
  teamCreated('core', 100),
  memberAppointed({ id: 'm1', at: 110, sessionRef: { sessionId: 's-m1', generation: 1 } }),
  memberAppointed({ id: 'm2', at: 115, sessionRef: { sessionId: 's-m2', generation: 1 }, writeSet: { patterns: ['docs/**'] } }),
]

/** m1 有一条正在做的任务 */
const running = (extra = []) => projectOf([...base(), task('t1'), assigned('t1', 'm1'), ...extra])

/** m1 有一条已提交待裁决的任务 */
const atGate = (extra = []) => projectOf([...base(), task('t1'), assigned('t1', 'm1'), submitted('t1'), ...extra])

const NOW = 1_000_000

/** @param {Record<string, unknown>} [overrides] */
const reportSpec = (overrides = {}) => ({
  commandId: 'c1',
  taskId: 't1',
  attemptId: 't1#1',
  kind: 'progress',
  payload: { note: '改到一半' },
  memberId: 'm1',
  now: NOW,
  ...overrides,
})

test('a progress report carries a 24h expiry by default (G8)', () => {
  const result = planCommandReport(running(), reportSpec())
  assert.equal(result.ok, true)
  const command = /** @type {any} */ (result).value.command
  assert.equal(command.expiresAt, NOW + COMMAND_TTL_MS)
  assert.equal(COMMAND_TTL_MS, 24 * 60 * 60 * 1000)
  assert.deepEqual(command.payload, { note: '改到一半' })
  assert.equal(/** @type {any} */ (result).value.duplicate, false)
})

test('a per-task ttl overrides the default instead of being refused (G8)', () => {
  const result = planCommandReport(running(), reportSpec({ ttlMs: 60_000 }))
  assert.equal(/** @type {any} */ (result).value.command.expiresAt, NOW + 60_000)
})

test('a command must carry something: an empty payload is refused', () => {
  const result = planCommandReport(running(), reportSpec({ payload: {} }))
  assert.equal(/** @type {any} */ (result).error.code, 'INVALID_PAYLOAD')
  assert.match(/** @type {any} */ (result).error.message, /note, need, evidence or collab/)
})

test('collab entries must say who and what, otherwise the report obligation is unreadable (C31)', () => {
  const missingTopic = planCommandReport(running(), reportSpec({ payload: { collab: [{ with: 'm2' }] } }))
  assert.equal(/** @type {any} */ (missingTopic).error.code, 'INVALID_PAYLOAD')

  const good = planCommandReport(running(), reportSpec({ payload: { collab: [{ with: 'm2', topic: '接口', outcome: '已对齐' }] } }))
  assert.equal(good.ok, true)
})

test('an unknown command kind is refused and the message lists the real ones', () => {
  const result = planCommandReport(running(), reportSpec({ kind: 'evidence' }))
  assert.equal(/** @type {any} */ (result).error.code, 'INVALID_PAYLOAD')
  assert.match(/** @type {any} */ (result).error.message, /progress, submit, blocked, question/)
})

test('ACCEPTANCE: a member cannot report against somebody else attempt (C-1)', () => {
  const result = planCommandReport(running(), reportSpec({ memberId: 'm2' }))
  assert.equal(result.ok, false)
  assert.equal(/** @type {any} */ (result).error.code, 'FORBIDDEN')
  assert.match(/** @type {any} */ (result).error.message, /belongs to member "m1"/)
})

test('an attempt id that is not on the task is ATTEMPT_STALE, not NOT_FOUND', () => {
  const result = planCommandReport(running(), reportSpec({ attemptId: 't1#9' }))
  assert.equal(/** @type {any} */ (result).error.code, 'ATTEMPT_STALE')
  assert.match(/** @type {any} */ (result).error.message, /no attempt "t1#9"/)
})

test('progress after submitting is ATTEMPT_STALE: that attempt has ended (G6)', () => {
  const result = planCommandReport(atGate(), reportSpec({ kind: 'progress' }))
  assert.equal(/** @type {any} */ (result).error.code, 'ATTEMPT_STALE')
  assert.match(/** @type {any} */ (result).error.message, /not executable any more/)
})

test('a second submit is a duplicate, not an error (the client thinks it already sent it)', () => {
  const result = planCommandReport(atGate(), reportSpec({ kind: 'submit', payload: { note: '交了' } }))
  assert.equal(result.ok, true)
  assert.equal(/** @type {any} */ (result).value.duplicate, true)
  assert.equal(/** @type {any} */ (result).value.command, undefined, 'a duplicate must not produce a second event')
})

test('blocked and question are allowed after submission: the task is up for a verdict (G6)', () => {
  for (const kind of ['blocked', 'question']) {
    const result = planCommandReport(atGate(), reportSpec({ kind, payload: { need: '要一个人拍板' } }))
    assert.equal(result.ok, true, kind)
    assert.equal(/** @type {any} */ (result).value.duplicate, false)
  }
})

test('blocked and question are also allowed while the attempt is still running', () => {
  for (const kind of ['blocked', 'question']) {
    assert.equal(planCommandReport(running(), reportSpec({ kind, payload: { need: '缺接口' } })).ok, true, kind)
  }
})

/* ─────────────── 证据 ─────────────── */

/** @param {Record<string, unknown>} [overrides] */
const evidenceSpec = (overrides = {}) => ({
  taskId: 't1',
  attemptId: 't1#1',
  kind: 'note',
  summary: '改完了，测试通过',
  memberId: 'm1',
  ...overrides,
})

test('evidence needs a non-empty summary', () => {
  const result = planEvidenceRecord(running(), evidenceSpec({ summary: '   ' }))
  assert.equal(/** @type {any} */ (result).error.code, 'INVALID_PAYLOAD')
  assert.match(/** @type {any} */ (result).error.message, /non-empty summary/)
})

test('an unknown evidence kind is refused', () => {
  const result = planEvidenceRecord(running(), evidenceSpec({ kind: 'screenshot' }))
  assert.equal(/** @type {any} */ (result).error.code, 'INVALID_PAYLOAD')
})

test('a "file" evidence with no ref points at nothing', () => {
  const result = planEvidenceRecord(running(), evidenceSpec({ kind: 'file' }))
  assert.equal(/** @type {any} */ (result).error.code, 'INVALID_PAYLOAD')
  assert.match(/** @type {any} */ (result).error.message, /points at nothing/)

  assert.equal(planEvidenceRecord(running(), evidenceSpec({ kind: 'file', ref: { path: 'artifacts/a.log' } })).ok, true)
})

test('EV3: over 64KB must land in artifacts and travel as a ref', () => {
  const tooBig = planEvidenceRecord(running(), evidenceSpec({ contentBytes: EVIDENCE_INLINE_LIMIT_BYTES + 1 }))
  assert.equal(/** @type {any} */ (tooBig).error.code, 'INVALID_PAYLOAD')
  assert.match(/** @type {any} */ (tooBig).error.message, /over the 65536-byte inline limit/)

  const withRef = planEvidenceRecord(
    running(),
    evidenceSpec({ contentBytes: EVIDENCE_INLINE_LIMIT_BYTES + 1, ref: { path: 'artifacts/big.log', hash: 'sha256:a' } }),
  )
  assert.equal(withRef.ok, true)
})

test('evidence for somebody else attempt is FORBIDDEN', () => {
  const result = planEvidenceRecord(running(), evidenceSpec({ memberId: 'm2' }))
  assert.equal(/** @type {any} */ (result).error.code, 'FORBIDDEN')
})

test('evidence on a closed attempt is ATTEMPT_STALE', () => {
  const closed = projectOf([
    ...base(),
    task('t1'),
    assigned('t1', 'm1'),
    makeEvent({ type: 'task.cancelled', kind: 'task', id: 't1', revision: 3, at: 150, payload: { reason: '不做了' } }),
  ])
  const result = planEvidenceRecord(closed, evidenceSpec())
  assert.equal(/** @type {any} */ (result).error.code, 'ATTEMPT_STALE')
})
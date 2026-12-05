import test from 'node:test'
import assert from 'node:assert/strict'

import { planAssignment } from '../../src/domain/assignment.js'
import { buildBoard } from '../../src/domain/board.js'
import { foldEvents } from '../../src/domain/projection/index.js'
import { makeEvent, memberAppointed, teamCreated } from '../fakes/events.js'

const zoneMap = {
  zones: { frontend: ['src/web/**'], backend: ['src/server/**'], docs: ['docs/**'] },
}

const SESSION = { sessionId: 's-m1', generation: 1 }

/** @param {string} id @param {string[]} [deps] @param {string | null} [zone] @param {number} [at] */
const task = (id, deps = [], zone = null, at = 120) =>
  makeEvent({
    type: 'task.created',
    kind: 'task',
    id,
    revision: 1,
    at,
    payload: { title: `任务 ${id}`, acceptance: ['能跑'], priority: 1, deps, zone },
  })

/** @param {any[]} events */
function projectOf(events) {
  const folded = foldEvents(events)
  assert.equal(folded.ok, true, `fold failed: ${JSON.stringify(folded)}`)
  return /** @type {any} */ (folded).value
}

/** 一支队 + 一个可派活的成员（会话已绑、写集覆盖 src/web/**） */
const ready = (extra = []) =>
  projectOf([
    teamCreated('core', 100),
    memberAppointed({ id: 'm1', at: 110, sessionRef: SESSION, writeSet: { patterns: ['src/web/**'] } }),
    ...extra,
  ])

const spec = (overrides = {}) => ({ taskId: 't1', memberId: 'm1', fromSeq: 7, zoneMap, ...overrides })

test('assigning a planned task returns the attempt it opens, numbered from the task history (G7)', () => {
  const projection = ready([task('t1')])
  const result = planAssignment(projection, spec())

  assert.equal(result.ok, true)
  assert.deepEqual(/** @type {any} */ (result).value, {
    memberId: 'm1',
    attemptId: 't1#1',
    sessionRef: SESSION,
    fromSeq: 7,
  })
})

test('fromSeq is required: defaulting it to 0 would poison the later out-of-scope check (T9)', () => {
  const projection = ready([task('t1')])
  for (const fromSeq of [undefined, -1, 1.5]) {
    const result = planAssignment(projection, spec({ fromSeq }))
    assert.equal(/** @type {any} */ (result).error.code, 'INVALID_PAYLOAD', String(fromSeq))
    assert.match(/** @type {any} */ (result).error.message, /whole history/)
  }
})

test('only a planned task can be assigned', () => {
  const projection = ready([
    task('t1'),
    makeEvent({ type: 'task.cancelled', kind: 'task', id: 't1', revision: 2, at: 200, payload: { reason: '不做了' } }),
  ])
  const result = planAssignment(projection, spec())
  assert.equal(/** @type {any} */ (result).error.code, 'INVALID_TRANSITION')
})

test('a task whose dependencies are not done cannot start (T6)', () => {
  const projection = ready([task('t1', [], null, 120), task('t2', ['t1'], null, 130)])
  const result = planAssignment(projection, spec({ taskId: 't2' }))
  assert.equal(/** @type {any} */ (result).error.code, 'TASK_NOT_READY')
  assert.match(/** @type {any} */ (result).error.message, /waits on t1/)
  assert.equal(/** @type {any} */ (result).error.retryable, true, 'it will be possible once t1 is done')
})

test('a cancelled dependency does not release the task (T6)', () => {
  const projection = ready([
    task('t1', [], null, 120),
    makeEvent({ type: 'task.cancelled', kind: 'task', id: 't1', revision: 2, at: 125, payload: { reason: 'x' } }),
    task('t2', ['t1'], null, 130),
  ])
  const result = planAssignment(projection, spec({ taskId: 't2' }))
  assert.equal(/** @type {any} */ (result).error.code, 'TASK_NOT_READY')
})

test('a done dependency releases the task', () => {
  const projection = ready([
    // t1 走到 done 的完整链
    task('t1', [], null, 120),
    makeEvent({ type: 'task.assigned', kind: 'task', id: 't1', revision: 2, at: 121, payload: { memberId: 'm1', attemptId: 't1#1', fromSeq: 0 } }),
    makeEvent({
      type: 'evidence.recorded',
      kind: 'evidence',
      id: 'e1',
      revision: 1,
      at: 122,
      actor: { kind: 'member', teamId: 'core', memberId: 'm1', session: { host: 'dsh', id: 's1' } },
      payload: { taskId: 't1', attemptId: 't1#1', kind: 'note', summary: '做完了' },
    }),
    makeEvent({ type: 'task.submitted', kind: 'task', id: 't1', revision: 3, at: 123, payload: { attemptId: 't1#1', toSeq: 8 } }),
    makeEvent({ type: 'task.verdict', kind: 'task', id: 't1', revision: 4, at: 124, payload: { attemptId: 't1#1', outcome: 'pass' } }),
    makeEvent({ type: 'task.completed', kind: 'task', id: 't1', revision: 5, at: 125, payload: { attemptId: 't1#1' } }),
    task('t2', ['t1'], null, 130),
  ])
  const result = planAssignment(projection, spec({ taskId: 't2' }))
  assert.equal(result.ok, true)
  assert.equal(/** @type {any} */ (result).value.attemptId, 't2#1')
})

test('ACCEPTANCE: a task zone outside the member write set is refused (C18)', () => {
  // m1 只拿到 src/web/**，任务却在 backend
  const projection = ready([task('t1', [], 'backend')])
  const result = planAssignment(projection, spec())

  assert.equal(result.ok, false)
  assert.equal(/** @type {any} */ (result).error.code, 'OUT_OF_SCOPE_WRITE')
  // 报错要能指导下一步：说清任务在哪、成员能改哪
  assert.match(/** @type {any} */ (result).error.message, /src\/server\/\*\*/)
  assert.match(/** @type {any} */ (result).error.message, /src\/web\/\*\*/)
})

test('a read-only member cannot take a task that names a zone', () => {
  const projection = projectOf([
    teamCreated('core', 100),
    memberAppointed({ id: 'm1', at: 110, sessionRef: SESSION, writeSet: { patterns: [] } }),
    task('t1', [], 'frontend'),
  ])
  const result = planAssignment(projection, spec())
  assert.equal(/** @type {any} */ (result).error.code, 'OUT_OF_SCOPE_WRITE')
  assert.match(/** @type {any} */ (result).error.message, /read-only/)
})

test('a task without a zone can be taken by anyone active, read-only included', () => {
  const projection = projectOf([
    teamCreated('core', 100),
    memberAppointed({ id: 'm1', at: 110, sessionRef: SESSION, writeSet: { patterns: [] } }),
    task('t1', [], null),
  ])
  assert.equal(planAssignment(projection, spec()).ok, true)
})

test('a zone the project no longer maps is ZONE_UNRESOLVED, not a silent pass', () => {
  const projection = ready([task('t1', [], 'frontend')])
  const result = planAssignment(projection, spec({ zoneMap: { zones: {} } }))
  assert.equal(/** @type {any} */ (result).error.code, 'ZONE_UNRESOLVED')
})

test('the member must exist, be readable and be active', () => {
  const projection = ready([task('t1')])

  const missing = planAssignment(projection, spec({ memberId: 'ghost' }))
  assert.equal(/** @type {any} */ (missing).error.code, 'NOT_FOUND')

  const paused = ready([
    task('t1'),
    makeEvent({ type: 'member.paused', kind: 'member', id: 'm1', revision: 2, at: 200, payload: {} }),
  ])
  assert.equal(/** @type {any} */ (planAssignment(paused, spec())).error.code, 'MEMBER_NOT_ACTIVE')
})

test('an attempt without a session is not created: it could not be audited afterwards (G3)', () => {
  const projection = projectOf([
    teamCreated('core', 100),
    memberAppointed({ id: 'm1', at: 110, sessionRef: null }),
    task('t1'),
  ])
  const result = planAssignment(projection, spec())
  assert.equal(/** @type {any} */ (result).error.code, 'NOT_FOUND')
  assert.match(/** @type {any} */ (result).error.message, /no session/)

  // 调用方可以直接给一个会话（比如队长指定的执行会话）
  const explicit = planAssignment(projection, spec({ sessionRef: { sessionId: 's-other', generation: 1 } }))
  assert.equal(explicit.ok, true)
})

test('the second assignment of the same task numbers its attempt 2', () => {
  const projection = ready([
    task('t1'),
    makeEvent({ type: 'task.assigned', kind: 'task', id: 't1', revision: 2, at: 200, payload: { memberId: 'm1', attemptId: 't1#1', fromSeq: 0 } }),
    makeEvent({ type: 'task.submitted', kind: 'task', id: 't1', revision: 3, at: 210, payload: { attemptId: 't1#1', toSeq: 1 } }),
    makeEvent({ type: 'task.verdict', kind: 'task', id: 't1', revision: 4, at: 220, payload: { attemptId: 't1#1', outcome: 'fail', note: '不行' } }),
  ])
  const result = planAssignment(projection, spec())
  assert.equal(result.ok, true)
  assert.equal(/** @type {any} */ (result).value.attemptId, 't1#2')
})

test('after the assignment the board shows the task as running', () => {
  const projection = ready([task('t1')])
  const assigned = makeEvent({
    type: 'task.assigned',
    kind: 'task',
    id: 't1',
    revision: 2,
    at: 200,
    payload: /** @type {any} */ (planAssignment(projection, spec())).value,
  })
  const after = projectOf([
    teamCreated('core', 100),
    memberAppointed({ id: 'm1', at: 110, sessionRef: SESSION, writeSet: { patterns: ['src/web/**'] } }),
    task('t1'),
    assigned,
  ])
  const board = buildBoard(after)
  assert.deepEqual(board.columns.running, ['t1'])
  assert.deepEqual(board.columns.ready, [])
})
import test from 'node:test'
import assert from 'node:assert/strict'

import { completionOf } from '../../src/domain/run.js'
import { foldEvents } from '../../src/domain/projection/index.js'
import { VERDICT_DECISIONS } from '../../src/domain/task-machine.js'
import { makeEvent, memberAppointed, teamCreated } from '../fakes/events.js'

const T0 = 1000

/** 一条走到 gate 的任务：created → assigned → submitted */
function toGate(taskId, at = T0) {
  return [
    makeEvent({
      type: 'task.created',
      kind: 'task',
      id: taskId,
      revision: 1,
      at,
      payload: { title: taskId, acceptance: ['做了'], priority: 1, zone: null, deps: [] },
    }),
    makeEvent({
      type: 'task.assigned',
      kind: 'task',
      id: taskId,
      revision: 2,
      at: at + 1,
      payload: { memberId: 'm1', attemptId: `${taskId}#1`, sessionRef: { host: 'dsh', id: 's-m1' }, fromSeq: 0 },
    }),
    makeEvent({
      type: 'task.submitted',
      kind: 'task',
      id: taskId,
      revision: 3,
      at: at + 2,
      payload: { attemptId: `${taskId}#1`, toSeq: 5 },
    }),
  ]
}

/** @param {any[]} events */
function projectOf(events) {
  const folded = foldEvents(events)
  assert.equal(folded.ok, true, `fold failed: ${JSON.stringify(folded)}`)
  return /** @type {any} */ (folded).value
}

const statusOf = (projection) => (taskId) => {
  const record = projection.entities.get(`task__${taskId}`)
  return record?.state === 'ok' ? record.data.status : null
}

const reviewOf = (projection) => (taskId) => {
  const record = projection.entities.get(`task__${taskId}`)
  if (!record || record.state !== 'ok') return null
  const verdicts = record.data.verdicts ?? []
  const latest = verdicts[verdicts.length - 1]
  if (!latest || latest.decision === undefined) return null
  return { decision: latest.decision, note: latest.note }
}

test('the verdict keeps its decision apart from its outcome: a passing review task can report fail', () => {
  const events = [
    teamCreated('core', T0),
    memberAppointed({ id: 'm1', at: T0 + 1 }),
    ...toGate('t3'),
    makeEvent({
      type: 'task.verdict',
      kind: 'task',
      id: 't3',
      revision: 4,
      at: T0 + 10,
      payload: { attemptId: 't3#1', outcome: 'pass', decision: 'fail', note: 'AC-4 缺执行证据' },
    }),
  ]
  const projection = projectOf(events)
  const task = projection.entities.get('task__t3').data
  assert.equal(task.status, 'gate', 'outcome pass keeps the task at the gate')
  assert.equal(task.verdicts[0].outcome, 'pass')
  assert.equal(task.verdicts[0].decision, 'fail', 'the report says the deliverable failed')
  assert.equal(task.verdicts[0].note, 'AC-4 缺执行证据')
})

test('a verdict without a decision records none - the old shape does not grow a field', () => {
  const events = [
    teamCreated('core', T0),
    memberAppointed({ id: 'm1', at: T0 + 1 }),
    ...toGate('t1'),
    makeEvent({
      type: 'task.verdict',
      kind: 'task',
      id: 't1',
      revision: 4,
      at: T0 + 10,
      payload: { attemptId: 't1#1', outcome: 'pass', note: '看过了' },
    }),
  ]
  const verdict = projectOf(events).entities.get('task__t1').data.verdicts[0]
  assert.equal('decision' in verdict, false)
})

test('an unknown decision is refused at fold time, not silently stored', () => {
  const events = [
    teamCreated('core', T0),
    memberAppointed({ id: 'm1', at: T0 + 1 }),
    ...toGate('t1'),
    makeEvent({
      type: 'task.verdict',
      kind: 'task',
      id: 't1',
      revision: 4,
      at: T0 + 10,
      payload: { attemptId: 't1#1', outcome: 'pass', decision: 'maybe', note: 'x' },
    }),
  ]
  const folded = foldEvents(events)
  const record = folded.value.entities.get('task__t1')
  assert.equal(record.state, 'unavailable', 'a bad decision poisons the entity instead of being kept')
  assert.match(record.reason.message, /decision must be one of/)
})

test('the allowed decisions are exactly pass and fail', () => {
  assert.deepEqual([...VERDICT_DECISIONS], ['pass', 'fail'])
})

test('ACCEPTANCE: a run cannot complete while the latest decision is fail', () => {
  const run = { taskMap: [{ templateKey: 'T1', taskIds: ['t1'] }, { templateKey: 'T3', taskIds: ['t3'] }] }
  const allDone = () => 'done'
  const reviews = () => ({ decision: 'pass', note: '' })

  // 全部 done、结论都 pass → 可以收口
  assert.equal(completionOf(run, allDone, reviews).ok, true)

  // 有一个结论是 fail → REVIEW_FAILED，并且消息里点名是哪条、缺什么
  const withFail = (taskId) =>
    taskId === 't3' ? { decision: 'fail', note: 'AC-4 缺执行证据' } : { decision: 'pass', note: '' }
  const blocked = completionOf(run, allDone, withFail)
  assert.equal(blocked.ok, false)
  assert.equal(blocked.error.code, 'REVIEW_FAILED')
  assert.match(blocked.error.message, /t3/)
  assert.match(blocked.error.message, /AC-4/)
})

test('without a review probe the completion rule is unchanged (old callers keep working)', () => {
  const run = { taskMap: [{ templateKey: 'T1', taskIds: ['t1'] }] }
  assert.equal(completionOf(run, () => 'done').ok, true)
})

test('a task that is not done is still RUN_NOT_READY, before any review question', () => {
  const run = { taskMap: [{ templateKey: 'T1', taskIds: ['t1'] }] }
  const result = completionOf(run, () => 'running', () => ({ decision: 'fail', note: 'x' }))
  assert.equal(result.ok, false)
  assert.equal(result.error.code, 'RUN_NOT_READY')
})
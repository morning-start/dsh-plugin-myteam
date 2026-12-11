import test from 'node:test'
import assert from 'node:assert/strict'

import { buildBoard } from '../../src/domain/board.js'
import { foldEvents } from '../../src/domain/projection/index.js'
import { makeEvent, teamCreated } from '../fakes/events.js'

const taskCreated = (id = 't1', at = 100) =>
  makeEvent({
    type: 'task.created',
    kind: 'task',
    id,
    revision: 1,
    at,
    payload: { title: '需求切片', acceptance: ['能跑'], priority: 1, deps: [] },
  })

const failure = (id, revision, at, payload) =>
  makeEvent({ type: 'task.dispatch.failed', kind: 'task', id, revision, at, payload })

/** @param {any[]} events */
function projectOf(events) {
  const folded = foldEvents(events)
  assert.equal(folded.ok, true, `fold failed: ${JSON.stringify(folded)}`)
  return /** @type {any} */ (folded).value
}

test('a dispatch failure records why, and leaves the task planned', () => {
  const projection = projectOf([
    teamCreated('core', 90),
    taskCreated(),
    failure('t1', 2, 110, { memberId: 'm1', attemptId: 't1#1', reason: 'subagent "s-1" is unavailable' }),
  ])
  const task = projection.entities.get('task__t1').data
  assert.equal(task.status, 'planned', '记录原因不是状态转移（契约 01 #35）')
  assert.equal(task.assignee, null)
  assert.equal(task.dispatchFailures.length, 1)
  assert.equal(task.dispatchFailures[0].memberId, 'm1')
  assert.equal(task.dispatchFailures[0].attemptId, 't1#1')
  assert.equal(task.dispatchFailures[0].reason, 'subagent "s-1" is unavailable')
  assert.equal(task.dispatchFailures[0].at, 110)

  // 看板上它仍是"可开工"，不是"卡住"
  const board = buildBoard(projection)
  assert.deepEqual(board.columns.ready, ['t1'])
})

test('only the last three failures are kept, newest last', () => {
  const events = [teamCreated('core', 90), taskCreated()]
  for (let index = 0; index < 4; index += 1) {
    events.push(failure('t1', index + 2, 110 + index, { memberId: `m${index}`, reason: `失败 ${index}` }))
  }
  const task = projectOf(events).entities.get('task__t1').data
  assert.equal(task.dispatchFailures.length, 3)
  assert.deepEqual(
    task.dispatchFailures.map((item) => item.memberId),
    ['m1', 'm2', 'm3'],
  )
})

test('a failure without a member or a reason is refused instead of stored', () => {
  const noMember = foldEvents([teamCreated('core', 90), taskCreated(), failure('t1', 2, 110, { memberId: '', reason: 'x' })])
  assert.equal(noMember.ok, true, 'fold 本身不炸：坏事件让实体不可读（P1）')
  const projection = /** @type {any} */ (noMember).value
  assert.equal(projection.entities.get('task__t1').state, 'unavailable')

  const noReason = foldEvents([teamCreated('core', 90), taskCreated(), failure('t1', 2, 110, { memberId: 'm1', reason: '  ' })])
  assert.equal(/** @type {any} */ (noReason).value.entities.get('task__t1').state, 'unavailable')

  const noTask = foldEvents([teamCreated('core', 90), failure('t9', 1, 100, { memberId: 'm1', reason: 'x' })])
  assert.equal(/** @type {any} */ (noTask).value.entities.get('task__t9').state, 'unavailable')
})
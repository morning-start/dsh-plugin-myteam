import test from 'node:test'
import assert from 'node:assert/strict'

import { BOARD_COLUMNS, buildBoard } from '../../src/domain/board.js'
import { foldEvents } from '../../src/domain/projection/index.js'
import { makeEvent, memberActor } from '../fakes/events.js'

/** @param {any[]} events */
function boardOf(events) {
  const folded = foldEvents(events)
  assert.equal(folded.ok, true, `fold failed: ${JSON.stringify(folded)}`)
  return buildBoard(/** @type {any} */ (folded).value)
}

/** @param {string} id @param {string[]} [deps] @param {number} [at] */
const taskCreated = (id, deps = [], at = 100) =>
  makeEvent({
    type: 'task.created',
    kind: 'task',
    id,
    revision: 1,
    at,
    payload: { title: `任务 ${id}`, acceptance: ['能跑'], priority: 1, deps },
  })

/** 一条任务走到 done 的全部事件 */
const taskToDone = (id, baseAt) => [
  taskCreated(id, [], baseAt),
  makeEvent({ type: 'task.assigned', kind: 'task', id, revision: 2, at: baseAt + 1, payload: { memberId: 'm1', attemptId: `${id}#1`, fromSeq: 0 } }),
  makeEvent({
    type: 'evidence.recorded',
    kind: 'evidence',
    id: `e-${id}`,
    revision: 1,
    at: baseAt + 2,
    actor: memberActor('m1'),
    payload: { taskId: id, attemptId: `${id}#1`, kind: 'note', summary: '做完了' },
  }),
  makeEvent({ type: 'task.submitted', kind: 'task', id, revision: 3, at: baseAt + 3, payload: { attemptId: `${id}#1`, toSeq: 1 } }),
  makeEvent({ type: 'task.verdict', kind: 'task', id, revision: 4, at: baseAt + 4, payload: { attemptId: `${id}#1`, outcome: 'pass' } }),
  makeEvent({ type: 'task.completed', kind: 'task', id, revision: 5, at: baseAt + 5, payload: { attemptId: `${id}#1` } }),
]

/** 一条任务停在 gate */
const taskToGate = (id, baseAt) => taskToDone(id, baseAt).slice(0, 4)

test('the board has six buckets, five of which anyone would recognise', () => {
  assert.deepEqual([...BOARD_COLUMNS], ['ready', 'blocked', 'running', 'gate', 'done', 'cancelled'])
  const empty = boardOf([])
  assert.equal(empty.degraded, false)
  assert.deepEqual(empty.unavailable, [])
  assert.equal(empty.totals.total, 0)
  for (const column of BOARD_COLUMNS) assert.deepEqual(empty.columns[column], [])
})

test('the board exposes the dispatch failure so a card can say why it never moved', () => {
  const board = boardOf([
    taskCreated('t-stuck', [], 100),
    makeEvent({
      type: 'task.dispatch.failed',
      kind: 'task',
      id: 't-stuck',
      revision: 2,
      at: 110,
      payload: { memberId: 'm1', attemptId: 't-stuck#1', reason: 'subagent "s-1" is unavailable' },
    }),
  ])
  const task = board.tasks.find((item) => item.id === 't-stuck')
  assert.equal(task.status, 'planned', '记录原因不是状态转移')
  assert.equal(task.dispatchFailureCount, 1)
  assert.equal(task.lastDispatchFailure.reason, 'subagent "s-1" is unavailable')
  assert.equal(task.lastDispatchFailure.memberId, 'm1')
  // 没有失败记录的任务：字段是 null / 空数组，不是 undefined——面板据此判断"不画"
  const clean = boardOf([taskCreated('t-clean', [], 100)]).tasks[0]
  assert.equal(clean.lastDispatchFailure, null)
  assert.deepEqual(clean.dispatchFailures, [])
})

test('a task carries the workflow template and run it came from, so the panel can say where it belongs', () => {
  const board = boardOf([
    makeEvent({
      type: 'task.created',
      kind: 'task',
      id: 't-run',
      revision: 1,
      at: 100,
      payload: {
        title: '需求切片',
        acceptance: ['能跑'],
        priority: 1,
        deps: [],
        templateKey: 'T1#2',
        templateRoleId: 'product',
        runId: 'run-6',
      },
    }),
    // 手建任务没有来源：三个字段都是 null，不是空串——面板据此判断"不显示"
    taskCreated('t-manual', [], 110),
  ])
  const fromRun = board.tasks.find((task) => task.id === 't-run')
  assert.equal(fromRun.templateKey, 'T1#2')
  assert.equal(fromRun.templateRoleId, 'product')
  assert.equal(fromRun.runId, 'run-6')

  const manual = board.tasks.find((task) => task.id === 't-manual')
  assert.equal(manual.templateKey, null)
  assert.equal(manual.templateRoleId, null)
  assert.equal(manual.runId, null)
})

test('a planned task with no dependencies is ready, not blocked', () => {
  const board = boardOf([taskCreated('t1')])
  assert.deepEqual(board.columns.ready, ['t1'])
  assert.deepEqual(board.columns.blocked, [])
  assert.equal(board.tasks[0].view, 'ready')
  assert.equal(board.tasks[0].status, 'planned', 'the stored state stays planned; ready is derived (D1-prime)')
})

test('a planned task with an unfinished dependency is blocked, and says who it waits for', () => {
  const board = boardOf([taskCreated('t1', [], 100), taskCreated('t2', ['t1'], 110)])
  assert.deepEqual(board.columns.ready, ['t1'])
  assert.deepEqual(board.columns.blocked, ['t2'])

  const blocked = board.tasks.find((task) => task.id === 't2')
  assert.deepEqual(blocked?.waitingFor, ['t1'], 'blocked is not enough - the panel must say who')
})

test('once the dependency is done, the dependent becomes ready by itself', () => {
  const board = boardOf([...taskToDone('t1', 100), taskCreated('t2', ['t1'], 200)])
  assert.deepEqual(board.columns.ready, ['t2'])
  assert.deepEqual(board.columns.done, ['t1'])
})

test('a cancelled dependency does NOT release the dependent (T6)', () => {
  const board = boardOf([
    taskCreated('t1', [], 100),
    makeEvent({ type: 'task.cancelled', kind: 'task', id: 't1', revision: 2, at: 110, payload: { reason: '不做了' } }),
    taskCreated('t2', ['t1'], 120),
  ])
  assert.deepEqual(board.columns.cancelled, ['t1'])
  assert.deepEqual(board.columns.blocked, ['t2'], 'cancelled is not done: the goal was never reached')
  assert.equal(board.tasks.find((task) => task.id === 't2')?.waitingFor[0], 't1')
})

test('running, gate, done and cancelled each land in their own bucket', () => {
  const board = boardOf([...taskToDone('t-done', 100), ...taskToGate('t-gate', 200), taskCreated('t1', [], 300), taskCreated('t2', [], 310)])

  assert.ok(board.columns.done.includes('t-done'))
  assert.ok(board.columns.gate.includes('t-gate'))
  assert.equal(board.columns.ready.length, 2)
  assert.equal(board.totals.total, 2 + 1 + 1, 'done + gate + the two planned ones')
})

test('an unreadable task is listed, not silently dropped (P4)', () => {
  const board = boardOf([
    taskCreated('t1'),
    // rev1 之后直接 rev2 的 updated 是合法的；这里故意从 rev1 跳到 rev3 造断号
    makeEvent({ type: 'task.updated', kind: 'task', id: 't2', revision: 3, at: 150, payload: { title: 'x' } }),
  ])

  assert.equal(board.degraded, true)
  assert.equal(board.unavailable.length, 1)
  assert.equal(board.unavailable[0].id, 't2')
  assert.ok(board.unavailable[0].reason, 'the reason must travel with it')
  // 坏掉的任务不能出现在任何一列里，否则面板会把它当成"还没开始"
  for (const column of BOARD_COLUMNS) assert.ok(!board.columns[column].includes('t2'))
  assert.equal(board.totals.unavailable, 1)
})

test('a task waiting on an unreadable dependency stays blocked, and names it', () => {
  const board = boardOf([
    taskCreated('t1'),
    makeEvent({ type: 'task.updated', kind: 'task', id: 't9', revision: 3, at: 150, payload: { title: 'x' } }),
    taskCreated('t2', ['t9'], 160),
  ])
  // t2 依赖一个坏掉的 t9：不能判成"就绪"（那会让人去开工），也不能当成不存在
  assert.equal(board.tasks.find((task) => task.id === 't2')?.view, 'blocked')
  assert.deepEqual(board.tasks.find((task) => task.id === 't2')?.waitingFor, ['t9'])
  assert.equal(board.degraded, true)
})

test('the board is a pure view: same projection, same board, twice', () => {
  const projection = foldEvents([...taskToDone('t1', 100), taskCreated('t2', ['t1'], 200)])
  const first = buildBoard(/** @type {any} */ (projection).value)
  const second = buildBoard(/** @type {any} */ (projection).value)
  assert.deepEqual(first, second)
})
test('the board carries what the task detail view needs', () => {
  const board = boardOf(taskToDone('t1', 100))
  const task = board.tasks.find((item) => item.id === 't1')
  assert.deepEqual(task.acceptance, ['能跑'])
  assert.equal(task.attempts.length, 1)
  assert.equal(task.evidence.length, 1)
  assert.equal(task.evidence[0].taskId, 't1')
  assert.equal(task.verdicts[0].outcome, 'pass')
})

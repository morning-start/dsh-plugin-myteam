import test from 'node:test'
import assert from 'node:assert/strict'

import { planDependency, planDependencyRemoval, planTaskCreation, taskNodes } from '../../src/domain/task-plan.js'
import { validateDependencies } from '../../src/domain/dag.js'
import { foldEvents } from '../../src/domain/projection/index.js'
import { makeEvent, memberAppointed, teamCreated } from '../fakes/events.js'

const zoneMap = { zones: { frontend: ['src/web/**'], docs: ['docs/**'] } }

/** @param {any[]} events */
function projectOf(events) {
  const folded = foldEvents(events)
  assert.equal(folded.ok, true, `fold failed: ${JSON.stringify(folded)}`)
  return /** @type {any} */ (folded).value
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

const base = () => projectOf([taskCreated('t1', [], 100), taskCreated('t2', ['t1'], 110)])

test('a task needs a title and at least one real acceptance criterion', () => {
  const projection = projectOf([])
  const good = { taskId: 't1', title: '改首页', acceptance: ['能跑'], zoneMap }

  assert.equal(planTaskCreation(projection, good).ok, true)

  for (const broken of [
    { title: '  ' },
    { acceptance: [] },
    { acceptance: [''] },
    { acceptance: ['ok', '  '] },
    { priority: 7 },
  ]) {
    const result = planTaskCreation(projection, { ...good, ...broken })
    assert.equal(result.ok, false, JSON.stringify(broken))
    assert.equal(/** @type {any} */ (result).error.code, 'INVALID_PAYLOAD')
  }
})

test('a task zone must be a name this project maps, or be omitted', () => {
  const projection = projectOf([])
  const common = { taskId: 't1', title: 'x', acceptance: ['a'], zoneMap }

  assert.equal(planTaskCreation(projection, { ...common, zone: 'frontend' }).ok, true)
  assert.equal(planTaskCreation(projection, { ...common, zone: null }).ok, true)

  const unresolved = planTaskCreation(projection, { ...common, zone: 'not-a-zone' })
  assert.equal(/** @type {any} */ (unresolved).error.code, 'ZONE_UNRESOLVED')
})

test('creating a task twice with the same id is ALREADY_EXISTS', () => {
  const result = planTaskCreation(base(), { taskId: 't1', title: 'x', acceptance: ['a'], zoneMap })
  assert.equal(/** @type {any} */ (result).error.code, 'ALREADY_EXISTS')
})

test('dependencies given at creation are checked too, not only the ones added later', () => {
  const projection = projectOf([taskCreated('t1')])

  const missing = planTaskCreation(projection, { taskId: 't2', title: 'x', acceptance: ['a'], deps: ['ghost'], zoneMap })
  assert.equal(/** @type {any} */ (missing).error.code, 'NOT_FOUND')

  const self = planTaskCreation(projection, { taskId: 't2', title: 'x', acceptance: ['a'], deps: ['t2'], zoneMap })
  assert.equal(/** @type {any} */ (self).error.code, 'DEPENDENCY_CYCLE')
})

test('ACCEPTANCE: a cycle across two teams is still a cycle (the graph is project-wide)', () => {
  // 两支队伍各做一条任务，互相依赖收成了一个环。
  // 如果判环按团队过滤，每条队内都"无环"，整体却有环 —— 这就是本批要钉住的事。
  const projection = projectOf([
    teamCreated('core', 100, '核心队'),
    teamCreated('side', 105, '侧队'),
    memberAppointed({ id: 'm-core', teamId: 'core', at: 110 }),
    memberAppointed({ id: 'm-side', teamId: 'side', at: 115 }),
    taskCreated('t1', [], 120),
    taskCreated('t2', ['t1'], 130),
    makeEvent({ type: 'task.assigned', kind: 'task', id: 't1', revision: 2, at: 140, payload: { memberId: 'm-core', attemptId: 't1#1', fromSeq: 0 } }),
    makeEvent({ type: 'task.assigned', kind: 'task', id: 't2', revision: 2, at: 150, payload: { memberId: 'm-side', attemptId: 't2#1', fromSeq: 0 } }),
  ])

  // 确认两条任务确实分属两个团队的人
  assert.equal(projection.entities.get('task__t1').data.assignee.memberId, 'm-core')
  assert.equal(projection.entities.get('task__t2').data.assignee.memberId, 'm-side')

  const result = planDependency(projection, { taskId: 't1', dep: 't2' })
  assert.equal(result.ok, false)
  assert.equal(/** @type {any} */ (result).error.code, 'DEPENDENCY_CYCLE')
  // 环路径必须完整，否则用户不知道从哪断
  assert.match(/** @type {any} */ (result).error.message, /t1 -> t2 -> t1/)
})

test('adding a dependency that closes a cycle is refused with the whole path', () => {
  const projection = projectOf([taskCreated('t1'), taskCreated('t2', ['t1'], 110), taskCreated('t3', ['t2'], 120)])
  const result = planDependency(projection, { taskId: 't1', dep: 't3' })
  assert.equal(/** @type {any} */ (result).error.code, 'DEPENDENCY_CYCLE')
  assert.match(/** @type {any} */ (result).error.message, /t1 -> t3 -> t2 -> t1/)
})

test('a dependency on a task that does not exist is NOT_FOUND', () => {
  const projection = base()
  const result = planDependency(projection, { taskId: 't1', dep: 'ghost' })
  assert.equal(/** @type {any} */ (result).error.code, 'NOT_FOUND')
})

test('a finished task accepts no new dependencies', () => {
  const projection = projectOf([
    taskCreated('t1'),
    makeEvent({ type: 'task.cancelled', kind: 'task', id: 't1', revision: 2, at: 200, payload: { reason: '不做了' } }),
    taskCreated('t2', [], 150),
  ])
  const result = planDependency(projection, { taskId: 't1', dep: 't2' })
  assert.equal(/** @type {any} */ (result).error.code, 'INVALID_TRANSITION')
})

test('adding a dependency that is already there changes nothing', () => {
  const projection = base()
  assert.deepEqual(planDependency(projection, { taskId: 't2', dep: 't1' }), {
    ok: true,
    value: { changed: false, dep: 't1' },
  })
})

test('a diamond is fine: two paths to the same task are not a cycle', () => {
  const projection = projectOf([taskCreated('a'), taskCreated('b', ['a'], 110), taskCreated('c', ['a'], 120)])
  const result = planDependency(projection, { taskId: 'c', dep: 'b' })
  assert.equal(result.ok, true)
  assert.equal(/** @type {any} */ (result).value.changed, true)

  // 连上之后 c 同时依赖 a 与 b，b 又依赖 a —— 仍然是 DAG
  const nodes = taskNodes(projection).map((node) => (node.id === 'c' ? { ...node, deps: [...node.deps, 'b'] } : node))
  assert.deepEqual(nodes.find((node) => node.id === 'c')?.deps, ['a', 'b'])
  assert.equal(validateDependencies(nodes).ok, true)
})

test('removing a dependency that is not there changes nothing', () => {
  const projection = base()
  assert.deepEqual(planDependencyRemoval(projection, { taskId: 't1', dep: 't2' }), {
    ok: true,
    value: { changed: false, dep: 't2' },
  })
  assert.deepEqual(planDependencyRemoval(projection, { taskId: 't2', dep: 't1' }), {
    ok: true,
    value: { changed: true, dep: 't1' },
  })
})

test('an unreadable task is ENTITY_UNAVAILABLE, not NOT_FOUND', () => {
  // 断号：rev1 之后直接 rev3，task.updated 永远折不进来
  const projection = projectOf([
    taskCreated('t1'),
    makeEvent({ type: 'task.updated', kind: 'task', id: 't1', revision: 3, at: 200, payload: { title: 'x' } }),
    taskCreated('t2', [], 150),
  ])
  assert.equal(projection.entities.get('task__t1').state, 'unavailable')

  const result = planDependency(projection, { taskId: 't2', dep: 't1' })
  assert.equal(/** @type {any} */ (result).error.code, 'ENTITY_UNAVAILABLE')
  // 说"不存在"会让人去新建一个，而真相是那条记录要人修
  assert.match(/** @type {any} */ (result).error.message, /t1/)
  assert.match(/** @type {any} */ (result).error.message, /repair it first/)
})

test('a broken task anywhere blocks the cycle check, even if nobody depends on it yet', () => {
  const projection = projectOf([
    taskCreated('t1'),
    taskCreated('t2', [], 120),
    makeEvent({ type: 'task.updated', kind: 'task', id: 't9', revision: 2, at: 150, payload: { title: 'x' } }),
  ])
  // t9 只有 rev2、没有 rev1 → 坏；但 t1/t2 都是好的
  assert.equal(projection.entities.get('task__t9').state, 'unavailable')

  const result = planDependency(projection, { taskId: 't2', dep: 't1' })
  assert.equal(/** @type {any} */ (result).error.code, 'ENTITY_UNAVAILABLE')
  // 在未知的图上判环，会得出"看起来无环"——那比报错更糟
  assert.match(/** @type {any} */ (result).error.message, /looks fine/)
})
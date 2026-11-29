import test from 'node:test'
import assert from 'node:assert/strict'

import { createTaskCommands } from '../src/app/task-commands.js'
import { buildBoard } from '../src/domain/board.js'
import { foldEvents } from '../src/domain/projection/index.js'
import { FrozenClock, MemoryEventStore, SeqIds } from './fakes/ports.js'
import { captainActor, makeEvent, memberActor } from './fakes/events.js'

const zoneMap = { zones: { frontend: ['src/web/**'], docs: ['docs/**'] } }
const captain = captainActor('core')

function setup() {
  const store = new MemoryEventStore()
  const ids = new SeqIds()
  const clock = new FrozenClock(10_000)
  const commands = createTaskCommands({ store, ids, clock })
  return { store, ids, clock, commands }
}

/** 每次从存储重建投影：顺便证明写进去的事件确实折得出来 */
async function projectionOf(store) {
  const scanned = await store.scanAll()
  assert.equal(scanned.ok, true)
  const folded = foldEvents(/** @type {any} */ (scanned).value)
  assert.equal(folded.ok, true, `fold failed: ${JSON.stringify(folded)}`)
  return /** @type {any} */ (folded).value
}

test('createTask writes exactly one event and the task folds back out of it', async () => {
  const { store, commands } = setup()
  const result = await commands.createTask(await projectionOf(store), captain, {
    title: '改首页',
    acceptance: ['能跑', '有测试'],
    zone: 'frontend',
    zoneMap,
  })

  assert.equal(result.ok, true)
  assert.equal(/** @type {any} */ (result).value.taskId, 'task-1')
  assert.equal(store.size, 1, 'one action, one event (C3)')

  const projection = await projectionOf(store)
  const task = projection.entities.get('task__task-1')
  assert.equal(task.data.status, 'planned')
  assert.deepEqual(task.data.acceptance, ['能跑', '有测试'])
  assert.equal(task.data.zone, 'frontend')
})

test('a zone this project does not map is refused and nothing is written', async () => {
  const { store, commands } = setup()
  const result = await commands.createTask(await projectionOf(store), captain, {
    title: '改首页',
    acceptance: ['能跑'],
    zone: 'nope',
    zoneMap,
  })
  assert.equal(/** @type {any} */ (result).error.code, 'ZONE_UNRESOLVED')
  assert.equal(store.size, 0)
})

test('only the captain creates tasks', async () => {
  const { store, commands } = setup()
  const result = await commands.createTask(await projectionOf(store), memberActor('m1'), {
    title: 'x',
    acceptance: ['a'],
    zoneMap,
  })
  assert.equal(/** @type {any} */ (result).error.code, 'FORBIDDEN')
  assert.equal(store.size, 0)
})

test('addDependency appends one event and bumps the task revision', async () => {
  const { store, commands } = setup()
  let projection = await projectionOf(store)
  await commands.createTask(projection, captain, { taskId: 't1', title: 'a', acceptance: ['x'], zoneMap })
  projection = await projectionOf(store)
  await commands.createTask(projection, captain, { taskId: 't2', title: 'b', acceptance: ['x'], zoneMap })
  projection = await projectionOf(store)

  const before = store.size
  const result = await commands.addDependency(projection, captain, { taskId: 't2', dep: 't1' })
  assert.equal(result.ok, true)
  assert.equal(/** @type {any} */ (result).value.changed, true)
  assert.equal(store.size, before + 1)

  const after = await projectionOf(store)
  assert.deepEqual(after.entities.get('task__t2').data.deps, ['t1'])
  assert.equal(after.entities.get('task__t2').revision, 2)
})

test('adding a dependency twice writes nothing the second time (C22)', async () => {
  const { store, commands } = setup()
  let projection = await projectionOf(store)
  await commands.createTask(projection, captain, { taskId: 't1', title: 'a', acceptance: ['x'], zoneMap })
  projection = await projectionOf(store)
  await commands.createTask(projection, captain, { taskId: 't2', title: 'b', acceptance: ['x'], deps: ['t1'], zoneMap })
  projection = await projectionOf(store)

  const before = store.size
  const again = await commands.addDependency(projection, captain, { taskId: 't2', dep: 't1' })
  assert.equal(/** @type {any} */ (again).value.changed, false)
  assert.equal(store.size, before, 'idempotent, not "do it again"')
})

test('ACCEPTANCE: a cycle that spans two teams is refused and nothing is written', async () => {
  const { store, clock, commands } = setup()
  let projection = await projectionOf(store)

  // 两支队伍各一个人，各做一条任务
  await store.append(makeEvent({ type: 'team.created', kind: 'team', id: 'core', revision: 1, at: clock.now(), payload: { name: '核心队', goal: 'x', captainSession: { host: 'dsh', id: 's' } } }))
  await store.append(makeEvent({ type: 'team.created', kind: 'team', id: 'side', revision: 1, at: clock.now(), payload: { name: '侧队', goal: 'y', captainSession: { host: 'dsh', id: 's2' } } }))
  await store.append(makeEvent({ type: 'member.appointed', kind: 'member', id: 'm-core', revision: 1, at: clock.now(), payload: { teamId: 'core', roleId: 'r', roleHash: 'sha256:a', instanceName: 'core-1', writeSet: { patterns: ['src/web/**'] }, sessionRef: null } }))
  await store.append(makeEvent({ type: 'member.appointed', kind: 'member', id: 'm-side', revision: 1, at: clock.now(), payload: { teamId: 'side', roleId: 'r', roleHash: 'sha256:a', instanceName: 'side-1', writeSet: { patterns: ['docs/**'] }, sessionRef: null } }))

  projection = await projectionOf(store)
  await commands.createTask(projection, captain, { taskId: 't1', title: '核心队的活', acceptance: ['x'], zoneMap })
  projection = await projectionOf(store)
  await commands.createTask(projection, captain, { taskId: 't2', title: '侧队的活', acceptance: ['x'], deps: ['t1'], zoneMap })
  projection = await projectionOf(store)

  await store.append(makeEvent({ type: 'task.assigned', kind: 'task', id: 't1', revision: 2, at: clock.now(), payload: { memberId: 'm-core', attemptId: 't1#1', fromSeq: 0 } }))
  await store.append(makeEvent({ type: 'task.assigned', kind: 'task', id: 't2', revision: 2, at: clock.now(), payload: { memberId: 'm-side', attemptId: 't2#1', fromSeq: 0 } }))
  projection = await projectionOf(store)

  const before = store.size
  const result = await commands.addDependency(projection, captain, { taskId: 't1', dep: 't2' })

  assert.equal(result.ok, false)
  assert.equal(/** @type {any} */ (result).error.code, 'DEPENDENCY_CYCLE')
  assert.match(/** @type {any} */ (result).error.message, /t1 -> t2 -> t1/)
  assert.equal(store.size, before, 'a refused dependency must not reach storage')
})

test('removing a dependency writes one event; removing an absent one writes nothing', async () => {
  const { store, commands } = setup()
  let projection = await projectionOf(store)
  await commands.createTask(projection, captain, { taskId: 't1', title: 'a', acceptance: ['x'], zoneMap })
  projection = await projectionOf(store)
  await commands.createTask(projection, captain, { taskId: 't2', title: 'b', acceptance: ['x'], deps: ['t1'], zoneMap })
  projection = await projectionOf(store)

  const before = store.size
  const absent = await commands.removeDependency(projection, captain, { taskId: 't1', dep: 't2' })
  assert.equal(/** @type {any} */ (absent).value.changed, false)
  assert.equal(store.size, before)

  const removed = await commands.removeDependency(projection, captain, { taskId: 't2', dep: 't1' })
  assert.equal(/** @type {any} */ (removed).value.changed, true)
  assert.equal(store.size, before + 1)

  const after = await projectionOf(store)
  assert.deepEqual(after.entities.get('task__t2').data.deps, [])
  // 断开之后 t2 立刻变成就绪
  assert.deepEqual(buildBoard(after).columns.ready.sort(), ['t1', 't2'])
})
import test from 'node:test'
import assert from 'node:assert/strict'

import { createTaskCommands } from '../../src/app/task-commands.js'
import { buildBoard } from '../../src/domain/board.js'
import { foldEvents } from '../../src/domain/projection/index.js'
import { FrozenClock, MemoryEventStore, SeqIds } from '../fakes/ports.js'
import { captainActor, makeEvent, memberActor } from '../fakes/events.js'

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

test('assignTask writes one event and the task becomes running with an attempt', async () => {
  const { store, clock, commands } = setup()
  await store.append(makeEvent({ type: 'team.created', kind: 'team', id: 'core', revision: 1, at: clock.now(), payload: { name: '核心队', goal: 'x', captainSession: { host: 'dsh', id: 's' } } }))
  await store.append(
    makeEvent({
      type: 'member.appointed',
      kind: 'member',
      id: 'm1',
      revision: 1,
      at: clock.now(),
      payload: {
        teamId: 'core',
        roleId: 'code-front',
        roleHash: 'sha256:a',
        instanceName: '前端-1',
        writeSet: { patterns: ['src/web/**'], hash: 'h' },
        sessionRef: { sessionId: 's-m1', generation: 1 },
      },
    }),
  )
  await store.append(makeEvent({ type: 'task.created', kind: 'task', id: 't1', revision: 1, at: clock.now(), payload: { title: '改首页', acceptance: ['x'], priority: 1, zone: 'frontend' } }))

  const before = store.size
  const result = await commands.assignTask(await projectionOf(store), captain, {
    taskId: 't1',
    memberId: 'm1',
    fromSeq: 12,
    zoneMap,
  })

  assert.equal(result.ok, true)
  assert.equal(/** @type {any} */ (result).value.attemptId, 't1#1')
  assert.equal(store.size, before + 1, 'one action, one event (C3)')

  const projection = await projectionOf(store)
  const task = projection.entities.get('task__t1').data
  assert.equal(task.status, 'running')
  assert.deepEqual(task.assignee, { memberId: 'm1', attemptId: 't1#1' })
  assert.equal(task.attempts[0].fromSeq, 12)
})

test('assignTask refuses an out-of-scope task and writes nothing (C18)', async () => {
  const { store, clock, commands } = setup()
  await store.append(makeEvent({ type: 'team.created', kind: 'team', id: 'core', revision: 1, at: clock.now(), payload: { name: '核心队', goal: 'x', captainSession: { host: 'dsh', id: 's' } } }))
  await store.append(
    makeEvent({
      type: 'member.appointed',
      kind: 'member',
      id: 'm1',
      revision: 1,
      at: clock.now(),
      payload: {
        teamId: 'core',
        roleId: 'code-front',
        roleHash: 'sha256:a',
        instanceName: '前端-1',
        writeSet: { patterns: ['src/web/**'], hash: 'h' },
        sessionRef: { sessionId: 's-m1', generation: 1 },
      },
    }),
  )
  await store.append(makeEvent({ type: 'task.created', kind: 'task', id: 't1', revision: 1, at: clock.now(), payload: { title: '写文档', acceptance: ['x'], priority: 1, zone: 'docs' } }))

  const before = store.size
  const result = await commands.assignTask(await projectionOf(store), captain, { taskId: 't1', memberId: 'm1', fromSeq: 3, zoneMap })

  assert.equal(result.ok, false)
  assert.equal(/** @type {any} */ (result).error.code, 'OUT_OF_SCOPE_WRITE')
  assert.equal(store.size, before, 'a refused assignment must not reach storage')
  const projection = await projectionOf(store)
  assert.equal(projection.entities.get('task__t1').data.status, 'planned')
})

test('assignTask refuses a second task to a member already at the team concurrency (R3), and force bypasses it', async () => {
  const { store, clock, commands } = setup()
  // team concurrency 2：先派两个在跑任务，第三个被拒，force 放行
  await store.append(makeEvent({ type: 'team.created', kind: 'team', id: 'core', revision: 1, at: clock.now(), payload: { name: '核心队', goal: 'x', concurrency: 2, captainSession: { host: 'dsh', id: 's' } } }))
  await store.append(
    makeEvent({
      type: 'member.appointed',
      kind: 'member',
      id: 'm1',
      revision: 1,
      at: clock.now(),
      payload: { teamId: 'core', roleId: 'code-front', roleHash: 'sha256:a', instanceName: '前端-1', writeSet: { patterns: ['src/web/**'], hash: 'h' }, sessionRef: { sessionId: 's-m1', generation: 1 } },
    }),
  )
  for (const id of ['t1', 't2']) {
    await store.append(makeEvent({ type: 'task.created', kind: 'task', id, revision: 1, at: clock.now(), payload: { title: `任务 ${id}`, acceptance: ['x'], priority: 1, zone: 'frontend' } }))
  }
  await store.append(makeEvent({ type: 'task.created', kind: 'task', id: 't3', revision: 1, at: clock.now(), payload: { title: '任务 t3', acceptance: ['x'], priority: 1, zone: 'frontend' } }))

  const first = await commands.assignTask(await projectionOf(store), captain, { taskId: 't1', memberId: 'm1', fromSeq: 0, zoneMap })
  assert.equal(first.ok, true)
  const second = await commands.assignTask(await projectionOf(store), captain, { taskId: 't2', memberId: 'm1', fromSeq: 1, zoneMap })
  assert.equal(second.ok, true, 'second within concurrency 2 is allowed')

  const before = store.size
  const third = await commands.assignTask(await projectionOf(store), captain, { taskId: 't3', memberId: 'm1', fromSeq: 2, zoneMap })
  assert.equal(third.ok, false)
  assert.equal(/** @type {any} */ (third).error.code, 'CONCURRENCY_EXCEEDED')
  assert.equal(store.size, before, 'a refused assignment must not reach storage')

  const forced = await commands.assignTask(await projectionOf(store), captain, { taskId: 't3', memberId: 'm1', fromSeq: 2, zoneMap, force: true })
  assert.equal(forced.ok, true, 'force:true deliberately overloads the member')
  assert.equal(store.size, before + 1, 'the forced assignment writes exactly one event')
})

test('only the captain assigns work', async () => {
  const { store, commands } = setup()
  const result = await commands.assignTask(await projectionOf(store), memberActor('m1'), { taskId: 't1', memberId: 'm1', fromSeq: 0, zoneMap })
  assert.equal(/** @type {any} */ (result).error.code, 'FORBIDDEN')
  assert.equal(store.size, 0)
})

test('noteDispatchFailure writes one event and leaves the task planned', async () => {
  const { store, clock, commands } = setup()
  await store.append(makeEvent({ type: 'team.created', kind: 'team', id: 'core', revision: 1, at: clock.now(), payload: { name: '核心队', goal: 'x', captainSession: { host: 'dsh', id: 's' } } }))
  await store.append(makeEvent({ type: 'task.created', kind: 'task', id: 't1', revision: 1, at: clock.now(), payload: { title: '要做', acceptance: ['x'], priority: 1, zone: null, deps: [] } }))

  const before = store.size
  const noted = await commands.noteDispatchFailure(await projectionOf(store), captain, {
    taskId: 't1',
    memberId: 'm1',
    attemptId: 't1#1',
    reason: 'subagent "s-1" is unavailable',
  })
  assert.equal(noted.ok, true, JSON.stringify(noted))
  assert.equal(store.size, before + 1, 'one action, one event')

  const task = (await projectionOf(store)).entities.get('task__t1').data
  assert.equal(task.status, 'planned', '记录原因不是状态转移')
  assert.equal(task.dispatchFailures[0].reason, 'subagent "s-1" is unavailable')

  // 只有队长能记：成员调它没有入口
  const byMember = await commands.noteDispatchFailure(await projectionOf(store), memberActor('m1'), {
    taskId: 't1',
    memberId: 'm1',
    reason: 'x',
  })
  assert.equal(/** @type {any} */ (byMember).error.code, 'FORBIDDEN')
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
test('archiving only touches a done task, and keeps the status done', async () => {
  const { store, commands } = setup()
  /** @param {any} task */
  const projectionOfTask = (task) => ({
    entities: new Map([['task__t1', { kind: 'task', id: 't1', revision: 1, state: 'ok', data: task }]]),
  })
  const done = { id: 't1', status: 'done', acceptance: ['能跑'], deps: [], attempts: [], verdicts: [], evidence: [] }

  const archived = await commands.archiveTask(projectionOfTask({ ...done }), captain, { taskId: 't1' })
  assert.equal(archived.ok, true, JSON.stringify(archived))
  assert.equal(store.size, 1, 'one action, one event')
  const scanned = await store.scanAll()
  assert.equal(/** @type {any} */ (scanned).value[0].type, 'task.archived')

  const again = await commands.archiveTask(
    projectionOfTask({ ...done, archivedAt: 5 }),
    captain,
    { taskId: 't1' },
  )
  assert.equal(again.ok, false)
  assert.equal(again.error.code, 'INVALID_TRANSITION')

  const running = await commands.archiveTask(projectionOfTask({ ...done, status: 'running' }), captain, { taskId: 't1' })
  assert.equal(running.ok, false)
  assert.equal(running.error.code, 'INVALID_TRANSITION')
  assert.equal(store.size, 1, 'refusals write nothing')
})

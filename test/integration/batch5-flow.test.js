import test from 'node:test'
import assert from 'node:assert/strict'

import { createMemberCommands } from '../../src/app/member-commands.js'
import { createTaskCommands } from '../../src/app/task-commands.js'
import { buildBoard } from '../../src/domain/board.js'
import { commandView } from '../../src/domain/drain.js'
import { foldEvents } from '../../src/domain/projection/index.js'
import { COMMAND_TTL_MS } from '../../src/domain/report.js'
import { FrozenClock, MemoryEventStore, SeqIds } from '../fakes/ports.js'
import { captainActor, makeEvent, memberActor } from '../fakes/events.js'

const captain = captainActor('core')
const m1 = memberActor('m1')
const zoneMap = { zones: { frontend: ['src/web/**'] } }

function setup() {
  const store = new MemoryEventStore()
  const ids = new SeqIds()
  const clock = new FrozenClock(10_000)
  const tasks = createTaskCommands({ store, ids, clock })
  const member = createMemberCommands({ store, ids, clock })
  return { store, ids, clock, tasks, member }
}

async function projectionOf(store) {
  const scanned = await store.scanAll()
  assert.equal(scanned.ok, true)
  const folded = foldEvents(/** @type {any} */ (scanned).value)
  assert.equal(folded.ok, true, `fold failed: ${JSON.stringify(folded)}`)
  return /** @type {any} */ (folded).value
}

/** 一支队 + 一个成员 + 一条任务，已经派给他（running） */
async function seedAssigned(ctx) {
  const { store, clock, tasks } = ctx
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
  await store.append(makeEvent({ type: 'task.created', kind: 'task', id: 't1', revision: 1, at: clock.now(), payload: { title: '改首页', acceptance: ['能跑'], priority: 1, zone: 'frontend' } }))
  const assigned = await tasks.assignTask(await projectionOf(store), captain, { taskId: 't1', memberId: 'm1', fromSeq: 5, zoneMap })
  assert.equal(assigned.ok, true)
}

const toSeqOf = () => 42

test('ACCEPTANCE: the whole path - assign, report, drain, evidence, verdict, complete', async () => {
  const ctx = setup()
  const { store, clock, tasks, member } = ctx
  await seedAssigned(ctx)

  // 1. 成员投 progress → 队长 drain → applied
  const progress = await member.report(await projectionOf(store), m1, {
    taskId: 't1',
    attemptId: 't1#1',
    kind: 'progress',
    payload: { note: '改到一半' },
  })
  assert.equal(progress.ok, true)

  const drainedProgress = await tasks.drain(await projectionOf(store), captain, { toSeqOf })
  assert.deepEqual(/** @type {any} */ (drainedProgress).value.drained, [{ commandId: 'command-1', action: 'applied' }])

  // 2. 成员投 submit → drain 把它变成 task.submitted（**不是** command.applied）
  const submit = await member.report(await projectionOf(store), m1, {
    taskId: 't1',
    attemptId: 't1#1',
    kind: 'submit',
    payload: { note: '做完了' },
  })
  assert.equal(submit.ok, true)

  const beforeSubmitDrain = store.size
  const drainedSubmit = await tasks.drain(await projectionOf(store), captain, { toSeqOf })
  assert.deepEqual(/** @type {any} */ (drainedSubmit).value.drained, [{ commandId: 'command-2', action: 'submitted' }])
  assert.equal(store.size, beforeSubmitDrain + 1, 'one event, not two: no command.applied alongside (T8)')

  let projection = await projectionOf(store)
  assert.equal(projection.entities.get('task__t1').data.status, 'gate')
  const attempt = projection.entities.get('task__t1').data.attempts[0]
  assert.equal(attempt.outcome, 'submitted')
  assert.equal(attempt.toSeq, 42)
  // 命令被消费的证据在 task.submitted 的 payload 里，而命令自己的状态是推导出来的
  assert.equal(projection.entities.get('command__command-2').data.status, 'pending', 'the row itself never changes')
  assert.equal(commandView(projection.entities.get('command__command-2'), projection), 'applied', 'the view derives it')
  assert.equal(projection.entities.get('task__t1').data.lastConsumedCommandId, 'command-2')

  // 3. 成员记证据
  assert.equal((await member.recordEvidence(projection, m1, { taskId: 't1', attemptId: 't1#1', kind: 'note', summary: '测试通过' })).ok, true)

  // 4. 没证据前不能完成；有证据但没裁决也不能完成
  projection = await projectionOf(store)
  const noVerdict = await tasks.completeTask(projection, captain, { taskId: 't1', attemptId: 't1#1', scopeOk: true })
  assert.equal(/** @type {any} */ (noVerdict).error.code, 'TASK_NOT_READY')
  assert.match(/** @type {any} */ (noVerdict).error.message, /pass verdict/)

  // 5. 裁决 pass
  const verdict = await tasks.review(projection, captain, { taskId: 't1', attemptId: 't1#1', outcome: 'pass', note: '可以' })
  assert.equal(verdict.ok, true)

  // 6. 完成
  projection = await projectionOf(store)
  const done = await tasks.completeTask(projection, captain, { taskId: 't1', attemptId: 't1#1', scopeOk: true })
  assert.equal(done.ok, true)

  projection = await projectionOf(store)
  assert.equal(projection.entities.get('task__t1').data.status, 'done')
  assert.deepEqual(buildBoard(projection).columns.done, ['t1'])
})

test('a second drain has nothing to do: consumption is idempotent (C22)', async () => {
  const ctx = setup()
  const { store, tasks, member } = ctx
  await seedAssigned(ctx)
  await member.report(await projectionOf(store), m1, { taskId: 't1', attemptId: 't1#1', kind: 'progress', payload: { note: 'x' } })

  assert.equal(/** @type {any} */ (await tasks.drain(await projectionOf(store), captain, { toSeqOf })).value.drained.length, 1)
  const before = store.size
  const again = await tasks.drain(await projectionOf(store), captain, { toSeqOf })
  assert.deepEqual(/** @type {any} */ (again).value.drained, [])
  assert.equal(store.size, before)
})

test('an expired command is rejected, never executed (D13)', async () => {
  const ctx = setup()
  const { store, clock, tasks, member } = ctx
  await seedAssigned(ctx)
  await member.report(await projectionOf(store), m1, { taskId: 't1', attemptId: 't1#1', kind: 'submit', payload: { note: '交了' } })

  clock.advance(COMMAND_TTL_MS + 1)
  const drained = await tasks.drain(await projectionOf(store), captain, { toSeqOf })
  assert.deepEqual(/** @type {any} */ (drained).value.drained, [{ commandId: 'command-1', action: 'rejected' }])

  const projection = await projectionOf(store)
  const command = projection.entities.get('command__command-1').data
  assert.equal(command.status, 'rejected')
  // 关键：任务没有因此前进——过期不等于执行过
  assert.equal(projection.entities.get('task__t1').data.status, 'running')
})

test('a submit whose attempt already ended is rejected, not applied', async () => {
  const ctx = setup()
  const { store, tasks, member } = ctx
  await seedAssigned(ctx)
  await member.report(await projectionOf(store), m1, { taskId: 't1', attemptId: 't1#1', kind: 'submit', payload: { note: '交了' } })

  // 队长把这条任务撤了（attempt 跟着结束），那条 submit 就没东西可交了
  await store.append(makeEvent({ type: 'task.revoked', kind: 'task', id: 't1', revision: 3, at: 20_000, payload: { attemptId: 't1#1', toSeq: 9, reason: '改派给别人' } }))

  const drained = await tasks.drain(await projectionOf(store), captain, { toSeqOf })
  assert.deepEqual(/** @type {any} */ (drained).value.drained, [{ commandId: 'command-1', action: 'rejected' }])
})

test('drain without a session seq refuses and writes nothing (T9)', async () => {
  const ctx = setup()
  const { store, tasks, member } = ctx
  await seedAssigned(ctx)
  await member.report(await projectionOf(store), m1, { taskId: 't1', attemptId: 't1#1', kind: 'submit', payload: { note: '交了' } })

  const before = store.size
  const result = await tasks.drain(await projectionOf(store), captain, {})
  assert.equal(/** @type {any} */ (result).error.code, 'INVALID_PAYLOAD')
  assert.match(/** @type {any} */ (result).error.message, /toSeq/)
  assert.equal(store.size, before, 'nothing was consumed, so the command is still pending')
  assert.equal((await projectionOf(store)).entities.get('command__command-1').data.status, 'pending')
})

test('a verdict needs a note, and an attempt can only be judged once', async () => {
  const ctx = setup()
  const { store, tasks, member } = ctx
  await seedAssigned(ctx)
  await member.report(await projectionOf(store), m1, { taskId: 't1', attemptId: 't1#1', kind: 'submit', payload: { note: '交了' } })
  await tasks.drain(await projectionOf(store), captain, { toSeqOf })

  const projection = await projectionOf(store)
  const noNote = await tasks.review(projection, captain, { taskId: 't1', attemptId: 't1#1', outcome: 'fail', note: '  ' })
  assert.equal(/** @type {any} */ (noNote).error.code, 'INVALID_PAYLOAD')

  const fail = await tasks.review(projection, captain, { taskId: 't1', attemptId: 't1#1', outcome: 'fail', note: '没写测试' })
  assert.equal(fail.ok, true)

  const after = await projectionOf(store)
  // fail 把任务放回池子，并清掉 assignee
  assert.equal(after.entities.get('task__t1').data.status, 'planned')
  assert.equal(after.entities.get('task__t1').data.assignee, null)
  // 同一个 attempt 不能再裁一次：它已经结束了
  const again = await tasks.review(after, captain, { taskId: 't1', attemptId: 't1#1', outcome: 'pass', note: '再试试' })
  assert.equal(again.ok, false)
})

test('a consumed submit is never drained twice - the command row stays pending, the view does not (T8)', async () => {
  const ctx = setup()
  const { store, tasks, member } = ctx
  await seedAssigned(ctx)
  await member.report(await projectionOf(store), m1, { taskId: 't1', attemptId: 't1#1', kind: 'submit', payload: { note: '交了' } })
  await tasks.drain(await projectionOf(store), captain, { toSeqOf })

  // 这条命令没有被写 command.applied，所以"还在队列里"是个陷阱：
  // 再消费一次会给一条**已经成功执行过**的命令补一条 rejected
  const before = store.size
  const again = await tasks.drain(await projectionOf(store), captain, { toSeqOf })
  assert.deepEqual(/** @type {any} */ (again).value.drained, [])
  assert.equal(store.size, before)
  assert.equal((await projectionOf(store)).entities.get('command__command-1').data.status, 'pending')
})

test('completion refuses without the out-of-scope result, and refuses when it is negative (C24)', async () => {
  const ctx = setup()
  const { store, tasks, member } = ctx
  await seedAssigned(ctx)
  await member.report(await projectionOf(store), m1, { taskId: 't1', attemptId: 't1#1', kind: 'submit', payload: { note: '交了' } })
  await tasks.drain(await projectionOf(store), captain, { toSeqOf })
  await member.recordEvidence(await projectionOf(store), m1, { taskId: 't1', attemptId: 't1#1', kind: 'note', summary: '好了' })
  let projection = await projectionOf(store)
  await tasks.review(projection, captain, { taskId: 't1', attemptId: 't1#1', outcome: 'pass', note: '可以' })
  projection = await projectionOf(store)

  const missing = await tasks.completeTask(projection, captain, { taskId: 't1', attemptId: 't1#1' })
  assert.equal(/** @type {any} */ (missing).error.code, 'INVALID_PAYLOAD')
  assert.match(/** @type {any} */ (missing).error.message, /scopeOk/)

  const refused = await tasks.completeTask(projection, captain, { taskId: 't1', attemptId: 't1#1', scopeOk: false })
  assert.equal(/** @type {any} */ (refused).error.code, 'OUT_OF_SCOPE_WRITE')
  // 状态没动：越界不推进，留给队长处置
  assert.equal((await projectionOf(store)).entities.get('task__t1').data.status, 'gate')
})

test('completion refuses when there is no evidence (EV4)', async () => {
  const ctx = setup()
  const { store, tasks, member } = ctx
  await seedAssigned(ctx)
  await member.report(await projectionOf(store), m1, { taskId: 't1', attemptId: 't1#1', kind: 'submit', payload: { note: '交了' } })
  await tasks.drain(await projectionOf(store), captain, { toSeqOf })
  let projection = await projectionOf(store)
  await tasks.review(projection, captain, { taskId: 't1', attemptId: 't1#1', outcome: 'pass', note: '可以' })

  projection = await projectionOf(store)
  const result = await tasks.completeTask(projection, captain, { taskId: 't1', attemptId: 't1#1', scopeOk: true })
  assert.equal(/** @type {any} */ (result).error.code, 'TASK_NOT_READY')
  assert.match(/** @type {any} */ (result).error.message, /evidence/)
})

test('only the captain drains, judges and completes', async () => {
  const ctx = setup()
  const { store, tasks } = ctx
  await seedAssigned(ctx)
  const projection = await projectionOf(store)

  assert.equal(/** @type {any} */ (await tasks.drain(projection, m1, { toSeqOf })).error.code, 'FORBIDDEN')
  assert.equal(/** @type {any} */ (await tasks.review(projection, m1, { taskId: 't1', attemptId: 't1#1', outcome: 'pass', note: 'x' })).error.code, 'FORBIDDEN')
  assert.equal(/** @type {any} */ (await tasks.completeTask(projection, m1, { taskId: 't1', attemptId: 't1#1', scopeOk: true })).error.code, 'FORBIDDEN')
})
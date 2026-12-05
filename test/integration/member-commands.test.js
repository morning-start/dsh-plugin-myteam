import test from 'node:test'
import assert from 'node:assert/strict'

import { createMemberCommands } from '../../src/app/member-commands.js'
import { foldEvents } from '../../src/domain/projection/index.js'
import { COMMAND_TTL_MS } from '../../src/domain/report.js'
import { FrozenClock, MemoryEventStore, SeqIds } from '../fakes/ports.js'
import { captainActor, makeEvent, memberActor } from '../fakes/events.js'

function setup() {
  const store = new MemoryEventStore()
  const ids = new SeqIds()
  const clock = new FrozenClock(10_000)
  const commands = createMemberCommands({ store, ids, clock })
  return { store, ids, clock, commands }
}

async function projectionOf(store) {
  const scanned = await store.scanAll()
  assert.equal(scanned.ok, true)
  const folded = foldEvents(/** @type {any} */ (scanned).value)
  assert.equal(folded.ok, true, `fold failed: ${JSON.stringify(folded)}`)
  return /** @type {any} */ (folded).value
}

/** 一支队 + 一个成员 + 一条派给他的任务（running） */
async function seedRunning(store, clock) {
  await store.append(
    makeEvent({ type: 'team.created', kind: 'team', id: 'core', revision: 1, at: clock.now(), payload: { name: '核心队', goal: 'x', captainSession: { host: 'dsh', id: 's' } } }),
  )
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
  await store.append(
    makeEvent({ type: 'task.created', kind: 'task', id: 't1', revision: 1, at: clock.now(), payload: { title: '改首页', acceptance: ['x'], priority: 1 } }),
  )
  await store.append(
    makeEvent({ type: 'task.assigned', kind: 'task', id: 't1', revision: 2, at: clock.now(), payload: { memberId: 'm1', attemptId: 't1#1', fromSeq: 0 } }),
  )
}

test('report writes one command event, pending, owned by the reporting member', async () => {
  const { store, clock, commands } = setup()
  await seedRunning(store, clock)

  const before = store.size
  const result = await commands.report(await projectionOf(store), memberActor('m1'), {
    taskId: 't1',
    attemptId: 't1#1',
    kind: 'progress',
    payload: { note: '改到一半' },
  })

  assert.equal(result.ok, true)
  assert.equal(store.size, before + 1, 'one action, one event (C3)')

  const projection = await projectionOf(store)
  const command = projection.entities.get('command__command-1').data
  assert.equal(command.status, 'pending')
  assert.equal(command.fromMemberId, 'm1', 'the author comes from the actor, not the payload')
  assert.equal(command.expiresAt, clock.now() + COMMAND_TTL_MS)
  assert.equal(command.taskId, 't1')
})

test('a duplicate submit writes nothing and is not an error', async () => {
  const { store, clock, commands } = setup()
  await seedRunning(store, clock)
  // 先把它推到 gate：直接写一条 submit 事件
  await store.append(makeEvent({ type: 'task.submitted', kind: 'task', id: 't1', revision: 3, at: clock.now(), payload: { attemptId: 't1#1', toSeq: 2 } }))

  const before = store.size
  const result = await commands.report(await projectionOf(store), memberActor('m1'), {
    taskId: 't1',
    attemptId: 't1#1',
    kind: 'submit',
    payload: { note: '再交一次' },
  })

  assert.equal(result.ok, true)
  assert.equal(/** @type {any} */ (result).value.duplicate, true)
  assert.equal(store.size, before, 'the client thinks it already sent it; we do not write twice')
})

test('the captain cannot report as a member', async () => {
  const { store, clock, commands } = setup()
  await seedRunning(store, clock)
  const before = store.size

  const result = await commands.report(await projectionOf(store), captainActor('core'), {
    taskId: 't1',
    attemptId: 't1#1',
    kind: 'progress',
    payload: { note: 'x' },
  })
  assert.equal(/** @type {any} */ (result).error.code, 'FORBIDDEN')
  assert.equal(store.size, before)
})

test('recordEvidence writes one evidence event that the task can be completed against later', async () => {
  const { store, clock, commands } = setup()
  await seedRunning(store, clock)

  const before = store.size
  const result = await commands.recordEvidence(await projectionOf(store), memberActor('m1'), {
    taskId: 't1',
    attemptId: 't1#1',
    kind: 'note',
    summary: '改完了，测试通过',
  })

  assert.equal(result.ok, true)
  assert.equal(store.size, before + 1)

  const projection = await projectionOf(store)
  const evidence = projection.entities.get('evidence__evidence-1').data
  assert.equal(evidence.taskId, 't1')
  assert.equal(evidence.attemptId, 't1#1')
  assert.equal(evidence.addedBy, 'm1')
  assert.equal(evidence.summary, '改完了，测试通过')
})

test('evidence for another member attempt is refused and nothing is written', async () => {
  const { store, clock, commands } = setup()
  await seedRunning(store, clock)
  const before = store.size

  const result = await commands.recordEvidence(await projectionOf(store), memberActor('m2'), {
    taskId: 't1',
    attemptId: 't1#1',
    kind: 'note',
    summary: '这是我的功劳',
  })
  assert.equal(/** @type {any} */ (result).error.code, 'FORBIDDEN')
  assert.equal(store.size, before)
})
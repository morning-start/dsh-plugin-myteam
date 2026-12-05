import test from 'node:test'
import assert from 'node:assert/strict'

import { createKnowledgeCommands } from '../../src/app/knowledge-commands.js'
import { createRunCommands } from '../../src/app/run-commands.js'
import { foldEvents } from '../../src/domain/projection/index.js'
import { FrozenClock, MemoryEventStore, SeqIds } from '../fakes/ports.js'
import { captainActor, humanActor, makeEvent, memberActor, teamCreated } from '../fakes/events.js'

const captain = captainActor('core')

function setup() {
  const store = new MemoryEventStore()
  const ids = new SeqIds()
  const clock = new FrozenClock(20_000)
  return {
    store,
    ids,
    clock,
    run: createRunCommands({ store, ids, clock }),
    knowledge: createKnowledgeCommands({ store, ids, clock }),
  }
}

async function projectionOf(store) {
  const scanned = await store.scanAll()
  assert.equal(scanned.ok, true)
  const folded = foldEvents(/** @type {any} */ (scanned).value)
  assert.equal(folded.ok, true, `fold failed: ${JSON.stringify(folded)}`)
  return /** @type {any} */ (folded).value
}

async function seed(store, events) {
  for (const event of events) await store.append(event)
  return projectionOf(store)
}

function seedTaskAndEvidence() {
  return [
    teamCreated(),
    makeEvent({
      type: 'task.created',
      kind: 'task',
      id: 't1',
      revision: 1,
      payload: { title: '任务', acceptance: ['能跑'], priority: 1 },
      at: 210,
    }),
    makeEvent({
      type: 'evidence.recorded',
      kind: 'evidence',
      id: 'e1',
      revision: 1,
      payload: { taskId: 't1', attemptId: 't1#1', kind: 'note', summary: '做完了' },
      actor: memberActor('m1'),
      at: 211,
    }),
  ]
}

function taskDone() {
  return [
    teamCreated(),
    makeEvent({
      type: 'task.created',
      kind: 'task',
      id: 't1',
      revision: 1,
      payload: { title: '任务', acceptance: ['能跑'], priority: 1 },
      at: 310,
    }),
    makeEvent({
      type: 'task.assigned',
      kind: 'task',
      id: 't1',
      revision: 2,
      payload: { memberId: 'm1', attemptId: 't1#1', fromSeq: 0 },
      at: 311,
    }),
    makeEvent({
      type: 'evidence.recorded',
      kind: 'evidence',
      id: 'e1',
      revision: 1,
      payload: { taskId: 't1', attemptId: 't1#1', kind: 'note', summary: '做完了' },
      actor: memberActor('m1'),
      at: 312,
    }),
    makeEvent({
      type: 'task.submitted',
      kind: 'task',
      id: 't1',
      revision: 3,
      payload: { attemptId: 't1#1', toSeq: 1 },
      at: 313,
    }),
    makeEvent({
      type: 'task.verdict',
      kind: 'task',
      id: 't1',
      revision: 4,
      payload: { attemptId: 't1#1', outcome: 'pass', note: '可以' },
      at: 314,
    }),
    makeEvent({
      type: 'task.completed',
      kind: 'task',
      id: 't1',
      revision: 5,
      payload: { attemptId: 't1#1' },
      at: 315,
    }),
  ]
}

test('create -> start -> update -> cancel writes one event per action and folds each time', async () => {
  const { store, run } = setup()
  let projection = await seed(store, [teamCreated()])

  const created = await run.createRun(projection, captain, {
    teamId: 'core',
    workflowId: 'wf-settle',
    workflowRevision: 2,
    workflowHash: 'sha256:5d81',
    configRev: 3,
    completionCondition: '12 个任务的 AC 全部有证据',
  })
  assert.equal(created.ok, true)
  assert.equal(/** @type {any} */ (created).value.runId, 'run-1')
  assert.equal(store.appends, 2, 'team seed + one run event')

  projection = await projectionOf(store)
  assert.equal(projection.entities.get('run__run-1').data.status, 'planned')

  const started = await run.startRun(projection, humanActor(), { runId: 'run-1' })
  assert.equal(started.ok, true)
  projection = await projectionOf(store)
  assert.equal(projection.entities.get('run__run-1').data.status, 'running')

  const updated = await run.updateRun(projection, captain, {
    runId: 'run-1',
    completionCondition: '12 个任务的 AC 全部有证据，且门禁链存档完成',
    completionRevision: 2,
    taskMapDelta: { set: [{ templateKey: 'T1', taskIds: ['t1'] }] },
  })
  assert.equal(updated.ok, true)
  projection = await projectionOf(store)
  const runData = projection.entities.get('run__run-1').data
  assert.equal(runData.completionRevision, 2)
  assert.deepEqual(runData.taskMap, [{ templateKey: 'T1', taskIds: ['t1'] }])

  const cancelled = await run.cancelRun(projection, captain, { runId: 'run-1', reason: '换方案' })
  assert.equal(cancelled.ok, true)
  projection = await projectionOf(store)
  assert.equal(projection.entities.get('run__run-1').data.status, 'cancelled')
  assert.equal(store.appends, 5, 'team + created + started + updated + cancelled')
})

test('startRun is human-only and a bad update writes nothing', async () => {
  const { store, run } = setup()
  let projection = await seed(store, [teamCreated()])
  await run.createRun(projection, captain, {
    teamId: 'core',
    workflowId: 'wf',
    workflowRevision: 1,
    workflowHash: 'h',
    configRev: 1,
    completionCondition: 'done',
  })
  projection = await projectionOf(store)

  const byCaptain = await run.startRun(projection, captain, { runId: 'run-1' })
  assert.equal(/** @type {any} */ (byCaptain).error.code, 'HUMAN_ONLY')

  const badUpdate = await run.updateRun(projection, captain, {
    runId: 'run-1',
    completionCondition: '换条件但不带 revision',
  })
  assert.equal(/** @type {any} */ (badUpdate).error.code, 'INVALID_PAYLOAD')
  assert.equal(store.size, 2, 'only team + run.created; the bad update must not be written')
})

test('completeRun requires every mapped task to be done', async () => {
  const { store, run } = setup()
  let projection = await seed(store, taskDone())
  const created = await run.createRun(projection, captain, {
    teamId: 'core',
    workflowId: 'wf',
    workflowRevision: 1,
    workflowHash: 'h',
    configRev: 1,
    completionCondition: 't1 done',
  })
  assert.equal(created.ok, true, JSON.stringify(created))
  projection = await projectionOf(store)
  await run.startRun(projection, humanActor(), { runId: 'run-1' })
  projection = await projectionOf(store)
  await run.updateRun(projection, captain, { runId: 'run-1', taskMapDelta: { set: [{ templateKey: 'T1', taskIds: ['t1'] }] } })
  projection = await projectionOf(store)

  const completed = await run.completeRun(projection, captain, { runId: 'run-1' })
  assert.equal(completed.ok, true, JSON.stringify(completed))
  projection = await projectionOf(store)
  assert.equal(projection.entities.get('run__run-1').data.status, 'completed')
})

test('completeRun refuses while a mapped task is not done, and writes nothing', async () => {
  const { store, run } = setup()
  let projection = await seed(store, seedTaskAndEvidence())
  await run.createRun(projection, captain, {
    teamId: 'core',
    workflowId: 'wf',
    workflowRevision: 1,
    workflowHash: 'h',
    configRev: 1,
    completionCondition: 't1 done',
  })
  projection = await projectionOf(store)
  await run.startRun(projection, humanActor(), { runId: 'run-1' })
  projection = await projectionOf(store)
  await run.updateRun(projection, captain, { runId: 'run-1', taskMapDelta: { set: [{ templateKey: 'T1', taskIds: ['t1'] }] } })
  projection = await projectionOf(store)
  const before = store.size

  const completed = await run.completeRun(projection, captain, { runId: 'run-1' })
  assert.equal(completed.ok, false)
  assert.equal(completed.error.code, 'RUN_NOT_READY')
  assert.equal(store.size, before, 'the refused completion must not be written')
})

test('knowledge propose -> adopt -> revise -> supersede keeps one event per action', async () => {
  const { store, knowledge } = setup()
  let projection = await seed(store, seedTaskAndEvidence())

  const first = await knowledge.proposeKnowledge(projection, memberActor('m1'), {
    title: '结算边界',
    body: '结算模块以服务层为界',
    evidenceIds: ['e1'],
    sourceTaskIds: ['t1'],
  })
  assert.equal(first.ok, true)
  assert.equal(/** @type {any} */ (first).value.knowledgeId, 'knowledge-1')
  projection = await projectionOf(store)
  assert.equal(projection.entities.get('knowledge__knowledge-1').data.status, 'proposed')

  const adopt = await knowledge.adoptKnowledge(projection, captain, { knowledgeId: 'knowledge-1' })
  assert.equal(adopt.ok, true)
  projection = await projectionOf(store)
  assert.equal(projection.entities.get('knowledge__knowledge-1').data.status, 'adopted')

  const revise = await knowledge.reviseKnowledge(projection, captain, {
    knowledgeId: 'knowledge-1',
    body: '结算模块以服务层为界（修订）',
    summary: '补了边界',
  })
  assert.equal(revise.ok, true)
  projection = await projectionOf(store)
  assert.equal(projection.entities.get('knowledge__knowledge-1').data.body, '结算模块以服务层为界（修订）')

  const second = await knowledge.proposeKnowledge(projection, memberActor('m1'), {
    title: '新边界',
    body: '服务层边界 v2',
    evidenceIds: ['e1'],
    sourceTaskIds: ['t1'],
  })
  assert.equal(/** @type {any} */ (second).value.knowledgeId, 'knowledge-2')
  projection = await projectionOf(store)
  const adoptSecond = await knowledge.adoptKnowledge(projection, captain, { knowledgeId: 'knowledge-2' })
  assert.equal(adoptSecond.ok, true)
  projection = await projectionOf(store)

  const supersede = await knowledge.supersedeKnowledge(projection, captain, {
    knowledgeId: 'knowledge-1',
    byEntryId: 'knowledge-2',
    reason: 'v2 取代 v1',
  })
  assert.equal(supersede.ok, true)
  projection = await projectionOf(store)
  assert.equal(projection.entities.get('knowledge__knowledge-1').data.status, 'superseded')
  assert.equal(projection.entities.get('knowledge__knowledge-1').data.supersededBy, 'knowledge-2')
})

test('knowledge adoption without evidence is refused before writing', async () => {
  const { store, knowledge } = setup()
  let projection = await seed(store, [teamCreated()])
  const proposed = await knowledge.proposeKnowledge(projection, memberActor('m1'), {
    title: '无证据',
    body: '不该被采纳',
    evidenceIds: [],
    sourceTaskIds: [],
  })
  assert.equal(proposed.ok, true)
  projection = await projectionOf(store)
  const before = store.size

  const adopted = await knowledge.adoptKnowledge(projection, captain, { knowledgeId: 'knowledge-1' })
  assert.equal(/** @type {any} */ (adopted).error.code, 'KNOWLEDGE_NOT_READY')
  assert.equal(store.size, before, 'the rejected adoption must not be written')
})

test('superseding needs an adopted successor and writes nothing otherwise', async () => {
  const { store, knowledge } = setup()
  let projection = await seed(store, seedTaskAndEvidence())
  await knowledge.proposeKnowledge(projection, memberActor('m1'), {
    title: 'k1',
    body: '第一条',
    evidenceIds: ['e1'],
    sourceTaskIds: ['t1'],
  })
  projection = await projectionOf(store)
  await knowledge.proposeKnowledge(projection, memberActor('m1'), {
    title: 'k2',
    body: '第二条',
    evidenceIds: ['e1'],
    sourceTaskIds: ['t1'],
  })
  projection = await projectionOf(store)
  await knowledge.adoptKnowledge(projection, captain, { knowledgeId: 'knowledge-1' })
  projection = await projectionOf(store)
  const before = store.size

  const superseded = await knowledge.supersedeKnowledge(projection, captain, {
    knowledgeId: 'knowledge-1',
    byEntryId: 'knowledge-2',
    reason: '还没采纳',
  })
  assert.equal(/** @type {any} */ (superseded).error.code, 'KNOWLEDGE_NOT_READY')
  assert.equal(store.size, before)
})

test('a proposal with an unknown evidence id is refused before writing', async () => {
  const { store, knowledge } = setup()
  const projection = await seed(store, [teamCreated()])
  const before = store.size
  const proposed = await knowledge.proposeKnowledge(projection, memberActor('m1'), {
    title: '坏引用',
    body: '证据不存在',
    evidenceIds: ['missing'],
    sourceTaskIds: [],
  })
  assert.equal(/** @type {any} */ (proposed).error.code, 'NOT_FOUND')
  assert.equal(store.size, before)
})
import test from 'node:test'
import assert from 'node:assert/strict'

import { createRunCommands } from '../../src/app/run-commands.js'
import { foldEvents } from '../../src/domain/projection/index.js'
import { FrozenClock, MemoryEventStore, SeqIds } from '../fakes/ports.js'
import { captainActor, humanActor, makeEvent, memberAppointed, teamCreated } from '../fakes/events.js'

const captain = captainActor('core')

function setup() {
  const store = new MemoryEventStore()
  const ids = new SeqIds()
  const clock = new FrozenClock(30_000)
  return { store, ids, clock, runs: createRunCommands({ store, ids, clock }) }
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

/** 一条任务从创建走到 done；`decision` 是审查结论（可省略）。 */
function doneTask(id, at, decision) {
  const attemptId = `${id}#1`
  return [
    makeEvent({
      type: 'task.created',
      kind: 'task',
      id,
      revision: 1,
      at,
      payload: { title: id, acceptance: ['能跑'], priority: 1 },
    }),
    makeEvent({
      type: 'task.assigned',
      kind: 'task',
      id,
      revision: 2,
      at: at + 1,
      payload: { memberId: 'm1', attemptId, sessionRef: { host: 'dsh', id: 's-m1' }, fromSeq: 0 },
    }),
    makeEvent({ type: 'task.submitted', kind: 'task', id, revision: 3, at: at + 2, payload: { attemptId, toSeq: 5 } }),
    makeEvent({
      type: 'evidence.recorded',
      kind: 'evidence',
      id: `ev-${id}`,
      revision: 1,
      at: at + 3,
      actor: { kind: 'member', teamId: 'core', memberId: 'm1', session: { host: 'dsh', id: 's-m1' } },
      payload: { taskId: id, attemptId, kind: 'note', summary: '做完了' },
    }),
    makeEvent({
      type: 'task.verdict',
      kind: 'task',
      id,
      revision: 4,
      at: at + 4,
      payload: { attemptId, outcome: 'pass', note: '看过了', ...(decision ? { decision } : {}) },
    }),
    makeEvent({ type: 'task.completed', kind: 'task', id, revision: 5, at: at + 5, payload: { attemptId } }),
  ]
}

/** 造一个 running 的 Run，taskMap = 给定任务（每项可带审查结论）。 */
async function runningRun(target, specs) {
  const projection = await seed(target.store, [
    teamCreated('core', 100),
    memberAppointed({ id: 'm1', at: 101 }),
    ...specs.flatMap((spec, index) => doneTask(spec.id, 200 + index * 20, spec.decision)),
  ])
  const created = await target.runs.createRun(projection, captain, {
    runId: 'run-1',
    teamId: 'core',
    workflowId: 'basic-delivery',
    workflowRevision: 1,
    workflowHash: 'sha256:abc',
    configRev: 1,
    completionCondition: '全部任务完成且审查通过',
  })
  assert.equal(created.ok, true, JSON.stringify(created))
  let current = created.value.projection
  const mapped = await target.runs.updateRun(current, captain, {
    runId: 'run-1',
    taskMapDelta: { set: [{ templateKey: 'T1', taskIds: specs.map((spec) => spec.id) }] },
  })
  assert.equal(mapped.ok, true, JSON.stringify(mapped))
  current = mapped.value.projection
  const started = await target.runs.startRun(current, humanActor(), { runId: 'run-1' })
  assert.equal(started.ok, true, JSON.stringify(started))
  return started.value.projection
}

test('ACCEPTANCE: a run whose review reported fail cannot complete, and the refusal names the task', async () => {
  const target = setup()
  const projection = await runningRun(target, [{ id: 't1' }, { id: 't3', decision: 'fail' }])
  const completed = await target.runs.completeRun(projection, captain, { runId: 'run-1' })
  assert.equal(completed.ok, false, JSON.stringify(completed))
  assert.equal(completed.error.code, 'REVIEW_FAILED')
  assert.match(completed.error.message, /t3/)
  assert.match(completed.error.message, /看过了/)

  const after = await projectionOf(target.store)
  assert.equal(after.entities.get('run__run-1').data.status, 'running', 'the run stays open')
})

test('the same run completes when every decision is pass', async () => {
  const target = setup()
  const projection = await runningRun(target, [
    { id: 't1', decision: 'pass' },
    { id: 't3', decision: 'pass' },
  ])
  const completed = await target.runs.completeRun(projection, captain, { runId: 'run-1' })
  assert.equal(completed.ok, true, JSON.stringify(completed))
})

test('verdicts recorded before this change (no decision) still let a run complete', async () => {
  const target = setup()
  const projection = await runningRun(target, [{ id: 't1' }, { id: 't3' }])
  const completed = await target.runs.completeRun(projection, captain, { runId: 'run-1' })
  assert.equal(completed.ok, true, JSON.stringify(completed))
})
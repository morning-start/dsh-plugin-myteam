import test from 'node:test'
import assert from 'node:assert/strict'

import { entityOf, ENTITY_STATE, foldEvents } from '../../src/domain/projection/index.js'
import { canApplyRun } from '../../src/domain/run.js'

const captain = { kind: 'captain', teamId: 'core', session: { host: 'dsh', id: 's-cap' }, generation: 1 }

let clock = 2000
/**
 * 只造 run / knowledge 的事件，避免依赖别的 reducer。
 * @param {string} type
 * @param {'run' | 'knowledge'} kind
 * @param {string} id
 * @param {number} revision
 * @param {unknown} payload
 */
function ev(type, kind, id, revision, payload) {
  clock += 1
  return {
    key: `${kind}__${id}__${revision}`,
    type,
    actor: captain,
    at: clock,
    entity: { kind, id },
    revision,
    payload,
    schemaVersion: 1,
  }
}

const runCreated = () =>
  ev('run.created', 'run', 'run-a1', 1, {
    teamId: 'core',
    workflowId: 'wf-settle',
    workflowRevision: 2,
    workflowHash: 'sha256:5d81',
    configRev: 3,
    completionCondition: '12 个任务的 AC 全部有证据',
  })

test('run edges are defined in one place and terminal states have no exit', () => {
  assert.equal(canApplyRun('planned', 'start'), true)
  assert.equal(canApplyRun('planned', 'complete'), false)
  assert.equal(canApplyRun('running', 'complete'), true)
  assert.equal(canApplyRun('running', 'cancel'), true)
  assert.equal(canApplyRun('completed', 'cancel'), false)
  assert.equal(canApplyRun('cancelled', 'start'), false)
})

test('a run goes planned -> running -> updated -> completed, keeping the workflow snapshot', () => {
  const events = [
    runCreated(),
    ev('run.started', 'run', 'run-a1', 2, {}),
    ev('run.updated', 'run', 'run-a1', 3, {
      completionCondition: '12 个任务的 AC 全部有证据，且门禁链存档完成',
      completionRevision: 2,
      taskMapDelta: { set: [{ templateKey: 'T1', taskIds: ['t1', 't2'] }] },
    }),
    ev('run.completed', 'run', 'run-a1', 4, { completionRevision: 2 }),
  ]

  const folded = /** @type {any} */ (foldEvents(events))
  assert.equal(folded.ok, true)
  const run = entityOf(folded.value, 'run', 'run-a1')
  assert.equal(run?.state, ENTITY_STATE.OK)
  assert.equal(run?.data.status, 'completed')
  assert.equal(run?.data.workflowRevision, 2)
  assert.equal(run?.data.workflowHash, 'sha256:5d81')
  assert.equal(run?.data.completionRevision, 2)
  assert.deepEqual(run?.data.taskMap, [{ templateKey: 'T1', taskIds: ['t1', 't2'] }])
  assert.ok(run?.data.startedAt)
  assert.ok(run?.data.completedAt)
})

test('a condition change without a completionRevision increment is refused by the fold', () => {
  const events = [
    runCreated(),
    ev('run.started', 'run', 'run-a1', 2, {}),
    ev('run.updated', 'run', 'run-a1', 3, { completionCondition: '换一个条件' }),
  ]

  const folded = /** @type {any} */ (foldEvents(events))
  const run = entityOf(folded.value, 'run', 'run-a1')
  assert.equal(run?.state, ENTITY_STATE.UNAVAILABLE)
  assert.equal(run?.reason?.code, 'INVALID_PAYLOAD')
  assert.match(run?.reason?.message ?? '', /completionRevision/)
})

test('a run cannot complete with a stale completionRevision', () => {
  const events = [
    runCreated(),
    ev('run.started', 'run', 'run-a1', 2, {}),
    ev('run.updated', 'run', 'run-a1', 3, {
      completionCondition: '换一个条件',
      completionRevision: 2,
    }),
    ev('run.completed', 'run', 'run-a1', 4, { completionRevision: 1 }),
  ]

  const folded = /** @type {any} */ (foldEvents(events))
  const run = entityOf(folded.value, 'run', 'run-a1')
  assert.equal(run?.state, ENTITY_STATE.UNAVAILABLE)
  assert.equal(run?.reason?.code, 'INVALID_PAYLOAD')
  assert.match(run?.reason?.message ?? '', /current completionRevision/)
})

const proposed = (id, revision, evidenceIds = ['e1']) =>
  ev('knowledge.proposed', 'knowledge', id, revision, {
    title: `知识 ${id}`,
    body: `正文 ${id}`,
    evidenceIds,
    sourceTaskIds: ['t1'],
  })

test('knowledge goes proposed -> adopted -> revised -> superseded, and keeps the successor link', () => {
  const events = [
    proposed('k1', 1),
    proposed('k2', 1),
    ev('knowledge.adopted', 'knowledge', 'k2', 2, {}),
    ev('knowledge.adopted', 'knowledge', 'k1', 2, {}),
    ev('knowledge.revised', 'knowledge', 'k1', 3, { body: '修订后的正文', summary: '补了边界' }),
    ev('knowledge.superseded', 'knowledge', 'k1', 4, { byEntryId: 'k2', reason: '被 k2 取代' }),
  ]

  const folded = /** @type {any} */ (foldEvents(events))
  assert.equal(folded.ok, true)
  const old = entityOf(folded.value, 'knowledge', 'k1')
  const next = entityOf(folded.value, 'knowledge', 'k2')
  assert.equal(old?.state, ENTITY_STATE.OK)
  assert.equal(next?.state, ENTITY_STATE.OK)
  assert.equal(old?.data.status, 'superseded')
  assert.equal(old?.data.supersededBy, 'k2')
  assert.equal(old?.data.revision, 4)
  assert.equal(old?.data.body, '修订后的正文')
  assert.equal(old?.data.evidenceIds[0], 'e1')
  assert.equal(next?.data.status, 'adopted')
})

test('adopting without evidence is KNOWLEDGE_NOT_READY, not a silent adoption', () => {
  const events = [
    proposed('k1', 1, []),
    ev('knowledge.adopted', 'knowledge', 'k1', 2, {}),
  ]

  const folded = /** @type {any} */ (foldEvents(events))
  const entry = entityOf(folded.value, 'knowledge', 'k1')
  assert.equal(entry?.state, ENTITY_STATE.UNAVAILABLE)
  assert.equal(entry?.reason?.code, 'KNOWLEDGE_NOT_READY')
  assert.match(entry?.reason?.message ?? '', /evidence/)
})

test('rejecting a proposal is a terminal state; revising it is refused', () => {
  const events = [
    proposed('k1', 1),
    ev('knowledge.rejected', 'knowledge', 'k1', 2, { reason: '不成立' }),
    ev('knowledge.revised', 'knowledge', 'k1', 3, { body: '想改' }),
  ]

  const folded = /** @type {any} */ (foldEvents(events))
  const entry = entityOf(folded.value, 'knowledge', 'k1')
  // 最后一个事件在 reducer 里被拒；实体在 rejected 状态上被 poison，
  // 不是"悄悄保留 rejected 继续写"。
  assert.equal(entry?.state, ENTITY_STATE.UNAVAILABLE)
  assert.equal(entry?.reason?.code, 'INVALID_PAYLOAD')
  assert.match(entry?.reason?.message ?? '', /adopted/)
})
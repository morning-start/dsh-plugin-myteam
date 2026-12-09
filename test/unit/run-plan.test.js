import test from 'node:test'
import assert from 'node:assert/strict'

import { planRun } from '../../src/domain/orchestration.js'
import { foldEvents } from '../../src/domain/projection/index.js'
import { makeEvent, memberAppointed, teamCreated } from '../fakes/events.js'

const T0 = 5000
const HASH = `sha256:${'b'.repeat(64)}`

/** @param {any[]} events */
function projectOf(events) {
  const folded = foldEvents(events)
  assert.equal(folded.ok, true, `fold failed: ${JSON.stringify(folded)}`)
  return /** @type {any} */ (folded).value
}

const runCreated = (id, teamId = 'core') =>
  makeEvent({
    type: 'run.created',
    kind: 'run',
    id,
    revision: 1,
    at: T0,
    payload: {
      teamId,
      workflowId: 'settlement-review',
      workflowRevision: 1,
      workflowHash: HASH,
      configRev: 1,
      completionCondition: '全部验收有证据',
    },
  })

/** @param {string} id @param {{ runId?: string, deps?: string[], roleId?: string, zone?: string | null, at?: number }} [spec] */
const taskCreated = (id, spec = {}) =>
  makeEvent({
    type: 'task.created',
    kind: 'task',
    id,
    revision: 1,
    at: spec.at ?? T0 + 10,
    payload: {
      title: `任务 ${id}`,
      acceptance: ['做了'],
      priority: 1,
      zone: spec.zone ?? null,
      deps: spec.deps ?? [],
      templateKey: 'T2',
      templateRoleId: spec.roleId ?? 'engineer',
      ...(spec.runId === undefined ? {} : { runId: spec.runId }),
    },
  })

test('tasks are laid out by dependency depth: no deps first, downstream one layer further', () => {
  const projection = projectOf([
    teamCreated('core', T0),
    memberAppointed({ id: 'm-eng', roleId: 'engineer', writeSet: { patterns: ['app/**'] }, at: T0 + 5 }),
    runCreated('run-1'),
    taskCreated('t-a', { runId: 'run-1', zone: 'app' }),
    taskCreated('t-b', { runId: 'run-1', zone: 'app' }),
    taskCreated('t-c', { runId: 'run-1', deps: ['t-a', 't-b'], roleId: 'reviewer', zone: null }),
  ])
  const plan = planRun(projection, 'run-1')
  assert.equal(plan.ok, true, JSON.stringify(plan))
  const value = /** @type {any} */ (plan).value
  assert.deepEqual(
    value.layers.map((/** @type {any} */ layer) => layer.tasks.map((/** @type {any} */ task) => task.id)),
    [['t-a', 't-b'], ['t-c']],
  )
  // 同层就是可并行的证据：两个任务都没有本 Run 内的上游
  assert.equal(value.tasks.find((/** @type {any} */ task) => task.id === 't-c').layer, 1)
})

test('the plan carries the same suggestion as rankCandidates, and says why when nobody fits', () => {
  const projection = projectOf([
    teamCreated('core', T0),
    memberAppointed({ id: 'm-product', roleId: 'product', writeSet: { patterns: ['docs/**'] }, at: T0 + 5 }),
    memberAppointed({ id: 'm-eng', roleId: 'engineer', writeSet: { patterns: ['app/**'] }, at: T0 + 6 }),
    memberAppointed({ id: 'm-read', roleId: 'engineer', writeSet: { patterns: [] }, at: T0 + 7 }),
    runCreated('run-1'),
    taskCreated('t-app', { runId: 'run-1', zone: 'app' }),
    // zone 是 docs：工程师写集不含，product 角色不符 —— 就绪但没有合适的人
    taskCreated('t-docs', { runId: 'run-1', zone: 'docs', roleId: 'engineer' }),
  ])
  const value = /** @type {any} */ (planRun(projection, 'run-1')).value
  const app = value.tasks.find((/** @type {any} */ task) => task.id === 't-app')
  assert.equal(app.suggestion.memberId, 'm-eng')
  assert.match(app.suggestion.reason, /角色匹配/)

  const docs = value.tasks.find((/** @type {any} */ task) => task.id === 't-docs')
  assert.equal(docs.ready, true)
  assert.equal(docs.suggestion, null)
  assert.match(docs.noSuggestion, /角色不符|写集不含/)
  assert.equal(value.totals.ready, 2, '两个任务都就绪；"没有合适的人"不是"没就绪"')
})

test('a blocked task reports what it waits for and gets no suggestion', () => {
  const projection = projectOf([
    teamCreated('core', T0),
    memberAppointed({ id: 'm-eng', roleId: 'engineer', writeSet: { patterns: ['app/**'] }, at: T0 + 5 }),
    runCreated('run-1'),
    taskCreated('t-first', { runId: 'run-1', zone: 'app' }),
    taskCreated('t-second', { runId: 'run-1', zone: 'app', deps: ['t-first'] }),
  ])
  const value = /** @type {any} */ (planRun(projection, 'run-1')).value
  const second = value.tasks.find((/** @type {any} */ task) => task.id === 't-second')
  assert.equal(second.ready, false)
  assert.deepEqual(second.waitingFor, ['t-first'])
  assert.equal(second.suggestion, null)
  assert.equal(value.totals.blocked, 1)
})

test('a run whose team cannot be read keeps the layout and drops only the suggestions', () => {
  // 团队记录坏了 / 被删了：编排仍然是任务侧的事实，不能因此画成空的
  const projection = projectOf([teamCreated('core', T0), runCreated('run-1', 'ghost'), taskCreated('t-a', { runId: 'run-1' })])
  const value = /** @type {any} */ (planRun(projection, 'run-1')).value
  assert.equal(value.tasks.length, 1)
  assert.equal(value.layers.length, 1)
  assert.match(value.suggestionError, /NOT_FOUND/)
})

test('a legacy task without runId still shows up when the taskMap names it', () => {
  const projection = projectOf([
    teamCreated('core', T0),
    runCreated('run-1'),
    taskCreated('t-legacy', {}),
    makeEvent({
      type: 'run.updated',
      kind: 'run',
      id: 'run-1',
      revision: 2,
      at: T0 + 30,
      payload: { taskMapDelta: { set: [{ templateKey: 'T2', taskIds: ['t-legacy'] }] } },
    }),
  ])
  const value = /** @type {any} */ (planRun(projection, 'run-1')).value
  assert.deepEqual(value.tasks.map((/** @type {any} */ task) => task.id), ['t-legacy'])
  assert.equal(value.totals.total, 1)
})

test('an unknown run is NOT_FOUND rather than an empty plan', () => {
  const plan = planRun(projectOf([teamCreated('core', T0)]), 'run-nope')
  assert.equal(plan.ok, false)
  assert.equal(/** @type {any} */ (plan).error.code, 'NOT_FOUND')
})
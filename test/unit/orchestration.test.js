import test from 'node:test'
import assert from 'node:assert/strict'

import { expandWorkflow, rankCandidates, runMatchesWorkflow } from '../../src/domain/orchestration.js'
import { validateWorkflow, workflowHashOf } from '../../src/domain/workflow.js'
import { applyEvent, foldEvents } from '../../src/domain/projection/index.js'
import { makeEvent, memberAppointed, teamCreated } from '../fakes/events.js'

const HASH = `sha256:${'a'.repeat(64)}`
const meta = { version: 1, contentHash: HASH, history: [], createdAt: 1, updatedAt: 1 }

function workflow(overrides = {}) {
  return {
    id: 'settlement-review',
    name: '结算单点审查',
    origin: 'user',
    goal: '先写契约，再实现，最后独立审查。',
    completionCondition: '全部模板实例化后的验收都有证据',
    gates: ['command', 'review'],
    taskTemplates: [
      { key: 'T1', title: '定契约', roleId: 'implementer', count: 1, deps: [], gates: ['command'], acceptance: ['契约文档存在'] },
      { key: 'T2', title: '实现', roleId: 'implementer', count: 2, deps: ['T1'], gates: ['command'], acceptance: ['能跑', '有测试'] },
      { key: 'T3', title: '审查', roleId: 'reviewer', count: 1, deps: ['T2'], gates: ['review'], acceptance: ['审查通过'] },
    ],
    meta: { ...meta },
    ...overrides,
  }
}

/** @param {any[]} events */
function projectOf(events) {
  const folded = foldEvents(events)
  assert.equal(folded.ok, true, `fold failed: ${JSON.stringify(folded)}`)
  return /** @type {any} */ (folded).value
}

// ---------------------------------------------------------------- expandWorkflow

test('a single-instance template keeps its key; a multi-instance one expands to #1..#n', () => {
  const expanded = expandWorkflow(workflow())
  assert.equal(expanded.ok, true, JSON.stringify(expanded))
  const instances = /** @type {any} */ (expanded).value.instances
  assert.deepEqual(
    instances.map((item) => item.instanceKey),
    ['T1', 'T2#1', 'T2#2', 'T3'],
  )
  assert.deepEqual(
    /** @type {any} */ (expanded).value.taskMap,
    [
      { templateKey: 'T1', taskIds: ['T1'] },
      { templateKey: 'T2', taskIds: ['T2#1', 'T2#2'] },
      { templateKey: 'T3', taskIds: ['T3'] },
    ],
  )
})

test('a T2 that depends on T1 depends on M1-S1: every upstream instance, not a one-to-one slot', () => {
  const single = {
    ...workflow(),
    taskTemplates: [
      { key: 'T1', title: '拆需求', roleId: 'product', count: 2, deps: [], gates: [], acceptance: ['需求可验收'] },
      { key: 'T2', title: '实现', roleId: 'engineer', count: 1, deps: ['T1'], gates: [], acceptance: ['能跑'] },
    ],
  }
  const expanded = /** @type {any} */ (expandWorkflow(single)).value
  const t2 = expanded.instances.find((/** @type {any} */ item) => item.templateKey === 'T2')
  assert.deepEqual(t2.deps, ['T1#1', 'T1#2'])
  // 链式：T3 依赖 T2 的两个实例（不是 T2 的原模板键）
  const chained = /** @type {any} */ (expandWorkflow(workflow())).value
  const t3 = chained.instances.find((/** @type {any} */ item) => item.templateKey === 'T3')
  assert.deepEqual(t3.deps, ['T2#1', 'T2#2'])
})

test('slots override title and zone per instance; unknown keys and wrong counts are refused', () => {
  const ok = expandWorkflow(workflow(), { slots: { T2: [{ title: '后端实现', zone: 'app' }, { title: '前端实现' }] } })
  assert.equal(ok.ok, true, JSON.stringify(ok))
  const t2 = /** @type {any} */ (ok).value.instances.filter((/** @type {any} */ item) => item.templateKey === 'T2')
  assert.equal(t2[0].title, '后端实现（1/2）')
  assert.equal(t2[0].zone, 'app')
  assert.equal(t2[1].title, '前端实现（2/2）')
  assert.equal(t2[1].zone, null)

  const unknownTemplate = expandWorkflow(workflow(), { slots: { T9: {} } })
  assert.equal(unknownTemplate.ok, false)
  assert.equal(/** @type {any} */ (unknownTemplate).error.code, 'INVALID_PAYLOAD')

  const wrongCount = expandWorkflow(workflow(), { slots: { T2: [{}] } })
  assert.equal(wrongCount.ok, false)
  assert.match(/** @type {any} */ (wrongCount).error.message, /asks for 2/)

  const unknownKey = expandWorkflow(workflow(), { slots: { T1: { priority: 0 } } })
  assert.equal(unknownKey.ok, false)
  assert.match(/** @type {any} */ (unknownKey).error.message, /unknown key "priority"/)
})

test('a definition whose templates cycle never reaches expansion: validateWorkflow refuses it first', () => {
  const cyclic = workflow({
    taskTemplates: [
      { key: 'T1', title: '甲', roleId: 'implementer', count: 1, deps: ['T2'], gates: [], acceptance: ['x'] },
      { key: 'T2', title: '乙', roleId: 'implementer', count: 1, deps: ['T1'], gates: [], acceptance: ['y'] },
    ],
  })
  const validated = validateWorkflow(cyclic)
  assert.equal(validated.ok, false)
  assert.equal(/** @type {any} */ (validated).error.code, 'DEPENDENCY_CYCLE')
})

// ---------------------------------------------------------------- runMatchesWorkflow

test('a run matches only the exact definition snapshot; a changed workflow is WORKFLOW_DRIFT', () => {
  const definition = workflow()
  const run = {
    id: 'run-1',
    workflowId: 'settlement-review',
    workflowRevision: 1,
    workflowHash: workflowHashOf(definition),
  }
  assert.equal(runMatchesWorkflow(run, definition).ok, true)

  const edited = workflow({ meta: { ...meta, version: 2 } })
  const drifted = runMatchesWorkflow(run, edited)
  assert.equal(drifted.ok, false)
  assert.equal(/** @type {any} */ (drifted).error.code, 'WORKFLOW_DRIFT')

  const otherWorkflow = runMatchesWorkflow({ ...run, workflowId: 'something-else' }, definition)
  assert.equal(otherWorkflow.ok, false)
  assert.equal(/** @type {any} */ (otherWorkflow).error.code, 'WORKFLOW_DRIFT')
})

// ---------------------------------------------------------------- rankCandidates

const T0 = 1000
/** @param {string} id @param {string} runId @param {{ roleId?: string, zone?: string | null, deps?: string[] }} [spec] */
const taskCreated = (id, runId, spec = {}) =>
  makeEvent({
    type: 'task.created',
    kind: 'task',
    id,
    revision: 1,
    at: T0 + 30,
    payload: {
      title: `任务 ${id}`,
      acceptance: ['做了'],
      priority: 1,
      zone: spec.zone ?? null,
      deps: spec.deps ?? [],
      templateKey: 'T2',
      templateRoleId: spec.roleId ?? 'engineer',
      runId,
    },
  })

const doneTask = (id, at) =>
  makeEvent({
    type: 'task.created',
    kind: 'task',
    id,
    revision: 1,
    at,
    payload: { title: `上游 ${id}`, acceptance: ['做了'], priority: 1, zone: null, deps: [] },
  })

test('the suggested member is the one whose role matches, whose write set covers the zone, and who is free', () => {
  const events = [
    teamCreated('core', T0),
    memberAppointed({ id: 'm-product', roleId: 'product', writeSet: { patterns: ['docs/**'] }, at: T0 + 5 }),
    memberAppointed({ id: 'm-eng', roleId: 'engineer', writeSet: { patterns: ['app/**'] }, at: T0 + 6 }),
    taskCreated('t-1', 'run-1', { roleId: 'engineer', zone: 'app' }),
  ]
  const ranked = rankCandidates(projectOf(events), { teamId: 'core', runId: 'run-1' })
  assert.equal(ranked.ok, true, JSON.stringify(ranked))
  const row = /** @type {any} */ (ranked).value.tasks[0]
  assert.equal(row.ready, true)
  assert.equal(row.suggested, 'm-eng')
  // 不匹配的人仍然列出，只是排在后面并写明原因——建议是排序，不是拒绝
  const product = row.candidates.find((/** @type {any} */ item) => item.memberId === 'm-product')
  assert.equal(product.role, false)
  assert.match(product.reason, /角色不符/)
  assert.equal(row.candidates[0].memberId, 'm-eng')
})

test('a paused member and a member at the concurrency limit are busy and never suggested', () => {
  const events = [
    teamCreated('core', T0),
    memberAppointed({ id: 'm-a', roleId: 'engineer', writeSet: { patterns: ['app/**'] }, at: T0 + 5 }),
    memberAppointed({ id: 'm-b', roleId: 'engineer', writeSet: { patterns: ['app/**'] }, at: T0 + 6 }),
    makeEvent({ type: 'member.paused', kind: 'member', id: 'm-a', revision: 2, at: T0 + 7, payload: {} }),
    // m-b 手上已经有一个在跑的任务
    makeEvent({
      type: 'task.created',
      kind: 'task',
      id: 't-busy',
      revision: 1,
      at: T0 + 20,
      payload: { title: '忙', acceptance: ['做了'], priority: 1, zone: null, deps: [] },
    }),
    makeEvent({
      type: 'task.assigned',
      kind: 'task',
      id: 't-busy',
      revision: 2,
      at: T0 + 21,
      payload: { memberId: 'm-b', attemptId: 't-busy#1', sessionRef: { host: 'dsh', id: 's-m-b' }, fromSeq: 0 },
    }),
    taskCreated('t-2', 'run-1', { roleId: 'engineer', zone: 'app' }),
  ]
  const ranked = rankCandidates(projectOf(events), { teamId: 'core', runId: 'run-1', concurrency: 1 })
  assert.equal(ranked.ok, true, JSON.stringify(ranked))
  const row = /** @type {any} */ (ranked).value.tasks[0]
  assert.equal(row.suggested, null, JSON.stringify(row.candidates))
  assert.equal(
    row.candidates.every((/** @type {any} */ item) => item.busy === true),
    true,
  )
})

test('a task whose dependencies are not done is not ready, and says what it waits for', () => {
  const events = [
    teamCreated('core', T0),
    memberAppointed({ id: 'm-eng', roleId: 'engineer', writeSet: { patterns: ['app/**'] }, at: T0 + 5 }),
    doneTask('t-done', T0 + 10),
    makeEvent({
      type: 'task.created',
      kind: 'task',
      id: 't-upstream',
      revision: 1,
      at: T0 + 11,
      payload: { title: '上游', acceptance: ['做了'], priority: 1, zone: null, deps: [] },
    }),
    taskCreated('t-2', 'run-1', { roleId: 'engineer', zone: 'app', deps: ['t-upstream'] }),
  ]
  const ranked = /** @type {any} */ (rankCandidates(projectOf(events), { teamId: 'core', runId: 'run-1' })).value
  const row = ranked.tasks.find((/** @type {any} */ item) => item.taskId === 't-2')
  assert.equal(row.ready, false)
  assert.match(row.blocked, /t-upstream/)
  assert.equal(row.suggested, null)
})

test('a member who failed this role before ranks below one who has not, with the count in the reason', () => {
  const events = [
    teamCreated('core', T0),
    memberAppointed({ id: 'm-old', roleId: 'engineer', writeSet: { patterns: ['app/**'] }, at: T0 + 5 }),
    memberAppointed({ id: 'm-new', roleId: 'engineer', writeSet: { patterns: ['app/**'] }, at: T0 + 6 }),
    doneTask('t-fail', T0 + 20),
    makeEvent({
      type: 'task.created',
      kind: 'task',
      id: 't-old',
      revision: 1,
      at: T0 + 20,
      payload: { title: '以前的工作', acceptance: ['做了'], priority: 1, zone: null, deps: [], templateRoleId: 'engineer' },
    }),
    makeEvent({
      type: 'task.assigned',
      kind: 'task',
      id: 't-old',
      revision: 2,
      at: T0 + 21,
      payload: { memberId: 'm-old', attemptId: 't-old#1', sessionRef: { host: 'dsh', id: 's-m-old' }, fromSeq: 0 },
    }),
    // 裁决要从 running 到 gate：先提交，再判 fail
    makeEvent({
      type: 'task.submitted',
      kind: 'task',
      id: 't-old',
      revision: 3,
      at: T0 + 22,
      payload: { attemptId: 't-old#1', toSeq: 5 },
    }),
    makeEvent({
      type: 'task.verdict',
      kind: 'task',
      id: 't-old',
      revision: 4,
      at: T0 + 23,
      payload: { attemptId: 't-old#1', outcome: 'fail', note: '没交证据' },
    }),
    taskCreated('t-2', 'run-1', { roleId: 'engineer', zone: 'app' }),
  ]
  const ranked = /** @type {any} */ (rankCandidates(projectOf(events), { teamId: 'core', runId: 'run-1' })).value
  const row = ranked.tasks[0]
  assert.equal(row.candidates[0].memberId, 'm-new')
  const old = row.candidates.find((/** @type {any} */ item) => item.memberId === 'm-old')
  assert.equal(old.failures, 1)
  assert.match(old.reason, /失败过 1 次/)
})

test('the byRun index is derived: a rebuild from events and an incremental fold agree', () => {
  const events = [teamCreated('core', T0), doneTask('t-a', T0 + 1), taskCreated('t-b', 'run-1'), taskCreated('t-c', 'run-2')]
  const rebuilt = projectOf(events)
  assert.deepEqual(rebuilt.meta.byRun.get('run-1'), ['t-b'])
  assert.deepEqual(rebuilt.meta.byRun.get('run-2'), ['t-c'])

  let incremental = projectOf([])
  for (const event of events) {
    const next = applyEvent(incremental, event)
    assert.equal(next.ok, true, JSON.stringify(next))
    incremental = /** @type {any} */ (next).value
  }
  assert.deepEqual([...incremental.meta.byRun.entries()], [...rebuilt.meta.byRun.entries()])
})

test('an unknown team is NOT_FOUND rather than an empty suggestion list', () => {
  const ranked = rankCandidates(projectOf([teamCreated('core', T0)]), { teamId: 'nope' })
  assert.equal(ranked.ok, false)
  assert.equal(/** @type {any} */ (ranked).error.code, 'NOT_FOUND')
})

test('without a runId every planned task is listed, including ones that belong to a run', () => {
  // 刚 apply 完就 plan {} 的队长不该拿到空列表（真机踩过）
  const events = [
    teamCreated('core', T0),
    memberAppointed({ id: 'm-eng', roleId: 'engineer', writeSet: { patterns: ['app/**'] }, at: T0 + 5 }),
    taskCreated('t-run', 'run-1', { roleId: 'engineer', zone: 'app' }),
    makeEvent({
      type: 'task.created',
      kind: 'task',
      id: 't-manual',
      revision: 1,
      at: T0 + 40,
      payload: { title: '手建', acceptance: ['做了'], priority: 1, zone: null, deps: [] },
    }),
  ]
  const ranked = /** @type {any} */ (rankCandidates(projectOf(events), { teamId: 'core' })).value
  assert.deepEqual(ranked.tasks.map((task) => task.taskId).sort(), ['t-manual', 't-run'])
})
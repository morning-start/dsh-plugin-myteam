import test from 'node:test'
import assert from 'node:assert/strict'

import { buildPanelSnapshot, handlePanelRequest } from '../../src/app/panel.js'
import { foldEvents } from '../../src/domain/projection/index.js'
import { makeEvent, memberAppointed, teamCreated } from '../fakes/events.js'

/** @param {any[]} events */
function projectOf(events) {
  const folded = foldEvents(events)
  assert.equal(folded.ok, true, `fold failed: ${JSON.stringify(folded)}`)
  return /** @type {any} */ (folded).value
}

const taskCreated = (id, deps = [], at = 120) =>
  makeEvent({
    type: 'task.created',
    kind: 'task',
    id,
    revision: 1,
    at,
    payload: { title: `任务 ${id}`, acceptance: ['能跑'], priority: 1, deps },
  })

const populated = () =>
  projectOf([
    teamCreated('core', 100),
    memberAppointed({ id: 'm1', at: 110, sessionRef: { host: 'dsh', id: 's-m1', generation: 1 } }),
    memberAppointed({ id: 'm2', at: 115, writeSet: { patterns: [] } }),
    taskCreated('t1', [], 120),
    taskCreated('t2', ['t1'], 130),
    makeEvent({
      type: 'command.reported',
      kind: 'command',
      id: 'c1',
      revision: 1,
      at: 140,
      actor: { kind: 'member', teamId: 'core', memberId: 'm1', session: { host: 'dsh', id: 's-m1' } },
      payload: { taskId: 't1', attemptId: 't1#1', kind: 'progress', payload: { note: '在做了' }, expiresAt: 9_999_999 },
    }),
  ])

test('the snapshot carries the whole picture in one call, so nothing is read at two different times', () => {
  const snapshot = buildPanelSnapshot(populated())

  assert.equal(snapshot.teams.length, 1)
  assert.equal(snapshot.totals.teams, 1)
  assert.equal(snapshot.totals.teamsActive, 1)
  assert.deepEqual(snapshot.teams[0].captain, { sessionId: 's-cap', generation: 1, status: 'active' })
  assert.equal(snapshot.members.length, 2)
  assert.equal(snapshot.board.totals.total, 2)
  assert.equal(snapshot.commands.length, 1)
})

test('only a running task counts as what a member is doing, so the stop button has an honest basis', () => {
  // 一条走完的任务：成员卡不该再说"在做的事"，否则面板会让人去停一个没有回合的成员
  const done = makeEvent({
    type: 'task.created',
    kind: 'task',
    id: 't-done',
    revision: 1,
    at: 120,
    payload: { title: '做完的活', acceptance: ['能跑'], priority: 1, deps: [] },
  })
  const snapshot = buildPanelSnapshot(
    projectOf([
      teamCreated('core', 100),
      memberAppointed({ id: 'm1', at: 110, sessionRef: { host: 'dsh', id: 's-m1', generation: 1 } }),
      done,
      makeEvent({ type: 'task.assigned', kind: 'task', id: 't-done', revision: 2, at: 121, payload: { memberId: 'm1', attemptId: 't-done#1', fromSeq: 0 } }),
      makeEvent({
        type: 'evidence.recorded',
        kind: 'evidence',
        id: 'e-1',
        revision: 1,
        at: 122,
        actor: { kind: 'member', teamId: 'core', memberId: 'm1', session: { host: 'dsh', id: 's-m1' } },
        payload: { taskId: 't-done', attemptId: 't-done#1', kind: 'note', summary: '做完了' },
      }),
      makeEvent({ type: 'task.submitted', kind: 'task', id: 't-done', revision: 3, at: 123, payload: { attemptId: 't-done#1', toSeq: 1 } }),
      makeEvent({ type: 'task.verdict', kind: 'task', id: 't-done', revision: 4, at: 124, payload: { attemptId: 't-done#1', outcome: 'pass' } }),
      makeEvent({ type: 'task.completed', kind: 'task', id: 't-done', revision: 5, at: 125, payload: { attemptId: 't-done#1' } }),
    ]),
  )
  const member = snapshot.members.find((item) => item.id === 'm1')
  assert.equal(member.doing, null, 'done 任务不是“在做的事”')
})

test('a dissolved team stays in the snapshot but not in the active count', () => {
  const snapshot = buildPanelSnapshot(
    projectOf([
      teamCreated('core', 100),
      makeEvent({ type: 'team.dissolved', kind: 'team', id: 'core', revision: 2, at: 120, payload: { reason: '做完了' } }),
    ]),
  )
  // 记录还在（团队页要看历史），但"在册团队"是 0——否则头部数字会一直虚高
  assert.equal(snapshot.teams.length, 1)
  assert.equal(snapshot.teams[0].status, 'dissolved')
  assert.equal(snapshot.totals.teams, 1)
  assert.equal(snapshot.totals.teamsActive, 0)
})

test('the snapshot carries runs and knowledge from the same fold, not from a second read', () => {
  const projection = projectOf([
    teamCreated('core', 100),
    makeEvent({
      type: 'run.created',
      kind: 'run',
      id: 'run-1',
      revision: 1,
      at: 150,
      payload: {
        teamId: 'core',
        workflowId: 'wf-settle',
        workflowRevision: 2,
        workflowHash: 'sha256:5d81',
        configRev: 3,
        completionCondition: '全部有证据',
      },
    }),
    makeEvent({
      type: 'knowledge.proposed',
      kind: 'knowledge',
      id: 'k-1',
      revision: 1,
      at: 151,
      payload: { title: '边界', body: '以服务层为界', evidenceIds: ['e1'], sourceTaskIds: ['t1'] },
    }),
  ])
  const snapshot = buildPanelSnapshot(projection)
  assert.equal(snapshot.runs.length, 1)
  assert.equal(snapshot.runs[0].status, 'planned')
  assert.equal(snapshot.runs[0].completionRevision, 1)
  assert.equal(snapshot.knowledge.length, 1)
  assert.equal(snapshot.knowledge[0].status, 'proposed')
  assert.deepEqual(snapshot.knowledge[0].evidenceIds, ['e1'])
  assert.equal(snapshot.totals.runs, 1)
  assert.equal(snapshot.totals.knowledge, 1)
})

test('rev changes when the projection changes, so polling has something to compare', () => {
  const before = buildPanelSnapshot(populated()).rev
  const after = buildPanelSnapshot(
    projectOf([
      teamCreated('core', 100),
      memberAppointed({ id: 'm1', at: 110, sessionRef: { host: 'dsh', id: 's-m1', generation: 1 } }),
      taskCreated('t1', [], 120),
    ]),
  ).rev

  assert.equal(typeof before, 'number')
  assert.notEqual(before, after)
})

test('a read-only member is marked as such, not just as an empty list of patterns', () => {
  const snapshot = buildPanelSnapshot(populated())
  const m2 = snapshot.members.find((member) => member.id === 'm2')
  assert.equal(m2.readOnly, true)
  assert.deepEqual(m2.patterns, [])
  assert.equal(m2.hasSession, false, 'a member without a session is visible as one')
})

test('a pending command shows its derived view, not the stored status', () => {
  const snapshot = buildPanelSnapshot(populated())
  assert.equal(snapshot.commands[0].view, 'pending')
  assert.equal(snapshot.totals.commandsPending, 1)
})

test('an expired command reads as expired even though the row still says pending (D13)', () => {
  const projection = projectOf([
    teamCreated('core', 100),
    memberAppointed({ id: 'm1', at: 110, sessionRef: { host: 'dsh', id: 's-m1', generation: 1 } }),
    taskCreated('t1', [], 120),
    makeEvent({
      type: 'command.reported',
      kind: 'command',
      id: 'c1',
      revision: 1,
      at: 140,
      actor: { kind: 'member', teamId: 'core', memberId: 'm1', session: { host: 'dsh', id: 's-m1' } },
      payload: { taskId: 't1', attemptId: 't1#1', kind: 'progress', payload: { note: 'x' }, expiresAt: 200 },
    }),
  ])
  const snapshot = buildPanelSnapshot(projection, { now: 1_000 })
  assert.equal(snapshot.commands[0].view, 'expired')
  assert.equal(snapshot.totals.commandsPending, 0, 'an expired command is not something to act on any more')
})

test('a broken entity is reported at the top level and marks the snapshot degraded (P4)', () => {
  const projection = projectOf([
    teamCreated('core', 100),
    memberAppointed({ id: 'm-broken', at: 110, sessionRef: { host: 'dsh', id: 's-x', generation: 1 } }),
    // 断号：rev1 之后直接 rev3，中间那条永远缺失 → 该成员 unavailable
    makeEvent({ type: 'member.paused', kind: 'member', id: 'm-broken', revision: 3, at: 200, payload: {} }),
  ])
  const snapshot = buildPanelSnapshot(projection)

  assert.equal(snapshot.degraded, true)
  assert.equal(snapshot.unavailable.length, 1)
  assert.equal(snapshot.unavailable[0].id, 'm-broken')
  assert.equal(snapshot.unavailable[0].kind, 'member')
  assert.ok(snapshot.unavailable[0].message.length > 0, 'a code without a sentence is not a diagnosis')
  assert.equal(snapshot.totals.unavailable, 1)

  // 坏实体不出现在正常列表里，但也没有消失——它在顶层
  assert.equal(snapshot.members.length, 0)
})

test('the captains session id is a plain string, which is what a panel needs to match', () => {
  const snapshot = buildPanelSnapshot(populated())
  assert.equal(typeof snapshot.teams[0].captain.sessionId, 'string')
})

test('an empty project yields an empty snapshot rather than throwing', () => {
  const snapshot = buildPanelSnapshot(projectOf([]))
  assert.equal(snapshot.degraded, false)
  assert.deepEqual(snapshot.teams, [])
  assert.deepEqual(snapshot.members, [])
  assert.deepEqual(snapshot.commands, [])
  assert.equal(snapshot.rev, 0)
})
test('the snapshot carries the audit tail, and a read failure is a failure not an empty table', () => {
  const projection = projectOf([])
  const withAudit = buildPanelSnapshot(projection, {
    audit: [{ seq: 1, type: 'task.created', at: 100, actorKind: 'captain', entityKind: 'task', entityId: 't1' }],
  })
  assert.equal(withAudit.audit.length, 1)
  assert.equal(withAudit.audit[0].type, 'task.created')

  const failed = buildPanelSnapshot(projection, { auditError: 'store is down' })
  assert.equal(failed.audit, null)
  assert.match(failed.auditError, /store is down/)
})

test('the snapshot says whether the project is initialized', () => {
  const missing = buildPanelSnapshot(projectOf([]), { project: { initialized: false, reason: 'no project.json' } })
  assert.equal(missing.project.initialized, false)
  assert.match(missing.project.reason, /project\.json/)

  const ready = buildPanelSnapshot(projectOf([]), { project: { initialized: true, projectId: 'demo', name: '演示' } })
  assert.equal(ready.project.projectId, 'demo')
})

test('the panel reports effect receipts, and says so when they cannot be read', async () => {
  const okExecution = await handlePanelRequest(populated(), JSON.stringify({}), {
    effects: { async list() { return { ok: true, value: [{ requestKey: 'release_a_1', status: 'completed' }] } } },
  })
  const okSnapshot = JSON.parse(okExecution.text)
  assert.equal(okSnapshot.effects.items.length, 1)
  assert.equal(okSnapshot.effects.items[0].status, 'completed')

  const brokenExecution = await handlePanelRequest(populated(), JSON.stringify({}), {
    effects: { async list() { return { ok: false, error: { message: 'domain closed' } } } },
  })
  const brokenSnapshot = JSON.parse(brokenExecution.text)
  assert.equal(brokenSnapshot.effects.items.length, 0)
  assert.equal(brokenSnapshot.effects.error, 'domain closed')
})

test('the global role library shows up with its root, and an unreadable one is reported', () => {
  const role = { id: 'lib-role', scope: 'global', profile: { name: '库角色', purpose: '复用' }, capability: { toolPolicy: { allow: ['read','write'], deny: [] }, writeZones: ['frontend'], readZones: '*', skills: [] }, meta: { version: 1, history: [], contentHash: 'sha256:abc' } }
  const snapshot = buildPanelSnapshot(populated(), {
    globalRoles: new Map([['lib-role', role]]),
    globalRoot: '/g',
  })
  assert.equal(snapshot.global.root, '/g')
  assert.equal(snapshot.global.roles.length, 1)
  assert.equal(snapshot.global.roles[0].name, '库角色')
  assert.equal(snapshot.global.roles[0].scope, 'global')

  const broken = buildPanelSnapshot(populated(), { globalRoles: new Map(), globalRoot: '/g', globalError: 'domain closed' })
  assert.equal(broken.global.roles.length, 0)
  assert.equal(broken.global.error, 'domain closed')
})

test('the session preset reaches the snapshot, so the client can gate the project view', () => {
  const projection = populated()
  const myteam = buildPanelSnapshot(projection, { session: { preset: 'myteam', isMyTeam: true } })
  const standard = buildPanelSnapshot(projection, { session: { preset: 'standard', isMyTeam: false } })

  assert.deepEqual(myteam.session, { preset: 'myteam', isMyTeam: true })
  assert.deepEqual(standard.session, { preset: 'standard', isMyTeam: false })
  assert.equal(buildPanelSnapshot(projection).session, null)
})

test('subagents lists loaded sessions that are neither members nor captains', () => {
  const snapshot = buildPanelSnapshot(populated(), {
    now: 1,
    roles: null,
    liveSessions: [
      { id: 's-adhoc', cwd: '/w', preset: 'myteam' },
      { id: 's-m1', cwd: '/w', preset: 'myteam' },
      { id: 's-cap', cwd: '/w', preset: 'myteam' },
      { id: 's-other', cwd: '/w', preset: 'standard' },
    ],
  })
  assert.deepEqual(snapshot.subagents.map((item) => item.sessionId), ['s-adhoc'])
})

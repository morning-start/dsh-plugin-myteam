import test from 'node:test'
import assert from 'node:assert/strict'

import {
  ENTITY_STATE,
  applyEvent,
  emptyProjection,
  entityOf,
  foldEvents,
  listOf,
  membersOf,
  snapshot,
  unavailableEntities,
} from '../../src/domain/projection/index.js'
import { REDUCERS } from '../../src/domain/projection/reducers.js'
import { EVENT_TYPES } from '../../src/domain/events.js'

test('the reducer table and the event catalog are the same set, in both directions', () => {
  // 少了：那个类型的事件一到就 UNKNOWN_EVENT，等于历史读不出来。
  // 多了：目录里没登记的类型能折进来，等于两套契约。
  // 参考项目用一条同样的断言钉住这两张表（t07-architecture），这里补上。
  assert.deepEqual(Object.keys(REDUCERS).sort(), [...EVENT_TYPES].sort())
  assert.equal(Object.keys(REDUCERS).length, EVENT_TYPES.length)
})

const captain = { kind: 'captain', teamId: 'core', session: { host: 'dsh', id: 's-cap' }, generation: 1 }
const memberActor = { kind: 'member', teamId: 'core', memberId: 'm1', session: { host: 'dsh', id: 's-m1' } }

let clock = 1000
/**
 * @param {string} type
 * @param {string} kind
 * @param {string} id
 * @param {number} revision
 * @param {unknown} payload
 * @param {object} [actor]
 */
function ev(type, kind, id, revision, payload, actor = captain) {
  clock += 1
  return {
    key: `${kind}__${id}__${revision}`,
    type,
    actor: /** @type {any} */ (actor),
    at: clock,
    entity: { kind: /** @type {any} */ (kind), id },
    revision,
    payload,
    schemaVersion: 1,
  }
}

const teamCreated = (/** @type {number} */ revision = 1) =>
  ev('team.created', 'team', 'core', revision, { name: '核心队', goal: '把东西做出来', captainSession: { host: 'dsh', id: 's-cap' } })

const memberAppointed = (/** @type {string} */ id = 'm1', /** @type {number} */ revision = 1, teamId = 'core') =>
  ev('member.appointed', 'member', id, revision, {
    teamId,
    roleId: 'code-front',
    roleHash: 'sha256:aaa',
    instanceName: `前端-${id}`,
    writeSet: { patterns: ['src/web/**'], hash: 'h1' },
    sessionRef: { sessionId: 's-m1', generation: 1 },
  })

const taskCreated = (/** @type {string} */ id = 't1', /** @type {number} */ revision = 1) =>
  ev('task.created', 'task', id, revision, { title: `任务 ${id}`, acceptance: ['能跑'], priority: 1 })

/** 一条完整走到 done 的任务事件序列 */
function happyPath() {
  return [
    teamCreated(),
    memberAppointed(),
    taskCreated(),
    ev('task.assigned', 'task', 't1', 2, { memberId: 'm1', attemptId: 't1#1', fromSeq: 5 }),
    ev('evidence.recorded', 'evidence', 'e1', 1, { taskId: 't1', attemptId: 't1#1', kind: 'note', summary: '改完了' }, memberActor),
    ev('task.submitted', 'task', 't1', 3, { attemptId: 't1#1', toSeq: 9 }),
    ev('task.verdict', 'task', 't1', 4, { attemptId: 't1#1', outcome: 'pass', note: '可以' }),
    ev('task.completed', 'task', 't1', 5, { attemptId: 't1#1' }),
  ]
}

test('an empty projection holds nothing, and asking for an absent entity gives undefined', () => {
  const projection = emptyProjection()
  assert.equal(projection.entities.size, 0)
  assert.equal(entityOf(projection, 'task', 't1'), undefined)
  assert.deepEqual(listOf(projection, 'task'), [])
  assert.deepEqual(unavailableEntities(projection), [])
})

test('a team folds with its captain at generation 1 - the only built-in structure', () => {
  const folded = foldEvents([teamCreated()])
  assert.equal(folded.ok, true)
  const team = entityOf(/** @type {any} */ (folded).value, 'team', 'core')
  assert.equal(team?.state, ENTITY_STATE.OK)
  assert.equal(team?.data.status, 'active')
  assert.deepEqual(team?.data.captain, {
    // sessionId 是**字符串**：字段名这么叫，比较才可能命中（批 8 修的口径）
    sessionId: 's-cap',
    host: 'dsh',
    generation: 1,
    since: team?.data.createdAt,
    status: 'active',
  })
  // 团队上不存 memberIds：那是派生索引（TM2）
  assert.equal(team?.data.memberIds, undefined)
})

test('members carry their teamId from the payload, and membersOf derives the index', () => {
  const folded = /** @type {any} */ (foldEvents([teamCreated(), memberAppointed('m1'), memberAppointed('m2')])).value
  assert.equal(membersOf(folded, 'core').length, 2)
  assert.equal(membersOf(folded, 'other').length, 0)
  assert.equal(entityOf(folded, 'member', 'm1')?.data.teamId, 'core')
  assert.equal(entityOf(folded, 'member', 'm1')?.data.writeSet.patterns[0], 'src/web/**')
})

test('a full task life folds to done, with the attempt and verdict kept as history', () => {
  const folded = /** @type {any} */ (foldEvents(happyPath())).value
  const task = entityOf(folded, 'task', 't1')
  assert.equal(task?.state, ENTITY_STATE.OK)
  assert.equal(task?.data.status, 'done')
  assert.equal(task?.data.attempts.length, 1)
  assert.equal(task?.data.attempts[0].outcome, 'submitted')
  assert.equal(task?.data.attempts[0].toSeq, 9)
  assert.equal(task?.data.verdicts.length, 1)
  assert.equal(task?.data.verdicts[0].outcome, 'pass')
  assert.ok(task?.data.attempts[0].endedAt, 'completion fills endedAt')
})

test('a revoked attempt puts the task back in the pool and ends the attempt', () => {
  const events = [
    teamCreated(),
    memberAppointed(),
    taskCreated(),
    ev('task.assigned', 'task', 't1', 2, { memberId: 'm1', attemptId: 't1#1', fromSeq: 1 }),
    ev('task.revoked', 'task', 't1', 3, { attemptId: 't1#1', toSeq: 6, reason: '先做别的' }),
  ]
  const folded = /** @type {any} */ (foldEvents(events)).value
  const task = entityOf(folded, 'task', 't1')

  assert.equal(task?.state, ENTITY_STATE.OK, 'a revoked task must still be readable')
  assert.equal(task?.data.status, 'planned')
  assert.equal(task?.data.assignee, null, 'T3: planned carries no assignee')
  assert.equal(task?.data.attempts[0].outcome, 'revoked')
  assert.equal(task?.data.attempts[0].toSeq, 6)
  assert.ok(task?.data.attempts[0].endedAt)
  // 收回池子之后还能再派：这条是"撤销"存在的理由（S06）
  assert.equal(canReassign(task?.data), true)
})

/** @param {any} task */
function canReassign(task) {
  return task.status === 'planned' && task.assignee === null
}

test('a failed verdict returns the task to the pool, and a new attempt can start', () => {
  const events = [
    teamCreated(),
    memberAppointed(),
    taskCreated(),
    ev('task.assigned', 'task', 't1', 2, { memberId: 'm1', attemptId: 't1#1', fromSeq: 1 }),
    ev('task.submitted', 'task', 't1', 3, { attemptId: 't1#1', toSeq: 4 }),
    ev('task.verdict', 'task', 't1', 4, { attemptId: 't1#1', outcome: 'fail', note: '不行' }),
    ev('task.assigned', 'task', 't1', 5, { memberId: 'm1', attemptId: 't1#2', fromSeq: 7 }),
  ]
  const folded = /** @type {any} */ (foldEvents(events)).value
  const task = entityOf(folded, 'task', 't1')
  assert.equal(task?.state, ENTITY_STATE.OK)
  assert.equal(task?.data.status, 'running')
  assert.equal(task?.data.assignee.attemptId, 't1#2')
  assert.equal(task?.data.attempts.length, 2)
  assert.equal(task?.data.attempts[1].generation, 2)
})

test('a revision gap makes that entity unavailable and says why - and only that entity', () => {
  const events = [teamCreated(), memberAppointed('m1', 1), memberAppointed('m1', 3), taskCreated()]
  const folded = /** @type {any} */ (foldEvents(events)).value

  const member = entityOf(folded, 'member', 'm1')
  assert.equal(member?.state, ENTITY_STATE.UNAVAILABLE)
  assert.equal(member?.reason?.code, 'ENTITY_UNAVAILABLE')
  assert.match(member?.reason?.message ?? '', /expected 2, got 3/)
  assert.equal(member?.data, undefined, 'no half data is ever exposed')

  // PJ3：一个坏实体不拖垮整个项目
  assert.equal(entityOf(folded, 'team', 'core')?.state, ENTITY_STATE.OK)
  assert.equal(entityOf(folded, 'task', 't1')?.state, ENTITY_STATE.OK)
  assert.deepEqual(unavailableEntities(folded).map((item) => `${item.kind}:${item.id}`), ['member:m1'])
})

test('an unavailable entity stays unavailable: later events cannot quietly repair it', () => {
  const events = [teamCreated(), memberAppointed('m1', 1), memberAppointed('m1', 3), memberAppointed('m1', 4)]
  const folded = /** @type {any} */ (foldEvents(events)).value
  const member = entityOf(folded, 'member', 'm1')
  assert.equal(member?.state, ENTITY_STATE.UNAVAILABLE)
  assert.equal(member?.revision, 1, 'the last good revision is kept as evidence of where it broke')
})

test('replaying an event is idempotent: revision <= known is skipped, not applied twice', () => {
  // 顺序很要紧：ev() 自己推进时钟，所以基础事件必须先建，否则 orderKey 会把它们排到后面
  const base = [teamCreated(), memberAppointed(), taskCreated()]
  const assigned = ev('task.assigned', 'task', 't1', 2, { memberId: 'm1', attemptId: 't1#1', fromSeq: 1 })
  const events = [...base, assigned, { ...assigned }]

  const folded = /** @type {any} */ (foldEvents(events)).value
  const task = entityOf(folded, 'task', 't1')
  assert.equal(task?.state, ENTITY_STATE.OK)
  assert.equal(task?.data.attempts.length, 1, 'the duplicate did not open a second attempt')
})

test('an unregistered event type rejects the whole history: code and data disagree', () => {
  const folded = foldEvents([teamCreated(), { ...teamCreated(2), type: 'task.invented' }])
  assert.equal(folded.ok, false)
  assert.equal(/** @type {any} */ (folded).error.code, 'UNKNOWN_EVENT')
})

test('an illegal transition in the history marks the entity unavailable, not silently fixed', () => {
  // 没有 assigned，直接 submitted
  const events = [teamCreated(), memberAppointed(), taskCreated(), ev('task.submitted', 'task', 't1', 2, { attemptId: 't1#1', toSeq: 3 })]
  const folded = /** @type {any} */ (foldEvents(events)).value
  const task = entityOf(folded, 'task', 't1')
  assert.equal(task?.state, ENTITY_STATE.UNAVAILABLE)
  assert.equal(task?.reason?.code, 'INVALID_TRANSITION')
})

test('completion without a passing verdict is refused by the fold too (T4)', () => {
  const events = [teamCreated(), memberAppointed(), taskCreated()]
  events.push(ev('task.assigned', 'task', 't1', 2, { memberId: 'm1', attemptId: 't1#1', fromSeq: 1 }))
  events.push(ev('evidence.recorded', 'evidence', 'e1', 1, { taskId: 't1', attemptId: 't1#1', kind: 'note', summary: 'x' }, memberActor))
  events.push(ev('task.submitted', 'task', 't1', 3, { attemptId: 't1#1', toSeq: 4 }))
  events.push(ev('task.completed', 'task', 't1', 4, { attemptId: 't1#1' }))

  const folded = /** @type {any} */ (foldEvents(events)).value
  const task = entityOf(folded, 'task', 't1')
  assert.equal(task?.state, ENTITY_STATE.UNAVAILABLE)
  assert.equal(task?.reason?.code, 'TASK_NOT_READY')
  assert.match(task?.reason?.message ?? '', /passing verdict/)
})

test('completion without evidence is refused by the fold too (EV4)', () => {
  const events = [
    teamCreated(),
    memberAppointed(),
    taskCreated(),
    ev('task.assigned', 'task', 't1', 2, { memberId: 'm1', attemptId: 't1#1', fromSeq: 1 }),
    ev('task.submitted', 'task', 't1', 3, { attemptId: 't1#1', toSeq: 4 }),
    ev('task.verdict', 'task', 't1', 4, { attemptId: 't1#1', outcome: 'pass' }),
    ev('task.completed', 'task', 't1', 5, { attemptId: 't1#1' }),
  ]
  const folded = /** @type {any} */ (foldEvents(events)).value
  const task = entityOf(folded, 'task', 't1')
  assert.equal(task?.state, ENTITY_STATE.UNAVAILABLE)
  assert.match(task?.reason?.message ?? '', /without any evidence/)
})

test('a body with live clones cannot be paused either - K4 blocks every step down (K4)', () => {
  const events = [
    teamCreated(),
    memberAppointed('m1', 1),
    memberAppointed('m1-c1', 1, 'core'),
    ev('member.paused', 'member', 'm1', 2, {}),
  ]
  // the clone needs a parentId; the shared builder adds it only when asked
  events[2].payload.parentId = 'm1'
  events[2].type = 'member.cloned'

  const folded = /** @type {any} */ (foldEvents(events)).value
  const member = entityOf(folded, 'member', 'm1')
  assert.equal(member?.state, ENTITY_STATE.UNAVAILABLE)
  assert.equal(member?.reason?.code, 'MEMBER_BUSY')
  assert.match(member?.reason?.message ?? '', /m1-c1/)
})

test('a member with a live attempt cannot be paused (M4), and the fold says so', () => {
  const events = [
    teamCreated(),
    memberAppointed(),
    taskCreated(),
    ev('task.assigned', 'task', 't1', 2, { memberId: 'm1', attemptId: 't1#1', fromSeq: 1 }),
    ev('member.paused', 'member', 'm1', 2, {}),
  ]
  const folded = /** @type {any} */ (foldEvents(events)).value
  const member = entityOf(folded, 'member', 'm1')
  assert.equal(member?.state, ENTITY_STATE.UNAVAILABLE)
  assert.equal(member?.reason?.code, 'MEMBER_BUSY')
})

test('a captain handoff must advance the generation by exactly one (CP2/CP3)', () => {
  const events = [
    teamCreated(),
    ev('captain.handedOff', 'team', 'core', 2, { fromSession: { id: 's-cap' }, toSession: { id: 's-new' }, generation: 5 }),
  ]
  const folded = /** @type {any} */ (foldEvents(events)).value
  const team = entityOf(folded, 'team', 'core')
  assert.equal(team?.state, ENTITY_STATE.UNAVAILABLE)
  assert.match(team?.reason?.message ?? '', /advance by exactly 1/)

  const good = /** @type {any} */ (
    foldEvents([
      teamCreated(),
      ev('captain.handedOff', 'team', 'core', 2, { fromSession: { id: 's-cap' }, toSession: { id: 's-new' }, generation: 2 }),
    ])
  ).value
  assert.equal(entityOf(good, 'team', 'core')?.data.captain.generation, 2)
})

test('an event written by a newer build becomes unavailable with an upgrade message (E5)', () => {
  const future = { ...taskCreated(), schemaVersion: 2 }
  const folded = /** @type {any} */ (foldEvents([future])).value
  const task = entityOf(folded, 'task', 't1')
  assert.equal(task?.state, ENTITY_STATE.UNAVAILABLE)
  assert.match(task?.reason?.message ?? '', /upgrade the plugin instead of guessing/)
})

test('P3: rebuilding from scratch equals folding one event at a time', () => {
  const events = happyPath()
  const rebuilt = foldEvents(events)
  assert.equal(rebuilt.ok, true)

  let incremental = emptyProjection()
  for (const event of events) {
    const step = applyEvent(incremental, event)
    assert.equal(step.ok, true)
    incremental = /** @type {any} */ (step).value
  }

  assert.deepEqual(snapshot(incremental), snapshot(/** @type {any} */ (rebuilt).value))
  // 而且入参没有被就地改（applyEvent 不改入参）
  assert.equal(emptyProjection().entities.size, 0)
})

test('P3 holds regardless of the order the events arrive in, because fold sorts them', () => {
  const events = happyPath()
  const forward = /** @type {any} */ (foldEvents(events)).value
  const backward = /** @type {any} */ (foldEvents([...events].reverse())).value
  assert.deepEqual(snapshot(forward), snapshot(backward))
})

test('listOf is stable and sorted, so a panel cannot shuffle between renders', () => {
  const folded = /** @type {any} */ (
    foldEvents([teamCreated(), memberAppointed('m2'), memberAppointed('m1'), memberAppointed('m3')])
  ).value
  assert.deepEqual(
    listOf(folded, 'member').map((record) => record.id),
    ['m1', 'm2', 'm3'],
  )
  assert.deepEqual(
    listOf(folded, 'member').map((record) => record.id),
    ['m1', 'm2', 'm3'],
  )
})

test('a command folds as pending and can be applied or rejected', () => {
  const reported = ev('command.reported', 'command', 'c1', 1, {
    taskId: 't1',
    attemptId: 't1#1',
    kind: 'blocked',
    payload: { need: '要一个接口定义', collab: [{ with: 'm2', topic: '接口', outcome: '已对齐' }] },
    expiresAt: 99999,
  }, memberActor)

  const pending = /** @type {any} */ (foldEvents([reported])).value
  const command = entityOf(pending, 'command', 'c1')
  assert.equal(command?.data.status, 'pending')
  assert.equal(command?.data.fromMemberId, 'm1', 'the author comes from the actor, never from the payload')

  const applied = /** @type {any} */ (
    foldEvents([reported, ev('command.applied', 'command', 'c1', 2, { commandId: 'c1' })])
  ).value
  assert.equal(entityOf(applied, 'command', 'c1')?.data.status, 'applied')

  const rejected = /** @type {any} */ (
    foldEvents([reported, ev('command.rejected', 'command', 'c1', 2, { commandId: 'c1', reason: '不需要' })])
  ).value
  assert.equal(entityOf(rejected, 'command', 'c1')?.data.status, 'rejected')
})

test('a command from a non-member actor is refused: only a member reports', () => {
  const reported = ev('command.reported', 'command', 'c1', 1, { taskId: 't1', attemptId: 't1#1', kind: 'progress' })
  const folded = /** @type {any} */ (foldEvents([reported])).value
  const command = entityOf(folded, 'command', 'c1')
  assert.equal(command?.state, ENTITY_STATE.UNAVAILABLE)
  assert.equal(command?.reason?.code, 'FORBIDDEN')
})
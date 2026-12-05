import test from 'node:test'
import assert from 'node:assert/strict'

import { planAppointment, planTeamCreation, activeMembersOf, isReadOnlyRole } from '../../src/domain/appointment.js'
import { foldEvents } from '../../src/domain/projection/index.js'
import { contentHashOf, createRole } from '../../src/domain/role.js'
import { hashWriteSet } from '../../src/domain/writeset.js'
import { memberAppointed, teamCreated } from '../fakes/events.js'

const zoneMap = {
  zones: {
    frontend: ['src/web/**'],
    backend: ['src/server/**'],
    docs: ['docs/**'],
  },
}

/** @param {Partial<Parameters<typeof createRole>[0]>} [overrides] */
function roleOf(overrides = {}) {
  const result = createRole({
    id: 'code-front',
    scope: 'project',
    profile: { name: '前端专家', purpose: '把界面做到能交付', instructions: '你负责 Web 前端。' },
    capability: { toolPolicy: { allow: [], deny: [] }, writeZones: ['frontend'] },
    at: 1_000,
    ...overrides,
  })
  assert.equal(result.ok, true, `createRole failed: ${JSON.stringify(result)}`)
  return /** @type {any} */ (result).value
}

/** @param {any[]} events */
function projectOf(events) {
  const folded = foldEvents(events)
  assert.equal(folded.ok, true, `fold failed: ${JSON.stringify(folded)}`)
  return /** @type {any} */ (folded).value
}

const teamAndOne = () => projectOf([teamCreated(), memberAppointed({ id: 'm1', writeSet: { patterns: ['src/web/**'] } })])

test('a team needs a name, a goal and a captain session - no team without a captain', () => {
  const projection = projectOf([])
  const base = { teamId: 'core', name: '核心队', goal: '把东西做出来', captainSession: { host: 'dsh', id: 's-cap' }, at: 100 }

  assert.equal(planTeamCreation(projection, base).ok, true)
  for (const broken of [{ name: ' ' }, { goal: '' }, { captainSession: null }]) {
    const result = planTeamCreation(projection, { ...base, ...broken })
    assert.equal(result.ok, false, JSON.stringify(broken))
    assert.equal(/** @type {any} */ (result).error.code, 'INVALID_PAYLOAD')
  }
})

test('creating a team twice with the same id is ALREADY_EXISTS, not a second team', () => {
  const projection = projectOf([teamCreated('core')])
  const result = planTeamCreation(projection, {
    teamId: 'core',
    name: '又一支',
    goal: 'x',
    captainSession: { host: 'dsh', id: 's2' },
    at: 200,
  })
  assert.equal(/** @type {any} */ (result).error.code, 'ALREADY_EXISTS')
})

test('appointment refuses a team that does not exist or is dissolved', () => {
  const empty = planAppointment(projectOf([]), {
    teamId: 'nope',
    memberId: 'm1',
    role: roleOf(),
    zoneMap,
  })
  assert.equal(/** @type {any} */ (empty).error.code, 'NOT_FOUND')

  const dissolved = projectOf([
    teamCreated('core'),
    { ...teamCreated('core'), type: 'team.dissolved', revision: 2, at: 120, payload: { reason: '收工' } },
  ])
  const result = planAppointment(dissolved, { teamId: 'core', memberId: 'm1', role: roleOf(), zoneMap })
  assert.equal(/** @type {any} */ (result).error.code, 'INVALID_TRANSITION')
})

test('an archived role cannot be used for a new appointment', () => {
  const projection = projectOf([teamCreated('core')])
  const live = roleOf()
  const archived = { ...live, meta: { ...live.meta, archivedAt: 5_000 } }
  const result = planAppointment(projection, { teamId: 'core', memberId: 'm1', role: archived, zoneMap })
  assert.equal(/** @type {any} */ (result).error.code, 'ROLE_UNRESOLVED')
  assert.match(/** @type {any} */ (result).error.message, /archived/)
})

test('appointment may narrow a write set but never widen it (D25)', () => {
  const projection = projectOf([teamCreated('core')])
  const role = roleOf()

  // 子集：合法
  assert.equal(planAppointment(projection, { teamId: 'core', memberId: 'm1', role, zoneSubset: ['frontend'], zoneMap }).ok, true)

  // 角色没声明的 zone：拒
  const widened = planAppointment(projection, { teamId: 'core', memberId: 'm1', role, zoneSubset: ['backend'], zoneMap })
  assert.equal(/** @type {any} */ (widened).error.code, 'INVALID_PAYLOAD')
  assert.match(/** @type {any} */ (widened).error.message, /narrow a write set, never widen/)
})

test('a zone the project does not map is ZONE_UNRESOLVED, not a silent empty set', () => {
  const projection = projectOf([teamCreated('core')])
  const result = planAppointment(projection, { teamId: 'core', memberId: 'm1', role: roleOf(), zoneMap: { zones: {} } })
  assert.equal(/** @type {any} */ (result).error.code, 'ZONE_UNRESOLVED')
})

test('ACCEPTANCE: overlapping write sets are refused, and the message names both sides (C17/D7)', () => {
  const projection = teamAndOne()
  const result = planAppointment(projection, { teamId: 'core', memberId: 'm2', role: roleOf(), zoneMap })

  assert.equal(result.ok, false)
  assert.equal(/** @type {any} */ (result).error.code, 'WRITE_SET_CONFLICT')
  // 只说"冲突"没法修：必须说清跟谁、撞在哪
  assert.match(/** @type {any} */ (result).error.message, /m1/)
  assert.match(/** @type {any} */ (result).error.message, /src\/web\/\*\*/)
})

test('the same role twice without narrowing collides - no automatic split (M7)', () => {
  // 这条不是缺陷，是决定：自动均分会让同一个角色的两个成员各拿到一半目录，
  // 而"谁改哪个子目录"是个业务判断，插件不该替人做。
  const projection = teamAndOne()
  const second = planAppointment(projection, { teamId: 'core', memberId: 'm2', role: roleOf(), zoneMap })
  assert.equal(/** @type {any} */ (second).error.code, 'WRITE_SET_CONFLICT')
})

test('narrowing the second appointment avoids the conflict', () => {
  const projection = teamAndOne()
  const role = roleOf({ capability: { toolPolicy: { allow: [], deny: [] }, writeZones: ['frontend', 'docs'] } })
  // m1 拿 src/web/**；m2 只拿 docs（同一角色声明的另一块）
  const result = planAppointment(projection, { teamId: 'core', memberId: 'm2', role, zoneSubset: ['docs'], zoneMap })
  assert.equal(result.ok, true)
  assert.deepEqual(/** @type {any} */ (result).value.writeSet.patterns, ['docs/**'])
})

test('different zones do not conflict', () => {
  const projection = projectOf([teamCreated(), memberAppointed({ id: 'm1', writeSet: { patterns: ['src/web/**'] } })])
  const backRole = roleOf({ id: 'code-back', capability: { toolPolicy: { allow: [], deny: [] }, writeZones: ['backend'] } })
  const result = planAppointment(projection, { teamId: 'core', memberId: 'm2', role: backRole, zoneMap })
  assert.equal(result.ok, true)
})

test('a read-only role can be appointed and conflicts with nobody (M6)', () => {
  const projection = teamAndOne()
  const reviewer = roleOf({ id: 'reviewer', capability: { toolPolicy: { allow: [], deny: [] }, writeZones: [] } })
  const result = planAppointment(projection, { teamId: 'core', memberId: 'm3', role: reviewer, zoneMap })

  assert.equal(result.ok, true)
  assert.deepEqual(/** @type {any} */ (result).value.writeSet.patterns, [])
  assert.equal(isReadOnlyRole(reviewer), true)
})

test('only active members block an appointment: paused and released members do not', () => {
  const projection = projectOf([
    teamCreated(),
    memberAppointed({ id: 'm1', writeSet: { patterns: ['src/web/**'] } }),
    { ...memberAppointed({ id: 'm1' }), type: 'member.paused', revision: 2, at: 120, payload: {} },
  ])
  assert.deepEqual(
    activeMembersOf(projection, 'core').map((record) => record.id),
    [],
  )
  const result = planAppointment(projection, { teamId: 'core', memberId: 'm2', role: roleOf(), zoneMap })
  assert.equal(result.ok, true, 'a paused member holds no claim on the files')
})

test('the appointment payload snapshots the role hash and the write-set hash (C20/M5)', () => {
  const projection = projectOf([teamCreated('core')])
  const role = roleOf()
  const result = planAppointment(projection, { teamId: 'core', memberId: 'm1', role, zoneMap })
  const payload = /** @type {any} */ (result).value

  assert.equal(payload.roleHash, contentHashOf(role))
  assert.equal(payload.writeSet.hash, hashWriteSet({ zones: [], patterns: ['src/web/**'] }))
  assert.equal(payload.instanceName, '前端专家', 'defaults to the role name')
  assert.equal(payload.sessionRef, null, 'batch 3 appoints without a session; batch 7 attaches one')
})

test('the write-set hash does not depend on pattern order', () => {
  const a = hashWriteSet({ zones: [], patterns: ['docs/**', 'src/web/**'] })
  const b = hashWriteSet({ zones: [], patterns: ['src/web/**', 'docs/**'] })
  assert.equal(a, b)
})

test('appointment is per team: the same zones are free in another team', () => {
  const projection = projectOf([
    teamCreated('core', 100, '核心队'),
    memberAppointed({ id: 'm1', writeSet: { patterns: ['src/web/**'] } }),
    teamCreated('side', 200, '侧队'),
  ])
  const result = planAppointment(projection, { teamId: 'side', memberId: 'm2', role: roleOf(), zoneMap })
  assert.equal(result.ok, true, 'M1 is scoped to one team, not to the project')
})
test('a role that carries no boundary gets one from the appointment (capability / boundary split)', () => {
  const projection = projectOf([teamCreated()])
  const boundaryRole = roleOf({ capability: { toolPolicy: { allow: [], deny: [] } } })

  const assigned = planAppointment(projection, {
    teamId: 'core',
    memberId: 'm1',
    role: boundaryRole,
    zoneSubset: ['backend'],
    zoneMap,
  })
  assert.equal(assigned.ok, true, JSON.stringify(assigned))
  assert.deepEqual(assigned.value.writeSet.patterns, ['src/server/**'])

  const missing = planAppointment(projection, {
    teamId: 'core',
    memberId: 'm2',
    role: boundaryRole,
    zoneMap,
  })
  assert.equal(missing.ok, false)
  assert.equal(missing.error.code, 'INVALID_PAYLOAD')
  assert.match(missing.error.message, /declares no write boundary/)
})

test('an explicit empty write set stays read-only: the appointment cannot hand it zones', () => {
  const projection = projectOf([teamCreated()])
  const readOnly = roleOf({ capability: { toolPolicy: { allow: [], deny: [] }, writeZones: [] } })

  const attempted = planAppointment(projection, {
    teamId: 'core',
    memberId: 'm1',
    role: readOnly,
    zoneSubset: ['backend'],
    zoneMap,
  })
  assert.equal(attempted.ok, false)
  assert.equal(attempted.error.code, 'INVALID_PAYLOAD')
  assert.match(attempted.error.message, /read-only/)

  const declared = planAppointment(projection, {
    teamId: 'core',
    memberId: 'm1',
    role: readOnly,
    zoneMap,
  })
  assert.equal(declared.ok, true, JSON.stringify(declared))
  assert.deepEqual(declared.value.writeSet.patterns, [])
})

test('the appointment snapshots the read boundary too, and defaults to unrestricted', () => {
  const projection = projectOf([teamCreated()])
  const role = roleOf()

  const open = planAppointment(projection, { teamId: 'core', memberId: 'm1', role, zoneSubset: ['frontend'], zoneMap })
  assert.equal(open.ok, true, JSON.stringify(open))
  assert.deepEqual(open.value.readSet, { patterns: [], wildcard: true })

  const scoped = planAppointment(projection, {
    teamId: 'core',
    memberId: 'm2',
    role,
    zoneSubset: ['frontend'],
    readZones: ['docs'],
    zoneMap,
  })
  assert.equal(scoped.ok, true, JSON.stringify(scoped))
  assert.deepEqual(scoped.value.readSet, { patterns: ['docs/**'], wildcard: false })

  const unknown = planAppointment(projection, {
    teamId: 'core',
    memberId: 'm3',
    role,
    zoneSubset: ['frontend'],
    readZones: ['ghost'],
    zoneMap,
  })
  assert.equal(unknown.ok, false)
  assert.equal(unknown.error.code, 'ZONE_UNRESOLVED')
})

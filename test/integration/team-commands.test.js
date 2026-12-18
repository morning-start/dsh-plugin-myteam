import test from 'node:test'
import assert from 'node:assert/strict'

import { createTaskCommands } from '../../src/app/task-commands.js'
import { createTeamCommands } from '../../src/app/team-commands.js'
import { createRoleRepository } from '../../src/app/role-store.js'
import { foldEvents } from '../../src/domain/projection/index.js'
import { createRole } from '../../src/domain/role.js'
import { FrozenClock, MemoryDefinitionStore, MemoryEventStore, SeqIds } from '../fakes/ports.js'
import { captainActor, makeEvent, memberActor } from '../fakes/events.js'

const zoneMap = { zones: { frontend: ['src/web/**'], backend: ['src/server/**'], docs: ['docs/**'] } }

function setup() {
  const store = new MemoryEventStore()
  const definitions = new MemoryDefinitionStore()
  const roles = createRoleRepository(definitions)
  const ids = new SeqIds()
  const clock = new FrozenClock(10_000)
  const commands = createTeamCommands({ store, roles, ids, clock })
  return { store, definitions, roles, ids, clock, commands }
}

/** 每次都从存储重建投影：顺便证明"写进去的事件确实折得出来" */
async function projectionOf(store) {
  const scanned = await store.scanAll()
  assert.equal(scanned.ok, true)
  const folded = foldEvents(/** @type {any} */ (scanned).value)
  assert.equal(folded.ok, true, `fold failed: ${JSON.stringify(folded)}`)
  return /** @type {any} */ (folded).value
}

/** @param {Record<string, unknown>} [overrides] */
function seedRole(roles, overrides = {}) {
  return roles.create({
    id: 'code-front',
    scope: 'project',
    profile: { name: '前端专家', purpose: '把界面做到能交付', instructions: '你负责 Web 前端。' },
    capability: { toolPolicy: { allow: [], deny: [] }, writeZones: ['frontend'] },
    at: 1_000,
    ...overrides,
  })
}

const captain = captainActor('core')

test('createTeam writes exactly one event and the team folds back out of it', async () => {
  const { store, commands } = setup()
  const result = await commands.createTeam(await projectionOf(store), captain, {
    name: '核心队',
    goal: '把东西做出来',
    captainSession: { host: 'dsh', id: 's-cap' },
  })

  assert.equal(result.ok, true)
  assert.equal(/** @type {any} */ (result).value.teamId, 'team-1')
  assert.equal(store.size, 1, 'one action, one event (C3)')

  // actor 上要带真正的 teamId：建队是自举动作，调用方那时还不知道它（真机里出现过空串）
  assert.equal(/** @type {any} */ (result).value.event.actor.teamId, 'team-1')

  const projection = await projectionOf(store)
  const team = /** @type {any} */ (projection).entities.get('team__team-1')
  assert.equal(team.data.status, 'active')
  assert.equal(team.data.captain.generation, 1)
})

test('creating the same team id twice is ALREADY_EXISTS and writes nothing', async () => {
  const { store, commands } = setup()
  const input = { teamId: 'core', name: '核心队', goal: 'x', captainSession: { host: 'dsh', id: 's-cap' } }
  assert.equal((await commands.createTeam(await projectionOf(store), captain, input)).ok, true)
  const before = store.size

  const again = await commands.createTeam(await projectionOf(store), captain, input)
  assert.equal(/** @type {any} */ (again).error.code, 'ALREADY_EXISTS')
  assert.equal(store.size, before, 'a rejected action must not write')
})

test('appointment snapshots the write set and needs no session yet', async () => {
  const { store, roles, commands } = setup()
  await seedRole(roles)
  await commands.createTeam(await projectionOf(store), captain, {
    teamId: 'core',
    name: '核心队',
    goal: 'x',
    captainSession: { host: 'dsh', id: 's-cap' },
  })

  const result = await commands.appointMember(await projectionOf(store), captain, {
    teamId: 'core',
    roleId: 'code-front',
    zoneMap,
  })
  assert.equal(result.ok, true)
  assert.equal(store.size, 2)

  const projection = await projectionOf(store)
  const member = /** @type {any} */ (projection).entities.get('member__member-1')
  assert.equal(member.data.teamId, 'core')
  assert.equal(member.data.status, 'active')
  assert.deepEqual(member.data.writeSet.patterns, ['src/web/**'])
  assert.equal(member.data.sessionRef, null, 'batch 7 attaches the real session')
})

test('an unknown role is ROLE_UNRESOLVED and writes nothing', async () => {
  const { store, commands } = setup()
  await commands.createTeam(await projectionOf(store), captain, {
    teamId: 'core',
    name: '核心队',
    goal: 'x',
    captainSession: { host: 'dsh', id: 's-cap' },
  })
  const before = store.size

  const result = await commands.appointMember(await projectionOf(store), captain, {
    teamId: 'core',
    roleId: 'ghost',
    zoneMap,
  })
  assert.equal(/** @type {any} */ (result).error.code, 'ROLE_UNRESOLVED')
  assert.equal(store.size, before)
})

test('ACCEPTANCE: the second overlapping appointment is refused and nothing is written', async () => {
  const { store, roles, commands } = setup()
  await seedRole(roles)
  await commands.createTeam(await projectionOf(store), captain, {
    teamId: 'core',
    name: '核心队',
    goal: 'x',
    captainSession: { host: 'dsh', id: 's-cap' },
  })
  assert.equal((await commands.appointMember(await projectionOf(store), captain, { teamId: 'core', roleId: 'code-front', zoneMap })).ok, true)

  const membersBefore = (await projectionOf(store)).entities.size
  const conflict = await commands.appointMember(await projectionOf(store), captain, { teamId: 'core', roleId: 'code-front', zoneMap, memberId: 'm-second' })

  assert.equal(conflict.ok, false)
  assert.equal(/** @type {any} */ (conflict).error.code, 'WRITE_SET_CONFLICT')
  assert.match(/** @type {any} */ (conflict).error.message, /member-1/)
  assert.equal(store.size, 2, 'still one team + one member')
  assert.equal((await projectionOf(store)).entities.size, membersBefore)
})

test('only the captain can change the roster', async () => {
  const { store, roles, commands } = setup()
  await seedRole(roles)
  await commands.createTeam(await projectionOf(store), captain, {
    teamId: 'core',
    name: '核心队',
    goal: 'x',
    captainSession: { host: 'dsh', id: 's-cap' },
  })
  const before = store.size

  const asMember = await commands.appointMember(await projectionOf(store), memberActor('m1'), {
    teamId: 'core',
    roleId: 'code-front',
    zoneMap,
  })
  assert.equal(/** @type {any} */ (asMember).error.code, 'FORBIDDEN')
  assert.equal(store.size, before)
})

test('release moves the member to released, appending one event', async () => {
  const { store, roles, commands } = setup()
  await seedRole(roles)
  await commands.createTeam(await projectionOf(store), captain, {
    teamId: 'core',
    name: '核心队',
    goal: 'x',
    captainSession: { host: 'dsh', id: 's-cap' },
  })
  await commands.appointMember(await projectionOf(store), captain, { teamId: 'core', roleId: 'code-front', zoneMap, memberId: 'm1' })
  const before = store.size

  const released = await commands.releaseMember(await projectionOf(store), captain, { teamId: 'core', memberId: 'm1' })
  assert.equal(released.ok, true)
  assert.equal(store.size, before + 1)

  const projection = await projectionOf(store)
  assert.equal(/** @type {any} */ (projection).entities.get('member__m1').data.status, 'released')

  const twice = await commands.releaseMember(await projectionOf(store), captain, { teamId: 'core', memberId: 'm1' })
  assert.equal(/** @type {any} */ (twice).error.code, 'MEMBER_NOT_ACTIVE')
})

test('a member holding a live attempt cannot be released (M4)', async () => {
  const { store, roles, clock, commands } = setup()
  await seedRole(roles)
  await commands.createTeam(await projectionOf(store), captain, {
    teamId: 'core',
    name: '核心队',
    goal: 'x',
    captainSession: { host: 'dsh', id: 's-cap' },
  })
  await commands.appointMember(await projectionOf(store), captain, { teamId: 'core', roleId: 'code-front', zoneMap, memberId: 'm1' })

  clock.advance(100)
  await store.append(
    makeEvent({
      type: 'task.created',
      kind: 'task',
      id: 't1',
      revision: 1,
      at: clock.now(),
      payload: { title: '改首页', acceptance: ['能跑'], priority: 1 },
    }),
  )
  clock.advance(100)
  await store.append(
    makeEvent({
      type: 'task.assigned',
      kind: 'task',
      id: 't1',
      revision: 2,
      at: clock.now(),
      payload: { memberId: 'm1', attemptId: 't1#1', fromSeq: 1 },
    }),
  )

  const result = await commands.releaseMember(await projectionOf(store), captain, { teamId: 'core', memberId: 'm1' })
  assert.equal(/** @type {any} */ (result).error.code, 'MEMBER_BUSY')
  assert.match(/** @type {any} */ (result).error.message, /live attempt/)
})

test('a clone is appointed by the same command path, and inherits the body role verbatim', async () => {
  const { store, roles, commands } = setup()
  await seedRole(roles, { capability: { toolPolicy: { allow: [], deny: [] }, writeZones: ['frontend', 'docs'] } })
  await commands.createTeam(await projectionOf(store), captain, {
    teamId: 'core',
    name: '核心队',
    goal: 'x',
    captainSession: { host: 'dsh', id: 's-cap' },
  })
  await commands.appointMember(await projectionOf(store), captain, {
    teamId: 'core',
    roleId: 'code-front',
    // 本体要同时持有两块：分身只能拿本体**已有**的一部分（K2），不能拿它没有的
    zoneSubset: ['frontend', 'docs'],
    zoneMap: { zones: { frontend: ['src/web/**'], docs: ['docs/**'] } },
    memberId: 'm1',
  })

  const cloned = await commands.cloneMember(await projectionOf(store), captain, {
    teamId: 'core',
    parentId: 'm1',
    zoneSubset: ['docs'],
    zoneMap: { zones: { frontend: ['src/web/**'], docs: ['docs/**'] } },
    memberId: 'm1-c1',
  })
  assert.equal(cloned.ok, true)

  const projection = await projectionOf(store)
  const body = /** @type {any} */ (projection).entities.get('member__m1').data
  const clone = /** @type {any} */ (projection).entities.get('member__m1-c1').data

  assert.equal(clone.parentId, 'm1')
  assert.equal(clone.roleId, body.roleId)
  assert.equal(clone.roleHash, body.roleHash)
  assert.deepEqual(clone.writeSet.patterns, ['docs/**'])
  assert.equal(store.size, 3, 'team + body + clone, one event each')
})

test('a body with live clones cannot be released before the clones are gone (K4)', async () => {
  const { store, roles, commands } = setup()
  await seedRole(roles, { capability: { toolPolicy: { allow: [], deny: [] }, writeZones: ['frontend', 'docs'] } })
  await commands.createTeam(await projectionOf(store), captain, {
    teamId: 'core',
    name: '核心队',
    goal: 'x',
    captainSession: { host: 'dsh', id: 's-cap' },
  })
  await commands.appointMember(await projectionOf(store), captain, {
    teamId: 'core',
    roleId: 'code-front',
    // 本体要同时持有两块：分身只能拿本体**已有**的一部分（K2），不能拿它没有的
    zoneSubset: ['frontend', 'docs'],
    zoneMap: { zones: { frontend: ['src/web/**'], docs: ['docs/**'] } },
    memberId: 'm1',
  })
  await commands.cloneMember(await projectionOf(store), captain, {
    teamId: 'core',
    parentId: 'm1',
    zoneSubset: ['docs'],
    zoneMap: { zones: { frontend: ['src/web/**'], docs: ['docs/**'] } },
    memberId: 'm1-c1',
  })

  const result = await commands.releaseMember(await projectionOf(store), captain, { teamId: 'core', memberId: 'm1' })
  assert.equal(/** @type {any} */ (result).error.code, 'MEMBER_BUSY')
  assert.match(/** @type {any} */ (result).error.message, /m1-c1/)

  // 把分身放掉之后本体才能走
  assert.equal((await commands.releaseMember(await projectionOf(store), captain, { teamId: 'core', memberId: 'm1-c1' })).ok, true)
  assert.equal((await commands.releaseMember(await projectionOf(store), captain, { teamId: 'core', memberId: 'm1' })).ok, true)
})

test('releasing a member of another team is NOT_FOUND, not a silent no-op', async () => {
  const { store, roles, commands } = setup()
  await seedRole(roles)
  await commands.createTeam(await projectionOf(store), captain, {
    teamId: 'core',
    name: '核心队',
    goal: 'x',
    captainSession: { host: 'dsh', id: 's-cap' },
  })
  await commands.appointMember(await projectionOf(store), captain, { teamId: 'core', roleId: 'code-front', zoneMap, memberId: 'm1' })

  const result = await commands.releaseMember(await projectionOf(store), captain, { teamId: 'other', memberId: 'm1' })
  assert.equal(/** @type {any} */ (result).error.code, 'NOT_FOUND')
})
test('a human dissolves a team; the captain cannot, and dissolved is terminal', async () => {
  const { store, commands } = setup()
  const created = await commands.createTeam(await projectionOf(store), captain, {
    name: '核心队',
    goal: '把东西做出来',
    captainSession: { host: 'dsh', id: 's-cap' },
  })
  assert.equal(created.ok, true)
  const teamId = /** @type {any} */ (created).value.teamId

  const projection = await projectionOf(store)
  const forbidden = await commands.dissolveTeam(projection, captain, { teamId })
  assert.equal(forbidden.ok, false)
  assert.equal(forbidden.error.code, 'FORBIDDEN')

  const dissolved = await commands.dissolveTeam(projection, { kind: 'human' }, { teamId, reason: '交付完成' })
  assert.equal(dissolved.ok, true, JSON.stringify(dissolved))
  const after = await projectionOf(store)
  assert.equal(after.entities.get(`team__${teamId}`).data.status, 'dissolved')
  assert.equal(after.entities.get(`team__${teamId}`).data.dissolveReason, '交付完成')

  const again = await commands.dissolveTeam(after, { kind: 'human' }, { teamId })
  assert.equal(again.ok, false)
  assert.equal(again.error.code, 'INVALID_TRANSITION')
})

test('an already-resolved role skips the project library (project → global fallback happens once, in the tool)', async () => {
  const { store, definitions, roles, ids, clock, commands } = setup()
  await seedRole(roles)
  const team = await commands.createTeam(await projectionOf(store), captain, {
    teamId: 'core',
    name: '核心队',
    goal: '跑通',
    captainSession: { host: 'dsh', id: 's-cap' },
  })
  const teamId = team.value.teamId

  const resolved = await roles.read('code-front')
  assert.equal(resolved.ok, true)

  // 传 input.role 时不应再读 roles 仓库：read 换成会炸的实现来证明
  const throwing = {
    ...createRoleRepository(definitions),
    read: async () => {
      throw new Error('should not read the project role library when input.role is given')
    },
  }
  const withThrowingRepo = createTeamCommands({ store, roles: throwing, ids, clock })
  const result = await withThrowingRepo.appointMember(await projectionOf(store), captain, {
    teamId,
    roleId: 'code-front',
    role: resolved.value,
    zoneMap: { zones: { frontend: ['src/web/**'] } },
  })
  assert.equal(result.ok, true, JSON.stringify(result))
})

test('a member spawns its own clone: same role, a slice of its write set, a session', async () => {
  const { store, roles, commands } = setup()
  await seedRole(roles, { capability: { toolPolicy: { allow: ['read'], deny: [] }, writeZones: ['frontend', 'backend'] } })
  await commands.createTeam(await projectionOf(store), captain, {
    teamId: 'core',
    name: '核心队',
    goal: '跑通',
    captainSession: { host: 'dsh', id: 's-cap' },
  })
  await commands.appointMember(await projectionOf(store), captain, {
    teamId: 'core',
    roleId: 'code-front',
    memberId: 'm1',
    zoneMap,
    sessionRef: { host: 'dsh', id: 's-m1', generation: 1 },
  })

  const boss = memberActor('m1')
  const result = await commands.cloneSelf(await projectionOf(store), boss, {
    zoneSubset: ['backend'],
    zoneMap,
    memberId: 'm1-c1',
    sessionRef: { host: 'dsh', id: 's-c1', generation: 1 },
  })
  assert.equal(result.ok, true, JSON.stringify(result))

  const projection = await projectionOf(store)
  const clone = /** @type {any} */ (projection).entities.get('member__m1-c1').data
  assert.equal(clone.parentId, 'm1')
  assert.equal(clone.roleId, 'code-front', 'K1: the clone inherits the role')
  assert.deepEqual(clone.writeSet.patterns, ['src/server/**'], 'K2: a strict slice')
  assert.equal(clone.sessionRef.id, 's-c1')
})

test('the captain cannot use the member clone tool, and a clone cannot clone (K3)', async () => {
  const { store, roles, commands } = setup()
  await seedRole(roles, { capability: { toolPolicy: { allow: ['read'], deny: [] }, writeZones: ['frontend', 'backend'] } })
  await commands.createTeam(await projectionOf(store), captain, {
    teamId: 'core',
    name: '核心队',
    goal: '跑通',
    captainSession: { host: 'dsh', id: 's-cap' },
  })
  await commands.appointMember(await projectionOf(store), captain, {
    teamId: 'core',
    roleId: 'code-front',
    memberId: 'm1',
    zoneMap,
    sessionRef: { host: 'dsh', id: 's-m1', generation: 1 },
  })

  const byCaptain = await commands.cloneSelf(await projectionOf(store), captain, { zoneSubset: ['backend'], zoneMap })
  assert.equal(byCaptain.ok, false)
  assert.equal(byCaptain.error.code, 'FORBIDDEN')

  const boss = memberActor('m1')
  const first = await commands.cloneSelf(await projectionOf(store), boss, {
    zoneSubset: ['backend'],
    zoneMap,
    memberId: 'm1-c1',
    sessionRef: { host: 'dsh', id: 's-c1', generation: 1 },
  })
  assert.equal(first.ok, true)

  const cloneBoss = memberActor('m1-c1')
  const nested = await commands.cloneSelf(await projectionOf(store), cloneBoss, {
    zoneSubset: ['backend'],
    zoneMap,
    memberId: 'm1-c2',
  })
  assert.equal(nested.ok, false)
  assert.equal(nested.error.code, 'CAPABILITY_ESCALATION')
  assert.match(nested.error.message, /one level deep/)
})

test('one member may only hold two active clones', async () => {
  const { store, roles, commands } = setup()
  await seedRole(roles, { capability: { toolPolicy: { allow: ['read'], deny: [] }, writeZones: ['frontend', 'backend'] } })
  await commands.createTeam(await projectionOf(store), captain, {
    teamId: 'core',
    name: '核心队',
    goal: '跑通',
    captainSession: { host: 'dsh', id: 's-cap' },
  })
  await commands.appointMember(await projectionOf(store), captain, {
    teamId: 'core',
    roleId: 'code-front',
    memberId: 'm1',
    zoneMap,
    sessionRef: { host: 'dsh', id: 's-m1', generation: 1 },
  })

  const boss = memberActor('m1')
  const slices = [
    ['c1', 'backend'],
    ['c2', 'frontend'],
  ]
  for (const [id, zone] of slices) {
    const result = await commands.cloneSelf(await projectionOf(store), boss, {
      zoneSubset: [zone],
      zoneMap,
      memberId: 'm1-' + id,
      sessionRef: { host: 'dsh', id: 's-' + id, generation: 1 },
    })
    assert.equal(result.ok, true, JSON.stringify(result))
  }
  const third = await commands.cloneSelf(await projectionOf(store), boss, {
    zoneSubset: ['frontend'],
    zoneMap,
    memberId: 'm1-c3',
  })
  assert.equal(third.ok, false)
  assert.equal(third.error.code, 'CLONE_FANOUT_LIMIT')
})

/** 建队 + 聘一个带会话的成员，返回 memberId（member-1） */
async function seedMemberWithSession({ store, roles, commands }, sessionId = 's-1') {
  await seedRole(roles)
  await commands.createTeam(await projectionOf(store), captain, {
    teamId: 'core',
    name: '核心队',
    goal: 'x',
    captainSession: { host: 'dsh', id: 's-cap' },
  })
  const appointed = await commands.appointMember(await projectionOf(store), captain, {
    teamId: 'core',
    roleId: 'code-front',
    zoneMap,
    sessionRef: { host: 'dsh', id: sessionId },
  })
  assert.equal(appointed.ok, true, JSON.stringify(appointed))
  return 'member-1'
}

test('rebinding points the member at a new session and bumps the generation (member.rebound)', async () => {
  const env = setup()
  const memberId = await seedMemberWithSession(env)
  const before = env.store.size

  const rebound = await env.commands.rebindSession(await projectionOf(env.store), captain, {
    teamId: 'core',
    memberId,
    sessionRef: { host: 'dsh', id: 's-2' },
  })
  assert.equal(rebound.ok, true, JSON.stringify(rebound))
  assert.equal(rebound.value.sessionRef.id, 's-2')
  assert.equal(rebound.value.sessionRef.generation, 2, '换绑一次算一代')
  assert.equal(rebound.value.event.type, 'member.rebound')
  assert.equal(env.store.size, before + 1, 'one action, one event (C3)')

  const projection = await projectionOf(env.store)
  const member = /** @type {any} */ (projection).entities.get('member__' + memberId)
  assert.equal(member.data.sessionRef.id, 's-2')
  assert.equal(member.data.sessionRef.generation, 2, '折出来的世代也要涨')
})

test('rebinding refuses a member actor, the same session, and a paused member', async () => {
  const env = setup()
  const memberId = await seedMemberWithSession(env)
  const projection = await projectionOf(env.store)

  const byMember = await env.commands.rebindSession(projection, memberActor(memberId), {
    teamId: 'core',
    memberId,
    sessionRef: { host: 'dsh', id: 's-2' },
  })
  assert.equal(byMember.ok, false)
  assert.equal(byMember.error.code, 'FORBIDDEN')

  const same = await env.commands.rebindSession(projection, captain, {
    teamId: 'core',
    memberId,
    sessionRef: { host: 'dsh', id: 's-1' },
  })
  assert.equal(same.ok, false)
  assert.equal(same.error.code, 'INVALID_PAYLOAD')

  await env.commands.changeMemberStatus(projection, captain, { memberId }, 'member.paused', 'paused')
  const paused = await env.commands.rebindSession(await projectionOf(env.store), captain, {
    teamId: 'core',
    memberId,
    sessionRef: { host: 'dsh', id: 's-3' },
  })
  assert.equal(paused.ok, false)
  assert.equal(paused.error.code, 'MEMBER_NOT_ACTIVE')
})

test('a member with a live attempt cannot be rebound: the attempt remembers the old session (MEMBER_BUSY)', async () => {
  const env = setup()
  const memberId = await seedMemberWithSession(env)
  const tasks = createTaskCommands({ store: env.store, ids: env.ids, clock: env.clock })

  const created = await tasks.createTask(await projectionOf(env.store), captain, {
    title: '写个页面',
    acceptance: ['能打开'],
    zone: 'frontend',
    zoneMap,
  })
  assert.equal(created.ok, true, JSON.stringify(created))
  const assigned = await tasks.assignTask(await projectionOf(env.store), captain, {
    taskId: created.value.taskId,
    memberId,
    fromSeq: 0,
    zoneMap,
  })
  assert.equal(assigned.ok, true, JSON.stringify(assigned))

  const before = env.store.size
  const rebound = await env.commands.rebindSession(await projectionOf(env.store), captain, {
    teamId: 'core',
    memberId,
    sessionRef: { host: 'dsh', id: 's-9' },
  })
  assert.equal(rebound.ok, false)
  assert.equal(rebound.error.code, 'MEMBER_BUSY')
  assert.equal(env.store.size, before, 'a refused rebind writes nothing')
})

test('draining: an active member makes a plain dissolve TEAM_BUSY, and force records who was stopped', async () => {
  const { store, roles, commands } = setup()
  await seedRole(roles)
  await commands.createTeam(await projectionOf(store), captain, {
    teamId: 'core', name: '核心队', goal: 'x', captainSession: { host: 'dsh', id: 's-cap' },
  })
  const appointed = await commands.appointMember(await projectionOf(store), captain, { teamId: 'core', roleId: 'code-front', zoneMap })
  assert.equal(appointed.ok, true, JSON.stringify(appointed))

  const projection = await projectionOf(store)
  const busy = await commands.dissolveTeam(projection, { kind: 'human' }, { teamId: 'core' })
  assert.equal(busy.ok, false)
  assert.equal(busy.error.code, 'TEAM_BUSY')
  assert.match(busy.error.message, /active member/)
  assert.match(busy.error.message, /force:true/, 'the refusal names the escape hatch')

  const forced = await commands.dissolveTeam(projection, { kind: 'human' }, { teamId: 'core', force: true })
  assert.equal(forced.ok, true, JSON.stringify(forced))
  assert.deepEqual(/** @type {any} */ (forced).value.stoppedMembers, ['member-1'])

  const after = await projectionOf(store)
  assert.equal(after.entities.get('team__core').data.status, 'dissolved')

  // 事件里留了"强制"与"停了谁"：这是审计要看的，投影只保留状态
  const scanned = await store.scanAll()
  const events = /** @type {any[]} */ (/** @type {any} */ (scanned).value)
  const last = events[events.length - 1]
  assert.equal(last.type, 'team.dissolved')
  assert.equal(last.payload.forced, true)
  assert.deepEqual(last.payload.stoppedMembers, ['member-1'])
})

test('draining: an open attempt is TEAM_BUSY even with force, because nothing could ever close it', async () => {
  const { store, roles, commands } = setup()
  await seedRole(roles)
  await commands.createTeam(await projectionOf(store), captain, {
    teamId: 'core', name: '核心队', goal: 'x', captainSession: { host: 'dsh', id: 's-cap' },
  })
  await commands.appointMember(await projectionOf(store), captain, { teamId: 'core', roleId: 'code-front', zoneMap })

  // 造一个"正在跑"的任务：task.created + task.assigned（attempt 没有 outcome 就是活的）
  await store.append(makeEvent({
    type: 'task.created', kind: 'task', id: 't1', revision: 1, at: 500,
    payload: { title: '改首页', acceptance: ['能跑'], priority: 1, zone: 'frontend' },
  }))
  await store.append(makeEvent({
    type: 'task.assigned', kind: 'task', id: 't1', revision: 2, at: 501,
    payload: { memberId: 'member-1', attemptId: 't1#1', fromSeq: 0 },
  }))

  const projection = await projectionOf(store)
  const busy = await commands.dissolveTeam(projection, { kind: 'human' }, { teamId: 'core', force: true })
  assert.equal(busy.ok, false)
  assert.equal(busy.error.code, 'TEAM_BUSY')
  assert.match(busy.error.message, /open attempt/)
  assert.match(busy.error.message, /force does not override this/)

  const after = await projectionOf(store)
  assert.equal(after.entities.get('team__core').data.status, 'active', 'nothing was written')
})

test('draining: once the attempt is revoked, the dissolve goes through', async () => {
  const { store, roles, commands } = setup()
  await seedRole(roles)
  await commands.createTeam(await projectionOf(store), captain, {
    teamId: 'core', name: '核心队', goal: 'x', captainSession: { host: 'dsh', id: 's-cap' },
  })
  await commands.appointMember(await projectionOf(store), captain, { teamId: 'core', roleId: 'code-front', zoneMap })
  await store.append(makeEvent({
    type: 'task.created', kind: 'task', id: 't1', revision: 1, at: 500,
    payload: { title: '改首页', acceptance: ['能跑'], priority: 1, zone: 'frontend' },
  }))
  await store.append(makeEvent({
    type: 'task.assigned', kind: 'task', id: 't1', revision: 2, at: 501,
    payload: { memberId: 'member-1', attemptId: 't1#1', fromSeq: 0 },
  }))
  await store.append(makeEvent({
    type: 'task.revoked', kind: 'task', id: 't1', revision: 3, at: 502,
    payload: { attemptId: 't1#1', toSeq: 0, reason: '解散前收口' },
  }))

  const forced = await commands.dissolveTeam(await projectionOf(store), { kind: 'human' }, { teamId: 'core', force: true })
  assert.equal(forced.ok, true, JSON.stringify(forced))
})
import test from 'node:test'
import assert from 'node:assert/strict'

import {
  ROLE_HISTORY_LIMIT,
  archiveRole,
  assertDeletable,
  contentHashOf,
  copyFromRole,
  createRole,
  hashDrift,
  isArchived,
  isZoneName,
  referencesOf,
  updateRole,
  validateRole,
} from '../../src/domain/role.js'

/**
 * @param {Partial<Parameters<typeof createRole>[0]>} [overrides]
 * @returns {import('../src/domain/role.js').RoleDefinition}
 */
function roleOf(overrides = {}) {
  const result = createRole({
    id: 'code-front',
    scope: 'project',
    profile: {
      name: '前端专家',
      purpose: '把界面做到能交付',
      instructions: '你负责 Web 前端。\n先读现有组件，再动手。',
    },
    capability: {
      toolPolicy: { allow: ['read', 'edit'], deny: ['shell'] },
      writeZones: ['frontend'],
      readZones: '*',
    },
    at: 1_000,
    ...overrides,
  })
  assert.equal(result.ok, true, `createRole failed: ${JSON.stringify(result)}`)
  return /** @type {any} */ (result).value
}

test('a new role starts at version 1, with a computed hash and no history', () => {
  const role = roleOf()
  assert.equal(role.meta.version, 1)
  assert.match(role.meta.contentHash, /^sha256:[0-9a-f]{64}$/)
  assert.equal(role.meta.contentHash, contentHashOf(role))
  assert.deepEqual(role.meta.history, [])
  assert.equal(role.meta.origin, undefined)
  assert.equal(role.meta.createdAt, 1_000)
})

test('a role carries no runtime state: no session, task, attempt or progress (key design)', () => {
  const role = roleOf()
  const forbidden = ['session', 'sessionRef', 'members', 'tasks', 'attempts', 'progress', 'status']
  for (const key of forbidden) assert.equal(key in role, false, `role must not carry "${key}"`)
  // capability 里也不能出现项目路径（R1）
  assert.deepEqual(role.capability.writeZones, ['frontend'])
})

test('omitting writeZones means "the boundary is assigned at appointment"; an explicit [] means read-only', () => {
  const boundLater = roleOf({ capability: { toolPolicy: { allow: [], deny: [] } } })
  assert.equal('writeZones' in boundLater.capability, false)

  const readOnly = roleOf({ capability: { toolPolicy: { allow: [], deny: [] }, writeZones: [] } })
  assert.deepEqual(readOnly.capability.writeZones, [])
})

test('a path in writeZones is refused: roles store zone names only (R1/C23)', () => {
  for (const bad of [['src/web'], ['src/**'], ['src/web/'], ['../x'], ['.'], ['*']]) {
    const result = createRole({
      id: 'code-front',
      scope: 'project',
      profile: { name: 'n', purpose: 'p', instructions: 'i' },
      capability: { writeZones: bad },
      at: 1_000,
    })
    assert.equal(result.ok, false, `should have refused ${JSON.stringify(bad)}`)
    assert.equal(/** @type {any} */ (result).error.code, 'INVALID_PAYLOAD')
  }
})

test('a tool in both allow and deny is refused: it would be a coin flip', () => {
  const result = createRole({
    id: 'code-front',
    scope: 'project',
    profile: { name: 'n', purpose: 'p', instructions: 'i' },
    capability: { toolPolicy: { allow: ['shell'], deny: ['shell'] } },
    at: 1_000,
  })
  assert.equal(result.ok, false)
  assert.match(/** @type {any} */ (result).error.message, /both allow and deny/)
})

test('an empty instructions field is refused: a role with no instructions is a blank agent', () => {
  const result = createRole({
    id: 'code-front',
    scope: 'project',
    profile: { name: 'n', purpose: 'p', instructions: '   ' },
    at: 1_000,
  })
  assert.equal(result.ok, false)
  assert.equal(/** @type {any} */ (result).error.code, 'INVALID_PAYLOAD')
})

test('zone names are names, not paths, and not the wildcard', () => {
  assert.ok(isZoneName('frontend'))
  assert.ok(isZoneName('前端'))
  assert.ok(!isZoneName('src/web'))
  assert.ok(!isZoneName('src\\web'))
  assert.ok(!isZoneName('*'))
  assert.ok(!isZoneName(''))
  assert.ok(!isZoneName(' frontend'))
  assert.ok(!isZoneName('.'))
  assert.ok(!isZoneName('..'))
})

test('the hash covers content only: field order, array order and CRLF cannot change it (R4)', () => {
  const a = roleOf()
  // 同样的内容，字段顺序、数组顺序、换行符全都不同
  const b = roleOf({
    capability: {
      readZones: '*',
      writeZones: ['frontend'],
      toolPolicy: { deny: ['shell'], allow: ['edit', 'read'] },
      skills: [],
    },
  })
  const c = roleOf({
    profile: {
      instructions: '你负责 Web 前端。\n先读现有组件，再动手。',
      purpose: '把界面做到能交付',
      name: '前端专家',
    },
  })
  const d = roleOf({
    profile: {
      name: '前端专家',
      purpose: '把界面做到能交付',
      instructions: '你负责 Web 前端。\r\n先读现有组件，再动手。',
    },
  })

  assert.equal(contentHashOf(a), contentHashOf(b), 'array order must not matter')
  assert.equal(contentHashOf(a), contentHashOf(c), 'key order must not matter')
  assert.equal(contentHashOf(a), contentHashOf(d), 'CRLF vs LF must not matter across machines')
})

test('the hash ignores meta and scope, so a copy still equals its baseline (R6)', () => {
  const role = roleOf()
  const copied = /** @type {any} */ (copyFromRole(role, { id: 'code-front', scope: 'global', at: 9_000 })).value

  assert.equal(contentHashOf(copied), contentHashOf(role), 'same content, same hash, different scope')

  const archived = /** @type {any} */ (archiveRole(role, { at: 5_000 })).value
  assert.equal(contentHashOf(archived), contentHashOf(role), 'archiving is lifecycle, not content')
})

test('changing content changes the hash, and only content does (R4)', () => {
  const role = roleOf()
  const base = contentHashOf(role)

  const purpose = /** @type {any} */ (updateRole(role, { profile: { purpose: '换一个目标' } }, { at: 2_000, actor: 'u1', summary: '改目标' })).value
  assert.notEqual(contentHashOf(purpose), base)

  const zone = /** @type {any} */ (updateRole(role, { capability: { writeZones: ['frontend', 'docs'] } }, { at: 2_000, actor: 'u1', summary: '加一区' })).value
  assert.notEqual(contentHashOf(zone), base)

  const tool = /** @type {any} */ (updateRole(role, { capability: { toolPolicy: { allow: ['read'] } } }, { at: 2_000, actor: 'u1', summary: '收工具' })).value
  assert.notEqual(contentHashOf(tool), base)
})

test('an update that changes nothing bumps nothing: no version, no history, no write', () => {
  const role = roleOf()
  const result = updateRole(role, { profile: { name: '前端专家' } }, { at: 2_000, actor: 'u1', summary: '假改动' })
  assert.equal(result.ok, true)
  assert.equal(/** @type {any} */ (result).value.changed, false)
  assert.equal(/** @type {any} */ (result).value.value.meta.version, 1)
  assert.deepEqual(/** @type {any} */ (result).value.value.meta.history, [])
})

test('a real update appends one history entry that carries the new hash (R7)', () => {
  const role = roleOf()
  const result = updateRole(role, { profile: { purpose: '把界面做到能验收' } }, { at: 2_000, actor: 'u1', summary: '提高验收标准' })
  const next = /** @type {any} */ (result).value.value

  assert.equal(next.meta.version, 2)
  assert.equal(next.meta.updatedAt, 2_000)
  assert.equal(next.meta.history.length, 1)
  assert.deepEqual(next.meta.history[0], {
    revision: 2,
    at: 2_000,
    actor: 'u1',
    contentHash: contentHashOf(next),
    summary: '提高验收标准',
  })
  // 旧版本本身不变
  assert.equal(role.meta.version, 1)
})

test('an update without a summary is refused: history that cannot be read is not history', () => {
  const role = roleOf()
  const result = updateRole(role, { profile: { purpose: 'x' } }, { at: 2_000, actor: 'u1', summary: '  ' })
  assert.equal(result.ok, false)
  assert.equal(/** @type {any} */ (result).error.code, 'INVALID_PAYLOAD')
})

test(`history keeps the newest ${ROLE_HISTORY_LIMIT} entries and drops the oldest`, () => {
  let role = roleOf()
  for (let i = 0; i < ROLE_HISTORY_LIMIT + 10; i += 1) {
    const result = updateRole(role, { profile: { purpose: `目标 ${i}` } }, { at: 2_000 + i, actor: 'u1', summary: `第 ${i} 次` })
    role = /** @type {any} */ (result).value.value
  }
  assert.equal(role.meta.history.length, ROLE_HISTORY_LIMIT)
  // 留下的必须是最近的：最后一条是最后一次改
  assert.equal(role.meta.history.at(-1)?.summary, `第 ${ROLE_HISTORY_LIMIT + 9} 次`)
  // 版本号照样一路涨，不因为裁剪而回退
  assert.equal(role.meta.version, ROLE_HISTORY_LIMIT + 11)
})

test('archiving is idempotent and does not touch version or hash', () => {
  const role = roleOf()
  const once = /** @type {any} */ (archiveRole(role, { at: 3_000 })).value
  assert.equal(isArchived(once), true)
  assert.equal(once.meta.archivedAt, 3_000)
  assert.equal(once.meta.version, 1)
  assert.equal(once.meta.contentHash, contentHashOf(role))

  const twice = /** @type {any} */ (archiveRole(once, { at: 4_000 })).value
  assert.equal(twice.meta.archivedAt, 3_000, 'the first archive time is the truth')
})

test('a copy keeps the content, records its origin, and starts its own history (R6)', () => {
  const source = roleOf({ scope: 'global' })
  const copied = copyFromRole(source, { id: 'code-front-local', scope: 'project', at: 9_000 })

  assert.equal(copied.ok, true)
  const copy = /** @type {any} */ (copied).value
  assert.equal(copy.id, 'code-front-local')
  assert.equal(copy.scope, 'project')
  assert.equal(copy.meta.version, 1)
  assert.deepEqual(copy.meta.history, [])
  assert.equal(copy.meta.origin.scope, 'global')
  assert.equal(copy.meta.origin.id, 'code-front')
  assert.equal(copy.meta.origin.initialHash, contentHashOf(source))

  // 两份记录：改副本不动原件
  const edited = /** @type {any} */ (
    updateRole(copy, { profile: { purpose: '本地改造版' } }, { at: 10_000, actor: 'u1', summary: '本地调整' })
  ).value
  assert.equal(contentHashOf(source), copy.meta.origin.initialHash)
  assert.notEqual(contentHashOf(edited), copy.meta.origin.initialHash, 'the drift is exactly what initialHash is for')
  assert.equal(source.profile.purpose, '把界面做到能交付')
})

test('references are counted per team definition, with counts (R5)', () => {
  const teamDefs = [
    { id: 'web-squad', slots: [{ roleId: 'code-front', count: 2 }, { roleId: 'code-back' }] },
    { id: 'docs-squad', slots: [{ roleId: 'code-front' }] },
    { id: 'empty-squad', slots: [] },
  ]
  assert.deepEqual(referencesOf('code-front', teamDefs), [
    { teamDefId: 'web-squad', count: 2 },
    { teamDefId: 'docs-squad', count: 1 },
  ])
  assert.deepEqual(referencesOf('nobody', teamDefs), [])
})

test('deleting a referenced role is ROLE_IN_USE, and the message names the culprits', () => {
  const teamDefs = [{ id: 'web-squad', slots: [{ roleId: 'code-front', count: 2 }] }]
  const result = assertDeletable('code-front', teamDefs)
  assert.equal(result.ok, false)
  assert.equal(/** @type {any} */ (result).error.code, 'ROLE_IN_USE')
  assert.match(/** @type {any} */ (result).error.message, /web-squad \(x2\)/)
  assert.match(/** @type {any} */ (result).error.message, /archive it instead/)

  assert.deepEqual(assertDeletable('code-front', []), { ok: true })
})

test('a hand-edited file is detectable: the stored hash is a cache, the function is the truth', () => {
  const role = roleOf()
  const tampered = { ...role, profile: { ...role.profile, purpose: '偷偷改了' } }
  assert.equal(hashDrift(role), false)
  assert.equal(hashDrift(tampered), true)
  // 但仍然是一个"形状合法"的定义 —— 形状校验不负责判断内容是否被改过
  assert.deepEqual(validateRole(tampered), { ok: true })
})

test('validation rejects a role id that is not kebab-case', () => {
  const role = roleOf()
  const result = validateRole({ ...role, id: 'Code-Front' })
  assert.equal(result.ok, false)
  assert.equal(/** @type {any} */ (result).error.code, 'INVALID_PAYLOAD')
})
import test from 'node:test'
import assert from 'node:assert/strict'

import { createRoleRepository } from '../../src/app/role-store.js'
import { contentHashOf } from '../../src/domain/role.js'
import { resolveWriteSet } from '../../src/domain/writeset.js'
import { MemoryDefinitionStore } from '../fakes/ports.js'

/** @param {Record<string, unknown>} [seed] */
function repoWith(seed) {
  const definitions = new MemoryDefinitionStore()
  const repo = createRoleRepository(definitions)
  return { definitions, repo, seed }
}

const frontRole = {
  id: 'code-front',
  scope: 'project',
  profile: { name: '前端专家', purpose: '把界面做到能交付', instructions: '你负责 Web 前端。' },
  capability: {
    toolPolicy: { allow: ['read', 'edit'], deny: ['shell'] },
    writeZones: ['frontend'],
  },
  at: 1_000,
}

test('create writes exactly one file at roles/<id>.json', async () => {
  const { definitions, repo } = repoWith()
  const result = await repo.create(frontRole)
  assert.equal(result.ok, true)

  assert.equal(definitions.writes, 1)
  assert.deepEqual(await definitions.list('roles'), ['code-front.json'])
})

test('list returns sorted ids and ignores names that could never be addressed', async () => {
  const { definitions, repo } = repoWith()
  await repo.create(frontRole)
  await repo.create({ ...frontRole, id: 'code-back' })
  // 一个不合规的文件名（大写 + 空格）：拼路径时会被 id 校验挡住，列出来就是一行点开报错
  await definitions.write('roles/Bad Name.json', {})
  await definitions.write('roles/notes.txt', 'x')

  assert.deepEqual(/** @type {any} */ (await repo.list()).value, ['code-back', 'code-front'])
})

test('reading a role that is not there is NOT_FOUND, not an empty role', async () => {
  const { repo } = repoWith()
  const result = await repo.read('code-front')
  assert.equal(result.ok, false)
  assert.equal(/** @type {any} */ (result).error.code, 'NOT_FOUND')
})

test('a broken file on disk is MANIFEST_INVALID, and a bad id is INVALID_PAYLOAD', async () => {
  const { definitions, repo } = repoWith()
  await definitions.write('roles/code-front.json', { id: 'code-front' })
  const broken = await repo.read('code-front')
  assert.equal(/** @type {any} */ (broken).error.code, 'MANIFEST_INVALID')
  assert.match(/** @type {any} */ (broken).error.message, /roles\/code-front\.json/)

  const badId = await repo.read('../escape')
  assert.equal(/** @type {any} */ (badId).error.code, 'INVALID_PAYLOAD')
})

test('write re-stamps the hash, so the cached value can never drift from the content', async () => {
  const { definitions, repo } = repoWith()
  const created = /** @type {any} */ (await repo.create(frontRole)).value.role

  // 有人手工改了文件内容却没改 hash（定义进 git，这件事一定会发生）
  await definitions.write('roles/code-front.json', {
    ...created,
    profile: { ...created.profile, purpose: '偷偷改了' },
  })

  const read = /** @type {any} */ (await repo.read('code-front')).value
  assert.notEqual(read.meta.contentHash, contentHashOf(read), 'the file lies')

  const rewritten = /** @type {any} */ (await repo.write(read)).value
  assert.equal(rewritten.meta.contentHash, contentHashOf(rewritten), 'a write repairs the cache')
})

test('update with no content change does not touch the file', async () => {
  const { definitions, repo } = repoWith()
  await repo.create(frontRole)
  const before = definitions.writes

  const result = await repo.update('code-front', { profile: { name: '前端专家' } }, { at: 2_000, actor: 'u1', summary: '假改动' })
  assert.equal(/** @type {any} */ (result).value.changed, false)
  assert.equal(definitions.writes, before, 'no write, no new mtime, no history noise')
})

test('a real update writes once and appends history', async () => {
  const { definitions, repo } = repoWith()
  await repo.create(frontRole)
  const before = definitions.writes

  const result = await repo.update('code-front', { profile: { purpose: '把界面做到能验收' } }, { at: 2_000, actor: 'u1', summary: '提高验收标准' })
  const role = /** @type {any} */ (result).value.role

  assert.equal(definitions.writes, before + 1)
  assert.equal(role.meta.version, 2)
  assert.equal(role.meta.history.length, 1)
  assert.equal(role.meta.contentHash, contentHashOf(role))
})

test('deleting a role a team definition still uses is refused, and nothing is removed', async () => {
  const { definitions, repo } = repoWith()
  await repo.create(frontRole)
  await definitions.write('teams/web-squad.json', { id: 'web-squad', slots: [{ roleId: 'code-front', count: 1 }] })

  const result = await repo.remove('code-front')
  assert.equal(result.ok, false)
  assert.equal(/** @type {any} */ (result).error.code, 'ROLE_IN_USE')
  assert.match(/** @type {any} */ (result).error.message, /web-squad/)
  assert.deepEqual(await definitions.list('roles'), ['code-front.json'], 'the file is still there')
})

test('an unreadable team definition blocks deletion instead of guessing (fail closed)', async () => {
  const { definitions, repo } = repoWith()
  await repo.create(frontRole)
  // 一个没有 slots 的队形文件：引用无从判断
  await definitions.write('teams/broken.json', { id: 'broken' })

  const result = await repo.remove('code-front')
  assert.equal(result.ok, false)
  assert.equal(/** @type {any} */ (result).error.code, 'MANIFEST_INVALID')
  assert.match(/** @type {any} */ (result).error.message, /cannot be counted/)
  assert.deepEqual(await definitions.list('roles'), ['code-front.json'])
})

test('an unreferenced role is removed', async () => {
  const { definitions, repo } = repoWith()
  await repo.create(frontRole)
  await definitions.write('teams/other.json', { id: 'other', slots: [{ roleId: 'code-back' }] })

  assert.deepEqual(await repo.remove('code-front'), { ok: true, value: undefined })
  assert.deepEqual(await definitions.list('roles'), [])
})

test('archiving is allowed even while a team definition references the role (R5)', async () => {
  const { definitions, repo } = repoWith()
  await repo.create(frontRole)
  await definitions.write('teams/web-squad.json', { id: 'web-squad', slots: [{ roleId: 'code-front' }] })

  const archived = await repo.archive('code-front', { at: 9_000 })
  assert.equal(archived.ok, true)
  assert.equal(/** @type {any} */ (archived).value.meta.archivedAt, 9_000)
  // 归档不改内容：hash 与版本都不动
  assert.equal(/** @type {any} */ (archived).value.meta.version, 1)
  assert.equal(/** @type {any} */ (archived).value.meta.contentHash, contentHashOf(/** @type {any} */ (archived).value))
})

test('ACCEPTANCE: the same role copies into a second project that has never heard of its zones', async () => {
  // 全局库：角色是 global 作用域（F4 的真实形状：全局角色 → 项目副本）
  const globalStore = new MemoryDefinitionStore()
  const globalRepo = createRoleRepository(globalStore)
  const inA = /** @type {any} */ (await globalRepo.create({ ...frontRole, scope: 'global' })).value.role

  // 项目 B：zonemap 里根本没有 frontend（它的前端目录叫 app/web）
  const projectB = new MemoryDefinitionStore()
  const repoB = createRoleRepository(projectB)
  // 源头由调用方读好递进来（全局库是另一个 store）
  const copied = await repoB.copy(inA, { id: 'code-front', scope: 'project', at: 5_000 })

  assert.equal(copied.ok, true, 'copying must not depend on the source library, its zones, or its files')
  const inB = /** @type {any} */ (copied).value.role

  // 内容逐字相同，所以 hash 相同 —— 作用域不同也不影响，这正是 R6 需要的
  assert.equal(contentHashOf(inB), contentHashOf(inA))
  assert.notEqual(inB.scope, inA.scope, 'the copy is a different record with a different scope')
  assert.deepEqual(inB.profile, inA.profile)
  assert.deepEqual(inB.capability, inA.capability)
  assert.equal(inB.meta.origin.initialHash, contentHashOf(inA))

  // 而"这些 zone 在 B 项目里不存在"这件事，只会在**聘任**那一刻才暴露（R2）
  const zoneMapB = { zones: { web: ['app/web/**'] }, revision: 1 }
  const resolved = resolveWriteSet(inB.capability.writeZones, zoneMapB)
  assert.equal(resolved.ok, false)
  assert.equal(/** @type {any} */ (resolved).error.code, 'ZONE_UNRESOLVED')
  assert.match(/** @type {any} */ (resolved).error.message, /frontend/)
})

test('copying onto an existing id is ALREADY_EXISTS and leaves the original alone', async () => {
  const { definitions, repo } = repoWith()
  const original = /** @type {any} */ (await repo.create(frontRole)).value.role
  const before = definitions.writes

  const result = await repo.copy(original, { id: 'code-front', scope: 'project', at: 5_000 })
  assert.equal(result.ok, false)
  assert.equal(/** @type {any} */ (result).error.code, 'ALREADY_EXISTS')
  assert.equal(definitions.writes, before, 'nothing overwrote it: its history would have been erased')

  const still = /** @type {any} */ (await repo.read('code-front')).value
  assert.deepEqual(still.meta.history, original.meta.history)
})

test('copying under an unusable target id is INVALID_PAYLOAD and writes nothing', async () => {
  const { definitions, repo } = repoWith()
  const source = /** @type {any} */ (await repo.create(frontRole)).value.role
  const before = definitions.writes

  const result = await repo.copy(source, { id: '../escape', scope: 'project', at: 5_000 })
  assert.equal(result.ok, false)
  assert.equal(/** @type {any} */ (result).error.code, 'INVALID_PAYLOAD')
  assert.equal(definitions.writes, before)
})
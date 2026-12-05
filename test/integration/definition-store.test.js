import test from 'node:test'
import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { createDefinitionStore, resolveInside } from '../../src/adapters/definition-store.js'
import { createRoleRepository } from '../../src/app/role-store.js'
import { contentHashOf } from '../../src/domain/role.js'
import { listTmpFiles } from '../../src/adapters/atomic.js'

/** @returns {Promise<string>} */
async function tempRoot() {
  return fs.mkdtemp(join(tmpdir(), 'myteam-defs-'))
}

const frontRole = {
  id: 'code-front',
  scope: 'project',
  profile: { name: '前端专家', purpose: '把界面做到能交付', instructions: '你负责 Web 前端。' },
  capability: { toolPolicy: { allow: ['read'], deny: [] }, writeZones: ['frontend'] },
  at: 1_000,
}

test('write then read round-trips through real files, and leaves no temp file', async () => {
  const root = await tempRoot()
  const store = createDefinitionStore(root)

  await store.write('roles/code-front.json', { id: 'code-front' })
  assert.deepEqual(await store.read('roles/code-front.json'), { id: 'code-front' })
  assert.deepEqual(await listTmpFiles(join(root, 'roles')), [])
})

test('the file really lands on disk, in the layout section 3.3 declares', async () => {
  const root = await tempRoot()
  const repo = createRoleRepository(createDefinitionStore(root))

  const result = await repo.create(frontRole)
  assert.equal(result.ok, true)

  const onDisk = JSON.parse(await fs.readFile(join(root, 'roles', 'code-front.json'), 'utf8'))
  assert.equal(onDisk.id, 'code-front')
  assert.equal(onDisk.meta.contentHash, contentHashOf(/** @type {any} */ (onDisk)))
})

test('ACCEPTANCE ON DISK: a role copies into a second project directory', async () => {
  const rootA = await tempRoot()
  const rootB = await tempRoot()
  const repoA = createRoleRepository(createDefinitionStore(rootA))
  const repoB = createRoleRepository(createDefinitionStore(rootB))

  const inA = /** @type {any} */ (await repoA.create({ ...frontRole, scope: 'global' })).value.role
  const copied = await repoB.copy(inA, { id: 'code-front', scope: 'project', at: 5_000 })
  assert.equal(copied.ok, true)

  // 两个真实目录里各有一份，内容相同、作用域不同
  const fileA = JSON.parse(await fs.readFile(join(rootA, 'roles', 'code-front.json'), 'utf8'))
  const fileB = JSON.parse(await fs.readFile(join(rootB, 'roles', 'code-front.json'), 'utf8'))
  assert.equal(contentHashOf(fileA), contentHashOf(fileB))
  assert.equal(fileA.scope, 'global')
  assert.equal(fileB.scope, 'project')
  assert.equal(fileB.meta.origin.initialHash, contentHashOf(fileA))
})

test('list is shallow and only reports json files', async () => {
  const root = await tempRoot()
  const store = createDefinitionStore(root)
  await store.write('roles/a.json', {})
  await store.write('roles/b.json', {})
  await store.write('roles/nested/c.json', {})
  await fs.writeFile(join(root, 'roles', 'notes.txt'), 'x', 'utf8')

  assert.deepEqual(await store.list('roles'), ['a.json', 'b.json'])
  assert.deepEqual(await store.list('nothing-here'), [])
})

test('a path that climbs out of the project is refused (the store only promises atomicity)', async () => {
  const root = await tempRoot()
  const store = createDefinitionStore(root)

  for (const bad of ['../escape.json', 'roles/../../escape.json']) {
    await assert.rejects(
      () => store.write(bad, {}),
      (error) => /** @type {any} */ (error).code === 'INVALID_PAYLOAD',
    )
  }
  assert.throws(() => resolveInside(root, 'C:\\Windows\\x.json'), /must be relative/)
  assert.throws(() => resolveInside(root, '/etc/passwd'), /must be relative/)
  assert.throws(() => resolveInside(root, ''), /non-empty/)
})

test('reading a missing file surfaces ENOENT so callers can tell it apart', async () => {
  const root = await tempRoot()
  const store = createDefinitionStore(root)
  await assert.rejects(
    () => store.read('roles/none.json'),
    (error) => /** @type {any} */ (error).code === 'ENOENT',
  )
})

test('remove reports whether it actually removed something', async () => {
  const root = await tempRoot()
  const store = createDefinitionStore(root)
  await store.write('roles/a.json', {})

  assert.equal(await store.remove('roles/a.json'), true)
  assert.equal(await store.remove('roles/a.json'), false)
})

test('writing through the repository leaves the directory clean of temp files', async () => {
  const root = await tempRoot()
  const store = createDefinitionStore(root)
  const repo = createRoleRepository(store)

  await repo.create(frontRole)
  await repo.update('code-front', { profile: { purpose: '换目标' } }, { at: 2_000, actor: 'u1', summary: '改目标' })

  assert.deepEqual(await listTmpFiles(join(root, 'roles')), [])
  const onDisk = JSON.parse(await fs.readFile(join(root, 'roles', 'code-front.json'), 'utf8'))
  assert.equal(onDisk.meta.version, 2)
  assert.equal(onDisk.meta.history.length, 1)
})
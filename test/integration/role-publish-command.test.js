import test from 'node:test'
import assert from 'node:assert/strict'

import { createRolePublishCommand } from '../../src/app/role-publish-command.js'
import { createRoleRepository } from '../../src/app/role-store.js'
import { contentHashOf } from '../../src/domain/role.js'

function role(id, overrides = {}) {
  return {
    id,
    scope: 'project',
    profile: { name: `${id} 名`, purpose: '干活的', instructions: '你负责一块。' },
    capability: { toolPolicy: { allow: ['read'], deny: [] }, writeZones: ['frontend'], readZones: '*', skills: [] },
    meta: { version: 3, history: [], createdAt: 1, updatedAt: 2 },
    ...overrides,
  }
}

/** 用真的 role-store（含 validateRole 与 hash 盖章）+ 假文件层，避免"假仓库放过了真校验" */
function definitionsOf(files) {
  return {
    async read(relPath) {
      if (!files.has(relPath)) {
        const error = new Error(`ENOENT: no such file ${relPath}`)
        error.code = 'ENOENT'
        throw error
      }
      return structuredClone(files.get(relPath))
    },
    async list(dir) {
      return [...files.keys()]
        .filter((key) => key.startsWith(`${dir}/`))
        .map((key) => key.slice(dir.length + 1))
        .sort()
    },
    async write(relPath, value) {
      files.set(relPath, structuredClone(value))
    },
    async remove(relPath) {
      return files.delete(relPath)
    },
  }
}

function repoFiles(roles) {
  const files = new Map()
  for (const [id, value] of Object.entries(roles)) {
    const stamped = structuredClone(value)
    if (!stamped.meta.contentHash) stamped.meta.contentHash = contentHashOf(stamped)
    files.set(`roles/${id}.json`, stamped)
  }
  return files
}

function setup({ project = {}, global = {}, root = '/repo' } = {}) {
  const projectFiles = repoFiles(project)
  const globalFiles = repoFiles(global)
  let writes = 0
  const globalDefinitions = definitionsOf(globalFiles)
  const originalWrite = globalDefinitions.write
  globalDefinitions.write = async (relPath, value) => {
    writes += 1
    return originalWrite(relPath, value)
  }
  const projectRepo = createRoleRepository(definitionsOf(projectFiles))
  const globalRepo = createRoleRepository(globalDefinitions)
  const command = createRolePublishCommand({
    runtime: {
      rolesFor(candidate) {
        return candidate === '/global' ? globalRepo : projectRepo
      },
    },
    async rootOf() {
      return root
    },
    globalRootOf: () => '/global',
  })
  return { command, globalFiles, writes: () => writes }
}

test('publishing copies the role into the global library as scope=global, version 1', async () => {
  const s = setup({ project: { 'code-front': role('code-front') } })
  const result = await s.command('{"roleId":"code-front"}', 's-1')

  assert.equal(result.kind, 'success', result.text)
  const published = s.globalFiles.get('roles/code-front.json')
  assert.equal(published.scope, 'global')
  assert.equal(published.meta.version, 1)
  assert.deepEqual(published.meta.history, [])
  assert.match(published.meta.contentHash, /^sha256:[0-9a-f]{64}$/)
  assert.equal(s.writes(), 1)
})

test('publishing the same content again does not rewrite the file', async () => {
  const s = setup({ project: { 'code-front': role('code-front') } })
  await s.command('{"roleId":"code-front"}', 's-1')
  const again = await s.command('{"roleId":"code-front"}', 's-1')

  assert.equal(again.kind, 'success', again.text)
  assert.match(again.text, /已经发布过/)
  assert.equal(s.writes(), 1, 'no second write')
})

test('the same id with different content is refused instead of overwritten', async () => {
  const existing = role('code-front', { scope: 'global' })
  const changed = role('code-front', {
    profile: { name: '另一个前端', purpose: '改了内容', instructions: '不一样。' },
  })
  const s = setup({ project: { 'code-front': changed }, global: { 'code-front': existing } })
  const result = await s.command('{"roleId":"code-front"}', 's-1')

  assert.equal(result.kind, 'error')
  assert.match(result.text, /不会覆盖/)
  assert.equal(s.writes(), 0)
})

test('a missing argument, a missing project role and a missing root each say what is wrong', async () => {
  const s = setup({ project: {} })
  assert.equal((await s.command('', 's-1')).kind, 'error')
  assert.equal((await s.command('{"roleId":42}', 's-1')).kind, 'error')

  const missing = await s.command('{"roleId":"nope"}', 's-1')
  assert.equal(missing.kind, 'error')
  assert.match(missing.text, /没有角色/)

  const rootless = setup({ project: { 'code-front': role('code-front') }, root: null })
  const noRoot = await rootless.command('{"roleId":"code-front"}', 's-1')
  assert.equal(noRoot.kind, 'error')
  assert.match(noRoot.text, /工作目录/)
})
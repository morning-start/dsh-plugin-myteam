import test from 'node:test'
import assert from 'node:assert/strict'

import { createGlobalRoleUpdateCommand } from '../../src/app/global-role-update-command.js'
import { createRoleRepository } from '../../src/app/role-store.js'
import { contentHashOf } from '../../src/domain/role.js'

function role(id, overrides = {}) {
  return {
    id,
    scope: 'global',
    profile: { name: `${id} 名`, purpose: '干活的', instructions: '你负责一块。' },
    capability: { toolPolicy: { allow: ['read'], deny: [] }, writeZones: ['frontend'], readZones: '*', skills: [] },
    meta: { version: 1, history: [], createdAt: 1, updatedAt: 2 },
    ...overrides,
  }
}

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

function setup({ global = {} } = {}) {
  const files = new Map()
  for (const [id, value] of Object.entries(global)) {
    const stamped = structuredClone(value)
    stamped.meta.contentHash = contentHashOf(stamped)
    files.set(`roles/${id}.json`, stamped)
  }
  const repository = createRoleRepository(definitionsOf(files))
  const command = createGlobalRoleUpdateCommand({
    runtime: { rolesFor: () => repository },
    globalRootOf: () => '/global',
  })
  return { command, files }
}

test('a change bumps the version and appends one history entry', async () => {
  const s = setup({ global: { 'code-front': role('code-front') } })
  const result = await s.command(
    JSON.stringify({
      roleId: 'code-front',
      summary: '补上 grep',
      patch: { capability: { toolPolicy: { allow: ['read', 'grep'] } } },
    }),
  )

  assert.equal(result.kind, 'success', result.text)
  const stored = s.files.get('roles/code-front.json')
  assert.equal(stored.meta.version, 2)
  assert.equal(stored.meta.history.length, 1)
  assert.equal(stored.meta.history[0].summary, '补上 grep')
  assert.equal(stored.meta.history[0].actor, 'human')
  assert.deepEqual(stored.capability.toolPolicy.allow, ['read', 'grep'])
  assert.equal(stored.capability.writeZones[0], 'frontend', '未提到的字段保持不变')
})

test('a patch that changes nothing writes nothing and does not bump the version', async () => {
  const s = setup({ global: { 'code-front': role('code-front') } })
  const before = s.files.get('roles/code-front.json')
  const result = await s.command(
    JSON.stringify({ roleId: 'code-front', summary: '只是写了同样的内容', patch: { profile: { purpose: '干活的' } } }),
  )

  assert.equal(result.kind, 'success', result.text)
  assert.match(result.text, /没有变化/)
  assert.deepEqual(s.files.get('roles/code-front.json'), before)
})

test('a missing role, a missing summary and bad arguments are refused with reasons', async () => {
  const s = setup({ global: {} })

  const missingSummary = await s.command(JSON.stringify({ roleId: 'x', patch: {} }))
  assert.equal(missingSummary.kind, 'error')
  assert.match(missingSummary.text, /summary/)

  const missing = await s.command(JSON.stringify({ roleId: 'nope', summary: '改', patch: {} }))
  assert.equal(missing.kind, 'error')
  assert.match(missing.text, /先用 \/myteam_role_publish/)

  const bare = await s.command('')
  assert.equal(bare.kind, 'error')
  const notJson = await s.command('{nope}')
  assert.equal(notJson.kind, 'error')
  const noPatch = await s.command(JSON.stringify({ roleId: 'x', summary: '改' }))
  assert.equal(noPatch.kind, 'error')
  assert.match(noPatch.text, /patch/)
})
test('a built-in role is read-only until it is copied to a user version', async () => {
  const s = setup({
    global: {
      product: role('product', { meta: { version: 1, history: [], createdAt: 1, updatedAt: 2, builtin: true } }),
    },
  })
  const result = await s.command(JSON.stringify({ roleId: 'product', summary: '想改', patch: { profile: { name: '改个名' } } }))
  assert.equal(result.kind, 'error')
  assert.match(result.text, /内置角色/)
  assert.equal(s.files.get('roles/product.json').profile.name, 'product 名')
})

import test from 'node:test'
import assert from 'node:assert/strict'

import { seedBuiltinDefinitions } from '../../src/app/builtin-seeding.js'

function repo(store) {
  const calls = []
  return {
    calls,
    async read(id) {
      if (!store.has(id)) return { ok: false, error: { code: 'NOT_FOUND', message: `${id} missing` } }
      return { ok: true, value: structuredClone(store.get(id)) }
    },
    async write(value) {
      calls.push(value.id)
      store.set(value.id, structuredClone(value))
      return { ok: true, value: structuredClone(value) }
    },
  }
}

const builtinRole = (id, name = `${id} 名`) => ({
  id,
  scope: 'global',
  profile: { name, purpose: 'p', instructions: 'i' },
  capability: { toolPolicy: { allow: ['read'], deny: [] }, writeZones: [], readZones: '*', skills: [] },
  meta: { version: 1, contentHash: 'sha256:' + '0'.repeat(64), history: [], createdAt: 0, updatedAt: 0, builtin: true },
})

test('a missing built-in definition is written into the global library', async () => {
  const store = new Map()
  const role = repo(store)
  const result = await seedBuiltinDefinitions({
    builtin: { role: [builtinRole('product')], blueprint: [], workflow: [] },
    repositories: { role, blueprint: repo(new Map()), workflow: repo(new Map()) },
  })

  assert.deepEqual(result.written, ['role:product'])
  assert.equal(store.has('product'), true)
  assert.deepEqual(role.calls, ['product'])
})

test('an unchanged built-in definition is not rewritten on every start', async () => {
  const store = new Map([['product', builtinRole('product')]])
  const role = repo(store)
  const result = await seedBuiltinDefinitions({
    builtin: { role: [builtinRole('product')], blueprint: [], workflow: [] },
    repositories: { role, blueprint: repo(new Map()), workflow: repo(new Map()) },
  })

  assert.deepEqual(result.skipped, ['role:product'])
  assert.deepEqual(role.calls, [])
})

test('a changed built-in definition is upgraded (the plugin is the source for its IDs)', async () => {
  const store = new Map([['product', builtinRole('product', '旧名字')]])
  const role = repo(store)
  const result = await seedBuiltinDefinitions({
    builtin: { role: [builtinRole('product', '新名字')], blueprint: [], workflow: [] },
    repositories: { role, blueprint: repo(new Map()), workflow: repo(new Map()) },
  })

  assert.deepEqual(result.upgraded, ['role:product'])
  assert.equal(store.get('product').profile.name, '新名字')
})

test('a user-owned definition with the same id is never overwritten', async () => {
  const userOwned = builtinRole('product')
  delete userOwned.meta.builtin
  const store = new Map([['product', userOwned]])
  const role = repo(store)
  const result = await seedBuiltinDefinitions({
    builtin: { role: [builtinRole('product', '新名字')], blueprint: [], workflow: [] },
    repositories: { role, blueprint: repo(new Map()), workflow: repo(new Map()) },
  })

  assert.deepEqual(result.conflicts, ['role:product'])
  assert.equal(store.get('product').meta.builtin, undefined)
  assert.deepEqual(role.calls, [])
})
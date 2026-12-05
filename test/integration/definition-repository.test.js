import test from 'node:test'
import assert from 'node:assert/strict'

import { createDefinitionRepository } from '../../src/app/definition-repository.js'
import { blueprintHashOf, validateBlueprint } from '../../src/domain/blueprint.js'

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
      return [...files.keys()].filter((key) => key.startsWith(`${dir}/`)).map((key) => key.slice(dir.length + 1))
    },
    async write(relPath, value) {
      files.set(relPath, structuredClone(value))
    },
    async remove(relPath) {
      return files.delete(relPath)
    },
  }
}

function blueprint(id, overrides = {}) {
  return {
    id,
    name: `${id} 名`,
    origin: 'user',
    purpose: '干活的',
    roster: [{ roleId: 'implementer', count: 1 }],
    workflowId: null,
    meta: { version: 1, history: [], createdAt: 1, updatedAt: 1 },
    ...overrides,
  }
}

function setup(seed = {}) {
  const files = new Map()
  for (const [id, value] of Object.entries(seed)) files.set(`blueprints/${id}.json`, value)
  const repository = createDefinitionRepository({
    definitions: definitionsOf(files),
    dir: 'blueprints',
    validate: validateBlueprint,
    hashOf: blueprintHashOf,
    label: 'blueprint',
  })
  return { repository, files }
}

test('write computes the hash before validating, so callers do not have to', async () => {
  const s = setup()
  const written = await s.repository.write(blueprint('settlement-trio'))

  assert.equal(written.ok, true, JSON.stringify(written))
  assert.match(written.value.meta.contentHash, /^sha256:[0-9a-f]{64}$/)
  assert.equal(written.value.meta.contentHash, blueprintHashOf(blueprint('settlement-trio')))
  assert.equal(s.files.get('blueprints/settlement-trio.json').meta.contentHash, written.value.meta.contentHash)
})

test('read returns the file, and a missing one is NOT_FOUND rather than an empty object', async () => {
  const s = setup()
  await s.repository.write(blueprint('settlement-trio'))

  const found = await s.repository.read('settlement-trio')
  assert.equal(found.ok, true)
  assert.equal(found.value.id, 'settlement-trio')

  const missing = await s.repository.read('nope')
  assert.equal(missing.ok, false)
  assert.equal(missing.error.code, 'NOT_FOUND')
})

test('a malformed file is reported with its path, and nothing is guessed', async () => {
  const s = setup()
  s.files.set('blueprints/broken.json', blueprint('broken', { roster: [] }))

  const result = await s.repository.read('broken')
  assert.equal(result.ok, false)
  assert.match(result.error.message, /blueprints\/broken\.json/)
  assert.match(result.error.message, /roster/)
})

test('list skips temp files and names that are not ids, and sorts', async () => {
  const s = setup()
  await s.repository.write(blueprint('zeta'))
  await s.repository.write(blueprint('alpha'))
  s.files.set('blueprints/.abc.tmp', {})
  s.files.set('blueprints/Not An Id.json', {})

  const listed = await s.repository.list()
  assert.equal(listed.ok, true)
  assert.deepEqual(listed.value, ['alpha', 'zeta'])
})
import test from 'node:test'
import assert from 'node:assert/strict'

import { createDefinitionRepository } from '../../src/app/definition-repository.js'
import { createDefinitionSaveCommand } from '../../src/app/global-definition-save-command.js'
import { blueprintHashOf, updateBlueprint, validateBlueprint } from '../../src/domain/blueprint.js'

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
  const command = createDefinitionSaveCommand({
    repository,
    kind: 'blueprint',
    update: updateBlueprint,
    baseOf: (id, draft) => ({
      id,
      origin: 'user',
      name: draft.name,
      purpose: draft.purpose,
      roster: draft.roster ?? [],
      workflowId: draft.workflowId ?? null,
      defaults: draft.defaults,
      meta: draft.meta,
    }),
    commandName: '/myteam_blueprint_save',
  })
  return { command, files }
}

const draft = {
  name: '结算改造三人组',
  purpose: '一个实现者主改、一个审查者把关。',
  roster: [{ roleId: 'code-front', count: 2 }],
  workflowId: null,
  defaults: { concurrency: 2, boardColumns: ['planned', 'running', 'done'], laneBy: 'member', gates: ['command'] },
}

test('a new blueprint is created as origin=user, version 1, with a real hash', async () => {
  const s = setup()
  const result = await s.command(JSON.stringify({ id: 'settlement-trio', summary: '初版', draft }))

  assert.equal(result.kind, 'success', result.text)
  const stored = s.files.get('blueprints/settlement-trio.json')
  assert.equal(stored.origin, 'user')
  assert.equal(stored.meta.version, 1)
  assert.match(stored.meta.contentHash, /^sha256:[0-9a-f]{64}$/)
})

test('an edit bumps the version and appends one history entry; a no-op edit writes nothing', async () => {
  const s = setup()
  await s.command(JSON.stringify({ id: 'settlement-trio', summary: '初版', draft }))

  const edited = await s.command(
    JSON.stringify({ id: 'settlement-trio', summary: '并发 2 → 3', draft: { ...draft, defaults: { ...draft.defaults, concurrency: 3 } } }),
  )
  assert.equal(edited.kind, 'success', edited.text)
  const stored = s.files.get('blueprints/settlement-trio.json')
  assert.equal(stored.meta.version, 2)
  assert.equal(stored.meta.history.length, 1)
  assert.equal(stored.meta.history[0].summary, '并发 2 → 3')

  const before = structuredClone(stored)
  const again = await s.command(
    JSON.stringify({ id: 'settlement-trio', summary: '同样的内容', draft: { ...draft, defaults: { ...draft.defaults, concurrency: 3 } } }),
  )
  assert.equal(again.kind, 'success', again.text)
  assert.match(again.text, /没有变化/)
  assert.deepEqual(s.files.get('blueprints/settlement-trio.json'), before)
})

test('a broken file is reported instead of being silently replaced', async () => {
  const s = setup()
  s.files.set('blueprints/broken.json', {
    id: 'broken',
    name: '坏的',
    origin: 'user',
    purpose: 'x',
    roster: [],
    meta: { version: 1, history: [], createdAt: 1, updatedAt: 1 },
  })
  const result = await s.command(JSON.stringify({ id: 'broken', summary: '想覆盖', draft }))
  assert.equal(result.kind, 'error')
  assert.match(result.text, /读不到已有的 blueprint/)
})

test('missing summary, missing id and bad JSON are refused before anything is read', async () => {
  const s = setup()
  assert.equal((await s.command('')).kind, 'error')
  assert.equal((await s.command('{nope}')).kind, 'error')
  assert.equal((await s.command(JSON.stringify({ id: 'x', draft }))).kind, 'error')
  assert.equal((await s.command(JSON.stringify({ summary: '改', draft }))).kind, 'error')
  assert.equal(s.files.size, 0)
})
test('a built-in blueprint is read-only until it is copied', async () => {
  const s = setup()
  const builtin = {
    id: 'basic-squad',
    name: 'basic-squad 名',
    origin: 'plugin',
    purpose: '内置',
    roster: [{ roleId: 'engineer', count: 1 }],
    workflowId: null,
    meta: { version: 1, contentHash: 'sha256:' + '0'.repeat(64), history: [], createdAt: 1, updatedAt: 1, builtin: true },
  }
  s.files.set('blueprints/basic-squad.json', builtin)

  const result = await s.command(JSON.stringify({ id: 'basic-squad', summary: '想改', draft: { name: '改个名' } }))
  assert.equal(result.kind, 'error')
  assert.match(result.text, /内置蓝图/)
  assert.equal(s.files.get('blueprints/basic-squad.json').name, 'basic-squad 名')
})

import test from 'node:test'
import assert from 'node:assert/strict'

import { createGlobalArchiveCommand, createGlobalCopyCommand } from '../../src/app/global-copy-command.js'

const HASH = `sha256:${'a'.repeat(64)}`

function fakeRepo(store) {
  return {
    async read(id) {
      if (!store.has(id)) return { ok: false, error: { code: 'NOT_FOUND', message: `${id} does not exist` } }
      return { ok: true, value: structuredClone(store.get(id)) }
    },
    async write(value) {
      store.set(value.id, structuredClone(value))
      return { ok: true, value: structuredClone(value) }
    },
  }
}

function blueprint(id) {
  return {
    id,
    name: `${id} 名`,
    origin: 'plugin',
    purpose: '插件带来的蓝图',
    roster: [{ roleId: 'implementer', count: 1 }],
    workflowId: null,
    defaults: { concurrency: 2, boardColumns: ['planned', 'done'], laneBy: 'member', gates: ['command'] },
    meta: { version: 5, contentHash: HASH, history: [{ revision: 5 }], createdAt: 1, updatedAt: 2 },
  }
}

function setup() {
  const globalBlueprints = new Map([['release-squad', blueprint('release-squad')]])
  const projectBlueprints = new Map()
  const globalWorkflows = new Map([
    ['old-flow', { id: 'old-flow', name: '旧流程', origin: 'user', goal: 'g', completionCondition: 'c', gates: [], taskTemplates: [], meta: { version: 1, contentHash: HASH, history: [], createdAt: 1, updatedAt: 1 } }],
  ])
  const globalRepositories = {
    role: fakeRepo(new Map()),
    blueprint: fakeRepo(globalBlueprints),
    workflow: fakeRepo(globalWorkflows),
  }
  const projectRepositories = {
    role: fakeRepo(new Map()),
    blueprint: fakeRepo(projectBlueprints),
    workflow: fakeRepo(new Map()),
  }
  const copy = createGlobalCopyCommand({
    repositories: { global: globalRepositories, projectFor: () => projectRepositories },
    async rootOf() {
      return '/repo'
    },
  })
  const archive = createGlobalArchiveCommand({ repositories: { global: globalRepositories } })
  return { copy, archive, globalBlueprints, projectBlueprints, globalWorkflows }
}

test('a blueprint is copied into the project as version 1 with no history', async () => {
  const s = setup()
  const result = await s.copy(JSON.stringify({ kind: 'blueprint', id: 'release-squad', to: 'project' }), 's-1')

  assert.equal(result.kind, 'success', result.text)
  const copied = s.projectBlueprints.get('release-squad')
  assert.equal(copied.meta.version, 1)
  assert.deepEqual(copied.meta.history, [])
  assert.equal(copied.origin, 'plugin', '来源保留：项目里能看出它是插件带来的')
})

test('copying to a user version needs a new id and refuses a taken one', async () => {
  const s = setup()
  const noId = await s.copy(JSON.stringify({ kind: 'blueprint', id: 'release-squad', to: 'user' }), 's-1')
  assert.equal(noId.kind, 'error')
  assert.match(noId.text, /newId/)

  const copied = await s.copy(JSON.stringify({ kind: 'blueprint', id: 'release-squad', to: 'user', newId: 'my-squad' }), 's-1')
  assert.equal(copied.kind, 'success', copied.text)
  const mine = s.globalBlueprints.get('my-squad')
  assert.equal(mine.origin, 'user')
  assert.equal(mine.meta.version, 1)

  const taken = await s.copy(JSON.stringify({ kind: 'blueprint', id: 'release-squad', to: 'user', newId: 'my-squad' }), 's-1')
  assert.equal(taken.kind, 'error')
  assert.match(taken.text, /已经有/)
})

test('archiving sets archivedAt without touching version or hash, and second time says so', async () => {
  const s = setup()
  const first = await s.archive(JSON.stringify({ kind: 'workflow', id: 'old-flow' }))
  assert.equal(first.kind, 'success', first.text)
  const stored = s.globalWorkflows.get('old-flow')
  assert.equal(typeof stored.meta.archivedAt, 'number')
  assert.equal(stored.meta.version, 1, '归档不涨版本')
  assert.equal(stored.meta.contentHash, HASH, '归档不改 hash')

  const again = await s.archive(JSON.stringify({ kind: 'workflow', id: 'old-flow' }))
  assert.equal(again.kind, 'success')
  assert.match(again.text, /已经下架/)
})

test('unknown kinds, missing ids and unreadable sources are refused', async () => {
  const s = setup()
  assert.equal((await s.copy('', 's-1')).kind, 'error')
  assert.equal((await s.copy(JSON.stringify({ kind: 'nope', id: 'x' }), 's-1')).kind, 'error')
  assert.equal((await s.copy(JSON.stringify({ kind: 'blueprint', id: 42 }), 's-1')).kind, 'error')

  const missing = await s.copy(JSON.stringify({ kind: 'blueprint', id: 'nope', to: 'project' }), 's-1')
  assert.equal(missing.kind, 'error')
  assert.match(missing.text, /读不到全局蓝图/)

  const missingArchive = await s.archive(JSON.stringify({ kind: 'blueprint', id: 'nope' }))
  assert.equal(missingArchive.kind, 'error')
})
test('a built-in definition cannot be archived, and copying it to a user version drops the builtin flag', async () => {
  const s = setup()
  s.globalBlueprints.set(
    'basic-squad',
    { ...blueprint('basic-squad'), meta: { ...blueprint('basic-squad').meta, builtin: true } },
  )

  const refused = await s.archive(JSON.stringify({ kind: 'blueprint', id: 'basic-squad' }))
  assert.equal(refused.kind, 'error')
  assert.match(refused.text, /内置定义/)

  const copied = await s.copy(JSON.stringify({ kind: 'blueprint', id: 'basic-squad', to: 'user', newId: 'my-squad' }), 's-1')
  assert.equal(copied.kind, 'success', copied.text)
  assert.equal(s.globalBlueprints.get('my-squad').meta.builtin, false)
})

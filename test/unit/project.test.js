import test from 'node:test'
import assert from 'node:assert/strict'

import {
  PROJECT_FILE,
  PROJECT_SCHEMA_VERSION,
  createProject,
  domainNameOf,
  projectIdFromRoot,
  validateProject,
  zoneMapOf,
} from '../../src/domain/project.js'
import { openProject, readProject, writeProject } from '../../src/app/project-open.js'
import { resolveWriteSet } from '../../src/domain/writeset.js'
import { MemoryDefinitionStore } from '../fakes/ports.js'

const seed = {
  projectId: 'shop-api',
  name: 'Shop API',
  zones: { backend: ['src/server/**'], docs: ['docs/**', 'README.md'] },
}

/** @returns {Promise<{ ok: true, value: any }>} */
async function created(overrides = {}) {
  const result = createProject({ ...seed, ...overrides })
  assert.equal(result.ok, true, `createProject failed: ${JSON.stringify(result)}`)
  return /** @type {any} */ (result)
}

test('the file name and version are the ones section 3.7 talks about', () => {
  assert.equal(PROJECT_FILE, 'project.json')
  assert.equal(PROJECT_SCHEMA_VERSION, 1)
})

test('a project carries identity, version, name and a zone map - and nothing else', async () => {
  const project = (await created()).value
  assert.deepEqual(Object.keys(project).sort(), ['name', 'projectId', 'schemaVersion', 'zones'])
  assert.deepEqual(project.zones, {
    zones: { backend: ['src/server/**'], docs: ['README.md', 'docs/**'] },
    revision: 1,
  })
  // 没有任务、没有成员、没有进度：那是投影，不落盘（D18）
  assert.equal(project.tasks, undefined)
  assert.equal(project.members, undefined)
})

test('the zone map is exactly what resolveWriteSet wants', async () => {
  const project = (await created()).value
  assert.deepEqual(zoneMapOf(project), project.zones)
  const resolved = resolveWriteSet(['backend'], zoneMapOf(project))
  assert.deepEqual(/** @type {any} */ (resolved).value, { zones: ['backend'], patterns: ['src/server/**'] })
})

test('no zone names are preset: an empty map is legal, and the plugin invents nothing (C28)', async () => {
  const project = (await created({ zones: {} })).value
  assert.deepEqual(project.zones, { zones: {}, revision: 1 })
})

test('a projectId must be kebab-case because it becomes a storage domain name', () => {
  for (const bad of ['Shop', 'shop_api', 'shop/api', '', 'shop api']) {
    const result = createProject({ ...seed, projectId: bad })
    assert.equal(result.ok, false, `should have refused projectId "${bad}"`)
    assert.equal(/** @type {any} */ (result).error.code, 'INVALID_PAYLOAD')
  }
})

test('the domain name is path-safe and derived from the id, not configured (U-10)', () => {
  assert.equal(domainNameOf('shop-api'), 'myteam_shop-api')
  assert.match(domainNameOf('shop-api'), /^[a-zA-Z0-9_-]+$/, 'a slash here would create a nested directory')
  assert.throws(() => domainNameOf('Shop'), /kebab-case/)
})

test('zone patterns are normalized and rejected if they escape the project root (Z1/Z2)', async () => {
  const project = (await created({ zones: { code: ['./src//app/**', 'src\\web\\**'] } })).value
  assert.deepEqual(project.zones.zones.code, ['src/app/**', 'src/web/**'])

  for (const bad of [['../outside/**'], ['/etc/**'], ['C:\\x/**'], []]) {
    const result = createProject({ ...seed, zones: { code: bad } })
    assert.equal(result.ok, false, `should have refused ${JSON.stringify(bad)}`)
    assert.equal(/** @type {any} */ (result).error.code, 'INVALID_PAYLOAD')
  }
})

test('validation judges an existing file and never repairs it', async () => {
  const project = (await created()).value
  assert.deepEqual(validateProject(project), { ok: true })
  // 校验不改入参
  const copy = structuredClone(project)
  validateProject(copy)
  assert.deepEqual(copy, project)

  assert.equal(/** @type {any} */ (validateProject(null)).error.code, 'MANIFEST_INVALID')
  assert.equal(/** @type {any} */ (validateProject({})).error.code, 'MANIFEST_INVALID')
  assert.equal(/** @type {any} */ (validateProject({ ...project, name: '  ' })).error.code, 'MANIFEST_INVALID')
  assert.equal(
    /** @type {any} */ (validateProject({ ...project, zones: { zones: {}, revision: 0 } })).error.code,
    'MANIFEST_INVALID',
  )
})

test('a newer schemaVersion is refused, not silently downgraded', async () => {
  const project = (await created()).value
  const future = { ...project, schemaVersion: PROJECT_SCHEMA_VERSION + 1 }
  const result = validateProject(future)
  assert.equal(result.ok, false)
  assert.match(/** @type {any} */ (result).error.message, /upgrade the plugin instead of guessing/)
})

test('a missing project.json is a normal path, not a failure (F0 -> F1)', async () => {
  const definitions = new MemoryDefinitionStore()
  const result = await readProject(definitions)
  assert.equal(result.ok, false)
  assert.equal(/** @type {any} */ (result).error.code, 'PROJECT_NOT_INITIALIZED')
})

test('a corrupt project.json is MANIFEST_INVALID and names the problem', async () => {
  const definitions = new MemoryDefinitionStore()
  await definitions.write(PROJECT_FILE, { projectId: 'shop-api' })
  const result = await readProject(definitions)
  assert.equal(/** @type {any} */ (result).error.code, 'MANIFEST_INVALID')
})

test('openProject initialises once and never twice', async () => {
  const definitions = new MemoryDefinitionStore()

  const first = await openProject(definitions, seed)
  assert.equal(first.ok, true)
  assert.equal(/** @type {any} */ (first).value.created, true)
  assert.equal(definitions.writes, 1, 'exactly one atomic file write')

  const second = await openProject(definitions, seed)
  assert.equal(/** @type {any} */ (second).value.created, false)
  assert.equal(definitions.writes, 1, 'the second open must not rewrite the file')
  assert.deepEqual(/** @type {any} */ (second).value.project, /** @type {any} */ (first).value.project)
})

test('openProject creates nothing when the file is broken - it reports instead (C8)', async () => {
  const definitions = new MemoryDefinitionStore()
  await definitions.write(PROJECT_FILE, { projectId: 'BAD' })
  const result = await openProject(definitions, seed)
  assert.equal(result.ok, false)
  assert.equal(/** @type {any} */ (result).error.code, 'MANIFEST_INVALID')
  assert.equal(definitions.writes, 1, 'no repair write happened behind our back')
})

test('writeProject refuses to persist something that would fail validation on read', async () => {
  const definitions = new MemoryDefinitionStore()
  const bad = /** @type {any} */ ({ projectId: 'shop-api', schemaVersion: 1, name: '', zones: { zones: {}, revision: 1 } })
  const result = await writeProject(definitions, bad)
  assert.equal(result.ok, false)
  assert.equal(/** @type {any} */ (result).error.code, 'MANIFEST_INVALID')
  assert.equal(definitions.writes, 0, 'nothing reached the disk')
})

test('a storage failure while writing is STORE_WRITE_FAILED, not a silent success', async () => {
  const definitions = new MemoryDefinitionStore()
  definitions.write = async () => {
    throw new Error('disk full')
  }
  const project = (await created()).value
  const result = await writeProject(definitions, project)
  assert.equal(result.ok, false)
  assert.equal(/** @type {any} */ (result).error.code, 'STORE_WRITE_FAILED')
  assert.equal(/** @type {any} */ (result).error.retryable, true)
})
test('projectIdFromRoot: the workspace folder decides the default project id', () => {
  assert.equal(projectIdFromRoot('/repo'), 'repo')
  assert.equal(projectIdFromRoot('E:\\Work\\Demo Team\\'), 'demo-team')
  assert.equal(projectIdFromRoot('/a/B_c.d/'), 'b-c-d')
  assert.equal(projectIdFromRoot(null), 'myteam')
})

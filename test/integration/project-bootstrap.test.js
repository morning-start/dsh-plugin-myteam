import test from 'node:test'
import assert from 'node:assert/strict'

import { createProjectBootstrap } from '../../src/app/project-bootstrap.js'

function fakeDefinitions(initial) {
  const files = new Map(initial ? [['project.json', initial]] : [])
  return {
    files,
    async read(path) {
      return files.get(path) ?? null
    },
  }
}

function setup({ preset = 'myteam', root = '/work/demo', existing = null, openResult = null } = {}) {
  const definitions = fakeDefinitions(existing)
  const written = []
  const bootstrap = createProjectBootstrap({
    presetOf: async () => preset,
    rootOf: async () => root,
    definitionsFor: () => definitions,
    openProject: async (defs, spec) => {
      written.push(spec)
      if (openResult) return openResult
      defs.files.set('project.json', { projectId: spec.projectId, name: spec.name, zones: { zones: {}, revision: 0 } })
      return { ok: true, value: { created: true, project: { projectId: spec.projectId } } }
    },
  })
  return { bootstrap, definitions, written }
}

test('a myteam session with no project.json creates one from the folder name', async () => {
  const s = setup()
  const result = await s.bootstrap('session-1')

  assert.equal(result.created, true)
  assert.equal(result.projectId, 'demo')
  assert.equal(s.written.length, 1)
  assert.deepEqual(s.written[0].zones, {})
  assert.equal(s.definitions.files.has('project.json'), true)
})

test('a session that is not myteam writes nothing at all', async () => {
  const s = setup({ preset: 'standard' })
  const result = await s.bootstrap('session-2')

  assert.equal(result.created, false)
  assert.equal(result.reason, 'NOT_MYTEAM')
  assert.equal(s.written.length, 0)
  assert.equal(s.definitions.files.size, 0)
})

test('an existing project.json is left alone', async () => {
  const s = setup({ existing: { projectId: 'keep-me' } })
  const result = await s.bootstrap('session-3')

  assert.equal(result.created, false)
  assert.equal(result.reason, 'ALREADY_INITIALIZED')
  assert.equal(result.projectId, 'keep-me')
  assert.equal(s.written.length, 0)
  assert.deepEqual(s.definitions.files.get('project.json'), { projectId: 'keep-me' })
})

test('no workspace or no definition store means no write and a plain reason', async () => {
  const noRoot = setup({ root: null })
  assert.deepEqual(await noRoot.bootstrap('s'), { created: false, reason: 'NO_WORKSPACE' })
  assert.equal(noRoot.written.length, 0)

  const noSession = setup()
  assert.deepEqual(await noSession.bootstrap(''), { created: false, reason: 'NO_SESSION' })
  assert.equal(noSession.written.length, 0)

  const failing = setup({ openResult: { ok: false, error: { code: 'INVALID_PAYLOAD', message: 'nope' } } })
  const failed = await failing.bootstrap('s')
  assert.equal(failed.created, false)
  assert.equal(failed.reason, 'INVALID_PAYLOAD')
})
test('a definitions store that throws ENOENT is treated as "missing", not as a read failure', async () => {
  const files = new Map()
  const definitions = {
    async read(path) {
      if (!files.has(path)) {
        const error = new Error('ENOENT: no such file')
        error.code = 'ENOENT'
        throw error
      }
      return files.get(path)
    },
  }
  const written = []
  const bootstrap = createProjectBootstrap({
    presetOf: async () => 'myteam',
    rootOf: async () => '/work/fresh',
    definitionsFor: () => definitions,
    openProject: async (defs, spec) => {
      written.push(spec)
      defs.files = files
      files.set('project.json', { projectId: spec.projectId })
      return { ok: true, value: { created: true, project: { projectId: spec.projectId } } }
    },
  })

  const result = await bootstrap('session-enoent')
  assert.equal(result.created, true)
  assert.equal(result.projectId, 'fresh')
  assert.equal(written.length, 1)
})

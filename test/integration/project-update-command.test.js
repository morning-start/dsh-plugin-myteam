import test from 'node:test'
import assert from 'node:assert/strict'

import { createProjectUpdateCommand } from '../../src/app/project-update-command.js'

function setup(initial) {
  const files = new Map()
  if (initial !== undefined) files.set('project.json', structuredClone(initial))
  let refreshes = 0
  const deps = {
    runtime: {
      async refresh() {
        refreshes += 1
        return { ok: true, value: {} }
      },
    },
    async rootOf() {
      return '/repo'
    },
    definitionsFor() {
      return {
        async read(relPath) {
          if (!files.has(relPath)) throw new Error(`ENOENT: no such file ${relPath}`)
          return structuredClone(files.get(relPath))
        },
        async write(relPath, value) {
          files.set(relPath, structuredClone(value))
        },
      }
    },
  }
  return { files, deps, handle: createProjectUpdateCommand(deps), refreshes: () => refreshes }
}

const base = {
  projectId: 'demo',
  schemaVersion: 1,
  name: '演示项目',
  zones: { zones: { frontend: ['src/web/**'] }, revision: 1 },
}

test('bare input, bad JSON and an empty change are refused', async () => {
  const s = setup(base)
  assert.equal((await s.handle('', 'x')).kind, 'error')
  assert.equal((await s.handle('{name}', 'x')).kind, 'error')
  assert.equal((await s.handle('{}', 'x')).kind, 'error')
  assert.equal(s.files.get('project.json').name, '演示项目')
})

test('a zone is added, the revision moves, and the file is written once', async () => {
  const s = setup(base)
  const result = await s.handle('{"addZones":[{"zone":"smoke","globs":["smoke/**"]}]}', 'x')
  assert.equal(result.kind, 'success', result.text)
  const written = s.files.get('project.json')
  assert.deepEqual(written.zones.zones.smoke, ['smoke/**'])
  assert.equal(written.zones.revision, 2)
  assert.equal(written.zones.zones.frontend.length, 1, 'existing zones stay')
  assert.equal(s.refreshes(), 1)
})

test('a zone can be removed, but removing what is not there says so', async () => {
  const s = setup(base)
  const removed = await s.handle('{"removeZones":["frontend"]}', 'x')
  assert.equal(removed.kind, 'success', removed.text)
  assert.equal(s.files.get('project.json').zones.zones.frontend, undefined)

  const missing = await s.handle('{"removeZones":["nope"]}', 'x')
  assert.equal(missing.kind, 'error')
  assert.match(missing.text, /不存在/)
})

test('a missing project.json points at myteam_init instead of inventing one', async () => {
  const s = setup(undefined)
  const result = await s.handle('{"name":"新项目"}', 'x')
  assert.equal(result.kind, 'error')
  assert.match(result.text, /myteam_init/)
  assert.equal(s.files.size, 0, 'nothing was created')
})

test('name can be changed on its own', async () => {
  const s = setup(base)
  const result = await s.handle('{"name":"改名了"}', 'x')
  assert.equal(result.kind, 'success', result.text)
  assert.equal(s.files.get('project.json').name, '改名了')
  assert.equal(s.files.get('project.json').zones.revision, 1, 'zones untouched')
})
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { createProjectRuntimes, projectDirOf } from '../../src/adapters/project-runtimes.js'
import { memberAppointed, teamCreated } from '../fakes/events.js'

const exec = (name, args, sessionId = 's-m1') => ({ callId: 'c1', name, arguments: args, agent: { id: sessionId } })

async function tempRoots() {
  const base = await mkdtemp(join(tmpdir(), 'myteam-projects-'))
  const a = join(base, 'workspace-a')
  const b = join(base, 'workspace-b')
  await import('node:fs/promises').then(({ mkdir }) => Promise.all([mkdir(a), mkdir(b)]))
  return { base, a, b }
}

test('two workspaces get separate event logs and projections', async () => {
  const { base, a, b } = await tempRoots()
  const roots = new Map([
    ['s-m1', a],
    ['s-b', b],
  ])
  const runtimes = createProjectRuntimes({ resolveRootSync: (id) => roots.get(id) ?? null })
  try {
    assert.equal((await runtimes.ensure(a)).ok, true)
    assert.equal((await runtimes.ensure(b)).ok, true)

    assert.equal(
      (
        await runtimes.withRoot(a, () => runtimes.store.append(teamCreated('core', 100)))
      ).ok,
      true,
    )
    await runtimes.withRoot(a, () => runtimes.store.append(memberAppointed({ id: 'm1', at: 110, sessionRef: { host: 'dsh', id: 's-m1', generation: 1 } })))
    assert.equal((await runtimes.withRoot(a, () => runtimes.refresh())).ok, true)

    // A 有团队和成员；B 是空的 —— 这是"按工作区区分"的核心断言
    const aTeams = await runtimes.withRoot(a, async () => runtimes.recentEvents(10))
    assert.equal(aTeams.ok, true)
    assert.ok(aTeams.value.length >= 2)
    const bEvents = await runtimes.withRoot(b, async () => runtimes.recentEvents(10))
    assert.equal(bEvents.ok, true)
    assert.equal(bEvents.value.length, 0)

    // 事件落在各自的 `.myteam/events/` 下
    const aFiles = await readdir(join(projectDirOf(a), 'events'))
    assert.ok(aFiles.some((name) => name.startsWith('team__')))
    const bFiles = await readdir(join(projectDirOf(b), 'events')).catch(() => [])
    assert.equal(bFiles.length, 0)

    // 守卫按会话的工作区取那一份投影：B 的会话不认 A 的成员
    const denialForA = runtimes.guardFor(exec('write', { path: 'src/server/x.ts' }, 's-m1'))
    assert.ok(denialForA, 'workspace A knows member m1 and must deny its out-of-scope write')
    assert.equal(runtimes.guardFor(exec('write', { path: 'src/server/x.ts' }, 's-b')), undefined)
  } finally {
    await rm(base, { recursive: true, force: true })
  }
})

test('a project opened twice reuses the same log and projection', async () => {
  const { base, a } = await tempRoots()
  const runtimes = createProjectRuntimes({})
  try {
    await runtimes.ensure(a)
    await runtimes.withRoot(a, () => runtimes.store.append(teamCreated('core', 100)))
    await runtimes.withRoot(a, () => runtimes.refresh())
    const again = await runtimes.ensure(a)
    assert.equal(again.ok, true)
    assert.equal(again.value.projection.entities.size, 1)
  } finally {
    await rm(base, { recursive: true, force: true })
  }
})
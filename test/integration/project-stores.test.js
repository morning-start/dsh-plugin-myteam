import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { createProjectStores } from '../../src/adapters/project-stores.js'

/** 一个能在两个根之间切换的"当前工作区"。 */
function scope() {
  let root = null
  return {
    switchTo: (next) => {
      root = next
    },
    currentRoot: () => root,
  }
}

test('the proxies follow the current workspace, and opening is idempotent', async () => {
  const base = await mkdtemp(join(tmpdir(), 'myteam-stores-'))
  const a = join(base, 'workspace-a')
  const b = join(base, 'workspace-b')
  const watch = scope()
  const stores = createProjectStores({ currentRoot: watch.currentRoot })
  try {
    await stores.prepare(a)
    watch.switchTo(a)

    const captain = { kind: 'captain', teamId: 'team-1', memberId: null }
    const opened = await stores.memory.openBank({ id: 'bank-a', scope: 'team', teamId: 'team-1', ownerId: 'team-1', writers: ['captain'], actor: captain })
    assert.equal(opened.ok, true, JSON.stringify(opened))

    // 同一个根的第二次 prepare 不会重开 / 换对象
    const before = stores.memoryForCurrent()
    await stores.prepare(a)
    assert.equal(stores.memoryForCurrent(), before)

    // 切到另一个工作区：代理指向另一份存储，看不到 A 的 bank
    await stores.prepare(b)
    watch.switchTo(b)
    const listedB = await stores.memory.listBanks()
    assert.equal(listedB.ok, true)
    assert.deepEqual(listedB.value, [])

    watch.switchTo(a)
    const listedA = await stores.memory.listBanks()
    assert.deepEqual(listedA.value.map((bank) => bank.id), ['bank-a'])

    // 落盘也各在各的目录
    assert.ok((await readdir(join(a, '.myteam', 'memory', 'banks'))).some((name) => name.startsWith('bank-a')))
    assert.deepEqual(await readdir(join(b, '.myteam', 'memory', 'banks')).catch(() => []), [])
  } finally {
    await rm(base, { recursive: true, force: true })
  }
})

test('calling a proxy before the project is open says so instead of throwing a cryptic error', () => {
  const stores = createProjectStores({ currentRoot: () => null })
  assert.throws(() => stores.memory.listBanks(), /this project's store is not open yet \(listBanks\)/)
  assert.throws(() => stores.effects.list(), /this project's store is not open yet \(list\)/)
})
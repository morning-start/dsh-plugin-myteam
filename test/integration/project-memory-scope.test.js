import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { openFileMemoryStore } from '../../src/adapters/memory-store.js'
import { openFileEffectReceipts } from '../../src/adapters/effect-receipts.js'

const captain = { kind: 'captain', teamId: 'team-1', memberId: null }

async function twoDirs() {
  const base = await mkdtemp(join(tmpdir(), 'myteam-memory-'))
  return { base, a: join(base, 'workspace-a', '.myteam'), b: join(base, 'workspace-b', '.myteam') }
}

test('memory banks of two workspaces are independent on disk', async () => {
  const { base, a, b } = await twoDirs()
  try {
    const storeA = (await openFileMemoryStore(join(a, 'memory'))).value
    const storeB = (await openFileMemoryStore(join(b, 'memory'))).value

    const openedA = await storeA.openBank({ id: 'bank-a', scope: 'team', teamId: 'team-1', ownerId: 'team-1', writers: ['captain'], actor: captain })
    assert.equal(openedA.ok, true, JSON.stringify(openedA))
    const openedB = await storeB.openBank({ id: 'bank-b', scope: 'team', teamId: 'team-1', ownerId: 'team-1', writers: ['captain'], actor: captain })
    assert.equal(openedB.ok, true, JSON.stringify(openedB))

    const listA = await storeA.listBanks()
    const listB = await storeB.listBanks()
    assert.equal(listA.ok, true, JSON.stringify(listA))
    assert.equal(listB.ok, true, JSON.stringify(listB))
    assert.deepEqual(listA.value.map((bank) => bank.id), ['bank-a'])
    assert.deepEqual(listB.value.map((bank) => bank.id), ['bank-b'])

    // 落盘位置也各自独立
    assert.ok((await readdir(join(a, 'memory', 'banks'))).some((name) => name.startsWith('bank-a')))
    assert.ok((await readdir(join(b, 'memory', 'banks'))).some((name) => name.startsWith('bank-b')))
  } finally {
    await rm(base, { recursive: true, force: true })
  }
})

test('effect receipts of two workspaces do not collide on the same request key', async () => {
  const { base, a, b } = await twoDirs()
  try {
    const receiptsA = (await openFileEffectReceipts(join(a, 'effects'))).value
    const receiptsB = (await openFileEffectReceipts(join(b, 'effects'))).value

    const first = await receiptsA.request({ requestKey: 'deploy-demo', payloadHash: 'sha256:aaa' })
    assert.equal(first.ok, true, JSON.stringify(first))

    // 同一个 key 在另一个工作区是全新的（不同 payload hash 也不算冲突）
    const second = await receiptsB.request({ requestKey: 'deploy-demo', payloadHash: 'sha256:bbb' })
    assert.equal(second.ok, true, JSON.stringify(second))

    // A 里同 key 同 hash = 重复；同 key 不同 hash 才是冲突
    const again = await receiptsA.request({ requestKey: 'deploy-demo', payloadHash: 'sha256:aaa' })
    assert.equal(again.ok, true, JSON.stringify(again))
    const conflict = await receiptsA.request({ requestKey: 'deploy-demo', payloadHash: 'sha256:ccc' })
    assert.equal(conflict.ok, false)
    assert.equal(conflict.error.code, 'EFFECT_CONFLICT')
  } finally {
    await rm(base, { recursive: true, force: true })
  }
})
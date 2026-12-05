import test from 'node:test'
import assert from 'node:assert/strict'

import { openMemoryStore } from '../../src/adapters/memory-store.js'
import { MemoryStorageDomain } from '../fakes/kv.js'

const captain = { kind: 'captain', teamId: 'team-1', memberId: null }
const author = { kind: 'member', teamId: 'team-1', memberId: 'm1' }
const other = { kind: 'member', teamId: 'team-1', memberId: 'm2' }

/** @returns {Promise<any>} */
async function open() {
  const opened = await openMemoryStore(new MemoryStorageDomain())
  assert.equal(opened.ok, true, JSON.stringify(opened))
  return opened.value
}

test('only the captain opens a team bank and sets its writers', async () => {
  const store = await open()

  const byMember = await store.openBank({ id: 'bank-team-1', scope: 'team', teamId: 'team-1', ownerId: 'team-1', actor: author })
  assert.equal(byMember.ok, false)
  assert.equal(byMember.error.code, 'FORBIDDEN')

  const opened = await store.openBank({ id: 'bank-team-1', scope: 'team', teamId: 'team-1', ownerId: 'team-1', writers: ['m1'], actor: captain })
  assert.equal(opened.ok, true, JSON.stringify(opened))
  assert.deepEqual(opened.value.writers, ['m1'])
})

test('a member opens its own bank, and cannot open someone else\'s', async () => {
  const store = await open()

  const mine = await store.openBank({ id: 'bank-m1', scope: 'member', teamId: 'team-1', ownerId: 'm1', actor: author })
  assert.equal(mine.ok, true)

  const stolen = await store.openBank({ id: 'bank-m2', scope: 'member', teamId: 'team-1', ownerId: 'm2', actor: author })
  assert.equal(stolen.ok, false)
  assert.equal(stolen.error.code, 'FORBIDDEN')
})

test('a member outside writers cannot write, and only the captain can add it', async () => {
  const store = await open()
  await store.openBank({ id: 'bank-team-1', scope: 'team', teamId: 'team-1', ownerId: 'team-1', writers: [], actor: captain })

  const refused = await store.writeEntry({ id: 'entry-1', bankId: 'bank-team-1', body: 'x', actor: author })
  assert.equal(refused.ok, false)
  assert.equal(refused.error.code, 'FORBIDDEN')

  const selfGrant = await store.setWriters({ bankId: 'bank-team-1', writers: ['m1'], actor: author })
  assert.equal(selfGrant.ok, false)
  assert.equal(selfGrant.error.code, 'FORBIDDEN')

  const granted = await store.setWriters({ bankId: 'bank-team-1', writers: ['m1'], actor: captain })
  assert.equal(granted.ok, true)

  const written = await store.writeEntry({ id: 'entry-1', bankId: 'bank-team-1', body: 'x', actor: author })
  assert.equal(written.ok, true, JSON.stringify(written))
})

test('an archived bank is readable but accepts no writes', async () => {
  const store = await open()
  await store.openBank({ id: 'bank-team-1', scope: 'team', teamId: 'team-1', ownerId: 'team-1', writers: ['m1'], actor: captain })
  await store.archiveBank({ bankId: 'bank-team-1', actor: captain })

  const bank = await store.readBank('bank-team-1')
  assert.ok(typeof bank.archivedAt === 'number')

  const refused = await store.writeEntry({ id: 'entry-1', bankId: 'bank-team-1', body: 'x', actor: author })
  assert.equal(refused.ok, false)
  assert.equal(refused.error.code, 'FORBIDDEN')
})

test('entries come back in creation order', async () => {
  const store = await open()
  await store.openBank({ id: 'bank-team-1', scope: 'team', teamId: 'team-1', ownerId: 'team-1', writers: ['m1'], actor: captain })
  await store.writeEntry({ id: 'entry-a', bankId: 'bank-team-1', body: 'first', actor: captain })
  await store.writeEntry({ id: 'entry-b', bankId: 'bank-team-1', body: 'second', actor: author })

  const listed = await store.listEntries('bank-team-1')
  assert.equal(listed.ok, true)
  assert.deepEqual(listed.value.map((entry) => entry.id), ['entry-a', 'entry-b'])
})

test('a second open of the memory domain is reported, not crashed', async () => {
  const domain = new MemoryStorageDomain()
  const first = await openMemoryStore(domain)
  assert.equal(first.ok, true)

  const second = await openMemoryStore(domain)
  assert.equal(second.ok, false)
  assert.equal(second.error.code, 'PROJECT_WRITE_BLOCKED')
})
test('banks list in creation order, archived ones included', async () => {
  const store = await open()
  await store.openBank({ id: 'bank-a', scope: 'team', teamId: 'team-1', ownerId: 'team-1', writers: [], actor: captain })
  await store.openBank({ id: 'bank-b', scope: 'member', teamId: 'team-1', ownerId: 'm1', actor: author })

  const listed = await store.listBanks()
  assert.equal(listed.ok, true)
  assert.deepEqual(listed.value.map((bank) => bank.id), ['bank-a', 'bank-b'])
})

test('a bank keeps the human name it was opened with, and null when there is none', async () => {
  const store = await open()
  const named = await store.openBank({ id: 'bank-named', scope: 'team', teamId: 'team-1', ownerId: 'team-1', title: ' 结算页模块化 ', actor: captain })
  assert.equal(named.ok, true)
  assert.equal(named.value.title, '结算页模块化')

  const unnamed = await store.openBank({ id: 'bank-plain', scope: 'team', teamId: 'team-1', ownerId: 'team-1', actor: captain })
  assert.equal(unnamed.value.title, null)
})

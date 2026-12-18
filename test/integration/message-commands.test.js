import test from 'node:test'
import assert from 'node:assert/strict'

import { createMessageCommands } from '../../src/app/message-commands.js'
import { foldEvents } from '../../src/domain/projection/index.js'
import { FrozenClock, MemoryEventStore, SeqIds } from '../fakes/ports.js'
import { captainActor, humanActor, memberActor, teamCreated } from '../fakes/events.js'
import { memberAppointed } from '../fakes/events.js'

const captain = captainActor('core')

function setup() {
  const store = new MemoryEventStore()
  const ids = new SeqIds()
  const clock = new FrozenClock(30_000)
  return { store, ids, clock, messages: createMessageCommands({ store, ids, clock }) }
}

async function projectionOf(store) {
  const scanned = await store.scanAll()
  assert.equal(scanned.ok, true)
  const folded = foldEvents(/** @type {any} */ (scanned).value)
  assert.equal(folded.ok, true, `fold failed: ${JSON.stringify(folded)}`)
  return /** @type {any} */ (folded).value
}

/** 一个 active 团队 + 三个 active 成员（m1 / m2 / m9 在外队）。 */
async function seed(store) {
  await store.append(teamCreated())
  await store.append(memberAppointed({ id: 'm1', at: 110 }))
  await store.append(memberAppointed({ id: 'm2', at: 111 }))
  await store.append(teamCreated('other', 112, '别的队'))
  await store.append(memberAppointed({ id: 'm9', at: 113, teamId: 'other' }))
  return projectionOf(store)
}

test('a member sends to another member: one event, both sides see it', async () => {
  const { store, messages } = setup()
  const projection = await seed(store)

  const sent = await messages.sendMessage(projection, memberActor('m1'), {
    to: 'm2',
    kind: 'question',
    body: '接口按 v2 还是 v1？',
  })
  assert.equal(sent.ok, true, JSON.stringify(sent))
  assert.equal(/** @type {any} */ (sent).value.message.from, 'm1')
  assert.equal(/** @type {any} */ (sent).value.message.to, 'm2')

  const next = await projectionOf(store)
  const toM2 = messages.inbox(next, memberActor('m2'))
  assert.equal(/** @type {any} */ (toM2).value.messages.length, 1)
  assert.equal(/** @type {any} */ (toM2).value.messages[0].body, '接口按 v2 还是 v1？')

  // 发件人自己的收件箱里没有它
  const toM1 = messages.inbox(next, memberActor('m1'))
  assert.equal(/** @type {any} */ (toM1).value.messages.length, 0)

  // 发件箱里有
  const sentByM1 = messages.sentBy(next, memberActor('m1'))
  assert.equal(/** @type {any} */ (sentByM1).value.messages.length, 1)
})

test('member → captain, captain → member: the captain address is "captain"', async () => {
  const { store, messages } = setup()
  const projection = await seed(store)

  const up = await messages.sendMessage(projection, memberActor('m1'), { to: 'captain', kind: 'blocker', body: '缺测试数据' })
  assert.equal(up.ok, true, JSON.stringify(up))
  const afterUp = await projectionOf(store)

  const captainInbox = messages.inbox(afterUp, captain)
  assert.equal(/** @type {any} */ (captainInbox).value.address, 'captain')
  assert.equal(/** @type {any} */ (captainInbox).value.messages.length, 1)
  assert.equal(/** @type {any} */ (captainInbox).value.messages[0].from, 'm1')

  const down = await messages.sendMessage(afterUp, captain, { to: 'm2', kind: 'answer', body: '用 v2' })
  assert.equal(down.ok, true, JSON.stringify(down))
  const afterDown = await projectionOf(store)
  const m2 = messages.inbox(afterDown, memberActor('m2'))
  assert.equal(/** @type {any} */ (m2).value.messages[0].from, 'captain')
  assert.equal(/** @type {any} */ (m2).value.messages[0].body, '用 v2')
})

test('the recipient must exist, be in this team, and be active', async () => {
  const { store, messages } = setup()
  const projection = await seed(store)

  const missing = await messages.sendMessage(projection, memberActor('m1'), { to: 'm404', kind: 'note', body: 'hi' })
  assert.equal(missing.ok, false)
  assert.equal(/** @type {any} */ (missing).error.code, 'NOT_FOUND')

  const crossTeam = await messages.sendMessage(projection, memberActor('m1'), { to: 'm9', kind: 'note', body: 'hi' })
  assert.equal(crossTeam.ok, false)
  assert.equal(/** @type {any} */ (crossTeam).error.code, 'FORBIDDEN')
  assert.match(/** @type {any} */ (crossTeam).error.message, /another team/)

  // 释放一个成员，再往它那发
  await store.append(
    // @ts-ignore - 测试里直接造一条状态转移事件
    (await import('../fakes/events.js')).makeEvent({
      type: 'member.released',
      kind: 'member',
      id: 'm2',
      revision: 2,
      payload: { reason: '不干了' },
      at: 200,
    }),
  )
  const afterRelease = await projectionOf(store)
  const released = await messages.sendMessage(afterRelease, memberActor('m1'), { to: 'm2', kind: 'note', body: 'hi' })
  assert.equal(released.ok, false)
  assert.equal(/** @type {any} */ (released).error.code, 'MEMBER_NOT_ACTIVE')
})

test('a human cannot send into the roster', async () => {
  const { store, messages } = setup()
  const projection = await seed(store)
  const byHuman = await messages.sendMessage(projection, humanActor(), { to: 'm2', kind: 'note', body: 'hi' })
  assert.equal(byHuman.ok, false)
  assert.equal(/** @type {any} */ (byHuman).error.code, 'FORBIDDEN')
})

test('a task reference must point at a task that exists', async () => {
  const { store, messages } = setup()
  const projection = await seed(store)
  const bad = await messages.sendMessage(projection, memberActor('m1'), { to: 'm2', kind: 'note', body: '看这个', taskId: 't404' })
  assert.equal(bad.ok, false)
  assert.equal(/** @type {any} */ (bad).error.code, 'NOT_FOUND')
})

test('the body and kind are validated before anything is written', async () => {
  const { store, messages } = setup()
  const projection = await seed(store)

  for (const [payload, code] of [
    [{ to: 'm2', kind: 'gossip', body: 'hi' }, 'INVALID_PAYLOAD'],
    [{ to: 'm2', kind: 'note', body: '   ' }, 'INVALID_PAYLOAD'],
    [{ to: '', kind: 'note', body: 'hi' }, 'INVALID_PAYLOAD'],
  ]) {
    const before = (await store.scanAll()).value?.length ?? 0
    const result = await messages.sendMessage(projection, memberActor('m1'), /** @type {any} */ (payload))
    assert.equal(result.ok, false, JSON.stringify(payload))
    assert.equal(/** @type {any} */ (result).error.code, code)
    const after = (await store.scanAll()).value?.length ?? 0
    assert.equal(after, before, '被拒的消息一个字节都不该落盘')
  }
})

test('reading the inbox writes nothing (I3)', async () => {
  const { store, messages } = setup()
  const projection = await seed(store)
  await messages.sendMessage(projection, memberActor('m1'), { to: 'm2', kind: 'note', body: '一条' })
  const before = (await store.scanAll()).value?.length ?? 0

  const afterProjection = await projectionOf(store)
  messages.inbox(afterProjection, memberActor('m2'))
  messages.sentBy(afterProjection, memberActor('m1'))

  const after = (await store.scanAll()).value?.length ?? 0
  assert.equal(after, before, '收件箱是只读投影，不该产生事件（I3）')
})

test('the inbox is newest-first and honours the limit', async () => {
  const { store, messages } = setup()
  const projection = await seed(store)

  let current = projection
  for (const body of ['第一', '第二', '第三']) {
    const sent = await messages.sendMessage(current, memberActor('m1'), { to: 'm2', kind: 'note', body })
    assert.equal(sent.ok, true, JSON.stringify(sent))
    current = /** @type {any} */ (sent).value.projection
  }

  const all = messages.inbox(current, memberActor('m2'))
  assert.deepEqual(
    /** @type {any} */ (all).value.messages.map((message) => message.body),
    ['第三', '第二', '第一'],
  )
  const two = messages.inbox(current, memberActor('m2'), { limit: 2 })
  assert.deepEqual(
    /** @type {any} */ (two).value.messages.map((message) => message.body),
    ['第三', '第二'],
  )
})
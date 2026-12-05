import test from 'node:test'
import assert from 'node:assert/strict'

import { createAppendOne } from '../../src/app/append-one.js'
import { createEvent } from '../../src/domain/events.js'
import { foldEvents } from '../../src/domain/projection/index.js'

/** @param {any[]} events */
function projectionOf(events = []) {
  const folded = foldEvents(events)
  assert.equal(folded.ok, true, `fold failed: ${JSON.stringify(folded)}`)
  return /** @type {any} */ (folded).value
}

function countingStore() {
  /** @type {any[]} */
  const appended = []
  return {
    appended,
    async append(event) {
      appended.push(event)
      return { ok: true, value: { key: 'k', seq: appended.length } }
    },
  }
}

test('a reducer-rejected event is never written (the log cannot be poisoned)', async () => {
  const store = countingStore()
  const appendOne = createAppendOne(store)

  // 缺 teamId / roleId / writeSet：reducer 一定拒绝
  const bad = createEvent({
    type: 'member.appointed',
    actor: { kind: 'human' },
    at: 1,
    entity: { kind: 'member', id: 'm1' },
    revision: 1,
    payload: {},
  })
  const result = await appendOne(projectionOf(), bad)
  assert.equal(result.ok, false)
  assert.equal(store.appended.length, 0, '坏事件一个字节都不能落盘')
})

test('a foldable event is written exactly once and returns the folded projection', async () => {
  const store = countingStore()
  const appendOne = createAppendOne(store)

  const good = createEvent({
    type: 'team.created',
    actor: { kind: 'human' },
    at: 1,
    entity: { kind: 'team', id: 'team-1' },
    revision: 1,
    payload: { name: '核心队', goal: 'x', captainSession: { host: 'dsh', id: 's1' } },
  })
  const result = await appendOne(projectionOf(), good)
  assert.equal(result.ok, true, JSON.stringify(result))
  assert.equal(store.appended.length, 1)
  assert.equal(result.value.projection.entities.get('team__team-1')?.data?.name, '核心队')
})
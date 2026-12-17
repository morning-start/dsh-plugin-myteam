import test from 'node:test'
import assert from 'node:assert/strict'

import { foldEvents } from '../../src/domain/projection/index.js'
import { MESSAGE_BODY_MAX, MESSAGE_KINDS } from '../../src/domain/projection/message.js'
import { captainActor, humanActor, makeEvent, memberActor } from '../fakes/events.js'

/**
 * 消息（目录 #36）。这一组只验 reducer 的 shape，不验"目标存不存在"——
 * 引用解析在用例层（`message-commands`），两个发现点会变成两种报错。
 */

const messageSent = (payload, options = {}) =>
  makeEvent({
    type: 'message.sent',
    kind: 'message',
    id: options.id ?? 'msg-1',
    revision: 1,
    at: options.at ?? 120,
    actor: options.actor ?? memberActor('m1'),
    payload,
  })

/** @param {any[]} events */
function recordOf(events) {
  const folded = foldEvents(events)
  assert.equal(folded.ok, true, `fold failed: ${JSON.stringify(folded)}`)
  const projection = /** @type {any} */ (folded).value
  return [...projection.entities.values()][0]
}

test('a member can message another member: one event, one entity', () => {
  const record = recordOf([messageSent({ to: 'm2', kind: 'question', body: '  接口按 v2 还是 v1？  ' })])
  assert.equal(record.state, 'ok')
  assert.equal(record.data.id, 'msg-1')
  assert.equal(record.data.from, 'm1')
  assert.equal(record.data.to, 'm2')
  assert.equal(record.data.kind, 'question')
  assert.equal(record.data.body, '接口按 v2 还是 v1？', '正文两头空白被裁掉')
  assert.equal(record.data.taskId, null)
  assert.equal(record.data.teamId, 'core')
  assert.equal(record.data.at, 120)
})

test('a member can address the captain, and the captain can reply', () => {
  const toCaptain = recordOf([messageSent({ to: 'captain', kind: 'blocker', body: '缺测试数据' })])
  assert.equal(toCaptain.data.from, 'm1')
  assert.equal(toCaptain.data.to, 'captain')

  const fromCaptain = recordOf([
    messageSent({ to: 'm1', kind: 'answer', body: '用 v2' }, { id: 'msg-2', actor: captainActor() }),
  ])
  assert.equal(fromCaptain.data.from, 'captain', '队长的地址就是 "captain"')
  assert.equal(fromCaptain.data.to, 'm1')
})

test('a task reference is kept when given', () => {
  const record = recordOf([messageSent({ to: 'm2', kind: 'note', body: '看这条', taskId: 't1' })])
  assert.equal(record.data.taskId, 't1')
})

test('nobody can message itself', () => {
  const record = recordOf([messageSent({ to: 'm1', kind: 'note', body: '自言自语' })])
  assert.equal(record.state, 'unavailable')
  assert.equal(record.reason.code, 'INVALID_PAYLOAD')
  assert.match(record.reason.message, /itself/)
})

test('a human is not a team principal: the event is refused', () => {
  const record = recordOf([messageSent({ to: 'm2', kind: 'note', body: 'hi' }, { actor: humanActor() })])
  assert.equal(record.state, 'unavailable')
  assert.equal(record.reason.code, 'FORBIDDEN')
})

test('the shape is checked: kind, recipient, body', () => {
  const cases = [
    [{ to: 'm2', kind: 'gossip', body: 'hi' }, /kind must be one of/],
    [{ to: '', kind: 'note', body: 'hi' }, /needs a recipient/],
    [{ to: 'm2', kind: 'note', body: '   ' }, /non-empty body/],
    [{ to: 'm2', kind: 'note', body: 'x'.repeat(MESSAGE_BODY_MAX + 1) }, /at most/],
    [{ to: 'm2', kind: 'note', body: 'hi', taskId: 7 }, /taskId must be a string/],
  ]
  for (const [payload, pattern] of cases) {
    const record = recordOf([messageSent(/** @type {any} */ (payload))])
    assert.equal(record.state, 'unavailable', JSON.stringify(payload))
    assert.equal(record.reason.code, 'INVALID_PAYLOAD')
    assert.match(record.reason.message, /** @type {RegExp} */ (pattern))
  }
})

test('the message kind catalog is the one the tools advertise', () => {
  assert.deepEqual([...MESSAGE_KINDS], ['note', 'question', 'answer', 'blocker', 'result', 'control'])
})
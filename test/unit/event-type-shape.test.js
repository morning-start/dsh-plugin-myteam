/**
 * 事件类型的**信封形状**守卫。
 *
 * 起因（台账 human-intervention entry 5）：新事件起名 `task.dispatch_failed`，带下划线。
 * 契约与类型表都收了它，单测也绿，但写前门禁（`validateEvent` 的 `EVENT_TYPE_PATTERN`）不接受下划线——
 * 于是那条事件写不进、**读出来也被判"不是合法信封"**，整个项目变成 `STORE_READ_FAILED`，
 * 而面板只会说"没有项目"。一个命名错误把整套东西藏了半天。
 *
 * 这条测试对**每一个**登记的类型跑一次真实信封校验：以后再加类型，起名不合规当场红。
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import { EVENT_TYPES, validateEvent } from '../../src/domain/events.js'
import { eventKey } from '../../src/kernel/types.js'

/** 一个形状合法的最小信封（payload 用 null：契约允许"没有内容"）。 */
const envelopeOf = (type) => ({
  key: eventKey('task', 't1', 1),
  type,
  actor: { kind: 'captain', teamId: 'core' },
  at: 1,
  entity: { kind: 'task', id: 't1' },
  revision: 1,
  payload: null,
  schemaVersion: 1,
})

test('every registered event type is accepted by the write gate, not just by the table', () => {
  const rejected = []
  for (const type of EVENT_TYPES) {
    const result = validateEvent(envelopeOf(type))
    if (!result.ok) rejected.push(`${type} → ${result.error.code}: ${result.error.message}`)
  }
  assert.deepEqual(rejected, [], `envelope-rejected event type(s):\n${rejected.join('\n')}`)
})

test('a type with an underscore is refused, so the naming rule is not folklore', () => {
  const result = validateEvent(envelopeOf('task.dispatch_failed'))
  assert.equal(result.ok, false)
  assert.equal(result.error.code, 'INVALID_PAYLOAD')
  assert.match(result.error.message, /task\.assigned/)
})
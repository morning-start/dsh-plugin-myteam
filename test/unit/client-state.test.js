import test from 'node:test'
import assert from 'node:assert/strict'

import { POLL_MS, createSessionMemory, resolveSessionId, sameSnapshot } from '../../client/state.js'

test('the polling interval stays at half a minute', () => {
  // 每一次轮询都是一条会话命令，会在会话轨迹里留下一条记录；15 秒太吵，改成 30 秒。
  assert.equal(POLL_MS, 30000)
})

test('resolveSessionId prefers the tab session, then the remembered one, then the list head', () => {
  assert.deepEqual(resolveSessionId({ sessionId: 'tab', activeSessionId: 'old', fallbackSessionId: 'head' }), {
    sessionId: 'tab',
    remember: true,
  })
  assert.deepEqual(resolveSessionId({ sessionId: '', activeSessionId: 'old', fallbackSessionId: 'head' }), {
    sessionId: 'old',
    remember: false,
  })
  assert.deepEqual(resolveSessionId({ sessionId: null, activeSessionId: null, fallbackSessionId: 'head' }), {
    sessionId: 'head',
    remember: false,
  })
  assert.deepEqual(resolveSessionId({}), { sessionId: null, remember: false })
})

test('sameSnapshot compares stamp first and falls back to rev', () => {
  assert.equal(sameSnapshot(null, { rev: 1 }), false)
  assert.equal(sameSnapshot({ rev: 2, stamp: 'a' }, { rev: 3, stamp: 'a' }), true)
  assert.equal(sameSnapshot({ rev: 2, stamp: 'a' }, { rev: 3, stamp: 'b' }), false)
  assert.equal(sameSnapshot({ rev: 2 }, { rev: 2 }), true)
  assert.equal(sameSnapshot({ rev: 2 }, { rev: 3 }), false)
  assert.equal(sameSnapshot({ rev: 2 }, {}), false)
})

test('session memory keeps only a nonempty string', () => {
  const memory = createSessionMemory()
  assert.equal(memory.get(), null)
  assert.equal(memory.set('s1'), 's1')
  assert.equal(memory.get(), 's1')
  memory.set('')
  assert.equal(memory.get(), null)
  memory.set('s2')
  memory.clear()
  assert.equal(memory.get(), null)
})
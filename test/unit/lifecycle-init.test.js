import test from 'node:test'
import assert from 'node:assert/strict'

import { createOnceInitializer } from '../../src/app/lifecycle-init.js'

test('the initializer must not run twice for the same (session, root)', async () => {
  const calls = []
  const ensureOnce = createOnceInitializer({
    init: async (sessionId) => {
      calls.push(sessionId)
      return { created: true }
    },
  })

  const first = await ensureOnce('s1', '/repo')
  assert.deepEqual(first, { skipped: false, result: { created: true } })
  const second = await ensureOnce('s1', '/repo')
  assert.deepEqual(second, { skipped: true })
  assert.deepEqual(calls, ['s1'], 'second attempt must not touch the project again')
})

test('a different session or a different root gets its own attempt', async () => {
  const calls = []
  const ensureOnce = createOnceInitializer({
    init: async (sessionId) => {
      calls.push(sessionId)
      return { created: false }
    },
  })

  await ensureOnce('s1', '/repo')
  await ensureOnce('s2', '/repo')
  await ensureOnce('s1', '/other')
  assert.deepEqual(calls, ['s1', 's2', 's1'])
})

test('a failing init is not retried in a tight loop either', async () => {
  let attempts = 0
  const ensureOnce = createOnceInitializer({
    init: async () => {
      attempts += 1
      throw new Error('disk on fire')
    },
  })

  await assert.rejects(() => ensureOnce('s1', '/repo'), /disk on fire/)
  // 第一次失败已经记过 key：再调直接 skipped，不会每次工具调用都去炸一遍
  assert.deepEqual(await ensureOnce('s1', '/repo'), { skipped: true })
  assert.equal(attempts, 1)
})
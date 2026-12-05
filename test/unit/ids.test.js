import test from 'node:test'
import assert from 'node:assert/strict'

import { createClock, createIds } from '../../src/kernel/ids.js'
import { ID_PATTERN } from '../../src/kernel/types.js'

test('generated ids satisfy the pattern the whole project indexes on', () => {
  const ids = createIds()
  for (const kind of ['team', 'member', 'task', 'command', 'evidence', 'attempt']) {
    for (let i = 0; i < 50; i += 1) {
      const id = ids.next(kind)
      // id 会变成文件名与存储 key；违例的后果是"写到一半被宿主拒"，而不是构造时报错
      assert.match(id, ID_PATTERN, id)
      assert.ok(id.startsWith(`${kind}-`), id)
    }
  }
})

test('ids are unique even at volume', () => {
  const ids = createIds()
  const seen = new Set()
  for (let i = 0; i < 2000; i += 1) seen.add(ids.next('task'))
  assert.equal(seen.size, 2000)
})

test('a prefix keeps two runtimes in one process from colliding', () => {
  const a = createIds({ prefix: 'a' })
  const b = createIds({ prefix: 'b' })
  assert.match(a.next('task'), /^task-a1-/)
  assert.match(b.next('task'), /^task-b1-/)
})

test('the clock is a plain function of now, so callers cannot drift it', () => {
  const clock = createClock()
  const first = clock.now()
  assert.equal(typeof first, 'number')
  assert.ok(first > 1_700_000_000_000, 'milliseconds, not seconds')
  assert.ok(clock.now() >= first)
})
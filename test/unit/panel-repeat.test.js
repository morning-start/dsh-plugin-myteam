import test from 'node:test'
import assert from 'node:assert/strict'

import { createRepeatTracker, repeatNote } from '../../src/app/panel-repeat.js'

test('identical stamps are counted per session, and a changed stamp starts over', () => {
  const track = createRepeatTracker()
  assert.equal(track('s1', 'a'), 1)
  assert.equal(track('s1', 'a'), 2)
  assert.equal(track('s1', 'a'), 3)
  // 换一份快照（rev 变了）：计数从头开始
  assert.equal(track('s1', 'b'), 1)
  // 会话之间互不影响
  assert.equal(track('s2', 'a'), 1)
  // 没有会话 id 时也不崩
  assert.equal(track(null, 'a'), 1)
  assert.equal(track(null, 'a'), 2)
})

test('the note only speaks from the third identical read, and it tells the model what to do', () => {
  assert.equal(repeatNote(1), null)
  assert.equal(repeatNote(2), null)
  const third = repeatNote(3)
  assert.ok(third)
  assert.equal(third.count, 3)
  assert.match(third.note, /读了 3 次/)
  assert.match(third.note, /myteam_create_team/)
  assert.match(third.note, /重复读不会让数据出现/)
})
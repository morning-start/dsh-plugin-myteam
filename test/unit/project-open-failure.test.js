import test from 'node:test'
import assert from 'node:assert/strict'

import { classifyOpenFailure } from '../../src/app/project-open-failure.js'

test('a broken event log is classified as data, and says which file to fix', () => {
  const failure = classifyOpenFailure({
    code: 'STORE_READ_FAILED',
    message: 'event task__x__2 is not a valid envelope (event type must look like "task.assigned")',
  })
  assert.equal(failure.kind, 'data')
  assert.match(failure.headline, /事件日志/)
  assert.match(failure.next, /那条事件文件/)
  assert.match(failure.next, /不要.*删掉整个 \.myteam/)
})

test('permission and disk are their own kinds, with different next steps', () => {
  const access = classifyOpenFailure({ code: 'EACCES', message: 'permission denied' })
  assert.equal(access.kind, 'access')
  assert.match(access.next, /权限/)

  const disk = classifyOpenFailure({ code: 'ENOSPC', message: 'no space left on device' })
  assert.equal(disk.kind, 'disk')
  assert.match(disk.next, /磁盘空间/)
})

test('the code wins over the message: a data code is not mistaken for a permission problem', () => {
  // 真机上 message 里经常夹着别的词（比如 "cannot be read: permission denied"），别被带跑
  const failure = classifyOpenFailure({ code: 'STORE_READ_FAILED', message: 'permission denied while reading' })
  assert.equal(failure.kind, 'data')
})

test('a message-only cause is still classified, because some adapters only fill message', () => {
  const failure = classifyOpenFailure({ message: 'opening .myteam failed: event envelope is invalid' })
  assert.equal(failure.kind, 'data')
})

test('an unrecognised failure stays unknown instead of being forced into a category', () => {
  const failure = classifyOpenFailure({ code: 'SOMETHING_NEW', message: 'the domain said no' })
  assert.equal(failure.kind, 'unknown')
  assert.equal(failure.code, 'SOMETHING_NEW')
  assert.match(failure.next, /看错误码/)
})

test('a missing error object does not throw', () => {
  const failure = classifyOpenFailure(null)
  assert.equal(failure.kind, 'unknown')
  assert.equal(failure.code, 'UNKNOWN')
})
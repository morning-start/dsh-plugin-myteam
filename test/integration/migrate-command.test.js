import test from 'node:test'
import assert from 'node:assert/strict'

import { createMigrateCommand } from '../../src/app/migrate-command.js'

function makeCommand(events) {
  return createMigrateCommand({ runtime: { async rawEvents() { return { ok: true, value: events } } } })
}

const current = (key) => ({ key, type: 'task.created', schemaVersion: 1 })

test('a dry run counts the versions and says there is nothing to migrate', async () => {
  const run = makeCommand([current('a'), current('b')])
  const result = await run('')
  assert.equal(result.kind, 'success', result.text)
  assert.match(result.text, /事件总数 2 条/)
  assert.match(result.text, /v1: 2 条/)
  assert.match(result.text, /没有需要迁移的内容/)
})

test('a dry run is the default even when the argument is a JSON object without dryRun', async () => {
  const run = makeCommand([current('a')])
  const result = await run('{}')
  assert.equal(result.kind, 'success', result.text)
})

test('rewriting history is refused, and the refusal names both missing preconditions', async () => {
  const run = makeCommand([current('a')])
  const result = await run('{"dryRun":false}')
  assert.equal(result.kind, 'error')
  assert.match(result.text, /没有注册任何升级步骤/)
  assert.match(result.text, /备份/)
})

test('an event with a version this build cannot read is reported, not skipped', async () => {
  const run = makeCommand([current('a'), { key: 'b', schemaVersion: 99 }])
  const result = await run('{"dryRun":true}')
  assert.equal(result.kind, 'success', result.text)
  assert.match(result.text, /99/)
  assert.match(result.text, /有 1 条读不出来/)
})

test('bad arguments are refused before anything is read', async () => {
  let read = 0
  const run = createMigrateCommand({ runtime: { async rawEvents() { read += 1; return { ok: true, value: [] } } } })
  assert.equal((await run('{oops}')).kind, 'error')
  assert.equal((await run('[]')).kind, 'error')
  assert.equal(read, 0)
})
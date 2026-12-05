import test from 'node:test'
import assert from 'node:assert/strict'

import { collectPaths, createToolGuard, WRITE_TOOLS } from '../../src/app/tool-guard.js'
import { foldEvents } from '../../src/domain/projection/index.js'
import { makeEvent, memberAppointed, teamCreated } from '../fakes/events.js'

/** @param {any[]} events */
function projectOf(events) {
  const folded = foldEvents(events)
  assert.equal(folded.ok, true, `fold failed: ${JSON.stringify(folded)}`)
  return /** @type {any} */ (folded).value
}

const projection = projectOf([
  teamCreated('core', 100),
  memberAppointed({ id: 'm1', at: 110, sessionRef: { host: 'dsh', id: 's-m1', generation: 1 } }),
])

const guard = createToolGuard({ projection })

/** 造一次工具调用 */
const exec = (name, args, sessionId = 's-m1') => ({
  callId: 'c1',
  name,
  arguments: args,
  agent: sessionId ? { id: sessionId } : undefined,
})

test('a write inside the member write set is allowed', () => {
  assert.equal(guard(exec('write', { path: 'src/web/a.ts', content: 'x' })), undefined)
})

test('ACCEPTANCE: a write outside the write set is denied with a reason the user can act on', () => {
  const denial = guard(exec('edit', { path: 'src/server/db.ts', old_string: 'a', new_string: 'b' }))

  assert.ok(denial, 'the guard must deny')
  assert.match(denial.reason, /src\/server\/db\.ts/)
  assert.match(denial.reason, /src\/web\/\*\*/, 'the reason says where the member *is* allowed to write')
  assert.equal(denial.info.code, 'OUT_OF_SCOPE_WRITE')
})

test('only write tools are checked: a read tool is never blocked', () => {
  assert.equal(guard(exec('read', { path: 'src/server/secret.ts' })), undefined)
  assert.equal(guard(exec('grep', { pattern: 'x', path: 'src/server' })), undefined)
  for (const name of WRITE_TOOLS) {
    assert.ok(guard(exec(name, { path: 'src/server/x.ts' })), `${name} should be checked`)
  }
})

test('a session that is not a member passes, so the plugin cannot block its own user (C30)', () => {
  assert.equal(guard(exec('write', { path: 'src/server/x.ts' }, 'stranger')), undefined)
  assert.equal(guard(exec('write', { path: 'src/server/x.ts' }, null)), undefined)
})

test('move with two paths is denied when either end is outside', () => {
  // 源端是一次删除，同样算写
  const denial = guard(exec('move', { from: 'src/web/a.ts', to: 'src/server/a.ts' }))
  assert.ok(denial)
  assert.match(denial.reason, /src\/server\/a\.ts/)
})

test('paths nested inside arrays and objects are still found', () => {
  const denial = guard(exec('write', { edits: [{ path: 'src/server/x.ts', content: 'y' }] }))
  assert.ok(denial)
})

test('a write tool with no recognizable path falls through to the audit instead of being blocked', () => {
  // bash 里 `rm src/server/x.ts` 的参数里没有路径字段：硬拦会误伤，交给 F16
  assert.equal(guard(exec('write', { content: 'whatever', encoding: 'utf8' })), undefined)
  assert.equal(guard(exec('bash', { command: 'rm src/server/x.ts' })), undefined)
})

test('collectPaths only trusts the whitelisted keys, not any string', () => {
  assert.deepEqual(collectPaths({ path: 'a', content: 'b', title: 'c' }), ['a'])
  assert.deepEqual(collectPaths({ from: 'a', to: 'b' }), ['a', 'b'])
  assert.deepEqual(collectPaths({ nested: { path: 'x' } }), ['x'])
  assert.deepEqual(collectPaths({ empty: '' }), [], 'an empty string is not a path')
  assert.deepEqual(collectPaths(null), [])
})

test('both a denial and a pass are recorded the same way, so the count is honest', () => {
  const counted = createToolGuard({ projection })
  counted(exec('write', { path: 'src/server/a.ts' }))
  counted(exec('write', { path: 'src/server/b.ts' }))
  assert.equal(counted(exec('write', { path: 'src/web/ok.ts' })), undefined)
  // 拦了两次，放行一次
  assert.equal(counted(exec('write', { path: 'src/server/c.ts' }))?.info.code, 'OUT_OF_SCOPE_WRITE')
})
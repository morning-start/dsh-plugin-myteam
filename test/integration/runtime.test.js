import test from 'node:test'
import assert from 'node:assert/strict'

import { createRuntime } from '../../src/adapters/runtime.js'
import { MemoryStorageDomain } from '../fakes/kv.js'
import { memberAppointed, teamCreated } from '../fakes/events.js'

const exec = (name, args, sessionId = 's-m1') => ({ callId: 'c1', name, arguments: args, agent: { id: sessionId } })

test('an empty project produces a runtime whose guard lets everything through', async () => {
  const runtime = await createRuntime({ storageDomain: new MemoryStorageDomain() })
  assert.equal(runtime.ok, true)

  // 没有成员 → 任何会话都按"非成员"放行（C30）
  assert.equal(runtime.value.guard(exec('write', { path: 'src/server/x.ts' })), undefined)
  assert.equal(runtime.value.guard.knownMembers(), 0)
  await runtime.value.dispose()
})

test('after an appointment is appended and refreshed, the guard starts enforcing', async () => {
  const runtime = await createRuntime({ storageDomain: new MemoryStorageDomain() })
  const { store, guard } = runtime.value

  // 开局什么都不知道：这条写入会被放行
  assert.equal(guard(exec('write', { path: 'src/server/x.ts' })), undefined)

  await store.append(teamCreated('core', 100))
  await store.append(memberAppointed({ id: 'm1', at: 110, sessionRef: { host: 'dsh', id: 's-m1', generation: 1 } }))
  assert.equal((await runtime.value.refresh()).ok, true)

  assert.equal(guard.knownMembers(), 1)
  // 成员范围内放行
  assert.equal(guard(exec('write', { path: 'src/web/a.ts' })), undefined)
  // 越界拒绝，且理由里说清允许范围
  const denial = guard(exec('write', { path: 'src/server/x.ts' }))
  assert.ok(denial)
  assert.match(denial.reason, /src\/web\/\*\*/)
  // 别的会话照旧放行
  assert.equal(guard(exec('write', { path: 'src/server/x.ts' }, 'stranger')), undefined)

  await runtime.value.dispose()
})

test('the guard counts the denials it made, so a panel can show them before the audit runs', async () => {
  const runtime = await createRuntime({ storageDomain: new MemoryStorageDomain() })
  const { store, guard } = runtime.value
  await store.append(teamCreated('core', 100))
  await store.append(memberAppointed({ id: 'm1', at: 110, sessionRef: { host: 'dsh', id: 's-m1', generation: 1 } }))
  await runtime.value.refresh()

  guard(exec('write', { path: 'src/server/a.ts' }))
  guard(exec('write', { path: 'docs/a.md' }))
  assert.equal(guard.violationsOf('m1'), 2)
  await runtime.value.dispose()
})

test('dispose closes the event domain, so the next open is not blocked by a single-open domain', async () => {
  const storageDomain = new MemoryStorageDomain()
  const first = await createRuntime({ storageDomain })
  assert.equal(first.ok, true)
  await first.value.dispose()

  const second = await createRuntime({ storageDomain })
  assert.equal(second.ok, true, 'a domain left open would answer "already open" and force read-only (D4)')
  await second.value.dispose()
})
test('recentEvents returns the tail with actor and entity, newest last', async () => {
  const runtime = await createRuntime({ storageDomain: new MemoryStorageDomain() })
  const { store } = runtime.value
  await store.append(teamCreated('core', 100))
  await store.append(memberAppointed({ id: 'm1', at: 110 }))

  const recent = await runtime.value.recentEvents(10)
  assert.equal(recent.ok, true)
  assert.equal(recent.value.length, 2)
  assert.equal(recent.value[0].type, 'team.created')
  assert.equal(recent.value[1].type, 'member.appointed')
  assert.equal(recent.value[1].at, 110)
  // 实体在 `entity: {kind, id}` 上：读顶层 `kind/id` 会一直是 null（审计页就不知道一条事件动了谁）
  assert.equal(recent.value[0].entityKind, 'team')
  assert.equal(recent.value[0].entityId, 'core')
  assert.equal(recent.value[0].actorKind, 'captain')
  assert.equal(recent.value[1].entityKind, 'member')
  assert.equal(recent.value[1].entityId, 'm1')

  const one = await runtime.value.recentEvents(1)
  assert.equal(one.value.length, 1)
  assert.equal(one.value[0].type, 'member.appointed')
  await runtime.value.dispose()
})

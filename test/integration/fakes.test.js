import test from 'node:test'
import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { MAX_PORT_METHODS, PORT_METHODS, PORT_NAMES, fail, ok } from '../../src/ports/ports.js'
import { errorCodeOf } from '../../src/kernel/result.js'
import { isValidId } from '../../src/kernel/types.js'
import {
  AutoApproval,
  DirCodec,
  FAKE_FACTORIES,
  FakeIdentity,
  FakeSessions,
  FrozenClock,
  MemoryDefinitionStore,
  MemoryEventStore,
  NoAgents,
  SeqIds,
  StaticChangeLog,
  StaticFiles,
} from '../fakes/ports.js'

/** @param {string} kind @param {string} id @param {number} revision */
function ev(kind, id, revision) {
  return {
    key: `${kind}__${id}__${revision}`,
    type: `${kind}.changed`,
    actor: { kind: 'human', userId: 'u1' },
    at: revision,
    entity: { kind, id },
    revision,
    payload: {},
    schemaVersion: 1,
  }
}

test('every port has a fake, and the two lists cannot drift apart', () => {
  assert.deepEqual(Object.keys(FAKE_FACTORIES).sort(), [...PORT_NAMES].sort())
  assert.deepEqual(Object.keys(PORT_METHODS).sort(), [...PORT_NAMES].sort())
})

test('every fake implements every method its port declares', () => {
  /** @type {string[]} */
  const missing = []
  for (const portName of PORT_NAMES) {
    const fake = FAKE_FACTORIES[portName]()
    for (const method of PORT_METHODS[portName]) {
      if (typeof fake[method] !== 'function') missing.push(`${portName}.${method}`)
    }
  }
  assert.deepEqual(missing, [])
})

test('a port never carries more methods than B2 allows', () => {
  for (const portName of PORT_NAMES) {
    assert.ok(
      PORT_METHODS[portName].length <= MAX_PORT_METHODS,
      `${portName} has ${PORT_METHODS[portName].length} methods, B2 allows ${MAX_PORT_METHODS}`,
    )
  }
})

test('Result has exactly one shape, and it is the nested one C13 declares', () => {
  assert.deepEqual(ok(7), { ok: true, value: 7 })
  assert.deepEqual(fail('NOT_FOUND', 'gone'), {
    ok: false,
    error: { code: 'NOT_FOUND', message: 'gone', retryable: false },
  })
  // 扁平形状是曾经的 bug（代码与 C13 不一致），这条断言把它钉住
  assert.equal(/** @type {any} */ (fail('NOT_FOUND', 'gone')).code, undefined)
  assert.equal(errorCodeOf(fail('NOT_FOUND', 'gone')), 'NOT_FOUND')
  assert.equal(errorCodeOf(ok(1)), null)
  // B3：端口必须能失败，不许拿 undefined 当失败
  for (const portName of PORT_NAMES) assert.equal(typeof FAKE_FACTORIES[portName](), 'object')
})

test('MemoryEventStore is idempotent by key: replaying an event does not double-count', async () => {
  const store = new MemoryEventStore()
  await store.append(ev('task', 't1', 1))
  await store.append(ev('task', 't1', 1))
  assert.equal(store.size, 1)
  assert.equal(store.appends, 2, 'the write was attempted twice, the record exists once')

  await store.appendMany([ev('task', 't1', 2), ev('member', 'm1', 1)])
  assert.equal(store.size, 3)
  const scanned = await store.scanAll()
  assert.equal(scanned.ok, true)
  assert.deepEqual(
    /** @type {any} */ (scanned).value.map((event) => event.key),
    ['member__m1__1', 'task__t1__1', 'task__t1__2'],
  )
})

test('NoAgents must fail: a fake that pretends to spawn would hide batch 7', async () => {
  const agents = new NoAgents()
  const result = await agents.spawn({ roleId: 'code-front' })
  assert.equal(result.ok, false)
  assert.equal(/** @type {any} */ (result).error.code, 'AGENT_SPAWN_FAILED')
  assert.equal(agents.attempts.length, 1)
  assert.deepEqual(await agents.resume({ host: 'dsh', id: 's1' }), { ok: true, value: null })
  assert.deepEqual(await agents.interrupt({ host: 'dsh', id: 's1' }, 'stuck'), { ok: true, value: false })
})

test('SeqIds produces ids the storage layer accepts', () => {
  const ids = new SeqIds()
  const produced = [ids.next('task'), ids.next('task'), ids.next('code-front')]
  assert.deepEqual(produced, ['task-1', 'task-2', 'code-front-1'])
  for (const id of produced) assert.ok(isValidId(id), `${id} would be rejected as an event key segment`)
})

test('FakeIdentity refuses to guess: an unknown session resolves to null (C6)', async () => {
  const identity = new FakeIdentity().bind({ kind: 'captain', teamId: 'core', session: { host: 'dsh', id: 's1' }, generation: 1 }, 's1')
  assert.equal((await identity.resolvePrincipal({ host: 'dsh', id: 's1' }))?.kind, 'captain')
  assert.equal(await identity.resolvePrincipal({ host: 'dsh', id: 'stranger' }), null)
})

test('StaticChangeLog uses a closed interval, as T9 requires', async () => {
  const log = new StaticChangeLog().record('s1', 10, ['a.js']).record('s1', 11, ['b.js', 'a.js']).record('s1', 20, ['c.js'])
  assert.deepEqual(await log.changedFiles({ host: 'dsh', id: 's1' }, 10, 11), ['a.js', 'b.js'])
  assert.deepEqual(await log.changedFiles({ host: 'dsh', id: 's1' }, 11, 11), ['b.js', 'a.js'])
  assert.deepEqual(await log.changedFiles({ host: 'dsh', id: 's1' }, 12, 19), [])
  assert.deepEqual(await log.changedFiles({ host: 'dsh', id: 's1' }, 20, 10), [], 'a reversed range is empty, not everything')
})

test('AutoApproval tokens are single-use and expire', async () => {
  const clock = new FrozenClock(1000)
  const approval = new AutoApproval(clock)
  const { token, expiresAt } = await approval.request({ action: 'repair', target: 'task:t1', summary: 'unavailable entity' })

  assert.equal(await approval.verify(token, 'task:t2'), false, 'wrong target')
  assert.equal(await approval.verify(token, 'task:t1'), false, 'a rejected token is still burned')

  const second = await approval.request({ action: 'repair', target: 'task:t1', summary: 'again' })
  assert.equal(await approval.verify(second.token, 'task:t1'), true)

  clock.advance(expiresAt - clock.now() + 1)
  const third = await approval.request({ action: 'repair', target: 'task:t1', summary: 'late' })
  assert.equal(await approval.verify(third.token, 'task:t1'), true, 'fresh token is not affected by the old expiry')

  const stale = await approval.request({ action: 'repair', target: 'task:t1', summary: 'stale' })
  clock.advance(6 * 60 * 1000)
  assert.equal(await approval.verify(stale.token, 'task:t1'), false, 'expired')
})

test('DirCodec round-trips a pack and refuses a tampered one', async () => {
  const dir = await fs.mkdtemp(join(tmpdir(), 'myteam-pack-'))
  const codec = new DirCodec()
  const pack = { schemaVersion: 1, includesHistory: true, manifest: { name: 'core', roles: ['code-front'] }, history: [ev('team', 'core', 1)] }

  await codec.encode(pack, dir)
  const decoded = await codec.decode(dir)
  assert.deepEqual(decoded.manifest, pack.manifest)
  assert.equal(decoded.includesHistory, true)
  assert.equal(decoded.history?.length, 1)

  // 改一个字节就 PACK_CORRUPT，不猜半截（D22）
  const payloadPath = join(dir, 'pack.json')
  await fs.writeFile(payloadPath, JSON.stringify({ name: 'core', roles: ['code-front', 'code-back'] }), 'utf8')
  await assert.rejects(
    () => codec.decode(dir),
    (error) => /** @type {any} */ (error).code === 'PACK_CORRUPT',
  )
})

test('DirCodec without history leaves no history file, so a template is obviously a template', async () => {
  const dir = await fs.mkdtemp(join(tmpdir(), 'myteam-pack-'))
  const codec = new DirCodec()
  await codec.encode({ schemaVersion: 1, includesHistory: false, manifest: { name: 'core' } }, dir)
  const decoded = await codec.decode(dir)
  assert.equal(decoded.includesHistory, false)
  assert.equal(decoded.history, undefined)
  assert.deepEqual((await fs.readdir(dir)).sort(), ['manifest.json', 'pack.json'])
})

test('FakeSessions separates "alive" from "task succeeded"', async () => {
  const sessions = new FakeSessions()
  const s1 = { host: 'dsh', id: 's1' }
  sessions.set(s1, { teamId: 'core', alive: true, seq: 5 })
  sessions.set({ host: 'dsh', id: 's2' }, { teamId: 'other' })

  assert.equal(await sessions.alive(s1), true)
  assert.equal(await sessions.currentSeq(s1), 5)
  assert.equal(await sessions.alive({ host: 'dsh', id: 'ghost' }), false)
  assert.deepEqual(await sessions.listFor('core'), [s1])
  assert.equal((await sessions.listFor('nobody')).length, 0)
})

test('StaticFiles lists only the requested subtree', async () => {
  const files = new StaticFiles(['src/a.js', 'src/nested/b.js', 'docs/c.md', 'src'])
  assert.deepEqual(await files.list('src'), ['src', 'src/a.js', 'src/nested/b.js'])
  assert.deepEqual(await files.list('src/'), ['src', 'src/a.js', 'src/nested/b.js'])
  assert.deepEqual(await files.list(''), ['docs/c.md', 'src', 'src/a.js', 'src/nested/b.js'])
  assert.deepEqual(await files.list('nothing-here'), [])
})

test('MemoryDefinitionStore behaves like the file store: absent is ENOENT, list is shallow', async () => {
  const store = new MemoryDefinitionStore()
  await assert.rejects(
    () => store.read('roles/nope.json'),
    (error) => /** @type {any} */ (error).code === 'ENOENT',
  )

  await store.write('roles/code-front.json', { id: 'code-front' })
  await store.write('roles/nested/deep.json', { id: 'deep' })
  await store.write('zones/src.json', { path: 'src' })

  assert.deepEqual(await store.list('roles'), ['code-front.json'])
  assert.deepEqual(await store.list('roles/'), ['code-front.json'])
  assert.deepEqual(await store.list('zones'), ['src.json'])
  assert.equal(store.writes, 3)

  const read = /** @type {{ id: string }} */ (await store.read('roles/code-front.json'))
  assert.deepEqual(read, { id: 'code-front' })
  // 读回来的不是内部引用：改它不会污染存储
  read.id = 'mutated'
  const again = /** @type {{ id: string }} */ (await store.read('roles/code-front.json'))
  assert.equal(again.id, 'code-front')

  assert.equal(await store.remove('roles/code-front.json'), true)
  assert.equal(await store.remove('roles/code-front.json'), false)
})
import test from 'node:test'
import assert from 'node:assert/strict'

import {
  EVENTS_SPEC,
  closeEventStore,
  createEventStore,
  eventsTableOf,
  isTmpArtifactKey,
  openEventStore,
  unknownEventTypes,
} from '../../src/adapters/event-store.js'
import { createEvent } from '../../src/domain/events.js'
import { MemoryKvTable, MemoryStorageDomain, makeArtifactName } from '../fakes/kv.js'

const human = { kind: 'human', userId: 'u1' }

/**
 * @param {string} id
 * @param {number} revision
 * @param {number} [at]
 */
const taskEvent = (id, revision, at = 1000 + revision) =>
  createEvent({
    type: 'task.created',
    actor: human,
    at,
    entity: { kind: 'task', id },
    revision,
    payload: { title: id },
  })

test('the domain spec is the one the design decided: one table, per-record layout', () => {
  assert.equal(EVENTS_SPEC.layout, 'per-record')
  assert.equal(EVENTS_SPEC.version, 1)
  // `tables` 必须是**对象映射**：真宿主把它当 Map 迭代，数组会让"表名"变成 '0'
  // （真机报 invalid table name '0' in unit 'myteam_events'，08 §4.4）
  assert.deepEqual(Object.keys(EVENTS_SPEC.tables), ['events'])
  assert.equal(typeof EVENTS_SPEC.tables.events.valueSchema.safeParse, 'function')
})

test('append writes once and scanAll reads it back in orderKey order', async () => {
  const kv = new MemoryKvTable()
  const store = createEventStore(kv)

  assert.deepEqual(await store.append(taskEvent('t2', 1, 300)), { ok: true, value: undefined })
  await store.append(taskEvent('t1', 2, 200))
  await store.append(taskEvent('t1', 1, 100))

  assert.equal(kv.writes, 3, 'one business action = one write (C3)')

  const scanned = await store.scanAll()
  assert.equal(scanned.ok, true)
  assert.deepEqual(
    /** @type {any} */ (scanned).value.map((event) => event.key),
    ['task__t1__1', 'task__t1__2', 'task__t2__1'],
  )
})

test('replaying an event is idempotent: same key, one record (E1)', async () => {
  const kv = new MemoryKvTable()
  const store = createEventStore(kv)
  await store.append(taskEvent('t1', 1))
  await store.append(taskEvent('t1', 1))
  assert.equal(kv.size, 1, 'the key carries the revision, so a replay cannot double-record')
  assert.equal(kv.writes, 2)
})

test('append refuses to write a bad envelope, so it can never become an unopenable domain (F2)', async () => {
  const kv = new MemoryKvTable()
  const store = createEventStore(kv)

  const cases = [
    [{ ...taskEvent('t1', 1), type: 'task.invented' }, 'UNKNOWN_EVENT'],
    [{ ...taskEvent('t1', 1), type: 'not a type' }, 'INVALID_PAYLOAD'],
    [{ ...taskEvent('t1', 1), revision: 0 }, 'INVALID_PAYLOAD'],
    [{ ...taskEvent('t1', 1), key: 'task/t1/1' }, 'INVALID_PAYLOAD'],
    [{ ...taskEvent('t1', 1), key: 'task__t9__1' }, 'INVALID_PAYLOAD'],
    [{ ...taskEvent('t1', 1), entity: { kind: 'bot', id: 't1' } }, 'INVALID_PAYLOAD'],
    [{ ...taskEvent('t1', 1), entity: { kind: 'task', id: 'T1' } }, 'INVALID_PAYLOAD'],
    [{ ...taskEvent('t1', 1), actor: { kind: 'admin' } }, 'INVALID_PAYLOAD'],
    [{ ...taskEvent('t1', 1), at: Number.NaN }, 'INVALID_PAYLOAD'],
    [{ ...taskEvent('t1', 1), schemaVersion: 0 }, 'INVALID_PAYLOAD'],
    [{ ...taskEvent('t1', 1), payload: undefined }, 'INVALID_PAYLOAD'],
  ]

  for (const [bad, code] of cases) {
    const result = await store.append(/** @type {any} */ (bad))
    assert.equal(result.ok, false, `should have refused: ${JSON.stringify(bad).slice(0, 60)}`)
    assert.equal(/** @type {any} */ (result).error.code, code)
  }
  assert.equal(kv.writes, 0, 'nothing reached the host')
  assert.equal(kv.size, 0)
})

test('a bad record that did reach storage is reported by key, not hidden (P4)', async () => {
  const kv = new MemoryKvTable()
  // 模拟"历史遗留 / 有人手改了文件 / 旧版本的写入 bug"
  kv.seed('task__t1__1', { type: 'task.created', entity: { kind: 'task', id: 't1' } })
  const store = createEventStore(kv)

  const scanned = await store.scanAll()
  assert.equal(scanned.ok, false)
  assert.equal(/** @type {any} */ (scanned).error.code, 'STORE_READ_FAILED')
  assert.match(/** @type {any} */ (scanned).error.message, /task__t1__1/)
  assert.match(/** @type {any} */ (scanned).error.message, /human repair/)
  // 关键：不返回"看起来正常"的空集（契约 02 纪律 5）
  assert.equal(/** @type {any} */ (scanned).value, undefined)
})

test('appendMany validates everything first: one bad event writes nothing', async () => {
  const kv = new MemoryKvTable()
  const store = createEventStore(kv)

  const result = await store.appendMany([taskEvent('t1', 1), { ...taskEvent('t2', 1), type: 'task.invented' }])
  assert.equal(result.ok, false)
  assert.equal(/** @type {any} */ (result).error.code, 'UNKNOWN_EVENT')
  assert.match(/** @type {any} */ (result).error.message, /wrote nothing/)
  assert.equal(kv.writes, 0, 'a partial import is worse than no import')
})

test('appendMany is not a transaction, and says how far it got instead of pretending', async () => {
  const kv = new MemoryKvTable()
  const store = createEventStore(kv)
  kv.failNextWrite = new Error('disk full')

  const result = await store.appendMany([taskEvent('t1', 1), taskEvent('t2', 1), taskEvent('t3', 1)])
  assert.equal(result.ok, false)
  assert.equal(/** @type {any} */ (result).error.code, 'STORE_WRITE_FAILED')
  assert.match(/** @type {any} */ (result).error.message, /0 of 3 events were already written/)
  assert.match(/** @type {any} */ (result).error.message, /not a transaction/)
})

test('crash residue is ignored by scanAll - this is batch 1 acceptance', async () => {
  const kv = new MemoryKvTable()
  const store = createEventStore(kv)
  await store.append(taskEvent('t1', 1))
  kv.seedArtifact()

  const scanned = await store.scanAll()
  assert.equal(scanned.ok, true, 'a .tmp file is not a corrupt record')
  assert.equal(/** @type {any} */ (scanned).value.length, 1)
  // 也没有去读它
  assert.ok(!kv.reads.some((key) => key.endsWith('.tmp')))
})

test('a crash during a write leaves no half event, only a .tmp file to clean up', async () => {
  const kv = new MemoryKvTable()
  const store = createEventStore(kv)
  kv.failNextWrite = new Error('power lost')

  const write = await store.append(taskEvent('t1', 1))
  assert.equal(write.ok, false)
  assert.equal(/** @type {any} */ (write).error.code, 'STORE_WRITE_FAILED')

  // 崩溃之后：没有半条事件，只有一个残留
  const afterCrash = await store.scanAll()
  assert.equal(/** @type {any} */ (afterCrash).value.length, 0)
  assert.equal(kv.artifactNames().length, 1)

  // open 时清掉，清完还是 0 条
  assert.equal(await store.cleanupTmp(), 1)
  assert.equal(kv.artifactNames().length, 0)
  assert.equal(/** @type {any} */ (await store.scanAll()).value.length, 0)
})

test('cleanupTmp removes only artifacts, never real events', async () => {
  const kv = new MemoryKvTable()
  const store = createEventStore(kv)
  await store.append(taskEvent('t1', 1))
  kv.seedArtifact()
  kv.seedArtifact()

  assert.equal(await store.cleanupTmp(), 2)
  assert.equal(kv.size, 1)
  assert.equal(/** @type {any} */ (await store.scanAll()).value.length, 1)
})

test('the temp-artifact test accepts both shapes, because we do not know what keys() reports (U-9)', () => {
  assert.ok(isTmpArtifactKey(makeArtifactName()))
  assert.ok(isTmpArtifactKey('whatever.tmp'))
  assert.ok(!isTmpArtifactKey('task__t1__1'))
  assert.ok(!isTmpArtifactKey('task__t1__1.json'))
})

test('D21 thresholds warn but never switch engines behind your back', async () => {
  const kv = new MemoryKvTable()
  const warnings = []
  const store = createEventStore(kv, {
    eventCountWarn: 1,
    openDurationWarnMs: -1, // 一定超时，验证第二个告警也真的会响
    onWarn: (warning) => warnings.push(warning.code),
  })
  await store.append(taskEvent('t1', 1))
  await store.append(taskEvent('t2', 1))

  await store.scanAll()
  assert.deepEqual(warnings.sort(), ['STORE_GROWING', 'STORE_SLOW_OPEN'])
  // 告警没动数据
  assert.equal(/** @type {any} */ (await store.scanAll()).value.length, 2)
})

test('openEventStore opens the declared spec and cleans residue on the way in', async () => {
  const storageDomain = new MemoryStorageDomain()
  storageDomain.kv.seedArtifact()

  const opened = await openEventStore(storageDomain)
  assert.equal(opened.ok, true)
  const value = /** @type {any} */ (opened).value
  assert.equal(value.removedTmp, 1)
  assert.equal(storageDomain.lastSpec, EVENTS_SPEC)
  assert.equal(storageDomain.kv.artifactNames().length, 0)
  assert.deepEqual(await value.store.append(taskEvent('t1', 1)), { ok: true, value: undefined })
})

test('a second instance degrades to read-only instead of crashing (D4/PJ2)', async () => {
  const storageDomain = new MemoryStorageDomain()
  const first = await openEventStore(storageDomain)
  assert.equal(first.ok, true)

  const second = await openEventStore(storageDomain)
  assert.equal(second.ok, false)
  assert.equal(/** @type {any} */ (second).error.code, 'PROJECT_WRITE_BLOCKED')
  assert.match(/** @type {any} */ (second).error.message, /read-only/)
})

test('closing releases the single open slot, so the next instance can write again', async () => {
  const storageDomain = new MemoryStorageDomain()
  const first = await openEventStore(storageDomain)
  assert.equal(first.ok, true)
  assert.equal(storageDomain.isOpen('myteam_events'), true)

  assert.deepEqual(await closeEventStore(/** @type {any} */ (first).value.domain), { ok: true, value: undefined })
  assert.equal(storageDomain.isOpen('myteam_events'), false)

  const second = await openEventStore(storageDomain)
  assert.equal(second.ok, true, 'the slot was actually released, not just forgotten')
  const appended = await /** @type {any} */ (second).value.store.append(taskEvent('t1', 1))
  assert.equal(appended.ok, true)
})

test('closing a domain that has no close() is fine; a failed close is INTERNAL, not silence', async () => {
  assert.deepEqual(await closeEventStore({}), { ok: true, value: undefined })

  const failing = { close: async () => { throw new Error('handle busy') } }
  const result = await closeEventStore(failing)
  assert.equal(result.ok, false)
  assert.equal(/** @type {any} */ (result).error.code, 'INTERNAL')
})

test('a domain that is missing the events table is a hard error, not an empty store', () => {
  assert.throws(() => eventsTableOf({ table: () => undefined }), /did not provide a "events" table/)
})

test('unknownEventTypes finds anything the catalog does not know', () => {
  assert.deepEqual(unknownEventTypes([taskEvent('t1', 1)]), [])
  assert.deepEqual(unknownEventTypes([{ ...taskEvent('t1', 1), type: 'task.invented' }]), ['task.invented'])
})
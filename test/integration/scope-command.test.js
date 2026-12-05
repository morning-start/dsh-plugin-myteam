import test from 'node:test'
import assert from 'node:assert/strict'

import { createMemberCommands } from '../../src/app/member-commands.js'
import { createTaskCommands } from '../../src/app/task-commands.js'
import { foldEvents } from '../../src/domain/projection/index.js'
import { FrozenClock, MemoryEventStore, SeqIds, StaticChangeLog } from '../fakes/ports.js'
import { captainActor, makeEvent, memberActor } from '../fakes/events.js'

const captain = captainActor('core')
const m1 = memberActor('m1')
const zoneMap = { zones: { frontend: ['src/web/**'] } }
const SESSION = { host: 'dsh', id: 's-m1', generation: 1 }

function setup() {
  const store = new MemoryEventStore()
  const ids = new SeqIds()
  const clock = new FrozenClock(10_000)
  const changeLog = new StaticChangeLog()
  const tasks = createTaskCommands({ store, ids, clock, changeLog })
  const member = createMemberCommands({ store, ids, clock })
  return { store, ids, clock, changeLog, tasks, member }
}

async function projectionOf(store) {
  const scanned = await store.scanAll()
  assert.equal(scanned.ok, true)
  const folded = foldEvents(/** @type {any} */ (scanned).value)
  assert.equal(folded.ok, true, `fold failed: ${JSON.stringify(folded)}`)
  return /** @type {any} */ (folded).value
}

/** 建队 → 聘任 → 建任务 → 分配（fromSeq=5）→ 提交 → drain → 证据 → 裁决 pass，停在 gate */
async function seatAtGate(ctx) {
  const { store, clock, tasks, member } = ctx
  await store.append(makeEvent({ type: 'team.created', kind: 'team', id: 'core', revision: 1, at: clock.now(), payload: { name: '核心队', goal: 'x', captainSession: { host: 'dsh', id: 's' } } }))
  await store.append(
    makeEvent({
      type: 'member.appointed',
      kind: 'member',
      id: 'm1',
      revision: 1,
      at: clock.now(),
      payload: {
        teamId: 'core',
        roleId: 'code-front',
        roleHash: 'sha256:a',
        instanceName: '前端-1',
        writeSet: { patterns: ['src/web/**'], hash: 'h' },
        sessionRef: SESSION,
      },
    }),
  )
  await store.append(makeEvent({ type: 'task.created', kind: 'task', id: 't1', revision: 1, at: clock.now(), payload: { title: '改首页', acceptance: ['能跑'], priority: 1, zone: 'frontend' } }))
  assert.equal((await tasks.assignTask(await projectionOf(store), captain, { taskId: 't1', memberId: 'm1', fromSeq: 5, zoneMap })).ok, true)
  await member.report(await projectionOf(store), m1, { taskId: 't1', attemptId: 't1#1', kind: 'submit', payload: { note: '交了' } })
  await tasks.drain(await projectionOf(store), captain, { toSeqOf: () => 42 })
  await member.recordEvidence(await projectionOf(store), m1, { taskId: 't1', attemptId: 't1#1', kind: 'note', summary: '好了' })
  const projection = await projectionOf(store)
  assert.equal((await tasks.review(projection, captain, { taskId: 't1', attemptId: 't1#1', outcome: 'pass', note: '可以' })).ok, true)
}

test('ACCEPTANCE: a write that bypassed the guard is still caught when the task is completed (C24)', async () => {
  const ctx = setup()
  const { store, changeLog, tasks } = ctx
  await seatAtGate(ctx)

  // 没有任何守卫参与：文件就是被写下了，变更集里出现了它
  changeLog.record('s-m1', 10, ['src/web/a.ts']) // 范围内
  changeLog.record('s-m1', 20, ['src/server/secret.ts']) // 越界，本该当场被拦

  const result = await tasks.completeTask(await projectionOf(store), captain, { taskId: 't1', attemptId: 't1#1' })

  assert.equal(result.ok, false)
  assert.equal(/** @type {any} */ (result).error.code, 'OUT_OF_SCOPE_WRITE')
  assert.match(/** @type {any} */ (result).error.message, /src\/server\/secret\.ts/)
  assert.match(/** @type {any} */ (result).error.message, /session/, '报错要说清是会话里改的，不是证据里夹带的')
  // 状态没动：越界不推进，留给队长处置（C26）
  assert.equal((await projectionOf(store)).entities.get('task__t1').data.status, 'gate')
})

test('a clean attempt completes without the caller asserting scopeOk', async () => {
  const ctx = setup()
  const { store, changeLog, tasks } = ctx
  await seatAtGate(ctx)
  changeLog.record('s-m1', 10, ['src/web/a.ts', 'src/web/deep/b.ts'])
  changeLog.record('s-m1', 30, ['.dsh-myteam/artifacts/big.log']) // 插件目录，豁免

  const result = await tasks.completeTask(await projectionOf(store), captain, { taskId: 't1', attemptId: 't1#1' })
  assert.equal(result.ok, true)
  assert.equal((await projectionOf(store)).entities.get('task__t1').data.status, 'done')
})

test('the audit only looks at the attempt range, not the whole session history', async () => {
  const ctx = setup()
  const { store, changeLog, tasks } = ctx
  await seatAtGate(ctx)
  // 这次 attempt 从 seq 5 开始；这两条都在区间外（之前/之后）
  changeLog.record('s-m1', 1, ['src/server/old.ts'])
  changeLog.record('s-m1', 99, ['src/server/later.ts'])

  const result = await tasks.completeTask(await projectionOf(store), captain, { taskId: 't1', attemptId: 't1#1' })
  assert.equal(result.ok, true, 'a range that starts at fromSeq is what makes T9 meaningful')
})

test('evidence naming a file outside the write set refuses the completion', async () => {
  const ctx = setup()
  const { store, changeLog, tasks, member } = ctx
  await seatAtGate(ctx)
  changeLog.record('s-m1', 10, ['src/web/a.ts'])

  await member.recordEvidence(await projectionOf(store), m1, {
    taskId: 't1',
    attemptId: 't1#1',
    kind: 'file',
    summary: '顺手删了个服务端文件',
    ref: { path: 'src/server/secret.ts' },
  })

  const result = await tasks.completeTask(await projectionOf(store), captain, { taskId: 't1', attemptId: 't1#1' })
  assert.equal(/** @type {any} */ (result).error.code, 'OUT_OF_SCOPE_WRITE')
  assert.match(/** @type {any} */ (result).error.message, /evidence/)
})

test('a change log that throws is a read failure, not a silent pass', async () => {
  const ctx = setup()
  const { store, tasks } = ctx
  await seatAtGate(ctx)

  const broken = {
    async changedFiles() {
      throw new Error('session gone')
    },
  }
  const guarded = createTaskCommands({ store, ids: new SeqIds(), clock: new FrozenClock(10_000), changeLog: broken })
  const result = await guarded.completeTask(await projectionOf(store), captain, { taskId: 't1', attemptId: 't1#1' })
  assert.equal(/** @type {any} */ (result).error.code, 'STORE_READ_FAILED')
  assert.match(/** @type {any} */ (result).error.message, /session gone/)
})

test('scopeOf refuses an attempt that has not been submitted: there is no right edge yet (T9)', async () => {
  const ctx = setup()
  const { store, clock, tasks } = ctx
  await store.append(makeEvent({ type: 'team.created', kind: 'team', id: 'core', revision: 1, at: clock.now(), payload: { name: '核心队', goal: 'x', captainSession: { host: 'dsh', id: 's' } } }))
  await store.append(makeEvent({ type: 'member.appointed', kind: 'member', id: 'm1', revision: 1, at: clock.now(), payload: { teamId: 'core', roleId: 'r', roleHash: 'h', instanceName: 'i', writeSet: { patterns: ['src/web/**'] }, sessionRef: SESSION } }))
  await store.append(makeEvent({ type: 'task.created', kind: 'task', id: 't1', revision: 1, at: clock.now(), payload: { title: 'x', acceptance: ['a'], priority: 1 } }))
  await tasks.assignTask(await projectionOf(store), captain, { taskId: 't1', memberId: 'm1', fromSeq: 5, zoneMap })

  const result = await tasks.scopeOf(await projectionOf(store), { taskId: 't1', attemptId: 't1#1' })
  assert.equal(/** @type {any} */ (result).error.code, 'TASK_NOT_READY')
  assert.match(/** @type {any} */ (result).error.message, /toSeq/)
})
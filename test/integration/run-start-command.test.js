import test from 'node:test'
import assert from 'node:assert/strict'

import { createRunCommands } from '../../src/app/run-commands.js'
import { createRunStartCommand } from '../../src/app/run-start-command.js'
import { foldEvents } from '../../src/domain/projection/index.js'
import { FrozenClock, MemoryEventStore, SeqIds } from '../fakes/ports.js'
import { captainActor, teamCreated } from '../fakes/events.js'

const captain = captainActor('core')

/**
 * 一个"能 refresh 的 runtime"：它就是 index.js 里 `ProjectRuntime` 的窄替身，
 * 只保留命令处理器真正用到的那两样（`refresh` 与 `projection`）。
 */
function setup() {
  const store = new MemoryEventStore()
  const ids = new SeqIds()
  const clock = new FrozenClock(30_000)
  const runs = createRunCommands({ store, ids, clock })

  /** @type {any} */
  const runtime = {
    projection: null,
    async refresh() {
      const scanned = await store.scanAll()
      if (!scanned.ok) return scanned
      const folded = foldEvents(/** @type {any} */ (scanned).value)
      if (!folded.ok) return folded
      runtime.projection = /** @type {any} */ (folded).value
      return folded
    },
  }

  const handle = createRunStartCommand({ runtime, runs })

  return { store, ids, clock, runs, runtime, handle }
}

/** 建队 → 建一个 planned Run → 折好投影，返回 runId */
async function seedPlannedRun(ctx) {
  await ctx.store.append(teamCreated())
  const folded = await ctx.runtime.refresh()
  assert.equal(folded.ok, true)

  const created = await ctx.runs.createRun(ctx.runtime.projection, captain, {
    teamId: 'core',
    workflowId: 'wf-test',
    workflowRevision: 1,
    workflowHash: 'hash-1',
    configRev: 1,
    completionCondition: 'taskMap 里每个任务都 done',
  })
  assert.equal(created.ok, true, JSON.stringify(created))
  await ctx.runtime.refresh()
  return created.value.runId
}

async function countEvents(store) {
  const scanned = await store.scanAll()
  assert.equal(scanned.ok, true)
  return /** @type {any} */ (scanned).value.length
}

test('run-start: 人类批准后 planned → running，事件主体是 human', async () => {
  const ctx = setup()
  const runId = await seedPlannedRun(ctx)
  const before = await countEvents(ctx.store)

  const result = await ctx.handle(JSON.stringify({ runId }))

  assert.equal(result.kind, 'success')
  assert.match(result.text, new RegExp(runId))
  assert.equal(await countEvents(ctx.store), before + 1)

  const record = ctx.runtime.projection.entities.get(`run__${runId}`)
  assert.equal(record.data.status, 'running')

  const scanned = await ctx.store.scanAll()
  const started = /** @type {any} */ (scanned).value.find((event) => event.type === 'run.started')
  assert.equal(started.actor.kind, 'human', 'run.started 的主体必须是 human，不能是队长')
})

test('run-start: 坏 JSON 被拒，且一条事件都不写', async () => {
  const ctx = setup()
  await seedPlannedRun(ctx)
  const before = await countEvents(ctx.store)

  const result = await ctx.handle('{runId:')

  assert.equal(result.kind, 'error')
  assert.match(result.text, /JSON/)
  assert.equal(await countEvents(ctx.store), before)
})

test('run-start: 缺 runId / 参数不是对象都被拒', async () => {
  const ctx = setup()
  await seedPlannedRun(ctx)
  const before = await countEvents(ctx.store)

  for (const raw of ['{}', '[]', '{"runId":""}', '{"runId":42}', '"run-1"']) {
    const result = await ctx.handle(raw)
    assert.equal(result.kind, 'error', `raw=${raw} 应该被拒`)
  }
  assert.equal(await countEvents(ctx.store), before)
})

test('run-start: 不存在的 Run 返回 NOT_FOUND，不写事件', async () => {
  const ctx = setup()
  await seedPlannedRun(ctx)
  const before = await countEvents(ctx.store)

  const result = await ctx.handle(JSON.stringify({ runId: 'run-404' }))

  assert.equal(result.kind, 'error')
  assert.match(result.text, /NOT_FOUND/)
  assert.equal(await countEvents(ctx.store), before)
})

test('run-start: 已经在跑的 Run 被 runTransition 拒（INVALID_TRANSITION），不写事件', async () => {
  const ctx = setup()
  const runId = await seedPlannedRun(ctx)
  const first = await ctx.handle(JSON.stringify({ runId }))
  assert.equal(first.kind, 'success')
  const before = await countEvents(ctx.store)

  const second = await ctx.handle(JSON.stringify({ runId }))

  assert.equal(second.kind, 'error')
  assert.match(second.text, /INVALID_TRANSITION/)
  assert.equal(await countEvents(ctx.store), before)
})

test('run-start: 命令里硬编码的是 human 主体，不是调用方自报的身份', async () => {
  // 这条是防止有人"顺手"把 actor 改成从 invocation 解析：命令只能代表人。
  // 只要 handler 的签名里没有 actor 参数，这条就成立。
  const ctx = setup()
  const runId = await seedPlannedRun(ctx)
  const result = await ctx.handle(JSON.stringify({ runId }), {
    kind: 'captain',
    teamId: 'core',
    session: { host: 'dsh', id: 's-cap' },
    generation: 1,
  })
  assert.equal(result.kind, 'success')

  const scanned = await ctx.store.scanAll()
  const started = /** @type {any} */ (scanned).value.find((event) => event.type === 'run.started')
  assert.deepEqual(started.actor, { kind: 'human' })
})
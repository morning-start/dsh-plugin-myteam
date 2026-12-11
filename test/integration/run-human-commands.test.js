import test from 'node:test'
import assert from 'node:assert/strict'

import { createRunCommands } from '../../src/app/run-commands.js'
import { createRunCancelCommand, createRunCloseCommand } from '../../src/app/run-human-commands.js'
import { foldEvents } from '../../src/domain/projection/index.js'
import { FrozenClock, MemoryEventStore, SeqIds } from '../fakes/ports.js'
import { captainActor, makeEvent, memberActor, teamCreated } from '../fakes/events.js'

const captain = captainActor('core')

/** 只保留命令处理器用到的东西：refresh 与 projection。 */
function setup(overrides = {}) {
  const store = new MemoryEventStore()
  const ids = new SeqIds()
  const clock = new FrozenClock(40_000)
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
  const close = createRunCloseCommand({ runtime, runs: { ...runs, ...(overrides.close ?? {}) } })
  const cancel = createRunCancelCommand({ runtime, runs: { ...runs, ...(overrides.cancel ?? {}) } })
  return { store, ids, clock, runs, runtime, close, cancel }
}

/** 建一条 planned Run（无任务映射）并折好投影。 */
async function seedPlannedRun(ctx) {
  await ctx.store.append(teamCreated())
  const refreshed = await ctx.runtime.refresh()
  assert.equal(refreshed.ok, true)
  const created = await ctx.runs.createRun(ctx.runtime.projection, captain, {
    teamId: 'core',
    workflowId: 'wf-test',
    workflowRevision: 1,
    workflowHash: `sha256:${'a'.repeat(64)}`,
    configRev: 1,
    completionCondition: '每个任务都有证据',
  })
  assert.equal(created.ok, true, JSON.stringify(created))
  // 写完之后要再折一次：createRun 返回的新投影不会自动回到 runtime.projection
  const after = await ctx.runtime.refresh()
  assert.equal(after.ok, true)
  return created.value.runId
}

test('the human close command runs as a human and refreshes the projection', async () => {
  /** @type {any[]} */
  const seen = []
  const ctx = setup({
    close: {
      async completeRun(_projection, actor, input) {
        seen.push({ actor, input })
        return { ok: true, value: { runId: input.runId } }
      },
    },
  })
  const runId = await seedPlannedRun(ctx)

  const reply = await ctx.close(`{"runId":"${runId}"}`)
  assert.equal(reply.kind, 'success')
  assert.match(reply.text, /已收口/)
  assert.match(reply.text, /actor=human/)
  assert.equal(seen[0].actor.kind, 'human', '命令入口必须以 human 身份写事件')
  assert.equal(seen[0].input.runId, runId)
  assert.ok(ctx.runtime.projection, '收口后要刷新投影，否则面板还显示旧的 running')
})

test('a refused close carries the code and writes nothing', async () => {
  const ctx = setup({
    close: {
      async completeRun() {
        return { ok: false, error: { code: 'RUN_NOT_READY', message: '任务 task-9 还没 done', retryable: true } }
      },
    },
  })
  const reply = await ctx.close('{"runId":"run-1"}')
  assert.equal(reply.kind, 'error')
  assert.match(reply.text, /RUN_NOT_READY/)
  assert.match(reply.text, /task-9/)
  assert.equal(ctx.store.size, 0, '被拒绝时一条事件都不能写')
})

test('the cancel command defaults the reason, because run.cancelled requires one', async () => {
  /** @type {any[]} */
  const seen = []
  const ctx = setup({
    cancel: {
      async cancelRun(_projection, actor, input) {
        seen.push({ actor, input })
        return { ok: true, value: { runId: input.runId } }
      },
    },
  })
  const withoutReason = await ctx.cancel('{"runId":"run-9"}')
  assert.equal(withoutReason.kind, 'success')
  assert.equal(seen[0].actor.kind, 'human')
  assert.equal(seen[0].input.reason, '人类在面板上终止')

  const withReason = await ctx.cancel('{"runId":"run-9","reason":"需求撤了"}')
  assert.equal(withReason.kind, 'success')
  assert.equal(seen[1].input.reason, '需求撤了')
})

test('both commands explain how to call them instead of guessing', async () => {
  const ctx = setup()
  for (const [handler, name] of [
    [ctx.close, 'myteam_run_close'],
    [ctx.cancel, 'myteam_run_cancel'],
  ]) {
    const empty = await handler('')
    assert.equal(empty.kind, 'error')
    assert.match(empty.text, new RegExp(name))

    const badJson = await handler('{oops}')
    assert.equal(badJson.kind, 'error')
    assert.match(badJson.text, /JSON/)

    const missing = await handler('{}')
    assert.equal(missing.kind, 'error')
    assert.match(missing.text, /缺少 runId/)
  }
})

test('the human and the captain may both cancel a run; a member may not', async () => {
  const ctx = setup()
  const runId = await seedPlannedRun(ctx)

  const byMember = await ctx.runs.cancelRun(ctx.runtime.projection, memberActor('m1'), { runId, reason: 'x' })
  assert.equal(byMember.ok, false)
  assert.equal(/** @type {any} */ (byMember).error.code, 'FORBIDDEN')

  const byHuman = await ctx.runs.cancelRun(ctx.runtime.projection, { kind: 'human', userId: 'u1' }, { runId, reason: '需求撤了' })
  assert.equal(byHuman.ok, true, JSON.stringify(byHuman))
  assert.equal(/** @type {any} */ (byHuman).value.event.payload.reason, '需求撤了')

  const afterCancel = await ctx.runtime.refresh()
  assert.equal(afterCancel.ok, true)
  assert.equal(ctx.runtime.projection.entities.get(`run__${runId}`).data.status, 'cancelled')
})

test('a human can close a running run whose tasks are all done, and the event says human', async () => {
  const ctx = setup()
  const runId = await seedPlannedRun(ctx)

  // 一条走完的任务：created → assigned → evidence → submitted → verdict(pass) → completed
  const taskId = 'task-1-done'
  const at = (n) => 50_000 + n
  await ctx.store.append(makeEvent({ type: 'task.created', kind: 'task', id: taskId, revision: 1, at: at(1), payload: { title: '做完的活', acceptance: ['能跑'], priority: 1, deps: [] } }))
  await ctx.store.append(makeEvent({ type: 'task.assigned', kind: 'task', id: taskId, revision: 2, at: at(2), payload: { memberId: 'm1', attemptId: `${taskId}#1`, fromSeq: 0 } }))
  await ctx.store.append(makeEvent({ type: 'evidence.recorded', kind: 'evidence', id: 'e-1', revision: 1, at: at(3), actor: memberActor('m1'), payload: { taskId, attemptId: `${taskId}#1`, kind: 'note', summary: '做完了' } }))
  await ctx.store.append(makeEvent({ type: 'task.submitted', kind: 'task', id: taskId, revision: 3, at: at(4), payload: { attemptId: `${taskId}#1`, toSeq: 1 } }))
  await ctx.store.append(makeEvent({ type: 'task.verdict', kind: 'task', id: taskId, revision: 4, at: at(5), payload: { attemptId: `${taskId}#1`, outcome: 'pass', decision: 'pass' } }))
  await ctx.store.append(makeEvent({ type: 'task.completed', kind: 'task', id: taskId, revision: 5, at: at(6), payload: { attemptId: `${taskId}#1` } }))

  assert.equal((await ctx.runtime.refresh()).ok, true)
  const updated = await ctx.runs.updateRun(ctx.runtime.projection, captain, {
    runId,
    taskMapDelta: { set: [{ templateKey: 'T1', taskIds: [taskId] }] },
  })
  assert.equal(updated.ok, true, JSON.stringify(updated))
  assert.equal((await ctx.runtime.refresh()).ok, true)

  const started = await ctx.runs.startRun(ctx.runtime.projection, { kind: 'human' }, { runId })
  assert.equal(started.ok, true, JSON.stringify(started))
  assert.equal((await ctx.runtime.refresh()).ok, true)

  const closed = await ctx.runs.completeRun(ctx.runtime.projection, { kind: 'human', userId: 'u1' }, { runId })
  assert.equal(closed.ok, true, JSON.stringify(closed))
  assert.equal(/** @type {any} */ (closed).value.event.payload.completionRevision, 1)

  const after = await ctx.runtime.refresh()
  assert.equal(after.ok, true)
  assert.equal(ctx.runtime.projection.entities.get(`run__${runId}`).data.status, 'completed')
})
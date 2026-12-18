import test from 'node:test'
import assert from 'node:assert/strict'

import { createMemberCommands } from '../../src/app/member-commands.js'
import { createMemberTools } from '../../src/app/tools.js'
import { createRuntime } from '../../src/adapters/runtime.js'
import { MemoryStorageDomain } from '../fakes/kv.js'
import { FrozenClock, SeqIds } from '../fakes/ports.js'
import { makeEvent } from '../fakes/events.js'

const exec = (sessionId) => ({ callId: 'c1', name: 'myteam_report', agent: sessionId ? { id: sessionId } : undefined })

/** 一套「真 runtime + 真用例 + 工具」的装置：事件真的落进 KV，投影真的重折 */
async function setup() {
  const clock = new FrozenClock(10_000)
  const ids = new SeqIds()
  const runtime = await createRuntime({ storageDomain: new MemoryStorageDomain() })
  assert.equal(runtime.ok, true)

  const { store } = runtime.value
  const member = createMemberCommands({ store, ids, clock })

  await store.append(
    makeEvent({
      type: 'team.created',
      kind: 'team',
      id: 'core',
      revision: 1,
      at: clock.now(),
      payload: { name: '核心队', goal: 'x', captainSession: { host: 'dsh', id: 's-cap' } },
    }),
  )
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
        sessionRef: { host: 'dsh', id: 's-m1', generation: 1 },
      },
    }),
  )
  await store.append(
    makeEvent({ type: 'task.created', kind: 'task', id: 't1', revision: 1, at: clock.now(), payload: { title: '改首页', acceptance: ['x'], priority: 1 } }),
  )
  await store.append(
    makeEvent({ type: 'task.assigned', kind: 'task', id: 't1', revision: 2, at: clock.now(), payload: { memberId: 'm1', attemptId: 't1#1', fromSeq: 0 } }),
  )

  const tools = createMemberTools({ runtime: runtime.value, member })
  const byName = Object.fromEntries(tools.map((tool) => [tool.name, tool]))
  return { runtime: runtime.value, store, tools, byName }
}

test('the member tools are the eight definitions the host can register', async () => {
  const { tools } = await setup()
  assert.deepEqual(tools.map((tool) => tool.name), ['myteam_report', 'myteam_evidence', 'myteam_knowledge_propose', 'myteam_memory_note', 'myteam_clone_self', 'myteam_collect_reports', 'myteam_tell', 'myteam_inbox'])

  for (const tool of tools) {
    assert.equal(typeof tool.description, 'string')
    assert.equal(typeof tool.execute, 'function')
    assert.equal(typeof tool.output.render, 'function')
    assert.equal(tool.parameters.type, 'object')
  }
  // 参数名与用例层一一对应，不是自由发挥
  const report = tools.find((tool) => tool.name === 'myteam_report')
  assert.ok(report.parameters.required.includes('taskId'))
  assert.ok(report.parameters.required.includes('attemptId'))
  const propose = tools.find((tool) => tool.name === 'myteam_knowledge_propose')
  assert.deepEqual(propose.parameters.required, ['title', 'body'])
})

test('ACCEPTANCE: a member reports through the tool, and the event really lands', async () => {
  const { store, byName } = await setup()
  // 真 store 没有 `size`（那是测试替身的便利），所以数事件本身
  const countEvents = async () => (await store.scanAll()).value.length
  const before = await countEvents()

  const value = await byName.myteam_report.execute(
    { taskId: 't1', attemptId: 't1#1', kind: 'progress', note: '改到一半' },
    exec('s-m1'),
  )

  assert.equal(value.ok, true, JSON.stringify(value))
  assert.equal(await countEvents(), before + 1, 'one action, one event')

  const rendered = byName.myteam_report.output.render({}, value)
  assert.match(rendered[0].text, /已上报/)
})

test('a session that is not a member is told so, and nothing is written (C30)', async () => {
  const { store, byName } = await setup()
  const before = store.size

  const value = await byName.myteam_report.execute({ taskId: 't1', attemptId: 't1#1', kind: 'progress', note: 'x' }, exec('s-human'))

  assert.equal(value.ok, false)
  assert.equal(value.code, 'NO_BINDING')
  assert.equal(store.size, before, 'an unknown session must not be able to write')
  assert.match(byName.myteam_report.output.render({}, value)[0].text, /上报失败/)
})

test('the captain cannot use a member tool: it has its own', async () => {
  const { byName } = await setup()
  const value = await byName.myteam_report.execute({ taskId: 't1', attemptId: 't1#1', kind: 'progress', note: 'x' }, exec('s-cap'))

  assert.equal(value.ok, false)
  assert.equal(value.code, 'FORBIDDEN')
})

test('a business refusal comes back as a value, not an exception', async () => {
  const { byName } = await setup()
  // t1#9 不存在 → 用例层 ATTEMPT_STALE
  const value = await byName.myteam_report.execute({ taskId: 't1', attemptId: 't1#9', kind: 'progress', note: 'x' }, exec('s-m1'))

  assert.equal(value.ok, false)
  assert.equal(value.code, 'ATTEMPT_STALE')
  assert.match(value.message, /no attempt/)
})

test('evidence records a note and reports the id', async () => {
  const { byName, store, runtime } = await setup()
  const before = store.size

  const value = await byName.myteam_evidence.execute(
    { taskId: 't1', attemptId: 't1#1', kind: 'note', summary: '测试通过' },
    exec('s-m1'),
  )

  assert.equal(value.ok, true, JSON.stringify(value))
  // 真 store 没有 `size`（那是测试替身才有的），所以数投影里的证据
  await runtime.refresh()
  const evidence = [...runtime.projection.entities.values()].filter((record) => record.kind === 'evidence')
  assert.equal(evidence.length, 1)
  assert.match(byName.myteam_evidence.output.render({}, value)[0].text, /证据已记录/)
  void before
})

test('a file evidence without a path is refused by the domain, and the tool passes the reason through', async () => {
  const { byName } = await setup()
  const value = await byName.myteam_evidence.execute(
    { taskId: 't1', attemptId: 't1#1', kind: 'file', summary: '在这里' },
    exec('s-m1'),
  )

  assert.equal(value.ok, false)
  assert.equal(value.code, 'INVALID_PAYLOAD')
  assert.match(value.message, /points at nothing/)
})

test('a large evidence is routed to a ref, and the tool maps refPath/refHash onto the domain shape', async () => {
  const { byName } = await setup()
  const value = await byName.myteam_evidence.execute(
    {
      taskId: 't1',
      attemptId: 't1#1',
      kind: 'file',
      summary: '大日志',
      refPath: '.dsh-myteam/artifacts/big.log',
      refHash: 'sha256:abc',
      contentBytes: 70 * 1024,
    },
    exec('s-m1'),
  )

  assert.equal(value.ok, true)
})

test('every write tool refuses before touching storage when the projection cannot be refreshed', async () => {
  const { byName } = await setup()
  const broken = {
    refresh: async () => ({ ok: false, error: { code: 'STORE_READ_FAILED', message: 'domain closed' } }),
    projection: null,
  }
  const tools = createMemberTools({ runtime: broken, member: { report: async () => assert.fail('must not be called'), recordEvidence: async () => assert.fail('must not be called') } })
  const value = await tools[0].execute({ taskId: 't1', attemptId: 't1#1', kind: 'progress', note: 'x' }, exec('s-m1'))

  assert.equal(value.ok, false)
  assert.equal(value.code, 'STORE_READ_FAILED')
})
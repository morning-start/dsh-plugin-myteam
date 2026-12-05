import test from 'node:test'
import assert from 'node:assert/strict'

import { createAgents } from '../../src/adapters/agents.js'

/** 假宿主：只实现适配器真正用到的两个方法，并记下收到的参数 */
class FakeAgentsService {
  created = []
  resumed = []
  disposed = 0
  failWith = null

  async create(options) {
    if (this.failWith) throw new Error(this.failWith)
    this.created.push(options)
    return { agent: { id: options.sessionId }, dispose: async () => { this.disposed += 1 } }
  }

  async resume(options) {
    this.resumed.push(options)
    return { agent: { id: options.resumeSessionId }, dispose: async () => { this.disposed += 1 } }
  }
}

/** 假会话：只提供 snapshotEvents 与 seq（形状照 Session 的实测签名） */
class FakeSession {
  constructor(id, events) {
    this.id = id
    this.seq = events.length
    this.#events = events
  }

  #events

  snapshotEvents(from = 0, toExclusive = this.seq) {
    return this.#events.slice(from, toExclusive)
  }
}

const cwd = 'E:\\work'

test('spawn creates an agent through the host factory and reports no inherited context', async () => {
  const service = new FakeAgentsService()
  const agents = createAgents({ service, cwd })

  const result = await agents.spawn({ sessionId: 'session-m1' })

  assert.equal(result.ok, true)
  assert.deepEqual(result.value.session, { host: 'dsh', id: 'session-m1' })
  assert.equal(result.value.inheritedContext, false)
  assert.equal(result.value.presetApplied, false)

  const [options] = service.created
  assert.equal(options.sessionId, 'session-m1')
  assert.equal(options.meta.cwd, cwd)
  assert.equal(options.seed, undefined, 'a plain member starts with its own history')
  assert.equal(options.meta.parentSession, undefined)
})

test('a clone spawns with the body history as its seed, and is marked as inheriting (K1)', async () => {
  const service = new FakeAgentsService()
  const source = new FakeSession('session-m1', [{ type: 'turn/start' }, { type: 'user/message' }, { type: 'tool/call' }])
  const agents = createAgents({ service, sessions: { get: (id) => (id === 'session-m1' ? source : undefined) }, cwd })

  const result = await agents.spawn({ sessionId: 'session-m1-c1', inheritFrom: 'session-m1' })

  assert.equal(result.ok, true)
  assert.equal(result.value.inheritedContext, true, 'the clone carries the body context')

  const [options] = service.created
  assert.equal(options.meta.parentSession, 'session-m1')
  assert.equal(options.seed.length, 3)
  assert.equal(options.inheritedEventCount, 3)
  assert.equal(options.sessionId, 'session-m1-c1')
})

test('inheriting from a session that is not live is NOT_FOUND, not an empty seed', async () => {
  const service = new FakeAgentsService()
  const agents = createAgents({ service, sessions: { get: () => undefined }, cwd })

  const result = await agents.spawn({ sessionId: 'session-x', inheritFrom: 'session-gone' })

  assert.equal(result.error.code, 'NOT_FOUND')
  assert.match(result.error.message, /not live/)
  assert.equal(service.created.length, 0, 'do not create an agent we cannot give context to')
})

test('a preset is passed as agentPreset, and resolving create means the factory accepted it', async () => {
  const service = new FakeAgentsService()
  const agents = createAgents({ service, cwd })

  const result = await agents.spawn({ sessionId: 'session-m1', preset: 'myteam-member' })
  assert.equal(result.value.presetApplied, true)
  assert.equal(service.created[0].meta.agentPreset, 'myteam-member')
})

test('the setup callback is handed to the factory: that is where member tools and guards go', async () => {
  const service = new FakeAgentsService()
  const setup = () => undefined
  const agents = createAgents({ service, cwd, setup })

  await agents.spawn({ sessionId: 'session-m1' })
  assert.equal(service.created[0].setup, setup)
})

test('a host that refuses to create is INTERNAL, because the contract has no better code', async () => {
  const service = new FakeAgentsService()
  service.failWith = 'preset "nope" is not registered'
  const agents = createAgents({ service, cwd })

  const result = await agents.spawn({ sessionId: 'session-m1', preset: 'nope' })
  assert.equal(result.error.code, 'INTERNAL')
  assert.match(result.error.message, /nope/)
})

test('release disposes the handle once and stays idempotent', async () => {
  const service = new FakeAgentsService()
  const agents = createAgents({ service, cwd })
  await agents.spawn({ sessionId: 'session-m1' })

  assert.equal((await agents.release({ host: 'dsh', id: 'session-m1' })).ok, true)
  assert.equal(service.disposed, 1)

  // 第二次释放：不抛错，也不再动宿主
  assert.equal((await agents.release({ host: 'dsh', id: 'session-m1' })).ok, true)
  assert.equal(service.disposed, 1)
})

test('resume goes through the host resume path', async () => {
  const service = new FakeAgentsService()
  const agents = createAgents({ service, cwd })

  const result = await agents.resume({ host: 'dsh', id: 'session-old' })
  assert.equal(result.ok, true)
  assert.equal(service.resumed[0].resumeSessionId, 'session-old')
})

test('interrupt goes through subagents.interruptByUser, which needs only a session id (U-14)', async () => {
  const interrupted = []
  const agents = createAgents({
    service: new FakeAgentsService(),
    cwd,
    subagents: { interruptByUser: (id) => { interrupted.push(id); return { accepted: true } } },
  })

  const result = await agents.interrupt({ host: 'dsh', id: 'session-m1' }, '队长撤了任务')

  assert.equal(result.ok, true)
  assert.deepEqual(interrupted, ['session-m1'])
  assert.equal(result.value.interrupted, true)
})

test('interrupt goes through subagents.interrupt with the { kind: "user" } authority', async () => {
  const calls = []
  const agents = createAgents({
    service: new FakeAgentsService(),
    cwd,
    subagents: { interrupt: (id, authority) => calls.push([id, authority]) },
  })

  const result = await agents.interrupt({ host: 'dsh', id: 'session-m1' }, 'x')
  assert.equal(result.ok, true)
  // SubagentInterruptAuthority = { kind: 'user' } | { kind: 'ancestor', agent }
  assert.deepEqual(calls, [['session-m1', { kind: 'user' }]])
})

test('deliver sends one text block through subagents.sendMessage (the member will not poll on its own)', async () => {
  const sent = []
  const agents = createAgents({
    service: new FakeAgentsService(),
    cwd,
    agents: { get: (id) => ({ id, live: true }) },
    subagents: {
      sendMessage: async (sender, targetId, content, options) => {
        sent.push({ sender, targetId, content, options })
        return 'message-1'
      },
    },
  })

  const result = await agents.deliver({ from: 'session-cap', to: 'session-m1', text: '干活' })

  assert.equal(result.ok, true)
  assert.equal(sent.length, 1)
  assert.equal(sent[0].targetId, 'session-m1')
  assert.deepEqual(sent[0].content, [{ type: 'text', text: '干活' }])
  assert.equal(sent[0].sender.live, true, 'the live Agent is passed when the registry has it')
  // `SubagentSendMessageOptions` 只有 `signal` 一个字段，而且**必填**：
  // 传 `{}` 会在宿主里炸在 `options.signal.throwIfAborted()` 上（真机踩过）
  assert.equal(typeof sent[0].options?.signal?.aborted, 'boolean', 'a real AbortSignal is passed')
})

test('deliver falls back to a bare { id } sender when the agent is not live', async () => {
  const sent = []
  const agents = createAgents({
    service: new FakeAgentsService(),
    cwd,
    agents: { get: () => undefined },
    subagents: { sendMessage: async (sender, targetId) => { sent.push({ sender, targetId }); return 'm' } },
  })

  const result = await agents.deliver({ from: 'session-cap', to: 'session-m1', text: 'x' })
  assert.equal(result.ok, true)
  // Agent 的目录声明就是 { readonly id }，所以这个替代在形状上是等价的
  assert.deepEqual(sent[0].sender, { id: 'session-cap' })
})

test('deliver refuses loudly rather than letting the captain believe the member was told', async () => {
  const agents = createAgents({ service: new FakeAgentsService(), cwd })
  const result = await agents.deliver({ from: 'session-cap', to: 'session-m1', text: 'x' })

  assert.equal(result.ok, false)
  assert.match(result.error.message, /sendMessage/)
})

test('a sendMessage that throws becomes a failure with the reason, not a silent success', async () => {
  const agents = createAgents({
    service: new FakeAgentsService(),
    cwd,
    subagents: { sendMessage: async () => { throw new Error('target session is not live') } },
  })

  const result = await agents.deliver({ from: 'session-cap', to: 'session-m1', text: 'x' })
  assert.equal(result.ok, false)
  assert.match(result.error.message, /not live/)
})

test('interrupt refuses instead of pretending when no interrupt path is wired', async () => {
  const agents = createAgents({ service: new FakeAgentsService(), cwd })
  const result = await agents.interrupt({ host: 'dsh', id: 'session-m1' }, '队长撤了任务')

  assert.equal(result.ok, false)
  assert.equal(result.error.code, 'INTERNAL')
  assert.match(result.error.message, /U-14/)
  assert.match(result.error.message, /subagents\.interrupt/)
  assert.match(result.error.message, /was not stopped/)
})

test('spawn without a sessionId is a payload error, so a caller cannot create an unrecordable agent', async () => {
  const service = new FakeAgentsService()
  const agents = createAgents({ service, cwd })
  const result = await agents.spawn({})
  assert.equal(result.error.code, 'INVALID_PAYLOAD')
  assert.equal(service.created.length, 0)
})
test('a member with a live parent goes through startActivation, so it can be delivered to', async () => {
  const service = new FakeAgentsService()
  const live = { id: 'session-cap' }
  const calls = []
  const activated = []
  const agents = createAgents({
    service,
    agents: { get: (id) => (id === 'session-cap' ? live : undefined) },
    subagents: {
      startActivation: async (spec) => {
        calls.push(spec)
        return { childId: 'session-m1', dispose: async () => {} }
      },
    },
    cwd,
    onSpawnStart: (id, role) => activated.push({ id, role }),
    onSpawnFail: (id) => activated.push({ fail: id }),
  })

  const role = { id: 'code-front', profile: { name: '前端专家', purpose: '把界面做到能交付', instructions: '你负责 Web 前端。' } }
  const result = await agents.spawn({ sessionId: 'session-m1', parentSessionId: 'session-cap', role })

  assert.equal(result.ok, true, JSON.stringify(result))
  assert.equal(result.value.managed, true)
  assert.deepEqual(result.value.session, { host: 'dsh', id: 'session-m1' })
  assert.equal(service.created.length, 0, 'the managed path must not also create a plain agent')
  const [spec] = calls
  assert.equal(spec.provider, 'spawn')
  assert.equal(spec.childId, 'session-m1')
  assert.equal(spec.parent, live)
  assert.equal(spec.delivery, 'caller')
  assert.equal(Array.isArray(spec.prompt), true)
  assert.deepEqual(activated, [{ id: 'session-m1', role }], '创建前把成员的角色交给钩子，人设与工具面按角色注入')
})

test('without a live parent the spawn falls back to agents.create and says it is not managed', async () => {
  const service = new FakeAgentsService()
  const agents = createAgents({
    service,
    agents: { get: () => undefined },
    subagents: { startActivation: async () => ({ childId: 'x', dispose: async () => {} }) },
    cwd,
  })

  const result = await agents.spawn({ sessionId: 'session-m1', parentSessionId: 'session-cap' })

  assert.equal(result.ok, true)
  assert.equal(result.value.managed, false)
  assert.equal(service.created.length, 1)
})

test('a manager rejection is reported and the pending registration is withdrawn', async () => {
  const service = new FakeAgentsService()
  const seen = []
  const agents = createAgents({
    service,
    agents: { get: () => ({ id: 'session-cap' }) },
    subagents: {
      startActivation: async () => {
        throw new Error('no supported continuation state')
      },
    },
    cwd,
    onSpawnStart: (id) => seen.push('start:' + id),
    onSpawnFail: (id) => seen.push('fail:' + id),
  })

  const result = await agents.spawn({ sessionId: 'session-m1', parentSessionId: 'session-cap' })

  assert.equal(result.ok, false)
  assert.match(result.error.message, /no supported continuation state/)
  assert.deepEqual(seen, ['start:session-m1', 'fail:session-m1'])
  assert.equal(service.created.length, 0)
})

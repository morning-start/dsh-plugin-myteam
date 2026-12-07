import test from 'node:test'
import assert from 'node:assert/strict'

import { createAgentLogCommand, createMemberLogCommand } from '../../src/app/member-log-command.js'

function projectionWithMembers() {
  return {
    entities: new Map([
      ['member__member-1', { state: 'ok', data: { id: 'member-1', sessionRef: { id: 'session-2', generation: 1 } } }],
      ['member__member-2', { state: 'ok', data: { id: 'member-2', sessionRef: null } }],
      ['team__team-1', { state: 'ok', data: { id: 'team-1' } }],
    ]),
  }
}

function command() {
  return createMemberLogCommand({
    runtime: { projection: projectionWithMembers() },
    sessionsGet: (id) =>
      id === 'session-2'
        ? {
            eventsSnapshot: [
              { type: 'user/message', payload: { text: '做一下 hello' } },
              { type: 'tool/call', payload: { name: 'write', path: 'src/hello.js' } },
              { type: 'turn/end', payload: {} },
            ],
          }
        : null,
  })
}

test('member log returns the recent events of a member session', async () => {
  const result = await command()(JSON.stringify({ sessionId: 'session-2' }))
  assert.equal(result.kind, 'success')
  assert.match(result.text, /做一下 hello/)
  assert.match(result.text, /write/)
  assert.equal(result.events.length, 3)
})

test('a session that is not a member session is refused', async () => {
  const result = await command()(JSON.stringify({ sessionId: 'session-9' }))
  assert.equal(result.kind, 'error')
  assert.match(result.text, /不是本项目的成员会话/)
})

test('a member session that is not loaded says so instead of pretending it is empty', async () => {
  const cmd = createMemberLogCommand({
    runtime: { projection: projectionWithMembers() },
    sessionsGet: () => null,
  })
  const result = await cmd(JSON.stringify({ sessionId: 'session-2' }))
  assert.equal(result.kind, 'error')
  assert.match(result.text, /没有加载/)
})
test('an unloaded member session is resumed once before reading', async () => {
  let loaded = false
  const cmd = createMemberLogCommand({
    runtime: { projection: projectionWithMembers() },
    sessionsGet: (id) =>
      loaded && id === 'session-2'
        ? { eventsSnapshot: [{ type: 'assistant/message', payload: { text: '回来了' } }] }
        : null,
    ensureLoaded: async (id) => {
      if (id === 'session-2') loaded = true
    },
  })
  const result = await cmd(JSON.stringify({ sessionId: 'session-2' }))
  assert.equal(result.kind, 'success')
  assert.match(result.text, /回来了/)
})

test('model content blocks are flattened into readable text, not raw JSON', async () => {
  const cmd = createMemberLogCommand({
    runtime: { projection: projectionWithMembers() },
    sessionsGet: () => ({
      eventsSnapshot: [
        {
          type: 'assistant/message',
          payload: {
            // 一行写完：session-message-identity 规则只看 `role:` 所在行里那个对象有没有 `id`，
            // 跨行的对象它看不见——所以这里压成一行，顺便也更贴近真实事件（真事件必带 id）。
            message: { id: 'msg-1', role: 'assistant', content: [{ type: 'reasoning', text: '先读文件' }, { type: 'tool-call', name: 'read' }, { type: 'text', text: '读完了' }] },
          },
        },
      ],
    }),
  })
  const result = await cmd(JSON.stringify({ sessionId: 'session-2' }))
  assert.equal(result.kind, 'success')
  assert.match(result.text, /读完了/)
  assert.match(result.text, /→ read/)
  assert.doesNotMatch(result.text, /"type":"text"/)
})

test('agent log reads any loaded session (ad-hoc subagents have no member record)', async () => {
  const cmd = createAgentLogCommand({
    sessionsGet: (id) =>
      id === 'session-x'
        ? { eventsSnapshot: [{ type: 'assistant/message', payload: { message: { content: [{ type: 'text', text: '临时子代理在做' }] } } }] }
        : null,
  })
  const result = await cmd(JSON.stringify({ sessionId: 'session-x' }))
  assert.equal(result.kind, 'success')
  assert.match(result.text, /临时子代理在做/)
})

test('agent log says so when the session is not loaded', async () => {
  const cmd = createAgentLogCommand({ sessionsGet: () => null })
  const result = await cmd(JSON.stringify({ sessionId: 'session-y' }))
  assert.equal(result.kind, 'error')
  assert.match(result.text, /没有加载/)
})

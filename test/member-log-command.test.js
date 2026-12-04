import test from 'node:test'
import assert from 'node:assert/strict'

import { createMemberLogCommand } from '../src/app/member-log-command.js'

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
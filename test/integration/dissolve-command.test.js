import test from 'node:test'
import assert from 'node:assert/strict'

import { createDissolveCommand } from '../../src/app/dissolve-command.js'

function setup(result = { ok: true, value: { teamId: 'team-1' } }, options = {}) {
  const calls = []
  const interrupts = []
  const projection = {
    entities: new Map(
      Object.entries(options.members ?? {}).map(([id, sessionId]) => [
        `member__${id}`,
        { kind: 'member', id, revision: 1, state: 'ok', data: { id, sessionRef: sessionId ? { host: 'dsh', id: sessionId } : null } },
      ]),
    ),
  }
  const runtime = {
    async refresh() {
      return { ok: true, value: {} }
    },
    projection,
  }
  const teams = {
    async dissolveTeam(_projection, actor, input) {
      calls.push({ projection: _projection, actor, input })
      return result
    },
  }
  const agents = options.noAgents
    ? undefined
    : {
        async interrupt(session, reason) {
          interrupts.push({ session, reason })
          if (options.interruptFails?.includes(session.id)) return { ok: false, error: { code: 'INTERNAL', message: 'gone' } }
          return { ok: true }
        },
      }
  return { calls, interrupts, runtime, teams, handle: createDissolveCommand({ runtime, teams, agents }) }
}

test('bare, bad JSON and missing teamId are refused before anything is written', async () => {
  const { calls, handle } = setup()
  assert.equal((await handle('')).kind, 'error')
  assert.equal((await handle('{teamId}')).kind, 'error')
  assert.equal((await handle('{"reason":"x"}')).kind, 'error')
  assert.equal(calls.length, 0)
})

test('a human dissolve writes through and reports the team id', async () => {
  const { calls, handle } = setup()
  const result = await handle('{"teamId":"team-1","reason":"交付完成"}')
  assert.equal(result.kind, 'success')
  assert.match(result.text, /team-1/)
  assert.equal(calls.length, 1)
  assert.deepEqual(calls[0].actor, { kind: 'human' })
  assert.equal(calls[0].input.reason, '交付完成')
  assert.equal(calls[0].input.force, false, 'force defaults to false — draining is the normal path')
})

test('a refused dissolve reports code and message instead of pretending success', async () => {
  const { handle } = setup({ ok: false, error: { code: 'FORBIDDEN', message: 'only a human can dissolve a team' } })
  const result = await handle('{"teamId":"team-1"}')
  assert.equal(result.kind, 'error')
  assert.match(result.text, /FORBIDDEN/)
})

test('TEAM_BUSY is relayed with its next step, not swallowed as a generic failure', async () => {
  const { handle } = setup({
    ok: false,
    error: {
      code: 'TEAM_BUSY',
      message: 'team "team-1" still has 1 open attempt(s): t1/t1#1. Revoke them first (myteam_task_revoke) or let them finish; force does not override this.',
    },
  })
  const result = await handle('{"teamId":"team-1","force":true}')
  assert.equal(result.kind, 'error')
  assert.match(result.text, /open attempt/)
  assert.match(result.text, /myteam_task_revoke/, 'the user is told what to do next')
})

test('force is passed through, and the members it names really get interrupted', async () => {
  const { calls, interrupts, handle } = setup(
    { ok: true, value: { teamId: 'team-1', stoppedMembers: ['m1', 'm2'] } },
    { members: { m1: 's-m1', m2: 's-m2' } },
  )
  const result = await handle('{"teamId":"team-1","force":true}')
  assert.equal(result.kind, 'success')
  assert.equal(calls[0].input.force, true)
  assert.deepEqual(interrupts.map((item) => item.session.id), ['s-m1', 's-m2'])
  assert.match(result.text, /已请求叫停 2 名成员/)
})

test('a member without a session is reported as not stopped, but the dissolve still succeeds', async () => {
  const { handle } = setup(
    { ok: true, value: { teamId: 'team-1', stoppedMembers: ['m1', 'm3'] } },
    { members: { m1: 's-m1', m3: null } },
  )
  const result = await handle('{"teamId":"team-1","force":true}')
  assert.equal(result.kind, 'success', 'the team IS dissolved; a missing session must not undo that')
  assert.match(result.text, /已请求叫停 1 名成员/)
  assert.match(result.text, /m3（没有会话）/)
})

test('an interrupt that fails is named instead of being counted as stopped', async () => {
  const { handle } = setup(
    { ok: true, value: { teamId: 'team-1', stoppedMembers: ['m1', 'm2'] } },
    { members: { m1: 's-m1', m2: 's-m2' }, interruptFails: ['s-m2'] },
  )
  const result = await handle('{"teamId":"team-1","force":true}')
  assert.equal(result.kind, 'success')
  assert.match(result.text, /已请求叫停 1 名成员/)
  assert.match(result.text, /m2（INTERNAL）/)
})

test('without an agents service the dissolve still lands, and says the sessions were not stopped', async () => {
  const { handle } = setup(
    { ok: true, value: { teamId: 'team-1', stoppedMembers: ['m1'] } },
    { members: { m1: 's-m1' }, noAgents: true },
  )
  const result = await handle('{"teamId":"team-1","force":true}')
  assert.equal(result.kind, 'success')
  assert.match(result.text, /没有接 agents\.interrupt/)
})

test('a plain dissolve names nobody to stop', async () => {
  const { interrupts, handle } = setup({ ok: true, value: { teamId: 'team-1', stoppedMembers: [] } })
  const result = await handle('{"teamId":"team-1"}')
  assert.equal(result.kind, 'success')
  assert.equal(interrupts.length, 0)
  assert.ok(!/叫停/.test(result.text))
})
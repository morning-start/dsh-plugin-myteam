import test from 'node:test'
import assert from 'node:assert/strict'

import { createDissolveCommand } from '../../src/app/dissolve-command.js'

function setup(result = { ok: true, value: { teamId: 'team-1' } }) {
  const calls = []
  const runtime = {
    async refresh() {
      return { ok: true, value: {} }
    },
    projection: {},
  }
  const teams = {
    async dissolveTeam(projection, actor, input) {
      calls.push({ projection, actor, input })
      return result
    },
  }
  return { calls, runtime, teams, handle: createDissolveCommand({ runtime, teams }) }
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
})

test('a refused dissolve reports code and message instead of pretending success', async () => {
  const { handle } = setup({ ok: false, error: { code: 'FORBIDDEN', message: 'only a human can dissolve a team' } })
  const result = await handle('{"teamId":"team-1"}')
  assert.equal(result.kind, 'error')
  assert.match(result.text, /FORBIDDEN/)
})

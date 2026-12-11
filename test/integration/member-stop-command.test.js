import test from 'node:test'
import assert from 'node:assert/strict'

import { createMemberStopCommand } from '../../src/app/member-stop-command.js'
import { foldEvents } from '../../src/domain/projection/index.js'
import { memberAppointed, teamCreated } from '../fakes/events.js'

/** 一个只含投影与 interrupt 的窄运行时（命令处理器只用这两样）。 */
function setup({ sessionRef = { host: 'dsh', id: 's-m1', generation: 1 }, interrupt } = {}) {
  const folded = foldEvents([teamCreated('core', 100), memberAppointed({ id: 'm1', at: 110, sessionRef })])
  assert.equal(folded.ok, true)
  /** @type {any[]} */
  const calls = []
  const agents = {
    async interrupt(target, reason) {
      calls.push({ target, reason })
      if (interrupt) return interrupt(target, reason)
      return { ok: true, value: { stopped: true } }
    },
  }
  const handle = createMemberStopCommand({ runtime: { projection: folded.value }, agents })
  return { handle, calls }
}

test('stopping a member interrupts its session as a human action, and writes no business event', async () => {
  const { handle, calls } = setup()
  const reply = await handle('{"memberId":"m1"}')
  assert.equal(reply.kind, 'success')
  assert.match(reply.text, /已请求打断成员 m1/)
  assert.match(reply.text, /任务仍在进行中/)
  assert.deepEqual(calls, [{ target: { host: 'dsh', id: 's-m1' }, reason: '人类在面板上停止' }])
})

test('an explicit reason is passed through to the host', async () => {
  const { handle, calls } = setup()
  const reply = await handle('{"memberId":"m1","reason":"写飞了"}')
  assert.equal(reply.kind, 'success')
  assert.equal(calls[0].reason, '写飞了')
})

test('a member with no session explains why there is nothing to stop', async () => {
  const { handle, calls } = setup({ sessionRef: null })
  const reply = await handle('{"memberId":"m1"}')
  assert.equal(reply.kind, 'error')
  assert.match(reply.text, /没有绑定会话/)
  assert.equal(calls.length, 0)
})

test('an unknown member is NOT_FOUND with a next step, not a silent success', async () => {
  const { handle, calls } = setup()
  const reply = await handle('{"memberId":"ghost"}')
  assert.equal(reply.kind, 'error')
  assert.match(reply.text, /没有这个成员：ghost/)
  assert.equal(calls.length, 0)
})

test('a host refusal is reported in the host words, never as "stopped"', async () => {
  const { handle } = setup({
    interrupt: async () => ({ ok: false, error: { code: 'NOT_FOUND', message: 'subagent "s-m1" is unavailable', retryable: false } }),
  })
  const reply = await handle('{"memberId":"m1"}')
  assert.equal(reply.kind, 'error')
  assert.match(reply.text, /subagent "s-m1" is unavailable/)
  assert.match(reply.text, /没有可停的回合/)
})

test('bad input explains the shape instead of guessing', async () => {
  const { handle } = setup()
  for (const [raw, pattern] of [
    ['', /myteam_member_stop/],
    ['{oops}', /JSON/],
    ['{}', /缺少 memberId/],
  ]) {
    const reply = await handle(raw)
    assert.equal(reply.kind, 'error')
    assert.match(reply.text, pattern)
  }
})
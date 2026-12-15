import test from 'node:test'
import assert from 'node:assert/strict'

import {
  NO_REMOTE,
  PANEL_COMMAND,
  panelLine,
  readCommand,
  readSnapshot,
  runPanelAction,
  unwrap,
} from '../../client/runtime.js'

const remoteOk = (result) => ({
  calls: [],
  async execute(sessionId, line, args, signal) {
    this.calls.push({ sessionId, line, args, signal })
    return { ok: true, value: { result } }
  },
})

test('panelLine builds exactly the line the host expects', () => {
  assert.equal(PANEL_COMMAND, '/myteam_panel')
  assert.equal(panelLine('snapshot'), '/myteam_panel {"op":"snapshot"}')
  assert.equal(panelLine('approve', { runId: 'r1' }), '/myteam_panel {"op":"approve","runId":"r1"}')
})

test('readSnapshot refuses without remote or session, with the old wording', async () => {
  const noRemote = await readSnapshot(null, 's1')
  assert.equal(noRemote.status, 'error')
  assert.match(noRemote.error, /客户端没有拿到 ctx\.remote\.commands/)

  const noSession = await readSnapshot(remoteOk({ kind: 'success', text: '{}' }), '')
  assert.equal(noSession.status, 'needs-session')
  assert.match(noSession.error, /先在任意会话的顶栏点一下「团队」/)
})

test('readSnapshot passes sessionId and the snapshot line to execute', async () => {
  const remote = remoteOk({ kind: 'success', text: JSON.stringify({ rev: 3, stamp: 'a' }) })
  const result = await readSnapshot(remote, 'session-1')
  assert.equal(result.status, 'ready')
  assert.deepEqual(result.snapshot, { rev: 3, stamp: 'a' })
  assert.equal(remote.calls.length, 1)
  assert.equal(remote.calls[0].sessionId, 'session-1')
  assert.equal(remote.calls[0].line, '/myteam_panel {"op":"snapshot"}')
  assert.deepEqual(remote.calls[0].args, [])
  assert.ok(remote.calls[0].signal instanceof AbortSignal)
})

test('a quiet read asks the host to keep it out of the repeat counter', async () => {
  const remote = remoteOk({ kind: 'success', text: JSON.stringify({ rev: 1, quiet: true }) })
  await readSnapshot(remote, 'session-1', { quiet: true })
  assert.equal(remote.calls[0].line, '/myteam_panel {"op":"snapshot","quiet":true}')
})

test('readSnapshot reports every failure shape without guessing', async () => {
  const refused = await readSnapshot({ async execute() { return { ok: false, error: { message: 'boom' } } } }, 's')
  assert.equal(refused.status, 'error')
  assert.equal(refused.error, '命令失败：boom')

  const missing = await readSnapshot({ async execute() { return { ok: true, value: { nope: 1 } } } }, 's')
  assert.match(missing.error, /返回的键：nope/)

  const failed = await readSnapshot(remoteOk({ kind: 'error', text: '权限不足' }), 's')
  assert.equal(failed.error, '权限不足')

  const broken = await readSnapshot(remoteOk({ kind: 'success', text: '{oops' }), 's')
  assert.equal(broken.status, 'error')
  assert.ok(broken.error.length > 0)
})

test('unwrap keeps the action wording for a missing result', () => {
  const checked = unwrap({ ok: true, value: {} }, { missing: '宿主没有返回执行结果（命令未解析）' })
  assert.deepEqual(checked, { ok: false, error: '宿主没有返回执行结果（命令未解析）' })
})

test('runPanelAction returns JSON when it parses, the raw text when it does not', async () => {
  const asJson = await runPanelAction(remoteOk({ kind: 'success', text: '{"ok":true}' }), 's', '/myteam_run_start {"runId":"r1"}')
  assert.deepEqual(asJson, { ok: true, value: { ok: true } })

  const asText = await runPanelAction(remoteOk({ kind: 'success', text: '已裁决：pass' }), 's', '/myteam_review {}')
  assert.deepEqual(asText, { ok: true, value: '已裁决：pass' })

  const noSession = await runPanelAction(remoteOk({ kind: 'success', text: '' }), null, '/x')
  assert.deepEqual(noSession, { ok: false, error: '还没有绑定会话' })

  const noRemote = await runPanelAction(null, 's', '/x')
  assert.deepEqual(noRemote, { ok: false, error: NO_REMOTE })
})

test('readCommand returns the raw text and keeps its own missing-result wording', async () => {
  const ok = await readCommand(remoteOk({ kind: 'success', text: 'a\nb' }), 's', '/myteam_member_log {}')
  assert.deepEqual(ok, { ok: true, text: 'a\nb' })

  const missing = await readCommand({ async execute() { return { ok: true, value: {} } } }, 's', '/x')
  assert.deepEqual(missing, { ok: false, error: '宿主没有返回结果' })
})
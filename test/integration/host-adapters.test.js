import test from 'node:test'
import assert from 'node:assert/strict'

import { createChangeLog, MAX_SCAN } from '../../src/adapters/change-log.js'
import { createSessions } from '../../src/adapters/sessions.js'
import { FakeHostSessions, FakeHostWorkspaceChanges } from '../fakes/host.js'

const ref = (id) => ({ host: 'dsh', id })

/* ─────────────── P10 Sessions ─────────────── */

test('currentSeq reads the number property the host actually exposes', async () => {
  const host = new FakeHostSessions().live('s1', 37)
  const sessions = createSessions({ service: host, teamOfSession: () => 'core' })

  assert.equal(await sessions.currentSeq(ref('s1')), 37)
  // 用户又发了一轮，seq 应该跟着走
  host.advance('s1', 42)
  assert.equal(await sessions.currentSeq(ref('s1')), 42)
})

test('currentSeq refuses instead of guessing 0 when the session is gone or seq is odd', async () => {
  const host = new FakeHostSessions().live('s1', 5)
  const sessions = createSessions({ service: host, teamOfSession: () => 'core' })

  // 0 的后果是把整段历史当成这一次的改动 —— 误报比报错糟
  await assert.rejects(() => sessions.currentSeq(ref('ghost')), /cannot be read/)

  host.live('weird', 1).advance('weird', 'x')
  await assert.rejects(() => sessions.currentSeq(ref('weird')), /no integer seq/)
})

test('alive is inferred from the entry existing - an assumption, not a measured flag', async () => {
  const host = new FakeHostSessions().live('s1', 1)
  const sessions = createSessions({ service: host, teamOfSession: () => 'core' })

  assert.equal(await sessions.alive(ref('s1')), true)
  host.close('s1')
  assert.equal(await sessions.alive(ref('s1')), false)
  assert.equal(await sessions.alive({ host: 'dsh' }), false, 'no id, not alive')
})

test('listFor only returns the sessions this team holds, because the host knows nothing about teams', async () => {
  const host = new FakeHostSessions().live('s1', 1).live('s2', 2).live('s3', 3)
  const teams = { s1: 'core', s2: 'side', s3: 'core' }
  const sessions = createSessions({ service: host, teamOfSession: (id) => teams[id] ?? null })

  assert.deepEqual(await sessions.listFor('core'), [ref('s1'), ref('s3')])
  assert.deepEqual(await sessions.listFor('side'), [ref('s2')])
  assert.deepEqual(await sessions.listFor('nobody'), [])
})

/* ─────────────── P7 ChangeLog ─────────────── */

test('changedFiles unions every seq in the range, because the host answers one seq at a time', async () => {
  const host = new FakeHostWorkspaceChanges()
  const log = createChangeLog({ service: host })

  host.record('s1', 10, [{ path: 'src/web/a.ts' }])
  host.record('s1', 13, [{ path: 'src/web/b.ts' }, { path: 'src/web/a.ts' }])

  const files = await log.changedFiles(ref('s1'), 10, 15)
  assert.deepEqual(files, ['src/web/a.ts', 'src/web/b.ts'], 'deduped and sorted, so two runs agree')
})

test('a seq with no changes answers undefined and contributes nothing', async () => {
  const host = new FakeHostWorkspaceChanges()
  const log = createChangeLog({ service: host })
  host.record('s1', 12, [{ path: 'docs/x.md' }])

  assert.deepEqual(await log.changedFiles(ref('s1'), 10, 15), ['docs/x.md'])
})

test('an empty or reversed range is an empty answer, not an error', async () => {
  const log = createChangeLog({ service: new FakeHostWorkspaceChanges() })
  assert.deepEqual(await log.changedFiles(ref('s1'), 10, 10), [])
  assert.deepEqual(await log.changedFiles(ref('s1'), 10, 9), [])
})

test('a malformed summary or file entry is skipped instead of crashing the audit', async () => {
  const host = new FakeHostWorkspaceChanges()
  const log = createChangeLog({ service: host })
  host.recordRaw('s1', 5, { files: [{ path: 'ok/a.ts' }, { path: 42 }, {}] })
  host.recordRaw('s1', 6, { files: 'not an array' })
  host.recordRaw('s1', 7, { files: [{ path: '' }] })

  assert.deepEqual(await log.changedFiles(ref('s1'), 5, 7), ['ok/a.ts'])
})

test('a range too large to scan is refused, because a truncated scan would claim "all clear"', async () => {
  const log = createChangeLog({ service: new FakeHostWorkspaceChanges() })
  await assert.rejects(() => log.changedFiles(ref('s1'), 0, MAX_SCAN), /refusing to scan/)
})

test('bad input is an error, not an empty result: an empty result reads as "nothing changed"', async () => {
  const log = createChangeLog({ service: new FakeHostWorkspaceChanges() })
  await assert.rejects(() => log.changedFiles({ host: 'dsh' }, 0, 5), /needs a session with an id/)
  await assert.rejects(() => log.changedFiles(ref('s1'), 1.5, 5), /integer seqs/)
})
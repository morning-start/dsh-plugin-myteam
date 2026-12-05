import test from 'node:test'
import assert from 'node:assert/strict'

import { resolvePrincipal } from '../../src/domain/identity.js'
import { foldEvents } from '../../src/domain/projection/index.js'
import { captainActor, makeEvent, memberAppointed, teamCreated } from '../fakes/events.js'

/** @param {any[]} events */
function projectOf(events) {
  const folded = foldEvents(events)
  assert.equal(folded.ok, true, `fold failed: ${JSON.stringify(folded)}`)
  return /** @type {any} */ (folded).value
}

const CAPTAIN = { host: 'dsh', id: 's-cap' }

const withTeam = (extra = []) =>
  projectOf([
    makeEvent({
      type: 'team.created',
      kind: 'team',
      id: 'core',
      revision: 1,
      at: 100,
      payload: { name: '核心队', goal: 'x', captainSession: CAPTAIN },
    }),
    ...extra,
  ])

test('the captain session resolves to a captain actor with its team', () => {
  const principal = resolvePrincipal(withTeam(), CAPTAIN)
  assert.deepEqual(principal, { kind: 'captain', teamId: 'core', session: { host: 'dsh', id: 's-cap' }, generation: 1 })
})

test('a member session resolves to a member actor, with the team it belongs to', () => {
  const projection = withTeam([
    memberAppointed({ id: 'm1', at: 110, sessionRef: { host: 'dsh', id: 's-m1', generation: 1 } }),
  ])
  assert.deepEqual(resolvePrincipal(projection, { host: 'dsh', id: 's-m1' }), {
    kind: 'member',
    teamId: 'core',
    memberId: 'm1',
    session: { host: 'dsh', id: 's-m1' },
  })
})

test('ACCEPTANCE: an unknown session is nobody, and that is not an error (C30/D32)', () => {
  const projection = withTeam()
  // 人类会话、别的插件、陌生会话都会走到这里；抛错就等于把用户自己拦在门外
  assert.equal(resolvePrincipal(projection, { host: 'dsh', id: 'human-session' }), null)
  assert.equal(resolvePrincipal(projection, 'nonsense'), null)
  assert.equal(resolvePrincipal(projection, null), null)
  assert.equal(resolvePrincipal(projection, { host: 'dsh' }), null)
})

test('a bare session id string works too, because tools may hand us just the id', () => {
  assert.equal(resolvePrincipal(withTeam(), 's-cap')?.kind, 'captain')
})

test('a paused member is no longer that session', () => {
  const projection = withTeam([
    memberAppointed({ id: 'm1', at: 110, sessionRef: { host: 'dsh', id: 's-m1', generation: 1 } }),
    makeEvent({ type: 'member.paused', kind: 'member', id: 'm1', revision: 2, at: 120, payload: {} }),
  ])
  assert.equal(resolvePrincipal(projection, { host: 'dsh', id: 's-m1' }), null)
})

test('a member of a dissolved team stops being a principal', () => {
  const projection = withTeam([
    memberAppointed({ id: 'm1', at: 110, sessionRef: { host: 'dsh', id: 's-m1', generation: 1 } }),
    makeEvent({ type: 'team.dissolved', kind: 'team', id: 'core', revision: 2, at: 200, payload: { reason: '收工' } }),
  ])
  assert.equal(resolvePrincipal(projection, { host: 'dsh', id: 's-m1' }), null)
  assert.equal(resolvePrincipal(projection, { host: 'dsh', id: 's-cap' }), null, 'a dissolved team has no acting captain')
})

test('when a session is somehow both, the captain wins: the wider permission surfaces the data bug', () => {
  const projection = withTeam([
    memberAppointed({ id: 'm1', at: 110, sessionRef: { host: 'dsh', id: 's-cap', generation: 1 } }),
  ])
  const principal = resolvePrincipal(projection, CAPTAIN)
  assert.equal(principal?.kind, 'captain')
})

test('captain.sessionId is stored as a plain string, not the whole session object', () => {
  // 第一版存的是对象，于是任何 === 比较永远为假，而且不报错
  const team = withTeam().entities.get('team__core').data
  assert.equal(typeof team.captain.sessionId, 'string')
  assert.equal(team.captain.sessionId, 's-cap')
  assert.equal(team.captain.host, 'dsh')
})

test('an old team event that carried a bare string still folds', () => {
  const projection = projectOf([
    makeEvent({
      type: 'team.created',
      kind: 'team',
      id: 'core',
      revision: 1,
      at: 100,
      payload: { name: '核心队', goal: 'x', captainSession: 's-legacy' },
    }),
  ])
  assert.equal(projection.entities.get('team__core').data.captain.sessionId, 's-legacy')
  assert.equal(resolvePrincipal(projection, 's-legacy')?.kind, 'captain')
})

test('an unavailable member is skipped instead of crashing the resolver', () => {
  const projection = withTeam([
    memberAppointed({ id: 'm1', at: 110, sessionRef: { host: 'dsh', id: 's-m1', generation: 1 } }),
    // 断号：rev2 之后跳到 rev4，rebound 永远折不进来
    makeEvent({ type: 'member.rebound', kind: 'member', id: 'm1', revision: 4, at: 200, payload: { sessionRef: { host: 'dsh', id: 's-m1b' } } }),
  ])
  assert.equal(projection.entities.get('member__m1').state, 'unavailable')
  // 成员坏了 → 这个会话谁也不是（不是"隐约是成员"）
  assert.equal(resolvePrincipal(projection, { host: 'dsh', id: 's-m1' }), null)
  assert.equal(resolvePrincipal(projection, { host: 'dsh', id: 's-cap' })?.kind, 'captain', 'a broken member must not take the captain down with it')
})

test('the captain actor this resolver returns is the shape the use cases already accept', () => {
  const principal = resolvePrincipal(withTeam(), CAPTAIN)
  const expected = captainActor('core', 1)
  assert.equal(principal.kind, expected.kind)
  assert.equal(principal.teamId, expected.teamId)
  assert.equal(principal.generation, expected.generation)
  assert.deepEqual(principal.session, expected.session)
})
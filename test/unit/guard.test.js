import test from 'node:test'
import assert from 'node:assert/strict'

import { createWriteGuard } from '../../src/app/write-guard.js'
import { createMemberIndex, decideRead, decideWrite } from '../../src/domain/guard.js'
import { foldEvents } from '../../src/domain/projection/index.js'
import { FrozenClock } from '../fakes/ports.js'
import { memberAppointed, teamCreated } from '../fakes/events.js'

/** @param {any[]} events */
function projectOf(events) {
  const folded = foldEvents(events)
  assert.equal(folded.ok, true, `fold failed: ${JSON.stringify(folded)}`)
  return /** @type {any} */ (folded).value
}

const withMembers = () =>
  projectOf([
    teamCreated('core', 100),
    memberAppointed({ id: 'm1', at: 110, sessionRef: { host: 'dsh', id: 's-m1', generation: 1 } }),
    memberAppointed({
      id: 'm2',
      at: 120,
      sessionRef: { host: 'dsh', id: 's-m2', generation: 1 },
      writeSet: { patterns: [] },
    }),
    memberAppointed({
      id: 'm3',
      at: 130,
      sessionRef: { host: 'dsh', id: 's-m3', generation: 1 },
      writeSet: { patterns: ['docs/**'] },
    }),
  ])

test('ACCEPTANCE: a session that is not a member passes untouched (C30)', () => {
  const index = createMemberIndex(withMembers())
  assert.equal(index.memberOf({ host: 'dsh', id: 'someone-else' }), null)

  const decision = decideWrite(null, 'src/server/anything.ts')
  assert.equal(decision.allowed, true)
  assert.match(decision.reason ?? '', /not a member/)
})

test('a member may write inside its write set and nowhere else', () => {
  const index = createMemberIndex(withMembers())
  const m1 = index.memberOf({ host: 'dsh', id: 's-m1' })

  assert.equal(decideWrite(m1, 'src/web/a.ts').allowed, true)
  assert.equal(decideWrite(m1, 'src/web/deep/b.ts').allowed, true)

  const denied = decideWrite(m1, 'src/server/a.ts')
  assert.equal(denied.allowed, false)
  assert.equal(denied.code, 'OUT_OF_SCOPE_WRITE')
  assert.match(denied.reason ?? '', /src\/web\/\*\*/)
})

test('a read-only member may not write anything', () => {
  const index = createMemberIndex(withMembers())
  const m2 = index.memberOf({ host: 'dsh', id: 's-m2' })
  const denied = decideWrite(m2, 'docs/a.md')
  assert.equal(denied.allowed, false)
  assert.match(denied.reason ?? '', /read-only/)
})

test('the guard refuses the plugin directory: it holds the event log (opposite of the audit)', () => {
  const index = createMemberIndex(withMembers())
  const m1 = index.memberOf({ host: 'dsh', id: 's-m1' })
  // m1 的写集是 src/web/**，但它就算持有 docs/** 也不许碰 .dsh-myteam/
  const m3 = index.memberOf({ host: 'dsh', id: 's-m3' })

  for (const member of [m1, m3]) {
    const denied = decideWrite(member, '.dsh-myteam/events/state.json')
    assert.equal(denied.allowed, false)
    assert.match(denied.reason ?? '', /event log/)
  }
})

test('an escape attempt is refused, not clamped to the repository root', () => {
  const index = createMemberIndex(withMembers())
  const m1 = index.memberOf({ host: 'dsh', id: 's-m1' })

  const denied = decideWrite(m1, 'src/web/a/../../server/x.ts')
  assert.equal(denied.allowed, false)
  assert.equal(denied.path, 'src/server/x.ts', 'normalised first, so the message names the real target')
  assert.match(denied.reason ?? '', /outside/)

  // 三种"归不了一"各说各的原因，成员照着就能改
  const escapes = decideWrite(m1, '../outside.ts')
  assert.equal(escapes.allowed, false)
  assert.match(escapes.reason ?? '', /climbs out of the repository with "\.\."/)

  const absolute = decideWrite(m1, '/etc/passwd')
  assert.equal(absolute.allowed, false)
  assert.match(absolute.reason ?? '', /is absolute \(starts with "\/"\)/)

  const drive = decideWrite(m1, 'C:\\tmp\\x.ts')
  assert.equal(drive.allowed, false)
  assert.match(drive.reason ?? '', /is absolute \(a drive letter\)/)

  const empty = decideWrite(m1, '   ')
  assert.equal(empty.allowed, false)
  assert.match(empty.reason ?? '', /is empty/)
})

test('Windows separators are normalised before matching, otherwise nothing would match', () => {
  const index = createMemberIndex(withMembers())
  const m1 = index.memberOf({ host: 'dsh', id: 's-m1' })
  assert.equal(decideWrite(m1, 'src\\web\\a.ts').allowed, true)
})

test('a member without a session is not in the index, and therefore not policed', () => {
  // 诚实记录：批 7 之前大部分成员没有会话，守卫实际只拦"有会话的成员"
  const projection = projectOf([teamCreated('core', 100), memberAppointed({ id: 'm9', at: 110, sessionRef: null })])
  const index = createMemberIndex(projection)
  assert.equal(index.size(), 0)
  assert.equal(index.memberOf({ host: 'dsh', id: 'm9' }), null, 'the member id is not a session id')
})

test('the guard counts what it blocked, so the panel can warn before the audit runs', () => {
  const clock = new FrozenClock(5_000)
  const guard = createWriteGuard({ projection: withMembers(), clock })

  const session = { host: 'dsh', id: 's-m1' }
  assert.equal(guard.check(session, 'src/web/a.ts').allowed, true)
  assert.equal(guard.violationsOf('m1'), 0, 'allowed writes are not counted')

  guard.check(session, 'src/server/a.ts')
  guard.check(session, 'docs/a.md')
  assert.equal(guard.violationsOf('m1'), 2)

  const recent = guard.recentViolations()
  assert.equal(recent.length, 2)
  assert.equal(recent[0].memberId, 'm1')
  assert.equal(recent[0].sessionId, 's-m1')
  assert.equal(recent[0].path, 'src/server/a.ts')
  assert.equal(recent[0].at, 5_000, 'the record says when, so a later audit can be compared against it')
})

test('a non-member writing anywhere is not counted against anybody', () => {
  const guard = createWriteGuard({ projection: withMembers() })
  assert.equal(guard.check({ host: 'dsh', id: 'stranger' }, 'src/server/x.ts').allowed, true)
  assert.equal(guard.violationsOf('unknown'), 0)
  assert.deepEqual(guard.recentViolations(), [])
})

test('refreshing the index after a new appointment makes the new session known', () => {
  const before = projectOf([teamCreated('core', 100)])
  const guard = createWriteGuard({ projection: before })
  assert.equal(guard.knownMembers(), 0)
  assert.equal(guard.check({ host: 'dsh', id: 's-new' }, 'src/server/x.ts').allowed, true)

  guard.refresh(
    projectOf([
      teamCreated('core', 100),
      memberAppointed({ id: 'm-new', at: 110, sessionRef: { host: 'dsh', id: 's-new', generation: 1 } }),
    ]),
  )
  assert.equal(guard.knownMembers(), 1)
  assert.equal(guard.check({ host: 'dsh', id: 's-new' }, 'src/server/x.ts').allowed, false)
})
test('the read guard: unrestricted members read anything, scoped members stay inside their set', () => {
  const member = {
    id: 'm1',
    writeSet: { patterns: ['src/web/**'] },
    readSet: { patterns: ['docs/**'], wildcard: false },
  }

  assert.equal(decideRead(null, 'src/web/a.ts').allowed, true)
  assert.equal(decideRead(member, 'docs/readme.md').allowed, true)

  const outside = decideRead(member, 'src/web/a.ts')
  assert.equal(outside.allowed, false)
  assert.equal(outside.code, 'READ_OUT_OF_SCOPE')

  const unrestricted = { ...member, readSet: { patterns: [], wildcard: true } }
  assert.equal(decideRead(unrestricted, 'src/web/a.ts').allowed, true)

  const empty = { ...member, readSet: { patterns: [], wildcard: false } }
  const denied = decideRead(empty, 'docs/readme.md')
  assert.equal(denied.allowed, false)
  assert.match(denied.reason, /no read set/)
})

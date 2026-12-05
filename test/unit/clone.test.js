import test from 'node:test'
import assert from 'node:assert/strict'

import { planClone } from '../../src/domain/clone.js'
import { foldEvents } from '../../src/domain/projection/index.js'
import { memberAppointed, teamCreated } from '../fakes/events.js'

const zoneMap = {
  zones: {
    web: ['src/web/**'],
    featureA: ['src/web/a/**'],
    featureB: ['src/web/b/**'],
    docs: ['docs/**'],
  },
}

/** @param {any[]} events */
function projectOf(events) {
  const folded = foldEvents(events)
  assert.equal(folded.ok, true, `fold failed: ${JSON.stringify(folded)}`)
  return /** @type {any} */ (folded).value
}

/** 一支队 + 一个持有 src/web/** 的本体 m1 */
const withBody = (writeSet = { patterns: ['src/web/**'], hash: 'h1' }) =>
  projectOf([teamCreated('core'), memberAppointed({ id: 'm1', writeSet })])

/** @param {Record<string, unknown>} [overrides] */
const spec = (overrides = {}) => ({
  teamId: 'core',
  memberId: 'm1-clone',
  parentId: 'm1',
  zoneSubset: ['featureA'],
  zoneMap,
  ...overrides,
})

test('a clone inherits the body role verbatim and takes only its own slice (K1/K2)', () => {
  const projection = withBody()
  const result = planClone(projection, /** @type {any} */ (spec()))

  assert.equal(result.ok, true)
  const payload = /** @type {any} */ (result).value
  const body = /** @type {any} */ (projection).entities.get('member__m1').data

  assert.equal(payload.parentId, 'm1')
  assert.equal(payload.roleId, body.roleId, 'K1: same role, not a similar one')
  assert.equal(payload.roleHash, body.roleHash, 'K1: same role version, byte for byte')
  assert.deepEqual(payload.writeSet.patterns, ['src/web/a/**'])
  assert.equal(payload.instanceName, `${body.instanceName}（分身）`)
  assert.equal(payload.sessionRef, null, 'batch 7 attaches the session')
})

test('a clone must be told which zones it takes - inheriting everything is not a slice (K2)', () => {
  const projection = withBody()
  const result = planClone(projection, /** @type {any} */ (spec({ zoneSubset: undefined })))

  assert.equal(/** @type {any} */ (result).error.code, 'INVALID_PAYLOAD')
  assert.match(/** @type {any} */ (result).error.message, /not a slice/)
  // 报错要能指导下一步：把本体手上有什么印出来
  assert.match(/** @type {any} */ (result).error.message, /src\/web\/\*\*/)
})

test('a clone cannot take what the body does not hold (K2)', () => {
  const projection = withBody()
  const result = planClone(projection, /** @type {any} */ (spec({ zoneSubset: ['docs'] })))

  assert.equal(/** @type {any} */ (result).error.code, 'CAPABILITY_ESCALATION')
  assert.match(/** @type {any} */ (result).error.message, /strict slice/)
})

test('a clone equal to its body is refused: that is a second body, not another pair of hands', () => {
  const projection = withBody()
  const result = planClone(projection, /** @type {any} */ (spec({ zoneSubset: ['web'] })))
  assert.equal(/** @type {any} */ (result).error.code, 'CAPABILITY_ESCALATION')
})

test('clones are one level deep (K3)', () => {
  const projection = projectOf([
    teamCreated('core'),
    memberAppointed({ id: 'm1', writeSet: { patterns: ['src/web/**'] } }),
    memberAppointed({ id: 'm1-c1', parentId: 'm1', writeSet: { patterns: ['src/web/a/**'] } }),
  ])
  const result = planClone(projection, /** @type {any} */ (spec({ parentId: 'm1-c1', memberId: 'm1-c1-c1' })))
  assert.equal(/** @type {any} */ (result).error.code, 'CAPABILITY_ESCALATION')
  assert.match(/** @type {any} */ (result).error.message, /one level deep/)
})

test('the body must be active and in this team', () => {
  const paused = projectOf([
    teamCreated('core'),
    memberAppointed({ id: 'm1', writeSet: { patterns: ['src/web/**'] } }),
    { ...memberAppointed({ id: 'm1' }), type: 'member.paused', revision: 2, at: 200, payload: {} },
  ])
  assert.equal(/** @type {any} */ (planClone(paused, /** @type {any} */ (spec()))).error.code, 'MEMBER_NOT_ACTIVE')

  const otherTeam = projectOf([
    teamCreated('core'),
    teamCreated('side', 200, '侧队'),
    memberAppointed({ id: 'm1', writeSet: { patterns: ['src/web/**'] }, teamId: 'side' }),
  ])
  assert.equal(/** @type {any} */ (planClone(otherTeam, /** @type {any} */ (spec()))).error.code, 'NOT_FOUND')

  const missing = withBody()
  assert.equal(
    /** @type {any} */ (planClone(missing, /** @type {any} */ (spec({ parentId: 'ghost' })))).error.code,
    'NOT_FOUND',
  )
})

test('sibling clones must not overlap each other (K2, second half)', () => {
  const projection = projectOf([
    teamCreated('core'),
    memberAppointed({ id: 'm1', writeSet: { patterns: ['src/web/**'] } }),
    memberAppointed({ id: 'm1-c1', parentId: 'm1', writeSet: { patterns: ['src/web/a/**'] } }),
  ])

  const collision = planClone(projection, /** @type {any} */ (spec({ memberId: 'm1-c2', zoneSubset: ['featureA'] })))
  assert.equal(/** @type {any} */ (collision).error.code, 'WRITE_SET_CONFLICT')
  assert.match(/** @type {any} */ (collision).error.message, /m1-c1/)

  const ok = planClone(projection, /** @type {any} */ (spec({ memberId: 'm1-c2', zoneSubset: ['featureB'] })))
  assert.equal(ok.ok, true)
})

test('a zone the project does not map is ZONE_UNRESOLVED', () => {
  const projection = withBody()
  const result = planClone(projection, /** @type {any} */ (spec({ zoneMap: { zones: {} } })))
  assert.equal(/** @type {any} */ (result).error.code, 'ZONE_UNRESOLVED')
})

test('a dissolved team takes no clones', () => {
  const projection = projectOf([
    teamCreated('core'),
    memberAppointed({ id: 'm1', writeSet: { patterns: ['src/web/**'] } }),
    { ...teamCreated('core'), type: 'team.dissolved', revision: 2, at: 300, payload: { reason: '收工' } },
  ])
  assert.equal(/** @type {any} */ (planClone(projection, /** @type {any} */ (spec()))).error.code, 'INVALID_TRANSITION')
})
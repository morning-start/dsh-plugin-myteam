import test from 'node:test'
import assert from 'node:assert/strict'

import { directChildReports, filterByReporter, pendingCommands } from '../../src/domain/drain.js'
import { foldEvents } from '../../src/domain/projection/index.js'
import { makeEvent, memberActor, teamCreated, memberAppointed } from '../fakes/events.js'

function cloneEvent(id, parentId, at) {
  return makeEvent({
    type: 'member.cloned',
    kind: 'member',
    id,
    revision: 1,
    at,
    actor: memberActor(parentId),
    payload: {
      teamId: 'core',
      parentId,
      roleId: 'code-front',
      roleHash: 'sha256:aaaa',
      instanceName: `${id} 分身`,
      writeSet: { patterns: ['src/server/**'], hash: 'h2' },
      sessionRef: { host: 'dsh', id: `s-${id}`, generation: 1 },
    },
  })
}

function reportEvent(id, memberId, note, at) {
  return makeEvent({
    type: 'command.reported',
    kind: 'command',
    id,
    revision: 1,
    at,
    actor: memberActor(memberId),
    payload: { taskId: 't1', attemptId: 't1#1', kind: 'progress', payload: { note }, expiresAt: 9_999_999 },
  })
}

function projectionOf(events) {
  const folded = foldEvents(events)
  assert.equal(folded.ok, true, JSON.stringify(folded))
  return /** @type {any} */ (folded).value
}

test('a parent sees only the reports of the clones it spawned (direct children)', () => {
  const projection = projectionOf([
    teamCreated('core', 100),
    memberAppointed({ id: 'm1', at: 110, sessionRef: { host: 'dsh', id: 's-m1', generation: 1 } }),
    cloneEvent('m1-c1', 'm1', 120),
    reportEvent('c-rep-1', 'm1', '本体自己的汇报', 130),
    reportEvent('c-rep-2', 'm1-c1', '分身交的活', 140),
  ])

  const reports = directChildReports(projection, 'm1')
  assert.deepEqual(
    reports.map((item) => item.fromMemberId),
    ['m1-c1'],
  )
  assert.equal(reports[0].note, '分身交的活')

  // 队长那层（根成员）看不到孙辈的原始汇报
  const rootOnly = filterByReporter(pendingCommands(projection), new Set(['m1']))
  assert.deepEqual(
    rootOnly.map((item) => item.id),
    ['c-rep-1'],
  )

  // 显式要全量时（includeDescendants）才拿得到两条
  assert.equal(pendingCommands(projection).length, 2)
})
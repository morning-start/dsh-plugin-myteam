import test from 'node:test'
import assert from 'node:assert/strict'

import { buildPanelSnapshot } from '../../src/app/panel.js'
import { foldEvents } from '../../src/domain/projection/index.js'
import { captainActor, makeEvent, memberAppointed, teamCreated } from '../fakes/events.js'

/** @param {any[]} events */
function projectOf(events) {
  const folded = foldEvents(events)
  assert.equal(folded.ok, true, `fold failed: ${JSON.stringify(folded)}`)
  return /** @type {any} */ (folded).value
}

const taskCreated = (id, at) =>
  makeEvent({
    type: 'task.created',
    kind: 'task',
    id,
    revision: 1,
    at,
    payload: { title: `任务 ${id}`, acceptance: ['能跑'], priority: 1, deps: [] },
  })

const assigned = (id, memberId, at) =>
  makeEvent({
    type: 'task.assigned',
    kind: 'task',
    id,
    revision: 2,
    at,
    actor: captainActor('core', 1),
    payload: { memberId, attemptId: `${id}#1` },
  })

/** 一张父子结构 + 一个已派出的任务；角色定义由 `roles` 传进去（它在文件里，不在投影里）。 */
const scenario = () =>
  projectOf([
    teamCreated('core', 100),
    memberAppointed({ id: 'm1', at: 110, sessionRef: { host: 'dsh', id: 's-m1', generation: 2 } }),
    memberAppointed({ id: 'm2', at: 115, parentId: 'm1' }),
    taskCreated('t1', 120),
    assigned('t1', 'm1', 130),
  ])

const roles = () =>
  new Map([
    [
      'code-front',
      {
        id: 'code-front',
        profile: { name: '前端实现者', purpose: '按验收标准交付代码与文档', instructions: '…' },
        capability: {
          toolPolicy: { allow: ['edit', 'read', 'write'], deny: ['pwsh'] },
          writeZones: ['src/web'],
          readZones: '*',
          skills: ['结算改造 v3', 'TypeScript 规范 v1'],
        },
      },
    ],
  ])

test('a member card carries the role summary the card shows - the definition lives in a file, not the fold', () => {
  const snapshot = buildPanelSnapshot(scenario(), { roles: roles() })
  const member = snapshot.members.find((one) => one.id === 'm1')

  assert.equal(member.role.name, '前端实现者')
  assert.equal(member.role.purpose, '按验收标准交付代码与文档')
  assert.deepEqual(member.role.allow, ['edit', 'read', 'write'])
  assert.deepEqual(member.role.deny, ['pwsh'])
  assert.deepEqual(member.role.skills, ['结算改造 v3', 'TypeScript 规范 v1'])
})

test('without the definition the card gets null, not a made-up summary', () => {
  const snapshot = buildPanelSnapshot(scenario())
  assert.equal(snapshot.members[0].role, null)
})

test('depth and child count come from parentId, never from a stored depth field', () => {
  const snapshot = buildPanelSnapshot(scenario(), { roles: roles() })
  const parent = snapshot.members.find((one) => one.id === 'm1')
  const child = snapshot.members.find((one) => one.id === 'm2')

  assert.equal(parent.depth, 1)
  assert.equal(parent.children, 1)
  assert.equal(child.depth, 2)
  assert.equal(child.children, 0)
  assert.equal(child.parentId, 'm1')
})

test('"what is this person doing" is the task they are assigned to, and null when they are idle', () => {
  const snapshot = buildPanelSnapshot(scenario(), { roles: roles() })
  const busy = snapshot.members.find((one) => one.id === 'm1')
  const idle = snapshot.members.find((one) => one.id === 'm2')

  assert.deepEqual(busy.doing, { id: 't1', title: '任务 t1', status: 'running' })
  assert.equal(idle.doing, null)
})

test('generation is read off the session snapshot, so it is null for a member with no session', () => {
  const snapshot = buildPanelSnapshot(scenario(), { roles: roles() })
  assert.equal(snapshot.members.find((one) => one.id === 'm1').generation, 2)
  assert.equal(snapshot.members.find((one) => one.id === 'm2').generation, null)
})
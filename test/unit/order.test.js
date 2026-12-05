import test from 'node:test'
import assert from 'node:assert/strict'

import {
  compareOrder,
  entityGroupKey,
  entityRefs,
  groupByEntity,
  orderKey,
  revisionGaps,
  sortEvents,
} from '../../src/kernel/order.js'
import { eventKey } from '../../src/kernel/types.js'

/**
 * @param {'task'|'member'|'team'|'command'|'evidence'|'captain'} kind
 * @param {string} id
 * @param {number} revision
 * @param {number} at
 */
function ev(kind, id, revision, at) {
  return {
    key: eventKey(kind, id, revision),
    type: `${kind}.changed`,
    actor: { kind: 'human', userId: 'u1' },
    at,
    entity: { kind, id },
    revision,
    payload: {},
    schemaVersion: 1,
  }
}

test('orderKey is exactly the four fields the model declares', () => {
  assert.deepEqual(orderKey(ev('task', 't1', 2, 100)), [100, 'task', 't1', 2])
})

test('sorting is deterministic: input order cannot change the result', () => {
  const events = [
    ev('task', 't2', 1, 200),
    ev('task', 't1', 1, 100),
    ev('member', 'm1', 1, 100),
    ev('task', 't1', 2, 100),
    ev('team', 'core', 1, 50),
  ]
  const forward = sortEvents(events).map((event) => event.key)
  const backward = sortEvents([...events].reverse()).map((event) => event.key)
  const shuffled = sortEvents([events[2], events[4], events[0], events[3], events[1]]).map((event) => event.key)

  assert.deepEqual(forward, backward)
  assert.deepEqual(forward, shuffled)
})

test('the four segments break ties in order: at, then kind, then id, then revision', () => {
  // at 相同 → 按 kind 的字典序
  assert.deepEqual(
    sortEvents([ev('task', 'a', 1, 100), ev('member', 'z', 1, 100)]).map((event) => event.entity.kind),
    ['member', 'task'],
  )
  // kind 相同 → 按 id
  assert.deepEqual(
    sortEvents([ev('task', 'b', 1, 100), ev('task', 'a', 1, 100)]).map((event) => event.entity.id),
    ['a', 'b'],
  )
  // id 相同 → revision 必须按数值比，不是按字符串比（'10' < '2' 是错的）
  assert.deepEqual(
    sortEvents([ev('task', 't1', 10, 100), ev('task', 't1', 2, 100)]).map((event) => event.revision),
    [2, 10],
  )
})

test('compareOrder is a total order: antisymmetric and transitive on a known set', () => {
  const a = ev('task', 't1', 1, 100)
  const b = ev('task', 't1', 2, 100)
  const c = ev('task', 't1', 3, 100)

  assert.equal(compareOrder(a, a), 0)
  assert.equal(compareOrder(a, b), -1)
  assert.equal(compareOrder(b, a), 1)
  assert.equal(compareOrder(a, b) < 0 && compareOrder(b, c) < 0 ? compareOrder(a, c) : 1, -1)
})

test('three read paths agree on order (E3: nobody sorts their own way)', () => {
  const events = [
    ev('command', 'c1', 1, 300),
    ev('task', 't1', 1, 100),
    ev('task', 't1', 2, 150),
    ev('evidence', 'e1', 1, 120),
  ]

  const bySort = sortEvents(events).map((event) => event.key)

  // 路径二：审计列表 —— 换一个入口，同一个比较器
  const byAudit = [...events].sort(compareOrder).map((event) => event.key)
  assert.deepEqual(byAudit, bySort)

  // 路径三：分组视图。注意它**不是**全局序的摊平——分组会把同一实体的事件聚在一起，
  // 那是视图的意图，不是排序错误。要保证的是：组内的相对顺序与全局序一致。
  const grouped = groupByEntity(events)
  for (const [groupKey, groupEvents] of grouped) {
    const fromGlobal = bySort.filter((key) => groupEvents.some((event) => event.key === key))
    assert.deepEqual(groupEvents.map((event) => event.key), fromGlobal, `group ${groupKey} reordered its own history`)
  }
})

test('groupByEntity keeps each entity internally ordered', () => {
  const grouped = groupByEntity([
    ev('task', 't1', 3, 100),
    ev('task', 't1', 1, 100),
    ev('task', 't1', 2, 100),
    ev('member', 'm1', 1, 100),
  ])
  assert.equal(grouped.size, 2)
  assert.deepEqual(
    grouped.get('task__t1')?.map((event) => event.revision),
    [1, 2, 3],
  )
  assert.deepEqual(
    grouped.get('member__m1')?.map((event) => event.revision),
    [1],
  )
})

test('entityRefs lists each entity once, in first-appearance order', () => {
  const events = [
    ev('task', 't2', 1, 300),
    ev('task', 't1', 1, 100),
    ev('task', 't1', 2, 150),
    ev('member', 'm1', 1, 200),
  ]
  assert.deepEqual(entityRefs(events), [
    { kind: 'task', id: 't1' },
    { kind: 'member', id: 'm1' },
    { kind: 'task', id: 't2' },
  ])
  assert.equal(entityGroupKey({ kind: 'task', id: 't1' }), 'task__t1')
  // 分组键与存储 key 的前两段同构，排查时可以直接对着目录看
  assert.equal(events[1].key.split('__').slice(0, 2).join('__'), entityGroupKey(events[1].entity))
})

test('revisionGaps reports the missing revisions and never guesses their content', () => {
  assert.deepEqual(revisionGaps([]), [])
  assert.deepEqual(revisionGaps([ev('task', 't1', 1, 1)]), [])
  assert.deepEqual(revisionGaps([ev('task', 't1', 1, 1), ev('task', 't1', 2, 2)]), [])
  // 断了 2 → 实体 unavailable（E2/P1），数组只报事实
  assert.deepEqual(revisionGaps([ev('task', 't1', 1, 1), ev('task', 't1', 3, 3)]), [2])
  assert.deepEqual(revisionGaps([ev('task', 't1', 2, 2), ev('task', 't1', 4, 4)]), [1, 3])
})
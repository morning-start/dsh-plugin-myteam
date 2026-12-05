import test from 'node:test'
import assert from 'node:assert/strict'

import {
  blockedTasks,
  depsSatisfied,
  findCycle,
  missingDependencies,
  readyTasks,
  topoOrder,
  validateDependencies,
} from '../../src/domain/dag.js'

/**
 * @param {string} id
 * @param {string[]} [deps]
 * @param {string} [status]
 */
const task = (id, deps = [], status = 'planned') => ({ id, deps, status })

test('a diamond has no cycle and orders dependencies first', () => {
  const nodes = [task('d', ['b', 'c']), task('b', ['a']), task('c', ['a']), task('a')]
  assert.equal(findCycle(nodes), null)

  const { order, cycle } = topoOrder(nodes)
  assert.equal(cycle, null)
  assert.deepEqual([...order].sort(), ['a', 'b', 'c', 'd'])
  assert.ok(order.indexOf('a') < order.indexOf('b'))
  assert.ok(order.indexOf('a') < order.indexOf('c'))
  assert.ok(order.indexOf('b') < order.indexOf('d'))
  assert.ok(order.indexOf('c') < order.indexOf('d'))
})

test('topological order does not depend on input order', () => {
  const shape = [task('d', ['b', 'c']), task('b', ['a']), task('c', ['a']), task('a')]
  const forward = topoOrder(shape).order
  const backward = topoOrder([...shape].reverse()).order
  assert.deepEqual(forward, backward)
})

test('a task cannot depend on itself', () => {
  const cycle = findCycle([task('a', ['a'])])
  assert.deepEqual(cycle, ['a', 'a'])
})

test('two-task and three-task cycles are reported as paths', () => {
  assert.deepEqual(findCycle([task('a', ['b']), task('b', ['a'])]), ['a', 'b', 'a'])
  const cycle = findCycle([task('a', ['c']), task('b', ['a']), task('c', ['b'])])
  assert.ok(cycle)
  // 首尾同一个 id，能直接拼进错误信息
  assert.equal(cycle[0], cycle[cycle.length - 1])
  assert.deepEqual(new Set(cycle), new Set(['a', 'b', 'c']))
})

test('a cycle inside a bigger acyclic graph is still found', () => {
  const nodes = [task('root'), task('x', ['root', 'y']), task('y', ['x']), task('z', ['x'])]
  const cycle = findCycle(nodes)
  assert.ok(cycle)
  assert.deepEqual(new Set(cycle), new Set(['x', 'y']))
  // 环外部分照样能排出序
  const { order } = topoOrder(nodes)
  assert.deepEqual(order, ['root'])
})

test('missing references are reported separately from cycles', () => {
  const nodes = [task('a', ['ghost']), task('b', ['ghost', 'a'])]
  assert.deepEqual(missingDependencies(nodes), [
    { task: 'a', dep: 'ghost' },
    { task: 'b', dep: 'ghost' },
  ])
  assert.equal(findCycle(nodes), null, 'a dangling reference is not a cycle')
})

test('validateDependencies returns the catalog error codes', () => {
  assert.deepEqual(validateDependencies([task('a')]), { ok: true })

  const missing = validateDependencies([task('a', ['ghost'])])
  assert.equal(missing.ok, false)
  assert.equal(/** @type {any} */ (missing).error.code, 'NOT_FOUND')
  assert.match(/** @type {any} */ (missing).error.message, /ghost/)

  const cyclic = validateDependencies([task('a', ['b']), task('b', ['a'])])
  assert.equal(cyclic.ok, false)
  assert.equal(/** @type {any} */ (cyclic).error.code, 'DEPENDENCY_CYCLE')
  // 契约 02 §3：message 必须带环路径，否则用户没法修
  assert.match(/** @type {any} */ (cyclic).error.message, /a -> b -> a/)
})

test('ready is derived: planned + every dependency done', () => {
  const nodes = [task('a', [], 'done'), task('b', ['a']), task('c', ['b']), task('d')]
  // 顺序是拓扑序（依赖在前），不是字典序：d 是根，b 在 a 下面一层，所以 d 先。
  assert.deepEqual(readyTasks(nodes), ['d', 'b'])
  assert.deepEqual(readyTasks(nodes), ['d', 'b'], 'and it is stable across calls')
})

test('running or gate tasks are not in the ready set even with satisfied deps', () => {
  const nodes = [task('a', [], 'done'), task('b', ['a'], 'running'), task('c', ['a'], 'gate')]
  assert.deepEqual(readyTasks(nodes), [])
})

test('a cancelled upstream does NOT unblock its downstream (T6)', () => {
  const nodes = [task('a', [], 'cancelled'), task('b', ['a'])]
  const statusById = new Map(nodes.map((node) => [node.id, node.status]))
  assert.equal(depsSatisfied(nodes[1], statusById), false, 'cancelled is not done')
  assert.deepEqual(readyTasks(nodes), [])
  assert.deepEqual(blockedTasks(nodes), [{ id: 'b', waitingFor: ['a'] }])
})

test('blockedTasks names who it is waiting for, not just that it is blocked', () => {
  const nodes = [task('a', [], 'running'), task('b', [], 'done'), task('c', ['a', 'b'], 'planned')]
  assert.deepEqual(blockedTasks(nodes), [{ id: 'c', waitingFor: ['a'] }])
})

test('duplicate dependencies are harmless, not an error', () => {
  const nodes = [task('a', [], 'done'), task('b', ['a', 'a', 'a'])]
  assert.deepEqual(validateDependencies(nodes), { ok: true })
  assert.deepEqual(readyTasks(nodes), ['b'])
})

test('an empty graph is valid and yields nothing', () => {
  assert.deepEqual(validateDependencies([]), { ok: true })
  assert.deepEqual(readyTasks([]), [])
  assert.deepEqual(blockedTasks([]), [])
  assert.equal(findCycle([]), null)
})
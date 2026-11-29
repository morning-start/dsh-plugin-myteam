import test from 'node:test'
import assert from 'node:assert/strict'

import {
  ACTIONS,
  FINAL_STATUSES,
  TASK_STATUSES,
  TRANSITIONS,
  applyAction,
  canApply,
  checkStateInvariants,
  isFinal,
  viewColumn,
} from '../src/task-machine.js'

/** @param {string} status @param {string | null} [assignee] */
const state = (status, assignee = status === 'running' || status === 'gate' ? 'm1' : null) => ({ status, assignee })

test('the stored states are exactly the five from D1-prime, and ready is not one of them', () => {
  assert.deepEqual([...TASK_STATUSES], ['planned', 'running', 'gate', 'done', 'cancelled'])
  assert.ok(!TASK_STATUSES.includes('ready'))
  assert.ok(!TASK_STATUSES.includes('blocked'))
  assert.deepEqual([...FINAL_STATUSES], ['done', 'cancelled'])
})

test('every action has a source and a target, and the table is closed', () => {
  assert.deepEqual([...ACTIONS], ['assign', 'submit', 'pass', 'fail', 'revoke', 'cancel'])
  for (const action of ACTIONS) {
    const rule = TRANSITIONS[action]
    assert.ok(rule.from.length > 0, `${action} must be reachable from somewhere`)
    assert.ok(TASK_STATUSES.includes(rule.to), `${action} targets a status that is not stored: ${rule.to}`)
    for (const from of rule.from) assert.ok(TASK_STATUSES.includes(from))
  }
  // 终态没有任何出边
  for (const final of FINAL_STATUSES) {
    for (const action of ACTIONS) assert.equal(canApply(final, action), false, `${final} must be a sink`)
  }
})

test('only the nine edges in the table are legal', () => {
  const legal = [
    ['planned', 'assign'],
    ['running', 'assign'],
    ['running', 'submit'],
    ['gate', 'pass'],
    ['gate', 'fail'],
    ['running', 'revoke'],
    ['planned', 'cancel'],
    ['running', 'cancel'],
    ['gate', 'cancel'],
  ]
  for (const [status, action] of legal) assert.ok(canApply(status, action), `${status} -${action}-> should be legal`)

  for (const status of TASK_STATUSES) {
    for (const action of ACTIONS) {
      const expected = legal.some(([s, a]) => s === status && a === action)
      assert.equal(canApply(status, action), expected, `${status} -${action}-> is ${expected ? 'missing' : 'wrongly allowed'}`)
    }
  }
})

test('an illegal edge is INVALID_TRANSITION, not a silent no-op', () => {
  const result = applyAction(state('done'), 'assign', { depsReady: true, assignee: 'm2' })
  assert.equal(result.ok, false)
  assert.equal(/** @type {any} */ (result).error.code, 'INVALID_TRANSITION')
  assert.match(/** @type {any} */ (result).error.message, /allowed from/)
})

test('an unknown action is a payload error, and the message lists the real ones', () => {
  const result = applyAction(state('planned'), 'finish')
  assert.equal(/** @type {any} */ (result).error.code, 'INVALID_PAYLOAD')
  assert.match(/** @type {any} */ (result).error.message, /assign, submit, pass, fail, revoke, cancel/)
})

test('assign refuses while dependencies are unfinished (T6)', () => {
  const result = applyAction(state('planned'), 'assign', { depsReady: false, assignee: 'm1' })
  assert.equal(/** @type {any} */ (result).error.code, 'TASK_NOT_READY')
  assert.equal(/** @type {any} */ (result).error.retryable, true, 'it will be possible later')
})

test('assign without a member is INVALID_PAYLOAD: running must have an assignee (T3)', () => {
  const result = applyAction(state('planned'), 'assign', { depsReady: true })
  assert.equal(/** @type {any} */ (result).error.code, 'INVALID_PAYLOAD')
})

test('assign works from planned, and re-assign works from running only without a live attempt', () => {
  const first = applyAction(state('planned'), 'assign', { depsReady: true, assignee: 'm1' })
  assert.deepEqual(first, { ok: true, value: { status: 'running', assignee: 'm1' } })

  // 换人接手：旧 attempt 已结束
  const handover = applyAction(state('running', 'm1'), 'assign', { depsReady: true, assignee: 'm2', hasActiveAttempt: false })
  assert.deepEqual(handover, { ok: true, value: { status: 'running', assignee: 'm2' } })

  // 同一任务两个活跃 Attempt = T5
  const second = applyAction(state('running', 'm1'), 'assign', { depsReady: true, assignee: 'm2', hasActiveAttempt: true })
  assert.equal(/** @type {any} */ (second).error.code, 'ATTEMPT_STALE')
})

test('submit needs a live attempt, otherwise the generation is stale', () => {
  assert.equal(applyAction(state('running'), 'submit', { hasActiveAttempt: true }).ok, true)
  const stale = applyAction(state('running'), 'submit', { hasActiveAttempt: false })
  assert.equal(/** @type {any} */ (stale).error.code, 'ATTEMPT_STALE')
})

test('pass without evidence is TASK_NOT_READY: done is never a claim (EV4)', () => {
  for (const evidence of [undefined, 0]) {
    const result = applyAction(state('gate'), 'pass', { evidence, scopeOk: true })
    assert.equal(/** @type {any} */ (result).error.code, 'TASK_NOT_READY', `evidence=${evidence}`)
    assert.equal(/** @type {any} */ (result).error.retryable, true)
  }
})

test('pass without a passing scope check is OUT_OF_SCOPE_WRITE, not "probably fine" (T4)', () => {
  for (const scopeOk of [false, undefined]) {
    const result = applyAction(state('gate'), 'pass', { evidence: 2, scopeOk })
    assert.equal(/** @type {any} */ (result).error.code, 'OUT_OF_SCOPE_WRITE', `scopeOk=${scopeOk}`)
  }
})

test('a fully satisfied pass reaches done', () => {
  const result = applyAction(state('gate', 'm1'), 'pass', { evidence: 1, scopeOk: true })
  assert.deepEqual(result, { ok: true, value: { status: 'done', assignee: 'm1' } })
})

test('revoke clears the assignee so planned stays a clean state (T3)', () => {
  const result = applyAction(state('running', 'm1'), 'revoke')
  assert.deepEqual(result, { ok: true, value: { status: 'planned', assignee: null } })
})

test('cancel reaches a sink from every non-final state and keeps the assignee as history', () => {
  for (const from of ['planned', 'running', 'gate']) {
    const result = applyAction(state(from, 'm1'), 'cancel')
    assert.equal(result.ok, true)
    assert.equal(/** @type {any} */ (result).value.status, 'cancelled')
    assert.equal(isFinal('cancelled'), true)
  }
})

test('fail returns to running with the assignee intact, waiting for a new attempt', () => {
  const result = applyAction(state('gate', 'm1'), 'fail')
  assert.deepEqual(result, { ok: true, value: { status: 'running', assignee: 'm1' } })
  // 状态机自己不会重新开 attempt —— 那是 assign 的事，且必须先没有活跃 attempt
  const again = applyAction(state('running', 'm1'), 'assign', { depsReady: true, assignee: 'm1', hasActiveAttempt: true })
  assert.equal(again.ok, false)
})

test('state invariants catch a projection that the machine could never have produced', () => {
  assert.deepEqual(checkStateInvariants({ status: 'running', assignee: 'm1' }), { ok: true })
  assert.deepEqual(checkStateInvariants({ status: 'planned', assignee: null }), { ok: true })

  const noAssignee = checkStateInvariants({ status: 'running', assignee: null })
  assert.equal(/** @type {any} */ (noAssignee).error.code, 'ENTITY_UNAVAILABLE')

  const plannedAssigned = checkStateInvariants({ status: 'planned', assignee: 'm1' })
  assert.equal(/** @type {any} */ (plannedAssigned).error.code, 'ENTITY_UNAVAILABLE')

  const unknown = checkStateInvariants({ status: 'ready' })
  assert.equal(/** @type {any} */ (unknown).error.code, 'ENTITY_UNAVAILABLE')
})

test('the board column is derived, and never stored', () => {
  assert.equal(viewColumn({ status: 'planned' }, true), 'ready')
  assert.equal(viewColumn({ status: 'planned' }, false), 'blocked')
  assert.equal(viewColumn({ status: 'running' }, false), 'running')
  assert.equal(viewColumn({ status: 'gate' }, false), 'gate')
  assert.equal(viewColumn({ status: 'done' }, false), 'done')
  assert.equal(viewColumn({ status: 'cancelled' }, false), 'cancelled')
})
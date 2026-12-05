import test from 'node:test'
import assert from 'node:assert/strict'

import {
  KNOWLEDGE_STATUS_ZH,
  RUN_STATUS_ZH,
  STATUS_ZH,
  shortId,
  statusDot,
  timeOf,
} from '../../client/format.js'
import { BUCKETS, NAV } from '../../client/nav.js'

test('shortId keeps the last six characters and degrades to a dash', () => {
  assert.equal(shortId('task-10-0f6ac0db'), '0f6ac0db'.slice(-6))
  assert.equal(shortId('abc'), 'abc')
  assert.equal(shortId(''), '—')
  assert.equal(shortId(null), '—')
  assert.equal(shortId(42), '—')
})

test('timeOf formats finite timestamps and refuses everything else', () => {
  const formatted = timeOf(Date.UTC(2026, 11, 5, 8, 0, 0))
  assert.equal(typeof formatted, 'string')
  assert.notEqual(formatted, '—')
  assert.equal(timeOf(Number.NaN), '—')
  assert.equal(timeOf(Infinity), '—')
  assert.equal(timeOf('2026-12-05'), '—')
  assert.equal(timeOf(undefined), '—')
})

test('statusDot maps the three colour families and the default', () => {
  assert.equal(statusDot('active'), 'mt-dot run')
  assert.equal(statusDot('running'), 'mt-dot run')
  assert.equal(statusDot('blocked'), 'mt-dot gate')
  assert.equal(statusDot('gate'), 'mt-dot gate')
  assert.equal(statusDot('cancelled'), 'mt-dot fail')
  assert.equal(statusDot('failed'), 'mt-dot fail')
  assert.equal(statusDot('done'), 'mt-dot')
  assert.equal(statusDot(undefined), 'mt-dot')
})

test('the navigation is ten entries in fixed order', () => {
  assert.deepEqual(
    NAV.map((item) => item.label),
    ['概览', '待确认', '任务', '团队', '运行', '知识', '记忆', '定义', '设置', '审计'],
  )
  assert.equal(new Set(NAV.map((item) => item.id)).size, 10)
  for (const item of NAV) assert.ok(item.icon.length > 10, `${item.id} needs an icon path`)
})

test('the board columns are the six fixed buckets', () => {
  assert.deepEqual(
    BUCKETS.map(([id]) => id),
    ['ready', 'blocked', 'running', 'gate', 'done', 'cancelled'],
  )
  assert.deepEqual(
    BUCKETS.map(([, label]) => label),
    ['可开工', '等依赖', '进行中', '待裁决', '已完成', '已取消'],
  )
})

test('status maps keep every human label', () => {
  assert.equal(STATUS_ZH.active, '在册')
  assert.equal(STATUS_ZH.paused, '已暂停')
  assert.equal(RUN_STATUS_ZH.completed, '已完成')
  assert.equal(KNOWLEDGE_STATUS_ZH.proposed, '待采纳')
  assert.equal(KNOWLEDGE_STATUS_ZH.superseded, '已被取代')
})
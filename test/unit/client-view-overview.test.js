import test from 'node:test'
import assert from 'node:assert/strict'

import { renderOverview, StatCards } from '../../client/views/overview.js'
import { makeCoreComponents } from '../../client/components/core.js'
import { makeSnapshot } from '../fakes/client-snapshot.js'
import { byTag, fakeUseState, h, textOf } from '../fakes/fake-h.js'

const ui = makeCoreComponents({ h, useState: fakeUseState })

test('StatCards shows the four baseline counters', () => {
  const node = StatCards({ h, snapshot: makeSnapshot() })
  const text = textOf(node)
  assert.match(text, /团队/)
  assert.match(text, /4 名成员/)
  assert.match(text, /3/)
  assert.match(text, /1 个在跑 · 0 个待裁决/)
  assert.match(text, /在册成员/)
  assert.match(text, /可接活的人/)
  assert.match(text, /待处理命令/)
  assert.match(text, /工作单队列/)
  assert.equal(node.children.length, 4)
  assert.ok(node.children.every((card) => card.props.className.includes('mt-stat')))
})

test('the overview lists the team card with its members', () => {
  const node = renderOverview({ h, snapshot: makeSnapshot(), go: () => {}, ui })
  const text = textOf(node)
  assert.match(text, /内置队/)
  assert.match(text, /验证内置三人群/)
  assert.match(text, /4 人/)
  assert.match(text, /需求负责人/)
  assert.match(text, /工程师/)
  assert.match(text, /看名册/)
})

test('the overview shows the planned banner only when a plan waits', () => {
  const none = textOf(renderOverview({ h, snapshot: makeSnapshot(), go: () => {}, ui }))
  assert.doesNotMatch(none, /个计划等你确认/)

  const withPlan = textOf(
    renderOverview({
      h,
      snapshot: makeSnapshot({
        runs: [{ id: 'run-1', status: 'planned', goal: 'x' }],
      }),
      go: () => {},
      ui,
    }),
  )
  assert.match(withPlan, /1 个计划等你确认/)
  assert.match(withPlan, /去确认/)
})

test('the overview explains how to create the first team', () => {
  const text = textOf(
    renderOverview({
      h,
      snapshot: makeSnapshot({ teams: [], members: [], totals: { ...makeSnapshot().totals, teams: 0, members: 0 } }),
      go: () => {},
      ui,
    }),
  )
  assert.match(text, /还没有团队。让队长在会话里调用 myteam_create_team。/)
})

test('the overview buttons route through go()', () => {
  const calls = []
  const node = renderOverview({ h, snapshot: makeSnapshot(), go: (page) => calls.push(page), ui })
  assert.ok(calls.length === 0)
  for (const button of byTag(node, 'button')) button.props.onClick?.()
  assert.ok(calls.includes('team'))
})
test('the overview counts only active members and marks the rest as left', () => {
  const base = makeSnapshot()
  const archived = {
    ...base.members[0],
    id: 'member-9-left0000',
    instanceName: '已归档的人',
    status: 'archived',
  }
  const node = renderOverview({
    h,
    snapshot: { ...base, members: [...base.members, archived] },
    go: () => {},
    ui,
  })
  const text = textOf(node)
  assert.match(text, /4 人/)
  assert.match(text, /1 已离开/)
  assert.doesNotMatch(text, /已归档的人/)
})

test('a dissolved team is history: it does not inflate the overview count and is named as dissolved', () => {
  const base = makeSnapshot()
  const dissolved = { ...base.teams[0], id: 'team-9-gone0000', name: '已解散的队', status: 'dissolved' }
  const snapshot = { ...base, teams: [...base.teams, dissolved] }
  const text = textOf(renderOverview({ h, snapshot, go: () => {}, ui }))

  // 卡片计数只报在册
  assert.match(text, /1 个在册 · 1 支已解散/)
  // 解散的队不进概览卡片列表（团队页才是看历史的地方）
  assert.doesNotMatch(text, /已解散的队/)
  // 但"有几支已经没了"要说出来，不能悄悄少掉
  const cards = textOf(StatCards({ h, snapshot }))
  assert.match(cards, /另有 1 支已解散/)
})

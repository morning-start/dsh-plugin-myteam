import test from 'node:test'
import assert from 'node:assert/strict'

import { MemberCard, RosterTree, Subagents, TeamWizard, renderMemberDetail, renderTeam } from '../../client/views/team.js'
import { makeCoreComponents } from '../../client/components/core.js'
import { makeSnapshot } from '../fakes/client-snapshot.js'
import { byTag, fakeUseState, h, textOf } from '../fakes/fake-h.js'

const classCount = (node, prefix, found = []) => {
  if (!node || typeof node !== 'object') return found
  if (String(node.props?.className ?? '').split(' ')[0] === prefix) found.push(node)
  for (const child of node.children ?? []) classCount(child, prefix, found)
  return found
}

const ui = makeCoreComponents({ h, useState: fakeUseState })
const noop = () => {}
const base = { h, snapshot: makeSnapshot(), onOpen: noop, onGo: noop, dissolve: null, onLoadAgentLog: async () => ({ lines: [] }), useState: fakeUseState, ui }

const buttonWith = (node, text) => byTag(node, 'button').find((button) => textOf(button).includes(text))

test('the team page header counts roster and shows the team block', () => {
  const node = renderTeam(base)
  const text = textOf(node)
  assert.match(text, /1 个团队/)
  assert.match(text, /4 名成员/)
  assert.match(text, /4 名可接活/)
  assert.match(text, /内置队/)
  assert.match(text, /聘成员/)
  assert.match(text, /队长/)
  assert.match(text, /目标/)
  assert.match(text, /验证内置三人群/)
  assert.equal(byTag(node, MemberCard).length, 4)
})

test('the team page says when there is no team at all', () => {
  const text = textOf(renderTeam({ ...base, snapshot: makeSnapshot({ teams: [], members: [] }) }))
  assert.match(text, /还没有团队。/)
})

test('member cards carry identity, doing, purpose, chips and open the detail', () => {
  const opened = []
  const card = MemberCard({ h, member: makeSnapshot().members[1], onOpen: (id) => opened.push(id), ui })
  const text = textOf(card)
  assert.match(text, /工程师/)
  assert.match(text, /d1/)
  assert.match(text, /在册/)
  assert.match(text, /task-10-0f6ac0db · 派分身写两个文件/)
  assert.match(text, /实现需求并自测，交付时带证据。/)
  assert.match(text, /写集/)
  assert.match(text, /gen 2 · 1 子成员/)
  assert.match(text, /查看 ›/)
  card.props.onClick()
  assert.deepEqual(opened, ['member-5-987875e6b'])
})

test('a released member card still renders its status', () => {
  const member = { ...makeSnapshot().members[0], status: 'released', doing: null }
  const text = textOf(MemberCard({ h, member, onOpen: noop, ui }))
  assert.match(text, /已释放/)
  assert.match(text, /空闲 · 没有在手任务/)
})

test('the dissolve confirmation goes ask -> confirm / cancel', () => {
  const calls = []
  const dissolve = {
    confirmingId: null,
    busy: false,
    error: null,
    onAsk: (id) => calls.push(['ask', id]),
    onConfirm: (id) => calls.push(['confirm', id]),
    onCancel: () => calls.push(['cancel']),
  }
  const page = renderTeam({ ...base, dissolve })
  buttonWith(page, '解散').props.onClick()
  assert.deepEqual(calls, [['ask', 'team-1-1a2b3c4d']])

  const confirming = renderTeam({ ...base, dissolve: { ...dissolve, confirmingId: 'team-1-1a2b3c4d' } })
  buttonWith(confirming, '确认解散').props.onClick()
  buttonWith(confirming, '取消').props.onClick()
  assert.deepEqual(calls, [['ask', 'team-1-1a2b3c4d'], ['confirm', 'team-1-1a2b3c4d'], ['cancel']])
  assert.match(textOf(renderTeam({ ...base, dissolve: { ...dissolve, error: '命令失败：boom' } })), /命令失败：boom/)
})

test('the member stop goes ask -> confirm / cancel, and an idle member says there is nothing to stop', () => {
  const calls = []
  const member = makeSnapshot().members[1]
  const stop = {
    confirmingId: null,
    busy: false,
    error: null,
    notice: null,
    onAsk: (id) => calls.push(['ask', id]),
    onConfirm: (id) => calls.push(['confirm', id]),
    onCancel: () => calls.push(['cancel']),
  }
  const detail = (extra = {}, value = member) =>
    renderMemberDetail({ h, member: value, teamName: '内置队', onBack: noop, onLoadLog: async () => ({ lines: [] }), stop: { ...stop, ...extra }, useState: fakeUseState })

  buttonWith(detail(), '停止这个成员').props.onClick()
  assert.deepEqual(calls, [['ask', 'member-5-987875e6b']])

  const confirming = detail({ confirmingId: 'member-5-987875e6b' })
  buttonWith(confirming, '确认停止').props.onClick()
  buttonWith(confirming, '取消').props.onClick()
  assert.deepEqual(calls, [['ask', 'member-5-987875e6b'], ['confirm', 'member-5-987875e6b'], ['cancel']])

  assert.match(textOf(detail({ error: '命令失败：boom' })), /命令失败：boom/)
  assert.match(textOf(detail({ notice: '已打断成员 member-5-987875e6b' })), /已发出停止/)

  // 空闲成员（doing = null）没有可停的回合：不画按钮，说明为什么
  const idle = { ...member, doing: null }
  assert.match(textOf(detail({}, idle)), /空闲成员没有可停的回合/)
  assert.equal(buttonWith(detail({}, idle), '停止这个成员'), undefined)
})

test('the roster tree nests the child under its parent and marks depth', () => {
  const snapshot = makeSnapshot()
  const node = RosterTree({ h, snapshot, teams: snapshot.teams, onOpen: noop })
  const text = textOf(node)
  assert.match(text, /4 名成员 · 含 1 子/)
  assert.match(text, /队长位置/)
  assert.match(text, /位置，不是角色或成员/)
  assert.match(text, /d1 · 硬上限|d2 · 硬上限/)
  assert.equal(classCount(node, 'mt-tr').length, 5) /* 队长位置 + 3 个根成员 + 1 个子成员 */
})

test('the subagents section explains the host limitation and its empty state', () => {
  const text = textOf(Subagents({ h, items: [], onLoadLog: noop, useState: fakeUseState }))
  assert.match(text, /0 个在跑/)
  assert.match(text, /宿主只列当前加载的会话；成员在名册里，这里不重复/)
  assert.match(text, /没有正在加载的子代理会话。/)

  const withItem = textOf(
    Subagents({ h, items: [{ sessionId: 'session-x-123456', preset: 'myteam', cwd: 'C:\\work' }], onLoadLog: noop, useState: fakeUseState }),
  )
  assert.match(withItem, /session-x-123456/)
  assert.match(withItem, /myteam/)
  assert.match(withItem, /看记录/)
})

test('the member detail shows snapshot, doing, write and read sets, and the record', () => {
  const member = makeSnapshot().members[1]
  const text = textOf(renderMemberDetail({ h, member, teamName: '内置队', onBack: noop, onLoadLog: async () => ({ lines: [] }), useState: fakeUseState }))
  assert.match(text, /‹ 返回名册/)
  assert.match(text, /工程师/)
  assert.match(text, /member-5-987875e6b/)
  assert.match(text, /内置队/)
  assert.match(text, /角色 工程师/)
  assert.match(text, /gen 2/)
  assert.match(text, /深度 1/)
  assert.match(text, /1 个子成员/)
  assert.match(text, /会话已绑定/)
  assert.match(text, /hash sha256:765e5/)
  assert.match(text, /task-10-0f6ac0db · 派分身写两个文件/)
  assert.match(text, /工具 allow/)
  assert.match(text, /6 条/)
  assert.match(text, /聘任时没有指定读边界：这个成员可以读整个项目。/)
  assert.match(text, /违规计数/)
  assert.match(text, /gen 2 · d1/)
})

test('a read-only member and an unspawned member are described honestly', () => {
  const reviewer = makeSnapshot().members[3]
  const text = textOf(renderMemberDetail({ h, member: reviewer, teamName: '内置队', onBack: noop, useState: fakeUseState }))
  assert.match(text, /没有会话（未 spawn）/)
  assert.match(text, /写集为空：这个成员只能读。/)
  assert.match(text, /会话未绑定/)

  const limited = {
    ...reviewer,
    readSet: { wildcard: false, patterns: ['app/**'] },
    status: 'paused',
  }
  const limitedText = textOf(renderMemberDetail({ h, member: limited, onBack: noop, useState: fakeUseState }))
  assert.match(limitedText, /1 条/)
  assert.match(limitedText, /这个成员已暂停/)
  assert.match(limitedText, /恢复要队长调用 myteam_resume/)
})
const makeHooks = () => {
  const states = []
  let index = 0
  const useState = (initial) => {
    const i = index++
    if (!(i in states)) states[i] = typeof initial === 'function' ? initial() : initial
    return [
      states[i],
      (next) => {
        states[i] = typeof next === 'function' ? next(states[i]) : next
      },
    ]
  }
  const draw = (fn) => {
    index = 0
    return fn()
  }
  return { useState, draw }
}

test('the create button splits into a menu with manual, blueprint and roles entries', () => {
  const hooks = makeHooks()
  let node = hooks.draw(() => renderTeam({ ...base, useState: hooks.useState }))
  byTag(node, 'button').find((button) => textOf(button).trim() === '▾').props.onClick()
  node = hooks.draw(() => renderTeam({ ...base, useState: hooks.useState }))
  const text = textOf(node)
  assert.match(text, /手动新建/)
  assert.match(text, /从蓝图构建/)
  assert.match(text, /从全局角色选配/)
  const blueprintItem = byTag(node, 'button').find((button) => textOf(button).includes('从蓝图构建'))
  assert.equal(blueprintItem.props.disabled, true, 'no global blueprints means the entry is disabled')
})

test('the manual wizard generates a create-team instruction', () => {
  const hooks = makeHooks()
  let node = hooks.draw(() => TeamWizard({ h, snapshot: makeSnapshot(), initial: { mode: 'manual' }, onClose: () => {}, useState: hooks.useState }))
  const inputs = byTag(node, 'input')
  inputs[1].props.onChange({ target: { value: '结算队' } })
  inputs[2].props.onChange({ target: { value: '把结算页做到能交付' } })
  node = hooks.draw(() => TeamWizard({ h, snapshot: makeSnapshot(), initial: { mode: 'manual' }, onClose: () => {}, useState: hooks.useState }))
  byTag(node, 'button').find((button) => textOf(button).trim() === '生成指令').props.onClick()
  node = hooks.draw(() => TeamWizard({ h, snapshot: makeSnapshot(), initial: { mode: 'manual' }, onClose: () => {}, useState: hooks.useState }))
  const pre = byTag(node, 'pre').map((item) => textOf(item)).join('\n')
  assert.match(pre, /myteam_create_team/)
  assert.match(pre, /结算队/)
})

test('blueprint team creation is a direct button, not only a menu item', () => {
  const withBlueprints = makeSnapshot({
    global: {
      root: 'C:/repo/myteam/global',
      roles: [{ id: 'product', name: '需求负责人', writeZones: ['product'], allow: ['read'] }],
      blueprints: [{ id: 'basic-squad', name: '最小可跑队', purpose: '跑闭环', roster: [{ roleId: 'product', count: 1 }] }],
      workflows: [],
    },
  })
  const page = renderTeam({ ...base, snapshot: withBlueprints })
  const direct = byTag(page, 'button').find((button) => textOf(button).trim() === '从蓝图建队')
  assert.ok(direct, 'a direct 从蓝图建队 button must exist next to 新建团队')
  assert.equal(direct.props.disabled, false, 'enabled when the global library has a blueprint')

  const empty = renderTeam({ ...base, snapshot: makeSnapshot({ global: { roles: [], blueprints: [], workflows: [] } }) })
  const blocked = byTag(empty, 'button').find((button) => textOf(button).trim() === '从蓝图建队')
  assert.ok(blocked)
  assert.equal(blocked.props.disabled, true, 'disabled with an explanation when there is no blueprint')
  assert.match(blocked.props.title, /全局库还没有蓝图/)
})

test('the blueprint wizard expands the roster into appoint instructions', () => {
  const hooks = makeHooks()
  const snapshot = makeSnapshot({
    global: {
      root: 'C:/repo/myteam/global',
      roles: [
        { id: 'product', name: '需求负责人', writeZones: ['product'], allow: ['read'] },
        { id: 'reviewer', name: '审查者', writeZones: [], allow: ['read'] },
      ],
      blueprints: [
        { id: 'basic-squad', name: '最小可跑队', purpose: '跑闭环', roster: [{ roleId: 'product', count: 1 }, { roleId: 'reviewer', count: 1 }] },
      ],
      workflows: [],
    },
  })
  let node = hooks.draw(() => TeamWizard({ h, snapshot, initial: { mode: 'blueprint' }, onClose: () => {}, useState: hooks.useState }))
  byTag(node, 'button').find((button) => textOf(button).trim() === '最小可跑队').props.onClick()
  node = hooks.draw(() => TeamWizard({ h, snapshot, initial: { mode: 'blueprint' }, onClose: () => {}, useState: hooks.useState }))
  byTag(node, 'button').find((button) => textOf(button).trim() === '生成指令').props.onClick()
  node = hooks.draw(() => TeamWizard({ h, snapshot, initial: { mode: 'blueprint' }, onClose: () => {}, useState: hooks.useState }))
  const pre = byTag(node, 'pre').map((item) => textOf(item)).join('\n')
  assert.match(pre, /myteam_create_team/)
  assert.match(pre, /myteam_appoint/)
  assert.match(pre, /basic-squad/)
})

test('an empty project still offers the create button', () => {
  const node = renderTeam({ ...base, snapshot: makeSnapshot({ teams: [], members: [] }) })
  assert.ok(byTag(node, 'button').some((button) => textOf(button).trim() === '新建团队'))
})

test('an empty project explains the two ways to start, and offers the blueprint chips', () => {
  const empty = renderTeam({ ...base, snapshot: makeSnapshot({ teams: [], members: [], global: { roles: [], blueprints: [], workflows: [] } }) })
  const emptyText = textOf(empty)
  assert.match(emptyText, /还没有团队：先建一支/)
  assert.match(emptyText, /手动建队/)
  assert.ok(buttonWith(empty, '去定义页新建蓝图'), 'no blueprint: point at the definitions page')

  const withBlueprint = renderTeam({
    ...base,
    snapshot: makeSnapshot({
      teams: [],
      members: [],
      global: {
        roles: [{ id: 'product', name: '需求负责人', writeZones: ['product'], allow: ['read'] }],
        blueprints: [
          { id: 'basic-squad', name: '最小可跑队', purpose: '跑闭环', roster: [{ roleId: 'product', count: 1 }, { roleId: 'reviewer', count: 1 }] },
        ],
        workflows: [],
      },
    }),
  })
  const chip = buttonWith(withBlueprint, '用蓝图「最小可跑队」建队')
  assert.ok(chip, 'each blueprint gets a one-click entry')
  assert.match(chip.props.title, /product×1/)
  assert.match(chip.props.title, /reviewer×1/)
})

test('the roles tab copies global roles and appoints each selected count', () => {
  const hooks = makeHooks()
  const snapshot = makeSnapshot({
    roles: [],
    global: {
      root: 'C:/repo/myteam/global',
      roles: [
        { id: 'product', name: '需求负责人', writeZones: ['product'], allow: ['read'] },
        { id: 'reviewer', name: '审查者', writeZones: [], allow: ['read'] },
      ],
      blueprints: [],
      workflows: [],
    },
  })
  const draw = () => hooks.draw(() => TeamWizard({ h, snapshot, initial: { mode: 'roles' }, onClose: () => {}, useState: hooks.useState }))
  let node = draw()
  const boxes = byTag(node, 'input').filter((input) => input.props.type === 'checkbox')
  boxes[0].props.onChange()
  node = draw()
  const boxes2 = byTag(node, 'input').filter((input) => input.props.type === 'checkbox')
  boxes2[1].props.onChange()
  node = draw()
  const countInput = byTag(node, 'input').filter((input) => input.props.type === 'number').pop()
  countInput.props.onChange({ target: { value: '2' } })
  node = draw()
  const textInputs = byTag(node, 'input').filter((input) => !input.props.type || input.props.type === 'text')
  textInputs[1].props.onChange({ target: { value: '选配队' } })
  textInputs[2].props.onChange({ target: { value: '从全局角色组队' } })
  node = draw()
  byTag(node, 'button').find((button) => textOf(button).trim() === '生成指令').props.onClick()
  node = draw()
  const pre = byTag(node, 'pre').map((item) => textOf(item)).join('\n')
  assert.match(pre, /myteam_global_copy/)
  assert.match(pre, /"id":"product"/)
  assert.match(pre, /myteam_create_team/)
  assert.match(pre, /"roleId":"product","zoneSubset":\["product"\]/)
  assert.equal((pre.match(/myteam_appoint/g) ?? []).length, 3, 'two product instances plus one reviewer')
})

test('the append wizard targets an existing team and emits appointments only', () => {
  const hooks = makeHooks()
  const snapshot = makeSnapshot({
    global: {
      root: 'C:/repo/myteam/global',
      roles: [{ id: 'reviewer', name: '审查者', writeZones: [], allow: ['read'] }],
      blueprints: [],
      workflows: [],
    },
  })
  const draw = () => hooks.draw(() => TeamWizard({ h, snapshot, initial: { mode: 'append', teamId: 'team-1-1a2b3c4d' }, onClose: () => {}, useState: hooks.useState }))
  let node = draw()
  const boxes = byTag(node, 'input').filter((input) => input.props.type === 'checkbox')
  boxes[boxes.length - 1].props.onChange()
  node = draw()
  byTag(node, 'button').find((button) => textOf(button).trim() === '生成指令').props.onClick()
  node = draw()
  const pre = byTag(node, 'pre').map((item) => textOf(item)).join('\n')
  assert.match(pre, /追加到已有团队 team-1-1a2b3c4d/)
  assert.doesNotMatch(pre, /myteam_create_team/)
  assert.match(pre, /myteam_appoint/)
})

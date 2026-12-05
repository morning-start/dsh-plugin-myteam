import test from 'node:test'
import assert from 'node:assert/strict'

import {
  BlueprintTab,
  GlobalRoles,
  WorkflowTab,
  buildBlueprintInstructions,
  renderDefinitions,
  renderGlobalLibrary,
  renderRoleDetail,
} from '../../client/views/definitions.js'
import { makeCoreComponents } from '../../client/components/core.js'
import { makeSnapshot } from '../fakes/client-snapshot.js'
import { byClass, byTag, h, textOf } from '../fakes/fake-h.js'

const ui = makeCoreComponents({ h, useState: () => ['', () => {}] })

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

const projectRole = {
  id: 'engineer',
  name: '工程师',
  purpose: '实现需求并自测，交付时带证据。',
  allow: ['read', 'glob', 'grep', 'write', 'pwsh'],
  deny: [],
  writeZones: ['app/**', 'src/**'],
  readZones: '*',
  skills: ['tests'],
  instructions: '你是工程师。',
  hash: 'sha256:765e5172e7647c00d145333f7441e8f15dd3aa7f0ed8b146c6f5fc512efee746',
  scope: 'project',
  history: [{ revision: 2, summary: '补 pwsh', hash: 'sha256:aa' }],
}

const globalRole = {
  id: 'engineer',
  name: '工程师',
  purpose: '实现需求并自测，交付时带证据。',
  allow: ['read', 'write'],
  deny: [],
  writeZones: ['app/**'],
  skills: [],
  hash: 'sha256:765e5172e7647c00d145333f7441e8f15dd3aa7f0ed8b146c6f5fc512efee746',
  scope: 'global',
  builtin: false,
}

const blueprint = {
  id: 'basic-squad',
  name: '三人小队',
  purpose: '从需求到审查的最小队形',
  roster: [{ roleId: 'code-front', count: 2 }, { roleId: 'reviewer', count: 1 }],
  workflowId: 'basic-flow',
  defaults: { concurrency: 3, boardColumns: ['planned', 'running', 'gate', 'done', 'cancelled'], laneBy: 'member', gates: ['command', 'review'] },
  version: 1,
  origin: 'builtin',
  builtin: true,
  hash: 'sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
}

const workflow = {
  id: 'basic-flow',
  name: '基础流程',
  goal: '把需求做到能交付',
  completionCondition: '全部任务 done',
  gates: ['command', 'review'],
  templates: [{ key: 'T1', title: '定契约', roleId: 'code-front', count: 1, deps: [], acceptance: 2 }],
  templateDefs: [{ key: 'T1', title: '定契约', roleId: 'code-front', count: 1, deps: [], gates: ['command'], acceptance: ['契约存在'] }],
  version: 1,
  origin: 'user',
  builtin: false,
  hash: 'sha256:cccccccccccccccccccccccccccccc',
}

const globalOf = (overrides = {}) => ({
  root: 'C:\\home\\myteam\\global',
  roles: [globalRole],
  blueprints: [blueprint],
  workflows: [workflow],
  ...overrides,
})

const buttonWith = (node, text) => byTag(node, 'button').find((button) => textOf(button).includes(text))
const cardWithClass = (node, className) => byClass(node, className)[0]

test('the project definitions list zone counts and clickable role cards', () => {
  const hooks = makeHooks()
  const snapshot = makeSnapshot({ roles: [projectRole] })
  const node = hooks.draw(() => renderDefinitions({ h, snapshot, ui, useState: hooks.useState }))
  const text = textOf(node)
  assert.match(text, /范围：当前项目/)
  assert.match(text, /project\.json 已读到/)
  assert.match(text, /1 个角色定义/)
  assert.match(text, /3 个：product \/ app \/ tests/)
  assert.match(text, /工程师/)
  assert.match(text, /实现需求并自测，交付时带证据。/)
  assert.match(text, /工具 5/)
  assert.match(text, /写集 2/)
  assert.match(text, /在岗 1/)
  assert.match(text, /查看 ›/)

  const card = cardWithClass(node, 'mt-role-card clickable')
  card.props.onClick()
  const detail = hooks.draw(() => renderDefinitions({ h, snapshot, ui, useState: hooks.useState }))
  assert.match(textOf(detail), /‹ 返回定义/)
  assert.match(textOf(detail), /人设全文/)
})

test('the role detail shows instructions, tools, zones, skills and history', () => {
  const text = textOf(renderRoleDetail({ h, role: projectRole, members: makeSnapshot().members, onBack: () => {} }))
  assert.match(text, /‹ 返回定义/)
  assert.match(text, /hash sha256:765e/)
  assert.match(text, /1 名在岗成员/)
  assert.match(text, /你是工程师。/)
  assert.match(text, /工具面/)
  assert.match(text, /read/)
  assert.match(text, /deny 未声明/)
  assert.match(text, /写 app\/\*\*/)
  assert.match(text, /读 全部/)
  assert.match(text, /Skill/)
  assert.match(text, /tests/)
  assert.match(text, /最近改动/)
  assert.match(text, /r2 · 补 pwsh/)
})

test('a role without instructions and without zones says so', () => {
  const bare = { ...projectRole, instructions: '', allow: [], deny: [], writeZones: [], readZones: [] }
  const text = textOf(renderRoleDetail({ h, role: bare, members: [], onBack: () => {} }))
  assert.match(text, /角色没有写 instructions。聘任时就不会注入人设。/)
  assert.match(text, /allow 未声明/)
  assert.match(text, /写集未声明/)
  assert.match(text, /读集未声明/)
})

test('the global library starts on the roles tab and shows its counts and root', () => {
  const hooks = makeHooks()
  const snapshot = makeSnapshot({ global: globalOf() })
  const node = hooks.draw(() =>
    renderGlobalLibrary({
      h,
      snapshot,
      useState: hooks.useState,
      onUpdate: () => {},
      onSaveBlueprint: () => {},
      onSaveWorkflow: () => {},
      definitionBusy: false,
      onGlobalAction: () => {},
      actionMessage: null,
      roleMessage: null,
      blueprintMessage: null,
      workflowMessage: null,
      ui,
    }),
  )
  const text = textOf(node)
  assert.match(text, /全局库/)
  assert.match(text, /角色 1/)
  assert.match(text, /蓝图 1/)
  assert.match(text, /工作流 1/)
  assert.match(text, /C:\\home\\myteam\\global/)

  // 页签内容现在作为组件渲染（hook 各自独立）；文本断言单独渲染角色页签。
  const roleHooks = makeHooks()
  const rolesText = textOf(
    roleHooks.draw(() =>
      GlobalRoles({
        h,
        snapshot,
        onUpdate: () => {},
        message: null,
        busy: false,
        onGlobalAction: () => {},
        actionMessage: null,
        useState: roleHooks.useState,
        ui,
      }),
    ),
  )
  assert.match(rolesText, /1 个全局角色/)
  assert.doesNotMatch(rolesText, /复制到项目/)
  assert.match(rolesText, /下架/)
})

test('the global roles card edits into a patch and saves it', () => {
  const hooks = makeHooks()
  const saves = []
  const snapshot = makeSnapshot({ global: globalOf() })
  const node = hooks.draw(() =>
    GlobalRoles({
      h,
      snapshot,
      onUpdate: (payload) => saves.push(payload),
      message: null,
      busy: false,
      onGlobalAction: () => {},
      actionMessage: null,
      useState: hooks.useState,
      ui,
    }),
  )
  const text = textOf(node)
  assert.match(text, /工具 2/)
  assert.match(text, /写集 1/)
  assert.match(text, /编辑/)

  buttonWith(node, '编辑').props.onClick()
  const form = hooks.draw(() =>
    GlobalRoles({
      h,
      snapshot,
      onUpdate: (payload) => saves.push(payload),
      message: null,
      busy: false,
      onGlobalAction: () => {},
      actionMessage: null,
      useState: hooks.useState,
      ui,
    }),
  )
  assert.match(textOf(form), /人设 instructions（留空则不改）/)
  assert.match(textOf(form), /改动摘要（必填，进历史）/)
  buttonWith(form, '保存到全局库').props.onClick()
  assert.deepEqual(saves, [
    {
      roleId: 'engineer',
      summary: '',
      patch: {
        profile: { name: '工程师', purpose: '实现需求并自测，交付时带证据。' },
        capability: { toolPolicy: { allow: ['read', 'write'] }, writeZones: ['app/**'] },
      },
    },
  ])
})

test('a builtin global role offers no edit, archive or copy', () => {
  const snapshot = makeSnapshot({ global: globalOf({ roles: [{ ...globalRole, builtin: true }] }) })
  const text = textOf(GlobalRoles({ h, snapshot, onUpdate: () => {}, message: null, busy: false, onGlobalAction: () => {}, actionMessage: null, useState: () => ['', () => {}], ui }))
  assert.match(text, /内置/)
  assert.doesNotMatch(text, /复制到项目/)
  assert.doesNotMatch(text, /下架/)
  assert.doesNotMatch(text, /编辑/)
})

test('blueprints show roster, workflow name, defaults and hide edit when builtin', () => {
  const hooks = makeHooks()
  const snapshot = makeSnapshot({ global: globalOf() })
  const node = hooks.draw(() =>
    BlueprintTab({ h, snapshot, onSave: () => {}, message: null, busy: false, onGlobalAction: () => {}, actionMessage: null, useState: hooks.useState }),
  )
  const text = textOf(node)
  assert.match(text, /1 张/)
  assert.match(text, /三人小队/)
  assert.match(text, /code-front ×2/)
  assert.match(text, /基础流程/)
  assert.match(text, /并发 3 · 5 列 · member · 门禁 命令验证 → 审查/)
  assert.doesNotMatch(text, /复制到项目/)
  assert.doesNotMatch(text, /下架/)
})

test('the blueprint form parses the roster and sends a draft', () => {
  const hooks = makeHooks()
  const saves = []
  const snapshot = makeSnapshot({ global: globalOf({ blueprints: [] }) })
  const draw = (hooksDraw) => hooksDraw()
  draw(() => hooks.draw(() => BlueprintTab({ h, snapshot, onSave: () => {}, message: null, busy: false, onGlobalAction: () => {}, actionMessage: null, useState: hooks.useState })))
  const opened = hooks.draw(() =>
    BlueprintTab({ h, snapshot, onSave: (id, payload) => saves.push([id, payload]), message: null, busy: false, onGlobalAction: () => {}, actionMessage: null, useState: hooks.useState }),
  )
  /* 没有点"新建蓝图"时表单不出现；用同一套 hooks 再画一次并点击 */
  const before = textOf(opened)
  assert.match(before, /蓝图库是空的/)

  const firstNode = hooks.draw(() =>
    BlueprintTab({ h, snapshot, onSave: (id, payload) => saves.push([id, payload]), message: null, busy: false, onGlobalAction: () => {}, actionMessage: null, useState: hooks.useState }),
  )
  buttonWith(firstNode, '新建蓝图').props.onClick()
  const formNode = hooks.draw(() =>
    BlueprintTab({ h, snapshot, onSave: (id, payload) => saves.push([id, payload]), message: null, busy: false, onGlobalAction: () => {}, actionMessage: null, useState: hooks.useState }),
  )
  assert.match(textOf(formNode), /新建蓝图/)
  assert.match(textOf(formNode), /队形（roleId×数量，逗号分隔）/)
  buttonWith(formNode, '保存蓝图').props.onClick()
  assert.equal(saves.length, 1)
  assert.equal(saves[0][0], '__new')
  assert.deepEqual(saves[0][1].draft.roster, [])
  assert.equal(saves[0][1].draft.defaults.concurrency, 3)
})

test('workflows show gate chain, usage count and template rows', () => {
  const hooks = makeHooks()
  const snapshot = makeSnapshot({ global: globalOf() })
  const text = textOf(hooks.draw(() =>
    WorkflowTab({ h, snapshot, onSave: () => {}, message: null, busy: false, onGlobalAction: () => {}, actionMessage: null, useState: hooks.useState }),
  ))
  assert.match(text, /1 个/)
  assert.match(text, /基础流程/)
  assert.match(text, /全部任务 done/)
  assert.match(text, /命令验证 → 审查/)
  assert.match(text, /1 个蓝图/)
  assert.match(text, /T1 定契约 · code-front/)
  assert.match(text, /无前置 · 2 AC/)
})

test('the workflow form sends the parsed templates array', () => {
  const hooks = makeHooks()
  const saves = []
  const snapshot = makeSnapshot({ global: globalOf({ workflows: [] }) })
  hooks.draw(() => WorkflowTab({ h, snapshot, onSave: () => {}, message: null, busy: false, onGlobalAction: () => {}, actionMessage: null, useState: hooks.useState }))
  const node = hooks.draw(() =>
    WorkflowTab({ h, snapshot, onSave: (id, payload) => saves.push([id, payload]), message: null, busy: false, onGlobalAction: () => {}, actionMessage: null, useState: hooks.useState }),
  )
  buttonWith(node, '新建工作流').props.onClick()
  const formNode = hooks.draw(() =>
    WorkflowTab({ h, snapshot, onSave: (id, payload) => saves.push([id, payload]), message: null, busy: false, onGlobalAction: () => {}, actionMessage: null, useState: hooks.useState }),
  )
  assert.match(textOf(formNode), /TaskTemplate（JSON 数组）/)
  buttonWith(formNode, '保存工作流').props.onClick()
  assert.equal(saves.length, 1)
  assert.equal(saves[0][1].draft.taskTemplates.length, 2)
  assert.deepEqual(saves[0][1].draft.gates, ['command', 'review'])
})
test('a blueprint expands into a create-team plus one appoint per slot', () => {
  const blueprint = { id: 'basic-squad', name: '最小可跑队', purpose: '跑闭环', roster: [{ roleId: 'product', count: 1 }, { roleId: 'engineer', count: 2 }, { roleId: 'reviewer', count: 1 }] }
  const roleById = new Map([
    ['product', { id: 'product', name: '需求负责人', writeZones: ['product'] }],
    ['engineer', { id: 'engineer', name: '工程师', writeZones: ['app', 'tests'] }],
    ['reviewer', { id: 'reviewer', name: '审查者', writeZones: [] }],
  ])
  const built = buildBlueprintInstructions({
    blueprint,
    zoneNames: ['product', 'app', 'tests'],
    roleById,
    teamId: 'team-basic-squad',
    name: '最小可跑队',
    goal: '跑闭环',
    picks: [
      { roleId: 'product', zones: ['product'] },
      { roleId: 'engineer', zones: ['app'] },
      { roleId: 'engineer', zones: ['tests'] },
      { roleId: 'reviewer', zones: [] },
    ],
  })
  assert.equal(built.error, undefined)
  assert.match(built.text, /1\) myteam_create_team \{"teamId":"team-basic-squad","name":"最小可跑队","goal":"跑闭环"\}/)
  assert.match(built.text, /2\) myteam_appoint \{"teamId":"team-basic-squad","roleId":"product","zoneSubset":\["product"\]\}/)
  assert.match(built.text, /3\) myteam_appoint \{"teamId":"team-basic-squad","roleId":"engineer","zoneSubset":\["app"\]\}/)
  assert.match(built.text, /4\) myteam_appoint \{"teamId":"team-basic-squad","roleId":"engineer","zoneSubset":\["tests"\]\}/)
  // reviewer 是只读：不写 zoneSubset（空数组没有意义）
  assert.match(built.text, /5\) myteam_appoint \{"teamId":"team-basic-squad","roleId":"reviewer"\}/)
})

test('the instantiate form refuses overlapping zones and unknown roles', () => {
  const blueprint = { id: 'b', name: 'B', roster: [{ roleId: 'engineer', count: 2 }] }
  const roleById = new Map([['engineer', { id: 'engineer', writeZones: ['app'] }]])
  const overlap = buildBlueprintInstructions({
    blueprint,
    zoneNames: ['app'],
    roleById,
    teamId: 'team-b',
    name: 'B',
    goal: '',
    picks: [{ roleId: 'engineer', zones: ['app'] }, { roleId: 'engineer', zones: ['app'] }],
  })
  assert.match(overlap.error, /被两个新成员同时选中/)

  const missing = buildBlueprintInstructions({
    blueprint,
    zoneNames: ['app'],
    roleById,
    teamId: 'team-b',
    name: 'B',
    goal: '',
    picks: [{ roleId: 'ghost', zones: [] }],
  })
  assert.match(missing.error, /找不到/)
})

test('the project definitions page imports a global role through the copy action', () => {
  const hooks = makeHooks()
  const calls = []
  const snapshot = makeSnapshot({
    roles: [projectRole],
    global: globalOf({ roles: [globalRole, { ...globalRole, id: 'reviewer', name: '审查者' }] }),
  })
  const props = {
    h,
    snapshot,
    ui,
    useState: hooks.useState,
    onGlobalAction: (command, payload) => calls.push({ command, payload }),
    actionMessage: null,
  }
  let node = hooks.draw(() => renderDefinitions(props))
  assert.match(textOf(node), /从全局库引入角色/)
  const open = byTag(node, 'button').find((button) => (button.children ?? []).join(' ') === '从全局库引入角色')
  assert.ok(open, 'the import button exists')
  open.props.onClick()
  node = hooks.draw(() => renderDefinitions(props))
  const importButtons = byTag(node, 'button').filter((button) => (button.children ?? []).join(' ') === '引入')
  assert.equal(importButtons.length, 1, 'only roles missing from the project are listed')
  importButtons[0].props.onClick()
  assert.deepEqual(calls, [{ command: 'copy', payload: { kind: 'role', id: 'reviewer', to: 'project' } }])
})

test('an append run emits only appointments, numbered from one', () => {
  const built = buildBlueprintInstructions({
    blueprint: { id: 'x', roster: [] },
    zoneNames: ['app'],
    roleById: new Map([['engineer', { id: 'engineer', writeZones: ['app'] }]]),
    teamId: 'team-1-1a2b3c4d',
    name: '',
    goal: '',
    picks: [{ roleId: 'engineer', zones: ['app'] }],
    append: true,
  })
  assert.equal(built.error, undefined)
  assert.match(built.text, /追加到已有团队 team-1-1a2b3c4d/)
  assert.doesNotMatch(built.text, /myteam_create_team/)
  assert.match(built.text, /1\) myteam_appoint/)
})

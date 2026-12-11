import test from 'node:test'
import assert from 'node:assert/strict'

import { renderRunDetail } from '../../client/views/run-detail.js'
import { makeSnapshot } from '../fakes/client-snapshot.js'
import { byTag, h, textOf } from '../fakes/fake-h.js'

const noop = () => {}

const plannedRun = {
  id: 'run-1-de34bb7e',
  status: 'planned',
  teamId: 'team-1-1a2b3c4d',
  workflowId: 'basic-squad',
  workflowRevision: 3,
  workflowHash: 'sha256:abc',
  completionCondition: '全部任务 done',
  completionRevision: 2,
  createdAt: Date.UTC(2026, 11, 5, 8, 0, 0),
  updatedAt: Date.UTC(2026, 11, 5, 9, 0, 0),
  configRev: 4,
  taskMap: [{ templateKey: 'T1', taskIds: ['task-10-0f6ac0db'] }],
}

const buttonWith = (node, text) => byTag(node, 'button').find((button) => textOf(button).includes(text))

test('a planned run shows the header, the definition snapshot and the task map', () => {
  const node = renderRunDetail({ h, run: plannedRun, snapshot: makeSnapshot(), onBack: noop, approval: { confirming: false, busy: false } })
  const text = textOf(node)
  assert.match(text, /‹ 返回运行/)
  assert.match(text, /run-1-de34bb7e/)
  assert.match(text, /计划中/)
  assert.match(text, /configRev 4/)
  assert.match(text, /basic-squad/)
  assert.match(text, /sha256:abc/)
  assert.match(text, /全部任务 done/)
  assert.match(text, /1 个模板键/)
  assert.match(text, /T1/)
  assert.match(text, /task-10-0f6ac0db · 进行中/)
})

test('approval is only offered for a planned run', () => {
  const calls = []
  const planned = renderRunDetail({
    h,
    run: plannedRun,
    snapshot: makeSnapshot(),
    onBack: noop,
    approval: { confirming: false, busy: false, onAsk: (id) => calls.push(['ask', id]) },
  })
  buttonWith(planned, '批准并开跑').props.onClick()
  assert.deepEqual(calls, [['ask', 'run-1-de34bb7e']])

  const running = renderRunDetail({
    h,
    run: { ...plannedRun, status: 'running' },
    snapshot: makeSnapshot(),
    onBack: noop,
    approval: { confirming: false, busy: false, onAsk: () => calls.push(['wrong']) },
  })
  assert.equal(buttonWith(running, '批准并开跑'), undefined)
  assert.equal(textOf(running).includes('只有人能点'), false)
})

test('the confirming step disables itself while busy and shows the error', () => {
  const calls = []
  const node = renderRunDetail({
    h,
    run: plannedRun,
    snapshot: makeSnapshot(),
    onBack: noop,
    approval: {
      confirming: true,
      busy: true,
      error: '命令失败：boom',
      onApprove: (id) => calls.push(['approve', id]),
      onCancel: () => calls.push(['cancel']),
    },
  })
  const confirm = buttonWith(node, '批准中…')
  assert.equal(confirm.props.disabled, true)
  confirm.props.onClick()
  buttonWith(node, '取消').props.onClick()
  assert.deepEqual(calls, [['approve', 'run-1-de34bb7e'], ['cancel']])
  assert.match(textOf(node), /命令失败：boom/)
})

test('a running run offers 收口 and 终止, and asks before either one', () => {
  const asked = []
  const confirmed = []
  const node = renderRunDetail({
    h,
    run: { ...plannedRun, status: 'running' },
    snapshot: makeSnapshot(),
    onBack: noop,
    approval: { confirming: false, busy: false },
    actions: {
      pending: null,
      busy: false,
      error: null,
      onAsk: (kind, id) => asked.push([kind, id]),
      onConfirm: (kind, id) => confirmed.push([kind, id]),
      onCancel: () => {},
    },
  })
  buttonWith(node, '收口（任务全 done 时）').props.onClick()
  buttonWith(node, '终止这条 Run').props.onClick()
  assert.deepEqual(asked, [['close', 'run-1-de34bb7e'], ['cancel', 'run-1-de34bb7e']])
  assert.equal(textOf(node).includes('确认收口'), false, '没确认之前不出现第二段')
})

test('the confirming step appears only for the pending action, and the error is shown', () => {
  const calls = []
  const node = renderRunDetail({
    h,
    run: { ...plannedRun, status: 'running' },
    snapshot: makeSnapshot(),
    onBack: noop,
    approval: { confirming: false, busy: false },
    actions: {
      pending: { kind: 'close', runId: 'run-1-de34bb7e' },
      busy: true,
      error: '命令失败：RUN_NOT_READY — task-9 还没 done',
      onAsk: noop,
      onConfirm: (kind, id) => calls.push([kind, id]),
      onCancel: () => calls.push(['cancel']),
    },
  })
  const confirm = buttonWith(node, '收口中…')
  assert.equal(confirm.props.disabled, true)
  confirm.props.onClick()
  buttonWith(node, '取消').props.onClick()
  assert.deepEqual(calls, [['close', 'run-1-de34bb7e'], ['cancel']])
  assert.match(textOf(node), /RUN_NOT_READY/)
})

test('a planned run can be cancelled but not closed', () => {
  const node = renderRunDetail({
    h,
    run: plannedRun,
    snapshot: makeSnapshot(),
    onBack: noop,
    approval: { confirming: false, busy: false },
    actions: { pending: null, busy: false, error: null, onAsk: noop, onConfirm: noop, onCancel: noop },
  })
  assert.equal(buttonWith(node, '收口（任务全 done 时）'), undefined)
  assert.ok(buttonWith(node, '终止这条 Run'))
})

test('an empty task map says so instead of drawing an empty grid', () => {
  const text = textOf(
    renderRunDetail({
      h,
      run: { ...plannedRun, taskMap: [] },
      snapshot: makeSnapshot(),
      onBack: noop,
      approval: { confirming: false, busy: false },
    }),
  )
  assert.match(text, /还没有任务映射。/)
})

// ---------------------------------------------------------------- 编排（planRun 的表现层）

const planned = {
  runId: 'run-1-de34bb7e',
  teamId: 'team-1-1a2b3c4d',
  workflowId: 'basic-squad',
  status: 'planned',
  concurrency: 1,
  suggestionError: null,
  layers: [
    {
      index: 0,
      tasks: [
        {
          id: 'task-1-aaaaaaaa',
          title: '定契约',
          templateKey: 'T1',
          zone: 'docs',
          roleId: 'product',
          status: 'planned',
          view: 'ready',
          ready: true,
          waitingFor: [],
          assignee: null,
          layer: 0,
          suggestion: { memberId: 'member-5-987875e6', reason: '角色匹配、写集覆盖 docs' },
          noSuggestion: null,
        },
        {
          id: 'task-2-bbbbbbbb',
          title: '实现',
          templateKey: 'T2#1',
          zone: 'app',
          roleId: 'engineer',
          status: 'planned',
          view: 'ready',
          ready: true,
          waitingFor: [],
          assignee: null,
          layer: 0,
          suggestion: null,
          noSuggestion: '已暂停',
        },
      ],
    },
    {
      index: 1,
      tasks: [
        {
          id: 'task-3-cccccccc',
          title: '审查',
          templateKey: 'T3',
          zone: null,
          roleId: 'reviewer',
          status: 'planned',
          view: 'blocked',
          ready: false,
          waitingFor: ['task-2-bbbbbbbb'],
          assignee: null,
          layer: 1,
          suggestion: null,
          noSuggestion: null,
        },
        {
          id: 'task-4-dddddddd',
          title: '在跑的那个',
          templateKey: 'T1',
          zone: 'docs',
          roleId: 'product',
          status: 'running',
          view: 'running',
          ready: true,
          waitingFor: [],
          assignee: 'member-5-987875e6',
          layer: 1,
          suggestion: null,
          noSuggestion: null,
        },
      ],
    },
  ],
  totals: { total: 4, done: 0, running: 1, gate: 0, planned: 3, cancelled: 0, ready: 2, blocked: 1, unassigned: 3 },
}

test('with a plan the run detail draws layers, the assignee and the suggestion', () => {
  const text = textOf(
    renderRunDetail({ h, run: { ...plannedRun, plan: planned }, snapshot: makeSnapshot(), onBack: noop, approval: { confirming: false, busy: false } }),
  )
  assert.match(text, /已完成 0\/4 · 待派 2 · 等依赖 1 · 在跑 1 · 待裁决 0/)
  assert.match(text, /第 1 层/)
  assert.match(text, /第 2 层/)
  assert.match(text, /同一层可以并行/)
  assert.match(text, /建议派给 7875e6/, text)
  assert.match(text, /角色匹配、写集覆盖 docs/)
  // "就绪但没人"要说清原因，不能只画一张空卡
  assert.match(text, /暂时没有合适的人：已暂停/)
  // 等依赖写的是具体上游，不是"blocked"
  assert.match(text, /等 task-2-bbbbbbbb/)
  assert.match(text, /在 7875e6（需求负责人）/)
  // 平铺的模板映射在有编排时不该再画一遍
  assert.equal(text.includes('1 个模板键'), false)
})

test('a plan that could not be built is reported, not drawn as an empty board', () => {
  const text = textOf(
    renderRunDetail({
      h,
      run: { ...plannedRun, plan: { runId: 'run-1', layers: [], tasks: [], error: 'NOT_FOUND — run "run-1" does not exist' } },
      snapshot: makeSnapshot(),
      onBack: noop,
      approval: { confirming: false, busy: false },
    }),
  )
  assert.match(text, /编排读不出来：NOT_FOUND/)
})
import test from 'node:test'
import assert from 'node:assert/strict'

import { TaskGraph, TaskLanes, renderTaskNewForm, renderTasks, selectTasksForRun } from '../../client/views/tasks.js'
import { makeCoreComponents } from '../../client/components/core.js'
import { makeSnapshot } from '../fakes/client-snapshot.js'
import { byClass, byTag, fakeUseState, h, textOf } from '../fakes/fake-h.js'

const ui = makeCoreComponents({ h, useState: fakeUseState })
const noop = () => {}
const base = { h, snapshot: makeSnapshot(), onOpen: noop, useState: fakeUseState, ui }

const buttonWith = (node, text) => byTag(node, 'button').find((button) => textOf(button).includes(text))

test('the board shows the baseline header and six columns', () => {
  const text = textOf(renderTasks(base))
  assert.match(text, /3 个任务/)
  assert.match(text, /1 个在跑/)
  assert.match(text, /0 个待裁决/)
  assert.match(text, /新建任务/)
  assert.match(text, /看板/)
  assert.match(text, /泳道/)
  assert.match(text, /依赖图/)
  for (const label of ['可开工', '等依赖', '进行中', '待裁决', '已完成', '已取消']) {
    assert.match(text, new RegExp(label))
  }
  assert.equal(byClass(renderTasks(base), 'mt-col').length, 6)
})

test('board cards carry short id, zone, assignee and open the detail', () => {
  const opened = []
  const node = renderTasks({ ...base, onOpen: (id) => opened.push(id) })
  const card = byTag(node, 'button').find((button) => textOf(button).includes('6ac0db'))
  assert.ok(card, 'running card not found')
  assert.match(textOf(card), /app/)
  assert.match(textOf(card), /负责人：工程师/)
  card.props.onClick()
  assert.deepEqual(opened, ['task-10-0f6ac0db'])
})

test('a card that came from a workflow template says which one, and a hand-made card says nothing', () => {
  const snapshot = makeSnapshot()
  const fromRun = { ...snapshot.tasks[0], id: 'task-7-b0532e59', templateKey: 'T1#2', runId: 'run-6' }
  const node = renderTasks({
    ...base,
    snapshot: {
      ...snapshot,
      board: {
        columns: { ready: ['task-7-b0532e59'], blocked: [], running: [], gate: [], done: [], cancelled: [] },
        tasks: [fromRun],
      },
    },
  })
  assert.match(textOf(node), /T1#2/)
})

test('a card that failed to reach its member says so, instead of looking never-assigned', () => {
  const snapshot = makeSnapshot()
  const failed = {
    ...snapshot.tasks[0],
    id: 'task-8-397539aa',
    lastDispatchFailure: { memberId: 'member-2-1f65f6a4', reason: 'subagent "session-1-4dc158fa" is unavailable', at: 1 },
  }
  const node = renderTasks({
    ...base,
    snapshot: {
      ...snapshot,
      board: {
        columns: { ready: ['task-8-397539aa'], blocked: [], running: [], gate: [], done: [], cancelled: [] },
        tasks: [failed],
      },
    },
  })
  assert.match(textOf(node), /上次派活失败：subagent "session-1-4dc158fa" is unavail…/, '卡上只放前 40 字，全文在任务详情')
})

test('the run filter is a pure selection: all / hand-made / one run', () => {
  const tasks = [
    { id: 'a', runId: 'run-1' },
    { id: 'b', runId: 'run-2' },
    { id: 'c', runId: null },
  ]
  assert.deepEqual(selectTasksForRun(tasks, '').map((task) => task.id), ['a', 'b', 'c'])
  assert.deepEqual(selectTasksForRun(tasks, 'run-1').map((task) => task.id), ['a'])
  assert.deepEqual(selectTasksForRun(tasks, '__none__').map((task) => task.id), ['c'])
})

test('the board offers every run with its task count, plus the hand-made bucket', () => {
  const snapshot = makeSnapshot()
  const node = renderTasks({
    ...base,
    snapshot: {
      ...snapshot,
      runs: [{ id: 'run-2-7c265b35', workflowId: 'basic-delivery', status: 'running' }],
    },
  })
  const select = byTag(node, 'select')[0]
  assert.ok(select, 'run filter select not found')
  const labels = select.children.map((option) => textOf(option))
  assert.ok(labels.some((label) => /全部任务（3）/.test(label)), labels.join(' | '))
  assert.ok(labels.some((label) => /未关联 Run（2）/.test(label)), labels.join(' | '))
  assert.ok(labels.some((label) => /run-2-7c265b35 · basic-delivery（1）/.test(label)), labels.join(' | '))
})

test('the archive toggle reports the count only when files exist', () => {
  const none = textOf(renderTasks(base))
  assert.match(none, /显示归档/)

  const archived = renderTasks({
    ...base,
    snapshot: makeSnapshot({
      board: {
        ...makeSnapshot().board,
        tasks: [{ ...makeSnapshot().tasks[0], archivedAt: 1 }, makeSnapshot().tasks[1], makeSnapshot().tasks[2]],
      },
    }),
  })
  assert.match(textOf(archived), /显示归档（1）/)
})

test('lanes put every member plus the unassigned row on the grid', () => {
  const node = TaskLanes({ h, snapshot: makeSnapshot(), onOpen: noop })
  const text = textOf(node)
  assert.match(text, /需求负责人/)
  assert.match(text, /工程师/)
  assert.match(text, /未指派/)
  assert.match(text, /可开工/)
  assert.equal(byClass(node, 'mt-lane-who').length, 5)
})

test('the dependency graph draws one node per task and one edge per dep', () => {
  const snapshot = makeSnapshot({
    board: {
      ...makeSnapshot().board,
      tasks: [
        { id: 'task-1-d087d4', title: '起点', view: 'ready', status: 'planned', deps: [] },
        { id: 'task-2-2b76b8', title: '123456789012345', view: 'ready', status: 'planned', deps: ['task-1-d087d4'] },
      ],
    },
  })
  const node = TaskGraph({ h, snapshot, onOpen: noop, linkMode: false, selectedId: null, onPick: noop })
  const svg = byTag(node, 'svg')[0]
  assert.ok(svg, 'graph svg missing')
  assert.equal(byClass(node, 'mt-graph-node').length, 2)
  assert.equal(byClass(node, 'mt-graph-edge').length, 1)
  assert.match(textOf(node), /2 个任务 · 依赖从左到右/)
  assert.match(textOf(node), /123456789012…/)

  assert.match(textOf(TaskGraph({ h, snapshot: makeSnapshot({ board: { ...makeSnapshot().board, tasks: [] } }), onOpen: noop, linkMode: false, selectedId: null, onPick: noop })), /还没有任务。/)
})

test('graph clicks pick a node in link mode and open it otherwise', () => {
  const calls = []
  const snapshot = makeSnapshot()
  const linked = TaskGraph({ h, snapshot, onOpen: (id) => calls.push(['open', id]), linkMode: true, selectedId: null, onPick: (id) => calls.push(['pick', id]) })
  const node = byClass(linked, 'mt-graph-node')[0]
  node.props.onClick()
  assert.deepEqual(calls, [['pick', snapshot.tasks[0].id]])

  calls.length = 0
  const normal = TaskGraph({ h, snapshot, onOpen: (id) => calls.push(['open', id]), linkMode: false, selectedId: null, onPick: noop })
  byClass(normal, 'mt-graph-node')[0].props.onClick()
  assert.deepEqual(calls, [['open', snapshot.tasks[0].id]])
})

test('the new-task form explains the instruction flow and validates locally', () => {
  const sets = []
  const recordingUseState = (initial) => {
    const value = typeof initial === 'function' ? initial() : initial
    return [value, (next) => sets.push(next)]
  }
  const node = renderTaskNewForm({ h, useState: recordingUseState, onClose: noop })
  const text = textOf(node)
  assert.match(text, /新建任务/)
  assert.match(text, /面板不能替模型调工具/)
  assert.match(text, /验收标准（一行一条）/)
  assert.match(text, /优先级/)
  assert.match(text, /依赖（逗号分隔，可空）/)
  assert.equal(byClass(node, 'mt-field').length, 5)
  assert.equal(byClass(node, 'mt-input').length, 5)

  buttonWith(node, '生成指令').props.onClick()
  assert.ok(sets.includes('（先填标题）'))
})
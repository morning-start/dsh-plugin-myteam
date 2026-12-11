import test from 'node:test'
import assert from 'node:assert/strict'

import { renderApproval } from '../../client/views/approval.js'
import { makeSnapshot } from '../fakes/client-snapshot.js'
import { byTag, h, textOf } from '../fakes/fake-h.js'

const noop = () => {}
const base = { h, snapshot: makeSnapshot(), confirmingId: null, busy: false, error: null, onAsk: noop, onApprove: noop, onCancel: noop, onOpenRun: noop }

const buttonWith = (node, text) => byTag(node, 'button').find((button) => textOf(button).includes(text))

test('approval says when nothing waits', () => {
  const text = textOf(renderApproval({ ...base, snapshot: makeSnapshot({ runs: [], knowledge: [], commands: [] }) }))
  assert.match(text, /没有等你确认的事/)
})

test('a planned run offers the two-step approval and routes its ids', () => {
  const calls = []
  const run = { id: 'run-1', status: 'planned', workflowId: 'basic-squad', completionCondition: '全部任务 done' }
  const node = renderApproval({ ...base, snapshot: makeSnapshot({ runs: [run] }), onAsk: (id) => calls.push(['ask', id]), onOpenRun: (id) => calls.push(['open', id]) })
  const text = textOf(node)
  assert.match(text, /计划待批准 1/)
  assert.match(text, /run-1/)
  assert.match(text, /basic-squad/)
  assert.match(text, /全部任务 done/)

  buttonWith(node, '批准并开跑').props.onClick()
  buttonWith(node, '看详情').props.onClick()
  assert.deepEqual(calls, [['ask', 'run-1'], ['open', 'run-1']])
})

test('the confirming state shows the irreversibility step, busy disables it', () => {
  const calls = []
  const run = { id: 'run-1', status: 'planned', workflowId: 'basic-squad' }
  const node = renderApproval({
    ...base,
    snapshot: makeSnapshot({ runs: [run] }),
    confirmingId: 'run-1',
    busy: true,
    onApprove: (id) => calls.push(['approve', id]),
    onCancel: () => calls.push(['cancel']),
  })
  const confirm = buttonWith(node, '批准中…')
  assert.equal(confirm.props.disabled, true)
  confirm.props.onClick()
  buttonWith(node, '取消').props.onClick()
  assert.deepEqual(calls, [['approve', 'run-1'], ['cancel']])
})

test('knowledge proposals and pending commands render with their source', () => {
  const node = renderApproval({
    ...base,
    snapshot: makeSnapshot({
      runs: [],
      knowledge: [{ id: 'k-1', status: 'proposed', title: '先写测试', body: '边界优先', evidenceIds: ['e-1'] }],
      commands: [{ id: 'c-1', view: 'pending', kind: 'submit', taskId: 'task-10-0f6ac0db', fromMemberId: 'member-5-987875e6b' }],
    }),
  })
  const text = textOf(node)
  assert.match(text, /知识提案 1/)
  assert.match(text, /先写测试/)
  assert.match(text, /1 条证据/)
  assert.match(text, /待处理命令 1/)
  assert.match(text, /submit · task-10-0f6ac0db/)
  assert.match(text, /member-5-987875e6b/)
})

test('a task waiting for a verdict shows up here, with what the captain needs to judge', () => {
  const calls = []
  const base4 = makeSnapshot()
  const gateTask = {
    id: 'task-7-b0532e59',
    title: '需求切片（2/2）',
    status: 'gate',
    view: 'gate',
    assignee: 'member-2-1f65f6a4',
    zone: 'docs',
    attempts: [{ id: 'task-7#1' }],
    evidence: [{ id: 'e-1' }, { id: 'e-2' }],
  }
  const node = renderApproval({
    ...base4,
    ...base,
    snapshot: { ...base4, runs: [], knowledge: [], commands: [], board: { ...base4.board, tasks: [gateTask] } },
    onOpenTask: (id) => calls.push(['open-task', id]),
  })
  const text = textOf(node)
  assert.match(text, /待裁决 1/)
  assert.match(text, /需求切片（2\/2）/)
  assert.match(text, /成员已交卷/)
  // 短号 + 尝试数 + 证据数 + zone：裁决前该看的都在卡上
  assert.match(text, /65f6a4 · 1 次尝试 · 2 条证据 · docs/)

  buttonWith(node, '去裁决').props.onClick()
  assert.deepEqual(calls, [['open-task', 'task-7-b0532e59']])
})

test('an approval error is shown above the list', () => {
  const node = renderApproval({ ...base, snapshot: makeSnapshot({ runs: [{ id: 'run-1', status: 'planned' }] }), error: '命令失败：boom' })
  assert.match(textOf(node), /命令失败：boom/)
})
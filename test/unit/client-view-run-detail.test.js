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
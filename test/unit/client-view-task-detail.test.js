import test from 'node:test'
import assert from 'node:assert/strict'

import { renderTaskDetail, renderVerdictPanel } from '../../client/views/task-detail.js'
import { byClass, byTag, fakeUseState, h, textOf } from '../fakes/fake-h.js'

const members = [
  { id: 'member-5-987875e6b', roleId: 'engineer', instanceName: '工程师' },
]

const runningTask = {
  id: 'task-10-0f6ac0db',
  title: '派分身写两个文件',
  status: 'running',
  priority: 1,
  zone: 'app',
  assignee: 'member-5-987875e6b',
  acceptance: ['src/a.txt 与 src/b.txt 都存在', '两个文件内容都是 hello'],
  evidence: [{ id: 'evidence-9-f2a14a3d', attemptId: 'attempt-2', kind: 'command-output', summary: '两个文件均为 5 字节' }],
  attempts: [
    { id: 'attempt-1', generation: 1, outcome: 'revoked' },
    { id: 'attempt-2', generation: 2, outcome: undefined },
  ],
  verdicts: [],
  deps: [],
}

const noop = () => {}
const base = { h, task: runningTask, members, onBack: noop, useState: fakeUseState }

const buttonWith = (node, text) => byTag(node, 'button').find((button) => textOf(button).includes(text))

test('the detail header carries the baseline identity line', () => {
  const text = textOf(renderTaskDetail(base))
  assert.match(text, /‹ 返回任务/)
  assert.match(text, /派分身写两个文件/)
  assert.match(text, /进行中/)
  assert.match(text, /P1/)
  assert.match(text, /task-10-0f6ac0db/)
  assert.match(text, /zone app/)
  assert.match(text, /负责人 工程师/)
  assert.match(text, /2 次尝试/)
})

test('a task made from a workflow template shows its origin, and the run is one click away', () => {
  const calls = []
  const built = { ...runningTask, templateKey: 'T1#2', templateRoleId: 'product', runId: 'run-6-86ace9f3' }
  const node = renderTaskDetail({ ...base, task: built, onOpenRun: (id) => calls.push(id) })
  const text = textOf(node)
  assert.match(text, /来自模板 T1#2/)

  buttonWith(node, '看 Run').props.onClick()
  assert.deepEqual(calls, ['run-6-86ace9f3'])

  // 手建任务没有来源：不画"来自模板"，也不画"看 Run"
  const manual = textOf(renderTaskDetail(base))
  assert.doesNotMatch(manual, /来自模板/)
  assert.equal(buttonWith(renderTaskDetail(base), '看 Run'), undefined)
})

test('acceptance, evidence and attempts render as lists', () => {
  const text = textOf(renderTaskDetail(base))
  assert.match(text, /验收标准/)
  assert.match(text, /2 条/)
  assert.match(text, /src\/a\.txt 与 src\/b\.txt 都存在/)
  assert.match(text, /验证证据/)
  assert.match(text, /1 条/)
  assert.match(text, /attempt-2/)
  assert.match(text, /command-output · 两个文件均为 5 字节/)
  assert.match(text, /evidence-9-f2a14a3d/)
  assert.match(text, /尝试/)
  assert.match(text, /attempt-1 · 第 1 代/)
  assert.match(text, /revoked/)
  assert.match(text, /attempt-2 · 第 2 代/)
  assert.match(text, /在跑/)
})

test('empty sections say so instead of drawing empty cards', () => {
  const text = textOf(
    renderTaskDetail({
      ...base,
      task: { ...runningTask, acceptance: [], evidence: [], attempts: [], verdicts: [] },
    }),
  )
  assert.match(text, /（没有验收标准——不应该出现：创建时至少要求一条）/)
  assert.match(text, /还没有证据。没有证据的任务不能被完成。/)
  assert.match(text, /还没有尝试。/)
  assert.match(text, /没有依赖（可以直接开工）/)
})

test('verdict history and dependencies show with short ids', () => {
  const text = textOf(
    renderTaskDetail({
      ...base,
      task: {
        ...runningTask,
        verdicts: [{ outcome: 'pass', note: '证据齐全' }],
        deps: ['task-1-d087d4'],
      },
    }),
  )
  assert.match(text, /裁决/)
  assert.match(text, /证据齐全/)
  assert.match(text, /pass/)
  assert.match(text, /1 个/)
  assert.match(text, /task-1-d087d4/)
  assert.match(text, /d087d4/)
})

test('a dispatch failure is listed with its reason and can regenerate the assign instruction', () => {
  const sets = []
  const recordingUseState = (initial) => [typeof initial === 'function' ? initial() : initial, (next) => sets.push(next)]
  const failed = {
    ...runningTask,
    status: 'planned',
    assignee: null,
    attempts: [],
    evidence: [],
    dispatchFailures: [
      { memberId: 'member-5-987875e6b', attemptId: 'task-10-0f6ac0db#1', reason: 'subagent "s-1" is unavailable', at: 1 },
    ],
  }
  const node = renderTaskDetail({ ...base, task: failed, useState: recordingUseState })
  const text = textOf(node)
  assert.match(text, /派活记录/)
  assert.match(text, /1 次没送到/)
  assert.match(text, /member-5-987875e6b · subagent "s-1" is unavailable/)

  buttonWith(node, '重新派活（生成指令）').props.onClick()
  const written = sets.find((value) => typeof value === 'string' && value.includes('myteam_task_assign'))
  assert.ok(written, `no instruction generated: ${JSON.stringify(sets)}`)
  assert.match(written, /member-5-987875e6b/, '重派要用上次那个成员作为默认，人能改')
})

test('a task without failures draws no dispatch section at all', () => {
  const text = textOf(renderTaskDetail(base))
  assert.doesNotMatch(text, /派活记录/)
})

test('the release card appears only for a done task and builds a safe requestKey', () => {
  const running = renderTaskDetail(base)
  assert.equal(buttonWith(running, '生成发布指令'), undefined)

  const sets = []
  const recordingUseState = (initial) => [typeof initial === 'function' ? initial() : initial, (next) => sets.push(next)]
  const done = renderTaskDetail({
    ...base,
    task: { ...runningTask, status: 'done' },
    useState: recordingUseState,
  })
  const text = textOf(done)
  assert.match(text, /发布/)
  assert.match(text, /requested → accepted → completed \/ failed/)

  buttonWith(done, '生成发布指令').props.onClick()
  const generated = sets.find((value) => typeof value === 'string' && value.includes('myteam_effect_request'))
  assert.ok(generated, 'release instruction not generated')
  assert.match(generated, /release_task-10-0f6ac0db_v0_1_0/)
  assert.match(generated, /外部动作做完后调用 myteam_effect_settle/)
})

test('a gate task offers the verdict panel with the latest attempt prefilled', () => {
  const sets = []
  const recordingUseState = (initial) => [typeof initial === 'function' ? initial() : initial, (next) => sets.push(next)]
  const node = renderTaskDetail({ ...base, task: { ...runningTask, status: 'gate' }, useState: recordingUseState })
  const text = textOf(node)
  assert.match(text, /任务在门禁上/)
  assert.match(text, /裁决是队长的动作/)
  assert.equal(byClass(node, 'mt-input')[0].props.value, 'attempt-2')

  buttonWith(node, '生成裁决指令').props.onClick()
  assert.ok(sets.includes('（写一句理由：fail 没有理由，成员只能靠猜）'))
})

test('the verdict panel refuses an empty attempt id before anything else', () => {
  const sets = []
  const recordingUseState = (initial) => [typeof initial === 'function' ? initial() : initial, (next) => sets.push(next)]
  const node = renderVerdictPanel({ h, task: { id: 'task-x', attempts: [] }, useState: recordingUseState })
  buttonWith(node, '生成裁决指令').props.onClick()
  assert.ok(sets.includes('（先填 attemptId——裁决必须指向某一次尝试）'))
})
import test from 'node:test'
import assert from 'node:assert/strict'

import { renderRuns } from '../../client/views/runs.js'
import { makeCoreComponents } from '../../client/components/core.js'
import { makeSnapshot } from '../fakes/client-snapshot.js'
import { byClass, byTag, fakeUseState, h, textOf } from '../fakes/fake-h.js'

const ui = makeCoreComponents({ h, useState: fakeUseState })
const noop = () => {}

test('an empty project says how to create the first run', () => {
  const text = textOf(renderRuns({ h, snapshot: makeSnapshot({ runs: [] }), onOpen: noop, ui }))
  assert.match(text, /还没有 Run。让队长在会话里调用 myteam_run_create。/)
})

test('the list header counts runs, running and planned ones', () => {
  const runs = [
    { id: 'run-1', status: 'planned', workflowId: 'basic-squad' },
    { id: 'run-2', status: 'running', workflowId: 'basic-squad' },
    { id: 'run-3', status: 'running', workflowId: 'basic-squad' },
  ]
  const text = textOf(renderRuns({ h, snapshot: makeSnapshot({ runs }), onOpen: noop, ui }))
  assert.match(text, /3 个 Run/)
  assert.match(text, /2 个进行中/)
  assert.match(text, /1 个待批准/)
})

test('a run card carries status, workflow, progress and the three revs', () => {
  const snapshot = makeSnapshot({
    runs: [
      {
        id: 'run-1-de34bb7e',
        status: 'running',
        workflowId: 'basic-squad',
        workflowRevision: 3,
        completionRevision: 2,
        configRev: 4,
        completionCondition: '全部任务 done',
        taskMap: [{ templateKey: 'T1', taskIds: ['task-1-d087d4'] }, { templateKey: 'T2', taskIds: ['task-10-0f6ac0db'] }],
      },
    ],
    board: {
      ...makeSnapshot().board,
      tasks: [
        { id: 'task-1-d087d4', status: 'done', title: '起点' },
        { id: 'task-10-0f6ac0db', status: 'running', title: '第二个' },
      ],
    },
  })
  const opened = []
  const node = renderRuns({ h, snapshot, onOpen: (id) => opened.push(id), ui })
  const text = textOf(node)
  assert.match(text, /run-1-de34bb7e/)
  assert.match(text, /进行中/)
  assert.match(text, /basic-squad/)
  assert.match(text, /全部任务 done/)
  assert.match(text, /1 \/ 2 完成/)
  assert.match(text, /定义 rev 3/)
  assert.match(text, /完成条件 rev 2/)
  assert.match(text, /configRev 4/)

  const progress = byClass(node, 'mt-progress')[0]
  assert.equal(progress.children[0].props.style.width, '50%')

  byTag(node, 'button').find((button) => textOf(button).includes('run-1-de34bb7e')).props.onClick()
  assert.deepEqual(opened, ['run-1-de34bb7e'])
})

test('a run without a task map shows a zero-width progress bar', () => {
  const node = renderRuns({
    h,
    snapshot: makeSnapshot({ runs: [{ id: 'run-x', status: 'planned', workflowId: 'w' }] }),
    onOpen: noop,
    ui,
  })
  assert.equal(byClass(node, 'mt-progress')[0].children[0].props.style.width, '0%')
  assert.match(textOf(node), /0 \/ 0 完成/)
  assert.match(textOf(node), /（未写完成条件）/)
})
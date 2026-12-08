import test from 'node:test'
import assert from 'node:assert/strict'

import { planText } from '../../src/app/tools/orchestration.js'

test('planText names each task with its suggestion, so the model sees the plan instead of "完成。"', () => {
  const text = planText({
    concurrency: 2,
    tasks: [
      {
        taskId: 'task-3',
        title: '需求与验收',
        roleId: 'product',
        ready: true,
        blocked: null,
        suggested: 'member-1',
        candidates: [{ memberId: 'member-1', reason: '角色匹配、写集覆盖 product、在跑 0/2' }],
      },
      {
        taskId: 'task-4',
        title: '实现与自测',
        roleId: 'engineer',
        ready: false,
        blocked: '等待 task-3',
        suggested: null,
        candidates: [],
      },
    ],
  })
  assert.match(text, /task-3/)
  assert.match(text, /建议 member-1/)
  assert.match(text, /task-4/)
  assert.match(text, /未就绪：等待 task-3/)
})

test('an empty plan says so, rather than rendering an empty string', () => {
  const text = planText({ concurrency: 1, tasks: [] })
  assert.match(text, /没有待派的任务/)
})
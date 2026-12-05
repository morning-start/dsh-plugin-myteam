import test from 'node:test'
import assert from 'node:assert/strict'

import { blueprintHashOf, validateBlueprint } from '../../src/domain/blueprint.js'
import { validateWorkflow, workflowHashOf } from '../../src/domain/workflow.js'

const HASH = `sha256:${'a'.repeat(64)}`
const meta = { version: 1, contentHash: HASH, history: [], createdAt: 1, updatedAt: 1 }

function blueprint(overrides = {}) {
  return {
    id: 'settlement-trio',
    name: '结算改造三人组',
    origin: 'user',
    purpose: '一个实现者主改、一个审查者把关。',
    roster: [
      { roleId: 'implementer', count: 2 },
      { roleId: 'reviewer', count: 1 },
    ],
    workflowId: 'settlement-review',
    defaults: { concurrency: 3, boardColumns: ['planned', 'running', 'gate', 'done'], laneBy: 'member', gates: ['command', 'review'] },
    meta: { ...meta },
    ...overrides,
  }
}

function workflow(overrides = {}) {
  return {
    id: 'settlement-review',
    name: '结算单点审查',
    origin: 'user',
    goal: '先写契约，再实现，最后独立审查。',
    completionCondition: '全部模板实例化后的验收都有证据',
    gates: ['command', 'review'],
    taskTemplates: [
      { key: 'T1', title: '定契约', roleId: 'implementer', count: 1, deps: [], gates: ['command'], acceptance: ['契约文档存在'] },
      { key: 'T2', title: '实现', roleId: 'implementer', count: 2, deps: ['T1'], gates: ['command'], acceptance: ['能跑', '有测试'] },
      { key: 'T3', title: '审查', roleId: 'reviewer', count: 1, deps: ['T2'], gates: ['review'], acceptance: ['审查通过'] },
    ],
    meta: { ...meta },
    ...overrides,
  }
}

test('a well-formed blueprint passes, and its hash ignores id and meta', () => {
  assert.equal(validateBlueprint(blueprint()).ok, true)
  const a = blueprintHashOf(blueprint())
  const b = blueprintHashOf(blueprint({ id: 'another-id', meta: { ...meta, version: 9 } }))
  assert.match(a, /^sha256:[0-9a-f]{64}$/)
  assert.equal(a, b)
  const changed = blueprintHashOf(blueprint({ purpose: '换了用途' }))
  assert.notEqual(a, changed)
})

test('a blueprint refuses a bad id, an empty roster, a bad count and an unknown gate', () => {
  assert.equal(validateBlueprint(blueprint({ id: 'Bad Id' })).ok, false)
  assert.equal(validateBlueprint(blueprint({ roster: [] })).ok, false)
  assert.equal(validateBlueprint(blueprint({ roster: [{ roleId: 'implementer', count: 0 }] })).ok, false)
  const unknownGate = validateBlueprint(blueprint({ defaults: { ...blueprint().defaults, gates: ['deploy'] } }))
  assert.equal(unknownGate.ok, false)
  assert.match(unknownGate.error.message, /unknown gate/)
  const duplicateGate = validateBlueprint(blueprint({ defaults: { ...blueprint().defaults, gates: ['review', 'review'] } }))
  assert.equal(duplicateGate.ok, false)
})

test('a blueprint whose meta.contentHash is missing is refused (hash must be computed before writing)', () => {
  const broken = blueprint({ meta: { version: 1, history: [], createdAt: 1, updatedAt: 1 } })
  const result = validateBlueprint(broken)
  assert.equal(result.ok, false)
  assert.match(result.error.message, /contentHash/)
})

test('a well-formed workflow passes, and dangling or cyclic template deps are refused', () => {
  assert.equal(validateWorkflow(workflow()).ok, true)

  const dangling = workflow()
  dangling.taskTemplates[2].deps = ['T9']
  const missing = validateWorkflow(dangling)
  assert.equal(missing.ok, false)
  assert.match(missing.error.message, /does not exist/)

  const cyclic = workflow()
  cyclic.taskTemplates[0].deps = ['T3']
  const cycle = validateWorkflow(cyclic)
  assert.equal(cycle.ok, false)
  assert.equal(cycle.error.code, 'DEPENDENCY_CYCLE')

  const duplicated = workflow()
  duplicated.taskTemplates[1].key = 'T1'
  assert.equal(validateWorkflow(duplicated).ok, false)

  const noAcceptance = workflow()
  noAcceptance.taskTemplates[0].acceptance = []
  const empty = validateWorkflow(noAcceptance)
  assert.equal(empty.ok, false)
  assert.match(empty.error.message, /acceptance/)
})

test('a workflow hash ignores id and meta and changes with the templates', () => {
  const a = workflowHashOf(workflow())
  assert.equal(a, workflowHashOf(workflow({ id: 'other', meta: { ...meta, version: 4 } })))
  assert.notEqual(a, workflowHashOf(workflow({ gates: ['command'] })))
})
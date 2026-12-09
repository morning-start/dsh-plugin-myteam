import test from 'node:test'
import assert from 'node:assert/strict'

import { createOrchestrationCommands } from '../../src/app/orchestration-commands.js'
import { createTaskCommands } from '../../src/app/task-commands.js'
import { createTeamCommands } from '../../src/app/team-commands.js'
import { createRunCommands } from '../../src/app/run-commands.js'
import { foldEvents } from '../../src/domain/projection/index.js'
import { BLUEPRINTS_DIR, WORKFLOWS_DIR } from '../../src/kernel/paths.js'
import { workflowHashOf } from '../../src/domain/workflow.js'
import { blueprintHashOf } from '../../src/domain/blueprint.js'
import { captainActor } from '../fakes/events.js'

const HASH = `sha256:${'a'.repeat(64)}`
const meta = (version = 1) => ({ version, contentHash: HASH, history: [], createdAt: 1, updatedAt: 1 })

const zoneMap = { zones: { product: ['docs/product/**'], app: ['app/**'], tests: ['test/**'] } }

function workflow(overrides = {}) {
  return {
    id: 'basic-delivery',
    name: '最小交付流程',
    origin: 'plugin',
    goal: '从能验收的需求推到独立复核通过。',
    completionCondition: 'T1 有证据，T3 判 pass',
    gates: ['command', 'review'],
    taskTemplates: [
      { key: 'T1', title: '需求与验收', roleId: 'product', count: 1, deps: [], gates: ['command'], acceptance: ['需求写清', '可验证'] },
      { key: 'T2', title: '实现与自测', roleId: 'engineer', count: 2, deps: ['T1'], gates: ['command'], acceptance: ['有测试'] },
      { key: 'T3', title: '独立审查', roleId: 'reviewer', count: 1, deps: ['T2'], gates: ['review'], acceptance: ['逐条核对'] },
    ],
    meta: meta(),
    ...overrides,
  }
}

function blueprint(overrides = {}) {
  return {
    id: 'basic-squad',
    name: '最小可跑队',
    origin: 'plugin',
    purpose: '三人把闭环跑一遍。',
    roster: [
      { roleId: 'product', count: 1 },
      { roleId: 'engineer', count: 1 },
      { roleId: 'reviewer', count: 1 },
    ],
    workflowId: 'basic-delivery',
    defaults: { concurrency: 2, boardColumns: ['planned', 'running', 'gate', 'done', 'cancelled'], laneBy: 'member', gates: ['command', 'review'] },
    meta: meta(),
    ...overrides,
  }
}

function role(id, spec = {}) {
  return {
    id,
    name: id,
    scope: 'global',
    profile: { name: id, purpose: `做 ${id} 的活`, instructions: `你是 ${id}` },
    capability: { toolPolicy: { allow: [], deny: [] }, writeZones: spec.writeZones ?? [] },
    meta: { ...meta(), builtin: true },
  }
}

/** 极简 store：把事件收在数组里，append 直接成功。 */
function memoryStore() {
  const events = []
  return {
    events,
    store: {
      async append(event) {
        events.push(event)
        return { ok: true, value: event }
      },
    },
  }
}

function clockAndIds() {
  let now = 1000
  let seq = 0
  return {
    clock: { now: () => (now += 10) },
    ids: { next: (kind) => `${kind}-${++seq}` },
  }
}

/**
 * @param {{ workflows?: Record<string, any>, blueprints?: Record<string, any>, roles?: Record<string, any>,
 *           projectWorkflows?: Record<string, any>, projectBlueprints?: Record<string, any> }} defs
 *   `workflows` / `blueprints` 是**全局库**；`projectWorkflows` / `projectBlueprints` 是项目定义。
 *   默认项目为空 —— 与老测试一致（那时所有读取都落在全局库）。
 */
function harness(defs = {}) {
  const { events, store } = memoryStore()
  const { clock, ids } = clockAndIds()
  const folded = foldEvents(events)
  assert.equal(folded.ok, true)
  // 真实的 `runtime.definitionsFor(root)` 返回的是 **DefinitionStore**（根 = `<root>/.myteam`），
  // 按 `workflows/<id>.json` 这种相对路径读；这里照那个形状来，否则测试会替真实代码兜底。
  const projectStore = definitionStoreOf({
    [WORKFLOWS_DIR]: defs.projectWorkflows ?? {},
    [BLUEPRINTS_DIR]: defs.projectBlueprints ?? {},
  })
  const rt = {
    projection: folded.value,
    async refresh() {
      const again = foldEvents(events)
      this.projection = again.value
      return { ok: true }
    },
    definitionsFor: () => projectStore,
    zoneMap: async () => ({ ok: true, value: zoneMap }),
    // 项目角色库默认空：内置角色在**全局**库，蓝图聘任必须能回退过去（真机 bug）
    rolesFor: () => projectRepo(defs.projectRoles ?? {}),
  }
  const teams = createTeamCommands({ store, roles: rt.rolesFor(), ids, clock })
  const tasks = createTaskCommands({ store, ids, clock })
  const runs = createRunCommands({ store, ids, clock })
  const orchestration = createOrchestrationCommands({
    runtime: rt,
    teams,
    tasks,
    runs,
    ids,
    globalWorkflows: projectRepo(defs.workflows),
    globalBlueprints: projectRepo(defs.blueprints),
    globalRoles: () => projectRepo(defs.roles ?? {}),
  })
  return { events, store, clock, ids, rt, teams, tasks, runs, orchestration }
}

/** 一个只有 read 的仓库；`source: 'global'` 用来验证回退。 */
function projectRepo(table = {}) {
  return {
    async read(id) {
      if (!table || !(id in table)) return { ok: false, error: { code: 'NOT_FOUND', message: `no ${id}`, retryable: false } }
      return { ok: true, value: table[id] }
    },
  }
}

/**
 * `DefinitionStore` 的形状：`read('workflows/<id>.json')` 返回解析后的值；
 * 文件不存在时**抛 ENOENT**（真实实现是 `fs.readFile` 抛错，`definition-repository` 据此报 NOT_FOUND）。
 * @param {Record<string, Record<string, any>>} byDir
 */
function definitionStoreOf(byDir) {
  const enoent = () => Object.assign(new Error('ENOENT: no such file or directory'), { code: 'ENOENT' })
  return {
    async read(relPath) {
      const [dir, file] = String(relPath).split('/')
      if (!file || !file.endsWith('.json')) throw enoent()
      const id = file.slice(0, -'.json'.length)
      const table = byDir[dir]
      if (!table || !(id in table)) throw enoent()
      return structuredClone(table[id])
    },
    async list(dir) {
      return Object.keys(byDir[dir] ?? {}).map((id) => `${id}.json`)
    },
    async write() {},
    async remove() {
      return false
    },
  }
}

const captain = captainActor('core')
const teamEvent = (id = 'core') => ({
  key: `team__${id}__1`,
  type: 'team.created',
  actor: captain,
  at: 900,
  entity: { kind: 'team', id },
  revision: 1,
  payload: { name: '核心队', goal: '把东西做出来', captainSession: { host: 'dsh', id: 's-cap' } },
  schemaVersion: 1,
})

test('ACCEPTANCE: applyWorkflow turns a workflow into tasks plus a planned run whose task map is filled', async () => {
  const h = harness({ workflows: { 'basic-delivery': workflow() } })
  h.events.push(teamEvent())
  await h.rt.refresh()

  const applied = await h.orchestration.applyWorkflow(h.rt.projection, captain, { workflowId: 'basic-delivery' }, 'E:/ws')
  assert.equal(applied.ok, true, JSON.stringify(applied))
  const value = applied.value

  // 4 个任务：T1、T2#1、T2#2、T3
  assert.deepEqual(
    value.tasks.map((task) => task.instanceKey),
    ['T1', 'T2#1', 'T2#2', 'T3'],
  )
  // 依赖按实例展开：T3 等两个 T2
  const t3 = value.tasks.find((task) => task.instanceKey === 'T3')
  const t2 = value.tasks.filter((task) => task.templateKey === 'T2').map((task) => task.taskId)
  // T3 的依赖就是 T2 的那两个实例（顺序按展开顺序：T2#1、T2#2）
  assert.deepEqual([...t3.deps], ['task-3', 'task-4'])
  assert.deepEqual(value.failed, [])
  assert.match(value.warnings.join(' '), /command/)

  await h.rt.refresh()
  const run = h.rt.projection.entities.get(`run__${value.runId}`)?.data
  assert.equal(run.status, 'planned')
  assert.equal(run.workflowId, 'basic-delivery')
  assert.equal(run.workflowHash, workflowHashOf(workflow()))
  assert.deepEqual(
    run.taskMap.map((entry) => [entry.templateKey, entry.taskIds.length]),
    [
      ['T1', 1],
      ['T2', 2],
      ['T3', 1],
    ],
  )
  // 任务记得自己从哪来、属于哪个 Run
  for (const task of value.tasks) {
    const data = h.rt.projection.entities.get(`task__${task.taskId}`).data
    assert.equal(data.runId, value.runId)
    assert.equal(data.templateRoleId, task.roleId)
  }
})

test('slots key not in the workflow is INVALID_PAYLOAD, and nothing is written', async () => {
  const h = harness({ workflows: { 'basic-delivery': workflow() } })
  h.events.push(teamEvent())
  await h.rt.refresh()
  const before = h.events.length
  const applied = await h.orchestration.applyWorkflow(
    h.rt.projection,
    captain,
    { workflowId: 'basic-delivery', slots: { T9: {} } },
    'E:/ws',
  )
  assert.equal(applied.ok, false)
  assert.equal(applied.error.code, 'INVALID_PAYLOAD')
  assert.equal(h.events.length, before, 'a refused instantiation writes nothing')
})

test('an existing run must pin the same workflow snapshot: drift is WORKFLOW_DRIFT', async () => {
  const h = harness({ workflows: { 'basic-delivery': workflow() } })
  h.events.push(teamEvent())
  await h.rt.refresh()
  const first = await h.orchestration.applyWorkflow(h.rt.projection, captain, { workflowId: 'basic-delivery' }, 'E:/ws')
  assert.equal(first.ok, true, JSON.stringify(first))
  await h.rt.refresh()

  // 定义变了（v2），旧 Run 的快照对不上。把 v2 放进**项目**定义里（项目优先于全局）
  const edited = workflow({ meta: meta(2) })
  const h2defs = { 'basic-delivery': edited }
  h.rt.definitionsFor = () => definitionStoreOf({ [WORKFLOWS_DIR]: h2defs, [BLUEPRINTS_DIR]: {} })
  h.orchestration = createOrchestrationCommands({
    runtime: h.rt,
    teams: h.teams,
    tasks: h.tasks,
    runs: h.runs,
    ids: h.ids,
    globalWorkflows: projectRepo(h2defs),
    globalBlueprints: projectRepo({}),
  })
  const drifted = await h.orchestration.applyWorkflow(
    h.rt.projection,
    captain,
    { workflowId: 'basic-delivery', runId: first.value.runId },
    'E:/ws',
  )
  assert.equal(drifted.ok, false)
  assert.equal(drifted.error.code, 'WORKFLOW_DRIFT')
})

test('ACCEPTANCE: a workflow defined in the project wins over the global one with the same id', async () => {
  // 真机踩过：把 DefinitionStore 当成 {workflow, blueprint} 仓库用，项目定义从来没被读过，
  // 永远回退全局库。这条钉住"项目优先"真的生效。
  const h = harness({
    workflows: { 'basic-delivery': workflow({ goal: '全局版', meta: meta(1) }) },
    projectWorkflows: { 'basic-delivery': workflow({ goal: '项目版', meta: meta(3) }) },
  })
  h.events.push(teamEvent())
  await h.rt.refresh()
  const applied = await h.orchestration.applyWorkflow(h.rt.projection, captain, { workflowId: 'basic-delivery' }, 'E:/ws')
  assert.equal(applied.ok, true, JSON.stringify(applied))
  assert.equal(applied.value.from, 'project')
  assert.equal(applied.value.workflowRevision, 3, 'it used the project copy, not the global one')
})

test('a workflow that is neither in the project nor the global library is NOT_FOUND, not an empty run', async () => {
  const h = harness({})
  h.events.push(teamEvent())
  await h.rt.refresh()
  const applied = await h.orchestration.applyWorkflow(h.rt.projection, captain, { workflowId: 'nope' }, 'E:/ws')
  assert.equal(applied.ok, false)
  assert.equal(applied.error.code, 'NOT_FOUND')
  assert.match(applied.error.message, /neither in this project's workflows\//)
})

test('a missing zone is refused before anything is written (ZONE_UNRESOLVED on the first task)', async () => {
  const h = harness({ workflows: { 'basic-delivery': workflow() } })
  h.events.push(teamEvent())
  await h.rt.refresh()
  const before = h.events.length
  const applied = await h.orchestration.applyWorkflow(
    h.rt.projection,
    captain,
    { workflowId: 'basic-delivery', slots: { T1: { zone: 'no-such-zone' } } },
    'E:/ws',
  )
  // 第一条任务被拒 → 下游依赖它 → 全部建不成 → 不建空 Run
  assert.equal(applied.ok, false)
  assert.equal(applied.error.code, 'ZONE_UNRESOLVED')
  assert.equal(h.events.length, before)
})

test('ACCEPTANCE: createTeamFromBlueprint appoints the roster, one member.appointed each, and fails honestly on a conflict', async () => {
  const roles = { product: role('product', { writeZones: ['product'] }), engineer: role('engineer', { writeZones: ['app'] }) }
  const h = harness({
    workflows: { 'basic-delivery': workflow() },
    blueprints: { 'basic-squad': blueprint({ roster: [{ roleId: 'product', count: 1 }, { roleId: 'engineer', count: 1 }, { roleId: 'reviewer', count: 1 }] }) },
    roles,
  })
  const planned = await h.orchestration.createTeamFromBlueprint(h.rt.projection, captain, {
    name: '最小队',
    goal: '跑一遍',
    captainSession: { host: 'dsh', id: 's-cap' },
    blueprintId: 'basic-squad',
    zoneMap,
  }, 'E:/ws')
  assert.equal(planned.ok, true, JSON.stringify(planned))
  const value = planned.value
  assert.equal(value.members.length, 2)
  assert.equal(value.failed.length, 1)
  assert.equal(value.failed[0].roleId, 'reviewer')
  assert.equal(value.failed[0].code, 'NOT_FOUND')
  await h.rt.refresh()
  const team = h.rt.projection.entities.get(`team__${value.teamId}`).data
  assert.equal(team.blueprintId, 'basic-squad')
  assert.equal(team.workflowId, 'basic-delivery')
  assert.ok(team.blueprintHash)
  const member = h.rt.projection.entities.get(`member__${value.members[0].memberId}`).data
  assert.equal(member.blueprintId, 'basic-squad')
})

test('ACCEPTANCE: a blueprint roster resolves roles from the global library when the project has none', async () => {
  // 真机踩过：只读项目角色库时，内置角色的 roster 一个都聘不上，建出一个 0 人的队。
  const roles = {
    product: role('product', { writeZones: ['product'] }),
    engineer: role('engineer', { writeZones: ['app'] }),
    reviewer: role('reviewer', { writeZones: ['tests'] }),
  }
  const h = harness({
    workflows: { 'basic-delivery': workflow() },
    blueprints: { 'basic-squad': blueprint() },
    roles,
    projectRoles: {},
  })
  const planned = await h.orchestration.createTeamFromBlueprint(h.rt.projection, captain, {
    name: '最小队',
    goal: '跑一遍',
    captainSession: { host: 'dsh', id: 's-cap' },
    blueprintId: 'basic-squad',
    zoneMap,
  }, 'E:/ws')
  assert.equal(planned.ok, true, JSON.stringify(planned))
  assert.equal(planned.value.members.length, 3, `appointed: ${JSON.stringify(planned.value.failed)}`)
  assert.deepEqual(planned.value.failed, [])
})

test('a blueprint pointing at a workflow that cannot be read fails before the team is created', async () => {
  const h = harness({ blueprints: { 'basic-squad': blueprint() }, workflows: {}, roles: {} })
  const planned = await h.orchestration.createTeamFromBlueprint(h.rt.projection, captain, {
    name: '最小队',
    goal: '跑一遍',
    captainSession: { host: 'dsh', id: 's-cap' },
    blueprintId: 'basic-squad',
    zoneMap,
  }, 'E:/ws')
  assert.equal(planned.ok, false)
  assert.equal(planned.error.code, 'NOT_FOUND')
  assert.match(planned.error.message, /points at workflow/)
  assert.equal(h.events.length, 0)
})

test('a member cannot instantiate or build from a blueprint (FORBIDDEN)', async () => {
  const h = harness({ workflows: { 'basic-delivery': workflow() } })
  const member = { kind: 'member', teamId: 'core', memberId: 'm1', session: { host: 'dsh', id: 's-m1' } }
  const applied = await h.orchestration.applyWorkflow(h.rt.projection, member, { workflowId: 'basic-delivery' }, 'E:/ws')
  assert.equal(applied.ok, false)
  assert.equal(applied.error.code, 'FORBIDDEN')
})
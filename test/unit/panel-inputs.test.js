import test from 'node:test'
import assert from 'node:assert/strict'

import { createPanelInputs } from '../../src/app/panel-inputs.js'

/** 内存 DefinitionStore：read 不存在时抛 ENOENT（与真适配器一致） */
function memoryStore(initial = {}) {
  const files = new Map(Object.entries(initial))
  return {
    files,
    async read(name) {
      if (!files.has(name)) {
        const error = new Error(`ENOENT: ${name}`)
        error.code = 'ENOENT'
        throw error
      }
      return files.get(name)
    },
    async write(name, value) {
      files.set(name, value)
    },
  }
}

/** 一个只有两条定义的角色库 */
function roleRepository(ids, { archived = [] } = {}) {
  return {
    async list() {
      return { ok: true, value: ids }
    },
    async read(id) {
      return { ok: true, value: { id, profile: { name: id }, ...(archived.includes(id) ? { meta: { archivedAt: 1 } } : {}) } }
    },
  }
}

function collect(overrides = {}) {
  const store = memoryStore()
  const deps = {
    runtime: {
      rolesFor: (root) => (root === '/repo' ? roleRepository(['r1']) : roleRepository(['g1', 'g2'], { archived: ['g2'] })),
      definitionsFor: () => store,
      recentEvents: async () => ({ ok: true, value: [{ type: 'team.created' }] }),
    },
    rootOf: async () => '/repo',
    presetOf: async () => 'myteam',
    globalRoot: '/global',
    globalBlueprints: roleRepository(['b1']),
    globalWorkflows: roleRepository(['w1']),
    defaultZones: { app: ['src/**'] },
    listSessions: () => [
      { header: { id: 's2', agentPreset: 'myteam' } },
      { header: { id: 's3', agentPreset: 'standard' } },
      { id: 's4' },
    ],
    ...overrides,
  }
  return { store, collect: createPanelInputs(deps) }
}

test('a MyTeam session with no project.json gets one, and the inputs carry it', async () => {
  const { store, collect: run } = collect()
  const inputs = await run({ agent: { id: 's1' } })

  assert.equal(inputs.project.initialized, true)
  assert.equal(inputs.project.autoInitialized, true)
  assert.equal(inputs.project.projectId, 'repo')
  assert.deepEqual([...store.files.keys()], ['project.json'], '只写了 project.json')

  assert.deepEqual([...inputs.roles.keys()], ['r1'])
  assert.deepEqual([...inputs.globalRoles.keys()], ['g1'], '归档的全局角色不出现在目录里')
  assert.deepEqual([...inputs.memberRoles.keys()].sort(), ['g1', 'r1'])
  assert.equal(inputs.globalError, null)
  assert.equal(inputs.audit.length, 1)
  assert.deepEqual(inputs.liveSessions.map((item) => item.id), ['s2', 's3', 's4'])
  assert.equal(inputs.sessionId, 's1')
  assert.equal(inputs.preset, 'myteam')
  assert.equal(inputs.isMyTeamSession, true)
})

test('a non-MyTeam session never initializes the project', async () => {
  const { store, collect: run } = collect({ presetOf: async () => 'standard' })
  const inputs = await run({ agent: { id: 's1' } })

  assert.equal(inputs.project.initialized, false)
  assert.equal(inputs.project.reason, '工作区里还没有 project.json')
  assert.equal(inputs.isMyTeamSession, false)
  assert.equal(store.files.size, 0, '别人的会话一个字节都不写')
})

test('a mounted plugin makes a standard-header session readable, but still not auto-initialized', async () => {
  // 真机形状：命令可用（说明插件挂着）、header 是 standard、项目里没有 project.json。
  const { store, collect: run } = collect({ presetOf: async () => 'standard', assumePluginMounted: true })
  const inputs = await run({ agent: { id: 's1' } })

  assert.equal(inputs.isMyTeamSession, true, '面板放行')
  assert.equal(inputs.project.initialized, false, '但不会替它创建项目')
  assert.equal(store.files.size, 0, '别人的项目一个字节都不写')
})

test('a broken global store is reported, never filled with examples', async () => {
  const { collect: run } = collect({
    globalBlueprints: {
      async list() {
        return { ok: false, error: { message: 'blueprint store is gone' } }
      },
      async read() {
        throw new Error('unreachable')
      },
    },
  })
  const inputs = await run({ agent: { id: 's1' } })

  assert.equal(inputs.globalBlueprints.size, 0)
  assert.equal(inputs.globalBlueprintError, 'blueprint store is gone')
})
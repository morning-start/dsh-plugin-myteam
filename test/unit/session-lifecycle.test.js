import test from 'node:test'
import assert from 'node:assert/strict'

import { createSessionLifecycle } from '../../src/app/session-lifecycle.js'

const make = ({ preset = 'myteam', root = '/repo', presetThrows = false } = {}) =>
  createSessionLifecycle({
    presetOf: async () => {
      if (presetThrows) throw new Error('sessions service unavailable')
      return preset
    },
    rootOf: async () => root,
  })

test('a myteam session with a workspace may auto-init the project', async () => {
  const described = await make()('s1')
  assert.deepEqual(described, {
    sessionId: 's1',
    preset: 'myteam',
    root: '/repo',
    mounted: false,
    identity: 'myteam',
    isMyTeam: true,
    autoInit: true,
  })
})

test('a standard session without the plugin is not myteam, and never auto-inits', async () => {
  const described = await make({ preset: 'standard' })('s1')
  assert.equal(described.identity, 'standard')
  assert.equal(described.isMyTeam, false)
  assert.equal(described.autoInit, false)
})

test('a standard header with the plugin mounted counts as myteam, but still does not auto-init', async () => {
  // 真机就是这个形状：徽章 MyTeam、命令可用，header 却是 standard。
  const described = await make({ preset: 'standard' })('s1', { mounted: true })
  assert.equal(described.identity, 'myteam')
  assert.equal(described.isMyTeam, true, '面板据此放行')
  assert.equal(described.autoInit, false, '别人的项目一个字节都不写')
})

test('a session without a workspace is myteam by preset but cannot auto-init', async () => {
  const described = await make({ root: null })('s1')
  assert.equal(described.identity, 'myteam')
  assert.equal(described.root, null)
  assert.equal(described.autoInit, false, '没有落点就不初始化')
})

test('a session that cannot be resolved is unknown, not a guess', async () => {
  const missing = await make()('')
  assert.equal(missing.identity, 'unknown')
  assert.equal(missing.sessionId, null)

  const broken = await make({ presetThrows: true })('s1')
  assert.equal(broken.preset, null)
  assert.equal(broken.identity, 'unknown')
  assert.equal(broken.autoInit, false)
})
import test from 'node:test'
import assert from 'node:assert/strict'

import { createMemberSetup } from '../../src/app/member-setup.js'
import { CAPTAIN_TOOL_NAMES, createCaptainTools, createMemberTools } from '../../src/app/tools.js'

const stubs = {
  runtime: { refresh: async () => ({ ok: true }), projection: {}, zoneMap: async () => ({ ok: true, value: { zones: {} } }) },
  teams: {},
  tasks: {},
  seqOf: async () => 0,
}

const captainNames = createCaptainTools(stubs).map((tool) => tool.name)

/** 假 agent 上下文：记下 restrict 收到了什么 */
function fakeAgentCtx() {
  const calls = []
  return {
    calls,
    ctx: {
      tools: {
        restrict(filter) {
          calls.push(filter)
          return () => {}
        },
      },
    },
  }
}

test('ACCEPTANCE: a member agent gets the captain tools removed by name (U-7)', () => {
  const { calls, ctx } = fakeAgentCtx()
  const setup = createMemberSetup({ captainToolNames: captainNames })

  setup(ctx)

  assert.equal(calls.length, 1, 'one restriction per member agent')
  // 用 deny 而不是 allow：allow 要枚举宿主全部基础工具，漏一个成员就少一样能力且不报错
  assert.equal(calls[0].allow, undefined)
  assert.deepEqual([...calls[0].deny].sort(), [...captainNames].sort())
})

test('the deny list is exactly the captain tools - adding one without listing it fails here', () => {
  // 这条是防漂移的：有人加了一个队长工具却忘了放进 CAPTAIN_TOOL_NAMES，
  // 成员的子会话就又能"看见"建队
  assert.deepEqual([...captainNames].sort(), [...CAPTAIN_TOOL_NAMES].sort())
  assert.equal(captainNames.length, 34)
})

test('the member tools are never in the deny list: a member must still be able to report', () => {
  const memberNames = createMemberTools({ runtime: stubs.runtime, member: {} }).map((tool) => tool.name)
  for (const name of memberNames) {
    assert.ok(!captainNames.includes(name), `${name} must survive the restriction`)
  }
  assert.deepEqual(memberNames, ['myteam_report', 'myteam_evidence', 'myteam_knowledge_propose', 'myteam_memory_note', 'myteam_clone_self', 'myteam_collect_reports', 'myteam_tell', 'myteam_inbox'])
})

test('a missing tools service is a warning, not a crash: spawn must not die for this', () => {
  const warnings = []
  const setup = createMemberSetup({ captainToolNames: captainNames, onWarn: (warning) => warnings.push(warning) })

  setup({}) // 没有 tools

  assert.equal(warnings.length, 1)
  assert.equal(warnings[0].code, 'MEMBER_SETUP_NO_TOOLS')
})

test('a failing restrict is reported, never swallowed: the drift has to be visible', () => {
  const warnings = []
  const setup = createMemberSetup({ captainToolNames: captainNames, onWarn: (warning) => warnings.push(warning) })

  setup({
    tools: {
      restrict() {
        throw new Error('unknown tool name: myteam_drain')
      },
    },
  })

  assert.equal(warnings.length, 1)
  assert.equal(warnings[0].code, 'MEMBER_SETUP_RESTRICT_FAILED')
  assert.match(warnings[0].message, /myteam_drain/)
})

test('the setup itself never throws, so one bad member cannot take the whole spawn down', () => {
  const setup = createMemberSetup({ captainToolNames: captainNames })
  assert.doesNotThrow(() => setup(undefined))
  assert.doesNotThrow(() => setup({ tools: { restrict: () => { throw new Error('x') } } }))
})

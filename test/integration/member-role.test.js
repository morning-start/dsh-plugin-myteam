import test from 'node:test'
import assert from 'node:assert/strict'

import { applyMemberRole, rolePromptOf } from '../../src/app/member-role.js'

const captainToolNames = ['myteam_create_team', 'myteam_appoint']
const memberToolNames = ['myteam_report', 'myteam_evidence', 'myteam_knowledge_propose']

const role = {
  id: 'code-front',
  profile: { name: '前端专家', purpose: '把界面做到能交付', instructions: '你负责 Web 前端。' },
  toolPolicy: { allow: [], deny: [] },
}

/** 假 agent ctx：记下 restrict / systemPrompt.context 收到了什么；可以指定第几次 restrict 抛错 */
function fakeCtx(options = {}) {
  const restrictions = []
  const contexts = []
  const warnings = []
  let calls = 0
  return {
    restrictions,
    contexts,
    warnings,
    ctx: {
      tools: {
        restrict(filter) {
          calls += 1
          if (typeof options.failOnCall === 'number' && calls === options.failOnCall) {
            throw new Error(options.failWith ?? 'invalid tool name')
          }
          restrictions.push(filter)
          return () => {}
        },
      },
      systemPrompt: {
        context(entry) {
          if (options.failPrompt) throw new Error('prompt refused')
          contexts.push(entry)
          return () => {}
        },
      },
    },
    onWarn: (warning) => warnings.push(warning),
  }
}

test('the role text carries the name, purpose and instructions', () => {
  assert.equal(
    rolePromptOf(role),
    '你在 MyTeam 里担任「前端专家」：把界面做到能交付\n你负责 Web 前端。',
  )
})

test('an empty role yields no prompt, so nothing empty is injected', () => {
  assert.equal(rolePromptOf({ id: 'x', profile: { name: '', purpose: '', instructions: '' } }), null)
  assert.equal(rolePromptOf(undefined), null)
})

test('an allow list becomes restrict({ allow }) with the three member tools added', () => {
  const fake = fakeCtx()
  const result = applyMemberRole({
    agentCtx: fake.ctx,
    role: { ...role, toolPolicy: { allow: ['read', 'write'], deny: [] } },
    captainToolNames,
    memberToolNames,
    onWarn: fake.onWarn,
  })

  assert.equal(result.tools, 'allow')
  assert.equal(fake.restrictions.length, 1)
  assert.deepEqual(fake.restrictions[0], { allow: ['read', 'write', ...memberToolNames] })
  assert.equal(fake.warnings.length, 0)
})

test('duplicate names in allow are removed, so the host is not asked twice for one tool', () => {
  const fake = fakeCtx()
  applyMemberRole({
    agentCtx: fake.ctx,
    role: { ...role, toolPolicy: { allow: ['read', 'read', 'myteam_report'], deny: [] } },
    captainToolNames,
    memberToolNames,
    onWarn: fake.onWarn,
  })

  assert.deepEqual(fake.restrictions[0].allow, ['read', 'myteam_report', 'myteam_evidence', 'myteam_knowledge_propose'])
})

test('an unknown tool in allow is a loud fallback to removing the captain tools, never a silent widening', () => {
  const fake = fakeCtx({ failOnCall: 1, failWith: 'unknown tool "no_such_tool"' })
  const result = applyMemberRole({
    agentCtx: fake.ctx,
    role: { ...role, toolPolicy: { allow: ['read', 'no_such_tool'], deny: [] } },
    captainToolNames,
    memberToolNames,
    onWarn: fake.onWarn,
  })

  assert.equal(result.tools, 'deny', 'the fallback still removed the captain tools')
  assert.equal(fake.restrictions.length, 1)
  assert.deepEqual(fake.restrictions[0], { deny: captainToolNames })
  assert.equal(fake.warnings.length, 1)
  assert.equal(fake.warnings[0].code, 'MEMBER_RESTRICT_ALLOW_FAILED')
  assert.match(fake.warnings[0].message, /unknown tool/)
})

test('a role without an allow list only denies the captain tools plus the role deny list', () => {
  const fake = fakeCtx()
  const result = applyMemberRole({
    agentCtx: fake.ctx,
    role: { ...role, toolPolicy: { allow: [], deny: ['web_fetch'] } },
    captainToolNames,
    memberToolNames,
    onWarn: fake.onWarn,
  })

  assert.equal(result.tools, 'deny')
  assert.deepEqual(fake.restrictions[0], { deny: [...captainToolNames, 'web_fetch'] })
})

test('the prompt is injected through systemPrompt.context', () => {
  const fake = fakeCtx()
  const result = applyMemberRole({ agentCtx: fake.ctx, role, captainToolNames, memberToolNames, onWarn: fake.onWarn })

  assert.equal(result.prompt, 'applied')
  assert.equal(fake.contexts.length, 1)
  assert.equal(fake.contexts[0].name, 'myteam:role')
  assert.match(fake.contexts[0].text, /前端专家/)
})

test('a missing systemPrompt is warned about, and the tools are still narrowed', () => {
  const fake = fakeCtx()
  fake.ctx.systemPrompt = undefined
  const result = applyMemberRole({ agentCtx: fake.ctx, role, captainToolNames, memberToolNames, onWarn: fake.onWarn })

  assert.equal(result.prompt, 'unavailable')
  assert.equal(fake.warnings[0].code, 'MEMBER_ROLE_NO_PROMPT')
  assert.equal(result.tools, 'deny', 'losing the persona must not also leave the captain tools in place')
})

test('a tools service that cannot restrict is loud, not silent', () => {
  const fake = fakeCtx()
  fake.ctx.tools = undefined
  const result = applyMemberRole({ agentCtx: fake.ctx, role, captainToolNames, memberToolNames, onWarn: fake.onWarn })

  assert.equal(result.tools, 'unavailable')
  assert.equal(fake.warnings[0].code, 'MEMBER_RESTRICT_NO_TOOLS')
  assert.match(fake.warnings[0].message, /captain tools were not removed/)
})
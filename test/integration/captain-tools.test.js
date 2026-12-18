import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, renameSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { createKnowledgeCommands } from '../../src/app/knowledge-commands.js'
import { createMemberCommands } from '../../src/app/member-commands.js'
import { createMessageCommands } from '../../src/app/message-commands.js'
import { createRunCommands } from '../../src/app/run-commands.js'
import { createCaptainTools, createMemberTools } from '../../src/app/tools.js'
import { createTaskCommands } from '../../src/app/task-commands.js'
import { createTeamCommands } from '../../src/app/team-commands.js'
import { createRuntime } from '../../src/adapters/runtime.js'
import { createChangeLog } from '../../src/adapters/change-log.js'
import { FakeHostWorkspaceChanges } from '../fakes/host.js'
import { MemoryStorageDomain } from '../fakes/kv.js'
import { FrozenClock, SeqIds } from '../fakes/ports.js'

const CAPTAIN_SESSION = 's-cap'
const MEMBER_SESSION = 's-m1'
const ZONES = { frontend: ['src/web/**'], docs: ['docs/**'] }

/**
 * 一套真的装置：真 runtime（含定义存储）+ 真用例 + 真工具。
 * 事件落进内存 KV，`project.json` / `roles/` 落在一个临时目录。
 */
async function setup() {
  const root = mkdtempSync(join(tmpdir(), 'myteam-b8-'))
  const clock = new FrozenClock(10_000)
  const ids = new SeqIds()
  const changeLog = new FakeHostWorkspaceChanges()
  const storageDomain = new MemoryStorageDomain()

  const runtime = await createRuntime({ storageDomain, root })
  assert.equal(runtime.ok, true)
  const rt = runtime.value

  // project.json：zone 映射是"谁能改哪片文件"的翻译表。
  // `zones.revision` 是 manifest 的必填字段（validateProject 会查），漏了就是 MANIFEST_INVALID
  await rt.definitionsFor(root).write('project.json', {
    projectId: 'demo',
    schemaVersion: 1,
    name: '演示项目',
    zones: { zones: ZONES, revision: 1 },
  })

  // 一个角色：只能改 frontend
  const created = await rt.rolesFor(root).create({
    id: 'code-front',
    scope: 'project',
    profile: { name: '前端专家', purpose: '把界面做到可用', instructions: '你负责 Web 前端。' },
    capability: { toolPolicy: { allow: [], deny: [] }, writeZones: ['frontend'] },
    at: 1_000,
  })
  assert.equal(created.ok, true, JSON.stringify(created))

  const teams = createTeamCommands({ store: rt.store, roles: rt.roles, ids, clock })
  const tasks = createTaskCommands({ store: rt.store, ids, clock, changeLog: createChangeLog({ service: changeLog }) })
  const member = createMemberCommands({ store: rt.store, ids, clock })
  const runs = createRunCommands({ store: rt.store, ids, clock })
  const knowledge = createKnowledgeCommands({ store: rt.store, ids, clock })
  const messages = createMessageCommands({ store: rt.store, ids, clock })

  const idleMode = { value: false }
  // 会话被卸载时读 seq 会抛错；空闲成员就是这种状态（回归：派活前要先把会话叫醒）
  const seqOf = async () => {
    if (idleMode.value && delivered.length === 0) throw new Error('session "m1" cannot be read')
    return 0
  }
  // 假的 Agents：只要我们给 sessionId，就给回一个 SessionRef（真实现是 agents.create）
  const delivered = []
  const agents = {
    // 真宿主里 spawn provider 不能冷续（台账 §3.62）；这里用开关模拟"会话活没活"
    live: true,
    // 模拟"isLive 说还活着、sendMessage 却说 unavailable"（沙盒重启后的真实症状）
    failDeliverOnce: false,
    async isLive() {
      return { ok: true, value: { id: 'any', live: this.live } }
    },
    async deliver(spec) {
      delivered.push(spec)
      if (agents.failDeliverOnce) {
        agents.failDeliverOnce = false
        return { ok: false, error: { message: `subagent "${spec.to}" is unavailable` } }
      }
      return { ok: true, value: { delivered: true, messageId: 'msg-1' } }
    },
    async spawn(spec) {
      return { ok: true, value: { session: { host: 'dsh', id: spec.sessionId }, presetApplied: false, inheritedContext: false } }
    },
    async release() {
      return { ok: true, value: undefined }
    },
  }
  const memoryCalls = []
  const memory = {
    banks: [],
    entries: [],
    async listBanks() {
      return { ok: true, value: this.banks }
    },
    async listEntries(bankId) {
      return { ok: true, value: this.entries.filter((entry) => entry.bankId === bankId) }
    },
    async openBank(spec) {
      memoryCalls.push(['openBank', spec])
      return { ok: true, value: { id: spec.id } }
    },
    async writeEntry(spec) {
      memoryCalls.push(['writeEntry', spec])
      return { ok: true, value: { id: spec.id } }
    },
    async archiveBank(spec) {
      memoryCalls.push(['archiveBank', spec])
      return { ok: true, value: { id: spec.bankId } }
    },
  }
  // 效果回执替身：语义与 adapters/effect-receipts.js 一致（同 key 同 hash = duplicate，不同 hash = 冲突）
  const effectTable = new Map()
  const effects = {
    async request({ requestKey, payloadHash }) {
      const existing = effectTable.get(requestKey)
      if (existing) {
        if (existing.payloadHash === payloadHash) return { ok: true, value: { kind: 'duplicate', receipt: existing } }
        return { ok: false, error: { code: 'EFFECT_CONFLICT', message: 'requestKey was already used with a different payload' } }
      }
      const receipt = { requestKey, payloadHash, status: 'requested', result: null }
      effectTable.set(requestKey, receipt)
      return { ok: true, value: { kind: 'new', receipt } }
    },
    async transition({ requestKey, to, result }) {
      const existing = effectTable.get(requestKey)
      if (!existing) return { ok: false, error: { code: 'NOT_FOUND', message: 'no receipt' } }
      const allowed = { requested: ['accepted', 'failed'], accepted: ['completed', 'failed'], completed: [], failed: [] }
      if (!(allowed[existing.status] ?? []).includes(to)) {
        return { ok: false, error: { code: 'INVALID_PAYLOAD', message: `illegal edge ${existing.status} -> ${to}` } }
      }
      existing.status = to
      existing.result = result ?? null
      return { ok: true, value: existing }
    },
  }
  const captainTools = Object.fromEntries(
    createCaptainTools({ runtime: rt, teams, tasks, runs, knowledge, messages, seqOf, rootOf: async () => root, agents, ids, memory, effects }).map((tool) => [tool.name, tool]),
  )
  const memberTools = Object.fromEntries(createMemberTools({ runtime: rt, member, knowledge, messages, memory, ids, agents }).map((tool) => [tool.name, tool]))

  const cleanup = () => rmSync(root, { recursive: true, force: true })
  return { rt, root, teams, tasks, runs, knowledge, messages, member, captainTools, memberTools, changeLog, delivered, agents, cleanup, idleMode, memory, memoryCalls }
}

const captainExec = { callId: 'c1', name: 'x', agent: { id: CAPTAIN_SESSION } }
/** @param {string} sessionId */ const memberExecFor = (sessionId) => ({ callId: 'c2', name: 'y', agent: { id: sessionId } })

test('ACCEPTANCE: the captain drives a task from creation to done through the tools alone', async () => {
  const s = await setup()
  try {
    // 1. 建队（队长身份由会话决定，不需要参数）
    const team = await s.captainTools.myteam_create_team.execute({ name: '核心队', goal: '把东西做出来' }, captainExec)
    assert.equal(team.ok, true, JSON.stringify(team))
    const teamId = team.teamId
    assert.match(teamId, /^team-/)

    // 2. 聘任一名成员
    const appoint = await s.captainTools.myteam_appoint.execute({ teamId, roleId: 'code-front', memberId: 'm1' }, captainExec)
    assert.equal(appoint.ok, true, JSON.stringify(appoint))
    const memberSessionId = appoint.sessionId

    // 3. 建任务（带 zone 与验收标准）
    const task = await s.captainTools.myteam_task_create.execute(
      { taskId: 't1', title: '改首页', acceptance: ['能跑'], zone: 'frontend' },
      captainExec,
    )
    assert.equal(task.ok, true, JSON.stringify(task))

    // 4. 指派
    const assign = await s.captainTools.myteam_task_assign.execute({ taskId: 't1', memberId: 'm1' }, captainExec)
    assert.equal(assign.ok, true, JSON.stringify(assign))
    const attemptId = assign.attemptId

    // 5. 成员上报 progress → 队长 drain 消费
    const progress = await s.memberTools.myteam_report.execute({ taskId: 't1', attemptId, kind: 'progress', note: '改到一半' }, memberExecFor(memberSessionId))
    assert.equal(progress.ok, true, JSON.stringify(progress))

    const drained = await s.captainTools.myteam_drain.execute({}, captainExec)
    assert.equal(drained.ok, true, JSON.stringify(drained))
    assert.equal(drained.drained[0].action, 'applied')

    // 6. 成员提交 → drain 变成 task.submitted
    const submit = await s.memberTools.myteam_report.execute({ taskId: 't1', attemptId, kind: 'submit', note: '做完了' }, memberExecFor(memberSessionId))
    assert.equal(submit.ok, true, JSON.stringify(submit))

    const drainedSubmit = await s.captainTools.myteam_drain.execute({}, captainExec)
    assert.equal(drainedSubmit.ok, true, JSON.stringify(drainedSubmit))
    assert.equal(drainedSubmit.drained[0].action, 'submitted')

    // 7. 成员记证据
    const evidence = await s.memberTools.myteam_evidence.execute({ taskId: 't1', attemptId, kind: 'note', summary: '测试通过' }, memberExecFor(memberSessionId))
    assert.equal(evidence.ok, true, JSON.stringify(evidence))

    // 8. 裁决 pass
    const review = await s.captainTools.myteam_review.execute({ taskId: 't1', attemptId, outcome: 'pass', note: '可以' }, captainExec)
    assert.equal(review.ok, true, JSON.stringify(review))

    // 9. 完成（越界核对由 ChangeLog 真跑：这次没有改文件，所以干净）
    const done = await s.captainTools.myteam_complete.execute(
      { taskId: 't1', attemptId, lesson: '下次先把测试跑一遍' },
      captainExec,
    )
    assert.equal(done.ok, true, JSON.stringify(done))
    assert.equal(typeof done.lessonEntryId, 'string', 'the lesson was stored')
    const lessonWrite = s.memoryCalls.find(([name]) => name === 'writeEntry')
    assert.ok(lessonWrite, 'the lesson went through writeEntry')
    assert.equal(lessonWrite[1].source, 't1', 'the lesson is tagged with the task it came from')
    assert.match(lessonWrite[1].body, /测试/)

    await s.rt.refresh()
    assert.equal(s.rt.projection.entities.get('task__t1').data.status, 'done')
  } finally {
    s.cleanup()
  }
})

test('a member cannot use captain tools, and the refusal says which tool to use instead', async () => {  const s = await setup()
  try {
    // create_team 是自举动作，谁都能建自己的队；用 task_create 验权限
    const team = await s.captainTools.myteam_create_team.execute({ name: '核心队', goal: 'x' }, captainExec)
    const appointed = await s.captainTools.myteam_appoint.execute({ teamId: team.teamId, roleId: 'code-front', memberId: 'm1' }, captainExec)
    const value = await s.captainTools.myteam_task_create.execute({ title: '偷偷建任务', acceptance: ['x'] }, memberExecFor(appointed.sessionId))
    assert.equal(value.ok, false)
    assert.equal(value.code, 'FORBIDDEN')
    assert.match(value.message, /myteam_report/)
  } finally {
    s.cleanup()
  }
})

test('a captain that writes out of scope is stopped at completion, and the reason names the file', async () => {
  const s = await setup()
  try {
    const team = await s.captainTools.myteam_create_team.execute({ name: '核心队', goal: 'x' }, captainExec)
    const teamId = team.teamId
    const appointed = await s.captainTools.myteam_appoint.execute({ teamId, roleId: 'code-front', memberId: 'm1' }, captainExec)
    const memberSessionId = appointed.sessionId
    await s.captainTools.myteam_task_create.execute({ taskId: 't1', title: '改首页', acceptance: ['能跑'], zone: 'frontend' }, captainExec)
    const assign = await s.captainTools.myteam_task_assign.execute({ taskId: 't1', memberId: 'm1' }, captainExec)

    await s.memberTools.myteam_report.execute({ taskId: 't1', attemptId: assign.attemptId, kind: 'submit', note: '交了' }, memberExecFor(memberSessionId))
    await s.captainTools.myteam_drain.execute({}, captainExec)
    await s.memberTools.myteam_evidence.execute({ taskId: 't1', attemptId: assign.attemptId, kind: 'note', summary: '好了' }, memberExecFor(memberSessionId))
    await s.captainTools.myteam_review.execute({ taskId: 't1', attemptId: assign.attemptId, outcome: 'pass', note: '可以' }, captainExec)

    // 这次 attempt 真改了一个越界文件
    s.changeLog.record(memberSessionId, 0, [{ path: 'src/server/secret.ts' }])

    const done = await s.captainTools.myteam_complete.execute({ taskId: 't1', attemptId: assign.attemptId }, captainExec)
    assert.equal(done.ok, false)
    assert.equal(done.code, 'OUT_OF_SCOPE_WRITE')
    assert.match(done.message, /src\/server\/secret\.ts/)
  } finally {
    s.cleanup()
  }
})

test('assigning a task outside the member write set is refused before anything is written', async () => {
  const s = await setup()
  try {
    const team = await s.captainTools.myteam_create_team.execute({ name: '核心队', goal: 'x' }, captainExec)
    const appointed = await s.captainTools.myteam_appoint.execute({ teamId: team.teamId, roleId: 'code-front', memberId: 'm1' }, captainExec)
    const memberSessionId = appointed.sessionId
    // 任务在 docs，成员只有 src/web/**
    await s.captainTools.myteam_task_create.execute({ taskId: 't1', title: '写文档', acceptance: ['能跑'], zone: 'docs' }, captainExec)

    const assign = await s.captainTools.myteam_task_assign.execute({ taskId: 't1', memberId: 'm1' }, captainExec)
    assert.equal(assign.ok, false)
    assert.equal(assign.code, 'OUT_OF_SCOPE_WRITE')

    await s.rt.refresh()
    assert.equal(s.rt.projection.entities.get('task__t1').data.status, 'planned')
  } finally {
    s.cleanup()
  }
})

test('without a project root the zone map is missing, and the tools say so instead of guessing', async () => {
  const storageDomain = new MemoryStorageDomain()
  const noRoot = await createRuntime({ storageDomain })
  assert.equal(noRoot.ok, true)

  const zones = await noRoot.value.zoneMap()
  assert.equal(zones.ok, false)
  assert.equal(zones.error.code, 'PROJECT_NOT_INITIALIZED')
  assert.match(zones.error.message, /project\.json/)
  await noRoot.value.dispose()
})

test('assigning a task also tells the member session, because it will not poll the projection by itself', async () => {
  const s = await setup()
  try {
    const team = await s.captainTools.myteam_create_team.execute({ name: '核心队', goal: 'x' }, captainExec)
    const appointed = await s.captainTools.myteam_appoint.execute({ teamId: team.teamId, roleId: 'code-front', memberId: 'm1' }, captainExec)
    await s.captainTools.myteam_task_create.execute({ taskId: 't1', title: '改首页', acceptance: ['能跑'], zone: 'frontend' }, captainExec)

    const assign = await s.captainTools.myteam_task_assign.execute({ taskId: 't1', memberId: 'm1' }, captainExec)
    assert.equal(assign.ok, true, JSON.stringify(assign))
    assert.equal(assign.delivered, true)

    assert.equal(s.delivered.length, 1, 'one work order, one delivery')
    const sent = s.delivered[0]
    assert.equal(sent.to, appointed.sessionId, 'delivered to the member session, not somewhere else')
    // 工作单要能自证：成员收到后必须知道任务是哪条、attempt 是哪个、报告用什么工具
    assert.match(sent.text, /t1/)
    assert.match(sent.text, new RegExp(assign.attemptId))
    assert.match(sent.text, /myteam_report/)
    assert.match(sent.text, /myteam_evidence/)
    assert.match(sent.text, /frontend/)
  } finally {
    s.cleanup()
  }
})

test('assign refuses with a readable reason when the member seq cannot be read, instead of inventing a window', async () => {
  const s = await setup()
  try {
    const team = await s.captainTools.myteam_create_team.execute({ name: '核心队', goal: 'x' }, captainExec)
    await s.captainTools.myteam_appoint.execute({ teamId: team.teamId, roleId: 'code-front', memberId: 'm1' }, captainExec)
    await s.captainTools.myteam_task_create.execute({ taskId: 't1', title: '改首页', acceptance: ['能跑'], zone: 'frontend' }, captainExec)
    s.delivered.length = 0

    // 会话读不到（`seqOf` 抛错）：不能兜底成 0，也不能假装派活成功
    s.idleMode.value = true

    const assign = await s.captainTools.myteam_task_assign.execute({ taskId: 't1', memberId: 'm1' }, captainExec)
    assert.equal(assign.ok, false)
    assert.match(assign.message, /write window/)

    await s.rt.refresh()
    assert.equal(s.rt.projection.entities.get('task__t1').data.status, 'planned', 'nothing was assigned')
    assert.equal(s.delivered.length, 0, 'nothing was sent to the member either')
  } finally {
    s.cleanup()
  }
})
test('a delivery that fails rolls the assignment back and says why', async () => {
  const s = await setup()
  try {
    const team = await s.captainTools.myteam_create_team.execute({ name: '核心队', goal: 'x' }, captainExec)
    await s.captainTools.myteam_appoint.execute({ teamId: team.teamId, roleId: 'code-front', memberId: 'm1' }, captainExec)
    await s.captainTools.myteam_task_create.execute({ taskId: 't1', title: '改首页', acceptance: ['能跑'], zone: 'frontend' }, captainExec)

    // 送不到就回滚：以前留着 running 的 attempt，cancel / release 都会被 MEMBER_BUSY 挡住
    s.agents.deliver = async () => ({ ok: false, error: { code: 'INTERNAL', message: 'sendMessage threw' } })

    const assign = await s.captainTools.myteam_task_assign.execute({ taskId: 't1', memberId: 'm1' }, captainExec)
    assert.equal(assign.ok, false)
    assert.equal(assign.code, 'DELIVERY_FAILED')
    assert.match(assign.message, /sendMessage threw/)
    assert.match(assign.message, /back to planned/)

    await s.rt.refresh()
    const task = s.rt.projection.entities.get('task__t1').data
    assert.equal(task.status, 'planned', 'the attempt was revoked, not left running')
    assert.equal(task.attempts.at(-1).outcome, 'revoked')
  } finally {
    s.cleanup()
  }
})

test('the run tools create, update and cancel through the same captain session', async () => {
  const s = await setup()
  try {
    const team = await s.captainTools.myteam_create_team.execute({ name: 'Run队', goal: '跑一个 Run' }, captainExec)
    assert.equal(team.ok, true, JSON.stringify(team))

    const created = await s.captainTools.myteam_run_create.execute(
      {
        teamId: team.teamId,
        workflowId: 'wf-settle',
        workflowRevision: 2,
        workflowHash: 'sha256:5d81',
        configRev: 3,
        completionCondition: 'done',
      },
      captainExec,
    )
    assert.equal(created.ok, true, JSON.stringify(created))
    assert.equal(created.runId, 'run-1')

    const updated = await s.captainTools.myteam_run_update.execute(
      { runId: created.runId, completionCondition: 'done, with evidence', completionRevision: 2 },
      captainExec,
    )
    assert.equal(updated.ok, true, JSON.stringify(updated))

    const empty = await s.captainTools.myteam_run_complete.execute({ runId: created.runId }, captainExec)
    assert.equal(empty.ok, false)
    assert.equal(empty.code, 'RUN_NOT_READY')

    const cancelled = await s.captainTools.myteam_run_cancel.execute({ runId: created.runId, reason: '换方案' }, captainExec)
    assert.equal(cancelled.ok, true, JSON.stringify(cancelled))

    await s.rt.refresh()
    const run = s.rt.projection.entities.get(`run__${created.runId}`)
    assert.equal(run.data.status, 'cancelled')
    assert.equal(run.data.completionRevision, 2)
  } finally {
    s.cleanup()
  }
})

test('knowledge adopt is refused without evidence, and the proposal is still readable', async () => {
  const s = await setup()
  try {
    const team = await s.captainTools.myteam_create_team.execute({ name: '知识队', goal: '记知识' }, captainExec)
    assert.equal(team.ok, true, JSON.stringify(team))

    // 提案是成员工具，但队长也能提（04 §3.15：成员与队长都能提）
    const proposed = await s.memberTools.myteam_knowledge_propose.execute(
      { title: '结算边界', body: '结算以服务层为界' },
      captainExec,
    )
    assert.equal(proposed.ok, true, JSON.stringify(proposed))

    const adopted = await s.captainTools.myteam_knowledge_adopt.execute({ knowledgeId: proposed.knowledgeId }, captainExec)
    assert.equal(adopted.ok, false)
    assert.equal(adopted.code, 'KNOWLEDGE_NOT_READY')

    await s.rt.refresh()
    assert.equal(s.rt.projection.entities.get(`knowledge__${proposed.knowledgeId}`).data.status, 'proposed')
  } finally {
    s.cleanup()
  }
})

test('every captain tool states its required parameters, so the model cannot call one blind', async () => {
  const s = await setup()
  try {
    const tools = createCaptainTools({ runtime: s.rt, teams: s.teams, tasks: s.tasks, seqOf: async () => 0, rootOf: async () => s.root })
    assert.deepEqual(
      tools.map((tool) => tool.name),
      ['myteam_init', 'myteam_create_team', 'myteam_appoint', 'myteam_pause', 'myteam_resume', 'myteam_release', 'myteam_archive', 'myteam_task_create', 'myteam_task_revoke', 'myteam_task_cancel', 'myteam_task_archive', 'myteam_task_dep', 'myteam_task_assign', 'myteam_drain', 'myteam_review', 'myteam_complete', 'myteam_interrupt', 'myteam_effect_request', 'myteam_effect_settle', 'myteam_memory_open', 'myteam_memory_write', 'myteam_memory_archive', 'myteam_run_create', 'myteam_run_update', 'myteam_run_cancel', 'myteam_run_complete', 'myteam_knowledge_adopt', 'myteam_knowledge_reject', 'myteam_knowledge_revise', 'myteam_knowledge_supersede', 'myteam_workflow_apply', 'myteam_plan', 'myteam_message', 'myteam_messages'],
    )
    for (const tool of tools) {
      assert.equal(tool.parameters.type, 'object')
      assert.ok(tool.description.length > 20, `${tool.name} needs a real description`)
      assert.equal(typeof tool.output.render, 'function')
    }
  } finally {
    s.cleanup()
  }
})
test('the captain opens a team bank, and its writers come from the captain alone', async () => {
  const s = await setup()
  try {
    const team = await s.captainTools.myteam_create_team.execute({ name: '核心队', goal: 'x' }, captainExec)
    const opened = await s.captainTools.myteam_memory_open.execute({ writers: ['m1'] }, captainExec)
    assert.equal(opened.ok, true, JSON.stringify(opened))

    assert.equal(s.memoryCalls[0][0], 'openBank')
    assert.equal(s.memoryCalls[0][1].teamId, team.teamId, 'the bank belongs to the captain team')
    assert.deepEqual(s.memoryCalls[0][1].writers, ['m1'])
    assert.equal(s.memoryCalls[0][1].actor.kind, 'captain')
  } finally {
    s.cleanup()
  }
})

test('a member writes memory through myteam_memory_note, so the captain deny list never hides it', async () => {
  const s = await setup()
  try {
    const team = await s.captainTools.myteam_create_team.execute({ name: '核心队', goal: 'x' }, captainExec)
    const appointed = await s.captainTools.myteam_appoint.execute({ teamId: team.teamId, roleId: 'code-front', memberId: 'm1' }, captainExec)

    const note = await s.memberTools.myteam_memory_note.execute(
      { bankId: 'bank-1', body: '记得先跑测试' },
      memberExecFor(appointed.sessionId),
    )
    assert.equal(note.ok, true, JSON.stringify(note))
    assert.equal(s.memoryCalls[0][0], 'writeEntry')
    assert.equal(s.memoryCalls[0][1].actor.kind, 'member')
    assert.equal(s.memoryCalls[0][1].actor.memberId, 'm1')
  } finally {
    s.cleanup()
  }
})

test('ACCEPTANCE: the work order carries the task itself - title, acceptance, template origin and the captain brief', async () => {
  // 真机踩过：工作单只有 taskId + zone，成员回了 question「工单未包含具体的产品需求描述」。
  // 成员拿不到投影，工作单是它唯一的上下文，所以这三样必须在里面。
  const s = await setup()
  try {
    const team = await s.captainTools.myteam_create_team.execute({ name: '核心队', goal: 'x' }, captainExec)
    await s.captainTools.myteam_appoint.execute({ teamId: team.teamId, roleId: 'code-front', memberId: 'm1' }, captainExec)
    await s.captainTools.myteam_task_create.execute(
      { taskId: 't1', title: '改首页', acceptance: ['能跑', '有测试'], zone: 'frontend' },
      captainExec,
    )

    const assign = await s.captainTools.myteam_task_assign.execute(
      { taskId: 't1', memberId: 'm1', brief: '把首页的标题改成「今日」' },
      captainExec,
    )
    assert.equal(assign.ok, true, JSON.stringify(assign))

    const sent = s.delivered[s.delivered.length - 1]
    assert.match(sent.text, /任务：改首页/, 'the title is in the work order')
    assert.match(sent.text, /验收标准/, 'the acceptance list is in the work order')
    assert.match(sent.text, /1\. 能跑/)
    assert.match(sent.text, /2\. 有测试/)
    assert.match(sent.text, /这次要做的具体内容/, 'the brief is in the work order')
    assert.match(sent.text, /把首页的标题改成/)
  } finally {
    s.cleanup()
  }
})

test('a task created without a brief still yields a work order that states title and acceptance', async () => {
  const s = await setup()
  try {
    const team = await s.captainTools.myteam_create_team.execute({ name: '核心队', goal: 'x' }, captainExec)
    await s.captainTools.myteam_appoint.execute({ teamId: team.teamId, roleId: 'code-front', memberId: 'm1' }, captainExec)
    await s.captainTools.myteam_task_create.execute({ taskId: 't1', title: '改首页', acceptance: ['能跑'] }, captainExec)
    const assign = await s.captainTools.myteam_task_assign.execute({ taskId: 't1', memberId: 'm1' }, captainExec)
    assert.equal(assign.ok, true, JSON.stringify(assign))
    const sent = s.delivered[s.delivered.length - 1]
    assert.match(sent.text, /任务：改首页/)
    assert.match(sent.text, /1\. 能跑/)
    // 没给 brief 就不该出现"队长交代"的空段落
    assert.ok(!/这次要做的具体内容/.test(sent.text))
  } finally {
    s.cleanup()
  }
})

test('the work order carries the team hindsight entries, newest first', async () => {
  const s = await setup()
  try {
    const team = await s.captainTools.myteam_create_team.execute({ name: '核心队', goal: 'x' }, captainExec)
    await s.captainTools.myteam_appoint.execute({ teamId: team.teamId, roleId: 'code-front', memberId: 'm1' }, captainExec)
    await s.captainTools.myteam_task_create.execute({ taskId: 't1', title: '改首页', acceptance: ['能跑'], zone: 'frontend' }, captainExec)

    s.memory.banks = [{ id: 'bank-1', scope: 'team', teamId: team.teamId, ownerId: team.teamId, writers: [] }]
    s.memory.entries = [
      { id: 'e1', bankId: 'bank-1', body: '旧的教训', createdAt: 1 },
      { id: 'e2', bankId: 'bank-1', body: '新的教训', createdAt: 2 },
    ]

    const assign = await s.captainTools.myteam_task_assign.execute({ taskId: 't1', memberId: 'm1' }, captainExec)
    assert.equal(assign.ok, true, JSON.stringify(assign))

    const sent = s.delivered[s.delivered.length - 1]
    assert.match(sent.text, /团队经验/)
    assert.ok(sent.text.includes('新的教训') && sent.text.includes('旧的教训'))
    assert.ok(sent.text.indexOf('新的教训') < sent.text.indexOf('旧的教训'), 'newest experience comes first')
  } finally {
    s.cleanup()
  }
})

test('a memory store that cannot be listed never blocks the assignment', async () => {
  const s = await setup()
  try {
    const team = await s.captainTools.myteam_create_team.execute({ name: '核心队', goal: 'x' }, captainExec)
    await s.captainTools.myteam_appoint.execute({ teamId: team.teamId, roleId: 'code-front', memberId: 'm1' }, captainExec)
    await s.captainTools.myteam_task_create.execute({ taskId: 't1', title: '改首页', acceptance: ['能跑'], zone: 'frontend' }, captainExec)

    s.memory.listBanks = async () => {
      throw new Error('memory store is down')
    }

    const assign = await s.captainTools.myteam_task_assign.execute({ taskId: 't1', memberId: 'm1' }, captainExec)
    assert.equal(assign.ok, true, JSON.stringify(assign))
    assert.equal(assign.delivered, true)
  } finally {
    s.cleanup()
  }
})

test('myteam_init reports the existing project instead of overwriting it', async () => {
  const s = await setup()
  try {
    const again = await s.captainTools.myteam_init.execute({}, captainExec)
    assert.equal(again.ok, true, JSON.stringify(again))
    assert.equal(again.created, false)
    assert.equal(again.projectId, 'demo')

    // 已有项目时 zones 不参与校验（init 从不覆盖）——把文件挪走才测得到"新建"那条路
    const projectFile = join(s.root, 'project.json')
    assert.equal(existsSync(projectFile), true)
    renameSync(projectFile, `${projectFile}.bak`)

    const bad = await s.captainTools.myteam_init.execute({ projectId: 'demo2', zones: { app: [] } }, captainExec)
    assert.equal(bad.ok, false, JSON.stringify(bad))
    assert.equal(bad.code, 'INVALID_PAYLOAD')

    const fresh = await s.captainTools.myteam_init.execute(
      { projectId: 'demo2', name: '新项目', zones: { app: ['app/**'] } },
      captainExec,
    )
    assert.equal(fresh.ok, true, JSON.stringify(fresh))
    assert.equal(fresh.created, true)
    assert.equal(fresh.projectId, 'demo2')
  } finally {
    s.cleanup()
  }
})

test('pause stops new work, and resume gives it back', async () => {
  const s = await setup()
  try {
    const team = await s.captainTools.myteam_create_team.execute({ name: '核心队', goal: 'x' }, captainExec)
    await s.captainTools.myteam_appoint.execute({ teamId: team.teamId, roleId: 'code-front', memberId: 'm1' }, captainExec)
    await s.captainTools.myteam_task_create.execute({ taskId: 't1', title: '改首页', acceptance: ['能跑'], zone: 'frontend' }, captainExec)

    const paused = await s.captainTools.myteam_pause.execute({ memberId: 'm1' }, captainExec)
    assert.equal(paused.ok, true, JSON.stringify(paused))
    await s.rt.refresh()
    assert.equal(s.rt.projection.entities.get('member__m1').data.status, 'paused')

    const refused = await s.captainTools.myteam_task_assign.execute({ taskId: 't1', memberId: 'm1' }, captainExec)
    assert.equal(refused.ok, false)
    assert.equal(refused.code, 'MEMBER_NOT_ACTIVE')

    const resumed = await s.captainTools.myteam_resume.execute({ memberId: 'm1' }, captainExec)
    assert.equal(resumed.ok, true, JSON.stringify(resumed))
    await s.rt.refresh()
    assert.equal(s.rt.projection.entities.get('member__m1').data.status, 'active')

    const assigned = await s.captainTools.myteam_task_assign.execute({ taskId: 't1', memberId: 'm1' }, captainExec)
    assert.equal(assigned.ok, true, JSON.stringify(assigned))
  } finally {
    s.cleanup()
  }
})

test('release then archive: a member leaves the roster in two explicit steps', async () => {
  const s = await setup()
  try {
    const team = await s.captainTools.myteam_create_team.execute({ name: '核心队', goal: 'x' }, captainExec)
    await s.captainTools.myteam_appoint.execute({ teamId: team.teamId, roleId: 'code-front', memberId: 'm1' }, captainExec)

    // 还在 active 就先归档：跳步必须被拒
    const tooEarly = await s.captainTools.myteam_archive.execute({ memberId: 'm1' }, captainExec)
    assert.equal(tooEarly.ok, false)
    assert.equal(tooEarly.code, 'INVALID_TRANSITION')

    const released = await s.captainTools.myteam_release.execute({ memberId: 'm1' }, captainExec)
    assert.equal(released.ok, true, JSON.stringify(released))
    await s.rt.refresh()
    assert.equal(s.rt.projection.entities.get('member__m1').data.status, 'released')

    const archived = await s.captainTools.myteam_archive.execute({ memberId: 'm1' }, captainExec)
    assert.equal(archived.ok, true, JSON.stringify(archived))
    await s.rt.refresh()
    assert.equal(s.rt.projection.entities.get('member__m1').data.status, 'archived')

    // 归档后再派活：成员已经不活跃
    await s.captainTools.myteam_task_create.execute({ taskId: 't1', title: '改首页', acceptance: ['能跑'], zone: 'frontend' }, captainExec)
    const refused = await s.captainTools.myteam_task_assign.execute({ taskId: 't1', memberId: 'm1' }, captainExec)
    assert.equal(refused.ok, false)
    assert.equal(refused.code, 'MEMBER_NOT_ACTIVE')
  } finally {
    s.cleanup()
  }
})

test('cancel needs a non-done task with no live attempt, and downstream is not released', async () => {
  const s = await setup()
  try {
    const team = await s.captainTools.myteam_create_team.execute({ name: '核心队', goal: 'x' }, captainExec)
    await s.captainTools.myteam_appoint.execute({ teamId: team.teamId, roleId: 'code-front', memberId: 'm1' }, captainExec)
    await s.captainTools.myteam_task_create.execute({ taskId: 't1', title: '改首页', acceptance: ['能跑'], zone: 'frontend' }, captainExec)
    await s.captainTools.myteam_task_create.execute({ taskId: 't2', title: '依赖它', acceptance: ['能跑'], zone: 'frontend', deps: ['t1'] }, captainExec)

    const cancelled = await s.captainTools.myteam_task_cancel.execute({ taskId: 't1', reason: '需求撤了' }, captainExec)
    assert.equal(cancelled.ok, true, JSON.stringify(cancelled))
    await s.rt.refresh()
    assert.equal(s.rt.projection.entities.get('task__t1').data.status, 'cancelled')

    const again = await s.captainTools.myteam_task_cancel.execute({ taskId: 't1' }, captainExec)
    assert.equal(again.ok, false)
    assert.equal(again.code, 'INVALID_TRANSITION')

    // 下游不被解除：t2 还在等一个永远不会 done 的前置
    const board = await s.captainTools.myteam_task_cancel.execute({ taskId: 't2' }, captainExec)
    assert.equal(board.ok, true, 'a task waiting on a cancelled prerequisite can still be cancelled')
  } finally {
    s.cleanup()
  }
})

test('a task with a live attempt cannot be cancelled out from under the member', async () => {
  const s = await setup()
  try {
    const team = await s.captainTools.myteam_create_team.execute({ name: '核心队', goal: 'x' }, captainExec)
    const appointed = await s.captainTools.myteam_appoint.execute({ teamId: team.teamId, roleId: 'code-front', memberId: 'm1' }, captainExec)
    await s.captainTools.myteam_task_create.execute({ taskId: 't1', title: '改首页', acceptance: ['能跑'], zone: 'frontend' }, captainExec)
    const assigned = await s.captainTools.myteam_task_assign.execute({ taskId: 't1', memberId: 'm1' }, captainExec)
    assert.equal(assigned.ok, true, JSON.stringify(assigned))

    const refused = await s.captainTools.myteam_task_cancel.execute({ taskId: 't1' }, captainExec)
    assert.equal(refused.ok, false)
    assert.equal(refused.code, 'INVALID_TRANSITION')
    assert.match(refused.message, /live attempt/)
    assert.equal(typeof appointed.sessionId, 'string')
  } finally {
    s.cleanup()
  }
})

test('an effect claim is idempotent by key and hash, and settles once', async () => {
  const s = await setup()
  try {
    // 副作用请求要主体：先建队，让这个会话成为队长
    await s.captainTools.myteam_create_team.execute({ name: '核心队', goal: 'x' }, captainExec)
    const first = await s.captainTools.myteam_effect_request.execute(
      { requestKey: 'deploy-1', payload: { target: 'staging' } },
      captainExec,
    )
    assert.equal(first.ok, true, JSON.stringify(first))
    assert.equal(first.duplicate, false)
    assert.equal(first.receipt.status, 'requested')

    const again = await s.captainTools.myteam_effect_request.execute(
      { requestKey: 'deploy-1', payload: { target: 'staging' } },
      captainExec,
    )
    assert.equal(again.ok, true, JSON.stringify(again))
    assert.equal(again.duplicate, true, 'same key and hash must not replay')

    const conflict = await s.captainTools.myteam_effect_request.execute(
      { requestKey: 'deploy-1', payload: { target: 'production' } },
      captainExec,
    )
    assert.equal(conflict.ok, false)
    assert.equal(conflict.code, 'EFFECT_CONFLICT')

    // requested -> accepted -> completed（终态），不能跳步
    const accepted = await s.captainTools.myteam_effect_settle.execute(
      { requestKey: 'deploy-1', status: 'accepted' },
      captainExec,
    )
    assert.equal(accepted.ok, true, JSON.stringify(accepted))

    const settled = await s.captainTools.myteam_effect_settle.execute(
      { requestKey: 'deploy-1', status: 'completed', result: { ok: true } },
      captainExec,
    )
    assert.equal(settled.ok, true, JSON.stringify(settled))

    const twice = await s.captainTools.myteam_effect_settle.execute(
      { requestKey: 'deploy-1', status: 'failed' },
      captainExec,
    )
    assert.equal(twice.ok, false, 'completed is terminal')
  } finally {
    s.cleanup()
  }
})

test('revoke closes the live attempt, so the task can be cancelled or reassigned', async () => {
  const s = await setup()
  try {
    const team = await s.captainTools.myteam_create_team.execute({ name: '核心队', goal: 'x' }, captainExec)
    await s.captainTools.myteam_appoint.execute({ teamId: team.teamId, roleId: 'code-front', memberId: 'm1' }, captainExec)
    await s.captainTools.myteam_task_create.execute({ taskId: 't1', title: '改首页', acceptance: ['能跑'], zone: 'frontend' }, captainExec)

    const assigned = await s.captainTools.myteam_task_assign.execute({ taskId: 't1', memberId: 'm1' }, captainExec)
    assert.equal(assigned.ok, true, JSON.stringify(assigned))

    // interrupt 只停会话，不关 attempt：取消任务仍被 MEMBER_BUSY 挡住（真机上这样卡过一次）
    const blocked = await s.captainTools.myteam_task_cancel.execute({ taskId: 't1' }, captainExec)
    assert.equal(blocked.ok, false)
    assert.equal(blocked.code, 'INVALID_TRANSITION')

    const revoked = await s.captainTools.myteam_task_revoke.execute({ taskId: 't1', reason: '成员没交卷' }, captainExec)
    assert.equal(revoked.ok, true, JSON.stringify(revoked))
    await s.rt.refresh()
    const task = s.rt.projection.entities.get('task__t1').data
    assert.equal(task.status, 'planned')
    assert.equal(task.assignee, null)
    assert.equal(task.attempts.at(-1).outcome, 'revoked')

    const cancelled = await s.captainTools.myteam_task_cancel.execute({ taskId: 't1' }, captainExec)
    assert.equal(cancelled.ok, true, JSON.stringify(cancelled))
  } finally {
    s.cleanup()
  }
})

test('ACCEPTANCE: an "unavailable" delivery retries once through a rebound session instead of making the captain redo it', async () => {
  // 真机（2026-12-09）：沙盒重启后 isLive 看到会话还在，sendMessage 却说 subagent unavailable。
  // 这时只回滚会让队长手动 revoke + 再派；换绑一次重派能一轮走通。
  const s = await setup()
  try {
    const team = await s.captainTools.myteam_create_team.execute({ name: '核心队', goal: 'x' }, captainExec)
    const appointed = await s.captainTools.myteam_appoint.execute(
      { teamId: team.teamId, roleId: 'code-front', memberId: 'm1' },
      captainExec,
    )
    await s.captainTools.myteam_task_create.execute({ taskId: 't1', title: '改首页', acceptance: ['能跑'], zone: 'frontend' }, captainExec)

    // isLive 会说"还活着"（live 默认 true），只有投递这一步失败
    s.agents.failDeliverOnce = true

    const assigned = await s.captainTools.myteam_task_assign.execute({ taskId: 't1', memberId: 'm1' }, captainExec)
    assert.equal(assigned.ok, true, JSON.stringify(assigned))
    assert.equal(assigned.retried, true, 'the captain should not have to dispatch twice')
    assert.equal(assigned.rebound, true)
    assert.equal(assigned.attemptId, 't1#2', 'the retry runs on a fresh attempt')

    assert.equal(s.delivered.length, 2, 'one failed send, one successful send')
    assert.notEqual(s.delivered[1].to, s.delivered[0].to, 'the second send goes to the rebound session')
    assert.match(s.delivered[1].text, /t1#2/, 'the work order names the attempt it actually owns')

    await s.rt.refresh()
    const task = s.rt.projection.entities.get('task__t1').data
    assert.equal(task.status, 'running')
    assert.equal(task.assignee.memberId, 'm1')
    assert.equal(task.attempts.at(-1).id, 't1#2')
    const member = s.rt.projection.entities.get('member__m1').data
    assert.equal(member.sessionRef.id, s.delivered[1].to, 'the member points at the rebound session')
    assert.ok(member.sessionRef.generation >= 2)
  } finally {
    s.cleanup()
  }
})

test('a work order that cannot be delivered is rolled back, not left stuck', async () => {
  const s = await setup()
  try {
    const team = await s.captainTools.myteam_create_team.execute({ name: '核心队', goal: 'x' }, captainExec)
    await s.captainTools.myteam_appoint.execute({ teamId: team.teamId, roleId: 'code-front', memberId: 'm1' }, captainExec)
    await s.captainTools.myteam_task_create.execute({ taskId: 't1', title: '改首页', acceptance: ['能跑'], zone: 'frontend' }, captainExec)

    // 真机上宿主就是这么报的：session 还在，但 subagent activation 已经不可继续
    s.agents.deliver = async () => ({
      ok: false,
      error: { code: 'INTERNAL', message: 'could not deliver to "s1": subagent "s1" is unavailable' },
    })

    const assigned = await s.captainTools.myteam_task_assign.execute({ taskId: 't1', memberId: 'm1' }, captainExec)
    assert.equal(assigned.ok, false)
    assert.equal(assigned.code, 'DELIVERY_FAILED', JSON.stringify(assigned))

    await s.rt.refresh()
    const task = s.rt.projection.entities.get('task__t1').data
    assert.equal(task.status, 'planned', 'nothing is left running')
    assert.equal(task.assignee, null)
    assert.equal(task.attempts.at(-1).outcome, 'revoked')

    // 投递修好之后可以再派：不需要人工先 revoke
    s.agents.deliver = async () => ({ ok: true, value: { delivered: true, messageId: 'msg-2' } })
    const again = await s.captainTools.myteam_task_assign.execute({ taskId: 't1', memberId: 'm1' }, captainExec)
    assert.equal(again.ok, true, JSON.stringify(again))
  } finally {
    s.cleanup()
  }
})

test('dependencies can be added and removed, and a cycle is refused', async () => {
  const s = await setup()
  try {
    await s.captainTools.myteam_create_team.execute({ name: '依赖队', goal: 'x' }, captainExec)
    await s.captainTools.myteam_task_create.execute({ taskId: 't1', title: '地基', acceptance: ['能跑'] }, captainExec)
    await s.captainTools.myteam_task_create.execute({ taskId: 't2', title: '上层', acceptance: ['能跑'] }, captainExec)

    const added = await s.captainTools.myteam_task_dep.execute({ taskId: 't2', dep: 't1', action: 'add' }, captainExec)
    assert.equal(added.ok, true, JSON.stringify(added))
    await s.rt.refresh()
    assert.deepEqual(s.rt.projection.entities.get('task__t2').data.deps, ['t1'])

    // 幂等：再加一次不写第二条事件
    const again = await s.captainTools.myteam_task_dep.execute({ taskId: 't2', dep: 't1', action: 'add' }, captainExec)
    assert.equal(again.ok, true)
    assert.equal(again.changed, false)

    // 防环（T1）
    const cycle = await s.captainTools.myteam_task_dep.execute({ taskId: 't1', dep: 't2', action: 'add' }, captainExec)
    assert.equal(cycle.ok, false)
    assert.equal(cycle.code, 'DEPENDENCY_CYCLE')

    const removed = await s.captainTools.myteam_task_dep.execute({ taskId: 't2', dep: 't1', action: 'remove' }, captainExec)
    assert.equal(removed.ok, true, JSON.stringify(removed))
    await s.rt.refresh()
    assert.deepEqual(s.rt.projection.entities.get('task__t2').data.deps, [])
  } finally {
    s.cleanup()
  }
})

test('ACCEPTANCE: a cold member is rebound to a fresh session before the task is assigned', async () => {
  const s = await setup()
  try {
    // 成员开局回合结束后会话被卸载：spawn provider 不能冷续，派活前必须换绑（台账 §3.62）
    s.agents.live = false

    const team = await s.captainTools.myteam_create_team.execute({ name: '冷会话队', goal: '验换绑' }, captainExec)
    assert.equal(team.ok, true, JSON.stringify(team))

    const appoint = await s.captainTools.myteam_appoint.execute(
      { teamId: team.teamId, roleId: 'code-front', memberId: 'm1' },
      captainExec,
    )
    assert.equal(appoint.ok, true, JSON.stringify(appoint))
    const coldSession = appoint.sessionId

    await s.captainTools.myteam_task_create.execute(
      { taskId: 't1', title: '改首页', acceptance: ['能跑'], zone: 'frontend' },
      captainExec,
    )
    const assign = await s.captainTools.myteam_task_assign.execute({ taskId: 't1', memberId: 'm1' }, captainExec)
    assert.equal(assign.ok, true, JSON.stringify(assign))
    assert.equal(assign.rebound, true, '冷会话必须换绑，不能假装送到')

    const told = s.delivered.at(-1).to
    assert.notEqual(told, coldSession, '工作单不能还发给死会话')

    const member = s.rt.projection.entities.get('member__m1')
    assert.equal(member.data.sessionRef.id, told, '成员要指到新会话')
    assert.equal(member.data.sessionRef.generation, 2, '换绑一次算一代')

    // attempt 记的也必须是新会话：drain 的结束窗口读的是这个 id
    const assignedTask = s.rt.projection.entities.get('task__t1').data
    const attempt = (assignedTask.attempts ?? []).find((item) => item.id === assign.attemptId) ?? assignedTask.activeAttempt
    const attemptSession =
      attempt?.sessionId ?? s.rt.projection.entities.get('attempt__' + assign.attemptId)?.data?.sessionId ?? null
    if (attemptSession !== null) assert.equal(attemptSession, told)
  } finally {
    s.cleanup()
  }
})

test('ACCEPTANCE: two members talk to each other directly, and the inbox is the durable record', async () => {
  // 批 1：成员不再只能"报给队长再等转述"。m1 给 m2 发一条 question，m2 的收件箱读得到，
  // 队长的收件箱读不到——这条消息根本没有经过队长。
  const s = await setup()
  try {
    const team = await s.captainTools.myteam_create_team.execute({ name: '协作队', goal: '把接口对上' }, captainExec)
    const m1 = await s.captainTools.myteam_appoint.execute({ teamId: team.teamId, roleId: 'code-front', memberId: 'm1' }, captainExec)
    const m2 = await s.captainTools.myteam_appoint.execute({ teamId: team.teamId, roleId: 'code-front', memberId: 'm2', zoneSubset: [] }, captainExec)
    assert.equal(m1.ok, true, JSON.stringify(m1))
    assert.equal(m2.ok, true, JSON.stringify(m2))

    const told = await s.memberTools.myteam_tell.execute(
      { to: 'm2', kind: 'question', body: '接口按 v2 还是 v1？' },
      memberExecFor(m1.sessionId),
    )
    assert.equal(told.ok, true, JSON.stringify(told))
    assert.equal(told.delivered, true, 'the teammate session is live, so it should be delivered')
    assert.equal(s.delivered.at(-1).to, m2.sessionId, 'delivered to m2, not to the captain')

    await s.rt.refresh()
    const inbox = await s.memberTools.myteam_inbox.execute({}, memberExecFor(m2.sessionId))
    assert.equal(inbox.ok, true, JSON.stringify(inbox))
    assert.equal(inbox.messages.length, 1)
    assert.equal(inbox.messages[0].from, 'm1')
    assert.match(inbox.messages[0].body, /v2 还是 v1/)

    const captainInbox = await s.captainTools.myteam_messages.execute({}, captainExec)
    assert.equal(captainInbox.ok, true, JSON.stringify(captainInbox))
    assert.match(captainInbox.message, /空的/, 'the captain is not in this loop')

    // 队长也可以主动发给成员
    const down = await s.captainTools.myteam_message.execute({ to: 'm1', kind: 'note', body: '先按 v2 做' }, captainExec)
    assert.equal(down.ok, true, JSON.stringify(down))
    await s.rt.refresh()
    const m1Inbox = await s.memberTools.myteam_inbox.execute({}, memberExecFor(m1.sessionId))
    assert.equal(m1Inbox.messages.at(-1).from, 'captain')
  } finally {
    s.cleanup()
  }
})
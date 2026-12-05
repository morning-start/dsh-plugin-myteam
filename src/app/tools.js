/**
 * 工具定义（F11 / F11b 的成员侧；队长侧随后）。
 *
 * ## 形状是查出来的
 *
 * `cordis_inspect` 给的 `ToolDefinition`：
 *
 * ```ts
 * { name, description, parameters, output: { schema, render(args, value) }, execute(args, exec) }
 * ```
 *
 * `exec.agent.id` 就是会话 id —— 所以"这个工具是谁在调"和守卫用的是同一个答案。
 *
 * ## 业务失败**不抛异常**
 *
 * `execute` 抛错之后 runner 怎么呈现，**我没有实测过**（`ToolExecutionFailure` 有 `isError`
 * 与 `ToolErrorInfo`，但"抛错 → 失败"这条映射只是推测）。所以这里一律**返回结构化结果**：
 * `{ ok: false, code, message }`，由 `render` 把失败写进文本。
 *
 * 这样做的好处不只是稳：失败原因在**返回值**里，模型读得到、面板也读得到；
 * 而抛异常把同一件事表达了两遍（异常对象 + 渲染出来的文本），两边还可能不一致。
 *
 * ## 每次调用先刷新投影
 *
 * 工具不是热路径（D9 只约束守卫），所以这里可以 `scanAll`。
 * 不刷新的话，工具会对着 `apply` 那一刻的旧投影做判断——那是"看起来正常"的最坏形态。
 */

import { payloadHashOf } from '../domain/effect.js'
import { DEFAULT_ZONES, openProject } from '../domain/project.js'
import { resolvePrincipal } from '../domain/identity.js'
import { directChildReports, filterByReporter, pendingCommands } from '../domain/drain.js'
import { COMMAND_KINDS } from '../domain/projection/command.js'
import { EVIDENCE_KINDS } from '../domain/projection/evidence.js'

/** 文本块，`render` 用它把结果变成模型看得见的东西 */
const text = (value) => [{ type: 'text', text: value }]

/**
 * 统一的失败出口：**不抛**，返回一个带码的值。
 * @param {string} code @param {string} message
 */
const failure = (code, message) => ({ ok: false, code, message })

/**
 * @param {{ runtime: { refresh: () => Promise<any>, projection: any },
 *           member: { report: Function, recordEvidence: Function },
 *           knowledge: { proposeKnowledge: Function },
 *           teams?: { cloneSelf: Function },
 *           agents?: { spawn: Function, release?: Function },
 *           ids?: { next: (kind: string) => string },
 *           rootOf?: (sessionId: string) => Promise<string | null>,
 *           globalRoles?: () => any }} deps
 */
export function createMemberTools(deps) {
  /**
   * 每次执行前共用的准备：刷新投影 → 解析主体。
   * @param {unknown} sessionId
   */
  async function prepare(sessionId) {
    const refreshed = await deps.runtime.refresh()
    if (!refreshed?.ok) {
      return { error: failure(refreshed?.error?.code ?? 'STORE_READ_FAILED', refreshed?.error?.message ?? 'cannot refresh the projection') }
    }
    const actor = resolvePrincipal(deps.runtime.projection, sessionId ?? null)
    if (!actor) {
      // 全局工具：人类会话与别的插件也会调到这里。所以这不是异常，是"你不归我管"。
      return { error: failure('NO_BINDING', 'this session is not a MyTeam member; the member tools only act for a member of a team') }
    }
    if (actor.kind !== 'member') {
      return { error: failure('FORBIDDEN', 'only a member reports progress or evidence; the captain has its own tools') }
    }
    return { actor }
  }

  /**
   * 提案的共用准备：成员与队长都能提（04 §3.15）。
   * 其余成员工具仍然只认成员。
   * @param {unknown} sessionId
   */
  async function prepareProposer(sessionId) {
    const refreshed = await deps.runtime.refresh()
    if (!refreshed?.ok) {
      return { error: failure(refreshed?.error?.code ?? 'STORE_READ_FAILED', refreshed?.error?.message ?? 'cannot refresh the projection') }
    }
    const actor = resolvePrincipal(deps.runtime.projection, sessionId ?? null)
    if (!actor) {
      return { error: failure('NO_BINDING', 'this session is not a MyTeam principal; knowledge proposals need a member or captain') }
    }
    if (actor.kind !== 'member' && actor.kind !== 'captain') {
      return { error: failure('FORBIDDEN', 'only a member or the captain can propose knowledge') }
    }
    return { actor }
  }

  const reportTool = {
    name: 'myteam_report',
    description:
      'Report progress, a blocker, a question, or a submission for your own current attempt. ' +
      'The captain consumes these between tool calls; this tool does not change the task state by itself.',
    parameters: {
      type: 'object',
      properties: {
        taskId: { type: 'string', description: 'the task you are working on' },
        attemptId: { type: 'string', description: 'your attempt id, as given when the task was assigned (task#generation)' },
        kind: { type: 'string', enum: [...COMMAND_KINDS], description: 'submit ends your turn on the task; the others do not' },
        note: { type: 'string', description: 'what you did or what you need, in one or two sentences' },
        need: { type: 'string', description: 'for blocked/question: the decision or resource you are waiting for' },
        collab: {
          type: 'array',
          description: 'people you talked to while working; the captain only counts what was reported here',
          items: {
            type: 'object',
            properties: { with: { type: 'string' }, topic: { type: 'string' }, outcome: { type: 'string' } },
            required: ['with', 'topic'],
          },
        },
      },
      required: ['taskId', 'attemptId', 'kind'],
    },
    output: {
      schema: { type: 'object', properties: { ok: { type: 'boolean' } } },
      render: (_args, value) => {
        const v = /** @type {any} */ (value)
        if (v?.ok) {
          return text(v.duplicate ? '已经交过了（重复提交不会写第二条）。' : `已上报（命令 ${v.commandId ?? '—'}，队长下次 drain 时处理）。`)
        }
        return text(`上报失败：${v?.code ?? 'UNKNOWN'} — ${v?.message ?? ''}`)
      },
    },
    async execute(args, exec) {
      const ready = await prepare(/** @type {any} */ (exec)?.agent?.id)
      if (ready.error) return ready.error

      const input = /** @type {any} */ (args) ?? {}
      const result = await deps.member.report(deps.runtime.projection, ready.actor, {
        taskId: input.taskId,
        attemptId: input.attemptId,
        kind: input.kind,
        // 工具的平面参数 → 用例层的 `payload` 结构。
        // 不映射就等于"note 被丢掉"，然后命令因为"什么都没带"被拒——报错还看不出是丢了字段。
        payload: {
          ...(typeof input.note === 'string' ? { note: input.note } : {}),
          ...(typeof input.need === 'string' ? { need: input.need } : {}),
          ...(Array.isArray(input.collab) ? { collab: input.collab } : {}),
        },
      })
      if (!result.ok) return failure(result.error.code, result.error.message)
      return { ok: true, duplicate: Boolean(result.value.duplicate), commandId: result.value.commandId ?? null }
    },
  }

  const evidenceTool = {
    name: 'myteam_evidence',
    description:
      'Record a fact that lets the captain verify your work: what you did, or where the output is. ' +
      'Evidence is not a request and never enters the queue; without at least one piece the task cannot be completed.',
    parameters: {
      type: 'object',
      properties: {
        taskId: { type: 'string' },
        attemptId: { type: 'string' },
        kind: { type: 'string', enum: [...EVIDENCE_KINDS] },
        summary: { type: 'string', description: 'one sentence the captain can check against' },
        refPath: { type: 'string', description: 'for kind=file: the path of the artifact (inside .dsh-myteam/artifacts for large output)' },
        refHash: { type: 'string', description: 'for kind=file: sha256 of that file' },
        contentBytes: { type: 'integer', description: 'size of the content if it is large; over 64KB it must be written to a file and passed as refPath' },
      },
      required: ['taskId', 'attemptId', 'kind', 'summary'],
    },
    output: {
      schema: { type: 'object', properties: { ok: { type: 'boolean' } } },
      render: (_args, value) => {
        const v = /** @type {any} */ (value)
        return v?.ok
          ? text(`证据已记录（${v.evidenceId}）。`)
          : text(`记录失败：${v?.code ?? 'UNKNOWN'} — ${v?.message ?? ''}`)
      },
    },
    async execute(args, exec) {
      const ready = await prepare(/** @type {any} */ (exec)?.agent?.id)
      if (ready.error) return ready.error

      const input = /** @type {any} */ (args) ?? {}
      const result = await deps.member.recordEvidence(deps.runtime.projection, ready.actor, {
        taskId: input.taskId,
        attemptId: input.attemptId,
        kind: input.kind,
        summary: input.summary,
        ...(typeof input.refPath === 'string' ? { ref: { path: input.refPath, ...(input.refHash ? { hash: input.refHash } : {}) } } : {}),
        ...(Number.isInteger(input.contentBytes) ? { contentBytes: input.contentBytes } : {}),
      })
      if (!result.ok) return failure(result.error.code, result.error.message)
      return { ok: true, evidenceId: result.value.evidenceId ?? null }
    },
  }

  const knowledgeTool = {
    name: 'myteam_knowledge_propose',
    description:
      'Propose a project knowledge entry. A proposal is not adopted until the captain accepts it; ' +
      'adoption needs at least one evidence id. Use this when you learned something the next task should not rediscover.',
    parameters: {
      type: 'object',
      properties: {
        knowledgeId: { type: 'string', description: 'omit to let the plugin mint one' },
        title: { type: 'string' },
        body: { type: 'string' },
        evidenceIds: { type: 'array', items: { type: 'string' } },
        sourceTaskIds: { type: 'array', items: { type: 'string' } },
      },
      required: ['title', 'body'],
    },
    output: {
      schema: { type: 'object', properties: { ok: { type: 'boolean' } } },
      render: (_args, value) => {
        const v = /** @type {any} */ (value)
        return v?.ok
          ? text(`知识提案已记录（${v.knowledgeId}），等队长采纳。`)
          : text(`提案失败：${v?.code ?? 'UNKNOWN'} — ${v?.message ?? ''}`)
      },
    },
    async execute(args, exec) {
      const ready = await prepareProposer(/** @type {any} */ (exec)?.agent?.id)
      if (ready.error) return ready.error
      const input = /** @type {any} */ (args) ?? {}
      const result = await deps.knowledge.proposeKnowledge(deps.runtime.projection, ready.actor, {
        knowledgeId: input.knowledgeId,
        title: input.title,
        body: input.body,
        evidenceIds: input.evidenceIds,
        sourceTaskIds: input.sourceTaskIds,
      })
      if (!result.ok) return failure(result.error.code, result.error.message)
      return { ok: true, knowledgeId: result.value.knowledgeId ?? null }
    },
  }

  const memoryWriteTool = {
    // 名字**不能**和队长工具重名：成员作用域会 `deny` 整个队长清单，
    // 重名等于把成员自己的写入口也摘掉（测试 `the member tools are never in the deny list` 钉住这一点）。
    name: 'myteam_memory_note',
    description:
      'Write one entry to a memory bank you may write to. A team bank only accepts your entries when the captain ' +
      'listed you in its writers; your own member bank is always yours.',
    parameters: {
      type: 'object',
      properties: {
        bankId: { type: 'string' },
        body: { type: 'string', description: 'the lesson, in the form "what happened / what to do next time"' },
        source: { type: 'string', description: 'what this came from, e.g. a task id (hindsight)' },
        entryId: { type: 'string', description: 'omit to let the plugin mint one' },
      },
      required: ['bankId', 'body'],
    },
    output: {
      schema: { type: 'object', properties: { ok: { type: 'boolean' } } },
      render: (_args, value) => {
        const v = /** @type {any} */ (value)
        return v?.ok ? text(`记忆已写入（${v.entryId}）。`) : text(`写入失败：${v?.code ?? 'UNKNOWN'} — ${v?.message ?? ''}`)
      },
    },
    async execute(args, exec) {
      const ready = await prepare(/** @type {any} */ (exec)?.agent?.id)
      if (ready.error) return ready.error
      if (!deps.memory) return failure('STORE_READ_FAILED', 'the memory store is not open, so nothing can be written')
      const input = /** @type {any} */ (args) ?? {}
      const result = await deps.memory.writeEntry({
        id: input.entryId ?? deps.ids.next('entry'),
        bankId: input.bankId,
        body: input.body,
        source: input.source,
        actor: ready.actor,
      })
      if (!result.ok) return failure(result.error.code, result.error.message)
      return { ok: true, entryId: result.value?.id ?? null }
    },
  }

  /**
   * 成员给自己派一个分身（分封制：只对上一级负责，不经过队长）。
   *
   * 三条硬规矩，全都复用领域规则，这里只负责"把会话也建起来"：
   * - 只能切自己的写集（K2，严格子集；等于自己会被 planClone 拒）；
   * - 分身只有一层（K3）：分身自己再调这个工具会被拒；
   * - 每个本体最多 CLONE_FANOUT_LIMIT 个在跑的分身（app 层）。
   */
  const cloneSelfTool = {
    name: 'myteam_clone_self',
    description:
      'Spawn a clone of yourself (same role, a slice of your write set) and give it a job, without the captain. ' +
      'One clone level only; a clone cannot spawn clones. Use it when your own work splits into parallel pieces.',
    parameters: {
      type: 'object',
      properties: {
        prompt: { type: 'string', description: 'the job, self-contained: what to do and what evidence to leave' },
        zones: {
          type: 'array',
          items: { type: 'string' },
          description: 'the zones the clone takes; must be a strict subset of your own write set',
        },
        instanceName: { type: 'string' },
      },
      required: ['prompt', 'zones'],
    },
    output: {
      schema: { type: 'object', properties: { ok: { type: 'boolean' } } },
      render: (_args, value) => {
        const v = /** @type {any} */ (value)
        return v?.ok ? text(`分身已派出：${v.memberId}（会话 ${v.sessionId ?? '未绑定'}）`) : text(`派分身失败：${v?.code ?? 'UNKNOWN'} — ${v?.message ?? ''}`)
      },
    },
    async execute(args, exec) {
      const input = /** @type {any} */ (args) ?? {}
      const sessionId = /** @type {any} */ (exec)?.agent?.id
      const ready = await prepare(sessionId)
      if (ready.error) return ready.error
      const actor = /** @type {any} */ (ready.actor)
      if (typeof input.prompt !== 'string' || input.prompt.trim() === '') {
        return failure('INVALID_PAYLOAD', 'prompt must be a non-empty string: a clone without a job is just a session')
      }
      if (!Array.isArray(input.zones) || input.zones.length === 0) {
        return failure('INVALID_PAYLOAD', 'zones must name the slice of your write set the clone takes (K2)')
      }
      if (!deps.teams?.cloneSelf) return failure('UNSUPPORTED', 'this runtime cannot spawn clones')
      if (!deps.agents?.spawn) return failure('UNSUPPORTED', 'this runtime cannot open a session for the clone')
      if (!deps.rootOf) return failure('NO_WORKSPACE', 'this session has no project root, so zones cannot be resolved')

      const body = /** @type {any} */ (deps.runtime.projection).entities.get(`member__${actor.memberId}`)
      if (!body || body.state !== 'ok') return failure('NOT_FOUND', `member "${actor.memberId}" does not exist or is unreadable`)
      if (body.data.parentId) {
        return failure('CAPABILITY_ESCALATION', 'a clone cannot spawn its own clones (K3: one level only)')
      }

      const root = await deps.rootOf(sessionId)
      const zoneMap = root && deps.runtime.zoneMap ? await deps.runtime.zoneMap(root) : null
      if (!zoneMap?.ok) return failure(zoneMap?.error?.code ?? 'ZONE_UNRESOLVED', zoneMap?.error?.message ?? 'zone map is not readable')

      // 分身的工具面与人设必须和本体一致（K1）：读本体那份角色定义，不要重新挑一个角色。
      let role = null
      try {
        const projectRoles = deps.runtime.rolesFor?.(root) ?? null
        let loaded = projectRoles ? await projectRoles.read(body.data.roleId) : null
        if (loaded && !loaded.ok && loaded.error?.code === 'NOT_FOUND' && deps.globalRoles) loaded = await deps.globalRoles().read(body.data.roleId)
        if (loaded?.ok) {
          role = {
            id: loaded.value.id,
            profile: loaded.value.profile,
            toolPolicy: loaded.value.capability?.toolPolicy ?? { allow: [], deny: [] },
          }
        }
      } catch {
        /* 读不到角色定义不阻断：会话照建，人设注入会走兜底 */
      }

      const cloneSessionId = deps.ids.next('session')
      const spawned = await deps.agents.spawn({
        sessionId: cloneSessionId,
        parentSessionId: sessionId,
        role,
        prompt: input.prompt.trim(),
      })
      if (!spawned.ok) return failure(spawned.error.code, spawned.error.message)

      const result = await deps.teams.cloneSelf(deps.runtime.projection, actor, {
        zoneSubset: input.zones,
        zoneMap: zoneMap.value,
        instanceName: input.instanceName,
        sessionRef: { host: 'dsh', id: cloneSessionId, generation: 1 },
      })
      if (!result.ok) {
        // 事件写不进去就别留一个没人认领的会话
        try {
          await deps.agents.release?.(cloneSessionId)
        } catch {
          /* 释放失败不改变结论 */
        }
        return failure(result.error.code, result.error.message)
      }
      return { ok: true, memberId: result.value.memberId, sessionId: cloneSessionId }
    },
  }

  /**
   * 看自己**直属子成员**交上来的汇报（分封制：只对上一级负责）。
   * 只读——看完之后由父成员自己决定怎么向上汇总，不把子成员的每条消息原样转发给队长。
   */
  const collectReportsTool = {
    name: 'myteam_collect_reports',
    description:
      'Read the pending reports from the clones you spawned (direct children only). Read-only: you decide what to ' +
      'summarise upward; the captain does not see their raw reports.',
    parameters: { type: 'object', properties: {} },
    output: {
      schema: { type: 'object', properties: { ok: { type: 'boolean' } } },
      render: (_args, value) => {
        const v = /** @type {any} */ (value)
        if (!v?.ok) return text(`读取失败：${v?.code ?? 'UNKNOWN'} — ${v?.message ?? ''}`)
        if (!v.reports || v.reports.length === 0) return text('没有直属子成员的待处理汇报。')
        return text(v.reports.map((item) => `${item.fromMemberId} · ${item.kind}：${item.note ?? ''}`).join('\n'))
      },
    },
    async execute(_args, exec) {
      const ready = await prepare(/** @type {any} */ (exec)?.agent?.id)
      if (ready.error) return ready.error
      const actor = /** @type {any} */ (ready.actor)
      const reports = directChildReports(deps.runtime.projection, actor.memberId)
      return { ok: true, reports }
    },
  }

  return [reportTool, evidenceTool, knowledgeTool, memoryWriteTool, cloneSelfTool, collectReportsTool]
}

/**
 * 队长工具的名字，**单一来源**。
 *
 * 为什么单独列出来：成员的 `setup` 要在自己的作用域里 `deny` 掉这批名字，
 * 而那时队长工具可能还没构造出来（构造它需要 `agents`，而 `agents` 需要 `setup`——循环）。
 * 所以名字放在这里，`createCaptainTools` 里的每个定义也必须在表里出现，
 * 测试会钉住"两边完全一致"，防止有人加了第八个工具却忘了加进清单。
 */
export const CAPTAIN_TOOL_NAMES = Object.freeze([
  'myteam_init',
      'myteam_create_team',
  'myteam_appoint',
      'myteam_pause',
      'myteam_resume',
      'myteam_release',
      'myteam_archive',
  'myteam_task_create',
  'myteam_task_dep',
      'myteam_task_assign',
      'myteam_task_cancel',
      'myteam_task_archive',
      'myteam_task_revoke',
  'myteam_drain',
  'myteam_review',
  'myteam_complete',
  'myteam_interrupt',
  'myteam_effect_request',
      'myteam_effect_settle',
      'myteam_memory_open',
  'myteam_memory_write',
  'myteam_memory_archive',
  'myteam_run_create',
  'myteam_run_update',
  'myteam_run_cancel',
  'myteam_run_complete',
  'myteam_knowledge_adopt',
  'myteam_knowledge_reject',
  'myteam_knowledge_revise',
  'myteam_knowledge_supersede',
])

/**
 * 成员工具的名字（与 `createMemberTools` 的输出一致）。
 *
 * 用途：成员被创建时按角色 `toolPolicy.allow` 收窄工具面——角色只声明"它允许什么"，
 * 而成员**永远**得留着这三个，否则它没法回报、没法记证据，任务也永远完不成。
 */
export const MEMBER_TOOL_NAMES = Object.freeze([
  'myteam_report',
  'myteam_evidence',
  'myteam_knowledge_propose',
  'myteam_memory_note',
  // 成员给自己派分身（分封制）：名字不能和队长工具重名，否则成员作用域的 deny 会把它摘掉
  'myteam_clone_self',
  'myteam_collect_reports',
])

/**
 * 队长工具（F2–F14 的入口）。
 *
 * 与成员工具同构：刷新投影 → 解析主体 → 断言是队长 → 调用例 → 返回结构化结果。
 * 差别只有两条：
 *
 * 1. **`zoneMap` 来自 `project.json`，每次现读**（`runtime.zoneMap()`）。它是文件、可能被人改过，
 *    缓存住就等于让"谁能改哪片文件"与人手里的文件漂移；
 * 2. **`fromSeq` 由调用方提供**（`seqOf(会话 id)`）。它是 T9 越界核对的区间起点，
 *    这一层不替它猜——没有就明确失败。
 *
 * `myteam_complete` 在没有 `ChangeLog` 时会失败（`scopeOk` 缺）。**这是对的**：
 * 完成需要越界核对，而核对的结论不能由调用方声明。
 *
 * @param {{
 *   runtime: { refresh: () => Promise<any>, projection: any, zoneMap: (root: string) => Promise<any>, rolesFor: (root: string) => any },
 *   teams: { createTeam: Function, appointMember: Function, releaseMember: Function, cloneMember: Function },
 *   tasks: { createTask: Function, addDependency: Function, assignTask: Function, drain: Function, review: Function, completeTask: Function },
 *   runs: { createRun: Function, updateRun: Function, cancelRun: Function, completeRun: Function },
 *   knowledge: { adoptKnowledge: Function, rejectKnowledge: Function, reviseKnowledge: Function, supersedeKnowledge: Function },
 *   seqOf: (sessionId: string) => Promise<number>,
 *   rootOf: (sessionId: string) => Promise<string | null>,
 *   globalRoles?: () => any,
 *   agents?: { spawn: (spec: object) => Promise<any>, release: Function },
 *   ids?: { next: (kind: string) => string },
 * }} deps
 */
export function createCaptainTools(deps) {
  async function prepare(sessionId, { allowMember = false, bootstrap = false } = {}) {
    const refreshed = await deps.runtime.refresh()
    if (!refreshed?.ok) {
      return { error: failure(refreshed?.error?.code ?? 'STORE_READ_FAILED', refreshed?.error?.message ?? 'cannot refresh the projection') }
    }

    // **建队是自举动作**：团队还不存在时，没有任何会话能解析成"队长"——
    // 而建队这个动作本身就是产生队长的那个动作。所以它不要求先有身份，
    // 只要求"有一个会话"，身份由它自己建立（actor 就是那个会话）。
    if (bootstrap) {
      if (typeof sessionId !== 'string' || sessionId === '') {
        return { error: failure('NO_BINDING', 'creating a team needs a session to attribute it to') }
      }
      return { actor: { kind: 'captain', teamId: '', session: { host: 'dsh', id: sessionId }, generation: 1 } }
    }

    const actor = resolvePrincipal(deps.runtime.projection, sessionId ?? null)
    if (!actor) {
      return { error: failure('NO_BINDING', 'this session is not a MyTeam principal; only a captain or a member can use these tools') }
    }
    if (!allowMember && actor.kind !== 'captain') {
      return { error: failure('FORBIDDEN', 'only the captain does this; members report with myteam_report') }
    }
    return { actor }
  }

  /**
   * @param {object} spec
   * @param {string} spec.name
   * @param {string} spec.description
   * @param {object} spec.parameters
   * @param {(args: any, actor: any) => Promise<any>} spec.run
   * @param {{ allowMember?: boolean }} [spec.options]
   */
  function build(spec) {
    return {
      name: spec.name,
      description: spec.description,
      parameters: spec.parameters,
      output: {
        schema: { type: 'object', properties: { ok: { type: 'boolean' } } },
        render: (_args, value) => {
          const v = /** @type {any} */ (value)
          if (v?.ok) return text(v.message ?? '完成。')
          return text(`${spec.name} 失败：${v?.code ?? 'UNKNOWN'} — ${v?.message ?? ''}`)
        },
      },
      async execute(args, exec) {
        const sessionId = /** @type {any} */ (exec)?.agent?.id
        const ready = await prepare(sessionId, spec.options)
        if (ready.error) return ready.error
        try {
          const result = await spec.run(/** @type {any} */ (args) ?? {}, ready.actor, sessionId)
          if (result?.ok === false) return failure(result.code, result.message)
          return result
        } catch (cause) {
          // 适配层抛出来的（读文件失败等）也要变成值，不让它穿到 runner 去
          return failure('INTERNAL', cause instanceof Error ? cause.message : String(cause))
        }
      },
    }
  }

  const teamIdParam = { type: 'string', description: 'the team id; omit to let the plugin mint one' }

  return [
    build({
      name: 'myteam_init',
      description:
        'Initialize project.json in this workspace (projectId, name, zone map). Safe to call again: ' +
        'it reports created=false and never overwrites an existing project.',
      // 同建队：初始化发生在任何身份存在之前
      options: { bootstrap: true },
      parameters: {
        type: 'object',
        properties: {
          projectId: { type: 'string', description: 'kebab-case; defaults to the workspace folder name' },
          name: { type: 'string', description: 'human name; defaults to projectId' },
          zones: {
            type: 'object',
            additionalProperties: { type: 'array', items: { type: 'string' } },
            description: 'zone name → glob patterns, e.g. {"app": ["app/**"], "docs": ["docs/**"]}',
          },
        },
        required: [],
      },
      async run(args, actor, sessionId) {
        if (typeof sessionId !== 'string' || sessionId === '') {
          return failure('NO_BINDING', 'initializing a project needs a session to attribute it to')
        }
        const root = await deps.rootOf(sessionId)
        if (!root) {
          return failure('PROJECT_NOT_INITIALIZED', 'this session has no working directory, so project.json has no place to live')
        }
        const definitions = deps.runtime.definitionsFor(root)
        if (!definitions) {
          return failure('PROJECT_NOT_INITIALIZED', `no definition store is available under ${root}`)
        }
        const fallbackId = String(root)
          .split(/[\\/]/)
          .filter(Boolean)
          .pop()
        const projectId = args.projectId ?? String(fallbackId ?? 'myteam').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '')
        const opened = await openProject(definitions, {
          projectId,
          name: args.name ?? projectId,
          zones: args.zones ?? DEFAULT_ZONES,
        })
        if (!opened.ok) return failure(opened.error.code, opened.error.message)
        return {
          ok: true,
          created: opened.value.created,
          projectId: opened.value.project.projectId,
          message: opened.value.created
            ? `项目已初始化：${opened.value.project.projectId}（${Object.keys(opened.value.project.zones.zones).length} 个 zone）`
            : `项目已存在：${opened.value.project.projectId}（没有覆盖）`,
        }
      },
    }),

    build({
      name: 'myteam_create_team',
      description: 'Create a team. You become its captain, and the team starts with no members.',
      // 见 prepare 的 bootstrap：建队不需要先有身份
      options: { bootstrap: true },
      parameters: {
        type: 'object',
        properties: {
          teamId: teamIdParam,
          name: { type: 'string', description: 'a short human name for the team' },
          goal: { type: 'string', description: 'what this team is for, in one sentence' },
        },
        required: ['name', 'goal'],
      },
      async run(args, actor, sessionId) {
        const result = await deps.teams.createTeam(deps.runtime.projection, actor, {
          teamId: args.teamId,
          name: args.name,
          goal: args.goal,
          // 队长就是按这个会话认出来的，不需要调用方声明
          captainSession: actor.session,
        })
        if (!result.ok) return { ok: false, code: result.error.code, message: result.error.message }
        return { ok: true, teamId: result.value.event.entity.id, message: `队伍已建：${result.value.event.entity.id}` }
      },
    }),

    build({
      name: 'myteam_appoint',
      description:
        'Appoint a member from a role definition. The new member may not share files with any active member, ' +
        'so pass a zone subset when the role covers more than one area.',
      parameters: {
        type: 'object',
        properties: {
          teamId: { type: 'string' },
          roleId: { type: 'string', description: 'a role id from the project roles directory' },
          zoneSubset: { type: 'array', items: { type: 'string' }, description: 'the zones this instance takes; omit only if the role declares one' },
          readZones: {
            type: 'array',
            items: { type: 'string' },
            description: 'the zones this member may read; omit for unrestricted ("*"), the captain assigns this boundary',
          },
          instanceName: { type: 'string' },
          memberId: teamIdParam,
        },
        required: ['teamId', 'roleId'],
      },
      async run(args, actor, sessionId) {
        const root = await deps.rootOf(sessionId)
        if (!root) {
          return { ok: false, code: 'PROJECT_NOT_INITIALIZED', message: 'this session has no working directory, so project.json cannot be located' }
        }
        const zones = await deps.runtime.zoneMap(root)
        if (!zones.ok) return { ok: false, code: zones.error.code, message: zones.error.message }

        // 聘任要带上**真会话**，否则这个成员没法接活（分配时会被"没有会话"拦住）。
        // 成员的工具面与人设来自**角色定义**，不是来自一个专属预设：
        // 聘任时把角色的 profile / toolPolicy 读出来，交给创建钩子注入。
        const roles = deps.runtime.rolesFor(root)
        let loadedRole = roles ? await roles.read(args.roleId) : null
        // TM1：角色可以从**本项目 / 全局库**解析。项目里没有就回退到全局库（内置角色就在那里）。
        if (loadedRole && !loadedRole.ok && loadedRole.error.code === 'NOT_FOUND' && deps.globalRoles) {
          const globalRoles = deps.globalRoles()
          if (globalRoles) loadedRole = await globalRoles.read(args.roleId)
        }
        if (loadedRole && !loadedRole.ok) {
          return { ok: false, code: loadedRole.error.code, message: loadedRole.error.message }
        }
        const role = loadedRole?.ok
          ? {
              id: loadedRole.value.id,
              profile: loadedRole.value.profile,
              toolPolicy: loadedRole.value.capability?.toolPolicy ?? { allow: [], deny: [] },
            }
          : null

        // 没有 Agents 端口时仍然允许聘任，但要在返回里说清楚——**不能让人以为成员能干活了**。
        let sessionRef = null
        if (deps.agents && deps.ids) {
          const spawned = await deps.agents.spawn({
            sessionId: deps.ids.next('session'),
            parentSessionId: sessionId,
            role,
          })
          if (!spawned.ok) return { ok: false, code: spawned.error.code, message: spawned.error.message }
          sessionRef = spawned.value.session
        }

        const result = await deps.teams.appointMember(deps.runtime.projection, actor, {
          teamId: args.teamId,
          roleId: args.roleId,
          role: loadedRole?.ok ? loadedRole.value : undefined,
          zoneSubset: args.zoneSubset,
          readZones: args.readZones,
          instanceName: args.instanceName,
          memberId: args.memberId,
          zoneMap: zones.value,
          // 角色库也是**按根**的：同一个进程里不同会话可能在不同项目
          roles,
          sessionRef,
        })
        if (!result.ok) return { ok: false, code: result.error.code, message: result.error.message }
        return {
          ok: true,
          memberId: result.value.event.entity.id,
          hasSession: Boolean(sessionRef),
          sessionId: sessionRef?.id ?? null,
          message: sessionRef
            ? `成员已聘任：${result.value.event.entity.id}（会话 ${sessionRef.id}）`
            : `成员已聘任：${result.value.event.entity.id}，但**没有会话**——他接不了活（Agents 未接线）`,
        }
      },
    }),

    build({
      name: 'myteam_pause',
      description:
        'Pause a member: it keeps its seat and write set, but assignment refuses new work until resumed. ' +
        'Refused while the member still has a live attempt — interrupt it first.',
      parameters: { type: 'object', properties: { memberId: { type: 'string' } }, required: ['memberId'] },
      async run(args, actor) {
        const result = await deps.teams.changeMemberStatus(
          deps.runtime.projection,
          actor,
          { memberId: args.memberId },
          'member.paused',
          'paused',
        )
        if (!result.ok) return failure(result.error.code, result.error.message)
        return { ok: true, memberId: args.memberId, message: `成员已暂停：${args.memberId}（新活不会再派给它）` }
      },
    }),

    build({
      name: 'myteam_resume',
      description: 'Resume a paused member so it can take new work again.',
      parameters: { type: 'object', properties: { memberId: { type: 'string' } }, required: ['memberId'] },
      async run(args, actor) {
        const result = await deps.teams.changeMemberStatus(
          deps.runtime.projection,
          actor,
          { memberId: args.memberId },
          'member.resumed',
          'active',
        )
        if (!result.ok) return failure(result.error.code, result.error.message)
        return { ok: true, memberId: args.memberId, message: `成员已恢复：${args.memberId}` }
      },
    }),

    build({
      name: 'myteam_release',
      description:
        'Release a member: it stops taking work and leaves the roster (status released). ' +
        'Refused while it still holds a live attempt or live clones.',
      parameters: { type: 'object', properties: { memberId: { type: 'string' } }, required: ['memberId'] },
      async run(args, actor) {
        const record = deps.runtime.projection.entities.get(`member__${args.memberId}`)
        if (!record || record.state !== 'ok') {
          return failure('NOT_FOUND', `member "${args.memberId}" does not exist or is unreadable`)
        }
        const result = await deps.teams.releaseMember(deps.runtime.projection, actor, {
          teamId: record.data.teamId,
          memberId: args.memberId,
        })
        if (!result.ok) return failure(result.error.code, result.error.message)
        return { ok: true, memberId: args.memberId, message: `成员已释放：${args.memberId}` }
      },
    }),

    build({
      name: 'myteam_archive',
      description: 'Archive a released member. Only a released member can be archived; the record stays readable.',
      parameters: { type: 'object', properties: { memberId: { type: 'string' } }, required: ['memberId'] },
      async run(args, actor) {
        const result = await deps.teams.changeMemberStatus(
          deps.runtime.projection,
          actor,
          { memberId: args.memberId },
          'member.archived',
          'archived',
        )
        if (!result.ok) return failure(result.error.code, result.error.message)
        return { ok: true, memberId: args.memberId, message: `成员已归档：${args.memberId}` }
      },
    }),

    build({
      name: 'myteam_task_create',
      description: 'Create a task with acceptance criteria. It starts as planned and is not assigned to anyone.',
      parameters: {
        type: 'object',
        properties: {
          taskId: { type: 'string', description: 'omit to let the plugin mint one' },
          title: { type: 'string' },
          acceptance: { type: 'array', items: { type: 'string' }, description: 'each item is something a reviewer can check; at least one is required' },
          priority: { type: 'integer', enum: [0, 1, 2] },
          zone: { type: 'string', description: 'the zone this task touches; a member may only take it if their write set covers it' },
          deps: { type: 'array', items: { type: 'string' } },
        },
        required: ['title', 'acceptance'],
      },
      async run(args, actor, sessionId) {
        const root = await deps.rootOf(sessionId)
        if (!root) {
          return { ok: false, code: 'PROJECT_NOT_INITIALIZED', message: 'this session has no working directory, so project.json cannot be located' }
        }
        const zones = await deps.runtime.zoneMap(root)
        if (!zones.ok) return { ok: false, code: zones.error.code, message: zones.error.message }
        const result = await deps.tasks.createTask(deps.runtime.projection, actor, { ...args, zoneMap: zones.value })
        if (!result.ok) return { ok: false, code: result.error.code, message: result.error.message }
        return { ok: true, taskId: result.value.taskId, message: `任务已建：${result.value.taskId}` }
      },
    }),

    build({
      name: 'myteam_task_revoke',
      description:
        'Revoke the live attempt of a running task and put it back to planned. ' +
        'interrupt only stops the session; this is what actually closes the attempt so the task can be cancelled, ' +
        'reassigned, or its member released.',
      parameters: {
        type: 'object',
        properties: {
          taskId: { type: 'string' },
          reason: { type: 'string', description: 'why the attempt is being revoked; recorded for audit' },
        },
        required: ['taskId'],
      },
      async run(args, actor) {
        const record = deps.runtime.projection.entities.get(`task__${args.taskId}`)
        if (!record || record.state !== 'ok') {
          return failure('NOT_FOUND', `task "${args.taskId}" does not exist or is unreadable`)
        }
        const live = (record.data.attempts ?? []).find((/** @type {any} */ attempt) => attempt.outcome === undefined)
        if (!live) return failure('ATTEMPT_STALE', `task "${args.taskId}" has no live attempt to revoke`)
        if (!live.sessionId) return failure('ATTEMPT_STALE', `attempt "${live.id}" has no session, so toSeq cannot be read`)

        let toSeq
        try {
          toSeq = await deps.seqOf(live.sessionId)
        } catch (cause) {
          return failure(
            'INTERNAL',
            `member session "${live.sessionId}" seq cannot be read, so the attempt has no end window: ${
              cause instanceof Error ? cause.message : String(cause)
            }`,
          )
        }

        const result = await deps.tasks.revokeTask(deps.runtime.projection, actor, {
          taskId: args.taskId,
          attemptId: live.id,
          toSeq: typeof toSeq === 'object' && toSeq !== null && 'seq' in toSeq ? toSeq.seq : toSeq,
          reason: args.reason,
        })
        if (!result.ok) return failure(result.error.code, result.error.message)
        return { ok: true, taskId: args.taskId, message: `已撤销尝试：${args.taskId}（任务退回可开工）` }
      },
    }),

    build({
      name: 'myteam_task_cancel',
      description:
        'Cancel a task that is not done and has no live attempt. Downstream tasks are NOT released (T6): ' +
        'they keep waiting for a prerequisite that will never finish, which is exactly what the board shows.',
      parameters: {
        type: 'object',
        properties: {
          taskId: { type: 'string' },
          reason: { type: 'string', description: 'why it is cancelled; recorded for audit' },
        },
        required: ['taskId'],
      },
      async run(args, actor) {
        const result = await deps.tasks.cancelTask(deps.runtime.projection, actor, {
          taskId: args.taskId,
          reason: args.reason,
        })
        if (!result.ok) return failure(result.error.code, result.error.message)
        return { ok: true, taskId: args.taskId, message: `任务已取消：${args.taskId}` }
      },
    }),

    build({
      name: 'myteam_task_archive',
      description:
        'Archive a done task so the default board stops listing it. The status stays done; ' +
        'Run completion and dependency readiness still see it as finished.',
      parameters: { type: 'object', properties: { taskId: { type: 'string' } }, required: ['taskId'] },
      async run(args, actor) {
        const result = await deps.tasks.archiveTask(deps.runtime.projection, actor, { taskId: args.taskId })
        if (!result.ok) return failure(result.error.code, result.error.message)
        return { ok: true, taskId: args.taskId, message: `任务已归档：${args.taskId}（状态仍是 done，只是默认看板不列它）` }
      },
    }),

    build({
      name: 'myteam_task_dep',
      description:
        'Add or remove a dependency between two tasks. Adding is refused when it would create a cycle (T1); ' +
        'removing is refused on a done task.',
      parameters: {
        type: 'object',
        properties: {
          taskId: { type: 'string' },
          dep: { type: 'string', description: 'the prerequisite task id' },
          action: { type: 'string', enum: ['add', 'remove'] },
        },
        required: ['taskId', 'dep', 'action'],
      },
      async run(args, actor) {
        if (args.taskId === args.dep) {
          return failure('INVALID_PAYLOAD', 'a task cannot depend on itself')
        }
        const result =
          args.action === 'remove'
            ? await deps.tasks.removeDependency(deps.runtime.projection, actor, { taskId: args.taskId, dep: args.dep })
            : await deps.tasks.addDependency(deps.runtime.projection, actor, { taskId: args.taskId, dep: args.dep })
        if (!result.ok) return failure(result.error.code, result.error.message)
        if (args.action === 'add' && result.value?.changed === false) {
          return { ok: true, changed: false, message: `依赖已存在：${args.taskId} → ${args.dep}（没有写第二条事件）` }
        }
        return {
          ok: true,
          changed: true,
          message:
            args.action === 'remove'
              ? `依赖已移除：${args.taskId} → ${args.dep}`
              : `依赖已加上：${args.taskId} → ${args.dep}`,
        }
      },
    }),

    build({
      name: 'myteam_task_assign',
      description:
        'Assign a planned task to a member. The task starts running with an attempt; the member must be told its attempt id.',
      parameters: {
        type: 'object',
        properties: { taskId: { type: 'string' }, memberId: { type: 'string' } },
        required: ['taskId', 'memberId'],
      },
      async run(args, actor, sessionId) {
        const root = await deps.rootOf(sessionId)
        if (!root) {
          return { ok: false, code: 'PROJECT_NOT_INITIALIZED', message: 'this session has no working directory, so project.json cannot be located' }
        }
        const zones = await deps.runtime.zoneMap(root)
        if (!zones.ok) return { ok: false, code: zones.error.code, message: zones.error.message }

        const member = deps.runtime.projection.entities.get(`member__${args.memberId}`)
        if (!member || member.state !== 'ok') {
          return { ok: false, code: 'NOT_FOUND', message: `member "${args.memberId}" does not exist` }
        }
        let memberSessionId = member.data?.sessionRef?.id
        if (typeof memberSessionId !== 'string') {
          return { ok: false, code: 'NOT_FOUND', message: `member "${args.memberId}" has no session, so there is nothing to run the task in` }
        }

        // 冷成员：`spawn` provider 不能冷续（台账 §3.62），会话卸载后 sendMessage 恒 NOT_RESUMABLE。
        // 派活前先确认它还活着；死了就现场 spawn 一个同角色会话，写 member.rebound 换绑过去，
        // **再** assign——attempt 的 sessionId 因此落在新会话上，drain 的结束窗口才读得到。
        let reboundNote = null
        if (deps.agents && deps.ids && typeof deps.agents.isLive === 'function') {
          const alive = await deps.agents.isLive({ host: 'dsh', id: memberSessionId })
          if (alive.ok && alive.value.live === false) {
            const roles = deps.runtime.rolesFor(root)
            let loadedRole = roles ? await roles.read(member.data.roleId) : null
            // 内置角色在全局库：与 myteam_appoint 同一条回退（TM1）
            if (loadedRole && !loadedRole.ok && loadedRole.error.code === 'NOT_FOUND' && deps.globalRoles) {
              const globalRoles = deps.globalRoles()
              if (globalRoles) loadedRole = await globalRoles.read(member.data.roleId)
            }
            if (loadedRole && !loadedRole.ok) {
              return { ok: false, code: loadedRole.error.code, message: loadedRole.error.message }
            }
            const role = loadedRole?.ok
              ? {
                  id: loadedRole.value.id,
                  profile: loadedRole.value.profile,
                  toolPolicy: loadedRole.value.capability?.toolPolicy ?? { allow: [], deny: [] },
                }
              : null
            const spawned = await deps.agents.spawn({
              sessionId: deps.ids.next('session'),
              parentSessionId: sessionId,
              role,
            })
            if (!spawned.ok) {
              return {
                ok: false,
                code: 'DELIVERY_FAILED',
                message:
                  `member "${args.memberId}" session "${memberSessionId}" is not live, and the spawn provider ` +
                  `cannot cold-resume it; restarting the member failed too: ${spawned.error.message}`,
              }
            }
            const rebound = await deps.teams.rebindSession(deps.runtime.projection, actor, {
              teamId: member.data.teamId,
              memberId: args.memberId,
              sessionRef: spawned.value.session,
            })
            if (!rebound.ok) return { ok: false, code: rebound.error.code, message: rebound.error.message }
            await deps.runtime.refresh()
            memberSessionId = spawned.value.session.id
            reboundNote = `成员会话已换绑：${memberSessionId}（generation ${rebound.value.sessionRef.generation}）`
          }
        }

// 成员空闲时会话会被卸载，`sessions.get(id)` 就读不到——而 `fromSeq` 必须在这个会话里拿。
        // `seqOf` 自己会先 `ensureLoaded`（resume 加载，不启动回合）；仍然读不到就**如实失败**，
        // 不能兜底成 0：那会把成员的整段历史当成一次改动，越界核对会误报。
        /** @type {number} */
        let fromSeq
        try {
          fromSeq = await deps.seqOf(memberSessionId)
        } catch (cause) {
          return {
            ok: false,
            code: 'INTERNAL',
            message: `member "${args.memberId}" session seq cannot be read, so the attempt would have no write window: ${
              cause instanceof Error ? cause.message : String(cause)
            }`,
          }
        }
        const result = await deps.tasks.assignTask(deps.runtime.projection, actor, {
          taskId: args.taskId,
          memberId: args.memberId,
          fromSeq,
          zoneMap: zones.value,
        })
        if (!result.ok) return { ok: false, code: result.error.code, message: result.error.message }

        // 派了活还要**告诉那个会话**，否则成员永远不会开始——它不会自己去轮询投影。
        // 送不到不是"派活失败"：attempt 已经落盘了，说失败会招来一次重复分配。所以 ok:true + 明写没送到。
        // 工作单要说清楚范围。zone 属于**任务**，不是分配参数——从投影里读，
        // 问调用方要等于让它有机会说错。
        const zone = deps.runtime.projection.entities.get(`task__${args.taskId}`)?.data?.zone ?? null
        // 派活时把**团队经验**一并带上（hindsight：别让下一个人再踩一遍）。
        // 记忆读不到不影响派活——经验是加分项，不是派活的前置条件。
        /** @type {string[]} */
        let memoryLines = []
        if (deps.memory && typeof deps.memory.listBanks === 'function') {
          try {
            const banks = await deps.memory.listBanks()
            if (banks?.ok) {
              const teamId = member.data?.teamId
              const teamBanks = banks.value.filter(
                (bank) => bank.scope === 'team' && bank.teamId === teamId && bank.archivedAt === undefined,
              )
              /** @type {any[]} */
              const collected = []
              for (const bank of teamBanks) {
                const list = await deps.memory.listEntries(bank.id)
                if (list?.ok) collected.push(...list.value)
              }
              collected.sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0))
              memoryLines = collected
                .slice(0, 5)
                .map((entry) => `- ${String(entry.body ?? '').replace(/\s+/g, ' ').trim().slice(0, 200)}`)
                .filter((line) => line !== '-')
            }
          } catch {
            memoryLines = []
          }
        }

        const workOrder = [
          `你是这次任务的成员，任务 ${args.taskId}（attempt ${result.value.attemptId}）现在归你。`,
          `改动范围：${zone ?? '（未指定 zone）'}`,
          '进度、问题、以及最终提交都用 myteam_report（kind=progress / question / submit）。',
          '做完之前用 myteam_evidence 记一条证据，没有证据的任务不能被完成。',
          ...(memoryLines.length > 0 ? ['', '团队经验（hindsight，开工前先看）：', ...memoryLines] : []),
        ].join('\n')

        let delivery = { delivered: false, message: 'Agents.deliver is not wired, so the member was not told' }
        if (deps.agents && typeof deps.agents.deliver === 'function') {
          const sent = await deps.agents.deliver({ from: sessionId, to: memberSessionId, text: workOrder })
          delivery = sent.ok ? { delivered: true, messageId: sent.value.messageId } : { delivered: false, message: sent.error.message }
        }

        // 送不到就**当场撤销那一次尝试**，不让任务卡在 running：
        // `task.assigned` 已经落盘了，但没人收到工作单，这个 attempt 永远不会交卷。
        // 之前的做法是 ok:true + 一句"没送到"——结果 cancel / release 全被 MEMBER_BUSY 挡住，
        // 人只能手动 revoke。补偿是第二条事件，但它属于**失败回滚**，不是第二个业务动作。
        if (!delivery.delivered) {
          // `assignTask` 刚写过一条事件；工具手里的 projection 可能还是旧的那份，
          // 先 refresh 再撤销，否则 revoke 会看到"没有活跃 attempt"。
          await deps.runtime.refresh()
          const rolled = await deps.tasks.revokeTask(deps.runtime.projection, actor, {
            taskId: args.taskId,
            attemptId: result.value.attemptId,
            toSeq: fromSeq,
            reason: 'work order could not be delivered to the member session',
          })
          if (rolled.ok) await deps.runtime.refresh()
          return failure(
            'DELIVERY_FAILED',
            `task "${args.taskId}" was assigned then revoked: ${delivery.message}. ` +
              (rolled.ok
                ? 'The task is back to planned and nothing is stuck; fix delivery, then assign again.'
                : `Revoking it also failed (${rolled.error.code}: ${rolled.error.message}); run myteam_task_revoke.`),
          )
        }

        return {
          ok: true,
          attemptId: result.value.attemptId,
          delivered: true,
          rebound: reboundNote !== null,
          message:
            `已派给 ${args.memberId}，attempt ${result.value.attemptId}；工作单已送达成员会话` +
            (reboundNote ? `；${reboundNote}` : ''),
        }
      },
    }),

    build({
      name: 'myteam_drain',
      description:
        'Consume the member command queue before your next action. One command becomes one event; ' +
        'a submit turns into task.submitted, the others become applied or rejected.',
      parameters: {
        type: 'object',
        properties: {
          includeDescendants: {
            type: 'boolean',
            description: 'also consume reports from grandchildren (default false: those belong to the member that spawned them)',
          },
        },
      },
      async run(args, actor, sessionId) {
        // 分封制：默认只收**直属成员**的汇报；孙辈的汇报属于派它的那个成员（myteam_collect_reports）。
        /** @type {Set<string> | null} */
        let memberIds = null
        if (args?.includeDescendants !== true) {
          memberIds = new Set()
          for (const [key, record] of deps.runtime.projection.entities) {
            if (!key.startsWith('member__') || record.state !== 'ok') continue
            if (record.data.parentId === null || record.data.parentId === undefined) memberIds.add(record.id)
          }
        }
        const queue = filterByReporter(pendingCommands(deps.runtime.projection), memberIds)

        // `drain` 的 `toSeqOf` 是**同步**的（它在逐条决策里被调用），而读会话 seq 是异步的。
        // 所以先把要提交的那几条命令涉及的会话 seq 一次性查出来，再交给 drain。
        const seqs = new Map()
        for (const command of queue) {
          if (command.data.kind !== 'submit') continue
          const task = deps.runtime.projection.entities.get(`task__${command.data.taskId}`)
          const attempt = (task?.data?.attempts ?? []).find((item) => item.id === command.data.attemptId)
          const sessionId = attempt?.sessionId
          if (typeof sessionId !== 'string' || seqs.has(sessionId)) continue
          seqs.set(sessionId, await deps.seqOf(sessionId))
        }

        const result = await deps.tasks.drain(deps.runtime.projection, actor, {
          toSeqOf: (attempt) => seqs.get(attempt?.sessionId) ?? null,
          memberIds,
        })
        if (!result.ok) return { ok: false, code: result.error.code, message: result.error.message }
        const drained = result.value.drained ?? []
        return {
          ok: true,
          drained,
          message: drained.length === 0 ? '队列是空的。' : `已处理 ${drained.length} 条：${drained.map((item) => `${item.commandId}=${item.action}`).join(', ')}`,
        }
      },
    }),

    build({
      name: 'myteam_review',
      description: 'Judge a submitted attempt. A pass leaves the task at the gate; a fail returns it to the pool.',
      parameters: {
        type: 'object',
        properties: {
          taskId: { type: 'string' },
          attemptId: { type: 'string' },
          outcome: { type: 'string', enum: ['pass', 'fail', 'blocked'] },
          note: { type: 'string', description: 'why; a fail without a reason leaves the member guessing' },
        },
        required: ['taskId', 'attemptId', 'outcome', 'note'],
      },
      async run(args, actor, sessionId) {
        const result = await deps.tasks.review(deps.runtime.projection, actor, args)
        if (!result.ok) return { ok: false, code: result.error.code, message: result.error.message }
        return { ok: true, message: `已裁决：${args.outcome}` }
      },
    }),

    build({
      name: 'myteam_complete',
      description:
        'Complete a reviewed task. Refused when there is no pass verdict, no evidence, or an out-of-scope write.',
      parameters: {
        type: 'object',
        properties: {
          taskId: { type: 'string' },
          attemptId: { type: 'string' },
          lesson: {
            type: 'string',
            description:
              'what the team should remember next time (hindsight). Written into the team memory bank, ' +
              'tagged with this task as its source. Optional: completing never depends on it.',
          },
          memoryBankId: {
            type: 'string',
            description: 'which bank the lesson goes into; defaults to the team\'s first non-archived team bank',
          },
        },
        required: ['taskId', 'attemptId'],
      },
      async run(args, actor, sessionId) {
        const result = await deps.tasks.completeTask(deps.runtime.projection, actor, args)
        if (!result.ok) return { ok: false, code: result.error.code, message: result.error.message }

        // 任务完成时顺手记一条经验（hindsight）。**失败不影响完成**：完成是事实，经验是加分项。
        const lesson = typeof args.lesson === 'string' ? args.lesson.trim() : ''
        if (lesson === '') return { ok: true, message: '任务已完成' }
        if (!deps.memory || typeof deps.memory.writeEntry !== 'function') {
          return { ok: true, message: '任务已完成（经验未保存：记忆存储未打开）' }
        }

        try {
          let bankId = typeof args.memoryBankId === 'string' && args.memoryBankId !== '' ? args.memoryBankId : null
          if (bankId === null) {
            const banks = await deps.memory.listBanks()
            const teamBanks = banks?.ok
              ? banks.value.filter((bank) => bank.scope === 'team' && bank.teamId === actor.teamId && bank.archivedAt === undefined)
              : []
            if (teamBanks.length > 0) {
              bankId = teamBanks[0].id
            } else {
              const opened = await deps.memory.openBank({
                id: deps.ids.next('bank'),
                scope: 'team',
                teamId: actor.teamId,
                ownerId: actor.teamId,
                writers: [],
                actor,
              })
              bankId = opened.ok ? opened.value.id : null
            }
          }
          if (bankId === null) return { ok: true, message: '任务已完成（经验未保存：没有可用的记忆库）' }

          const written = await deps.memory.writeEntry({
            id: deps.ids.next('entry'),
            bankId,
            body: lesson,
            source: args.taskId,
            actor,
          })
          return written.ok
            ? { ok: true, lessonEntryId: written.value?.id ?? null, message: `任务已完成；经验已记入 ${bankId}` }
            : { ok: true, message: `任务已完成（经验未保存：${written.error.message}）` }
        } catch (cause) {
          return { ok: true, message: `任务已完成（经验未保存：${cause instanceof Error ? cause.message : String(cause)}）` }
        }
      },
    }),

    build({
      name: 'myteam_interrupt',
      description:
        'Stop a member agent that is running right now. Use it when the member is stuck, went out of scope, ' +
        'or the captain decided to cancel its current turn; the reason is recorded for audit.',
      parameters: {
        type: 'object',
        properties: {
          sessionId: { type: 'string', description: 'the member session id (member.sessionRef.id)' },
          reason: { type: 'string', description: 'why the member is being stopped' },
        },
        required: ['sessionId', 'reason'],
      },
      async run(args) {
        if (!deps.agents || typeof deps.agents.interrupt !== 'function') {
          return { ok: false, code: 'INTERNAL', message: 'Agents.interrupt is not wired, so the member was not stopped' }
        }
        const result = await deps.agents.interrupt({ host: 'dsh', id: args.sessionId }, args.reason)
        if (!result.ok) return { ok: false, code: result.error.code, message: result.error.message }
        return { ok: true, message: `已打断成员会话 ${args.sessionId}（${args.reason}）` }
      },
    }),

    build({
      name: 'myteam_effect_request',
      description:
        'Claim an external side-effect by requestKey before doing it. ' +
        'Same key + same payload returns the first receipt and does NOT replay; same key + different payload is EFFECT_CONFLICT. ' +
        'After the external call succeeds or fails, settle it with myteam_effect_settle.',
      parameters: {
        type: 'object',
        properties: {
          requestKey: { type: 'string', description: 'idempotency key; one key = one intent' },
          payload: { type: 'object', description: 'what the external call will do; hashed for the duplicate check' },
        },
        required: ['requestKey', 'payload'],
      },
      async run(args, actor) {
        if (!deps.effects) return failure('STORE_READ_FAILED', 'the effect receipt store is not open, so a side effect cannot be claimed')
        const payloadHash = payloadHashOf(args.payload)
        const claimed = await deps.effects.request({ requestKey: args.requestKey, payloadHash })
        if (!claimed.ok) return failure(claimed.error.code, claimed.error.message)
        if (claimed.value.kind === 'duplicate') {
          return {
            ok: true,
            duplicate: true,
            requestKey: args.requestKey,
            receipt: claimed.value.receipt,
            message: `重复请求：${args.requestKey} 已经登记过同一份 payload，返回第一次回执，不重放`,
          }
        }
        return {
          ok: true,
          duplicate: false,
          requestKey: args.requestKey,
          receipt: claimed.value.receipt,
          message: `已登记副作用：${args.requestKey}（做外呼，完成后用 myteam_effect_settle 收口）`,
        }
      },
    }),

    build({
      name: 'myteam_effect_settle',
      description: 'Settle a claimed effect: accepted / completed / failed. Illegal edges are refused and nothing is written.',
      parameters: {
        type: 'object',
        properties: {
          requestKey: { type: 'string' },
          status: { type: 'string', enum: ['accepted', 'completed', 'failed'] },
          result: { type: 'object', description: 'what the external call answered' },
        },
        required: ['requestKey', 'status'],
      },
      async run(args) {
        if (!deps.effects) return failure('STORE_READ_FAILED', 'the effect receipt store is not open, so nothing can be settled')
        const settled = await deps.effects.transition({ requestKey: args.requestKey, to: args.status, result: args.result })
        if (!settled.ok) return failure(settled.error.code, settled.error.message)
        return { ok: true, requestKey: args.requestKey, status: args.status, message: `副作用已收口：${args.requestKey} → ${args.status}` }
      },
    }),

    build({
      name: 'myteam_memory_open',
      description:
        'Open a team memory bank (captain only). "writers" lists the members allowed to write into it; ' +
        'empty means only the captain writes. Opening the same bank twice is refused.',
      parameters: {
        type: 'object',
        properties: {
          bankId: { type: 'string', description: 'omit to let the plugin mint one' },
          title: { type: 'string', description: 'a human name for the bank, e.g. "结算页模块化"' },
          teamId: { type: 'string', description: 'defaults to the captain team' },
          writers: { type: 'array', items: { type: 'string' }, description: 'member ids allowed to write' },
        },
        required: [],
      },
      async run(args, actor, sessionId) {
        const ready = await prepare(sessionId)
        if (ready.error) return ready.error
        if (!deps.memory) return failure('STORE_READ_FAILED', 'the memory store is not open, so no bank can be created')
        const teamId = args.teamId ?? actor.teamId
        if (typeof teamId !== 'string' || teamId === '') {
          return failure('INVALID_PAYLOAD', 'opening a team bank needs a teamId')
        }
        const result = await deps.memory.openBank({
          id: args.bankId ?? deps.ids.next('bank'),
          title: args.title,
          scope: 'team',
          teamId,
          ownerId: teamId,
          writers: args.writers ?? [],
          actor,
        })
        if (!result.ok) return failure(result.error.code, result.error.message)
        const label = result.value?.title ?? result.value?.id
        return { ok: true, bankId: result.value?.id ?? null, message: `记忆库已开：${label}` }
      },
    }),

    build({
      name: 'myteam_memory_write',
      description: 'Write one entry into a memory bank. The captain may write into any bank; a member only into its own or a team bank that lists it in writers.',
      parameters: {
        type: 'object',
        properties: {
          bankId: { type: 'string' },
          body: { type: 'string' },
          source: { type: 'string', description: 'what this came from, e.g. a task id (hindsight)' },
          entryId: { type: 'string', description: 'omit to let the plugin mint one' },
        },
        required: ['bankId', 'body'],
      },
      async run(args, actor, sessionId) {
        const ready = await prepare(sessionId)
        if (ready.error) return ready.error
        if (!deps.memory) return failure('STORE_READ_FAILED', 'the memory store is not open, so nothing can be written')
        const result = await deps.memory.writeEntry({
          id: args.entryId ?? deps.ids.next('entry'),
          bankId: args.bankId,
          body: args.body,
          source: args.source,
          actor,
        })
        if (!result.ok) return failure(result.error.code, result.error.message)
        return { ok: true, entryId: result.value?.id ?? null, message: `记忆已写入：${result.value?.id}` }
      },
    }),

    build({
      name: 'myteam_memory_archive',
      description: 'Archive a memory bank. Archived banks stay readable but accept no new entries; the captain can archive.',
      parameters: {
        type: 'object',
        properties: { bankId: { type: 'string' } },
        required: ['bankId'],
      },
      async run(args, actor, sessionId) {
        const ready = await prepare(sessionId)
        if (ready.error) return ready.error
        if (!deps.memory) return failure('STORE_READ_FAILED', 'the memory store is not open, so nothing can be archived')
        const result = await deps.memory.archiveBank({ bankId: args.bankId, actor })
        if (!result.ok) return failure(result.error.code, result.error.message)
        return { ok: true, message: `记忆库已归档：${args.bankId}` }
      },
    }),

    build({
      name: 'myteam_run_create',
      description:
        'Create a planned workflow run. It does not start until a human approves the plan; ' +
        'pass the workflow revision/hash you are instantiating so the run can be reproduced later.',
      parameters: {
        type: 'object',
        properties: {
          runId: { type: 'string', description: 'omit to let the plugin mint one' },
          teamId: { type: 'string', description: 'defaults to the captain team' },
          workflowId: { type: 'string' },
          workflowRevision: { type: 'integer', description: 'the definition revision being instantiated' },
          workflowHash: { type: 'string', description: 'contentHash of that revision' },
          configRev: { type: 'integer' },
          completionCondition: { type: 'string', description: 'the human-readable condition; it is not machine-evaluated yet' },
        },
        required: ['workflowId', 'workflowRevision', 'workflowHash', 'configRev', 'completionCondition'],
      },
      async run(args, actor) {
        const teamId = args.teamId ?? actor.teamId
        if (typeof teamId !== 'string' || teamId === '') {
          return { ok: false, code: 'INVALID_PAYLOAD', message: 'run creation needs a teamId' }
        }
        const result = await deps.runs.createRun(deps.runtime.projection, actor, { ...args, teamId })
        if (!result.ok) return { ok: false, code: result.error.code, message: result.error.message }
        return { ok: true, runId: result.value.runId, message: `Run 已建（planned）：${result.value.runId}` }
      },
    }),

    build({
      name: 'myteam_run_update',
      description:
        'Change a run task map, completion condition, or config revision. A condition change must also pass completionRevision + 1.',
      parameters: {
        type: 'object',
        properties: {
          runId: { type: 'string' },
          completionCondition: { type: 'string' },
          completionRevision: { type: 'integer' },
          configRev: { type: 'integer' },
          taskMapDelta: {
            type: 'object',
            properties: {
              set: { type: 'array', items: { type: 'object', properties: { templateKey: { type: 'string' }, taskIds: { type: 'array', items: { type: 'string' } } }, required: ['templateKey', 'taskIds'] } },
              remove: { type: 'array', items: { type: 'string' } },
            },
          },
        },
        required: ['runId'],
      },
      async run(args, actor) {
        const result = await deps.runs.updateRun(deps.runtime.projection, actor, args)
        if (!result.ok) return { ok: false, code: result.error.code, message: result.error.message }
        return { ok: true, message: `Run 已更新：${args.runId}` }
      },
    }),

    build({
      name: 'myteam_run_cancel',
      description: 'Cancel a planned or running run. Tasks and events stay; this is not a delete.',
      parameters: {
        type: 'object',
        properties: { runId: { type: 'string' }, reason: { type: 'string' } },
        required: ['runId', 'reason'],
      },
      async run(args, actor) {
        const result = await deps.runs.cancelRun(deps.runtime.projection, actor, args)
        if (!result.ok) return { ok: false, code: result.error.code, message: result.error.message }
        return { ok: true, message: `Run 已取消：${args.runId}` }
      },
    }),

    build({
      name: 'myteam_run_complete',
      description:
        'Complete a run once every task in its taskMap is done. The completionCondition string is a human summary; ' +
        'v1 judges the structured taskMap, not the prose.',
      parameters: { type: 'object', properties: { runId: { type: 'string' } }, required: ['runId'] },
      async run(args, actor) {
        const result = await deps.runs.completeRun(deps.runtime.projection, actor, args)
        if (!result.ok) return { ok: false, code: result.error.code, message: result.error.message }
        return { ok: true, message: `Run 已完成：${args.runId}` }
      },
    }),

    build({
      name: 'myteam_knowledge_adopt',
      description: 'Adopt a proposed knowledge entry. It must carry at least one evidence id.',
      parameters: { type: 'object', properties: { knowledgeId: { type: 'string' } }, required: ['knowledgeId'] },
      async run(args, actor) {
        const result = await deps.knowledge.adoptKnowledge(deps.runtime.projection, actor, args)
        if (!result.ok) return { ok: false, code: result.error.code, message: result.error.message }
        return { ok: true, message: `知识已采纳：${args.knowledgeId}` }
      },
    }),

    build({
      name: 'myteam_knowledge_reject',
      description: 'Reject a proposed knowledge entry and say why.',
      parameters: {
        type: 'object',
        properties: { knowledgeId: { type: 'string' }, reason: { type: 'string' } },
        required: ['knowledgeId', 'reason'],
      },
      async run(args, actor) {
        const result = await deps.knowledge.rejectKnowledge(deps.runtime.projection, actor, args)
        if (!result.ok) return { ok: false, code: result.error.code, message: result.error.message }
        return { ok: true, message: `知识提案已拒绝：${args.knowledgeId}` }
      },
    }),

    build({
      name: 'myteam_knowledge_revise',
      description: 'Revise an adopted knowledge entry; body/title/evidence changes need a real reason in the event.',
      parameters: {
        type: 'object',
        properties: {
          knowledgeId: { type: 'string' },
          title: { type: 'string' },
          body: { type: 'string' },
          evidenceIds: { type: 'array', items: { type: 'string' } },
          summary: { type: 'string' },
        },
        required: ['knowledgeId'],
      },
      async run(args, actor) {
        const result = await deps.knowledge.reviseKnowledge(deps.runtime.projection, actor, args)
        if (!result.ok) return { ok: false, code: result.error.code, message: result.error.message }
        return { ok: true, message: `知识已修订：${args.knowledgeId}` }
      },
    }),

    build({
      name: 'myteam_knowledge_supersede',
      description: 'Mark an adopted entry as superseded by another adopted entry.',
      parameters: {
        type: 'object',
        properties: { knowledgeId: { type: 'string' }, byEntryId: { type: 'string' }, reason: { type: 'string' } },
        required: ['knowledgeId', 'byEntryId', 'reason'],
      },
      async run(args, actor) {
        const result = await deps.knowledge.supersedeKnowledge(deps.runtime.projection, actor, args)
        if (!result.ok) return { ok: false, code: result.error.code, message: result.error.message }
        return { ok: true, message: `知识已取代：${args.knowledgeId} → ${args.byEntryId}` }
      },
    }),
  ]
}
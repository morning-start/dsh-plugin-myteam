/**
 * 成员工具（6 个）：上报、证据、知识提案、记忆、自派分身、收直属汇报。
 *
 * 成员工具只认"调它的会话是成员"，不认队长身份（队长有自己的一套）。
 */

import { resolvePrincipal } from '../../domain/identity.js'
import { directChildReports } from '../../domain/drain.js'
import { COMMAND_KINDS } from '../../domain/projection/command.js'
import { EVIDENCE_KINDS } from '../../domain/projection/evidence.js'
import { MESSAGE_KINDS } from '../../domain/projection/message.js'
import { failure, loadRole, messageLine, recipientSessionOf, roleForSpawn, text, tryDeliverMessage } from './shared.js'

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
        role = roleForSpawn(await loadRole(deps, root, body.data.roleId))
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

  // 消息（契约 01 #36）：成员与成员之间、成员与队长之间的一句话。
  // 收件箱叫 `myteam_inbox` 而不是与队长同名——成员 setup 会 deny 掉队长工具名。
  const tellTool = {
    name: 'myteam_tell',
    description:
      'Send one directed message to a teammate (a member id) or to the captain ("captain"). ' +
      'Use it to ask a question, hand over an interface, or raise a blocker with the person who needs it — ' +
      'without waiting for the captain to relay it. The message is stored first; if the recipient session is ' +
      'not loaded right now it waits in their inbox.',
    parameters: {
      type: 'object',
      properties: {
        to: { type: 'string', description: 'a member id in your team, or "captain"' },
        kind: { type: 'string', enum: [...MESSAGE_KINDS], description: 'what this message is for' },
        body: { type: 'string', description: 'one or two sentences; this is a message, not a delivery' },
        taskId: { type: 'string', description: 'optional: the task this message is about' },
      },
      required: ['to', 'kind', 'body'],
    },
    output: {
      schema: { type: 'object', properties: { ok: { type: 'boolean' } } },
      render: (_args, value) => {
        const v = /** @type {any} */ (value)
        if (!v?.ok) return text(`没发出去：${v?.code ?? 'UNKNOWN'} — ${v?.message ?? ''}`)
        return text(v.delivered ? `已送达 ${v.to}（消息 ${v.messageId}）。` : `已记入 ${v.to} 的收件箱（${v.messageId}）；${v.note}`)
      },
    },
    async execute(args, exec) {
      const ready = await prepare(/** @type {any} */ (exec)?.agent?.id)
      if (ready.error) return ready.error
      const input = /** @type {any} */ (args) ?? {}
      const result = await deps.messages.sendMessage(deps.runtime.projection, ready.actor, {
        to: input.to,
        kind: input.kind,
        body: input.body,
        ...(typeof input.taskId === 'string' ? { taskId: input.taskId } : {}),
      })
      if (!result.ok) return failure(result.error.code, result.error.message)

      const value = /** @type {any} */ (result).value
      const delivered = await tryDeliverMessage(deps, {
        from: /** @type {any} */ (ready.actor).session?.id ?? null,
        toSession: recipientSessionOf(value.projection, /** @type {any} */ (ready.actor).teamId, value.message.to),
        message: value.message,
      })
      return { ok: true, messageId: value.messageId, to: value.message.to, delivered: delivered.delivered, note: delivered.reason }
    },
  }

  const inboxTool = {
    name: 'myteam_inbox',
    description:
      'Read the messages addressed to you, newest first. Read-only: reading writes no event and marks nothing as read.',
    parameters: {
      type: 'object',
      properties: { limit: { type: 'number', description: 'how many to return, newest first (default 20)' } },
    },
    output: {
      schema: { type: 'object', properties: { ok: { type: 'boolean' } } },
      render: (_args, value) => {
        const v = /** @type {any} */ (value)
        if (!v?.ok) return text(`读收件箱失败：${v?.code ?? 'UNKNOWN'} — ${v?.message ?? ''}`)
        if (!v.messages.length) return text('收件箱是空的。')
        return text([`${v.address} 的收件箱（${v.messages.length} 条，新→旧）：`, ...v.messages.map(messageLine)].join('\n'))
      },
    },
    async execute(args, exec) {
      const ready = await prepare(/** @type {any} */ (exec)?.agent?.id)
      if (ready.error) return ready.error
      const input = /** @type {any} */ (args) ?? {}
      const result = deps.messages.inbox(deps.runtime.projection, ready.actor, { limit: input.limit })
      if (!result.ok) return failure(result.error.code, result.error.message)
      const value = /** @type {any} */ (result).value
      return { ok: true, address: value.address, messages: value.messages }
    },
  }

  return [reportTool, evidenceTool, knowledgeTool, memoryWriteTool, cloneSelfTool, collectReportsTool, tellTool, inboxTool]
}

/**
 * 队长工具的名字，**单一来源**。
 *
 * 为什么单独列出来：成员的 `setup` 要在自己的作用域里 `deny` 掉这批名字，
 * 而那时队长工具可能还没构造出来（构造它需要 `agents`，而 `agents` 需要 `setup`——循环）。
 * 所以名字放在这里，`createCaptainTools` 里的每个定义也必须在表里出现，
 * 测试会钉住"两边完全一致"，防止有人加了第八个工具却忘了加进清单。
 */

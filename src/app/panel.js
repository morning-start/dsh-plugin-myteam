/**
 * 面板数据（批 8 的"面板"一半）—— 纯派生，一次给全。
 *
 * 面板要的不是"一个查询一个接口"，而是**同一时刻的一整张图**：
 * 团队、成员、任务、命令、坏实体。分成多个接口必然出现"队伍已经变了、任务还是旧的"，
 * 而面板最擅长的就是把这种不一致显示成"看起来正常"。
 *
 * ## 一个 `rev` 让轮询有意义
 *
 * D31 说过面板用轮询 + `projectionRevision`，不用流式。所以快照带一个 `rev`：
 * 事件条数。面板每次轮询比这个数，变了才重渲染——**没有它，轮询就只能整页重画**。
 *
 * ## 坏实体永远在顶层
 *
 * `unavailable` 不与正常数据混在一起，也不被过滤掉：它是"这份快照不完整"的证据，
 * 面板必须有能力把它显示出来（P4）。
 */

import { buildBoard } from '../domain/board.js'
import { commandView } from '../domain/drain.js'
import { planRun } from '../domain/orchestration.js'
import { ENTITY_STATE, listOf } from '../domain/projection/core.js'

/**
 * 面板的 RPC 入口（**一个操作、两个调用方**的 Host 那一半）。
 *
 * 客户端拿不到 Service，只能调 `commands.execute`（`@Remote`）。所以面板读数据这件事
 * 做成一条会话命令：`/myteam_panel {"op":"snapshot"}`，返回值是 JSON 文本。
 *
 * 这不是"为了 UI 另开一条路"：同一份 `buildPanelSnapshot` 也给将来的人类命令和工具用。
 *
 * @param {import('../domain/projection/core.js').Projection} projection
 * @param {string} rawInput 命令名之后的那段原文
 * @param {{ now?: number }} [options]
 * @returns {{ kind: 'success', text: string } | { kind: 'error', text: string }}
 */
/**
 * 记忆（hindsight 口径）：bank + 最近的"经验"条目。
 *
 * 记忆不进事件流，所以它**不在投影里**——这里现读存储。读失败不拖垮面板：
 * 给一个 `error` 字段，让 UI 写"记忆读不到"，而不是假装没有记忆。
 * @param {{ listBanks: () => Promise<any>, listEntries: (bankId: string) => Promise<any> }} memory
 */
async function memoryView(memory) {
  try {
    const banks = await memory.listBanks()
    if (!banks?.ok) {
    
  return { banks: [], entries: [], error: banks?.error?.message ?? 'memory banks could not be read' }
    }
    /** @type {any[]} */
    const entries = []
    for (const bank of banks.value) {
      const list = await memory.listEntries(bank.id)
      if (list?.ok) entries.push(...list.value)
    }
    entries.sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0))
    return { banks: banks.value, entries: entries.slice(0, 100) }
  } catch (cause) {
    return { banks: [], entries: [], error: cause instanceof Error ? cause.message : String(cause) }
  }
}

export async function handlePanelRequest(projection, rawInput, options = {}) {
  let request = {}
  const raw = typeof rawInput === 'string' ? rawInput.trim() : ''
  if (raw !== '') {
    try {
      request = JSON.parse(raw)
    } catch {
      // 参数是给人手打的，所以错误信息里直接给出该怎么写
      return { kind: 'error', text: 'myteam_panel 需要一个 JSON 参数，例如 {"op":"snapshot"}' }
    }
  }
  if (typeof request !== 'object' || request === null || Array.isArray(request)) {
    return { kind: 'error', text: 'myteam_panel 的参数必须是一个 JSON 对象' }
  }

  const op = typeof request.op === 'string' ? request.op : 'snapshot'
  if (op !== 'snapshot') {
    return { kind: 'error', text: `不认识的 op：${op}（目前只有 snapshot）` }
  }
  // quiet：界面轮询自己发的读，不是"有人在读"。接线层据此跳过重复读计数与模型提示。
  const quiet = request.quiet === true

  const snapshot = buildPanelSnapshot(projection, options)
  if (quiet) snapshot.quiet = true
  if (options.memory) snapshot.memory = await memoryView(options.memory)
  if (options.effects) {
    // 发布记录：发布走 Effect（契约 04 R1），所以"发过什么、成没成"只能从回执表看。
    try {
      const listed = await options.effects.list(50)
      snapshot.effects = listed?.ok
        ? {
            items: /** @type {any[]} */ (listed.value).map((receipt) => ({
              requestKey: receipt.requestKey,
              status: receipt.status,
              createdAt: receipt.createdAt ?? null,
              updatedAt: receipt.updatedAt ?? null,
            })),
          }
        : { items: [], error: listed?.error?.message ?? 'effect receipts could not be read' }
    } catch (cause) {
      snapshot.effects = { items: [], error: cause instanceof Error ? cause.message : String(cause) }
    }
  }
  return { kind: 'success', text: JSON.stringify(snapshot) }
}
/**
 * 一次给全的面板快照。坏实体在 `unavailable` 里而非被过滤掉（P4）。
 *
 * @param {import('../domain/projection/core.js').Projection} projection
 * @param {{ now?: number }} [options]
 */
/**
 * 角色卡共用字段：项目定义页和全局角色库都用这一份。
 * @param {string} id
 * @param {any} role
 */
function roleView(id, role) {
  return {
    id,
    name: role?.profile?.name ?? null,
    purpose: role?.profile?.purpose ?? null,
    allow: [...(role?.capability?.toolPolicy?.allow ?? [])],
    deny: [...(role?.capability?.toolPolicy?.deny ?? [])],
    writeZones: [...(role?.capability?.writeZones ?? [])],
    // 能力与责任边界解耦：角色没写 & capability.writeZones 缺席 = 边界由聘任时指定
    boundaryDeferred: role?.capability?.writeZones === undefined,
    scope: role?.scope ?? null,
    builtin: role?.meta?.builtin === true,
    hash: role?.meta?.contentHash ?? null,
    // 单角色详情页要看全文：人设、读集、Skill、历史。读不到就是空，不编。
    instructions: role?.profile?.instructions ?? null,
    readZones: role?.capability?.readZones ?? null,
    skills: [...(role?.capability?.skills ?? [])],
    history: (role?.meta?.history ?? []).slice(-3).map((item) => ({
      revision: item.revision ?? null,
      at: item.at ?? null,
      summary: item.summary ?? null,
      hash: item.contentHash ?? null,
    })),
  }
}

/**
 * 蓝图卡（契约 06 §三）：队形 + 挂的工作流 + 默认值。
 * @param {string} id
 * @param {any} blueprint
 */
function blueprintView(id, blueprint) {
  return {
    id,
    name: blueprint?.name ?? null,
    origin: blueprint?.origin ?? null,
    purpose: blueprint?.purpose ?? null,
    roster: (blueprint?.roster ?? []).map((slot) => ({ roleId: slot.roleId, count: slot.count })),
    workflowId: blueprint?.workflowId ?? null,
    defaults: blueprint?.defaults ?? null,
    builtin: blueprint?.meta?.builtin === true,
    version: blueprint?.meta?.version ?? null,
    hash: blueprint?.meta?.contentHash ?? null,
    history: (blueprint?.meta?.history ?? []).slice(-3).map((item) => ({ revision: item.revision ?? null, summary: item.summary ?? null })),
  }
}

/**
 * 工作流卡（契约 06 §四）：门禁链 + 模板（含依赖与验收条数）。
 * @param {string} id
 * @param {any} workflow
 */
function workflowView(id, workflow) {
  return {
    id,
    name: workflow?.name ?? null,
    origin: workflow?.origin ?? null,
    goal: workflow?.goal ?? null,
    completionCondition: workflow?.completionCondition ?? null,
    gates: [...(workflow?.gates ?? [])],
    templates: (workflow?.taskTemplates ?? []).map((template) => ({
      key: template.key,
      title: template.title,
      roleId: template.roleId,
      count: template.count,
      deps: [...(template.deps ?? [])],
      gates: [...(template.gates ?? [])],
      acceptance: (template.acceptance ?? []).length,
    })),
    // 编辑表单要原文：摘要（key/title/依赖）不够，回填会把 gates 与 acceptance 弄丢
    templateDefs: (workflow?.taskTemplates ?? []).map((template) => structuredClone(template)),
    builtin: workflow?.meta?.builtin === true,
    version: workflow?.meta?.version ?? null,
    hash: workflow?.meta?.contentHash ?? null,
    history: (workflow?.meta?.history ?? []).slice(-3).map((item) => ({ revision: item.revision ?? null, summary: item.summary ?? null })),
  }
}

export function buildPanelSnapshot(projection, options = {}) {
  /** @param {string} kind */
  const rows = (kind) => listOf(projection, kind)

  const unavailable = []
  for (const kind of ['team', 'member', 'task', 'command', 'evidence', 'run', 'knowledge', 'project']) {
    for (const record of rows(kind)) {
      if (record.state === ENTITY_STATE.OK) continue
      unavailable.push({
        kind,
        id: record.id,
        code: record.reason?.code ?? 'ENTITY_UNAVAILABLE',
        message: record.reason?.message ?? 'cannot be folded',
      })
    }
  }

  const board = buildBoard(projection)

  // 角色定义在**文件**里（D18），投影里只有 `roleId` + 快照 hash。
  // 卡片要显示职责 / 工具 / Skill，所以由调用方把定义读好传进来（`options.roles`）；
  // 读不到就是 `null`——卡片照实写"定义未读到"，不拿示例内容填空。
  const roles = options.roles ?? null
  // 成员卡的人设：项目定义 + 全局库兜底（聘任就是这么解析的，卡片不能比聘任更窄）
  const memberRoles = options.memberRoles ?? roles
  /** @param {string} roleId */
  const roleOf = (roleId) => {
    if (!memberRoles) return null
    const role = typeof memberRoles.get === 'function' ? memberRoles.get(roleId) : memberRoles[roleId]
    if (!role) return null
    const capability = role.capability ?? {}
    const profile = role.profile ?? {}
    return {
      id: role.id ?? roleId,
      name: profile.name ?? roleId,
      purpose: profile.purpose ?? '',
      allow: [...(capability.toolPolicy?.allow ?? [])],
      deny: [...(capability.toolPolicy?.deny ?? [])],
      skills: [...(capability.skills ?? [])],
      writeZones: [...(capability.writeZones ?? [])],
    }
  }

  const allMembers = rows('member')
  const parentOf = new Map(
    allMembers
      .filter((record) => record.state === ENTITY_STATE.OK)
      .map((record) => [record.id, record.data.parentId ?? null]),
  )
  const childCount = new Map()
  for (const parentId of parentOf.values()) {
    if (typeof parentId === 'string') childCount.set(parentId, (childCount.get(parentId) ?? 0) + 1)
  }
  /** 深度从 1 起算；断链就停（不猜父子关系，M 系列里 parentId 是唯一的来源）。 */
  const depthOf = (id) => {
    let depth = 1
    let cursor = parentOf.get(id) ?? null
    while (typeof cursor === 'string' && depth < 32) {
      depth += 1
      cursor = parentOf.get(cursor) ?? null
    }
    return depth
  }
  /**
   * 一人在做什么：只认**在跑**的任务（`running`）。
   *
   * 以前取"名下最先出现的任务"，于是任务做完（done）之后成员卡上仍写着"在做的事"，
   * 而面板的「停止」按钮也据此出现——停一个根本没在跑的回合。gate 也不算：那时没有回合可停，
   * 要的是裁决。两个状态的分界由这里的过滤保证，UI 不再各自判断。
   */
  const doingOf = new Map()
  for (const card of board.tasks ?? []) {
    if (card.assignee && card.status === 'running' && !doingOf.has(card.assignee)) doingOf.set(card.assignee, card)
  }

  const teams = rows('team')
    .filter((record) => record.state === ENTITY_STATE.OK)
    .map((record) => ({
      id: record.id,
      name: record.data.name,
      goal: record.data.goal,
      status: record.data.status,
      concurrency: record.data.concurrency ?? 1,
      captain: {
        sessionId: record.data.captain?.sessionId ?? null,
        generation: record.data.captain?.generation ?? null,
        status: record.data.captain?.status ?? null,
      },
    }))

  const members = rows('member')
    .filter((record) => record.state === ENTITY_STATE.OK)
    .map((record) => ({
      id: record.id,
      teamId: record.data.teamId,
      roleId: record.data.roleId,
      roleHash: record.data.roleHash ?? null,
      instanceName: record.data.instanceName,
      status: record.data.status,
      readOnly: (record.data.writeSet?.patterns ?? []).length === 0,
      patterns: [...(record.data.writeSet?.patterns ?? [])],
      // 读边界也是聘任时的快照；老成员没带就是"不限"
      readSet: {
        patterns: [...(record.data.readSet?.patterns ?? [])],
        wildcard: record.data.readSet?.wildcard !== false,
      },
      parentId: record.data.parentId ?? null,
      hasSession: Boolean(record.data.sessionRef),
      sessionId: record.data.sessionRef?.id ?? null,
      // 违规计数是**提示**：真正的判据是完成时的事后核（F16）
      violations: record.data.violations ?? 0,
      // 卡片要的几项（全部来自已有事实，没有一样是估的）
      generation: record.data.sessionRef?.generation ?? null,
      depth: depthOf(record.id),
      children: childCount.get(record.id) ?? 0,
      doing: (() => {
        const card = doingOf.get(record.id)
        return card ? { id: card.id, title: card.title, status: card.status } : null
      })(),
      role: roleOf(record.data.roleId),
    }))

  const commands = rows('command')
    .filter((record) => record.state === ENTITY_STATE.OK)
    .map((record) => ({
      id: record.id,
      taskId: record.data.taskId,
      attemptId: record.data.attemptId,
      fromMemberId: record.data.fromMemberId,
      kind: record.data.kind,
      // 显示态要推导：`submit` 被消费时不写 command.applied（T8）
      view: commandView(record, projection, options.now),
      expiresAt: record.data.expiresAt ?? null,
    }))

  const runs = rows('run')
    .filter((record) => record.state === ENTITY_STATE.OK)
    .map((record) => ({
      id: record.id,
      teamId: record.data.teamId,
      workflowId: record.data.workflowId,
      workflowRevision: record.data.workflowRevision,
      workflowHash: record.data.workflowHash,
      status: record.data.status,
      completionCondition: record.data.completionCondition,
      completionRevision: record.data.completionRevision,
      taskMap: (record.data.taskMap ?? []).map((entry) => ({
        templateKey: entry.templateKey,
        taskIds: [...entry.taskIds],
      })),
      configRev: record.data.configRev,
      createdAt: record.data.createdAt,
      updatedAt: record.data.updatedAt,
      // 编排视图：队长"布局整个编排"要看的同一份东西（分层 + 状态 + 在谁手上 + 建议派给谁）。
      // 读不出来时给 error 而不是空 lanes——空图会让人以为这个 Run 没有任务。
      plan: (() => {
        const planned = planRun(projection, record.id)
        return planned.ok ? planned.value : { runId: record.id, layers: [], tasks: [], error: `${planned.error.code} — ${planned.error.message}` }
      })(),
    }))

  const knowledge = rows('knowledge')
    .filter((record) => record.state === ENTITY_STATE.OK)
    .map((record) => ({
      id: record.id,
      title: record.data.title,
      body: record.data.body,
      status: record.data.status,
      revision: record.data.revision,
      evidenceIds: [...(record.data.evidenceIds ?? [])],
      sourceTaskIds: [...(record.data.sourceTaskIds ?? [])],
      proposedBy: record.data.proposedBy ?? null,
      adoptedBy: record.data.adoptedBy ?? null,
      supersededBy: record.data.supersededBy ?? null,
      createdAt: record.data.createdAt,
      updatedAt: record.data.updatedAt,
    }))

  // 临时子代理（subagent 工具派出去的）不在名册里；宿主只给得到"当前加载的会话"，
  // 所以这里只列**同一工作区、同一个 preset、又不是成员的**会话——不编父子关系，也不假装列表完整。
  const memberSessionIds = new Set(allMembers.filter((record) => record.state === ENTITY_STATE.OK).map((record) => record.data.sessionRef?.id).filter(Boolean))
  const captainSessionIds = new Set(rows('team').filter((record) => record.state === ENTITY_STATE.OK).map((record) => record.data.captain?.sessionId).filter(Boolean))
  const subagents = (options.liveSessions ?? [])
    .filter((item) => item && typeof item.id === 'string' && !memberSessionIds.has(item.id) && !captainSessionIds.has(item.id))
    .filter((item) => item.preset === 'myteam' || item.preset === null)
    .slice(0, 20)
    .map((item) => ({ sessionId: item.id, cwd: item.cwd ?? null, preset: item.preset ?? null }))

  return {
    // 轮询用它判断"变了没有"（D31）
    rev: [...projection.entities.values()].reduce((sum, record) => sum + (record.revision ?? 0), 0),
    // rev 只覆盖事件；项目文件、记忆、审计尾巴都可能在没有新事件时变化，
    // 所以再给一个**便宜的指纹**，客户端认它决定要不要重渲染。
    stamp: [
      [...projection.entities.values()].reduce((sum, record) => sum + (record.revision ?? 0), 0),
      options.project?.initialized === true ? 1 : 0,
      options.project?.projectId ?? '',
      options.project?.zones?.revision ?? 0,
      (options.memory?.banks ?? []).length,
      (options.memory?.entries ?? []).length,
      options.audit?.[options.audit.length - 1]?.seq ?? 0,
      // 全局角色库是文件（契约 05），改它不产生事件：把 id + contentHash 拼进指纹，
      // 否则改了全局库面板不会刷新——这和 project.json 的 zones.revision 是同一个道理。
      [
        // 错误也是**可观察变化**：一个文件坏掉时它不在 map 里，指纹不变就会把 error 一起丢掉。
        options.globalError ?? '',
        options.globalBlueprintError ?? '',
        options.globalWorkflowError ?? '',
        ...(options.globalRoles ? [...options.globalRoles.entries()].map(([id, role]) => `r:${id}${role?.meta?.contentHash ?? ''}`) : []),
        ...(options.globalBlueprints
          ? [...options.globalBlueprints.entries()].map(([id, item]) => `b:${id}${item?.meta?.contentHash ?? ''}`)
          : []),
        ...(options.globalWorkflows
          ? [...options.globalWorkflows.entries()].map(([id, item]) => `w:${id}${item?.meta?.contentHash ?? ''}`)
          : []),
      ]
        .sort()
        .join('|'),
      unavailable.length,
      roles ? roles.size : 0,
    ].join('|'),
    degraded: unavailable.length > 0,
    unavailable,
    teams,
    members,
    commands,
    runs,
    knowledge,
    board,
    // 审计页：事件尾巴由适配器读好传进来（domain 不碰 IO），读失败时给 error 而不是空表。
    audit: options.audit ?? null,
    auditError: options.auditError ?? null,
    project: options.project ?? null,
    session: options.session ?? null,
    subagents,
    // 定义页：角色清单（id / 人设 / 工具面 / 写集 / 内容 hash）。
    // 和成员卡同一个来源——读不到就是空数组，面板写"没有读到定义"，不编。
    roles: roles
      ? [...roles.entries()].map(([id, role]) => roleView(id, role)).sort((a, b) => (a.id < b.id ? -1 : 1))
      : [],
    // 全局角色库（契约 05）：定义文件在 `<DSH_HOME>/myteam/global/roles`，读不到就是空库 + error。
    global: options.globalRoles
      ? {
          root: options.globalRoot ?? null,
          roles: [...options.globalRoles.entries()]
            .map(([id, role]) => roleView(id, role))
            .sort((a, b) => (a.id < b.id ? -1 : 1)),
          error: options.globalError ?? null,
          blueprints: options.globalBlueprints
            ? [...options.globalBlueprints.entries()].map(([id, item]) => blueprintView(id, item)).sort((a, b) => (a.id < b.id ? -1 : 1))
            : [],
          blueprintError: options.globalBlueprintError ?? null,
          workflows: options.globalWorkflows
            ? [...options.globalWorkflows.entries()].map(([id, item]) => workflowView(id, item)).sort((a, b) => (a.id < b.id ? -1 : 1))
            : [],
          workflowError: options.globalWorkflowError ?? null,
        }
      : null,
    totals: {
      teams: teams.length,
      // 在册团队与"历史团队"分开数：解散是终态，但记录还在（团队页照样列出并标「已解散」）。
      // 概览 / 头部只报在册数，否则"4 个团队"里两支已解散，数字会一直虚高（台账 §4.6 的观察）。
      teamsActive: teams.filter((team) => team.status === 'active').length,
      members: members.length,
      membersActive: members.filter((member) => member.status === 'active').length,
      commandsPending: commands.filter((command) => command.view === 'pending').length,
      tasks: board.totals.total,
      runs: runs.length,
      knowledge: knowledge.length,
      unavailable: unavailable.length,
    },
  }
}
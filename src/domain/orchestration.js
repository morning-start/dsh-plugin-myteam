/**
 * 工作流的**编排规则**（契约 07 §五 / §七）—— 纯函数。
 *
 * ## 实例化是"批量诞生"，不是"一个动作多步状态"
 *
 * `expandWorkflow` 一次算出一批要建的任务（每个任务各自一条 `task.created`），
 * 外加一份 taskMap。它**不写任何东西**：写事件在用例层，一条一个实体。
 * C3 管的是同一个实体的一次动作只写一条事件；这里每个任务都是新实体，各写一条，
 * 没有"写了一半的状态"。
 *
 * ## count > 1 的依赖语义
 *
 * 模板依赖表达的是"这件事做完才能开始下一件"。对多实例的模板，"做完"就是**全部实例都做完**：
 *
 *   T1 (count 2) → T1#1, T1#2
 *   T2 (deps [T1]) → T2#1 依赖 [T1#1, T1#2]
 *
 * 另一种理解（按序号一对一）在任务模板里没有依据，不加。
 *
 * ## 派活建议只给建议
 *
 * `rankCandidates` 返回"谁更合适"和理由，**不拒绝任何人**：角色不匹配排后面并标出来，
 * 写集不覆盖标 `zone:false`，暂停或满并发标 `busy`，同角色失败过的排后面并写次数。
 * "合适"在这里是一个**排序**，不是一道门（契约 07 §2.3）。
 */

import { fail, ok } from '../kernel/result.js'
import { ENTITY_STATE, listOf } from './projection/core.js'
import { viewColumn } from './task-machine.js'
import { workflowHashOf } from './workflow.js'

/** 多实例的显示分隔符：`T1#2`。只出现在计划与显示里；任务 id 由 id 生成器另发。 */
export const INSTANCE_SEPARATOR = '#'

/** 默认并发：成员手上同时可跑的任务数。蓝图 `defaults.concurrency` 优先。 */
export const DEFAULT_CONCURRENCY = 1

/** @param {unknown} value */
const isPlainObject = (value) =>
  typeof value === 'object' && value !== null && !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype

/**
 * 展开工作流：模板 → 具体任务（只有计划，不分配任务 id）。
 *
 * @param {any} workflow 已通过 `validateWorkflow` 的定义
 * @param {{ slots?: Record<string, any> }} [options]
 * @returns {{ ok: true, value: { instances: any[], taskMap: { templateKey: string, taskIds: string[] }[] } }
 *   | { ok: false, error: { code: string, message: string, retryable: boolean } }}
 */
export function expandWorkflow(workflow, options = {}) {
  const templates = Array.isArray(workflow?.taskTemplates) ? workflow.taskTemplates : []
  if (templates.length === 0) return fail('INVALID_PAYLOAD', 'a workflow needs at least one task template')
  const slots = options.slots ?? {}
  if (!isPlainObject(slots)) return fail('INVALID_PAYLOAD', 'slots must be an object keyed by template key')

  /** @type {Map<string, string[]>} */
  const byTemplate = new Map()
  /** @type {any[]} */
  const planned = []

  for (const template of templates) {
    const raw = slots[template.key]
    if (raw !== undefined && !Array.isArray(raw) && !isPlainObject(raw)) {
      return fail('INVALID_PAYLOAD', `slots["${template.key}"] must be an object or an array of objects`)
    }
    const perInstance = Array.isArray(raw) ? raw : Array.from({ length: template.count }, () => raw ?? {})
    if (perInstance.length !== template.count) {
      return fail(
        'INVALID_PAYLOAD',
        `slots["${template.key}"] has ${perInstance.length} entries but the template asks for ${template.count}`,
      )
    }

    /** @type {string[]} */
    const instanceKeys = []
    for (let index = 0; index < perInstance.length; index += 1) {
      const slot = perInstance[index] ?? {}
      if (!isPlainObject(slot)) {
        return fail('INVALID_PAYLOAD', `slots["${template.key}"][${index}] must be an object`)
      }
      for (const key of Object.keys(slot)) {
        if (key !== 'title' && key !== 'zone') {
          return fail('INVALID_PAYLOAD', `slots["${template.key}"][${index}] has unknown key "${key}" (only title / zone)`)
        }
      }
      const instanceKey = perInstance.length === 1 ? template.key : `${template.key}${INSTANCE_SEPARATOR}${index + 1}`
      const customTitle = typeof slot.title === 'string' && slot.title.trim() !== '' ? slot.title.trim() : null
      const title =
        perInstance.length === 1
          ? customTitle ?? template.title
          : `${customTitle ?? template.title}（${index + 1}/${perInstance.length}）`
      const zone = typeof slot.zone === 'string' && slot.zone.trim() !== '' ? slot.zone.trim() : null
      instanceKeys.push(instanceKey)
      planned.push({
        instanceKey,
        templateKey: template.key,
        title,
        roleId: template.roleId,
        zone,
        gates: [...(template.gates ?? [])],
        acceptance: [...template.acceptance],
        deps: [],
        templateDeps: [...template.deps],
      })
    }
    byTemplate.set(template.key, instanceKeys)
  }

  for (const key of Object.keys(slots)) {
    if (!byTemplate.has(key)) {
      return fail('INVALID_PAYLOAD', `slots names template "${key}", which this workflow does not have`)
    }
  }

  for (const item of planned) {
    /** @type {string[]} */
    const deps = []
    for (const templateDep of item.templateDeps) {
      const targets = byTemplate.get(templateDep)
      if (!targets) {
        return fail('INVALID_PAYLOAD', `template ${item.templateKey} depends on unknown template "${templateDep}"`)
      }
      deps.push(...targets)
    }
    item.deps = [...new Set(deps)]
    delete item.templateDeps
  }

  const taskMap = templates.map((template) => ({ templateKey: template.key, taskIds: [...(byTemplate.get(template.key) ?? [])] }))
  return ok({ instances: planned, taskMap })
}

/**
 * 一致性：已有的 Run 与当前定义是不是同一份快照（给了 `runId` 时用）。
 * @param {any} run 投影里的 Run 数据
 * @param {any} workflow 定义
 */
export function runMatchesWorkflow(run, workflow) {
  if (!run || !workflow) return fail('NOT_FOUND', 'a run and a workflow are both needed for the snapshot check')
  const revision = workflow?.meta?.version
  const hash = workflowHashOf(workflow)
  if (run.workflowId !== workflow.id) {
    return fail('WORKFLOW_DRIFT', `run "${run.id}" was planned from workflow "${run.workflowId}", not "${workflow.id}"`)
  }
  if (run.workflowRevision !== revision || run.workflowHash !== hash) {
    return fail(
      'WORKFLOW_DRIFT',
      `run "${run.id}" pins ${run.workflowId} v${String(run.workflowRevision)} (${String(run.workflowHash).slice(0, 19)}…), ` +
        `but the workflow is now v${String(revision)} (${hash.slice(0, 19)}…); ` +
        'a run is a snapshot - open a new run instead of rewriting this one',
    )
  }
  return ok(undefined)
}

/** 写集是否覆盖某个 zone：聘任时的写集是 `zone/**` 形态（contract: 租约）。 */
function coversZone(patterns, zone) {
  if (zone === null || zone === undefined) return true
  return patterns.includes(`${zone}/**`)
}

/**
 * 派活建议（契约 07 §七）。只读：不写任何事件。
 *
 * @param {import('./projection/core.js').Projection} projection
 * @param {{ runId?: string, teamId: string, concurrency?: number }} scope
 * @returns {{ ok: true, value: any } | { ok: false, error: { code: string, message: string, retryable: boolean } }}
 */
export function rankCandidates(projection, scope) {
  const team = projection.entities.get(`team__${scope.teamId}`)
  if (!team || team.state !== ENTITY_STATE.OK) {
    return fail('NOT_FOUND', `team "${scope.teamId}" does not exist or cannot be read`)
  }
  // 并发上限：显式传了就听调用方的；没传就从这支队的 concurrency 读（建队时从蓝图固化，默认 1）。
  // 派活闸门（planAssignment）与排班建议（这里）因此读同一个数，不会"面板说能派、assign 却拒"。
  const concurrency =
    Number.isInteger(scope.concurrency) && Number(scope.concurrency) >= 1
      ? Number(scope.concurrency)
      : Number.isInteger(team.data?.concurrency) && /** @type {number} */ (team.data.concurrency) >= 1
        ? /** @type {number} */ (team.data.concurrency)
        : DEFAULT_CONCURRENCY

  const allTasks = listOf(projection, 'task').filter((record) => record.state === ENTITY_STATE.OK)
  const statusById = new Map(allTasks.map((record) => [record.id, record.data.status]))

  const tasks = allTasks
    .filter((record) => {
      const data = record.data
      if (data.status !== 'planned') return false
      // 给了 runId 只看这次 Run 的任务；**不给就看全部待派任务**——包括属于某个 Run 的。
      // （早先"不给 = 只看手建任务"的口径会让刚 apply 完的队长拿到空列表，误以为没活。）
      return scope.runId === undefined ? true : data.runId === scope.runId
    })
    // 按工作流的走法排：依赖层级（模板自身没有边的先来），同层按 id
    .sort((a, b) => (a.data.deps ?? []).length - (b.data.deps ?? []).length || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))

  const members = listOf(projection, 'member')
    .filter((record) => record.state === ENTITY_STATE.OK && record.data.teamId === scope.teamId)
    .filter((record) => record.data.status === 'active' || record.data.status === 'paused')
    .map((record) => record.data)

  /** @type {Map<string, number>} 成员在跑数 */
  const running = new Map(members.map((member) => [member.id, 0]))
  /** @type {Map<string, number>} `memberId::roleId` → fail 次数 */
  const failures = new Map()
  for (const record of allTasks) {
    const data = record.data
    const assignee = data.assignee?.memberId
    if (assignee && running.has(assignee) && data.status === 'running') running.set(assignee, (running.get(assignee) ?? 0) + 1)
    if (!Array.isArray(data.attempts) || !Array.isArray(data.verdicts)) continue
    for (const verdict of data.verdicts) {
      if (verdict.outcome !== 'fail') continue
      const attempt = data.attempts.find((/** @type {any} */ item) => item.id === verdict.attemptId)
      if (!attempt) continue
      const key = `${attempt.memberId}::${data.templateRoleId ?? ''}`
      failures.set(key, (failures.get(key) ?? 0) + 1)
    }
  }

  const rows = tasks.map((record) => {
    const task = record.data
    const waiting = (task.deps ?? []).filter((/** @type {string} */ dep) => statusById.get(dep) !== 'done')
    const ready = waiting.length === 0
    const candidates = members
      .map((member) => {
        const patterns = member.writeSet?.patterns ?? []
        const zone = coversZone(patterns, task.zone ?? null)
        const role = task.templateRoleId ? member.roleId === task.templateRoleId : null
        const active = running.get(member.id) ?? 0
        const paused = member.status === 'paused'
        const busy = paused || active >= concurrency
        const failed = failures.get(`${member.id}::${task.templateRoleId ?? ''}`) ?? 0
        /** @type {string[]} */
        const reasons = []
        if (role === true) reasons.push('角色匹配')
        if (role === false) reasons.push(`角色不符（需要 ${task.templateRoleId}）`)
        // 任务没写 zone 时"写集覆盖 …"后面会空一格，读起来像半句话；这里说清是"不限"
        if (task.zone === null || task.zone === undefined) reasons.push('任务未指定 zone，写集不限')
        else reasons.push(zone ? `写集覆盖 ${task.zone}` : `写集不含 ${task.zone}`)
        reasons.push(paused ? '已暂停' : `在跑 ${active}/${concurrency}`)
        if (failed > 0) reasons.push(`同角色失败过 ${failed} 次`)
        return {
          memberId: member.id,
          roleId: member.roleId,
          role,
          zone,
          busy,
          failures: failed,
          reason: reasons.join('、'),
          sortKey: [role === true ? 0 : 1, zone ? 0 : 1, busy ? 1 : 0, failed, active, member.id],
        }
      })
      .sort((a, b) => {
        for (let index = 0; index < a.sortKey.length; index += 1) {
          const left = a.sortKey[index]
          const right = b.sortKey[index]
          if (left < right) return -1
          if (left > right) return 1
        }
        return 0
      })
      .map(({ sortKey, ...rest }) => rest)
    const suggested = ready
      ? candidates.find((item) => item.role !== false && item.zone && !item.busy)?.memberId ?? null
      : null
    return {
      taskId: record.id,
      templateKey: task.templateKey ?? null,
      title: task.title,
      zone: task.zone ?? null,
      roleId: task.templateRoleId ?? null,
      ready,
      blocked: ready ? null : `等待 ${waiting.join(', ')}`,
      suggested,
      candidates,
    }
  })

  return ok({ teamId: scope.teamId, runId: scope.runId ?? null, concurrency, tasks: rows })
}

/**
 * 依赖层级：一个任务的层 = 上游任务的最大层 + 1；没有**本 Run 内**上游的任务在第 0 层。
 *
 * 同一层可以并行——这是编排图唯一想表达的东西。指向 Run 之外的任务（手建的上游）不计层，
 * 但仍然会算进"等谁"：`waitingFor` 说的是就绪与否，层级只决定画在哪一列。
 *
 * @param {Map<string, string[]>} depsById 只含本 Run 的任务
 */
function layersOf(depsById) {
  /** @type {Map<string, number>} */
  const depth = new Map()
  /** @param {string} id @param {Set<string>} visiting */
  const depthOf = (id, visiting) => {
    const known = depth.get(id)
    if (known !== undefined) return known
    // 环是别处（DAG 校验）的事；这里撞到就按 0 算，宁可画错一列也不死循环
    if (visiting.has(id)) return 0
    visiting.add(id)
    let max = -1
    for (const dep of depsById.get(id) ?? []) {
      if (!depsById.has(dep)) continue
      max = Math.max(max, depthOf(dep, visiting))
    }
    visiting.delete(id)
    const value = max + 1
    depth.set(id, value)
    return value
  }
  for (const id of depsById.keys()) depthOf(id, new Set())
  return depth
}

/**
 * 一次 Run 的**编排视图**（契约 07 §七 · 面板）—— 纯派生，不写任何事件。
 *
 * 队长要"布局整个编排"，但手上只有 `myteam_plan` 的一段文本。面板把它画出来：
 * 按依赖层级分层（同层可并行），每个任务带状态、在谁手上、以及"建议派给谁、为什么"。
 *
 * **建议复用 `rankCandidates`，不另写一套排序**：两处说的"合适"必须是同一件事，
 * 否则面板推荐的队长不采纳、队长采纳的面板不推荐。团队读不出来时（例如已解散）只丢建议、
 * 保留编排——编排是任务侧的事实，团队是派活的前提，不是画图的前提。
 *
 * @param {import('./projection/core.js').Projection} projection
 * @param {string} runId
 * @param {{ concurrency?: number, withCandidates?: boolean }} [options]
 */
export function planRun(projection, runId, options = {}) {
  const record = projection.entities.get(`run__${runId}`)
  if (!record || record.state !== ENTITY_STATE.OK) return fail('NOT_FOUND', `run "${runId}" does not exist or cannot be read`)
  const run = record.data

  const allTasks = listOf(projection, 'task').filter((item) => item.state === ENTITY_STATE.OK)
  const mapped = new Set((run.taskMap ?? []).flatMap((entry) => entry.taskIds ?? []))
  // 老任务可能没有 runId 字段：taskMap 里点过名也算本 Run 的
  const mine = allTasks.filter((item) => item.data.runId === runId || mapped.has(item.id))
  const statusOf = new Map(allTasks.map((item) => [item.id, item.data.status]))
  const mineIds = new Set(mine.map((item) => item.id))

  const teamRecord = projection.entities.get(`team__${run.teamId}`)
  const teamConcurrency = teamRecord?.state === ENTITY_STATE.OK ? /** @type {any} */ (teamRecord).data?.concurrency : null
  const concurrency =
    Number.isInteger(options.concurrency) && Number(options.concurrency) >= 1
      ? Number(options.concurrency)
      : Number.isInteger(teamConcurrency) && teamConcurrency >= 1
        ? /** @type {number} */ (teamConcurrency)
        : DEFAULT_CONCURRENCY

  /** @type {Map<string, any>} */
  const suggestionRows = new Map()
  let suggestionError = null
  // 不传 runId：老任务可能没有 runId 字段，按 Run 过滤会漏掉它们；取回来再按本 Run 挑
  const ranked = rankCandidates(projection, { teamId: run.teamId, concurrency })
  if (ranked.ok) {
    for (const row of ranked.value.tasks) if (mineIds.has(row.taskId)) suggestionRows.set(row.taskId, row)
  } else {
    suggestionError = `${ranked.error.code} — ${ranked.error.message}`
  }

  /** @type {Map<string, string[]>} */
  const depsById = new Map(mine.map((item) => [item.id, [...(item.data.deps ?? [])]]))
  const depth = layersOf(depsById)

  const tasks = mine.map((item) => {
    const data = item.data
    const waitingFor = (data.deps ?? []).filter((/** @type {string} */ dep) => statusOf.get(dep) !== 'done')
    const ready = waitingFor.length === 0
    const row = suggestionRows.get(item.id) ?? null
    const suggestedId = row?.suggested ?? null
    const best = row?.candidates?.[0] ?? null
    return {
      id: item.id,
      title: data.title,
      templateKey: data.templateKey ?? null,
      zone: data.zone ?? null,
      roleId: data.templateRoleId ?? null,
      status: data.status,
      view: viewColumn(data, ready),
      ready,
      waitingFor,
      assignee: data.assignee?.memberId ?? null,
      layer: depth.get(item.id) ?? 0,
      suggestion: suggestedId
        ? {
            memberId: suggestedId,
            reason: row?.candidates?.find((/** @type {any} */ candidate) => candidate.memberId === suggestedId)?.reason ?? null,
          }
        : null,
      // "就绪但没建议"是一个要说清的状态：没人、暂停、满并发，理由取排第一的候选人的
      noSuggestion: ready && row && !suggestedId ? (best?.reason ?? '没有在册成员') : null,
      candidates: options.withCandidates === true ? (row?.candidates ?? []).map(({ memberId, reason }) => ({ memberId, reason })) : undefined,
    }
  })

  const layerCount = tasks.reduce((max, task) => Math.max(max, task.layer + 1), 0)
  const layers = Array.from({ length: layerCount }, (_, index) => ({
    index,
    tasks: tasks.filter((task) => task.layer === index).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
  }))

  const count = (/** @type {string} */ status) => tasks.filter((task) => task.status === status).length
  return ok({
    runId,
    teamId: run.teamId ?? null,
    workflowId: run.workflowId ?? null,
    status: run.status,
    concurrency,
    layers,
    tasks,
    suggestionError,
    totals: {
      total: tasks.length,
      done: count('done'),
      running: count('running'),
      gate: count('gate'),
      planned: count('planned'),
      cancelled: count('cancelled'),
      ready: tasks.filter((task) => task.status === 'planned' && task.ready).length,
      blocked: tasks.filter((task) => task.status === 'planned' && !task.ready).length,
      unassigned: tasks.filter((task) => task.status === 'planned' && !task.assignee).length,
    },
  })
}
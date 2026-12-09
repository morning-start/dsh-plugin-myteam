/**
 * 编排用例（契约 07 §五 / §六）：把"可复用的定义"变成"这一次具体的队与任务"。
 *
 * 两条纪律：
 *
 * 1. **一个实体一条事件。** 实例化 N 个任务就是 N 条 `task.created`，按蓝图建队就是
 *    一条 `team.created` + N 条 `member.appointed`；每条都先过 `appendOne` 的"先折后写"，
 *    坏事件不落盘。C3 管的是同一实体的一个动作，这里是"N 个新实体各自诞生"。
 * 2. **中途失败不回滚，如实说明。** 已建的部分保留并逐条列出，由队长决定继续还是收尾
 *    （与"投递失败回滚"同一口径：能回滚的回滚，不能的说清楚）。
 *
 * 定义从哪来：**项目优先、全局兜底**（契约 02/04 TM1，与聘任同一规则），返回里写 `from`。
 */

import { fail, ok } from '../kernel/result.js'
import { BLUEPRINTS_DIR, WORKFLOWS_DIR } from '../kernel/paths.js'
import { expandWorkflow, runMatchesWorkflow } from '../domain/orchestration.js'
import { blueprintHashOf, validateBlueprint } from '../domain/blueprint.js'
import { validateWorkflow, workflowHashOf } from '../domain/workflow.js'
import { ENTITY_STATE } from '../domain/projection/core.js'
import { createDefinitionRepository } from './definition-repository.js'

/**
 * @param {{
 *   runtime: any,
 *   teams: any,
 *   tasks: any,
 *   runs: any,
 *   ids: { next: (kind: string) => string },
 *   agents?: any,
 *   globalBlueprints: { read: (id: string) => Promise<any> },
 *   globalWorkflows: { read: (id: string) => Promise<any> },
 * }} deps
 */
export function createOrchestrationCommands(deps) {
  /** @param {any} actor */
  function requireCaptain(actor) {
    if (actor?.kind !== 'captain') return fail('FORBIDDEN', 'only the captain instantiates workflows or teams from blueprints')
    return ok(undefined)
  }

  /**
   * 读一份定义：项目 → 全局。读不到就如实报，**不猜**。
   * @param {'workflow' | 'blueprint'} kind
   * @param {string} id
   * @param {string} root
   */
  async function readDefinition(kind, id, root) {
    const validate = kind === 'workflow' ? validateWorkflow : validateBlueprint
    const hashOf = kind === 'workflow' ? workflowHashOf : blueprintHashOf
    const label = kind === 'workflow' ? '工作流' : '蓝图'
    const folder = kind === 'workflow' ? 'workflows' : 'blueprints'
    // `runtime.definitionsFor(root)` 给的是 **DefinitionStore**（根 = `<root>/.myteam`），
    // 不是 `{role, blueprint, workflow}` 那一组仓库。真机踩过：把它当仓库用，
    // `repos?.[kind]` 恒为 undefined，于是项目定义从来没被读过、永远回退全局库。
    const store = typeof deps.runtime?.definitionsFor === 'function' ? deps.runtime.definitionsFor(root) : null
    if (store) {
      const projectRepo = createDefinitionRepository({
        definitions: store,
        dir: kind === 'workflow' ? WORKFLOWS_DIR : BLUEPRINTS_DIR,
        validate,
        hashOf,
        label: kind,
      })
      const read = await projectRepo.read(id)
      if (read.ok) return ok({ value: read.value, from: 'project' })
      // NOT_FOUND → 回退全局；其它错误（坏文件）**不回退**：拿别的来顶替等于掩盖
      if (read.error?.code !== 'NOT_FOUND') return fail(read.error.code, read.error.message)
    }
    const globalRepo = kind === 'workflow' ? deps.globalWorkflows : deps.globalBlueprints
    if (!globalRepo || typeof globalRepo.read !== 'function') {
      return fail('NOT_FOUND', `${label} "${id}" is not in this project and the global library is not wired`)
    }
    const read = await globalRepo.read(id)
    if (!read.ok) {
      if (read.error?.code === 'NOT_FOUND') {
        return fail(
          'NOT_FOUND',
          `${label} "${id}" is neither in this project's ${folder}/ nor in the global library; ` +
            'check the id, or copy it into the project first' +
            // 诊断：说清项目那一侧到底有没有找过，而不是让人猜
            `（项目定义存储：${store ? '可用' : '不可用'}，root=${root}）`,
        )
      }
      return fail(read.error.code, read.error.message)
    }
    const checked = validate(read.value)
    if (!checked.ok) return fail(checked.error.code, checked.error.message)
    return ok({ value: read.value, from: 'global' })
  }

  /**
   * 读一份角色定义：项目优先、全局兜底（契约 02/04 TM1，与 `myteam_appoint` 同一条规则）。
   * 坏文件**不回退**——拿另一份来顶替等于掩盖。
   * @param {string} root
   * @param {string} roleId
   */
  async function roleDefinitionOf(root, roleId) {
    const projectRoles = deps.runtime?.rolesFor?.(root)
    let loaded = projectRoles ? await projectRoles.read(roleId) : null
    if (loaded && !loaded.ok && loaded.error?.code === 'NOT_FOUND' && typeof deps.globalRoles === 'function') {
      const globalRoles = deps.globalRoles()
      if (globalRoles && typeof globalRoles.read === 'function') loaded = await globalRoles.read(roleId)
    }
    if (!loaded) {
      return fail('NOT_FOUND', `role "${roleId}" cannot be read: this project has no role library and no global library is wired`)
    }
    return loaded
  }

  /**
   * F24 建队（按蓝图）= 一条 `team.created` + 每条聘任一条 `member.appointed`。
   *
   * @param {import('../domain/projection/core.js').Projection} projection
   * @param {any} actor
   * @param {{ name: string, goal: string, captainSession: unknown, teamId?: string, blueprintId: string, zoneMap: { zones: Record<string, readonly string[]> }, sessionForMember?: (spec: { roleId: string, index: number }) => Promise<any> }} input
   * @param {string} root
   */
  async function createTeamFromBlueprint(projection, actor, input, root) {
    const definition = await readDefinition('blueprint', input.blueprintId, root)
    if (!definition.ok) return definition
    const blueprint = /** @type {any} */ (definition).value.value
    /** @type {string} */
    const from = /** @type {any} */ (definition).value.from

    // workflowId 只做存在性检查：实例化是另一个动作，由队长显式发起
    const workflow = await readDefinition('workflow', blueprint.workflowId, root)
    if (!workflow.ok) {
      if (workflow.error.code === 'NOT_FOUND') {
        return fail(
          'NOT_FOUND',
          `blueprint "${blueprint.id}" points at workflow "${blueprint.workflowId}", which cannot be read; ` +
            'fix the blueprint or copy the workflow into this project first',
        )
      }
      return workflow
    }

    const team = await deps.teams.createTeam(projection, actor, {
      teamId: input.teamId,
      name: input.name,
      goal: input.goal,
      captainSession: input.captainSession,
      // 并发闸门：从蓝图 defaults.concurrency 固化到这支队（契约 07 §7.2 R3）
      concurrency: blueprint.defaults?.concurrency ?? 1,
      blueprintId: blueprint.id,
      blueprintHash: blueprint.meta?.contentHash ?? null,
      workflowId: blueprint.workflowId,
    })
    if (!team.ok) return team
    const teamId = team.value.teamId
    const captainActor = { ...actor, teamId }

    /** @type {any[]} */
    const members = []
    /** @type {{ roleId: string, index: number, code: string, message: string }[]} */
    const failed = []
    let current = team.value.projection
    let index = 0
    for (const entry of blueprint.roster ?? []) {
      const count = Number.isInteger(entry?.count) && entry.count >= 1 ? entry.count : 1
      for (let slot = 1; slot <= count; slot += 1) {
        index += 1
        const roleId = /** @type {string} */ (entry.roleId)
        const instanceName = count === 1 ? roleId : `${roleId}-${slot}`
        // 角色：项目 → 全局（与 myteam_appoint 同一条回退）
        // 角色：**项目 → 全局**回退（内置角色在全局库）。真机踩过：只读项目库时，
// `basic-squad` 的 roster（product/engineer/reviewer 都是内置）一个都聘不上，
// 结果建出一个 0 人的队，还报"未聘 3 个 NOT_FOUND"。
        const loaded = await roleDefinitionOf(root, roleId)
        if (!loaded.ok) {
          failed.push({ roleId, index, code: loaded.error.code, message: loaded.error.message })
          continue
        }
        // 会话：能给就给（工具层会把 spawn 注入进来），给不了聘任仍然成立但接不了活
        let sessionRef = null
        if (typeof input.sessionForMember === 'function') {
          const spawned = await input.sessionForMember({ roleId, index })
          if (spawned?.ok) sessionRef = spawned.value.session
          else if (spawned) failed.push({ roleId, index, code: spawned.code ?? 'SPAWN_FAILED', message: spawned.message ?? 'spawn failed' })
        }
        const appointed = await deps.teams.appointMember(current, captainActor, {
          teamId,
          roleId,
          role: loaded.value,
          roles: { read: (/** @type {string} */ id) => roleDefinitionOf(root, id) },
          zoneSubset: entry.zones,
          instanceName,
          zoneMap: input.zoneMap,
          sessionRef,
          blueprintId: blueprint.id,
        })
        if (!appointed.ok) {
          failed.push({ roleId, index, code: appointed.error.code, message: appointed.error.message })
          continue
        }
        current = appointed.value.projection
        members.push({
          roleId,
          instanceName,
          memberId: appointed.value.memberId,
          sessionId: sessionRef?.id ?? null,
          writeSet: appointed.value.event?.payload?.writeSet?.patterns ?? [],
        })
      }
    }

    return ok({
      teamId,
      blueprintId: blueprint.id,
      blueprintHash: blueprint.meta?.contentHash ?? null,
      workflowId: blueprint.workflowId,
      from,
      members,
      failed,
    })
  }

  /**
   * F25 实例化工作流：任务 × N + Run（或补一个已有 Run 的 taskMap）。
   *
   * @param {import('../domain/projection/core.js').Projection} projection
   * @param {any} actor
   * @param {{ workflowId: string, teamId?: string, runId?: string, slots?: Record<string, any> }} input
   * @param {string} root
   */
  async function applyWorkflow(projection, actor, input, root) {
    const authorized = requireCaptain(actor)
    if (!authorized.ok) return authorized
    const teamId = input.teamId ?? actor.teamId
    if (typeof teamId !== 'string' || teamId === '') {
      return fail('INVALID_PAYLOAD', 'workflow instantiation needs a teamId (or a captain with a team)')
    }
    const team = projection.entities.get(`team__${teamId}`)
    if (!team || team.state !== ENTITY_STATE.OK) return fail('NOT_FOUND', `team "${teamId}" does not exist or cannot be read`)
    if (team.data.status !== 'active') {
      return fail('INVALID_TRANSITION', `team "${teamId}" is ${team.data.status}; a dissolved team cannot open a run`)
    }

    const definition = await readDefinition('workflow', input.workflowId, root)
    if (!definition.ok) return definition
    const workflow = /** @type {any} */ (definition).value.value
    const from = /** @type {any} */ (definition).value.from

    let existingRun = null
    if (input.runId !== undefined) {
      const record = projection.entities.get(`run__${input.runId}`)
      if (!record || record.state !== ENTITY_STATE.OK) return fail('NOT_FOUND', `run "${input.runId}" does not exist`)
      if (record.data.status !== 'planned') {
        return fail(
          'INVALID_TRANSITION',
          `run "${input.runId}" is ${record.data.status}; tasks can only be expanded into a planned run (a running plan is already approved)`,
        )
      }
      if (record.data.teamId !== teamId) {
        return fail('INVALID_PAYLOAD', `run "${input.runId}" belongs to team "${record.data.teamId}", not "${teamId}"`)
      }
      const matched = runMatchesWorkflow({ ...record.data, id: input.runId }, workflow)
      if (!matched.ok) return matched
      existingRun = { ...record.data, id: input.runId }
    }

    const expanded = expandWorkflow(workflow, { slots: input.slots })
    if (!expanded.ok) return expanded
    const plan = /** @type {any} */ (expanded).value

    const zones = await deps.runtime.zoneMap(root)
    if (!zones.ok) return zones

    // 任务里要记 runId，所以 Run 的 id 必须先定下来
    const runId = existingRun ? existingRun.id : input.runId ?? deps.ids.next('run')

    /** @type {{ instanceKey: string, taskId: string, title: string, roleId: string, zone: string | null, deps: string[], gates: string[] }[]} */
    const tasks = []
    /** @type {{ instanceKey: string, code: string, message: string }[]} */
    const failedTasks = []
    /** @type {Map<string, string>} */
    const idByInstance = new Map()
    let current = projection

    for (const instance of plan.instances) {
      const deps1 = instance.deps.map((/** @type {string} */ key) => idByInstance.get(key)).filter(Boolean)
      if (deps1.length !== instance.deps.length) {
        // 上游那一条没建成：这一条也建不了（依赖不存在）。如实记下，不建半截的"无依赖"任务
        failedTasks.push({
          instanceKey: instance.instanceKey,
          code: 'NOT_FOUND',
          message: `upstream instance(s) ${instance.deps.join(', ')} were not created, so this task was not created either`,
        })
        continue
      }
      const taskId = deps.ids.next('task')
      const created = await deps.tasks.createTask(current, actor, {
        taskId,
        title: instance.title,
        acceptance: instance.acceptance,
        zone: instance.zone,
        deps: deps1,
        templateKey: instance.templateKey,
        templateRoleId: instance.roleId,
        runId,
        zoneMap: zones.value,
      })
      if (!created.ok) {
        failedTasks.push({ instanceKey: instance.instanceKey, code: created.error.code, message: created.error.message })
        continue
      }
      current = created.value.projection
      idByInstance.set(instance.instanceKey, taskId)
      tasks.push({
        instanceKey: instance.instanceKey,
        taskId,
        title: instance.title,
        roleId: instance.roleId,
        zone: instance.zone,
        deps: deps1,
        gates: instance.gates,
      })
    }

    // 一条任务都没建成：不建空 Run（RUN_NOT_READY 的规则不让空 Run 完成，建了只会留下一个死壳）
    if (tasks.length === 0) {
      return fail(
        failedTasks[0]?.code ?? 'INVALID_PAYLOAD',
        `no task could be created from workflow "${workflow.id}": ` +
          failedTasks.map((item) => `${item.instanceKey}=${item.code}: ${item.message}`).join('; '),
      )
    }

    /** 真正建成的模板 → 任务 id（失败的实例不写进 taskMap：它不存在） */
    const builtMap = plan.taskMap
      .map((/** @type {any} */ entry) => ({
        templateKey: entry.templateKey,
        taskIds: entry.taskIds.map((/** @type {string} */ key) => idByInstance.get(key)).filter(Boolean),
      }))
      .filter((/** @type {any} */ entry) => entry.taskIds.length > 0)

    const warnings = []
    if (failedTasks.length > 0) {
      warnings.push(`${failedTasks.length} 个实例没有建成：${failedTasks.map((item) => `${item.instanceKey}(${item.code})`).join(', ')}`)
    }
    const unenforced = (workflow.gates ?? []).filter((/** @type {string} */ gate) => gate !== 'review')
    if (unenforced.length > 0) {
      warnings.push(`门禁 ${unenforced.join(' / ')} 目前只是标签，运行时不强制执行（v1 只强制 review）`)
    }

    if (existingRun) {
      const updated = await deps.runs.updateRun(current, actor, { runId, taskMapDelta: { set: builtMap } })
      if (!updated.ok) return updated
      current = updated.value.projection
    } else {
      const revision = workflow.meta?.version
      const created = await deps.runs.createRun(current, actor, {
        runId,
        teamId,
        workflowId: workflow.id,
        workflowRevision: revision,
        workflowHash: workflowHashOf(workflow),
        configRev: 1,
        completionCondition: workflow.completionCondition,
      })
      if (!created.ok) return created
      current = created.value.projection
      const mapped = await deps.runs.updateRun(current, actor, { runId, taskMapDelta: { set: builtMap } })
      if (!mapped.ok) return mapped
      current = mapped.value.projection
    }

    return ok({
      runId,
      workflowId: workflow.id,
      workflowRevision: workflow.meta?.version ?? null,
      from,
      tasks,
      failed: failedTasks,
      warnings,
      projection: current,
    })
  }

  return { applyWorkflow, createTeamFromBlueprint, readDefinition }
}
/**
 * 任务的**规则**（F8 / F9，T1 / T7）—— 纯函数。
 *
 * ## 依赖图是项目级的，不是团队级的
 *
 * `Task` 模型里**没有 `teamId`**（04 §3.6），任务属于项目。所以"跨团队依赖"不是一条特殊规则，
 * 而是"图天生是项目级"的自然结果：A 队的人做 t1、B 队的人做 t2，而 t2 依赖 t1 —— 中间没有东西要跨。
 *
 * 反过来才是坑：**先按团队过滤再判环**，会得到"每条队内都无环、整体却有环"。
 * 这里的 `taskNodes` 一律吃整个投影，不接 teamId 参数。
 *
 * ## 图不完整时不许判
 *
 * 只要有任何一个任务实体是 `unavailable`（断号/坏记录），它的 `deps` 就是**未知**的。
 * 在未知的图上判环，结论是"看起来无环"——那比报错更糟。所以这里一律 `ENTITY_UNAVAILABLE`
 * 并点名坏掉的那几个，让人类修（C29）。
 */

import { fail, ok } from '../kernel/result.js'
import { validateDependencies } from './dag.js'
import { ENTITY_STATE, listOf } from './projection/core.js'

/** 存储态里已经没有出边的两个。 */
const FINAL = Object.freeze(['done', 'cancelled'])

/** @param {unknown} value */
const isNonEmptyString = (value) => typeof value === 'string' && value.trim() !== ''

/**
 * 全项目的任务节点（给 `dag.validateDependencies` 用）。
 * @param {import('./projection/core.js').Projection} projection
 */
export function taskNodes(projection) {
  return listOf(projection, 'task')
    .filter((record) => record.state === ENTITY_STATE.OK)
    .map((record) => ({ id: record.id, deps: [...(record.data.deps ?? [])] }))
}

/**
 * 图里有没有坏掉的任务。有就不许判环 —— 它的依赖是未知的，不是空的。
 * @param {import('./projection/core.js').Projection} projection
 */
export function requireCompleteGraph(projection) {
  const broken = listOf(projection, 'task').filter((record) => record.state !== ENTITY_STATE.OK)
  if (broken.length > 0) {
    return fail(
      'ENTITY_UNAVAILABLE',
      `the task graph is incomplete because ${broken.map((record) => record.id).join(', ')} ` +
        'cannot be read; a cycle check on unknown dependencies would answer "looks fine". ' +
        'Repair those tasks first (C29)',
    )
  }
  return ok(undefined)
}

/**
 * 取一个可读的任务，**把"不存在"和"存在但坏了"分开**。
 *
 * 分开的理由很实：`NOT_FOUND` 会让人去"新建一个"，而真相是那条记录坏了、要人修（C29）。
 * 同一条 message 里带上 record.reason，用户才知道该修什么。
 *
 * 导出是因为分配（F10）要用同一套消息口径——两处各写一份，迟早一处说"不存在"、一处说"读不出"。
 *
 * @param {import('./projection/core.js').Projection} projection
 * @param {string} id
 * @param {string} role 用在消息里："task" / "dependency"
 * @returns {{ ok: true, value: any } | { ok: false, error: { code: string, message: string, retryable: boolean } }}
 */
export function requireTask(projection, id, role) {
  const record = projection.entities.get(`task__${id}`)
  if (!record) return fail('NOT_FOUND', `${role} "${id}" does not exist in this project`)
  if (record.state !== ENTITY_STATE.OK) {
    return fail(
      'ENTITY_UNAVAILABLE',
      `${role} "${id}" exists but cannot be read (${record.reason?.message ?? 'no reason recorded'}); ` +
        'repair it first - creating a new task would leave its history behind (C29)',
    )
  }
  return ok(record.data)
}

/**
 * 契约 07 §四：任务从哪来。三个字段都可选、**只记引用不解析**——
 * 手建任务不受影响；角色 / Run 是否存在留给聘任与派活时判。
 * @param {Record<string, unknown>} spec
 */
function planningFields(spec) {
  /** @type {Record<string, unknown>} */
  const out = {}
  const optional = [
    ['templateKey', 'templateKey'],
    ['templateRoleId', 'templateRoleId'],
    ['runId', 'runId'],
  ]
  for (const [source, target] of optional) {
    const value = spec[source]
    if (value === undefined || value === null) continue
    if (!isNonEmptyString(value)) {
      return fail('INVALID_PAYLOAD', `task.created ${target} must be a non-empty string when given`)
    }
    out[target] = /** @type {string} */ (value).trim()
  }
  return ok(out)
}

/**
 * F8 建任务。返回 `task.created` 的 payload。
 *
 * @param {import('./projection/core.js').Projection} projection
 * @param {{ taskId: string, title: string, acceptance: readonly string[], priority?: number, zone?: string | null, deps?: readonly string[], templateKey?: string, templateRoleId?: string, runId?: string, zoneMap: { zones: Record<string, readonly string[]> } }} spec
 * @returns {{ ok: true, value: object } | { ok: false, error: { code: string, message: string, retryable: boolean } }}
 */
export function planTaskCreation(projection, spec) {
  if (!isNonEmptyString(spec.title)) {
    return fail('INVALID_PAYLOAD', 'a task needs a title')
  }
  const acceptance = Array.isArray(spec.acceptance) ? spec.acceptance : []
  if (acceptance.length === 0 || acceptance.some((item) => !isNonEmptyString(item))) {
    // AC 是"完成"唯一的判据；空 AC 的任务永远无法被正当完成
    return fail('INVALID_PAYLOAD', 'a task needs at least one non-empty acceptance criterion')
  }

  const priority = spec.priority ?? 1
  if (![0, 1, 2].includes(priority)) {
    return fail('INVALID_PAYLOAD', `priority must be 0, 1 or 2, got ${String(priority)}`)
  }

  if (spec.zone !== undefined && spec.zone !== null) {
    // F8：可空；给了就必须是项目 zone 映射里存在的那个名字
    if (!Object.prototype.hasOwnProperty.call(spec.zoneMap?.zones ?? {}, spec.zone)) {
      return fail('ZONE_UNRESOLVED', `zone "${spec.zone}" is not mapped in this project's project.json`)
    }
  }

  if (projection.entities.has(`task__${spec.taskId}`)) {
    return fail('ALREADY_EXISTS', `task "${spec.taskId}" already exists; pick another id`)
  }

  const deps = [...new Set(spec.deps ?? [])]
  if (deps.includes(spec.taskId)) {
    return fail('DEPENDENCY_CYCLE', `task "${spec.taskId}" cannot depend on itself (${spec.taskId} -> ${spec.taskId})`)
  }
  for (const dep of deps) {
    const target = requireTask(projection, dep, 'dependency')
    if (!target.ok) return target
  }

  const complete = requireCompleteGraph(projection)
  if (!complete.ok) return complete

  const candidate = [...taskNodes(projection), { id: spec.taskId, deps }]
  const verdict = validateDependencies(candidate)
  if (!verdict.ok) return verdict

  const extra = planningFields(spec)
  if (!extra.ok) return extra

  return ok({
    title: spec.title.trim(),
    acceptance: acceptance.map((item) => item.trim()),
    priority,
    zone: spec.zone ?? null,
    deps,
    .../** @type {any} */ (extra).value,
  })
}

/**
 * F9 连依赖。返回 `{ changed, dep }`；`changed:false` 表示"本来就有"，调用方不该写事件。
 *
 * @param {import('./projection/core.js').Projection} projection
 * @param {{ taskId: string, dep: string }} spec
 * @returns {{ ok: true, value: { changed: boolean, dep: string } } | { ok: false, error: { code: string, message: string, retryable: boolean } }}
 */
export function planDependency(projection, spec) {
  const task = requireTask(projection, spec.taskId, 'task')
  if (!task.ok) return task
  const data = /** @type {any} */ (task).value
  if (FINAL.includes(data.status)) {
    return fail('INVALID_TRANSITION', `task "${spec.taskId}" is ${data.status}; dependencies cannot change on a finished task`)
  }
  if (spec.dep === spec.taskId) {
    return fail('DEPENDENCY_CYCLE', `task "${spec.taskId}" cannot depend on itself (${spec.taskId} -> ${spec.taskId})`)
  }
  const dep = requireTask(projection, spec.dep, 'dependency')
  if (!dep.ok) return dep
  if ((data.deps ?? []).includes(spec.dep)) {
    return ok({ changed: false, dep: spec.dep })
  }

  const complete = requireCompleteGraph(projection)
  if (!complete.ok) return complete

  // 试连之后再看：环路径由 dag 算，它会给出一整条 `a -> b -> a`
  const candidate = taskNodes(projection).map((node) =>
    node.id === spec.taskId ? { ...node, deps: [...node.deps, spec.dep] } : node,
  )
  const verdict = validateDependencies(candidate)
  if (!verdict.ok) return verdict

  return ok({ changed: true, dep: spec.dep })
}

/**
 * F9 的另一半：去掉一条依赖。没有这条依赖就当没发生（不写事件）。
 * @param {import('./projection/core.js').Projection} projection
 * @param {{ taskId: string, dep: string }} spec
 */
export function planDependencyRemoval(projection, spec) {
  const task = requireTask(projection, spec.taskId, 'task')
  if (!task.ok) return task
  const data = /** @type {any} */ (task).value
  if (FINAL.includes(data.status)) {
    return fail('INVALID_TRANSITION', `task "${spec.taskId}" is ${data.status}; dependencies cannot change on a finished task`)
  }
  if (!(data.deps ?? []).includes(spec.dep)) {
    return ok({ changed: false, dep: spec.dep })
  }
  return ok({ changed: true, dep: spec.dep })
}
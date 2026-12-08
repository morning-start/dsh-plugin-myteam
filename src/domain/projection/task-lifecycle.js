/**
 * task 的**生命周期**部分（目录 #10–#13、#19）：建、改、加依赖、去依赖、取消。
 *
 * 与 `task-attempt.js` 分开的理由：屏幕上看是同一张任务表，但两边的读写模式完全不同 ——
 * 这一半每次只改自己的字段，另一半要跟 attempts / verdicts / 证据打交道。
 * 混在一个文件里，700 行是迟早的事。
 */

import { ok } from '../../kernel/result.js'
import { bad, transition } from './context.js'

/** @param {unknown} priority */
const isPriority = (priority) => [0, 1, 2].includes(/** @type {number} */ (priority))

/** 契约 07 §四：三个可选来源字段，只收字符串；老事件没有它们，所以缺省不写。 */
const ORIGIN_FIELDS = Object.freeze(['templateKey', 'templateRoleId', 'runId'])

export const taskLifecycleReducers = {
  'task.created'(data, payload, event) {
    if (data) return bad('task.created on a task that already exists')
    if (typeof payload?.title !== 'string' || payload.title.trim() === '') return bad('task.created needs a title')
    if (!Array.isArray(payload?.acceptance) || payload.acceptance.length === 0) {
      // AC 至少一条，否则"完成"永远没法判
      return bad('task.created needs at least one acceptance criterion')
    }
    const priority = payload?.priority ?? 1
    if (!isPriority(priority)) return bad(`priority must be 0, 1 or 2, got ${String(priority)}`)
    /** @type {Record<string, string>} */
    const origin = {}
    for (const field of ORIGIN_FIELDS) {
      const value = payload?.[field]
      if (value === undefined) continue
      if (typeof value !== 'string' || value.trim() === '') return bad(`task.created ${field} must be a non-empty string`)
      origin[field] = value
    }
    return ok({
      id: event.entity.id,
      title: payload.title.trim(),
      acceptance: [...payload.acceptance],
      status: 'planned',
      priority,
      zone: payload.zone ?? null,
      deps: [...new Set(payload.deps ?? [])],
      ...origin,
      assignee: null,
      attempts: [],
      verdicts: [],
      createdAt: event.at,
      updatedAt: event.at,
    })
  },

  'task.updated'(data, _payload, event) {
    if (!data) return bad('task.updated on a task that does not exist')
    if (data.status === 'done' || data.status === 'cancelled') return bad('a finished task cannot be edited')
    /** @type {any} */
    const next = { ...data, updatedAt: event.at }
    const payload = _payload ?? {}
    if (payload.title !== undefined) next.title = payload.title
    if (payload.acceptance !== undefined) {
      if (!Array.isArray(payload.acceptance) || payload.acceptance.length === 0) return bad('acceptance cannot become empty')
      next.acceptance = [...payload.acceptance]
    }
    if (payload.priority !== undefined) {
      if (!isPriority(payload.priority)) return bad(`priority must be 0, 1 or 2, got ${String(payload.priority)}`)
      next.priority = payload.priority
    }
    if (payload.zone !== undefined) next.zone = payload.zone
    return ok(next)
  },

  'task.dep.added'(data, payload, event) {
    if (!data) return bad('task.dep.added on a task that does not exist')
    if (typeof payload?.dep !== 'string') return bad('task.dep.added needs a dep')
    if (data.deps.includes(payload.dep)) return ok(data) // 幂等：重复加同一条不是错，但也不该多一条
    return ok({ ...data, deps: [...data.deps, payload.dep], updatedAt: event.at })
  },

  'task.dep.removed'(data, payload, event) {
    if (!data) return bad('task.dep.removed on a task that does not exist')
    if (typeof payload?.dep !== 'string') return bad('task.dep.removed needs a dep')
    if (!data.deps.includes(payload.dep)) return ok(data)
    return ok({ ...data, deps: data.deps.filter((/** @type {string} */ dep) => dep !== payload.dep), updatedAt: event.at })
  },

  'task.archived'(data, payload, event) {
    if (!data) return bad('task.archived on a task that does not exist')
    if (data.status !== 'done') return fail('INVALID_TRANSITION', 'only a done task can be archived')
    if (data.archivedAt) return fail('INVALID_TRANSITION', 'task is already archived')
    return ok({ ...data, archivedAt: event.at })
  },

  'task.cancelled'(data, payload, event) {
    if (!data) return bad('task.cancelled on a task that does not exist')
    const target = transition(data, 'cancel')
    if (!target.ok) return target
    return ok({
      ...data,
      status: target.value,
      cancelledReason: payload?.reason ?? null,
      // assignee 留着当历史；cancelled 不解除下游（T6），那是 dag 的事
      updatedAt: event.at,
    })
  },
}
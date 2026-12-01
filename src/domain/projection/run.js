/**
 * run 的 reducer（目录 #24–#28，04 §3.14）。
 *
 * Run 是**项目实例**，不是定义：它只记「按哪份工作流快照、完成条件是什么、
 * 模板键映射到哪些任务」。任务状态仍在 task 实体里，这里不复制（RN5）。
 *
 * 状态机很小：planned → running → completed，planned/running → cancelled；
 * 终态只读。所有边都在这里显式写一次，不另开第二张表。
 */

import { ok } from '../../kernel/result.js'
import { runTransition } from '../run.js'
import { bad } from './context.js'

/** @param {unknown} value */
const isNonEmptyString = (value) => typeof value === 'string' && value.trim() !== ''

/** @param {unknown} value */
const isPositiveInt = (value) => Number.isInteger(value) && Number(value) >= 1

/** @param {unknown} value */
const isStringArray = (value) => Array.isArray(value) && value.every((item) => typeof item === 'string')

/**
 * 把 taskMap 数组收成「templateKey → taskIds」的 Map，顺便校验。
 * 不接受重复 templateKey；同一模板的任务 id 去重后仍然非空。
 * @param {unknown} entries
 * @returns {{ ok: true, value: Map<string, string[]> } | { ok: false, error: { code: string, message: string, retryable: boolean } }}
 */
function readTaskMap(entries) {
  if (!Array.isArray(entries)) return bad('taskMap must be an array of { templateKey, taskIds }')
  /** @type {Map<string, string[]>} */
  const map = new Map()
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object') return bad('taskMap entries must be objects')
    const templateKey = /** @type {any} */ (entry).templateKey
    const taskIds = /** @type {any} */ (entry).taskIds
    if (!isNonEmptyString(templateKey)) return bad('taskMap entry needs a non-empty templateKey')
    if (!isStringArray(taskIds) || taskIds.length === 0) return bad(`taskMap ${templateKey} needs at least one taskId`)
    if (map.has(templateKey)) return bad(`taskMap has a duplicate templateKey: ${templateKey}`)
    if (new Set(taskIds).size !== taskIds.length) return bad(`taskMap ${templateKey} has duplicate taskIds`)
    map.set(templateKey, [...taskIds])
  }
  return { ok: true, value: map }
}

/** @param {Map<string, string[]>} map */
const taskMapArray = (map) =>
  [...map.entries()]
    .map(([templateKey, taskIds]) => ({ templateKey, taskIds: [...taskIds] }))
    .sort((a, b) => (a.templateKey < b.templateKey ? -1 : a.templateKey > b.templateKey ? 1 : 0))

export const runReducers = {
  'run.created'(data, payload, event) {
    if (data) return bad('run.created on a run that already exists')
    if (!isNonEmptyString(payload?.teamId)) return bad('run.created needs teamId')
    if (!isNonEmptyString(payload?.workflowId)) return bad('run.created needs workflowId')
    if (!isPositiveInt(payload?.workflowRevision)) return bad('run.created needs a positive workflowRevision')
    if (!isNonEmptyString(payload?.workflowHash)) return bad('run.created needs workflowHash')
    if (!isPositiveInt(payload?.configRev)) return bad('run.created needs a positive configRev')
    if (!isNonEmptyString(payload?.completionCondition)) return bad('run.created needs a completionCondition')
    if (payload?.completionRevision !== undefined && payload.completionRevision !== 1) {
      return bad('run.created starts completionRevision at 1')
    }
    return ok({
      id: event.entity.id,
      teamId: payload.teamId,
      workflowId: payload.workflowId,
      workflowRevision: payload.workflowRevision,
      workflowHash: payload.workflowHash,
      status: 'planned',
      completionCondition: payload.completionCondition.trim(),
      completionRevision: 1,
      taskMap: [],
      configRev: payload.configRev,
      createdAt: event.at,
      updatedAt: event.at,
    })
  },

  'run.started'(data, _payload, event) {
    if (!data) return bad('run.started on a run that does not exist')
    const target = runTransition(data.status, 'start')
    if (!target.ok) return target
    return ok({ ...data, status: target.value, startedAt: event.at, updatedAt: event.at })
  },

  'run.updated'(data, payload, event) {
    if (!data) return bad('run.updated on a run that does not exist')
    if (data.status !== 'planned' && data.status !== 'running') {
      return bad(`a finished run cannot be updated (status=${data.status})`)
    }
    const input = payload ?? {}
    const hasAny =
      input.completionCondition !== undefined ||
      input.completionRevision !== undefined ||
      input.taskMapDelta !== undefined ||
      input.configRev !== undefined
    if (!hasAny) return bad('run.updated needs at least one field')

    /** @type {any} */
    const next = { ...data, updatedAt: event.at }

    const conditionChanged =
      input.completionCondition !== undefined && input.completionCondition !== data.completionCondition
    if (input.completionCondition !== undefined) {
      if (!isNonEmptyString(input.completionCondition)) return bad('completionCondition cannot be empty')
      next.completionCondition = input.completionCondition.trim()
    }
    if (conditionChanged) {
      if (!isPositiveInt(input.completionRevision) || input.completionRevision !== data.completionRevision + 1) {
        return bad(
          `a condition change must advance completionRevision by exactly 1 (had ${data.completionRevision})`,
        )
      }
      next.completionRevision = input.completionRevision
    } else if (input.completionRevision !== undefined && input.completionRevision !== data.completionRevision) {
      return bad('completionRevision changed without a condition change')
    }

    if (input.configRev !== undefined) {
      if (!isPositiveInt(input.configRev)) return bad('configRev must be a positive integer')
      next.configRev = input.configRev
    }

    if (input.taskMapDelta !== undefined) {
      const delta = input.taskMapDelta
      if (!delta || typeof delta !== 'object') return bad('taskMapDelta must be an object')
      const map = new Map(data.taskMap.map((/** @type {any} */ entry) => [entry.templateKey, [...entry.taskIds]]))
      const remove = /** @type {any} */ (delta).remove
      if (remove !== undefined) {
        if (!isStringArray(remove)) return bad('taskMapDelta.remove must be an array of templateKey strings')
        for (const key of remove) {
          if (!isNonEmptyString(key)) return bad('taskMapDelta.remove contains an empty templateKey')
          map.delete(key)
        }
      }
      const set = /** @type {any} */ (delta).set
      if (set !== undefined) {
        if (!Array.isArray(set)) return bad('taskMapDelta.set must be an array')
        const parsed = readTaskMap(set)
        if (!parsed.ok) return parsed
        for (const [key, ids] of parsed.value) map.set(key, ids)
      }
      next.taskMap = taskMapArray(map)
    }

    return ok(next)
  },

  'run.completed'(data, payload, event) {
    if (!data) return bad('run.completed on a run that does not exist')
    const target = runTransition(data.status, 'complete')
    if (!target.ok) return target
    if (!Number.isInteger(payload?.completionRevision) || payload.completionRevision !== data.completionRevision) {
      return bad(
        `run.completed must name the current completionRevision (${data.completionRevision}); ` +
          'changing the condition after it was judged is a new revision, not a completion',
      )
    }
    return ok({ ...data, status: target.value, completedAt: event.at, updatedAt: event.at })
  },

  'run.cancelled'(data, payload, event) {
    if (!data) return bad('run.cancelled on a run that does not exist')
    const target = runTransition(data.status, 'cancel')
    if (!target.ok) return target
    if (!isNonEmptyString(payload?.reason)) return bad('run.cancelled needs a reason')
    return ok({
      ...data,
      status: target.value,
      cancelReason: payload.reason.trim(),
      cancelledAt: event.at,
      updatedAt: event.at,
    })
  },
}
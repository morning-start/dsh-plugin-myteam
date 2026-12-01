/**
 * knowledge 的 reducer（目录 #29–#33，04 §3.15）。
 *
 * 知识是**项目实例**：提案 → 采纳 / 拒绝 → 修订 / 取代。
 * 「可能过期」不在数据里——它是视图根据来源任务与证据算出来的（KN4）。
 *
 * 状态机只有五条边，全部在这里显式写：
 *   proposed → adopted / rejected / superseded
 *   adopted  → superseded
 *   （adopted 的正文修改走 revised，revision +1；它不是状态变化）
 */

import { fail, ok } from '../../kernel/result.js'
import { bad } from './context.js'

/** @param {unknown} value */
const isNonEmptyString = (value) => typeof value === 'string' && value.trim() !== ''

/** @param {unknown} value */
const isStringArray = (value) => Array.isArray(value) && value.every((item) => typeof item === 'string')

/** @param {unknown} value */
const hasOnlyStrings = (value) => isStringArray(value) && new Set(value).size === value.length

/**
 * @param {unknown} value
 * @returns {{ ok: true, value: string[] } | { ok: false, error: { code: string, message: string, retryable: boolean } }}
 */
function readIdList(value, label) {
  if (!hasOnlyStrings(value)) return bad(`${label} must be an array of unique id strings`)
  return { ok: true, value: [.../** @type {string[]} */ (value)] }
}

export const knowledgeReducers = {
  'knowledge.proposed'(data, payload, event) {
    if (data) return bad('knowledge.proposed on an entry that already exists')
    if (!isNonEmptyString(payload?.title)) return bad('knowledge.proposed needs a title')
    if (!isNonEmptyString(payload?.body)) return bad('knowledge.proposed needs a body')
    const evidence = readIdList(payload?.evidenceIds ?? [], 'evidenceIds')
    if (!evidence.ok) return evidence
    const sources = readIdList(payload?.sourceTaskIds ?? [], 'sourceTaskIds')
    if (!sources.ok) return sources
    return ok({
      id: event.entity.id,
      title: payload.title.trim(),
      body: payload.body.trim(),
      status: 'proposed',
      revision: event.revision,
      evidenceIds: evidence.value,
      sourceTaskIds: sources.value,
      proposedBy: event.actor,
      adoptedBy: null,
      supersededBy: null,
      createdAt: event.at,
      updatedAt: event.at,
    })
  },

  'knowledge.adopted'(data, _payload, event) {
    if (!data) return bad('knowledge.adopted on an entry that does not exist')
    if (data.status !== 'proposed') return bad(`knowledge.adopted is only allowed from proposed, got ${data.status}`)
    if (data.evidenceIds.length === 0) {
      return fail('KNOWLEDGE_NOT_READY', 'knowledge.adopted needs at least one evidence id; attach evidence before adopting')
    }
    return ok({
      ...data,
      status: 'adopted',
      revision: event.revision,
      adoptedBy: event.actor,
      updatedAt: event.at,
    })
  },

  'knowledge.rejected'(data, payload, event) {
    if (!data) return bad('knowledge.rejected on an entry that does not exist')
    if (data.status !== 'proposed') return bad(`knowledge.rejected is only allowed from proposed, got ${data.status}`)
    if (!isNonEmptyString(payload?.reason)) return bad('knowledge.rejected needs a reason')
    return ok({
      ...data,
      status: 'rejected',
      revision: event.revision,
      updatedAt: event.at,
    })
  },

  'knowledge.revised'(data, payload, event) {
    if (!data) return bad('knowledge.revised on an entry that does not exist')
    if (data.status !== 'adopted') return bad(`knowledge.revised is only allowed on an adopted entry, got ${data.status}`)
    const input = payload ?? {}
    const hasAny =
      input.title !== undefined ||
      input.body !== undefined ||
      input.evidenceIds !== undefined ||
      input.summary !== undefined
    if (!hasAny) return bad('knowledge.revised needs at least one of title / body / evidenceIds / summary')

    /** @type {any} */
    const next = { ...data, revision: event.revision, updatedAt: event.at }
    if (input.title !== undefined) {
      if (!isNonEmptyString(input.title)) return bad('knowledge title cannot become empty')
      next.title = input.title.trim()
    }
    if (input.body !== undefined) {
      if (!isNonEmptyString(input.body)) return bad('knowledge body cannot become empty')
      next.body = input.body.trim()
    }
    if (input.evidenceIds !== undefined) {
      const evidence = readIdList(input.evidenceIds, 'evidenceIds')
      if (!evidence.ok) return evidence
      if (evidence.value.length === 0) {
        return fail('KNOWLEDGE_NOT_READY', 'an adopted entry must keep at least one evidence id')
      }
      next.evidenceIds = evidence.value
    }
    if (input.summary !== undefined && typeof input.summary !== 'string') {
      return bad('knowledge.revised summary must be a string when present')
    }
    return ok(next)
  },

  'knowledge.superseded'(data, payload, event) {
    if (!data) return bad('knowledge.superseded on an entry that does not exist')
    if (data.status !== 'adopted') return bad(`knowledge.superseded is only allowed on an adopted entry, got ${data.status}`)
    if (!isNonEmptyString(payload?.byEntryId)) return bad('knowledge.superseded needs byEntryId')
    if (payload.byEntryId === data.id) return bad('an entry cannot supersede itself')
    if (!isNonEmptyString(payload?.reason)) return bad('knowledge.superseded needs a reason')
    // 后继条目「存在且 adopted」是**写前**条件，由用例层查（避免 fold 依赖跨实体顺序：
    // 同一毫秒里 orderKey 会先折旧条目的事件，这时后继还没出现）。
    return ok({
      ...data,
      status: 'superseded',
      revision: event.revision,
      supersededBy: payload.byEntryId,
      updatedAt: event.at,
    })
  },
}
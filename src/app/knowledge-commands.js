/**
 * Knowledge 的用例层（04 §3.15 / 01 #29–#33）。
 *
 * 提案可以由成员或队长发起；采纳 / 拒绝 / 修订 / 取代只由队长做。
 * 证据与来源任务在**写之前**先解析——reducer 只校验 shape，不替你查引用。
 */

import { fail, ok } from '../kernel/result.js'
import { createEvent } from '../domain/events.js'
import { applyEvent, ENTITY_STATE } from '../domain/projection/index.js'

/**
 * @param {{ store: import('../ports/ports.js').EventStore, ids: { next: (prefix: string) => string }, clock: { now: () => number } }} deps
 */
export function createKnowledgeCommands(deps) {
  /** @param {any} actor */
  function requireCaptain(actor) {
    if (actor?.kind !== 'captain') return fail('FORBIDDEN', 'only the captain can adopt, reject, revise or supersede knowledge')
    return ok(undefined)
  }

  /** @param {any} actor */
  function requireProposer(actor) {
    if (actor?.kind !== 'member' && actor?.kind !== 'captain') {
      return fail('FORBIDDEN', 'only a member or the captain can propose knowledge')
    }
    return ok(undefined)
  }

  /**
   * @param {import('../domain/projection/core.js').Projection} projection
   * @param {import('../kernel/types.js').EventRecord} event
   */
  async function appendOne(projection, event) {
    // 先纯折一遍：reducer 拒绝时**不写**，而不是"写了再 poison"。
    // 旧用例层是写后折；新模型不沿用——一个坏事件写进去，历史就永久坏了。
    const checked = applyEvent(projection, event)
    if (!checked.ok) return checked
    const record = checked.value.entities.get(`${event.entity.kind}__${event.entity.id}`)
    if (record?.state === ENTITY_STATE.UNAVAILABLE) {
      return fail(record.reason.code, record.reason.message)
    }
    const written = await deps.store.append(event)
    if (!written.ok) return written
    return ok({ event, projection: checked.value })
  }

  /**
   * @param {import('../domain/projection/core.js').Projection} projection
   * @param {string} knowledgeId
   */
  function requireEntry(projection, knowledgeId) {
    const record = projection.entities.get(`knowledge__${knowledgeId}`)
    if (!record || record.state !== ENTITY_STATE.OK) {
      return fail('NOT_FOUND', `knowledge "${knowledgeId}" does not exist or cannot be read`)
    }
    return ok(record)
  }

  /**
   * 引用必须能解析（KN1）。只查存在且可读，不替调用方判断"该不该引用"。
   * @param {import('../domain/projection/core.js').Projection} projection
   * @param {readonly string[]} ids
   * @param {'evidence' | 'task'} kind
   */
  function requireRefs(projection, ids, kind) {
    for (const id of ids) {
      const record = projection.entities.get(`${kind}__${id}`)
      if (!record || record.state !== ENTITY_STATE.OK) {
        return fail('NOT_FOUND', `${kind} "${id}" does not exist or cannot be read`)
      }
    }
    return ok(undefined)
  }

  return {
    /**
     * @param {import('../domain/projection/core.js').Projection} projection
     * @param {any} actor
     * @param {{ knowledgeId?: string, title: string, body: string, evidenceIds?: readonly string[], sourceTaskIds?: readonly string[] }} input
     */
    async proposeKnowledge(projection, actor, input) {
      const authorized = requireProposer(actor)
      if (!authorized.ok) return authorized
      const evidenceIds = [...(input.evidenceIds ?? [])]
      const sourceTaskIds = [...(input.sourceTaskIds ?? [])]
      const evidenceOk = requireRefs(projection, evidenceIds, 'evidence')
      if (!evidenceOk.ok) return evidenceOk
      const tasksOk = requireRefs(projection, sourceTaskIds, 'task')
      if (!tasksOk.ok) return tasksOk

      const knowledgeId = input.knowledgeId ?? deps.ids.next('knowledge')
      const event = createEvent({
        type: 'knowledge.proposed',
        actor,
        at: deps.clock.now(),
        entity: { kind: 'knowledge', id: knowledgeId },
        revision: 1,
        payload: { title: input.title, body: input.body, evidenceIds, sourceTaskIds },
      })
      const written = await appendOne(projection, event)
      if (!written.ok) return written
      return ok({ knowledgeId, .../** @type {any} */ (written).value })
    },

    /**
     * @param {import('../domain/projection/core.js').Projection} projection
     * @param {any} actor
     * @param {{ knowledgeId: string }} input
     */
    async adoptKnowledge(projection, actor, input) {
      const authorized = requireCaptain(actor)
      if (!authorized.ok) return authorized
      const existing = requireEntry(projection, input.knowledgeId)
      if (!existing.ok) return existing
      const event = createEvent({
        type: 'knowledge.adopted',
        actor,
        at: deps.clock.now(),
        entity: { kind: 'knowledge', id: input.knowledgeId },
        revision: existing.value.revision + 1,
        payload: {},
      })
      const written = await appendOne(projection, event)
      if (!written.ok) return written
      return ok({ knowledgeId: input.knowledgeId, .../** @type {any} */ (written).value })
    },

    /**
     * @param {import('../domain/projection/core.js').Projection} projection
     * @param {any} actor
     * @param {{ knowledgeId: string, reason: string }} input
     */
    async rejectKnowledge(projection, actor, input) {
      const authorized = requireCaptain(actor)
      if (!authorized.ok) return authorized
      const existing = requireEntry(projection, input.knowledgeId)
      if (!existing.ok) return existing
      const event = createEvent({
        type: 'knowledge.rejected',
        actor,
        at: deps.clock.now(),
        entity: { kind: 'knowledge', id: input.knowledgeId },
        revision: existing.value.revision + 1,
        payload: { reason: input.reason },
      })
      const written = await appendOne(projection, event)
      if (!written.ok) return written
      return ok({ knowledgeId: input.knowledgeId, .../** @type {any} */ (written).value })
    },

    /**
     * @param {import('../domain/projection/core.js').Projection} projection
     * @param {any} actor
     * @param {{ knowledgeId: string, title?: string, body?: string, evidenceIds?: readonly string[], summary?: string }} input
     */
    async reviseKnowledge(projection, actor, input) {
      const authorized = requireCaptain(actor)
      if (!authorized.ok) return authorized
      const existing = requireEntry(projection, input.knowledgeId)
      if (!existing.ok) return existing
      if (input.evidenceIds !== undefined) {
        const evidenceOk = requireRefs(projection, input.evidenceIds, 'evidence')
        if (!evidenceOk.ok) return evidenceOk
      }
      const { knowledgeId, ...payload } = input
      const event = createEvent({
        type: 'knowledge.revised',
        actor,
        at: deps.clock.now(),
        entity: { kind: 'knowledge', id: knowledgeId },
        revision: existing.value.revision + 1,
        payload,
      })
      const written = await appendOne(projection, event)
      if (!written.ok) return written
      return ok({ knowledgeId, .../** @type {any} */ (written).value })
    },

    /**
     * @param {import('../domain/projection/core.js').Projection} projection
     * @param {any} actor
     * @param {{ knowledgeId: string, byEntryId: string, reason: string }} input
     */
    async supersedeKnowledge(projection, actor, input) {
      const authorized = requireCaptain(actor)
      if (!authorized.ok) return authorized
      const existing = requireEntry(projection, input.knowledgeId)
      if (!existing.ok) return existing
      const successor = projection.entities.get(`knowledge__${input.byEntryId}`)
      if (!successor || successor.state !== ENTITY_STATE.OK || successor.data?.status !== 'adopted') {
        return fail(
          'KNOWLEDGE_NOT_READY',
          `knowledge.superseded needs an existing adopted successor: ${input.byEntryId}`,
        )
      }
      const event = createEvent({
        type: 'knowledge.superseded',
        actor,
        at: deps.clock.now(),
        entity: { kind: 'knowledge', id: input.knowledgeId },
        revision: existing.value.revision + 1,
        payload: { byEntryId: input.byEntryId, reason: input.reason },
      })
      const written = await appendOne(projection, event)
      if (!written.ok) return written
      return ok({ knowledgeId: input.knowledgeId, .../** @type {any} */ (written).value })
    },
  }
}
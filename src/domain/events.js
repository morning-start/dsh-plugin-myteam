/**
 * 事件信封（04 §3.9）—— 构造与校验的唯一入口。
 *
 * 为什么校验住在域里而不是适配器里：探针 F2 实测宿主**只在加载时**校验，
 * 写入不校验（`validatesOnWrite: false`）。也就是说坏记录写的时候全绿，
 * 下次 open 直接打不开域 —— 最糟的失败形态。
 *
 * 所以规矩是：**写之前先自校验**。校验放在这里，因为它只依赖事件自己的形状，
 * 不依赖存储；适配器只需要在 put 之前调一次，就白拿了 C8 的另一半。
 */

import { eventKey, isValidId } from '../kernel/types.js'
import { ENTITY_KINDS } from '../kernel/types.js'
import { fail } from '../kernel/result.js'

/** 当前信封版本。payload 的形状版本在 event.schemaVersion 里，不在这里。 */
export const ENVELOPE_VERSION = 1

/**
 * 事件类型全表 —— 抄自 [contracts/01](../docs/contracts/01-事件目录.md)，**一行不多一行不少**。
 *
 * 这张表是"封闭集合"的机械实现（契约 01 的纪律 4：未登记的类型不许出现在代码里）。
 * 事件名里可以有多个点（`task.dep.added`）和驼峰（`captain.handedOff`），
 * 所以正则不能只允许一个点 —— 这是写用例时才发现的，靠猜一定会错。
 *
 * 加事件 = 先改 contracts/01，再改这里，否则 `UNKNOWN_EVENT`。
 */
export const EVENT_TYPES = Object.freeze([
  'team.created',
  'team.dissolved',
  'captain.handedOff',
  'member.appointed',
  'member.cloned',
  'member.paused',
  'member.resumed',
  'member.released',
  'member.archived',
  'member.rebound',
  'task.created',
  'task.updated',
  'task.dep.added',
  'task.dep.removed',
  'task.assigned',
  'task.revoked',
  // 派活没送到成员会话：只记原因，不改状态（设计 02 §五 S05；契约 01 #35）
  'task.dispatch.failed',
  'task.submitted',
  'task.verdict',
  'task.completed',
  'task.cancelled',
  'task.archived',
  'command.reported',
  'command.applied',
  'command.rejected',
  'evidence.recorded',
  'run.created',
  'run.started',
  'run.updated',
  'run.completed',
  'run.cancelled',
  'knowledge.proposed',
  'knowledge.adopted',
  'knowledge.rejected',
  'knowledge.revised',
  'knowledge.superseded',
  // 成员↔成员 / 成员↔队长的定向消息（契约 01 #36；11 §2 A）——投递不是事件
  'message.sent',
])

const EVENT_TYPE_PATTERN = /^[a-z][a-zA-Z0-9]*(\.[a-z][a-zA-Z0-9]*)+$/

/** @param {unknown} type */
export function isKnownEventType(type) {
  return typeof type === 'string' && EVENT_TYPES.includes(type)
}

/**
 * 宿主的 per-record key 只接受 `/^[a-zA-Z0-9_-]+$/`（F1）。
 * 我们的 key 由 `kind__id__revision` 拼出，保险起见再核一遍。
 */
const STORAGE_KEY_PATTERN = /^[a-zA-Z0-9_-]+$/

const ACTOR_KINDS = Object.freeze(['human', 'captain', 'member'])

/**
 * 造一个事件。key 由这里算，**不让调用方自己拼**。
 *
 * @param {{ type: string, actor: import('../kernel/types.js').ActorRef, at: number, entity: { kind: import('../kernel/types.js').EntityKind, id: string }, revision: number, payload: unknown, schemaVersion?: number }} input
 * @returns {import('../kernel/types.js').EventRecord}
 */
export function createEvent(input) {
  return {
    key: eventKey(input.entity.kind, input.entity.id, input.revision),
    type: input.type,
    actor: input.actor,
    at: input.at,
    entity: { kind: input.entity.kind, id: input.entity.id },
    revision: input.revision,
    payload: input.payload,
    schemaVersion: input.schemaVersion ?? ENVELOPE_VERSION,
  }
}

/**
 * 事件信封是否可写。
 *
 * 这条是**写前门禁**，不是"读时兜底"：它挡的是"把坏记录写进去"，
 * 而不是"把坏记录读出来"。读时坏记录由投影报 `ENTITY_UNAVAILABLE`（P4）。
 *
 * @param {unknown} event
 * @returns {{ ok: true } | { ok: false, error: { code: string, message: string, retryable: boolean } }}
 */
export function validateEvent(event) {
  if (typeof event !== 'object' || event === null) {
    return fail('INVALID_PAYLOAD', 'an event must be an object')
  }
  const candidate = /** @type {Record<string, any>} */ (event)

  if (typeof candidate.type !== 'string' || !EVENT_TYPE_PATTERN.test(candidate.type)) {
    return fail('INVALID_PAYLOAD', `event type must look like "task.assigned", got ${String(candidate.type)}`)
  }
  if (!isKnownEventType(candidate.type)) {
    // 同一个条件（"类型未登记"）只用一个码，写入与 fold 都用它（纪律 1）
    return fail('UNKNOWN_EVENT', `event type is not in the catalog: ${candidate.type}; register it in contracts/01 first`)
  }

  const entity = candidate.entity
  if (!entity || typeof entity !== 'object') {
    return fail('INVALID_PAYLOAD', 'an event must name its entity')
  }
  if (!ENTITY_KINDS.includes(entity.kind)) {
    return fail('INVALID_PAYLOAD', `unknown entity kind: ${String(entity.kind)}`)
  }
  if (!isValidId(entity.id)) {
    return fail('INVALID_PAYLOAD', `entity id must be kebab-case ([a-z0-9-]), got ${String(entity.id)}`)
  }
  if (!Number.isInteger(candidate.revision) || candidate.revision < 1) {
    return fail('INVALID_PAYLOAD', `revision must be an integer >= 1, got ${String(candidate.revision)}`)
  }

  // key 必须与 entity+revision **重算结果一致**。不信调用方，也不信存进去的旧值。
  const expectedKey = eventKey(entity.kind, entity.id, candidate.revision)
  if (candidate.key !== expectedKey) {
    return fail('INVALID_PAYLOAD', `event key does not match its entity and revision; expected ${expectedKey}`)
  }
  if (!STORAGE_KEY_PATTERN.test(candidate.key)) {
    return fail('INVALID_PAYLOAD', `event key is not path-safe for the per-record layout: ${candidate.key}`)
  }

  const actor = candidate.actor
  if (!actor || typeof actor !== 'object' || !ACTOR_KINDS.includes(actor.kind)) {
    return fail('INVALID_PAYLOAD', 'an event must carry an actor resolved by the Identity port')
  }

  if (typeof candidate.at !== 'number' || !Number.isFinite(candidate.at)) {
    return fail('INVALID_PAYLOAD', `at must be a finite epoch-millis number, got ${String(candidate.at)}`)
  }
  if (!Number.isInteger(candidate.schemaVersion) || candidate.schemaVersion < 1) {
    return fail('INVALID_PAYLOAD', `schemaVersion must be an integer >= 1, got ${String(candidate.schemaVersion)}`)
  }
  if (candidate.payload === undefined) {
    // payload 可以是 null，但不能是 undefined。
    // 差一个字的区别很要紧：JSON 会把 undefined 的键**直接丢掉**，
    // 于是"写的时候有个 payload 键、读回来没有"——这正是 F2 说的那种失败。
    return fail('INVALID_PAYLOAD', 'payload must be present (use null when an event carries nothing)')
  }

  return { ok: true }
}
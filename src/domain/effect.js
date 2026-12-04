/**
 * EffectReceipt 的**纯状态机**（04 §3.17 EF2）。
 *
 * 回执不进项目事件流：外部世界的受理 / 完成 / 失败由适配器写回执表。
 * 这个文件只回答「从当前状态能不能走到下一个状态」，不碰存储、不碰宿主。
 */

import { createHash } from 'node:crypto'

export const EFFECT_STATUSES = Object.freeze(['requested', 'accepted', 'completed', 'failed'])

/** 只有这些边；终态没有出口。 */
export const EFFECT_TRANSITIONS = Object.freeze({
  requested: Object.freeze(['accepted', 'failed']),
  accepted: Object.freeze(['completed', 'failed']),
  completed: Object.freeze([]),
  failed: Object.freeze([]),
})

/**
 * 规范化 payload 并算 hash。**放在 domain**：app 层不许 import `node:crypto`（arch:layers）。
 *
 * 规范化只排一层键就够：payload 是"这次外呼做什么"的扁平描述；
 * 嵌套结构按 JSON.stringify 的默认顺序，调用方要稳定就自己拍平。
 *
 * @param {unknown} payload
 * @returns {string} `sha256:<hex>`
 */
export function payloadHashOf(payload) {
  const source = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : {}
  const value = /** @type {Record<string, unknown>} */ (source)
  const canonical = JSON.stringify(value, Object.keys(value).sort())
  return `sha256:${createHash('sha256').update(canonical).digest('hex')}`
}

/**
 * @param {unknown} from
 * @param {unknown} to
 */
export function canTransition(from, to) {
  if (typeof from !== 'string' || typeof to !== 'string') return false
  if (!EFFECT_STATUSES.includes(from) || !EFFECT_STATUSES.includes(to)) return false
  return EFFECT_TRANSITIONS[from].includes(to)
}

/** @param {unknown} status */
export function isTerminal(status) {
  return status === 'completed' || status === 'failed'
}

/**
 * 回执的 `requestKey` 是幂等键：同一个 key 已经存在时，不再执行第二次。
 * 这里只做判断，真正的「查已有回执」在适配器里。
 * @param {string | undefined} existingKey
 * @param {string} incomingKey
 */
export function isDuplicateRequest(existingKey, incomingKey) {
  return typeof existingKey === 'string' && existingKey === incomingKey
}

/**
 * Q7 的口径（2026-12-04 拍板，见 04 §8 与契约 01「非事件存储」）：
 *
 * - 没有同 key 的回执 → `new`，照常执行；
 * - 同 key **且同 payload hash** → `duplicate`，返回第一次的回执、**不重放**；
 * - 同 key **不同 hash** → `conflict`（错误码 `EFFECT_CONFLICT`）：
 *   一个 key 只能代表一个意图，容忍"同 key 不同内容"等于让两条意图挤进一个键。
 *
 * 适配器负责算 `payloadHash`（规范化 JSON 的 hash）与查已有回执；这里只做判定。
 * @param {{ requestKey: string, payloadHash: string } | undefined} existing
 * @param {{ requestKey: string, payloadHash: string }} incoming
 * @returns {{ kind: 'new' } | { kind: 'duplicate' } | { kind: 'conflict', code: 'EFFECT_CONFLICT' }}
 */
export function decideRequest(existing, incoming) {
  if (!existing) return { kind: 'new' }
  if (existing.requestKey !== incoming.requestKey) return { kind: 'new' }
  if (existing.payloadHash === incoming.payloadHash) return { kind: 'duplicate' }
  return { kind: 'conflict', code: 'EFFECT_CONFLICT' }
}
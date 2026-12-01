/**
 * EffectReceipt 的**纯状态机**（04 §3.17 EF2）。
 *
 * 回执不进项目事件流：外部世界的受理 / 完成 / 失败由适配器写回执表。
 * 这个文件只回答「从当前状态能不能走到下一个状态」，不碰存储、不碰宿主。
 */

export const EFFECT_STATUSES = Object.freeze(['requested', 'accepted', 'completed', 'failed'])

/** 只有这些边；终态没有出口。 */
export const EFFECT_TRANSITIONS = Object.freeze({
  requested: Object.freeze(['accepted', 'failed']),
  accepted: Object.freeze(['completed', 'failed']),
  completed: Object.freeze([]),
  failed: Object.freeze([]),
})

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
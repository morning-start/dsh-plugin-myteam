/**
 * MemoryBank / MemoryEntry 的**纯策略**（04 §3.16 MB2）。
 *
 * 记忆不进事件流，所以这里没有 reducer，也没有 `ctx`；它只回答「这个主体
 * 对这条 bank 可读 / 可写吗」。存储（SQLite）与审计在适配器里，别把 IO 拉进来。
 */

/**
 * @typedef {object} MemoryBankView
 * @property {'team' | 'member'} scope
 * @property {string} teamId
 * @property {string} ownerId
 * @property {readonly string[]} [writers]
 * @property {number} [archivedAt]
 */

/** @param {any} actor */
const isCaptainOf = (actor, teamId) => actor?.kind === 'captain' && actor.teamId === teamId
/** @param {any} actor */
const isMemberOf = (actor, teamId) => actor?.kind === 'member' && actor.teamId === teamId

/**
 * 读权限：
 * - team bank：同团队队长 / 成员可读；
 * - member bank：本人、同团队队长可读；其他成员不可见。
 * @param {MemoryBankView} bank
 * @param {import('../kernel/types.js').ActorRef} actor
 */
export function canRead(bank, actor) {
  if (!bank || typeof bank !== 'object') return false
  if (bank.scope === 'team') {
    return isCaptainOf(actor, bank.teamId) || isMemberOf(actor, bank.teamId)
  }
  if (bank.scope === 'member') {
    return (
      (actor?.kind === 'member' && actor.memberId === bank.ownerId) ||
      isCaptainOf(actor, bank.teamId)
    )
  }
  return false
}

/**
 * 写权限：
 * - team bank：队长可写；`writers` 里的成员可写；其他成员只读；
 * - member bank：只有本人可写；队长也只读。
 * 归档后的 bank 一律不可写（MB4/MB5：归档不删，但不再接受新记忆）。
 *
 * Q6（2026-12-04 定）：`writers` **只由队长配置**（一条写路径），成员不能给自己或别人加写权限；
 * 所以这里没有"成员自授予"的分支——`writers` 只能来自队长的调用与 bank 记录。
 * @param {MemoryBankView} bank
 * @param {import('../kernel/types.js').ActorRef} actor
 */
export function canWrite(bank, actor) {
  if (!bank || typeof bank !== 'object') return false
  if (bank.archivedAt !== undefined) return false
  if (bank.scope === 'team') {
    if (isCaptainOf(actor, bank.teamId)) return true
    return isMemberOf(actor, bank.teamId) && (bank.writers ?? []).includes(actor.memberId)
  }
  if (bank.scope === 'member') {
    return actor?.kind === 'member' && actor.memberId === bank.ownerId
  }
  return false
}

/**
 * 一次回答两个问题，省得调用方分别问完再拼错。
 * @param {MemoryBankView} bank
 * @param {import('../kernel/types.js').ActorRef} actor
 */
export function memoryAccess(bank, actor) {
  return { read: canRead(bank, actor), write: canWrite(bank, actor) }
}
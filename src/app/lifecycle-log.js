/**
 * 初始化时间线（`docs/architecture/10-生命周期.md` §4 的最后一项）。
 *
 * S0（会话创建时的自动初始化）与 S1（首次执行时的兜底）都会尝试"把 project.json 建起来"，
 * 但两条路径各自结束、不留痕，排查时只能看计数猜。这里把两次尝试记进**同一条有界时间线**：
 * 谁在什么时候、对哪个工作区、做了什么、结果是什么。
 *
 * 三条边界：
 * - 只在进程内（有上限，默认 20 条），不写业务事件、不落盘——生命周期是进程内事实，不是领域事实；
 * - 记的是"尝试"，不是"状态"：`created` 与 `skipped` 都记，`skipped` 带 `reason`；
 * - `at` 由注入的 clock 提供，方便单测固定时间。
 */

/**
 * @param {{ limit?: number, now?: () => number }} [options]
 */
export function createLifecycleLog(options = {}) {
  const limit = Number.isInteger(options.limit) && options.limit > 0 ? options.limit : 20
  const now = typeof options.now === 'function' ? options.now : () => Date.now()
  /** @type {Array<Record<string, any>>} */
  const entries = []

  return {
    /**
     * @param {{ stage: 'S0' | 'S1' | string, sessionId?: string | null, root?: string | null, outcome: 'created' | 'skipped' | string, reason?: string | null }} entry
     */
    record(entry) {
      entries.push({
        at: now(),
        stage: entry.stage,
        sessionId: entry.sessionId ?? null,
        root: entry.root ?? null,
        outcome: entry.outcome,
        reason: entry.reason ?? null,
      })
      if (entries.length > limit) entries.splice(0, entries.length - limit)
    },
    /** @returns {Array<Record<string, any>>} 副本，最新的在后 */
    list() {
      return entries.map((entry) => ({ ...entry }))
    },
  }
}
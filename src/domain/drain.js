/**
 * drain 的规则（F12）—— 队长消费命令队列。纯函数。
 *
 * ## 一条命令只有三种结局，而其中一种不写"已处理"
 *
 * | 命令 | 结局 | 写什么 |
 * |---|---|---|
 * | 过期了 | 拒绝 | `command.rejected`（D13：过期不执行） |
 * | `submit` 且 attempt 还活着 | 消费 | **`task.submitted`**，payload 带 `consumedCommandId`（T8） |
 * | `submit` 但 attempt 已经结束 | 拒绝 | `command.rejected` |
 * | `progress` / `blocked` / `question` | 看过 | `command.applied` |
 *
 * 第二行是这套设计的要点：**状态变更类命令不写 `command.applied`**。
 * 如果既写 `task.submitted` 又写 `command.applied`，就是一次动作两次写，
 * 崩在中间就回到"半截状态"——而整套事件化就是为了删掉那个失败形态。
 * 所以"这条命令被处理过了"这件事，由 `task.submitted` 里的 `consumedCommandId` 表达。
 *
 * ## 命令的 `applied` 是**推导出来的**，不存
 *
 * 投影里 Command 的 status 只由事件改（pending → applied / rejected）；
 * "过期"是**视图态**（`pending && now > expiresAt`），要等队长把它转成 rejected。
 * 所以 `decideCommand` 先判过期，再判内容。
 */

import { fail, ok } from '../kernel/result.js'
import { ENTITY_STATE, listOf } from './projection/core.js'

/**
 * 已经被某条任务事件**消费掉**的命令 id（目录 §3：`applied ← command.applied **或**
 * 任意 task 事件的 `payload.consumedCommandId === id`）。
 *
 * 为什么要有这个函数：`submit` 被消费时不写 `command.applied`（T8），
 * 于是命令实体在投影里**永远停在 `pending`**。少了这层推导，drain 下一次会把它再捞出来，
 * 发现 attempt 已经结束，然后写一条 `command.rejected` —— 一条**已经成功执行过**的命令
 * 被记成被驳回。这不是显示问题，是历史被写错。
 *
 * 完整性的来源：每个 attempt 都永久记住自己消费了哪条命令（`attempt.consumedCommandId`），
 * 所以扫全部 attempt 就得到全集；`task.lastConsumedCommandId` 只留最后一条，是给人看的。
 *
 * @param {import('./projection/core.js').Projection} projection
 * @returns {Set<string>}
 */
export function consumedCommandIds(projection) {
  const consumed = new Set()
  for (const record of listOf(projection, 'task')) {
    if (record.state !== ENTITY_STATE.OK) continue
    const data = record.data
    if (typeof data.lastConsumedCommandId === 'string') consumed.add(data.lastConsumedCommandId)
    for (const attempt of data.attempts ?? []) {
      if (typeof attempt.consumedCommandId === 'string') consumed.add(attempt.consumedCommandId)
    }
  }
  return consumed
}

/**
 * 命令的**显示态**（目录 §3 的四种）。`expired` 是视图态，不落存储：
 * 它仍然是 `pending`，等队长 drain 时转成 `rejected`（D13）。
 *
 * @param {{ id: string, data: any }} command
 * @param {import('./projection/core.js').Projection} projection
 * @param {number} [now]
 * @returns {'pending' | 'applied' | 'rejected' | 'expired'}
 */
export function commandView(command, projection, now) {
  const status = command.data?.status
  if (status === 'applied' || status === 'rejected') return status
  if (consumedCommandIds(projection).has(command.id)) return 'applied'
  if (typeof now === 'number' && typeof command.data?.expiresAt === 'number' && now > command.data.expiresAt) {
    return 'expired'
  }
  return 'pending'
}

/**
 * 当前待处理的命令，按 `createdAt` 再按 id 排（顺序稳定，重跑不会换个次序）。
 *
 * **过期的不排除**：它们仍然是 `pending`，要靠 drain 把它们转成 `rejected`（D13）。
 * 排除过期命令会让它们永远挂在队列里，既没执行也没被驳回。
 *
 * @param {import('./projection/core.js').Projection} projection
 * @returns {{ id: string, data: any, revision: number }[]}
 */
export function pendingCommands(projection) {
  const consumed = consumedCommandIds(projection)
  return listOf(projection, 'command')
    .filter((record) => record.state === 'ok' && record.data?.status === 'pending' && !consumed.has(record.id))
    .sort((a, b) => {
      const at = a.data.createdAt - b.data.createdAt
      return at !== 0 ? at : a.id < b.id ? -1 : a.id > b.id ? 1 : 0
    })
}

/**
 * 决定一条命令怎么处理。**不写任何东西**——返回的是一个描述，由用例层落事件。
 *
 * @param {import('./projection/core.js').Projection} projection
 * @param {{ id: string, data: any }} command
 * @param {{ now: number, toSeqOf?: (attempt: any) => number | null }} spec
 * @returns {{ ok: true, value: { action: 'applied' | 'rejected' | 'submitted', reason?: string, taskId?: string, attemptId?: string, toSeq?: number } }
 *   | { ok: false, error: { code: string, message: string, retryable: boolean } }}
 */
export function decideCommand(projection, command, spec) {
  const data = command.data

  // D13：过期只能转 rejected，不执行。先判过期，否则"过期但内容还能消费"会偷偷执行掉。
  if (typeof data.expiresAt === 'number' && spec.now > data.expiresAt) {
    return ok({ action: 'rejected', reason: 'expired: the command was not consumed before its expiresAt (D13)' })
  }

  if (data.kind !== 'submit') {
    // progress / blocked / question：队长"看过了"本身就是一次写
    return ok({ action: 'applied' })
  }

  const taskRecord = projection.entities.get(`task__${data.taskId}`)
  if (!taskRecord) {
    return fail('NOT_FOUND', `command "${command.id}" points at task "${data.taskId}", which does not exist`)
  }
  if (taskRecord.state !== 'ok') {
    return fail(
      'ENTITY_UNAVAILABLE',
      `task "${data.taskId}" cannot be read (${taskRecord.reason?.message ?? 'no reason recorded'}), ` +
        'so a submit against it cannot be consumed (C29)',
    )
  }
  const task = taskRecord.data
  const attempt = (task.attempts ?? []).find((item) => item.id === data.attemptId)

  // attempt 没了、或者已经结束了：这条 submit 已经没有可提交的东西
  if (!attempt) {
    return ok({ action: 'rejected', reason: `attempt "${data.attemptId}" is no longer on task "${data.taskId}"` })
  }
  if (attempt.outcome !== undefined || task.status !== 'running') {
    return ok({
      action: 'rejected',
      reason: `attempt "${data.attemptId}" already ended (task ${task.status}, attempt ${attempt.outcome ?? 'live'})`,
    })
  }

  const toSeq = typeof spec.toSeqOf === 'function' ? spec.toSeqOf(attempt) : null
  if (!Number.isInteger(toSeq) || /** @type {number} */ (toSeq) < 0) {
    // T9：区间终点拿不到就不许提交——否则事后核对没有右边界
    return fail(
      'INVALID_PAYLOAD',
      `cannot consume a submit without the session seq it ends at (toSeq); ` +
        'read it from Sessions.currentSeq for the attempt session and pass toSeqOf',
    )
  }

  return ok({ action: 'submitted', taskId: data.taskId, attemptId: data.attemptId, toSeq: /** @type {number} */ (toSeq) })
}

/**
 * 某个成员直属子成员的待处理汇报（分封制：只对上一级负责）。
 *
 * 只读：不改命令状态。父成员看完之后，向上汇总成自己的一条汇报（那是它的职责），
 * 而不是把子成员的每条消息原样转给队长。
 *
 * @param {import('./projection/core.js').Projection} projection
 * @param {string} memberId
 */
export function directChildReports(projection, memberId) {
  /** @type {Set<string>} */
  const children = new Set()
  for (const [key, record] of projection.entities) {
    if (!key.startsWith('member__') || record.state !== ENTITY_STATE.OK) continue
    if (record.data.parentId === memberId) children.add(record.id)
  }

  const reports = []
  for (const command of pendingCommands(projection)) {
    // pendingCommands 返回的是投影记录：字段在 data 上，不在 record 顶层
    if (!children.has(command.data?.fromMemberId)) continue
    reports.push({
      id: command.id,
      fromMemberId: command.data.fromMemberId,
      kind: command.data.kind,
      taskId: command.data.payload?.taskId ?? null,
      note: command.data.payload?.note ?? null,
      createdAt: command.data.createdAt ?? null,
    })
  }
  return reports
}

/**
 * 只留下这些汇报人提交的命令。memberIds 为 null 表示不筛（队长显式要全量时用）。
 *
 * @param {any[]} commands
 * @param {Set<string> | null} memberIds
 */
export function filterByReporter(commands, memberIds) {
  if (!memberIds) return commands
  return commands.filter((command) => memberIds.has(command.data?.fromMemberId))
}

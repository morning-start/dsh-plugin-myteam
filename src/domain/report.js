/**
 * 成员侧的规则（F11 投命令 / F11b 记证据）—— 纯函数。
 *
 * ## 命令与证据是两条路，别合并
 *
 * 命令是**请求**：队长要处理它（drain），所以它有状态、有 TTL、有结局。
 * 证据是**事实**：它不进队列（Q2），队长不需要"处理"一条证据，只需要在完成时数得到它。
 *
 * 合并成一条路会出现两种坏结果之一：要么证据排进队列让队长逐条点"已读"，
 * 要么命令被当成事实记进历史，于是"我申请过"和"这事发生过"再也分不开。
 *
 * ## G6：可执行 ≠ 可裁决
 *
 * 「活跃的 attempt」这个说法被两件事借用了，必须拆开：
 *
 * | | 定义 | 能做什么 |
 * |---|---|---|
 * | **可执行** | `status='running'` 且 attempt 的 `outcome` 未定 | 投 progress / submit |
 * | **可裁决** | `status='gate'` 且 attempt `outcome='submitted'` | 投 blocked / question |
 *
 * 所以提交之后再投 `progress` 是 `ATTEMPT_STALE`——不是"不理你"，是那个 attempt 已经结束了。
 */

import { fail, ok } from '../kernel/result.js'
import { requireTask } from './task-plan.js'
import { COMMAND_KINDS } from './projection/command.js'
import { EVIDENCE_KINDS } from './projection/evidence.js'

/** G8：命令默认 24h 过期；队长可按任务覆盖，缺字段用默认**不是**拒绝。 */
export const COMMAND_TTL_MS = 24 * 60 * 60 * 1000

/** EV3：超过 64KB 的内容必须落 artifacts，payload 只放 `ref` + 摘要。 */
export const EVIDENCE_INLINE_LIMIT_BYTES = 64 * 1024

/**
 * 取当前 attempt，并判断它处在什么阶段（G6 的两张脸）。
 *
 * @param {any} task
 * @param {string} attemptId
 * @returns {{ ok: true, value: { attempt: any, executable: boolean, decidable: boolean } }
 *   | { ok: false, error: { code: string, message: string, retryable: boolean } }}
 */
export function attemptStage(task, attemptId) {
  const attempt = (task.attempts ?? []).find((item) => item.id === attemptId)
  if (!attempt) {
    return fail('ATTEMPT_STALE', `no attempt "${attemptId}" on task "${task.id}"; check the attempt id or re-read the task`)
  }
  return ok({
    attempt,
    executable: task.status === 'running' && attempt.outcome === undefined,
    decidable: task.status === 'gate' && attempt.outcome === 'submitted',
  })
}

/** @param {unknown} value */
const isNonEmptyString = (value) => typeof value === 'string' && value.trim() !== ''

/**
 * @param {unknown} payload
 * @returns {{ ok: true, value: object } | { ok: false, error: { code: string, message: string, retryable: boolean } }}
 */
function normalizeCommandPayload(payload) {
  const input = /** @type {Record<string, unknown>} */ (payload ?? {})
  /** @type {Record<string, unknown>} */
  const out = {}

  for (const key of ['note', 'need']) {
    if (input[key] === undefined) continue
    if (typeof input[key] !== 'string') return fail('INVALID_PAYLOAD', `payload.${key} must be a string`)
    out[key] = input[key]
  }
  if (input.evidence !== undefined) out.evidence = input.evidence

  if (input.collab !== undefined) {
    // C31：协作要记成"跟谁、谈什么、结论"，否则汇报义务就成了自由发挥
    if (!Array.isArray(input.collab)) return fail('INVALID_PAYLOAD', 'payload.collab must be an array')
    for (const entry of input.collab) {
      const item = /** @type {Record<string, unknown>} */ (entry)
      if (!isNonEmptyString(item?.with) || !isNonEmptyString(item?.topic)) {
        return fail('INVALID_PAYLOAD', 'each collab entry needs { with, topic } (and optionally outcome)')
      }
    }
    out.collab = input.collab
  }

  if (Object.keys(out).length === 0) {
    return fail('INVALID_PAYLOAD', 'a command must carry something: note, need, evidence or collab')
  }
  return ok(out)
}

/**
 * F11 投命令。
 *
 * @param {import('./projection/core.js').Projection} projection
 * @param {{ commandId: string, taskId: string, attemptId: string, kind: string, payload?: unknown, memberId: string, now: number, ttlMs?: number }} spec
 * @returns {{ ok: true, value: { duplicate: boolean, command?: object } } | { ok: false, error: { code: string, message: string, retryable: boolean } }}
 */
export function planCommandReport(projection, spec) {
  if (!COMMAND_KINDS.includes(spec.kind)) {
    return fail('INVALID_PAYLOAD', `command kind must be one of: ${COMMAND_KINDS.join(', ')}`)
  }
  const found = requireTask(projection, spec.taskId, 'task')
  if (!found.ok) return found
  const task = /** @type {any} */ (found).value

  const stage = attemptStage(task, spec.attemptId)
  if (!stage.ok) return stage
  const { attempt, executable, decidable } = /** @type {any} */ (stage).value

  // C-1：只能指向自己的 attempt
  if (attempt.memberId !== spec.memberId) {
    return fail(
      'FORBIDDEN',
      `attempt "${spec.attemptId}" belongs to member "${attempt.memberId}", not "${spec.memberId}"; ` +
        'report your own work (C-1)',
    )
  }

  // 目录 §2：重复提交标 duplicate，不报错——它在客户端看来是"我已经交了"，不该炸
  if (spec.kind === 'submit' && attempt.outcome === 'submitted') {
    return ok({ duplicate: true })
  }

  if (spec.kind === 'progress' || spec.kind === 'submit') {
    if (!executable) {
      return fail(
        'ATTEMPT_STALE',
        `attempt "${spec.attemptId}" is not executable any more (task ${task.status}, attempt ${attempt.outcome ?? 'live'}); ` +
          `a "${spec.kind}" needs a running task with an open attempt (G6)`,
      )
    }
  } else if (!executable && !decidable) {
    return fail(
      'ATTEMPT_STALE',
      `a "${spec.kind}" needs an attempt that is either executable or waiting for a verdict; ` +
        `this one is (task ${task.status}, attempt ${attempt.outcome ?? 'live'})`,
    )
  }

  const payload = normalizeCommandPayload(spec.payload)
  if (!payload.ok) return payload

  const ttl = Number.isInteger(spec.ttlMs) && /** @type {number} */ (spec.ttlMs) > 0 ? /** @type {number} */ (spec.ttlMs) : COMMAND_TTL_MS
  return ok({
    duplicate: false,
    command: {
      taskId: spec.taskId,
      attemptId: spec.attemptId,
      kind: spec.kind,
      payload: /** @type {any} */ (payload).value,
      expiresAt: spec.now + ttl,
    },
  })
}

/**
 * F11b 记证据。事实，不进队列。
 *
 * @param {import('./projection/core.js').Projection} projection
 * @param {{ taskId: string, attemptId: string, kind: string, summary: string, ref?: { path: string, hash?: string }, contentBytes?: number, memberId: string }} spec
 * @returns {{ ok: true, value: object } | { ok: false, error: { code: string, message: string, retryable: boolean } }}
 */
export function planEvidenceRecord(projection, spec) {
  if (!EVIDENCE_KINDS.includes(spec.kind)) {
    return fail('INVALID_PAYLOAD', `evidence kind must be one of: ${EVIDENCE_KINDS.join(', ')}`)
  }
  if (!isNonEmptyString(spec.summary)) {
    // 空摘要等于"我做了点什么"，那种证据说服不了任何人
    return fail('INVALID_PAYLOAD', 'evidence needs a non-empty summary')
  }

  const found = requireTask(projection, spec.taskId, 'task')
  if (!found.ok) return found
  const task = /** @type {any} */ (found).value

  const stage = attemptStage(task, spec.attemptId)
  if (!stage.ok) return stage
  const { attempt, executable, decidable } = /** @type {any} */ (stage).value

  if (attempt.memberId !== spec.memberId) {
    return fail(
      'FORBIDDEN',
      `attempt "${spec.attemptId}" belongs to member "${attempt.memberId}", not "${spec.memberId}"`,
    )
  }
  if (!executable && !decidable) {
    return fail(
      'ATTEMPT_STALE',
      `attempt "${spec.attemptId}" is closed (task ${task.status}); evidence must be recorded while it can still be judged`,
    )
  }

  if (Number.isInteger(spec.contentBytes) && /** @type {number} */ (spec.contentBytes) > EVIDENCE_INLINE_LIMIT_BYTES && !spec.ref) {
    // EV3：不是为了躲记录上限（实测能到 16MB），是为了 open 时的全量加载内存（D21）
    return fail(
      'INVALID_PAYLOAD',
      `evidence of ${spec.contentBytes} bytes is over the ${EVIDENCE_INLINE_LIMIT_BYTES}-byte inline limit; ` +
        'write it under artifacts/ and pass ref { path, hash } instead',
    )
  }
  if (spec.kind === 'file' && !spec.ref) {
    return fail('INVALID_PAYLOAD', 'a "file" evidence needs ref { path } - otherwise it points at nothing')
  }

  return ok({
    taskId: spec.taskId,
    attemptId: spec.attemptId,
    kind: spec.kind,
    ref: spec.ref ?? null,
    summary: spec.summary.trim(),
  })
}
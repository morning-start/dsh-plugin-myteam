/**
 * EffectReceipt 的存储适配器（04 §3.17 EF1–EF3，Q7 口径见契约 01）。
 *
 * ## 回执的职责
 *
 * 外部副作用不能进事件流（契约 01：一条动作两次写就回到 G1 之前）。所以这里是一张回执表：
 * `requestKey` 是唯一键，先 `request()` 判定「新请求 / 重复 / 冲突」，执行完再用 `transition()`
 * 把状态推到 `completed` 或 `failed`。
 *
 * ## Q7（2026-12-04 定）
 *
 * - 同 `requestKey` + 同 `payloadHash` → `duplicate`：返回第一次的回执，**不重放**；
 * - 同 key 不同 hash → `EFFECT_CONFLICT`；
 * - 不同 key → 新请求（哪怕内容一样）。
 *
 * `payloadHash` 由调用方算（规范化 JSON 的 sha256）——这里不猜"什么叫同一份 payload"。
 */

import { fail, ok } from '../kernel/result.js'
import { canTransition, decideRequest } from '../domain/effect.js'
import { PERMISSIVE_SCHEMA } from './event-store.js'
import { createFileTable } from './file-table.js'

export const EFFECT_DOMAIN = 'myteam_effects'
export const EFFECTS_TABLE = 'receipts'

export const EFFECTS_SPEC = Object.freeze({
  name: EFFECT_DOMAIN,
  version: 1,
  layout: 'per-record',
  tables: Object.freeze({ [EFFECTS_TABLE]: Object.freeze({ valueSchema: PERMISSIVE_SCHEMA }) }),
})

/**
 * @param {{ table: import('./event-store.js').KvTable, clock?: () => number }} deps
 */
export function createEffectReceipts(deps) {
  const clock = deps.clock ?? (() => Date.now())

  /** @param {string} requestKey */
  async function get(requestKey) {
    const receipt = await deps.table.get(requestKey)
    return receipt === undefined ? null : receipt
  }

  /**
   * 判定 + 登记一条请求。**执行外部副作用是调用方的事**：这里只回话"该不该执行、执行过没有"。
   * @param {{ requestKey: string, payloadHash: string }} spec
   */
  async function request(spec) {
    if (typeof spec?.requestKey !== 'string' || spec.requestKey === '') {
      return fail('INVALID_PAYLOAD', 'an effect request needs a requestKey')
    }
    if (typeof spec?.payloadHash !== 'string' || spec.payloadHash === '') {
      return fail('INVALID_PAYLOAD', 'an effect request needs a payloadHash, so a retry can be told apart from a different intent')
    }

    const existing = await get(spec.requestKey)
    const decision = decideRequest(existing ?? undefined, { requestKey: spec.requestKey, payloadHash: spec.payloadHash })

    if (decision.kind === 'conflict') {
      return fail(
        'EFFECT_CONFLICT',
        `requestKey "${spec.requestKey}" was already used with a different payload; use a new requestKey instead of reusing this one`,
      )
    }
    if (decision.kind === 'duplicate') {
      return ok({ kind: 'duplicate', receipt: existing })
    }

    const at = clock()
    const receipt = {
      requestKey: spec.requestKey,
      payloadHash: spec.payloadHash,
      status: 'requested',
      result: null,
      createdAt: at,
      updatedAt: at,
    }
    await deps.table.put(spec.requestKey, receipt)
    return ok({ kind: 'new', receipt })
  }

  /**
   * 推进回执状态；非法边**不写**。
   * @param {{ requestKey: string, to: 'accepted' | 'completed' | 'failed', result?: unknown }} spec
   */
  async function transition(spec) {
    const existing = await get(spec.requestKey)
    if (existing === null) return fail('NOT_FOUND', `no effect receipt for "${spec.requestKey}"`)
    if (!canTransition(existing.status, spec.to)) {
      return fail('INVALID_TRANSITION', `effect receipt "${spec.requestKey}" cannot go ${existing.status} -> ${spec.to}`)
    }

    const next = {
      ...existing,
      status: spec.to,
      result: spec.result === undefined ? existing.result : spec.result,
      updatedAt: clock(),
    }
    await deps.table.put(spec.requestKey, next)
    return ok(next)
  }

  /**
   * 列出回执（面板"发布记录"用）。`keys()` 可能报临时文件，宽一挡掉——
   * 和事件存储那边同样的理由（U-9 未验）：这些名字不可能是我们写的正经 key。
   *
   * @param {number} [limit]
   */
  async function list(limit = 50) {
    let keys
    try {
      keys = await deps.table.keys()
    } catch (cause) {
      return fail('STORE_READ_FAILED', `could not list effect receipt keys: ${cause instanceof Error ? cause.message : String(cause)}`)
    }
    const receipts = []
    for (const key of [...keys].sort()) {
      if (typeof key !== 'string' || key.includes('.tmp')) continue
      const receipt = await get(key)
      if (receipt) receipts.push(receipt)
    }
    return ok(receipts.slice(-Math.max(1, Math.floor(limit))))
  }

  return { get, request, transition, list }
}

/**
 * 打开**项目目录**里的副作用回执（一个工作区一份）：`<root>/.myteam/effects/`。
 * 回执同样是项目级内容，不能放在全进程共享的 profile 域里。
 * @param {string} dir 回执目录（`<root>/.myteam/effects`）
 */
export async function openFileEffectReceipts(dir) {
  return ok(createEffectReceipts({ table: createFileTable(dir) }))
}

/**
 * 打开回执域（单开，和事件域一样）。
 * @param {{ open: (spec: object) => Promise<{ table: (name: string) => any }> }} storageDomain
 */
export async function openEffectReceipts(storageDomain) {
  let domain
  try {
    domain = await storageDomain.open(EFFECTS_SPEC)
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause)
    if (/already open/i.test(message)) {
      return fail('PROJECT_WRITE_BLOCKED', `the effect domain "${EFFECT_DOMAIN}" is already open in this host`)
    }
    return fail('STORE_READ_FAILED', `could not open the effect domain: ${message}`)
  }

  const table = domain.table(EFFECTS_TABLE)
  if (!table) return fail('STORE_READ_FAILED', 'the effect domain did not provide the receipts table')
  return ok(createEffectReceipts({ table }))
}
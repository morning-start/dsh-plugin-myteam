/**
 * 团队蓝图（TeamBlueprint）的纯规则 —— 契约 06 §三。
 *
 * 蓝图只说"一支队怎么组"：队形（角色 id + 数量）、挂哪个工作流、默认并发 / 看板列 / 泳道 / 门禁链。
 * 它**只存引用**，不复制角色或工作流的内容：复制内容会让"角色升级了但蓝图里还是旧人设"变成隐形坑。
 *
 * 这里只判**形状**，不判角色/工作流存不存在——蓝图要能跨项目复用，
 * 判存在会把"先建蓝图、后加角色"这条路堵死；解析落在聘任那一刻（与角色契约 R2 一致）。
 */

import { createHash } from 'node:crypto'

import { fail } from '../kernel/result.js'

export const BLUEPRINT_ORIGINS = Object.freeze(['user', 'plugin'])
/** 门禁链只能由这几种组成；顺序有意义（先命令验证、再审查、最后存档） */
export const GATE_IDS = Object.freeze(['command', 'review', 'archive'])
/** 看板列就是任务状态；蓝图里的 defaults 只允许它们的子集 */
export const BOARD_COLUMNS = Object.freeze(['planned', 'running', 'gate', 'done', 'cancelled'])
export const LANE_BY = Object.freeze(['member', 'zone'])

const ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const HASH_PATTERN = /^sha256:[0-9a-f]{64}$/

/** @param {unknown} value */
function isObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** 键排序后序列化：同一份内容必须得到同一个 hash */
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical)
  if (isObject(value)) {
    /** @type {Record<string, unknown>} */
    const out = {}
    for (const key of Object.keys(/** @type {any} */ (value)).sort()) {
      out[key] = canonical(/** @type {any} */ (value)[key])
    }
    return out
  }
  return value
}

/**
 * 蓝图的内容 hash：**不含** id / meta / 时间戳。
 * 与角色一致：hash 描述"内容是什么"，不描述"它叫什么、第几版"。
 * @param {any} blueprint
 */
export function blueprintHashOf(blueprint) {
  const payload = canonical({
    name: blueprint?.name ?? null,
    purpose: blueprint?.purpose ?? null,
    roster: blueprint?.roster ?? null,
    workflowId: blueprint?.workflowId ?? null,
    defaults: blueprint?.defaults ?? null,
  })
  const text = JSON.stringify(payload)
  // 纯计算允许 node:crypto（与 role.js 同一个理由）
  return `sha256:${createHash('sha256').update(text, 'utf8').digest('hex')}`
}

/**
 * @param {unknown} value
 * @returns {{ ok: true } | { ok: false, error: { code: string, message: string, retryable: boolean } }}
 */
export function validateBlueprint(value) {
  if (!isObject(value)) return fail('INVALID_PAYLOAD', 'a blueprint definition must be a JSON object')
  const blueprint = /** @type {Record<string, any>} */ (value)

  if (typeof blueprint.id !== 'string' || !ID_PATTERN.test(blueprint.id)) {
    return fail('INVALID_PAYLOAD', `blueprint id must be kebab-case ([a-z0-9-]), got ${String(blueprint.id)}`)
  }
  for (const key of ['name', 'purpose']) {
    if (typeof blueprint[key] !== 'string' || blueprint[key].trim() === '') {
      return fail('INVALID_PAYLOAD', `blueprint ${key} must be a non-empty string`)
    }
  }
  if (!BLUEPRINT_ORIGINS.includes(blueprint.origin)) {
    return fail('INVALID_PAYLOAD', `blueprint origin must be one of ${BLUEPRINT_ORIGINS.join(', ')}`)
  }

  if (!Array.isArray(blueprint.roster) || blueprint.roster.length === 0) {
    return fail('INVALID_PAYLOAD', 'a blueprint needs at least one roster slot')
  }
  for (const slot of blueprint.roster) {
    if (!isObject(slot)) return fail('INVALID_PAYLOAD', 'every roster slot must be an object')
    if (typeof slot.roleId !== 'string' || !ID_PATTERN.test(slot.roleId)) {
      return fail('INVALID_PAYLOAD', `roster roleId must be kebab-case, got ${String(slot.roleId)}`)
    }
    if (!Number.isInteger(slot.count) || slot.count < 1 || slot.count > 8) {
      return fail('INVALID_PAYLOAD', `roster count for "${slot.roleId}" must be an integer 1-8`)
    }
  }

  if (blueprint.workflowId !== null && blueprint.workflowId !== undefined) {
    if (typeof blueprint.workflowId !== 'string' || !ID_PATTERN.test(blueprint.workflowId)) {
      return fail('INVALID_PAYLOAD', 'workflowId must be null or a kebab-case id')
    }
  }

  if (blueprint.defaults !== undefined) {
    const defaults = blueprint.defaults
    if (!isObject(defaults)) return fail('INVALID_PAYLOAD', 'defaults must be an object when present')
    if (!Number.isInteger(defaults.concurrency) || defaults.concurrency < 1 || defaults.concurrency > 8) {
      return fail('INVALID_PAYLOAD', 'defaults.concurrency must be an integer 1-8')
    }
    if (!Array.isArray(defaults.boardColumns) || defaults.boardColumns.length === 0) {
      return fail('INVALID_PAYLOAD', 'defaults.boardColumns must be a non-empty array')
    }
    for (const column of defaults.boardColumns) {
      if (!BOARD_COLUMNS.includes(column)) {
        return fail('INVALID_PAYLOAD', `unknown board column "${String(column)}"; allowed: ${BOARD_COLUMNS.join(', ')}`)
      }
    }
    if (!LANE_BY.includes(defaults.laneBy)) {
      return fail('INVALID_PAYLOAD', `defaults.laneBy must be one of ${LANE_BY.join(', ')}`)
    }
    if (!Array.isArray(defaults.gates)) return fail('INVALID_PAYLOAD', 'defaults.gates must be an array')
    const seen = new Set()
    for (const gate of defaults.gates) {
      if (!GATE_IDS.includes(gate)) return fail('INVALID_PAYLOAD', `unknown gate "${String(gate)}"`)
      if (seen.has(gate)) return fail('INVALID_PAYLOAD', `gate "${gate}" appears twice in defaults.gates`)
      seen.add(gate)
    }
  }

  return validateMeta(blueprint.meta, 'blueprint')
}

/**
 * 定义文件的 meta 形状（角色 / 蓝图 / 工作流共用同一套）。
 * **contentHash 必须在写入前算好**——契约 05 踩过：写入端先校验、后盖章，漏算就是一条 INVALID_PAYLOAD。
 * @param {unknown} meta
 * @param {string} label
 */
export function validateMeta(meta, label) {
  if (!isObject(meta)) return fail('INVALID_PAYLOAD', `${label} meta must be an object`)
  if (!Number.isInteger(meta.version) || meta.version < 1) {
    return fail('INVALID_PAYLOAD', `${label} meta.version must be a positive integer`)
  }
  if (typeof meta.contentHash !== 'string' || !HASH_PATTERN.test(meta.contentHash)) {
    return fail('INVALID_PAYLOAD', `${label} meta.contentHash must be a sha256:<hex> string`)
  }
  if (!Array.isArray(meta.history)) return fail('INVALID_PAYLOAD', `${label} meta.history must be an array`)
  for (const key of ['createdAt', 'updatedAt']) {
    if (!Number.isFinite(meta[key])) return fail('INVALID_PAYLOAD', `${label} meta.${key} must be a timestamp`)
  }
  return { ok: true }
}
/**
 * 改一份蓝图（契约 06 §三）。与角色的 `updateRole` 同一套口径：
 *
 * - 只覆盖 `draft` 里给了的字段，没提到的保持原样；
 * - 内容没变 → `changed: false`，调用方不要写文件、不要涨版本；
 * - 变了 → `version + 1`、写一条历史（`actor` 与一句话 `summary` 都必填）；
 * - **contentHash 在这里就算好**——`write` 会重算，但 `validate` 先跑，缺 hash 就是一条 INVALID_PAYLOAD。
 *
 * @param {any} existing
 * @param {any} draft
 * @param {{ at: number, actor: string, summary: string }} change
 * @returns {{ ok: true, value: any, changed: boolean } | { ok: false, error: any }}
 */
export function updateBlueprint(existing, draft, change) {
  if (typeof change?.summary !== 'string' || change.summary.trim() === '') {
    return fail('INVALID_PAYLOAD', 'every blueprint change needs a one-line summary for its history entry')
  }
  /** @type {any} */
  const next = {
    ...existing,
    ...(draft?.name !== undefined ? { name: draft.name } : {}),
    ...(draft?.purpose !== undefined ? { purpose: draft.purpose } : {}),
    ...(draft?.roster !== undefined ? { roster: draft.roster } : {}),
    ...(draft?.workflowId !== undefined ? { workflowId: draft.workflowId } : {}),
    ...(draft?.defaults !== undefined ? { defaults: draft.defaults } : {}),
    meta: { ...existing.meta, history: [...(existing.meta?.history ?? [])] },
  }
  const nextHash = blueprintHashOf(next)
  if (nextHash === blueprintHashOf(existing)) {
    return { ok: true, value: existing, changed: false }
  }
  next.meta.version = (existing.meta?.version ?? 0) + 1
  next.meta.updatedAt = change.at
  next.meta.contentHash = nextHash
  next.meta.history.push({
    revision: next.meta.version,
    at: change.at,
    actor: change.actor,
    contentHash: nextHash,
    summary: change.summary.trim(),
  })
  const valid = validateBlueprint(next)
  if (!valid.ok) return valid
  return { ok: true, value: next, changed: true }
}

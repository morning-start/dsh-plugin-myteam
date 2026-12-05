/**
 * Role（04 §3.2，R1–R7）—— 纯函数，不碰 IO。
 *
 * 角色是**定义**，不是事件，也不是运行时对象。这条界线一旦破，"角色可复用"就没了：
 *  - 不许有会话、任务、Attempt、进度（关键设计，04 §3.2 末句）；
 *  - 不许有项目相关的路径：只存 **zone 名**，而 zone 名能不能解析是项目的事（R1/R2）；
 *  - 不许有团队结构：谁是上级、谁给谁派活，是 TeamDef 的事（C28 不预设队形）。
 *
 * ## 一条自己定死的规矩：hash 用函数算，不读字段
 *
 * `meta.contentHash` 是**缓存**，写给人看、给 diff 看。任何判断（"副本有没有被改过"、
 * "在岗成员用的还是不是当初那个角色"）都必须调 `contentHashOf(role)` 重算。
 * 理由：文件是定义的真源，可能被手工编辑、可能被旧版本写过。
 * 信一个可能过期的字段，等于把"可追溯"建在缓存上。
 */

import { createHash } from 'node:crypto'

import { fail, ok } from '../kernel/result.js'
import { isValidId } from '../kernel/types.js'

/** R7：历史留最近 50 条，超出丢最旧。 */
export const ROLE_HISTORY_LIMIT = 50

/** v1 只支持这两个作用域。 */
export const ROLE_SCOPES = Object.freeze(['global', 'project'])

/**
 * @typedef {object} RoleDefinition
 * @property {string} id
 * @property {'global' | 'project'} scope
 * @property {{ name: string, purpose: string, instructions: string }} profile
 * @property {{ toolPolicy: { allow: string[], deny: string[] }, writeZones: string[], readZones: string[] | '*', skills: string[] }} capability
 * @property {{ version: number, contentHash: string, origin?: { scope: 'global' | 'project', id: string, initialHash: string }, history: { revision: number, at: number, actor: string, contentHash: string, summary: string }[], createdAt: number, updatedAt: number, archivedAt?: number }} meta
 */

/* ────────────────────────────── 校验 ────────────────────────────── */

/**
 * zone **名**的字符规则。
 *
 * 它必须不是路径：`src/web` 当 zone 名，就等于把路径写进角色，R1/C23 立刻破。
 * 空格也不收——名字要能进命令、进日志、进 URL，带空格只是给以后找麻烦。
 * @param {unknown} name
 */
export function isZoneName(name) {
  if (typeof name !== 'string') return false
  const trimmed = name.trim()
  if (trimmed === '' || trimmed !== name) return false
  if (trimmed === '.' || trimmed === '..' || trimmed === '*') return false
  return !/[/\\\s]/.test(trimmed)
}

/**
 * @param {unknown} zones
 * @returns {{ ok: true, value: string[] } | { ok: false, error: { code: string, message: string, retryable: boolean } }}
 */
function validateZoneList(zones) {
  if (!Array.isArray(zones)) {
    return fail('INVALID_PAYLOAD', 'writeZones must be an array of zone names')
  }
  for (const zone of zones) {
    if (!isZoneName(zone)) {
      return fail(
        'INVALID_PAYLOAD',
        `writeZones holds "${String(zone)}", which is not a zone name; a path here would break reuse across projects (R1/C23)`,
      )
    }
  }
  return ok([...new Set(/** @type {string[]} */ (zones))].sort())
}

/**
 * @param {unknown} policy
 * @returns {{ ok: true } | { ok: false, error: { code: string, message: string, retryable: boolean } }}
 */
function validateToolPolicy(policy) {
  if (typeof policy !== 'object' || policy === null) {
    return fail('INVALID_PAYLOAD', 'capability.toolPolicy must be an object with allow and deny')
  }
  const candidate = /** @type {Record<string, unknown>} */ (policy)
  for (const key of ['allow', 'deny']) {
    const list = candidate[key]
    if (!Array.isArray(list) || list.some((tool) => typeof tool !== 'string' || tool.trim() === '')) {
      return fail('INVALID_PAYLOAD', `capability.toolPolicy.${key} must be an array of tool names`)
    }
  }
  const allow = /** @type {string[]} */ (candidate.allow)
  const deny = /** @type {string[]} */ (candidate.deny)
  const both = allow.filter((tool) => deny.includes(tool))
  if (both.length > 0) {
    // 一个工具既允许又禁止，只能靠"谁判断得晚"决定结果——那就是随机行为
    return fail('INVALID_PAYLOAD', `tool(s) listed in both allow and deny: ${both.join(', ')}`)
  }
  return { ok: true }
}

/**
 * 校验一个角色定义（读文件、导入包、承接外部输入时都用它）。
 *
 * 只判**形状**，不判内容对不对：hash 对不对由 `contentHashOf` 重算，
 * zone 能不能解析由聘任那一层判（角色要能跨项目复用，这里判不了，也不该判）。
 *
 * @param {unknown} value
 * @returns {{ ok: true } | { ok: false, error: { code: string, message: string, retryable: boolean } }}
 */
export function validateRole(value) {
  if (typeof value !== 'object' || value === null) {
    return fail('INVALID_PAYLOAD', 'a role definition must be a JSON object')
  }
  const role = /** @type {Record<string, any>} */ (value)

  if (!isValidId(role.id)) {
    return fail('INVALID_PAYLOAD', `role id must be kebab-case ([a-z0-9-]), got ${String(role.id)}`)
  }
  if (!ROLE_SCOPES.includes(role.scope)) {
    return fail('INVALID_PAYLOAD', `role scope must be "global" or "project", got ${String(role.scope)}`)
  }

  const profile = role.profile
  if (typeof profile !== 'object' || profile === null) {
    return fail('INVALID_PAYLOAD', 'a role must carry a profile')
  }
  for (const key of ['name', 'purpose', 'instructions']) {
    // instructions 必须非空：这个产品的每个角色都是"专家 agent"，
    // 没有指令的角色就是一个空壳，建出来只会浪费一个成员位。
    if (typeof profile[key] !== 'string' || profile[key].trim() === '') {
      return fail('INVALID_PAYLOAD', `profile.${key} must be a non-empty string`)
    }
  }

  const capability = role.capability
  if (typeof capability !== 'object' || capability === null) {
    return fail('INVALID_PAYLOAD', 'a role must carry a capability')
  }
  const policy = validateToolPolicy(capability.toolPolicy)
  if (!policy.ok) return policy

  // R3/D8：没声明就是只读，所以缺省合法，`[]` 也合法
  const writeZones = validateZoneList(capability.writeZones ?? [])
  if (!writeZones.ok) return writeZones

  if (capability.readZones !== '*' && !Array.isArray(capability.readZones)) {
    return fail('INVALID_PAYLOAD', 'capability.readZones must be "*" or an array of zone names')
  }
  if (Array.isArray(capability.readZones)) {
    const readZones = validateZoneList(capability.readZones)
    if (!readZones.ok) return readZones
  }

  if (!Array.isArray(capability.skills) || capability.skills.some((skill) => typeof skill !== 'string')) {
    return fail('INVALID_PAYLOAD', 'capability.skills must be an array of skill names (v1: empty)')
  }

  const meta = role.meta
  if (typeof meta !== 'object' || meta === null) {
    return fail('INVALID_PAYLOAD', 'a role must carry meta')
  }
  if (!Number.isInteger(meta.version) || meta.version < 1) {
    return fail('INVALID_PAYLOAD', `meta.version must be an integer >= 1, got ${String(meta.version)}`)
  }
  if (typeof meta.contentHash !== 'string' || !meta.contentHash.startsWith('sha256:')) {
    return fail('INVALID_PAYLOAD', 'meta.contentHash must be a sha256:<hex> string')
  }
  for (const key of ['createdAt', 'updatedAt']) {
    if (typeof meta[key] !== 'number' || !Number.isFinite(meta[key])) {
      return fail('INVALID_PAYLOAD', `meta.${key} must be a finite epoch-millis number`)
    }
  }
  if (meta.archivedAt !== undefined && (typeof meta.archivedAt !== 'number' || !Number.isFinite(meta.archivedAt))) {
    return fail('INVALID_PAYLOAD', 'meta.archivedAt must be a finite epoch-millis number when present')
  }
  if (!Array.isArray(meta.history)) {
    return fail('INVALID_PAYLOAD', 'meta.history must be an array (R7)')
  }

  if (meta.origin !== undefined) {
    const origin = meta.origin
    if (typeof origin !== 'object' || origin === null) {
      return fail('INVALID_PAYLOAD', 'meta.origin must be an object when present')
    }
    if (!ROLE_SCOPES.includes(origin.scope) || !isValidId(origin.id)) {
      return fail('INVALID_PAYLOAD', 'meta.origin must name { scope, id } of the role it was copied from')
    }
    if (typeof origin.initialHash !== 'string' || !origin.initialHash.startsWith('sha256:')) {
      return fail('INVALID_PAYLOAD', 'meta.origin.initialHash must be a sha256:<hex> string (R6)')
    }
  }

  return { ok: true }
}

/* ────────────────────────────── hash ────────────────────────────── */

/**
 * 规范化：键排序、数组当集合排序、字符串修空白与换行。
 *
 * 为什么必须做：hash 要在**两个项目、两台机器**之间可比。
 * git 在 Windows 上可能给你 CRLF，在 Linux 上给你 LF —— 同一份角色文件，
 * 不归一化就会算出两个 hash，然后 `origin.initialHash` 永远对不上。
 *
 * @param {unknown} value
 * @returns {unknown}
 */
function canonicalize(value) {
  if (typeof value === 'string') return value.replace(/\r\n/g, '\n').trim()
  if (Array.isArray(value)) {
    return value.map(canonicalize).sort((a, b) => String(a).localeCompare(String(b)))
  }
  if (value && typeof value === 'object') {
    /** @type {Record<string, unknown>} */
    const out = {}
    for (const key of Object.keys(value).sort()) {
      out[key] = canonicalize(/** @type {Record<string, unknown>} */ (value)[key])
    }
    return out
  }
  return value
}

/**
 * R4：`contentHash` = 规范化 `profile + capability` 的 hash。
 *
 * **只**覆盖这两块。`meta`（版本、时间、历史）与 `scope` 都不进：
 *  - 进 meta：归档、改个说明就会让 hash 变，"内容变了"这句话就没意义了；
 *  - 进 scope：全局基线与项目副本内容相同却 hash 不同，
 *    `origin.initialHash` 就再也判断不出副本被改过（R6 真正想要的就是这个判断）。
 *
 * @param {RoleDefinition | { profile: unknown, capability: unknown }} role
 * @returns {string}
 */
export function contentHashOf(role) {
  const canonical = JSON.stringify(
    canonicalize({
      capability: /** @type {any} */ (role).capability,
      profile: /** @type {any} */ (role).profile,
    }),
  )
  return `sha256:${createHash('sha256').update(canonical, 'utf8').digest('hex')}`
}

/**
 * 磁盘上记的 hash 与重算结果是否一致（不一致只说明文件被改过，不代表坏）。
 * @param {RoleDefinition} role
 */
export function hashDrift(role) {
  return role.meta.contentHash !== contentHashOf(role)
}

/* ────────────────────────────── 造 / 改 ────────────────────────────── */

/**
 * 建一个角色定义（F2）。
 *
 * `writeZones` 缺省 = 只读（R3/D8）。这与 02 里 F2 那句「writeZones 非空」冲突，
 * 以模型为准：否则永远建不出只读角色，R3 就是一句死条文。
 *
 * @param {{ id: string, scope: 'global' | 'project', profile: { name: string, purpose: string, instructions: string }, capability?: { toolPolicy?: { allow?: string[], deny?: string[] }, writeZones?: string[], readZones?: string[] | '*', skills?: string[] }, at: number }} input
 * @returns {{ ok: true, value: RoleDefinition } | { ok: false, error: { code: string, message: string, retryable: boolean } }}
 */
export function createRole(input) {
  /** @type {any} */
  const capability = {
    toolPolicy: {
      allow: [...(input.capability?.toolPolicy?.allow ?? [])].sort(),
      deny: [...(input.capability?.toolPolicy?.deny ?? [])].sort(),
    },
    readZones: input.capability?.readZones ?? '*',
    skills: [...(input.capability?.skills ?? [])].sort(),
  }
  // 能力与责任边界解耦：**不写** writeZones = "边界由聘任时指定"；写 [] = "只读，永不给写集"。
  // 两者的 hash 不同，所以文件能如实表达是哪一种；不能靠"空数组"猜。
  if (input.capability?.writeZones !== undefined) capability.writeZones = [...input.capability.writeZones].sort()

  /** @type {RoleDefinition} */
  const role = {
    id: input.id,
    scope: input.scope,
    profile: { ...input.profile },
    capability,
    meta: {
      version: 1,
      contentHash: '',
      history: [],
      createdAt: input.at,
      updatedAt: input.at,
    },
  }
  role.meta.contentHash = contentHashOf(role)

  const valid = validateRole(role)
  if (!valid.ok) return valid
  return ok(role)
}

/**
 * 改角色（F3）。
 *
 * 内容没变就**原样返回**：不涨版本、不加历史。原因很简单——
 * "改了就变 hash" 的另一面是"没改就不该变"，否则历史里全是噪音，
 * 而 `origin.initialHash` 的判断会变成"看起来一直被改"。
 *
 * @param {RoleDefinition} role
 * @param {{ profile?: Partial<RoleDefinition['profile']>, capability?: Partial<RoleDefinition['capability']> }} patch
 * @param {{ at: number, actor: string, summary: string }} change
 * @returns {{ ok: true, value: RoleDefinition, changed: boolean } | { ok: false, error: { code: string, message: string, retryable: boolean } }}
 */
export function updateRole(role, patch, change) {
  if (typeof change.summary !== 'string' || change.summary.trim() === '') {
    // R7 的历史条目只有一句话；没有这句话，历史就退化成 hash 列表，人看不懂
    return fail('INVALID_PAYLOAD', 'every role change needs a one-line summary for its history entry')
  }

  /** @type {RoleDefinition} */
  const next = {
    ...role,
    profile: { ...role.profile, ...(patch.profile ?? {}) },
    capability: {
      ...role.capability,
      ...(patch.capability ?? {}),
      toolPolicy: {
        ...role.capability.toolPolicy,
        ...(patch.capability?.toolPolicy ?? {}),
      },
    },
    meta: { ...role.meta, history: [...role.meta.history] },
  }

  const nextHash = contentHashOf(next)
  if (nextHash === contentHashOf(role)) {
    return ok({ value: role, changed: false })
  }

  next.meta.version = role.meta.version + 1
  next.meta.updatedAt = change.at
  next.meta.contentHash = nextHash
  next.meta.history.push({
    revision: next.meta.version,
    at: change.at,
    actor: change.actor,
    contentHash: nextHash,
    summary: change.summary.trim(),
  })
  if (next.meta.history.length > ROLE_HISTORY_LIMIT) {
    next.meta.history = next.meta.history.slice(-ROLE_HISTORY_LIMIT)
  }

  const valid = validateRole(next)
  if (!valid.ok) return valid
  return ok({ value: next, changed: true })
}

/**
 * 软归档（R5）。
 *
 * 归档是**生命周期**，不是内容：不涨版本、不加历史、不改 hash。
 * 涨了版本会让"第 3 版的内容"和"第 3 版被归档了"混在一起，历史就没法读了。
 *
 * @param {RoleDefinition} role
 * @param {{ at: number }} change
 * @returns {{ ok: true, value: RoleDefinition } | { ok: false, error: { code: string, message: string, retryable: boolean } }}
 */
export function archiveRole(role, change) {
  if (role.meta.archivedAt !== undefined) {
    return ok(role)
  }
  /** @type {RoleDefinition} */
  const next = {
    ...role,
    meta: { ...role.meta, archivedAt: change.at, updatedAt: change.at },
  }
  return ok(next)
}

/** @param {RoleDefinition} role */
export function isArchived(role) {
  return role.meta.archivedAt !== undefined
}

/**
 * 复制一个角色（F4 / R6）。
 *
 * 副本与原件是**两条记录**：内容逐字相同（所以 hash 相同），但 `scope` 与 `origin` 不同。
 * `origin.initialHash` 记的是"复制那一刻的内容"，之后拿它和 `contentHashOf(副本)` 比，
 * 就知道副本有没有被改过——这正是 R6 想表达的，也是"可复用"能不能被审计的关键。
 *
 * 注意它**不检查 zone 能不能解析**：副本落在哪个项目、那个项目有没有这些 zone，
 * 是聘任时的事（R2）。在这里查，角色就跨不了项目了。
 *
 * @param {RoleDefinition} source
 * @param {{ id: string, scope: 'global' | 'project', at: number }} target
 * @returns {{ ok: true, value: RoleDefinition } | { ok: false, error: { code: string, message: string, retryable: boolean } }}
 */
export function copyFromRole(source, target) {
  /** @type {RoleDefinition} */
  const copy = {
    id: target.id,
    scope: target.scope,
    profile: { ...source.profile },
    capability: {
      toolPolicy: {
        allow: [...source.capability.toolPolicy.allow],
        deny: [...source.capability.toolPolicy.deny],
      },
      writeZones: [...source.capability.writeZones],
      readZones: Array.isArray(source.capability.readZones) ? [...source.capability.readZones] : source.capability.readZones,
      skills: [...source.capability.skills],
    },
    meta: {
      version: 1,
      contentHash: '',
      origin: { scope: source.scope, id: source.id, initialHash: contentHashOf(source) },
      history: [],
      createdAt: target.at,
      updatedAt: target.at,
    },
  }
  copy.meta.contentHash = contentHashOf(copy)

  const valid = validateRole(copy)
  if (!valid.ok) return valid
  return ok(copy)
}

/* ────────────────────────────── 引用计数 ────────────────────────────── */

/**
 * 哪些 TeamDef 引用了这个角色（R5/C19）。
 *
 * @param {string} roleId
 * @param {readonly { id: string, slots?: readonly { roleId: string, count?: number }[] }[]} teamDefs
 * @returns {{ teamDefId: string, count: number }[]}
 */
export function referencesOf(roleId, teamDefs) {
  /** @type {{ teamDefId: string, count: number }[]} */
  const refs = []
  for (const teamDef of teamDefs) {
    let count = 0
    for (const slot of teamDef.slots ?? []) {
      if (slot.roleId === roleId) count += slot.count ?? 1
    }
    if (count > 0) refs.push({ teamDefId: teamDef.id, count })
  }
  return refs
}

/**
 * 硬删除前的门禁：被引用就只能软归档（R5）。
 *
 * message 必须说清"被谁引用"——只说 `ROLE_IN_USE` 的话，
 * 用户下一步只能猜是哪个队形还挂着它。
 *
 * @param {string} roleId
 * @param {readonly { id: string, slots?: readonly { roleId: string, count?: number }[] }[]} teamDefs
 * @returns {{ ok: true } | { ok: false, error: { code: string, message: string, retryable: boolean } }}
 */
export function assertDeletable(roleId, teamDefs) {
  const refs = referencesOf(roleId, teamDefs)
  if (refs.length === 0) return { ok: true }
  const where = refs.map((ref) => (ref.count > 1 ? `${ref.teamDefId} (x${ref.count})` : ref.teamDefId)).join(', ')
  return fail(
    'ROLE_IN_USE',
    `role "${roleId}" is still used by ${where}; archive it instead, or remove the slot from those team definitions first`,
  )
}
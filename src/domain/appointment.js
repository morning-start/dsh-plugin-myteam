/**
 * 聘任的**规则**（04 §3.5，F5–F7；M1–M7 / C17 / D7 / D8 / D25）—— 纯函数，不碰 IO。
 *
 * 输入是"现在的投影 + 角色定义 + 你想干的事"，输出是"要写的那条事件的 payload"或一个拒绝码。
 * 这样写有三个好处，每一个都是被坑过才要的：
 *
 *  1. **规则可单测**：不需要事件存储、不需要会话、不需要模型，就能把 M1/M7 全部验一遍；
 *  2. **写之前就知道会不会失败**：失败在拼 payload 那一步，不会出现"事件写了一半再校验"；
 *  3. **一个动作一条事件**（C3）：payload 就是折叠它的全部输入，没有第二个写入点。
 *
 * ## 这里只做"本体"（聘任），分身（K1–K4）在 `clone.js`
 *
 * 分身的规则不是"聘任的变体"：聘任比的是**全团队**活跃成员（M1），分身只需 ⊂ 本体（K2）
 * 且与兄弟不相交——因为本体已经与全团队不相交，切片自动继承这个性质（04 §3.5 表）。
 * 两种校验写在一个函数里，一定会有人把其中一个当成另一个的特例然后改错。
 */

import { fail, ok } from '../kernel/result.js'
import { contentHashOf } from './role.js'
import { hashWriteSet, intersectionDetail, resolveWriteSet } from './writeset.js'
import { ENTITY_STATE, listOf } from './projection/core.js'

/**
 * 团队里**活跃**的成员（本体与分身都算，M1 明确要求"含分身"）。
 * @param {import('./projection/core.js').Projection} projection
 * @param {string} teamId
 */
export function activeMembersOf(projection, teamId) {
  return listOf(projection, 'member').filter(
    (record) => record.state === ENTITY_STATE.OK && record.data?.teamId === teamId && record.data?.status === 'active',
  )
}

/**
 * @param {import('./projection/core.js').Projection} projection
 * @param {string} teamId
 * @returns {{ ok: true, value: any } | { ok: false, error: { code: string, message: string, retryable: boolean } }}
 */
export function requireActiveTeam(projection, teamId) {
  const record = /** @type {any} */ (projection.entities.get(`team__${teamId}`))
  if (!record || record.state !== ENTITY_STATE.OK) {
    return fail('NOT_FOUND', `team "${teamId}" does not exist or is unreadable; create it first (F5)`)
  }
  if (record.data.status !== 'active') {
    return fail('INVALID_TRANSITION', `team "${teamId}" is ${record.data.status}; members can only be appointed to an active team`)
  }
  return ok(record.data)
}

/**
 * F5 建队的校验。返回 `team.created` 的 payload。
 *
 * 注意 `captainSession` 是必需的：唯一内建的结构就是"队长 → 成员"（C28 不预设队形），
 * 一支没有队长的队在模型里根本不存在。
 *
 * @param {import('./projection/core.js').Projection} projection
 * @param {{ teamId: string, name: string, goal: string, captainSession: unknown, fromTeamDef?: string | null, blueprintId?: string, blueprintHash?: string | null, workflowId?: string, at: number }} spec
 * @returns {{ ok: true, value: { name: string, goal: string, captainSession: unknown, fromTeamDef: string | null, blueprintId?: string, blueprintHash?: string | null, workflowId?: string } }
 *   | { ok: false, error: { code: string, message: string, retryable: boolean } }}
 */
export function planTeamCreation(projection, spec) {
  if (typeof spec.name !== 'string' || spec.name.trim() === '') {
    return fail('INVALID_PAYLOAD', 'a team needs a name')
  }
  if (typeof spec.goal !== 'string' || spec.goal.trim() === '') {
    return fail('INVALID_PAYLOAD', 'a team needs a goal; without one the captain has nothing to decide against')
  }
  if (spec.captainSession === undefined || spec.captainSession === null) {
    return fail(
      'INVALID_PAYLOAD',
      'a team needs a captain session; captain -> member is the only structure this plugin builds in',
    )
  }
  const existing = projection.entities.get(`team__${spec.teamId}`)
  if (existing) {
    // 同 id 再建一次 = 重放，不是"建第二支"
    return fail('ALREADY_EXISTS', `team "${spec.teamId}" already exists; pick another id or create nothing`)
  }

  // 契约 07 §六：从蓝图建队时记下来源（只记引用；改蓝图不影响这支已建的队）
  /** @type {Record<string, unknown>} */
  const origin = {}
  for (const key of ['blueprintId', 'workflowId']) {
    const value = spec[key === 'blueprintId' ? 'blueprintId' : 'workflowId']
    if (value === undefined || value === null) continue
    if (typeof value !== 'string' || value.trim() === '') {
      return fail('INVALID_PAYLOAD', `team.created ${key} must be a non-empty string when given`)
    }
    origin[key] = value.trim()
  }
  if (origin.blueprintId !== undefined) origin.blueprintHash = spec.blueprintHash ?? null

  // 并发闸门（契约 07 §7.2 R3）：默认 1；从蓝图建队时由 orchestration 传入 defaults.concurrency。
  const concurrency = spec.concurrency ?? 1
  if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 8) {
    return fail('INVALID_PAYLOAD', 'team concurrency must be an integer 1-8')
  }

  return ok({
    name: spec.name.trim(),
    goal: spec.goal.trim(),
    captainSession: spec.captainSession,
    fromTeamDef: spec.fromTeamDef ?? null,
    concurrency,
    ...origin,
  })
}

/**
 * F6 聘任（本体）的校验。返回 `member.appointed` 的 payload。
 *
 * 校验顺序是按"用户能看懂的顺序"排的，不是按代码方便：
 * 队在不在 → 角色能不能解析 → zone 能不能解析 → 是不是子集 → 会不会撞车。
 * 撞车放最后，因为它是唯一一条**依赖别人**的错误。
 *
 * @param {import('./projection/core.js').Projection} projection
 * @param {{ teamId: string, memberId: string, role: import('./role.js').RoleDefinition, zoneSubset?: readonly string[], instanceName?: string, zoneMap: { zones: Record<string, readonly string[]> }, sessionRef?: unknown, blueprintId?: string }} spec
 * @returns {{ ok: true, value: object } | { ok: false, error: { code: string, message: string, retryable: boolean } }}
 */
export function planAppointment(projection, spec) {
  const team = requireActiveTeam(projection, spec.teamId)
  if (!team.ok) return team

  const role = spec.role
  if (!role || typeof role !== 'object') {
    return fail('ROLE_UNRESOLVED', `role for member "${spec.memberId}" could not be resolved; create it or fix the reference`)
  }
  if (role.meta?.archivedAt !== undefined) {
    // R5：归档的角色不能再用来聘任（已聘任的不受影响）
    return fail('ROLE_UNRESOLVED', `role "${role.id}" is archived; a new appointment needs a live role`)
  }

  const declared = role.capability?.writeZones
  let requested = Array.isArray(declared) ? (spec.zoneSubset ?? declared) : (spec.zoneSubset ?? [])

  if (declared === undefined) {
    // 能力与责任边界解耦：角色**没有**写集，边界只能由聘任（队长）指定
    if (!Array.isArray(requested) || requested.length === 0) {
      return fail(
        'INVALID_PAYLOAD',
        `role "${role.id}" declares no write boundary, so the appointment must name the zones (the captain assigns the boundary)`,
      )
    }
  } else if (!Array.isArray(declared) || requested.length === 0) {
    // 显式 `[]` = 只读角色：任何 zone 都不给
    if (Array.isArray(requested) && requested.length > 0) {
      return fail('INVALID_PAYLOAD', `role "${role.id}" is read-only; it cannot take write zone(s) ${requested.join(', ')}`)
    }
  }

  if (Array.isArray(declared)) {
    if (declared.length === 0 && requested.length > 0) {
      return fail(
        'INVALID_PAYLOAD',
        `role "${role.id}" is read-only (explicit empty write set); it cannot take ${requested.join(', ')}`,
      )
    }
    // D25/M7：聘任可以收窄，但不能超出角色声明的范围
    const outside = requested.filter((zone) => !declared.includes(zone))
    if (outside.length > 0) {
      return fail(
        'INVALID_PAYLOAD',
        `zone(s) ${outside.join(', ')} are not part of role "${role.id}" (declared: ${declared.join(', ') || '(none)'}); ` +
          'appointment may narrow a write set, never widen it (D25)',
      )
    }
  }

  const writeSet = resolveWriteSet(requested, spec.zoneMap)
  if (!writeSet.ok) return writeSet

  // 读边界：与写集同源（zone 图），但**不强制**是写集的子集——只读角色也可读更广
  const readZones = spec.readZones ?? '*'
  /** @type {{ patterns: string[], wildcard: boolean }} */
  let readSet = { patterns: [], wildcard: true }
  if (readZones !== '*') {
    const resolvedRead = resolveWriteSet(readZones, spec.zoneMap)
    if (!resolvedRead.ok) return resolvedRead
    readSet = { patterns: /** @type {any} */ (resolvedRead).value.patterns, wildcard: false }
  }

  // M1/C17/D7：与团队内**所有**活跃成员（含分身）两两不相交
  for (const other of activeMembersOf(projection, spec.teamId)) {
    const theirs = other.data.writeSet
    if (!theirs) continue
    const detail = intersectionDetail(/** @type {any} */ (writeSet).value, {
      zones: [],
      patterns: theirs.patterns,
    })
    if (detail.length > 0) {
      const who = `${other.id} (${other.data.instanceName})`
      return fail(
        'WRITE_SET_CONFLICT',
        `member "${spec.memberId}" would overlap with ${who}: ${detail.join('; ')}. ` +
          'Split the zones, narrow this appointment with a subset, or appoint a read-only role',
      )
    }
  }

  /** @type {Record<string, unknown>} */
  const origin = {}
  if (spec.blueprintId !== undefined && spec.blueprintId !== null) {
    if (typeof spec.blueprintId !== 'string' || spec.blueprintId.trim() === '') {
      return fail('INVALID_PAYLOAD', 'member.appointed blueprintId must be a non-empty string when given')
    }
    origin.blueprintId = spec.blueprintId.trim()
  }

  return ok({
    teamId: spec.teamId,
    roleId: role.id,
    // C20/M3：聘任时把内容快照记下来，角色之后改了也不回溯
    roleHash: contentHashOf(role),
    instanceName: (spec.instanceName ?? role.profile?.name ?? role.id).trim(),
    writeSet: {
      patterns: /** @type {any} */ (writeSet).value.patterns,
      hash: hashWriteSet(/** @type {any} */ (writeSet).value),
    },
    readSet,
    sessionRef: spec.sessionRef ?? null,
    // 契约 07 §六：这一任是从哪份蓝图来的（手聘没有这个字段）
    ...origin,
  })
}

/**
 * 角色本身是不是只读（R3/D8）—— 面板要显示"这个成员只能看"。
 * @param {import('./role.js').RoleDefinition} role
 */
export function isReadOnlyRole(role) {
  // 只有显式 [] 才是只读；缺席表示"边界待聘任指定"，那时还不知道它读不读得了写不写得了
  return Array.isArray(role.capability?.writeZones) && role.capability.writeZones.length === 0
}
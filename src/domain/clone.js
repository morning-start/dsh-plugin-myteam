/**
 * 分身的规则（K1–K4 / M2′–M2‴，F6b）—— 纯函数。
 *
 * ## 分身不是"能力更弱的同事"
 *
 * 它是**同一个角色的另一双手**。所以它不该有自己的人格、工具或角色版本（K1），
 * 也不该能改比本体更多的文件（K2）。这个区别不是措辞：
 *
 *  聘任 = 引入一个新的职责 → 可以选任何角色 → 与**全团队**比写集
 *  分身 = 同一职责多几双手   → 必须与本体逐字同角色 → 只需 ⊂ 本体
 *
 * 第二行成立的原因：本体已经与全团队不相交，它的任何子集自动也不相交。
 * 所以分身**不需要**再跟全团队比一遍——但这句话只在"切片是真的子集"时成立，
 * 而"真的是子集"这件事由 `writeset.isStrictSlice` 兜（它 fail-closed，只认 `X/**` 形态）。
 *
 * ## 一处解释（写下来，因为它是我定的）
 *
 * **分身必须给出它要接的那部分 zone**（`zoneSubset`），空着不算数。
 * 理由是 K2 要的是**严格**切片，而"不传"等于"和本体一样大"——那就不是分身，
 * 是第二个本体，而两个本体之间没有任何东西能证明它们不会同时改同一行。
 * 这个解释也顺带回答了"只读分身"：它不会出现在这里，因为空集不会被放行。
 */

import { fail, ok } from '../kernel/result.js'
import { hashWriteSet, intersects, isStrictSlice, resolveWriteSet } from './writeset.js'
import { ENTITY_STATE } from './projection/core.js'
import { liveClonesOf } from './workload.js'
import { requireActiveTeam } from './appointment.js'

/**
 * @typedef {object} PlanCloneSpec
 * @property {string} teamId
 * @property {string} memberId           新分身的 id（由调用方给）
 * @property {string} parentId           本体
 * @property {readonly string[]} zoneSubset  分身接手的 zone（必须是本体写集的真子集）
 * @property {string} [instanceName]
 * @property {{ zones: Record<string, readonly string[]> }} zoneMap
 */

/**
 * @param {import('./projection/core.js').Projection} projection
 * @param {PlanCloneSpec} spec
 * @returns {{ ok: true, value: object } | { ok: false, error: { code: string, message: string, retryable: boolean } }}
 */
export function planClone(projection, spec) {
  const team = requireActiveTeam(projection, spec.teamId)
  if (!team.ok) return team

  const record = projection.entities.get(`member__${spec.parentId}`)
  if (!record || record.state !== ENTITY_STATE.OK) {
    return fail('NOT_FOUND', `body member "${spec.parentId}" does not exist or is unreadable`)
  }
  const body = record.data
  if (body.teamId !== spec.teamId) {
    return fail('NOT_FOUND', `body member "${spec.parentId}" does not belong to team "${spec.teamId}"`)
  }
  if (body.status !== 'active') {
    // 本体不在 active 时派分身，等于给一个停职的人开新的手（M2′ 的前置）
    return fail('MEMBER_NOT_ACTIVE', `body member "${spec.parentId}" is ${body.status}; only an active body can be cloned`)
  }

  // K3 / M2″：分身只有一层。本体自己已经是分身，就不能再派。
  if (body.parentId !== undefined && body.parentId !== null) {
    return fail(
      'CAPABILITY_ESCALATION',
      `member "${spec.parentId}" is itself a clone of "${body.parentId}"; clones are one level deep (K3)`,
    )
  }

  if (!Array.isArray(spec.zoneSubset) || spec.zoneSubset.length === 0) {
    return fail(
      'INVALID_PAYLOAD',
      `a clone must name the zones it takes; inheriting the body's whole write set is not a slice (K2). ` +
        `Body "${spec.parentId}" currently holds: ${(body.writeSet?.patterns ?? []).join(', ') || '(nothing)'}`,
    )
  }

  const resolved = resolveWriteSet(spec.zoneSubset, spec.zoneMap)
  if (!resolved.ok) return resolved
  const writeSet = /** @type {any} */ (resolved).value

  // K2 / M2：严格切片 —— 必须比本体小，而且每一条都被本体覆盖
  if (!isStrictSlice(writeSet, { zones: [], patterns: body.writeSet?.patterns ?? [] })) {
    return fail(
      'CAPABILITY_ESCALATION',
      `clone write set [${writeSet.patterns.join(', ')}] is not a strict slice of the body's ` +
        `[${(body.writeSet?.patterns ?? []).join(', ')}]; a clone may only take part of what the body holds (K2)`,
    )
  }

  // 兄弟不相交：本体互不相交不代表它的两块切片互不相交
  for (const sibling of liveClonesOf(projection, spec.parentId)) {
    if (intersects(writeSet, { zones: [], patterns: sibling.writeSet?.patterns ?? [] })) {
      return fail(
        'WRITE_SET_CONFLICT',
        `clone "${spec.memberId}" would overlap with its sibling "${sibling.id}" ` +
          `(${(sibling.writeSet?.patterns ?? []).join(', ')}); give each clone a disjoint slice`,
      )
    }
  }

  return ok({
    teamId: spec.teamId,
    parentId: spec.parentId,
    // K1 / M2′：逐字继承本体的角色身份，**不重新读角色定义**——
    // 分身不该有"更新版本的角色"，那是聘任的事。
    roleId: body.roleId,
    roleHash: body.roleHash,
    instanceName: (spec.instanceName ?? `${body.instanceName}（分身）`).trim(),
    writeSet: { patterns: writeSet.patterns, hash: hashWriteSet(writeSet) },
    // 读边界不是分身可以自己放宽的东西：逐字继承本体的读集（K1 的同一逻辑）
    readSet: body.readSet ?? { patterns: [], wildcard: true },
    // 批 7：会话可以由调用方带进来（派分身时先预留 session id、spawn、再写这条事件）。
    // 不带就是 null —— 那表示"还没有会话"，不是"随便给一个"。
    sessionRef: spec.sessionRef ?? null,
  })
}
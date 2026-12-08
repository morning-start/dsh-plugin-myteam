/**
 * member 的 reducer（目录 #4–#9）。
 *
 * 两条容易写错的：
 *
 * 1. **`teamId` 只能来自 payload。** 靠 actor 推是错的——actor 说的是"谁做的"，
 *    不是"关于谁"。队长给另一个团队派人时，actor 的 teamId 是**队长那个队**。
 * 2. **暂停/释放要看有没有可执行的 attempt**（M4/K4）。这条在 fold 侧也查一遍：
 *    用例层已经拦过一次，但历史是可以被手改的，两处都查才叫不变量。
 */

import { fail, ok } from '../../kernel/result.js'
import { liveClonesOf } from '../workload.js'
import { bad, hasLiveAttempt } from './context.js'

/** 成员状态边 —— 目录 #5–#9 的前置列。 */
export const MEMBER_EDGES = Object.freeze({
  'member.paused': Object.freeze({ from: Object.freeze(['active']), to: 'paused' }),
  'member.resumed': Object.freeze({ from: Object.freeze(['paused']), to: 'active' }),
  'member.released': Object.freeze({ from: Object.freeze(['active', 'paused']), to: 'released' }),
  'member.archived': Object.freeze({ from: Object.freeze(['released']), to: 'archived' }),
})

/** @param {any} data @param {any} payload @param {import('../../kernel/types.js').EventRecord} event @param {string | null} parentId */
function createMember(data, payload, event, parentId) {
  if (data) return bad('member event on a member that already exists')
  for (const field of ['teamId', 'roleId', 'roleHash', 'instanceName']) {
    if (typeof payload?.[field] !== 'string' || payload[field].trim() === '') {
      return bad(`member event needs ${field}`)
    }
  }
  const writeSet = payload.writeSet
  if (typeof writeSet !== 'object' || writeSet === null || !Array.isArray(writeSet.patterns)) {
    return bad('member event needs writeSet.patterns (a snapshot taken at appointment, M5)')
  }
  return ok({
    id: event.entity.id,
    teamId: payload.teamId,
    roleId: payload.roleId,
    roleHash: payload.roleHash,
    instanceName: payload.instanceName.trim(),
    parentId,
    writeSet: { patterns: [...writeSet.patterns], hash: writeSet.hash ?? null },
    // 读边界也是聘任时落的快照；老事件没带就按"不限制"处理（兼容）
    readSet: payload.readSet ?? { patterns: [], wildcard: true },
    sessionRef: payload.sessionRef ?? null,
    // 契约 07 §六：从蓝图聘任时记下来源（只记引用；手聘没有）
    ...(typeof payload.blueprintId === 'string' && payload.blueprintId !== '' ? { blueprintId: payload.blueprintId } : {}),
    status: 'active',
    createdAt: event.at,
    updatedAt: event.at,
  })
}

/** @param {any} data @param {string} type @param {import('../../kernel/types.js').EventRecord} event @param {import('./context.js').Ctx} ctx */
function moveMember(data, type, event, ctx) {
  if (!data) return bad(`${type} on a member that does not exist`)
  const edge = MEMBER_EDGES[type]
  if (!edge.from.includes(data.status)) {
    return fail('INVALID_TRANSITION', `${type} is only allowed from: ${edge.from.join(' / ')}; this member is "${data.status}"`)
  }
  if ((edge.to === 'paused' || edge.to === 'released') && hasLiveAttempt(ctx, data.id)) {
    return fail('MEMBER_BUSY', `${type} refused: this member still has an executable attempt; finish or revoke it first`)
  }
  // K4 / M2‴：本体下去之前先把分身收掉。少了这条，一支有分身的队伍可以
  // 暂停本体然后继续用分身干活——分身就没有归属了，切片也没人负责收回。
  if (edge.to !== 'active') {
    const clones = liveClonesOf(ctx, data.id)
    if (clones.length > 0) {
      return fail(
        'MEMBER_BUSY',
        `${type} refused: this member still has ${clones.length} live clone(s): ` +
          `${clones.map((clone) => clone.id).join(', ')}; release them first (K4)`,
      )
    }
  }
  return ok({ ...data, status: edge.to, updatedAt: event.at })
}

export const memberReducers = {
  'member.appointed'(data, payload, event) {
    return createMember(data, payload, event, null)
  },

  'member.cloned'(data, payload, event) {
    if (typeof payload?.parentId !== 'string') {
      return bad('member.cloned needs parentId (K1: a clone is the same role as its body)')
    }
    return createMember(data, payload, event, payload.parentId)
  },

  'member.paused'(data, payload, event, ctx) {
    return moveMember(data, 'member.paused', event, ctx)
  },
  'member.resumed'(data, payload, event, ctx) {
    return moveMember(data, 'member.resumed', event, ctx)
  },
  'member.released'(data, payload, event, ctx) {
    return moveMember(data, 'member.released', event, ctx)
  },
  'member.archived'(data, payload, event, ctx) {
    return moveMember(data, 'member.archived', event, ctx)
  },

  'member.rebound'(data, payload, event) {
    if (!data) return bad('member.rebound on a member that does not exist')
    const sessionRef = payload?.sessionRef
    if (!sessionRef) return bad('member.rebound needs a sessionRef')
    // 换绑一次算一代：Attempt 的世代比对靠它（T9）
    const generation = Number.isInteger(sessionRef.generation) ? sessionRef.generation : 1
    return ok({ ...data, sessionRef: { ...sessionRef, generation }, updatedAt: event.at })
  },
}
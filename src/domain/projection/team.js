/**
 * team 与 captain 的 reducer（目录 #1–#3）。
 *
 * 队长不是独立实体，它是 team 上的一个位置（`captain` 字段）——所以 `captain.handedOff`
 * 改的是 team 自己的 revision，而不是另一个实体的。这也是为什么 `ENTITY_KINDS` 里有
 * `captain` 却没有任何事件落在它上面：位置不需要自己的账本。
 */

import { ok } from '../../kernel/result.js'
import { bad } from './context.js'

export const teamReducers = {
  'team.created'(data, payload, event) {
    if (data) return bad('team.created on a team that already exists')
    if (typeof payload?.name !== 'string' || payload.name.trim() === '') return bad('team.created needs a name')
    if (typeof payload?.goal !== 'string' || payload.goal.trim() === '') return bad('team.created needs a goal')
    if (payload?.captainSession === undefined || payload.captainSession === null) {
      return bad('team.created must name the captain session (the only built-in structure is captain -> members)')
    }
    /** 契约 07 §六：从蓝图建队时记下来源。老事件没有这些字段，缺省不写。 */
    /** @type {Record<string, unknown>} */
    const origin = {}
    for (const field of ['blueprintId', 'blueprintHash', 'workflowId']) {
      const value = payload[field]
      if (value === undefined) continue
      if (field === 'blueprintHash' && value === null) {
        origin[field] = null
        continue
      }
      if (typeof value !== 'string' || value.trim() === '') return bad(`team.created ${field} must be a non-empty string`)
      origin[field] = value
    }

    // 并发闸门（契约 07 §7.2 R3）：建队时从蓝图 `defaults.concurrency` 固化；老事件没有就默认 1。
    const concurrency = payload?.concurrency ?? 1
    if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 8) {
      return bad('team.created concurrency must be an integer 1-8')
    }

    return ok({
      id: event.entity.id,
      name: payload.name.trim(),
      goal: payload.goal.trim(),
      status: 'active',
      fromTeamDef: payload.fromTeamDef ?? null,
      concurrency,
      ...origin,
      captain: {
        // 字段叫 sessionId 就**存字符串**。第一版存的是整个 `{host,id}` 对象，
        // 于是任何 `team.captain.sessionId === sessionId` 的比较永远为假，
        // 而且不报错——只是"这个会话是谁"永远答"不是谁"。
        // 与 `task-attempt.js` 的 `sessionId` 一个口径；裸字符串（老事件）也认。
        sessionId: typeof payload.captainSession === 'string' ? payload.captainSession : (payload.captainSession.id ?? null),
        host: typeof payload.captainSession === 'string' ? 'dsh' : (payload.captainSession.host ?? 'dsh'),
        generation: 1,
        since: event.at,
        status: 'active',
      },
      createdAt: event.at,
      updatedAt: event.at,
    })
  },

  'team.dissolved'(data, payload, event) {
    if (!data) return bad('team.dissolved on a team that does not exist')
    if (data.status === 'dissolved') return bad('team is already dissolved (TM3: dissolved is terminal)')
    return ok({ ...data, status: 'dissolved', dissolveReason: payload?.reason ?? null, updatedAt: event.at })
  },

  'captain.handedOff'(data, payload, event) {
    if (!data) return bad('captain.handedOff on a team that does not exist')
    const { toSession, generation } = payload ?? {}
    if (toSession === undefined || toSession === null) return bad('captain.handedOff needs toSession')
    if (!Number.isInteger(generation)) return bad('captain.handedOff needs an integer generation')
    if (generation !== data.captain.generation + 1) {
      // CP2/CP3：世代必须一次进一格，跳号说明有人绕过了交接流程
      return bad(`captain generation must advance by exactly 1: had ${data.captain.generation}, event says ${generation}`)
    }
    return ok({
      ...data,
      captain: { sessionId: toSession, generation, since: event.at, status: 'active' },
      updatedAt: event.at,
    })
  },
}
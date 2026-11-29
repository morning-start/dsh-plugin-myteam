/**
 * 投影 fold（04 §3.10 / D18）—— 事件的**唯一**读者，也是状态唯一的来处。
 *
 * 落盘的只有事件；任务、成员、命令、证据全部是这里 fold 出来的。所以这个文件有两条硬纪律：
 *
 *  1. **不猜。** 断号、类型不认识、升级不上去、非法转移 —— 一律把**那个实体**标成
 *     `unavailable` 并写明原因，绝不返回"看起来正常"的半截数据（契约 02 纪律 5 / P4）。
 *     一个实体坏了不该拖垮整个项目（PJ3：`degraded` 能干活，`blocked` 才不能）。
 *  2. **一个转移只有一处定义。** 状态机的边来自 `task-machine.js` 的 `TRANSITIONS`，
 *     fold 只问 `canApply`，不自己再抄一张表。抄一张，迟早两张不一样。
 *
 * ## 顺序：跨实体按 `orderKey`，实体内部按 `revision`
 *
 * E3 说 fold 一律用 `orderKey`。但 `orderKey` 第一段是 `at`——时钟一旦回拨，
 * 同一实体的 rev2 就可能排在 rev1 前面，被误判成断号。
 * 所以：**跨实体用 orderKey（事件之间的先后），实体内部用 revision（它自己的序号）**。
 * 这两件事本来就不是一回事。
 *
 * ## 为什么不用"按实体分组 fold"
 *
 * 分组很诱人（每个实体独立，写起来舒服），但 `task.completed` 要数这个任务有没有证据，
 * 而证据是**另一个实体**。分组 fold 会让完成先于证据被处理，然后把自己判成非法。
 * 单趟按 orderKey 走，就没有这个自伤。
 */

import { canApply, checkStateInvariants, TRANSITIONS, VERDICT_OUTCOMES } from './task-machine.js'
import { fail, ok } from '../kernel/result.js'
import { ENTITY_KINDS } from '../kernel/types.js'
import { isKnownEventType } from './events.js'
import { sortEvents } from '../kernel/order.js'
import { upcastEvent } from './upcast.js'

/** 实体状态：要么能用，要么明确不可用。没有"大概能用"。 */
export const ENTITY_STATE = Object.freeze({ OK: 'ok', UNAVAILABLE: 'unavailable' })

/** 命令类型（目录 #20）。 */
export const COMMAND_KINDS = Object.freeze(['progress', 'submit', 'blocked', 'question'])

/** 证据类型（目录 #23）。 */
export const EVIDENCE_KINDS = Object.freeze(['command-output', 'file', 'session', 'note'])

/** 成员状态边 —— 目录 #5–#9 的前置列。 */
const MEMBER_EDGES = Object.freeze({
  'member.paused': Object.freeze({ from: Object.freeze(['active']), to: 'paused' }),
  'member.resumed': Object.freeze({ from: Object.freeze(['paused']), to: 'active' }),
  'member.released': Object.freeze({ from: Object.freeze(['active', 'paused']), to: 'released' }),
  'member.archived': Object.freeze({ from: Object.freeze(['released']), to: 'archived' }),
})

/**
 * @typedef {{ code: string, message: string }} UnavailableReason
 * @typedef {{ kind: string, id: string, revision: number, state: string, reason?: UnavailableReason, data?: any }} EntityRecord
 * @typedef {{ entities: Map<string, EntityRecord> }} Projection
 */

/** @param {string} kind @param {string} id */
export function entityKeyOf(kind, id) {
  return `${kind}__${id}`
}

/** @returns {Projection} */
export function emptyProjection() {
  return { entities: new Map() }
}

/**
 * 取一个实体记录。`undefined` 表示"没有这条"，`state === 'unavailable'` 表示"有但坏了"——
 * 这两件事调用方必须分开处理。
 * @param {Projection} projection
 * @param {string} kind
 * @param {string} id
 * @returns {EntityRecord | undefined}
 */
export function entityOf(projection, kind, id) {
  return projection.entities.get(entityKeyOf(kind, id))
}

/**
 * 某类实体，按 id 排序（面板要稳定顺序，不能吃 Map 的插入顺序）。
 * @param {Projection} projection
 * @param {string} kind
 * @returns {EntityRecord[]}
 */
export function listOf(projection, kind) {
  return [...projection.entities.values()]
    .filter((record) => record.kind === kind)
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
}

/**
 * 团队里的成员 —— **派生**，不存在 team 上（TM2：memberIds 只是索引，权威在 members）。
 * @param {Projection} projection
 * @param {string} teamId
 */
export function membersOf(projection, teamId) {
  return listOf(projection, 'member').filter((record) => record.state === ENTITY_STATE.OK && record.data?.teamId === teamId)
}

/**
 * 坏掉的实体清单。面板要能说出"哪个实体坏了、为什么"，而不是给一张空看板。
 * @param {Projection} projection
 */
export function unavailableEntities(projection) {
  return [...projection.entities.values()]
    .filter((record) => record.state === ENTITY_STATE.UNAVAILABLE)
    .map((record) => ({ kind: record.kind, id: record.id, reason: record.reason }))
    .sort((a, b) => (entityKeyOf(a.kind, a.id) < entityKeyOf(b.kind, b.id) ? -1 : 1))
}

/**
 * 可比较的快照：用来证明"重建一次"与"增量 fold"结果相同（P3），也用来做测试断言。
 * @param {Projection} projection
 */
export function snapshot(projection) {
  /** @type {Record<string, unknown>} */
  const out = {}
  const keys = [...projection.entities.keys()].sort()
  for (const key of keys) {
    const record = /** @type {EntityRecord} */ (projection.entities.get(key))
    out[key] = {
      kind: record.kind,
      id: record.id,
      revision: record.revision,
      state: record.state,
      reason: record.reason ?? null,
      data: record.data ?? null,
    }
  }
  return out
}

/* ────────────────────────────── 小工具 ────────────────────────────── */

/** @param {string} message */
const bad = (message) => fail('INVALID_PAYLOAD', message)

/**
 * 校验事件里的转移，并返回目标状态。
 * 边只有一处定义（task-machine 的 TRANSITIONS），这里只是使用它。
 * @param {{ status: string }} data
 * @param {string} action
 */
function transition(data, action) {
  if (!canApply(data.status, action)) {
    return fail(
      'INVALID_TRANSITION',
      `event says ${action}, but the task is in "${data.status}"; ` +
        `this action is only allowed from: ${TRANSITIONS[action]?.from.join(' / ') ?? '(unknown)'}`,
    )
  }
  return ok(TRANSITIONS[action].to)
}

/** @param {any} attempt */
const attemptIsLive = (attempt) => attempt && attempt.outcome === undefined

/**
 * 成员身上还有没有可执行的 attempt（M4/K4 的 fold 侧核对）。
 * 判据用任务状态：`running` ⟺ 有一个还没收敛的 attempt。
 * @param {{ entities: Map<string, EntityRecord> }} ctx
 * @param {string} memberId
 */
function hasLiveAttempt(ctx, memberId) {
  for (const record of ctx.entities.values()) {
    if (record.kind !== 'task' || record.state !== ENTITY_STATE.OK) continue
    const data = record.data
    if (data?.status !== 'running') continue
    if (data.assignee?.memberId === memberId) return true
  }
  return false
}

/**
 * 某个任务有几条证据（EV4 的 fold 侧核对）。
 * @param {{ entities: Map<string, EntityRecord> }} ctx
 * @param {string} taskId
 */
function evidenceCountOf(ctx, taskId) {
  let count = 0
  for (const record of ctx.entities.values()) {
    if (record.kind !== 'evidence' || record.state !== ENTITY_STATE.OK) continue
    if (record.data?.taskId === taskId) count += 1
  }
  return count
}

/* ────────────────────────────── reducer 表 ────────────────────────────── */

/**
 * 一个 reducer：拿当前数据（新建时是 null）+ payload，返回新数据。
 * 只改自己这一份 `data`，**不许读别处再写别处**；只读 `ctx` 是允许的（完成时要数证据）。
 *
 * @type {Record<string, (data: any, payload: any, event: import('../kernel/types.js').EventRecord, ctx: { entities: Map<string, EntityRecord> }) => any>}
 */
const REDUCERS = {
  'team.created'(data, payload, event) {
    if (data) return bad('team.created on a team that already exists')
    if (typeof payload?.name !== 'string' || payload.name.trim() === '') return bad('team.created needs a name')
    if (typeof payload?.goal !== 'string' || payload.goal.trim() === '') return bad('team.created needs a goal')
    if (payload?.captainSession === undefined || payload.captainSession === null) {
      return bad('team.created must name the captain session (the only built-in structure is captain -> members)')
    }
    return ok({
      id: event.entity.id,
      name: payload.name.trim(),
      goal: payload.goal.trim(),
      status: 'active',
      fromTeamDef: payload.fromTeamDef ?? null,
      captain: { sessionId: payload.captainSession, generation: 1, since: event.at, status: 'active' },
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

  'member.appointed'(data, payload, event) {
    return createMember(data, payload, event, null)
  },

  'member.cloned'(data, payload, event) {
    if (typeof payload?.parentId !== 'string') return bad('member.cloned needs parentId (K1: a clone is the same role as its body)')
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
    const generation = Number.isInteger(sessionRef.generation) ? sessionRef.generation : 1
    return ok({ ...data, sessionRef: { ...sessionRef, generation }, updatedAt: event.at })
  },

  'task.created'(data, payload, event) {
    if (data) return bad('task.created on a task that already exists')
    if (typeof payload?.title !== 'string' || payload.title.trim() === '') return bad('task.created needs a title')
    if (!Array.isArray(payload?.acceptance) || payload.acceptance.length === 0) {
      // T1/E-系：AC 至少一条，否则"完成"永远没法判
      return bad('task.created needs at least one acceptance criterion')
    }
    const priority = payload?.priority ?? 1
    if (![0, 1, 2].includes(priority)) return bad(`priority must be 0, 1 or 2, got ${String(priority)}`)
    return ok({
      id: event.entity.id,
      title: payload.title.trim(),
      acceptance: [...payload.acceptance],
      status: 'planned',
      priority,
      zone: payload.zone ?? null,
      deps: [...new Set(payload.deps ?? [])],
      assignee: null,
      attempts: [],
      verdicts: [],
      createdAt: event.at,
      updatedAt: event.at,
    })
  },

  'task.updated'(data, _payload, event) {
    if (!data) return bad('task.updated on a task that does not exist')
    if (data.status === 'done' || data.status === 'cancelled') return bad('a finished task cannot be edited')
    /** @type {any} */
    const next = { ...data, updatedAt: event.at }
    const payload = _payload ?? {}
    if (payload.title !== undefined) next.title = payload.title
    if (payload.acceptance !== undefined) {
      if (!Array.isArray(payload.acceptance) || payload.acceptance.length === 0) return bad('acceptance cannot become empty')
      next.acceptance = [...payload.acceptance]
    }
    if (payload.priority !== undefined) {
      if (![0, 1, 2].includes(payload.priority)) return bad(`priority must be 0, 1 or 2, got ${String(payload.priority)}`)
      next.priority = payload.priority
    }
    if (payload.zone !== undefined) next.zone = payload.zone
    return ok(next)
  },

  'task.dep.added'(data, payload, event) {
    if (!data) return bad('task.dep.added on a task that does not exist')
    if (typeof payload?.dep !== 'string') return bad('task.dep.added needs a dep')
    if (data.deps.includes(payload.dep)) return ok(data) // 幂等：重复加同一条不是错，但也不该多一条
    return ok({ ...data, deps: [...data.deps, payload.dep], updatedAt: event.at })
  },

  'task.dep.removed'(data, payload, event) {
    if (!data) return bad('task.dep.removed on a task that does not exist')
    if (typeof payload?.dep !== 'string') return bad('task.dep.removed needs a dep')
    if (!data.deps.includes(payload.dep)) return ok(data)
    return ok({ ...data, deps: data.deps.filter((/** @type {string} */ dep) => dep !== payload.dep), updatedAt: event.at })
  },

  'task.assigned'(data, payload, event) {
    if (!data) return bad('task.assigned on a task that does not exist')
    const target = transition(data, 'assign')
    if (!target.ok) return target
    if (data.assignee) return fail('ATTEMPT_STALE', 'task already has an assignee; a second attempt needs a revoke first')
    const { memberId, attemptId, fromSeq } = payload ?? {}
    if (typeof memberId !== 'string' || typeof attemptId !== 'string') {
      return bad('task.assigned needs memberId and attemptId')
    }
    const attempt = {
      id: attemptId,
      memberId,
      generation: data.attempts.length + 1,
      sessionId: payload?.sessionRef?.id ?? payload?.sessionRef ?? null,
      fromSeq: Number.isInteger(fromSeq) ? fromSeq : 0,
      startedAt: event.at,
      consumedCommandId: payload?.consumedCommandId ?? null,
    }
    return ok({
      ...data,
      status: target.value,
      assignee: { memberId, attemptId },
      attempts: [...data.attempts, attempt],
      updatedAt: event.at,
    })
  },

  'task.submitted'(data, payload, event) {
    if (!data) return bad('task.submitted on a task that does not exist')
    const target = transition(data, 'submit')
    if (!target.ok) return target
    const attempt = data.attempts.find((/** @type {any} */ item) => item.id === payload?.attemptId)
    if (!attempt) return fail('ATTEMPT_STALE', `no attempt ${String(payload?.attemptId)} on this task`)
    if (!attemptIsLive(attempt)) return fail('ATTEMPT_STALE', `attempt ${attempt.id} already ended`)
    return ok({
      ...data,
      status: target.value,
      attempts: data.attempts.map((/** @type {any} */ item) =>
        item.id === attempt.id ? { ...item, outcome: 'submitted', toSeq: payload?.toSeq ?? null } : item,
      ),
      updatedAt: event.at,
      lastConsumedCommandId: payload?.consumedCommandId ?? null,
    })
  },

  'task.verdict'(data, payload, event) {
    if (!data) return bad('task.verdict on a task that does not exist')
    const target = transition(data, 'verdict')
    if (!target.ok) return target
    const { attemptId, outcome } = payload ?? {}
    if (!VERDICT_OUTCOMES.includes(outcome)) return bad(`verdict outcome must be one of: ${VERDICT_OUTCOMES.join(', ')}`)
    if (!data.attempts.some((/** @type {any} */ item) => item.id === attemptId)) {
      return fail('ATTEMPT_STALE', `no attempt ${String(attemptId)} on this task`)
    }
    const verdict = { id: `${attemptId}#verdict-${data.verdicts.length + 1}`, attemptId, outcome, note: payload?.note ?? '', at: event.at }
    // 目录 #17：只有 fail 回 planned（并清 assignee）；pass / blocked 留在 gate 等 complete。
    // 判据是 outcome，不是转移表的目标态 —— 表里 verdict 的目标永远是 gate，
    // 因为"回池子"是 outcome 带来的后果，不是一条独立的边。
    const backToPool = outcome === 'fail'
    return ok({
      ...data,
      verdicts: [...data.verdicts, verdict],
      status: backToPool ? 'planned' : data.status,
      assignee: backToPool ? null : data.assignee,
      updatedAt: event.at,
    })
  },

  'task.completed'(data, payload, event, ctx) {
    if (!data) return bad('task.completed on a task that does not exist')
    const target = transition(data, 'complete')
    if (!target.ok) return target
    if (!data.verdicts.some((/** @type {any} */ verdict) => verdict.outcome === 'pass')) {
      // T4：没有 pass 裁决就完成 —— 这条在 fold 侧也要挡住，不能只靠用例层
      return fail('TASK_NOT_READY', 'task.completed without a passing verdict; the history cannot be trusted')
    }
    if (evidenceCountOf(ctx, data.id) < 1) {
      // EV4：没有证据的 done 一律不算完成
      return fail('TASK_NOT_READY', 'task.completed without any evidence recorded for it (EV4)')
    }
    return ok({
      ...data,
      status: target.value,
      assignee: data.assignee,
      attempts: data.attempts.map((/** @type {any} */ item) =>
        item.id === payload?.attemptId ? { ...item, endedAt: event.at } : item,
      ),
      updatedAt: event.at,
    })
  },

  'task.cancelled'(data, payload, event) {
    if (!data) return bad('task.cancelled on a task that does not exist')
    const target = transition(data, 'cancel')
    if (!target.ok) return target
    return ok({
      ...data,
      status: target.value,
      cancelledReason: payload?.reason ?? null,
      // assignee 留着当历史；cancelled 不解除下游（T6），那是 dag 的事
      updatedAt: event.at,
    })
  },

  'command.reported'(data, payload, event) {
    if (data) return bad('command.reported on a command that already exists')
    if (event.actor.kind !== 'member') {
      return fail('FORBIDDEN', 'only a member can report a command (the event actor is not a member)')
    }
    if (!COMMAND_KINDS.includes(payload?.kind)) {
      return bad(`command kind must be one of: ${COMMAND_KINDS.join(', ')}`)
    }
    if (typeof payload?.taskId !== 'string' || typeof payload?.attemptId !== 'string') {
      return bad('command.reported needs taskId and attemptId')
    }
    return ok({
      id: event.entity.id,
      taskId: payload.taskId,
      attemptId: payload.attemptId,
      fromMemberId: event.actor.memberId,
      kind: payload.kind,
      payload: payload.payload ?? {},
      status: 'pending',
      expiresAt: payload.expiresAt ?? null,
      createdAt: event.at,
    })
  },

  'command.applied'(data, payload, event) {
    if (!data) return bad('command.applied on a command that does not exist')
    if (data.status !== 'pending') return bad(`command is already ${data.status}`)
    return ok({ ...data, status: 'applied', appliedAt: event.at })
  },

  'command.rejected'(data, payload, event) {
    if (!data) return bad('command.rejected on a command that does not exist')
    if (data.status === 'rejected') return bad('command is already rejected')
    if (typeof payload?.reason !== 'string' || payload.reason.trim() === '') {
      // C-4：驳回必须给原因，否则成员不知道该改什么
      return bad('command.rejected needs a reason')
    }
    return ok({ ...data, status: 'rejected', reason: payload.reason, rejectedAt: event.at })
  },

  'evidence.recorded'(data, payload, event) {
    if (data) return bad('evidence.recorded on evidence that already exists')
    if (event.actor.kind !== 'member') {
      return fail('FORBIDDEN', 'only a member can record evidence for their own attempt')
    }
    if (!EVIDENCE_KINDS.includes(payload?.kind)) {
      return bad(`evidence kind must be one of: ${EVIDENCE_KINDS.join(', ')}`)
    }
    if (typeof payload?.summary !== 'string' || payload.summary.trim() === '') {
      return bad('evidence needs a non-empty summary')
    }
    if (typeof payload?.taskId !== 'string' || typeof payload?.attemptId !== 'string') {
      return bad('evidence.recorded needs taskId and attemptId')
    }
    return ok({
      id: event.entity.id,
      taskId: payload.taskId,
      attemptId: payload.attemptId,
      kind: payload.kind,
      ref: payload.ref ?? null,
      summary: payload.summary.trim(),
      addedBy: event.actor.memberId,
      at: event.at,
    })
  },
}

/** @param {any} data @param {any} payload @param {import('../kernel/types.js').EventRecord} event @param {string | null} parentId */
function createMember(data, payload, event, parentId) {
  if (data) return bad('member event on a member that already exists')
  for (const field of ['teamId', 'roleId', 'roleHash', 'instanceName']) {
    if (typeof payload?.[field] !== 'string' || payload[field].trim() === '') {
      // teamId 必须来自 payload：靠 actor 推是错的，actor 说的是"谁做的"，不是"关于谁"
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
    sessionRef: payload.sessionRef ?? null,
    status: 'active',
    createdAt: event.at,
    updatedAt: event.at,
  })
}

/** @param {any} data @param {string} type @param {import('../kernel/types.js').EventRecord} event @param {{ entities: Map<string, EntityRecord> }} ctx */
function moveMember(data, type, event, ctx) {
  if (!data) return bad(`${type} on a member that does not exist`)
  const edge = MEMBER_EDGES[type]
  if (!edge.from.includes(data.status)) {
    return fail(
      'INVALID_TRANSITION',
      `${type} is only allowed from: ${edge.from.join(' / ')}; this member is "${data.status}"`,
    )
  }
  if ((edge.to === 'paused' || edge.to === 'released') && hasLiveAttempt(ctx, data.id)) {
    // M4/K4：身上还有可执行的 attempt 时不许暂停或释放
    return fail('MEMBER_BUSY', `${type} refused: this member still has an executable attempt; finish or revoke it first`)
  }
  return ok({ ...data, status: edge.to, updatedAt: event.at })
}

/* ────────────────────────────── fold 主循环 ────────────────────────────── */

/**
 * 把一个事件折进草稿投影（**就地修改**）。内部函数：公开入口是 `applyEvent` / `foldEvents`。
 *
 * @param {Projection} draft
 * @param {import('../kernel/types.js').EventRecord} event
 * @returns {true | { ok: false, error: { code: string, message: string, retryable: boolean } }} true = 折进去了
 */
function foldInto(draft, event) {
  if (!isKnownEventType(event.type)) {
    // 类型不认识 = 代码与数据版本不匹配，整份历史都不可信，直接拒（contracts/01）
    return fail('UNKNOWN_EVENT', `event ${event.key} has an unregistered type: ${event.type}`)
  }
  const reducer = REDUCERS[event.type]
  if (!reducer) {
    return fail('UNKNOWN_EVENT', `event ${event.key} is registered but has no reducer; add one before writing this type`)
  }
  if (!ENTITY_KINDS.includes(event.entity?.kind)) {
    return fail('UNKNOWN_EVENT', `event ${event.key} names an unknown entity kind: ${String(event.entity?.kind)}`)
  }

  const key = entityKeyOf(event.entity.kind, event.entity.id)
  const existing = draft.entities.get(key)

  if (existing && existing.state === ENTITY_STATE.UNAVAILABLE) {
    // 已经坏了就不要再往上叠：坏实体的后续事件不能把它"修好"
    return true
  }
  if (existing && event.revision <= existing.revision) {
    // 重放（同 key 或更旧）：幂等跳过（E1/C3）
    return true
  }

  const expectedRevision = existing ? existing.revision + 1 : 1
  if (event.revision !== expectedRevision) {
    const reason = {
      code: 'ENTITY_UNAVAILABLE',
      message:
        `revision gap: expected ${expectedRevision}, got ${event.revision} at event ${event.key}; ` +
        'the entity cannot be rebuilt and is marked unavailable until a human repairs it (C29)',
    }
    draft.entities.set(key, {
      kind: event.entity.kind,
      id: event.entity.id,
      revision: existing?.revision ?? 0,
      state: ENTITY_STATE.UNAVAILABLE,
      reason,
    })
    return true
  }

  const upgraded = upcastEvent(event)
  if (!upgraded.ok) {
    draft.entities.set(key, {
      kind: event.entity.kind,
      id: event.entity.id,
      revision: existing?.revision ?? 0,
      state: ENTITY_STATE.UNAVAILABLE,
      reason: { code: upgraded.error.code, message: upgraded.error.message },
    })
    return true
  }

  const applied = reducer(existing?.data ?? null, upgraded.value.payload, upgraded.value, draft)
  if (!applied.ok) {
    draft.entities.set(key, {
      kind: event.entity.kind,
      id: event.entity.id,
      revision: existing?.revision ?? 0,
      state: ENTITY_STATE.UNAVAILABLE,
      reason: { code: applied.error.code, message: applied.error.message },
    })
    return true
  }

  // 折完再核一遍不变式：机器不可能走到的状态，一定是数据坏了
  if (event.entity.kind === 'task') {
    const invariant = checkStateInvariants(applied.value)
    if (!invariant.ok) {
      draft.entities.set(key, {
        kind: 'task',
        id: event.entity.id,
        revision: event.revision,
        state: ENTITY_STATE.UNAVAILABLE,
        reason: { code: invariant.error.code, message: invariant.error.message },
      })
      return true
    }
  }

  draft.entities.set(key, {
    kind: event.entity.kind,
    id: event.entity.id,
    revision: event.revision,
    state: ENTITY_STATE.OK,
    data: applied.value,
  })
  return true
}

/**
 * 折一个事件，返回**新**投影（不改入参）。
 *
 * 增量用这个；重建用 `foldEvents`。两者结果必须相同（P3），测试里逐字节比。
 *
 * @param {Projection} projection
 * @param {import('../kernel/types.js').EventRecord} event
 * @returns {{ ok: true, value: Projection } | { ok: false, error: { code: string, message: string, retryable: boolean } }}
 */
export function applyEvent(projection, event) {
  const draft = { entities: new Map(projection.entities) }
  const folded = foldInto(draft, event)
  if (folded !== true) return folded
  return ok(draft)
}

/**
 * 从零重建投影。
 *
 * 顺序是**跨实体 orderKey**：`task.completed` 要数证据，而证据是别的实体；
 * 按实体分组 fold 会让完成先于证据，然后自己把自己判非法。
 *
 * @param {Iterable<import('../kernel/types.js').EventRecord>} events
 * @returns {{ ok: true, value: Projection } | { ok: false, error: { code: string, message: string, retryable: boolean } }}
 */
export function foldEvents(events) {
  const draft = emptyProjection()
  for (const event of sortEvents(events)) {
    const folded = foldInto(draft, event)
    if (folded !== true) return folded
  }
  return ok(draft)
}
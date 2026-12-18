/**
 * 队伍与成员的用例层（F5 / F6 / F7）。
 *
 * 这一层只做三件事：**读**（投影、角色定义）、**校验**（交给 `domain/appointment.js`）、
 * **写一条事件**。它自己不藏任何规则——因为规则一旦住进用例层，就再也没法单测了。
 *
 * ## 三条约定
 *
 * 1. **一次动作一条事件**（C3）：所有"写"都走 `appendOne`，它顺便把新投影算出来还回去。
 *    调用方因此不需要再 fold 一次，也不会出现"事件写了、内存没更新"的半截状态。
 * 2. **授权在这一层只做最粗的一刀**：这三条动作的触发者在目录里都写的是"队长"，
 *    所以这里断言 actor 是队长。**哪个队伍的队长、第几代**（C7/CP2）属于工具层，
 *    它有会话上下文，能拿 generation 比对；这里拿不到。
 * 3. **没有会话也能聘任**（批 3）：`sessionRef` 先写成 null，真会话在批 7 接 `Agents` 时补。
 *    M1/M7 这些规则跟"有没有会话"无关，所以现在就能全测。
 */

import { fail, ok } from '../kernel/result.js'

/** 一个本体最多同时带几个分身：分封制只许一层，但"一层"不等于"无限个"。 */
export const CLONE_FANOUT_LIMIT = 2
import { MEMBER_EDGES } from '../domain/projection/member.js'
import { planAppointment, planTeamCreation, requireActiveTeam } from '../domain/appointment.js'
import { planClone } from '../domain/clone.js'
import { createEvent } from '../domain/events.js'
import { ENTITY_STATE } from '../domain/projection/index.js'
import { createAppendOne } from './append-one.js'
import { hasLiveAttempt, liveClonesOf } from '../domain/workload.js'

/**
 * @typedef {object} CommandDeps
 * @property {import('../ports/ports.js').EventStore} store
 * @property {{ next: (prefix: string) => string }} ids
 * @property {{ now: () => number }} clock
 * @property {ReturnType<typeof import('./role-store.js').createRoleRepository>} roles
 */

/**
 * @param {CommandDeps} deps
 */
export function createTeamCommands(deps) {
  /** @param {any} actor */
  function requireCaptain(actor) {
    if (actor?.kind !== 'captain') {
      // 目录里 team.created / member.appointed / member.released 的触发者都是队长
      return fail('FORBIDDEN', 'only the captain can create a team or change its roster')
    }
    return ok(undefined)
  }

  /** 写一条事件并返回新投影。**唯一的写入口。** */
  const appendOne = createAppendOne(deps.store)

  return {
    /**
     * F5 建队。队长的会话在建立时就绑上了（唯一内建结构：队长 → 成员）。
     * @param {import('../domain/projection/core.js').Projection} projection
     * @param {any} actor
     * @param {{ teamId?: string, name: string, goal: string, captainSession: unknown, concurrency?: number, fromTeamDef?: string | null, blueprintId?: string, blueprintHash?: string | null, workflowId?: string }} input
     */
    async createTeam(projection, actor, input) {
      const authorized = requireCaptain(actor)
      if (!authorized.ok) return authorized

      const teamId = input.teamId ?? deps.ids.next('team')
      const planned = planTeamCreation(projection, { ...input, teamId })
      if (!planned.ok) return planned

      const event = createEvent({
        type: 'team.created',
        // 建队是自举动作：调用方还不可能知道 teamId（它正在被创建），所以 actor 里的
        // `teamId` 可能是空串。这里把它盖成真正的 id——留空串会让"谁做的"这个问题
        // 以后被答成"某支空 id 的队"，而那不是一支队。
        actor: { ...actor, teamId },
        at: deps.clock.now(),
        entity: { kind: 'team', id: teamId },
        revision: 1,
        payload: /** @type {any} */ (planned).value,
      })
      const written = await appendOne(projection, event)
      if (!written.ok) return written
      return ok({ teamId, .../** @type {any} */ (written).value })
    },

    /**
     * F6 聘任（本体）。写集在聘任时**固化**（M5），之后项目改 zone 映射也不回溯。
     * @param {import('../domain/projection/core.js').Projection} projection
     * @param {any} actor
     * @param {{ teamId: string, roleId: string, role?: any, zoneSubset?: readonly string[], instanceName?: string, zoneMap: { zones: Record<string, readonly string[]> }, memberId?: string, blueprintId?: string }} input
     */
    async appointMember(projection, actor, input) {
      const authorized = requireCaptain(actor)
      if (!authorized.ok) return authorized

      const team = requireActiveTeam(projection, input.teamId)
      if (!team.ok) return team

      // 调用方可能已经把角色解析好了（项目 → 全局的回退在工具层只做一次）
      const loaded = input.role
        ? { ok: true, value: input.role }
        : await (input.roles ?? deps.roles).read(input.roleId)
      if (!loaded.ok) {
        // 目录把"引用的角色不存在"定为 ROLE_UNRESOLVED；MANIFEST_INVALID 之类的照原样上抛
        if (/** @type {any} */ (loaded).error.code === 'NOT_FOUND') {
          return fail('ROLE_UNRESOLVED', `role "${input.roleId}" is not in this project's role library; create it first (F2)`)
        }
        return loaded
      }

      const memberId = input.memberId ?? deps.ids.next('member')
      const planned = planAppointment(projection, {
        teamId: input.teamId,
        memberId,
        role: /** @type {any} */ (loaded).value,
        zoneSubset: input.zoneSubset,
        readZones: input.readZones,
        instanceName: input.instanceName,
        zoneMap: input.zoneMap,
        sessionRef: input.sessionRef ?? null, // 有真会话就带上；没有就是 null（批 7 的 Agents 补上）
        blueprintId: input.blueprintId, // 契约 07 §六：从蓝图聘任时记下来源
      })
      if (!planned.ok) return planned

      const event = createEvent({
        type: 'member.appointed',
        actor,
        at: deps.clock.now(),
        entity: { kind: 'member', id: memberId },
        revision: 1,
        payload: /** @type {any} */ (planned).value,
      })
      const written = await appendOne(projection, event)
      if (!written.ok) return written
      return ok({ memberId, .../** @type {any} */ (written).value })
    },

    /**
     * F6b 派生分身（K1–K4）。**不读角色库**：分身的 `roleId`/`roleHash` 逐字继承本体（K1），
     * 读角色定义等于给分身一个"更新版本的角色"，那正是 K1 禁止的事。
     * @param {import('../domain/projection/core.js').Projection} projection
     * @param {any} actor
     * @param {{ teamId: string, parentId: string, zoneSubset?: readonly string[], instanceName?: string, zoneMap: { zones: Record<string, readonly string[]> }, memberId?: string }} input
     */
    async cloneMember(projection, actor, input) {
      const authorized = requireCaptain(actor)
      if (!authorized.ok) return authorized

      const memberId = input.memberId ?? deps.ids.next('member')
      const planned = planClone(projection, {
        teamId: input.teamId,
        memberId,
        parentId: input.parentId,
        zoneSubset: /** @type {any} */ (input.zoneSubset),
        instanceName: input.instanceName,
        zoneMap: input.zoneMap,
      })
      if (!planned.ok) return planned

      const event = createEvent({
        type: 'member.cloned',
        actor,
        at: deps.clock.now(),
        entity: { kind: 'member', id: memberId },
        revision: 1,
        payload: /** @type {any} */ (planned).value,
      })
      const written = await appendOne(projection, event)
      if (!written.ok) return written
      return ok({ memberId, .../** @type {any} */ (written).value })
    },

    /**
     * 成员给自己派一个分身（分封制：只对自己的上一级负责，不经过队长调度）。
     *
     * 与 cloneMember 的区别只有两处：
     * 1. 授权：actor 必须**是本体本人**（member.kind === 'member' 且 memberId === body.id）；
     * 2. 扇出上限：每个本体同时在跑的分身最多 CLONE_FANOUT_LIMIT 个（防止一个成员长出一棵树）。
     * 其余规则（K1 逐字继承角色、K2 写集严格切片、K3 分身只有一层）完全复用 planClone。
     */
    async cloneSelf(projection, actor, input) {
      if (actor?.kind !== 'member' || typeof actor.memberId !== 'string') {
        return fail('FORBIDDEN', '只有成员本人可以给自己派分身（myteam_clone_self）')
      }
      const own = projection.entities.get(`member__${actor.memberId}`)
      if (!own || own.state !== ENTITY_STATE.OK) {
        return fail('NOT_FOUND', `member "${actor.memberId}" does not exist or is unreadable`)
      }
      if (own.data.status !== 'active') {
        return fail('MEMBER_NOT_ACTIVE', `member "${actor.memberId}" is ${own.data.status}, so it cannot spawn clones`)
      }

      let activeClones = 0
      for (const [key, record] of projection.entities) {
        if (!key.startsWith('member__') || record.state !== ENTITY_STATE.OK) continue
        if (record.data.parentId === actor.memberId && record.data.status === 'active') activeClones += 1
      }
      if (activeClones >= CLONE_FANOUT_LIMIT) {
        return fail(
          'CLONE_FANOUT_LIMIT',
          `${actor.memberId} already has ${activeClones} active clone(s); the cap is ${CLONE_FANOUT_LIMIT}`,
        )
      }

      const memberId = input.memberId ?? deps.ids.next('member')
      const planned = planClone(projection, {
        teamId: own.data.teamId,
        memberId,
        parentId: actor.memberId,
        zoneSubset: /** @type {any} */ (input.zoneSubset),
        instanceName: input.instanceName,
        zoneMap: input.zoneMap,
        sessionRef: input.sessionRef ?? null,
      })
      if (!planned.ok) return planned

      const event = createEvent({
        type: 'member.cloned',
        actor,
        at: deps.clock.now(),
        entity: { kind: 'member', id: memberId },
        revision: 1,
        payload: /** @type {any} */ (planned).value,
      })
      const written = await appendOne(projection, event)
      if (!written.ok) return written
      return ok({ memberId, .../** @type {any} */ (written).value })
    },

    /**
     * F7 释放成员（M4：无活跃 attempt；K4：没有活跃分身）。
     * @param {import('../domain/projection/core.js').Projection} projection
     * @param {any} actor
     * @param {{ teamId: string, memberId: string }} input
     */
    async releaseMember(projection, actor, input) {
      const authorized = requireCaptain(actor)
      if (!authorized.ok) return authorized

      const record = projection.entities.get(`member__${input.memberId}`)
      if (!record || record.state !== ENTITY_STATE.OK) {
        return fail('NOT_FOUND', `member "${input.memberId}" does not exist or is unreadable`)
      }
      const member = record.data
      if (member.teamId !== input.teamId) {
        return fail('NOT_FOUND', `member "${input.memberId}" does not belong to team "${input.teamId}"`)
      }
      if (member.status === 'released' || member.status === 'archived') {
        return fail('MEMBER_NOT_ACTIVE', `member "${input.memberId}" is already ${member.status}`)
      }

      const busy = hasLiveAttempt(projection, input.memberId)
      if (busy) {
        // M4：释放前必须先收敛 attempt，否则那个任务的证据链会断在半空
        return fail('MEMBER_BUSY', `member "${input.memberId}" still holds a live attempt; revoke or finish it first`)
      }
      const clones = liveClonesOf(projection, input.memberId)
      if (clones.length > 0) {
        // K4：本体走之前先把分身收掉，否则切片就没了归属
        return fail(
          'MEMBER_BUSY',
          `member "${input.memberId}" still has ${clones.length} live clone(s): ${clones.map((clone) => clone.id).join(', ')}`,
        )
      }

      const event = createEvent({
        type: 'member.released',
        actor,
        at: deps.clock.now(),
        entity: { kind: 'member', id: input.memberId },
        revision: record.revision + 1,
        payload: {},
      })
      const written = await appendOne(projection, event)
      if (!written.ok) return written
      return ok({ memberId: input.memberId, .../** @type {any} */ (written).value })
    },

    /**
     * 换绑成员的会话（契约 01 #？，`member.rebound`）。
     *
     * 为什么需要它：`spawn` provider 不能冷续（台账 §3.62）——成员开局回合结束、会话卸载之后，
     * `sendMessage` 恒 `NOT_RESUMABLE`。派活前发现会话不活，就现场 spawn 一个新会话，
     * 写这条事件把成员指过去，再派活；**attempt 的 sessionId 就落在新会话上**，
     * 所以换绑必须发生在 assign 之前。
     *
     * 三条拒绝：非 active 成员（没什么可换）、没有活会话 id、以及**有活跃 attempt**
     * （attempt 里存着旧 sessionId，换绑会让 drain 读不到结束窗口）。
     *
     * @param {import('../domain/projection/core.js').Projection} projection
     * @param {any} actor
     * @param {{ teamId?: string, memberId: string, sessionRef: { host?: string, id: string } }} input
     */
    async rebindSession(projection, actor, input) {
      const authorized = requireCaptain(actor)
      if (!authorized.ok) return authorized

      const record = projection.entities.get(`member__${input.memberId}`)
      if (!record || record.state !== ENTITY_STATE.OK) {
        return fail('NOT_FOUND', `member "${input.memberId}" does not exist or is unreadable`)
      }
      const member = record.data
      if (input.teamId !== undefined && member.teamId !== input.teamId) {
        return fail('NOT_FOUND', `member "${input.memberId}" does not belong to team "${input.teamId}"`)
      }
      if (member.status !== 'active') {
        return fail('MEMBER_NOT_ACTIVE', `member "${input.memberId}" is ${member.status}; only an active member can be rebound`)
      }
      const nextId = input.sessionRef?.id
      if (typeof nextId !== 'string' || nextId.trim() === '') {
        return fail('INVALID_PAYLOAD', 'rebinding needs sessionRef.id: the session the member should be pointed at')
      }
      if (nextId === member.sessionRef?.id) {
        return fail('INVALID_PAYLOAD', `member "${input.memberId}" is already bound to session "${nextId}"`)
      }
      if (hasLiveAttempt(projection, input.memberId)) {
        return fail(
          'MEMBER_BUSY',
          `member "${input.memberId}" holds a live attempt: its attempt remembers the old session id, ` +
            'so rebinding now would leave drain without an end window. Finish or revoke the attempt first',
        )
      }

      const sessionRef = {
        host: input.sessionRef?.host ?? 'dsh',
        id: nextId,
        // 换绑一次算一代（T9）：generation 只增不减
        generation: (member.sessionRef?.generation ?? 1) + 1,
      }
      const event = createEvent({
        type: 'member.rebound',
        actor,
        at: deps.clock.now(),
        entity: { kind: 'member', id: input.memberId },
        revision: record.revision + 1,
        payload: { sessionRef, previousSessionRef: member.sessionRef ?? null },
      })
      const written = await appendOne(projection, event)
      if (!written.ok) return written
      return ok({ memberId: input.memberId, sessionRef, .../** @type {any} */ (written).value })
    },

    /**
     * 暂停 / 恢复是**队长的动作**（契约 01 #5/#6）。
     *
     * Q4 的口径：暂停只拦新派活，在跑的那次不强制打断——但契约同时又要求
     * "无活跃 Attempt" 才能暂停（M4 的变体），两条合起来就是：要暂停一个正在干活的成员，
     * 得先等它结束或由队长显式 `myteam_interrupt`。这里按契约走，冲突由 `MEMBER_BUSY` 如实说。
     *
     * @param {import('../domain/projection/core.js').Projection} projection
     * @param {any} actor
     * @param {{ memberId: string }} input
     * @param {'member.paused' | 'member.resumed'} type
     * @param {'paused' | 'active'} next
     */
    async changeMemberStatus(projection, actor, input, type, next) {
      const authorized = requireCaptain(actor)
      if (!authorized.ok) return authorized

      const record = projection.entities.get(`member__${input.memberId}`)
      if (!record || record.state !== ENTITY_STATE.OK) {
        return fail('NOT_FOUND', `member "${input.memberId}" does not exist or is unreadable`)
      }
      if (record.data.status === next) {
        return fail('INVALID_TRANSITION', `member "${input.memberId}" is already ${next}`)
      }
      // **写之前**就按转移表拒掉：appendOne 是"先写再折"，非法转移会留下一条坏事件。
      const edge = MEMBER_EDGES[type]
      if (!edge || !edge.from.includes(record.data.status)) {
        return fail(
          'INVALID_TRANSITION',
          `${type} is only allowed from ${edge ? edge.from.join(' / ') : '（未知转移）'}; this member is "${record.data.status}"`,
        )
      }

      const event = createEvent({
        type,
        actor,
        at: deps.clock.now(),
        entity: { kind: 'member', id: input.memberId },
        revision: record.revision + 1,
        payload: {},
      })
      const written = await appendOne(projection, event)
      if (!written.ok) return written
      return ok({ memberId: input.memberId, status: next })
    },

    /**
     * 解散团队 —— **人类专属**（契约 01 #2，C29）。队长不能解散自己的队，
     * 否则"解散"会变成模型逃避审查的手段。`dissolved` 是终态，重复解散直接拒。
     *
     * @param {import('../domain/projection/core.js').Projection} projection
     * @param {any} actor
     * @param {{ teamId: string, reason?: string }} input
     */
    async dissolveTeam(projection, actor, input) {
      if (actor?.kind !== 'human') {
        return fail('FORBIDDEN', 'only a human can dissolve a team (C29); the captain cannot dissolve its own team')
      }
      const record = projection.entities.get(`team__${input.teamId}`)
      if (!record || record.state !== ENTITY_STATE.OK) {
        return fail('NOT_FOUND', `team "${input.teamId}" does not exist or is unreadable`)
      }
      if (record.data.status === 'dissolved') {
        return fail('INVALID_TRANSITION', `team "${input.teamId}" is already dissolved (TM3: dissolved is terminal)`)
      }

      // 解散前的收尾检查（11 §2 C 的 draining）。两条判据，故意区别对待：
      //
      // ① **还有未结束的 attempt → 永远拒**，`force` 也不行。解散后没有人会再推进那个 attempt，
      //    投影里会留下一条永远 `running` 的任务——"不猜"要求投影说真话，这里不能制造一个永远醒不来的状态。
      // ② **还有 active 成员 → 默认拒**，`force: true` 才过。停成员是"打断回合"，不是状态转移
      //    （与 `/myteam_member_stop` 同口径），所以可以强制；强制时把停掉了谁记进事件里。
      const roster = [...projection.entities.values()]
        .filter((item) => item.kind === 'member' && item.state === ENTITY_STATE.OK && item.data?.teamId === input.teamId)
      const memberIds = new Set(roster.map((item) => item.id))
      const activeMembers = roster.filter((item) => item.data?.status === 'active').map((item) => item.id)

      /** @type {{ taskId: string, attemptId: string, memberId: string }[]} */
      const openAttempts = []
      for (const item of projection.entities.values()) {
        if (item.kind !== 'task' || item.state !== ENTITY_STATE.OK) continue
        for (const attempt of item.data?.attempts ?? []) {
          if (!attempt || attempt.outcome !== undefined) continue
          if (!memberIds.has(attempt.memberId)) continue
          openAttempts.push({ taskId: item.id, attemptId: attempt.id, memberId: attempt.memberId })
        }
      }

      if (openAttempts.length > 0) {
        const names = openAttempts.map((item) => `${item.taskId}/${item.attemptId}`).join(', ')
        return fail(
          'TEAM_BUSY',
          `team "${input.teamId}" still has ${openAttempts.length} open attempt(s): ${names}. ` +
            'Dissolving now would leave a task running forever. Revoke them first (myteam_task_revoke) or let them finish; ' +
            'force does not override this.',
        )
      }
      if (activeMembers.length > 0 && input?.force !== true) {
        return fail(
          'TEAM_BUSY',
          `team "${input.teamId}" still has ${activeMembers.length} active member(s): ${activeMembers.join(', ')}. ` +
            'Stop them first (/myteam_member_stop) or pass force:true to dissolve and stop them now.',
        )
      }

      const event = createEvent({
        type: 'team.dissolved',
        actor,
        at: deps.clock.now(),
        entity: { kind: 'team', id: input.teamId },
        revision: record.revision + 1,
        payload: {
          reason: input.reason ?? null,
          // 只在真的强制时记：普通解散不需要在事件里留个"没人被停"的空字段
          ...(activeMembers.length > 0 ? { forced: true, stoppedMembers: activeMembers } : {}),
        },
      })
      const written = await appendOne(projection, event)
      if (!written.ok) return written
      return ok({ teamId: input.teamId, status: 'dissolved', stoppedMembers: activeMembers })
    },
  }
}
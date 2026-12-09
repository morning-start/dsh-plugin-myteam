/**
 * team 领域的工具（7 个）。
 *
 * 只通过传入的 `build` / `deps` 装配，不 import 别的领域模块——领域之间的依赖为零。
 */

import { DEFAULT_ZONES } from '../../domain/project.js'
import { projectIdFromRoot } from '../../domain/project.js'
import { openProject } from '../project-open.js'
import { failure } from './shared.js'
import { loadRole } from './shared.js'
import { roleForSpawn } from './shared.js'

export function createTeamTools(ctx) {
  const { build, deps, teamIdParam } = ctx
  return [
    build({
      name: 'myteam_init',
      description:
        'Initialize project.json in this workspace (projectId, name, zone map). Safe to call again: ' +
        'it reports created=false and never overwrites an existing project.',
      // 同建队：初始化发生在任何身份存在之前
      options: { bootstrap: true },
      parameters: {
        type: 'object',
        properties: {
          projectId: { type: 'string', description: 'kebab-case; defaults to the workspace folder name' },
          name: { type: 'string', description: 'human name; defaults to projectId' },
          zones: {
            type: 'object',
            additionalProperties: { type: 'array', items: { type: 'string' } },
            description: 'zone name → glob patterns, e.g. {"app": ["app/**"], "docs": ["docs/**"]}',
          },
        },
        required: [],
      },
      async run(args, actor, sessionId) {
        if (typeof sessionId !== 'string' || sessionId === '') {
          return failure('NO_BINDING', 'initializing a project needs a session to attribute it to')
        }
        const root = await deps.rootOf(sessionId)
        if (!root) {
          return failure('PROJECT_NOT_INITIALIZED', 'this session has no working directory, so project.json has no place to live')
        }
        const definitions = deps.runtime.definitionsFor(root)
        if (!definitions) {
          return failure('PROJECT_NOT_INITIALIZED', `no definition store is available under ${root}`)
        }
        const fallbackId = String(root)
          .split(/[\\/]/)
          .filter(Boolean)
          .pop()
        const projectId = args.projectId ?? projectIdFromRoot(root)
        const opened = await openProject(definitions, {
          projectId,
          name: args.name ?? projectId,
          zones: args.zones ?? DEFAULT_ZONES,
        })
        if (!opened.ok) return failure(opened.error.code, opened.error.message)
        return {
          ok: true,
          created: opened.value.created,
          projectId: opened.value.project.projectId,
          message: opened.value.created
            ? `项目已初始化：${opened.value.project.projectId}（${Object.keys(opened.value.project.zones.zones).length} 个 zone）`
            : `项目已存在：${opened.value.project.projectId}（没有覆盖）`,
        }
      },
    }),

    build({
      name: 'myteam_create_team',
      description:
        'Create a team. You become its captain. With blueprintId the roster is appointed in one call ' +
        '(one member.appointed each); without it the team starts with no members.',
      // 见 prepare 的 bootstrap：建队不需要先有身份
      options: { bootstrap: true },
      parameters: {
        type: 'object',
        properties: {
          teamId: teamIdParam,
          name: { type: 'string', description: 'a short human name for the team' },
          goal: { type: 'string', description: 'what this team is for, in one sentence' },
          concurrency: {
            type: 'integer',
            description: 'how many tasks one member may run at once; the assign gate refuses past this unless force (default 1). ' +
              'From a blueprint this is taken from its defaults.concurrency',
          },
          blueprintId: {
            type: 'string',
            description:
              'appoint the blueprint roster (project first, then the global library); its workflowId must resolve, ' +
              'but nothing is instantiated until myteam_workflow_apply',
          },
        },
        required: ['name', 'goal'],
      },
      async run(args, actor, sessionId) {
        const root = args.blueprintId ? await deps.rootOf(sessionId) : null
        if (args.blueprintId && !root) {
          return { ok: false, code: 'PROJECT_NOT_INITIALIZED', message: 'a blueprint appointment needs the project root, so it cannot be located' }
        }
        if (args.blueprintId) {
          const zones = await deps.runtime.zoneMap(/** @type {string} */ (root))
          if (!zones.ok) return { ok: false, code: zones.error.code, message: zones.error.message }
          const planned = await deps.orchestration.createTeamFromBlueprint(deps.runtime.projection, actor, {
            teamId: args.teamId,
            name: args.name,
            goal: args.goal,
            captainSession: actor.session,
            blueprintId: args.blueprintId,
            zoneMap: zones.value,
            // 每个成员一个真会话：聘任不带上它，成员就接不了活（与 myteam_appoint 同一条纪律）
            sessionForMember: async ({ roleId }) => {
              const roles = deps.runtime.rolesFor(/** @type {string} */ (root))
              const loadedRole = await loadRole(deps, root, roleId)
              if (loadedRole && !loadedRole.ok) return { code: loadedRole.error.code, message: loadedRole.error.message }
              const role = roleForSpawn(loadedRole)
              if (!deps.agents || !deps.ids) return null
              return deps.agents.spawn({ sessionId: deps.ids.next('session'), parentSessionId: sessionId, role })
            },
          }, /** @type {string} */ (root))
          if (!planned.ok) return { ok: false, code: planned.error.code, message: planned.error.message }
          const value = planned.value
          // 写集是**多个模式**，用顿号分隔；用 `/` 拼会读成一个大模式（真机里 `app/**/backend/**`）。
          const lines = value.members.map((member) => `${member.memberId}（${member.instanceName}，写集 ${member.writeSet.join('、') || '只读'}）`)
          const failed = value.failed.length > 0
            ? `；未聘 ${value.failed.length} 个：${value.failed.map((item) => `${item.roleId}#${item.index} ${item.code}`).join(', ')}`
            : ''
          return {
            ok: true,
            teamId: value.teamId,
            blueprintId: value.blueprintId,
            workflowId: value.workflowId,
            members: value.members,
            failed: value.failed,
            message:
              `队伍已建：${value.teamId}（按蓝图 ${value.blueprintId}，源自${value.from === 'global' ? '全局库' : '项目'}）；` +
              `已聘 ${value.members.length} 人：${lines.join('、')}${failed}`,
          }
        }

        const result = await deps.teams.createTeam(deps.runtime.projection, actor, {
          teamId: args.teamId,
          name: args.name,
          goal: args.goal,
          concurrency: args.concurrency,
          // 队长就是按这个会话认出来的，不需要调用方声明
          captainSession: actor.session,
        })
        if (!result.ok) return { ok: false, code: result.error.code, message: result.error.message }
        return { ok: true, teamId: result.value.event.entity.id, message: `队伍已建：${result.value.event.entity.id}` }
      },
    }),

    build({
      name: 'myteam_appoint',
      description:
        'Appoint a member from a role definition. The new member may not share files with any active member, ' +
        'so pass a zone subset when the role covers more than one area.',
      parameters: {
        type: 'object',
        properties: {
          teamId: { type: 'string' },
          roleId: { type: 'string', description: 'a role id from the project roles directory' },
          zoneSubset: { type: 'array', items: { type: 'string' }, description: 'the zones this instance takes; omit only if the role declares one' },
          readZones: {
            type: 'array',
            items: { type: 'string' },
            description: 'the zones this member may read; omit for unrestricted ("*"), the captain assigns this boundary',
          },
          instanceName: { type: 'string' },
          memberId: teamIdParam,
        },
        required: ['teamId', 'roleId'],
      },
      async run(args, actor, sessionId) {
        const root = await deps.rootOf(sessionId)
        if (!root) {
          return { ok: false, code: 'PROJECT_NOT_INITIALIZED', message: 'this session has no working directory, so project.json cannot be located' }
        }
        const zones = await deps.runtime.zoneMap(root)
        if (!zones.ok) return { ok: false, code: zones.error.code, message: zones.error.message }

        // 聘任要带上**真会话**，否则这个成员没法接活（分配时会被"没有会话"拦住）。
        // 成员的工具面与人设来自**角色定义**，不是来自一个专属预设：
        // 聘任时把角色的 profile / toolPolicy 读出来，交给创建钩子注入。
        const roles = deps.runtime.rolesFor(root)
        const loadedRole = await loadRole(deps, root, args.roleId)
        if (loadedRole && !loadedRole.ok) {
          return { ok: false, code: loadedRole.error.code, message: loadedRole.error.message }
        }
        const role = roleForSpawn(loadedRole)

        // 没有 Agents 端口时仍然允许聘任，但要在返回里说清楚——**不能让人以为成员能干活了**。
        let sessionRef = null
        if (deps.agents && deps.ids) {
          const spawned = await deps.agents.spawn({
            sessionId: deps.ids.next('session'),
            parentSessionId: sessionId,
            role,
          })
          if (!spawned.ok) return { ok: false, code: spawned.error.code, message: spawned.error.message }
          sessionRef = spawned.value.session
        }

        const result = await deps.teams.appointMember(deps.runtime.projection, actor, {
          teamId: args.teamId,
          roleId: args.roleId,
          role: loadedRole?.ok ? loadedRole.value : undefined,
          zoneSubset: args.zoneSubset,
          readZones: args.readZones,
          instanceName: args.instanceName,
          memberId: args.memberId,
          zoneMap: zones.value,
          // 角色库也是**按根**的：同一个进程里不同会话可能在不同项目
          roles,
          sessionRef,
        })
        if (!result.ok) return { ok: false, code: result.error.code, message: result.error.message }
        return {
          ok: true,
          memberId: result.value.event.entity.id,
          hasSession: Boolean(sessionRef),
          sessionId: sessionRef?.id ?? null,
          message: sessionRef
            ? `成员已聘任：${result.value.event.entity.id}（会话 ${sessionRef.id}）`
            : `成员已聘任：${result.value.event.entity.id}，但**没有会话**——他接不了活（Agents 未接线）`,
        }
      },
    }),

    build({
      name: 'myteam_pause',
      description:
        'Pause a member: it keeps its seat and write set, but assignment refuses new work until resumed. ' +
        'Refused while the member still has a live attempt — interrupt it first.',
      parameters: { type: 'object', properties: { memberId: { type: 'string' } }, required: ['memberId'] },
      async run(args, actor) {
        const result = await deps.teams.changeMemberStatus(
          deps.runtime.projection,
          actor,
          { memberId: args.memberId },
          'member.paused',
          'paused',
        )
        if (!result.ok) return failure(result.error.code, result.error.message)
        return { ok: true, memberId: args.memberId, message: `成员已暂停：${args.memberId}（新活不会再派给它）` }
      },
    }),

    build({
      name: 'myteam_resume',
      description: 'Resume a paused member so it can take new work again.',
      parameters: { type: 'object', properties: { memberId: { type: 'string' } }, required: ['memberId'] },
      async run(args, actor) {
        const result = await deps.teams.changeMemberStatus(
          deps.runtime.projection,
          actor,
          { memberId: args.memberId },
          'member.resumed',
          'active',
        )
        if (!result.ok) return failure(result.error.code, result.error.message)
        return { ok: true, memberId: args.memberId, message: `成员已恢复：${args.memberId}` }
      },
    }),

    build({
      name: 'myteam_release',
      description:
        'Release a member: it stops taking work and leaves the roster (status released). ' +
        'Refused while it still holds a live attempt or live clones.',
      parameters: { type: 'object', properties: { memberId: { type: 'string' } }, required: ['memberId'] },
      async run(args, actor) {
        const record = deps.runtime.projection.entities.get(`member__${args.memberId}`)
        if (!record || record.state !== 'ok') {
          return failure('NOT_FOUND', `member "${args.memberId}" does not exist or is unreadable`)
        }
        const result = await deps.teams.releaseMember(deps.runtime.projection, actor, {
          teamId: record.data.teamId,
          memberId: args.memberId,
        })
        if (!result.ok) return failure(result.error.code, result.error.message)
        return { ok: true, memberId: args.memberId, message: `成员已释放：${args.memberId}` }
      },
    }),

    build({
      name: 'myteam_archive',
      description: 'Archive a released member. Only a released member can be archived; the record stays readable.',
      parameters: { type: 'object', properties: { memberId: { type: 'string' } }, required: ['memberId'] },
      async run(args, actor) {
        const result = await deps.teams.changeMemberStatus(
          deps.runtime.projection,
          actor,
          { memberId: args.memberId },
          'member.archived',
          'archived',
        )
        if (!result.ok) return failure(result.error.code, result.error.message)
        return { ok: true, memberId: args.memberId, message: `成员已归档：${args.memberId}` }
      },
    })
  ]
}

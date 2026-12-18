/**
 * MyTeam —— 多智能体团队插件（队长派活、成员执行、每一步留痕）。
 *
 * 这一层只做**接线**：拿宿主服务、拼出适配器、注册守卫与工具。
 * 真正的判定在 `src/domain/`，用例在 `src/app/`，与宿主打交道在 `src/adapters/`。
 * 想改逻辑就去那三层，别在这里加判断——这里没有测试，那三层有。
 *
 * 两个约定（脚手架里也写着）：
 *
 * 1. 凡是注册出去的东西都包在 `ctx.effect(...)` 里，卸载时才会被移除；
 * 2. 用到的服务必须写进 `inject`：没声明的 `ctx.<service>` 会被上下文代理拒绝，
 *    而声明了又不用会让插件一直等它。
 */

import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

import { DEFAULT_ZONES } from './src/domain/project.js'
import { openProject } from './src/app/project-open.js'
import { createPanelInputs } from './src/app/panel-inputs.js'
import { BLUEPRINTS_DIR, WORKFLOWS_DIR } from './src/kernel/paths.js'
import { readBuiltinDefinitions } from './src/adapters/builtin-definitions.js'
import { seedBuiltinDefinitions } from './src/app/builtin-seeding.js'
import { createProjectBootstrap } from './src/app/project-bootstrap.js'
import { createProjectInitCommand } from './src/app/project-init-command.js'
import { createRepeatTracker, repeatNote } from './src/app/panel-repeat.js'
import { createSessionLifecycle } from './src/app/session-lifecycle.js'
import { createOnceInitializer } from './src/app/lifecycle-init.js'
import { createLifecycleCounters } from './src/app/lifecycle-counters.js'
import { classifyOpenFailure } from './src/app/project-open-failure.js'
import { createLifecycleLog } from './src/app/lifecycle-log.js'

export const name = 'myteam'

// 批 7 的探针里都实测存在（`hasTools/hasSessions/hasAgents/hasWorkspaceChanges/hasWorkingDirectory`）。
// 声明了它们，插件就会等它们全部就绪——**这是刻意的**：少一个，工具就会静默地少一半能力。
// `storageDomain` 已不再使用（记忆 / 回执 / 事件域都搬到项目工作区，见 src/adapters/project-stores.js 与 project-runtimes.js）。
export const inject = ['tools', 'commands', 'workingDirectory', 'sessions', 'agents', 'subagents', 'workspaceChanges']

/**
 * `ctx` 用 `any` 而不是宿主自己的 Context 类型：本包不依赖类型包，
 * 而 `depends:bare-name` 会（正确地）把那条 JSDoc 注解当成一个解析不了的裸依赖。
 *
 * @param {any} ctx
 * @param {unknown} config
 */
export async function apply(ctx, config) {
  // 「客户端入口」行：profile 根上挂的同一个包，只为了让宿主加载本包的 `dsh.client`。
  // 真正的工具/命令/面板数据都在 preset 里的那一行；这一行**什么都不注册**。
  if (config?.clientOnly === true) return

  const [
    { createProjectRuntimes },
    { createMemberCommands },
    { createCaptainTools, createMemberTools },
    { createTaskCommands },
    { createTeamCommands },
    { createRunCommands },
    { createKnowledgeCommands },
    { createMessageCommands },
    { createAgents },
    { createChangeLog },
    { createSessions },
    { CAPTAIN_TOOL_NAMES, MEMBER_TOOL_NAMES },
    { createMemberSetup },
    { applyMemberRole },
    { createClock, createIds },
    { handlePanelRequest },
    { createRunStartCommand },
    { createDissolveCommand },
    { createProjectUpdateCommand },
    { createMigrateCommand },
    { createRolePublishCommand },
    { createGlobalRoleUpdateCommand },
    { createDefinitionRepository },
    { createDefinitionStore },
    { updateBlueprint, validateBlueprint, blueprintHashOf },
    { updateWorkflow, validateWorkflow, workflowHashOf },
    { createDefinitionSaveCommand },
    { createGlobalCopyCommand, createGlobalArchiveCommand },
    { createAgentLogCommand, createMemberLogCommand },
    { createProjectStores },
    { createOrchestrationCommands },
    { createRunCloseCommand, createRunCancelCommand },
    { createMemberStopCommand },
  ] = await Promise.all([
    import('./src/adapters/project-runtimes.js'),
    import('./src/app/member-commands.js'),
    import('./src/app/tools.js'),
    import('./src/app/task-commands.js'),
    import('./src/app/team-commands.js'),
    import('./src/app/run-commands.js'),
    import('./src/app/knowledge-commands.js'),
    import('./src/app/message-commands.js'),
    import('./src/adapters/agents.js'),
    import('./src/adapters/change-log.js'),
    import('./src/adapters/sessions.js'),
    import('./src/app/tools.js'),
    import('./src/app/member-setup.js'),
    import('./src/app/member-role.js'),
    import('./src/kernel/ids.js'),
    import('./src/app/panel.js'),
    import('./src/app/run-start-command.js'),
    import('./src/app/dissolve-command.js'),
    import('./src/app/project-update-command.js'),
    import('./src/app/migrate-command.js'),
    import('./src/app/role-publish-command.js'),
    import('./src/app/global-role-update-command.js'),
    import('./src/app/definition-repository.js'),
    import('./src/adapters/definition-store.js'),
    import('./src/domain/blueprint.js'),
    import('./src/domain/workflow.js'),
    import('./src/app/global-definition-save-command.js'),
    import('./src/app/global-copy-command.js'),
    import('./src/app/member-log-command.js'),
    import('./src/adapters/project-stores.js'),
    import('./src/app/orchestration-commands.js'),
    import('./src/app/run-human-commands.js'),
    import('./src/app/member-stop-command.js'),
  ])

  const ids = createIds()
  const clock = createClock()
  // 项目根：部署级兜底目录。成员的会话 cwd 可能不同，但那属于批 9 的细化。
  const root = typeof ctx.workingDirectory?.defaultDirectory === 'string' ? ctx.workingDirectory.defaultDirectory : undefined

  // 全局层（契约 05）：放在 `<DSH_HOME or ~/.dsh>/myteam/global`。它是**文件**，不是事件域——
  // 跨项目共享的是定义（D18），不是运行态。
  const { homedir } = await import('node:os')
  const { join } = await import('node:path')
  const globalRoot = join(process.env.DSH_HOME || join(homedir(), '.dsh'), 'myteam', 'global')

  const globalDefinitions = createDefinitionStore(globalRoot)
  const globalBlueprints = createDefinitionRepository({
    definitions: globalDefinitions,
    dir: BLUEPRINTS_DIR,
    validate: validateBlueprint,
    hashOf: blueprintHashOf,
    label: 'blueprint',
  })
  const globalWorkflows = createDefinitionRepository({
    definitions: globalDefinitions,
    dir: WORKFLOWS_DIR,
    validate: validateWorkflow,
    hashOf: workflowHashOf,
    label: 'workflow',
  })

  const saveBlueprint = createDefinitionSaveCommand({
    repository: globalBlueprints,
    kind: 'blueprint',
    update: updateBlueprint,
    baseOf: (id, draft) => ({
      id,
      origin: 'user',
      name: draft.name,
      purpose: draft.purpose,
      roster: draft.roster ?? [],
      workflowId: draft.workflowId ?? null,
      defaults: draft.defaults,
      meta: draft.meta,
    }),
    commandName: '/myteam_blueprint_save',
  })
  const saveWorkflow = createDefinitionSaveCommand({
    repository: globalWorkflows,
    kind: 'workflow',
    update: updateWorkflow,
    baseOf: (id, draft) => ({
      id,
      origin: 'user',
      name: draft.name,
      goal: draft.goal,
      completionCondition: draft.completionCondition,
      gates: draft.gates ?? [],
      taskTemplates: draft.taskTemplates ?? [],
      meta: draft.meta,
    }),
    commandName: '/myteam_workflow_save',
  })

  const projectRepositories = new Map()
  const projectReposFor = (root) => {
    if (!projectDefinitions.has(root)) projectDefinitions.set(root, createDefinitionStore(root))
    const definitions = projectDefinitions.get(root)
    if (!projectRepositories.has(root)) {
      projectRepositories.set(root, {
        role: runtimeRef.rolesFor(root),
        blueprint: createDefinitionRepository({
          definitions,
          dir: BLUEPRINTS_DIR,
          validate: validateBlueprint,
          hashOf: blueprintHashOf,
          label: 'blueprint',
        }),
        workflow: createDefinitionRepository({
          definitions,
          dir: WORKFLOWS_DIR,
          validate: validateWorkflow,
          hashOf: workflowHashOf,
          label: 'workflow',
        }),
      })
    }
    return projectRepositories.get(root)
  }
  const projectDefinitions = new Map()
  /** @type {any} */
  let runtimeRef = null

  // 项目运行时按**工作区**隔离：事件 / 投影 / 守卫 / project.json / roles 都在 `<root>/.myteam`。
  // 这里只建注册表；具体项目在第一次用到某个根时打开（工具 / 命令 / 面板执行前会 ensure）。
  const rootOfSync = (sessionId) => {
    try {
      const live = typeof sessionId === 'string' ? ctx.sessions?.get?.(sessionId) : null
      if (!live) return null
      const dir = ctx.workingDirectory?.get?.(live)
      return typeof dir === 'string' && dir !== '' ? dir : null
    } catch {
      return null
    }
  }
  const rt = createProjectRuntimes({
    // 宿主守卫的入口在 `tools.guard`，它拿不到我们的 ALS，只能靠会话 id 现查工作区。
    resolveRootSync: rootOfSync,
    onWarn: (warning) => ctx.logger?.('myteam')?.warn?.(warning.message, warning),
  })
  runtimeRef = rt

  // 内置团队（最小可跑队：需求 / 工程师 / 审查者）随包发布，启动时种进全局库。
  // 规则见 app/builtin-seeding.js：缺失才种、内置的才升级、用户的同名定义绝不覆盖。
  const builtin = await readBuiltinDefinitions(dirname(fileURLToPath(import.meta.url)))
  for (const problem of builtin.errors) warn({ code: 'BUILTIN_INVALID', message: `${problem.path}: ${problem.message}` })
  const seeded = await seedBuiltinDefinitions({
    builtin: builtin.value,
    repositories: { role: rt.rolesFor(globalRoot), blueprint: globalBlueprints, workflow: globalWorkflows },
  })
  for (const conflict of seeded.conflicts) {
    warn({ code: 'BUILTIN_CONFLICT', message: `${conflict} already exists and is not built-in; left untouched` })
  }

  // 守卫是全局生效的（C30/D32：人类会话也会过它，靠"不是成员就放行"躲开）
  ctx.effect(() => ctx.tools.guard((execution) => rt.guardFor(execution)), 'myteam/write-guard')

  const sessions = createSessions({
    service: ctx.sessions,
    // 宿主不知道"团队"是什么：那是我们投影里的东西。所以给它一个解析器。
    teamOfSession: (sessionId) => {
      const record = [...rt.projection.entities.values()].find(
        (entity) => entity.kind === 'team' && entity.state === 'ok' && entity.data?.captain?.sessionId === sessionId,
      )
      return record?.data?.id ?? null
    },
  })
  const changeLog = createChangeLog({ service: ctx.workspaceChanges })

const warn = (warning) => ctx.logger?.('myteam')?.warn?.(warning.message ?? String(warning), warning)

  // 记忆库与副作用回执都是**项目级**内容：跟着工作区落在 `<root>/.myteam/{memory,effects}`，
  // 不再用全进程共享的 storageDomain（那样两个工作区的记忆/回执会串）。
  // 细节（按根缓存、懒打开、代理转发）在 `src/adapters/project-stores.js`。
  const stores = createProjectStores({ currentRoot: () => rt.currentRoot, onWarn: warn })

  // 成员的父会话（队长）活着时，成员由 subagent 管理器创建——那才是**可投递**的。
  // 创建是同步发布的，`agent/created` 在 `startActivation` 返回之前就派发，
  // 所以这里先登记 id，等事件到了再注入角色（人设 + 工具面）。
  const pendingMembers = new Map()

  ctx.effect(
    () =>
      ctx.on('agent/created', (payload) => {
        const id = payload?.agent?.id
        if (typeof id !== 'string' || !pendingMembers.has(id)) return
        const role = pendingMembers.get(id)
        pendingMembers.delete(id)
        applyMemberRole({
          agentCtx: payload.agent?.ctx,
          role,
          captainToolNames: CAPTAIN_TOOL_NAMES,
          memberToolNames: MEMBER_TOOL_NAMES,
          onWarn: warn,
        })
      }),
    'myteam/member-role',
  )
  // 成员的作用域要**看不到队长工具**（U-7 的修法）。名字来自单一来源，见 tools.js。
  const memberSetup = createMemberSetup({ captainToolNames: CAPTAIN_TOOL_NAMES, onWarn: warn })
  const agents = createAgents({
    service: ctx.agents,
    // 活 agent 的登记处：`sendMessage` 要一个 `Agent`，拿活的比拿 `{ id }` 更真
    agents: ctx.agents,
    sessions: ctx.sessions,
    // U-14 的落点：宿主的打断入口在 subagents 上，不在 agents 上
    // （同时它是成员的创建者：startActivation 造出来的会话才收得到工单）
    subagents: ctx.subagents,
    cwd: root ?? '',
    // 每个成员 agent 起来时收紧它自己的工具面（仅 `agents.create` 那条退路用得上）
    setup: memberSetup,
    onSpawnStart: (id, role) => pendingMembers.set(id, role),
    onSpawnFail: (id) => pendingMembers.delete(id),
  })

  // `roles` 也要按当前工作区取：team-commands 在 appoint 时会读它。
  // 用代理而不是开机时绑死一个根——调用发生时 ALS 里已经有 root 了。
  const projectRoles = {
    read: (id) => rt.rolesFor(rt.currentRoot)?.read(id) ?? Promise.resolve({ ok: false, error: { code: 'NOT_FOUND', message: `no project roles for ${id}`, retryable: false } }),
    list: () => rt.rolesFor(rt.currentRoot)?.list() ?? Promise.resolve({ ok: true, value: [] }),
  }
  const teams = createTeamCommands({ store: rt.store, roles: projectRoles, ids, clock })
  const tasks = createTaskCommands({ store: rt.store, ids, clock, changeLog })
  const member = createMemberCommands({ store: rt.store, ids, clock })
  const runs = createRunCommands({ store: rt.store, ids, clock })
  const knowledge = createKnowledgeCommands({ store: rt.store, ids, clock })
  // 消息（契约 01 #36）：成员↔成员 / 成员↔队长的点对点一句话，不进命令队列。
  const messages = createMessageCommands({ store: rt.store, ids, clock })
  // 契约 07：把可复用定义变成"这一次具体的队与任务"。定义读的是**当前工作区**的那一份
  // （`runtime.definitionsFor` 按根懒加载），所以这里只传解析入口，不传某个固定的仓库。
  const orchestration = createOrchestrationCommands({
    runtime: rt,
    teams,
    tasks,
    runs,
    ids,
    agents,
    globalBlueprints,
    globalWorkflows,
    // 蓝图 roster 里的角色可能是内置的（只在全局库）——与 myteam_appoint 同一条回退
    globalRoles: () => rt.rolesFor(globalRoot),
  })

  /**
   * 会话当前的 seq。空闲成员的会话会被宿主卸载，第一次读会抛错——先用 `agents.ensureLoaded`
   * 把它加载回来（`resume` 不启动回合），再读一次。**不要**兜底成 0：那会把整段历史当成越界窗口。
   * @param {string} sessionId
   */
  const seqOf = async (sessionId) => {
    try {
      return await sessions.currentSeq({ host: 'dsh', id: sessionId })
    } catch (cause) {
      const loaded = await agents.ensureLoaded({ host: 'dsh', id: sessionId })
      if (!loaded.ok) throw cause
      return await sessions.currentSeq({ host: 'dsh', id: sessionId })
    }
  }

  /**
   * 会话的项目根。**不能**用 `workingDirectory.defaultDirectory`：那是部署级兜底
   * （真机里是 `…\.dsh\profiles\desktop`），不是任何人的工作区。
   * 正确的读法是拿活会话对象问 `get(session)`。
   */
  /**
   * 会话是用哪个 agent preset 启动的。项目级视图只对 MyTeam 预设开放：
   * 不是 MyTeam 的会话不读项目、也不自动初始化（"不给看"）。
   */
  const presetOf = async (sessionId) => {
    try {
      const live = ctx.sessions?.get?.(sessionId)
      if (!live) return null
      // 真机确认：会话头在 `live.header.agentPreset`（值是预设 id，例如 'myteam' / 'standard'）
      return live.header?.agentPreset ?? live.agentPreset ?? live.preset ?? null
    } catch {
      return null
    }
  }

  const rootOf = async (sessionId) => {
    try {
      const live = ctx.sessions?.get?.(sessionId)
      if (!live) return null
      const dir = ctx.workingDirectory?.get?.(live)
      return typeof dir === 'string' && dir !== '' ? dir : null
    } catch {
      return null
    }
  }

  // 会话身份 / 工作区 / 是否自动初始化：**唯一入口**（docs/architecture/10-生命周期.md I1）。
  // presetOf 与 rootOf 只作为它的原料；别的地方不要再各自拼这套判据。
  const sessionLifecycle = createSessionLifecycle({ presetOf, rootOf })

  // 生命周期计数（10-生命周期.md P3）：只计数，不写事件、不影响判定。
  // 排查时第一眼看面板快照里的 lifecycle 就知道"是没进 S0，还是进了 L2 失败"。
  const lifecycleCounts = createLifecycleCounters()
  lifecycleCounts.hit('L0')
  // 初始化时间线（S0 + S1 合成一条）：只记尝试与结果，不写事件
  const initLog = createLifecycleLog({ limit: 20 })

  // S1 兜底的初始化器（10-生命周期.md P2）：与自动初始化共用 bootstrap，
  // 只是"放行条件"换成身份（预设 **或** 已挂载）——执行上下文本身就证明插件在这个会话里。
  // 每个 (会话, 工作区) 只尝试一次，避免每次工具调用都读 project.json。
  const ensureProjectInitializedMounted = createProjectBootstrap({
    presetOf: async (sessionId) => {
      const described = await sessionLifecycle(sessionId, { mounted: true })
      return described.isMyTeam ? 'myteam' : null
    },
    rootOf,
    definitionsFor: (root) => rt.definitionsFor(root),
    openProject,
    defaultZones: DEFAULT_ZONES,
  })
  const ensureProjectOnce = createOnceInitializer({ init: (sessionId) => ensureProjectInitializedMounted(sessionId) })

  // 一次工具 / 命令执行先绑到会话的工作区，之后的 `rt.projection` / `rt.store` / 守卫
  // 都落到 `<root>/.myteam` 那一份；没有工作区的会话保持原样（工具自己会报未初始化）。
  const withSessionProject = async (sessionId, fn, onOpenFailure) => {
    // 一次执行只解析一次身份与根：两处各取一次会出现"两次看到不同结果"的可能（I1）。
    const described = await sessionLifecycle(sessionId, { mounted: true })
    const root = described.root
    if (!root) return fn()
    lifecycleCounts.hit('S1')
    const opened = await rt.ensure(root)
    if (!opened.ok) {
      ctx.logger?.('myteam')?.warn?.(`project ${root} cannot be opened: ${opened.error.message}`)
      // 打开失败**不能**降级成"没有项目"继续跑：那样命令会报 NOT_FOUND、面板会报
      // "no project is active"，两者都把"项目打不开（例如有一条坏事件）"藏起来。
      if (typeof onOpenFailure === 'function') return onOpenFailure(root, opened.error)
      return fn()
    }
    // 打开项目时把记忆库与回执也准备好，工具里就不用再等异步打开
    await stores.prepare(root)
    lifecycleCounts.hit('L1')
    // S1 兜底（10-生命周期.md P2）：S0 的自动初始化可能被错过（真机：会话头 standard、插件却挂载）。
    // 每个 (会话, 工作区) 只尝试一次；已有 project.json 时它只读不写。
    if (described.isMyTeam) {
      try {
        const attempted = await ensureProjectOnce(sessionId, root)
        if (!attempted.skipped && attempted.result?.created === true) lifecycleCounts.hit('L2')
        initLog.record({
          stage: 'S1',
          sessionId,
          root,
          outcome: attempted.skipped ? 'skipped' : attempted.result?.created === true ? 'created' : 'skipped',
          reason: attempted.skipped ? 'ALREADY_TRIED' : (attempted.result?.reason ?? null),
        })
      } catch (cause) {
        ctx.logger?.('myteam')?.warn?.(
          `project init fallback failed for ${root}: ${cause instanceof Error ? cause.message : String(cause)}`,
        )
      }
    }
    return rt.withRoot(root, fn)
  }
  const wrapTool = (tool) => {
    // 宿主调的是 `execute(args, exec)`，不是 `run`。真机踩过：只包 run 等于没包，
    // 工具拿到的是未绑定项目的 store / 空投影，报 PROJECT_NOT_INITIALIZED。
    const wrapped = { ...tool }
    if (typeof tool.execute === 'function') {
      wrapped.execute = (args, exec) =>
        withSessionProject(
          /** @type {any} */ (exec)?.agent?.id ?? null,
          () => tool.execute(args, exec),
          (root, error) => {
            // 三类（数据坏 / 权限 / 磁盘）给人的下一步完全不同，分类在 app 层做（纯函数）
            const failure = classifyOpenFailure(error)
            return {
              ok: false,
              code: failure.code,
              message: `project "${root}" cannot be opened: ${failure.headline}。${failure.next}（${failure.code}: ${failure.message}）`,
            }
          },
        )
    }
    if (typeof tool.run === 'function') {
      wrapped.run = (args, actor, sessionId) =>
        withSessionProject(
          sessionId ?? actor?.session?.id ?? null,
          () => tool.run(args, actor, sessionId),
          (root, error) => {
            // 三类（数据坏 / 权限 / 磁盘）给人的下一步完全不同，分类在 app 层做（纯函数）
            const failure = classifyOpenFailure(error)
            return {
              ok: false,
              code: failure.code,
              message: `project "${root}" cannot be opened: ${failure.headline}。${failure.next}（${failure.code}: ${failure.message}）`,
            }
          },
        )
    }
    return wrapped
  }
  const wrapCommand = (command) => ({
    ...command,
    handler: (invocation) =>
      withSessionProject(
        invocation?.agent?.id ?? invocation?.agentId ?? invocation?.sessionId ?? null,
        () => command.handler(invocation),
        (root, error) => {
          const failure = classifyOpenFailure(error)
          return {
            kind: 'error',
            text: `项目打不开（${root}）：${failure.headline}。${failure.next}（${failure.code}: ${failure.message}）`,
          }
        },
      ),
  })

  // 面板快照的输入装配（定义文件 / 审计 / 项目状态 / 会话列表）住在 app 层，接线层只调一次。
  // 同一个会话连续读到同一份快照时，提醒模型"别读了，去做事"（真机出现过连读十几次）
  const trackPanelRead = createRepeatTracker()
  const panelInputs = createPanelInputs({
    // 面板命令能执行，就说明插件在这条会话里挂着：这是"能不能看面板"最可靠的判据
    // （会话头偶尔与挂载不一致，见 panel-inputs.js 的注释）。
    assumePluginMounted: true,
    lifecycle: sessionLifecycle,
    runtime: rt,
    rootOf,
    presetOf,
    globalRoot,
    globalBlueprints,
    globalWorkflows,
    defaultZones: DEFAULT_ZONES,
    listSessions: () => ctx.sessions?.list?.() ?? [],
  })

  const ensureProjectInitialized = createProjectBootstrap({
    presetOf,
    rootOf,
    definitionsFor: (root) => rt.definitionsFor(root),
    openProject,
    defaultZones: DEFAULT_ZONES,
  })
  // 人类手动初始化的入口：同一个写入路径，但"人明确要求"取代了预设判断（自动初始化仍只看预设）
  const forceInitProject = createProjectBootstrap({
    presetOf: () => 'myteam',
    rootOf,
    definitionsFor: (root) => rt.definitionsFor(root),
    openProject,
    defaultZones: DEFAULT_ZONES,
  })

  // 会话级自动初始化：**只要这个会话是用 MyTeam 模式开的**，就在根 agent 创建时把项目建起来，
  // 不等面板被点开。不是 MyTeam 的会话一个字节都不写（三条边界见 project-bootstrap.js）。
  ctx.effect(
    () =>
      ctx.on('agent/created', (payload) => {
        const agent = payload?.agent
        const id = agent?.id
        if (typeof id !== 'string' || id === '') return
        // 成员是聘任时造出来的（pendingMembers 登记过），只处理根 agent
        if (pendingMembers.has(id)) return
        const depth = agent?.depth ?? agent?.delegationDepth ?? 0
        if (depth !== 0) return
        void (async () => {
          // S0 走唯一入口：只看预设（不带 mounted）——自动初始化不能靠"命令能执行"放行。
          const described = await sessionLifecycle(id)
          if (described.autoInit !== true || !described.root) return
          lifecycleCounts.hit('S0')
          await rt.ensure(described.root)
          const initialized = await ensureProjectInitialized(id)
          initLog.record({
            stage: 'S0',
            sessionId: id,
            root: described.root,
            outcome: initialized?.created === true ? 'created' : 'skipped',
            reason: initialized?.reason ?? null,
          })
        })()
      }),
    'myteam/project-bootstrap',
  )

  for (const tool of createMemberTools({
    runtime: rt,
    member,
    knowledge,
    messages,
    memory: stores.memory,
    ids,
    teams,
    agents,
    rootOf,
    globalRoles: () => rt.rolesFor(globalRoot),
  })) {
    ctx.effect(() => ctx.tools.register(wrapTool(tool)), `myteam/${tool.name}`)
  }
  for (const tool of createCaptainTools({ runtime: rt, teams, tasks, runs, knowledge, messages, seqOf, rootOf, agents, ids, globalRoles: () => rt.rolesFor(globalRoot), memory: stores.memory, effects: stores.effects, orchestration, globalBlueprints, globalWorkflows })) {
    ctx.effect(() => ctx.tools.register(wrapTool(tool)), `myteam/${tool.name}`)
  }

  // 面板的数据入口：客户端拿不到 Service，只能调 `@Remote` 的 commands.execute。
  // 所以面板读数据这件事做成一条会话命令——**同一个操作留给两个调用方**（UI 与将来的工具）。
  ctx.effect(
    () =>
      ctx.commands.register(wrapCommand({
        name: 'myteam_panel',
        description: 'Read one MyTeam panel snapshot as JSON（{"op":"snapshot"}）',
        // 不声明 `input` 的话，`/myteam_panel {...}` 这种"带参数"的写法会被当成
        // **无法解析**（宿主返回 undefined），面板只会看到"没有执行结果"。
        input: { hint: '{"op":"snapshot"}' },
        handler: async (invocation) => {
          // 先重折再出快照：命令是**用户主动刷新**的时刻，值得一次现读
          const refreshed = await rt.refresh()
          if (!refreshed?.ok) {
            return { kind: 'error', text: `折投影失败：${refreshed?.error?.message ?? 'unknown'}` }
          }
          const collected = await panelInputs(invocation)
          const { preset, isMyTeamSession, autoInitProject, sessionId: _sessionId, ...inputs } = collected
          const answered = await handlePanelRequest(rt.projection, invocation.rawInput, {
            now: clock.now(),
            memory: stores.memoryForCurrent(),
            effects: stores.effectsForCurrent(),
            session: { preset, isMyTeam: isMyTeamSession, autoInit: autoInitProject },
            ...inputs,
          })
          // 同一份 stamp 读到第 3 次起，附一句"别读了，去做事"；空项目再附 hints。
          // 模型只会照着看到的字段行动，光靠"它应该自己想到"不管用。
          if (answered?.kind === 'success' && typeof answered.text === 'string') {
            try {
              const snapshot = JSON.parse(answered.text)
              // 生命周期计数随每次读一起回（很小，但排查时第一眼就要看到）
              snapshot.lifecycle = lifecycleCounts.snapshot()
              // S0/S1 的初始化尝试合成一条时间线（进程内、有上限）
              snapshot.initLog = initLog.list()
              // quiet = 界面轮询自己的读：不计重复、不附提示（它每 30 秒一条，不是"有人在读"）
              if (snapshot?.quiet === true) return { ...answered, text: JSON.stringify(snapshot) }
              const count = trackPanelRead(collected.sessionId ?? null, snapshot?.stamp ?? null)
              const note = repeatNote(count)
              if (note) snapshot.repeat = note
              if ((snapshot?.totals?.teams ?? 0) === 0 && !snapshot.hints) {
                snapshot.hints = [
                  '项目里还没有团队。下一步是动作，不是再读快照：',
                  'myteam_create_team {name, goal} 建队，或 myteam_create_team {blueprintId} 按蓝图建队；',
                  '然后 myteam_appoint 聘成员、myteam_task_create 建任务。',
                ]
              }
              // lifecycle 每次都要带回去（即使没有 repeat/hints）
              return { ...answered, text: JSON.stringify(snapshot) }
            } catch {
              // 返回不是 JSON 就原样给出，不因为提示失败改变结果
            }
          }
          return answered
        },
      })),
    'myteam/panel-command',
  )

  // 人类批准计划：`run.started` 的唯一入口。
  // 命令只有 `{ kind: 'user' }` 一种来源（命令记录 log-only，从不进模型面），
  // 所以"人敲的"是结构保证；**不要**把它改成工具，否则模型能批准自己的计划。
  // 解散团队：`team.dissolved` 的**人类**入口（契约 01 #2，C29）。
  // 和批准计划一样是命令不是工具——队长不能解散自己的队。
  const dissolve = createDissolveCommand({ runtime: rt, teams, agents })
  // 迁移检查（提案 M1 的只读一半，docs/contracts/04）：只做 dry-run；改写历史要同时满足
  // 「有注册过的升级步骤」和「先备份」，两件都没有就不动手。
  const migrate = createMigrateCommand({ runtime: rt })
  ctx.effect(
    () =>
      ctx.commands.register(wrapCommand({
        name: 'myteam_migrate',
        description: '检查事件历史的 schemaVersion：只做 dry-run，不改写任何文件',
        input: { hint: '{"dryRun":true}' },
        handler: async (invocation) => migrate(invocation?.rawInput),
      })),
    'myteam/migrate-command',
  )

  // 发布角色到全局库（契约 05）：人类命令，复制文件 + scope=global；不覆盖已有同 id 的不同内容。
  const publishRole = createRolePublishCommand({ runtime: rt, rootOf, globalRootOf: () => globalRoot })
  ctx.effect(
    () =>
      ctx.commands.register(wrapCommand({
        name: 'myteam_role_publish',
        description: '把项目里的角色发布到全局角色库（文件，不产生事件）',
        input: { hint: '{"roleId":"code-front"}' },
        handler: async (invocation) =>
          publishRole(invocation?.rawInput, invocation?.agent?.id ?? invocation?.agentId ?? null),
      })),
    'myteam/role-publish-command',
  )

  // 人类编辑全局角色（契约 05 §五）：走与项目角色同一套 updateRole（保留历史、内容没变不写）。
  const updateGlobalRole = createGlobalRoleUpdateCommand({ runtime: rt, globalRootOf: () => globalRoot })
  ctx.effect(
    () =>
      ctx.commands.register(wrapCommand({
        name: 'myteam_global_role_update',
        description: '人类编辑全局角色：改 profile / capability，自动涨版本并留一条历史',
        input: { hint: '{"roleId":"code-front","summary":"改了什么","patch":{"profile":{"purpose":"新职责"}}}' },
        handler: async (invocation) => updateGlobalRole(invocation?.rawInput),
      })),
    'myteam/global-role-update-command',
  )

  // 全局定义的"复制 / 下架"是文件动作（契约 06 §五-3）：不写事件，只动文件。
  const globalRepositories = { role: rt.rolesFor(globalRoot), blueprint: globalBlueprints, workflow: globalWorkflows }
  const copyGlobalDefinition = createGlobalCopyCommand({
    repositories: { global: globalRepositories, projectFor: projectReposFor },
    rootOf,
  })
  const archiveGlobalDefinition = createGlobalArchiveCommand({ repositories: { global: globalRepositories } })
  // 临时子代理（subagent 工具）没有成员记录，只能按"当前加载的会话"读；只读。
  const readAgentLog = createAgentLogCommand({
    sessionsGet: (id) => {
      try {
        return ctx.sessions?.get?.(id) ?? null
      } catch {
        return null
      }
    },
    ensureLoaded: (id) => agents.ensureLoaded({ host: 'dsh', id }),
  })
  ctx.effect(
    () =>
      ctx.commands.register(wrapCommand({
        name: 'myteam_agent_log',
        description: '读一个已加载子代理会话的最近事件（只读；用于临时子代理）',
        input: { hint: '{"sessionId":"session-2-xxxx","limit":40}' },
        handler: async (invocation) => readAgentLog(invocation?.rawInput),
      })),
    'myteam/agent-log',
  )

  const readMemberLog = createMemberLogCommand({
    runtime: rt,
    ensureLoaded: (id) => agents.ensureLoaded({ host: 'dsh', id }),
    sessionsGet: (id) => {
      try {
        return ctx.sessions?.get?.(id) ?? null
      } catch {
        return null
      }
    },
  })

  // 成员（子代理）会话记录：只读，给面板看"它到底说了什么"。
  ctx.effect(
    () =>
      ctx.commands.register(wrapCommand({
        name: 'myteam_member_log',
        description: '读本项目某个成员（子代理）会话的最近事件，只读',
        input: { hint: '{"sessionId":"session-2-xxxx","limit":40}' },
        handler: async (invocation) => readMemberLog(invocation?.rawInput),
      })),
    'myteam/member-log',
  )

  // 复制 / 下架：只动文件，不写事件。
  ctx.effect(
    () =>
      ctx.commands.register(wrapCommand({
        name: 'myteam_global_copy',
        description: '把全局定义复制到项目（或复制成 user 版），不产生事件',
        input: { hint: '{"kind":"blueprint","id":"settlement-trio","to":"project"}' },
        handler: async (invocation) =>
          copyGlobalDefinition(invocation?.rawInput, invocation?.agent?.id ?? invocation?.agentId ?? null),
      })),
    'myteam/global-copy-command',
  )
  ctx.effect(
    () =>
      ctx.commands.register(wrapCommand({
        name: 'myteam_global_archive',
        description: '下架一个全局定义：只从目录消失，被引用处仍能按 id 读到',
        input: { hint: '{"kind":"workflow","id":"old-flow"}' },
        handler: async (invocation) => archiveGlobalDefinition(invocation?.rawInput),
      })),
    'myteam/global-archive-command',
  )

  // 人类建 / 改全局蓝图与工作流（契约 06 §六-2）：没变不写、变了涨版本留历史。
  ctx.effect(
    () =>
      ctx.commands.register(wrapCommand({
        name: 'myteam_blueprint_save',
        description: '人类建 / 改全局蓝图（队形 + 挂的工作流 + 默认值），没变不写、变了涨版本',
        input: { hint: '{"id":"settlement-trio","summary":"初版","draft":{"name":"…","purpose":"…","roster":[{"roleId":"code-front","count":2}]}}' },
        handler: async (invocation) => saveBlueprint(invocation?.rawInput),
      })),
    'myteam/blueprint-save-command',
  )
  ctx.effect(
    () =>
      ctx.commands.register(wrapCommand({
        name: 'myteam_workflow_save',
        description: '人类建 / 改全局工作流（目标 + 门禁链 + TaskTemplate），没变不写、变了涨版本',
        input: { hint: '{"id":"settlement-review","summary":"初版","draft":{"name":"…","goal":"…","completionCondition":"…","gates":["command"],"taskTemplates":[…]}}' },
        handler: async (invocation) => saveWorkflow(invocation?.rawInput),
      })),
    'myteam/workflow-save-command',
  )

  // 项目设置：人类改 project.json 的入口（提案 C，docs/contracts/03）。
  // 不写事件——定义落文件（D18）；这条命令只做校验 + 原子写 + zones.revision + 1。
  const updateProject = createProjectUpdateCommand({ runtime: rt, rootOf, definitionsFor: (root) => rt.definitionsFor(root) })
  ctx.effect(
    () =>
      ctx.commands.register(wrapCommand({
        name: 'myteam_project_update',
        description: '人类改项目设置：name / 增加或删除 zone（原子写 project.json）',
        input: { hint: '{"addZones":[{"zone":"smoke","globs":["smoke/**"]}]}' },
        handler: async (invocation) =>
          updateProject(invocation?.rawInput, invocation?.agent?.id ?? invocation?.agentId ?? null),
      })),
    'myteam/project-update-command',
  )


  ctx.effect(
    () =>
      ctx.commands.register(wrapCommand({
        name: 'myteam_dissolve',
        description: '人类解散团队：把 active 的 Team 置为 dissolved（终态）。有未结束 attempt 会拒，有在册成员要 force:true',
        input: { hint: '{"teamId":"team-1-xxxx","reason":"交付完成","force":false}' },
        handler: async (invocation) => dissolve(invocation?.rawInput),
      })),
    'myteam/dissolve-command',
  )

  const runStart = createRunStartCommand({ runtime: rt, runs })
  ctx.effect(
    () =>
      ctx.commands.register(wrapCommand({
        name: 'myteam_run_start',
        description: '人类批准计划：把 planned 的 Run 置为 running（run.started）',
        input: { hint: '{"runId":"run-1-xxxx"}' },
        handler: async (invocation) => runStart(invocation?.rawInput),
      })),
    'myteam/run-start-command',
  )

  const runClose = createRunCloseCommand({ runtime: rt, runs })
  ctx.effect(
    () =>
      ctx.commands.register(wrapCommand({
        name: 'myteam_run_close',
        description: '人类收口一条 Run：任务全 done 时把 running 置为 completed（run.completed）',
        input: { hint: '{"runId":"run-1-xxxx"}' },
        handler: async (invocation) => runClose(invocation?.rawInput),
      })),
    'myteam/run-close-command',
  )

  const runCancel = createRunCancelCommand({ runtime: rt, runs })
  ctx.effect(
    () =>
      ctx.commands.register(wrapCommand({
        name: 'myteam_run_cancel',
        description: '人类终止一条 Run：planned/running → cancelled（run.cancelled；原因空则记为"人类在面板上终止"）',
        input: { hint: '{"runId":"run-1-xxxx","reason":"原因"}' },
        handler: async (invocation) => runCancel(invocation?.rawInput),
      })),
    'myteam/run-cancel-command',
  )

  const projectInit = createProjectInitCommand({ rootOf, init: forceInitProject })
  ctx.effect(
    () =>
      ctx.commands.register(wrapCommand({
        name: 'myteam_project_init',
        description: '人类手动初始化当前项目（写 <root>/.myteam/project.json；已有就不覆盖）',
        input: { hint: '{}（可省略）' },
        handler: async (invocation) => {
          const sessionId = invocation?.agent?.id ?? invocation?.agentId ?? invocation?.sessionId ?? null
          return projectInit(sessionId, invocation?.rawInput)
        },
      })),
    'myteam/project-init-command',
  )

  const memberStop = createMemberStopCommand({ runtime: rt, agents })
  ctx.effect(
    () =>
      ctx.commands.register(wrapCommand({
        name: 'myteam_member_stop',
        description: '人类叫停一个成员的当前回合（不写业务事件；任务仍 running，收口要 revoke 或裁决）',
        input: { hint: '{"memberId":"member-1-xxxx"}' },
        handler: async (invocation) => memberStop(invocation?.rawInput),
      })),
    'myteam/member-stop-command',
  )

  // 域要跟着纤维一起关掉：宿主的域是单开的，不关会让下次启动只能只读（D4）
  ctx.effect(() => () => rt.dispose(), 'myteam/event-domain')

  void config
}

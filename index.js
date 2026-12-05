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

import { DEFAULT_ZONES, openProject } from './src/domain/project.js'
import { BLUEPRINTS_DIR, WORKFLOWS_DIR } from './src/kernel/paths.js'
import { readBuiltinDefinitions } from './src/adapters/builtin-definitions.js'
import { seedBuiltinDefinitions } from './src/app/builtin-seeding.js'
import { createProjectBootstrap } from './src/app/project-bootstrap.js'

export const name = 'myteam'

// 这五个服务在批 7 的探针里都实测存在（`hasTools/hasSessions/hasAgents/hasWorkspaceChanges/hasWorkingDirectory`）。
// 声明了它们，插件就会等它们全部就绪——**这是刻意的**：少一个，工具就会静默地少一半能力。
export const inject = ['storageDomain', 'tools', 'commands', 'workingDirectory', 'sessions', 'agents', 'subagents', 'workspaceChanges']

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
    { createRuntime },
    { createMemberCommands },
    { createCaptainTools, createMemberTools },
    { createTaskCommands },
    { createTeamCommands },
    { createRunCommands },
    { createKnowledgeCommands },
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
    { openMemoryStore },
    { openEffectReceipts },
  ] = await Promise.all([
    import('./src/adapters/runtime.js'),
    import('./src/app/member-commands.js'),
    import('./src/app/tools.js'),
    import('./src/app/task-commands.js'),
    import('./src/app/team-commands.js'),
    import('./src/app/run-commands.js'),
    import('./src/app/knowledge-commands.js'),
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
    import('./src/adapters/memory-store.js'),
    import('./src/adapters/effect-receipts.js'),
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

  const runtime = await createRuntime({
    storageDomain: ctx.storageDomain,
    root,
    // 宿主没有验证过的统一 logger，所以是可选调用；可见性靠返回值，不靠日志
    onWarn: (warning) => ctx.logger?.('myteam')?.warn?.(warning.message, warning),
  })

  if (runtime.ok) runtimeRef = runtime.value
  if (!runtime.ok) {
    // 打开失败（比如另一个实例已占着这个域）→ 什么都不注册。
    // 空投影上的守卫会放行一切，装着比不装更容易让人误以为"有人在看"。
    ctx.logger?.('myteam')?.warn?.(`myteam is not enforcing anything: ${runtime.error.message}`)
    void config
    return
  }

  const rt = runtime.value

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
  ctx.effect(() => ctx.tools.guard(rt.guard), 'myteam/write-guard')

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

  // 两个非事件存储域（Q6/Q7 定了表结构）：记忆与回执。
  // 现在只**打开**——真机验证宿主接受这两个 spec；写入口等对应的工具接进来。
  const memoryStore = await openMemoryStore(ctx.storageDomain)
  if (!memoryStore.ok) warn({ code: memoryStore.error.code, message: memoryStore.error.message })
  const effectReceipts = await openEffectReceipts(ctx.storageDomain)
  if (!effectReceipts.ok) warn({ code: effectReceipts.error.code, message: effectReceipts.error.message })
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

  const teams = createTeamCommands({ store: rt.store, roles: rt.roles, ids, clock })
  const tasks = createTaskCommands({ store: rt.store, ids, clock, changeLog })
  const member = createMemberCommands({ store: rt.store, ids, clock })
  const runs = createRunCommands({ store: rt.store, ids, clock })
  const knowledge = createKnowledgeCommands({ store: rt.store, ids, clock })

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

  const ensureProjectInitialized = createProjectBootstrap({
    presetOf,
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
        void ensureProjectInitialized(id)
      }),
    'myteam/project-bootstrap',
  )

  for (const tool of createMemberTools({
    runtime: rt,
    member,
    knowledge,
    memory: memoryStore.ok ? memoryStore.value : null,
    ids,
    teams,
    agents,
    rootOf,
    globalRoles: () => rt.rolesFor(globalRoot),
  })) {
    ctx.effect(() => ctx.tools.register(tool), `myteam/${tool.name}`)
  }
  for (const tool of createCaptainTools({ runtime: rt, teams, tasks, runs, knowledge, seqOf, rootOf, agents, ids, globalRoles: () => rt.rolesFor(globalRoot), memory: memoryStore.ok ? memoryStore.value : null, effects: effectReceipts.ok ? effectReceipts.value : null })) {
    ctx.effect(() => ctx.tools.register(tool), `myteam/${tool.name}`)
  }

  // 面板的数据入口：客户端拿不到 Service，只能调 `@Remote` 的 commands.execute。
  // 所以面板读数据这件事做成一条会话命令——**同一个操作留给两个调用方**（UI 与将来的工具）。
  ctx.effect(
    () =>
      ctx.commands.register({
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
          // 卡片要显示职责 / 工具 / Skill，这些在**角色定义文件**里（D18），投影里没有。
          // 读不到就传 `null`：面板照实写"定义未读到"，不拿示例内容填空。
          const roles = new Map()
          try {
            const sessionId = invocation?.agent?.id ?? invocation?.agentId ?? null
            const root = typeof sessionId === 'string' ? await rootOf(sessionId) : null
            const repository = root ? rt.rolesFor(root) : null
            if (repository) {
              const ids = await repository.list()
              if (ids?.ok) {
                for (const id of ids.value) {
                  const one = await repository.read(id)
                  // 项目定义页**不**过滤归档角色：成员卡要靠它显示人设，藏起来只会多出一堆"未读到"
                  if (one?.ok) roles.set(id, one.value)
                }
              }
            }
          } catch {
            /* 定义读不到不是面板的失败：卡片会写"定义未读到" */
          }
          // 全局角色库（契约 05）：文件在 `<DSH_HOME>/myteam/global/roles`，读不到就是空库，不是错误。
          const globalRoles = new Map()
          let globalError = null
          try {
            const repository = rt.rolesFor(globalRoot)
            if (repository) {
              const ids = await repository.list()
              if (ids?.ok) {
                for (const id of ids.value) {
                  const one = await repository.read(id)
                  // 下架的（meta.archivedAt）只从目录消失；按 id 仍读得到
                  if (one?.ok && !one.value?.meta?.archivedAt) globalRoles.set(id, one.value)
                }
              } else {
                globalError = ids?.error?.message ?? '全局角色列表读取失败'
              }
            } else {
              globalError = `全局库没有可读的定义存储：${globalRoot}`
            }
          } catch (cause) {
            globalError = cause instanceof Error ? cause.message : String(cause)
          }
          // 全局蓝图 / 工作流（契约 06）：文件在 `<globalRoot>/{blueprints,workflows}`，
          // 读不到（包括文件坏了）就记 error，列表照实留空——不拿示例内容填空。
          const globalBlueprintMap = new Map()
          let globalBlueprintError = null
          try {
            const ids = await globalBlueprints.list()
            if (ids.ok) {
              for (const id of ids.value) {
                const one = await globalBlueprints.read(id)
                if (one.ok) {
                  if (!one.value?.meta?.archivedAt) globalBlueprintMap.set(id, one.value)
                } else {
                  globalBlueprintError = one.error?.message ?? 'blueprint read failed'
                }
              }
            } else {
              globalBlueprintError = ids.error?.message ?? 'blueprint list failed'
            }
          } catch (cause) {
            globalBlueprintError = cause instanceof Error ? cause.message : String(cause)
          }
          const globalWorkflowMap = new Map()
          let globalWorkflowError = null
          try {
            const ids = await globalWorkflows.list()
            if (ids.ok) {
              for (const id of ids.value) {
                const one = await globalWorkflows.read(id)
                if (one.ok) {
                  if (!one.value?.meta?.archivedAt) globalWorkflowMap.set(id, one.value)
                } else {
                  globalWorkflowError = one.error?.message ?? 'workflow read failed'
                }
              }
            } else {
              globalWorkflowError = ids.error?.message ?? 'workflow list failed'
            }
          } catch (cause) {
            globalWorkflowError = cause instanceof Error ? cause.message : String(cause)
          }
          // 审计页要的是**事件尾巴**：显式读一次，读失败照实写 error（不显示成空表）。
          let audit = null
          let auditError = null
          try {
            const recent = await rt.recentEvents(100)
            if (recent?.ok) audit = recent.value
            else auditError = recent?.error?.message ?? '审计读取失败'
          } catch (cause) {
            auditError = cause instanceof Error ? cause.message : String(cause)
          }
          // 项目是否已初始化：只读一次 project.json，读不到就是"还没有"——不是错误，
          // 面板要的是能照着做的指引，而不是一堆看起来正常的 0。
          let project = null
          let preset = null
          let isMyTeamSession = false
          let sessionId = null
          try {
            sessionId = invocation?.agent?.id ?? invocation?.agentId ?? null
            preset = typeof sessionId === 'string' ? await presetOf(sessionId) : null
            isMyTeamSession = preset === 'myteam'
            const root = typeof sessionId === 'string' ? await rootOf(sessionId) : null
            if (!root) {
              project = { initialized: false, reason: '这个会话没有工作目录，project.json 没有落点' }
            } else {
              const definitions = rt.definitionsFor(root)
              const raw = definitions ? await definitions.read('project.json') : null
              if (!raw && isMyTeamSession) {
                // "只有用 MyTeam 启动的会话才自动初始化项目"：别人的会话一个字节都不写
                const fallbackId = String(root).split(/[\\/]/).filter(Boolean).pop()
                const projectId = String(fallbackId ?? 'myteam').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '')
                const opened = await openProject(definitions, { projectId, name: projectId, zones: DEFAULT_ZONES })
                if (opened.ok) {
                  const reread = await definitions.read('project.json')
                  project = {
                    initialized: true,
                    root,
                    projectId: reread?.projectId ?? projectId,
                    name: reread?.name ?? projectId,
                    zones: reread?.zones ?? null,
                    schemaVersion: reread?.schemaVersion ?? null,
                    autoInitialized: opened.value.created,
                  }
                } else {
                  project = { initialized: false, root, reason: `自动初始化失败：${opened.error?.message ?? 'unknown error'}` }
                }
              } else {
                project = raw
                ? {
                    initialized: true,
                    root,
                    projectId: raw.projectId ?? null,
                    name: raw.name ?? null,
                    zones: raw.zones ?? null,
                    schemaVersion: raw.schemaVersion ?? null,
                  }
                : { initialized: false, root, reason: '工作区里还没有 project.json' }
              }
            }
          } catch (cause) {
            const message = cause instanceof Error ? cause.message : String(cause)
            project = {
              initialized: false,
              reason: /ENOENT|no such file/i.test(message) ? '工作区里还没有 project.json' : message,
            }
          }

          // 成员卡的人设来源：项目优先，全局兜底（内置三人群只种在全局库；聘任也这么解析，契约 02/04 TM1）。
          // 注意不要写进上面的 roles —— 那是项目定义页的列表，混进全局角色会让"项目里有什么"说谎。
          // 面板的"子代理"区要看到临时子代理：宿主只给当前加载的会话，这里原样交出去，
          // 由快照过滤掉成员与队长（不编父子关系）。
          let liveSessions = []
          try {
            liveSessions = (ctx.sessions?.list?.() ?? []).map((live) => ({
              id: live?.header?.id ?? live?.id ?? null,
              cwd: live?.header?.cwd ?? null,
              preset: live?.header?.agentPreset ?? null,
            })).filter((item) => typeof item.id === 'string')
          } catch {
            /* 列不出来就是空，面板显示"没有正在运行的子代理" */
          }

          const memberRoles = new Map(globalRoles)
          for (const [id, role] of roles) memberRoles.set(id, role)

          return handlePanelRequest(rt.projection, invocation.rawInput, {
            now: clock.now(),
            roles,
            memberRoles,
            liveSessions,
            memory: memoryStore.ok ? memoryStore.value : null,
            effects: effectReceipts.ok ? effectReceipts.value : null,
            session: { preset, isMyTeam: isMyTeamSession },
            globalRoles,
            globalRoot,
            globalError,
            globalBlueprints: globalBlueprintMap,
            globalBlueprintError,
            globalWorkflows: globalWorkflowMap,
            globalWorkflowError,
            audit,
            auditError,
            project,
          })
        },
      }),
    'myteam/panel-command',
  )

  // 人类批准计划：`run.started` 的唯一入口。
  // 命令只有 `{ kind: 'user' }` 一种来源（命令记录 log-only，从不进模型面），
  // 所以"人敲的"是结构保证；**不要**把它改成工具，否则模型能批准自己的计划。
  // 解散团队：`team.dissolved` 的**人类**入口（契约 01 #2，C29）。
  // 和批准计划一样是命令不是工具——队长不能解散自己的队。
  const dissolve = createDissolveCommand({ runtime: rt, teams })
  // 迁移检查（提案 M1 的只读一半，docs/contracts/04）：只做 dry-run；改写历史要同时满足
  // 「有注册过的升级步骤」和「先备份」，两件都没有就不动手。
  const migrate = createMigrateCommand({ runtime: rt })
  ctx.effect(
    () =>
      ctx.commands.register({
        name: 'myteam_migrate',
        description: '检查事件历史的 schemaVersion：只做 dry-run，不改写任何文件',
        input: { hint: '{"dryRun":true}' },
        handler: async (invocation) => migrate(invocation?.rawInput),
      }),
    'myteam/migrate-command',
  )

  // 发布角色到全局库（契约 05）：人类命令，复制文件 + scope=global；不覆盖已有同 id 的不同内容。
  const publishRole = createRolePublishCommand({ runtime: rt, rootOf, globalRootOf: () => globalRoot })
  ctx.effect(
    () =>
      ctx.commands.register({
        name: 'myteam_role_publish',
        description: '把项目里的角色发布到全局角色库（文件，不产生事件）',
        input: { hint: '{"roleId":"code-front"}' },
        handler: async (invocation) =>
          publishRole(invocation?.rawInput, invocation?.agent?.id ?? invocation?.agentId ?? null),
      }),
    'myteam/role-publish-command',
  )

  // 人类编辑全局角色（契约 05 §五）：走与项目角色同一套 updateRole（保留历史、内容没变不写）。
  const updateGlobalRole = createGlobalRoleUpdateCommand({ runtime: rt, globalRootOf: () => globalRoot })
  ctx.effect(
    () =>
      ctx.commands.register({
        name: 'myteam_global_role_update',
        description: '人类编辑全局角色：改 profile / capability，自动涨版本并留一条历史',
        input: { hint: '{"roleId":"code-front","summary":"改了什么","patch":{"profile":{"purpose":"新职责"}}}' },
        handler: async (invocation) => updateGlobalRole(invocation?.rawInput),
      }),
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
      ctx.commands.register({
        name: 'myteam_agent_log',
        description: '读一个已加载子代理会话的最近事件（只读；用于临时子代理）',
        input: { hint: '{"sessionId":"session-2-xxxx","limit":40}' },
        handler: async (invocation) => readAgentLog(invocation?.rawInput),
      }),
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
      ctx.commands.register({
        name: 'myteam_member_log',
        description: '读本项目某个成员（子代理）会话的最近事件，只读',
        input: { hint: '{"sessionId":"session-2-xxxx","limit":40}' },
        handler: async (invocation) => readMemberLog(invocation?.rawInput),
      }),
    'myteam/member-log',
  )

  // 复制 / 下架：只动文件，不写事件。
  ctx.effect(
    () =>
      ctx.commands.register({
        name: 'myteam_global_copy',
        description: '把全局定义复制到项目（或复制成 user 版），不产生事件',
        input: { hint: '{"kind":"blueprint","id":"settlement-trio","to":"project"}' },
        handler: async (invocation) =>
          copyGlobalDefinition(invocation?.rawInput, invocation?.agent?.id ?? invocation?.agentId ?? null),
      }),
    'myteam/global-copy-command',
  )
  ctx.effect(
    () =>
      ctx.commands.register({
        name: 'myteam_global_archive',
        description: '下架一个全局定义：只从目录消失，被引用处仍能按 id 读到',
        input: { hint: '{"kind":"workflow","id":"old-flow"}' },
        handler: async (invocation) => archiveGlobalDefinition(invocation?.rawInput),
      }),
    'myteam/global-archive-command',
  )

  // 人类建 / 改全局蓝图与工作流（契约 06 §六-2）：没变不写、变了涨版本留历史。
  ctx.effect(
    () =>
      ctx.commands.register({
        name: 'myteam_blueprint_save',
        description: '人类建 / 改全局蓝图（队形 + 挂的工作流 + 默认值），没变不写、变了涨版本',
        input: { hint: '{"id":"settlement-trio","summary":"初版","draft":{"name":"…","purpose":"…","roster":[{"roleId":"code-front","count":2}]}}' },
        handler: async (invocation) => saveBlueprint(invocation?.rawInput),
      }),
    'myteam/blueprint-save-command',
  )
  ctx.effect(
    () =>
      ctx.commands.register({
        name: 'myteam_workflow_save',
        description: '人类建 / 改全局工作流（目标 + 门禁链 + TaskTemplate），没变不写、变了涨版本',
        input: { hint: '{"id":"settlement-review","summary":"初版","draft":{"name":"…","goal":"…","completionCondition":"…","gates":["command"],"taskTemplates":[…]}}' },
        handler: async (invocation) => saveWorkflow(invocation?.rawInput),
      }),
    'myteam/workflow-save-command',
  )

  // 项目设置：人类改 project.json 的入口（提案 C，docs/contracts/03）。
  // 不写事件——定义落文件（D18）；这条命令只做校验 + 原子写 + zones.revision + 1。
  const updateProject = createProjectUpdateCommand({ runtime: rt, rootOf, definitionsFor: (root) => rt.definitionsFor(root) })
  ctx.effect(
    () =>
      ctx.commands.register({
        name: 'myteam_project_update',
        description: '人类改项目设置：name / 增加或删除 zone（原子写 project.json）',
        input: { hint: '{"addZones":[{"zone":"smoke","globs":["smoke/**"]}]}' },
        handler: async (invocation) =>
          updateProject(invocation?.rawInput, invocation?.agent?.id ?? invocation?.agentId ?? null),
      }),
    'myteam/project-update-command',
  )


  ctx.effect(
    () =>
      ctx.commands.register({
        name: 'myteam_dissolve',
        description: '人类解散团队：把 active 的 Team 置为 dissolved（终态）',
        input: { hint: '{"teamId":"team-1-xxxx","reason":"交付完成"}' },
        handler: async (invocation) => dissolve(invocation?.rawInput),
      }),
    'myteam/dissolve-command',
  )

  const runStart = createRunStartCommand({ runtime: rt, runs })
  ctx.effect(
    () =>
      ctx.commands.register({
        name: 'myteam_run_start',
        description: '人类批准计划：把 planned 的 Run 置为 running（run.started）',
        input: { hint: '{"runId":"run-1-xxxx"}' },
        handler: async (invocation) => runStart(invocation?.rawInput),
      }),
    'myteam/run-start-command',
  )

  // 域要跟着纤维一起关掉：宿主的域是单开的，不关会让下次启动只能只读（D4）
  ctx.effect(() => () => rt.dispose(), 'myteam/event-domain')

  void config
}
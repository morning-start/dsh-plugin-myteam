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

export const name = 'myteam'

// 这五个服务在批 7 的探针里都实测存在（`hasTools/hasSessions/hasAgents/hasWorkspaceChanges/hasWorkingDirectory`）。
// 声明了它们，插件就会等它们全部就绪——**这是刻意的**：少一个，工具就会静默地少一半能力。
export const inject = ['storageDomain', 'tools', 'workingDirectory', 'sessions', 'agents', 'subagents', 'workspaceChanges']

/**
 * `ctx` 用 `any` 而不是宿主自己的 Context 类型：本包不依赖类型包，
 * 而 `depends:bare-name` 会（正确地）把那条 JSDoc 注解当成一个解析不了的裸依赖。
 *
 * @param {any} ctx
 * @param {unknown} config
 */
export async function apply(ctx, config) {
  const [
    { createRuntime },
    { createMemberCommands },
    { createCaptainTools, createMemberTools },
    { createTaskCommands },
    { createTeamCommands },
    { createAgents },
    { createChangeLog },
    { createSessions },
    { createClock, createIds },
  ] = await Promise.all([
    import('./src/adapters/runtime.js'),
    import('./src/app/member-commands.js'),
    import('./src/app/tools.js'),
    import('./src/app/task-commands.js'),
    import('./src/app/team-commands.js'),
    import('./src/adapters/agents.js'),
    import('./src/adapters/change-log.js'),
    import('./src/adapters/sessions.js'),
    import('./src/kernel/ids.js'),
  ])

  const ids = createIds()
  const clock = createClock()
  // 项目根：部署级兜底目录。成员的会话 cwd 可能不同，但那属于批 9 的细化。
  const root = typeof ctx.workingDirectory?.defaultDirectory === 'string' ? ctx.workingDirectory.defaultDirectory : undefined

  const runtime = await createRuntime({
    storageDomain: ctx.storageDomain,
    root,
    // 宿主没有验证过的统一 logger，所以是可选调用；可见性靠返回值，不靠日志
    onWarn: (warning) => ctx.logger?.('myteam')?.warn?.(warning.message, warning),
  })

  if (!runtime.ok) {
    // 打开失败（比如另一个实例已占着这个域）→ 什么都不注册。
    // 空投影上的守卫会放行一切，装着比不装更容易让人误以为"有人在看"。
    ctx.logger?.('myteam')?.warn?.(`myteam is not enforcing anything: ${runtime.error.message}`)
    void config
    return
  }

  const rt = runtime.value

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
  const agents = createAgents({
    service: ctx.agents,
    sessions: ctx.sessions,
    // U-14 的落点：宿主的打断入口在 subagents 上，不在 agents 上
    subagents: ctx.subagents,
    cwd: root ?? '',
  })

  const teams = createTeamCommands({ store: rt.store, roles: rt.roles, ids, clock })
  const tasks = createTaskCommands({ store: rt.store, ids, clock, changeLog })
  const member = createMemberCommands({ store: rt.store, ids, clock })

  const seqOf = async (sessionId) => sessions.currentSeq({ host: 'dsh', id: sessionId })

  for (const tool of createMemberTools({ runtime: rt, member })) {
    ctx.effect(() => ctx.tools.register(tool), `myteam/${tool.name}`)
  }
  for (const tool of createCaptainTools({ runtime: rt, teams, tasks, seqOf, agents, ids })) {
    ctx.effect(() => ctx.tools.register(tool), `myteam/${tool.name}`)
  }

  // 域要跟着纤维一起关掉：宿主的域是单开的，不关会让下次启动只能只读（D4）
  ctx.effect(() => () => rt.dispose(), 'myteam/event-domain')

  void config
}
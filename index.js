/**
 * MyTeam —— 多智能体团队插件（队长派活、成员执行、每一步留痕）。
 *
 * 这一层只做**接线**：拿宿主服务、调 `createRuntime`、把守卫挂上去。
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

export const inject = ['storageDomain', 'tools']

/**
 * `ctx` 用 `any` 而不是宿主自己的 Context 类型：本包不依赖类型包，
 * 而 `depends:bare-name` 会（正确地）把那条 JSDoc 注解当成一个解析不了的裸依赖。
 *
 * @param {any} ctx
 * @param {unknown} config
 */
export async function apply(ctx, config) {
  const [{ createRuntime }, { createMemberCommands }, { createMemberTools }, { createClock, createIds }] =
    await Promise.all([
      import('./src/adapters/runtime.js'),
      import('./src/app/member-commands.js'),
      import('./src/app/tools.js'),
      import('./src/kernel/ids.js'),
    ])

  const runtime = await createRuntime({
    storageDomain: ctx.storageDomain,
    // 宿主没有统一的 logger 服务（`ctx.logger` 未经验证），所以用一个可选调用：
    // 拿不到就静默。**警告不该成为唯一的可见性**，所以真正的诊断走返回值。
    onWarn: (warning) => ctx.logger?.('myteam')?.warn?.(warning.message, warning),
  })

  if (!runtime.ok) {
    // 打开失败（比如另一个实例已占着这个域）→ 不注册守卫。
    // 空投影上的守卫会放行一切，那比不装更容易让人误以为"有人在看"。
    ctx.logger?.('myteam')?.warn?.(`myteam is not enforcing anything: ${runtime.error.message}`)
    void config
    return
  }

  const guard = runtime.value.guard

  // 守卫是全局生效的（C30/D32：人类会话也会过它，靠"不是成员就放行"躲开）
  ctx.effect(() => ctx.tools.guard(guard), 'myteam/write-guard')

  // 成员工具：是谁在调由会话决定（`exec.agent.id`），不信任参数里的 id
  const memberCommands = createMemberCommands({
    store: runtime.value.store,
    ids: createIds(),
    clock: createClock(),
  })
  const memberTools = createMemberTools({ runtime: runtime.value, member: memberCommands })
  for (const tool of memberTools) {
    ctx.effect(() => ctx.tools.register(tool), `myteam/${tool.name}`)
  }

  // 域要跟着纤维一起关掉：宿主的域是单开的，不关会让下次启动只能只读（D4）
  ctx.effect(() => () => runtime.value.dispose(), 'myteam/event-domain')

  void config
}
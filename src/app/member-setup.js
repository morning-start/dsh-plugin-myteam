/**
 * 成员 agent 的 `setup`（U-7 的修法）。
 *
 * ## 问题是什么
 *
 * 工具是**全局注册**的，所以任何会话都能看到全部九个（实测：子会话确实看到了九个，
 * 包括 `myteam_create_team` 这种队长工具）。授权没错——子会话不是队长，调了会被拒——
 * 但**工具面错了**：模型被告知它做得到，于是会去试、失败，然后把失败当成能力缺陷。
 * 这比"没权限"更糟：它误导计划。
 *
 * ## 为什么用 `deny` 而不是 `allow`
 *
 * `tools.restrict({ allow })` 是"只留这些"。要让它可用，就得**枚举宿主全部基础工具**
 * （读、写、grep、bash…）——那份清单是宿主的、会随版本变，漏一个成员就少一样能力，
 * 而且不报错。`deny` 只说"不要这七个"，其余保住：**默认宽在已知安全的那一侧**。
 *
 * ## 为什么拒绝清单从队长工具推出来
 *
 * 两份手写清单必然漂移：有人加了第八个队长工具，忘了加进这里，而那种洞不会报错——
 * 成员的子会话就又能"看见"建队。
 * 所以这里收的是一份**名字数组**，由调用方从 `createCaptainTools(...)` 的输出里取；
 * 测试会钉住这个等价关系。
 */

/**
 * @param {{ captainToolNames: readonly string[], onWarn?: (warning: { code: string, message: string }) => void }} deps
 * @returns {(agentCtx: any, agent?: any) => void}
 */
export function createMemberSetup(deps) {
  const deny = [...deps.captainToolNames]

  /** @param {any} agentCtx */
  return function memberSetup(agentCtx) {
    const tools = agentCtx?.tools
    if (!tools || typeof tools.restrict !== 'function') {
      // 没有 tools 服务：这一支不该发生（它在 inject 里），但不该因此炸掉整个 spawn
      deps.onWarn?.({
        code: 'MEMBER_SETUP_NO_TOOLS',
        message: 'the agent context has no tools service, so the captain tools were not removed from this member',
      })
      return
    }

    try {
      tools.restrict({ deny })
    } catch (cause) {
      // **不吞**：把原因交出去。restrict 会在"未知名字"时报错——那说明清单与注册漂移了，
      // 而"成员看得到队长工具"这件事必须被看见，不能因为一次 throw 就回到旧行为且没人知道。
      deps.onWarn?.({
        code: 'MEMBER_SETUP_RESTRICT_FAILED',
        message: `could not remove the captain tools from this member: ${cause instanceof Error ? cause.message : String(cause)}`,
      })
    }
  }
}
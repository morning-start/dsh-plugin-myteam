/**
 * 成员角色注入（一个团队预设 + 按角色注入，而不是每角色一个预设）。
 *
 * 两件事：
 *
 * 1. **人设** —— 角色的 `profile`（name / purpose / instructions）拼成一段上下文，
 *    用 `systemPrompt.context` 注进**这个 agent 的**运行时上下文（不是 system message）。
 * 2. **工具面** —— `toolPolicy.allow` 非空就只留 allow + 三个成员工具；为空就只 `deny` 队长工具。
 *
 * 为什么单独一个文件：这段逻辑以前挂在 `index.js` 的 `agent/created` 钩子里，只能靠真机验。
 * 它没有 IO、没有端口，搬出来就能用假 ctx 测——包括那条**兜底**路径（allow 里有预设不存在的
 * 工具名 → `restrict({ allow })` 抛错 → 退回 `deny` 队长工具）。
 */

/**
 * 角色 → 一段给这个成员看的人设文本。
 * @param {any} role
 * @returns {string | null} 没有可说的内容时返回 null（不要往上下文里塞空段）
 */
export function rolePromptOf(role) {
  const profile = role?.profile
  if (!profile) return null
  const name = typeof profile.name === 'string' ? profile.name.trim() : ''
  const purpose = typeof profile.purpose === 'string' ? profile.purpose.trim() : ''
  const instructions = typeof profile.instructions === 'string' ? profile.instructions.trim() : ''
  if (name === '' && purpose === '' && instructions === '') return null
  const head = `你在 MyTeam 里担任「${name || role.id}」${purpose === '' ? '' : `：${purpose}`}`
  return instructions === '' ? head : `${head}\n${instructions}`
}

/**
 * 把一个角色应用到成员 agent 的 ctx 上。
 *
 * 失败不静默：人设注不进去、工具收不窄，都走 `onWarn`。工具面收不窄时**至少**把队长工具摘掉——
 * 成员能看见建队工具比人设丢了严重得多。
 *
 * @param {{
 *   agentCtx: any,
 *   role: any,
 *   captainToolNames: readonly string[],
 *   memberToolNames: readonly string[],
 *   onWarn?: (warning: { code: string, message: string }) => void,
 * }} spec
 * @returns {{
 *   prompt: 'applied' | 'absent' | 'unavailable' | 'failed',
 *   tools: 'allow' | 'deny' | 'unavailable' | 'failed',
 * }}
 */
export function applyMemberRole(spec) {
  const { agentCtx, role, captainToolNames, memberToolNames } = spec
  const warn = spec.onWarn ?? (() => {})
  const result = { prompt: /** @type {'applied' | 'absent' | 'unavailable' | 'failed'} */ ('absent'), tools: /** @type {'allow' | 'deny' | 'unavailable' | 'failed'} */ ('unavailable') }

  // 1) 人设
  const roleText = rolePromptOf(role)
  if (roleText !== null) {
    const systemPrompt = agentCtx?.systemPrompt
    if (systemPrompt && typeof systemPrompt.context === 'function') {
      try {
        systemPrompt.context({ name: 'myteam:role', order: 120, text: roleText })
        result.prompt = 'applied'
      } catch (cause) {
        result.prompt = 'failed'
        warn({
          code: 'MEMBER_ROLE_PROMPT_FAILED',
          message: `could not apply the role text to the member: ${cause instanceof Error ? cause.message : String(cause)}`,
        })
      }
    } else {
      result.prompt = 'unavailable'
      warn({
        code: 'MEMBER_ROLE_NO_PROMPT',
        message: 'the member agent has no systemPrompt service, so its role text was not applied',
      })
    }
  }

  // 2) 工具面
  const tools = agentCtx?.tools
  if (!tools || typeof tools.restrict !== 'function') {
    warn({
      code: 'MEMBER_RESTRICT_NO_TOOLS',
      message: 'the member agent has no tools service, so the captain tools were not removed',
    })
    return result
  }

  const allow = Array.isArray(role?.toolPolicy?.allow)
    ? role.toolPolicy.allow.filter((name) => typeof name === 'string' && name !== '')
    : []
  const deny = [
    ...captainToolNames,
    ...(Array.isArray(role?.toolPolicy?.deny)
      ? role.toolPolicy.deny.filter((name) => typeof name === 'string' && name !== '')
      : []),
  ]

  if (allow.length > 0) {
    try {
      tools.restrict({ allow: [...new Set([...allow, ...memberToolNames])] })
      result.tools = 'allow'
      return result
    } catch (cause) {
      // allow 里有预设中不存在的工具时，宿主的 restrict 会抛错。**不猜它想留什么**：
      // 退回最保守的一条——把队长工具摘掉，并在 warn 里说明为什么收窄失败。
      warn({
        code: 'MEMBER_RESTRICT_ALLOW_FAILED',
        message: `restrict({ allow }) was rejected (${cause instanceof Error ? cause.message : String(cause)}); ` +
          'falling back to removing the captain tools only',
      })
    }
  }

  try {
    tools.restrict({ deny })
    result.tools = 'deny'
  } catch (cause) {
    result.tools = 'failed'
    warn({
      code: 'MEMBER_RESTRICT_FAILED',
      message: `could not narrow the tools of the member: ${cause instanceof Error ? cause.message : String(cause)}`,
    })
  }
  return result
}
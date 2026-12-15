/**
 * 会话身份的唯一真源（见 `docs/architecture/10-生命周期.md` I1）。
 *
 * 背景：同一个会话曾经同时存在三种判定，且互相矛盾——
 * - `header.agentPreset`（插件门禁读它）：真机给过 `standard`；
 * - 会话投影 `agentPreset`（界面徽章读它）：`myteam`；
 * - 插件命令是否可用：可用。
 * 结果是"徽章是 MyTeam、面板说不是、命令却能跑"。
 *
 * 这里把判定收敛成一个函数，回答四件事：**预设是什么、工作区在哪、插件是否挂载、该不该自动初始化**。
 * 其它任何地方（面板、初始化、命令）都不许再自己拼这套逻辑。
 */

/**
 * @param {{
 *   presetOf: (sessionId: string) => Promise<string | null> | string | null,
 *   rootOf: (sessionId: string) => Promise<string | null> | string | null,
 * }} deps
 */
export function createSessionLifecycle(deps) {
  /**
   * @param {string | null} sessionId
   * @param {{ mounted?: boolean }} [options] 调用方是否**就是**插件在该会话里的执行（命令/工具）：
   *   是 → `mounted: true`（能执行本身就是"已挂载"的证据）；不知道就别传。
   * @returns {Promise<{
   *   sessionId: string | null,
   *   preset: string | null,
   *   root: string | null,
   *   mounted: boolean,
   *   identity: 'myteam' | 'standard' | 'unknown',
   *   isMyTeam: boolean,
   *   autoInit: boolean,
   * }>}
   */
  return async function describe(sessionId, options = {}) {
    const id = typeof sessionId === 'string' && sessionId !== '' ? sessionId : null
    if (!id) {
      return { sessionId: null, preset: null, root: null, mounted: false, identity: 'unknown', isMyTeam: false, autoInit: false }
    }

    let preset = null
    let root = null
    try {
      preset = await deps.presetOf(id)
    } catch {
      preset = null
    }
    try {
      root = await deps.rootOf(id)
    } catch {
      root = null
    }

    const mounted = options.mounted === true
    const isMyTeamPreset = preset === 'myteam'
    // 身份按"插件是否可用"优先：能执行就一定是 myteam 会话（预设字符串偶尔是错的）。
    const identity = isMyTeamPreset || mounted ? 'myteam' : preset ? 'standard' : 'unknown'
    const usableRoot = typeof root === 'string' && root !== '' ? root : null

    return {
      sessionId: id,
      preset: preset ?? null,
      root: usableRoot,
      mounted,
      identity,
      isMyTeam: identity === 'myteam',
      // 自动初始化**只认预设**：别人的项目一个字节都不写。
      autoInit: isMyTeamPreset && usableRoot !== null,
    }
  }
}
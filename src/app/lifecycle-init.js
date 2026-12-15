/**
 * "每个 (会话, 工作区) 只尝试一次"的初始化器（`docs/architecture/10-生命周期.md` P2）。
 *
 * 为什么需要：自动初始化（S0）只在根 agent 创建时跑一次，错过就没有了——真机上会话头是
 * `standard`、插件却挂载着的会话就属于这种。兜底放在 S1（每次工具/命令执行）之后，
 * 但**不能每次调用都去读 project.json**，所以这里记住已经试过的 key。
 *
 * 它只负责"次数"，不负责"该不该初始化"：判定交给 `project-bootstrap`（它会读文件并幂等处理）。
 */

/**
 * @param {{ init: (sessionId: string | null) => Promise<any>, keyOf?: (sessionId: string | null, root: string | null) => string }} deps
 */
export function createOnceInitializer(deps) {
  /** @type {Set<string>} */
  const tried = new Set()
  const keyOf =
    typeof deps.keyOf === 'function'
      ? deps.keyOf
      : (sessionId, root) => `${sessionId ?? ''}|${root ?? ''}`

  /**
   * @param {string | null} sessionId
   * @param {string | null} root
   * @returns {Promise<{ skipped: boolean, result?: any }>}
   */
  return async function ensureOnce(sessionId, root) {
    const key = keyOf(sessionId, root)
    if (tried.has(key)) return { skipped: true }
    tried.add(key)
    const result = await deps.init(sessionId)
    return { skipped: false, result }
  }
}
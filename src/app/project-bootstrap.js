/**
 * 会话一开在 MyTeam 模式（preset = myteam）里，就**自动初始化项目**（契约口径：会话级，不等面板点开）。
 *
 * 三条边界：
 * - 预设不是 myteam → 一个字节都不写（"否则不给看，也不初始化"）；
 * - 已经有 `project.json` → 不覆盖（`openProject` 自己会报 created:false，这里先读一次只是为了少写）；
 * - 拿不到工作目录 / 定义存储 → 什么都不做（记录原因交给调用方，不抛）。
 *
 * 纯编排：IO 全部由注入的函数提供，所以这条规则可以被单测钉住。
 */

/**
 * @param {{
 *   presetOf: (sessionId: string) => Promise<string | null> | string | null,
 *   rootOf: (sessionId: string) => Promise<string | null> | string | null,
 *   definitionsFor: (root: string) => any,
 *   openProject: (definitions: any, spec: { projectId: string, name: string, zones: Record<string, string[]> }) => Promise<any>,
 * }} deps
 */
export function createProjectBootstrap(deps) {
  /**
   * @param {string} sessionId
   * @returns {Promise<{ created: boolean, reason?: string, projectId?: string }>}
   */
  return async function ensureProjectInitialized(sessionId) {
    try {
      return await run(sessionId)
    } catch (cause) {
      // 自动初始化失败只报原因，不抛：它不能让插件/会话加载失败
      return { created: false, reason: 'UNEXPECTED:' + (cause instanceof Error ? cause.message : String(cause)) }
    }
  }

  async function run(sessionId) {
    if (typeof sessionId !== 'string' || sessionId === '') return { created: false, reason: 'NO_SESSION' }

    const preset = await deps.presetOf(sessionId)
    if (preset !== 'myteam') return { created: false, reason: 'NOT_MYTEAM' }

    const root = await deps.rootOf(sessionId)
    if (!root) return { created: false, reason: 'NO_WORKSPACE' }

    const definitions = deps.definitionsFor(root)
    if (!definitions) return { created: false, reason: 'NO_DEFINITIONS' }

    // 适配器的 read 在文件不存在时**抛 ENOENT**（不是返回 null）：这里显式吃掉这一种，
    // 其它读失败如实报，绝不把它当成"可以初始化"。
    let existing = null
    try {
      existing = await definitions.read('project.json')
    } catch (cause) {
      const code = /** @type {any} */ (cause)?.code
      if (code !== 'ENOENT') return { created: false, reason: String(code ?? 'READ_FAILED') }
    }
    if (existing) return { created: false, reason: 'ALREADY_INITIALIZED', projectId: existing.projectId ?? null }

    const fallbackId = String(root)
      .split(/[\\/]/)
      .filter(Boolean)
      .pop()
    const projectId = String(fallbackId ?? 'myteam')
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '')

    const opened = await deps.openProject(definitions, { projectId, name: projectId, zones: deps.defaultZones ?? {} })
    if (!opened.ok) return { created: false, reason: opened.error?.code ?? 'INIT_FAILED' }
    return { created: opened.value.created, projectId: opened.value.project.projectId }
  }
}
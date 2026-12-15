/**
 * 面板快照的**输入装配**（定义文件 + 审计尾巴 + 项目状态 + 会话列表）。
 *
 * 这些读文件、容错、拼 map 的动作原来写在 `index.js` 的 `/myteam_panel` handler 里——
 * 那是接线层，没有测试，而"读不到就照实写 error、不拿示例内容填空"恰恰是面板最容易说谎的地方。
 * 现在它们住在这里，接一个假的 runtime 就能钉住。
 *
 * 三条口径保持与接线层一致：
 * - 项目角色**不**过滤归档（成员卡靠它显示人设）；全局定义过滤归档（下架 = 从目录消失）；
 * - 读失败只记 error / 空 map，面板照实显示，不造示例数据；
 * - 只有 `preset === 'myteam'` 的会话才会自动初始化 `project.json`，别人的会话一个字节都不写。
 */

import { openProject } from './project-open.js'
import { projectIdFromRoot } from '../domain/project.js'

/**
 * @param {{
 *   runtime: { rolesFor: (root: string) => any, definitionsFor: (root: string) => any, recentEvents: (count: number) => Promise<any> },
 *   rootOf: (sessionId: string) => Promise<string | null>,
 *   presetOf: (sessionId: string) => Promise<string | null>,
 *   globalRoot: string,
 *   globalBlueprints: { list: Function, read: Function },
 *   globalWorkflows: { list: Function, read: Function },
 *   defaultZones: Record<string, readonly string[]>,
 *   listSessions: () => any[],
 * }} deps
 */
export function createPanelInputs(deps) {
  /**
   * @param {{ agent?: { id?: string }, agentId?: string, rawInput?: string }} invocation
   */
  return async function collectPanelInputs(invocation) {
    const sessionId = invocation?.agent?.id ?? invocation?.agentId ?? null
    const root = typeof sessionId === 'string' ? await deps.rootOf(sessionId) : null
    const preset = typeof sessionId === 'string' ? await deps.presetOf(sessionId) : null
    // 「能不能看面板」按**插件是否挂载在这条会话上**判断：面板命令本身就是证据（能执行就说明挂着）。
    // 真机踩过会话头与挂载不一致：徽章显示「MyTeam 团队」、工具/命令都在，但 header.agentPreset 是
    // standard —— 只按会话头判断会把用户挡在门外。
    // 「要不要自动初始化项目」仍只认预设本身：别人的会话一个字节都不写。
    const pluginMounted = deps.assumePluginMounted === true
    const isMyTeamSession = preset === 'myteam' || pluginMounted
    const autoInitProject = preset === 'myteam'

    // 卡片要显示职责 / 工具 / Skill，这些在**角色定义文件**里（D18），投影里没有。
    const projectRoles = await readMap(root ? deps.runtime.rolesFor(root) : null, {
      silent: true,
      filterArchived: false,
    })
    const globalRoles = await readMap(deps.runtime.rolesFor(deps.globalRoot), {
      listFailed: '全局角色列表读取失败',
      missing: `全局库没有可读的定义存储：${deps.globalRoot}`,
      filterArchived: true,
    })
    const blueprints = await readMap(deps.globalBlueprints, {
      listFailed: 'blueprint list failed',
      readFailed: 'blueprint read failed',
      filterArchived: true,
    })
    const workflows = await readMap(deps.globalWorkflows, {
      listFailed: 'workflow list failed',
      readFailed: 'workflow read failed',
      filterArchived: true,
    })

    let audit = null
    let auditError = null
    try {
      const recent = await deps.runtime.recentEvents(100)
      if (recent?.ok) audit = recent.value
      else auditError = recent?.error?.message ?? '审计读取失败'
    } catch (cause) {
      auditError = cause instanceof Error ? cause.message : String(cause)
    }

    const project = await readProjectState({ root, preset: autoInitProject, sessionId, runtime: deps.runtime, defaultZones: deps.defaultZones })

    let liveSessions = []
    try {
      liveSessions = (deps.listSessions?.() ?? [])
        .map((live) => ({
          id: live?.header?.id ?? live?.id ?? null,
          cwd: live?.header?.cwd ?? null,
          preset: live?.header?.agentPreset ?? null,
        }))
        .filter((item) => typeof item.id === 'string')
    } catch {
      /* 列不出来就是空，面板显示"没有正在运行的子代理" */
    }

    const memberRoles = new Map(globalRoles.map)
    for (const [id, role] of projectRoles.map) memberRoles.set(id, role)

    return {
      sessionId,
      preset,
      isMyTeamSession,
      autoInitProject,
      roles: projectRoles.map,
      memberRoles,
      liveSessions,
      globalRoles: globalRoles.map,
      globalRoot: deps.globalRoot,
      globalError: globalRoles.error,
      globalBlueprints: blueprints.map,
      globalBlueprintError: blueprints.error,
      globalWorkflows: workflows.map,
      globalWorkflowError: workflows.error,
      audit,
      auditError,
      project,
    }
  }
}

/**
 * 列出一组定义文件；读不到不抛，把原因放进 error。
 * @param {any} repository
 * @param {{ silent?: boolean, filterArchived?: boolean, listFailed?: string, readFailed?: string, missing?: string }} options
 */
async function readMap(repository, options) {
  /** @type {Map<string, any>} */
  const map = new Map()
  let error = null
  if (!repository) return { map, error: options.silent ? null : (options.missing ?? '定义存储不可用') }
  try {
    const ids = await repository.list()
    if (!ids?.ok) {
      return { map, error: options.silent ? null : (ids?.error?.message ?? options.listFailed ?? 'list failed') }
    }
    for (const id of ids.value) {
      const one = await repository.read(id)
      if (one?.ok) {
        if (!options.filterArchived || !one.value?.meta?.archivedAt) map.set(id, one.value)
      } else if (!options.silent) {
        error = one?.error?.message ?? options.readFailed ?? 'read failed'
      }
    }
  } catch (cause) {
    if (!options.silent) error = cause instanceof Error ? cause.message : String(cause)
  }
  return { map, error }
}

/**
 * 项目是否已初始化；MyTeam 会话且没有文件时**自动初始化**（与 `project-bootstrap` 同一口径）。
 * @param {{ root: string | null, preset: boolean, sessionId: string | null, runtime: any, defaultZones: Record<string, readonly string[]> }} spec
 */
async function readProjectState(spec) {
  if (!spec.root) return { initialized: false, reason: '这个会话没有工作目录，project.json 没有落点' }
  try {
    const definitions = spec.runtime.definitionsFor(spec.root)
    // 适配器的 read 在文件不存在时**抛 ENOENT**（不是返回 null）：这里显式吃掉这一种，
    // 否则"自动初始化"这条路径永远走不到（接线层早期就是这么丢的）。
    let raw = null
    if (definitions) {
      try {
        raw = await definitions.read('project.json')
      } catch (cause) {
        if (/** @type {any} */ (cause)?.code !== 'ENOENT') throw cause
      }
    }
    if (raw) {
      return {
        initialized: true,
        root: spec.root,
        projectId: raw.projectId ?? null,
        name: raw.name ?? null,
        zones: raw.zones ?? null,
        schemaVersion: raw.schemaVersion ?? null,
      }
    }
    if (!spec.preset) return { initialized: false, root: spec.root, reason: '工作区里还没有 project.json' }

    // "只有用 MyTeam 启动的会话才自动初始化项目"：别人的会话一个字节都不写
    const projectId = projectIdFromRoot(spec.root)
    const opened = await openProject(definitions, { projectId, name: projectId, zones: spec.defaultZones })
    if (!opened.ok) {
      return { initialized: false, root: spec.root, reason: `自动初始化失败：${opened.error?.message ?? 'unknown error'}` }
    }
    const reread = await definitions.read('project.json')
    return {
      initialized: true,
      root: spec.root,
      projectId: reread?.projectId ?? projectId,
      name: reread?.name ?? projectId,
      zones: reread?.zones ?? null,
      schemaVersion: reread?.schemaVersion ?? null,
      autoInitialized: opened.value.created,
    }
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause)
    return {
      initialized: false,
      reason: /ENOENT|no such file/i.test(message) ? '工作区里还没有 project.json' : message,
    }
  }
}
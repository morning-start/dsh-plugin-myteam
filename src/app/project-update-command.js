/**
 * `/myteam_project_update` —— 人类改项目设置的入口（提案 C，见 docs/contracts/03）。
 *
 * **不写事件**：`project.json` 是定义文件（D18）。这条命令只做三件事——
 * 校验、原子写文件、`zones.revision + 1`。它不新增 `project.updated`，
 * 因为那会让文件与事件互为副本，等于把"唯一真源"拆成两个。
 *
 * 写入走 `DefinitionStore.write`（内部是 writeJsonAtomic），所以不会留下半截 JSON。
 *
 * @param {{
 *   runtime: { refresh: () => Promise<any>, definitionsFor: (root: string) => any },
 *   rootOf: (sessionId: string) => Promise<string | null>,
 * }} deps
 * @returns {(rawInput: unknown, sessionId?: string | null) => Promise<{ kind: 'success', text: string } | { kind: 'error', text: string }>}
 */
export function createProjectUpdateCommand(deps) {
  return async function handleProjectUpdate(rawInput, sessionId) {
    const raw = typeof rawInput === 'string' ? rawInput.trim() : ''
    if (raw === '') {
      return { kind: 'error', text: '这条命令要带参数，例如：/myteam_project_update {"addZones":[{"zone":"smoke","globs":["smoke/**"]}]}' }
    }

    let request
    try {
      request = JSON.parse(raw)
    } catch {
      return { kind: 'error', text: '参数必须是 JSON 对象，例如：{"name":"新项目名"} 或 {"addZones":[{"zone":"smoke","globs":["smoke/**"]}]}' }
    }
    if (!request || typeof request !== 'object' || Array.isArray(request)) {
      return { kind: 'error', text: '参数必须是一个 JSON 对象' }
    }

    const root = await deps.rootOf(sessionId ?? null)
    if (!root) return { kind: 'error', text: '这个会话没有工作目录，project.json 没有落点' }
    const definitions = deps.definitionsFor(root)
    if (!definitions) return { kind: 'error', text: '这个工作区没有定义存储，读不到 project.json' }

    let current
    try {
      current = await definitions.read('project.json')
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause)
      return {
        kind: 'error',
        text: /ENOENT|no such file/i.test(message)
          ? '工作区里还没有 project.json；先用 myteam_init 初始化'
          : `读 project.json 失败：${message}`,
      }
    }

    const next = structuredClone(current)
    const changed = []

    if (request.name !== undefined) {
      if (typeof request.name !== 'string' || request.name.trim() === '') {
        return { kind: 'error', text: 'name 必须是非空字符串' }
      }
      next.name = request.name.trim()
      changed.push(`name=${next.name}`)
    }

    const addZones = request.addZones ?? []
    const removeZones = request.removeZones ?? []
    if (!Array.isArray(addZones) || !Array.isArray(removeZones)) {
      return { kind: 'error', text: 'addZones / removeZones 必须是数组' }
    }
    if (addZones.length > 0 || removeZones.length > 0) {
      const zones = (next.zones ??= { zones: {}, revision: 0 })
      zones.zones ??= {}
      for (const item of addZones) {
        const zone = typeof item?.zone === 'string' ? item.zone.trim() : ''
        if (!/^[a-z0-9-]+$/.test(zone)) return { kind: 'error', text: `zone 名只能用 a-z / 0-9 / -：${String(item?.zone)}` }
        const globs = item?.globs
        if (!Array.isArray(globs) || globs.length === 0) return { kind: 'error', text: `zone "${zone}" 需要至少一个 glob` }
        if (globs.some((glob) => typeof glob !== 'string' || glob.trim() === '')) {
          return { kind: 'error', text: `zone "${zone}" 的 glob 必须是非空字符串` }
        }
        zones.zones[zone] = globs.map((glob) => glob.trim())
        changed.push(`+${zone}`)
      }
      for (const zone of removeZones) {
        if (typeof zone !== 'string' || zone === '') return { kind: 'error', text: 'removeZones 里必须是非空字符串' }
        if (!(zone in zones.zones)) return { kind: 'error', text: `zone "${zone}" 不存在，删不了` }
        delete zones.zones[zone]
        changed.push(`-${zone}`)
      }
      zones.revision = Number.isInteger(zones.revision) ? zones.revision + 1 : 1
    }

    if (changed.length === 0) {
      return { kind: 'error', text: '没有任何改动：给 name，或给 addZones / removeZones' }
    }

    try {
      await definitions.write('project.json', next)
    } catch (cause) {
      return { kind: 'error', text: `写 project.json 失败：${cause instanceof Error ? cause.message : String(cause)}` }
    }

    await deps.runtime.refresh()
    return { kind: 'success', text: `项目设置已更新：${changed.join('、')}（project.json 已原子写入，zones.revision + 1）` }
  }
}
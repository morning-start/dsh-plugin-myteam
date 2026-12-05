/**
 * `/myteam_global_copy` —— 把全局定义复制到**项目**（或复制成一份 user 版）。
 * `/myteam_global_archive` —— 下架：只从目录里消失，被引用的东西仍能按 id 读到。
 *
 * 两个命令都只动**文件**（契约 06 §五-3）：不写事件、不改运行态。
 * `archivedAt` 不进内容 hash（hash 只描述内容），所以下架不会涨版本——
 * 与角色的 `archiveRole` 同一个道理：归档是生命周期，不是内容。
 */

const KINDS = /** @type {const} */ (['role', 'blueprint', 'workflow'])

/** @param {string} kind */
function kindLabel(kind) {
  return kind === 'role' ? '角色' : kind === 'blueprint' ? '蓝图' : '工作流'
}

/**
 * @param {{
 *   repositories: {
 *     global: Record<string, any>,
 *     projectFor: (root: string) => Record<string, any>,
 *   },
 *   rootOf: (sessionId: string | null) => Promise<string | null>,
 * }} deps
 */
export function createGlobalCopyCommand(deps) {
  return async function handleGlobalCopy(rawInput, sessionId) {
    const raw = typeof rawInput === 'string' ? rawInput.trim() : ''
    if (raw === '') {
      return { kind: 'error', text: '这条命令要带参数，例如：/myteam_global_copy {"kind":"blueprint","id":"settlement-trio","to":"project"}' }
    }
    let request
    try {
      request = JSON.parse(raw)
    } catch {
      return { kind: 'error', text: '参数必须是 JSON 对象' }
    }
    if (!request || typeof request !== 'object' || Array.isArray(request)) {
      return { kind: 'error', text: '参数必须是一个 JSON 对象' }
    }
    if (!KINDS.includes(request.kind)) {
      return { kind: 'error', text: `kind 只能是 ${KINDS.join(' / ')}` }
    }
    if (typeof request.id !== 'string' || request.id.trim() === '') {
      return { kind: 'error', text: 'id 必须是非空字符串' }
    }
    const kind = request.kind
    const id = request.id.trim()
    const to = request.to ?? 'project'

    const source = await deps.repositories.global[kind].read(id)
    if (!source.ok) {
      return { kind: 'error', text: `读不到全局${kindLabel(kind)} "${id}"：${source.error?.message ?? 'unknown error'}` }
    }

    if (to === 'user') {
      const newId = typeof request.newId === 'string' ? request.newId.trim() : ''
      if (newId === '') return { kind: 'error', text: '复制成 user 版要带 newId（同一 id 会与原来那份撞车）' }
      const existing = await deps.repositories.global[kind].read(newId)
      if (existing.ok) return { kind: 'error', text: `全局库里已经有 "${newId}"，换一个 newId` }
      const now = Date.now()
      const copy = {
        ...source.value,
        id: newId,
        origin: 'user',
        ...(kind === 'role' ? { scope: 'global' } : {}),
        meta: { version: 1, contentHash: '', history: [], createdAt: now, updatedAt: now, builtin: false },
      }
      const saved = await deps.repositories.global[kind].write(copy)
      if (!saved.ok) return { kind: 'error', text: `复制成 user 版失败：${saved.error.message}` }
      return { kind: 'success', text: `已复制成 user 版：${newId}（version 1；源 ${id}）` }
    }

    if (to !== 'project') return { kind: 'error', text: 'to 只能是 project 或 user' }

    const root = await deps.rootOf(sessionId ?? null)
    if (!root) return { kind: 'error', text: '这个会话没有工作目录，没有可写的项目定义目录' }
    const projectRepo = deps.repositories.projectFor(root)[kind]
    if (!projectRepo) return { kind: 'error', text: `项目里没有 ${kind} 定义目录，复制不了` }

    const copy = {
      ...source.value,
      ...(kind === 'role' ? { scope: 'project' } : {}),
      meta: { ...source.value.meta, version: 1, history: [], updatedAt: Date.now(), builtin: false },
    }
    const saved = await projectRepo.write(copy)
    if (!saved.ok) return { kind: 'error', text: `复制到项目失败：${saved.error.message}` }
    const folder = kind === 'role' ? 'roles' : kind === 'blueprint' ? 'blueprints' : 'workflows'
    return { kind: 'success', text: `已引入到项目：${kindLabel(kind)} ${id} → ${root}/.myteam/${folder}（v1；之后在项目里编辑它不影响全局原件）` }
  }
}

/**
 * 下架：`archivedAt` 回填。**不涨版本、不改 hash**（归档是生命周期，不是内容）。
 * @param {{ repositories: { global: Record<string, any> } }} deps
 */
export function createGlobalArchiveCommand(deps) {
  return async function handleGlobalArchive(rawInput) {
    const raw = typeof rawInput === 'string' ? rawInput.trim() : ''
    if (raw === '') return { kind: 'error', text: '这条命令要带参数，例如：/myteam_global_archive {"kind":"workflow","id":"old-flow"}' }
    let request
    try {
      request = JSON.parse(raw)
    } catch {
      return { kind: 'error', text: '参数必须是 JSON 对象' }
    }
    if (!request || typeof request !== 'object' || Array.isArray(request)) {
      return { kind: 'error', text: '参数必须是一个 JSON 对象' }
    }
    if (!KINDS.includes(request.kind)) return { kind: 'error', text: `kind 只能是 ${KINDS.join(' / ')}` }
    if (typeof request.id !== 'string' || request.id.trim() === '') return { kind: 'error', text: 'id 必须是非空字符串' }

    const kind = request.kind
    const id = request.id.trim()
    const repo = deps.repositories.global[kind]
    const loaded = await repo.read(id)
    if (!loaded.ok) {
      return { kind: 'error', text: `读不到全局${kindLabel(kind)} "${id}"：${loaded.error?.message ?? 'unknown error'}` }
    }
    if (loaded.value?.meta?.builtin === true) {
      return { kind: 'error', text: `"${id}" 是内置定义，不能下架；复制成 user 版后可以按自己的版本来。` }
    }
    if (loaded.value?.meta?.archivedAt) {
      return { kind: 'success', text: `${kindLabel(kind)} "${id}" 已经下架过了（${new Date(loaded.value.meta.archivedAt).toISOString()}）` }
    }
    const next = { ...loaded.value, meta: { ...loaded.value.meta, archivedAt: Date.now() } }
    const saved = await repo.write(next)
    if (!saved.ok) return { kind: 'error', text: `下架失败：${saved.error.message}` }
    return { kind: 'success', text: `已下架${kindLabel(kind)}：${id}（只从目录消失；被引用的地方仍能按 id 读到）` }
  }
}
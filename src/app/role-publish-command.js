import { contentHashOf } from '../domain/role.js'

/**
 * `/myteam_role_publish` —— 把项目里的角色发布到**全局角色库**（提案见 docs/contracts/05）。
 *
 * 全局库是文件目录（D18）：`<DSH_HOME>/myteam/global/roles/<id>.json`。
 * 发布 = 复制 + `scope: 'global'` + 版本归 1 + 历史清空（历史属于项目里的那份，不属于库里的这份）。
 *
 * 冲突口径：同 id 已在库里
 * - 内容 hash 相同 → 不算失败，回「已经发布过」，**不重写文件**（避免 mtime 噪音）；
 * - 内容不同 → 拒绝 `GLOBAL_ROLE_EXISTS`，并提示用新 id 或先在项目里改名。
 *   自动覆盖是危险动作：全局库会被别的项目引用，静默换内容等于改别人的角色。
 *
 * @param {{
 *   runtime: { rolesFor: (root: string) => any },
 *   rootOf: (sessionId: string | null) => Promise<string | null>,
 *   globalRootOf: () => string,
 * }} deps
 */
export function createRolePublishCommand(deps) {
  return async function handleRolePublish(rawInput, sessionId) {
    const raw = typeof rawInput === 'string' ? rawInput.trim() : ''
    if (raw === '') {
      return { kind: 'error', text: '这条命令要带参数，例如：/myteam_role_publish {"roleId":"code-front"}' }
    }
    let request
    try {
      request = JSON.parse(raw)
    } catch {
      return { kind: 'error', text: '参数必须是 JSON 对象，例如：{"roleId":"code-front"}' }
    }
    if (!request || typeof request !== 'object' || Array.isArray(request)) {
      return { kind: 'error', text: '参数必须是一个 JSON 对象' }
    }
    if (typeof request.roleId !== 'string' || request.roleId.trim() === '') {
      return { kind: 'error', text: 'roleId 必须是非空字符串' }
    }
    const roleId = request.roleId.trim()

    const root = await deps.rootOf(sessionId ?? null)
    if (!root) return { kind: 'error', text: '这个会话没有工作目录，读不到项目里的角色' }

    const projectRoles = deps.runtime.rolesFor(root)
    if (!projectRoles) return { kind: 'error', text: '这个工作区没有定义存储，读不到角色' }

    const source = await projectRoles.read(roleId)
    if (!source.ok) {
      return {
        kind: 'error',
        text: source.error.code === 'NOT_FOUND'
          ? `项目里没有角色 "${roleId}"（roles/${roleId}.json 不存在）`
          : `读角色失败：${source.error.message}`,
      }
    }

    const globalRoot = deps.globalRootOf()
    const globalRoles = deps.runtime.rolesFor(globalRoot)
    if (!globalRoles) return { kind: 'error', text: `全局库没有可写的定义存储：${globalRoot}` }

    const existing = await globalRoles.read(roleId)
    if (existing.ok) {
      const same = contentHashOf(existing.value) === contentHashOf(source.value)
      if (same) {
        return {
          kind: 'success',
          text: `已经发布过：${roleId} 全局库里的内容与项目一致（没有重写文件）。路径：${globalRoot}/roles/${roleId}.json`,
        }
      }
      return {
        kind: 'error',
        text:
          `全局库里已有同 id 但内容不同的角色 "${roleId}"。发布不会覆盖它——` +
          '全局角色会被别的项目引用，静默换内容等于改别人的角色。换个 id，或先在项目里改名再发。',
      }
    }

    const now = Date.now()
    const published = {
      id: source.value.id,
      scope: 'global',
      profile: structuredClone(source.value.profile),
      capability: structuredClone(source.value.capability),
      meta: {
        version: 1,
        history: [],
        createdAt: now,
        updatedAt: now,
      },
    }

    // write() 会重新盖 hash，但 validateRole 先跑：它要求 meta.contentHash 已经是 sha256:<hex>。
    published.meta.contentHash = contentHashOf(published)
    const saved = await globalRoles.write(published)
    if (!saved.ok) return { kind: 'error', text: `写全局角色失败：${saved.error.message}` }

    return {
      kind: 'success',
      text: `已发布到全局库：${roleId}（${globalRoot}/roles/${roleId}.json；scope=global，version=1）`,
    }
  }
}
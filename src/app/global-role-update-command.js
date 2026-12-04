/**
 * `/myteam_global_role_update` —— 人类编辑全局角色（契约 05 §五，`g-role-edit`）。
 *
 * 走的是**项目角色同一套** `updateRole`：只改给了的字段、内容没变不写文件、
 * 变了就 `version + 1` 并追加一条历史（历史条目必须有一句 summary——没有它，历史退化成 hash 列表）。
 *
 * 为什么不做成"直接覆盖文件"：全局角色会被别的项目引用，覆盖式编辑等于把版本信息抹掉；
 * 而 `update` 会保留历史，出问题能看出是哪一版变成这样的。
 *
 * @param {{
 *   runtime: { rolesFor: (root: string) => any },
 *   globalRootOf: () => string,
 * }} deps
 */
export function createGlobalRoleUpdateCommand(deps) {
  return async function handleGlobalRoleUpdate(rawInput) {
    const raw = typeof rawInput === 'string' ? rawInput.trim() : ''
    if (raw === '') {
      return {
        kind: 'error',
        text: '这条命令要带参数，例如：/myteam_global_role_update {"roleId":"code-front","summary":"补上 grep","patch":{"capability":{"toolPolicy":{"allow":["read","write","grep"]}}}}',
      }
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
    if (typeof request.roleId !== 'string' || request.roleId.trim() === '') {
      return { kind: 'error', text: 'roleId 必须是非空字符串' }
    }
    if (typeof request.summary !== 'string' || request.summary.trim() === '') {
      // 历史的每一行只有一句话；没有这句话，前面改了什么就无从看起
      return { kind: 'error', text: 'summary 必须非空——每次改角色都要留一句"改了什么"给历史' }
    }
    const patch = request.patch
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
      return { kind: 'error', text: 'patch 必须是一个对象（{profile?, capability?}）' }
    }

    const roleId = request.roleId.trim()
    const globalRoot = deps.globalRootOf()
    const repository = deps.runtime.rolesFor(globalRoot)
    if (!repository) return { kind: 'error', text: `全局库没有可写的定义存储：${globalRoot}` }

    // 内置角色只读：必须先复制成 user 版（复制会去掉 builtin 标记）再改
    const existing = await repository.read(roleId)
    if (existing.ok && existing.value?.meta?.builtin === true) {
      return { kind: 'error', text: `"${roleId}" 是内置角色，只读；先复制成 user 版再改。` }
    }

    const updated = await repository.update(roleId, patch, {
      at: Date.now(),
      actor: 'human',
      summary: request.summary.trim(),
    })
    if (!updated.ok) {
      return {
        kind: 'error',
        text:
          updated.error.code === 'NOT_FOUND'
            ? `全局库里没有角色 "${roleId}"（先用 /myteam_role_publish 发布一个）`
            : `改全局角色失败：${updated.error.message}`,
      }
    }

    if (updated.value?.changed === false) {
      return { kind: 'success', text: `没有变化：${roleId} 的内容与现在一致，没有写文件，也没有涨版本。` }
    }
    const role = updated.value?.role ?? updated.value
    return {
      kind: 'success',
      text: `已更新全局角色：${roleId} → version ${role?.meta?.version ?? '?'}（${role?.meta?.contentHash?.slice(0, 20) ?? 'hash 未知'}…）`,
    }
  }
}
/**
 * `/myteam_blueprint_save` / `/myteam_workflow_save` —— 人类建或改全局定义（契约 06 §六-2）。
 *
 * 一个实现，两处注册：差别只在"新建时给哪些默认字段"。
 *
 * 语义（与全局角色编辑一致）：
 * - 文件不存在 → 新建（`origin: 'user'`、`version: 1`）；
 * - 已存在 → 只覆盖 `draft` 里给了的字段；内容没变就**不写文件、不涨版本**；
 * - 每次改动都要一句 `summary`（进历史）；
 * - `contentHash` 由仓库在写之前算——调用方不必手动算，这是与角色仓库相反的顺序（那边踩过坑）。
 *
 * @param {{
 *   repository: { read: (id: string) => Promise<any>, write: (value: any) => Promise<any> },
 *   kind: 'blueprint' | 'workflow',
 *   update: (existing: any, draft: any, change: { at: number, actor: string, summary: string }) => any,
 *   baseOf: (id: string, draft: any) => any,
 *   commandName: string,
 * }} spec
 */
export function createDefinitionSaveCommand(spec) {
  const { repository, kind, update, baseOf, commandName } = spec

  return async function handleDefinitionSave(rawInput) {
    const raw = typeof rawInput === 'string' ? rawInput.trim() : ''
    if (raw === '') {
      return {
        kind: 'error',
        text: `这条命令要带参数，例如：${commandName} {"id":"my-${kind}","summary":"初版","draft":{"name":"…"}}`,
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
    if (typeof request.id !== 'string' || request.id.trim() === '') {
      return { kind: 'error', text: 'id 必须是非空字符串（kebab-case）' }
    }
    if (typeof request.summary !== 'string' || request.summary.trim() === '') {
      return { kind: 'error', text: 'summary 必须非空——每次改动都要留一句"改了什么"给历史' }
    }
    const draft = request.draft
    if (!draft || typeof draft !== 'object' || Array.isArray(draft)) {
      return { kind: 'error', text: 'draft 必须是一个对象（要改的字段）' }
    }

    const id = request.id.trim()
    const existing = await repository.read(id)

    if (!existing.ok) {
      if (existing.error?.code !== 'NOT_FOUND') {
        // 坏文件不是"不存在"：不能顺手覆盖掉一份读不出来的定义
        return { kind: 'error', text: `读不到已有的 ${kind}：${existing.error?.message ?? 'unknown error'}` }
      }
      const now = Date.now()
      const base = baseOf(id, {
        ...draft,
        meta: { version: 1, contentHash: '', history: [], createdAt: now, updatedAt: now },
      })
      const created = await repository.write(base)
      if (!created.ok) return { kind: 'error', text: `新建 ${kind} 失败：${created.error.message}` }
      return { kind: 'success', text: `已新建 ${kind}：${id}（version 1；${created.value.meta.contentHash.slice(0, 20)}…）` }
    }

    if (existing.value?.meta?.builtin === true) {
      return { kind: 'error', text: `"${id}" 是内置${kind === 'blueprint' ? '蓝图' : '工作流'}，只读；先复制成 user 版再改。` }
    }

    const changed = update(existing.value, draft, { at: Date.now(), actor: 'human', summary: request.summary.trim() })
    if (!changed.ok) return { kind: 'error', text: `改 ${kind} 失败：${changed.error.message}` }
    if (changed.changed === false) {
      return { kind: 'success', text: `没有变化：${id} 的内容与现在一致，没有写文件，也没有涨版本。` }
    }

    const saved = await repository.write(changed.value)
    if (!saved.ok) return { kind: 'error', text: `写 ${kind} 失败：${saved.error.message}` }
    return {
      kind: 'success',
      text: `已更新 ${kind}：${id} → version ${saved.value.meta.version}（${saved.value.meta.contentHash.slice(0, 20)}…）`,
    }
  }
}
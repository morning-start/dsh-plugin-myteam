/**
 * 把内置定义种进全局库（`<DSH_HOME>/myteam/global`）。
 *
 * 三条规则，都是为了"开箱即用"但**不抢用户的文件**：
 *
 * 1. 目标不存在 → 写一份（`meta.builtin: true`，UI 上标"内置"，命令拒绝直接改）；
 * 2. 目标存在且是内置的 → 内容不同就升级（插件是这几个 id 的真源）；内容相同不重写（避免每次启动改 mtime）；
 * 3. 目标存在但不是内置的 → **跳过**并记一条冲突。用户自己占了同名 id，插件不该悄悄盖掉。
 *
 * 纯编排：读 / 写都由注入的仓库完成，可单测。
 */

/** @param {any} value */
function contentOf(value) {
  if (!value || typeof value !== 'object') return null
  const { meta, ...rest } = value
  return rest
}

function sameContent(a, b) {
  return JSON.stringify(contentOf(a)) === JSON.stringify(contentOf(b))
}

/**
 * @param {{
 *   builtin: { role: any[], blueprint: any[], workflow: any[] },
 *   repositories: Record<'role' | 'blueprint' | 'workflow', { read: (id: string) => Promise<any>, write: (value: any) => Promise<any> }>,
 * }} spec
 * @returns {Promise<{ written: string[], upgraded: string[], skipped: string[], conflicts: string[] }>}
 */
export async function seedBuiltinDefinitions(spec) {
  const result = { written: [], upgraded: [], skipped: [], conflicts: [] }

  for (const kind of /** @type {const} */ (['role', 'blueprint', 'workflow'])) {
    const repository = spec.repositories[kind]
    if (!repository) continue
    for (const definition of spec.builtin[kind] ?? []) {
      const id = definition?.id
      if (typeof id !== 'string' || id === '') continue
      const label = `${kind}:${id}`

      const existing = await repository.read(id)
      if (!existing.ok) {
        if (existing.error?.code !== 'NOT_FOUND') continue
        const saved = await repository.write(structuredClone(definition))
        if (saved.ok) result.written.push(label)
        continue
      }

      if (existing.value?.meta?.builtin !== true) {
        // 用户自己的同名定义：不覆盖，也不报错中断
        result.conflicts.push(label)
        continue
      }

      if (sameContent(existing.value, definition)) {
        result.skipped.push(label)
        continue
      }

      const saved = await repository.write(structuredClone(definition))
      if (saved.ok) result.upgraded.push(label)
    }
  }

  return result
}
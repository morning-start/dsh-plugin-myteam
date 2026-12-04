/**
 * 读随包发布的内置定义：`<包目录>/builtin/{roles,blueprints,workflows}/*.json`。
 *
 * 内置定义是**插件贡献**的（`meta.builtin: true`、blueprint/workflow 的 `origin: 'plugin'`），
 * 用户不能直接改，只能复制成自己的版本。这里只负责读，不负责写——
 * 写由 `app/builtin-seeding.js` 决定（缺失才种、内置的才升级、用户的绝不覆盖）。
 */

import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'

const KINDS = Object.freeze([
  ['roles', 'role'],
  ['blueprints', 'blueprint'],
  ['workflows', 'workflow'],
])

/**
 * @param {string} packageRoot
 * @returns {Promise<{ ok: true, value: { role: any[], blueprint: any[], workflow: any[] }, errors: { path: string, message: string }[] }>}
 */
export async function readBuiltinDefinitions(packageRoot) {
  const value = { role: [], blueprint: [], workflow: [] }
  const errors = []

  for (const [dir, kind] of KINDS) {
    let names
    try {
      names = await readdir(join(packageRoot, 'builtin', dir))
    } catch (cause) {
      const code = /** @type {any} */ (cause)?.code
      // 没有这个目录不算错：内置是可选的
      if (code !== 'ENOENT') errors.push({ path: `${dir}/`, message: cause instanceof Error ? cause.message : String(cause) })
      continue
    }
    for (const name of names.filter((item) => item.endsWith('.json')).sort()) {
      const path = `${dir}/${name}`
      try {
        const parsed = JSON.parse(await readFile(join(packageRoot, 'builtin', dir, name), 'utf8'))
        value[/** @type {'role'|'blueprint'|'workflow'} */ (kind)].push(parsed)
      } catch (cause) {
        errors.push({ path, message: cause instanceof Error ? cause.message : String(cause) })
      }
    }
  }

  return { ok: true, value, errors }
}
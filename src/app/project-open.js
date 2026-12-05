/**
 * 项目定义的读写编排（F0 → F1）。
 *
 * 这三个函数**原来住在 domain/**，但它们调 `definitions.read/write`——那是 IO。
 * domain 只留纯规则（`createProject` / `validateProject` / `zoneMapOf`），
 * 读写由用例层拿着 DefinitionStore 做；这样「adapters 是唯一碰 IO 的地方」才不是一句口号。
 */

import { fail, ok } from '../kernel/result.js'
import { PROJECT_FILE, createProject, validateProject } from '../domain/project.js'

/**
 * 读项目定义。
 *
 * 三种结果，别合并：
 *  - 没文件 → `PROJECT_NOT_INITIALIZED`（正常路径，去走 F1）
 *  - 文件坏了/不合规 → `MANIFEST_INVALID`（报给人，不猜、不修好）
 *  - 读不动 → `STORE_READ_FAILED`（可重试）
 *
 * @param {import('../ports/ports.js').DefinitionStore} definitions
 * @returns {Promise<{ ok: true, value: Project } | { ok: false, error: { code: string, message: string, retryable: boolean } }>}
 */
export async function readProject(definitions) {
  let raw
  try {
    raw = await definitions.read(PROJECT_FILE)
  } catch (cause) {
    const code = /** @type {{ code?: string }} */ (cause)?.code
    if (code === 'ENOENT') {
      return fail('PROJECT_NOT_INITIALIZED', `${PROJECT_FILE} does not exist; initialise the project first (F1)`)
    }
    if (code === 'CONFIG_CORRUPT') {
      return fail('MANIFEST_INVALID', `${PROJECT_FILE} is not valid JSON: ${/** @type {Error} */ (cause).message}`)
    }
    return fail('STORE_READ_FAILED', `could not read ${PROJECT_FILE}: ${/** @type {Error} */ (cause).message}`, true)
  }

  const valid = validateProject(raw)
  if (!valid.ok) return valid
  return ok(/** @type {Project} */ (raw))
}

/**
 * 写项目定义。**原子**：要么看到旧的完整文件，要么看到新的完整文件。
 * @param {import('../ports/ports.js').DefinitionStore} definitions
 * @param {Project} project
 */
export async function writeProject(definitions, project) {
  const valid = validateProject(project)
  if (!valid.ok) return valid
  try {
    await definitions.write(PROJECT_FILE, project)
  } catch (cause) {
    return fail('STORE_WRITE_FAILED', `could not write ${PROJECT_FILE}: ${/** @type {Error} */ (cause).message}`, true)
  }
  return ok(undefined)
}

/**
 * 打开项目 = 读一次；没有就走初始化写一次（F0 → F1）。
 *
 * `created` 是给调用方看的：初始化那次要提示用户"我建了哪些 zone"，
 * 后续每次打开都不该再提示 —— 提示两次就会变成噪音。
 *
 * @param {import('../ports/ports.js').DefinitionStore} definitions
 * @param {{ projectId: string, name: string, zones?: Record<string, readonly string[]> }} seed 只在需要初始化时使用
 * @returns {Promise<{ ok: true, value: { project: Project, created: boolean } } | { ok: false, error: { code: string, message: string, retryable: boolean } }>}
 */
export async function openProject(definitions, seed) {
  const existing = await readProject(definitions)
  if (existing.ok) return ok({ project: /** @type {any} */ (existing).value, created: false })
  if (/** @type {any} */ (existing).error.code !== 'PROJECT_NOT_INITIALIZED') return existing

  const created = createProject(seed)
  if (!created.ok) return created
  const written = await writeProject(definitions, /** @type {any} */ (created).value)
  if (!written.ok) return written
  return ok({ project: /** @type {any} */ (created).value, created: true })
}
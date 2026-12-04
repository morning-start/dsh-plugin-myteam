/**
 * 项目定义文件 `project.json`（01 §3.8，F0/F1）。
 *
 * 它是**定义**，不是运行态：
 *  - 定义（`project.json` / Role / TeamDef）落文件，可以进 git、可以复制到另一个项目；
 *  - 运行态（Team / Member / Task / Command）是事件 fold 出来的投影，不落盘（D18）。
 *
 * 所以这个文件里**没有**任务、成员、进度——一旦有，角色就不能跨项目复用了。
 *
 * ## 三件 F1 必须做对的事
 *
 * 1. **没有文件 ≠ 出错**：`PROJECT_NOT_INITIALIZED` 是一条正常路径，自动化会走初始化；
 * 2. **写必须原子**：`DefinitionStore.write` 承诺走 `writeJsonAtomic`（01 §3.6），
 *    否则崩溃会留下半个 `project.json`——那是"配置莫名坏了"的经典来源；
 * 3. **zone 只放映射，不预设内容**：插件**绝不**内置 zone 名（C28）。
 *    `src/`、`design/` 只是示意，真实映射由项目和用户定。
 */

import { fail, ok } from '../kernel/result.js'
import { isValidId } from '../kernel/types.js'
import { normalizePattern } from './writeset.js'

/** 定义文件名（项目根下）。 */
export const PROJECT_FILE = 'project.json'

/** `project.json` 的当前版本。改字段就要加这个数，并写迁移。 */
export const PROJECT_SCHEMA_VERSION = 1

/**
 * 存储域名 —— 每个项目一个域，互不影响（D30 的多项目并存）。
 *
 * 用下划线而不是 `/`：域名叫 `myteam/<projectId>` 会在磁盘上变成两层目录，
 * 而宿主对域名的字符约束我们**没验过**（U-10）。下划线是探针里用过的形状
 * （`myteam_probe`），一定安全；`projectId` 是 kebab-case，不含下划线，所以不会歧义。
 *
 * @param {string} projectId
 * @returns {string}
 */
export function domainNameOf(projectId) {
  if (!isValidId(projectId)) throw new Error(`projectId must be kebab-case, got ${projectId}`)
  return `myteam_${projectId}`
}

/**
 * @typedef {{ readonly zones: Record<string, readonly string[]>, readonly revision: number }} ZoneMap
 * @typedef {{ readonly projectId: string, readonly schemaVersion: number, readonly name: string, readonly zones: ZoneMap }} Project
 */

/**
 * 新建项目时的默认 zone 映射。它不是"唯一正确答案"，只是内置三人群（需求 / 工程师 / 审查者）
 * 落地所需的最小约定：三个 zone 两两不交，所以三个人可以同时聘任。
 *
 * 老项目没有这些 zone 时，用 `/myteam_project_update` 加；角色层不校验 zone 能否解析（R1）。
 */
export const DEFAULT_ZONES = Object.freeze({
  product: Object.freeze(['docs/product/**']),
  app: Object.freeze(['src/**', 'app/**', 'frontend/**', 'backend/**']),
  tests: Object.freeze(['tests/**', 'test/**']),
})

/**
 * 造一个项目定义。zone 名与路径都由调用方给 —— 这里只做校验，**不造默认值**。
 *
 * @param {{ projectId: string, name: string, zones?: Record<string, readonly string[]> }} input
 * @returns {{ ok: true, value: Project } | { ok: false, error: { code: string, message: string, retryable: boolean } }}
 */
export function createProject(input) {
  if (!isValidId(input.projectId)) {
    return fail(
      'INVALID_PAYLOAD',
      `projectId must be kebab-case ([a-z0-9-]) because it becomes a storage domain name, got "${String(input.projectId)}"`,
    )
  }
  if (typeof input.name !== 'string' || input.name.trim() === '') {
    return fail('INVALID_PAYLOAD', 'project name must not be empty')
  }

  const zones = input.zones ?? {}
  /** @type {Record<string, string[]>} */
  const normalized = {}
  for (const [zoneName, patterns] of Object.entries(zones)) {
    const validZone = validateZone(zoneName, patterns)
    if (!validZone.ok) return validZone
    normalized[zoneName] = /** @type {any} */ (validZone).value
  }

  return ok({
    projectId: input.projectId,
    schemaVersion: PROJECT_SCHEMA_VERSION,
    name: input.name.trim(),
    zones: { zones: normalized, revision: 1 },
  })
}

/**
 * @param {string} zoneName
 * @param {readonly string[]} patterns
 * @returns {{ ok: true, value: string[] } | { ok: false, error: { code: string, message: string, retryable: boolean } }}
 */
function validateZone(zoneName, patterns) {
  if (typeof zoneName !== 'string' || zoneName.trim() === '') {
    return fail('INVALID_PAYLOAD', 'zone names must not be empty (Z1)')
  }
  if (!Array.isArray(patterns) || patterns.length === 0) {
    return fail('INVALID_PAYLOAD', `zone "${zoneName}" must list at least one path pattern (Z1)`)
  }
  /** @type {string[]} */
  const out = []
  for (const pattern of patterns) {
    const normalized = normalizePattern(pattern)
    if (!normalized) {
      return fail(
        'INVALID_PAYLOAD',
        `zone "${zoneName}" has a pattern that is not a project-relative path: ${String(pattern)} (Z2)`,
      )
    }
    out.push(normalized)
  }
  return ok([...new Set(out)].sort())
}

/**
 * 校验一个已存在的 `project.json`（读的时候、以及导入包的时候都用它）。
 *
 * 与 `createProject` 分开：创建是"从零造"，校验是"判读别人的东西"。
 * 合起来会让校验偷偷把值改好——那就不是校验了。
 *
 * @param {unknown} value
 * @returns {{ ok: true } | { ok: false, error: { code: string, message: string, retryable: boolean } }}
 */
export function validateProject(value) {
  if (typeof value !== 'object' || value === null) {
    return fail('MANIFEST_INVALID', 'project.json must be a JSON object')
  }
  const candidate = /** @type {Record<string, any>} */ (value)

  if (!isValidId(candidate.projectId)) {
    return fail('MANIFEST_INVALID', `project.json has an invalid projectId: ${String(candidate.projectId)}`)
  }
  if (typeof candidate.name !== 'string' || candidate.name.trim() === '') {
    return fail('MANIFEST_INVALID', 'project.json has an empty name')
  }
  if (!Number.isInteger(candidate.schemaVersion) || candidate.schemaVersion < 1) {
    return fail('MANIFEST_INVALID', `project.json has an invalid schemaVersion: ${String(candidate.schemaVersion)}`)
  }
  if (candidate.schemaVersion > PROJECT_SCHEMA_VERSION) {
    // 我们比写它的版本旧。猜不了，也不许悄悄降级读。
    return fail(
      'MANIFEST_INVALID',
      `project.json is schemaVersion ${candidate.schemaVersion} but this build understands ${PROJECT_SCHEMA_VERSION}; upgrade the plugin instead of guessing`,
    )
  }

  const zones = candidate.zones
  if (typeof zones !== 'object' || zones === null || typeof zones.zones !== 'object' || zones.zones === null) {
    return fail('MANIFEST_INVALID', 'project.json must carry a zone map: { zones: { name: [patterns] }, revision }')
  }
  if (!Number.isInteger(zones.revision) || zones.revision < 1) {
    return fail('MANIFEST_INVALID', `zone map revision must be an integer >= 1, got ${String(zones.revision)}`)
  }
  for (const [zoneName, patterns] of Object.entries(zones.zones)) {
    const result = validateZone(zoneName, /** @type {any} */ (patterns))
    if (!result.ok) return fail('MANIFEST_INVALID', result.error.message)
  }

  return { ok: true }
}

/**
 * 取 zone 映射 —— `writeset.resolveWriteSet` 的第二个参数就是它。
 * @param {Project} project
 * @returns {ZoneMap}
 */
export function zoneMapOf(project) {
  return project.zones
}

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
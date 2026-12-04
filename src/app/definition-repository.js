/**
 * 通用"文件型定义"仓库：蓝图与工作流共用（契约 06 §二）。
 *
 * 三件事，和 `app/role-store.js` 保持同一套口径：
 * - `list()`：列出目录下的 id（临时文件、坏名字挡掉）；
 * - `read(id)`：读 + **校验**；坏文件如实报错，不猜（"不猜"是 §4 的最后一行）；
 * - `write(value)`：**先算 contentHash，再校验，再原子写**。
 *   顺序是刻意的——契约 05 踩过：`RoleRepository.write()` 先校验后盖章，
 *   于是调用方漏算 hash 就得到一句 `meta.contentHash must be a sha256:<hex> string`。
 *
 * 这里没有 `update`：改定义要"version + 1 + 追加历史"，那是下一批（编辑命令）的事，
 * 到时候按 `domain/role.js` 的 `updateRole` 同样的形状加，不在这里预埋半截逻辑。
 */

import { fail, ok } from '../kernel/result.js'

const ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/**
 * @param {{
 *   definitions: import('../ports/ports.js').DefinitionStore,
 *   dir: string,
 *   validate: (value: unknown) => { ok: true } | { ok: false, error: { code: string, message: string, retryable: boolean } },
 *   hashOf: (value: any) => string,
 *   label: string,
 * }} spec
 */
export function createDefinitionRepository(spec) {
  const { definitions, dir, validate, hashOf, label } = spec

  /** @param {string} id */
  function pathOf(id) {
    if (typeof id !== 'string' || !ID_PATTERN.test(id)) {
      throw new Error(`${label} id must be kebab-case ([a-z0-9-]), got ${String(id)}`)
    }
    return `${dir}/${id}.json`
  }

  return {
    /** @returns {Promise<{ ok: true, value: string[] } | { ok: false, error: any }>} */
    async list() {
      let names
      try {
        names = await definitions.list(dir)
      } catch (cause) {
        return fail('STORE_READ_FAILED', `could not list ${dir}/: ${cause instanceof Error ? cause.message : String(cause)}`, true)
      }
      const ids = names
        .filter((name) => name.endsWith('.json'))
        .map((name) => name.slice(0, -'.json'.length))
        .filter((id) => ID_PATTERN.test(id))
        .sort()
      return ok(ids)
    },

    /**
     * @param {string} id
     * @returns {Promise<{ ok: true, value: any } | { ok: false, error: any }>}
     */
    async read(id) {
      let path
      try {
        path = pathOf(id)
      } catch (cause) {
        return fail('INVALID_PAYLOAD', cause instanceof Error ? cause.message : String(cause))
      }
      let raw
      try {
        raw = await definitions.read(path)
      } catch (cause) {
        const code = /** @type {any} */ (cause)?.code
        return fail(
          code === 'ENOENT' ? 'NOT_FOUND' : 'STORE_READ_FAILED',
          code === 'ENOENT' ? `${path} does not exist` : `could not read ${path}: ${cause instanceof Error ? cause.message : String(cause)}`,
          code !== 'ENOENT',
        )
      }
      const valid = validate(raw)
      if (!valid.ok) return fail(valid.error.code, `${path} is not a valid ${label} definition: ${valid.error.message}`)
      return ok(raw)
    },

    /**
     * 写一份定义：先算 hash 再校验（顺序见文件头）。
     * @param {any} value
     * @returns {Promise<{ ok: true, value: any } | { ok: false, error: any }>}
     */
    async write(value) {
      const stamped = {
        ...value,
        meta: { ...(value?.meta ?? {}), contentHash: hashOf(value) },
      }
      const valid = validate(stamped)
      if (!valid.ok) return fail(valid.error.code, valid.error.message)
      let path
      try {
        path = pathOf(stamped.id)
      } catch (cause) {
        return fail('INVALID_PAYLOAD', cause instanceof Error ? cause.message : String(cause))
      }
      try {
        await definitions.write(path, stamped)
      } catch (cause) {
        return fail('STORE_WRITE_FAILED', `could not write ${path}: ${cause instanceof Error ? cause.message : String(cause)}`, true)
      }
      return ok(stamped)
    },
  }
}
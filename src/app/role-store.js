/**
 * 角色仓储（F2/F3/F4）—— 唯一碰文件的角色代码。
 *
 * 分成 `role.js`（纯）+ 本文件（IO）不是洁癖：批 2 的验收是"角色能被第二个项目复制"，
 * 而这件事只要有一行代码偷偷读了本项目的 zone 映射就做不到。把 IO 全关在这里，
 * 纯函数那边就能靠单测证明"它根本不知道项目存在"。
 *
 * 用工厂而不是散落的函数：角色这条链上"读了再写"的组合很多（复制、归档、改），
 * 每个组合都要先 `definitions` 再路径再错误映射——散着写一定会有人漏掉一步。
 */

import { ROLES_DIR, TEAMS_DIR, definitionPath } from '../kernel/paths.js'
import { fail, ok } from '../kernel/result.js'
import {
  ROLE_HISTORY_LIMIT,
  archiveRole,
  assertDeletable,
  contentHashOf,
  copyFromRole,
  createRole,
  updateRole,
  validateRole,
} from '../domain/role.js'

/**
 * @param {import('../ports/ports.js').DefinitionStore} definitions
 */
export function createRoleRepository(definitions) {
  /**
   * 把一个宿主/文件层的异常翻成契约码。
   *
   * `MANIFEST_INVALID` 与 `INVALID_PAYLOAD` 的界线：**磁盘上的东西不合规**是前者，
   * **调用方传进来的东西不合规**是后者。两者混用，用户就分不清"我写错了"和"文件被人改了"。
   *
   * @param {unknown} cause
   * @param {string} what
   * @returns {{ ok: false, error: { code: string, message: string, retryable: boolean } }}
   */
  function readFailure(cause, what) {
    const code = /** @type {{ code?: string }} */ (cause)?.code
    if (code === 'ENOENT') return fail('NOT_FOUND', `${what} does not exist`)
    if (code === 'CONFIG_CORRUPT') {
      return fail('MANIFEST_INVALID', `${what} is not valid JSON: ${/** @type {Error} */ (cause).message}`)
    }
    return fail('STORE_READ_FAILED', `could not read ${what}: ${/** @type {Error} */ (cause).message}`, true)
  }

  return {
    /**
     * 列出所有角色 id。
     *
     * 文件名不合规的一律不出现：它本来就不可寻址（拼路径时会先被 id 校验挡住），
     * 列出来只会让面板显示一个点开就报错的行。
     * @returns {Promise<{ ok: true, value: string[] } | { ok: false, error: { code: string, message: string, retryable: boolean } }>}
     */
    async list() {
      let names
      try {
        names = await definitions.list(ROLES_DIR)
      } catch (cause) {
        return fail('STORE_READ_FAILED', `could not list ${ROLES_DIR}/: ${/** @type {Error} */ (cause).message}`, true)
      }
      const ids = names
        .filter((name) => name.endsWith('.json'))
        .map((name) => name.slice(0, -'.json'.length))
        .filter((id) => {
          try {
            definitionPath(ROLES_DIR, id)
            return true
          } catch {
            return false
          }
        })
        .sort()
      return ok(ids)
    },

    /**
     * 读一个角色。
     *
     * 读的时候**不**校验 hash：文件是定义的真源，可能被手工编辑过。
     * 判断内容请一律用 `contentHashOf(role)`，不要读 `meta.contentHash`。
     * @param {string} id
     * @returns {Promise<{ ok: true, value: import('../domain/role.js').RoleDefinition } | { ok: false, error: { code: string, message: string, retryable: boolean } }>}
     */
    async read(id) {
      let path
      try {
        path = definitionPath(ROLES_DIR, id)
      } catch (cause) {
        return fail('INVALID_PAYLOAD', /** @type {Error} */ (cause).message)
      }

      let raw
      try {
        raw = await definitions.read(path)
      } catch (cause) {
        return readFailure(cause, path)
      }

      const valid = validateRole(raw)
      if (!valid.ok) {
        // 磁盘上的定义不合规 = MANIFEST_INVALID，不是"你参数传错了"
        return fail('MANIFEST_INVALID', `${path} is not a valid role definition: ${valid.error.message}`)
      }
      return ok(/** @type {any} */ (raw))
    },

    /**
     * 写一个角色（新建或覆盖）。写之前把 hash 盖成**算出来的**那一份，
     * 所以磁盘上的缓存值永远不会和内容分家。
     * @param {import('../domain/role.js').RoleDefinition} role
     */
    async write(role) {
      const valid = validateRole(role)
      if (!valid.ok) return valid

      const stamped = {
        ...role,
        meta: {
          ...role.meta,
          contentHash: contentHashOf(role),
          history: role.meta.history.slice(-ROLE_HISTORY_LIMIT),
        },
      }

      let path
      try {
        path = definitionPath(ROLES_DIR, stamped.id)
      } catch (cause) {
        return fail('INVALID_PAYLOAD', /** @type {Error} */ (cause).message)
      }
      try {
        await definitions.write(path, stamped)
      } catch (cause) {
        return fail('STORE_WRITE_FAILED', `could not write ${path}: ${/** @type {Error} */ (cause).message}`, true)
      }
      return ok(stamped)
    },

    /**
     * 建一个角色并落盘（F2）。
     * @param {Parameters<typeof createRole>[0]} input
     */
    async create(input) {
      const created = createRole(input)
      if (!created.ok) return created
      const saved = await this.write(/** @type {any} */ (created).value)
      if (!saved.ok) return saved
      return ok({ role: /** @type {any} */ (saved).value, created: true })
    },

    /**
     * 改一个角色并落盘（F3）。内容没变就不写文件——避免把 mtime 搅乱、把历史灌满噪音。
     * @param {string} id
     * @param {Parameters<typeof updateRole>[1]} patch
     * @param {{ at: number, actor: string, summary: string }} change
     */
    async update(id, patch, change) {
      const loaded = await this.read(id)
      if (!loaded.ok) return loaded

      const updated = updateRole(/** @type {any} */ (loaded).value, patch, change)
      if (!updated.ok) return updated
      if (!/** @type {any} */ (updated).value.changed) {
        return ok({ role: /** @type {any} */ (updated).value.value, changed: false })
      }

      const saved = await this.write(/** @type {any} */ (updated).value.value)
      if (!saved.ok) return saved
      return ok({ role: /** @type {any} */ (saved).value, changed: true })
    },

    /**
     * 读全部 TeamDef，只为了让引用计数有数据。
     *
     * 一个队形文件读不出来就**整批失败**：引用计数不可靠时删角色，
     * 可能删掉一个还被队形挂着的角色。宁可拒绝，不可猜。
     * @returns {Promise<{ ok: true, value: { id: string, slots: { roleId: string, count?: number }[] }[] } | { ok: false, error: { code: string, message: string, retryable: boolean } }>}
     */
    async readTeamDefinitions() {
      let names
      try {
        names = await definitions.list(TEAMS_DIR)
      } catch (cause) {
        return fail('STORE_READ_FAILED', `could not list ${TEAMS_DIR}/: ${/** @type {Error} */ (cause).message}`, true)
      }

      /** @type {{ id: string, slots: { roleId: string, count?: number }[] }[]} */
      const teamDefs = []
      for (const name of names.filter((entry) => entry.endsWith('.json'))) {
        const path = `${TEAMS_DIR}/${name}`
        let raw
        try {
          raw = await definitions.read(path)
        } catch (cause) {
          const failure = readFailure(cause, path)
          return fail(
            failure.error.code,
            `${path} could not be read, so role usage cannot be counted: ${failure.error.message}`,
            failure.error.retryable,
          )
        }
        const slots = /** @type {{ slots?: unknown }} */ (raw)?.slots
        if (!Array.isArray(slots)) {
          return fail('MANIFEST_INVALID', `${path} has no slots array, so role usage cannot be counted`)
        }
        teamDefs.push({
          id: String(/** @type {{ id?: unknown }} */ (raw)?.id ?? name.slice(0, -'.json'.length)),
          slots: /** @type {any} */ (slots),
        })
      }
      return ok(teamDefs)
    },

    /**
     * 硬删除（R5）。被队形引用就 `ROLE_IN_USE`，message 里点名是哪个队形。
     * @param {string} id
     */
    async remove(id) {
      const existing = await this.read(id)
      if (!existing.ok) return existing

      const teamDefs = await this.readTeamDefinitions()
      if (!teamDefs.ok) return teamDefs

      const deletable = assertDeletable(id, /** @type {any} */ (teamDefs).value)
      if (!deletable.ok) return deletable

      let path
      try {
        path = definitionPath(ROLES_DIR, id)
      } catch (cause) {
        return fail('INVALID_PAYLOAD', /** @type {Error} */ (cause).message)
      }
      let removed
      try {
        removed = await definitions.remove(path)
      } catch (cause) {
        return fail('STORE_WRITE_FAILED', `could not remove ${path}: ${/** @type {Error} */ (cause).message}`, true)
      }
      if (!removed) return fail('NOT_FOUND', `${path} disappeared between read and remove`)
      return ok(undefined)
    },

    /**
     * 软归档（R5 允许的那条路）。被引用也能做。
     * @param {string} id
     * @param {{ at: number }} change
     */
    async archive(id, change) {
      const loaded = await this.read(id)
      if (!loaded.ok) return loaded
      const archived = archiveRole(/** @type {any} */ (loaded).value, change)
      if (!archived.ok) return archived
      const saved = await this.write(/** @type {any} */ (archived).value)
      if (!saved.ok) return saved
      return ok(/** @type {any} */ (saved).value)
    },

    /**
     * 把一个角色搬进本库（F4 / R6）。
     *
     * 源头**由调用方读好递进来**，而不是给一个 id 让我们去本库找——
     * F4 要的正是"从全局库复制到项目库"，那是两个库。让仓储自己去读，
     * 就得让它知道"别处的库长什么样"，而那是用例层的知识。
     *
     * **不检查 zone 能不能解析**：那是聘任时的事。这里查了，角色就跨不了项目，
     * 而"跨项目复用"是这个产品的立身之本。
     * @param {import('../domain/role.js').RoleDefinition} source 已读好的源定义
     * @param {{ id: string, scope: 'global' | 'project', at: number }} target
     */
    async copy(source, target) {
      const existing = await this.read(target.id)
      if (existing.ok) {
        return fail(
          'ALREADY_EXISTS',
          `role "${target.id}" already exists; pick another id or update it (copying over it would erase its history)`,
        )
      }
      if (/** @type {any} */ (existing).error.code !== 'NOT_FOUND') return existing

      const copied = copyFromRole(source, target)
      if (!copied.ok) return copied

      const saved = await this.write(/** @type {any} */ (copied).value)
      if (!saved.ok) return saved
      return ok({ role: /** @type {any} */ (saved).value, from: source.id })
    },
  }
}
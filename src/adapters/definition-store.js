/**
 * P2 `DefinitionStore` 的真实现 —— 盖在文件系统上。
 *
 * 定义（`project.json` / `roles/` / `teams/`）是**真源**：它们进 git、被复制到别的项目、
 * 被人手工打开看。所以这一层的唯一要务是：
 *
 *  - **写必须原子**：走 `writeJsonAtomic`（写 `.tmp` → fsync → rename），
 *    否则面板正在读 `roles/code-front.json` 时会读到半个 JSON，表现为"配置莫名坏了"；
 *  - **路径不许逃逸**：`DefinitionStore` 只保证"写原子"，不保证"不写到项目外面"，
 *    所以 `..` 在这里挡；
 *  - **读不修数据**：坏 JSON 抛 `CONFIG_CORRUPT`，交给上层报 `MANIFEST_INVALID`。
 *    悄悄修好是最坏的一种"友好"。
 *
 * 运行态不在这里：事件走 `adapters/event-store.js`（D17 运行态不进项目目录）。
 */

import { promises as fs } from 'node:fs'
import { resolve, sep } from 'node:path'

import { listJsonFiles, readJson, writeJsonAtomic } from './atomic.js'

/**
 * 把相对路径解析到根目录下，并确认结果仍在根目录里。
 *
 * 为什么不用 `path.normalize` 判：`a/../../b` 归一化之后看不出想不想逃逸，
 * 只有**解析成绝对路径再比前缀**才是真判断。
 *
 * @param {string} root
 * @param {string} relPath
 * @returns {string}
 */
export function resolveInside(root, relPath) {
  if (typeof relPath !== 'string' || relPath.trim() === '') {
    throw Object.assign(new Error('definition path must be a non-empty string'), { code: 'INVALID_PAYLOAD' })
  }
  if (/^[a-zA-Z]:/.test(relPath) || relPath.startsWith('/') || relPath.startsWith('\\')) {
    throw Object.assign(new Error(`definition path must be relative, got ${relPath}`), { code: 'INVALID_PAYLOAD' })
  }

  const base = resolve(root)
  const target = resolve(base, relPath)
  if (target !== base && !target.startsWith(`${base}${sep}`)) {
    throw Object.assign(new Error(`definition path escapes the project directory: ${relPath}`), {
      code: 'INVALID_PAYLOAD',
    })
  }
  return target
}

/**
 * 造一个定义存储，根目录 = 项目的 `.dsh-myteam/`（或全局的 `myteam/`）。
 *
 * 所有方法都用相对路径，与宿主的 `DefinitionStore` 端口一致；
 * 端口之外的宿主细节（`fs`、`rename`、`fsync`）一步也不许越出去（06 B1）。
 *
 * @param {string} rootDir
 * @returns {import('../ports/ports.js').DefinitionStore}
 */
export function createDefinitionStore(rootDir) {
  return {
    /** @param {string} relPath */
    async read(relPath) {
      return readJson(resolveInside(rootDir, relPath))
    },

    /** @param {string} relDir */
    async list(relDir) {
      const dir = relDir === '' || relDir === '.' ? resolve(rootDir) : resolveInside(rootDir, relDir)
      return listJsonFiles(dir)
    },

    /** @param {string} relPath @param {unknown} value */
    async write(relPath, value) {
      await writeJsonAtomic(resolveInside(rootDir, relPath), value)
    },

    /**
     * @param {string} relPath
     * @returns {Promise<boolean>} 真的删掉了才是 true —— "没这个文件"不算成功
     */
    async remove(relPath) {
      const target = resolveInside(rootDir, relPath)
      try {
        await fs.rm(target)
        return true
      } catch (error) {
        if (/** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT') return false
        throw error
      }
    },
  }
}
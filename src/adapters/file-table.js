/**
 * 文件版 KV 表：一个 key 一个 JSON 文件，目录由调用方给。
 *
 * ## 为什么需要它
 *
 * 宿主的 `storageDomain` 落在 **profile** 下（`storages/...`），是全进程共享的；
 * 但团队 / 任务 / 审计是**项目级**内容，必须跟着工作区走。这个表把项目级数据
 * 落到工作区自己的 `.myteam/` 里，一个工作区一份，互不可见。
 *
 * ## 复用事件存储的硬事实
 *
 * `EventStore` 只依赖表的三件事：`put` / `keys` / `get`（外加 `remove`）。
 * 写入仍然走 `atomic` 的 temp + rename（同目录 rename 在本地盘上原子），
 * 所以"一条事件 = 一次写"这条（C3/D18）不因为换了存储就失效。
 */

import { randomUUID } from 'node:crypto'
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

/** 文件名安全化：事件 key 已由 `events.createEvent` 保证是 `^[a-zA-Z0-9_-]+$`。 */
function fileOf(key) {
  return `${key}.json`
}

/**
 * @param {string} dir
 * @returns {{ put: (key: string, value: unknown) => Promise<void>, get: (key: string) => Promise<unknown>, keys: () => Promise<string[]>, remove: (key: string) => Promise<void> }}
 */
export function createFileTable(dir) {
  return {
    async put(key, value) {
      await mkdir(dir, { recursive: true })
      const target = join(dir, fileOf(key))
      const tmp = join(dir, `.${key}.${randomUUID()}.tmp`)
      try {
        await writeFile(tmp, JSON.stringify(value, null, 2), 'utf8')
        await rename(tmp, target)
      } catch (cause) {
        await rm(tmp, { force: true }).catch(() => {})
        throw cause
      }
    },

    async get(key) {
      try {
        return JSON.parse(await readFile(join(dir, fileOf(key)), 'utf8'))
      } catch (cause) {
        if (/** @type {{ code?: string }} */ (cause)?.code === 'ENOENT') return undefined
        throw cause
      }
    },

    async keys() {
      try {
        const names = await readdir(dir)
        return names.filter((name) => name.endsWith('.json')).map((name) => name.slice(0, -'.json'.length))
      } catch (cause) {
        if (/** @type {{ code?: string }} */ (cause)?.code === 'ENOENT') return []
        throw cause
      }
    },

    async remove(key) {
      await rm(join(dir, fileOf(key)), { force: true })
    },
  }
}
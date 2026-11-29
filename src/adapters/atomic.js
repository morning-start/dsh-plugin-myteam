/**
 * 写完整性原语（01 §3.6）—— 定义文件那一半。
 *
 * 运行态那一半不在这里：一次业务动作 = 一条事件 = 一次 `runtime.put`，
 * 宿主自己的域写入已经过 .tmp 再改名（08 F2 实测），我们不再叠一层。
 *
 * 为什么必须原子：面板或另一个 agent 随时可能在读 `roles/code-front.json`。
 * 直接覆写会有那么一瞬间文件是半截的，读出来就是"配置莫名坏了"。
 * 唯一稳的做法是**写临时文件 → 改名**：改名是目录项替换，读者要么看全旧的，要么看全新的。
 *
 * 纪律：
 *  - 本文件只碰文件系统，不认识 Zone / Role / 事件；上层拿到的是解析好的 JSON。
 *  - 临时文件名用宿主观测到的形状 `.{uuid}.tmp`（01 §3.6 规则 6），
 *    这样"忽略残留"只有一条正则，事件库和定义目录共用。
 *  - 目录 fsync 在 Windows 上会 EPERM/EISDIR —— 吞掉，那不是写失败。
 */

import { randomUUID } from 'node:crypto'
import { promises as fs } from 'node:fs'
import { basename, dirname, join } from 'node:path'

/**
 * 残留临时文件的形状。故意只认这一种：认多了就会把用户的真实文件当成垃圾删掉。
 * @type {RegExp}
 */
export const TMP_PATTERN = /^\.[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.tmp$/

/** @param {string} name */
export function isTmpName(name) {
  return TMP_PATTERN.test(name)
}

/** 改名的可重试错误：Windows 上被杀毒/索引短暂占用时会冒这几个。 */
const RENAME_RETRY_CODES = new Set(['EPERM', 'EACCES', 'EBUSY'])
const RENAME_ATTEMPTS = 4

/** @param {number} ms */
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * 原子写一个 JSON 文件。
 *
 * 失败语义：抛错，且**旧文件保持不变**（因为改名还没发生）。
 * 调用方要么看到了新内容，要么看到的还是旧内容，不会看到半截。
 *
 * @param {string} path
 * @param {unknown} value
 * @param {{ indent?: number }} [options]
 * @returns {Promise<void>}
 */
export async function writeJsonAtomic(path, value, options = {}) {
  const indent = options.indent ?? 2
  const text = `${JSON.stringify(value, null, indent)}\n`
  await writeTextAtomic(path, text)
}

/**
 * 原子写一段文本。JSON 之外的用途（图标、导出包里的 README）走这里。
 * @param {string} path
 * @param {string} text
 * @returns {Promise<void>}
 */
export async function writeTextAtomic(path, text) {
  const dir = dirname(path)
  await fs.mkdir(dir, { recursive: true })

  const tmp = join(dir, `.${randomUUID()}.tmp`)
  let handle
  try {
    handle = await fs.open(tmp, 'wx')
    await handle.writeFile(text, 'utf8')
    // 先落盘再改名：否则断电后可能改出一个空文件。代价是一次 fsync，值得。
    await handle.sync()
  } finally {
    if (handle) await handle.close()
  }

  await renameWithRetry(tmp, path)
  await syncDir(dir)
}

/**
 * @param {string} from
 * @param {string} to
 */
async function renameWithRetry(from, to) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      await fs.rename(from, to)
      return
    } catch (error) {
      const code = /** @type {NodeJS.ErrnoException} */ (error).code
      if (attempt >= RENAME_ATTEMPTS || !RENAME_RETRY_CODES.has(code ?? '')) {
        await fs.rm(from, { force: true }).catch(() => {})
        throw error
      }
      await sleep(attempt * 10)
    }
  }
}

/**
 * 目录 fsync —— 让"改名"本身也落盘。
 * Windows 上目录不能 fsync（EPERM / EISDIR / EINVAL），这些都必须吞掉。
 * @param {string} dir
 */
async function syncDir(dir) {
  let handle
  try {
    handle = await fs.open(dir, 'r')
    await handle.sync()
  } catch {
    // 故意为空：目录 fsync 是锦上添花，不是正确性前提。
  } finally {
    if (handle) await handle.close().catch(() => {})
  }
}

/**
 * 读一个 JSON 文件。坏 JSON 抛带 code 的错（C8：坏配置不许静默修好）。
 * 文件不存在的 code 是 ENOENT，由调用方决定那是"没配置"还是"配错了"。
 *
 * @param {string} path
 * @returns {Promise<unknown>}
 */
export async function readJson(path) {
  const text = await fs.readFile(path, 'utf8')
  try {
    return JSON.parse(text)
  } catch (cause) {
    const error = new Error(`invalid JSON in ${basename(path)}: ${/** @type {Error} */ (cause).message}`)
    // @ts-expect-error 给错误挂 code 是本项目的约定（contracts/02）
    error.code = 'CONFIG_CORRUPT'
    error.cause = cause
    throw error
  }
}

/**
 * 列出目录里的残留临时文件（不含路径）。
 * @param {string} dir
 * @returns {Promise<string[]>}
 */
export async function listTmpFiles(dir) {
  let names
  try {
    names = await fs.readdir(dir)
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT') return []
    throw error
  }
  return names.filter(isTmpName)
}

/**
 * 清掉残留临时文件。open 时顺手调一次（01 §3.6 规则 6）。
 *
 * 只删符合 TMP_PATTERN 的名字——**绝不做"清空这个目录"这种事**。
 *
 * @param {string} dir
 * @returns {Promise<number>} 删了几个
 */
export async function cleanupTmpFiles(dir) {
  const names = await listTmpFiles(dir)
  let removed = 0
  for (const name of names) {
    try {
      await fs.rm(join(dir, name), { force: true })
      removed += 1
    } catch {
      // 删不掉不算错：可能是别的进程正在写它，也可能是权限问题。
      // 残留文件名永远不会被 readJson 或 list 命中，所以留着无害。
    }
  }
  return removed
}

/**
 * 列出目录里的 JSON 文件名（不含路径，已排序）。
 * 残留临时文件不会被命中（后缀是 .tmp），坏文件由调用方 readJson 时暴露。
 *
 * @param {string} dir
 * @returns {Promise<string[]>}
 */
export async function listJsonFiles(dir) {
  let names
  try {
    names = await fs.readdir(dir)
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT') return []
    throw error
  }
  return names.filter((name) => name.endsWith('.json') && !isTmpName(name)).sort()
}
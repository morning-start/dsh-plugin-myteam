/**
 * id 与时钟的小实现（D 层底座，无 IO、**无 import**）。
 *
 * ## id 必须落在 `ID_PATTERN` 里
 *
 * `src/kernel/types.js` 规定实体 id 是 `/^[a-z0-9]+(-[a-z0-9]+)*$/`（小写、连字符分段）。
 * 这条不是审美：**id 会变成文件名和存储 key**（角色 `roles/<id>.json`、事件 key `${kind}__${id}__${rev}`），
 * 大写、空格、点、斜杠都过不了宿主的 key 校验（08 F1 实测 `/^[a-zA-Z0-9_-]+$/`）。
 *
 * 所以这里用 UUID 的第一段当随机后缀：`command-3-9f2c1a4b`。
 * 前一段是自增计数（同一进程内可读、可排序），后一段是随机的（跨进程不撞）。
 *
 * ## 为什么用 `globalThis.crypto` 而不是 `import 'node:crypto'`
 *
 * 门禁 `arch:layers` 不让 `kernel` 层 import `crypto`（它是零依赖底座）。
 * Node 19+ 的 `globalThis.crypto` 是标准 Web Crypto，不需要 import，功能一样。
 * **不用 `Math.random()`**：那不是密码学随机，"跨进程不撞"就不能只靠计数保证。
 */

/**
 * @param {{ prefix?: string }} [options]
 */
export function createIds(options = {}) {
  const prefix = options.prefix ?? ''
  let counter = 0

  return {
    /**
     * @param {string} kind 实体种类：`team` / `member` / `task` / `command` / `evidence` …
     * @returns {string}
     */
    next(kind) {
      counter += 1
      // UUID 的第一段：8 位十六进制，天然小写、无连字符
      const salt = globalThis.crypto.randomUUID().slice(0, 8)
      return `${kind}-${prefix}${counter}-${salt}`
    },
  }
}

/** 真实时钟。测试用 `test/fakes/ports.js` 的 `FrozenClock`。 */
export function createClock() {
  return { now: () => Date.now() }
}
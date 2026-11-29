/**
 * 宿主存储的替身 —— 按 08 探针**实测到**的行为写，不是按想象写。
 *
 * 它复刻的四条实测事实：
 *  1. key 必须 `/^[a-zA-Z0-9_-]+$/`，否则**抛错**（F1 原文照抄）；
 *  2. 同一个 key 再写一次是 last-wins，`size` 不变（08 §1）；
 *  3. 崩溃会在表目录里留下 `.{uuid}.tmp`，`keys()` 会看见它（U-5）；
 *  4. 同一个域名第二次 `open` 报 `domain 'x' is already open`（08 §1 单开）。
 *
 * 用法：在用例里替代 `ctx.storageDomain`，让真适配器（src/adapters/event-store.js）
 * 在没有宿主的情况下被完整测到。**替身只模仿行为，不模仿实现**——
 * 所以它对"适配器有没有越界依赖宿主细节"毫无帮助，那一半只能靠沙盒。
 */

/** 08 F1 的原文正则。 */
export const PATH_SAFE = /^[a-zA-Z0-9_-]+$/

/** 崩溃残留的形状。 */
let artifactSeq = 0

/** @returns {string} */
export function makeArtifactName() {
  artifactSeq += 1
  const hex = artifactSeq.toString(16).padStart(12, '0')
  return `.3f2a9c1e-0b7d-4a51-9c1a-${hex}.tmp`
}

export class MemoryKvTable {
  /** @type {Map<string, { version: number, record: unknown }>} */
  #records = new Map()
  /** @type {Set<string>} 崩溃残留的临时文件（keys() 看得见，get() 拿不到） */
  #artifacts = new Set()

  /** 写成功了几次 —— 用来断言"一个动作只有一次写"（C3） */
  writes = 0
  /** 下一次 put 抛这个错（用完即清），模拟写到一半崩 */
  /** @type {Error | null} */
  failNextWrite = null
  /** 让 scanAll 期间发生的事可观察 */
  /** @type {string[]} */
  reads = []

  /** @param {string} key */
  async get(key) {
    this.reads.push(key)
    return this.#records.get(key)?.record
  }

  /** @param {string} key @param {unknown} value */
  async put(key, value) {
    if (!PATH_SAFE.test(key)) {
      // 原文照抄宿主的报错，防止我们把"自己挡住的"误当成"宿主接受的"
      throw new Error(`per-record key '${key}' is not path-safe (must match /^[a-zA-Z0-9_-]+$/)`)
    }
    if (this.failNextWrite) {
      const error = this.failNextWrite
      this.failNextWrite = null
      // 真实宿主会先写 tmp 再改名；这里留下残留，模拟"改名之前就崩了"
      this.#artifacts.add(makeArtifactName())
      throw error
    }
    this.writes += 1
    this.#records.set(key, { version: 1, record: structuredClone(value) })
  }

  async keys() {
    return [...this.#records.keys(), ...this.#artifacts]
  }

  /** @param {string} key */
  async remove(key) {
    this.#artifacts.delete(key)
    return this.#records.delete(key)
  }

  get size() {
    return this.#records.size
  }

  /** @param {string} key */
  has(key) {
    return this.#records.has(key)
  }

  /** 塞一条"绕过适配器写进去的"坏记录，模拟历史遗留或手改文件。 */
  /** @param {string} key @param {unknown} value */
  seed(key, value) {
    this.#records.set(key, { version: 1, record: value })
    return this
  }

  /** 塞一个崩溃残留。 */
  seedArtifact(name = makeArtifactName()) {
    this.#artifacts.add(name)
    return this
  }

  /** @returns {string[]} */
  artifactNames() {
    return [...this.#artifacts]
  }
}

export class MemoryStorageDomain {
  /** @type {Set<string>} */
  #open = new Set()
  /** @type {MemoryKvTable} */
  kv = new MemoryKvTable()
  /** 最近一次 open 的 spec，用来断言规格本身 */
  /** @type {object | null} */
  lastSpec = null

  /** @param {object} spec */
  async open(spec) {
    const name = /** @type {{ name: string }} */ (spec).name
    if (this.#open.has(name)) {
      throw new Error(`domain '${name}' is already open`)
    }

    // 像真宿主一样读 spec.tables：**对象映射**，每个表一个 { valueSchema }。
    // 传数组会被当成 Map 迭代，于是"表名"变成下标 '0' —— 真宿主就是这么报的：
    //   invalid table name '0' in unit '<domain>'
    // 替身在这里宽容一点，就等于把这条错推迟到真机上（08 §4.4 记着那次翻车）。
    const tables = /** @type {any} */ (spec).tables
    if (tables === null || typeof tables !== 'object' || Array.isArray(tables)) {
      const first = Array.isArray(tables) ? '0' : '0'
      throw new Error(`invalid table name '${first}' in unit '${name}'`)
    }
    for (const [tableName, tableSpec] of Object.entries(tables)) {
      if (!tableSpec || typeof tableSpec !== 'object' || !('valueSchema' in tableSpec)) {
        throw new Error(`invalid table spec '${tableName}' in unit '${name}'`)
      }
    }

    this.#open.add(name)
    this.lastSpec = spec
    const kv = this.kv
    const openNames = this.#open
    return {
      /** @param {string} tableName */
      table: (tableName) => (Object.prototype.hasOwnProperty.call(tables, tableName) ? kv : undefined),
      // 真宿主的域句柄有 close()：08 §1 验过「close 后重新 open，值仍在」。
      // 句柄不带 close，就等于"单开槽位永远不释放"，第二个实例只能只读。
      close: async () => {
        openNames.delete(name)
      },
    }
  }

  /** 宿主域在测试里的替身。 */
  async close() {
    this.#open.clear()
  }

  /** 只放开某一个名字（不该在真代码里用到，是测试工具）。 */
  /** @param {string} name */
  forceClose(name) {
    this.#open.delete(name)
  }

  /** @param {string} name */
  isOpen(name) {
    return this.#open.has(name)
  }
}
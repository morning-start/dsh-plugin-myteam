/**
 * 宿主服务的**假实现**，形状照 08 §4.2/§4.3 的实测结果写。
 *
 * 这个文件的价值不在"又一个替身"，在于它记下了**宿主的真实形状**：
 * 以后有人改了适配器去"顺手适配一下"，先得把这里的形状改掉——那就得先去看 08 的实测。
 * 形状是：`get(id).seq` 是数字属性、`summary(id, seq)` 一次只答一个 seq、没变更返回 undefined。
 */

/** P10 的假：`sessions.list()` / `sessions.get()`，`seq` 是数字属性 */
export class FakeHostSessions {
  /** @type {Map<string, { id: string, seq: number }>} */
  #entries = new Map()

  /** @param {string} id @param {number} [seq] */
  live(id, seq = 0) {
    this.#entries.set(id, { id, seq })
    return this
  }

  /** @param {string} id */
  close(id) {
    this.#entries.delete(id)
    return this
  }

  /** 让某个会话的 seq 往前走（模拟用户又发了一轮） */
  advance(id, seq) {
    const entry = this.#entries.get(id)
    if (entry) entry.seq = seq
    return this
  }

  async list() {
    return [...this.#entries.keys()]
  }

  async get(id) {
    return this.#entries.get(id)
  }
}

/** P7 的假：`workspaceChanges.summary(id, seq)`，没变更返回 undefined */
export class FakeHostWorkspaceChanges {
  /** @type {Map<string, any>} */
  #bySeqEntry = new Map()

  /**
   * @param {string} sessionId
   * @param {number} seq
   * @param {{ path: string, added?: number, deleted?: number }[]} files
   */
  record(sessionId, seq, files) {
    this.#bySeqEntry.set(`${sessionId}#${seq}`, {
      turn: 1,
      cwd: '/workspace',
      files: files.map((file) => ({
        path: file.path,
        display: file.path,
        added: file.added ?? 1,
        deleted: file.deleted ?? 0,
      })),
      total: files.length,
      added: files.reduce((sum, file) => sum + (file.added ?? 1), 0),
      deleted: files.reduce((sum, file) => sum + (file.deleted ?? 0), 0),
    })
    return this
  }

  /** 塞一个畸形的摘要，用来确认适配器不会因为它崩 */
  recordRaw(sessionId, seq, value) {
    this.#bySeqEntry.set(`${sessionId}#${seq}`, value)
    return this
  }

  async summary(sessionId, seq) {
    return this.#bySeqEntry.get(`${sessionId}#${seq}`)
  }
}
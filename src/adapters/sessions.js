/**
 * `Sessions` 端口的真实适配器（P10）。
 *
 * ## 依据是实测，不是文档
 *
 * 08 §4.3 记的实测结果（沙盒里用探针拿到的）：
 *
 * - `sessions.list()` → 会话 id 数组
 * - `sessions.get(id)` → 活会话对象；**`seq` 是数字属性（getter），不是方法**
 * - 进程重启后会话仍在（`list()` 仍返回它们）
 *
 * 我第一版按方法写了 `entry.seq()`，跑出来是 `undefined`——所以这里对 `seq` 的类型
 * **显式检查并在不对时抛错**，而不是 `?? 0`。返回 0 的后果是越界核对把整段历史当成一次改动：
 * 误报，而且报得很有说服力。
 *
 * ## `alive` 是**推断**出来的，这一点要说清
 *
 * 宿主没有给出"会话是否还活着"的字段（活会话的 ownKeys 里没有 `alive` / `closed`，
 * 而"死掉的会话长什么样"我没测过）。所以这里按"`get()` 还给不给对象"来判。
 * 这是一个**假设**，批 7 收口时应记进未验清单，而不是当成事实。
 */

/**
 * @param {{ service: { list: () => Promise<readonly unknown[]>, get: (id: string) => Promise<any> },
 *           teamOfSession: (sessionId: string) => string | null }} deps
 */
export function createSessions(deps) {
  const { service, teamOfSession } = deps

  /** @param {unknown} session */
  const idOf = (session) => (typeof session === 'string' ? session : /** @type {any} */ (session)?.id)

  /** @param {string} id */
  async function entryOf(id) {
    try {
      return await service.get(id)
    } catch {
      return undefined
    }
  }

  return {
    /** @param {import('../../src/kernel/types.js').SessionRef} session */
    async alive(session) {
      const id = idOf(session)
      if (typeof id !== 'string') return false
      return Boolean(await entryOf(id))
    },

    /** @param {import('../../src/kernel/types.js').SessionRef} session */
    async currentSeq(session) {
      const id = idOf(session)
      if (typeof id !== 'string') {
        throw new Error('currentSeq needs a session with an id; got ' + String(session))
      }
      const entry = await entryOf(id)
      if (!entry) {
        throw new Error(`session "${id}" cannot be read, so its current seq is unknown`)
      }
      const seq = entry.seq
      if (typeof seq !== 'number' || !Number.isInteger(seq) || seq < 0) {
        // 不猜、不兜底：0 会让越界核对比对整段历史
        throw new Error(`session "${id}" has no integer seq (got ${typeof seq}: ${String(seq)})`)
      }
      return seq
    },

    /** @param {string} teamId */
    async listFor(teamId) {
      const ids = await service.list()
      const out = []
      for (const raw of ids ?? []) {
        const id = typeof raw === 'string' ? raw : /** @type {any} */ (raw)?.id
        if (typeof id !== 'string') continue
        if (teamOfSession(id) !== teamId) continue
        out.push({ host: 'dsh', id })
      }
      return out
    },
  }
}
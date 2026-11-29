/**
 * `Agents` 端口的真实适配器（P6）。
 *
 * ## 宿主的两条路，我们只走一条
 *
 * 查到的契约（`cordis_inspect`）：
 *
 * - `agents.create(CreateAgentOptions): Promise<AgentHandle>` —— 造 agent + 它的会话，
 *   `setup(agentCtx, agent)` 是**注册成员工具与守卫的地方**；
 * - `sessions.fork(source, boundary?, childId?)` —— 造一个**会话**，不是 agent。
 *
 * 分身要能干活，需要的是 **agent**，不是裸会话。所以分身也走 `agents.create`，
 * 只是把本体的历史当 `seed` 传进去，并标记 `meta.parentSession` 与 `inheritedEventCount`。
 * 这与 `sessions.fork` 的语义一致（同一段前缀），但产物带一个会跑的 loop。
 *
 * **这是选择，不是等价替换**：`sessions.fork` 的合成分支（未闭合的 step/turn 会被补上
 * 合成的 tool result 与 closer）我们没有复制。如果将来发现分身的上下文必须与 fork 逐字相同，
 * 就得改成 fork + `agents.resume`，而那条路要求会话先落盘（`resume` 读持久化的会话）。
 *
 * ## `presetApplied` 的含义
 *
 * 我们把它设成 `Boolean(meta.agentPreset)`。这不是"确认应用了"，而是
 * "工厂接受了这个 preset 并且创建成功"——`agents.create` 在 preset 无效时会 reject，
 * 所以 resolve 就意味着它被接受。**再多的话我们证实不了**，所以不写。
 *
 * ## `interrupt` 没有实测路径（U-14）
 *
 * 宿主的 `agents` / `sessions` 上都没有"打断某个 agent 的当前回合"的公开方法
 * （`sessions` 有 `flush`，`agents` 有 `register/enter/announce`，都不是这个）。
 * 按"假成功比失败更糟"的原则，这里**明确失败**并带上 U-14 的编号，
 * 而不是假装打断成功、让人以为成员停了。
 */

import { fail, ok } from '../kernel/result.js'

/**
 * @param {{
 *   service: { create: (options: object) => Promise<any>, resume: (options: object) => Promise<any> },
 *   sessions?: { get: (id: string) => any },
 *   subagents?: { interruptByUser?: (childSessionId: string) => any, interrupt?: (targetSessionId: string, authority: unknown) => void },
 *   cwd: string,
 *   setup?: (agentCtx: unknown, agent: unknown) => unknown,
 * }} deps
 */
export function createAgents(deps) {
  /** @type {Map<string, any>} */
  const handles = new Map()

  const idOf = (session) => (typeof session === 'string' ? session : /** @type {any} */ (session)?.id)

  /**
   * @param {{ sessionId: string, preset?: string, inheritFrom?: string, agentOptions?: object }} spec
   * @returns {Promise<import('../kernel/result.js').Result<{ session: object, presetApplied: boolean, inheritedContext: boolean }>>}
   */
  async function spawn(spec) {
    if (typeof spec?.sessionId !== 'string' || spec.sessionId === '') {
      return fail('INVALID_PAYLOAD', 'spawn needs a sessionId; the caller mints the id so it can be recorded before creation')
    }

    /** @type {readonly unknown[] | undefined} */
    let seed
    let inherited = 0
    if (typeof spec.inheritFrom === 'string') {
      const source = deps.sessions?.get(spec.inheritFrom)
      if (!source || typeof source.snapshotEvents !== 'function') {
        return fail(
          'NOT_FOUND',
          `cannot inherit from session "${spec.inheritFrom}": it is not live, so its events cannot be read`,
        )
      }
      // snapshotEvents 的右端是**开区间**（seq 到 toSeqExclusive），所以传当前 seq 就是"到今天为止"
      seed = source.snapshotEvents(undefined, source.seq)
      inherited = seed.length
    }

    let handle
    try {
      handle = await deps.service.create({
        sessionId: spec.sessionId,
        meta: {
          cwd: deps.cwd,
          ...(typeof spec.inheritFrom === 'string' ? { parentSession: spec.inheritFrom } : {}),
          ...(typeof spec.preset === 'string' ? { agentPreset: spec.preset } : {}),
        },
        ...(seed ? { seed, inheritedEventCount: inherited } : {}),
        ...(spec.agentOptions ? { agentOptions: spec.agentOptions } : {}),
        ...(deps.setup ? { setup: deps.setup } : {}),
      })
    } catch (cause) {
      // 契约里**没有**专门的"造 agent 失败"码（见台账：这是契约缺口，不是我们的懒）
      return fail('INTERNAL', `the host refused to create the agent: ${cause instanceof Error ? cause.message : String(cause)}`)
    }

    handles.set(spec.sessionId, handle)
    return ok({
      session: { host: 'dsh', id: spec.sessionId },
      presetApplied: typeof spec.preset === 'string',
      inheritedContext: inherited > 0,
    })
  }

  return {
    spawn,

    /** @param {unknown} session */
    async release(session) {
      const id = idOf(session)
      const handle = typeof id === 'string' ? handles.get(id) : undefined
      if (!handle) return ok(undefined) // 已经释放过：幂等
      try {
        await handle.dispose()
      } catch (cause) {
        return fail('INTERNAL', `releasing agent "${String(id)}" failed: ${cause instanceof Error ? cause.message : String(cause)}`)
      } finally {
        handles.delete(/** @type {string} */ (id))
      }
      return ok(undefined)
    },

    /**
     * 恢复一个**已落盘**的会话上的 agent。
     * 注意 `agents.resume` 要求会话有持久化；没配置持久化时工厂会 reject。
     * @param {unknown} session
     */
    async resume(session) {
      const id = idOf(session)
      if (typeof id !== 'string') return fail('INVALID_PAYLOAD', 'resume needs a session id')
      try {
        const handle = await deps.service.resume({
          resumeSessionId: id,
          ...(deps.setup ? { setup: deps.setup } : {}),
        })
        handles.set(id, handle)
        return ok({ host: 'dsh', id })
      } catch (cause) {
        return fail('INTERNAL', `resuming agent "${id}" failed: ${cause instanceof Error ? cause.message : String(cause)}`)
      }
    },

    /**
     * 打断一个 agent 的当前回合（U-14 已结案：路径在 **`subagents`**，不在 `agents`）。
     *
     * `cordis_inspect` 给出的两条真实入口：
     *
     * - `subagents.interruptByUser(childSessionId): SubagentInterruptReceipt` —— **只要会话 id**，
     *   这是我们现在走的；
     * - `subagents.interrupt(targetSessionId, authority: SubagentInterruptAuthority)` —— 要一个
     *   authority 对象，而它的**类型没说**（`SubagentInterruptAuthority` 的定义没在目录里给出），
     *   所以只在调用方显式给了 authority 时才走这条——**不猜这个对象长什么样**。
     *
     * @param {unknown} session @param {string} reason
     */
    async interrupt(session, reason) {
      const id = idOf(session)
      if (typeof id !== 'string') return fail('INVALID_PAYLOAD', 'interrupt needs a session id')

      if (typeof deps.subagents?.interruptByUser === 'function') {
        try {
          const receipt = deps.subagents.interruptByUser(id)
          return ok({ interrupted: true, receipt: receipt ?? null, reason })
        } catch (cause) {
          return fail('INTERNAL', `interrupting "${id}" failed: ${cause instanceof Error ? cause.message : String(cause)}`)
        }
      }

      if (typeof deps.subagents?.interrupt === 'function' && deps.subagents.authority !== undefined) {
        try {
          deps.subagents.interrupt(id, deps.subagents.authority)
          return ok({ interrupted: true, authorityUsed: true, reason })
        } catch (cause) {
          return fail('INTERNAL', `interrupting "${id}" failed: ${cause instanceof Error ? cause.message : String(cause)}`)
        }
      }

      // 没接 `subagents`：明确失败，而不是假装打断成功
      return fail(
        'INTERNAL',
        `no subagent interrupt path is wired, so member "${id}" was not stopped ` +
          `(U-14: the host exposes subagents.interruptByUser; wire the subagents service to use it). reason: ${reason}`,
      )
    },
  }
}
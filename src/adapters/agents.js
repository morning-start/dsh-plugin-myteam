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
 *   // `agents` 是活 agent 的登记处：`sendMessage` 要一个 `Agent`，拿活的比拿 `{id}` 更真
 *   agents?: { get: (id: string) => any },
 *   sessions?: { get: (id: string) => any },
 *   subagents?: {
 *     interruptByUser?: (childSessionId: string) => any,
 *     interrupt?: (targetSessionId: string, authority: unknown) => void,
 *     sendMessage?: (sender: unknown, targetId: string, content: unknown[], options: unknown) => Promise<any>,
 *   },
 *   cwd: string,
 *   setup?: (agentCtx: unknown, agent: unknown) => unknown,
 *   signalFor?: () => AbortSignal,
 *   // 成员的父会话（队长）活着时，走 subagent 管理器造成员；这两个回调让调用方
 *   // 在「创建前」登记、失败时撤销——工具收窄就挂在 `agent/created` 上。
 *   onSpawnStart?: (sessionId: string, role: unknown) => void,
 *   onSpawnFail?: (sessionId: string) => void,
 *   subagentProvider?: string,
 *   openingPrompt?: string,
 * }} deps
 */
/** 工作单投递的默认超时：送不到要**马上**失败，不能挂在那里让队长以为成功了。*/
const DELIVER_TIMEOUT_MS = 30_000
/** 造成员的默认超时：宿主在创建期做插件组装，慢一点也不能无限等。 */
const SPAWN_TIMEOUT_MS = 120_000

export function createAgents(deps) {
  /** @type {Map<string, any>} */
  const handles = new Map()

  const idOf = (session) => (typeof session === 'string' ? session : /** @type {any} */ (session)?.id)

  /**
   * @param {{ sessionId: string, preset?: string, inheritFrom?: string, agentOptions?: object, role?: unknown }} spec
   * @returns {Promise<import('../kernel/result.js').Result<{ session: object, presetApplied: boolean, inheritedContext: boolean }>>}
   */
  async function spawn(spec) {
    if (typeof spec?.sessionId !== 'string' || spec.sessionId === '') {
      return fail('INVALID_PAYLOAD', 'spawn needs a sessionId; the caller mints the id so it can be recorded before creation')
    }

    // 成员：父会话是队长。只有**由 subagent 管理器**造出来的子代理才能被 `sendMessage` 投递；
    // `agents.create` 造的是普通 agent，投递会报 `NOT_RESUMABLE`（台账 §2.2）。
    // 分身（inheritFrom）要带父会话历史做 seed，而 spawn provider 的 prepareContinuable 是空的，
    // 所以分身仍走 agents.create——它的投递会明确失败，不会假装成功。
    const parentId = typeof spec.parentSessionId === 'string' ? spec.parentSessionId : null
    const parent = parentId !== null ? deps.agents?.get?.(parentId) : null
    const useManager =
      parentId !== null &&
      parent != null &&
      typeof spec.inheritFrom !== 'string' &&
      typeof deps.subagents?.startActivation === 'function'

    if (useManager) {
      deps.onSpawnStart?.(spec.sessionId, /** @type {any} */ (spec).role ?? null)
      try {
        const activation = await deps.subagents.startActivation({
          provider: deps.subagentProvider ?? 'spawn',
          label: spec.label ?? 'member',
          ...(typeof spec.preset === 'string'
            ? { agentPreset: spec.preset }
            : {}),
          // 预留 id：这条 id 在 `member.appointed` 里已经记下了，成员会话必须就是它
          childId: spec.sessionId,
          parent,
          prompt: [
            {
              type: 'text',
              text:
                /** @type {any} */ (spec).prompt ??
                deps.openingPrompt ??
                '你是 MyTeam 的成员会话，现在待命。收到工单后按工单执行，用 myteam_report 回报，用 myteam_evidence 记证据。',
            },
          ],
          signal: deps.signalFor?.() ?? AbortSignal.timeout(SPAWN_TIMEOUT_MS),
          delivery: 'caller',
        })
        handles.set(activation.childId, { dispose: () => activation.dispose() })
        return ok({
          session: { host: 'dsh', id: activation.childId },
          presetApplied: typeof spec.preset === 'string',
          inheritedContext: false,
          managed: true,
        })
      } catch (cause) {
        deps.onSpawnFail?.(spec.sessionId)
        return fail(
          'INTERNAL',
          `the subagent manager refused to create member "${spec.sessionId}": ` +
            `${cause instanceof Error ? cause.message : String(cause)}`,
        )
      }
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
          // 成员的父会话是队长：`subagents.sendMessage` 只认**同一棵树**里的成员，
          // 不挂上去就会被判 "target is outside the tree"。
          ...(typeof spec.parentSessionId === 'string' ? { parentSession: spec.parentSessionId } : {}),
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
      // false = 这不是 managed subagent，投递会失败（调用方要如实转达，不能吞）
      managed: false,
    })
  }

  return {
    spawn,

    /**
     * 确保一个会话**已经被加载**——空闲的成员会话会被宿主卸载，`sessions.get(id)` 就读不到，
     * 而 `fromSeq` / `toSeq` 必须在那个会话里读。这里用 `resume` 把它加载回来（**不启动回合**），
     * 比发一条「待命」消息唤醒干净：不会让成员白跑一轮，也不会把「待命」留在它的对话里。
     * @param {unknown} session
     */
    async ensureLoaded(session) {
      const id = idOf(session)
      if (typeof id !== 'string') return fail('INVALID_PAYLOAD', 'ensureLoaded needs a session id')
      try {
        const live = await deps.sessions?.get?.(id)
        if (live) return ok({ id, resumed: false })
      } catch {
        /* get 抛错也当作"没加载"，下面走 resume */
      }
      const resumed = await this.resume({ host: 'dsh', id })
      if (!resumed.ok) return resumed
      return ok({ id, resumed: true })
    },

    /**
     * 会话现在**在不在宿主里**（不 resume、不启动回合）。派活前用它判断"要不要换绑"：
     * 卸载的成员会话对 `sendMessage` 是 `NOT_RESUMABLE`（台账 §3.62），换绑前必须知道它死没死。
     * @param {unknown} session
     * @returns {Promise<{ ok: boolean, value?: { id: string, live: boolean }, error?: any }>}
     */
    async isLive(session) {
      const id = idOf(session)
      if (typeof id !== 'string') return fail('INVALID_PAYLOAD', 'isLive needs a session id')
      try {
        const live = await deps.sessions?.get?.(id)
        return ok({ id, live: Boolean(live) })
      } catch {
        // get 抛错只说明"没加载"，不代表会话不存在——这里要的是"活没活"，所以算不活
        return ok({ id, live: false })
      }
    },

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
    /**
     * 把一段话送进另一个会话（给成员派活就靠它）。
     *
     * 入口是 `subagents.sendMessage(sender: Agent, targetId: SessionId, content: ContentBlock[], options)`，
     * 那次 `cordis_inspect` 里读到的方法表就是这么写的。
     *
     * 两条要注意的：
     *
     * 1. **`sender` 是 `Agent`**，而目录里 `Agent` 只有 `{ readonly id: SessionId }` 一个字段，
     *    所以拿得到活 agent 就传活的（`agents.get`），拿不到就传 `{ id }`——形状上等价，
     *    但活的那份能让宿主把"谁发起的"记对。
     * 2. **`options` 的类型没在目录里给出**（`SubagentSendMessageOptions`）。传 `{}`：
     *    不猜它的字段，也不假装知道它有默认值之外的含义。
     *
     * 送不到就**明确失败**——静默失败在这里最坏：队长以为派了活，成员根本没收到。
     *
     * @param {{ from: unknown, to: unknown, text: string }} spec
     */
    async deliver(spec) {
      const to = idOf(spec?.to)
      if (typeof to !== 'string' || to === '') return fail('INVALID_PAYLOAD', 'deliver needs a target session id')
      if (!deps.subagents || typeof deps.subagents.sendMessage !== 'function') {
        return fail('INTERNAL', 'no subagents.sendMessage is wired, so the member was not told anything')
      }

      const fromId = idOf(spec?.from)
      const sender = (typeof fromId === 'string' ? deps.agents?.get?.(fromId) : null) ?? { id: fromId }

      try {
        // `SubagentSendMessageOptions` 是 `{ readonly signal: AbortSignal }`，**必填**。
        // 第一版传了 `{}`，宿主里立刻炸在 `options.signal.throwIfAborted()`——
        // 也就是说"可选参数"的猜测代价是一次运行时崩溃，而且报错里根本没提 signal。
        const signal = deps.signalFor?.() ?? AbortSignal.timeout(DELIVER_TIMEOUT_MS)
        const messageId = await deps.subagents.sendMessage(sender, to, [{ type: 'text', text: spec.text }], { signal })
        return ok({ delivered: true, messageId: messageId ?? null })
      } catch (cause) {
        return fail(
          'INTERNAL',
          `could not deliver to "${to}": ${cause instanceof Error ? cause.message : String(cause)}`,
        )
      }
    },

    async interrupt(session, reason) {
      const id = idOf(session)
      if (typeof id !== 'string') return fail('INVALID_PAYLOAD', 'interrupt needs a session id')

      // `SubagentInterruptAuthority` 的形状现在知道了：`{ kind: 'user' }`，或者
      // `{ kind: 'ancestor', agent }`。插件代表用户动作，所以用前者。
      let lastError = null
      if (typeof deps.subagents?.interrupt === 'function') {
        try {
          deps.subagents.interrupt(id, { kind: 'user' })
          return ok({ interrupted: true, authority: 'user', reason })
        } catch (cause) {
          lastError = cause instanceof Error ? cause.message : String(cause)
        }
      }

      // 备用入口：只要会话 id（Remote 那一面，授权由 Gateway 在目标会话上做）
      if (typeof deps.subagents?.interruptByUser === 'function') {
        try {
          const receipt = deps.subagents.interruptByUser(id)
          return ok({ interrupted: true, receipt: receipt ?? null, reason })
        } catch (cause) {
          return fail(
            'INTERNAL',
            `interrupting "${id}" failed on both paths: ${cause instanceof Error ? cause.message : String(cause)}` +
              (lastError ? ` (interrupt: ${lastError})` : ''),
          )
        }
      }

      // 没接 `subagents`：明确失败，而不是假装打断成功
      return fail(
        'INTERNAL',
        `no subagent interrupt path is wired, so member "${id}" was not stopped ` +
          `(U-14: the host exposes subagents.interrupt with { kind: 'user' }; wire the subagents service). reason: ${reason}`,
      )
    },
  }
}
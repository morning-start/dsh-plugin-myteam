/**
 * 面板的本地状态规则：会话绑定、轮询间隔、快照去重。
 *
 * 全是纯函数 / 一个极小的持有者；React 只负责把它们接到 state 上——
 * 这样"会话从哪来"和"什么时候不重渲染"可以被单测钉住。
 */

/** 轮询间隔：15 秒（原来 5 秒会在会话轨迹里每 5 秒留一条命令记录；页面隐藏时还会跳过）。 */
export const POLL_MS = 15000

/**
 * 会话 id 的解析顺序（与 `MyTeamPanel` 一致）：
 * 1. 页签 / 顶栏传进来的 `sessionId`（有效就记住）；
 * 2. 模块里记住的 `activeSessionId`；
 * 3. 会话列表首项 `fallbackSessionId`。
 * @param {{ sessionId?: string | null, activeSessionId?: string | null, fallbackSessionId?: string | null }} input
 * @returns {{ sessionId: string | null, remember: boolean }}
 */
export function resolveSessionId(input) {
  const prop = input?.sessionId
  if (typeof prop === 'string' && prop !== '') return { sessionId: prop, remember: true }
  const active = input?.activeSessionId
  if (typeof active === 'string' && active !== '') return { sessionId: active, remember: false }
  const fallback = input?.fallbackSessionId
  if (typeof fallback === 'string' && fallback !== '') return { sessionId: fallback, remember: false }
  return { sessionId: null, remember: false }
}

/**
 * 快照是否需要重渲染：`stamp` 没变就不换；老服务端没有 stamp 时退回 `rev`。
 * @param {any} previous
 * @param {any} parsed
 */
export function sameSnapshot(previous, parsed) {
  if (!previous) return false
  if (previous.stamp) return previous.stamp === parsed?.stamp
  return previous.rev === parsed?.rev
}

/** 模块级的会话记忆（对应 client.js 里的 `activeSessionId`）。 */
export function createSessionMemory() {
  let active = null
  return {
    get: () => active,
    set: (sessionId) => {
      active = typeof sessionId === 'string' && sessionId !== '' ? sessionId : null
      return active
    },
    clear: () => {
      active = null
    },
  }
}
/**
 * 面板与宿主的唯一通道：会话命令 `execute`。
 *
 * 三条 wire 事实（改之前先读 `client.js` 顶部注释与台账 §6–§7）：
 * 1. 客户端 ctx 是严格代理，`inject` 要写 `'remote'` **和** `'remote.commands'`；
 * 2. `execute` 第一个位置参数是 **agentId 字符串**；
 * 3. 返回 **`{ ok, value }`**，`value.result` 才是命令自己的结果。
 *
 * 这里只做「发一行命令 → 解包 → 判断成功/失败」；React state 与轮询留在状态层，
 * 这样本模块可以在 Node 里用假 remote 直接测。
 */

/** 面板命令名：快照与所有面板动作都走它。 */
export const PANEL_COMMAND = '/myteam_panel'

/**
 * 拼一行命令：`/myteam_panel {"op":"snapshot"}`。
 * @param {string} op
 * @param {Record<string, unknown>} [params]
 */
export function panelLine(op, params = {}) {
  return `${PANEL_COMMAND} ${JSON.stringify({ op, ...params })}`
}

/** 客户端没拿到 remote 时的统一说法（真机踩过：注入键少一个，整个模块不 apply）。 */
export const NO_REMOTE = '客户端没有拿到 ctx.remote.commands'

/**
 * 发一行命令，原样返回宿主结果；不判断成败。
 * @param {any} remote
 * @param {string} sessionId
 * @param {string} line
 */
export async function executeLine(remote, sessionId, line) {
  const signal = new AbortController().signal
  return remote.execute(sessionId, line, [], signal)
}

/**
 * 解包 `{ ok, value }`：成功给 `value`，失败给错误说明（不再往下猜）。
 * @param {any} execution
 * @param {{ missing?: string }} [options] 没有 `result` 时用哪句话（快照与动作的旧文案不同，照旧）
 * @returns {{ ok: true, value: any } | { ok: false, error: string }}
 */
export function unwrap(execution, options = {}) {
  if (execution && typeof execution === 'object' && 'ok' in execution && execution.ok === false) {
    return { ok: false, error: `命令失败：${execution.error?.message ?? '没有说明'}` }
  }
  const unwrapped = execution && typeof execution === 'object' && 'value' in execution ? execution.value : execution
  const result = unwrapped?.result
  if (!result) {
    if (options.missing) return { ok: false, error: options.missing }
    return {
      ok: false,
      error: `宿主没有返回执行结果（命令未解析）。返回的键：${
        unwrapped && typeof unwrapped === 'object' ? Object.keys(unwrapped).join('/') : String(unwrapped)
      }`,
    }
  }
  if (result.kind === 'error') return { ok: false, error: result.text ?? '命令返回失败但没有说明' }
  return { ok: true, value: result }
}

/**
 * 取快照：返回 `{ status, snapshot?, error? }`，状态名与 `useSnapshot` 一致。
 *
 * `quiet: true` 表示"这是界面自己的轮询，不是人在读"：服务端据此不再把它算进"重复读"，
 * 也不附模型提示（面板轮询每 30 秒一条，不该看起来像有人在反复调命令）。
 * @param {any} remote
 * @param {string | null} sessionId
 * @param {{ quiet?: boolean }} [options]
 */
export async function readSnapshot(remote, sessionId, options = {}) {
  if (!remote || typeof remote.execute !== 'function') {
    return { status: 'error', snapshot: null, error: `${NO_REMOTE}，无法向宿主取数据` }
  }
  if (typeof sessionId !== 'string' || sessionId === '') {
    return {
      status: 'needs-session',
      snapshot: null,
      error: '还没有绑定会话。先在任意会话的顶栏点一下「团队」，再回到这里。',
    }
  }
  try {
    const params = options.quiet === true ? { quiet: true } : {}
    const execution = await executeLine(remote, sessionId, panelLine('snapshot', params))
    const checked = unwrap(execution)
    if (!checked.ok) return { status: 'error', snapshot: null, error: checked.error }
    const parsed = JSON.parse(checked.value.text ?? '{}')
    return { status: 'ready', snapshot: parsed, error: null }
  } catch (cause) {
    return { status: 'error', snapshot: null, error: cause instanceof Error ? cause.message : String(cause) }
  }
}

/**
 * 面板动作（批准 / 解散 / 改设置 / 发布……）：成功时返回解析后的值。
 * 失败文案沿用各调用点原来的 `宿主没有返回执行结果（命令未解析）`。
 * @param {any} remote
 * @param {string | null} sessionId
 * @param {string} line
 * @returns {Promise<{ ok: true, value: any } | { ok: false, error: string }>}
 */
export async function runPanelAction(remote, sessionId, line) {
  if (!remote || typeof remote.execute !== 'function') return { ok: false, error: NO_REMOTE }
  if (typeof sessionId !== 'string' || sessionId === '') return { ok: false, error: '还没有绑定会话' }
  try {
    const execution = await executeLine(remote, sessionId, line)
    const checked = unwrap(execution, { missing: '宿主没有返回执行结果（命令未解析）' })
    if (!checked.ok) return checked
    const text = checked.value.text ?? ''
    if (text === '') return { ok: true, value: null }
    try {
      return { ok: true, value: JSON.parse(text) }
    } catch {
      return { ok: true, value: text }
    }
  } catch (cause) {
    return { ok: false, error: cause instanceof Error ? cause.message : String(cause) }
  }
}

/**
 * 只读取文本的命令（成员 / 子代理记录）：返回原始文本。
 * @param {any} remote
 * @param {string | null} sessionId
 * @param {string} line
 * @returns {Promise<{ ok: true, text: string } | { ok: false, error: string }>}
 */
export async function readCommand(remote, sessionId, line) {
  if (!remote || typeof remote.execute !== 'function') return { ok: false, error: NO_REMOTE }
  try {
    const execution = await executeLine(remote, sessionId, line)
    const checked = unwrap(execution, { missing: '宿主没有返回结果' })
    if (!checked.ok) return checked
    return { ok: true, text: checked.value.text ?? '' }
  } catch (cause) {
    return { ok: false, error: cause instanceof Error ? cause.message : String(cause) }
  }
}
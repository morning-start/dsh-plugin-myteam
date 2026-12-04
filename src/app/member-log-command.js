/**
 * 读成员的子代理会话记录（只读）。
 *
 * 为什么要有：成员是**子代理会话**，宿主侧栏里不一定能点进去；面板的成员卡只显示角色与状态，
 * 队长（和人）看不到"它到底说了什么、做了什么"。这条命令把成员会话最近的事件取出来给面板看。
 *
 * 边界：
 * - 只允许读**本项目成员**的会话（`member.sessionRef.id`），不是随便传一个 sessionId 就能读；
 * - 只读，不写、不驱动成员；
 * - 事件形状不保证（不同版本字段不同）：只挑能拿到的文本，拿不到就写事件类型，不编内容。
 */

/** @param {any} event */
function textOf(event) {
  const payload = event?.payload ?? event?.data ?? event ?? {}
  const candidates = [
    payload.text,
    payload.message?.text,
    payload.message?.content,
    payload.content,
    payload.summary,
    payload.message,
  ]
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.trim() !== '') return candidate.trim().slice(0, 600)
  }
  try {
    const json = JSON.stringify(payload)
    if (typeof json === 'string' && json !== '{}') return json.slice(0, 600)
  } catch {
    /* 循环结构之类：忽略 */
  }
  return ''
}

/** @param {any} live */
function eventsOf(live) {
  const candidates = [live?.eventsSnapshot, live?.events, live?.log?.events, live?.log?.entries]
  for (const candidate of candidates) {
    if (Array.isArray(candidate)) return candidate
  }
  return []
}

/**
 * @param {{ runtime: { projection: any }, sessionsGet: (id: string) => any }} deps
 */
export function createMemberLogCommand(deps) {
  return async function handleMemberLog(rawInput) {
    const raw = typeof rawInput === 'string' ? rawInput.trim() : ''
    if (raw === '') return { kind: 'error', text: '这条命令要带参数，例如：/myteam_member_log {"sessionId":"session-2"}' }
    let request
    try {
      request = JSON.parse(raw)
    } catch {
      return { kind: 'error', text: '参数必须是 JSON 对象' }
    }
    const sessionId = typeof request?.sessionId === 'string' ? request.sessionId.trim() : ''
    if (sessionId === '') return { kind: 'error', text: 'sessionId 必须是非空字符串' }

    // 只放行本项目的成员会话
    const projection = deps.runtime.projection
    let memberSession = null
    for (const [key, record] of projection.entities ?? []) {
      if (!key.startsWith('member__')) continue
      if (record?.state !== 'ok') continue
      const ref = record.data?.sessionRef?.id ?? null
      if (ref === sessionId) {
        memberSession = record
        break
      }
    }
    if (!memberSession) return { kind: 'error', text: `"${sessionId}" 不是本项目的成员会话，读不了` }

    const live = deps.sessionsGet(sessionId)
    if (!live) return { kind: 'error', text: `成员会话 "${sessionId}" 当前没有加载，读不到记录` }

    const limit = Number.isInteger(request.limit) && request.limit > 0 ? Math.min(request.limit, 200) : 40
    const events = eventsOf(live).slice(-limit).map((event) => ({
      type: event?.type ?? event?.kind ?? 'unknown',
      at: event?.at ?? event?.timestamp ?? null,
      text: textOf(event),
    }))

    if (events.length === 0) {
      return { kind: 'success', text: `成员会话 ${sessionId} 里没有可读的事件（可能还没开跑）。`, events: [] }
    }
    const lines = events.map((event) => `[${event.type}] ${event.text}`.trim())
    return {
      kind: 'success',
      text: `成员会话 ${sessionId} 最近 ${events.length} 条：\n${lines.join('\n')}`,
      events,
    }
  }
}
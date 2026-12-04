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

/**
 * 把一条事件压成一行能读的文本。
 *
 * 模型事件的正文在 `payload.message.content` 的数组里（text / reasoning / tool-call 三种块）。
 * 直接把 payload 整个 JSON 化会让人看到一屏转义引号——那不是"看内容"，是"看日志文件"。
 * @param {any} event
 */
function textOf(event) {
  const payload = event?.payload ?? event?.data ?? event ?? {}
  const content = payload.message?.content ?? payload.content
  if (Array.isArray(content)) {
    const parts = []
    for (const item of content) {
      if (item?.type === 'text' && typeof item.text === 'string' && item.text.trim() !== '') parts.push(item.text.trim())
      else if (item?.type === 'reasoning' && typeof item.text === 'string' && item.text.trim() !== '') parts.push('（思考）' + item.text.trim().slice(0, 160))
      else if (item?.type === 'tool-call') parts.push('→ ' + (item.name ?? 'tool'))
    }
    if (parts.length > 0) return parts.join(' / ').slice(0, 600)
  }
  if (typeof payload.name === 'string' && payload.arguments !== undefined) {
    const args = typeof payload.arguments === 'string' ? payload.arguments : JSON.stringify(payload.arguments)
    return ('→ ' + payload.name + ' ' + String(args)).slice(0, 300)
  }
  const result = payload.result ?? payload.output
  if (result !== undefined) {
    const flat = typeof result === 'string' ? result : JSON.stringify(result)
    if (typeof flat === 'string' && flat !== '{}') return ('← ' + flat).slice(0, 300)
  }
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

/** 把一条会话事件的最近 N 条整理成 {type, at, text}。成员记录与临时子代理记录共用。 */
export function recentEventsOf(live, limit = 40) {
  return eventsOf(live)
    // step/start、step/end 是宿主的心跳，没有内容；展示它们只会把真正的内容挤出屏幕
    .filter((event) => !String(event?.type ?? event?.kind ?? '').startsWith('step/'))
    .slice(-limit)
    .map((event) => ({
      type: event?.type ?? event?.kind ?? 'unknown',
      at: event?.at ?? event?.timestamp ?? null,
      text: textOf(event),
    }))
}

/**
 * 读任意**已加载**会话的最近事件（临时子代理用）。调用方负责确认这个会话属于本工作区。
 * @param {{ sessionsGet: (id: string) => any, ensureLoaded?: (id: string) => Promise<any> }} deps
 */
export function createAgentLogCommand(deps) {
  return async function handleAgentLog(rawInput) {
    const raw = typeof rawInput === 'string' ? rawInput.trim() : ''
    if (raw === '') return { kind: 'error', text: '这条命令要带参数，例如：/myteam_agent_log {"sessionId":"session-2"}' }
    let request
    try {
      request = JSON.parse(raw)
    } catch {
      return { kind: 'error', text: '参数必须是 JSON 对象' }
    }
    const sessionId = typeof request?.sessionId === 'string' ? request.sessionId.trim() : ''
    if (sessionId === '') return { kind: 'error', text: 'sessionId 必须是非空字符串' }

    let live = deps.sessionsGet(sessionId)
    if (!live && typeof deps.ensureLoaded === 'function') {
      try {
        await deps.ensureLoaded(sessionId)
      } catch {
        /* 读不到就如实说 */
      }
      live = deps.sessionsGet(sessionId)
    }
    if (!live) return { kind: 'error', text: `会话 "${sessionId}" 当前没有加载，读不到记录` }

    const limit = Number.isInteger(request.limit) && request.limit > 0 ? Math.min(request.limit, 200) : 40
    const events = recentEventsOf(live, limit)
    if (events.length === 0) return { kind: 'success', text: `会话 ${sessionId} 里没有可读的事件。`, events: [] }
    return {
      kind: 'success',
      text: `会话 ${sessionId} 最近 ${events.length} 条：\n${events.map((e) => `[${e.type}] ${e.text}`.trim()).join('\n')}`,
      events,
    }
  }
}

/**
 * @param {{ runtime: { projection: any }, sessionsGet: (id: string) => any, ensureLoaded?: (id: string) => Promise<any> }} deps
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

    let live = deps.sessionsGet(sessionId)
    if (!live && typeof deps.ensureLoaded === 'function') {
      // 会话被宿主卸载了：先加载（resume 只恢复，不启动回合），再读一次。
      try {
        await deps.ensureLoaded(sessionId)
      } catch {
        /* 加载失败就按"读不到"如实报，不假装空记录 */
      }
      live = deps.sessionsGet(sessionId)
    }
    if (!live) return { kind: 'error', text: `成员会话 "${sessionId}" 当前没有加载，读不到记录` }

    const limit = Number.isInteger(request.limit) && request.limit > 0 ? Math.min(request.limit, 200) : 40
    const events = eventsOf(live)
      // step/start、step/end 是宿主的心跳，没有内容；展示它们只会把真正的内容挤出屏幕
      .filter((event) => !String(event?.type ?? event?.kind ?? '').startsWith('step/'))
      .slice(-limit)
      .map((event) => ({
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
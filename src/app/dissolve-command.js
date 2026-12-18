/**
 * `/myteam_dissolve` —— 解散团队的**人类入口**（写 `team.dissolved`）。
 *
 * 为什么是命令而不是工具：契约 01 #2 把 `team.dissolved` 的写者定成「人类（C29）」。
 * 队长能解散自己的队，就等于模型可以反悔一次审查——所以这条入口只从会话命令来，
 * 命令记录 log-only、不进模型面，"是人点的"是结构保证。
 *
 * ## 收尾（11 §2 C）
 *
 * 用例层先做 draining 检查：**有未结束的 attempt 一律拒**（`force` 也不行），
 * **有在册成员默认拒**，`force:true` 才过。命令层负责 `force` 时真的把成员回合叫停——
 * 停回合是"打断"，不写业务事件（与 `/myteam_member_stop` 同一口径）。
 *
 * @param {{ runtime: { refresh: () => Promise<any>, projection: any },
 *           teams: { dissolveTeam: Function },
 *           agents?: { interrupt?: Function } }} deps
 * @returns {(rawInput: unknown) => Promise<{ kind: 'success', text: string } | { kind: 'error', text: string }>}
 */
export function createDissolveCommand(deps) {
  /**
   * 逐个叫停成员会话。**不阻断解散**：停不下来要说出来，但团队已经解散了，
   * 让命令整体失败只会让人以为"没解散"。
   * @param {readonly string[]} memberIds
   */
  async function stopMembers(memberIds) {
    if (!Array.isArray(memberIds) || memberIds.length === 0) return { asked: 0, failed: [], skipped: true }
    if (!deps.agents || typeof deps.agents.interrupt !== 'function') {
      return { asked: 0, failed: [], skipped: true, note: '这个运行环境没有接 agents.interrupt' }
    }
    const failed = []
    let asked = 0
    for (const memberId of memberIds) {
      const record = deps.runtime.projection.entities.get(`member__${memberId}`)
      const sessionId = record?.state === 'ok' ? record.data?.sessionRef?.id : null
      if (typeof sessionId !== 'string' || sessionId === '') {
        failed.push(`${memberId}（没有会话）`)
        continue
      }
      const result = await deps.agents.interrupt({ host: 'dsh', id: sessionId }, '团队已解散（人类在面板上解散）')
      if (result?.ok) asked += 1
      else failed.push(`${memberId}（${result?.error?.code ?? 'UNKNOWN'}）`)
    }
    return { asked, failed, skipped: false }
  }

  return async function handleDissolve(rawInput) {
    const raw = typeof rawInput === 'string' ? rawInput.trim() : ''
    if (raw === '') {
      return { kind: 'error', text: '这条命令要带参数，例如：/myteam_dissolve {"teamId":"team-1-xxxx","reason":"交付完成"}' }
    }

    let request
    try {
      request = JSON.parse(raw)
    } catch {
      return { kind: 'error', text: '参数必须是 JSON，例如：{"teamId":"team-1-xxxx"}' }
    }
    if (!request || typeof request !== 'object' || Array.isArray(request)) {
      return { kind: 'error', text: '参数必须是一个 JSON 对象，例如：{"teamId":"team-1-xxxx"}' }
    }
    const teamId = request.teamId
    if (typeof teamId !== 'string' || teamId.trim() === '') {
      return { kind: 'error', text: '缺少 teamId（字符串），例如：{"teamId":"team-1-xxxx"}' }
    }

    const refreshed = await deps.runtime.refresh()
    if (!refreshed?.ok) {
      return { kind: 'error', text: `读事件失败：${refreshed?.error?.message ?? '没有说明'}` }
    }

    const result = await deps.teams.dissolveTeam(deps.runtime.projection, { kind: 'human' }, {
      teamId,
      reason: typeof request.reason === 'string' ? request.reason : null,
      force: request.force === true,
    })
    if (!result.ok) {
      // TEAM_BUSY 带**下一步**：只说"忙"等于让人自己去猜该先做什么
      if (result.error.code === 'TEAM_BUSY') {
        return { kind: 'error', text: `没有解散 ${teamId}：${result.error.message}` }
      }
      return { kind: 'error', text: `没有解散 ${teamId}：${result.error.code} — ${result.error.message}` }
    }

    const stopped = await stopMembers(/** @type {any} */ (result).value?.stoppedMembers ?? [])
    await deps.runtime.refresh()

    const parts = [`已解散：${teamId}（team.dissolved 已记录）`]
    if (!stopped.skipped) {
      parts.push(`已请求叫停 ${stopped.asked} 名成员`)
      if (stopped.failed.length > 0) parts.push(`没停下的：${stopped.failed.join('、')}（任务要靠 revoke 收口）`)
    } else if (stopped.note) {
      parts.push(stopped.note)
    }
    return { kind: 'success', text: parts.join('；') + '。' }
  }
}
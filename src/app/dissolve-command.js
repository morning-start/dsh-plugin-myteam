/**
 * `/myteam_dissolve` —— 解散团队的**人类入口**（写 `team.dissolved`）。
 *
 * 为什么是命令而不是工具：契约 01 #2 把 `team.dissolved` 的写者定成「人类（C29）」。
 * 队长能解散自己的队，就等于模型可以反悔一次审查——所以这条入口只从会话命令来，
 * 命令记录 log-only、不进模型面，"是人点的"是结构保证。
 *
 * @param {{ runtime: { refresh: () => Promise<any>, projection: any }, teams: { dissolveTeam: Function } }} deps
 * @returns {(rawInput: unknown) => Promise<{ kind: 'success', text: string } | { kind: 'error', text: string }>}
 */
export function createDissolveCommand(deps) {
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
    })
    if (!result.ok) {
      return { kind: 'error', text: `没有解散 ${teamId}：${result.error.code} — ${result.error.message}` }
    }

    await deps.runtime.refresh()
    return { kind: 'success', text: `已解散：${teamId}（team.dissolved 已记录）` }
  }
}
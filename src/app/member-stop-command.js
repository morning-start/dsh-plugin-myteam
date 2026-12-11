/**
 * `/myteam_member_stop` —— **人类**叫停一个成员当前回合的入口（设计 02 §二 S04）。
 *
 * ## 为什么不写事件
 *
 * 中断不是状态转移：它停的是"当前回合"，任务仍是 `running`、成员仍是 `active`。
 * 写一条业务事件会把"停了"的说法固化成事实，而事实是"会话不在跑了，活还没收口"——
 * 收口是另一件事（`myteam_task_revoke` / `myteam_review` / `myteam_complete`）。
 * 队长工具 `myteam_interrupt` 同一语义，两个入口只是授权来源不同。
 *
 * ## 失败要说人话
 *
 * 成员会话可能早就卸载了（`subagent … is unavailable`）。那不是"已停止"，是"没有可停的东西"，
 * 所以按宿主原话返回，不假装成功。
 */

/** @param {unknown} rawInput */
function parseStop(rawInput) {
  const raw = typeof rawInput === 'string' ? rawInput.trim() : ''
  if (raw === '') {
    return { ok: false, reply: { kind: 'error', text: '这条命令要带参数，例如：/myteam_member_stop {"memberId":"member-1-xxxx"}' } }
  }
  let value
  try {
    value = JSON.parse(raw)
  } catch {
    return { ok: false, reply: { kind: 'error', text: '参数必须是 JSON，例如：{"memberId":"member-1-xxxx"}' } }
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return { ok: false, reply: { kind: 'error', text: '参数必须是一个 JSON 对象，例如：{"memberId":"member-1-xxxx"}' } }
  }
  if (typeof value.memberId !== 'string' || value.memberId.trim() === '') {
    return { ok: false, reply: { kind: 'error', text: '缺少 memberId（字符串），例如：{"memberId":"member-1-xxxx"}' } }
  }
  const reason = typeof value.reason === 'string' ? value.reason.trim() : ''
  return { ok: true, memberId: value.memberId.trim(), reason: reason === '' ? '人类在面板上停止' : reason }
}

/**
 * @param {{ runtime: { projection: any }, agents: { interrupt: Function } }} deps
 */
export function createMemberStopCommand(deps) {
  return async function handleMemberStop(rawInput) {
    const parsed = parseStop(rawInput)
    if (!parsed.ok) return parsed.reply

    const record = deps.runtime.projection.entities.get(`member__${parsed.memberId}`)
    if (!record) {
      return { kind: 'error', text: `没有这个成员：${parsed.memberId}（先确认成员 id，面板成员卡上有）` }
    }
    if (record.state !== 'ok') {
      return { kind: 'error', text: `成员 ${parsed.memberId} 的记录读不出来（${record.reason?.message ?? '无原因'}），不能停` }
    }
    const sessionId = record.data?.sessionRef?.id
    if (typeof sessionId !== 'string' || sessionId === '') {
      return { kind: 'error', text: `成员 ${parsed.memberId} 没有绑定会话，没有可停的回合（先让队长重新派活或换绑）` }
    }
    if (!deps.agents || typeof deps.agents.interrupt !== 'function') {
      return { kind: 'error', text: '这个运行时没有接到 agents.interrupt，成员没有被停止' }
    }

    const result = await deps.agents.interrupt({ host: 'dsh', id: sessionId }, parsed.reason)
    if (!result.ok) {
      return {
        kind: 'error',
        text:
          `没有停掉 ${parsed.memberId}（会话 ${sessionId}）：${result.error.code} — ${result.error.message}。` +
          '如果会话已经卸载，说明没有可停的回合；任务状态要靠 revoke / 裁决收口。',
      }
    }
    return {
      kind: 'success',
      // 宿主只回 ok，不证明回合真的停了（第 4 轮真机：fixture 绑到根会话时 ok 了但回合还在跑）。
      // 所以这里说的是"已请求打断"，把"真的停了"留给该会话的 turn/end 去证明。
      text:
        `已请求打断成员 ${parsed.memberId}（会话 ${sessionId}）：宿主返回 ok。` +
        '是否真的停下要看该会话的 turn/end；任务仍在进行中：收口要 myteam_task_revoke，或让队长裁决后再派。',
    }
  }
}
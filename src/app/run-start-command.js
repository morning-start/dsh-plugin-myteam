/**
 * `/myteam_run_start` —— 人类批准计划的命令入口（写 `run.started`）。
 *
 * ## 为什么是命令，不是工具
 *
 * `run.started` 是**授权动作**：人确认「这份计划可以开跑」。DSH 的会话命令只有一个
 * 来源变体 `{ kind: 'user' }`（`@deepseek-ai/dsh-commands/src/types.ts` 的 `CommandSourceMap`），
 * 而命令记录是 log-only、从不进模型面。也就是说「这是人敲的」是**结构保证**，
 * 不靠 actor 自报。
 *
 * 反过来，一旦把它做成工具，模型就能批准自己的计划——那正是「人类专属」要防的事。
 * 设计稿 `p-approval` 也写着：这些动作队长只能提案，执行必须来自用户入口。
 *
 * ## 它不改任何「条件」
 *
 * 只翻状态：`planned → running`。任务映射、完成条件、configRev 都不在这里改；
 * 那些是 `run.updated` 的事，由队长工具做。
 *
 * @param {{ runtime: { refresh: () => Promise<any>, projection: any }, runs: { startRun: Function } }} deps
 * @returns {(rawInput: unknown) => Promise<{ kind: 'success', text?: string } | { kind: 'error', text: string }>}
 */
export function createRunStartCommand(deps) {
  return async function handleRunStart(rawInput) {
    const raw = typeof rawInput === 'string' ? rawInput.trim() : ''
    if (raw === '') {
      return { kind: 'error', text: '这条命令要带参数，例如：/myteam_run_start {"runId":"run-1-xxxx"}' }
    }

    let request
    try {
      request = JSON.parse(raw)
    } catch {
      return { kind: 'error', text: '参数必须是 JSON，例如：{"runId":"run-1-xxxx"}' }
    }
    if (!request || typeof request !== 'object' || Array.isArray(request)) {
      return { kind: 'error', text: '参数必须是一个 JSON 对象，例如：{"runId":"run-1-xxxx"}' }
    }

    const runId = request.runId
    if (typeof runId !== 'string' || runId.trim() === '') {
      return { kind: 'error', text: '缺少 runId（字符串），例如：{"runId":"run-1-xxxx"}' }
    }

    // 命令是"人主动刷新"的时刻，值得一次现读：面板可能刚被模型改过。
    const refreshed = await deps.runtime.refresh()
    if (!refreshed?.ok) {
      return { kind: 'error', text: `读事件失败：${refreshed?.error?.message ?? '没有说明'}` }
    }

    const result = await deps.runs.startRun(deps.runtime.projection, { kind: 'human' }, { runId })
    if (!result.ok) {
      return { kind: 'error', text: `没有开始 ${runId}：${result.error.code} — ${result.error.message}` }
    }

    // 写完了立刻再折一次：`startRun` 返回的新投影不会自动回到 `runtime.projection`，
    // 留着它就会让紧接着读快照的人看到「计划中」。这一步失败不影响已写入的事件。
    await deps.runtime.refresh()

    return { kind: 'success', text: `已批准：${runId} → 进行中（run.started 已记录）` }
  }
}
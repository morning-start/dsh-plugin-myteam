/**
 * `/myteam_run_close` 与 `/myteam_run_cancel` —— **人类**收口 / 终止一条 Run 的入口。
 *
 * ## 为什么这两件事归人
 *
 * 计划批准归人（`/myteam_run_start`），但批准之后 Run 就只能等队长调 `myteam_run_complete`。
 * 队长是模型：它忘了收口，这条 Run 会永远停在 `running`，面板一直显示"进行中"——而**后果由人承担**。
 * 设计（`docs/design/02-角色与场景.md` S06）把这两件事划成"人拥有的动作"，
 * 于是它们走 human 命令，而不是又一条喂给模型的指令。
 *
 * ## 与其他入口的关系
 *
 * 队长仍然可以收口（`myteam_run_complete` / `myteam_run_cancel`）：同一件事两个入口，
 * 但**授权来源不同**（命令来源是 `{kind:'user'}`，工具是 captain actor），事件里因此能分清是谁做的。
 *
 * ## 不做什么
 *
 * 收口不改任务与完成条件（`completionOf` 判 taskMap；不满足就 `RUN_NOT_READY`），
 * 终止不删任务、不解除下游（T6 不变）。两条命令都只写**一条**事件。
 */

const RUN_ID_SAMPLE = '{"runId":"run-1-xxxx"}'

/**
 * @param {{ runtime: { refresh: () => Promise<any>, projection: any }, runs: { completeRun: Function, cancelRun: Function } }} deps
 */
export function createRunCloseCommand(deps) {
  return async function handleRunClose(rawInput) {
    const parsed = parseRunId(rawInput, 'myteam_run_close')
    if (!parsed.ok) return parsed.reply
    const result = await deps.runs.completeRun(deps.runtime.projection, { kind: 'human' }, { runId: parsed.runId })
    if (!result.ok) {
      return { kind: 'error', text: `没有收口 ${parsed.runId}：${result.error.code} — ${result.error.message}` }
    }
    const refreshed = await deps.runtime.refresh()
    if (!refreshed?.ok) {
      return { kind: 'error', text: `已写入 run.completed，但投影刷新失败：${refreshed?.error?.message ?? ''}（重开面板或再读一次）` }
    }
    return { kind: 'success', text: `已收口：${parsed.runId} → 已完成（run.completed 已记录，actor=human）` }
  }
}

/**
 * @param {{ runtime: { refresh: () => Promise<any>, projection: any }, runs: { cancelRun: Function } }} deps
 */
export function createRunCancelCommand(deps) {
  return async function handleRunCancel(rawInput) {
    const parsed = parseRunCancel(rawInput)
    if (!parsed.ok) return parsed.reply
    const result = await deps.runs.cancelRun(deps.runtime.projection, { kind: 'human' }, {
      runId: parsed.runId,
      reason: parsed.reason,
    })
    if (!result.ok) {
      return { kind: 'error', text: `没有终止 ${parsed.runId}：${result.error.code} — ${result.error.message}` }
    }
    const refreshed = await deps.runtime.refresh()
    if (!refreshed?.ok) {
      return { kind: 'error', text: `已写入 run.cancelled，但投影刷新失败：${refreshed?.error?.message ?? ''}（重开面板或再读一次）` }
    }
    return { kind: 'success', text: `已终止：${parsed.runId} → 已取消（run.cancelled 已记录，actor=human）` }
  }
}

/** @param {unknown} rawInput @param {string} command */
function parseRunId(rawInput, command) {
  const parsed = parseObject(rawInput, command)
  if (!parsed.ok) return parsed
  const runId = parsed.value.runId
  if (typeof runId !== 'string' || runId.trim() === '') {
    return { ok: false, reply: { kind: 'error', text: `缺少 runId（字符串），例如：/${command} ${RUN_ID_SAMPLE}` } }
  }
  return { ok: true, runId: runId.trim() }
}

/** @param {unknown} rawInput */
function parseRunCancel(rawInput) {
  const parsed = parseObject(rawInput, 'myteam_run_cancel')
  if (!parsed.ok) return parsed
  const runId = parsed.value.runId
  if (typeof runId !== 'string' || runId.trim() === '') {
    return { ok: false, reply: { kind: 'error', text: `缺少 runId（字符串），例如：/myteam_run_cancel ${RUN_ID_SAMPLE}` } }
  }
  const reason = typeof parsed.value.reason === 'string' ? parsed.value.reason.trim() : ''
  return {
    ok: true,
    runId: runId.trim(),
    // 取消总要写原因：契约 01 的 run.cancelled 需要 reason，空字符串会被 reducer 拒掉
    reason: reason === '' ? '人类在面板上终止' : reason,
  }
}

/** @param {unknown} rawInput @param {string} command */
function parseObject(rawInput, command) {
  const raw = typeof rawInput === 'string' ? rawInput.trim() : ''
  if (raw === '') {
    return { ok: false, reply: { kind: 'error', text: `这条命令要带参数，例如：/${command} ${RUN_ID_SAMPLE}` } }
  }
  let value
  try {
    value = JSON.parse(raw)
  } catch {
    return { ok: false, reply: { kind: 'error', text: `参数必须是 JSON，例如：{"runId":"run-1-xxxx"}` } }
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return { ok: false, reply: { kind: 'error', text: '参数必须是一个 JSON 对象，例如：{"runId":"run-1-xxxx"}' } }
  }
  return { ok: true, value }
}
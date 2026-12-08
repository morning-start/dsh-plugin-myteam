/**
 * 编排领域的工具（2 个）：实例化工作流、派活建议。
 *
 * 只通过传入的 `build` / `deps` 装配，不 import 别的领域模块——领域之间的依赖为零。
 *
 * - `myteam_workflow_apply`：写。一次把工作流铺成"任务 × N + planned Run"。
 * - `myteam_plan`：**只读**。给每个未分配任务排一份候选，带理由；派活仍然走 `myteam_task_assign`。
 */

import { rankCandidates } from '../../domain/orchestration.js'

export function createOrchestrationTools(ctx) {
  const { build, deps } = ctx
  return [
    build({
      name: 'myteam_workflow_apply',
      description:
        'Instantiate a workflow into tasks plus a planned run. Reads workflows/<id> from the project, then the ' +
        'global library; templates with count > 1 become T1#1..T1#n and a downstream template depends on every ' +
        'upstream instance. Writes one task.created per task and run.created + run.updated for the task map. ' +
        'Nothing is assigned: pick members with myteam_plan and myteam_task_assign.',
      parameters: {
        type: 'object',
        properties: {
          workflowId: { type: 'string' },
          teamId: { type: 'string', description: 'defaults to the captain team' },
          runId: { type: 'string', description: 'expand into this planned run instead of creating one; its workflow snapshot must match' },
          slots: {
            type: 'object',
            description:
              'per-template overrides: {"T1":{"title":"…","zone":"app"}} or {"T1":[{…},{…}]} for a count > 1 template',
          },
        },
        required: ['workflowId'],
      },
      output: {
        schema: { type: 'object', properties: { ok: { type: 'boolean' } } },
        render: (_args, value) => {
          const v = /** @type {any} */ (value)
          return [{ type: 'text', text: v?.message ?? '' }]
        },
      },
      async run(args, actor, sessionId) {
        if (!deps.orchestration || typeof deps.orchestration.applyWorkflow !== 'function') {
          return { ok: false, code: 'UNSUPPORTED', message: 'workflow instantiation is not wired in this runtime' }
        }
        const root = await deps.rootOf(sessionId)
        if (!root) {
          return { ok: false, code: 'PROJECT_NOT_INITIALIZED', message: 'this session has no working directory, so definitions cannot be located' }
        }
        const result = await deps.orchestration.applyWorkflow(deps.runtime.projection, actor, args, root)
        if (!result.ok) return { ok: false, code: result.error.code, message: result.error.message }
        const value = result.value
        // 写面刷新只有一次：不 refresh，紧接着的 plan / assign 会看到旧投影
        const refreshed = await deps.runtime.refresh()
        if (!refreshed?.ok) {
          return { ok: false, code: refreshed?.error?.code ?? 'STORE_READ_FAILED', message: `written, but the projection could not be refreshed: ${refreshed?.error?.message ?? ''}` }
        }
        const lines = value.tasks.map((task) => `${task.taskId} ${task.instanceKey}｜${task.title}（需 ${task.roleId}）`)
        const warnings = value.warnings.length > 0 ? `\n注意：${value.warnings.join('；')}` : ''
        return {
          ok: true,
          runId: value.runId,
          tasks: value.tasks,
          failed: value.failed,
          warnings: value.warnings,
          message:
            `Run ${value.runId}（planned，工作流 ${value.workflowId} v${value.workflowRevision}，源自${value.from === 'global' ? '全局库' : '项目'}）` +
            `已铺 ${value.tasks.length} 个任务：\n${lines.join('\n')}${warnings}`,
        }
      },
    }),

    build({
      name: 'myteam_plan',
      description:
        'Read-only assignment advice: for every planned task of a run (or of no run), list members ranked by role ' +
        'match, write-set coverage, concurrency, dependencies and earlier failures, each with a reason. ' +
        'It never assigns anything: use myteam_task_assign with the suggested member.',
      parameters: {
        type: 'object',
        properties: {
          teamId: { type: 'string', description: 'defaults to the captain team' },
          runId: { type: 'string', description: 'only tasks of this run; omit for hand-made tasks' },
          concurrency: { type: 'integer', description: 'tasks one member may run at once; defaults to 1' },
        },
        required: [],
      },
      output: {
        schema: { type: 'object', properties: { ok: { type: 'boolean' } } },
        // 走 `message`：`build()` 统一用 `v.message ?? '完成。'` 渲染，自定义 render 会被它盖掉
        // （真机踩过：plan 返回了完整数据，模型只看到"完成。"）。
        render: (_args, value) => [{ type: 'text', text: /** @type {any} */ (value)?.message ?? '完成。' }],
      },
      async run(args, actor) {
        const teamId = args.teamId ?? actor.teamId
        if (typeof teamId !== 'string' || teamId === '') {
          return { ok: false, code: 'INVALID_PAYLOAD', message: 'plan needs a teamId (or a captain with a team)' }
        }
        const ranked = rankCandidates(deps.runtime.projection, {
          teamId,
          runId: args.runId,
          concurrency: args.concurrency,
        })
        if (!ranked.ok) return { ok: false, code: ranked.error.code, message: ranked.error.message }
        return { ok: true, ...ranked.value, message: planText(ranked.value) }
      },
    }),
  ]
}

/**
 * 排班建议的文本形态。**必须走工具返回值的 `message`**：`build()` 的 render 只认它。
 * @param {any} value `rankCandidates` 的值
 */
export function planText(value) {
  if (!Array.isArray(value?.tasks) || value.tasks.length === 0) {
    return '没有待派的任务（没有 planned 任务，或它们都不属于这个 Run）。'
  }
  const lines = value.tasks.map((/** @type {any} */ task) => {
    const head = `${task.taskId}｜${task.title}${task.roleId ? `（需 ${task.roleId}）` : ''}`
    if (!task.ready) return `${head} — 未就绪：${task.blocked}`
    const top = task.candidates.slice(0, 3).map((/** @type {any} */ item) => `${item.memberId}（${item.reason}）`)
    return `${head} — 建议 ${task.suggested ?? '（无合适人选，需指定）'}；候选：${top.join('、') || '（没有成员）'}`
  })
  return `并发上限 ${value.concurrency}：\n${lines.join('\n')}`
}
/**
 * 工具定义（F11 / F11b 的成员侧；队长侧随后）。
 *
 * ## 形状是查出来的
 *
 * `cordis_inspect` 给的 `ToolDefinition`：
 *
 * ```ts
 * { name, description, parameters, output: { schema, render(args, value) }, execute(args, exec) }
 * ```
 *
 * `exec.agent.id` 就是会话 id —— 所以"这个工具是谁在调"和守卫用的是同一个答案。
 *
 * ## 业务失败**不抛异常**
 *
 * `execute` 抛错之后 runner 怎么呈现，**我没有实测过**（`ToolExecutionFailure` 有 `isError`
 * 与 `ToolErrorInfo`，但"抛错 → 失败"这条映射只是推测）。所以这里一律**返回结构化结果**：
 * `{ ok: false, code, message }`，由 `render` 把失败写进文本。
 *
 * 这样做的好处不只是稳：失败原因在**返回值**里，模型读得到、面板也读得到；
 * 而抛异常把同一件事表达了两遍（异常对象 + 渲染出来的文本），两边还可能不一致。
 *
 * ## 每次调用先刷新投影
 *
 * 工具不是热路径（D9 只约束守卫），所以这里可以 `scanAll`。
 * 不刷新的话，工具会对着 `apply` 那一刻的旧投影做判断——那是"看起来正常"的最坏形态。
 */

import { resolvePrincipal } from '../domain/identity.js'
import { COMMAND_KINDS } from '../domain/projection/command.js'
import { EVIDENCE_KINDS } from '../domain/projection/evidence.js'

/** 文本块，`render` 用它把结果变成模型看得见的东西 */
const text = (value) => [{ type: 'text', text: value }]

/**
 * 统一的失败出口：**不抛**，返回一个带码的值。
 * @param {string} code @param {string} message
 */
const failure = (code, message) => ({ ok: false, code, message })

/**
 * @param {{ runtime: { refresh: () => Promise<any>, projection: any },
 *           member: { report: Function, recordEvidence: Function } }} deps
 */
export function createMemberTools(deps) {
  /**
   * 每次执行前共用的准备：刷新投影 → 解析主体。
   * @param {unknown} sessionId
   */
  async function prepare(sessionId) {
    const refreshed = await deps.runtime.refresh()
    if (!refreshed?.ok) {
      return { error: failure(refreshed?.error?.code ?? 'STORE_READ_FAILED', refreshed?.error?.message ?? 'cannot refresh the projection') }
    }
    const actor = resolvePrincipal(deps.runtime.projection, sessionId ?? null)
    if (!actor) {
      // 全局工具：人类会话与别的插件也会调到这里。所以这不是异常，是"你不归我管"。
      return { error: failure('NO_BINDING', 'this session is not a MyTeam member; the member tools only act for a member of a team') }
    }
    if (actor.kind !== 'member') {
      return { error: failure('FORBIDDEN', 'only a member reports progress or evidence; the captain has its own tools') }
    }
    return { actor }
  }

  const reportTool = {
    name: 'myteam_report',
    description:
      'Report progress, a blocker, a question, or a submission for your own current attempt. ' +
      'The captain consumes these between tool calls; this tool does not change the task state by itself.',
    parameters: {
      type: 'object',
      properties: {
        taskId: { type: 'string', description: 'the task you are working on' },
        attemptId: { type: 'string', description: 'your attempt id, as given when the task was assigned (task#generation)' },
        kind: { type: 'string', enum: [...COMMAND_KINDS], description: 'submit ends your turn on the task; the others do not' },
        note: { type: 'string', description: 'what you did or what you need, in one or two sentences' },
        need: { type: 'string', description: 'for blocked/question: the decision or resource you are waiting for' },
        collab: {
          type: 'array',
          description: 'people you talked to while working; the captain only counts what was reported here',
          items: {
            type: 'object',
            properties: { with: { type: 'string' }, topic: { type: 'string' }, outcome: { type: 'string' } },
            required: ['with', 'topic'],
          },
        },
      },
      required: ['taskId', 'attemptId', 'kind'],
    },
    output: {
      schema: { type: 'object', properties: { ok: { type: 'boolean' } } },
      render: (_args, value) => {
        const v = /** @type {any} */ (value)
        if (v?.ok) {
          return text(v.duplicate ? '已经交过了（重复提交不会写第二条）。' : `已上报（命令 ${v.commandId ?? '—'}，队长下次 drain 时处理）。`)
        }
        return text(`上报失败：${v?.code ?? 'UNKNOWN'} — ${v?.message ?? ''}`)
      },
    },
    async execute(args, exec) {
      const ready = await prepare(/** @type {any} */ (exec)?.agent?.id)
      if (ready.error) return ready.error

      const input = /** @type {any} */ (args) ?? {}
      const result = await deps.member.report(deps.runtime.projection, ready.actor, {
        taskId: input.taskId,
        attemptId: input.attemptId,
        kind: input.kind,
        // 工具的平面参数 → 用例层的 `payload` 结构。
        // 不映射就等于"note 被丢掉"，然后命令因为"什么都没带"被拒——报错还看不出是丢了字段。
        payload: {
          ...(typeof input.note === 'string' ? { note: input.note } : {}),
          ...(typeof input.need === 'string' ? { need: input.need } : {}),
          ...(Array.isArray(input.collab) ? { collab: input.collab } : {}),
        },
      })
      if (!result.ok) return failure(result.error.code, result.error.message)
      return { ok: true, duplicate: Boolean(result.value.duplicate), commandId: result.value.commandId ?? null }
    },
  }

  const evidenceTool = {
    name: 'myteam_evidence',
    description:
      'Record a fact that lets the captain verify your work: what you did, or where the output is. ' +
      'Evidence is not a request and never enters the queue; without at least one piece the task cannot be completed.',
    parameters: {
      type: 'object',
      properties: {
        taskId: { type: 'string' },
        attemptId: { type: 'string' },
        kind: { type: 'string', enum: [...EVIDENCE_KINDS] },
        summary: { type: 'string', description: 'one sentence the captain can check against' },
        refPath: { type: 'string', description: 'for kind=file: the path of the artifact (inside .dsh-myteam/artifacts for large output)' },
        refHash: { type: 'string', description: 'for kind=file: sha256 of that file' },
        contentBytes: { type: 'integer', description: 'size of the content if it is large; over 64KB it must be written to a file and passed as refPath' },
      },
      required: ['taskId', 'attemptId', 'kind', 'summary'],
    },
    output: {
      schema: { type: 'object', properties: { ok: { type: 'boolean' } } },
      render: (_args, value) => {
        const v = /** @type {any} */ (value)
        return v?.ok
          ? text(`证据已记录（${v.evidenceId}）。`)
          : text(`记录失败：${v?.code ?? 'UNKNOWN'} — ${v?.message ?? ''}`)
      },
    },
    async execute(args, exec) {
      const ready = await prepare(/** @type {any} */ (exec)?.agent?.id)
      if (ready.error) return ready.error

      const input = /** @type {any} */ (args) ?? {}
      const result = await deps.member.recordEvidence(deps.runtime.projection, ready.actor, {
        taskId: input.taskId,
        attemptId: input.attemptId,
        kind: input.kind,
        summary: input.summary,
        ...(typeof input.refPath === 'string' ? { ref: { path: input.refPath, ...(input.refHash ? { hash: input.refHash } : {}) } } : {}),
        ...(Number.isInteger(input.contentBytes) ? { contentBytes: input.contentBytes } : {}),
      })
      if (!result.ok) return failure(result.error.code, result.error.message)
      return { ok: true, evidenceId: result.value.evidenceId ?? null }
    },
  }

  return [reportTool, evidenceTool]
}
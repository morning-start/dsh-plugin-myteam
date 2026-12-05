/**
 * run 领域的工具（4 个）。
 *
 * 只通过传入的 `build` / `deps` 装配，不 import 别的领域模块——领域之间的依赖为零。
 */

export function createRunTools(ctx) {
  const { build, deps, teamIdParam } = ctx
  return [
    build({
      name: 'myteam_run_create',
      description:
        'Create a planned workflow run. It does not start until a human approves the plan; ' +
        'pass the workflow revision/hash you are instantiating so the run can be reproduced later.',
      parameters: {
        type: 'object',
        properties: {
          runId: { type: 'string', description: 'omit to let the plugin mint one' },
          teamId: { type: 'string', description: 'defaults to the captain team' },
          workflowId: { type: 'string' },
          workflowRevision: { type: 'integer', description: 'the definition revision being instantiated' },
          workflowHash: { type: 'string', description: 'contentHash of that revision' },
          configRev: { type: 'integer' },
          completionCondition: { type: 'string', description: 'the human-readable condition; it is not machine-evaluated yet' },
        },
        required: ['workflowId', 'workflowRevision', 'workflowHash', 'configRev', 'completionCondition'],
      },
      async run(args, actor) {
        const teamId = args.teamId ?? actor.teamId
        if (typeof teamId !== 'string' || teamId === '') {
          return { ok: false, code: 'INVALID_PAYLOAD', message: 'run creation needs a teamId' }
        }
        const result = await deps.runs.createRun(deps.runtime.projection, actor, { ...args, teamId })
        if (!result.ok) return { ok: false, code: result.error.code, message: result.error.message }
        return { ok: true, runId: result.value.runId, message: `Run 已建（planned）：${result.value.runId}` }
      },
    }),

    build({
      name: 'myteam_run_update',
      description:
        'Change a run task map, completion condition, or config revision. A condition change must also pass completionRevision + 1.',
      parameters: {
        type: 'object',
        properties: {
          runId: { type: 'string' },
          completionCondition: { type: 'string' },
          completionRevision: { type: 'integer' },
          configRev: { type: 'integer' },
          taskMapDelta: {
            type: 'object',
            properties: {
              set: { type: 'array', items: { type: 'object', properties: { templateKey: { type: 'string' }, taskIds: { type: 'array', items: { type: 'string' } } }, required: ['templateKey', 'taskIds'] } },
              remove: { type: 'array', items: { type: 'string' } },
            },
          },
        },
        required: ['runId'],
      },
      async run(args, actor) {
        const result = await deps.runs.updateRun(deps.runtime.projection, actor, args)
        if (!result.ok) return { ok: false, code: result.error.code, message: result.error.message }
        return { ok: true, message: `Run 已更新：${args.runId}` }
      },
    }),

    build({
      name: 'myteam_run_cancel',
      description: 'Cancel a planned or running run. Tasks and events stay; this is not a delete.',
      parameters: {
        type: 'object',
        properties: { runId: { type: 'string' }, reason: { type: 'string' } },
        required: ['runId', 'reason'],
      },
      async run(args, actor) {
        const result = await deps.runs.cancelRun(deps.runtime.projection, actor, args)
        if (!result.ok) return { ok: false, code: result.error.code, message: result.error.message }
        return { ok: true, message: `Run 已取消：${args.runId}` }
      },
    }),

    build({
      name: 'myteam_run_complete',
      description:
        'Complete a run once every task in its taskMap is done. The completionCondition string is a human summary; ' +
        'v1 judges the structured taskMap, not the prose.',
      parameters: { type: 'object', properties: { runId: { type: 'string' } }, required: ['runId'] },
      async run(args, actor) {
        const result = await deps.runs.completeRun(deps.runtime.projection, actor, args)
        if (!result.ok) return { ok: false, code: result.error.code, message: result.error.message }
        return { ok: true, message: `Run 已完成：${args.runId}` }
      },
    })
  ]
}

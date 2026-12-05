/**
 * knowledge 领域的工具（4 个）。
 *
 * 只通过传入的 `build` / `deps` 装配，不 import 别的领域模块——领域之间的依赖为零。
 */

export function createKnowledgeTools(ctx) {
  const { build, deps, teamIdParam } = ctx
  return [
    build({
      name: 'myteam_knowledge_adopt',
      description: 'Adopt a proposed knowledge entry. It must carry at least one evidence id.',
      parameters: { type: 'object', properties: { knowledgeId: { type: 'string' } }, required: ['knowledgeId'] },
      async run(args, actor) {
        const result = await deps.knowledge.adoptKnowledge(deps.runtime.projection, actor, args)
        if (!result.ok) return { ok: false, code: result.error.code, message: result.error.message }
        return { ok: true, message: `知识已采纳：${args.knowledgeId}` }
      },
    }),

    build({
      name: 'myteam_knowledge_reject',
      description: 'Reject a proposed knowledge entry and say why.',
      parameters: {
        type: 'object',
        properties: { knowledgeId: { type: 'string' }, reason: { type: 'string' } },
        required: ['knowledgeId', 'reason'],
      },
      async run(args, actor) {
        const result = await deps.knowledge.rejectKnowledge(deps.runtime.projection, actor, args)
        if (!result.ok) return { ok: false, code: result.error.code, message: result.error.message }
        return { ok: true, message: `知识提案已拒绝：${args.knowledgeId}` }
      },
    }),

    build({
      name: 'myteam_knowledge_revise',
      description: 'Revise an adopted knowledge entry; body/title/evidence changes need a real reason in the event.',
      parameters: {
        type: 'object',
        properties: {
          knowledgeId: { type: 'string' },
          title: { type: 'string' },
          body: { type: 'string' },
          evidenceIds: { type: 'array', items: { type: 'string' } },
          summary: { type: 'string' },
        },
        required: ['knowledgeId'],
      },
      async run(args, actor) {
        const result = await deps.knowledge.reviseKnowledge(deps.runtime.projection, actor, args)
        if (!result.ok) return { ok: false, code: result.error.code, message: result.error.message }
        return { ok: true, message: `知识已修订：${args.knowledgeId}` }
      },
    }),

    build({
      name: 'myteam_knowledge_supersede',
      description: 'Mark an adopted entry as superseded by another adopted entry.',
      parameters: {
        type: 'object',
        properties: { knowledgeId: { type: 'string' }, byEntryId: { type: 'string' }, reason: { type: 'string' } },
        required: ['knowledgeId', 'byEntryId', 'reason'],
      },
      async run(args, actor) {
        const result = await deps.knowledge.supersedeKnowledge(deps.runtime.projection, actor, args)
        if (!result.ok) return { ok: false, code: result.error.code, message: result.error.message }
        return { ok: true, message: `知识已取代：${args.knowledgeId} → ${args.byEntryId}` }
      },
    })
  ]
}

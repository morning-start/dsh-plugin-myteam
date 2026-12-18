/**
 * 队长工具的装配：共享执行器（身份解析、build、失败映射）+ 六个领域工厂。
 *
 * 领域工厂之间没有 import；这里的顺序就是工具注册顺序，改顺序等于改行为，别动。
 */

import { resolvePrincipal } from '../../domain/identity.js'
import { failure, text } from './shared.js'
import { createEffectTools } from './effect.js'
import { createKnowledgeTools } from './knowledge.js'
import { createCaptainMessageTools } from './message.js'
import { createMemoryTools } from './memory.js'
import { createOrchestrationTools } from './orchestration.js'
import { createRunTools } from './run.js'
import { createTaskTools } from './task.js'
import { createTeamTools } from './team.js'

export function createCaptainTools(deps) {
  async function prepare(sessionId, { allowMember = false, bootstrap = false } = {}) {
    const refreshed = await deps.runtime.refresh()
    if (!refreshed?.ok) {
      return { error: failure(refreshed?.error?.code ?? 'STORE_READ_FAILED', refreshed?.error?.message ?? 'cannot refresh the projection') }
    }

    // **建队是自举动作**：团队还不存在时，没有任何会话能解析成"队长"——
    // 而建队这个动作本身就是产生队长的那个动作。所以它不要求先有身份，
    // 只要求"有一个会话"，身份由它自己建立（actor 就是那个会话）。
    if (bootstrap) {
      if (typeof sessionId !== 'string' || sessionId === '') {
        return { error: failure('NO_BINDING', 'creating a team needs a session to attribute it to') }
      }
      return { actor: { kind: 'captain', teamId: '', session: { host: 'dsh', id: sessionId }, generation: 1 } }
    }

    const actor = resolvePrincipal(deps.runtime.projection, sessionId ?? null)
    if (!actor) {
      return { error: failure('NO_BINDING', 'this session is not a MyTeam principal; only a captain or a member can use these tools') }
    }
    if (!allowMember && actor.kind !== 'captain') {
      return { error: failure('FORBIDDEN', 'only the captain does this; members report with myteam_report') }
    }
    return { actor }
  }

  /**
   * @param {object} spec
   * @param {string} spec.name
   * @param {string} spec.description
   * @param {object} spec.parameters
   * @param {(args: any, actor: any) => Promise<any>} spec.run
   * @param {{ allowMember?: boolean }} [spec.options]
   */
  function build(spec) {
    return {
      name: spec.name,
      description: spec.description,
      parameters: spec.parameters,
      output: {
        schema: { type: 'object', properties: { ok: { type: 'boolean' } } },
        render: (_args, value) => {
          const v = /** @type {any} */ (value)
          if (v?.ok) return text(v.message ?? '完成。')
          return text(`${spec.name} 失败：${v?.code ?? 'UNKNOWN'} — ${v?.message ?? ''}`)
        },
      },
      async execute(args, exec) {
        // 宿主把参数当第一参、exec 当第二参调用；旧版本有的地方按 `(args, actor, sessionId)`
        // 三个位置参数传，两种都要认，否则 sessionId 会丢、项目上下文绑不上（真机踩过）。
        const third = /** @type {any} */ (arguments)[2]
        const sessionId =
          /** @type {any} */ (exec)?.agent?.id ?? /** @type {any} */ (exec)?.sessionId ?? (typeof third === 'string' ? third : null)
        const ready = await prepare(sessionId, spec.options)
        if (ready.error) return ready.error
        try {
          const result = await spec.run(/** @type {any} */ (args) ?? {}, ready.actor, sessionId)
          if (result?.ok === false) return failure(result.code, result.message)
          return result
        } catch (cause) {
          // 适配层抛出来的（读文件失败等）也要变成值，不让它穿到 runner 去
          return failure('INTERNAL', cause instanceof Error ? cause.message : String(cause))
        }
      },
    }
  }

  const teamIdParam = { type: 'string', description: 'the team id; omit to let the plugin mint one' }
  const ctx = { build, deps, teamIdParam, prepare }
  // 装配顺序 = 原单文件里的顺序，行为（含工具顺序）保持不变：团队 → 任务 → 副作用 → 记忆 → 运行 → 知识 → 编排
  return [
    ...createTeamTools(ctx),
    ...createTaskTools(ctx),
    ...createEffectTools(ctx),
    ...createMemoryTools(ctx),
    ...createRunTools(ctx),
    ...createKnowledgeTools(ctx),
    ...createOrchestrationTools(ctx),
    ...createCaptainMessageTools(ctx),
  ]
}

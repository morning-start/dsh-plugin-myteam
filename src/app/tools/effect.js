/**
 * effect 领域的工具（2 个）。
 *
 * 只通过传入的 `build` / `deps` 装配，不 import 别的领域模块——领域之间的依赖为零。
 */

import { payloadHashOf } from '../../domain/effect.js'
import { failure } from './shared.js'

export function createEffectTools(ctx) {
  const { build, deps, teamIdParam } = ctx
  return [
    build({
      name: 'myteam_effect_request',
      description:
        'Claim an external side-effect by requestKey before doing it. ' +
        'Same key + same payload returns the first receipt and does NOT replay; same key + different payload is EFFECT_CONFLICT. ' +
        'After the external call succeeds or fails, settle it with myteam_effect_settle.',
      parameters: {
        type: 'object',
        properties: {
          requestKey: { type: 'string', description: 'idempotency key; one key = one intent' },
          payload: { type: 'object', description: 'what the external call will do; hashed for the duplicate check' },
        },
        required: ['requestKey', 'payload'],
      },
      async run(args, actor) {
        if (!deps.effects) return failure('STORE_READ_FAILED', 'the effect receipt store is not open, so a side effect cannot be claimed')
        const payloadHash = payloadHashOf(args.payload)
        const claimed = await deps.effects.request({ requestKey: args.requestKey, payloadHash })
        if (!claimed.ok) return failure(claimed.error.code, claimed.error.message)
        if (claimed.value.kind === 'duplicate') {
          return {
            ok: true,
            duplicate: true,
            requestKey: args.requestKey,
            receipt: claimed.value.receipt,
            message: `重复请求：${args.requestKey} 已经登记过同一份 payload，返回第一次回执，不重放`,
          }
        }
        return {
          ok: true,
          duplicate: false,
          requestKey: args.requestKey,
          receipt: claimed.value.receipt,
          message: `已登记副作用：${args.requestKey}（做外呼，完成后用 myteam_effect_settle 收口）`,
        }
      },
    }),

    build({
      name: 'myteam_effect_settle',
      description: 'Settle a claimed effect: accepted / completed / failed. Illegal edges are refused and nothing is written.',
      parameters: {
        type: 'object',
        properties: {
          requestKey: { type: 'string' },
          status: { type: 'string', enum: ['accepted', 'completed', 'failed'] },
          result: { type: 'object', description: 'what the external call answered' },
        },
        required: ['requestKey', 'status'],
      },
      async run(args) {
        if (!deps.effects) return failure('STORE_READ_FAILED', 'the effect receipt store is not open, so nothing can be settled')
        const settled = await deps.effects.transition({ requestKey: args.requestKey, to: args.status, result: args.result })
        if (!settled.ok) return failure(settled.error.code, settled.error.message)
        return { ok: true, requestKey: args.requestKey, status: args.status, message: `副作用已收口：${args.requestKey} → ${args.status}` }
      },
    })
  ]
}

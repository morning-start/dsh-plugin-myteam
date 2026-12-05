/**
 * memory 领域的工具（3 个）。
 *
 * 只通过传入的 `build` / `deps` 装配，不 import 别的领域模块——领域之间的依赖为零。
 */

import { failure } from './shared.js'

export function createMemoryTools(ctx) {
  const { build, deps, teamIdParam, prepare } = ctx
  return [
    build({
      name: 'myteam_memory_open',
      description:
        'Open a team memory bank (captain only). "writers" lists the members allowed to write into it; ' +
        'empty means only the captain writes. Opening the same bank twice is refused.',
      parameters: {
        type: 'object',
        properties: {
          bankId: { type: 'string', description: 'omit to let the plugin mint one' },
          title: { type: 'string', description: 'a human name for the bank, e.g. "结算页模块化"' },
          teamId: { type: 'string', description: 'defaults to the captain team' },
          writers: { type: 'array', items: { type: 'string' }, description: 'member ids allowed to write' },
        },
        required: [],
      },
      async run(args, actor, sessionId) {
        const ready = await prepare(sessionId)
        if (ready.error) return ready.error
        if (!deps.memory) return failure('STORE_READ_FAILED', 'the memory store is not open, so no bank can be created')
        const teamId = args.teamId ?? actor.teamId
        if (typeof teamId !== 'string' || teamId === '') {
          return failure('INVALID_PAYLOAD', 'opening a team bank needs a teamId')
        }
        const result = await deps.memory.openBank({
          id: args.bankId ?? deps.ids.next('bank'),
          title: args.title,
          scope: 'team',
          teamId,
          ownerId: teamId,
          writers: args.writers ?? [],
          actor,
        })
        if (!result.ok) return failure(result.error.code, result.error.message)
        const label = result.value?.title ?? result.value?.id
        return { ok: true, bankId: result.value?.id ?? null, message: `记忆库已开：${label}` }
      },
    }),

    build({
      name: 'myteam_memory_write',
      description: 'Write one entry into a memory bank. The captain may write into any bank; a member only into its own or a team bank that lists it in writers.',
      parameters: {
        type: 'object',
        properties: {
          bankId: { type: 'string' },
          body: { type: 'string' },
          source: { type: 'string', description: 'what this came from, e.g. a task id (hindsight)' },
          entryId: { type: 'string', description: 'omit to let the plugin mint one' },
        },
        required: ['bankId', 'body'],
      },
      async run(args, actor, sessionId) {
        const ready = await prepare(sessionId)
        if (ready.error) return ready.error
        if (!deps.memory) return failure('STORE_READ_FAILED', 'the memory store is not open, so nothing can be written')
        const result = await deps.memory.writeEntry({
          id: args.entryId ?? deps.ids.next('entry'),
          bankId: args.bankId,
          body: args.body,
          source: args.source,
          actor,
        })
        if (!result.ok) return failure(result.error.code, result.error.message)
        return { ok: true, entryId: result.value?.id ?? null, message: `记忆已写入：${result.value?.id}` }
      },
    }),

    build({
      name: 'myteam_memory_archive',
      description: 'Archive a memory bank. Archived banks stay readable but accept no new entries; the captain can archive.',
      parameters: {
        type: 'object',
        properties: { bankId: { type: 'string' } },
        required: ['bankId'],
      },
      async run(args, actor, sessionId) {
        const ready = await prepare(sessionId)
        if (ready.error) return ready.error
        if (!deps.memory) return failure('STORE_READ_FAILED', 'the memory store is not open, so nothing can be archived')
        const result = await deps.memory.archiveBank({ bankId: args.bankId, actor })
        if (!result.ok) return failure(result.error.code, result.error.message)
        return { ok: true, message: `记忆库已归档：${args.bankId}` }
      },
    })
  ]
}

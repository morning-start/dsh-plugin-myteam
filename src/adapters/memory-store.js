/**
 * MemoryBank / MemoryEntry 的存储适配器（04 §3.16 MB1–MB5，Q6 口径见契约 01）。
 *
 * ## 为什么是独立存储，不是事件
 *
 * 记忆的正文复制进事件流会变成第二份真源（契约 01 那张表的第一行）。所以它走宿主的
 * `storageDomain`，两张表：`banks` 与 `entries`；`canWrite` / `canRead` 这类判断全部在
 * `domain/memory.js`（纯函数），这里只负责读写与"不猜"的错误形状。
 *
 * ## Q6（2026-12-04 定）
 *
 * `writers` **只由队长配置**：`openBank` / `archiveBank` 要队长；`writeEntry` 先过 `canWrite`，
 * 所以成员即使知道 bankId 也加不了自己。成员给自己加写权限的唯一办法是让队长改 writers。
 */

import { fail, ok } from '../kernel/result.js'
import { canWrite } from '../domain/memory.js'
import { PERMISSIVE_SCHEMA } from './event-store.js'
import { createFileTable } from './file-table.js'
import { join } from 'node:path'

export const MEMORY_DOMAIN = 'myteam_memory'
export const MEMORY_BANKS = 'banks'
export const MEMORY_ENTRIES = 'entries'

export const MEMORY_SPEC = Object.freeze({
  name: MEMORY_DOMAIN,
  version: 1,
  layout: 'per-record',
  tables: Object.freeze({
    [MEMORY_BANKS]: Object.freeze({ valueSchema: PERMISSIVE_SCHEMA }),
    [MEMORY_ENTRIES]: Object.freeze({ valueSchema: PERMISSIVE_SCHEMA }),
  }),
})

/** @param {any} actor */
const isCaptain = (actor) => actor?.kind === 'captain'

/**
 * @param {{ banks: import('./event-store.js').KvTable, entries: import('./event-store.js').KvTable,
 *           clock?: () => number }} deps
 */
export function createMemoryStore(deps) {
  const clock = deps.clock ?? (() => Date.now())

  /** @param {string} bankId */
  async function readBank(bankId) {
    const bank = await deps.banks.get(bankId)
    return bank === undefined ? null : bank
  }

  /**
   * 开一个 bank。`writers` 只允许由队长给（Q6）；member bank 由本人开。
   * @param {{ id: string, scope: 'team' | 'member', teamId: string, ownerId: string,
   *           writers?: readonly string[], actor: any }} spec
   */
  async function openBank(spec) {
    if (spec.scope === 'team' && !isCaptain(spec.actor)) {
      return fail('FORBIDDEN', 'only the captain can open a team memory bank, and only the captain sets its writers')
    }
    if (spec.scope === 'member' && !(spec.actor?.kind === 'member' && spec.actor.memberId === spec.ownerId)) {
      return fail('FORBIDDEN', 'a member bank can only be opened by its owner')
    }
    if (spec.scope !== 'team' && spec.scope !== 'member') {
      return fail('INVALID_PAYLOAD', 'memory bank scope must be "team" or "member"')
    }

    const existing = await readBank(spec.id)
    if (existing !== null) {
      return fail('INVALID_PAYLOAD', `memory bank "${spec.id}" already exists`)
    }

    const bank = {
      id: spec.id,
      scope: spec.scope,
      teamId: spec.teamId,
      ownerId: spec.ownerId,
      // 名字是给人看的（设计稿里是「结算页模块化」这种）；没填就留 null，UI 退回 id。
      title: typeof spec.title === 'string' && spec.title.trim() !== '' ? spec.title.trim() : null,
      writers: [...new Set(spec.writers ?? [])],
      createdAt: clock(),
    }
    await deps.banks.put(spec.id, bank)
    return ok(bank)
  }

  /**
   * 给 team bank 改 writers —— 只有队长能改（Q6 的那一条写路径）。
   * @param {{ bankId: string, writers: readonly string[], actor: any }} spec
   */
  async function setWriters(spec) {
    const bank = await readBank(spec.bankId)
    if (bank === null) return fail('NOT_FOUND', `memory bank "${spec.bankId}" does not exist`)
    if (bank.scope !== 'team') return fail('INVALID_PAYLOAD', 'writers only apply to a team bank')
    if (!isCaptain(spec.actor)) return fail('FORBIDDEN', 'only the captain can change a team bank\'s writers, so a member cannot grant itself write access')
    if (bank.archivedAt !== undefined) return fail('INVALID_TRANSITION', 'an archived bank accepts no changes')

    const next = { ...bank, writers: [...new Set(spec.writers)] }
    await deps.banks.put(spec.bankId, next)
    return ok(next)
  }

  /**
   * 写一条记忆。`canWrite` 是唯一的门：成员不在 writers 里就只能读。
   * @param {{ id: string, bankId: string, body: string, actor: any, source?: string }} spec
   */
  async function writeEntry(spec) {
    const bank = await readBank(spec.bankId)
    if (bank === null) return fail('NOT_FOUND', `memory bank "${spec.bankId}" does not exist`)
    if (typeof spec.body !== 'string' || spec.body.trim() === '') {
      return fail('INVALID_PAYLOAD', 'a memory entry needs a non-empty body')
    }
    if (!canWrite(bank, spec.actor)) {
      return fail('FORBIDDEN', 'this actor cannot write to that memory bank')
    }

    const entry = {
      id: spec.id,
      bankId: spec.bankId,
      body: spec.body,
      source: spec.source ?? null,
      actorKind: spec.actor?.kind ?? 'unknown',
      createdAt: clock(),
    }
    await deps.entries.put(spec.id, entry)
    return ok(entry)
  }

  /** @param {string} bankId */
  async function listEntries(bankId) {
    const keys = await deps.entries.keys()
    /** @type {any[]} */
    const found = []
    for (const key of keys) {
      const entry = await deps.entries.get(key)
      if (entry && entry.bankId === bankId) found.push(entry)
    }
    found.sort((a, b) => a.createdAt - b.createdAt || String(a.id).localeCompare(String(b.id)))
    return ok(found)
  }

  /** 面板要列 bank：按 team / owner 过滤交给调用方，这里只如实返回全部。 */
  async function listBanks() {
    const keys = await deps.banks.keys()
    /** @type {any[]} */
    const found = []
    for (const key of keys) {
      const bank = await deps.banks.get(key)
      if (bank) found.push(bank)
    }
    found.sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0) || String(a.id).localeCompare(String(b.id)))
    return ok(found)
  }

  /**
   * 归档（不删：MB4/MB5 说归档后不删，但不再接受新记忆）。
   * @param {{ bankId: string, actor: any }} spec
   */
  async function archiveBank(spec) {
    const bank = await readBank(spec.bankId)
    if (bank === null) return fail('NOT_FOUND', `memory bank "${spec.bankId}" does not exist`)
    if (bank.archivedAt !== undefined) return ok(bank) // 幂等
    if (!isCaptain(spec.actor)) return fail('FORBIDDEN', 'only the captain can archive a bank')

    const next = { ...bank, archivedAt: clock() }
    await deps.banks.put(spec.bankId, next)
    return ok(next)
  }

  return { readBank, openBank, setWriters, writeEntry, listEntries, listBanks, archiveBank }
}

/**
 * 打开**项目目录**里的记忆库（一个工作区一份）：`<root>/.myteam/memory/{banks,entries}/`。
 *
 * 与 `openMemoryStore` 的区别只在落点——宿主 profile 的 storageDomain 是全进程共享的，
 * 而记忆是项目级内容，必须跟着工作区走。
 * @param {string} dir 记忆目录（`<root>/.myteam/memory`）
 * @param {{ onWarn?: (warning: { code: string, message: string }) => void }} [options]
 */
export async function openFileMemoryStore(dir, options = {}) {
  return ok(
    createMemoryStore({
      banks: createFileTable(join(dir, MEMORY_BANKS)),
      entries: createFileTable(join(dir, MEMORY_ENTRIES)),
      onWarn: options.onWarn,
    }),
  )
}

/**
 * 打开记忆存储域。域名单开（和事件域一样）：第二次 open 会 `PROJECT_WRITE_BLOCKED`，
 * 调用方应当把它当作"这个实例只读"，而不是崩掉整个插件。
 * @param {{ open: (spec: object) => Promise<{ table: (name: string) => any }> }} storageDomain
 */
export async function openMemoryStore(storageDomain) {
  let domain
  try {
    domain = await storageDomain.open(MEMORY_SPEC)
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause)
    if (/already open/i.test(message)) {
      return fail('PROJECT_WRITE_BLOCKED', `the memory domain "${MEMORY_DOMAIN}" is already open in this host`)
    }
    return fail('STORE_READ_FAILED', `could not open the memory domain: ${message}`)
  }

  const banks = domain.table(MEMORY_BANKS)
  const entries = domain.table(MEMORY_ENTRIES)
  if (!banks || !entries) return fail('STORE_READ_FAILED', 'the memory domain did not provide both tables')

  return ok(createMemoryStore({ banks, entries }))
}
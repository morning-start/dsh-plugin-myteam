/**
 * 十一个端口的假实现（批 1）。
 *
 * 假实现不是"随便返回个值"，它必须**诚实表达契约**：
 *  - 该失败的地方要失败（不能永远成功，否则用例测不出错误路径）；
 *  - 该幂等的地方要幂等（事件 key 重复即覆盖，E1）；
 *  - 该记数的地方要记数（测试要能断言"写了几次""有没有多写一次"）。
 *
 * 放 test/ 下而不是 src/：这些不该进发布包，也不该被业务代码 import。
 * 装配真适配器时，它们就是那几个适配器的验收基准。
 */

import { createHash } from 'node:crypto'
import { promises as fs } from 'node:fs'
import { dirname, join } from 'node:path'

import { fail, ok } from '../../src/ports/ports.js'
import { sortEvents } from '../../src/kernel/order.js'

/**
 * P1 事件存储 —— 内存版。
 * key 相同即覆盖（E1），所以重放不会双记；`appends` 记的是**调用次数**，
 * 用来断言"一个业务动作只有一次写"（C3）。
 */
export class MemoryEventStore {
  /** @type {Map<string, import('../../src/kernel/types.js').EventRecord>} */
  #byKey = new Map()
  /** 每次 append/appendMany 记一笔，测试用它数写次数 */
  appends = 0

  /** @param {Iterable<import('../../src/kernel/types.js').EventRecord>} [seed] */
  constructor(seed = []) {
    for (const event of seed) this.#byKey.set(event.key, event)
  }

  /** @param {import('../../src/kernel/types.js').EventRecord} event */
  async append(event) {
    this.appends += 1
    this.#byKey.set(event.key, event)
    return ok(undefined)
  }

  /** @param {readonly import('../../src/kernel/types.js').EventRecord[]} events */
  async appendMany(events) {
    this.appends += 1
    for (const event of events) this.#byKey.set(event.key, event)
    return ok(undefined)
  }

  async scanAll() {
    return ok(sortEvents(this.#byKey.values()))
  }

  get size() {
    return this.#byKey.size
  }

  /** @param {string} key */
  has(key) {
    return this.#byKey.has(key)
  }
}

/**
 * P2 定义存储 —— 内存版。
 * 和文件版一样：不存在就抛 ENOENT，坏形状抛 CONFIG_CORRUPT。
 * `writes` 记写次数，用来断言"读路径绝不写"。
 */
export class MemoryDefinitionStore {
  /** @type {Map<string, unknown>} */
  #files = new Map()
  writes = 0

  /** 相对路径一律用 `/` 分隔，避免与 Windows 的 `\` 混用。 */
  static normalize(relPath) {
    return relPath.replace(/\\/g, '/').replace(/^\/+/, '')
  }

  /** @param {string} relPath */
  async read(relPath) {
    const key = MemoryDefinitionStore.normalize(relPath)
    if (!this.#files.has(key)) {
      const error = new Error(`definition not found: ${key}`)
      // @ts-expect-error 约定：错误上挂 code
      error.code = 'ENOENT'
      throw error
    }
    return structuredClone(this.#files.get(key))
  }

  /** @param {string} relDir */
  async list(relDir) {
    const prefix = `${MemoryDefinitionStore.normalize(relDir).replace(/\/+$/, '')}/`
    return [...this.#files.keys()]
      .filter((key) => key.startsWith(prefix) && !key.slice(prefix.length).includes('/') && key.endsWith('.json'))
      .map((key) => key.slice(prefix.length))
      .sort()
  }

  /** @param {string} relPath @param {unknown} value */
  async write(relPath, value) {
    this.writes += 1
    this.#files.set(MemoryDefinitionStore.normalize(relPath), structuredClone(value))
  }

  /** @param {string} relPath */
  async remove(relPath) {
    return this.#files.delete(MemoryDefinitionStore.normalize(relPath))
  }
}

/**
 * P3 时钟 —— 冻结版。
 * `advance` 是测试专用的口子，不在端口里（P3 只有 now）。
 */
export class FrozenClock {
  /** @param {number} [at] */
  constructor(at = 1_700_000_000_000) {
    this.current = at
  }

  now() {
    return this.current
  }

  /** @param {number} ms */
  advance(ms) {
    this.current += ms
    return this.current
  }
}

/**
 * P4 标识 —— 顺序版。
 * 产出的 id 必须是 kebab-case（`ID_PATTERN`），否则事件 key 会被存储层拒掉（08 F1）。
 */
export class SeqIds {
  /** @type {Map<string, number>} */
  #counters = new Map()

  /** @param {string} prefix */
  next(prefix) {
    const n = (this.#counters.get(prefix) ?? 0) + 1
    this.#counters.set(prefix, n)
    return `${prefix}-${n}`
  }
}

/**
 * P5 身份 —— 查表版。
 * 没登记的会话一律返回 null（"不认识你"），绝不返回一个猜出来的身份（C6）。
 */
export class FakeIdentity {
  /** @type {Map<string, import('../../src/kernel/types.js').ActorRef>} */
  #bySession = new Map()

  /** @param {import('../../src/kernel/types.js').ActorRef} actor @param {string} sessionId */
  bind(actor, sessionId) {
    this.#bySession.set(sessionId, actor)
    return this
  }

  /** @param {import('../../src/kernel/types.js').SessionRef} session */
  async resolvePrincipal(session) {
    return this.#bySession.get(session.id) ?? null
  }
}

/**
 * P6 Agents —— 什么都起不来的版本。
 *
 * 它**必须失败**：批 7 之前没有真适配器，如果这里假装成功，
 * 上层就会以为成员已经存在，然后在别处崩得更难看。
 */
export class NoAgents {
  /** 记录被请求过的 spawn，便于断言"上层确实想开会话" */
  /** @type {object[]} */
  attempts = []

  /** @param {object} spec */
  async spawn(spec) {
    this.attempts.push(spec)
    return fail('AGENT_SPAWN_FAILED', 'no agent adapter in this build; real sessions arrive in batch 7')
  }

  /** @param {import('../../src/kernel/types.js').SessionRef} _session */
  async release(_session) {
    return ok(undefined)
  }

  /** @param {import('../../src/kernel/types.js').SessionRef} _session */
  async resume(_session) {
    return ok(null)
  }

  /** @param {import('../../src/kernel/types.js').SessionRef} _session @param {string} _reason */
  async interrupt(_session, _reason) {
    return ok(false)
  }
}

/**
 * P7 会话变更 —— 预置版。
 * 区间是**闭区间** `[fromSeq, toSeq]`（T9），不是半开。
 */
export class StaticChangeLog {
  /** @type {{ sessionId: string, seq: number, path: string }[]} */
  #entries = []

  /** @param {string} sessionId @param {number} seq @param {readonly string[]} paths */
  record(sessionId, seq, paths) {
    for (const path of paths) this.#entries.push({ sessionId, seq, path })
    return this
  }

  /** @param {import('../../src/kernel/types.js').SessionRef} session @param {number} fromSeq @param {number} toSeq */
  async changedFiles(session, fromSeq, toSeq) {
    if (toSeq < fromSeq) return []
    return [
      ...new Set(
        this.#entries
          .filter((entry) => entry.sessionId === session.id && entry.seq >= fromSeq && entry.seq <= toSeq)
          .map((entry) => entry.path),
      ),
    ]
  }
}

/**
 * P8 人类确认 —— 自动放行版。
 *
 * 只在测试里用。它仍然是**有状态的**：token 只能用一次、会过期，
 * 因为"确认可以重放"这件事本身就是漏洞（C29）。
 */
export class AutoApproval {
  /** @type {Map<string, { target: string, expiresAt: number }>} */
  #tokens = new Map()
  /** @type {FrozenClock} */
  #clock
  #seq = 0

  /** @param {FrozenClock} clock */
  constructor(clock) {
    this.#clock = clock
  }

  /** @param {{ action: string, target: string, summary: string }} intent */
  async request(intent) {
    this.#seq += 1
    const token = `approval-${this.#seq}`
    const expiresAt = this.#clock.now() + 5 * 60 * 1000
    this.#tokens.set(token, { target: intent.target, expiresAt })
    return { token, expiresAt }
  }

  /** @param {string} token @param {string} target */
  async verify(token, target) {
    const record = this.#tokens.get(token)
    if (!record) return false
    // 一次性：验过即作废，无论成败
    this.#tokens.delete(token)
    if (record.target !== target) return false
    return record.expiresAt > this.#clock.now()
  }
}

/**
 * P9 包编解码 —— 目录版。
 *
 * 真逻辑只做一件事：**内容哈希**。D22 说包可以带历史也可以不带，
 * 所以哈希只覆盖 `manifest.payload`（定义），历史单独用一个文件带，互不干扰。
 * 哈希不符即 `PACK_CORRUPT`，不猜半截。
 */
export class DirCodec {
  /** @param {object} pack @param {string} dir */
  async encode(pack, dir) {
    const manifest = {
      schemaVersion: pack.schemaVersion ?? 1,
      includesHistory: Boolean(pack.includesHistory),
      contentHash: hashOf(pack.manifest),
    }
    await fs.mkdir(dir, { recursive: true })
    await writeFile(join(dir, 'manifest.json'), manifest)
    await writeFile(join(dir, 'pack.json'), pack.manifest)
    if (pack.includesHistory) await writeFile(join(dir, 'history.json'), pack.history ?? [])
    else await fs.rm(join(dir, 'history.json'), { force: true })
  }

  /** @param {string} dir */
  async decode(dir) {
    let manifest
    let payload
    try {
      manifest = JSON.parse(await fs.readFile(join(dir, 'manifest.json'), 'utf8'))
      payload = JSON.parse(await fs.readFile(join(dir, 'pack.json'), 'utf8'))
    } catch (error) {
      throw Object.assign(new Error(`pack is unreadable: ${/** @type {Error} */ (error).message}`), {
        code: 'PACK_CORRUPT',
      })
    }
    if (hashOf(payload) !== manifest.contentHash) {
      throw Object.assign(new Error('pack contentHash does not match its payload'), { code: 'PACK_CORRUPT' })
    }
    const history = manifest.includesHistory
      ? JSON.parse(await fs.readFile(join(dir, 'history.json'), 'utf8'))
      : undefined
    return { schemaVersion: manifest.schemaVersion, includesHistory: manifest.includesHistory, manifest: payload, history }
  }
}

/**
 * P10 会话事实 —— 内存版。
 * `alive` 是"宿主现在还说这个会话在"；它**不代表任务成功**，别拿它当结论。
 */
export class FakeSessions {
  /** @type {Map<string, { teamId: string, alive: boolean, seq: number }>} */
  #sessions = new Map()

  /** @param {import('../../src/kernel/types.js').SessionRef} session @param {{ teamId: string, alive?: boolean, seq?: number }} state */
  set(session, state) {
    this.#sessions.set(session.id, { teamId: state.teamId, alive: state.alive ?? true, seq: state.seq ?? 0 })
    return this
  }

  /** @param {import('../../src/kernel/types.js').SessionRef} session @param {number} seq */
  advanceSeq(session, seq) {
    const state = this.#sessions.get(session.id)
    if (state) state.seq = seq
    return this
  }

  /** @param {import('../../src/kernel/types.js').SessionRef} session */
  async alive(session) {
    return this.#sessions.get(session.id)?.alive ?? false
  }

  /** @param {import('../../src/kernel/types.js').SessionRef} session */
  async currentSeq(session) {
    return this.#sessions.get(session.id)?.seq ?? 0
  }

  /** @param {string} teamId */
  async listFor(teamId) {
    return [...this.#sessions.entries()]
      .filter(([, state]) => state.teamId === teamId)
      .map(([id]) => ({ host: 'dsh', id }))
  }
}

/**
 * P11 工作区文件清单 —— 预置版。`list` 按前缀过滤，模拟"只看某个子树"。
 */
export class StaticFiles {
  /** @type {string[]} */
  #files

  /** @param {readonly string[]} [files] */
  constructor(files = []) {
    this.#files = [...files].sort()
  }

  /** @param {string} prefix */
  async list(prefix) {
    // 前后斜杠都削掉：`src`、`src/`、`/src`、`src\` 必须等价，
    // 否则调用方按平台习惯写路径就会拿到空列表（这个 bug 真出现过）。
    const normalized = prefix.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')
    if (!normalized) return [...this.#files]
    return this.#files.filter((path) => path === normalized || path.startsWith(`${normalized}/`))
  }
}

/** @param {string} path @param {unknown} value */
async function writeFile(path, value) {
  await fs.mkdir(dirname(path), { recursive: true })
  await fs.writeFile(path, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
}

/** @param {unknown} value */
function hashOf(value) {
  return `sha256:${createHash('sha256').update(JSON.stringify(value)).digest('hex')}`
}

/**
 * 端口名 → 假实现工厂。`fakes.test.js` 拿它逐个检查"方法一个不少"。
 * 用工厂而不是单例：每个用例要一份干净的，不能共享状态。
 */
export const FAKE_FACTORIES = Object.freeze({
  EventStore: () => new MemoryEventStore(),
  DefinitionStore: () => new MemoryDefinitionStore(),
  Clock: () => new FrozenClock(),
  Ids: () => new SeqIds(),
  Identity: () => new FakeIdentity(),
  Agents: () => new NoAgents(),
  ChangeLog: () => new StaticChangeLog(),
  Approval: () => new AutoApproval(new FrozenClock()),
  PackCodec: () => new DirCodec(),
  Sessions: () => new FakeSessions(),
  WorkspaceFiles: () => new StaticFiles(),
})
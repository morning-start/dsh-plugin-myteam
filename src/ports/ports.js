/**
 * 十一个端口 —— 只声明"我们需要什么能力"，不规定"从哪来"（06）。
 *
 * 纪律（06 §3）：
 *  B1 宿主类型不得越过这里：本文件不 import 任何宿主模块
 *  B2 每个端口 ≤ 5 个方法
 *  B3 端口必须能失败：用结果类型表达，不许 undefined 当失败
 *  B4 端口不含业务规则
 *
 * 失败统一形状：`{ ok: true, value }` | `{ ok: false, error: { code, message, retryable } }`
 * —— 定义在 [result.js](result.js)，与 C13 及 [contracts/02 §0](../docs/contracts/02-错误码.md) 一致。
 * 对应 contracts/02 的错误码（适配器负责把宿主异常翻成 code）。
 */

/**
 * P1 运行态存储。一次业务动作 = 一次 append（C3）。
 *
 * 三个方法都返回 `Result`，不返回裸值也不抛：写入会失败（`STORE_WRITE_FAILED`），
 * 读取会失败（`STORE_READ_FAILED`），按 B3 必须能用结果表达失败。
 *
 * @typedef {object} EventStore
 * @property {(event: import('../kernel/types.js').EventRecord) => Promise<import('../kernel/result.js').Result<void>>} append
 * @property {(events: readonly import('../kernel/types.js').EventRecord[]) => Promise<import('../kernel/result.js').Result<void>>} appendMany  不是事务；失败即整域作废（01 §3.3.1）
 * @property {() => Promise<import('../kernel/result.js').Result<import('../kernel/types.js').EventRecord[]>>} scanAll  已按 orderKey 排好；必须忽略 .{uuid}.tmp（01 §3.6 规则 6）
 */

/**
 * P2 定义存储（文件）。
 * @typedef {object} DefinitionStore
 * @property {(relPath: string) => Promise<unknown>} read        读 + 校验，坏配置抛错（C8）
 * @property {(relDir: string) => Promise<string[]>} list
 * @property {(relPath: string, value: unknown) => Promise<void>} write   必须走 writeJsonAtomic
 * @property {(relPath: string) => Promise<boolean>} remove
 */

/**
 * P3 时钟（C16：时间只来自一处）。
 * @typedef {object} Clock
 * @property {() => number} now
 */

/**
 * P4 标识。事件 key 不在这里生成（那是 domain/types 的事）。
 * @typedef {object} Ids
 * @property {(prefix: string) => string} next     产出合法实体 id（[a-z0-9-]）
 */

/**
 * P5 身份解析（C6：参数里的身份不可信）。
 * @typedef {object} Identity
 * @property {(session: import('../kernel/types.js').SessionRef) => Promise<import('../kernel/types.js').ActorRef | null>} resolvePrincipal
 */

/**
 * P6 Agents —— 两种主体，两个机制（D34）：
 *   成员（角色聘任）= createAgent + setup：独立人格/工具面，上下文可控
 *   分身（同角色并行）= fork：继承本体人格与工具，这正是想要的；写集靠 guard 切片
 *
 * 适配器必须回报 `presetApplied` / `inheritedContext`，让上层**不依赖假设**——
 * 内置 fork provider 的 `capabilities.agentPreset` 是 false，如果上层假装它有，
 * 等到批 7 才发现成员人格根本没生效。
 *
 * @typedef {object} Agents
 * @property {(spec: object) => Promise<import('../kernel/result.js').Result<{ session: import('../kernel/types.js').SessionRef, presetApplied: boolean, inheritedContext: boolean }>>} spawn
 * @property {(session: import('../kernel/types.js').SessionRef) => Promise<import('../kernel/result.js').Result<void>>} release
 * @property {(session: import('../kernel/types.js').SessionRef) => Promise<import('../kernel/result.js').Result<import('../kernel/types.js').SessionRef | null>>} resume
 * @property {(session: import('../kernel/types.js').SessionRef, reason: string) => Promise<import('../kernel/result.js').Result<boolean>>} interrupt   只用于打断/撤销（06 §2.1），不是常规协调
 */

/**
 * P7 会话变更（F16 越界核对的唯一数据源）。
 * @typedef {object} ChangeLog
 * @property {(session: import('../kernel/types.js').SessionRef, fromSeq: number, toSeq: number) => Promise<readonly string[]>} changedFiles
 */

/**
 * P8 人类确认（C29 / D19）。
 * @typedef {object} Approval
 * @property {(intent: { action: string, target: string, summary: string }) => Promise<{ token: string, expiresAt: number }>} request
 * @property {(token: string, target: string) => Promise<boolean>} verify
 */

/**
 * P9 包编解码（D22：历史可选）。
 * @typedef {object} PackCodec
 * @property {(pack: object, dir: string) => Promise<void>} encode
 * @property {(dir: string) => Promise<object>} decode        校验 contentHash，不符即 Corrupt
 */

/**
 * P10 会话事实（D28）：Attempt.fromSeq/toSeq、队长离线、成员丢失都靠它。
 * @typedef {object} Sessions
 * @property {(session: import('../kernel/types.js').SessionRef) => Promise<boolean>} alive
 * @property {(session: import('../kernel/types.js').SessionRef) => Promise<number>} currentSeq
 * @property {(teamId: string) => Promise<readonly import('../kernel/types.js').SessionRef[]>} listFor
 */

/**
 * P11 工作区文件清单（D29）：suggestZones 的输入。
 * @typedef {object} WorkspaceFiles
 * @property {(prefix: string) => Promise<readonly string[]>} list
 */

/**
 * 端口方法表 —— 端口的**可执行契约**。
 *
 * 这张表有三个用处，缺一不可：
 *  1. 机械检查"每个端口都有假实现、且假实现一个方法都不少"（test/fakes.test.js）；
 *  2. 机械检查 B2（每端口 ≤ 5 个方法）——加方法时先撞这里的上限；
 *  3. 适配器按它自查，避免"宿主有这个能力但我们忘了接"。
 *
 * 加端口 / 加方法必须同时改 06 §2 与这里，否则测试红。
 */
export const PORT_METHODS = Object.freeze({
  EventStore: Object.freeze(['append', 'appendMany', 'scanAll']),
  DefinitionStore: Object.freeze(['read', 'list', 'write', 'remove']),
  Clock: Object.freeze(['now']),
  Ids: Object.freeze(['next']),
  Identity: Object.freeze(['resolvePrincipal']),
  Agents: Object.freeze(['spawn', 'release', 'resume', 'interrupt']),
  ChangeLog: Object.freeze(['changedFiles']),
  Approval: Object.freeze(['request', 'verify']),
  PackCodec: Object.freeze(['encode', 'decode']),
  Sessions: Object.freeze(['alive', 'currentSeq', 'listFor']),
  WorkspaceFiles: Object.freeze(['list']),
})

/** 端口清单 —— 由 PORT_METHODS 派生，避免两张表打架。 */
export const PORT_NAMES = Object.freeze(Object.keys(PORT_METHODS))

/** 每个端口的方法上限（06 B2）。 */
export const MAX_PORT_METHODS = 5

/**
 * 失败结果的唯一构造点现在在 result.js —— 这里只做转出，方便适配器一处 import。
 * 域层直接 import result.js，不 import 本文件（端口不该被域依赖）。
 */
export { fail, ok } from '../kernel/result.js'
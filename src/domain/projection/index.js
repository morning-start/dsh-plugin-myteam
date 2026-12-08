/**
 * 投影 fold（04 §3.10 / D18）—— 事件的**唯一**读者，也是状态唯一的来处。
 *
 * 落盘的只有事件；任务、成员、命令、证据全部是这里 fold 出来的。所以它有两条硬纪律：
 *
 *  1. **不猜。** 断号、类型不认识、升级不上去、非法转移 —— 一律把**那个实体**标成
 *     `unavailable` 并写明原因，绝不返回"看起来正常"的半截数据（契约 02 纪律 5 / P4）。
 *     一个实体坏了不该拖垮整个项目（PJ3：`degraded` 能干活，`blocked` 才不能）。
 *  2. **一个转移只有一处定义。** 状态机的边来自 `task-machine.js` 的 `TRANSITIONS`，
 *     reducer 只问 `canApply`，不自己再抄一张表。抄一张，迟早两张不一样。
 *
 * ## 顺序：跨实体按 `orderKey`，实体内部按 `revision`
 *
 * E3 说 fold 一律用 `orderKey`。但 `orderKey` 第一段是 `at`——时钟一旦回拨，
 * 同一实体的 rev2 就可能排在 rev1 前面，被误判成断号。
 * 所以：**跨实体用 orderKey（事件之间的先后），实体内部用 revision（它自己的序号）**。
 * 这两件事本来就不是一回事。
 *
 * ## 为什么不用"按实体分组 fold"
 *
 * 分组很诱人（每个实体独立，写起来舒服），但 `task.completed` 要数这个任务有没有证据，
 * 而证据是**另一个实体**。分组 fold 会让完成先于证据被处理，然后把自己判成非法。
 * 单趟按 orderKey 走，就没有这个自伤。
 *
 * ## 文件怎么分
 *
 * 这个文件只做**主循环**（顺序、断号、升级、poison）。每种实体的规则在隔壁：
 *
 * | 文件 | 管什么 |
 * |---|---|
 * | `core.js` | 状态容器与读取器（`entityOf` / `listOf` / `snapshot` …） |
 * | `context.js` | reducer 共用的只读检查（证据计数、活跃 attempt、转移校验） |
 * | `team.js` `member.js` `task-lifecycle.js` `task-attempt.js` `command.js` `evidence.js` `run.js` `knowledge.js` | 各自的 reducer |
 * | `reducers.js` | 类型 → reducer 的唯一注册表 |
 *
 * 分开的原因很实在：不拆的话这个文件已经 674 行，而事件类型只会变多。
 */

import { fail, ok } from '../../kernel/result.js'
import { sortEvents } from '../../kernel/order.js'
import { ENTITY_KINDS } from '../../kernel/types.js'
import { isKnownEventType } from '../events.js'
import { checkStateInvariants } from '../task-machine.js'
import { upcastEvent } from '../upcast.js'
import { ENTITY_STATE, emptyProjection, entityKeyOf } from './core.js'
import { REDUCERS } from './reducers.js'

export {
  ENTITY_STATE,
  emptyProjection,
  entityKeyOf,
  entityOf,
  listOf,
  membersOf,
  snapshot,
  unavailableEntities,
} from './core.js'
export { COMMAND_KINDS } from './command.js'
export { EVIDENCE_KINDS } from './evidence.js'

/**
 * 把一个事件折进草稿投影（**就地修改**）。内部函数：公开入口是 `applyEvent` / `foldEvents`。
 *
 * @param {import('./core.js').Projection} draft
 * @param {import('../../kernel/types.js').EventRecord} event
 * @returns {true | { ok: false, error: { code: string, message: string, retryable: boolean } }} true = 折进去了
 */
function foldInto(draft, event) {
  if (!isKnownEventType(event.type)) {
    // 类型不认识 = 代码与数据版本不匹配，整份历史都不可信，直接拒（contracts/01）
    return fail('UNKNOWN_EVENT', `event ${event.key} has an unregistered type: ${event.type}`)
  }
  const reducer = REDUCERS[event.type]
  if (!reducer) {
    return fail('UNKNOWN_EVENT', `event ${event.key} is registered but has no reducer; add one before writing this type`)
  }
  if (!ENTITY_KINDS.includes(event.entity?.kind)) {
    return fail('UNKNOWN_EVENT', `event ${event.key} names an unknown entity kind: ${String(event.entity?.kind)}`)
  }

  const key = entityKeyOf(event.entity.kind, event.entity.id)
  const existing = draft.entities.get(key)

  if (existing && existing.state === ENTITY_STATE.UNAVAILABLE) {
    // 已经坏了就不要再往上叠：坏实体的后续事件不能把它"修好"
    return true
  }
  if (existing && event.revision <= existing.revision) {
    // 重放（同 key 或更旧）：幂等跳过（E1/C3）
    return true
  }

  /** @param {{ code: string, message: string }} reason @param {number} revision */
  const poison = (reason, revision) => {
    draft.entities.set(key, {
      kind: event.entity.kind,
      id: event.entity.id,
      revision,
      state: ENTITY_STATE.UNAVAILABLE,
      reason,
    })
    return true
  }

  const expectedRevision = existing ? existing.revision + 1 : 1
  if (event.revision !== expectedRevision) {
    return poison(
      {
        code: 'ENTITY_UNAVAILABLE',
        message:
          `revision gap: expected ${expectedRevision}, got ${event.revision} at event ${event.key}; ` +
          'the entity cannot be rebuilt and is marked unavailable until a human repairs it (C29)',
      },
      existing?.revision ?? 0,
    )
  }

  const upgraded = upcastEvent(event)
  if (!upgraded.ok) {
    return poison({ code: upgraded.error.code, message: upgraded.error.message }, existing?.revision ?? 0)
  }

  const applied = reducer(existing?.data ?? null, upgraded.value.payload, upgraded.value, draft)
  if (!applied.ok) {
    return poison({ code: applied.error.code, message: applied.error.message }, existing?.revision ?? 0)
  }

  // 折完再核一遍不变式：机器不可能走到的状态，一定是数据坏了
  if (event.entity.kind === 'task') {
    const invariant = checkStateInvariants(applied.value)
    if (!invariant.ok) {
      return poison({ code: invariant.error.code, message: invariant.error.message }, event.revision)
    }
  }

  draft.entities.set(key, {
    kind: event.entity.kind,
    id: event.entity.id,
    revision: event.revision,
    state: ENTITY_STATE.OK,
    data: applied.value,
  })
  indexRunTask(draft, event, applied.value)
  return true
}

/**
 * 契约 07 §四 的**倒排索引**：`runId → taskId[]`（只收 `task.created` 带 `runId` 的）。
 *
 * 它是派生数据，不是权威：Run 的 `taskMap` 才是快照。重建（`foldEvents`）与增量（`applyEvent`）
 * 都走这里，所以两者结果一致这件事自动成立（P3）。
 * 索引挂在 `draft.meta.byRun` 上，`snapshot()` 不序列化它——它不参与"投影相等"的比较。
 *
 * @param {import('./core.js').Projection} draft
 * @param {import('../../kernel/types.js').EventRecord} event
 * @param {any} data 折出来的任务数据
 */
function indexRunTask(draft, event, data) {
  if (event.type !== 'task.created') return
  if (event.entity?.kind !== 'task' || typeof data?.runId !== 'string') return
  if (!draft.meta) draft.meta = {}
  if (!draft.meta.byRun) draft.meta.byRun = new Map()
  const list = draft.meta.byRun.get(data.runId) ?? []
  if (!list.includes(event.entity.id)) list.push(event.entity.id)
  draft.meta.byRun.set(data.runId, list)
}

/**
 * 折一个事件，返回**新**投影（不改入参）。
 *
 * 增量用这个；重建用 `foldEvents`。两者结果必须相同（P3），测试里逐字节比。
 *
 * @param {import('./core.js').Projection} projection
 * @param {import('../../kernel/types.js').EventRecord} event
 * @returns {{ ok: true, value: import('./core.js').Projection } | { ok: false, error: { code: string, message: string, retryable: boolean } }}
 */
export function applyEvent(projection, event) {
  const draft = { entities: new Map(projection.entities) }
  if (projection.meta) {
    // `meta` 是派生索引（契约 07 §四 的 byRun）。浅拷会让增量与重建共用同一个 Map，
    // 于是"增量 fold"会偷偷改掉入参——重建与增量的对账测试会假绿。
    /** @type {Record<string, any>} */
    const meta = { ...projection.meta }
    if (projection.meta.byRun instanceof Map) {
      meta.byRun = new Map([...projection.meta.byRun].map(([runId, ids]) => [runId, [...ids]]))
    }
    draft.meta = meta
  }
  const folded = foldInto(draft, event)
  if (folded !== true) return folded
  return ok(draft)
}

/**
 * 从零重建投影。
 *
 * 顺序是**跨实体 orderKey**：`task.completed` 要数证据，而证据是别的实体；
 * 按实体分组 fold 会让完成先于证据，然后自己把自己判非法。
 *
 * @param {Iterable<import('../../kernel/types.js').EventRecord>} events
 * @returns {{ ok: true, value: import('./core.js').Projection } | { ok: false, error: { code: string, message: string, retryable: boolean } }}
 */
export function foldEvents(events) {
  const draft = emptyProjection()
  for (const event of sortEvents(events)) {
    const folded = foldInto(draft, event)
    if (folded !== true) return folded
  }
  return ok(draft)
}
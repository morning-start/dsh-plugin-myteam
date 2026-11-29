/**
 * 投影的**形状与读取器**：状态容器长什么样、怎么安全地读它。
 *
 * 这里没有任何 fold 逻辑 —— 增加事件类型不该动这个文件。
 * 一条纪律：一个坏实体只能被**读**成一个明确的"不可用"，不能读成 `undefined`，
 * 因为 `undefined` 会被调用方当成"没有这条"，而那是完全不同的一件事。
 */

/** 实体状态：要么能用，要么明确不可用。没有"大概能用"。 */
export const ENTITY_STATE = Object.freeze({ OK: 'ok', UNAVAILABLE: 'unavailable' })

/**
 * @typedef {{ code: string, message: string }} UnavailableReason
 * @typedef {{ kind: string, id: string, revision: number, state: string, reason?: UnavailableReason, data?: any }} EntityRecord
 * @typedef {{ entities: Map<string, EntityRecord> }} Projection
 */

/** @param {string} kind @param {string} id */
export function entityKeyOf(kind, id) {
  return `${kind}__${id}`
}

/** @returns {Projection} */
export function emptyProjection() {
  return { entities: new Map() }
}

/**
 * 取一个实体记录。`undefined` 表示"没有这条"，`state === 'unavailable'` 表示"有但坏了"——
 * 这两件事调用方必须分开处理。
 * @param {Projection} projection
 * @param {string} kind
 * @param {string} id
 * @returns {EntityRecord | undefined}
 */
export function entityOf(projection, kind, id) {
  return projection.entities.get(entityKeyOf(kind, id))
}

/**
 * 某类实体，按 id 排序（面板要稳定顺序，不能吃 Map 的插入顺序）。
 * @param {Projection} projection
 * @param {string} kind
 * @returns {EntityRecord[]}
 */
export function listOf(projection, kind) {
  return [...projection.entities.values()]
    .filter((record) => record.kind === kind)
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
}

/**
 * 团队里的成员 —— **派生**，不存在 team 上（TM2：memberIds 只是索引，权威在 members）。
 * @param {Projection} projection
 * @param {string} teamId
 */
export function membersOf(projection, teamId) {
  return listOf(projection, 'member').filter((record) => record.state === ENTITY_STATE.OK && record.data?.teamId === teamId)
}

/**
 * 坏掉的实体清单。面板要能说出"哪个实体坏了、为什么"，而不是给一张空看板。
 * @param {Projection} projection
 */
export function unavailableEntities(projection) {
  return [...projection.entities.values()]
    .filter((record) => record.state === ENTITY_STATE.UNAVAILABLE)
    .map((record) => ({ kind: record.kind, id: record.id, reason: record.reason }))
    .sort((a, b) => (entityKeyOf(a.kind, a.id) < entityKeyOf(b.kind, b.id) ? -1 : 1))
}

/**
 * 可比较的快照：用来证明"重建一次"与"增量 fold"结果相同（P3），也用来做测试断言。
 * @param {Projection} projection
 */
export function snapshot(projection) {
  /** @type {Record<string, unknown>} */
  const out = {}
  const keys = [...projection.entities.keys()].sort()
  for (const key of keys) {
    const record = /** @type {EntityRecord} */ (projection.entities.get(key))
    out[key] = {
      kind: record.kind,
      id: record.id,
      revision: record.revision,
      state: record.state,
      reason: record.reason ?? null,
      data: record.data ?? null,
    }
  }
  return out
}
/**
 * 事件的确定性全序（04 §3.9，E3/E4）。
 *
 * 为什么没有全局 seq：它要多一次写（`global.put`），崩在两次写之间就重号或丢历史。
 * orderKey 用事件里**已有**的四个字段凑出全序，零额外写。
 *
 * 代价明写在 E4 里：这只保证"每次算出来一样"，**不保证知道真实先后**。
 * 所以顺序敏感的业务（消费命令、裁决）必须显式写事件，不能靠 fold 顺序自动发生。
 *
 * 本文件不碰 IO、不 import 任何东西。
 */

/**
 * 全序键。fold、审计列表、命令列表**一律用它**，不许各排各的（E3）。
 * @param {import('./types.js').EventRecord} event
 * @returns {readonly [number, string, string, number]}
 */
export function orderKey(event) {
  return [event.at, event.entity.kind, event.entity.id, event.revision]
}

/**
 * 按 orderKey 比较。四段逐位比，任何一段不同就定了胜负，不存在"同键"。
 * @param {import('./types.js').EventRecord} a
 * @param {import('./types.js').EventRecord} b
 * @returns {number}
 */
export function compareOrder(a, b) {
  const ka = orderKey(a)
  const kb = orderKey(b)
  for (let i = 0; i < 4; i += 1) {
    const x = ka[i]
    const y = kb[i]
    if (x === y) continue
    // 前两段是数字？不：at 是数字，kind/id 是字符串，revision 是数字。
    // 用统一的三向比较，别为类型写分支。
    return /** @type {number} */ (x) < /** @type {number} */ (y) ? -1 : 1
  }
  return 0
}

/**
 * 排序。返回新数组，不改入参（事件是只读真源，谁都不许就地改）。
 * @param {Iterable<import('./types.js').EventRecord>} events
 * @returns {import('./types.js').EventRecord[]}
 */
export function sortEvents(events) {
  return [...events].sort(compareOrder)
}

/**
 * 实体的分组键 —— 和存储 key 的前两段同构，便于对着目录排查。
 * @param {{ kind: string, id: string }} entity
 */
export function entityGroupKey(entity) {
  return `${entity.kind}__${entity.id}`
}

/**
 * 按实体分组，组内已按 orderKey 排好。
 * 投影层直接吃这个：每个实体独立 fold，互不影响。
 *
 * @param {Iterable<import('./types.js').EventRecord>} events
 * @returns {Map<string, import('./types.js').EventRecord[]>}
 */
export function groupByEntity(events) {
  /** @type {Map<string, import('./types.js').EventRecord[]>} */
  const groups = new Map()
  for (const event of sortEvents(events)) {
    const key = entityGroupKey(event.entity)
    const bucket = groups.get(key)
    if (bucket) bucket.push(event)
    else groups.set(key, [event])
  }
  return groups
}

/**
 * 事件的实体引用列表，按**首次出现**的全序排列。
 * 名册、看板要按稳定顺序展示实体时用它，不要用 Map 的插入顺序碰运气。
 *
 * @param {Iterable<import('./types.js').EventRecord>} events
 * @returns {{ kind: string, id: string }[]}
 */
export function entityRefs(events) {
  const seen = new Set()
  /** @type {{ kind: string, id: string }[]} */
  const refs = []
  for (const event of sortEvents(events)) {
    const key = entityGroupKey(event.entity)
    if (seen.has(key)) continue
    seen.add(key)
    refs.push({ kind: event.entity.kind, id: event.entity.id })
  }
  return refs
}

/**
 * 一个实体的事件序列断了哪几号（E2）。
 *
 * 断号 = 该实体 `unavailable`（P1）。这里只报告事实，不猜内容、不填默认值（G3/G5）。
 *
 * @param {readonly import('./types.js').EventRecord[]} events 同一实体的事件，已按 orderKey 排序
 * @returns {number[]} 缺的 revision，升序
 */
export function revisionGaps(events) {
  if (events.length === 0) return []
  /** @type {number[]} */
  const gaps = []
  const seen = new Set(events.map((event) => event.revision))
  const max = Math.max(...seen)
  for (let revision = 1; revision <= max; revision += 1) {
    if (!seen.has(revision)) gaps.push(revision)
  }
  return gaps
}
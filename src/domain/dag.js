/**
 * 依赖图（04 §3.6，T1 / T6）。
 *
 * 三件事，全部纯函数：
 *  1. 校验：引用必须存在、必须无环 —— 在**全项目**范围内校验（含跨团队，T1）；
 *  2. 拓扑序：给看板和"下一步该干什么"一个稳定顺序；
 *  3. 就绪集：`ready` 是**派生态**，不落库（D1′）——算出来的东西不可能漂移。
 *
 * 关于 T6 的一句要紧的话：只有 `done` 能解除下游。
 * `cancelled` 的上游**不解除**下游 —— 任务被取消不等于目标达成了，
 * 下游照样不能开工，必须由队长显式处理（改依赖或一起取消）。
 * 这不是偷懒，是"取消"与"完成"在语义上就该不同。
 */

import { fail } from '../kernel/result.js'

/** @typedef {{ id: string, deps?: readonly string[] }} DepNode */

/**
 * 去重后的依赖列表。自引用**保留**——那是要报的环，不是要静默吃掉的噪音。
 * @param {DepNode} node
 * @returns {string[]}
 */
function depsOf(node) {
  const deps = node.deps ?? []
  return [...new Set(deps)]
}

/**
 * 按 id 排序的节点，保证同一张图无论入参顺序如何都算出同一个结果（同 E3 的精神）。
 * @param {readonly DepNode[]} nodes
 */
function sortedById(nodes) {
  return [...nodes].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
}

/**
 * 找一条环路径。返回的数组首尾是同一个 id（`['a','b','a']`），可直接拼进错误信息。
 *
 * 图里存在但**没被任何节点引用**的依赖不算环，由 {@link missingDependencies} 管。
 *
 * @param {readonly DepNode[]} nodes
 * @returns {string[] | null}
 */
export function findCycle(nodes) {
  const known = new Set(nodes.map((node) => node.id))
  const deps = new Map(sortedById(nodes).map((node) => [node.id, depsOf(node)]))

  const WHITE = 0
  const GREY = 1
  const BLACK = 2
  /** @type {Map<string, number>} */
  const color = new Map([...known].map((id) => [id, WHITE]))
  /** @type {string[]} */
  const stack = []

  /**
   * @param {string} id
   * @returns {string[] | null}
   */
  const visit = (id) => {
    color.set(id, GREY)
    stack.push(id)
    for (const dep of deps.get(id) ?? []) {
      if (!known.has(dep)) continue // 缺引用是另一条错，不在这里报
      const state = color.get(dep)
      if (state === GREY) {
        const start = stack.indexOf(dep)
        return [...stack.slice(start), dep]
      }
      if (state === WHITE) {
        const cycle = visit(dep)
        if (cycle) return cycle
      }
    }
    stack.pop()
    color.set(id, BLACK)
    return null
  }

  for (const id of [...known].sort()) {
    if (color.get(id) !== WHITE) continue
    const cycle = visit(id)
    if (cycle) return cycle
  }
  return null
}

/**
 * 拓扑序：依赖在前，被依赖的在后。有环时 `cycle` 非空、`order` 只含环外的部分。
 *
 * Kahn 算法 + 每轮按 id 排序取最小，保证**同一张图永远同一个序**。
 *
 * @param {readonly DepNode[]} nodes
 * @returns {{ order: string[], cycle: string[] | null }}
 */
export function topoOrder(nodes) {
  const cycle = findCycle(nodes)
  const known = new Set(nodes.map((node) => node.id))
  /** @type {Map<string, Set<string>>} 每个节点还等着谁 */
  const pending = new Map(nodes.map((node) => [node.id, new Set(depsOf(node).filter((dep) => known.has(dep)))]))

  /** @type {string[]} */
  const order = []
  /** @type {Set<string>} */
  const done = new Set()

  for (;;) {
    const ready = [...pending.entries()]
      .filter(([id, waiting]) => !done.has(id) && waiting.size === 0)
      .map(([id]) => id)
      .sort()
    if (ready.length === 0) break
    for (const id of ready) {
      done.add(id)
      order.push(id)
    }
    for (const waiting of pending.values()) {
      for (const id of ready) waiting.delete(id)
    }
  }

  return { order, cycle }
}

/**
 * 指向不存在任务的依赖（T1 的"引用必须存在"）。
 *
 * **必须传全项目的任务**，不是单个团队的：跨团队依赖是合法的（S12），
 * 只拿本团队的任务去校验，会把合法依赖误判成 NOT_FOUND。
 *
 * @param {readonly DepNode[]} nodes
 * @returns {{ task: string, dep: string }[]}
 */
export function missingDependencies(nodes) {
  const known = new Set(nodes.map((node) => node.id))
  /** @type {{ task: string, dep: string }[]} */
  const missing = []
  for (const node of sortedById(nodes)) {
    for (const dep of depsOf(node)) {
      if (!known.has(dep)) missing.push({ task: node.id, dep })
    }
  }
  return missing
}

/**
 * 一次把两条错都查了。调用方拿 `error.code` 直接回给用户，不用自己拼错误码。
 *
 * 失败形状与端口一致（`{ ok: false, error: { code, message, retryable } }`）——
 * 一个项目里两种失败形状，用不了多久就会有人读错字段。
 * 成功时**没有** `value`：校验函数不产出数据，只给结论。
 *
 * 环路径写进 `message`，不另开字段：contracts/02 §3 要求"message 给环路径（不然没法修）"。
 *
 * @param {readonly DepNode[]} nodes 全项目任务
 * @returns {{ ok: true } | { ok: false, error: { code: string, message: string, retryable: boolean } }}
 */
export function validateDependencies(nodes) {
  const missing = missingDependencies(nodes)
  if (missing.length > 0) {
    const first = missing[0]
    const extra = missing.length > 1 ? ` (and ${missing.length - 1} more)` : ''
    return fail('NOT_FOUND', `task ${first.task} depends on ${first.dep}, which does not exist${extra}`)
  }
  const cycle = findCycle(nodes)
  if (cycle) {
    return fail('DEPENDENCY_CYCLE', `dependency cycle: ${cycle.join(' -> ')}`)
  }
  return { ok: true }
}

/**
 * 任务的依赖是否全部完成（T6）。**只有 `done` 算完成**。
 * @param {DepNode} node
 * @param {ReadonlyMap<string, string>} statusById
 * @returns {boolean}
 */
export function depsSatisfied(node, statusById) {
  return depsOf(node).every((dep) => statusById.get(dep) === 'done')
}

/**
 * 就绪集：`planned` 且依赖全部 `done`。这是看板「就绪」列的**唯一**来源。
 *
 * `planned` 之外的状态一律不进就绪集：已经 `running` 的任务不需要再被派一次。
 *
 * @param {readonly (DepNode & { status: string })[]} nodes
 * @returns {string[]} 就绪任务 id，按拓扑序
 */
export function readyTasks(nodes) {
  const statusById = new Map(nodes.map((node) => [node.id, node.status]))
  const ready = new Set(
    nodes.filter((node) => node.status === 'planned' && depsSatisfied(node, statusById)).map((node) => node.id),
  )
  // 用拓扑序输出，别让"就绪"列表的顺序随入参抖动。
  return topoOrder(nodes).order.filter((id) => ready.has(id))
}

/**
 * 卡住的任务：`planned` 但依赖没齐。看板要显示"卡在谁身上"，所以带上具体的依赖。
 * @param {readonly (DepNode & { status: string })[]} nodes
 * @returns {{ id: string, waitingFor: string[] }[]}
 */
export function blockedTasks(nodes) {
  const statusById = new Map(nodes.map((node) => [node.id, node.status]))
  /** @type {{ id: string, waitingFor: string[] }[]} */
  const blocked = []
  for (const node of sortedById(nodes)) {
    if (node.status !== 'planned') continue
    if (depsSatisfied(node, statusById)) continue
    blocked.push({ id: node.id, waitingFor: depsOf(node).filter((dep) => statusById.get(dep) !== 'done') })
  }
  return blocked
}
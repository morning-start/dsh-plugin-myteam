/**
 * 项目级的**非事件存储**（记忆库 / 副作用回执）按工作区的取用器。
 *
 * ## 为什么单独一个文件
 *
 * `index.js` 的 `apply` 里这两块逻辑互相关联（按根缓存 → 懒打开 → 代理转发），
 * 挤在接线的中间既难读也难测。它们只有一条规则：
 *
 * > 谁在执行，就用谁那个工作区的存储。
 *
 * 执行上下文由 `project-runtimes` 的 `currentRoot` 给出（工具 / 命令执行期间已经绑好），
 * 所以这边不需要知道会话，也不需要知道宿主。
 *
 * ## 为什么用 Proxy 而不是手抄方法名
 *
 * 第一版手抄了 `open` / `write` / `list` 这些名字，而真实存储的 API 是
 * `openBank` / `writeEntry` / `listBanks` —— 名字对不上不会在装配时报错，
 * 只在调用那一刻变成 `xxx is not a function`（真机踩过一次）。Proxy 把"有哪些方法"
 * 交给存储本身回答，手抄清单这种漂移就不会再发生。
 */

import { join } from 'node:path'

import { openFileEffectReceipts } from './effect-receipts.js'
import { openFileMemoryStore } from './memory-store.js'
import { projectDirOf } from './project-runtimes.js'

/**
 * 把一个"按当前根取存储"的函数包成透明代理：任何方法调用都在调用时解析到当前工作区那一份。
 * @param {() => any} getStore
 */
function forwardTo(getStore) {
  return new Proxy(
    {},
    {
      get(_target, prop) {
        if (typeof prop !== 'string') return undefined
        const store = getStore()
        if (!store) throw new Error(`this project's store is not open yet (${prop})`)
        const value = store[prop]
        return typeof value === 'function' ? value.bind(store) : value
      },
      has(_target, prop) {
        return typeof prop === 'string'
      },
    },
  )
}

/**
 * @param {{
 *   currentRoot: () => string | null,
 *   onWarn?: (warning: { code: string, message: string }) => void,
 * }} deps
 */
export function createProjectStores(deps) {
  const onWarn = deps.onWarn ?? (() => {})
  /** @type {Map<string, any>} */
  const memoryByRoot = new Map()
  /** @type {Map<string, any>} */
  const effectsByRoot = new Map()

  /** 打开某个工作区的记忆库（幂等）。 */
  async function openMemory(root) {
    if (typeof root !== 'string' || root === '') return null
    const existing = memoryByRoot.get(root)
    if (existing) return existing
    const opened = await openFileMemoryStore(join(projectDirOf(root), 'memory'), { onWarn })
    if (!opened.ok) {
      onWarn({ code: opened.error.code, message: opened.error.message })
      return null
    }
    memoryByRoot.set(root, opened.value)
    return opened.value
  }

  /** 打开某个工作区的回执表（幂等）。 */
  async function openEffects(root) {
    if (typeof root !== 'string' || root === '') return null
    const existing = effectsByRoot.get(root)
    if (existing) return existing
    const opened = await openFileEffectReceipts(join(projectDirOf(root), 'effects'))
    if (!opened.ok) {
      onWarn({ code: opened.error.code, message: opened.error.message })
      return null
    }
    effectsByRoot.set(root, opened.value)
    return opened.value
  }

  /** 工具 / 命令打开项目时一起调：之后工具里就不用等异步打开。 */
  async function prepare(root) {
    await openMemory(root)
    await openEffects(root)
  }

  const memoryStoreFor = (root) => memoryByRoot.get(root) ?? null
  const effectsFor = (root) => effectsByRoot.get(root) ?? null
  const memoryForCurrent = () => memoryStoreFor(deps.currentRoot())
  const effectsForCurrent = () => effectsFor(deps.currentRoot())

  return {
    prepare,
    memoryStoreFor,
    effectsFor,
    memoryForCurrent,
    effectsForCurrent,
    /** 给工具用的代理：每次调用都落到"当前工作区"那一份。 */
    memory: forwardTo(memoryForCurrent),
    effects: forwardTo(effectsForCurrent),
  }
}
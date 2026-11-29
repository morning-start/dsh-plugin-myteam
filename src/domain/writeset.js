/**
 * 写集（04 §3.1/§3.2，Z1–Z3 / R1–R3 / M1–M2 / K2 / D7 / D8）。
 *
 * 一个成员能改哪些文件 = 他的角色声明的 zone 名 → 项目把它映射成路径 glob。
 * 写集是**边界**，不是建议：聘任时相交就拒（D7），分身只能是本体的严格切片（K2），
 * 守卫按它拦写入（C24/F15）。
 *
 * ## 两种判断，故意用两种算法
 *
 * | 用途 | 要求 | 这里怎么做 |
 * |---|---|---|
 * | `matches(path, pattern)` —— 守卫放行 | 必须**精确** | 真解析 `**` / `*` / `?`：误杀一个合法写入就是坏体验 |
 * | `intersects(a, b)` —— 聘任校验 | 宁可**误报**，不可漏报 | 只比字面前缀：漏报等于放两个人写同一片代码，那是无声覆盖 |
 * | `isWithin(child, parent)` —— 分身切片 | 宁可**误报**，不可放过 | 只认 `X/**` 形态的容器：放过就是越权（C25） |
 *
 * 方向不一致是有意的：**守卫不能冤枉人，授权校验不能大方**。
 */

import { createHash } from 'node:crypto'

import { fail, ok } from '../kernel/result.js'

/** 一段里含通配符？ */
const hasWildcard = (segment) => segment.includes('*') || segment.includes('?')

/**
 * 归一化路径 / 模式。项目内相对路径，`/` 分隔，不许越出项目根（Z2）。
 *
 * @param {string} pattern
 * @returns {string | null} 不合法返回 null —— 借口由调用方按 Z1/Z2 报 `INVALID_PAYLOAD`
 */
export function normalizePattern(pattern) {
  if (typeof pattern !== 'string') return null
  const trimmed = pattern.trim()
  if (trimmed === '') return null

  const slashed = trimmed.replace(/\\/g, '/')
  if (slashed.startsWith('/')) return null // 绝对路径
  if (/^[a-zA-Z]:/.test(slashed)) return null // 盘符（Windows 绝对路径的另一种写法）
  if (slashed.startsWith('~')) return null // 家目录也不算项目内

  const segments = slashed.split('/').filter((segment) => segment !== '' && segment !== '.')
  if (segments.length === 0) return null
  // Z2：`..` 可以越出项目根，任何位置出现都拒
  if (segments.some((segment) => segment === '..')) return null

  return segments.join('/')
}

/**
 * 字面前缀：第一个含通配符的段之前的所有段。
 * @param {string[]} segments
 * @returns {string[]}
 */
function literalPrefix(segments) {
  const index = segments.findIndex(hasWildcard)
  return index === -1 ? segments : segments.slice(0, index)
}

/**
 * @param {readonly string[]} short
 * @param {readonly string[]} long
 */
function isPathPrefix(short, long) {
  if (short.length > long.length) return false
  return short.every((segment, index) => segment === long[index])
}

/** 单段匹配：`*` 任意多非分隔符字符，`?` 一个字符。 */
function matchSegment(pattern, segment) {
  const source = pattern
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '[^/]*')
    .replace(/\?/g, '[^/]')
  return new RegExp(`^${source}$`).test(segment)
}

/**
 * 路径是否匹配模式 —— **精确**匹配，守卫用这个。
 *
 * 支持 `**`（跨零到多段）、`*`（段内任意字符）、`?`（段内一个字符）。
 * 不做花括号展开：多写几个 pattern 比在这里养一个 glob 引擎便宜。
 *
 * @param {string} path
 * @param {string} pattern
 * @returns {boolean}
 */
export function matches(path, pattern) {
  const normalizedPath = normalizePattern(path)
  const normalizedPattern = normalizePattern(pattern)
  if (!normalizedPath || !normalizedPattern) return false

  const patternSegments = normalizedPattern.split('/')
  const pathSegments = normalizedPath.split('/')
  /** @type {Map<string, boolean>} */
  const memo = new Map()

  /**
   * @param {number} i 模式段下标
   * @param {number} j 路径段下标
   * @returns {boolean}
   */
  const go = (i, j) => {
    const key = `${i}:${j}`
    const cached = memo.get(key)
    if (cached !== undefined) return cached

    let result
    if (i === patternSegments.length) {
      result = j === pathSegments.length
    } else if (patternSegments[i] === '**') {
      // `**` 吃掉零段或多段
      result = go(i + 1, j) || (j < pathSegments.length && go(i, j + 1))
    } else {
      result = j < pathSegments.length && matchSegment(patternSegments[i], pathSegments[j]) && go(i + 1, j + 1)
    }
    memo.set(key, result)
    return result
  }

  return go(0, 0)
}

/**
 * 两个模式**可能**命中同一个文件吗？宁误报不漏报。
 *
 * @param {string} a
 * @param {string} b
 * @returns {boolean}
 */
export function patternsIntersect(a, b) {
  const na = normalizePattern(a)
  const nb = normalizePattern(b)
  if (!na || !nb) return false
  if (na === nb) return true

  const prefixA = literalPrefix(na.split('/'))
  const prefixB = literalPrefix(nb.split('/'))
  // 前缀互相是祖先 → 可能命中同一路径；互不相干 → 一定不相交
  return isPathPrefix(prefixA, prefixB) || isPathPrefix(prefixB, prefixA)
}

/**
 * 父模式是否**保证**覆盖子模式的全部路径？
 *
 * 只认两种形态：完全相同，或父模式以 `/**` 结尾且字面前缀是子模式的祖先。
 * `src/*` 这类更细的通配**不认**——认了就可能把分身放出去（K2/C25 要的是"严格切片"）。
 *
 * @param {string} parent
 * @param {string} child
 * @returns {boolean}
 */
export function patternContains(parent, child) {
  const np = normalizePattern(parent)
  const nc = normalizePattern(child)
  if (!np || !nc) return false
  if (np === nc) return true

  const parentSegments = np.split('/')
  const lastIsDeep = parentSegments[parentSegments.length - 1] === '**'
  if (!lastIsDeep) return false
  // 除 `**` 之外的部分必须是纯字面量，否则"覆盖"就不成立
  const container = parentSegments.slice(0, -1)
  if (container.some(hasWildcard)) return false

  return isPathPrefix(container, literalPrefix(nc.split('/')))
}

/**
 * 有效写集：zone 名已解析成路径，`zones` 留着给"同 zone 必冲突"和 LCA 用。
 *
 * @typedef {{ readonly zones: readonly string[], readonly patterns: readonly string[] }} WriteSet
 */

/** 只读（D8）：没声明写集就是这个，不是"什么都能写"。 */
export const READ_ONLY = Object.freeze({ zones: Object.freeze([]), patterns: Object.freeze([]) })

/** @param {WriteSet} writeSet */
export function isReadOnly(writeSet) {
  return writeSet.patterns.length === 0
}

/**
 * 角色声明的 zone 名 → 有效写集。
 *
 * R3/D8：没声明 → 空写集 = 只读，**不是**"全部可写"。
 * R2：声明了但项目映射里是空的 → `ZONE_UNRESOLVED`，不静默降级成只读
 *     （静默降级会让成员以为自己能写，然后在守卫那里莫名其妙被拦）。
 *
 * @param {readonly string[] | undefined | null} writeZones
 * @param {{ zones?: Record<string, readonly string[]> } | undefined} zoneMap
 * @returns {{ ok: true, value: WriteSet } | { ok: false, error: { code: string, message: string, retryable: boolean } }}
 */
export function resolveWriteSet(writeZones, zoneMap) {
  if (!writeZones || writeZones.length === 0) return ok(READ_ONLY)

  /** @type {string[]} */
  const zones = []
  /** @type {string[]} */
  const patterns = []

  for (const name of writeZones) {
    if (typeof name !== 'string' || name.trim() === '') {
      return fail('INVALID_PAYLOAD', 'writeZones must contain non-empty zone names; paths do not belong here (R1)')
    }
    const mapped = zoneMap?.zones?.[name]
    if (!Array.isArray(mapped) || mapped.length === 0) {
      return fail(
        'ZONE_UNRESOLVED',
        `zone "${name}" has no paths in this project's zone map; add it to project.json or drop it from the role`,
      )
    }
    zones.push(name)
    for (const pattern of mapped) {
      const normalized = normalizePattern(pattern)
      if (!normalized) {
        return fail('INVALID_PAYLOAD', `zone "${name}" has an invalid path pattern: ${String(pattern)}`)
      }
      patterns.push(normalized)
    }
  }

  return ok({ zones: [...new Set(zones)].sort(), patterns: [...new Set(patterns)].sort() })
}

/**
 * 两个写集是否相交 —— 聘任校验用（D7 / C17）。
 *
 * 同一个 zone 名一定相交（同一个区域就是同一片文件）；
 * 不同 zone 按字面前缀保守判断。
 *
 * @param {WriteSet} a
 * @param {WriteSet} b
 * @returns {boolean}
 */
export function intersects(a, b) {
  if (isReadOnly(a) || isReadOnly(b)) return false // 只读成员跟谁都不冲突
  if (a.zones.some((zone) => b.zones.includes(zone))) return true
  return a.patterns.some((pa) => b.patterns.some((pb) => patternsIntersect(pa, pb)))
}

/**
 * 相交的具体路径/模式，用来把冲突讲清楚（否则用户只看到"冲突"两个字）。
 * @param {WriteSet} a
 * @param {WriteSet} b
 * @returns {string[]}
 */
export function intersectionDetail(a, b) {
  if (isReadOnly(a) || isReadOnly(b)) return []
  /** @type {string[]} */
  const detail = []
  for (const zone of a.zones) if (b.zones.includes(zone)) detail.push(`zone:${zone}`)
  for (const pa of a.patterns) {
    for (const pb of b.patterns) {
      if (patternsIntersect(pa, pb)) detail.push(pa === pb ? pa : `${pa} ∩ ${pb}`)
    }
  }
  return [...new Set(detail)]
}

/**
 * `child` 是否是 `parent` 的**严格**切片 —— 分身（K2 / C25）用这个。
 *
 * 严格：不只要被覆盖，还得真的更小。等价的写集不算切片
 * （否则"分身"就变成了复制一个能写同样多东西的成员，K2 就没意义了）。
 *
 * @param {WriteSet} child
 * @param {WriteSet} parent
 * @returns {boolean}
 */
export function isStrictSlice(child, parent) {
  const within = child.patterns.every((cp) => parent.patterns.some((pp) => patternContains(pp, cp)))
  if (!within) return false
  // 等价集不算切片
  const sameSize = child.patterns.length === parent.patterns.length
  const samePatterns = child.patterns.every((cp) => parent.patterns.includes(cp))
  return !(sameSize && samePatterns)
}

/**
 * `child` 是否被 `parent` 覆盖（含等价）。给"能否代班"这类判断用。
 * @param {WriteSet} child
 * @param {WriteSet} parent
 */
export function isWithin(child, parent) {
  return child.patterns.every((cp) => parent.patterns.some((pp) => patternContains(pp, cp)))
}

/**
 * 写集的指纹（`EffectiveWriteSet.hash`，04 §3.2）。
 *
 * 聘任时把写集的 hash 一起记进事件，是为了**事后能证明"这名成员当时拿到的边界是什么"**。
 * 模式先排序再算 —— 否则同一组 pattern 换个书写顺序就得到两个 hash，
 * 而"边界没变"这件事应该是可以逐字节比对的。
 *
 * @param {WriteSet} writeSet
 * @returns {string}
 */
export function hashWriteSet(writeSet) {
  const canonical = [...writeSet.patterns].sort().join('\n')
  return `sha256:${createHash('sha256').update(canonical, 'utf8').digest('hex')}`
}

/**
 * 一个路径是否落在写集内 —— 守卫与事后核对共用的入口（C24/F15/F16）。
 * @param {WriteSet} writeSet
 * @param {string} path
 */
export function covers(writeSet, path) {
  if (isReadOnly(writeSet)) return false
  return writeSet.patterns.some((pattern) => matches(path, pattern))
}
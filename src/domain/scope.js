/**
 * 越界判定（F15 守卫 / F16 事后核）—— 纯函数，**两个时刻共用这一份**。
 *
 * ## 为什么归一化必须只有一处
 *
 * 守卫在动手前判一次，事后核在交活后判一次。如果两边各写一份路径处理，
 * 迟早出现"守卫放行、事后核报越界"或反过来——而那种错**没人查得出来**，因为两边都"说得通"。
 * 所以 `normalizePath` 只在这里，`checkScope` 与守卫都调它。
 *
 * ## 归一化的三个敌人
 *
 * | 形态 | 为什么危险 |
 * |---|---|
 * | `src/web/a/../../server/x.ts` | 看起来在 `src/web/` 下，实际写到 `src/server/` |
 * | `src\web\a.ts` | Windows 分隔符：不换掉就匹配不上任何 pattern，于是"谁都能写"或"谁都写不了" |
 * | `/etc/passwd`、`C:/x`、`../outside` | 逃出仓库。**不猜它去哪**，直接判为无法归一化 |
 *
 * 第四种是空路径或只剩 `.`：它指不到任何文件，同样判为无法归一化。
 */

import { MYTEAM_DIR } from '../kernel/paths.js'
import { covers, isReadOnly } from './writeset.js'

/**
 * 插件自己的目录（`.dsh-myteam/`）不参与越界判定。
 *
 * 这条豁免不是放水，是 EV3 与 F16 之间必须做的调和：大于 64KB 的证据要落到
 * `.dsh-myteam/artifacts/`（EV3），而没有任何成员会持有 `.dsh-myteam/` 的写集。
 * 不豁免的话，**每一条大证据都会让任务完不成**。
 *
 * 它同时是个安全问题：`.dsh-myteam/` 里是事件日志本身。所以这里的豁免只给"事后核"
 * （那时文件已经写下了，且它改不了项目代码）；**守卫（F15）反过来一律拒绝**——
 * 成员往那里写，等于能改自己的历史。
 *
 * @param {string} normalizedPath
 */
export function isPluginPath(normalizedPath) {
  return normalizedPath === MYTEAM_DIR || normalizedPath.startsWith(`${MYTEAM_DIR}/`)
}

/**
 * 把一条路径归一化成仓库相对路径。
 *
 * @param {unknown} input
 * @returns {string | null} 归一化后的路径；无法安全归一化时 `null`
 */
export function normalizePath(input) {
  const analyzed = analyzePath(input)
  return analyzed.ok ? analyzed.path : null
}

/**
 * 归一化的**带原因**版本：三种"归不了一"（空 / 绝对 / 逃出仓库）各自给一句能照着改的话。
 *
 * 之前它们被压成一句"cannot be normalised (absolute, escapes the repository, or empty)"，
 * 成员拿到这条只能靠重试——不知道是路径写成了 Windows 绝对路径，还是 `..` 弹出去太多，还是干脆为空。
 * 守卫的拒绝理由要能指导下一步，所以这里分开。
 *
 * @param {unknown} input
 * @returns {{ ok: true, path: string } | { ok: false, problem: 'not-a-string' | 'empty' | 'absolute' | 'escapes', detail: string }}
 */
export function analyzePath(input) {
  if (typeof input !== 'string') {
    return { ok: false, problem: 'not-a-string', detail: 'path is not a string' }
  }
  const raw = input.trim()
  if (raw === '') return { ok: false, problem: 'empty', detail: 'path is empty' }

  // Windows 分隔符统一，否则 `src\web\a.ts` 匹配不上 `src/web/**`
  const unified = raw.replace(/\\/g, '/')

  // 绝对路径一律拒绝：仓库相对路径里不该出现盘符或前导斜杠
  if (unified.startsWith('/')) {
    return { ok: false, problem: 'absolute', detail: `path "${raw}" is absolute (starts with "/"); write a repository-relative path like src/web/a.ts` }
  }
  if (/^[A-Za-z]:/.test(unified)) {
    return { ok: false, problem: 'absolute', detail: `path "${raw}" is absolute (a drive letter); write a repository-relative path like src/web/a.ts` }
  }

  /** @type {string[]} */
  const parts = []
  for (const segment of unified.split('/')) {
    if (segment === '' || segment === '.') continue
    if (segment === '..') {
      // 弹到仓库外面去了：不"夹住"，直接判为无法归一化
      if (parts.length === 0) {
        return { ok: false, problem: 'escapes', detail: `path "${raw}" climbs out of the repository with ".."; the guard will not guess where it lands` }
      }
      parts.pop()
      continue
    }
    parts.push(segment)
  }
  if (parts.length === 0) {
    return { ok: false, problem: 'empty', detail: `path "${raw}" points at nothing (only "." or empty segments)` }
  }
  return { ok: true, path: parts.join('/') }
}

/**
 * 一条路径是否落在写集里。守卫每次写入都问这一句。
 *
 * @param {{ zones?: readonly string[], patterns: readonly string[] }} writeSet
 * @param {string} path 已归一化的路径
 */
export function pathAllowed(writeSet, path) {
  return covers({ zones: [], patterns: writeSet.patterns ?? [] }, path)
}

/**
 * F16 事后核：把"这次 attempt 实际改了什么"与"它被允许改什么"对一遍。
 *
 * 两条来源都查：会话的变更集合（P7）**和**证据里引用的文件（EV4 落 artifacts 的那些）。
 * 只查会话会漏掉"证据里引用了越界文件"这种情况，而那恰恰是最容易被当成证据塞进来的。
 *
 * @param {{ writeSet: { zones?: readonly string[], patterns: readonly string[] }, changedFiles?: readonly unknown[], evidenceFiles?: readonly unknown[] }} spec
 * @returns {{ ok: boolean, violations: { source: 'session' | 'evidence', path: string | null, rawPath: unknown, reason: string }[] }}
 */
export function checkScope(spec) {
  const writeSet = { zones: [], patterns: spec.writeSet?.patterns ?? [] }
  /** @type {Map<string, { source: 'session' | 'evidence', path: string | null, rawPath: unknown, reason: string }>} */
  const byPath = new Map()

  const sources = [
    ['session', spec.changedFiles ?? []],
    ['evidence', spec.evidenceFiles ?? []],
  ]

  for (const [source, files] of sources) {
    for (const rawPath of /** @type {readonly unknown[]} */ (files)) {
      const analyzed = analyzePath(rawPath)
      if (!analyzed.ok) {
        const key = `raw:${String(rawPath)}`
        if (!byPath.has(key)) {
          byPath.set(key, {
            source: /** @type {'session' | 'evidence'} */ (source),
            path: null,
            rawPath,
            reason: analyzed.detail,
          })
        }
        continue
      }
      const path = analyzed.path
      if (pathAllowed(writeSet, path)) continue
      // 插件目录不参与：见 isPluginPath 的注释（EV3 的 artifacts 就住在那里）
      if (isPluginPath(path)) continue
      // 同一条路径可能同时出现在会话与证据里：只报一次，保留先看到的来源
      if (byPath.has(path)) continue
      byPath.set(path, {
        source: /** @type {'session' | 'evidence'} */ (source),
        path,
        rawPath,
        reason: isReadOnly(writeSet)
          ? 'this member is read-only: it may not write any file'
          : `outside the write set (${writeSet.patterns.join(', ') || 'nothing'})`,
      })
    }
  }

  const violations = [...byPath.values()]
  return { ok: violations.length === 0, violations }
}
/**
 * Batch 0 闸门：**人面清单对账**（`docs/design/03-修复方案.md` §一）。
 *
 * ## 它防的是哪一类错
 *
 * 这个仓库已经吃过一次"配好了但一条都没检查"的亏（AGENTS §6 的 `import-boundary`）。
 * 面板是"只读 + 出指令"的，所以客户端里出现的每个 `myteam_*` 名字都必须能落到某个**已注册**的
 * 命令或工具上；反过来，`src/app/*-command.js` 里写的命令如果没接进 `index.js`，它也永远不会被触发。
 * 两种都是"看起来做完了"。
 *
 * ## 四件套
 *
 * 1. **扫描器**：扫 `client/**` 的 `myteam_*`，与命令表（index.js）、工具表（catalog.js）对账；
 * 2. **白名单**：`keep`（有意的、非注册名）与 `todo`（真缺口）分开；
 * 3. **棘轮**：`maxTodo` 只降不升，且 `todo` 里的每一条都必须**真的存在**（清掉后必须从白名单移除）；
 * 4. **封闭集对账**：每个 `src/app/*-command.js` 必须被 `index.js` 动态 import。
 *
 * 用法：`node scripts/human-surface.mjs`（退出码 0 = 绿）。`--verbose` 打印全部命中。
 */

import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join, relative } from 'node:path'

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)))
const VERBOSE = process.argv.includes('--verbose')

const read = (rel) => readFileSync(join(ROOT, rel), 'utf8')

/** @param {string} dir @param {(path: string) => boolean} [filter] */
function walk(dir, filter = () => true) {
  /** @type {string[]} */
  const out = []
  for (const entry of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
    const rel = `${dir}/${entry.name}`
    if (entry.isDirectory()) out.push(...walk(rel, filter))
    else if (filter(rel)) out.push(rel)
  }
  return out
}

/** 命令表：`ctx.commands.register` 里的 `name: 'myteam_…'`。 */
function commandNames() {
  const text = read('index.js')
  return new Set([...text.matchAll(/name:\s*'(myteam_[a-z0-9_]+)'/g)].map((m) => m[1]))
}

/** 工具表：catalog.js 的 `{ name: 'myteam_…' }`。 */
function toolNames() {
  const text = read('src/app/tools/catalog.js')
  return new Set([...text.matchAll(/name:\s*'(myteam_[a-z0-9_]+)'/g)].map((m) => m[1]))
}

/** 客户端引用的名字，带 file:line。 */
function clientReferences() {
  /** @type {Map<string, string[]>} */
  const found = new Map()
  for (const file of walk('client', (path) => path.endsWith('.js'))) {
    const lines = read(file).split('\n')
    lines.forEach((line, index) => {
      for (const match of line.matchAll(/\b(myteam_[a-z0-9_]+)/g)) {
        const name = match[1]
        if (!found.has(name)) found.set(name, [])
        const where = `${file.replace('client/', 'client/')}:${index + 1}`
        if (!found.get(name).includes(where)) found.get(name).push(where)
      }
    })
  }
  return found
}

const failures = []
const fail = (line) => failures.push(line)

const commands = commandNames()
const tools = toolNames()
const known = new Set([...commands, ...tools])
const refs = clientReferences()

/** @type {{ keep: string[], todo: string[], maxTodo: number }} */
const allow = JSON.parse(read('scripts/human-surface.allow.json'))
const keep = new Set(allow.keep ?? [])
const todo = new Set(allow.todo ?? [])

// 1. 客户端引用必须落在已注册的命令/工具上（或白名单里）
const unknown = []
for (const [name, where] of [...refs.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
  if (known.has(name) || keep.has(name) || todo.has(name)) continue
  unknown.push(`${name}  ← ${where.slice(0, 3).join(', ')}`)
}
if (unknown.length > 0) {
  fail(`客户端的 ${unknown.length} 个 myteam_* 名字既没注册、也不在白名单里：\n  ${unknown.join('\n  ')}`)
}

// 2. 棘轮：todo 只降不升；且 todo 必须真的被观察到（清完后要从白名单删掉）
if (todo.size > (allow.maxTodo ?? 0)) {
  fail(`todo 有 ${todo.size} 条，超过 maxTodo=${allow.maxTodo ?? 0}——棘轮只允许下降`)
}
const stale = [...todo].filter((name) => !refs.has(name))
if (stale.length > 0) {
  fail(`todo 里这些名字客户端已经不再引用，应删掉并下调 maxTodo：${stale.join(', ')}`)
}
const keptButKnown = [...keep].filter((name) => known.has(name))
if (keptButKnown.length > 0) {
  fail(`keep 里这些名字其实已经注册了，白名单应清空：${keptButKnown.join(', ')}`)
}
// 白名单不是"随便豁免"：每一条都要写清为什么不注册，否则下一个人只能猜
const why = allow.keepWhy ?? {}
const unexplained = [...keep].filter((name) => typeof why[name] !== 'string' || why[name].trim() === '')
if (unexplained.length > 0) {
  fail(`keep 里这些名字没有 keepWhy 说明：${unexplained.join(', ')}`)
}

// 3. 封闭集对账：每个 *-command.js 都必须被 index.js 接上
const indexText = read('index.js')
const commandFiles = walk('src/app', (path) => /-commands?\.js$/.test(path))
for (const file of commandFiles) {
  const spec = `'./${file.replace(/\\/g, '/')}'`
  if (!indexText.includes(spec)) {
    fail(`${file} 没有被 index.js 动态 import（${spec}）——写了但永远不会被触发`)
  }
}

if (VERBOSE) {
  console.log(`命令 ${commands.size} 个，工具 ${tools.size} 个，客户端引用 ${refs.size} 个`)
  for (const [name, where] of refs) console.log(`  ${name}  ${known.has(name) ? '✓' : '（白名单）'}  ${where[0]}`)
}

if (failures.length > 0) {
  console.error('人面清单对账失败：')
  for (const line of failures) console.error(`- ${line}`)
  process.exit(1)
}
console.log(
  `人面清单对账通过：客户端 ${refs.size} 个名字全部落在 ${commands.size} 条命令 / ${tools.size} 个工具上` +
    `（todo ${todo.size}/${allow.maxTodo ?? 0}，命令文件 ${commandFiles.length} 个都已接线）`,
)
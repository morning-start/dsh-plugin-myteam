/**
 * 生成 `client.js`：把 `client/` 的模块拼进宿主要求的单个 lazy factory。
 *
 * 宿主只认一个产物（`package.json` 的 `./client`），浏览器模块表只给 React，
 * 所以源码分层 + 构建期拼接是唯一能既拆文件又不引打包器的做法（见 design.md）。
 *
 * 用法：
 *   node scripts/build-client.mjs           写 client.js
 *   node scripts/build-client.mjs --check   只比较；生成物过期则退出码 1
 */

import { readFileSync, writeFileSync } from 'node:fs'

const ENTRY = 'client/entry.mjs'
const OUT = 'client.js'
const MARKER = '    // BUILD:MODULES'

/** 拼接顺序 = 依赖顺序：被引用的模块排在前面（import 会被剥掉，靠同一作用域解析）。 */
const MODULES = [
  'client/theme.js',
  'client/format.js',
  'client/nav.js',
  'client/state.js',
  'client/runtime.js',
  'client/components/core.js',
  'client/views/overview.js',
  'client/views/approval.js',
  'client/views/run-detail.js',
  'client/views/tasks.js',
  'client/views/task-detail.js',
  'client/views/runs.js',
  'client/views/team.js',
  'client/views/knowledge.js',
  'client/views/memory.js',
  'client/views/definitions.js',
  'client/views/settings.js',
  'client/views/audit.js',
  'client/panel.js',
]

const HEADER = `/**
 * MyTeam Web 端产物 —— **生成物，勿手改**。
 *
 * 这个文件不是手写代码：它是 client/ 下 ${MODULES.length} 个模块按依赖顺序拼接出来的宿主入口
 * （入口 client/entry.mjs，页面 client/views/，面板壳 client/panel.js，共享件 client/runtime|state|format|nav|theme|components）。
 * 行数 ≈ 各模块之和，所以看起来很长；**review 与改代码都请读 client/ 下的源文件**。
 *
 * 改完源码跑 \`npm run build:client\` 重新生成；\`node scripts/build-client.mjs --check\` 会拦过期产物。
 *
 * 三条真机验过的 wire 事实：
 * 1. 客户端 ctx 是严格代理：inject 要写 'remote' 和 'remote.commands'；
 * 2. execute 第一个位置参数在 wire 上是 agentId 字符串；
 * 3. 命令要声明 input 才能带参数；remote.* 返回 { ok, value }。
 */

`

const stripModule = (source) => {
  const body = source
    .split('\n')
    .filter((line) => !/^\s*import\s.+from\s+'.*'\s*$/.test(line))
    .join('\n')
  return body.replace(/^export\s+/gm, '')
}

export function generateClient() {
  const entry = readFileSync(ENTRY, 'utf8')
  if (!entry.includes(MARKER)) throw new Error(`entry is missing the ${MARKER} marker`)
  const modules = MODULES.map((file) => `  // ---- ${file} ----\n\n${stripModule(readFileSync(file, 'utf8')).trimEnd()}\n`).join('\n')
  return HEADER + entry.replace(MARKER, modules)
}

const check = process.argv.includes('--check')
const generated = generateClient()

if (check) {
  const current = readFileSync(OUT, 'utf8')
  if (current !== generated) {
    console.error(`client.js is stale: regenerate it with "npm run build:client" (module or entry changed)`)
    process.exit(1)
  }
  console.log('client.js is up to date')
} else {
  writeFileSync(OUT, generated, 'utf8')
  console.log(`client.js generated (${generated.length} chars)`)
}
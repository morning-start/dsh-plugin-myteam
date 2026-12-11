/**
 * 契约 02（错误码）与代码的对账 —— 防止两个方向同时漂移：
 *
 * 1. **代码里冒出新码，契约没登记**：模型按码写死行为，未登记的码等于当场发明语义（纪律 4「码的集合是封闭的」）。
 * 2. **契约登记了码，代码从不返回**：文档会慢慢变成"愿望清单"，读它的人以为某条路存在。
 *
 * 剩下的第三类——内部**原因**（bootstrap 的 reason、成员装配诊断、操作系统码）——不是错误码，
 * 契约 02 §2.1 已点名；这里用 `INTERNAL_REASONS` 钉住它们，既不要求登记、也不许悄悄变成工具错误码。
 *
 * 判据：`docs/contracts/02-错误码.md` 是唯一权威。这个测试红了，改的是**表**或**代码**，不是测试。
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'

const DOC = 'docs/contracts/02-错误码.md'

/** 内部原因 / 操作系统码 / 显示兜底：契约 §2.1 点过名，不当作错误码。 */
const INTERNAL_REASONS = new Set([
  // 会话级自动初始化的结果原因（{created:false, reason}）
  'NO_SESSION',
  'NOT_MYTEAM',
  'NO_DEFINITIONS',
  'READ_FAILED',
  'ALREADY_INITIALIZED',
  'INIT_FAILED',
  // 成员会话装配的诊断
  'MEMBER_ROLE_PROMPT_FAILED',
  'MEMBER_ROLE_NO_PROMPT',
  'MEMBER_RESTRICT_NO_TOOLS',
  'MEMBER_RESTRICT_ALLOW_FAILED',
  'MEMBER_RESTRICT_FAILED',
  'MEMBER_SETUP_NO_TOOLS',
  'MEMBER_SETUP_RESTRICT_FAILED',
  // 存储健康提示
  'STORE_GROWING',
  'STORE_SLOW_OPEN',
  // 操作系统码：重试判据，不是我们的码
  'ENOENT',
  'EACCES',
  'EPERM',
  'EBUSY',
  'EISDIR',
  'EINVAL',
  // 显示兜底
  'UNKNOWN',
])

/** @param {string} dir @returns {string[]} */
function jsFilesUnder(dir) {
  /** @type {string[]} */
  const files = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = `${dir}/${entry.name}`
    if (entry.isDirectory()) files.push(...jsFilesUnder(path))
    else if (path.endsWith('.js')) files.push(path)
  }
  return files
}

/** 契约里登记过的码：`` `XXXX` `` 形式的反引号常量。 */
function documentedCodes() {
  const text = readFileSync(DOC, 'utf8')
  /** @type {Set<string>} */
  const codes = new Set()
  for (const match of text.matchAll(/`([A-Z][A-Z0-9_]{2,})`/g)) codes.add(match[1])
  return codes
}

/** 契约里标了「预留」的码：允许暂时不出现在代码里。 */
function reservedCodes() {
  const text = readFileSync(DOC, 'utf8')
  /** @type {Set<string>} */
  const reserved = new Set()
  for (const line of text.split('\n')) {
    if (!line.startsWith('|')) continue
    // 「预留」= 已设计、未实现；COMMAND_EXPIRED 那行写的是「不是错误码」
    if (!line.includes('预留') && !line.includes('不是错误码')) continue
    const match = line.match(/`([A-Z][A-Z0-9_]{2,})`/)
    if (match) reserved.add(match[1])
  }
  return reserved
}

/** 代码里出现过的全大写字符串字面量（候选错误码）。 */
function codesInSource() {
  /** @type {Map<string, Set<string>>} */
  const used = new Map()
  for (const file of jsFilesUnder('src')) {
    const text = readFileSync(file, 'utf8')
    for (const match of text.matchAll(/'([A-Z][A-Z0-9_]{2,})'/g)) {
      const code = match[1]
      if (!used.has(code)) used.set(code, new Set())
      used.get(code).add(file.replace('src/', ''))
    }
  }
  return used
}

test('every error code the code can return is registered in contract 02', () => {
  const documented = documentedCodes()
  const used = codesInSource()
  const unregistered = [...used.keys()]
    .filter((code) => !documented.has(code) && !INTERNAL_REASONS.has(code))
    .sort()
  assert.deepEqual(
    unregistered,
    [],
    `unregistered error code(s): ${unregistered.map((code) => `${code} (${[...used.get(code)].slice(0, 2).join(', ')})`).join('; ')} — ` +
      `register them in ${DOC} §2, or add them to INTERNAL_REASONS if they are a reason rather than a code`,
  )
})

test('every code contract 02 does not mark as reserved is actually returned somewhere', () => {
  const used = codesInSource()
  const reserved = reservedCodes()
  const stale = [...documentedCodes()]
    .filter((code) => !used.has(code) && !reserved.has(code) && !INTERNAL_REASONS.has(code))
    .sort()
  assert.deepEqual(
    stale,
    [],
    `code(s) documented but never returned: ${stale.join(', ')} — mark them 预留 in ${DOC}, or delete the row`,
  )
})

test('the reserved list stays honest: a code marked 预留 that is in fact returned should drop the marker', () => {
  const used = codesInSource()
  const reserved = reservedCodes()
  const alreadyLive = [...reserved].filter((code) => used.has(code)).sort()
  assert.deepEqual(
    alreadyLive,
    [],
    `code(s) marked 预留 but present in src/: ${alreadyLive.join(', ')} — remove the 预留 marker in ${DOC}`,
  )
})
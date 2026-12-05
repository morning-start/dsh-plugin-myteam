import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

function walk(dir) {
  const out = []
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) out.push(...walk(path))
    else if (name.endsWith('.js')) out.push(path)
  }
  return out
}

test('the domain layer does no IO and imports nothing above itself', () => {
  const files = walk('src/domain')
  assert.ok(files.length > 10, 'sanity: domain files were found')

  for (const file of files) {
    const text = readFileSync(file, 'utf8')

    // 1) 不准调用读 / 写 / 列（那是 ports / adapters 的事）
    for (const pattern of [/\.read\s*\(/, /\.write\s*\(/, /\.append\s*\(/, /\.list\s*\(/]) {
      assert.doesNotMatch(text, pattern, `${file} calls IO (${pattern}) from the domain layer`)
    }

    // 2) 只允许纯计算用的内置模块（node:crypto 用于内容 hash）
    for (const match of text.matchAll(/from '(node:[^']+)'/g)) {
      assert.equal(match[1], 'node:crypto', `${file} imports ${match[1]}; domain may only use node:crypto`)
    }

    // 3) 不准反向 import 上层
    for (const match of text.matchAll(/from '([^']+)'/g)) {
      assert.doesNotMatch(
        match[1],
        /\.\.\/(app|adapters|ports)\//,
        `${file} imports ${match[1]}; domain must not depend on app/adapters/ports`,
      )
    }
  }
})
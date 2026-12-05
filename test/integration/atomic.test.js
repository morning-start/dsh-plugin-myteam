import test from 'node:test'
import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  cleanupTmpFiles,
  isTmpName,
  listJsonFiles,
  listTmpFiles,
  readJson,
  writeJsonAtomic,
  writeTextAtomic,
} from '../../src/adapters/atomic.js'

/** @returns {Promise<string>} */
async function tempDir() {
  return fs.mkdtemp(join(tmpdir(), 'myteam-atomic-'))
}

test('write then read round-trips, and leaves no temp file behind', async () => {
  const dir = await tempDir()
  const path = join(dir, 'project.json')
  await writeJsonAtomic(path, { schemaVersion: 1, name: 'demo' })

  assert.deepEqual(await readJson(path), { schemaVersion: 1, name: 'demo' })
  assert.deepEqual(await listTmpFiles(dir), [])
  const text = await fs.readFile(path, 'utf8')
  assert.ok(text.endsWith('\n'), 'a trailing newline keeps diffs clean')
})

test('overwrite replaces the whole file atomically, never a half one', async () => {
  const dir = await tempDir()
  const path = join(dir, 'roles.json')
  await writeJsonAtomic(path, { items: [1, 2, 3] })

  // 20 次快速覆写：任何一次之后读出来都必须是完整 JSON
  for (let i = 0; i < 20; i += 1) {
    await writeJsonAtomic(path, { items: Array.from({ length: i }, (_, n) => n) })
    const value = await readJson(path)
    assert.ok(Array.isArray(/** @type {any} */ (value).items))
  }
  assert.deepEqual(await listTmpFiles(dir), [])
})

test('a failed write leaves the previous file intact', async () => {
  const dir = await tempDir()
  const path = join(dir, 'team.json')
  await writeJsonAtomic(path, { name: 'before' })

  // 循环引用会让 JSON.stringify 抛错 —— 这就是"写到一半失败"的替身
  const cyclic = /** @type {any} */ ({ name: 'after' })
  cyclic.self = cyclic
  await assert.rejects(() => writeJsonAtomic(path, cyclic))

  assert.deepEqual(await readJson(path), { name: 'before' })
  assert.deepEqual(await listTmpFiles(dir), [])
})

test('bad JSON is a CONFIG_CORRUPT error, not a silent default', async () => {
  const dir = await tempDir()
  const path = join(dir, 'broken.json')
  await fs.writeFile(path, '{ "name": ', 'utf8')

  await assert.rejects(
    () => readJson(path),
    (error) => {
      assert.equal(/** @type {any} */ (error).code, 'CONFIG_CORRUPT')
      assert.match(/** @type {Error} */ (error).message, /invalid JSON/)
      return true
    },
  )
})

test('missing file surfaces as ENOENT so callers can tell "not configured" from "misconfigured"', async () => {
  const dir = await tempDir()
  await assert.rejects(
    () => readJson(join(dir, 'nope.json')),
    (error) => /** @type {any} */ (error).code === 'ENOENT',
  )
})

test('temp names are exactly the shape the host leaves', () => {
  assert.ok(isTmpName('.3f2a9c1e-0b7d-4a51-9c1a-8e6f2b4d7a10.tmp'))
  // 认多了就会把真实文件当垃圾删掉
  assert.ok(!isTmpName('project.json'))
  assert.ok(!isTmpName('.foo.tmp'))
  assert.ok(!isTmpName('3f2a9c1e-0b7d-4a51-9c1a-8e6f2b4d7a10.tmp'))
  assert.ok(!isTmpName('.3f2a9c1e-0b7d-4a51-9c1a-8e6f2b4d7a10.tmp.bak'))
})

test('cleanup removes only temp files and never touches real ones', async () => {
  const dir = await tempDir()
  const keep = ['project.json', 'roles.json', '.gitignore', 'notes.txt']
  for (const name of keep) await fs.writeFile(join(dir, name), '{}', 'utf8')
  const tmpA = '.11111111-2222-3333-4444-555555555555.tmp'
  const tmpB = '.aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee.tmp'
  for (const name of [tmpA, tmpB]) await fs.writeFile(join(dir, name), 'half', 'utf8')

  assert.equal((await listTmpFiles(dir)).length, 2)
  assert.equal(await cleanupTmpFiles(dir), 2)

  const left = (await fs.readdir(dir)).sort()
  assert.deepEqual(left, [...keep].sort())
})

test('cleanup on a directory that does not exist is a no-op, not a crash', async () => {
  const dir = await tempDir()
  assert.deepEqual(await listTmpFiles(join(dir, 'absent')), [])
  assert.equal(await cleanupTmpFiles(join(dir, 'absent')), 0)
})

test('listJsonFiles skips temp and non-json files and sorts', async () => {
  const dir = await tempDir()
  for (const name of ['b.json', 'a.json', 'readme.md', '.11111111-2222-3333-4444-555555555555.tmp']) {
    await fs.writeFile(join(dir, name), '{}', 'utf8')
  }
  assert.deepEqual(await listJsonFiles(dir), ['a.json', 'b.json'])
  assert.deepEqual(await listJsonFiles(join(dir, 'absent')), [])
})

test('writeTextAtomic works for non-json payloads too', async () => {
  const dir = await tempDir()
  const path = join(dir, 'icon.svg')
  await writeTextAtomic(path, '<svg/>')
  assert.equal(await fs.readFile(path, 'utf8'), '<svg/>')
  assert.deepEqual(await listTmpFiles(dir), [])
})

test('concurrent writers settle on one valid file with no residue', async () => {
  const dir = await tempDir()
  const path = join(dir, 'project.json')
  await Promise.all(
    Array.from({ length: 12 }, (_, i) => writeJsonAtomic(path, { writer: i, items: [i, i, i] })),
  )

  const value = /** @type {any} */ (await readJson(path))
  assert.equal(typeof value.writer, 'number')
  assert.deepEqual(value.items, [value.writer, value.writer, value.writer])
  assert.deepEqual(await listTmpFiles(dir), [])
})
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, readdir, writeFile, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { createFileTable } from '../../src/adapters/file-table.js'

async function tempDir(name) {
  const base = await mkdtemp(join(tmpdir(), 'myteam-file-table-'))
  return { base, dir: join(base, name) }
}

test('a missing directory lists no keys', async () => {
  const { base, dir } = await tempDir('events')
  try {
    const table = createFileTable(dir)
    assert.deepEqual(await table.keys(), [])
    assert.equal(await table.get('team__team-1__1'), undefined)
  } finally {
    await rm(base, { recursive: true, force: true })
  }
})

test('put then get round-trips the value and keys() lists the key once', async () => {
  const { base, dir } = await tempDir('events')
  try {
    const table = createFileTable(dir)
    const value = { type: 'team.created', payload: { name: '追加验证队' } }
    await table.put('team__team-1__1', value)
    await table.put('team__team-2__1', { type: 'team.created' })

    assert.deepEqual(await table.get('team__team-1__1'), value)
    assert.deepEqual((await table.keys()).sort(), ['team__team-1__1', 'team__team-2__1'])

    // 覆盖同一 key 不产生第二个文件
    await table.put('team__team-1__1', { ...value, revision: 2 })
    assert.deepEqual(await table.get('team__team-1__1'), { ...value, revision: 2 })
    assert.equal((await table.keys()).length, 2)
  } finally {
    await rm(base, { recursive: true, force: true })
  }
})

test('remove deletes the key and a leftover temp file is not listed', async () => {
  const { base, dir } = await tempDir('events')
  try {
    const table = createFileTable(dir)
    await table.put('task__task-1__1', { type: 'task.created' })
    await mkdir(dir, { recursive: true })
    // 模拟崩溃残留：.tmp 文件不是事件
    await writeFile(join(dir, '.task__task-1__1.abc.tmp'), '{"partial":', 'utf8')

    assert.deepEqual(await table.keys(), ['task__task-1__1'])

    await table.remove('task__task-1__1')
    assert.equal(await table.get('task__task-1__1'), undefined)
    assert.deepEqual(await table.keys(), [])

    const names = await readdir(dir)
    assert.ok(names.some((name) => name.endsWith('.tmp')), 'the temp artifact stays until cleanup runs')
  } finally {
    await rm(base, { recursive: true, force: true })
  }
})
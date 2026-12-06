import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { createProjectRuntimes, projectDirOf } from '../../src/adapters/project-runtimes.js'

async function tempRoot() {
  const base = await mkdtemp(join(tmpdir(), 'myteam-migrate-'))
  const root = join(base, 'workspace')
  await mkdir(join(root, 'roles'), { recursive: true })
  return { base, root }
}

const readJson = async (path) => JSON.parse(await readFile(path, 'utf8'))

test('the legacy root layout is copied into .myteam once, and legacy files stay', async () => {
  const { base, root } = await tempRoot()
  try {
    const project = { projectId: 'workspace', schemaVersion: 1, name: 'workspace', zones: { zones: { app: ['app/**'] }, revision: 1 } }
    await writeFile(join(root, 'project.json'), JSON.stringify(project, null, 2), 'utf8')
    await writeFile(join(root, 'roles', 'engineer.json'), JSON.stringify({ id: 'engineer', profile: { name: '工程师' } }), 'utf8')

    const runtimes = createProjectRuntimes({})
    assert.equal((await runtimes.ensure(root)).ok, true)

    assert.deepEqual(await readJson(join(projectDirOf(root), 'project.json')), project)
    assert.equal((await readJson(join(projectDirOf(root), 'roles', 'engineer.json'))).profile.name, '工程师')
    assert.equal((await readJson(join(projectDirOf(root), '.layout.json'))).layout, '.myteam/v1')

    // 旧文件还在（只复制、不删除）
    assert.deepEqual(await readJson(join(root, 'project.json')), project)

    // 项目里改过之后，再次打开不会被旧文件覆盖
    const edited = { ...project, name: '改过的项目名' }
    await writeFile(join(projectDirOf(root), 'project.json'), JSON.stringify(edited, null, 2), 'utf8')
    const again = createProjectRuntimes({})
    assert.equal((await again.ensure(root)).ok, true)
    assert.deepEqual(await readJson(join(projectDirOf(root), 'project.json')), edited)
  } finally {
    await rm(base, { recursive: true, force: true })
  }
})

test('a workspace already on the new layout is not migrated again', async () => {
  const { base, root } = await tempRoot()
  try {
    const legacy = { projectId: 'workspace', name: '旧名字', zones: { zones: {}, revision: 1 }, schemaVersion: 1 }
    await writeFile(join(root, 'project.json'), JSON.stringify(legacy, null, 2), 'utf8')

    // 先跑一次迁移
    assert.equal((await createProjectRuntimes({}).ensure(root)).ok, true)

    // 把 marker 与 .myteam/project.json 改成新内容，再放一份不同的旧文件进去
    const fresh = { ...legacy, name: '新名字' }
    await writeFile(join(projectDirOf(root), 'project.json'), JSON.stringify(fresh, null, 2), 'utf8')
    await writeFile(join(root, 'project.json'), JSON.stringify({ ...legacy, name: '又改了旧文件' }, null, 2), 'utf8')

    assert.equal((await createProjectRuntimes({}).ensure(root)).ok, true)
    assert.deepEqual(await readJson(join(projectDirOf(root), 'project.json')), fresh)
  } finally {
    await rm(base, { recursive: true, force: true })
  }
})
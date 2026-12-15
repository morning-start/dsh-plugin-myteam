import test from 'node:test'
import assert from 'node:assert/strict'

import { createProjectInitCommand } from '../../src/app/project-init-command.js'

const session = 'session-1'

/** @param {{ root?: string | null, init?: (sessionId: string) => any }} [options] */
function setup(options = {}) {
  const root = options.root === undefined ? 'E:\\work\\demo' : options.root
  const calls = []
  const command = createProjectInitCommand({
    rootOf: async (sessionId) => {
      calls.push(['rootOf', sessionId])
      return root
    },
    init: async (sessionId) => {
      calls.push(['init', sessionId])
      if (options.init) return options.init(sessionId)
      return { created: true, projectId: 'demo' }
    },
  })
  return { command, calls }
}

test('a human can initialize the project, and the reply names the file it wrote', async () => {
  const { command, calls } = setup()
  const reply = await command(session, '')
  assert.equal(reply.kind, 'success')
  assert.match(reply.text, /已初始化项目/)
  assert.match(reply.text, /E:\\work\\demo/)
  assert.match(reply.text, /\.myteam\\project\.json/)
  assert.match(reply.text, /projectId: demo/)
  assert.deepEqual(calls, [
    ['rootOf', session],
    ['init', session],
  ])
})

test('an already initialized project is reported as such, never as a fresh creation', async () => {
  const { command } = setup({ init: async () => ({ created: false, reason: 'ALREADY_INITIALIZED', projectId: 'demo' }) })
  const reply = await command(session, '{}')
  assert.equal(reply.kind, 'success')
  assert.match(reply.text, /已经初始化过/)
  assert.match(reply.text, /没有覆盖/)
  assert.doesNotMatch(reply.text, /已初始化项目/)
})

test('a session without a workspace is refused before anything is written', async () => {
  const { command, calls } = setup({ root: null })
  const reply = await command(session, '')
  assert.equal(reply.kind, 'error')
  assert.match(reply.text, /没有工作目录/)
  assert.deepEqual(calls, [['rootOf', session]], 'init must not run without a root')
})

test('a write failure keeps the real reason and points at the directory to check', async () => {
  const { command } = setup({ init: async () => ({ created: false, reason: 'INIT_FAILED:EACCES' }) })
  const reply = await command(session, '')
  assert.equal(reply.kind, 'error')
  assert.match(reply.text, /写入失败（EACCES）/)
  assert.match(reply.text, /\.myteam\\/)
})

test('no session id means no target, and that is said plainly', async () => {
  const { command } = setup()
  const reply = await command(null, '')
  assert.equal(reply.kind, 'error')
  assert.match(reply.text, /拿不到会话 id/)
})

test('bad arguments explain the shape instead of guessing', async () => {
  const { command } = setup()
  const reply = await command(session, '{oops}')
  assert.equal(reply.kind, 'error')
  assert.match(reply.text, /JSON/)

  const array = await command(session, '[]')
  assert.equal(array.kind, 'error')
  assert.match(array.text, /JSON 对象/)
})
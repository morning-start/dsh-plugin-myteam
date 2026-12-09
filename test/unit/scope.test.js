import test from 'node:test'
import assert from 'node:assert/strict'

import { checkScope, normalizePath, pathAllowed } from '../../src/domain/scope.js'

const web = { patterns: ['src/web/**'] }

test('paths are normalised so a disguised escape cannot pass as an inner file', () => {
  assert.equal(normalizePath('src/web/a.ts'), 'src/web/a.ts')
  assert.equal(normalizePath('./src/web/a.ts'), 'src/web/a.ts')
  assert.equal(normalizePath('src/web/../web/a.ts'), 'src/web/a.ts')
  assert.equal(normalizePath('src/web/a/../../server/x.ts'), 'src/server/x.ts')
  assert.equal(normalizePath('src\\web\\a.ts'), 'src/web/a.ts', 'Windows separators must not hide the file')
  assert.equal(normalizePath('src//web///a.ts'), 'src/web/a.ts')
})

test('anything that escapes the repository is refused, not clamped', () => {
  // 夹住（把它当成仓库根）会让一次越狱式写入变成一次合法的根目录写入
  for (const bad of ['../outside/x.ts', 'src/../../x.ts', '/etc/passwd', 'C:/Windows/x.ts', 'C:\\Windows\\x.ts', '', '   ', '.', null, 42]) {
    assert.equal(normalizePath(bad), null, JSON.stringify(bad))
  }
})

test('pathAllowed is the one question the guard asks on every write', () => {
  assert.equal(pathAllowed(web, 'src/web/a.ts'), true)
  assert.equal(pathAllowed(web, 'src/server/a.ts'), false)
  assert.equal(pathAllowed({ patterns: [] }, 'src/web/a.ts'), false, 'a read-only member writes nothing')
})

test('an attempt whose changes all stay inside its write set passes the audit (F16)', () => {
  const result = checkScope({
    writeSet: web,
    changedFiles: ['src/web/a.ts', 'src/web/deep/b.ts'],
    // EV3 的大证据住在插件目录里，那里没有成员的写集 —— 不豁免就会让每条大证据都完不成
    evidenceFiles: ['.dsh-myteam/artifacts/log.txt'],
  })
  assert.deepEqual(result, { ok: true, violations: [] })
})

test('the plugin directory is exempt from the audit, so EV3 and F16 can both hold', () => {
  const result = checkScope({
    writeSet: web,
    changedFiles: ['.dsh-myteam/artifacts/big.log', '.dsh-myteam/events/state.json'],
  })
  assert.equal(result.ok, true)
})

test('evidence files are checked too: smuggling an outside file in as evidence is refused', () => {
  const result = checkScope({
    writeSet: web,
    changedFiles: [],
    evidenceFiles: ['src/server/secret.ts'],
  })
  assert.equal(result.ok, false)
  assert.equal(result.violations[0].source, 'evidence')
  assert.match(result.violations[0].reason, /outside the write set/)
})

test('one path reported twice is one violation, with the first source kept', () => {
  const result = checkScope({
    writeSet: web,
    changedFiles: ['src/server/x.ts'],
    evidenceFiles: ['src/server/x.ts'],
  })
  assert.equal(result.violations.length, 1)
  assert.equal(result.violations[0].source, 'session')
})

test('a path that cannot be normalised is a violation of its own kind, with a reason that says why', () => {
  // 三种"归不了一"各自给一句能照着改的话，不再压成一句
  const escaping = checkScope({ writeSet: web, changedFiles: ['../escape.ts'] })
  assert.equal(escaping.ok, false)
  assert.equal(escaping.violations[0].path, null)
  assert.match(escaping.violations[0].reason, /climbs out of the repository/)

  const absolute = checkScope({ writeSet: web, changedFiles: ['/etc/passwd'] })
  assert.equal(absolute.ok, false)
  assert.match(absolute.violations[0].reason, /is absolute/)

  const drive = checkScope({ writeSet: web, changedFiles: ['C:/x.ts'] })
  assert.equal(drive.ok, false)
  assert.match(drive.violations[0].reason, /is absolute/)

  const empty = checkScope({ writeSet: web, changedFiles: [''] })
  assert.equal(empty.ok, false)
  assert.match(empty.violations[0].reason, /is empty/)
})

test('a read-only member that changed anything fails with a reason that says why', () => {
  const result = checkScope({ writeSet: { patterns: [] }, changedFiles: ['src/web/a.ts'] })
  assert.equal(result.ok, false)
  assert.match(result.violations[0].reason, /read-only/)
})

test('nothing changed, nothing violated', () => {
  assert.deepEqual(checkScope({ writeSet: web, changedFiles: [] }), { ok: true, violations: [] })
})
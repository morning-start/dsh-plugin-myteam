import test from 'node:test'
import assert from 'node:assert/strict'

import {
  READ_ONLY,
  covers,
  intersectionDetail,
  intersects,
  isReadOnly,
  isStrictSlice,
  isWithin,
  matches,
  normalizePattern,
  patternContains,
  patternsIntersect,
  resolveWriteSet,
} from '../../src/domain/writeset.js'

const zoneMap = {
  zones: {
    frontend: ['src/web/**'],
    backend: ['src/server/**'],
    docs: ['docs/**', 'README.md'],
  },
}

/** @param {readonly string[]} zones */
const ws = (zones) => {
  const result = resolveWriteSet(zones, zoneMap)
  assert.equal(result.ok, true, `resolveWriteSet(${zones.join(',')}) failed`)
  return /** @type {any} */ (result).value
}

test('a pattern must be project-relative and must not climb out (Z2)', () => {
  assert.equal(normalizePattern('src/**'), 'src/**')
  assert.equal(normalizePattern('./src//a.js'), 'src/a.js')
  assert.equal(normalizePattern('src\\web\\**'), 'src/web/**')

  assert.equal(normalizePattern('../outside'), null)
  assert.equal(normalizePattern('src/../../etc'), null)
  assert.equal(normalizePattern('/etc/passwd'), null)
  assert.equal(normalizePattern('C:\\Windows'), null)
  assert.equal(normalizePattern('~/secret'), null)
  assert.equal(normalizePattern(''), null)
  assert.equal(normalizePattern('  '), null)
})

test('matching is exact, because a wrong rejection blocks real work', () => {
  assert.ok(matches('src/web/app.js', 'src/web/**'))
  assert.ok(matches('src/web/deep/nested/app.js', 'src/web/**'))
  assert.ok(matches('src/web', 'src/web/**'), '** also matches zero segments')

  // 单星不跨目录
  assert.ok(matches('src/web/app.js', 'src/web/*.js'))
  assert.ok(!matches('src/web/deep/app.js', 'src/web/*.js'))
  assert.ok(matches('src/web/a1.ts', 'src/web/a?.ts'))
  assert.ok(!matches('src/web/a12.ts', 'src/web/a?.ts'))

  // 前缀不沾边
  assert.ok(!matches('src/server/app.js', 'src/web/**'))
  assert.ok(!matches('src/webapp/app.js', 'src/web/**'), 'src/web/ is a path boundary, not a string prefix')

  // 根文件
  assert.ok(matches('README.md', 'README.md'))
  assert.ok(!matches('docs/README.md', 'README.md'))
})

test('matching is exact on dotted and braced-looking segments too (no regex surprises)', () => {
  assert.ok(matches('a.b/c.js', 'a.b/*.js'), 'the dot is a literal, not a wildcard')
  assert.ok(!matches('axb/c.js', 'a.b/*.js'))
  assert.ok(matches('src/[x]/a.js', 'src/[x]/a.js'), 'brackets are literal, not a character class')
  assert.ok(!matches('src/x/a.js', 'src/[x]/a.js'))
})

test('intersection is conservative: it may over-report, never under-report', () => {
  // 真的相交
  assert.ok(patternsIntersect('src/web/**', 'src/web/**'))
  assert.ok(patternsIntersect('src/**', 'src/web/**'))
  assert.ok(patternsIntersect('src/web/**', 'src/web/app.js'))

  // 真的不相交
  assert.ok(!patternsIntersect('src/web/**', 'src/server/**'))
  assert.ok(!patternsIntersect('src/web/**', 'docs/**'))
  // 段边界：src/webapp 不在 src/web 里
  assert.ok(!patternsIntersect('src/web/**', 'src/webapp/**'))

  // 已知的保守误报：两个都从 src 起手，谁也不知道会不会撞上
  assert.ok(patternsIntersect('src/web/*.js', 'src/web/*.css'))
})

test('a read-only member conflicts with nobody (D8)', () => {
  assert.equal(isReadOnly(READ_ONLY), true)
  assert.equal(intersects(READ_ONLY, ws(['frontend'])), false)
  assert.equal(intersects(ws(['frontend']), READ_ONLY), false)
  assert.equal(intersects(READ_ONLY, READ_ONLY), false)
})

test('two members on the same zone always conflict, even if a pattern got edited', () => {
  assert.ok(intersects(ws(['frontend']), ws(['frontend'])))
  assert.ok(!intersects(ws(['frontend']), ws(['backend'])))
  assert.ok(!intersects(ws(['frontend']), ws(['docs'])))
})

test('the conflict message names what overlaps, so the user can fix it', () => {
  const detail = intersectionDetail(ws(['frontend']), ws(['frontend']))
  assert.ok(detail.includes('zone:frontend'))
  assert.ok(detail.some((item) => item.includes('src/web/**')))
  assert.deepEqual(intersectionDetail(ws(['frontend']), ws(['backend'])), [])
})

test('an undeclared write set means read-only, not "can write everywhere" (R3/D8)', () => {
  for (const empty of [[], undefined, null]) {
    const result = resolveWriteSet(/** @type {any} */ (empty), zoneMap)
    assert.equal(result.ok, true)
    assert.deepEqual(/** @type {any} */ (result).value, { zones: [], patterns: [] })
    assert.equal(covers(/** @type {any} */ (result).value, 'src/web/app.js'), false)
  }
})

test('a declared zone with no paths is ZONE_UNRESOLVED, not a silent downgrade (R2)', () => {
  const result = resolveWriteSet(['frontend', 'typo-zone'], zoneMap)
  assert.equal(result.ok, false)
  assert.equal(/** @type {any} */ (result).error.code, 'ZONE_UNRESOLVED')
  assert.match(/** @type {any} */ (result).error.message, /typo-zone/)
})

test('a path inside writeZones is a payload error: roles declare names, not paths (R1)', () => {
  const result = resolveWriteSet(['src/web/**'], zoneMap)
  assert.equal(result.ok, false)
  assert.equal(/** @type {any} */ (result).error.code, 'ZONE_UNRESOLVED')
  // 顺便确认：即使项目里真有同名的 zone，角色里写路径也是先被 ZONE_UNRESOLVED 挡住
  assert.equal(resolveWriteSet([''], zoneMap).ok, false)
})

test('an invalid pattern in the project zone map is refused rather than half-applied', () => {
  const result = resolveWriteSet(['ops'], { zones: { ops: ['../outside/**'] } })
  assert.equal(result.ok, false)
  assert.equal(/** @type {any} */ (result).error.code, 'INVALID_PAYLOAD')
})

test('resolved sets are deduplicated and sorted, so equality is meaningful', () => {
  const result = resolveWriteSet(['docs', 'docs'], { zones: { docs: ['docs/**', 'docs/**'] } })
  assert.deepEqual(/** @type {any} */ (result).value, { zones: ['docs'], patterns: ['docs/**'] })
})

test('containment only trusts the X/** form: anything finer fails closed (C25/K2)', () => {
  assert.ok(patternContains('src/**', 'src/web/**'))
  assert.ok(patternContains('src/**', 'src/web/app.js'))
  assert.ok(patternContains('src/web/**', 'src/web/app.js'))
  assert.ok(patternContains('src/**', 'src/**'))
  assert.ok(!patternContains('src/web/**', 'src/**'), 'a narrower zone cannot contain a wider one')
  assert.ok(!patternContains('src/web/**', 'src/server/**'))

  // 更细的通配不认 —— 认了就可能把分身放出去
  assert.ok(!patternContains('src/web/*.js', 'src/web/app.js'))
  assert.ok(!patternContains('src/*', 'src/web/app.js'))
  assert.ok(!patternContains('src/**/test/**', 'src/a/test/b.js'))
})

test('a clone write set must be a strict slice, not an equal set (K2)', () => {
  const parent = ws(['frontend'])
  const slice = { zones: ['frontend'], patterns: ['src/web/feature/**'] }

  assert.ok(isStrictSlice(slice, parent))
  assert.ok(isWithin(slice, parent))
  assert.ok(!isStrictSlice(parent, parent), 'an equal set is not a slice')
  assert.ok(isWithin(parent, parent))
  assert.ok(!isStrictSlice(parent, slice), 'a wider set is an escalation')
  assert.ok(!isStrictSlice({ zones: [], patterns: ['src/server/**'] }, parent))
})

test('covers answers the guard question, and a read-only member covers nothing', () => {
  const frontend = ws(['frontend'])
  assert.ok(covers(frontend, 'src/web/app.js'))
  assert.ok(!covers(frontend, 'src/server/api.js'))
  assert.ok(!covers(frontend, 'package.json'), 'Z3: shared root files belong to no zone')
  assert.ok(!covers(READ_ONLY, 'src/web/app.js'))
})

test('shared root files are covered by nobody unless a zone names them (Z3)', () => {
  // docs zone 显式列了 README.md，所以它被覆盖；package.json 没有任何 zone 认领
  const docs = ws(['docs'])
  assert.ok(covers(docs, 'README.md'))
  assert.ok(!covers(docs, 'package.json'))
})
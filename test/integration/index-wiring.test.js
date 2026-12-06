import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

/**
 * `apply` 里的 `Promise.all` 用一对平行列表：上面解构、下面 `import(...)`。
 * 两边**必须一一对应**——错位一格不会报语法错，只会让某个名字拿到下一个模块的导出，
 * 真机表现为 `<name> is not a function`（抽 `project-stores` 时就踩过，而单测全绿）。
 *
 * 只核对**数量**：命名不统一（`createClock` 来自 `ids.js`、`handlePanelRequest` 来自 `panel.js`），
 * 名字和文件名没有可靠对应关系，硬做会得到一条天天误报的测试。
 */
test('the destructured names and the dynamic imports line up one to one', () => {
  const source = readFileSync(new URL('../../index.js', import.meta.url), 'utf8')
  const destructureStart = source.indexOf('const [\n    {')
  const importsStart = source.indexOf('= await Promise.all([')
  assert.ok(destructureStart > 0 && importsStart > 0, 'both halves of the pending list should exist')

  const destructured = [...source.slice(destructureStart, importsStart).matchAll(/^ {4}\{ ([^}]+) \},$/gm)]
    .map((match) => match[1].trim())
  const imports = [...source.slice(importsStart).matchAll(/^ {4}import\('([^']+)'\),?$/gm)].map((match) =>
    match[1].trim(),
  )

  assert.ok(destructured.length > 10, `expected many destructured names, got ${destructured.length}`)
  assert.equal(
    destructured.length,
    imports.length,
    `destructured ${destructured.length} names but imported ${imports.length} modules:\n` +
      destructured.map((name, index) => `  ${index + 1}. { ${name} } ← ${imports[index] ?? '(missing)'}`).join('\n'),
  )
})
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

import { BUCKETS, NAV } from '../../client/nav.js'
import { KNOWLEDGE_STATUS_ZH, RUN_STATUS_ZH, STATUS_ZH } from '../../client/format.js'
import { CSS, STYLE_ID } from '../../client/theme.js'

const client = readFileSync(new URL('../../client.js', import.meta.url), 'utf8')

test('the shipped artifact still carries the module constants', () => {
  for (const item of NAV) {
    assert.ok(client.includes(`id: '${item.id}'`), `client.js lost nav id ${item.id}`)
    assert.ok(client.includes(`label: '${item.label}'`), `client.js lost nav label ${item.label}`)
    assert.ok(client.includes(item.icon), `client.js lost the icon for ${item.id}`)
  }
  for (const [id, label] of BUCKETS) {
    assert.ok(client.includes(`['${id}', '${label}']`), `client.js lost bucket ${id}/${label}`)
  }
  for (const [key, value] of Object.entries(STATUS_ZH)) {
    assert.ok(client.includes(`${key}: '${value}'`), `client.js lost status ${key}`)
  }
  for (const [key, value] of Object.entries(RUN_STATUS_ZH)) {
    assert.ok(client.includes(`${key}: '${value}'`), `client.js lost run status ${key}`)
  }
  for (const [key, value] of Object.entries(KNOWLEDGE_STATUS_ZH)) {
    assert.ok(client.includes(`${key}: '${value}'`), `client.js lost knowledge status ${key}`)
  }
  assert.ok(client.includes('const shortId ='), 'client.js lost shortId')
  assert.ok(client.includes('const timeOf ='), 'client.js lost timeOf')
})
test('the stylesheet is carried verbatim and keeps its style id', () => {
  const bt = String.fromCharCode(96)
  const start = client.indexOf('const CSS = ' + bt)
  assert.ok(start > 0, 'client.js lost the CSS block')
  const open = client.indexOf(bt, start)
  const close = client.indexOf('\n' + bt, open + 1)
  const shipped = client.slice(open + 1, close)
  assert.equal(shipped, CSS, 'theme.js and client.js stylesheets drifted')
  assert.ok(client.includes("const STYLE_ID = '" + STYLE_ID + "'"), 'client.js lost STYLE_ID')
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

import { BUCKETS, NAV } from '../../client/nav.js'
import { KNOWLEDGE_STATUS_ZH, RUN_STATUS_ZH, STATUS_ZH } from '../../client/format.js'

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
import test from 'node:test'
import assert from 'node:assert/strict'

import { CAPTAIN_TOOL_NAMES, MEMBER_TOOL_NAMES, TOOL_CATALOG } from '../../src/app/tools/catalog.js'
import { createCaptainTools, createMemberTools } from '../../src/app/tools.js'

const namesOf = (tools) => tools.map((tool) => tool.name).sort()

test('registration equals the catalogue: a tool added without an entry fails here, by name', () => {
  assert.deepEqual(namesOf(createCaptainTools({})), [...CAPTAIN_TOOL_NAMES].sort())
  assert.deepEqual(namesOf(createMemberTools({})), [...MEMBER_TOOL_NAMES].sort())

  const registered = [...CAPTAIN_TOOL_NAMES, ...MEMBER_TOOL_NAMES].sort()
  assert.deepEqual(
    TOOL_CATALOG.map((entry) => entry.name).sort(),
    registered,
    'catalogue and registration must name the same tools',
  )
})

test('every registered tool keeps the shape the host expects', () => {
  for (const tool of [...createCaptainTools({}), ...createMemberTools({})]) {
    assert.equal(typeof tool.name, 'string')
    assert.equal(typeof tool.description, 'string')
    assert.equal(typeof tool.parameters, 'object')
    assert.equal(typeof tool.execute, 'function')
    assert.equal(typeof tool.output?.render, 'function')
  }
})
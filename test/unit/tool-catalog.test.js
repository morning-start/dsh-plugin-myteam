import test from 'node:test'
import assert from 'node:assert/strict'

import {
  CAPTAIN_TOOL_NAMES,
  MEMBER_TOOL_NAMES,
  TOOL_CATALOG,
  catalogNamesOf,
} from '../../src/app/tools/catalog.js'

test('the catalogue is the single list: 38 tools, 32 captain + 6 member, no duplicates', () => {
  assert.equal(TOOL_CATALOG.length, 38)
  assert.equal(CAPTAIN_TOOL_NAMES.length, 32)
  assert.equal(MEMBER_TOOL_NAMES.length, 6)

  const names = TOOL_CATALOG.map((entry) => entry.name)
  assert.equal(new Set(names).size, names.length, 'no duplicate tool name')

  for (const entry of TOOL_CATALOG) {
    assert.match(entry.name, /^myteam_[a-z_]+$/, `${entry.name} is not a myteam tool name`)
    assert.ok(['captain', 'member'].includes(entry.role), `${entry.name} has an unknown role`)
    assert.ok(
      ['member', 'team', 'task', 'run', 'knowledge', 'memory', 'effect', 'orchestration'].includes(entry.domain),
      `${entry.name} has an unknown domain`,
    )
  }

  assert.deepEqual(catalogNamesOf('captain'), [...CAPTAIN_TOOL_NAMES])
  assert.deepEqual(catalogNamesOf('member'), [...MEMBER_TOOL_NAMES])
})
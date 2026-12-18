import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'

import { TOOL_CATALOG } from '../../src/app/tools/catalog.js'
import { createEffectTools } from '../../src/app/tools/effect.js'
import { createKnowledgeTools } from '../../src/app/tools/knowledge.js'
import { createCaptainMessageTools } from '../../src/app/tools/message.js'
import { createMemoryTools } from '../../src/app/tools/memory.js'
import { createRunTools } from '../../src/app/tools/run.js'
import { createTaskTools } from '../../src/app/tools/task.js'
import { createTeamTools } from '../../src/app/tools/team.js'

const DOMAINS = {
  team: createTeamTools,
  task: createTaskTools,
  effect: createEffectTools,
  memory: createMemoryTools,
  run: createRunTools,
  knowledge: createKnowledgeTools,
  message: createCaptainMessageTools,
}

const build = (spec) => ({ name: spec.name, description: spec.description })

test('each domain factory can be constructed alone and returns only its own tools', () => {
  for (const [domain, factory] of Object.entries(DOMAINS)) {
    const expected = TOOL_CATALOG.filter((entry) => entry.domain === domain).map((entry) => entry.name)
    const tools = factory({ build, deps: {}, teamIdParam: {}, prepare: async () => ({}) })
    assert.deepEqual(tools.map((tool) => tool.name), expected, `${domain} factory returned the wrong set`)
  }
})

test('domain modules never import each other: only shared/catalog/domain code', () => {
  const names = new Set(Object.keys(DOMAINS).map((domain) => './' + domain + '.js'))
  for (const file of readdirSync('src/app/tools')) {
    // captain.js 是装配点，它当然要 import 各领域；这里只查领域模块彼此
    if (!file.endsWith('.js') || file === 'captain.js') continue
    const text = readFileSync('src/app/tools/' + file, 'utf8')
    for (const match of text.matchAll(/from '([^']+)'/g)) {
      const target = match[1]
      assert.ok(
        !(names.has(target) && target !== './' + file),
        `${file} imports ${target}: domain modules must not depend on each other`,
      )
      assert.ok(!target.includes('/adapters/'), `${file} imports ${target}: the tool layer must not touch adapters`)
    }
  }
})
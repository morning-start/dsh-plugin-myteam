import test from 'node:test'
import assert from 'node:assert/strict'

import { ENTITY_KINDS, ID_PATTERN, eventKey, isValidId } from '../../src/kernel/types.js'
import { MAX_PORT_METHODS, PORT_NAMES } from '../../src/ports/ports.js'

test('entity kinds are the nine the catalog declares', () => {
  assert.deepEqual(
    [...ENTITY_KINDS],
    ['team', 'captain', 'member', 'task', 'command', 'evidence', 'run', 'knowledge', 'message'],
  )
})

test('port names are the eleven from 06, no duplicates', () => {
  assert.equal(PORT_NAMES.length, 11)
  assert.equal(new Set(PORT_NAMES).size, 11)
  assert.ok(PORT_NAMES.includes('Sessions'))
  assert.ok(PORT_NAMES.includes('WorkspaceFiles'))
  assert.equal(MAX_PORT_METHODS, 5)
})

test('event key is path-safe: double underscore, no slashes', () => {
  const key = eventKey('task', 't7', 3)
  assert.equal(key, 'task__t7__3')
  // the storage layer rejects anything outside /^[a-zA-Z0-9_-]+$/ (probe 08 F1)
  assert.match(key, /^[a-zA-Z0-9_-]+$/)
  assert.doesNotMatch(key, /\//)
})

test('ids must be kebab-case so the key stays unambiguous', () => {
  assert.ok(isValidId('t7'))
  assert.ok(isValidId('code-front'))
  assert.ok(!isValidId('T7'))
  assert.ok(!isValidId('t_7')) // underscore would collide with the key separator
  assert.ok(!isValidId('t/7'))
  assert.ok(!isValidId(''))
  assert.equal(ID_PATTERN.source, '^[a-z0-9]+(-[a-z0-9]+)*$')
})

test('eventKey refuses bad input instead of building a broken key', () => {
  assert.throws(() => eventKey('task', 't 7', 1), /path-safe/)
  assert.throws(() => eventKey('user', 't7', 1), /unknown entity kind/)
  assert.throws(() => eventKey('task', 't7', 0), /revision/)
  assert.throws(() => eventKey('task', 't7', 1.5), /revision/)
})
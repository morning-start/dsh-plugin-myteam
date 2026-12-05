import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'

const clientSource = readFileSync('client.js', 'utf8')

/** 一个够用的 React stub：createElement + 三个 hook；不渲染，只返回普通树。 */
function makeReactStub() {
  const createElement = (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat(Infinity) })
  const useState = (initial) => [typeof initial === 'function' ? initial() : initial, () => {}]
  const useEffect = () => {}
  const useCallback = (fn) => fn
  return { createElement, useState, useEffect, useCallback }
}

/** 在沙箱里执行生成的 client.js，返回它注册的 factory 结果。 */
function loadClientModule() {
  let registration = null
  const windowStub = {
    __ModuleLoader__: {
      load({ id, factory }) {
        registration = { id, factory }
      },
    },
  }
  const requireStub = (name) => {
    if (name === 'react') return makeReactStub()
    throw new Error(`unexpected require: ${name}`)
  }
  const run = new Function('window', 'require', clientSource)
  run(windowStub, requireStub)
  assert.ok(registration, 'client.js must call window.__ModuleLoader__.load')
  return registration
}

const textOf = (node) => {
  if (node === null || node === undefined || node === false) return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join(' ')
  return (node.children ?? []).map(textOf).join(' ')
}

const collect = (node, predicate, found = []) => {
  if (!node || typeof node !== 'object') return found
  if (predicate(node)) found.push(node)
  for (const child of node.children ?? []) collect(child, predicate, found)
  return found
}

test('the generated artifact registers the module id and the same inject list', () => {
  const registration = loadClientModule()
  assert.equal(registration.id, '@morning-start/dsh-plugin-myteam')
  const module = registration.factory(() => makeReactStub())
  assert.deepEqual(module.inject, ['slots', 'layout', 'sessions', 'remote', 'remote.commands'])
  assert.equal(typeof module.apply, 'function')
})

test('apply registers both panels, the sidebar entry and the session tab', () => {
  const registration = loadClientModule()
  const module = registration.factory(() => makeReactStub())
  const registered = []
  const ctx = {
    slots: {
      inject(name, fn) {
        fn()
      },
      register(options, render) {
        registered.push({ options, render })
      },
    },
  }
  module.apply(ctx)
  const keys = registered.map((item) => `${item.options.name}:${item.options.key ?? item.options.id}`)
  assert.ok(keys.includes('main:myteam'), 'project panel missing')
  assert.ok(keys.includes('main:myteam-project'), 'global panel missing')
  assert.ok(keys.includes('sidebar.panellist:myteam'), 'sidebar entry missing')
  assert.ok(keys.includes('conversation.view:myteam-project'), 'session tab missing')

  const globalPanel = registered.find((item) => item.options.key === 'myteam')
  const globalTree = globalPanel.render({})
  const globalText = textOf(globalTree.type({ ...globalTree.props }))
  assert.match(globalText, /全局库/)
  assert.match(globalText, /与当前项目分开/)

  const projectPanel = registered.find((item) => item.options.key === 'myteam-project')
  const projectTree = projectPanel.render({ sessionId: 'session-1' })
  assert.equal(typeof projectTree.type, 'function')
  // 页签渲染的是 MyTeamProjectView → 它再渲染 MyTeamPanel：两层组件都要手动展开。
  const projectView = projectTree.type({ ...projectTree.props, sessionId: 'session-1' })
  const panel = projectView.type({ ...projectView.props, sessionId: 'session-1' })
  const text = textOf(panel)
  assert.match(text, /团队视图/)
  assert.match(text, /概览/)
  assert.match(text, /待确认/)
  assert.match(text, /设置/)
  assert.match(text, /审计/)
  const skeleton = collect(panel, (node) => node.props?.className === 'mt-skel')
  assert.equal(skeleton.length, 1, 'loading state should show the skeleton')
  assert.equal(skeleton.length, 1, 'loading state should show the skeleton')
})

test('the committed artifact is exactly what the build script produces', () => {
  const output = execFileSync(process.execPath, ['scripts/build-client.mjs', '--check'], { encoding: 'utf8' })
  assert.match(output, /client\.js is up to date/)
})
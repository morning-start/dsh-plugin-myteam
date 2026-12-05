import test from 'node:test'
import assert from 'node:assert/strict'

import { makeCoreComponents } from '../../client/components/core.js'
import { CSS, STYLE_ID } from '../../client/theme.js'

const h = (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat(Infinity) })

const fakeUseState = (initial) => {
  const value = typeof initial === 'function' ? initial() : initial
  return [value, () => {}]
}

const { Icon, Skeleton, ErrorCard, ChipRow, Unavailable, EmptyProject, InstructionCard } = makeCoreComponents({
  h,
  useState: fakeUseState,
})

const textOf = (node) => {
  if (node === null || node === undefined || node === false) return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join(' ')
  return (node.children ?? []).map(textOf).join(' ')
}

const byClass = (node, className, found = []) => {
  if (!node || typeof node !== 'object') return found
  if (node.props?.className === className) found.push(node)
  for (const child of node.children ?? []) byClass(child, className, found)
  return found
}

test('the stylesheet keeps its id and the root scope', () => {
  assert.equal(STYLE_ID, 'myteam-panel-style')
  assert.ok(CSS.includes('.mt-root{'))
  assert.ok(CSS.includes('.mt-state-card{'))
  assert.ok(CSS.includes('--dsw-alias-bg-base'))
})

test('Icon draws a path with the given d', () => {
  const node = Icon({ d: 'M3 3h7v7H3z' })
  assert.equal(node.type, 'svg')
  assert.equal(node.props.viewBox, '0 0 24 24')
  assert.equal(node.children[0].type, 'path')
  assert.equal(node.children[0].props.d, 'M3 3h7v7H3z')
})

test('Skeleton is four bars', () => {
  const node = Skeleton()
  assert.equal(node.props.className, 'mt-skel')
  assert.equal(node.children.length, 4)
  assert.deepEqual(
    node.children.map((bar) => bar.props.style.width),
    ['38%', '64%', '52%', '70%'],
  )
})

test('ErrorCard switches its title and only explains needs-session', () => {
  const error = ErrorCard({ status: 'error', error: '命令失败：boom', refresh: () => {} })
  const errorText = textOf(error)
  assert.match(errorText, /面板读不到数据/)
  assert.match(errorText, /命令失败：boom/)
  assert.match(errorText, /重试/)
  assert.doesNotMatch(errorText, /在任意会话的顶栏/)

  const needs = ErrorCard({ status: 'needs-session', error: '还没有绑定会话。', refresh: () => {} })
  assert.match(textOf(needs), /还没有绑定会话/)
  assert.match(textOf(needs), /在任意会话的顶栏点一下「团队」/)
})

test('ChipRow shows two chips, then the overflow count with a full title', () => {
  const row = ChipRow({ k: '写集', items: ['a', 'b', 'c', 'd'] })
  assert.match(textOf(row), /写集/)
  assert.match(textOf(row), /…2/)
  const chips = byClass(row, 'mt-kw')
  assert.equal(chips.length, 2)
  const more = byClass(row, 'mt-cap-more')
  assert.equal(more[0].props.title, '另有 2 个：c、d')

  assert.match(textOf(ChipRow({ k: '工具', items: [] })), /未声明/)
})

test('Unavailable hides when healthy and lists bad entities when degraded', () => {
  assert.equal(Unavailable({ snapshot: { degraded: false } }), null)
  const card = Unavailable({
    snapshot: {
      degraded: true,
      unavailable: [{ kind: 'member', id: 'm1', message: '断号', code: 'SEQUENCE_GAP' }],
    },
  })
  const text = textOf(card)
  assert.match(text, /1 个实体会不出来/)
  assert.match(text, /member m1/)
  assert.match(text, /断号/)
  assert.match(text, /SEQUENCE_GAP/)
})

test('EmptyProject explains the reason and the three steps', () => {
  const text = textOf(EmptyProject({ project: { reason: '还没有 project.json' }, onRefresh: () => {} }))
  assert.match(text, /还没有初始化项目/)
  assert.match(text, /原因：还没有 project.json/)
  assert.match(text, /myteam_init/)
  assert.match(text, /myteam_create_team/)
  assert.match(text, /重新读取/)
})

test('InstructionCard renders its fields and genarate button from props', () => {
  const card = InstructionCard({
    title: '新建任务',
    hint: '只生成指令',
    specs: [
      { key: 'title', label: '标题', default: '写两个文件' },
      { key: 'zone', label: 'zone', multiline: false },
    ],
    makeParams: () => ({ tool: 'myteam_task_create', params: {} }),
    onClose: () => {},
    choices: [{ key: 'zone', value: 'app', label: 'app', detail: 'app/**' }],
  })
  const text = textOf(card)
  assert.match(text, /新建任务/)
  assert.match(text, /只生成指令/)
  assert.match(text, /标题/)
  assert.equal(byClass(card, 'mt-input')[0].props.value, '写两个文件')
  assert.match(text, /生成指令/)
  assert.match(text, /app/)
  assert.equal(byClass(card, 'mt-field').length, 2)
  assert.equal(byClass(card, 'mt-input').length, 2)
})
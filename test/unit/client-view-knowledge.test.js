import test from 'node:test'
import assert from 'node:assert/strict'

import { KnowledgeCard, renderKnowledge, renderKnowledgeDetail } from '../../client/views/knowledge.js'
import { makeCoreComponents } from '../../client/components/core.js'
import { makeSnapshot } from '../fakes/client-snapshot.js'
import { byTag, fakeUseState, h, textOf } from '../fakes/fake-h.js'

const ui = makeCoreComponents({ h, useState: fakeUseState })
const noop = () => {}

const proposed = {
  id: 'knowledge-1-aaaa',
  title: '先写失败用例',
  body: '边界优先：先让测试红，再让它绿。',
  status: 'proposed',
  revision: 1,
  evidenceIds: ['evidence-1'],
  sourceTaskIds: ['task-10-0f6ac0db'],
  proposedBy: { kind: 'member', memberId: 'member-5-987875e6b' },
  createdAt: Date.UTC(2026, 11, 5, 8, 0, 0),
  updatedAt: Date.UTC(2026, 11, 5, 9, 0, 0),
}
const adopted = {
  id: 'knowledge-2-bbbb',
  title: '完成前要证据',
  body: '没有证据的任务不能被完成。',
  status: 'adopted',
  revision: 2,
  evidenceIds: ['evidence-1', 'evidence-2'],
  sourceTaskIds: [],
  adoptedBy: { kind: 'captain', teamId: 'team-1-1a2b3c4d' },
}

test('the knowledge page explains its single entry point when empty', () => {
  const text = textOf(renderKnowledge({ h, snapshot: makeSnapshot({ knowledge: [] }), onOpen: noop, ui }))
  assert.match(text, /还没有知识。成员或队长可以用 myteam_knowledge_propose 提案。/)
})

test('the knowledge page counts entries and banners the proposals', () => {
  const text = textOf(renderKnowledge({ h, snapshot: makeSnapshot({ knowledge: [proposed, adopted] }), onOpen: noop, ui }))
  assert.match(text, /2 条知识/)
  assert.match(text, /1 条待采纳/)
  assert.match(text, /1 条已采纳/)
  assert.match(text, /1 条知识提案待确认/)
  assert.match(text, /采纳需要至少一条证据/)
  assert.match(text, /待采纳/)
  assert.match(text, /已采纳/)
})

test('knowledge cards carry status, revision, body and counts, and open the detail', () => {
  const opened = []
  const card = KnowledgeCard({ h, entry: proposed, onOpen: (id) => opened.push(id) })
  const text = textOf(card)
  assert.match(text, /先写失败用例/)
  assert.match(text, /待采纳/)
  assert.match(text, /rev 1/)
  assert.match(text, /边界优先/)
  assert.match(text, /证据 1/)
  assert.match(text, /来源任务 1/)
  card.props.onClick()
  assert.deepEqual(opened, ['knowledge-1-aaaa'])
})

test('a superseded entry points at its replacement', () => {
  const entry = { ...adopted, status: 'superseded', supersededBy: 'knowledge-3-cccc' }
  const pageText = textOf(renderKnowledge({ h, snapshot: makeSnapshot({ knowledge: [entry] }), onOpen: noop, ui }))
  assert.match(pageText, /已被取代/)

  const cardText = textOf(KnowledgeCard({ h, entry, onOpen: noop }))
  assert.match(cardText, /已被取代/)
  assert.match(cardText, /→ knowledge-3-cccc/)
})

test('the knowledge detail shows actors, ids and the body', () => {
  const text = textOf(renderKnowledgeDetail({ h, entry: proposed, onBack: noop }))
  assert.match(text, /‹ 返回知识/)
  assert.match(text, /先写失败用例/)
  assert.match(text, /证据/)
  assert.match(text, /evidence-1/)
  assert.match(text, /task-10-0f6ac0db/)
  assert.match(text, /提案人/)
  assert.match(text, /成员 member-5-987875e6b/)
  assert.match(text, /采纳人/)
  assert.match(text, /被谁取代/)
  assert.match(text, /正文/)
  assert.match(text, /边界优先：先让测试红，再让它绿。/)
})

test('a source task in the detail is a link: clicking it opens that task', () => {
  const opened = []
  const node = renderKnowledgeDetail({ h, entry: proposed, onBack: noop, onOpenTask: (id) => opened.push(id) })
  const link = byTag(node, 'button').find((button) => textOf(button) === 'task-10-0f6ac0db')
  assert.ok(link, 'source task is not a button')
  link.props.onClick()
  assert.deepEqual(opened, ['task-10-0f6ac0db'])

  // 没接线时退化成纯文本，不画一个点了没反应的按钮
  const plain = renderKnowledgeDetail({ h, entry: proposed, onBack: noop })
  assert.equal(byTag(plain, 'button').filter((button) => textOf(button) === 'task-10-0f6ac0db').length, 0)
})

test('empty lists in the detail say （无） and a missing body says so', () => {
  const text = textOf(
    renderKnowledgeDetail({
      h,
      entry: { ...adopted, evidenceIds: [], sourceTaskIds: [], body: '', supersededBy: null },
      onBack: noop,
    }),
  )
  assert.match(text, /（无）/)
  assert.match(text, /（没有正文）/)
  assert.match(text, /队长 team-1-1a2b3c4d/)
})
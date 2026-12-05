import test from 'node:test'
import assert from 'node:assert/strict'

import { renderSettings } from '../../client/views/settings.js'
import { makeCoreComponents } from '../../client/components/core.js'
import { makeSnapshot } from '../fakes/client-snapshot.js'
import { byTag, fakeUseState, h, textOf } from '../fakes/fake-h.js'

const ui = makeCoreComponents({ h, useState: fakeUseState })
const noop = () => {}
const base = {
  h,
  snapshot: makeSnapshot(),
  onUpdate: noop,
  message: null,
  busy: false,
  onMigrate: noop,
  migrateMessage: null,
  migrateBusy: false,
  useState: fakeUseState,
  ui,
}

const buttonWith = (node, text) => byTag(node, 'button').find((button) => textOf(button).includes(text))

test('the settings page lists project and storage facts', () => {
  const text = textOf(renderSettings(base))
  assert.match(text, /配置与存储/)
  assert.match(text, /projectId/)
  assert.match(text, /default-workspace/)
  assert.match(text, /schemaVersion/)
  assert.match(text, /product \/ app \/ tests/)
  assert.match(text, /0 个（roles\/\*\.json）/)
  assert.match(text, /myteam_events \/ events/)
  assert.match(text, /myteam_memory \/ banks \+ entries/)
  assert.match(text, /myteam_effects \/ receipts/)
  assert.match(text, /session_projcache（宿主侧）/)
})

test('an uninitialized project says so and shows the reason instead of zones', () => {
  const text = textOf(
    renderSettings({
      ...base,
      snapshot: makeSnapshot({
        project: { initialized: false, reason: '工作区里还没有 project.json', zones: null },
      }),
    }),
  )
  assert.match(text, /未初始化/)
  assert.match(text, /工作区里还没有 project.json/)
})

test('effect receipts show error, empty and items newest first', () => {
  const errorText = textOf(
    renderSettings({ ...base, snapshot: makeSnapshot({ effects: { error: 'store closed', items: [] } }) }),
  )
  assert.match(errorText, /读不到回执：store closed/)

  const emptyText = textOf(renderSettings({ ...base, snapshot: makeSnapshot({ effects: { items: [] } }) }))
  assert.match(emptyText, /还没有回执。/)

  const node = renderSettings({
    ...base,
    snapshot: makeSnapshot({
      effects: {
        items: [
          { requestKey: 'release_a', status: 'completed' },
          { requestKey: 'release_b', status: 'requested' },
        ],
      },
    }),
  })
  const text = textOf(node)
  assert.match(text, /release_a/)
  assert.match(text, /completed/)
  assert.match(text, /release_b/)
  assert.ok(text.indexOf('release_b') < text.indexOf('release_a'), 'newest receipt must come first')
})

test('migration only checks, with busy state and its output', () => {
  const calls = []
  const node = renderSettings({ ...base, onMigrate: (payload) => calls.push(payload) })
  buttonWith(node, '检查可迁移项').props.onClick()
  assert.deepEqual(calls, [{ dryRun: true }])

  const busy = renderSettings({ ...base, migrateBusy: true, migrateMessage: '3 条 v1 事件' })
  const text = textOf(busy)
  assert.match(text, /检查中…/)
  assert.equal(buttonWith(busy, '检查中…').props.disabled, true)
  assert.match(text, /3 条 v1 事件/)
})

test('the zone form routes add and remove through onUpdate', () => {
  const calls = []
  const node = renderSettings({ ...base, onUpdate: (payload) => calls.push(payload) })
  buttonWith(node, '添加 zone').props.onClick()
  buttonWith(node, '删除 zone').props.onClick()
  assert.deepEqual(calls, [
    { addZones: [{ zone: '', globs: [] }] },
    { removeZones: [''] },
  ])
  assert.match(textOf(node), /添加 zone/)
  assert.match(textOf(node), /\*\*不写 project\.updated 事件\*\*/)
})

test('without onUpdate the section stays read-only and only shows the skeleton', () => {
  const node = renderSettings({ ...base, onUpdate: undefined })
  assert.equal(buttonWith(node, '添加 zone'), undefined)
  const text = textOf(node)
  assert.match(text, /怎么改项目设置/)
  assert.match(text, /只读/)
  assert.match(text, /"projectId": "default-workspace"/)
})

test('a write message is shown next to the form', () => {
  const text = textOf(renderSettings({ ...base, message: 'zones 已更新（revision 2）', busy: true }))
  assert.match(text, /zones 已更新（revision 2）/)
  assert.match(text, /写入中…/)
})
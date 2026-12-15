/**
 * 生命周期守门（`docs/architecture/10-生命周期.md` §4 的"后续"项）：
 * **插件只允许订阅这些宿主事件**。新增订阅必须显式改这张表——它决定我们能在哪个阶段做事。
 *
 * 为什么这么卡：S2（回合结束）/ S3（会话关闭）在文档里是"什么都不做"。
 * 一旦有人在 `turn/end` 里挂一个监听、顺手写一条事件，生命周期就又变成"到处都能改状态"，
 * 而这正是这套规范化想消灭的形状。用一张**允许清单**把它钉住，比写注释可靠。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const ALLOWED = new Set(['agent/created'])
const FORBIDDEN = ['turn/start', 'turn/end', 'session/closed', 'session/end']

const SUBSCRIPTION = /ctx\.on\(\s*['"]([^'"]+)['"]/g

function subscriptionsIn(source) {
  const names = []
  for (const match of source.matchAll(SUBSCRIPTION)) names.push(match[1])
  return names
}

test('the plugin only subscribes to the host events it is allowed to act on', () => {
  const source = readFileSync(new URL('../../index.js', import.meta.url), 'utf8')
  const names = subscriptionsIn(source)

  assert.ok(names.length > 0, 'sanity: the scan must actually find subscriptions, otherwise this guard is decoration')
  const unexpected = names.filter((name) => !ALLOWED.has(name))
  assert.deepEqual(unexpected, [], `unexpected host subscription(s): ${unexpected.join(', ')}`)
})

test('nothing subscribes to the turn or session-close lifecycle stages', () => {
  const source = readFileSync(new URL('../../index.js', import.meta.url), 'utf8')
  const names = subscriptionsIn(source)
  const forbidden = names.filter((name) => FORBIDDEN.includes(name))
  assert.deepEqual(forbidden, [], `S2/S3 must stay "do nothing", but found: ${forbidden.join(', ')}`)
})

test('the scan itself works: a known-bad source is detected', () => {
  // 负例：守卫要能抓到"有人真的挂了 turn/end"，否则上面两条永远绿
  const bad = "ctx.on('turn/end', () => { appendOne() })"
  assert.deepEqual(subscriptionsIn(bad), ['turn/end'])
  assert.ok(subscriptionsIn(bad).some((name) => FORBIDDEN.includes(name)))
})
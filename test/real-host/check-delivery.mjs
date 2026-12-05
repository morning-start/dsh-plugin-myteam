#!/usr/bin/env node
/**
 * 真机证据核对器（不是单测：需要一次真宿主跑出来的事件存储）。
 *
 * 用法：
 *   node test/real-host/check-delivery.mjs <事件目录>
 *   MYTEAM_EVENT_STORE=<目录> node test/real-host/check-delivery.mjs
 *
 * 事件目录 = `<DSH_HOME>/storages/myteam_events/events`（沙盒默认
 * `tmp/sandboxes/dev/home/storages/myteam_events/events`）。
 *
 * 它只读文件、不连宿主、不写任何东西；核对的是「冷成员换绑后真的收到过工单」：
 *   1) 至少一条 `member.rebound`，且 generation >= 2、previousSessionRef 与 sessionRef 不同；
 *   2) 同一个成员在**新会话**里写出过 `command.reported`（progress 或 submit）；
 *   3) 报告时间晚于换绑时间（顺序对）。
 * 另外打印 `member.cloned` 条数，作为"分封制链路"的旁证。
 *
 * 退出码：0 = 判据全部成立；1 = 有判据不成立（逐条打印为什么）。
 */

import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

const dir = process.argv[2] ?? process.env.MYTEAM_EVENT_STORE ?? ''
if (dir === '') {
  console.error('usage: node test/real-host/check-delivery.mjs <events-dir>')
  process.exit(2)
}

/** @returns {any[]} */
function readEvents(directory) {
  const records = []
  for (const name of readdirSync(directory)) {
    const path = join(directory, name)
    if (!statSync(path).isFile()) continue
    try {
      const parsed = JSON.parse(readFileSync(path, 'utf8'))
      if (parsed?.record?.type) records.push(parsed.record)
    } catch {
      // 坏文件跳过：核对器不替宿主判断"这算不算数"，只读得出来的
    }
  }
  return records
}

const events = readEvents(dir)
const rebounds = events.filter((event) => event.type === 'member.rebound')
const reports = events.filter((event) => event.type === 'command.reported')
const clones = events.filter((event) => event.type === 'member.cloned')

/** @type {string[]} */
const failures = []

if (rebounds.length === 0) {
  failures.push('没有 member.rebound：冷成员派活这条路径没走到（或存储目录不对）')
}

for (const rebind of rebounds) {
  const memberId = rebind.entity?.id
  const next = rebind.payload?.sessionRef
  const previous = rebind.payload?.previousSessionRef
  const label = `${memberId} ${previous?.id ?? '(none)'} → ${next?.id ?? '(none)'} gen ${next?.generation}`

  if (!next?.id) failures.push(`${label}: payload.sessionRef.id 缺失`)
  if (!Number.isInteger(next?.generation) || next.generation < 2) {
    failures.push(`${label}: generation 必须 >= 2（换一次算一代）`)
  }
  if (previous?.id && previous.id === next?.id) failures.push(`${label}: 新旧会话是同一个，换绑没有意义`)

  const reported = reports.filter(
    (event) =>
      event.actor?.memberId === memberId &&
      event.actor?.session?.id === next?.id &&
      Number(event.at ?? 0) >= Number(rebind.at ?? 0),
  )
  if (reported.length === 0) {
    failures.push(`${label}: 新会话里没有晚于换绑的 command.reported——工作单可能没送到`)
  } else {
    const kinds = [...new Set(reported.map((event) => event.payload?.kind))].join('/')
    console.log(`PASS ${label}：新会话有 ${reported.length} 条报告（kind=${kinds}）`)
  }
}

console.log(`member.rebound=${rebounds.length}  command.reported=${reports.length}  member.cloned=${clones.length}`)

if (failures.length > 0) {
  for (const failure of failures) console.error('FAIL ' + failure)
  process.exit(1)
}
console.log('PASS 冷成员投递：换绑 → 新会话收到工单 → 有报告')
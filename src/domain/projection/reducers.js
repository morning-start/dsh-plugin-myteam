/**
 * 事件类型 → reducer 的**唯一**注册表。
 *
 * 这张表是 fold 的入口目录：类型在 [contracts/01](../../../docs/contracts/01-事件目录.md) 里登记了、
 * 却没在这里出现，fold 会报 `UNKNOWN_EVENT`（"registered but has no reducer"）——
 * 也就是说**漏接一个类型会在第一次读到它的时候立刻炸**，不会静默丢事件。
 *
 * 加一个事件类型的动作固定为三步：改契约目录 → 改 `kernel` 的 `EVENT_TYPES` → 在这里接上。
 * 前两步有测试钉着（`events.js` 的类型表与目录一致），第三步由这个文件的存在强制。
 */

import { commandReducers } from './command.js'
import { evidenceReducers } from './evidence.js'
import { knowledgeReducers } from './knowledge.js'
import { memberReducers } from './member.js'
import { messageReducers } from './message.js'
import { runReducers } from './run.js'
import { taskAttemptReducers } from './task-attempt.js'
import { taskLifecycleReducers } from './task-lifecycle.js'
import { teamReducers } from './team.js'

/**
 * @typedef {(data: any, payload: any, event: import('../../kernel/types.js').EventRecord, ctx: import('./context.js').Ctx) => any} Reducer
 */

/**
 * 一个 reducer：拿当前数据（新建时是 null）+ payload，返回新数据。
 * 只改自己这一份 `data`，**不许写别处**；只读 `ctx` 是允许的（完成时要数证据）。
 *
 * @type {Record<string, Reducer>}
 */
export const REDUCERS = Object.freeze({
  ...teamReducers,
  ...memberReducers,
  ...taskLifecycleReducers,
  ...taskAttemptReducers,
  ...commandReducers,
  ...evidenceReducers,
  ...runReducers,
  ...knowledgeReducers,
  ...messageReducers,
})
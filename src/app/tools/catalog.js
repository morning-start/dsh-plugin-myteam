/**
 * 工具目录：**38 个工具的唯一清单**（契约 07 加了编排 2 个）。
 *
 * 名字与归属只写在这里；注册面、成员 deny 清单、测试都从它派生。
 * 加一个工具必须同时改这里，否则 `test/integration/tool-catalog.test.js` 会点名是谁没登记。
 *
 * `role`：`captain` 只出现在队长会话，`member` 只出现在成员会话。
 * `domain`：工具归属的领域，与 `src/app/tools/<domain>.js` 一一对应。
 */

/** @typedef {{ name: string, domain: string, role: 'captain' | 'member' }} ToolCatalogEntry */

/** @type {readonly ToolCatalogEntry[]} */
export const TOOL_CATALOG = Object.freeze([
  // 成员（6）：上报、证据、知识提案、记忆、自派分身、收直属汇报
  { name: 'myteam_report', domain: 'member', role: 'member' },
  { name: 'myteam_evidence', domain: 'member', role: 'member' },
  { name: 'myteam_knowledge_propose', domain: 'member', role: 'member' },
  { name: 'myteam_memory_note', domain: 'member', role: 'member' },
  { name: 'myteam_clone_self', domain: 'member', role: 'member' },
  { name: 'myteam_collect_reports', domain: 'member', role: 'member' },

  // 消息（契约 01 #36）：成员↔成员 / 成员↔队长的定向消息。
  // 成员两个住在 `member.js`（成员工具都在那儿），队长两个住在 `message.js`。
  // 名字分开不是风格问题：成员作用域会 deny 掉队长工具名，同名会摘掉成员自己的收件箱。
  { name: 'myteam_tell', domain: 'member', role: 'member' },
  { name: 'myteam_inbox', domain: 'member', role: 'member' },
  { name: 'myteam_message', domain: 'message', role: 'captain' },
  { name: 'myteam_messages', domain: 'message', role: 'captain' },

  // 团队与名册（7）
  { name: 'myteam_init', domain: 'team', role: 'captain' },
  { name: 'myteam_create_team', domain: 'team', role: 'captain' },
  { name: 'myteam_appoint', domain: 'team', role: 'captain' },
  { name: 'myteam_pause', domain: 'team', role: 'captain' },
  { name: 'myteam_resume', domain: 'team', role: 'captain' },
  { name: 'myteam_release', domain: 'team', role: 'captain' },
  { name: 'myteam_archive', domain: 'team', role: 'captain' },

  // 任务与队列（10）——顺序 = 注册顺序
  { name: 'myteam_task_create', domain: 'task', role: 'captain' },
  { name: 'myteam_task_revoke', domain: 'task', role: 'captain' },
  { name: 'myteam_task_cancel', domain: 'task', role: 'captain' },
  { name: 'myteam_task_archive', domain: 'task', role: 'captain' },
  { name: 'myteam_task_dep', domain: 'task', role: 'captain' },
  { name: 'myteam_task_assign', domain: 'task', role: 'captain' },
  { name: 'myteam_drain', domain: 'task', role: 'captain' },
  { name: 'myteam_review', domain: 'task', role: 'captain' },
  { name: 'myteam_complete', domain: 'task', role: 'captain' },
  { name: 'myteam_interrupt', domain: 'task', role: 'captain' },

  // Run（4）
  { name: 'myteam_run_create', domain: 'run', role: 'captain' },
  { name: 'myteam_run_update', domain: 'run', role: 'captain' },
  { name: 'myteam_run_cancel', domain: 'run', role: 'captain' },
  { name: 'myteam_run_complete', domain: 'run', role: 'captain' },

  // 知识（4，队长侧）
  { name: 'myteam_knowledge_adopt', domain: 'knowledge', role: 'captain' },
  { name: 'myteam_knowledge_reject', domain: 'knowledge', role: 'captain' },
  { name: 'myteam_knowledge_revise', domain: 'knowledge', role: 'captain' },
  { name: 'myteam_knowledge_supersede', domain: 'knowledge', role: 'captain' },

  // 记忆（3，队长侧）
  { name: 'myteam_memory_open', domain: 'memory', role: 'captain' },
  { name: 'myteam_memory_write', domain: 'memory', role: 'captain' },
  { name: 'myteam_memory_archive', domain: 'memory', role: 'captain' },

  // 副作用（2）
  { name: 'myteam_effect_request', domain: 'effect', role: 'captain' },
  { name: 'myteam_effect_settle', domain: 'effect', role: 'captain' },

  // 编排（2，契约 07）：实例化工作流、派活建议（只读）
  { name: 'myteam_workflow_apply', domain: 'orchestration', role: 'captain' },
  { name: 'myteam_plan', domain: 'orchestration', role: 'captain' },
])

/** @param {'captain' | 'member'} role */
export function catalogNamesOf(role) {
  return TOOL_CATALOG.filter((entry) => entry.role === role).map((entry) => entry.name)
}

export const CAPTAIN_TOOL_NAMES = Object.freeze(catalogNamesOf('captain'))
export const MEMBER_TOOL_NAMES = Object.freeze(catalogNamesOf('member'))
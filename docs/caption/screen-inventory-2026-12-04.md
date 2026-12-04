# 设计稿覆盖盘点（2026-12-04）

`design/` 共 39 屏。这份表回答一件事：**每一屏现在到哪一步，差什么。**
分类只有三种，不写"部分完成"这种模糊词：

- **已实现**：面板里有对应界面或流程，真机验证过（截图为证）。
- **可做未做**：契约与用例都已允许，缺的只是 UI 工作量。
- **缺契约 / 缺层**：要新事件、新命令，或整个全局层还没建。

## 一、已实现（20 屏）

| 设计稿 | 面板位置 | 证据 |
|---|---|---|
| `p-overview` | 概览 | `docs/caption/overview-page-2026-12-04.png` |
| `p-approval` | 待确认（两段确认） | `approval-page-2026-12-04.png`、`audit-after-approval-2026-12-04.png` |
| `p-tasks` | 任务 · 看板 | `tasks-page-2026-12-04.png` |
| `p-lanes` | 任务 · 泳道 | `task-lanes-2026-12-04.png` |
| `p-dag` | 任务 · 依赖图 | `task-graph-2026-12-04.png` |
| `p-task` | 任务详情（验收 / 证据 / 尝试 / 裁决） | `task-detail-2026-12-04.png` |
| `p-task-new` | 新建任务表单（生成 `myteam_task_create` 指令） | `task-new-form-2026-12-04.png` |
| `p-teams` | 团队页 | `team-page-2026-12-04.png` |
| `p-team-new` | 新建团队表单（生成指令） | 同上「团队」截图 + 3daa597 |
| `p-roster` | 团队 · 名册卡（在册 / 已离开分组） | `roster-left-group-2026-12-04.png` |
| `p-roster-tree` | 团队 · 名册树 | `roster-tree-2026-12-04.png` |
| `p-member-archive` | 释放 / 归档走工具，面板显示「已释放 / 已归档」 | `member-archived-2026-12-04.png` |
| `p-dissolve` | 团队卡「解散」两段确认（人类命令） | `team-dissolved-2026-12-04.png` |
| `p-runs` | 运行页 | `runs-page-2026-12-04.png` |
| `p-knowledge` | 知识页 | `knowledge-page-2026-12-04.png` |
| `p-memory` | 记忆页（bank 卡 + 经验） | `memory-page-2026-12-04.png` |
| `p-audit` | 审计页（事件尾巴） | `audit-page-2026-12-04.png` |
| `p-defs` | 定义页（zone + 角色 + hash） | `definitions-page-2026-12-04.png` |
| `p-states` | 错误 / 加载 / 降级三态 | `state-error-2026-12-04.png`、`state-degraded-2026-12-04.png` |
| `p-unavailable` | 降级清单（同状态页，逐条列坏实体） | 同上 |

## 二、可做未做（5 屏，不动契约）

| 设计稿 | 缺什么 | 备注 |
|---|---|---|
| `p-verdict` | 独立裁决弹层 | 数据已有：任务详情里带最近 3 条 verdict；做成弹层只是 UI |
| `p-role` | 单角色详情页 | 定义页已列出全部字段，缺"点进去看一个人设全文" |
| `p-drag` | 拖拽改依赖 | `addDependency` / `removeDependency` 用例已有，缺拖拽交互与画线 |
| `p-settings` | 项目设置页 | 只读部分等于定义页；**写入**要一个"人类改 project.json"的入口（新入口，不是新事件） |
| `p-summon` | 召唤成员 | 聘任表单已覆盖"生成员"的主路径；"召唤"若指临时拉一个未聘任的会话，则要新入口 |

## 三、缺契约 / 缺层（14 屏）

| 设计稿 | 缺什么 |
|---|---|
| `p-archive` | **没有 `task.archived`**。现在只能 `task.cancelled`（终态、不解除下游），归档是另一件事 |
| `p-release` | 发布语义没有定义（谁能发、发了之后什么状态） |
| `p-migrate` | v1 → v2 迁移：`upcast` 有纯函数，但缺触发命令与跨项目操作入口 |
| `g-overview` | 全局概览：现在只有 project 级投影，没有跨项目的读取面 |
| `g-roles` / `g-role` / `g-role-edit` | 全局角色库：`role.*` 目前是**文件定义**（C1），面板没有全局域可读；编辑还要人类入口 |
| `g-blueprints` / `g-blueprint` / `g-blueprint-edit` | 蓝图库整套没有模型（事件目录里没有 blueprint） |
| `g-workflows` / `g-workflow` / `g-workflow-edit` | 工作流同上 |
| `g-publish` | 发布到全局库：依赖蓝图 / 角色库两层 |

## 结论

- **能发 `v0.1.0`**：20 屏已实现，5 屏可做未做都属于"锦上添花"而不是骨架缺失；没有一屏是"看起来能用、点下去出错"。
- **要往后做，必须先定契约**：`task.archived`、发布语义、迁移触发、以及整个 **global 层**（蓝图 / 角色库 / 工作流）。
  这四件都不是 UI 工作量，写再多屏也只是画饼。
- `p-settings` 的写入端有一个产品问题要你拍板：**人类能不能直接改 `project.json`**（改完靠 `stamp` 刷新），
  还是必须经过一个 `project.updated` 事件。前者简单但绕开事件流，后者要新契约。
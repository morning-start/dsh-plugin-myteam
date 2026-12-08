# 编排接线（契约 07）开发台账 2026-12-08

> 本文是一次改造的过程记录（`docs/caption/` 的惯例）：看到了什么、决定了什么、证明了什么、**没验到什么**。
> 契约在 [07 · 可复用资源与编排](../contracts/07-可复用资源与编排.md)，那份是唯一权威。

## 1. 起点：用户的一句话

「有工作流就够了，这所谓的自我进化就是一个工作流。要让 lead 能按工作流合适地安排每个队员，能布局整个编排。」

读代码后确认的四个断点（契约 07 §三）：

1. `create_team` 不读蓝图 → `roster` 没被执行；
2. `task_create` 不知道 `templateKey / roleId` → `taskTemplates` 没被执行；
3. `run_create` 的 `taskMap` 要手填；
4. `gates / count / completionCondition` 只是展示。

## 2. 开发前的几个判断（以及为什么）

### 2.1 实例化 = 批量诞生实体，不是"一个动作多步状态"

`workflow_apply` 一次调用会写 N 条 `task.created` + 一条 `run.created`。这与 C3（一个业务动作 = 一条事件）
看起来冲突，但 C3 管的是**同一个实体**的一次动作：每个任务的诞生各写一条，没有半截状态。
**没有**把 N 条任务塞进一条 `tasks.bulk_created` 事件——那会让单个任务的 revision 失去意义。

### 2.2 派活建议只做"建议"，不做"自动派"

宿主对子代理回执的语义是 **原子级**：子代理通常在回合结束时一次性写出 `command.reported`
（progress / submit），中途没有稳定的"轮询点"可挂。如果队长"按工作流自动派 → 等回执 → 再派下一个"，
只会写一堆**轮询**，而轮询本身既烧 token 又打断队长与用户的对话。

所以：**队长是同步点**。工作流给的是"谁该做哪件事、依赖是什么"；什么时候推进由队长在对话里决定。

### 2.3 `roleId` 只对"成员"是硬约束

`builtin/basic-squad.json` 的 roster 里有 **product / engineer / reviewer** 三个角色，而 `basic-delivery`
的模板要求的也是这三个——三人群恰好覆盖。但一个只有两个角色的队跑同一个工作流时，若把角色做成硬约束，
就直接卡死。所以：

- **有匹配角色的成员** → 候选里排最前，理由写"角色匹配"；
- **没有匹配角色的成员** → 仍然列出（标 `role: false`），由队长显式指定；
- 队长在 `assign` 里显式指定不匹配角色的人 → **允许**，返回里注明"角色不匹配（用户指定）"。

**没有把"派错角色"做成拒绝**：那是靠声明把一个可用的路径堵死。要拒绝的话需要一条"该角色一定能做"
的证据，而模型里没有这条证据。

## 3. 做了什么（按契约的实现顺序）

| 层 | 改了什么 | 钉住它的测试 |
|---|---|---|
| 契约 | 新增 [07](../contracts/07-可复用资源与编排.md)；01 的 `team.created / task.created` payload；05 改成"三种资源"；06 §四 的"不新增实例化工具"标作废；01 §1.4 资源表；02 F24–F27；`AGENTS.md` §8 指针 | — |
| domain | `orchestration.js`：`expandWorkflow`（`count` 展开、依赖按"全部上游实例"、`slots`）、`runMatchesWorkflow`、`rankCandidates` | `test/unit/orchestration.test.js` 11 条 |
| domain | `task.created` 收 `templateKey / templateRoleId / runId`；投影 `meta.byRun` 派生索引；`applyEvent` 深拷 `meta`（浅拷会让增量 fold 改到入参，与重建对账假绿） | 同上（含"重建 vs 增量一致"一条） |
| app | `orchestration-commands.js`：`applyWorkflow` / `createTeamFromBlueprint` / `readDefinition`（项目 → 全局） | `test/integration/orchestration-commands.test.js` 8 条 |
| app | `appointment.planTeamCreation` 收 `blueprintId / blueprintHash / workflowId`；`planAppointment` 收 `blueprintId`；两个 reducer 只收字符串、缺省不写（老事件不变） | 同上 |
| tools | 第 37、38 个队长工具：`myteam_workflow_apply`、`myteam_plan`；`myteam_create_team` 加 `blueprintId` | catalog / 注册面测试（两边同时改到 32 个队长工具） |
| 接线 | `index.js` 装配 `createOrchestrationCommands`，工具拿到 `orchestration / globalBlueprints / globalWorkflows` | `npm test`（index 不进测试，靠真机——见 §4） |

**亲眼看它红过的两条**：`orchestration.test.js` 里"依赖没就绪的任务不该给建议"与"失败过的人排后面"
第一次是红的（前者暴露了 `suggested` 没看 `ready`，后者暴露了假事件的形状——失败要经过
`task.submitted → task.verdict` 才折得出，平铺的 `task.created → task.assigned → task.verdict` 会被折成坏实体）。

**一处实现选择**：一条任务都没建成时**不建 Run**——空 Run 永远 `RUN_NOT_READY`，只会留下一个没人能推进的死壳。

## 4. 真机验证（2026-12-08 晚，沙盒 `dev`，模型 magpie/group/free）

用户配好模型后，用 `session/create`（preset `myteam`，cwd = 沙盒工作区）开了一个会话，
一条 prompt 让队长按顺序调四个工具。**真机结果**（事件 seq 18/23/28/33 与 turn 2 的 seq 48）：

| 步骤 | 工具返回 |
|---|---|
| 1 | `myteam_init` → `项目已存在：workspace（没有覆盖）` |
| 2 | `myteam_create_team` → `队伍已建：team-1-0a25eaef` |
| 3 | `myteam_workflow_apply {workflowId:"basic-delivery"}` → `Run run-2-7c265b35（planned，工作流 basic-delivery v1，源自全局库）已铺 3 个任务：task-3-8348000b T1｜需求与验收（需 product）/ task-4-ad728963 T2｜实现与自测（需 engineer）/ task-5-f22a8293 T3｜独立审查（需 reviewer）` + `门禁 command 目前只是标签` |
| 4 | `myteam_plan {runId:"run-2-7c265b35"}` → `并发上限 1：task-3… 建议（无合适人选，需指定）；候选：（没有成员）`；`task-4… 未就绪：等待 task-3`；`task-5… 未就绪：等待 task-4` |

**真机抓到的 bug（单测没覆盖）**：第 4 步第一次返回的是 `完成。`——`build()` 的 render 只认
`v.message ?? '完成。'`，而 `myteam_plan` 当时只返回数据、没有 `message`，自定义 `render` 被盖掉。
模型看到"完成。"就等于看不见排班。修法：把排班文本抽成 `planText(value)`，`run` 返回里带上 `message`，
并加 `test/unit/plan-text.test.js`（两条）钉住"有任务时列出 id 与建议、空计划明说没有待派"。
重启沙盒后同一调用返回上表第 4 行——**修好了**。

## 5. 没验到的

- **派活与回执**：`myteam_task_assign` 起成员、成员回 progress/submit/evidence、drain、裁决、complete——
  这一轮没跑（需要聘任成员 + 会话投递在宿主里成功）。实例化与排班建议这半条链已经是真机证据。
- 面板 Run 排班表（契约 07 只到工具层；面板仍用现有「运行 / 任务」页展示实例化结果）。
- `myteam_task_assign` 的 `force` 参数**没有做**：契约 07 §七 写的是"绕过角色 / 并发要用 force"，
  但当前 `assign` 本来就不按角色拒绝（只按写集拦），`force` 没有可绕过的对象；等"按角色拒绝"真的做出来再加。

## 6. 沙盒"全局测试模型"不可用（引擎与 DSH 版本错配）

`dsh_sandbox { action:'model', name:'dev' }` 报 `sandbox "dev" has no settings.yaml`，而模型**确实配好了**
（`session/modelCatalog` → `default: {provider:"magpie", model:"group/free"}`，`routableProviders:["magpie"]`）。

根因：DSH 0.2.2-rc.5 把设置文档从 `<home>/settings.yaml` **搬到了 `profiles/<profile>/cordis.patch.yml`**
（用户设置模型后，凭据写进 `.credentials.yaml` 的 `MAGPIE_API_KEY`，配置块写进 profile patch）。
`dsh-plugin-creator` 0.7.2 的 `captureTestModel` 仍只读 `<home>/settings.yaml`。

实验确认 DSH **不再读** `<home>/settings.yaml`：往里写 `session-log-deepseek.enabled: false` 后
`--dump-config` 里那一行没有 `config`（探针已删）。所以**不能**为了让工具通过而造一份 settings.yaml——
那会让"全局测试模型"复制出一份运行时并不使用的配置，等于假成功。

替代：`dev` 沙盒长期复用（模型已在里面，`start` 时工具会提示"有模型"）；要第二个带模型的沙盒时，
复制 `profiles/sb-dev` 目录或在新沙盒里再配一次。这条要反馈给 creator：`model` 动作需要兼容
profile 层的配置文档。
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

## 4.1 第二轮真机：派活 → 成员交付 → 裁决 → 完成（2026-12-09）

第一轮只验到"铺任务 + 排班建议"。这一轮把**整条闭环**跑完了（同一沙盒、同一会话）：

| 步骤 | 真机返回 |
|---|---|
| 聘任三内置角色 | `member-2-1f65f6a4`(product) / `member-4-9b691ecb`(engineer) / `member-6-bec0326b`(reviewer)，各带一个会话 |
| `myteam_plan` | `task-3…建议 member-2-1f65f6a4；候选：member-2（角色匹配、写集覆盖、在跑 0/1）、member-4（角色不符…）、member-6（角色不符…）`——**角色不符只排后面、不剔除**，设计意图在真机上成立 |
| `myteam_task_assign`（第 1 次） | 送达成功，但触发了 rebind（冷成员）：`session-7-05cbc582（generation 2）` |
| 成员（第 1 次） | 回了一条 `question`：「工单未包含具体的产品需求描述…以便我定义问题、用户、范围及验收标准」 |
| `myteam_task_revoke` + 重派（第 2 次） | **`DELIVERY_FAILED`**：`subagent "session-7-05cbc582" is unavailable`（沙盒重启后 `isLive` 说还在、`sendMessage` 说不在） |
| 修完重试逻辑后 `myteam_task_assign`（第 3 次） | **一次调用成功**：`attempt task-3-8348000b#3；工作单已送达成员会话；成员会话已换绑：session-1-fc187419（generation 3）` |
| 成员（第 3 次，拿到带 brief 的工作单） | `progress` → `glob docs/product/**/*`（空）→ **`write docs/product/requirements.md`**（3316 字节）→ `myteam_evidence`（`evidence-3-290f1d8e`）→ `submit` |
| `myteam_drain` | `已处理 3 条：command-8-49fc9c5b=applied, command-2-d25fdd4b=applied, command-4-c217a465=submitted` |
| `myteam_review` | `已裁决：pass` |
| `myteam_complete` | `任务已完成；经验已记入 bank-5-39f8d549` |

**对账**（磁盘）：`<workspace>/docs/product/requirements.md` 存在，3316 字节，写入时间 19:22:26；
`entry-6-a2e9a3a9` 的 `source = task-3-8348000b`，正文就是这次 `lesson`。落盘与工具返回一致。

### 这一轮抓到并修掉的两个真问题

**① 工作单不自包含**（改了 `src/app/tools/task.js`）。第一轮的工作单只有 `taskId + zone`，
成员（product）只能回 question 问"要做什么"。现在工作单带：任务标题、**逐条编号的验收标准**、
模板来源（`来自工作流模板 T1，Run run-…`）与队长可选的 `brief`。
契约 [07 §7.3](../contracts/07-可复用资源与编排.md) 把这条写成要求；
`test/integration/captain-tools.test.js` 两条测试钉住（删掉标题行后**亲眼看过它红**）。

**② 投递失败没有重试**（同一个文件）。`isLive` 只问"会话在不在宿主里"，沙盒重启后它会说"在"，
而 `sendMessage` 报 `unavailable`。现在：投递失败且错误像 `unavailable / NOT_RESUMABLE` 时，
**自动 revoke → 换绑（spawn 新会话 + `member.rebound`）→ 用新 attempt 重派 → 再投递**；
换绑不了才回滚。工作单文本改成 `workOrderFor(attemptId)`——重试后 attemptId 变了，
成员拿旧 id 回执会被判 `ATTEMPT_STALE`（这个细节是测试 `ACCEPTANCE: an "unavailable" delivery retries once…` 钉住的）。

## 4.2 第三轮真机：T2 → T3 走完，Run 收口（2026-12-09）

同一 Run（`run-2-7c265b35`）继续往下推，把 `basic-delivery` 的三步走完了：

| 步骤 | 真机返回 / 观察 |
|---|---|
| `plan`（T1 完成后） | `task-4… 建议 member-4-9b691ecb（角色匹配…）`；`task-5… 未就绪：等待 task-4` —— **依赖解锁真的按 done 算** |
| `assign` T2 | `attempt task-4-ad728963#1；工作单已送达成员会话；成员会话已换绑：session-7-42227646（generation 2）` |
| 工程师（engineer） | `glob **/*` → **`read docs/product/requirements.md`（读上游产物）** → `write app/guide.md`(3096B) → `write app/check.md`(1201B) → `pwsh` 跑校验（8 项全 True）→ 3 条证据（`command-output` + `file`×2）→ `submit` |
| drain / review / complete | `已处理 1 条：command-11-a01f876e=submitted` → `已裁决：pass` → `任务已完成；经验已记入 bank-5-39f8d549` |
| `plan`（T2 完成后） | `task-5… 建议 member-6-bec0326b（角色匹配…）` —— T3 自动就绪 |
| 审查者（reviewer） | `read` 需求 + `read` 两个交付物 → `grep` 核对 → `glob test/**`（空）→ **结论 AC-1/2/3/5 PASS、AC-4 FAIL（字符数要求缺执行证据）** → `evidence-15-b8c38c3a` → `submit` |
| T3 收尾 | `myteam_review … outcome:"pass"`（**审查这件事交付完成**）→ `任务已完成` |
| `myteam_run_complete`（第一次） | **`INVALID_TRANSITION`：complete 不允许从 planned 出发** —— 计划还没被人类批准 |
| 人类命令 `/myteam_run_start`（走 `commands/execute`，与面板按钮同一条路） | `已批准：run-2-7c265b35 → 进行中（run.started 已记录）` |
| `myteam_run_complete`（第二次） | `Run 已完成：run-2-7c265b35` |

**对账（磁盘）**：45 条事件；`task-3` rev 9 / `task-4` rev 5 / `task-5` rev 5 都是 `task.completed`；
`run-2` rev 4 是 `run.completed`；5 条证据（file×3 / command-output×1 / note×1）；
2 条团队经验；产出文件 `docs/product/requirements.md`(3316B) + `app/guide.md`(3096B) + `app/check.md`(1201B)。

### 两个必须记住的发现

**① Run 一定需要人类批准一次**（F20 的设计，不是缺陷）。机器人在会话里调 `myteam_run_complete`
会拿到 `INVALID_TRANSITION — complete is not allowed from "planned"`。所以"全自动流水线"这个词不成立：
**任务可以自动铺、自动派、自动收，Run 的收口要人点一次**（面板「批准并开跑」或 `/myteam_run_start`）。
这一轮用 `commands/execute` 走的就是面板那条路，不是另开一条。

**② 审查结论 FAIL 不影响 Run 完成**——这是 `completionCondition` 只作展示的具体代价。
审查者明确写了 AC-4 FAIL，但三个任务都是 `task.completed`，`run_complete` 照常成功，因为 v1 只看
`taskMap` 里每个任务是否 done（契约 07 §八「`completionCondition` 机器求值：不做」）。
结果是：**Run 显示"已完成"，而需求文档有一条验收缺证据**。这条缺口现在只存在于
`evidence-15-b8c38c3a` 和 T3 的 submit note 里，没有任何门禁消费它。

下一步的候选（需要拍板，不在本轮实现）：
- **模板层**：`basic-delivery` 的 T3 acceptance 加一条"若发现 fail 项，必须新建修复任务并挂依赖"——
  这是流程约束，不碰引擎；
- **引擎层**：把 `gates: ["review"]` 真的接上——完成 Run 前要求"每个任务的最新审查结论为 pass"。
  这需要先定义"审查结论"在模型里是什么（现在是 `myteam_review` 的 note 文本）；
- **面板层**：Run 详情页把每个任务的审查 note 显示出来，至少让人看得见 FAIL。

## 4.3 第四轮真机：审查结论真的能拦住 Run（2026-12-09）

§八-1 的修法落地后，用一个只有 1 个模板的工作流（`verify-review-gate`，放在
`<workspace>/.myteam/workflows/`）在真机上验了一遍：

| 步骤 | 真机返回 |
|---|---|
| `myteam_workflow_apply {workflowId:"verify-review-gate"}` | `Run run-1-45dc8159（planned，工作流 verify-review-gate v1，**源自项目**）已铺 1 个任务：task-2-7285a01f T1｜被审查的交付（需 product）` |
| 成员交付 | 写 `docs/product/review-gate.md`（600B）→ `evidence-4-d22bdbaa` → `submit` |
| `myteam_review {outcome:"pass", decision:"fail", note:"…没有实质验收依据"}` | **`已裁决：pass（审查结论 fail）`** |
| `myteam_complete` | `任务已完成` |
| 人类 `/myteam_run_start` | `已批准：run-1-45dc8159 → 进行中` |
| `myteam_run_complete` | **`REVIEW_FAILED — 审查结论是 fail，Run 不能收口：task-2-7285a01f（审查报告已交付：交付物存在且可复核，但内容只写了自我说明、没有实质验收依据）。先处理这条缺口（新建修复任务并挂依赖），或确认后显式取消这条 Run`** |

**对账（磁盘）**：`run__run-1__*` 只到 rev 3 `run.started`（没有 `run.completed`，Run 留在 running）；
`task__task-2__*` rev 4 是 `task.verdict decision=fail`、rev 5 `task.completed`；交付文件 600 字节。

### 顺带修掉的一个更早的 bug：项目定义从来没被读过

第一次跑 `verify-review-gate` 时拿到 `NOT_FOUND — 工作流 … is neither in this project's workflows/
nor in the global library`，而文件确实在 `<workspace>/.myteam/workflows/`。

根因：`orchestration-commands.readDefinition` 把 `runtime.definitionsFor(root)` 当成
`{ role, blueprint, workflow }` 那组仓库用了；它实际返回的是**一个 `DefinitionStore`**
（根 = `<root>/.myteam`）。于是 `repos?.[kind]` 恒为 `undefined`，**项目定义一次都没被读过**，
每次都在读全局库。`basic-delivery` 恰好全局库里有，所以前三轮没暴露。

修法：用 store + `createDefinitionRepository({ definitions: store, dir: WORKFLOWS_DIR | BLUEPRINTS_DIR })`
现场拼项目仓库，再走原来的"项目优先、全局兜底"。
**测试也错在同一处**：harness 的 `definitionsFor` 返回的是假 repos，所以假绿。改成 store 形状
（`read('workflows/<id>.json')`，缺文件抛 ENOENT）、补齐 blueprint 的 `defaults`，
并加一条 `ACCEPTANCE: a workflow defined in the project wins over the global one with the same id`。

### 排查方法上的一个坑（记下来省下一次）

`session/prompt` 的 `requestId` 是**幂等键**：同一个 id 再发一次会被静默去重（返回 `accepted: true`，
但不会新开一回合）。我连续三次用同一个 `requestId` 重发，读到的一直是旧 turn 的事件，
误判成"代码没生效"，白重启了三次沙盒。**每次重发换一个 requestId**。

## 4.4 第五轮真机：多实例与"全部上游实例"（2026-12-09）

用 `verify-multi`（`T1` count 2 + `T2` deps `["T1"]`）验多实例：

| 步骤 | 真机返回 |
|---|---|
| `myteam_workflow_apply {workflowId:"verify-multi"}` | `已铺 3 个任务：task-7 T1#1｜需求切片（1/2）/ task-8 T1#2｜需求切片（2/2）/ task-9 T2｜合并实现` |
| `myteam_plan {}` | `task-7 建议 member-2`、`task-8 建议 member-2`；**`task-9 未就绪：等待 task-7, task-8`** |
| 派 `task-7` | 送达，换绑 `session-1-4dc158fa`（generation 5） |
| 成员 | 写 `docs/product/slice-a.md` → 证据 → submit |
| `myteam_review {decision:"pass"}` | `已裁决：pass（审查结论 pass）` |
| `myteam_complete task-7` | `任务已完成` |
| `myteam_plan {}`（再跑） | `task-8 建议 member-2`；**`task-9 未就绪：等待 task-8`** ← 只剩一个未完成实例 |

这条链把"依赖全部上游实例"的两半都验了：展开时 `T2` 依赖**两个**实例（不是一对一），
且完成一个之后**不解锁**，等待列表从 `task-7, task-8` 缩到 `task-8`。

### 顺带修掉：`plan` 不带 `runId` 时返回空

第一次 apply 完立刻 `plan {}`，返回「没有待派的任务」——因为不带 `runId` 时只看"不属于任何 Run 的
手建任务"。刚铺完任务的队长会以为没活。已改成**不带 `runId` 就看全部 planned 任务**（含 Run 里的），
单测 `without a runId every planned task is listed, including ones that belong to a run` 钉住。

### 观察到但未改：写文件守卫的拒绝理由太笼统

成员第一次 `write` 用了**绝对路径**，守卫拒绝：
`path "…\workspace\docs\product\slice-a.md" cannot be normalised (absolute, escapes the repository, or empty)`。
守卫是对的（拒绝绝对路径），但它把三种原因写在同一句里，成员只能靠重试才找到对的做法
（第二次用相对路径成功）。**改进方向**：分别判断并给出可执行的一句（"用相对仓库根的路径"）。
（§4.8 已改：现在按原因分开，绝对/逃出/空各一句。）

## 4.5 第六轮真机：写集冲突与按蓝图建队（2026-12-09）

| 步骤 | 真机返回 |
|---|---|
| 重复聘任一个 product | **`WRITE_SET_CONFLICT — member "member-5-9c4ff0fb" would overlap with member-2-1f65f6a4 (需求负责人): docs/product/**. Split the zones, narrow this appointment with a subset, or appoint a read-only role`** —— 点名了冲突对象与重叠的 zone，并给了三种解法 |
| `myteam_create_team {blueprintId:"basic-squad"}`（第一次） | `队伍已建：team-6-77ab58ba（按蓝图 basic-squad，源自全局库）；已聘 0 人；未聘 3 个：product#1 NOT_FOUND, engineer#2 NOT_FOUND, reviewer#3 NOT_FOUND` |
| 同上（第二次，只补了 deps 里的 `globalRoles`） | 仍然 0 人 —— 因为 `index.js` 忘了把 `globalRoles` 传进 `createOrchestrationCommands` |
| 同上（第三次，接上 index.js 的传参） | **`已聘 3 人：member-3-716b0107（product，写集 docs/product/**）、member-5-676cf580（engineer，写集 app/**、backend/**、…）、member-7-2c015db5（reviewer，写集 只读）`** |

### 这一轮修掉的

1. **蓝图聘任没有"项目 → 全局"回退**：`createTeamFromBlueprint` 只读项目角色库，内置角色（在全局库）
   一个都聘不上。补了 `roleDefinitionOf(root, roleId)`（与 `myteam_appoint` 同一条规则：坏文件不回退），
   并在 `index.js` 把 `globalRoles` 接进编排用例。
   **教训**：deps 少传一个键，症状是"角色 NOT_FOUND"，像数据问题，其实是接线问题——所以修完要**真机再跑一次**，
   单测替身会替你补上那个键（`globalRoles` 在测试里是我自己传的）。
2. **建队消息把写集用 `/` 拼接**，读起来像一个模式（`app/**/backend/**/frontend/**`）。改成顿号分隔。
3. **中途失败会留下空队**：前两次失败都留了一个 0 人的 `team-6`/`team-1`。这是"部分失败不回滚"的既定口径，
   但真机上留下了两支空队——需要的话用 `/myteam_dissolve` 收掉（人类命令）。本轮已收（见 §4.6 末段）。

## 4.6 第七轮：面板上的编排视图（2026-12-09）

队长的活是"布局整个编排"，但之前他只有 `myteam_plan` 的一段文本，人只能读 JSON。这一轮把同一份编排
画进面板，**规则只写一次**。

### 做了什么

1. `src/domain/orchestration.js` 加 `planRun(projection, runId)`：按依赖层级分层（同层可并行）、
   每任务给 `status / view / assignee / waitingFor`，建议**复用 `rankCandidates`**——不另写一套排序。
   理由写在函数头：两处说的"合适"必须是同一件事，分叉了人会先信面板。
2. 面板快照 `runs[].plan` 带上它；读不出来给 `error`，**不给空 layers**（空图会被当成"这个 Run 没任务"）。
3. Run 详情页换成"编排"：层头（`第 N 层 · x 个`）+ 任务卡（标题 / 状态 / 模板键 / zone / 在谁手上 /
   "建议派给谁 — 理由"）。老快照没有 `plan` 时退回平铺的"任务映射"。
4. Run 列表的进度与"待派 N"也走 `plan.totals`，与详情页同一口径。

### 真机（沙盒 dev，rev 74 → 76）

`run-6-86ace9f3`（`verify-multi`，1/3 完成）详情页实拍：`run-plan-2026-12-09.png`（同目录），文本如下：

```
编排  已完成 1/3 · 待派 1 · 等依赖 1 · 在跑 0 · 待裁决 0
第 1 层  2 个 · 同一层可以并行
  需求切片（1/2） 已完成  T1 product 在 65f6a4（需求负责人）
  需求切片（2/2） 待开工  T1 product 建议派给 65f6a4（需求负责人）— 角色匹配、任务未指定 zone，写集不限、在跑 0/1
第 2 层  1 个
  合并实现  待开工  T2 engineer  等 task-8-397539aa
```

浏览器控制台 0 error。另外 `run-2-7c265b35`（已完成）三层逐级排开，`run-1` 单层——三种形态都看过。

### 改文案的两处（都是实拍才发现的）

- `写集覆盖 （未指定 zone）`——模板里 `task.zone ?? '（未指定 zone）'` 在前面已经拼了"写集覆盖"，
  任务没 zone 时读起来像半句话。改成 `任务未指定 zone，写集不限`。
- 单任务层写着"1 个 · 同一层可以并行"，等于说"一个人可以并行"。并行只在 ≥2 个时提示。

### 收掉两支空队

`/myteam_dissolve`（人类命令，走 `commands/execute`，不是工具）对 `team-1-5d0e180c`、`team-6-77ab58ba`
各回一条"已解散"；快照里两个团队状态变 `dissolved`，`rev 74 → 76`。

### 一个观察（§4.10 已改）

顶部统计仍是「4 个团队」——它数的是投影里的团队实体，解散的也在里面（团队页也照样列出并标「已解散」）。
计数与列表一致，所以不算错；如果以后要"只数在册"，两处要一起改。**§4.10 改掉了。**

## 4.7 第八轮：并发上限变成真闸门（2026-12-09）

真机核对排班表时发现一个措辞与实现不一致的地方：**并发上限只是建议，不是约束**。
`myteam_plan` / 面板会显示「在跑 1/1」，但 `myteam_task_assign` 只按写集拦，第二个任务照样派得出去——
一个成员被悄悄压上两条任务，而编排视图还标着「满了」。这与"让 lead 合适地安排每个队员"是冲突的。

用户拍板：**在 assign 加并发闸门 + force 参数**（契约 07 §7.2 R3 从建议变真闸门）。

### 做了什么

1. `team.created` 带上 `concurrency`（从蓝图 `defaults.concurrency` 固化，默认 1，1–8 合法）。
   team 投影、`planTeamCreation`、蓝图建队都接上；面板团队卡显示 `concurrency`。
   老事件没有这字段，默认 1——向后兼容，不重放。
2. `planAssignment` 加并发闸门：成员在跑/gate 任务数 ≥ concurrency 时拒绝（`CONCURRENCY_EXCEEDED`，
   写进错误码 02），`force:true` 显式绕过。**force 终于有了可绕过的对象**——契约 §7.2 当年写"等按角色拒绝做出来再加 force"，
   但"按并发拒绝"现在就值得有 escape hatch。
3. `myteam_task_assign` 加 `force` 参数，从团队读 concurrency；返回里写明「force：绕过了并发上限，这次是有意超载」。
4. `rankCandidates` / `planRun` 不显式传时从团队 concurrency 读——**排班建议与派活闸门读同一个数**，
   不会"面板说能派、assign 却拒"。`myteam_create_team` 也接受 `concurrency` 参数。

### 判据（三条都过）

- `npm test` **763 pass**（新增 unit 4 条 + integration 1 条，都在测"第二个任务被拒 + force 放行 + 被拒不写事件"）。
- **新增守卫看过它红**：把闸门那行改成 `if (false && …)`，4 条并发测试立刻全红，再改回来全绿。
- `dsh_project_check` 12 pass；`dsh_plugin_check` 0 fail。
- 沙盒重启后面板团队卡真实显示 `concurrency=1`（`team-1-0a25eaef` 等四支都是 1）。

### 为什么这样定（记下来）

| 决定 | 理由 |
|---|---|
| R3 是闸门，R1/R2/R5 仍是建议 | 并发占位是"别同时压太多活"，可被 `force` 有意覆盖；角色匹配是"更合适"、写集越界是真边界（`force` 救不了，那是安全） |
| 并发从**团队**读，不是从 assign 参数读 | 蓝图 `defaults.concurrency` 在建队时固化到这支队；plan 与 assign 都读它，避免"每派一次都要重传"和"传错口径" |
| 老团队默认 1 | 老事件没有 `concurrency`，reducer 缺省给 1；不为了新字段重放历史 |

## 4.8 第九轮：写文件守卫的拒绝理由按原因分开（2026-12-09）

§4.4 记下过一个缺口：守卫把"绝对 / 逃出仓库 / 空"三种**归不了**的原因压成一句
`cannot be normalised (absolute, escapes the repository, or empty)`，成员拿到只能靠重试。
这一轮把那句话拆开。

### 做了什么

- `src/domain/scope.js` 加 `analyzePath(input)`：返回 `{ok, path}` 或 `{ok:false, problem, detail}`，
  `problem ∈ {not-a-string, empty, absolute, escapes}`，每种一句能照着改的话：
  - 绝对（`/…` 或 `C:…`）→ `is absolute (starts with "/" 或 a drive letter); write a repository-relative path like src/web/a.ts`
  - 逃出（`../…`）→ `climbs out of the repository with ".."; the guard will not guess where it lands`
  - 空 → `is empty`
- `normalizePath` 变成 `analyzePath` 的薄包装（返回 `path | null`），行为完全不变——老调用方零改动。
- `decideWrite` / `decideRead` / `checkScope`（事后核）都改用 `analyzePath` 的 `detail` 作拒绝理由。

### 判据

- `npm test` **763 pass**；`scope.test` 与 `guard.test` 分别断言三种原因各出现各的那一句。
- **看过它红**：把 `escapes` 的 detail 换回旧的那句，`scope.test` 的
  `climbs out of the repository` 立刻红，改回全绿。
- `dsh_project_check` / `dsh_plugin_check` 见提交前门禁。

## 4.9 第十轮：发布演练（2026-12-09）

台账 §5 的未验项只剩 `force` 真机那一半（成员投递仍是宿主限制，不是我们能修的）。所以这轮改做**发布准备**——
`v0.1.0` 从设计收口起就一直"等剩余设计屏"，但 AGENTS §8 那些屏（表单 / 弹层 / 审批 / 名册树）早就
被判定为"不是发布门槛"。真正卡发布的是清单形状。

### 做了什么

1. **补 `engines.dsh: ">=0.2.2-rc.5"`**：`release:compatibility` 之前告警"没有 engines.dsh，DSH 无法校验兼容"。
   加 `>=0.2.2-rc.5` 后告警消失（check 从 9 pass + 2 warn → 10 pass + 1 warn）。
2. **去掉 `package.json` 的 `private: true`**：它会挡 `npm publish`。用户拍板"做成可发布"，删掉后
   `release:private` 的 warn 也消失（check 变 **0 fail, 0 warn, 11 pass**）。版本号保持 0.1.0。

### 判据（发布演练真跑过）

- `dsh_plugin_release check`：0 fail 0 warn 11 pass。
- `dsh_plugin_release rehearse`（**pack → 装进新沙盒 `rollback` → 读回组合后的配置确认出现 → 给回滚命令**）：
  返回 `installed and composed`、`verify: @morning-start/dsh-plugin-myteam appears in the composed config`、
  `rollback: dsh plugin --profile sb-rollback remove …`。**装得上、能激活、有回滚**——这条是"发版前跑一遍验收"的正主。
- `npm test` 763 pass；`dsh_plugin_check` 0 fail（2 条既有 warn：patch-scope 的 `myteam-client` 主机级挂载、
  security:capabilities——都有说明，非本轮引入）。
- `dev` 沙盒重启后插件照常 apply（项目 / 全局库 / 3 个 run / 7 个任务都读得出来）。

### 接下来（仍是发布，但本机不 publish）

AGENTS §6.1 的流程：`dsh_plugin_release version` → `git tag v0.1.0` → `git push origin HEAD && git push origin v0.1.0`
→ CI 的 `.github/workflows/release.yml` 校验 tag 与版本一致、打包、发 npm、建 Release。
**发不发由推 tag 决定；这一步没推，所以没有任何东西被发布出去。**

> 注意：`rehearse` 只是"装得上、能激活、能回滚"的证明，不是"我发过版"的证据。真发版仍走 tag → CI。

## 4.10 第十一轮：两处收尾打磨（2026-12-11）

发布态已就绪之后，这一轮只做两件"账已经记着但一直没做"的事，都属于**看得见的不一致**。

### 一、解散的团队不再虚高计数（收 §4.6 的观察）

以前头部说「4 个团队」，其中 2 支已解散；概览也铺着 4 张卡（dissolved 只多一个灰色 tag）。
数字与列表一致，但读的人是拿它判断"我还有几支队"——这就是在误导。

- 面板快照新增 `totals.teamsActive`（只数 `active`），`totals.teams` 仍是全部实体数（团队页要看历史）。
- **概览**：计数卡只报在册，注释改成「另有 N 支已解散」；团队区只铺在册的，层头写「N 个在册 · M 支已解散」。
- **会话头部**：`N 个团队` 改用 `teamsActive`（`?? totals.teams` 兜底老快照）。
- **团队页**：仍然列出全部（它是名册 + 历史），但头部补「（M 支已解散）」，与"（N 已离开）"同一写法。

真机（沙盒 dev，rev 76，2 支 active + 2 支 dissolved）：

```
头部        2 个团队
概览计数卡  团队 2 · 另有 2 支已解散
概览团队区  2 个在册 · 2 支已解散（只铺两支在册的卡）
团队页      4 个团队（2 支已解散）
```

用例：`client-view-overview` 新增"解散的队是历史，不抬高计数也不会悄悄消失"；
`panel.test` 新增"解散仍在快照里，但不在在册数里"（`totals.teams=1` / `teamsActive=0`）。

### 二、错误码表与代码对账（防止两个方向漂移）

审计发现契约 02 与代码各有偏差，而**表是唯一权威**：

- **代码有、表没有（会返回给模型的）**：`WORKFLOW_DRIFT`、`SPAWN_FAILED`、`NO_WORKSPACE`、`CONFIG_CORRUPT`、`UNSUPPORTED`、`CLONE_FANOUT_LIMIT` → 全部补进 §2 对应分组。
- **表有、代码没有（永远返回不出来的）**：`CAPTAIN_OFFLINE`、`CAPTAIN_GENERATION_STALE`、`WORKFLOW_UNRESOLVED`、`COMMAND_EXPIRED`、`PACK_CORRUPT`、`IMPORT_NOT_EMPTY` → 逐条标注真实情况（「预留」或「不是错误码，落成 `command.rejected` 的 reason」）。
- 新增 **§2.1「内部原因不是错误码」**：把 bootstrap 的 `reason`、`MEMBER_ROLE_*` 装配诊断、`STORE_GROWING` 健康提示、`EPERM/EACCES/ENOENT` 操作系统码点名，判据写成一句：
  **能出现在工具返回值 `ok:false, code` 里的才必须登记**。上一轮审计把它们当成"未登记的码"追过一遍，写下来省下一次。

守卫（可红）：`test/unit/error-code-contract.test.js` 三条——
① 代码里每个全大写字面量要么登记、要么在 `INTERNAL_REASONS` 里；
② 表里没标「预留」的码必须在代码里出现；
③ 标了「预留」的码不许其实已经在代码里返回（防止标记过期）。
**看过它红**：把表里的 `UNSUPPORTED` 临时改成 `UNSUPPORTED_TYPO`，①② 立刻红且 message 点名文件；还原后全绿。

### 判据

- `npm test` **768 pass**（763 → 768：+3 契约对账 + +2 视图/快照）。
- `dsh_project_check` 12 pass；`dsh_plugin_check` 0 fail（2 条既有 warn 有说明）。
- 真机面板 / 团队页文本如上，浏览器控制台 0 error。

## 4.11 第十二轮：「待确认」页补上真正会卡住流程的那一类（2026-12-11）

这一页的承诺是"等你确认的事都在这里"，但它只列了计划批准 / 知识提案 / 待处理命令。
**成员交卷后停在 `gate` 的任务一个都没有**——而那是最容易让人以为"系统卡住了"的状态：任务页上它只是看板的一列，
人不会天天去翻看板。

### 做了什么

- `client/views/approval.js` 增加「待裁决任务」段：标题 / 短号 / 在谁手上 / 尝试次数 / 证据条数 / zone，
  一个「去裁决」按钮把人送到任务详情（裁决卡在那里生成 `myteam_review` 指令）。
- 顶部摘要从三格变四格：`计划待批准 N · 待裁决 N · 知识提案 N · 待处理命令 N`。
- `client/panel.js` 的 Approval 分支补 `onOpenTask`（设置 `openTaskId` 并切到 `tasks` 页）。
- 空态文案同步提到"待裁决任务"。

### 判据

- `npm test` **769 pass**（+1：`a task waiting for a verdict shows up here, with what the captain needs to judge`，
  断言摘要里的 `待裁决 1`、卡上的 `65f6a4 · 1 次尝试 · 2 条证据 · docs`，以及「去裁决」把任务 id 交回去）。
- 真机（沙盒 dev，rev 76 → **79**）：先只验到空态（`待裁决 0`）。为了看见真卡，往 dev 沙盒的事件目录
  **按同一套写盘格式**补了三条 fixture（`task.assigned` / `evidence.recorded` / `task.submitted`，把 `task-8` 推到 `gate`），
  重启后面板读出：

  ```
  计划待批准 1 | 待裁决 1 | 知识提案 0 | 待处理命令 0
  待裁决任务        成员已交卷，等队长 myteam_review
    需求切片（2/2） 待裁决 7539aa  [去裁决]
    65f6a4 · 1 次尝试 · 1 条证据
  ```

  截图 `approval-gate-2026-12-11.png`（同目录），控制台 0 error。
  **fixture 只在 dev 沙盒里**（`tmp/sb/gate-fixture.mjs` 负责写 / `restore` 负责还原，脚本不进仓库），
  它现在也给后续轮次留了一个现成的 gate 任务可以练 `myteam_review`。

## 4.12 第十三轮：任务页终于说得清"它属于哪条链"（2026-12-11）

派活时工作单会告诉成员"来自工作流模板 T1，Run run-…"（§7.3），但**面板上一个字都没有**：
`board.tasks` 从来没带 `templateKey / runId`，任务页和任务详情都看不出这张卡是哪条工作流铺出来的。
人在任务页看到一堆同名任务时，唯一能凭的就是短号——这等于把编排信息只留给了模型。

### 做了什么

1. `src/domain/board.js`：每张任务卡补 `templateKey / templateRoleId / runId`（手建任务是 `null`，不是空串）。
2. **任务详情**：身份行末尾加 `来自模板 T1#2`；有 `runId` 时给一个「看 Run」按钮，直接切到那条 Run 的详情。
   没有 `runId` 的任务不画任何来源（不编）。
3. **看板卡**：模板键作为一枚 chip（`T1#2`），和 zone 并排——扫一眼就能把同一条链上的卡认出来。
4. `client/panel.js`：任务详情的 `onOpenRun` 接线（同一份快照里就有那条 Run，切页即可）。

### 判据

- `npm test` **772 pass**（+3：board 字段与手建任务为 `null`、详情页的「看 Run」路由与手建不画来源、看板卡的模板 chip）。
- 真机（沙盒 dev，rev 79，用 §4.11 留下的 gate 任务）：

  ```
  待确认 → 去裁决 → 任务详情
  需求切片（2/2） 待裁决 P1  task-8-397539aa  负责人 需求负责人  1 次尝试  来自模板 T1  [看 Run]
  → 点「看 Run」→ run-6-86ace9f3（verify-multi）详情
  ```

  整条跳转链在真机上走通，控制台 0 error。

## 4.13 第十四轮：任务页能按 Run 筛选（2026-12-11）

§4.12 让每张卡说清了自己属于哪条链，但还不能"只看一条链"。Run 一多，看板上同名的
「需求切片（1/2）」「需求切片（2/2）」会混在一起，而人最常问的恰好是"这条 Run 上还剩什么"。

### 做了什么

- 任务页头部加一个「按 Run 筛选」的 `select`：`全部任务（N）` / `未关联 Run（N）` / 每条 Run
  `run-… · workflow（N）`。计数直接从快照的任务按 `runId` 数出来，不额外查。
- 筛选逻辑抽成纯函数 `selectTasksForRun(tasks, runFilter)`（`''` = 全部，`__none__` = 手建），
  看板 / 泳道 / 依赖图三视图共用同一份筛选结果；依赖图对"筛掉的上游"仍然只按 `byId` 过滤，不画断线。
- 头部的「N 个任务 / N 个在跑 / N 个待裁决」跟着筛选结果走，所以切到某条 Run 之后，
  这三个数字说的就是那条 Run。

### 判据

- `npm test` **774 pass**（+2：纯函数三种选择、头部下拉列出每条 Run 与它的任务数）。
- 真机（沙盒 dev，rev 79）：

  ```
  下拉：全部任务（7）｜未关联 Run（0）｜run-1-45dc8159 · verify-review-gate（1）
       ｜run-2-7c265b35 · basic-delivery（3）｜run-6-86ace9f3 · verify-multi（3）
  选 run-6 → 头部从「7 个任务 / 1 个待裁决」变成「3 个任务 / 1 个待裁决」
  ```

  控制台 0 error。

## 4.14 第十五轮：知识条目的"来源任务"能点进去（2026-12-11）

知识页的详情里，`来源任务` 只是一串裸 id。知识的意义恰好是"从哪条任务学到的"——给了 id 却要人去任务页翻，
等于把追溯链断在最后一厘米。这一轮把它接上，和 §4.12 的「看 Run」同一套做法。

### 做了什么

- `renderKnowledgeDetail` 增加可选 `onOpenTask`：来源任务渲染成按钮，点一下切到那条任务详情；
  **没接线时退化成纯文本**（不画一个点了没反应的按钮）。
- `client/panel.js` 的知识详情分支接 `onOpenTask`（`setOpenTaskId` + 切页）。
- 证据 id 仍是纯文本：`evidence.recorded` 没有详情页，画成可点会是假承诺。

### 判据

- `npm test` **775 pass**（+1：来源任务是按钮且路由到任务 id；未接线时不是按钮）。
- 真机（沙盒 dev，rev 80；为了让这条链有东西可点，补了一条 `knowledge.proposed` fixture，
  来源指向 §4.11 那条 gate 任务）：

  ```
  知识 → 1 条知识 / 1 条待采纳 → 切片要写清边界
  详情：来源任务 [task-8-397539aa]（可点）→ 任务详情「需求切片（2/2）· 待裁决 · 来自模板 T1」
  ```

  头部 `1 条知识` 与页面一致，控制台 0 error。

## 4.15 第十六轮：审计页能筛、也说得出动了谁（2026-12-11）

审计页是 80 条事件的平铺列表，只能从头读到尾。动手时发现一个**真 bug**：每条事件的
`entityKind / entityId` 一直是 `null`——适配层读的是事件顶层的 `event.kind / event.id`，
而实体其实在 `entity: {kind, id}` 里。所以审计页从来没告诉过你"这条事件动了谁"。

### 做了什么

1. **修数据**：`adapters/runtime.js` 与 `adapters/project-runtimes.js` 改读 `event.entity?.kind/id`
   （保留顶层回退，兼容旧形状）。
2. **审计页两个筛子**：事件类型（带出现次数，按次数倒序）与触发者（captain / member / human）。
   筛选用纯函数 `filterAudit(events, { type, actorKind })`，两个条件是与关系。
3. 每条事件显示它动的实体（`task 7539aa` 这种短号），空结果时说"这个筛子下没有事件"。

### 判据

- `npm test` **778 pass**（+3：纯筛选、下拉列出类型与触发者的次数、事件显示实体短号；
  另有一条集成断言补进 `recentEvents`——它原来的名字就写着"with actor and entity"，却从没断言过实体的字段）。
- **看过它红**：把 `runtime.js` 的映射改回 `event.kind`，`recentEvents … newest last` 立刻红
  （`null !== 'team'`），改回全绿。
- 真机（沙盒 dev，rev 80）：

  ```
  全部类型（80）｜command.reported（8）｜evidence.recorded（8）｜task.assigned（8）｜task.created（7）…
  全部触发者｜captain（59）｜member（17）｜human（4）
  #80 knowledge.proposed   knowledge aa1111  member
  #79 task.submitted       task 7539aa       captain
  选 task.assigned → 8 / 80 条事件
  ```

  控制台 0 error。

## 5. 没验到的

- **`force` 那一半**：`myteam_task_assign` 的 `force` 参数**在真机上没验到"超载派活成功"**——沙盒成员会话投递仍不稳定，
  但 gate 在 `planAssignment` 里、发生在投递之前，unit + integration 已证明"第三个任务被拒、force 放行、被拒不写事件"。
- **真发版（推 tag → CI → npm publish）**：本机只做了演练，没推 tag。等你决定推不推。

> 一个口径说明：§4.11 的 gate 任务是**落盘 fixture**造的（不是成员真跑出来的），
> 它证明的是"快照里有 gate 任务时，这一页画得出那张卡"，不证明"成员真的能交卷"——后者属于投递那条已知限制。

> 已补验：多实例展开与"依赖全部实例"（§4.4）、写集冲突与按蓝图建队（§4.5）、
> 面板编排视图与空队收尾（§4.6）、并发上限变真闸门（§4.7）、守卫拒绝理由按原因分开（§4.8）、发布演练（§4.9）、
> 团队计数与错误码对账（§4.10）、待确认页补待裁决（§4.11，含真机截图）、任务页说清来源（§4.12）、任务页按 Run 筛选（§4.13）、知识来源任务可点（§4.14）、审计页可筛且显示实体（§4.15）。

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
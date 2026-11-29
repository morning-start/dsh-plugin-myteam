# 批 8 · 面板 / RPC / 成员工具

- **任务**：让这个插件**能被人和 agent 用起来**——成员有工具可调、队长有工具可管、面板有查询可读。
- **流程**：A（改代码）。
- **已批准**：用户 2026-11-29（"进行第八批"），对应 [02 §6](../02-场景与功能路径.md) 第 8 行。
- **门禁**：`npm test` 全绿 **且** `dsh_project_check` 12 条全绿。
- **验收**（02 原文）："成员能干活、队长能派活；面板读得到同一份投影"。
- **顺序**：① 主体解析（`resolvePrincipal`，所有工具的前置）→ ② 工具定义与注册 →
  ③ 面板查询 RPC → ④ 回头验 U-7 / U-14。
- **不做**：Web UI 面板本身（客户端半边要单独一轮）；打包发布。
- **状态**：已完成（2026-11-29）。`npm test` 398 pass / 0 fail；`dsh_project_check` 12 pass / 0 fail。
  验收「成员能干活、队长能派活；面板读得到同一份投影」——九条工具在真宿主里注册成功，
  端到端（建队→聘任→建任务→指派→上报→drain→提交→证据→裁决→完成）有用例跑通。

## 1. 摸底：`captain.sessionId` 存的其实是一个**对象**

- **Saw**：`team.js` 写的是 `captain: { sessionId: payload.captainSession, … }`，
  而 `payload.captainSession` 是 `{ host, id }`。同一份投影里还有第三种存法：
  `task-attempt.js` 的 `sessionId: payload?.sessionRef?.id ?? payload?.sessionRef`（**字符串**）。
- **含义**：字段叫 `sessionId` 却存对象，**任何按 id 比较的代码都会静默永不命中**——
  包括马上要写的 `resolvePrincipal`。而且它不会报错，只会让"这个会话是谁"永远答"不是谁"。
- **Decided**：`captain.sessionId` 统一成**字符串 id**（与 `task-attempt` 一致、与字段名一致）。
  reducer 同时容忍裸字符串（历史事件里可能两种都有）。
- **Evidence**：`npm test` → `360 pass / 0 fail`（起点）；`git log --oneline -1` → `477b200`。
- **Outcome**：done。

## 2. 主体解析：`src/domain/identity.js`

- **Did**：`resolvePrincipal(projection, session)` → 队长 / 成员 / `null`。三条规则写进文件头：
  队长（团队 active 且 `captain.sessionId` 相等且 captain 自身 active）→ 成员（成员 active、
  `sessionRef.id` 相等、**且它所属的团队仍然 active**）→ 都不是则 `null`。
- **Decided**：**队长优先**。同一个会话两头都命中说明数据写错了；按队长处理至少让权限更全的那面
  浮出水面，按成员处理会让他莫名其妙失去权限，那种故障更难查。
- **Decided**：**"都不是"不抛错**（C30/D32）。成员工具与守卫都是全局生效的，人类会话也会过；
  在这里抛 `NO_BINDING`，等于插件第一次真机就把用户自己拦在门外。
- **Decided**：团队散了，成员也不再是那个会话（判定里带上了"团队仍 active"）。
- **Evidence**：`test/identity.test.js` 11 个用例。
- **Outcome**：done。

### 2.1 顺带修的口径：`captain.sessionId` 现在存字符串

`team.js` 原来把整个 `{host,id}` 塞进 `sessionId`，于是 `===` 比较永远为假且不报错。
改成字符串（与 `task-attempt.js` 的 `sessionId` 一致），并容忍老事件里的裸字符串。

### 2.2 守卫：团队解散那条，看过它红

把 `if (team.status !== 'active') continue` 改成 `if (false && …)` →
`✖ a member of a dissolved team stops being a principal`（`370/1`）；恢复后 `371 pass`。

## 3. 成员工具：`src/app/tools.js` + `myteam_report` / `myteam_evidence`

- **Saw**：`ToolDefinition` 的形状（`cordis_inspect`）：`{ name, description, parameters, output: { schema, render }, execute }`；
  `exec.agent.id` 就是会话 id——**和守卫用的是同一个答案**。
- **Decided（业务失败不抛异常）**：`execute` 抛错之后 runner 怎么呈现，**我没实测过**
  （`ToolExecutionFailure` 有 `isError`/`ToolErrorInfo`，但"抛错 → 失败"这条映射只是推测）。
  所以一律返回 `{ ok:false, code, message }`，由 `render` 写成文本。好处不只是稳：
  失败原因在**返回值**里，模型和面板读的是同一份。
- **Decided**：每次执行先 `runtime.refresh()`（D9 只约束守卫，工具不是热路径）。
  不刷新就会对着开机那一刻的旧投影判断——那是"看起来正常"的最坏形态。
- **Did**：两个工具，参数与用例层一一对应；`refPath`/`refHash`/`contentBytes` 映射成领域层的 `ref`。
- **Evidence**：`test/tools.test.js` 9 个用例。

### 3.1 三个 bug，都是测试或真机逼出来的

| 现象 | 真相 |
|---|---|
| 6 条用例全报 `NO_BINDING` | `runtime.js` 的 `projection` getter 闭包了**开机那一刻**的 `folded`，`refresh()` 重折了却不更新它 |
| 上报被拒 `a command must carry something` | 工具把平面参数直传给用例层，`note` 从来没进 `payload`——**字段被丢掉，而报错看不出是丢了字段** |
| `store.size` 是 `NaN` | 真 store 没有 `size`（那是测试替身的便利）；改用 `scanAll().length` 数事件 |

第一条尤其值得记：**`refresh()` 存在但读的是旧值**，比"没有 refresh"更难发现——
调用方以为自己在看最新的投影。

### 3.2 守卫：payload 映射那条，看过它红

把映射换回 `member.report(projection, actor, args)` →
`✖ ACCEPTANCE: a member reports through the tool`（`383/1`）；恢复后 `384 pass`。

## 4. 真机确认：工具真的注册上了

- **Did**：临时打点（验完已删）记录 `ctx.tools.register(tool)` 之后的工具名。
- **Evidence**：沙盒重启后读到
  `{"stage":"tools-registered","names":["myteam_report","myteam_evidence"]}`。
  **宿主接受了我们的定义形状**——这是"猜形状"与"验形状"的分界。
- **一处没用上的尝试**：想在页面里查 `/api/tools` 与 `/plugins` 路由，两个都不存在（404 / 加载失败）。
  工具是 Host 侧的，页面本来就不列它们——**结论还是得从宿主侧拿**。

## 5. `src/kernel/ids.js`：id 的生成

- **Saw**：门禁拒绝 `kernel` import `crypto`（`arch:layers` 的 `builtins` 白名单里没有它……虽然
  `checks.json` 上写着有，实测是拒的——**以门禁的实测行为为准**）。
- **Decided**：改用 `globalThis.crypto.randomUUID()`（Node 19+ 标准 Web Crypto，**不需要 import**），
  于是 kernel 保持"零 import"。不用 `Math.random()`：那不是密码学随机，"跨进程不撞"就不能只靠计数。
- **Evidence**：`test/ids.test.js` 4 个用例，其中一条按 `ID_PATTERN` 校验 300 个 id——
  id 会变成文件名与存储 key，违例的后果是"写到一半被宿主拒"。

## 6. 面板数据：`src/app/panel.js`（一次给全 + 一个 `rev`）

- **Decided**：面板要的不是"一个查询一个接口"，而是**同一时刻的一整张图**。
  分成多个接口，必然出现"队伍已经变了、任务还是旧的"——而面板最擅长把这种不一致显示成"看起来正常"。
- **Did**：`buildPanelSnapshot(projection, { now })` → `{ rev, degraded, unavailable, teams, members, commands, board, totals }`。
  - **`rev`**：所有实体 revision 之和。D31 说面板用轮询 + `projectionRevision`，没有它轮询只能整页重画。
  - **命令的 `view` 是推导出来的**（`commandView`），不是 `data.status`：被消费的 `submit` 行永远停在 `pending`，
    过期的也是。直接显示行状态等于把两件不同的事说成一件。
  - **坏实体永远在顶层**（`unavailable` + `degraded`），不混进正常列表也不被过滤掉（P4）。
- **Evidence**：`test/panel.test.js` 8 个用例。
- **Outcome**：done。

### 6.1 守卫：推导视图那条，看过它红

把 `view: commandView(…)` 换成 `view: record.data.status` →
`✖ an expired command reads as expired even though the row still says pending`（`391/1`）；恢复后 `392 pass`。

### 6.2 一处测试自己的错

第一版那个"坏实体"用例用了 `member.updated` —— 那不是登记过的事件类型，fold 直接
`UNKNOWN_EVENT` 整次失败（**这是对的行为**：未知类型不该被当成"某个实体坏了"）。
改成真实类型 + 断号（`member.paused` 从 rev1 跳到 rev3），才得到"该实体 unavailable、其余照常"。

## 7. 阶段收口（成员侧 + 面板）

- **Evidence**：`npm test` → `392 pass / 0 fail`，退出码 `0`；`dsh_project_check` → `12 pass / 0 warn / 0 fail`。
- **Outcome**：done。**批 8 还剩**：队长工具（建队 / 聘任 / 建任务 / 分配 / drain / 裁决 / 完成）。
  面板数据已经就绪，但**客户端半边（Web UI）本轮明确不做**。

## 8. 队长工具：七条，加一个"自举"的例外

- **Saw**：`appointMember` 里写着 `sessionRef: null, // 批 7 接真会话时补`。而**分配要会话**——
  不补这一行，队长能聘任、却永远派不了活。那条注释就是"批 7 没做完的那一格"。
- **Decided**：聘任时用 `Agents.spawn` 造一个真会话，把 `sessionRef` 带进事件；
  `appointMember` 改成 `sessionRef: input.sessionRef ?? null`。没有 `Agents` 时**仍然允许聘任**，
  但返回里必须写「没有会话——他接不了活（Agents 未接线）」。不能让人以为成员能干活了。
- **Saw（自举问题）**：建队之前，**没有任何会话能解析成"队长"**——而建队这个动作本身就是产生队长的动作。
  第一版让所有队长工具都先 `resolvePrincipal`，于是 `create_team` 永远 `NO_BINDING`。
- **Decided**：`create_team` 带 `bootstrap: true`：不要求先有身份，只要求"有一个会话"，身份由它自己建立。
  其余六条仍然要求队长身份。
- **Decided（`drain` 的同步/异步缝）**：`drain` 的 `toSeqOf` 是**同步**的（逐条决策时调用），
  而读会话 seq 是异步的。所以工具先把"要提交的那几条命令涉及的会话 seq"一次性查出来，再交给 `drain`。
- **Evidence**：`test/captain-tools.test.js` 6 个用例，其中一条是**端到端**：
  建队 → 聘任 → 建任务 → 指派 → 成员上报 → drain → 提交 → 再 drain → 记证据 → 裁决 → 完成，
  最后断言 `task.status === 'done'`；另一条断言"越界写入让完成失败，且 message 里点了文件名"。
- **Outcome**：done。

### 8.1 一个工具层的坑：`validateProject` 是校验器，不是解析器

`zoneMapOf(project)` 要的是**原始对象**，而 `validateProject(raw)` 成功时只返回 `{ ok: true }`（不带值）。
第一版写 `zoneMapOf(checked.value)`，于是 `project` 是 `undefined`，报 `Cannot read properties of undefined`。
这类"名字像解析器、其实是校验器"的函数，读签名看不出来，只能靠跑。

## 9. 接线：六个服务，缺一个就少一半能力

`inject` 从两个加到六个（`storageDomain` / `tools` / `workingDirectory` / `sessions` / `agents` / `workspaceChanges`）。
这五个在批 7 的探针里都实测存在，所以不是赌。**声明了就会等它们全部就绪**——
这是刻意的：少一个，工具就会静默地少一半能力。

| 服务 | 用途 |
|---|---|
| `sessions` | `currentSeq` → `fromSeq` |
| `workspaceChanges` | 逐 seq 并集 → 越界核对 |
| `agents` | 聘任时造真会话 |
| `workingDirectory` | 项目根（`project.json` 与 `roles/` 在那里） |

### 9.1 真机确认：七个队长工具都被宿主接受

临时打点（验完已删）读到：

```json
{"stage":"all-tools-registered","tools":["myteam_create_team","myteam_appoint","myteam_task_create",
 "myteam_task_assign","myteam_drain","myteam_review","myteam_complete"]}
```

连同前面注册的两个成员工具，**九个工具**在真宿主里注册成功。

## 10. 守卫：两处，都看过红

| 破坏 | 结果 |
|---|---|
| 去掉 `create_team` 的 `bootstrap` | 四条红，含端到端验收（`2 pass / 4 fail`） |
| 聘任不再造会话 | 四条红，含端到端验收——因为"没有会话的成员派不了活" |

恢复后 `398 pass / 0 fail`。

## 11. 批 8 收口

- **Evidence**：`npm test` → `398 pass / 0 fail`，退出码 `0`；`dsh_project_check` → `12 pass / 0 warn / 0 fail`；
  沙盒里九个工具全部注册成功。
- **验收对照**（02 原文"成员能干活、队长能派活；面板读得到同一份投影"）：
  - 成员能干活 ✅ 两个成员工具 + 端到端里真上报、真记证据；
  - 队长能派活 ✅ 七个队长工具 + 端到端跑完整条链；
  - 面板读同一份投影 ✅ `buildPanelSnapshot` 吃的是同一个投影，带 `rev`。
- **Outcome**：done。**批 8 完成**（客户端 Web UI 明确不在本批范围内）。

## 未验清单（跟着走）

| # | 没验到的事 | 说明 |
|---|---|---|
| — | 工具的失败呈现 | 用"返回值 + render"绕开；`execute` 抛错后 runner 怎么呈现**仍未测** |
| — | 面板客户端 | 快照有了，Web UI 没有 |
| — | `Agents.spawn` 在真宿主里造会话 | 适配器有单测；聘任工具里那次真实调用还没被单独观察过 |
| — | 聘任造出的会话是否真是"成员会话" | 只传了 `sessionId` + `cwd`，没传 preset；见 §12 的 U-7 结论 |

## 12. 追加：U-7 / U-14 结案（模型配置复制进 `dev` 之后）

- **Did**：把 `probe` 沙盒的模型配置（`.credentials.yaml` + `llm-pi-ai` / `agent-default-model` 两条补丁）
  复制进 `dev`，于是 `dev` 也能真跑会话。**都是本机 `tmp/` 里的文件**，没有新增凭据。
- **复制时踩了自己的坑**：`Get-Content`/`WriteAllText` 把 `·` 写成 `路`——正是 AGENTS §7 记的那条。
  用 Node 显式 UTF-8 改回来，并核对了 `U+FFFD` 计数为 0。

### 12.1 U-14：打断的入口在 `subagents`

- **Saw**：`agents` 上没有取消方法；`subagents.interruptByUser(childSessionId)` 与
  `subagents.interrupt(targetSessionId, authority)` 才是入口；`workspace/session-stop` 是归档流程触发的。
- **Did**：`interrupt` 走 `interruptByUser`；authority 那条只在调用方显式给出时才用
  （`SubagentInterruptAuthority` 的类型**没给**，不猜）；都没有则明确失败并点名 `interruptByUser`。
  `index.js` 的 `inject` 加了 `subagents`。
- **Evidence**：`test/agents-adapter.test.js` 12 个用例；把 `interruptByUser` 分支关掉 →
  `✖ interrupt goes through subagents.interruptByUser`（`11/1`），恢复后绿。

### 12.2 U-7：子会话看到**全部九个**工具——授权没错，工具面错了

- **Did**：在 `dev` 里让 agent 调 `myteam_create_team`（**真跑通了**，事件落盘），
  再用 `subagent` 派子会话，问它能看到哪些 `myteam_` 工具。
- **Evidence**：子会话报告可见 **9 个**，含 `myteam_create_team` / `myteam_appoint` /
  `myteam_drain` / `myteam_review` / `myteam_complete` 这些**队长工具**。
- **判断**：授权仍然成立（子会话不是队长，调了会 `NO_BINDING`），但**模型被告知它做得到**，
  于是会去试、然后把失败当成能力缺陷。这比"没权限"更糟——它误导计划。
- **修法方向（未实施）**：`Agents.spawn` 的 `setup(agentCtx, agent)` 里用
  `agentCtx.tools.restrict({ allow: [...] })` 按 agent 作用域收紧。已记进 08 §4.7。

### 12.3 顺手修：`actor.teamId` 空串

真机事件里 `actor.teamId` 是 `""`（建队时调用方还不知道 teamId）。用例层现在盖成真正的 id。
把覆盖去掉 → `✖ createTeam writes exactly one event`（`10/1`）；恢复后绿。
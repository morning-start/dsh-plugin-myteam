# Caption: 三条线 —— 人类批准、成员投递、口径

- Task: 把上一轮分析出的三件事做掉：1) `run.started` 的人类入口（命令 + 面板按钮）；2) 成员投递真机验证（含 U-7 / U-14）；3) Memory/Effect 的 Q5–Q7 口径与适配器。
- Criteria: 每条线都有可复现的证据；没有证据的写进「未验」，不写成完成。
- Gate: `npm test`；`check-project.mjs`；真宿主（`dev` 沙盒 + headless Edge CDP）。
- Flow: A（先测后接线；只在有真实证据时才算过）
- Approved: 用户 2026-12-01「这三件事都做了吧」

## Plan

- [x] 1. `run.started` 人类入口：命令 + 面板按钮 — 检查：真机点一次，Run 从「计划中」变「进行中」，事件 actor 是 human
- [x] 2. 成员投递真机验证（U-7 restrict / U-14 interrupt）— 已打通：成员由 managed subagent 创建、收得到工单、角色注入、真打断验过
- [x] 3. Q5–Q7 口径 — 已拍板并写进契约；Memory/Effect 适配器未动

## 1. 人类批准：命令 + 按钮（P0）

- Saw: `run.started` 只有 `run-commands.startRun` 会写，而它要求 `actor.kind === 'human'`；队长的工具清单里
  **故意**没有 `run_start`；面板此前只读——于是队长建出来的 Run 永远停在「计划中」。
- Decided: 入口做**会话命令**（`/myteam_run_start`），面板按钮调同一条命令；**不加工具**。
  依据：`@deepseek-ai/dsh-commands/src/types.ts` 的 `CommandSourceMap` 只有 `{ kind: 'user' }`，
  `command/run` 是 log-only、从不进模型面；`dsh-doc` 的 `references/user-actions.md` 也要求授权类动作 user-only。
  设计稿的批准在 `p-approval`（待你确认页），v1 先落在 Run 详情，已记进 [03 §1.3](../contracts/03-设计稿差异.md)。
- Did:
  - `src/app/run-start-command.js`：解析 JSON → 现折投影 → 以 `{ kind: 'human' }` 调 `startRun` → 成功后再折一次。
  - `index.js`：注册 `myteam_run_start`（带 `input.hint`，否则带参数的写法会被当成无法解析）。
  - `client.js`：Run 详情在 `planned` 时显示「批准并开跑」→ 二次确认「确认批准（不可撤回）」→
    走 `remote.commands.execute` → 成功后重取快照；失败在按钮下方原样显示。
  - `test/run-start-command.test.js`：6 条（成功、坏 JSON、缺参、NOT_FOUND、INVALID_TRANSITION、actor 恒为 human）。
- Evidence:
  - 单测：`node --test test/run-start-command.test.js` → **6 pass / 0 fail**。
  - 真机（`dev` 沙盒，1280×800）：点「批准并开跑」→「确认批准」后，面板 `rev 17 → 18`，
    卡片与详情都变「进行中」，按钮消失，`创建 / 更新` 的更新时刻变成 22:25:01。
    截图：`tmp/panel-run-approved.png`。
  - 落盘事件 `run__run-1-1bcc0bb7__2.json`：`type: run.started`、`actor: { kind: 'human' }`、`revision: 2`、`payload: {}`。
- Outcome: done

## 2. 成员投递（P1）：定位到根因，但修法要先定一件事

- Saw（真会话，`dev` 沙盒）：在同一会话里让队长依次调三个工具，前两个成功、第三个**半成功**：
  - `myteam_appoint` → `成员已聘任：member-2-a7bd6082（会话 session-1-6f8a3b2a）`
  - `myteam_task_create` → `任务已建：task-3-f8db9480`
  - `myteam_task_assign` → `已派给 member-2-a7bd6082，attempt task-3-f8db9480#1；但**工作单没送到**：
    could not deliver to "session-1-6f8a3b2a": subagent "session-1-6f8a3b2a" has no supported
    continuation state and cannot be resumed; choose a different target`
  - 面板：`5 名成员 / 4 个任务 / rev 21`，任务确实进了 `running`，但没有成员收到它。
- Root cause（读宿主源码定位，不是猜）：
  - `subagents.sendMessage` 只认**由 subagent 管理器建出来**的子代理：拿不到 resident activation 时它会
    `restoreTarget`，用 `foldSubagentDescriptor(ownEvents)` 读「可续跑描述符」，读不到就抛
    `NOT_RESUMABLE`（`dsh-subagent/src/manager.ts:1214–1225`）。
  - 我们的成员是 `agents.create` 造的（`src/adapters/agents.js:88`），是**普通 agent**，历史里没有那个描述符。
  - 可投递的子代理要由 `ctx.subagents.startActivation(...)` 造（`dsh-subagent/src/index.ts:267`；
    宿主自己的 `subagent` 工具就是这么调的，`dsh-tool-subagent/src/index.ts:326`）。
- 为什么没有立刻改：这不是"换个 API"。
  - 现在成员工具收窄（U-7）靠 `agents.create({ setup })`；`startActivation` 的 spec 里**没有 `setup`**，
    它只有 `provider / parent / prompt / agentOptions / agentPreset / maxDepth / delivery`。
  - 要同时拿到「可投递」与「看不见队长工具」，得先回答：`setup` 挂到哪（`agentPreset`？provider 的
    `agentOptions`？还是 `composition.toolFilter`）。**猜错的代价是 U-7 复发，而 U-7 复发是静默的。**
  - 这条不猜，所以 P1 停在这里。
- 顺带发现（记录，未改）：投递失败后任务已是 `running`、attempt 已存在，队长却没有「重送」入口；
  事件是 append-only，回退要靠新事件而不是撤销。补不补一条重送/作废，需要单独定。
- Evidence: 会话原文（22:27）；面板 `rev 21`；截图 `tmp/panel-knowledge-after.png`（面板侧证据）。
- Outcome: blocked —— 根因清楚、修法缺一个前置决定

### 2.1 试过 `@session-id`：它是只读引用，不是投递

用户提示「有一条 `@session-id` 可以会话间相互沟通」。在 `dev` 沙盒里做了两次实验：

1. 在输入框打 `@`，候选里确实列出了别的会话（含刚聘任出来的 `session-1-6f8a3b2a`，标签是会话 id）。
   点选后发送：**目标会话文件一个字节没变**（`session.v4.jsonl.zstd` 仍是 330 B / 22:27）。
2. 用规范写法（`@` + 方括号标签 + `(dsh-session:…)`）再发一次：宿主接受了，输入框上方出现
   `引用会话 · session-1-6f8a3b2a`，模型也读到了快照（`capturedThroughSeq: 2`，`conversation: []`）。
   但目标会话文件**仍然是 330 B**。

结论：`@session-id` 做的是**把那个会话的当前表层作为「不受信任的只读快照」注入到发送方这条消息后面**
（`@deepseek-ai/dsh-session-reference`，README 写得很明确），不是把消息投进目标会话。
所以它不能当成员投递通道用；它真正有用的地方恰好相反——**队长可以借此读到成员的会话内容**（监督/排障）。

顺带记两个坑（下次用得上）：

- 规范 URI 的 payload 是 **base64url(JSON 字符串)**，不是 base64url(裸 id)：
  `Buffer.from(JSON.stringify(id)).toString('base64url')`。写错会被宿主拒：
  `invalid session reference URI ... is not valid JSON`。
- 只读快照里的 `conversation` 可能为空（成员会话还没跑起来），此时引用「成功」但什么内容都没有。

### 2.2 也试过宿主自己的 `send_message`：同一个 `NOT_RESUMABLE`

在同一个队长会话里让它直接调宿主工具 `send_message`（`agent=session-1-6f8a3b2a`）：

```
Error: subagent "session-1-6f8a3b2a" has no supported continuation state and cannot be resumed; choose a different target
```

也就是：这不是我们适配器写得不对——宿主工具走的是**同一个** `subagents.sendMessage`，
对「不是由 subagent 管理器造出来的会话」同样拒绝。

### 2.3 结论：唯一能投递的路是 `startActivation`，但它拿不到 `setup`

- 可选路径只剩 `ctx.subagents.startActivation(...)`（provider `spawn`，本机已装
  `dsh-subagent-spawn-in-process`，`capabilities.agentPreset = true`）。
- 它的 spec（`SubagentStartRequest`）里**没有 `setup`、也没有 `toolFilter`**；
  provider 源码注释写得直白：「The selected preset owns persona and tool composition.」
- 因此 U-7（成员看不见队长工具）要另找落点，两个候选：
  1. **`agent/created` 钩子**：宿主在「agent 已就绪、创建还没返回」时派发这个事件，
     `this` 是 scoped 上下文。可以在那里按「这个会话是某成员的 sessionRef」调
     `tools.restrict({ deny: CAPTAIN_TOOL_NAMES })`。**这条还没验**，验证点是一句话：
     scoped 上下文里的 `restrict` 是否只影响那个 agent。
  2. **成员 preset**：preset 决定工具组合，但它属于 profile 级 bundle，而且一个 preset 里挂的
     还是同一个 `dsh-myteam`（18 个工具一起注册），单靠 preset **分不开**队长/成员工具。
     除非插件按 `config.role` 只注册一半——那是产品级改动。

建议先试 1（小、可单测、不动别人的 profile）；1 不通再谈 preset。

### 2.4 查了 0.2.2 的 `agentPreset` / `allowedAgentPresets`

用户提示「0.2.2 的 subagent 支持 agentPreset，但需要 profile 配 `allowedAgentPresets`，官方 preset 默认不启用」。
逐条核对（安装版本 `@deepseek-ai/dsh` **0.2.2-rc.5**）：

- `allowedAgentPresets` 只出现在 `dsh-tool-subagent`（README、config schema、`preset-selection.ts`）。
  语义是**模型可见的 `agent_preset` 枚举白名单**，非空数组；与 `agentPreset` 同时配置时必须包含后者，
  否则启动即报错。默认 `undefined` → 模型不能覆盖配置里的选择。**说法成立。**
- 官方 preset（`standard` / `ptc` / `cordis`）的 `tool-subagent` 行只有
  `provider / toolName / modelSelection / modelDiscovery`，**没有** `agentPreset`，也没有 `allowedAgentPresets`。
  **「官方默认不启用」成立。**
- 但**我们的路径不看这个白名单**：我们直接调 `ctx.subagents.startActivation`，而 `dsh-subagent` 里
  没有任何 `allowedAgentPresets` 引用（全仓只有 `dsh-tool-subagent` 有）。所以「需要 profile 配置」这一条
  只对**模型调 `subagent` 工具**时成立，对我们**不成立**。
- `startActivation` 传 `agentPreset` 会走 `presets.mount(childCtx, id)`（`dsh-subagent/src/child-agent.ts:192`），
  不传则 `composeFrom(parent)` 继承父组合。两条路都**不会摘掉 profile 级插件**——我们的 18 个工具照样在，
  所以 **`agentPreset` 解决不了 U-7**。
- 结论：成员仍走「不传 agentPreset、继承父组合」的 `startActivation`；U-7 用 `agent/created` 的 scoped 钩子补
  `tools.restrict({ deny })`；`allowedAgentPresets` 不用配。
- 仍未验：`agent/created` 的 `this.tools.restrict` 是否只作用于那个 agent（下一步一句话实验）。

### 2.5 实测：`agentPreset` 确实能选，但**摘不掉 profile 级工具**

有说法是「子会话设过 preset，已经不调用工具了」。用一次真实验把这个说法钉死：

- 造法：临时在 `index.js` 注册一个探针工具（实验后已 `git checkout` 还原），它调
  `ctx.subagents.startActivation({ provider:'spawn', parent, agentPreset:'minimal', prompt:'只回复两个字：收到' })`。
- 结果：子会话 `1bfcf473-14a6-4818-a924-378f807b9edf` 建起来了，会话头 `agentPreset: "minimal"`，
  日志里也有 `agent-preset/selected { agentPreset: "minimal" }` —— **preset 选择本身完全可用**。
- 但它的第一次 `request/header` 里：**22 个工具，其中 19 个是 `myteam_*`**（18 个队长/成员工具 + 探针自己）。
  `minimal` 自带的工具只剩 `pwsh / read_image / working_directory`（它把 fs 的读、写、改都关了），
  **profile 级插件注册的工具一个都没被摘掉**。
- 结论：`agentPreset` 选的是「子级挂哪套 preset 插件」，profile 级（我们这种装在 profile 上的插件）仍然全局可见。
  所以「子会话设了 preset 就不调用工具了」在本 profile 下**不成立**——它只关掉了 preset 自己的工具
  （比如 minimal 的 fs），关不掉 profile 插件的工具。
- 推论不变：U-7 只能用 per-agent 的 `tools.restrict`（候选：`agent/created` scoped 钩子）。

### 2.6 实测：`agent/created` 里 `agent.ctx.tools.restrict` **只作用于新 agent**

- 探针：监听 `agent/created`，在下一次创建时对 `payload.agent.ctx.tools` 调
  `restrict({ deny: ['myteam_create_team'] })`；然后 `startActivation({ agentPreset: 'standard' })` 造一个子代理。
- 子会话 `56fcae24-…` 的第一次 `request/header`：**49 个工具，`myteam_create_team` 不在**，其余 18 个 `myteam_*` 都在。
- 父会话（队长）随后一轮：**50 个工具，`myteam_create_team` 还在**，19 个 `myteam_*` 一个没少。
- 工具返回里写的是 `hook=restricted via agent.ctx` —— 走的是 `payload.agent.ctx.tools`，
  `this.tools` 也拿得到（两条都试过），但结论一样：**只影响那个 agent**。
- 探针已删除（`git checkout -- index.js`），沙盒已重启回干净状态。
- 结论：U-7 的落点确定了 —— 成员用 `startActivation` 造（可投递），工具收窄放在 `agent/created` 里，
  按「这个会话是不是某成员的 `sessionRef`」补 `restrict`。不需要 `setup`，也不需要 preset 重构。

两个外部提醒（`@session-id`、`agentPreset`）的收敛结论单独记在
[09-跨会话投递与预设评估](../architecture/09-跨会话投递与预设评估.md)。

### 2.7 分支实验：把插件挂进 preset（C′）

- 分支 `feat/team-preset`，只改 `cordis.patch.yml`：**不再在 profile 根挂插件**，改成声明
  `preset-myteam`（一份精简工具清单 + 我们自己的插件行）。
- 沙盒 profile 临时把 `agent-preset-registry` 的 `selectedDefault` 改成 `myteam`（`tmp/`，不提交）。
- 结果：
  - **老会话**（`standard` 预设）下一轮：31 个工具、**0 个 `myteam_*`**；`/myteam_panel` 不存在。
  - **新会话**：会话头 `agentPreset: "myteam"`；`/` 菜单里有 `myteam_panel`、`myteam_run_start`；
    调 `myteam_create_team` 成功返回 `队伍已建：team-1-e32ca126`。
- 过程中暴露的配置成本（都是**响亮报错**，不是静默）：
  - `tool-fs-search` 缺 `sampleOverCapGlobResults`；
  - `tool-todo` 缺 `allowParallelInProgress`；
  - `tool-web` 缺 `fetch` / `searchTimeoutMs`；
  - compaction 组缺 `isolate: { compaction: true }`（`Preset services require isolate realms: compaction`）。
  这说明「preset 清单要写全」不是理论风险，而是一上手就会遇到的。
- 结论：C′ **可行**——插件挂在 preset 里，工具与命令只在该 preset 的会话里出现。
  代价同样坐实：任何没切到该预设的会话（包括旧会话）**完全失去** myteam 工具与命令，而且顶栏「团队」按钮还在。
- 未验：成员继承该 preset 时是否复用同一插件实例（预期是）；两个 preset 各挂一次是否撞「域单开」（预期撞，需单例）。

### 2.8 成员投递打通（spawn → startActivation，收窄 → agent/created）

- 改法：
  - `src/adapters/agents.js`：父会话（队长）活着且 `subagents.startActivation` 可用时，用
    `startActivation({ provider:'spawn', childId: 预留 id, parent, prompt: 待命语, delivery:'caller' })` 造成员；
    父会话不在/没有管理器时退回 `agents.create`，返回 `managed:false`（投递会明确失败，不假装）。
  - `index.js`：`onSpawnStart` 登记预留 id；`agent/created` 里命中就
    `payload.agent.ctx.tools.restrict({ deny: CAPTAIN_TOOL_NAMES })`（U-7 的落点换成这里）。
- 真机结果（`dev` 沙盒，MyTeam 团队预设）：
  - `myteam_appoint` → `成员已聘任：member-2-e9204d68（会话 session-1-38889215）`；
  - `myteam_task_create` → `task-3-15244a1f`；
  - `myteam_task_assign` → **`工作单已送达成员会话`**（上一轮这里是 `NOT_RESUMABLE`）。
  - 成员会话 `request/header`：**17 个工具，`myteam_*` 只剩 3 个**（report / evidence / knowledge_propose），
    队长工具一个都没有。
  - 成员真的干了活：事件库里出现 `command.reported`（actor=member，task-3-15244a1f#1，kind=progress）
    与 `evidence.recorded`（同一 attempt），正文写明它读到的工单内容。
- Outcome: done（投递 + U-7 收窄都通了）；U-14「真打断一个在跑的成员」仍未验（这次派单 6 秒就结束了）。

### 2.9 角色注入：一个预设，成员自己的设定与工具面

- 改法（不再需要「每个角色一个预设」）：
  - `myteam_appoint` 聘任前读角色定义（`profile` + `capability.toolPolicy`），随 spawn 传给适配器；
  - `agents.spawn` 通过 `onSpawnStart(id, role)` 交给创建钩子；
  - `agent/created` 里：`systemPrompt.context({ name:'myteam:role', text: 角色的 purpose+instructions })`；
    `toolPolicy.allow` 非空 → `restrict({ allow: allow ∪ 成员工具 })`，否则 `restrict({ deny: 队长工具 })`。
- 真机（同一个 `myteam` 预设，角色 `code-front` 的 allow = read/write/pwsh/glob/grep）：
  - 成员会话 `request/header`：**8 个工具** = `read / write / pwsh / glob / grep` + `myteam_report / evidence / knowledge_propose`，
    **0 个队长工具**；
  - 会话头 `agentPreset` 仍是 `myteam`——一个预设，没有每角色一个；
  - 成员的 runtime-context 里出现「你在 MyTeam 里担任「前端专家」：把界面做到能交付 / 你负责 Web 前端。」，
    它的思考里也引用了这段。
- 注意：人设落在 **runtime-context**（`systemPrompt.context` 的语义），不是 system message；
  验证时要看会话的 `user/message` 里 `source.kind = runtime-context` 那条。
- 演示数据说明：为了避开已有成员的写集冲突，临时把 `tmp/` 里的角色 `writeZones` 改成 `extra`、
  `project.json` 加了 `extra` 区；都是沙盒数据，不进仓库。
- 未验：角色 allow 里包含**预设中不存在**的工具名时，`restrict({ allow })` 会抛错——代码会 catch 后退回
  `deny` 队长工具并告警，但这条路径没在真机上走过。

### 2.10 验证两条未验项：allow 兜底 + 打断

**allow 兜底（已验）**：角色 allow 写成 `read/write/no_such_tool_xyz` 后聘任，成员会话
`request/header` 17 个工具——`restrict({ allow })` 确实对未知名字抛错，catch 分支退回 `deny`，
成员仍有完整基础工具、**0 个队长工具**。这是「响亮失败 + 保守兜底」，不是静默放宽到队长工具。

**打断（已验，含真机证据）**：为此加了第 16 个队长工具 `myteam_interrupt`（`agents.interrupt` 的唯一入口，
之前 U-14 的落点在代码里但没有工具能触发它）。真机过程：

1. 成员正在跑一个 90 秒任务时侧栏显示「1 个子智能体运行中」；
2. 调 `myteam_interrupt` → `已打断成员会话 session-2-f8c9b865（验证真打断）`；
3. 宿主随即回报：`The background subagent agent-6 was stopped before it finished and left no closing message.`；
4. 成员会话日志 `turn/end`：`{"turn":2,"reason":{"kind":"aborted","reason":{"kind":"user"}}}`。

这是「真的停了一个运行中的成员」，不是回执。

**顺带修掉的 bug：给空闲成员派活必炸**（原报错 `session "…" cannot be read, so its current seq is unknown`）：
成员开场回合结束后会话被卸载，`sessions.get(id)` 只返回已加载的会话，而 `fromSeq` 必须在派活前读到。
修法**不是**简单兜底成 0（那会把整段历史当成越界窗口），也不是「先投递再落事件」——工作单里要带
`attemptId`，而 attempt 是 `assignTask` 才产出的，顺序上做不到。最终实现：

- 读 seq 失败 → 先发一条「待命」唤醒成员（`sendMessage` 会重新加载会话）；
- 每 150ms 重试读 seq，最多 20 次；
- 读到再走原来的 `assignTask` → 投递正式工作单；仍读不到就**如实失败**并说明。
- 真机：同一个空闲成员，修复后 `已派给 member-3-0485300c，attempt task-4-ef992a9e#1；工作单已送达成员会话`。
- 单元测试：`an idle member is woken first…`（两次 deliver：待命 + 工单；第一次的文本含「待命」）。

**角色注入抽成 `src/app/member-role.js`**（原来埋在 `index.js` 的钩子里，只能靠真机验）：

- `rolePromptOf(role)` + `applyMemberRole({ agentCtx, role, captainToolNames, memberToolNames, onWarn })`；
  返回值写明人设 `applied/absent/unavailable/failed`、工具 `allow/deny/unavailable/failed`，测试直接断言。
- `test/member-role.test.js` 9 条：allow 注入（含去重）、**allow 里有未知工具 → 抛错 → 兜底 deny 队长工具 + 告警**、
  角色 deny 合并、人设注入、没有 `systemPrompt` 时告警但仍收窄工具、没有 `tools` 时响亮告警。
- 真机 smoke（重构后）：角色 allow=`read,write` → 成员会话 **5 个工具**（read / write + 三个成员工具），
  0 个队长工具，`agentPreset` 仍是 `myteam`。

### 2.11 完成任务链路打通（drain/review/complete），以及一个面板回归

**同一个"会话被卸载"的坑在 drain 也踩到了**：`myteam_drain` 要给提交的命令算 `toSeq`，
而成员空闲后会话被卸载，`sessions.get` 读不到 → 整个 drain 失败（`session "…" cannot be read`），
连带 review / complete 都做不了。修法统一成一条：

- `agents.ensureLoaded(session)`：`resume` 加载会话（**不启动回合**），比发「待命」消息干净；
- `seqOf` 先读，读不到就 `ensureLoaded` 再读一次；仍读不到就**如实失败**（绝不兜底 0）；
- assign 里那段「发待命消息唤醒 + 重试」删掉了——上面这条更通用、也不会往成员对话里塞废话。

真机（干净事件域）：

```
myteam_drain   → 已处理 2 条：command-5-596a1934=applied, command-8-b2aefd66=submitted
myteam_review  → 已裁决：pass
myteam_complete→ 任务已完成
myteam_run_create → Run 已建（planned）：run-1-de34bb7e
myteam_run_update → Run 已更新：run-1-de34bb7e（taskMap 里放了已完成的 task-4-fc355e6a）
```

**新发现（未修）**：Web 面板**不见了**——浏览器里没有「团队」按钮，`myteam-panel-style`
这个 style 节点也不存在，说明 `client.js` 根本没被加载。把插件挪进 preset 之后，客户端半边
没有跟着 bundle 走（服务器插件在 preset 域里，客户端入口是 profile 域的）。
后果：Run 的「批准并开跑」在面板上，而面板没了，所以闭环停在 `planned`。

候选修法（都还没试）：
1. 给客户端单独一条 **host 级入口**（一个空的 server 模块，只声明/加载 client.js）；
2. 回到 profile 根挂载，用 `agentPreset` 或运行时门禁把工具限制在团队会话里；
3. 确认 DSH 是否支持"preset 里的插件也带 client"——如果不支持，这就是整套 C′ 的硬代价。

### 2.12 客户端入口修好，Run 闭环真机走通

试过两种 host 级入口：

- `client-host.js`（**另一个模块路径**，同一个包）：**无效**——`myteam-panel-style` 仍然不存在。
  说明客户端的挂载认的是**包的主模块**，不是"包里任意模块"。
- 主模块 + `config.clientOnly: true`（`apply` 第一行就 return）：**有效**。
  面板回来：`myteam-panel-style` 存在、侧栏出现「MyTeam」、会话顶栏出现「团队视图」。

`cordis.patch.yml` 现在是两行：profile 根的 `myteam-client`（只加载客户端，不注册任何东西）
+ preset 里的 `myteam`（工具与命令）。
注意：客户端这一行仍声明了那 8 个 `inject`——某个 profile 少一个服务，这一行就不 apply，客户端也不会加载。
如果以后出现"面板不见了"，先查这里。

**Run 闭环真机结果**（`run-1-de34bb7e`）：

| 事件 | actor | 来源 |
|---|---|---|
| `run.created` | captain | `myteam_run_create` |
| `run.updated` | captain | `myteam_run_update`（taskMap → 已完成的 `task-4-fc355e6a`） |
| `run.started` | **human** | 面板「批准并开跑」→「确认批准（不可撤回）」 |
| `run.completed` | captain | `myteam_run_complete` → `Run 已完成：run-1-de34bb7e` |

面板状态：`计划中` → `进行中`（rev 15）→ `已完成`。任务侧同一轮里走完了
`assign → 成员写文件/submit/evidence → drain(applied+submitted) → review pass → complete`。
**整条链（建队 → 聘任 → 派活 → 成员干活 → 裁决 → 完成 → Run 批准 → Run 完成）第一次在真机走通。**

## 3. Q5–Q7 与 Memory/Effect（P2）：口径已拍板，适配器未写

- Saw: `src/domain/memory.js` / `effect.js` 的纯策略与测试都在；`docs/architecture/04` §8 的 Q5–Q7 仍是「待确认」，
  适配器（SQLite / 回执表）一行没有。
- Decided（**2026-12-04 拍板**，已写进 [契约 01 §非事件存储](../contracts/01-事件目录.md)、[02 错误码](../contracts/02-错误码.md)、[04 §8](../architecture/04-领域模型.md)）：
  - **Q5**：v1 保持「taskMap 里每个任务都 `done`」；`completionCondition` 字符串只是给人看的摘要，**不解析**。
    条件表达式 / 证据门禁等更复杂的条件，等真有 workflow 定义再做。
  - **Q6**：MemoryBank 的 `writers` **只由队长配置**（一条写路径），成员不能给自己或别人加写权限；
    `writers` 存在 bank 记录里，改动走新的队长调用并留审计。
  - **Q7**：同 `requestKey` + 同 `payloadHash` = 重复（返回第一次回执、不重放）；同 key 不同 hash = `EFFECT_CONFLICT`
    （新错误码）；不同 key = 新请求。`domain/effect.js` 的 `decideRequest` 已实现，3 条单测钉住。
- Why decide before adapters: 表结构由 Q6/Q7 决定，先写代码再定口径 = 返工 + 猜。
- Outcome: **decided**（口径已进契约；Memory/Effect 的存储适配器仍是下一步）。

### 3.1 两个适配器（2026-12-04）

- `src/adapters/memory-store.js`：`banks` / `entries` 两张表，建在宿主的 `storageDomain` 上（独立域
  `myteam_memory`，单开）；`openBank` / `setWriters` / `archiveBank` 要队长，`writeEntry` 先过 `canWrite`
  —— Q6 的那条"只由队长配置"落在代码里，不是注释。
- `src/adapters/effect-receipts.js`：`receipts` 表（域 `myteam_effects`），`request()` 用
  `decideRequest` 判新请求 / 重复 / 冲突，`transition()` 走 `canTransition` 的四条边。
- 单测 13 条（memory 7 / effect 6），替身是 `test/fakes/kv.js`（它复刻真宿主的单开、key 正则、last-wins）。
- **真机 smoke**（临时探针，验完已删）：`memoryOk:true, effectOk:true`；队长开 bank + 写 entry 成功；
  `request()` 返回 `kind:"new"`；宿主 `storages/` 下出现 `myteam_memory` 与 `myteam_effects` 两个目录。
- **未接工具**：往记忆里写、触发 effect 的**工具**还没写；现在只是"存储与规则可用"。

### 3.2 记忆工具（2026-12-04）

- 队长三个：`myteam_memory_open`（开 team bank，writers 只能队长给）、`myteam_memory_write`、`myteam_memory_archive`。
- 成员一个：**`myteam_memory_note`**——特意不叫 `memory_write`：成员作用域会 `deny` 整份队长工具清单，
  重名等于把成员自己的入口也摘掉。`test/member-setup.test.js` 的 "成员工具永远不在 deny 列表里" 就是钉这个。
- 真机：`myteam_memory_open` → `记忆库已开：bank-smoke`；`myteam_memory_write` → `记忆已写入：entry-1-fd6f5723`；
  磁盘上 `myteam_memory/banks/bank-smoke.json` 与 `entries/entry-1-fd6f5723.json` 都在。
- **未做**：面板「记忆」标签页（`p-memory`）还没接进面板快照；Effect 工具按约定先不开。

### 3.3 面板「记忆」标签页（2026-12-04）

- 快照多一段 `memory`：`/myteam_panel` 现读存储（`listBanks` + 每个 bank 的 `listEntries`），
  读失败时给 `error` 字段——UI 写"记忆读不到"，**不显示成空集**。
- 客户端加了「记忆」标签：上半是记忆库（scope / writers / 是否归档），下半是**经验（hindsight）**：
  正文 + 时间 + 谁写的 + `source`（哪条任务来的）。
- 写入工具也加了 `source` 参数（成员 `myteam_memory_note` / 队长 `myteam_memory_write`），
  这样"这条经验来自哪次任务"能追。
- 真机：面板「记忆」页显示 2 个 bank（`probe-bank` / `bank-smoke`）与 2 条经验（含 `第一条团队记忆`），
  `bank-smoke` 的可写成员是 `member-3-f6d3103b`。
- **视觉（2026-12-04）**：按 `design/p-memory.html` 的信息层级重排——标题 + 计数行（bank / 团队 / 成员 / 条数）、
  中性提示条（`记忆不属于知识`）、每个 bank 一张卡（点 + 名称 + 条数 + 行 + 底部「可写 / 只读」）。
  截图核对过：1280×800 下没有截断、没有贴边。**只做了这一屏**，设计里其余屏还没做。
- bank **有名字了**：`myteam_memory_open` 的 `title` 字段存进记录（比如「结算页模块化」），
  面板显示 title、没填才退回 id。截图 `docs/caption/memory-page-2026-12-04.png`。
- **概览页**（2026-12-04）：加了「N 个计划等你确认」提示条（`planned` 的 Run）+「去确认」跳到运行页；
  截图 `docs/caption/overview-page-2026-12-04.png`。任务 / 团队 / 运行 / 知识四页仍是临时的样子。
- **任务页**（2026-12-04）：按 `p-tasks.html` 的看板重排——顶部一行计数（任务 / 在跑 / 待裁决），
  列头带状态点与计数，卡片是「短号 + zone 标签 / 标题 / 负责人 / 等依赖」四层；
  截图 `docs/caption/tasks-page-2026-12-04.png`。
- **团队页**（2026-12-04）：按 `p-teams.html` 重排——顶部计数行，每个团队一张卡：
  头部（点 + 队名 + 状态 + 成员数）、元信息三行（队长会话 / 成员数 / 目标）、成员卡网格；
  截图 `docs/caption/team-page-2026-12-04.png`。剩运行 / 知识两页。

### 3.4 派活时把经验带上（hindsight 闭环，2026-12-04）

- `myteam_task_assign` 组装工作单时，从**本团队的 team bank**里取最近的 5 条经验，附在工单末尾：
  `团队经验（hindsight，开工前先看）：- …`。
- 记忆读不到（存储未开 / 列表失败）**不影响派活**——经验是加分项，不是前置条件。
- 真机：新成员 `session-2-c56b4438` 收到的工单末尾就是
  `团队经验（hindsight，开工前先看）：\n- 第一条团队记忆`；它的思考里也明确引用了这段。
- 单测：`the work order carries the team hindsight entries, newest first`、
  `a memory store that cannot be listed never blocks the assignment`。

### 3.5 完成时顺手记经验（2026-12-04）

- `myteam_complete` 加了两个**可选**参数：`lesson`（下次该记住什么）与 `memoryBankId`（默认取本团队第一个
  未归档的 team bank；一个都没有就自动开一个）。
- 顺序不变：先 `completeTask`，再写经验。**经验写失败不影响完成**（完成是事实，经验是加分项），
  返回里会明写「经验未保存：…」。
- 真机：`任务已完成；经验已记入 bank-smoke`；磁盘上 `entry-1-b327e743.json` 的
  `body = 派活前先把团队经验读一遍`、`source = task-4-8ec07cff`。
- 单测：ACCEPTANCE 流程的完成步骤带 `lesson`，断言 `writeEntry` 收到 `source = t1`。

### 3.6 Q1–Q4 拍板（2026-12-04）

| # | 决定 | 为什么 |
|---|---|---|
| Q1 | `verdicts` **全留**；`events` **永不自动裁剪**，30k 的 `EVENT_COUNT_WARN` 只是信号 | 一次任务 1–3 条 verdict，裁剪的风险大于体积；归档/换引擎是人的决定（D21），U-3 还没量出真实上限 |
| Q2 | 证据**独立成事件 / 实体**（`evidence.recorded`） | 要能挂文件 hash、被知识引用；塞进 `command.reported` 会变大且不可引用 |
| Q3 | 多实例**由队长切片**（聘任时 `zoneSubset`），不做自动均分 | 写集互斥的不变量由守卫保证，切片只是让队长能把它们分开；自动均分会让队长失去对"谁改哪片"的控制 |
| Q4 | 暂停**只拦新派活**，在跑的那次不强制打断；要停是队长的显式 `myteam_interrupt` | 强制打断一个正在写的成员，比让它写完更危险；"停"必须是显式动作 |

注意：Q4 的**暂停命令/工具还没实现**（`member.paused` 事件类型存在，但没有工具会写它）——
这条决定的是"实现暂停时该怎么做"，不是"暂停已经能用"。
### 3.7 补历史 tag（2026-12-04）

仓库此前**一个 tag 都没有**，120 个提交只能靠消息认。现在按批次/里程碑补了 14 个 annotated tag：

| tag | 提交 | 里程碑 |
|---|---|---|
| `b1` | `910d344` | 写完整性原语、确定性顺序、依赖图、事件存储 |
| `b2` | `a1b6346` | 角色可复用定义 + 投影 fold |
| `b3` | `e7fe05b` | 建队、聘任、写集互斥（含分身） |
| `b4` | `306530d` | 任务、依赖、防环、派生看板 |
| `b5` | `e05fb14` | 分配、命令队列、drain、裁决、完成、事后越界核对 |
| `b6` | `74039e5` | 写文件守卫 |
| `b7` | `62858cd` | 真会话三个适配器 |
| `b8` | `df97c97` | 主体解析、工具、面板快照、客户端、成员卡 |
| `m1-approval` | `08caa4f` | 人类批准 run.started |
| `m2-preset` | `2af8c8c` | 安装形态切到「MyTeam 团队」预设 |
| `m3-member-delivery` | `560485a` | 成员投递 + 角色注入 + 真打断 |
| `m4-memory` | `01297e2` | Memory / Effect 适配器 + hindsight 闭环 |
| `m5-panel-visual` | `a91d02a` | 面板六页对齐设计稿 |

**v0.1.0 不在这里打**：0.1.0 是**设计稿剩余屏、暂停、Effect 工具都做完之后**的发布
（版本号就是 0.1.0；之前口头说的 1.0 是口误）。现在只有里程碑 tag，没有发布 tag。

**没推远端**：只在本地打了 tag；要发布时 `git push --tags` 即可（发布流程见 AGENTS §6.1）。

### 3.8 任务详情页（2026-12-04）

- 看板卡片现在可点，进入任务详情：标题 / 状态 / 优先级、元信息（id、zone、负责人、尝试次数）、
  **验收标准**、**验证证据**（按 attempt 分组，正文换行不省略）、**尝试**（代数与结果）、**裁决**、**依赖**。
- 数据侧：`buildBoard` 一次带全 `priority / acceptance / attempts / verdicts / evidence`——
  证据是独立实体，按 `taskId` 归到任务下。面板不用为此再发一次查询。
- 真机：`task-4-fc355e6a` 详情显示 2 条证据、1 次尝试（submitted）、1 条裁决（pass）。
- 截图 `docs/caption/task-detail-2026-12-04.png`；单测 `the board carries what the task detail view needs`。

### 3.9 成员详情按 p-role 重排（2026-12-04）

- 头部：头像 + 名字 + 深度 + 状态；子行：成员 id、团队、角色名、gen；chips：深度 / 子成员数 / 会话绑定 / roleHash。
- 分节：**在做的事**（当前任务 + 状态）、**角色定义**（职责 / allow / deny / Skill）、**写集**（为空写「只能读」）、**记录**（roleHash / 违规计数 / 世代）。
- 截图 docs/caption/member-detail-2026-12-04.png。

### 3.10 名册树（2026-12-04）

- 团队页右上角可在「名册卡 / 名册树」之间切；树里第一行是**队长位置**（d0，「位置，不是角色或成员」），
  下面按 parentId 递归排成员，缩进按深度，d≥2 标「硬上限」；每行右侧是写集第一条，中间是在做的任务。
- 点击任意一行进成员详情。
- 截图 docs/caption/roster-tree-2026-12-04.png（当前团队没有子成员，所以只有 d0 + d1 两档）。

### 3.11 审计页（2026-12-04）

- 新标签「审计」：最近 100 条事件，倒序，每行 `#序号 事件类型  actor · 时间`。
- 数据：`runtime.recentEvents(limit)` 显式读一次事件日志（不在热路径）；`/myteam_panel` 把它塞进快照的 `audit`，
  读失败给 `auditError`——**不显示成空表**。
- 序号按位置给（事件记录不保证带 `seq`，存储只保证顺序），所以面板上看到的是 1..N 的连续编号。
- 真机：能清楚看到 `run.started` 的 actor 是 **human**，其余是 captain / member。
- 截图 `docs/caption/audit-page-2026-12-04.png`；单测：运行时 `recentEvents`、快照 `audit` 与 `auditError`。

### 3.12 待确认页（2026-12-04）

- 新标签「待确认」：把三种「等人（或队长）动手」的事集中起来——
  **计划批准**（`planned` 的 Run，可就地两步确认后调用 `/myteam_run_start`）、
  **知识提案**（`proposed`，只读，注明「采纳由队长决定」）、**待处理命令**（队长 drain 之后才生效）。
- 数量为 0 时整页写「没有等你确认的事」，不摆空分区。
- 真机：`run-1-63c389ca` 从「计划中」两步确认后变成运行中，`rev` 从 30 到 31；
  审计页随后出现 `#31 run.started · human`——批准动作确实是**人**写的。
- 截图：`docs/caption/approval-page-2026-12-04.png`（确认态）、
  `docs/caption/audit-after-approval-2026-12-04.png`（审计里的 human 记录）。

### 3.13 空项目状态与 myteam_init（2026-12-04）

- **`myteam_init`（第 20 个队长工具，bootstrap）**：没有身份也能调，写 `project.json`
  （projectId / name / zones），第二次调用返回 `created:false`，**绝不覆盖**。空项目里 zones 给空映射也合法，
  但聘任会被写集校验拦住——面板的指引里写明了这一点。
- **空项目状态页**：快照多一段 `project`（`initialized / projectId / name / zones`），由 `/myteam_panel` 现读
  `project.json`。没初始化时面板整块换成「还没有初始化项目」：原因 + 三步（初始化 / 配 zone / 建队）+
  可复制的 `myteam_init` 调用 + 「重新读取」；头部计数改成「项目未初始化」，chips 只留「等待初始化」。
  **不摆出一堆看起来正常的 0。**
- **顺手修的真 bug**：客户端原来用 `rev`（只覆盖事件）判断"变了没有"，所以 `project.json`、记忆、审计尾巴
  在**没有新事件**时变了面板也不刷新（空项目状态页就是因为这个一开始没出现）。快照新增 `stamp`
  （rev + 项目初始化位 + projectId + memory 数量 + 审计尾号），客户端认它。
- 真机：把 `project.json` 暂时挪走 → 面板显示空项目页；挪回来 → 恢复成正常数据。
- 截图 `docs/caption/empty-project-2026-12-04.png`；单测：init 三态（已存在 / 非法 zone / 新建）、快照 `project`。

### 3.14 状态页：错误 / 加载 / 降级（2026-12-04）

- **错误**：换成一张卡——标题（面板读不到数据 / 还没有绑定会话）、原因全文、「重试」；不再是
  一行红字。真机：把沙盒进程杀掉再点「刷新」，页面就是这个卡；重启后再点就回来了。
- **加载**：四条骨架条（不再只写「正在读取…」）。
- **降级**：坏实体从一条横幅升级成一张卡，逐条列 `kind id · 原因 · 错误码`（最多 20 条，多的写「另有 N 条」），
  顶部 chips 同时显示「N 个实体异常」。
- 验证坏实体的办法：往事件目录里塞一条缺 `acceptance` 的 `task.created`，fold 把 `t-bad` 标成
  `unavailable`（`INVALID_PAYLOAD`），面板如实显示；把文件删掉**必须重启沙盒**才会消——
  运行时的键清单在打开时建好，外部删事件文件不在支持范围内（C29 的人工修复走修复工具，不是 `rm`）。
- 顺带把 `unavailable.length` 也加进快照 `stamp`：否则坏实体出现/消失时轮询不会刷新。
- 截图：`docs/caption/state-error-2026-12-04.png`、`docs/caption/state-degraded-2026-12-04.png`。

### 3.15 任务依赖图（2026-12-04）

- 任务页右上角在「看板 / 依赖图」之间切。图按**层级**排：没有依赖的在最左，层级 = 最晚的前置层级 + 1
  （断链的依赖忽略，环在写集/防环那层已经被拦住）。
- 节点是 SVG：短号 + 标题（超 12 字截断）、状态点与描边（绿=在跑/完成、橙=待裁决、灰=其余），
  点节点进任务详情；连线是带箭头的贝塞尔，从**前置**指向**后置**。
- 数据不需要新接口：`snapshot.board.tasks` 里已有 `deps` 与 `view`。
- 截图 `docs/caption/task-graph-2026-12-04.png`。截图里那条 `t-graph → task-4-8ec07cff` 是
  **合成事件**（沙盒里的 fixture，真链路里由队长的 `myteam_task_create` 写），只为画出连线。

### 3.16 暂停 / 恢复成员（2026-12-04）

- 新工具 `myteam_pause` / `myteam_resume`（第 21、22 个队长工具），写 `member.paused` / `member.resumed`，
  走契约 01 #5/#6 的转移表：**有活跃 Attempt 时拒绝**（`MEMBER_BUSY`），已有分身的也拒绝。
- Q4 的口径落地：暂停**只拦新派活**——`planAssignment` 早就对非 `active` 成员返回 `MEMBER_NOT_ACTIVE`，
  这次补的是"怎么把人暂停"这一半。
- 契约与 Q4 的表面冲突（Q4 说在跑的不强制打断，契约说必须无活跃 Attempt）按契约执行：
  想立刻停，先 `myteam_interrupt`；想保留在跑的那次，等它结束再暂停。两条都是显式动作。
- 面板：状态标签会显示「已暂停」；成员详情的顶部多一条提示「新活不会再派给它；恢复要队长调用 myteam_resume」。
  **面板不放暂停按钮**——`member.paused` 的 actor 只能是队长，面板不能替模型写。
- 真机：`myteam_pause member-3-c1f5350c` → `成员已暂停：…（新活不会再派给它）`；顶部「可接活」从 2 变 1，
  成员卡与详情都显示「已暂停」。
- 单测：`pause stops new work, and resume gives it back`（暂停 → 派活被拒 MEMBER_NOT_ACTIVE → 恢复 → 派活成功）。
- 截图：`docs/caption/member-paused-2026-12-04.png`、`docs/caption/team-paused-2026-12-04.png`。

### 3.17 释放 / 归档成员（2026-12-04）

- 新工具 `myteam_release` / `myteam_archive`（第 23、24 个队长工具）：
  `member.released`（先） → `member.archived`（后），两步都显式；跳步返回 `INVALID_TRANSITION`。
  释放前若有活跃 Attempt 或活分身，返回 `MEMBER_BUSY`（M4 / K4）。
- **顺手修了一个真 bug**：`appendOne` 是"先写事件、再折投影"，所以非法转移会**先落盘**、再在 fold 时把实体
  弄成 `unavailable`。`changeMemberStatus` 现在在写之前就查 `MEMBER_EDGES`（从 reducer 导出，单一真源），
  非法转移一条事件都不写。这也是第一个"跳步归档"测试能红出来的原因。
- 真机：对一个**有活 Attempt** 的成员调 release → `MEMBER_BUSY`（守卫有效）；
  对已暂停的成员 release → `成员已释放`，archive → `成员已归档`；面板卡片显示「已归档」。
- 单测：`release then archive: a member leaves the roster in two explicit steps`（跳步被拒 → 释放 → 归档 → 派活被拒）。
- 截图 `docs/caption/member-archived-2026-12-04.png`。

### 3.18 名册按“在册 / 已离开”分组（2026-12-04）

- 团队卡片头改成「N 名在册 · M 名已离开」；成员区先列在册（active / paused），已释放 / 已归档单独一块「已离开」（整块降透明度，仍可点进详情）。
- 顶部计数行在有人离开时补「（N 已离开）」；名册树里非在册成员多一枚状态标签。
- 真机：1 名在册 · 1 名已离开；截图 docs/caption/roster-left-group-2026-12-04.png。

### 3.19 解散团队（人类专属，2026-12-04）

- 新会话命令 `/myteam_dissolve {"teamId":"…","reason":"…"}`，写 `team.dissolved`；
  用例层硬性要求 actor 是 **human**（契约 01 #2 的「人类（C29）」）——队长调不到这条路，
  解散不会变成模型逃避审查的手段。`dissolved` 是终态，重复解散 `INVALID_TRANSITION`。
- 面板：团队卡上的「解散」→「确认解散 / 取消」两步，走会话命令（和批准计划同一条通道）；
  解散后状态标签「已解散」，按钮消失。
- 真机：先让队长建了一个一次性的「演示队」（`team-1-6fa5d6cb`），面板两步确认后
  `rev 36 → 37`，状态变「已解散」；`完成队` 没有被动到。
- 单测：`a human dissolves a team; the captain cannot, and dissolved is terminal`（app 层）+
  `test/dissolve-command.test.js` 三条（空参数 / 坏 JSON / 缺 teamId 不写事件；成功回报；拒绝照实说）。
- 截图 `docs/caption/team-dissolved-2026-12-04.png`。

### 3.20 取消任务（2026-12-04）

- 新工具 `myteam_task_cancel`（第 25 个队长工具），写 `task.cancelled`（契约 01 #19，T6）。
- 两条前置：**非 done** 才能取消；**有活跃 Attempt 时拒绝**——否则"取消"只是改了状态，成员还在写文件。
  想立刻停，先 `myteam_interrupt`。
- **不解除下游**：取消了前置，下游仍然等它——这是事实，面板把「已取消」画成终态而不是「没做」。
- 真机：`t-graph` → `任务已取消：t-graph`；对已完成的 `task-4-8ec07cff` 再调 →
  `INVALID_TRANSITION — is done; only a non-done task can be cancelled`；面板「已取消」列出现该卡。
- 单测：取消非终态成功、重复取消被拒、有活 Attempt 时被拒、下游仍可被独立取消。
- 截图 `docs/caption/task-cancelled-2026-12-04.png`。

### 3.21 Effect 工具（2026-12-04）

- `myteam_effect_request`（第 26 个队长工具）：先登记「要做这个外部动作」，返回 `new` 或 `duplicate`；
  同 key 不同 payload → `EFFECT_CONFLICT`。**不执行外呼**——执行是调用方的事，这里只回答"该不该做、做过没有"。
- `myteam_effect_settle`（第 27 个）：`accepted → completed / failed`，非法边不写（`INVALID_PAYLOAD`），
  `requested → completed` 这种跳步会被拒——状态机在 `domain/effect.js`，只有一处。
- **hash 放在 domain**：app 层不许 import `node:crypto`（`arch:layers` 当场红过）；`payloadHashOf` 用排好键的
  规范化 JSON 算 `sha256:`，调用方拿到的就是同一个判定口径。
- 真机三步全过：
  `deploy-demo` 首次 → 已登记；再来一次同 payload →「重复请求 … 不重放」；
  同 key 换 payload → `EFFECT_CONFLICT`。随后 `accepted` → `completed` 两次 settle 成功。
  磁盘上的回执：`myteam_effects/receipts/deploy-demo.json`，
  `status: completed`、`payloadHash: sha256:295aff…`、`result: {"ok":true}`。
- 单测：同 key 同 hash 不重放 / 同 key 不同 hash 冲突 / requested→accepted→completed / 终态再 settle 被拒。

### 3.22 发布前收尾：图标与文案（2026-12-04）

- `icon.svg` 从虚线占位换成**蓝底双人标记**（36×36，圆角方，主色 #2f5fd0）。
- `locale/zh.json` / `locale/en.json` 的 `meta.description` 都改成「这插件干什么、怎么触发」：
  选「MyTeam 团队」预设 → 建队 / 聘任 / 派活 / 审阅；顶栏「团队」打开看板、运行、知识、记忆、审计。
- 门禁：`npm test` 502 通过，`check-project` 12/12（locale 规则没有异议）。

### 3.23 任务泳道（2026-12-04）

- 任务页三视图：**看板 / 泳道 / 依赖图**（当前视图的主按钮高亮）。
- 泳道：行 = 成员（在册 + 已离开 + 「未指派」），列 = 六个看板列（可开工 / 等依赖 / 进行中 / 待裁决 / 已完成 / 已取消）；
  单元格是任务卡（标题 + zone），点卡进详情；空格子写「—」。
- 数据仍然只有 `board.tasks` 的 `assignee / view / zone`——同一份投影换一种看法，不做第二套状态。
- 第一次截图时「已完成 / 已取消」被挤出可视区（列宽被内容顶宽）：把列改成 `minmax(0,1fr)`、
  单元格 `min-width:0`、标题允许换行，六列才在 1280 里放全。
- 截图 `docs/caption/task-lanes-2026-12-04.png`。

### 3.24 新建任务：生成指令，而不是假提交（2026-12-04）

- 任务页右上「新建任务」打开表单：标题 / 验收标准（一行一条）/ zone / 优先级 / 依赖。
- 「生成指令」把参数拼成一段可复制的话（`请调用 myteam_task_create，参数如下：{…}`），
  「复制指令」写剪贴板；缺标题或没有验收标准时**不生成**，直接在结果区说明缺什么。
- 为什么不做成直接提交：`task.created` 的 actor 按契约是**队长**，面板写不了；
  面板替模型调工具等于绕过"谁做的"这件事。所以这里给的是**指令**，执行仍是队长的一步。
- 真机把面板生成的那段原样发给队长：`任务已建：task-1-32237a5c`——生成的参数是真的能用。
- 截图 `docs/caption/task-new-form-2026-12-04.png`。

### 3.25 新建团队 / 聘成员表单（生成指令，2026-12-04）

- 团队页顶部「新建团队」、每张团队卡上「聘成员」，都复用同一个 `InstructionCard`：
  填字段 → 生成可复制的工具调用 → 复制；缺必填项时只在结果区说缺什么，不生成半截参数。
- 建队要 name + goal（没目标不让生成——团队得知道自己为什么存在）。
- 聘成员默认带上这张卡的 `teamId`；zone 子集按逗号拆成数组，实例名 / memberId 可空。
  提示里写清"写集不能与在册成员重叠，必要时带 zoneSubset"——这条错误真实存在（`MEMBER_WRITESET_CONFLICT`）。
- 真机把面板生成的聘成员指令原样发给队长：
  `成员已聘任：member-2-fae827bc（会话 session-1-7e87d4ca）`。
- 截图 `docs/caption/team-appoint-form-2026-12-04.png`。

### 3.26 定义页（2026-12-04）

- 左侧栏多一个「定义」：读的全是**文件**（D18）——`project.json` 的 zone 映射、`roles/*.json` 的人设 / 工具面 /
  写集 / 内容 hash。不拿投影里的东西冒充定义。
- 快照新增 `roles`（id / 名称 / 职责 / allow / deny / 写集 / scope / hash）与 `project.zones`（完整映射）。
- 踩到一个真坑：`index.js` 里原本就有 `zones: Object.keys(raw.zones?.zones ?? {})`，我又插了一行
  `zones: raw.zones`——重复键后者覆盖前者，页面上看到的是「没有读到 zones」。
  改成只留完整映射后，7 个 zone（frontend / docs / extra / logs / logs2 / smoke / hindsight）连 glob 一起显示。
  这条说明**面板的"读不到"必须能看出是数据问题还是接错**，否则会误以为是项目没定义。
- 定义页同时显示角色 `hash sha256:1c7…`——在岗成员用的是不是当初那个角色，可以从这里对。
- 截图 `docs/caption/definitions-page-2026-12-04.png`。

### 3.27 撤销尝试（task.revoked）与裁决面板（2026-12-04）

**先遇到问题，再补的能力**：真机上试给新成员派活，投递失败（`subagent "session-…" is unavailable`），
但 `task.assigned` 已经把 attempt 建出来了。于是：

- `myteam_task_cancel` 拒绝（有活跃 Attempt）；
- `myteam_release` 拒绝（`MEMBER_BUSY`）；
- `myteam_interrupt` 只**停会话**，不关 attempt——人只能干看着。

这就是契约 #15 `task.revoked` 的用处，而它此前只有事件与 reducer，没有工具。

- 新工具 `myteam_task_revoke`（第 28 个队长工具）：找 live attempt → 读成员会话 seq 当 `toSeq` →
  写 `task.revoked`；任务回 `planned`、attempt 记 `outcome='revoked'`。
- 真机：`已撤销尝试：t-verdict-demo3（任务退回可开工）` → 紧接着 `任务已取消`。
  这条链路之前是断的，现在通了。
- 单测：`revoke closes the live attempt, so the task can be cancelled or reassigned`
  （先证明没 revoke 时 cancel 被挡 → revoke → planned/assignee=null/outcome=revoked → cancel 成功）。

**裁决面板**：任务详情在 `status === 'gate'` 时多一块「裁决」——attemptId（预填最后一次）、
结论（pass / fail / blocked）、理由（必填），生成 `myteam_review` 指令。

> **没验到什么**：这一屏**没有截到真机图**。原因是本轮沙盒里成员投递一直失败
> （`subagent unavailable`），造不出 gate 状态；代码编译、接线、逻辑都过了，但"看到它长什么样"这件事没做到。
> 下轮先修投递（或用手上还活着的成员会话），再补这张图。**没图就不算完全验过。**

### 3.28 投递失败不再留一个卡住的 attempt（2026-12-04）

- 宿主报错原文：`subagent "session-…" is unavailable`（`SubagentError` + `NOT_RESUMABLE`）。
  查了 asar：它来自 `observeContinuation` / 重建 activation 失败——**会话还在，但 subagent activation 不可继续**。
  这不是我们这一层能修的（spawn provider 的 `prepareContinuable` 是空的，台账 §2.2 记过）。
- 我们能改的是**失败后果**：以前 `task.assigned` 写完后送不到，只回一句"没送到"、状态停在 `running`，
  于是 cancel / release 全被 `MEMBER_BUSY` 挡住（第 19 轮就卡在这）。
- 现在：投递失败 → `refresh` → `revokeTask` 回滚那一次 attempt → 返回 `DELIVERY_FAILED`。
  任务回到 `planned`，不需要人工 revoke，修好投递即可重派。
  这是**失败回滚**（第二条事件），不是第二个业务动作；错误码表里写清了它的语义与出口。
- 真机：`task "t-deliver-demo" was assigned then revoked: … subagent … is unavailable. The task is back to planned
  and nothing is stuck; fix delivery, then assign again.` 队长随后报告状态 = `planned`。
- 单测：新一条「送不到就回滚」；旧的「送不到但 ok:true」按新语义改写（那条旧断言正是这次要删掉的行为）。
- 仍未解决：**投递本身**。要让派活真能送到，需要成员会话在激活期间一直可继续——
  这属于宿主能力，不在本仓库范围内。

### 3.29 裁决面板的真机图（2026-12-04，用 fixture 造的 gate）

**怎么造出 gate 的（必须说清楚）**：成员投递仍不可用（见 §3.28），没有成员能交卷。
这一轮的 gate 状态是**直接往沙盒事件目录落了两条事件**（`task__t-gate-fixture__2/3.json`：
`task.assigned` + `task.submitted`），然后重启沙盒折出来。
`task.created` 是队长真调的，**只有那两条是为了看 UI 落的 fixture**；它们不进仓库，只在
`tmp/sandboxes/dev` 里。这么做的理由：不落这两条，这一屏就永远只能"代码写了但没看过"。

- 截图 1 `docs/caption/verdict-panel-2026-12-04.png`：任务在门禁，「裁决」块 = attemptId（预填）
  + 结论（pass / fail / blocked）+ 理由（必填）→「生成裁决指令」。
- 面板生成的指令原样发给队长 → **`已裁决：pass`**（真机接受了这条指令，说明参数是对的）。
- 截图 2 `docs/caption/verdict-after-review-2026-12-04.png`：「裁决 1 条 · pass」出现在上面，
  表单仍在（pass 之后任务还停在门禁，要再 complete）。
- 结论：**这一屏从"没验过"升级为"验过（gate 状态由 fixture 提供）"**。
  没验到的仍然只有一件事：**真实的成员交卷路径**。

### 3.30 单角色详情页（2026-12-04）

- 定义页的角色卡可以点进去：人设全文 / 工具面（allow、deny 分列）/ 写集与读集（`*` 显示为「读 全部」）/
  Skills / 完整 `contentHash` / 当前有几名在岗成员 / 最近改动（有 history 才显示）。
- 快照的 `roles` 顺手补了 `instructions`、`readZones`、`skills`、`history`（最近 3 条）——
  仍然是**从角色文件读**，不是投影。
- 真机：`code-front` 显示「5 名在岗成员」、`读 全部`、deny「未声明」——这些字段缺失时写"未声明"，
  不拿示例内容填空。
- 盘点表同步：已实现 20 → **22**（`p-verdict`、`p-role` 移入），可做未做 5 → **3**。
- 截图 `docs/caption/role-detail-2026-12-04.png`。

### 3.31 依赖编辑：一个工具 + 点两个节点（2026-12-04）

- **先补了一个缺口**：契约 #12/#13（`task.dep.added` / `removed`）和用例层 `addDependency` / `removeDependency`
  一直都有，但**没有工具**——所以"改依赖"在模型那边根本做不到。新工具 `myteam_task_dep`（第 29 个队长工具）：
  `{taskId, dep, action: add|remove}`；加依赖走全项目防环（`DEPENDENCY_CYCLE`），重复加**不写第二条事件**（返回 `changed:false`）。
- 面板：依赖图多一个「连线」按钮。进入后**点两个节点**——第二个依赖第一个——生成 `myteam_task_dep` 指令；
  选中的节点有蓝色描边；再点同一个节点取消。
- **偏离设计稿的地方要说清楚**：设计稿 `p-drag` 是"把卡片拖到另一张卡片上"。这里做成**点击式连线**，
  理由：SVG 里的拖拽要在 `pointermove` 上自己算命中与重画，动的是视图不是数据；而这一步的价值在于
  "能改依赖"，点击式已经做到，且**不会误触发**。要真拖拽可以后面加，但那是一次交互层重写。
- 真机：点 `t-deliver-demo` 再点 `t-gate-fixture` → 生成指令 → 发给队长 → `依赖已加上：t-gate-fixture → t-deliver-demo`。
- 单测：加 / 幂等（`changed:false`）/ 防环 `DEPENDENCY_CYCLE` / 移除。
- 截图 `docs/caption/graph-link-2026-12-04.png`。

### 3.32 召唤成员 = 聘任表单（2026-12-04）

- 设计稿 `p-summon` 是"召一个成员进来"：选角色（来自角色库、只读）、看容量与深度、确认。
  这在本仓库就是 `myteam_appoint`——面板上已经有表单，缺的是**选角色的方式**：原来只有一个 `roleId` 输入框，
  得自己记住 id。
- 现在：角色以**单选列表**出现（名称 + hash 前 8 位 + 写集 + 工具），点一下带出 `roleId`；
  标题行同时写「本队目前在册 N 名，深度上限 2」。选完仍可手改 id——列表是帮记的，不是唯一入口。
- **和设计稿的差别**：设计稿写「名额 6 / 8」，模型里**没有成员数量上限**（只有 depth ≤ 2 限制了分身层级）。
  所以这里只显示"在册 N 名"，不编一个分母——没有的约束不画出来。
- 真机：点 `code-front` → 生成 `myteam_appoint {teamId, roleId:"code-front"}`（zone 由表单另填）。
- 截图 `docs/caption/summon-role-picker-2026-12-04.png`。盘点表 24 已实现 / 1 可做未做。

### 3.33 设置页（只读）与写入提案（2026-12-04）

- 左侧栏多一个「设置」：项目字段（projectId / name / schemaVersion / zones / 角色数）、
  存储域名（`myteam_events` / `myteam_memory` / `myteam_effects` / 宿主侧会话缓存）、
  以及"怎么改项目设置"的三步说明 + 可复制的 `project.json` 骨架。
- **写入端故意留空**。`project.json` 是定义文件（D18），"人类直接改"和"写一条 `project.updated` 事件"
  各有代价，写成提案：[docs/contracts/03-提案-项目设置写入.md](../contracts/03-提案-项目设置写入.md)。
  我的建议是先做 C（人类命令改文件 + 审计留痕），不做 B（新事件），因为 B 会让文件与事件互为副本。
- 快照 `project` 补了 `schemaVersion`。
- 真机：设置页显示 `dev / dev 验证项目 / schemaVersion 1 / 7 个 zone / 1 个角色定义`。
- 截图 `docs/caption/settings-page-2026-12-04.png`。盘点表 **25 已实现 / 0 可做未做**。

### 3.34 项目设置写入：采纳提案 C（2026-12-04）

- 用户拍板「按照建议来」→ 实现提案 C：`/myteam_project_update` 人类命令，**不写事件**。
- 命令校验 zone 名（`a-z0-9-`）、glob 非空、删不存在的 zone 拒绝、空改动拒绝；
  写 `project.json` 走 `DefinitionStore.write`（内部 `writeJsonAtomic`），`zones.revision + 1`。
- 读不到 `project.json` 时提示先 `myteam_init`，**不新建文件**。
- 面板：设置页加了 zone 名 + glob 两个输入与「添加 / 删除」；快照 `stamp` 现在含 `zones.revision`，
  所以写完后面板自己刷新——否则改了文件页面还是旧的（和 §3.6 的修法同一个道理）。
- 真机：加 `logs3` → zones 列表出现 `logs3`、消息「项目设置已更新：+logs3（project.json 已原子写入，zones.revision + 1）」；
  删 `logs3` → 列表恢复原样。
- 单测：`test/project-update-command.test.js` 5 条。

- **偶发失败（未定位）**：`npm test` 本轮 12 次运行里出现过 2 次 `fail 1`，之后连续 6 次全绿，未能复现；
  `--test-reporter=tap` 连跑 5 次也全绿。与本轮改动无直接关联的线索：同一台机器上曾出现
  `windows-acl workspace grant failed (Win32 5)`（文件权限瞬断）。这条记在这里，不假装它不存在。

### 3.35 任务归档（task.archived，2026-12-04）

- 用户拍板「按照建议来」后补的第一件契约级缺口：`task.archived`（目录 #34）。
- 口径：**不改 status**，只回填 `archivedAt`——归档是"从默认看板收起来"，不是"撤销完成"。
  如果改成第六种状态，所有判 `status === 'done'` 的地方（Run 完成条件、依赖就绪）都要跟着改，
  而"归档"根本不该影响这些判断。
- 前置：只有 `done` 且未归档的任务能归档（`INVALID_TRANSITION`）；重复归档也拒。
- 工具 `myteam_task_archive`（第 30 个队长工具）；面板看板多一个「显示归档（N）」开关，
  归档卡带「已归档」标签。
- 真机：`task-4-8ec07cff` → `任务已归档 …（状态仍是 done，只是默认看板不列它）`；
  默认看板「已完成 1」，开关显示「显示归档（1）」，打开后回到 2 且卡片有「已归档」。
- 单测：app 层一条（done 可归档 / 重复拒 / 非 done 拒 / 拒绝不写事件）；工具数与名字表同步到 30。
- 截图 `docs/caption/task-archived-hidden-2026-12-04.png`、`task-archived-2026-12-04.png`。
  盘点表 **26 已实现 / 0 可做未做 / 13 缺契约**。

### 3.36 发布走 Effect（2026-12-04）

- 按提案 04 的 R1：发布是**外部副作用**，不新增事件。已完成任务详情多了「发布」卡：
  填版本 → 生成 `myteam_effect_request` 指令；外部动作做完用 `myteam_effect_settle` 收口。
- **踩到一个真坑**：requestKey 是存储表的键，只允许 `[A-Za-z0-9_-]`。最早的
  `release:task-…:v0.1.0` 被宿主拒绝（键不合法，日志里只有一段正则），改成
  `release_task-4-8ec07cff_v0_1_0` 才通过。这条写进了提案 04 的实现记录。
- 真机：request → accepted → completed；**再发同一份请求**返回
  「重复请求…返回第一次回执，不重放」——幂等这一条是页面文案承诺的，验过才敢写。
- 与设计稿的差别：设计稿画在团队视图，这里挂在任务详情——发布的对象是任务成果；
  发布**不改变任务状态**（done 还是 done）。
- 截图 `docs/caption/task-release-2026-12-04.png`。盘点表 **27 已实现 / 0 可做未做 / 12 缺契约**。

### 3.37 迁移只做检查（2026-12-04）

- `/myteam_migrate`（提案 M1 的只读一半）：数事件、按 `schemaVersion` 分组、逐条跑 `upcastEvent`，
  报告读不出来的条目；`dryRun:false` 明确拒绝并点名两个前置（无升级步骤 / 无备份）。**不写任何文件**。
- **踩坑**：`runtime.recentEvents()` 返回的是 `{ok, value}` 且只含审计用的五个字段，不含 `schemaVersion`；
  第一次当成数组遍历，宿主报 `gateway/internal`。补了 `runtime.rawEvents(limit)`（不裁字段）才通。
- 真机：`事件总数 68 条（v1: 68 条）… 没有需要迁移的内容`。
- 单测 5 条（含"坏参数先拒、一次都不读"）。
- 截图 `docs/caption/migrate-check-2026-12-04.png`。盘点表 **28 已实现 / 0 可做未做 / 11 缺契约**。

### 3.38 回执列表：发布不是发完就没影（2026-12-04）

- 上一轮做完发布卡之后有个缺口：**面板看不到回执**。发布的时候队长拿到「已登记 / 已收口」，
  但人再打开面板就什么也看不到了——这等于"发布过没有"只能靠回忆。
- 补法：`EffectReceipts.list(limit)`（`keys()` 排序后逐条 `get`，`.tmp` 宽挡掉；读不到 key 列表就报 `STORE_READ_FAILED`），
  面板快照多一个 `effects` 段，设置页「副作用回执」列出 `requestKey` + 状态（最多 50 条，按 key 排序后倒着显示）。
- 真机：`release_task-4-8ec07cff_v0_1_0 completed / probe-request requested / deploy-demo completed`。
- 为什么不做"按任务过滤发布记录"：回执表只存 `payloadHash`，不存 payload，无法反查任务；
  要按任务列就得把 payload 存进去（等于第二份真源）。所以这里只列 key——key 里已经带了任务号。
- 单测：适配器 list 一条（排序 + 收口后的状态）、面板 effects 段两条（正常 / 读失败）。
- 截图 `docs/caption/effects-receipts-2026-12-04.png`。

### 3.39 全局层第一刀：全局角色库（2026-12-04）

- 用户说「继续完善功能」→ 开全局层，但只做**已有模型**的那一块：角色。蓝图 / 工作流没有模型，先不动。
- 位置：`<DSH_HOME or ~/.dsh>/myteam/global/roles/<id>.json`；**文件，不是事件域**（D18）。
  复用项目角色同一套 `RoleRepository` + `DefinitionStore`，所以校验 / hash / 原子写完全一致。
- 发布：`/myteam_role_publish {"roleId":"…"}`（人类命令）→ `scope: global`、`version: 1`、`history: []`、重算 hash。
  同 id 同内容 → 「已经发布过」且**不重写文件**；同 id 不同内容 → 拒绝（全局角色会被别的项目引用，不能静默覆盖）。
- 面板：左侧栏「全局」页，卡片与定义页共用 `roleView()`；空库给发布说明 + 可复制命令。
- **真机踩坑**：`RoleRepository.write()` 先 `validateRole()` 再盖 hash，而校验要求 `meta.contentHash`
  已经是 `sha256:<hex>` → 漏这行时宿主回 `写全局角色失败：meta.contentHash must be a sha256:<hex> string`。
  第一版单测用**假仓库**，直接放过了这条；改成「真 role-store + 假文件层」后立刻红了。
  教训：替身只该替 IO，不该替校验。
- 真机：发布成功 → 再发得到「已经发布过」→ 面板「1 个全局角色」。截图 `docs/caption/global-roles-2026-12-04.png`。
- 盘点表 **30 已实现 / 0 可做未做 / 9 缺契约**（剩 `g-role-edit`、`g-overview`、蓝图 3、工作流 3、`g-publish` 另一半）。

### 3.40 编辑全局角色，以及"改了文件面板不刷新"（2026-12-04）

- `/myteam_global_role_update`（人类命令）：走与项目角色同一套 `updateRole`——只改给了的字段、
  没变不写文件不涨版本、变了 `version + 1` 并留一条历史（`actor: human`，`summary` 必填）。
- 面板：全局角色卡「编辑」→ 内联表单（名字 / 职责 / 工具 / 写集 / 人设 / 摘要）→ 保存。走同一条人类命令。
- **真机踩坑**：编辑成功后文件已是 v2、新 hash，**面板仍显示旧职责**。原因：客户端只按 `stamp` 判断重渲染，
  而 `stamp` 里没有全局库——新快照被当成"没变化"丢掉。修法：`stamp` 加入全局角色的 `id + contentHash`。
  教训与 `zones.revision` 同源：**文件型真源必须进指纹**。
- 真机：改职责 → `已更新全局角色：code-front → version 2`；文件里 history 有 `{revision:2, actor:human, summary:改职责验证}`；
  再存同样内容 → `没有变化…没有写文件，也没有涨版本`。
- 截图 `docs/caption/global-role-edit-2026-12-04.png`。盘点表 **31 已实现 / 0 可做未做 / 8 缺契约**。

### 3.41 蓝图与工作流：先写契约，不动代码（2026-12-04）

- 用户说「蓝图契约 继续」→ 本轮只交付契约：[06-蓝图与工作流.md](../contracts/06-蓝图与工作流.md)。
- 契约定了三件事：**存哪**（`<DSH_HOME>/myteam/global/{blueprints,workflows}/*.json`，文件是真源）、
  **长什么样**（蓝图 = 队形 + defaults + workflowId，只存引用；工作流 = goal + gates + taskTemplates + deps 防环）、
  **边界**（改定义不影响已建的队 / 已建的 Run；`plugin` 来源只读；实例化不新增工具）。
- 顺手把契约 05 的坑写成了纪律：**写入前先算 contentHash**（`validateRole` 先跑的事实）。
- 三个待拍板问题：Q1 蓝图是否"一键建队"（建议先不要）、Q2 `count>1` 的标题后缀（建议 `#1/#2`）、
  Q3 `operations.jsonl` 是否必须（建议要，但只做旁证）。
- 没写实现：这一层设计错了后面 6 屏都要返工，先让契约被看一遍。

### 3.42 蓝图 / 工作流的只读四屏（2026-12-04）

- 按契约 06 第一步做只读：domain 两个校验器（蓝图 / 工作流，工作流 deps 复用 `dag`）、
  app 一个共用文件仓库 `definition-repository.js`、面板「全局」页拆成 角色 / 蓝图 / 工作流 三个页签。
- **`write` 的顺序是刻意的**：先算 `contentHash` 再 `validate`——角色仓库是反过来的，那个坑已经吃过一次。
- **真机踩坑**：故意放一个 `roster: []` 的坏文件，蓝图页**没有报错**。原因：坏文件不在 map 里，
  `stamp` 不变，客户端把新快照（带 error）当"没变化"丢了。修法：三个 error 字符串也进 `stamp`。
  这已经是同一类问题的第二次（上一次是全局角色改了文件不刷新）——**指纹要覆盖"一切可观察的变化"，包括错误**。
- 真机：`读不到蓝图库：blueprints/broken.json is not a valid blueprint definition: a blueprint needs at least one roster slot`；
  删掉坏文件刷新 → 提示消失。
- 单测 9 条（domain 5 + 仓库 4）。截图 `docs/caption/global-blueprints-2026-12-04.png`、`global-workflows-2026-12-04.png`。
- 盘点表 **35 已实现 / 0 可做未做 / 4 缺契约**：`g-blueprint-edit`、`g-workflow-edit`、`g-overview`、`g-publish` 另一半。

### 3.43 蓝图 / 工作流的编辑（2026-12-04）

- 两个命令共用一个实现 `global-definition-save-command.js`：`/myteam_blueprint_save` / `/myteam_workflow_save`。
  语义与全局角色编辑同构：不存在就建、存在就只改给了的字段、没变不写、变了涨版本留历史、`summary` 必填，
  并且**读不出来的文件不会被顺手覆盖**。
- domain 加了 `updateBlueprint` / `updateWorkflow`（纯函数），仓库 `write` 继续"先算 hash 再校验"。
- 面板：卡片「编辑」+ 页签「新建」。工作流模板用 JSON 文本域；回填用**全文 `templateDefs`**——
  用摘要回填会把 `gates` 与 `acceptance` 弄丢，那是"看得到却存坏"的一种。
- 真机：改蓝图 → `version 4` + `history[1] = 改用途验证`；工作流原样保存 → `没有变化…没有写文件`；
  摘要留空 → 拒绝；门禁写错 → `unknown gate`（校验在写之前，所以**没有落半截**）。
- 单测 4 条。截图 `docs/caption/global-blueprint-edit-2026-12-04.png`、`global-workflow-edit-2026-12-04.png`。
- 盘点表 **37 已实现 / 0 可做未做 / 2 缺契约**：`g-overview`、`g-publish` 的另一半。

### 3.44 复制到项目 / 下架（g-publish 的一半，2026-12-04）

- `/myteam_global_copy`（to: project / user）与 `/myteam_global_archive`：都只动文件，不写事件。
- 复制到项目 → 写进项目根的 `blueprints/` / `workflows/` / `roles/`，`version 1`、`history []`；
  角色 `scope` 改 project。副本要再发布一次才更新。
- 下架只回填 `meta.archivedAt`，**不涨版本、不改 hash**；列表不显示，按 id 仍读得到。
- 项目定义页**不**过滤归档角色：成员卡要靠它显示人设，藏起来只会多出"未读到"。
- **真机踩的两个坑**：
  1. `Cannot access 'rootOf' before initialization` —— 新命令的构造块被插到了 `rootOf` 声明之前；
     把整块挪到 `rootOf` 之后才对（apply 阶段顺序就是这样，单测看不到）。
  2. 「复制到项目」成功后**没有提示**：`actionMessage` 只接到了角色页签，蓝图 / 工作流页签漏了渲染节点。
     补上节点后才显示 `已复制到项目：…（version 1，副本要再发布一次才更新）`。
- 单测 4 条。截图 `docs/caption/global-copy-2026-12-04.png`、`global-archive-2026-12-04.png`。
- 盘点表 **38 已实现 / 0 可做未做 / 1 缺契约**（`g-overview`），外加 `g-publish` 的反向发布未做。

### 3.45 项目 / 全局的作用域摆到明面上；g-overview 删除（2026-12-04）

- 用户问："现在有没有看当前项目的能力？有没有看全局角色 / 蓝图 / 工作流的能力？两者必须分开；
  有的话这一屏可以删。" 答案都是**有**，本轮把它们**指出来**：
  - 「定义」页顶部加 `范围：当前项目` + **项目根**（快照 `project.root`，来自 `rootOf(session)`）；
  - 「全局」页页签行加 `全局库` 标记，并显示 `<DSH_HOME>/myteam/global`。
- 真机对照（同一块面板）：定义页 `范围：当前项目` + `…\tmp\sandboxes\dev\workspace`；
  全局页 `全局库 | 角色 1 | 蓝图 0 | 工作流 1 | …\tmp\sandboxes\dev\home\myteam\global`。
  两个根不同，数据来源不同（事件域 + 项目定义文件 vs 全局定义文件）。
- **`g-overview` 删除**（用户决定）：它要的"跨项目总览"在只有当前会话根的前提下只能画假图；
  当前项目与全局库两处视图已经覆盖它想回答的问题。盘点表 39 → 38 屏有效，**38 已实现 / 0 可做未做 / 0 缺契约**。
- 截图 `docs/caption/scope-project-2026-12-04.png`、`docs/caption/scope-global-2026-12-04.png`。

### 3.46 全局 / 项目彻底分成两个视图（2026-12-04）

- 用户要求：**全局屏幕 = 左侧栏「MyTeam」；项目级 = 会话里「轨迹」旁边的一个「团队视图」页签**；
  项目视图只对**用 MyTeam 预设启动的会话**开放，其它会话不给看（也不自动初始化项目）。
- 落实：
  - 左侧栏 `myteam` 面板 → `scope: global`（全局角色 / 蓝图 / 工作流，显示 `<DSH_HOME>/myteam/global`）；
  - `conversation.view` 槽位注册页签 `团队视图`（order 20，排在 对话/轨迹 之后）→ 项目面板；
  - 去掉会话顶栏的「团队」「全局库」两个按钮（混视图的根源）；
  - `main` 槽位注册两个 key：`myteam`（全局）与 `myteam-project`（项目页签用）。
- 预设门禁：Host 从 **`session.header.agentPreset`**（真机确认的字段）读出预设，快照带 `session.preset / isMyTeam`；
  不是 `myteam` 的会话，项目页签显示「团队视图不可用（预设：standard）」并且**一个字节都不读、不初始化**。
- 自动初始化：预设是 myteam 且工作区没有 `project.json` 时，面板第一屏读数据时用 `openProject` 建一份（zones 空）。
  **没验到**：沙盒里现有会话的 `agentPreset` 全是 `standard`（面板里的演示数据其实来自这些会话），
  没有 myteam 预设的会话可点，所以"正例（myteam 能看）"与"自动初始化真的落了文件"这两条**未在真机确认**。
- 真机确认的两条：
  1. 左侧栏「MyTeam」→ 全局面板（角色 1 / 蓝图 0 / 工作流 1，路径是 `…/home/myteam/global`）；
  2. `standard` 会话 → 「团队视图」页签 → 「团队视图不可用（预设：standard）…不读当前项目，也不会自动初始化项目」。
- 顺带发现并修掉：`useSession` 是**带 selector 的 hook**（`useSession(selector)`），直接调用会 `selector is not a function` 并让整个槽位崩；
  面板绑会话 id 的顺序改成：页签给的 `sessionId` → 模块缓存 → `useSessions` 里的第一项。

### 3.47 UI 布局收口（m6-ui-layout，2026-12-04）

- 用户验收：「这个 UI 基本上没什么问题了。这两个分开了……可以打一个『UI 布局完成』的标签」。
- 打 tag **`m6-ui-layout`**（注解 tag），点在本轮收口提交上。它代表的口径：
  - **布局定稿**：全局 = 左侧栏 MyTeam；项目 = 会话「对话 / 轨迹」后的「团队视图」页签；顶栏两个混合按钮已删。
  - 39 屏设计稿 → 38 屏有效（`g-overview` 删除），38/38 已实现（见 `screen-inventory-2026-12-04.md`）。
  - 面板十一个页签、蓝图 / 工作流库、全局角色编辑、复制 / 下架、设置页、裁决面板等都已接上。
- **tag 不代表可以发布**：`v0.1.0` 仍未打、未推；`g-publish` 的反向发布（项目→全局）未做；
  项目视图的**正例**（MyTeam 预设会话能看 + 自动初始化）在沙盒里没验到（现有会话全是 `standard`）。

### 3.48 会话级自动初始化（2026-12-04）

- 用户补充：**用 MyTeam 模式打开会话的那一刻就该把项目建起来**，不等面板点开；不是 MyTeam 的会话"不给看"
  （无论项目初始化没初始化）。
- 实现：`src/app/project-bootstrap.js`（纯编排，注入 presetOf / rootOf / definitionsFor / openProject，4+1 条单测），
  `index.js` 在 `agent/created` 里只对**根 agent**（depth 0、且不是 pendingMembers 里的成员）触发；
  面板打开时的自动初始化仍然保留（同一条规则，幂等）。
- 三条边界：预设不是 myteam → 不写；已有 `project.json` → 不碰；拿不到工作目录 / 定义存储 → 不写、只报原因。
  **异常一律吞掉并报原因**——自动初始化失败不能让插件加载失败。
- **真机踩到并修掉一个 fatal**：`definitions.read()` 在文件不存在时**抛 ENOENT**（不是返回 null）。
  第一次接线后沙盒启动直接 `dsh: fatal load failure: ENOENT … noval-studio\project.json`。
  修法：显式吃 ENOENT 当"不存在"，其它读失败如实报；并补了一条钉住这个行为的单测。
- 真机证据（正例）：沙盒启动后 `E:\Workplace\App\noval-studio\project.json` **被自动创建**：
  `{ "projectId": "noval-studio", "zones": { "zones": {}, "revision": 1 }, "schemaVersion": 1 }`——
  说明存在一个 MyTeam 预设的会话，且会话级 hook 真的跑了、真的写了。
  （副作用说明：它写的是真实工作区 `E:\Workplace\App\noval-studio`，这正是这个功能要做的。）
- 反例（真机）：`standard` 预设的会话里没有 `/myteam_panel`，页签现在显示
  「团队视图不可用（预设：非 MyTeam（命令未注册））」，不再弹"命令未解析"的原始错误。
  截图 `docs/caption/team-view-denied-standard-2026-12-04.png`。
- 单测：bootstrap 5 条。总数 **548 pass / 0 fail**；`check-project` 12 pass。

### 3.49 正例也验到了：MyTeam 会话 + 自动初始化 + 项目视图（2026-12-04）

- 上一轮说"项目视图正例没验到"，这一轮补上了，而且是**同一条会话同时证明两件事**：
  1. 侧栏把 `noval-studio` 工作区展开后有两个会话：`了解本项目基本情况`、`查看项目并提出方案`；
     前者会话头是 **MyTeam 团队**（`header.agentPreset = myteam`）；
  2. `E:\Workplace\App\noval-studio\project.json` 的 **CreationTime = 2026-12-04 23:00:55**，
     正是沙盒启动的时间——**自动初始化真的在会话级写了文件**（这个工作区之前没有 project.json）；
  3. 点「团队视图」页签 → 项目面板正常加载：`2 个团队 / 5 名成员 / 11 个任务 / 2 个 Run / 1 条知识`，`rev 68`。
  截图 `docs/caption/team-view-positive-2026-12-04.png`。
- 反例同一轮也验了：`standard` 会话（`验证子代理派活流程`）页签显示「团队视图不可用（命令未注册）」。
- 补了一条单测钉住"快照把 session 带出去"（`session.preset / isMyTeam`，没给就是 null），
  总数 **549 pass / 0 fail**。
- 找到 MyTeam 会话的办法记一下（下次别又翻 64 个缓存文件）：侧栏工作区标题要展开（`span.wnFoaW_projectText`），
  会话名在 `span.wnFoaW_title`；会话头 chip 就写着「MyTeam 团队 / 标准模式」。

### 3.50 角色改成卡片（2026-12-04）

- 用户：「团队里每个角色改成卡片的形式。现在一个角色占一行，看起来很奇怪。」
- 改了两处角色列表（同一套卡片样式）：
  1. **定义页**（项目级 `roles/*.json`）：卡片 = 名字 + id + 两行职责 + chips（工具 N / 写集 N / 在岗 N / scope）
     + 页脚（hash 前 13 位 + 查看 ›）；整卡可点进详情。
  2. **全局页 · 角色页签**：同样的卡片，页脚放「编辑 / 复制到项目 / 下架」；编辑时卡片 `grid-column: 1 / -1` 展开，
     表单还在卡片里（不自造第二个详情页）。
- CSS：`.mt-role-chips / .mt-role-card / .mt-role-cards`（`repeat(auto-fill,minmax(250px,1fr))`），
  职责两行 `-webkit-line-clamp:2`，页脚 `margin-top:auto` 让同排卡片底部对齐。
- 真机：noval-studio 项目里复制了 `code-front` 之后，定义页卡片显示
  `工具 2 / 写集 1 / 在岗 2 / project`，hash `sha256:e1b222…`，`查看 ›`；全局页卡片按钮 `编辑 / 复制到项目 / 下架` 都在。
- 截图 `docs/caption/role-cards-project-2026-12-04.png`、`docs/caption/role-cards-global-2026-12-04.png`。
- 顺手补上：全局角色卡的「复制到项目 / 下架」原本没接进卡片（只有编辑），这次随页脚一起接回。
- 单测 549 pass（这一轮只动客户端渲染，没有新增用例）。

### 3.51 内置三人群（basic-squad）落地（2026-12-04）

- 用户拍板：内部团队就三个人（需求 / 工程师 / 审查者），要"开箱即用、最基本规范"，不是分岗位。
- 随包发 5 个定义文件到 `builtin/`，启动时由 `seedBuiltinDefinitions` 种进 `<DSH_HOME>/myteam/global`：
  缺失才种、内置的才升级、用户的同名定义绝不覆盖（冲突记一条 warn）。
- 只读：`meta.builtin: true` 的定义，编辑 / 下架命令都拒绝；面板标「内置」，隐藏编辑与下架，只留「复制到项目」；
  复制出来的副本 `builtin: false`。
- 默认 zone 改为 `product` / `app` / `tests`（新建项目时写），三个内置角色正好两两不交、可以同时聘任。
- 真机：全局库 4 角色（3 内置 + 1 旧自定义）/ 1 蓝图 / 2 工作流；内置卡只显示「复制到项目」。
- **没验到**：用三人群真机跑"聘任 → 派活 → 审查 → 完成"整轮（沙盒项目缺 zone；新项目要新会话才带默认 zone）。
- 单测 556 pass（seeding 4 + 只读守卫 3）。

### 3.52 内置三人群第一次真机聘任：能聘，派活被宿主挡住（2026-12-04）

- 先把 `noval-studio/project.json` 的三个 zone 加上（`/myteam_project_update` 一次加 product / app / tests，
  `zones.revision 1 → 2`），再让队长：建队 → 聘 product / engineer / reviewer。
- **聘任成功**（真机原文）：
  - `team-1-0c993348`
  - `member-3-55094af3（session-2-64ffde65）` ← product
  - `member-5-60197d55（session-4-e3aa1f43）` ← engineer
  - `member-7-548d7ac4（session-6-9c92d68c）` ← reviewer
- 但**第一次聘任失败过**：`roles/product.json does not exist`。原因：`myteam_appoint` 只读**项目**角色库；
  内置角色只种在**全局库**。契约 02 / 04（TM1）写的是"项目 / 全局库都算解析来源"，所以补了回退：
  项目读不到 `NOT_FOUND` → 读全局角色库（只回退一次，`input.role` 直接传下去，避免二次读）。
  单测：`input.role` 时不再碰项目库（用会抛错的仓库证明）。
- **派活被宿主挡住**：`myteam_task_assign` 报子会话不可用（`subagent … is unavailable`，NOT_RESUMABLE），
  `drain` 空、`resume` 也救不回来。队长随后自行 `release` 并重聘了一个 engineer，队里因此多了一条记录。
  这和台账 §3.32「投递能力本身仍是宿主限制」是同一条限制，**不是内置角色的问题**。
- 结论：**builtin 三角色的定义、只读、聘任、zone 解析都通了**；从"派活"开始的那半圈在这个沙盒里跑不动。
  要验完需要能在真机上投递 subagent 的环境（本机 profile 的桌面宿主）。

### 3.53 子代理记录：面板里能看成员会话说了什么（2026-12-04）

- 用户问：「怎么没有子代理列表？往前看不到子代理的内容」。
- 现状：团队页的名册**就是**聘任出来的子代理列表（member → sessionRef）；但成员卡只显示角色，
  没有任何入口看它的会话记录，所以"看不到内容"是真的。
- 新增 `/myteam_member_log {"sessionId","limit?"}`：只读本项目**成员会话**最近 N 条事件。
  - 只放行 `member.sessionRef.id` 里的会话，随便传一个 sessionId 读不了；
  - 事件形状不保证：只取能拿到的文本（text / message.content / JSON 截断），拿不到就留事件类型，不编；
  - 会话没加载（`sessions.get` 为空）时明确说"没加载"，不假装"空记录"。
- 成员详情（名册点进去）加了「看子代理记录」按钮：展开后显示最近 40 条，只读。
- **没验到**：沙盒里点开的会话 `resume failed`（会话状态坏了，面板整块读不到），所以这一轮**没有真机截图**；
  单测 3 条（成功 / 非成员会话拒绝 / 未加载如实说）。总数 560 pass。

### 3.54 子代理记录真机验通（2026-12-05）

- 用**测试项目**（沙盒 `sandbox dsh-myteam/dev`，不是 noval-studio）重新开了一个 MyTeam 会话：
  `myteam_init` → 建 `team-1-11f3ce90` → 补 zone（product / app / tests，revision 3→4）→
  聘出 product `member-5-f4cb5319` / engineer `member-7-fe3f3028` / reviewer `member-9-be43517e`。
- 面板：团队 → 内置队 → 成员「工程师」→「看子代理记录」→ **真读到会话内容**（思考、→ 工具调用、工具结果）。
- 这一轮顺手修了四个真问题：
  1. **preset 新建失败**：`agent-preset/invalid: … openMemoryStore is not a function` ——
     `index.js` 的 `Promise.all` 数组多了一个 import 但解构没加对应项，后面全部错位。已对齐并验证新会话能建。
  2. **角色定义显示「未读到」**：面板只读项目角色库，内置三人群只在全局库 → 新增 `memberRoles`
     （项目优先、全局兜底）只喂成员卡；项目「定义」页仍然只列项目角色（不混全局）。
  3. **卸载的成员会话读不到**：`sessions.get` 为空时先用 `agents.ensureLoaded({host,id})` 恢复（不启动回合）再读；
     `ensureLoaded` 的正确形状是 `{host,id}`（不是裸 id）。
  4. **记录不可读**：`assistant/message` 的 `content` 数组压成「（思考）… / → read / 正文」；
     `tool/call` 显示 `→ name args`、`tool/result` 显示 `← …`；`step/*` 心跳事件过滤掉。
- 截图 `docs/caption/member-log-2026-12-05.png`。单测 562 pass（member-log 5 条）。
- 注意：`tmp/edge-profile` 是跑 CDP 时留下的 Edge 配置，会被 `depends:bare-name` 扫到（里面是浏览器扩展）；
  验证完要删掉或移到仓库外，否则 check 会红。

### 3.55 临时子代理列表（2026-12-05）

- 用户同意把"临时子代理"也列出来（不在名册里的那些）。
- 宿主这边查到的边界（探针实测，已删除探针）：
  - `ctx.subagents.listDescendants(...)` 传 sessionId 返回 `{}`；传 `invocation.agent` 报
    `subagent tree access requires the exact live caller`；`ctx.sessions.list()` 只给**当前加载**的会话，
    header 里没有 `parentSessionId`。**拿不到可靠的父子关系**，所以不编。
  - MyTeam 预设里**没有 `subagent` 工具**（实测让队长调 `subagent` 直接被拒），所以这个预设下的子代理就是聘任出来的成员。
- 实现：快照新增 `subagents` = `sessions.list()` 里**去掉成员与会话队长**、`preset` 为 myteam/null 的会话（最多 20），
  只给"会话 id / cwd / preset"，不声称父子关系；团队页底部新增「子代理」区，每行「看记录」。
- 新命令 `/myteam_agent_log {sessionId}`：读任意已加载会话的最近事件（临时子代理没有成员记录，不能走 member_log 的成员校验），
  格式化与 member_log 共用（思考 / → 工具 / ← 结果，过滤 step 心跳）。
- 真机：团队页出现「子代理 · 0 个在跑 · 没有正在加载的子代理会话。」（当时只有队长会话加载着）；
  截图 `docs/caption/subagents-section-2026-12-05.png`。
- 单测 565 pass（agent_log 2 条 + panel `subagents` 过滤 1 条）。
- **没验到**：真实存在一个临时子代理时的列表与记录（这个预设造不出临时子代理；要验得用标准预设的会话，
  但那时团队视图本身不可用）。

### 3.56 把 subagent 工具放进 MyTeam 预设（2026-12-05）

- 用户要求"加进去"：让队长能临时派子代理，团队页的「子代理」区才有东西可列。
- 改动：`cordis.patch.yml` 的 `myteam` preset 增加插件行
  `- id: tool-subagent / name: "@deepseek-ai/dsh-tool-subagent"`（放在 compaction 之前）。
  服务 `@deepseek-ai/dsh-subagent` 本来就在 profile 里（`maxActiveSubagents: 10 / maxDepth: 3`）。
- 权限面：**只有队长会话**拿到这个工具；成员的 allow 是显式清单（read/glob/grep/write/pwsh 等），
  不包含 subagent，所以成员不会自己再派子代理。
- **没验到**：这个沙盒里「新会话」按钮点了没有反应（当前会话处于 `会话不可用`，新建视图切不过去），
  而旧会话是在改预设之前创建的，拿不到新工具。因此"队长能调 subagent → 团队页列出它 → 看记录"这一条
  **没有真机证据**，只有配置改动 + 预设重启无告警（若插件名解析不了，启动会打 `did not activate`）。
- 门禁：`npm test` 565 pass；`check-project` 12 pass / 0 warn / 0 fail。

### 3.57 成员自派分身（分封制第一刀，2026-12-05）

- 用户口径：**成员自己去派分身做事，不需要队长调度**；一级对一级负责，不跨级、不必事事上报；
  同时明确"队长 → 成员 → 分身"就够，**不能再长**（token 别浪费在沟通上）。
- 这个深度正好等于既有的 K3（分身只有一层），所以 **domain 的层级规则不用改**；改的是"谁有权派"和"怎么给活"。
- 新成员工具 `myteam_clone_self`：
  - 参数 `prompt`（这一单要做什么，必须自包含）+ `zones`（从**自己**写集里切的 zone，K2 严格子集）；
  - 先预留 session id → spawn 会话（把 prompt 作为开场工单）→ 再写 `member.cloned`（`sessionRef` 一起带上）；
  - 事件写不进去就释放刚建的会话，不留"没人认领的子代理"；
  - 分身逐字继承本体角色（K1），不重新挑角色；
  - 分身自己再调这个工具 → `CAPABILITY_ESCALATION`（与领域 K3 同一个码，不另造）。
- 扇出上限：`CLONE_FANOUT_LIMIT = 2`（`app/team-commands.js`）。超过就 `CLONE_FANOUT_LIMIT` 明确拒绝，不排队。
  同一本体的两个分身写集必须**互不重叠**（否则 `WRITE_SET_CONFLICT`）——两条规则一起保证"两个分身不会同改一行"。
- `domain/clone.js` 的 `sessionRef` 从写死 `null` 改成 `spec.sessionRef ?? null`：分身要有会话才能干活。
- 适配器 `agents.spawn` 支持 `spec.prompt`（作为开场工单），不再只有静态 `openingPrompt`。
- 单测：成员自派成功（角色继承 / 写集切片 / 会话绑定）、队长调用被拒（FORBIDDEN）、分身再派被拒（K3）、
  扇出上限第三条被拒。总数 **568 pass**。
- **没验到**：真机里没有可用成员会话跑 `myteam_clone_self`（沙盒会话仍处 `会话不可用`），
  所以"派分身 → 分身真的收到 prompt → 回报"这一段没有真机证据。
- 下一步（P2）：汇报/裁决按 `parentId` 路由，成员只对自己的孩子负责、向上只交 summary；本轮没动路由。

### 3.58 P2：汇报按层级路由（分封制第二步，2026-12-05）

- 用户口径：一级对一级负责，不跨级，也不必事事上报；向上只给趋势。
- 新增成员工具 `myteam_collect_reports`：只读，返回**直属子成员**（自己派的分身）的待处理汇报
  （fromMemberId / kind / taskId / note / createdAt），不改命令状态。
- 队长 `myteam_drain` 默认只消费**直属成员**的汇报：`memberIds = 所有 parentId 为空的成员`；
  显式传 `includeDescendants: true` 才回收孙辈。
- `domain/drain.js` 新增两个纯函数：`directChildReports(projection, memberId)`、
  `filterByReporter(commands, memberIds)`；`task-commands.drain` 接受 `memberIds` 过滤（不传即全量）。
- 踩到的坑：`pendingCommands` 返回的是投影记录，字段在 `record.data` 上；第一版直接读 `command.fromMemberId`，
  结果全部被过滤掉（队长 drain 空转），captain-tools 两条 ACCEPTANCE 立刻红。已按 `data.*` 修正。
- 单测：新增 `test/drain-routing.test.js`（父成员只看直属子成员的汇报；队长默认看不到孙辈；全量才两条）。
  总数 **569 pass**。
- **没验到**：真机（沙盒会话仍不可用），所以"分身汇报 → 父成员 collect → 父成员再给队长一条 summary"只在单测层面成立。

### 3.59 能力与责任边界解耦（2026-12-05）

- 用户口径：角色只随身携带**能力**（人设 / 工具面 / Skills），**读写边界由队长在聘任时设定**；
  这样项目结构调整只改 `project.json` 的 globs，不用动角色文件。
- 落地（兼容老文件的三态）：
  - 角色**不写** `capability.writeZones` → 只带能力；聘任**必须**传 `zoneSubset`，按项目 zone 图解析 + 与在册不重叠；
  - 角色写 `[]`（显式）→ 只读，聘任塞 zone 会报 `INVALID_PAYLOAD`（消息写明 read-only）；
  - 角色写了 zones → 老语义不变（聘任可收窄、不可超出，D25）。
- `createRole`：缺席时**不**给 `capability.writeZones` 键（不再默认成 `[]`），所以 hash 能区分"边界待定"与"只读"；
  `isReadOnlyRole` 只认显式 `[]`。
- 面板：角色卡对"边界待定"显示 `边界待定`，显式空写集显示 `只读`。
- 单测：角色三态（缺席 / `[]` / 有值）、聘任三态（指定 / 缺席拒绝 / 只读拒绝塞 zone）。总数 **571 pass**。
- **没动**：读边界（`readZones`）仍然只是声明，没有守卫——要真做"能读哪里"，需要给 host 的 read 工具加钩子，另起一轮。

### 3.60 读边界也真的拦（2026-12-05）

- 上一条把写边界交给聘任；这条把**读边界**补齐——不然"责任边界"只对写生效。
- 事件：`member.appointed` 的 payload 增加 `readSet: { patterns, wildcard }`（聘任时按 zone 图解析；不传 = `*`）；
  `member.cloned` 逐字继承本体的 `readSet`（读边界不是分身能自己放宽的东西）。
- 投影：Member 带 `readSet`；**老事件没有这个字段 → wildcard:true**（兼容，不会把老成员锁死）。
- 守卫：`domain/guard.js` 新增 `decideRead`；`tool-guard` 增加 `READ_TOOLS = read / glob / grep`，
  写守卫同时读 `checkRead`。`glob` / `grep` 的模式串也拿去匹配（保守：模式不在读集里就拒）。
- 错误码：契约 02 加 `READ_OUT_OF_SCOPE`。
- 工具：`myteam_appoint` 增加可选 `readZones`；面板成员详情显示「读集」（`不限` / N 条 + patterns）。
- 单测：聘任读集三态（默认 wildcard / 指定 docs / 未知 zone 拒绝）、`decideRead` 四种情形。总数 **573 pass**。
- **没验到**真机：守卫在 host 的 read 工具上真的生效没有现场证据（沙盒会话仍不可用）。
- **保守代价**：`grep` 的模式（如 `foo`）会被当路径去匹配读集，可能误拒；先按"宁可收窄"处理，
  若真机里发现合法读取被拒，再改成"只校验 `path` 参数、不校验 pattern"。

### 3.61 清沙盒 + 真机重跑（2026-12-05）

- 沙盒处理：删掉 `tmp/sandboxes/dev/home/{sessions,storages,myteam}`（会话 / 事件域 / 全局库），
  保留 profile；重启后工作区列表为空，选「默认工作区」（沙盒内的 `default-workspace`）。
- **发现**：一旦把 `@deepseek-ai/dsh-tool-subagent` 放进 preset，**整个 MyTeam 预设会静默消失**
  （新会话只剩标准/PTC/极简/创造）。换成 `@deepseek-ai/dsh-subagent` 也一样。移除后预设立刻恢复。
  所以 `cordis.patch.yml` 里这一行**撤掉**了；要加得先查清 module id / 必需 config，不能盲加。
  副作用：`subagent` 工具暂时不在 MyTeam 预设里（队长不能派裸子代理），成员自派分身不受影响。
- 真机正例（干净沙盒）：
  - `myteam_init` → `项目已存在：default-workspace（没有覆盖）`（会话级自动初始化已建好）；
  - `myteam_create_team` → `team-1-b10b6d34`；
  - 聘内置三人群全部成功：`member-3-bd7d714b`（product）/ `member-5-987875e6`（engineer）/ `member-7-aa9c032d`（reviewer）；
  - 面板 `1 个团队 / 3 名成员 / 3 人可接活`；成员详情显示 `写集 6 条`、`读集 不限`、工具 allow（内置角色从全局库回退解析成功）。
- 真机负例（同一个限制又在）：`myteam_task_create` → `task-10-0f6ac0db`；`myteam_task_assign` →
  `DELIVERY_FAILED … subagent "session-4-c3953ea4" is unavailable`，任务回 `planned`、没留卡住的 attempt。
  这是宿主投递限制（§3.32/§3.34 同一条），**不是**我们这轮代码的问题。
- 因此「成员自派分身 → 分身干活 → 父成员 collect → 队长只看直属」这一段**仍然没有真机证据**，
  只有单测。要继续验，得先解决沙盒里 subagent 投递（或换桌面宿主）。

### 3.62 投递为什么总失败：根因定位（2026-12-05）

沙盒里连续 `DELIVERY_FAILED`。用临时命令（已删）在真宿主里探了四轮，结论不是投递代码写错，是**宿主语义**：

| 探针 | 结果 |
|---|---|
| `subagents.providers` | `spawn`、`fork` 两个 provider；成员用的是 `spawn` |
| 成员会话记录 | 有完整开局回合：`subagent/descriptor` → `turn/start` → 待命 → `turn/end completed`，**开局回合会结束** |
| `sendMessage({host,id}, …)` | `UNAUTHORIZED: subagent tree access requires the exact live caller`——sender 必须是**活着的**队长 Agent |
| `sendMessage(liveCaptain, memberId, …)`（成员空闲） | `NOT_RESUMABLE: subagent "session-…" is unavailable` |
| 先 `agents.resume({resumeSessionId})` 再 send | resume 成功（`loaded: true`），send 仍 `NOT_RESUMABLE` |
| `subagents.prompt(...)` | Remote 面，要求 `{childSessionId, delivery, content, requestId}` 且要有浏览器 principal；命令面调用被判 `invalid payload` |

- **根因**：`spawn` provider 的 `prepareContinuable` 是空的（这条早就写在 `src/adapters/agents.js` 的注释里）。
  成员开局回合结束、会话被卸载之后，**冷会话无法续跑**；`agents.resume` 只把会话读进来，不能让 subagent 管理器认它可续。
- 为什么桌面宿主之前“成功”过一次：聘任后**紧接着**派活，成员还在开局回合里（活的），`sendMessage` 收得下；
  一旦隔了几十秒再派，成员已空闲 → 必然 `NOT_RESUMABLE`。这不是偶发。
- 影响面：`myteam_task_assign` / `myteam_clone_self`（分身 spawn 带 prompt，开局即干活，这条不受影响）/
  `myteam_collect_reports`（父成员被叫醒时才用它）。只有“**先聘任、后派活**”这条路会撞上。

### 怎么修（待拍板，三个选项）

| 方案 | 做法 | 代价 |
|---|---|---|
| **A. 按需换绑（推荐）** | 派活投递 `NOT_RESUMABLE` 时：用工作单当 prompt **新 spawn 一个同角色会话**，写一条 `member.rebound`（`generation + 1`，事件与 reducer 都已存在），再把工作单交给它 | 事件模型里本来就有 `member.rebound`；要处理 attempt 的 session 绑定（换绑后旧 attempt 的 sessionId 不能再用），并保证换绑与派活顺序（先换绑、再记 attempt） |
| B. 换成 `fork` provider | 成员用 fork 造，冷续可能可用 | fork 会继承队长历史，成员身份/上下文会串，且未验证 fork 是否真支持冷续 |
| C. 开局常驻 | 开局 prompt 改成“轮询等工单” | 一直烧 token；与 D27 的精神相反，不采纳 |
- 本轮只定位、**没改投递代码**：方案 A 会动 assign 的事件顺序，属于模型决定，等拍板。

### 3.63 冷成员投递修好：投递前换绑（2026-12-05）

- §3.62 定位到 `spawn` provider 不能冷续；这一节把它修掉：派活前 `agents.isLive` 探活，
  不活就 spawn 一个新会话 + 写 `member.rebound`（generation+1）+ refresh，**再** assign（attempt 记新会话）再投递。
- 细节台账在 [member-delivery-rebind.md](member-delivery-rebind.md)：单测 4 条（换绑命令）+ 1 条 ACCEPTANCE（冷会话派活）、
  守卫看过红；真机证据是 `session-4-c3953ea4` → `session-1-f0c5c102`（gen 2），成员收到工作单后 progress/submit，
  并用 `myteam_clone_self` 派分身写完 `src/a.txt` / `src/b.txt`（内容 hello）。
- 契约 01 #9 的口径同步改成"有活跃 Attempt 时拒绝换绑"（原来写 Attempt 全部失效，与 drain 的结束窗口冲突）。

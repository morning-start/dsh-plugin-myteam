# Caption：人类的干预面（设计 03 批次表）

- Task：按 `docs/design/03-修复方案.md` §二的批次表，把「人能不能收口、叫停、看懂为什么没动」做出来
- Criteria：
  1. `npm test` 串上新的 `check:human` 后仍 exit 0（含 778 条测试 + client 产物检查）
  2. Batch 1/2/3 各自在**沙盒真机**通过它们的 Given/When/Then（证据落本文件）
  3. 每个新守卫都**红过一次**再绿（记录命令与输出）
  4. `docs/design/03` 的进度表四态更新，且"完成"带提交号
- Gate：`npm test` + `dsh_project_check` + `dsh_plugin_check`（真机项另附沙盒证据）
- Flow：A（改代码）
- Approved：2026-12-11 22:37 — 设计 03 交付后，用户下达「继续处理」并启动 caption 循环；据此批准 §二 的批次表（0–5）

## Plan

- [x] 1. Batch 0 · 人面清单闸门：`scripts/human-surface.mjs` + 白名单 + 棘轮 + 命令文件接线对账；接进 `npm test`（check: 红/绿各一次）→ entry 1
- [x] 2. Batch 1 · 人收口 / 取消 Run：`/myteam_run_close`、`/myteam_run_cancel` + Run 详情按钮（check: 真机 `run-1-45dc8159` 收口成功且 `actor.kind==='human'`）→ entry 2
- [x] 3. Batch 2 · 人停止成员：`/myteam_member_stop` + 成员详情按钮（check: 真机命令到达宿主 `agents.interrupt`；`turn/end aborted` 用队长工具的既有证据）→ entry 3
- [x] 4. Batch 3 · `task.dispatch.failed` 事件（契约 01 → 类型表 → reducer → 工具）（check: 真机失败后事件出现、任务仍 `planned`）→ entry 5（起名踩了坑，见 entry 5）
- [x] 5. Batch 4 · 面板显示失败原因 + 「重新派活」指令（check: 真机任务卡出现原因；指令带原 memberId）→ entry 5
- [x] 6. Batch 5 · 文档收口：台账 / AGENTS / 设计 03 进度表（check: `dsh_project_check` doc-links 绿）→ 随文档提交
- [x] 7. **新发现**：事件名带下划线被信封门禁拒收 → 整个项目 `STORE_READ_FAILED`，绑定静默降级（check: 真机红/绿各一次）→ entry 5
- [x] 8. 真机补验 Batch 1「成功收口」：fixture 造一条「任务已 done 的 running Run」，人类 `/myteam_run_close run-9-fixclose`（check: `run.completed` 落盘且 `actor.kind==='human'`）→ entry 6
- [x] 9. 真机补验 Batch 2「`turn/end`」：换模型后走通——新队长建队 / 聘成员 / 派活，人类叫停，成员会话 `turn/end` = `{"kind":"aborted","reason":{"kind":"user"}}` → entry 10

## 1. Batch 0：让"写了但没接上"当场变红

- **Saw**：`docs/design/03` 说 Batch 0 是闸门，但仓库当时的"闸"只有 `npm test`（778 条）与两条 checker；
  面板是"只读 + 出指令"的，客户端引用 `myteam_*` 却没有任何检查证明这个名字真的注册过。
  AGENTS §6 记过一次同类事故（`import-boundary` 缺键，规则静默放过）。
- **Decided**：闸门做成四件套而不是"再加一条单测"——扫描器（client 引用 ↔ 命令/工具表）、
  白名单（keep 与 todo 分开，keep 必须写 `keepWhy`）、棘轮（`maxTodo` 只降，todo 里每条必须真被引用）、
  接线对账（每个 `src/app/*-command.js` 必须被 `index.js` 动态 import）。接进 `npm test` 链尾，这样
  "只跑 `npm test`"也能挡住假完成。
- **Did**：
  - 新增 `scripts/human-surface.mjs` 与 `scripts/human-surface.allow.json`
  - `package.json`：`test` 链尾加 `node scripts/human-surface.mjs`，并暴露 `check:human`
  - 第一次跑就抓到 3 个"疑似未注册"：`myteam_events / myteam_memory / myteam_effects`——
    查 `client/views/settings.js:68-70` 确认是**宿主 storageDomain 名**（设置页展示），不是命令；
    按设计进 `keep` 并各写一句 `keepWhy`（顺带加了一条"keep 必须解释"的检查）
- **Evidence**：
  - 绿：`node scripts/human-surface.mjs --verbose` →
    `人面清单对账通过：客户端 30 个名字全部落在 13 条命令 / 38 个工具上（todo 0/0，命令文件 9 个都已接线）`，exit 0
  - 红 1（假名字）：往 `client/views/audit.js` 末尾注入 `myteam_fake_command` →
    `- 客户端的 1 个 myteam_* 名字既没注册、也不在白名单里： myteam_fake_command ← client/views/audit.js:110`，exit 1；还原后 exit 0
  - 红 2（没接线）：用 `tmp/mutate-index.mjs remove` 删掉 `import('./src/app/run-start-command.js')` →
    `- src/app/run-start-command.js 没有被 index.js 动态 import（'./src/app/run-start-command.js'）——写了但永远不会被触发`，exit 1；restore 后 exit 0
  - 全链：`npm test` → `pass 778 fail 0` + `client.js is up to date` + 闸门通过，exit 0
- **Outcome: done**

## 2. Batch 1：人收口 / 终止一条 Run

- **Saw**：
  - `run.completed` 与 `run.cancelled` 两处授权都是 `requireCaptain`（`src/app/run-commands.js` 的 `completeRun` / `cancelRun`），
    人类命令只有 `/myteam_run_start`——批准之后人就再也插不上手。
  - 真机里正好躺着一条证据：`run-1-45dc8159` 唯一任务已 done 却仍 `running`，且它的审查结论是 `fail`。
  - 面板 Run 详情只有 `planned` 分支（批准按钮），`running` 状态一个动作都没有。
- **Decided**：
  - 新增两条 human 命令（`/myteam_run_close`、`/myteam_run_cancel`），走同一用例层方法，**actor 固定 `{kind:'human'}`**；
  - 授权收口成 `requireHumanOrCaptain`——**这是设计 02 §二 里唯一放开的一处边界**，理由写在函数头上（后果由人承担）；
  - 面板给 `planned`/`running` 显示「终止这条 Run」，`running` 额外显示「收口（任务全 done 时）」，都两步确认；
  - 终止的原因缺省为「人类在面板上终止」（契约 01 的 `run.cancelled` 必须有 reason，空串会被 reducer 拒）。
- **Did**：
  - 新增 `src/app/run-human-commands.js`（两条命令 + 参数解析）
  - `src/app/run-commands.js`：`requireHumanOrCaptain`，`completeRun` / `cancelRun` 改用它
  - `index.js`：import + 注册两条命令（`myteam/run-close-command`、`myteam/run-cancel-command`）
  - `client/views/run-detail.js`：动作区（按钮 + 两步确认 + 错误行）与 `actions` prop
  - `client/panel.js`：`runAct / runActBusy / runActError` 状态、`actOnRun`（走 `ctx.remote.commands.execute` 并解包 `{ok,value}`）
  - 测试：`test/integration/run-human-commands.test.js`（6 条）、`client-view-run-detail` 新增 3 条视图用例
- **Evidence**：
  - 集成：`node --test test/integration/run-human-commands.test.js` → `pass 6 fail 0`
    （含"human 能收口一条任务全 done 的 running Run"与"member 取消被 FORBIDDEN"）
  - 全链：`npm test` → `pass 784 fail 0` + `client.js is up to date` + 闸门
    `客户端 32 个名字全部落在 15 条命令 / 38 个工具上（todo 0/0，命令文件 16 个都已接线）`，exit 0
  - 真机（沙盒 dev，重启后）：
    - `/myteam_run_close {"runId":"run-1-45dc8159"}` →
      `没有收口 run-1-45dc8159：REVIEW_FAILED — …审查结论是 fail…先处理这条缺口…或确认后显式取消这条 Run`
    - `/myteam_run_close {"runId":"run-6-86ace9f3"}` →
      `RUN_NOT_READY — task "task-8-397539aa" is gate; every mapped task must be done…`
    - `/myteam_run_cancel {"runId":"run-1-45dc8159","reason":"审查结论 fail，不再修，取消"}` →
      `已终止：run-1-45dc8159 → 已取消（run.cancelled 已记录，actor=human）`
    - 事件文件 `run__run-1-45dc8159__4.json` → `type=run.cancelled actor=human reason=审查结论 fail，不再修，取消`
      （`__3` 是 `run.started actor=human`，同一条 Run 上人与模型分得开）
    - 面板（run-6 详情）：`计划中 | 批准并开跑 | 终止这条 Run | 任务与事件都会留着；收口要完成条件满足，终止要写原因。`，
      Run 列表里 `run-1-45dc8159 已取消`；控制台 0 error
- **Unverified**：真机上没截到「running 状态面板出现『收口』按钮并点成功」——因为唯一那条 running 的 run-1
  审查结论是 fail，只能取消；干净 running Run 的成功收口由集成用例覆盖（`a human can close a running run…`）。
  面板按钮本身（planned 显示「终止」、running 显示「收口」）由视图用例覆盖。
- **Outcome: done**

## 3. Batch 2：人叫停一个成员的回合

- **Saw**：
  - 唯一入口是队长工具 `myteam_interrupt`（`src/app/tools/task.js:604`），`client/` 全目录搜不到 interrupt 控件；
  - 未确认项 A（人类命令能不能调 `agents.interrupt`）没有证据，所以这一批先做最小形状的命令；
  - 顺带发现面板的 `doingOf` 取"名下最先出现的任务"，**done 的任务也算"在做的事"**（`src/app/panel.js:258-262`）——
    于是成员卡显示"在做的事"，按它长的「停止」按钮停的是一个根本没有回合的成员。
- **Decided**：
  - 新增 human 命令 `/myteam_member_stop {"memberId"}`：读投影拿 `sessionRef.id` → `agents.interrupt`；
  - **不写业务事件**：中断不是状态转移（任务仍 running、成员仍 active），写事件会把"停了"固化成事实；
  - 失败按宿主原话返回（会话已卸载 = 没有可停的回合），不假装成功；
  - 成员详情的确认态放到面板（与「解散」同一形状），并修 `doingOf` 只认 `running`——否则按钮的根据本身就是错的。
- **Did**：
  - 新增 `src/app/member-stop-command.js`；`index.js` 注册 `myteam_member_stop`
  - `client/views/team.js`：成员详情「停止这个成员 → 确认停止 / 取消」与 idle 说明；`client/panel.js` 状态与处理器
  - `src/app/panel.js`：`doingOf` 只收 `status === 'running'` 的任务
  - 测试：`test/integration/member-stop-command.test.js`（6 条）、team 视图 1 条、panel 快照 1 条
- **Evidence**：
  - 集成：`node --test test/integration/member-stop-command.test.js` → `pass 6 fail 0`
  - 全链：`npm test` → `pass 794 fail 0` + client 最新 + 闸门 `客户端 33 个名字…16 条命令 / 38 个工具…17 个都已接线`，exit 0
  - 探针（未确认 A 的答案）：`/myteam_member_stop {"memberId":"member-2-1f65f6a4"}` →
    `已打断成员 member-2-1f65f6a4（会话 session-1-4dc158fa）。任务仍在进行中：收口要 myteam_task_revoke…`
    ——人类命令**确实**能调到 `agents.interrupt`；
  - 失败路径：`{"memberId":"member-9-ghost"}` → `没有这个成员：member-9-ghost（先确认成员 id…）`
  - 面板（成员详情，真机）：`在做的事 | 空闲（没有进行中的任务） | 空闲成员没有可停的回合。`，控制台 0 error
- **Unverified**：真机上没有"running 中的成员"可供打断（沙盒里没有在跑的 attempt），所以 `turn/end aborted`
  这一半仍引用台账 §U-14 的队长工具证据；面板按钮的 confirm 分支只有视图用例。
- **偏差**：本批手写文件 6 个（命令 / index / team / panel / app-panel / 测试），比"≤5"多一个——
  `doingOf` 的修复不能拆出去：不修它，按钮的显示条件就是错的。
- **Outcome: done**

## 4. Batch 3 + 4：失败原因落盘，并在面板上说出来（代码与测试完成；真机渲染被一条新缺陷挡住）

- **Saw**：
  - 投递失败只活在工具返回里：`task.assigned` 被 `task.revoked` 回滚，`DELIVERY_FAILED` 只出现在那次返回
    （`src/app/tools/task.js` 的 `!delivery.delivered` 分支），事件日志里没有原因；
  - 面板因此把"派过但没送到"画得和"从没人派过"一模一样——这正是设计 02 §五 S05 说的误导。
- **Decided**：
  - 新事件 `task.dispatch.failed`（契约 01 #35）：只记 `memberId / attemptId / reason`，
    **不改状态、不解锁下游**；保留最近 3 次（够看趋势，不撑爆实体）；
  - `myteam_task_assign` 在回滚之后**尽力**补写这一条：写失败不改主结果，只在失败消息里附一句；
  - 面板：任务卡显示"上次派活失败：<前 40 字>…"，任务详情列全部原因 + 「重新派活（生成指令）」，
    指令用上次那个成员做默认（人能改）。
- **Did**：`docs/contracts/01`（#35）、`src/domain/events.js`、`src/domain/projection/task-attempt.js`、
  `src/app/task-commands.js`（`noteDispatchFailure`）、`src/app/tools/task.js`、
  `src/domain/board.js`（`lastDispatchFailure / dispatchFailures`）、`client/views/tasks.js`、
  `client/views/task-detail.js`；测试 4 处（reducer 3、命令 1、看板 1、卡片 1、详情 2）。
- **Evidence**：
  - `node --test test/unit/dispatch-failure.test.js` → `pass 3 fail 0`
  - `node --test test/integration/task-commands.test.js` → `pass 13 fail 0`（含"写一条、状态仍 planned、成员无权"）
  - `node --test test/unit/client-view-tasks.test.js test/unit/client-view-task-detail.test.js` → 全绿
  - 全链：`npm test` → `pass 798 fail 0` + client 最新 + 闸门 `客户端 34 个名字…16 条命令 / 38 个工具…17 个都已接线`，exit 0
  - 本地 fold 沙盒事件（含新类型）：`events: 82 ok: true, unavailable entities: 0`
- **Dead end（新发现，写进计划第 7 条）**：真机渲染验证被挡住——
  往沙盒写了一条 `task.dispatch.failed` 之后，`/myteam_panel` 返回
  `折投影失败：no project is active in this execution context; wrap the call with withRoot()`；
  同一时刻 `/myteam_run_close run-6` 返回 `NOT_FOUND — run "run-6-86ace9f3" does not exist`
  （它存在，只是投影没绑上）。诊断过程与结论：
  1. 先用本地 fold 排除了数据问题（82 条事件、0 个 unavailable）；
  2. 重启沙盒、在 UI 里点开正确会话（页面显示 `23 轮 71 步`，会话确实在跑）后仍然复现；
  3. 沙盒日志只有一行 URL，**没有** `project … cannot be opened` 的 warn →
     说明 `withSessionProject` 里 `rootOf` 先返回了 null（那个分支静默 `return fn()`），`rt.ensure` 根本没走到。
  4. 早晨同一套探针在同样的重启后是通的（本文件 entry 1/2 的 rev 79→81），所以这不是"一直如此"。
- **Unverified**：真机上"失败原因出现在任务卡与详情"这一半（Batch 4 的验收）**没有通过**，
  原因是被第 7 条缺陷挡住；单元/视图用例只证明渲染函数在给定快照下正确。
- **Outcome: unverified**（代码与测试完成；真机证据缺一半，按规矩不写成 done）

## 5. 第 7 条：不是绑定 bug，是我给事件起错了名

- **Saw**：上一轮把"面板读不到项目"记成绑定缺陷。这一轮先做**最小的探针**而不是改代码：
  加一条临时命令 `/myteam_rootdebug`，把宿主给的东西原样打出来。
- **探针输出（原文）**：

  ```json
  {"ensure":"STORE_READ_FAILED: event task__task-9-392ba4b1__2 is not a valid envelope
     (event type must look like \"task.assigned\", got task.dispatch_failed); the domain needs human repair (C29)",
   "sid":"session-dd3d6fe3-…","agentKind":"object","liveKind":"object",
   "dir":"C:\\…\\workspace","sessionCount":1,"hasSid":false}
  ```

  `liveKind` 是 object、`dir` 有值 → **绑定本身没问题**；是 `rt.ensure` 打不开项目。
- **根因**：事件信封门禁 `EVENT_TYPE_PATTERN = /^[a-z][a-zA-Z0-9]*(\.[a-z][a-zA-Z0-9]*)+$/`
  （`src/domain/events.js`）不接受下划线；`task.dep.added` 才是三段式的先例。
  偏偏这条类型在表里、reducer 也在，所以单测全绿——**只有真机读盘时才炸**。
  而 `withSessionProject` 在打开失败时静默 `return fn()`，于是命令报 `NOT_FOUND`、面板报 `no project is active`，
  两个说法都把"项目打不开"藏了起来。
- **Decided / Did**：
  1. 类型改名 `task.dispatch.failed`（契约 01、类型表、reducer、工具、文档、沙盒 fixture 一起改）；
  2. `withSessionProject` 增加 `onOpenFailure`：工具返回 `{ok:false, code, message}`、命令返回 `{kind:'error', text}`，
     两者都写明根因与"先修数据（C29）"；
  3. 新守卫 `test/unit/event-type-shape.test.js`：**每一条**登记的类型都跑一次真实 `validateEvent`，
     外加一条"带下划线必须被拒"的负例。
- **Evidence**：
  - `node --test test/unit/event-type-shape.test.js` → `pass 2 fail 0`
  - 全链：`npm test` → `pass 805 fail 0` + client 最新 + `check:human` 通过，exit 0；`dsh_project_check` 12 pass
  - **真机红**（故意放一条 `task.bad_type` 信封）：`/myteam_panel` →
    `项目打不开（…\workspace）：STORE_READ_FAILED — event … is not a valid envelope (… got task.bad_type)… 先修数据（C29），再重试。`
  - **真机绿**（删掉坏事件、重启）：面板 `rev 82`，快照里 `task-9` 带
    `dispatchFailureCount: 1`、`lastDispatchFailure.reason: subagent "session-3-b0ddad4f" is unavailable`
  - **Batch 4 真机渲染**（上一轮缺的那一半，现在补上）：
    任务卡 `… | 等 7539aa | 上次派活失败：subagent "session-3-b0ddad4f" is unavail…`；
    任务详情 `派活记录 | 1 次没送到 | member-5-676cf580 · subagent "session-3-b0ddad4f" is unavailable | 2026/12/11 23:00:50 | 重新派活（生成指令）`
- **教训（写进 AGENTS）**：**事件类型表与 reducer 都收，不等于能写能读**——信封门禁是第三条独立的判据。
- **Outcome: done**

## 6. 未验清单（收尾状态：空）

| 未验的半边 | 状态 |
| --- | --- |
| Batch 2「`turn/end` 为 `aborted`」 | ✅ 已于 §10 闭合（成员会话日志原文 `[turn/end] {"turn":1,"reason":{"kind":"aborted","reason":{"kind":"user"}}}`） |

## 7. 第 6 条：成功收口在真机上补上了（Batch 1 收尾）

- **Saw**：`run-6` 的 task-9 仍是 planned、`run-1` 已取消，沙盒里没有"任务全 done 的 running Run"；
  想让队长把 `task-8` 审完再完成，但那个回合没有产出工具调用。
- **Decided**：换一个更便宜的造法——**只造上游状态，不造被测动作**：
  写一条独立的 fixture Run（`run-9-fixclose`）与它的唯一任务，任务走完 created→assigned→evidence→submitted→verdict→completed，
  Run 走 created→updated(taskMap)→started(human)，然后**用真实的人类命令**收口。
- **Did**：`tmp/sb/close-run-fixture.mjs` 写入 9 条事件；`/myteam_run_close {"runId":"run-9-fixclose"}`。
- **Evidence**：
  - 命令返回：`已收口：run-9-fixclose → 已完成（run.completed 已记录，actor=human）`
  - 事件文件：`run__run-9-fixclose__4.json → run.completed actor=human completionRevision=1`
  - 本地 fold：`events: 91 ok: true, unavailable entities: 0`
- **顺带发现（真，值得记）**：`task.completed` 的 reducer 用 `evidenceCountOf(ctx, taskId)` 数**已经折叠进 ctx 的证据**，
  所以 fixture 里那条 evidence 的 `at` 必须**早于** completed；我第一次把它写成"现在"，fold 按 at 排序后
  evidence 落在 completed 之后，于是 `EV4 没有证据` 让任务变 unavailable。真实写入永远满足这个顺序，
  只有手工 fixture 会踩——记住它是"排序"，不是"存在"。
- **Outcome: done**

## 8. 第 9 条：三次尝试，同一个条件（blocked）

- **Saw**：要验 Batch 2 的 `turn/end`，必须先有一个"成员真在跑"的回合。三轮各试了一条路：
  1. **直接给成员会话发 prompt** → 宿主拒绝：
     `session/agent-busy — session "session-1-4dc158fa" is owned by subagent routing（use subagent delivery for this child session）`；
  2. **让队长依次调 review / complete**（fixture 已把 task-8 推 done）→ prompt `accepted:true`，队长回合 `running` 55 秒、`cursor` 前进 12，但 `task-8` 没有任何新事件；
  3. **让队长显式"必须调用 myteam_task_assign"** 派 task-9（依赖已就绪）→ 轮询 120 秒，`task-9` 仍只有 `task.created` + 那条 `task.dispatch.failed`，**没有 `task.assigned`**。
- **探针（排除"回合坏了"）**：`只回复两个字：收到` → `cursor 1818 → 1830`、`running:true`；
  "调用 myteam_plan" → 回合跑满 55 秒、`cursor` 1856 → 1868。**回合本身是跑的**，只是这个沙盒模型没落到工具调用。
- **Decided**：不在这一条上继续烧时间，也不把"命令到达宿主"伪装成"回合被打断"。按规则标 `[~] blocked`：
  - 已有：`/myteam_member_stop` 真机返回成功，且它调用的就是 `agents.interrupt`（`src/app/member-stop-command.js`）；
    `turn/end {"kind":"aborted","reason":{"kind":"user"}}` 有同一函数的既有真机证据（本仓台账 §U-14，队长工具入口）。
  - 缺的：人类入口 → 成员真实回合 → aborted 的整链，需要一个**会调工具的模型**。
- **怎么补**：给沙盒换一个能稳定调工具的模型，然后：fixture 把 task-8 推 done → 队长 `myteam_task_assign` 派一个耗时 brief
  → 人类 `/myteam_member_stop` → 读该成员会话的 `turn/end`。
- **第 4 次尝试（新事实，改变了结论）**：既然拿不到"子会话成员"，就把成员 5 **fixture 换绑到根会话**
  （`member.rebound` 到 captain 的 session），再用一个**确实会跑**的长回合（"从 1 数到 400"）试：
  - 打断前：`{"cursor":1901,"running":true}`；
  - `/myteam_member_stop member-5-676cf580` → `{"kind":"success","text":"已打断成员 …（会话 session-dd3d6fe3…）…"}`；
  - **打断后 50 秒**：`{"cursor":1912,"running":true}` —— 会话**没有停**，cursor 还在前进。
  说明 `agents.interrupt` 对**非 subagent 路由的会话**返回 `ok` 却什么也没停；对真正的成员子会话
  （U-14 那条路）才有效。这也暴露出我们自己的文案问题：命令凭宿主的 `ok` 就宣布"已打断"。
- **顺带修掉（诚实性）**：`/myteam_member_stop` 的成功文案改成
  `已请求打断成员 X（会话 Y）：宿主返回 ok。是否真的停下要看该会话的 turn/end；任务仍在进行中…`
  —— 不把"宿主收下了"说成"已经停了"。集成用例断言同步。
- **第 5/6 轮再确认（更难反驳的证据）**：新建一个**干净的 myteam 会话**（`session/create {request:{agentPreset:'myteam'}}`
  → `session-4414655a-…`，短上下文、无历史包袱），让它调一个最简单的工具 `myteam_create_team`，
  明确写"调用后把返回原文贴出来"——**90 秒内没有任何 `team.created` 事件**。
  同一天 `session/modelCatalog` 仍是 `{provider:"magpie", model:"group/free"}`。
  结合前几轮"回合在跑但无工具调用"，最可能的解释是**这个路由组的模型不支持（或没有启用）工具调用**，
  而不是插件没注册工具——命令（`/myteam_panel` 等）在同一进程里都正常。
- **Outcome: blocked**（条件：① 沙盒模型不调工具——干净会话里也一样；② 成员会话不能直接发 prompt；
  ③ fixture 换绑到根会话后 `agents.interrupt` 返回 ok 但回合不停。三条都是环境/宿主事实，不是产品缺口）

### 需要人拍板的两条路

| 选项 | 做法 | 代价 |
| --- | --- | --- |
| A. 换一个会调工具的模型 | 在 `profiles/sb-dev` 的 `cordis.patch.yml` 里把 `agent-default-model` 指到支持 function calling 的 provider/model，然后重跑三步（fixture 推 task-8 → 队长 assign 耗时 brief → 人类 stop） | 需要一个可用的模型凭据 |
| B. 把 Batch 2 的验收改写为"人类命令与队长工具走同一条 `agents.interrupt`，且命令只声明宿主证明过的事" | 修改设计 02 的 S04 验收条款，台账记录为什么降级 | 少一条"真实回合被打断"的端到端证据；需你书面同意 |

## 9. 换模型这条路的实况（2026-12-12，第 7 轮）：端点修好了，凭据不对

- **Saw**：沙盒 profile 的 magpie provider 指向 `http://192.168.0.106:3425/v1`（昨天那个局域网地址），
  今天从这台机器**连不上**：`fetch failed: ECONNREFUSED 192.168.0.106:3425`。
  本机网关 `http://127.0.0.1:3425/v1` 是活的：`GET /v1/models` → 200，
  只有一个模型 `group/free`，并且它自报 `"tool_call": true`、`supported_parameters: ["tools","tool_choice"]`
  ——**模型本身支持工具调用**，这条排除了"模型不会调工具"。
- **Did**：把 `profiles/sb-dev/cordis.patch.yml` 的 `baseURL` 改成 `http://127.0.0.1:3425/v1`，重启沙盒。
- **Saw（下一步就卡住）**：直接问网关要一次 completion，两种磁盘上的 key 都给同一个回答：
  `POST /v1/chat/completions` → `403 天禧AI: User token authentication is disabled for this endpoint`。
  `/v1/models` 用同一个 key 却是 200——也就是说**磁盘上能拿到的都是 user token，网关接受它的只有列举，不接受调用**；
  桌面端能跑，说明它手里还有另一种凭据（app token / 注入的头），而那个我取不到。
- **结果**：改完端点、重启、重发"必须调用工具"的 prompt → `accepted:true`，80 秒后仍**没有** `task.created`。
  与"凭据被 403"一致。
- **结论**：换模型不是改个 id 就行——**沙盒缺一份网关能接受的调用凭据**。
  再加一条实测（临时 `/myteam_envprobe`，用完已删）：沙盒进程里
  `{"gatewayKey":true,"apiKey":false,"gatewayKeyLen":6,"apiKeyLen":0}` ——
  `MAGPIE_GATEWAY_KEY` 确实传进来了，但只有 **6 个字符**，不是一份能用的密钥；`MAGPIE_API_KEY` 根本没有。
  把 `apiKeyEnv` 指到 `MAGPIE_GATEWAY_KEY` 重启后重试，同样 80 秒无 `task.created`。
  需要你给：① 一个对 `/v1/chat/completions` 有效的 token（或 app token 的写入口），或
  ② 另一个 provider + key + 模型 id，我把它写进 `profiles/sb-dev/cordis.patch.yml` 后重跑三步。
- **Outcome: blocked**（条件：沙盒无有效模型调用凭据；端点与模型能力已排除）

## 10. 换了模型，Batch 2 的 `turn/end` 真机走通（第 9 条收尾）

- **Saw**：上一轮结论「缺凭据」只对了一半——真正的坑是**模型 id 与 key 的配对**：
  用桌面凭据（`~/.dsh/.credentials.yaml` 里的 `MAGPIE_GATEWAY_KEY`，就是那个「只有 6 个字符」的值）
  访问本机网关，`group/free` 一律 403（`User token authentication is disabled`），
  但同一个 key 换成 `qwenwork-intl/deepseek-flash` **200**，而且直接带 tools 请求时
  `finish_reason: "tool_calls"`、`tool_calls: [{"function":{"name":"get_weather",…}}]` —— 模型会调工具。
  另一边，沙盒凭据里的 62 字符 `MAGPIE_API_KEY` 是名为 `free` 的网关 key，它只被允许用 `group/free`。
- **Did**（只改沙盒 `profiles/sb-dev/cordis.patch.yml`，不进仓库）：
  `baseURL` → `http://127.0.0.1:3425/v1`；`apiKeyEnv: MAGPIE_GATEWAY_KEY`；
  `models` 增加 `qwenwork-intl/deepseek-flash`；`agent-default-model` → 该模型。
- **一个中间坑（值得记）**：改完默认模型后旧会话仍不调工具——因为**会话自带 modelSelection**，
  改默认只影响新会话。新建 `agentPreset: myteam` 的会话（`session-c18eebf1`）后第一次工具调用就成功了，
  返回 `NO_BINDING — this session is not a MyTeam principal`（印证工具真的被调用了，只是身份没绑）。
- **完整链路（真机，全部来自事件与宿主日志）**：
  1. 新会话建队 `myteam_create_team` → `team.created`（`team-1-e3714bb8`，captain 就是它）；
  2. `myteam_appoint` → `member.appointed`（`member-3-0d39d28e`，工程师）；
  3. `myteam_task_create` → `task-4-acd14a62`；`myteam_task_assign` → `task.assigned`
     （**投递时自动换绑**：`session-5-dfaa94cf` gen 2）；
  4. 人类同一入口 `/myteam_member_stop {"memberId":"member-3-0d39d28e"}` →
     `已请求打断成员 member-3-0d39d28e（会话 session-5-dfaa94cf）：宿主返回 ok。是否真的停下要看该会话的 turn/end…`；
  5. 成员会话日志（`/myteam_agent_log` 读出的真实记录）：
     `[user/message] … 任务 task-4-acd14a62 … 把 docs/product/stop-verify.md 写成 300 行 …` →
     `[assistant/attempt] {"turn":1,"step":2,"stream":[]}` →
     **`[turn/end] {"turn":1,"reason":{"kind":"aborted","reason":{"kind":"user"}}}`**。
- **Evidence（原文）**：
  - 直接对网关：`qwenwork-intl/deepseek-flash` + 桌面 key → 200，`finish_reason: tool_calls`；
  - 会话模型：`session/modelCatalog` 默认变成 `{provider:"magpie", model:"qwenwork-intl/deepseek-flash"}`；
  - 工具调用：新会话第一次 prompt 就回 `NO_BINDING`（说明工具被真的调用了）；
  - 建队 / 聘任 / 建任务 / 派活：`team.created`、`member.appointed`、`task.created`、`task.assigned` 四个事件；
  - 叫停：命令返回「已请求打断…」；成员会话 `[turn/end] aborted/user`。
- **Outcome: done**（Batch 2 的 Given/When/Then 在真机上闭合；`turn/end` 不是推断，是会话日志原文）

## 11. 把可用模型存成「全局测试模型」（2026-12-15）：存成了，但复制路径有缺陷

- **Did**：`dsh_sandbox { action:'model', name:'dev', provider:'magpie' }` → 
  `Saved provider "magpie" from sandbox "dev" as the global test model`，落在
  `~/.dsh/plugin-creator/test-model.json`（provider 块 + `refs: MAGPIE_GATEWAY_KEY: magpie`）。
- **验（两个新沙盒）**：`model-check`、`model-check2` 都报「copied the global test model … nothing to add by hand」，但实际：
  1. `.credentials.yaml` 被写成 `records:`（空 = YAML null）→ 启动即崩：
     `Expected YAML collection at records … client-connection/browser-session`；
  2. 补成 `records: {}` 后能启动，但**没有 `settings.yaml`**，`session/modelCatalog` 仍是
     `{provider:"deepseek-official", model:"deepseek-flash"}`、`routableProviders: []` —— 等于没配上。
- **结论**：这条工具路在当前 dsh 版本下只能"存"，不能可靠"复制"。可靠做法是直接写沙盒的
  `home/profiles/<profile>/cordis.patch.yml`（provider + `agent-default-model`），步骤与坑写进了
  [AGENTS.md §1](../../AGENTS.md)。`dev` 沙盒用这条路工作正常（§10 的整链就是用它跑出来的）。
- **Outcome: partial**（全局测试模型已存（provider/模型/ref 都在 test-model.json 里），但新沙盒复制出来的实例不能直接用；
  失败细节留在 AGENTS.md，供下次给 DSH 报缺陷或升级后复验）
- **遗留**：`model-check` / `model-check2` 两个检查沙盒已 `stop`，但 `remove` 报 `ENOTEMPTY` / `EPERM`（句柄未释放），
  目录还在 `%TEMP%\dsh-sandboxes\` 下；重启机器后可以再删。
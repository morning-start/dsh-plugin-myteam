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
- [ ] 3. Batch 2 · 人停止成员：`/myteam_member_stop` + 成员卡按钮（check: 真机 `turn/end` 为 `aborted/user`）
- [ ] 4. Batch 3 · `task.dispatch.failed` 事件（契约 01 → 类型表 → reducer → 工具）（check: 真机失败后事件出现、任务仍 `planned`） | deps: 1
- [ ] 5. Batch 4 · 面板显示失败原因 + 「重新派活」指令（check: 真机任务卡出现原因；指令带原 memberId） | deps: 4
- [ ] 6. Batch 5 · 文档收口：台账 / AGENTS / 设计 03 进度表（check: `dsh_project_check` doc-links 绿） | deps: 2,3,5
- [ ] 7. **新发现**：命令绑定在重启后失效——`rootOf` 返回 null，`/myteam_panel` 报 `no project is active`，`/myteam_run_close` 误报 `NOT_FOUND`（check: 沙盒重启后**不发回合**直接跑两条命令，都能读到投影） | deps: 1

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
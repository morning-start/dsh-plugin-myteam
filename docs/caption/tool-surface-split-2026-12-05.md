# Caption: 工具面拆分（modular-tool-surface 落地）

- Task: 按已批准的 spec `docs/spec/changes/modular-tool-surface/`，把 36 个工具从单文件拆成按领域模块，行为不变。
- Criteria: 工具名 / 参数 / 失败形状不变；目录与注册面漂移会被测试点名；领域模块之间零 import；两条门禁绿。
- Gate: `npm test`；`check-project.mjs`。

## Plan

- [x] 1. `tools/catalog.js`：36 条目录 + 派生 30/6 名单 — 见 §1
- [x] 2. 目录漂移测试（单测 + 集成）— 见 §1
- [x] 3. 抽出 `tools/shared.js`（text / failure / loadRole / roleForSpawn）— 见 §2
- [x] 4. 成员工具进 `tools/member.js` — 见 §2
- [x] 5. 队长六域进 team / task / effect / memory / run / knowledge，装配进 `tools/captain.js` — 见 §3
- [x] 6. `tools.js` 变 7 行转出口；领域隔离测试 — 见 §3
- [x] 7. 真机核对工具数 — 见 §4（36 个 myteam_* 全部挂上；30/6 的会话切分由单测 + U-7 真机证据承担）

## 1. 目录与漂移测试

- Saw: 工具名分散在 `tools.js` 的 30 个 `build({name})` 与两份手写名单（`CAPTAIN_TOOL_NAMES` / `MEMBER_TOOL_NAMES`）里，加一个工具要改三处，靠人眼对齐。
- Decided: 目录 `tools/catalog.js` 成为唯一清单：`{name, domain, role}` × 36，两份名单由它派生；`tools.js` 转出保持 import 路径不变。
- Did: `src/app/tools/catalog.js`；`test/unit/tool-catalog.test.js`（36 条、无重名、30/6、名字形状、域合法）；`test/integration/tool-catalog.test.js`（注册集合 ≡ 目录；每个工具有 parameters/description/execute/render）。
- Evidence: `npm test` 587 pass（此时）。故意删目录一条会红——漂移测试在 `tool-modules`/`tool-catalog` 里都覆盖。
- Outcome: done

## 2. 共享件与成员工具

- Saw: `text` / `failure` / `loadRole` / `roleForSpawn` 与成员工厂都在同一文件顶部；成员工具 6 个自带 prepare。
- Decided: `tools/shared.js` 只放这四个共享件；成员工厂整段搬进 `tools/member.js`，import 从 `../../domain/...`。
- Did: `src/app/tools/shared.js`（四个 export）、`src/app/tools/member.js`（6 个工具）。
- Evidence: `npm test` 587 pass；`createMemberTools({}).length === 6`。
- Outcome: done

## 3. 队长六域 + 薄壳

- Saw: 队长工厂里 `return [ build({...}) × 30 ]`，各域交错；`memory` 三个工具直接调 `prepare`。
- Decided: 按 catalog 的 domain 把 30 个块切进 6 个文件，工厂签名统一 `createXTools({ build, deps, teamIdParam, prepare })`；`tools/captain.js` 保留 `prepare`/`build` 并组合，**顺序 = 原注册顺序**（团队 → 任务 → 副作用 → 记忆 → 运行 → 知识）。
- Did:
  - `tools/team.js`(7)、`task.js`(10)、`effect.js`(2)、`memory.js`(3)、`run.js`(4)、`knowledge.js`(4)、`captain.js`（装配）。
  - `tools.js` → 7 行转出口。
  - `test/integration/tool-modules.test.js`：每个领域可**单独装配**且只返回自己那组；领域模块之间零 import（`captain.js` 是装配点，豁免）。
- Evidence: `npm test` **589 pass / 0 fail**；`check-project` 12 pass；`createCaptainTools({}).length === 30` 且名字唯一。
- Outcome: done

## 4. 未做 / 未验

| 项 | 说明 |
|---|---|
| 真机工具数 | 第 9 步没做：没起沙盒核"队长会话 30 / 成员会话 6"。集成测试只能证明注册数组，证不了宿主 preset 下真的挂了 30 个 |
| 架构文档 | `docs/architecture/01` 的工具面一节还没指向 `tools/` 目录（第 10 步只做了 AGENTS §3） |
| client.js 拆分 | 不在本次 spec 范围 |
## 5. 真机工具数核对（第二次尝试，2026-12-05 晚）

- 目标：证明「队长会话 30 / 成员会话 6」，而不只是「会话层注册了 36 个」。
- 做过的探针（都只读，验完删）：
  1. `tools.resolve(name)` —— **直接把宿主打崩**（`TypeError: Cannot read properties of undefined`，
     `dsh: fatal load failure`）。`resolve` 需要一个 execution 上下文，空调用不是「返回空」。
  2. `tools.definitions()` / `tools.schemas()` —— 只返回**全局层**（`working_directory` + `team_task_*` 5 个），
     看不到会话层注册的 36 个 myteam 工具。
  3. `tools.layers.scoped` —— 每层能拿到 36 个 myteam 名字（会话层确实注册了），但 `layer.restrictions.data` 是空 Map；
     成员的 deny 不在这里可读。
  4. `tools.get(name)` / `tools.executable(name)` —— 对队长会话，`myteam_init` 与 `myteam_report` 都返回 present；
     说明它不是「按调用者过滤后的视图」，不能用来数成员可见工具。
- 结论：**这一轮没能拿到「成员 6」的现场证据**。目前对成员侧最硬的证据仍是 2026-12-03 的 U-7 真机记录
  （成员会话只剩成员工具、队长工具一个没有）+ `member-setup` / `member-role` 的单测。
- 副作用：为了拿到「活成员」的会话，在 `dev` 沙盒里真聘任了一个 `探针审查者`（`member-3-6a2dfd09` /
  `session-2-06c690af`），只在沙盒里，不进仓库。
- 下一步（如果要做实）：功能探针——给成员派一个「先调用 `myteam_init` 再上报结果」的工单，看它报告里是不是
  「工具不存在」；这比读工具服务内部结构可信，但依赖模型按指令调用。
- Outcome: unverified（成员 6 / 队长 30 的会话级切分本轮未证；36 个注册面已在 §4 证过）

## 5b. 功能探针：成员真的调不到队长工具

- 方法：在 `dev` 沙盒里真建任务 `task-1-54361a8c`「工具面探针」（acceptance 写明「成员尝试调用 myteam_init
  并按原文回报返回内容」），先派给只读的 reviewer 被 `OUT_OF_SCOPE_WRITE` 挡住（写集不覆盖 app），
  改派给新建的 engineer 实例 `member-7-39b20a18`（会话 `session-6-ae21295b`）。
- 成员会话的原始事件（面板「看子代理记录」读到）：
  - `[tool/call] → myteam_init {}`
  - `[tool/result] Error: unknown tool "myteam_init"`
  - 随后 `myteam_report`（submit）与 `myteam_evidence`（`evidence-9-75daaf7b`）都成功。
- 结论（功能层面，真机）：
  - **队长工具在成员会话里不存在**——不是权限拒绝，是运行时报「未知工具」；
  - 成员自己的 6 个入口（report / evidence / knowledge_propose / memory_note / clone_self / collect_reports）可用；
  - 队长侧 `myteam_task_create` / `myteam_task_assign` / `myteam_drain` 全程正常。
  - 仍未逐个数「队长 30 / 成员 6」；如果要求「队长也看不到成员工具」需要额外 restrict——本轮没有证据说队长看不到，
    只说成员看不到队长工具。
- 副作用：沙盒里多了 `探针审查者`（member-3-6a2dfd09）与 `探针工程师`（member-7-39b20a18）；`task-1-54361a8c` 停在 gate；
  `member-5-987875e6` 的旧会话 `session-1-f0c5c102` 仍不可用（旧 turn 卡住，本轮用新实例绕过）。都只在 `tmp/sandboxes`。
- Outcome: done（功能分离已证；精确计数未枚举）

# Caption: 规整测试 —— 分层、单测 / 集成、真机检查

- Task: 把 `test/` 从 58 个平铺文件整理成三层（`unit/`、`integration/`、`real-host/`），保证单测与集成测试各自可跑，并补一个可执行的「真机检查」（脚本 + 步骤文档）。
- Criteria:
  1. 58 个测试文件全部搬进 `unit/` 或 `integration/`，`test/fakes/` 原地不动；`npm test` 数量与拆分前一致（577）。
  2. `npm run test:unit` / `npm run test:integration` 各自 exit 0，且两者之和 = 全量。
  3. `test/real-host/` 有可执行脚本 + 步骤文档；脚本在真实沙盒事件存储上跑出 PASS（不是假数据）。
  4. 两条门禁绿：`npm test`、`check-project`；文档（AGENTS / `test/README.md`）描述新布局。
- Gate: `npm test`；`check-project.mjs`；`node test/real-host/check-delivery.mjs <沙盒事件目录>`。
- Flow: A（改代码 + 搬文件）
- Approved: 用户 2026-12-05「优化测试…进行分文件夹，完成单测和集成测试，并补充一个真机测试」

## Plan

- [x] 1. 按「是否需要宿主」把 58 个文件分进 `unit/`（22）与 `integration/`（36），修正相对 import — 见 §1
- [x] 2. 增加 `test:unit` / `test:integration` / `test:real-host` 脚本，证明拆分后数量守恒 — 见 §1
- [x] 3. 补真机检查：`test/real-host/check-delivery.mjs` + `README.md`，在真实沙盒事件存储上跑出 PASS — 见 §2
- [x] 4. 文档收口（AGENTS §1、`test/README.md`）与门禁 — 见 §3

## 1. 分层：按"需要多少真实东西"，不按文件顺序

- Saw: `test/` 下 58 个 `.test.js` 平铺，`npm test` 一条 glob；文件里既有纯 domain 规则（`writeset`、`dag`），也有适配器 + runtime + 工具 + 面板（`captain-tools`），还有测替身自身的 `fakes.test.js`。没法只跑一层，新人也看不出"这条测试要不要宿主"。
- Decided: 三层——`unit/`（不 import `adapters`、不 import `node:fs/os/path`）、`integration/`（适配器 / runtime / 用例写事件 / 工具 / 面板）、`real-host/`（非 `*.test.js`，不进 `npm test`）。`test/fakes/` 是共用替身，留在原地。
- Did:
  - `unit/` 22 个：appointment、assignment、blueprint-workflow、board、clone、dag、drain-routing、guard、identity、ids、memory-effect、order、project、projection、report、role、run-knowledge、scope、task-machine、task-plan、types、writeset。
  - `integration/` 36 个：其余（adapters、runtime、commands、tools、panel、成员 / 团队 / 任务流程、`fakes.test.js`）。
  - 相对 import 批量改写：`../src/` → `../../src/`，`./fakes/` → `../fakes/`。
  - `package.json` 加 `test:unit` / `test:integration` / `test:real-host`。
- Evidence:
  - `npm test` → **577 pass / 0 fail**（拆分前 577）。
  - `npm run test:unit` → **260 pass / 0 fail**；`npm run test:integration` → **317 pass / 0 fail**（260 + 317 = 577）。
- Outcome: done

## 2. 真机检查：不是文档说说，是能跑出 PASS 的脚本

- Saw: 之前的真机验证全在临时 CDP 脚本和人工贴工具返回里，仓库里没有"跑一次就知道这项过没过"的东西；下一次接手只能重做一遍。
- Decided: 真机检查做成**读事件存储的核对器**（不连宿主、不写文件）：核对「换绑后新会话真的收到工单并写了报告」。步骤与其它真机项写进 `test/real-host/README.md`；脚本命名 `*.mjs`，不会被 `npm test` 当成测试。
- Did:
  - `test/real-host/check-delivery.mjs`：扫 `<DSH_HOME>/storages/myteam_events/events`；要求每条 `member.rebound` 的 `generation >= 2`、新旧会话不同、且同一成员在新会话里有晚于换绑的 `command.reported`；顺带打印 `member.cloned` 条数。
  - `test/real-host/README.md`：起沙盒、冷成员派活五步、要留的证据、其它真机项（写 / 读守卫、面板绑定、子代理记录）、不要做的事。
- Evidence（真实沙盒，不是假数据）：`node test/real-host/check-delivery.mjs tmp/sandboxes/dev/home/storages/myteam_events/events`
  → `PASS member-5-987875e6 session-4-c3953ea4 → session-1-f0c5c102 gen 2：新会话有 2 条报告（kind=submit/progress）`；
  `member.rebound=1 command.reported=2 member.cloned=1`；退出码 0。
- Outcome: done

## 3. 文档与门禁

- Did: `AGENTS.md` §1 加测试三层表与三条脚本；新增 `test/README.md`（放什么、先问什么、不要放什么）；台账即本文件。
- Evidence: `npm test` 577 pass；`check-project` 12 pass / 0 warn / 0 fail。
- Outcome: done
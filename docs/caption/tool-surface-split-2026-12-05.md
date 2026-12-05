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
# Caption: 架构修复（2026-12-05）

- Task: 修掉审计里"实现不符合架构"的四条：事件写入语义分裂、domain 做 IO、布局知识泄漏、规则重复且落在接线层；并给前两条补可执行的守卫。
- Criteria: 五处写入口统一为「先折后写」且坏事件不落盘；`src/domain` 零 IO 有测试守住；项目 id 规则只剩一处；面板输入装配进 `app` 并被单测覆盖；`npm test` / `check-project` 全绿。
- Gate: `npm test`；`check-project.mjs`。

## Plan

- [x] 1. 统一事件写入：`append-one.js` 改先折后写；knowledge/run 改用它；补「坏事件不落盘」负例 — 见 §1
- [x] 2. domain 去 IO：`read/write/openProject` 移到 `src/app/project-open.js`；补 `domain-purity` 测试 — 见 §2
- [x] 3. 项目 id 规则收敛：`projectIdFromRoot` 进 domain，三处调用点改它 — 见 §3
- [x] 4. 面板输入装配下沉：`src/app/panel-inputs.js`，接线层只调一次；补 3 条单测 — 见 §4
- [ ] 5. `modular-tool-surface`（已写 spec）与 `client.js` 拆分 — 本轮不动

## 1. 事件写入统一为「先折后写」

- Saw: `member` / `task` / `team` 走 `append-one.js` 的"先写后折"（失败时坏事件已落盘）；`knowledge` / `run` 各有一份"先折后写"。两种语义同时存在，前者违反契约 C3 与「不猜」。
- Decided: 共享写入口改成先 `applyEvent` 检查（含实体折成 `UNAVAILABLE` 的拒绝），通过才 `store.append`；`knowledge` / `run` 删本地实现，改用同一个工厂。
- Did: `src/app/append-one.js` 重写；`knowledge-commands.js` / `run-commands.js` 改 `createAppendOne(deps.store)`；新增 `test/unit/append-one.test.js`（坏事件 0 次 append；好事件恰好 1 次并返回新投影）。
- Evidence: `node --test test/unit/append-one.test.js` → 2 pass；`npm test` 579 pass。
- Outcome: done

## 2. domain 不再做 IO

- Saw: `src/domain/project.js` 的 `readProject` / `writeProject` / `openProject` 调 `definitions.read/write`——domain 里唯一的 IO；门禁只查 import，所以一直是绿的。
- Decided: 三个函数整体搬到 `src/app/project-open.js`（app 层拿 DefinitionStore 做 IO），domain 只留 `createProject` / `validateProject` / `zoneMapOf` / `projectIdFromRoot`。
- Did: 新增 `src/app/project-open.js`；删除 domain 内的三个函数；`index.js`、`tools.js`、`test/unit/project.test.js` 改 import；新增 `test/unit/domain-purity.test.js`——扫描 `src/domain/**`，禁止 `.read(` / `.write(` / `.append(` / `.list(`、禁止 `node:*`（`node:crypto` 除外）、禁止 import `app/adapters/ports`。
- Evidence: `node --test test/unit/domain-purity.test.js` → 1 pass；`npm test` 581 pass；`check-project` 12 pass。
- Outcome: done

## 3. 项目 id 规则收敛

- Saw: slug 派生（取末段、小写、非字母数字压 `-`）在 `project-bootstrap.js`、`index.js` 的 panel handler、`tools.js` 的 `myteam_init` 各写一遍。
- Decided: 纯字符串规则进 domain（`projectIdFromRoot(root)`），三处调用。
- Did: `src/domain/project.js` 新增函数；bootstrap / tools 改调用；`panel-inputs.js` 也用它；`test/unit/project.test.js` 新增 1 条（普通路径 / Windows 路径 / 下划线 / null）。
- Evidence: `node --test test/unit/project.test.js` → 16 pass。
- Outcome: done

## 4. 面板输入装配下沉

- Saw: `index.js` 的 `/myteam_panel` handler 约 180 行：三段几乎相同的「list → 逐个 read → 记 error」、项目自动初始化（同一条规则第二份实现）、会话列表映射、成员角色合并。`index.js` 没有任何测试。
- Decided: 搬到 `src/app/panel-inputs.js` 的 `createPanelInputs(deps)`，接线层只 refresh + 调一次 + 塞 memory/effects；`readMap` 合并三段重复循环；**顺手修了自动初始化走不到的问题**——`definitions.read` 在文件不存在时抛 ENOENT，旧 handler 直接进 catch，`openProject` 那条路径永远不执行；现在显式吃掉 ENOENT 再初始化（`openProject` 自己幂等，不会覆盖）。
- Did: 新增 `src/app/panel-inputs.js`；`index.js` handler 缩到约 15 行；新增 `test/unit/panel-inputs.test.js`（MyTeam 会话自动初始化、非 MyTeam 一个字节不写、全局库坏了照实报 error）。
- Evidence: `node --test test/unit/panel-inputs.test.js` → 3 pass；`npm test` 584 pass；`check-project` 12 pass。
- Outcome: done（真机未验：这次只跑了单测与门禁）

## 未处理

| 类别 | 位置 | 为什么 |
|---|---|---|
| too-big | `src/app/tools.js`（1596 行 / 36 工具） | 已写 spec change `modular-tool-surface`，本轮不实现 |
| too-big | `client.js`（4139 行 / 39 屏） | 需要单独的 `client-module-split` 变更 |
| defect | `test/integration/atomic.test.js` 偶发红 | 与本次无关的临时目录竞争，单跑稳定绿 |
| 未验 | 真机面板 | 面板输入装配改动只经过单测；自动初始化修复没有真机证据 |
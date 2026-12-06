# Caption: 按规格落地 project-scope-and-actions

- Task: 把 `docs/spec/changes/project-scope-and-actions` 的四条任务（项目级运行态按工作区隔离、旧布局迁移、
  全局/项目动作归属、建队与批量追加）逐条落地并给出可复核的证据。
- Criteria: 规格里的 3 条 ADDED + 1 条 MODIFIED 全部有场景级证据；`npm test`、`build-client --check`、
  `check-project` 三门禁全绿；台账每条计划项都有对应的 caption 条目。
- Gate: `npm test` && `node scripts/build-client.mjs --check` && `node <dsh-plugin-creator>/scripts/check-project.mjs <绝对路径>`
- Flow: 改代码（changing code）
- Approved: 2026-12-06，用户下达「进行开发」，并已在上一轮审阅 spec 变更（spec 由本会话写成、用户在提案问答中确认过方向）

## 起点（第一次读状态时核过，不是推测）

规格的 11 条任务里，1–6 与 9–10 **已经在工作树里实现了**（`file-table.js` / `project-runtimes.js` /
`test/integration/project-runtimes.test.js` 存在，`index.js` 已用 `createProjectRuntimes`，`wrapped.execute` 在），
但它们是在写规格之前做的，**没有按规格的场景逐条验过**。所以本台账把规格当作验收清单，
只补缺的、缺证据的，不重做已成立的。

## Plan

- [x] 1. 逐条核对规格场景与现有测试的对应关系，产出"已证 / 未证"清单，未证的写进下面各项 — 见 §1
- [x] 2. 补 `file-table` 单测（目录不存在时 `keys()` 为空、put/get/remove 往返、temp 残留不被列出）— 见 §2
- [x] 3. 补旧布局迁移的集成证据（`project.json` + `roles/*.json` 被复制、marker 写入、二次打开不重复）— 见 §3
- [ ] 4. 补"全局页无复制入口 + 项目页引入角色"的端到端证据（当前只有单测 + 一次真机点击） | 检查：真机记录 `.myteam/roles/<id>.json` 出现
- [ ] 5. 跑三门禁并记录输出 | 检查：三条命令各自 exit 0
- [ ] 6. 文档收口：`AGENTS.md` 记 `.myteam/` 布局与本轮结论；规格 `tasks.md` 勾选 | 检查：`check-project` 的 `docs:links` 绿

## Dispatch

| item | owner | paths | 结果 |
|---|---|---|---|
| — | — | — | 本轮不拆（同一批文件由我独占） |
## 1. 规格场景 × 证据盘点

- Saw: 规格 11 条任务里 1–6、9–10 在写规格**之前**就已经实现（`file-table.js` / `project-runtimes.js` /
  `test/integration/project-runtimes.test.js` 都在，`index.js` 已用 `createProjectRuntimes`，`wrapped.execute` 也在），
  但当时是按"功能能跑"验收的，没有对着规格的场景逐条验。
- Decided: 把规格当验收清单，只补缺的和缺证据的，不重做已成立的；盘点结果写进台账，未证项变成计划项。
- Did: 逐条比对 `specs/project-scope.md` / `specs/panel-client.md` 的场景与仓库里现有的测试。
- Evidence（盘点表）：

| 场景 | 证据 | 状态 |
|---|---|---|
| 两个工作区互不可见 | `test/integration/project-runtimes.test.js` 第 1 条 | 已证 |
| 事件落盘位置 | 同上（断言各自 `.myteam/events/`） | 已证 |
| 宿主重启后仍在 | 真机：沙盒重启后团队页 `rev 1`、团队「追加验证队」仍在（§7 旧台账） | 已证 |
| 首次打开旧工作区 | 无（只有实现，没有测试） | **未证 → 计划 3** |
| 第二次打开不重复迁移 | 无 | **未证 → 计划 3** |
| 越界写入被拒 / 别的工作区放行 | `project-runtimes.test.js` 第 1 条的后半段 | 已证 |
| 全局页没有复制入口 | `test/unit/client-view-definitions.test.js` 两条 + 真机 `hasCopy=false` | 已证 |
| 复制从项目发起 | 单测 + 真机（`.myteam/roles/product.json` 出现） | 已证 |
| 从蓝图建队 / 写集冲突拒生成 / 从全局角色选配 | `client-view-definitions.test.js` + `client-view-team.test.js` + 真机 | 已证 |
| 空项目也能建队 | `client-view-team.test.js`「空团队态仍有新建按钮」 | 已证 |
| 批量追加只出 appoint | 单测 + 真机（追加向导生成） | 已证 |
| 追加后成员真的在册 | 真机：`成员已聘任 member-2-16505837`，团队页 `1 名在册` | 已证 |
| 队长执行建队指令 | 真机：`team-1-c66354a5` 落在 `.myteam/events/`（根因是 `execute` 未包，已修） | 已证 |

- Outcome: done（两条未证项转成计划 3；`file-table` 本身无单测，转成计划 2）

## 2. file-table 单测

- Saw: `src/adapters/file-table.js` 是新的存储底座，但只有 `project-runtimes` 的间接覆盖，没有直接单测。
- Did: 新增 `test/integration/file-table.test.js` 三条：目录不存在 `keys()` 为空 / `get` 返回 undefined；
  put→get 往返、同 key 覆盖不产生第二个文件；`remove` 后消失，且崩溃残留的 `.tmp` 不出现在 `keys()`。
- Evidence:
  - 三条全绿（`node --test test/integration/file-table.test.js` → pass 3 / fail 0）。
  - **验红**：把 `keys()` 里的 `.endsWith('.json')` 过滤去掉（让 `.tmp` 也进列表）→ 第 3 条立刻红；
    恢复后重新绿。守卫不是装饰。
- Outcome: done

## 3. 旧布局迁移的集成证据

- Saw: `project-runtimes.js` 的 `migrateLegacyLayout` 有实现（复制 `project.json` + `roles/*.json`、写 `.layout.json`）、
  但没有任何测试断言"复制了什么、旧文件是否保留、第二次是否重复复制"。
- Did: 新增 `test/integration/project-migration.test.js` 两条：
  1. 根级 `project.json` + `roles/engineer.json` → `.myteam/` 下出现同名副本、`.layout.json` 写成 `.myteam/v1`、
     旧文件仍在；改了 `.myteam/project.json` 后再打开，不会被旧文件覆盖；
  2. 已迁移过的工作区：改了 marker 与 `.myteam/project.json`、又把旧文件改成别的内容，重新打开后 `.myteam/project.json` 保持新内容。
- Evidence: `node --test test/integration/project-migration.test.js` → pass 2 / fail 0。
- Outcome: done

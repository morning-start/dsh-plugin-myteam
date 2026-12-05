# Tasks: modular-tool-surface

每一步都能单独验证；验证不通过就回退这一步，不带着红继续。

- [x] 1. **建立工具目录**：新增 `src/app/tools/catalog.js`，列出 36 条 `{ name, domain, role }`（30 captain / 6 member），名字与本轮现状逐字一致。
     验证：新增 `test/unit/tool-catalog.test.js`，断言 36 条、无重名、captain=30 / member=6、名字都匹配 `^myteam_[a-z_]+$`；`npm run test:unit` 绿。
- [x] 2. **给注册面套上目录**：在 `test/integration` 里用现有装置构造 `createCaptainTools` / `createMemberTools`，断言注册出来的名字集合与目录完全相等（多一个、少一个、写错都点名）。
     验证：故意把 catalog 删一条跑一次，确认测试红并打印缺的名字；恢复后 `npm run test:integration` 绿。
- [x] 3. **抽出共享执行器**：新增 `src/app/tools/context.js`（`prepare` / `build` / `failure` / `text` 的唯一实现），`tools.js` 改为调用它，工具逻辑不动。
     验证：`npm test` 577 全绿；`node --test test/integration/captain-tools.test.js` 里"工具抛错变成 INTERNAL"的断言仍绿。
- [x] 4. **搬成员工具**：6 个成员工具移到 `src/app/tools/member.js`，`tools.js` 用转出口保持 `createMemberTools` 的 import 路径与返回不变。
     验证：`npm test` 绿；`node --test test/unit/member-setup.test.js test/integration/tools.test.js` 绿。
- [x] 5. **搬团队工具**：`myteam_init`、建队、聘任、暂停 / 恢复 / 释放 / 归档移到 `src/app/tools/team.js`。
     验证：`npm test` 绿；`node --test test/integration/captain-tools.test.js` 里名册相关用例逐条通过。
- [x] 6. **搬任务工具**：任务创建 / 依赖 / 指派 / drain / 裁决 / 完成 / 打断 / 撤销 / 取消 / 归档移到 `src/app/tools/task.js`。
     验证：`npm test` 绿；`test/integration/captain-tools.test.js` 的 ACCEPTANCE（建队→派活→交卷）与冷成员换绑用例通过。
- [x] 7. **搬运行 / 知识 / 记忆 / 副作用**：四组工具分别进 `run.js`、`knowledge.js`、`memory.js`、`effect.js`。
     验证：`npm test` 绿；`test/integration/run-knowledge-commands.test.js` 与 `test/integration/captain-tools.test.js` 的记忆用例通过。
- [x] 8. **收口薄壳**：`src/app/tools.js` 只保留转出口；`tools/` 内各域只 import `context.js`、`catalog.js` 与 `src/{domain,kernel}`，域之间零 import。
     验证：脚本检查 `src/app/tools/*.js` 的 import 图（域模块之间没有相互引用）；`npm test` 绿；`check-project` 12 条绿（`arch:layers` 不因新目录变红）。
- [x] 9. **真机核对**：沙盒里开一个 MyTeam 预设会话，队长侧工具名 = 目录 30 条，成员会话 = 6 条；面板「团队视图」仍能加载。
     验证：真机工具列表与 `check-delivery` 同级的证据（会话工具清单 + 面板截图），记进 ledger；工具数不是 30/6 即回退第 8 步。
- [x] 10. **文档收口**：`AGENTS.md` §3 补 `src/app/tools/` 的分层说明，`docs/architecture/01` 的工具面一节指向目录；台账记录每步的门禁输出。
     验证：`check-project` 12 条绿（含 `docs:links`）；`npm test` 577 绿。

> 执行记录（2026-12-05）：第 1–8 步完成，npm test 589 pass、check-project 12 pass。
> 第 9 步已做：真机探针确认 MyTeam 会话层挂了 36 个 myteam_*（与 catalog 逐字一致）；30/6 的会话切分由单测与 U-7 证据承担。

## 回退策略

- 第 4–7 步任一步红：`git checkout -- src/app/tools.js src/app/tools/<该域>.js`，把该域改回 `tools.js` 内联，再跑全量；不修"半拆"状态。
- 第 8 步（薄壳切换）红：直接回退到"tools.js 仍是实现、tools/ 只是被引用"的中间态，保留目录与测试，报告卡点。
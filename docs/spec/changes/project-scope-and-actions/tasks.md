# Tasks: project-scope-and-actions

按顺序做；每一步单独验证，红了回退这一步，不带半改状态往下走。

- [ ] 1. **文件表**：`src/adapters/file-table.js` —— 一 key 一文件的 `put` / `get` / `keys` / `remove`，
      写入走 temp + rename；缺目录时 `keys()` 返回空数组而不是抛。
      验证：单测断言写入后能读回、`keys()` 列出 key、删除后消失、目录不存在时返回空。
- [ ] 2. **按根运行时**：`src/adapters/project-runtimes.js` —— `ensure(root)` / `withRoot(root, fn)` /
      `definitionsFor` / `rolesFor` / `store` / `projection` / `guard` / `guardFor(execution)` / `recentEvents` / `refresh`。
      验证：`test/integration/project-runtimes.test.js` 两条——两个根各自写事件后 A 有团队、B 为空且事件文件各在各的
      `.myteam/events/`；同一个根打开两次复用同一份投影。
- [ ] 3. **守卫按工作区**：`guardFor(execution)` 用会话 id 现查工作区再取那份投影。
      验证：A 的成员越界写被拒且理由含允许 zone；B 的会话同一写放行（同一条测试里断言两种会话）。
- [ ] 4. **接线**：`index.js` 用 `createProjectRuntimes` 替换 `createRuntime`；工具与命令注册经
      `wrapTool` / `wrapCommand` 先 `ensure` 再 `withRoot`；`tools.guard` 改传函数。
      验证：`npm test` 全绿；`check-project` 12 条绿（`arch:layers` 允许 adapters 新增文件）。
- [ ] 5. **执行入口绑定**（回归项）：`wrapTool` 必须同时包 `execute(args, exec)` 与 `run`，用 `exec.agent.id` 取根。
      验证：真机在队长会话里调用 `myteam_create_team` 成功、事件落 `<workspace>/.myteam/events/`；
      若只包 `run`，同一调用会返回 `PROJECT_NOT_INITIALIZED`——把这条作为负例写进台账。
- [ ] 6. **旧布局迁移**：`ensure(root)` 时若无 `.myteam/.layout.json`，复制 `project.json` 与 `roles/*.json`
      进 `.myteam/`（目标存在则跳过），写 marker。
      验证：准备一个只有根级 `project.json` 的工作区，打开后 `.myteam/project.json` 与 marker 出现、旧文件仍在；
      第二次打开不再复制，且改了 `.myteam/project.json` 后不会被覆盖。
- [ ] 7. **全局页去掉复制**：`definitionActions` 删掉 copy，非内置只留「下架」；全局副标题改成"要在项目里用，
      从项目的定义页引入或在团队页建队"。
      验证：单测断言全局角色卡不再出现「复制到项目」（内置 / 非内置各一条）；真机全局页 `hasCopy=false`。
- [ ] 8. **项目侧引入角色**：项目定义页「从全局库引入角色」，只列"全局有、项目没有"的角色，点「引入」调
      `/myteam_global_copy {"kind":"role","id":…,"to":"project"}`。
      验证：单测断言列表只含缺失角色、点击发出正确命令；真机点「引入」后 `.myteam/roles/<id>.json` 出现，
      项目角色数 +1，提示里带目标路径。
- [ ] 9. **建队向导**：团队页 `新建团队 ▾`（手动 / 从蓝图构建 / 从全局角色选配）+ 空团队态仍渲染入口；
      产出可复制指令，写集撞车 / 角色缺失 / teamId 为空在本地拒绝。
      验证：单测覆盖三种来源各一条 + 撞车负例 + 空团队态；真机空项目里菜单三项可开，蓝图来源生成
      create + appoint，`window.__errs` 为空。
- [ ] 10. **批量追加**：团队卡「批量追加」开向导的 append 模式；`buildBlueprintInstructions({append:true})`
      跳过 create、appoint 从 1 编号、标题改成"追加到已有团队"。
      验证：单测断言 append 输出不含 `myteam_create_team` 且编号从 1；真机点「批量追加」显示目标 teamId 与在册成员。
- [ ] 11. **真机闭环**：队长在会话里执行面板生成的追加指令。
      验证：成员出现在该团队名册里（写集按角色正确显示），团队页成员数从 0 变 1，`rev` 递增。

## 回退策略

- 第 2–4 步做坏：`index.js` 回到"开机开一个 storageDomain"的实现，保留 `file-table.js` 不动（它可独立使用）。
- 第 6 步迁移做坏：删掉 `.myteam/.layout.json` 即可重跑；迁移只复制不删除，旧文件永远还在。
- 第 7–10 步任一屏做坏：只回退该页的视图改动，不碰服务端；面板指令生成失败时用户能看到错误，不会静默写坏数据。
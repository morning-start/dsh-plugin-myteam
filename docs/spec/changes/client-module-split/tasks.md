# Tasks: client-module-split

按顺序做；每一步单独验证，红了回退这一步，不带半拆状态往下走。

- [ ] 1. **冻结基线**：写 `docs/caption/client-baseline-2026-12-05.md`，记录十个导航页 + 任务详情 + 成员详情 + 角色详情在真机上的基线（文字骨架与关键计数），截图放 `docs/caption/`。
     验证：文件与截图存在；每一屏都有"能用来判等价"的具体文案（不是"看起来一样"）。
- [ ] 2. **纯函数层**：把时间/计数/hash 短写/chips 文本抽到 `client/format.js`，NAV / BUCKETS / 文本常量抽到 `client/nav.js`。
     验证：新增 `test/unit/client-format.test.js` 覆盖边界（空值、0、超长文本）；`npm run test:unit` 绿。
- [ ] 3. **宿主调用与状态**：`client/runtime.js`（execute 解包、命令 action）与 `client/state.js`（会话 id、缓存、轮询）。
     验证：`test/unit/client-runtime.test.js` 用假 ctx 断言：`{ok:true,value}` 正常返回、`{ok:false}` 抛/回错误、轮询间隔 5000ms 不变。
- [ ] 4. **样式与通用组件**：CSS 字符串进 `client/theme.js`（`STYLE_ID` 不变）；chip 条、卡片、空态、错误卡、骨架、InstructionCard 进 `client/components/`。
     验证：`test/unit/client-components.test.js` 用假 `h` 渲染每个组件，断言 class 名与文本与基线一致。
- [ ] 5. **视图逐页搬**（每搬一页跑一次门禁）：overview → approval → tasks（含 lanes、detail、new）→ runs → team（含 roster、member detail）→ knowledge → memory → definitions（含 global roles / blueprints / workflows）→ settings → audit。
     验证：每页新增 `test/unit/client-view-<page>.test.js`，用同一份 fixture 断言页面标题、计数、空态；`npm test` 绿。
- [ ] 6. **入口收口**：`client.js` 变为生成物；`client/entry.js` 只保留 `window.__ModuleLoader__.load` + factory 装配（PANEL_ID / PANEL_PROJECT_ID 注册不变）。
     验证：`npm run test:integration` 里 `tool-catalog` 同级的 `client-entry` 断言——模块 id、两处注册名、`STYLE_ID` 与基线一致。
- [ ] 7. **构建脚本**：`scripts/build-client.mjs` 按依赖顺序拼接并生成 `client.js`；`--check` 只比较不写。
     验证：`npm run build:client` 后 `git diff --exit-code client.js`；手改模块不重新生成时 `node scripts/build-client.mjs --check` 退出码非 0 且点名 `client.js`。
- [ ] 8. **门禁接线**：`npm test` 里加入 `--check`（或新脚本 `npm run test:client-build`）与 `check-project` 一起跑；AGENTS §1 写清新命令。
     验证：故意改一个模块不重新生成 → 门禁红；恢复后全绿。
- [ ] 9. **真机回归**：`dev` 沙盒 + CDP 逐屏对照第 1 步基线；至少覆盖：侧栏全局视图、会话团队视图、任务看板、成员详情、标准会话的"不可用"。
     验证：截图与基线逐屏对照记录进台账；有任何一屏文案/布局差异即回退第 5 步对应页。
- [ ] 10. **文档收口**：`docs/architecture/01` L3 写客户端目录与生成物；`package.json` 的 `files` 加 `client/`；台账记录每步门禁输出。
     验证：`check-project` 12 条绿（含 `bundle:files-listed`）；`npm test` 全绿。

## 回退策略

- 第 5 步某页搬坏：把该页改回 `client.js` 内联实现，删掉对应模块与测试，再跑全量；不修"半页在模块、半页在生成物"。
- 第 7 步生成物对不上：先停止搬页，修 `build-client.mjs` 的拼接顺序与外壳；生成物与源码不一致时不允许提交。
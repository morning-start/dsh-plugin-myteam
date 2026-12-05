# Caption: 客户端按模块拆分（client-module-split）

- Task: 按已写好的 spec `docs/spec/changes/client-module-split/` 实施：把 `client.js` 的 4139 行拆成模块，生成单一 `client.js` 产物，行为不变。
- Criteria: 十个导航页 + 任务 / 成员详情行为与基线一致；视图可在 Node 里用 fixture 渲染；`client.js` 是生成物且门禁能查出过期；两条门禁绿。
- Gate: `npm test`；`check-project.mjs`；`node scripts/build-client.mjs --check`；真机逐屏对照基线。
- Flow: 改代码（先建基线，再逐页搬，最后接生成物）
- Approved: 用户 2026-12-05「继续吧」（实施已写好的 spec）；本轮 goal 服务不可用（direct human turn 限制），按台账推进。

## Plan

- [x] 1. 真机基线：十页 + 任务/成员/角色详情的文案骨架与截图 — 见 §1（角色详情没截到：定义页 0 个角色）
- [ ] 2. 纯函数层：`client/format.js`、`client/nav.js` + 单测 — 检查：`test/unit/client-format.test.js` 绿
- [ ] 3. 宿主调用与状态：`client/runtime.js`、`client/state.js` + 单测 — 检查：假 ctx 下 `{ok,value}` 解包与 5000ms 轮询断言
- [ ] 4. 样式与通用组件：`client/theme.js`、`client/components/` + 渲染测试 — 检查：class 名与文本对基线
- [ ] 5. 视图逐页搬：overview → approval → tasks → runs → team → knowledge → memory → defs → settings → audit — 检查：每页 fixture 渲染测试 + `npm test`
- [ ] 6. 入口收口：`client.js` 生成物，`client/entry.js` 只装配 — 检查：模块 id / 两个注册名 / STYLE_ID 与基线一致
- [ ] 7. 构建脚本：`scripts/build-client.mjs` 生成与 `--check` — 检查：改模块不生成时 `--check` 非 0 并点名 `client.js`
- [ ] 8. 门禁接线 + AGENTS 命令 — 检查：故意过期时门禁红
- [ ] 9. 真机回归：逐屏对照第 1 步基线 — 检查：台账记录每屏差异
- [ ] 10. 文档收口：架构 L3、`package.json` files、台账 — 检查：`check-project` 12 条绿
## 1. 真机基线

- Saw: 拆分前没有任何"什么算等价"的记录；`client.js` 也没有能在 Node 里跑的渲染测试。
- Did: 起 `dev` 沙盒（DSH_HOME=tmp/sandboxes/dev/home）+ Edge CDP，进入会话「初始化并创建三人团队」的
  「团队视图」，逐页点了十个导航页并记录文案骨架；另点开任务卡片与成员卡片记详情；再从侧栏 MyTeam 记全局视图。
  截图落 `docs/caption/client-baseline-2026-12-05-*.png`，骨架落 `client-baseline-2026-12-05.md`。
- Evidence: 十页文字全部取到（含空态：运行 / 知识 / 记忆 / 定义 roles）；任务详情与成员详情取到；
  全局视图取到（3 个内置角色、蓝图 1、工作流 1）。快照基线：`1 团队 / 4 成员 / 3 任务 / rev 22`。
- 没取到：角色详情（定义页 0 个角色定义，没有可点卡）；标准会话的「团队视图不可用」（本轮没有标准会话）。
  两者都写进基线文档的"没取到的基线"，实现期用代码路径 + 造数据补。
- Outcome: done

# Caption: 客户端按模块拆分（client-module-split）

- Task: 按已写好的 spec `docs/spec/changes/client-module-split/` 实施：把 `client.js` 的 4139 行拆成模块，生成单一 `client.js` 产物，行为不变。
- Criteria: 十个导航页 + 任务 / 成员详情行为与基线一致；视图可在 Node 里用 fixture 渲染；`client.js` 是生成物且门禁能查出过期；两条门禁绿。
- Gate: `npm test`；`check-project.mjs`；`node scripts/build-client.mjs --check`；真机逐屏对照基线。
- Flow: 改代码（先建基线，再逐页搬，最后接生成物）
- Approved: 用户 2026-12-05「继续吧」（实施已写好的 spec）；本轮 goal 服务不可用（direct human turn 限制），按台账推进。

## Plan

- [x] 1. 真机基线：十页 + 任务/成员/角色详情的文案骨架与截图 — 见 §1（角色详情没截到：定义页 0 个角色）
- [x] 2. 纯函数层：`client/format.js`、`client/nav.js` + 单测 — 见 §2
- [x] 3. 宿主调用与状态：`client/runtime.js`、`client/state.js` + 单测 — 见 §3
- [x] 4. 样式与通用组件：`client/theme.js`、`client/components/` + 渲染测试 — 见 §4
- [x] 5a. overview（含 StatCards）→ `client/views/overview.js` — 见 §5
- [x] 5b. approval + run-detail（批准流）→ `client/views/approval.js`、`run-detail.js` — 见 §6
- [x] 5c. tasks 看板 / 泳道 / 依赖图 / 新建表单 → `client/views/tasks.js` — 见 §7
- [x] 5d. task-detail（含裁决卡与发布卡）→ `client/views/task-detail.js` — 见 §8
- [x] 5e. runs 列表 → `client/views/runs.js` — 见 §9（详情已在 5b 搬）
- [x] 5f. team（名册树 / 子代理 / 建队与聘成员表单）→ `client/views/team.js` — 见 §10
- [x] 5g. member-detail（子代理记录）→ 同 `team.js` — 见 §10
- [x] 5h. knowledge（列表 / 详情）→ `client/views/knowledge.js` — 见 §11（提案入口在面板表单外）
- [x] 5i. memory → `client/views/memory.js` — 见 §12
- [x] 5j. defs（项目角色 / 全局库 / 蓝图 / 工作流 / 角色详情）→ `client/views/definitions.js` — 见 §15
- [x] 5k. settings → `client/views/settings.js` — 见 §14
- [x] 5l. audit → `client/views/audit.js` — 见 §13
- [x] 6. 入口收口：`client.js` 生成物，`client/entry.mjs` 只装配 — 见 §16
- [x] 7. 构建脚本：`scripts/build-client.mjs` 生成与 `--check` — 见 §17
- [x] 8. 门禁接线 + AGENTS 命令 — 见 §17
- [x] 9. 真机回归：逐屏对照第 1 步基线 — 见 §18（发现并修掉 `h is not a function`）
- [x] 10. 文档收口：架构 L3、`package.json` files、台账 — 见 §18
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

## 2. 纯函数层搬出 client.js

- Saw: `client.js` 里 NAV / BUCKETS / 三张状态中文表 / shortId / timeOf / statusDot 都是工厂内的常量与纯函数，
  没有独立文件，也没法在 Node 里 import——这是"能拆的最小一层"。
- Did: 新增 `client/format.js`（shortId / timeOf / statusDot / 三张状态表）与 `client/nav.js`（NAV / BUCKETS），
  逐字照搬现有实现；新增 `test/unit/client-format.test.js`（6 条）与 `test/integration/client-parity.test.js`
  （比对 client.js 里是否仍带同样的常量——生成物接上之前防止两边漂移）；`package.json` 的 `files` 加 `client/`
  （`bundle:files-listed` 立刻红了，说明这条守卫生效）。
- Evidence:
  - `node --test test/unit/client-format.test.js test/integration/client-parity.test.js` → 7 pass。
  - 守卫验红：把 `format.js` 的 `active` 改成 `X` 后 parity 测试报 `client.js lost status active`（2 fail）；改回后 7 pass。
    注意：恢复时 `git checkout` 不适用（文件尚未入库），改用脚本写回，已确认 `active` 仍是「在册」。
  - `npm test` → 596 pass / 0 fail；`check-project` → 12 pass / 0 warn / 0 fail。
- Outcome: done

## 3. 宿主调用与本地状态

- Saw: `useSnapshot` 与六个动作各自复制了一遍「拿 remote → execute → 判 {ok,value} → 取 result → 判 kind」；
  会话 id 的优先级、`stamp/rev` 去重、5000ms 轮询都埋在 React 函数里，Node 里测不到。
- Decided: 把通道收进 `client/runtime.js`（`panelLine` / `executeLine` / `unwrap` / `readSnapshot` / `runPanelAction` / `readCommand`），
  把会话与去重规则收进 `client/state.js`（`POLL_MS` / `resolveSessionId` / `sameSnapshot` / `createSessionMemory`）。
  失败文案逐条照旧：快照「…返回的键：…」、动作「宿主没有返回执行结果（命令未解析）」、记录「宿主没有返回结果」。
- Did: 新增两个模块 + `test/unit/client-runtime.test.js`（6 条）+ `test/unit/client-state.test.js`（4 条）。
- Evidence:
  - `node --test test/unit/client-runtime.test.js test/unit/client-state.test.js` → 11 pass。
  - 守卫验红：`POLL_MS` 改 4000 → state 测试 1 fail（actual 4000）；改回 5000 → 4 pass。
  - `npm test` → 607 pass / 0 fail；`check-project` → 12 pass / 0 warn / 0 fail。
- 说明：这两个模块尚未被 `client.js` 引用（第 6 步接生成物时才接线）；现在与基线不冲突，靠第 2 步的 parity 测试避免两边漂移。
- Outcome: done

## 4. 样式表与通用组件

- Saw: CSS 是 22KB 的模板字符串，和 Icon / Skeleton / ErrorCard / ChipRow / Unavailable / EmptyProject /
  InstructionCard 一起长在工厂里；InstructionCard 依赖 `useState`，也塞在同一个闭包里。
- Decided: `client/theme.js` 只导出 `STYLE_ID` 与逐字 CSS；`client/components/core.js` 用
  `makeCoreComponents({ h, useState })` 构造七个组件——生成物里 `h/useState` 由宿主注入，测试里传假实现，
  不需要 React / jsdom。只搬逐字相同的实现（class 名、文案、嵌套顺序不改）。
- Did: 新增 `client/theme.js`、`client/components/core.js`、`test/unit/client-components.test.js`（8 条），
  并在 `test/integration/client-parity.test.js` 加 CSS 逐字比对。
- Evidence:
  - `node --test test/unit/client-components.test.js` → 8 pass；`client-parity` 2 pass。
  - 守卫验红：theme.js 的 `.mt-root{` 后加一个空格 → parity 报 `theme.js and client.js stylesheets drifted`；
    改回后 10 pass（两个文件一起）。
  - `npm test` → 616 pass / 0 fail；`check-project` → 12 pass / 0 warn / 0 fail。
- 说明：组件模块同样尚未接入 `client.js`（第 6 步接线）；InstructionCard 在测试里只验证初始渲染，
  交互（生成 / 复制）留给真机回归与后续视图测试。
- Outcome: done

## 5. 视图 5a：概览（含 StatCards）

- Saw: 概览页依赖 `StatCards`、`Unavailable`、`statusDot`、`STATUS_ZH`；数据只读快照，动作只有 `go(page)`。
  10 个页面风格差异大，一次搬完无法逐页判等价——把原计划第 5 项拆成 5a–5l，一页一提交。
- Did: 新增 `client/views/overview.js`（`renderOverview({ h, snapshot, go, ui })` + `StatCards`），
  新增 `test/fakes/client-snapshot.js`（按 2026-12-05 基线造 1 队 4 人 3 任务）与 `test/fakes/fake-h.js`（假 h / textOf / byTag），
  新增 `test/unit/client-view-overview.test.js`（5 条：计数、团队卡、计划横幅、空团队指引、go 路由）。
- Evidence: `node --test test/unit/client-view-overview.test.js` → 5 pass；`npm test` → 621 pass / 0 fail；
  `check-project` → 12 pass / 0 warn / 0 fail。
- 说明：视图模块尚未接入 `client.js`（第 6 步接线）；`ui` 通过参数注入，视图之间不互相 import。
- Outcome: done

## 6. 视图 5b：待确认页 + Run 详情（批准流）

- Saw: 「待确认」页三块（计划 / 知识提案 / 待处理命令）是纯展示；两步批准状态（`confirmingId/busy/error`）
  由入口持有。批准按钮也在 `RunDetail` 里出现，两边共用同一组回调——所以这两个视图一起搬，避免接线时各搬一半。
- Did: 新增 `client/views/approval.js`（`renderApproval(props)`）与 `client/views/run-detail.js`（`renderRunDetail(props)`），
  逐字照搬；新增 `test/unit/client-view-approval.test.js`（5 条）与 `test/unit/client-view-run-detail.test.js`（4 条）；
  fixture 的 `board.tasks` 补上（详情页任务映射从那里查状态，之前 fixture 只有列）。
- Evidence:
  - `node --test test/unit/client-view-approval.test.js test/unit/client-view-run-detail.test.js` → 9 pass。
    approval：空态、计划批准两步 + id 路由、confirming 忙碌禁用、知识提案 + 待处理命令、错误行；
    run-detail：头部 / 定义快照 / 任务映射、批准只在 planned、忙碌禁用 + 错误、空映射空态。
  - `npm test` → 630 pass / 0 fail；`check-project` → 12 pass / 0 warn / 0 fail。
- 说明：`runs` 列表页仍归 5e；本条目只搬了详情，所以计划里 5e 的范围收窄为「运行列表」。
- Outcome: done

## 7. 视图 5c：任务页三视图 + 新建表单

- Saw: 任务页自己持六个视图状态（mode / linkMode / linkFrom / linkOutput / creating / showArchived），
  看板列按 `board.columns` 过滤归档，泳道按成员分组，依赖图用层级算法排 SVG；新建表单是"生成指令"而不是提交。
  另外发现 fixture 的 `board.columns` 写成了对象数组（真实快照是 id 字符串数组），导致看板列全空——测试先抓到了。
- Did: 新增 `client/views/tasks.js`：`renderTasks`（看板 + 归档开关 + 三视图切换）、`TaskLanes`、`TaskGraph`、
  `renderTaskNewForm`；新增 `test/unit/client-view-tasks.test.js`（7 条）；fixture 修正 `board.columns` 为字符串数组、
  给任务补 `view`。
- Evidence:
  - 测试首轮 3 red：看板列 0、卡片找不到、图标题截断断言写错；分别证明列过滤、卡片交互、`shortTitle` 三条路径真的被断言到。
  - 修正后 `node --test test/unit/client-view-tasks.test.js` → 7 pass：
    看板头（3 个任务 / 0 个在跑 / 六个列）、卡片短号 + zone + 负责人 + 点击、归档计数只在有归档时出现、
    泳道 5 行（4 成员 + 未指派）、依赖图 2 节点 1 边 + 长标题截断 + 空态、连线模式走 onPick / 普通模式走 onOpen、
    新建表单 5 个字段 + 空标题本地校验。
  - `npm test` → 637 pass / 0 fail；`check-project` → 12 pass / 0 warn / 0 fail。
- 说明：依赖图的连线回调（生成 `myteam_task_dep` 指令）在入口接线；本轮只验证"点节点会回调"。
- Outcome: done

## 8. 视图 5d：任务详情（证据 / 尝试 / 裁决 / 发布）

- Saw: 详情页有五块数据（验收 / 证据按 attempt 分组 / 尝试 / 裁决历史 / 依赖），两个"生成指令"块：
  发布卡只在 `done` 出现且 `requestKey` 要把版本号里的点换掉（存储键只允许 `[A-Za-z0-9_-]`）；
  裁决卡只在 `gate` 出现，`attemptId` 默认最近一次尝试，理由必填。
- Did: 新增 `client/views/task-detail.js`（`renderTaskDetail` + `renderVerdictPanel`），新增
  `test/unit/client-view-task-detail.test.js`（7 条）。
- Evidence:
  - `node --test test/unit/client-view-task-detail.test.js` → 7 pass：
    头部身份行（状态 / P1 / zone / 负责人 / 尝试数）、验收 + 证据分组 + 尝试列表、四块空态文案、
    裁决历史 + 依赖短号、发布卡只在 done 且 `release_task-10-0f6ac0db_v0_1_0`（点已换成下划线）+ settle 提示、
    gate 时裁决卡默认 `attempt-2` + 空理由被拦、无 attempt 时空 attemptId 被拦。
  - `npm test` → 644 pass / 0 fail；`check-project` → 12 pass / 0 warn / 0 fail。
- 说明：裁决 / 发布的输出框与复制按钮尚未接入口（第 6 步接线），本轮只验证"生成的内容对、校验先拦"。
- Outcome: done

## 9. 视图 5e：运行列表

- Saw: 列表比详情简单：每卡算 `done / 映射任务数` 的百分比进度，三个 rev 直接展示；空态给出 `myteam_run_create` 提示。
- Did: 新增 `client/views/runs.js`（`renderRuns({ h, snapshot, onOpen, ui })`）与 `test/unit/client-view-runs.test.js`（4 条）。
- Evidence:
  - `node --test test/unit/client-view-runs.test.js` → 4 pass：空态、头部计数（3 / 2 / 1）、
    卡片身份 + 条件 + 进度 50% + 三个 rev + 点击路由、无 taskMap 时 0% 与「（未写完成条件）」。
  - `npm test` → 648 pass / 0 fail；`check-project` → 12 pass / 0 warn / 0 fail。
- Outcome: done

## 10. 视图 5f + 5g：团队页、成员卡、成员详情、名册树、子代理区

- Saw: 团队页交互最密：建队 / 聘成员用 `InstructionCard` 生成指令，解散是两步确认，名册卡与名册树两种视图，
  成员卡整卡可点、页脚 gen/子成员/hash，成员详情还有"看子代理记录"的异步读取与暂停提示。
  成员卡与名册树对 `member.role` / `patterns` / `readSet` / `children` 等快照字段有隐含要求，fixture 之前缺这些字段。
- Did: 新增 `client/views/team.js`：`renderTeam`、`MemberCard`、`RosterTree`、`Subagents`、`renderMemberDetail`；
  新增 `test/unit/client-view-team.test.js`（9 条）；fixture 的成员补上 `role`（人设 / allow / deny / skills / hash）、
  `patterns`、`readSet`、`children`、`hasSession`、`doing`、`depth`，团队补 `captain`、快照补 `subagents`。
- Evidence:
  - 测试首轮 2 red：成员卡 0 张、名册树 0 行——原因是假 `h` 不会展开函数组件、且 `mt-tr-meta` 被前缀匹配误算；
    修正为按组件类型计数与按类名首段匹配后见真值（成员卡 4、名册行 5）。
  - `node --test test/unit/client-view-team.test.js` → 9 pass：
    团队头（1 团队 / 4 成员 / 4 可接活）、空团队、成员卡身份 + 在做的事 + chips + 点击、已释放成员、
    解散 ask→confirm/cancel + 错误行、名册树 5 行且子成员挂在父下、子代理区 0 个 + 宿主限制说明 + 单项行、
    成员详情（快照 / 在做的事 / 写集 / 读集 / 记录）、只读成员 + 未 spawn + 暂停横幅与读集 1 条。
  - `npm test` → 657 pass / 0 fail；`check-project` → 12 pass / 0 warn / 0 fail。
- 说明：聘任表单要 `snapshot.roles`（fixture 里是空数组，表单能渲染但 choices 为空）；子代理「看记录」的异步展开
  依赖真入口的 useState，本轮只验证按钮存在，展开与错误分支留给第 9 步真机回归。
- Outcome: done

## 11. 视图 5h：知识列表与详情

- Saw: 知识页按四个状态分组，只有非空分组才渲染；提案横幅只在有待采纳时出现；
  详情要把 `proposedBy/adoptedBy` 三种 actor（member / captain / human）翻译成人话，证据与来源任务列 id。
- Did: 新增 `client/views/knowledge.js`（`renderKnowledge`、`KnowledgeCard`、`renderKnowledgeDetail`）与
  `test/unit/client-view-knowledge.test.js`（6 条）。
- Evidence:
  - 首轮 1 red：断言 `→ knowledge-3-cccc` 时卡片没被展开——假 `h` 不调用函数组件（与团队页同一个坑）；
    改成直接渲染 `KnowledgeCard` 后通过，页面级测试只断言分组头。
  - `node --test test/unit/client-view-knowledge.test.js` → 6 pass：空态、计数 + 提案横幅、卡片字段 + 点击、
    superseded 指向、详情 actor/ids/正文、（无）与（没有正文）与队长 actor。
  - `npm test` → 663 pass / 0 fail；`check-project` → 12 pass / 0 warn / 0 fail。
- 说明：面板没有"新建知识提案"表单（提案是成员/队长的工具动作），所以本页只有列表与详情。
- Outcome: done

## 12. 视图 5i：记忆

- Saw: 记忆页先判"存储没打开 / 读不到"（不能显示成空），再按 bank 分组；每个 bank 只展示最近 5 条，
  页脚按 `archivedAt` / `writers` 说明还能不能写。
- Did: 新增 `client/views/memory.js`（`renderMemory`）与 `test/unit/client-view-memory.test.js`（4 条）。
- Evidence:
  - 首轮 1 red：成员 bank 断言的兜底标题没生效——fixture 里 bank 自带 `title`，兜底分支没走到；
    改成 `title: undefined` 后通过，说明"标题兜底"这条路径确实被测到。
  - `node --test test/unit/client-view-memory.test.js` → 4 pass：关闭/读不到、空 bank 指引、
    bank 标题 + 计数 + 最近 5 条 + 成员/队长标注 + 可写页脚、归档页脚、成员 bank 兜底标题 + 只有队长可写。
  - `npm test` → 667 pass / 0 fail；`check-project` → 12 pass / 0 warn / 0 fail。
- Outcome: done

## 13. 视图 5l：审计

- Saw: 审计页只有三条分支（没有数据 / 读不到 / 空日志），列表按 seq 倒序、行内带 actorKind 与时间。
- Did: 新增 `client/views/audit.js`（`renderAudit`）与 `test/unit/client-view-audit.test.js`（3 条）。
- Evidence: `node --test test/unit/client-view-audit.test.js` → 3 pass（缺数据、auditError、空日志、倒序 #22 → #21）。
- Outcome: done

## 14. 视图 5k：设置

- Saw: 设置页五段（项目 / 存储 / 副作用回执 / 迁移 / 改 zones），回执倒序，迁移按钮只发 `dryRun: true`，
  写 zones 的按钮把表单值拼成 `{ addZones }` / `{ removeZones }` 交给入口。
  测试首轮 1 red：fixture 的 `project.zones` 写成了扁平映射，真实快照是 `{ zones, revision }`——
  设置页读 `zones.zones` 得到 null，页面上写「没有读到 zones」。
- Did: 新增 `client/views/settings.js`（`renderSettings`）与 `test/unit/client-view-settings.test.js`（7 条）；
  fixture 修正 `project.zones` 为嵌套形状并补 `schemaVersion`。
- Evidence:
  - `node --test test/unit/client-view-settings.test.js` → 7 pass：项目/存储字段、未初始化原因、
    回执 error/空/倒序、迁移 dryRun + busy + 输出、add/remove zone 回调载荷、无 onUpdate 只读骨架、写入消息。
  - `npm test` → 677 pass / 0 fail；`check-project` → 12 pass / 0 warn / 0 fail。
- Outcome: done

## 15. 视图 5j：定义页（项目角色 / 全局库 / 蓝图 / 工作流 / 角色详情）

- Saw: 这是单文件里最大的一块：项目角色卡、角色详情、全局角色卡 + 内联编辑表单、蓝图页签、工作流页签，
  三者共用 `definitionActions`（复制到项目 / 下架）与门禁标签映射；蓝图 / 工作流表单要解析队形、JSON 模板。
- Did: 新增 `client/views/definitions.js`（`renderDefinitions` / `renderRoleDetail` / `renderGlobalLibrary` /
  `GlobalRoles` / `BlueprintTab` / `WorkflowTab` / `definitionActions`），新增 `test/unit/client-view-definitions.test.js`（10 条）；
  测试里加了一个最小状态 hook 容器（`makeHooks` + `draw`），可以"点开表单 → 再画一次 → 点保存"验证回调载荷，
  不需要 React。
- Evidence:
  - `node --test test/unit/client-view-definitions.test.js` → 10 pass（首轮即绿）：
    项目定义头 / zone 计数 / 角色卡 chips（工具 5、写集 2、在岗 1）/ 点卡进详情；
    角色详情人设 / 工具 / 写读集 / Skill / 历史；无 instructions 与空工具面的文案；
    全局库头 + 三个页签计数 + 根路径；全局角色卡编辑 → 保存载荷（profile + capability patch）；
    内置角色无编辑无下架、仍可复制；蓝图卡片队形 / 工作流名 / 默认行 / 内置隐藏编辑；
    新建蓝图表单 → 保存载荷（`__new`、roster、concurrency 3）；
    工作流门禁链 / 被引用 1 个蓝图 / 模板行；新建工作流 → 保存载荷（2 个模板、gates）。
  - `npm test` → 687 pass / 0 fail；`check-project` → 12 pass / 0 warn / 0 fail。
- 说明：这些视图仍未接入 `client.js`（第 6 步），表单里的输入交互（打字）不在本轮验证范围；
  保存载荷按初始值断言，证明"点击 → 组装 → 回调"这条链是通的。
- Outcome: done

## 16. 入口收口：面板壳 + 生成物

- Saw: 旧 `client.js` 的壳（约 580 行：快照轮询、批准 / 解散 / 项目设置 / 定义保存等动作、十个页面分发、四个注册）
  与视图混在一个文件里；入口协议是单个 lazy factory + `inject` / `apply`。
- Did:
  - `client/panel.js`：`makePanel({ h, useState, useCallback, useEffect, ui })`，内含会话 id 解析、`useSnapshot`
    （改用 `runtime.readSnapshot` + `state.sameSnapshot`，失败文案与旧实现逐字一致）、15 个视图 adapter
    （把壳里的组件名接到 `views/` 的渲染函数并注入 `h` / `useState` / `ui`）、以及 `apply` 的四个注册。
  - `client/entry.mjs`：只做 `window.__ModuleLoader__.load` + `factory(require)` 取 React、装配 `ui` / `panel`、
    转出 `inject` / `apply`；`BUILD:MODULES` 标记是拼接点。
  - `client.js` 变为生成物（4440 行，含生成头注释与"勿手改"）。
- Evidence: 新增 `test/integration/client-entry.test.js`（3 条）：在 Node 里用假 `window` / React stub 执行生成的
  `client.js`，断言模块 id、`inject` 五项、四个注册名（`main:myteam` / `main:myteam-project` /
  `sidebar.panellist:myteam` / `conversation.view:myteam-project`），并手动展开组件到 `mt-root` + 骨架屏，
  确认拼接后的作用域里没有漏绑定的名字。
- 过程中修掉：拆分时漏带 `PANEL_ID` / `PANEL_PROJECT_ID`（`ReferenceError`，被上面那条测试抓住）；
  CSS parity 测试的关闭反引号定位规则随"CSS 结尾不再带换行"更新。
- Outcome: done

## 17. 构建脚本与门禁

- Did: `scripts/build-client.mjs`：按依赖顺序拼接 `client/` 模块（剥掉 import / export），套上入口外壳，
  同步写 `client.js`；`--check` 只比较，过期时退出码 1 并打印 `client.js is stale: ... npm run build:client`。
  `package.json` 加 `build:client` 与 `test:client-build`，并把 `--check` 挂进 `npm test`（测试跑完立即比对产物）。
  `scripts/` 加进 `files`；`checks.json` 的 `depends:bare-name` 排除 `client/`（这些源码是构建期拼接，import 在产物里解析，
  不是运行时闭包依赖）。
- Evidence:
  - 守卫验红：给 `client/theme.js` 追加一行注释、不重新生成 → `node scripts/build-client.mjs --check` 退出 1，
    报 `client.js is stale: regenerate it with "npm run build:client" (module or entry changed)`；恢复后 "up to date"。
  - `npm test` → 690 pass / 0 fail（含 client-entry 3 条与产物比对）；`check-project` → 12 pass / 0 warn / 0 fail。
- 说明：`entry` 从 `.js` 改名 `.mjs` 是给 `depends:bare-name` 让路的第一步尝试；最终仍靠 checks.json 排除 `client/`，
  因为该规则会把 `require('react')` 当成运行时依赖。
- Outcome: done

## 18. 真机回归（第 9 步）与文档收口（第 10 步）

- Saw: 生成物首次上真机，逐页点过去——**团队页直接崩**：面板整块消失、导航栏一起没了。
  装了 `console.error` + `window.onerror` 钩子后抓到：`TypeError: h is not a function`（`conversation.view` slot entry crashed）。
- 根因: `MemberCard` / `KnowledgeCard` 拆成 `({ h, ... })` 的函数后，`renderTeam` / `renderKnowledge` 仍用
  `h(MemberCard, props)` 渲染——真 React 只传 props，不传 `h`，于是卡片里 `h(...)` 变成 `undefined(...)`。
  这正是适配层最容易漏的一类：**函数组件里的 `h` 必须走 props**。
- Did: 三处补 `h`（团队页 live / left 两组卡、知识页卡片）；重新生成 `client.js`；重启沙盒重跑。
- Evidence（真机，`dev` 沙盒，session「初始化并创建三人团队」）：
  - 十个导航页文字与 2026-12-05 基线**逐串一致**：
    概览（1 团队 / 4 成员 / 3 任务 / rev 22 / 4 人可接活）、待确认（计划 0 / 知识 0 / 命令 1、submit 行）、
    任务（3 任务 / 1 在跑 / 六列 / d087d4、2b76b8、6ac0db 与负责人）、团队（4 卡 + chips + 子代理 0 个）、
    运行 / 知识 / 记忆 / 定义 / 设置 / 审计（#22 command.reported …）。
  - 任务详情：验收 2 条、证据 1 条（`evidence-9-f2a14a3d`）、尝试 2 次、依赖 0 —— 与基线一致。
  - 成员详情：`member-5-987875e6`、`gen 2`、深度 1、1 子成员、写集 6 条、读集不限、roleHash 全值 —— 与基线一致。
  - 全局视图（侧栏 MyTeam）：角色 3 / 蓝图 1 / 工作流 1、全局库路径、三个内置角色卡。
  - 整个过程中 `window.__errs` 为 `[]`（修复后重跑）。截图：`client-baseline-2026-12-05-{overview,team,global}-rebuild.png`。
  - **没再验的**：标准会话的「团队视图不可用」——沙盒里只有 MyTeam 会话，与基线时的缺口相同；
    该分支由 `client-entry` 测试覆盖不到（需要真宿主标准会话），保留为未验项。
- 文档：`docs/architecture/01` L3 加客户端分模块 + 生成物 + `--check` 说明；AGENTS §1/§3 已在前一步更新。
- Outcome: done（标准会话分支未验）

## 19. 补上两个未验分支（真机）

- Saw: §18 留了两个没验到的分支：标准会话的「团队视图不可用」、以及项目角色详情（基线时项目里 0 个角色）。
- Did:
  - 往沙盒项目写了一个项目角色 `roles/engineer-smoke.json`（由 `builtin/roles/engineer.json` 改 id / scope / name，
    内容 hash 留零——它只是缓存），让定义页出现可点的角色卡。
  - 在同一个沙盒里新建会话、把预设切到「标准模式」并真发了消息（`你好，标准会话测试`，模型正常回复），
    再点「团队视图」。
- Evidence:
  - **项目角色详情**：定义页显示 `1 个角色定义`、卡片 `冒烟工程师 / engineer-smoke / 工具 5 / 写集 2 / 无人在岗 / project`；
    点卡进详情后显示 `‹ 返回定义`、hash 全值、`0 名在岗成员`、职责、人设全文、工具面（read/glob/grep/write/pwsh + deny 未声明）、
    写集 `写 app` `写 tests`、读集 `读 全部`。截图 `client-module-split-role-detail.png`。
  - **标准会话**：会话头没有 MyTeam 标记；点「团队视图」得到原文：
    `团队视图不可用` / `这个会话不是用「MyTeam 团队」预设启动的（预设：非 MyTeam（命令未注册）），所以这里不读当前项目，也不会自动初始化项目。`
    `/ 全局库仍然可以看：左侧栏「MyTeam」。`，与 §1 基线缺口的期望串一致。截图 `client-module-split-standard-unavailable.png`。
  - 两次操作期间 `window.__errs` 为 `[]`。
- 副作用：沙盒项目多了一个 `engineer-smoke` 角色文件（只在 `tmp/sandboxes` 的工作区里，不进仓库、不影响测试）。
- Outcome: done（两个缺口都补上真机证据）

## 20. 「再拆 panel.js」的决定：不做

- 背景：`client.js` 约 4500 行引起疑问后，曾提议把 `client/panel.js`（734 行）里的命令动作
  （批准 / 解散 / 项目设置 / 定义保存 / 日志读取）抽到 `client/actions.js`。
- 决定：**不做这次拆分**。理由：
  1. 它是源码长度问题，不是产物长度问题——artifact 总行数不会变，唯一收益是单文件更好读；
  2. 动作与 20 多个 `useState` + `refresh` 强耦合，拆出去要么传一长串依赖，要么再包一层 hook，
     复杂度上升而测试仍要模拟 React；
  3. 现有分工已经可读：`panel.js` 只做「状态 + 动作 + 分发」，页面在 `views/`，通道在 `runtime.js`。
- 若以后要做：先抽 `runMemberLog` / `runAgentLog` 这类纯命令读取（它们只依赖 `runtime.readCommand`），
  再考虑把动作整体做成 `usePanelActions(ctx, sessionId)`；拆之前先给动作补测试。
- 本轮只做了「让产物身份可见」：文件头注释 + `.gitattributes` 标 generated + AGENTS 说明。
- Outcome: done（决定记录，未改代码）

## 21. 试用反馈：导航栏跟着页面滑走（已修）

- Saw: 用户在沙盒里滚审计页时，左侧 `mt-rail`（导航）跟着内容一起滚出可视区；量出来 `mt-root` 高 2127px，
  而宿主的滚动容器 `_scrollBody` 只有 244px——`.mt-root{height:100%}` 在 auto 高度的宿主容器里不生效，
  面板整体被内容撑高，滚动发生在宿主容器上，rail 自然跟着走。
- Did: `.mt-rail` 加 `position:sticky; top:0; align-self:flex-start; max-height:100dvh; overflow:auto`，
  rail 自己滚动、不再随宿主内容滚走；不动宿主 DOM、不加 JS 测量，宿主换布局也成立。
- Evidence: 真机把 `_scrollBody.scrollTop` 从 0 设到 600，rail 的 `getBoundingClientRect().top` 始终是 76
  （与滚动容器顶边一致）；修改前同样操作会变成负值。`npm test` 690 pass、`build --check` up to date、
  `check-project` 12 pass。
- 说明：页头（团队视图 / chips / 操作按钮）仍随页面滚动，只固定了导航栏——用户反馈的是导航栏；
  如果希望页头也常驻，下一步给 `.mt-hd` / `.mt-bar` 加 sticky（需要处理两层 top 偏移）。
- Outcome: done

## 22. 试用反馈第二波：轮询噪音、清理残留、总览人数

- Saw:
  1. 会话轨迹每 5 秒多一条 `myteam_panel` 命令记录（`POLL_MS=5000`，面板开着就一直轮询）；
  2. 用户要求清理功能探针留下的两个成员与 gate 任务；
  3. 清理后发现总览「内置队」卡片仍写 `6 人`、chips 里还列着已归档的探针成员——总览把 released / archived 也算进名册。
- Did:
  - `POLL_MS` 5000 → **15000**；`useSnapshot` 的 tick 在 `document.hidden` 时直接返回，并监听 `visibilitychange`，
    切回前台立刻刷新一次（不用等下一个 15 秒）。单测同步改名为 fifteen seconds。
  - 清理（真机、队长工具）：`task-1-54361a8c` cancel；`member-3-6a2dfd09` / `member-7-39b20a18` release + archive；
    `member-5-987875e6` resume。**cancelled 任务不能归档**（`INVALID_TRANSITION — only a done task can be archived`），
    所以探针任务以 cancelled 留在「已取消」列；这是模型规则，不是漏做。
  - 总览团队卡只统计 `status !== released && status !== archived` 的成员，多显示一个 `N 已离开` 标签；
    新增单测（4 在册 + 1 归档 → `4 人`、`1 已离开`、归档名字不出现在 chips）。
- Evidence:
  - 真机总览：`在册 3 人` + `3 已离开`，chips 只剩需求负责人 / 工程师 / 审查者；
  - 真机任务页：`已取消 1`，卡片 `361a8c 工具面探针 · 负责人：探针工程师`；`0 个待裁决`；
  - `npm test` 691 pass（新增总览过滤测试），`build --check` up to date，`check-project` 12 pass。
- 说明：名册里第三个「已离开」是 `file-writer`——它在**这次清理之前**就已经是 left 状态（旧实验遗留），
  不在本轮清理范围内；要恢复它在团队页用「聘成员」重新聘任即可。
- Outcome: done

## 23. 全局库「蓝图 / 工作流」页签一打开就崩（已修）

- Saw: 点全局库的「蓝图」页签，`slot entry crashed in main: TypeError: Cannot read properties of null (reading name)`；
  用 `console.error` 抓栈落到 `BlueprintTab`，再在浏览器里 fetch 实际加载的 `client.js` 看行号，发现崩在表单的
  `value: form.name`——`form` 是 null。
- 根因: `renderGlobalLibrary` **直接调用** tab 组件（`GlobalRoles({...})` / `BlueprintTab({...})` / `WorkflowTab({...})`），
  等于把三个组件的 hook 都挂到父组件同一张 hook 表上。切页签时 hook 顺序/数量变了，React 把别的 state 按位置套给
  `form`，于是 `useState({...})` 读回来是 `null`。这不是迁移到 `.myteam` 引起的，全局库路径没变。
- Did: 三个页签改成 `h(Shell, props)` 正常渲染（各自独立 hook 表）；删掉临时 debug 日志；重新生成 `client.js`。
- Evidence: 真机点「蓝图」显示 `最小可跑队 / basic-squad / product×1 engineer×1 reviewer×1 / 最小交付流程 / 并发 2 · 5 列 / 门禁 命令验证 → 审查`；
  点「工作流」显示 `最小交付流程 / basic-delivery / T1–T3 模板`；两次 `console` 都没有报错。
- 同类风险：其它「组件函数被直接调用」的地方如果内部有 `useState`/`useEffect`，也会踩同一坑；目前只有这三个页签有 hook。
- Outcome: done

## 24. 用蓝图建队（不做全局角色批量多选）

- 背景：用户提出「增加全局团队，一键复制到项目」与「角色多选批量导入」两个方向，问哪个更合适。
  结论：**不新增全局团队实体**——蓝图（`roster: roleId×count + workflowId + defaults`）已经是队形模板；
  也不做全局角色页的批量多选——聘任本来就有「项目 → 全局」回退，批量复制不是必要动作。
  缺的是「把蓝图变成可执行的建队步骤」，所以先补这个。
- Did（客户端）：
  - `client/views/definitions.js` 新增 `buildBlueprintInstructions`（纯函数，可单测）与 `BlueprintInstantiate` 组件：
    蓝图卡加「用蓝图建队」，展开成“每个 roster 槽位一行 + 写集 zone 勾选”的预填表单，生成可复制指令序列：
    `myteam_create_team` 一条 + `myteam_appoint` 每个实例一条。
  - 校验只做本地能确定的：teamId/队名非空、角色在项目或全局库能找到、同一 zone 不被两个新成员同时选中；
    其余（与在册成员写集冲突、状态非法）交给 `myteam_appoint` 自己拒，面板不假装成功。
  - 只读角色（writeZones 为空）不写 `zoneSubset`；多实例（engineer×2）默认写集相同会报「被两个新成员同时选中」，
    让人手动切开（例如 app / tests）。
- Evidence:
  - 单测：蓝图 4 行槽位 → 1 条 create + 4 条 appoint（含只读角色省略 zoneSubset）；重叠 zone 与未知角色各一条负例。
  - 真机（全局库 → 蓝图 → 用蓝图建队 → 生成指令）输出：`team-basic-squad` + product/product、engineer/app+tests、
    reviewer（无 zoneSubset），`window.__errs` 为空。
  - `npm test` 695 pass；`check-project` 12 pass。
- 没做的：
  - 表单仍是“生成指令”而不是直接执行——actor 是 captain，面板不替模型调工具（沿用既有口径）；
  - 「追加到已有团队」还没做（复用同一表单 + 选 teamId 即可，但冲突更多，留到下一刀）；
  - 多实例的写集切片是手工勾选，没有自动分配算法。
- Outcome: done（第一阶段）

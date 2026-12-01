# 模型补口 · Run / Knowledge / Memory / Effect

- **任务**：把设计稿里已经有、但代码没有模型的四块补上：`WorkflowRun`、`KnowledgeEntry`、
  `MemoryBank` / `MemoryEntry`、`EffectReceipt`（04 §3.14–§3.17，01 #24–#33）。
- **门禁**：`npm test` 全绿；`dsh_project_check` **本会话没有这个工具**，没跑成（见 §5）。
- **不做**：面板 UI、队长工具、SQLite / 回执表适配器。这一轮只补类型表、reducer、纯策略和测试。
- **状态**：`run` / `knowledge` 已进事件流并接上 reducer；`memory` / `effect` 是非事件模型，
  只有纯策略，存储未接。

## 1. 摸底：设计有、代码没有

- **Saw**：`design/p-runs.html`、`p-knowledge.html`、`p-memory.html`、`p-audit.html` 已经在用
  Run / Knowledge / Memory / Effect，但 `EVENT_TYPES` 只有 23 类、`ENTITY_KINDS` 只有 6 类。
  设计稿一旦写成事件，fold 会直接 `UNKNOWN_EVENT`。
- **Decided**：Run 与 Knowledge **进事件流**；Memory 与 Effect **不进**。
  理由不是"懒得写"，而是 C3：记忆正文复制进事件会出现第二份真源，Effect 回执再写事件会让
  一条业务动作出现第二条写。事件目录 §1 已把这两项登记为「不做事件的东西」。
- **Evidence**：`docs/contracts/01` #24–#33；`docs/contracts/02` 新增
  `WORKFLOW_UNRESOLVED` / `RUN_NOT_READY` / `KNOWLEDGE_NOT_READY`。

## 2. Run：`planned → running → completed / cancelled`

- **Did**：`src/domain/projection/run.js`。
  - `run.created` 只建 `planned`，快照 `workflowRevision` / `workflowHash` / `configRev` / `completionCondition`；
  - `run.started` 只允许 `planned → running`（人类批准计划）；
  - `run.updated` 允许 `planned` / `running`，完成条件变化时 `completionRevision` 必须**正好 +1**；
  - `run.completed` 必须带当前 `completionRevision`，否则拒绝；
  - `run.cancelled` 只允许非终态，且必须写原因。
- **Decided**：「一个任务只属于一个 Run」由 `taskMap` 唯一决定，但任务实体仍归项目；
  Run 不复制任务状态，也不在 Run 上存 `memberIds`。
- **Evidence**：`test/run-knowledge.test.js` 前 3 条。

## 3. Knowledge：五条边 + 派生的「可能过期」

- **Did**：`src/domain/projection/knowledge.js`。
  - `proposed → adopted / rejected / superseded`，`adopted → superseded`；
  - `adopted` 至少 1 条证据，否则 `KNOWLEDGE_NOT_READY`；
  - `revised` 只改正文 / 标题 / 证据，实体 `revision +1`；
  - `superseded` 要求后继条目**已存在且 adopted**，否则 `KNOWLEDGE_NOT_READY`。
- **Decided**：「可能过期」不落库，是视图根据来源任务 / 证据 / 契约算出来的（KN4）。
- **Evidence**：`test/run-knowledge.test.js` 7 条（含 run 状态机 1 条）。

## 4. Memory / Effect：非事件，只有纯策略

- **Did**：`src/domain/memory.js`（`canRead` / `canWrite` / `memoryAccess`）；
  `src/domain/effect.js`（`canTransition` / `isTerminal` / `isDuplicateRequest`）。
- **Decided**：`MemoryBank` 补 `teamId`——没有它，队长的读权限只能靠猜；
  team bank 的 `writers` 是成员写入白名单，member bank 只有本人可写、队长只读。
  Effect 只走 `requested → accepted / failed`、`accepted → completed / failed`，终态无出口。
- **Not done**：SQLite memory 表与 effect 回执表适配器。它们不是事件，不能折进 `Projection`；
  要另走端口，等面板要用时再接。
- **Evidence**：`test/memory-effect.test.js` 5 条。

## 5. 用例层：把「能 fold」变成「能写」

- **Did**：`src/app/run-commands.js`（`createRun` / `startRun` / `updateRun` / `cancelRun`）与
  `src/app/knowledge-commands.js`（`propose` / `adopt` / `reject` / `revise` / `supersede`）。
- **Decided**：这两个用例层的 `appendOne` **先纯折一遍再写**。旧用例层是「写后折」——
  reducer 拒绝时事件已经落盘，只能把实体 poison；新模型不沿用。现在坏动作在 append 之前返回，
  `store.size` 不变。
- **Decided**：`completeRun` 用 **taskMap 里每个任务都 done** 做 v1 结构判定；`completionCondition`
  字符串仍只是给人看的摘要，不解析。空 taskMap 拒绝完成——不许把空数组当成“所有任务都完成”。
- **Decided**：`knowledge.superseded` 的「后继必须 adopted」放在用例层，不放进 reducer。
  原因：同一毫秒的 `orderKey` 会先折旧条目的 supersede 事件，这时后继还没折进来；
  fold 里跨实体判先后是把 E4 的已知代价又请回来。
- **Evidence**：`test/run-knowledge-commands.test.js` 8 条。

## 6. 工具与面板数据

- **Did**：队长工具从 7 个加到 15 个（`run_create/update/cancel/complete`、`knowledge_adopt/reject/revise/supersede`）；
  成员工具从 2 个加到 3 个（`knowledge_propose`）。成员的 deny 清单跟着 `CAPTAIN_TOOL_NAMES` 自动扩，
  防漂移测试同步更新。
- **Did**：`buildPanelSnapshot` 增加 `runs` 与 `knowledge`，并列入 `unavailable` 扫描；totals 加两项。
- **Did**：`client.js` 左侧栏加「运行 / 知识」两项；运行页显示状态、完成条件、`taskMap` 计数，
  知识页按待采纳 / 已采纳 / 已拒绝 / 已被取代分组；两类卡片都能点进详情（完整条件、hash、
  `taskMap`、证据 / 来源 / 提案人 / 采纳人 / 时间）。没有加写动作——面板仍只读。
- **Decided**：`run.started` **没有做成队长工具**——它是人类批准计划的那一步；队长工具只建 `planned` Run。
- **Decided**：`knowledge_propose` 是成员工具，但 `prepareProposer` 允许队长也调；提案不属于破坏性动作。
- **Evidence**：`test/captain-tools.test.js` 新增 2 条（Run 工具链、无证据采纳被拒），`test/panel.test.js` 新增 1 条。

## 7. 验证与没验到的

- `npm test` → **445 pass / 0 fail**，exit 0。
- **看过守卫红**：把 `run.updated` 的 `completionRevision` 检查改成 `if (false && …)`，
  `node --test --test-name-pattern "condition change without"` 立刻失败；恢复后全绿。
- `check-project.mjs`（dsh-plugin-creator）→ **12 pass / 0 warn / 0 fail**；第二条门禁这次跑成了。
- **没验到**：真宿主里的工具注册与面板 UI。这一轮改了 `index.js` 接线（注入 `runs` / `knowledge` 与 3 个新成员工具），
  客户端新增两个标签页，但都没在 `dev` 沙盒里点过；只做了 `node --check client.js` 与快照测试。
- **Next**：面板写动作（人类批准 `run.started` 等）；更复杂的 Run 完成条件（04 §8 Q5）；Memory / Effect 等各自的存储端口。
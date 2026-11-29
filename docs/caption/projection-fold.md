# 投影 fold（事件 → 状态）

- **任务**：把"落盘的只有事件"这件事变成可用的状态——`EventRecord[]` 折成 Team / Member / Task / Command / Evidence 六类实体的当前状态，坏数据不猜。
- **流程**：A（改代码）。文档同步作为最后一步。
- **已批准**：用户 2026-11-29 批准做 fold（"可以"），对应批 3 的前置：Team / Member 是投影，不 fold 就没有状态可校验。
- **门禁**：`npm test` 全绿 **且** `dsh_project_check` 11 项 0 fail。
- **验收**：
  1. 24 种事件都能折，六类实体都出得来；
  2. 断号 / 非法转移 / 未登记类型 / 升级失败 → **那个实体** `unavailable` 且写明原因，其它实体照常（PJ3 `degraded`）；
  3. **P3**：从零重建的结果与逐个 `applyEvent` 增量折的结果逐字节相同；
  4. 完成必须有 `pass` 裁决 + 至少一条证据，**fold 侧也要挡**（T4/EV4）。
- **不做**：不接宿主的 `scanAll`（还是单测），不做面板，不碰聘任逻辑（批 3）。
- **状态**：已完成（2026-11-29）。`npm test` 185 pass / 0 fail；`dsh_project_check` 11 pass / 0 fail。

## 1. 摸底：fold 之前，先把状态机与事件目录对齐

- **Saw**：`contracts/01`（canonical）与 `04 §3.6`（模型）对同一条边有两种说法：
  - 目录 #17「`task.verdict`：`fail` → `status='planned'`」、#14「`task.assigned` 前置：任务 `planned`」；
  - `04 §3.6` 的表与图写「`gate` 判 fail → `running`」，我上一批还照着它给 `assign` 加了一条 `running → running` 的边。
- **Decided**：以目录为准。理由不只是"它更权威"，而是 `fail` 留在 `running` 会产生
  「有 assignee、没有活跃 attempt」的状态——T3 允许它，**却没有任何一条边能描述它**，是游魂。
  另外把 `verdict` 与 `complete` 拆成两个动作：目录里它们是两条事件，而一次业务动作只能写一条（C3）。
- **Did**：重写 `src/task-machine.js`（动作 = 事件，八条边），重写其测试。
- **Evidence**：`npm test` → `165 pass / 0 fail`。
- **Outcome**：done。三处旧说法已写回 `04 §3.6`，并注明"曾经写错、被实现纠回来"。

## 2. fold 核心 + 24 个 reducer

- **Saw**：`04 §3.9` 的 E3 只说"fold 一律用 `orderKey`"；但 `orderKey` 第一段是 `at`，时钟回拨会让同一实体的 rev2 排在 rev1 前面，被误判成断号。
- **Decided**：排两层——**跨实体用 `orderKey`，实体内部用 `revision`**。并且**不按实体分组 fold**：`task.completed` 要数证据，而证据是另一个实体，分组会让完成先于证据、自己把自己判非法。
- **Did**：新增 `src/projection.js`（`foldEvents`/`applyEvent`/`entityOf`/`listOf`/`membersOf`/`unavailableEntities`/`snapshot`）与 `src/upcast.js`（E5，目前只有 v1，表为空但形状定死）。
  - reducer 只改自己那份 `data`，不写别处；只读 `ctx` 用来数证据、查活跃 attempt；
  - 转移边**只问** `task-machine` 的 `canApply`，不另抄一张表。
- **Evidence**：`test/projection.test.js` 20 个用例，含完整任务生命周期（含 fail 回池子再派）、命令两条结局、五个负例。
- **Outcome**：done。

## 3. 死路三条（都记下来，免得重犯）

| # | 撞到什么 | 结论 |
|---|---|---|
| a | `verdict` reducer 用 `target.value === 'planned'` 判"回池子" | **代码错**。转移表里 `verdict` 的目标永远是 `gate`——回池子是 **outcome** 的后果，不是一条独立的边。改成按 `outcome === 'fail'` 判 |
| b | 用例里写 `[teamCreated(), taskCreated(), assigned]` 但 `assigned` 先求值 | **用例错**。`ev()` 自己推进时钟，数组字面量的求值顺序决定 `at`，于是 `assigned` 排到了它依赖的 `task.created` 前面。改成先建基础事件 |
| c | `verdict` 用例没先 `submit` | **用例错**。verdict 只能从 `gate` 发起，而 `gate` 只能由 submit 到达。补上 submit |

- **Outcome**：a 是代码错（已改），b/c 是用例错（已改）。三次都是红→绿，没有一次是"看起来对"。

## 4. 两个守卫：看着它们红，才敢说它们有用

- **Decided**：断号和"完成必须有证据"是这套 fold 最要紧的两条，必须证明它们真的会拦。
- **Evidence**：
  - 把断号检查改成 `if (false && …)` → `✖ a revision gap makes that entity unavailable`，`pass 184 / fail 1`；恢复后绿。
  - 让 `evidenceCountOf` 直接 `return 1` → `✖ completion without evidence is refused by the fold too (EV4)`，`pass 184 / fail 1`；恢复后绿。
- **Outcome**：done。两条守卫都红过。

## 5. 收口：文档同步 + 门禁

- **Saw**：fold 依赖的四个 payload 字段，目录里没有；`04 §3.6` 的状态机与目录不一致；`04 §3.9` 没有"排序分两层"这条。
- **Decided**：改文档，不改代码——四处都是"实现比文档更清楚"，不是实现妥协。
- **Did**：
  - `contracts/01`：#4/#4b 的 payload 补 `teamId`（成员属于哪个团队，**只能**来自 payload；靠 actor 推是错的，actor 说的是"谁做的"）；#15/#16 补 `toSeq`（目录原来要求"回填 toSeq"却没给这个字段）。
  - `04 §3.6`：状态图与转移表重画（`verdict` 自环 + `complete`），并写明三处曾经写错的地方。
  - `04 §3.9`：新增"排序的两层"与"为什么不按实体分组 fold"。
- **Evidence**：
  - `npm test` → `185 pass / 0 fail`，退出码 `0`（`$LASTEXITCODE`）；
  - `dsh_project_check` → `11 pass, 0 warn, 0 fail`。
- **Outcome**：done。

## 未验清单（跟着走，不消失）

| # | 没验到的事 | 为什么现在还验不了 |
|---|---|---|
| U-9 | 宿主 `KvTable` 真方法名、`keys()` 报不报 `.tmp` | 需要沙盒 smoke；只影响 `adapters/event-store.js` 的窄接口 |
| — | `scanAll → foldEvents` 这条**真实链路** | fold 只在单测里跑过；真链路要等项目打开流程接进 `index.js` |
| — | fold 的**性能** | 30k 事件下 `foldEvents` 是 O(n) 但含每事件一次 Map 写与若干次线性扫描（`evidenceCountOf`、`hasLiveAttempt` 会扫全部实体）。D21 的阈值告警在适配器里，fold 侧的实测还没做——**上量前必须先测** |
| — | payload 的**完整**形状校验 | 现在只校验 reducer 用到的关键字段；`writeSet.hash`、`acceptance` 的元素类型等没有逐项验 |
| — | `upcast` 的升级路径 | 只有 v1，`UPCASTS` 是空的，没有真实旧事件可测 |
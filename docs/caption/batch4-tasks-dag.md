# 批 4 · 任务 + DAG（F8 / F9 + 看板查询）

- **任务**：任务要能被建、能被连依赖，而且**环和跨团队依赖都判得出来**。
- **流程**：A（改代码）。
- **已批准**：用户 2026-11-29（"完成 批 4 任务 + DAG"），对应 [02 §6](../02-场景与功能路径.md) 第 4 行：任务 + 依赖 + 防环 + 看板查询，验收「跨团队依赖与环都能判」。
- **门禁**：`npm test` 全绿 **且** `dsh_project_check` 12 条全绿。
- **范围**：F8 建任务 / F9 连依赖（含移除）/ 看板查询（派生视图）。
- **不做**：分配（F10，批 5）、裁决与完成（批 5）、守卫（批 6）、面板（批 8）。
- **不做**：任务上加 `teamId`（见第 1 条：模型里没有，也不该有）。
- **状态**：已完成（2026-11-29）。`npm test` 252 pass / 0 fail；`dsh_project_check` 12 pass / 0 fail。

## 1. 摸底：`Task` 没有 `teamId`，这件事决定了"跨团队"到底是什么意思

- **Saw**：`04 §3.6` 的 `Task` 字段是 `id / title / acceptance / status / priority / zone / deps /
  assignee / verdicts / revision / createdAt / updatedAt` —— **没有 `teamId`**；
  `contracts/01` #10 的 payload 也没有。
- **含义**：任务属于**项目**，不属于团队。所以"跨团队依赖"不是一条特殊规则，
  而是"依赖图天生是项目级"的自然结果：A 队的成员在执行 t1，B 队的成员在执行 t2，
  而 t2 依赖 t1 —— 中间没有任何东西需要跨。
- **Decided**：不往任务上加 `teamId`（那是模型之外的新字段，正是"没有模型的字段不许进代码"要防的）。
  验收用例改成证明**判据本身是项目级的**：给两个团队各自的任务连出跨团队的环，必须报出环路径。
- **反过来说**：真正的坑是"有人按团队过滤之后再判环"，那样每条队内都无环、整体却有环。
  这条写进用例名，将来谁想"优化成按团队查"会先撞到它。
- **Evidence**：`git log --oneline -1` → `e7fe05b`；`npm test` → `223 pass / 0 fail`（起点）。
- **Outcome**：done。

## 2. 规则层：`src/domain/task-plan.js`

- **Saw**：`dag.js` 已经有 `validateDependencies`（环路径 + 缺引用），`task-machine.js` 有状态机；
  缺的是"建任务 / 连依赖"这两条用例各自的前置条件。
- **Decided**：规则仍是纯函数，返回"要写的那条事件的 payload"。
  两条额外的判断：**图不完整时不许判环**（有 `unavailable` 任务 → `ENTITY_UNAVAILABLE` 并点名），
  以及**建任务时给的 `deps` 也要查**（F8 的 payload 允许一次带依赖，那时同样要防环）。
- **Did**：`planTaskCreation` / `planDependency` / `planDependencyRemoval` / `taskNodes` / `requireCompleteGraph`。
- **Evidence**：`test/task-plan.test.js` 14 个用例。
- **Outcome**：done。

### 2.1 一处被用例逼出来的修正：`NOT_FOUND` 与 `ENTITY_UNAVAILABLE` 要分开

第一版对"坏掉的任务"报 `NOT_FOUND`。用例红了以后才看清：**`NOT_FOUND` 会让人去新建一个任务**，
而真相是那条记录坏了、要人修。改成 `requireTask()`：不存在 → `NOT_FOUND`；
存在但读不出来 → `ENTITY_UNAVAILABLE` + 带上 `record.reason` + "repair it first"。

## 3. 用例层与看板

- **Did**：`src/app/task-commands.js`（`createTask` / `addDependency` / `removeDependency`，队长的动作，
  幂等就**不写事件**）；`src/domain/board.js`（六列派生视图 + `waitingFor` + `unavailable` + `degraded`）。
- **Decided**：看板的 `ready` / `blocked` 完全由 `dag` 现算，一个字节都不写回（D1′）。
- **Evidence**：`test/task-commands.test.js` 7 个用例、`test/board.test.js` 9 个用例。
- **Outcome**：done。

## 4. 守卫：两处，都看过红

| 破坏 | 结果 |
|---|---|
| 关掉 `addDependency` 里的防环判定 | 三条红：跨团队验收（用例层）、跨团队验收（规则层）、闭环路径，`pass 249 / fail 3` |
| 让看板过滤掉 `unavailable` 任务 | 两条红：`P4 坏任务要列出来`、`等一个坏依赖仍算 blocked`，`pass 250 / fail 2` |

恢复后 `252 pass / 0 fail`。

## 5. 收口

- **Did**：`04 §3.6` 补一段"图不完整时不许判环"（新规则，文档里原来没有）。
- **Evidence**：
  - `npm test` → `252 pass / 0 fail`，退出码 `0`；
  - `dsh_project_check` → `12 pass, 0 warn, 0 fail`（`task-plan.js` / `board.js` 在 `domain`，
    `task-commands.js` 在 `app`，方向合规）。
- **Outcome**：done。

## 未验清单（跟着走）

| # | 没验到的事 | 为什么现在还验不了 |
|---|---|---|
| — | 分配 / 裁决 / 完成（F10–F14） | 批 5 |
| — | 超过几百条任务时的判环成本 | `validateDependencies` 是每次连依赖都全量判一遍 O(V+E)。量级还远没到，但**连依赖是高频动作**，将来任务上千时这里会先疼 |
| — | 看板在真面板里的渲染 | 批 8；现在只有 `buildBoard` 的返回结构 |
| U-6 | 守卫对 fork 子会话是否继承 | 仍是批 7 的门 |
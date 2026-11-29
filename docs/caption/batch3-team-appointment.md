# 批 3 · 建队 + 聘任 + 写集校验（F5 / F6 / F7）

- **任务**：让"一支队 + 一批成员"能被建出来，并且**两个人不能拿到同一片文件**。
- **流程**：A（改代码）。
- **已批准**：用户 2026-11-29（"可以"）批准批 3，对应 [02 §6](../02-场景与功能路径.md) 第 3 行：建队 + 聘任 + 写集校验（F5–F7），验收「写集相交被拒（能红的负例）」。
- **门禁**：`npm test` 全绿 **且** `dsh_project_check` 12 条全绿。
- **范围**：F5 建队 / F6 聘任本体 / F7 释放成员。**F6b 分身（K1–K4）留下一轮**——它的校验不是聘任的变体（见下）。
- **不做**：不接真会话（`sessionRef: null`，批 7）；不做工具面/面板；不碰任务状态机（批 4–5）。
- **状态**：已完成（2026-11-29）。`npm test` 212 pass / 0 fail；`dsh_project_check` 12 pass / 0 fail。

## 1. 摸底：F5 的"落库"列写着 `teams/<id>.json`，可 Team 是投影

- **Saw**：`02 §4` F5 行「落库 = `teams/<id>.json`」，但同一行的「事件」列是 `team.created`，
  而 D18 说运行态只有一条事件落盘、Team 是 fold 出来的。
- **再往下看**：整张表的**写入列**都是 D18 之前的语言——F8 `tasks` 行、F9 `Task.deps`（同一聚合）、
  F10 `attempts` 行 + `tasks.assignee/status`、F13 `verdicts` 行、F14 `tasks.status=done`，
  还有跨行规则的「一个业务动作一个**事务**」。
- **Decided**：这批要照着这张表实现 F5–F7，所以**先修表**，否则实现的是错的规格。
  列名从「写入」改成「落盘」，值改成"一条什么事件"；跨行规则改成"一条事件 = 一次写"。
- **Did**：改 `02 §4` 的表头、F5/F7/F8/F9/F10/F13/F14 七行、以及跨行规则那一句。
- **Outcome**：done。**没改** F1–F4、F17/F18（那几行本来就在说文件和导入，仍然对）。

## 2. 规则层：`src/domain/appointment.js`（纯函数）

- **Saw**：F6 的前置有两条互相独立的东西——**写集相交**（C17/D7，跨成员）和
  **zones ⊆ 角色声明**（D25，单成员）。前者依赖别人，后者只依赖自己。
- **Decided**：规则做成"投影 + 角色 + 你想干的事 → 要写的那条事件的 payload"。
  这样失败发生在**拼 payload 那一步**，不可能出现"事件写了一半再校验"。
  校验顺序按用户能看懂的顺序排：队在不在 → 角色能不能解析 → zone 能不能解析 → 是不是子集 → 会不会撞车。
- **Did**：`planTeamCreation` / `planAppointment` / `activeMembersOf` / `requireActiveTeam`。
  - M1 只比**活跃**成员（paused/released 不再占着文件）；
  - M6 只读角色（空写集）与谁都不相撞；
  - M7 **不自动均分**：同一角色第二个实例不传子集就撞车——"谁改哪个子目录"是业务判断，插件不替人做；
  - C20/M5：payload 里固化 `roleHash = contentHashOf(role)` 与写集 hash。
- **Evidence**：`test/appointment.test.js` 15 个用例（含只读、暂停成员、跨团队、子集收窄）。
- **Outcome**：done。

### 2.1 为什么分身（F6b）单独一轮

聘任比的是**全团队**活跃成员；分身只需 ⊂ 本体、且与兄弟不相交——因为本体已经与全团队不相交，
切片自动继承这个性质（04 §3.5）。**两种校验的共同点只有"不相交"这三个字**，
写在一个函数里，一定会有人把其中一个当成另一个的特例然后改错。所以 F6b 单独一轮做 K1–K4。

## 3. 用例层：`src/app/team-commands.js`

- **Saw**：这一层要读投影、读角色、写一条事件；规则一条都不该住在这里。
- **Decided**：三条约定写进文件头——
  1. **一次动作一条事件**：所有写走 `appendOne`，它顺便把新投影算出来还回去（调用方不用再 fold）；
  2. **授权只做最粗的一刀**：目录里这三条动作的触发者都是"队长"，所以只断言 `actor.kind === 'captain'`；
     **哪个队的队长、第几代**（C7/CP2）留给工具层——只有它有会话上下文能比 generation；
  3. **没有会话也能聘任**：`sessionRef` 先写 null，批 7 接 `Agents` 时补。
- **Did**：`createTeam` / `appointMember` / `releaseMember`。
  释放前查两件事：活跃 attempt（M4）、活跃分身（K4）——两个判据来自新的 `src/domain/workload.js`，
  **fold 与用例层共用同一份**，否则会出现"按钮说能停、折进来却说非法"。
- **Evidence**：`test/team-commands.test.js` 10 个用例。
- **Outcome**：done。

## 4. 守卫：写集相交这条，看过它红

- **Decided**：验收条件是"写集相交被拒（能红的负例）"，所以必须证明它真的会拦。
- **Evidence**：把 `for (const other of activeMembersOf(...))` 改成 `for (const other of [])`
  → 三条用例同时红：`ACCEPTANCE: overlapping write sets are refused…` /
  `the same role twice without narrowing collides (M7)` / `ACCEPTANCE: the second overlapping
  appointment is refused and nothing is written`（`pass 209 / fail 3`）；恢复后 `212 pass`。
- **Outcome**：done。

## 5. 收口

- **Evidence**：
  - `npm test` → `212 pass / 0 fail`，退出码 `0`；
  - `dsh_project_check` → `12 pass, 0 warn, 0 fail`（`appointment.js` / `workload.js` 落在 `domain` 层，
    `team-commands.js` 落在 `app` 层，方向都合规）。
- **Outcome**：done。

## 未验清单（跟着走）

| # | 没验到的事 | 为什么现在还验不了 |
|---|---|---|
| U-6 | 守卫对 fork 子会话是否继承 | 阻塞的是**批 7 的真分身**，不挡本批的域规则；F6b 的 K1–K4 也只需投影 |
| — | 真会话 | `sessionRef` 一直是 null，`Agents` 端口还是 `NoAgents` 假实现 |
| — | 聘任在真宿主里的工具面 | 还没接 `index.js`，也没有工具注册 |
| — | 项目运行时的缓存（D30） | 现在每条用例都从存储重新 fold 一遍（正确但 O(n)）；缓存属于 F0 那一层 |
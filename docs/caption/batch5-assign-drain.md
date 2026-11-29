# 批 5 · 分配 + 命令队列 + drain + 裁决 + 完成（F10–F14）

- **任务**：让任务真的**动起来**——队长派活、成员投命令、队长消费、裁决、完成。
- **流程**：A（改代码）。
- **已批准**：用户 2026-11-29（"继续批5"），对应 [02 §6](../02-场景与功能路径.md) 第 5 行：F10–F14。
- **门禁**：`npm test` 全绿 **且** `dsh_project_check` 12 条全绿。
- **验收**（02 原文）："分配第二步失败 → 两个表都不落"。D18 之后没有"两张表"，
  等价的判据是：**一次动作只写一条事件，失败时存储里一条都没有**。
- **顺序**：F10 分配 → F11/F11b 成员侧 → F12 drain → F13/F14 裁决与完成。
  每一段单独一轮提交，因为后一段都要引用前一段造出来的 Attempt。
- **不做**：守卫（批 6）、真会话（批 7）、面板（批 8）。
- **状态**：已完成（2026-11-29）。`npm test` 301 pass / 0 fail；`dsh_project_check` 12 pass / 0 fail。
  F10（分配）→ F11/F11b（成员侧）→ F12（drain）→ F13/F14（裁决与完成）全部落地。

## 1. 摸底：F10 的三个前置不在同一个地方

- **Saw**：
  - `task-machine.js` 已经会判 `assign`（`planned → running`，T6 依赖、T5 唯一活跃 Attempt）；
  - `dag.js` 有 `depsSatisfied`，`writeset.js` 有 `isWithin` / `covers`；
  - 但**没有**"任务 zone ⊆ 成员写集"（C18）这条判据 —— 因为任务的 `zone` 是**名字**，
    而成员的 `writeSet` 是**路径**，中间必须过一遍项目的 zone 映射。
- **Decided**：F10 的规则要拿 `zoneMap`：先把 `task.zone` 解析成路径，再问成员写集是否覆盖它。
  少了这一步，C18 只能靠字符串比较，那是错的。
- **Hmm（未决）**：`Attempt.fromSeq` 是 T9 越界核对的区间起点，缺了它核对会退化成"核对整段历史"。
  先按"必填"处理，不静默默认 0 —— 见第 3 条。
- **Evidence**：`git log --oneline -1` → `534c0c7`；`npm test` → `252 pass / 0 fail`（起点）。
- **Outcome**：done。

## 2. F10 分配：`src/domain/assignment.js` + `task-commands.assignTask`

- **Saw**：五关来自五个地方（状态机 / dag / 成员 / 写集 / 会话），没有一处能独吞。
- **Decided**：规则仍是纯函数；`requireTask` 从 `task-plan.js` 导出复用——两处各写一份消息口径，
  迟早一处说"不存在"、一处说"读不出"，而这个区别正是批 4 修过的那个 bug。
- **Did**：`planAssignment`（五关 + 开 Attempt，`attemptId` 按 G7 编 `${taskId}#${generation}`）。
- **一次真实的自我纠错**：第一版把 `fromSeq` 的校验写成 `throw`，违反 C13（业务错误不 throw），
  而且 `buildPlan` 在 `ok()` 之外抛错，等于让调用方去 try/catch。改成在函数开头 `fail('INVALID_PAYLOAD')`。
  同一版还有一个打错的 import（`./result-proxy.js`）——这说明"一次只改一个文件"这条纪律是给人看的，
  但真正的防线是跑一次测试。
- **Evidence**：`test/assignment.test.js` 14 个用例；`test/task-commands.test.js` 新增 3 个。
- **Outcome**：done。

### 2.1 `fromSeq` 为什么必填

T9 的越界核对区间是 `[attempt.fromSeq, attempt.toSeq]`。给它默认 0 的后果**不是"少查一点"**，
而是每次核对都把整个会话历史当成这次 attempt 改的——误报，而且报得很有说服力。
所以必填；真实现里由工具层从 P10 `Sessions.currentSeq` 读来传进来。

### 2.2 一个错误码的边界（已写回契约 02）

"任务 zone 不在成员写集"用哪个码？目录里没有"分配时越界"这个专门码。
判定为 `OUT_OF_SCOPE_WRITE`：它本来就是"写越界"，只是**发现点有三个**——
分配时（F10）、守卫当场（F15）、事后核对（F16/C24）。契约 02 那一行已改成这种说法。
没有新加码，因为纪律 4 说码集是封闭的，而这不是一个新条件。

## 3. 守卫：C18 那条，看过它红

- **Evidence**：把 `if (!isWithin(...))` 改成 `if (false && …)` → 三条红：
  规则层验收、只读成员、用例层验收（`pass 266 / fail 3`）；恢复后 `269 pass`。
- **Outcome**：done。

## 4. 收口（F10）

- **Evidence**：`npm test` → `269 pass / 0 fail`，退出码 `0`；`dsh_project_check` → `12 pass / 0 warn / 0 fail`。
- **Outcome**：done。**批 5 还剩四段**：F11/F11b（成员侧）→ F12（drain）→ F13/F14（裁决与完成）。

## 5. F11 / F11b：成员侧（命令是请求，证据是事实）

- **Saw**：目录把两者写成两条不同的路——命令进队列等队长处理，证据**不进队列**（Q2）。
  合并的后果只有两种：证据排队等人点"已读"，或者命令被当事实记进历史，"我申请过"和"这事发生过"再也分不开。
- **Decided**：新增 `src/domain/report.js`（纯规则）+ `src/app/member-commands.js`（成员侧用例）。
  **与队长的三条命令分文件**，因为写的事件不是一类：队长写 `team.*/member.*/task.*`（决定），
  成员写 `command.reported`/`evidence.recorded`（报告）。混在一起，最容易发生的事是
  某个成员侧入口忘了断言 `actor.kind === 'member'`。
- **Did**：
  - `planCommandReport`：kind 白名单 → 任务可读 → attempt 属于自己（C-1）→ G6 阶段判定 →
    重复 `submit` 返回 `duplicate` → payload 校验（C31 的 `collab` 必须有 `with`/`topic`）→ `expiresAt`；
  - `planEvidenceRecord`：kind + 摘要非空 + 归属 + 阶段 + **EV3 的 64KB** + `file` 必须带 `ref`；
  - `COMMAND_TTL_MS = 24h`（G8 默认值，可按任务覆盖，缺字段用默认**不是**拒绝）。
- **Evidence**：`test/report.test.js` 19 个用例、`test/member-commands.test.js` 5 个用例。
- **Outcome**：done。

### 5.1 G6 的两张脸，写进 `attemptStage`

`可执行`（running + outcome 未定）与 `可裁决`（gate + outcome=submitted）是两件事，
而"活跃 attempt"这个说法把它们揉在了一起。所以抽成 `attemptStage(task, attemptId)`，
返回 `{ attempt, executable, decidable }`，让每条规则自己说要哪一个。
`progress`/`submit` 只要 `executable`；`blocked`/`question` 两者皆可。

**提交之后再投 `progress` 是 `ATTEMPT_STALE`** —— 不是"不理你"，是那个 attempt 已经结束了。

### 5.2 守卫：C-1 那条，看过它红

- **Evidence**：把命令路径的归属判断改成 `if (false && …)` → `✖ ACCEPTANCE: a member cannot report
  against somebody else attempt (C-1)`，`pass 290 / fail 1`；恢复后 `291 pass`。
- **顺带一个观察**：只有一条红——因为证据那条路径**自己**也有归属判断。
  这不是漏测，正好证明了"每条路径各自校验"这件事：一条路径被改坏，另一条不会替它兜住。

## 6. 收口（F11/F11b）

- **Evidence**：`npm test` → `291 pass / 0 fail`，退出码 `0`；`dsh_project_check` → `12 pass / 0 warn / 0 fail`。
- **Outcome**：done。**批 5 还剩两段**：F12（drain）→ F13/F14（裁决与完成）。

## 7. F12 drain：一条命令三种结局，其中一种不写"已处理"

- **Saw**：契约 §3 早就写明 `submit` 不写 `command.applied`，由 `task.submitted.consumedCommandId` 表达（T8）。
  reducer 上也写着"fold 不替它做推导，推导是查询层的事"。
- **Saw（于是我撞上了那个坑）**：既然没人做这层推导，被消费的 `submit` 在投影里**永远停在 `pending`**。
  第一次跑通整条链之后，第二次 drain 会把它再捞出来、发现 attempt 已结束、
  然后给一条**已经成功执行过**的命令补写 `command.rejected` ——历史被写错，不是显示问题。
- **Decided**：把推导补成查询层的两个函数，写在 `src/domain/drain.js`：
  - `consumedCommandIds(projection)`：扫全部 attempt 的 `consumedCommandId`（**永久保留**，所以能扫出全集）
    + `task.lastConsumedCommandId`；
  - `commandView(command, projection, now)`：`pending / applied / rejected / expired` 四态，
    其中 `expired` 是**视图态**（仍是 pending，等 drain 转 rejected，D13）。
  `pendingCommands` 只排除"已被消费"的，**不排除过期**——排除过期会让它们永远挂在队列里，
  既没执行也没被驳回。
- **Did**：`decideCommand`（过期→rejected / submit 且 attempt 活着→submitted / submit 且 attempt 结束→rejected /
  其余→applied）；`task-commands.drain` 逐条落事件，**一条命令一条事件**。
- **Evidence**：`test/batch5-flow.test.js` 11 个用例，含整条链的验收。
- **Outcome**：done。

### 7.1 `toSeqOf` 是入参，不给就一条都不写

`submit` 的 `toSeq` 是 T9 核对区间的终点，只有 `Sessions` 知道。所以 drain 收 `toSeqOf(attempt)`；
拿到 `undefined` 时**在写任何东西之前** `INVALID_PAYLOAD`。
用例证明了这一点：缺 `toSeqOf` 时存储一条不动，命令仍然是 `pending`。

## 8. F13 / F14：裁决与完成

- **Did**：`src/domain/review.js` 的 `planVerdict` / `planCompletion`，用例层的 `review` / `completeTask`。
- **Decided**：完成的三个条件**分开报**，因为三种情况的下一步完全不同：
  没 pass 裁决 → 队长；没证据 → 成员；越界 → 队长看那次会话。
  合成一句"条件不满足"等于让人自己猜。
- **Decided**：`scopeOk` 是**入参**，不给就报错——**绝不默认 true**。
  越界核对要读会话变更集（P7），那是批 6 的事；这一层只收结论。
- **Evidence**：`test/batch5-flow.test.js` 覆盖 fail 回池子、二次裁决被拒、缺证据、缺裁决、越界拒绝。
- **Outcome**：done。

### 8.1 两处真 bug，都是用例逼出来的

| 现象 | 真相 | 修法 |
|---|---|---|
| 完成任务永远 `TASK_NOT_READY`（缺证据） | `planCompletion` 读的是 `task.evidence`，而投影里**根本没有这个字段**——证据是独立实体 | 改成数 `evidence` 实体，且**按任务**数，与 fold 的 `evidenceCountOf` 同口径 |
| `task.revoked` 让任务直接 `unavailable` | 我漏了 `attemptId`，reducer 报 "no attempt undefined on this task" | 用例补 `attemptId`（目录 #15 本来就有这个字段）；reducer 补一条明确的 `bad('task.revoked needs attemptId…')` |

第二条值得记：**报错里出现 `undefined` 就说明校验位置错了**。payload 缺字段应该在 reducer 入口就说清楚。

## 9. 守卫：两处，都看过红

| 破坏 | 结果 |
|---|---|
| `pendingCommands` 不再排除"已被消费"的命令 | `✖ a consumed submit is never drained twice`（`300/1`）——就是第 7 条那个真 bug 的回归守卫 |
| 关掉 drain 的过期判定 | `✖ an expired command is rejected, never executed (D13)`（`300/1`） |

恢复后 `301 pass / 0 fail`。

## 10. 收口（批 5）

- **Did**：契约 01 §3 补一段"推导从哪里读"（实现注记），把 completeness 的来源写清楚。
- **Evidence**：
  - `npm test` → `301 pass / 0 fail`，退出码 `0`；
  - `dsh_project_check` → `12 pass, 0 warn, 0 fail`。
- **Outcome**：done。**批 5 完成**（F10–F14 全部落地）。

## 未验清单（跟着走）

| # | 没验到的事 | 说明 |
|---|---|---|
| — | F11–F14 | 本轮只做到分配；后四段按上面的顺序继续 |
| — | `fromSeq` 的真值 | 现在由调用方给；批 7 接 `Sessions` 后要接上 `currentSeq`，否则工具层会传 0 |
| — | 分配的并发 | 单写者（队长）下不存在两个 assign 同时成功；多实例只读降级在 D4，未实测 |
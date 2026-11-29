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
- **状态**：进行中。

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

## 未验清单（跟着走）

| # | 没验到的事 | 说明 |
|---|---|---|
| — | F11–F14 | 本轮只做到分配；后四段按上面的顺序继续 |
| — | `fromSeq` 的真值 | 现在由调用方给；批 7 接 `Sessions` 后要接上 `currentSeq`，否则工具层会传 0 |
| — | 分配的并发 | 单写者（队长）下不存在两个 assign 同时成功；多实例只读降级在 D4，未实测 |
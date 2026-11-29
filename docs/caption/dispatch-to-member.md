# 派活：把工作单送进成员的会话

- **任务**：队长派活之后，成员会话**真的收到**工作单（否则成员永远不开始——它不会自己去轮询投影）。
- **流程**：A（改代码）。
- **已批准**：用户 2026-11-29（"可以"），承接 [批 8 §12.2](batch8-tools-and-panel.md) 的 U-7 与
  [member-tool-surface](member-tool-surface.md) 的"没人能跟成员说话"。
- **门禁**：`npm test` 全绿 **且** `dsh_project_check` 12 条全绿。
- **验收**：`myteam_task_assign` 之后，成员会话收到工作单并**真的开始干活**（事件里出现成员上报）。
- **状态**：**未达成**。投递已实现并能走到宿主的最后一道门，但被"成员不是可续接子代理"挡住。
  三次真机报错把问题一步步逼清楚，见 §3。

## 1. 摸底：宿主的送信入口

`cordis_inspect` 的 `subagents` 服务：

```ts
async sendMessage(sender: Agent, targetId: SessionId, content: ContentBlock[],
                  options: SubagentSendMessageOptions): Promise<MessageId>
```

> Steer one model-authored message to **another member of the same subagent tree**.
> A running target receives it at its next step; an idle target starts a turn.
> A cold target **resumes** under its runtime subagent tree root…
> **throws** when the target is outside the tree, **cannot resume**, or rejects input.

同时拿到的还有两件此前"没给"的类型：

```ts
export interface SubagentSendMessageOptions { readonly signal: AbortSignal }   // 必填
export type SubagentInterruptAuthority = { readonly kind: 'user' }
                                       | { readonly kind: 'ancestor', readonly agent: Agent }
```

- **Decided**：`deliver(spec)` 走 `sendMessage`，`sender` 用 `agents.get(会话)` 拿活的那份
  （`Agent` 目录声明就是 `{ readonly id }`，拿活的只是让宿主把归属记对）。
- **Decided**：`signal` 用 `AbortSignal.timeout(30s)`。**送不到要马上失败**，
  挂着不动会让队长以为成功。
- **Did**：`interrupt` 改用 `subagents.interrupt(id, { kind: 'user' })`；`interruptByUser` 降为备用。
- **Evidence**：`test/agents-adapter.test.js` 16 个用例（含"必须传真 AbortSignal"这条——
  它就是第一次真机崩溃的原因）。

## 2. 派活时带上工作单

- **Did**：`myteam_task_assign` 成功写事件之后投递工作单，内容是
  任务 id / attempt id / **zone（从任务读，不向调用方要）** / 用哪个工具报告 / 证据要求。
- **Decided**：投递失败**不算派活失败**。attempt 已经落盘，说失败会招来一次重复分配。
  所以返回 `ok:true` + `delivered:false` + 失败原因，message 里明说"没送到"。
- **Evidence**：`test/captain-tools.test.js` 8 个用例，含"送到哪、送了什么、送不到时怎么报"。

## 3. 真机三次报错，一次比一次靠近根因

| # | 报错 | 说明 |
|---|---|---|
| 1 | `Cannot read properties of undefined (reading 'throwIfAborted')` | 我传了 `options = {}`，而 `signal` 是**必填**。已修（§1） |
| 2 | （修完 `signal` 之后）未直接观察到 | —— |
| 3 | `subagent "session-…" has no supported continuation state and cannot be resumed; choose a different target` | **成员不是可续接子代理**：`agents.create` 造出来的会话没有 continuation state，`sendMessage` 对冷目标要 resume，于是拒绝 |

第 3 条是**模型层**的问题，不是参数问题：

- `subagents.sendMessage` 面向的是**同一棵 subagent 树里的可续接成员**；
- 我们的成员是 `agents.create` 直造的 agent，宿主眼里它不是 subagent（`origin`/`delegationDepth`/
  provider 的 `prepareContinuable` 都没有），所以"没有 continuation state"。

### 3.1 正确做法（下一步，未实施）

用 `subagents.startActivation(spec)` 建成员，而不是 `agents.create`：

```ts
startActivation(spec: SubagentActivationSpec & { readonly childId: SessionId })
  : Promise<SubagentActivation & { readonly messageId: MessageId }>
// SubagentActivationSpec 要 provider / label / prompt / parent / signal / delivery
```

障碍：**`provider` 的名字是运行期注册的**，目录里查不到（`registerProvider` / `getProvider(name)`），
所以得先在真机里问出注册了哪些 provider，再决定成员挂在哪个下面。
`SubagentActivation` 还带 `result: Promise<SubagentResult>` 与 `dispose()`——**它有生命周期**，
谁来持有它、什么时候关，是这次要一起想清楚的事（不是换个 API 就完）。

### 3.2 死路：`meta.origin = 'subagent'` 不够

试过在 `agents.create` 的 `meta` 上加 `origin: 'subagent'`（`CreateAgentOptions.meta` 里确实有这个字段），
想让裸造的会话看起来像子代理。真机结果**一模一样**：

```
subagent "session-2-e246329e" has no supported continuation state and cannot be resumed
```

所以 continuation state 不是靠一个 `meta` 标记就能有的——它得由 provider 在
`prepareContinuable` 里**真的建出来**。这条试验已从代码里撤掉（无效的标记只会让树的记账变乱）。

## 4. 收口

- **Evidence**：`npm test` → `412 pass / 0 fail`（`+4`）；`dsh_project_check` → 12 pass。
  真机：聘任 → 建任务 → 分配**全部成功**（`task__t2__2.json` 是 `task.assigned`），
  只有投递这一步被第 3 条挡住。
- **Outcome**：**部分完成**。投递能力落地并接到派活上；**成员仍未真的收到活**。
- **未验清单**：
  | # | 没验到的事 | 卡在 |
  |---|---|---|
  | — | 成员收到工作单并开工 | 要用 `startActivation` 重做成员的创建方式 |
  | — | `restrict` 是否真的生效 | 同上（成员起来之后才谈得上） |
  | — | `interrupt` 的真效果 | 类型已确认，但**没真打断过一个跑着的 agent** |
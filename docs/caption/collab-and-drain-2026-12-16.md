# Caption：批 1 · 成员之间能说话 + 解散要有收尾

- Task：落 [11-理念对照与升级点](../architecture/11-理念对照与升级点.md) §4 的**批 1**——
  ① 成员之间（以及成员与队长之间）能发定向消息，不再只能"汇报给队长再等转述"；
  ② 解散团队前要有收尾检查（有活跃成员 / 有未结束的 attempt 时要拒，`force` 才放行），
  不在"解散"之后留下还在跑的会话。
- Criteria：
  1. 成员能发一条消息给另一个成员或队长，**落一条 `message.sent` 事件**；投递失败要说实话，不假装送达；
  2. 收件箱只返回发给自己的消息，按时间倒序，**读不写事件**（I3：只读不产生业务事件）；
  3. 解散在有活跃成员或未结束 attempt 时被拒（`TEAM_BUSY`，带计数与下一步），`force` 只对"活跃成员"放行，
     **有未结束 attempt 时永远拒**——否则投影里会留下一个永远 running 的任务；
  4. `npm test` 全绿（新用例含负例，且每条都亲眼看它红过）；`dsh_project_check` / `dsh_plugin_check` 0 fail；
  5. 真机（沙盒）至少一条：两成员互发一条消息 + 解散被拒。
- Gate：`npm test` + `dsh_project_check({path:"."})` + `dsh_plugin_check({path:"."})`；真机用沙盒 `test1`
- Flow：A（改代码）
- Approved：2026-12-16 22:00 — 我在 11 §4 里给的批 1 是「C 解散收尾 + A 最小版」，用户回「可以」

## Plan

- [ ] 1. 契约先改：`01` 加 `message.sent`（#36）与实体 `message`，`02` 加 `TEAM_BUSY`；`EVENT_TYPES` + reducer + 单测（check: 负例红过）→ entry 1
- [ ] 2. 用例层 `message-commands.js`：谁能发给谁、目标必须存在、正文非空；收件箱只读（check: 单测含"人类不能发"）→ entry 2
- [ ] 3. 工具面 4 个（成员 tell / inbox，队长 message / messages）+ catalog（check: 目录漂移测试绿）→ entry 3
- [ ] 4. 解散收尾：`dissolveTeam` 加 precheck + `force`，命令收 `force` 参数（check: 三条负例）→ entry 4
- [ ] 5. 真机：沙盒里两成员互发 + 解散被拒（check: 事件落盘 + 命令回话）→ entry 5
- [ ] 6. 文档与门禁：契约 01/02、10-生命周期 M 链补一行、AGENTS §8（check: 三条门禁 exit 0）→ entry 6

## 1. 契约与 reducer

- **Saw**（为什么先动契约）：
  - 现有事件到 #35（`task.dispatch.failed`）为止，没有任何"消息"实体；
  - 协作在数据上只有两处痕迹：`command.reported` 的 `collab` 字段（事后记录，要等 `myteam_drain`）
    和成员直属汇报（`myteam_collect_reports`，只对**自己的子成员**）；
  - 结论：成员 A 想找成员 B 对接接口，路径是 "A 报给队长 → 队长 drain → 队长转述"，队长是唯一路由器。
- **Decided**：
  - 一条消息 = 一个实体（`message__<id>__1`），由接收方从投影里读；
  - **不引入已读状态**：那需要 `message.read`，而"读一次标记 N 条"会变成一次动作写 N 条事件（违反 C3 的初衷）。
    批 1 先只回答"能不能送到"，已读等真实使用量出来再说（记在 §5 未做里）；
  - 投递（唤醒成员会话）**不算业务事件**：先写 `message.sent`，再尝试投递，结果只体现在工具回话里——
    消息本来就会留在收件箱里，投递失败不等于消息丢了。
- **Did**：
  - `docs/contracts/01-事件目录.md`：实体集合加 `message`，目录加 #36 `message.sent`；
  - `docs/contracts/02-错误码.md`：加 `TEAM_BUSY`；
  - `src/kernel/types.js`：`ENTITY_KINDS` 加 `message`；
  - `src/domain/events.js`：`EVENT_TYPES` 加 `message.sent`；
  - `src/domain/projection/message.js`：`MESSAGE_KINDS` + reducer（发件人只能是成员/队长、收件人不能是自己、正文非空）；
  - `src/domain/projection/reducers.js`：注册。
- **Evidence**：
  - `node --test test/unit/message.test.js` → **7 pass**（成员→成员 / 成员→队长 / 队长→成员 / 带 taskId /
    发给自己 / 人类发件人 / 五种形状错误）；
  - `projection.test.js` 的"类型表 ≡ reducer 表"仍绿（新类型两边都登记了）；
  - `types.test.js` 的实体清单改成九种后绿（这是一条**会红的**断言，不是摆设）；
  - **验红**：把 reducer 里的"不能发给自己"改成 `if (false && …)` → `nobody can message itself` 立刻红；改回即绿。
- **Outcome: done**（契约、类型表、reducer、单测四件对齐；用例层还没写，所以现在没有人能发出这条事件）

## 2. 用例层：谁能发给谁

- **Did**：
  - `src/app/message-commands.js`：`sendMessage` / `inbox` / `sentBy`；
    - 成员只能发给**同团队**的成员，或 `'captain'`；队长只能发给**本团队**的成员；
    - 目标成员必须存在且可读（`NOT_FOUND`），正文 1–4000 字，`kind` 取自 `MESSAGE_KINDS`；
    - `taskId` 可选，但**给了就必须存在**（`NOT_FOUND`）——不做"存一个指不到的引用"。
  - `inbox` 只读：从投影里筛 `to === 我`（成员 = 自己的 memberId，队长 = `'captain'`），按 `at` 倒序，`limit` 默认 20。

## 3. 工具面

- **Did**：
  - `src/app/tools/message.js`：成员 `myteam_tell`（发给成员或队长）/ `myteam_inbox`（只读收件箱）；
    队长 `myteam_message`（发给成员）/ `myteam_messages`（收件箱）；
  - `src/app/tools/catalog.js`：38 → 42 条（两个名字分开是**故意的**：成员作用域会 `deny` 掉队长工具名，
    同名会让成员的收件箱被自己的 `deny` 摘掉——`test/member-setup.test.js` 钉过同一类坑）；
  - `src/app/tools/member.js` / `captain.js`：接上两个工厂。

## 4. 解散收尾

- **Saw**：`dissolveTeam` 只校验"是人类 / 团队存在 / 非 dissolved"就写 `team.dissolved`；
  reducer 不级联，成员还是 `active`、attempt 还在跑。
- **Decided**：
  - **有未结束 attempt → 永远拒**（哪怕 `force`）：解散后没有人会再推进它，投影里会留一条永远 `running` 的任务，
    而"不猜"要求投影说真话；
  - **有活跃成员 → 默认拒**，`force: true` 才过；`force` 时把事件里记下 `{forced, activeMembers, openAttempts}`，
    并由命令层对活跃成员逐个"叫停回合"（与 `/myteam_member_stop` 同一落点，不写业务事件）。
- **Did**：`team-commands.dissolveTeam` 加 precheck；`dissolve-command.js` 解析 `force`。

## 5. 真机

- （待 entry 5）

## 6. 文档与门禁

- （待 entry 6）

## 5. 未做（明确留给后面的批次）

- **已读标记**（`message.read`）：需要先决定"标记已读算不算业务动作"，批 1 不做；
- **广播**（`to: '*'`）：一条事件收件人多，先不做，队长逐条发；
- **面板**：消息暂时只在工具回话里可见，面板「团队」页的消息区留给批 2；
- **批 2**：模板声明能力需求（`requires`）与角色能力标签。
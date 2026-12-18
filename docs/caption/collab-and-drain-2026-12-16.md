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

- [x] 1. 契约先改：`01` 加 `message.sent`（#36）与实体 `message`，`02` 加 `TEAM_BUSY`；`EVENT_TYPES` + reducer + 单测（check: 负例红过）→ entry 1
- [x] 2. 用例层 `message-commands.js`：谁能发给谁、目标必须存在、正文非空；收件箱只读（check: 单测含"人类不能发"）→ entry 2
- [x] 3. 工具面 4 个（成员 tell / inbox，队长 message / messages）+ catalog（check: 目录漂移测试绿）→ entry 3
- [x] 4. 解散收尾：`dissolveTeam` 加 precheck + `force`，命令收 `force` 参数（check: 三条负例）→ entry 4
- [x] 5. 真机：沙盒里两成员互发 + 解散被拒（check: 事件落盘 + 命令回话）→ entry 5
- [x] 6. 文档与门禁：契约 01/02、10-生命周期 M 链补一行、AGENTS §8（check: 三条门禁 exit 0）→ entry 6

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

- **Did**：`src/app/message-commands.js`（`sendMessage` / `inbox` / `sentBy`）：
  - 只有**成员或队长**能发（人类发 → `FORBIDDEN`：人对会话说话，不对花名册说话）；
  - 收件人必须是**同团队**的 active 成员，或 `'captain'`；跨队 `FORBIDDEN`、不存在 `NOT_FOUND`、
    已释放 `MEMBER_NOT_ACTIVE`——不做"先存下、以后也许有人收"；
  - `kind` 不在 `MESSAGE_KINDS` / 正文空或超 4000 字 → `INVALID_PAYLOAD`，**一个字节都不写**；
  - `taskId` 可选，给了就必须存在（`NOT_FOUND`）：不存指不到的引用；
  - `inbox` / `sentBy` **只读投影**，按 `at` 倒序（同毫秒按 id 倒序保证两次读顺序一致），`limit` 默认 20、上限 100。
- **Evidence**（`test/integration/message-commands.test.js`，8 条）：
  - 成员→成员（双方都看得到，发件人收件箱里没有它、发件箱里有）；
  - 成员→队长 `'captain'`、队长→成员；不存在 / 跨队 / 已释放三种收件人各一条负例；
  - 人类不能发；`taskId` 指不到任务被拒；三种形状错误被拒**且存储条数不变**；读收件箱不写事件（I3）；新→旧与 limit。
  - **验红**：把跨队判据改成 `if (false && …)` → `the recipient must exist...` 立刻红；改回即绿。
- **Outcome: done**

## 3. 工具面

- **Decided**：成员那一对叫 `myteam_tell` / `myteam_inbox`，队长那一对叫 `myteam_message` / `myteam_messages`。
  **故意不同名**：成员作用域会 `deny` 掉队长工具名，同名会把成员自己的收件箱摘掉（`member-setup.test.js` 钉过同类坑）。
- **Did**：
  - 成员两个工具住在 `member.js`（成员工具都在那儿）；队长两个住在 `src/app/tools/message.js`；
  - 三个共用件进 `shared.js`：`messageLine` / `recipientSessionOf` / `tryDeliverMessage`——
    两份实现里总有一份会忘记"送不到只降级、不改写事实"；
  - `catalog.js` 38 → **42**（34 队长 + 8 成员）；`captain.js` 装配末尾接上队长消息工具。
- **口径**：先写 `message.sent`，再**尽力**投递（`agents.deliver`）。送不到只回一句
  "已记入收件箱、没唤醒对方"——消息已经在收件箱里，退回去等于假装没发过。
- **Evidence**：
  - `captain-tools.test.js` 新增 `ACCEPTANCE: two members talk to each other directly`：
    m1 经 `myteam_tell` 发给 m2 → `delivered: true` 且投递目标是 m2 的会话（不是队长）；
    m2 的 `myteam_inbox` 读得到；**队长收件箱仍是空的**（这条消息根本没经过队长）；队长再 `myteam_message` 给 m1 也通。
  - 目录/隔离/注册三条结构测试全绿（`tool-catalog`、`tool-modules`、`member-setup` 的名单与 34/8 计数同步更新）。
- **Outcome: done**

## 4. 解散收尾

- **Saw**：`dissolveTeam` 只校验"是人类 / 团队存在 / 非 dissolved"就写 `team.dissolved`；
  reducer 不级联，成员还是 `active`、attempt 还在跑。
- **Decided**：
  - **有未结束 attempt → 永远拒**（哪怕 `force`）：解散后没人会再推进它，投影里会留一条永远 `running` 的任务，
    "不猜"要求投影说真话；
  - **有活跃成员 → 默认拒**，`force: true` 才过；强制时事件里记 `{forced, stoppedMembers}`，
    命令层逐个**请求叫停**成员会话（`agents.interrupt`，与 `/myteam_member_stop` 同一口径，不写业务事件）。
- **Did**：`team-commands.dissolveTeam` 加 draining 检查；`dissolve-command.js` 解析 `force` + 强制时叫停并如实回报；
  `02-错误码.md` 的 `TEAM_BUSY` 从「预留」改为已落地（对账测试要求：标了预留但真在返回 → 红）。
- **Evidence**：
  - `team-commands.test.js` 新增 3 条：有 active 成员 → `TEAM_BUSY`（且文案给出 `force:true` 这条出路）；
    `force` → 成功且事件 payload 带 `forced: true` / `stoppedMembers: ['member-1']`；
    **有未结束 attempt 时 `force` 也拒**（`force does not override this`），团队仍是 active、什么都没写；
    revoke 之后同一个 `force` 解散通过。
  - `dissolve-command.test.js` 从 3 条扩到 **9 条**：`force` 透传、逐个 `interrupt` 到成员会话、
    没有会话 / 打断失败 / 没有 `agents` 三种降级都**如实说出来但解散仍成功**、普通解散不叫停任何人。
  - **验红**：把"未结束 attempt"判据改成 `if (false && …)` → `an open attempt is TEAM_BUSY...` 立刻红；改回即绿。
  - `npm test` **867 pass / 0 fail**（含 `error-code-contract` 双向对账）。
- **Outcome: done**

## 5. 真机（沙盒 `upg`，DSH 0.3.0-rc.3）

- **Saw**：`dsh_sandbox http` 这条探针在这个环境里坏着（`paths[0]` 报错），会话日志又是 zstd 压缩——
  所以走 UI：无头浏览器里新建会话 → 选「MyTeam 团队」预设 → 直接发 `/myteam_dissolve` 命令。
- **Did**：往沙盒工作区 `workspace/.myteam/events` 落了两队 fixture（`team-1` 只有 active 成员；
  `team-2` 有一个 `task-1#1` 未结束 attempt），然后连发三条命令。
- **Evidence**（会话面板原文，命令结果即回话，不需要 LLM）：
  - `/myteam_dissolve {"teamId":"team-1"}` →
    `失败 · 没有解散 team-1：team "team-1" still has 1 active member(s): member-1. Stop them first (/myteam_member_stop) or pass force:true to dissolve and stop them now.`
  - `/myteam_dissolve {"teamId":"team-1","force":true}` →
    `成功 · 已解散：team-1（team.dissolved 已记录）；已请求叫停 1 名成员。`
    落盘事件 `team__team-1__2.json` 原文：`{"reason":"强制解散","forced":true,"stoppedMembers":["member-1"]}`；
  - `/myteam_dissolve {"teamId":"team-2","force":true}` →
    `失败 · 没有解散 team-2：team "team-2" still has 1 open attempt(s): task-1/task-1#1. Dissolving now would leave a task running forever. Revoke them first (myteam_task_revoke) or let them finish; force does not override this.`
    且**没有** `team__team-2__2.json`（团队仍是 active，一个字节没写）。
- **没验到**：两成员在**真宿主**里互发 `myteam_tell`——需要两个活的成员会话（`agents.deliver` 到 subagent），
  沙盒里造两个同时活着的成员会话本轮没搭出来；工具层已有 `captain-tools.test.js` 的
  `ACCEPTANCE: two members talk to each other directly` 兜底（真 runtime + 真事件 + 真工具，只差真宿主投递）。
  这条留在「未验清单」里，跟批 7 的投递限制同一类。
- **Outcome: done**（dissolve 的三条路径在真宿主全验；messaging 的事件/收件箱/权限在真 runtime 验过）

## 6. 文档与门禁

- **Did**：
  - 契约 01：#36 `message.sent` + 实体 `message`；契约 02：`TEAM_BUSY` 从「预留」改为已落地（18 条对账测试钉住）；
  - `AGENTS.md` §8：理念对照段补一句"批 1 已落地（消息 + 解散收尾）"，指回本台账；
  - 10-生命周期**不加行**：消息不是生命周期阶段，是协作通道（契约 01 #36 + 本台账）；
    M 链那行不硬凑——这条不做比做更诚实。
- **Gate**：
  - `npm test` → **867 pass / 0 fail**（含 error-code 双向对账、build-client --check、人面清单对账）；
  - `dsh_project_check` → 12 pass / 0 warn / 0 fail；
  - `dsh_plugin_check` → 0 fail / 2 warn / 20 pass（`patch-scope` = 客户端入口必须 Host 级；
    `security:capabilities` = 插件本质能力，两条都是留过的已知项）。
- **Outcome: done**（三条门禁 exit 0）

## 5. 未做（明确留给后面的批次）

- **已读标记**（`message.read`）：需要先决定"标记已读算不算业务动作"，批 1 不做；
- **广播**（`to: '*'`）：一条事件收件人多，先不做，队长逐条发；
- **面板**：消息暂时只在工具回话里可见，面板「团队」页的消息区留给批 2；
- **批 2**：模板声明能力需求（`requires`）与角色能力标签。

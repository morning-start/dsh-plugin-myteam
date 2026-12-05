# Caption: 成员投递修好 —— 投递失败时按需换绑

- Task: 让「先聘任、后派活」也能真的送达：成员会话冷掉之后，派活不能只剩 `DELIVERY_FAILED`；按需换绑一个新的同角色会话，把工作单送到，并让任务跑完。
- Criteria:
  1. 冷成员派活不再必然失败：投递前若成员会话不活，自动换绑一个新会话（`member.rebound`，generation+1），再派活；送不到仍按现在的失败回滚，不假装成功。
  2. 单测覆盖：换绑命令的授权/世代/成员状态；assign 的前置换绑分支（不依赖真宿主）。
  3. 真宿主（`dev` 沙盒）证据：聘成员 → 等它空闲 → 派活 → 成员收到工作单并写出 `command.reported`；面板成员 gen 从 1 变 2。
  4. 两条门禁绿：`npm test`、`check-project.mjs`。
- Gate: `npm test`；`node <dsh-plugin-creator>/scripts/check-project.mjs <本目录>`；真宿主沙盒一轮。
- Flow: A（改代码：先测后接线，只有证据算过）
- Approved: 用户 2026-12-05「批准：投递前换绑（推荐）」（`ask_user_question` 选项一）
- Goal: 本轮的 `get_goal` 读到一个已完成的旧目标（设计稿），`update_goal` / `create_goal` 被宿主要求「direct human turn」拒绝，本轮按台账推进，收口时再处理目标。

## Plan

- [x] 1. 新增 `rebindSession` 用例 + 契约/错误码说明 + 单测 — 见 §2
- [x] 2. assign 投递前 ensure-live：不活就先 spawn 新会话 + `member.rebound` 再派活 — 见 §3
- [ ] 3. 真宿主证明冷成员派活成功 — 检查：沙盒里聘成员→等 60s→派活→成员 `command.reported` 落盘、面板 gen=2
- [ ] 4. 文档与台账收口 — 检查：契约 01/04、AGENTS §8、台账 §3.63 与 §4 更新；`check-project` 绿

## 1. 调查：修法为什么是「投递前换绑」而不是「重试投递」

- Saw:
  - 真宿主探针（§3.62）：`spawn` provider 不能冷续——成员开局回合结束、会话卸载后，`sendMessage` 恒 `NOT_RESUMABLE`；`agents.resume` 能让会话加载，但管理器仍不认它可续。
  - `task.assigned` 的 attempt 里带 `sessionId`（`planAssignment` 取成员 `sessionRef`），而 drain / board / `toSeq` 都读这个 id；所以**换绑必须发生在 assign 之前**，否则 attempt 指向一个死会话。
  - 桌面那次成功：聘任后立刻派活，成员还在开局回合里（活的）。窗口是真实存在的。
- Decided: 派活前置「ensure-live」——成员会话不活就现场 spawn 一个新会话（同一角色、同一工具面），先写 `member.rebound`（generation+1），再 assign（attempt 记新会话），再投递工作单。新会话刚起来、还在开局回合里，投递落在活窗口；送不到仍走现有回滚。
  不做 B（换 `fork` provider：会继承队长历史，身份串）也不做 C（开局常驻轮询：烧 token，违背 D27）。
- Did: 只做了调查与提案，没改代码。
- Evidence: 台账 §3.62 的探针表；`src/app/tools.js` 的 assign 段（attempt 与 delivery 顺序）；`src/app/task-commands.js` 的 `assignTask`；`src/domain/projection/member.js` 的 `member.rebound`（generation 已支持）。
- Outcome: unverified（等批准）
## 2. `rebindSession`：一条事件把成员指到新会话

- Saw: `member.rebound` 早就在 `EVENT_TYPES` 与 reducer 里（generation 由 reducer 兜底），契约 #9 也写着，但**没有用例层**——没有任何代码能写它。契约原来写"Attempt 全部失效记录"，与"有活跃 attempt 时换绑会毁掉 drain 的结束窗口"冲突。
- Decided: 新增 `team-commands.rebindSession`（队长动作）：非 active、同会话、空会话 id、**有活跃 attempt** 四种拒绝；payload 记 `{sessionRef, previousSessionRef}`，generation 由用例层 +1 并接受 reducer 兜底。同时把契约 #9 的口径改成"有活跃 Attempt 时拒绝，不碰 Attempt"。
- Did:
  - `src/app/team-commands.js`：`rebindSession`（`requireCaptain` + `hasLiveAttempt` 守卫 + `appendOne` 一条事件）。
  - `docs/contracts/01-事件目录.md` 行 9 改写。
  - `test/team-commands.test.js`：4 条——换绑成功（gen 1→2、事件类型、只写一条）；成员 actor / 同会话 / 已暂停三种拒绝；有活跃 attempt 时 `MEMBER_BUSY` 且不写事件。
- Evidence: `node --test test/team-commands.test.js` → **19 pass / 0 fail**（新增 4 条在其中）。
- Outcome: done

## 3. 派活前置 ensure-live：冷会话先换绑再 assign

- Saw: `agents.deliver` 在成员冷掉后恒 `NOT_RESUMABLE`（§3.62）；而 `task.assigned` 的 attempt 记的是**派活那一刻**成员会话 id，drain / board / toSeq 都读它——所以换绑必须在 assign 之前，事后补 no-op。
- Decided: `myteam_task_assign` 在 assign 之前调 `agents.isLive`；不活就 spawn 一个同角色新会话（角色按"项目 → 全局"解析，与聘任同一条回退），写 `member.rebound`，refresh，再 assign、再投递。spawn 失败或换绑失败都**如实失败**（`DELIVERY_FAILED` / 原错误码），不假装送到；送不到仍走原有的 revoke 回滚。
- Did:
  - `src/adapters/agents.js`：新增 `isLive(session)`（只查 `sessions.get`，不 resume、不启动回合）。
  - `src/app/tools.js`：assign 前 ensure-live 分支；成功消息带上「成员会话已换绑…generation N」；顺手修了 catch 缺 `}` 的拼接行。
  - 测试：`test/captain-tools.test.js` 新增 ACCEPTANCE——`agents.live=false` 时聘成员→建任务→派活：`assign.rebound=true`、工作单发给**新**会话、成员 `sessionRef` 指向新会话且 generation=2、attempt 的 sessionId 也是新会话；假 Agents 增加 `isLive`。
- Evidence:
  - 单测：`node --test test/captain-tools.test.js` → **25 pass / 0 fail**。
  - **守卫看过它红**：把 ensure-live 的条件改成 `if (false && …)`，只跑冷会话那条 → 失败（`冷会话必须换绑，不能假装送到`）；改回后重新绿。
  - 全量：`npm test` → **577 pass / 0 fail**；`check-project` → **12 pass / 0 warn / 0 fail**。
- Outcome: done

## 4. 真宿主：冷成员派活 → 换绑 → 干活 → 交卷

- Saw: 沙盒里 `team-1-b10b6d34` 的三名成员是上一轮聘的，会话 `session-4-c3953ea4` 早已卸载——正是"冷成员"。
- Did: 重启 `dev` 沙盒（`DSH_HOME=tmp/sandboxes/dev/home`，端口 3101，headless Edge CDP），打开旧会话，让队长直接
  `myteam_task_assign task-10-0f6ac0db → member-5-987875e6`；随后 `myteam_drain` 一次。
- Evidence:
  - 工具返回原文：`已派给 member-5-987875e6，attempt task-10-0f6ac0db#2；工作单已送达成员会话；成员会话已换绑：session-1-f0c5c102（generation 2）`
  - 落盘事件 `member.rebound`：actor=captain(team-1-b10b6d34)、`revision: 2`、payload `{sessionRef:{id:session-1-f0c5c102,generation:2}, previousSessionRef:{id:session-4-c3953ea4}}`。
  - 成员**确实收到了**：落盘 `command.reported`（member-5-987875e6，`session-1-f0c5c102`）`kind: progress`，随后 `kind: submit`
    （note 写明用 `myteam_clone_self` 派出 `member-6-f23eb921` 写 `src/a.txt` / `src/b.txt`，附 evidence-9-f2a14a3d）。
  - 队长 `myteam_drain` → `已处理 1 条：command-2-0e3fe286=applied`。
  - 面板：成员数 3→4（分身出现）、工程师详情 `世代 / 深度：gen 2 · d1`；截图
    `docs/caption/rebind-cold-member-2026-12-05.png`、`docs/caption/rebind-member-gen2-2026-12-05.png`。
  - 工作区实文件：`src/a.txt`、`src/b.txt` 各 5 字节，内容 `hello`。
- Outcome: done

## 5. 文档收口

- Did: 契约 01 #9 改口径；`docs/caption/run-human-approval.md` §3.63；`AGENTS.md` §8；测试与实现见 §2/§3。
- Evidence: `npm test` **577 pass / 0 fail**；`check-project` **12 pass / 0 warn / 0 fail**。
- Outcome: done

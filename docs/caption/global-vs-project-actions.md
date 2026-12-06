# 全局与项目级动作的归属（复制 / 建队）

## 0. 原则

动作跟着**上下文**走：全局库是跨项目的，只负责“看 + 管理（编辑 / 下架）”；任何“进入某个项目”的动作
（复制定义、建队、聘任）都从**项目级**发起。全局页没有“当前项目”，所以全局页上不再有「复制到项目」。

## 计划

- [x] **P1-A** 全局页去掉「复制到项目」；项目定义页加「从全局库引入角色」（单角色）；复制提示改成
  `.myteam/roles` 口径。—— 见 §1
- [x] **P1-B** 团队页 `新建团队 ▾` 拆分按钮 + 菜单（手动 / 从蓝图构建 / 从全局角色选配）+ 空团队态入口 +
  建队向导（手动、蓝图两个来源先行）。—— 见 §2
- [x] **P2** 「从全局角色选配」多选 + 数量 + 同时复制到项目（批量命令）。—— 见 §3
- [x] **P3** 「追加到已有团队」模式（复用向导，选 teamId，冲突提示）。—— 见 §4

## 1. P1-A：全局不再有「复制到项目」

- Did（客户端）：
  - `definitionActions` 去掉 copy 按钮：内置项什么操作都没有，非内置只留「下架」；
  - 全局库副标题改成：“改这里不会改任何项目。要在项目里用，从项目的定义页「从全局库引入角色」或团队页建队发起”；
  - 项目定义页顶部加「从全局库引入角色」：列出**全局有、项目没有**的角色，逐个「引入」，
    复用现有 `/myteam_global_copy {"to":"project"}`；复制后由 `runGlobalAction` 刷新快照。
- Did（服务端文案）：`global-copy-command` 的成功文案改成
  `已引入到项目：角色 <id> → <root>/.myteam/roles（v1；之后在项目里编辑它不影响全局原件）`，
  不再说“副本要再发布一次才更新”（那是反向发布的语义）。
- Evidence：
  - 单测：全局角色页不再出现「复制到项目」（内置/非内置两条）；项目定义页「从全局库引入角色」→ 只列缺失角色 →
    点「引入」调用 `copy {kind:'role', id, to:'project'}`（新增 1 条，696 pass）。
  - 真机：全局库页 `hasCopy=false`；项目定义页列出 3 个可引入角色（工程师 / 需求负责人 / 审查者），
    点「引入」后提示 `已引入到项目：角色 product → …/.myteam/roles（v1；…）`，文件出现在
    `default-workspace/.myteam/roles/product.json`，项目角色数从 1 变 3；`console` 无报错。

## 2. 未做 / 注意

- 蓝图 / 工作流在项目定义页还没有“引入”入口（只有角色有）；等 P1-B 的建队向导消费蓝图，再决定是否要项目副本。
- 全局页“下架”仍是全局动作（归档），与项目无关，保留。
- 面板的所有“建队 / 聘任”仍是生成指令，不替模型调队长工具（actor 是 captain），这条边界不变。
## 2. P1-B：团队页「新建团队 ▾」+ 建队向导

- Did（客户端）：
  - 团队页头部换成拆分按钮：主键「新建团队」开向导；右侧 ▾ 打开菜单（role=menu）：
    手动新建 / 从蓝图构建…（无蓝图时禁用并说明）/ 从全局角色选配…（P2，禁用并说明）；
  - 新建 TeamWizard 组件（client/views/team.js，导出以便单测）：
    - 手动：团队 id（可空）/ 团队名 / 目标 → 生成 myteam_create_team；
    - 从蓝图构建：选蓝图 → roster 展开成「角色 × 数量 + zone 勾选」→ 复用 buildBlueprintInstructions
      生成 create + appoint 序列；写集撞车由同一份校验报错；
    - 从全局角色选配：显示「下一阶段（P2）」，点了只提示，不假装可用；
  - 空团队态不再提前 return：0 个团队时也渲染头部按钮 +「还没有团队。点上面的「新建团队」…」，
    不再是一进去就无路可走；
  - 修正 BlueprintInstantiate / TeamWizard 的 useState 注入（组件通过 props 拿，和其余视图一致，单测可直接渲染）；
  - 新增 CSS：.mt-split / .mt-split-caret / .mt-menu / .mt-menu-item。
- Evidence：
  - 单测（test/unit/client-view-team.test.js，+4 条）：拆分菜单三项、无蓝图时禁用；手动向导生成 myteam_create_team；
    蓝图向导生成 create + appoint（含 basic-squad）；空团队态仍有「新建团队」。全量 700 pass。
  - 真机（新会话，工作区 E:\\Workplace\\providers-aaaa\\ncm-helper，项目 0 团队）：
    - 团队页显示「新建团队 ▾」+「还没有团队。点上面的「新建团队」…」；
    - ▾ 菜单三项文案如设计（从全局角色选配标注下一阶段）；
    - 从蓝图构建 → 选「最小可跑队」→ 生成 team-basic-squad + product/product、engineer/app+tests、reviewer（无 zoneSubset）；
    - window.__errs 为空。顺带确认按工作区隔离：新会话是另一个工作区，团队数为 0。
- 没做的：从全局角色选配（P2）、追加到已有团队（P3）；向导仍是「生成指令」，不直接执行。

## 3. P2：从全局角色选配

- Did（客户端，`TeamWizard`）：
  - 「从全局角色选配」页签启用（菜单项与向导页签都能进）；列出全局角色，每行：勾选 / 名称 / id /
    「已在项目」或「仅全局」标签 / 数量（1–8）；
  - 选中后按数量展开成实例行，每行可勾 zone（默认取角色 writeZones ∩ 项目 zone）；
  - 「同时把『仅全局』的角色复制到项目」默认勾选：生成时先在输出最前面给出每个角色的
    `/myteam_global_copy {"kind":"role","id":"...","to":"project"}`，再接 create + appoint；
  - 团队名 / 目标改为**必填**（之前 roles 模式会用合成默认值，属于"假装填过"）；
  - 生成复用 `buildBlueprintInstructions`（把选配结果合成一个临时 roster），所以写集撞车 / 角色缺失的校验与蓝图一致。
- Evidence：
  - 单测（+1）：勾选 engineer、reviewer，reviewer 数量改 2 → 输出含两条 copy、create、3 条 appoint；全量 701 pass。
  - 真机（工作区 `E:\Workplace\providers-aaaa\ncm-helper`，项目 0 角色）：
    选 engineer + reviewer（均「仅全局」）→ 生成输出：
    两条 `/myteam_global_copy`、`myteam_create_team`、engineer/app+tests、reviewer；`window.__errs` 为空。
- 没做的：P3「追加到已有团队」；向导仍是生成指令；批量复制指令由人执行，面板不替人跑（与「actor 是 captain/human」口径一致）。

## 4. P3：批量追加到已有团队

- Did（客户端）：
  - 团队卡新增「批量追加」按钮（与「聘成员」并排，已解散团队不出现），打开向导的 append 模式；
  - append 模式：标题「追加成员到已有团队」、固定 teamId（不再显示建队字段），改为显示目标团队在册成员
    「实例名（写集）」清单 + 一句「写集不能与在册成员重叠」；角色选择 = 项目角色 ∪ 全局角色（项目里没有的标「仅全局」）；
  - `buildBlueprintInstructions` 增加 `append` 选项：跳过 `myteam_create_team`，appoint 从 1 编号，标题改成
    「请按顺序追加到已有团队 <teamId>」；顺手修了原来"先拼接行、再生成序号"导致 append 会从 2 开始的问题；
  - 追加模式同样要求团队名/目标？**不要求**：它们只属于 create，append 不需要（保持"不填也能生成"）。
- Evidence：
  - 单测（+2）：`buildBlueprintInstructions({append:true})` 只出 appoint 且从 1 编号、不含 create；
    `TeamWizard` 在 append 模式生成同样结果。全量 703 pass。
  - 真机（dev 沙盒，团队页）：主按钮「新建团队 ▾」与菜单三项都在；「从全局角色选配」列出 3 个「仅全局」角色。
    **append 按钮没验到**：当前工作区 0 个团队，团队卡不存在，所以「批量追加」入口无法在真机点开。
- 已知阻塞（这轮花了很久，结论要留档）：**根 agent 直接调用 myteam_* 工具会得到
  `PROJECT_NOT_INITIALIZED — no project is active in this execution context`**。已排除的假设：
  - 不是 `captain.execute` 丢 sessionId（已让 `execute` 同时认 `exec.agent.id` / `exec.sessionId` / 第三参，仍复现）；
  - 不是 `rootOf` 拿不到根（试过 `workingDirectory.get(sessionId)` 与 `defaultDirectory` 兜底，仍复现）；
  - 不是构建产物陈旧（插件在沙盒里是指向仓库的符号链接，index.js 改动会立即生效）；
  另外这条错误文本在 index.js 里搜不到，说明它**不是来自我们的 wrapTool / withSessionProject**——
  更可能来自宿主执行器对工具上下文的要求（或另一份同名文本）。
  尝试过的诊断手段（临时探针、`console.error`、独立日志文件、`throw` 包装诊断）都没拿到任何输出，
  临时改动已全部回滚（`git checkout -- index.js`），仓库工作树干净。
- 影响：面板侧的「生成指令」全链路（建队/蓝图/选配/追加的**指令生成**）可用且已测；
  「把指令发给队长执行」这条链路在本轮沙盒里跑不通，因此 P3 的 append 只有单测证据。
- 下一步建议：单独开一轮专查这条错误文本的来源（宿主执行器实际传什么给 `tools.register` 的 handler），
  再决定是修 wrap 还是改 `rootOf` 的回退策略。

## 5. 根 agent 调用工具为什么绑不上项目（第 4 轮：仍未解，但范围收窄了）

结论先说：**`myteam_*` 工具在根会话里"能注册、能调用"（宿主列出了 30 个工具名），但一调用就返回
`PROJECT_NOT_INITIALIZED — no project is active in this execution context; wrap the call with withRoot()`；
这句话不是我们写的**（仓库全量搜索无此文本），临时诊断（命令探针、`console.error`、写日志文件、throw 包装）
一个字都没出去。

这轮做了三件事，逐条排除：

| 假设 | 做法 | 结果 |
|---|---|---|
| `run` 收到的是 `(args, exec)` 而不是 `(args, actor, sessionId)` | 改成两种签名都认（`exec.agent.id` / `exec.sessionId` / 第三参） | 仍报同一错误 |
| `rootOf` 拿不到会话根 | 给 `rootOf` 与守卫用的 `rootOfSync` **同时**加 `workingDirectory.defaultDirectory` 兜底 | 仍报同一错误 |
| 我们的包装被绕过（宿主直接调工具实现） | 用 throw/日志/命令探针验证包装有没有执行 | 三种手段都没有任何输出 ⇒ 包装很可能没被调用 |

也就是说：宿主对 `tools.register` 注册的工具，走的是它自己的执行器，**并不会**走 `tool.run(...)` 这条
包装路径（至少在我们可见的这一层不是）；因此 `wrapTool` 里绑项目上下文这件事，对根 agent 的调用无效。

- 影响：面板侧「生成指令」全部可用（建队 / 蓝图 / 选配 / 追加），**执行**这一侧在沙盒里跑不通；
  与 P3 的 append 一样，凡是要"把指令发给队长真跑"的验收都缺真机证据。
- 所有临时探针已回滚（`git checkout -- index.js`），工作树干净，703 pass / 12 pass 未受影响。
- 下一步（建议单开一轮）：读宿主的工具执行器（`@deepseek-ai/dsh-tools` 的 `register` / `executable`）
  确认它传给我们的到底是什么参数、以及是否有"执行上下文"注入点（例如 register 里声明 `withContext`）；
  再决定是改包装位置，还是把项目根改为在工具注册时按会话显式传入。

## 6. 根因找到：工具走 `execute`，我们只包了 `run`（已修）

- 根因：`createCaptainTools` / `createMemberTools` 造出来的工具暴露的是 `execute(args, exec)`，
  而 `wrapTool` 只替换了 `run`。宿主调 `execute`，于是 `withSessionProject` 从未执行，
  store / projection 拿不到 ALS 上下文，报 `PROJECT_NOT_INITIALIZED`（那句话来自 `project-runtimes` 的
  `requireCurrent`，不是宿主）。第 4 轮"搜索不到错误文本"是因为只搜了 `index.js`，没搜 `src/adapters/`。
- 修法：`wrapTool` 同时包 `execute`（用 `exec.agent.id` 绑根）和 `run`（兼容旧签名）；
  其余包装逻辑不动。
- Evidence（真机，dev 沙盒）：
  - 队长会话里调用 `myteam_create_team` 成功：`team-1-c66354a5`，写入 `team__team-1-c66354a5__1.json`；
  - 团队页出现「追加验证队」，`rev 1`，0 名成员；
  - 点「批量追加」→ 追加向导正确显示 `teamId：team-1-c66354a5`、在册成员为空、
    选择 reviewer 后生成：
    `/myteam_global_copy {"kind":"role","id":"reviewer","to":"project"}` +
    `1) myteam_appoint {"teamId":"team-1-c66354a5","roleId":"reviewer"}`（无 create_team，编号从 1）；
  - `window.__errs` 为空。
- 这次修复同时把上一轮"指令发出去也跑不通"的阻塞解掉了；面板 → 队长执行的链路恢复。
- 回归风险：`run` 路径仍保留包装；命令（`wrapCommand`）不受影响。
- Outcome: done（P1–P3 全部真机可达；703 pass / 12 pass）

## 7. 重启后复核（沙盒进程被外部杀掉之后）

- 现象：上一轮结束时沙盒进程被 Windows Job runner 杀掉（`exit code 1073807364`，不是我们的代码退出）。
- 复核（重新起 `dsh --profile sb-dev --port 3101`）：
  - 数据仍在：团队页 `1 个团队 / rev 1`，团队「追加验证队」在册、队长会话 `fb9f56`；
  - 说明 `.myteam/events` 落盘有效、按工作区隔离的运行时重开后能重新折出同一份投影；
  - 团队卡三个按钮都在：聘成员 / 批量追加 / 解散；「新建团队 ▾」在头部；
  - 门禁：703 pass、`build-client --check` up to date、`check-project` 12 pass、工作树干净（`323de70`）。
- 未做：`/myteam_global_copy` 生成的复制指令仍未实际执行（reviewer 还没进项目 roles/），
  所以「追加向导里 `zoneSubset` 依赖项目角色」这一格只验到指令正确，没验到聘任成功。

## 8. 最后一格：追加真机验通（成员聘任成功）

- 做法：让队长在会话里执行追加指令（`myteam_appoint teamId=team-1-c66354a5 roleId=reviewer instanceName=追加审查者`）。
- 结果（队长原文）：`成员已聘任：member-2-16505837（会话 session-1-1a8a7c4e）`。
- 面板（团队页）复核：`1 个团队 / 1 名成员 / rev 2`，团队「追加验证队」显示 `1 名在册 · 1 名可接活`，
  成员卡「追加审查者 / d1 / 在册 / 只读（写集为空）」，角色人设为审查者那条。
- 结论：**批量追加链路真机通了**——面板生成指令 → 队长执行 → 成员出现在团队里、写集正确（只读角色不写 zoneSubset）。
- 附带发现 1：`/myteam_global_copy` 这条**人类命令**要人在输入框里敲，模型没有命令通道；
  所以"先复制再聘任"的自动化在工具侧做不全。但实测 `myteam_appoint` 对 **仅全局** 的角色可以直接聘任
  （内置 `reviewer` 就是没复制到项目也聘上了），说明复制到项目不是聘任的前置条件。
- 附带发现 2：这次会话的沙盒 `pwsh` 报
  `windows-acl workspace grant failed (Win32 5): grantWrite(E:\Workplace\providers-aaaa\ncm-helper)`，
  成员会话里跑不了命令（与本次改动无关，是沙盒工作区目录的 ACL 问题）。
- Outcome: done —— P1–P3 的"生成 + 执行"两段都有真机证据。

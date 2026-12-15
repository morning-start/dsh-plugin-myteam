# Caption：把「UI 新建会话 header 记成默认预设」整理成一份可以提交的 DSH issue

- Task：把 `preset-repro-2026-12-15.md` 的复现整理成**上游能直接用的 issue 草稿**（现象 / 复现 / 期望 /
  影响 / 我们已排除的方向），放到本仓库里存档。**不改插件代码**。
- Criteria：
  1. 草稿里有完整的复现步骤与三份对照证据（投影 / 插件可用 / live header），别人照着能复现；
  2. 明确写出"为什么不是插件侧问题"，并列出已经排除的替代表述来源（探针结论）；
  3. 给出上游可选的三种修法，且**不替上游选**；
  4. `dsh_project_check` / `dsh_plugin_check` 不新增 fail（新文件不得带账户路径）。
- Gate：`dsh_project_check({path:"."})` + `dsh_plugin_check({path:"."})`（本轮不动代码，`npm test` 只作回归）
- Flow：A（写文档 / 提 issue）
- Approved：2026-12-15 20:04 — `preset-repro` 台账结尾写明"下一步需要你点头：整理成 DSH 的 issue"，
  用户随后一句「继续」；本条按"整理草稿、**不提交**"的最小动作执行。

## Plan

- [x] 1. 写草稿：现象 / 环境 / 复现 / 对照 / 影响 / 已排除方向 / 三种修法（check: 三份对照证据都在）→ entry 1
- [x] 2. 挂到文档里：`10-生命周期` 的已知不一致注 + `AGENTS.md` §8 各加一个链接（check: 链接可达）→ entry 2
- [x] 3. 跑两条文档门禁（check: 0 fail，且新文件不含 `<HOME>` 路径）→ entry 3

## 1. 草稿正文（可直接粘贴到 DSH 的 issue）

> 标题：**UI 新建会话选非默认预设后，live 的 `header.agentPreset` 仍是默认值（投影是正确的）**

**环境**

- DSH `0.2.2-rc.5`，Windows 桌面端（Electron 渲染的 Web GUI）。
- 插件按 **agent preset** 挂载（本机是第三方插件 `@morning-start/dsh-plugin-myteam`，注册了一个叫
  「MyTeam 团队」（id `myteam`）的预设）。**下文所有结论都不依赖这个插件**：它只是需要一个
  "创建期就该判断自己是不是这个预设的会话"的插件来暴露问题。

**复现**

1. 在 Web GUI 里点「新会话」。
2. 打开预设选择（`button[title="选择新任务使用的 Agent 预设"]`），选 **「MyTeam 团队」**；
   选项卡文字随之变成「MyTeam 团队」，说明 UI 收到并显示了所选预设。
3. 发送任意一条消息，会话创建。

**实际**

| 看哪儿 | 读到什么 |
| --- | --- |
| 会话投影（`session/list`） | `{"preset":"myteam","title":"…"}` —— **是 myteam** |
| 该会话里的插件工具 / 命令 | 都在，`/myteam_panel` 能执行 —— **预设确实被应用了** |
| live 会话对象 `header.agentPreset` | **`"standard"`**（= 默认预设，不是所选的那个） |

补充探针结论：live 会话对象上**没有第二个可读的"当前预设"来源**——`headerFold` 是 `undefined`，
`derived` / `contextFold` / `eventsSnapshot` 里都没有任何 preset 字段。

对照：走 RPC 以同一预设新建的会话（同一 profile、同一插件），`header.agentPreset === "myteam"`。

**期望**

`header.agentPreset` 反映**实际生效**的预设；或者在不改 header 语义的前提下，给一个可读的真源
（`agent/created` 的 ctx 里、或 live session 上、或一个"读取会话投影"的入口）。

**影响**（为什么这不是"看着别扭"）

插件的创建期一次性动作（本项目里是"会话创建时写 `project.json`"）通常挂在 `agent/created` 上，
判据就是 `header.agentPreset`。header 说 `standard` → 跳过；而实际预设是 myteam。
后果是**功能仍然可用，但初始化时机从「创建时」被推迟到「第一次工具/命令执行时」**，
并且必须由插件自己写一条兜底路径（本项目已写，代价是两套判定 + 一个"只试一次"的闸门）。
如果插件没有兜底，症状就是"选了预设、工具在、但项目一直没初始化"。

**已经排除的方向**（避免上游重复查）

- 不是"UI 没把预设应用上"：投影、工具面、命令是否可执行三项都证明预设生效了；
- 不是插件读错字段：live 对象上不存在别的预设字段（探针已逐个查过）；
- 不是"投影与 header 更新时机不同"：同一会话在创建后几分钟再读，header 仍是 `standard`。

**可能的修法**（供判断，不预设结论）

1. **对齐创建路径**：UI 创建会话时把选中预设写进 header，与 RPC 路径行为一致；
2. **暴露真源**：在 `agent/created` 的 ctx（或 live session）上提供 `preset`，并注明"以这个为准"；
3. **只加约束**：文档明确"`header.agentPreset` 不可作为『用户选了哪个预设』的依据"，
   让插件一律改用投影 / 挂载证据判定（本项目目前就是这么做的）。

**附：本机证据（会话 id 与取证方式）**

- 会话 `session-7e48d3cd-4068-4f5a-891f-7a17f134a8dc`，cwd 在沙盒工作区 `<WORK>` 下；
- 投影：`{"preset":"myteam"}`；live：`header.agentPreset = "standard"`；
- 取证脚本与逐步记录见本仓库 `preset-repro-2026-12-15.md`（未包含任何凭据或账户路径）。

## 2. 挂进现有文档

- **Did**：
  - [10-生命周期](../architecture/10-生命周期.md) 的「已知的 DSH 侧不一致」注会指向这份草稿；
  - `AGENTS.md` §8 同一处注也加一条链接——两份文档各有读者（改代码的人 / 接手的人）。
- **理由**：这条不一致是**已经落地的设计约束**（I1：身份只认 `describe()`），
  不挂在文档上，下一个人仍会去 `header.agentPreset` 判断"是不是 myteam"，然后重新踩一遍。

## 3. 门禁

- `dsh_project_check({ path: "." })`：12 条全过（`docs:links` 覆盖新加的两处链接）。
- `dsh_plugin_check({ path: "." })`：0 fail / 2 warn（`patch-scope`、`security:capabilities`，与上一轮同一对已知项）；
  `privacy:home-paths` 没有报——本文件里工作区路径写成 `<WORK>`，没有账户名。
- `npm test`：本轮没有源码改动，作为回归跑一次（`client.js` 产物未变）。

**Outcome: done**（草稿就绪；**没有替你提交**——报 issue 要你点头，且需要你登录上游）
# Caption：UI 新建会话选「MyTeam 团队」为什么记成 standard

- Task：弄清一件事——**在 UI 里选「MyTeam 团队」预设新建的会话，会话头到底记成什么**。
  这决定生产环境（preset-only 安装）里插件能不能用；之前所有兜底（S1 兜底初始化、信任"已挂载"）都在绕它。
- Criteria：
  1. 用无头浏览器在沙盒 `test1` 走一遍"新建会话 → 选 MyTeam → 发一句话"，记录**会话头原文**
  2. 同一会话的投影 `agentPreset`、`/myteam_panel` 是否可用（= 插件是否挂载）一并记录
  3. 结论落本文件：是 DSH 侧问题、还是我们判据问题；并给出下一步（报 issue / 插件侧提示 / 无需处理）
- Gate：浏览器复现 + 宿主快照（`session/list` 与 `/myteam_panel` 原文）
- Flow：A（复现与诊断）
- Approved：2026-12-15 14:45 — 我建议先查这一条，用户回「去做」

## Plan

- [x] 1. 复现：UI 新建 + 选 MyTeam + 发消息，抓会话头/投影/插件可用性（check: 三份原文）→ entry 1
- [x] 2. 结论与下一步：写清是 DSH 问题还是我们问题，并给出可执行的后续（check: 有明确指向）→ entry 2

## 1. 复现

- **Saw**：
  - 之前只有"你在 UI 里建的会话头是 standard"这一条观察，但没走完整流程；
  - 需要区分两件事：**UI 有没有把预设应用上**（工具/投影/面板会说话），还是 **DSH 把 header 记错了**。
- **Did**（无头浏览器，沙盒 `test1`，一次页面加载内完成）：
  1. 点「新会话」；
  2. 点预设按钮 `button[title="选择新任务使用的 Agent 预设"]`，在 `[role=menu]` 里选
     `.m2hUqa_itemName` 文本为 **「MyTeam 团队」** 的那一项；
  3. 选项卡文字变成 **「MyTeam 团队」**（选择生效）；
  4. 往 composer 写入「预设复现：请只回复 ok」并发送，会话创建。
- **Evidence**：
  - 新会话 **`session-7e48d3cd-4068-4f5a-891f-7a17f134a8dc`**（cwd `…\dsh-sandboxes\test1\workspace`）；
  - `session/list` 投影：`{"preset":"myteam","title":"预设复现测试请求"}` —— **投影是 myteam**；
  - `/myteam_panel {"op":"snapshot"}` 能执行（= 插件挂载），且返回
    `session: {"preset":"standard","isMyTeam":true,"autoInit":false}`、
    `initLog` 里出现该会话的 S1 记录（`skipped / ALREADY_INITIALIZED`）；
  - 临时探针（已删）读 live 会话对象：`header.agentPreset = "standard"`，
    `headerFold` 为 `undefined`，`derived` / `contextFold` / `eventsSnapshot` 里都**没有**任何 preset 字段。
- **Outcome**：复现成立，且已经能回答“哪种错”——见 §2。

## 2. 结论：不是"UI 没应用预设"，是 `header.agentPreset` 不反映实际预设

- **Saw**（三条证据指向同一件事）：
  1. 投影 `agentPreset = myteam`；
  2. 插件命令/工具都在（`/myteam_panel` 能执行）；
  3. 但 live 的 `header.agentPreset = standard`，且 live 对象里**没有第二个**可读的预设字段
     （`headerFold` 未定义，`derived` / `contextFold` / `eventsSnapshot` 都没有 preset）。
  对照：RPC 建的同预设会话（`session-c53fb4de` 等）`header.agentPreset = myteam`。
- **Decided / 结论**：
  - UI 新建时，DSH 把所选预设应用到了会话（投影与工具面都对），但 **`header.agentPreset` 保留创建时的默认值**；
  - 插件侧**没有可读的替代来源**（探针已排除）；
  - 因此我们已有的适配是正确且必要的：面板按"插件是否挂载"放行（P0）、S1 兜底初始化（P2）、
    顶栏标注真实会话头值；
  - **插件行为不需要改**；要根治得 DSH 侧让 header 反映实际预设，或提供会话投影的读取入口。
- **对生产的判断**：
  - 生产是 preset-only 安装，插件只在 myteam 预设里挂载；UI 选的确实是 myteam → 工具/面板都在；
  - 受影响的只有 **S0 自动初始化**（header 说 standard → 跳过），由 S1 兜底覆盖（首次命令/工具执行时补建）；
  - 所以"插件不可用"的担心可以排除：**功能可用，只是初始化时机从"会话创建"推迟到"第一次执行"**。
- **下一步（需要你点头）**：把这份复现整理成 DSH 的 issue（含探针结论：header 与投影不一致、无替代字段），
  或者在插件 README/AGENTS 里记一条"UI 新建会话的 header 值不可信，以投影/工具面为准"。
- **Outcome: done**（问题定性完成，插件侧无需改动；是否报 DSH 由你决定）
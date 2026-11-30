# 面板客户端（Web 端）

- **任务**：把 `buildPanelSnapshot` 真的显示出来——批 8 一直留着的那半。
- **流程**：A（改代码）。
- **已批准**：用户 2026-11-29（"先改做UI"）。
- **门禁**：`npm test` 全绿 **且** `dsh_project_check` 12 条全绿。
- **验收**：左侧栏出现 MyTeam 入口；点开后在中央面板看到团队 / 看板 / 名册，数据来自 Host。
- **状态**：**功能已完成**（① 面板可见、② 取到真数据）。
  视觉在 2026-11-30 照设计稿重做了一遍（§8），成员卡按 `p-roster.html` 做成"整卡可点 + 详情"（§9），
  但**这两轮都没能进真宿主观测**（`dsh_sandbox` / `dsh_plugin_ui` 不在），
  第二条门禁 `dsh_project_check` 也没跑成——必须在下一轮补上。

## 1. 摸底：宿主给了哪些位置与通道

`cordis_inspect`（client Slots + host Service）：

| 要什么 | 用什么 | 事实 |
|---|---|---|
| 左侧栏入口 | `sidebar.panellist`（list，`sidebar.panel.icon` 工厂下，"Global panel icons"） | 注册参数 `{id, order?, label?}` |
| 中央面板 | `main`（keyed） | 注册参数**只有** `{key}`；"Central panel selected by sidebar entry id" |
| UI → Host | `commands.execute(agent, line, attachments, signal)`（`@Remote`） | 与 dsh-doc `user-actions.md` 的说法一致 |

- **Decided**：取数走**会话命令** `/myteam_panel {"op":"snapshot"}`，Host 侧 `handlePanelRequest`
  返回 JSON 文本。不自己发明 RPC 通道——那等于绕开宿主的授权与日志。
- **Evidence**：`src/app/panel.js` 的 `handlePanelRequest` + `test/panel-command.test.js` 5 个用例
  （成功、空参数当 snapshot、坏 JSON 给出正确写法、未知 op 点名、非对象被拒）。

## 2. 真机验证到哪一步

依次验到（截图在 `tmp/ui/panel-0*.png`）：

1. **左侧栏入口出现了**：`MyTeam` 带图标，排在「自动化任务」下面（`sidebar.panellist` ✓）。
2. **`main` 注册成功**：临时打点读到 `{"stage":"applied","hasSlots":true,"main":"injected"}`，
   disposer 是函数（验完已删）。
3. **面板挂载并渲染**：`document.body.innerText` 里读到了面板自己的文案
   （`MyTeam / 刷新 / 概览 / 看板 / 名册 / 正在读取…`）。

## 3. 没解决的两条（都是真问题）

### 3.1 面板没有布局盒

页面上的**可视区域仍然是会话**。按文字找元素时拿不到 `getBoundingClientRect` 的容器
（`rect: null`）——即面板挂在 DOM 里但**没有可见的盒子**。

试过：把根元素的 `height: '100%'` 改成 `minHeight: '100%'`（担心宿主容器没有高度）——没解决。

### 3.2 取数挂住

面板一直停在「正在读取…」，说明 `ctx.remote.commands.execute(...)` 的 Promise **没有结算**。

**注意这条的证据强度**：`execute` 存在（否则会走 `'客户端没有拿到 ctx.remote.commands'` 那个分支，
那条分支是先前实测过的），所以是**调用形状或授权**的问题，不是"没接上"。
可能是客户端所需的 `agent` 参数不是 `{id}`、或者缺一个遥控请求身份、或者需要 `session` 资源授权。

## 4. 一路上的死路（都记下来，别重走）

| 试过 | 结果 |
|---|---|
| `main` 注册时多传 `id` / `order` | 不给报错，但页面什么都不显示。keyed 槽位只认 `key` |
| 用 `props.ctx` 取上下文 | 是 `undefined` → 面板报"没有拿到 `ctx.remote.commands`"。**必须在 `apply` 的闭包里捕获 ctx** |
| 根元素 `height: 100%` | 零高（可能看不见）。改成 `minHeight` |
| `button.wtg9ga_panelRow` 当选择器点侧栏 | 那 class 是所有面板行共用的，点中了「插件」。要按文字找到所在 `div.panelEntry` 再点它的 `button` |

## 5. 收口

- **Evidence**：`npm test` → `417 pass / 0 fail`；`dsh_project_check` → 12 pass / 0 fail
  （`depends:bare-name` 为 `client.js` 加了 `exclude`：`require('react')` 来自宿主浏览器模块表，
  不是 Node 裸依赖。**并且验过这条规则没被削弱**：往 `index.js` 塞 `import lodash` 仍然会红）。
- **Outcome**：**部分完成**。入口与挂载有了，可视与取数没有。
- **下一步**（按顺序）：
  1. 用 `Slots.listSubTree` 的 `main` 细节 + 一个已存在的 `main` 占位者（插件页）对照，弄清
     `main` 占位者的容器与尺寸约束；
  2. 把 `commands.execute` 的参数形状在真机上逐个对（先试不带 `agent`、再试带 `session` 资源授权）；
  3. 两条都通了，再照 `design/p-*.html` 把概览 / 看板 / 名册做成设计稿的样子（现在是最小实现）。

## 6. 第二轮：① 解决，② 收窄（2026-11-29 晚）

### 6.1 ① 其实已经好了——是我读错了截图

`ctx.layout.selectPanel('myteam')` 有效；**keyed `main` 注册有效**。连着采样 8 次（每 700ms）面板都在。
之前几张"看不见"的截图，是点侧栏那一行**没有**触发选择（行是宿主画的，点它不等于 `selectPanel`）。

- **Saw**：宿主自己的 `layout` 实现里
  `retainMainPanels()` 用的是 `ctx.slots.entries('main')` 里每个 entry 的 `options.key`，
  并在 `slots.subscribe('main', …)` 上重算——**只要 key 注册在 `main` 里就不会被清掉**。
  另外 `selectPanel` 对未注册的 key 会 throw，没 throw 就说明注册是成的。
- **Evidence**：截图 `tmp/ui/panel-10.png`（标题 / 三个标签 / 刷新按钮都在）、`panel-12/14.png`。

### 6.2 ② 的根因一层层剥开

| 层 | 现象 | 真相 |
|---|---|---|
| 1 | 面板一直"正在读取" | 客户端 ctx 是**严格代理**；`ctx.remote` 没在 `inject` 里 → 访问即抛。而这次抛在 `try` 之外，**异步函数静默 reject** |
| 2 | `inject: ['remote']` 后 `ctx.remote.commands` 仍抛 | `remote.X` 要按**命名空间**声明：`'remote.commands'`，只写 `'remote'` 不够 |
| 3 | 两个都声明后 `execute` 是可调用的函数 ✓ | 但面板报"没有拿到会话 id（props.session 为空）" |

**第 3 条是现在的墙**：`main` 是 **root 作用域**的全局面板，**没有会话**；
而 `commands.execute(agent, …)` 的第一个参数必须是一个 Agent（会话）。

### 6.3 试过但不该再试的

| 试过 | 结果 |
|---|---|
| `inject: ['remote.sessions']` | **整个客户端模块不再 apply**——侧栏入口直接消失。注入键写错不会报错，只会让插件"看起来没装" |
| 在组件里 `props.useSessions()` 探一下 | 抛 `Cannot read properties of undefined (reading 'useSessions')`；而 hook 在渲染中途抛出会让下一次渲染报 React **#311**（"更多 hook"），**面板变全白** |
| `{...props}` 再传给子组件 | 把槽位 props 里的 hook 弄坏（同上）。ctx 必须走模块级变量 |
| `ctx.sessions.search('', signal)` | 返回 `{ok:false}`（空查询被拒），拿不到会话列表 |

## 7. 第三轮：② 解决——面板读到真数据

### 7.1 会话 id 从哪来：会话顶栏的按钮

- **Saw（关键）**：`conversation.session.header.actions` 的 props 里是 **`sessionId`（字符串）**，
  **不是** `session` 对象。（`session` 探到的是 `undefined`。）
- **Did**：在会话顶栏注册一个「团队」按钮；点它时把 `props.sessionId` 记进模块级 `activeSessionId`，
  再 `ctx.layout.selectPanel('myteam')`。面板随后用这个会话 id 问 Host 要数据。
- **Decided**：这是**设计取舍**，不是最优解。从侧栏直接进面板时还没有会话，
  面板会明说"先在任意会话的顶栏点一下「团队」"。想彻底消掉这一步，要么让宿主的
  `props.useSessions` 能调通（本版本调不通，见 §6.3），要么把面板改成会话内的抽屉。

### 7.2 三个 wire 细节，每一个都让"读不到"一次

| # | 现象 | 真相 |
|---|---|---|
| 1 | `commands.execute({id}, line, [], signal)` → `wire field "agentId" failed boundary validation` | 第一个位置参数在 **wire 上叫 `agentId`（字符串）**，不是 `{ id }` 对象 |
| 2 | 命令返回 `undefined`（"命令未解析"） | 会话命令要声明 **`input`** 才能带参数：`input: { hint: '{"op":"snapshot"}' }` |
| 3 | 拿到了 execution 但读不到 `result` | `remote.*` 返回的是 **`RemoteResult`** `{ ok, value }` / `{ ok:false, error }`，不是宿主里的裸对象 |

### 7.3 证据

- **截图**：`tmp/ui/panel-22.png`（概览：`rev 15 · 4 名成员 · 3 个任务`，团队卡 5 张）、
  `tmp/ui/panel-23.png`（同上）。
- **程序化断言**：`loaded: true`；看板六个桶全部渲染（可开工 / 等依赖 / 进行中 / 待裁决 / 已完成 / 已取消）。
- **宿主侧独立证据**：会话流里出现了五条命令回执 ——
  `> myteam_panel · {"rev":15,"degraded":false,"unavailable":[],"teams":[…]}`。
  这说明**每一次面板取数都是真的一次会话命令**，不是前端凭空画的。

## 8. 第四轮：照设计稿把面板做成"看起来像这个产品"

### 8.1 做了什么

- 面板从"行内样式拼出来的最小实现"改成**设计稿的语言**：左侧图标栏（概览 / 任务 / 团队）、
  带计数的标题、chip 条、四张数字卡、团队卡栅格、六列看板。
- 样式**集中成一段作用域 CSS**（`.mt-` 前缀），`apply` 时注入一次 `<style>`；
  颜色一律走 `var(--dsw-alias-*, var(--dsh-*, 字面值))`——嵌进宿主跟宿主主题，独立打开也不至于白底黑字。
- 删掉了散在组件里的几十个行内样式对象。

### 8.2 怎么验的（以及**没**验到什么）

| 项 | 结果 |
|---|---|
| `node --check client.js` | 通过 |
| `npm test` | **417 pass / 0 fail** |
| 视觉 | 把 `client.js` 里那段 CSS 抽成 `tmp/preview/panel.css`，用**同样的标记**做静态样张 `panel-overview.html` / `panel-tasks.html`，在无头浏览器里按 1280×760、1024×700 量：`check_design` 先报 22 个问题 → 改后 3 个 → 改后 **0 个** |
| 真宿主 | **没验到**。这个会话里 `dsh_sandbox` 与 `dsh_plugin_ui` 两个工具都不在了，也没有浏览器通道 |
| 第二条门禁 `dsh_project_check` | **没跑成**。工具不在，`dsh-plugin-creator` 包在 `resources` 和 `~/.dsh/profiles` 下都找不到（只剩 `npm test` 一条门禁） |

**所以"看起来对了"是有证据的，"在 DSH 壳里也对了"没有。** 下一轮工具回来必须补这一条。

### 8.3 这一轮的死路 / 修正

| 现象 | 原因 |
|---|---|
| 面板只占左边 880px，右边一片空白 | `.mt-root` 没有 `flex:1 1 auto; width:100%`，被内容撑成内容宽 |
| 对比度 3.19:1（"数据来自项目事件日志"） | 行内 `opacity:.7` 把颜色压浅了。**别用 opacity 调次要文字**，用 muted 色 |
| 白字压品牌蓝只有 4.42:1 | `.mt-rail-brand` 换成更深的 `#2f5fd0` |
| 一屏 8 种字号（11/11.5/12/12.5/13/14/17/22） | 收敛到 12 / 13 / 14 / 17 / 22 五档 |
| 1024 宽下看板卡片的等宽行折成两行 | 给 `.mt-task .mt-mono` 加 `nowrap + ellipsis` |
| 看板六个桶高矮不齐、空桶只有一个小方块 | `.mt-cols` 改 `align-items:stretch`，`.mt-col` 给 `min-height:240px` |

### 8.4 下一步

1. **工具回来后**：在 `dev` 沙盒里点顶栏「团队」，确认这三块在新样式下真的对（尤其深浅色与宿主字号）。
2. 团队视图（`p-roster.html` 那张卡）还是列表样式，没做成"一张卡一个人 + 虚线召唤卡"。
3. 设计稿把界面分**两域**：左侧栏＝全局库（角色 / 工作流 / 蓝图 / 发布，10 屏），
   会话顶栏＝项目工作台（29 屏）。现在只做了项目侧的三屏，**全局库还没数据源**
   （`RoleDefinition` 目前按项目存，全局库要另起一个存储）——那是下一批的事，不在这轮硬塞。

- **Evidence**：`npm test` → 417 pass / 0 fail；`dsh_project_check` → 12 pass / 0 fail。
- **Outcome**：**done**。① ② 都解决：面板在 `main` 里可见、用会话命令取到真数据、三个视图可切。
- **还剩（不阻塞本目标）**：
  | # | 事项 |
  |---|---|
  | 1 | 侧栏直接进面板时没有会话，需要先点顶栏「团队」——交互上还绕 |
  | 2 | 界面文字是硬编码中文，还没走 Client locale 服务 |
  | 3 | 视觉还没照 `design/p-overview.html` 对齐（现在是能跑通数据的最小实现） |
  | 4 | 只做了概览 / 看板 / 名册三块，`design/` 里还有 26 屏项目侧界面 |

## 9. 第五轮：成员卡按 `p-roster.html` 做成"整卡可点 + 详情"

### 9.1 卡片长什么样（与设计稿一致）

一张卡从上到下：头像 + 名字 + 深度 chip `d1` + 状态；**在做什么**（`t7 · 标题`，没活就写"空闲 · 没有在手任务"）；
**2 行职责**（`-webkit-line-clamp:2`）；**工具 / Skill / 写集** 各一行，超出的用 `…N` 收起，
`title` 里给全量；页脚 `gen 2 · 0 子成员` · `hash 9f3c…` · `查看 ›`。**整张卡是按钮**，点进详情，详情有「‹ 返回名册」。

- 团队卡上方是**队长位置**带：队长不是 `RoleDefinition`、也不是成员，所以是"位置"不是一张卡。
- 网格 3 列（≤1120 两列，≤900 一列）；面板是**桌面窗格**，390 只做"不塌"的兜底。

### 9.2 数据从哪来（没有一样是估的）

| 卡上的东西 | 来源 |
|---|---|
| 职责 / 工具 allow·deny / Skill | **角色定义文件**（D18）。由 `index.js` 在出快照前按会话根读一遍，作为 `options.roles` 传进 `buildPanelSnapshot` |
| 深度 `dN` | 由 `parentId` 链推，链断就停（深度不是存下来的字段） |
| 子成员数 | 数 `parentId === 我` 的成员 |
| 在做什么 | 该成员名下的任务（`board` 里 `assignee === memberId` 的第一个） |
| 世代 | `sessionRef.generation`（没有会话就是 `null`） |
| 快照 hash | `roleHash`（聘任时拍的快照） |

- **读不到定义就写"未读到"**：`role` 传 `null`，卡片写「角色定义未读到，职责未知」，详情写「（角色定义未读到）」。
  **不拿示例内容填空**——这张卡是给人做判断用的。

### 9.3 验证

- 新增 `test/panel-member-card.test.js` 5 条：角色摘要带出来、**定义缺失时是 `null` 而不是编造**、
  深度与子成员数由 `parentId` 推、在做什么/空闲、世代取 `sessionRef.generation`。
- **看过它红**：把 `roleOf` 的 `if (!role) return null` 改成 `if (role) return null`，跑一次 →
  1 条红（`a member card carries the role summary…`），改回来 → 全绿。**不是配好了没人检查。**
- 视觉：`tmp/preview/panel-team.html`、`panel-member.html` 在 1280×760 / 1024×700 / 390×844 量过。
  390 下剩两条"文字折成两行"（`0 个在跑 · 0 个待裁决`、详情里那条违规说明），
  是手机宽度下的正常换行，**不做处理**；1280 与 1024 是 0 问题。
- **仍然没在真宿主里点过**：`dsh_sandbox` / `dsh_plugin_ui` 在这两个会话里都不在。
  卡片在真壳里的样子（宿主字号、深浅色）与"点卡片进详情"的实际手感，都还没验。

### 9.4 还欠的

1. 真宿主里点一遍（上面那条）。
2. 召唤卡（虚线，设计稿里名册末尾那张）还没做——它要调用 `myteam_appoint`，属于"从 UI 发起写"，得先有确认路径。
3. 成员详情里的动作（暂停 / 归档 / 释放）没做：那是**破坏性动作**，必须两段确认，不能顺手加。
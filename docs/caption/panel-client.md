# 面板客户端（Web 端）

- **任务**：把 `buildPanelSnapshot` 真的显示出来——批 8 一直留着的那半。
- **流程**：A（改代码）。
- **已批准**：用户 2026-11-29（"先改做UI"）。
- **门禁**：`npm test` 全绿 **且** `dsh_project_check` 12 条全绿。
- **验收**：左侧栏出现 MyTeam 入口；点开后在中央面板看到团队 / 看板 / 名册，数据来自 Host。
- **状态**：**一半**。入口出现、面板挂载并渲染、Host 侧 RPC（会话命令）就绪且有单测；
  但**面板在壳里没有布局盒（看不见）**，且**取数调用挂住不返回**。两条都还没解决。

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
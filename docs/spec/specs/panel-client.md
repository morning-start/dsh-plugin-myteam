# Capability: panel-client（面板客户端）

本能力描述 Web 端面板对用户可见的行为：入口在哪、有哪些页、每页从哪份快照渲染、空/错/加载状态如何表现。
它不描述服务端快照字段（那是 Team / Task / Run / Knowledge / Memory 各自的能力），也不描述宿主注入协议。

### Requirement: 入口与加载不变
The system SHALL load the panel client through the same single host entry (package export `./client`), registering the same sidebar entry, session tab, and snapshot command, with no additional runtime dependency.

#### Scenario: 侧栏入口
- **WHEN** the web page finishes loading with the plugin enabled
- **THEN** the sidebar shows the MyTeam entry, and opening it renders the global view without any extra permission prompt

#### Scenario: 会话页签
- **WHEN** a MyTeam-preset session is opened and the user clicks the 团队视图 tab
- **THEN** the tab renders the project view; a non-MyTeam session instead shows the existing “团队视图不可用” explanation

### Requirement: 页面集合与导航不变
The system SHALL render exactly the same navigation entries, in the same order and with the same labels, and the same page set: overview, approval, tasks (board / lanes / dependency graph), runs, team (roster tree / member detail), knowledge, memory, definitions (project roles / global roles / blueprints / workflows), settings, audit.

#### Scenario: 导航与页面
- **WHEN** the panel opens in either the global or project view
- **THEN** the navigation list is 概览、待确认、任务、团队、运行、知识、记忆、定义、设置、审计, and every entry opens its page

#### Scenario: 详情页
- **WHEN** the user opens a task, a member, or a role from its list
- **THEN** the detail view renders the same fields as before and its back control returns to the list it came from

### Requirement: 渲染只依赖快照与宿主调用
The system SHALL render every page from the snapshot returned by the panel command (plus local UI state), SHALL keep using the existing command calls for actions, and SHALL NOT introduce a second data channel.

#### Scenario: 加载与错误状态
- **WHEN** the snapshot request fails
- **THEN** the panel shows the existing error card with the reason and a retry control, and never renders example content in place of missing data

#### Scenario: 空数据
- **WHEN** the snapshot is valid but a section is empty
- **THEN** the page renders its existing empty state text, not a fabricated list

### Requirement: 视图可脱离浏览器渲染
The system SHALL make each page and detail view importable in a Node process and renderable from a snapshot fixture with an injected `h`, without requiring `window`, network, or host services, so that the same fixture can be asserted in a unit test.

#### Scenario: 单页快照测试
- **WHEN** a page module is rendered with a fixture snapshot
- **THEN** the produced tree contains the page’s baseline markers (title, counts, row labels) and contains no `undefined` or `[object Object]` text

### Requirement: 生成物与服务端一致
The system SHALL generate the shipped `client.js` from the client modules with a zero-dependency build script committed in the repository, and SHALL keep the committed artifact identical to a fresh build.

#### Scenario: 生成物过期
- **WHEN** a client module changes but the committed `client.js` is not regenerated
- **THEN** the gate fails and names `client.js` as stale

#### Scenario: 宿主加载
- **WHEN** the regenerated `client.js` is loaded by the host
- **THEN** it registers the same module id and client entry as before, and the panel renders the same pages
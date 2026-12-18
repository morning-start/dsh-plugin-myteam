# AGENTS.md

**这是本项目的开发文档**：代码怎么分层、改动该放哪儿、什么不能碰、什么必须证明。

- **想用这个插件**（怎么装、装到哪、装完怎么验）→ 看 [README.md](README.md)，那份是给用户的。
- **想改这个仓库**（写代码、加事件、改模型、补文档）→ 就是这份。

> 两份文档的分工不是风格问题：README 里出现开发流程，用户会以为要自己跑；
> 这份里出现安装步骤，接手的人会以为要装好才能改。**改之前先想清楚这句话是写给谁的。**

## 1. 本地怎么跑

纯 ESM，**零依赖、无构建步骤**。不需要安装任何东西就能跑测试。

### 三条门禁（判据是三条都 exit 0，不是"我改的那个文件没报错"）

| 门禁 | 怎么跑 |
|---|---|
| 单元测试 | `npm test`（即 `node --test "test/**/*.test.js"`） |
| 项目规则（12 条：分层、断链、locale、清单…） | DSH 里：`dsh_project_check({ path: "." })`；命令行：`node <dsh-plugin-creator>/scripts/check-project.mjs <本目录>`（偶尔会报「需要绝对 workdir」，那就改传绝对路径） |
| 包体审计（20 条：清单形状、隐私、注入、会话消息…） | DSH 里：`dsh_plugin_check({ path: "." })` |

第三条是插件包层面的体检，和上面两条看的不是一回事：它扫**会被发布出去的东西**——
`privacy:home-paths`（作者账户路径）、`privacy:credentials`、`manifest-shape`、
`undeclared-inject`、`session:message-identity`（会话消息缺 id，fatal 级）、`patch-scope` 等。
判据同样是 **0 fail**；warn 要能说清为什么留着。

只跑一条规则：`node <dsh-plugin-creator>/scripts/check-project.mjs <本目录的绝对路径> --only arch:layers`。

**沙盒还开着时**这条门禁会报 `would destroy the running runtime or this profile's plugins`——先把沙盒停掉再跑，跑完再起。

### 只跑一个文件 / 边改边跑

```powershell
npm run build:client      # 改完 client/ 的模块后重新生成 client.js
npm run test:client-build # 只检查产物是否过期（不写文件）
node --test test/unit/role.test.js
npm run test:unit          # 只有纯规则（domain / kernel / 纯 app 规则）
npm run test:integration   # 适配器 + runtime + 用例 + 工具（含 test/fakes 替身）
npm run test:real-host -- tmp\sandboxes\dev\home\storages\myteam_events\events
node --test --watch "test/**/*.test.js"
```

**测试按"需要多少真实东西"分三层**：

| 目录 | 放什么 | 判据 |
|---|---|---|
| `test/unit/` | 纯规则：domain、kernel、不碰 IO 的 app 规则 | 不 import `adapters`、不 import `node:fs/os/path` |
| `test/integration/` | 适配器、`runtime`、用例层写事件、工具注册与面板快照 | 会碰存储 / 宿主替身 |
| `test/real-host/` | 真宿主才能验的检查（脚本 + 步骤文档） | 需要沙盒跑出来的事件存储；**不进 `npm test`** |

`test/fakes/` 是三层共用的替身，不要挪进任何一层。新增测试先问"它需要宿主吗"：需要 → integration；只是规则 → unit。
真机项照 [test/real-host/README.md](test/real-host/README.md) 走，判据是落盘事件与 `check-delivery.mjs` 的退出码。

### 什么时候需要真宿主

`index.js` 现在**有真内容**了（开事件域 → fold → 挂写文件守卫），所以"插件在宿主里到底活没活"
这件事已经只能在真宿主里验：

```powershell
dsh_sandbox { action: 'create', name: 'dev', plugin: '<本目录>' }
dsh_sandbox { action: 'start',  name: 'dev' }
```

沙盒按 4 个阶段推进（`apply` → 开域 → 折投影 → 挂守卫），**任何一步失败都会让后续功能静默消失**，
所以改动接线之后跑一次是真有必要的。要让沙盒也能真跑会话，得先有模型；
`tmp/sandboxes/dev` 里现在有一份从 `probe` 复制过来的模型配置（本机文件，不是仓库内容）。

**给沙盒配模型（2026-12-15 实测，重要）**：本机 magpie 网关在 `http://127.0.0.1:3425/v1`，
可用的模型是 `qwenwork-intl/deepseek-flash`（`group/free` 对 user token 会 **403**，
表现是一轮里 `llm/retry×5` 然后把回合结束——看起来像"模型不调工具"，其实是被拒后重试）。
可靠做法是直接改**该沙盒**的 `home/profiles/<profile>/cordis.patch.yml`：

```yaml
- id: llm-pi-ai
  name: "@deepseek-ai/dsh-llm-pi-ai"
  config:
    providers:
      magpie:
        displayName: Magpie
        apiKeyEnv: MAGPIE_GATEWAY_KEY      # 值就是字面量 magpie，由网关注入
        api: openai-completions
        baseURL: http://127.0.0.1:3425/v1
        models:
          - id: qwenwork-intl/deepseek-flash
            contextWindow: 1000000
- id: agent-default-model
  name: "@deepseek-ai/dsh-agent-default-model"
  config: { provider: magpie, model: qwenwork-intl/deepseek-flash }
```

改完**重启沙盒**；而且**会话自带 modelSelection**，改默认只影响新建会话（旧会话仍用老模型）。

**`dsh_sandbox { action:'model' }` 这条路当前有缺陷**：它能把某个沙盒的 provider 存成全局测试模型
（`~/.dsh/plugin-creator/test-model.json`），但复制进新沙盒时 ① 不写 `settings.yaml`
（`session/modelCatalog` 仍是 `deepseek-official`，等于没配），② `.credentials.yaml` 会写成 `records:`（空 = YAML null），
`dsh-credentials-local` 启动直接崩：`Expected YAML collection at records … client-connection/browser-session`。
用上面那段 patch 更可靠；用全局测试模型的话，新沙盒起来后要手工补 `records: {}` 与 settings。

## 2. 内容归属：先问「这是哪一类」

放错目录比写错内容更难发现。

| 你手上的东西 | 放哪儿 | 判据 |
|---|---|---|
| **源码** | `src/`（见 §3 的分层） | 会被 `package.json` 的 `files` 打包 |
| **测试** | `test/`；测试替身放 `test/fakes/` | 不进发布包 |
| **模型与架构** | `docs/architecture/`（01 约束契约 / 04 领域模型 …） | 回答"东西长什么样、为什么这么定" |
| **契约**：事件目录、错误码、设计稿差异 | `docs/contracts/` | **唯一权威**。代码与它不一致时，改代码 |
| **场景与功能路径** | [docs/02-场景与功能路径.md](docs/02-场景与功能路径.md) | 回答"谁在什么情况下走哪条路" |
| **一次改造的过程记录** | `docs/caption/` | 每批一份台账：看到了什么、决定了什么、怎么证明 |
| **设计稿** | `design/`（39 屏） | 不进发布包 |
| **临时脚本、探针** | `tmp/`（已 gitignore） | 不提交 |

**`docs/contracts/` 与代码不一致时，永远是代码错。** 加事件、加错误码都必须先改那里，
再改 `src/domain/events.js` 的类型表——顺序反了，你会得到一个"能跑但与文档两套说法"的仓库。

## 3. 源码分层（`checks.json` 的 `arch:layers` 在盯着）

| 目录 | 里面是什么 | 不许 import |
|---|---|---|
| `src/kernel/` | `types` `result` `order` `paths` —— 零依赖底座 | 任何层、任何内置模块 |
| `src/domain/` | 纯规则与投影：`dag` `events` `task-machine` `writeset` `role` `projection/` `appointment` `clone` `task-plan` `board` `workload` `upcast` | `ports` `app` `adapters`；`fs` `path` |
| `src/ports/` | 十一个端口的声明 | `app` `adapters` |
| `src/app/` | 用例层：读投影 → 校验 → 写**一条**事件 | `adapters` |
| `src/adapters/` | `atomic` + 两个存储 —— 唯一碰 IO 的地方 | —— |

域的纯度不靠自觉：门禁按**第一段目录名**判层，它跑一次就知道你有没有越界。
`domain` 允许 `node:crypto`（`role.js` 要算内容 hash，那是纯计算）。

**domain 也不许做 IO**：`project.json` 的读写曾住在 `domain/project.js`，现在搬到
`src/app/project-open.js`（app 拿 `DefinitionStore` 做读写）。`test/unit/domain-purity.test.js`
扫描 `src/domain/**`：禁止 `.read(` / `.write(` / `.append(` / `.list(`、禁止 `node:*`（`node:crypto` 除外）、
禁止 import `app/adapters/ports`——import 门禁看不见"注入进来的 IO"，这条测试补的就是那个缺口。

### 工具层（`src/app/tools/`）

| 文件 | 内容 |
|---|---|
| `tools.js` | 只有转出口（7 行）：保持 `src/app/tools.js` 这个 import 路径不变 |
| `tools/catalog.js` | **36 个工具的唯一清单**（名字 / 领域 / 角色）；漂移会被 `test/integration/tool-catalog.test.js` 点名 |
| `tools/shared.js` | 共享执行件：`text` / `failure` / `loadRole` / `roleForSpawn` |
| `tools/captain.js` | 队长装配：`prepare` / `build` / 领域工厂组合（顺序 = 注册顺序 = 行为） |
| `tools/{member,team,task,run,knowledge,memory,effect}.js` | 各领域工具；领域之间**零 import**（`test/integration/tool-modules.test.js` 守着） |

### 客户端（`client/`）

宿主只加载一个 `client.js`（`package.json` 的 `./client`），浏览器模块表只给 React，所以客户端是
**源码分模块 + 构建期拼接**：

| 文件 | 内容 |
|---|---|
| `client.js` | **生成物，勿手改**；由 `npm run build:client` 从 `client/` 生成 |
| `client/entry.mjs` | 入口：lazy factory、`inject`、`apply`；`BUILD:MODULES` 是拼接点 |
| `client/panel.js` | 面板壳：会话绑定、轮询、动作、页面分发、四个注册 |
| `client/runtime.js` / `state.js` / `format.js` / `nav.js` / `theme.js` | 宿主通道 / 本地状态 / 纯函数 / 常量 / 样式 |
| `client/components/` | 跨页组件（假 `h` 可测） |
| `client/views/` | 十个页面的渲染函数（fixture 可测） |
| `scripts/build-client.mjs` | 零依赖拼接 + `--check`；过期产物会让 `npm test` 直接红 |

`client.js` 现在约 4500 行，**它不是手写的**：等于 `client/` 下 19 个模块的行数之和（约 4100 行代码 + 少量注释/空行）。
宿主只认单个产物，所以不能拆成多文件加载；**读代码、review、改代码都去 `client/`**。`.gitattributes` 里把它标成
`linguist-generated` + `-diff`，PR 里不展开它的 diff；产物是否过期由 `--check` 管。

### 项目级运行态（2026-12-05 起）

**每个工作区一份，落在工作区自己的 `.myteam/`**（不改名，取代上一版留下的 `.dsh-myteam/`）：

| 路径 | 内容 |
|---|---|
| `<root>/.myteam/events/*.json` | 事件日志（一 key 一文件，temp + rename 原子写） |
| `<root>/.myteam/project.json` | 项目定义（旧根上的同名文件会在首次打开时**复制**进来，写 `.layout.json` marker） |
| `<root>/.myteam/roles/*.json` | 项目角色定义 |
| `<DSH_HOME>/myteam/global` | 全局角色 / 蓝图 / 工作流（跨项目，**不是**运行态） |

运行时按根懒加载（`src/adapters/project-runtimes.js`）：工具 / 命令执行前用 `withRoot(root)` 绑到当前工作区，
`runtime.projection` / `runtime.store` / 守卫都是那一份。**不要再回到"进程一个 EventStore"**——那会让两个工作区串数据。
Memory / Effect 回执**也按工作区隔离**了：`<root>/.myteam/memory/{banks,entries}` 与 `<root>/.myteam/effects`，
用 `file-table.js` 落盘；`index.js` 在 `withSessionProject` 打开项目时一并打开，工具拿到的是"当前工作区的
那一份"代理（见 `docs/caption/project-memory-scope.md`）。**不要再回到 `ctx.storageDomain` 开记忆 / 回执域**——
那是全进程一份，两个工作区会串。

**工具执行要绑在 `execute` 上，不是 `run`**：`createCaptainTools` / `createMemberTools` 暴露的是
`execute(args, exec)`，宿主调的就是它。`wrapTool` 必须同时包 `execute`（用 `exec.agent.id` 取根）与 `run`
（兼容旧签名）。只包 `run` 的症状是：工具"能注册、能列出"，但一调用就报
`PROJECT_NOT_INITIALIZED — no project is active in this execution context`（`project-runtimes` 的 `requireCurrent` 抛出）。

**动作归属**：全局库只负责看与管理（编辑 / 下架），**没有**「复制到项目」——它没有当前项目上下文。
"进到某个项目"的动作都从项目侧发起：定义页「从全局库引入角色」、团队页 `新建团队 ▾`
（手动 / 从蓝图构建 / 从全局角色选配）、团队卡「批量追加」。面板只生成可复制的 `myteam_*` 指令，由队长执行。

## 4. 硬约束：这些是设计，不是风格

| 约束 | 具体是什么 | 破了会怎样 |
|---|---|---|
| **一个业务动作 = 一条事件 = 一次写**（C3） | 所有写走 `appendOne`；没有第二次写，所以没有崩点窗口 | 半截状态重新出现，而整套设计就是为了删掉它 |
| **定义落文件、运行态落事件**（D18） | `project.json` / `roles/*.json` 是文件；Team / Member / Task / Command 全是 fold 出来的投影 | 出现双真源，改一处不同步另一处 |
| **不猜** | 断号、坏记录、类型不认识、升级不上去 → 那个实体 `unavailable` + 写明原因 | 面板给出"看起来正常"的空集，人照它做决定 |
| **失败形状只有一个构造点** | `src/kernel/result.js` 的 `ok()` / `fail()`（**嵌套**：`error.code`） | 有人读 `.code` 读到 `undefined`，错误码静默丢失 |
| **转移只有一处定义** | `src/domain/task-machine.js` 的 `TRANSITIONS`；fold 只问 `canApply` | 两张表迟早不一样 |
| **事件类型表 ≡ reducer 表** | `EVENT_TYPES`（`domain/events.js`）与 `REDUCERS`（`domain/projection/reducers.js`）必须相等；**另外事件名本身**要过信封门禁 `EVENT_TYPE_PATTERN`（段是小写开头的词，`task.dep.added` 是三段式先例——**下划线会被拒**） | 漏一个类型，那次 fold 直接 `UNKNOWN_EVENT`；名字不合规则**写入与读取都被拒**，整个项目变 `STORE_READ_FAILED`（`test/unit/event-type-shape.test.js` 对每条类型跑一次 `validateEvent`） |
| **错误码表 ≡ 代码能返回的码** | 契约 [02](docs/contracts/02-错误码.md) 登记每个会出现在 `ok:false, code` 里的码；表里标「预留」的才是"设计过但还没返回"。`test/unit/error-code-contract.test.js` 双向对账 | 现场发明码，模型按码写死的行为全落空；反过来表里写着不存在的码，读的人会以为这条路能走 |
| **失败在拼 payload 那一步** | 规则是纯函数：投影 + 输入 → payload 或拒绝码 | 出现"事件写了一半再校验" |

## 5. 加一个新能力：顺序不能反

1. **改契约**：[docs/contracts/01-事件目录.md](docs/contracts/01-事件目录.md) 加类型、payload、效果；缺码先加 [错误码](docs/contracts/02-错误码.md)。
2. **改类型表**：`src/domain/events.js` 的 `EVENT_TYPES`。
3. **接 reducer**：`src/domain/projection/<实体>.js`，再注册进 `reducers.js`。
   漏了这步，守卫（§4 最后一行）会在下一次 `npm test` 上立刻红。
4. **写规则**：`src/domain/*.js`，纯函数，不碰 IO、不碰端口。
5. **写用例**：`src/app/*.js`，读投影 → 调规则 → `appendOne` 一条事件。
6. **写测试**：`test/*.test.js`。**至少一条负例，并且亲眼看它红过**（§6）。

## 6. 提交前

三条门禁都必须是 exit 0：`npm test`、`dsh_project_check({ path: "." })`、`dsh_plugin_check({ path: "." })`（跑法见 §1）。

外加两条这个仓库的习惯：

- **新增守卫要看过它红。** 把被保护的那行改成 `if (false && …)`，跑一次测试，确认目标用例真的失败，
  再改回来。没红过的守卫是装饰——这个项目已经被"配好了但一条都没检查"坑过一次
  （`import-boundary` 缺一个键，整条规则静默放过）。
- **一次只证明一种违规。** 一个文件里同时有两种违规时，报告只给第一条。

## 6.1 发布（也是开发侧的事，所以放这份里）

版本号 → tag → 推送，CI 负责发；**本机不 publish**：

1. `dsh_plugin_release({ action: 'version', path: '<本目录>', part: 'patch' })` 改版本号。
2. `git tag v<version>` → `git push origin HEAD && git push origin v<version>`。
3. `.github/workflows/release.yml` 校验 tag 与 `package.json` 一致、打包、发 npm、建 Release。

凭据要么是 `NPM_TOKEN`，要么走 OIDC 可信发布（仓库没 secret 时自动换短期凭据）。
**第一次发布必须在本地做一次**——可信发布只能在已存在的包上配置。
`checks.json` 的 `release:pipeline` 盯着这条流水线本身：丢了 tag 触发、丢了版本对账、
或者开始读仓库里的长期 token，都会红。

## 6.2 用户侧的两件事（2026-12-04 已做）

这两件影响用户在 Plugin Manager 里看到什么，属于产品侧，不属于文档：

- ~~换掉占位 `icon.svg`~~：已换成蓝底双人标记（`icon.svg`，36×36）。
- ~~`locale/en.json` 的 `meta.description`~~：中英文都改成"这插件干什么、怎么触发"的一句话
  （选「MyTeam 团队」预设 → 建队/聘任/派活/审阅；顶栏「团队」打开看板）。

## 7. 不要做

| 不要 | 为什么 |
|---|---|
| 往 `Task` 上加 `teamId` | 模型里没有。任务属于项目，依赖图天生是项目级的；加了就会有人按团队过滤再判环 |
| 在守卫路径上查库 | 守卫是热路径，投影在内存里（01 §3.4） |
| 再写一套任务状态机 | 已经有 `task-machine.js`；第二套会与它分叉 |
| 让 `NoAgents` 假实现"成功" | 它必须失败。假成功会让上层以为成员已经存在，然后在更远的地方炸 |
| 在角色层校验 zone 能否解析 | 那会否掉"角色跨项目复用"；校验落在聘任时（R2） |
| 显示 token 计量 | 拦不住模型花 token，一旦显示就会被当预算依据（D27） |
| 用 PowerShell 的 `Get-Content \| Set-Content` 改含中文的文件 | 实测把 `核心队` 写成 `鏍稿績闃?`。用编辑器或 Node 显式 UTF-8 |

## 8. 现在到哪了

**可复用资源已收口（2026-12-08 设计）**：角色、蓝图（队形）、工作流（编排）三种定义都进全局库、
都可复制到项目、都带 `contentHash/version/history`。编排接线在 [契约 07](docs/contracts/07-可复用资源与编排.md)：
`task.created` 带 `templateKey/templateRoleId/runId`、`myteam_workflow_apply` 实例化、`create_team({blueprintId})` 建队、
`myteam_plan` 只读派活建议。**先改契约再动代码**（§5 的顺序不变）。

已完成：**批 1**（存储原语 / 全序 / DAG / 事件存储）、**批 2**（角色：CRUD + hash + 引用计数）、
**投影 fold**（34 类事件 → 八类实体，含 `run` / `knowledge`）、**批 3**（建队 + 聘任 + 写集校验）、**F6b**（分身 K1–K4）、
**批 4**（任务 + 依赖 + 防环 + 看板视图）、**批 5**（分配 + 命令队列 + drain + 裁决 + 完成）、
**批 6**（写文件守卫 + 越界事后核）、**批 7**（真会话：`Sessions` / `ChangeLog` / `Agents` 三个适配器、
守卫挂上 `tools.guard`、`index.js` 首次真接线，沙盒里确认过 `apply` 走到挂守卫）。

进行中：**批 8 收尾**（面板六页已按设计稿对齐：概览 / 任务 / 团队 / 运行 / 知识 / 记忆；任务详情页已接，看板卡片可点；**Run 详情页有编排视图**——`planRun` 分层 + 每任务建议，规则与 `myteam_plan` 同一份，见 [契约 07 §7.4](docs/contracts/07-可复用资源与编排.md)。**并发上限是真闸门**：`team.created` 从蓝图固化 `concurrency`，`myteam_task_assign` 在跑满时拒（`CONCURRENCY_EXCEEDED`），`force:true` 绕过；排班建议与派活闸门读同一个数（见 [契约 07 §7.2 R3](docs/contracts/07-可复用资源与编排.md)）。设计稿里的表单页、弹层、审批页、名册树等还没做）。历史里程碑 tag：b1–b8、m1-approval、m2-preset、m3-member-delivery、m4-memory、m5-panel-visual。**v0.1.0 可发布态已就绪（2026-12-17 已升级到 0.3.0-rc.3 规范，见 [批 9 台账](docs/caption/upgrade-030-2026-12-17.md)）**：`engines.dsh: "^0.3.0-rc.3"`（运行版本作下限）+ 去掉 `private`，`dsh_plugin_release check` 0 fail 0 warn 11 pass，`rehearse`（装进新沙盒 → 能激活 → 有回滚）跑通。**真发版仍走 §6.1：推 v0.1.0 tag → CI 发 npm**（本机不 publish；发不发由你推 tag 决定）。收尾打磨（[台账 §4.10](docs/caption/orchestration-wiring-2026-12-08.md)）：解散团队不再虚高计数（快照 `totals.teamsActive`，概览/头部只报在册，团队页标「N 支已解散」），错误码表与代码双向对账（`test/unit/error-code-contract.test.js`，769 pass）；[§4.11](docs/caption/orchestration-wiring-2026-12-08.md)：「待确认」页补上 `gate` 任务（成员交卷后真正卡住流程的那一类，带「去裁决」）。

**人面（2026-12-11，[台账](docs/caption/human-intervention-2026-12-11.md)）**：人类新增三条直接入口——`/myteam_run_close`（收口，任务全 done 才过）、`/myteam_run_cancel`（终止，原因缺省「人类在面板上终止」）、`/myteam_member_stop`（叫停成员回合，**不写业务事件**）。`run.completed` / `run.cancelled` 的授权放开为 `requireHumanOrCaptain`（设计 02 §二唯一破的一处边界）。`task.dispatch.failed` 记"派活没送到"的原因、**不改状态**。**事件名必须过信封门禁**（`EVENT_TYPE_PATTERN`：段是小写开头的词，`task.dep.added` 是三段式先例），`task.dispatch_failed` 这种下划线会被写入与读取同时拒掉、整个项目变 `STORE_READ_FAILED`——`test/unit/event-type-shape.test.js` 对每条类型跑一次 `validateEvent`，且 `withSessionProject` 现在把"项目打不开"原样报给工具与命令，不再静默降级成"没有项目"。

**生命周期（2026-12-15，[10-生命周期](docs/architecture/10-生命周期.md)）**：插件 / 项目 / 会话 / 回合四层现在有明确的名字与不变量。**会话身份只有一个真源**：`src/app/session-lifecycle.js` 的 `describe()` —— 身份 = 预设是 myteam **或**插件在该会话确实挂载（命令能执行就是证据）；**自动初始化仍只认预设**（别人的项目一个字节都不写）。真机踩过的形状：徽章 MyTeam、命令可用、`header.agentPreset` 却是 `standard`——三处各自判定就会"面板拒绝 + 初始化不跑 + 命令却能执行"。**P0** 把判定收成一处（`5244940`）；**P1** 面板轮询发 `{"quiet":true}`，不再计入重复读、不再带回提示（`1078f8e`）；**P2** 每次工具/命令执行兜底初始化一次（`422d225`，`src/app/lifecycle-init.js` 保证每个 `(会话, 工作区)` 只试一次）；**P3** 快照里带 `lifecycle: {L0,L1,L2,S0,S1}` 计数——排查先看数。**新增任何"这个会话能不能读项目"的判断，都必须走 `describe()`。**
另外：**面板自动刷新默认关**（`client/panel.js` 的 `autoRefresh`）——每次刷新都是一条会话命令、会出现在会话轨迹里；
要实时数据由人点「自动刷新：开」，否则手动「刷新」。

> **已知的 DSH 侧不一致（2026-12-15 复现，[台账](docs/caption/preset-repro-2026-12-15.md)）**：
> 在 UI 里选「MyTeam 团队」新建的会话，**投影 `agentPreset` 是 `myteam`，但 live 的 `header.agentPreset` 是 `standard`**；
> live 对象里没有第二个可读的预设字段（`headerFold`/`derived`/`contextFold` 都查过）。
> 后果只有一个：S0 自动初始化会被跳过，由 S1 兜底在首次执行时补上。**不要用 header 判断"用户选了哪个预设"**。
> 可以提交给上游的 issue 草稿在 [docs/caption/dsh-issue-preset-header-2026-12-15.md](docs/caption/dsh-issue-preset-header-2026-12-15.md)
> （**尚未提交**：报 issue 需要人登录上游；草稿里已经排除"UI 没应用预设""插件读错字段"两条）。

**理念对照（2026-12-16，[11-理念对照与升级点](docs/architecture/11-理念对照与升级点.md)）**：拿 `.dsh-chat` 里那份 8 轮的
"Agent 团队插件理念"设计逐条对了一遍。**已对齐**：单插件 + preset、全局/项目两层、角色 = 设定 + 工具 + 边界（声明/授予）、
知识提议两段式、`.myteam/` 跟项目走、多层生命周期、面板即投影。**缺口四件**（按性价比）：
① 成员之间**发不出话**（`command.reported.collab` 只是事后记录，队长是唯一路由器）；
② 工作流模板把 `roleId` **写死**（要的是节点声明能力、队长填角色）；
③ 解散团队**没有 draining**（不会停成员、不等在跑的任务）；
④ 知识只是自由文本，且**出不了项目**（全局库只有角色/蓝图/工作流）。
**两条明确不做**：`board.json` 当唯一真相源（与"一动作一事件"冲突，会变双写）、心跳 + 自领队列（子代理回合结束即卸载，没有常驻轮询）。
**批 1 已落地（2026-12-18，[台账](docs/caption/collab-and-drain-2026-12-16.md)）**：成员之间能说话（`message.sent` #36 +
`myteam_tell` / `myteam_inbox` / `myteam_message` / `myteam_messages`，先写事件再尽力投递）；解散团队先收尾
（有未结束 attempt 永远拒 `TEAM_BUSY`，`force` 只放行"active 成员"并逐个请求叫停）。真机三条路径全验（沙盒 `upg`）。

已完成：主体解析 `resolvePrincipal`、**34 个工具**（4 个成员 + 30 个队长，沙盒里确认过工具注册形状）、
面板数据 `buildPanelSnapshot`、`inject` 扩到八个服务；
**U-7 修法**（`src/app/member-setup.js`：用 `deny` 在成员作用域里去掉队长工具）、
**U-14 落点**（`subagents.interrupt` + `{ kind: 'user' }`）、
**Web 面板**（`client.js`：左侧栏入口 + `main` 面板 + 会话顶栏「团队」按钮，经会话命令取数）；
**成员卡**（整卡可点进详情：职责两行、工具 / Skill / 写集各两枚加 `…`、gen / 子成员 / hash 页脚；
角色字段从定义文件读，读不到就写「未读到」，**不拿示例内容填空**）。

**模型补口**（04 §3.14–§3.17 / 01 #24–#33）：`run` 与 `knowledge` 已进 `EVENT_TYPES`、接了 reducer，
用例层在 `src/app/run-commands.js` / `knowledge-commands.js`；队长工具加到 15 个、成员工具 3 个，
面板快照带 `runs` / `knowledge`，客户端也加了「运行 / 知识」两个标签页。`test/run-knowledge.test.js` 7 条 +
`test/run-knowledge-commands.test.js` 8 条（含负例）；`memory` / `effect` 是非事件存储，纯策略在
`src/domain/memory.js` / `effect.js`（`test/memory-effect.test.js`），存储适配器见下面的 2026-12-04 那一段，
**不要**为了「补全」给它们造事件。

**客户端的三个坑**（都在 `docs/caption/panel-client.md` §6–§7 里）：
客户端 ctx 是严格代理，`inject` 要写 `'remote'` **和** `'remote.commands'`；
`execute` 第一个位置参数在 wire 上是 **`agentId` 字符串**；命令要声明 `input` 才能带参数；
`remote.*` 返回的是 `{ok, value}`。**注入键写错会让整个客户端模块不 apply**（侧栏入口消失，无报错）。

**项目根是按会话的**：`workingDirectory.get(sessions.get(id))`。
别用 `workingDirectory.defaultDirectory`——那是**部署兜底**（真机里是 `.dsh/profiles/desktop`）。

**安装形态变了**（2026-12-03）：插件不再挂在 profile 根上，而是挂在 agent preset `myteam`
（显示名「MyTeam 团队」）里（`cordis.patch.yml` 只声明这个 preset）。**只有选了这个预设的会话**才有
18 个工具与 `/myteam_panel`；实测标准预设的会话 31 个工具、0 个 myteam，顶栏「团队」按钮点开是「命令未解析」。
这个代价已接受（见 [09 §3.10](docs/architecture/09-跨会话投递与预设评估.md) 与台账 §2.7）。
preset 的插件清单要写全必填 config——fs-search、todo、web、compaction 的 isolate 都会在会话创建时报错。

**客户端的入口单独一行**（2026-12-04）：`cordis.patch.yml` 里还有一条 profile 级的 `myteam-client`，
用的是**同一个包的主模块** + `config.clientOnly: true`（`apply` 第一行 `return`）。它不注册任何东西，
只负责让 Web 端加载 `client.js`——preset 里的插件行**不会**把客户端带上去（实测：面板整个消失，
`myteam-panel-style` 节点不存在）。试过「包里另一个模块路径」当入口，**无效**；必须是主模块。
副作用：这一行也带着那 8 个 `inject`，profile 少一个服务时客户端也不会加载——面板不见先查这里。

**Run 闭环真机走通**（2026-12-04，`run-1-de34bb7e`）：`run.created`(captain) → `run.updated`(captain)
→ `run.started`(**human**，面板「批准并开跑」→「确认批准」) → `run.completed`(captain)。
同一轮里任务侧也走完：assign → 成员写文件/submit/evidence → drain(applied+submitted) → review pass → complete。

**成员投递已经打通**（2026-12-03）：

- 成员由 `subagents.startActivation({ provider: 'spawn', childId: 预留 id, parent, prompt, delivery: 'caller' })` 造，
  所以它是 managed subagent，`sendMessage` 收得下工单；父会话不在时退回 `agents.create`，返回 `managed: false`
  （投递会明确失败，不假装成功）。
- U-7 的落点从 `agents.create({ setup })` 换到 `agent/created`：命中预留 id 就
  `payload.agent.ctx.tools.restrict({ deny: CAPTAIN_TOOL_NAMES })`。
- 真机（MyTeam 团队预设）：`myteam_appoint` → `session-1-38889215`；`myteam_task_assign` → **`工作单已送达成员会话`**；
  成员会话 17 个工具、`myteam_*` 只剩 report / evidence / knowledge_propose；成员随后写了
  `command.reported` 与 `evidence.recorded`。
- U-14 **已验证**（2026-12-04）：成员在跑 90 秒任务时调 `myteam_interrupt`，宿主回报
  `The background subagent agent-6 was stopped before it finished`，成员会话 `turn/end` 是
  `{"kind":"aborted","reason":{"kind":"user"}}`。这是第 16 个队长工具，`agents.interrupt` 的唯一入口。
- 派活给**空闲**成员原来必炸（`session "…" cannot be read, so its current seq is unknown`——会话被卸载，
  `sessions.get` 只返回已加载的）：现在 `seqOf` 读不到就 `agents.ensureLoaded`（`resume` 加载，**不启动回合**），
  再读一次；仍读不到就如实失败。`myteam_drain` 也走同一条。**不要**兜底成 0（整段历史会变成越界窗口）。

**角色注入**（2026-12-03）：聘任时读角色定义，`agent/created` 里注入人设（`systemPrompt.context`，
落在 runtime-context，不是 system message）并按 `toolPolicy.allow` 收窄工具——**一个 `myteam` 预设就够**，
不需要每角色一个预设。实测角色 allow=`read/write/pwsh/glob/grep` 的成员会话只有 8 个工具
（5 个 allow + 三个成员工具），0 个队长工具；会话头 `agentPreset` 仍是 `myteam`。
约束：allow 只能收窄、不能新增，所以预设要按「所有角色可能用到的工具并集」配。

两条外部提醒（`@session-id`、`agentPreset`）的评估见
[09-跨会话投递与预设评估](docs/architecture/09-跨会话投递与预设评估.md)：它们分别只解决「读」和「换插件树」，
都不是「投递 + 收窄」，但各有自己的用处。

**Q5–Q7 已拍板**（2026-12-04，口径在 [契约 01 §非事件存储](docs/contracts/01-事件目录.md)）：
Run 完成条件保持 taskMap 判定（`completionCondition` 不解析）；MemoryBank 的 `writers` 只由队长配置；
Effect 同 key + 同 payload hash = 重复（返第一份回执），同 key 不同 hash = `EFFECT_CONFLICT`。
纯规则分别在 `domain/run.js` / `memory.js` / `effect.js`，都有单测。**下一步才是 Memory/Effect 的存储适配器**
（表结构现在定了：memory 表带 writers、回执表带 requestKey + payloadHash）。

**Memory / Effect 适配器已写**（2026-12-04）：`src/adapters/memory-store.js`（`myteam_memory` 域，banks + entries）
与 `src/adapters/effect-receipts.js`（`myteam_effects` 域，receipts）。两个域在 `index.js` 里**只打开**；
真机 smoke 确认宿主接受 spec 并写入成功。**记忆工具已接**：队长 `myteam_memory_open/write/archive`、
成员 **`myteam_memory_note`**——成员入口不能与队长工具重名，否则成员作用域的 `deny` 会把成员自己的入口也摘掉
（`test/member-setup.test.js` 钉住）。真机开过 `bank-smoke` 并写入 `entry-1-fd6f5723`。
**Effect 工具已接**（见下面 2026-12-04 那一段）；面板「记忆」标签页已接（快照 `memory` 段现读存储，读失败给 `error`，
成员/队长写记忆都能带 `source`，所以"这条经验来自哪条任务"可追）。

**派活会带上团队经验**（2026-12-04）：`myteam_task_assign` 组装工作单时附上本团队记忆库最近 5 条经验
（hindsight 闭环：下一个人开工前先看）。记忆读不到不影响派活。真机成员收到的工单末尾就是
`团队经验（hindsight，开工前先看）：- 第一条团队记忆`。

**完成时顺手记经验**（2026-12-04）：`myteam_complete` 的可选参数 `lesson` 会在完成后写进团队 bank
（`source` = 这条任务）。先完成、再写经验，**写失败不影响完成**；没有 bank 会自动开一个。
真机：`任务已完成；经验已记入 bank-smoke`（entry 的 source 是 `task-4-8ec07cff`）。

**空项目与初始化**（2026-12-04）：`myteam_init`（第 20 个队长工具，bootstrap）写 `project.json`，
第二次调用只报 created:false、不覆盖。面板快照带 `project` 段；没初始化时整块换成指引页（原因 + 三步 +
可复制的调用 + 重新读取），头部计数改成「项目未初始化」。顺带修了轮询的判据：以前只比 `rev`（仅事件），
`project.json` / 记忆 / 审计尾巴变化时不会刷新；现在比 `stamp`。

**状态页**（2026-12-04）：错误 = 一张卡（原因 + 重试）；加载 = 骨架条；降级 = 逐条列坏实体（kind id / 原因 /
错误码，最多 20 条）+ chips「N 个实体异常」。快照 `stamp` 现在也含 `unavailable.length`，坏实体出现/消失
会触发重渲染。注入坏事件验证过；**外部删事件文件后不重启不会消**（键清单在打开时建好，C29 的人工修复走修复工具）。

**任务依赖图**（2026-12-04）：任务页可切「看板 / 依赖图」。图按层级排（层级 = 最晚前置 + 1），节点是 SVG
（短号 + 标题 + 状态色），点节点进详情，连线从前往后带箭头；数据只用 `board.tasks` 的 `deps`。

**暂停 / 恢复成员**（2026-12-04）：`myteam_pause` / `myteam_resume`（第 21、22 个队长工具）写
`member.paused` / `member.resumed`；有活跃 Attempt 时 `MEMBER_BUSY`（契约要求先收敛，想立刻停先 interrupt）。
派活对非 active 成员本来就返回 `MEMBER_NOT_ACTIVE`，这次补的是"怎么暂停"。面板只显示「已暂停」+ 提示，
**不放暂停按钮**——那是队长动作。

**释放 / 归档成员**（2026-12-04）：`myteam_release` / `myteam_archive`（第 23、24 个队长工具）走
`member.released → member.archived` 两步；跳步 `INVALID_TRANSITION`，有活 Attempt 或活分身 `MEMBER_BUSY`。
**修了 `appendOne` 的先写后折问题**：成员状态转移现在写之前就查 `MEMBER_EDGES`（从 reducer 导出），
非法转移不再落一条坏事件。

**解散团队**（2026-12-04）：`/myteam_dissolve`（会话命令，**人类专属**，契约 01 #2）写 `team.dissolved`；
用例层要求 actor 是 human，队长没有这条路。面板两步确认后走命令；解散后状态「已解散」、按钮消失。
真机对一次性「演示队」验过（`rev 36 → 37`）。

**取消任务**（2026-12-04）：`myteam_task_cancel`（第 25 个队长工具）写 `task.cancelled`；
非 done 才可取消，**有活跃 Attempt 时拒绝**（先 interrupt），**不解除下游**（T6）。真机验证过
对已经 done 的任务会返回 `INVALID_TRANSITION`。

**Effect 工具**（2026-12-04）：`myteam_effect_request` / `myteam_effect_settle`（第 26、27 个队长工具）。
请求只登记、不执行外呼；同 key 同 hash 返回第一份回执不重放，同 key 不同 hash `EFFECT_CONFLICT`；
settle 走 `requested → accepted → completed / failed`，非法边拒。`payloadHashOf` 在 domain 里
（app 不许 import `node:crypto`，门禁红过）。真机对 `deploy-demo` 验过三步 + 收口。

**任务泳道**（2026-12-04）：任务页三视图「看板 / 泳道 / 依赖图」。泳道行 = 成员（含未指派），列 = 六个看板列，
数据只用 `board.tasks`——同一份投影换一种看法，不做第二套状态。

**新建任务表单（生成指令）**（2026-12-04）：面板表单只产出可复制的 `myteam_task_create` 指令，
没有"直接提交"——`task.created` 的 actor 是队长，面板不替模型调工具。真机把生成的那段发给队长，
建出 `task-1-32237a5c`。

**新建团队 / 聘成员表单**（2026-12-04）：同一张 `InstructionCard` 生成 `myteam_create_team` /
`myteam_appoint` 指令（聘成员自动带当前 teamId）。和新建任务一样只给指令，不替模型调工具。
真机把生成的聘成员指令发给队长，得到 `member-2-fae827bc` + `session-1-7e87d4ca`。

**定义页**（2026-12-04）：左侧栏「定义」展示 `project.json` 的 zone 映射与 `roles/*.json` 的
人设 / 工具面 / 写集 / 内容 hash，全读文件（D18）。快照新增 `roles` 数组与 `project.zones`。
坑：`index.js` 里重复写 `zones` 键，后者覆盖前者，页面显示"没有读到 zones"——只留完整映射才对。

**设计稿盘点**（2026-12-04）：docs/caption/screen-inventory-2026-12-04.md 把 39 屏分成三类——已实现 38、可做未做 0、缺契约/缺层 0。收口 v0.1.0 看那份表。

**撤销尝试**（2026-12-04）：`myteam_task_revoke`（第 28 个队长工具）写 `task.revoked`（契约 #15）——
真机上 `interrupt` 只停会话、不关 attempt，结果 cancel / release 都被 `MEMBER_BUSY` 挡住；
revoke 是收口那一步（任务回 planned，attempt 记 revoked）。**裁决面板**（gate 时的 `myteam_review` 指令生成）
已接，但因沙盒成员投递失败造不出 gate，**没截到真机图**。

**投递失败回滚**（2026-12-04）：宿主 `subagent … is unavailable`（NOT_RESUMABLE）修不了；
能修的是后果——`myteam_task_assign` 送不到时立刻 `refresh` + `revokeTask`，返回 `DELIVERY_FAILED`，
任务回 `planned`、不留卡住的 attempt。真机验过。**投递能力本身仍是宿主限制**。

**裁决面板真机图**（2026-12-04）：gate 状态由**直接落盘的两条 fixture 事件**造出（成员投递仍不可用），
截图在 `docs/caption/verdict-panel-2026-12-04.png`；面板生成的 `myteam_review` 指令真机执行成功（`已裁决：pass`）。
fixture 只在 `tmp/sandboxes/dev`，不进仓库。

**单角色详情**（2026-12-04）：定义页的角色卡可点进详情（人设全文 / 工具面 / 写集读集 / Skills / hash /
在岗人数 / 最近改动）；快照 `roles` 补了 `instructions`、`readZones`、`skills`、`history`。盘点表同步到
**38 已实现 / 0 可做未做**。

**依赖编辑**（2026-12-04）：`myteam_task_dep`（第 29 个队长工具，契约 #12/#13）补上了原来只有用例层没有工具的缺口；
面板在依赖图里用**点击式连线**（点两个节点生成指令），**不是设计稿的拖拽**——理由与代价写在台账 §3.31。
盘点表 38 已实现 / 0 可做未做。

**召唤成员**（2026-12-04）：`p-summon` 就是聘任——面板表单加了**角色单选列表**（名称/hash/写集/工具）与
「在册 N 名、深度上限 2」；**不显示设计稿的"名额 6/8"**，因为模型里没有成员数量上限，没的约束不画。
盘点表 38 已实现 / 0 可做未做。

**设置页 + 写入提案**（2026-12-04）：设置页只读（项目字段 / 存储域名 / 改 `project.json` 的三步 + 骨架），
写入端留给你拍板，提案在 `docs/contracts/03-提案-项目设置写入.md`（建议：人类命令改文件 + 审计留痕，
不加 `project.updated` 事件，避免文件与事件互为副本）。盘点表 **38 已实现 / 0 可做未做**。

**项目设置写入（提案 C 已采纳）**（2026-12-04）：`/myteam_project_update` 人类命令改 `project.json`
（zone 增删 / 改名），原子写 + `zones.revision + 1`，**不写事件**；快照 `stamp` 含 `zones.revision`，改文件面板会刷新。
设置页有添加 / 删除 zone 的表单。真机验过加删；单测 5 条。

**任务归档**（2026-12-04）：`task.archived`（目录 #34）+ `myteam_task_archive`（第 30 个队长工具）；
**不改 status**，只回填 `archivedAt`（归档≠撤销完成）；面板看板有「显示归档（N）」开关。
真机对 `task-4-8ec07cff` 验过。盘点表 38 已实现 / 0 缺契约。

**发布走 Effect**（2026-12-04）：已完成任务详情有「发布」卡，生成 `myteam_effect_request` 指令
（`requestKey = release_<taskId>_<version>`，键只允许 `[A-Za-z0-9_-]`）；不新增事件。
真机验过 request → accepted → completed 与重复请求不重放。盘点表 38 已实现 / 0 缺契约。

**迁移检查**（2026-12-04）：`/myteam_migrate` 只做 dry-run（数事件 / 按 schemaVersion 分组 / 报告读不出来的条目），
`dryRun:false` 明确拒绝（无升级步骤、无备份）；新增 `runtime.rawEvents()`。真机 68 条事件全部 v1，无可迁移。
盘点表 38 已实现 / 0 缺契约。

**回执列表**（2026-12-04）：`EffectReceipts.list()` + 快照 `effects` 段 + 设置页「副作用回执」
（requestKey / 状态，按 key 排序倒显）。真机看到 `release_task-…_v0_1_0 completed` 等三条。

**全局层第一刀**（2026-12-04）：全局角色库落在 `<DSH_HOME or ~/.dsh>/myteam/global/roles/*.json`（文件，D18），
复用项目角色同一套 repository / 校验；`/myteam_role_publish` 人类命令发布（同 id 同内容不重写、不同内容拒绝）；
面板「全局」页只读列出。真机验过发布 + 重复发布；教训：替身只能替 IO，不能替校验。
盘点表 38 已实现 / 0 缺契约。

**编辑全局角色**（2026-12-04）：`/myteam_global_role_update` + 面板内联表单；走项目角色同一套 `updateRole`
（没变不写、变了涨版本留历史）。坑：全局库不在 `stamp` 里 → 改了文件面板不刷新；已把全局角色 id+hash 加进指纹。
盘点表 38 已实现 / 0 缺契约（剩蓝图 3、工作流 3、g-overview、g-publish 另一半）。

**蓝图与工作流契约（草案）**（2026-12-04）：`docs/contracts/06-蓝图与工作流.md`——
蓝图 = 队形 + defaults + workflowId（只存引用）；工作流 = goal + gates + taskTemplates（deps 复用 dag 防环）；
文件存 `<DSH_HOME>/myteam/global/{blueprints,workflows}`；改定义不影响已建队 / 已建 Run；三个问题待拍板。

**蓝图 / 工作流只读四屏**（2026-12-04）：`domain/blueprint.js` + `domain/workflow.js`（deps 复用 dag）、
`app/definition-repository.js`（**先算 hash 再校验**）、「全局」页三个页签。
坑：坏文件不在 map 里 → `stamp` 不变 → error 被当"没变化"丢掉；三个 error 也进指纹后才显示。
盘点表 38 已实现 / 0 缺契约。

**蓝图 / 工作流编辑**（2026-12-04）：`/myteam_blueprint_save` / `/myteam_workflow_save`（共用实现），
语义与全局角色编辑同构（没变不写、涨版本留历史、summary 必填、坏文件不覆盖）；面板卡片「编辑」+ 页签「新建」；
工作流模板回填用完整原文 `templateDefs`，避免摘要回填丢字段。盘点表 38 已实现 / 0 缺契约。

**复制到项目 / 下架**（2026-12-04）：`/myteam_global_copy`、`/myteam_global_archive`，只动文件不写事件；
下架只回填 `archivedAt`（不涨版本不改 hash）；项目定义页不过滤归档角色。
坑：构造块插在 `rootOf` 之前导致 apply 崩；「复制到项目」提示只有角色页签接到了 message。
盘点表 38 已实现 / 0 缺契约（+ g-publish 反向发布未做）。

**项目 / 全局作用域 + g-overview 删除**（2026-12-04）：定义页显示 `范围：当前项目` + 项目根；
全局页显示 `全局库` + `<DSH_HOME>/myteam/global`（快照新增 `project.root`）。
用户决定删掉 `g-overview`：跨项目总览只能画假图，两处已有视图已覆盖。**设计稿 38/38 收口**。

**全局 / 项目两个视图分开**（2026-12-04）：左侧栏「MyTeam」= 全局库；会话「轨迹」旁的「团队视图」页签 = 项目级，
且只对 `session.header.agentPreset === 'myteam'` 的会话开放（其它会话明确"不可用"，不读也不初始化）。
去掉了顶栏两个按钮。坑：`useSession` 必须传 selector；面板绑会话 id 的兜底顺序是 页签 sessionId → 模块缓存 → 会话列表首项。
**未验**：沙盒现有会话全是 standard，没有 myteam 会话可验正例与自动初始化。

**UI 布局定稿：`m6-ui-layout`**（2026-12-04，用户验收）：全局 = 左侧栏 MyTeam；项目 = 会话「轨迹」旁的「团队视图」页签；
38/38 设计屏有效实现（`g-overview` 删除）。**tag 不等于可发布**：`v0.1.0` 仍未打，反向发布未做，项目视图正例未验。

历史里程碑 tag：b1–b8、m1-approval、m2-preset、m3-member-delivery、m4-memory、m5-panel-visual、**m6-ui-layout**。

**会话级自动初始化**（2026-12-04）：`app/project-bootstrap.js` + `agent/created`（只对根 agent）；
myteam 会话一开就建 `project.json`（zones 空），不是 myteam 的会话不读也不写。
**真机 fatal**：`definitions.read()` 文件不存在会抛 ENOENT（不是 null），第一次接线直接让沙盒启动失败；已修 + 单测钉住。
正例证据：启动时 `<workspace>\project.json` 被自动创建；标准会话页签显示"团队视图不可用（命令未注册）"。

**MyTeam 会话正例已验**（2026-12-04）：`了解本项目基本情况`（header.agentPreset = myteam）→「团队视图」加载出
`2 团队/5 成员/11 任务/rev 68`；同一会话的 `noval-studio/project.json` CreationTime = 启动时刻，证明会话级自动初始化真写了文件。
反例 `standard` 会话显示"团队视图不可用（命令未注册）"。快照 `session` 段已加单测，549 pass。

**角色改卡片**（2026-12-04）：定义页与全局页的角色列表都换成紧凑卡片（`auto-fill minmax(250px,1fr)`）——
名字 + id + 两行职责 + chips（工具/写集/在岗/scope）+ 页脚（hash + 查看/操作），不再"一角色一整行"。
顺手把全局角色卡漏掉的「复制到项目 / 下架」接回页脚。

**内置三人群 basic-squad**（2026-12-04）：`builtin/` 随包发 3 角色（product / engineer / reviewer）+ 蓝图 + 工作流，
启动时种进全局库；`meta.builtin: true` 只读（编辑 / 下架拒绝，面板标「内置」只留「复制到项目」）；
新建项目默认 zone = product / app / tests，正好让三人同时聘任。**未验**：三人群真机跑完整闭环（沙盒项目缺 zone）。

**内置三人群真机聘任成功**（2026-12-04）：加 zone 后队长建 `team-1-0c993348` 并聘出 product/engineer/reviewer
（member-3-55094af3 / member-5-60197d55 / member-7-548d7ac4）。
**修**：`myteam_appoint` 原来只读项目角色库，内置角色在全局库 → 补"项目 → 全局"回退（契约 02/04 TM1 支持）。
**没验到**：派活起（`subagent is unavailable`，与 §3.32 同一宿主限制），所以闭环保留为待验。557 pass。

**子代理记录真机验通**（2026-12-05）：测试项目（沙盒 dev）里聘出三内置角色，成员「工程师」→「看子代理记录」
真读到思考 / → 工具调用 / 工具结果。顺手修了：preset 新建失败（`Promise.all` 解构错位 → `openMemoryStore` 不是函数）、
成员卡角色「未读到」（`memberRoles` 项目优先全局兜底）、卸载会话读不到（`agents.ensureLoaded({host,id})`）、
记录是一屏转义 JSON（现在压成一行：思考 / → 工具 / 结果，step 事件过滤）。

**临时子代理列表**（2026-12-05）：团队页新增「子代理」区，列出 `sessions.list()` 里去掉成员/队长后的已加载会话，
每行「看记录」走 `/myteam_agent_log`（只读，与成员记录同一套格式化）。**没有父子信息**（宿主 API 要求 exact live caller），
所以只列"当前加载的会话"，不编归属；MyTeam 预设本来也没有 `subagent` 工具，这个预设下能造出的子代理就是成员。565 pass。

**MyTeam 预设加 subagent 工具**（2026-12-05）：`cordis.patch.yml` 的 preset 增加 `@deepseek-ai/dsh-tool-subagent`，
队长可临时派子代理；成员 allow 清单里没有它（成员不会自己再派）。**没验到**：沙盒新会话建不出来（当前会话不可用），
旧会话在改预设前创建、拿不到新工具，所以"派子代理 → 子代理区列出 → 看记录"仍无真机证据。565 pass / check 12 pass。

**成员自派分身**（2026-12-05）：新成员工具 `myteam_clone_self`（prompt + zones 严格切片）——成员不用等队长，自己派一个同角色分身干活；分身只有一层（K3 不变，`CAPABILITY_ESCALATION` 拒绝再派），每个本体最多 2 个（`CLONE_FANOUT_LIMIT`），两个分身写集必须不重叠；`member.cloned` 现在带 `sessionRef`，spawn 支持 `spec.prompt`。568 pass。**没验到**真机（沙盒会话不可用）。P2 的 parentId 汇报路由还没做。

**汇报按层级路由**（2026-12-05）：新成员工具 `myteam_collect_reports`（只读，直属子成员的待处理汇报）；队长 `myteam_drain` 默认只消费直属成员（`parentId` 为空）的汇报，孙辈归派它的成员，`includeDescendants: true` 才跨级；`domain/drain.js` 加 `directChildReports` / `filterByReporter`。坑：`pendingCommands` 的字段在 `record.data` 上，第一版读顶层把队列全过滤空了。569 pass，真机未验。

**能力与责任边界解耦**（2026-12-05）：角色可以不写 `writeZones` —— 它只带能力（人设/工具/Skills），写边界由队长聘任时用 `zoneSubset` 指定（校验项目 zone 图 + 与在册不重叠）；显式 `[]` 仍是只读，写了 zones 的老语义不变（可收窄不可超出）。`createRole` 缺席时不再默认 `[]`，面板区分「边界待定 / 只读」。571 pass。**读边界仍只是声明，没有守卫**。

**读边界也真的拦**（2026-12-05）：聘任 payload 增加 `readSet`（默认 `*`；clone 继承本体），Member 投影带它，
`decideRead` + `READ_TOOLS`（read/glob/grep）在守卫里生效；`READ_OUT_OF_SCOPE` 进错误码；`myteam_appoint` 可选 `readZones`；面板成员详情显示读集。573 pass。**没验到真机**；grep 模式按路径匹配，可能误拒，属已知保守代价。

**清沙盒 + 真机重跑**（2026-12-05）：删会话/事件域/全局库后重启，选沙盒默认工作区。
**关键发现**：preset 里只要加 `@deepseek-ai/dsh-tool-subagent`（或 `dsh-subagent`），MyTeam 预设会**静默消失**，
所以这一行撤掉了（subagent 工具暂不在预设里）。真机跑通：init → 建 `team-1-b10b6d34` → 聘三内置角色全成功，
面板 3 成员、成员详情写集/读集正确；`task-10-0f6ac0db` 建好但 `assign` 仍 `DELIVERY_FAILED`（host subagent 不可用，老限制）。
所以分身/汇报路由仍只有单测。

**投递根因定位**（2026-12-05）：真宿主探针确认 `spawn` provider 不能冷续（`prepareContinuable` 为空）——
成员开局回合结束后会话卸载，`sendMessage` 必 `NOT_RESUMABLE`；`agents.resume` 也救不回来；
桌面那次“成功”是因为聘任后立刻派活、成员还活着。修法建议 **A. 投递失败时按需换绑**（新 spawn + `member.rebound`，模型已有该事件），
待拍板；B/C 的代价写在台账 §3.62。本轮没改投递代码。

**冷成员投递修好**（2026-12-05）：根因是 `spawn` provider 不能冷续（§3.62）。派活前 `agents.isLive` 探活，
不活就 spawn 新会话 + `member.rebound`（gen+1）+ refresh，再 assign 再投递；送不到仍回滚。
新增 `team-commands.rebindSession`（队长、非 active/同会话/有活跃 attempt 拒绝）、`agents.isLive`；
真机：`session-4-c3953ea4` → `session-1-f0c5c102`（gen 2），成员收到工单后 progress/submit，
并用 `myteam_clone_self` 派分身写完 `src/a.txt`/`src/b.txt`。577 pass。

**架构修复四条**（2026-12-05）：① 事件写入统一「先折后写」（坏事件不落盘），knowledge/run 与 member/task/team 共用 `append-one.js`；
② `project.json` 的读写从 domain 搬到 `src/app/project-open.js`，`test/unit/domain-purity.test.js` 守住 domain 零 IO；
③ 项目 id 规则收敛到 `domain/project.js` 的 `projectIdFromRoot`；④ 面板输入装配下沉 `src/app/panel-inputs.js`
（顺手修了 ENOENT 导致面板自动初始化永远走不到的问题），`index.js` 的 handler 约 180 行 → 约 15 行。584 pass。

**工具面拆分**（2026-12-05）：`src/app/tools.js` 1524 行 → 7 行转出口；36 个工具进 `src/app/tools/`
（catalog 36 条 / shared 四个共享件 / member 6 / team 7 / task 10 / effect 2 / memory 3 / run 4 / knowledge 4）。
新增目录、注册漂移、领域隔离三类测试；装配顺序保持原顺序。589 pass。**真机工具数未核对**。

**客户端模块化（2026-12-05）**：`client.js` 4440 行生成物，源码拆到 `client/`（entry / panel / runtime / state /
format / nav / theme / components / 13 个 view）；十个导航页 + 任务/成员/角色/知识/Run 详情都有 fixture 渲染测试；
`npm test` 末尾自动跑 `build-client --check`，产物过期即红。690 pass。已经跑过 `--check` 的验红（改 theme 不重新生成 → exit 1）。
**真机逐屏对照基线还没做**（第 9 步）。

**Q1–Q4 也拍板了**（2026-12-04，见 [04 §8](docs/architecture/04-领域模型.md)）：verdicts 全留、events 不自动裁剪
（30k 阈值只是告警）；证据独立成 `evidence.recorded`；多实例由队长切片、不自动均分；
暂停只拦新派活、在跑的不强制打断（现已实现：myteam_pause / myteam_resume）。

每一批的过程、死路和"没验到什么"都在 [docs/caption/](docs/caption/) 里，接手时先读最近一份。
**未验清单跟着走，不会自己消失**：U-7 有真机证据（成员会话只剩 3 个 `myteam_*`，队长工具一个没有）；
U-14 也验了（真打断，`turn/end aborted/user`）。角色注入（人设 + 工具面）已抽到
`src/app/member-role.js`，9 条单测钉住 allow / 兜底 deny / 角色 deny / 人设缺失 / 无 tools 五条路径；
真机再验了一次（allow=`read,write` → 会话 5 个工具）。

> §8 这段只在每批收口时改一次。如果你读着觉得它旧了，**以 `docs/caption/` 里最近一份台账为准**。
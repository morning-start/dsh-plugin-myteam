# Design: project-scope-and-actions

## 约束（查过，不是猜的）

- 宿主的事件存储是 `storageDomain` 的一个**域**，`openEventStore` 在 `apply` 时只开一次，`foldEvents` 折全量；
  事件记录里没有 `projectId` 字段，事后无法按项目过滤。这是"两个工作区串数据"的根因。
- 定义（`project.json` / `roles/*.json`）一直按会话的根读写，已经是项目级；不一致的是运行态。
- 面板只拿快照、只发命令，工具调用发生在队长会话里（actor 是 captain），这是既有边界。
- 工具的注册对象暴露 `execute(args, exec)`；宿主调它，不调 `run`。绑项目上下文必须在 `execute` 上做。

## 方案

### 1. 运行态按根一份

```
<workspace>/.myteam/
  events/<key>.json       事件日志（一 key 一文件，temp + rename 原子写）
  project.json            项目定义
  roles/<id>.json         项目角色
  .layout.json            迁移标记（存在即不再复制旧文件）

<DSH_HOME>/myteam/global/  全局角色 / 蓝图 / 工作流（跨项目，不动）
```

- `src/adapters/file-table.js`：文件版 KV 表（`put` / `get` / `keys` / `remove`），复用 `EventStore` 的
  `scanAll` / `append` 语义，写入仍走 temp + rename。
- `src/adapters/project-runtimes.js`：按根懒加载的运行时注册表；`ensure(root)` 打开该工作区的日志、折投影、
  建守卫；`withRoot(root, fn)` 用 `AsyncLocalStorage` 把一次执行绑到对应项目；`store` / `projection` / `guard`
  都是"当前上下文"的代理。
- `index.js`：`createRuntime(storageDomain)` 换成 `createProjectRuntimes(...)`；工具与命令注册统一经
  `wrapTool` / `wrapCommand`，在执行前 `ensure(root)` 再 `withRoot`。`tools.guard` 改成按
  `execution.agent.id` 现查工作区的函数（守卫拿不到 ALS）。

### 2. 迁移

首次 `ensure(root)` 时：若 `.myteam/.layout.json` 不存在，把 `<root>/project.json` 与 `<root>/roles/*.json`
**复制**进 `.myteam/`（目标已存在则跳过），写 marker。只复制、不删除；旧 `storages/myteam_events` 不动、也不读。

### 3. 动作归属（客户端）

- 全局库卡片：去掉「复制到项目」，非内置只留「下架」。
- 项目定义页：新增「从全局库引入角色」，列"全局有、项目没有"的角色，复用 `/myteam_global_copy {"to":"project"}`。
- 团队页：`新建团队 ▾`（手动 / 从蓝图构建 / 从全局角色选配）+ 团队卡「批量追加」；
  三处共用一个 `TeamWizard`，产出可复制指令；写集撞车 / 角色缺失 / teamId 为空都在本地拒绝。
- 蓝图与"选配"共用 `buildBlueprintInstructions`（`append` 选项跳过 create 并从 1 编号）。

### 4. 执行绑定

`wrapTool` 同时包 `execute`（`exec.agent.id` → root）与 `run`（兼容旧签名）。只包 `run` 会导致
队长执行面板指令时报 `PROJECT_NOT_INITIALIZED`——这是真机踩过的坑，写进 `tasks.md` 作回归项。

## 被否决的替代方案

| 方案 | 为什么不选 |
|---|---|
| 事件里加 `projectId` 字段、仍存 profile 一个域 | 写入路径全改，且"项目数据不在项目目录里"这个用户的直觉仍然被违反；换工作区还是同一份文件在长 |
| 每个项目开一个 storageDomain（域名为 `myteam_events_<hash>`） | 宿主域数量随工作区增长、没有清理路径；目录也还是 profile |
| 复用工作区里已有的 `.dsh-myteam/` | 那是上一版另一套布局（`manifest.json` / `config/` / `state/`），schema 与本插件无关，合并会两套打架 |
| 全局库保留「复制到项目」，用"最近打开的项目"兜底 | 全局页没有项目上下文，兜底等于猜；猜错的后果是往别人的项目里写文件 |
| 面板直接调队长工具完成建队 | 违约既有边界（actor 是 captain），面板也会绕过权限与审计 |
| 批量多选放在全局角色页 | 与蓝图职责重叠，出现两套"组队入口"；选配能力放进了建队向导 |

## 会破坏什么

- **旧数据看不见**：`storages/myteam_events` 里的团队 / 任务在新布局下不出现；用户会以为"数据没了"。
  迁移需要先决定旧事件属于哪个工作区（旧事件无 `projectId`），本次明确不做。
- **Memory / Effect 回执仍是跨工作区共享**（留在 profile 的 storageDomain），与"项目级隔离"不一致，
  属于已知残留。
- **事件文件出现在工作区里**：需要 `.gitignore`（`.myteam/`），否则会进用户的版本库。
- **`AGENTS.md` 的分层说明要改**：`src/adapters/` 多了两个文件，`index.js` 不再是"开一个域"。
- **每个工作区一份投影**：进程内多份投影 + 多份守卫，内存随打开过的工作区增长（懒加载、不主动释放）。
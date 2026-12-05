# 项目级运行态按工作区隔离（`.myteam/`）

## 1. 问题

之前只有一个 `ProjectRuntime`：`apply` 时 `openEventStore(ctx.storageDomain)` 开**一个**域，事件落在 profile 的
`storages/myteam_events`，`foldEvents` 折全量。结果是：

- 同一进程里两个工作区的会话看同一份团队 / 任务 / 审计；
- 事件本身没有 `projectId`，事后也无法按项目过滤；
- `.dsh-myteam/` 是上一版留下的另一套布局（`manifest.json` / `config/` / `state/`），与本插件无关。

## 2. 改法

| 层 | 之前 | 现在 |
|---|---|---|
| 事件 | `storages/myteam_events`（profile，全局） | `<workspace>/.myteam/events/*.json`（每个工作区一份） |
| 投影 / 守卫 | 进程一份 | 每个工作区一份 |
| `project.json` / `roles/` | `<workspace>/project.json`、`roles/` | `<workspace>/.myteam/` |
| 全局角色 / 蓝图 / 工作流 | `<DSH_HOME>/myteam/global` | 不变 |

- 新增 `src/adapters/file-table.js`：一 key 一文件的 KV 表（temp + rename 原子写）。
- 新增 `src/adapters/project-runtimes.js`：按根懒加载的运行时注册表；`withRoot(root, fn)` 用 `AsyncLocalStorage`
  把一次工具 / 命令执行绑到对应项目，工具代码继续写 `runtime.projection`，拿到的是当前工作区那份。
- `index.js`：不再 `createRuntime(storageDomain)`；工具与 13 个命令注册统一经 `wrapTool` / `wrapCommand`
  先解析会话工作区并 `ensure`，之后 `rt.projection` / `rt.store` / `rt.guard` 都落在该项目上；
  `tools.guard` 改成按 `execution.agent.id` 现查工作区的函数。
- 旧布局迁移：打开项目时如果 `<root>/.myteam/` 没有 `.layout.json`，把旧的 `project.json` / `roles/*.json`
  **复制**进来（只复制、不删除），写 `.layout.json` 做 marker。

## 3. 证据

- 新增 `test/integration/project-runtimes.test.js`（2 条）：两个根各自写事件后，A 有团队 / B 为空；
  事件文件分别在各自的 `.myteam/events/`；守卫按会话工作区取投影（A 会话越界被拒，B 会话放行）。
- 真机（`dev` 沙盒，工作区 `C:\Users\Hanes\Documents\deepseek-harness\default-workspace`）：
  - 面板从 `6 名成员 / 4 个任务 / rev 58` 变为 `0 个团队 / 0 名成员 / 0 个任务 / rev 0`；
  - 工作区里出现 `.myteam/{project.json, roles/, .layout.json}`，`project.json` 是从旧根复制来的（zones 完整）；
  - 旧的 `storages/myteam_events` 仍在，但已经**不再被读取**——这证明切换真的生效，不是面板过滤。
- `npm test` 693 pass；`build-client --check` up to date；`check-project` 12 pass。

## 4. 没做完 / 没验的

- **Memory / Effect 回执仍在 profile 的 storageDomain**（`myteam_memory` / `myteam_effects`），还是跨工作区共享；
  它们不是事件，但要按工作区隔离得做成同样的按根代理。
- **旧事件没有迁移**：`storages/myteam_events` 里的历史（团队 / 任务）在新布局下看不到；要做迁移得先决定
  "旧事件属于哪个工作区"（旧事件里没有 projectId，默认工作区是唯一合理答案，但会误导别的项目）。
- **第二个工作区的真机正例还没点过**：单测已覆盖两个根；真机只验了默认工作区（旧数据不再出现）。
- 守卫在"会话未加载、工作区查不到"时返回放行（`undefined`），这是旧行为的边界；如果要求严格拒绝，
  要改成"没有项目上下文就拒绝所有成员写入"。
- `.dsh-myteam/`（旧布局）没有删除，也没有读取；用户说以后删。

## 5. 下一步

1. Memory / Effect 按根隔离（文件表 + 代理）；
2. 真机开第二个工作区，确认互不可见；
3. 决定旧事件迁移策略（不迁移 / 一次性导入默认工作区并写 marker）。
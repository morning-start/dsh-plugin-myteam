# 真机测试（手动 / agent 执行）

单测与集成测试都在 `test/unit` 与 `test/integration`，用 `npm test` 跑。这里放的是**只能在真宿主里验**的东西：
面板、会话、投递、守卫这些行为依赖宿主服务，替身给不了证据。

真机测试的判据只有一条：**跑出来的事件与界面状态**。没有落盘证据的步骤，写成"没验到"，不写成通过。

## 1. 起沙盒

```powershell
$env:DSH_HOME='E:\Workplace\AI\dsh-myteam\tmp\sandboxes\dev\home'
dsh --profile sb-dev --port 3101 --no-open
```

- 沙盒的模型配置在 profile 的 `cordis.patch.yml`（本机文件，不进仓库）。
- 首启后打开 `http://127.0.0.1:3101/?token=…`，工作区选「默认工作区」（沙盒里的 `default-workspace`）。
- 会话必须是 **MyTeam 团队**预设：其它预设没有 `myteam_*` 工具，`/myteam_*` 命令也不会注册。

## 2. 冷成员派活（当前的真机用例）

目标是证明：成员会话冷掉之后，派活会先换绑、再送达、成员真的开工并交卷。

1. 新建 MyTeam 会话（或复用已有团队），让队长 `myteam_create_team` + `myteam_appoint` 一个成员；
   **等它空闲**（开局回合结束、会话被卸载，通常 30–60 秒）。
2. 建一个任务：`myteam_task_create title=... acceptance=[...] zone=app`。
3. 派活：`myteam_task_assign taskId=... memberId=...`。
   期望返回里同时出现：
   - `工作单已送达成员会话`
   - `成员会话已换绑：session-…（generation 2）`
4. 等 30–90 秒，然后 `myteam_drain`：期望消费到 `command.reported`（`applied` 或被判 `rejected` 均可，但**必须有**）。
5. 面板「团队」页：成员详情 `世代 / 深度` 是 `gen 2 · d1`；若成员派了分身，成员数会涨。
6. 核对事件存储：

```powershell
node test/real-host/check-delivery.mjs tmp/sandboxes/dev/home/storages/myteam_events/events
```

退出码 0 才算这项通过；输出里的 `gen`、报告条数、`member.cloned` 条数就是证据。

## 3. 需要留的证据

- 工具返回原文（至少 `myteam_task_assign` 与 `myteam_drain` 两段）。
- `check-delivery.mjs` 的输出。
- 面板截图：成员详情的「世代 / 深度」；团队页成员数（有分身时）。
- 事件文件名与关键字段：`member.rebound` 的 `payload.sessionRef` / `previousSessionRef`。

证据写进当轮台账（`docs/caption/<slug>.md`）的 `- Evidence`，并把「没验到什么」写进 `- Outcome` 或未验清单。

## 4. 其它真机项（按需）

| 场景 | 怎么做 | 判据 |
|---|---|---|
| 写守卫拦越界 | 让成员在写集外 `write` | 工具返回 `OUT_OF_SCOPE_WRITE`，文件没落地 |
| 读守卫拦越界 | 聘任时给 `readZones`，让成员读集外文件 | 工具返回 `READ_OUT_OF_SCOPE` |
| 面板 / 命令绑定 | 打开「团队视图」，点成员详情 | 数据来自当前会话项目的事件日志，不显示别的项目的 |
| 子代理记录 | 成员详情「看子代理记录」 | 读到思考 / 工具调用 / 结果，不是一屏转义 JSON |

## 5. 不要做的事

- 不要用 `dsh web` 默认 profile 验插件行为：那里的会话可能没选 MyTeam 预设。
- 不要在仓库里开浏览器 profile（`--user-data-dir` 指到 `$env:TEMP`）；仓库里留 profile 会让 `depends:bare-name` 门禁失败。
- 不要拿 `tmp/` 里的截图当证据交进仓库——截图放 `docs/caption/`。
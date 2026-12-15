# Caption：初始化时间线（把 S0 与 S1 的尝试合成一条线）

- Task：S0（会话创建时的自动初始化）与 S1（首次执行时的兜底）现在各干各的、互不知情；
  把两次尝试记进同一条有界时间线，并在面板快照里给出来，让"到底谁试过、结果是什么"一眼可见。
- Criteria：
  1. 时间线是纯内存、有上限、按发生顺序；单测覆盖上限与顺序
  2. 面板快照带 `initLog`，条目含 stage / root / outcome / reason / at
  3. 真机：新建 myteam 会话（新目录）→ 快照里先出现 S0 `created`，首次执行后再出现 S1 `skipped`（已存在）
  4. 不写业务事件（生命周期是进程内事实）
- Gate：`npm test` + `dsh_project_check` + `dsh_plugin_check`；真机项另附沙盒证据
- Flow：A（改代码）
- Approved：2026-12-15 14:33 — 我上一轮说明"唯一剩下的是 S0/S1 日志合成一条时间线"，用户回「可以，继续」

## Plan

- [x] 1. `src/app/lifecycle-log.js` + S0/S1 两处记录 + 快照 `initLog` + 单测（check: 单测绿 + 真机时间线）→ entry 1

## 1. 初始化时间线

- **Saw**：
  - S0 与 S1 都会碰"项目初始化"，但两条路径各自结束、不留痕；
  - 排查时只能看计数（`S0:1, L2:0`）猜"是不是已经存在、所以没创建"；
  - 文档 §4 里这条是唯一剩下的"未开始"。
- **Decided**：
  - 只做**进程内**的有界时间线（最近 20 条），不写事件、不落文件（生命周期不是领域事实，10 §5 已明确）；
  - 每条记 `{stage, sessionId, root, outcome, reason, at}`：`outcome` 取 `created` / `skipped`；
  - 面板快照带 `initLog`（数组，最新的在后），人类排查时直接看。
- **Did**：
  - 新增 `src/app/lifecycle-log.js`（`createLifecycleLog({limit, now})`：`record` / `list`，有界、返回副本）；
  - `index.js`：`initLog` 与 `lifecycleCounts` 一起创建；S0 拿到 `ensureProjectInitialized` 的结果后记一条，
    S1 拿到 `ensureProjectOnce` 的结果后记一条（`skipped` 时 `reason` 是 `ALREADY_TRIED` 或 bootstrap 给的原因）；
  - 面板快照在 `lifecycle` 旁边多一个 `initLog` 数组。
- **Evidence**：
  - 单测：`node --test test/unit/lifecycle-log.test.js` → `pass 4 fail 0`（顺序 + 时钟注入 / 上限裁剪 / 返回副本 / 缺字段为 null）
  - 全链：`npm test` → `tests 842 / pass 842 / fail 0`
  - **真机**（沙盒 `test1`，新目录 `<TEMP>\myteam-init-check4`，新会话 `session-378d4031…`）：
    ```
    initLog:
      S0 created - <TEMP>\myteam-init-check4
      S1 skipped ALREADY_INITIALIZED <TEMP>\myteam-init-check4
    lifecycle: {"L0":1,"L1":1,"L2":0,"S0":1,"S1":1}
    ```
    —— 一条线上能读出"S0 建了、S1 到的时候已经存在"，这正是之前只能靠 `S0:1, L2:0` 猜的东西。
- **Outcome: done**（两条初始化路径现在有同一条时间线；不写事件、不落盘，进程内可见）
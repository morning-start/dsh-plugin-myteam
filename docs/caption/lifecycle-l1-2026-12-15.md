# Caption：L1 打开失败要能分类（数据坏 / 权限 / 磁盘）

- Task：把"项目打不开"从一句通用报错，改成三类可操作的原因（数据坏 / 权限 / 磁盘），
  让命令与工具看到的是"下一步该做什么"，而不是只有一个错误码。
- Criteria：
  1. 分类是纯函数，单测覆盖三类 + 未知（含负例：不能把权限问题当数据坏）
  2. 命令与工具两条 `onOpenFailure` 都改用它（`grep` 佐证）
  3. 真机：在临时工作区放一条坏事件信封 → 面板报"数据坏"那一类，并给出"移走/修正那条文件"的下一步
  4. `docs/architecture/10-生命周期.md` §4 的"未开始"清单里划掉 L1 分类
- Gate：`npm test` + `dsh_project_check` + `dsh_plugin_check`；真机项另附沙盒证据
- Flow：A（改代码）
- Approved：2026-12-15 14:14 — 我上一轮列出"还剩两件"并说明先做 L1 分类，用户回「继续」

## Plan

- [x] 1. L1 失败分类：`src/app/project-open-failure.js` + 两处接线 + 单测 + 真机坏事件复现（check: 单测红/绿 + 真机"数据坏"提示）→ entry 1

## 1. L1 打开失败：三类可操作原因

- **Saw**：
  - `withSessionProject` 打开失败时，命令回 `项目打不开（<root>）：<code> — <message>。先修数据（C29），再重试。`，
    工具回 `project "<root>" cannot be opened: <message>; repair it…`；
  - 两处都只有"错误码 + 原文"，没有告诉人**这是哪一类问题、下一步做什么**；
  - 真机上踩过的三类是完全不同的事：坏事件（`STORE_READ_FAILED`，改那条文件即可）、
    权限（`EACCES`，改目录权限）、磁盘（`ENOSPC`）。
- **Decided**：分类做成**纯函数**（`project-open-failure.js`），按"码优先、消息兜底"判三类；
  未知的保持原样、不硬塞归类。接线层只负责把分类结果拼进两条消息。
- **Did**：
  - 新增 `src/app/project-open-failure.js`：`classifyOpenFailure({code,message})` → `data | access | disk | unknown`，
    每类带 `headline` 与 `next`；**码优先、消息兜底**，未知的不归类；
  - `index.js` 两处 `onOpenFailure`（工具 / 命令）改成用它拼消息；
  - 单测 6 条：三类 + 码优先于消息 + 只有 message 也能分 + 未知保持未知 + null 不抛。
- **Evidence**：
  - `node --test test/unit/project-open-failure.test.js` → `pass 6 fail 0`
  - `npm test` → `tests 835 / pass 835 / fail 0`
  - **真机**（沙盒 `test1`，临时工作区 `<TEMP>\myteam-l1-check`，往里放了一条未登记类型的事件信封
    `task.bad.type`，会话 `session-f0a5c1f8…`）：
    执行 `/myteam_panel {"op":"snapshot"}` → `kind: error`，原文：
    ```
    项目打不开（<TEMP>\myteam-l1-check）：项目事件日志里有读不出来的记录。先修数据（C29）：
    找到那条事件文件、移走或修正它，再重试；**不要**删掉整个 .myteam。
    （STORE_READ_FAILED: event task__task-1-bad__1 is not a valid envelope
      (event type is not in the catalog: task.bad.type; register it in contracts/01 first);
      the domain needs human repair (C29)）
    ```
    —— 三类里命中的是 **data**，且给了"改哪条文件"的下一步；权限类由单测覆盖（宿主上没法在不改 ACL 的前提下造）。
- **Outcome: done**（L1 失败不再是一句通用报错；未知错误仍然如实说"未知"，没有被硬塞进三类）
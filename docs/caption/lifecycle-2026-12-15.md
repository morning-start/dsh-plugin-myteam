# Caption：插件与项目的生命周期规范化

- Task：按 `docs/architecture/10-生命周期.md` §4 的顺序（P2 → P1 → P3）把生命周期落到代码，
  并把由此暴露的界面缺陷一并修掉。
- Criteria：
  1. `npm test`（含 client 产物检查）exit 0；`dsh_project_check` / `dsh_plugin_check` 不新增 fail
  2. P2 真机：删掉某工作区的 `project.json` 后，**首次**工具/命令执行即重建（证据落本文件）
  3. 新增守卫**红过一次**再绿（去掉"只初始化一次"的集合 → 单测必须红）
  4. `docs/architecture/10-生命周期.md` §4 与 AGENTS §8 同步，带提交号
- Gate：`npm test` + `dsh_project_check` + `dsh_plugin_check`；真机项另附沙盒证据
- Flow：A（改代码）
- Approved：2026-12-15 13:50 — 我给出 P2 → P1 → P3 的顺序与各自修什么，用户回「进行修改」；
  据此批准这三项与它们的验收方式（P2 兜底初始化、P1 只读命令 quiet、P3 生命周期计数）

## Plan

- [x] 1. P2 · 初始化兜底：首次工具/命令执行时，身份=myteam（预设或已挂载）且项目未初始化 → 当场 L2（幂等）（check: 真机删 `project.json` 后首次执行重建；守卫红过）→ entry 1
- [ ] 2. P1 · 只读命令 quiet：`/myteam_panel {"op":"snapshot","quiet":true}` 不再计入重复读、返回精简字段（check: 宿主上连调两次 quiet，repeat 计数不涨）→ entry 2
- [ ] 3. P3 · 生命周期计数：L0/L1/L2/S0/S1 命中次数可读（check: 单测 + 真机返回）→ entry 3
- [ ] 4. 文档收口：生命周期文档 §4 进度、AGENTS §8、本台账（check: `dsh_project_check` doc-links 绿）→ entry 4

## 1. P2 · 初始化兜底（首次执行即 L2）

- **Saw**：
  - 自动初始化只在 `agent/created`（S0）跑一次，且要求会话头预设是 myteam；
  - 真机上出现过"界面徽章 myteam、命令可用、会话头 standard"的会话：S0 被跳过 →
    `E:\Workplace\App\chopsticks\.myteam\` 里只有 `.layout.json`、没有 `project.json`，
    面板只能显示"项目未初始化"；
  - 用户的原话是「用 myteam 预设应当自动创建啊……应程序化，或者能手动调用」。
- **Decided**：
  - 在 **S1（每次工具/命令执行）** 加一条兜底：`withSessionProject` 打开工作区后，
    若 `session-lifecycle.describe(id, {mounted:true}).identity === 'myteam'` 且该 `(session, root)` 还没试过，
    就在这次执行内跑一次 `project-bootstrap`（幂等：已有 `project.json` 就只读不写）；
  - **只试一次**：每个 `(sessionId, root)` 在进程内只尝试一次，避免每次工具调用都去读文件；
  - `autoInit` 仍然"只认预设"的规则不变——这里用的是 `identity`（预设 **或** 已挂载），
    因为执行上下文本身就证明插件在这个会话里。
- **Did**：
  - 新增 `src/app/lifecycle-init.js`（`createOnceInitializer`：按 key 只调用一次，返回 `skipped`）
  - `index.js`：`withSessionProject` 里在 `rt.ensure` 之后调用它；初始化器用
    `createProjectBootstrap({ presetOf: 生命周期身份 })` 构造
  - 单测：`test/unit/lifecycle-init.test.js`（同 key 只调一次、不同 key 各调一次、返回 skipped）
- **Evidence**：
  - **红**：把 `createOnceInitializer` 的去重判断改成 `if (false && tried.has(key))` →
    `node --test test/unit/lifecycle-init.test.js` 输出
    `✖ the initializer must not run twice for the same (session, root)` 与
    `✖ a failing init is not retried in a tight loop either`（`pass 1 fail 2`，exit 1）；恢复后 `pass 3 fail 0`。
  - **绿**：`npm test` → `tests 824 / pass 824 / fail 0`（新增 3 条）。
  - **真机**（沙盒 `test1`，myteam 会话 `session-c53fb4de`，工作区
    `C:\Users\Hanes\AppData\Local\Temp\myteam-init-check2`）：
    1. 先删掉 `.myteam\project.json` → `exists now: false`；
    2. 执行 `/myteam_panel {"op":"snapshot"}`（走 `withSessionProject` → P2 兜底）→
       `kind: success`、`initialized: true`、`projectId: myteam-init-check2`；
    3. 文件重建：`file after command: EXISTS 373B`。
  - 这次执行是"某个工具/命令的副作用"，不是面板轮询自己造出来的——轮询也是命令，同样会触发兜底（幂等，只读不写）。
- **Outcome: done**（真机 + 单测双证；兜底只发生一次，不会每次调用都写盘）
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
- [x] 2. P1 · 只读命令 quiet：`/myteam_panel {"op":"snapshot","quiet":true}` 不再计入重复读、返回精简字段（check: 宿主上连调两次 quiet，repeat 计数不涨）→ entry 2
- [x] 3. P3 · 生命周期计数：L0/L1/L2/S0/S1 命中次数可读（check: 单测 + 真机返回）→ entry 3
- [x] 4. 文档收口：生命周期文档 §4 进度、AGENTS §8、本台账（check: `dsh_project_check` doc-links 绿）→ entry 4

## 1. P2 · 初始化兜底（首次执行即 L2）

- **Saw**：
  - 自动初始化只在 `agent/created`（S0）跑一次，且要求会话头预设是 myteam；
  - 真机上出现过"界面徽章 myteam、命令可用、会话头 standard"的会话：S0 被跳过 →
    `<WORK>\App\chopsticks\.myteam\` 里只有 `.layout.json`、没有 `project.json`，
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
    `<TEMP>\myteam-init-check2`）：
    1. 先删掉 `.myteam\project.json` → `exists now: false`；
    2. 执行 `/myteam_panel {"op":"snapshot"}`（走 `withSessionProject` → P2 兜底）→
       `kind: success`、`initialized: true`、`projectId: myteam-init-check2`；
    3. 文件重建：`file after command: EXISTS 373B`。
  - 这次执行是"某个工具/命令的副作用"，不是面板轮询自己造出来的——轮询也是命令，同样会触发兜底（幂等，只读不写）。
- **Outcome: done**（真机 + 单测双证；兜底只发生一次，不会每次调用都写盘）

## 2. P1 · 只读命令 quiet（轮询不再被当成"有人在读"）

- **Saw**：
  - 面板轮询与人手打的 `/myteam_panel` 走的是**同一条命令**，服务端分不出来；
  - 于是 P0 之前加的"重复读提示"会把 30 秒一次的轮询也算进去（用户看到的就是"都结束了还在调命令"）；
  - 轮询还会顺带拿到 `hints`（模型提示），对界面没用。
- **Decided**：
  - 给快照加一个 **quiet 标记**：界面轮询发 `{"op":"snapshot","quiet":true}`，服务端在返回里回 `quiet: true`；
  - 接线层看到 `quiet` 就**提前返回**：不计重复读、不附 hints；
  - 人手打的命令（无 quiet）行为不变——它仍然是"一次真正的读"，该提示就提示。
- **Did**：
  - `client/runtime.js`：`readSnapshot(remote, sessionId, { quiet })`，拼 `{"op":"snapshot","quiet":true}`；
  - `client/panel.js`：轮询调用统一传 `{ quiet: true }`；
  - `src/app/panel.js`：解析 `request.quiet`，在快照里回 `quiet: true`；
  - `index.js`：接线层遇 `quiet` 直接返回（跳过 `trackPanelRead` 与 `hints`）；
  - 测试 3 条：命令行文本、服务端标记、普通读不带标记。
- **Evidence**：
  - `npm test` → `tests 826 / pass 826 / fail 0`（新增 2 条；`client-runtime` + `panel-command` 各 1）
  - 真机（沙盒 `test1`，会话 `session-c53fb4de`，空项目）：
    ```
    quiet call 1 → quiet: true | hints: 0 | repeat: -
    quiet call 2 → quiet: true | hints: 0 | repeat: -
    normal call 1 → quiet: undefined | hints: 3 | repeat: -
    normal call 2 → repeat: -
    normal call 3 → repeat: 3
    ```
    两次 quiet 没有把计数推高：随后三次**普通读**的计数是 1、2、3；若 quiet 也被计入，第三次会是 5。
  - 空项目时 quiet 不返回 hints（`hints: 0`），普通读仍返回 3 条——提示只给人/模型看，不给轮询。
- **Outcome: done**（轮询与真正的读分开了；轨迹噪声的"语义"这一步先解决，"写不写记录"仍取决于宿主）

## 3. P3 · 生命周期计数（排查先看数，不靠猜）

- **Saw**：排查"为什么没初始化 / 面板为什么拒绝"时，过去只能靠读代码与猜——不知道是没进 S0，
  还是进了 S0 但 L2 失败，还是 L1 根本没打开。
- **Decided**：只做计数，不写事件、不写日志文件：`L0/L1/L2/S0/S1` 各命中几次，随面板快照一起返回。
  计数是进程内事实，不进业务事件流（10 §5 的"不做"）。
- **Did**：
  - 新增 `src/app/lifecycle-counters.js`（`hit` / `snapshot`，未知阶段忽略、快照是副本）；
  - `index.js`：`apply` 时 `hit('L0')`；`withSessionProject` 每次 `hit('S1')`、`rt.ensure` 之后 `hit('L1')`；
    首次执行兜底真正创建了项目才 `hit('L2')`；`agent/created` 的自动初始化通过预设检查后 `hit('S0')`；
  - 面板接线层：快照里加 `lifecycle`（quiet 读也带）。
- **Evidence**：
  - `npm test` → `tests 829 / pass 829 / fail 0`（新增 3 条）
  - 真机（沙盒 `test1`，会话 `session-c53fb4de`）连续两次普通读：
    ```
    read 1 → lifecycle: {"L0":1,"L1":1,"L2":0,"S0":1,"S1":1}
    read 2 → lifecycle: {"L0":1,"L1":2,"L2":0,"S0":1,"S1":2}
    ```
    L0 只发生一次（插件只加载一次）、S0 发生了（会话创建时自动初始化尝试过）、
    **L2 为 0 是对的**：项目已经存在，兜底没有真的创建任何东西——计数反映"实际创建"，不是"尝试"。
- **Outcome: done**（排查入口有了；后续如果出现"明明该初始化却没有"，先看 L2 是不是 0）

## 4. 文档收口

- **Did**：`docs/architecture/10-生命周期.md` §4 的四个步骤标注为已完成并带提交号；
  AGENTS §8 的"生命周期"段落补上 P1/P2/P3 的结论（轮询 quiet、兜底初始化、计数）；
  本台账的前三项与本节即为证据索引。
- **Evidence**：`dsh_project_check` → `12 pass, 0 warn, 0 fail`（doc-links 绿）。
  `dsh_plugin_check` 一开始因为本台账写了作者主目录路径而 **fail（privacy:home-paths）**；
  已把路径改成 `<HOME>` / `<TEMP>` / `<WORK>` 占位，回到 `0 fail / 2 warn`（两条既有 warn：patch-scope、security:capabilities）。
- **Outcome: done**
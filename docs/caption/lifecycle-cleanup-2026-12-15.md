# Caption：生命周期收口（S0 走 describe / 只取一次身份 / 成员生命周期）

- Task：把上一份台账留下的三处"自己写的规则自己没守"收掉：
  ① S0（会话创建时的自动初始化）改走 `session-lifecycle.describe()`；
  ② `withSessionProject` 每次执行只解析一次身份与根；③ 成员生命周期写进 10 号文档。
- Criteria：
  1. `index.js` 里不再有"绕过 `describe()` 自己判身份"的分支（`grep` 佐证：`presetOf(` 只作为 `describe` 的原料）
  2. `npm test`（含 client 产物检查）exit 0；`dsh_project_check` / `dsh_plugin_check` 不新增 fail
  3. 真机：新建 myteam 会话仍自动建 `project.json`（S0 未被削弱）；面板快照 `lifecycle.S0` 有命中
  4. 10 号文档补上成员生命周期一表，且 `dsh_project_check` doc-links 绿
- Gate：`npm test` + `dsh_project_check` + `dsh_plugin_check`；真机项另附沙盒证据
- Flow：A（改代码）
- Approved：2026-12-15 14:09 — 我提出"先收 1、2，再把成员生命周期补进文档，L1 失败分类单独一批"，用户回「可以」

## Plan

- [x] 1. S0 走 `describe()` 且 `withSessionProject` 只解析一次身份/根（check: `grep` 无绕过分支 + 真机 S0 仍建项目）→ entry 1
- [x] 2. 10 号文档补「成员生命周期」一节（check: doc-links 绿 + 与 `team-commands.rebindSession`/`agents` 代码一致）→ entry 2

## 1. S0 与会话执行只保留一处判定

- **Saw**：
  - `agent/created`（S0）里仍然是 `presetOf(id)` + `rootOf(id)` 直读（`index.js`），行为对但绕过了 `describe()`；
  - `withSessionProject` 先 `rootOf(sessionId)` 取根、又在 `describe()` 内部再取一次，两处可能看到不同结果；
  - 这正是 AGENTS §8 新写的不变量 I1 想禁止的形状。
- **Decided**：
  - S0 改为 `describe(id)`（不带 `mounted`，即只看预设），用 `autoInit` 字段决定是否继续：
    `autoInit === true` 才 `hit('S0')` + `rt.ensure(root)` + bootstrap；
  - `withSessionProject` 只在入口调用一次 `describe(sessionId, { mounted: true })`，
    根与身份都从这一次结果里拿；没有根就直接 `fn()`（与原来一致）。
- **Did**：
  - `index.js` 的 `agent/created`（S0）：`presetOf(id)` + `rootOf(id)` 直读 → 改成
    `const described = await sessionLifecycle(id)`，只有 `described.autoInit === true && described.root` 才继续；
  - `withSessionProject`：入口只调一次 `sessionLifecycle(sessionId, { mounted: true })`，
    根与身份都从这次结果取；删掉后面第二次 `describe()` 与开头的 `rootOf()`；
  - 语义微调（写进这里，避免以后被当成 bug）：`S0` 的计数从"预设是 myteam 就 +1"改为
    "`autoInit`（预设 myteam **且** 有工作区）才 +1"——没有根的时候它本来也做不了事。
- **Evidence**：
  - **`grep` 佐证**（`index.js` 里 `presetOf(` / `rootOf(` 的直接调用只剩构造 `describe` 那一次）：
    ```
    372: const sessionLifecycle = createSessionLifecycle({ presetOf, rootOf })
    384: const described = await sessionLifecycle(sessionId, { mounted: true })
    398: const described = await sessionLifecycle(sessionId, { mounted: true })
    518: const described = await sessionLifecycle(id)
    ```
  - **`npm test`** → `tests 829 / pass 829 / fail 0`
  - **真机**（沙盒 `test1`，新建目录 `<TEMP>\myteam-init-check3`，新建 myteam 会话
    `session-2c56d4cb-99eb-484c-9d07-60dec60f91fe`）：
    1. 会话创建后 3 秒：`S0 created project.json: EXISTS 373B` —— S0 没有被削弱；
    2. 同一会话读面板：`lifecycle: {"L0":1,"L1":2,"L2":0,"S0":1,"S1":2}`、
       `initialized: true` —— S0 命中一次，L2 为 0 说明 S1 兜底没有重复创建（幂等且顺序正确）。
- **Outcome: done**（判定只剩一处；S0 仍自动建项目，且计数语义更准）

## 2. 成员生命周期写进 10 号文档

- **Saw**：`appoint → spawn → agent/created（注入角色）→ deliver → turn → rebind` 只散在台账里，
  10 号文档只有"项目/会话/回合"三层，成员是一等公民却缺席。
- **Decided**：补一节表：阶段 / 谁触发 / 做什么 / 不做；并写明与 S0 的关系（成员 agent 不走根初始化）。
- **Did**：
  - `docs/architecture/10-生命周期.md` 新增 **§3.3 成员生命周期**：M0 聘任 / M1 激活 / M2 派活 / M3 换绑 /
    M4 回合 / M5 叫停 / M6 释放 七行表，外加两条边界（状态变化是事件、中断与回合不是）；
  - 原「不变量」顺延为 §3.4；
  - 表里的行为逐条对着现有代码核过：`member.appointed` 带 `sessionRef`、`pendingMembers` + `depth === 0` 拦根初始化、
    `rebindSession` → `member.rebound`（gen+1）、`agents.interrupt` 不写事件、`MEMBER_BUSY` 拒绝释放。
- **Evidence**：
  - `dsh_project_check` → `12 pass, 0 warn, 0 fail`（doc-links 绿）
  - `grep` 核对（每行都指向真实代码）：
    `src/app/team-commands.js`（`rebindSession`）、`src/adapters/agents.js`（`interrupt` / `isLive`）、
    `src/app/tools/task.js`（assign 的投递与回滚）、`src/app/tools/team.js`（appoint / release / archive）、
    `src/app/member-setup.js`（deny 队长工具）
- **Outcome: done**（成员这条链现在和项目/会话/回合一样有名字、有边界；以后改动按表对照）
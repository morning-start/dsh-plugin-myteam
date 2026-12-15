# Caption：S2/S3 守门（插件只允许订阅哪些宿主事件）

- Task：把"回合结束 / 会话关闭什么都不做"从文档约定变成可检查的规则：插件的宿主事件订阅只允许
  `agent/created`，`turn/start`、`turn/end`、`session/closed` 一律不许挂。
- Criteria：
  1. 新守卫能抓到"有人真的挂了 `turn/end`"——红过一次
  2. `npm test` exit 0；`dsh_project_check` / `dsh_plugin_check` 不新增 fail
  3. `docs/architecture/10-生命周期.md` §4 的"未开始"清单同步（S2/S3 守门完成）
- Gate：`npm test` + `dsh_project_check` + `dsh_plugin_check`
- Flow：A（改代码）
- Approved：2026-12-15 14:18 — 我上一轮说"还剩两件：L1 分类、S2/S3 守门"，用户回「继续」；
  L1 已在本轮前一段完成，这一段做守门

## Plan

- [x] 1. S2/S3 守门：`test/unit/lifecycle-subscriptions.test.js`（扫描 `ctx.on(...)` 订阅 + 允许清单）（check: 红/绿各一次）→ entry 1

## 1. 订阅允许清单

- **Saw**：
  - 文档说 S2（回合结束）/ S3（会话关闭）"什么都不做"，但代码里没有任何东西阻止将来在这里挂监听；
  - 现在插件只订阅了 `agent/created`（成员角色注入、项目初始化），这是一条**刻意**很窄的口子，
    值得钉住——否则下一个人加一个 `ctx.on('turn/end')` 顺手写事件，生命周期又散回原样。
- **Decided**：用测试而不是注释：扫描 `index.js` 里所有 `ctx.on('…')` 的名字，必须落在允许清单
  `{agent/created}` 内；另外单独断言禁止名单 `turn/start|turn/end|session/closed|session/end`。
  扫描函数自己也要有负例（喂一段坏代码必须被识别），否则守卫可能只是"永远绿"。
- **Did**：新增 `test/unit/lifecycle-subscriptions.test.js`（3 条：允许清单、禁止名单、扫描器负例）。
- **Evidence**：
  - **红**：在 `index.js` 里临时加 `ctx.on('turn/end', () => {})` →
    `node --test test/unit/lifecycle-subscriptions.test.js` → `pass 1 fail 2`：
    `unexpected host subscription(s): turn/end`、`S2/S3 must stay "do nothing", but found: turn/end`；
    恢复（`git checkout -- index.js`）后 `pass 3 fail 0`。
  - **绿**：`npm test` → `tests 838 / pass 838 / fail 0`（新增 3 条）。
- **Outcome: done**（S2/S3 现在有代码层面的守门，不再只是文档里的一句话）
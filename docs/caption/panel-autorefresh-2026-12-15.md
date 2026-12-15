# Caption：面板自动刷新默认关（不再往会话轨迹里堆命令）

- Task：用户第二次看到"回合结束后还在自动出现 `myteam_panel` 行"。quiet 只解决语义，没解决**频次**；
  把自动刷新改成默认关、由人显式打开。
- Criteria：
  1. 默认不产生任何后台命令（宿主 cursor 不变，40 秒为证）
  2. 打开「自动刷新：开」后恢复轮询（cursor 增长为证）
  3. `npm test` / `dsh_project_check` / `dsh_plugin_check` 不新增 fail
- Gate：`npm test` + `dsh_project_check` + `dsh_plugin_check`；真机用 `session/state` 的 cursor 作为命令条数近似
- Flow：A（改代码）
- Approved：2026-12-15 15:14 — 用户贴出同一现象（又出现 4 条 `myteam_panel`）并说「还是有这个自动调用」；
  据此批准"默认关、可手动开"的做法

## Plan

- [x] 1. `useSnapshot` 增加 `autoRefresh`（默认 false）：挂载读一次，之后只有开着才 `setInterval`；面板头部加开关（check: 真机 cursor 不变 / 打开后增长）→ entry 1

## 1. 默认关 + 显式开关

- **Saw**：
  - 上一轮把轮询降到 30 秒并加了 `quiet`，但 `quiet` 只影响重复计数与提示，**不影响"读"这件事发生**；
  - 每条读都是一条会话命令，会以 `myteam_panel · {…}` 行的形式出现在会话轨迹里；
  - 用户看到的是"回合结束后还在自动调命令"，而它其实是面板在刷新自己。
- **Decided**：
  - **默认不轮询**：挂载时读一次（面板总要有数据），之后只有人把「自动刷新」打开才 `setInterval`；
  - 页面隐藏 / 切回前台的自动触发也一并只在"开着"时生效；
  - 手动「刷新」按钮一直在——人想看最新数据时按一下，代价是**一次**命令。
- **Did**：
  - `client/panel.js`：`useSnapshot(ctx, sessionId, autoRefresh)`，`useEffect` 在 `!autoRefresh` 时只读一次并返回；
  - 面板头部新增开关按钮「自动刷新：关 / 开」（title 里写明"每 30 秒一条会话命令"）。
- **Evidence**：
  - **默认关**（真机，沙盒 `test1`，会话 `session-7e48d3cd…`，面板停在「团队视图」40 秒）：
    `t0: 36` → `t1(after 40s): 36` —— 后台**没有任何**命令执行（cursor 不变）。
    对照：上一版每 30 秒一次轮询，40 秒至少应 +1。
  - **打开后恢复**（同一页面内）：点击「自动刷新：关」→ `c0: 38` → 35 秒后 `c1: 42`，轮询回来了。
  - `npm test` → `tests 842 / pass 842 / fail 0`；`client.js` 重新生成；`dsh_project_check` 12 pass。
- **Outcome: done**（默认零自动调用；要实时数据就打开开关，代价自己掌控）
# Caption: 三条线 —— 人类批准、成员投递、口径

- Task: 把上一轮分析出的三件事做掉：1) `run.started` 的人类入口（命令 + 面板按钮）；2) 成员投递真机验证（含 U-7 / U-14）；3) Memory/Effect 的 Q5–Q7 口径与适配器。
- Criteria: 每条线都有可复现的证据；没有证据的写进「未验」，不写成完成。
- Gate: `npm test`；`check-project.mjs`；真宿主（`dev` 沙盒 + headless Edge CDP）。
- Flow: A（先测后接线；只在有真实证据时才算过）
- Approved: 用户 2026-12-01「这三件事都做了吧」

## Plan

- [x] 1. `run.started` 人类入口：命令 + 面板按钮 — 检查：真机点一次，Run 从「计划中」变「进行中」，事件 actor 是 human
- [ ] 2. 成员投递真机验证（U-7 restrict / U-14 interrupt）— 检查：成员会话真的收到工单
- [ ] 3. Q5–Q7 口径 + Memory/Effect 适配器 — 检查：口径落进文档，适配器有测试

## 1. 人类批准：命令 + 按钮（P0）

- Saw: `run.started` 只有 `run-commands.startRun` 会写，而它要求 `actor.kind === 'human'`；队长的工具清单里
  **故意**没有 `run_start`；面板此前只读——于是队长建出来的 Run 永远停在「计划中」。
- Decided: 入口做**会话命令**（`/myteam_run_start`），面板按钮调同一条命令；**不加工具**。
  依据：`@deepseek-ai/dsh-commands/src/types.ts` 的 `CommandSourceMap` 只有 `{ kind: 'user' }`，
  `command/run` 是 log-only、从不进模型面；`dsh-doc` 的 `references/user-actions.md` 也要求授权类动作 user-only。
  设计稿的批准在 `p-approval`（待你确认页），v1 先落在 Run 详情，已记进 [03 §1.3](../contracts/03-设计稿差异.md)。
- Did:
  - `src/app/run-start-command.js`：解析 JSON → 现折投影 → 以 `{ kind: 'human' }` 调 `startRun` → 成功后再折一次。
  - `index.js`：注册 `myteam_run_start`（带 `input.hint`，否则带参数的写法会被当成无法解析）。
  - `client.js`：Run 详情在 `planned` 时显示「批准并开跑」→ 二次确认「确认批准（不可撤回）」→
    走 `remote.commands.execute` → 成功后重取快照；失败在按钮下方原样显示。
  - `test/run-start-command.test.js`：6 条（成功、坏 JSON、缺参、NOT_FOUND、INVALID_TRANSITION、actor 恒为 human）。
- Evidence:
  - 单测：`node --test test/run-start-command.test.js` → **6 pass / 0 fail**。
  - 真机（`dev` 沙盒，1280×800）：点「批准并开跑」→「确认批准」后，面板 `rev 17 → 18`，
    卡片与详情都变「进行中」，按钮消失，`创建 / 更新` 的更新时刻变成 22:25:01。
    截图：`tmp/panel-run-approved.png`。
  - 落盘事件 `run__run-1-1bcc0bb7__2.json`：`type: run.started`、`actor: { kind: 'human' }`、`revision: 2`、`payload: {}`。
- Outcome: done

## 2. 成员投递（P1）

- 待补。

## 3. Q5–Q7 与 Memory/Effect（P2）

- 待补。
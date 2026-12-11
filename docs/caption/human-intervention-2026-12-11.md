# Caption：人类的干预面（设计 03 批次表）

- Task：按 `docs/design/03-修复方案.md` §二的批次表，把「人能不能收口、叫停、看懂为什么没动」做出来
- Criteria：
  1. `npm test` 串上新的 `check:human` 后仍 exit 0（含 778 条测试 + client 产物检查）
  2. Batch 1/2/3 各自在**沙盒真机**通过它们的 Given/When/Then（证据落本文件）
  3. 每个新守卫都**红过一次**再绿（记录命令与输出）
  4. `docs/design/03` 的进度表四态更新，且"完成"带提交号
- Gate：`npm test` + `dsh_project_check` + `dsh_plugin_check`（真机项另附沙盒证据）
- Flow：A（改代码）
- Approved：2026-12-11 22:37 — 设计 03 交付后，用户下达「继续处理」并启动 caption 循环；据此批准 §二 的批次表（0–5）

## Plan

- [x] 1. Batch 0 · 人面清单闸门：`scripts/human-surface.mjs` + 白名单 + 棘轮 + 命令文件接线对账；接进 `npm test`（check: 红/绿各一次）→ entry 1
- [ ] 2. Batch 1 · 人收口 / 取消 Run：`/myteam_run_close`、`/myteam_run_cancel` + Run 详情按钮（check: 真机 `run-1-45dc8159` 收口成功且 `actor.kind==='human'`）
- [ ] 3. Batch 2 · 人停止成员：`/myteam_member_stop` + 成员卡按钮（check: 真机 `turn/end` 为 `aborted/user`）
- [ ] 4. Batch 3 · `task.dispatch_failed` 事件（契约 01 → 类型表 → reducer → 工具）（check: 真机失败后事件出现、任务仍 `planned`） | deps: 1
- [ ] 5. Batch 4 · 面板显示失败原因 + 「重新派活」指令（check: 真机任务卡出现原因；指令带原 memberId） | deps: 4
- [ ] 6. Batch 5 · 文档收口：台账 / AGENTS / 设计 03 进度表（check: `dsh_project_check` doc-links 绿） | deps: 2,3,5

## 1. Batch 0：让"写了但没接上"当场变红

- **Saw**：`docs/design/03` 说 Batch 0 是闸门，但仓库当时的"闸"只有 `npm test`（778 条）与两条 checker；
  面板是"只读 + 出指令"的，客户端引用 `myteam_*` 却没有任何检查证明这个名字真的注册过。
  AGENTS §6 记过一次同类事故（`import-boundary` 缺键，规则静默放过）。
- **Decided**：闸门做成四件套而不是"再加一条单测"——扫描器（client 引用 ↔ 命令/工具表）、
  白名单（keep 与 todo 分开，keep 必须写 `keepWhy`）、棘轮（`maxTodo` 只降，todo 里每条必须真被引用）、
  接线对账（每个 `src/app/*-command.js` 必须被 `index.js` 动态 import）。接进 `npm test` 链尾，这样
  "只跑 `npm test`"也能挡住假完成。
- **Did**：
  - 新增 `scripts/human-surface.mjs` 与 `scripts/human-surface.allow.json`
  - `package.json`：`test` 链尾加 `node scripts/human-surface.mjs`，并暴露 `check:human`
  - 第一次跑就抓到 3 个"疑似未注册"：`myteam_events / myteam_memory / myteam_effects`——
    查 `client/views/settings.js:68-70` 确认是**宿主 storageDomain 名**（设置页展示），不是命令；
    按设计进 `keep` 并各写一句 `keepWhy`（顺带加了一条"keep 必须解释"的检查）
- **Evidence**：
  - 绿：`node scripts/human-surface.mjs --verbose` →
    `人面清单对账通过：客户端 30 个名字全部落在 13 条命令 / 38 个工具上（todo 0/0，命令文件 9 个都已接线）`，exit 0
  - 红 1（假名字）：往 `client/views/audit.js` 末尾注入 `myteam_fake_command` →
    `- 客户端的 1 个 myteam_* 名字既没注册、也不在白名单里： myteam_fake_command ← client/views/audit.js:110`，exit 1；还原后 exit 0
  - 红 2（没接线）：用 `tmp/mutate-index.mjs remove` 删掉 `import('./src/app/run-start-command.js')` →
    `- src/app/run-start-command.js 没有被 index.js 动态 import（'./src/app/run-start-command.js'）——写了但永远不会被触发`，exit 1；restore 后 exit 0
  - 全链：`npm test` → `pass 778 fail 0` + `client.js is up to date` + 闸门通过，exit 0
- **Outcome: done**
# Caption: 记忆与副作用回执按工作区隔离

- Task: 把上一轮明确留下的遗留项收掉——MemoryBank / MemoryEntry 与 Effect 回执从"profile 里一份"
  改成"每个工作区一份"，落在 `<root>/.myteam/{memory,effects}`。
- Criteria: 两个工作区的记忆库与回执互不可见（各自 `listBanks()` 只看到自己的）；同一个 requestKey
  在两个工作区互不冲突、在同一个工作区内仍保持"同 hash 重复 / 不同 hash 冲突"的既有语义；
  `AGENTS.md` 的遗留说明同步；三门禁 exit 0。
- Gate: `npm test` && `node scripts/build-client.mjs --check` && `node <dsh-plugin-creator>/scripts/check-project.mjs <绝对路径>`
- Flow: 改代码（changing code）
- Approved: 2026-12-06，用户「继续」；该项在上一份台账 §6「收口」里已列为第一优先遗留

## 起点

`index.js` 在 `apply` 时 `openMemoryStore(ctx.storageDomain)` / `openEffectReceipts(ctx.storageDomain)` 各开一个
profile 级域（全进程一份），与已经按工作区隔离的事件日志不一致：两个工作区看到同一批记忆库与回执。

## Plan

- [x] 1. `memory-store.js` / `effect-receipts.js` 各加一个"按目录打开"的入口（复用 `file-table.js`）— 见 §1
- [x] 2. `index.js` 按根懒加载这两份存储，并在 `withSessionProject` 里随项目一起打开 — 见 §2
- [x] 3. 工具与面板拿到的是"当前工作区"那一份（不再闭包固定一份）— 见 §2
- [x] 4. 新增跨工作区隔离测试（记忆库 / 回执各一条）— 见 §3
- [x] 5. 三门禁 + 文档收口（AGENTS 遗留项）— 见 §4

## Dispatch

| item | owner | paths | 结果 |
|---|---|---|---|
| — | — | — | 单文件改动为主，不拆 |
## 1. 按目录打开的两个入口

- Saw: `openMemoryStore(storageDomain)` / `openEffectReceipts(storageDomain)` 只认宿主的 `storageDomain`，
  没有"给我一个目录"的入口；而 `file-table.js` 已经能当 KV 表用。
- Did:
  - `memory-store.js` 加 `openFileMemoryStore(dir)`：`banks` / `entries` 两张表落在 `<dir>/banks`、`<dir>/entries`；
  - `effect-receipts.js` 加 `openFileEffectReceipts(dir)`：回执表落在 `<dir>`；
  - 两个都返回 `ok(...)`，保持与原有 `open*` 相同的形状，调用方不用改判断。
- Evidence: `node --check` 两文件通过；原有 `test/integration/memory-store.test.js` / `effect-receipts.test.js` 全绿。
- Outcome: done

## 2. index.js 按根懒加载

- Did:
  - `apply` 里不再 `openMemoryStore(ctx.storageDomain)`；改成 `memoryByRoot` / `effectByRoot` 两张按根的表，
    `openMemoryNow(root)` / `openEffectsNow(root)` 首次用到时打开并缓存；
  - `withSessionProject(root, fn)` 在 `rt.ensure(root)` 之后顺带打开该项目的记忆与回执——工具执行时它们已经就绪；
  - 工具拿到的是 `lazyMemory` / `lazyEffects` 代理：每次调用转发给 `rt.currentRoot` 对应的那一份，
    所以同一个工具实例在两个工作区里读写的是各自的项目；
  - 面板快照改用 `memoryStoreForCurrentRoot()` / `effectsForCurrentRoot()`。
- 关键实现点：`rt.currentRoot` 是 `project-runtimes` 暴露的"当前 ALS 绑定的根"，代理没有绕开它。
- Evidence: `node --check index.js` 通过；`npm test` 710 pass（新增 2 条，见 §3）。
- Outcome: done

## 3. 跨工作区隔离测试

- Did: 新增 `test/integration/project-memory-scope.test.js` 两条：
  1. 两个工作区各开一个记忆库：`listBanks()` 各自只看到自己的 bank，磁盘上 `banks/` 目录各自独立；
  2. 两个工作区各开回执表：同一个 `requestKey` 在 B 是全新的（不同 payload hash 也不冲突）；
     在 A 内同 key 同 hash 仍是重复、同 key 不同 hash 仍是 `EFFECT_CONFLICT`。
- Evidence: `node --test test/integration/project-memory-scope.test.js` → 2 pass / 0 fail。
- 过程中的两次修正（都是测试写错、不是实现错）：`store.open` 应为 `openBank`；`request` 必须带 `payloadHash`
  （否则 `INVALID_PAYLOAD`，这是既有契约）。
- Outcome: done

## 4. 门禁与文档

- Evidence（实跑）：
  ```text
  npm test                              → tests 710 / pass 710 / fail 0   (exit 0)
  node scripts/build-client.mjs --check → client.js is up to date         (exit 0)
  check-project                         → 12 pass, 0 warn, 0 fail        (exit 0)
  ```
- Did: `AGENTS.md` 的遗留说明从"Memory / Effect 回执仍在 profile"改成"已按工作区隔离，落在
  `<root>/.myteam/{memory,effects}`"。
- 未验：真机未重启沙盒验证（本轮只跑了测试层），`.myteam/memory` 与 `.myteam/effects` 在真机上是否如预期落盘
  需要在下一轮或用户试用时确认。
- Outcome: done（真机待验）

## 5. 真机验证：改到一半，记下卡点

- Saw（真机，重启 dev 沙盒后）：
  - 面板「记忆」页正常渲染：`0 个 bank / 0 条`，没有 error 段——说明按根懒加载没有把 memory 打挂；
  - 磁盘上 `<workspace>/.myteam/` 目前只有 `.layout.json` 与 `project.json`，**没有 `memory/` 或 `effects/`**；
    `withSessionProject` 只在"工具 / 命令真的执行"时才打开项目，面板读快照走的是命令路径，所以项目目录还没被建出来。
  - 试着让队长开一个记忆库（`myteam_memory_open bankId=mem-scope-probe teamId=team-1-c66354a5`）→
    `NO_BINDING — this session is not a MyTeam principal`：当前会话不是队长（项目里 0 个团队时它是"未绑定"的）。
- Decided: 真机这一层的"记忆/回执真的落到 `.myteam/`"**还没证到**——需要一个已绑定队长的会话，
  而当前沙盒工作区（`providers-aaaa/ncm-helper`）没有团队。属于**未验**，不是失败。
- 测试层已经证到的部分（§3）：两个根各开一份记忆库与回执表，各自看不见对方；同一 requestKey 在另一工作区不冲突。
- 下一步（留给下一轮或用户试用）：在 dev 沙盒的 `default-workspace`（那里有 `team-1-c66354a5` 且队长会话在）
  里开一个 bank，确认 `<root>/.myteam/memory/banks/` 出现文件；那条路径本轮没跑，因为要切工作区。
- Outcome: unverified（真机落盘待验，测试层已证）

## 6. 真机验通：记忆库落到工作区 `.myteam/memory/`（并修掉一个真 bug）

- Saw：第一次真机尝试 `myteam_memory_open` 返回 `myteam_memory_open 失败：INTERNAL — deps.memory.openBank is not a function`。
- 根因：上一轮我把 `lazyMemory` / `lazyEffects` 写成**手写的方法清单**（`open` / `write` / `archive` / `list` …），
  而真实存储的 API 是 `openBank` / `writeEntry` / `archiveBank` / `listBanks` / `listEntries`。
  名字对不上不会在装配时报错，只在调用那一刻变成 "not a function"——**这正是"替身能过、真机才炸"的那类 bug**。
- Did：改成 `forward(getStore)` 的 **Proxy**：任何属性访问都在调用时转发给"当前工作区的存储"，
  名字以真实 API 为准（不再维护一份手抄清单）；存储未打开时抛明确错误。
- Evidence（真机，dev 沙盒，工作区 `C:\Users\Hanes\Documents\deepseek-harness\default-workspace`）：
  - 新建 MyTeam 会话（预设 MyTeam 团队），队长建队 `team-1-8e404f19`；
  - `myteam_memory_open bankId=mem-scope-probe scope=team writers=["captain"]` → **`记忆库已开：mem-scope-probe`**；
  - 磁盘：`default-workspace/.myteam/memory/banks/mem-scope-probe.json`，内容 `{id, scope:"team", teamId:"team-1-8e404f19", writers:["captain"], createdAt}`；
  - 面板「记忆」页：`1 个 bank / 团队 1 · 成员 0`，卡片 `团队 · team-1-8e404f19 / 可写：captain`；
  - 另一个工作区 `E:\Workplace\providers-aaaa\ncm-helper\.myteam\` **只有 `.layout.json` 与 `project.json`**，
    没有 `memory/` —— 两个工作区的记忆互不可见（这一条是本轮要证的）。
- 门禁：`npm test` 710 pass、`build-client --check` up to date、`check-project` 12 pass。
- Outcome: done（§5 的 unverified 已收口）

## 7. Effect 回执真机验通（含重复 / 冲突语义）

- 前提：`lazyEffects` 与 `lazyMemory` 同一条 Proxy 转发（§6 的修复），但此前没跑过 effect 工具。
- Did（真机，`default-workspace`，队长会话）：
  1. `myteam_effect_request requestKey=effect-probe payload={"v":1}`；
  2. `myteam_effect_settle … accepted` → `completed result={"ok":true}`；
  3. 同 key 同 payload 再 request；4. 同 key 不同 payload 再 request。
- Evidence：
  - 请求：`已登记副作用：effect-probe（做外呼，完成后用 myteam_effect_settle 收口）`；
  - 收口：`副作用已收口：effect-probe → accepted` / `→ completed`；
  - 磁盘：`<workspace>/.myteam/effects/effect-probe.json`，`status:"completed"`、`result:{"ok":true}`、
    `payloadHash:"sha256:41b28152…"`、`updatedAt` 晚于 `createdAt`；
  - 面板「设置 → 副作用回执」：`effect-probe · completed`；
  - 另**一个工作区** `ncm-helper/.myteam/` 只有 `.layout.json` 与 `project.json`，没有 `effects/`——隔离成立。
- 一个与本次改动无关但要说清的偏差：第 3、4 步都返回 `EFFECT_CONFLICT`（"already used with a different payload"），
  而契约里"同 key 同 payload = 重复、返第一份回执不重放"。可能原因：模型两次传的 payload 序列化不同
  （第一次贴进对话时出现了 `{" v:1}` 的引号错位），也可能 `payloadHashOf` 对同值算出了不同 hash——**本轮没有区分出来**。
  纯规则层已有单测钉住"同 hash 重复"，所以这里记成**真机语义待查**，不当作已证。
- 零散验证：删除全局库里多出来的 `global/.myteam/roles/`（重复副本）后，`global/` 只剩 `blueprints` / `roles` / `workflows`，
  面板全局库仍正常（§6 的快照里 `r:engineer` / `r:product` / `r:reviewer` 都在）。
- 旧 `storages/myteam_events`（58 条）：按用户决定 **A. 不迁移**，目录保留不再读。
- Outcome: done（effect 落盘与收口已证；重复/冲突语义见 §8，已查清）

## 8. 查清 §7 的「同 payload 也报冲突」

- Saw：§7 里第 3、4 步都返回 `EFFECT_CONFLICT`，看起来像"同 key 同 payload 也被判成冲突"。
- Did（三步排查）：
  1. 读规则层：`payloadHashOf` 用 `JSON.stringify(value, Object.keys(value).sort())`；
     `decideRequest` 是 `existing.payloadHash === incoming.payloadHash → duplicate`，否则 conflict。逻辑没问题。
  2. 本地直接算：`{v:1}` / `{v:1}` / `{ v: 1 }` 得同一个 hash（`sha256:afbf9d0f…`），`{"v":"1"}` 得另一个。
     说明**只要模型真传 `{v:1}` 就必然判重复**。
  3. 真机复测：新起一个 key `effect-dup-a`，连发三次——
     - 第 1 次 `{"v":1}` → `已登记副作用：effect-dup-a`（new）
     - 第 2 次 `{"v":1}` → `重复请求：effect-dup-a 已经登记过同一份 payload，返回第一次回执，不重放`（**duplicate，正确**）
     - 第 3 次 `{"v":2}` → `EFFECT_CONFLICT`（**正确**）
- 结论：Q7 的三条语义在真机上都对。§7 那次"同 payload 也冲突"是**模型把 payload 改写过**
  （它自己贴回来的第一条就是 `{" v:1}`，引号/空格已错位），不是实现问题。**不要**为了这个去改 `payloadHashOf`。
- 附带确认：`effect-probe` 那条已收口为 `completed`，再用同 key 请求仍报冲突——因为 payload 哈希对不上，符合规则。
- Outcome: done（Q7 真机全证；无代码改动）

## 10. 守卫：`index.js` 的解构与 import 必须一一对应

- Saw：§9 那次崩溃（`createProjectStores is not a function`）的根因是 29 个解构对 30 个 import。
  `node --check` 只会说"语法没问题"，`npm test` 不加载 `index.js`，所以没有任何一道门能拦住它。
- Did：新增 `test/integration/index-wiring.test.js`：读 `index.js`，用正则数出
  `const [ … ]` 里的解构行数与 `Promise.all([ … ])` 里的 `import(...)` 行数，要求相等，
  不等时把整张"第 N 项 ← 模块"的对照打出来（错位一眼可见）。
- Evidence：
  - 现状：`28 + 1`（`createProjectStores`）对 29 个 import → 绿；
  - **验红**：临时删掉 `{ createProjectStores },` 一行 → 立刻红，报
    `destructured 28 names but imported 29 modules` 并列出缺的那一项；恢复后重新绿。
  - `npm test` 713 pass / `check-project` 12 pass / `build-client --check` up to date。
- 明确没做的：**没有**再校验"名字与文件名对应"。试过一版，`createClock` 来自 `ids.js`、`handlePanelRequest`
  来自 `panel.js`、`updateBlueprint` 来自 `blueprint.js`——命名本来就不统一，那半条会天天误报，删掉了。
  数量对不上就是这次真实事故的形态，只守它。
- Outcome: done

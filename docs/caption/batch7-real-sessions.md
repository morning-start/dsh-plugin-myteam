# 批 7 · 真会话（`Sessions` / `ChangeLog` / 守卫接线 / 分身）

- **任务**：把"成员"从投影里的一个 id 变成**真会话**，让守卫有真入口、越界核对有真数据。
- **流程**：A（改代码）。
- **已批准**：用户 2026-11-29（"进行批7"），对应 [02 §6](../02-场景与功能路径.md) 第 7 行。
- **门禁**：`npm test` 全绿 **且** `dsh_project_check` 12 条全绿。
- **验收**（02 原文）："分身跑在真会话里，U-6 有答案"。
- **顺序**：① 两个有实测依据的适配器（P10 `Sessions` / P7 `ChangeLog`）→
  ② 守卫挂真入口（`tools.guard`）→ ③ `Agents`（`sessions.fork`）→ ④ 回头验 U-6 / U-7。
- **不做**：面板与 RPC（批 8）；`index.js` 的完整接线留到 ②。
- **状态**：已完成（2026-11-29）。`npm test` 360 pass / 0 fail；`dsh_project_check` 12 pass / 0 fail。
  验收「分身跑在真会话里，U-6 有答案」——**U-6 已结案**（守卫对子会话继承），分身底座（`Agents` 适配器）已就位。

## 1. 摸底：端口声明与宿主能力对不上的地方

- **Saw（`Sessions`）**：端口是 `alive / currentSeq / listFor(teamId)`。
  实测宿主只有 `list()` 与 `get(id)`；**没有任何"团队"概念**——团队是我们的投影里的东西。
- **Decided**：`listFor(teamId)` 用**注入的解析器** `teamOfSession(sessionId)` 过滤，
  适配器自己不认识投影。这不是权宜：适配器一旦去读投影，它就不只是"把宿主翻译成端口"了。
- **Saw（`alive`）**：宿主的活会话对象上没有 `alive` / `closed` 字段（08 §4.3 的 ownKeys），
  而"死掉的会话长什么样"我没测过。
- **Decided**：`alive` 按"`get()` 还给不给对象"**推断**。这是**假设**，已写进未验清单，不当事实用。
- **Saw（`ChangeLog`）**：宿主是 `summary(id, seq)` 单 seq、没变更返回 `undefined`；
  端口要的是 `changedFiles(session, from, to)`。
- **Decided**：适配器逐 seq 求并集。**不采用"只问最后一个 seq"**——那会漏掉区间里其它 seq 的改动，
  而漏掉的正是越界写入，这个端口唯一的意义就是抓住它。
- **Evidence**：`npm test` → `327 pass / 0 fail`（起点）；`git log --oneline -1` → `cd917ad`。
- **Outcome**：done。

## 2. `src/adapters/sessions.js` + `src/adapters/change-log.js`

- **Did**：两个适配器，加上 `test/fakes/host.js`——**照实测形状写的假宿主**。
  它的价值不在"又一个替身"，在于把宿主的真实形状钉在仓库里：以后有人想"顺手适配一下"，得先改这里的形状。
- **Decided（`currentSeq` 不兜底 0）**：`seq` 不是整数就抛错。
  兜底 0 的后果是越界核对把**整段历史**当成一次改动——误报，而且报得很有说服力。
- **Decided（`MAX_SCAN` 超了要报错，不截断）**：截断会让"查了 5000 个 seq"看起来像"整段都查过了"，
  越界写入从缝里溜走。抛错会被用例层接成 `STORE_READ_FAILED`，人看得见。
- **Decided（坏输入抛错，不返回空数组）**：空数组读起来是"什么都没改"，而真相是"这次没查"。
- **Evidence**：`test/host-adapters.test.js` 10 个用例。
- **Outcome**：done。

## 3. 守卫：两处，都看过红

| 破坏 | 结果 |
|---|---|
| `currentSeq` 的整数检查改成 `Number(seq) \|\| 0` | `✖ currentSeq refuses instead of guessing 0`（`336/1`） |
| 关掉 `MAX_SCAN` 的拒绝 | `✖ a range too large to scan is refused`（`336/1`） |

恢复后 `337 pass / 0 fail`。

## 4. 收口（本段）

- **Evidence**：`npm test` → `337 pass / 0 fail`，退出码 `0`；`dsh_project_check` → `12 pass / 0 warn / 0 fail`。
- **Outcome**：done。**下一步**：把守卫挂到 `tools.guard` 上（要改 `index.js`，这是它第一次有真内容）。

## 5. `tools.guard` 的契约：查出来的，不是猜的

- **Saw**：`cordis_inspect_query(host, Service, listService, {service:'tools'})` 直接给了准确签名：

  ```ts
  guard(guard: ToolGuard): () => void
  type ToolGuard = (execution) => string | { reason: string, info?: ToolErrorInfo } | undefined
  // execution = { callId, rootCallId?, name, schema?, arguments, agent?, toolSet?, parent?, signal }
  ```

  另外 `checkGuards` 的说明写着"Check global and **inherited** guards"——**"inherited"这个词是 U-6 的第一条线索**，
  但它只是措辞，仍然要实测。
- **Decided**：先不碰 `index.js`，先把**守卫的实质**写出来并测掉：`src/app/tool-guard.js`。
  理由：`index.js` 需要宿主才能验，而"从工具调用里找出它要写哪个文件"这件事现在就能测。
- **Saw（真正的难点）**：`execution` 只有 `name` + `arguments`，**没有统一的 target path**。
  `write` 是 `{path}`，`move` 是 `{from,to}`，`edit` 是 `{path,old_string,new_string}`——每个工具一套。
- **Decided**：**保守扫描**——在参数里递归找白名单字段名（`path`/`file_path`/`from`/`to`/…），**全部**检查，
  任何一个越界就拒。**少检查比多检查危险**：漏掉的那个就是越界写入。
- **Decided（三条边界，写进文件头）**：
  1. 只拦写类工具（`WRITE_TOOLS`），读类工具不拦——否则成员连文件都看不了；
  2. **认不出的写工具不拦**（`bash` 里 `rm x.ts`，参数里没有路径字段）→ 交给 F16 事后核。
     守卫不是唯一防线，这是设计，不是缺口；
  3. 不是成员就放行（C30/D32），由 `guard.check` 负责。
- **Evidence**：`test/tool-guard.test.js` 10 个用例。
- **Outcome**：done。

### 5.1 守卫：路径检查那条，看过它红

- **Evidence**：把 `if (!decision.allowed)` 改成 `if (false && …)` → 五条红，含验收
  `a write outside the write set is denied`（`pass 341 / fail 5`）；恢复后 `346 pass`。

## 6. 服务契约：全部从 `cordis_inspect` 取，不猜签名

三个服务一次查清（`cordis_inspect_query` 的 host `Service` 提供者）：

| 服务 | 关键签名 |
|---|---|
| `tools` | `guard(fn): () => void`；`fn(execution)` 收 `{ name, arguments, agent }` |
| `sessions` | `fork(source, boundary?, childId?)`；`get(id)`；**`Session.seq` 是 getter** |
| `agents` | `create(CreateAgentOptions): Promise<AgentHandle>`，`setup(agentCtx, agent)` 是注册成员工具/守卫的地方 |
| `workingDirectory` | `defaultDirectory: string`（部署级兜底）；`get(session)` 要一个 Session |

**没有一样是靠"试出来的"。** U-12/U-13 那次是试出来的（`[native code]`），这次不用——`cordis_inspect`
把方法、参数、返回都给了。以后摸宿主 API 先查它，再去读文档，最后才考虑试。

## 7. `index.js` 第一次有真内容：`src/adapters/runtime.js` + 六行接线

- **Decided**：接线逻辑放 `src/adapters/runtime.js`，`index.js` 只做三件事（开运行时、挂守卫、挂关闭）。
  理由是 `index.js` **没有测试**，而 runtime 可以用假 `storageDomain` 测。
  分层上也必须这样：`layers.app = ['adapters']` 的意思是"只有 adapters 能 import app"，
  所以"同时要 adapter 和 app"的代码只能住在 adapters 里。
- **Did**：`createRuntime({ storageDomain, onWarn })` → `{ store, domain, guard, projection, refresh, dispose }`。
- **Evidence**：`test/runtime.test.js` 4 个用例（空项目放行 / 聘任后开始拦 / 计数 / dispose 后能重开）。
- **Outcome**：done。

## 8. 真机第一跑就红了：一个替身放过的错

- **Saw**：`dsh_sandbox create dev` 指向本仓库 → 启动 → 事件域没建出来。加临时打点（验完已删）后拿到：

  ```
  could not open the event domain: invalid table name '0' in unit 'myteam_events'
  ```

- **Saw（根因）**：`EVENTS_SPEC.tables` 写的是**数组** `['events']`，而宿主按 **Map** 迭代，
  "表名"成了下标 `0`。探针一直在用的正确形状是 `{ events: { valueSchema } }`。
- **Saw（为什么之前没发现）**：`MemoryStorageDomain.open` 只做 `spec.tables?.includes(name)`，
  **数组完全满足它**。于是 **350 个单测全绿，插件在真宿主里根本打不开域**。
- **Decided**：修的不只是 spec，**是替身**。把 `open()` 改成和宿主一样：`tables` 必须是对象映射、
  每个表必须有 `valueSchema`，否则抛 `invalid table name '0' in unit …`。
- **Evidence**：把 spec 改回数组 → **8 条红**（规格断言 + `openEventStore` + runtime 的四个全红）；
  恢复后 `350 pass`。
- **Outcome**：done。已写进 `08 §4.4`。

### 8.1 修好之后：它真的活了

临时打点记录到的四个阶段：`apply-entered` → `runtime-done { ok: true }` → `guard-ready` → `guard-installed`。
即：**插件在真宿主里开了事件域、折了空投影、把守卫挂上了**。打点已删，重跑沙盒仍是干净启动。

## 9. 这一段的诚实边界

| 事实 | 含义 |
|---|---|
| 沙盒里没有任何成员 | 守卫对**所有**会话放行（C30）。所以"装上了"≠"在拦人"，现在它拦不到任何人 |
| 索引在 `apply` 时建一次 | 之后新聘任的成员要调 `runtime.refresh()` 才被认识。批 8 的 RPC 会接这条 |
| `ctx.logger` 未经验证 | `apply` 里的告警是"有就记、没有就静默"。真正的可见性靠返回值，不靠日志 |
| 域打不开时不装守卫 | 空投影上的守卫放行一切，装着反而让人以为"有人在看" |
| `Agents`（分身）还没做 | `sessions.fork` / `agents.create` 的契约有了，代码还没有 |

## 10. 收口（本段）

- **Evidence**：`npm test` → `350 pass / 0 fail`，退出码 `0`；`dsh_project_check` → `12 pass / 0 warn / 0 fail`；
  `dsh_plugin_check` → 0 fail / 2 warn（都是既有的：`atomic.js` 会写文件；一份台账里有绝对路径）。
- **Outcome**：done。**批 7 还剩**：`Agents`（`sessions.fork` 造分身）+ U-6 / U-7 实测。

## 11. `Agents` 适配器：分身走 `agents.create` + 种历史，不走裸 fork

- **Saw**：宿主有两条路——`agents.create(CreateAgentOptions)` 造 **agent + 会话**；
  `sessions.fork(source, boundary?, childId?)` 只造**会话**。
- **Decided**：分身也走 `agents.create`，把本体历史当 `seed`、标 `meta.parentSession` 与
  `inheritedEventCount`。**理由**：分身要能干活，需要的是 agent，不是裸会话。
- **Decided（写进文件头的诚实边界）**：这不是与 fork 的等价替换。`sessions.fork` 会为未闭合的
  step/turn 补合成 tool result 与 closer，我们没有复制那一段。如果将来发现分身的上下文必须与 fork 逐字相同，
  就得改成 fork + `agents.resume`——而那条路要求会话先落盘。
- **Decided**：`interrupt` **明确失败**（`INTERNAL` + `U-14`），因为宿主上没有实测过的"打断 agent"入口。
  假成功比失败更糟：会让人以为成员停了。
- **Saw（契约缺口）**：没有"造 agent 失败"的错误码，只能用 `INTERNAL`（适配层、可重试）。
  顺带发现 `test/fakes/ports.js` 里的 `NoAgents` 用的是 `AGENT_SPAWN_FAILED`——**这个码不在契约 02 里**，
  是替身自己发明的。已记在这里，留待收口时统一。
- **Evidence**：`test/agents-adapter.test.js` 10 个用例；把"源会话不活着"的检查改成 `if (false && …)`
  → `✖ inheriting from a session that is not live is NOT_FOUND`（`359/1`），恢复后 `360 pass`。

## 12. U-6 实测：守卫会被子会话继承（这就是批 7 的验收）

- **Did**：在探针插件里装一条守卫（凡是写到 `myteam-guard-probe/` 的都拒），重启沙盒，
  然后用 CDP 在页面里让 agent **用 `subagent` 工具派生一个子会话**去写那个路径。
- **Evidence（三个独立信号）**：
  1. `workspace/myteam-guard-probe/x.txt` **不存在**；
  2. 子会话返回原文：`Error: PROBE U-6: blocked by a guard registered in the parent scope`；
  3. agent 自述「子会话已派出，但它在推进过程中被守卫拦截了」。
- **结论**：**D3″ 可以按 fork 写**——父作用域的守卫对子会话生效，分身逃不出本体的守卫。
- **准确边界（别当成更大的结论）**：
  - 观测到的是"守卫在子会话创建/推进那一步就生效"，**不是**"子会话里某次 write 被拒后继续跑"；
    对"是否继承"是同一个答案，对"被拒后怎么收场"不是。
  - 只测了 `subagent` 这条派生路径；`sessions.fork` 直接派生的会话没测。
  - **U-7 仍未测**：子会话里能看到哪些工具，要等成员工具真的注册出来（批 8）。

## 13. 批 7 收口

- **Evidence**：`npm test` → `360 pass / 0 fail`，退出码 `0`；`dsh_project_check` → `12 pass / 0 warn / 0 fail`。
- **Outcome**：done。**批 7 完成**：`Sessions`/`ChangeLog` 适配器、守卫判定与 `tools.guard` 适配、
  `index.js` 真接线（沙盒确认）、`Agents` 适配器、U-6 结案。

## 未验清单（跟着走）

| # | 没验到的事 | 说明 |
|---|---|---|
| U-7 | 子会话里的成员工具面 | 要等成员工具注册（批 8） |
| U-8 | strict 模式下坏记录的真实表现 | 不挡任何批 |
| U-14 | 打断一个 agent 的实测路径 | `interrupt` 现在明确失败，不假装 |
| — | 分身（`sessions.fork` 直派）与 `agents.create`+seed 的上下文差异 | 现在只走后者；差异未测 |
| — | 真成员 agent 的一次完整生命周期 | 成员工具还没注册，`setup` 里该放什么还没定 |
| — | 一次 attempt 跨多少个 seq | 决定逐 seq 并集的成本（实测一轮对话 37） |

## 未验清单（跟着走）

| # | 没验到的事 | 说明 |
|---|---|---|
| U-6 | `tools.guard` 对 fork 子会话是否继承 | 批 7 的分身就靠它 |
| U-7 | 子会话里的成员工具面 | 同上 |
| — | `alive` 的推断是否成立 | 宿主没有显式字段；"死会话"长什么样没测过 |
| — | 一次 attempt 跨多少个 seq | 决定逐 seq 并集的成本（实测一轮对话 37） |
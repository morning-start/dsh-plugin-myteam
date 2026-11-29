# 批 7 · 真会话（`Sessions` / `ChangeLog` / 守卫接线 / 分身）

- **任务**：把"成员"从投影里的一个 id 变成**真会话**，让守卫有真入口、越界核对有真数据。
- **流程**：A（改代码）。
- **已批准**：用户 2026-11-29（"进行批7"），对应 [02 §6](../02-场景与功能路径.md) 第 7 行。
- **门禁**：`npm test` 全绿 **且** `dsh_project_check` 12 条全绿。
- **验收**（02 原文）："分身跑在真会话里，U-6 有答案"。
- **顺序**：① 两个有实测依据的适配器（P10 `Sessions` / P7 `ChangeLog`）→
  ② 守卫挂真入口（`tools.guard`）→ ③ `Agents`（`sessions.fork`）→ ④ 回头验 U-6 / U-7。
- **不做**：面板与 RPC（批 8）；`index.js` 的完整接线留到 ②。
- **状态**：进行中。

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

## 未验清单（跟着走）

| # | 没验到的事 | 说明 |
|---|---|---|
| U-6 | `tools.guard` 对 fork 子会话是否继承 | 批 7 的分身就靠它 |
| U-7 | 子会话里的成员工具面 | 同上 |
| — | `alive` 的推断是否成立 | 宿主没有显式字段；"死会话"长什么样没测过 |
| — | 一次 attempt 跨多少个 seq | 决定逐 seq 并集的成本（实测一轮对话 37） |
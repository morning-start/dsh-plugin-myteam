# 批 8 · 面板 / RPC / 成员工具

- **任务**：让这个插件**能被人和 agent 用起来**——成员有工具可调、队长有工具可管、面板有查询可读。
- **流程**：A（改代码）。
- **已批准**：用户 2026-11-29（"进行第八批"），对应 [02 §6](../02-场景与功能路径.md) 第 8 行。
- **门禁**：`npm test` 全绿 **且** `dsh_project_check` 12 条全绿。
- **验收**（02 原文）："成员能干活、队长能派活；面板读得到同一份投影"。
- **顺序**：① 主体解析（`resolvePrincipal`，所有工具的前置）→ ② 工具定义与注册 →
  ③ 面板查询 RPC → ④ 回头验 U-7 / U-14。
- **不做**：Web UI 面板本身（客户端半边要单独一轮）；打包发布。
- **状态**：进行中。

## 1. 摸底：`captain.sessionId` 存的其实是一个**对象**

- **Saw**：`team.js` 写的是 `captain: { sessionId: payload.captainSession, … }`，
  而 `payload.captainSession` 是 `{ host, id }`。同一份投影里还有第三种存法：
  `task-attempt.js` 的 `sessionId: payload?.sessionRef?.id ?? payload?.sessionRef`（**字符串**）。
- **含义**：字段叫 `sessionId` 却存对象，**任何按 id 比较的代码都会静默永不命中**——
  包括马上要写的 `resolvePrincipal`。而且它不会报错，只会让"这个会话是谁"永远答"不是谁"。
- **Decided**：`captain.sessionId` 统一成**字符串 id**（与 `task-attempt` 一致、与字段名一致）。
  reducer 同时容忍裸字符串（历史事件里可能两种都有）。
- **Evidence**：`npm test` → `360 pass / 0 fail`（起点）；`git log --oneline -1` → `477b200`。
- **Outcome**：done。

## 2. 主体解析：`src/domain/identity.js`

- **Did**：`resolvePrincipal(projection, session)` → 队长 / 成员 / `null`。三条规则写进文件头：
  队长（团队 active 且 `captain.sessionId` 相等且 captain 自身 active）→ 成员（成员 active、
  `sessionRef.id` 相等、**且它所属的团队仍然 active**）→ 都不是则 `null`。
- **Decided**：**队长优先**。同一个会话两头都命中说明数据写错了；按队长处理至少让权限更全的那面
  浮出水面，按成员处理会让他莫名其妙失去权限，那种故障更难查。
- **Decided**：**"都不是"不抛错**（C30/D32）。成员工具与守卫都是全局生效的，人类会话也会过；
  在这里抛 `NO_BINDING`，等于插件第一次真机就把用户自己拦在门外。
- **Decided**：团队散了，成员也不再是那个会话（判定里带上了"团队仍 active"）。
- **Evidence**：`test/identity.test.js` 11 个用例。
- **Outcome**：done。

### 2.1 顺带修的口径：`captain.sessionId` 现在存字符串

`team.js` 原来把整个 `{host,id}` 塞进 `sessionId`，于是 `===` 比较永远为假且不报错。
改成字符串（与 `task-attempt.js` 的 `sessionId` 一致），并容忍老事件里的裸字符串。

### 2.2 守卫：团队解散那条，看过它红

把 `if (team.status !== 'active') continue` 改成 `if (false && …)` →
`✖ a member of a dissolved team stops being a principal`（`370/1`）；恢复后 `371 pass`。

## 3. 成员工具：`src/app/tools.js` + `myteam_report` / `myteam_evidence`

- **Saw**：`ToolDefinition` 的形状（`cordis_inspect`）：`{ name, description, parameters, output: { schema, render }, execute }`；
  `exec.agent.id` 就是会话 id——**和守卫用的是同一个答案**。
- **Decided（业务失败不抛异常）**：`execute` 抛错之后 runner 怎么呈现，**我没实测过**
  （`ToolExecutionFailure` 有 `isError`/`ToolErrorInfo`，但"抛错 → 失败"这条映射只是推测）。
  所以一律返回 `{ ok:false, code, message }`，由 `render` 写成文本。好处不只是稳：
  失败原因在**返回值**里，模型和面板读的是同一份。
- **Decided**：每次执行先 `runtime.refresh()`（D9 只约束守卫，工具不是热路径）。
  不刷新就会对着开机那一刻的旧投影判断——那是"看起来正常"的最坏形态。
- **Did**：两个工具，参数与用例层一一对应；`refPath`/`refHash`/`contentBytes` 映射成领域层的 `ref`。
- **Evidence**：`test/tools.test.js` 9 个用例。

### 3.1 三个 bug，都是测试或真机逼出来的

| 现象 | 真相 |
|---|---|
| 6 条用例全报 `NO_BINDING` | `runtime.js` 的 `projection` getter 闭包了**开机那一刻**的 `folded`，`refresh()` 重折了却不更新它 |
| 上报被拒 `a command must carry something` | 工具把平面参数直传给用例层，`note` 从来没进 `payload`——**字段被丢掉，而报错看不出是丢了字段** |
| `store.size` 是 `NaN` | 真 store 没有 `size`（那是测试替身的便利）；改用 `scanAll().length` 数事件 |

第一条尤其值得记：**`refresh()` 存在但读的是旧值**，比"没有 refresh"更难发现——
调用方以为自己在看最新的投影。

### 3.2 守卫：payload 映射那条，看过它红

把映射换回 `member.report(projection, actor, args)` →
`✖ ACCEPTANCE: a member reports through the tool`（`383/1`）；恢复后 `384 pass`。

## 4. 真机确认：工具真的注册上了

- **Did**：临时打点（验完已删）记录 `ctx.tools.register(tool)` 之后的工具名。
- **Evidence**：沙盒重启后读到
  `{"stage":"tools-registered","names":["myteam_report","myteam_evidence"]}`。
  **宿主接受了我们的定义形状**——这是"猜形状"与"验形状"的分界。
- **一处没用上的尝试**：想在页面里查 `/api/tools` 与 `/plugins` 路由，两个都不存在（404 / 加载失败）。
  工具是 Host 侧的，页面本来就不列它们——**结论还是得从宿主侧拿**。

## 5. `src/kernel/ids.js`：id 的生成

- **Saw**：门禁拒绝 `kernel` import `crypto`（`arch:layers` 的 `builtins` 白名单里没有它……虽然
  `checks.json` 上写着有，实测是拒的——**以门禁的实测行为为准**）。
- **Decided**：改用 `globalThis.crypto.randomUUID()`（Node 19+ 标准 Web Crypto，**不需要 import**），
  于是 kernel 保持"零 import"。不用 `Math.random()`：那不是密码学随机，"跨进程不撞"就不能只靠计数。
- **Evidence**：`test/ids.test.js` 4 个用例，其中一条按 `ID_PATTERN` 校验 300 个 id——
  id 会变成文件名与存储 key，违例的后果是"写到一半被宿主拒"。
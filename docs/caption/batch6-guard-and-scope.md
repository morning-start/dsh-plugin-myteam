# 批 6 · 写文件守卫 + 越界事后核（F15 / F16）

- **任务**：让"这个成员只能改这一片文件"这句话**在两个时刻都成立**：动手前拦住（F15），交完活回头查（F16）。
- **流程**：A（改代码）。
- **已批准**：用户 2026-11-29（"继续批6"），对应 [02 §6](../02-场景与功能路径.md) 第 6 行：F15 / F16。
- **门禁**：`npm test` 全绿 **且** `dsh_project_check` 12 条全绿。
- **验收**（02 原文）："越界写入当场拒绝，**且**事后核对能抓到绕过守卫的那次"。
- **顺序**：先 F16（事后核，纯函数，顺便把批 5 留下的 `scopeOk` **从入参变成真值**），
  再 F15（守卫，热路径，不许查库）。
- **不做**：真会话（批 7）、面板（批 8）、LCA 的具体实现（C26 只要求"报出路径"，谁去算 LCA 是工具层的事）。
- **状态**：进行中。

## 1. 摸底：守卫和事后核必须**共用同一个路径归一化**

- **Saw**：
  - `writeset.js` 已经有 `covers(writeSet, path)`，单条路径的判定不用重写；
  - 但**没有**任何地方把路径归一化（`a/../b`、`\\`、绝对路径）；
  - 批 5 的 `completeTask` 收 `scopeOk` 这个布尔，注释写着"守卫产出它"，而守卫还不存在。
- **Decided**：新建 `src/domain/scope.js`，`normalizePath` 与 `checkScope` 都放这里，
  **F15 与 F16 都从这一个文件取判定**。两处各写一个归一化，会出现"守卫放行、事后核报越界"——
  那种错没人查得出来，因为两边都"说得通"。
- **Decided**：先做 F16。它能把 `scopeOk` 从"调用方说了算"变成"算出来的"，
  这件事比守卫本身更能删掉一类错（守卫可以被绕过，事后核才是判据，C24）。
- **Evidence**：`git log --oneline -1` → `22fffec`；`npm test` → `301 pass / 0 fail`（起点）。
- **Outcome**：done。

## 2. F16 事后核：`src/domain/scope.js` + `completeTask` 自己算

- **Did**：
  - `normalizePath`：统一分隔符、解析 `..`、**拒绝绝对路径与逃出仓库的路径**；
  - `pathAllowed`：走 `writeset.covers`，不重写判定；
  - `checkScope`：会话变更集 + 证据引用的文件，两边都查；
  - `task-commands.scopeOf`（模块级 `scopeOfImpl`，不是对象方法）+ `completeTask` 在有 `ChangeLog` 时**自己算** `scopeOk`。
- **Decided**：`completeTask` 的判定顺序是"先算、再用"，不是"先用调用方的、算不到再算"。
  反过来等于给自己留一个"忘了就默认通过"的口子。
- **Evidence**：`test/scope.test.js` 9 个用例、`test/scope-command.test.js` 6 个用例。
- **Outcome**：done。

### 2.1 一条会自相矛盾的规则，必须当场调和

EV3 要求大于 64KB 的证据落到 `.dsh-myteam/artifacts/`，而 F16 要求"会话变更集 **+ 证据文件** ⊆ 写集"。
**没有成员会持有 `.dsh-myteam/`**——两条规则放在一起，每一条大证据都会让任务完不成。

- **Decided**：`.dsh-myteam/` **不参与事后核**，并在 `01` 的 C24 里写明理由。
- **Decided（安全上的反面对称）**：**守卫（F15）一律拒绝**成员往 `.dsh-myteam/` 写。
  那里是事件日志本身，让他写等于让他改自己的历史。
  于是同一个目录在两处有相反的结论——**这不是不一致，是因为两个时刻的风险不同**：
  事后核时文件已经写下了、且它改不了项目代码；守卫时还来得及。
- **Evidence**：`scope.test.js` 的 `the plugin directory is exempt from the audit` 与
  `scope-command.test.js` 的 `a clean attempt completes`（变更集里带一条 `.dsh-myteam/artifacts/big.log`，仍然完成）。

### 2.2 一处结构上的自我纠错

第一版把 `scopeOf` 写成对象方法，`completeTask` 里用 `this.scopeOf(...)`。
只要有人 `const { completeTask } = commands` 解构出来调用，`this` 就是 `undefined`——
**这种错只在生产出现，测试里永远绿**。改成模块级函数 `scopeOfImpl(projection, input, deps)`。

## 3. 守卫：F16 那条，看过它红

- **Evidence**：把 `if (pathAllowed(writeSet, path)) continue` 改成 `if (true) continue`
  → 五条红，含验收 `a write that bypassed the guard is still caught`（`pass 312 / fail 5`）；
  恢复后 `317 pass`。
- **Outcome**：done。
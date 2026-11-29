# 批 2 · 角色管理（CRUD + contentHash + 引用计数）

- **任务**：让"角色"成为可复用的定义——能建、能改、能复制到第二个项目，且改了就变 hash、被引用就删不掉。
- **流程**：A（改代码）。文档同步作为最后一步，不另起一轮。
- **已批准**：用户 2026-11-29 批准批 2 范围（"继续 批2"），对应 [02 §6](../02-场景与功能路径.md) 批次表第 2 行：角色 CRUD + hash + 引用计数（F2–F4），验收「同一角色能被第二个项目复制」。
- **门禁**：`npm test` 全绿 **且** `dsh_project_check` 11 项 0 fail。任一红即本迭代未完成。
- **不做**：不碰聘任（批 3）、不碰事件（定义不写事件，G4）、不做面板（批 8）。
- **状态**：已完成（2026-11-29）。门禁：`npm test` 160 pass / 0 fail；`dsh_project_check` 11 pass / 0 fail。

## 1. 摸底：角色是"定义"，不是"事件"

- **Saw**：`04 §3.2` 给了 `RoleDefinition` 全字段与 R1–R7；`02` 的 F2/F3/F4 给了三条路径；`src/` 里目前只有事件侧的基础件（`events`/`order`/`dag`/`task-machine`/`writeset`/`project`/`adapters`），**没有任何角色代码**。
- **Decided**：先只读地把模型与既有代码对齐，再决定文件切分。角色是文件、不是事件，所以这批完全不需要投影（fold），可以独立推进。
- **Did**：读了 `04 §3.2/§3.3`、`02` 的 F2–F4、`checks.json`。
- **Evidence**：`git log --oneline -1` → `910d344`（批 1 收尾）；`Get-ChildItem src` → 10 个文件，无 role。
- **Outcome**：done。摸底中撞到 **三处文档互相打架**，见第 2 条。

## 2. 三处必须先定的事（撞出来的，不是设计出来的）

- **Saw**：
  1. **F2 要求「`writeZones` 非空（C17）」**，而 **R3/D8 说「未声明 → 空集 = 只读」**。照 F2 写，就永远建不出只读角色，R3 成了死条文。
  2. **R2 的 `ZONE_UNRESOLVED` 写在"角色"这一层**。可角色要跨项目复用，`frontend` 在 A 项目存在、在 B 项目可能不存在——**在角色层校验 zone，等于把"可复用"这条设计否掉**。
  3. **R5 说"被引用时只能软归档"，但 `RoleDefinition` 里没有任何字段能表达"已归档"**。操作列表里有 `archive`，模型里没有它的落点。
- **Decided**：
  1. 以 R3/D8 为准：**建角色可以不声明 `writeZones`**（= 只读）。F2 那一列的前置改掉。
  2. zone 解析推到**聘任时**（批 3）：角色只存 zone **名**，能不能解析是项目的事。这样同一个角色文件在两个项目里都能存在，只在"派活"那一刻才可能报 `ZONE_UNRESOLVED`。
  3. 给 `meta` 加一个 `archivedAt?: number`（**有值即归档**）。不进 `contentHash`——归档是生命周期，不是内容；进了 hash 就会让 R4「改内容必变」变成「改什么都变」。
- **Did**：改 `04 §3.2` 与 `02` F2 的前置列；模型补 `archivedAt`。
- **Evidence**：见第 6 条的 `dsh_project_check`。
- **Outcome**：done（决定已写回文档，不是私货）。

## 3. 角色纯函数：校验、hash、改、复制

- **Saw**：R4 只说了「`contentHash` = 规范化 `profile + capability` 的 hash」，没说怎么规范化。规范化方式决定跨项目复制能不能对上，所以这条必须先定死。
- **Decided**：
  - **规范化 = 键排序 + 数组排序 + 去空白**，`meta`（version/hash/history/时间）**一律不进 hash**；
  - `scope` 也不进 hash —— 于是全局基线与项目副本内容相同则 hash 相同，`origin.initialHash` 一比对就知道副本有没有被改过（R6 真正想表达的就是这个）；
  - `history` 留最近 50 条，超出丢最旧（R7）。
- **Did**：新增 `src/role.js`（纯函数，不碰 IO）。`createRole` / `updateRole` / `copyFromRole` / `contentHashOf` / `referencesOf` / `assertDeletable`。
- **Evidence**：`npm test` → 见第 5 条。
- **Outcome**：进行中 → 由第 5 条收口。

## 4. 角色存储：文件读写与引用计数

- **Saw**：`DefinitionStore` 端口已有 `read/list/write/remove`，且 `write` 承诺走 `writeJsonAtomic`（01 §3.6）。角色就是它最直接的消费者。
- **Decided**：另开 `src/role-store.js` 做 IO，`src/role.js` 保持纯——否则"能不能 100% 单测"这条界线会糊掉（04 §5.1）。
- **Did**：`listRoles` / `readRole` / `writeRole` / `deleteRole` / `archiveRole`；`deleteRole` 先查 TeamDef 引用，有引用即 `ROLE_IN_USE`（R5）。
- **Evidence**：见第 5 条。
- **Outcome**：进行中 → 由第 5、6 条收口。

## 5. `src/role.js`：纯函数落地，并证明 hash 的规范化是真的在校验

- **Saw**：`contentHashOf` 若不做规范化，Windows 上 git checkout 出来的 `\r\n` 与 Linux 的 `\n` 会算出两个 hash，`origin.initialHash` 就永远对不上——**"跨机器可复用"会静默失效**。
- **Decided**：规范化 = 键排序 + 数组当集合排序 + 修剪空白 + `\r\n`→`\n`；`meta` 与 `scope` 一律不进 hash。
- **Did**：新增 `src/role.js`（`createRole`/`updateRole`/`archiveRole`/`copyFromRole`/`contentHashOf`/`referencesOf`/`assertDeletable`/`validateRole`/`isZoneName`/`hashDrift`）。
- **Evidence（守卫红/绿）**：
  - 先把 `canonicalize` 里的 `\r\n` 归一化删掉 → `npm test` → `✖ the hash covers content only…`，`pass 137 / fail 1`；
  - 恢复后 → `pass 138 / fail 0`。
- **Outcome**：done。这个守卫是**看着它红过**的，不是装饰。

## 6. `src/role-store.js`：仓储与引用计数（一次真死路）

- **Saw**：控制器要在"两个库之间复制"（全局 → 项目），而最初的签名是 `copy(sourceId, target)`——仓储去**自己**的库里找 sourceId。
- **Decided**：先按直觉写，用验收用例撞它。
- **Did**：写了 `copy(sourceId, target)`。
- **Evidence**：`npm test` → `✖ ACCEPTANCE: the same role copies into a second project…`，`actual: false, expected: true`。
- **Outcome**：**dead end**。原因不是实现错，是**接口把用例层的知识塞进了仓储**：全局库不是"本库"，仓储不该知道别处的库长什么样。
- **改法**：`copy(sourceRole, target)` —— 源头由调用方读好递进来。改后同一用例转绿。

## 7. `src/adapters/definition-store.js`：补上"只在内存里成立"的缺口

- **Saw**：批 2 的验收在 `MemoryDefinitionStore` 上过了，但 `DefinitionStore` **从来没有真实现**——也就是说"角色落成文件"这件事，一次都没真的发生过。
- **Decided**：这批就补，不能留到批 3；否则后面每批都在假存储上做验收。
- **Did**：新增 `src/adapters/definition-store.js`（`read`/`list`/`write`/`remove`），写走 `writeJsonAtomic`，路径用"解析成绝对路径再比前缀"挡逃逸。
- **Evidence**：`test/definition-store.test.js` 用真临时目录跑通 8 个用例，含**磁盘上的跨项目复制**（两个真实目录，内容 hash 相同、scope 不同、`origin.initialHash` 对得上），并断言 `roles/` 里没有残留 `.tmp`。
- **Outcome**：done。

## 8. 第二个守卫：证明"scope 不进 hash"这条决定是被测着的

- **Saw**：第 4 条把 `scope` 排除出 hash 是个决定，但决定没有守卫就是愿望。
- **Decided**：把 `scope` 塞进 `contentHashOf`，看验收用例会不会红。
- **Evidence**：`npm test` → `✖ ACCEPTANCE: the same role copies…` **与** `✖ the hash ignores meta and scope…` 同时红（`pass 150 / fail 2`）；恢复后 `pass 152 / fail 0`。
- **Outcome**：done。两条不变量都红过。

## 9. 收口：文档同步 + 门禁

- **Saw**：实现过程中定下三件事（归档的落点、`ZONE_UNRESOLVED` 的时机、hash 的判据），文档里原来的说法与之不符。
- **Decided**：改文档而不是改代码——三件事都是"模型更对、函数表更粗"。
- **Did**：
  - `04 §3.2`：`meta.archivedAt` 补进模型；R2 写明校验落在聘任时；R3 写明建角色不强制 `writeZones` 非空；R4/R5 补规范化规则与"归档不涨版本"；新增一段"`meta.contentHash` 是缓存，不是判据"。
  - `02` F2 的前置列改成"id 为 kebab-case、`writeZones` 可空、zone 解析不在这里判"。
- **Evidence**：
  - `npm test` → `160 pass / 0 fail`，退出码 `0`（`$LASTEXITCODE`，不是肉眼看输出）；
  - `dsh_project_check` → `11 pass, 0 warn, 0 fail`。
- **Outcome**：done。批 2 验收（"同一角色能被第二个项目复制"）在**内存与磁盘两条路径上**都成立。

## 未验清单（跟着批 2 走，不消失）

| # | 没验到的事 | 为什么现在还验不了 |
|---|---|---|
| U-9 | 宿主 `KvTable` 真实方法名、`keys()` 会不会报 `.tmp` | 需要一次沙盒 smoke；只影响 `adapters/event-store.js` 的窄接口那十几行 |
| — | 角色链在**真宿主**里跑过一遍 | 还没接进 `index.js`（要等项目根的取法与 F0 策略），属于工具层 |
| — | `DefinitionStore` 在宿主的真实文件系统语义下（只读目录、权限、软链接） | 需要沙盒；目前只覆盖了正常读写与路径逃逸 |
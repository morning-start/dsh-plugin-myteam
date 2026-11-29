# F6b · 分身（K1–K4）

- **任务**：让"同一角色的另一双手"能被派出来，且**它只能是本体的一个严格切片**。
- **流程**：A（改代码）。
- **已批准**：用户 2026-11-29（"继续"）批准先做 F6b 再做批 4，理由是它跟刚写完的聘任规则挨着。
- **门禁**：`npm test` 全绿 **且** `dsh_project_check` 12 条全绿。
- **验收**：K1（逐字同角色）/ K2（严格切片 + 兄弟不相交）/ K3（只有一层）/ K4（本体下去前先收分身）四条都有能红的负例。
- **不做**：不接真会话（`sessionRef: null`，批 7）；不做守卫（批 6）；不碰任务。
- **状态**：已完成（2026-11-29）。`npm test` 223 pass / 0 fail；`dsh_project_check` 12 pass / 0 fail。

## 1. 摸底：K4 在 fold 里只做了一半

- **Saw**：`04 §3.5` K4 写的是"本体 `paused` / `released` / `archived` 之前必须**无活跃分身**"。
  但 fold 的 `moveMember` 只查了**活跃 attempt**（M4），**完全没查分身**。
- **后果**：一支有分身的队伍可以暂停本体、继续用分身干活——分身失去归属，切片没人收回。
  而且这在 fold 侧是**能折过去**的（不会报错），只有用例层拦得住释放那一条路。
- **Decided**：fold 侧补 K4，且**覆盖 paused / released / archived 三个方向**，不只释放。
- **Did**：`member.js` 的 `moveMember` 里加一段：`edge.to !== 'active'` 时查 `liveClonesOf`。
- **Evidence**：`projection.test.js` 新增用例；把这段改成 `if (false && …)` → `✖ a body with live
  clones cannot be paused either`（`pass 222 / fail 1`）；恢复后绿。
- **Outcome**：done。

## 2. 规则层：`src/domain/clone.js`

- **Saw**：聘任比**全团队**、分身只需 ⊂ 本体。两者共同点只有"不相交"三个字。
- **Decided**：单独一个文件、单独一个函数，**不复用 `planAppointment`**。
  写在一个函数里，一定会有人把其中一个当成另一个的特例然后改错。
- **Did**：`planClone(projection, spec)`，校验顺序：队 active → 本体存在且同队 → 本体 active →
  K3 本体不能是分身 → 必须给 zone 子集 → 解析写集 → K2 严格切片 → 兄弟不相交。
  - **K1 不读角色库**：`roleId` 与 `roleHash` 逐字继承本体。读角色定义等于给分身一个"更新版本的角色"，
    那正是 K1 禁止的事。
- **Evidence**：`test/clone.test.js` 10 个用例。
- **Outcome**：done。

### 2.1 一处我定的解释（已写回 `04 §3.5`）

`⊂` 是**严格**子集，而且 zone **必须显式给**。不传 ≠ "默认全部"：
不传就等于与本体同宽，那就不是分身而是第二个本体，而两个本体之间没有任何东西能证明
它们不会同时改同一行。空集同样被拒（写不了任何东西，也不会是分身）。

两条都归 `INVALID_PAYLOAD`：它们是"没说要干什么"，不是"越权"。
真正的越权（拿了本体没有的 zone、或拿整套）才是 `CAPABILITY_ESCALATION`。

## 3. 用例层：`cloneMember`

- **Did**：`team-commands.cloneMember`，`member.cloned` 一条事件；**不传 `roles`**（见 K1）。
- **Evidence**：`team-commands.test.js` 两个新用例——分身继承角色、K4 拦住释放、放掉分身之后本体才能走。
- **Outcome**：done。

## 4. 守卫：K2 看过它红

- **Evidence**：把 `if (!isStrictSlice(...))` 改成 `if (false && …)`
  → `✖ a clone cannot take what the body does not hold (K2)` 与
  `✖ a clone equal to its body is refused`（`pass 221 / fail 2`）；恢复后 `223 pass`。
- **Outcome**：done。

## 5. 一处用例写错（记下来）

第一版克隆用例里，本体只被授予 `frontend`（写集 `src/web/**`），却让分身去拿 `docs` ——
**K2 正确地拒绝了**，红的是我的用例不是代码。修正：本体同时持有 `frontend` + `docs`，
分身再拿 `docs`。这条错得很典型：**"分身拿本体没有的东西"看起来像正常需求**，
所以这个负例值得留着。

## 未验清单（跟着走）

| # | 没验到的事 | 为什么现在还验不了 |
|---|---|---|
| U-6 | 守卫对 fork 子会话是否继承 | 决定批 7 用 `fork` 还是 `createAgent + 子 setup 注册守卫`；**K1–K4 一字不改** |
| — | 真分身 | `sessionRef: null`，`Agents` 仍是 `NoAgents` |
| — | 分身的并发写 | 要有真会话 + 守卫才谈得上；现在只能证明"边界是切片" |
# 修 U-7 · 成员的工具面

- **任务**：让**成员**（以及它的子会话）看不到队长工具。
- **流程**：A（改代码）。
- **已批准**：用户 2026-11-29（"可以，继续做1"），来自 [批 8 §12.2](batch8-tools-and-panel.md) 的 U-7 结论。
- **门禁**：`npm test` 全绿 **且** `dsh_project_check` 12 条全绿。
- **验收**（来自 U-7 的实测）：子会话**不再**看得到 `myteam_create_team` 等队长工具；
  同时成员必须**仍然**看得到 `myteam_report` / `myteam_evidence` 与宿主的基础工具。
- **不做**：Web UI 面板；给成员加"收到消息"的入口（见未验清单）。
- **状态**：已完成（2026-11-29）。`npm test` 406 pass / 0 fail；`dsh_project_check` 12 pass / 0 fail。
  修法落地并在真机里验到"聘任造出真会话 + 写集按会话根解析"；
  **`restrict` 是否真的生效仍待验**（缺一个给成员会话发消息的入口）。

## 1. 摸底：为什么用 deny，不用 allow

- **Saw**：`tools.restrict(filter)` 的契约（`cordis_inspect`）：
  `filter` 是 `{ allow?: string[], deny?: string[] }`，注释写着 "global-tool mask: `allow` (keep only) and/or `deny` (remove)"；
  空 filter、未知名字、scope-local 名字、保留的传输名都会失败；多条 restriction **取交集**。
- **Decided**：用 **`deny`**，不用 `allow`。
  理由：`allow` 要**枚举宿主全部基础工具**（读、写、grep、bash…）才能让成员还能干活，
  而那份清单是宿主的、会随版本变；漏一个，成员就少一样能力，而且没有任何报错。
  `deny` 只需要说出"不要这七个"，其余一律保住——**默认更宽，但只宽在已知安全的那一侧**。
- **Decided**：拒绝清单**由队长工具的名字推出来**，不在两个地方各写一份。
  写两份，迟早有人加了第八个队长工具、忘了加进清单，而那种洞不会报错。
- **Evidence**：`npm test` → `400 pass / 0 fail`（起点）；`git log --oneline -1` → `28e0723`。
- **Outcome**：done。

## 2. `src/app/member-setup.js`：用 `deny` 收紧成员的工具面

- **Did**：`createMemberSetup({ captainToolNames, onWarn })` → 返回 `(agentCtx) => void`，
  在 agent 作用域调 `toolCtx.tools.restrict({ deny: [...队长工具] })`。
- **Decided**：拒绝清单**从 `CAPTAIN_TOOL_NAMES` 单一来源来**（`tools.js` 新增的常量）。
  两个理由：一是成员的 `setup` 要在队长工具**还没构造出来**时就知道名字（构造它需要 `agents`，
  而 `agents` 需要 `setup`——循环）；二是两份手写清单必然漂移。
  测试钉住"`createCaptainTools` 的名字 ≡ `CAPTAIN_TOOL_NAMES`"。
- **Decided**：`setup` **永不抛**，但 `restrict` 失败要**报警告**（`MEMBER_SETUP_RESTRICT_FAILED`）。
  `restrict` 在"未知名字"时会抛——那正好说明清单与注册漂移了，"成员看得见队长工具"这件事必须被看见。
- **Evidence**：`test/member-setup.test.js` 6 个用例；把 `restrict({ deny })` 改成 `restrict({})` →
  `✖ ACCEPTANCE: a member agent gets the captain tools removed by name`（`5/1`），恢复后 `6/6`。

## 3. 真机一跑，抓到一个更严重的问题：项目根不是会话的根

- **Saw**：让 `dev` 里的队长调 `myteam_appoint`，工具返回：

  ```
  PROJECT_NOT_INITIALIZED — project.json could not be read at the project root:
  ENOENT: open 'C:\Users\Hanes\.dsh\profiles\desktop\project.json'
  ```

- **根因**：我在批 8 用 `workingDirectory.defaultDirectory` 当项目根。可它的定义是
  "**部署级兜底**"，真机里就是 `…\.dsh\profiles\desktop`——**不是任何人的工作区**。
  项目根必须**按会话**取：`workingDirectory.get(sessions.get(id))`。
- **Decided**：`runtime` 里 `definitions` / `roles` / `zoneMap` 全部**按根**（`definitionsFor(root)` /
  `rolesFor(root)` / `zoneMap(root)`，各自一个 Map 缓存）。一个进程里可能有多个会话、各自不同的根。
- **Did**：
  - 队长工具收 `rootOf(sessionId)`，每次调用现取根；
  - `appointMember` 接受 `input.roles` 覆盖（角色库也是按根的）；
  - `index.js` 的 `rootOf` = `workingDirectory.get(sessions.get(id))`。
- **一句要记住的**：`defaultDirectory` 这个名字听起来像"默认工作区"，实际是"部署兜底"。
  **名字像什么不代表它是什么**——这条和 `validateProject` 那条是同一类错。

## 4. 真机复验：聘任真的跑通了

同一个沙盒，重启后再跑一次"建队 → 聘任"，两条事件都落盘：

```
team__team-1-a1ba5350__1.json      707 B
member__member-3-44c136ef__1.json  958 B
```

成员事件的内容（节选）：

```json
{ "type": "member.appointed",
  "teamId": "team-1-a1ba5350",
  "roleId": "code-front",
  "sessionRef": { "host": "dsh", "id": "session-2-57e59f05" },
  "writeSet": { "patterns": ["src/web/**"] },
  "actor": { "kind": "captain", "teamId": "team-1-a1ba5350", … } }
```

这一条同时验掉三件此前"未验"的事：

1. **`Agents.spawn` 在真宿主里真的造出了会话**（`session-2-57e59f05`）；
2. **`project.json` 是从会话的根读的**（写集 `src/web/**` 由 zone `frontend` 解析而来，不再去找桌面 profile）；
3. **`actor.teamId` 不再是空串**（上一轮修的）。

**还没验的**：`setup` 里的 `restrict` 是否**真的**让那个成员会话看不到队长工具。
`setup` 没抛（否则 `agents.create` 会失败），但"没抛" ≠ "生效"。
要验它，得有办法给成员会话发一条消息——现在没有那个入口。

## 未验清单

| # | 没验到的事 | 说明 |
|---|---|---|
| — | `restrict` 是否真的生效 | 要能给成员会话发消息；`setup` 不抛只证明调用成功了 |
| — | 子会话是否继承 `restriction` | 守卫继承已验（U-6），限制是否同样继承**没有**验 |
| — | 成员 agent 的 cwd | `createAgents({ cwd })` 现在仍用部署兜底；成员的根应该也是它自己的会话 |
| — | `roles` 的 per-root 缓存会不会串 | 两个会话在两个项目里同时干活时，缓存键是根路径，理论上不会串，但没有实测 |
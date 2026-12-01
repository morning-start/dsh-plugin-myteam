# Caption: 真宿主观测 · 运行 / 知识面板

- Task: 在 `dev` 沙盒里从会话顶栏打开 MyTeam，确认「运行 / 知识」两个标签页与新增工具在真实宿主里可见；不改业务代码。
- Criteria: 面板能从会话顶栏打开；读到 5 个团队 / 4 名成员 / 3 个任务；运行 / 知识标签渲染；本次工具更新新增 9 个；能通过真实会话写入一条 Run / 一条 Knowledge（若模型可用）。
- Gate: CDP 连 `127.0.0.1:3101` 读取 DOM / 截图；`npm test`；`check-project.mjs`。
- Flow: A（代码验证，只读，不改代码）
- Approved: 用户 2026-12-01 在三条下一段中选择「真宿主观测」

## Plan

- [x] 1. 启动 dev 沙盒并打开面板 — 检查：CDP 读到「团队视图」与真实计数
- [x] 2. 检查「运行 / 知识」标签 — 检查：两个空态文案 + 1280×800 截图
- [x] 3. 检查工具更新 — 检查：会话里出现「工具已更新 · 新增 9 个」
- [x] 4. 通过真实会话写一条 Run / 一条 Knowledge — 检查：工具返回原文（第 1 轮被模型传输挡住，第 2 轮补上，见 §6–§7）
- [-] 5. 若有 UI/接线问题，提方案等批准 — 未发现代码问题，没有可提的改动

## 1. 启动沙盒

- Saw: `tmp/sandboxes/dev` 存在；端口 3101 没有监听；`manual.err.log` 里上一次启动是
  `EADDRINUSE 127.0.0.1:3101`，不是配置错误。
- Decided: 不依赖 `dsh_sandbox` 工具（本会话没有），直接用沙盒的 `DSH_HOME` 起同一条 web profile。
- Did: `DSH_HOME=tmp/sandboxes/dev/home; dsh --profile sb-dev --port 3101 --no-open`；
  另起 Edge headless，开 `--remote-debugging-port=9222`。
- Evidence: 进程输出 `dsh web: http://127.0.0.1:3101/?token=…`；CDP `/json` 里页面 title
  `DeepSeek Harness`，URL `http://127.0.0.1:3101/`。
- Outcome: done

## 2. 打开真实面板

- Saw: 侧栏有 `MyTeam`（按钮没有 innerText，只有 `aria-label="MyTeam"`），点侧栏**不会**自动
  `selectPanel`；这是之前已记过的宿主行为。
- Decided: 先打开一个已有会话，再点会话顶栏的「团队」按钮（唯一确定能拿到 `sessionId` 的入口）。
- Did: 点 `建核心队并测子会话工具` → 点 `aria-label="团队视图"`。
- Evidence: 面板读到 `5 个团队 / 4 名成员 / 3 个任务 / 0 个 Run / 0 条知识`，`rev 15`；
  团队列表为修复验证 / 派活验证 / 核心队 / 试验三 / 派活验证2。
  截图：`tmp/panel-runs.png`。
- Outcome: done

## 3. 运行 / 知识标签

- Saw: 左侧栏 5 项（概览 / 任务 / 团队 / 运行 / 知识），点「运行」显示
  `还没有 Run。让队长在会话里调用 myteam_run_create。`；点「知识」显示
  `还没有知识。成员或队长可以用 myteam_knowledge_propose 提案。`
- Decided: 空态是正确的——沙盒里确实没有 Run / Knowledge 事件，不拿示例数据填。
- Did: 两次点击 + 两张 1280×800 截图。
- Evidence: `tmp/panel-runs.png`、`tmp/panel-knowledge.png`；header 同时显示
  `0 个 Run` / `0 条知识`。
- Outcome: done

## 4. 工具更新与真实写入

- Saw: 在会话里发“调用 myteam_run_create / myteam_knowledge_propose”后，宿主提示
  `工具已更新 · 新增 9 个`；旧工具是 9 个，新工具应为 18 个（3 成员 + 15 队长）。
  这正是本次新增的数量，但**提示只给数量，不给名字**。
- Decided: 需要一次真实工具调用才能证明不仅“注册了”，而且“能写”。
- Did: 发两次 prompt；两次都在 `已重试模型请求（5/5）` 后以
  `本轮运行失败 Connection error (TRANSPORT)` 结束，没有产生工具调用。
- Evidence: 会话页文本；`runs:[]` / `knowledge:[]` 在快照里保持为空；没有新增事件。
- Outcome: blocked — 模型传输错误，真实写入路径未验到；不是代码错误。

## 5. 代码判断

- Saw: 面板布局、计数、两个标签、空态、深色/字号都来自真实宿主渲染；没有发现错位、截断或缺数据。
- Decided: 没有可提的代码修复；不为了“有产出”改代码。
- Did: 无。
- Evidence: 两张截图 + DOM 文本。
- Outcome: dropped（无改动）

## 6. 第 2 轮：上一轮为什么连不上模型

- Saw: 沙盒 `sb-dev` 的 `llm-pi-ai` 指向 `http://192.168.0.104:3425/v1`。`Test-NetConnection` 到
  `192.168.0.104:3425` 的 TCP 是 **False**；`/v1/models` 直接「无法连接到远程服务器」。
  上一次的 `Connection error (TRANSPORT)` 就是这条死掉的局域网地址，不是插件、也不是重试次数不够。
- Decided: 根因在沙盒的模型配置，不在仓库。把沙盒指回**本机**网关 `http://127.0.0.1:3425/v1`
  （desktop profile 用的同一个）。只改 `tmp/sandboxes/dev/home/profiles/sb-dev/cordis.patch.yml` 一行，
  不碰仓库代码。
- Did: 改 `baseURL` → 结束旧进程 → 用同一个 `DSH_HOME` 重启 3101 → Edge headless + CDP 打开会话。
- Evidence: 本机网关 `POST /v1/chat/completions`（故意用假 key）返回 200 —— 它是本机路由，不校验 key；
  重启后同一个会话模型能正常起，不再 `TRANSPORT`。
- Outcome: done（根因坐实；上一轮的「等模型可用」有了具体地址）

## 7. 第 2 轮：真实工具写入

- Saw: 发 prompt 后模型先追问两组参数（它读到历史里两条互相冲突的旧消息），面板弹出 2 道选择题；
  选「按最新一条」+「这是通过真实会话写入的提案」再提交。
- Did: 模型依次调用两个工具，没有别的动作。
- Evidence（会话原文）：
  - `myteam_run_create 原始返回：Run 已建（planned）：run-1-1bcc0bb7`
  - `myteam_knowledge_propose 原始返回：知识提案已记录（knowledge-2-077ae096），等队长采纳。`
  - 事件文件落盘：`run__run-1-1bcc0bb7__1.json`（668 B）、`knowledge__knowledge-2-077ae096__1.json`（658 B）
  - 面板 `rev 15 → 17`，头部变成 `1 个 Run` / `1 条知识`
- Outcome: done —— 上一轮被模型传输阻塞的那一步补上了

## 8. 第 2 轮：有数据时的界面

- Saw（运行）：卡片显示 `run-1-1bcc0bb7 / 计划中 / wf-obs`，meta 为
  `定义 rev 1 · 完成条件 rev 1 · 0 / 0 完成 · configRev 1`，副标题只有一个词 `taskMap`；
  点进详情读到 `团队 team-1-b718519c`、`工作流 wf-obs`、`定义 hash obs-1`、创建/更新时间、
  `任务映射 0 个模板键 / 还没有任务映射。`。
- Saw（知识）：卡片 `真机观测知识 / 待采纳 / rev 1` + 正文 + `证据 0`、`来源任务 0`；
  详情读到 `状态 待采纳`、`证据（无）`、`来源任务（无）`、`提案人 队长 team-1-b718519c`、
  `采纳人 —`、`被谁取代 —`、正文。两处空引用都写「无」，没有拿示例内容填。
- Evidence: `tmp/panel-runs-populated.png`、`tmp/panel-run-detail.png`、
  `tmp/panel-knowledge-populated.png`、`tmp/panel-knowledge-detail.png`（1280×800，真实宿主渲染）。
- Outcome: done

界面观察（**没有改代码**，都只是记录）：

1. 空 `taskMap` 时，运行卡片副标题只剩 `taskMap` 一个词，而详情里写的是「还没有任务映射」——卡片上这句没有信息量。
2. 空 `taskMap` 时 meta 仍写 `0 / 0 完成`，读起来像「已经完成」，与「还没映射」矛盾。
3. 运行卡片通栏，知识卡片约 440px 宽，两个标签页的版心不一致（可能是有意的「笔记别写太长」，但没在代码里写明）。
4. 运行详情里 `configRev 1` 孤悬右上角，离其它 meta 很远。

## 9. 第 2 轮发现的真问题（待决定，未改）

- **`run.started` 没有人类入口。** 契约规定它只能由 `kind: 'human'` 触发，队长工具里**故意**没有它，
  面板又是只读的，注册的会话命令只有 `/myteam_panel`。结果是：队长建出来的 Run 永远停在
  「计划中」，人类没有任何地方能点「批准」。
  这不是接线 bug，而是**产品缺口**——要么给人类一条命令 / 一个按钮，要么承认 Run 只能靠外部写事件推进。
  需要设计决定，所以这一轮只记录，不动代码。
- **`src/app/run-commands.js` 的头注释已经过期。** 它写着「所以**这里不提供 completeRun**」，
  但同一个文件里已经有 `completeRun`（§3.15 的 v1 语义）。注释与代码相反，属于文档失真，改法只有删掉那两句。
  同样等批准再动。

## Close

- Gate: `npm test` → **445 pass / 0 fail**，exit 0；`check-project.mjs` → **12 pass / 0 warn / 0 fail**。
- Criteria: 面板打开 ✓；5 团队 / 4 成员 / 3 任务 ✓；运行 / 知识标签 ✓；工具更新 +9（数量）✓；
  **真实写入 Run / Knowledge ✓**（`run-1-1bcc0bb7`、`knowledge-2-077ae096`，事件已落盘、面板可见）。
- Dead ends: 上一轮两次 `Connection error` 的根因是沙盒模型指向死掉的 `192.168.0.104:3425`；
  换回本机网关后一次成功。`/api/commands` 只到会话命令层，仍然不能直接调工具。
- Unverified: 另外 7 个新工具的**逐个名字**（只有「新增 9 个」的数量证据，已实测 2 个）；
  有 taskMap 时的 `n / m 完成` 与任务状态列表；`run.started` / `knowledge.adopted` 的面板呈现（没有入口）。
- Next: 决定 `run.started` 的人类入口（命令还是按钮），再决定 §8 的四个界面细节改不改；
  `run-commands.js` 的过期注释一并处理。
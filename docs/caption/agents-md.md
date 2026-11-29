# AGENTS.md · 让后续开发能接手

- **任务**：把"怎么改这个仓库"写成一份开发文档，并且**把两份文档的读者分开**：README 给用户，AGENTS 给开发者。
- **流程**：B（改文档）。
- **已批准**：用户 2026-11-29（"在项目中补充 AGENTS 文件…注意文档定位"）。
- **判据**：`docs:links`（相对链接必须解析）+ `bundle:files-listed`（每个文件要么打包要么明确排除）都要绿；
  另外**内容必须与代码一致**——写进文档的每条命令、每张表都能在仓库里对上。
- **不做**：不写安装步骤进 AGENTS；不写测试/发布流程进 README；不翻译 README（见未验清单）。
- **状态**：已完成（2026-11-29）。`dsh_project_check` 12 pass / 0 fail；`npm test` 252 pass / 0 fail。

## 1. 摸底：README 还是模板原文，仓库已经跑出去很远

- **Saw**：
  - 根目录**没有** `AGENTS.md`；
  - `README.md` 是生成器留下的模板：第一行写着 "Skeleton… registers config and service entry points only"，
    末尾还有 "Next steps: 替换占位 icon / 填 `locale/en.json`"；
  - 而仓库现在有 33 个源文件、22 个测试文件、252 个用例、12 条项目规则、6 份台账、39 屏设计稿。
- **Saw（可借鉴的骨架）**：`dsh-plugin-creator` 自己的 `AGENTS.md`（11KB）有七节：
  本地怎么跑 / 内容归属 / 目录契约 / 硬约束 / 加新能力的顺序 / 提交前 / 不要做。
  这正是"接手"需要的形状，而且它的第一句就把两份文档的读者分开了。
- **Decided**：按这个骨架写，但**内容全部换成这个仓库的真事**——尤其"硬约束"要写那些
  实际改到过、改错就出事的东西，而不是泛泛的"注意代码质量"。
- **Outcome**：done。

## 2. 分工不是措辞问题：README 里三段本来就是开发内容

- **Saw**：旧 README 有三段与用户无关——`## Checks`（项目规则怎么跑）、`## Releasing`（npm 发布流程）、
  `## Next steps`（换图标、填 locale、跑结构检查）。
- **Decided**：**搬家，不删除**。`Checks` 与 `Releasing` 进 AGENTS（§1 与 §6.1）；
  `Next steps` 里真正影响用户所见的两件（图标、`meta.description`）进 AGENTS §6.2，
  并注明"属产品侧，不是文档"。
- **Did**：README 从 110 行收到 40 行，只留：这是什么、**现在还不能用**、装到哪、怎么确认装上了、
  开发者去 AGENTS。
- **Outcome**：done。

## 3. 写 AGENTS.md：八节，其中两处是"写的时候才发现自己记错"

- **Saw（第一处）**：我一开始写 `dsh_project_check .`，把它当命令行工具。
  它其实是 DSH 的工具，收 `path`；命令行形式是 `node <creator>/scripts/check-project.mjs .`。
- **Saw（第二处）**：`domain` 层被门禁禁止 `fs`/`path`/`child_process`，但**允许** `node:crypto`
  （`role.js` 要算内容 hash）。文档里不写清，接手的人会以为域里连 crypto 都不能用。
- **Did**：八节 —— 本地怎么跑 / 内容归属 / 源码分层 / 硬约束七条 / 加新能力的顺序 / 提交前 /
  不要做 / 现在到哪了。硬约束表里每一条都写了"破了会怎样"，而不是只写"要遵守"。
- **Outcome**：done。

## 4. 门禁抓到一处，而且它证明了自己会红

- **Saw**：加完 `AGENTS.md` 立刻红：
  `FAIL bundle:files-listed: not covered by package.json "files": AGENTS.md`。
- **Decided**：**排除，不打包**。两个理由：
  1. 它是仓库的运作文档，装包的人不需要；
  2. 更实际的——一份写着"不要做 X"的开发指令如果躺在用户的 `node_modules` 里，
     agent 有可能把它当成本项目的规则读进去。
- **Did**：`checks.json` 的 `bundle:files-listed.exclude` 加 `AGENTS.md`。
- **Evidence**：加之前 `11 pass / 1 fail`（`AGENTS.md` 未覆盖）；加之后 `12 pass, 0 warn, 0 fail`。
  **这条门禁的"会红"不是我造的，是它自己先红的**——比造一个更可信。
- **Outcome**：done。

## 5. 收口

- **Evidence**：
  - `dsh_project_check({ path: "." })` → `12 pass, 0 warn, 0 fail`（`docs:links` 也过：AGENTS/README 里的
    `README.md` / `AGENTS.md` / `docs/02-…` / `docs/contracts/…` 全部解析得到）；
  - `npm test` → `252 pass / 0 fail`，退出码 `0`（这次没动代码，但改了 `checks.json`，所以要跑）。
- **Outcome**：done。

## 未验清单

| # | 没做 / 没验 | 说明 |
|---|---|---|
| 1 | README 仍是**英文** | 仓库其余文档是中文。公开 README 换语言是产品决定，不该由我在一次"补 AGENTS"里顺手改 |
| 2 | 没写**卸载**步骤 | 我没实际卸载过一次，写出来就是猜；宁可缺一段，也不写未验的命令 |
| 3 | AGENTS §8「现在到哪了」**会过期** | 已在该段末尾写明"以 `docs/caption/` 最近一份为准"，但它终究要人记得改 |
| 4 | 用户视角的"这个插件到底解决什么"只写了两句 | 真正的场景说明在 `docs/02`，README 不重复；等有可点的功能再补 |

## 6. 追加：README 改成中文（用户当场批准）

- **Saw**：第 5 条里我把"README 仍是英文"记为未验项，并提了两个方向。仓库其余文档（`docs/` 18 份、
  `AGENTS.md`、6 份台账）**全是中文**，只有 README 是生成器留下的英文。
- **已批准**：用户 2026-11-29（"可以，改吧"）。
- **Decided**：**重写，不逐句翻译**。旧英文版有几句是模板腔（"risks a host that boots with a broken
  composition"），直译过来会变成译文腔；按用户视角重说一遍更短也更准。
- **Did**：README 40 行 → 36 行，结构不变（这是什么 / 当前状态 / 带来什么 / 安装 / 确认装上了 / 开发看 AGENTS）。
  命令块、`DSH_ALLOW_LOCAL_PLUGIN_INSTALL=1`、`dsh_sandbox { … }` 这些**原样保留**——命令不是文案。
- **Evidence**：
  - `dsh_project_check({ path: "." })` → `12 pass, 0 warn, 0 fail`（`docs:links` 覆盖）；
  - `npm test` → `252 pass / 0 fail`，退出码 `0`；
  - 编码抽查：`U+FFFD` 计数 0，`角色管理` / `沙盒` 都在——上一次 PowerShell 往返把中文写坏过，所以这次显式验。
- **Outcome**：done。

### 顺带留下的一条口径

以后新增用户可见的文案（README、`locale/*.json`、面板文案）**默认用中文**；
英文只出现在代码标识符、命令、和必须与外部系统对齐的地方（包名、`action` 名、环境变量）。
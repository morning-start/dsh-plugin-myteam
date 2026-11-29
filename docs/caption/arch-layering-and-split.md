# 分层门禁 + 拆 projection

- **任务**：把"纯函数层不许 import 端口/适配器"从口头约定变成门禁；再按实体把已经 581 行的 `projection.js` 拆开。
- **流程**：A（改代码）。文档同步作为每一步的最后一段。
- **已批准**：用户 2026-11-29 批准第 1 条与第 3 条（"1和3"），来自对参考项目 `E:\Workplace\extension\dsh-myteam` 的审计结论：它有方向性分层检查器而我们没有；它最大的单文件 787 行是教训。
- **门禁**：`npm test` 全绿 **且** `dsh_project_check` 全绿（现在是 12 条规则，新增 `arch:layers`）。
- **不做**：不动任何业务语义；不改端口清单；不碰文档里的模型（只补源码分层这一段）。
- **状态**：进行中。

## 1. 摸底：这条规则现在一条都匹配不到

- **Saw**：`import-boundary` 按**第一段目录名**判层（读 `dsh-plugin-creator/docs/CHECKS.md`）。
  而我们 17 个源文件**全平铺在 `src/` 下**，第一段是文件名，不属于任何层。
  照抄一条 `"layers": {...}` 到 `checks.json`，结果会是"0 violations，全绿"——**一条都没检查**。
- **Decided**：先把层起好名（目录），再加规则。否则加的是安慰剂。
  目录即层：`kernel` / `domain` / `ports` / `app` / `adapters`。
- **Did**：写了一次性 codemod（`tmp/codemod-layers.mjs`，不入库）——先按**旧路径**解析并重写所有相对说明符，再 `git mv`。
  这样每个文件移动到新位置后，它的相对路径才是对的；反过来先 mv 再改，解析基准就丢了。
- **Evidence**：`node tmp/codemod-layers.mjs` → `files scanned: 32 / rewritten: 26 / specifiers: 113`；
  `git mv` 15 个文件，退出码 0；`npm test` → `185 pass / 0 fail`，exit 0。
- **Outcome**：done。

## 2. 门禁：三个维度都造过违规，都红过

- **Saw**：`layers` 只写了四个键（`kernel`/`domain`/`ports`/`app`），没有 `adapters: []`。
- **Decided**：先按这个配置跑一遍红线证明——结果**方向违规没被报**。
- **Evidence**：
  - 造 `src/domain/__probe.js` 里 `import { createEventStore } from '../adapters/event-store.js'`
    → `arch:layers` 报 **`1 pass, 0 fail`**（没抓到）。
  - 补上 `"adapters": []` 这个键 → 同一文件立刻报
    `domain must not import adapters (../adapters/event-store.js)`。
- **Outcome**：done，并且记下一条坑：**`layers` 的键才是"已知层"的注册表**，目标层不是键就静默放过。
  这条已写进 `04 §5.2`。
- **另外两个维度**（各造一次，各红一次）：
  - 内置模块：domain 里 `import ... from 'node:fs'` → `domain must not import fs`；
  - 外部包：domain 里 `import lodash from 'lodash'` → `domain must not import the package lodash`。
- **注意**：一个文件里同时有两种违规时报告只给**第一条**，所以证明必须一次只造一种。
- **Evidence**：删掉探针后 → `dsh_project_check` → `12 pass, 0 warn, 0 fail`；`npm test` → `185 pass`，exit 0。
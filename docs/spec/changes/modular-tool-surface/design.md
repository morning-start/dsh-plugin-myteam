# Design: modular-tool-surface

## 现状

`src/app/tools.js`（约 1500 行）同时承担四件事：

1. **共享执行器**：`prepare()`（刷新投影 + 解析主体 + 授权）、`build()`（参数、`output.render`、异常转值）、`failure()`。
2. **成员工具 6 个**：`myteam_report`、`myteam_evidence`、`myteam_knowledge_propose`、`myteam_memory_note`、`myteam_clone_self`、`myteam_collect_reports`。
3. **队长工具 30 个**：初始化、名册、任务队列、运行、知识、记忆、副作用。
4. **领域解析与编排**：角色解析（项目 → 全局回退）、冷会话换绑、工作单组装（含 hindsight 经验）。

第 4 件里已经抽走了两段（角色解析、`appendOne`），剩下的是工具本身与装配。

## 方案

新增目录 `src/app/tools/`：

| 文件 | 内容 |
|---|---|
| `context.js` | 唯一的共享执行器：`createToolContext({ failure, text })`、`prepareFor(role)`、`buildTool()`、`createCatalog()` 所需的公共件 |
| `catalog.js` | `TOOL_CATALOG`：36 条 `{ name, domain, role }`（`role` = captain / member）；`catalogNames(role)` |
| `member.js` | 6 个成员工具 + `createMemberTools(deps)` |
| `team.js` | `myteam_init`、建队、聘任、暂停 / 恢复 / 释放 / 归档 |
| `task.js` | 任务创建 / 依赖 / 指派 / drain / 裁决 / 完成 / 打断 / 撤销 / 取消 / 归档 |
| `run.js` | Run 的四个工具 |
| `knowledge.js` | 知识四条 |
| `memory.js` | 记忆三条（队长侧的 open / write / archive） |
| `effect.js` | Effect 两条 |

`src/app/tools.js` 变成**只有转出口**的薄壳：`export { createCaptainTools, createMemberTools } from './tools/index.js'`，
保持现有 import 路径（`src/app/tools.js`）不变——测试、`index.js`、`member-setup.js` 都不用改。

装配顺序：`tools/index.js` 里 `createCaptainTools(deps)` 依次调用各域工厂，用同一个共享执行器；
成员工具由 `createMemberTools(deps)` 给出。工厂之间不互相 import。

## 被否决的替代方案

| 方案 | 为什么不选 |
|---|---|
| 保持单文件，用分区注释与空行分隔 | 没有隔离：合并冲突与"评审看不到动了哪块"照旧；目录也无从测试 |
| 一个工具一个文件（36 个） | 每个文件只剩 30–80 行，跨文件跳转成本大于收益；36 个文件的样板（描述、参数、render）会淹掉逻辑 |
| 用 JSON / YAML 清单生成工具 | 参数 schema 与 render 文案无法在清单里表达，生成器会把 JSDoc 与条件判断挤到字符串模板里，更难读 |
| 按层拆（domain 校验 / app 编排 / 适配） | 同一个工具的三层会散在三处，读一个工具要开三个文件；现在 app 层已经承担编排，再拆只会增加跳转 |

## 会破坏什么

- **深路径 import**：仓库里若有直接 import `../src/app/tools.js` 之外路径的（例如未来 `tools/*`），拆完路径会变；
  当前只有 `index.js`、`member-setup.js`、`member-role.js` 与测试引用 `src/app/tools.js`，薄壳保持它们不变。
- **重复的执行器**：如果每个域工厂各自实现 `prepare` / `build`，失败形状会分叉——由"共享执行器只有一份"这条要求兜住，
  对应测试：任意域工具抛错都得到 `INTERNAL`。
- **目录漂移**：搬工具时漏一条或名字写错，注册集合与目录不一致——由目录测试兜住，且它会点名是哪个工具。
- **行为漂移**：搬家时误改条件、参数默认值、render 文案——由全量单测（577）+ 真机工具数（36）+ 失败文案抽查兜住。

## 迁移与回退

- 一次搬一个域，每搬完一个域跑全量门禁；失败就 `git checkout` 该域改动，不带着红继续搬。
- 薄壳保留到全部搬完后再切换实现（先加转出口，再逐个替换内容），保证任何时候都能回到单文件状态。
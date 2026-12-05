# Design: client-module-split

## 约束（查过，不是猜的）

`dsh-doc` 的 `references/ui-plugin.md` 写明：浏览器产物是**一个**注册 lazy factory 的 `client.js`
（id = 包名，React 来自浏览器模块表），"compiled sources use the deployment's Client build tooling to emit this format"。
换句话说：

- 宿主只认 `package.json` 的 `./client` 这一份产物；
- factory 里的 `require` 只能拿到浏览器模块表（`react` 等），**不能用相对 import 加载同包的其它文件**；
- 仓库现在是"零依赖、无构建步骤"，没有能产出该格式的构建工具。

所以"拆源文件"必须配一个**生成单文件产物**的步骤，否则拆出来的模块宿主根本加载不到。

## 方案

```
client/
  entry.js          window.__ModuleLoader__.load + factory(require)：只做注册与装配
  runtime.js        宿主调用封装：execute('/myteam_panel')、命令 action、{ok,value} 解包
  state.js          会话 id、快照缓存、轮询、错误/加载状态
  nav.js            NAV / BUCKETS / 图标 / 文本常量
  theme.js          样式表（STYLE_ID + CSS 字符串，运行时注入一次）
  format.js         纯格式化：时间、hash 短写、计数、chips 文本
  components/       跨页复用：卡片、chip 条、InstructionCard、空态、错误卡、骨架
  views/            每页一个文件：overview / approval / tasks / task-detail / task-lanes /
                    runs / team / roster / member-detail / role-detail / knowledge / memory /
                    definitions / global-library / settings / audit
scripts/build-client.mjs   零依赖拼接：按依赖顺序把模块包进同一个 factory，产出 client.js
```

- **生成方式**：每个模块是 `export function ...` 的纯 ESM；`build-client.mjs` 读模块、剥掉 `import/export`、
  按拓扑顺序拼接，套上原有的 `window.__ModuleLoader__.load({ id, factory(require) { … } })` 外壳，
  再写入 `client.js`。React 仍由 factory 参数提供，模块内统一用注入的 `h`（不直接 `require('react')`）。
- **测试方式**：视图模块导出 `render(props, h)`，测试用假 `h`（返回 `{type, props, children}` 树） +
  快照 fixture 断言基线标记；不需要 jsdom、不需要浏览器。
- **生成物与源码同仓**：`client.js` 继续提交（宿主与发布流水线不需要跑构建）；门禁里加一步
  `node scripts/build-client.mjs --check`——重新生成到内存并与磁盘比较，不一致就红并指出 `client.js` 过期。

## 被否决的替代方案

| 方案 | 为什么不选 |
|---|---|
| 原生多文件 ESM（`import './views/tasks.js'`） | 宿主只认单入口、模块表只给 react 等；相对 import 在 factory 里不可用，拆了也加载不到 |
| 引入打包器（esbuild / rollup / vite） | 与"零依赖、无构建步骤"正面冲突（多一套工具链、锁文件、CI 步骤）；为了 4139 行付这个代价不值 |
| 只抽纯函数（格式化 / 常量）保留单文件 | 只减几百行，10 个视图与 25 个组件还在同一个工厂里，评审与冲突问题没解决 |
| 多次 `window.__ModuleLoader__.load` 注册多个 id | 文件加载顺序、缓存与卸载由宿主控制，插件无法保证；而且宿主只拉 `./client` 一个文件 |
| 按屏拆成 39 个文件 | 每页一个文件是对的，但组件也一刀切拆成 39 份会把样板（标题/空态/表格）复制得到处都是；组件按复用面拆 |

## 会破坏什么

- **AGENTS 的「零依赖、无构建步骤」**：改成"唯一构建产物是 `client.js`，由仓库内 `scripts/build-client.mjs` 生成"；
  依赖仍为零，新增的是一步可复现的本地命令（不是打包器）。
- **`client.js` 不能手改**：它变成生成物；门禁会拦"改了模块没重新生成"，但不会拦"手改生成物后没同步模块"——
  后者靠 `--check` 的反向验证（生成物 ≠ 模块拼接结果）。
- **样式与 class 名**：CSS 字符串搬进 `theme.js`，class 名必须逐字保留（真机基线截图比对）。
- **旧缓存**：快照缓存键、轮询间隔、localStorage 键（如有）保持不变；`STYLE_ID` 不变，避免热更新时双份样式。
- **发布包**：`package.json` 的 `files` 需要加入 `client/`（源码随包），或者把 `client/` 从 `files-listed` 排除；
  选前者——源码可见，便于用户审计。
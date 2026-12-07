# 按新规范重查：包体审计（2026-12-07）

- **触发**：用户更新了 `dsh-plugin-creator` 的规范与工具（新增「包体审计」这一层）。
- **做了什么**：用新工具重跑三条门禁，按 `dsh-plugin-fix-error` 的流程逐条处理新发现的 fail / warn。
- **结论**：**0 fail**；两条 warn 保留并说明理由；两条 manual 项记为发布前待办。

## 1. 首跑结果

```text
dsh_project_check   12 pass / 0 warn / 0 fail
dsh_plugin_check    17 pass / 4 warn / 1 fail
npm test            713 pass / 0 fail（末尾 build-client --check: up to date）
```

`dsh_plugin_check` 是**包体层面**的体检，和项目规则看的不是一回事：它扫会被发布出去的东西
（作者账户路径、凭据形状、清单形状、注入声明、会话消息身份…）。

## 2. 逐条处理

| 规则 | 首跑 | 现在 | 做了什么 |
|---|---|---|---|
| `privacy:home-paths` | **fail ×13** | pass | 三份台账里的 `C:\Users\<账号>` 换成 `<home>`；`home/storages` 这类 **DSH_HOME 子目录**被规则当成用户家目录（规则匹配的是「斜杠 + home + 斜杠 + 段名」），文档里那种写法统一改成 Windows 反斜杠 |
| `privacy:machine-paths` | warn ×11 | pass | `E:\Workplace\...` 换成 `<repo>` / `<workspace>` / `<other-checkout>` |
| `session:message-identity` | warn ×1 | pass | `test/integration/member-log-command.test.js` 的 fixture 压成一行并补 `id` |
| `patch-scope` | warn | warn（保留） | `myteam-client` 是**profile 级**的客户端入口行；preset 里的插件行不会把客户端带上去（实测过，面板整个消失）。这条 warn 描述的是设计取舍，见 AGENTS §8 |
| `security:capabilities` | warn | warn（保留） | 信息性：它列出插件能读环境、写文件、跑命令。这是这个插件的本质，不是缺陷 |

## 3. 规则的一个盲点（记给 creator 那边）

`session:message-identity` 的扫描方式：对含 `role: 'assistant'` 的那一行，取**同一行内**
从 `{` 到 `}` 的切片，再要求切片里有 `id`。所以：

- 单行字面量 `{ id, role, content }` → 能看见 `id`，通过；
- **跨行对象**（`message: {` 换行 `role: ...` 换行 `id: ...`）→ 切片是空的，**永远判失败**，即使 `id` 就在上一行。

我这次是**压成一行**绕过去的（顺带更贴近真实事件：真事件必带 id）。
但如果有人坚持多行写法，会得到一条无法用"加 id"解决的失败——建议 creator 那边把切片范围放宽到
「向前找到最近的 `{`、向后找到配对的 `}`」，并加一条先红后绿的多行用例。

## 4. `dsh_plugin_adopt`（plan）的两条 manual

```text
patch:drift        cordis.patch.yml 覆盖了宿主自带的 preset 块；DSH 升级后可能过期，发布前要重新同步并 diff
standard:market.json  没有市场条目文件；要上架市场才需要，否则入口要手写且会漂
```

第一条是真待办（我们确实复制了一份 preset 块），但**只能在 DSH 升级时做**——不是现在。
第二条在决定"上市场"之前不做。

## 5. 门禁（收口）

```text
npm test            → 713 pass / 0 fail           (exit 0)
dsh_project_check   → 12 pass / 0 warn / 0 fail   (exit 0)
dsh_plugin_check    → 20 pass / 2 warn / 0 fail   (exit 0，两条 warn 已在 §2 写明理由)
```

`dsh_plugin_adopt --mode plan` 另外确认：**标准文件都在**（不用补），只有上面两条 manual。
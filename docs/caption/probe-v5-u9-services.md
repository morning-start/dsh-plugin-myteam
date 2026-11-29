# 探针 v5 · U-9 结案，并摸到三个服务的真实表面

- **任务**：在沙盒里把 U-9（`KvTable` 真实方法名、残留 `.tmp` 是否污染 `keys()`）验掉；
  顺便把批 7 要用到的服务方法名列出来——**不猜 API**。
- **流程**：C/D（探针；不改产品代码）。
- **已批准**：用户 2026-11-29 起了沙盒并加了模型（"可以，那你先给一个启动沙盒的命令，我来填模型" / "已添加"）。
- **判据**：探针把结果写成 JSON，**结论来自实测输出**，不是推断。
- **不做**：不碰 `src/`；不动 `index.js`；探针插件本身在 `tmp/probe-plugin/`（已 gitignore）。
- **状态**：已完成（2026-11-29）。结论已写进 [08 §4.1–4.3](../architecture/08-存储探针报告.md)。

## 1. 摸底：沙盒连的不是我们的仓库

- **Saw**：`probe` 沙盒的 profile 依赖的是 `link:E:/Workplace/AI/dsh-myteam/tmp/probe-plugin`，
  不是本仓库——它是早先做存储探针时留下的独立插件，已经回答过 U-1..U-5。
- **Saw**：模型已经加好了（`cordis.patch.yml` 里 `magpie` + `workbuddy/deepseek-v4.1-flash`），
  凭据落在沙盒自己的 `home/.credentials.yaml`。
- **Decided**：**不动它的依赖指向**。这一轮要的是"摸清宿主"，探针插件正好是干这个的；
  等批 7 要测我们自己的插件时再指过来。
- **Outcome**：done。

## 2. 第一次跑：拿到服务表面，KV 那段跑在关域之后

- **Saw**：`agents` **没有 `fork`**；分叉在 `sessions.fork`。`tools` 有 `guard` 与 `checkGuards`。
  `workspaceChanges` 只有 `summary` / `diff`。
- **Saw（我的错）**：KV 那段插在了 `domain.close()` 之后，报 `domain 'myteam_probe_b' is closed`。
  **这不是宿主的毛病，是我把探针的顺序写错了**——一个"已关闭"的域拒绝 `table()` 本来就是对的。
- **Did**：把 KV 段挪到 close 之前，重启，再读。
- **Outcome**：done。

## 3. U-9 结案

| 问题 | 实测答案 |
|---|---|
| `KvTable` 方法名 | `get entries keys size put delete deleteMany update`（+ 内部 `emitPut`/`emitDeleted`） |
| `size` 是属性还是方法 | **属性**（`typeof kv.size === 'number'`）——我们适配器写的就是属性，**对上了** |
| 窄接口用的四个方法在不在 | `get/put/keys/delete` 全在，**15 行 shim 不用写** |
| 残留 `.tmp` 会不会进 `keys()` | **不会**（只手写了一个 `.deadbeef….tmp` 进 events 目录，`keys()` 仍只返回真记录） |
| 会不会改变 `size` | **不会**（1 → 1） |
| `get('.deadbeef….tmp')` | `undefined`，不抛错 |

**结论**：宿主按"点开头的文件"把它忽略掉。所以 `scanAll` 不需要为残留设防，崩在中途也不会
变成一条假记录；U-5 的清理仍然值得做，但那是磁盘卫生，不是正确性问题。

## 4. 顺手摸到的三条（其中两条会改设计）

1. **分身走 `sessions.fork`**，不是 `agents.fork`。这半条决定了 D3″ 的写法。
2. **`tools.guard` 真的存在**（还有 `checkGuards`），所以 F15 能挂成真守卫，不必写成包装层。
3. **`workspaceChanges.summary(sessionId, seq)` 是按单个 seq 的**，没有区间查询；
   而 `sessions.currentSeq` **不存在**。两条合起来意味着：**T9 的 `[fromSeq, toSeq]` 现在既没有来源、
   也没有直接可用的区间读法**。详见 08 §4.3（U-12 / U-13）。

## 5. 这次探针改了什么（产品侧）

- 只改文档：`08` 的 §4.1（U-9 结案）、§4.2（服务表面）、§4.3（U-12/U-13）。
- **代码一行没改**，因为改 `ChangeLog` 的签名需要先定"逐 seq 并集"还是"换一种信号"，
  那是设计决定，不该在探针这一轮顺手做掉。
- 顺带把 08 里过期的"阻塞批 3"改成"阻塞批 7"——批 3 早就做完了。

## 未验清单（跟着走）

| # | 没验到的事 | 阻塞什么 |
|---|---|---|
| U-6 | `tools.guard` 对 fork 子会话是否继承 | **批 7 的分身**。要起真会话、挂守卫、让子会话写越界文件 |
| U-7 | 子会话里成员工具面是否只有我们注册的那些 | 批 7 的工具面 |
| U-12 | 一次 attempt 会跨多少个 seq（逐 seq 并集的成本） | `ChangeLog` 适配器的可行性 |
| U-13 | 会话当前 seq 从哪读（`sessions.get` 的活条目？`messageProjections`？） | **T9 的 `fromSeq` 来源**，没有它越界核对只能退化成整段历史 |
| U-8 | strict 模式下坏记录的真实表现 | 不挡任何批（现有实现已按"加载时校验"写） |

**下一步**（需要人参与，不是我能单方面推进的）：U-13 得在沙盒里起一轮真会话，看
`sessions.get(id)` 返回什么、里面有没有 seq。

## 6. 追加：U-12 / U-13 也测出来了（用 CDP 自己驱动页面）

- **已授权**：用户 2026-11-29（"你自己处理就好dsh web用cdp就好了"）。
- **做法**：`dsh_plugin_ui` 连沙盒页面 → 往输入框里打字 → 点"发送消息" → 会话真的建起来了
  （`sessions.list()` 从 0 变 2）→ 再让 agent 在工作区里真写一个文件 → 常驻探针把服务调用结果落盘。
- **改了什么**：探针加了一个 `setInterval` 观察器（1.5s 一次），把 `sessions.list/get`、
  `seq` 的取值、`workspaceChanges.summary(seq)` 的结果写进 `myteam-probe-watch.json`。
  **产品代码一行没动。**

### U-13 的答案：`sessions.get(id).seq` 是**数字属性**

```
session-dedb4eab-…  seq = 37
```

它是 getter，不是方法——我第一次按"方法"调，得到 `not a function`，
才把 `protoTypes` 打出来看清类型。**一个 `typeof` 的误判差点让我写出一条错的适配器。**

配套：`sessions.list()` 返回 id 数组；活对象有 `eventAt()/snapshotEvents()/ownEvents()/isOwnSeq()`；
会话 `log` 是 `{type, seq, time, data}` 从 0 起；**进程重启后会话仍在**。

### U-12 的答案：`summary(sessionId, seq)` 按单 seq 查，没变更返回 `undefined`

真写了一个文件之后（seq 35）：

```
{ turn: 2, cwd: '…\\workspace',
  files: [{ path: 'probe-change.txt', added: 1, deleted: 0 }],
  total: 1, added: 1, deleted: 0,
  snapshot: { before: '88e066f8…', after: '88e066f8…' } }
```

扫 0..37，**只有 seq 35 有值**，其余 `undefined`——"没有变更"和"没查"因此能分开。
`files[].path` 是相对 `cwd` 的工作区路径，形状与写集 pattern 一致。

→ `ChangeLog.changedFiles(session, from, to)` = **逐 seq 调 summary 求并集**。
端口签名不用改，改的是适配器。代价 O(区间长度) 次调用，**这个成本要在批 7 实测一次**。

## 7. 这一轮的方法学（值得留下）

1. **不猜 API**：`Object.getOwnPropertyNames(原型链)` 一次就拿到真实方法表。
2. **类型也要实测**：`seq` 在方法表里出现，但它是 getter。`typeof` 必须问。
3. **要看到"成功路径"的返回，得先制造一次成功**：`summary` 在没改文件的 seq 上返回 `undefined`，
   只在真写了文件之后才给出形状。
4. 探针把结果写 JSON 落盘，**用 `node -e` 读**，比在控制台里翻输出可靠。
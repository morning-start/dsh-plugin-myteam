# 测试怎么放

三层按「需要多少真实东西」分，**不要**按"文件名顺手"放。

| 目录 | 放什么 | 判据 | 命令 |
|---|---|---|---|
| `unit/` | 纯规则：`domain/`、`kernel/`、不碰 IO 的 `app/` 规则 | 不 import `src/adapters`，不 import `node:fs` / `node:os` / `node:path` | `npm run test:unit` |
| `integration/` | 适配器、`runtime`、用例层写事件、工具注册、面板快照 | 会碰存储 / 宿主替身 | `npm run test:integration` |
| `real-host/` | 只有真宿主能验的检查：脚本 + 步骤文档 | 需要沙盒跑出来的事件存储 | `node test/real-host/check-delivery.mjs <事件目录>` |
| `fakes/` | 三层共用的替身（端口、事件、KV、宿主） | —— | 由上面三层引用 |

全量：`npm test`（只跑 `**/*.test.js`，`real-host/` 的脚本不会被当成测试）。

## 新增一个测试前先问

1. **它需要宿主吗？** 需要 → `integration/`；只是规则 → `unit/`。
2. **它需要真的 dsh 吗？** 需要 → 先照 [real-host/README.md](real-host/README.md) 在沙盒里跑，
   把可机读的判据做成 `real-host/*.mjs`，把步骤与证据模板写进那份 README。
3. **它有负例吗？** 这个仓库的规矩是至少一条（§6 `AGENTS.md`），新增守卫要看过它红。

## 目录里不要出现

- 从 `../src/...` 直接引用但文件名带 `.test.js` 的"探针"——探针放 `tmp/`，不提交。
- 需要网络、需要已有沙盒状态才能跑的 `*.test.js`——那会让 `npm test` 在别人机器上必红。
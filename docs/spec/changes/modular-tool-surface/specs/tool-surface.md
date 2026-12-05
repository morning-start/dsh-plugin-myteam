# Delta: tool-surface

> 这是本仓库的第一份 spec。`docs/spec/specs/` 原先不存在，由本次变更建立
> `specs/tool-surface.md`（最终状态）。因此下面三条都标记为 ADDED——没有旧文本可引用，也没有可 REMOVE 的条目。

## ADDED Requirements

### Requirement: 工具契约稳定
The system SHALL expose exactly the documented tool catalogue to a MyTeam preset session: 30 captain tools and 6 member tools, and SHALL keep each tool's name, parameter schema, and failure shape unchanged across refactors.

#### Scenario: 队长会话的工具面
- **WHEN** a session starts with the MyTeam preset and resolves to a captain
- **THEN** the registered tool names equal the 30 captain entries in the catalogue, and none is missing or renamed

#### Scenario: 成员会话的工具面
- **WHEN** a session starts with the MyTeam preset and resolves to a member
- **THEN** the registered tool names equal the 6 member entries in the catalogue, and no captain tool is registered

#### Scenario: 失败形状不变
- **WHEN** a tool call fails
- **THEN** the returned value carries `ok: false` with a `code` and `message`, and its rendered text begins with `<tool name> 失败：<code> — `

### Requirement: 领域隔离装配
The system SHALL assemble each tool domain (member, team, task, run, knowledge, memory, effect) from its own module, so that one domain's tools can be constructed without constructing another domain's tools, while identity resolution, failure mapping, and render formatting exist in exactly one shared executor.

#### Scenario: 单独装配一个领域
- **WHEN** the team-domain factory is called with the shared executor and its dependencies
- **THEN** it returns only team-domain tools, and constructing it does not construct tools of any other domain

#### Scenario: 共享执行规则只有一份
- **WHEN** any domain tool is invoked through the shared executor and throws
- **THEN** the result is `{ ok: false, code: 'INTERNAL', message: <thrown message> }`, produced by the shared executor rather than re-implemented per domain

### Requirement: 单一工具目录
The system SHALL have one catalogue that declares every tool's name and owning domain, and the registered tool set SHALL be exactly the catalogue; any drift SHALL fail a check that names the offending tool.

#### Scenario: 注册与目录漂移
- **WHEN** a tool is registered but absent from the catalogue, or present in the catalogue but not registered
- **THEN** the catalogue check fails and names the offending tool

#### Scenario: 目录与参数一致
- **WHEN** the catalogue check runs against the registered tools
- **THEN** every entry's tool name and parameter schema match the registered definition
# Delta: project-scope

## ADDED Requirements

### Requirement: 项目级运行态按工作区隔离

The system SHALL keep every project-scoped datum (the event log, the folded projection, the tool guard,
`project.json`, and `roles/*.json`) inside the workspace's own `.myteam/` directory, so that two
workspaces never see each other's teams, members, tasks, or audit trail.

#### Scenario: 两个工作区互不可见
- **WHEN** the user creates a team in workspace A and then opens workspace B in the same process
- **THEN** workspace B's panel reports zero teams, zero members and `rev 0`, while workspace A still reports the team it created

#### Scenario: 事件落盘位置
- **WHEN** a captain creates a team in a workspace
- **THEN** the event file appears under `<workspace>/.myteam/events/` and no new event is written to the profile storage domain

#### Scenario: 宿主重启后仍在
- **WHEN** the host is restarted and the same workspace is opened again
- **THEN** the panel re-folds the same projection from `<workspace>/.myteam/events/` and shows the same team, member count and revision

### Requirement: 旧布局一次性迁移

The system SHALL copy an existing legacy layout (`<workspace>/project.json` and `<workspace>/roles/*.json`)
into `<workspace>/.myteam/` the first time a workspace is opened, SHALL leave the legacy files untouched,
and SHALL NOT copy again once the migration marker exists.

#### Scenario: 首次打开旧工作区
- **WHEN** a workspace still has `project.json` at its root and `.myteam/.layout.json` does not exist
- **THEN** `project.json` and each `roles/*.json` are copied into `.myteam/`, `.layout.json` is written, and the legacy files remain

#### Scenario: 第二次打开不重复迁移
- **WHEN** the workspace is opened again with the marker present
- **THEN** no file is copied again and edits made to `.myteam/project.json` afterwards are not overwritten by the legacy copy

### Requirement: 写入守卫按工作区判定

The system SHALL evaluate a member's write and read boundaries against the projection of the workspace
that owns the calling session, and SHALL let a session whose workspace has no such membership write freely.

#### Scenario: 越界写入被拒
- **WHEN** a member of workspace A writes outside its write set while other workspaces exist in the same process
- **THEN** the write is denied with the existing out-of-scope reason naming the allowed zones

#### Scenario: 别的工作区的会话
- **WHEN** a session in workspace B (which has no such membership) performs the same write
- **THEN** the write is allowed, because workspace B's projection does not know that member
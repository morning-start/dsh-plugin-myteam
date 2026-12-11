/**
 * 面板快照 fixture：结构与 `buildPanelSnapshot` 的真实输出同形。
 *
 * 基线取自 2026-12-05 的 dev 沙盒（docs/caption/client-baseline-2026-12-05.md）：
 * 1 个团队「内置队」、4 名成员、3 个任务（2 可开工 + 1 进行中）、rev 22。
 * 视图测试只读它，不碰宿主。
 */

export function makeSnapshot(overrides = {}) {
  const role = (name, purpose, allow, patterns) => ({
    name,
    purpose,
    allow,
    deny: [],
    skills: [],
    writeZones: patterns,
    hash: 'sha256:765e5172e7647c00d145333f7441e8f15dd3aa7f0ed8b146c6f5fc512efee746',
  })
  const members = [
    {
      id: 'member-5-987875e6', teamId: 'team-1-1a2b3c4d', roleId: 'product', instanceName: '需求负责人',
      status: 'active', gen: 1, generation: 1, depth: 1, parentId: null, children: 0, hasSession: true,
      sessionId: 'session-2-aaaa1111', violations: 0, patterns: ['docs/product/**'], doing: null,
      readSet: { wildcard: true, patterns: [] }, role: role('需求负责人', '把要做什么、为谁做、怎么算完成写成能被验收的条目。', ['read', 'glob', 'grep', 'write'], ['docs/product/**']),
      roleHash: 'sha256:765e5172e7647c00d145333f7441e8f15dd3aa7f0ed8b146c6f5fc512efee746',
    },
    {
      id: 'member-5-987875e6b', teamId: 'team-1-1a2b3c4d', roleId: 'engineer', instanceName: '工程师',
      status: 'active', gen: 2, generation: 2, depth: 1, parentId: null, children: 1, hasSession: true,
      sessionId: 'session-1-f0c5c102', violations: 0,
      patterns: ['app/**', 'backend/**', 'frontend/**', 'src/**', 'test/**', 'tests/**'],
      doing: { id: 'task-10-0f6ac0db', title: '派分身写两个文件', status: 'running' },
      readSet: { wildcard: true, patterns: [] },
      role: role('工程师', '实现需求并自测，交付时带证据。', ['read', 'glob', 'grep', 'write', 'pwsh'], ['app/**', 'backend/**', 'frontend/**', 'src/**', 'test/**', 'tests/**']),
      roleHash: 'sha256:765e5172e7647c00d145333f7441e8f15dd3aa7f0ed8b146c6f5fc512efee746',
    },
    {
      id: 'member-7-abc12345', teamId: 'team-1-1a2b3c4d', roleId: 'file-writer', instanceName: 'file-writer',
      status: 'active', gen: 1, generation: 1, depth: 2, parentId: 'member-5-987875e6b', children: 0, hasSession: true,
      sessionId: 'session-3-bbbb2222', violations: 0, patterns: ['app/**', 'backend/**', 'frontend/**', 'src/**'],
      doing: null, readSet: { wildcard: false, patterns: ['app/**'] },
      role: role('file-writer', '实现需求并自测，交付时带证据。', ['read', 'write'], ['app/**', 'backend/**', 'frontend/**', 'src/**']),
      roleHash: 'sha256:765e5172e7647c00d145333f7441e8f15dd3aa7f0ed8b146c6f5fc512efee746',
    },
    {
      id: 'member-9-def67890', teamId: 'team-1-1a2b3c4d', roleId: 'reviewer', instanceName: '审查者',
      status: 'active', gen: 1, generation: 1, depth: 1, parentId: null, children: 0, hasSession: false,
      sessionId: null, violations: 0, patterns: [], doing: null, readSet: { wildcard: true, patterns: [] },
      role: role('审查者', '独立复核：需求是否被满足、证据是否成立。', ['read', 'grep'], []),
      roleHash: 'sha256:765e5172e7647c00d145333f7441e8f15dd3aa7f0ed8b146c6f5fc512efee746',
    },
  ]
  const base = {
    rev: 22,
    stamp: 'stamp-22',
    session: { preset: 'myteam', isMyTeam: true },
    project: {
      initialized: true,
      root: 'C:\\work\\default-workspace',
      projectId: 'default-workspace',
      name: 'default-workspace',
      zones: { zones: { product: ['docs/product/**'], app: ['app/**'], tests: ['test/**'] }, revision: 1 },
      schemaVersion: 1,
      revision: 1,
    },
    teams: [
      {
        id: 'team-1-1a2b3c4d',
        name: '内置队',
        status: 'active',
        goal: '验证内置三人群',
        captain: { sessionId: 'session-e6d6f07a-0621-4eed-a95d-eecab1e74d42', generation: 1, status: 'active' },
        captainSession: 'session-e6d6f07a-0621-4eed-a95d-eecab1e74d42',
      },
    ],
    members,
    roles: [],
    tasks: [
      { id: 'task-1-d087d4', title: '派分身写两个文件', status: 'planned', zone: 'app', priority: 'P2', assignee: null, deps: [], view: 'ready' },
      { id: 'task-2-2b76b8', title: '派分身写两个文件', status: 'planned', zone: 'app', priority: 'P2', assignee: null, deps: [], view: 'ready' },
      {
        id: 'task-10-0f6ac0db',
        title: '派分身写两个文件',
        status: 'running',
        zone: 'app',
        priority: 'P1',
        view: 'running',
        assignee: 'member-5-987875e6b',
        deps: [],
        // 基线里的任务是从工作流模板铺出来的：面板用这两个字段说"它属于哪条链"
        templateKey: 'T1',
        runId: 'run-2-7c265b35',
        attempts: [{ id: 'attempt-2', gen: 2, status: 'running' }],
        evidence: [],
        verdicts: [],
      },
    ],
    board: {
      columns: {
        ready: ['task-1-d087d4', 'task-2-2b76b8'],
        blocked: [],
        running: ['task-10-0f6ac0db'],
        gate: [],
        done: [],
        cancelled: [],
      },
    },
    runs: [],
    knowledge: [],
    memory: { banks: [], entries: [] },
    effects: { items: [] },
    subagents: [],
    audit: [],
    commandsPending: [
      { id: 'command-1', kind: 'submit', taskId: 'task-10-0f6ac0db', memberId: 'member-5-987875e6b' },
    ],
    totals: { teams: 1, teamsActive: 1, members: 4, membersActive: 4, commandsPending: 1, tasks: 3, runs: 0, knowledge: 0, unavailable: 0 },
    unavailable: [],
    degraded: false,
  }
  // 看板与任务列表是同一份任务：详情页 / 依赖图都从 board.tasks 读。
  base.board.tasks = base.tasks
  return { ...base, ...overrides }
}
/**
 * 任务页：看板 / 泳道 / 依赖图三视图 + 新建任务指令表单。
 *
 * 视图状态（mode、连线、显示归档、表单展开）留在组件里，由入口执行；
 * 这里只负责渲染与回调：`onOpen(taskId)` 打开详情。
 */

import { BUCKETS } from '../nav.js'
import { shortId } from '../format.js'

/**
 * 任务页的"按 Run 筛选"是纯选择，抽出来单测：
 * `''` = 全部；`__none__` = 手建（不属于任何 Run）；其它 = 那条 Run 的 id。
 * @param {any[]} tasks
 * @param {string} runFilter
 */
export function selectTasksForRun(tasks, runFilter) {
  if (runFilter === '') return tasks
  if (runFilter === '__none__') return tasks.filter((task) => !task.runId)
  return tasks.filter((task) => task.runId === runFilter)
}

export function renderTasks({ h, snapshot, onOpen, useState, ui }) {
  const [mode, setMode] = useState('board')
  const [linkMode, setLinkMode] = useState(false)
  const [linkFrom, setLinkFrom] = useState(null)
  const [linkOutput, setLinkOutput] = useState('')
  const [linkCopied, setLinkCopied] = useState(false)
  const [creating, setCreating] = useState(false)
  const [showArchived, setShowArchived] = useState(false)
  // 按 Run 筛：Run 多了以后，"这条链上还剩什么"是任务页最常问的问题。
  // 空串 = 全部；`__none__` = 不属于任何 Run 的手建任务。
  const [runFilter, setRunFilter] = useState('')
  const rawBoard = snapshot.board ?? { columns: {}, tasks: [] }
  const allTasks = rawBoard.tasks ?? []
  const runChoices = (snapshot.runs ?? []).map((run) => ({
    id: run.id,
    label: `${run.id} · ${run.workflowId ?? '（无工作流）'}`,
    count: allTasks.filter((task) => task.runId === run.id).length,
  }))
  const looseCount = allTasks.filter((task) => !task.runId).length
  const visibleTasks = selectTasksForRun(allTasks, runFilter).filter((task) => showArchived || !task.archivedAt)
  const visibleIds = new Set(visibleTasks.map((task) => task.id ?? task.taskId))
  const board = {
    ...rawBoard,
    tasks: visibleTasks,
    columns: Object.fromEntries(
      Object.entries(rawBoard.columns ?? {}).map(([bucket, ids]) => [bucket, ids.filter((id) => visibleIds.has(id))]),
    ),
  }
  const view = { ...snapshot, board }
  const byId = new Map((board.tasks ?? []).map((task) => [task.id ?? task.taskId, task]))
  const memberName = new Map((snapshot.members ?? []).map((m) => [m.id, m.instanceName || m.roleId]))
  const DOT = { ready: 'run', blocked: 'idle', running: 'run', gate: 'gate', done: 'idle', cancelled: 'idle' }
  return h(
    'div',
    null,
    h(ui.Unavailable, { snapshot }),
    h('p', { className: 'mt-mem-sub' },
      h('span', null, `${(board.tasks ?? []).length} 个任务`),
      h('i', { className: 'mt-sep' }),
      h('span', null, `${(board.columns?.running ?? []).length} 个在跑`),
      h('i', { className: 'mt-sep' }),
      h('span', null, `${(board.columns?.gate ?? []).length} 个待裁决`),
      h('span', { className: 'mt-grow' }),
      h(
        'select',
        {
          className: 'mt-input',
          style: { width: 'auto', maxWidth: 260 },
          value: runFilter,
          'aria-label': '按 Run 筛选',
          onChange: (event) => setRunFilter(event.target.value),
        },
        h('option', { value: '' }, `全部任务（${allTasks.length}）`),
        h('option', { value: '__none__' }, `未关联 Run（${looseCount}）`),
        runChoices.map((run) => h('option', { key: run.id, value: run.id }, `${run.label}（${run.count}）`)),
      ),
      h(
        'button',
        {
          type: 'button',
          className: `mt-btn${showArchived ? ' primary' : ''}`,
          onClick: () => setShowArchived(!showArchived),
        },
        showArchived ? '隐藏归档' : `显示归档${(rawBoard.tasks ?? []).some((task) => task.archivedAt) ? `（${(rawBoard.tasks ?? []).filter((task) => task.archivedAt).length}）` : ''}`,
      ),
      h('button', { type: 'button', className: 'mt-btn primary', onClick: () => setCreating(!creating) }, creating ? '收起表单' : '新建任务'),
      h('button', { type: 'button', className: `mt-btn${mode === 'board' ? ' primary' : ''}`, onClick: () => setMode('board') }, '看板'),
      h('button', { type: 'button', className: `mt-btn${mode === 'lanes' ? ' primary' : ''}`, onClick: () => setMode('lanes') }, '泳道'),
      h('button', { type: 'button', className: `mt-btn${mode === 'graph' ? ' primary' : ''}`, onClick: () => setMode('graph') }, '依赖图'),
      mode === 'graph'
        ? h(
            'button',
            {
              type: 'button',
              className: `mt-btn${linkMode ? ' primary' : ''}`,
              onClick: () => {
                setLinkMode(!linkMode)
                setLinkFrom(null)
                setLinkOutput('')
              },
            },
            linkMode ? '退出连线' : '连线',
          )
        : null,
    ),
    creating ? renderTaskNewForm({ h, useState, onClose: () => setCreating(false) }) : null,
    linkOutput
      ? h(
          'div',
          { className: 'mt-state-card', style: { marginTop: 12 } },
          h('p', { className: 'mt-muted-sm', style: { margin: 0 } }, '面板只生成指令：发给队长后由 myteam_task_dep 写依赖。'),
          h('pre', { className: 'mt-pre', style: { whiteSpace: 'pre-wrap' } }, linkOutput),
          h(
            'div',
            { className: 'mt-actions', style: { marginTop: 8 } },
            h(
              'button',
              {
                type: 'button',
                className: 'mt-btn',
                onClick: async () => {
                  try {
                    await navigator.clipboard.writeText(linkOutput)
                    setLinkCopied(true)
                  } catch {
                    setLinkCopied(false)
                  }
                },
              },
              linkCopied ? '已复制' : '复制指令',
            ),
            h('button', { type: 'button', className: 'mt-btn', onClick: () => setLinkOutput('') }, '收起'),
          ),
        )
      : null,
    mode === 'graph'
      ? TaskGraph({
          h,
          snapshot: view,
          onOpen,
          linkMode,
          selectedId: linkFrom,
          onPick: (id) => {
            if (linkFrom === null) {
              setLinkFrom(id)
              return
            }
            if (linkFrom === id) {
              setLinkFrom(null)
              return
            }
            setLinkOutput(
              `请调用 myteam_task_dep，参数如下：\n${JSON.stringify({ taskId: id, dep: linkFrom, action: 'add' }, null, 2)}`,
            )
            setLinkCopied(false)
            setLinkFrom(null)
          },
        })
      : mode === 'lanes'
        ? TaskLanes({ h, snapshot: view, onOpen })
        : h(
            'div',
            { className: 'mt-cols', style: { marginTop: 12 } },
            BUCKETS.map(([bucket, label]) => {
              const ids = board.columns?.[bucket] ?? []
              return h(
                'div',
                { key: bucket, className: 'mt-col' },
                h(
                  'div',
                  { className: 'mt-col-h' },
                  h('span', { className: `mt-dot ${DOT[bucket] ?? 'idle'}` }),
                  h('span', null, label),
                  h('span', { className: 'mt-col-n' }, String(ids.length)),
                ),
                ids.length === 0
                  ? h('div', { className: 'mt-empty', style: { padding: 0, fontSize: 12 } }, '—')
                  : ids.map((id) => {
                      const task = byId.get(id) ?? {}
                      const who = task.assignee ? memberName.get(task.assignee) : null
                      const waiting = task.waitingFor ?? []
                      return h(
                        'button',
                        { key: id, type: 'button', className: 'mt-task', onClick: () => onOpen(id), style: { textAlign: 'left', width: '100%', font: 'inherit', color: 'inherit', cursor: 'pointer' } },
                        h(
                          'div',
                          { className: 'mt-task-h' },
                          h('span', { className: 'mt-mono' }, shortId(id)),
                          task.archivedAt ? h('span', { className: 'mt-tag' }, '已归档') : null,
                          // 模板键：一眼看出这张卡来自哪条工作流（Run 详情里也有同样的键）
                          task.templateKey ? h('span', { className: 'mt-tag mt-mono' }, task.templateKey) : null,
                          task.zone ? h('span', { className: 'mt-tag' }, task.zone) : null,
                        ),
                        h('div', { className: 'mt-t1' }, task.title ?? id),
                        h('div', { className: 'mt-task-m' }, who ? `负责人：${who}` : '未指派'),
                        waiting.length > 0
                          ? h('div', { className: 'mt-dep' }, `等 ${waiting.map((dep) => shortId(dep)).join('、')}`)
                          : null,
                        // 派活失败过：把它写在卡上，否则"一直不动"看起来像"从来没人派"
                        task.lastDispatchFailure
                          ? h(
                              'div',
                              { className: 'mt-dep', style: { opacity: 0.9 } },
                              `上次派活失败：${String(task.lastDispatchFailure.reason).slice(0, 40)}${String(task.lastDispatchFailure.reason).length > 40 ? '…' : ''}`,
                            )
                          : null,
                      )
                    }),
              )
            }),
          ),
  )
}

export function TaskLanes({ h, snapshot, onOpen }) {
  const tasks = snapshot.board?.tasks ?? []
  const members = snapshot.members ?? []
  const lanes = [
    ...members.map((member) => ({
      key: member.id,
      label: member.instanceName || member.roleId,
      sub: member.roleId,
    })),
    { key: '__none', label: '未指派', sub: '' },
  ]
  const inCell = (lane, bucket) =>
    tasks.filter(
      (task) => (lane.key === '__none' ? !task.assignee : task.assignee === lane.key) && task.view === bucket,
    )

  return h(
    'div',
    { className: 'mt-lanes' },
    h('div', { className: 'mt-lane-head' }, '成员'),
    BUCKETS.map(([bucket, label]) =>
      h(
        'div',
        { key: `h-${bucket}`, className: 'mt-lane-head' },
        label,
        h('span', { className: 'mt-col-n' }, String(tasks.filter((task) => task.view === bucket).length)),
      ),
    ),
    lanes.flatMap((lane) => [
      h(
        'div',
        { key: `${lane.key}-who`, className: 'mt-lane-who' },
        h('span', { className: 'mt-av' }, String(lane.label).slice(0, 1)),
        h(
          'div',
          { style: { minWidth: 0 } },
          h('div', { className: 'mt-nm' }, lane.label),
          lane.sub ? h('div', { className: 'mt-muted-sm' }, lane.sub) : null,
        ),
      ),
      ...BUCKETS.map(([bucket]) => {
        const list = inCell(lane, bucket)
        return h(
          'div',
          { key: `${lane.key}-${bucket}`, className: 'mt-lane-cell' },
          list.length === 0
            ? h('span', { className: 'mt-muted-sm' }, '—')
            : list.map((task) =>
                h(
                  'button',
                  {
                    key: task.id,
                    type: 'button',
                    className: 'mt-task',
                    style: { textAlign: 'left', width: '100%', font: 'inherit', color: 'inherit', cursor: 'pointer', marginBottom: 4 },
                    onClick: () => onOpen(task.id),
                  },
                  h('div', { className: 'mt-t1' }, task.title ?? task.id),
                  h('div', { className: 'mt-task-m' }, task.zone ? `zone ${task.zone}` : '无 zone'),
                ),
              ),
        )
      }),
    ]),
  )
}

export function TaskGraph({ h, snapshot, onOpen, linkMode, selectedId, onPick }) {
  const tasks = snapshot.board?.tasks ?? []
  if (tasks.length === 0) return h('div', { className: 'mt-empty' }, '还没有任务。')

  const byId = new Map(tasks.map((task) => [task.id, task]))
  const memo = new Map()
  /** @param {any} task @param {Set<string>} seen */
  const levelOf = (task, seen) => {
    if (memo.has(task.id)) return memo.get(task.id)
    if (seen.has(task.id)) return 0
    seen.add(task.id)
    const deps = (task.deps ?? []).filter((dep) => byId.has(dep))
    const level = deps.length === 0 ? 0 : Math.max(...deps.map((dep) => levelOf(byId.get(dep), seen))) + 1
    memo.set(task.id, level)
    return level
  }

  /** @type {any[][]} */
  const levels = []
  for (const task of tasks) {
    const level = levelOf(task, new Set())
    if (!levels[level]) levels[level] = []
    levels[level].push(task)
  }

  const NODE_W = 176
  const NODE_H = 54
  const GAP_X = 96
  const GAP_Y = 26
  const PAD = 20
  /** @type {Map<string, {x:number,y:number}>} */
  const pos = new Map()
  levels.forEach((list, level) => {
    list.forEach((task, row) => {
      pos.set(task.id, { x: PAD + level * (NODE_W + GAP_X), y: PAD + row * (NODE_H + GAP_Y) })
    })
  })
  const rows = Math.max(1, ...levels.map((list) => list.length))
  const width = PAD * 2 + levels.length * NODE_W + Math.max(0, levels.length - 1) * GAP_X
  const height = PAD * 2 + rows * NODE_H + Math.max(0, rows - 1) * GAP_Y

  const edges = []
  for (const task of tasks) {
    for (const dep of task.deps ?? []) {
      const from = pos.get(dep)
      const to = pos.get(task.id)
      if (!from || !to) continue
      const x1 = from.x + NODE_W
      const y1 = from.y + NODE_H / 2
      const x2 = to.x
      const y2 = to.y + NODE_H / 2
      const mid = (x1 + x2) / 2
      edges.push(`M${x1} ${y1} C ${mid} ${y1}, ${mid} ${y2}, ${x2} ${y2}`)
    }
  }

  const shortTitle = (title) => (title.length > 12 ? `${title.slice(0, 12)}…` : title)

  return h(
    'div',
    { className: 'mt-graph-wrap' },
    h(
      'svg',
      { className: 'mt-graph', width, height, viewBox: `0 0 ${width} ${height}`, role: 'img', 'aria-label': '任务依赖图' },
      h(
        'defs',
        null,
        h(
          'marker',
          { id: 'mt-arrow', markerWidth: 8, markerHeight: 8, refX: 6, refY: 3, orient: 'auto' },
          h('path', { d: 'M0,0 L6,3 L0,6 z', fill: 'currentColor' }),
        ),
      ),
      edges.map((d, i) => h('path', { key: `e${i}`, d, className: 'mt-graph-edge', markerEnd: 'url(#mt-arrow)' })),
      levels.flatMap((list) =>
        list.map((task) => {
          const point = pos.get(task.id)
          const tone = task.status === 'done' ? 'ok' : task.view === 'gate' ? 'gate' : task.view === 'running' ? 'run' : 'idle'
          return h(
            'g',
            {
              key: task.id,
              transform: `translate(${point.x} ${point.y})`,
              className: `mt-graph-node${selectedId === task.id ? ' selected' : ''}`,
              role: 'button',
              tabIndex: 0,
              onClick: () => (linkMode ? onPick(task.id) : onOpen(task.id)),
            },
            h('rect', { width: NODE_W, height: NODE_H, rx: 10, className: `mt-graph-box ${tone}` }),
            h('circle', { cx: 14, cy: 18, r: 4, className: `mt-graph-dot ${tone}` }),
            h('text', { x: 24, y: 22, className: 'mt-graph-id' }, shortId(task.id)),
            h('text', { x: 24, y: 42, className: 'mt-graph-title' }, shortTitle(task.title ?? '')),
          )
        }),
      ),
    ),
    h(
      'p',
      { className: 'mt-muted-sm', style: { marginTop: 8 } },
      linkMode
        ? '连线模式：点两个节点——第二个依赖第一个；再点同一个节点取消'
        : `${tasks.length} 个任务 · 依赖从左到右 · 点一个节点看详情`,
    ),
  )
}

export function renderTaskNewForm({ h, useState, onClose }) {
  const [title, setTitle] = useState('')
  const [acceptance, setAcceptance] = useState('')
  const [zone, setZone] = useState('')
  const [priority, setPriority] = useState('1')
  const [deps, setDeps] = useState('')
  const [generated, setGenerated] = useState('')
  const [copied, setCopied] = useState(false)

  const field = (label, node) => h('label', { className: 'mt-field' }, h('span', { className: 'mt-field-k' }, label), node)

  const generate = () => {
    const lines = acceptance
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line !== '')
    if (title.trim() === '') return setGenerated('（先填标题）')
    if (lines.length === 0) return setGenerated('（至少写一条验收标准——没有它任务永远不能被完成）')
    /** @type {Record<string, unknown>} */
    const payload = { title: title.trim(), acceptance: lines, priority: Number(priority) }
    if (zone.trim() !== '') payload.zone = zone.trim()
    const dependencyIds = deps
      .split(',')
      .map((item) => item.trim())
      .filter((item) => item !== '')
    if (dependencyIds.length > 0) payload.deps = dependencyIds
    setGenerated(`请调用 myteam_task_create，参数如下：\n${JSON.stringify(payload, null, 2)}`)
    setCopied(false)
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(generated)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

  return h(
    'div',
    { className: 'mt-state-card', style: { marginTop: 12 } },
    h(
      'div',
      { className: 'mt-team-h' },
      h('b', null, '新建任务'),
      h('span', { className: 'mt-grow' }),
      h('button', { type: 'button', className: 'mt-btn', onClick: onClose }, '收起'),
    ),
    h(
      'p',
      { className: 'mt-muted-sm', style: { marginTop: 6, lineHeight: 1.7 } },
      '面板不能替模型调工具。填好之后点「生成指令」，把那段发给队长，它会用 myteam_task_create 建任务——所以这里生成的是「指令」，不是一次假提交。',
    ),
    h(
      'div',
      { className: 'mt-form' },
      field('标题', h('input', { className: 'mt-input', value: title, onChange: (event) => setTitle(event.target.value), placeholder: '例如：结算页边界草案' })),
      field(
        '验收标准（一行一条）',
        h('textarea', {
          className: 'mt-input',
          rows: 3,
          value: acceptance,
          onChange: (event) => setAcceptance(event.target.value),
          placeholder: '能被派活\n完成后有证据',
        }),
      ),
      field('zone（可空）', h('input', { className: 'mt-input', value: zone, onChange: (event) => setZone(event.target.value), placeholder: '例如：smoke' })),
      field(
        '优先级',
        h(
          'select',
          { className: 'mt-input', value: priority, onChange: (event) => setPriority(event.target.value) },
          h('option', { value: '0' }, 'P0'),
          h('option', { value: '1' }, 'P1'),
          h('option', { value: '2' }, 'P2'),
        ),
      ),
      field('依赖（逗号分隔，可空）', h('input', { className: 'mt-input', value: deps, onChange: (event) => setDeps(event.target.value), placeholder: 'task-1-xxxx' })),
    ),
    h(
      'div',
      { className: 'mt-actions', style: { marginTop: 10 } },
      h('button', { type: 'button', className: 'mt-btn primary', onClick: generate }, '生成指令'),
    ),
    generated
      ? h(
          'div',
          null,
          h('pre', { className: 'mt-pre', style: { whiteSpace: 'pre-wrap' } }, generated),
          h(
            'div',
            { className: 'mt-actions', style: { marginTop: 8 } },
            h('button', { type: 'button', className: 'mt-btn', onClick: copy }, copied ? '已复制' : '复制指令'),
          ),
        )
      : null,
  )
}
/**
 * MyTeam 的 Web 端（客户端半边）。
 *
 * ## 它只做两件事
 *
 * 1. 在左侧栏注册一个入口（`sidebar.panellist`），点了打开 `main` 里的这一屏；
 * 2. 向 Host 要一份快照（走会话命令 `/myteam_panel {"op":"snapshot"}`，见 `src/app/panel.js`），
 *    然后照着它渲染。
 *
 * ## 为什么数据走"会话命令"而不是自己发明一条通道
 *
 * 客户端拿不到 Service，只能调 `@Remote` 那几面。`commands.execute` 是宿主明确给 UI 用的入口
 * （见 dsh-doc 的 `user-actions.md`：「a session command that `ctx.remote.commands.execute()` runs」）。
 * 自己另开一条 RPC 等于绕开宿主的授权与日志。
 *
 * ## 出错了要显示出来
 *
 * 这一版对"客户端到底能拿到什么 props / remote 长什么样"是**有保留的**（见台账）。
 * 所以任何一步失败都把原文显示在面板里——**空面板是最坏的结果**：它看起来像"没有团队"，
 * 而实际可能是"根本没连上"。
 */

window.__ModuleLoader__.load({
  id: '@morning-start/dsh-plugin-myteam',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useCallback, useEffect, useState } = React

    let clientCtx = null
    const PANEL_ID = 'myteam'
    /**
     * 面板要拿一个**会话**才能问 Host 要数据（`commands.execute(agent, …)` 的第一个参数就是会话）。
     * 而 `main` 是 root 作用域，自己没有会话；宿主给的那套 `props.useSessions` 在本版本里调不通
     * （抛 `Cannot read properties of undefined (reading 'useSessions')`，见台账）。
     *
     * 所以走一条确定能拿到会话的路：在**会话顶栏**放一个按钮（会话作用域，props 里一定有 `session`），
     * 点它时把会话 id 记在这里，再打开面板。**这是设计选择，不是最优解**：从侧栏直接进面板时
     * 还没有会话，面板会明说"先在一个会话里点团队视图"。
     */
    let activeSessionId = null
    const POLL_MS = 5000

    const NAV = [
      { id: 'overview', label: '概览' },
      { id: 'board', label: '看板' },
      { id: 'roster', label: '名册' },
    ]

    const BUCKET_LABEL = {
      ready: '可开工',
      blocked: '等依赖',
      running: '进行中',
      gate: '待裁决',
      done: '已完成',
      cancelled: '已取消',
    }

    // ---- 样式：一律用宿主的主题变量，不自己定色 -------------------------------

    const s = {
      root: {
        // 不用 `height: 100%`：宿主给槽位的容器不保证有高度，实测那样渲染出来是零高（看不见）。
        minHeight: '100%',
        overflow: 'auto',
        background: 'var(--dsh-color-bg, #fff)',
        color: 'var(--dsh-color-text, #1f2328)',
        fontSize: 14,
        lineHeight: 1.6,
      },
      inner: { maxWidth: 1040, margin: '0 auto', padding: '24px 28px 48px' },
      head: { display: 'flex', alignItems: 'baseline', gap: 12, marginBottom: 4 },
      title: { fontSize: 20, fontWeight: 600, letterSpacing: '-0.01em' },
      sub: { color: 'var(--dsh-color-muted, #6b7280)', fontSize: 13 },
      nav: { display: 'flex', gap: 4, margin: '16px 0 20px', borderBottom: '1px solid var(--dsh-color-line, #e5e7eb)' },
      tab: (active) => ({
        padding: '8px 12px',
        marginBottom: -1,
        cursor: 'pointer',
        background: 'none',
        border: 'none',
        borderBottom: `2px solid ${active ? 'var(--dsh-color-primary, #2563eb)' : 'transparent'}`,
        color: active ? 'var(--dsh-color-text, #1f2328)' : 'var(--dsh-color-muted, #6b7280)',
        font: 'inherit',
        fontWeight: active ? 600 : 400,
      }),
      cards: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12 },
      card: {
        border: '1px solid var(--dsh-color-line, #e5e7eb)',
        borderRadius: 10,
        padding: '12px 14px',
        background: 'var(--dsh-color-surface, #fff)',
      },
      label: { fontSize: 12, color: 'var(--dsh-color-muted, #6b7280)', marginBottom: 2 },
      big: { fontSize: 24, fontWeight: 600, letterSpacing: '-0.02em' },
      section: { marginTop: 24 },
      sectionTitle: { fontSize: 13, fontWeight: 600, color: 'var(--dsh-color-muted, #6b7280)', marginBottom: 8 },
      row: {
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        gap: 12,
        padding: '10px 12px',
        border: '1px solid var(--dsh-color-line, #e5e7eb)',
        borderRadius: 8,
        marginBottom: 8,
      },
      pill: {
        fontSize: 12,
        padding: '1px 8px',
        borderRadius: 999,
        border: '1px solid var(--dsh-color-line, #e5e7eb)',
        color: 'var(--dsh-color-muted, #6b7280)',
        whiteSpace: 'nowrap',
      },
      columns: { display: 'grid', gridTemplateColumns: 'repeat(6, minmax(0, 1fr))', gap: 10 },
      column: {
        border: '1px solid var(--dsh-color-line, #e5e7eb)',
        borderRadius: 10,
        padding: 10,
        background: 'var(--dsh-color-surface, #fff)',
        minHeight: 120,
      },
      columnTitle: { fontSize: 12, color: 'var(--dsh-color-muted, #6b7280)', marginBottom: 8, display: 'flex', justifyContent: 'space-between' },
      taskCard: {
        border: '1px solid var(--dsh-color-line, #e5e7eb)',
        borderRadius: 8,
        padding: '8px 10px',
        marginBottom: 8,
        background: 'var(--dsh-color-bg, #fff)',
      },
      taskTitle: { fontSize: 13, fontWeight: 500, marginBottom: 2 },
      mono: { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: 11, color: 'var(--dsh-color-muted, #6b7280)' },
      banner: {
        border: '1px solid var(--dsh-color-warning, #d97706)',
        borderRadius: 8,
        padding: '10px 12px',
        marginBottom: 16,
        fontSize: 13,
        background: 'var(--dsh-color-bg, #fff)',
      },
      empty: { color: 'var(--dsh-color-muted, #6b7280)', fontSize: 13, padding: '16px 0' },
      button: {
        font: 'inherit',
        fontSize: 12,
        padding: '4px 10px',
        borderRadius: 6,
        border: '1px solid var(--dsh-color-line, #e5e7eb)',
        background: 'transparent',
        color: 'inherit',
        cursor: 'pointer',
      },
    }

    // ---- 取数 -----------------------------------------------------------------

    /** @param {any} ctx @param {string | null} sessionId */
    function useSnapshot(ctx, sessionId) {
      const [state, setState] = useState({ status: 'loading', snapshot: null, error: null })

      const read = useCallback(async () => {
        const remote = ctx?.remote?.commands
        if (!remote || typeof remote.execute !== 'function') {
          setState({ status: 'error', snapshot: null, error: '客户端没有拿到 ctx.remote.commands，无法向宿主取数据' })
          return
        }
        if (typeof sessionId !== 'string' || sessionId === '') {
          setState({
            status: 'error',
            snapshot: null,
            error: '还没有绑定会话。先在任意会话的顶栏点一下「团队」，再回到这里（面板需要一个会话才能向宿主取数据）。',
          })
          return
        }
        try {
          // 调用形状（真机验过，别再改）：
          // 1. `remote.X` 的返回值是 **RemoteResult** `{ ok, value }` / `{ ok:false, error }`；
          // 2. `execute` 的第一个位置参数在 wire 上叫 **`agentId`（字符串）**，
          //    传 `{ id }` 会被边界校验挡下（"wire field \"agentId\" failed boundary validation"）；
          // 3. 命令要在 Host 侧声明 `input` 才能带参数，否则"命令未解析"，返回 undefined。
          const signal = new AbortController().signal
          const line = `/myteam_panel ${JSON.stringify({ op: 'snapshot' })}`
          const execution = await remote.execute(sessionId, line, [], signal)

          if (execution && typeof execution === 'object' && 'ok' in execution && execution.ok === false) {
            setState({ status: 'error', snapshot: null, error: `命令失败：${execution.error?.message ?? '没有说明'}` })
            return
          }
          const unwrapped = execution && typeof execution === 'object' && 'value' in execution ? execution.value : execution
          const result = unwrapped?.result
          if (!result) {
            setState({
              status: 'error',
              snapshot: null,
              error: `宿主没有返回执行结果（命令未解析）。返回的键：${unwrapped && typeof unwrapped === 'object' ? Object.keys(unwrapped).join('/') : String(unwrapped)}`,
            })
            return
          }
          if (result.kind === 'error') {
            setState({ status: 'error', snapshot: null, error: result.text ?? '命令返回失败但没有说明' })
            return
          }
          const parsed = JSON.parse(result.text ?? '{}')
          setState((previous) => {
            // `rev` 没变就不重渲染：轮询的意义就在这里（D31）
            if (previous.snapshot && previous.snapshot.rev === parsed.rev) return previous
            return { status: 'ready', snapshot: parsed, error: null }
          })
        } catch (cause) {
          setState({ status: 'error', snapshot: null, error: cause instanceof Error ? cause.message : String(cause) })
        }
      }, [ctx, sessionId])

      useEffect(() => {
        let alive = true
        const tick = () => {
          if (!alive) return
          void read()
        }
        tick()
        const timer = setInterval(tick, POLL_MS)
        return () => {
          alive = false
          clearInterval(timer)
        }
      }, [read])

      return { ...state, refresh: read }
    }

    // ---- 三块视图 -------------------------------------------------------------

    function StatCards({ snapshot }) {
      const totals = snapshot.totals ?? {}
      const items = [
        ['团队', totals.teams ?? 0],
        ['在册成员', totals.membersActive ?? 0],
        ['任务', totals.tasks ?? 0],
        ['待处理命令', totals.commandsPending ?? 0],
      ]
      return h(
        'div',
        { style: s.cards },
        items.map(([label, value]) =>
          h('div', { key: label, style: s.card }, h('div', { style: s.label }, label), h('div', { style: s.big }, String(value))),
        ),
      )
    }

    function Overview({ snapshot }) {
      return h(
        'div',
        null,
        h(StatCards, { snapshot }),
        h(
          'div',
          { style: s.section },
          h('div', { style: s.sectionTitle }, '团队'),
          snapshot.teams.length === 0
            ? h('div', { style: s.empty }, '还没有团队。让队长在会话里调用 myteam_create_team。')
            : snapshot.teams.map((team) =>
                h(
                  'div',
                  { key: team.id, style: s.row },
                  h(
                    'div',
                    null,
                    h('div', { style: { fontWeight: 500 } }, team.name || team.id),
                    h('div', { style: s.mono }, team.goal || '（没有目标）'),
                  ),
                  h(
                    'div',
                    { style: { display: 'flex', gap: 8, alignItems: 'center' } },
                    h('span', { style: s.pill }, team.status),
                    h('span', { style: s.pill }, `成员 ${snapshot.members.filter((m) => m.teamId === team.id).length}`),
                  ),
                ),
              ),
        ),
      )
    }

    function Board({ snapshot }) {
      const board = snapshot.board ?? { columns: {}, tasks: [] }
      const byId = new Map((board.tasks ?? []).map((task) => [task.id ?? task.taskId, task]))
      const memberName = new Map(snapshot.members.map((member) => [member.id, member.instanceName ?? member.roleId]))
      return h(
        'div',
        { style: s.columns },
        Object.entries(board.columns ?? {}).map(([bucket, ids]) =>
          h(
            'div',
            { key: bucket, style: s.column },
            h('div', { style: s.columnTitle }, h('span', null, BUCKET_LABEL[bucket] ?? bucket), h('span', null, String(ids.length))),
            ids.length === 0
              ? h('div', { style: { ...s.empty, padding: 0, fontSize: 12 } }, '—')
              : ids.map((id) => {
                  const task = byId.get(id) ?? {}
                  const who = task.assigneeId ? memberName.get(task.assigneeId) : null
                  return h(
                    'div',
                    { key: id, style: s.taskCard },
                    h('div', { style: s.taskTitle }, task.title ?? id),
                    h('div', { style: s.mono }, `${id}${task.zone ? ` · ${task.zone}` : ''}${who ? ` · ${who}` : ''}`),
                  )
                }),
          ),
        ),
      )
    }

    function Roster({ snapshot }) {
      if (snapshot.members.length === 0) {
        return h('div', { style: s.empty }, '还没有成员。队长聘任之后会出现在这里。')
      }
      return h(
        'div',
        null,
        snapshot.members.map((member) =>
          h(
            'div',
            { key: member.id, style: s.row },
            h(
              'div',
              null,
              h('div', { style: { fontWeight: 500 } }, member.instanceName || member.roleId),
              h('div', { style: s.mono }, `${member.id} · ${member.roleId}`),
            ),
            h(
              'div',
              { style: { display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end' } },
              member.readOnly ? h('span', { style: s.pill }, '只读') : null,
              member.hasSession ? null : h('span', { style: s.pill }, '无会话'),
              h('span', { style: s.pill }, member.status),
              ...(member.patterns ?? []).slice(0, 3).map((pattern) => h('span', { key: pattern, style: s.mono }, pattern)),
            ),
          ),
        ),
      )
    }

    // ---- 面板本体 -------------------------------------------------------------

    function MyTeamPanel(props) {
      // **不要**从 props 取 ctx，也不要 `{...props}` 再传给组件：槽位 props 里的 `useXxx`
      // 是绑定好的 hook，展开/复制会把它们弄坏（实测 `props.useSessions()` 报
      // "Cannot read properties of undefined (reading 'useSessions')"；而 hook 抛在渲染中途，
      // 下一次渲染就会出现 React #311 "更多 hook"，整个面板直接空白）。所以 ctx 用模块级变量。
      const ctx = clientCtx
      const sessionId = props.session?.id ?? props.sessionId ?? props.session?.header?.id ?? activeSessionId ?? null
      const [view, setView] = useState('overview')
      const { status, snapshot, error, refresh } = useSnapshot(ctx, sessionId)

      const body = (() => {
        if (status === 'loading') return h('div', { style: s.empty }, '正在读取…')
        if (status === 'error') {
          return h(
            'div',
            { style: s.banner },
            h('div', { style: { fontWeight: 600, marginBottom: 4 } }, '读不到面板数据'),
            h('div', { style: s.mono, whiteSpace: 'pre-wrap' }, String(error)),
          )
        }
        if (view === 'board') return h(Board, { snapshot })
        if (view === 'roster') return h(Roster, { snapshot })
        return h(Overview, { snapshot })
      })()

      return h(
        'div',
        { style: s.root },
        h(
          'div',
          { style: s.inner },
          h(
            'div',
            { style: s.head },
            h('div', { style: s.title }, 'MyTeam'),
            h('div', { style: s.sub }, snapshot ? `rev ${snapshot.rev} · ${snapshot.totals.members} 名成员 · ${snapshot.totals.tasks} 个任务` : ''),
            h('div', { style: { flex: 1 } }),
            h('button', { type: 'button', style: s.button, onClick: () => void refresh() }, '刷新'),
          ),
          snapshot?.degraded
            ? h(
                'div',
                { style: s.banner },
                h('div', { style: { fontWeight: 600, marginBottom: 4 } }, `有 ${snapshot.unavailable.length} 个实体会不出来`),
                h(
                  'div',
                  { style: s.mono, whiteSpace: 'pre-wrap' },
                  snapshot.unavailable
                    .slice(0, 5)
                    .map((row) => `${row.kind} ${row.id}：${row.code} ${row.message}`)
                    .join('\n'),
                ),
              )
            : null,
          h(
            'div',
            { style: s.nav },
            NAV.map((item) =>
              h('button', { key: item.id, type: 'button', style: s.tab(view === item.id), onClick: () => setView(item.id) }, item.label),
            ),
          ),
          body,
        ),
      )
    }

    /**
     * 会话顶栏的「团队」按钮。
     *
     * 它存在的唯一理由：**它是唯一确定能拿到会话 id 的地方**（会话作用域的槽位，props 里带 `session`）。
     * 点它 → 记住会话 → 打开面板。面板随后就能用这个会话向 Host 要数据。
     */
    function SessionTeamButton(props) {
      // 实测：会话作用域的槽位 props 里是 **`sessionId`（字符串）**，不是 `session` 对象。
      // （`session` 类型那次探到的是 undefined；`sessionId` 是 string。）
      const sessionId = typeof props.sessionId === 'string' ? props.sessionId : props.session?.id ?? null
      const click = () => {
        if (typeof sessionId === 'string') activeSessionId = sessionId
        try {
          clientCtx?.layout?.selectPanel?.(PANEL_ID)
        } catch {
          /* selectPanel 对未注册 key 会抛；注册过就不会走到这里 */
        }
      }
      return h(
        'button',
        {
          type: 'button',
          onClick: click,
          title: '团队视图',
          'aria-label': '团队视图',
          style: {
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            height: 28,
            padding: '0 10px',
            font: 'inherit',
            fontSize: 13,
            color: 'inherit',
            background: 'transparent',
            border: '1px solid var(--dsh-color-line, #e5e7eb)',
            borderRadius: 6,
            cursor: 'pointer',
          },
        },
        h(MyTeamIcon),
        h('span', null, '团队'),
      )
    }

    /** 左侧栏入口的图标 */
    function MyTeamIcon() {
      return h(
        'svg',
        { viewBox: '0 0 24 24', width: 18, height: 18, fill: 'none', stroke: 'currentColor', strokeWidth: 1.75, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
        h('circle', { cx: 8, cy: 9, r: 3 }),
        h('circle', { cx: 16, cy: 15, r: 3 }),
        h('path', { d: 'M8 12v2a3 3 0 0 0 3 3h2' }),
      )
    }

    return {
      // 客户端的 ctx 也是**严格代理**：没声明的服务一访问就抛。
      // 而且 `remote.X` 要按**命名空间**声明（`remote.commands`），只写 `remote` 不够——
      // 实测 "cannot get property \"remote.commands\" without inject"。
      // 第一次就是因为这个，取数 Promise 静默 reject，面板永远停在"正在读取"上。
      inject: ['slots', 'layout', 'sessions', 'remote', 'remote.commands'],
      apply(ctx) {
        clientCtx = ctx
        const Panel = (props) => h(MyTeamPanel, props)
        ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: PANEL_ID }, Panel))
        // 左侧栏入口
        ctx.slots.inject('sidebar.panellist', () =>
          ctx.slots.register({ name: 'sidebar.panellist', id: PANEL_ID, order: 20, label: 'MyTeam' }, MyTeamIcon),
        )
        // 会话顶栏的「团队」按钮：**拿会话 id 的唯一确定入口**（见 activeSessionId 的注释）
        ctx.slots.inject('conversation.session.header.actions', () =>
          ctx.slots.register(
            { name: 'conversation.session.header.actions', id: 'myteam-open', order: 30, label: '团队' },
            SessionTeamButton,
          ),
        )
      },
    }
  },
})
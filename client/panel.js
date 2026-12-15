/**
 * 面板壳：会话绑定、快照轮询、批准 / 解散 / 项目设置 / 定义保存等动作，以及十个页面的分发。
 *
 * 视图实现都在 `views/` 里；这里只保留"操作 + 状态 + 分发"，页面靠 adapter 组件接入：
 * 每个 adapter 把壳里的 props 交给视图渲染函数，并注入 `h` / `useState` / `ui`。
 *
 * `makePanel` 由入口在 factory 里调用一次；生成物把本文件与各模块拼进同一个作用域，
 * 所以视图函数名在这里是自由变量（构建时拼接，不是运行时 import）。
 */

import { CSS, STYLE_ID } from './theme.js'
import { POLL_MS, sameSnapshot } from './state.js'
import { readSnapshot } from './runtime.js'
import { NAV } from './nav.js'
import { renderOverview } from './views/overview.js'
import { renderApproval } from './views/approval.js'
import { renderTasks } from './views/tasks.js'
import { renderTaskDetail } from './views/task-detail.js'
import { renderRuns } from './views/runs.js'
import { renderRunDetail } from './views/run-detail.js'
import { renderTeam, renderMemberDetail } from './views/team.js'
import { renderKnowledge, renderKnowledgeDetail } from './views/knowledge.js'
import { renderMemory } from './views/memory.js'
import { renderDefinitions, renderGlobalLibrary } from './views/definitions.js'
import { renderSettings } from './views/settings.js'
import { renderAudit } from './views/audit.js'

export function makePanel({ h, useState, useCallback, useEffect, ui }) {
  let clientCtx = null
  let activeSessionId = null
  /** 左侧栏「MyTeam」= 全局视图 */
  const PANEL_ID = 'myteam'
  /** 会话页签「团队视图」= 项目级视图 */
  const PANEL_PROJECT_ID = 'myteam-project'
  const Icon = ui.Icon

  function ensureStyle() {
  if (typeof document === 'undefined') return
  if (document.getElementById(STYLE_ID)) return
  const node = document.createElement('style')
  node.id = STYLE_ID
  node.textContent = CSS
  document.head.appendChild(node)
}



// 取数：一次命令 → 解包 → 失败原样上报；轮询 5 秒；stamp/rev 没变就不重渲染。
  function useSnapshot(ctx, sessionId, autoRefresh = false) {
    const [state, setState] = useState({ status: 'loading', snapshot: null, error: null })

    const read = useCallback(async () => {
      const result = await readSnapshot(ctx?.remote?.commands ?? null, sessionId, { quiet: true })
      if (result.status === 'ready') {
        setState((previous) =>
          sameSnapshot(previous.snapshot, result.snapshot)
            ? previous
            : { status: 'ready', snapshot: result.snapshot, error: null },
        )
        return
      }
      setState({ status: result.status, snapshot: null, error: result.error })
    }, [ctx, sessionId])

    useEffect(() => {
      let alive = true
      // 页面在后台时不轮询：既省请求，也不往会话轨迹里堆命令记录。
      const tick = () => {
        if (!alive) return
        if (typeof document !== 'undefined' && document.hidden) return
        void read()
      }
      // 首次挂载读一次（面板总得有数据）。
      tick()
      // 之后**只有显式打开"自动刷新"才轮询**：每次轮询都是一条会话命令，会出现在会话轨迹里，
      // 默认开着会让人以为"agent 又在自动调工具"。默认关，手动刷新按钮一直可用。
      if (!autoRefresh) return () => { alive = false }
      const timer = setInterval(tick, POLL_MS)
      const onVisible = () => {
        if (typeof document !== 'undefined' && !document.hidden) tick()
      }
      if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisible)
      return () => {
        alive = false
        clearInterval(timer)
        if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisible)
      }
    }, [read, autoRefresh])

    return { ...state, refresh: read }
  }


  // 视图 adapter：壳里的组件名不变，内部换成"渲染函数 + 注入 h/useState/ui"。
  const Overview = (props) => renderOverview({ ...props, h, ui })
  const Approval = (props) => renderApproval({ ...props, h })
  const Tasks = (props) => renderTasks({ ...props, h, useState, ui })
  const TaskDetail = (props) => renderTaskDetail({ ...props, h, useState, ui })
  const Runs = (props) => renderRuns({ ...props, h, ui })
  const RunDetail = (props) => renderRunDetail({ ...props, h })
  const Team = (props) => renderTeam({ ...props, h, useState, ui })
  const MemberDetail = (props) => renderMemberDetail({ ...props, h, useState })
  const Knowledge = (props) => renderKnowledge({ ...props, h, ui })
  const KnowledgeDetail = (props) => renderKnowledgeDetail({ ...props, h })
  const Memory = (props) => renderMemory({ ...props, h, ui })
  const Definitions = (props) => renderDefinitions({ ...props, h, ui, useState })
  const GlobalLibrary = (props) => renderGlobalLibrary({ ...props, roleMessage: props.message, h, ui, useState })
  const Settings = (props) => renderSettings({ ...props, h, useState, ui })
  const Audit = (props) => renderAudit({ ...props, h, useState })
  const EmptyProject = ui.EmptyProject

  // ---- 面板本体 -------------------------------------------------------------

function MyTeamPanel({ scope = 'project', sessionId = null, sessionsHook = null } = {}) {
  // 槽位 props 里的 `useXxx` 是绑定好的 hook，**不能复制/展开**（会崩）；ctx 走模块级变量。
  const ctx = clientCtx
  const [view, setView] = useState('overview')
  // 点开的是**成员 id**，不是成员对象：轮询拿回新快照后详情要跟着刷新
  const [openMemberId, setOpenMemberId] = useState(null)
  const [openRunId, setOpenRunId] = useState(null)
  const [openKnowledgeId, setOpenKnowledgeId] = useState(null)
  const [openTaskId, setOpenTaskId] = useState(null)
  // 批准是**人类动作**：二次确认 + 走会话命令（`/myteam_run_start`），不走工具。
  const [confirmingRunId, setConfirmingRunId] = useState(null)
  const [approving, setApproving] = useState(false)
  const [dissolveId, setDissolveId] = useState(null)
  const [dissolveBusy, setDissolveBusy] = useState(false)
  const [dissolveError, setDissolveError] = useState(null)
  const [projectBusy, setProjectBusy] = useState(false)
  const [projectMessage, setProjectMessage] = useState(null)
  const [migrateBusy, setMigrateBusy] = useState(false)
  const [migrateMessage, setMigrateMessage] = useState(null)
  const [globalBusy, setGlobalBusy] = useState(false)
  const [globalMessage, setGlobalMessage] = useState(null)
  const [definitionBusy, setDefinitionBusy] = useState(false)
  const [globalActionMessage, setGlobalActionMessage] = useState(null)
  const [blueprintMessage, setBlueprintMessage] = useState(null)
  const [workflowMessage, setWorkflowMessage] = useState(null)
  const [approveError, setApproveError] = useState(null)
  // 收口 / 终止：人拥有的两个动作（设计 02 §二）。kind 只在这两个值之间。
  const [runAct, setRunAct] = useState(null)
  const [runActBusy, setRunActBusy] = useState(false)
  const [runActError, setRunActError] = useState(null)
  // 叫停成员：只停当前回合，不写业务事件（设计 02 §二 S04）
  const [memberStopConfirming, setMemberStopConfirming] = useState(null)
  const [memberStopBusy, setMemberStopBusy] = useState(false)
  const [memberStopError, setMemberStopError] = useState(null)
  const [memberStopNotice, setMemberStopNotice] = useState(null)
  // 手动初始化项目：自动初始化只在会话创建时跑（且要会话头是 myteam）。
  // 这条是人的兜底入口（/myteam_project_init），不依赖模型。
  const [initBusy, setInitBusy] = useState(false)
  const [initError, setInitError] = useState(null)
  const [initNotice, setInitNotice] = useState(null)
  // 会话从哪来：页签给了 sessionId 就用它；左侧栏面板没有 sessionId，回落到模块缓存，
  // 再不行取会话列表的第一项（最近活跃的那个）。
  const sessionIds = typeof sessionsHook === 'function' ? sessionsHook((value) => value?.ids ?? null) : null
  const fallbackSessionId = Array.isArray(sessionIds) && sessionIds.length > 0 ? sessionIds[0] : null
  const sessionOfPanel =
    typeof sessionId === 'string' && sessionId !== '' ? sessionId : activeSessionId ?? fallbackSessionId
  if (typeof sessionId === 'string' && sessionId !== '') activeSessionId = sessionId
  // 自动刷新默认关：每次刷新都是一条会话命令，会写进会话轨迹（看起来像 agent 在自动调工具）
  const [autoRefresh, setAutoRefresh] = useState(false)
  const { status, snapshot, error, refresh } = useSnapshot(ctx, sessionOfPanel, autoRefresh)

  const approveRun = useCallback(
    async (runId) => {
      const remote = ctx?.remote?.commands
      if (!remote || typeof remote.execute !== 'function') {
        setApproveError('客户端没有拿到 ctx.remote.commands，无法批准')
        return
      }
      setApproving(true)
      setApproveError(null)
      try {
        const line = `/myteam_run_start ${JSON.stringify({ runId })}`
        const execution = await remote.execute(activeSessionId, line, [], new AbortController().signal)
        if (execution && typeof execution === 'object' && 'ok' in execution && execution.ok === false) {
          setApproveError(`命令失败：${execution.error?.message ?? '没有说明'}`)
          return
        }
        const unwrapped =
          execution && typeof execution === 'object' && 'value' in execution ? execution.value : execution
        const result = unwrapped?.result
        if (!result) {
          setApproveError('宿主没有返回执行结果（命令未解析）')
          return
        }
        if (result.kind === 'error') {
          setApproveError(result.text ?? '命令返回失败但没有说明')
          return
        }
        setConfirmingRunId(null)
        await refresh()
      } catch (cause) {
        setApproveError(cause instanceof Error ? cause.message : String(cause))
      } finally {
        setApproving(false)
      }
    },
    [ctx, activeSessionId, refresh],
  )

  const actOnRun = useCallback(
    async (kind, runId) => {
      const remote = ctx?.remote?.commands
      if (!remote || typeof remote.execute !== 'function') {
        setRunActError('客户端没有拿到 ctx.remote.commands，无法执行')
        return
      }
      setRunActBusy(true)
      setRunActError(null)
      try {
        const args = kind === 'close' ? { runId } : { runId, reason: '人类在面板上终止' }
        const command = kind === 'close' ? '/myteam_run_close' : '/myteam_run_cancel'
        const line = `${command} ${JSON.stringify(args)}`
        const execution = await remote.execute(activeSessionId, line, [], new AbortController().signal)
        if (execution && typeof execution === 'object' && 'ok' in execution && execution.ok === false) {
          setRunActError(`命令失败：${execution.error?.message ?? '没有说明'}`)
          return
        }
        const unwrapped =
          execution && typeof execution === 'object' && 'value' in execution ? execution.value : execution
        const result = unwrapped?.result
        if (!result) {
          setRunActError('宿主没有返回执行结果（命令未解析）')
          return
        }
        if (result.kind === 'error') {
          setRunActError(result.text ?? '命令返回失败但没有说明')
          return
        }
        setRunAct(null)
        await refresh()
      } catch (cause) {
        setRunActError(cause instanceof Error ? cause.message : String(cause))
      } finally {
        setRunActBusy(false)
      }
    },
    [ctx, activeSessionId, refresh],
  )

  const stopMember = useCallback(
    async (memberId) => {
      const remote = ctx?.remote?.commands
      if (!remote || typeof remote.execute !== 'function') {
        setMemberStopError('客户端没有拿到 ctx.remote.commands，无法停止')
        return
      }
      setMemberStopBusy(true)
      setMemberStopError(null)
      setMemberStopNotice(null)
      try {
        const line = `/myteam_member_stop ${JSON.stringify({ memberId })}`
        const execution = await remote.execute(activeSessionId, line, [], new AbortController().signal)
        if (execution && typeof execution === 'object' && 'ok' in execution && execution.ok === false) {
          setMemberStopError(`命令失败：${execution.error?.message ?? '没有说明'}`)
          return
        }
        const unwrapped =
          execution && typeof execution === 'object' && 'value' in execution ? execution.value : execution
        const result = unwrapped?.result
        if (!result) {
          setMemberStopError('宿主没有返回执行结果（命令未解析）')
          return
        }
        if (result.kind === 'error') {
          setMemberStopError(result.text ?? '停止失败但没有说明')
          return
        }
        setMemberStopConfirming(null)
        setMemberStopNotice(result.text ?? '已打断')
        await refresh()
      } catch (cause) {
        setMemberStopError(cause instanceof Error ? cause.message : String(cause))
      } finally {
        setMemberStopBusy(false)
      }
    },
    [ctx, activeSessionId, refresh],
  )

  // 手动初始化当前项目：人按的按钮，走 /myteam_project_init（不经过模型）。
  const runProjectInit = useCallback(async () => {
    const remote = ctx?.remote?.commands
    if (!remote || typeof remote.execute !== 'function') {
      setInitError('客户端没有拿到 ctx.remote.commands，无法初始化')
      return
    }
    const target = sessionOfPanel
    if (!target) {
      setInitError('没有绑定会话，拿不到工作区')
      return
    }
    setInitBusy(true)
    setInitError(null)
    setInitNotice(null)
    try {
      const execution = await remote.execute(target, '/myteam_project_init {}', [], new AbortController().signal)
      if (execution && typeof execution === 'object' && 'ok' in execution && execution.ok === false) {
        setInitError(`命令失败：${execution.error?.message ?? '没有说明'}`)
        return
      }
      const unwrapped = execution && typeof execution === 'object' && 'value' in execution ? execution.value : execution
      const result = unwrapped?.result
      if (!result) {
        setInitError('宿主没有返回执行结果（命令未解析）')
        return
      }
      if (result.kind === 'error') {
        setInitError(result.text ?? '初始化失败但没有说明')
        return
      }
      setInitNotice(result.text ?? '已初始化')
      await refresh()
    } catch (cause) {
      setInitError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setInitBusy(false)
    }
  }, [ctx, sessionOfPanel, refresh])

  const counts = snapshot?.totals ?? null
  const go = (id) => setView(id)
  const openMember = snapshot?.members?.find((member) => member.id === openMemberId) ?? null
  const openTeam = openMember ? snapshot?.teams?.find((team) => team.id === openMember.teamId) ?? null : null
  const openRun = snapshot?.runs?.find((run) => run.id === openRunId) ?? null
  const openKnowledge = snapshot?.knowledge?.find((entry) => entry.id === openKnowledgeId) ?? null
  const openTask = snapshot?.board?.tasks?.find((task) => task.id === openTaskId) ?? null

  const doDissolve = useCallback(
    async (teamId) => {
      const remote = ctx?.remote?.commands
      if (!remote || typeof remote.execute !== 'function') {
        setDissolveError('客户端没有拿到 ctx.remote.commands，无法解散')
        return
      }
      setDissolveBusy(true)
      setDissolveError(null)
      try {
        const line = `/myteam_dissolve ${JSON.stringify({ teamId, reason: '面板确认解散' })}`
        const execution = await remote.execute(activeSessionId, line, [], new AbortController().signal)
        if (execution && typeof execution === 'object' && 'ok' in execution && execution.ok === false) {
          setDissolveError(`命令失败：${execution.error?.message ?? '没有说明'}`)
          return
        }
        const unwrapped =
          execution && typeof execution === 'object' && 'value' in execution ? execution.value : execution
        const result = unwrapped?.result
        if (result?.kind === 'error') {
          setDissolveError(result.text ?? '解散失败')
          return
        }
        setDissolveId(null)
        await refresh()
      } catch (cause) {
        setDissolveError(cause instanceof Error ? cause.message : String(cause))
      } finally {
        setDissolveBusy(false)
      }
    },
    [ctx, activeSessionId, refresh],
  )

  const runProjectUpdate = useCallback(
    async (payload) => {
      const remote = ctx?.remote?.commands
      if (!remote || typeof remote.execute !== 'function') {
        setProjectMessage('客户端没有拿到 ctx.remote.commands，改不了项目设置')
        return
      }
      setProjectBusy(true)
      setProjectMessage(null)
      try {
        const line = `/myteam_project_update ${JSON.stringify(payload)}`
        const execution = await remote.execute(activeSessionId, line, [], new AbortController().signal)
        const unwrapped =
          execution && typeof execution === 'object' && 'value' in execution ? execution.value : execution
        const result = unwrapped?.result
        if (result?.kind === 'error') {
          setProjectMessage(result.text ?? '没有改成')
          return
        }
        setProjectMessage(result?.text ?? '已写入 project.json')
        await refresh()
      } catch (cause) {
        setProjectMessage(cause instanceof Error ? cause.message : String(cause))
      } finally {
        setProjectBusy(false)
      }
    },
    [ctx, activeSessionId, refresh],
  )

  const runDefinitionSave = useCallback(
    async (command, payload, setMessage) => {
      const remote = ctx?.remote?.commands
      if (!remote || typeof remote.execute !== 'function') {
        setMessage('客户端没有拿到 ctx.remote.commands')
        return
      }
      setDefinitionBusy(true)
      setMessage(null)
      try {
        const execution = await remote.execute(
          activeSessionId,
          `${command} ${JSON.stringify(payload)}`,
          [],
          new AbortController().signal,
        )
        const unwrapped = execution && typeof execution === 'object' && 'value' in execution ? execution.value : execution
        const result = unwrapped?.result
        setMessage(result?.text ?? '没有返回内容')
        await refresh()
      } catch (cause) {
        setMessage(cause instanceof Error ? cause.message : String(cause))
      } finally {
        setDefinitionBusy(false)
      }
    },
    [ctx, activeSessionId, refresh],
  )

  const runMemberLog = useCallback(
    async (sessionId) => {
      const remote = ctx?.remote?.commands
      if (!remote || typeof remote.execute !== 'function') return { error: '客户端没有拿到 ctx.remote.commands' }
      try {
        const execution = await remote.execute(
          activeSessionId,
          `/myteam_member_log ${JSON.stringify({ sessionId })}`,
          [],
          new AbortController().signal,
        )
        const unwrapped = execution && typeof execution === 'object' && 'value' in execution ? execution.value : execution
        const result = unwrapped?.result
        if (!result) return { error: '宿主没有返回结果' }
        if (result.kind === 'error') return { error: result.text ?? '读取失败' }
        const lines = String(result.text ?? '').split('\n').slice(1)
        return { text: result.text ?? '', lines: lines.length > 0 ? lines : [result.text ?? ''] }
      } catch (cause) {
        return { error: cause instanceof Error ? cause.message : String(cause) }
      }
    },
    [ctx, activeSessionId],
  )

  const runAgentLog = useCallback(
    async (sessionId) => {
      const remote = ctx?.remote?.commands
      if (!remote || typeof remote.execute !== 'function') return { error: '客户端没有拿到 ctx.remote.commands' }
      try {
        const execution = await remote.execute(
          activeSessionId,
          `/myteam_agent_log ${JSON.stringify({ sessionId })}`,
          [],
          new AbortController().signal,
        )
        const unwrapped = execution && typeof execution === 'object' && 'value' in execution ? execution.value : execution
        const result = unwrapped?.result
        if (!result) return { error: '宿主没有返回结果' }
        if (result.kind === 'error') return { error: result.text ?? '读取失败' }
        const lines = String(result.text ?? '').split('\n').slice(1)
        return { text: result.text ?? '', lines: lines.length > 0 ? lines : [result.text ?? ''] }
      } catch (cause) {
        return { error: cause instanceof Error ? cause.message : String(cause) }
      }
    },
    [ctx, activeSessionId],
  )

  const runGlobalAction = useCallback(
    async (command, payload) => {
      const line =
        command === 'copy' ? `/myteam_global_copy ${JSON.stringify(payload)}` : `/myteam_global_archive ${JSON.stringify(payload)}`
      await runDefinitionSave(line.split(' ')[0], payload, setGlobalActionMessage)
    },
    [runDefinitionSave],
  )


  const runGlobalUpdate = useCallback(
    async (payload) => {
      const remote = ctx?.remote?.commands
      if (!remote || typeof remote.execute !== 'function') {
        setGlobalMessage('客户端没有拿到 ctx.remote.commands，改不了全局角色')
        return
      }
      setGlobalBusy(true)
      setGlobalMessage(null)
      try {
        const line = '/myteam_global_role_update ' + JSON.stringify(payload)
        const execution = await remote.execute(activeSessionId, line, [], new AbortController().signal)
        const unwrapped = execution && typeof execution === 'object' && 'value' in execution ? execution.value : execution
        const result = unwrapped?.result
        setGlobalMessage(result?.text ?? '没有返回内容')
        await refresh()
      } catch (cause) {
        setGlobalMessage(cause instanceof Error ? cause.message : String(cause))
      } finally {
        setGlobalBusy(false)
      }
    },
    [ctx, activeSessionId, refresh],
  )

  const runMigrate = useCallback(async (payload) => {
    const remote = ctx?.remote?.commands
    if (!remote || typeof remote.execute !== 'function') {
      setMigrateMessage('客户端没有拿到 ctx.remote.commands，跑不了迁移检查')
      return
    }
    setMigrateBusy(true)
    setMigrateMessage(null)
    try {
      const execution = await remote.execute(
        activeSessionId,
        `/myteam_migrate ${JSON.stringify(payload)}`,
        [],
        new AbortController().signal,
      )
      const unwrapped = execution && typeof execution === 'object' && 'value' in execution ? execution.value : execution
      const result = unwrapped?.result
      setMigrateMessage(
        result?.text ??
          `宿主没有返回执行结果（命令未解析）。返回的键：${
            unwrapped && typeof unwrapped === 'object' ? Object.keys(unwrapped).join('/') : String(unwrapped)
          }`,
      )
    } catch (cause) {
      setMigrateMessage(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setMigrateBusy(false)
    }
  }, [ctx, activeSessionId])

  const body = (() => {
    if (status === 'loading') {
      return h(
        'div',
        { className: 'mt-skel' },
        h('i', { style: { width: '38%' } }),
        h('i', { style: { width: '64%' } }),
        h('i', { style: { width: '52%' } }),
        h('i', { style: { width: '70%' } }),
      )
    }
    if (status === 'needs-session' || status === 'error') {
      return h(
        'div',
        { className: 'mt-state-card' },
        h('h2', { className: 'mt-h2' }, status === 'needs-session' ? '还没有绑定会话' : '面板读不到数据'),
        h('p', { className: 'mt-muted-sm', style: { marginTop: 8, lineHeight: 1.7 } }, error),
        h(
          'div',
          { className: 'mt-actions', style: { marginTop: 12 } },
          h('button', { type: 'button', className: 'mt-btn primary', onClick: refresh }, '重试'),
        ),
        status === 'needs-session'
          ? h('p', { className: 'mt-muted-sm', style: { marginTop: 10 } }, '在任意会话的顶栏点一下「团队」，再回到这里。')
          : null,
      )
    }
    if (snapshot?.project && snapshot.project.initialized === false) {
      return h(EmptyProject, { project: snapshot.project, onRefresh: refresh })
    }
    if (view === 'approval') {
      return h(Approval, {
        snapshot,
        confirmingId: confirmingRunId,
        busy: approving,
        error: approveError,
        onAsk: setConfirmingRunId,
        onApprove: approveRun,
        onCancel: () => setConfirmingRunId(null),
        onOpenRun: (id) => {
          setOpenRunId(id)
          setView('runs')
        },
        // 待裁决任务：裁决卡的指令在任务详情里，所以这里只负责"送过去"
        onOpenTask: (id) => {
          setOpenTaskId(id)
          setView('tasks')
        },
      })
    }
    if (view === 'tasks') {
      if (openTask) return h(TaskDetail, {
        task: openTask,
        members: snapshot?.members ?? [],
        onBack: () => setOpenTaskId(null),
        // 任务详情里「看 Run」：同一份快照里就有那条 Run，切页即可
        onOpenRun: (id) => {
          setOpenRunId(id)
          setView('runs')
        },
      })
      return h(Tasks, { snapshot, onOpen: setOpenTaskId })
    }
    if (view === 'runs') {
      if (openRun) {
      return h(RunDetail, {
        run: openRun,
        snapshot,
        onBack: () => setOpenRunId(null),
        approval: {
          confirming: confirmingRunId === openRun.id,
          busy: approving,
          error: approveError,
          onAsk: (runId) => {
            setApproveError(null)
            setConfirmingRunId(runId)
          },
          onCancel: () => setConfirmingRunId(null),
          onApprove: approveRun,
        },
        actions: {
          pending: runAct,
          busy: runActBusy,
          error: runActError,
          onAsk: (kind, runId) => {
            setRunActError(null)
            setRunAct({ kind, runId })
          },
          onConfirm: (kind, runId) => actOnRun(kind, runId),
          onCancel: () => setRunAct(null),
        },
      })
    }
      return h(Runs, { snapshot, onOpen: setOpenRunId })
    }
    if (view === 'knowledge') {
      if (openKnowledge) return h(KnowledgeDetail, {
        entry: openKnowledge,
        onBack: () => setOpenKnowledgeId(null),
        // 知识里的"来源任务"点进去：同快照里就有那条任务
        onOpenTask: (id) => {
          setOpenTaskId(id)
          setView('tasks')
        },
      })
      return h(Knowledge, { snapshot, onOpen: setOpenKnowledgeId })
    }
    if (view === 'memory') {
      return h(Memory, { snapshot })
    }
    if (view === 'audit') {
      return h(Audit, { snapshot })
    }
    if (view === 'defs') {
      return h(Definitions, {
        snapshot,
        onGlobalAction: runGlobalAction,
        actionMessage: globalActionMessage,
      })
    }
    if (view === 'global') {
      return h(GlobalLibrary, {
        snapshot,
        onUpdate: runGlobalUpdate,
        message: globalMessage,
        busy: globalBusy,
        onSaveBlueprint: (id, payload) => runDefinitionSave('/myteam_blueprint_save', payload, setBlueprintMessage),
        onSaveWorkflow: (id, payload) => runDefinitionSave('/myteam_workflow_save', payload, setWorkflowMessage),
        blueprintMessage,
        workflowMessage,
        definitionBusy,
        onGlobalAction: runGlobalAction,
        actionMessage: globalActionMessage,
      })
    }
    if (view === 'settings') {
      return h(Settings, {
        snapshot,
        onUpdate: runProjectUpdate,
        message: projectMessage,
        busy: projectBusy,
        onMigrate: runMigrate,
        migrateMessage,
        migrateBusy,
      })
    }
    if (view === 'team') {
      if (openMember) {
        return h(MemberDetail, {
          member: openMember,
          teamName: openTeam?.name ?? openTeam?.id ?? null,
          onLoadLog: runMemberLog,
          onBack: () => setOpenMemberId(null),
          stop: {
            confirmingId: memberStopConfirming,
            busy: memberStopBusy,
            error: memberStopError,
            notice: memberStopNotice,
            onAsk: (id) => {
              setMemberStopError(null)
              setMemberStopNotice(null)
              setMemberStopConfirming(id)
            },
            onConfirm: (id) => stopMember(id),
            onCancel: () => setMemberStopConfirming(null),
          },
        })
      }
      return h(Team, {
        snapshot,
        onOpen: setOpenMemberId,
        onGo: go,
        onLoadAgentLog: runAgentLog,
        dissolve: {
          confirmingId: dissolveId,
          busy: dissolveBusy,
          error: dissolveError,
          onAsk: (teamId) => {
            setDissolveError(null)
            setDissolveId(teamId)
          },
          onCancel: () => setDissolveId(null),
          onConfirm: doDissolve,
        },
      })
    }
    return h(Overview, { snapshot, go })
  })()

  const presetInfo = snapshot?.session ?? null
  const commandMissing = typeof error === 'string' && /未解析|not resolved/i.test(error)
  if (scope === 'project' && (commandMissing || (presetInfo && presetInfo.isMyTeam !== true))) {
    return h(
      'div',
      { className: 'mt-root' },
      h(
        'div',
        { className: 'mt-pane', style: { padding: '18px 20px' } },
        h('h2', null, '团队视图不可用'),
        h(
          'p',
          { className: 'mt-muted-sm', style: { lineHeight: 1.9 } },
          '这个会话不是用「MyTeam 团队」预设启动的（预设：',
          h('span', { className: 'mt-mono' }, presetInfo?.preset ?? (commandMissing ? '非 MyTeam（命令未注册）' : '未知')),
          '），所以这里不读当前项目，也不会自动初始化项目。',
          h('br'),
          '全局库仍然可以看：左侧栏「MyTeam」。',
        ),
      ),
    )
  }
  if (scope === 'global') {
    return h(
      'div',
      { className: 'mt-root' },
      h(
        'div',
        { className: 'mt-pane', style: { padding: '18px 20px' } },
        h(
          'header',
          { className: 'mt-hd' },
          h(
            'div',
            null,
            h('h2', null, '全局库', h('span', { className: 'mt-scope' }, '· 与当前项目分开')),
            h('p', { className: 'mt-sub' }, h('span', null, '全局角色 / 蓝图 / 工作流；改这里不会改任何项目。要在项目里用，从项目的定义页「从全局库引入角色」或团队页建队发起')),
          ),
          h(
            'div',
            { className: 'mt-hd-r' },
            h('button', { type: 'button', className: 'mt-btn', onClick: () => refresh() }, '刷新'),
          ),
        ),
        snapshot
          ? h(GlobalLibrary, {
              snapshot,
              onUpdate: runGlobalUpdate,
              message: globalMessage,
              busy: globalBusy,
              onSaveBlueprint: (id, payload) => runDefinitionSave('/myteam_blueprint_save', payload, setBlueprintMessage),
              onSaveWorkflow: (id, payload) => runDefinitionSave('/myteam_workflow_save', payload, setWorkflowMessage),
              blueprintMessage,
              workflowMessage,
              definitionBusy,
              onGlobalAction: runGlobalAction,
              actionMessage: globalActionMessage,
            })
          : h('div', { className: 'mt-card' }, error ? `读不到全局库：${error}` : '正在读取全局库…'),
      ),
    )
  }

  return h(
    'div',
    { className: 'mt-root' },
    h(
      'aside',
      { className: 'mt-rail' },
      h('div', { className: 'mt-rail-brand' }, 'mt'),
      NAV.map((item) =>
        h(
          'button',
          {
            key: item.id,
            type: 'button',
            className: `mt-rail-btn${view === item.id ? ' on' : ''}`,
            onClick: () => setView(item.id),
            title: item.label,
          },
          h(Icon, { d: item.icon }),
          h('span', null, item.label),
        ),
      ),
    ),
    h(
      'div',
      { className: 'mt-pane' },
      h(
        'header',
        { className: 'mt-hd' },
        h(
          'div',
          null,
          h(
            'h2',
            null,
            '团队视图',
            h('span', { className: 'mt-scope' }, '· 当前项目'),
            // 会话头偶尔与插件挂载不一致（真机：徽章 MyTeam、工具都在，header 却是 standard）。
            // 这时面板照样可用，但把真实值标出来，避免"为什么和你说的不一样"。
            snapshot?.session?.preset && snapshot.session.preset !== 'myteam'
              ? h(
                  'span',
                  { className: 'mt-scope', title: '会话头的 agentPreset 与插件挂载不一致，面板按“插件可用”展示' },
                  `（会话头：${snapshot.session.preset}）`,
                )
              : null,
          ),
          snapshot?.project?.initialized === false
            ? h(
                'p',
                { className: 'mt-sub' },
                h('span', null, '项目未初始化'),
                h('i'),
                h('span', null, '让队长调用 myteam_init，或点右上「初始化项目」（人类入口，不需要模型）'),
              )
            : h(
            'p',
            { className: 'mt-sub' },
            h('span', null, `${counts?.teamsActive ?? counts?.teams ?? '—'} 个团队`),
            h('i'),
            h('span', null, `${counts?.members ?? '—'} 名成员`),
            h('i'),
            h('span', null, `${counts?.tasks ?? '—'} 个任务`),
            h('i'),
            h('span', null, `${counts?.runs ?? '—'} 个 Run`),
            h('i'),
            h('span', null, `${counts?.knowledge ?? '—'} 条知识`),
            h('span', { style: { marginLeft: 6 } }, '数据来自项目事件日志'),
          ),
        ),
        h(
          'div',
          { className: 'mt-hd-r' },
          snapshot?.project?.initialized === false
            ? h(
                'button',
                {
                  type: 'button',
                  className: 'mt-btn primary',
                  disabled: initBusy,
                  onClick: () => void runProjectInit(),
                  title: '写 <工作区>/.myteam/project.json（已有就不覆盖）',
                },
                initBusy ? '初始化中…' : '初始化项目',
              )
            : null,
          h(
            'button',
            {
              type: 'button',
              className: 'mt-btn',
              title: autoRefresh
                ? '关掉自动刷新（每 30 秒一条会话命令，会写进会话轨迹）'
                : '打开自动刷新（每 30 秒一条会话命令，会写进会话轨迹）',
              onClick: () => setAutoRefresh(!autoRefresh),
            },
            autoRefresh ? '自动刷新：开' : '自动刷新：关',
          ),
          h(
            'button',
            { type: 'button', className: 'mt-ibtn', onClick: () => void refresh(), title: '刷新' },
            h(Icon, { d: 'M20 11a8 8 0 1 0-2 5.5M20 5v6h-6' }),
            h('span', null, '刷新'),
          ),
        ),
      ),
      initError ? h('div', { className: 'mt-card', style: { margin: '10px 14px 0' } }, initError) : null,
      initNotice ? h('div', { className: 'mt-card', style: { margin: '10px 14px 0' } }, initNotice) : null,
      h(
        'div',
        { className: 'mt-bar' },
        snapshot?.project?.initialized === false
          ? h('span', { className: 'mt-chip' }, '等待初始化')
          : [
              h('span', { key: 'rev', className: 'mt-chip' }, `rev ${snapshot?.rev ?? '—'}`),
              h('span', { key: 'cmd', className: 'mt-chip' }, `${counts?.commandsPending ?? 0} 个工作单待处理`),
              h('span', { key: 'active', className: 'mt-chip' }, `${counts?.membersActive ?? 0} 人可接活`),
              snapshot?.degraded
                ? h('span', { key: 'bad', className: 'mt-chip' }, `${counts?.unavailable ?? 0} 个实体异常`)
                : null,
            ],
      ),
      h('div', { className: 'mt-body' }, body),
    ),
  )
}

    /** 左侧栏入口的图标 */
/** 会话页签「团队视图」：项目级视图。只有 MyTeam 预设的会话才读项目数据。 */
function MyTeamProjectView(props) {
  const sessionId = typeof props.sessionId === 'string' ? props.sessionId : null
  return h(MyTeamPanel, { scope: 'project', sessionId })
}

function MyTeamIcon() {
  return h(
    'svg',
    {
      viewBox: '0 0 24 24',
      width: 18,
      height: 18,
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.75,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      'aria-hidden': true,
    },
    h('circle', { cx: 8, cy: 9, r: 3 }),
    h('circle', { cx: 16, cy: 15, r: 3 }),
    h('path', { d: 'M8 12v2a3 3 0 0 0 3 3h2' }),
  )
}



  const apply = (ctx) => {
        clientCtx = ctx
        ensureStyle()

        // 中央面板（keyed）：左侧栏「MyTeam」→ 全局视图
        ctx.slots.inject('main', () =>
          ctx.slots.register({ name: 'main', key: PANEL_ID }, (props) =>
            h(MyTeamPanel, { scope: 'global', sessionId: props.sessionId ?? null, sessionsHook: props.useSessions }),
          ),
        )
        // 项目视图：会话页签「团队视图」（不需要左侧栏入口）
        ctx.slots.inject('main', () =>
          ctx.slots.register({ name: 'main', key: PANEL_PROJECT_ID }, (props) => h(MyTeamProjectView, props)),
        )
        // 左侧栏入口
        ctx.slots.inject('sidebar.panellist', () =>
          ctx.slots.register({ name: 'sidebar.panellist', id: PANEL_ID, order: 20, label: 'MyTeam' }, MyTeamIcon),
        )
        // 会话页签：放在「对话 / 轨迹」后面（项目级视图的唯一入口）
        ctx.slots.inject('conversation.view', () =>
          ctx.slots.register(
            { name: 'conversation.view', id: 'myteam-project', order: 20, label: '团队视图' },
            (props) => h(MyTeamProjectView, props),
          ),
        )
  }

  return { MyTeamPanel, MyTeamProjectView, MyTeamIcon, apply }
}

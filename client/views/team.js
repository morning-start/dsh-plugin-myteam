/**
 * 团队页 + 成员卡 + 成员详情 + 名册树 + 临时子代理区。
 *
 * 成员卡整卡可点（进详情），名册树按 parentId 递归；子代理区只列"宿主当前加载的会话"，
 * 不编父子关系（宿主 API 要 exact live caller）。
 */

import { STATUS_ZH, shortId, statusDot } from '../format.js'

export function MemberCard({ h, member, onOpen, ui }) {
  const role = member.role
  const name = member.instanceName || member.roleId
  return h(
    'button',
    {
      type: 'button',
      className: 'mt-mcard',
      onClick: () => onOpen(member.id),
      'aria-label': `${name} · ${role?.name ?? member.roleId}`,
    },
    h(
      'div',
      { className: 'mt-mcard-h' },
      h('span', { className: 'mt-av' }, name.slice(0, 1)),
      h('span', { className: 'mt-nm' }, name),
      h('span', { className: 'mt-dchip' }, `d${member.depth}`),
      h('span', { className: 'mt-grow' }),
      h('span', { className: 'mt-tag' }, STATUS_ZH[member.status] ?? member.status),
    ),
    h(
      'div',
      { className: 'mt-doing' },
      h('span', { className: statusDot(member.doing?.status ?? member.status) }),
      h(
        'span',
        { className: 'mt-t' },
        member.doing ? `${member.doing.id} · ${member.doing.title}` : '空闲 · 没有在手任务',
      ),
    ),
    h('p', { className: 'mt-purpose' }, role?.purpose || '（角色定义未读到，职责未知）'),
    h(
      'div',
      { className: 'mt-cap' },
      h(ui.ChipRow, { k: '工具', items: role?.allow ?? [], mono: true }),
      h(ui.ChipRow, { k: 'Skill', items: role?.skills ?? [] }),
      h(
        'div',
        { className: 'mt-cap-row' },
        h('span', { className: 'mt-cap-k' }, '写集'),
        h(
          'span',
          { className: 'mt-cap-v' },
          member.patterns.length === 0
            ? h('span', { className: 'mt-cap-more' }, '只读（写集为空）')
            : member.patterns
                .slice(0, 2)
                .map((pattern) => h('span', { key: pattern, className: 'mt-kw mt-mono' }, pattern)),
          member.patterns.length > 2
            ? h(
                'span',
                { className: 'mt-cap-more', title: member.patterns.join('、') },
                `…${member.patterns.length - 2}`,
              )
            : null,
        ),
      ),
    ),
    h(
      'div',
      { className: 'mt-foot' },
      h('span', null, `gen ${member.generation ?? '—'} · ${member.children} 子成员`),
      member.roleHash ? h('span', null, `hash ${String(member.roleHash).slice(0, 4)}…`) : null,
      h('span', { className: 'mt-go' }, '查看 ›'),
    ),
  )
}

export function RosterTree({ h, snapshot, teams, onOpen }) {
  const members = snapshot.members ?? []
  return h(
    'div',
    null,
    teams.map((team) => {
      const roster = members.filter((member) => member.teamId === team.id)
      const subs = roster.filter((member) => member.parentId).length
      const ids = new Set(roster.map((member) => member.id))
      const roots = roster.filter((member) => !member.parentId || !ids.has(member.parentId))

      /** @param {any} member @returns {any[]} */
      const row = (member) => {
        const name = member.instanceName || member.roleId
        const kids = roster.filter((child) => child.parentId === member.id)
        return [
          h(
            'div',
            { key: member.id, className: `mt-tr d${member.depth}`, onClick: () => onOpen(member.id) },
            h('span', { className: 'mt-av' }, name.slice(0, 1)),
            h('span', { className: 'mt-nm' }, name),
            h('span', { className: 'mt-tag' }, member.depth >= 2 ? `d${member.depth} · 硬上限` : `d${member.depth}`),
            member.status !== 'active' && member.status !== 'paused'
              ? h('span', { className: 'mt-tag' }, STATUS_ZH[member.status] ?? member.status)
              : null,
            h(
              'span',
              { className: 'mt-tr-meta' },
              member.doing ? `${member.doing.id} · ${member.doing.title}` : '空闲',
              kids.length > 0 ? ` · ${kids.length} 个子成员` : '',
            ),
            h('span', { className: 'mt-grow' }),
            h('span', { className: 'mt-mono mt-muted-sm' }, member.patterns[0] ?? '只读'),
          ),
          ...kids.flatMap((child) => row(child)),
        ]
      }

      return h(
        'section',
        { key: team.id, className: 'mt-team' },
        h(
          'div',
          { className: 'mt-team-h' },
          h('span', { className: 'mt-dot run' }),
          h('b', null, team.name || team.id),
          h('span', { className: 'mt-team-n' }, `${roster.length} 名成员 · 含 ${subs} 子`),
        ),
        h(
          'div',
          { className: 'mt-tree' },
          h(
            'div',
            { className: 'mt-tr d0' },
            h('span', { className: 'mt-av' }, (team.name || team.id).slice(0, 1)),
            h('span', { className: 'mt-nm' }, '队长位置'),
            h('span', { className: 'mt-tag' }, 'd0'),
            h(
              'span',
              { className: 'mt-tr-meta' },
              `位置，不是角色或成员 · gen ${team.captain?.generation ?? '—'} · ${STATUS_ZH[team.captain?.status] ?? team.captain?.status ?? '未知'}`,
            ),
          ),
          ...roots.flatMap((member) => row(member)),
        ),
      )
    }),
  )
}

export function Subagents({ h, items, onLoadLog, useState }) {
  const [openId, setOpenId] = useState(null)
  const [busyId, setBusyId] = useState(null)
  const [logs, setLogs] = useState({})
  const open = async (sessionId) => {
    if (openId === sessionId) {
      setOpenId(null)
      return
    }
    setOpenId(sessionId)
    if (logs[sessionId]) return
    setBusyId(sessionId)
    try {
      const result = await onLoadLog(sessionId)
      setLogs((prev) => ({ ...prev, [sessionId]: result }))
    } finally {
      setBusyId(null)
    }
  }
  return h(
    'section',
    { className: 'mt-team', style: { marginTop: 12 } },
    h(
      'div',
      { className: 'mt-team-h' },
      h('b', null, '子代理'),
      h('span', { className: 'mt-tag' }, `${items.length} 个在跑`),
      h('span', { className: 'mt-grow' }),
      h('span', { className: 'mt-muted-sm' }, '宿主只列当前加载的会话；成员在名册里，这里不重复'),
    ),
    items.length === 0
      ? h('p', { className: 'mt-muted-sm', style: { marginTop: 6 } }, '没有正在加载的子代理会话。')
      : h(
          'div',
          { style: { marginTop: 6, display: 'flex', flexDirection: 'column', gap: 6 } },
          items.map((item) =>
            h(
              'div',
              { key: item.sessionId },
              h(
                'div',
                { className: 'mt-actions', style: { alignItems: 'center' } },
                h('span', { className: 'mt-tag mt-mono' }, item.sessionId),
                item.preset ? h('span', { className: 'mt-tag' }, item.preset) : null,
                item.cwd ? h('span', { className: 'mt-muted-sm', title: item.cwd }, item.cwd.length > 40 ? `…${item.cwd.slice(-38)}` : item.cwd) : null,
                h('span', { className: 'mt-grow' }),
                h('button', { type: 'button', className: 'mt-btn', onClick: () => open(item.sessionId) }, openId === item.sessionId ? '收起记录' : '看记录'),
              ),
              openId === item.sessionId
                ? h(
                    'div',
                    { style: { marginTop: 6 } },
                    busyId === item.sessionId
                      ? h('p', { className: 'mt-muted-sm' }, '正在读…')
                      : logs[item.sessionId]?.error
                        ? h('p', { className: 'mt-muted-sm' }, `读不到：${logs[item.sessionId].error}`)
                        : h(
                            'pre',
                            { className: 'mt-pre', style: { maxHeight: 260, overflow: 'auto', whiteSpace: 'pre-wrap' } },
                            (logs[item.sessionId]?.lines ?? []).join('\n') || '没有记录',
                          ),
                  )
                : null,
            ),
          ),
        ),
  )
}

export function renderTeam({ h, snapshot, onOpen, dissolve, onLoadAgentLog, useState, ui }) {
  const [tree, setTree] = useState(false)
  const [creatingTeam, setCreatingTeam] = useState(false)
  const [appointingTeam, setAppointingTeam] = useState(null)
  const teams = snapshot.teams ?? []
  const members = snapshot.members ?? []
  const roles = snapshot.roles ?? []
  const activeCount = members.filter((member) => member.status === 'active').length
  const leftAll = members.filter((member) => member.status === 'released' || member.status === 'archived').length
  if (teams.length === 0) return h('div', { className: 'mt-empty' }, '还没有团队。')

  return h(
    'div',
    null,
    h(ui.Unavailable, { snapshot }),
    dissolve?.error ? h('div', { className: 'mt-action-err', style: { marginTop: 10 } }, dissolve.error) : null,
    h(
      'p',
      { className: 'mt-mem-sub' },
      h('span', null, `${teams.length} 个团队`),
      h('i', { className: 'mt-sep' }),
      h('span', null, `${members.length} 名成员`),
      leftAll > 0 ? h('span', { className: 'mt-muted-sm', style: { marginLeft: -4 } }, `（${leftAll} 已离开）`) : null,
      h('i', { className: 'mt-sep' }),
      h('span', null, `${activeCount} 名可接活`),
      h('span', { className: 'mt-grow' }),
      h('button', { type: 'button', className: 'mt-btn', onClick: () => setCreatingTeam(!creatingTeam) }, creatingTeam ? '收起表单' : '新建团队'),
      h('button', { type: 'button', className: 'mt-btn', onClick: () => setTree(!tree) }, tree ? '名册卡' : '名册树'),
    ),
    creatingTeam
      ? h(ui.InstructionCard, {
          title: '新建团队',
          hint: '面板只生成指令：发给队长后由 myteam_create_team 建队，队长的会话在建立时绑上。',
          specs: [
            { key: 'name', label: '团队名', placeholder: '例如：结算队' },
            { key: 'goal', label: '目标', placeholder: '例如：把结算页做到能交付', multiline: true },
          ],
          makeParams: (values) => {
            const name = values.name.trim()
            const goal = values.goal.trim()
            if (!name) return { error: '先填团队名' }
            if (!goal) return { error: '先填目标——没有目标团队不知道自己为什么存在' }
            return { tool: 'myteam_create_team', params: { name, goal } }
          },
          onClose: () => setCreatingTeam(false),
        })
      : null,
    appointingTeam
      ? h(ui.InstructionCard, {
          title: `聘成员到 ${appointingTeam}`,
          hint: `面板只生成指令：发给队长后由 myteam_appoint 聘任。角色的写集不能与在册成员重叠，必要时带 zoneSubset。本队目前在册 ${(snapshot.members ?? []).filter((member) => member.teamId === appointingTeam).length} 名，深度上限 2。`,
          choices: roles.map((role) => ({
            key: 'roleId',
            value: role.id,
            label: `${role.name || role.id}${role.hash ? ` · ${String(role.hash).slice(0, 8)}` : ''}`,
            detail: `写集 ${role.writeZones.join(' / ') || '未声明'} · 工具 ${role.allow.join(', ') || '未声明'}`,
          })),
          specs: [
            { key: 'roleId', label: '角色 id（点上面选，或直接填）', placeholder: '例如：code-front' },
            { key: 'zoneSubset', label: 'zone 子集（逗号分隔，可空）', placeholder: 'frontend' },
            { key: 'instanceName', label: '实例名（可空）', placeholder: '例如：结算页前端' },
            { key: 'memberId', label: '预分配 memberId（可空）', placeholder: 'member-2-xxxx' },
          ],
          makeParams: (values) => {
            const roleId = values.roleId.trim()
            if (!roleId) return { error: '先填角色 id' }
            /** @type {Record<string, unknown>} */
            const params = { teamId: appointingTeam, roleId }
            const zones = values.zoneSubset
              .split(',')
              .map((item) => item.trim())
              .filter((item) => item !== '')
            if (zones.length > 0) params.zoneSubset = zones
            if (values.instanceName.trim()) params.instanceName = values.instanceName.trim()
            if (values.memberId.trim()) params.memberId = values.memberId.trim()
            return { tool: 'myteam_appoint', params }
          },
          onClose: () => setAppointingTeam(null),
        })
      : null,
    tree
      ? RosterTree({ h, snapshot, teams, onOpen })
      : teams.map((team) => {
          const roster = members.filter((member) => member.teamId === team.id)
          const active = roster.filter((member) => member.status === 'active').length
          const live = roster.filter((member) => member.status === 'active' || member.status === 'paused')
          const left = roster.filter((member) => member.status === 'released' || member.status === 'archived')
          return h(
            'section',
            { key: team.id, className: 'mt-team' },
            h(
              'div',
              { className: 'mt-team-h' },
              h('span', { className: 'mt-dot run' }),
              h('b', null, team.name || team.id),
              h('span', { className: 'mt-tag' }, STATUS_ZH[team.status] ?? team.status ?? '—'),
              team.status !== 'dissolved'
                ? h('button', { key: 'appoint', type: 'button', className: 'mt-btn', onClick: () => setAppointingTeam(team.id) }, '聘成员')
                : null,
              dissolve && team.status !== 'dissolved'
                ? dissolve.confirmingId === team.id
                  ? [
                      h(
                        'button',
                        { key: 'yes', type: 'button', className: 'mt-btn primary', disabled: dissolve.busy, onClick: () => dissolve.onConfirm(team.id) },
                        dissolve.busy ? '解散中…' : '确认解散',
                      ),
                      h('button', { key: 'no', type: 'button', className: 'mt-btn', onClick: dissolve.onCancel }, '取消'),
                    ]
                  : h('button', { key: 'ask', type: 'button', className: 'mt-btn', onClick: () => dissolve.onAsk(team.id) }, '解散')
                : null,
              h('span', { className: 'mt-team-n' }, `${live.length} 名在册${left.length > 0 ? ` · ${left.length} 名已离开` : ''}`),
            ),
            h(
              'div',
              { className: 'mt-team-meta' },
              h('span', { className: 'mt-k' }, '队长'),
              h(
                'span',
                { className: 'mt-v' },
                `会话 ${shortId(team.captain?.sessionId)} · gen ${team.captain?.generation ?? '—'} · ${
                  STATUS_ZH[team.captain?.status] ?? team.captain?.status ?? '未知'
                }`,
              ),
              h('span', { className: 'mt-k' }, '成员'),
              h('span', { className: 'mt-v' }, `${live.length} 名在册 · ${active} 名可接活${left.length > 0 ? ` · ${left.length} 名已离开` : ''}`),
              h('span', { className: 'mt-k' }, '目标'),
              h('span', { className: 'mt-v', title: team.goal || '' }, team.goal || '（没有目标）'),
            ),
            roster.length === 0
              ? h('div', { className: 'mt-empty', style: { marginTop: 10 } }, '这个团队还没有成员。让队长聘任（myteam_appoint）。')
              : h(
                  'div',
                  null,
                  live.length === 0
                    ? h('div', { className: 'mt-empty', style: { marginTop: 10 } }, '没有在册成员（都已离开）。')
                    : h(
                        'div',
                        { className: 'mt-cards mt-team-roster' },
                        live.map((member) => h(MemberCard, { key: member.id, member, onOpen, ui, h })),
                      ),
                  left.length > 0
                    ? h(
                        'div',
                        { className: 'mt-left-group' },
                        h(
                          'div',
                          { className: 'mt-layer' },
                          h('b', null, '已离开'),
                          h('span', null, `${left.length} 名`),
                          h('i'),
                        ),
                        h(
                          'div',
                          { className: 'mt-cards mt-team-roster' },
                          left.map((member) => h(MemberCard, { key: member.id, member, onOpen, ui, h })),
                        ),
                      )
                    : null,
                ),
          )
        }),
    Subagents({
      h,
      items: snapshot.subagents ?? [],
      onLoadLog: onLoadAgentLog ?? (async () => ({ error: '面板没有接上读取通道' })),
      useState,
    }),
  )
}

export function renderMemberDetail({ h, member, teamName, onBack, onLoadLog, useState }) {
  const role = member.role
  const list = (items) => (items.length === 0 ? '未声明' : items.join('、'))
  const name = member.instanceName || member.roleId
  const [log, setLog] = useState(null)
  const [logBusy, setLogBusy] = useState(false)
  const [logOpen, setLogOpen] = useState(false)
  const openLog = async () => {
    setLogOpen(true)
    if (log !== null || typeof onLoadLog !== 'function' || !member.sessionId) return
    setLogBusy(true)
    try {
      setLog(await onLoadLog(member.sessionId))
    } finally {
      setLogBusy(false)
    }
  }
  const kv = (label, value) =>
    [h('span', { key: `${label}-k`, className: 'mt-k' }, label), h('span', { key: `${label}-v`, className: 'mt-v', title: String(value) }, value)]

  return h(
    'div',
    null,
    h(
      'div',
      { className: 'mt-actions', style: { marginBottom: 6 } },
      h('button', { type: 'button', className: 'mt-back', onClick: onBack }, '‹ 返回名册'),
      h('span', { className: 'mt-grow' }),
      member.sessionId
        ? h('button', { type: 'button', className: 'mt-btn', onClick: openLog }, logOpen ? '收起记录' : '看子代理记录')
        : h('span', { className: 'mt-muted-sm' }, '没有会话（未 spawn）'),
    ),
    logOpen
      ? h(
          'div',
          { className: 'mt-team', style: { marginTop: 8 } },
          h(
            'div',
            { className: 'mt-team-h' },
            h('b', null, '子代理会话记录'),
            h('span', { className: 'mt-tag mt-mono' }, member.sessionId ?? ''),
            h('span', { className: 'mt-grow' }),
            h('span', { className: 'mt-muted-sm' }, '只读；最近 40 条事件'),
          ),
          logBusy
            ? h('p', { className: 'mt-muted-sm' }, '正在读…')
            : log && log.error
              ? h('p', { className: 'mt-muted-sm' }, `读不到：${log.error}`)
              : log && log.lines && log.lines.length > 0
                ? h(
                    'pre',
                    { className: 'mt-pre', style: { maxHeight: 360, overflow: 'auto', whiteSpace: 'pre-wrap' } },
                    log.lines.join('\n'),
                  )
                : h('p', { className: 'mt-muted-sm' }, log?.text ?? '没有记录'),
        )
      : null,
    h(
      'div',
      { className: 'mt-mem-hd' },
      h(
        'div',
        null,
        h(
          'h2',
          { className: 'mt-h2' },
          h('span', { className: 'mt-av', style: { marginRight: 8 } }, name.slice(0, 1)),
          name,
          h('span', { className: 'mt-tag' }, `d${member.depth}`),
          h('span', { className: 'mt-tag' }, STATUS_ZH[member.status] ?? member.status),
        ),
        h(
          'p',
          { className: 'mt-mem-sub' },
          h('span', { className: 'mt-mono' }, member.id),
          h('i', { className: 'mt-sep' }),
          h('span', null, teamName ?? member.teamId),
          h('i', { className: 'mt-sep' }),
          h('span', null, `角色 ${role?.name ?? member.roleId}`),
          h('i', { className: 'mt-sep' }),
          h('span', null, `gen ${member.generation ?? '—'}`),
        ),
      ),
    ),
    h(
      'div',
      { className: 'mt-chipbar' },
      h('span', { className: 'mt-chip' }, `深度 ${member.depth}`),
      h('span', { className: 'mt-chip' }, `${member.children} 个子成员`),
      h('span', { className: 'mt-chip' }, member.hasSession ? '会话已绑定' : '会话未绑定'),
      h('span', { className: 'mt-chip mt-mono' }, member.roleHash ? `hash ${String(member.roleHash).slice(0, 12)}` : 'hash 未读到'),
    ),
    member.status === 'paused'
      ? h('div', { className: 'mt-banner plan', style: { margin: '10px 0 0' } },
          h('span', { className: 'mt-banner-ic' }, '!'),
          h('div', null, h('b', null, '这个成员已暂停'), h('span', null, '新活不会再派给它；恢复要队长调用 myteam_resume。')),
        )
      : null,
    h('div', { className: 'mt-layer' }, h('b', null, '在做的事'), h('i')),
    h(
      'div',
      { className: 'mt-card' },
      member.doing
        ? h(
            'div',
            { className: 'mt-line' },
            h('span', { className: 'mt-line-tx', style: { whiteSpace: 'normal' } }, `${member.doing.id} · ${member.doing.title}`),
            h('span', { className: 'mt-line-meta' }, STATUS_ZH[member.doing.status] ?? member.doing.status ?? ''),
          )
        : h('span', { className: 'mt-muted-sm' }, '空闲（没有进行中的任务）'),
    ),
    h('div', { className: 'mt-layer' }, h('b', null, '角色定义'), h('span', null, '聘任快照'), h('i')),
    h(
      'div',
      { className: 'mt-card' },
      h(
        'div',
        { className: 'mt-team-meta' },
        kv('职责', role?.purpose || '（角色定义未读到）'),
        kv('工具 allow', list(role?.allow ?? [])),
        kv('工具 deny', list(role?.deny ?? [])),
        kv('Skill', list(role?.skills ?? [])),
      ),
    ),
    h('div', { className: 'mt-layer' }, h('b', null, '写集'), h('span', null, member.patterns.length === 0 ? '只读' : `${member.patterns.length} 条`), h('i')),
    h(
      'div',
      { className: 'mt-card' },
      member.patterns.length === 0
        ? h('span', { className: 'mt-muted-sm' }, '写集为空：这个成员只能读。')
        : h(
            'div',
            { className: 'mt-kws' },
            member.patterns.map((pattern) => h('span', { key: pattern, className: 'mt-kw mt-mono' }, pattern)),
          ),
    ),
    h(
      'div',
      { className: 'mt-layer' },
      h('b', null, '读集'),
      h('span', null, member.readSet?.wildcard === false ? `${(member.readSet?.patterns ?? []).length} 条` : '不限'),
      h('i'),
    ),
    h(
      'div',
      { className: 'mt-card' },
      member.readSet?.wildcard === false
        ? h(
            'div',
            { className: 'mt-kws' },
            (member.readSet?.patterns ?? []).map((pattern) => h('span', { key: pattern, className: 'mt-kw mt-mono' }, pattern)),
          )
        : h('span', { className: 'mt-muted-sm' }, '聘任时没有指定读边界：这个成员可以读整个项目。'),
    ),
    h('div', { className: 'mt-layer' }, h('b', null, '记录'), h('i')),
    h(
      'div',
      { className: 'mt-card' },
      h(
        'div',
        { className: 'mt-team-meta' },
        kv('roleHash', member.roleHash ?? '—'),
        kv('违规计数', `${member.violations}（提示；判据是完成时的事后核）`),
        kv('世代 / 深度', `gen ${member.generation ?? '—'} · d${member.depth}`),
      ),
    ),
  )
}
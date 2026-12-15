/**
 * 团队页 + 成员卡 + 成员详情 + 名册树 + 临时子代理区。
 *
 * 成员卡整卡可点（进详情），名册树按 parentId 递归；子代理区只列"宿主当前加载的会话"，
 * 不编父子关系（宿主 API 要 exact live caller）。
 */

import { STATUS_ZH, shortId, statusDot } from '../format.js'
import { buildBlueprintInstructions } from './definitions.js'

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

/**
 * 新建团队向导：三种入口共用一个表单。
 *
 * - 手动：只生成 `myteam_create_team`；
 * - 蓝图：把蓝图 roster 展开成「角色 × 数量 + zone 勾选」，生成 create + appoint 序列
 *   （复用 `buildBlueprintInstructions`，与全局库的「用蓝图建队」同一份逻辑）；
 * - 全局角色：P2 才做，这里先占位并说明，不假装可用。
 *
 * 面板仍然只生成指令，不替模型调队长工具（actor 是 captain）。
 */
export function TeamWizard({ h, snapshot, initial, onClose, useState }) {
  const zoneMap = snapshot.project?.zones?.zones ?? snapshot.project?.zones ?? {}
  const zoneNames = Object.keys(zoneMap)
  const roleById = new Map()
  for (const role of [...(snapshot.global?.roles ?? []), ...(snapshot.roles ?? [])]) roleById.set(role.id, role)
  const projectRoleIds = new Set((snapshot.roles ?? []).map((role) => role.id))
  const globalRoles = snapshot.global?.roles ?? []
  const selectableRoles = initial?.mode === 'append'
    ? [...(snapshot.roles ?? []), ...globalRoles.filter((role) => !projectRoleIds.has(role.id))]
    : globalRoles
  const blueprints = snapshot.global?.blueprints ?? []
  const [tab, setTab] = useState(initial?.mode === 'append' ? 'roles' : initial?.mode === 'blueprint' ? 'blueprint' : initial?.mode === 'roles' ? 'roles' : 'manual')
  const [teamId, setTeamId] = useState(initial?.teamId ?? '')
  const [name, setName] = useState('')
  const [goal, setGoal] = useState('')
  const [blueprintId, setBlueprintId] = useState(initial?.blueprintId ?? blueprints[0]?.id ?? '')
  const [picks, setPicks] = useState([])
  const [roleRows, setRoleRows] = useState([])
  const [rolePicks, setRolePicks] = useState([])
  const [copyRoles, setCopyRoles] = useState(true)
  const [output, setOutput] = useState('')
  const [error, setError] = useState(null)
  const blueprint = blueprints.find((item) => item.id === blueprintId) ?? null
  const defaultZones = (roleId) => (roleById.get(roleId)?.writeZones ?? []).filter((zone) => zoneNames.includes(zone))
  const slotsOf = (item) => {
    const slots = []
    for (const slot of item?.roster ?? []) {
      for (let index = 0; index < (slot.count ?? 1); index += 1) {
        slots.push({ roleId: slot.roleId, zones: defaultZones(slot.roleId) })
      }
    }
    return slots
  }
  const expandRows = (rows) => {
    const out = []
    for (const row of rows) {
      for (let index = 0; index < row.count; index += 1) out.push({ roleId: row.roleId, zones: defaultZones(row.roleId) })
    }
    return out
  }
  const chooseBlueprint = (id) => {
    setBlueprintId(id)
    const item = blueprints.find((entry) => entry.id === id) ?? null
    setPicks(slotsOf(item))
    setName(item?.name || '')
    setGoal(item?.purpose || '')
    setTeamId(item ? 'team-' + item.id : '')
    setOutput('')
    setError(null)
  }
  const setZones = (list, setList, index, zone) => {
    setList(list.map((pick, at) => at === index ? { ...pick, zones: pick.zones.includes(zone) ? pick.zones.filter((item) => item !== zone) : [...pick.zones, zone] } : pick))
    setOutput('')
    setError(null)
  }
  const toggleRole = (roleId) => {
    const exists = roleRows.some((row) => row.roleId === roleId)
    const rows = exists ? roleRows.filter((row) => row.roleId !== roleId) : [...roleRows, { roleId, count: 1 }]
    setRoleRows(rows)
    setRolePicks(expandRows(rows))
    setOutput('')
    setError(null)
  }
  const setCount = (roleId, raw) => {
    const count = Math.max(1, Math.min(8, Math.floor(Number(raw) || 1)))
    const rows = roleRows.map((row) => (row.roleId === roleId ? { ...row, count } : row))
    setRoleRows(rows)
    setRolePicks(expandRows(rows))
    setOutput('')
    setError(null)
  }
  const generate = () => {
    if (tab === 'manual') {
      if (!name.trim()) return setError('先填团队名')
      if (!goal.trim()) return setError('先填目标——没有目标团队不知道自己为什么存在')
      const params = { name: name.trim(), goal: goal.trim() }
      if (teamId.trim()) params.teamId = teamId.trim()
      setError(null)
      setOutput('请调用 myteam_create_team，参数如下：\n' + JSON.stringify(params, null, 2))
      return
    }
    if (tab === 'blueprint') {
      if (!blueprint) return setError('先选一张蓝图（全局库还没有蓝图的话，去全局库新建）')
      const built = buildBlueprintInstructions({
        blueprint,
        zoneNames,
        roleById,
        teamId: teamId.trim() || 'team-' + blueprint.id,
        name: name.trim() || blueprint.name || blueprint.id,
        goal: goal.trim() || blueprint.purpose || '',
        picks,
      })
      if (built.error) return setError(built.error)
      setError(null)
      setOutput(built.text)
      return
    }
    if (roleRows.length === 0) return setError('先勾选至少一个角色')
    const append = initial?.mode === 'append'
    if (!append && !name.trim()) return setError('先填团队名')
    if (!append && !goal.trim()) return setError('先填目标——没有目标团队不知道自己为什么存在')
    const synthetic = { id: 'from-global-roles', roster: roleRows.map((row) => ({ roleId: row.roleId, count: row.count })) }
    const built = buildBlueprintInstructions({
      blueprint: synthetic,
      zoneNames,
      roleById,
      teamId: teamId.trim() || 'team-from-roles',
      name: name.trim(),
      goal: goal.trim(),
      picks: rolePicks,
      append,
    })
    if (built.error) return setError(built.error)
    const copies = copyRoles
      ? roleRows.filter((row) => !projectRoleIds.has(row.roleId)).map((row) => '/myteam_global_copy {"kind":"role","id":"' + row.roleId + '","to":"project"}')
      : []
    setError(null)
    setOutput((copies.length > 0 ? '先把全局角色复制到项目：\n' + copies.join('\n') + '\n\n' : '') + built.text)
  }
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(output)
    } catch {
      /* 剪贴板不可用就让人手选 */
    }
  }
  return h(
    'section',
    { className: 'mt-team', style: { marginBottom: 12 } },
    h(
      'div',
      { className: 'mt-team-h' },
      h('b', null, initial?.mode === 'append' ? '追加成员到已有团队' : '新建团队'),
      h('span', { className: 'mt-muted-sm' }, initial?.mode === 'append' ? `teamId：${initial.teamId ?? '—'}；只生成 myteam_appoint 指令` : '面板只生成指令：发给队长后由对应的 myteam_* 工具执行'),
      h('span', { className: 'mt-grow' }),
      h('button', { type: 'button', className: 'mt-btn', onClick: onClose }, '收起'),
    ),
    initial?.mode === 'append'
      ? null
      : h(
          'div',
          { className: 'mt-actions', style: { marginTop: 8 } },
          h('button', { type: 'button', className: 'mt-btn' + (tab === 'manual' ? ' primary' : ''), onClick: () => setTab('manual') }, '手动新建'),
          h('button', { type: 'button', className: 'mt-btn' + (tab === 'blueprint' ? ' primary' : ''), onClick: () => setTab('blueprint') }, '从蓝图构建'),
          h(
            'button',
            { type: 'button', className: 'mt-btn' + (tab === 'roles' ? ' primary' : ''), onClick: () => setTab('roles') },
            initial?.mode === 'append' ? '选角色追加' : '从全局角色选配',
          ),
        ),
    tab === 'blueprint'
      ? h(
          'div',
          { style: { marginTop: 10 } },
          blueprints.length === 0
            ? h('div', { className: 'mt-muted-sm' }, '全局库还没有蓝图；去左侧栏 MyTeam → 蓝图新建一张，或先用手动新建。')
            : h(
                'div',
                { className: 'mt-kws' },
                blueprints.map((item) =>
                  h(
                    'button',
                    {
                      key: item.id,
                      type: 'button',
                      className: 'mt-kw' + (item.id === blueprintId ? ' primary' : ''),
                      onClick: () => chooseBlueprint(item.id),
                    },
                    item.name || item.id,
                  ),
                ),
              ),
          blueprint
            ? h(
                'div',
                { style: { marginTop: 8 } },
                picks.map((pick, index) =>
                  h(
                    'div',
                    { key: index, style: { marginBottom: 8 } },
                    h('div', { className: 'mt-mono' }, (roleById.get(pick.roleId)?.name || pick.roleId) + ' · ' + pick.roleId),
                    zoneNames.length === 0
                      ? h('div', { className: 'mt-muted-sm' }, '项目没有 zone：先去设置页添加 zone，否则聘任无法切写集。')
                      : h(
                          'div',
                          { className: 'mt-kws' },
                          zoneNames.map((zone) =>
                            h(
                              'button',
                              {
                                key: zone,
                                type: 'button',
                                className: 'mt-kw' + (pick.zones.includes(zone) ? ' primary' : ''),
                                onClick: () => setZones(picks, setPicks, index, zone),
                              },
                              zone,
                            ),
                          ),
                        ),
                  ),
                ),
              )
            : null,
        )
      : null,
    tab === 'roles'
      ? h(
          'div',
          { style: { marginTop: 10 } },
          selectableRoles.length === 0
            ? h('div', { className: 'mt-muted-sm' }, '没有可用的角色。')
            : h(
                'div',
                { className: 'mt-kws', style: { flexDirection: 'column', alignItems: 'stretch', gap: 6 } },
                selectableRoles.map((role) => {
                  const chosen = roleRows.find((row) => row.roleId === role.id)
                  return h(
                    'label',
                    { key: role.id, className: 'mt-actions', style: { gap: 8, cursor: 'pointer' } },
                    h('input', { type: 'checkbox', checked: Boolean(chosen), onChange: () => toggleRole(role.id) }),
                    h('b', null, role.name || role.id),
                    h('span', { className: 'mt-tag mt-mono' }, role.id),
                    h('span', { className: 'mt-tag' }, projectRoleIds.has(role.id) ? '已在项目' : '仅全局'),
                    h('span', { className: 'mt-grow' }),
                    chosen
                      ? h('input', {
                          type: 'number',
                          min: 1,
                          max: 8,
                          value: chosen.count,
                          className: 'mt-input',
                          style: { width: 64 },
                          onChange: (event) => setCount(role.id, event.target.value),
                        })
                      : null,
                  )
                }),
              ),
          rolePicks.length > 0
            ? h(
                'div',
                { style: { marginTop: 8 } },
                rolePicks.map((pick, index) =>
                  h(
                    'div',
                    { key: index, style: { marginBottom: 8 } },
                    h('div', { className: 'mt-mono' }, (roleById.get(pick.roleId)?.name || pick.roleId) + ' · ' + pick.roleId),
                    zoneNames.length === 0
                      ? h('div', { className: 'mt-muted-sm' }, '项目没有 zone：先去设置页添加 zone，否则聘任无法切写集。')
                      : h(
                          'div',
                          { className: 'mt-kws' },
                          zoneNames.map((zone) =>
                            h(
                              'button',
                              {
                                key: zone,
                                type: 'button',
                                className: 'mt-kw' + (pick.zones.includes(zone) ? ' primary' : ''),
                                onClick: () => setZones(rolePicks, setRolePicks, index, zone),
                              },
                              zone,
                            ),
                          ),
                        ),
                  ),
                ),
                h(
                  'label',
                  { className: 'mt-actions', style: { gap: 8, marginTop: 4 } },
                  h('input', { type: 'checkbox', checked: copyRoles, onChange: () => setCopyRoles(!copyRoles) }),
                  h('span', { className: 'mt-muted-sm' }, '同时把「仅全局」的角色复制到项目（生成 /myteam_global_copy 指令）'),
                ),
              )
            : null,
        )
      : null,
    initial?.mode === 'append'
      ? h(
          'div',
          { className: 'mt-form', style: { marginTop: 10 } },
          h('div', { className: 'mt-mono' }, `目标团队：${initial.teamId ?? '—'}`),
          (() => {
            const roster = (snapshot.members ?? []).filter((member) => member.teamId === initial?.teamId && member.status !== 'released' && member.status !== 'archived')
            return h(
              'div',
              { className: 'mt-muted-sm', style: { marginTop: 4, lineHeight: 1.7 } },
              roster.length === 0
                ? '这个团队还没有在册成员。'
                : `在册 ${roster.length} 名：` + roster.map((member) => `${member.instanceName || member.roleId}（${(member.patterns ?? []).join(' / ') || '只读'}）`).join('；'),
              h('br'),
              '写集不能与在册成员重叠；同角色再聘一个时必须切 zoneSubset，否则 myteam_appoint 会拒。',
            )
          })(),
        )
      : h(
          'div',
          { className: 'mt-form', style: { marginTop: 10 } },
          h('label', { className: 'mt-field' }, h('span', { className: 'mt-field-k' }, '团队 id（可空）'), h('input', { className: 'mt-input', value: teamId, onChange: (event) => setTeamId(event.target.value), placeholder: '留空由宿主生成' })),
          h('label', { className: 'mt-field' }, h('span', { className: 'mt-field-k' }, '团队名'), h('input', { className: 'mt-input', value: name, onChange: (event) => setName(event.target.value) })),
          h('label', { className: 'mt-field' }, h('span', { className: 'mt-field-k' }, '目标（一句话）'), h('input', { className: 'mt-input', value: goal, onChange: (event) => setGoal(event.target.value) })),
        ),
    error ? h('div', { className: 'mt-action-err', style: { marginTop: 8 } }, error) : null,
    h(
      'div',
      { className: 'mt-actions', style: { marginTop: 8 } },
      h('button', { type: 'button', className: 'mt-btn primary', onClick: generate }, '生成指令'),
      output ? h('button', { type: 'button', className: 'mt-btn', onClick: copy }, '复制') : null,
    ),
    output ? h('pre', { className: 'mt-pre', style: { marginTop: 8, whiteSpace: 'pre-wrap' } }, output) : null,
  )
}

export function renderTeam({ h, snapshot, onOpen, onGo, dissolve, onLoadAgentLog, useState, ui }) {
  const [tree, setTree] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [wizard, setWizard] = useState(null)
  const [appointingTeam, setAppointingTeam] = useState(null)
  const teams = snapshot.teams ?? []
  const members = snapshot.members ?? []
  const roles = snapshot.roles ?? []
  const blueprints = snapshot.global?.blueprints ?? []
  const activeCount = members.filter((member) => member.status === 'active').length
  const leftAll = members.filter((member) => member.status === 'released' || member.status === 'archived').length
  // 团队页是名册 + 历史：解散的照样列（标「已解散」），但数字要说清有几支已经没了
  const dissolvedCount = teams.filter((team) => team.status === 'dissolved').length
  const openWizard = (mode, extra) => {
    setWizard({ mode, ...(extra ?? {}) })
    setMenuOpen(false)
  }

  return h(
    'div',
    null,
    h(ui.Unavailable, { snapshot }),
    dissolve?.error ? h('div', { className: 'mt-action-err', style: { marginTop: 10 } }, dissolve.error) : null,
    h(
      'p',
      { className: 'mt-mem-sub' },
      h('span', null, `${teams.length} 个团队`),
      dissolvedCount > 0 ? h('span', { className: 'mt-muted-sm', style: { marginLeft: -4 } }, `（${dissolvedCount} 支已解散）`) : null,
      h('i', { className: 'mt-sep' }),
      h('span', null, `${members.length} 名成员`),
      leftAll > 0 ? h('span', { className: 'mt-muted-sm', style: { marginLeft: -4 } }, `（${leftAll} 已离开）`) : null,
      h('i', { className: 'mt-sep' }),
      h('span', null, `${activeCount} 名可接活`),
      h('span', { className: 'mt-grow' }),
      h(
        'span',
        { className: 'mt-split' },
        h('button', { type: 'button', className: 'mt-btn', onClick: () => openWizard('manual') }, '新建团队'),
        h(
          'button',
          {
            type: 'button',
            className: 'mt-btn mt-split-caret',
            'aria-haspopup': 'menu',
            'aria-expanded': menuOpen,
            onClick: () => setMenuOpen(!menuOpen),
          },
          '▾',
        ),
        // 蓝图建队不再只藏在 ▾ 菜单里：菜单要两次点击，且之前复用实例会"点了没反应"。
        h(
          'button',
          {
            type: 'button',
            className: 'mt-btn',
            disabled: blueprints.length === 0,
            title: blueprints.length === 0 ? '全局库还没有蓝图：先在「定义 → 蓝图」或全局库建一张' : '按蓝图队形预填成员与写集',
            onClick: () => openWizard('blueprint'),
          },
          '从蓝图建队',
        ),
        menuOpen
          ? h(
              'div',
              { className: 'mt-menu', role: 'menu' },
              h(
                'button',
                { type: 'button', className: 'mt-menu-item', role: 'menuitem', onClick: () => openWizard('manual') },
                h('span', null, '手动新建'),
                h('small', null, '空表单，只建队'),
              ),
              h(
                'button',
                {
                  type: 'button',
                  className: 'mt-menu-item',
                  role: 'menuitem',
                  disabled: blueprints.length === 0,
                  onClick: () => openWizard('blueprint'),
                },
                h('span', null, '从蓝图构建…'),
                h('small', null, blueprints.length === 0 ? '全局库还没有蓝图' : '按蓝图队形预填成员与写集'),
              ),
              h(
                'button',
                {
                  type: 'button',
                  className: 'mt-menu-item',
                  role: 'menuitem',
                  onClick: () => openWizard('roles'),
                },
                h('span', null, '从全局角色选配…'),
                h('small', null, '多选全局角色 + 数量；可同时复制到项目'),
              ),
            )
          : null,
      ),
      h('button', { type: 'button', className: 'mt-btn', onClick: () => setTree(!tree) }, tree ? '名册卡' : '名册树'),
    ),
    wizard
        ? h(TeamWizard, {
            // key 带上 mode：先点「新建团队」（manual）再点「从蓝图构建…」时，旧实现复用同一个实例，
            // useState 的初值不再生效，tab 停在 manual —— 看起来就是"点了没反应"。
            key: `wizard-${wizard.mode ?? 'manual'}-${wizard.teamId ?? ''}`,
            h,
            snapshot,
            initial: wizard,
            onClose: () => setWizard(null),
            useState,
          })
        : null,
    teams.length === 0
      ? h(
          'div',
          { className: 'mt-card', style: { marginTop: 10, padding: '14px 16px' } },
          h('h3', { className: 'mt-h2', style: { margin: '0 0 6px' } }, '还没有团队：先建一支'),
          h(
            'p',
            { className: 'mt-muted-sm', style: { margin: '0 0 10px', lineHeight: 1.8 } },
            '这个项目还没有团队。最省事的是挑一张全局蓝图（队形、写集、门禁都预填好），也可以手动建一支空队。',
          ),
          blueprints.length > 0
            ? h(
                'div',
                { className: 'mt-kws', style: { marginBottom: 10 } },
                blueprints.map((blueprint) =>
                  h(
                    'button',
                    {
                      key: blueprint.id,
                      type: 'button',
                      className: 'mt-btn',
                      title: `${blueprint.purpose ?? ''}${
                        (blueprint.roster ?? []).length > 0
                          ? ` · 队形 ${(blueprint.roster ?? []).map((slot) => `${slot.roleId}×${slot.count}`).join(' ')}`
                          : ''
                      }`,
                      onClick: () => openWizard('blueprint', { blueprintId: blueprint.id }),
                    },
                    `用蓝图「${blueprint.name || blueprint.id}」建队`,
                  ),
                ),
              )
            : h(
                'p',
                { className: 'mt-muted-sm', style: { margin: '0 0 10px' } },
                '全局库还没有蓝图：可以先手动建队，或者去定义页新建一张蓝图，再回来一键预填。',
                onGo
                  ? h(
                      'button',
                      { type: 'button', className: 'mt-btn', style: { marginLeft: 8 }, onClick: () => onGo('definitions') },
                      '去定义页新建蓝图',
                    )
                  : null,
              ),
          h(
            'div',
            { className: 'mt-actions' },
            h('button', { type: 'button', className: 'mt-btn primary', onClick: () => openWizard('manual') }, '手动建队'),
          ),
        )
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
                ? [
                    h('button', { key: 'appoint', type: 'button', className: 'mt-btn', onClick: () => setAppointingTeam(team.id) }, '聘成员'),
                    h('button', { key: 'batch', type: 'button', className: 'mt-btn', onClick: () => setWizard({ mode: 'append', teamId: team.id }) }, '批量追加'),
                  ]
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

export function renderMemberDetail({ h, member, teamName, onBack, onLoadLog, stop, useState }) {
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
    stop?.error ? h('div', { className: 'mt-action-err', style: { marginTop: 10 } }, stop.error) : null,
    stop?.notice
      ? h('div', { className: 'mt-banner plan', style: { margin: '10px 0 0' } },
          h('span', { className: 'mt-banner-ic' }, '✓'),
          h('div', null, h('b', null, '已发出停止'), h('span', null, stop.notice)),
        )
      : null,
    member.doing
      ? h(
          'div',
          { className: 'mt-actions', style: { marginTop: 10 } },
          stop?.confirmingId === member.id
            ? [
                h('button', { key: 'yes', type: 'button', className: 'mt-btn primary', disabled: stop?.busy, onClick: () => stop?.onConfirm(member.id) }, stop?.busy ? '停止中…' : '确认停止'),
                h('button', { key: 'no', type: 'button', className: 'mt-btn', onClick: () => stop?.onCancel() }, '取消'),
              ]
            : h('button', { type: 'button', className: 'mt-btn', disabled: stop?.busy, onClick: () => stop?.onAsk(member.id) }, '停止这个成员'),
          h('span', { className: 'mt-note' }, '只停当前回合：任务仍在进行中，收口要 revoke 或让队长裁决。'),
        )
      : h('div', { className: 'mt-muted-sm', style: { marginTop: 8 } }, '空闲成员没有可停的回合。'),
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
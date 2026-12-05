/**
 * 定义页：项目角色列表 / 角色详情 / 全局库三个页签（角色、蓝图、工作流）。
 *
 * 全局库是文件，不是事件域（D18）；编辑 / 下架 / 复制都只发人类命令或动作回调。
 */

function definitionActions(h, kind, id, props) {
  const builtin = props?.builtin === true
  // 全局页**不提供「复制到项目」**：它没有"当前项目"上下文，点了也不知道复制到哪。
  // 从全局到项目的复制只从项目侧发起（定义页「从全局库引入角色」/ 建队向导）。
  if (builtin) return []
  return [
    h(
      'button',
      {
        key: 'archive',
        type: 'button',
        className: 'mt-btn',
        onClick: () => props.onGlobalAction('archive', { kind, id }),
      },
      '下架',
    ),
  ]
}

export function renderRoleDetail({ h, role, members, onBack }) {
  const using = (members ?? []).filter((member) => member.roleId === role.id)
  const chip = (key, value) => h('span', { key, className: 'mt-chip' }, value)
  return h(
    'div',
    null,
    h('button', { type: 'button', className: 'mt-back', onClick: onBack }, '‹ 返回定义'),
    h(
      'div',
      { className: 'mt-mem-hd' },
      h(
        'div',
        null,
        h(
          'h2',
          { className: 'mt-h2' },
          role.name || role.id,
          h('span', { className: 'mt-tag mt-mono' }, role.id),
          h('span', { className: 'mt-tag' }, role.scope || '未声明'),
        ),
        h(
          'p',
          { className: 'mt-mem-sub' },
          h('span', { className: 'mt-mono' }, role.hash ? `hash ${role.hash}` : 'hash 未读到'),
          h('i', { className: 'mt-sep' }),
          h('span', null, `${using.length} 名在岗成员`),
        ),
      ),
    ),
    h('div', { className: 'mt-layer' }, h('b', null, '职责'), h('i')),
    h('div', { className: 'mt-card' }, role.purpose || '未声明'),
    h('div', { className: 'mt-layer' }, h('b', null, '人设全文'), h('span', null, '注入在 runtime-context'), h('i')),
    role.instructions
      ? h('pre', { className: 'mt-pre', style: { whiteSpace: 'pre-wrap' } }, role.instructions)
      : h('div', { className: 'mt-empty' }, '角色没有写 instructions。聘任时就不会注入人设。'),
    h('div', { className: 'mt-layer' }, h('b', null, '工具面'), h('i')),
    h(
      'div',
      { className: 'mt-chipbar' },
      role.allow.length === 0 ? chip('none-allow', 'allow 未声明') : role.allow.map((tool) => chip(`a-${tool}`, tool)),
      h('span', { className: 'mt-grow' }),
      role.deny.length === 0 ? chip('none-deny', 'deny 未声明') : role.deny.map((tool) => chip(`d-${tool}`, tool)),
    ),
    h('div', { className: 'mt-layer' }, h('b', null, '写集 / 读集'), h('i')),
    h(
      'div',
      { className: 'mt-chipbar' },
      role.writeZones.length === 0 ? chip('none-w', '写集未声明') : role.writeZones.map((zone) => chip(`w-${zone}`, `写 ${zone}`)),
      role.readZones === '*'
        ? chip('read-all', '读 全部')
        : (role.readZones ?? []).length === 0
          ? chip('none-r', '读集未声明')
          : (role.readZones ?? []).map((zone) => chip(`r-${zone}`, `读 ${zone}`)),
    ),
    (role.skills ?? []).length > 0
      ? h(
          'div',
          null,
          h('div', { className: 'mt-layer' }, h('b', null, 'Skill'), h('i')),
          h('div', { className: 'mt-chipbar' }, role.skills.map((skill) => chip(`s-${skill}`, skill))),
        )
      : null,
    (role.history ?? []).length > 0
      ? h(
          'div',
          null,
          h('div', { className: 'mt-layer' }, h('b', null, '最近改动'), h('span', null, `${role.history.length} 条`), h('i')),
          h(
            'div',
            { className: 'mt-card' },
            role.history.map((item, position) =>
              h(
                'div',
                { key: position, className: 'mt-line' },
                h('span', { className: 'mt-line-tx' }, `r${item.revision ?? '—'} · ${item.summary ?? '（无说明）'}`),
                h('span', { className: 'mt-line-meta' }, item.hash ? String(item.hash).slice(0, 10) : '—'),
              ),
            ),
          ),
        )
      : null,
  )
}

export function renderDefinitions({ h, snapshot, ui, useState, onGlobalAction, actionMessage }) {
  const [openRoleId, setOpenRoleId] = useState(null)
  const [pickingGlobal, setPickingGlobal] = useState(false)
  const project = snapshot.project
  const roles = snapshot.roles ?? []
  const zones = project?.zones?.zones ?? null
  const globalRoles = snapshot.global?.roles ?? []
  const projectRoleIds = new Set(roles.map((role) => role.id))
  const importable = globalRoles.filter((role) => !projectRoleIds.has(role.id))
  const openRole = roles.find((role) => role.id === openRoleId) ?? null
  if (openRole) {
    return renderRoleDetail({ h, role: openRole, members: snapshot.members ?? [], onBack: () => setOpenRoleId(null) })
  }
  return h(
    'div',
    null,
    h(ui.Unavailable, { snapshot }),
    h(
      'div',
      { className: 'mt-actions', style: { marginBottom: 8 } },
      h('span', { className: 'mt-tag' }, '范围：当前项目'),
      h('span', { className: 'mt-muted-sm mt-mono' }, project?.root ?? '（没有工作目录）'),
      h('span', { className: 'mt-grow' }),
      h(
        'button',
        {
          type: 'button',
          className: 'mt-btn',
          onClick: () => setPickingGlobal(!pickingGlobal),
          disabled: globalRoles.length === 0,
          title: globalRoles.length === 0 ? '全局库还没有角色' : '从全局角色库复制一个角色到本项目的 roles/ 目录',
        },
        pickingGlobal ? '收起引入' : '从全局库引入角色',
      ),
    ),
    pickingGlobal
      ? h(
          'section',
          { className: 'mt-team', style: { marginBottom: 10 } },
          h(
            'div',
            { className: 'mt-team-h' },
            h('b', null, '从全局库引入角色'),
            h('span', { className: 'mt-muted-sm' }, '复制到本项目后可以在项目里编辑，不影响全局原件'),
            h('span', { className: 'mt-grow' }),
            h('span', { className: 'mt-tag' }, `${importable.length} 个可引入`),
          ),
          importable.length === 0
            ? h('div', { className: 'mt-empty', style: { marginTop: 8 } }, '全局角色都已经在项目里了。')
            : h(
                'div',
                { style: { marginTop: 8 } },
                importable.map((role) =>
                  h(
                    'div',
                    { key: role.id, className: 'mt-actions', style: { marginBottom: 6 } },
                    h('b', null, role.name || role.id),
                    h('span', { className: 'mt-tag mt-mono' }, role.id),
                    h('span', { className: 'mt-muted-sm' }, `写集 ${(role.writeZones ?? []).join(' / ') || '未声明'}`),
                    h('span', { className: 'mt-grow' }),
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'mt-btn primary',
                        disabled: !onGlobalAction,
                        onClick: () => onGlobalAction?.('copy', { kind: 'role', id: role.id, to: 'project' }),
                      },
                      '引入',
                    ),
                  ),
                ),
              ),
          actionMessage ? h('div', { className: 'mt-pre', style: { marginTop: 8 } }, actionMessage) : null,
        )
      : null,
    h(
      'p',
      { className: 'mt-mem-sub' },
      h('span', null, project?.initialized ? 'project.json 已读到' : '项目未初始化'),
      h('i', { className: 'mt-sep' }),
      h('span', null, `${roles.length} 个角色定义`),
      h('span', { className: 'mt-grow' }),
      h('span', { className: 'mt-muted-sm' }, '定义落文件、运行态落事件（D18）：这里读的全是文件，不是投影'),
    ),
    h(
      'section',
      { className: 'mt-team' },
      h(
        'div',
        { className: 'mt-team-h' },
        h('b', null, project?.name || project?.projectId || '项目'),
        h('span', { className: 'mt-tag mt-mono' }, project?.initialized ? project.projectId ?? '—' : '未初始化'),
      ),
      zones
        ? h(
            'div',
            { className: 'mt-team-meta' },
            h('span', { className: 'mt-k' }, 'zone'),
            h(
              'span',
              { className: 'mt-v' },
              `${Object.keys(zones).length} 个：${Object.keys(zones).join(' / ')}`,
            ),
            Object.entries(zones).map(([zone, globs]) =>
              h(
                'div',
                { key: zone, className: 'mt-def-zone' },
                h('span', { className: 'mt-tag' }, zone),
                h('span', { className: 'mt-mono mt-muted-sm' }, (globs ?? []).join('  ')),
              ),
            ),
          )
        : h('div', { className: 'mt-empty', style: { marginTop: 10 } }, project?.reason ?? '没有读到 project.json 的 zones'),
    ),
    roles.length === 0
      ? h('div', { className: 'mt-empty', style: { marginTop: 12 } }, 'roles/ 目录里还没有角色定义。')
      : h(
          'div',
          { className: 'mt-role-cards' },
          roles.map((role) => {
            const onDuty = (snapshot.members ?? []).filter((member) => member.roleId === role.id && member.status === 'active').length
            return h(
              'section',
              {
                key: role.id,
                className: 'mt-role-card clickable',
                onClick: () => setOpenRoleId(role.id),
                title: role.purpose || role.id,
              },
              h(
                'div',
                { className: 'mt-role-card-h' },
                h('span', { className: 'mt-dot run' }),
                h('b', null, role.name || role.id),
                h('span', { className: 'mt-grow' }),
                h('span', { className: 'mt-tag mt-mono' }, role.id),
              ),
              h('p', { className: 'mt-role-purpose' }, role.purpose || '未声明职责'),
              h(
                'div',
                { className: 'mt-role-chips' },
                role.allow.length === 0
                  ? h('span', { className: 'mt-tag' }, '只读')
                  : h('span', { className: 'mt-tag mt-mono' }, `工具 ${role.allow.length}`),
                role.boundaryDeferred
                  ? h('span', { className: 'mt-tag' }, '边界待定')
                  : h('span', { className: 'mt-tag mt-mono' }, role.writeZones.length === 0 ? '只读' : `写集 ${role.writeZones.length}`),
                h('span', { className: 'mt-tag' }, onDuty > 0 ? `在岗 ${onDuty}` : '无人在岗'),
                h('span', { className: 'mt-tag' }, role.scope || '未声明'),
              ),
              h(
                'div',
                { className: 'mt-role-foot' },
                h('span', { className: 'mt-mono', title: role.hash ?? '' }, role.hash ? `${String(role.hash).slice(0, 13)}…` : 'hash 未读到'),
                h('span', { className: 'mt-grow' }),
                h('span', null, '查看 ›'),
              ),
            )
          }),
        ),
  )
}

export function GlobalRoles({ h, snapshot, onUpdate, message, busy, onGlobalAction, actionMessage, useState, ui }) {
  const global = snapshot.global
  const roles = global?.roles ?? []
  const [copied, setCopied] = useState(false)
  const [editingId, setEditingId] = useState(null)
  const [form, setForm] = useState({ name: '', purpose: '', instructions: '', tools: '', zones: '', summary: '' })
  const sample = `/myteam_role_publish ${JSON.stringify({ roleId: (snapshot.roles ?? [])[0]?.id ?? 'code-front' })}`

  return h(
    'div',
    null,
    h(ui.Unavailable, { snapshot }),
    h(
      'p',
      { className: 'mt-mem-sub' },
      h('span', null, `${roles.length} 个全局角色`),
      h('i', { className: 'mt-sep' }),
      h('span', { className: 'mt-muted-sm mt-mono' }, global?.root ?? '（没有全局库路径）'),
    ),
    actionMessage ? h('div', { className: 'mt-pre', style: { marginBottom: 10 } }, actionMessage) : null,
    global?.error
      ? h('div', { className: 'mt-action-err', style: { marginBottom: 10 } }, `读不到全局库：${global.error}`)
      : null,
    roles.length === 0
      ? h(
          'section',
          { className: 'mt-team' },
          h('div', { className: 'mt-team-h' }, h('b', null, '还没有全局角色'), h('span', { className: 'mt-grow' }), h('span', { className: 'mt-tag' }, '空库')),
          h(
            'p',
            { className: 'mt-muted-sm', style: { marginTop: 8, lineHeight: 1.8 } },
            '全局库是文件，不是事件域：发布 = 把这个项目里的一个角色定义复制到全局目录（scope=global，version=1）。',
            h('br'),
            '同 id 且内容相同的重复发布不会重写文件；同 id 内容不同会被拒绝——全局角色会被别的项目引用，静默覆盖等于改别人的角色。',
          ),
          h('pre', { className: 'mt-pre', style: { whiteSpace: 'pre-wrap', marginTop: 8 } }, sample),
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
                    await navigator.clipboard.writeText(sample)
                    setCopied(true)
                  } catch {
                    setCopied(false)
                  }
                },
              },
              copied ? '已复制' : '复制发布指令',
            ),
          ),
        )
      : h(
          'div',
          { className: 'mt-role-cards', style: { marginTop: 12 } },
          roles.map((role) =>
            h(
              'section',
              {
                key: role.id,
                className: 'mt-role-card',
                style: editingId === role.id ? { gridColumn: '1 / -1' } : null,
              },
              h(
                'div',
                { className: 'mt-role-card-h' },
                h('b', null, role.name || role.id),
                h('span', { className: 'mt-tag mt-mono' }, role.id),
                h('span', { className: 'mt-grow' }),
                h('span', { className: 'mt-tag' }, role.scope ?? 'global'),
                role.builtin ? h('span', { className: 'mt-tag' }, '内置') : null,
                role.builtin
                  ? null
                  : h(
                      'button',
                      {
                        type: 'button',
                        className: 'mt-btn',
                        onClick: () => {
                          setEditingId(editingId === role.id ? null : role.id)
                          setForm({
                            name: role.name ?? '',
                            purpose: role.purpose ?? '',
                            instructions: role.instructions ?? '',
                            tools: role.allow.join(', '),
                            zones: role.writeZones.join(', '),
                            summary: '',
                          })
                        },
                      },
                      editingId === role.id ? '收起' : '编辑',
                    ),
              ),
              h('p', { className: 'mt-role-purpose' }, role.purpose ?? '（没有写职责）'),
              h(
                'div',
                { className: 'mt-role-chips' },
                role.allow.length === 0
                  ? h('span', { className: 'mt-tag' }, '只读')
                  : h('span', { className: 'mt-tag mt-mono' }, '工具 ' + role.allow.length),
                h('span', { className: 'mt-tag mt-mono' }, role.writeZones.length === 0 ? '写集 0' : '写集 ' + role.writeZones.length),
              ),
              h(
                'div',
                { className: 'mt-role-foot' },
                h('span', { className: 'mt-mono', title: role.hash ?? '' }, role.hash ? String(role.hash).slice(0, 13) + '…' : 'hash 未读到'),
                h('span', { className: 'mt-grow' }),
                ...definitionActions(h, 'role', role.id, { builtin: role.builtin, onGlobalAction: (command, payload) => onGlobalAction && onGlobalAction(command, payload) }),
              ),
              editingId === role.id
                ? h(
                    'div',
                    null,
                    h(
                      'div',
                      { className: 'mt-form', style: { marginTop: 8 } },
                      h(
                        'label',
                        { className: 'mt-field' },
                        h('span', { className: 'mt-field-k' }, '名字'),
                        h('input', { className: 'mt-input', value: form.name, onChange: (event) => setForm({ ...form, name: event.target.value }) }),
                      ),
                      h(
                        'label',
                        { className: 'mt-field' },
                        h('span', { className: 'mt-field-k' }, '职责（一句话）'),
                        h('input', { className: 'mt-input', value: form.purpose, onChange: (event) => setForm({ ...form, purpose: event.target.value }) }),
                      ),
                      h(
                        'label',
                        { className: 'mt-field' },
                        h('span', { className: 'mt-field-k' }, '工具（逗号分隔）'),
                        h('input', { className: 'mt-input', value: form.tools, onChange: (event) => setForm({ ...form, tools: event.target.value }) }),
                      ),
                      h(
                        'label',
                        { className: 'mt-field' },
                        h('span', { className: 'mt-field-k' }, '写集 zone（逗号分隔，可空 = 只读）'),
                        h('input', { className: 'mt-input', value: form.zones, onChange: (event) => setForm({ ...form, zones: event.target.value }) }),
                      ),
                    ),
                    h(
                      'label',
                      { className: 'mt-field', style: { marginTop: 8 } },
                      h('span', { className: 'mt-field-k' }, '人设 instructions（留空则不改）'),
                      h('textarea', { className: 'mt-input', rows: 3, value: form.instructions, onChange: (event) => setForm({ ...form, instructions: event.target.value }) }),
                    ),
                    h(
                      'label',
                      { className: 'mt-field', style: { marginTop: 8 } },
                      h('span', { className: 'mt-field-k' }, '改动摘要（必填，进历史）'),
                      h('input', { className: 'mt-input', value: form.summary, onChange: (event) => setForm({ ...form, summary: event.target.value }) }),
                    ),
                    message ? h('p', { className: 'mt-muted-sm', style: { marginTop: 8 } }, message) : null,
                    h(
                      'div',
                      { className: 'mt-actions', style: { marginTop: 8 } },
                      h(
                        'button',
                        {
                          type: 'button',
                          className: 'mt-btn primary',
                          disabled: busy,
                          onClick: () => {
                            const patch = {
                              profile: { name: form.name.trim(), purpose: form.purpose.trim() },
                              capability: {
                                toolPolicy: {
                                  allow: form.tools.split(',').map((item) => item.trim()).filter(Boolean),
                                },
                                writeZones: form.zones.split(',').map((item) => item.trim()).filter(Boolean),
                              },
                            }
                            if (form.instructions.trim() !== '') patch.profile.instructions = form.instructions.trim()
                            onUpdate({ roleId: role.id, summary: form.summary.trim(), patch })
                          },
                        },
                        busy ? '保存中…' : '保存到全局库',
                      ),
                    ),
                  )
                : null,
            ),
          ),
        ),
  )
}

/**
 * 把"用蓝图建队"变成一段可复制的指令序列。
 *
 * 面板不替模型调队长工具（actor 是 captain），所以这里只产出"请按顺序调用"的文本；
 * 校验只做三件本地能确定的事：teamId 非空、角色能在项目/全局库里找到、同一 zone 不被两个
 * 新成员同时占用（剩下的写集/在册冲突由 `myteam_appoint` 自己拒）。
 *
 * @param {{ blueprint: any, zoneNames: string[], roleById: Map<string, any>, teamId: string, name: string, goal: string, picks: { roleId: string, zones: string[] }[] }} input
 */
export function buildBlueprintInstructions(input) {
  const teamId = String(input.teamId ?? '').trim()
  if (teamId === '') return { error: 'teamId 不能为空' }
  const append = input.append === true
  const name = String(input.name ?? '').trim()
  if (!append && name === '') return { error: '队名不能为空' }
  const picks = input.picks ?? []
  if (picks.length === 0) return { error: '这张蓝图没有队形' }
  const used = new Map()
  for (const pick of picks) {
    if (!input.roleById.has(pick.roleId)) return { error: `角色 ${pick.roleId} 在项目与全局库里都找不到` }
    for (const zone of pick.zones ?? []) {
      if (used.has(zone)) return { error: `zone "${zone}" 被两个新成员同时选中；多实例请把写集切开` }
      used.set(zone, true)
    }
  }
  const lines = []
  if (!append) {
    lines.push(`1) myteam_create_team ${JSON.stringify({ teamId, name, goal: String(input.goal ?? '').trim() })}`)
  }
  picks.forEach((pick, index) => {
    const params = { teamId, roleId: pick.roleId }
    const subset = (pick.zones ?? []).filter((zone) => input.zoneNames.includes(zone))
    if (subset.length > 0) params.zoneSubset = subset
    lines.push(`${append ? index + 1 : index + 2}) myteam_appoint ${JSON.stringify(params)}`)
  })
  return {
    text:
      (append ? `请按顺序追加到已有团队 ${teamId}：\n` : `请按顺序调用（蓝图 ${input.blueprint?.id ?? ''}）：\n`) +
      lines.join('\n'),
  }
}

/**
 * 蓝图 → 预填的建队表单：每个 roster 槽位展开成一行，写集默认取角色声明里落在本项目 zone 的那部分。
 * 多实例（同一角色 ×2）默认写集会撞，表单会把错误标出来，让人手动切片。
 */
function BlueprintInstantiate({ h, blueprint, snapshot, useState }) {
  const zoneMap = snapshot.project?.zones?.zones ?? snapshot.project?.zones ?? {}
  const zoneNames = Object.keys(zoneMap)
  const roleById = new Map()
  for (const role of [...(snapshot.global?.roles ?? []), ...(snapshot.roles ?? [])]) roleById.set(role.id, role)
  const slots = []
  for (const slot of blueprint.roster ?? []) {
    for (let index = 0; index < (slot.count ?? 1); index += 1) {
      slots.push({ key: `${slot.roleId}-${index}`, roleId: slot.roleId })
    }
  }
  const defaultZones = (roleId) => {
    const role = roleById.get(roleId)
    const zones = (role?.writeZones ?? []).filter((zone) => zoneNames.includes(zone))
    return zones
  }
  const [form, setForm] = useState({
    teamId: `team-${blueprint.id}`,
    name: blueprint.name || blueprint.id,
    goal: blueprint.purpose || '',
  })
  const [picks, setPicks] = useState(() => slots.map((slot) => ({ roleId: slot.roleId, zones: defaultZones(slot.roleId) })))
  const [output, setOutput] = useState('')
  const [error, setError] = useState(null)
  const set = (key, value) => setForm((previous) => ({ ...previous, [key]: value }))
  const toggleZone = (index, zone) => {
    setPicks((previous) =>
      previous.map((pick, at) =>
        at === index
          ? { ...pick, zones: pick.zones.includes(zone) ? pick.zones.filter((item) => item !== zone) : [...pick.zones, zone] }
          : pick,
      ),
    )
    setOutput('')
    setError(null)
  }
  const generate = () => {
    const built = buildBlueprintInstructions({ blueprint, zoneNames, roleById, picks, ...form })
    if (built.error) {
      setError(built.error)
      setOutput('')
      return
    }
    setError(null)
    setOutput(built.text)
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
    { className: 'mt-team', style: { marginTop: 10 } },
    h(
      'div',
      { className: 'mt-team-h' },
      h('b', null, `用蓝图建队：${blueprint.name || blueprint.id}`),
      h('span', { className: 'mt-grow' }),
      h('span', { className: 'mt-tag' }, `${slots.length} 名`),
    ),
    h(
      'div',
      { className: 'mt-form' },
      h('label', { className: 'mt-field' }, h('span', { className: 'mt-field-k' }, 'teamId'), h('input', { className: 'mt-input', value: form.teamId, onChange: (event) => set('teamId', event.target.value) })),
      h('label', { className: 'mt-field' }, h('span', { className: 'mt-field-k' }, '队名'), h('input', { className: 'mt-input', value: form.name, onChange: (event) => set('name', event.target.value) })),
      h('label', { className: 'mt-field' }, h('span', { className: 'mt-field-k' }, '目标（一句话）'), h('input', { className: 'mt-input', value: form.goal, onChange: (event) => set('goal', event.target.value) })),
    ),
    h(
      'div',
      { style: { marginTop: 10 } },
      slots.map((slot, index) => {
        const role = roleById.get(slot.roleId)
        return h(
          'div',
          { key: slot.key, style: { marginBottom: 10 } },
          h('div', { className: 'mt-mono' }, `${role?.name || slot.roleId} · ${slot.roleId}`),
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
                      className: `mt-kw${picks[index]?.zones.includes(zone) ? ' primary' : ''}`,
                      onClick: () => toggleZone(index, zone),
                    },
                    zone,
                  ),
                ),
              ),
        )
      }),
    ),
    error ? h('div', { className: 'mt-action-err', style: { marginTop: 8 } }, error) : null,
    h(
      'div',
      { className: 'mt-actions', style: { marginTop: 8 } },
      h('button', { type: 'button', className: 'mt-btn primary', onClick: generate }, '生成指令'),
      output ? h('button', { type: 'button', className: 'mt-btn', onClick: copy }, '复制') : null,
    ),
    output ? h('pre', { className: 'mt-pre', style: { marginTop: 8 } }, output) : null,
  )
}

export function BlueprintTab({ h, snapshot, onSave, message, busy, onGlobalAction, actionMessage, useState }) {
  const global = snapshot.global
  const blueprints = global?.blueprints ?? []
  const workflowName = new Map((global?.workflows ?? []).map((item) => [item.id, item.name || item.id]))
  const gateLabel = { command: '命令验证', review: '审查', archive: '存档' }
  const [editing, setEditing] = useState(null)
  const [instantiateId, setInstantiateId] = useState(null)
  const [form, setForm] = useState({ name: '', purpose: '', roster: '', workflowId: '', concurrency: '3', gates: 'command, review', summary: '' })
  const openForm = (blueprint) => {
    setEditing(blueprint?.id ?? '__new')
    setForm({
      name: blueprint?.name ?? '',
      purpose: blueprint?.purpose ?? '',
      roster: (blueprint?.roster ?? []).map((slot) => `${slot.roleId}×${slot.count}`).join(', '),
      workflowId: blueprint?.workflowId ?? '',
      concurrency: String(blueprint?.defaults?.concurrency ?? 3),
      gates: (blueprint?.defaults?.gates ?? ['command', 'review']).join(', '),
      summary: '',
    })
  }
  const parseRoster = () =>
    form.roster
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean)
      .map((item) => {
        const [roleId, count] = item.split('×')
        return { roleId: (roleId ?? '').trim(), count: Number((count ?? '1').trim()) }
      })
  const formNode = h(
    'section',
    { className: 'mt-team', style: { marginBottom: 12 } },
    h('div', { className: 'mt-team-h' }, h('b', null, editing === '__new' ? '新建蓝图' : `编辑 ${editing}`), h('span', { className: 'mt-grow' }), h('span', { className: 'mt-muted-sm' }, '走人类命令：没变不写、变了涨版本留历史')),
    h(
      'div',
      { className: 'mt-form' },
      h('label', { className: 'mt-field' }, h('span', { className: 'mt-field-k' }, '名字'), h('input', { className: 'mt-input', value: form.name, onChange: (event) => setForm({ ...form, name: event.target.value }) })),
      h('label', { className: 'mt-field' }, h('span', { className: 'mt-field-k' }, '用途（一句话）'), h('input', { className: 'mt-input', value: form.purpose, onChange: (event) => setForm({ ...form, purpose: event.target.value }) })),
      h('label', { className: 'mt-field' }, h('span', { className: 'mt-field-k' }, '队形（roleId×数量，逗号分隔）'), h('input', { className: 'mt-input', value: form.roster, onChange: (event) => setForm({ ...form, roster: event.target.value }), placeholder: 'code-front×2, reviewer×1' })),
      h('label', { className: 'mt-field' }, h('span', { className: 'mt-field-k' }, '工作流 id（可空）'), h('input', { className: 'mt-input', value: form.workflowId, onChange: (event) => setForm({ ...form, workflowId: event.target.value }) })),
      h('label', { className: 'mt-field' }, h('span', { className: 'mt-field-k' }, '并发 1-8'), h('input', { className: 'mt-input', value: form.concurrency, onChange: (event) => setForm({ ...form, concurrency: event.target.value }) })),
      h('label', { className: 'mt-field' }, h('span', { className: 'mt-field-k' }, '门禁（command/review/archive，逗号分隔）'), h('input', { className: 'mt-input', value: form.gates, onChange: (event) => setForm({ ...form, gates: event.target.value }) })),
    ),
    h('label', { className: 'mt-field', style: { marginTop: 8 } }, h('span', { className: 'mt-field-k' }, '改动摘要（必填）'), h('input', { className: 'mt-input', value: form.summary, onChange: (event) => setForm({ ...form, summary: event.target.value }) })),
    message ? h('p', { className: 'mt-muted-sm', style: { marginTop: 8 } }, message) : null,
    h(
      'div',
      { className: 'mt-actions', style: { marginTop: 8 } },
      h(
        'button',
        {
          type: 'button',
          className: 'mt-btn primary',
          disabled: busy,
          onClick: () =>
            onSave(editing, {
              id: editing,
              summary: form.summary.trim(),
              draft: {
                name: form.name.trim(),
                purpose: form.purpose.trim(),
                roster: parseRoster(),
                workflowId: form.workflowId.trim() === '' ? null : form.workflowId.trim(),
                defaults: {
                  concurrency: Number(form.concurrency),
                  boardColumns: ['planned', 'running', 'gate', 'done', 'cancelled'],
                  laneBy: 'member',
                  gates: form.gates.split(',').map((item) => item.trim()).filter(Boolean),
                },
              },
            }),
        },
        busy ? '保存中…' : '保存蓝图',
      ),
      h('button', { type: 'button', className: 'mt-btn', onClick: () => setEditing(null) }, '收起'),
    ),
  )

  return h(
    'div',
    null,
    h(
      'div',
      { className: 'mt-actions', style: { marginBottom: 10 } },
      h('button', { type: 'button', className: 'mt-btn', onClick: () => openForm(null) }, '新建蓝图'),
      h('span', { className: 'mt-grow' }),
      h('span', { className: 'mt-muted-sm' }, `${blueprints.length} 张`),
    ),
    editing ? formNode : null,
    actionMessage ? h('div', { className: 'mt-pre', style: { marginBottom: 10 } }, actionMessage) : null,
    global?.blueprintError
      ? h('div', { className: 'mt-action-err', style: { marginBottom: 10 } }, `读不到蓝图库：${global.blueprintError}`)
      : null,
    blueprints.length === 0
      ? h(
          'section',
          { className: 'mt-team' },
          h('div', { className: 'mt-team-h' }, h('b', null, '蓝图库是空的'), h('span', { className: 'mt-grow' }), h('span', { className: 'mt-tag' }, '空库')),
          h(
            'p',
            { className: 'mt-muted-sm', style: { marginTop: 8, lineHeight: 1.8 } },
            '蓝图只存引用：队形写角色 id + 数量，挂一个工作流 id；改角色或工作流不会改蓝图，',
            h('br'),
            '也不会改已经建好的队。文件在 ',
            h('span', { className: 'mt-mono' }, `${global?.root ?? ''}/blueprints/<id>.json`),
            '（契约 06）。',
          ),
        )
      : h(
          'div',
          { className: 'mt-def-roles', style: { marginTop: 4 } },
          blueprints.map((blueprint) =>
            h(
              'section',
              { key: blueprint.id, className: 'mt-team' },
              h(
                'div',
                { className: 'mt-team-h' },
                h('b', null, blueprint.name || blueprint.id),
                h('span', { className: 'mt-tag mt-mono' }, blueprint.id),
                h('span', { className: 'mt-grow' }),
                h('span', { className: 'mt-tag' }, blueprint.origin ?? 'user'),
                blueprint.builtin ? h('span', { className: 'mt-tag' }, '内置') : null,
                blueprint.version ? h('span', { className: 'mt-tag' }, `v${blueprint.version}`) : null,
                blueprint.builtin ? null : h('button', { type: 'button', className: 'mt-btn', onClick: () => openForm(blueprint) }, '编辑'),
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'mt-btn primary',
                    onClick: () => setInstantiateId(instantiateId === blueprint.id ? null : blueprint.id),
                  },
                  instantiateId === blueprint.id ? '收起建队' : '用蓝图建队',
                ),
                ...definitionActions(h, 'blueprint', blueprint.id, { builtin: blueprint.builtin, onGlobalAction }),
              ),
              h('p', { className: 'mt-muted-sm', style: { marginTop: 6 } }, blueprint.purpose ?? '（没有写用途）'),
              h(
                'div',
                { className: 'mt-def-zone' },
                h('span', { className: 'mt-k' }, '队形'),
                h(
                  'span',
                  { className: 'mt-v mt-mono' },
                  blueprint.roster.length === 0
                    ? '（空）'
                    : blueprint.roster.map((slot) => `${slot.roleId} ×${slot.count}`).join('  '),
                ),
              ),
              h(
                'div',
                { className: 'mt-def-zone' },
                h('span', { className: 'mt-k' }, '工作流'),
                h(
                  'span',
                  { className: 'mt-v mt-mono' },
                  blueprint.workflowId ? `${workflowName.get(blueprint.workflowId) ?? blueprint.workflowId}` : '（未挂）',
                ),
              ),
              blueprint.defaults
                ? h(
                    'div',
                    { className: 'mt-def-zone' },
                    h('span', { className: 'mt-k' }, '默认'),
                    h(
                      'span',
                      { className: 'mt-v mt-mono' },
                      `并发 ${blueprint.defaults.concurrency} · ${(blueprint.defaults.boardColumns ?? []).length} 列 · ${blueprint.defaults.laneBy} · 门禁 ${(blueprint.defaults.gates ?? []).map((gate) => gateLabel[gate] ?? gate).join(' → ') || '无'}`,
                    ),
                  )
                : null,
              blueprint.hash
                ? h('div', { className: 'mt-def-zone' }, h('span', { className: 'mt-k' }, 'hash'), h('span', { className: 'mt-v mt-mono' }, String(blueprint.hash).slice(0, 20)))
                : null,
              instantiateId === blueprint.id ? h(BlueprintInstantiate, { key: 'instantiate', h, blueprint, snapshot, useState }) : null,
            ),
          ),
        ),
  )
}

export function WorkflowTab({ h, snapshot, onSave, message, busy, onGlobalAction, actionMessage, useState }) {
  const global = snapshot.global
  const workflows = global?.workflows ?? []
  const blueprintUse = new Map()
  for (const blueprint of global?.blueprints ?? []) {
    if (blueprint.workflowId) blueprintUse.set(blueprint.workflowId, (blueprintUse.get(blueprint.workflowId) ?? 0) + 1)
  }
  const gateLabel = { command: '命令验证', review: '审查', archive: '存档' }
  const [editing, setEditing] = useState(null)
  const [form, setForm] = useState({ name: '', goal: '', completionCondition: '', gates: 'command, review', templates: '[]', summary: '' })
  const openForm = (workflow) => {
    setEditing(workflow?.id ?? '__new')
    setForm({
      name: workflow?.name ?? '',
      goal: workflow?.goal ?? '',
      completionCondition: workflow?.completionCondition ?? '',
      gates: (workflow?.gates ?? ['command', 'review']).join(', '),
      templates: JSON.stringify(
        (workflow?.templateDefs ?? []).length > 0
          ? workflow.templateDefs
          : [
              { key: 'T1', title: '定契约', roleId: 'code-front', count: 1, deps: [], gates: ['command'], acceptance: ['契约存在'] },
              { key: 'T2', title: '实现', roleId: 'code-front', count: 1, deps: ['T1'], gates: ['command'], acceptance: ['能跑'] },
            ],
        null,
        2,
      ),
      summary: '',
    })
  }
  const formNode = h(
    'section',
    { className: 'mt-team', style: { marginBottom: 12 } },
    h('div', { className: 'mt-team-h' }, h('b', null, editing === '__new' ? '新建工作流' : `编辑 ${editing}`), h('span', { className: 'mt-grow' }), h('span', { className: 'mt-muted-sm' }, '模板是 JSON；依赖会按 dag 判环')),
    h(
      'div',
      { className: 'mt-form' },
      h('label', { className: 'mt-field' }, h('span', { className: 'mt-field-k' }, '名字'), h('input', { className: 'mt-input', value: form.name, onChange: (event) => setForm({ ...form, name: event.target.value }) })),
      h('label', { className: 'mt-field' }, h('span', { className: 'mt-field-k' }, '门禁链（逗号分隔）'), h('input', { className: 'mt-input', value: form.gates, onChange: (event) => setForm({ ...form, gates: event.target.value }) })),
    ),
    h('label', { className: 'mt-field', style: { marginTop: 8 } }, h('span', { className: 'mt-field-k' }, '目标'), h('textarea', { className: 'mt-input', rows: 2, value: form.goal, onChange: (event) => setForm({ ...form, goal: event.target.value }) })),
    h('label', { className: 'mt-field', style: { marginTop: 8 } }, h('span', { className: 'mt-field-k' }, '完成条件'), h('textarea', { className: 'mt-input', rows: 2, value: form.completionCondition, onChange: (event) => setForm({ ...form, completionCondition: event.target.value }) })),
    h('label', { className: 'mt-field', style: { marginTop: 8 } }, h('span', { className: 'mt-field-k' }, 'TaskTemplate（JSON 数组）'), h('textarea', { className: 'mt-input mt-mono', rows: 8, value: form.templates, onChange: (event) => setForm({ ...form, templates: event.target.value }) })),
    h('label', { className: 'mt-field', style: { marginTop: 8 } }, h('span', { className: 'mt-field-k' }, '改动摘要（必填）'), h('input', { className: 'mt-input', value: form.summary, onChange: (event) => setForm({ ...form, summary: event.target.value }) })),
    message ? h('p', { className: 'mt-muted-sm', style: { marginTop: 8 } }, message) : null,
    h(
      'div',
      { className: 'mt-actions', style: { marginTop: 8 } },
      h(
        'button',
        {
          type: 'button',
          className: 'mt-btn primary',
          disabled: busy,
          onClick: () => {
            let templates
            try {
              templates = JSON.parse(form.templates)
            } catch (cause) {
              window.alert('TaskTemplate 不是合法 JSON：' + (cause instanceof Error ? cause.message : String(cause)))
              return
            }
            onSave(editing, {
              id: editing,
              summary: form.summary.trim(),
              draft: {
                name: form.name.trim(),
                goal: form.goal.trim(),
                completionCondition: form.completionCondition.trim(),
                gates: form.gates.split(',').map((item) => item.trim()).filter(Boolean),
                taskTemplates: templates,
              },
            })
          },
        },
        busy ? '保存中…' : '保存工作流',
      ),
      h('button', { type: 'button', className: 'mt-btn', onClick: () => setEditing(null) }, '收起'),
    ),
  )

  return h(
    'div',
    null,
    h(
      'div',
      { className: 'mt-actions', style: { marginBottom: 10 } },
      h('button', { type: 'button', className: 'mt-btn', onClick: () => openForm(null) }, '新建工作流'),
      h('span', { className: 'mt-grow' }),
      h('span', { className: 'mt-muted-sm' }, `${workflows.length} 个`),
    ),
    editing ? formNode : null,
    actionMessage ? h('div', { className: 'mt-pre', style: { marginBottom: 10 } }, actionMessage) : null,
    global?.workflowError
      ? h('div', { className: 'mt-action-err', style: { marginBottom: 10 } }, `读不到工作流库：${global.workflowError}`)
      : null,
    workflows.length === 0
      ? h(
          'section',
          { className: 'mt-team' },
          h('div', { className: 'mt-team-h' }, h('b', null, '工作流库是空的'), h('span', { className: 'mt-grow' }), h('span', { className: 'mt-tag' }, '空库')),
          h(
            'p',
            { className: 'mt-muted-sm', style: { marginTop: 8, lineHeight: 1.8 } },
            '工作流是"活怎么走"：目标、完成条件、门禁链、若干 TaskTemplate 及其依赖。定义不含真实任务；',
            h('br'),
            '实例化之后才在项目里生成 Run 与任务。文件在 ',
            h('span', { className: 'mt-mono' }, `${global?.root ?? ''}/workflows/<id>.json`),
            '（契约 06）。',
          ),
        )
      : h(
          'div',
          { className: 'mt-def-roles', style: { marginTop: 4 } },
          workflows.map((workflow) =>
            h(
              'section',
              { key: workflow.id, className: 'mt-team' },
              h(
                'div',
                { className: 'mt-team-h' },
                h('b', null, workflow.name || workflow.id),
                h('span', { className: 'mt-tag mt-mono' }, workflow.id),
                h('span', { className: 'mt-grow' }),
                h('span', { className: 'mt-tag' }, workflow.origin ?? 'user'),
                workflow.builtin ? h('span', { className: 'mt-tag' }, '内置') : null,
                workflow.version ? h('span', { className: 'mt-tag' }, `v${workflow.version}`) : null,
                workflow.builtin ? null : h('button', { type: 'button', className: 'mt-btn', onClick: () => openForm(workflow) }, '编辑'),
                ...definitionActions(h, 'workflow', workflow.id, { builtin: workflow.builtin, onGlobalAction }),
              ),
              h('p', { className: 'mt-muted-sm', style: { marginTop: 6 } }, workflow.goal ?? '（没有写目标）'),
              h(
                'div',
                { className: 'mt-def-zone' },
                h('span', { className: 'mt-k' }, '完成条件'),
                h('span', { className: 'mt-v' }, workflow.completionCondition ?? '（没有写）'),
              ),
              h(
                'div',
                { className: 'mt-def-zone' },
                h('span', { className: 'mt-k' }, '门禁链'),
                h(
                  'span',
                  { className: 'mt-v mt-mono' },
                  workflow.gates.length === 0 ? '无' : workflow.gates.map((gate) => gateLabel[gate] ?? gate).join(' → '),
                ),
              ),
              h(
                'div',
                { className: 'mt-def-zone' },
                h('span', { className: 'mt-k' }, '被引用'),
                h('span', { className: 'mt-v' }, `${blueprintUse.get(workflow.id) ?? 0} 个蓝图`),
              ),
              h(
                'div',
                { className: 'mt-card', style: { marginTop: 8 } },
                workflow.templates.map((template) =>
                  h(
                    'div',
                    { key: template.key, className: 'mt-line' },
                    h(
                      'span',
                      { className: 'mt-line-tx', style: { whiteSpace: 'normal' } },
                      `${template.key} ${template.title} · ${template.roleId}${template.count > 1 ? ` ×${template.count}` : ''}`,
                    ),
                    h(
                      'span',
                      { className: 'mt-line-meta' },
                      `${template.deps.length > 0 ? `依赖 ${template.deps.join(',')} · ` : '无前置 · '}${template.acceptance} AC`,
                    ),
                  ),
                ),
              ),
              workflow.hash
                ? h('div', { className: 'mt-def-zone' }, h('span', { className: 'mt-k' }, 'hash'), h('span', { className: 'mt-v mt-mono' }, String(workflow.hash).slice(0, 20)))
                : null,
            ),
          ),
        ),
  )
}

export function renderGlobalLibrary(props) {
  const { h, snapshot, useState, onUpdate, onSaveBlueprint, blueprintMessage, onSaveWorkflow, workflowMessage, definitionBusy, onGlobalAction, actionMessage, ui } = props
  const [tab, setTab] = useState('roles')
  const global = snapshot.global
  const counts = {
    roles: (global?.roles ?? []).length,
    blueprints: (global?.blueprints ?? []).length,
    workflows: (global?.workflows ?? []).length,
  }
  const tabButton = (id, label) =>
    h(
      'button',
      { type: 'button', className: `mt-btn${tab === id ? ' primary' : ''}`, onClick: () => setTab(id) },
      `${label} ${counts[id]}`,
    )
  return h(
    'div',
    null,
    h(
      'div',
      { className: 'mt-actions', style: { marginBottom: 10 } },
      h('span', { className: 'mt-tag', style: { marginRight: 6 } }, '全局库'),
      tabButton('roles', '角色'),
      tabButton('blueprints', '蓝图'),
      tabButton('workflows', '工作流'),
      h('span', { className: 'mt-grow' }),
      h('span', { className: 'mt-muted-sm mt-mono' }, global?.root ?? ''),
    ),
    tab === 'roles'
      ? h(GlobalRoles, { h, snapshot, onUpdate, message: props.roleMessage, busy: definitionBusy, onGlobalAction, actionMessage, useState, ui })
      : tab === 'blueprints'
        ? h(BlueprintTab, { h, snapshot, onSave: onSaveBlueprint, message: blueprintMessage, busy: definitionBusy, onGlobalAction, actionMessage, useState })
        : h(WorkflowTab, { h, snapshot, onSave: onSaveWorkflow, message: workflowMessage, busy: definitionBusy, onGlobalAction, actionMessage, useState }),
  )
}
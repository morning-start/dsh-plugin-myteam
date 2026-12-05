/**
 * 设置页：项目字段、存储域名、副作用回执、迁移检查、以及人类命令改 zones。
 *
 * 只读为主；唯一写入口是人类命令 `/myteam_project_update`（表单生成调用），
 * 面板不写 `project.updated` 事件——定义只落文件（D18）。
 */

export function renderSettings({
  h,
  snapshot,
  onUpdate,
  message,
  busy,
  onMigrate,
  migrateMessage,
  migrateBusy,
  useState,
  ui,
}) {
  const project = snapshot.project
  const zones = project?.zones?.zones ?? null
  const skeleton = JSON.stringify(
    {
      projectId: project?.projectId ?? 'my-project',
      schemaVersion: project?.schemaVersion ?? 1,
      name: project?.name ?? '项目名',
      zones: { zones: { frontend: ['src/web/**'] }, revision: 1 },
    },
    null,
    2,
  )
  const [zoneName, setZoneName] = useState('')
  const [globs, setGlobs] = useState('')
  const row = (key, value, mono) =>
    h(
      'div',
      { className: 'mt-team-meta', style: { gridTemplateColumns: '110px 1fr' } },
      h('span', { className: 'mt-k' }, key),
      h('span', { className: classNameOf(mono), style: { overflowWrap: 'anywhere' } }, value),
    )
  const classNameOf = (mono) => (mono ? 'mt-v mt-mono' : 'mt-v')

  return h(
    'div',
    null,
    h(ui.Unavailable, { snapshot }),
    h(
      'p',
      { className: 'mt-mem-sub' },
      h('span', null, '配置与存储'),
      h('span', { className: 'mt-grow' }),
      h('span', { className: 'mt-muted-sm' }, '定义落文件、运行态落事件（D18）：这里只读，改文件在编辑器里'),
    ),
    h(
      'section',
      { className: 'mt-team' },
      h('div', { className: 'mt-team-h' }, h('b', null, '项目'), h('span', { className: 'mt-grow' }), h('span', { className: 'mt-tag mt-mono' }, project?.initialized ? 'project.json' : '未初始化')),
      row('projectId', project?.projectId ?? '—', true),
      row('name', project?.name ?? '—'),
      row('schemaVersion', String(project?.schemaVersion ?? '—'), true),
      row('zones', zones ? Object.keys(zones).join(' / ') : project?.reason ?? '没有读到 zones'),
      row('角色定义', `${(snapshot.roles ?? []).length} 个（roles/*.json）`),
    ),
    h(
      'section',
      { className: 'mt-team' },
      h('div', { className: 'mt-team-h' }, h('b', null, '存储'), h('span', { className: 'mt-grow' }), h('span', { className: 'mt-muted-sm' }, '都是宿主的 storageDomain，路径由宿主决定')),
      row('事件', 'myteam_events / events', true),
      row('记忆', 'myteam_memory / banks + entries', true),
      row('副作用回执', 'myteam_effects / receipts', true),
      row('会话缓存', 'session_projcache（宿主侧）', true),
    ),
    h(
      'section',
      { className: 'mt-team' },
      h(
        'div',
        { className: 'mt-team-h' },
        h('b', null, '副作用回执'),
        h('span', { className: 'mt-grow' }),
        h('span', { className: 'mt-muted-sm' }, '发布记录从这张表来；回执是外部动作的唯一凭据'),
      ),
      snapshot.effects?.error
        ? h('p', { className: 'mt-muted-sm', style: { marginTop: 8 } }, '读不到回执：' + snapshot.effects.error)
        : (snapshot.effects?.items ?? []).length === 0
          ? h('p', { className: 'mt-muted-sm', style: { marginTop: 8 } }, '还没有回执。')
          : h(
              'div',
              { style: { marginTop: 8 } },
              [...(snapshot.effects.items ?? [])].reverse().map((receipt) =>
                h(
                  'div',
                  { key: receipt.requestKey, className: 'mt-line' },
                  h('span', { className: 'mt-line-tx mt-mono' }, receipt.requestKey),
                  h('span', { className: 'mt-tag' }, receipt.status),
                ),
              ),
            ),
    ),
    h(
      'section',
      { className: 'mt-team' },
      h(
        'div',
        { className: 'mt-team-h' },
        h('b', null, '迁移'),
        h('span', { className: 'mt-grow' }),
        h('span', { className: 'mt-tag mt-mono' }, 'schemaVersion'),
      ),
      h(
        'p',
        { className: 'mt-muted-sm', style: { marginTop: 8, lineHeight: 1.8 } },
        '这个页面只做检查：迁移 = 改写历史文件，必须同时有注册过的升级步骤和一次全量备份；两件都没有时，命令会明确拒绝，而不是"顺手试试"。',
      ),
      h(
        'div',
        { className: 'mt-actions', style: { marginTop: 8 } },
        h(
          'button',
          { type: 'button', className: 'mt-btn', disabled: migrateBusy, onClick: () => onMigrate({ dryRun: true }) },
          migrateBusy ? '检查中…' : '检查可迁移项',
        ),
      ),
      migrateMessage
        ? h('pre', { className: 'mt-pre', style: { whiteSpace: 'pre-wrap', marginTop: 8 } }, migrateMessage)
        : null,
    ),
    h(
      'section',
      { className: 'mt-team' },
      h('div', { className: 'mt-team-h' }, h('b', null, '怎么改项目设置'), h('span', { className: 'mt-grow' }), h('span', { className: 'mt-tag' }, '只读')),
      h(
        'p',
        { className: 'mt-muted-sm', style: { marginTop: 8, lineHeight: 1.8 } },
        '1. 在工作区根目录打开 project.json；2. 改 zones（zone 名 → glob 列表），保存；3. 回面板点「刷新」——快照的 stamp 变了就会重渲染。',
        h('br'),
        '面板只通过人类命令 /myteam_project_update 写（原子替换 + zones.revision + 1），**不写 project.updated 事件**——定义只落文件（D18）。',
      ),
      onUpdate
        ? h(
            'div',
            null,
            h('p', { className: 'mt-muted-sm', style: { marginTop: 10 } }, '或者用人类命令写（原子替换 + zones.revision + 1；不产生事件）：'),
            h(
              'div',
              { className: 'mt-form' },
              h(
                'label',
                { className: 'mt-field' },
                h('span', { className: 'mt-field-k' }, 'zone 名'),
                h('input', { className: 'mt-input', value: zoneName, onChange: (event) => setZoneName(event.target.value), placeholder: 'smoke' }),
              ),
              h(
                'label',
                { className: 'mt-field' },
                h('span', { className: 'mt-field-k' }, 'glob（逗号分隔）'),
                h('input', { className: 'mt-input', value: globs, onChange: (event) => setGlobs(event.target.value), placeholder: 'smoke/**' }),
              ),
            ),
            h(
              'div',
              { className: 'mt-actions', style: { marginTop: 10 } },
              h(
                'button',
                {
                  type: 'button',
                  className: 'mt-btn primary',
                  disabled: busy,
                  onClick: () =>
                    onUpdate({
                      addZones: [
                        {
                          zone: zoneName.trim(),
                          globs: globs
                            .split(',')
                            .map((item) => item.trim())
                            .filter((item) => item !== ''),
                        },
                      ],
                    }),
                },
                busy ? '写入中…' : '添加 zone',
              ),
              h(
                'button',
                {
                  type: 'button',
                  className: 'mt-btn',
                  disabled: busy,
                  onClick: () => onUpdate({ removeZones: [zoneName.trim()] }),
                },
                '删除 zone',
              ),
            ),
            message
              ? h('div', { className: 'mt-action-err', style: { marginTop: 8 } }, message)
              : null,
            h('pre', { className: 'mt-pre', style: { whiteSpace: 'pre-wrap', marginTop: 10 } }, skeleton),
          )
        : h('pre', { className: 'mt-pre', style: { whiteSpace: 'pre-wrap' } }, skeleton),
    ),
  )
}
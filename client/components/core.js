/**
 * 跨页复用的通用组件（无业务数据）。
 *
 * 全部通过 `makeCoreComponents({ h, useState })` 构造：
 * - 生成物里 `h` / `useState` 来自宿主注入，组件引用与拆前一致；
 * - 测试里传假 `h`（返回普通树）与假 `useState`，不需要 React 或浏览器。
 *
 * 只搬**逐字相同**的实现：class 名、文案、嵌套顺序都不改（基线截图逐屏对照）。
 */

/**
 * @param {{ h: Function, useState: Function }} deps
 */
export function makeCoreComponents({ h, useState }) {
  const Icon = ({ d }) =>
    h(
      'svg',
      { viewBox: '0 0 24 24', 'aria-hidden': true },
      h('path', { d }),
    )

  /** 加载骨架：四条宽度不同的占位条。 */
  function Skeleton() {
    return h(
      'div',
      { className: 'mt-skel' },
      h('i', { style: { width: '38%' } }),
      h('i', { style: { width: '64%' } }),
      h('i', { style: { width: '52%' } }),
      h('i', { style: { width: '70%' } }),
    )
  }

  /** 读不到数据 / 没有绑定会话时的状态卡。 */
  function ErrorCard({ status, error, refresh }) {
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

  /** 两行 + `…`：超出部分在 title 里给全，详情页也给全。 */
  function ChipRow({ k, items, mono }) {
    const shown = items.slice(0, 2)
    const rest = items.slice(2)
    return h(
      'div',
      { className: 'mt-cap-row' },
      h('span', { className: 'mt-cap-k' }, k),
      h(
        'span',
        { className: 'mt-cap-v' },
        shown.length === 0
          ? h('span', { className: 'mt-cap-more' }, '未声明')
          : shown.map((item) => h('span', { key: item, className: `mt-kw${mono ? ' mt-mono' : ''}` }, item)),
        rest.length > 0
          ? h('span', { className: 'mt-cap-more', title: `另有 ${rest.length} 个：${rest.join('、')}` }, `…${rest.length}`)
          : null,
      ),
    )
  }

  /** 降级提示：坏实体逐条列出，不静默过滤。 */
  function Unavailable({ snapshot }) {
    if (!snapshot.degraded) return null
    const rows = snapshot.unavailable ?? []
    return h(
      'div',
      { className: 'mt-degraded' },
      h(
        'div',
        { className: 'mt-team-h' },
        h('span', { className: 'mt-dot fail' }),
        h('b', null, `${rows.length} 个实体会不出来`),
        h('span', { className: 'mt-grow' }),
        h('span', { className: 'mt-muted-sm' }, '坏实体不会被过滤掉'),
      ),
      rows.slice(0, 20).map((row) =>
        h(
          'div',
          { key: `${row.kind}-${row.id}`, className: 'mt-line' },
          h('span', { className: 'mt-mono', style: { minWidth: 160 } }, `${row.kind} ${row.id}`),
          h('span', { className: 'mt-line-tx', style: { whiteSpace: 'normal' } }, row.message),
          h('span', { className: 'mt-line-meta' }, row.code),
        ),
      ),
      rows.length > 20 ? h('div', { className: 'mt-muted-sm', style: { marginTop: 6 } }, `另有 ${rows.length - 20} 条没有列出`) : null,
    )
  }

  /** 没有 project.json 时的三步指引。 */
  function EmptyProject({ project, onRefresh }) {
    return h(
      'div',
      { style: { maxWidth: 640, margin: '36px auto' } },
      h('h2', { className: 'mt-h2' }, '还没有初始化项目'),
      h(
        'p',
        { className: 'mt-muted-sm', style: { marginTop: 8, lineHeight: 1.7 } },
        'myteam 在会话所在工作区里维护一个项目：事件日志、角色与团队定义、记忆与回执。初始化只写一个 project.json，在那之前不写任何业务文件。',
      ),
      h('p', { className: 'mt-muted-sm', style: { marginTop: 6 } }, `原因：${project.reason ?? '没有 project.json'}`),
      h(
        'ol',
        { className: 'mt-steps' },
        h('li', null, h('b', null, '初始化'), '：让队长在会话里调用 ', h('code', null, 'myteam_init'), '（可带 projectId / name / zones）。'),
        h('li', null, h('b', null, '配 zone'), '：zones 决定角色能改哪些文件；不配就是空映射，聘任会被写集校验拦住。'),
        h('li', null, h('b', null, '建队'), '：', h('code', null, 'myteam_create_team'), ' → 聘成员 → 派活。'),
      ),
      h(
        'pre',
        { className: 'mt-pre' },
        'myteam_init {"projectId":"my-app","name":"我的项目","zones":{"app":["app/**"],"docs":["docs/**"]}}',
      ),
      h(
        'div',
        { className: 'mt-actions', style: { marginTop: 12 } },
        h('button', { type: 'button', className: 'mt-btn primary', onClick: onRefresh }, '重新读取'),
      ),
      h(
        'p',
        { className: 'mt-muted-sm', style: { marginTop: 10 } },
        '面板不能替你调工具：工具只对模型开放。所以这一步必须在会话里说一句。',
      ),
    )
  }

  /** 生成指令的表单卡（新建任务 / 建队 / 聘成员 / 依赖 / 裁决都用它）。 */
  function InstructionCard({ title, hint, specs, makeParams, onClose, choices }) {
    const [values, setValues] = useState(() => Object.fromEntries(specs.map((spec) => [spec.key, spec.default ?? ''])))
    const [output, setOutput] = useState('')
    const [copied, setCopied] = useState(false)
    const set = (key, value) => setValues((previous) => ({ ...previous, [key]: value }))

    const generate = () => {
      const result = makeParams(values)
      if (result.error) {
        setOutput(`（${result.error}）`)
        setCopied(false)
        return
      }
      setOutput(`请调用 ${result.tool}，参数如下：\n${JSON.stringify(result.params, null, 2)}`)
      setCopied(false)
    }

    const copy = async () => {
      try {
        await navigator.clipboard.writeText(output)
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
        h('b', null, title),
        h('span', { className: 'mt-grow' }),
        h('button', { type: 'button', className: 'mt-btn', onClick: onClose }, '收起'),
      ),
      h('p', { className: 'mt-muted-sm', style: { marginTop: 6, lineHeight: 1.7 } }, hint),
      (choices ?? []).length > 0
        ? h(
            'div',
            { className: 'mt-picks' },
            choices.map((choice) =>
              h(
                'button',
                {
                  key: choice.value,
                  type: 'button',
                  className: `mt-pick${values[choice.key] === choice.value ? ' on' : ''}`,
                  onClick: () => set(choice.key, choice.value),
                },
                h('span', { className: 'mt-pick-dot' }),
                h('span', { className: 'mt-pick-tx' }, h('b', null, choice.label), h('span', { className: 'mt-muted-sm' }, choice.detail ?? '')),
              ),
            ),
          )
        : null,
      h(
        'div',
        { className: 'mt-form' },
        specs.map((spec) =>
          h(
            'label',
            { key: spec.key, className: 'mt-field' },
            h('span', { className: 'mt-field-k' }, spec.label),
            spec.multiline
              ? h('textarea', {
                  className: 'mt-input',
                  rows: 3,
                  value: values[spec.key],
                  placeholder: spec.placeholder ?? '',
                  onChange: (event) => set(spec.key, event.target.value),
                })
              : h('input', {
                  className: 'mt-input',
                  value: values[spec.key],
                  placeholder: spec.placeholder ?? '',
                  onChange: (event) => set(spec.key, event.target.value),
                }),
          ),
        ),
      ),
      h(
        'div',
        { className: 'mt-actions', style: { marginTop: 10 } },
        h('button', { type: 'button', className: 'mt-btn primary', onClick: generate }, '生成指令'),
      ),
      output
        ? h(
            'div',
            null,
            h('pre', { className: 'mt-pre', style: { whiteSpace: 'pre-wrap' } }, output),
            h(
              'div',
              { className: 'mt-actions', style: { marginTop: 8 } },
              h('button', { type: 'button', className: 'mt-btn', onClick: copy }, copied ? '已复制' : '复制指令'),
            ),
          )
        : null,
    )
  }

  return { Icon, Skeleton, ErrorCard, ChipRow, Unavailable, EmptyProject, InstructionCard }
}
/**
 * 任务详情：验收标准、发布卡（done 时）、证据、尝试、裁决历史、裁决卡（gate 时）、依赖。
 *
 * 所有动作都只生成指令（`myteam_review` / `myteam_effect_request`），面板不替模型调工具。
 */

import { STATUS_ZH, shortId, timeOf } from '../format.js'

export function renderVerdictPanel({ h, task, useState }) {
  const attempts = task.attempts ?? []
  const latest = attempts.length > 0 ? attempts[attempts.length - 1] : null
  const [attemptId, setAttemptId] = useState(latest?.id ?? '')
  const [outcome, setOutcome] = useState('pass')
  const [note, setNote] = useState('')
  const [output, setOutput] = useState('')
  const [copied, setCopied] = useState(false)

  const generate = () => {
    if (attemptId.trim() === '') return setOutput('（先填 attemptId——裁决必须指向某一次尝试）')
    if (note.trim() === '') return setOutput('（写一句理由：fail 没有理由，成员只能靠猜）')
    setOutput(
      `请调用 myteam_review，参数如下：\n${JSON.stringify(
        { taskId: task.id, attemptId: attemptId.trim(), outcome, note: note.trim() },
        null,
        2,
      )}`,
    )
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
    null,
    h(
      'div',
      { className: 'mt-layer' },
      h('b', null, '裁决'),
      h('span', null, '任务在门禁上'),
      h('i'),
    ),
    h(
      'div',
      { className: 'mt-state-card' },
      h(
        'p',
        { className: 'mt-muted-sm', style: { lineHeight: 1.7 } },
        '裁决是队长的动作：面板只生成指令。pass 之后任务还停在门禁，要再 complete 才算完成；fail 会把它退回池子里。',
      ),
      h(
        'div',
        { className: 'mt-form' },
        h(
          'label',
          { className: 'mt-field' },
          h('span', { className: 'mt-field-k' }, 'attemptId'),
          h('input', { className: 'mt-input', value: attemptId, onChange: (event) => setAttemptId(event.target.value) }),
        ),
        h(
          'label',
          { className: 'mt-field' },
          h('span', { className: 'mt-field-k' }, '结论'),
          h(
            'select',
            { className: 'mt-input', value: outcome, onChange: (event) => setOutcome(event.target.value) },
            h('option', { value: 'pass' }, 'pass · 通过'),
            h('option', { value: 'fail' }, 'fail · 退回'),
            h('option', { value: 'blocked' }, 'blocked · 卡住'),
          ),
        ),
        h(
          'label',
          { className: 'mt-field', style: { gridColumn: '1 / -1' } },
          h('span', { className: 'mt-field-k' }, '理由（必填）'),
          h('textarea', { className: 'mt-input', rows: 2, value: note, onChange: (event) => setNote(event.target.value), placeholder: '例如：证据只覆盖了正常路径，缺边界用例' }),
        ),
      ),
      h(
        'div',
        { className: 'mt-actions', style: { marginTop: 10 } },
        h('button', { type: 'button', className: 'mt-btn primary', onClick: generate }, '生成裁决指令'),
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
    ),
  )
}

export function renderTaskDetail({ h, task, members, onBack, useState, ui, onOpenRun }) {
  const [releaseVersion, setReleaseVersion] = useState('')
  const [releaseOutput, setReleaseOutput] = useState('')
  const [releaseCopied, setReleaseCopied] = useState(false)
  // 派活失败后的「重新派活」指令（面板只生成指令，不替队长调工具）
  const [redispatch, setRedispatch] = useState('')
  const attempts = task.attempts ?? []
  const evidence = task.evidence ?? []
  const verdicts = task.verdicts ?? []
  const byAttempt = new Map()
  for (const item of evidence) {
    const key = item.attemptId ?? '（无 attempt）'
    if (!byAttempt.has(key)) byAttempt.set(key, [])
    byAttempt.get(key).push(item)
  }
  const memberName = new Map((members ?? []).map((member) => [member.id, member.instanceName || member.roleId]))
  const who = task.assignee ? memberName.get(task.assignee) ?? task.assignee : '未指派'

  return h(
    'div',
    null,
    h('button', { type: 'button', className: 'mt-back', onClick: onBack }, '‹ 返回任务'),
    h(
      'div',
      { className: 'mt-mem-hd' },
      h(
        'div',
        null,
        h(
          'h2',
          { className: 'mt-h2' },
          task.title ?? task.id,
          h('span', { className: 'mt-tag' }, STATUS_ZH[task.status] ?? task.status),
          task.priority !== null && task.priority !== undefined ? h('span', { className: 'mt-tag' }, `P${task.priority}`) : null,
        ),
        h(
          'p',
          { className: 'mt-mem-sub' },
          h('span', { className: 'mt-mono' }, task.id),
          h('i', { className: 'mt-sep' }),
          h('span', null, task.zone ? `zone ${task.zone}` : '（无 zone）'),
          h('i', { className: 'mt-sep' }),
          h('span', null, `负责人 ${who}`),
          h('i', { className: 'mt-sep' }),
          h('span', null, `${attempts.length} 次尝试`),
          // 来源：任务从哪条工作流模板铺出来的。成员在工单里看得到，人在面板上看不到就是缺了一角。
          task.templateKey
            ? h('i', { className: 'mt-sep' })
            : null,
          task.templateKey
            ? h('span', { className: 'mt-mono' }, `来自模板 ${task.templateKey}`)
            : null,
          task.runId && typeof onOpenRun === 'function'
            ? h(
                'button',
                { type: 'button', className: 'mt-ibtn', style: { marginLeft: 6 }, onClick: () => onOpenRun(task.runId) },
                '看 Run',
              )
            : task.runId
              ? h('span', { className: 'mt-mono', style: { opacity: 0.7 } }, `Run ${shortId(task.runId)}`)
              : null,
        ),
      ),
    ),
    (task.dispatchFailures ?? []).length > 0
      ? h(
          'div',
          null,
          h(
            'div',
            { className: 'mt-layer' },
            h('b', null, '派活记录'),
            h('span', null, `${task.dispatchFailures.length} 次没送到`),
            h('i'),
          ),
          h(
            'div',
            { className: 'mt-card', style: { marginTop: 8 } },
            task.dispatchFailures.map((item, index) =>
              h(
                'div',
                { key: index, className: 'mt-line' },
                h('span', { className: 'mt-line-tx', style: { whiteSpace: 'normal' } }, `${item.memberId ?? '—'} · ${item.reason}`),
                h('span', { className: 'mt-line-meta' }, timeOf(item.at)),
              ),
            ),
            h(
              'div',
              { className: 'mt-actions', style: { marginTop: 10 } },
              h(
                'button',
                {
                  type: 'button',
                  className: 'mt-btn',
                  onClick: () => {
                    const latest = task.dispatchFailures[task.dispatchFailures.length - 1]
                    setRedispatch(
                      `请调用 myteam_task_assign，参数如下：\n${JSON.stringify(
                        {
                          taskId: task.id,
                          memberId: latest?.memberId ?? '（换一个成员）',
                          brief: '（重派：上一次投递失败，原因见任务详情；先确认成员会话可用）',
                        },
                        null,
                        2,
                      )}`,
                    )
                  },
                },
                '重新派活（生成指令）',
              ),
            ),
            redispatch ? h('pre', { className: 'mt-pre', style: { whiteSpace: 'pre-wrap' } }, redispatch) : null,
          ),
        )
      : null,
    h('div', { className: 'mt-layer' }, h('b', null, '验收标准'), h('span', null, `${(task.acceptance ?? []).length} 条`), h('i')),
    h(
      'div',
      { className: 'mt-card' },
      (task.acceptance ?? []).length === 0
        ? h('span', { className: 'mt-muted-sm' }, '（没有验收标准——不应该出现：创建时至少要求一条）')
        : (task.acceptance ?? []).map((item, index) =>
            h('div', { key: index, className: 'mt-ac' }, h('span', { className: 'mt-dot idle' }), h('span', null, item)),
          ),
    ),
    task.status === 'done'
      ? h(
          'section',
          { className: 'mt-team', style: { marginTop: 12 } },
          h(
            'div',
            { className: 'mt-team-h' },
            h('b', null, '发布'),
            h('span', { className: 'mt-grow' }),
            h('span', { className: 'mt-muted-sm' }, '发布是一次外部副作用，走 Effect 回执；面板只生成指令'),
          ),
          h(
            'p',
            { className: 'mt-muted-sm', style: { marginTop: 8, lineHeight: 1.8 } },
            '同一个 requestKey + 同一份 payload 只会登记一次：重复发不会重复部署。回执状态：requested → accepted → completed / failed。',
          ),
          h(
            'div',
            { className: 'mt-form' },
            h(
              'label',
              { className: 'mt-field' },
              h('span', { className: 'mt-field-k' }, '发布版本（写进 payload）'),
              h('input', {
                className: 'mt-input',
                value: releaseVersion,
                placeholder: 'v0.1.0',
                onChange: (event) => setReleaseVersion(event.target.value),
              }),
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
                onClick: () => {
                  const version = releaseVersion.trim() || 'v0.1.0'
                  // requestKey 落存储表的键，只允许 [A-Za-z0-9_-]；版本号里的点要换掉
                  const requestKey = `release_${task.id}_${version.replace(/[^A-Za-z0-9_-]/g, '_')}`
                  setReleaseOutput(
                    `请调用 myteam_effect_request，参数如下：\n${JSON.stringify(
                      { requestKey, payload: { taskId: task.id, version } },
                      null,
                      2,
                    )}\n\n外部动作做完后调用 myteam_effect_settle 收口（requestKey 同上，status: accepted → completed / failed）。`,
                  )
                  setReleaseCopied(false)
                },
              },
              '生成发布指令',
            ),
            releaseOutput
              ? h(
                  'button',
                  {
                    type: 'button',
                    className: 'mt-btn',
                    onClick: async () => {
                      try {
                        await navigator.clipboard.writeText(releaseOutput)
                        setReleaseCopied(true)
                      } catch {
                        setReleaseCopied(false)
                      }
                    },
                  },
                  releaseCopied ? '已复制' : '复制指令',
                )
              : null,
          ),
          releaseOutput
            ? h('pre', { className: 'mt-pre', style: { whiteSpace: 'pre-wrap', marginTop: 8 } }, releaseOutput)
            : null,
        )
      : null,
    h('div', { className: 'mt-layer' }, h('b', null, '验证证据'), h('span', null, `${evidence.length} 条`), h('i')),
    evidence.length === 0
      ? h('div', { className: 'mt-empty' }, '还没有证据。没有证据的任务不能被完成。')
      : [...byAttempt.entries()].map(([attemptId, list]) =>
          h(
            'div',
            { key: attemptId, className: 'mt-card', style: { marginTop: 8 } },
            h('div', { className: 'mt-mono', style: { marginBottom: 4 } }, attemptId),
            list.map((item) =>
              h(
                'div',
                { key: item.id, className: 'mt-line' },
                h('span', { className: 'mt-line-tx', style: { whiteSpace: 'normal', overflow: 'visible' } }, `${item.kind ?? 'note'} · ${item.summary ?? ''}`),
                h('span', { className: 'mt-line-meta' }, item.id),
              ),
            ),
          ),
        ),
    h('div', { className: 'mt-layer' }, h('b', null, '尝试'), h('span', null, `${attempts.length} 次`), h('i')),
    attempts.length === 0
      ? h('div', { className: 'mt-empty' }, '还没有尝试。')
      : h(
          'div',
          { className: 'mt-card' },
          attempts.map((attempt) =>
            h(
              'div',
              { key: attempt.id, className: 'mt-line' },
              h('span', { className: 'mt-line-tx' }, `${attempt.id} · 第 ${attempt.generation ?? '—'} 代`),
              h('span', { className: 'mt-line-meta' }, attempt.outcome ?? '在跑'),
            ),
          ),
        ),
    verdicts.length > 0
      ? h(
          'div',
          null,
          h('div', { className: 'mt-layer' }, h('b', null, '裁决'), h('span', null, `${verdicts.length} 条`), h('i')),
          h(
            'div',
            { className: 'mt-card' },
            verdicts.map((verdict, index) =>
              h(
                'div',
                { key: index, className: 'mt-line' },
                h('span', { className: 'mt-line-tx' }, verdict.note || '（没有说明）'),
                h('span', { className: 'mt-line-meta' }, verdict.outcome ?? '—'),
              ),
            ),
          ),
        )
      : null,
    task.status === 'gate' ? renderVerdictPanel({ h, task, useState }) : null,
    h('div', { className: 'mt-layer' }, h('b', null, '依赖'), h('span', null, `${(task.deps ?? []).length} 个`), h('i')),
    (task.deps ?? []).length === 0
      ? h('div', { className: 'mt-muted-sm' }, '没有依赖（可以直接开工）')
      : h(
          'div',
          { className: 'mt-card' },
          (task.deps ?? []).map((dep) =>
            h(
              'div',
              { key: dep, className: 'mt-line' },
              h('span', { className: 'mt-line-tx' }, dep),
              h('span', { className: 'mt-line-meta' }, shortId(dep)),
            ),
          ),
        ),
  )
}
/**
 * task 领域的工具（10 个）。
 *
 * 只通过传入的 `build` / `deps` 装配，不 import 别的领域模块——领域之间的依赖为零。
 */

import { filterByReporter } from '../../domain/drain.js'
import { pendingCommands } from '../../domain/drain.js'
import { failure } from './shared.js'
import { text } from './shared.js'
import { loadRole } from './shared.js'
import { roleForSpawn } from './shared.js'

export function createTaskTools(ctx) {
  const { build, deps, teamIdParam } = ctx
  return [
    build({
      name: 'myteam_task_create',
      description: 'Create a task with acceptance criteria. It starts as planned and is not assigned to anyone.',
      parameters: {
        type: 'object',
        properties: {
          taskId: { type: 'string', description: 'omit to let the plugin mint one' },
          title: { type: 'string' },
          acceptance: { type: 'array', items: { type: 'string' }, description: 'each item is something a reviewer can check; at least one is required' },
          priority: { type: 'integer', enum: [0, 1, 2] },
          zone: { type: 'string', description: 'the zone this task touches; a member may only take it if their write set covers it' },
          deps: { type: 'array', items: { type: 'string' } },
        },
        required: ['title', 'acceptance'],
      },
      async run(args, actor, sessionId) {
        const root = await deps.rootOf(sessionId)
        if (!root) {
          return { ok: false, code: 'PROJECT_NOT_INITIALIZED', message: 'this session has no working directory, so project.json cannot be located' }
        }
        const zones = await deps.runtime.zoneMap(root)
        if (!zones.ok) return { ok: false, code: zones.error.code, message: zones.error.message }
        const result = await deps.tasks.createTask(deps.runtime.projection, actor, { ...args, zoneMap: zones.value })
        if (!result.ok) return { ok: false, code: result.error.code, message: result.error.message }
        return { ok: true, taskId: result.value.taskId, message: `任务已建：${result.value.taskId}` }
      },
    }),

    build({
      name: 'myteam_task_revoke',
      description:
        'Revoke the live attempt of a running task and put it back to planned. ' +
        'interrupt only stops the session; this is what actually closes the attempt so the task can be cancelled, ' +
        'reassigned, or its member released.',
      parameters: {
        type: 'object',
        properties: {
          taskId: { type: 'string' },
          reason: { type: 'string', description: 'why the attempt is being revoked; recorded for audit' },
        },
        required: ['taskId'],
      },
      async run(args, actor) {
        const record = deps.runtime.projection.entities.get(`task__${args.taskId}`)
        if (!record || record.state !== 'ok') {
          return failure('NOT_FOUND', `task "${args.taskId}" does not exist or is unreadable`)
        }
        const live = (record.data.attempts ?? []).find((/** @type {any} */ attempt) => attempt.outcome === undefined)
        if (!live) return failure('ATTEMPT_STALE', `task "${args.taskId}" has no live attempt to revoke`)
        if (!live.sessionId) return failure('ATTEMPT_STALE', `attempt "${live.id}" has no session, so toSeq cannot be read`)

        let toSeq
        try {
          toSeq = await deps.seqOf(live.sessionId)
        } catch (cause) {
          return failure(
            'INTERNAL',
            `member session "${live.sessionId}" seq cannot be read, so the attempt has no end window: ${
              cause instanceof Error ? cause.message : String(cause)
            }`,
          )
        }

        const result = await deps.tasks.revokeTask(deps.runtime.projection, actor, {
          taskId: args.taskId,
          attemptId: live.id,
          toSeq: typeof toSeq === 'object' && toSeq !== null && 'seq' in toSeq ? toSeq.seq : toSeq,
          reason: args.reason,
        })
        if (!result.ok) return failure(result.error.code, result.error.message)
        return { ok: true, taskId: args.taskId, message: `已撤销尝试：${args.taskId}（任务退回可开工）` }
      },
    }),

    build({
      name: 'myteam_task_cancel',
      description:
        'Cancel a task that is not done and has no live attempt. Downstream tasks are NOT released (T6): ' +
        'they keep waiting for a prerequisite that will never finish, which is exactly what the board shows.',
      parameters: {
        type: 'object',
        properties: {
          taskId: { type: 'string' },
          reason: { type: 'string', description: 'why it is cancelled; recorded for audit' },
        },
        required: ['taskId'],
      },
      async run(args, actor) {
        const result = await deps.tasks.cancelTask(deps.runtime.projection, actor, {
          taskId: args.taskId,
          reason: args.reason,
        })
        if (!result.ok) return failure(result.error.code, result.error.message)
        return { ok: true, taskId: args.taskId, message: `任务已取消：${args.taskId}` }
      },
    }),

    build({
      name: 'myteam_task_archive',
      description:
        'Archive a done task so the default board stops listing it. The status stays done; ' +
        'Run completion and dependency readiness still see it as finished.',
      parameters: { type: 'object', properties: { taskId: { type: 'string' } }, required: ['taskId'] },
      async run(args, actor) {
        const result = await deps.tasks.archiveTask(deps.runtime.projection, actor, { taskId: args.taskId })
        if (!result.ok) return failure(result.error.code, result.error.message)
        return { ok: true, taskId: args.taskId, message: `任务已归档：${args.taskId}（状态仍是 done，只是默认看板不列它）` }
      },
    }),

    build({
      name: 'myteam_task_dep',
      description:
        'Add or remove a dependency between two tasks. Adding is refused when it would create a cycle (T1); ' +
        'removing is refused on a done task.',
      parameters: {
        type: 'object',
        properties: {
          taskId: { type: 'string' },
          dep: { type: 'string', description: 'the prerequisite task id' },
          action: { type: 'string', enum: ['add', 'remove'] },
        },
        required: ['taskId', 'dep', 'action'],
      },
      async run(args, actor) {
        if (args.taskId === args.dep) {
          return failure('INVALID_PAYLOAD', 'a task cannot depend on itself')
        }
        const result =
          args.action === 'remove'
            ? await deps.tasks.removeDependency(deps.runtime.projection, actor, { taskId: args.taskId, dep: args.dep })
            : await deps.tasks.addDependency(deps.runtime.projection, actor, { taskId: args.taskId, dep: args.dep })
        if (!result.ok) return failure(result.error.code, result.error.message)
        if (args.action === 'add' && result.value?.changed === false) {
          return { ok: true, changed: false, message: `依赖已存在：${args.taskId} → ${args.dep}（没有写第二条事件）` }
        }
        return {
          ok: true,
          changed: true,
          message:
            args.action === 'remove'
              ? `依赖已移除：${args.taskId} → ${args.dep}`
              : `依赖已加上：${args.taskId} → ${args.dep}`,
        }
      },
    }),

    build({
      name: 'myteam_task_assign',
      description:
        'Assign a planned task to a member. The task starts running with an attempt; the member must be told its attempt id. ' +
        'The work order carries the task title, its acceptance criteria and your brief, because the member only sees it: ' +
        'a task without those is a task nobody can do. ' +
        'Assigning past the team concurrency is refused (CONCURRENCY_EXCEEDED) unless force:true, which deliberately overloads the member.',
      parameters: {
        type: 'object',
        properties: {
          taskId: { type: 'string' },
          memberId: { type: 'string' },
          brief: {
            type: 'string',
            description:
              'what this particular run of the task is about: the requirement, the input, the constraint. ' +
              'Templates describe a category of work; only you know this instance',
          },
          force: {
            type: 'boolean',
            description:
              'deliberately assign past the team concurrency (the member already runs the max). ' +
              'Use only when one member truly must do two things at once; the return states that the limit was overridden',
          },
        },
        required: ['taskId', 'memberId'],
      },
      async run(args, actor, sessionId) {
        const root = await deps.rootOf(sessionId)
        if (!root) {
          return { ok: false, code: 'PROJECT_NOT_INITIALIZED', message: 'this session has no working directory, so project.json cannot be located' }
        }
        const zones = await deps.runtime.zoneMap(root)
        if (!zones.ok) return { ok: false, code: zones.error.code, message: zones.error.message }

        const member = deps.runtime.projection.entities.get(`member__${args.memberId}`)
        if (!member || member.state !== 'ok') {
          return { ok: false, code: 'NOT_FOUND', message: `member "${args.memberId}" does not exist` }
        }
        let memberSessionId = member.data?.sessionRef?.id
        if (typeof memberSessionId !== 'string') {
          return { ok: false, code: 'NOT_FOUND', message: `member "${args.memberId}" has no session, so there is nothing to run the task in` }
        }

        // 冷成员：`spawn` provider 不能冷续（台账 §3.62），会话卸载后 sendMessage 恒 NOT_RESUMABLE。
        // 派活前先确认它还活着；死了就现场 spawn 一个同角色会话，写 member.rebound 换绑过去，
        // **再** assign——attempt 的 sessionId 因此落在新会话上，drain 的结束窗口才读得到。
        let reboundNote = null
        /**
         * 换绑：spawn 一个同角色会话，写 `member.rebound`，把成员指过去。
         * 抽成函数是因为它有两个触发点——派活前探活发现会话没了，以及投递失败后的重试
         * （真机：沙盒重启后 `isLive` 看到会话"还在"，`sendMessage` 却说 unavailable）。
         * @returns {Promise<{ ok: true, sessionId: string, note: string } | { ok: false, code: string, message: string }>}
         */
        const rebindMember = async () => {
          if (!deps.agents || !deps.ids) {
            return { ok: false, code: 'DELIVERY_FAILED', message: 'this runtime cannot spawn a member session' }
          }
          const loadedRole = await loadRole(deps, root, member.data.roleId)
          if (loadedRole && !loadedRole.ok) {
            return { ok: false, code: loadedRole.error.code, message: loadedRole.error.message }
          }
          const spawned = await deps.agents.spawn({
            sessionId: deps.ids.next('session'),
            parentSessionId: sessionId,
            role: roleForSpawn(loadedRole),
          })
          if (!spawned.ok) {
            return {
              ok: false,
              code: 'DELIVERY_FAILED',
              message:
                `member "${args.memberId}" session cannot be reached and the spawn provider ` +
                `cannot restart it: ${spawned.error.message}`,
            }
          }
          const rebound = await deps.teams.rebindSession(deps.runtime.projection, actor, {
            teamId: member.data.teamId,
            memberId: args.memberId,
            sessionRef: spawned.value.session,
          })
          if (!rebound.ok) return { ok: false, code: rebound.error.code, message: rebound.error.message }
          await deps.runtime.refresh()
          return {
            ok: true,
            sessionId: spawned.value.session.id,
            note: `成员会话已换绑：${spawned.value.session.id}（generation ${rebound.value.sessionRef.generation}）`,
          }
        }
        if (deps.agents && deps.ids && typeof deps.agents.isLive === 'function') {
          const alive = await deps.agents.isLive({ host: 'dsh', id: memberSessionId })
          if (alive.ok && alive.value.live === false) {
            const rebound = await rebindMember()
            if (!rebound.ok) return { ok: false, code: rebound.code, message: rebound.message }
            memberSessionId = rebound.sessionId
            reboundNote = rebound.note
          }
        }

// 成员空闲时会话会被卸载，`sessions.get(id)` 就读不到——而 `fromSeq` 必须在这个会话里拿。
        // `seqOf` 自己会先 `ensureLoaded`（resume 加载，不启动回合）；仍然读不到就**如实失败**，
        // 不能兜底成 0：那会把成员的整段历史当成一次改动，越界核对会误报。
        /** @type {number} */
        let fromSeq
        try {
          fromSeq = await deps.seqOf(memberSessionId)
        } catch (cause) {
          return {
            ok: false,
            code: 'INTERNAL',
            message: `member "${args.memberId}" session seq cannot be read, so the attempt would have no write window: ${
              cause instanceof Error ? cause.message : String(cause)
            }`,
          }
        }
        const result = await deps.tasks.assignTask(deps.runtime.projection, actor, {
          taskId: args.taskId,
          memberId: args.memberId,
          fromSeq,
          zoneMap: zones.value,
          // 并发闸门（契约 07 §7.2 R3）：读这支队的 concurrency（建队时从蓝图固化，默认 1）
          concurrency: deps.runtime.projection.entities.get(`team__${member.data.teamId}`)?.data?.concurrency ?? 1,
          force: args.force === true,
        })
        if (!result.ok) return { ok: false, code: result.error.code, message: result.error.message }

        // 派了活还要**告诉那个会话**，否则成员永远不会开始——它不会自己去轮询投影。
        // 送不到不是"派活失败"：attempt 已经落盘了，说失败会招来一次重复分配。所以 ok:true + 明写没送到。
        // 工作单要说清楚范围。zone 属于**任务**，不是分配参数——从投影里读，
        // 问调用方要等于让它有机会说错。
        const zone = deps.runtime.projection.entities.get(`task__${args.taskId}`)?.data?.zone ?? null
        // 派活时把**团队经验**一并带上（hindsight：别让下一个人再踩一遍）。
        // 记忆读不到不影响派活——经验是加分项，不是派活的前置条件。
        /** @type {string[]} */
        let memoryLines = []
        if (deps.memory && typeof deps.memory.listBanks === 'function') {
          try {
            const banks = await deps.memory.listBanks()
            if (banks?.ok) {
              const teamId = member.data?.teamId
              const teamBanks = banks.value.filter(
                (bank) => bank.scope === 'team' && bank.teamId === teamId && bank.archivedAt === undefined,
              )
              /** @type {any[]} */
              const collected = []
              for (const bank of teamBanks) {
                const list = await deps.memory.listEntries(bank.id)
                if (list?.ok) collected.push(...list.value)
              }
              collected.sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0))
              memoryLines = collected
                .slice(0, 5)
                .map((entry) => `- ${String(entry.body ?? '').replace(/\s+/g, ' ').trim().slice(0, 200)}`)
                .filter((line) => line !== '-')
            }
          } catch {
            memoryLines = []
          }
        }

        // 工作单必须**自包含**：成员只看得见这一条消息，它拿不到投影、也不知道模板。
        // 真机踩过：工作单只有 taskId + zone，成员（product）回了一条 question——
        // 「工单未包含具体的产品需求描述…请提供任务内容，以便我定义问题、用户、范围及验收标准」。
        // 任务自己的 title / acceptance 就在这里，不传等于让成员猜。
        const taskRecord = deps.runtime.projection.entities.get(`task__${args.taskId}`)
        const taskData = taskRecord?.state === 'ok' ? taskRecord.data : null
        const acceptance = Array.isArray(taskData?.acceptance) ? taskData.acceptance : []
        const origin =
          typeof taskData?.templateKey === 'string'
            ? `（来自工作流模板 ${taskData.templateKey}${typeof taskData.runId === 'string' ? `，Run ${taskData.runId}` : ''}）`
            : ''
        const brief = typeof args.brief === 'string' ? args.brief.trim() : ''
        /**
         * 工作单文本。参数化 attemptId：投递失败重试会开一个新 attempt，文本里的 id 必须跟着换，
         * 否则成员用旧 attemptId 回报会被判 `ATTEMPT_STALE`。
         * @param {string} attemptId
         */
        const workOrderFor = (attemptId) =>
          [
            `你是这次任务的成员，任务 ${args.taskId}（attempt ${attemptId}）现在归你。`,
            `任务：${taskData?.title ?? '（标题读不到）'}${origin}`,
            ...(acceptance.length > 0 ? ['验收标准（逐条满足，完成时会被核对）：', ...acceptance.map((item, index) => `${index + 1}. ${item}`)] : []),
            ...(brief !== '' ? ['', '这次要做的具体内容（队长交代）：', brief] : []),
            '',
            `改动范围：${zone ?? '（未指定 zone）'}`,
            '进度、问题、以及最终提交都用 myteam_report（kind=progress / question / submit）。',
            '做完之前用 myteam_evidence 记一条证据，没有证据的任务不能被完成。',
            ...(memoryLines.length > 0 ? ['', '团队经验（hindsight，开工前先看）：', ...memoryLines] : []),
          ].join('\n')

        /** 往成员的会话投一条消息。 */
        const sendTo = async (to, text) => {
          if (!deps.agents || typeof deps.agents.deliver !== 'function') {
            return { delivered: false, message: 'Agents.deliver is not wired, so the member was not told' }
          }
          const sent = await deps.agents.deliver({ from: sessionId, to, text })
          return sent.ok
            ? { delivered: true, messageId: sent.value.messageId }
            : { delivered: false, message: sent.error.message }
        }

        let delivery = await sendTo(memberSessionId, workOrderFor(result.value.attemptId))

        // 送不到就**当场撤销那一次尝试**，不让任务卡在 running：
        // `task.assigned` 已经落盘了，但没人收到工作单，这个 attempt 永远不会交卷。
        // 之前的做法是 ok:true + 一句"没送到"——结果 cancel / release 全被 MEMBER_BUSY 挡住，
        // 人只能手动 revoke。补偿是第二条事件，但它属于**失败回滚**，不是第二个业务动作。
        let attemptId = result.value.attemptId
        if (!delivery.delivered && reboundNote === null && /unavailable|not resumable|NOT_RESUMABLE/i.test(delivery.message)) {
          // 真机（2026-12-09）：沙盒重启后 `isLive` 看到会话还在，`sendMessage` 却报
          // `subagent "…" is unavailable`。这时换绑一次、用**新 attempt** 重派，
          // 比让队长手动 revoke + 再派少绕一圈；换绑不了再走下面的回滚。
          await deps.runtime.refresh()
          const rolledFirst = await deps.tasks.revokeTask(deps.runtime.projection, actor, {
            taskId: args.taskId,
            attemptId,
            toSeq: fromSeq,
            reason: 'work order could not be delivered to the member session',
          })
          if (rolledFirst.ok) await deps.runtime.refresh()
          const rebound = rolledFirst.ok ? await rebindMember() : { ok: false, code: 'DELIVERY_FAILED', message: 'revoke failed' }
          if (rebound.ok) {
            memberSessionId = rebound.sessionId
            reboundNote = rebound.note
            let retrySeq
            try {
              retrySeq = await deps.seqOf(memberSessionId)
            } catch (cause) {
              return failure('INTERNAL', `the rebound session "${memberSessionId}" cannot be read: ${cause instanceof Error ? cause.message : String(cause)}`)
            }
            const again = await deps.tasks.assignTask(deps.runtime.projection, actor, {
              taskId: args.taskId,
              memberId: args.memberId,
              fromSeq: retrySeq,
              zoneMap: zones.value,
              concurrency: deps.runtime.projection.entities.get(`team__${member.data.teamId}`)?.data?.concurrency ?? 1,
              force: args.force === true,
            })
            if (again.ok) {
              await deps.runtime.refresh()
              attemptId = again.value.attemptId
              fromSeq = retrySeq
              delivery = await sendTo(memberSessionId, workOrderFor(attemptId))
            }
          }
        }

        if (!delivery.delivered) {
          // `assignTask` 刚写过一条事件；工具手里的 projection 可能还是旧的那份，
          // 先 refresh 再撤销，否则 revoke 会看到"没有活跃 attempt"。
          await deps.runtime.refresh()
          const rolled = await deps.tasks.revokeTask(deps.runtime.projection, actor, {
            taskId: args.taskId,
            attemptId,
            toSeq: fromSeq,
            reason: 'work order could not be delivered to the member session',
          })
          if (rolled.ok) await deps.runtime.refresh()
          // 原因落盘（契约 01 #35）：面板要能说清"为什么一直没动"。
          // 落盘失败不改主结果——主结果是"派活失败并已回滚"，原因只是附注。
          let note = ''
          try {
            const noted = await deps.tasks.noteDispatchFailure(deps.runtime.projection, actor, {
              taskId: args.taskId,
              memberId: args.memberId,
              attemptId,
              reason: delivery.message,
            })
            if (!noted.ok) note = `（原因没能落盘：${noted.error.code}）`
          } catch (cause) {
            note = `（原因没能落盘：${cause instanceof Error ? cause.message : String(cause)}）`
          }
          return failure(
            'DELIVERY_FAILED',
            `task "${args.taskId}" was assigned then revoked: ${delivery.message}. ` +
              (rolled.ok
                ? 'The task is back to planned and nothing is stuck; fix delivery, then assign again.'
                : `Revoking it also failed (${rolled.error.code}: ${rolled.error.message}); run myteam_task_revoke.`) +
              note,
          )
        }

        return {
          ok: true,
          attemptId,
          delivered: true,
          rebound: reboundNote !== null,
          retried: attemptId !== result.value.attemptId,
          message:
            `已派给 ${args.memberId}，attempt ${attemptId}；工作单已送达成员会话` +
            (args.force === true ? '（force：绕过了并发上限，这次是有意超载）' : '') +
            (reboundNote ? `；${reboundNote}` : ''),
        }
      },
    }),

    build({
      name: 'myteam_drain',
      description:
        'Consume the member command queue before your next action. One command becomes one event; ' +
        'a submit turns into task.submitted, the others become applied or rejected.',
      parameters: {
        type: 'object',
        properties: {
          includeDescendants: {
            type: 'boolean',
            description: 'also consume reports from grandchildren (default false: those belong to the member that spawned them)',
          },
        },
      },
      async run(args, actor, sessionId) {
        // 分封制：默认只收**直属成员**的汇报；孙辈的汇报属于派它的那个成员（myteam_collect_reports）。
        /** @type {Set<string> | null} */
        let memberIds = null
        if (args?.includeDescendants !== true) {
          memberIds = new Set()
          for (const [key, record] of deps.runtime.projection.entities) {
            if (!key.startsWith('member__') || record.state !== 'ok') continue
            if (record.data.parentId === null || record.data.parentId === undefined) memberIds.add(record.id)
          }
        }
        const queue = filterByReporter(pendingCommands(deps.runtime.projection), memberIds)

        // `drain` 的 `toSeqOf` 是**同步**的（它在逐条决策里被调用），而读会话 seq 是异步的。
        // 所以先把要提交的那几条命令涉及的会话 seq 一次性查出来，再交给 drain。
        const seqs = new Map()
        for (const command of queue) {
          if (command.data.kind !== 'submit') continue
          const task = deps.runtime.projection.entities.get(`task__${command.data.taskId}`)
          const attempt = (task?.data?.attempts ?? []).find((item) => item.id === command.data.attemptId)
          const sessionId = attempt?.sessionId
          if (typeof sessionId !== 'string' || seqs.has(sessionId)) continue
          seqs.set(sessionId, await deps.seqOf(sessionId))
        }

        const result = await deps.tasks.drain(deps.runtime.projection, actor, {
          toSeqOf: (attempt) => seqs.get(attempt?.sessionId) ?? null,
          memberIds,
        })
        if (!result.ok) return { ok: false, code: result.error.code, message: result.error.message }
        const drained = result.value.drained ?? []
        return {
          ok: true,
          drained,
          message: drained.length === 0 ? '队列是空的。' : `已处理 ${drained.length} 条：${drained.map((item) => `${item.commandId}=${item.action}`).join(', ')}`,
        }
      },
    }),

    build({
      name: 'myteam_review',
      description:
        'Judge a submitted attempt. A pass leaves the task at the gate; a fail returns it to the pool. ' +
        'decision is separate: it is the reviewer\'s verdict on the work being reviewed (pass/fail), ' +
        'so a review task can pass while its report says the deliverable failed.',
      parameters: {
        type: 'object',
        properties: {
          taskId: { type: 'string' },
          attemptId: { type: 'string' },
          outcome: { type: 'string', enum: ['pass', 'fail', 'blocked'] },
          note: { type: 'string', description: 'why; a fail without a reason leaves the member guessing' },
          decision: {
            type: 'string',
            enum: ['pass', 'fail'],
            description:
              'the conclusion this review reached about the deliverable (not about the review task itself); ' +
              'a run cannot complete while any task\'s latest decision is fail',
          },
        },
        required: ['taskId', 'attemptId', 'outcome', 'note'],
      },
      async run(args, actor, sessionId) {
        const result = await deps.tasks.review(deps.runtime.projection, actor, args)
        if (!result.ok) return { ok: false, code: result.error.code, message: result.error.message }
        return {
          ok: true,
          message: `已裁决：${args.outcome}${args.decision ? `（审查结论 ${args.decision}）` : ''}`,
        }
      },
    }),

    build({
      name: 'myteam_complete',
      description:
        'Complete a reviewed task. Refused when there is no pass verdict, no evidence, or an out-of-scope write.',
      parameters: {
        type: 'object',
        properties: {
          taskId: { type: 'string' },
          attemptId: { type: 'string' },
          lesson: {
            type: 'string',
            description:
              'what the team should remember next time (hindsight). Written into the team memory bank, ' +
              'tagged with this task as its source. Optional: completing never depends on it.',
          },
          memoryBankId: {
            type: 'string',
            description: 'which bank the lesson goes into; defaults to the team\'s first non-archived team bank',
          },
        },
        required: ['taskId', 'attemptId'],
      },
      async run(args, actor, sessionId) {
        const result = await deps.tasks.completeTask(deps.runtime.projection, actor, args)
        if (!result.ok) return { ok: false, code: result.error.code, message: result.error.message }

        // 任务完成时顺手记一条经验（hindsight）。**失败不影响完成**：完成是事实，经验是加分项。
        const lesson = typeof args.lesson === 'string' ? args.lesson.trim() : ''
        if (lesson === '') return { ok: true, message: '任务已完成' }
        if (!deps.memory || typeof deps.memory.writeEntry !== 'function') {
          return { ok: true, message: '任务已完成（经验未保存：记忆存储未打开）' }
        }

        try {
          let bankId = typeof args.memoryBankId === 'string' && args.memoryBankId !== '' ? args.memoryBankId : null
          if (bankId === null) {
            const banks = await deps.memory.listBanks()
            const teamBanks = banks?.ok
              ? banks.value.filter((bank) => bank.scope === 'team' && bank.teamId === actor.teamId && bank.archivedAt === undefined)
              : []
            if (teamBanks.length > 0) {
              bankId = teamBanks[0].id
            } else {
              const opened = await deps.memory.openBank({
                id: deps.ids.next('bank'),
                scope: 'team',
                teamId: actor.teamId,
                ownerId: actor.teamId,
                writers: [],
                actor,
              })
              bankId = opened.ok ? opened.value.id : null
            }
          }
          if (bankId === null) return { ok: true, message: '任务已完成（经验未保存：没有可用的记忆库）' }

          const written = await deps.memory.writeEntry({
            id: deps.ids.next('entry'),
            bankId,
            body: lesson,
            source: args.taskId,
            actor,
          })
          return written.ok
            ? { ok: true, lessonEntryId: written.value?.id ?? null, message: `任务已完成；经验已记入 ${bankId}` }
            : { ok: true, message: `任务已完成（经验未保存：${written.error.message}）` }
        } catch (cause) {
          return { ok: true, message: `任务已完成（经验未保存：${cause instanceof Error ? cause.message : String(cause)}）` }
        }
      },
    }),

    build({
      name: 'myteam_interrupt',
      description:
        'Stop a member agent that is running right now. Use it when the member is stuck, went out of scope, ' +
        'or the captain decided to cancel its current turn; the reason is recorded for audit.',
      parameters: {
        type: 'object',
        properties: {
          sessionId: { type: 'string', description: 'the member session id (member.sessionRef.id)' },
          reason: { type: 'string', description: 'why the member is being stopped' },
        },
        required: ['sessionId', 'reason'],
      },
      async run(args) {
        if (!deps.agents || typeof deps.agents.interrupt !== 'function') {
          return { ok: false, code: 'INTERNAL', message: 'Agents.interrupt is not wired, so the member was not stopped' }
        }
        const result = await deps.agents.interrupt({ host: 'dsh', id: args.sessionId }, args.reason)
        if (!result.ok) return { ok: false, code: result.error.code, message: result.error.message }
        return { ok: true, message: `已打断成员会话 ${args.sessionId}（${args.reason}）` }
      },
    })
  ]
}

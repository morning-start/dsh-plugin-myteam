/**
 * 测试用的事件构造器。
 *
 * 单独放一个文件，是因为 batch 3 之后每个用例都要"先折出一个投影再调用例"。
 * 之前每个测试文件各写一份 `ev()`，写法还不一样（有的自己推进时钟）——
 * 结果有一份用例因为求值顺序把 `task.assigned` 排到了 `task.created` 前面，
 * 排查花了很久。`at` 现在是显式参数，不许隐式推进。
 */

/** 队长 actor。`generation` 显式给，测试里要验 CP2 时用得上。 */
export const captainActor = (teamId = 'core', generation = 1) => ({
  kind: 'captain',
  teamId,
  session: { host: 'dsh', id: 's-cap' },
  generation,
})

/** 成员 actor。 */
export const memberActor = (memberId = 'm1', teamId = 'core') => ({
  kind: 'member',
  teamId,
  memberId,
  session: { host: 'dsh', id: `s-${memberId}` },
})

/** 人类 actor（`human` 只出现在需要人批准的事件上）。 */
export const humanActor = (userId = 'u1') => ({ kind: 'human', userId })

/**
 * 造一条事件。`at` 必须显式传——事件顺序由 `orderKey` 的第一段决定，
 * 隐式推进的时钟会让"数组字面量的求值顺序"变成排序依据。
 *
 * @param {{ type: string, kind: string, id: string, revision: number, payload?: unknown, actor?: any, at: number }} spec
 */
export function makeEvent({ type, kind, id, revision, payload = null, actor = captainActor(), at }) {
  return {
    key: `${kind}__${id}__${revision}`,
    type,
    actor,
    at,
    entity: { kind, id },
    revision,
    payload,
    schemaVersion: 1,
  }
}

/** 建队的标准事件。 */
export function teamCreated(id = 'core', at = 100, name = '核心队', options = {}) {
  return makeEvent({
    type: 'team.created',
    kind: 'team',
    id,
    revision: 1,
    at,
    payload: {
      name,
      goal: '把东西做出来',
      captainSession: { host: 'dsh', id: 's-cap' },
      ...(options.concurrency === undefined ? {} : { concurrency: options.concurrency }),
    },
  })
}

/**
 * 聘任的标准事件。
 * @param {{ id?: string, at?: number, teamId?: string, roleId?: string, writeSet?: { patterns: string[], hash?: string }, parentId?: string, sessionRef?: unknown }} [spec]
 */
export function memberAppointed(spec = {}) {
  const id = spec.id ?? 'm1'
  return makeEvent({
    type: spec.parentId === undefined ? 'member.appointed' : 'member.cloned',
    kind: 'member',
    id,
    revision: 1,
    at: spec.at ?? 110,
    payload: {
      teamId: spec.teamId ?? 'core',
      roleId: spec.roleId ?? 'code-front',
      roleHash: 'sha256:aaaa',
      instanceName: `前端-${id}`,
      writeSet: spec.writeSet ?? { patterns: ['src/web/**'], hash: 'h1' },
      // 批 7 之前默认没有会话；要测 F10 的会话前置时显式给一个
      sessionRef: spec.sessionRef ?? null,
      ...(spec.parentId === undefined ? {} : { parentId: spec.parentId }),
    },
  })
}
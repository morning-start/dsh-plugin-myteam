/**
 * 面板的纯格式化函数：不碰 DOM、不碰宿主，输入什么返回什么。
 *
 * 从 `client.js` 原样搬出（行为必须逐字一致）：短 id、时间、状态点、状态中文。
 * 生成物里这些函数被拼进同一个 factory，模块本身可直接在 Node 里测。
 */

/** 任务 / 成员短号：最后 6 个字符；空与非字符串给 `—`。 */
export const shortId = (id) => (typeof id === 'string' && id !== '' ? id.slice(-6) : '—')

/** 毫秒时间戳 → 本地时间串；非数字给 `—`。 */
export const timeOf = (ms) => {
  if (!Number.isFinite(ms)) return '—'
  try {
    return new Date(ms).toLocaleString()
  } catch {
    return '—'
  }
}

/** 状态点的 class 名：运行 / 等待裁决 / 失败各一种颜色。 */
export const statusDot = (status) => {
  if (status === 'active' || status === 'running') return 'mt-dot run'
  if (status === 'blocked' || status === 'gate') return 'mt-dot gate'
  if (status === 'cancelled' || status === 'failed') return 'mt-dot fail'
  return 'mt-dot'
}

/** 实体状态的中文（成员 / 团队 / 任务共用）。 */
export const STATUS_ZH = {
  active: '在册',
  running: '进行中',
  planned: '待开工',
  blocked: '等依赖',
  gate: '待裁决',
  done: '已完成',
  cancelled: '已取消',
  released: '已释放',
  archived: '已归档',
  dissolved: '已解散',
  paused: '已暂停',
}

/** Run 状态的中文。 */
export const RUN_STATUS_ZH = {
  planned: '计划中',
  running: '进行中',
  completed: '已完成',
  cancelled: '已取消',
}

/** 知识条目状态的中文。 */
export const KNOWLEDGE_STATUS_ZH = {
  proposed: '待采纳',
  adopted: '已采纳',
  rejected: '已拒绝',
  superseded: '已被取代',
}
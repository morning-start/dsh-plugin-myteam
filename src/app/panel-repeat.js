/**
 * 同一个会话连续读快照时，记住"这份 stamp 已经看过几次"。
 *
 * 为什么需要：真机出现过模型把 `myteam_panel {"op":"snapshot"}` 连调十几次、参数完全一样、
 * 返回也完全一样（空项目 rev 0）。它不是坏了，是在"等数据出现"——而反复读不会让数据出现。
 * 这里只做一件小事：把"第几次相同"算出来，让调用方能在返回里加一句"别读了，去做事"。
 *
 * 状态按会话 id 分开，且只保留最后一次 stamp（不涨内存）。
 */

/** @returns {(sessionId: string | null, stamp: string | null) => number} */
export function createRepeatTracker() {
  /** @type {Map<string, { stamp: string | null, count: number }>} */
  const seen = new Map()
  return function track(sessionId, stamp) {
    const key = typeof sessionId === 'string' && sessionId !== '' ? sessionId : '(no-session)'
    const previous = seen.get(key)
    const count = previous && previous.stamp === stamp ? previous.count + 1 : 1
    seen.set(key, { stamp: stamp ?? null, count })
    return count
  }
}

/**
 * 给"重复读"的返回加一条可执行提示；只在前 2 次之后加，避免正常的两三次调用被啰嗦。
 * @param {number} count
 */
export function repeatNote(count) {
  if (count < 3) return null
  return {
    count,
    note:
      `同一份快照你已经读了 ${count} 次（stamp 没变）。重复读不会让数据出现：` +
      '空项目请先 myteam_init / myteam_create_team 建队、myteam_appoint 聘人、myteam_task_create 建任务，' +
      '再用 myteam_panel 确认结果。',
  }
}
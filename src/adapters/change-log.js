/**
 * `ChangeLog` 端口的真实适配器（P7）。
 *
 * ## 宿主没有"区间查询"，只有"某个 seq 的摘要"
 *
 * 实测（08 §4.3）：`workspaceChanges.summary(sessionId, seq)` 一次只回答**一个 seq**，
 * 没改文件的 seq 返回 `undefined`。所以 `changedFiles(session, from, to)` 只能
 * **逐 seq 问一遍再求并集**：代价是 O(区间长度) 次调用。
 *
 * 为什么不用"只问最后一个 seq"这种省事的做法：那会漏掉区间里其它 seq 的改动，
 * 而漏掉的正是越界写入——**这个端口唯一存在意义就是抓住它**。
 *
 * ## 区间大小要设上限，而且超了要**报错**
 *
 * 逐 seq 循环意味着一个算错的区间（比如 `to - from` 是两万）会把主线程卡住。
 * 这里设 `MAX_SCAN`，超了**抛错**而不是悄悄截断：截断会让"查了 5000 个 seq"看起来像
 * "整段都查过了"，越界写入从缝里溜走。抛错会被用例层接成 `STORE_READ_FAILED`，人能看到。
 */

/** 一次区间最多扫多少个 seq。正常 attempt 是几十个（实测一轮对话 37）。 */
export const MAX_SCAN = 5000

/**
 * @param {{ service: { summary: (sessionId: string, seq: number) => Promise<any> } }} deps
 */
export function createChangeLog(deps) {
  const { service } = deps

  return {
    /**
     * @param {import('../../src/kernel/types.js').SessionRef} session
     * @param {number} fromSeq
     * @param {number} toSeq
     * @returns {Promise<readonly string[]>}
     */
    async changedFiles(session, fromSeq, toSeq) {
      const id = typeof session === 'string' ? session : /** @type {any} */ (session)?.id
      if (typeof id !== 'string') {
        throw new Error('changedFiles needs a session with an id; got ' + String(session))
      }
      if (!Number.isInteger(fromSeq) || !Number.isInteger(toSeq) || fromSeq < 0 || toSeq < 0) {
        // T9 的区间必须是一个明确的闭区间；换成"整段历史"会误报
        throw new Error(`changedFiles needs integer seqs, got [${String(fromSeq)}, ${String(toSeq)}]`)
      }
      if (toSeq < fromSeq) return []
      if (toSeq - fromSeq + 1 > MAX_SCAN) {
        throw new Error(
          `refusing to scan ${toSeq - fromSeq + 1} seqs (limit ${MAX_SCAN}); ` +
            'a truncated scan would report "all clear" for changes it never looked at',
        )
      }

      const paths = new Set()
      for (let seq = fromSeq; seq <= toSeq; seq += 1) {
        const summary = await service.summary(id, seq)
        // 没有变更的 seq 返回 undefined —— "没有"与"没查"必须能分开
        if (!summary || !Array.isArray(summary.files)) continue
        for (const file of summary.files) {
          const path = file?.path
          if (typeof path === 'string' && path !== '') paths.add(path)
        }
      }
      // 排序让输出稳定：同一批变更两次核对必须给同样的数组，否则测试和日志都在漂
      return [...paths].sort()
    },
  }
}
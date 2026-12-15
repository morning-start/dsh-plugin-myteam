/**
 * 生命周期计数（`docs/architecture/10-生命周期.md` §4 P3）。
 *
 * 为什么需要：排查"为什么没初始化 / 为什么面板不认"时，过去靠猜。把 L0/L1/L2/S0/S1 各发生了几次
 * 直接暴露在面板快照里，第一眼就能看出是"没进 S0"还是"进了但 L2 失败"。
 *
 * 只做计数：不写事件、不写日志文件、不影响任何判定。
 */

const STAGES = ['L0', 'L1', 'L2', 'S0', 'S1']

export function createLifecycleCounters() {
  /** @type {Record<string, number>} */
  const hits = Object.fromEntries(STAGES.map((stage) => [stage, 0]))

  return {
    /** @param {'L0'|'L1'|'L2'|'S0'|'S1'} stage */
    hit(stage) {
      if (stage in hits) hits[stage] += 1
    },
    /** @returns {Record<string, number>} */
    snapshot() {
      return { ...hits }
    },
  }
}

export { STAGES }
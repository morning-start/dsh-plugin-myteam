/**
 * 导航与看板列的常量：顺序就是界面顺序，改顺序等于改界面。
 */

/** 左侧导航（10 项）。`id` 是页标识，`icon` 是 24×24 的 path。 */
export const NAV = [
  { id: 'overview', label: '概览', icon: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z' },
  { id: 'approval', label: '待确认', icon: 'M12 3l9 16H3zM12 9v4M12 16v.5' },
  { id: 'tasks', label: '任务', icon: 'M3 4h5v16H3zM10 4h5v11h-5zM17 4h4v7h-4z' },
  { id: 'team', label: '团队', icon: 'M9 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3 20a6 6 0 0 1 12 0M16 5.5a3 3 0 0 1 0 5M17 14a6 6 0 0 1 4 6' },
  { id: 'runs', label: '运行', icon: 'M4 7h12a3 3 0 0 1 3 3v7M7 4l-3 3 3 3M20 17l-3 3-3-3' },
  { id: 'knowledge', label: '知识', icon: 'M5 4h10l4 4v12H5zM15 4v4h4M8 12h8M8 16h6' },
  { id: 'memory', label: '记忆', icon: 'M12 3a7 7 0 0 0-7 7c0 3 2 5 4 6v3h6v-3c2-1 4-3 4-6a7 7 0 0 0-7-7z' },
  { id: 'defs', label: '定义', icon: 'M4 5h16M4 12h10M4 19h7' },
  { id: 'settings', label: '设置', icon: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM4 12h2M18 12h2M12 4v2M12 18v2' },
  { id: 'audit', label: '审计', icon: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2' },
]

/** 看板的六列：`[列 id, 中文名]`，顺序即从左到右。 */
export const BUCKETS = [
  ['ready', '可开工'],
  ['blocked', '等依赖'],
  ['running', '进行中'],
  ['gate', '待裁决'],
  ['done', '已完成'],
  ['cancelled', '已取消'],
]
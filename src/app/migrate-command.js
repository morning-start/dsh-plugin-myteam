import { CURRENT_EVENT_SCHEMA, upcastEvent } from '../domain/upcast.js'

/**
 * `/myteam_migrate` —— 迁移检查（提案 M1 的只读一半，见 docs/contracts/04）。
 *
 * **这台构建只做 dry-run**：`dryRun:false` 会被明确拒绝，并说清为什么——
 * 迁移 = 改写历史文件，必须同时有「注册过的升级步骤」和「先备份」两件事。
 * 现在 `UPCASTS` 是空的、`CURRENT_EVENT_SCHEMA` 还是 1，所以本来就没有可迁移的内容；
 * 与其写一段没有测试数据能覆盖的改写代码，不如让它诚实地拒绝。
 *
 * @param {{ runtime: { recentEvents: (limit?: number) => Promise<any[]> } }} deps
 * @returns {(rawInput: unknown) => Promise<{ kind: 'success', text: string } | { kind: 'error', text: string }>}
 */
export function createMigrateCommand(deps) {
  return async function handleMigrate(rawInput) {
    const raw = typeof rawInput === 'string' ? rawInput.trim() : ''
    let request = {}
    if (raw !== '') {
      try {
        request = JSON.parse(raw)
      } catch {
        return { kind: 'error', text: '参数必须是 JSON 对象，例如：{"dryRun":true}（不带参数也等于 dry-run）' }
      }
    }
    if (request === null || typeof request !== 'object' || Array.isArray(request)) {
      return { kind: 'error', text: '参数必须是一个 JSON 对象' }
    }
    const dryRun = request.dryRun !== false

    let events
    try {
      const scanned = await deps.runtime.rawEvents(100000)
      if (!scanned.ok) {
        return { kind: 'error', text: '读事件失败：' + scanned.error.message }
      }
      events = scanned.value ?? []
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause)
      return { kind: 'error', text: '读事件失败：' + message }
    }
    const byVersion = new Map()
    const broken = []
    for (const event of events) {
      const version = typeof event?.schemaVersion === 'number' ? event.schemaVersion : '（缺失）'
      byVersion.set(version, (byVersion.get(version) ?? 0) + 1)
      const result = upcastEvent(event)
      if (!result.ok) broken.push({ key: event?.key, reason: result.error?.message })
    }

    const summary = [...byVersion.entries()]
      .sort((a, b) => String(a[0]).localeCompare(String(b[0])))
      .map(([version, count]) => `v${version}: ${count} 条`)
      .join('，')

    const lines = [
      `事件总数 ${events.length} 条（${summary || '没有事件'}）；当前构建理解 schemaVersion ${CURRENT_EVENT_SCHEMA}。`,
    ]

    if (broken.length > 0) {
      lines.push(`有 ${broken.length} 条读不出来（升级路径缺失或版本超前），例如：${broken[0].key} — ${broken[0].reason}`)
    }

    if (!dryRun) {
      if (broken.length > 0) {
        return {
          kind: 'error',
          text: `${lines.join('\n')}\n拒绝改写历史：有读不出来的事件时迁移只会把问题写死。先修数据，再迁移。`,
        }
      }
      return {
        kind: 'error',
        text:
          `${lines.join('\n')}\n` +
          '拒绝改写历史：这个构建没有注册任何升级步骤（UPCASTS 为空），而且没有做备份。\n' +
          '迁移必须满足两件事：① 有从旧版本到新版本的升级函数；② 先把事件目录整体备份。两件都没有，就不动手。',
      }
    }

    lines.push(
      broken.length === 0 && events.every((event) => event.schemaVersion === CURRENT_EVENT_SCHEMA)
        ? '结论：没有需要迁移的内容（全部在 v' + CURRENT_EVENT_SCHEMA + '）。'
        : '结论：存在需要升级的事件，但本构建没有注册升级步骤，不能迁移；装一个带升级步骤的版本再来。',
    )
    return { kind: 'success', text: lines.join('\n') }
  }
}
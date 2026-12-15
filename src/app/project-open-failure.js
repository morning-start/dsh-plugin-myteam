/**
 * L1 "项目打不开"的分类（`docs/architecture/10-生命周期.md` §4 的后续项）。
 *
 * 目的不是"更好地报错"，而是**给出下一步**：同样是 rt.ensure 失败，
 * 坏事件要人去修那条文件，权限要去改目录，磁盘要去清空间——三件事完全不一样。
 *
 * 纯函数：只看 `{ code, message }`，不做 IO、不猜实现细节。
 * 未知的错误保持 unknown，不硬塞归类（"不猜"是这套设计的第一条）。
 */

const DATA_PATTERNS = [/STORE_READ_FAILED/i, /UNKNOWN_EVENT/i, /INVALID_PAYLOAD/i, /envelope/i, /fold/i]
const ACCESS_PATTERNS = [/EACCES/i, /EPERM/i, /EROFS/i, /permission denied/i, /access is denied/i]
const DISK_PATTERNS = [/ENOSPC/i, /EDQUOT/i, /EIO/i, /no space/i, /disk/i]

const matches = (patterns, text) => patterns.some((pattern) => pattern.test(text))

/**
 * @param {{ code?: string, message?: string } | null | undefined} error
 * @returns {{ kind: 'data' | 'access' | 'disk' | 'unknown', code: string, message: string, headline: string, next: string }}
 */
export function classifyOpenFailure(error) {
  const code = typeof error?.code === 'string' && error.code !== '' ? error.code : 'UNKNOWN'
  const message = typeof error?.message === 'string' ? error.message : String(error ?? '')
  const haystack = `${code} ${message}`

  // 码优先：坏事件信封的码是最可靠的信号
  if (matches(DATA_PATTERNS, code)) {
    return {
      kind: 'data',
      code,
      message,
      headline: '项目事件日志里有读不出来的记录',
      next: '先修数据（C29）：找到那条事件文件、移走或修正它，再重试；**不要**删掉整个 .myteam。',
    }
  }
  if (matches(ACCESS_PATTERNS, code)) {
    return {
      kind: 'access',
      code,
      message,
      headline: '没有权限打开 <root>/.myteam',
      next: '检查目录与文件的读写权限（或它是否被别的进程独占），修好后重试。',
    }
  }
  if (matches(DISK_PATTERNS, code)) {
    return {
      kind: 'disk',
      code,
      message,
      headline: '磁盘问题，项目打不开',
      next: '检查磁盘空间 / 卷状态；空出来之后重试，别急着删数据。',
    }
  }
  // 码没命中时再看消息（有的实现只把原因写在 message 里）
  if (matches(DATA_PATTERNS, message)) {
    return {
      kind: 'data',
      code,
      message,
      headline: '项目事件日志里有读不出来的记录',
      next: '先修数据（C29）：找到那条事件文件、移走或修正它，再重试；**不要**删掉整个 .myteam。',
    }
  }
  if (matches(ACCESS_PATTERNS, message)) {
    return {
      kind: 'access',
      code,
      message,
      headline: '没有权限打开 <root>/.myteam',
      next: '检查目录与文件的读写权限（或它是否被别的进程独占），修好后重试。',
    }
  }
  if (matches(DISK_PATTERNS, message)) {
    return {
      kind: 'disk',
      code,
      message,
      headline: '磁盘问题，项目打不开',
      next: '检查磁盘空间 / 卷状态；空出来之后重试，别急着删数据。',
    }
  }

  return {
    kind: 'unknown',
    code,
    message,
    headline: '项目打不开',
    next: '看错误码与原文；必要时先备份 .myteam，再决定是修数据还是重建。',
  }
}
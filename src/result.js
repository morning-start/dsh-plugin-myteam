/**
 * 结果类型 —— 全项目**唯一**的成功/失败构造点（C13 / contracts/02 §0）。
 *
 * 为什么单独一个文件：域（纯函数）与端口（适配器契约）都要用它，
 * 而域不该 import 端口。放这里，两层都依赖它，它不依赖任何东西。
 *
 * 形状是**嵌套**的：`{ ok: false, error: { code, message, retryable } }`。
 * 曾经在 ports.js 里写成扁平的 `{ ok: false, code }`，与 C13、contracts/02
 * 两种说法打架；写用例时才撞出来。所以这里附带一条纪律：
 *
 *   **不许在别处手拼这个对象。** 少一个字段就少一条纪律。
 */

/**
 * @typedef {{ code: string, message: string, retryable: boolean }} PortError
 * @typedef {{ ok: true, value: T } | { ok: false, error: PortError }} Result
 * @template T
 */

/**
 * @template T
 * @param {T} value
 * @returns {{ ok: true, value: T }}
 */
export function ok(value) {
  return { ok: true, value }
}

/**
 * @param {string} code        contracts/02 里的错误码，不许现场 invent
 * @param {string} message     必须包含**下一步**，不能只说"不能这么做"
 * @param {boolean} [retryable] 同一次调用再试一次可能成功
 * @returns {{ ok: false, error: PortError }}
 */
export function fail(code, message, retryable = false) {
  return { ok: false, error: { code, message, retryable } }
}

/**
 * 把业务结果翻成端口结果之外的"错误码读取"。别处要拿码时用它，
 * 不要写 `result.code`（那是错的形状 —— 正是这个错曾经发生过）。
 * @param {{ ok: boolean } & Record<string, unknown>} result
 * @returns {string | null}
 */
export function errorCodeOf(result) {
  if (result.ok) return null
  const error = /** @type {{ code?: string }} */ (/** @type {Record<string, unknown>} */ (result).error)
  return error?.code ?? null
}
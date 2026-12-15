/**
 * `/myteam_project_init` —— **人类**手动初始化当前项目（写 `<root>/.myteam/project.json`）。
 *
 * ## 为什么需要这条命令
 *
 * 自动初始化只在**会话创建那一刻**发生（`agent/created` → `project-bootstrap`），而且要求
 * 会话头预设是 `myteam`。真机踩到过的两种"没初始化"：
 * - 会话其实不是 myteam 预设（会话头是 `standard`，哪怕列表投影写着 myteam）；
 * - 会话是 myteam，但创建时拿不到工作目录 / 定义存储，初始化被跳过。
 * 这两种情况下，面板只会显示"项目未初始化，让队长调用 myteam_init"——而队长是模型，
 * 它可能不在、也可能不调。项目定义属于**人的资产**，所以给一条人能直接按的入口。
 *
 * ## 与 `myteam_init` 的关系
 *
 * 同一个写入路径（`createProjectBootstrap` 的 `openProject`），只是把预设判断换成"人明确要求"。
 * 仍然是**幂等**的：已有 `project.json` 就报 ALREADY_INITIALIZED，一个字节都不覆盖。
 *
 * ## 不做什么
 *
 * 不改 zones 语义、不写事件、不建队——只把项目定义文件创建出来。
 */

const SAMPLE = '/myteam_project_init'

/** @param {unknown} rawInput */
function parseInput(rawInput) {
  const raw = typeof rawInput === 'string' ? rawInput.trim() : ''
  if (raw === '') return { ok: true }
  let value
  try {
    value = JSON.parse(raw)
  } catch {
    return { ok: false, reply: { kind: 'error', text: `参数要么省略，要么是 JSON 对象，例如：${SAMPLE}` } }
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return { ok: false, reply: { kind: 'error', text: `参数是一个 JSON 对象（或用空参数），例如：${SAMPLE}` } }
  }
  return { ok: true }
}

/** 把 bootstrap 的 reason 翻译成"人看得懂 + 知道下一步干什么"的话。 */
function explain(reason) {
  if (typeof reason !== 'string') return '未知原因'
  if (reason === 'NO_WORKSPACE') return '这个会话没有工作目录'
  if (reason === 'NO_DEFINITIONS') return '读不到项目定义存储'
  if (reason === 'NOT_MYTEAM') return '这个会话不是 MyTeam 预设（这里不该出现：命令已绕过预设判断，说明接线变了）'
  if (reason.startsWith('INIT_FAILED:')) return `写入失败（${reason.slice('INIT_FAILED:'.length)}）`
  if (reason === 'READ_FAILED') return '读取 project.json 失败（不是"不存在"，是读不了）'
  return reason
}

/**
 * @param {{
 *   rootOf: (sessionId: string) => Promise<string | null> | string | null,
 *   init: (sessionId: string) => Promise<{ created: boolean, reason?: string, projectId?: string | null }>,
 * }} deps
 */
export function createProjectInitCommand(deps) {
  return async function handleProjectInit(sessionId, rawInput) {
    const parsed = parseInput(rawInput)
    if (!parsed.ok) return parsed.reply

    if (typeof sessionId !== 'string' || sessionId === '') {
      return { kind: 'error', text: '拿不到会话 id：这条命令要在某个会话里执行（面板的话请从会话页签打开）' }
    }
    const root = await deps.rootOf(sessionId)
    if (typeof root !== 'string' || root === '') {
      return { kind: 'error', text: '这个会话没有工作目录，所以没有"当前项目"可以初始化' }
    }

    const result = await deps.init(sessionId)
    if (!result || typeof result !== 'object') {
      return { kind: 'error', text: `没有初始化：初始化器没有返回结果（工作区 ${root}）` }
    }
    if (result.created) {
      return {
        kind: 'success',
        text: `已初始化项目：${root}\\.myteam\\project.json（projectId: ${result.projectId ?? '—'}）。现在打开「团队视图」就能建队了。`,
      }
    }
    if (result.reason === 'ALREADY_INITIALIZED') {
      return {
        kind: 'success',
        text: `项目已经初始化过（projectId: ${result.projectId ?? '—'}），没有覆盖任何文件。如果面板还是空的，点一下「刷新」。`,
      }
    }
    return {
      kind: 'error',
      text: `没有初始化项目（工作区 ${root}）：${explain(result.reason)}。检查 <工作区>\\.myteam\\ 是否可写、事件日志是否可读。`,
    }
  }
}
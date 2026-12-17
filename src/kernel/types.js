/**
 * 领域类型 —— 不依赖宿主、不依赖存储、不 import 任何东西。
 *
 * 这里的每个形状都能指到 04 模型里的一个定义；没有模型的字段不许出现在代码里。
 * 类型用 JSDoc 表达：运行时零依赖、无需构建，编辑器照样有提示。
 */

/**
 * 会话引用：领域自己的类型，不是 DSH 的 SessionId（06 B1）。
 * @typedef {object} SessionRef
 * @property {string} host            'dsh'；为第二宿主留位
 * @property {string} id
 * @property {number} [generation]    成员会话换绑用
 */

/**
 * 主体：只由 Identity 端口解析产生，工具参数不能直接构造（C6）。
 * @typedef {{ kind: 'human', userId: string }} HumanActor
 * @typedef {{ kind: 'captain', teamId: string | null, session: SessionRef, generation: number }} CaptainActor
 * @typedef {{ kind: 'member', teamId: string, memberId: string, session: SessionRef }} MemberActor
 * @typedef {HumanActor | CaptainActor | MemberActor} ActorRef
 */

/**
 * 实体种类 —— 事件 key 的第一段（contracts/01 §0）。
 * id 必须匹配 /^[a-z0-9]+(-[a-z0-9]+)*$/，因为宿主的 per-record key
 * 只接受 [a-zA-Z0-9_-]（探针实测，08 F1）。
 * @typedef {'team' | 'captain' | 'member' | 'task' | 'command' | 'evidence' | 'run' | 'knowledge' | 'message'} EntityKind
 */
export const ENTITY_KINDS = Object.freeze([
  'team',
  'captain',
  'member',
  'task',
  'command',
  'evidence',
  'run',
  'knowledge',
  'message',
])

/**
 * 事件信封（04 §3.8）。key = `${entity.kind}__${entity.id}__${revision}`。
 * @typedef {object} EventRecord
 * @property {string} key                 幂等键，也是存储 key
 * @property {string} type                形如 'task.assigned'
 * @property {ActorRef} actor
 * @property {number} at
 * @property {{ kind: EntityKind, id: string }} entity
 * @property {number} revision            同实体严格连续
 * @property {unknown} payload
 * @property {number} schemaVersion
 */

/**
 * 实体 id 的字符集（存储层契约，不是风格偏好）。
 * @type {RegExp}
 */
export const ID_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/

/** @param {string} id */
export function isValidId(id) {
  return typeof id === 'string' && ID_PATTERN.test(id)
}

/**
 * 事件 key 组装（唯一实现，别处不许拼字符串）。
 * @param {EntityKind} kind
 * @param {string} id
 * @param {number} revision
 * @returns {string}
 */
export function eventKey(kind, id, revision) {
  if (!ENTITY_KINDS.includes(kind)) throw new Error(`unknown entity kind: ${kind}`)
  if (!isValidId(id)) throw new Error(`id is not path-safe: ${id}`)
  if (!Number.isInteger(revision) || revision < 1) throw new Error(`revision must be >= 1: ${revision}`)
  return `${kind}__${id}__${revision}`
}
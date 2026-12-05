/**
 * 工具层共用的小件：成功 / 失败的文本块与角色解析。
 * 每个领域的工具都从这里拿，不各自复制一份——共享执行规则只有一份。
 */

/** 文本块，`render` 用它把结果变成模型看得见的东西 */
export const text = (value) => [{ type: 'text', text: value }]

/**
 * 统一的失败出口：**不抛**，返回一个带码的值。
 * @param {string} code @param {string} message
 */
export const failure = (code, message) => ({ ok: false, code, message })

/**
 * 角色定义按 TM1 解析：项目库优先，项目里没有就回退到全局库（内置角色在那里）。
 * 返回 repository.read 的形状；没有角色库时返回 null。失败**不在这里吞**，交回调用方决定。
 * @param {{ runtime: { rolesFor: (root: string) => any }, globalRoles?: () => any }} deps
 * @param {string | null} root
 * @param {string} roleId
 */
export async function loadRole(deps, root, roleId) {
  const roles = deps.runtime.rolesFor(root)
  let loaded = roles ? await roles.read(roleId) : null
  if (loaded && !loaded.ok && loaded.error?.code === 'NOT_FOUND' && deps.globalRoles) {
    const globalRoles = deps.globalRoles()
    if (globalRoles) loaded = await globalRoles.read(roleId)
  }
  return loaded
}

/**
 * 把角色定义压成 spawn / 聘任要的形状（只带注入需要的三样）。
 * @param {any} loaded `loadRole` 的返回，或 null
 */
export function roleForSpawn(loaded) {
  return loaded?.ok
    ? {
        id: loaded.value.id,
        profile: loaded.value.profile,
        toolPolicy: loaded.value.capability?.toolPolicy ?? { allow: [], deny: [] },
      }
    : null
}

/**
 * @param {{ runtime: { refresh: () => Promise<any>, projection: any },
 *           member: { report: Function, recordEvidence: Function },
 *           knowledge: { proposeKnowledge: Function },
 *           teams?: { cloneSelf: Function },
 *           agents?: { spawn: Function, release?: Function },
 *           ids?: { next: (kind: string) => string },
 *           rootOf?: (sessionId: string) => Promise<string | null>,
 *           globalRoles?: () => any }} deps
 */

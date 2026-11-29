/**
 * 目录布局（01 §3.3）—— 全项目只有这里知道"文件放在哪"。
 *
 * 分开写的原因：布局是**契约**，而契约散落在五六个模块里拼字符串，就一定漂移。
 * 运行态不在这里：事件落在宿主的域里（D17），项目目录只放定义。
 */

import { isValidId } from './types.js'

/** 项目内的插件目录。 */
export const MYTEAM_DIR = '.dsh-myteam'

/** 定义子目录（项目与全局同名）。 */
export const ROLES_DIR = 'roles'
export const TEAMS_DIR = 'teams'
export const WORKFLOWS_DIR = 'workflows'

/** 只在本项目里有意义的两个目录。 */
export const EXPORT_DIR = 'export'
export const SCRATCH_DIR = 'scratch'

/**
 * 拼一个定义文件路径。
 *
 * id 先过 kebab-case 校验——不校验就等于允许 `../` 逃逸到项目外，
 * 而 `DefinitionStore` 只保证"原子写"，不保证"不写到别处"。
 *
 * @param {string} dir
 * @param {string} id
 * @returns {string}
 */
export function definitionPath(dir, id) {
  if (!isValidId(id)) throw new Error(`definition id must be kebab-case, got ${id}`)
  return `${dir}/${id}.json`
}
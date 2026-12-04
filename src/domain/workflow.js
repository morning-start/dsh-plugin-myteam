/**
 * 工作流（WorkflowDefinition）的纯规则 —— 契约 06 §四。
 *
 * 工作流说"活怎么走"：目标、完成条件、门禁链、若干 TaskTemplate 及其依赖。
 * 定义**不含真实任务**；实例化之后才在项目里生成 Run 与任务。
 *
 * `deps` 的校验复用 `domain/dag.js`——两套防环迟早分叉。
 */

import { createHash } from 'node:crypto'

import { fail } from '../kernel/result.js'
import { validateDependencies } from './dag.js'
import { GATE_IDS, validateMeta } from './blueprint.js'

export const WORKFLOW_ORIGINS = Object.freeze(['user', 'plugin'])

const ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const KEY_PATTERN = /^T[0-9]+$/
const HASH_PATTERN = /^sha256:[0-9a-f]{64}$/

/** @param {unknown} value */
function isObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical)
  if (isObject(value)) {
    /** @type {Record<string, unknown>} */
    const out = {}
    for (const key of Object.keys(/** @type {any} */ (value)).sort()) {
      out[key] = canonical(/** @type {any} */ (value)[key])
    }
    return out
  }
  return value
}

/**
 * 工作流的内容 hash：不含 id / meta / 时间戳。
 * @param {any} workflow
 */
export function workflowHashOf(workflow) {
  const text = JSON.stringify(
    canonical({
      goal: workflow?.goal ?? null,
      completionCondition: workflow?.completionCondition ?? null,
      gates: workflow?.gates ?? null,
      taskTemplates: workflow?.taskTemplates ?? null,
    }),
  )
  return `sha256:${createHash('sha256').update(text, 'utf8').digest('hex')}`
}

/**
 * @param {unknown} value
 * @returns {{ ok: true } | { ok: false, error: { code: string, message: string, retryable: boolean } }}
 */
export function validateWorkflow(value) {
  if (!isObject(value)) return fail('INVALID_PAYLOAD', 'a workflow definition must be a JSON object')
  const workflow = /** @type {Record<string, any>} */ (value)

  if (typeof workflow.id !== 'string' || !ID_PATTERN.test(workflow.id)) {
    return fail('INVALID_PAYLOAD', `workflow id must be kebab-case ([a-z0-9-]), got ${String(workflow.id)}`)
  }
  for (const key of ['name', 'goal', 'completionCondition']) {
    if (typeof workflow[key] !== 'string' || workflow[key].trim() === '') {
      return fail('INVALID_PAYLOAD', `workflow ${key} must be a non-empty string`)
    }
  }
  if (!WORKFLOW_ORIGINS.includes(workflow.origin)) {
    return fail('INVALID_PAYLOAD', `workflow origin must be one of ${WORKFLOW_ORIGINS.join(', ')}`)
  }
  if (!Array.isArray(workflow.gates)) return fail('INVALID_PAYLOAD', 'workflow gates must be an array')
  const gates = new Set()
  for (const gate of workflow.gates) {
    if (!GATE_IDS.includes(gate)) return fail('INVALID_PAYLOAD', `unknown gate "${String(gate)}"`)
    if (gates.has(gate)) return fail('INVALID_PAYLOAD', `gate "${gate}" appears twice in gates`)
    gates.add(gate)
  }

  if (!Array.isArray(workflow.taskTemplates) || workflow.taskTemplates.length === 0) {
    return fail('INVALID_PAYLOAD', 'a workflow needs at least one task template')
  }
  const keys = new Set()
  for (const template of workflow.taskTemplates) {
    if (!isObject(template)) return fail('INVALID_PAYLOAD', 'every task template must be an object')
    if (typeof template.key !== 'string' || !KEY_PATTERN.test(template.key)) {
      return fail('INVALID_PAYLOAD', `template key must look like T1, got ${String(template.key)}`)
    }
    if (keys.has(template.key)) return fail('INVALID_PAYLOAD', `template key "${template.key}" appears twice`)
    keys.add(template.key)

    if (typeof template.title !== 'string' || template.title.trim() === '') {
      return fail('INVALID_PAYLOAD', `template ${template.key} needs a non-empty title`)
    }
    if (typeof template.roleId !== 'string' || !ID_PATTERN.test(template.roleId)) {
      return fail('INVALID_PAYLOAD', `template ${template.key} needs a kebab-case roleId`)
    }
    if (!Number.isInteger(template.count) || template.count < 1 || template.count > 8) {
      return fail('INVALID_PAYLOAD', `template ${template.key} count must be an integer 1-8`)
    }
    if (!Array.isArray(template.deps)) return fail('INVALID_PAYLOAD', `template ${template.key} deps must be an array`)
    if (!Array.isArray(template.gates)) return fail('INVALID_PAYLOAD', `template ${template.key} gates must be an array`)
    for (const gate of template.gates) {
      if (!GATE_IDS.includes(gate)) return fail('INVALID_PAYLOAD', `template ${template.key} has unknown gate "${String(gate)}"`)
    }
    if (!Array.isArray(template.acceptance) || template.acceptance.length === 0) {
      // 没有验收的任务永远不能被完成（与任务契约一致），所以模板必须自带至少一条
      return fail('INVALID_PAYLOAD', `template ${template.key} needs at least one acceptance item`)
    }
    for (const item of template.acceptance) {
      if (typeof item !== 'string' || item.trim() === '') {
        return fail('INVALID_PAYLOAD', `template ${template.key} acceptance items must be non-empty strings`)
      }
    }
  }

  // 依赖：只能引用存在的 key，并且不能成环（复用 dag 的判定）
  const nodes = workflow.taskTemplates.map((template) => ({ id: template.key, deps: template.deps }))
  const dependencies = validateDependencies(nodes)
  if (!dependencies.ok) return fail(dependencies.error.code, dependencies.error.message)

  return validateMeta(workflow.meta, 'workflow')
}
/**
 * 改一份工作流（契约 06 §四）。口径与 `updateBlueprint` 完全一致。
 * @param {any} existing
 * @param {any} draft
 * @param {{ at: number, actor: string, summary: string }} change
 * @returns {{ ok: true, value: any, changed: boolean } | { ok: false, error: any }}
 */
export function updateWorkflow(existing, draft, change) {
  if (typeof change?.summary !== 'string' || change.summary.trim() === '') {
    return fail('INVALID_PAYLOAD', 'every workflow change needs a one-line summary for its history entry')
  }
  /** @type {any} */
  const next = {
    ...existing,
    ...(draft?.name !== undefined ? { name: draft.name } : {}),
    ...(draft?.goal !== undefined ? { goal: draft.goal } : {}),
    ...(draft?.completionCondition !== undefined ? { completionCondition: draft.completionCondition } : {}),
    ...(draft?.gates !== undefined ? { gates: draft.gates } : {}),
    ...(draft?.taskTemplates !== undefined ? { taskTemplates: draft.taskTemplates } : {}),
    meta: { ...existing.meta, history: [...(existing.meta?.history ?? [])] },
  }
  const nextHash = workflowHashOf(next)
  if (nextHash === workflowHashOf(existing)) {
    return { ok: true, value: existing, changed: false }
  }
  next.meta.version = (existing.meta?.version ?? 0) + 1
  next.meta.updatedAt = change.at
  next.meta.contentHash = nextHash
  next.meta.history.push({
    revision: next.meta.version,
    at: change.at,
    actor: change.actor,
    contentHash: nextHash,
    summary: change.summary.trim(),
  })
  const valid = validateWorkflow(next)
  if (!valid.ok) return valid
  return { ok: true, value: next, changed: true }
}

/**
 * 视图测试用的假 `h`：把组件调用变成普通树 `{ type, props, children }`。
 * 不依赖 React，也不依赖 DOM。
 */

export const h = (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat(Infinity) })

export const fakeUseState = (initial) => {
  const value = typeof initial === 'function' ? initial() : initial
  return [value, () => {}]
}

export const textOf = (node) => {
  if (node === null || node === undefined || node === false) return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join(' ')
  return (node.children ?? []).map(textOf).join(' ')
}

export const byClass = (node, className, found = []) => {
  if (!node || typeof node !== 'object') return found
  if (node.props?.className === className) found.push(node)
  for (const child of node.children ?? []) byClass(child, className, found)
  return found
}

export const byTag = (node, tag, found = []) => {
  if (!node || typeof node !== 'object') return found
  if (node.type === tag) found.push(node)
  for (const child of node.children ?? []) byTag(child, tag, found)
  return found
}
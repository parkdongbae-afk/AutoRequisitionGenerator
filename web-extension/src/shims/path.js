// node:path 최소 대체 (rules.js·excel.js가 쓰는 join/dirname/basename만)
const norm = (p) => String(p).replace(/\\/g, '/')

export function join(...parts) {
  return norm(parts.filter(p => p != null && p !== '').join('/')).replace(/\/+/g, '/')
}
export function dirname(p) {
  const n = norm(p)
  const i = n.lastIndexOf('/')
  return i <= 0 ? '/' : n.slice(0, i)
}
export function basename(p, ext) {
  const b = norm(p).split('/').pop()
  return ext && b.endsWith(ext) ? b.slice(0, -ext.length) : b
}
export function extname(p) {
  const b = basename(p)
  const i = b.lastIndexOf('.')
  return i > 0 ? b.slice(i) : ''
}
export const sep = '/'
export default { join, dirname, basename, extname, sep }

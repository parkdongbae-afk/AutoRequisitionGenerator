// 브라우저용 메모리 파일시스템 — app/src/main/lib/{docstore,excel,rules}.js를 수정 없이 재사용하기 위한
// node:fs 대체. 캡처 바이트·엑셀 바이트를 가상 경로에 넣고 원본 함수(loadDocument, appendRows 등)를 그대로 호출한다.
import { Buffer } from 'buffer'

const files = new Map() // path -> Buffer
const dirs = new Set(['/'])

const norm = (p) => String(p).replace(/\\/g, '/').replace(/\/+/g, '/')
const parentOf = (p) => {
  const n = norm(p)
  const i = n.lastIndexOf('/')
  return i <= 0 ? '/' : n.slice(0, i)
}

function toBuffer(data, enc) {
  if (data == null) return Buffer.alloc(0)
  if (Buffer.isBuffer(data)) return data
  if (typeof data === 'string') {
    // SheetJS write_dl은 biff8을 'binary' 문자열로 넘긴다
    if (enc === 'binary' || enc === 'latin1') return Buffer.from(data, 'latin1')
    if (enc === 'base64') return Buffer.from(data, 'base64')
    return Buffer.from(data, 'utf-8')
  }
  if (data instanceof ArrayBuffer) return Buffer.from(new Uint8Array(data))
  if (ArrayBuffer.isView(data)) return Buffer.from(data.buffer, data.byteOffset, data.byteLength)
  if (Array.isArray(data)) return Buffer.from(data)
  return Buffer.from(String(data), 'utf-8')
}

function enoent(p) {
  const e = new Error(`ENOENT: no such file or directory, '${p}'`)
  e.code = 'ENOENT'
  return e
}

export function readFileSync(p, opts) {
  const n = norm(p)
  if (!files.has(n)) throw enoent(n)
  const buf = files.get(n)
  const enc = typeof opts === 'string' ? opts : opts && opts.encoding
  if (enc) return buf.toString(enc === 'utf8' ? 'utf-8' : enc)
  return buf
}

export function writeFileSync(p, data, opts) {
  const n = norm(p)
  const enc = typeof opts === 'string' ? opts : opts && opts.encoding
  mkdirSync(parentOf(n), { recursive: true })
  files.set(n, toBuffer(data, enc))
}

export function existsSync(p) {
  const n = norm(p)
  return files.has(n) || dirs.has(n)
}

export function mkdirSync(p, _opts) {
  let n = norm(p)
  while (n && n !== '/' && !dirs.has(n)) {
    dirs.add(n)
    n = parentOf(n)
  }
}

export function readdirSync(p) {
  const n = norm(p).replace(/\/$/, '')
  if (!dirs.has(n || '/')) throw enoent(n)
  const out = new Set()
  const prefix = (n || '') + '/'
  for (const k of [...files.keys(), ...dirs]) {
    if (k.startsWith(prefix) && k !== prefix) {
      const rest = k.slice(prefix.length)
      if (rest && !rest.includes('/')) out.add(rest)
    }
  }
  return [...out].sort()
}

export function copyFileSync(src, dst) {
  writeFileSync(dst, Buffer.from(readFileSync(src)))
}

export function unlinkSync(p) {
  const n = norm(p)
  if (!files.delete(n)) throw enoent(n)
}

export function statSync(p) {
  const n = norm(p)
  if (files.has(n)) return { isFile: () => true, isDirectory: () => false, size: files.get(n).length }
  if (dirs.has(n)) return { isFile: () => false, isDirectory: () => true, size: 0 }
  throw enoent(n)
}

const memfs = { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, copyFileSync, unlinkSync, statSync }
export { memfs }
export default memfs

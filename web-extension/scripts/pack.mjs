// 스토어 업로드용 zip — dist/ 내용을 manifest.json이 zip 루트에 오도록 압축한다(외부 의존 없음: zlib deflate + CRC32).
// 소스맵(*.map)·테스트 전용 manifest(host_permissions)·참고 자료(reference/·*.pdf)가 들어가지 않았는지 검사하고 목록·크기를 출력한다.
// usage: node scripts/pack.mjs [--out <zip 경로>]   (먼저 npm run build. --out은 테스트용: 기본 release/pumui-capture-v<버전>.zip)
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { ROOT } from './shared-config.mjs'

const DIST = path.join(ROOT, 'dist')
const manifest = JSON.parse(fs.readFileSync(path.join(DIST, 'manifest.json'), 'utf-8'))
const outArg = process.argv.indexOf('--out')
const OUT = outArg > 0 && process.argv[outArg + 1]
  ? path.resolve(process.argv[outArg + 1])
  : path.join(ROOT, 'release', `pumui-capture-v${manifest.version}.zip`)
const OUT_DIR = path.dirname(OUT)

// ---- 배포 검사 ----
const problems = []
if (manifest.host_permissions && manifest.host_permissions.length) problems.push(`host_permissions가 있습니다: ${manifest.host_permissions.join(', ')}`)
if (!/^\d+\.\d+\.\d+$/.test(manifest.version)) problems.push(`manifest 버전 형식이 x.y.z가 아닙니다: ${manifest.version}`)

const files = []
const walk = (dir) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) walk(p)
    else files.push(path.relative(DIST, p).split(path.sep).join('/'))
  }
}
walk(DIST)
for (const f of files) {
  if (/\.map$/i.test(f)) problems.push(`소스맵 포함: ${f}`)
  if (/[^\x20-\x7e]/.test(f)) problems.push(`비 ASCII 파일명: ${f}`)
  if (/\.pdf$/i.test(f)) problems.push(`PDF 포함(참고 자료는 확장에서 제외): ${f}`)
  if (/^reference\//i.test(f)) problems.push(`reference 폴더 포함(참고 자료는 확장에서 제외): ${f}`)
  if (/\.(js|css|html)$/i.test(f) && /sourceMappingURL=/.test(fs.readFileSync(path.join(DIST, f), 'utf-8'))) problems.push(`sourceMappingURL 참조: ${f}`)
}
if (problems.length) {
  console.error('배포 검사 실패:\n - ' + problems.join('\n - '))
  process.exit(1)
}

// ---- zip 작성 ----
const CRC_TABLE = new Uint32Array(256).map((_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
const crc32 = (buf) => {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
const dosTime = (d) => ({
  time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
  date: ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()
})

// manifest.json을 맨 앞에(루트)
files.sort((a, b) => (a === 'manifest.json' ? -1 : b === 'manifest.json' ? 1 : a.localeCompare(b)))
const chunks = []
const central = []
let offset = 0
const now = dosTime(new Date())
for (const name of files) {
  const data = fs.readFileSync(path.join(DIST, name))
  const deflated = zlib.deflateRawSync(data, { level: 9 })
  const useDeflate = deflated.length < data.length
  const body = useDeflate ? deflated : data
  const crc = crc32(data)
  const nameBuf = Buffer.from(name, 'utf-8')
  const local = Buffer.alloc(30)
  local.writeUInt32LE(0x04034b50, 0)
  local.writeUInt16LE(20, 4)
  local.writeUInt16LE(0x0800, 6) // UTF-8 파일명 플래그
  local.writeUInt16LE(useDeflate ? 8 : 0, 8)
  local.writeUInt16LE(now.time, 10)
  local.writeUInt16LE(now.date, 12)
  local.writeUInt32LE(crc, 14)
  local.writeUInt32LE(body.length, 18)
  local.writeUInt32LE(data.length, 22)
  local.writeUInt16LE(nameBuf.length, 26)
  local.writeUInt16LE(0, 28)
  chunks.push(local, nameBuf, body)
  const cen = Buffer.alloc(46)
  cen.writeUInt32LE(0x02014b50, 0)
  cen.writeUInt16LE(20, 4)
  cen.writeUInt16LE(20, 6)
  cen.writeUInt16LE(0x0800, 8)
  cen.writeUInt16LE(useDeflate ? 8 : 0, 10)
  cen.writeUInt16LE(now.time, 12)
  cen.writeUInt16LE(now.date, 14)
  cen.writeUInt32LE(crc, 16)
  cen.writeUInt32LE(body.length, 20)
  cen.writeUInt32LE(data.length, 24)
  cen.writeUInt16LE(nameBuf.length, 28)
  cen.writeUInt32LE(offset, 42)
  central.push(cen, nameBuf)
  offset += local.length + nameBuf.length + body.length
}
const cenBuf = Buffer.concat(central)
const end = Buffer.alloc(22)
end.writeUInt32LE(0x06054b50, 0)
end.writeUInt16LE(files.length, 8)
end.writeUInt16LE(files.length, 10)
end.writeUInt32LE(cenBuf.length, 12)
end.writeUInt32LE(offset, 16)
fs.mkdirSync(OUT_DIR, { recursive: true })
fs.writeFileSync(OUT, Buffer.concat([...chunks, cenBuf, end]))

const kb = (n) => `${(n / 1024).toFixed(1)} KB`
console.log(`zip -> ${path.relative(ROOT, OUT)}  (${kb(fs.statSync(OUT).size)}, 파일 ${files.length}개)`)
for (const f of files) console.log(`  ${f.padEnd(40)} ${kb(fs.statSync(path.join(DIST, f)).size).padStart(12)}`)

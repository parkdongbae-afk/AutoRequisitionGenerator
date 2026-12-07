// usage: node run-extract.mjs <ref|web> <engineFile>   (stdin: {samples:[{file,sourceUrl}], sweep:boolean})
// 한 엔진으로 전 샘플을 추출해 정규화된 JSON을 stdout으로 낸다. 두 엔진을 별도 프로세스에서 돌려
// 전역(Buffer 등) 간섭 없이 비교한다.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'

const [mode, engineFile] = process.argv.slice(2)
const input = JSON.parse(fs.readFileSync(0, 'utf-8'))

let E
if (mode === 'web') {
  // 브라우저 번들은 npm 'buffer' 폴리필을 쓰도록 Node 전역 Buffer를 제거한 상태에서 적재한다
  delete globalThis.Buffer
  E = await import(pathToFileURL(engineFile).href)
} else {
  E = createRequire(import.meta.url)(engineFile)
}

const norm = (v, id) => JSON.parse(JSON.stringify(v ?? null).split(id).join('DOCID'))
const sha = (s) => crypto.createHash('sha1').update(String(s || '')).digest('hex').slice(0, 16)

const out = []
for (const s of input.samples) {
  const rec = { file: s.file }
  try {
    const bytes = fs.readFileSync(s.file)
    let sum
    if (mode === 'web') {
      sum = E.loadCapture({ fileName: path.basename(s.file), bytes: new Uint8Array(bytes), sourceUrl: s.sourceUrl })
    } else {
      sum = E.loadDocument(s.file, { sourceUrl: s.sourceUrl })
    }
    const id = sum.id
    const doc = mode === 'web' ? E._getDoc(id) : E.getDoc(id)
    const { id: _i, ...rest } = sum
    rec.summary = norm(rest, id)
    rec.previewHash = sha(String(doc.html).split(id).join('DOCID'))
    rec.rawHash = sha(doc.rawHtml)
    rec.partCount = doc.parts.length
    if (input.sweep) {
      rec.sweep = {}
      const rules = mode === 'web' ? E.listRules() : E.allRules()
      for (const r of rules) {
        try {
          const res = mode === 'web' ? E.reextractDoc(id, r.id) : E.reextract(id, E.ruleById(r.id))
          rec.sweep[r.id] = norm({ rows: res.rows, shippingFee: res.shippingFee, countMismatch: res.countMismatch, checkedFallback: res.checkedFallback }, id)
        } catch (e) {
          rec.sweep[r.id] = { error: String(e.message || e) }
        }
      }
    }
    if (mode === 'web') E.removeDocument(id); else E.removeDoc(id)
  } catch (e) {
    rec.error = String((e && e.stack) || e)
  }
  out.push(rec)
}
process.stdout.write(JSON.stringify(out))

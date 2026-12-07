// 브라우저용 추출·엑셀 엔진 — app/src/main/lib 원본(docstore·extract·spec·rules·mhtml·excel)을
// 수정 없이 import하고, node 의존(fs·crypto·electron·Buffer)만 shims/로 대체한다.
// 같은 소스를 쓰므로 exe와 행 단위로 동일한 결과가 나온다(tests/extract-equivalence.mjs가 검증).
import './polyfills.js'
import { Buffer } from 'buffer'
import memfs from '../shims/fs.js'
import { setNextUUID } from '../shims/crypto.js'
import { USER_DATA } from '../shims/electron.js'
import {
  loadDocument, getDoc, removeDoc, reextract, updateRows, rewriteCssUrls
} from '@app/docstore.js'
import { allRules, ruleById, builtin, builtinRulesVersion } from '@app/rules.js'
import { smartDecode } from '@app/mhtml.js'
import { createNewWorkbook, appendRows, writeAdminSheet, loadExcelFull } from '@app/excel.js'

const toBuf = (bytes) => {
  if (typeof bytes === 'string') return Buffer.from(bytes, 'utf-8')
  if (bytes instanceof ArrayBuffer) return Buffer.from(new Uint8Array(bytes))
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
}

const safeName = (n) => String(n || 'capture.html').replace(/[\\/:*?"<>|\r\n]/g, '_').slice(0, 120)

// 문서 id 규칙: docstore와 같이 8자 소문자(URL hostname 대소문자 문제 회피 규칙 계승)
export function newDocId() {
  return globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 8).toLowerCase()
}

/**
 * 캡처(HTML/MHTML 바이트)를 원본 loadDocument로 적재한다 — exe의 load-mhtml-path와 같은 결과(요약)를 돌려준다.
 * @param {{id?:string, fileName:string, bytes:Uint8Array|ArrayBuffer|string, sourceUrl?:string, preferRuleId?:string}} p
 */
export function loadCapture({ id, fileName, bytes, sourceUrl = null, preferRuleId = null }) {
  const docId = (id || newDocId()).toLowerCase().slice(0, 8)
  const name = safeName(fileName)
  const p = `/captures/${docId}/${name}`
  memfs.writeFileSync(p, toBuf(bytes))
  setNextUUID(docId)
  try {
    return loadDocument(p, { preferRuleId: preferRuleId || null, sourceUrl: sourceUrl || null })
  } finally {
    setNextUUID(null)
    try { memfs.unlinkSync(p) } catch {}
  }
}

// exe IPC 'reextract-doc'과 동일
export function reextractDoc(id, ruleId) {
  const rule = ruleById(ruleId)
  if (!rule) return { error: '규칙을 찾을 수 없습니다' }
  return reextract(id, rule) || { error: '문서를 찾을 수 없습니다' }
}

export function updateDocRows(id, rows) { return updateRows(id, rows) }
// 테스트·디버그용(원본 docstore 문서 객체)
export { getDoc as _getDoc }
export function removeDocument(id) { return removeDoc(id) }
export function hasDocument(id) { return !!getDoc(id) }

// exe IPC 'list-rules'와 동일한 모양
export function listRules() {
  return allRules().map(r => ({ id: r.id, name: r.name, match: r.match, notes: r.notes || '', user: !!r.user }))
}
export function rulesInfo() {
  return { builtinCount: builtin.length, builtinVersion: builtinRulesVersion() }
}

// 2단계 확장 지점(규칙 깃허브 업데이트): 받은 규칙을 '/userData/rules/<id>.json'에 써 두면
// rules.js의 allRules()가 builtin 자리에서 교체한다(매칭 우선순위 보존).
export function setUserRules(rules) {
  const dir = `${USER_DATA}/rules`
  memfs.mkdirSync(dir, { recursive: true })
  for (const f of memfs.readdirSync(dir)) {
    if (f.endsWith('.json') && f !== 'overrides.json') memfs.unlinkSync(`${dir}/${f}`)
  }
  for (const r of rules || []) {
    if (r && r.id && /^[a-z0-9-]+$/.test(r.id)) memfs.writeFileSync(`${dir}/${r.id}.json`, JSON.stringify(r))
  }
}

/**
 * 미리보기 원문 — exe serveDoc('/')와 같은 가공(스크립트 제거·체크 상태 반영·URL 치환·<base>)을 거친 HTML.
 * 파트 참조는 'app-mhtml://<id>/<idx>' 형태로 남아 있으며 화면 쪽(preview.js)이 blob URL로 바꾼다.
 */
export function getPreviewHtml(id) {
  const doc = getDoc(id)
  if (!doc) return null
  let html = doc.html
  if (doc.sourceUrl && /^https?:/i.test(doc.sourceUrl)) {
    const baseTag = `<base href="${doc.sourceUrl.replace(/"/g, '&quot;')}">`
    if (/<head[^>]*>/i.test(html)) html = html.replace(/<head[^>]*>/i, m => m + baseTag)
    else if (/<html[^>]*>/i.test(html)) html = html.replace(/<html[^>]*>/i, m => m + baseTag)
    else html = baseTag + html
  }
  return { html, partCount: doc.parts.length, sourceUrl: doc.sourceUrl }
}

/** exe serveDoc('/<idx>')와 같은 파트 응답 — {contentType, body: string|Uint8Array} */
export function getPartAsset(id, idx) {
  const doc = getDoc(id)
  if (!doc || !doc.parts[idx]) return null
  const part = doc.parts[idx]
  const ct = part.contentType || 'application/octet-stream'
  const partCharset = (/charset\s*=\s*"?([^";\s]+)"?/i.exec(part.rawContentType || '') || [])[1] || null
  if (ct.startsWith('text/css')) {
    const css = rewriteCssUrls(smartDecode(part.data, partCharset), id, doc.parts, part.contentLocation || doc.sourceUrl)
    return { contentType: 'text/css; charset=utf-8', body: css, isCss: true }
  }
  if (ct.startsWith('text/')) {
    return { contentType: `${ct}; charset=utf-8`, body: smartDecode(part.data, partCharset) }
  }
  return { contentType: ct, body: new Uint8Array(part.data) }
}

/**
 * exe IPC 'save-excel-as'와 같은 절차로 통합 엑셀 바이트를 만든다:
 * 새 통합문서(교체 의미론 v1.6.1) → appendRows(배송비 가격별 합산) → writeAdminSheet(행정실용 시트).
 */
export function buildExcel(rows, { teacherName = '', appVersion = '', fileName = '품목내역(통합).xls' } = {}) {
  const p = `/excel/${Date.now()}_${safeName(fileName)}`
  try {
    createNewWorkbook(p)
    const res = appendRows(p, rows, { backup: false })
    let admin = null
    try {
      admin = writeAdminSheet(p, { rows, teacherName, appVersion })
    } catch (e) {
      admin = { error: String((e && e.message) || e) }
    }
    const out = memfs.readFileSync(p)
    return { ok: true, bytes: new Uint8Array(out), replaced: true, ...res, admin }
  } finally {
    try { memfs.unlinkSync(p) } catch {}
  }
}

/** exe IPC 'load-excel-full'과 동일한 결과 */
export function parseExcel(bytes, fileName = 'book.xls') {
  const p = `/excel-in/${Date.now()}_${safeName(fileName)}`
  memfs.writeFileSync(p, toBuf(bytes))
  try {
    const res = loadExcelFull(p)
    return { ok: true, path: fileName, ...res, filePath: fileName }
  } finally {
    try { memfs.unlinkSync(p) } catch {}
  }
}

// ======================================================================
// 2단계 — 품의 개요(사업관리카드)·AI 이미지 추출·규칙 깃허브 업데이트
// ======================================================================
import { parseBudgetCard } from '@app/budgetcard.js'
export {
  AI_PROVIDERS, AI_PROVIDER_DEFAULTS, aiPrompt, parseAiJson, rowsFromAiResult, resolveAiConfig,
  aiExtractImage, aiTestConnection, geminiListModels
} from '@app/ai-extract.js'

/**
 * exe IPC 'pick-budget-card'/'parse-budget-card'와 같은 결과 — 원본 budgetcard.js(XLSX.readFile)를
 * 메모리 fs 경로로 그대로 호출한다. 반환: { ok, fileName, path, sheetName, businesses } | { error }
 */
export function parseBudgetCardBytes(bytes, fileName = 'budget.xls') {
  const p = `/budget-in/${Date.now()}_${safeName(fileName)}`
  memfs.writeFileSync(p, toBuf(bytes))
  try {
    const parsed = parseBudgetCard(p)
    return { ok: true, path: fileName, fileName, ...parsed }
  } catch (e) {
    return { error: String((e && e.message) || e), path: fileName }
  } finally {
    try { memfs.unlinkSync(p) } catch {}
  }
}

// exe main 'check-rule-updates'와 같은 버전 비교(x.y.z → 정수)
const verNum = (v) => { const m = String(v || '').match(/(\d+)\.(\d+)\.(\d+)/); return m ? Number(m[1]) * 10000 + Number(m[2]) * 100 + Number(m[3]) : null }
const stable = (v) => {
  if (Array.isArray(v)) return v.map(stable)
  if (v && typeof v === 'object') {
    const o = {}
    for (const k of Object.keys(v).sort()) o[k] = stable(v[k])
    return o
  }
  return v
}

/**
 * exe main 'check-rule-updates' 핸들러의 검증·병합 의미론을 그대로 옮긴 순수 함수(다운로드는 호출부).
 * text: 받은 응답 본문. 형식 {version, generatedAt, count, rules:[...]} 또는 구 규칙 배열(하위호환).
 * 다운그레이드 가드: 서버 버전 ≤ 내장 규칙 세대면 적용하지 않는다(skipped).
 * 반환: { ok, results:[{id,name,status:'same'|'updated'|'new'|'invalid'}], remoteVersion, generatedAt, count, skipped?, toSave:[rule] }
 *       toSave = exe가 saveUserRule로 사용자 규칙 폴더에 쓰는 규칙들(호출부가 영속 후 setUserRules로 주입)
 */
export function evaluateRuleUpdate(text) {
  let parsed
  try {
    parsed = JSON.parse(String(text))
  } catch (e) {
    return { ok: false, error: `다운로드 실패: ${(e && e.message) || e}` }
  }
  let list
  let remoteVersion = null
  let remoteGeneratedAt = null
  if (Array.isArray(parsed)) {
    list = parsed
  } else if (parsed && Array.isArray(parsed.rules)) {
    list = parsed.rules
    remoteVersion = parsed.version || null
    remoteGeneratedAt = parsed.generatedAt || null
  } else {
    return { ok: false, error: '형식이 올바르지 않습니다 — 규칙 배열 또는 {rules:[...]} 문서가 필요합니다' }
  }
  const bVer = builtinRulesVersion()
  if (remoteVersion && bVer && verNum(remoteVersion) !== null && verNum(remoteVersion) <= verNum(bVer)) {
    return { ok: true, results: [], remoteVersion, generatedAt: remoteGeneratedAt, count: list.length, skipped: true, toSave: [] }
  }
  const results = []
  const toSave = []
  for (const r of list) {
    if (!r || !r.id || !Array.isArray(r.match) || !r.match.length) {
      results.push({ id: (r && r.id) || '?', name: (r && r.name) || (r && r.id) || '?', status: 'invalid' })
      continue
    }
    const cur = builtin.find(b => b.id === r.id) || ruleById(r.id)
    if (cur && JSON.stringify(stable(cur)) === JSON.stringify(stable(r))) {
      results.push({ id: r.id, name: r.name || r.id, status: 'same' })
      continue
    }
    toSave.push(r)
    results.push({ id: r.id, name: r.name || r.id, status: cur ? 'updated' : 'new' })
  }
  return { ok: true, results, remoteVersion, generatedAt: remoteGeneratedAt, count: list.length, toSave }
}

// 규칙 원본 객체(테스트·디버그용)
export function getRule(id) { return ruleById(id) }

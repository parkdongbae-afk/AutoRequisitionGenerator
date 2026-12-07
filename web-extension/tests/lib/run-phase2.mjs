// 2단계 단위 스위트 실행기 — 같은 케이스를 원본 엔진(ref: app/src/main/lib, Node 번들)과 확장 엔진(web: 브라우저 번들)에 돌려
// 결과를 JSON으로 낸다(tests/phase2-units.mjs가 두 결과를 비교·검증).
// usage: node run-phase2.mjs <ref|web> <engineFile>   (stdin: { budgetFiles: [path] })
// 네트워크는 쓰지 않는다 — fetch를 가로채는 스텁으로 AI 3사 요청 형태와 응답 파싱만 본다.
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'

const [mode, engineFile] = process.argv.slice(2)
const input = JSON.parse(fs.readFileSync(0, 'utf-8'))
let E
if (mode === 'web') {
  delete globalThis.Buffer
  E = await import(pathToFileURL(engineFile).href)
} else {
  E = createRequire(import.meta.url)(engineFile)
}

const out = {}
const safe = (fn) => { try { return fn() } catch (e) { return { threw: String((e && e.message) || e) } } }
const safeA = async (fn) => { try { return await fn() } catch (e) { return { threw: String((e && e.message) || e) } } }

// ---- ① app/analysis/test-ai-extract.js와 같은 케이스(값을 기록) ----
{
  const r = {}
  r.pure = safe(() => E.parseAiJson('{"mallName":"G마켓","items":[],"shipping":[]}').mallName)
  r.fence = safe(() => E.parseAiJson('```json\n{"mallName":"","items":[{"name":"A","qty":1,"unitPrice":1234}],"shipping":[]}\n```').items[0].name)
  r.around = safe(() => Array.isArray(E.parseAiJson('네, 결과입니다.\n{"items":[],"shipping":[]}\n추가 설명입니다.').items))
  r.noJson = safe(() => E.parseAiJson('죄송합니다, 추출할 수 없습니다.'))
  r.broken = safe(() => E.parseAiJson('{"items":[{"name":'))
  r.rows1 = E.rowsFromAiResult({ items: [
    { name: '상품 A', spec: '500ml', option: '', qty: 3, unitPrice: 3333 },
    { name: '상품 B', spec: '', option: '블랙', qty: 0, unitPrice: 5000 }
  ], shipping: [] })
  r.rowsNoName = E.rowsFromAiResult({ items: [{ name: '', qty: 1, unitPrice: 100 }, { name: '  ', qty: 2, unitPrice: 200 }, { name: '상품 C', qty: 1, unitPrice: 0 }], shipping: [] })
  r.specFallback = E.rowsFromAiResult({ items: [{ name: '소화나무 트리팝 슬라이스 치즈 1.8kg 1개 (100매)', spec: '', option: '', qty: 1, unitPrice: 20560 }], shipping: [] })
  r.specKeep = E.rowsFromAiResult({ items: [{ name: '색소전 볼펜', spec: '검정', option: '0.5mm', qty: 10, unitPrice: 1500 }], shipping: [] })
  r.ship = E.rowsFromAiResult({ items: [], shipping: [{ amount: 3000, label: '기본배송' }, { amount: 4573, label: '' }] })
  r.shipFree = E.rowsFromAiResult({ items: [], shipping: [{ amount: 0, label: '무료' }] })
  r.missingArrays = E.rowsFromAiResult({ mallName: 'X' })
  r.cfgDefault = E.resolveAiConfig({})
  r.cfgClaude = E.resolveAiConfig({ aiProvider: 'claude', aiApiKeyClaude: 'k1', aiModelClaude: 'claude-opus-4-1' })
  r.cfgUnknown = E.resolveAiConfig({ aiProvider: 'palm' })
  r.cfgOpenaiDefaultModel = E.resolveAiConfig({ aiProvider: 'openai', aiApiKeyOpenai: 'k2' })
  r.prompt = E.aiPrompt()
  out.aiUnits = r
}

// ---- ② fetch 스텁: 3사 요청 형태·응답 파싱·연결 확인·모델 목록·재시도 ----
const calls = []
let responder = null
globalThis.fetch = async (url, opts = {}) => {
  const headers = {}
  const h = opts.headers || {}
  if (typeof h.forEach === 'function') h.forEach((v, k) => { headers[k.toLowerCase()] = v })
  else for (const k of Object.keys(h)) headers[k.toLowerCase()] = h[k]
  let body = null
  if (opts.body) { try { body = JSON.parse(opts.body) } catch { body = String(opts.body) } }
  const call = { url: String(url), method: opts.method || 'GET', headers, body, hasSignal: !!opts.signal }
  calls.push(call)
  const r = responder(call, calls.length)
  if (r instanceof Error) throw r
  return new Response(typeof r.body === 'string' ? r.body : JSON.stringify(r.body), { status: r.status || 200, headers: { 'Content-Type': 'application/json' } })
}
const AI_JSON = JSON.stringify({ mallName: '스마트문구', items: [{ name: '소화나무 트리팝 슬라이스 치즈 1.8kg 1개 (100매)', spec: '', option: '', qty: 2, unitPrice: 20555 }], shipping: [{ amount: 3000, label: '기본배송' }] })
const IMG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
{
  const f = {}
  const runExtract = async (provider, model, resp) => {
    calls.length = 0
    responder = () => resp
    const res = await safeA(() => E.aiExtractImage({ provider, apiKey: `key-${provider}`, model, imageBase64: IMG, mime: 'image/png' }))
    return { res, request: calls[0] || null, rows: res && res.items ? E.rowsFromAiResult(res) : null }
  }
  f.gemini = await runExtract('gemini', 'gemini-3.5-flash-lite', { body: { candidates: [{ content: { parts: [{ text: AI_JSON }] } }] } })
  f.gemini25 = await runExtract('gemini', 'gemini-2.5-flash', { body: { candidates: [{ content: { parts: [{ text: '```json\n' + AI_JSON + '\n```' }] } }] } })
  f.claude = await runExtract('claude', 'claude-sonnet-4-5', { body: { content: [{ type: 'text', text: '결과:\n' + AI_JSON }] } })
  f.openai = await runExtract('openai', 'gpt-4o', { body: { choices: [{ message: { content: AI_JSON } }] } })
  f.geminiBlocked = await runExtract('gemini', 'gemini-3.5-flash-lite', { body: { promptFeedback: { blockReason: 'SAFETY' } } })
  f.claude401 = await runExtract('claude', 'claude-sonnet-4-5', { status: 401, body: { error: { message: 'invalid x-api-key' } } })
  f.noKey = await safeA(() => E.aiExtractImage({ provider: 'gemini', apiKey: '', model: 'm', imageBase64: IMG, mime: 'image/png' }))
  f.badMime = await safeA(() => E.aiExtractImage({ provider: 'gemini', apiKey: 'k', model: 'm', imageBase64: IMG, mime: 'image/bmp' }))
  f.badProvider = await safeA(() => E.aiExtractImage({ provider: 'palm', apiKey: 'k', model: 'm', imageBase64: IMG, mime: 'image/png' }))
  // 503 한 번 → 재시도 성공(2초 지연)
  calls.length = 0
  responder = (_c, n) => (n === 1 ? { status: 503, body: { error: { message: 'overloaded' } } } : { body: { choices: [{ message: { content: AI_JSON } }] } })
  f.retry = { res: await safeA(() => E.aiExtractImage({ provider: 'openai', apiKey: 'k', model: 'gpt-4o', imageBase64: IMG, mime: 'image/png' })), attempts: calls.length }
  // 연결 확인(메타 엔드포인트만)
  const runTest = async (provider, model, resp) => {
    calls.length = 0
    responder = () => resp
    const res = await E.aiTestConnection({ provider, apiKey: 'tk', model })
    return { res, request: calls[0] ? { url: calls[0].url, method: calls[0].method, headers: calls[0].headers } : null }
  }
  f.test = {
    geminiOk: await runTest('gemini', 'gemini-3.5-flash-lite', { body: { displayName: 'Gemini 3.5 Flash-Lite' } }),
    gemini400: await runTest('gemini', 'gemini-3.5-flash-lite', { status: 400, body: { error: { message: 'API key not valid. Please pass a valid API key.' } } }),
    gemini404: await runTest('gemini', 'nope', { status: 404, body: { error: { message: 'not found' } } }),
    claudeOk: await runTest('claude', 'claude-sonnet-4-5', { body: { id: 'claude-sonnet-4-5', display_name: 'Claude Sonnet 4.5' } }),
    claude401: await runTest('claude', 'claude-sonnet-4-5', { status: 401, body: { error: { message: 'invalid' } } }),
    openai429: await runTest('openai', 'gpt-4o', { status: 429, body: { error: { message: 'rate' } } }),
    emptyKey: await E.aiTestConnection({ provider: 'gemini', apiKey: '', model: 'm' })
  }
  // Gemini 모델 목록 — 페이지네이션 + generateContent 필터 + 정렬
  calls.length = 0
  responder = (c) => (c.url.includes('pageToken=P2')
    ? { body: { models: [{ name: 'models/gemini-2.0-flash', displayName: 'Gemini 2.0 Flash', supportedGenerationMethods: ['generateContent'] }] } }
    : { body: { models: [
      { name: 'models/gemini-3.5-flash-lite', displayName: 'Gemini 3.5 Flash-Lite', supportedGenerationMethods: ['generateContent', 'countTokens'] },
      { name: 'models/text-embedding-004', displayName: 'Embedding', supportedGenerationMethods: ['embedContent'] }
    ], nextPageToken: 'P2' } })
  f.models = { res: await safeA(() => E.geminiListModels('mk')), urls: calls.map(c => c.url), keyHeader: calls[0] && calls[0].headers['x-goog-api-key'] }
  f.modelsNoKey = await safeA(() => E.geminiListModels(''))
  out.aiFetch = f
}

// ---- ③ 사업관리카드 파싱 ----
out.budget = (input.budgetFiles || []).map(file => {
  if (mode === 'web') {
    const res = E.parseBudgetCardBytes(new Uint8Array(fs.readFileSync(file)), path.basename(file))
    return res.error ? { error: res.error } : { sheetName: res.sheetName, businesses: res.businesses }
  }
  try {
    const res = E.parseBudgetCard(file)
    return { sheetName: res.sheetName, businesses: res.businesses }
  } catch (e) {
    return { error: String((e && e.message) || e) }
  }
})

// ---- ④ 규칙 업데이트 검증·병합(web 전용 — 원본은 main IPC 핸들러 안에 있어 import 불가) ----
if (mode === 'web') {
  const R = {}
  const before = E.listRules()
  R.builtinVersion = E.rulesInfo().builtinVersion
  const base = E.getRule('gmarket')
  const modified = { ...JSON.parse(JSON.stringify(base)), name: base.name + ' (업데이트)' }
  // 키 순서를 섞은 동일 규칙 — 내용 비교(stable)는 키 순서와 무관해야 한다
  const kyobo = E.getRule('kyobo')
  const identical = Object.fromEntries(Object.entries(JSON.parse(JSON.stringify(kyobo))).reverse())
  const newRule = { id: 'testmall', name: '테스트몰', match: ['testmall.example'], rowSelector: 'tr.item', fields: { name: { selector: '.n' } } }
  const invalid = { id: 'bad-rule', name: '불량' }
  const doc = (version, rules) => JSON.stringify({ version, generatedAt: '2026-12-01T00:00:00.000Z', count: rules.length, rules })
  const newer = E.evaluateRuleUpdate(doc('9.9.9', [modified, identical, newRule, invalid]))
  R.newer = { ok: newer.ok, results: newer.results, remoteVersion: newer.remoteVersion, generatedAt: newer.generatedAt, count: newer.count, toSave: newer.toSave.map(r => r.id) }
  E.setUserRules(newer.toSave)
  const after = E.listRules()
  R.afterApply = {
    countBefore: before.length, countAfter: after.length,
    gmarketIndexBefore: before.findIndex(r => r.id === 'gmarket'), gmarketIndexAfter: after.findIndex(r => r.id === 'gmarket'),
    gmarketName: (after.find(r => r.id === 'gmarket') || {}).name, gmarketUser: !!(after.find(r => r.id === 'gmarket') || {}).user,
    lastId: after[after.length - 1].id,
    naverBeforeNaverCart: after.findIndex(r => r.id === 'naver') < after.findIndex(r => r.id === 'naver-cart')
  }
  R.equal = E.evaluateRuleUpdate(doc(R.builtinVersion, [modified]))
  R.lower = E.evaluateRuleUpdate(doc('1.0.0', [modified]))
  R.corrupt = E.evaluateRuleUpdate('{"version":"9.9.9","rules":[{"id":')
  R.html = E.evaluateRuleUpdate('<!DOCTYPE html><html>404</html>')
  R.shape = E.evaluateRuleUpdate('{"foo":1}')
  R.legacy = E.evaluateRuleUpdate(JSON.stringify([modified]))
  // 재적용 시 이미 같은 사용자 규칙이면 'same'(ruleById가 아닌 builtin 우선 비교 — exe와 동일: 내장과 다르면 계속 updated)
  R.reapply = E.evaluateRuleUpdate(doc('9.9.9', [newRule]))
  E.setUserRules([])
  R.reset = E.listRules().length === before.length && !E.listRules().some(r => r.id === 'testmall')
  out.rules = R
}
process.stdout.write(JSON.stringify(out))

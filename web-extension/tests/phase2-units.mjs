// 2단계 단위 테스트(노드) — 원본 엔진(app/src/main/lib) vs 확장 엔진(브라우저 번들) 동등성 + 기대값 검증
//  ① AI: app/analysis/test-ai-extract.js와 같은 케이스 + fetch 스텁으로 3사 요청 형태·응답 파싱·연결 확인·모델 목록·재시도
//  ② 사업관리카드: 저장소 샘플(Proposal/사업관리카드(예산).xls, 있으면) + 합성 픽스처(xls·xlsx)를 원본 파서 결과와 동등 비교
//  ③ 규칙 업데이트: 적용·다운그레이드 거부·손상 JSON 거부·형식 오류·구 배열 형식·우선순위 보존
// 네트워크 호출 없음.
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { buildRefEngine, ensureBrowserEngine, runNode, TESTS, BUILD, ROOT, samplesRoot } from './lib/common.mjs'

const results = []
const check = (name, ok, detail) => { results.push({ name, ok: !!ok, detail }); console.log(`${ok ? 'OK  ' : 'FAIL'} | ${name}${ok ? '' : ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 500)}`}`) }
const J = (v) => JSON.stringify(v)

// ---- 합성 사업관리카드 픽스처(들여쓰기 4/7/10칸 + 탭 + 빈 행 + 합계 행) ----
const XLSX = createRequire(import.meta.url)(path.join(ROOT, 'node_modules', 'xlsx'))
const tmp = path.join(BUILD, 'phase2-tmp')
fs.mkdirSync(tmp, { recursive: true })
const aoa = [
  ['사업관리카드(담당)', ''],
  ['세부사업 / 세부항목 / 원가통계비목', '산출내역'],
  ['합 계', ''],
  ['    교직원복지', ''],
  ['       (통합)교원업무용전화번호운영', ''],
  ['          일반수용비', '안심번호서비스'],
  ['          일반수용비', '통신요금'],
  ['', ''],
  ['    교과활동지원', ''],
  ['       (목적)두드림학교운영', ''],
  ['          운영수당', '상담프로그램 강사수당'],
  ['       교과협의회운영', ''],
  ['\t\t\t일반수용비', '협의회 자료 인쇄'],
  ['    부서기본운영', ''],
  ['       부서공통운영', ''],
  ['          일반수용비', '복사용지구입']
]
const EXPECTED_SYNTH = [
  { name: '교직원복지', items: [{ name: '(통합)교원업무용전화번호운영', accounts: [{ name: '일반수용비', detail: '안심번호서비스' }, { name: '일반수용비', detail: '통신요금' }] }] },
  { name: '교과활동지원', items: [
    { name: '(목적)두드림학교운영', accounts: [{ name: '운영수당', detail: '상담프로그램 강사수당' }] },
    { name: '교과협의회운영', accounts: [{ name: '일반수용비', detail: '협의회 자료 인쇄' }] }
  ] },
  { name: '부서기본운영', items: [{ name: '부서공통운영', accounts: [{ name: '일반수용비', detail: '복사용지구입' }] }] }
]
const wb = XLSX.utils.book_new()
XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), '사업관리카드')
const synthXls = path.join(tmp, 'synthetic-budget.xls')
const synthXlsx = path.join(tmp, 'synthetic-budget.xlsx')
XLSX.writeFile(wb, synthXls, { bookType: 'biff8' })
XLSX.writeFile(wb, synthXlsx, { bookType: 'xlsx' })
const realCard = path.join(samplesRoot(), 'Proposal', '사업관리카드(예산).xls')
const budgetFiles = [synthXls, synthXlsx, ...(fs.existsSync(realCard) ? [realCard] : [])]

const refFile = await buildRefEngine()
const webFile = ensureBrowserEngine()
const runner = path.join(TESTS, 'lib', 'run-phase2.mjs')
const ref = runNode(runner, ['ref', refFile], { budgetFiles })
const web = runNode(runner, ['web', webFile], { budgetFiles })

// ---- ① AI 단위 ----
const ru = ref.aiUnits, wu = web.aiUnits
for (const k of Object.keys(ru)) check(`AI 단위 동등(원본=확장): ${k}`, J(ru[k]) === J(wu[k]), { ref: ru[k], web: wu[k] })
check('AI 기대값: 순수 JSON 파싱(G마켓)', wu.pure === 'G마켓', wu.pure)
check('AI 기대값: 코드펜스 제거', wu.fence === 'A', wu.fence)
check('AI 기대값: 앞뒤 텍스트 허용', wu.around === true, wu.around)
check('AI 기대값: JSON 없음 → 예외', !!(wu.noJson && wu.noJson.threw), wu.noJson)
check('AI 기대값: 깨진 JSON → 예외', !!(wu.broken && wu.broken.threw), wu.broken)
check('AI 기대값: 10원 올림(3333→3340)·단위 개·qty 0→1·옵션 보존', wu.rows1[0].roundedPrice === 3340 && wu.rows1[0].unit === '개' && wu.rows1[1].qty === 1 && wu.rows1[1].option === '블랙', wu.rows1)
check('AI 기대값: 이름 없는 상품 제외(0원 상품 유지)', wu.rowsNoName.length === 1, wu.rowsNoName)
check('AI 기대값: 규격 폴백(deriveSpec) — 1.8kg 포함', wu.specFallback[0].spec.length > 0 && wu.specFallback[0].spec.includes('1.8kg'), wu.specFallback[0].spec)
check('AI 기대값: 명시 spec 보존(검정)', wu.specKeep[0].spec === '검정', wu.specKeep[0])
check('AI 기대값: 배송비 행(라벨·식·금액 그대로)', wu.ship[0].name === '배송비 (기본배송)' && wu.ship[1].name === '배송비' && wu.ship[0].unit === '식' && wu.ship[1].roundedPrice === 4573, wu.ship)
check('AI 기대값: 0원 배송비 제외·배열 누락 → 빈 행', wu.shipFree.length === 0 && wu.missingArrays.length === 0)
check('AI 기대값: 설정 해석(기본 gemini·gemini-3.5-flash-lite·missing / claude / 미지 폴백 / openai gpt-4o)',
  wu.cfgDefault.provider === 'gemini' && wu.cfgDefault.model === 'gemini-3.5-flash-lite' && wu.cfgDefault.missing === true &&
  wu.cfgClaude.provider === 'claude' && wu.cfgClaude.apiKey === 'k1' && wu.cfgClaude.model === 'claude-opus-4-1' && wu.cfgClaude.missing === false &&
  wu.cfgUnknown.provider === 'gemini' && wu.cfgOpenaiDefaultModel.model === 'gpt-4o', wu)

// ---- ② AI fetch 스텁 ----
const rf = ref.aiFetch, wf = web.aiFetch
for (const k of ['gemini', 'gemini25', 'claude', 'openai', 'geminiBlocked', 'claude401', 'noKey', 'badMime', 'badProvider', 'retry', 'test', 'models', 'modelsNoKey']) {
  check(`AI 요청/응답 동등(원본=확장): ${k}`, J(rf[k]) === J(wf[k]), { ref: rf[k], web: wf[k] })
}
const g = wf.gemini.request
check('Gemini 요청: POST v1beta/models/{model}:generateContent · x-goog-api-key · inlineData(png)+프롬프트 · JSON 응답 형식',
  g && g.method === 'POST' && g.url === 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent' &&
  g.headers['x-goog-api-key'] === 'key-gemini' && g.body.contents[0].parts[0].inlineData.mimeType === 'image/png' &&
  g.body.contents[0].parts[0].inlineData.data.startsWith('iVBOR') && typeof g.body.contents[0].parts[1].text === 'string' &&
  g.body.generationConfig.responseMimeType === 'application/json' && !g.body.generationConfig.thinkingConfig && g.hasSignal, g)
check('Gemini 2.5 모델: thinkingBudget 0', wf.gemini25.request.body.generationConfig.thinkingConfig && wf.gemini25.request.body.generationConfig.thinkingConfig.thinkingBudget === 0, wf.gemini25.request.body.generationConfig)
const c = wf.claude.request
check('Claude 요청: POST /v1/messages · x-api-key · anthropic-version · image(base64)+text',
  c && c.url === 'https://api.anthropic.com/v1/messages' && c.headers['x-api-key'] === 'key-claude' && c.headers['anthropic-version'] === '2023-06-01' &&
  c.body.model === 'claude-sonnet-4-5' && c.body.messages[0].content[0].type === 'image' && c.body.messages[0].content[0].source.media_type === 'image/png', c)
const o = wf.openai.request
check('OpenAI 요청: POST /v1/chat/completions · Bearer · image_url(data URL)',
  o && o.url === 'https://api.openai.com/v1/chat/completions' && o.headers.authorization === 'Bearer key-openai' &&
  o.body.messages[0].content[1].image_url.url.startsWith('data:image/png;base64,'), o)
const okRes = (x) => x.res && x.res.mallName === '스마트문구' && x.rows && x.rows.length === 2 && x.rows[0].roundedPrice === 20560 && x.rows[0].qty === 2 && x.rows[0].spec.includes('kg') && x.rows[1].isShipping && x.rows[1].roundedPrice === 3000
check('3사 응답 파싱 → 행(품목 1 + 배송비 1, 10원 올림, 규격 폴백)', okRes(wf.gemini) && okRes(wf.gemini25) && okRes(wf.claude) && okRes(wf.openai), { g: wf.gemini.rows, c: wf.claude.rows, o: wf.openai.rows })
check('Gemini 차단 응답 → 차단 사유 오류', wf.geminiBlocked.res.threw && wf.geminiBlocked.res.threw.includes('SAFETY'), wf.geminiBlocked.res)
check('Claude 401 → "AI API 오류 401" (재시도 없음)', wf.claude401.res.threw && wf.claude401.res.threw.includes('401'), wf.claude401.res)
check('키 없음 → 예외 / 형식 오류 / 미지원 제공사', wf.noKey.threw && wf.badMime.threw && wf.badProvider.threw, { a: wf.noKey, b: wf.badMime, c: wf.badProvider })
check('503 → 재시도 후 성공(2회 호출)', wf.retry.attempts === 2 && wf.retry.res.mallName === '스마트문구', wf.retry)
const t = wf.test
check('연결 확인: Gemini GET models/{m} 성공·400 키 오류·404 모델 없음', t.geminiOk.res.ok && t.geminiOk.request.method === 'GET' && t.geminiOk.request.url.endsWith('/models/gemini-3.5-flash-lite') && !t.gemini400.res.ok && t.gemini400.res.message === 'API 키가 올바르지 않습니다' && !t.gemini404.res.ok, t)
check('연결 확인: Claude 성공(display_name)·401 / OpenAI 429 → 키 유효 / 빈 키', t.claudeOk.res.ok && t.claudeOk.res.message.includes('Claude Sonnet 4.5') && !t.claude401.res.ok && t.openai429.res.ok && !t.emptyKey.ok, t)
check('Gemini 모델 목록: 페이지네이션 2회·generateContent 필터·정렬', J(wf.models.res) === J([{ id: 'gemini-2.0-flash', displayName: 'Gemini 2.0 Flash' }, { id: 'gemini-3.5-flash-lite', displayName: 'Gemini 3.5 Flash-Lite' }]) && wf.models.urls.length === 2 && wf.models.urls[1].includes('pageToken=P2') && wf.models.keyHeader === 'mk', wf.models)

// ---- ③ 사업관리카드 ----
budgetFiles.forEach((f, i) => {
  const r = ref.budget[i], w = web.budget[i]
  check(`사업관리카드 파싱 동등(원본=확장): ${path.basename(f)}`, !r.error && J(r) === J(w), { ref: r.error || `${r.businesses.length} biz`, web: w.error || `${(w.businesses || []).length} biz` })
})
check('합성 픽스처(xls) 3단 계층 기대값 일치(탭 들여쓰기·빈 행 포함)', J(web.budget[0].businesses) === J(EXPECTED_SYNTH), web.budget[0])
check('합성 픽스처(xlsx) 기대값 일치', J(web.budget[1].businesses) === J(EXPECTED_SYNTH), web.budget[1])
if (budgetFiles.length > 2) {
  const bs = web.budget[2].businesses || []
  const names = bs.map(b => b.name)
  const welfare = bs.find(b => b.name === '교직원복지')
  const total = bs.reduce((n, b) => n + b.items.reduce((m, it) => m + it.accounts.length, 0), 0)
  check('실제 샘플(test-budget-card.mjs 기대값): 세부사업 7종·안심번호서비스·산출내역 60건 초과·전 계층 비어 있지 않음',
    ['교직원복지', '교과활동지원', '과학 교과활동', '선택 교과활동', '동아리활동', '교무학사운영', '부서기본운영'].every(n => names.includes(n)) &&
    !!welfare && welfare.items.some(it => it.accounts.some(a => a.name === '일반수용비' && a.detail === '안심번호서비스')) &&
    total > 60 && bs.every(b => b.items.length > 0 && b.items.every(it => it.accounts.length > 0)), { names, total })
} else {
  console.log('     (저장소 샘플 Proposal/사업관리카드(예산).xls 없음 — 합성 픽스처만 검증)')
}

// ---- ④ 규칙 업데이트 ----
const R = web.rules
const st = (id) => (R.newer.results.find(r => r.id === id) || {}).status
check(`규칙 업데이트 적용: 서버 9.9.9 > 내장 ${R.builtinVersion} → gmarket updated · kyobo same(키 순서 무관) · testmall new · 불량 invalid`,
  R.newer.ok && st('gmarket') === 'updated' && st('kyobo') === 'same' && st('testmall') === 'new' && st('bad-rule') === 'invalid' && J(R.newer.toSave) === J(['gmarket', 'testmall']) && R.newer.count === 4 && R.newer.remoteVersion === '9.9.9', R.newer)
check('적용 후 병합: 같은 id는 builtin 자리에서 교체(순서 유지)·신규는 뒤에·naver가 naver-cart보다 앞',
  R.afterApply.countAfter === R.afterApply.countBefore + 1 && R.afterApply.gmarketIndexAfter === R.afterApply.gmarketIndexBefore && /업데이트/.test(R.afterApply.gmarketName) && R.afterApply.gmarketUser === false && R.afterApply.lastId === 'testmall' && R.afterApply.naverBeforeNaverCart, R.afterApply)
check('다운그레이드 가드: 서버 = 내장 버전 → skipped(적용 없음)', R.equal.ok && R.equal.skipped && R.equal.toSave.length === 0, R.equal)
check('다운그레이드 가드: 서버 < 내장 버전 → skipped', R.lower.ok && R.lower.skipped && R.lower.toSave.length === 0, R.lower)
check('손상 JSON 거부(ok:false)', R.corrupt.ok === false && /다운로드 실패/.test(R.corrupt.error), R.corrupt)
check('HTML 응답 거부(ok:false)', R.html.ok === false, R.html)
check('형식 오류 거부(rules 배열 없음)', R.shape.ok === false && /형식이 올바르지 않습니다/.test(R.shape.error), R.shape)
check('구 형식(규칙 배열) 하위호환: 버전 가드 없이 적용', R.legacy.ok && !R.legacy.skipped && R.legacy.toSave.length === 1, R.legacy)
check('이미 받은 신규 규칙 재확인 → same', R.reapply.ok && R.reapply.results[0].status === 'same', R.reapply)
check('setUserRules([]) → 내장 규칙으로 복귀', R.reset === true)

const pass = results.filter(r => r.ok).length
console.log(`\n2단계 단위: ${pass}/${results.length} 통과`)
fs.writeFileSync(path.join(BUILD, 'phase2-units.json'), JSON.stringify({ at: new Date().toISOString(), pass, total: results.length, results }, null, 2))
process.exitCode = pass === results.length ? 0 : 1

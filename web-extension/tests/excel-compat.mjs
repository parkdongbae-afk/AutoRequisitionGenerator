// 엑셀 호환 테스트
//  1) 확장(브라우저 번들)이 만든 xls vs 기존 excel.js가 만든 xls — 기존 loadExcelFull로 읽어 전 시트 셀 비교
//  2) 확장 xls를 물품 자동 선택 확장(app/extension-autoselect/popup/popup.js의 parseWorkbook + vendor/xlsx)으로 판독
//  3) 확장의 엑셀 불러오기(parseExcel) vs 기존 loadExcelFull — 저장소의 실제 품목내역 xls/xlsx 전부 + 생성 파일
//  4) 실제 캡처 샘플에서 추출한 행으로 저장 → 다시 불러오기 왕복(품목·배송비 합산 일치)
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { buildRefEngine, ensureBrowserEngine, runNode, TESTS, BUILD, REPO, samplesRoot, SAMPLE_DIRS, sourceUrlOf } from './lib/common.mjs'

const results = []
const check = (name, ok, detail) => { results.push({ name, ok: !!ok, detail }); console.log(`${ok ? 'OK  ' : 'FAIL'} | ${name}${ok ? '' : ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 400)}`}`) }

const refFile = await buildRefEngine()
const webFile = ensureBrowserEngine()
const runner = path.join(TESTS, 'lib', 'run-excel.mjs')
const tmp = path.join(BUILD, 'excel-tmp')
fs.mkdirSync(tmp, { recursive: true })

// ---- 저장 행(store.doSaveExcelAs가 만드는 모양) ----
const ROWS = [
  { name: '복사용지 A4', spec: '80g', unit: '개', qty: 2, price: 25000, isShipping: false, productUrl: 'https://item.gmarket.co.kr/Item?goodscode=1234567', option: '80g, 1박스', productKey: '1234567', mallName: 'G마켓', rowId: 'r1' },
  { name: '모니터 받침대', spec: '', unit: '개', qty: 1, price: 19800, isShipping: false, productUrl: 'https://product.11st.co.kr/products/7654321', option: '', productKey: '7654321', mallName: '11번가', rowId: 'r2' },
  { name: '배송비', spec: '', unit: '식', qty: 1, price: 3000, isShipping: true, rowId: 'r3' },
  { name: '네임펜 "굵은" <12색>', spec: '12색', unit: '세트', qty: 3, price: 7130, isShipping: false, productUrl: '', option: '색상: 혼합', productKey: null, mallName: '쿠팡', rowId: 'r4' },
  { name: '배송비', spec: '', unit: '식', qty: 2, price: 3000, isShipping: true, rowId: 'r5' },
  { name: '배송비', spec: '', unit: '식', qty: 1, price: 4000, isShipping: true, rowId: 'r6' }
]

const webXls = path.join(tmp, '홍길동-품목내역(통합)_web.xls')
const refXls = path.join(tmp, '홍길동-품목내역(통합)_ref.xls')
const webXlsx = path.join(tmp, '홍길동-품목내역(통합)_web.xlsx')
const refXlsx = path.join(tmp, '홍길동-품목내역(통합)_ref.xlsx')
const jobsBuild = [
  { op: 'build', out: webXls, rows: ROWS, teacherName: '홍길동', appVersion: '2.0.0' },
  { op: 'build', out: webXlsx, rows: ROWS, teacherName: '홍길동', appVersion: '2.0.0' }
]
const wb = runNode(runner, ['web', webFile], { jobs: jobsBuild })
const rb = runNode(runner, ['ref', refFile], { jobs: [
  { op: 'build', out: refXls, rows: ROWS, teacherName: '홍길동', appVersion: '2.0.0' },
  { op: 'build', out: refXlsx, rows: ROWS, teacherName: '홍길동', appVersion: '2.0.0' }
] })
check('저장 결과 요약(appended/totalRows/admin.rowCount) 동일 — xls', JSON.stringify(wb[0]) === JSON.stringify(rb[0]), { web: wb[0], ref: rb[0] })
check('저장 결과 요약 동일 — xlsx', JSON.stringify(wb[1]) === JSON.stringify(rb[1]), { web: wb[1], ref: rb[1] })
check('xls 파일 시그니처 BIFF8/CFB(D0CF11E0)', fs.readFileSync(webXls).subarray(0, 4).toString('hex') === 'd0cf11e0', fs.readFileSync(webXls).subarray(0, 4).toString('hex'))
check('xlsx 파일 시그니처 ZIP(PK)', fs.readFileSync(webXlsx).subarray(0, 2).toString() === 'PK', null)

// ---- 1) 기존 loadExcelFull로 두 파일 비교(메타 createdAt 제외) ----
const stripMeta = (sheets) => sheets.map(s => s.name === '_AUTO_SELECT_META' ? { ...s, rows: s.rows.filter(r => r && r[0] !== 'createdAt') } : s)
const parsedRef = runNode(runner, ['ref', refFile], { jobs: [{ op: 'parse', file: webXls }, { op: 'parse', file: refXls }, { op: 'parse', file: webXlsx }, { op: 'parse', file: refXlsx }] })
check('loadExcelFull(확장 xls) == loadExcelFull(기존 xls) — 전 시트 셀', JSON.stringify(stripMeta(parsedRef[0].sheets)) === JSON.stringify(stripMeta(parsedRef[1].sheets)), { web: parsedRef[0].sheets.map(s => s.name), ref: parsedRef[1].sheets.map(s => s.name) })
check('loadExcelFull 품목 판독(picked) 동일 — xls', JSON.stringify(parsedRef[0].picked) === JSON.stringify(parsedRef[1].picked), null)
check('loadExcelFull 전 시트 동일 — xlsx', JSON.stringify(stripMeta(parsedRef[2].sheets)) === JSON.stringify(stripMeta(parsedRef[3].sheets)), null)
const picked = parsedRef[0].picked
check('시트 구성: 품목내역·행정실용·_AUTO_SELECT_META', JSON.stringify(parsedRef[0].sheets.map(s => s.name)) === JSON.stringify(['품목내역', '행정실용', '_AUTO_SELECT_META']), parsedRef[0].sheets.map(s => s.name))
check('품목내역 헤더 [내용,규격,단위,수량,예상단가]', JSON.stringify(parsedRef[0].sheets[0].rows[0]) === JSON.stringify(['내용', '규격', '단위', '수량', '예상단가']), parsedRef[0].sheets[0].rows[0])
check('품목 3건 + 배송비 가격별 합산(3000원×3, 4000원×1)',
  picked && picked.items.length === 5 &&
  picked.items[3].isShipping && picked.items[3].unitPrice === 3000 && picked.items[3].qty === 3 &&
  picked.items[4].isShipping && picked.items[4].unitPrice === 4000 && picked.items[4].qty === 1,
  picked && picked.items.map(i => [i.name, i.qty, i.unitPrice, i.isShipping]))

// ---- 2) 물품 자동 선택 확장 파서로 판독 ----
const AUTO = path.join(REPO, 'app', 'extension-autoselect')
const popupSrc = fs.readFileSync(path.join(AUTO, 'popup', 'popup.js'), 'utf-8')
const pick = (name) => {
  const i = popupSrc.indexOf(`function ${name}(`)
  if (i < 0) throw new Error(`popup.js에 ${name} 없음`)
  // 다음 최상위 function 선언 직전까지
  const j = popupSrc.indexOf('\nfunction ', i + 10)
  return popupSrc.slice(i, j < 0 ? undefined : j)
}
const msgMatch = /const NOT_AUTOSELECT_MSG\s*=\s*([^;]+);/.exec(popupSrc)
const ctx = { console }
vm.createContext(ctx)
vm.runInContext(fs.readFileSync(path.join(AUTO, 'vendor', 'xlsx.full.min.js'), 'utf-8'), ctx)
vm.runInContext(`var NOT_AUTOSELECT_MSG = ${msgMatch ? msgMatch[1] : "'NOT_AUTOSELECT'"};\n${pick('toNum')}\n${pick('parseWorkbook')}`, ctx)
const autoParse = (file) => {
  const b = fs.readFileSync(file)
  // ArrayBuffer는 vm 컨텍스트(브라우저 팝업과 같은 단일 realm) 안에서 만들어야 instanceof 판정이 맞다
  ctx.__bytes = Array.from(b)
  return JSON.parse(JSON.stringify(vm.runInContext('parseWorkbook(new Uint8Array(__bytes).buffer)', ctx)))
}
for (const [label, f] of [['xls', webXls], ['xlsx', webXlsx]]) {
  const a = autoParse(f)
  const r = autoParse(label === 'xls' ? refXls : refXlsx)
  check(`자동선택 parseWorkbook(확장 ${label}) 오류 없음`, !a.error, a.error)
  check(`자동선택 판독: 행 3건(배송비 제외)·URL·수량·옵션·기준단가·키·교원명 — ${label}`,
    !a.error && a.rows.length === 3 &&
    a.rows[0].url === ROWS[0].productUrl && a.rows[0].qty === 2 && a.rows[0].option === '80g, 1박스' && a.rows[0].basePrice === 25000 && a.rows[0].productKey === '1234567' && a.rows[0].mall === 'G마켓' &&
    a.rows[1].url === ROWS[1].productUrl && a.rows[2].name === ROWS[3].name && a.rows[2].qty === 3 &&
    a.meta.teacherName === '홍길동' && a.priceColsAvailable === true,
    a)
  check(`자동선택 판독 결과 확장==기존 — ${label}`, JSON.stringify(a) === JSON.stringify(r), { a, r })
}

// ---- 3) 엑셀 불러오기: 확장 parseExcel vs 기존 loadExcelFull ----
const xlsFiles = [webXls, refXls, webXlsx, refXlsx]
const walk = (dir) => {
  let ents = []
  try { ents = fs.readdirSync(dir, { withFileTypes: true }) } catch { return }
  for (const e of ents) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) walk(p)
    else if (/\.(xls|xlsx)$/i.test(e.name)) xlsFiles.push(p)
  }
}
for (const d of SAMPLE_DIRS) walk(path.join(samplesRoot(), d))
for (const f of fs.readdirSync(samplesRoot())) if (/\.xls$/i.test(f)) xlsFiles.push(path.join(samplesRoot(), f))
const pj = xlsFiles.map(file => ({ op: 'parse', file }))
const pw = runNode(runner, ['web', webFile], { jobs: pj })
const pr = runNode(runner, ['ref', refFile], { jobs: pj })
let loadOk = 0
const loadFail = []
for (let i = 0; i < xlsFiles.length; i++) {
  const same = JSON.stringify(pw[i]) === JSON.stringify(pr[i])
  if (same) loadOk++
  else loadFail.push({ file: path.relative(samplesRoot(), xlsFiles[i]), web: (pw[i].error || '').slice(0, 200), ref: (pr[i].error || '').slice(0, 200) })
}
check(`엑셀 불러오기 동등성: ${loadOk}/${xlsFiles.length} 파일 일치(전 시트 셀·병합·품목 판독)`, loadFail.length === 0, loadFail)

// ---- 4) 실제 캡처 → 추출 → 저장 → 불러오기 왕복 ----
const capSamples = [
  'shoping_cart/주문_결제 - 11번가.mhtml', 'test_OK/G마켓 - 주문서.mhtml', '장바구니_html/v_check_ok/장바구니_네이버.mhtml',
  '장바구니_html/v_check_ok/쿠팡! _ 장바구니.mhtml', 'shoping_cart/택배배송 주문하기 _ 다이소몰.mhtml', 'test_OK/롯데마트/장바구니ㅣ롯데마트 제타 온라인 신선 장보기 몰.mhtml'
].map(r => path.join(samplesRoot(), r)).filter(f => fs.existsSync(f))
const ex = runNode(runner, ['web', webFile], { jobs: capSamples.map(file => ({ op: 'extract', file, sourceUrl: sourceUrlOf(file) })) })
let seqKey = 1
const realRows = ex.flatMap(d => (d.rows || []).map(r => ({
  name: r.name, spec: r.spec, unit: r.unit, qty: r.qty, price: r.roundedPrice, isShipping: !!r.isShipping,
  productUrl: r.productUrl || '', option: r.option || '', productKey: r.productKey || null, mallName: d.mallName, rowId: `r${seqKey++}`
})))
const rtXls = path.join(tmp, 'roundtrip_web.xls')
const rtRef = path.join(tmp, 'roundtrip_ref.xls')
runNode(runner, ['web', webFile], { jobs: [{ op: 'build', out: rtXls, rows: realRows, teacherName: '김교사', appVersion: '2.0.0' }] })
runNode(runner, ['ref', refFile], { jobs: [{ op: 'build', out: rtRef, rows: realRows, teacherName: '김교사', appVersion: '2.0.0' }] })
const rt = runNode(runner, ['ref', refFile], { jobs: [{ op: 'parse', file: rtXls }, { op: 'parse', file: rtRef }] })
const rtWeb = runNode(runner, ['web', webFile], { jobs: [{ op: 'parse', file: rtXls }] })
const items = (rt[0].picked && rt[0].picked.items) || []
const goods = realRows.filter(r => !r.isShipping)
const fees = new Map()
for (const r of realRows.filter(r => r.isShipping)) fees.set(r.price, (fees.get(r.price) || 0) + r.qty)
const goodsOk = goods.every((g, i) => items[i] && items[i].name === String(g.name).trim().replace(/\s*\n\s*/g, ' ') && items[i].qty === (g.qty || 1) && items[i].unitPrice === g.price)
const feeItems = items.slice(goods.length)
const feesOk = feeItems.length === fees.size && feeItems.every(f => f.isShipping && fees.get(f.unitPrice) === f.qty)
check(`실캡처 ${capSamples.length}개(${goods.length}품목·배송비 ${fees.size}종) 저장→불러오기 왕복: 품목 일치`, goodsOk, items.slice(0, 3))
check('실캡처 왕복: 배송비 가격별 합산 일치', feesOk, { feeItems, fees: [...fees] })
check('실캡처 저장 파일 확장==기존(전 시트 셀, createdAt 제외)', JSON.stringify(stripMeta(rt[0].sheets)) === JSON.stringify(stripMeta(rt[1].sheets)), null)
check('실캡처 저장 파일을 확장 불러오기로 읽어도 동일', JSON.stringify(rtWeb[0].picked) === JSON.stringify(rt[0].picked), null)
const autoRt = autoParse(rtXls)
check(`실캡처 저장 파일 자동선택 판독: ${goods.length}행·URL 보존`, !autoRt.error && autoRt.rows.length === goods.length && autoRt.rows.every((r, i) => r.url === goods[i].productUrl && r.qty === goods[i].qty), autoRt.error || autoRt.rows.slice(0, 2))

const pass = results.filter(r => r.ok).length
console.log(`\n엑셀 호환: ${pass}/${results.length} 통과`)
fs.writeFileSync(path.join(BUILD, 'excel-compat.json'), JSON.stringify({ at: new Date().toISOString(), pass, total: results.length, results }, null, 2))
process.exitCode = pass === results.length ? 0 : 1

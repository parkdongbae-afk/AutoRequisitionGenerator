// 스토어 등록용 스크린샷(1280×800 PNG) 생성 — dist를 Chromium에 로드하고 예시 자료를 넣어 찍는다(실제 학교·예산 자료 없음).
// usage: node scripts/screenshots.mjs   (먼저 npm run build. 결과: store-assets/screenshot-*.png)
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import puppeteer from 'puppeteer-core'
import { createRequire } from 'node:module'
import { ROOT } from './shared-config.mjs'

const sleep = (ms) => new Promise(r => setTimeout(r, ms))
function findChrome() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) return process.env.CHROME_PATH
  const home = os.homedir()
  const cands = []
  const pw = path.join(process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'), 'ms-playwright')
  if (fs.existsSync(pw)) for (const d of fs.readdirSync(pw)) if (/^chromium-\d+/.test(d)) cands.push(path.join(pw, d, 'chrome-win', 'chrome.exe'), path.join(pw, d, 'chrome-win64', 'chrome.exe'))
  const pp = path.join(home, '.cache', 'puppeteer', 'chrome')
  if (fs.existsSync(pp)) for (const d of fs.readdirSync(pp)) cands.push(path.join(pp, d, 'chrome-win64', 'chrome.exe'))
  return cands.find(f => fs.existsSync(f)) || null
}

const DIST = path.join(ROOT, 'dist')
const OUT = path.join(ROOT, 'store-assets')
fs.mkdirSync(OUT, { recursive: true })
const W = 1280, H = 800
// 화면은 1920×1200으로 그리고 배율 2/3로 내보내 1280×800을 만든다(앱 UI가 큰 화면 기준이라 1280에서는 표가 잘린다)
const VW = 1920, VH = 1200, DSF = W / VW

// 예시 주문서(미리보기용) — 가상의 쇼핑몰·상품
const ITEMS = [
  ['A4 복사용지 80g', '2,500매 / 1박스', '박스', 4, 24900],
  ['보드마카 흑색', '12자루 / 1타', '타', 3, 8800],
  ['화이트보드 지우개', '대형 / 자석형', '개', 5, 3200],
  ['네임펜 중간글씨', '흑색 12입', '타', 2, 9500],
  ['투명 L홀더', 'A4 / 100매', '팩', 3, 12000],
  ['포스트잇 76×76', '노랑 / 10패드', '팩', 6, 7400],
  ['양면테이프', '12mm × 10m', '개', 10, 1500]
]
const orderHtml = `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><style>
body{font-family:'Malgun Gothic',sans-serif;margin:0;padding:24px;color:#1e293b;background:#fff}
h1{font-size:20px;margin:0 0 4px} .sub{color:#64748b;font-size:12px;margin-bottom:16px}
table{width:100%;border-collapse:collapse;font-size:13px} th{background:#f1f5f9;text-align:left;padding:9px 10px;border-bottom:2px solid #cbd5e1}
td{padding:10px;border-bottom:1px solid #e2e8f0} .r{text-align:right} .th{width:44px;height:44px;border-radius:6px;background:#e0e7ff;display:inline-block}
.sum{margin-top:16px;text-align:right;font-size:15px} .sum b{color:#4f46e5;font-size:19px}
</style></head><body><h1>주문서 작성</h1><div class="sub">예시몰 · 주문 상품 ${ITEMS.length}건</div>
<table><tr><th></th><th>상품명</th><th>옵션</th><th class="r">수량</th><th class="r">판매가</th><th class="r">합계</th></tr>
${ITEMS.map(i => `<tr><td><span class="th"></span></td><td>${i[0]}</td><td>${i[1]}</td><td class="r">${i[3]}</td><td class="r">${i[4].toLocaleString()}원</td><td class="r">${(i[3] * i[4]).toLocaleString()}원</td></tr>`).join('')}
</table><div class="sum">배송비 3,000원 · 결제 예정 금액 <b>${(ITEMS.reduce((n, i) => n + i[3] * i[4], 0) + 3000).toLocaleString()}원</b></div></body></html>`

const chrome = findChrome()
if (!chrome) { console.error('Chromium 실행 파일을 찾지 못했습니다 (CHROME_PATH 지정 필요)'); process.exit(3) }
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pumui-shots-'))
const browser = await puppeteer.launch({
  executablePath: chrome, headless: true, userDataDir,
  args: [`--disable-extensions-except=${DIST}`, `--load-extension=${DIST}`, '--no-first-run', '--no-default-browser-check', `--window-size=${W},${H}`],
  defaultViewport: { width: VW, height: VH, deviceScaleFactor: DSF }
})
const shot = async (page, name) => {
  const file = path.join(OUT, name)
  await page.screenshot({ path: file, type: 'png', clip: { x: 0, y: 0, width: VW, height: VH } })
  console.log(`-> store-assets/${name}`)
}
try {
  const sw = await browser.waitForTarget(t => t.type() === 'service_worker' && t.url().endsWith('/background.js'), { timeout: 20000 })
  const extId = new URL(sw.url()).host
  // 예시 주문서를 이미지로 만들어 미리보기에 쓴다
  const order = await browser.newPage()
  await order.setViewport({ width: 840, height: 640, deviceScaleFactor: 1 })
  await order.setContent(orderHtml)
  const orderPng = 'data:image/png;base64,' + (await order.screenshot({ type: 'png', encoding: 'base64' }))
  await order.close()
  const app = await browser.newPage()
  await app.goto(`chrome-extension://${extId}/app.html`, { waitUntil: 'domcontentloaded' })
  await app.waitForFunction(() => window.__store && window.__store.getState().ready, { timeout: 20000 })
  // 실제 캡처 경로로 문서를 만든다(예시 주문서 HTML → 미리보기 + 품목표). 규칙이 없는 가상 몰이라 행은 직접 채운다
  await app.evaluate(async (html, items) => {
    const s = window.__store
    const rows = items.map((i, n) => ({ key: `s${n}`, name: i[0], spec: i[1], unit: i[2], qty: i[3], price: i[4], roundedPrice: i[4], isShipping: false }))
    rows.push({ key: 'ship', name: '배송비', spec: '', unit: '건', qty: 1, price: 3000, roundedPrice: 3000, isShipping: true })
    const doc = { id: 'shot-doc', fileName: '예시몰 - 주문서.html', title: '예시몰 - 주문서', mallName: '예시몰', ruleId: null, ai: true, aiPending: false, image: html, itemCount: items.length, rows, order: 1, sourceUrl: 'https://shop.example/order' }
    s.setState({ docs: [doc], selectedDocId: 'shot-doc', activeDocId: 'shot-doc', splitRatio: 0.47, teacherName: '홍길동', excelFileName: '홍길동-품목내역(통합)_12월09일.xls' })
  }, orderPng, ITEMS)
  await sleep(800)
  const state = await app.evaluate(() => Object.keys(window.__store.getState()).filter(k => typeof window.__store.getState()[k] !== 'function'))
  console.log('store keys:', state.join(','))
  await shot(app, 'screenshot-1-main.png')

  await app.evaluate(() => { window.__store.getState().edufineReport({}, [{ ok: true, msg: '품목 8행 입력' }]) })
  await sleep(500)
  await shot(app, 'screenshot-3-edufine-result.png')
  await app.evaluate(() => window.__store.getState().closeDialog(1))

  // 품의 개요 창 — IndexedDB의 문서를 읽으므로 같은 문서를 넣어 준다
  const req = await browser.newPage()
  await req.goto(`chrome-extension://${extId}/app.html#requisition`, { waitUntil: 'domcontentloaded' })
  await req.waitForSelector('[data-testid=req-editor]', { timeout: 20000 })
  await req.evaluate((items) => {
    const rows = items.map((i, n) => ({ key: `s${n}`, name: i[0], spec: i[1], unit: i[2], qty: i[3], roundedPrice: i[4], isShipping: false }))
    rows.push({ key: 'ship', name: '배송비', spec: '', unit: '건', qty: 1, roundedPrice: 3000, isShipping: true })
    window.__store.setState({ docs: [{ id: 'shot-doc', rows }] })
  }, ITEMS)
  await req.type('input[placeholder="예: 청소 및 위생용품"]', '2학기 학습준비물')
  // 예시 사업관리카드(가상의 예산) — 파일 선택 창 대신 일반 파일 입력으로 넣는다
  const XLSX = createRequire(import.meta.url)(path.join(ROOT, 'node_modules', 'xlsx'))
  const card = path.join(os.tmpdir(), '사업관리카드(예시).xls')
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
    ['사업관리카드(담당)', ''], ['세부사업 / 세부항목 / 원가통계비목', '산출내역'], ['합 계', ''],
    ['    교과활동지원', ''], ['       학습준비물지원', ''], ['          일반수용비', '학습준비물 구입'],
    ['    부서기본운영', ''], ['       부서공통운영', ''], ['          일반수용비', '사무용품 구입']
  ]), '사업관리카드')
  XLSX.writeFile(wb, card, { bookType: 'biff8' })
  await req.evaluate(() => { window.showOpenFilePicker = undefined })
  const [chooser] = await Promise.all([
    req.waitForFileChooser({ timeout: 10000 }),
    req.evaluate(() => [...document.querySelectorAll('button')].find(b => b.textContent.includes('파일 찾기')).click())
  ])
  await chooser.accept([card])
  await sleep(1200)
  await req.evaluate(() => { window.__store.setState({ toasts: [] }) })
  await sleep(500)
  await req.evaluate(() => { const sc = document.querySelector('[data-testid=requisition-page] .overflow-auto'); sc.scrollTop = sc.scrollHeight })
  await sleep(400)
  await shot(req, 'screenshot-2-requisition.png')
} finally {
  await browser.close().catch(() => {})
  try { fs.rmSync(userDataDir, { recursive: true, force: true }) } catch {}
}

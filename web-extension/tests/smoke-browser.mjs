// 브라우저 스모크 테스트 — Chrome for Testing(--load-extension 허용)으로 dist를 실제 로드해 검증한다.
//  ① 로컬 정적 서버의 샘플 주문서 페이지에서 서비스워커의 캡처 함수를 직접 호출(액션 클릭은 자동화 불가)
//     → 앱 탭이 열리고 품목 행이 채워지는지
//  ② 앱의 [캡처 파일 열기]로 샘플 MHTML 로드 → 행 수가 엔진 결과와 일치하는지, 미리보기 iframe·휠 줌 동작
//  ③ [엑셀에 저장](다운로드 폴백) → 저장 파일을 기존 loadExcelFull로 판독
//  ④ 앱 탭 새로고침 → IndexedDB 세션 복원
//  ⑤ 앱 페이지·서비스워커 콘솔 오류 0
//  ⑥ 2단계: 규칙 깃허브 업데이트(로컬 모의 + 실제 GitHub raw 1회 GET), AI 이미지 추출(요청 가로채기 스텁), 품의 개요 창
//     — AI 호스트도 테스트 사본에만 host 권한을 줘 CORS 없이 가로채고, chrome.permissions는 페이지에서 스텁으로 기록·제어한다.
//     SMOKE_OFFLINE=1 이면 실제 GitHub 확인을 건너뛴다.
// 테스트 전용 사본(build/dist-test)의 manifest에만 http://127.0.0.1/* host 권한을 추가한다
// (activeTab은 사용자 클릭 제스처가 있어야 부여되므로 자동화에서는 대체 권한이 필요).
// usage: node tests/smoke-browser.mjs   (CHROME_PATH로 실행 파일 지정 가능)
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import { spawnSync } from 'node:child_process'
import puppeteer from 'puppeteer-core'
import { createRequire } from 'node:module'
import { ROOT, BUILD, TESTS, samplesRoot, buildRefEngine, ensureBrowserEngine, runNode } from './lib/common.mjs'

const results = []
const check = (name, ok, detail) => { results.push({ name, ok: !!ok, detail }); console.log(`${ok ? 'OK  ' : 'FAIL'} | ${name}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 300)}` : ''}`) }
const sleep = (ms) => new Promise(r => setTimeout(r, ms))

function findChrome() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) return process.env.CHROME_PATH
  const home = os.homedir()
  const cands = []
  const pp = path.join(home, '.cache', 'puppeteer', 'chrome')
  if (fs.existsSync(pp)) for (const d of fs.readdirSync(pp)) cands.push(path.join(pp, d, 'chrome-win64', 'chrome.exe'), path.join(pp, d, 'chrome-linux64', 'chrome'))
  const pw = path.join(process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'), 'ms-playwright')
  if (fs.existsSync(pw)) for (const d of fs.readdirSync(pw)) if (/^chromium-\d+/.test(d)) cands.push(path.join(pw, d, 'chrome-win', 'chrome.exe'), path.join(pw, d, 'chrome-win64', 'chrome.exe'))
  return cands.find(f => fs.existsSync(f)) || null
}

// ---- 빌드 + 테스트 사본 ----
if (!process.argv.includes('--no-build')) {
  const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'build.mjs')], { stdio: 'inherit' })
  if (r.status !== 0) throw new Error('build failed')
}
const DIST = path.join(ROOT, 'dist')
const TEST_DIST = path.join(BUILD, 'dist-test')
fs.rmSync(TEST_DIST, { recursive: true, force: true })
fs.cpSync(DIST, TEST_DIST, { recursive: true })
// 참고 자료 제외 확인: dist와 배포 zip(pack.mjs, 테스트용 경로)에 reference 폴더·pdf가 없어야 한다
const listFiles = (dir, base = dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? listFiles(path.join(dir, e.name), base) : [path.relative(base, path.join(dir, e.name)).split(path.sep).join('/')])
const zipNames = (buf) => { // 중앙 디렉터리에서 파일명 목록
  const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]))
  const n = buf.readUInt16LE(eocd + 10)
  let p = buf.readUInt32LE(eocd + 16)
  const names = []
  for (let i = 0; i < n; i++) {
    const nl = buf.readUInt16LE(p + 28), xl = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32)
    names.push(buf.toString('utf-8', p + 46, p + 46 + nl))
    p += 46 + nl + xl + cl
  }
  return names
}
const isRef = (f) => /^reference(\/|$)/i.test(f) || /\.pdf$/i.test(f)
{
  const distRef = listFiles(DIST).filter(isRef)
  check(`dist에 reference 폴더·pdf 없음 (파일 ${listFiles(DIST).length}개 검사)`, distRef.length === 0 && !fs.existsSync(path.join(DIST, 'reference')), distRef.slice(0, 5))
  const smokeZip = path.join(BUILD, 'smoke-pack.zip')
  fs.rmSync(smokeZip, { force: true })
  const pr = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'pack.mjs'), '--out', smokeZip], { encoding: 'utf-8' })
  const names = fs.existsSync(smokeZip) ? zipNames(fs.readFileSync(smokeZip)) : []
  const zipRef = names.filter(isRef)
  check(`배포 zip(pack.mjs)에 reference 폴더·pdf 없음 (항목 ${names.length}개)`, pr.status === 0 && names.length > 0 && zipRef.length === 0, pr.status === 0 ? zipRef.slice(0, 5) : String(pr.stderr || pr.stdout).slice(0, 300))
  fs.rmSync(smokeZip, { force: true })
}
const man = JSON.parse(fs.readFileSync(path.join(TEST_DIST, 'manifest.json'), 'utf-8'))
const prodManifest = JSON.parse(fs.readFileSync(path.join(DIST, 'manifest.json'), 'utf-8'))
man.host_permissions = ['http://127.0.0.1/*', ...(man.optional_host_permissions || [])]
fs.writeFileSync(path.join(TEST_DIST, 'manifest.json'), JSON.stringify(man, null, 2))

// ---- 샘플: 11번가 주문서 HTML(스크립트 제거해 정적 페이지로 서빙) + G마켓 주문서 MHTML ----
const SAMPLES = samplesRoot()
const orderHtmlFile = path.join(SAMPLES, 'shoping_cart', '주문_결제 - 11번가.html')
const mhtmlFile = path.join(SAMPLES, 'test_OK', 'G마켓 - 주문서.mhtml')
for (const f of [orderHtmlFile, mhtmlFile]) if (!fs.existsSync(f)) { console.error(`샘플 없음: ${f}`); process.exit(2) }
const orderHtml = fs.readFileSync(orderHtmlFile, 'utf-8').replace(/<script\b[\s\S]*?<\/script>/gi, '')

// 규칙 업데이트 모의 문서 — 내장 규칙(gmarket) 이름만 바꾼 것 + 동일 규칙 + 신규 + 불량
const APP_RULES = path.join(ROOT, '..', 'app', 'src', 'main', 'lib', 'rules')
const ruleJson = (id) => JSON.parse(fs.readFileSync(path.join(APP_RULES, `${id}.json`), 'utf-8'))
const mockRules = [
  { ...ruleJson('gmarket'), name: ruleJson('gmarket').name + ' (업데이트)' },
  ruleJson('kyobo'),
  { id: 'testmall', name: '테스트몰', match: ['testmall.example'], rowSelector: 'tr.item', fields: { name: { selector: '.n' } } },
  { id: 'bad-rule', name: '불량' }
]
const RULE_DOCS = {
  '/rules-newer.json': JSON.stringify({ version: '9.9.9', generatedAt: '2026-12-01T03:04:05.000Z', count: mockRules.length, rules: mockRules }),
  '/rules-old.json': JSON.stringify({ version: '1.0.0', generatedAt: '2026-01-01T00:00:00.000Z', count: 1, rules: [mockRules[0]] }),
  '/rules-corrupt.json': '{"version":"9.9.9","rules":[{"id":"gmar'
}
// 합성 사업관리카드(실제 예산 데이터 대신)
const XLSXN = createRequire(import.meta.url)(path.join(ROOT, 'node_modules', 'xlsx'))
const synthBudget = path.join(BUILD, 'smoke-budget.xls')
{
  const wbk = XLSXN.utils.book_new()
  XLSXN.utils.book_append_sheet(wbk, XLSXN.utils.aoa_to_sheet([
    ['사업관리카드(담당)', ''], ['세부사업 / 세부항목 / 원가통계비목', '산출내역'], ['합 계', ''],
    ['    교직원복지', ''], ['       (통합)교원업무용전화번호운영', ''], ['          일반수용비', '안심번호서비스'],
    ['    교과활동지원', ''], ['       (목적)두드림학교운영', ''], ['          운영수당', '상담프로그램 강사수당'],
    ['    부서기본운영', ''], ['       부서공통운영', ''], ['          일반수용비', '복사용지구입']
  ]), '사업관리카드')
  XLSXN.writeFile(wbk, synthBudget, { bookType: 'biff8' })
}

const server = http.createServer((req, res) => {
  if (RULE_DOCS[req.url]) {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Access-Control-Allow-Origin': '*' })
    res.end(RULE_DOCS[req.url])
    return
  }
  // 주문서 경로 하나만 HTML을 준다(저장 페이지의 _files/ 하위 iframe이 같은 HTML을 재귀로 여는 것 방지)
  if (req.url === '/11st.co.kr/pay/OrderInfoAction.tmall') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    res.end(orderHtml)
    return
  }
  if (req.url === '/plain-page') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    res.end('<html><head><title>plain</title></head><body>' + '일반 페이지 '.repeat(30) + '</body></html>')
    return
  }
  res.writeHead(404)
  res.end()
})
await new Promise(r => server.listen(0, '127.0.0.1', r))
const port = server.address().port
// 규칙 매칭은 URL 부분 문자열 기준 — 경로에 '11st.co.kr'을 넣어 11번가 규칙이 잡히게 한다
const orderUrl = `http://127.0.0.1:${port}/11st.co.kr/pay/OrderInfoAction.tmall`

// 기대값: 같은 HTML을 엔진으로 직접 추출(라이브 DOM 직렬화와 행 구성이 같아야 함)
const refFile = await buildRefEngine()
const webFile = ensureBrowserEngine()
const tmpHtml = path.join(BUILD, 'smoke-order.html')
fs.writeFileSync(tmpHtml, orderHtml)
const expected = runNode(path.join(TESTS, 'lib', 'run-excel.mjs'), ['ref', refFile], { jobs: [
  { op: 'extract', file: tmpHtml, sourceUrl: orderUrl },
  { op: 'extract', file: mhtmlFile, sourceUrl: null }
] })
const expOrderRows = expected[0].rows.length
const expMhtmlRows = expected[1].rows.length

const chrome = findChrome()
if (!chrome) {
  console.error('Chrome for Testing/Chromium 실행 파일을 찾지 못했습니다 (CHROME_PATH 지정 필요)')
  server.close()
  process.exit(3)
}
console.log(`browser: ${chrome}`)
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pumui-smoke-'))
const dlDir = path.join(BUILD, 'smoke-downloads')
fs.rmSync(dlDir, { recursive: true, force: true })
fs.mkdirSync(dlDir, { recursive: true })

const browser = await puppeteer.launch({
  executablePath: chrome,
  headless: process.env.HEADFUL ? false : true,
  userDataDir,
  args: [
    `--disable-extensions-except=${TEST_DIST}`,
    `--load-extension=${TEST_DIST}`,
    '--no-first-run', '--no-default-browser-check', '--window-size=1600,1000'
  ],
  defaultViewport: { width: 1600, height: 1000 }
})

const appErrors = []
const appResourceErrors = []
const swErrors = []
try {
  const swTarget = await browser.waitForTarget(t => t.type() === 'service_worker' && t.url().endsWith('/background.js'), { timeout: 20000 })
  const extId = new URL(swTarget.url()).host
  check('확장 로드·서비스워커(type=module) 기동', !!extId, extId)
  const worker = await swTarget.worker()
  worker.on('console', m => { if (m.type() === 'error') swErrors.push(m.text()) })
  worker.on('error', e => swErrors.push(String(e)))
  // 워커 기동 직후 잠깐은 확장 API 바인딩 전이다 — 모듈 평가 완료(진입점 노출)까지 대기
  for (let i = 0; i < 40; i++) {
    const ready = await worker.evaluate(() => typeof chrome === 'object' && typeof globalThis.pumuiCaptureTab === 'function').catch(() => false)
    if (ready) break
    await sleep(250)
  }
  const manifest = await worker.evaluate(() => chrome.runtime.getManifest())
  check('배포 manifest: host_permissions 없음 · optional_host_permissions = AI 3사 + K-에듀파인 17곳(필수 권한 아님)', !prodManifest.host_permissions && JSON.stringify(prodManifest.optional_host_permissions.slice(0, 3)) === JSON.stringify(['https://generativelanguage.googleapis.com/*', 'https://api.anthropic.com/*', 'https://api.openai.com/*']) && prodManifest.optional_host_permissions.length === 20 && prodManifest.optional_host_permissions.slice(3).every(o => /^https:\/\/klef\.[a-z]{3}\.go\.kr\/\*$/.test(o)) && prodManifest.version === '2.1.1', { host: prodManifest.host_permissions, opt: prodManifest.optional_host_permissions })
  check('manifest v2.1.1·권한(pageCapture, activeTab, scripting, storage, unlimitedStorage)', manifest.version === '2.1.1' && ['pageCapture', 'activeTab', 'scripting', 'storage', 'unlimitedStorage'].every(p => manifest.permissions.includes(p)) && !manifest.permissions.includes('bookmarks'), manifest.permissions)

  // ① 쇼핑몰 페이지 → SW 캡처 함수 직접 호출
  const shop = await browser.newPage()
  // 쇼핑몰 페이지는 오프라인 재현 — 외부(인터넷) 리소스 요청은 차단해 결정적으로 만든다
  await shop.setRequestInterception(true)
  shop.on('request', r => (r.url().startsWith('http://127.0.0.1') ? r.continue() : r.abort()).catch(() => {}))
  await shop.goto(orderUrl, { waitUntil: 'domcontentloaded', timeout: 60000 })
  await sleep(1500)
  const watchApp = browser.waitForTarget(t => t.type() === 'page' && t.url().startsWith(`chrome-extension://${extId}/app.html`), { timeout: 20000 })
  const capRes = await worker.evaluate(async (u) => {
    const [tab] = await chrome.tabs.query({ url: u.split('?')[0] })
    if (!tab) return { ok: false, error: 'tab not found' }
    return await globalThis.pumuiCaptureTab(tab)
  }, orderUrl)
  check('서비스워커 캡처(라이브 DOM 경로) 성공', capRes && capRes.ok && capRes.path === 'live', capRes)
  const appTarget = await watchApp
  const app = await appTarget.page()
  app.on('pageerror', e => appErrors.push(`pageerror: ${e.message}`))
  app.on('console', m => {
    if (m.type() !== 'error') return
    const t = m.text()
    if (/Failed to load resource|net::ERR_/i.test(t)) appResourceErrors.push(t)
    else { const l = m.location() || {}; if (process.env.SMOKE_STACK) console.error('STACK', t.slice(0,50), JSON.stringify(m.stackTrace())); appErrors.push(`[after check #${results.length}] ` + t.slice(0, 60) + (l.url ? ` @ ${String(l.url).slice(0, 80)}:${l.lineNumber}` : '')) }
  })
  check('캡처 후 앱 탭(app.html) 자동 열림', !!app, appTarget.url())
  await app.bringToFront()
  await app.waitForFunction(() => window.__store && (window.__store.getState().docs.length > 0 || window.__store.getState().dialog), { timeout: 20000 })
  const st1 = await app.evaluate(() => {
    const s = window.__store.getState()
    return { docs: s.docs.map(d => ({ mall: d.mallName, ruleId: d.ruleId, rows: d.rows.length, fileName: d.fileName, channel: d.captureChannel })), dialog: s.dialog && s.dialog.message }
  })
  check(`캡처 문서 행 채워짐: 11번가 ${expOrderRows}행 기대`, st1.docs[0] && st1.docs[0].ruleId === '11st' && st1.docs[0].rows === expOrderRows && !st1.dialog, st1)
  check('채널 스탬프(arge-channel=extension) 반영', st1.docs[0] && st1.docs[0].channel === 'extension', st1.docs[0] && st1.docs[0].channel)
  const domRows = await app.$$eval('tbody tr', trs => trs.length)
  check('우측 품목표 DOM 행 수 일치', domRows === expOrderRows, domRows)
  // 미리보기 iframe — sandbox(스크립트 불가) + 부모에서 크기 측정
  await app.waitForSelector('[data-testid=preview-frame]', { timeout: 10000 })
  await sleep(1200)
  const frameInfo = await app.$eval('[data-testid=preview-frame]', f => {
    let bodyLen = -1
    try { bodyLen = f.contentDocument.body.innerText.length } catch (e) { bodyLen = -2 }
    return { sandbox: f.getAttribute('sandbox'), srcdoc: f.hasAttribute('srcdoc'), h: parseInt(f.style.height, 10) || 0, bodyLen }
  })
  check('미리보기 iframe: srcdoc·sandbox=allow-same-origin(스크립트 없음)·본문 렌더·높이 측정', frameInfo.srcdoc && frameInfo.sandbox === 'allow-same-origin' && frameInfo.bodyLen > 50 && frameInfo.h > 200, frameInfo)
  // 휠 줌(부모가 iframe 문서에 건 리스너)
  const z0 = await app.evaluate(() => window.__store.getState().zoom)
  const box = await (await app.$('[data-testid=preview-frame]')).boundingBox()
  await app.mouse.move(box.x + 50, box.y + 50)
  for (let i = 0; i < 4; i++) { await app.mouse.wheel({ deltaY: -100 }); await sleep(60) }
  await sleep(300)
  const z1 = await app.evaluate(() => window.__store.getState().zoom)
  check('미리보기 위 휠 줌 동작(sandbox iframe 이벤트 → 부모 처리)', z1 > z0, { z0, z1 })

  // ② 파일 열기로 샘플 MHTML
  const [chooser] = await Promise.all([app.waitForFileChooser({ timeout: 10000 }), app.click('[data-testid=open-files]')])
  await chooser.accept([mhtmlFile])
  await app.waitForFunction(() => window.__store.getState().docs.length >= 2, { timeout: 30000 })
  const st2 = await app.evaluate(() => window.__store.getState().docs.map(d => ({ mall: d.mallName, ruleId: d.ruleId, rows: d.rows.length })))
  check(`파일 열기(MHTML) 행 수 일치: G마켓 ${expMhtmlRows}행 기대`, st2[1] && st2[1].ruleId === 'gmarket' && st2[1].rows === expMhtmlRows, st2)
  await sleep(1500)
  const frame2 = await app.$eval('[data-testid=preview-frame]', f => {
    let imgs = 0, blobImgs = 0, css = 0
    try {
      const d = f.contentDocument
      imgs = d.images.length
      blobImgs = [...d.images].filter(i => i.src.startsWith('blob:') && i.naturalWidth > 0).length
      css = [...d.querySelectorAll('link[rel=stylesheet]')].filter(l => l.href.startsWith('blob:')).length
    } catch (e) {}
    return { imgs, blobImgs, css }
  })
  check('MHTML 미리보기: 파트(이미지·CSS)가 blob URL로 치환되어 로드', frame2.blobImgs > 0 && frame2.css > 0, frame2)

  // 규칙 수동 재적용(같은 규칙) — 행 수 유지
  await app.evaluate(() => { const s = window.__store.getState(); return s.applyRule(s.docs[1].id, 'gmarket') })
  const st2b = await app.evaluate(() => window.__store.getState().docs[1].rows.length)
  check('규칙 재적용(reextract) 동작', st2b === expMhtmlRows, st2b)

  // 행 편집·추가·삭제
  await app.evaluate(() => {
    const s = window.__store.getState()
    const d = s.docs[0]
    s.updateRow(d.id, d.rows[0].key, 'qty', '7')
    const k = s.addRow(null)
    window.__store.getState().updateRow(window.__store.getState().selectedDocId, k, 'name', '스모크 추가 품목')
  })
  const st3 = await app.evaluate(() => { const s = window.__store.getState(); return { q: s.docs[0].rows[0].qty, total: s.docs.reduce((n, d) => n + d.rows.length, 0) } })
  check('행 편집(수량)·행 추가 반영', st3.q === 7 && st3.total === expOrderRows + expMhtmlRows + 1, st3)

  // ③ 엑셀 저장 — 테스트에서는 저장 대화상자를 띄울 수 없어 다운로드 폴백 경로를 검증
  const cdp = await browser.target().createCDPSession()
  await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dlDir, eventsEnabled: false })
  await app.evaluate(() => { window.showSaveFilePicker = undefined })
  await app.click('[data-testid=save-excel]')
  await app.waitForSelector('input[placeholder="예: 홍길동"]', { timeout: 5000 })
  await app.type('input[placeholder="예: 홍길동"]', '스모크교사')
  await app.keyboard.press('Enter')
  let xls = null
  for (let i = 0; i < 40 && !xls; i++) {
    await sleep(250)
    xls = fs.readdirSync(dlDir).find(f => /\.xls$/.test(f))
  }
  check('엑셀 저장(다운로드 폴백) 파일 생성: {이름}-품목내역(통합)_MM월DD일.xls', !!xls && /^스모크교사-품목내역\(통합\)_\d{2}월\d{2}일\.xls$/.test(xls), xls)
  if (xls) {
    const parsed = runNode(path.join(TESTS, 'lib', 'run-excel.mjs'), ['ref', refFile], { jobs: [{ op: 'parse', file: path.join(dlDir, xls) }] })[0]
    const names = parsed.sheets.map(s => s.name)
    const goodsInApp = await app.evaluate(() => window.__store.getState().docs.reduce((n, d) => n + d.rows.filter(r => !r.isShipping).length, 0))
    const items = (parsed.picked && parsed.picked.items) || []
    check('저장 파일을 기존 loadExcelFull로 판독: 품목내역·행정실용 시트, 품목 수 일치', names.includes('품목내역') && names.includes('행정실용') && items.filter(i => !i.isShipping).length === goodsInApp, { names, items: items.length, goodsInApp })
  }

  // ④ 새로고침 → 세션 복원
  await sleep(800) // 영속 디바운스(300ms) 대기
  await app.reload({ waitUntil: 'load' })
  await app.waitForFunction(() => window.__store && window.__store.getState().ready, { timeout: 20000 })
  const st4 = await app.evaluate(() => { const s = window.__store.getState(); return { docs: s.docs.length, q: s.docs[0] && s.docs[0].rows[0].qty, total: s.docs.reduce((n, d) => n + d.rows.length, 0), teacher: s.teacherName } })
  check('새로고침 후 세션 복원(문서·편집 내용·교원명)', st4.docs === 2 && st4.q === 7 && st4.total === expOrderRows + expMhtmlRows + 1 && st4.teacher === '스모크교사', st4)
  await sleep(1000)
  const frame3 = await app.$eval('[data-testid=preview-frame]', f => { try { return f.contentDocument.body.innerText.length } catch (e) { return -1 } }).catch(() => -3)
  check('복원 후 미리보기 재생성', frame3 > 50, frame3)

  // 두 번째 캡처 — 앱 탭이 이미 열려 있으면 새 탭 없이 같은 탭에 추가
  const pagesBefore = (await browser.pages()).length
  await shop.bringToFront()
  const capRes2 = await worker.evaluate(async (u) => {
    const [tab] = await chrome.tabs.query({ url: u.split('?')[0] })
    return await globalThis.pumuiCaptureTab(tab)
  }, orderUrl)
  await app.waitForFunction(() => window.__store.getState().docs.length === 3, { timeout: 15000 }).catch(() => {})
  const pagesAfter = (await browser.pages()).length
  const st5 = await app.evaluate(() => window.__store.getState().docs.length)
  check('두 번째 캡처: 기존 앱 탭 재사용(새 탭 없음)·문서 추가', capRes2.ok && st5 === 3 && pagesAfter === pagesBefore, { capRes2, st5, pagesBefore, pagesAfter })

  // 규칙 없는 페이지 캡처 → 거부 안내(exe와 같은 문구)
  const other = await browser.newPage()
  const plain = `http://127.0.0.1:${port}/plain-page`
  await other.goto(plain, { waitUntil: 'domcontentloaded' })
  const capRes3 = await worker.evaluate(async (u) => {
    const [tab] = await chrome.tabs.query({ url: u })
    return await globalThis.pumuiCaptureTab(tab)
  }, plain)
  await app.waitForFunction(() => !!window.__store.getState().dialog, { timeout: 10000 }).catch(() => {})
  const dlg = await app.evaluate(() => { const d = window.__store.getState().dialog; return d && d.message })
  check('규칙 없는 페이지 캡처 → 거부 안내 대화상자', capRes3.ok && /주문서 상태에서 품의캡쳐/.test(dlg || ''), dlg)
  await app.evaluate(() => window.__store.getState().closeDialog(0))
  const leftover = await app.evaluate(async () => {
    const req = indexedDB.open('pumui-capture')
    const db = await new Promise(r => { req.onsuccess = () => r(req.result) })
    const all = await new Promise(r => { const g = db.transaction('captures').objectStore('captures').getAll(); g.onsuccess = () => r(g.result) })
    return all.map(c => c.status)
  })
  check('거부된 캡처는 IndexedDB에서 삭제(열린 문서 3개분만 보관)', leftover.length === 3 && leftover.every(s => s === 'open'), leftover)

  // ====================================================================
  // 2단계 ① 규칙 깃허브 업데이트 — 로컬 서버가 rules.json을 흉내(적용·다운그레이드·손상) + 재시작 유지 + 실제 GitHub raw 1회
  // ====================================================================
  const appRuleCount0 = await app.evaluate(() => window.__store.getState().rules.length)
  const ruleRes = async (url, silent = false) => app.evaluate(async (u, s) => {
    const st = window.__store.getState()
    st.setRulesUpdateUrl(u)
    await window.__store.getState().checkRuleUpdates(s)
    const S = window.__store.getState()
    return { status: S.ruleUpdateStatus, gm: (S.rules.find(r => r.id === 'gmarket') || {}).name, count: S.rules.length, hasTest: S.rules.some(r => r.id === 'testmall') }
  }, url, silent)
  const rNew = await ruleRes(`http://127.0.0.1:${port}/rules-newer.json`)
  check('규칙 업데이트 적용(로컬 모의 v9.9.9): gmarket 갱신·testmall 신규·규칙 수 +1', rNew.status.ok && !rNew.status.upToDate && rNew.status.remoteVersion === '9.9.9' && /업데이트/.test(rNew.gm) && rNew.hasTest && rNew.count === appRuleCount0 + 1 && rNew.status.invalid === 1, rNew)
  const rOld = await ruleRes(`http://127.0.0.1:${port}/rules-old.json`)
  check('다운그레이드 거부(모의 v1.0.0 ≤ 내장): 적용 없음·기존 갱신 규칙 유지', rOld.status.ok && rOld.status.skipped && rOld.status.upToDate && /업데이트/.test(rOld.gm) && rOld.count === appRuleCount0 + 1, rOld)
  await ruleRes(`http://127.0.0.1:${port}/rules-newer.json`, true)
  const rBadSilent = await ruleRes(`http://127.0.0.1:${port}/rules-corrupt.json`, true)
  check('손상 JSON · 자동(조용한) 확인 실패 → 이전 성공 상태 보존', rBadSilent.status.ok && rBadSilent.status.remoteVersion === '9.9.9' && rBadSilent.count === appRuleCount0 + 1, rBadSilent.status)
  const rBad = await ruleRes(`http://127.0.0.1:${port}/rules-corrupt.json`)
  check('손상 JSON · 수동 확인 → 실패 표시·규칙 변경 없음', !rBad.status.ok && /다운로드 실패/.test(rBad.status.message) && rBad.count === appRuleCount0 + 1, rBad.status)
  const r404 = await ruleRes(`http://127.0.0.1:${port}/rules-missing.json`)
  check('HTTP 404 → "다운로드 실패 (HTTP 404)"', !r404.status.ok && /HTTP 404/.test(r404.status.message), r404.status)
  await ruleRes(`http://127.0.0.1:${port}/rules-newer.json`)
  await app.reload({ waitUntil: 'load' })
  await app.waitForFunction(() => window.__store && window.__store.getState().ready, { timeout: 20000 })
  const rPersist = await app.evaluate(() => { const S = window.__store.getState(); return { gm: (S.rules.find(r => r.id === 'gmarket') || {}).name, hasTest: S.rules.some(r => r.id === 'testmall'), status: S.ruleUpdateStatus, url: S.rulesUpdateUrl } })
  check('재시작(새로고침) 후 받은 규칙·확인 상태·주소 유지(IndexedDB userRules + storage)', /업데이트/.test(rPersist.gm) && rPersist.hasTest && rPersist.status && rPersist.status.remoteVersion === '9.9.9' && /rules-newer/.test(rPersist.url), rPersist)
  // 설정 화면 배너(v1.51.4 규칙): 로컬 버전 없음 → 깃허브(서버) 최신 버전·생성 일시·규칙 수
  await app.evaluate(() => window.__store.getState().setSettingsModal(true))
  await app.waitForSelector('[data-testid=rules-banner-version]', { timeout: 5000 })
  await sleep(800)
  const banner = await app.evaluate(() => ({ v: document.querySelector('[data-testid=rules-banner-version]').textContent, meta: (document.querySelector('[data-testid=rules-banner-meta]') || {}).textContent || '', aiNote: (document.querySelector('[data-testid=ai-section]') || {}).textContent || '' }))
  check('설정 배너: 서버 최신 v9.9.9 · 생성 일시 · 규칙 4종 표시', banner.v === 'v9.9.9' && /생성:/.test(banner.meta) && /규칙 4종/.test(banner.meta), banner)
  check('AI 설정 안내: "키는 이 브라우저에만 저장·선택한 제공사로만 전송" + 이미지 외부 전송 고지', /이 브라우저에만 저장되며 선택한 AI 제공사로만 전송/.test(banner.aiNote) && /이미지는 선택한 AI 제공사로 전송/.test(banner.aiNote), banner.aiNote.slice(0, 120))
  await app.evaluate(() => window.__store.getState().setSettingsModal(false))
  // 실제 GitHub raw — 읽기 전용 GET 1회. 테스트 사본의 host 권한은 127.0.0.1뿐이므로 CORS로만 통과해야 한다
  if (!process.env.SMOKE_OFFLINE) {
    const gh = await app.evaluate(async () => {
      const st = window.__store.getState()
      st.setRulesUpdateUrl('https://raw.githubusercontent.com/parkdongbae-afk/AutoRequisitionGenerator/main/rules.json')
      await window.__store.getState().checkRuleUpdates(false)
      return window.__store.getState().ruleUpdateStatus
    })
    check('실제 GitHub raw rules.json(호스트 권한 없이 CORS로 수신): 버전·생성일·규칙 수', gh && gh.ok && /^\d+\.\d+\.\d+$/.test(gh.remoteVersion || '') && !!gh.remoteGeneratedAt && gh.remoteCount > 0, gh)
  }
  await app.evaluate(async () => {
    // 이후 검증에 영향이 없도록 받은 규칙을 지운다(내장 규칙으로 복귀)
    const req = indexedDB.open('pumui-capture')
    const db = await new Promise(r => { req.onsuccess = () => r(req.result) })
    await new Promise(r => { const t = db.transaction('kv', 'readwrite'); t.objectStore('kv').delete('userRules'); t.oncomplete = r })
  })

  // ====================================================================
  // 2단계 ② AI 이미지 추출 — fetch를 가로챈 스텁(실호출 없음): 3사 요청 형태·즉시 탭→행 채움·키 없음·권한 흐름
  // ====================================================================
  const aiCalls = []
  let aiMode = 'ok'
  const AI_JSON = JSON.stringify({ mallName: '스마트문구', items: [{ name: '소화나무 트리팝 슬라이스 치즈 1.8kg 1개 (100매)', spec: '', option: '', qty: 1, unitPrice: 20555 }], shipping: [{ amount: 3000, label: '기본배송' }] })
  await app.setRequestInterception(true)
  app.on('request', (req) => {
    const u = req.url()
    const isAi = /^https:\/\/(generativelanguage\.googleapis\.com|api\.anthropic\.com|api\.openai\.com)\//.test(u)
    if (!isAi) { req.continue().catch(() => {}); return }
    let body = null
    try { body = JSON.parse(req.postData() || 'null') } catch { body = null }
    aiCalls.push({ url: u, method: req.method(), headers: req.headers(), body })
    const send = (status, obj) => req.respond({ status, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(obj) }).catch(() => {})
    if (aiMode === 'fail') { send(400, { error: { message: 'Invalid image' } }); return }
    if (/generativelanguage/.test(u) && /:generateContent/.test(u)) { setTimeout(() => send(200, { candidates: [{ content: { parts: [{ text: AI_JSON }] } }] }), 1500); return }
    if (/generativelanguage/.test(u) && /\/models\?/.test(u)) { send(200, { models: [{ name: 'models/gemini-3.5-flash-lite', displayName: 'Gemini 3.5 Flash-Lite', supportedGenerationMethods: ['generateContent'] }, { name: 'models/gemini-3.5-pro', displayName: 'Gemini 3.5 Pro', supportedGenerationMethods: ['generateContent'] }, { name: 'models/embedding-001', supportedGenerationMethods: ['embedContent'] }] }); return }
    if (/generativelanguage/.test(u)) { send(200, { displayName: 'Gemini 3.5 Flash-Lite' }); return }
    if (/anthropic/.test(u)) { send(200, { content: [{ type: 'text', text: AI_JSON }] }); return }
    send(200, { choices: [{ message: { content: AI_JSON } }] })
  })
  // 권한 API 스텁 — 실제 권한 프롬프트는 자동화로 누를 수 없어 요청/보유 여부를 기록·제어한다
  const setPerm = (contains, request) => app.evaluate((c, r) => {
    window.__permLog = window.__permLog || []
    chrome.permissions.contains = async (p) => { window.__permLog.push({ op: 'contains', origins: p.origins }); return c }
    chrome.permissions.request = (p) => { window.__permLog.push({ op: 'request', origins: p.origins, activation: navigator.userActivation ? navigator.userActivation.isActive : null }); return Promise.resolve(r) }
  }, contains, request)
  const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
  const pasteImage = () => app.evaluate((b64) => {
    const bin = atob(b64); const u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i)
    const dt = new DataTransfer()
    dt.items.add(new File([u8], 'shot.png', { type: 'image/png' }))
    window.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))
  }, PNG)
  const aiDocs = () => app.evaluate(() => window.__store.getState().docs.filter(d => d.ai).map(d => ({ id: d.id, pending: !!d.aiPending, rows: d.rows.length, mall: d.mallName, image: !!d.image, spec: d.rows[0] && d.rows[0].spec, price: d.rows[0] && d.rows[0].roundedPrice, selected: window.__store.getState().selectedDocId === d.id })))
  const takeDialog = async () => {
    await app.waitForFunction(() => !!window.__store.getState().dialog, { timeout: 8000 }).catch(() => {})
    const m = await app.evaluate(() => { const d = window.__store.getState().dialog; return d && d.message })
    await app.evaluate(() => window.__store.getState().dialog && window.__store.getState().closeDialog(0))
    return m || ''
  }
  await app.evaluate(() => new Promise(r => chrome.storage.local.remove(['aiApiKeyGemini', 'aiApiKeyClaude', 'aiApiKeyOpenai', 'aiProvider'], r)))
  await setPerm(true, true)
  // 키 없음 → 즉시 안내, 탭 생성 없음
  await pasteImage()
  const noKeyMsg = await takeDialog()
  check('AI 키 없음 → 즉시 안내 대화상자·탭 생성 없음·네트워크 호출 없음', /API 키가 저장되어 있지 않습니다/.test(noKeyMsg) && (await aiDocs()).length === 0 && aiCalls.length === 0, noKeyMsg)
  // 설정 UI: Gemini 키 입력 → [💾 저장] 클릭 → 권한 요청(제스처 안) + 키 저장
  await app.evaluate(() => { window.__permLog = []; window.__store.getState().setSettingsModal(true) })
  await app.waitForSelector('[data-testid=ai-key]', { timeout: 5000 })
  await app.type('[data-testid=ai-key]', 'test-gemini-key')
  await app.click('[data-testid=ai-save]')
  await sleep(400)
  const saveState = await app.evaluate(async () => ({ log: window.__permLog, saved: (await chrome.storage.local.get(['aiApiKeyGemini', 'aiProvider', 'aiModelGemini'])), badge: document.querySelector('[data-testid=ai-key-state]').textContent }))
  check('[💾 저장] 클릭 → chrome.permissions.request(Gemini 호스트, 사용자 제스처 활성) + 키·모델 chrome.storage.local 저장', saveState.log.some(l => l.op === 'request' && l.origins[0] === 'https://generativelanguage.googleapis.com/*' && l.activation !== false) && saveState.saved.aiApiKeyGemini === 'test-gemini-key' && saveState.saved.aiModelGemini === 'gemini-3.5-flash-lite' && saveState.badge === '저장됨', saveState)
  // [🔗 연결 확인] — 권한 요청 후 GET models/{m}
  aiCalls.length = 0
  await app.evaluate(() => { window.__permLog = [] })
  await app.click('[data-testid=ai-test]')
  await app.waitForSelector('[data-testid=ai-test-result]', { timeout: 8000 })
  const testRes = await app.evaluate(() => ({ t: document.querySelector('[data-testid=ai-test-result]').textContent, log: window.__permLog }))
  check('[🔗 연결 확인] → 권한 요청 + GET models/gemini-3.5-flash-lite(x-goog-api-key) → ✅ 연결 성공', /연결 성공/.test(testRes.t) && testRes.log.some(l => l.op === 'request') && aiCalls[0] && aiCalls[0].method === 'GET' && /\/v1beta\/models\/gemini-3\.5-flash-lite$/.test(aiCalls[0].url) && aiCalls[0].headers['x-goog-api-key'] === 'test-gemini-key', { testRes, call: aiCalls[0] })
  // [🔄 모델 목록]
  await app.click('[data-testid=ai-models]')
  await app.waitForSelector('[data-testid=ai-models-result]', { timeout: 8000 })
  const modelsRes = await app.evaluate(() => ({ t: document.querySelector('[data-testid=ai-models-result]').textContent, opts: [...document.querySelectorAll('[data-testid=ai-model] option')].map(o => o.value) }))
  check('[🔄 모델 목록] → generateContent 모델 2개로 셀렉트 대체', /2개/.test(modelsRes.t) && modelsRes.opts.includes('gemini-3.5-pro') && !modelsRes.opts.includes('embedding-001'), modelsRes)
  // 권한 거부 시 연결 확인
  await setPerm(false, false)
  await app.click('[data-testid=ai-test]')
  await sleep(500)
  const deniedT = await app.evaluate(() => document.querySelector('[data-testid=ai-test-result]').textContent)
  check('권한 거부 → 연결 확인 중단·안내(네트워크 호출 없이)', /권한이 거부/.test(deniedT), deniedT)
  await app.evaluate(() => window.__store.getState().setSettingsModal(false))
  // 권한 미보유 상태에서 붙여넣기 → 안내, 탭 생성 없음
  aiCalls.length = 0
  await pasteImage()
  const noPermMsg = await takeDialog()
  check('호스트 권한 없음 → 붙여넣기 시 [저장]/[연결 확인]으로 허용하라는 안내·탭 생성 없음', /접속 권한이 허용되지 않았습니다/.test(noPermMsg) && (await aiDocs()).length === 0 && aiCalls.length === 0, noPermMsg)
  // 정상: 붙여넣기 → 즉시 이미지 탭(aiPending) → 응답 후 행 채움
  await setPerm(true, true)
  aiCalls.length = 0
  await pasteImage()
  await sleep(700)
  const mid = await aiDocs()
  const chip = await app.$eval('[data-testid=ai-pending]', e => e.textContent).catch(() => '')
  const imgShown = await app.$('[data-testid=ai-image]').then(Boolean)
  check('붙여넣기 즉시 이미지 탭 생성(aiPending·선택·이미지 미리보기·🤖 추출 중 칩)', mid.length === 1 && mid[0].pending && mid[0].selected && mid[0].image && imgShown && /AI 추출 중/.test(chip), { mid, chip, imgShown })
  await app.waitForFunction(() => window.__store.getState().docs.some(d => d.ai && !d.aiPending), { timeout: 10000 }).catch(() => {})
  const fin = (await aiDocs())[0]
  check('응답 후 같은 탭에 행 채움: 품목 1 + 배송비 1 · 몰 이름 갱신 · 10원 올림(20555→20560) · 규격 폴백(deriveSpec)', fin && !fin.pending && fin.rows === 2 && fin.mall === '스마트문구' && fin.price === 20560 && /kg/.test(fin.spec || ''), fin)
  const gReq = aiCalls.find(c => /:generateContent/.test(c.url))
  check('Gemini 실제 요청 형태(앱 페이지 fetch): POST …/gemini-3.5-flash-lite:generateContent · x-goog-api-key · inlineData image/png', gReq && gReq.method === 'POST' && gReq.headers['x-goog-api-key'] === 'test-gemini-key' && gReq.body.contents[0].parts[0].inlineData.mimeType === 'image/png' && gReq.body.contents[0].parts[0].inlineData.data === PNG, gReq && { url: gReq.url, h: gReq.headers['x-goog-api-key'] })
  const gridRows = await app.$$eval('tbody tr', trs => trs.length)
  // Claude·ChatGPT — 제공사 전환은 설정 저장값으로
  await app.evaluate(() => new Promise(r => chrome.storage.local.set({ aiProvider: 'claude', aiApiKeyClaude: 'test-claude-key', aiModelClaude: 'claude-sonnet-4-5' }, r)))
  aiCalls.length = 0
  await pasteImage()
  await app.waitForFunction(() => window.__store.getState().docs.filter(d => d.ai && !d.aiPending).length >= 2, { timeout: 10000 }).catch(() => {})
  const cReq = aiCalls[0]
  check('Claude 요청: POST /v1/messages · x-api-key · anthropic-version · anthropic-dangerous-direct-browser-access(브라우저 출처 허용 헤더) · 행 채움',
    cReq && cReq.url === 'https://api.anthropic.com/v1/messages' && cReq.headers['x-api-key'] === 'test-claude-key' && cReq.headers['anthropic-version'] === '2023-06-01' && cReq.headers['anthropic-dangerous-direct-browser-access'] === 'true' && cReq.body.messages[0].content[0].source.data === PNG && (await aiDocs())[1].rows === 2,
    cReq && { url: cReq.url, h: cReq.headers })
  await app.evaluate(() => new Promise(r => chrome.storage.local.set({ aiProvider: 'openai', aiApiKeyOpenai: 'test-openai-key' }, r)))
  aiCalls.length = 0
  await pasteImage()
  await app.waitForFunction(() => window.__store.getState().docs.filter(d => d.ai && !d.aiPending).length >= 3, { timeout: 10000 }).catch(() => {})
  const oReq = aiCalls[0]
  check('ChatGPT 요청: POST /v1/chat/completions · Bearer 키 · 기본 모델 gpt-4o · image_url data URL · 행 채움',
    oReq && oReq.url === 'https://api.openai.com/v1/chat/completions' && oReq.headers.authorization === 'Bearer test-openai-key' && oReq.body.model === 'gpt-4o' && oReq.body.messages[0].content[1].image_url.url === `data:image/png;base64,${PNG}` && (await aiDocs())[2].rows === 2,
    oReq && { url: oReq.url, auth: oReq.headers.authorization })
  // API 오류 → 실패 안내, 이미지 탭 유지(aiPending 해제)
  aiMode = 'fail'
  await pasteImage()
  const failMsg = await takeDialog()
  const afterFail = await aiDocs()
  check('API 오류(400) → "AI 추출 실패" 안내 · 이미지 탭 유지 · 진행 표시 해제', /AI 추출 실패/.test(failMsg) && /400/.test(failMsg) && afterFail.length === 4 && !afterFail[3].pending && afterFail[3].rows === 0, { failMsg, afterFail })
  aiMode = 'ok'
  check('AI 행이 우측 품목표에 반영', gridRows >= 2, gridRows)
  await app.evaluate(() => new Promise(r => chrome.storage.local.set({ aiProvider: 'gemini' }, r)))
  // 실패 탭은 닫는다
  await app.evaluate(() => { const s = window.__store.getState(); const d = s.docs.filter(x => x.ai).pop(); s.closeDoc(d.id) })

  // ====================================================================
  // 모달 뷰포트 맞춤 — 창 크기 × 글자 배율에서 설정창·대화상자·이름 입력창이 화면 안에 들어오고
  // 헤더(닫기)와 본문 끝(AI 카드 하단 버튼·안내문)에 닿을 수 있어야 한다(사용자 실측: 1000×1000·배율 1.5에서 상하 잘림)
  // ====================================================================
  {
    const gridScale0 = await app.evaluate(() => window.__store.getState().gridFontScale)
    const fitProbe = () => app.evaluate(() => {
      const W = window.innerWidth, H = window.innerHeight
      const r2 = (r) => ({ t: Math.round(r.top), b: Math.round(r.bottom), l: Math.round(r.left), r: Math.round(r.right) })
      const inside = (r) => r.top >= -0.5 && r.bottom <= H + 0.5 && r.left >= -0.5 && r.right <= W + 0.5 && r.width > 0 && r.height > 0
      const visibleAt = (el) => { // 요소 중심점이 실제로 그 요소(또는 자식)를 가리키는지 = 가려지지 않고 보임
        const r = el.getBoundingClientRect()
        if (!inside(r)) return false
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
        return !!hit && (hit === el || el.contains(hit))
      }
      const title = [...document.querySelectorAll('h2')].find(h => h.textContent.includes('⚙ 설정'))
      const modal = document.querySelector('[data-testid=settings-modal]') || (title && title.closest('.rounded-2xl'))
      const close = document.querySelector('[data-testid=settings-close]') || (title && title.parentElement.querySelector('button'))
      const aiBtn = document.querySelector('[data-testid=ai-test]')
      if (!modal || !close || !aiBtn) return { error: 'modal not found' }
      const mRect = modal.getBoundingClientRect()
      const head = { modal: inside(mRect), close: visibleAt(close), rect: r2(mRect) }
      // 본문 끝까지 스크롤: AI 버튼의 가장 가까운 스크롤 조상(및 그 위 조상들)을 끝으로
      for (let p = aiBtn.parentElement; p; p = p.parentElement) {
        const cs = getComputedStyle(p)
        if (/(auto|scroll)/.test(cs.overflowY) && p.scrollHeight > p.clientHeight) p.scrollTop = p.scrollHeight
      }
      const footer = document.querySelector('[data-testid=settings-footer]')
      const tail = { ai: visibleAt(aiBtn), footer: footer ? inside(footer.getBoundingClientRect()) : null, close: visibleAt(close), modal: inside(modal.getBoundingClientRect()) }
      return { W, H, head, tail }
    })
    const cases = []
    for (const [w, h] of [[1000, 700], [1000, 1000], [480, 600]]) for (const s of [1, 1.5, 3]) cases.push([w, h, s])
    const fails = []
    for (const [w, h, s] of cases) {
      await app.setViewport({ width: w, height: h })
      await app.evaluate((v) => { window.__store.getState().setGridFontScale(v); window.__store.getState().setSettingsModal(true) }, s)
      await app.waitForSelector('[data-testid=ai-test]', { timeout: 5000 })
      await sleep(250)
      const p = await fitProbe()
      const ok = !p.error && p.head.modal && p.head.close && p.tail.ai && p.tail.footer !== false && p.tail.close && p.tail.modal
      if (!ok) fails.push({ vp: `${w}x${h}`, s, p })
      await app.evaluate(() => window.__store.getState().setSettingsModal(false))
      await sleep(100)
    }
    check(`설정창 뷰포트 맞춤(${cases.length}케이스: 1000×700·1000×1000·480×600 × 글자 배율 1.0·1.5·3.0) — 모달 화면 안·닫기 버튼 보임·끝까지 스크롤 시 AI 카드 하단 버튼 보임`, fails.length === 0, fails.length ? fails.slice(0, 3) : `${cases.length}/${cases.length}`)
    // 설정창 닫기 동작 유지: ✕ 버튼 클릭
    await app.setViewport({ width: 1000, height: 700 })
    await app.evaluate(() => window.__store.getState().setSettingsModal(true))
    await app.waitForSelector('[data-testid=ai-test]', { timeout: 5000 })
    await app.evaluate(() => { const t = [...document.querySelectorAll('h2')].find(h => h.textContent.includes('⚙ 설정')); (document.querySelector('[data-testid=settings-close]') || t.parentElement.querySelector('button')).click() })
    await sleep(200)
    check('설정창 ✕ 클릭 → 닫힘', await app.evaluate(() => !window.__store.getState().settingsModal && !document.querySelector('[data-testid=ai-section]')))
    // 대화상자(DialogHost): 긴 메시지라도 화면 안·버튼 접근 가능, Esc 닫기 유지
    const dlgFails = []
    for (const [w, h] of [[1000, 700], [480, 600]]) {
      await app.setViewport({ width: w, height: h })
      await app.evaluate(() => window.__store.setState({ dialog: { title: '긴 안내', message: Array.from({ length: 60 }, (_, i) => `${i + 1}번째 줄 — 긴 메시지 테스트`).join('\n'), buttons: ['확인', '취소'], cancelIndex: 1, resolve: () => {} } }))
      await sleep(200)
      const d = await app.evaluate(() => {
        const W = window.innerWidth, H = window.innerHeight
        const box = document.querySelector('[data-testid=dialog] > div')
        const btn = [...document.querySelectorAll('[data-testid=dialog] button')].pop()
        const r = box.getBoundingClientRect(), b = btn.getBoundingClientRect()
        const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2)
        return { box: r.top >= -0.5 && r.bottom <= H + 0.5 && r.left >= -0.5 && r.right <= W + 0.5, btn: b.top >= 0 && b.bottom <= H && (hit === btn || btn.contains(hit)), rect: [Math.round(r.top), Math.round(r.bottom), Math.round(r.left), Math.round(r.right)] }
      })
      if (!d.box || !d.btn) dlgFails.push({ vp: `${w}x${h}`, d })
      await app.keyboard.press('Escape')
      await sleep(150)
      if (await app.evaluate(() => !!window.__store.getState().dialog)) { dlgFails.push({ vp: `${w}x${h}`, esc: 'not closed' }); await app.evaluate(() => window.__store.setState({ dialog: null })) }
    }
    check('대화상자(긴 메시지) 뷰포트 맞춤·하단 버튼 보임·Esc 닫기 (1000×700·480×600)', dlgFails.length === 0, dlgFails.length ? dlgFails : 'ok')
    // 이름 입력창(TeacherNameModal 원본 재사용 — 래퍼 CSS로 맞춤): 작은 창에서도 화면 안·버튼 접근
    const tnFails = []
    for (const [w, h] of [[1000, 700], [480, 320]]) {
      await app.setViewport({ width: w, height: h })
      await app.evaluate(() => window.__store.getState().setTeacherNameModal(true))
      await app.waitForSelector('input[placeholder="예: 홍길동"]', { timeout: 5000 })
      await sleep(150)
      const t = await app.evaluate(() => {
        const W = window.innerWidth, H = window.innerHeight
        const h2 = [...document.querySelectorAll('h2')].find(x => x.textContent.includes('이름을 입력해 주세요'))
        const box = h2.closest('.rounded-2xl')
        const close = h2.parentElement.querySelector('button')
        const save = [...box.querySelectorAll('button')].find(b => b.textContent.includes('저장 후 엑셀에 저장'))
        const r = box.getBoundingClientRect()
        const inV = (x) => x.top >= -0.5 && x.bottom <= H + 0.5 && x.left >= -0.5 && x.right <= W + 0.5
        const vis = (el) => { const b = el.getBoundingClientRect(); const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return inV(b) && !!hit && (hit === el || el.contains(hit)) }
        const head = { box: inV(r), close: vis(close) }
        for (let p = save.parentElement; p; p = p.parentElement) { const cs = getComputedStyle(p); if (/(auto|scroll)/.test(cs.overflowY) && p.scrollHeight > p.clientHeight) p.scrollTop = p.scrollHeight }
        return { head, save: vis(save), close2: vis(close), box2: inV(box.getBoundingClientRect()), rect: [Math.round(r.top), Math.round(r.bottom), Math.round(r.left), Math.round(r.right)] }
      })
      if (!t.head.box || !t.head.close || !t.save || !t.close2 || !t.box2) tnFails.push({ vp: `${w}x${h}`, t })
      await app.evaluate(() => window.__store.getState().setTeacherNameModal(false))
      await sleep(100)
    }
    check('이름 입력창 뷰포트 맞춤·헤더 닫기·저장 버튼 접근 (1000×700·480×320)', tnFails.length === 0, tnFails.length ? tnFails : 'ok')
    await app.evaluate((v) => window.__store.getState().setGridFontScale(v), gridScale0)
    await app.setViewport({ width: 1600, height: 1000 })
  }

  // ====================================================================
  // 2단계 ③ 품의 개요 작성 — 별도 창(확장 팝업) 열기·메인 데이터 연동·사업관리카드 3단·USE.TXT·참고 자료 UI 없음
  // ====================================================================
  const reqTargetP = browser.waitForTarget(t => t.type() === 'page' && t.url().startsWith(`chrome-extension://${extId}/app.html#requisition`), { timeout: 15000 })
  await app.click('[data-testid=open-requisition]')
  const reqPage = await (await reqTargetP).page()
  const reqErrors = []
  reqPage.on('pageerror', e => reqErrors.push(`pageerror: ${e.message}`))
  reqPage.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|net::ERR_/i.test(m.text())) reqErrors.push(m.text().slice(0, 120)) })
  await reqPage.waitForSelector('[data-testid=requisition-page]', { timeout: 15000 })
  await reqPage.waitForFunction(() => window.__store && window.__store.getState().ready && window.__store.getState().docs.length > 0, { timeout: 10000 })
  const appTotals = await app.evaluate(() => {
    const s = window.__store.getState()
    const rows = s.docs.flatMap(d => d.rows)
    const step = s.roundMode === 'ceil100' ? 100 : s.roundMode === 'ceil1000' ? 1000 : 1
    return { total: rows.reduce((m, r) => m + (r.qty || 0) * (r.isShipping ? (r.roundedPrice || 0) : Math.ceil((r.roundedPrice || 0) / step) * step), 0), count: rows.length, first: (rows.find(r => !r.isShipping) || {}).name }
  })
  const winInfo = await reqPage.evaluate(() => ({ w: window.outerWidth, h: window.outerHeight, title: document.title }))
  check('[품의 개요 작성] → 별도 팝업 창(app.html#requisition) 열림', !!reqPage && winInfo.title === '품의 개요 작성 프로그램', winInfo)
  await reqPage.type('input[placeholder="예: 청소 및 위생용품"]', '청소 및 위생용품')
  await sleep(300)
  const ed1 = await reqPage.$eval('[data-testid=req-editor]', e => e.value)
  const wonFmt = appTotals.total.toLocaleString()
  check(`개요 자동 생성: 제목 치환·소요예산(메인 총액 ${wonFmt}원+한글)·산출내역(첫 품목 외 ${appTotals.count - 1}건)`,
    ed1.includes('2. 청소 및 위생용품 관련 물품을 아래와 같이 구입하고자 합니다.') && ed1.includes(`  다. 소요예산: 금${wonFmt}원(금`) && ed1.includes(`  라. 산출내역: ${appTotals.first} 외 ${appTotals.count - 1}건(품의명세서 참조)`), ed1)
  const cands = await reqPage.$$eval('button', bs => bs.filter(b => /^1\. /.test(b.textContent)).length)
  check('나. 용도 키워드 후보 표시(원본 keywordMatrix)', cands >= 1, cands)
  // 사업관리카드: 파일 선택(테스트는 input 폴백) → 같은 파서로 3단 파싱
  await reqPage.evaluate(() => { window.showOpenFilePicker = undefined; window.showSaveFilePicker = undefined })
  const [chooser2] = await Promise.all([
    reqPage.waitForFileChooser({ timeout: 10000 }),
    reqPage.evaluate(() => [...document.querySelectorAll('button')].find(b => b.textContent.includes('파일 찾기')).click())
  ])
  await chooser2.accept([synthBudget])
  await reqPage.waitForFunction(() => document.querySelectorAll('select').length >= 3, { timeout: 10000 })
  const sel1 = await reqPage.evaluate(() => [...document.querySelectorAll('select')].map(s => [...s.options].map(o => o.textContent)))
  check('사업관리카드 3단 파싱 → 세부사업 3·세부항목·산출내역 셀렉트', sel1[0].length === 3 && sel1[0][0] === '교직원복지' && sel1[2][0] === '일반수용비 - 안심번호서비스', sel1)
  const ed2 = await reqPage.$eval('[data-testid=req-editor]', e => e.value)
  check('가. 내역 = 세부사업-세부항목-산출내역', ed2.includes('  가. 내역: 교직원복지-(통합)교원업무용전화번호운영-일반수용비 - 안심번호서비스'), ed2.split('\n')[2])
  await reqPage.evaluate(() => { const s = document.querySelectorAll('select')[0]; s.value = '1'; s.dispatchEvent(new Event('change', { bubbles: true })) })
  await sleep(300)
  // 메인 데이터 실시간 연동: 메인 탭에서 수량을 바꾸면 개요 총액이 바뀐다(IndexedDB + BroadcastChannel)
  await app.evaluate(() => { const s = window.__store.getState(); const d = s.docs.find(x => x.rows.some(r => !r.isShipping)); const r = d.rows.find(x => !x.isShipping); s.updateRow(d.id, r.key, 'qty', String((r.qty || 0) + 1)) })
  const appTotals2 = await app.evaluate(() => { const s = window.__store.getState(); const step = s.roundMode === 'ceil100' ? 100 : s.roundMode === 'ceil1000' ? 1000 : 1; return s.docs.flatMap(d => d.rows).reduce((m, r) => m + (r.qty || 0) * (r.isShipping ? (r.roundedPrice || 0) : Math.ceil((r.roundedPrice || 0) / step) * step), 0) })
  await reqPage.waitForFunction((t) => document.querySelector('[data-testid=req-editor]').value.includes(`금${t.toLocaleString()}원(금`), { timeout: 5000 }, appTotals2).catch(() => {})
  const ed3 = await reqPage.$eval('[data-testid=req-editor]', e => e.value)
  check('메인 탭 수량 변경 → 품의 개요 창 총액 자동 반영', appTotals2 !== appTotals.total && ed3.includes(`금${appTotals2.toLocaleString()}원(금`), { appTotals2, line: ed3.split('\n').find(l => l.includes('소요예산')) })
  // USE.TXT 저장(다운로드 폴백) — CRLF·UTF-8
  for (const f of fs.readdirSync(dlDir)) if (/^USE.*\.TXT$/i.test(f)) fs.rmSync(path.join(dlDir, f))
  await reqPage.evaluate(() => [...document.querySelectorAll('button')].find(b => b.textContent.includes('품의 개요 파일 저장')).click())
  let useTxt = null
  for (let i = 0; i < 40 && !useTxt; i++) { await sleep(250); useTxt = fs.readdirSync(dlDir).find(f => /^USE.*\.TXT$/i.test(f) && !/crdownload/.test(f)) }
  const useBody = useTxt ? fs.readFileSync(path.join(dlDir, useTxt), 'utf-8') : ''
  check('[💾 품의 개요 파일 저장] → USE.TXT(CRLF·UTF-8·편집 내용 그대로)', !!useTxt && useBody.includes('\r\n') && !/[^\r]\n/.test(useBody) && useBody.replace(/\r\n/g, '\n') === ed3, { useTxt, len: useBody.length })
  await reqPage.evaluate(() => [...document.querySelectorAll('button')].find(b => b.textContent.includes('품의 개요 복사')).click())
  await sleep(300)
  const copyToast = await reqPage.evaluate(() => window.__store.getState().toasts.map(t => t.msg).join(' | '))
  check('[📋 품의 개요 복사] → 클립보드 복사 완료 토스트', /클립보드에 복사/.test(copyToast), copyToast)
  // [📖 예시 자료 참조] 모달 — 작은 창에서도 화면 안·헤더 ✕·하단 [닫기] 보임, 닫기 동작
  {
    const exFails = []
    for (const [w, h] of [[1000, 700], [480, 400]]) {
      await reqPage.setViewport({ width: w, height: h })
      await reqPage.evaluate(() => [...document.querySelectorAll('button')].find(b => b.textContent.includes('예시 자료 참조')).click())
      await sleep(200)
      const e = await reqPage.evaluate(() => {
        const W = window.innerWidth, H = window.innerHeight
        const h3 = [...document.querySelectorAll('h3')].find(x => x.textContent.includes('표준 작성 예시'))
        const box = h3.closest('.rounded-2xl')
        const x = h3.parentElement.querySelector('button')
        const closeBtn = [...box.querySelectorAll('button')].find(b => b.textContent.includes('닫기 (Close)'))
        const inV = (r) => r.top >= -0.5 && r.bottom <= H + 0.5 && r.left >= -0.5 && r.right <= W + 0.5
        const vis = (el) => { const b = el.getBoundingClientRect(); const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return inV(b) && !!hit && (hit === el || el.contains(hit)) }
        return { box: inV(box.getBoundingClientRect()), x: vis(x), close: vis(closeBtn) }
      })
      if (!e.box || !e.x || !e.close) exFails.push({ vp: `${w}x${h}`, e })
      await reqPage.evaluate(() => [...document.querySelectorAll('button')].find(b => b.textContent.includes('닫기 (Close)')).click())
      await sleep(150)
      if (await reqPage.evaluate(() => [...document.querySelectorAll('h3')].some(x => x.textContent.includes('표준 작성 예시')))) exFails.push({ vp: `${w}x${h}`, close: 'not closed' })
    }
    check('예시 자료 모달 뷰포트 맞춤·✕/[닫기] 보임·닫기 동작 (1000×700·480×400)', exFails.length === 0, exFails.length ? exFails : 'ok')
  }
  // 참고 자료(PDF)는 확장에서 제외 — 버튼·목록 UI가 없고 reference/ 리소스도 없어야 한다
  const refUi = await reqPage.evaluate(async () => {
    const buttons = [...document.querySelectorAll('button')].filter(b => b.textContent.includes('참고 자료')).length
    const items = document.querySelectorAll('[data-testid=reference-file]').length
    let indexOk = false
    try { indexOk = (await fetch('reference/index.json', { cache: 'no-store' })).ok } catch { indexOk = false }
    return { buttons, items, indexOk }
  })
  check('참고 자료 UI 없음([📚 참고 자료] 버튼·목록 0, reference/index.json 없음)', refUi.buttons === 0 && refUi.items === 0 && !refUi.indexOk, refUi)
  // 창을 닫았다 다시 열면 저장된 카드·선택 계층 자동 복원(파일 핸들 없음 → 보관된 파싱 결과)
  await reqPage.close()
  const reqTargetP2 = browser.waitForTarget(t => t.type() === 'page' && t.url().startsWith(`chrome-extension://${extId}/app.html#requisition`), { timeout: 15000 })
  await app.click('[data-testid=open-requisition]')
  const reqPage2 = await (await reqTargetP2).page()
  reqPage2.on('pageerror', e => reqErrors.push(`pageerror: ${e.message}`))
  reqPage2.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|net::ERR_/i.test(m.text())) reqErrors.push(m.text().slice(0, 120)) })
  await reqPage2.waitForFunction(() => document.querySelectorAll('select').length >= 3, { timeout: 10000 }).catch(() => {})
  const restoredSel = await reqPage2.evaluate(() => { const s = document.querySelectorAll('select'); return s.length >= 3 ? { b: s[0].selectedOptions[0].textContent, a: s[2].selectedOptions[0].textContent } : null })
  check('다시 열기 → 저장된 사업관리카드·선택 계층(교과활동지원) 자동 복원', restoredSel && restoredSel.b === '교과활동지원' && restoredSel.a === '운영수당 - 상담프로그램 강사수당', restoredSel)
  await reqPage2.close()
  check('품의 개요 창 콘솔 오류 0', reqErrors.length === 0, reqErrors.slice(0, 5))
  await app.setRequestInterception(false)

  await sleep(500)
  check(`앱 페이지 JS 콘솔 오류 0 (리소스 로드 실패 ${appResourceErrors.length}건은 별도 집계)`, appErrors.length === 0, appErrors.slice(0, 5))
  check('서비스워커 콘솔 오류 0', swErrors.length === 0, swErrors.slice(0, 5))
} catch (e) {
  check('스모크 실행 중 예외', false, String((e && e.stack) || e))
} finally {
  await browser.close().catch(() => {})
  server.close()
  try { fs.rmSync(userDataDir, { recursive: true, force: true }) } catch {}
}

const pass = results.filter(r => r.ok).length
console.log(`\n브라우저 스모크: ${pass}/${results.length} 통과 (리소스 로드 실패 로그 ${appResourceErrors.length}건)`)
if (appResourceErrors.length) console.log('  리소스 실패 예시:', appResourceErrors.slice(0, 3))
fs.writeFileSync(path.join(BUILD, 'smoke-browser.json'), JSON.stringify({ at: new Date().toISOString(), pass, total: results.length, results, appResourceErrors: appResourceErrors.slice(0, 50) }, null, 2))
process.exitCode = pass === results.length ? 0 : 1

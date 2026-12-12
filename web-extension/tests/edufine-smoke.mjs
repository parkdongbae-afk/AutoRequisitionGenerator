// [에듀파인 입력] 브라우저 검증 — 실제 K-에듀파인은 인증서 로그인 뒤라 자동화로 열 수 없으므로,
// https://klef.pen.go.kr/keris_ui/main.do 요청을 가로채 '모의 품의등록 화면'을 대신 내려준다.
// 모의 화면은 nexacro의 컴포넌트·데이터셋 API 모양을 흉내 낸 것이라 실제 화면과 구조가 다를 수 있다
// (이 테스트가 보장하는 것: 버튼 → 권한 → 탭 찾기 → 주입 → 결과 안내의 배관과, 화면 인식 규칙 자체의 동작).
// usage: node tests/edufine-smoke.mjs [--no-build]   (샘플 저장소 불필요, CHROME_PATH로 실행 파일 지정 가능)
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import puppeteer from 'puppeteer-core'
import { ROOT, BUILD } from './lib/common.mjs'

const results = []
const check = (name, ok, detail) => { results.push({ name, ok: !!ok }); console.log(`${ok ? 'OK  ' : 'FAIL'} | ${name}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 400)}` : ''}`) }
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

if (!process.argv.includes('--no-build')) {
  const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'build.mjs')], { stdio: 'inherit' })
  if (r.status !== 0) throw new Error('build failed')
}
const DIST = path.join(ROOT, 'dist')
const TEST_DIST = path.join(BUILD, 'dist-test-edufine')
fs.rmSync(TEST_DIST, { recursive: true, force: true })
fs.cpSync(DIST, TEST_DIST, { recursive: true })
// 권한 창은 자동화로 누를 수 없어 테스트 사본에만 에듀파인 호스트 권한을 미리 준다(배포 dist에는 없음)
const man = JSON.parse(fs.readFileSync(path.join(TEST_DIST, 'manifest.json'), 'utf-8'))
man.host_permissions = man.optional_host_permissions.filter(o => /klef\./.test(o))
fs.writeFileSync(path.join(TEST_DIST, 'manifest.json'), JSON.stringify(man, null, 2))

// ---- 모의 화면 ----
const MOCK_NX = `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><title>K-에듀파인</title>
<style>body{font:13px sans-serif} .c{display:inline-block;vertical-align:top;margin:4px} input{width:420px} textarea{width:520px;height:90px} .grid{width:700px;height:120px;border:1px solid #999}</style></head>
<body><div id="mainframe.work.form"></div><script>
class DS {
  constructor(cols) { this.cols = cols; this.rows = []; this.rowposition = -1 }
  getRowCount() { return this.rows.length }
  addRow() { this.rows.push({}); this.rowposition = this.rows.length - 1; return this.rowposition }
  setColumn(r, c, v) { if (!this.cols.includes(c) || !this.rows[r]) return false; this.rows[r][c] = v; return true }
  getColumn(r, c) { return this.rows[r] ? this.rows[r][c] : undefined }
  getColCount() { return this.cols.length }
  getColID(i) { return this.cols[i] }
  set_rowposition(r) { this.rowposition = r }
}
function mkForm(uid) {
  const el = document.getElementById(uid) || document.body.appendChild(Object.assign(document.createElement('div'), { id: uid }))
  const form = { uid, el, components: [], binds: [], objects: {}, lookup(id) { return this.objects[id] } }
  return form
}
function mk(form, type, id, html, extra) {
  const el = document.createElement('div')
  el.id = form.uid + '.' + id
  el.className = 'c'
  el.innerHTML = html
  form.el.appendChild(el)
  const c = Object.assign({ _type_name: type, id, name: id, _unique_id: el.id, _control_element: { handle: el }, visible: true }, extra || {})
  form.components.push(c)
  return c
}
const br = (form) => form.el.appendChild(document.createElement('br'))
function mkGrid(form, id, dsid, head, body) {
  return mk(form, 'Grid', id, '<div class="grid">' + head.map(h => h.text).join(' | ') + '</div>', {
    binddataset: dsid,
    getBindDataset() { return form.objects[dsid] },
    getCellCount(band) { return band === 'head' ? head.length : body.length },
    getCellProperty(band, i, prop) { const c = (band === 'head' ? head : body)[i]; return c ? c[prop] : undefined }
  })
}
const mock = window.__mock = { addClicks: 0, budgetPicked: null, saveClicks: 0 }
// 전에 열어 둔 품의등록 화면(13행 입력됨) — 지금 화면 뒤에 가려져 있다. 이 화면의 표를 잡으면 안 된다
const stale = mkForm('mainframe.old.form')
stale.el.style.cssText = 'position:absolute;top:0;left:0;z-index:-1'
stale.objects.ds_item = new DS(['SEQ', 'ITEM_NM', 'STD', 'UNIT', 'QTY', 'UPRC', 'AMT'])
for (let i = 0; i < 13; i++) { const r = stale.objects.ds_item.addRow(); stale.objects.ds_item.setColumn(r, 'ITEM_NM', '옛 품목 ' + i) }
mkGrid(stale, 'grd_item', 'ds_item',
  [{ text: '순번', col: 0 }, { text: '*내용', col: 1 }, { text: '수량', col: 2 }, { text: '예상단가', col: 3 }],
  [{ text: 'bind:SEQ', col: 0 }, { text: 'bind:ITEM_NM', col: 1 }, { text: 'bind:QTY', col: 2 }, { text: 'bind:UPRC', col: 3 }])
const form = mkForm('mainframe.work.form')
form.el.style.cssText = 'position:relative;background:#fff'
form.objects.ds_bgt = new DS(['BIZ_NM', 'DTL_NM', 'ACCT_NM', 'CALC'])
mock.pickBudget = () => { const r = form.objects.ds_bgt.addRow(); form.objects.ds_bgt.setColumn(r, 'BIZ_NM', '학교운영지원'); form.objects.ds_bgt.setColumn(r, 'DTL_NM', '행정실운영') }
form.objects.ds_master = new DS(['TITLE', 'SUMRY'])
form.objects.ds_master.addRow()
form.objects.ds_item = new DS(['SEQ', 'ITEM_NM', 'STD', 'UNIT', 'QTY', 'UPRC', 'AMT'])
mk(form, 'Static', 'sta_scr', '<b>품의등록</b>', { text: '품의등록' }); br(form)
mk(form, 'Static', 'sta_title', '<span>제목</span>', { text: '제목' })
mk(form, 'Edit', 'edt_title', '<input id="mainframe.work.form.edt_title:input">', { set_value(v) { this.value = v; document.getElementById('mainframe.work.form.edt_title:input').value = v } }); br(form)
mk(form, 'Static', 'sta_sum', '<span>개요</span>', { text: '개요' })
mk(form, 'TextArea', 'txa_sum', '<textarea id="mainframe.work.form.txa_sum:textarea"></textarea>', { set_value(v) { this.value = v; document.getElementById('mainframe.work.form.txa_sum:textarea').value = v } }); br(form)
form.binds.push({ compid: 'edt_title', propid: 'value', datasetid: 'ds_master', columnid: 'TITLE' }, { compid: 'txa_sum', propid: 'value', datasetid: 'ds_master', columnid: 'SUMRY' })
mk(form, 'Button', 'btn_budget', '<button>예산선택</button>', { text: '예산선택', click() { setTimeout(openBudget, 300) } }); br(form)
mkGrid(form, 'grd_bgt', 'ds_bgt', [{ text: '상태', col: 0 }, { text: '세부사업', col: 1 }, { text: '세부항목', col: 2 }, { text: '원가통계비목', col: 3 }, { text: '산출내역', col: 4 }], [{ text: '', col: 0 }, { text: 'bind:BIZ_NM', col: 1 }, { text: 'bind:DTL_NM', col: 2 }, { text: 'bind:ACCT_NM', col: 3 }, { text: 'bind:CALC', col: 4 }]); br(form)
const sub = mkForm('mainframe.work.form.divAuth2.form')
form.el.appendChild(sub.el); sub.el.style.display = 'inline-block'
form.components.push({ _type_name: 'Div', id: 'divAuth2', name: 'divAuth2', _unique_id: 'mainframe.work.form.divAuth2', _control_element: { handle: sub.el }, visible: true, form: sub })
mk(sub, 'Button', 'btnRowAdit', '<button>행추가</button>', { text: '행추가', click() { mock.addClicks++; const r = form.objects.ds_item.addRow(); form.objects.ds_item.setColumn(r, 'SEQ', r + 1) } })
form.objects.dsUnit = new DS(['cd', 'nm']); for (const [c, n] of [['01', '개'], ['02', '박스'], ['03', '건']]) { const i = form.objects.dsUnit.addRow(); form.objects.dsUnit.setColumn(i, 'cd', c); form.objects.dsUnit.setColumn(i, 'nm', n) }
mk(form, 'Button', 'btn_save', '<button>저장</button>', { text: '저장', click() { mock.saveClicks++ } }); br(form)
mkGrid(form, 'grd_item', 'ds_item',
  [{ text: '순번', col: 0 }, { text: '*내용', col: 1 }, { text: '규격', col: 2 }, { text: '단위', col: 3 }, { text: '수량', col: 4 }, { text: '예상단가', col: 5 }, { text: '*예상금액', col: 6 }],
  [{ text: 'bind:SEQ', col: 0 }, { text: 'bind:ITEM_NM', col: 1, edittype: 'text' }, { text: 'bind:STD', col: 2 }, { text: 'bind:UNIT', col: 3, edittype: 'combo', combodataset: 'dsUnit', combocodecol: 'cd', combodatacol: 'nm' }, { text: 'bind:QTY', col: 4 }, { text: 'bind:UPRC', col: 5 }, { text: 'bind:AMT', col: 6 }])
const popups = []
function openBudget() {
  const pf = mkForm('popup.budget.form')
  const ds = pf.objects.ds_bg = new DS(['CHK', 'BIZ_NM', 'DTL_NM', 'ACCT_NM', 'CALC'])
  for (const r of [['교직원복지', '(통합)교원업무용전화번호운영', '일반수용비', '안심번호서비스'], ['교과활동지원', '(목적)두드림학교운영', '운영수당', '상담프로그램 강사수당'], ['교과활동지원', '(목적)두드림학교운영', '일반수용비', '교구 구입']]) {
    const i = ds.addRow(); ds.setColumn(i, 'BIZ_NM', r[0]); ds.setColumn(i, 'DTL_NM', r[1]); ds.setColumn(i, 'ACCT_NM', r[2]); ds.setColumn(i, 'CALC', r[3])
  }
  ds.rowposition = 0
  mkGrid(pf, 'grd_bg', 'ds_bg',
    [{ text: '선택', col: 0 }, { text: '세부사업', col: 1 }, { text: '세부항목', col: 2 }, { text: '원가통계비목', col: 3 }, { text: '산출내역', col: 4 }],
    [{ text: 'bind:CHK', col: 0, edittype: 'checkbox', displaytype: 'checkboxcontrol' }, { text: 'bind:BIZ_NM', col: 1 }, { text: 'bind:DTL_NM', col: 2 }, { text: 'bind:ACCT_NM', col: 3 }, { text: 'bind:CALC', col: 4 }])
  mk(pf, 'Button', 'btn_ok', '<button>확인</button>', { text: '확인', click() { mock.budgetPicked = Object.assign({ row: ds.rowposition }, ds.rows[ds.rowposition]) } })
  popups.push({ form: pf })
}
window.nexacro = { getApplication() { return { mainframe: { form: stale, frame: { form } } } }, getPopupFrames() { return popups } }
// 실제 에듀파인처럼 같은 nexacro 객체를 함께 쓰는 내부 프레임 — 입력이 프레임마다 실행되면 두 번 들어간다
const inner = document.createElement('iframe'); inner.style.cssText = 'width:10px;height:10px;border:0'; document.body.appendChild(inner); inner.contentWindow.nexacro = window.nexacro
</script></body></html>`
const MOCK_EMPTY = '<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><title>K-에듀파인</title></head><body><ul><li>품의등록</li><li>품의목록</li></ul><p>메인 화면</p></body></html>'
const MOCK_DOM = '<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><title>K-에듀파인</title></head><body><table><tr><th>제목</th><td><input id="t" style="width:400px"></td></tr><tr><th>개요</th><td><textarea id="o" style="width:400px;height:80px"></textarea></td></tr></table></body></html>'
const EDU_URL = 'https://klef.pen.go.kr/keris_ui/main.do'

const chrome = findChrome()
if (!chrome) { console.error('Chrome for Testing/Chromium 실행 파일을 찾지 못했습니다 (CHROME_PATH 지정 필요)'); process.exit(3) }
console.log(`browser: ${chrome}`)
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pumui-edufine-'))
const dlDir = path.join(BUILD, 'edufine-downloads')
fs.rmSync(dlDir, { recursive: true, force: true })
fs.mkdirSync(dlDir, { recursive: true })
const browser = await puppeteer.launch({
  executablePath: chrome,
  headless: process.env.HEADFUL ? false : true,
  userDataDir,
  args: [`--disable-extensions-except=${TEST_DIST}`, `--load-extension=${TEST_DIST}`, '--no-first-run', '--no-default-browser-check', '--window-size=1600,1000'],
  defaultViewport: { width: 1600, height: 1000 }
})
const errors = []
try {
  const swTarget = await browser.waitForTarget(t => t.type() === 'service_worker' && t.url().endsWith('/background.js'), { timeout: 20000 })
  const extId = new URL(swTarget.url()).host
  const app = await browser.newPage()
  app.on('pageerror', e => errors.push(String(e)))
  app.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()) })
  await app.goto(`chrome-extension://${extId}/app.html`, { waitUntil: 'domcontentloaded' })
  await app.waitForFunction(() => window.__store && window.__store.getState().ready, { timeout: 20000 })
  const cdp = await app.createCDPSession()
  await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dlDir })
  await app.evaluate(() => {
    window.__store.setState({ docs: [{ id: 'd1', mallName: '테스트몰', itemCount: 2, rows: [
      { key: 'k1', name: 'A4 복사용지', spec: '80g 2500매', unit: '박스', qty: 3, roundedPrice: 24950, isShipping: false },
      { key: 'k2', name: '보드마카', spec: '흑색 12자루', unit: '타', qty: 2, roundedPrice: 8800, isShipping: false },
      { key: 'k3', name: '배송비', spec: '', unit: '건', qty: 1, roundedPrice: 3000, isShipping: true }
    ] }] })
  })
  const dialogText = async (page) => {
    await page.waitForSelector('[data-testid=dialog-message]', { timeout: 15000 })
    return page.$eval('[data-testid=dialog-message]', e => e.textContent)
  }
  const dialogClick = async (page, label) => {
    await page.evaluate((label) => { [...document.querySelectorAll('[data-testid=dialog] button')].find(b => b.textContent.trim() === label).click() }, label)
    await sleep(200)
  }
  check('하단 상태바에 [에듀파인 입력] 버튼 표시([엑셀에 저장] 다음)', await app.evaluate(() => {
    const bs = [...document.querySelectorAll('footer button')].map(b => b.textContent.trim())
    return bs.indexOf('에듀파인 입력') === bs.indexOf('엑셀에 저장') + 1 && bs.includes('품의 개요 작성')
  }))

  // ① 에듀파인 탭 없음
  await app.bringToFront()
  await app.click('[data-testid=send-edufine]')
  const m1 = await dialogText(app)
  check('에듀파인 탭 없음 → "품의등록 창을 열어 주세요" 안내', /품의등록 창이 열려 있지 않습니다/.test(m1) && /\[품의등록\] 화면을 열어/.test(m1), m1.slice(0, 60))
  await dialogClick(app, '확인')

  // ② 에듀파인은 열렸지만 품의등록 화면이 아님(메뉴에 글자만 있음)
  const edu = await browser.newPage()
  let variant = MOCK_EMPTY
  await edu.setRequestInterception(true)
  edu.on('request', r => (r.url().startsWith('https://klef.pen.go.kr/') ? r.respond({ status: 200, contentType: 'text/html; charset=utf-8', body: variant }) : r.abort()).catch(() => {}))
  await edu.goto(EDU_URL, { waitUntil: 'domcontentloaded' })
  await app.bringToFront()
  await app.click('[data-testid=send-edufine]')
  const m2 = await dialogText(app)
  const b2 = await app.$$eval('[data-testid=dialog] button', bs => bs.map(b => b.textContent.trim()))
  check('품의등록 화면 아님 → 같은 안내 + [화면 진단 파일 저장] 제공', /품의등록 창이 열려 있지 않습니다/.test(m2) && b2.includes('화면 진단 파일 저장'), b2)
  await dialogClick(app, '닫기')

  // ③ 모의 품의등록 화면 → 품목 입력
  variant = MOCK_NX
  await edu.goto(EDU_URL, { waitUntil: 'domcontentloaded' })
  await app.bringToFront()
  await app.click('[data-testid=send-edufine]')
  const m3a = await dialogText(app)
  const st3a = await edu.evaluate(() => ({ n: window.nexacro.getApplication().mainframe.frame.form.objects.ds_item.rows.length, adds: window.__mock.addClicks, old: window.nexacro.getApplication().mainframe.form.objects.ds_item.rows.length }))
  check('예산내역이 비어 있음 → "예산선택을 먼저 해주세요" 안내, 품목은 넣지 않음(가려진 옛 화면의 13행은 세지 않음)', /예산선택을 먼저 해주세요/.test(m3a) && !/이미 \d+행/.test(m3a) && st3a.n === 0 && st3a.adds === 0 && st3a.old === 13, { m3a: m3a.slice(0, 40), st3a })
  await dialogClick(app, '닫기')
  await edu.evaluate(() => window.__mock.pickBudget())
  await app.click('[data-testid=send-edufine]')
  const m3 = await dialogText(app)
  const st3 = await edu.evaluate(() => ({ rows: window.nexacro.getApplication().mainframe.frame.form.objects.ds_item.rows, mock: window.__mock }))
  check('품목내역 3행 입력(머리글 *내용·규격·단위 콤보 코드·수량·예상단가·금액) + 목록에 없는 단위는 비움', /품목 3행 입력/.test(m3) && st3.rows.length === 3
    && st3.rows[0].ITEM_NM === 'A4 복사용지' && st3.rows[0].STD === '80g 2500매' && st3.rows[0].UNIT === '02' && st3.rows[0].AMT === 74850 && st3.rows[1].UNIT === undefined && /단위 1행은/.test(m3) && st3.rows[0].QTY === 3 && st3.rows[0].UPRC === 24950
    && st3.rows[2].ITEM_NM === '배송비' && st3.rows[2].UPRC === 3000, { m3: m3.slice(0, 40), rows: st3.rows })
  check('내부 프레임이 같은 화면 객체를 써도 한 번만 입력: [행추가] 3회 · [저장]은 누르지 않음', st3.mock.addClicks === 3 && st3.mock.saveClicks === 0 && st3.rows[1].SEQ === 2, st3.mock)
  check('결과 안내에 "저장은 자동으로 누르지 않습니다" 고지', /저장·결재요청은 자동으로 누르지 않습니다/.test(m3))
  await dialogClick(app, '닫기')

  // ④ 단가 올림 선택 반영 + 이미 입력된 행이 있을 때 확인
  await app.evaluate(() => window.__store.setState({ roundMode: 'ceil100' }))
  await app.click('[data-testid=send-edufine]')
  const m4 = await dialogText(app)
  check('이미 3행 있음 → 추가 여부 확인', /이미 3행이 입력되어 있습니다/.test(m4) && /3행을 추가/.test(m4), m4.slice(0, 50))
  await dialogClick(app, '추가')
  await sleep(600)
  const m4b = await dialogText(app)
  const st4 = await edu.evaluate(() => window.nexacro.getApplication().mainframe.frame.form.objects.ds_item.rows.map(r => [r.ITEM_NM, r.UPRC]))
  check('뒤에 3행 추가(총 6행) · 백원 올림 단가(24950→25000) · 배송비는 올림 제외', /품목 3행 입력/.test(m4b) && st4.length === 6 && st4[3][1] === 25000 && st4[5][1] === 3000, st4)
  await dialogClick(app, '닫기')
  await app.evaluate(() => window.__store.setState({ roundMode: 'ceil10' }))

  // ⑤ 품의 개요 창: 버튼 → 제목·개요
  const req = await browser.newPage()
  req.on('pageerror', e => errors.push(String(e)))
  await req.goto(`chrome-extension://${extId}/app.html#requisition`, { waitUntil: 'domcontentloaded' })
  await req.waitForSelector('[data-testid=req-send-edufine]', { timeout: 20000 })
  check('품의 개요 창에 [에듀파인 입력] 버튼 표시([품의 개요 복사] 다음)', await req.evaluate(() => {
    const bs = [...document.querySelectorAll('button')].map(b => b.textContent.trim())
    return bs.indexOf('🏫 에듀파인 입력') === bs.indexOf('📋 품의 개요 복사') + 1
  }))
  await req.type('input[placeholder="예: 청소 및 위생용품"]', '청소 및 위생용품')
  await sleep(400)
  const editor = await req.$eval('[data-testid=req-editor]', e => e.value)
  await req.bringToFront()
  await req.click('[data-testid=req-send-edufine]')
  const m5 = await dialogText(req)
  const st5 = await edu.evaluate(() => {
    const f = window.nexacro.getApplication().mainframe.frame.form
    return { title: f.objects.ds_master.rows[0].TITLE, sum: f.objects.ds_master.rows[0].SUMRY, input: document.getElementById('mainframe.work.form.edt_title:input').value, ta: document.getElementById('mainframe.work.form.txa_sum:textarea').value }
  })
  check('제목 = "입력 제목 + 품의 유형" (화면 입력칸 + 묶인 데이터)', st5.title === '청소 및 위생용품 물품 구입' && st5.input === st5.title && /제목 입력/.test(m5), st5.title)
  check('개요 = 4. Live Editor 내용 그대로(줄바꿈 포함)', st5.sum === editor && st5.ta === editor && editor.includes('\n') && /개요 입력/.test(m5), editor.slice(0, 40))
  await dialogClick(req, '닫기')

  // ⑥ 예산 선택(3번에서 고른 세부사업·세부항목·산출내역) — 선택 창 열기 → 행 선택 → 확인
  await req.evaluate(() => { chrome.permissions.request = async () => true })
  const call = (payload) => req.evaluate((payload) => { window.__store.getState().sendOverviewToEdufine(payload) }, payload)
  await call({ title: '', overview: '', budget: { business: '교과활동지원', item: '(목적)두드림학교운영', account: '운영수당', detail: '상담프로그램 강사수당' } })
  const m6 = await dialogText(req)
  const st6 = await edu.evaluate(() => window.__mock)
  check('예산 선택: 세부사업·세부항목·통계비목이 모두 맞는 행 체크 후 [확인]', /예산 선택/.test(m6) && st6.budgetPicked && st6.budgetPicked.row === 1 && st6.budgetPicked.CHK === 1 && st6.saveClicks === 0, { m6: m6.slice(0, 30), picked: st6.budgetPicked })
  await dialogClick(req, '닫기')
  await call({ title: '', overview: '', budget: { business: '없는사업', item: '없는항목', account: '일반수용비', detail: '' } })
  const m6b = await dialogText(req)
  check('예산 목록에 없는 사업 → 선택하지 않고 직접 선택 안내', /찾지 못했습니다/.test(m6b) && /⚠️/.test(m6b), m6b.slice(0, 60))
  await dialogClick(req, '닫기')

  // ⑦ Shift+클릭 → 화면 진단 파일(값 제외)
  await app.bringToFront()
  await app.keyboard.down('Shift')
  await app.click('[data-testid=send-edufine]')
  await app.keyboard.up('Shift')
  let diagFile = null
  for (let i = 0; i < 40 && !diagFile; i++) { await sleep(250); diagFile = fs.readdirSync(dlDir).find(f => /^에듀파인_화면진단_.*\.json$/.test(f)) }
  const diagRaw = diagFile ? fs.readFileSync(path.join(dlDir, diagFile), 'utf-8') : ''
  const diag = diagRaw ? JSON.parse(diagRaw) : null
  const fr = diag && diag.tabs[0].frames[0]
  check('화면 진단 파일 저장: 프레임워크·표 머리글·묶인 컬럼·버튼 수집', !!fr && fr.framework === 'nexacro' && fr.diag.grids.some(g => g.head.some(h => h.text === '내용') && g.dsCols.includes('ITEM_NM')) && fr.diag.components.some(c => c.text === '행추가'), diagFile)
  check('진단 파일에 입력된 값(품명·제목·개요)이 들어가지 않음', !!diagRaw && !diagRaw.includes('복사용지') && !diagRaw.includes('청소 및 위생용품') && !diagRaw.includes('보드마카'))

  // ⑧ nexacro가 아닌 일반 화면(입력칸만) → 제목·개요는 DOM으로 입력
  variant = MOCK_DOM
  await edu.goto(EDU_URL, { waitUntil: 'domcontentloaded' })
  await edu.evaluate(() => { window.__ev = []; for (const id of ['t', 'o']) for (const ev of ['input', 'change']) document.getElementById(id).addEventListener(ev, () => window.__ev.push(id + ':' + ev)) })
  await call({ title: '도서 구입', overview: '1. 관련\n2. 내용', budget: null })
  const m8 = await dialogText(req)
  const st8 = await edu.evaluate(() => ({ t: document.getElementById('t').value, o: document.getElementById('o').value, ev: window.__ev }))
  check('일반 입력칸 화면: 제목·개요 입력 + input/change 이벤트 발생', st8.t === '도서 구입' && st8.o === '1. 관련\n2. 내용' && st8.ev.includes('t:input') && st8.ev.includes('o:change') && /제목 입력/.test(m8), st8)
  await dialogClick(req, '닫기')
  await app.bringToFront()
  await app.click('[data-testid=send-edufine]')
  const m8b = await dialogText(app)
  check('품목 표가 없는 화면 → 품목은 입력하지 않고 안내', /품의등록 창이 열려 있지 않습니다/.test(m8b), m8b.slice(0, 40))
  await dialogClick(app, '닫기')

  check('앱·품의 개요 창 콘솔 오류 0', errors.length === 0, errors.slice(0, 5))
} catch (e) {
  check('실행 중 예외', false, String((e && e.stack) || e))
} finally {
  await browser.close().catch(() => {})
  try { fs.rmSync(userDataDir, { recursive: true, force: true }) } catch {}
}
const failed = results.filter(r => !r.ok)
console.log(`\n${results.length - failed.length}/${results.length} 통과`)
process.exit(failed.length ? 1 : 0)

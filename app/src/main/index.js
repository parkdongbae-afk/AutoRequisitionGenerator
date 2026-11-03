import { app, BrowserWindow, ipcMain, dialog, protocol, shell, net, clipboard, screen, nativeTheme } from 'electron'
import path from 'node:path'
import fs from 'node:fs'
import crypto from 'node:crypto'
import * as cheerio from 'cheerio'
import { execFile, spawn } from 'node:child_process'
import { promisify } from 'node:util'
import { loadDocument, getDoc, removeDoc, reextract, updateRows, listDocIds, rewriteCssUrls } from './lib/docstore.js'
import { aiExtractImage, aiTestConnection, resolveAiConfig, rowsFromAiResult, geminiListModels } from './lib/ai-extract.js'
import { allRules, saveUserRule, deleteUserRule, ruleById, renameRule, builtin, builtinRulesVersion } from './lib/rules.js'
import { readExcelRows, appendRows, createNewWorkbook, loadExcelFull, writeAdminSheet } from './lib/excel.js'
import { startReceiver } from './lib/receiver.js'
import { PICKER_SCRIPT } from './lib/picker.js'
import { BROWSER_DATA, findBookmarkFiles, addBookmarkToFront, readCaptureBookmarkCount, isCaptureBookmarkAtFront, listBrowserProfiles, ensureBookmarksFile } from './lib/bookmarks.js'
import { buildBookmarklet } from './lib/bookmarklet.js'
import { buildMhtmlFromHtml } from './lib/mhtmlsave.js'
import { parseMhtml, smartDecode } from './lib/mhtml.js'
import { parseBudgetCard } from './lib/budgetcard.js'
import { resolveRepoRoot, runAdminFlow, adminSelfTest, listMalls, deleteMall, readRulesVersion, registerBuiltinRules } from './lib/admin.js'

const execFileAsync = promisify(execFile)

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app-mhtml',
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true }
  }
])

let mainWindow = null
let requisitionWindow = null

// 앱 버전 — SUMMARY.MD 버전 체계를 따른다(package.json 버전은 업데이트가 누락되어 왔다)
const APP_VERSION = '1.51.4'

// 뷰어를 항상 라이트로 고정 — Windows 다크모드에서 미리보기(쇼핑몰 CSS의
// prefers-color-scheme 다크 전환)가 검게 렌더되는 것을 막는다(v1.47.14)
nativeTheme.themeSource = 'light'

// 캡처 문서를 모든 창(메인+품의 개요 창)에 전달 — 별도 창에서도 실시간 반영
function broadcastDoc(doc) {
  for (const w of [mainWindow, requisitionWindow]) {
    if (w && !w.isDestroyed()) w.webContents.send('mhtml-received', doc)
  }
}
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json')

function getSettings() {
  try {
    return JSON.parse(fs.readFileSync(settingsFile(), 'utf-8'))
  } catch {
    return {}
  }
}

function setSetting(key, value) {
  const s = getSettings()
  s[key] = value
  fs.mkdirSync(path.dirname(settingsFile()), { recursive: true })
  fs.writeFileSync(settingsFile(), JSON.stringify(s, null, 2), 'utf-8')
}

// AI 이미지 추출(v1.51.0) — 저장된 설정(aiProvider·키·모델)로 붙여넣은 스크린샷을 파싱한다.
// IPC(ai-extract-image)와 E2E aiCheck가 함께 쓰므로 모듈 스코프에 둔다.
async function aiExtractFromSettings({ dataBase64, mime }) {
  const cfg = resolveAiConfig(getSettings())
  if (cfg.missing) {
    return { error: 'AI API 키가 저장되어 있지 않습니다.\n\n[⚙ 설정] → "🤖 AI 이미지 추출"에서 사용할 제공사의 API 키를 저장한 뒤 다시 시도해 주세요.' }
  }
  try {
    return await aiExtractImage({ provider: cfg.provider, apiKey: cfg.apiKey, model: cfg.model, imageBase64: dataBase64, mime })
  } catch (e) {
    return { error: String(e.message || e) }
  }
}

function extensionFolder() {
  if (app.isPackaged) {
    const src = path.join(process.resourcesPath, 'extension')
    const dst = path.join(app.getPath('userData'), 'extension')
    try {
      fs.mkdirSync(dst, { recursive: true })
      // icons/ 같은 하위 폴더까지 복사해야 매니페스트의 아이콘 경로가 유지된다
      copyTree(src, dst)
    } catch {}
    return dst
  }
  return path.join(app.getAppPath(), 'extension')
}

// 하위 폴더 포함 재귀 복사(extensionFolder·run-extension-v2·자동 선택 설치 공용)
function copyTree(src, dst) {
  fs.mkdirSync(dst, { recursive: true })
  for (const f of fs.readdirSync(src)) {
    const s = path.join(src, f)
    const d = path.join(dst, f)
    if (fs.statSync(s).isDirectory()) copyTree(s, d)
    else fs.copyFileSync(s, d)
  }
}

// extension_auto(확장 자동 설치 도구) 소스 위치. portable exe는 extraResources를
// %TEMP%에 풀어 쓰는데, 실행 중 재실행으로 재추출이 겹치면 그 폴더가 순간적으로
// 비워진다(v1.49.7 실측 — resources에 app.asar만 남음). userData 영구 캐시를
// 유지해 resources가 비었을 때 폴백으로 쓴다.
function extensionAutoSource() {
  const packaged = app.isPackaged
    ? path.join(process.resourcesPath, 'extension_auto')
    : path.join(app.getAppPath(), '..', 'extension_auto')
  if (fs.existsSync(path.join(packaged, 'install_and_run.bat'))) return packaged
  const cache = path.join(app.getPath('userData'), 'extension_auto')
  if (fs.existsSync(path.join(cache, 'install_and_run.bat'))) return cache
  return null
}

// 시작 시 resources의 extension_auto를 userData 캐시로 동기화 — resources가 있을 때만 갱신
function cacheExtensionAuto() {
  if (!app.isPackaged) return
  const src = path.join(process.resourcesPath, 'extension_auto')
  if (!fs.existsSync(path.join(src, 'install_and_run.bat'))) return
  const cache = path.join(app.getPath('userData'), 'extension_auto')
  try {
    fs.rmSync(cache, { recursive: true, force: true })
    copyTree(src, cache)
  } catch {}
}

// 물품 자동 선택 확장 소스 위치 — resources 사본이 없으면 userData 사본으로 폴백
function autoSelectExtensionSource() {
  const packaged = app.isPackaged
    ? path.join(process.resourcesPath, 'extension-autoselect')
    : path.join(app.getAppPath(), 'extension-autoselect')
  if (fs.existsSync(path.join(packaged, 'manifest.json'))) return packaged
  const cache = path.join(app.getPath('userData'), 'extension-autoselect')
  if (fs.existsSync(path.join(cache, 'manifest.json'))) return cache
  return null
}

function manualFile() {
  if (app.isPackaged) {
    const dst = path.join(app.getPath('userData'), 'manual.pdf')
    try {
      const src = path.join(process.resourcesPath, 'resources', 'manual.pdf')
      if (fs.existsSync(src)) fs.copyFileSync(src, dst)
      if (fs.existsSync(dst)) return dst
    } catch {}
    return path.join(process.resourcesPath, 'resources', 'manual.pdf')
  }
  return path.join(app.getAppPath(), 'resources', 'manual.pdf')
}

function adminManualFile() {
  if (app.isPackaged) {
    const dst = path.join(app.getPath('userData'), 'admin-manual.pdf')
    try {
      const src = path.join(process.resourcesPath, 'resources', 'admin-manual.pdf')
      if (fs.existsSync(src)) fs.copyFileSync(src, dst)
      if (fs.existsSync(dst)) return dst
    } catch {}
    return path.join(process.resourcesPath, 'resources', 'admin-manual.pdf')
  }
  return path.join(app.getAppPath(), 'resources', 'admin-manual.pdf')
}

function cleanupInbox() {
  // inbox 보관기간 경과 캡처 자동 삭제(2026-09-25 사용자 요구) — 기본 5일, 0이면 기능 끔
  const inbox = globalThis.__inboxDir
  if (!inbox || !fs.existsSync(inbox)) return
  const days = Number(getSettings().inboxRetentionDays === undefined ? 5 : getSettings().inboxRetentionDays)
  if (!Number.isFinite(days) || days <= 0) return
  const cutoff = Date.now() - days * 86400000
  let removed = 0
  for (const f of fs.readdirSync(inbox)) {
    if (!/\.(mhtml|html|htm)$/i.test(f)) continue
    const p = path.join(inbox, f)
    try {
      if (fs.statSync(p).mtimeMs >= cutoff) continue
      fs.unlinkSync(p)
      removed++
      const side = p.replace(/\.(mhtml|html|htm)$/i, '') + '.url.txt'
      if (fs.existsSync(side)) fs.unlinkSync(side)
    } catch {}
  }
  if (removed) console.log(`[inbox] 보관기간(${days}일) 경과 캡처 ${removed}개 삭제`)
}

const RUN_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run'
const RUN_NAME = 'AutoRequisitionGenerator'

async function regRun(args) {
  try {
    const { stdout } = await execFileAsync('reg.exe', args)
    return { ok: true, stdout: String(stdout || '') }
  } catch (e) {
    return { ok: false, err: String((e && e.stderr) || e.message || e) }
  }
}

function startupTarget() {
  // portable exe는 %TEMP%에 풀려 실행되므로 process.execPath 대신 원본 실행파일 위치를 등록
  const dir = process.env.PORTABLE_EXECUTABLE_DIR
  if (dir && fs.existsSync(dir)) {
    try {
      const exes = fs.readdirSync(dir).filter(f => /\.exe$/i.test(f))
      const hit = exes.find(f => /품의|Portable|AutoRequisition/i.test(f))
      if (hit) return `"${path.join(dir, hit)}"`
    } catch {}
  }
  return `"${process.execPath}"`
}

// 품의 개요 작성 프로그램 — 화면 어디든 이동 가능한 별도 OS 창(frameless, 제목 표시줄 드래그)
function createRequisitionWindow() {
  if (requisitionWindow && !requisitionWindow.isDestroyed()) {
    requisitionWindow.focus()
    return
  }
  requisitionWindow = new BrowserWindow({
    width: 1024,
    height: 920,
    minWidth: 700,
    minHeight: 600,
    frame: false,
    backgroundColor: '#FFFFFF',
    title: '품의 개요 작성 프로그램',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false
    }
  })
  if (process.env.ELECTRON_RENDERER_URL) {
    requisitionWindow.loadURL(process.env.ELECTRON_RENDERER_URL + '#requisition')
  } else {
    requisitionWindow.loadFile(path.join(__dirname, '../renderer/index.html'), { hash: 'requisition' })
  }
  requisitionWindow.on('closed', () => { requisitionWindow = null })
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1500,
    height: 950,
    minWidth: 640,
    minHeight: 700,
    title: '자동 품의 요구 생성기',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  if (process.env.ELECTRON_RENDERER_URL) {
    mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'))
  }

  // 시작 시 최대화(v1.48.0) — 표와 미리보기를 넓게 쓰기 위한 기본 창 상태
  mainWindow.maximize()

  mainWindow.webContents.setVisualZoomLevelLimits(1, 1)
  mainWindow.webContents.on('zoom-changed', (_e, dir) => {
    try {
      mainWindow.webContents.setZoomFactor(1)
      if (dir) useStoreToastZoomLocked()
    } catch {}
  })
  mainWindow.webContents.on('did-finish-load', () => {
    try { mainWindow.webContents.setZoomFactor(1) } catch {}
  })
}

function useStoreToastZoomLocked() {
  if (mainWindow) {
    mainWindow.webContents.executeJavaScript('window.__store && window.__store.getState().toast("앱 화면 배율은 고정입니다 (뷰어 확대/축소 버튼 사용)", "info")').catch(() => {})
  }
}

function serveDoc(url) {
  const u = new URL(url)
  const docId = u.hostname
  const doc = getDoc(docId)
  if (!doc) return new Response('doc not found', { status: 404 })
  const pathname = decodeURIComponent(u.pathname.replace(/^\//, ''))
  if (!pathname) {
    let html = doc.html
    if (doc.sourceUrl && /^https?:/i.test(doc.sourceUrl)) {
      const baseTag = `<base href="${doc.sourceUrl.replace(/"/g, '&quot;')}">`
      if (/<head[^>]*>/i.test(html)) html = html.replace(/<head[^>]*>/i, m => m + baseTag)
      else if (/<html[^>]*>/i.test(html)) html = html.replace(/<html[^>]*>/i, m => m + baseTag)
      else html = baseTag + html
    }
    const measure = `<script>(function(){function rep(){try{parent.postMessage({type:'doc-size',height:Math.max(document.documentElement.scrollHeight,document.body?document.body.scrollHeight:0),width:Math.max(document.documentElement.scrollWidth,document.body?document.body.scrollWidth:0)},'*')}catch(e){}}rep();window.addEventListener('load',rep);setTimeout(rep,500);setTimeout(rep,2000);new MutationObserver(rep).observe(document.documentElement,{childList:true,subtree:true,attributes:true});setInterval(rep,600)})()</script>`
    // 문서 높이는 외부 스크롤 컨테이너의 sizer가 담당하므로 iframe 자체 스크롤바는 숨긴다 —
    // 축소 시 내부+외부 스크롤바가 동시에 보이는 이중 스크롤 문제 방지
    const noScroll = `<style>html::-webkit-scrollbar,body::-webkit-scrollbar{width:0!important;height:0!important;display:none!important}html{scrollbar-width:none!important;-ms-overflow-style:none!important}</style>`
    // 캡처 시점 V체크를 뷰어에 그대로 재현 — MHTML은 checked 프로퍼티를 직렬화하지 않으므로
    // 박제된 data-arge-checked(익스텐션/북마크릿)·data-selected(쿠팡)를 로드 시 프로퍼티로 복원한다.
    // 원본 마크업의 checked 속성(defaultChecked)과 실제 상태가 어긋나 엉뚱한 항목이 체크로 보이는 것도 방지.
    const checkedState = `<script>(function(){try{document.querySelectorAll('input[type=checkbox][data-arge-checked]').forEach(function(el){el.checked=el.getAttribute('data-arge-checked')==='true'});document.querySelectorAll('[data-selected]').forEach(function(el){var on=el.getAttribute('data-selected')==='true';el.querySelectorAll('input[type=checkbox]').forEach(function(c){c.checked=on})})}catch(e){}})()</script>`
    const pan = `<script>(function(){var pan=null;function send(t,d){try{parent.postMessage(Object.assign({type:t},d||{}),'*')}catch(e){}}window.addEventListener('mousedown',function(e){if(e.button===1||e.button===2){pan=e.button;e.preventDefault();send('pan-start')}else if(pan!==null){pan=null;send('pan-end')}},true);window.addEventListener('mousemove',function(e){if(pan!==null)send('pan-move',{dx:e.movementX||0,dy:e.movementY||0})},true);window.addEventListener('mouseup',function(e){if(pan!==null){pan=null;send('pan-end')}},true);window.addEventListener('contextmenu',function(e){if(pan!==null)e.preventDefault()},true);window.addEventListener('auxclick',function(e){if(e.button===1)e.preventDefault()},true);window.addEventListener('blur',function(){if(pan!==null){pan=null;send('pan-end')}});window.addEventListener('wheel',function(e){send('doc-wheel',{dy:e.deltaY||0,x:e.clientX||0,y:e.clientY||0});e.preventDefault()},{passive:false,capture:true})})()</script>`
    if (u.searchParams.get('picker') === '1') {
      const inject = `<script>${PICKER_SCRIPT}</script>` + checkedState + pan + noScroll + measure
      if (/<\/body>/i.test(html)) html = html.replace(/<\/body>/i, inject + '</body>')
      else html += inject
    } else {
      const inject = checkedState + pan + noScroll + measure
      if (/<\/body>/i.test(html)) html = html.replace(/<\/body>/i, inject + '</body>')
      else html += inject
    }
    return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } })
  }
  const idx = parseInt(pathname, 10)
  if (Number.isNaN(idx) || !doc.parts[idx]) return new Response('part not found', { status: 404 })
  const part = doc.parts[idx]
  let ct = part.contentType || 'application/octet-stream'
  const partCharset = /charset\s*=\s*"?([^";\s]+)"?/i.exec(part.rawContentType || '')?.[1] || null
  if (ct.startsWith('text/css')) {
    const css = rewriteCssUrls(smartDecode(part.data, partCharset), docId, doc.parts, part.contentLocation || doc.sourceUrl)
    return new Response(css, { headers: { 'Content-Type': 'text/css; charset=utf-8' } })
  }
  if (ct.startsWith('text/')) {
    const text = smartDecode(part.data, partCharset)
    return new Response(text, { headers: { 'Content-Type': `${ct}; charset=utf-8` } })
  }
  return new Response(part.data, { headers: { 'Content-Type': ct } })
}

const pickMhtmlFiles = async (win) => {
  const r = await dialog.showOpenDialog(win, {
    title: 'MHTML/HTML 파일 선택',
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: '캡처 파일', extensions: ['mhtml', 'mht', 'html', 'htm'] }]
  })
  return r.canceled ? [] : r.filePaths
}

const pickMhtmlFolder = async (win) => {
  const r = await dialog.showOpenDialog(win, {
    title: '캡처 파일 폴더 선택',
    properties: ['openDirectory']
  })
  if (r.canceled || !r.filePaths.length) return []
  const dir = r.filePaths[0]
  return fs.readdirSync(dir)
    .filter(f => /\.(mhtml?|html?)$/i.test(f))
    .sort()
    .map(f => path.join(dir, f))
}

async function runE2E() {
  const results = []
  let dir = null
  if (process.env.E2E_DIR) {
    const cand = path.resolve(app.getAppPath(), process.env.E2E_DIR)
    if (fs.existsSync(cand)) dir = cand
  }
  if (!dir) {
    let probe = app.getAppPath()
    for (let i = 0; i < 4 && !dir; i++) {
      const cand = path.join(probe, '..', 'shoping_cart')
      if (fs.existsSync(cand)) dir = cand
      else probe = path.join(probe, '..')
    }
  }
  if (!dir) dir = 'shoping_cart'
  const files = fs.readdirSync(dir).filter(f => /\.mhtml?$/i.test(f))
  const allFiles = [...files]
  const loadedDocs = []
  const newDir = path.join(dir, 'new')
  if (fs.existsSync(newDir)) {
    for (const f of fs.readdirSync(newDir).filter(f => /\.mhtml?$/i.test(f))) allFiles.push(path.join('new', f))
  }
  for (const f of allFiles) {
    try {
      const doc = loadDocument(path.join(dir, f))
      loadedDocs.push(doc)
      results.push({ fileName: f, mall: doc.mallName, items: doc.itemCount, shipping: doc.shippingFee, err: doc.error || null, specs: doc.rows.filter(r => !r.isShipping).slice(0, 4).map(r => `${r.name.slice(0, 18)} => ${r.spec || '(빈칸)'}`) })
    } catch (e) {
      results.push({ fileName: f, mall: 'ERROR', items: 0, shipping: null, err: String(e.message || e) })
    }
  }
  let coupangCheckedOk = null
  const testOkNew = path.join(dir, '..', 'test_OK', 'new')
  if (fs.existsSync(testOkNew)) {
    const f = fs.readdirSync(testOkNew).find(x => /쿠팡/i.test(x) && /\.mhtml?$/i.test(x))
    if (f) {
      try {
        const doc = loadDocument(path.join(testOkNew, f))
        const itemRows = doc.rows.filter(r => !r.isShipping)
        const sum = itemRows.reduce((s, r) => s + r.roundedPrice * r.qty, 0)
        coupangCheckedOk = doc.ruleId === 'coupang' && itemRows.length === 4 && sum === 251770
        results.push({ fileName: `test_OK/new/${f}`, mall: doc.mallName, items: doc.itemCount, shipping: doc.shippingFee, err: doc.error || null, checkedOnly: coupangCheckedOk })
      } catch (e) {
        coupangCheckedOk = false
      }
    }
  }

  const docAny = listDocIds()[0]
  let protocolOk = null
  let pickerServed = null
  let checkedScriptOk = null
  if (docAny) {
    try {
      const res = await net.fetch(`app-mhtml://${docAny}/`)
      const body = await res.text()
      protocolOk = res.status === 200 && body.length > 1000
      checkedScriptOk = body.includes('data-arge-checked') && body.includes('data-selected')
      const pres = await net.fetch(`app-mhtml://${docAny}/?picker=1`)
      const pbody = await pres.text()
      pickerServed = pres.status === 200 && pbody.includes('picker-select') && pbody.includes('doc-size')
    } catch (e) {
      protocolOk = `ERR: ${e.message}`
    }
  }
  let cssPartCheck = null
  let shotInfo = null
  if (docAny) {
    try {
      const doc = getDoc(docAny)
      const checks = []
      for (let i = 0; i < doc.parts.length; i++) {
        if (!(doc.parts[i].contentType || '').startsWith('text/css')) continue
        const res = await net.fetch(`app-mhtml://${docAny}/${i}`)
        const body = await res.text()
        checks.push({ idx: i, status: res.status, len: body.length, head: body.slice(0, 50).replace(/\s+/g, ' ') })
      }
      cssPartCheck = checks
    } catch (e) {
      cssPartCheck = `ERR: ${e.message}`
    }
    if (process.env.E2E_SHOT) {
      try {
        for (let i = 0; i < 20; i++) {
          try {
            if (await mainWindow.webContents.executeJavaScript('!!(window.__store)')) break
          } catch {}
          await new Promise(r => setTimeout(r, 500))
        }
        broadcastDoc(loadedDocs[0])
        await new Promise(r => setTimeout(r, 4500))
        const img = await mainWindow.webContents.capturePage()
        const buf = img.toPNG()
        fs.writeFileSync(process.env.E2E_SHOT, buf)
        shotInfo = { saved: process.env.E2E_SHOT, bytes: buf.length }
        // 프레임 내부 렌더링 상태 수치 검증 (스타일시트 적용 수, li 가로/세로 배치, 폰트)
        let frames = []
        try { frames = mainWindow.webContents.mainFrame.frames || [] } catch {}
        if (!frames.length) { try { frames = mainWindow.webContents.mainFrame.framesInSubtree || [] } catch {} }
        shotInfo.frameUrls = frames.map(f => String(f.url || '').slice(0, 60))
        const vf = frames.find(f => String(f.url || '').startsWith('app-mhtml://') && !String(f.url || '').includes('picker=1'))
        if (vf) {
          shotInfo.renderCheck = await vf.executeJavaScript(`(() => {
            const sheets = [...document.styleSheets].map(s => { try { return { href: (s.href || 'inline').slice(-46), rules: s.cssRules.length } } catch (e) { return { href: (s.href || 'inline').slice(-46), err: String(e.message).slice(0, 40) } } })
            const lis = [...document.querySelectorAll('ul li')]
            let horizontalNav = null
            if (lis.length >= 2) {
              const a = lis[0].getBoundingClientRect(), b = lis[1].getBoundingClientRect()
              horizontalNav = Math.abs(a.top - b.top) < Math.min(a.height || 1, b.height || 1) / 2
            }
            return { sheets, liCount: lis.length, horizontalNav, fontFamily: getComputedStyle(document.body).fontFamily.slice(0, 40) }
          })()`)
        }
      } catch (e) {
        shotInfo = `ERR: ${e.message}`
      }
    }
  }

  let receiverCheck = null
  if (globalThis.__receiverPort) {    try {
      const base = `http://127.0.0.1:${globalThis.__receiverPort}`
      const ping = await net.fetch(`${base}/ping`)
      const pingJson = JSON.parse(await ping.text())
      const bmInfo = JSON.parse(await (await net.fetch(`${base}/bookmark-info`)).text())
      const install = await net.fetch(`${base}/install`)
      const installHtml = await install.text()
      const sampleHtml = '<!DOCTYPE html><html><head><meta charset="utf-8"><title>t</title></head><body><ul class="list__goods-view"><li class="list-item"><div class="box__goods-info product__list"><div class="box__info"><div class="box__goods-name"><a class="text__goods-name"><span class="text__item-name">E2E테스트상품</span></a></div><div class="box__option"></div><div class="box__sum"><span class="text__title">수량</span><span class="text__sum--number">2개</span></div></div><div class="box__couponwrap"><span class="format-price"><strong class="text__value">2,000</strong><span class="text__unit">원</span></span></div></div></li></ul></body></html>'
      const post = await net.fetch(`${base}/html`, {
        method: 'POST',
        headers: { 'Content-Type': 'text/html', 'X-Filename': encodeURIComponent('e2e테스트.html'), 'X-Source-Url': encodeURIComponent('https://checkout.gmarket.co.kr/ko/pc/checkout?e2e=1') },
        body: sampleHtml
      })
      const postJson = JSON.parse(await post.text())
      const inboxFile = postJson.file
      const captured = inboxFile ? loadDocument(inboxFile, { sourceUrl: 'https://checkout.gmarket.co.kr/ko/pc/checkout?e2e=1' }) : null
      receiverCheck = {
        ping: pingJson.ok === true,
        bookmarkInfo: bmInfo.ok === true && bmInfo.name === '🛒품의캡처' && String(bmInfo.url).startsWith('javascript:'),
        install: install.status === 200 && installHtml.includes('품의'),
        capture: !!captured && captured.mallName === 'G마켓' && captured.rows.length === 1 && captured.rows[0].name === 'E2E테스트상품' && captured.rows[0].qty === 2
      }
    } catch (e) {
      receiverCheck = `ERR: ${e.message}`
    }
  }
  // 채널 검사 회귀(2026-09-25 네이버 장바구니 전면 거부 사고): summarize가 captureChannel을
  // 실어 보내야 확장 캡처가 거부되지 않는다 — 메타 유/무 양쪽을 실제 loadDocument로 검증한다
  let channelCheck = null
  try {
    const chDir = fs.mkdtempSync(path.join(app.getPath('temp'), 'arge-ch-'))
    const chHtml = (withMeta) => `<!DOCTYPE html><html><head>${withMeta ? '<meta name="arge-channel" content="extension">' : ''}<title>장바구니</title></head><body><div class="product--x"><button role="checkbox" aria-checked="true">V</button><span class="title--y">채널테스트상품</span><input class="number--q" value="1"><em class="price--p">10,000원</em></div></body></html>`
    const withMetaFile = path.join(chDir, 'with-meta.html')
    const noMetaFile = path.join(chDir, 'no-meta.html')
    fs.writeFileSync(withMetaFile, chHtml(true), 'utf-8')
    fs.writeFileSync(noMetaFile, chHtml(false), 'utf-8')
    const withMetaDoc = loadDocument(withMetaFile, { sourceUrl: 'https://shopping.naver.com/cart?e2e=1' })
    const noMetaDoc = loadDocument(noMetaFile, { sourceUrl: 'https://shopping.naver.com/cart?e2e=1' })
    channelCheck = {
      withMeta: withMetaDoc && withMetaDoc.captureChannel,
      withoutMeta: noMetaDoc ? (noMetaDoc.captureChannel === null ? 'null' : noMetaDoc.captureChannel) : 'no-doc',
      naverRule: withMetaDoc && withMetaDoc.ruleId
    }
    fs.rmSync(chDir, { recursive: true, force: true })
  } catch (e) {
    channelCheck = `ERR: ${e.message}`
  }
  // 쿠팡 CDN Referer 회귀(2026-09-25 실측: assets.coupangcdn.com CSS는 Referer 없으면 403) —
  // buildMhtmlFromHtml이 출처 페이지를 Referer로 보내 CSS 파트를 MHTML에 담는지 검증한다.
  // 외부 네트워크가 막힌 환경에선 skip으로 기록해 실패로 세지 않는다.
  let refererCheck = null
  try {
    const coupHtml = '<!DOCTYPE html><html><head><link rel="stylesheet" href="https://assets.coupangcdn.com/front/purchase-next/_next/static/css/360793cddbbfbbfa.css"></head><body><p>referer-check</p></body></html>'
    const coupBuf = await buildMhtmlFromHtml(coupHtml, 'https://cart.coupang.com/')
    const coupParsed = parseMhtml(coupBuf)
    const cssParts = coupParsed.parts.filter(p => /text\/css/.test(p.contentType || '')).length
    refererCheck = { cssParts, ok: cssParts > 0 }
  } catch (e) {
    refererCheck = { skip: true, err: String(e.message || e) }
  }
  // 관리자 모듈(v1.20.0) 자가검증 — 저장소 루트 탐지 + 소스 규칙 조립이 rules.json과 일치하는지
  let adminCheck = null
  try {
    adminCheck = adminSelfTest()
  } catch (e) {
    adminCheck = { ok: false, err: String(e.message || e) }
  }
  const tmpXls = path.join(app.getPath('temp'), 'e2e_품목내역.xls')
  if (fs.existsSync(tmpXls)) fs.unlinkSync(tmpXls)
  createNewWorkbook(tmpXls)
  const appendRes = appendRows(tmpXls, [
    { name: 'E2E 품목', spec: '', unit: '개', qty: 2, price: 1570 },
    { name: '배송비', spec: '', unit: '식', qty: 1, price: 3000 }
  ])
  const readBack = readExcelRows(tmpXls)
  const excelOk = readBack.rows.length === 2 && readBack.rows[0][3] === 2 && readBack.rows[0][4] === 1570

  const tmpAgg = path.join(app.getPath('temp'), 'e2e_shipping_agg.xls')
  if (fs.existsSync(tmpAgg)) fs.unlinkSync(tmpAgg)
  createNewWorkbook(tmpAgg)
  appendRows(tmpAgg, [
    { name: 'E2E 품목', spec: '', unit: '개', qty: 1, price: 1000 },
    { name: '배송비', spec: '', unit: '식', qty: 1, price: 3000, isShipping: true },
    { name: '배송비', spec: '', unit: '식', qty: 2, price: 3000, isShipping: true },
    { name: '배송비', spec: '', unit: '식', qty: 1, price: 4000, isShipping: true }
  ])
  const aggBack = readExcelRows(tmpAgg)
  const shippingAggOk = aggBack.rows.length === 3
    && aggBack.rows[1][0] === '배송비' && aggBack.rows[1][3] === 3 && aggBack.rows[1][4] === 3000
    && aggBack.rows[2][0] === '배송비' && aggBack.rows[2][3] === 1 && aggBack.rows[2][4] === 4000

  const fullLoad = loadExcelFull(tmpAgg)
  const excelLoadOk = !!(fullLoad.picked
    && fullLoad.picked.items.length === 3
    && fullLoad.picked.items[0].name === 'E2E 품목' && fullLoad.picked.items[0].qty === 1
    && fullLoad.picked.items[1].isShipping === true && fullLoad.picked.items[1].qty === 3 && fullLoad.picked.items[1].roundedPrice === 3000
    && fullLoad.picked.items[2].isShipping === true && fullLoad.picked.items[2].qty === 1 && fullLoad.picked.items[2].roundedPrice === 4000)

  createNewWorkbook(tmpAgg)
  appendRows(tmpAgg, [
    { name: 'E2E 품목', spec: '', unit: '개', qty: 1, price: 1000 },
    { name: '배송비', spec: '', unit: '식', qty: 1, price: 3000, isShipping: true },
    { name: '배송비', spec: '', unit: '식', qty: 2, price: 3000, isShipping: true },
    { name: '배송비', spec: '', unit: '식', qty: 1, price: 4000, isShipping: true }
  ], { backup: false })
  const replaceBack = readExcelRows(tmpAgg)
  const excelReplaceOk = replaceBack.rows.length === 3

  const rendererCheck = await new Promise((resolve) => {
    const errs = []
    const onConsole = (_e, level, message) => {
      if (level >= 3) errs.push(String(message).slice(0, 200))
    }
    mainWindow.webContents.on('console-message', onConsole)
    const done = async () => {
      await new Promise(r => setTimeout(r, 2000))
      try {
        const state = await mainWindow.webContents.executeJavaScript(
          "(() => ({ rootChildren: (document.getElementById('root')||{children:[]}).children.length, hasHeader: !!document.querySelector('header'), footer: (document.querySelector('footer')||{textContent:''}).textContent.slice(0,160), tableCols: document.querySelectorAll('thead th').length }))()"
        )
        resolve({ errs: errs.slice(0, 5), ...state })
      } catch (e) {
        resolve({ errs: errs.slice(0, 5), fatal: String(e && e.message || e) })
      }
    }
    if (mainWindow.webContents.isLoadingMainFrame()) {
      mainWindow.webContents.once('did-finish-load', done)
    } else {
      done()
    }
    setTimeout(() => resolve({ errs: errs.slice(0, 5), fatal: 'did-finish-load timeout' }), 30000)
  })

  const mappingCheck = await new Promise((resolve) => {
    const done = async () => {
      try {
        const started = await mainWindow.webContents.executeJavaScript("window.__store && window.__store.getState().startMapping().then(() => 'ok')")
        if (started !== 'ok') { resolve({ started: false }); return }

        const sampleHtml = '<!DOCTYPE html><html><head><meta charset="utf-8"><title>mapping</title></head><body><ul class="list__goods-view"><li class="list-item"><div class="box__goods-info product__list"><div class="box__info"><div class="box__goods-name"><a class="text__goods-name"><span class="text__item-name">매핑테스트상품</span></a></div><div class="box__option"></div><div class="box__sum"><span class="text__title">수량</span><span class="text__sum--number">3개</span></div></div><div class="box__couponwrap"><span class="format-price"><strong class="text__value">5,000</strong><span class="text__unit">원</span></span></div></div></li></ul></body></html>'
        const mapFile = path.join(app.getPath('temp'), 'e2e-mapping-capture.html')
        fs.writeFileSync(mapFile, sampleHtml, 'utf-8')
        const doc = loadDocument(mapFile, { sourceUrl: 'https://maptest-mall.example.co.kr/order' })
        broadcastDoc(doc)

        await new Promise(r => setTimeout(r, 3000))
        const st1 = await mainWindow.webContents.executeJavaScript("(() => { const m = window.__store.getState().mapping; return { waiting: m.waiting, captured: !!m.capturedDocId, step: m.step } })()")

        let frames = []
        try { frames = mainWindow.webContents.mainFrame.frames || [] } catch {}
        if (!frames.length) { try { frames = mainWindow.webContents.mainFrame.framesInSubtree || [] } catch {} }
        // 매핑 모달 iframe만 picker=1 — 좌측 뷰어 iframe(picker=0)을 잘못 고르지 않게
        const target = frames.find(f => String(f.url || '').startsWith('app-mhtml://') && String(f.url || '').includes('picker=1'))
        if (!target) { resolve({ started: true, ...st1, frame: 'not-found', frames: frames.map(f => String(f.url).slice(0, 40)) }); return }

        await target.executeJavaScript("document.querySelector('div.box__goods-info').click()")
        await new Promise(r => setTimeout(r, 500))
        // v1.6.13부터 행 클릭 후 단계가 자동 진행되지 않는다 — [다음] 버튼과 동일한 액션 호출
        await mainWindow.webContents.executeJavaScript("window.__store && window.__store.getState().setMappingStep('name')")
        await new Promise(r => setTimeout(r, 300))
        const st2 = await mainWindow.webContents.executeJavaScript("(() => { const m = window.__store.getState().mapping; return { rowSel: !!m.rowSelector, step: m.step } })()")

        await target.executeJavaScript("document.querySelector('.text__item-name').click()")
        await new Promise(r => setTimeout(r, 500))
        const st3 = await mainWindow.webContents.executeJavaScript("(() => { const m = window.__store.getState().mapping; return { namePick: !!(m.picks.name && m.picks.name.sampleText), nameText: m.picks.name ? m.picks.name.sampleText : '' } })()")

        resolve({
          started: true,
          waiting: st1.waiting === false && st1.captured === true,
          frame: 'ok',
          rowClick: st2.rowSel === true && st2.step === 'name',
          nameClick: st3.namePick === true && st3.nameText.includes('매핑테스트상품')
        })
      } catch (e) {
        resolve({ started: true, err: String(e && e.message || e) })
      }
    }
    if (mainWindow.webContents.isLoadingMainFrame()) mainWindow.webContents.once('did-finish-load', done)
    else done()
    setTimeout(() => resolve({ fatal: 'mapping timeout' }), 40000)
  })

  // AI 이미지 뷰(v1.51.1) — 휠 줌·우클릭 pan이 일반 문서 뷰와 동일하게 동작하는지 실측
  const aiViewCheck = await new Promise((resolve) => {
    const done = async () => {
      try {
        const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1200"><rect width="1600" height="1200" fill="#ffffff"/><text x="40" y="60" font-size="40" fill="#333">AI E2E</text></svg>'
        const image = 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64')
        await mainWindow.webContents.executeJavaScript(`(() => {
          const st = window.__store
          st.setState({ docs: [{ id: 'ai-e2e', fileName: 'AI추출_E2E', sourceUrl: '', mallName: 'AI E2E', ruleId: null, ai: true, image: ${JSON.stringify(image)}, itemCount: 1, shippingFee: null, rows: [{ key: 'e2e-ai-1', name: 'AI테스트품목', spec: '', unit: '개', qty: 1, unitPrice: 1000, roundedPrice: 1000, isShipping: false }] }], selectedDocId: 'ai-e2e', zoom: 1 })
          return 'ok'
        })()`)
        await new Promise(r => setTimeout(r, 600))
        const wheel = await mainWindow.webContents.executeJavaScript(`(async () => {
          const el = document.querySelector('div[class*="EAECEF"]')
          if (!el) return { err: 'no-el' }
          const before = window.__store.getState().zoom
          el.dispatchEvent(new WheelEvent('wheel', { deltaY: -120, bubbles: true, cancelable: true }))
          await new Promise(r => setTimeout(r, 400))
          const after = window.__store.getState().zoom
          return { before, after }
        })()`)
        const pan = await mainWindow.webContents.executeJavaScript(`(async () => {
          const el = document.querySelector('div[class*="EAECEF"]')
          if (!el) return { err: 'no-el' }
          window.__store.setState({ zoom: 1.8 })
          await new Promise(r => setTimeout(r, 300))
          const before = { x: el.scrollLeft, y: el.scrollTop }
          el.dispatchEvent(new MouseEvent('mousedown', { button: 2, clientX: 400, bubbles: true, cancelable: true }))
          await new Promise(r => setTimeout(r, 100))
          const ov = document.querySelector('div.cursor-grabbing')
          if (!ov) return { err: 'no-overlay' }
          ov.dispatchEvent(new MouseEvent('mousemove', { clientX: 400, bubbles: true }))
          ov.dispatchEvent(new MouseEvent('mousemove', { clientX: 340, bubbles: true }))
          ov.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))
          await new Promise(r => setTimeout(r, 200))
          return { before, after: { x: el.scrollLeft, y: el.scrollTop } }
        })()`)
        resolve({
          aiDocSelected: await mainWindow.webContents.executeJavaScript("window.__store.getState().selectedDocId === 'ai-e2e'"),
          wheelZoom: !wheel.err && wheel.after !== wheel.before && wheel.after > wheel.before,
          pan: !pan.err && pan.after && (pan.after.x - pan.before.x) === 60
        })
      } catch (e) {
        resolve({ err: String(e && e.message || e) })
      }
    }
    if (mainWindow.webContents.isLoadingMainFrame()) mainWindow.webContents.once('did-finish-load', done)
    else done()
    setTimeout(() => resolve({ fatal: 'aiView timeout' }), 40000)
  })

  // AI 붙여넣기 흐름(v1.51.2) — 실제 API 대신 핸들러를 스텁으로 교체해 결정적으로 검증한다.
  // ① 붙여넣기 즉시 이미지 탭 생성(aiPending) ② 완료 후 같은 탭에 행 채움 + 규격 폴백(deriveSpec)
  const aiPasteCheck = await (async () => {
    try {
      setSetting('aiApiKeyGemini', 'e2e-fake-key')
      ipcMain.removeHandler('ai-extract-image')
      const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="#ffffff"/></svg>'
      const image = 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64')
      ipcMain.handle('ai-extract-image', () => new Promise(resolve => setTimeout(() => resolve({
        mallName: '스마트문구',
        items: [{ name: '소화나무 트리팝 슬라이스 치즈 1.8kg 1개 (100매)', spec: '', option: '', qty: 1, unitPrice: 20560 }],
        shipping: [{ amount: 3000, label: '기본배송' }]
      }), 3000)))
      await mainWindow.webContents.executeJavaScript(`(() => { window.__store.setState({ mapping: null }); window.__store.getState().aiExtract(${JSON.stringify(image)}); return 'fired' })()`)
      await new Promise(r => setTimeout(r, 800))
      const mid = await mainWindow.webContents.executeJavaScript(`(() => {
        const a = window.__store.getState().docs.filter(x => x.ai)
        const d = a[a.length - 1]
        return d ? { found: true, pending: !!d.aiPending, selected: window.__store.getState().selectedDocId === d.id, hasImage: !!d.image } : { found: false }
      })()`)
      let fin = null
      for (let i = 0; i < 24; i++) {
        await new Promise(r => setTimeout(r, 500))
        fin = await mainWindow.webContents.executeJavaScript(`(() => {
          const a = window.__store.getState().docs.filter(x => x.ai)
          const d = a[a.length - 1]
          return d ? { gone: false, pending: !!d.aiPending, rows: d.rows.length, mall: d.mallName } : { gone: true }
        })()`)
        if (fin.gone || !fin.pending) break
      }
      ipcMain.removeHandler('ai-extract-image')
      ipcMain.handle('ai-extract-image', (_e, payload) => aiExtractFromSettings(payload || {}))
      return {
        immediateDoc: !!(mid && mid.found && mid.pending && mid.selected && mid.hasImage),
        rowsFilled: !!(fin && !fin.gone && !fin.pending && fin.rows === 2),
        mallUpdated: !!(fin && !fin.gone && fin.mall === '스마트문구'),
        specFallback: (() => {
          const r = rowsFromAiResult({ items: [{ name: '소화나무 트리팝 슬라이스 치즈 1.8kg 1개 (100매)', spec: '', option: '', qty: 1, unitPrice: 20560 }], shipping: [] })
          return !!(r[0] && r[0].spec && r[0].spec.includes('kg') && r[0].spec.includes('매'))
        })()
      }
    } catch (e) {
      return { err: String(e && e.message || e) }
    }
  })()

  // AI 이미지 추출(v1.51.0) — 네트워크 호출 없이 설정 해석·키 누락 오류 경로만 검증
  const aiCheck = await (async () => {
    try {
      setSetting('aiApiKeyGemini', '')
      const noKey = await aiExtractFromSettings({ dataBase64: 'AAAA', mime: 'image/png' })
      const noKeyOk = !!(noKey && noKey.error && noKey.error.includes('API 키가 저장되어 있지 않습니다'))
      setSetting('aiProvider', 'gemini')
      setSetting('aiApiKeyGemini', 'e2e-fake-key')
      setSetting('aiModelGemini', 'gemini-3.5-flash')
      const cfg = resolveAiConfig(getSettings())
      const roundtripOk = cfg.provider === 'gemini' && cfg.apiKey === 'e2e-fake-key' && cfg.model === 'gemini-3.5-flash' && !cfg.missing
      const defaults = resolveAiConfig({})
      const defaultOk = defaults.provider === 'gemini' && defaults.model === 'gemini-3.5-flash-lite' && defaults.missing === true
      return { noKeyError: noKeyOk, roundtrip: roundtripOk, defaultModel: defaultOk }
    } catch (e) {
      return { err: String(e && e.message || e) }
    }
  })()

  const payload = { results, protocolOk, checkedScriptOk, pickerServed, cssPartCheck, shotInfo, receiverCheck, channelCheck, refererCheck, adminCheck, appendRes, excelOk, shippingAggOk, excelLoadOk, excelReplaceOk, coupangCheckedOk, aggRows: aggBack.rows, readBack: readBack.rows, rendererCheck, mappingCheck, aiViewCheck, aiPasteCheck, aiCheck }
  const outFile = process.env.E2E_OUT || path.join(app.getAppPath(), 'e2e-result.json')
  fs.writeFileSync(outFile, JSON.stringify(payload, null, 2), 'utf-8')
  console.log('E2E_RESULT ' + JSON.stringify(payload))
  app.exit(0)
}

function noteDoc(doc) {
  if (doc && doc.sourceUrl) setSetting('lastSourceUrl', doc.sourceUrl)
  return doc
}

function registerIpc() {
  ipcMain.handle('open-mhtml-files', async () => {
    const files = await pickMhtmlFiles(mainWindow)
    return files.map(f => {
      try {
        return noteDoc(loadDocument(f))
      } catch (e) {
        return { fileName: path.basename(f), error: String(e.message || e) }
      }
    })
  })

  ipcMain.handle('open-mhtml-folder', async () => {
    const files = await pickMhtmlFolder(mainWindow)
    return files.map(f => {
      try {
        return noteDoc(loadDocument(f))
      } catch (e) {
        return { fileName: path.basename(f), error: String(e.message || e) }
      }
    })
  })

  ipcMain.handle('load-mhtml-path', async (_e, filePath) => {
    try {
      return noteDoc(loadDocument(filePath))
    } catch (e) {
      return { fileName: path.basename(filePath), error: String(e.message || e) }
    }
  })

  ipcMain.handle('remove-doc', (_e, id) => removeDoc(id))

  ipcMain.handle('get-doc-url', (_e, id, picker) => {
    const doc = getDoc(id)
    if (!doc) return null
    return `app-mhtml://${id}/?picker=${picker ? 1 : 0}`
  })

  ipcMain.handle('reextract-doc', (_e, id, ruleId) => {
    const rule = ruleById(ruleId)
    if (!rule) return { error: '규칙을 찾을 수 없습니다' }
    return reextract(id, rule) || { error: '문서를 찾을 수 없습니다' }
  })

  ipcMain.handle('update-rows', (_e, id, rows) => updateRows(id, rows))

  ipcMain.handle('count-selector', (_e, id, selector, orientation, firstProductCol) => {
    const doc = getDoc(id)
    if (!doc || !selector) return { error: '문서 또는 선택자가 없습니다' }
    try {
      const $ = cheerio.load(doc.rawHtml)
      if (orientation === 'column') {
        let count = 0
        $(selector).each((_, table) => {
          let colCount = 0
          $(table).find('tr').each((__, tr) => {
            colCount = Math.max(colCount, $(tr).children('td,th').length)
          })
          count += Math.max(0, colCount - (firstProductCol || 0))
        })
        return { count }
      }
      return { count: $(selector).length }
    } catch {
      return { error: '선택자를 해석할 수 없습니다' }
    }
  })

  ipcMain.handle('list-rules', () => allRules().map(r => ({
    id: r.id, name: r.name, match: r.match, notes: r.notes || '', user: !!(r.user)
  })))

  ipcMain.handle('save-user-rule', (_e, rule) => {
    if (!rule.id || !/^[a-z0-9-]+$/.test(rule.id)) return { error: '규칙 ID는 영문 소문자/숫자/- 만 가능' }
    if (ruleById(rule.id)) return { error: '이미 존재하는 규칙 ID입니다' }
    rule.user = true
    saveUserRule(rule)
    return { ok: true }
  })

  ipcMain.handle('delete-user-rule', (_e, id) => {
    deleteUserRule(id)
    return { ok: true }
  })

  ipcMain.handle('rename-rule', (_e, id, name) => {
    try {
      renameRule(id, name)
      return { ok: true }
    } catch (e) {
      return { error: String(e.message || e) }
    }
  })

  ipcMain.handle('reject-doc', (_e, id) => {
    const doc = getDoc(id)
    if (!doc) return { ok: false }
    const inbox = globalThis.__inboxDir
    if (inbox && doc.filePath && path.dirname(doc.filePath) === inbox) {
      try { fs.unlinkSync(doc.filePath) } catch {}
      try { fs.unlinkSync(doc.filePath.replace(/\.(mhtml|html|htm)$/i, '') + '.url.txt') } catch {}
    }
    removeDoc(id)
    return { ok: true }
  })

  ipcMain.handle('alert-box', (_e, message) => {
    dialog.showMessageBox(mainWindow, {
      type: 'warning',
      buttons: ['확인'],
      defaultId: 0,
      message: String(message || '')
    })
    return true
  })

  // 확인/취소 메시지 창 — 렌더러에서 사용자 확인이 필요한 파괴적 동작(사업관리카드 교체 등)에 사용(v1.48.9)
  ipcMain.handle('confirm-box', (_e, message, title) => {
    const win = BrowserWindow.fromWebContents(_e.sender) || mainWindow
    const r = dialog.showMessageBox(win, {
      type: 'question',
      buttons: ['확인', '취소'],
      defaultId: 0,
      cancelId: 1,
      title: String(title || '확인'),
      message: String(message || '')
    })
    return r.response === 0
  })

  ipcMain.handle('read-excel', async (_e, filePath) => {
    const p = filePath || getSettings().excelPath || defaultXlsPath()
    if (!fs.existsSync(p)) return { error: `파일이 없습니다: ${p}`, path: p }
    try {
      const r = readExcelRows(p)
      setSetting('excelPath', p)
      return { path: p, ...r }
    } catch (e) {
      return { error: String(e.message || e), path: p }
    }
  })

  ipcMain.handle('pick-excel', async () => {
    const r = await dialog.showOpenDialog(mainWindow, {
      title: '품목내역 엑셀 파일 선택',
      filters: [{ name: 'Excel', extensions: ['xls', 'xlsx'] }]
    })
    if (r.canceled || !r.filePaths.length) return null
    return r.filePaths[0]
  })

  ipcMain.handle('load-excel-full', async (_e, filePath) => {
    try {
      if (!fs.existsSync(filePath)) return { error: `파일이 없습니다: ${filePath}`, path: filePath }
      const res = loadExcelFull(filePath)
      setSetting('excelPath', filePath)
      return { ok: true, path: filePath, ...res }
    } catch (e) {
      return { error: String(e.message || e), path: filePath }
    }
  })

  ipcMain.handle('excel-load-confirm', async (_e, fileName) => {
    const r = await dialog.showMessageBox(mainWindow, {
      type: 'question',
      buttons: ['뒤에 추가', '교체', '취소'],
      defaultId: 0,
      cancelId: 2,
      message: `우측 테이블에 이미 품목이 있습니다.\n"${fileName}"의 품목을 어떻게 불러올까요?`
    })
    return ['append', 'replace', 'cancel'][r.response]
  })

  ipcMain.handle('append-excel', async (_e, rows, filePath) => {
    const p = filePath || getSettings().excelPath || defaultXlsPath()
    try {
      if (!fs.existsSync(p)) {
        fs.mkdirSync(path.dirname(p), { recursive: true })
        createNewWorkbook(p)
      }
      const res = appendRows(p, rows)
      setSetting('excelPath', p)
      return { ok: true, path: p, ...res }
    } catch (e) {
      return { error: String(e.message || e), path: p }
    }
  })

  ipcMain.handle('save-excel-as', async (_e, rows, opts = {}) => {
    const s = getSettings()
    // 교원 이름이 있으면 기본 파일명을 '{이름}-품목내역(통합)_MM월DD일.xls'로 제안한다.
    // (AUTO_SELECT.MD §4.1 + v1.48.8 저장일 접미 — 파일명에 날짜가 자동으로 붙어 저장본을 날짜별로 구분)
    const teacher = String((opts && opts.teacherName) || s.teacherName || '')
    const baseDir = s.excelPath ? path.dirname(s.excelPath) : path.dirname(defaultXlsPath())
    const now = new Date()
    const dayStamp = `${String(now.getMonth() + 1).padStart(2, '0')}월${String(now.getDate()).padStart(2, '0')}일`
    const defaultPath = teacher ? path.join(baseDir, `${teacher}-품목내역(통합)_${dayStamp}.xls`) : (s.excelPath || defaultXlsPath())
    const r = await dialog.showSaveDialog(mainWindow, {
      title: '품목내역 저장 위치 선택',
      defaultPath,
      filters: [
        { name: 'Excel (*.xls)', extensions: ['xls'] },
        { name: 'Excel (*.xlsx)', extensions: ['xlsx'] }
      ]
    })
    if (r.canceled || !r.filePath) return { canceled: true }
    let p = r.filePath
    if (!/\.(xls|xlsx)$/i.test(p)) p += '.xls'
    try {
      if (fs.existsSync(p)) {
        try { fs.copyFileSync(p, p + '.bak') } catch {}
        createNewWorkbook(p)
      } else {
        fs.mkdirSync(path.dirname(p), { recursive: true })
        createNewWorkbook(p)
      }
      const res = appendRows(p, rows, { backup: false })
      let admin = null
      try {
        admin = writeAdminSheet(p, { rows, teacherName: teacher, appVersion: APP_VERSION })
      } catch (e) {
        admin = { error: String(e.message || e) }
      }
      setSetting('excelPath', p)
      return { ok: true, path: p, replaced: true, ...res, admin }
    } catch (e) {
      return { error: String(e.message || e), path: p }
    }
  })

  // 품의 개요 작성 프로그램(v1.43.0): 별도 OS 창으로 개학 — 화면 어디든 이동 가능
  ipcMain.handle('open-requisition-window', () => {
    createRequisitionWindow()
    return { ok: true }
  })
  ipcMain.handle('get-all-docs', () => listDocIds().map(id => getDoc(id)).filter(Boolean))

  // 품의 개요 작성 프로그램(v1.42.0): 참고 자료 폴더(앱 리소스에 번들) 목록·파일 열기·출처 링크
  const referenceFolder = () => (app.isPackaged
    ? path.join(process.resourcesPath, 'resources', 'reference')
    : path.join(app.getAppPath(), 'resources', 'reference'))
  ipcMain.handle('list-reference-files', () => {
    const dir = referenceFolder()
    try {
      const files = fs.readdirSync(dir)
        .filter(f => /\.(pdf|hwp|hwpx|doc|docx|xls|xlsx|txt)$/i.test(f))
        .sort()
      return { ok: true, dir, files }
    } catch (e) {
      return { error: String(e.message || e), dir, files: [] }
    }
  })
  ipcMain.handle('open-reference-file', (_e, name) => {
    const safe = path.basename(String(name || ''))
    if (!safe) return { error: '파일 이름이 비어 있습니다' }
    return shell.openPath(path.join(referenceFolder(), safe)).then(err => (err ? { error: err } : { ok: true }))
  })
  ipcMain.handle('open-external', (_e, url) => {
    const u = String(url || '')
    if (!/^https?:\/\//i.test(u)) return { error: '허용되지 않은 주소입니다' }
    return shell.openExternal(u).then(() => ({ ok: true })).catch(e => ({ error: String(e.message || e) }))
  })

  ipcMain.handle('get-settings', () => getSettings())
  ipcMain.handle('set-setting', (_e, k, v) => setSetting(k, v))

  // 품의 개요 작성 프로그램(v1.40.0): K-에듀파인 사업관리카드(예산) 엑셀 선택 → 3단 계층 파싱
  // 대화상자는 호출한 창(품의 개요 창)에 붙인다 — 메인 창 부모로 뜨면 닫힌 뒤 메인 창이
  // 앞으로 올라와 품의 개요 창이 뒤로 숨는 "창이 닫힘"으로 보이는 사유(v1.48.9)
  ipcMain.handle('pick-budget-card', async (_e) => {
    const owner = BrowserWindow.fromWebContents(_e.sender) || mainWindow
    const r = await dialog.showOpenDialog(owner, {
      title: '사업관리카드(예산) 엑셀 파일 선택',
      properties: ['openFile'],
      filters: [
        { name: 'Excel (*.xls, *.xlsx)', extensions: ['xls', 'xlsx'] }
      ]
    })
    if (r.canceled || !r.filePaths.length) return { canceled: true }
    const p = r.filePaths[0]
    try {
      const parsed = parseBudgetCard(p)
      return { ok: true, path: p, fileName: path.basename(p), ...parsed }
    } catch (e) {
      return { error: String(e.message || e), path: p }
    }
  })

  // 품의 개요 작성 프로그램(v1.41.0): 저장된 경로의 사업관리카드 재파싱(자동 로드용)
  ipcMain.handle('parse-budget-card', async (_e, filePath) => {
    const p = String(filePath || '')
    try {
      if (!p || !fs.existsSync(p)) return { error: `파일이 없습니다: ${p}`, path: p }
      const parsed = parseBudgetCard(p)
      return { ok: true, path: p, fileName: path.basename(p), ...parsed }
    } catch (e) {
      return { error: String(e.message || e), path: p }
    }
  })

  // 품의 개요 작성 프로그램(v1.40.0): 완성된 개요 텍스트를 USE.TXT로 저장
  ipcMain.handle('save-use-txt', async (_e, text) => {
    const r = await dialog.showSaveDialog(mainWindow, {
      title: 'USE.TXT 저장',
      defaultPath: 'USE.TXT',
      filters: [{ name: '텍스트 문서 (*.txt)', extensions: ['txt'] }]
    })
    if (r.canceled || !r.filePath) return { canceled: true }
    try {
      fs.writeFileSync(r.filePath, String(text || '').replace(/\r?\n/g, '\r\n'), 'utf-8')
      return { ok: true, path: r.filePath }
    } catch (e) {
      return { error: String(e.message || e), path: r.filePath }
    }
  })

  ipcMain.handle('extension-info', () => ({ dir: extensionFolder() }))

  ipcMain.handle('copy-text', (_e, text) => {
    clipboard.writeText(String(text || ''))
    return true
  })

  ipcMain.handle('browser-action', async (_e, key, action) => {
    if (action === 'load-extension') {
      return { ok: true, note: '확장 프로그램 폴더 경로를 클립보드에 복사했습니다 — 확장 페이지에서 직접 로드해주세요' }
    }
    const b = await findBrowserByKey(key)
    if (!b) return { error: `${key === 'chrome' ? 'Chrome' : key === 'edge' ? 'Edge' : '웨일'} 브라우저를 찾을 수 없습니다` }
    // URL을 첫 인수로 단독 전달해야 확장 페이지로 이동함 (profile 플래그를 함께 넘기면
    // 실행 중 인스턴스로 릴레이될 때 URL이 무시되고 빈 창만 열림)
    const args = [b.extensionsPage, `--load-extension=${extensionFolder()}`]
    try {
      const child = spawn(b.exePath, args, { detached: true, stdio: 'ignore' })
      child.on('error', (err) => { console.error('browser-action spawn error:', err && err.message) })
      child.unref()
      return { ok: true, note: `${b.label} 확장 페이지를 열었습니다 (확장 자동 등록 시도)` }
    } catch (e) {
      return { error: String(e.message || e) }
    }
  })

  ipcMain.handle('list-browser-profiles', () => {
    try { return { ok: true, profiles: listBrowserProfiles() } } catch (e) { return { ok: false, error: String(e.message || e), profiles: [] } }
  })

  // 깃허브에 올린 규칙 JSON을 내려받아 같은 id의 내장 규칙을 덮어쓴다(사용자 규칙으로
  // 저장 — allRules가 builtin 자리에서 교체). 네이버·쿠팡 장바구니 등 모든 규칙 대상.
  // 형식: {version, generatedAt, count, rules:[...]}(v1.23.0~) 또는 구 규칙 배열(하위호환)
  ipcMain.handle('check-rule-updates', async (_e, url) => {
    const target = String(url || '').trim()
    if (!/^https?:\/\//i.test(target)) return { ok: false, error: '업데이트 주소가 올바르지 않습니다' }
    let parsed
    try {
      const res = await net.fetch(target, { headers: { 'User-Agent': 'auto-requisition-generator' } })
      if (!res.ok) return { ok: false, error: `다운로드 실패 (HTTP ${res.status})` }
      parsed = JSON.parse(await res.text())
    } catch (e) {
      return { ok: false, error: `다운로드 실패: ${e.message}` }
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
    // 다운그레이드 가드 — exe 내장 규칙 세대가 서버 이상이면 서버 규칙을 적용하지 않는다.
    // (설정을 열 때의 자동 확인이 구버전 규칙으로 내장 개선분을 덮어쓰는 사고 방지, v1.36.0)
    const bVer = builtinRulesVersion()
    const verNum = (v) => { const m = String(v || '').match(/(\d+)\.(\d+)\.(\d+)/); return m ? Number(m[1]) * 10000 + Number(m[2]) * 100 + Number(m[3]) : null }
    if (remoteVersion && bVer && verNum(remoteVersion) !== null && verNum(remoteVersion) <= verNum(bVer)) {
      return { ok: true, results: [], remoteVersion, generatedAt: remoteGeneratedAt, count: list.length, skipped: true }
    }
    const stable = (v) => {
      if (Array.isArray(v)) return v.map(stable)
      if (v && typeof v === 'object') {
        const o = {}
        for (const k of Object.keys(v).sort()) o[k] = stable(v[k])
        return o
      }
      return v
    }
    const results = []
    for (const r of list) {
      if (!r || !r.id || !Array.isArray(r.match) || !r.match.length) {
        results.push({ id: (r && r.id) || '?', name: (r && r.name) || (r && r.id) || '?', status: 'invalid' })
        continue
      }
      // 비교 기준은 내장 규칙 — 오래된 사용자 사본이 존재하면 원격과 같아 '같음'으로
      // 판정되어 내장 개선분이 영원히 적용되지 않는 사고(v1.36.0 전)를 막는다
      const cur = builtin.find(b => b.id === r.id) || ruleById(r.id)
      if (cur && stable(cur) === stable(r)) {
        results.push({ id: r.id, name: r.name || r.id, status: 'same' })
        continue
      }
      saveUserRule(r)
      results.push({ id: r.id, name: r.name || r.id, status: cur ? 'updated' : 'new' })
    }
    // 생성 일자·규칙 수는 설정 배너의 깃허브 기준 표시(v1.51.4)를 위해 함께 돌려준다
    return { ok: true, results, remoteVersion, generatedAt: remoteGeneratedAt, count: list.length }
  })

  ipcMain.handle('rules-version', () => {
    try { return readRulesVersion() } catch { return null }
  })

  ipcMain.handle('add-bookmarklets', async (_e, selection) => {
    const url = buildBookmarklet(57330)
    // 프로필/실행마다 같은 guid를 재사용 — 프로필별 새 guid 생성은 동기화 복제의 원인
    const st = getSettings()
    let stableGuid = st.bookmarkGuid
    if (!stableGuid || !/^[0-9a-f-]{36}$/i.test(stableGuid)) {
      stableGuid = crypto.randomUUID()
      setSetting('bookmarkGuid', stableGuid)
    }
    // selection: [{browser, dir}] — 사용자가 고른 프로필에만 추가한다(2026-09-25).
    // null/미지정이면 기존처럼 설치된 모든 브라우저가 대상.
    const selSet = Array.isArray(selection) && selection.length ? new Set(selection.map(s => `${s.browser}|${s.dir}`)) : null
    const targets = BROWSER_DATA.filter(b => fs.existsSync(b.userDataDir) && (!selSet || [...selSet].some(k => k.startsWith(b.key + '|'))))
    const sendProgress = (p) => {
      try { mainWindow && mainWindow.webContents.send('bookmark-progress', p) } catch {}
    }
    if (!targets.length) return { results: BROWSER_DATA.map(b => ({ browser: b.label, status: 'not-installed' })) }

    // 사전 중복 감지: 동기화가 옛 복제본을 계속 되살리는 상태면 파일 편집으론 못 이긴다 —
    // 브라우저의 북마크 관리자에서 1회 삭제(동기화 tombstone 전파)로 수렴시킨 뒤 진행
    const dupBefore = findBrowsersWithDuplicates(targets, url)
    if (dupBefore.length) {
      const r0 = await dialog.showMessageBox(mainWindow, {
        type: 'warning',
        buttons: ['북마크 관리자 열기', '그냥 계속'],
        defaultId: 0,
        cancelId: 1,
        message: `${dupBefore.map(b => b.label).join(', ')}에 🛒품의캡처 북마크가 2개 이상 있습니다.`,
        detail: '브라우저 동기화가 옛 복제본을 계속 되살리는 상태입니다.\n북마크 관리자에서 하나만 남기고 삭제하면 동기화 계정 전체에 삭제가 전파되어 다시 생기지 않습니다.\n(앱이 파일로 지워도 동기화가 되살리기 때문에 브라우저에서 직접 삭제해야 합니다)'
      })
      if (r0.response === 0) {
        for (const b of dupBefore) await openBookmarkManager(b.key)
        return { canceled: true, cleanupOpened: true }
      }
    }

    // 직전 실행 때 북마크가 있던 프로필이 지금 0개이고 브라우저가 실행 중이면
    // 사용자가 방금 북마크 관리자에서 삭제한 직후일 가능성이 크다 — 이 상태에서 앱이
    // 크롬을 강제종료하면 삭제(tombstone)가 동기화 서버에 올라가기 전에 죽어서
    // 옛 복제본이 다시 내려온다 (교사박동배 프로필 19개 부활 사고, v1.6.9)
    const prevCounts = getSettings().bookmarkCounts || {}
    const justDeleted = []
    for (const b of targets) {
      if (!(await isBrowserRunning(b.exeName))) continue
      for (const f of findBookmarkFiles(b.userDataDir)) {
        if ((prevCounts[f] || 0) > 0 && readCaptureBookmarkCount(f, '🛒품의캡처', url) === 0) {
          justDeleted.push(b.label)
          break
        }
      }
    }
    if (justDeleted.length) {
      const rw = await dialog.showMessageBox(mainWindow, {
        type: 'warning',
        buttons: ['취소하고 기다리기', '그래도 계속'],
        defaultId: 0,
        cancelId: 0,
        message: `${justDeleted.join(', ')}에서 방금 🛒품의캡처를 삭제하신 것 같습니다.`,
        detail: '삭제가 동기화 서버에 반영되기 전에 앱이 브라우저를 종료하면 옛 복제본이 다시 내려와 북마크가 계속 생깁니다.\n브라우저를 2~3분 더 열어두었다가 직접 닫은 뒤 이 버튼을 다시 눌러주세요.'
      })
      if (rw.response !== 1) return { canceled: true, syncWait: true }
    }

    const running = []
    for (const b of targets) {
      if (await isBrowserRunning(b.exeName)) running.push(b)
    }
    if (running.length) {
      const r = await dialog.showMessageBox(mainWindow, {
        type: 'question',
        buttons: ['계속', '취소'],
        defaultId: 0,
        cancelId: 1,
        message: `실행 중인 브라우저(${running.map(b => b.label).join(', ')})를 닫고 북마크를 추가한 뒤 다시 열어드립니다.`,
        detail: '계속하면 해당 브라우저가 잠시 종료됩니다. 계속할까요?'
      })
      if (r.response !== 0) return { canceled: true }
      for (const b of running) {
        sendProgress({ phase: 'close', browser: b.label, index: 0, total: targets.length })
        await closeBrowserGracefully(b.exeName)
      }
    }

    const results = []
    const written = []
    for (const b of targets) {
      let files = findBookmarkFiles(b.userDataDir)
      if (selSet) {
        const dirs = new Set([...selSet].filter(k => k.startsWith(b.key + '|')).map(k => k.split('|')[1]))
        files = files.filter(f => dirs.has(path.basename(path.dirname(f))))
        // Guest/System 등 Bookmarks 파일이 없는 특수 프로필은 골격을 만들어 추가 대상에 넣는다
        for (const d of dirs) {
          const created = ensureBookmarksFile(b.userDataDir, d)
          if (created && !files.includes(created)) files.push(created)
        }
      }
      let added = 0
      let already = 0
      const errs = []
      sendProgress({ phase: 'write', browser: b.label, index: results.length + 1, total: targets.length, profiles: files.length })
      if (await isBrowserRunning(b.exeName)) await closeBrowserGracefully(b.exeName)
      for (const f of files) {
        const r2 = addBookmarkToFront(f, '🛒품의캡처', url, stableGuid)
        if (r2.ok && r2.added) added++
        else if (r2.ok && r2.already) already++
        else errs.push(r2.error)
        if (r2.ok) written.push({ file: f, exeName: b.exeName })
      }
      results.push({
        browser: b.label,
        status: added || already ? 'ok' : 'fail',
        added,
        already,
        profiles: files.length,
        err: errs[0] || null
      })
    }
    const countsNow = {}
    for (const w of written) countsNow[w.file] = readCaptureBookmarkCount(w.file, '🛒품의캡처', url)
    setSetting('bookmarkCounts', countsNow)

    // 쓰기 되돌리기 검증: 백그라운드 프로세스(시작 부스트 등)가 종료 직후 옛 모델을
    // 다시 플러시해 우리 쓰기를 덮어쓰는 경우가 있다 — 완전 종료 후 재작성, 최대 3회
    for (let round = 0; round < 3; round++) {
      sendProgress({ phase: 'verify', browser: '', index: targets.length, total: targets.length })
      await new Promise(r => setTimeout(r, round === 0 ? 2500 : 3000))
      let clobbered = false
      for (const w of written) {
        if (!isCaptureBookmarkAtFront(w.file, '🛒품의캡처', url)) {
          clobbered = true
          await closeBrowserGracefully(w.exeName)
          addBookmarkToFront(w.file, '🛒품의캡처', url, stableGuid)
        }
      }
      if (!clobbered) break
    }

    // 재시작: 확장 플래그를 절대 붙이지 않는다 — v1.6.9가 --load-extension을 붙였더니
    // Chrome 153이 실제로 확장을 로드했고 self-heal이 무한 생성 루프를 일으켜
    // 북마크 361개가 만들어졌다 (2026-09-17 사고)
    for (const b of targets) {
      if (running.includes(b)) {
        const exe = await findBrowserByKey(b.key)
        if (exe) {
          try {
            const child = spawn(exe.exePath, [], { detached: true, stdio: 'ignore' })
            child.on('error', () => {})
            child.unref()
          } catch {}
        }
      }
    }
    sendProgress(null)
    if (results.some(r => r.status === 'ok')) {
      setTimeout(() => notifyResidualDuplicates(targets, url), 30000)
      try {
        await dialog.showMessageBox(mainWindow, {
          type: 'info',
          title: '북마크릿 추가 완료',
          message: '북마크바 제일 앞에 🛒품의캡처를 넣었습니다.\n\n동기화(브라우저 로그인) 상태에서 북마크가 2개 이상 보이면\n북마크 관리자(Ctrl+Shift+O)에서 하나만 남기고 삭제해 주세요.\n한 번 삭제하면 동기화 계정 전체에 전파되어 다시 생기지 않습니다.'
        })
      } catch {}
    }
    return { results }
  })


  // 시작 프로그램 상태 조회 — status·register 핸들러가 공유한다.
  // (v1.49.0 버그 수정: register가 ipcMain.invoke('startup-status')를 호출했는데
  //  ipcMain에는 invoke가 없어 TypeError로 핸들러가 reject → 버튼이 조용히 무반응이었다)
  const startupStatusNow = async () => {
    const r = await regRun(['query', RUN_KEY, '/v', RUN_NAME])
    const registered = r.ok && r.stdout.includes(RUN_NAME)
    let target = ''
    if (registered) {
      const m = /REG_SZ\s+(.+)$/m.exec(r.stdout)
      if (m) target = m[1].trim()
    }
    return { registered, target }
  }

  ipcMain.handle('startup-status', () => startupStatusNow())

  ipcMain.handle('startup-register', async () => {
    const cur = await startupStatusNow()
    if (cur && cur.registered) return { ok: true, already: true }
    const r = await regRun(['add', RUN_KEY, '/v', RUN_NAME, '/t', 'REG_SZ', '/d', startupTarget(), '/f'])
    return r.ok ? { ok: true } : { ok: false, error: r.err }
  })

  ipcMain.handle('startup-remove', async () => {
    const r = await regRun(['delete', RUN_KEY, '/v', RUN_NAME, '/f'])
    if (!r.ok && /unable to find|cannot find/i.test(r.err || '')) return { ok: true, none: true }
    return r.ok ? { ok: true } : { ok: false, error: r.err }
  })

  ipcMain.handle('open-manual', () => shell.openPath(manualFile()))
  ipcMain.handle('open-admin-manual', () => shell.openPath(adminManualFile()))

  // 반반 기능(v1.48.5 재작성) — Win+Right 키 시뮬레이션은 환경에 따라 창을 최소화하거나
  // 뒤로 숨기는 문제(다른 PC 실측)가 있어 제거하고, Electron API만으로 오른쪽 절반에 배치한다.
  // workArea 기준 setBounds + show/focus/moveTop으로 항상 맨 앞에 떠 있게 한다.
  ipcMain.handle('snap-window-right', async () => {
    try {
      if (!mainWindow || mainWindow.isDestroyed()) return { ok: false, error: '창이 없습니다' }
      if (mainWindow.isMinimized()) mainWindow.restore()
      if (mainWindow.isMaximized()) mainWindow.unmaximize()
      const display = screen.getDisplayMatching(mainWindow.getBounds())
      const wa = display.workArea
      const halfW = Math.floor(wa.width / 2)
      mainWindow.setBounds({ x: wa.x + wa.width - halfW, y: wa.y, width: halfW, height: wa.height })
      mainWindow.show()
      mainWindow.focus()
      mainWindow.moveTop()
      return { ok: true, bounds: mainWindow.getBounds() }
    } catch (e) {
      try {
        const wa = screen.getPrimaryDisplay().workArea
        mainWindow.setBounds({ x: wa.x + Math.ceil(wa.width / 2), y: wa.y, width: Math.floor(wa.width / 2), height: wa.height })
        mainWindow.show()
        mainWindow.moveTop()
        return { ok: true, fallback: true }
      } catch (e2) {
        return { ok: false, error: String(e.message || e) }
      }
    }
  })

  // version2 확장 자동 설치 도구(ExtensionDeveloperModeManager) 실행 —
  // 기존 version1 확장(앱 데이터 폴더)은 그대로 두고, extension_auto 내용을
  // 사용자 데이터의 version2 폴더로 복제한 뒤 설치 도구를 띄운다
  ipcMain.handle('run-extension-v2', () => {
    try {
      const sourceDir = extensionAutoSource()
      if (!sourceDir) {
        return { error: 'extension_auto 폴더를 찾지 못했습니다. 앱을 완전히 종료한 뒤 다시 실행해 주세요(임시 추출 폴더가 비어 있음).' }
      }
      const v2Dir = path.join(app.getPath('userData'), 'extension_v2')
      fs.rmSync(v2Dir, { recursive: true, force: true })
      fs.mkdirSync(v2Dir, { recursive: true })
      for (const f of fs.readdirSync(sourceDir)) {
        const src = path.join(sourceDir, f)
        if (fs.statSync(src).isFile()) fs.copyFileSync(src, path.join(v2Dir, f))
      }
      // extension_auto 내장 확장 코드는 갱신이 누락되어 구버전이 남아 있던 사고가 있다(2026-09-25
      // 네이버 장바구니 오탐 거부) — 설치 도구 폴더의 확장 코드는 항상 현재 앱의 최신본으로 덮어쓴다
      try {
        const curExt = extensionFolder()
        copyTree(curExt, v2Dir)
      } catch {}
      // 설치 도구(ExtensionDeveloperModeManager)는 마지막 선택 경로를 config.json에 기억한다 —
      // 캡처 확장 코드가 있는 앱 데이터 폴더(%APPDATA%\자동 품의 요구 생성기\extension)를 미리
      // 지정해 두면 도구 실행 후 버튼만으로 최신 확장이 자동 설치된다
      const extDir = path.join(app.getPath('userData'), 'extension')
      try {
        const mgrDir = path.join(process.env.APPDATA || path.join(app.getPath('userData'), '..'), 'ExtensionDeveloperModeManager')
        fs.mkdirSync(mgrDir, { recursive: true })
        const cfgPath = path.join(mgrDir, 'config.json')
        let cfg = {}
        try { cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf-8')) } catch {}
        cfg.extension_path = extDir
        fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2), 'utf-8')
      } catch (e) {}
      // 설치 도구 EXE를 Electron에서 직접 실행 — bat·콘솔 경유 시 최소화 상태가
      // 상속되어 도구 창이 작업 표시줄로 내려가는 것을 방지한다(v1.48.4).
      const toolExe = path.join(v2Dir, 'ExtensionDeveloperModeManager.exe')
      if (fs.existsSync(toolExe)) {
        const gui = spawn(toolExe, [], { cwd: v2Dir, detached: true, stdio: 'ignore' })
        gui.unref()
        return { ok: true, v2Dir, extDir }
      }

      const child = spawn('cmd.exe', ['/c', 'install_and_run.bat'], { cwd: v2Dir, detached: true, stdio: 'ignore', windowsHide: true })
      child.unref()
      return { ok: true, v2Dir, extDir }
    } catch (e) {
      return { error: String(e.message || e) }
    }
  })

  function copyDirRecursive(src, dst) {
    fs.mkdirSync(dst, { recursive: true })
    for (const f of fs.readdirSync(src)) {
      const s = path.join(src, f)
      const d = path.join(dst, f)
      if (fs.statSync(s).isDirectory()) copyDirRecursive(s, d)
      else fs.copyFileSync(s, d)
    }
  }

  // 물품 자동 선택 익스텐션 설치(AUTO_SELECT.MD §6, §10) — 기존 설치 도구(extension_auto의
  // ExtensionDeveloperModeManager)를 재사용하고, config.json의 extension_path를 자동 선택
  // 확장 폴더로 미리 지정해 도구 실행 후 버튼만으로 설치되게 한다.
  ipcMain.handle('run-autoselect-install', () => {
    try {
      const toolSrc = extensionAutoSource()
      const extSrc = autoSelectExtensionSource()
      if (!toolSrc) {
        return { error: '설치 도구 폴더(extension_auto)를 찾지 못했습니다. 앱을 완전히 종료한 뒤 다시 실행해 주세요(임시 추출 폴더가 비어 있음).' }
      }
      if (!extSrc) {
        return { error: '물품 자동 선택 확장 폴더(extension-autoselect)를 찾지 못했습니다. 앱을 완전히 종료한 뒤 다시 실행해 주세요.' }
      }
      const toolDir = path.join(app.getPath('userData'), 'autoselect-tool')
      const extDir = path.join(app.getPath('userData'), 'extension-autoselect')
      fs.rmSync(toolDir, { recursive: true, force: true })
      fs.mkdirSync(toolDir, { recursive: true })
      for (const f of fs.readdirSync(toolSrc)) {
        const src = path.join(toolSrc, f)
        if (fs.statSync(src).isFile()) fs.copyFileSync(src, path.join(toolDir, f))
      }
      // extSrc가 userData 사본으로 폴백된 경우 extDir과 같은 폴더라 삭제·복사하면 안 된다
      if (path.resolve(extSrc) !== path.resolve(extDir)) {
        fs.rmSync(extDir, { recursive: true, force: true })
        copyDirRecursive(extSrc, extDir)
      }
      // 도구가 시작 시 자동 선택 폴더를 미리 선택하도록 config를 먼저 기록한다
      try {
        const mgrDir = path.join(process.env.APPDATA || path.join(app.getPath('userData'), '..'), 'ExtensionDeveloperModeManager')
        fs.mkdirSync(mgrDir, { recursive: true })
        const cfgPath = path.join(mgrDir, 'config.json')
        let cfg = {}
        try { cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf-8')) } catch {}
        cfg.extension_path = extDir
        fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2), 'utf-8')
      } catch {}
      // 설치 도구 EXE를 Electron에서 직접 실행 — 콘솔·최소화 상속 방지(v1.48.4)
      const autoToolExe = path.join(toolDir, 'ExtensionDeveloperModeManager.exe')
      if (fs.existsSync(autoToolExe)) {
        const gui = spawn(autoToolExe, [], { cwd: toolDir, detached: true, stdio: 'ignore' })
        gui.unref()
        return { ok: true, extDir }
      }
      const child = spawn('cmd.exe', ['/c', 'install_and_run.bat'], { cwd: toolDir, detached: true, stdio: 'ignore', windowsHide: true })
      child.unref()
      return { ok: true, extDir }
    } catch (e) {
      return { error: String(e.message || e) }
    }
  })

  ipcMain.handle('open-extension-folder', () => {
    const dir = extensionFolder()
    clipboard.writeText(dir)
    shell.openPath(dir)
    return dir
  })

  ipcMain.handle('reveal-file', (_e, p) => shell.showItemInFolder(p))

  ipcMain.handle('admin-pick-file', async (_e, kind) => {
    const multi = kind === 'sample'
    const filters = kind === 'excel'
      ? [{ name: '정답 엑셀', extensions: ['xls', 'xlsx'] }]
      : [{ name: '캡처 파일', extensions: ['mhtml', 'mht', 'html', 'htm'] }]
    const r = await dialog.showOpenDialog(mainWindow, {
      properties: multi ? ['openFile', 'multiSelections'] : ['openFile'],
      filters
    })
    return r.canceled ? [] : r.filePaths
  })

  ipcMain.handle('admin-list-malls', () => {
    try {
      return { ok: true, malls: listMalls() }
    } catch (e) {
      return { ok: false, error: String(e.message || e) }
    }
  })

  ipcMain.handle('admin-delete-mall', async (_e, payload) => {
    const wc = mainWindow && !mainWindow.isDestroyed() ? mainWindow.webContents : null
    const log = (line, level = 'info') => {
      try { if (wc) wc.send('admin-log', { line, level }) } catch {}
    }
    try {
      const res = await deleteMall(payload || {}, log)
      return { ok: true, ...res }
    } catch (e) {
      const msg = String(e.message || e)
      log('❌ ' + msg, 'err')
      return { ok: false, error: msg }
    }
  })

  ipcMain.handle('admin-run', async (_e, flow) => {
    const wc = mainWindow && !mainWindow.isDestroyed() ? mainWindow.webContents : null
    const log = (line, level = 'info') => {
      try { if (wc) wc.send('admin-log', { line, level }) } catch {}
    }
    try {
      const res = await runAdminFlow(flow || {}, log)
      return { ok: true, ...res }
    } catch (e) {
      const msg = String(e.message || e)
      log('❌ ' + msg, 'err')
      return { ok: false, error: msg }
    }
  })

  // AI 생성 규칙 중 rules.js builtin 배열에 없는 것을 자동 등록(관리자 모달 버튼)
  ipcMain.handle('admin-register-builtin', () => {    const wc = mainWindow && !mainWindow.isDestroyed() ? mainWindow.webContents : null
    const log = (line, level = 'info') => {
      try { if (wc) wc.send('admin-log', { line, level }) } catch {}
    }
    try {
      const res = registerBuiltinRules()
      if (res.ok && res.added.length) log('✅ builtin 등록: ' + res.added.join(', '), 'step')
      else if (res.ok) log(res.message || '미등록 규칙이 없습니다', 'info')
      else log('❌ ' + res.error, 'err')
      return res
    } catch (e) {
      const msg = String(e.message || e)
      log('❌ ' + msg, 'err')
      return { ok: false, error: msg }
    }
  })

  // Gemini API 키·모델 연결 확인(관리자 모달 [🔗 연결] 버튼) — models 엔드포인트로 키·모델 유효성 검사
  ipcMain.handle('app-version', () => APP_VERSION)
  ipcMain.handle('admin-test-gemini', async (_e, opts) => {
    const key = String((opts && opts.apiKey) || '').trim()
    const model = String((opts && opts.model) || '').trim()
    if (!key) return { ok: false, message: 'API 키가 비어 있습니다' }
    if (!model) return { ok: false, message: '모델이 선택되지 않았습니다' }
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}?key=${encodeURIComponent(key)}`
      const res = await net.fetch(url, { method: 'GET' })
      const body = await res.json().catch(() => ({}))
      if (res.ok) return { ok: true, message: body.displayName || model }
      const msg = (body && body.error && body.error.message) || `HTTP ${res.status}`
      if (res.status === 400 && /API key not valid/i.test(msg)) return { ok: false, message: 'API 키가 올바르지 않습니다' }
      if (res.status === 403) return { ok: false, message: '접근이 거부되었습니다(키 권한·지역 제한) — ' + msg.slice(0, 120) }
      if (res.status === 404) return { ok: false, message: `모델(${model})을 이 키에서 찾을 수 없습니다 — 다른 모델을 선택해 보세요` }
      if (res.status === 429) return { ok: true, message: '키는 유효합니다(현재 요청 한도 초과)' }
      return { ok: false, message: msg.slice(0, 160) }
    } catch (e) {
      return { ok: false, message: '네트워크 오류: ' + String(e.message || e) }
    }
  })

  ipcMain.handle('ai-test', (_e, opts) => aiTestConnection(opts || {}))
  ipcMain.handle('ai-extract-image', (_e, payload) => aiExtractFromSettings(payload || {}))
  // Gemini 전체 모델 목록 — 키는 화면 입력값 우선, 없으면 저장된 키 사용
  ipcMain.handle('ai-gemini-models', async (_e, opts) => {
    const draftKey = String((opts && opts.apiKey) || '').trim()
    const key = draftKey || resolveAiConfig(getSettings()).apiKey
    if (!key) return { error: 'API 키가 없습니다 — 먼저 키를 입력·저장해 주세요' }
    try {
      return { ok: true, models: await geminiListModels(key) }
    } catch (e) {
      return { error: String(e.message || e) }
    }
  })

  ipcMain.handle('setup-browsers', async () => {
    try {
      return await setupBrowsers({ openInstallPage: true })
    } catch (e) {
      return { error: String(e.message || e) }
    }
  })
}

const BROWSER_CANDIDATES = [
  { key: 'chrome', label: 'Chrome', exe: 'chrome.exe', paths: [
    path.join(process.env.LOCALAPPDATA || '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'
  ], flagBlockedAt: 137 },
  { key: 'edge', label: 'Edge', exe: 'msedge.exe', paths: [
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
  ] },
  { key: 'whale', label: 'Whale', exe: 'whale.exe', paths: [
    path.join(process.env.LOCALAPPDATA || '', 'Naver', 'Naver Whale', 'Application', 'whale.exe'),
    'C:\\Program Files\\Naver\\Naver Whale\\Application\\whale.exe',
    'C:\\Program Files (x86)\\Naver\\Naver Whale\\Application\\whale.exe'
  ] }
]

async function getFileVersion(exePath) {
  try {
    const { stdout } = await execFileAsync('powershell.exe', [
      '-NoProfile', '-Command',
      `(Get-Item -LiteralPath '${exePath.replace(/'/g, "''")}').VersionInfo.FileVersion`
    ])
    return stdout.trim()
  } catch {
    return ''
  }
}

async function createShortcut(lnkPath, target, args) {
  const ps = [
    `$s = (New-Object -ComObject WScript.Shell).CreateShortcut('${lnkPath.replace(/'/g, "''")}')`,
    `$s.TargetPath = '${target.replace(/'/g, "''")}'`,
    `$s.Arguments = '${args.replace(/'/g, "''")}'`,
    `$s.Save()`
  ].join('; ')
  await execFileAsync('powershell.exe', ['-NoProfile', '-Command', ps])
}

async function lookupAppPath(exe) {
  for (const root of ['HKLM', 'HKCU']) {
    try {
      const { stdout } = await execFileAsync('reg.exe', ['query', `${root}\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\${exe}`, '/ve'])
      const m = /REG_SZ\s+"?(\S+?\.exe)"?\s*$/im.exec(stdout.trim())
      if (m) {
        const p = m[1].replace(/"/g, '')
        if (fs.existsSync(p)) return p
      }
    } catch {}
  }
  return null
}

async function findBrowserByKey(key) {
  const cand = BROWSER_CANDIDATES.find(b => b.key === key)
  const meta = BROWSER_DATA.find(b => b.key === key)
  if (!cand || !meta) return null
  const exePath = cand.paths.find(p => p && fs.existsSync(p)) || (await lookupAppPath(cand.exe))
  if (!exePath) return null
  return { key, label: cand.label, exePath, extensionsPage: meta.extensionsPage }
}

async function isBrowserRunning(exeName) {
  try {
    const { stdout } = await execFileAsync('tasklist.exe', ['/FI', `IMAGENAME eq ${exeName}`, '/FO', 'CSV', '/NH'])
    return stdout.toLowerCase().includes(exeName.toLowerCase())
  } catch {
    return false
  }
}

async function closeBrowserGracefully(exeName) {
  try {
    await execFileAsync('taskkill.exe', ['/IM', exeName])
  } catch {}
  for (let i = 0; i < 25; i++) {
    await new Promise(r => setTimeout(r, 400))
    if (!(await isBrowserRunning(exeName))) return true
  }
  // 백그라운드/시작 부스트 프로세스는 WM_CLOSE를 무시한다 — 강제 종료 후 완전 소멸 확인.
  // 살아 있는 채로 두면 옛 북마크 모델을 나중에 플러시해 외부 편집을 되돌린다.
  for (let i = 0; i < 3; i++) {
    try {
      await execFileAsync('taskkill.exe', ['/F', '/IM', exeName])
    } catch {}
    await new Promise(r => setTimeout(r, 600))
    if (!(await isBrowserRunning(exeName))) return true
  }
  return !(await isBrowserRunning(exeName))
}

function findBrowsersWithDuplicates(targets, url) {
  return targets.filter(b =>
    findBookmarkFiles(b.userDataDir).some(f => readCaptureBookmarkCount(f, '🛒품의캡처', url) >= 2)
  )
}

async function openBookmarkManager(key) {
  const exe = await findBrowserByKey(key)
  if (!exe) return
  const managerUrl = key === 'edge'
    ? 'edge://bookmarks/?q=품의캡처'
    : key === 'whale'
      ? 'whale://bookmarks/?q=품의캡처'
      : 'chrome://bookmarks/?q=품의캡처'
  try {
    const child = spawn(exe.exePath, [managerUrl], { detached: true, stdio: 'ignore' })
    child.on('error', () => {})
    child.unref()
  } catch {}
}

function notifyResidualDuplicates(targets, url) {
  try {
    if (!mainWindow || mainWindow.isDestroyed()) return
    const dups = findBrowsersWithDuplicates(targets, url)
    if (!dups.length) return
    dialog.showMessageBox(mainWindow, {
      type: 'warning',
      buttons: ['북마크 관리자 열기', '확인'],
      defaultId: 0,
      cancelId: 1,
      message: `${dups.map(b => b.label).join(', ')}에 🛒품의캡처가 여전히 2개 이상 있습니다.`,
      detail: '브라우저 동기화가 옛 복제본을 다시 내려받은 것입니다.\n북마크 관리자에서 하나만 남기고 삭제하면 동기화 계정 전체에서 사라져 다시 생기지 않습니다.'
    }).then(r => {
      if (r.response === 0) for (const b of dups) openBookmarkManager(b.key)
    }).catch(() => {})
  } catch {}
}

async function setupBrowsers({ openInstallPage = true } = {}) {
  const extDir = extensionFolder()
  const desktop = app.getPath('desktop')
  const results = []

  for (const b of BROWSER_CANDIDATES) {
    const exePath = b.paths.find(p => p && fs.existsSync(p)) || (await lookupAppPath(b.exe))
    if (!exePath) {
      results.push({ browser: b.label, status: 'not-installed' })
      continue
    }
    const version = await getFileVersion(exePath)
    const major = parseInt((version.split('.')[0] || ''), 10)
    if (b.flagBlockedAt && major >= b.flagBlockedAt) {
      results.push({ browser: b.label, status: 'bookmarklet-only', version, reason: `v${major}은(는) 확장 자동 적용 정책 제한` })
      continue
    }
    try {
      const lnk = path.join(desktop, `${b.label} - 품의 캡처.lnk`)
      await createShortcut(lnk, exePath, `--load-extension="${extDir}"`)
      results.push({ browser: b.label, status: 'shortcut-created', version, shortcut: lnk })
    } catch (e) {
      results.push({ browser: b.label, status: 'error', error: String(e.message || e) })
    }
  }

  let installOpened = false
  if (openInstallPage && globalThis.__receiverPort) {
    await shell.openExternal(`http://127.0.0.1:${globalThis.__receiverPort}/install`)
    installOpened = true
  }
  return { results, installOpened, extDir }
}

function defaultXlsPath() {
  return path.join(app.getPath('desktop'), 'Automatic_generation_of_approval_requests_html', '품목내역(통합).xls')
}

const isE2E = !!process.env.E2E
let gotLock = true
if (isE2E) {
  app.setPath('userData', path.join(app.getPath('temp'), 'arge-e2e-userdata'))
} else {
  gotLock = app.requestSingleInstanceLock()
  if (!gotLock) {
    app.quit()
  }
}

if (gotLock) {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.focus()
    }
  })

  app.whenReady().then(async () => {
    protocol.handle('app-mhtml', (request) => serveDoc(request.url))
    try { cacheExtensionAuto() } catch {}
    registerIpc()
    try { extensionFolder() } catch {}
    globalThis.__inboxDir = path.join(app.getPath('userData'), 'inbox')
    try { cleanupInbox() } catch (e) { console.error('[inbox] 정리 실패:', e) }
    try {
      const { server, port } = await startReceiver({
        onCapture: (file, sourceUrl) => {
          try {
            const doc = noteDoc(loadDocument(file, { sourceUrl }))
            broadcastDoc(doc)
          } catch (e) {
            broadcastDoc({ fileName: path.basename(file), error: String(e.message || e) })
          }
        }
      })
      globalThis.__receiverPort = port
    } catch (e) {
      globalThis.__receiverPort = null
    }
    createWindow()

    if (process.env.E2E) {
      runE2E().catch(e => {
        try {
          fs.writeFileSync(process.env.E2E_OUT || path.join(app.getAppPath(), 'e2e-result.json'), JSON.stringify({ fatal: String(e && e.stack || e) }))
        } catch {}
        app.exit(1)
      })
    }

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })
}

app.on('window-all-closed', () => {
  app.quit()
})

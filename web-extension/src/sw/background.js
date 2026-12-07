// 품의캡처 v2 서비스워커 — 아이콘 클릭 → 현재 탭 캡처 → IndexedDB 저장 → 앱 페이지(app.html) 탭 열기/포커스.
// 캡처 경로·폴백 순서는 v1.7.0(app/extension/background.js)과 동일하고, 로컬 exe(127.0.0.1) 전송과
// 북마크 heal 로직만 제거했다. 캡처 데이터는 브라우저 프로필 안(IndexedDB)에만 저장된다.
import { putCapture, newId } from './shared/db.js'
import { materializeAdoptedStyles, syncCheckStates, captureAliOrderHtml, captureLiveHtml } from './shared/capture-scripts.js'

const ext = globalThis.chrome ?? globalThis.whale ?? globalThis.browser
const APP_PATH = 'app.html'

function appUrl() {
  return ext.runtime.getURL(APP_PATH)
}

// 열린 앱 탭을 찾는다 — 'tabs' 권한 없이 동작하도록 앱 페이지가 ping에 자기 탭 정보를 응답한다
async function findAppTab() {
  try {
    const res = await ext.runtime.sendMessage({ type: 'pumui-ping' })
    if (res && res.tabId != null) return res
  } catch (e) {}
  return null
}

async function openApp() {
  const found = await findAppTab()
  if (found) {
    try { await ext.tabs.update(found.tabId, { active: true }) } catch (e) {}
    try { if (found.windowId != null) await ext.windows.update(found.windowId, { focused: true }) } catch (e) {}
    return found.tabId
  }
  const tab = await ext.tabs.create({ url: appUrl(), active: true })
  return tab && tab.id
}

function stampName(title, ext2) {
  const d = new Date()
  const p = (n) => String(n).padStart(2, '0')
  const stamp = `${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`
  const safe = String(title || 'capture').replace(/\.mhtml?$/i, '').replace(/[\\/:*?"<>|\r\n]/g, '_').slice(0, 80)
  return `${stamp}_${safe}.${ext2}`
}

// 로컬 서버 전송 대신: IndexedDB에 저장 → 앱 탭 열기/포커스 → 새 캡처 알림
async function deliver({ kind, data, title, sourceUrl }) {
  const id = newId()
  await putCapture({
    id,
    kind,
    fileName: stampName(title, kind === 'mhtml' ? 'mhtml' : 'html'),
    sourceUrl: sourceUrl || '',
    data,
    createdAt: Date.now(),
    status: 'new'
  })
  await openApp()
  try { await ext.runtime.sendMessage({ type: 'pumui-new-capture', id }) } catch (e) {}
  return id
}

async function captureTab(tab) {
  const badge = (text, color) => {
    try {
      ext.action.setBadgeText({ text, tabId: tab.id })
      ext.action.setBadgeBackgroundColor({ color, tabId: tab.id })
      setTimeout(() => { try { ext.action.setBadgeText({ text: '', tabId: tab.id }) } catch (e) {} }, 3000)
    } catch (e) {}
  }
  try {
    try {
      await ext.scripting.executeScript({ target: { tabId: tab.id }, func: materializeAdoptedStyles })
    } catch (e) {}
    try {
      await ext.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, func: syncCheckStates })
    } catch (e) {
      try { await ext.scripting.executeScript({ target: { tabId: tab.id }, func: syncCheckStates }) } catch (e2) {}
    }
    const title = (tab.title || 'capture').replace(/\.mhtml?$/i, '')
    const url = tab.url || ''
    const isNaverCart = (() => { try { return /(^|\.)shopping\.naver\.com$/i.test(new URL(url).hostname) && /^\/cart\b/.test(new URL(url).pathname) } catch (e) { return false } })()
    const isCoupang = (() => { try { return /(^|\.)coupang\.com$/i.test(new URL(url).hostname) } catch (e) { return false } })()
    const isAliOrder = (() => { try { return /(^|\.)aliexpress\.com$/i.test(new URL(url).hostname) && /^\/p\/trade\/confirm/.test(new URL(url).pathname) } catch (e) { return false } })()
    if (isAliOrder) {
      try {
        const [ali] = await ext.scripting.executeScript({ target: { tabId: tab.id }, func: captureAliOrderHtml })
        const r = ali && ali.result
        if (r && r.html && r.html.length > 100) {
          await deliver({ kind: 'html', data: r.html, title: r.title || tab.title, sourceUrl: r.href || tab.url || '' })
          badge('완료', '#16a34a')
          return { ok: true, path: 'ali' }
        }
      } catch (e) {}
    }
    if (isNaverCart || isCoupang) {
      // 네이버 장바구니: 브라우저 배율 25% → Chrome MHTML 저장(사용자 검증 플로우), 쿠팡: Chrome MHTML
      let prevZoom = null
      try {
        if (isNaverCart) {
          prevZoom = await ext.tabs.getZoom(tab.id)
          await ext.tabs.setZoom(tab.id, 0.25)
          await new Promise(r => setTimeout(r, 1000))
        }
        let blob = null
        for (let attempt = 0; attempt < 3; attempt++) {
          try { blob = await ext.pageCapture.saveAsMHTML({ tabId: tab.id }) } catch (e) {}
          if (blob && blob.size > 0) break
          await new Promise(r => setTimeout(r, 500))
        }
        if (prevZoom != null) { try { await ext.tabs.setZoom(tab.id, prevZoom) } catch (e) {} prevZoom = null }
        if (blob && blob.size > 0) {
          await deliver({ kind: 'mhtml', data: blob, title, sourceUrl: tab.url || '' })
          badge('완료', '#16a34a')
          return { ok: true, path: 'mhtml-site' }
        }
      } catch (e) {} finally {
        if (prevZoom != null) { try { await ext.tabs.setZoom(tab.id, prevZoom) } catch (e) {} }
      }
    }
    // 1순위: 살아있는 DOM outerHTML — 행 누락 없음, checked 속성 동기화 포함
    try {
      const [live] = await ext.scripting.executeScript({ target: { tabId: tab.id }, func: captureLiveHtml })
      const r = live && live.result
      if (r && r.html && r.html.length > 100) {
        await deliver({ kind: 'html', data: r.html, title: r.title || tab.title, sourceUrl: r.href || tab.url || '' })
        badge('완료', '#16a34a')
        return { ok: true, path: 'live' }
      }
    } catch (e) {}
    // 폴백: saveAsMHTML (executeScript 불가 페이지 등)
    const blob = await ext.pageCapture.saveAsMHTML({ tabId: tab.id })
    if (!blob || blob.size === 0) throw new Error('빈 페이지')
    await deliver({ kind: 'mhtml', data: blob, title, sourceUrl: tab.url || '' })
    badge('완료', '#16a34a')
    return { ok: true, path: 'mhtml-fallback' }
  } catch (e) {
    badge('실패', '#dc2626')
    return { ok: false, error: String((e && e.message) || e) }
  }
}

ext.action.onClicked.addListener(tab => {
  if (!tab || !tab.id) return
  // 쇼핑몰 페이지가 아니면(새 탭·설정 화면 등) 캡처 없이 앱 화면만 연다
  if (!/^https?:/.test(tab.url || '')) {
    openApp()
    return
  }
  captureTab(tab)
})

// 테스트·디버그용 진입점(서비스워커 콘솔/자동화에서 호출) — 사용자 동작과 같은 경로를 탄다
globalThis.pumuiCaptureTab = captureTab
globalThis.pumuiOpenApp = openApp

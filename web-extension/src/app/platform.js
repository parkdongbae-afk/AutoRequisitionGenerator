// 브라우저 플랫폼 어댑터 — exe의 preload(window.api)가 하던 일 중 확장에서 필요한 것만 브라우저 API로 구현.
// (설정: chrome.storage.local, 파일: File System Access API/다운로드, 클립보드: navigator.clipboard)
import { buildExcel } from '../engine/index.js'
import { kvGet, kvSet, kvDel } from '../shared/db.js'

const ext = globalThis.chrome ?? globalThis.whale ?? globalThis.browser
const hasStorage = !!(ext && ext.storage && ext.storage.local)

export function appVersion() {
  try { return ext.runtime.getManifest().version } catch { return '2.0.0' }
}

export async function getSettings() {
  if (hasStorage) return (await ext.storage.local.get(null)) || {}
  try { return JSON.parse(localStorage.getItem('pumui-settings') || '{}') } catch { return {} }
}

export async function setSetting(key, value) {
  if (hasStorage) return ext.storage.local.set({ [key]: value })
  const s = await getSettings()
  s[key] = value
  localStorage.setItem('pumui-settings', JSON.stringify(s))
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(String(text || ''))
    return true
  } catch {
    const ta = document.createElement('textarea')
    ta.value = String(text || '')
    document.body.appendChild(ta)
    ta.select()
    try { document.execCommand('copy') } catch {}
    ta.remove()
    return true
  }
}

// 파일 선택(<input type=file>) — 사용자 제스처 안에서 호출
export function pickFiles({ accept, multiple = false } = {}) {
  return new Promise(resolve => {
    const input = document.createElement('input')
    input.type = 'file'
    if (accept) input.accept = accept
    input.multiple = multiple
    input.style.display = 'none'
    let done = false
    input.addEventListener('change', () => {
      done = true
      resolve([...(input.files || [])])
      input.remove()
    })
    // 취소 감지(지원 브라우저) — 없으면 그대로 대기 후 GC
    input.addEventListener('cancel', () => { if (!done) resolve([]); input.remove() })
    document.body.appendChild(input)
    input.click()
  })
}

export function downloadBytes(bytes, fileName, mime = 'application/vnd.ms-excel') {
  const blob = new Blob([bytes], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60000)
}

// ---- 엑셀 저장: 같은 파일에 '교체' 저장(v1.6.1 의미론) ----
// 처음 저장 시 저장 위치를 고르면 파일 핸들을 IndexedDB에 기억하고, 다음부터는 같은 파일을
// 현재 표 내용으로 덮어쓴다. File System Access API가 없으면 다운로드로 저장한다.
let cachedHandle = null
let handleLoaded = false

export async function loadExcelHandle() {
  if (handleLoaded) return cachedHandle
  try { cachedHandle = (await kvGet('excelHandle')) || null } catch { cachedHandle = null }
  handleLoaded = true
  return cachedHandle
}

export function excelHandleName() {
  return cachedHandle ? cachedHandle.name : null
}

export async function forgetExcelHandle() {
  cachedHandle = null
  handleLoaded = true
  try { await kvDel('excelHandle') } catch {}
}

export const supportsFileSystemAccess = () => typeof window !== 'undefined' && typeof window.showSaveFilePicker === 'function'

function defaultFileName(teacherName) {
  const now = new Date()
  const dayStamp = `${String(now.getMonth() + 1).padStart(2, '0')}월${String(now.getDate()).padStart(2, '0')}일`
  return teacherName ? `${teacherName}-품목내역(통합)_${dayStamp}.xls` : '품목내역(통합).xls'
}

/**
 * exe 'save-excel-as' 대응. rows는 store.doSaveExcelAs가 만든 배열(name, spec, unit, qty, price, isShipping, ...)
 * @returns {{ok, path, appended, totalRows, admin, mode:'file'|'download'} | {canceled:true} | {error}}
 */
export async function saveExcel(rows, { teacherName = '', saveAs = false } = {}) {
  const suggestedName = defaultFileName(teacherName)
  let handle = saveAs ? null : (handleLoaded ? cachedHandle : await loadExcelHandle())
  try {
    if (handle) {
      let perm = 'granted'
      try {
        perm = await handle.queryPermission({ mode: 'readwrite' })
        if (perm !== 'granted') perm = await handle.requestPermission({ mode: 'readwrite' })
      } catch { perm = 'denied' }
      if (perm !== 'granted') handle = null
    }
    if (!handle && supportsFileSystemAccess()) {
      try {
        handle = await window.showSaveFilePicker({
          suggestedName,
          ...(cachedHandle ? { startIn: cachedHandle } : { startIn: 'documents' }),
          types: [
            { description: 'Excel 97-2003 통합 문서 (*.xls)', accept: { 'application/vnd.ms-excel': ['.xls'] } },
            { description: 'Excel 통합 문서 (*.xlsx)', accept: { 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'] } }
          ]
        })
      } catch (e) {
        if (e && e.name === 'AbortError') return { canceled: true }
        throw e
      }
    }
    let fileName = handle ? handle.name : suggestedName
    if (!/\.(xls|xlsx)$/i.test(fileName)) fileName += '.xls'
    const res = buildExcel(rows, { teacherName, appVersion: appVersion(), fileName })
    if (handle) {
      const w = await handle.createWritable()
      await w.write(res.bytes)
      await w.close()
      cachedHandle = handle
      handleLoaded = true
      try { await kvSet('excelHandle', handle) } catch {}
      return { ...res, bytes: undefined, path: handle.name, mode: 'file' }
    }
    downloadBytes(res.bytes, fileName, /\.xlsx$/i.test(fileName) ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : 'application/vnd.ms-excel')
    return { ...res, bytes: undefined, path: fileName, mode: 'download' }
  } catch (e) {
    return { error: String((e && e.message) || e) }
  }
}

// ======================================================================
// 2단계: 품의 개요(사업관리카드·USE.TXT)·AI 호스트 권한·규칙 업데이트 다운로드·품의 개요 창
// ======================================================================

/**
 * exe 'save-use-txt' 대응 — 저장 대화상자(showSaveFilePicker)로 USE.TXT 저장, 미지원이면 다운로드.
 * 줄바꿈은 exe와 같이 CRLF, 인코딩 UTF-8(BOM 없음).
 */
export async function saveTextFile(text, suggestedName = 'USE.TXT') {
  const body = String(text || '').replace(/\r?\n/g, '\r\n')
  const bytes = new TextEncoder().encode(body)
  try {
    if (typeof window !== 'undefined' && typeof window.showSaveFilePicker === 'function') {
      let handle
      try {
        handle = await window.showSaveFilePicker({
          suggestedName,
          startIn: 'documents',
          types: [{ description: '텍스트 문서 (*.txt)', accept: { 'text/plain': ['.txt'] } }]
        })
      } catch (e) {
        if (e && e.name === 'AbortError') return { canceled: true }
        throw e
      }
      const w = await handle.createWritable()
      await w.write(bytes)
      await w.close()
      return { ok: true, path: handle.name, mode: 'file' }
    }
    downloadBytes(bytes, suggestedName, 'text/plain;charset=utf-8')
    return { ok: true, path: suggestedName, mode: 'download' }
  } catch (e) {
    return { error: String((e && e.message) || e) }
  }
}

// ---- 사업관리카드: 파일 선택 → 같은 파서(budgetcard.js)로 파싱 → 핸들(가능 시)·파싱 결과를 IndexedDB에 보관 ----
// exe는 경로(budgetCardPath)를 기억해 열 때마다 다시 읽는다. 브라우저는 경로 대신 '카드 키'를 쓰고,
// File System Access 핸들이 있으면 다시 읽고(권한 허용 시), 없거나 권한이 없으면 마지막 파싱 결과를 쓴다.
export const supportsOpenPicker = () => typeof window !== 'undefined' && typeof window.showOpenFilePicker === 'function'

export async function pickBudgetCardFile() {
  if (supportsOpenPicker()) {
    let handles
    try {
      handles = await window.showOpenFilePicker({
        multiple: false,
        types: [{ description: 'Excel (*.xls, *.xlsx)', accept: { 'application/vnd.ms-excel': ['.xls'], 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'] } }]
      })
    } catch (e) {
      if (e && e.name === 'AbortError') return { canceled: true }
      throw e
    }
    const handle = handles && handles[0]
    if (!handle) return { canceled: true }
    return { file: await handle.getFile(), handle }
  }
  const [file] = await pickFiles({ accept: '.xls,.xlsx' })
  return file ? { file, handle: null } : { canceled: true }
}

export function newCardKey() {
  return `card-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
}

export async function storeBudgetCard(key, { handle, data }) {
  if (handle) { try { await kvSet(`budgetCardHandle:${key}`, handle) } catch {} }
  if (data) await kvSet(`budgetCardData:${key}`, data)
}

export async function forgetBudgetCard(key) {
  try { await kvDel(`budgetCardHandle:${key}`) } catch {}
  try { await kvDel(`budgetCardData:${key}`) } catch {}
}

/**
 * 저장된 카드를 다시 읽는다. interactive=true(클릭 제스처 안)면 파일 읽기 권한을 요청할 수 있다.
 * @param parse (bytes, fileName) => parsed  — 엔진의 parseBudgetCardBytes
 * @returns {{ok, fileName, businesses, sheetName, fresh:boolean} | {error}}
 */
export async function loadBudgetCard(key, parse, { interactive = false } = {}) {
  let handle = null
  try { handle = (await kvGet(`budgetCardHandle:${key}`)) || null } catch {}
  if (handle) {
    try {
      let perm = await handle.queryPermission({ mode: 'read' })
      if (perm !== 'granted' && interactive) perm = await handle.requestPermission({ mode: 'read' })
      if (perm === 'granted') {
        const file = await handle.getFile()
        const res = parse(new Uint8Array(await file.arrayBuffer()), file.name)
        if (res && !res.error) {
          const data = { fileName: file.name, sheetName: res.sheetName, businesses: res.businesses, savedAt: Date.now() }
          try { await kvSet(`budgetCardData:${key}`, data) } catch {}
          return { ok: true, ...data, fresh: true }
        }
      }
    } catch { /* 파일 이동·삭제 등 — 보관된 파싱 결과로 폴백 */ }
  }
  let data = null
  try { data = (await kvGet(`budgetCardData:${key}`)) || null } catch {}
  if (data && Array.isArray(data.businesses)) return { ok: true, ...data, fresh: false }
  return { error: '저장된 사업관리카드를 찾을 수 없습니다' }
}

// ---- AI 제공사 호스트 권한(optional_host_permissions) ----
// 필수 권한이 아니므로 기존 사용자의 확장이 '새 권한 승인 대기'로 비활성화되지 않는다.
// chrome.permissions.request는 사용자 제스처(클릭) 안에서 await 전에 호출해야 한다.
export const AI_ORIGINS = {
  gemini: 'https://generativelanguage.googleapis.com/*',
  claude: 'https://api.anthropic.com/*',
  openai: 'https://api.openai.com/*'
}
const hasPermApi = () => !!(ext && ext.permissions && typeof ext.permissions.request === 'function')

export function requestAiPermission(provider) {
  const origin = AI_ORIGINS[provider]
  if (!origin || !hasPermApi()) return Promise.resolve(true)
  try {
    return Promise.resolve(ext.permissions.request({ origins: [origin] })).then(v => !!v, () => false)
  } catch {
    return Promise.resolve(false)
  }
}

export async function hasAiPermission(provider) {
  const origin = AI_ORIGINS[provider]
  if (!origin || !(ext && ext.permissions && ext.permissions.contains)) return true
  try { return !!(await ext.permissions.contains({ origins: [origin] })) } catch { return false }
}

// ---- 규칙 업데이트 다운로드: raw.githubusercontent.com은 CORS(Access-Control-Allow-Origin: *)를 허용해 호스트 권한 불필요 ----
export async function fetchText(url) {
  let res
  try {
    res = await fetch(url, { cache: 'no-store' })
  } catch (e) {
    return { error: `다운로드 실패: ${(e && e.message) || e}` }
  }
  if (!res.ok) return { error: `다운로드 실패 (HTTP ${res.status})` }
  try { return { ok: true, text: await res.text() } } catch (e) { return { error: `다운로드 실패: ${(e && e.message) || e}` } }
}

// ---- 품의 개요 작성 창 — exe의 별도 OS 창(1024×920)을 확장 팝업 창으로(권한 불필요) ----
let reqWindowId = null
export async function openRequisitionWindow() {
  const url = (ext && ext.runtime && ext.runtime.getURL) ? ext.runtime.getURL('app.html#requisition') : 'app.html#requisition'
  if (ext && ext.windows && ext.windows.create) {
    if (reqWindowId != null) {
      try { await ext.windows.update(reqWindowId, { focused: true }); return { ok: true, focused: true } } catch { reqWindowId = null }
    }
    try {
      const w = await ext.windows.create({ url, type: 'popup', width: 1024, height: 920, focused: true })
      reqWindowId = w && w.id != null ? w.id : null
      return { ok: true }
    } catch { /* 팝업 창을 못 여는 브라우저 — 새 탭으로 */ }
  }
  window.open(url, '_blank')
  return { ok: true, tab: true }
}

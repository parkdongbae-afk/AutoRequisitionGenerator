// 캡처 미리보기 — exe의 app-mhtml:// 프로토콜(serveDoc) 대체.
// 엔진이 돌려준 HTML의 'app-mhtml://<docId>/<idx>' 참조를 MHTML 파트의 blob URL로 치환하고,
// 문서는 srcdoc으로 sandbox iframe(allow-same-origin, 스크립트 불가)에 띄운다 — 확장 페이지에서 만든 blob: 문서는
// Chrome이 교차 출처로 취급해 부모가 contentDocument에 접근할 수 없으므로(크기 측정·휠 줌 불가) srcdoc을 쓴다.
// CSS 파트 안의 url()/@import도 같은 방식으로 재귀 치환한다.
import { getPreviewHtml, getPartAsset } from '../engine/index.js'

const cache = new Map() // docId -> { parts: Map<idx, url|null>, page: html|null }

const REF_RE = /app-mhtml:\/\/([a-z0-9]+)\/(\d+)/g

function entry(docId) {
  let e = cache.get(docId)
  if (!e) { e = { parts: new Map(), page: null }; cache.set(docId, e) }
  return e
}

function partUrl(docId, idx, stack = new Set()) {
  const e = entry(docId)
  if (e.parts.has(idx)) return e.parts.get(idx)
  if (stack.has(idx)) return null // CSS 순환 import 방지
  stack.add(idx)
  const asset = getPartAsset(docId, idx)
  let url = null
  if (asset) {
    let body = asset.body
    if (asset.isCss) body = replaceRefs(docId, body, stack)
    // 하위 프레임 HTML 파트(blob = 확장 출처)도 인라인 핸들러가 확장 CSP 위반 경고를 내므로 실행 요소를 걷어낸다
    else if (/^text\/html/i.test(asset.contentType)) body = stripActive(body)
    url = URL.createObjectURL(new Blob([body], { type: asset.contentType }))
  }
  stack.delete(idx)
  e.parts.set(idx, url)
  return url
}

function replaceRefs(docId, text, stack) {
  return String(text).replace(REF_RE, (m, id, idx) => {
    if (id !== docId) return m
    return partUrl(docId, Number(idx), stack) || 'about:blank'
  })
}

// 품목 대표 이미지(행의 image)가 'app-mhtml://' 파트 참조면 blob URL로 바꾼다
export function resolveAsset(docId, url) {
  if (!url) return url
  const m = /^app-mhtml:\/\/([a-z0-9]+)\/(\d+)$/.exec(url)
  if (!m) return url
  try { return partUrl(m[1], Number(m[2])) } catch { return null }
}

// 문서 높이는 바깥 스크롤 컨테이너가 담당하므로 iframe 자체 스크롤바는 숨긴다(exe와 동일)
const NO_SCROLL = '<style data-pumui>html::-webkit-scrollbar,body::-webkit-scrollbar{width:0!important;height:0!important;display:none!important}html{scrollbar-width:none!important}</style>'

// 캡처 HTML에서 실행 요소 제거 — sandbox가 어차피 막지만 막힐 때마다 콘솔 경고가 쌓이므로 미리 걷어낸다.
// <script>(JSON 데이터 제외), 인라인 on* 핸들러, javascript: URL.
// DOMParser는 파싱 중에도 확장 CSP 검사 경고를 내고 대용량 캡처에서 느려서, 따옴표를 인식하는 태그 정규식으로 처리한다.
const SCRIPT_RE = /<script\b([^>]*)>[\s\S]*?<\/script\s*>/gi
const TAG_RE = /<[a-zA-Z][^\s>\/]*(?:\s+(?:[^\s"'>\/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+))?|\/))*\s*\/?>/g
const ON_ATTR_RE = /\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+)/gi
const JS_URL_RE = /(\s(?:href|src|action|formaction)\s*=\s*)(["']?)\s*javascript:[^"'>\s]*(?:[^"'>]*)\2/gi
function stripActive(html) {
  return String(html)
    .replace(SCRIPT_RE, (m, attrs) => (/\btype\s*=\s*["']?application\/(?:ld\+)?json/i.test(attrs) ? m : ''))
    .replace(TAG_RE, tag => tag.replace(ON_ATTR_RE, '').replace(JS_URL_RE, '$1"#"'))
}

export function buildPreviewHtml(docId) {
  const e = entry(docId)
  if (e.page) return e.page
  const src = getPreviewHtml(docId)
  if (!src) return null
  let html = replaceRefs(docId, src.html, new Set())
  html = stripActive(html)
  // 페이지 자동 이동 방지(스크립트는 sandbox로 이미 차단)
  html = html.replace(/<meta[^>]+http-equiv\s*=\s*["']?refresh["']?[^>]*>/gi, '')
  if (/<\/head>/i.test(html)) html = html.replace(/<\/head>/i, NO_SCROLL + '</head>')
  else html = NO_SCROLL + html
  e.page = html
  return e.page
}

export function releasePreview(docId) {
  const e = cache.get(docId)
  if (!e) return
  for (const u of e.parts.values()) if (u) URL.revokeObjectURL(u)
  cache.delete(docId)
}

// iframe 문서에 캡처 시점 V체크 상태를 프로퍼티로 복원(exe의 checkedState 주입 스크립트를 부모에서 수행)
export function restoreCheckStates(doc) {
  try {
    doc.querySelectorAll('input[type=checkbox][data-arge-checked]').forEach(el => {
      el.checked = el.getAttribute('data-arge-checked') === 'true'
    })
    doc.querySelectorAll('[data-selected]').forEach(el => {
      const on = el.getAttribute('data-selected') === 'true'
      el.querySelectorAll('input[type=checkbox]').forEach(c => { c.checked = on })
    })
  } catch {}
}

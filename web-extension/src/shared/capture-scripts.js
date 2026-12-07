// 페이지에 주입되는 캡처 함수들 — app/extension/background.js(v1.7.0)의 로직을 그대로 이식했다.
// 변경점은 채널 스탬프 버전 문자열(arge-ext-version)을 2.0.0으로 통일한 것뿐이다.
// 주의: chrome.scripting.executeScript({func})로 직렬화되어 페이지에서 실행되므로 각 함수는
// 바깥 스코프(상수 포함)를 참조하면 안 된다 — 버전 문자열도 함수 안에 리터럴로 둔다.

// saveAsMHTML은 CSSOM으로 주입된 스타일(adoptedStyleSheets, shadow DOM 스타일)을 누락한다 —
// 캡처 직전 DOM <style>로 박제해 MHTML에 들어가게 한다 (롯데마트 제타 세로 나열 현상)
export function materializeAdoptedStyles() {
  try {
    const texts = []
    const collect = (doc) => {
      try {
        for (const sheet of (doc.adoptedStyleSheets || [])) {
          try { for (const rule of sheet.cssRules) texts.push(rule.cssText) } catch (e) {}
        }
      } catch (e) {}
    }
    collect(document)
    try {
      for (const el of document.querySelectorAll('*')) {
        if (el.shadowRoot) collect(el.shadowRoot)
      }
    } catch (e) {}
    if (!texts.length) return
    if (document.querySelector('style[data-arge-adopted]')) return
    const style = document.createElement('style')
    style.setAttribute('data-arge-adopted', '1')
    style.textContent = texts.join('\n')
    ;(document.head || document.documentElement).appendChild(style)
  } catch (e) {}
}

// 체크박스의 checked 프로퍼티(사용자 클릭 상태)는 직렬화에 그대로 남지 않는다 —
// 캡처 직전 프로퍼티를 ① 표준 checked 속성(뷰어·수동 저장 호환)과
// ② data-arge-checked 스탬프(규칙 엔진의 checkedOnly가 읽음)로 동기화해 박제한다
export function syncCheckStates() {
  try {
    // 채널 표식 — captureLiveHtml보다 먼저 실행되므로 여기에 심으면 executeScript 전체가
    // 실패해 saveAsMHTML 폴백으로 저장될 때도 문서에 남는다
    try {
      document.querySelectorAll('meta[name="arge-channel"],meta[name="arge-ext-version"]').forEach(e => e.remove())
      ;(document.head || document.documentElement).insertAdjacentHTML('afterbegin', '<meta name="arge-channel" content="extension"><meta name="arge-ext-version" content="2.0.0">')
    } catch (e) {}
    document.querySelectorAll('input[type=checkbox]').forEach(el => {
      el.setAttribute('data-arge-checked', el.checked ? 'true' : 'false')
      if (el.checked) el.setAttribute('checked', 'checked')
      else el.removeAttribute('checked')
    })
    // 네이버 등 role=checkbox 커스텀 컨트롤 — aria-checked 상태를 스탬프화
    document.querySelectorAll('[role=checkbox]').forEach(el => {
      const v = el.getAttribute('aria-checked')
      if (v === 'true' || v === 'false') el.setAttribute('data-arge-checked', v)
    })
  } catch (e) {}
}

// 알리익스프레스 주문서(/p/trade/confirm) 전용 캡처 — 하나의 executeScript 안에서 모두 처리한다
// (별도 executeScript로 나누면 그 사이 React가 주입한 인라인 스타일을 지워버린다).
// ① '상품 더 보기(N)' 링크 클릭으로 슬라이드 드로어를 열고 ② 드로어 항목에서 상품명을 읽어
// 스와이프 행에 주입 ③ 화면을 덮는 스크림을 숨긴 상태로 outerHTML을 캡처한 뒤 ④ 원래 스타일로 복원
export async function captureAliOrderHtml() {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms))
  try {
    document.querySelectorAll('span, a, div').forEach(el => {
      const t = (el.textContent || '').replace(/\s+/g, ' ').trim()
      if (/^상품 더 보기\(\d+\)$/.test(t) && el.children.length === 0) el.click()
    })
  } catch (e) {}
  await sleep(1500)
  try {
    const byImg = {}
    document.querySelectorAll('[class^=group-product--s-product]').forEach(r => {
      const img = r.querySelector('img[src]')
      if (!img) return
      const key = (img.getAttribute('src') || '').split('/').pop().split('?')[0]
      if (key && !byImg[key]) byImg[key] = r
    })
    const seen = {}
    document.querySelectorAll('img[src]').forEach(img => {
      const key = (img.getAttribute('src') || '').split('/').pop().split('?')[0]
      const row = byImg[key]
      if (!row || seen[key] || row.contains(img)) return
      let anc = img.parentElement, entry = null
      for (let d = 0; d < 10 && anc; d++) {
        if (row.contains(anc)) break
        const t = (anc.textContent || '').replace(/\s+/g, ' ').trim()
        if (t.length > 25) { entry = anc; break }
        anc = anc.parentElement
      }
      if (!entry || row.contains(entry) || entry.contains(row)) return
      const cleaned = (entry.textContent || '').replace(/\s+/g, ' ')
        .replace(/₩[\d,]+/g, '|').replace(/배송[^|]{0,60}|무료 배송|삭제|상품 더 보기\(\d+\)/g, '|')
      const parts = cleaned.split('|').map(s => s.trim()).filter(s => s.length >= 8)
      if (!parts.length || row.querySelector('.arge-item-name')) return
      const name = parts.sort((a, b) => b.length - a.length)[0].slice(0, 120)
      const div = document.createElement('div')
      div.className = 'arge-item-name'
      div.style.cssText = 'font-weight:600;font-size:13px;color:#191919;padding:2px 0;word-break:break-all;'
      div.textContent = name
      row.insertBefore(div, row.firstChild)
      seen[key] = true
    })
  } catch (e) {}
  await sleep(300)
  const HIDE_SEL = '.sidebar-overlay, [class*=drawer-mask], [class*=-mask], [class*=overlay], [class*=backdrop], [class*=scrim]'
  const hidden = []
  try {
    document.querySelectorAll(HIDE_SEL).forEach(el => {
      const r = el.getBoundingClientRect()
      if (r.width < window.innerWidth * 0.3 || r.height < 40) return
      hidden.push({ el, prev: el.style.cssText })
      el.style.opacity = '0'
      el.style.pointerEvents = 'none'
    })
    document.querySelectorAll('div, section, span').forEach(el => {
      if (hidden.some(h => h.el === el)) return
      const cs = getComputedStyle(el)
      const m = /rgba?\(\s*0\s*,\s*0\s*,\s*0\s*,\s*(0?\.\d+|1)\s*\)/.exec(cs.backgroundColor || '')
      const opaqueBlack = /^rgb\(\s*0\s*,\s*0\s*,\s*0\s*\)$/.test(cs.backgroundColor || '') && parseFloat(cs.opacity) < 1
      if ((!m || parseFloat(m[1]) < 0.05) && !opaqueBlack) return
      const r = el.getBoundingClientRect()
      if (r.width < window.innerWidth * 0.6 || r.height < window.innerHeight * 0.4) return
      hidden.push({ el, prev: el.style.cssText })
      el.style.opacity = '0'
      el.style.pointerEvents = 'none'
    })
  } catch (e) {}
  await sleep(150)
  let capturedHtml = null
  try {
    const texts = []
    const collect = (doc) => {
      try {
        for (const sheet of (doc.adoptedStyleSheets || [])) {
          try { for (const rule of sheet.cssRules) texts.push(rule.cssText) } catch (e) {}
        }
      } catch (e) {}
    }
    collect(document)
    try { for (const el of document.querySelectorAll('*')) { if (el.shadowRoot) collect(el.shadowRoot) } } catch (e) {}
    if (texts.length && !document.querySelector('style[data-arge-adopted]')) {
      const style = document.createElement('style')
      style.setAttribute('data-arge-adopted', '1')
      style.textContent = texts.join('\n')
      ;(document.head || document.documentElement).appendChild(style)
    }
    try {
      document.querySelectorAll('meta[name="arge-channel"],meta[name="arge-ext-version"]').forEach(e => e.remove())
      ;(document.head || document.documentElement).insertAdjacentHTML('afterbegin', '<meta name="arge-channel" content="extension"><meta name="arge-ext-version" content="2.0.0"><meta name="color-scheme" content="light">')
      if (!document.querySelector('style[data-arge-scheme]')) {
        const s = document.createElement('style')
        s.setAttribute('data-arge-scheme', '1')
        s.textContent = ':root { color-scheme: light !important; }'
        ;(document.head || document.documentElement).appendChild(s)
      }
    } catch (e) {}
    try {
      document.querySelectorAll('input[type=checkbox]').forEach(el => {
        el.setAttribute('data-arge-checked', el.checked ? 'true' : 'false')
        if (el.checked) el.setAttribute('checked', 'checked')
        else el.removeAttribute('checked')
      })
      document.querySelectorAll('[role=checkbox]').forEach(el => {
        const v = el.getAttribute('aria-checked')
        if (v === 'true' || v === 'false') el.setAttribute('data-arge-checked', v)
      })
    } catch (e) {}
    capturedHtml = document.documentElement.outerHTML
  } catch (e) {}
  try { hidden.forEach(h => { h.el.style.cssText = h.prev }) } catch (e) {}
  return { html: capturedHtml || document.documentElement.outerHTML, href: location.href, title: document.title }
}

export async function captureLiveHtml() {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms))
  const adopt = () => {
    try {
      const texts = []
      const collect = (doc) => {
        try {
          for (const sheet of (doc.adoptedStyleSheets || [])) {
            try { for (const rule of sheet.cssRules) texts.push(rule.cssText) } catch (e) {}
          }
        } catch (e) {}
      }
      collect(document)
      try { for (const el of document.querySelectorAll('*')) { if (el.shadowRoot) collect(el.shadowRoot) } } catch (e) {}
      if (texts.length && !document.querySelector('style[data-arge-adopted]')) {
        const style = document.createElement('style')
        style.setAttribute('data-arge-adopted', '1')
        style.textContent = texts.join('\n')
        ;(document.head || document.documentElement).appendChild(style)
      }
    } catch (e) {}
  }
  const stampAll = () => {
    try {
      document.querySelectorAll('input[type=checkbox]').forEach(el => {
        el.setAttribute('data-arge-checked', el.checked ? 'true' : 'false')
        if (el.checked) el.setAttribute('checked', 'checked')
        else el.removeAttribute('checked')
      })
      document.querySelectorAll('[role=checkbox]').forEach(el => {
        const v = el.getAttribute('aria-checked')
        if (v === 'true' || v === 'false') el.setAttribute('data-arge-checked', v)
      })
    } catch (e) {}
  }
  // 라이트 스킴 고정 — 미리보기가 다크모드를 보고 있으면 사이트 CSS의 prefers-color-scheme: dark가
  // 적용돼 미리보기 전체가 검게 렌더된다
  const forceLightScheme = () => {
    try {
      document.querySelectorAll('meta[name="color-scheme"]').forEach(e => e.remove())
      ;(document.head || document.documentElement).insertAdjacentHTML('afterbegin', '<meta name="color-scheme" content="light">')
      if (!document.querySelector('style[data-arge-scheme]')) {
        const s = document.createElement('style')
        s.setAttribute('data-arge-scheme', '1')
        s.textContent = ':root { color-scheme: light !important; }'
        ;(document.head || document.documentElement).appendChild(s)
      }
    } catch (e) {}
  }

  try { adopt() } catch (e) {}
  forceLightScheme()
  // 채널 표식은 가장 먼저 심는다 — 버전 번호는 manifest.json과 함께 갱신한다
  const channelMeta = () => {
    try {
      document.querySelectorAll('meta[name="arge-channel"],meta[name="arge-ext-version"]').forEach(e => e.remove())
      ;(document.head || document.documentElement).insertAdjacentHTML('afterbegin', '<meta name="arge-channel" content="extension"><meta name="arge-ext-version" content="2.0.0">')
    } catch (e) {}
  }
  channelMeta()
  // 25% 축소는 네이버 장바구니(shopping.naver.com/cart) 전용 — 1000ms 대기(가상화 목록 전체 렌더)
  // 후 축소 상태 그대로 outerHTML을 찍고 사용자의 원래 화면 비율로 즉시 되돌린다.
  const naverCart = (() => {
    try { return /(^|\.)shopping\.naver\.com$/i.test(location.hostname) && /^\/cart\b/.test(location.pathname) } catch (e) { return false }
  })()
  let zoomTag = null
  if (naverCart) {
    try {
      zoomTag = document.createElement('style')
      zoomTag.setAttribute('data-arge-zoom', '1')
      zoomTag.textContent = 'html{zoom:0.25!important}'
      ;(document.head || document.documentElement).appendChild(zoomTag)
    } catch (e) {}
    await sleep(1000)
  }
  let capturedHtml = null
  try {
    // lazy 이미지가 미로딩 상태면 뷰어에서 문서 하단이 잘려 보인다 — src를 실제 값으로 교체
    try {
      for (const im of document.images) {
        const ds = im.getAttribute('data-src') || im.getAttribute('data-original') || im.getAttribute('data-lazy')
        if (ds && (im.naturalWidth === 0 || !im.src || im.src.indexOf('data:') === 0 || /blank|dummy|placeholder|loading|spinner|transparent|no_img/i.test(im.src))) im.src = ds
      }
    } catch (e) {}
    stampAll()
    channelMeta()
    capturedHtml = document.documentElement.outerHTML
  } catch (e) {
    try { stampAll() } catch (e2) {}
    channelMeta()
  }
  try { if (zoomTag) zoomTag.remove() } catch (e) {}
  try { document.documentElement.style.zoom = '' } catch (e) {}
  const html = capturedHtml || document.documentElement.outerHTML
  return { html, href: location.href, title: document.title }
}

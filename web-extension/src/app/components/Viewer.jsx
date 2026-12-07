import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useStore } from '../store'
import ExcelView from '@renderer/components/ExcelView'
import { buildPreviewHtml, resolveAsset, restoreCheckStates } from '../preview.js'

// app/src/renderer/src/components/Viewer.jsx(v1.51.x) 이식본.
// 바뀐 점: ① 미리보기는 app-mhtml:// 대신 srcdoc + 파트 blob URL, sandbox iframe(스크립트 불가) ② exe가 iframe 안에
// 주입하던 스크립트(문서 크기 측정·V체크 복원·휠 줌·우클릭 pan)를 부모 페이지에서 contentDocument로 수행
// ③ 클릭 매핑 피커·캡처 대기 패널 제거 ④ 2단계: AI 붙여넣기(paste 리스너·AiImagePreview·추출 중 칩) 이식
const CARD_MALLS = new Set(['naver-cart', 'coupang'])

function tabLabel(doc) {
  const base = String(doc.fileName || '').replace(/\.(mhtml?|html?)$/i, '')
  const m = base.match(/^(\d{1,2}-\d{1,2}-\d{1,2})_(.+)$/)
  if (!m) return base
  const mall = String(doc.mallName || '').trim()
  return mall ? `${mall}-${m[1]}` : `${m[2]}-${m[1]}`
}

function Thumb({ src, name }) {
  const [err, setErr] = useState(false)
  useEffect(() => { setErr(false) }, [src])
  if (!src || err) {
    return <div className="flex h-[88px] w-[88px] shrink-0 items-center justify-center rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] text-[24px]">🛒</div>
  }
  return (
    <img src={src} alt={name} referrerPolicy="no-referrer" onError={() => setErr(true)}
      className="h-[88px] w-[88px] shrink-0 rounded-lg border border-[#E2E8F0] bg-white object-cover" />
  )
}

function CartCards({ doc }) {
  const rows = doc.rows || []
  if (!rows.length) {
    return <div className="mx-auto w-full max-w-[620px] px-3 py-6 text-center text-[13px] text-[#64748B]">추출된 품목이 없습니다. 상단 [원본] 탭에서 원문을 확인해 주세요.</div>
  }
  return (
    <div className="mx-auto w-full max-w-[620px] bg-[#F8FAFC] px-3 py-3">
      {rows.map(r => r.isShipping ? (
        <div key={r.key} className="mb-2 flex items-center justify-end gap-2 rounded-lg border border-dashed border-[#CBD5E1] bg-white/80 px-3 py-1.5 text-[12.5px] text-[#475569]">
          <span>🚚</span>
          <span className="font-medium">배송비</span>
          <span className="font-bold text-[#1E293B]">{Number(r.roundedPrice ?? r.unitPrice).toLocaleString()}원</span>
          <span className="text-[11px] text-[#94A3B8]">{r.qty}식</span>
        </div>
      ) : (
        <div key={r.key} className="mb-2 flex gap-3 rounded-xl border border-[#E2E8F0] bg-white p-3 shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
          <Thumb src={resolveAsset(doc.id, r.image)} name={r.name} />
          <div className="min-w-0 flex-1">
            <div className="line-clamp-2 text-[13.5px] font-semibold leading-snug text-[#1E293B]">{r.name}</div>
            {r.spec ? <div className="mt-0.5 truncate text-[12px] text-[#64748B]" title={r.spec}>{r.spec}</div> : null}
            <div className="mt-1.5"><span className="rounded bg-[#F1F5F9] px-1.5 py-0.5 text-[11.5px] text-[#475569]">수량 {r.qty}개</span></div>
            <div className="mt-1 text-right text-[15px] font-bold text-[#1E293B]">{Number(r.roundedPrice ?? r.unitPrice).toLocaleString()}원</div>
          </div>
        </div>
      ))}
    </div>
  )
}

// AI 붙여넣기 이미지 미리보기 — exe Viewer.AiImagePreview와 동일(자연 크기 sizer에 zoom 적용)
function AiImagePreview({ doc }) {
  const zoom = useStore(s => s.zoom)
  const [size, setSize] = useState(null)
  return (
    <div className="p-4">
      <div style={{ width: 'fit-content', margin: '0 auto' }}>
        <div style={{ width: size ? Math.ceil(size.w * zoom) : 'auto', height: size ? Math.ceil(size.h * zoom) : 'auto' }}>
          <img
            src={doc.image}
            alt="붙여넣은 캡처 이미지"
            data-testid="ai-image"
            onLoad={e => setSize({ w: e.target.naturalWidth, h: e.target.naturalHeight })}
            className="rounded-lg border border-[#E2E8F0] bg-white shadow-sm"
            style={{ transform: `scale(${zoom})`, transformOrigin: 'top left', maxWidth: 'none' }}
            draggable={false}
          />
        </div>
      </div>
    </div>
  )
}

export default function Viewer() {
  const docs = useStore(s => s.docs)
  const selectedDocId = useStore(s => s.selectedDocId)
  const selectDoc = useStore(s => s.selectDoc)
  const closeDoc = useStore(s => s.closeDoc)
  const zoom = useStore(s => s.zoom)
  const setZoom = useStore(s => s.setZoom)
  const applyRule = useStore(s => s.applyRule)
  const rules = useStore(s => s.rules)
  const [docUrl, setDocUrl] = useState(null)
  const [previewErr, setPreviewErr] = useState(null)
  const [docSize, setDocSize] = useState(null)
  const [cardMode, setCardMode] = useState(true)
  const iframeRef = useRef(null)
  const fitFitRef = useRef(null)
  const scrollRef = useRef(null)
  const zoomRef = useRef(zoom)
  const panRef = useRef(null)
  const [panning, setPanning] = useState(false)

  const startPan = (x, y) => { panRef.current = { x, y }; setPanning(true) }
  const panTo = (x, y) => {
    const p = panRef.current
    const el = scrollRef.current
    if (!p || !el) return
    if (p.x === null) { p.x = x; p.y = y; return }
    el.scrollLeft -= x - p.x
    el.scrollTop -= y - p.y
    p.x = x
    p.y = y
  }
  const panBy = (dx, dy) => {
    const el = scrollRef.current
    if (!el) return
    el.scrollLeft -= dx
    el.scrollTop -= dy
  }
  const endPan = () => { panRef.current = null; setPanning(false) }

  const zoomAnchorRef = useRef(null)
  const wheelAccRef = useRef(0)
  const wheelZoom = (docX, docY, vx, vy, deltaY) => {
    const el = scrollRef.current
    if (!el) return
    wheelAccRef.current += deltaY
    let steps = 0
    while (wheelAccRef.current <= -50) { steps++; wheelAccRef.current += 50 }
    while (wheelAccRef.current >= 50) { steps--; wheelAccRef.current -= 50 }
    if (!steps) return
    const st = useStore.getState()
    const sens = Math.min(10, Math.max(0.5, Number(st.zoomSensitivity) || 1.7)) / 100
    const next = Math.min(3, Math.max(0.08, st.zoom + steps * sens))
    if (next === st.zoom) { wheelAccRef.current = 0; return }
    zoomAnchorRef.current = { docX, docY, vx, vy }
    st.setZoom(next)
  }

  const selected = docs.find(d => d.id === selectedDocId)
  const aiPendingCount = docs.filter(d => d.aiPending).length
  const aiExtract = useStore(s => s.aiExtract)

  // [AI 이미지 추출] — 이미지(Ctrl+V)를 붙여넣으면 AI가 품목을 추출해 표에 채운다(exe와 같이 창 전체 paste).
  // 텍스트 붙여넣기(셀 편집 등)는 건드리지 않고 이미지 항목이 있을 때만 가로챈다.
  useEffect(() => {
    const onPaste = (e) => {
      const items = (e.clipboardData && e.clipboardData.items) || []
      for (const it of items) {
        if (it.type && it.type.startsWith('image/')) {
          e.preventDefault()
          const f = it.getAsFile()
          if (!f) return
          const reader = new FileReader()
          reader.onload = () => aiExtract(String(reader.result))
          reader.readAsDataURL(f)
          return
        }
      }
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [aiExtract])

  // 선택 문서의 미리보기 HTML 생성(캡처 문서만)
  useEffect(() => {
    setDocSize(null)
    setPreviewErr(null)
    if (!selected || selected.type !== 'capture') { setDocUrl(null); return }
    if (selected.previewError) { setDocUrl(null); setPreviewErr(selected.previewError); return }
    try {
      setDocUrl(buildPreviewHtml(selected.id))
    } catch (e) {
      setDocUrl(null)
      setPreviewErr(String((e && e.message) || e))
    }
  }, [selectedDocId, selected && selected.type, selected && selected.previewError])

  // iframe 로드 후 부모에서 문서 크기 측정·V체크 복원·휠/pan 연결(iframe은 스크립트가 꺼져 있다)
  const onFrameLoad = () => {
    const f = iframeRef.current
    let doc = null
    try { doc = f && f.contentDocument } catch { doc = null }
    if (!doc) return
    restoreCheckStates(doc)
    const measure = () => {
      try {
        const h = Math.max(doc.documentElement.scrollHeight, doc.body ? doc.body.scrollHeight : 0)
        const w = Math.max(doc.documentElement.scrollWidth, doc.body ? doc.body.scrollWidth : 0)
        if (h > 0) {
          setDocSize(prev => (prev && prev.h === Math.ceil(h) && prev.w === Math.ceil(Math.max(w, 1)) ? prev : { h: Math.ceil(h), w: Math.ceil(Math.max(w, 1)) }))
          const st = useStore.getState()
          const fitDoc = st.docs.find(d => d.id === st.selectedDocId)
          if (fitDoc && fitFitRef.current !== fitDoc.id) {
            const el = scrollRef.current
            if (el && w > el.clientWidth * 1.15) {
              fitFitRef.current = fitDoc.id
              const fit = Math.max(0.08, Math.min(1, (el.clientWidth - 24) / w))
              st.setZoom(Number(fit.toFixed(3)))
            }
          }
        }
      } catch {}
    }
    measure()
    try {
      const ro = new ResizeObserver(measure)
      ro.observe(doc.documentElement)
      f.__ro && f.__ro.disconnect()
      f.__ro = ro
    } catch {}
    setTimeout(measure, 500)
    setTimeout(measure, 2000)
    const win = doc.defaultView
    let pan = null
    win.addEventListener('mousedown', (e) => {
      if (e.button === 1 || e.button === 2) { pan = e.button; e.preventDefault(); startPan(null, null) }
      else if (pan !== null) { pan = null; endPan() }
    }, true)
    win.addEventListener('mousemove', (e) => { if (pan !== null && panRef.current) panBy(e.movementX || 0, e.movementY || 0) }, true)
    win.addEventListener('mouseup', () => { if (pan !== null) { pan = null; endPan() } }, true)
    win.addEventListener('contextmenu', (e) => { e.preventDefault() }, true)
    win.addEventListener('auxclick', (e) => { if (e.button === 1) e.preventDefault() }, true)
    // 미리보기 안의 링크·폼은 동작하지 않게(캡처 원본 보기 전용)
    win.addEventListener('click', (e) => {
      const a = e.target && e.target.closest && e.target.closest('a[href],button,input[type=submit]')
      if (a) e.preventDefault()
    }, true)
    win.addEventListener('wheel', (e) => {
      e.preventDefault()
      const el = scrollRef.current
      if (!el) return
      const z = useStore.getState().zoom
      const vx = (e.clientX || 0) * z - el.scrollLeft
      const vy = (e.clientY || 0) * z - el.scrollTop
      wheelZoom(e.clientX || 0, e.clientY || 0, vx, vy, e.deltaY || 0)
    }, { passive: false, capture: true })
  }

  useEffect(() => {
    if (!panning) return
    const onUp = () => endPan()
    window.addEventListener('mouseup', onUp, true)
    return () => window.removeEventListener('mouseup', onUp, true)
  }, [panning])

  useLayoutEffect(() => {
    const el = scrollRef.current
    const prev = zoomRef.current
    zoomRef.current = zoom
    if (!el || prev === zoom) return
    const a = zoomAnchorRef.current
    zoomAnchorRef.current = null
    if (a) {
      el.scrollLeft = a.docX * zoom - a.vx
      el.scrollTop = a.docY * zoom - a.vy
      return
    }
    const docX = (el.scrollLeft + el.clientWidth / 2) / prev
    const docY = (el.scrollTop + el.clientHeight / 2) / prev
    el.scrollLeft = docX * zoom - el.clientWidth / 2
    el.scrollTop = docY * zoom - el.clientHeight / 2
  }, [zoom])

  const renderW = docSize ? docSize.w : null
  const hasCards = !!(selected && selected.type === 'capture' && CARD_MALLS.has(selected.ruleId) && selected.rows && selected.rows.some(r => !r.isShipping))
  const useCards = cardMode && hasCards

  const docViewActive = !!((docUrl || (selected && selected.ai)) && !useCards && !(selected && selected.excel))
  useEffect(() => {
    if (!docViewActive) return
    const el = scrollRef.current
    if (!el) return
    const onWheel = (e) => {
      e.preventDefault()
      const rect = el.getBoundingClientRect()
      const vx = e.clientX - rect.left
      const vy = e.clientY - rect.top
      const z = useStore.getState().zoom
      wheelZoom((el.scrollLeft + vx) / z, (el.scrollTop + vy) / z, vx, vy, e.deltaY)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [docViewActive])

  const zbtn = 'rounded-md border border-[#E2E8F0] bg-white px-2 py-0.5 text-[12px] text-[#334155] transition-colors duration-150 hover:bg-[#F1F5F9]'

  return (
    <section className="relative flex h-full min-w-0 flex-1 flex-col bg-white">
      <div className="flex items-center gap-1 overflow-x-auto border-b border-[#E2E8F0] bg-white px-1 py-1" style={{ zoom: 1.5 }} data-testid="doc-tabs">
        {docs.length === 0 && (
          <span className="px-2 py-1 text-[12px] text-[#94A3B8]">쇼핑몰 화면에서 🧩 품의캡처 아이콘을 누르면 여기에 표시됩니다</span>
        )}
        {docs.map(d => (
          <button
            key={d.id}
            onClick={() => selectDoc(d.id)}
            className={`group flex max-w-[240px] shrink-0 items-center gap-1 rounded-t-lg px-2.5 py-1.5 text-[11.5px] transition-colors duration-150 ${
              d.id === selectedDocId ? 'bg-[#EEEDFE] font-semibold text-[#5B4DFB] shadow-[inset_0_-2px_0_#5B4DFB]' : 'bg-[#F8FAFC] text-[#64748B] hover:bg-[#F1F5F9]'
            }`}
            title={d.sourceUrl}
          >
            <span className="truncate">
              {d.aiPending && '⏳ '}
              {!d.ruleId && d.type === 'capture' && '⚠ '}
              {tabLabel(d)}
            </span>
            <span className="ml-1 rounded px-1 text-[#94A3B8] opacity-0 hover:bg-[#E2E8F0] group-hover:opacity-100" onClick={e => { e.stopPropagation(); closeDoc(d.id) }}>✕</span>
          </button>
        ))}
      </div>

      <div className="flex items-center gap-2 border-b border-[#E2E8F0] bg-[#F8FAFC] px-2 py-1">
        {aiPendingCount > 0 && (
          <span className="animate-pulse rounded-md bg-[#EEEDFE] px-2 py-0.5 text-[12px] font-bold text-[#5B4DFB]" data-testid="ai-pending">🤖 AI 추출 중... ({aiPendingCount})</span>
        )}
        {hasCards && (
          <div className="flex overflow-hidden rounded-md border border-[#E2E8F0]">
            <button className={`px-2 py-0.5 text-[12px] transition-colors duration-150 ${useCards ? 'bg-[#5B4DFB] font-semibold text-white' : 'bg-white text-[#334155] hover:bg-[#F1F5F9]'}`} onClick={() => setCardMode(true)}>카드</button>
            <button className={`px-2 py-0.5 text-[12px] transition-colors duration-150 ${!useCards ? 'bg-[#5B4DFB] font-semibold text-white' : 'bg-white text-[#334155] hover:bg-[#F1F5F9]'}`} onClick={() => setCardMode(false)}>원본</button>
          </div>
        )}
        {!useCards && (
          <>
            <button className={zbtn} onClick={() => setZoom(zoom + 0.1)}>＋ 확대</button>
            <button className={zbtn} onClick={() => setZoom(zoom - 0.1)}>－ 축소</button>
            <button className={zbtn} onClick={() => setZoom(1)}>100%</button>
            <span className="text-[11px] text-[#64748B]">{Math.round(zoom * 100)}%</span>
          </>
        )}
        <div className="ml-auto flex items-center gap-1 text-[11px] text-[#64748B]">
          {selected && (
            <>
              <span data-testid="mall-name">{selected.mallName}</span>
              <select
                className="rounded-md border border-[#E2E8F0] bg-white px-1 py-0.5 text-[11px] text-[#334155]"
                value={selected.ruleId || ''}
                disabled={selected.type !== 'capture' || !!selected.previewError || !!selected.ai}
                onChange={e => e.target.value && applyRule(selected.id, e.target.value)}
                title="다른 쇼핑몰 규칙으로 다시 추출합니다"
              >
                <option value="">규칙 수동 선택</option>
                {rules.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </>
          )}
        </div>
      </div>

      <div
        ref={scrollRef}
        className="min-h-0 flex-1 bg-[#EAECEF]"
        style={{ overflow: 'auto', cursor: panning ? 'grabbing' : undefined }}
        onMouseDown={e => { if (e.button === 1 || e.button === 2) { e.preventDefault(); startPan(e.clientX, e.clientY) } }}
        onAuxClick={e => { if (e.button === 1) e.preventDefault() }}
        onContextMenu={e => { if (panRef.current || docViewActive) e.preventDefault() }}
      >
        {selected && selected.excel ? (
          <ExcelView doc={selected} />
        ) : selected && selected.ai ? (
          <AiImagePreview doc={selected} />
        ) : useCards ? (
          <CartCards doc={selected} />
        ) : docUrl ? (
          <div style={{ width: renderW ? Math.ceil(renderW * zoom) : '100%', height: docSize ? Math.ceil(docSize.h * zoom) : '80vh', position: 'relative' }}>
            <iframe
              key={selected.id}
              ref={iframeRef}
              srcDoc={docUrl}
              onLoad={onFrameLoad}
              className="viewer-frame"
              data-testid="preview-frame"
              style={{
                position: 'absolute', top: 0, left: 0,
                width: renderW || '100%',
                height: docSize ? docSize.h : '100%',
                transform: `scale(${zoom})`, transformOrigin: 'top left', border: 0, background: '#fff'
              }}
              sandbox="allow-same-origin"
              referrerPolicy="no-referrer"
              title="캡처 미리보기"
            />
          </div>
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-3 bg-[#F8FAFC] px-6 text-center text-[13px] text-[#64748B]">
            <svg width="96" height="96" viewBox="0 0 96 96" fill="none" aria-hidden="true">
              <rect x="14" y="10" width="50" height="62" rx="8" fill="#EEEDFE" />
              <rect x="22" y="22" width="34" height="5" rx="2.5" fill="#C9C3FC" />
              <rect x="22" y="33" width="34" height="5" rx="2.5" fill="#C9C3FC" />
              <rect x="22" y="44" width="22" height="5" rx="2.5" fill="#DDD9FC" />
              <circle cx="66" cy="62" r="18" fill="#5B4DFB" />
              <path d="M58 62l6 6 12-12" stroke="#fff" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" fill="none" />
            </svg>
            {previewErr
              ? <span className="text-red-600">미리보기를 만들 수 없습니다: {previewErr}</span>
              : selected
                ? '이 문서는 미리보기가 없습니다 (직접 입력)'
                : <>쇼핑몰 주문서/장바구니 화면에서 브라우저 툴바의 <b>품의캡처</b> 아이콘을 누르면 주문 화면이 여기에 표시됩니다</>}
            {!selected && <div className="mt-1 text-[12px] text-[#94A3B8]">저장해 둔 MHTML/HTML 파일은 상단 <b>캡처 파일 열기</b> 또는 이 화면에 끌어다 놓기로 열 수 있습니다</div>}
            {!selected && (
              <div className="mt-1 max-w-[560px] text-[12px] text-[#94A3B8]" data-testid="ai-paste-hint">
                화면 캡처 이미지를 <b>Ctrl+V</b>로 붙여넣으면 AI가 품목을 추출합니다(설정에서 API 키 저장 필요).
                붙여넣은 <b>이미지는 설정에서 고른 외부 AI 제공사(Gemini·Claude·ChatGPT)로 전송</b>됩니다.
              </div>
            )}
          </div>
        )}
      </div>

      {panning && (
        <div className="absolute inset-0 z-20 cursor-grabbing"
          onMouseMove={e => panTo(e.clientX, e.clientY)}
          onMouseUp={endPan}
          onMouseLeave={endPan}
          onContextMenu={e => e.preventDefault()} />
      )}
    </section>
  )
}

import React, { useEffect, useRef, useState } from 'react'
import { useStore } from './store'
import Header from './components/Header'
import Viewer from './components/Viewer'
import StatusBar from './components/StatusBar'
import DialogHost from './components/DialogHost'
import SettingsModal from './components/SettingsModal'
import RequisitionPage from './components/RequisitionPage'
// 기존 렌더러 컴포넌트를 복사 없이 재사용(이 폴더의 store로 연결 — scripts/shared-config.mjs)
import Grid from '@renderer/components/Grid'
import TeacherNameModal from '@renderer/components/TeacherNameModal'
import Toasts from '@renderer/components/Toasts'
import * as platform from './platform.js'

const ext = globalThis.chrome ?? globalThis.whale ?? globalThis.browser

export default function App() {
  // #requisition 해시 = 품의 개요 작성 프로그램 별도 창(exe와 동일) — 메인 UI 없이 서브 프로그램만 렌더
  if (window.location.hash.replace('#', '') === 'requisition') {
    return (
      <>
        <RequisitionPage />
        <DialogHost />
        <Toasts />
      </>
    )
  }
  return <MainApp />
}

function MainApp() {
  const init = useStore(s => s.init)
  const settingsModal = useStore(s => s.settingsModal)
  const teacherNameModal = useStore(s => s.teacherNameModal)
  const splitRatio = useStore(s => s.splitRatio)
  const setSplitRatio = useStore(s => s.setSplitRatio)
  const containerRef = useRef(null)
  const dragging = useRef(false)
  const [dragOverlay, setDragOverlay] = useState(false)
  const [fileDrag, setFileDrag] = useState(false)

  useEffect(() => {
    init()
    // 서비스워커 ↔ 앱 탭: ping(열린 앱 탭 찾기)과 새 캡처 알림
    let myTab = null
    try { ext.tabs.getCurrent(t => { myTab = t || null }) } catch {}
    const onMsg = (msg, _sender, sendResponse) => {
      if (!msg || typeof msg !== 'object') return
      if (msg.type === 'pumui-ping') {
        if (myTab) sendResponse({ tabId: myTab.id, windowId: myTab.windowId })
        return
      }
      // 초기화(세션 복원) 전 알림은 무시 — init 마지막에 대기 캡처를 한꺼번에 적재한다
      if (msg.type === 'pumui-new-capture' && useStore.getState().ready) useStore.getState().ingestPending()
    }
    try { ext.runtime.onMessage.addListener(onMsg) } catch {}
    // 탭이 다시 보일 때도 대기 중인 캡처를 확인(알림 메시지를 놓친 경우 대비)
    const onVis = () => { if (document.visibilityState === 'visible' && useStore.getState().ready) useStore.getState().ingestPending() }
    document.addEventListener('visibilitychange', onVis)
    return () => {
      try { ext.runtime.onMessage.removeListener(onMsg) } catch {}
      document.removeEventListener('visibilitychange', onVis)
    }
  }, [])

  useEffect(() => {
    const onMove = (e) => {
      if (!dragging.current || !containerRef.current) return
      const rect = containerRef.current.getBoundingClientRect()
      setSplitRatio((e.clientX - rect.left) / rect.width)
    }
    const onUp = () => {
      if (!dragging.current) return
      dragging.current = false
      setDragOverlay(false)
      platform.setSetting('splitRatio', useStore.getState().splitRatio)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
  }, [setSplitRatio])

  const startDrag = (e) => {
    e.preventDefault()
    dragging.current = true
    setDragOverlay(true)
  }
  const resetRatio = () => {
    setSplitRatio(2 / 3)
    platform.setSetting('splitRatio', 2 / 3)
  }

  // 파일 드래그앤드롭 — 캡처(MHTML/HTML)는 문서로, 엑셀은 불러오기로
  const onDragOver = (e) => {
    if (e.dataTransfer && [...(e.dataTransfer.types || [])].includes('Files')) {
      e.preventDefault()
      setFileDrag(true)
    }
  }
  const onDrop = async (e) => {
    e.preventDefault()
    setFileDrag(false)
    const files = [...((e.dataTransfer && e.dataTransfer.files) || [])]
    const caps = files.filter(f => /\.(mhtml?|html?)$/i.test(f.name))
    const xls = files.filter(f => /\.(xls|xlsx)$/i.test(f.name))
    const st = useStore.getState()
    if (caps.length) await st.openFiles(caps)
    for (const f of xls) await st.loadExcelFlow(f)
    if (!caps.length && !xls.length && files.length) st.toast('MHTML·HTML 캡처 파일 또는 엑셀(.xls/.xlsx)만 열 수 있습니다', 'warn')
  }

  const pct = Math.round(splitRatio * 100)

  return (
    <div
      className="flex h-full flex-col bg-[#F4F6F8] text-[#334155]"
      onDragOver={onDragOver}
      onDragLeave={(e) => { if (e.currentTarget === e.target) setFileDrag(false) }}
      onDrop={onDrop}
    >
      <Header />
      <div ref={containerRef} className="app-main relative flex min-h-0 flex-1 gap-4 overflow-x-auto px-4 py-4">
        <div className="min-w-0 overflow-hidden rounded-2xl bg-white shadow-[0_4px_12px_rgba(0,0,0,0.03)]" style={{ width: `${pct}%` }}>
          <Viewer />
        </div>
        <div
          className="group relative w-1.5 shrink-0 cursor-col-resize rounded-full bg-[#E2E8F0] transition-colors duration-150 hover:bg-[#5B4DFB]"
          title="드래그하여 좌/우 크기 조절 (더블클릭 시 2/3 기본 복원)"
          onPointerDown={startDrag}
          onDoubleClick={resetRatio}
        >
          <div className="absolute left-1/2 top-[45%] h-8 w-0.5 -translate-x-1/2 rounded bg-[#94A3B8] group-hover:bg-white" />
        </div>
        <div className="min-w-0 flex-1 overflow-hidden rounded-2xl bg-white shadow-[0_4px_12px_rgba(0,0,0,0.03)]">
          <Grid />
        </div>
        {dragOverlay && <div className="absolute inset-0 z-30 cursor-col-resize" />}
      </div>
      <StatusBar />
      {settingsModal && <SettingsModal />}
      {teacherNameModal && <div className="tn-modal-wrap"><TeacherNameModal /></div>}
      <DialogHost />
      <Toasts />
      {fileDrag && (
        <div className="pointer-events-none fixed inset-0 z-[70] flex items-center justify-center bg-[#5B4DFB]/10">
          <div className="rounded-2xl border-2 border-dashed border-[#5B4DFB] bg-white/90 px-8 py-6 text-[16px] font-bold text-[#5B4DFB]">
            여기에 놓으면 캡처(MHTML/HTML) 또는 엑셀을 엽니다
          </div>
        </div>
      )}
    </div>
  )
}

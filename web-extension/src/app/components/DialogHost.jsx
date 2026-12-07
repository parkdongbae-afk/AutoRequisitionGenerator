import React, { useEffect } from 'react'
import { useStore } from '../store'

// exe의 dialog.showMessageBox(alert-box / excel-load-confirm) 대체 — 화면 안 모달
export default function DialogHost() {
  const dialog = useStore(s => s.dialog)
  const closeDialog = useStore(s => s.closeDialog)

  useEffect(() => {
    if (!dialog) return
    const onKey = (e) => {
      if (e.key === 'Escape') closeDialog(dialog.cancelIndex)
      else if (e.key === 'Enter') closeDialog(0)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [dialog, closeDialog])

  if (!dialog) return null
  return (
    // 뷰포트 맞춤: 크기 제한은 zoom 없는 바깥 상자(.modal-panel), 확대는 제목·본문·버튼 줄에만 — 긴 메시지는 본문만 스크롤
    <div className="modal-overlay fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/40 backdrop-blur-sm" data-testid="dialog">
      <div className="modal-panel w-[644px] rounded-2xl bg-white shadow-2xl">
        {dialog.title && (
          <div className="shrink-0 border-b border-[#E2E8F0] px-4 py-3 text-[14px] font-bold text-[#1E293B]" style={{ zoom: 1.4 }}>{dialog.title}</div>
        )}
        <div className="modal-body">
          <div className="whitespace-pre-line break-words px-5 py-4 text-[13px] leading-relaxed text-[#334155]" style={{ zoom: 1.4 }} data-testid="dialog-message">{dialog.message}</div>
        </div>
        <div className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-[#F1F5F9] px-4 py-3" style={{ zoom: 1.4 }}>
          {dialog.buttons.map((b, i) => (
            <button
              key={i}
              autoFocus={i === 0}
              className={i === 0
                ? 'rounded-md bg-[#5B4DFB] px-4 py-1.5 text-[12.5px] font-bold text-white hover:bg-[#4C3DE6]'
                : 'rounded-md border border-[#E2E8F0] bg-white px-4 py-1.5 text-[12.5px] font-semibold text-[#334155] hover:bg-[#F1F5F9]'}
              onClick={() => closeDialog(i)}
            >
              {b}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}

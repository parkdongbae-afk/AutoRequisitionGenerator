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
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/40 backdrop-blur-sm" data-testid="dialog">
      <div className="w-[460px] max-w-[92vw] rounded-2xl bg-white shadow-2xl" style={{ zoom: 1.4 }}>
        {dialog.title && (
          <div className="border-b border-[#E2E8F0] px-4 py-3 text-[14px] font-bold text-[#1E293B]">{dialog.title}</div>
        )}
        <div className="whitespace-pre-line px-5 py-4 text-[13px] leading-relaxed text-[#334155]" data-testid="dialog-message">{dialog.message}</div>
        <div className="flex justify-end gap-2 border-t border-[#F1F5F9] px-4 py-3">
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

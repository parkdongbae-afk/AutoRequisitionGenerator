import React from 'react'
import { useStore } from '../store'
import { appVersion, supportsFileSystemAccess } from '../platform.js'

const ROUND_MODES = [
  { id: 'ceil10', label: '올림' },
  { id: 'ceil100', label: '백원 단위 올림' },
  { id: 'ceil1000', label: '천원 단위 올림' }
]

// exe StatusBar에서 관리자용 칩을 뺀 버전. [품의 개요 작성]은 exe처럼 별도 창(확장 팝업 창)을 연다.
export default function StatusBar() {
  const docs = useStore(s => s.docs)
  const saveExcelAs = useStore(s => s.saveExcelAs)
  const roundMode = useStore(s => s.roundMode)
  const setRoundMode = useStore(s => s.setRoundMode)
  const excelFileName = useStore(s => s.excelFileName)
  const openRequisition = useStore(s => s.openRequisition)
  const sendItemsToEdufine = useStore(s => s.sendItemsToEdufine)
  const fsa = supportsFileSystemAccess()

  const itemCount = docs.reduce((n, d) => n + d.rows.length, 0)
  const grandTotal = docs.reduce((n, d) => n + d.rows.reduce((m, r) => m + (r.qty || 0) * (r.roundedPrice || 0), 0), 0)

  return (
    <footer className="app-statusbar flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-[#E2E8F0] bg-white px-5 py-2.5 text-[12px] text-[#334155]" style={{ zoom: 1.5 }}>
      <span className="text-[10px] text-[#CBD5E1]" title={`품의캡처 v${appVersion()}`}>v{appVersion()}</span>
      {excelFileName && (
        <span className="max-w-[260px] truncate rounded-full border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1 text-[11px] text-[#64748B]" title={`저장 파일: ${excelFileName} — [엑셀에 저장]은 이 파일을 현재 표로 교체합니다`}>
          💾 {excelFileName}
        </span>
      )}
      <div className="ml-auto flex flex-wrap items-center justify-end gap-x-3 gap-y-1">
        <span className="flex items-center gap-2 rounded-full border border-[#DDD9FC] bg-[#EEEDFE] px-4 py-1" title="배송비 행을 포함한 모든 품목 행 수">
          <span className="text-[16px] text-[#4C3DE6]">품목</span>
          <b className="text-[16px] font-bold text-[#5B4DFB]" data-testid="item-count">{itemCount}건</b>
        </span>
        <span className="flex items-center gap-2 rounded-full border border-[#DDD9FC] bg-[#EEEDFE] px-4 py-1" title="모든 문서 품목의 수량×예상단가 합계 + 배송비 (백원/천원 단위 올림은 엑셀 저장 시 반영)">
          <span className="text-[16px] text-[#4C3DE6]">총액</span>
          <b className="text-[16px] font-bold text-[#5B4DFB]" data-testid="grand-total">{grandTotal.toLocaleString()}원</b>
        </span>
        <label className="flex items-center gap-1.5 text-[#64748B]" title="백원/천원 단위 올림 선택 시 상품 예상단가를 올림해 엑셀에 저장합니다">
          단가
          <select
            className="rounded-lg border border-[#E2E8F0] bg-white px-1.5 py-1 text-[#1E293B] transition-colors duration-150 hover:border-[#CBD5E1]"
            value={roundMode}
            onChange={e => setRoundMode(e.target.value)}
          >
            {ROUND_MODES.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}
          </select>
        </label>
        <button
          className="rounded-[10px] bg-[#EEEDFE] px-5 py-2 text-[12.5px] font-bold text-[#5B4DFB] transition-all duration-150 hover:scale-[1.02] hover:bg-[#E0DCFD] active:scale-[1.0] active:bg-[#D5CFFC]"
          data-testid="save-excel"
          onClick={() => saveExcelAs()}
          title={fsa
            ? (excelFileName ? `${excelFileName} 파일을 현재 표 내용으로 교체 저장 — 배송비는 가격별 합산, 백원/천원 올림 선택 시 예상단가에 반영` : '저장 위치를 지정해 엑셀에 저장 — 다음부터는 같은 파일을 현재 표 내용으로 교체')
            : '이 브라우저는 파일 직접 저장을 지원하지 않아 다운로드 폴더에 저장합니다'}
        >
          엑셀에 저장
        </button>
        {fsa && excelFileName && (
          <button
            className="rounded-[10px] px-2 py-2 text-[11.5px] font-semibold text-[#64748B] transition-colors duration-150 hover:bg-[#F1F5F9] hover:text-[#1E293B]"
            onClick={() => saveExcelAs({ saveAs: true })}
            title="다른 파일(새 위치·새 이름)에 저장합니다"
          >
            다른 이름으로…
          </button>
        )}
        <button
          className="rounded-[10px] bg-[#EEEDFE] px-5 py-2 text-[12.5px] font-bold text-[#5B4DFB] transition-all duration-150 hover:scale-[1.02] hover:bg-[#E0DCFD] active:scale-[1.0] active:bg-[#D5CFFC]"
          data-testid="send-edufine"
          onClick={e => sendItemsToEdufine({ diagnose: e.shiftKey })}
          title="열려 있는 K-에듀파인 품의등록 화면의 품목내역에 현재 표(엑셀에 저장되는 내용)를 자동 입력합니다 — 저장은 에듀파인에서 직접 누릅니다. Shift+클릭: 화면 진단 파일 저장"
        >
          에듀파인 입력
        </button>
        <button
          className="rounded-[10px] bg-[#EEEDFE] px-5 py-2 text-[12.5px] font-bold text-[#5B4DFB] transition-all duration-150 hover:scale-[1.02] hover:bg-[#E0DCFD] active:scale-[1.0] active:bg-[#D5CFFC]"
          data-testid="open-requisition"
          onClick={() => openRequisition()}
          title="품의 개요 작성 프로그램 — 사업관리카드(예산) 선택과 메인 품목 데이터로 품의 개요를 자동 생성해 USE.TXT로 저장합니다"
        >
          품의 개요 작성
        </button>
      </div>
    </footer>
  )
}

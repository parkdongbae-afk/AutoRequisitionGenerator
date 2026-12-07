import React from 'react'
import { useStore } from '../store'

// exe Header에서 Electron 전용 버튼(폴더 열기·규칙 추가·반반·북마크릿·확장 설치·규칙 관리)을 뺐다.
// 2단계 기능 위치(원본과 같음): 품의 개요 작성(StatusBar), AI 이미지 추출(Viewer 붙여넣기), 규칙 업데이트(설정)
export default function Header() {
  const openFiles = useStore(s => s.openFiles)
  const loadExcelFlow = useStore(s => s.loadExcelFlow)
  const setSettingsModal = useStore(s => s.setSettingsModal)

  const btn = 'rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1.5 text-[12.5px] font-medium text-[#334155] transition-colors duration-150 hover:border-[#CBD5E1] hover:bg-[#F1F5F9] active:bg-[#E2E8F0]'

  return (
    <header className="app-header flex flex-wrap items-center gap-2 border-b border-[#E2E8F0] bg-white px-5 py-3 text-[#1E293B]" style={{ zoom: 1.5 }}>
      <h1 className="mr-4 flex items-center gap-2 text-[18px] font-bold tracking-tight text-[#5B4DFB]">
        <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#EEEDFE] text-[15px]">📦</span>
        자동 품의 요구 생성기
        <span className="rounded-md bg-[#EEEDFE] px-1.5 py-0.5 text-[10.5px] font-semibold text-[#5B4DFB]">품의캡처 확장</span>
      </h1>
      <button className={btn} data-testid="open-files" onClick={() => openFiles()} title="저장해 둔 MHTML/HTML 캡처 파일을 엽니다 (파일을 화면에 끌어다 놓아도 됩니다)">
        캡처 파일 열기
      </button>
      <button className={btn} data-testid="load-excel" onClick={() => loadExcelFlow()} title="기존 품목내역 엑셀(.xls/.xlsx)의 품목을 표로 불러옵니다">
        기존 엑셀 불러오기
      </button>
      <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
        <button
          className="rounded-md px-2.5 py-1 text-[12.5px] font-bold text-[#64748B] transition-colors duration-150 hover:bg-[#F1F5F9] hover:text-[#1E293B]"
          onClick={() => setSettingsModal(true)}
          title="설정 — 규칙 업데이트, 교원 이름, 화면 배율, 저장 파일 연결, AI 이미지 추출"
        >
          ⚙ 설정
        </button>
      </div>
    </header>
  )
}

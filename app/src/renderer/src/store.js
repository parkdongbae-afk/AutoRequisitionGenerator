import { create } from 'zustand'
import { rowsFromAiResult, AI_PROVIDER_DEFAULTS } from '../../main/lib/ai-extract.js'

let seq = 1
const nextRowKey = () => `r${seq++}`

const RULE_REJECT_MESSAGES = {
  naver: '상품이 모두 보이도록 V를 누른 상태에서 품의 캡처 해주세요.',
  'naver-cart': '네이버 장바구니에서 V체크된 상품이 없습니다.\nV체크 후 품의캡쳐를 눌러주세요.',
  coupang: '장바구니 상태에서 품의캡쳐 해주세요.',
  ic114: '장바구니 상태에서 품의캡쳐를 누르세요. 주문하기 화면에서 배송비는 반드시 확인해 보세요.',
  'emartmall-cart': 'e마트몰은 주문서 상태에서만 추출할 수 있습니다.\n주문서 상태에서 눌러 주세요.',
  'emartmall': 'e마트몰은 주문서 상태에서만 추출할 수 있습니다.\n주문서 상태에서 눌러 주세요.',
  'kyobo-cart': '교보문고 장바구니에서 V체크된 상품이 없습니다.\nV체크 후 품의캡쳐를 눌러주세요.',
  aladin: '알라딘 장바구니에서 V체크된 상품이 없습니다.\nV체크 후 품의캡쳐를 눌러주세요.',
  'gmarket-cart': 'G마켓 장바구니에서 V체크된 상품이 없습니다.\nV체크 후 품의캡쳐를 눌러주세요.',
  'st11-cart': '11번가 장바구니에서 V체크된 상품이 없습니다.\nV체크 후 품의캡쳐를 눌러주세요.',
  daisomall: '다이소몰 장바구니에서 V체크된 상품이 없습니다.\nV체크 후 품의캡쳐를 눌러주세요.',
  dreamdepot: '드림디포 장바구니에서 V체크된 상품이 없습니다.\nV체크 후 품의캡쳐를 눌러주세요.',
  'icecream-cart': '아이스크림몰 장바구니에서 V체크된 상품이 없습니다.\nV체크 후 품의캡쳐를 눌러주세요.',
  'auction-cart': '옥션 장바구니에서 V체크된 상품이 없습니다.\nV체크 후 품의캡쳐를 눌러주세요.',
  'alphamall-cart': '알파몰 장바구니에서 V체크된 상품이 없습니다.\nV체크 후 품의캡쳐를 눌러주세요.',
  'yes24-cart': '예스24 카트에서 V체크된 상품이 없습니다.\nV체크 후 품의캡쳐를 눌러주세요.',
  officedepot: '오피스디포 장바구니에서 V체크된 상품이 없습니다.\nV체크 후 품의캡쳐를 눌러주세요.'
}

// 체크 상태를 읽지 못해 전체 추출로 폴백한 문서에만 표시 (doc.checkedFallback)
const CART_FALLBACK_NOTICE = '이 쇼핑몰은 수동 저장(MHTML)에서는 V체크 여부를 읽지 못해\n장바구니의 모든 상품이 추가되었습니다. 선택하지 않은 상품은 표에서 행을 삭제해 주세요.\n\n품의캡처(익스텐션·북마크릿)로 다시 담으면 V체크된 상품만 자동 추출됩니다.'

// 페이지가 알려주는 체크 상품 수보다 캡처에 저장된 행이 적은 경우 (doc.countMismatch)
const countMismatchNotice = m =>
  `장바구니에 체크된 상품은 ${m.expected}개인데, 캡처 파일에는 ${m.actual}개만 저장되어 있습니다.\n` +
  '브라우저 저장 시 일부 상품이 누락된 것입니다. 누락된 상품은 표에 없으니 확인해 주세요.\n\n' +
  '저장 전 장바구니를 끝까지 스크롤해 모든 상품이 화면에 그려진 뒤 다시 저장하거나,\n' +
  '품의캡처(익스텐션·북마크릿)로 다시 담아 주세요.'

function withKeys(doc) {
  doc.rows = (doc.rows || []).map(r => ({ ...r, key: nextRowKey() }))
  return doc
}

// 단가 올림 처리 — ceil10: 기본(10원 단위, 추출 시 적용값 그대로), ceil100: 백원, ceil1000: 천원
export function roundUnitPrice(price, mode) {
  const p = Number(price) || 0
  if (mode === 'ceil100') return Math.ceil(p / 100) * 100
  if (mode === 'ceil1000') return Math.ceil(p / 1000) * 1000
  return p
}

export const useStore = create((set, get) => ({
  docs: [],
  selectedDocId: null,
  zoom: 1,
  excelPath: null,
  excelCount: 0,
  status: '',
  rules: [],
  mapping: null,
  toasts: [],
  extensionModal: false,
  bookmarkModal: false,
  rulesModal: false,
  settingsModal: false,
  adminModal: false,
  showOpenFolder: false,
  showOpenFiles: false,
  showBookmarkAdd: true,
  showExtensionAdd: true,
  showHalfButton: true,
  showRequisition: true,
  halfMode: false,
  showRuleAdd: false,
  showExcelLoad: false,
  showRulesManage: false,
  adminShowStatusInfo: false,
  roundMode: 'ceil10',
  zoomSensitivity: 1.7,
  gridFontScale: 1.5,
  startupStatus: null,
  bookmarkProgress: null,
  excelHighlight: null,
  splitRatio: 2 / 3,
  inboxRetentionDays: 5,
  rulesUpdateUrl: 'https://raw.githubusercontent.com/parkdongbae-afk/AutoRequisitionGenerator/main/rules.json',
  ruleUpdateStatus: null,
  rulesVersion: null,
  teacherName: '',
  teacherNameModal: false,
  autoSelectTolerance: 0,
  autoSelectInstallStatus: null,

  // [AI 이미지 추출] — 붙여넣은 스크린샷(dataUrl)을 먼저 새 탭으로 즉시 표시하고(2026-11-03 사용자 요구),
  // AI 결과가 오면 같은 문서의 rows를 채운다. API 키가 없으면 즉시 오류 대화상자로 안내한다.
  // 진행 중 문서는 aiPending 플래그(탭 ⏳·툴바 칩)로 표시되고, 여러 장을 연속 붙여넣어도 각자 진행된다.
  async aiExtract(dataUrl) {
    const s = get()
    if (s.mapping && !s.mapping.waiting) {
      window.api.alertBox('매핑 진행 중에는 AI 붙여넣기를 사용할 수 없습니다.\n매핑을 저장하거나 취소한 뒤 다시 시도해 주세요.')
      return
    }
    const cfg = await window.api.getSettings()
    const provider = (cfg && cfg.aiProvider) || 'gemini'
    const def = AI_PROVIDER_DEFAULTS[provider] || AI_PROVIDER_DEFAULTS.gemini
    if (!cfg || !String(cfg[def.keySetting] || '').trim()) {
      window.api.alertBox(`AI API 키가 저장되어 있지 않습니다 (현재 제공사: ${def.label}).\n\n[⚙ 설정] → "🤖 AI 이미지 추출"에서 API 키를 저장한 뒤 다시 시도해 주세요.`)
      return
    }
    const time = new Date().toTimeString().slice(0, 8)
    const doc = withKeys({
      id: `ai-${Date.now()}`,
      fileName: `AI추출_${time}`,
      sourceUrl: '',
      mallName: 'AI 이미지 추출',
      ruleId: null,
      ai: true,
      aiPending: true,
      image: dataUrl,
      itemCount: 0,
      shippingFee: null,
      rows: []
    })
    set(st => ({ docs: [...st.docs, doc], selectedDocId: doc.id }))
    get().toast('이미지를 받았습니다 — AI 추출 중...', 'info')
    let res
    try {
      const m = String(dataUrl).match(/^data:([^;]+);base64,(.*)$/s) || []
      res = await window.api.aiExtractImage({ dataBase64: m[2] || '', mime: m[1] || 'image/png' })
    } catch (e) {
      res = { error: String((e && e.message) || e) }
    }
    // 기다리는 동안 탭을 닫았으면 결과를 반영할 곳이 없다 — 조용히 종료
    if (!get().docs.some(d => d.id === doc.id)) return
    if (!res || res.error) {
      set(st => ({ docs: st.docs.map(d => (d.id === doc.id ? { ...d, aiPending: false } : d)) }))
      window.api.alertBox(`AI 추출 실패:\n${(res && res.error) || '알 수 없는 오류'}\n\n이미지 탭은 열려 있으니 설정을 고친 뒤 다시 붙여넣어 주세요.`)
      return
    }
    const rows = rowsFromAiResult(res)
    if (!rows.length) {
      set(st => ({ docs: st.docs.map(d => (d.id === doc.id ? { ...d, aiPending: false } : d)) }))
      window.api.alertBox('AI가 화면에서 품목을 찾지 못했습니다.\n주문서/장바구니 화면이 잘 보이는 이미지인지 확인한 뒤 다시 시도해 주세요.')
      return
    }
    const itemCount = rows.filter(r => !r.isShipping).length
    const shippingFee = rows.filter(r => r.isShipping).reduce((n, r) => n + r.roundedPrice, 0)
    set(st => ({
      docs: st.docs.map(d => (d.id === doc.id
        ? { ...d, rows: withKeys(rows), itemCount, shippingFee: shippingFee || null, mallName: (res.mallName || '').trim() || d.mallName, aiPending: false }
        : d))
    }))
    get().toast(`AI 추출 완료: 품목 ${itemCount}건 + 배송비 ${rows.length - itemCount}행 (${(res.mallName || '').trim() || 'AI 이미지 추출'}) — 표에서 내용을 확인·수정하세요`, 'ok', 6000)
  },

  setTeacherName(name) {
    const v = String(name || '').trim().replace(/[\\/:*?"<>|]/g, '')
    if (!v) return
    set({ teacherName: v })
    window.api.setSetting('teacherName', v)
  },

  setAutoSelectTolerance(v) {
    const n = Math.max(0, Math.min(100000, parseInt(v, 10) || 0))
    set({ autoSelectTolerance: n })
    window.api.setSetting('autoSelectPriceToleranceWon', n)
  },

  async loadRulesVersion() {
    try { set({ rulesVersion: await window.api.rulesVersion() }) } catch { set({ rulesVersion: null }) }
    return get().rulesVersion
  },

  setInboxRetentionDays(v) {
    const n = Math.max(0, Math.min(365, Math.round(Number(v) || 0)))
    set({ inboxRetentionDays: n })
    window.api.setSetting('inboxRetentionDays', n)
  },
  setRulesUpdateUrl(v) {
    const s = String(v || '')
    set({ rulesUpdateUrl: s })
    window.api.setSetting('rulesUpdateUrl', s)
  },

  setExtensionModal(v) { set({ extensionModal: v }) },
  setBookmarkModal(v) { set({ bookmarkModal: v }) },
  setRulesModal(v) { set({ rulesModal: v }) },
  setSettingsModal(v) { set({ settingsModal: v }) },
  setAdminModal(v) { set({ adminModal: v }) },
  setTeacherNameModal(v) { set({ teacherNameModal: !!v }) },
  setShowRequisition(v) {
    set({ showRequisition: !!v })
    window.api.setSetting('showRequisition', !!v)
  },
  setShowRuleAdd(v) {
    set({ showRuleAdd: !!v })
    window.api.setSetting('showRuleAdd', !!v)
  },
  setShowExcelLoad(v) {
    set({ showExcelLoad: !!v })
    window.api.setSetting('showExcelLoad', !!v)
  },
  setShowRulesManage(v) {
    set({ showRulesManage: !!v })
    window.api.setSetting('showRulesManage', !!v)
  },
  setAdminShowStatusInfo(v) {
    set({ adminShowStatusInfo: !!v })
    window.api.setSetting('adminShowStatusInfo', !!v)
  },
  setRoundMode(v) {
    const mode = ['ceil10', 'ceil100', 'ceil1000'].includes(v) ? v : 'ceil10'
    set({ roundMode: mode })
    window.api.setSetting('roundMode', mode)
    // 올림(10원) 선택 시 아무 액션 없음 — 백원/천원은 적용 시 총액을 메시지로 안내
    if (mode === 'ceil10') return
    const label = mode === 'ceil100' ? '백원 단위 올림' : '천원 단위 올림'
    const step = mode === 'ceil100' ? 100 : 1000
    const docs = get().docs
    const total = docs.reduce((n, d) => n + d.rows.reduce((m, r) => {
      const unit = r.isShipping ? (r.roundedPrice || 0) : Math.ceil((r.roundedPrice || 0) / step) * step
      return m + (r.qty || 0) * unit
    }, 0), 0)
    window.api.alertBox(`${label} 적용 시 총액: ${total.toLocaleString()}원\n\n반영은 엑셀에 저장시 반영 됩니다.`)
  },
  setShowOpenFolder(v) {
    set({ showOpenFolder: !!v })
    window.api.setSetting('showOpenFolder', !!v)
  },
  setShowOpenFiles(v) {
    set({ showOpenFiles: !!v })
    window.api.setSetting('showOpenFiles', !!v)
  },
  setShowBookmarkAdd(v) {
    set({ showBookmarkAdd: !!v })
    window.api.setSetting('showBookmarkAdd', !!v)
  },
  setShowExtensionAdd(v) {
    set({ showExtensionAdd: !!v })
    window.api.setSetting('showExtensionAdd', !!v)
  },
  setShowHalfButton(v) {
    set({ showHalfButton: !!v })
    window.api.setSetting('showHalfButton', !!v)
  },
  setHalfMode(v) {
    set({ halfMode: !!v })
  },
  setZoomSensitivity(v) {
    const n = Math.min(10, Math.max(0.5, Math.round((Number(v) || 1.7) * 10) / 10))
    set({ zoomSensitivity: n })
    window.api.setSetting('zoomSensitivity', n)
  },
  setGridFontScale(v) {
    const n = Math.min(3, Math.max(1, Math.round((Number(v) || 1.5) * 100) / 100))
    set({ gridFontScale: n })
    window.api.setSetting('gridFontScale', n)
  },
  setSplitRatio(v) {
    set({ splitRatio: Math.min(0.85, Math.max(0.3, v)) })
  },
  setExcelHighlight(h) { set({ excelHighlight: h }) },

  toast(msg, kind = 'info') {
    const id = Date.now() + Math.random()
    set(s => ({ toasts: [...s.toasts, { id, msg, kind }] }))
    setTimeout(() => set(s => ({ toasts: s.toasts.filter(t => t.id !== id) })), 4000)
  },

  setStatus(status) {
    set({ status })
  },

  async addDocs(newDocs) {
    const ok = newDocs.filter(d => d && d.rows && !d.error).map(withKeys)
    const fail = newDocs.filter(d => d && d.error)
    set(s => ({
      docs: [...s.docs, ...ok],
      selectedDocId: ok[0] ? ok[0].id : s.selectedDocId
    }))
    if (ok.length) {
      const total = ok.reduce((n, d) => n + d.rows.length, 0)
      get().toast(`MHTML ${ok.length}개 로드 (추출 ${total}행)`, 'ok')
      const unsupported = ok.filter(d => !d.ruleId)
      if (unsupported.length) {
        get().toast(`규칙 없는 쇼핑몰 ${unsupported.length}개: 매핑 학습이 필요합니다`, 'warn')
      }
    }
    for (const f of fail) {
      get().toast(`로드 실패: ${f.fileName} - ${f.error}`, 'err')
    }
    for (const d of ok) {
      if (d.countMismatch) window.api.alertBox(countMismatchNotice(d.countMismatch))
    }
  },

  async openFiles() {
    const docs = await window.api.openMhtmlFiles()
    if (docs.length) get().addDocs(docs)
  },

  async openFolder() {
    const docs = await window.api.openMhtmlFolder()
    if (docs.length) get().addDocs(docs)
  },

  selectDoc(id) {
    set({ selectedDocId: id })
  },

  closeDoc(id) {
    const target = get().docs.find(d => d.id === id)
    if (!target || !target.ai) window.api.removeDoc(id)
    set(s => {
      const docs = s.docs.filter(d => d.id !== id)
      return {
        docs,
        selectedDocId: s.selectedDocId === id ? (docs[0] ? docs[0].id : null) : s.selectedDocId
      }
    })
  },

  setZoom(z) {
    set({ zoom: Math.min(3, Math.max(0.25, Math.round(z * 1000) / 1000)) })
  },

  updateRow(docId, key, field, value) {
    set(s => ({
      docs: s.docs.map(d => {
        if (d.id !== docId) return d
        const rows = d.rows.map(r => {
          if (r.key !== key) return r
          const nr = { ...r, [field]: value }
          if (field === 'qty') nr.qty = Math.max(0, parseInt(value, 10) || 0)
          if (field === 'roundedPrice') nr.roundedPrice = Math.max(0, parseInt(String(value).replace(/[^\d]/g, ''), 10) || 0)
          return nr
        })
        return { ...d, rows }
      })
    }))
  },

  deleteRow(docId, key) {
    set(s => ({
      docs: s.docs.map(d => (d.id !== docId ? d : { ...d, rows: d.rows.filter(r => r.key !== key) }))
    }))
  },

  // 중복 그룹 일괄 삭제 — 같은 장바구니를 2번 추출한 경우 첫 1세트만 남기고 나머지를 지운다
  deleteDuplicateRows(targets) {
    const tset = new Set((targets || []).map(t => `${t.docId}|${t.key}`))
    set(s => ({
      docs: s.docs.map(d => ({ ...d, rows: d.rows.filter(r => !tset.has(`${d.id}|${r.key}`)) }))
    }))
  },

  async loadExcelFlow() {
    const path = await window.api.pickExcel()
    if (!path) return
    const res = await window.api.loadExcelFull(path)
    if (!res || res.error) {
      get().toast(`엑셀 로드 실패: ${(res && res.error) || '알 수 없는 오류'}`, 'err')
      return
    }
    const items = (res.picked && res.picked.items) || []
    const existingRows = get().docs.flatMap(d => d.rows)
    let mode = 'append'
    if (existingRows.length) {
      mode = await window.api.excelLoadConfirm(res.path.split(/[\\/]/).pop())
      if (mode === 'cancel') return
    }
    if (mode === 'replace') {
      for (const d of get().docs) window.api.removeDoc(d.id)
      set({ docs: [], selectedDocId: null })
    }
    const firstSheet = res.sheets[0] ? res.sheets[0].name : 'Sheet1'
    const doc = withKeys({
      id: `excel-${Date.now()}`,
      fileName: `[엑셀] ${res.path.split(/[\\/]/).pop()}`,
      sourceUrl: '',
      mallName: '엑셀 불러오기',
      ruleId: null,
      itemCount: items.filter(r => !r.isShipping).length,
      shippingFee: null,
      rows: items,
      excel: {
        filePath: res.path,
        sheets: res.sheets,
        sheetIndex: res.picked ? res.picked.sheetIndex : 0,
        sheetName: res.picked ? res.picked.sheetName : firstSheet,
        headerRow: res.picked ? res.picked.headerRow : -1
      }
    })
    get().addDocs([doc])
    set({ excelPath: res.path, excelCount: items.length })
    if (!res.picked) {
      get().toast('품목 표(품목명/수량/단가 컬럼)를 찾지 못했습니다 — 좌측 엑셀 화면을 확인하세요', 'warn')
    } else {
      get().toast(`엑셀 로드: 품목 ${doc.itemCount}건 + 배송비 ${items.length - doc.itemCount}행`, 'ok')
    }
  },

  async saveExcelAs() {
    // 최초 저장 시 교원 이름 입력 모달(AUTO_SELECT.MD §4.1) — 이름이 있으면 바로 저장
    if (!get().teacherName) {
      set({ teacherNameModal: true })
      return null
    }
    return get().doSaveExcelAs()
  },

  async saveTeacherNameAndSaveExcel(name) {
    get().setTeacherName(name)
    if (!get().teacherName) {
      get().toast('성함을 입력해 주세요', 'warn')
      return null
    }
    set({ teacherNameModal: false })
    return get().doSaveExcelAs()
  },

  async doSaveExcelAs() {
    const { docs, roundMode, teacherName } = get()
    const rows = docs.flatMap(d => d.rows.map(r => {
      // 백원/천원 단위 올림 선택 시 상품 예상단가를 올림해 저장(배송비는 제외), 올림(기본)은 그대로
      const price = r.isShipping ? (r.roundedPrice || 0) : roundUnitPrice(r.roundedPrice || 0, roundMode)
      return {
        name: r.name, spec: r.spec, unit: r.unit, qty: r.qty, price, isShipping: !!r.isShipping,
        productUrl: r.productUrl || '', option: r.option || '', productKey: r.productKey || null,
        mallName: d.mallName, rowId: r.key
      }
    }))
    if (!rows.length) {
      get().toast('저장할 품목이 없습니다', 'warn')
      return null
    }
    const res = await window.api.saveExcelAs(rows, { teacherName })
    if (!res || res.canceled) return null
    if (res.error) {
      get().toast(`엑셀 저장 실패: ${res.error}`, 'err')
      return null
    }
    set({ excelPath: res.path, excelCount: res.totalRows })
    if (res.admin && res.admin.error) {
      get().toast(`행정실용 시트 생성 실패: ${res.admin.error} (품목내역은 저장됨)`, 'warn')
    }
    const roundLabel = roundMode === 'ceil100' ? ' · 백원 단위 올림' : roundMode === 'ceil1000' ? ' · 천원 단위 올림' : ''
    get().toast(`${res.appended}행 저장 완료 (파일을 현재 표 내용으로 교체${roundLabel} · 배송비 제외${res.admin && res.admin.rowCount ? ` · 행정실용 시트 ${res.admin.rowCount}건` : ''}) → ${res.path}`, 'ok')
    return res
  },

  async runAutoselectInstall() {
    set({ autoSelectInstallStatus: { running: true } })
    const res = await window.api.runAutoselectInstall()
    if (!res || res.error) {
      set({ autoSelectInstallStatus: { ok: false, message: (res && res.error) || '실행 실패' } })
      get().toast(`물품 자동 선택 설치 도구 실행 실패: ${(res && res.error) || '알 수 없는 오류'}`, 'err')
      return res
    }
    set({ autoSelectInstallStatus: { ok: true, extDir: res.extDir } })
    get().toast('설치 도구를 실행했습니다 — 브라우저를 종료한 뒤 도구 창에서 설치를 진행하세요', 'ok', 7000)
    return res
  },

  async loadExcel(path) {
    const p = path || (await window.api.pickExcel())
    if (!p) return
    const res = await window.api.readExcel(p)
    if (res.error) {
      get().toast(`엑셀 로드 실패: ${res.error}`, 'err')
      return
    }
    set({ excelPath: res.path, excelCount: res.rows.length })
    get().toast(`엑셀 로드: 기존 ${res.rows.length}행 (${res.path})`, 'ok')
  },

  async checkRuleUpdates(silent) {
    const url = (useStore.getState().rulesUpdateUrl || '').trim()
    if (!url) {
      if (!silent) get().toast('설정에서 업데이트 주소를 먼저 입력해 주세요', 'warn')
      return
    }
    if (!silent) get().toast('규칙 업데이트를 확인하는 중...', 'info')
    const res = await window.api.checkRuleUpdates(url)
    const at = new Date().toLocaleString('ko-KR', { hour12: false })
    if (!res || !res.ok) {
      const status = { at, ok: false, message: (res && res.error) || '확인 실패' }
      // 조용한 자동 확인(설정을 열 때)의 실패는 이전 성공 상태를 덮어쓰지 않는다 —
      // 오프라인 환경에서도 마지막으로 확인한 서버 버전 정보를 유지한다
      const prev = get().ruleUpdateStatus
      if (silent && prev && prev.ok && prev.remoteVersion) {
        set({ ruleUpdateStatus: prev })
        return
      }
      set({ ruleUpdateStatus: status })
      window.api.setSetting('ruleUpdateLastCheck', status)
      if (!silent) get().toast(`규칙 업데이트 실패: ${status.message}`, 'err')
      return
    }
    const updated = res.results.filter(r => r.status === 'updated')
    const created = res.results.filter(r => r.status === 'new')
    const same = res.results.filter(r => r.status === 'same').length
    const invalid = res.results.filter(r => r.status === 'invalid').length
    const status = {
      at,
      ok: true,
      upToDate: updated.length + created.length === 0,
      updated: updated.map(r => r.name),
      created: created.map(r => r.name),
      same,
      invalid,
      remoteVersion: res.remoteVersion || null,
      remoteGeneratedAt: res.generatedAt || null,
      remoteCount: typeof res.count === 'number' ? res.count : null
    }
    set({ ruleUpdateStatus: status })
    window.api.setSetting('ruleUpdateLastCheck', status)
    if (updated.length + created.length) await get().refreshRules()
    if (silent) return
    if (updated.length + created.length) {
      get().toast(`규칙 업데이트 완료 — 갱신 ${updated.length}건 · 신규 ${created.length}건 (변경 없음 ${same})`, 'ok')
      get().toast('이미 열린 캡처에 새 규칙을 적용하려면 상단 규칙 선택으로 다시 선택해 주세요', 'info', 7000)
    } else {
      get().toast(`모든 규칙이 최신입니다 (변경 없음 ${same}건${invalid ? `, 형식 오류 ${invalid}건` : ''})`, 'info')
    }
  },

  async refreshRules() {
    const rules = await window.api.listRules()
    set({ rules })
  },

  async applyRule(docId, ruleId) {
    const res = await window.api.reextractDoc(docId, ruleId)
    if (res && res.error) {
      get().toast(res.error, 'err')
      return
    }
    set(s => ({
      docs: s.docs.map(d => (d.id === docId ? withKeys(res) : d))
    }))
    get().toast(`규칙 "${res.mallName}" 재적용: ${res.rows.length}행`, 'ok')
  },

  async startMapping() {
    const docs = get().docs
    for (const d of docs) {
      window.api.removeDoc(d.id)
    }
    set({
      docs: [],
      selectedDocId: null,
      mapping: {
        waiting: true,
        capturedDocId: null,
        step: 'row',
        orientation: 'row',
        rowSelector: null,
        rowSamples: [],
        rowMatchCount: null,
        productCount: '',
        tableSelector: null,
        columnRows: { name: null, qty: null, price: null, shipping: null },
        firstProductCol: null,
        picks: { name: null, qty: null, price: null, shipping: null },
        fieldSamples: { name: [], qty: [], price: [], shipping: [] },
        ruleName: '',
        ruleId: `mall-${Date.now()}`,
        matchPattern: ''
      }
    })
    get().toast(docs.length ? `문서 ${docs.length}개를 닫고 캡처 대기를 시작합니다 — 장바구니에 2개 이상의 상품을 선택 하세요` : '캡처 대기를 시작합니다 — 장바구니에 2개 이상의 상품을 선택 하세요', 'ok')
  },

  beginMappingCapture(doc) {
    if (!doc || doc.error || !doc.rows) {
      get().addDocs([doc])
      return
    }
    get().addDocs([doc])
    const m = get().mapping
    if (!m || !m.waiting) return
    let host = ''
    try { host = new URL(doc.sourceUrl).hostname } catch { host = '' }
    set({
      mapping: {
        ...m,
        waiting: false,
        capturedDocId: doc.id,
        step: 'row',
        rowSamples: [],
        rowSelector: null,
        rowMatchCount: null,
        fieldSamples: { name: [], qty: [], price: [], shipping: [] },
        ruleId: host ? host.split('.').slice(-2).join('-').replace(/[^a-z0-9-]/g, '') : m.ruleId,
        matchPattern: host || m.matchPattern
      },
      selectedDocId: doc.id
    })
    get().toast('캡처를 받았습니다 — 각 상품의 행을 하나씩 클릭하세요 (2개 이상)', 'ok')
  },

  setMappingStep(step) {
    const m = get().mapping
    if (!m) return
    set({ mapping: { ...m, step } })
  },

  // 매핑 클릭 실수 복구 — 행/필드 샘플을 개별 삭제하면 같은 단계에서 다시 클릭할 수 있다
  removeRowSample(i) {
    const m = get().mapping
    if (!m) return
    const rowSamples = (m.rowSamples || []).filter((_, j) => j !== i)
    const rowSelector = rowSamples.length
      ? rowSamples[rowSamples.length - 1].replace(/:nth-of-type\(\d+\)/g, '')
      : null
    set({ mapping: { ...m, rowSamples, rowSelector, rowMatchCount: null } })
    get().validateRowCount()
  },

  removeFieldSample(kind, i) {
    const m = get().mapping
    if (!m) return
    const fieldSamples = { ...(m.fieldSamples || { name: [], qty: [], price: [], shipping: [] }) }
    fieldSamples[kind] = (fieldSamples[kind] || []).filter((_, j) => j !== i)
    const picks = { ...m.picks }
    picks[kind] = fieldSamples[kind].length ? fieldSamples[kind][fieldSamples[kind].length - 1] : null
    set({ mapping: { ...m, fieldSamples, picks } })
  },

  setMappingField(k, v) {
    const m = get().mapping
    if (!m) return
    set({ mapping: { ...m, [k]: v } })
    if (k === 'productCount') get().validateRowCount()
  },

  setOrientation(o) {
    const m = get().mapping
    if (!m) return
    set({ mapping: { ...m, orientation: o } })
    get().toast(o === 'column'
      ? '열 모드 — 표에서 상품이 가로(열)로 나열된 구조입니다. 첫 상품의 아무 셀이나 클릭하세요'
      : '행 모드 — 상품이 세로로 나열된 구조입니다. 각 상품의 행을 클릭하세요', 'info')
  },

  async validateRowCount() {
    const m = get().mapping
    if (!m || !m.capturedDocId) return
    const n = parseInt(m.productCount, 10)
    if (!(n >= 2)) return
    const selector = m.orientation === 'column' ? m.tableSelector : m.rowSelector
    if (!selector) return
    const res = await window.api.countSelector(m.capturedDocId, selector, m.orientation, m.firstProductCol)
    const cur = get().mapping
    if (!cur || (m.orientation === 'column' ? cur.tableSelector : cur.rowSelector) !== selector) return
    if (res && typeof res.count === 'number') {
      set({ mapping: { ...cur, rowMatchCount: res.count } })
      if (res.count === n) get().toast(`선택자가 상품 ${n}개와 정확히 일치합니다 ✓`, 'ok')
      else get().toast(`매칭 ${res.count}개 (입력 ${n}개) — 클릭을 조정해주세요`, 'warn')
    }
  },

  receivePick(payload) {
    const m = get().mapping
    if (!m || m.waiting) return
    const { kind, selector, sampleText, table, cell } = payload
    if (kind === 'row') {
      if (m.orientation === 'column') {
        // 열 모드: 이 클릭은 표와 첫 상품 열을 지정한다
        if (!table || !cell) {
          get().toast('열 모드는 표(table) 셀을 클릭해야 합니다 — 행 모드로 진행하거나 표 안을 클릭하세요', 'warn')
          return
        }
        set({
          mapping: {
            ...m,
            tableSelector: table.selector,
            firstProductCol: cell.col,
            rowSelector: null,
            rowSamples: [],
            rowMatchCount: null
          }
        })
        get().toast(`표 지정 완료 (${table.rows}행) — 이제 상품명 셀을 클릭하세요`, 'ok')
        get().validateRowCount()
        return
      }
      // 한 품목의 클릭만으로 만든 선택자는 :nth-of-type(n)이 박혀 다른 품목을 누락시킨다 —
      // 행은 반복 구조이므로 위치 서수를 제거하고, 여러 행 클릭 샘플로 공통 선택자를 일반화한다
      const rowSamples = [...(m.rowSamples || []), selector]
      const stripped = selector.replace(/:nth-of-type\(\d+\)/g, '')
      const uniq = [...new Set(rowSamples.map(s => s.replace(/:nth-of-type\(\d+\)/g, '')))]
      set({ mapping: { ...m, rowSamples, rowSelector: stripped, rowMatchCount: null } })
      const needRows = parseInt(m.productCount, 10)
      if (needRows >= 2 && rowSamples.length >= needRows) get().toast(`행 ${needRows}개 선택 완료 — [다음: 상품명 지정]을 누르세요`, 'ok')
      else if (uniq.length === 1) get().toast(`행 ${rowSamples.length}개 선택 — 공통 선택자: ${stripped.slice(0, 50)}`, 'ok')
      else get().toast('서로 다른 구조가 섞였습니다 — 마지막 클릭한 행 기준으로 갱신됩니다', 'warn')
      get().validateRowCount()
    } else if (kind === 'optionrow') {
      // 옵션 행(체크 시 상품 아래에 새로 생기는 행) — 규칙의 optionRows.sel이 된다.
      // 열 모드·상품명 등 다른 단계와 무관하게 이 단계에서만 수집한다.
      if (m.orientation === 'column') {
        get().toast('열 모드에서는 옵션 행을 지원하지 않습니다', 'warn')
        return
      }
      const stripped = selector.replace(/:nth-of-type\(\d+\)/g, '')
      set({ mapping: { ...m, optionRow: { selector: stripped, sampleText }, step: 'shipping' } })
      get().toast('옵션 행 지정 완료 — 배송비 단계로 이동합니다', 'ok')
    } else if (['name', 'qty', 'price', 'shipping'].includes(kind)) {
      if (m.orientation === 'column') {
        if (!cell || !m.tableSelector) {
          get().toast('열 모드에서는 표 안의 셀을 클릭해야 합니다', 'warn')
          return
        }
        const columnRows = { ...m.columnRows, [kind]: cell.row }
        const picks = { ...m.picks, [kind]: { selector, sampleText } }
        const order = ['name', 'qty', 'price', 'shipping']
        const nextStep = order.find(k2 => !picks[k2]) || 'confirm'
        set({ mapping: { ...m, columnRows, picks, step: nextStep } })
        get().toast(`${kind} 지정: ${sampleText || ''} (표 ${cell.row + 1}번째 줄)`, 'ok')
        return
      }
      // 상품 개수 N(≥2)이 입력된 경우: 각 항목(상품명·수량·주문금액·배송비)도 상품별로
      // N번 클릭해야 한다 — N개가 모이면 자동으로 다음 단계로 진행한다
      const need = parseInt(m.productCount, 10)
      const sample = { selector, sampleText }
      if (need >= 2) {
        const fieldSamples = { ...(m.fieldSamples || { name: [], qty: [], price: [], shipping: [] }) }
        fieldSamples[kind] = [...(fieldSamples[kind] || []), sample]
        const picks = { ...m.picks, [kind]: sample }
        const got = fieldSamples[kind].length
        const order = ['name', 'qty', 'price', 'shipping']
        const done = got >= need
        const nextStep = done ? (order[order.indexOf(kind) + 1] || 'confirm') : m.step
        set({ mapping: { ...m, fieldSamples, picks, step: nextStep } })
        get().toast(done
          ? `${kind} ${need}개 지정 완료${nextStep !== 'confirm' ? ' — 다음 항목을 선택하세요' : ' — 규칙 이름을 확인하고 저장하세요'}`
          : `${kind} ${got}/${need} 선택됨 — ${got + 1}번째 상품의 ${kind}을(를) 클릭하세요`, 'ok')
        return
      }
      const picks = { ...m.picks, [kind]: { selector, sampleText } }
      const order = ['name', 'qty', 'price', 'shipping']
      const nextStep = order.find(k2 => !picks[k2]) || 'confirm'
      set({ mapping: { ...m, picks, step: nextStep } })
      get().toast(`${kind} 지정: ${sampleText || selector}`, 'ok')
    }
  },

  async saveMapping() {
    const m = get().mapping
    if (!m || m.waiting) return
    const { rowSelector, picks, ruleName, ruleId, capturedDocId } = m
    let matchPattern = (m.matchPattern || '').trim()
    if (!matchPattern) {
      const doc = get().docs.find(d => d.id === capturedDocId)
      if (doc && doc.sourceUrl) {
        try { matchPattern = new URL(doc.sourceUrl).hostname } catch {}
      }
    }

    let rule
    if (m.orientation === 'column') {
      if (!m.tableSelector || m.columnRows.name == null || m.columnRows.price == null) {
        get().toast('열 모드에서는 표·상품명 줄·가격 줄이 필요합니다', 'err')
        return
      }
      rule = {
        id: ruleId,
        name: ruleName || ruleId,
        match: [matchPattern].filter(Boolean),
        orientation: 'column',
        tableSelector: m.tableSelector,
        firstProductCol: m.firstProductCol || 0,
        nameRow: m.columnRows.name,
        qtyRow: m.columnRows.qty,
        priceRow: m.columnRows.price,
        shippingRow: m.columnRows.shipping,
        priceIs: 'lineTotal',
        user: true,
        notes: '캡처 문서 클릭 매핑으로 생성됨 (열 구조)'
      }
    } else {
      if (!rowSelector || !picks.name || !picks.price) {
        get().toast('행/상품명/단가는 필수입니다', 'err')
        return
      }
      // 상품별 N샘플이 모이면 샘플들에서 공통 선택자를 도출한다 —
      // 한 상품만 클릭한 선택자는 :nth-of-type이 박혀 다른 상품을 누락시킨다
      const deriveSelector = (kind, fallback) => {
        const arr = (m.fieldSamples && m.fieldSamples[kind]) || []
        if (arr.length < 2) return fallback
        const stripped = arr.map(s => String(s.selector || '').replace(/:nth-of-type\(\d+\)/g, '').replace(/:nth-child\(\d+\)/g, ''))
        const uniq = [...new Set(stripped)]
        if (uniq.length === 1) return uniq[0]
        const segs = stripped.map(s => s.split(/\s*>\s*/).filter(Boolean))
        let common = segs[0]
        for (const seg of segs.slice(1)) {
          let k = 0
          while (k < common.length && k < seg.length && common[common.length - 1 - k] === seg[seg.length - 1 - k]) k++
          common = common.slice(common.length - k)
        }
        return common.length ? common.join(' > ') : stripped[stripped.length - 1]
      }
      const nameSel = deriveSelector('name', picks.name.selector)
      const qtySel = deriveSelector('qty', picks.qty && picks.qty.selector)
      const priceSel = deriveSelector('price', picks.price.selector)
      const shipSel = deriveSelector('shipping', picks.shipping && picks.shipping.selector)
      const nUsed = parseInt(m.productCount, 10)
      const nNote = nUsed >= 2 ? ` (상품 ${nUsed}개 클릭 매핑)` : ''
      rule = {
        id: ruleId,
        name: ruleName || ruleId,
        match: [matchPattern].filter(Boolean),
        rowSelector,
        priceIs: 'lineTotal',
        // 옵션 행(체크 시 상품 아래에 새로 생기는 행)을 독립 품목으로 추출한다(v1.49.8)
        ...(m.optionRow ? { optionRows: { sel: m.optionRow.selector } } : {}),
        fields: {
          name: nameSel ? { sel: nameSel } : { sel: '' },
          qty: qtySel ? { sel: qtySel, regex: '(\\d+)' } : null,
          price: priceSel ? { sel: priceSel, regex: '([\\d,]+)' } : { sel: '', regex: '([\\d,]+)' }
        },
        shipping: shipSel
          ? { mode: 'selector', sel: shipSel, regex: '([\\d,]+)' }
          : { mode: 'none' },
        user: true,
        notes: `캡처 문서 클릭 매핑으로 생성됨${nNote}`
      }
    }

    const res = await window.api.saveUserRule(rule)
    if (res && res.error) {
      get().toast(res.error, 'err')
      return
    }
    await get().refreshRules()
    set({ mapping: null })
    if (capturedDocId) {
      await get().applyRule(capturedDocId, ruleId)
    }
  },

  cancelMapping() {
    set({ mapping: null })
  },

  async setupBrowsers() {
    const res = await window.api.setupBrowsers()
    if (!res || res.error) {
      get().toast(`연동 실패: ${(res && res.error) || '알 수 없는 오류'}`, 'err')
      return
    }
    const created = res.results.filter(r => r.status === 'shortcut-created')
    const bmOnly = res.results.filter(r => r.status === 'bookmarklet-only')
    const missing = res.results.filter(r => r.status === 'not-installed')
    for (const r of created) {
      get().toast(`${r.browser} 바로가기 생성 완료 (바탕화면: ${r.browser} - 품의 캡처)`, 'ok')
    }
    for (const r of bmOnly) {
      get().toast(`${r.browser} ${r.reason} → 북마크릿 사용 (설치 페이지 참고)`, 'warn')
    }
    if (missing.length) {
      get().toast(`미설치 브라우저: ${missing.map(r => r.browser).join(', ')}`, 'info')
    }
    if (res.installOpened) {
      get().toast('북마크릿 설치 페이지를 브라우저에서 열었습니다 — 파란 버튼을 북마크바로 드래그하세요', 'info')
    }
    if (!created.length && !bmOnly.length && !missing.length) {
      get().toast('연동할 브라우저를 찾지 못했습니다', 'warn')
    }
  },

  // 행 추가 — afterKey(셀 선택 상태)가 있으면 그 행 바로 아래에 삽입, 없으면 맨 아래에 추가.
  // 문서가 없으면 '직접 입력' 문서를 만든다. 새 행의 key를 반환한다.
  addRow(afterKey) {
    const s = get()
    let docId = null
    if (afterKey) {
      const d = s.docs.find(d => d.rows.some(r => r.key === afterKey))
      if (d) docId = d.id
    }
    if (!docId) docId = s.selectedDocId || (s.docs.length ? s.docs[s.docs.length - 1].id : null)
    if (!docId) {
      const manual = withKeys({
        id: `manual-${Date.now()}`,
        fileName: '직접 입력',
        sourceUrl: '',
        mallName: '직접 입력',
        ruleId: null,
        itemCount: 0,
        shippingFee: null,
        rows: []
      })
      set({ docs: [...s.docs, manual], selectedDocId: manual.id })
      docId = manual.id
    }
    const newRow = { docId, key: nextRowKey(), name: '', spec: '', unit: '개', qty: 1, unitPrice: 0, roundedPrice: 0, isShipping: false, note: '' }
    set(st => ({
      docs: st.docs.map(d => {
        if (d.id !== docId) return d
        const rows = [...d.rows]
        const i = afterKey ? rows.findIndex(r => r.key === afterKey) : -1
        if (i >= 0) rows.splice(i + 1, 0, newRow)
        else rows.push(newRow)
        return { ...d, rows }
      })
    }))
    return newRow.key
  },

  async addBookmarklets(selection) {
    const res = await window.api.addBookmarklets(selection)
    if (!res || res.canceled) return
    for (const r of (res.results || [])) {
      if (r.status === 'ok') {
        get().toast(`${r.browser}: 🛒품의캡처 북마크 ${r.already && !r.added ? '이미 등록됨' : '추가 완료'} (프로필 ${r.profiles}개, 제일 앞)`, 'ok')
      } else if (r.status === 'fail') {
        get().toast(`${r.browser}: 북마크 추가 실패 ${r.err || ''}`, 'err')
      } else {
        get().toast(`${r.browser}: 설치되지 않음 — 건너뛰기`, 'info')
      }
    }
  },

  // [익스텐션 추가] 버튼 — 안내 창 없이 version2 설치 도구를 바로 실행한다
  // (2026-09-25 사용자 지정: 도구 창에서 브라우저·프로필을 고르므로 중간 안내는 불필요)
  async runExtensionV2Flow() {
    const res = await window.api.runExtensionV2()
    if (res && res.error) get().toast(`version2 실행 실패: ${res.error}`, 'err')
    else get().toast('version2 설치 도구를 실행했습니다 — 창에서 브라우저 프로필을 선택하고 [개발자 모드 켜기 + 익스텐션 설치]를 누르세요', 'ok', 6000)
  },

  async checkStartupStatus() {
    try {
      const res = await window.api.startupStatus()
      set({ startupStatus: res || {} })
    } catch {
      set({ startupStatus: {} })
    }
    return get().startupStatus
  },

  async registerStartup() {
    try {
      const res = await window.api.startupRegister()
      if (res && res.already) {
        await window.api.alertBox('등록 되어 있습니다.')
      } else if (res && res.error) {
        get().toast(`시작 프로그램 등록 실패: ${res.error}`, 'err')
      } else if (res && res.ok) {
        get().toast('시작 프로그램에 등록되었습니다 — Windows 시작 시 자동 실행됩니다', 'ok')
      } else {
        get().toast('시작 프로그램 등록 응답이 비정상입니다', 'err')
      }
    } catch (e) {
      get().toast(`시작 프로그램 등록 실패: ${(e && e.message) || e}`, 'err')
    }
    get().checkStartupStatus()
  },

  async removeStartup() {
    try {
      const res = await window.api.startupRemove()
      if (res && res.error) {
        get().toast(`시작 프로그램 삭제 실패: ${res.error}`, 'err')
      } else if (res && res.ok) {
        get().toast(res.none ? '등록된 시작 프로그램이 없습니다' : '시작 프로그램에서 삭제했습니다', 'info')
      }
    } catch (e) {
      get().toast(`시작 프로그램 삭제 실패: ${(e && e.message) || e}`, 'err')
    }
    get().checkStartupStatus()
  },

  async removeUserRule(id) {
    await window.api.deleteUserRule(id)
    await get().refreshRules()
    get().toast(`규칙 "${id}" 삭제됨`, 'ok')
  },

  async renameRule(id, name) {
    const res = await window.api.renameRule(id, name)
    if (res && res.error) {
      get().toast(res.error, 'err')
      return
    }
    await get().refreshRules()
    get().toast(`규칙 이름을 "${name}"(으)로 변경했습니다`, 'ok')
  },

  async init() {
    await get().refreshRules()
    const settings = await window.api.getSettings()
    if (settings && settings.excelPath) {
      const res = await window.api.readExcel(settings.excelPath)
      if (!res.error) set({ excelPath: res.path, excelCount: res.rows.length })
    }
    if (settings && Number(settings.splitRatio) > 0) {
      set({ splitRatio: Math.min(0.85, Math.max(0.3, Number(settings.splitRatio))) })
    }
    if (settings && settings.showRuleAdd === true) {
      set({ showRuleAdd: true })
    }
    if (settings && settings.showExcelLoad === true) {
      set({ showExcelLoad: true })
    }
    if (settings && settings.showRulesManage === true) {
      set({ showRulesManage: true })
    }
    if (settings && settings.adminShowStatusInfo === true) {
      set({ adminShowStatusInfo: true })
    }
    if (settings && ['ceil10', 'ceil100', 'ceil1000'].includes(settings.roundMode)) {
      set({ roundMode: settings.roundMode })
    }
    if (settings && settings.showOpenFolder === true) {
      set({ showOpenFolder: true })
    }
    if (settings && settings.showOpenFiles === true) {
      set({ showOpenFiles: true })
    }
    if (settings && settings.showBookmarkAdd === false) {
      set({ showBookmarkAdd: false })
    }
    if (settings && settings.showExtensionAdd === false) {
      set({ showExtensionAdd: false })
    }
    if (settings && settings.showHalfButton === false) {
      set({ showHalfButton: false })
    }
    if (settings && settings.showRequisition === false) {
      set({ showRequisition: false })
    }
    if (settings && Number(settings.zoomSensitivity) > 0) {
      set({ zoomSensitivity: Math.min(10, Math.max(0.5, Number(settings.zoomSensitivity))) })
    }
    if (settings && Number(settings.gridFontScale) > 0) {
      set({ gridFontScale: Math.min(3, Math.max(1, Number(settings.gridFontScale))) })
    }
    if (settings && settings.inboxRetentionDays !== undefined) {
      set({ inboxRetentionDays: Math.max(0, Math.min(365, Math.round(Number(settings.inboxRetentionDays) || 0))) })
    }
    if (settings && typeof settings.rulesUpdateUrl === 'string') {
      set({ rulesUpdateUrl: settings.rulesUpdateUrl })
    }
    if (settings && settings.ruleUpdateLastCheck && typeof settings.ruleUpdateLastCheck === 'object') {
      set({ ruleUpdateStatus: settings.ruleUpdateLastCheck })
    }
    if (settings && typeof settings.teacherName === 'string') {
      set({ teacherName: settings.teacherName })
    }
    if (settings && settings.autoSelectPriceToleranceWon !== undefined) {
      set({ autoSelectTolerance: Math.max(0, parseInt(settings.autoSelectPriceToleranceWon, 10) || 0) })
    }
    window.api.onMhtmlReceived(doc => {
      const m = get().mapping
      if (m && m.waiting) {
        get().beginMappingCapture(doc)
        return
      }
      // 네이버 장바구니 채널 제한 폐지(2026-09-25 사용자 요구) — 북마크릿도 네이버 전용
      // 축소 캡처를 수행하므로 확장·북마크릿 모두 추출 가능. 부분 저장은 countMismatch 경고로 처리.
      const itemRows = ((doc && doc.rows) || []).filter(r => !r.isShipping)
      if (!doc || doc.error || itemRows.length === 0) {
        if (doc && doc.id) window.api.rejectDoc(doc.id)
        const mallMsg = doc && doc.ruleId && RULE_REJECT_MESSAGES[doc.ruleId]
        window.api.alertBox(mallMsg || '주문서 상태에서 품의캡쳐 해주세요.')
        return
      }
      get().addDocs([doc])
      if (doc.checkedFallback) window.api.alertBox(CART_FALLBACK_NOTICE)
    })
    window.api.onBookmarkProgress(p => set({ bookmarkProgress: p }))
    if (typeof window !== 'undefined') window.__store = useStore
  }
}))

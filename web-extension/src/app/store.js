// 확장 앱 페이지 상태 — app/src/renderer/src/store.js(v1.51.x)에서 품목표·문서·엑셀 흐름을 옮기고
// window.api(IPC) 호출을 브라우저 엔진(engine/)·플랫폼 어댑터(platform.js)·IndexedDB(shared/db.js)로 바꿨다.
// Electron 전용 기능(클릭 매핑·북마크·시작프로그램·확장 설치·관리자)은 옮기지 않았다.
// 2단계: AI 이미지 추출(aiExtract)·규칙 깃허브 업데이트(checkRuleUpdates)·품의 개요 창(initRequisition) 추가.
// 기존 Grid/ExcelView/Toasts/TeacherNameModal 컴포넌트가 이 store를 그대로 쓴다(필드·액션 이름 호환).
import { create } from 'zustand'
import {
  loadCapture, reextractDoc, removeDocument, listRules, parseExcel, hasDocument,
  rowsFromAiResult, evaluateRuleUpdate, setUserRules
} from '../engine/index.js'
import { AI_PROVIDER_DEFAULTS, aiExtractFromSettings } from './ai.js'
import * as db from '../shared/db.js'
import * as platform from './platform.js'
import * as edufine from './edufine.js'
import { releasePreview } from './preview.js'

// 엑셀 저장·에듀파인 입력이 함께 쓰는 내보내기 행 — 단가 올림 선택 반영(배송비 제외)
function exportRows(docs, roundMode) {
  return docs.flatMap(d => d.rows.map(r => {
    const price = r.isShipping ? (r.roundedPrice || 0) : roundUnitPrice(r.roundedPrice || 0, roundMode)
    return {
      name: r.name, spec: r.spec, unit: r.unit, qty: r.qty, price, isShipping: !!r.isShipping,
      productUrl: r.productUrl || '', option: r.option || '', productKey: r.productKey || null,
      mallName: d.mallName, rowId: r.key
    }
  }))
}

let seq = 1
const nextRowKey = () => `r${seq++}`

// exe store.js와 동일한 문구 — 캡처했는데 품목이 0건인 경우 쇼핑몰별 안내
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

const CART_FALLBACK_NOTICE = '이 쇼핑몰은 수동 저장(MHTML)에서는 V체크 여부를 읽지 못해\n장바구니의 모든 상품이 추가되었습니다. 선택하지 않은 상품은 표에서 행을 삭제해 주세요.\n\n품의캡처 확장으로 다시 담으면 V체크된 상품만 자동 추출됩니다.'

const countMismatchNotice = m =>
  `장바구니에 체크된 상품은 ${m.expected}개인데, 캡처 파일에는 ${m.actual}개만 저장되어 있습니다.\n` +
  '브라우저 저장 시 일부 상품이 누락된 것입니다. 누락된 상품은 표에 없으니 확인해 주세요.\n\n' +
  '저장 전 장바구니를 끝까지 스크롤해 모든 상품이 화면에 그려진 뒤 다시 저장하거나,\n' +
  '품의캡처 확장으로 다시 담아 주세요.'

function withKeys(doc) {
  doc.rows = (doc.rows || []).map(r => ({ ...r, key: nextRowKey() }))
  return doc
}

export function roundUnitPrice(price, mode) {
  const p = Number(price) || 0
  if (mode === 'ceil100') return Math.ceil(p / 100) * 100
  if (mode === 'ceil1000') return Math.ceil(p / 1000) * 1000
  return p
}

async function captureBytes(rec) {
  if (typeof rec.data === 'string') return rec.data
  if (rec.data && typeof rec.data.arrayBuffer === 'function') return new Uint8Array(await rec.data.arrayBuffer())
  if (rec.data instanceof ArrayBuffer) return new Uint8Array(rec.data)
  return rec.data
}

function safeLoad(args) {
  try {
    return loadCapture(args)
  } catch (e) {
    return { id: args.id, fileName: args.fileName, error: String((e && e.message) || e) }
  }
}

// 문서 → IndexedDB 기록(편집된 행 포함). 캡처 원본 바이트는 captures 저장소에 따로 있다.
function docRecord(d, order) {
  const { key: _k, ...rest } = d
  return { ...rest, order, rows: (d.rows || []).map(({ key, ...r }) => r) }
}

let ingestChain = Promise.resolve()
let persistTimer = null
let persisted = new Map() // id -> { d: 마지막으로 기록한 문서 객체, i: 순서 }
// 품의 개요 창(app.html#requisition)에 문서 변경을 알린다 — 그 창은 IndexedDB docs를 다시 읽는다
const docsChannel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('pumui-docs') : null

export const DEFAULT_RULES_UPDATE_URL = 'https://raw.githubusercontent.com/parkdongbae-afk/AutoRequisitionGenerator/main/rules.json'

// 깃허브에서 받은 규칙(exe의 사용자 규칙 폴더 rules/<id>.json 대응)은 IndexedDB kv 'userRules'({id: rule})에 보관하고
// 시작할 때 engine.setUserRules로 메모리 fs '/userData/rules'에 써 넣는다 → 원본 rules.js가 builtin 자리에서 교체
async function loadPersistedUserRules() {
  let map = {}
  try { map = (await db.kvGet('userRules')) || {} } catch { map = {} }
  try { setUserRules(Object.values(map)) } catch {}
  return map
}

export const useStore = create((set, get) => ({
  docs: [],
  selectedDocId: null,
  zoom: 1,
  excelPath: null,
  excelCount: 0,
  status: '',
  rules: [],
  toasts: [],
  dialog: null,
  settingsModal: false,
  teacherNameModal: false,
  roundMode: 'ceil10',
  zoomSensitivity: 1.7,
  gridFontScale: 1.5,
  excelHighlight: null,
  splitRatio: 2 / 3,
  teacherName: '',
  excelFileName: null,
  ready: false,
  requisitionMode: false,
  rulesUpdateUrl: DEFAULT_RULES_UPDATE_URL,
  ruleUpdateStatus: null,
  rulesVersion: null,

  // [AI 이미지 추출] — exe store.aiExtract(v1.51.2)와 같은 흐름: 붙여넣은 스크린샷(dataUrl)을 먼저 새 탭으로 즉시 표시하고
  // (aiPending), AI 결과가 오면 같은 문서의 rows를 채운다. 키가 없거나 호스트 권한이 없으면 즉시 안내한다.
  async aiExtract(dataUrl) {
    const cfg = await platform.getSettings()
    const provider = (cfg && cfg.aiProvider) || 'gemini'
    const def = AI_PROVIDER_DEFAULTS[provider] || AI_PROVIDER_DEFAULTS.gemini
    if (!cfg || !String(cfg[def.keySetting] || '').trim()) {
      get().alertBox(`AI API 키가 저장되어 있지 않습니다 (현재 제공사: ${def.label}).\n\n[⚙ 설정] → "🤖 AI 이미지 추출"에서 API 키를 저장한 뒤 다시 시도해 주세요.`)
      return
    }
    if (!(await platform.hasAiPermission(provider))) {
      get().alertBox(`${def.label} 접속 권한이 허용되지 않았습니다.\n\n[⚙ 설정] → "🤖 AI 이미지 추출"에서 [💾 저장] 또는 [🔗 연결 확인]을 눌러 브라우저의 접속 권한 요청을 허용한 뒤 다시 붙여넣어 주세요.`)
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
      res = await aiExtractFromSettings(cfg, { dataBase64: m[2] || '', mime: m[1] || 'image/png' })
    } catch (e) {
      res = { error: String((e && e.message) || e) }
    }
    if (!get().docs.some(d => d.id === doc.id)) return
    if (!res || res.error) {
      set(st => ({ docs: st.docs.map(d => (d.id === doc.id ? { ...d, aiPending: false } : d)) }))
      get().alertBox(`AI 추출 실패:\n${(res && res.error) || '알 수 없는 오류'}\n\n이미지 탭은 열려 있으니 설정을 고친 뒤 다시 붙여넣어 주세요.`)
      return
    }
    const rows = rowsFromAiResult(res)
    if (!rows.length) {
      set(st => ({ docs: st.docs.map(d => (d.id === doc.id ? { ...d, aiPending: false } : d)) }))
      get().alertBox('AI가 화면에서 품목을 찾지 못했습니다.\n주문서/장바구니 화면이 잘 보이는 이미지인지 확인한 뒤 다시 시도해 주세요.')
      return
    }
    const itemCount = rows.filter(r => !r.isShipping).length
    const shippingFee = rows.filter(r => r.isShipping).reduce((n, r) => n + r.roundedPrice, 0)
    set(st => ({
      docs: st.docs.map(d => (d.id === doc.id
        ? { ...d, rows: withKeys({ rows }).rows, itemCount, shippingFee: shippingFee || null, mallName: (res.mallName || '').trim() || d.mallName, aiPending: false }
        : d))
    }))
    get().toast(`AI 추출 완료: 품목 ${itemCount}건 + 배송비 ${rows.length - itemCount}행 (${(res.mallName || '').trim() || 'AI 이미지 추출'}) — 표에서 내용을 확인·수정하세요`, 'ok', 6000)
  },

  // ---- 규칙 깃허브 업데이트(exe store.checkRuleUpdates + main 'check-rule-updates') ----
  // 배포 exe와 같이 로컬 저장소 rules.json이 없으므로 rules-version은 항상 null → 배너는 깃허브 기준(v1.51.4)
  async loadRulesVersion() { set({ rulesVersion: null }); return null },
  setRulesUpdateUrl(v) {
    const s = String(v || '')
    set({ rulesUpdateUrl: s })
    platform.setSetting('rulesUpdateUrl', s)
  },
  async checkRuleUpdates(silent) {
    const url = (get().rulesUpdateUrl || '').trim()
    if (!url) {
      if (!silent) get().toast('설정에서 업데이트 주소를 먼저 입력해 주세요', 'warn')
      return
    }
    if (!silent) get().toast('규칙 업데이트를 확인하는 중...', 'info')
    let res
    if (!/^https?:\/\//i.test(url)) res = { ok: false, error: '업데이트 주소가 올바르지 않습니다' }
    else {
      const dl = await platform.fetchText(url)
      res = dl.error ? { ok: false, error: dl.error } : evaluateRuleUpdate(dl.text)
    }
    if (res && res.ok && res.toSave && res.toSave.length) {
      // exe saveUserRule과 같이 id별로 덮어쓰고 나머지 사용자 규칙은 유지
      try {
        const map = (await db.kvGet('userRules')) || {}
        for (const r of res.toSave) map[r.id] = r
        await db.kvSet('userRules', map)
        setUserRules(Object.values(map))
      } catch (e) {
        res = { ok: false, error: `규칙 저장 실패: ${(e && e.message) || e}` }
      }
    }
    const at = new Date().toLocaleString('ko-KR', { hour12: false })
    if (!res || !res.ok) {
      const status = { at, ok: false, message: (res && res.error) || '확인 실패' }
      // 조용한 자동 확인(설정을 열 때)의 실패는 이전 성공 상태를 덮어쓰지 않는다
      const prev = get().ruleUpdateStatus
      if (silent && prev && prev.ok && prev.remoteVersion) {
        set({ ruleUpdateStatus: prev })
        return
      }
      set({ ruleUpdateStatus: status })
      platform.setSetting('ruleUpdateLastCheck', status)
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
      skipped: !!res.skipped,
      remoteVersion: res.remoteVersion || null,
      remoteGeneratedAt: res.generatedAt || null,
      remoteCount: typeof res.count === 'number' ? res.count : null
    }
    set({ ruleUpdateStatus: status })
    platform.setSetting('ruleUpdateLastCheck', status)
    if (updated.length + created.length) await get().refreshRules()
    if (silent) return
    if (updated.length + created.length) {
      get().toast(`규칙 업데이트 완료 — 갱신 ${updated.length}건 · 신규 ${created.length}건 (변경 없음 ${same})`, 'ok')
      get().toast('이미 열린 캡처에 새 규칙을 적용하려면 상단 규칙 선택으로 다시 선택해 주세요', 'info', 7000)
    } else {
      get().toast(`모든 규칙이 최신입니다 (변경 없음 ${same}건${invalid ? `, 형식 오류 ${invalid}건` : ''})`, 'info')
    }
  },

  // ---- 품의 개요 작성 창 ----
  openRequisition() { return platform.openRequisitionWindow() },
  async reloadDocsFromDb() {
    let recs = []
    try { recs = (await db.listDocs()).sort((a, b) => (a.order || 0) - (b.order || 0)) } catch { recs = [] }
    set({ docs: recs.map(r => withKeys({ ...r, aiPending: false })) })
  },
  // 품의 개요 창 전용 초기화 — 캡처 적재·세션 영속은 하지 않고(메인 탭 담당) 문서 행만 IndexedDB에서 읽어 따라간다
  async initRequisition() {
    if (typeof window !== 'undefined') window.__store = useStore
    set({ requisitionMode: true })
    const s = await platform.getSettings()
    if (s && ['ceil10', 'ceil100', 'ceil1000'].includes(s.roundMode)) set({ roundMode: s.roundMode })
    await get().reloadDocsFromDb()
    if (docsChannel) docsChannel.onmessage = (e) => { if (e.data && e.data.type === 'docs-changed') get().reloadDocsFromDb() }
    try {
      const ext = globalThis.chrome ?? globalThis.whale ?? globalThis.browser
      ext.storage.onChanged.addListener((changes, area) => {
        if (area === 'local' && changes.roundMode && ['ceil10', 'ceil100', 'ceil1000'].includes(changes.roundMode.newValue)) set({ roundMode: changes.roundMode.newValue })
      })
    } catch {}
    set({ ready: true })
  },

  // ---- K-에듀파인 품의등록 자동 입력 ----
  // 권한 요청은 클릭 제스처 안에서 await 전에 해야 하므로 각 액션의 첫 줄에서 부른다.
  // 저장·결재요청은 하지 않는다 — 값만 넣고 사용자가 화면에서 확인한 뒤 직접 저장한다.
  async edufineLocate(need) {
    const loc = await edufine.locateEdufine(need)
    if (loc.status === 'ok') return loc
    if (loc.status === 'no-tab') { await get().alertBox(edufine.NO_SCREEN_MESSAGE); return null }
    const i = await get().showDialog({
      title: '에듀파인 입력',
      message: `${edufine.NO_SCREEN_MESSAGE}\n\n품의등록 화면을 열어 둔 상태인데도 이 안내가 나오면 [화면 진단 파일 저장]을 눌러 만들어진 파일을 개발자에게 보내 주세요.`,
      buttons: ['닫기', '화면 진단 파일 저장'],
      cancelIndex: 0
    })
    if (i === 1) await get().edufineDiagnose()
    return null
  },
  async edufineDiagnose() {
    const res = await edufine.saveDiagnosis()
    if (res.status === 'no-tab') { await get().alertBox(edufine.NO_SCREEN_MESSAGE); return }
    get().toast(`화면 진단 파일 저장 완료 → 다운로드 폴더: ${res.fileName} (입력된 값은 담지 않고 화면 구조만 담습니다)`, 'ok', 8000)
  },
  async edufineReport(loc, steps) {
    const failed = steps.some(s => !s.ok)
    const i = await get().showDialog({
      title: '에듀파인 입력 결과',
      message: `${edufine.summarize(steps)}\n\n${failed
        ? '입력되지 않은 항목은 에듀파인 화면에서 직접 입력해 주세요. 계속 안 되면 [화면 진단 파일 저장]으로 만든 파일을 개발자에게 보내 주세요.'
        : '에듀파인 화면에서 내용을 확인한 뒤 저장해 주세요. (저장·결재요청은 자동으로 누르지 않습니다)'}`,
      buttons: failed ? ['에듀파인 창 보기', '화면 진단 파일 저장', '닫기'] : ['에듀파인 창 보기', '닫기'],
      cancelIndex: failed ? 2 : 1
    })
    if (i === 0) await edufine.focusEdufine(loc)
    if (failed && i === 1) await get().edufineDiagnose()
  },
  async edufineDenied() {
    await get().alertBox('K-에듀파인 접속 권한이 허용되지 않았습니다.\n\n[에듀파인 입력]을 다시 누르고 브라우저의 권한 요청 창에서 [허용]을 눌러 주세요.')
  },
  // 하단 [에듀파인 입력] — 현재 품목표(엑셀에 저장되는 내용과 같음)를 품의등록의 품목내역에 입력. Shift+클릭 = 화면 진단
  async sendItemsToEdufine({ diagnose = false } = {}) {
    const granted = edufine.requestEdufinePermission()
    const { docs, roundMode } = get()
    const rows = exportRows(docs, roundMode).map(r => ({ name: r.name, spec: r.spec, unit: r.unit, qty: r.qty, price: r.price }))
    if (!(await granted)) return get().edufineDenied()
    if (diagnose) return get().edufineDiagnose()
    if (!rows.length) { get().toast('에듀파인에 입력할 품목이 없습니다', 'warn'); return }
    const loc = await get().edufineLocate('items')
    if (!loc) return
    // 예산내역이 비어 있으면 품목을 넣지 않는다(에듀파인은 예산을 고른 뒤에 품목 행을 만든다)
    if (loc.found.budgetRows === 0) {
      const i = await get().showDialog({
        title: '에듀파인 입력',
        message: '예산선택을 먼저 해주세요.\n\n품의등록 화면의 예산내역이 비어 있습니다.\n[예산선택]으로 예산을 고른 뒤 다시 [에듀파인 입력]을 눌러 주세요.',
        buttons: ['에듀파인 창 보기', '닫기'],
        cancelIndex: 1
      })
      if (i === 0) await edufine.focusEdufine(loc)
      return
    }
    if (loc.found.existingRows > 0) {
      const i = await get().showDialog({
        title: '에듀파인 입력',
        message: `품의등록 화면의 품목내역에 이미 ${loc.found.existingRows}행이 입력되어 있습니다.\n\n그 뒤에 ${rows.length}행을 추가할까요?`,
        buttons: ['추가', '취소'],
        cancelIndex: 1
      })
      if (i !== 0) return
    }
    const res = await edufine.fillItems(loc, rows)
    await get().edufineReport(loc, res.steps.length ? res.steps : [{ ok: false, msg: '품목내역 표를 찾지 못했습니다' }])
  },
  // 품의 개요 창 [에듀파인 입력] — 제목·예산 선택·개요를 품의등록 화면에 입력
  async sendOverviewToEdufine({ title = '', budget = null, overview = '', diagnose = false } = {}) {
    const granted = edufine.requestEdufinePermission()
    if (!(await granted)) return get().edufineDenied()
    if (diagnose) return get().edufineDiagnose()
    const loc = await get().edufineLocate('overview')
    if (!loc) return
    const res = await edufine.fillOverview(loc, { title, budget, overview })
    await get().edufineReport(loc, res.steps.length ? res.steps : [{ ok: false, msg: '제목·개요 입력칸을 찾지 못했습니다' }])
  },

  // ---- 대화상자(exe의 alert-box / confirm-box / excel-load-confirm 대체) ----
  showDialog({ message, title = '', buttons = ['확인'], cancelIndex = buttons.length - 1 }) {
    return new Promise(resolve => {
      set({ dialog: { message, title, buttons, cancelIndex, resolve } })
    })
  },
  closeDialog(index) {
    const d = get().dialog
    set({ dialog: null })
    if (d) d.resolve(index)
  },
  alertBox(message) {
    return get().showDialog({ message, buttons: ['확인'], cancelIndex: 0 })
  },

  setSettingsModal(v) { set({ settingsModal: !!v }) },
  setTeacherNameModal(v) { set({ teacherNameModal: !!v }) },

  setTeacherName(name) {
    const v = String(name || '').trim().replace(/[\\/:*?"<>|]/g, '')
    if (!v) return
    set({ teacherName: v })
    platform.setSetting('teacherName', v)
  },

  setRoundMode(v) {
    const mode = ['ceil10', 'ceil100', 'ceil1000'].includes(v) ? v : 'ceil10'
    set({ roundMode: mode })
    platform.setSetting('roundMode', mode)
    if (mode === 'ceil10') return
    const label = mode === 'ceil100' ? '백원 단위 올림' : '천원 단위 올림'
    const step = mode === 'ceil100' ? 100 : 1000
    const total = get().docs.reduce((n, d) => n + d.rows.reduce((m, r) => {
      const unit = r.isShipping ? (r.roundedPrice || 0) : Math.ceil((r.roundedPrice || 0) / step) * step
      return m + (r.qty || 0) * unit
    }, 0), 0)
    get().alertBox(`${label} 적용 시 총액: ${total.toLocaleString()}원\n\n반영은 엑셀에 저장시 반영 됩니다.`)
  },
  setZoomSensitivity(v) {
    const n = Math.min(10, Math.max(0.5, Math.round((Number(v) || 1.7) * 10) / 10))
    set({ zoomSensitivity: n })
    platform.setSetting('zoomSensitivity', n)
  },
  setGridFontScale(v) {
    const n = Math.min(3, Math.max(1, Math.round((Number(v) || 1.5) * 100) / 100))
    set({ gridFontScale: n })
    platform.setSetting('gridFontScale', n)
  },
  setSplitRatio(v) { set({ splitRatio: Math.min(0.85, Math.max(0.3, v)) }) },
  setExcelHighlight(h) { set({ excelHighlight: h }) },

  toast(msg, kind = 'info', ms = 4000) {
    const id = Date.now() + Math.random()
    set(s => ({ toasts: [...s.toasts, { id, msg, kind }] }))
    setTimeout(() => set(s => ({ toasts: s.toasts.filter(t => t.id !== id) })), Math.max(2500, Number(ms) || 4000))
  },
  setStatus(status) { set({ status }) },

  addDocs(newDocs) {
    const ok = newDocs.filter(d => d && d.rows && !d.error).map(withKeys)
    const fail = newDocs.filter(d => d && d.error)
    set(s => ({ docs: [...s.docs, ...ok], selectedDocId: ok[0] ? ok[0].id : s.selectedDocId }))
    if (ok.length) {
      const total = ok.reduce((n, d) => n + d.rows.length, 0)
      get().toast(`캡처 ${ok.length}개 로드 (추출 ${total}행)`, 'ok')
      const unsupported = ok.filter(d => !d.ruleId && !d.excel && d.type === 'capture')
      if (unsupported.length) get().toast(`규칙 없는 쇼핑몰 ${unsupported.length}개: 우측 상단 '규칙 수동 선택'으로 규칙을 골라 보세요`, 'warn')
    }
    for (const f of fail) get().toast(`로드 실패: ${f.fileName} - ${f.error}`, 'err')
    for (const d of ok) if (d.countMismatch) get().alertBox(countMismatchNotice(d.countMismatch))
  },

  // [캡처 파일 열기]·드래그앤드롭 — exe의 'MHTML 파일 열기'와 같이 결과를 거부 없이 모두 추가한다.
  async openFiles(files) {
    const list = files && files.length ? [...files] : await platform.pickFiles({ accept: '.mhtml,.mht,.html,.htm', multiple: true })
    const caps = list.filter(f => /\.(mhtml?|html?)$/i.test(f.name))
    if (!caps.length) return
    const docs = []
    for (const f of caps) {
      const id = db.newId()
      const bytes = new Uint8Array(await f.arrayBuffer())
      const summary = safeLoad({ id, fileName: f.name, bytes })
      if (summary.error) { docs.push(summary); continue }
      try {
        await db.putCapture({ id, kind: /\.html?$/i.test(f.name) ? 'html' : 'mhtml', fileName: f.name, sourceUrl: '', data: new Blob([bytes]), createdAt: Date.now(), status: 'open' })
      } catch (e) {
        get().toast(`보관 실패(새로고침 후 복원 불가): ${f.name}`, 'warn')
      }
      docs.push({ ...summary, type: 'capture' })
    }
    get().addDocs(docs)
  },

  // 서비스워커가 IndexedDB에 넣은 새 캡처를 적재 — exe의 onMhtmlReceived 처리와 같은 거부 규칙
  ingestPending() {
    ingestChain = ingestChain.then(async () => {
      let recs = []
      try { recs = (await db.listCaptures()).filter(r => r.status === 'new').sort((a, b) => a.createdAt - b.createdAt) } catch { recs = [] }
      for (const r of recs) {
        const rec = await db.claimCapture(r.id)
        if (!rec) continue
        const bytes = await captureBytes(rec)
        const doc = safeLoad({ id: rec.id, fileName: rec.fileName, bytes, sourceUrl: rec.sourceUrl || null })
        const itemRows = ((doc && doc.rows) || []).filter(x => !x.isShipping)
        if (!doc || doc.error || itemRows.length === 0) {
          try { removeDocument(rec.id) } catch {}
          try { await db.deleteCapture(rec.id) } catch {}
          const mallMsg = doc && doc.ruleId && RULE_REJECT_MESSAGES[doc.ruleId]
          await get().alertBox(mallMsg || '주문서 상태에서 품의캡쳐 해주세요.')
          continue
        }
        get().addDocs([{ ...doc, type: 'capture' }])
        if (doc.checkedFallback) get().alertBox(CART_FALLBACK_NOTICE)
      }
    }).catch(e => { get().toast(`캡처 적재 오류: ${(e && e.message) || e}`, 'err') })
    return ingestChain
  },

  selectDoc(id) { set({ selectedDocId: id }) },

  closeDoc(id) {
    const target = get().docs.find(d => d.id === id)
    if (target && target.type === 'capture') {
      try { removeDocument(id) } catch {}
      releasePreview(id)
      db.deleteCapture(id).catch(() => {})
    }
    set(s => {
      const docs = s.docs.filter(d => d.id !== id)
      return { docs, selectedDocId: s.selectedDocId === id ? (docs[0] ? docs[0].id : null) : s.selectedDocId }
    })
  },

  setZoom(z) { set({ zoom: Math.min(3, Math.max(0.08, Math.round(z * 1000) / 1000)) }) },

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
    set(s => ({ docs: s.docs.map(d => (d.id !== docId ? d : { ...d, rows: d.rows.filter(r => r.key !== key) })) }))
  },

  deleteDuplicateRows(targets) {
    const tset = new Set((targets || []).map(t => `${t.docId}|${t.key}`))
    set(s => ({ docs: s.docs.map(d => ({ ...d, rows: d.rows.filter(r => !tset.has(`${d.id}|${r.key}`)) })) }))
  },

  addRow(afterKey) {
    const s = get()
    let docId = null
    if (afterKey) {
      const d = s.docs.find(d => d.rows.some(r => r.key === afterKey))
      if (d) docId = d.id
    }
    if (!docId) docId = s.selectedDocId || (s.docs.length ? s.docs[s.docs.length - 1].id : null)
    if (!docId) {
      const manual = withKeys({ id: `manual-${Date.now()}`, type: 'manual', fileName: '직접 입력', sourceUrl: '', mallName: '직접 입력', ruleId: null, itemCount: 0, shippingFee: null, rows: [] })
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

  async refreshRules() { set({ rules: listRules() }) },

  async applyRule(docId, ruleId) {
    const doc = get().docs.find(d => d.id === docId)
    if (!doc || doc.type !== 'capture' || !hasDocument(docId)) {
      get().toast('이 문서에는 규칙을 다시 적용할 수 없습니다', 'warn')
      return
    }
    const res = reextractDoc(docId, ruleId)
    if (res && res.error) { get().toast(res.error, 'err'); return }
    set(s => ({ docs: s.docs.map(d => (d.id === docId ? withKeys({ ...d, ...res, type: 'capture' }) : d)) }))
    get().toast(`규칙 "${res.mallName}" 재적용: ${res.rows.length}행`, 'ok')
  },

  // ---- 엑셀 ----
  async loadExcelFlow(fileArg) {
    const file = fileArg || (await platform.pickFiles({ accept: '.xls,.xlsx' }))[0]
    if (!file) return
    let res
    try {
      res = parseExcel(new Uint8Array(await file.arrayBuffer()), file.name)
    } catch (e) {
      res = { error: String((e && e.message) || e) }
    }
    if (!res || res.error) { get().toast(`엑셀 로드 실패: ${(res && res.error) || '알 수 없는 오류'}`, 'err'); return }
    const items = (res.picked && res.picked.items) || []
    const existingRows = get().docs.flatMap(d => d.rows)
    let mode = 'append'
    if (existingRows.length) {
      const i = await get().showDialog({
        message: `우측 테이블에 이미 품목이 있습니다.\n"${file.name}"의 품목을 어떻게 불러올까요?`,
        buttons: ['뒤에 추가', '교체', '취소'],
        cancelIndex: 2
      })
      mode = ['append', 'replace', 'cancel'][i] || 'cancel'
      if (mode === 'cancel') return
    }
    if (mode === 'replace') for (const d of [...get().docs]) get().closeDoc(d.id)
    const firstSheet = res.sheets[0] ? res.sheets[0].name : 'Sheet1'
    const doc = {
      id: `excel-${Date.now()}`,
      type: 'excel',
      fileName: `[엑셀] ${file.name}`,
      sourceUrl: '',
      mallName: '엑셀 불러오기',
      ruleId: null,
      itemCount: items.filter(r => !r.isShipping).length,
      shippingFee: null,
      rows: items,
      excel: {
        filePath: file.name,
        sheets: res.sheets,
        sheetIndex: res.picked ? res.picked.sheetIndex : 0,
        sheetName: res.picked ? res.picked.sheetName : firstSheet,
        headerRow: res.picked ? res.picked.headerRow : -1
      }
    }
    get().addDocs([doc])
    set({ excelPath: file.name, excelCount: items.length })
    if (!res.picked) get().toast('품목 표(품목명/수량/단가 컬럼)를 찾지 못했습니다 — 좌측 엑셀 화면을 확인하세요', 'warn')
    else get().toast(`엑셀 로드: 품목 ${doc.itemCount}건 + 배송비 ${items.length - doc.itemCount}행`, 'ok')
  },

  async saveExcelAs(opts) {
    const saveAs = !!(opts && opts.saveAs)
    if (!get().teacherName) {
      set({ teacherNameModal: true, pendingSaveAs: saveAs })
      return null
    }
    return get().doSaveExcelAs({ saveAs })
  },

  async saveTeacherNameAndSaveExcel(name) {
    get().setTeacherName(name)
    if (!get().teacherName) { get().toast('성함을 입력해 주세요', 'warn'); return null }
    set({ teacherNameModal: false })
    return get().doSaveExcelAs({ saveAs: !!get().pendingSaveAs })
  },

  async doSaveExcelAs({ saveAs = false } = {}) {
    const { docs, roundMode, teacherName } = get()
    const rows = exportRows(docs, roundMode)
    if (!rows.length) { get().toast('저장할 품목이 없습니다', 'warn'); return null }
    const res = await platform.saveExcel(rows, { teacherName, saveAs })
    if (!res || res.canceled) return null
    if (res.error) { get().toast(`엑셀 저장 실패: ${res.error}`, 'err'); return null }
    set({ excelPath: res.path, excelCount: res.totalRows, excelFileName: platform.excelHandleName() })
    if (res.admin && res.admin.error) get().toast(`행정실용 시트 생성 실패: ${res.admin.error} (품목내역은 저장됨)`, 'warn')
    const roundLabel = roundMode === 'ceil100' ? ' · 백원 단위 올림' : roundMode === 'ceil1000' ? ' · 천원 단위 올림' : ''
    const where = res.mode === 'file' ? `→ ${res.path} (파일 내용을 현재 표로 교체)` : `→ 다운로드 폴더: ${res.path}`
    get().toast(`${res.appended}행 저장 완료${roundLabel}${res.admin && res.admin.rowCount ? ` · 행정실용 시트 ${res.admin.rowCount}건` : ''} ${where}`, 'ok', 6000)
    return res
  },

  async forgetExcelFile() {
    await platform.forgetExcelHandle()
    set({ excelFileName: null })
    get().toast('저장 파일 연결을 해제했습니다 — 다음 저장 때 위치를 다시 고릅니다', 'info')
  },

  // ---- 세션 영속(IndexedDB) ----
  schedulePersist() {
    if (persistTimer) clearTimeout(persistTimer)
    persistTimer = setTimeout(() => get().persistNow(), 300)
  },
  async persistNow() {
    persistTimer = null
    const docs = get().docs
    const next = new Map()
    try {
      for (let i = 0; i < docs.length; i++) {
        const d = docs[i]
        next.set(d.id, { d, i })
        const prev = persisted.get(d.id)
        if (!prev || prev.d !== d || prev.i !== i) await db.putDoc(docRecord(d, i))
      }
      for (const id of persisted.keys()) if (!next.has(id)) await db.deleteDoc(id)
      persisted = next
      if (docsChannel) docsChannel.postMessage({ type: 'docs-changed' })
    } catch (e) {
      get().toast(`작업 내용 보관 실패: ${(e && e.message) || e}`, 'warn')
    }
  },

  async restoreSession() {
    let recs = []
    try { recs = (await db.listDocs()).sort((a, b) => (a.order || 0) - (b.order || 0)) } catch { recs = [] }
    const restored = []
    for (const r of recs) {
      if (r.type === 'capture') {
        const cap = await db.getCapture(r.id).catch(() => null)
        if (!cap) { await db.deleteDoc(r.id).catch(() => {}); continue }
        const bytes = await captureBytes(cap)
        const sum = safeLoad({ id: r.id, fileName: cap.fileName, bytes, sourceUrl: cap.sourceUrl || null, preferRuleId: r.ruleId || null })
        if (sum.error) { restored.push({ ...r, previewError: sum.error }); continue }
        // 행은 사용자가 편집한 보관본을 쓴다(규칙 재추출 결과로 덮지 않음)
        restored.push({ ...r })
      } else {
        // AI 추출 중에 닫힌 문서는 응답을 받을 수 없으므로 진행 표시를 내린다
        restored.push(r.ai ? { ...r, aiPending: false } : { ...r })
      }
    }
    const docs = restored.map(withKeys)
    persisted = new Map()
    set({ docs, selectedDocId: docs[0] ? docs[0].id : null })
    // 문서에 연결되지 않은 '열림' 캡처(닫힌 문서의 잔여)는 정리
    try {
      const ids = new Set(docs.map(d => d.id))
      for (const c of await db.listCaptures()) if (c.status === 'open' && !ids.has(c.id)) await db.deleteCapture(c.id)
    } catch {}
    if (docs.length) get().toast(`이전 작업 ${docs.length}개 문서를 복원했습니다`, 'info')
  },

  async init() {
    if (typeof window !== 'undefined') window.__store = useStore
    await loadPersistedUserRules()
    await get().refreshRules()
    const s = await platform.getSettings()
    const patch = {}
    if (s && Number(s.splitRatio) > 0) patch.splitRatio = Math.min(0.85, Math.max(0.3, Number(s.splitRatio)))
    if (s && ['ceil10', 'ceil100', 'ceil1000'].includes(s.roundMode)) patch.roundMode = s.roundMode
    if (s && Number(s.zoomSensitivity) > 0) patch.zoomSensitivity = Math.min(10, Math.max(0.5, Number(s.zoomSensitivity)))
    if (s && Number(s.gridFontScale) > 0) patch.gridFontScale = Math.min(3, Math.max(1, Number(s.gridFontScale)))
    if (s && typeof s.teacherName === 'string') patch.teacherName = s.teacherName
    if (s && typeof s.rulesUpdateUrl === 'string') patch.rulesUpdateUrl = s.rulesUpdateUrl
    if (s && s.ruleUpdateLastCheck && typeof s.ruleUpdateLastCheck === 'object') patch.ruleUpdateStatus = s.ruleUpdateLastCheck
    set(patch)
    await platform.loadExcelHandle()
    set({ excelFileName: platform.excelHandleName() })
    await get().restoreSession()
    useStore.subscribe((st, prev) => { if (st.docs !== prev.docs) get().schedulePersist() })
    set({ ready: true })
    // 대기 중인 캡처 적재(거부 안내 대화상자를 기다릴 수 있으므로 init은 기다리지 않는다)
    get().ingestPending()
  }
}))

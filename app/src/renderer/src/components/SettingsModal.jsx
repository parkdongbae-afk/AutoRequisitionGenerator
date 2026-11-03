import React, { useEffect } from 'react'
import { useStore } from '../store'

// Chrome 웹 스토어 — 물품 자동 선택 확장 페이지 (2026-11-03: 설치 도구 → 웹 스토어 설치로 전환)
const AUTO_SELECT_CWS_URL = 'https://chromewebstore.google.com/detail/%EB%AC%BC%ED%92%88-%EC%9E%90%EB%8F%99-%EC%84%A0%ED%83%9D/kpdpkchaonipcddhdleaccmadcdpdpkm?hl=ko&utm_source=ext_sidebar'

const OPEN_SOURCE_LICENSES = [
  { name: 'electron', version: '33.2.1', license: 'MIT', purpose: '데스크톱 앱 런타임' },
  { name: 'cheerio', version: '1.0.0', license: 'MIT', purpose: 'HTML DOM 파싱' },
  { name: 'xlsx (SheetJS)', version: '0.18.5', license: 'Apache-2.0', purpose: '엑셀 파일 처리' },
  { name: 'iconv-lite', version: '0.7.3', license: 'MIT', purpose: '문자셋 디코딩' },
  { name: 'zustand', version: '5.0.3', license: 'MIT', purpose: '상태 관리' },
  { name: 'react / react-dom', version: '18.3.1', license: 'MIT', purpose: 'UI 프레임워크' },
  { name: 'tailwindcss + @tailwindcss/vite', version: '4.1.4', license: 'MIT', purpose: 'UI 스타일링' },
  { name: 'vite', version: '5.4.11', license: 'MIT', purpose: '빌드 및 번들러' },
  { name: 'electron-vite', version: '2.3.0', license: 'MIT', purpose: 'Electron 빌드 파이프라인' },
  { name: '@vitejs/plugin-react', version: '4.4.1', license: 'MIT', purpose: 'React JSX 변환' },
  { name: 'electron-builder', version: '25.1.8', license: 'MIT', purpose: '앱 패키징' },
  { name: 'pdfkit', version: '0.20.2', license: 'MIT', purpose: 'PDF 문서 생성' }
]

export default function SettingsModal() {
  const setSettingsModal = useStore(s => s.setSettingsModal)
  const showRuleAdd = useStore(s => s.showRuleAdd)
  const setShowRuleAdd = useStore(s => s.setShowRuleAdd)
  const zoomSensitivity = useStore(s => s.zoomSensitivity)
  const setZoomSensitivity = useStore(s => s.setZoomSensitivity)
  const gridFontScale = useStore(s => s.gridFontScale)
  const setGridFontScale = useStore(s => s.setGridFontScale)
  const startupStatus = useStore(s => s.startupStatus)
  const checkStartupStatus = useStore(s => s.checkStartupStatus)
  const registerStartup = useStore(s => s.registerStartup)
  const removeStartup = useStore(s => s.removeStartup)
  const inboxRetentionDays = useStore(s => s.inboxRetentionDays)
  const setInboxRetentionDays = useStore(s => s.setInboxRetentionDays)
  const rulesUpdateUrl = useStore(s => s.rulesUpdateUrl)
  const setRulesUpdateUrl = useStore(s => s.setRulesUpdateUrl)
  const checkRuleUpdates = useStore(s => s.checkRuleUpdates)
  const ruleUpdateStatus = useStore(s => s.ruleUpdateStatus)
  const setAdminModal = useStore(s => s.setAdminModal)
  const rulesVersion = useStore(s => s.rulesVersion)
  const loadRulesVersion = useStore(s => s.loadRulesVersion)
  const showBookmarkAdd = useStore(s => s.showBookmarkAdd)
  const setShowBookmarkAdd = useStore(s => s.setShowBookmarkAdd)
  const showExtensionAdd = useStore(s => s.showExtensionAdd)
  const setShowExtensionAdd = useStore(s => s.setShowExtensionAdd)
  const showHalfButton = useStore(s => s.showHalfButton)
  const setShowHalfButton = useStore(s => s.setShowHalfButton)
  const showRequisition = useStore(s => s.showRequisition)
  const setShowRequisition = useStore(s => s.setShowRequisition)
  const showExcelLoad = useStore(s => s.showExcelLoad)
  const setShowExcelLoad = useStore(s => s.setShowExcelLoad)
  const showRulesManage = useStore(s => s.showRulesManage)
  const setShowRulesManage = useStore(s => s.setShowRulesManage)
  const teacherName = useStore(s => s.teacherName)
  const setTeacherName = useStore(s => s.setTeacherName)
  const autoSelectTolerance = useStore(s => s.autoSelectTolerance)
  const setAutoSelectTolerance = useStore(s => s.setAutoSelectTolerance)

  const [teacherDraft, setTeacherDraft] = React.useState(null)
  const TOLERANCE_OPTIONS = [0, 100, 200, 300, 500, 1000, 1500, 2000]

  // AI 이미지 추출 설정(v1.51.0) — 제공사·API 키·모델. 키는 제공사별로 따로 저장해 전환 시 유지된다.
  const [aiProvider, setAiProvider] = React.useState('gemini')
  const [aiKeyDraft, setAiKeyDraft] = React.useState('')
  const [aiModelDraft, setAiModelDraft] = React.useState(null)
  const [aiSaved, setAiSaved] = React.useState({})
  const [aiSavedModels, setAiSavedModels] = React.useState({})
  const [aiTestResult, setAiTestResult] = React.useState(null)
  const [aiTesting, setAiTesting] = React.useState(false)
  // Gemini 전체 모델 목록(v1.51.3) — [모델 목록] 버튼으로 API에서 실제 제공 모델을 받아 옵션을 대체한다
  const [aiModelList, setAiModelList] = React.useState(null) // { loading, error, models: [{id, displayName}] }
  const AI_MODELS = {
    gemini: ['gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-3.5-pro', 'gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-2.0-flash'],
    claude: ['claude-sonnet-4-5', 'claude-opus-4-1', 'claude-3-7-sonnet-latest', 'claude-3-5-haiku-latest'],
    openai: ['gpt-4o', 'gpt-4o-mini', 'gpt-4.1', 'gpt-4.1-mini']
  }
  const AI_DEFAULT_MODELS = { gemini: 'gemini-3.5-flash-lite', claude: 'claude-sonnet-4-5', openai: 'gpt-4o' }
  const AI_LABELS = { gemini: 'Gemini', claude: 'Claude', openai: 'ChatGPT' }
  const AI_KEY_SETTINGS = { gemini: 'aiApiKeyGemini', claude: 'aiApiKeyClaude', openai: 'aiApiKeyOpenai' }
  const AI_MODEL_SETTINGS = { gemini: 'aiModelGemini', claude: 'aiModelClaude', openai: 'aiModelOpenai' }
  const aiModelValue = aiModelDraft !== null ? aiModelDraft : (aiSavedModels[aiProvider] || AI_DEFAULT_MODELS[aiProvider])

  useEffect(() => {
    (async () => {
      try {
        const s = await window.api.getSettings()
        setAiSaved({
          gemini: !!String((s && s.aiApiKeyGemini) || '').trim(),
          claude: !!String((s && s.aiApiKeyClaude) || '').trim(),
          openai: !!String((s && s.aiApiKeyOpenai) || '').trim()
        })
        setAiSavedModels({
          gemini: (s && s.aiModelGemini) || null,
          claude: (s && s.aiModelClaude) || null,
          openai: (s && s.aiModelOpenai) || null
        })
        if (s && s.aiProvider) setAiProvider(s.aiProvider)
      } catch {}
    })()
  }, [])

  const saveAiSettings = () => {
    window.api.setSetting('aiProvider', aiProvider)
    const key = String(aiKeyDraft || '').trim()
    if (key) {
      window.api.setSetting(AI_KEY_SETTINGS[aiProvider], key)
      setAiSaved(prev => ({ ...prev, [aiProvider]: true }))
      setAiKeyDraft('')
    }
    window.api.setSetting(AI_MODEL_SETTINGS[aiProvider], aiModelValue)
    setAiSavedModels(prev => ({ ...prev, [aiProvider]: aiModelValue }))
    setAiTestResult(null)
    useStore.getState().toast(`AI 설정 저장 완료 (${AI_LABELS[aiProvider]} · ${aiModelValue})${key ? ' · API 키 저장' : ''}`, 'ok')
  }

  const testAiConnection = async () => {
    setAiTesting(true)
    setAiTestResult(null)
    const draftKey = String(aiKeyDraft || '').trim()
    let savedKey = null
    try { savedKey = String((await window.api.getSettings())[AI_KEY_SETTINGS[aiProvider]] || '').trim() } catch {}
    const res = await window.api.aiTest({ provider: aiProvider, apiKey: draftKey || savedKey || '', model: aiModelValue })
    setAiTesting(false)
    setAiTestResult(res || { ok: false, message: '응답 없음' })
  }

  const loadGeminiModels = async () => {
    setAiModelList({ loading: true, error: null, models: [] })
    const res = await window.api.aiGeminiModels({ apiKey: String(aiKeyDraft || '').trim() })
    if (!res || res.error) {
      setAiModelList({ loading: false, error: (res && res.error) || '응답 없음', models: [] })
      return
    }
    setAiModelList({ loading: false, error: null, models: res.models || [] })
  }

  // 모델 옵션 — Gemini에서 목록을 불러왔으면 API 결과(전체 모델)를, 아니면 내장 목록을 쓴다.
  // 현재 선택값이 목록에 없어도 선택이 풀리지 않게 항상 포함한다.
  const aiModelOptions = aiProvider === 'gemini' && aiModelList && !aiModelList.loading && aiModelList.models.length
    ? aiModelList.models.map(m => ({ value: m.id, label: m.displayName !== m.id ? `${m.displayName} (${m.id})` : m.id }))
    : AI_MODELS[aiProvider].map(m => ({ value: m, label: m + (m === AI_DEFAULT_MODELS[aiProvider] ? ' (기본)' : '') }))
  if (!aiModelOptions.some(o => o.value === aiModelValue)) aiModelOptions.unshift({ value: aiModelValue, label: aiModelValue })

  useEffect(() => {
    loadRulesVersion()
  }, [])

  // 서버 버전이 내장 버전보다 앞서면(또는 규칙 차이가 있으면) 배너를 주황색으로 표시
  const verNums = (v) => String(v || '').split('.').map(n => parseInt(n, 10) || 0)
  const isNewerVersion = (a, b) => {
    const x = verNums(a), y = verNums(b)
    for (let i = 0; i < Math.max(x.length, y.length); i++) {
      const d = (x[i] || 0) - (y[i] || 0)
      if (d) return d > 0
    }
    return false
  }
  const serverNewer = !!(ruleUpdateStatus && ruleUpdateStatus.ok && ruleUpdateStatus.remoteVersion && rulesVersion && rulesVersion.version &&
    (!ruleUpdateStatus.upToDate || isNewerVersion(ruleUpdateStatus.remoteVersion, rulesVersion.version)))

  // 규칙 버전 배너(v1.51.4) — 로컬 저장소 버전이 없는 배포 환경에서는 깃허브의 최신 버전·생성 일시를 표시한다.
  // 깃허브 값은 설정을 열 때의 자동 확인과 [⬇ 업데이트 확인]으로 받아오며 settings에 저장돼 재시작에도 유지된다.
  const localRuleVersion = rulesVersion && rulesVersion.version ? String(rulesVersion.version) : null
  const remoteRuleVersion = ruleUpdateStatus && ruleUpdateStatus.ok && ruleUpdateStatus.remoteVersion ? String(ruleUpdateStatus.remoteVersion) : null
  const bannerSource = localRuleVersion ? null : (remoteRuleVersion ? 'github' : null)
  const bannerGeneratedAt = localRuleVersion
    ? (rulesVersion.generatedAt || null)
    : (remoteRuleVersion ? (ruleUpdateStatus.remoteGeneratedAt || null) : null)
  const bannerRuleCount = localRuleVersion
    ? (rulesVersion.count || null)
    : (remoteRuleVersion ? ruleUpdateStatus.remoteCount : null)

  useEffect(() => {
    // 설정을 열면 저장된 주소로 최신 상태를 자동 확인해 표시한다(조용히 — 결과만 띄움)
    if (rulesUpdateUrl) checkRuleUpdates(true)
  }, [])

  useEffect(() => {
    checkStartupStatus()
  }, [])

  useEffect(() => {
    // 관리자 전용 진입(ADMIN.md) — 설정 화면이 열려 있는 동안 F9로 규칙 자동 생성 도구를 연다
    const onKey = (e) => {
      if (e.key === 'F9') {
        e.preventDefault()
        setAdminModal(true)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-sm">
      <div className="max-h-[90%] w-[810px] max-w-full overflow-auto rounded-2xl bg-white shadow-2xl">
        <div style={{ zoom: 1.5 }}>
        <div className="flex items-center justify-between border-b border-[#E2E8F0] px-4 py-3">
          <h2 className="text-[15px] font-bold text-[#1E293B]">⚙ 설정</h2>
          <button className="rounded px-2 py-0.5 text-[13px] text-[#94A3B8] hover:bg-[#F1F5F9]" onClick={() => setSettingsModal(false)}>✕ 닫기</button>
        </div>

        <div className="space-y-3 px-4 py-4">
          <div className={`rounded-xl border-2 px-4 py-3 text-center ${serverNewer ? 'border-[#FDBA74] bg-[#FFF7ED]' : 'border-[#DDD9FC] bg-[#EEEDFE]'}`}>
            <div className={`text-[11.5px] font-semibold ${serverNewer ? 'text-[#C2410C]' : 'text-[#64748B]'}`}>
              📦 쇼핑몰 규칙 버전{serverNewer ? ' — 업데이트 가능' : ''}
            </div>
            <div className={`mt-0.5 text-[26px] font-black leading-tight ${serverNewer ? 'text-[#EA580C]' : 'text-[#5B4DFB]'}`}>
              {localRuleVersion ? `v${localRuleVersion}` : (remoteRuleVersion ? `v${remoteRuleVersion}` : (rulesVersion ? '구 형식 (버전 없음)' : '버전 정보 없음'))}
            </div>
            {bannerSource === 'github' && (
              <div className="mt-0.5 text-[11px] font-semibold text-[#4C3DE6]">🌐 GitHub 최신 기준 — [⬇ 업데이트 확인]을 누를 때 갱신됩니다</div>
            )}
            {bannerGeneratedAt && (
              <div className="mt-0.5 text-[11.5px] text-[#4C3DE6]">
                생성: {new Date(bannerGeneratedAt).toLocaleString('ko-KR', { hour12: false })}
                {bannerRuleCount ? ` · 규칙 ${bannerRuleCount}종` : ''}
              </div>
            )}
            {(!localRuleVersion && !remoteRuleVersion) && (
              <div className="mt-0.5 text-[11px] text-[#94A3B8]">인터넷 연결 후 [⬇ 업데이트 확인]을 누르면 깃허브의 최신 버전이 표시됩니다</div>
            )}
            {localRuleVersion && ruleUpdateStatus && ruleUpdateStatus.remoteVersion && (
              <div className="mt-1 text-[11px] text-[#64748B]">서버 최신 버전: v{ruleUpdateStatus.remoteVersion}</div>
            )}
            {serverNewer && (
              <div className="mt-1 text-[11.5px] font-bold text-[#EA580C]">⬆ 서버에 새 규칙이 있습니다 — 아래 [⬇ 업데이트 확인]을 눌러 적용하세요</div>
            )}
          </div>

          <div className="rounded-lg border border-[#E2E8F0] px-4 py-3">
            <div className="text-[13.5px] text-[#1E293B]">🛒 쇼핑몰 규칙 업데이트 (GitHub)</div>
            <input
              type="text"
              value={rulesUpdateUrl || ''}
              onChange={e => setRulesUpdateUrl(e.target.value)}
              placeholder="https://raw.githubusercontent.com/사용자/저장소/main/rules.json"
              className="mt-2 w-full rounded-md border border-[#E2E8F0] bg-white px-2 py-1.5 text-[12px] text-[#1E293B]"
            />
            <p className="mt-1 text-[11.5px] text-[#64748B]">
              깃허브에 올린 규칙 JSON(규칙 객체 배열)을 내려받아 <b>같은 id의 내장 규칙을 최신 내용으로 덮어씁니다</b> — 네이버·쿠팡 장바구니 등 모든 규칙 가능. 규칙이 없는 쇼핑몰이 개편되면 개발자에게 새 규칙을 요청하세요.
            </p>
            <button
              className="mt-2 rounded-md bg-[#5B4DFB] px-4 py-2 text-[13px] font-bold text-white hover:bg-[#4C3DE6]"
              onClick={() => checkRuleUpdates(false)}
            >
              ⬇ 업데이트 확인
            </button>
            {ruleUpdateStatus && ruleUpdateStatus.at && (
              <div
                className={`mt-2 rounded-lg px-3 py-2 text-[12px] ${
                  !ruleUpdateStatus.ok
                    ? 'border border-red-200 bg-red-50 text-red-700'
                    : ruleUpdateStatus.upToDate
                      ? 'border border-emerald-200 bg-emerald-50 text-emerald-700'
                      : 'border border-[#DDD9FC] bg-[#EEEDFE] text-[#4C3DE6]'
                }`}
              >
                {!ruleUpdateStatus.ok ? (
                  <>⚠ 확인 실패 — {ruleUpdateStatus.message}</>
                ) : ruleUpdateStatus.upToDate ? (
                  <>✅ 모든 쇼핑몰 규칙이 최신입니다 <span className="text-[11px] opacity-70">(확인: {ruleUpdateStatus.at})</span></>
                ) : (
                  <>
                    ⬆ 갱신 가능: {(ruleUpdateStatus.updated || []).concat(ruleUpdateStatus.created || []).join(', ')}
                    <span className="ml-1 text-[11px] opacity-70">(확인: {ruleUpdateStatus.at} — [업데이트 확인]을 눌러 적용)</span>
                  </>
                )}
              </div>
            )}
          </div>

          <div className="rounded-lg border border-[#E2E8F0] px-4 py-3">
            <div className="text-[13.5px] text-[#1E293B]">👩‍🏫 교원 이름</div>
            <div className="mt-2 flex items-center gap-2">
              <input
                type="text"
                value={teacherDraft !== null ? teacherDraft : (teacherName || '')}
                onChange={e => setTeacherDraft(e.target.value)}
                placeholder="예: 홍길동"
                maxLength={30}
                className="w-48 rounded-md border border-[#E2E8F0] bg-white px-2 py-1.5 text-[12.5px] text-[#1E293B]"
              />
              <button
                className="rounded-md bg-[#5B4DFB] px-4 py-2 text-[13px] font-bold text-white hover:bg-[#4C3DE6]"
                onClick={() => {
                  const v = String(teacherDraft !== null ? teacherDraft : teacherName || '').trim().replace(/[\\/:*?"<>|]/g, '')
                  if (!v) return
                  setTeacherName(v)
                  setTeacherDraft(null)
                }}
              >
                저장
              </button>
            </div>
            <p className="mt-1 text-[11.5px] text-[#64748B]">엑셀 기본 파일명(예: 홍길동-품목내역(통합)_09월26일.xls — 날짜는 저장일 자동 입력)과 행정실 안내문에 사용됩니다.</p>
          </div>

          <div className="rounded-lg border border-[#E2E8F0] px-4 py-3">
            <div className="text-[13.5px] text-[#1E293B]">🛒 물품 자동 선택 (장바구니 V체크)</div>
            <p className="mt-1 text-[11.5px] text-[#64748B]">
              운영 담당자가 교원 엑셀(행정실용 시트)의 물품을 장바구니에서 자동으로 V체크하는 확장 프로그램입니다. Chrome 웹 스토어에서 설치합니다(Edge/Chrome/Whale 모두 지원). 브라우저 정책 또는 학교 보안 정책에 따라 설치가 제한될 수 있습니다.
            </p>
            <button
              className="mt-2 rounded-md bg-[#5B4DFB] px-4 py-2 text-[13px] font-bold text-white hover:bg-[#4C3DE6]"
              onClick={() => window.api.openExternal(AUTO_SELECT_CWS_URL)}
            >
              🧩 물품 자동 선택 확장 프로그램 추가
            </button>
            <div className="mt-3 flex items-center gap-2">
              <span className="text-[12.5px] text-[#1E293B]">💰 금액 무시 한도</span>
              <select
                className="rounded-md border border-[#E2E8F0] bg-white px-2 py-1 text-[12.5px] text-[#1E293B]"
                value={autoSelectTolerance}
                onChange={e => setAutoSelectTolerance(e.target.value)}
                title="현재 장바구니 단가가 엑셀의 기준 단가보다 이 금액을 초과하여 높을 때 경고합니다 (확장 프로그램 팝업에서도 동일하게 설정됩니다)"
              >
                {TOLERANCE_OPTIONS.map(v => (
                  <option key={v} value={v}>{v === 0 ? '설정 안함 (0원)' : `${v.toLocaleString()}원`}</option>
                ))}
              </select>
            </div>
            <p className="mt-1 text-[11.5px] text-[#64748B]">
              예: 기준 단가 10,000원, 한도 500원 → 현재 단가 10,400원은 통과, 10,501원은 경고. 확장 프로그램 팝업에서도 독립적으로 설정할 수 있습니다.
            </p>
          </div>

          <div className="rounded-lg border border-[#E2E8F0] px-4 py-3">
            <div className="flex items-center justify-between gap-3">
              <span className="text-[13.5px] text-[#1E293B]">🤖 AI 이미지 추출</span>
              <select
                className="rounded-md border border-[#E2E8F0] bg-white px-2 py-1 text-[12.5px] text-[#1E293B]"
                value={aiProvider}
                onChange={e => { setAiProvider(e.target.value); setAiKeyDraft(''); setAiModelDraft(null); setAiTestResult(null); setAiModelList(null) }}
                title="캡처 이미지를 품목으로 추출할 AI 서비스를 고릅니다"
              >
                {Object.keys(AI_LABELS).map(p => (
                  <option key={p} value={p}>{AI_LABELS[p]}{p === 'gemini' ? ' (기본)' : ''}</option>
                ))}
              </select>
            </div>
            <p className="mt-1 text-[11.5px] text-[#64748B]">
              캡처 이미지를 왼쪽 화면에 붙여넣으면(Ctrl+V) 이 AI가 화면의 품목·배송비를 추출해 표에 채웁니다. 체크(V) 여부와 관계없이 화면의 모든 상품을 추출합니다.
            </p>
            <div className="mt-2 flex items-center gap-2">
              <input
                type="password"
                className="min-w-0 flex-1 rounded-md border border-[#E2E8F0] bg-white px-2 py-1.5 text-[12.5px] text-[#1E293B]"
                placeholder={`${AI_LABELS[aiProvider]} API 키를 입력하세요`}
                value={aiKeyDraft}
                onChange={e => setAiKeyDraft(e.target.value)}
                autoComplete="off"
              />
              <span className={`shrink-0 rounded px-1.5 py-0.5 text-[11px] font-bold ${aiSaved[aiProvider] ? 'bg-[#DCFCE7] text-green-700' : 'bg-[#F1F5F9] text-[#94A3B8]'}`}>
                {aiSaved[aiProvider] ? '저장됨' : '미저장'}
              </span>
            </div>
            <div className="mt-2 flex items-center gap-2">
              <span className="shrink-0 text-[12.5px] text-[#1E293B]">모델</span>
              <select
                className="min-w-0 flex-1 rounded-md border border-[#E2E8F0] bg-white px-2 py-1 text-[12.5px] text-[#1E293B]"
                value={aiModelValue}
                onChange={e => setAiModelDraft(e.target.value)}
              >
                {aiModelOptions.map(o => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </select>
              {aiProvider === 'gemini' && (
                <button
                  className="shrink-0 rounded-md border border-[#E2E8F0] bg-white px-2 py-1 text-[11.5px] font-semibold text-[#334155] transition-colors duration-150 hover:bg-[#F1F5F9]"
                  onClick={loadGeminiModels}
                  disabled={aiModelList && aiModelList.loading}
                  title="Gemini API에서 제공되는 모든 모델을 불러와 목록에 표시합니다 (API 키 필요, 비용 없음)"
                >
                  {aiModelList && aiModelList.loading ? '불러오는 중...' : '🔄 모델 목록'}
                </button>
              )}
              <button
                className="shrink-0 rounded-md bg-[#5B4DFB] px-3 py-1.5 text-[12.5px] font-bold text-white transition-colors duration-150 hover:bg-[#4C3DE6]"
                onClick={saveAiSettings}
              >
                💾 저장
              </button>
              <button
                className="shrink-0 rounded-md border border-[#E2E8F0] bg-white px-3 py-1.5 text-[12.5px] font-bold text-[#334155] transition-colors duration-150 hover:bg-[#F1F5F9]"
                onClick={testAiConnection}
                disabled={aiTesting}
              >
                {aiTesting ? '확인 중...' : '🔗 연결 확인'}
              </button>
            </div>
            {aiProvider === 'gemini' && aiModelList && !aiModelList.loading && aiModelList.models.length > 0 && (
              <p className="mt-1 text-[11px] font-semibold text-emerald-600">
                ✅ Gemini 전체 모델 {aiModelList.models.length}개를 불러왔습니다 — 목록에서 선택 후 [💾 저장]을 눌러 주세요
              </p>
            )}
            {aiProvider === 'gemini' && aiModelList && aiModelList.error && (
              <p className="mt-1 text-[11px] font-semibold text-red-600">❌ 모델 목록 불러오기 실패: {aiModelList.error}</p>
            )}
            {aiTestResult && (
              <p className={`mt-1.5 text-[11.5px] font-semibold ${aiTestResult.ok ? 'text-emerald-600' : 'text-red-600'}`}>
                {aiTestResult.ok ? '✅ ' : '❌ '}{aiTestResult.message || ''}
              </p>
            )}
            <p className="mt-1.5 text-[11px] text-[#94A3B8]">
              연결 확인은 선택한 모델에 실제로 접속해 키와 모델 유효성을 검사합니다 (추출 요청 없음 — 비용 없음). Gemini 기본 모델은 gemini-3.5-flash-lite이며, [🔄 모델 목록]으로 제공되는 전체 모델을 불러올 수 있습니다.
            </p>
          </div>

          <div className="rounded-lg border border-[#E2E8F0] px-4 py-3">
            <div className="flex items-center justify-between gap-3">
              <span className="text-[13.5px] text-[#1E293B]">
                🖱 휠 줌 감도
                <span className="ml-2 rounded bg-[#EEEDFE] px-1.5 py-0.5 text-[12px] font-bold text-[#5B4DFB]">휠 한 칸당 {Number(zoomSensitivity).toFixed(1)}%</span>
              </span>
              <button
                className="shrink-0 rounded border border-[#E2E8F0] bg-white px-2 py-1 text-[11.5px] text-[#64748B] hover:bg-[#F1F5F9]"
                onClick={() => setZoomSensitivity(1.7)}
              >
                기본값
              </button>
            </div>
            <input
              type="range"
              min="0.5"
              max="10"
              step="0.1"
              value={Number(zoomSensitivity) || 1.7}
              onChange={e => setZoomSensitivity(e.target.value)}
              className="mt-2.5 w-full accent-blue-600"
            />
            <p className="mt-1 text-[11.5px] text-[#64748B]">왼쪽 미리보기에서 마우스 휠로 확대/축소하는 속도입니다 (느리게 ↔ 빠르게, 기본 1.7%)</p>
          </div>

          <div className="rounded-lg border border-[#E2E8F0] px-4 py-3">
            <div className="flex items-center justify-between gap-3">
              <span className="text-[13.5px] text-[#1E293B]">
                🔠 추출 결과 글자 크기
                <span className="ml-2 rounded bg-[#EEEDFE] px-1.5 py-0.5 text-[12px] font-bold text-[#5B4DFB]">기본의 {Math.round((Number(gridFontScale) || 1.5) * 100)}%</span>
              </span>
              <button
                className="shrink-0 rounded border border-[#E2E8F0] bg-white px-2 py-1 text-[11.5px] text-[#64748B] hover:bg-[#F1F5F9]"
                onClick={() => setGridFontScale(1.5)}
              >
                기본값
              </button>
            </div>
            <input
              type="range"
              min="1"
              max="3"
              step="0.05"
              value={Number(gridFontScale) || 1.5}
              onChange={e => setGridFontScale(e.target.value)}
              className="mt-2.5 w-full accent-blue-600"
            />
            <p className="mt-1 text-[11.5px] text-[#64748B]">오른쪽 추출 결과 표의 글자 크기입니다 (기본 150%). 열 폭은 표 머리글 경계를 드래그해 조절할 수 있습니다.</p>
          </div>

          <div className="rounded-lg border border-[#E2E8F0] px-4 py-3">
            <div className="text-[13.5px] text-[#1E293B]">
              🚀 시작 프로그램 (Windows 시작 시 자동 실행)
              <span className={`ml-2 rounded px-1.5 py-0.5 text-[12px] font-bold ${startupStatus && startupStatus.registered ? 'bg-emerald-100 text-emerald-700' : 'bg-[#F1F5F9] text-[#64748B]'}`}>
                {startupStatus && startupStatus.registered ? '등록됨' : '미등록'}
              </span>
            </div>
            {startupStatus && startupStatus.registered && startupStatus.target && (
              <p className="mt-1 break-all text-[11px] text-[#94A3B8]">{startupStatus.target}</p>
            )}
            <div className="mt-2 flex gap-2">
              <button
                className="rounded-md bg-[#5B4DFB] px-4 py-2 text-[13px] font-bold text-white hover:bg-[#4C3DE6]"
                onClick={registerStartup}
              >
                📌 등록
              </button>
              <button
                className="rounded-md border border-[#E2E8F0] bg-white px-4 py-2 text-[13px] font-semibold text-[#334155] hover:bg-[#F1F5F9]"
                onClick={removeStartup}
              >
                🗑 삭제
              </button>
            </div>
            <p className="mt-1.5 text-[11.5px] text-[#64748B]">이미 등록되어 있으면 [등록] 누를 때 "등록 되어 있습니다."라고 알려드립니다.</p>
          </div>

          <div className="flex items-center justify-between gap-3 rounded-lg border border-[#E2E8F0] px-4 py-3">
            <span className="text-[13.5px] text-[#1E293B]">
              📥 캡처 파일 보관 기간
              <span className="mt-0.5 block text-[11.5px] text-[#64748B]">프로그램 시작 시 inbox 폴더에서 이 기간이 지난 캡처 파일을 자동 삭제합니다 (기본 5일, 0 = 끔)</span>
            </span>
            <div className="flex shrink-0 items-center gap-1.5">
              <input
                type="number"
                min="0"
                max="365"
                value={Number(inboxRetentionDays) || 0}
                onChange={e => setInboxRetentionDays(e.target.value)}
                className="w-20 rounded-md border border-[#E2E8F0] bg-white px-2 py-1 text-right text-[12.5px] text-[#1E293B]"
              />
              <span className="text-[12px] text-[#64748B]">일</span>
            </div>
          </div>

          <label className="flex items-center justify-between gap-3 rounded-lg border border-[#E2E8F0] px-4 py-3">
            <span className="text-[13.5px] text-[#1E293B]">
              북마크릿 추가 버튼 표시
              <span className="mt-0.5 block text-[11.5px] text-[#64748B]">화면 상단의 "⭐ 북마크릿 추가" 버튼을 켜거나 끕니다 (기본: 켜기)</span>
            </span>
            <input
              type="checkbox"
              className="h-5 w-5 shrink-0 accent-blue-600"
              checked={!!showBookmarkAdd}
              onChange={e => setShowBookmarkAdd(e.target.checked)}
            />
          </label>

          <label className="flex items-center justify-between gap-3 rounded-lg border border-[#E2E8F0] px-4 py-3">
            <span className="text-[13.5px] text-[#1E293B]">
              확장 프로그램 추가 버튼 표시
              <span className="mt-0.5 block text-[11.5px] text-[#64748B]">화면 상단의 "🧩 확장 프로그램 추가" 버튼을 켜거나 끕니다 (기본: 켜기)</span>
            </span>
            <input
              type="checkbox"
              className="h-5 w-5 shrink-0 accent-blue-600"
              checked={!!showExtensionAdd}
              onChange={e => setShowExtensionAdd(e.target.checked)}
            />
          </label>

          <label className="flex items-center justify-between gap-3 rounded-lg border border-[#E2E8F0] px-4 py-3">
            <span className="text-[13.5px] text-[#1E293B]">
              반반 버튼 표시
              <span className="mt-0.5 block text-[11.5px] text-[#64748B]">화면 상단의 "반반" 버튼을 켜거나 끕니다 (기본: 켜기) — 누르면 미리보기가 숨겨지고 창이 화면 오른쪽 절반으로 맞춰집니다</span>
            </span>
            <input
              type="checkbox"
              className="h-5 w-5 shrink-0 accent-blue-600"
              checked={!!showHalfButton}
              onChange={e => setShowHalfButton(e.target.checked)}
            />
          </label>

          <label className="flex items-center justify-between gap-3 rounded-lg border border-[#E2E8F0] px-4 py-3">
            <span className="text-[13.5px] text-[#1E293B]">
              품의 개요 작성 버튼 표시
              <span className="mt-0.5 block text-[11.5px] text-[#64748B]">화면 하단 우측의 "품의 개요 작성" 버튼을 켜거나 끕니다 (기본: 켜기) — 누르면 품의 개요 작성 프로그램이 열립니다</span>
            </span>
            <input
              type="checkbox"
              className="h-5 w-5 shrink-0 accent-blue-600"
              checked={!!showRequisition}
              onChange={e => setShowRequisition(e.target.checked)}
            />
          </label>

          <label className="flex items-center justify-between gap-3 rounded-lg border border-[#E2E8F0] px-4 py-3">
            <span className="text-[13.5px] text-[#1E293B]">
              새 쇼핑몰 규칙 추가 버튼 표시
              <span className="mt-0.5 block text-[11.5px] text-[#64748B]">화면 상단의 "새 쇼핑몰 규칙 추가" 버튼을 켜거나 끕니다 (기본: 끄기)</span>
            </span>
            <input
              type="checkbox"
              className="h-5 w-5 shrink-0 accent-blue-600"
              checked={!!showRuleAdd}
              onChange={e => setShowRuleAdd(e.target.checked)}
            />
          </label>

          <label className="flex items-center justify-between gap-3 rounded-lg border border-[#E2E8F0] px-4 py-3">
            <span className="text-[13.5px] text-[#1E293B]">
              기존 엑셀 불러오기 버튼 표시
              <span className="mt-0.5 block text-[11.5px] text-[#64748B]">화면 상단 좌측의 "기존 엑셀 불러오기" 버튼을 켜거나 끕니다 (기본: 끄기)</span>
            </span>
            <input
              type="checkbox"
              className="h-5 w-5 shrink-0 accent-blue-600"
              checked={!!showExcelLoad}
              onChange={e => setShowExcelLoad(e.target.checked)}
            />
          </label>

          <label className="flex items-center justify-between gap-3 rounded-lg border border-[#E2E8F0] px-4 py-3">
            <span className="text-[13.5px] text-[#1E293B]">
              규칙 관리 버튼 표시
              <span className="mt-0.5 block text-[11.5px] text-[#64748B]">화면 상단 우측의 "🗑 규칙 관리" 버튼을 켜거나 끕니다 (기본: 끄기)</span>
            </span>
            <input
              type="checkbox"
              className="h-5 w-5 shrink-0 accent-blue-600"
              checked={!!showRulesManage}
              onChange={e => setShowRulesManage(e.target.checked)}
            />
          </label>

          <div className="flex items-center justify-between gap-3 rounded-lg border border-[#E2E8F0] px-4 py-3">
            <span className="text-[13.5px] text-[#1E293B]">
              사용 매뉴얼 (PDF)
              <span className="mt-0.5 block text-[11.5px] text-[#64748B]">설치 방법과 사용법이 담긴 매뉴얼을 엽니다</span>
            </span>
            <button
              className="shrink-0 rounded-md bg-[#5B4DFB] px-4 py-2 text-[13px] font-bold text-white hover:bg-[#4C3DE6]"
              onClick={() => window.api.openManual()}
            >
              📄 매뉴얼 보기
            </button>
          </div>

          <div className="rounded-lg border border-[#E2E8F0] px-4 py-3">
            <div className="text-[13.5px] text-[#1E293B]">📄 오픈소스 라이선스 안내</div>
            <p className="mt-1 text-[11.5px] text-[#64748B]">본 프로그램은 아래의 오픈소스 라이브러리를 사용합니다.</p>
            <div className="mt-2 overflow-hidden rounded-lg border border-[#E2E8F0]">
              <table className="w-full text-left text-[11.5px]">
                <thead className="bg-[#F8FAFC] text-[#64748B]">
                  <tr>
                    <th className="px-2.5 py-1.5 font-semibold">라이브러리</th>
                    <th className="px-2.5 py-1.5 font-semibold">라이선스</th>
                    <th className="px-2.5 py-1.5 font-semibold">용도</th>
                  </tr>
                </thead>
                <tbody className="text-[#334155]">
                  {OPEN_SOURCE_LICENSES.map(l => (
                    <tr key={l.name} className="border-t border-[#F1F5F9]">
                      <td className="px-2.5 py-1.5">
                        {l.name} <span className="text-[#94A3B8]">({l.version})</span>
                      </td>
                      <td className="px-2.5 py-1.5">{l.license}</td>
                      <td className="px-2.5 py-1.5">{l.purpose}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-1.5 text-[10.5px] text-[#94A3B8]">위 라이브러리들의 저작권은 각 개발자에게 있으며, MIT/Apache-2.0 라이선스 조건에 따라 사용됩니다.</p>
          </div>
        </div>
        </div>
      </div>
    </div>
  )
}

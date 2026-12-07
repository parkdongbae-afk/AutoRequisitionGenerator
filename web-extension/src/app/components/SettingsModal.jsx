import React, { useEffect, useState } from 'react'
import { useStore } from '../store'
import * as platform from '../platform.js'
import { appVersion, supportsFileSystemAccess } from '../platform.js'
import { rulesInfo } from '../../engine/index.js'
import { AI_LABELS, aiTest, aiGeminiModels } from '../ai.js'

// AI 설정 상수 — exe SettingsModal(v1.51.3~) 그대로
const AI_MODELS = {
  gemini: ['gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-3.5-pro', 'gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-2.0-flash'],
  claude: ['claude-sonnet-4-5', 'claude-opus-4-1', 'claude-3-7-sonnet-latest', 'claude-3-5-haiku-latest'],
  openai: ['gpt-4o', 'gpt-4o-mini', 'gpt-4.1', 'gpt-4.1-mini']
}
const AI_DEFAULT_MODELS = { gemini: 'gemini-3.5-flash-lite', claude: 'claude-sonnet-4-5', openai: 'gpt-4o' }
const AI_KEY_SETTINGS = { gemini: 'aiApiKeyGemini', claude: 'aiApiKeyClaude', openai: 'aiApiKeyOpenai' }
const AI_MODEL_SETTINGS = { gemini: 'aiModelGemini', claude: 'aiModelClaude', openai: 'aiModelOpenai' }

const verNums = (v) => String(v || '').split('.').map(n => parseInt(n, 10) || 0)
const isNewerVersion = (a, b) => {
  const x = verNums(a), y = verNums(b)
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] || 0) - (y[i] || 0)
    if (d) return d > 0
  }
  return false
}

// 규칙 버전 배너 + 깃허브 업데이트 카드 — exe SettingsModal v1.51.4와 같은 표시 규칙(배포 환경: 로컬 버전 없음 → 깃허브 기준)
function RulesUpdateSection() {
  const rulesUpdateUrl = useStore(s => s.rulesUpdateUrl)
  const setRulesUpdateUrl = useStore(s => s.setRulesUpdateUrl)
  const checkRuleUpdates = useStore(s => s.checkRuleUpdates)
  const ruleUpdateStatus = useStore(s => s.ruleUpdateStatus)
  const rulesVersion = useStore(s => s.rulesVersion)
  const loadRulesVersion = useStore(s => s.loadRulesVersion)

  useEffect(() => { loadRulesVersion() }, [])
  // 설정을 열면 저장된 주소로 최신 상태를 조용히 자동 확인한다(exe와 동일 — 실패는 이전 성공 상태 보존)
  useEffect(() => { if (useStore.getState().rulesUpdateUrl) checkRuleUpdates(true) }, [])

  const serverNewer = !!(ruleUpdateStatus && ruleUpdateStatus.ok && ruleUpdateStatus.remoteVersion && rulesVersion && rulesVersion.version &&
    (!ruleUpdateStatus.upToDate || isNewerVersion(ruleUpdateStatus.remoteVersion, rulesVersion.version)))
  const localRuleVersion = rulesVersion && rulesVersion.version ? String(rulesVersion.version) : null
  const remoteRuleVersion = ruleUpdateStatus && ruleUpdateStatus.ok && ruleUpdateStatus.remoteVersion ? String(ruleUpdateStatus.remoteVersion) : null
  const bannerSource = localRuleVersion ? null : (remoteRuleVersion ? 'github' : null)
  const bannerGeneratedAt = localRuleVersion ? (rulesVersion.generatedAt || null) : (remoteRuleVersion ? (ruleUpdateStatus.remoteGeneratedAt || null) : null)
  const bannerRuleCount = localRuleVersion ? (rulesVersion.count || null) : (remoteRuleVersion ? ruleUpdateStatus.remoteCount : null)

  return (
    <>
      <div className={`mt-2 rounded-xl border-2 px-4 py-3 text-center ${serverNewer ? 'border-[#FDBA74] bg-[#FFF7ED]' : 'border-[#DDD9FC] bg-[#EEEDFE]'}`} data-testid="rules-banner">
        <div className={`text-[11.5px] font-semibold ${serverNewer ? 'text-[#C2410C]' : 'text-[#64748B]'}`}>
          📦 쇼핑몰 규칙 버전{serverNewer ? ' — 업데이트 가능' : ''}
        </div>
        <div className={`mt-0.5 text-[26px] font-black leading-tight ${serverNewer ? 'text-[#EA580C]' : 'text-[#5B4DFB]'}`} data-testid="rules-banner-version">
          {localRuleVersion ? `v${localRuleVersion}` : (remoteRuleVersion ? `v${remoteRuleVersion}` : (rulesVersion ? '구 형식 (버전 없음)' : '버전 정보 없음'))}
        </div>
        {bannerSource === 'github' && (
          <div className="mt-0.5 text-[11px] font-semibold text-[#4C3DE6]">🌐 GitHub 최신 기준 — [⬇ 업데이트 확인]을 누를 때 갱신됩니다</div>
        )}
        {bannerGeneratedAt && (
          <div className="mt-0.5 text-[11.5px] text-[#4C3DE6]" data-testid="rules-banner-meta">
            생성: {new Date(bannerGeneratedAt).toLocaleString('ko-KR', { hour12: false })}
            {bannerRuleCount ? ` · 규칙 ${bannerRuleCount}종` : ''}
          </div>
        )}
        {(!localRuleVersion && !remoteRuleVersion) && (
          <div className="mt-0.5 text-[11px] text-[#94A3B8]">인터넷 연결 후 [⬇ 업데이트 확인]을 누르면 깃허브의 최신 버전이 표시됩니다</div>
        )}
        {serverNewer && (
          <div className="mt-1 text-[11.5px] font-bold text-[#EA580C]">⬆ 서버에 새 규칙이 있습니다 — 아래 [⬇ 업데이트 확인]을 눌러 적용하세요</div>
        )}
      </div>
      <div className="mt-2 rounded-lg border border-[#E2E8F0] px-3 py-2.5">
        <div className="font-semibold text-[#1E293B]">🛒 쇼핑몰 규칙 업데이트 (GitHub)</div>
        <input
          type="text"
          value={rulesUpdateUrl || ''}
          onChange={e => setRulesUpdateUrl(e.target.value)}
          placeholder="https://raw.githubusercontent.com/사용자/저장소/main/rules.json"
          className="mt-2 w-full rounded-md border border-[#E2E8F0] bg-white px-2 py-1.5 text-[12px] text-[#1E293B]"
          data-testid="rules-url"
        />
        <p className="mt-1 text-[11px] text-[#64748B]">
          깃허브에 올린 규칙 JSON(규칙 데이터 — 코드 아님)을 내려받아 <b>같은 id의 내장 규칙을 최신 내용으로 덮어씁니다</b>. 받은 규칙은 이 브라우저에 보관되어 다시 열어도 유지됩니다.
        </p>
        <button
          className="mt-2 rounded-md bg-[#5B4DFB] px-4 py-1.5 text-[12.5px] font-bold text-white hover:bg-[#4C3DE6]"
          onClick={() => checkRuleUpdates(false)}
          data-testid="rules-check"
        >
          ⬇ 업데이트 확인
        </button>
        {ruleUpdateStatus && ruleUpdateStatus.at && (
          <div
            data-testid="rules-status"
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
                ✅ 적용됨: {(ruleUpdateStatus.updated || []).concat(ruleUpdateStatus.created || []).join(', ')}
                <span className="ml-1 text-[11px] opacity-70">(확인: {ruleUpdateStatus.at})</span>
              </>
            )}
          </div>
        )}
      </div>
    </>
  )
}

// AI 이미지 추출 카드 — exe SettingsModal v1.51.3 그대로 + 확장 전용: 저장/연결 확인 클릭 시 해당 제공사 호스트 권한 요청
function AiSection() {
  const toast = useStore(s => s.toast)
  const [aiProvider, setAiProvider] = useState('gemini')
  const [aiKeyDraft, setAiKeyDraft] = useState('')
  const [aiModelDraft, setAiModelDraft] = useState(null)
  const [aiSaved, setAiSaved] = useState({})
  const [aiSavedModels, setAiSavedModels] = useState({})
  const [aiTestResult, setAiTestResult] = useState(null)
  const [aiTesting, setAiTesting] = useState(false)
  const [aiModelList, setAiModelList] = useState(null)
  const aiModelValue = aiModelDraft !== null ? aiModelDraft : (aiSavedModels[aiProvider] || AI_DEFAULT_MODELS[aiProvider])

  useEffect(() => {
    ;(async () => {
      try {
        const s = await platform.getSettings()
        setAiSaved({
          gemini: !!String((s && s.aiApiKeyGemini) || '').trim(),
          claude: !!String((s && s.aiApiKeyClaude) || '').trim(),
          openai: !!String((s && s.aiApiKeyOpenai) || '').trim()
        })
        setAiSavedModels({ gemini: (s && s.aiModelGemini) || null, claude: (s && s.aiModelClaude) || null, openai: (s && s.aiModelOpenai) || null })
        if (s && s.aiProvider) setAiProvider(s.aiProvider)
      } catch {}
    })()
  }, [])

  // 권한 요청은 클릭 직후(첫 await 전) 동기 호출해야 사용자 제스처로 인정된다
  const saveAiSettings = () => {
    const permP = platform.requestAiPermission(aiProvider)
    const provider = aiProvider
    const model = aiModelValue
    const key = String(aiKeyDraft || '').trim()
    platform.setSetting('aiProvider', provider)
    if (key) {
      platform.setSetting(AI_KEY_SETTINGS[provider], key)
      setAiSaved(prev => ({ ...prev, [provider]: true }))
      setAiKeyDraft('')
    }
    platform.setSetting(AI_MODEL_SETTINGS[provider], model)
    setAiSavedModels(prev => ({ ...prev, [provider]: model }))
    setAiTestResult(null)
    permP.then(granted => {
      toast(`AI 설정 저장 완료 (${AI_LABELS[provider]} · ${model})${key ? ' · API 키 저장' : ''}${granted ? '' : ' — ⚠ 접속 권한이 거부되어 이미지 추출을 쓸 수 없습니다'}`, granted ? 'ok' : 'warn', granted ? 4000 : 7000)
    })
  }

  const testAiConnection = async () => {
    const permP = platform.requestAiPermission(aiProvider)
    setAiTesting(true)
    setAiTestResult(null)
    const granted = await permP
    if (!granted) {
      setAiTesting(false)
      setAiTestResult({ ok: false, message: `${AI_LABELS[aiProvider]} 접속 권한이 거부되었습니다 — 다시 눌러 브라우저의 권한 요청을 허용해 주세요` })
      return
    }
    const draftKey = String(aiKeyDraft || '').trim()
    let savedKey = ''
    try { savedKey = String((await platform.getSettings())[AI_KEY_SETTINGS[aiProvider]] || '').trim() } catch {}
    const res = await aiTest({ provider: aiProvider, apiKey: draftKey || savedKey || '', model: aiModelValue })
    setAiTesting(false)
    setAiTestResult(res || { ok: false, message: '응답 없음' })
  }

  const loadGeminiModels = async () => {
    const permP = platform.requestAiPermission('gemini')
    setAiModelList({ loading: true, error: null, models: [] })
    if (!(await permP)) {
      setAiModelList({ loading: false, error: 'Gemini 접속 권한이 거부되었습니다', models: [] })
      return
    }
    const res = await aiGeminiModels(await platform.getSettings(), aiKeyDraft)
    if (!res || res.error) {
      setAiModelList({ loading: false, error: (res && res.error) || '응답 없음', models: [] })
      return
    }
    setAiModelList({ loading: false, error: null, models: res.models || [] })
  }

  const aiModelOptions = aiProvider === 'gemini' && aiModelList && !aiModelList.loading && aiModelList.models.length
    ? aiModelList.models.map(m => ({ value: m.id, label: m.displayName !== m.id ? `${m.displayName} (${m.id})` : m.id }))
    : AI_MODELS[aiProvider].map(m => ({ value: m, label: m + (m === AI_DEFAULT_MODELS[aiProvider] ? ' (기본)' : '') }))
  if (!aiModelOptions.some(o => o.value === aiModelValue)) aiModelOptions.unshift({ value: aiModelValue, label: aiModelValue })

  return (
    <div className="mt-2 rounded-lg border border-[#E2E8F0] px-3 py-2.5" data-testid="ai-section">
      <div className="flex items-center justify-between gap-3">
        <span className="font-semibold text-[#1E293B]">🤖 AI 이미지 추출</span>
        <select
          className="rounded-md border border-[#E2E8F0] bg-white px-2 py-1 text-[12.5px] text-[#1E293B]"
          value={aiProvider}
          data-testid="ai-provider"
          onChange={e => { setAiProvider(e.target.value); setAiKeyDraft(''); setAiModelDraft(null); setAiTestResult(null); setAiModelList(null) }}
          title="캡처 이미지를 품목으로 추출할 AI 서비스를 고릅니다"
        >
          {Object.keys(AI_LABELS).map(p => (
            <option key={p} value={p}>{AI_LABELS[p]}{p === 'gemini' ? ' (기본)' : ''}</option>
          ))}
        </select>
      </div>
      <p className="mt-1 text-[11px] text-[#64748B]">
        캡처 이미지를 왼쪽 화면에 붙여넣으면(Ctrl+V) 이 AI가 화면의 품목·배송비를 추출해 표에 채웁니다. 체크(V) 여부와 관계없이 화면의 모든 상품을 추출합니다.
        <b> 붙여넣은 이미지는 선택한 AI 제공사로 전송됩니다.</b>
      </p>
      <div className="mt-2 flex items-center gap-2">
        <input
          type="password"
          className="min-w-0 flex-1 rounded-md border border-[#E2E8F0] bg-white px-2 py-1.5 text-[12.5px] text-[#1E293B]"
          placeholder={`${AI_LABELS[aiProvider]} API 키를 입력하세요`}
          value={aiKeyDraft}
          data-testid="ai-key"
          onChange={e => setAiKeyDraft(e.target.value)}
          autoComplete="off"
        />
        <span className={`shrink-0 rounded px-1.5 py-0.5 text-[11px] font-bold ${aiSaved[aiProvider] ? 'bg-[#DCFCE7] text-green-700' : 'bg-[#F1F5F9] text-[#94A3B8]'}`} data-testid="ai-key-state">
          {aiSaved[aiProvider] ? '저장됨' : '미저장'}
        </span>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <span className="shrink-0 text-[12.5px] text-[#1E293B]">모델</span>
        <select
          className="min-w-0 flex-1 rounded-md border border-[#E2E8F0] bg-white px-2 py-1 text-[12.5px] text-[#1E293B]"
          value={aiModelValue}
          data-testid="ai-model"
          onChange={e => setAiModelDraft(e.target.value)}
        >
          {aiModelOptions.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        {aiProvider === 'gemini' && (
          <button
            className="shrink-0 rounded-md border border-[#E2E8F0] bg-white px-2 py-1 text-[11.5px] font-semibold text-[#334155] hover:bg-[#F1F5F9]"
            onClick={loadGeminiModels}
            data-testid="ai-models"
            disabled={!!(aiModelList && aiModelList.loading)}
            title="Gemini API에서 제공되는 모든 모델을 불러와 목록에 표시합니다 (API 키 필요, 비용 없음)"
          >
            {aiModelList && aiModelList.loading ? '불러오는 중...' : '🔄 모델 목록'}
          </button>
        )}
        <button className="shrink-0 rounded-md bg-[#5B4DFB] px-3 py-1.5 text-[12.5px] font-bold text-white hover:bg-[#4C3DE6]" onClick={saveAiSettings} data-testid="ai-save">💾 저장</button>
        <button
          className="shrink-0 rounded-md border border-[#E2E8F0] bg-white px-3 py-1.5 text-[12.5px] font-bold text-[#334155] hover:bg-[#F1F5F9]"
          onClick={testAiConnection}
          data-testid="ai-test"
          disabled={aiTesting}
        >
          {aiTesting ? '확인 중...' : '🔗 연결 확인'}
        </button>
      </div>
      {aiProvider === 'gemini' && aiModelList && !aiModelList.loading && aiModelList.models.length > 0 && (
        <p className="mt-1 text-[11px] font-semibold text-emerald-600" data-testid="ai-models-result">
          ✅ Gemini 전체 모델 {aiModelList.models.length}개를 불러왔습니다 — 목록에서 선택 후 [💾 저장]을 눌러 주세요
        </p>
      )}
      {aiProvider === 'gemini' && aiModelList && aiModelList.error && (
        <p className="mt-1 text-[11px] font-semibold text-red-600" data-testid="ai-models-result">❌ 모델 목록 불러오기 실패: {aiModelList.error}</p>
      )}
      {aiTestResult && (
        <p className={`mt-1.5 text-[11.5px] font-semibold ${aiTestResult.ok ? 'text-emerald-600' : 'text-red-600'}`} data-testid="ai-test-result">
          {aiTestResult.ok ? '✅ ' : '❌ '}{aiTestResult.message || ''}
        </p>
      )}
      <p className="mt-1.5 text-[11px] text-[#94A3B8]">
        🔒 API 키는 이 브라우저에만 저장되며 선택한 AI 제공사로만 전송됩니다. [💾 저장]·[🔗 연결 확인]을 누르면 해당 제공사 주소에 대한 접속 권한을 브라우저가 한 번 묻습니다.
        연결 확인은 키와 모델 유효성만 검사합니다(추출 요청 없음 — 비용 없음).
      </p>
    </div>
  )
}

// 확장용 설정 — exe SettingsModal 중 브라우저에서 의미 있는 항목(+2단계: 규칙 업데이트·AI 이미지 추출).
export default function SettingsModal() {
  const setSettingsModal = useStore(s => s.setSettingsModal)
  const teacherName = useStore(s => s.teacherName)
  const setTeacherName = useStore(s => s.setTeacherName)
  const zoomSensitivity = useStore(s => s.zoomSensitivity)
  const setZoomSensitivity = useStore(s => s.setZoomSensitivity)
  const gridFontScale = useStore(s => s.gridFontScale)
  const setGridFontScale = useStore(s => s.setGridFontScale)
  const excelFileName = useStore(s => s.excelFileName)
  const forgetExcelFile = useStore(s => s.forgetExcelFile)
  const rules = useStore(s => s.rules)
  const toast = useStore(s => s.toast)
  const [name, setName] = useState(teacherName || '')
  const info = rulesInfo()

  const row = 'flex items-center justify-between gap-3 border-b border-[#F1F5F9] py-2.5'
  const input = 'rounded-md border border-[#E2E8F0] bg-white px-2 py-1 text-[12.5px] text-[#1E293B] focus:border-[#5B4DFB] focus:outline-none'

  return (
    // 뷰포트 맞춤: CSS zoom은 vh/vw·px 길이까지 배율만큼 키우므로(예전 max-h 92vh × zoom 1.4 = 129vh → 상하 잘림)
    // 크기 제한은 zoom 없는 바깥 상자(.modal-panel)가 맡고, 확대(zoom)는 헤더와 본문 내용에만 건다. 헤더 고정 + 본문 내부 스크롤.
    <div className="modal-overlay fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/40 backdrop-blur-sm">
      <div className="modal-panel w-[896px] rounded-2xl bg-white shadow-2xl" data-testid="settings-modal">
        <div className="flex shrink-0 items-center justify-between border-b border-[#E2E8F0] px-4 py-3" style={{ zoom: 1.4 }}>
          <h2 className="text-[15px] font-bold text-[#1E293B]">⚙ 설정</h2>
          <button className="rounded px-2 py-0.5 text-[13px] text-[#94A3B8] hover:bg-[#F1F5F9]" onClick={() => setSettingsModal(false)} data-testid="settings-close">✕</button>
        </div>
        <div className="modal-body" data-testid="settings-body">
        <div className="px-4 pb-4 pt-2 text-[12.5px] text-[#334155]" style={{ zoom: 1.4 }}>
          <RulesUpdateSection />
          <div className={row}>
            <div>
              <div className="font-semibold">교원 성함</div>
              <div className="text-[11px] text-[#94A3B8]">엑셀 기본 파일명({'{이름}'}-품목내역(통합)_MM월DD일.xls)과 행정실용 시트에 사용</div>
            </div>
            <div className="flex items-center gap-1">
              <input className={input} value={name} maxLength={30} onChange={e => setName(e.target.value)} placeholder="예: 홍길동" />
              <button
                className="rounded-md bg-[#EEEDFE] px-2.5 py-1 font-semibold text-[#5B4DFB] hover:bg-[#E0DCFD]"
                onClick={() => { setTeacherName(name); toast('성함을 저장했습니다', 'ok') }}
              >저장</button>
            </div>
          </div>
          <div className={row}>
            <div>
              <div className="font-semibold">저장 파일</div>
              <div className="text-[11px] text-[#94A3B8]">
                {supportsFileSystemAccess()
                  ? (excelFileName ? `[엑셀에 저장]은 "${excelFileName}"을 현재 표 내용으로 교체합니다` : '처음 저장할 때 위치를 고르면 다음부터 같은 파일에 교체 저장합니다')
                  : '이 브라우저는 파일 직접 저장을 지원하지 않아 다운로드 폴더에 저장합니다'}
              </div>
            </div>
            {excelFileName && (
              <button className="rounded-md border border-[#E2E8F0] px-2.5 py-1 font-semibold text-[#334155] hover:bg-[#F1F5F9]" onClick={forgetExcelFile}>연결 해제</button>
            )}
          </div>
          <div className={row}>
            <div>
              <div className="font-semibold">미리보기 휠 확대 민감도</div>
              <div className="text-[11px] text-[#94A3B8]">휠 한 칸당 확대/축소 비율(%)</div>
            </div>
            <input className={`${input} w-20 text-right`} type="number" step="0.1" min="0.5" max="10" value={zoomSensitivity} onChange={e => setZoomSensitivity(e.target.value)} />
          </div>
          <div className={row}>
            <div>
              <div className="font-semibold">표 글자 크기 배율</div>
              <div className="text-[11px] text-[#94A3B8]">1.0 ~ 3.0</div>
            </div>
            <input className={`${input} w-20 text-right`} type="number" step="0.05" min="1" max="3" value={gridFontScale} onChange={e => setGridFontScale(e.target.value)} />
          </div>
          <AiSection />
          <div className="py-2.5 text-[11px] leading-relaxed text-[#64748B]" data-testid="settings-footer">
            품의캡처 v{appVersion()} · 내장 쇼핑몰 규칙 {info.builtinCount}개{info.builtinVersion ? ` (규칙 세대 ${info.builtinVersion})` : ''} · 사용 가능 규칙 {rules.length}개<br />
            캡처·표·엑셀은 모두 이 PC의 브라우저 안에서만 처리되며 외부로 전송되지 않습니다. 예외: AI 이미지 추출을 쓰면 붙여넣은 이미지가 선택한 AI 제공사로, 규칙 업데이트 확인 시 규칙 JSON을 GitHub에서 받아옵니다(읽기 전용).
          </div>
        </div>
        </div>
      </div>
    </div>
  )
}

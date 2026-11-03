// AI 이미지 추출(v1.51.0) — 캡처 스크린샷(왼쪽 화면 Ctrl+V 붙여넣기)을 Gemini·Claude·ChatGPT로
// 품목 파싱한다. electron 의존이 없는 순수 모듈(admin-verify.js와 같은 방식)이라 node 테스트 가능.
// ① 체크(V) 여부와 무관하게 화면의 모든 상품 추출 ② 배송비 표시 시 배송비 행 추출
// ③ 단가는 "수량 1개당" 기준, 화면이 총액만 보여도 총액÷수량으로 환산해 달라고 프롬프트에서 요구

import { deriveSpec } from './spec.js'

export const AI_PROVIDERS = ['gemini', 'claude', 'openai']

export const AI_PROVIDER_DEFAULTS = {
  gemini: { label: 'Gemini', keySetting: 'aiApiKeyGemini', modelSetting: 'aiModelGemini', model: 'gemini-3.5-flash-lite' },
  claude: { label: 'Claude', keySetting: 'aiApiKeyClaude', modelSetting: 'aiModelClaude', model: 'claude-sonnet-4-5' },
  openai: { label: 'ChatGPT', keySetting: 'aiApiKeyOpenai', modelSetting: 'aiModelOpenai', model: 'gpt-4o' }
}

const GEMINI_ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models'
const CLAUDE_ENDPOINT = 'https://api.anthropic.com/v1'
const OPENAI_ENDPOINT = 'https://api.openai.com/v1'
const TIMEOUT_MS = 180000

export function aiPrompt() {
  return [
    '당신은 쇼핑몰 주문서/장바구니 스크린샷 이미지에서 품목 정보를 추출하는 전문가입니다.',
    '규칙:',
    '1. 체크(V) 여부와 관계없이 화면에 보이는 모든 상품을 추출합니다.',
    '2. 각 상품의 필드: name(상품명, 화면 표시 그대로), spec(규격 — 비워 두면 안 됨), option(옵션 문자열, 없으면 빈 문자열), qty(수량, 정수 — 화면에 없으면 1), unitPrice(수량 1개당 단가, 원 단위 정수).',
    '3. spec은 상품명·옵션·표의 다른 열에서 용량·중량·개수·매수·색상·사이즈 등 규격 정보를 찾아 쉼표로 나열해 반드시 채웁니다(예: "1.8kg, 100매", "1L", "검정, 0.5mm", "A4"). 화면 어디에도 규격 근거가 전혀 없는 경우에만 빈 문자열을 넣습니다.',
    '3. 화면에 "합계/총액"만 표시되면 unitPrice = 합계 ÷ 수량으로 계산합니다(소수점은 올림).',
    '4. 배송비가 화면에 표시되어 있으면 shipping에 amount(원 단위 정수)로 추출합니다. 여러 건이면 각각, label에 판매자·조건 등 표시 문구를 넣으세요. "무료"거나 표시가 없으면 빈 배열로 합니다(무료는 0을 넣지 않습니다).',
    '5. mallName은 화면에서 판단되는 쇼핑몰 이름(한글, 모르면 빈 문자열).',
    '6. 금액에는 쉼표나 "원"을 붙이지 말고 정수만 넣습니다. 쿠폰 할인가 등 최종 표시 가격을 기준으로 합니다.',
    '7. 응답은 아래 JSON 형식 그대로만 출력합니다(설명·코드펜스 금지):',
    '{"mallName":"","items":[{"name":"","spec":"","option":"","qty":1,"unitPrice":0}],"shipping":[{"amount":0,"label":""}]}'
  ].join('\n')
}

// 모델 응답에서 JSON 객체만 추출 — 코드펜스·앞뒤 설명 텍스트를 허용한다(관리자 모듈과 동일 방식)
export function parseAiJson(text) {
  let s = String(text || '').trim()
  s = s.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim()
  const a = s.indexOf('{')
  const b = s.lastIndexOf('}')
  if (a === -1 || b <= a) throw new Error('AI 응답에서 JSON을 찾지 못했습니다')
  let obj
  try {
    obj = JSON.parse(s.slice(a, b + 1))
  } catch (e) {
    throw new Error('AI 응답 JSON 파싱 실패: ' + String(e.message || e).slice(0, 120) + ' — 응답 일부: ' + s.slice(0, 120))
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw new Error('AI 응답이 객체가 아닙니다')
  return obj
}

function toInt(v) {
  const n = parseInt(String(v ?? '').replace(/[^\d-]/g, ''), 10)
  return Number.isFinite(n) ? n : 0
}

// AI 결과 → 추출 표 행(키는 renderer의 withKeys가 부여). 품목 단가는 10원 단위 올림(기존 규칙 엔진과 동일),
// 배송비는 표시값 그대로·단위 '식'. 이름 없는 상품과 0원 배송비(무료)는 행에서 제외.
export function rowsFromAiResult(res) {
  const items = Array.isArray(res && res.items) ? res.items : []
  const shipping = Array.isArray(res && res.shipping) ? res.shipping : []
  const rows = []
  for (const it of items) {
    const name = String((it && it.name) || '').trim()
    if (!name) continue
    const qty = Math.max(1, toInt(it && it.qty) || 1)
    const unitPrice = Math.max(0, toInt(it && it.unitPrice))
    const option = String((it && it.option) || '').trim()
    rows.push({
      name,
      spec: String((it && it.spec) || '').trim() || deriveSpec(name, option),
      unit: '개',
      qty,
      unitPrice,
      roundedPrice: Math.ceil(unitPrice / 10) * 10,
      isShipping: false,
      option
    })
  }
  for (const f of shipping) {
    const amount = Math.max(0, toInt(f && f.amount))
    if (!amount) continue
    const label = String((f && f.label) || '').trim()
    rows.push({
      name: label ? `배송비 (${label})` : '배송비',
      spec: '',
      unit: '식',
      qty: 1,
      unitPrice: amount,
      roundedPrice: amount,
      isShipping: true,
      option: ''
    })
  }
  return rows
}

// 저장된 settings에서 실행 설정을 고른다 — 키가 없으면 missing으로 보고 UI가 안내 메시지를 낸다
export function resolveAiConfig(settings) {
  const provider = AI_PROVIDERS.includes(settings && settings.aiProvider) ? settings.aiProvider : 'gemini'
  const def = AI_PROVIDER_DEFAULTS[provider]
  const apiKey = String((settings && settings[def.keySetting]) || '').trim()
  const model = String((settings && settings[def.modelSetting]) || '').trim() || def.model
  return { provider, apiKey, model, missing: !apiKey }
}

async function geminiExtract({ apiKey, model, mime, data, prompt }) {
  const body = {
    contents: [{
      role: 'user',
      parts: [{ inlineData: { mimeType: mime, data } }, { text: prompt }]
    }],
    generationConfig: Object.assign(
      { temperature: 0.2, responseMimeType: 'application/json', maxOutputTokens: 16384 },
      /2\.5/.test(model) ? { thinkingConfig: { thinkingBudget: 0 } } : {}
    )
  }
  return postJson(`${GEMINI_ENDPOINT}/${encodeURIComponent(model)}:generateContent`, {
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
    body: JSON.stringify(body)
  }, d => {
    const cand = d.candidates && d.candidates[0]
    const text = cand && cand.content && Array.isArray(cand.content.parts)
      ? cand.content.parts.map(p => p.text || '').join('')
      : ''
    if (!text) throw new Error(d.promptFeedback && d.promptFeedback.blockReason ? `AI 응답이 비어 있습니다 (차단 사유: ${d.promptFeedback.blockReason})` : 'AI 응답이 비어 있습니다')
    return text
  })
}

async function claudeExtract({ apiKey, model, mime, data, prompt }) {
  const body = {
    model,
    max_tokens: 8192,
    messages: [{
      role: 'user',
      content: [
        { type: 'image', source: { type: 'base64', media_type: mime, data } },
        { type: 'text', text: prompt + '\n\n응답은 JSON만 출력하세요.' }
      ]
    }]
  }
  return postJson(`${CLAUDE_ENDPOINT}/messages`, {
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01'
    },
    body: JSON.stringify(body)
  }, d => {
    const text = Array.isArray(d.content) ? d.content.filter(b => b.type === 'text').map(b => b.text || '').join('') : ''
    if (!text) throw new Error('AI 응답이 비어 있습니다')
    return text
  })
}

async function openaiExtract({ apiKey, model, mime, data, prompt }) {
  const body = {
    model,
    max_tokens: 8192,
    messages: [{
      role: 'user',
      content: [
        { type: 'text', text: prompt + '\n\n응답은 JSON만 출력하세요.' },
        { type: 'image_url', image_url: { url: `data:${mime};base64,${data}` } }
      ]
    }]
  }
  return postJson(`${OPENAI_ENDPOINT}/chat/completions`, {
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`
    },
    body: JSON.stringify(body)
  }, d => {
    const msg = d.choices && d.choices[0] && d.choices[0].message
    const text = (msg && msg.content) || ''
    if (!text) throw new Error('AI 응답이 비어 있습니다')
    return text
  })
}

async function postJson(url, opts, pickText) {
  let res
  try {
    res = await fetch(url, { ...opts, method: opts.method || 'POST', signal: AbortSignal.timeout(TIMEOUT_MS) })
  } catch (e) {
    throw new Error(`네트워크 오류: ${String(e.message || e)}`)
  }
  if (!res.ok) {
    const raw = await res.text().catch(() => '')
    let msg = ''
    try { msg = (JSON.parse(raw).error && JSON.parse(raw).error.message) || '' } catch {}
    if (!msg) msg = raw.slice(0, 160)
    const err = new Error(`AI API 오류 ${res.status}: ${msg}`)
    err.status = res.status
    throw err
  }
  const data = await res.json().catch(() => ({}))
  return pickText(data)
}

const EXTRACTORS = { gemini: geminiExtract, claude: claudeExtract, openai: openaiExtract }

// 429(쿼터)·5xx·네트워크 오류 재시도 — 모델은 사용자가 고른 것을 유지한다(자동 폴백 없음)
const RETRY_DELAYS_MS = [2000, 4000]

function isRetryableStatus(s) {
  return s === 429 || s === 500 || s === 503 || s === 504
}

// 이미지 1장 → 품목 JSON. 반환: { mallName, items, shipping } (행 매핑은 rowsFromAiResult)
export async function aiExtractImage({ provider, apiKey, model, imageBase64, mime }) {
  if (!AI_PROVIDERS.includes(provider)) throw new Error(`지원하지 않는 AI 제공사입니다: ${provider}`)
  if (!apiKey) throw new Error('API 키가 저장되어 있지 않습니다')
  const m = String(mime || 'image/png')
  if (!/^image\/(png|jpeg|jpg|gif|webp)$/i.test(m)) throw new Error(`지원하지 않는 이미지 형식입니다: ${m}`)
  const data = String(imageBase64 || '').replace(/^data:[^,]+,/, '')
  if (!data) throw new Error('이미지 데이터가 비어 있습니다')
  if (data.length > 20 * 1024 * 1024) throw new Error('이미지가 너무 큽니다 (20MB 초과)')
  const args = { apiKey, model, mime: m.toLowerCase() === 'image/jpg' ? 'image/jpeg' : m.toLowerCase(), data, prompt: aiPrompt() }
  let lastErr = null
  for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
    try {
      const text = await EXTRACTORS[provider](args)
      const obj = parseAiJson(text)
      return {
        mallName: String(obj.mallName || '').trim(),
        items: Array.isArray(obj.items) ? obj.items : [],
        shipping: Array.isArray(obj.shipping) ? obj.shipping : []
      }
    } catch (e) {
      lastErr = e
      const retryable = e.status ? isRetryableStatus(e.status) : /네트워크 오류/.test(String(e.message || ''))
      if (!retryable || attempt >= RETRY_DELAYS_MS.length) break
      await new Promise(r => setTimeout(r, RETRY_DELAYS_MS[attempt]))
    }
  }
  if (lastErr && lastErr.status && isRetryableStatus(lastErr.status)) {
    throw new Error('AI 서버가 현재 과부하 상태입니다(503/429) — 잠시 후 다시 시도하거나 다른 모델을 선택해 주세요')
  }
  throw lastErr || new Error('AI 추출에 실패했습니다')
}

// 연결 확인 — 키 + 선택 모델 유효성. 생성 호출 없이 메타 엔드포인트만 사용(비용 없음).
export async function aiTestConnection({ provider, apiKey, model }) {
  if (!AI_PROVIDERS.includes(provider)) return { ok: false, message: '지원하지 않는 제공사입니다' }
  const key = String(apiKey || '').trim()
  const m = String(model || '').trim()
  if (!key) return { ok: false, message: 'API 키가 비어 있습니다' }
  if (!m) return { ok: false, message: '모델이 선택되지 않았습니다' }
  try {
    if (provider === 'gemini') {
      const res = await fetch(`${GEMINI_ENDPOINT}/${encodeURIComponent(m)}`, {
        headers: { 'x-goog-api-key': key },
        signal: AbortSignal.timeout(20000)
      })
      return geminiTestResult(res, m)
    }
    if (provider === 'claude') {
      const res = await fetch(`${CLAUDE_ENDPOINT}/models/${encodeURIComponent(m)}`, {
        headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' },
        signal: AbortSignal.timeout(20000)
      })
      return claudeOpenaiTestResult(res, m, 'Claude')
    }
    const res = await fetch(`${OPENAI_ENDPOINT}/models/${encodeURIComponent(m)}`, {
      headers: { 'Authorization': `Bearer ${key}` },
      signal: AbortSignal.timeout(20000)
    })
    return claudeOpenaiTestResult(res, m, 'ChatGPT')
  } catch (e) {
    return { ok: false, message: '네트워크 오류: ' + String(e.message || e) }
  }
}

// Gemini 전체 모델 목록(v1.51.3) — v1beta/models를 페이지네이션으로 끝까지 읽어
// generateContent를 지원하는 모델만 {id, displayName}으로 돌려준다(설정의 [모델 목록] 버튼용).
export async function geminiListModels(apiKey) {
  const key = String(apiKey || '').trim()
  if (!key) throw new Error('API 키가 필요합니다 — 먼저 키를 입력·저장해 주세요')
  const models = []
  let pageToken = ''
  do {
    const url = `${GEMINI_ENDPOINT}?pageSize=200${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`
    let res
    try {
      res = await fetch(url, { headers: { 'x-goog-api-key': key }, signal: AbortSignal.timeout(20000) })
    } catch (e) {
      throw new Error(`네트워크 오류: ${String(e.message || e)}`)
    }
    if (!res.ok) {
      const raw = await res.text().catch(() => '')
      let msg = ''
      try { msg = JSON.parse(raw).error.message || '' } catch {}
      if (!msg) msg = raw.slice(0, 160)
      const err = new Error(`모델 목록 조회 실패 ${res.status}: ${msg}`)
      err.status = res.status
      throw err
    }
    const data = await res.json().catch(() => ({}))
    for (const m of (data.models || [])) {
      if (!(m.supportedGenerationMethods || []).includes('generateContent')) continue
      const id = String(m.name || '').replace(/^models\//, '')
      if (id) models.push({ id, displayName: String(m.displayName || id) })
    }
    pageToken = data.nextPageToken || ''
  } while (pageToken)
  models.sort((a, b) => a.id.localeCompare(b.id))
  return models
}

async function geminiTestResult(res, model) {
  const body = await res.json().catch(() => ({}))
  if (res.ok) return { ok: true, message: `연결 성공 — ${body.displayName || model}` }
  const msg = (body && body.error && body.error.message) || `HTTP ${res.status}`
  if (res.status === 400 && /API key not valid/i.test(msg)) return { ok: false, message: 'API 키가 올바르지 않습니다' }
  if (res.status === 403) return { ok: false, message: '접근이 거부되었습니다(키 권한·지역 제한) — ' + msg.slice(0, 120) }
  if (res.status === 404) return { ok: false, message: `모델(${model})을 이 키에서 찾을 수 없습니다 — 다른 모델을 선택해 보세요` }
  if (res.status === 429) return { ok: true, message: '키는 유효합니다(현재 요청 한도 초과)' }
  return { ok: false, message: msg.slice(0, 160) }
}

async function claudeOpenaiTestResult(res, model, label) {
  const body = await res.json().catch(() => ({}))
  if (res.ok) return { ok: true, message: `연결 성공 — ${body.display_name || body.id || model}` }
  const msg = (body && body.error && body.error.message) || `HTTP ${res.status}`
  if (res.status === 401) return { ok: false, message: `${label} API 키가 올바르지 않습니다` }
  if (res.status === 404) return { ok: false, message: `모델(${model})을 찾을 수 없습니다 — 다른 모델을 선택해 보세요` }
  if (res.status === 429) return { ok: true, message: '키는 유효합니다(현재 요청 한도 초과)' }
  return { ok: false, message: msg.slice(0, 160) }
}

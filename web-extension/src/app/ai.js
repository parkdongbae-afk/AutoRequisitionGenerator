// AI 이미지 추출(2단계) — 원본 app/src/main/lib/ai-extract.js(순수 모듈)를 수정 없이 앱 페이지에서 직접 호출한다.
// exe는 main 프로세스(net)에서 불렀지만 확장은 앱 페이지의 fetch로 부른다(호스트 권한은 optional_host_permissions).
import { aiExtractImage, aiTestConnection, geminiListModels, resolveAiConfig, AI_PROVIDER_DEFAULTS } from '../engine/index.js'

// Anthropic API는 브라우저 출처(Origin 헤더)가 붙은 요청에 이 헤더를 요구한다(문서화된 직접 브라우저 접근 동의 헤더).
// ai-extract.js를 고치지 않기 위해 api.anthropic.com 요청에만 헤더를 덧붙이는 fetch 래퍼를 한 번 설치한다.
const ANTHROPIC = 'https://api.anthropic.com/'
if (typeof globalThis.fetch === 'function' && !globalThis.__pumuiFetchWrapped) {
  const base = globalThis.fetch.bind(globalThis)
  globalThis.fetch = function pumuiFetch(input, init) {
    const url = typeof input === 'string' ? input : (input && input.url) || String(input || '')
    if (url.startsWith(ANTHROPIC)) {
      const headers = new Headers((init && init.headers) || (input && typeof input !== 'string' && input.headers) || undefined)
      headers.set('anthropic-dangerous-direct-browser-access', 'true')
      init = { ...(init || {}), headers }
    }
    return base(input, init)
  }
  globalThis.__pumuiFetchWrapped = true
}

export const AI_LABELS = { gemini: 'Gemini', claude: 'Claude', openai: 'ChatGPT' }
export { AI_PROVIDER_DEFAULTS, resolveAiConfig }

// exe main aiExtractFromSettings와 같은 문구·흐름
export async function aiExtractFromSettings(settings, { dataBase64, mime }) {
  const cfg = resolveAiConfig(settings || {})
  if (cfg.missing) {
    return { error: 'AI API 키가 저장되어 있지 않습니다.\n\n[⚙ 설정] → "🤖 AI 이미지 추출"에서 사용할 제공사의 API 키를 저장한 뒤 다시 시도해 주세요.' }
  }
  try {
    return await aiExtractImage({ provider: cfg.provider, apiKey: cfg.apiKey, model: cfg.model, imageBase64: dataBase64, mime })
  } catch (e) {
    return { error: String((e && e.message) || e) }
  }
}

export function aiTest(opts) { return aiTestConnection(opts || {}) }

// exe IPC 'ai-gemini-models' — 화면 입력 키 우선, 없으면 저장된 키
export async function aiGeminiModels(settings, draftKey) {
  const key = String(draftKey || '').trim() || resolveAiConfig({ ...(settings || {}), aiProvider: 'gemini' }).apiKey
  if (!key) return { error: 'API 키가 없습니다 — 먼저 키를 입력·저장해 주세요' }
  try {
    return { ok: true, models: await geminiListModels(key) }
  } catch (e) {
    return { error: String((e && e.message) || e) }
  }
}

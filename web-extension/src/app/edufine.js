// K-에듀파인 품의등록 연동 — 앱 페이지(확장 페이지)에서 에듀파인 탭을 찾아 주입 함수(shared/edufine-inject.js)를 실행한다.
// 권한: 17개 시도교육청 K-에듀파인 주소는 optional_host_permissions — [에듀파인 입력]을 처음 누를 때만 요청한다.
// 'tabs' 권한은 쓰지 않는다(호스트 권한이 있으면 tabs.query의 url 필터가 그 사이트 탭을 돌려준다).
import { edufineAgent } from '../shared/edufine-inject.js'
import { downloadBytes, appVersion } from './platform.js'

const ext = globalThis.chrome ?? globalThis.whale ?? globalThis.browser

// 시도교육청 도메인 코드(klef.<코드>.go.kr) — 부산(pen) 외에는 같은 화면 구조라고 가정한다(미검증)
export const EDUFINE_REGIONS = ['sen', 'pen', 'dge', 'ice', 'gen', 'dje', 'use', 'sje', 'goe', 'gwe', 'cbe', 'cne', 'jbe', 'jne', 'gbe', 'gne', 'jje']
export const EDUFINE_ORIGINS = EDUFINE_REGIONS.map(r => `https://klef.${r}.go.kr/*`)

export const NO_SCREEN_MESSAGE =
  'K-에듀파인 품의등록 창이 열려 있지 않습니다.\n\n에듀파인에 로그인한 뒤 [품의등록] 화면을 열어 주세요.\n화면을 연 다음 [에듀파인 입력]을 다시 누르면 됩니다.'

// 사용자 제스처(클릭) 안에서 await 전에 호출해야 권한 창이 뜬다. 이미 허용돼 있으면 창 없이 true.
export function requestEdufinePermission() {
  if (!(ext && ext.permissions && ext.permissions.request)) return Promise.resolve(false)
  try {
    return Promise.resolve(ext.permissions.request({ origins: EDUFINE_ORIGINS })).then(v => !!v, () => false)
  } catch {
    return Promise.resolve(false)
  }
}

async function edufineTabs() {
  let tabs = []
  try { tabs = await ext.tabs.query({ url: EDUFINE_ORIGINS }) } catch { tabs = [] }
  // 방금까지 보던 탭 먼저
  return tabs.sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0))
}

// frameId를 주면 그 프레임 하나에서만 실행한다. 에듀파인은 같은 화면 객체(nexacro)를 함께 쓰는 내부 프레임이 있어서,
// 모든 프레임에서 입력을 실행하면 같은 표에 두 번 들어간다 — 찾기(probe)·진단만 모든 프레임, 입력은 한 프레임.
async function runIn(tabId, cmd, payload, frameId) {
  const run = (target) => ext.scripting.executeScript({ target, world: 'MAIN', func: edufineAgent, args: [cmd, payload || null] })
  let res
  try {
    res = await run(frameId != null ? { tabId, frameIds: [frameId] } : { tabId, allFrames: true })
  } catch {
    if (frameId != null) return { error: '에듀파인 화면이 바뀌었습니다 — 다시 눌러 주세요', frames: [] }
    try { res = await run({ tabId }) } catch (e) { return { error: String((e && e.message) || e), frames: [] } }
  }
  return { frames: (res || []).filter(r => r && r.result).map(r => ({ ...r.result, frameId: r.frameId })) }
}

const scoreFound = (f) => (f.itemGrid ? 4 : 0) + (f.title ? 2 : 0) + (f.overview ? 2 : 0) + (f.budgetButton || f.budgetGrid ? 1 : 0)

/**
 * 열린 에듀파인 탭 중 품의등록 화면이 있는 곳을 찾는다(아무것도 바꾸지 않음).
 * @param need 'items' | 'overview'
 * @returns {{status:'ok', tabId, windowId, found} | {status:'no-tab'} | {status:'no-screen', tabId, windowId, menuText}}
 */
export async function locateEdufine(need) {
  const tabs = await edufineTabs()
  if (!tabs.length) return { status: 'no-tab' }
  let fallback = null
  for (const tab of tabs) {
    const { frames } = await runIn(tab.id, 'probe')
    // 점수가 같으면 맨 위 프레임 우선(입력칸 글자·위치를 직접 볼 수 있는 쪽)
    const bestFrame = [...frames].sort((a, b) => (scoreFound(b.found) - scoreFound(a.found)) || ((b.top ? 1 : 0) - (a.top ? 1 : 0)))[0]
    if (!bestFrame) continue
    const best = bestFrame.found
    const ready = need === 'items' ? best.itemGrid : (best.title || best.overview)
    if (ready) return { status: 'ok', tabId: tab.id, windowId: tab.windowId, frameId: bestFrame.frameId, found: best, frameworks: frames.map(f => f.framework) }
    if (!fallback) fallback = { status: 'no-screen', tabId: tab.id, windowId: tab.windowId, menuText: frames.some(f => f.found.menuText) }
  }
  return fallback || { status: 'no-screen', tabId: tabs[0].id, windowId: tabs[0].windowId, menuText: false }
}

async function act(loc, cmd, payload) {
  const { frames, error } = await runIn(loc.tabId, cmd, payload, loc.frameId)
  if (error) return { steps: [{ key: cmd, ok: false, msg: `에듀파인 화면에 접근하지 못했습니다: ${error}` }] }
  // 실제로 무언가 한 프레임의 결과만 모은다(같은 항목은 성공한 쪽 우선)
  const byKey = new Map()
  for (const f of frames) {
    for (const s of f.steps || []) {
      const prev = byKey.get(s.key)
      if (!prev || (!prev.ok && s.ok)) byKey.set(s.key, s)
    }
  }
  return { steps: [...byKey.values()] }
}

export const fillItems = (loc, rows) => act(loc, 'items', { rows })
export const fillOverview = (loc, payload) => act(loc, 'overview', payload)

export async function focusEdufine({ tabId, windowId }) {
  try { await ext.tabs.update(tabId, { active: true }) } catch {}
  try { if (windowId != null) await ext.windows.update(windowId, { focused: true }) } catch {}
}

/**
 * 화면 구조 진단 파일 저장 — 자동 입력이 화면을 알아보지 못할 때 개발자에게 보낼 자료.
 * 입력칸에 들어 있는 값·품목 내용은 담지 않고 입력칸·표 머리글·버튼의 이름과 위치만 담는다.
 */
export async function saveDiagnosis() {
  const tabs = await edufineTabs()
  if (!tabs.length) return { status: 'no-tab' }
  const report = { app: `품의캡처 v${appVersion()}`, createdAt: new Date().toISOString(), tabs: [] }
  for (const tab of tabs.slice(0, 3)) {
    const { frames, error } = await runIn(tab.id, 'diagnose')
    report.tabs.push({ error: error || undefined, frames: frames.map(f => ({ href: f.href, top: f.top, framework: f.framework, found: f.found, diag: f.diag })) })
  }
  const d = new Date()
  const p = (n) => String(n).padStart(2, '0')
  const fileName = `에듀파인_화면진단_${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}.json`
  downloadBytes(new TextEncoder().encode(JSON.stringify(report, null, 1)), fileName, 'application/json')
  return { status: 'ok', fileName }
}

export function summarize(steps) {
  return steps.map(s => `${s.ok ? '✅' : '⚠️'} ${s.msg}`).join('\n')
}

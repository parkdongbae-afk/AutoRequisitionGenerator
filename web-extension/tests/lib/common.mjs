import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

export const TESTS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
export const ROOT = path.resolve(TESTS, '..')
export const REPO = path.resolve(ROOT, '..')
export const BUILD = path.join(ROOT, 'build')

// 샘플 캡처 루트: worktree면 원본 저장소 루트(…/.claude/worktrees/<name> → 3단계 위), 아니면 저장소 루트.
// SAMPLES_ROOT 환경 변수로 지정 가능. 샘플 폴더는 읽기만 한다.
export function samplesRoot() {
  if (process.env.SAMPLES_ROOT) return process.env.SAMPLES_ROOT
  const parts = REPO.split(path.sep)
  const i = parts.lastIndexOf('.claude')
  if (i > 0 && parts[i + 1] === 'worktrees') return parts.slice(0, i).join(path.sep)
  return REPO
}

export const SAMPLE_DIRS = ['shoping_cart', 'test_OK', 'Check', '장바구니_html']

export function listSamples() {
  const root = samplesRoot()
  const out = []
  const walk = (dir) => {
    let ents = []
    try { ents = fs.readdirSync(dir, { withFileTypes: true }) } catch { return }
    for (const e of ents) {
      const p = path.join(dir, e.name)
      if (e.isDirectory()) {
        if (/_files$/i.test(e.name)) continue
        walk(p)
      } else if (/\.(mhtml?|html?)$/i.test(e.name)) out.push(p)
    }
  }
  for (const d of SAMPLE_DIRS) walk(path.join(root, d))
  // 저장소에 커밋된 디코딩 샘플도 포함
  const extra = path.join(REPO, 'app', 'analysis', 'decoded-testok', 'coupang-testok.html')
  if (fs.existsSync(extra)) out.push(extra)
  return out.sort()
}

// 사이드카(.url.txt) 또는 Chrome '다른 이름으로 저장' 주석(saved from url=)에서 원본 URL을 구한다.
export function sourceUrlOf(file) {
  try {
    const side = file.replace(/\.(mhtml|html|htm)$/i, '') + '.url.txt'
    if (fs.existsSync(side)) return fs.readFileSync(side, 'utf-8').trim()
  } catch {}
  if (/\.html?$/i.test(file)) {
    const head = fs.readFileSync(file).subarray(0, 600).toString('latin1')
    const m = /saved from url=\(\d+\)(\S+?)\s*-->/i.exec(head)
    if (m) return m[1]
  }
  return null
}

export async function buildRefEngine() {
  const out = path.join(BUILD, 'engine.node-ref.cjs')
  await build({
    entryPoints: [path.join(TESTS, 'lib', 'ref-entry.js')],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    outfile: out,
    logLevel: 'error',
    nodePaths: [path.join(ROOT, 'node_modules')],
    alias: { electron: path.join(TESTS, 'lib', 'electron-stub.cjs') }
  })
  return out
}

export function ensureBrowserEngine() {
  const f = path.join(BUILD, 'engine.browser.mjs')
  if (!fs.existsSync(f) || process.env.REBUILD === '1') {
    const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'build.mjs'), '--engine-only'], { stdio: 'inherit' })
    if (r.status !== 0) throw new Error('engine build failed')
  }
  return f
}

export function runNode(script, args, input) {
  const r = spawnSync(process.execPath, ['--max-old-space-size=8192', script, ...args], {
    input: input ? JSON.stringify(input) : undefined,
    maxBuffer: 1024 * 1024 * 512,
    encoding: 'utf-8'
  })
  if (r.status !== 0) throw new Error(`${path.basename(script)} failed:\n${r.stderr}`)
  return JSON.parse(r.stdout)
}

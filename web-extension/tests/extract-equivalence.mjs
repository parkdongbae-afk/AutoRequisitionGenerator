// 추출 동등성 테스트 — 기존 엔진(app/src/main/lib 직접 호출, Node) vs 확장 브라우저 번들(build/engine.browser.mjs)
// 전 샘플 캡처에 대해 loadDocument 요약(행 전체 필드·배송비·경고 플래그)·미리보기 HTML 해시를 비교하고,
// --sweep(기본 켜짐)이면 모든 내장 규칙을 모든 샘플에 강제 재적용(reextract)한 결과까지 행 단위로 비교한다.
// usage: node tests/extract-equivalence.mjs [--no-sweep]
import fs from 'node:fs'
import path from 'node:path'
import { listSamples, sourceUrlOf, buildRefEngine, ensureBrowserEngine, runNode, TESTS, BUILD, samplesRoot } from './lib/common.mjs'

const sweep = !process.argv.includes('--no-sweep')
const samples = listSamples().map(file => ({ file, sourceUrl: sourceUrlOf(file) }))
if (!samples.length) {
  console.error(`샘플이 없습니다 (SAMPLES_ROOT=${samplesRoot()})`)
  process.exit(2)
}
const refFile = await buildRefEngine()
const webFile = ensureBrowserEngine()
const runner = path.join(TESTS, 'lib', 'run-extract.mjs')

const t0 = Date.now()
const ref = runNode(runner, ['ref', refFile], { samples, sweep })
const t1 = Date.now()
const web = runNode(runner, ['web', webFile], { samples, sweep })
const t2 = Date.now()

const rel = (f) => path.relative(samplesRoot(), f)
let pass = 0, fail = 0, sweepCmp = 0, sweepFail = 0, rowsCompared = 0, withRows = 0
const failures = []
const table = []
for (let i = 0; i < samples.length; i++) {
  const a = ref[i], b = web[i]
  const diffs = []
  if (a.error || b.error) {
    if (String(a.error || '').split('\n')[0] !== String(b.error || '').split('\n')[0]) diffs.push(`error: ref=${a.error} web=${b.error}`)
  } else {
    for (const k of Object.keys(a.summary)) {
      if (k === 'rows') continue
      if (JSON.stringify(a.summary[k]) !== JSON.stringify(b.summary[k])) diffs.push(`${k}: ref=${JSON.stringify(a.summary[k])} web=${JSON.stringify(b.summary[k])}`)
    }
    const ra = a.summary.rows || [], rb = b.summary.rows || []
    if (ra.length !== rb.length) diffs.push(`rows.length ref=${ra.length} web=${rb.length}`)
    for (let j = 0; j < Math.max(ra.length, rb.length); j++) {
      rowsCompared++
      if (JSON.stringify(ra[j]) !== JSON.stringify(rb[j])) diffs.push(`row[${j}] ref=${JSON.stringify(ra[j])} web=${JSON.stringify(rb[j])}`)
    }
    if (ra.length) withRows++
    if (a.previewHash !== b.previewHash) diffs.push(`previewHtml hash ref=${a.previewHash} web=${b.previewHash}`)
    if (a.rawHash !== b.rawHash) diffs.push(`rawHtml(decoded) hash ref=${a.rawHash} web=${b.rawHash}`)
    if (a.partCount !== b.partCount) diffs.push(`parts ref=${a.partCount} web=${b.partCount}`)
    if (sweep) {
      for (const rid of Object.keys(a.sweep || {})) {
        sweepCmp++
        if (JSON.stringify(a.sweep[rid]) !== JSON.stringify((b.sweep || {})[rid])) {
          sweepFail++
          diffs.push(`sweep[${rid}] differs`)
        }
      }
    }
  }
  table.push({
    sample: rel(a.file),
    rule: a.summary ? a.summary.ruleId || '-' : 'ERR',
    rows: a.summary ? (a.summary.rows || []).length : 0,
    ok: diffs.length === 0
  })
  if (diffs.length) { fail++; failures.push({ sample: rel(a.file), diffs: diffs.slice(0, 8) }) } else pass++
}

for (const r of table) console.log(`${r.ok ? 'OK  ' : 'FAIL'} | ${String(r.rule).padEnd(18)} | rows ${String(r.rows).padStart(3)} | ${r.sample}`)
console.log('')
console.log(`샘플 ${samples.length}개: 일치 ${pass} / 불일치 ${fail} (자동 매칭으로 행이 나온 샘플 ${withRows}개, 비교 행 ${rowsCompared}개)`)
if (sweep) console.log(`규칙 강제 적용 sweep: ${sweepCmp}건 비교, 불일치 ${sweepFail}건`)
console.log(`소요: ref ${((t1 - t0) / 1000).toFixed(1)}s, web ${((t2 - t1) / 1000).toFixed(1)}s`)
const report = { at: new Date().toISOString(), samples: samples.length, pass, fail, withRows, rowsCompared, sweepCmp, sweepFail, failures, table }
fs.writeFileSync(path.join(BUILD, 'extract-equivalence.json'), JSON.stringify(report, null, 2))
if (failures.length) {
  console.log('\n불일치 상세:')
  for (const f of failures) console.log(`- ${f.sample}\n    ${f.diffs.join('\n    ')}`)
}
process.exitCode = fail ? 1 : 0

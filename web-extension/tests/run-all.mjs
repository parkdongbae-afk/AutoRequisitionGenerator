// 전체 검증 실행: 추출 동등성 → 엑셀 호환 → 2단계 단위 → 브라우저 스모크. 하나라도 실패하면 종료 코드 1.
// 인자는 각 테스트에 그대로 전달하지 않는다. 개별 옵션은 npm run test:extract -- --no-sweep 처럼 따로 실행.
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const TESTS = path.dirname(fileURLToPath(import.meta.url))
const quick = process.argv.includes('--quick') // 규칙×샘플 교차 스윕 생략
const steps = [
  ['추출 동등성', 'extract-equivalence.mjs', quick ? ['--no-sweep'] : []],
  ['엑셀 호환', 'excel-compat.mjs', []],
  ['2단계 단위(AI·사업관리카드·규칙 업데이트)', 'phase2-units.mjs', []],
  ['브라우저 스모크', 'smoke-browser.mjs', []],
  ['에듀파인 입력(모의 화면)', 'edufine-smoke.mjs', ['--no-build']]
]
const summary = []
for (const [name, file, args] of steps) {
  console.log(`\n===== ${name} (${file}) =====`)
  const r = spawnSync(process.execPath, ['--max-old-space-size=8192', path.join(TESTS, file), ...args], { stdio: 'inherit' })
  summary.push([name, r.status === 0])
}
console.log('\n===== 요약 =====')
for (const [name, ok] of summary) console.log(`${ok ? 'OK  ' : 'FAIL'} | ${name}`)
process.exit(summary.every(s => s[1]) ? 0 : 1)

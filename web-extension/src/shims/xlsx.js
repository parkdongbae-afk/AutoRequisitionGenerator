// excel.js는 `import XLSX from 'xlsx'`(CJS 기본 내보내기)를 쓴다. 브라우저 ESM 빌드(xlsx.mjs)는 default가
// 없으므로 네임스페이스를 default로 내보내고, CJS 빌드와 동일하게 코드페이지 테이블(cpexcel)과
// 메모리 fs를 연결한다(XLSX.readFile/writeFile이 가상 경로로 동작).
import * as XLSX from 'xlsx/xlsx.mjs'
import * as cptable from 'xlsx/dist/cpexcel.full.mjs'
import memfs from './fs.js'

XLSX.set_cptable(cptable)
XLSX.set_fs(memfs)

export * from 'xlsx/xlsx.mjs'
export default XLSX

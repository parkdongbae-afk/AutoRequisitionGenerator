// 기존 엔진(rules.js)용 electron 스텁 — 사용자 규칙 폴더는 존재하지 않는 임시 경로(=내장 규칙만)
const path = require('node:path')
const os = require('node:os')
const dir = path.join(os.tmpdir(), 'pumui-ref-userdata-' + process.pid)
module.exports = { app: { getPath: () => dir, isPackaged: false } }

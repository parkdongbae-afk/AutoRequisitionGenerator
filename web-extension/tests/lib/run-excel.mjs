// usage: node run-excel.mjs <ref|web> <engineFile>  (stdin: {jobs:[{op:'build', out, rows, teacherName, appVersion} | {op:'parse', file} | {op:'extract', file, sourceUrl}]})
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'

const [mode, engineFile] = process.argv.slice(2)
const input = JSON.parse(fs.readFileSync(0, 'utf-8'))
let E
if (mode === 'web') {
  delete globalThis.Buffer
  E = await import(pathToFileURL(engineFile).href)
} else {
  E = createRequire(import.meta.url)(engineFile)
}

const out = []
for (const job of input.jobs) {
  try {
    if (job.op === 'build') {
      if (mode === 'web') {
        const res = E.buildExcel(job.rows, { teacherName: job.teacherName, appVersion: job.appVersion, fileName: path.basename(job.out) })
        fs.writeFileSync(job.out, res.bytes)
        out.push({ appended: res.appended, totalRows: res.totalRows, sheetName: res.sheetName, admin: res.admin })
      } else {
        // exe IPC 'save-excel-as'와 같은 순서(새 통합문서 → appendRows → writeAdminSheet)
        if (fs.existsSync(job.out)) fs.unlinkSync(job.out)
        E.createNewWorkbook(job.out)
        const res = E.appendRows(job.out, job.rows, { backup: false })
        const admin = E.writeAdminSheet(job.out, { rows: job.rows, teacherName: job.teacherName, appVersion: job.appVersion })
        out.push({ ...res, admin })
      }
    } else if (job.op === 'parse') {
      const res = mode === 'web'
        ? E.parseExcel(new Uint8Array(fs.readFileSync(job.file)), path.basename(job.file))
        : E.loadExcelFull(job.file)
      out.push({ picked: res.picked, sheets: res.sheets.map(s => ({ name: s.name, rows: s.rows, merges: s.merges })) })
    } else if (job.op === 'extract') {
      const sum = mode === 'web'
        ? E.loadCapture({ fileName: path.basename(job.file), bytes: new Uint8Array(fs.readFileSync(job.file)), sourceUrl: job.sourceUrl })
        : E.loadDocument(job.file, { sourceUrl: job.sourceUrl })
      out.push({ mallName: sum.mallName, rows: sum.rows })
    }
  } catch (e) {
    out.push({ error: String((e && e.stack) || e) })
  }
}
process.stdout.write(JSON.stringify(out))

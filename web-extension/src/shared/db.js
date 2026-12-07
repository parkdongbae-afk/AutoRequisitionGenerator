// 서비스워커와 앱 페이지가 함께 쓰는 IndexedDB 래퍼(번들 없이 ES 모듈 그대로 사용).
// 데이터는 PC(브라우저 프로필) 안에만 저장된다 — 외부 전송 없음.
//  captures : 확장이 캡처한 원본 {id, fileName, sourceUrl, kind:'html'|'mhtml', data:string|Blob, createdAt, status:'new'|'open'}
//  docs     : 앱 화면에 열린 문서(편집된 행 포함) — 탭을 닫았다 열어도 복원
//  kv       : 엑셀 파일 핸들(FileSystemFileHandle) 등
const DB_NAME = 'pumui-capture'
const DB_VERSION = 1

let dbPromise = null

export function openDb() {
  if (dbPromise) return dbPromise
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains('captures')) db.createObjectStore('captures', { keyPath: 'id' })
      if (!db.objectStoreNames.contains('docs')) db.createObjectStore('docs', { keyPath: 'id' })
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv')
    }
    req.onsuccess = () => {
      const db = req.result
      db.onversionchange = () => { try { db.close() } catch (e) {} dbPromise = null }
      resolve(db)
    }
    req.onerror = () => { dbPromise = null; reject(req.error) }
  })
  return dbPromise
}

function tx(store, mode, fn) {
  return openDb().then(db => new Promise((resolve, reject) => {
    const t = db.transaction(store, mode)
    const s = t.objectStore(store)
    let result
    const r = fn(s)
    if (r && 'onsuccess' in r) r.onsuccess = () => { result = r.result }
    t.oncomplete = () => resolve(result)
    t.onerror = () => reject(t.error)
    t.onabort = () => reject(t.error)
  }))
}

// 8자 소문자 id(docstore 문서 id 규칙과 동일)
export function newId() {
  return crypto.randomUUID().replace(/-/g, '').slice(0, 8).toLowerCase()
}

export const putCapture = (rec) => tx('captures', 'readwrite', s => s.put(rec))
export const getCapture = (id) => tx('captures', 'readonly', s => s.get(id))
export const deleteCapture = (id) => tx('captures', 'readwrite', s => s.delete(id))
export const listCaptures = () => tx('captures', 'readonly', s => s.getAll())

// 'new' 상태 캡처를 원자적으로 가져간다(앱 탭이 여러 개 열려 있어도 한 탭만 적재)
export function claimCapture(id) {
  return openDb().then(db => new Promise((resolve, reject) => {
    const t = db.transaction('captures', 'readwrite')
    const s = t.objectStore('captures')
    let claimed = null
    const g = s.get(id)
    g.onsuccess = () => {
      const rec = g.result
      if (rec && rec.status === 'new') {
        rec.status = 'open'
        s.put(rec)
        claimed = rec
      }
    }
    t.oncomplete = () => resolve(claimed)
    t.onerror = () => reject(t.error)
  }))
}

export async function markCapture(id, status) {
  const rec = await getCapture(id)
  if (!rec) return null
  rec.status = status
  await putCapture(rec)
  return rec
}

export const putDoc = (rec) => tx('docs', 'readwrite', s => s.put(rec))
export const deleteDoc = (id) => tx('docs', 'readwrite', s => s.delete(id))
export const listDocs = () => tx('docs', 'readonly', s => s.getAll())
export const clearDocs = () => tx('docs', 'readwrite', s => s.clear())

export const kvGet = (k) => tx('kv', 'readonly', s => s.get(k))
export const kvSet = (k, v) => tx('kv', 'readwrite', s => s.put(v, k))
export const kvDel = (k) => tx('kv', 'readwrite', s => s.delete(k))

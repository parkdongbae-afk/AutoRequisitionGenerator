// node:crypto 대체 — docstore.loadDocument는 crypto.randomUUID().slice(0, 8)로 문서 id를 만든다.
// 확장은 IndexedDB에 저장한 캡처 id를 문서 id로 재사용해야(새로고침 후 복원 시 이미지 URL·행의 docId 일치)
// 하므로, 다음 1회 호출에 쓸 id를 미리 지정할 수 있게 한다.
let queued = null

export function setNextUUID(id) {
  queued = id ? String(id) : null
}

export function randomUUID() {
  if (queued) {
    const v = queued
    queued = null
    // slice(0, 8)·toLowerCase() 후에도 그대로 남도록 8자 소문자 id를 앞에 둔다
    return (v + '-0000-4000-8000-000000000000').toLowerCase()
  }
  return globalThis.crypto.randomUUID()
}

export default { randomUUID, setNextUUID }

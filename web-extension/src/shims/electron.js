// electron 대체 — rules.js는 app.getPath('userData')/rules 의 사용자 규칙을 읽는다.
// 브라우저에서는 메모리 fs의 '/userData'를 가리킨다(2단계: 깃허브 규칙 업데이트 결과를
// '/userData/rules/<id>.json'에 써 넣으면 rules.js가 builtin 자리에서 교체 — 우선순위 유지).
export const USER_DATA = '/userData'
export const app = {
  getPath: () => USER_DATA,
  isPackaged: false
}
export default { app }

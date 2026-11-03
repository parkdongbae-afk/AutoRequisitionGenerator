// v1.51.0 AI 이미지 추출 합성 테스트 — 응답 JSON 파싱·행 매핑(10원 올림·배송비·무료 제외)·설정 해석 검증
const { parseAiJson, rowsFromAiResult, resolveAiConfig } = require('../src/main/lib/ai-extract.js');

let fail = 0;
function eq(name, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  console.log((ok ? 'PASS' : 'FAIL') + ' ' + name + (ok ? '' : ` actual=${JSON.stringify(actual)} expected=${JSON.stringify(expected)}`));
  if (!ok) fail++;
}
function throws(name, fn) {
  try { fn(); console.log('FAIL ' + name + ' — 예외가 발생하지 않음'); fail++; }
  catch { console.log('PASS ' + name); }
}

// 1. parseAiJson — 순수 JSON
let r = parseAiJson('{"mallName":"G마켓","items":[],"shipping":[]}');
eq('순수 JSON 파싱', r.mallName, 'G마켓');

// 2. 코드펜스(JSON 라벨 포함) 허용
r = parseAiJson('```json\n{"mallName":"","items":[{"name":"A","qty":1,"unitPrice":1234}],"shipping":[]}\n```');
eq('코드펜스 제거', r.items[0].name, 'A');

// 3. 앞뒤 설명 텍스트 허용
r = parseAiJson('네, 결과입니다.\n{"items":[],"shipping":[]}\n추가 설명입니다.');
eq('앞뒤 텍스트 허용', Array.isArray(r.items), true);

// 4. JSON 없음 → 예외
throws('JSON 없음 → 예외', () => parseAiJson('죄송합니다, 추출할 수 없습니다.'));

// 5. 깨진 JSON → 예외(응답 일부 포함)
throws('깨진 JSON → 예외', () => parseAiJson('{"items":[{"name":'));

// 6. rowsFromAiResult — 10원 단위 올림·qty 기본값·단위
r = rowsFromAiResult({ items: [
  { name: '상품 A', spec: '500ml', option: '', qty: 3, unitPrice: 3333 },
  { name: '상품 B', spec: '', option: '블랙', qty: 0, unitPrice: 5000 }
], shipping: [] });
eq('10원 단위 올림(3333→3340)', r[0].roundedPrice, 3340);
eq('단위 개', r[0].unit, '개');
eq('qty 0 → 1 보정', r[1].qty, 1);
eq('옵션 보존', r[1].option, '블랙');

// 7. 이름 없는 상품 제외
r = rowsFromAiResult({ items: [{ name: '', qty: 1, unitPrice: 100 }, { name: '  ', qty: 2, unitPrice: 200 }, { name: '상품 C', qty: 1, unitPrice: 0 }], shipping: [] });
eq('이름 없는 상품 제외(0원 상품은 유지)', r.length, 1);

// 7-1. 규격 폴백(v1.51.2) — AI가 spec을 비우면 deriveSpec으로 상품명에서 규격을 만든다
r = rowsFromAiResult({ items: [{ name: '소화나무 트리팝 슬라이스 치즈 1.8kg 1개 (100매)', spec: '', option: '', qty: 1, unitPrice: 20560 }], shipping: [] });
eq('spec 빈값 → deriveSpec 폴백(비어 있지 않음)', typeof r[0].spec === 'string' && r[0].spec.length > 0, true);
eq('폴백에 중량 포함', r[0].spec.includes('1.8kg'), true);

// 7-2. 명시된 spec은 폴백 없이 그대로 유지
r = rowsFromAiResult({ items: [{ name: '색소전 볼펜', spec: '검정', option: '0.5mm', qty: 10, unitPrice: 1500 }], shipping: [] });
eq('명시 spec 보존', r[0].spec, '검정');

// 8. 배송비 행 — 라벨·단위 식·표시값 그대로
r = rowsFromAiResult({ items: [], shipping: [{ amount: 3000, label: '기본배송' }, { amount: 4573, label: '' }] });
eq('라벨 포함 배송비 이름', r[0].name, '배송비 (기본배송)');
eq('라벨 없는 배송비 이름', r[1].name, '배송비');
eq('배송비 단위 식', r[0].unit, '식');
eq('배송비 금액 보존(올림 없음)', r[1].roundedPrice, 4573);

// 9. 무료(0원) 배송비 제외
r = rowsFromAiResult({ items: [], shipping: [{ amount: 0, label: '무료' }] });
eq('0원 배송비 제외', r.length, 0);

// 10. items/shipping 누락(형식 불량 응답) → 빈 행
r = rowsFromAiResult({ mallName: 'X' });
eq('배열 누락 → 빈 행', r.length, 0);

// 11. resolveAiConfig — 기본값(gemini·gemini-3.5-flash·missing)
let cfg = resolveAiConfig({});
eq('기본 제공사 gemini', cfg.provider, 'gemini');
eq('기본 모델 gemini-3.5-flash-lite', cfg.model, 'gemini-3.5-flash-lite');
eq('키 없음 → missing', cfg.missing, true);

// 12. 저장된 설정 해석
cfg = resolveAiConfig({ aiProvider: 'claude', aiApiKeyClaude: 'k1', aiModelClaude: 'claude-opus-4-1' });
eq('claude 제공사', cfg.provider, 'claude');
eq('claude 키', cfg.apiKey, 'k1');
eq('claude 모델', cfg.model, 'claude-opus-4-1');
eq('키 있음 → missing 해제', cfg.missing, false);

// 13. 알 수 없는 제공사 → gemini 폴백
cfg = resolveAiConfig({ aiProvider: 'palm' });
eq('미지 제공사 폴백', cfg.provider, 'gemini');

// 14. 모델 미저장 시 기본 모델 폴백
cfg = resolveAiConfig({ aiProvider: 'openai', aiApiKeyOpenai: 'k2' });
eq('openai 기본 모델 gpt-4o', cfg.model, 'gpt-4o');

console.log(fail === 0 ? '\nALL PASS' : `\n${fail} FAIL`);
process.exit(fail === 0 ? 0 : 1);

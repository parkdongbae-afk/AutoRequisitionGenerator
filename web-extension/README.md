# 품의캡처 v2.1.1 — exe 없이 동작하는 Chrome 확장 (1·2단계 + 에듀파인 입력)

툴바 아이콘을 누르면 현재 탭을 캡처해 IndexedDB에 저장하고, 확장 전용 앱 탭(`app.html`)에서 미리보기·품목표 편집·엑셀 저장까지 처리한다.
2단계에서 exe의 **품의 개요 작성**, **AI 이미지 추출**, **규칙 깃허브 업데이트**를 이식했다.
서버를 쓰지 않는다. 필수 권한에 host_permissions가 없고, 외부 통신은 사용자가 고른 기능에서만 일어난다(아래 "개인정보 처리 요약").

## 2단계 기능

| 기능 | 진입점(원본과 같은 위치) | 동작 |
|---|---|---|
| 품의 개요 작성 | 하단 상태바 [품의 개요 작성] | exe처럼 **별도 창**(확장 팝업 창 `app.html#requisition`, 1024×920, 권한 불필요)으로 연다. 유형·제목·나. 용도 후보(원본 keywordMatrix)·사업관리카드 3단·Live Editor·대호 삭제·즐겨찾기·나만의 용도 모두 원본 컴포넌트 이식. 문서 행은 IndexedDB에서 읽고 메인 탭 변경을 BroadcastChannel로 따라간다(수량을 바꾸면 총액 즉시 반영) |
| 사업관리카드 | 품의 개요 창 [📂 파일 찾기] | 원본 `budgetcard.js`를 그대로 번들해 3단 파싱. File System Access 핸들과 파싱 결과를 IndexedDB에 보관 → 창을 다시 열면 카드·선택 계층 자동 복원(파일 읽기 권한이 살아 있으면 다시 읽고, 아니면 마지막 파싱 결과 사용). 미지원 브라우저는 파일 선택 + 파싱 결과 보관 |
| USE.TXT / 복사 | [💾 품의 개요 파일 저장]·[📋 복사] | 저장 대화상자(showSaveFilePicker, CRLF·UTF-8) 또는 다운로드. 클립보드 복사 유지 |
| 참고 자료 | — (제외) | exe의 [📚 참고 자료](`app/resources/reference` PDF 5종)는 확장에 **포함하지 않는다**. 품의 개요 창에 버튼·목록이 없고, dist/zip에 `reference/`·`*.pdf`가 없다(pack.mjs가 검사) |
| AI 이미지 추출 | 앱 화면 어디서나 Ctrl+V(이미지) | 원본 v1.51.2 흐름: 즉시 이미지 탭 생성(⏳·🤖 추출 중 칩) → 응답 시 같은 탭에 행 채움, 규격 폴백(deriveSpec). 원본 `ai-extract.js`를 수정 없이 앱 페이지에서 fetch로 호출 |
| AI 설정 | ⚙ 설정 → 🤖 AI 이미지 추출 | 제공사(Gemini/Claude/ChatGPT)·제공사별 키·모델·[🔗 연결 확인]·Gemini [🔄 모델 목록]. 키는 `chrome.storage.local` |
| 규칙 업데이트 | ⚙ 설정 → 규칙 버전 배너 + 🛒 규칙 업데이트 | 원본과 같은 raw URL에서 rules.json을 받아 같은 검증(형식·다운그레이드 가드·불량 규칙 invalid)·병합(같은 id는 builtin 자리에서 교체) 적용. 받은 규칙은 IndexedDB kv `userRules`에 보관 → 시작 시 `engine.setUserRules()`로 `/userData/rules`에 주입. 설정을 열 때 조용히 자동 확인(실패 시 이전 성공 상태 보존) |

## 에듀파인 입력 (v2.1.0)

| 버튼 | 동작 |
|---|---|
| 하단 상태바 [에듀파인 입력] | 현재 품목표([엑셀에 저장]과 같은 행·단가 올림)를 열려 있는 K-에듀파인 품의등록 화면의 품목내역에 입력 |
| 품의 개요 창 [🏫 에듀파인 입력] | 제목(입력 제목 + 유형)·예산 선택(3번의 세부사업·세부항목·산출내역)·개요(Live Editor)를 품의등록 화면에 입력 |

- 구현: `src/app/edufine.js`(권한·탭 찾기·결과) + `src/shared/edufine-inject.js`(에듀파인 탭 MAIN world에 주입되는 자기완결 함수). 서비스워커는 관여하지 않는다.
- 권한: `optional_host_permissions`의 `https://klef.<시도>.go.kr/*` 17곳 — 버튼을 처음 누를 때 한 번 요청. `tabs` 권한 없음(호스트 권한으로 `tabs.query({url})`).
- 품의등록 화면을 찾지 못하면 "품의등록 창을 열어 주세요" 안내. 저장·결재요청은 누르지 않는다(누르는 것: [행추가]류, [예산선택]류, 예산 선택 창의 [확인]).
- **Shift+클릭 = 화면 진단 파일 저장**(`에듀파인_화면진단_MMDD_HHMM.json`, 입력된 값 제외·구조만).
- **실제 화면 미검증**: 품의등록 화면은 인증서 로그인 뒤라 개발 중 열어 보지 못했다. 화면 인식은 nexacro 컴포넌트·데이터셋 API와 화면 글자(제목·개요·품명·수량·단가·세부사업…)를 기준으로 한 추정이며, `tests/edufine-smoke.mjs`는 그 가정으로 만든 모의 화면에서만 통과한다. 실제 화면에서 인식이 안 되면 진단 파일로 `edufine-inject.js`의 라벨·머리글 규칙을 맞춘다.
- 스토어 등록 정보: `STORE.md`.

## 설치 (압축해제 로드)

1. `npm install` → `npm run build`
2. `chrome://extensions`(Edge `edge://extensions`, 웨일 `whale://extensions`) → 개발자 모드 → **압축해제된 확장 프로그램 로드** → `web-extension/dist`

## 폴더 구조

```
web-extension/
  manifest.json            MV3 원본(빌드 시 dist/로 복사). 권한: pageCapture, activeTab, scripting, storage, unlimitedStorage
                           + optional_host_permissions(AI 3사 — 사용자가 저장/연결 확인을 누를 때만 요청)
  app.html                 앱 탭 진입점
  scripts/
    build.mjs              Vite 빌드: 앱(dist/) + 테스트용 엔진 번들(build/engine.browser.mjs). --engine-only
    pack.mjs               dist → release/pumui-capture-v2.0.0.zip (manifest.json이 루트, 소스맵·host_permissions·reference/·pdf 검사)
    shared-config.mjs      별칭·shim 설정(빌드·테스트 공통)
  src/
    sw/background.js       서비스워커(번들 안 함, ES module). 캡처 → IndexedDB → 앱 탭 열기/포커스 → 알림
    shared/capture-scripts.js  app/extension/background.js 캡처 함수 포팅(captureLiveHtml·captureAliOrderHtml 등)
    shared/db.js           IndexedDB 'pumui-capture' (captures / docs / kv)
    engine/index.js        app/src/main/lib 원본(docstore·extract·spec·rules·mhtml·excel·budgetcard·ai-extract)을 그대로 import해 브라우저용 API로 감쌈
                           (parseBudgetCardBytes, evaluateRuleUpdate = main 'check-rule-updates'의 검증·병합 의미론)
    engine/polyfills.js    globalThis.Buffer
    shims/                 fs(메모리 FS)·path·crypto·electron·xlsx(cpexcel·set_fs) — 원본 lib가 Node API를 쓰는 부분 대체
    app/                   앱 탭 UI (React 18 + Zustand + Tailwind v4)
      store.js             renderer store에서 Electron IPC를 걷어내고 엔진/IndexedDB로 교체
      platform.js          설정(chrome.storage.local)·파일 열기·엑셀/USE.TXT 저장·사업관리카드 핸들·AI 권한 요청·품의 개요 창
      ai.js                ai-extract.js 호출 래퍼(Anthropic 브라우저 헤더 부착 fetch 래퍼 포함)
      preview.js           app-mhtml:// 대체: 파트 → blob URL, 문서 → srcdoc
      components/          Header·Viewer·StatusBar·DialogHost·SettingsModal·RequisitionPage(원본 RequisitionModal 이식)
                           (Grid·TeacherNameModal·Toasts·ExcelView, lib/requisition·keywordMatrix·koreanWon은 원본 renderer 재사용)
  tests/                   검증 스크립트(아래)
  dist/                    빌드 산출물 — 그대로 로드 가능
  build/                   테스트 산출물·임시(.gitignore)
```

## 재사용(단일 원본) 지점

| 대상 | 방식 |
|---|---|
| 규칙 JSON·추출 엔진·MHTML 파서·엑셀(biff8) | `app/src/main/lib/*` 를 Vite 별칭(`@app`)으로 **수정 없이** 번들. 규칙 원본은 계속 `app/src/main/lib/rules/` 하나 |
| 품목표(Grid)·교원명 모달·토스트 | `app/src/renderer/src/components/*` 직접 import. 이들이 쓰는 `../store`는 빌드 플러그인(`redirectRendererStore`)이 이 확장의 store로 연결 |
| 캡처 스크립트 | `app/extension/background.js` 함수 본문을 `src/shared/capture-scripts.js`로 복사(버전 스탬프만 2.0.0). 원본이 바뀌면 함께 갱신 필요 |
| 아이콘 | 빌드 시 `app/extension/icons` 복사 |
| 품의 개요 로직·양식·키워드 | `@renderer/lib/requisition`(→ keywordMatrix·koreanWon) 직접 import. 화면은 `RequisitionModal.jsx`를 `src/app/components/RequisitionPage.jsx`로 복사해 window.api만 교체 |
| 사업관리카드 파서·AI 추출 | `@app/budgetcard.js`·`@app/ai-extract.js` 수정 없이 번들 |

## 명령

```powershell
npm run build                 # dist/ 생성
npm test                      # 추출 동등성 + 엑셀 호환 + 2단계 단위 + 브라우저 스모크 (node tests/run-all.mjs [--quick])
npm run test:phase2           # AI(원본 test-ai-extract 케이스 + fetch 스텁 3사)·사업관리카드(원본 파서 동등)·규칙 업데이트 검증 — 네트워크 없음
npm run test:edufine          # 모의 K-에듀파인 화면에서 [에듀파인 입력] 2종·안내·진단 파일 검증 (샘플 저장소 불필요)
npm run pack                  # dist → release/pumui-capture-v<버전>.zip
npm run test:extract          # 샘플 전체: 원본 엔진(Node) vs 확장 엔진(브라우저 번들) 결과 비교. --no-sweep 으로 규칙×샘플 교차 생략
npm run test:excel            # 엑셀 바이트 비교 + loadExcelFull 판독 + autoselect 확장 파서 판독
npm run test:smoke            # Chromium에 dist 로드 → 캡처·앱 탭·파일 열기·저장·복원 (--no-build)
```

- 샘플은 원본 저장소 루트(`shoping_cart/`, `test_OK/`, `Check/`, `장바구니_html/`)에서 읽는다. worktree 위치에서 자동 추정하며, 다르면 `SAMPLES_ROOT` 환경변수로 지정.
- 스모크는 Chrome for Testing/Chromium이 필요(`CHROME_PATH` 또는 playwright의 chromium 자동 탐색). 정식 Chrome 137+는 `--load-extension`을 막는다.
- 스모크용 사본(`build/dist-test`)에만 `http://127.0.0.1/*`와 AI 3사 host 권한을 추가한다(activeTab 제스처·권한 프롬프트를 자동화로 누를 수 없어서). 배포 dist에는 없음. AI 요청은 puppeteer 요청 가로채기로 응답하고(실호출 없음), `chrome.permissions`는 페이지에서 스텁으로 요청/보유 여부를 기록·제어한다.
- 스모크는 실제 GitHub raw rules.json을 1회 GET한다(호스트 권한 없이 CORS로 수신되는지 확인). 오프라인이면 `SMOKE_OFFLINE=1`.

## exe와 다른 점 (알려진 제약)

- **미리보기**: 문서는 `srcdoc` + `sandbox="allow-same-origin"`(스크립트 불가), MHTML 파트는 blob URL. 확장 페이지에서 만든 blob: 문서는 부모가 접근할 수 없는 교차 출처라 높이 측정·휠 줌을 위해 srcdoc을 쓴다. 표시 전에 `<script>`·인라인 on* 핸들러·javascript: URL을 제거한다.
- **HTML 캡처의 외부 자원**: exe는 HTML→MHTML 변환(mhtmlsave.js)으로 자원을 묶지만, 확장은 `<base href>`로 원격 자원을 그때그때 불러온다(오프라인·만료 URL에서는 이미지가 빠질 수 있음).
- **엑셀 저장**: 교체 의미론(v1.6.1)은 같다. 처음 저장 시 `showSaveFilePicker`로 고른 파일 핸들을 IndexedDB에 보관해 다음부터 같은 파일을 덮어쓴다(권한 재확인 프롬프트가 뜰 수 있음). 미지원 브라우저는 다운로드로 대체. **.bak 백업은 만들지 않는다**(브라우저가 옆 파일을 만들 수 없음).
- **파일명 시각**: 캡처 파일명 접두 시각은 로컬 시각(exe 수신 서버와 다를 수 있음).
- **제외된 Electron 전용 기능**: 북마크/북마크릿, 시작 프로그램, 관리자, 사용자 규칙 피커·매핑, [품의 개요 작성] 버튼 숨김 설정(항상 표시). 버튼도 두지 않았다.
- **품의 개요 창**: exe는 프레임 없는 창(제목 표시줄 드래그). 확장은 브라우저 팝업 창(일반 창 테두리). 팝업을 못 여는 환경은 새 탭.
- **사업관리카드**: exe는 저장 경로를 열 때마다 다시 읽는다. 확장은 파일 읽기 권한이 없으면(브라우저 재시작 후 등) 마지막 파싱 결과를 쓰고 "파일을 새로 내려받았다면 다시 선택" 안내를 띄운다. 즐겨찾기 클릭(제스처)에서는 읽기 권한을 다시 요청한다.
- **규칙 업데이트 '같음' 판정**: exe main은 `stable(cur) === stable(r)`(새 객체끼리 참조 비교라 항상 다름 → 유효 규칙 전부 'updated' 저장)이다. 확장은 의도대로 내용(키 정렬 JSON) 비교라 같은 규칙은 'same'으로 집계한다. 실제 매칭 결과는 같고 표시 건수만 다르다. 현재 서버 v1.0.8 = 내장 v1.0.8이라 다운그레이드 가드로 어차피 적용되지 않는다.
- **규칙 버전 배너**: 배포 exe와 같이 로컬 저장소 rules.json이 없으므로(rules-version = null) 깃허브 최신 버전·생성 일시·규칙 수를 표시한다. 상태 문구는 "갱신 가능"이 아니라 "적용됨"(원본도 확인 즉시 적용하므로 실제 동작에 맞춤).
- **자동 확인 시점**: 원본과 같이 앱 시작 시가 아니라 설정을 열 때 조용히 확인한다.
- **AI**: exe는 main 프로세스(net)에서 호출, 확장은 앱 페이지 fetch. Anthropic은 브라우저 출처 요청에 `anthropic-dangerous-direct-browser-access: true` 헤더가 필요해 api.anthropic.com 요청에만 덧붙인다(ai-extract.js는 그대로). 호스트 권한이 없으면 붙여넣기 시 [저장]/[연결 확인]으로 허용하라고 안내한다.
- **성능**: 75MB급 MHTML은 원본 Node 엔진보다 느리다(Buffer 폴리필). 추출 결과는 같다.
- **권한**: `tabs` 권한 없이 앱 탭을 찾기 위해 런타임 메시지(`pumui-ping`)로 앱 탭이 자기 tabId를 알려준다.

## 권한 설명 · 스토어 심사용 사유 문구(초안)

| 권한 | 사유(초안) |
|---|---|
| `pageCapture` | 사용자가 툴바 아이콘을 누른 탭의 주문서·장바구니 화면을 MHTML로 저장해 품목을 추출하기 위해 사용합니다. |
| `activeTab` | 아이콘을 누른 현재 탭에만 일시적으로 접근해 화면을 캡처합니다(모든 사이트 상시 접근 권한을 요청하지 않음). |
| `scripting` | 아이콘을 누른 탭에서 체크된 상품만 담긴 화면 HTML을 직렬화하는 캡처 스크립트를 1회 실행합니다. |
| `storage` | 교원 성함·화면 배율·AI 제공사와 API 키·규칙 업데이트 주소 등 설정을 이 브라우저에 저장합니다. |
| `unlimitedStorage` | 캡처 원본(수십 MB MHTML)과 작업 중인 품목표를 IndexedDB에 보관해 탭을 닫았다 열어도 복원하기 위해 필요합니다. |
| optional host: `klef.<시도>.go.kr` 17곳 | 사용자가 [에듀파인 입력]을 누를 때만 요청합니다. 사용자가 열어 둔 K-에듀파인 품의등록 화면에 품목·제목·예산 선택·개요를 입력하기 위해 필요하며, 저장·결재요청은 누르지 않습니다. |
| optional host: `generativelanguage.googleapis.com`·`api.anthropic.com`·`api.openai.com` | 사용자가 AI 이미지 추출을 켜고 [저장]/[연결 확인]을 누를 때만 선택한 제공사 하나에 대해 요청합니다. 붙여넣은 스크린샷을 그 제공사 API로 보내 품목을 추출합니다. |

원격 코드: 없음(모든 스크립트는 패키지에 포함, eval 없음). 규칙 업데이트는 GitHub raw의 **JSON 데이터**만 받으며 `raw.githubusercontent.com`이 CORS(`Access-Control-Allow-Origin: *`)를 허용해 호스트 권한 없이 동작한다(2026-12-07 실측).

## 개인정보 처리 요약

- 캡처한 화면·품목표·엑셀·사업관리카드·품의 개요는 **이 PC의 브라우저 안(IndexedDB·chrome.storage.local)에서만 처리·보관**하며 개발자 서버로 보내지 않는다.
- **AI 이미지 추출(선택)**: 사용자가 Ctrl+V로 붙여넣은 이미지만, 사용자가 고른 AI 제공사(Google Gemini / Anthropic Claude / OpenAI ChatGPT)의 API로 사용자 본인의 API 키와 함께 전송된다. 키는 이 브라우저에만 저장되며 선택한 제공사로만 전송된다. 제공사의 데이터 처리는 각 제공사 정책을 따른다.
- **규칙 업데이트**: GitHub에서 공개 규칙 JSON을 읽기만 한다(사용자 데이터 전송 없음).
- 확장을 제거하면 저장된 데이터는 브라우저가 함께 삭제한다.

## 2단계 확장 지점(1단계 메모 — 구현 완료)

- **규칙 업데이트(check-rule-updates)**: `engine.setUserRules(list)`가 `/userData/rules/<id>.json`에 써서 원본 rules.js의 사용자 규칙 경로를 그대로 탄다. 받은 규칙은 IndexedDB kv에 보관 후 시작 시 주입. 원격 조회가 필요하면 `optional_host_permissions`로 요청.
- **품의서(RequisitionModal + budgetcard.js)**: StatusBar 오른쪽 버튼 영역에 진입점. budgetcard.js의 fs 접근은 파일 선택(input/showOpenFilePicker)으로 대체.
- **AI 이미지 추출(ai-extract.js)**: Viewer에 붙여넣기 핸들러 자리. API 호스트는 `optional_host_permissions` + `chrome.permissions.request`.
- 설정 항목은 `SettingsModal` 섹션 추가, 값은 `platform.setSetting`(chrome.storage.local).

# 품의캡처 개인정보처리방침

시행일: 2026년 12월 7일

"품의캡처"(이하 "확장 프로그램")는 쇼핑몰의 주문서·장바구니 화면을 캡처해 품목내역 엑셀 파일과 품의 개요를 만드는 Chrome 확장 프로그램입니다. 이 문서는 확장 프로그램이 다루는 정보와 그 처리 방식을 설명합니다.

## 1. 개발자가 수집하는 정보

없습니다. 개발자는 서버를 운영하지 않으며, 확장 프로그램은 사용자의 정보를 개발자에게 전송하지 않습니다. 분석 도구나 광고도 사용하지 않습니다.

## 2. 사용자의 브라우저 안에서만 처리·보관되는 정보

아래 정보는 사용자의 PC 브라우저 저장소(IndexedDB, chrome.storage.local)에만 보관됩니다.

- 사용자가 아이콘을 눌러 캡처한 주문서·장바구니 화면
- 추출·편집한 품목표, 불러온 엑셀 파일과 사업관리카드의 내용, 작성한 품의 개요
- 설정값(교원 성함, 화면 배율, 규칙 업데이트 주소, AI 제공사 설정)
- 사용자가 직접 입력한 AI 제공사 API 키

확장 프로그램은 사용자가 아이콘을 누른 탭에만 접근하며, 그 밖의 방문 기록이나 다른 탭의 내용을 읽지 않습니다.

## 3. 외부로 전송되는 경우

### AI 이미지 추출 (선택 기능)

사용자가 설정에서 AI 제공사와 API 키를 직접 등록한 경우에만 동작합니다. 이때 다음 정보가 사용자가 선택한 제공사 한 곳의 API로 전송됩니다.

- 사용자가 앱 화면에 붙여넣은 이미지
- 사용자 본인의 API 키(해당 제공사 인증용)

선택할 수 있는 제공사는 Google(Gemini), Anthropic(Claude), OpenAI(ChatGPT)입니다. 전송된 이미지의 처리와 보관은 해당 제공사의 약관과 개인정보처리방침을 따릅니다. 이 기능을 설정하지 않으면 어떤 이미지도 전송되지 않습니다.

### 쇼핑몰 규칙 업데이트

GitHub에 공개된 규칙 파일(JSON)을 내려받기만 합니다. 이 과정에서 사용자의 자료는 전송되지 않습니다. 다만 일반적인 웹 요청과 마찬가지로 GitHub에는 접속 IP 주소 등이 기록될 수 있습니다.

## 4. 제3자 제공 및 판매

사용자 정보를 판매하지 않으며, 위 3항에서 사용자가 직접 선택한 경우 외에는 제3자에게 제공하지 않습니다. 확장 프로그램의 목적과 무관한 용도나 신용 평가·대출 목적으로 사용하지 않습니다.

## 5. 보관 기간과 삭제

- 캡처한 화면과 품목표는 사용자가 앱 화면에서 해당 문서를 닫을 때 삭제됩니다.
- 확장 프로그램을 제거하면 브라우저에 저장된 모든 자료가 함께 삭제됩니다.
- 사용자가 저장한 엑셀·텍스트 파일은 사용자의 PC에 남으며 사용자가 직접 관리합니다.

## 6. 권한 사용 목적

| 권한 | 목적 |
|---|---|
| pageCapture | 아이콘을 누른 탭의 화면을 MHTML로 저장 |
| activeTab | 아이콘을 누른 현재 탭에만 일시적으로 접근 |
| scripting | 아이콘을 누른 탭에서 캡처 스크립트 실행 |
| storage, unlimitedStorage | 설정과 캡처 자료를 브라우저에 보관 |
| AI 제공사 호스트 (선택 권한) | AI 이미지 추출을 설정한 경우에만 요청 |

## 7. 방침의 변경

방침이 바뀌면 이 문서를 수정하고 시행일을 갱신합니다.

## 8. 문의

[GitHub Issues](https://github.com/parkdongbae-afk/AutoRequisitionGenerator/issues)에 남겨 주세요.

---

# Privacy Policy (English summary)

Effective: December 7, 2026

"품의캡처" is a Chrome extension that captures shopping-mall order and cart pages and produces an item-list spreadsheet and a purchase request summary.

- **No data is collected by the developer.** The developer runs no server. The extension uses no analytics or advertising.
- **Local processing only.** Captured pages, the extracted item table, loaded spreadsheet contents, settings, and any AI provider API key the user enters are stored only in the user's browser (IndexedDB, chrome.storage.local). The extension accesses only the tab on which the user clicks the toolbar icon.
- **Optional AI image extraction.** Only if the user configures an AI provider and API key, images the user pastes into the app, together with the user's own API key, are sent to the one provider the user selected (Google Gemini, Anthropic Claude, or OpenAI). That provider's terms and privacy policy govern the transmitted data. Nothing is sent if the feature is not configured.
- **Rule updates.** The extension downloads a public JSON rules file from GitHub. No user data is transmitted.
- **No sale or unrelated use.** User data is not sold, not used for purposes unrelated to the extension's single purpose, and not used for creditworthiness or lending.
- **Deletion.** Removing the extension deletes all data stored in the browser.
- **Contact.** [GitHub Issues](https://github.com/parkdongbae-afk/AutoRequisitionGenerator/issues)

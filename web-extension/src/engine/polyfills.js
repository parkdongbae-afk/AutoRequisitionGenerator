// mhtml.js는 전역 Buffer를 직접 쓴다(Node 전제). 브라우저에는 npm 'buffer' 폴리필을 전역에 단다.
// 이미 전역 Buffer가 있으면(Node에서 번들을 돌리는 테스트 등) 건드리지 않는다.
import { Buffer } from 'buffer'

if (typeof globalThis.Buffer === 'undefined') globalThis.Buffer = Buffer

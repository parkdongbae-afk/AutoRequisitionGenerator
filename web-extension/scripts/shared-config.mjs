// 앱 페이지 빌드와 엔진 테스트 번들이 공유하는 Vite 설정(별칭·shim)
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
export const REPO = path.resolve(ROOT, '..')
export const APP_LIB = path.join(REPO, 'app', 'src', 'main', 'lib')
export const APP_RENDERER = path.join(REPO, 'app', 'src', 'renderer', 'src')
export const APP_EXTENSION = path.join(REPO, 'app', 'extension')
const shim = (f) => path.join(ROOT, 'src', 'shims', f)

// 기존 렌더러 컴포넌트(Grid·ExcelView·Toasts·TeacherNameModal)를 복사 없이 import한다 —
// 그 파일들의 `import { useStore } from '../store'`를 확장용 store로 돌린다.
export function redirectRendererStore() {
  const original = path.join(APP_RENDERER, 'store').replace(/\\/g, '/').toLowerCase()
  // Vite 모듈 id는 슬래시 경로 — 역슬래시로 돌려주면 같은 store가 두 인스턴스로 번들된다(Windows)
  const ours = path.join(ROOT, 'src', 'app', 'store.js').replace(/\\/g, '/')
  return {
    name: 'redirect-renderer-store',
    enforce: 'pre',
    resolveId(source, importer) {
      if (!importer || !source.startsWith('.')) return null
      const abs = path.resolve(path.dirname(importer), source).replace(/\\/g, '/').toLowerCase().replace(/\.js$/, '')
      if (abs === original) return ours
      return null
    }
  }
}

export function sharedResolve() {
  return {
    alias: [
      { find: '@app', replacement: APP_LIB },
      { find: '@renderer', replacement: APP_RENDERER },
      { find: /^electron$/, replacement: shim('electron.js') },
      { find: /^(node:)?fs$/, replacement: shim('fs.js') },
      { find: /^(node:)?path$/, replacement: shim('path.js') },
      { find: /^(node:)?crypto$/, replacement: shim('crypto.js') },
      { find: /^xlsx$/, replacement: shim('xlsx.js') },
      // iconv-lite의 utf8 내부 코덱이 쓰는 node 내장 string_decoder → npm 동명 폴리필
      { find: /^string_decoder\/?$/, replacement: path.join(ROOT, 'node_modules', 'string_decoder', 'lib', 'string_decoder.js') }
    ],
    // app/ 아래 원본 파일의 bare import(cheerio 등)는 이 폴더의 node_modules에서 찾는다
    dedupe: ['cheerio', 'iconv-lite', 'react', 'react-dom', 'zustand', 'buffer']
  }
}

export const sharedDefine = { 'process.env.NODE_ENV': JSON.stringify('production') }

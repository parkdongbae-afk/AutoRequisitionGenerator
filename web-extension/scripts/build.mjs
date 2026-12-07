// 품의캡처 v2 빌드: ① 앱 페이지(React) → dist/  ② 서비스워커·manifest·아이콘 복사 → dist/
// ③ 엔진 단독 브라우저 번들 → build/engine.browser.mjs (Node 동등성 테스트용, 앱 페이지와 같은 설정)
// usage: node scripts/build.mjs [--engine-only]
import fs from 'node:fs'
import path from 'node:path'
import { build } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { ROOT, APP_EXTENSION, sharedResolve, sharedDefine, redirectRendererStore } from './shared-config.mjs'

const engineOnly = process.argv.includes('--engine-only')
const DIST = path.join(ROOT, 'dist')
const BUILD = path.join(ROOT, 'build')

async function buildEngine() {
  await build({
    configFile: false,
    root: ROOT,
    logLevel: 'warn',
    resolve: sharedResolve(),
    define: sharedDefine,
    build: {
      outDir: BUILD,
      emptyOutDir: false,
      minify: false,
      lib: { entry: path.join(ROOT, 'src', 'engine', 'index.js'), formats: ['es'], fileName: () => 'engine.browser.mjs' },
      rollupOptions: { output: { inlineDynamicImports: true } }
    }
  })
  console.log('engine  -> build/engine.browser.mjs')
}

async function buildApp() {
  await build({
    configFile: false,
    root: ROOT,
    base: './',
    logLevel: 'warn',
    plugins: [redirectRendererStore(), react(), tailwindcss()],
    resolve: sharedResolve(),
    define: sharedDefine,
    build: {
      outDir: DIST,
      emptyOutDir: true,
      modulePreload: { polyfill: false },
      chunkSizeWarningLimit: 4000,
      rollupOptions: { input: { app: path.join(ROOT, 'app.html') } }
    }
  })
  // 서비스워커(번들 없이 ES 모듈 그대로) + 공용 IndexedDB 모듈
  fs.mkdirSync(path.join(DIST, 'shared'), { recursive: true })
  fs.copyFileSync(path.join(ROOT, 'src', 'sw', 'background.js'), path.join(DIST, 'background.js'))
  fs.copyFileSync(path.join(ROOT, 'src', 'shared', 'db.js'), path.join(DIST, 'shared', 'db.js'))
  fs.copyFileSync(path.join(ROOT, 'src', 'shared', 'capture-scripts.js'), path.join(DIST, 'shared', 'capture-scripts.js'))
  // 아이콘은 기존 확장의 것을 그대로 복사
  fs.mkdirSync(path.join(DIST, 'icons'), { recursive: true })
  for (const f of fs.readdirSync(path.join(APP_EXTENSION, 'icons'))) {
    fs.copyFileSync(path.join(APP_EXTENSION, 'icons', f), path.join(DIST, 'icons', f))
  }
  fs.copyFileSync(path.join(ROOT, 'manifest.json'), path.join(DIST, 'manifest.json'))
  console.log('app     -> dist/ (manifest, background.js, app.html)')
}

await buildEngine()
if (!engineOnly) await buildApp()

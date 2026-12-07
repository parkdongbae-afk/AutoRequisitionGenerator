import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import { copyText } from './platform.js'
import './styles.css'

// 기존 렌더러 컴포넌트(Grid의 [주소복사])가 쓰는 window.api 중 확장에서 필요한 것만 제공
window.api = { copyText }

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)

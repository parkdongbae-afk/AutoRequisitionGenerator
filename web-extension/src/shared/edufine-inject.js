// K-에듀파인 품의등록 화면에 값을 넣는 주입 함수 — chrome.scripting.executeScript({ world: 'MAIN', func: edufineAgent })로
// 에듀파인 탭의 모든 프레임에서 실행된다. 직렬화되어 넘어가므로 함수 밖의 어떤 것도 참조하면 안 된다(자기완결).
//
// cmd:
//   'probe'    화면에서 찾은 것만 보고(아무것도 바꾸지 않음)
//   'items'    payload.rows([{name, spec, unit, qty, price}])를 품목내역 표에 입력
//   'overview' payload.title / payload.budget({business, item, account, detail}) / payload.overview 입력
//   'diagnose' 화면 구조(입력칸·표 머리글·버튼 — 입력된 값은 제외)를 수집
//
// 누르는 버튼은 [행추가]류, [예산선택]류, 예산 선택 창의 [확인/선택]뿐이다. 저장·결재요청은 절대 누르지 않는다.
// 화면 구조는 nexacro(컴포넌트·데이터셋 API)를 우선 쓰고, 없으면 일반 DOM 입력칸으로 처리한다.
export async function edufineAgent(cmd, payload) {
  const norm = (s) => String(s == null ? '' : s).replace(/\s+/g, '')
  const sleep = (ms) => new Promise(r => setTimeout(r, ms))
  const out = {
    href: String(location.href).slice(0, 200),
    top: window === window.top,
    framework: 'dom',
    found: { title: false, overview: false, itemGrid: false, existingRows: 0, budgetRows: null, budgetButton: false, budgetGrid: false, menuText: false },
    steps: []
  }
  const step = (key, ok, msg) => { out.steps.push({ key, ok: !!ok, msg: String(msg || '') }) }

  const TITLE_LABELS = ['제목', '품의제목', '건명', '품의건명', '품의명']
  const OVERVIEW_LABELS = ['개요', '품의개요', '품의내용', '내용']
  const ADD_ROW_LABELS = ['행추가', '추가', '품목추가', '줄추가']
  const BUDGET_BTN = /예산(과목)?(선택|조회|검색|추가|내역선택)/
  const CONFIRM_LABELS = ['확인', '선택', '적용', '선택완료']
  const COL = {
    name: /^(내용|품목내용|품명|품목명|품목|물품명)$/,
    spec: /^규격/,
    unit: /^단위$/,
    qty: /^수량$/,
    price: /^(단가|예상단가|추정단가|예정단가)/,
    amount: /^(예상금액|금액|추정금액)/
  }

  const rectOf = (el) => { try { return el.getBoundingClientRect() } catch (e) { return null } }
  const visible = (el) => {
    const r = rectOf(el)
    if (!r || r.width < 2 || r.height < 2) return false
    try {
      const cs = getComputedStyle(el)
      if (cs.visibility === 'hidden' || cs.display === 'none') return false
    } catch (e) {}
    return true
  }

  // 다른 화면에 가려져 있는지 — 에듀파인은 열어 둔 업무 화면을 같은 자리에 겹쳐 두므로, 크기만으로는 지금 보이는 화면인지 알 수 없다.
  // true=맨 위에 보임, false=다른 것에 가려짐, null=화면 밖이라 알 수 없음
  const onTop = (el) => {
    const r = rectOf(el)
    if (!r) return null
    const x0 = Math.max(r.left, 0), x1 = Math.min(r.right, window.innerWidth), y0 = Math.max(r.top, 0), y1 = Math.min(r.bottom, window.innerHeight)
    if (x1 - x0 < 2 || y1 - y0 < 2) return null
    let seen = false
    for (const [fx, fy] of [[0.5, 0.5], [0.2, 0.3], [0.8, 0.7]]) {
      let hit = null
      try { hit = document.elementFromPoint(x0 + (x1 - x0) * fx, y0 + (y1 - y0) * fy) } catch (e) {}
      if (!hit) continue
      seen = true
      if (el.contains(hit)) return true
    }
    return seen ? false : null
  }

  // 화면에 보이는 글자 → 그 글자를 담은 요소(라벨 후보)
  const textElements = (targets) => {
    const hits = []
    if (!document.body) return hits
    const set = new Set(targets)
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    let n
    while ((n = w.nextNode())) {
      const t = norm(n.nodeValue).replace(/[:：*]/g, '')
      if (!t || !set.has(t)) continue
      const el = n.parentElement
      if (el && visible(el) && onTop(el) !== false) hits.push(el)
    }
    return hits
  }

  // 라벨 오른쪽(같은 줄) 또는 바로 아래의 입력칸을 고른다
  const fieldNear = (labels, wantTextarea) => {
    const lab = textElements(labels)
    if (!lab.length) return null
    const fields = [...document.querySelectorAll(wantTextarea ? 'textarea' : 'input, textarea')].filter(f => {
      if (!visible(f) || onTop(f) === false) return false
      if (f.tagName === 'INPUT' && !/^(text|search|)$/i.test(f.getAttribute('type') || '')) return false
      return true
    })
    let best = null
    for (const l of lab) {
      const lr = rectOf(l)
      for (const f of fields) {
        const fr = rectOf(f)
        const sameRow = fr.top < lr.bottom + 4 && fr.bottom > lr.top - 4
        const right = fr.left >= lr.left
        const below = fr.top >= lr.bottom - 2 && fr.top - lr.bottom < 60 && Math.abs(fr.left - lr.left) < 200
        let score = null
        if (sameRow && right) score = fr.left - lr.right
        else if (wantTextarea && fr.top < lr.bottom + 4 && fr.bottom > lr.top - 4) score = 0
        else if (below) score = 500 + (fr.top - lr.bottom)
        if (score == null || score > 900 || score < -40) continue
        // 품의 제목처럼 긴 칸을 우선(코드·날짜 같은 짧은 칸보다)
        score -= Math.min(fr.width, 600) / 20
        if (!best || score < best.score) best = { el: f, score }
      }
    }
    return best && best.el
  }

  // ------------------------------------------------------------------ nexacro
  const nx = window.nexacro
  const comps = [] // { comp, form, type, id, uid }
  const byUid = new Map()
  const each = (coll, fn) => {
    if (!coll) return
    const len = coll.length
    if (typeof len !== 'number') return
    for (let i = 0; i < len && i < 5000; i++) {
      let v
      try { v = coll[i] } catch (e) { v = null }
      if (v == null && typeof coll.getItem === 'function') { try { v = coll.getItem(i) } catch (e) {} }
      if (v) fn(v, i)
    }
  }
  const typeOf = (c) => String((c && (c._type_name || (c.constructor && c.constructor.name))) || '')
  const handleOf = (c) => {
    try {
      const ce = c._control_element || (typeof c.getElement === 'function' && c.getElement())
      return (ce && (ce.handle || ce._handle)) || null
    } catch (e) { return null }
  }
  const compVisible = (c) => {
    const h = handleOf(c)
    return h ? visible(h) : (c.visible !== false)
  }
  const seenForms = new Set()
  const walkForm = (form, depth) => {
    if (!form || seenForms.has(form) || depth > 14 || comps.length > 6000) return
    seenForms.add(form)
    each(form.components, (c) => {
      const type = typeOf(c)
      const rec = { comp: c, form, type, id: String(c.id || c.name || ''), uid: String(c._unique_id || '') }
      comps.push(rec)
      if (rec.uid) byUid.set(rec.uid, rec)
      try { if (c.form && c.form !== form) walkForm(c.form, depth + 1) } catch (e) {}
      try { each(c.tabpages, (p) => { if (p && p.form) walkForm(p.form, depth + 1); else walkForm(p, depth + 1) }) } catch (e) {}
    })
  }
  const seenFrames = new Set()
  const walkFrame = (fr, depth) => {
    if (!fr || seenFrames.has(fr) || depth > 12) return
    seenFrames.add(fr)
    try { if (fr.form) walkForm(fr.form, 0) } catch (e) {}
    try { if (fr.frame) walkFrame(fr.frame, depth + 1) } catch (e) {}
    try { each(fr.frames, (f) => walkFrame(f, depth + 1)) } catch (e) {}
    try { each(fr.all, (f) => { if (f && (f.form || f.frames || f.frame)) walkFrame(f, depth + 1) }) } catch (e) {}
  }
  const scanNexacro = () => {
    comps.length = 0
    byUid.clear()
    seenForms.clear()
    seenFrames.clear()
    let app = null
    try { app = nx.getApplication && nx.getApplication() } catch (e) {}
    if (!app) return false
    try { walkFrame(app.mainframe, 0) } catch (e) {}
    try { each(nx.getPopupFrames && nx.getPopupFrames(), (f) => walkFrame(f, 0)) } catch (e) {}
    try { each(app.popupframes, (f) => walkFrame(f, 0)) } catch (e) {}
    return comps.length > 0
  }
  const isNx = !!(nx && typeof nx.getApplication === 'function') && scanNexacro()
  if (isNx) out.framework = 'nexacro'
  else if (window.WebSquare || window.$p) out.framework = 'websquare'

  const dsOf = (form, id) => {
    if (!id) return null
    try { if (typeof form.lookup === 'function') { const d = form.lookup(id); if (d) return d } } catch (e) {}
    try { if (form.objects && form.objects[id]) return form.objects[id] } catch (e) {}
    try { if (form[id]) return form[id] } catch (e) {}
    return null
  }
  const gridDs = (rec) => {
    const g = rec.comp
    try { if (typeof g.getBindDataset === 'function') { const d = g.getBindDataset(); if (d) return d } } catch (e) {}
    return dsOf(rec.form, g.binddataset)
  }
  const cellProp = (g, band, i, prop) => { try { return g.getCellProperty(band, i, prop) } catch (e) { return undefined } }
  const cellCount = (g, band) => { try { return g.getCellCount(band) || 0 } catch (e) { return 0 } }
  // 표의 머리글 글자 → 본문 칸이 묶인 데이터셋 컬럼
  const gridMap = (g) => {
    const head = []
    const body = []
    for (let i = 0, n = cellCount(g, 'head'); i < n && i < 200; i++) {
      head.push({ text: norm(String(cellProp(g, 'head', i, 'text') || '').replace(/<[^>]*>/g, '')).replace(/[*※]/g, ''), col: Number(cellProp(g, 'head', i, 'col')) || 0, colspan: Number(cellProp(g, 'head', i, 'colspan')) || 1 })
    }
    for (let i = 0, n = cellCount(g, 'body'); i < n && i < 200; i++) {
      const t = String(cellProp(g, 'body', i, 'text') || '')
      const m = /^bind:\s*(.+)$/i.exec(t.trim())
      body.push({
        bind: m ? m[1].trim() : '', col: Number(cellProp(g, 'body', i, 'col')) || 0,
        edittype: String(cellProp(g, 'body', i, 'edittype') || ''), displaytype: String(cellProp(g, 'body', i, 'displaytype') || ''),
        combods: String(cellProp(g, 'body', i, 'combodataset') || ''), combocode: String(cellProp(g, 'body', i, 'combocodecol') || ''), combodata: String(cellProp(g, 'body', i, 'combodatacol') || '')
      })
    }
    return { head, body }
  }
  const columnsFor = (map) => {
    const cols = {}
    for (const key of Object.keys(COL)) {
      const h = map.head.find(x => COL[key].test(x.text))
      if (!h) continue
      const b = map.body.find(x => x.bind && x.col >= h.col && x.col < h.col + h.colspan)
      if (b) { cols[key] = b.bind; if (key === 'unit' && b.combods) cols.unitCombo = b }
    }
    return cols
  }
  const headTexts = (map) => map.head.map(h => h.text).filter(Boolean)
  const compOnTop = (c) => { const h = handleOf(c); return h ? onTop(h) : null }
  // 품의등록을 여러 번 열었으면 표가 여러 개다 — 지금 맨 위에 보이는 화면의 표를 고른다(가려진 화면의 표는 제외)
  const findItemGrid = () => {
    const list = []
    for (const rec of comps) {
      if (!/Grid/i.test(rec.type) || !compVisible(rec.comp)) continue
      const map = gridMap(rec.comp)
      const cols = columnsFor(map)
      if (cols.name && cols.qty && cols.price) {
        const ds = gridDs(rec)
        if (ds) list.push({ rec, map, cols, ds, top: compOnTop(rec.comp) })
      }
    }
    return list.find(g => g.top === true) || list.find(g => g.top !== false) || null
  }
  const findBudgetGrids = () => {
    const list = []
    for (const rec of comps) {
      if (!/Grid/i.test(rec.type) || !compVisible(rec.comp)) continue
      const map = gridMap(rec.comp)
      const texts = headTexts(map).join('|')
      if (/세부사업/.test(texts) && /(세부항목|통계비목|산출내역|목\b|예산액|잔액)/.test(texts)) {
        const ds = gridDs(rec)
        if (ds && compOnTop(rec.comp) !== false) list.push({ rec, map, ds })
      }
    }
    return list
  }
  const buttonsIn = (form, test) => comps.filter(r => /Button/i.test(r.type) && (!form || r.form === form) && compVisible(r.comp) && compOnTop(r.comp) !== false && test(norm(r.comp.text)))
  const nearest = (list, anchor) => {
    const ar = anchor && rectOf(anchor)
    if (!ar || list.length < 2) return list[0] || null
    let best = null
    for (const r of list) {
      const h = handleOf(r.comp)
      const rr = h && rectOf(h)
      if (!rr) continue
      const d = Math.abs(rr.bottom - ar.top) + Math.max(0, ar.left - rr.right) / 10
      if (!best || d < best.d) best = { r, d }
    }
    return best ? best.r : list[0]
  }
  const clickComp = (c) => {
    try { if (typeof c.click === 'function') { c.click(); return true } } catch (e) {}
    try { const h = handleOf(c); if (h) { h.click(); return true } } catch (e) {}
    return false
  }
  const rowCount = (ds) => { try { return typeof ds.getRowCount === 'function' ? ds.getRowCount() : (ds.rowcount || 0) } catch (e) { return 0 } }
  const getCol = (ds, r, c) => { try { return ds.getColumn(r, c) } catch (e) { return undefined } }

  // nexacro 입력칸(Edit/TextArea)에 값 넣기 — 컴포넌트 값 + 묶인 데이터셋 컬럼 둘 다
  const setNxValue = (rec, value) => {
    const c = rec.comp
    let ok = false
    try { if (typeof c.set_value === 'function') { c.set_value(value); ok = true } } catch (e) {}
    try {
      each(rec.form.binds, (b) => {
        if (String(b.compid) !== rec.id || String(b.propid) !== 'value') return
        const ds = dsOf(rec.form, b.datasetid)
        if (!ds) return
        const row = ds.rowposition >= 0 ? ds.rowposition : 0
        if (rowCount(ds) > row) { ds.setColumn(row, b.columnid, value); ok = true }
      })
    } catch (e) {}
    return ok
  }
  const recForDom = (el) => {
    let id = String(el.id || '')
    for (let i = 0; i < 4 && id; i++) {
      const cut = id.replace(/[:_](input|textarea)$/i, '')
      if (byUid.has(cut)) return byUid.get(cut)
      if (byUid.has(id)) return byUid.get(id)
      const p = id.lastIndexOf(':') > 0 ? id.lastIndexOf(':') : id.lastIndexOf('.')
      if (p <= 0) break
      id = id.slice(0, p)
    }
    let node = el
    for (let i = 0; i < 4 && node; i++) {
      if (node.id && byUid.has(node.id)) return byUid.get(node.id)
      node = node.parentElement
    }
    return null
  }
  const setDomValue = (el, value) => {
    try {
      const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
      const setter = Object.getOwnPropertyDescriptor(proto, 'value').set
      el.focus()
      setter.call(el, value)
      el.dispatchEvent(new Event('input', { bubbles: true }))
      el.dispatchEvent(new Event('change', { bubbles: true }))
      el.dispatchEvent(new Event('blur', { bubbles: true }))
      return true
    } catch (e) { return false }
  }
  const setField = (el, value) => {
    if (el.readOnly || el.disabled) return { ok: false, why: '입력칸이 잠겨 있습니다(읽기 전용)' }
    const rec = isNx ? recForDom(el) : null
    if (rec && /Edit|TextArea/i.test(rec.type) && setNxValue(rec, value)) return { ok: true }
    return setDomValue(el, value) ? { ok: true } : { ok: false, why: '입력칸에 값을 넣지 못했습니다' }
  }

  // ------------------------------------------------------------------ 찾기(공통)
  const titleEl = fieldNear(TITLE_LABELS, false)
  const overviewEl = fieldNear(OVERVIEW_LABELS, true)
  const itemGrid = isNx ? findItemGrid() : null
  out.found.title = !!titleEl
  out.found.overview = !!overviewEl
  out.found.itemGrid = !!itemGrid
  if (itemGrid) {
    let n = 0
    for (let r = 0, c = rowCount(itemGrid.ds); r < c; r++) if (norm(getCol(itemGrid.ds, r, itemGrid.cols.name))) n++
    out.found.existingRows = n
    // 같은 품의등록 화면의 예산내역 표(품목 표와 같은 화면 아래) — 비어 있으면 예산선택 전이다
    const formUid = itemGrid.rec.uid.slice(0, itemGrid.rec.uid.lastIndexOf('.') + 1)
    const bg = findBudgetGrids().find(g => g.rec.uid.startsWith(formUid))
    if (bg) out.found.budgetRows = rowCount(bg.ds)
  }
  out.found.budgetButton = isNx ? buttonsIn(null, t => BUDGET_BTN.test(t)).length > 0 : false
  out.found.budgetGrid = isNx ? findBudgetGrids().length > 0 : false
  out.found.menuText = textElements(['품의등록']).length > 0

  if (cmd === 'probe') return out

  // ------------------------------------------------------------------ 품목내역 입력
  if (cmd === 'items') {
    const rows = (payload && payload.rows) || []
    if (!itemGrid) { step('items', false, '품목내역 표(품명·수량·단가)를 찾지 못했습니다'); return out }
    if (out.found.budgetRows === 0) { step('items', false, '예산내역이 비어 있습니다 — 예산선택을 먼저 해 주세요'); return out }
    const { rec, cols, ds } = itemGrid
    // [행추가]는 표와 다른 하위 영역(divAuth2 등)에 있다 — 표가 속한 화면(form) 아래의 버튼 중 표 바로 위의 것
    const formUid = rec.uid.slice(0, rec.uid.lastIndexOf('.') + 1)
    const addBtn = nearest(buttonsIn(null, t => ADD_ROW_LABELS.includes(t)).filter(b => b.uid.startsWith(formUid)), handleOf(rec.comp))
    // 단위 칸이 콤보(코드)면 글자 → 코드로 바꿔 넣는다. 목록에 없는 단위는 비워 둔다
    const unitCode = (text) => {
      if (!cols.unitCombo) return text
      const c = cols.unitCombo
      const cds = dsOf(rec.form, c.combods)
      if (!cds) return null
      const want = norm(text).toLowerCase()
      for (let r = 0, n = rowCount(cds); r < n; r++) {
        if (norm(getCol(cds, r, c.combodata)).toLowerCase() === want || norm(getCol(cds, r, c.combocode)).toLowerCase() === want) return getCol(cds, r, c.combocode)
      }
      return null
    }
    let unitMiss = 0
    let done = 0
    let lastError = ''
    for (const row of rows) {
      try {
        // 비어 있는 행(품명 없음)이 있으면 그 행부터 채우고, 없으면 화면의 [행추가]로 새 행을 만든다
        let target = -1
        for (let r = 0, c = rowCount(ds); r < c; r++) { if (!norm(getCol(ds, r, cols.name))) { target = r; break } }
        if (target < 0) {
          const before = rowCount(ds)
          if (addBtn) {
            clickComp(addBtn.comp)
            for (let i = 0; i < 15 && rowCount(ds) <= before; i++) await sleep(60)
            // 화면의 [행추가]가 행을 만들지 않으면(예: 예산 미선택 안내) 임의로 행을 만들지 않는다
            if (rowCount(ds) <= before) { lastError = '[행추가]가 되지 않았습니다 — 예산선택을 먼저 했는지, 화면에 안내 창이 떠 있는지 확인해 주세요'; break }
          } else {
            try { ds.addRow() } catch (e) {}
            if (rowCount(ds) <= before) { lastError = '새 행을 만들지 못했습니다'; break }
          }
          target = rowCount(ds) - 1
        }
        try { if (typeof ds.set_rowposition === 'function') ds.set_rowposition(target) } catch (e) {}
        ds.setColumn(target, cols.name, String(row.name || ''))
        if (cols.spec) ds.setColumn(target, cols.spec, String(row.spec || ''))
        if (cols.unit && row.unit) {
          const u = unitCode(String(row.unit))
          if (u == null || u === '') unitMiss++
          else ds.setColumn(target, cols.unit, u)
        }
        ds.setColumn(target, cols.qty, Number(row.qty) || 0)
        ds.setColumn(target, cols.price, Number(row.price) || 0)
        // 금액이 화면에서 자동 계산되지 않았으면 수량×단가를 넣는다
        if (cols.amount && !Number(getCol(ds, target, cols.amount))) ds.setColumn(target, cols.amount, (Number(row.qty) || 0) * (Number(row.price) || 0))
        if (norm(getCol(ds, target, cols.name)) !== norm(row.name)) { lastError = '품명이 입력되지 않았습니다(입력 제한 가능)'; break }
        done++
      } catch (e) { lastError = String((e && e.message) || e); break }
    }
    out.filled = done
    const missing = ['spec', 'unit'].filter(k => !cols[k]).map(k => (k === 'spec' ? '규격' : '단위'))
    step('items', done === rows.length, done === rows.length
      ? `품목 ${done}행 입력${missing.length ? ` (${missing.join('·')} 칸은 화면에 없어 건너뜀)` : ''}${unitMiss ? ` — 단위 ${unitMiss}행은 에듀파인 단위 목록에 없어 비워 두었습니다(직접 선택)` : ''}`
      : `품목 ${rows.length}행 중 ${done}행만 입력 — ${lastError}`)
    return out
  }

  // ------------------------------------------------------------------ 제목·예산·개요 입력
  if (cmd === 'overview') {
    const p = payload || {}
    if (p.title) {
      if (!titleEl) step('title', false, '제목 입력칸을 찾지 못했습니다')
      else { const r = setField(titleEl, p.title); step('title', r.ok, r.ok ? '제목 입력' : r.why) }
    }
    if (p.overview) {
      if (!overviewEl) step('overview', false, '개요 입력칸을 찾지 못했습니다')
      else { const r = setField(overviewEl, p.overview); step('overview', r.ok, r.ok ? '개요 입력' : r.why) }
    }
    const b = p.budget
    if (b && b.business) {
      if (!isNx) { step('budget', false, '이 화면 구조에서는 예산 자동 선택을 지원하지 않습니다'); return out }
      const want = { business: norm(b.business), item: norm(b.item), account: norm(b.account), detail: norm(b.detail) }
      const has = (hay, needle) => !!needle && (hay.includes(needle) || (needle.length > 4 && needle.includes(hay) && hay.length > 4))
      const pick = () => {
        let best = null
        for (const g of findBudgetGrids()) {
          const ids = []
          try { for (let i = 0, n = g.ds.getColCount(); i < n; i++) ids.push(g.ds.getColID(i)) } catch (e) {}
          for (let r = 0, c = rowCount(g.ds); r < c; r++) {
            const hay = norm(ids.map(id => getCol(g.ds, r, id)).join('|'))
            if (!has(hay, want.business) || (want.item && !has(hay, want.item))) continue
            let score = 2
            if (has(hay, want.account)) score += 2
            if (want.detail && has(hay, want.detail)) score += 1
            if (!best || score > best.score) best = { g, row: r, score, tie: false }
            else if (score === best.score) best.tie = true
          }
        }
        return best
      }
      let hit = pick()
      let opened = false
      if (!hit) {
        const btn = buttonsIn(null, t => BUDGET_BTN.test(t))[0]
        if (!btn) { step('budget', false, '예산 선택 버튼이나 예산 목록을 찾지 못했습니다'); return out }
        clickComp(btn.comp)
        opened = true
        for (let i = 0; i < 40 && !hit; i++) { await sleep(150); scanNexacro(); hit = pick() }
      }
      if (!hit) { step('budget', false, `예산 목록에서 "${b.business} / ${b.item}"을(를) 찾지 못했습니다 — 직접 선택해 주세요`); return out }
      if (hit.tie || (want.account && hit.score < 4)) {
        try { hit.g.ds.set_rowposition(hit.row) } catch (e) {}
        step('budget', false, '세부사업·세부항목은 찾았지만 산출내역(통계비목)을 하나로 좁히지 못했습니다 — 표시된 행 근처에서 직접 선택해 주세요')
        return out
      }
      if (!opened) { step('budget', true, '예산은 이미 선택되어 있습니다'); return out }
      try { hit.g.ds.set_rowposition(hit.row) } catch (e) {}
      // 체크박스 열이 있으면 체크
      try {
        const chk = hit.g.map.body.find(x => x.bind && (/checkbox/i.test(x.edittype) || /checkbox/i.test(x.displaytype)))
        if (chk) hit.g.ds.setColumn(hit.row, chk.bind, 1)
      } catch (e) {}
      if (opened) {
        const okBtn = buttonsIn(hit.g.rec.form, t => CONFIRM_LABELS.includes(t))[0]
        if (okBtn) { clickComp(okBtn.comp); step('budget', true, '예산 선택') }
        else step('budget', false, '예산 행은 골랐지만 [확인] 버튼을 찾지 못했습니다 — 선택 창에서 확인을 눌러 주세요')
      } else {
        step('budget', true, '예산 행 선택')
      }
    }
    return out
  }

  // ------------------------------------------------------------------ 진단(구조만 — 입력된 값은 담지 않는다)
  if (cmd === 'diagnose') {
    const cut = (s, n) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, n || 30)
    const rc = (el) => { const r = el && rectOf(el); return r ? [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)] : null }
    const d = { title: cut(document.title, 60), iframes: [...document.querySelectorAll('iframe,frame')].map(f => cut(f.id || f.name || f.src, 80)).slice(0, 30) }
    try { d.globals = ['nexacro', 'WebSquare', '$p', 'jQuery', 'Ext', 'gcm', 'com'].filter(k => typeof window[k] !== 'undefined') } catch (e) {}
    try { d.nexacroVersion = cut(nx && (nx._version || nx.version || (nx.getApplication && nx.getApplication() && nx.getApplication().version)), 30) } catch (e) {}
    if (isNx) {
      d.components = []
      d.grids = []
      for (const rec of comps) {
        if (!compVisible(rec.comp)) continue
        const h = handleOf(rec.comp)
        if (/Grid/i.test(rec.type)) {
          const map = gridMap(rec.comp)
          const ds = gridDs(rec)
          const cols = []
          try { for (let i = 0, n = ds.getColCount(); i < n && i < 150; i++) cols.push(ds.getColID(i)) } catch (e) {}
          d.grids.push({ uid: rec.uid, ds: String(rec.comp.binddataset || ''), rows: ds ? rowCount(ds) : -1, head: map.head, body: map.body, dsCols: cols, rect: rc(h) })
          continue
        }
        if (!/Edit|TextArea|Button|Static|Combo|Calendar|Radio|CheckBox|Tab\b|Div/i.test(rec.type)) continue
        const item = { uid: rec.uid, type: rec.type, rect: rc(h) }
        if (/Button|Static|CheckBox|Radio/i.test(rec.type)) item.text = cut(rec.comp.text, 30)
        if (/Edit|TextArea|Combo|Calendar/i.test(rec.type)) {
          item.readonly = !!rec.comp.readonly
          try { each(rec.form.binds, (b) => { if (String(b.compid) === rec.id) item.bind = `${b.datasetid}.${b.columnid}` }) } catch (e) {}
        }
        d.components.push(item)
        if (d.components.length >= 2500) break
      }
    }
    d.fields = [...document.querySelectorAll('input, textarea, select')].filter(visible).slice(0, 400).map(f => ({
      tag: f.tagName.toLowerCase(), type: f.getAttribute('type') || '', id: cut(f.id, 120), name: cut(f.name, 40),
      ph: cut(f.getAttribute('placeholder'), 30), readonly: !!(f.readOnly || f.disabled), rect: rc(f)
    }))
    d.buttons = [...document.querySelectorAll('button, input[type=button], a[role=button], [role=button]')].filter(visible).slice(0, 300).map(x => ({
      id: cut(x.id, 120), text: cut(x.textContent || x.value, 20), rect: rc(x)
    }))
    d.tables = [...document.querySelectorAll('table')].filter(visible).slice(0, 40).map(t => ({
      id: cut(t.id, 120), head: [...t.querySelectorAll('th')].slice(0, 30).map(th => cut(th.textContent, 14)), rect: rc(t)
    })).filter(t => t.head.length)
    // 라벨 후보: 짧은 글자만(이름·금액 같은 값이 섞이지 않게 숫자가 든 글자는 뺀다)
    const labels = []
    if (document.body) {
      const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
      let n
      while ((n = w.nextNode()) && labels.length < 700) {
        const t = cut(n.nodeValue, 16)
        if (!t || t.length > 14 || /\d/.test(t)) continue
        const el = n.parentElement
        if (el && visible(el)) labels.push({ t, rect: rc(el), id: cut(el.id, 120) })
      }
    }
    d.labels = labels
    out.diag = d
    return out
  }

  return out
}

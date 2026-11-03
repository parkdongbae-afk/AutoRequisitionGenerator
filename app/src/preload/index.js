import { contextBridge, ipcRenderer } from 'electron'

const api = {
  openMhtmlFiles: () => ipcRenderer.invoke('open-mhtml-files'),
  openMhtmlFolder: () => ipcRenderer.invoke('open-mhtml-folder'),
  loadMhtmlPath: (p) => ipcRenderer.invoke('load-mhtml-path', p),
  removeDoc: (id) => ipcRenderer.invoke('remove-doc', id),
  getDocUrl: (id, picker) => ipcRenderer.invoke('get-doc-url', id, picker),
  reextractDoc: (id, ruleId) => ipcRenderer.invoke('reextract-doc', id, ruleId),
  updateRows: (id, rows) => ipcRenderer.invoke('update-rows', id, rows),
  countSelector: (id, selector) => ipcRenderer.invoke('count-selector', id, selector),
  listRules: () => ipcRenderer.invoke('list-rules'),
  saveUserRule: (rule) => ipcRenderer.invoke('save-user-rule', rule),
  deleteUserRule: (id) => ipcRenderer.invoke('delete-user-rule', id),
  renameRule: (id, name) => ipcRenderer.invoke('rename-rule', id, name),
  rejectDoc: (id) => ipcRenderer.invoke('reject-doc', id),
  alertBox: (message) => ipcRenderer.invoke('alert-box', message),
  confirmBox: (message, title) => ipcRenderer.invoke('confirm-box', message, title),
  readExcel: (p) => ipcRenderer.invoke('read-excel', p),
  pickExcel: () => ipcRenderer.invoke('pick-excel'),
  loadExcelFull: (p) => ipcRenderer.invoke('load-excel-full', p),
  excelLoadConfirm: (fileName) => ipcRenderer.invoke('excel-load-confirm', fileName),
  appendExcel: (rows, p) => ipcRenderer.invoke('append-excel', rows, p),
  saveExcelAs: (rows, opts) => ipcRenderer.invoke('save-excel-as', rows, opts),
  runAutoselectInstall: () => ipcRenderer.invoke('run-autoselect-install'),
  getSettings: () => ipcRenderer.invoke('get-settings'),
  setSetting: (k, v) => ipcRenderer.invoke('set-setting', k, v),
  openExtensionFolder: () => ipcRenderer.invoke('open-extension-folder'),
  setupBrowsers: () => ipcRenderer.invoke('setup-browsers'),
  extensionInfo: () => ipcRenderer.invoke('extension-info'),
  copyText: (t) => ipcRenderer.invoke('copy-text', t),
  browserAction: (key, action) => ipcRenderer.invoke('browser-action', key, action),
  addBookmarklets: (selection) => ipcRenderer.invoke('add-bookmarklets', selection),
  listBrowserProfiles: () => ipcRenderer.invoke('list-browser-profiles'),
  checkRuleUpdates: (url) => ipcRenderer.invoke('check-rule-updates', url),
  startupStatus: () => ipcRenderer.invoke('startup-status'),
  startupRegister: () => ipcRenderer.invoke('startup-register'),
  startupRemove: () => ipcRenderer.invoke('startup-remove'),
  openManual: () => ipcRenderer.invoke('open-manual'),
  openAdminManual: () => ipcRenderer.invoke('open-admin-manual'),
  runExtensionV2: () => ipcRenderer.invoke('run-extension-v2'),
  revealFile: (p) => ipcRenderer.invoke('reveal-file', p),
  adminPickFile: (kind) => ipcRenderer.invoke('admin-pick-file', kind),
  adminRun: (flow) => ipcRenderer.invoke('admin-run', flow),
  adminRegisterBuiltin: () => ipcRenderer.invoke('admin-register-builtin'),
  adminTestGemini: (opts) => ipcRenderer.invoke('admin-test-gemini', opts),
  aiTest: (opts) => ipcRenderer.invoke('ai-test', opts),
  aiGeminiModels: (opts) => ipcRenderer.invoke('ai-gemini-models', opts),
  aiExtractImage: (payload) => ipcRenderer.invoke('ai-extract-image', payload),
  appVersion: () => ipcRenderer.invoke('app-version'),
  adminListMalls: () => ipcRenderer.invoke('admin-list-malls'),
  adminDeleteMall: (payload) => ipcRenderer.invoke('admin-delete-mall', payload),
  rulesVersion: () => ipcRenderer.invoke('rules-version'),
  pickBudgetCard: () => ipcRenderer.invoke('pick-budget-card'),
  parseBudgetCard: (p) => ipcRenderer.invoke('parse-budget-card', p),
  saveUseTxt: (text) => ipcRenderer.invoke('save-use-txt', text),
  listReferenceFiles: () => ipcRenderer.invoke('list-reference-files'),
  openReferenceFile: (name) => ipcRenderer.invoke('open-reference-file', name),
  openExternal: (url) => ipcRenderer.invoke('open-external', url),
  openRequisitionWindow: () => ipcRenderer.invoke('open-requisition-window'),
  getAllDocs: () => ipcRenderer.invoke('get-all-docs'),
  snapRightHalf: () => ipcRenderer.invoke('snap-window-right'),
  onAdminLog: (cb) => {
    const handler = (_e, p) => cb(p)
    ipcRenderer.on('admin-log', handler)
    return () => ipcRenderer.removeListener('admin-log', handler)
  },
  onMhtmlReceived: (cb) => {
    const handler = (_e, doc) => cb(doc)
    ipcRenderer.on('mhtml-received', handler)
    return () => ipcRenderer.removeListener('mhtml-received', handler)
  },
  onBookmarkProgress: (cb) => {
    const handler = (_e, p) => cb(p)
    ipcRenderer.on('bookmark-progress', handler)
    return () => ipcRenderer.removeListener('bookmark-progress', handler)
  }
}

contextBridge.exposeInMainWorld('api', api)

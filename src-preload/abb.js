const {contextBridge, ipcRenderer} = require('electron');

contextBridge.exposeInMainWorld('ABBPreload', {
  init: () => ipcRenderer.sendSync('abb/init'),
  getStatus: () => ipcRenderer.invoke('abb/get-status'),
  getLogs: (options) => ipcRenderer.invoke('abb/get-logs', options),
  clearLogs: () => ipcRenderer.invoke('abb/clear-logs'),
  updateConfig: (patch) => ipcRenderer.invoke('abb/update-config', patch),
  selectDevice: (sessionId, peripheralId) => ipcRenderer.invoke('abb/select-device', {sessionId, peripheralId}),
  cancelPicker: (sessionId) => ipcRenderer.invoke('abb/cancel-picker', sessionId),
  rescan: (sessionId) => ipcRenderer.invoke('abb/rescan', sessionId),
  disconnectSession: (sessionId) => ipcRenderer.invoke('abb/disconnect-session', sessionId),
  testFilter: (rule, sampleName) => ipcRenderer.invoke('abb/test-filter', {rule, sampleName}),
  exportLogs: () => ipcRenderer.invoke('abb/export-logs'),

  onLog: (callback) => {
    const handler = (_event, entry) => callback(entry);
    ipcRenderer.on('abb/log', handler);
    return () => ipcRenderer.removeListener('abb/log', handler);
  },
  onLogsCleared: (callback) => {
    const handler = () => callback();
    ipcRenderer.on('abb/logs-cleared', handler);
    return () => ipcRenderer.removeListener('abb/logs-cleared', handler);
  },
  onStatusChanged: (callback) => {
    const handler = (_event, status) => callback(status);
    ipcRenderer.on('abb/status-changed', handler);
    return () => ipcRenderer.removeListener('abb/status-changed', handler);
  },
  onSessionsChanged: (callback) => {
    const handler = (_event, sessions) => callback(sessions);
    ipcRenderer.on('abb/sessions-changed', handler);
    return () => ipcRenderer.removeListener('abb/sessions-changed', handler);
  },
  onFocusTab: (callback) => {
    const handler = (_event, tab) => callback(tab);
    ipcRenderer.on('abb/focus-tab', handler);
    return () => ipcRenderer.removeListener('abb/focus-tab', handler);
  },
  onThemeChanged: (callback) => {
    const handler = (_event, theme) => callback(theme);
    ipcRenderer.on('window-theme-changed', handler);
    return () => ipcRenderer.removeListener('window-theme-changed', handler);
  }
});

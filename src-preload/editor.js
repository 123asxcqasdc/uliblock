const {contextBridge, ipcRenderer} = require('electron');

contextBridge.exposeInMainWorld('EditorPreload', {
  isInitiallyFullscreen: () => ipcRenderer.sendSync('is-initially-fullscreen'),
  getInitialFile: () => ipcRenderer.invoke('get-initial-file'),
  getFile: (id) => ipcRenderer.invoke('get-file', id),
  openedFile: (id) => ipcRenderer.invoke('opened-file', id),
  closedFile: () => ipcRenderer.invoke('closed-file'),
  dropPermissions: () => ipcRenderer.invoke('drop-permissions'),
  showSaveFilePicker: (suggestedName) => ipcRenderer.invoke('show-save-file-picker', suggestedName),
  showOpenFilePicker: () => ipcRenderer.invoke('show-open-file-picker'),
  setLocale: (locale) => ipcRenderer.sendSync('set-locale', locale),
  setChanged: (changed) => ipcRenderer.invoke('set-changed', changed),
  openNewWindow: () => ipcRenderer.invoke('open-new-window'),
  openAddonSettings: (search) => ipcRenderer.invoke('open-addon-settings', search),
  openPackager: () => ipcRenderer.invoke('open-packager'),
  openDesktopSettings: () => ipcRenderer.invoke('open-desktop-settings'),
  openPrivacy: () => ipcRenderer.invoke('open-privacy'),
  openAbout: () => ipcRenderer.invoke('open-about'),
  openDevTools: () => ipcRenderer.invoke('open-devtools'),
  openABB: (options) => ipcRenderer.invoke('abb:open-window', options),
  getDeferredUpdateState: () => ipcRenderer.invoke('update:get-deferred-state'),
  dismissDeferredUpdateError: () => ipcRenderer.invoke('update:dismiss-deferred-error'),
  onDeferredUpdateProgress: (callback) => {
    const listener = (_event, snapshot) => callback(snapshot);
    ipcRenderer.on('update:deferred-progress', listener);
    return () => ipcRenderer.removeListener('update:deferred-progress', listener);
  },
  syncUiTheme: (payload) => ipcRenderer.invoke('theme:sync', payload),
  customThemes: {
    loadSync: () => ipcRenderer.sendSync('custom-themes:load-sync'),
    save: (json) => ipcRenderer.invoke('custom-themes:save', json)
  },
  ulilock: {
    decrypt: (params) => ipcRenderer.invoke('ulilock:decrypt', params),
    encryptAndSave: (params) => ipcRenderer.invoke('ulilock:encrypt-and-save', params)
  },
  getPreferredMediaDevices: () => ipcRenderer.invoke('get-preferred-media-devices'),
  getAdvancedCustomizations: () => ipcRenderer.invoke('get-advanced-customizations'),
  setExportForPackager: (callback) => {
    exportForPackager = callback;
  },
  setIsFullScreen: (isFullScreen) => ipcRenderer.invoke('set-is-full-screen', isFullScreen),
  communityGallery: {
    getCatalog: (options) => ipcRenderer.invoke('community-gallery:get-catalog', options),
    ensureCached: (params) => ipcRenderer.invoke('community-gallery:ensure-cached', params),
    getSource: (params) => ipcRenderer.invoke('community-gallery:get-source', params),
    getCachedEntries: () => ipcRenderer.invoke('community-gallery:get-cached-entries'),
    getStats: () => ipcRenderer.invoke('community-gallery:get-stats'),
    removeCached: (url) => ipcRenderer.invoke('community-gallery:remove-cached', url),
    clearCache: () => ipcRenderer.invoke('community-gallery:clear-cache'),
    onProgress: (callback) => {
      const listener = (_event, data) => callback(data);
      ipcRenderer.on('community-gallery:progress', listener);
      return () => ipcRenderer.removeListener('community-gallery:progress', listener);
    }
  }
});

let exportForPackager = () => Promise.reject(new Error('exportForPackager missing'));

ipcRenderer.on('export-project-to-port', (e) => {
  const port = e.ports[0];
  exportForPackager()
    .then(({data, name}) => {
      port.postMessage({ data, name });
    })
    .catch((error) => {
      console.error(error);
      port.postMessage({ error: true });
    });
});

window.addEventListener('message', (e) => {
  if (e.source === window) {
    const data = e.data;
    if (data && typeof data.ipcStartWriteStream === 'string') {
      ipcRenderer.postMessage('start-write-stream', data.ipcStartWriteStream, e.ports);
    }
  }
});

ipcRenderer.on('enumerate-media-devices', (e) => {
  navigator.mediaDevices.enumerateDevices()
    .then((devices) => {
      e.sender.send('enumerated-media-devices', {
        devices: devices.map((device) => ({
          deviceId: device.deviceId,
          kind: device.kind,
          label: device.label
        }))
      });
    })
    .catch((error) => {
      console.error(error);
      e.sender.send('enumerated-media-devices', {
        error: `${error}`
      });
    });
});

contextBridge.exposeInMainWorld('UliABB', {
  getStatus: () => ipcRenderer.invoke('abb:get-status'),
  getConfig: () => ipcRenderer.invoke('abb:get-config'),
  updateConfig: (patch) => ipcRenderer.invoke('abb:update-config', patch),
  setFilterRule: (filterRule) => ipcRenderer.invoke('abb:update-config', {filterRule}),
  getLogs: (options) => ipcRenderer.invoke('abb:get-logs', options),
  clearLogs: () => ipcRenderer.invoke('abb:clear-logs'),
  getDevices: (sessionId) => ipcRenderer.invoke('abb:get-devices', sessionId),
  selectDevice: (sessionId, peripheralId) => ipcRenderer.invoke('abb:select-device', {sessionId, peripheralId}),
  cancelPicker: (sessionId) => ipcRenderer.invoke('abb:cancel-picker', sessionId),
  rescan: (sessionId) => ipcRenderer.invoke('abb:rescan', sessionId),
  requestDevice: (options) => ipcRenderer.invoke('abb:request-device', options),
  openWindow: (options) => ipcRenderer.invoke('abb:open-window', options),
  onLog: (callback) => {
    const handler = (_event, entry) => callback(entry);
    ipcRenderer.on('abb:log', handler);
    return () => ipcRenderer.removeListener('abb:log', handler);
  },
  onStatusChanged: (callback) => {
    const handler = (_event, status) => callback(status);
    ipcRenderer.on('abb:status-changed', handler);
    return () => ipcRenderer.removeListener('abb:status-changed', handler);
  },
  onSessionsChanged: (callback) => {
    const handler = (_event, sessions) => callback(sessions);
    ipcRenderer.on('abb:sessions-changed', handler);
    return () => ipcRenderer.removeListener('abb:sessions-changed', handler);
  },
  onPickerCancelled: (callback) => {
    const handler = (_event, info) => callback(info);
    ipcRenderer.on('abb:picker-cancelled', handler);
    return () => ipcRenderer.removeListener('abb:picker-cancelled', handler);
  },
  onPickerResolved: (callback) => {
    const handler = (_event, info) => callback(info);
    ipcRenderer.on('abb:picker-resolved', handler);
    return () => ipcRenderer.removeListener('abb:picker-resolved', handler);
  }
});

contextBridge.exposeInMainWorld('PromptsPreload', {
  alert: (message) => ipcRenderer.sendSync('alert', message),
  confirm: (message) => ipcRenderer.sendSync('confirm', message),
});

// In some Linux environments, people may try to drag & drop files that we don't have access to.
// Remove when https://github.com/electron/electron/issues/30650 is fixed.
if (navigator.userAgent.includes('Linux')) {
  document.addEventListener('drop', (e) => {
    if (e.isTrusted) {
      for (const file of e.dataTransfer.files) {
        // Using webUtils is safe as we don't have a legacy build for Linux
        const {webUtils} = require('electron');
        const path = webUtils.getPathForFile(file);
        ipcRenderer.invoke('check-drag-and-drop-path', path);
      }
    }
  }, {
    capture: true
  });
}

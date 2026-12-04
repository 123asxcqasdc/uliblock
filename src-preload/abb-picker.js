const {contextBridge, ipcRenderer} = require('electron');

contextBridge.exposeInMainWorld('ABBPickerPreload', {
  init: () => ipcRenderer.sendSync('abb-picker:init'),
  select: (peripheralId) => ipcRenderer.invoke('abb-picker:select', peripheralId),
  rescan: () => ipcRenderer.invoke('abb-picker:rescan'),
  cancel: () => ipcRenderer.invoke('abb-picker:cancel'),
  onDevicesUpdated: (callback) => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('abb-picker:devices-updated', handler);
    return () => ipcRenderer.removeListener('abb-picker:devices-updated', handler);
  },
  onThemeChanged: (callback) => {
    const handler = (_event, theme) => callback(theme);
    ipcRenderer.on('window-theme-changed', handler);
    return () => ipcRenderer.removeListener('window-theme-changed', handler);
  }
});

const {contextBridge, ipcRenderer} = require('electron');

contextBridge.exposeInMainWorld('SerialPortPickerPreload', {
  init: () => ipcRenderer.sendSync('init'),
  select: (portId) => ipcRenderer.invoke('select', portId),
  cancel: () => ipcRenderer.invoke('cancel'),
  onPortsUpdated: (callback) => {
    const handler = (_event, ports) => callback(ports);
    ipcRenderer.on('ports-updated', handler);
    return () => ipcRenderer.removeListener('ports-updated', handler);
  },
  onThemeChanged: (callback) => {
    const handler = (_event, theme) => callback(theme);
    ipcRenderer.on('window-theme-changed', handler);
    return () => ipcRenderer.removeListener('window-theme-changed', handler);
  }
});

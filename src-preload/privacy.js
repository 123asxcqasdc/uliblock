const {contextBridge, ipcRenderer} = require('electron');

contextBridge.exposeInMainWorld('PrivacyPreload', {
  init: () => ipcRenderer.sendSync('init'),
  openDesktopSettings: () => ipcRenderer.invoke('open-desktop-settings'),
  onThemeChanged: (callback) => {
    const listener = (_event, theme) => callback(theme);
    ipcRenderer.on('window-theme-changed', listener);
    return () => ipcRenderer.removeListener('window-theme-changed', listener);
  }
});

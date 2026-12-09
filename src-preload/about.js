const {contextBridge, ipcRenderer} = require('electron');

contextBridge.exposeInMainWorld('AboutPreload', {
  getInfo: () => ipcRenderer.sendSync('get-info'),
  onThemeChanged: (callback) => {
    const listener = (_event, theme) => callback(theme);
    ipcRenderer.on('window-theme-changed', listener);
    return () => ipcRenderer.removeListener('window-theme-changed', listener);
  }
});

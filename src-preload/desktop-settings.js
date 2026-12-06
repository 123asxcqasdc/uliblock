const {contextBridge, ipcRenderer} = require('electron');

contextBridge.exposeInMainWorld('DesktopSettingsPreload', {
  init: () => ipcRenderer.sendSync('init'),
  enumerateMediaDevices: () => ipcRenderer.invoke('enumerate-media-devices'),
  setMicrophone: (microphone) => ipcRenderer.invoke('set-microphone', microphone),
  setCamera: (camera) => ipcRenderer.invoke('set-camera', camera),
  setHardwareAcceleration: (hardwareAcceleration) => ipcRenderer.invoke('set-hardware-acceleration', hardwareAcceleration),
  setBackgroundThrottling: (backgroundThrottling) => ipcRenderer.invoke('set-background-throttling', backgroundThrottling),
  setBypassCORS: (bypassCORS) => ipcRenderer.invoke('set-bypass-cors', bypassCORS),
  setSpellchecker: (spellchecker) => ipcRenderer.invoke('set-spellchecker', spellchecker),
  setExitFullscreenOnEscape: (exitFullscreenOnEscape) => ipcRenderer.invoke('set-exit-fullscreen-on-escape', exitFullscreenOnEscape),
  setRichPresence: (richPresence) => ipcRenderer.invoke('set-rich-presence', richPresence),
  setScratchLinkBridge: (enabled) => ipcRenderer.invoke('set-scratch-link-bridge', enabled),
  openABB: () => ipcRenderer.invoke('open-abb'),
  setCrashDumps: (crashDumps) => ipcRenderer.invoke('set-crash-dumps', crashDumps),
  openUserData: () => ipcRenderer.invoke('open-user-data'),
  openCrashDumps: () => ipcRenderer.invoke('open-crash-dumps'),
  onThemeChanged: (callback) => {
    const listener = (_event, theme) => callback(theme);
    ipcRenderer.on('window-theme-changed', listener);
    return () => ipcRenderer.removeListener('window-theme-changed', listener);
  }
});

const fsPromises = require('fs/promises');
const {app, shell} = require('electron');
const AbstractWindow = require('./abstract');
const DocsWindow = require('./docs');
const {translate, getStrings, getLocale} = require('../l10n');
const {APP_NAME} = require('../brand');
const settings = require('../settings');
const RichPresence = require('../rich-presence');
const scratchLinkBridge = require('../scratch-link-bridge');
const ABBWindow = require('./abb');
const {getResolvedWindowTheme, onWindowThemeChanged} = require('../window-theme');

class DesktopSettingsWindow extends AbstractWindow {
  constructor () {
    super();

    const initialTheme = getResolvedWindowTheme();
    if (typeof this.window.setBackgroundColor === 'function') {
      this.window.setBackgroundColor(initialTheme.bgColor || (initialTheme.isDark ? '#121712' : '#f6faf6'));
    }

    this.window.setTitle(`${translate('desktop-settings.title')} - ${APP_NAME}`);
    this.window.setMinimizable(false);
    this.window.setMaximizable(false);

    this.ipc.on('init', (event) => {
      event.returnValue = {
        locale: getLocale(),
        strings: getStrings(),
        theme: getResolvedWindowTheme(),
        settings: {
          microphone: settings.microphone,
          camera: settings.camera,
          hardwareAcceleration: settings.hardwareAcceleration,
          backgroundThrottling: settings.backgroundThrottling,
          bypassCORS: settings.bypassCORS,
          spellchecker: settings.spellchecker,
          exitFullscreenOnEscape: settings.exitFullscreenOnEscape,
          richPresenceAvailable: RichPresence.isAvailable(),
          richPresence: settings.richPresence,
          scratchLinkBridgeSupported: scratchLinkBridge.isSupported(),
          scratchLinkBridge: settings.scratchLinkBridge,
          scratchLinkBridgeStatus: scratchLinkBridge.getStatus(),
          crashDumps: settings.crashDumps
        }
      };
    });

    const unsubscribeTheme = onWindowThemeChanged((theme) => {
      if (!this.window.isDestroyed() && this.window.webContents && !this.window.webContents.isDestroyed()) {
        this.window.webContents.send('window-theme-changed', theme);
      }
    });

    this.window.on('closed', () => {
      unsubscribeTheme();
    });

    this.ipc.handle('set-crash-dumps', async (event, crashDumps) => {
      settings.crashDumps = crashDumps;
      await settings.save();
    });

    this.ipc.handle('enumerate-media-devices', async () => {
      // Imported late due to circular dependencies
      const EditorWindow = require('./editor');
      const anEditorWindow = AbstractWindow.getWindowsByClass(EditorWindow)[0];
      if (!anEditorWindow) {
        // If you change this error message, please make sure to update desktop settings' error handling
        throw new Error('Editor must be open');
      }
      return anEditorWindow.enumerateMediaDevices();
    });

    this.ipc.handle('set-microphone', async (event, microphone) => {
      settings.microphone = microphone;
      await settings.save();
    });

    this.ipc.handle('set-camera', async (event, camera) => {
      settings.camera = camera;
      await settings.save();
    });

    this.ipc.handle('set-hardware-acceleration', async (event, hardwareAcceleration) => {
      settings.hardwareAcceleration = hardwareAcceleration;
      await settings.save();
    });

    this.ipc.handle('set-background-throttling', async (event, backgroundThrottling) => {
      settings.backgroundThrottling = backgroundThrottling;
      AbstractWindow.settingsChanged();
      await settings.save();
    });

    this.ipc.handle('set-bypass-cors', async (event, bypassCORS) => {
      settings.bypassCORS = bypassCORS;
      await settings.save();
    });

    this.ipc.handle('set-spellchecker', async (event, spellchecker) => {
      settings.spellchecker = spellchecker;
      AbstractWindow.settingsChanged();
      await settings.save();
    });

    this.ipc.handle('set-exit-fullscreen-on-escape', async (event, exitFullscreenOnEscape) => {
      settings.exitFullscreenOnEscape = exitFullscreenOnEscape;
      await settings.save();
    });

    this.ipc.handle('set-rich-presence', async (event, richPresence) => {
      settings.richPresence = richPresence;
      if (richPresence) {
        RichPresence.enable();
      } else {
        RichPresence.disable();
      }
      await settings.save();
    });

    this.ipc.handle('set-scratch-link-bridge', async (event, enabled) => {
      scratchLinkBridge.updateConfig({enabled: Boolean(enabled)});
    });

    this.ipc.handle('open-abb', async () => {
      ABBWindow.show();
    });

    this.ipc.handle('open-user-data', async () => {
      shell.showItemInFolder(app.getPath('userData'));
    });

    this.ipc.handle('open-crash-dumps', async () => {
      const crashDumps = app.getPath('crashDumps');
      // folder may not exist yet if setting was just turned on but app not restarted yet
      await fsPromises.mkdir(crashDumps, {
        recursive: true
      });
      shell.showItemInFolder(crashDumps);
    });

    this.loadURL('tw-desktop-settings://./desktop-settings.html');
  }

  getDimensions () {
    return {
      width: 550,
      height: 500
    };
  }

  getPreload () {
    return 'desktop-settings';
  }

  isPopup () {
    return true;
  }

  openLink (url) {
    if (!DocsWindow.tryOpen(url)) {
      super.openLink(url);
    }
  }

  static show () {
    const window = AbstractWindow.singleton(DesktopSettingsWindow);
    window.show();
  }
}

module.exports = DesktopSettingsWindow;

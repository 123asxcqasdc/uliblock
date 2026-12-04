const AbstractWindow = require('./abstract');
const {APP_NAME} = require('../brand');
const {getLocale} = require('../l10n');
const scratchLinkBridge = require('../scratch-link-bridge');
const {getResolvedWindowTheme, onWindowThemeChanged} = require('../window-theme');

/** @type {ABBPickerWindow | null} */
let activePickerWindow = null;

class ABBPickerWindow extends AbstractWindow {
  /**
   * @param {Electron.BrowserWindow | null} parentWindow
   * @param {{sessionId: string, mode?: string}} options
   */
  constructor (parentWindow, options) {
    super(parentWindow ? {parentWindow} : {});

    const initialTheme = getResolvedWindowTheme();
    if (typeof this.window.setBackgroundColor === 'function') {
      this.window.setBackgroundColor(initialTheme.isDark ? '#121712' : '#f6faf6');
    }

    this.sessionId = String(options.sessionId || '');
    this.mode = String(options.mode || 'ble');
    this.finished = false;
    this.resolvedByUser = false;

    const locale = String(getLocale() || 'en');
    const isRu = locale.toLowerCase().startsWith('ru');

    const getPickerDevices = () => {
      const devices = scratchLinkBridge.getDevices(this.sessionId);
      return Array.isArray(devices) ? devices.filter((d) => d.visibleInPicker) : [];
    };

    const pushUpdate = () => {
      if (!this.window.isDestroyed() && this.window.webContents && !this.window.webContents.isDestroyed()) {
        this.window.webContents.send('abb-picker:devices-updated', {
          devices: getPickerDevices(),
          config: scratchLinkBridge.getConfig()
        });
      }
    };

    this.onSessionsChanged = () => {
      pushUpdate();
    };

    this.onStatusChanged = () => {
      pushUpdate();
    };

    this.onPickerResolved = (info) => {
      if (info && info.sessionId === this.sessionId) {
        this.resolvedByUser = true;
        this.finish(true);
      }
    };

    this.onPickerCancelled = (info) => {
      if (info && info.sessionId === this.sessionId) {
        this.resolvedByUser = true;
        this.finish(false);
      }
    };

    this.onParentClosed = () => {
      this.finish(false);
    };

    scratchLinkBridge.on('sessions-changed', this.onSessionsChanged);
    scratchLinkBridge.on('status-changed', this.onStatusChanged);
    scratchLinkBridge.on('picker-resolved', this.onPickerResolved);
    scratchLinkBridge.on('picker-cancelled', this.onPickerCancelled);

    if (this.parentWindow) {
      this.parentWindow.once('closed', this.onParentClosed);
    }

    this.unsubscribeTheme = onWindowThemeChanged((theme) => {
      if (!this.window.isDestroyed() && this.window.webContents && !this.window.webContents.isDestroyed()) {
        this.window.webContents.send('window-theme-changed', theme);
      }
    });

    this.ipc.on('abb-picker:init', (event) => {
      event.returnValue = {
        appName: APP_NAME,
        locale,
        sessionId: this.sessionId,
        mode: this.mode,
        config: scratchLinkBridge.getConfig(),
        devices: getPickerDevices(),
        theme: getResolvedWindowTheme()
      };
    });

    this.ipc.handle('abb-picker:select', async (_event, peripheralId) => {
      const cleanId = typeof peripheralId === 'string' ? peripheralId : '';
      if (!cleanId) return;
      this.resolvedByUser = true;
      try {
        await scratchLinkBridge.selectDevice(this.sessionId, cleanId);
      } finally {
        this.finish(true);
      }
    });

    this.ipc.handle('abb-picker:rescan', async () => {
      try {
        await scratchLinkBridge.rescan(this.sessionId);
      } catch (_e) {
        // ignore if session already ended
      }
    });

    this.ipc.handle('abb-picker:cancel', () => {
      this.finish(false);
    });

    this.window.on('close', () => {
      this.finish(false);
    });

    this.window.setTitle(
      isRu ? `Подключение Bluetooth-устройства — ${APP_NAME}` : `Connect Bluetooth Device — ${APP_NAME}`
    );
    this.loadURL('tw-abb-picker://./abb-picker.html');
    this.show();
  }

  show () {
    if (!this.window.isDestroyed()) {
      if (this.window.isMinimized()) {
        this.window.restore();
      }
      this.window.show();
      this.window.focus();
    }
  }

  cleanup () {
    scratchLinkBridge.off('sessions-changed', this.onSessionsChanged);
    scratchLinkBridge.off('status-changed', this.onStatusChanged);
    scratchLinkBridge.off('picker-resolved', this.onPickerResolved);
    scratchLinkBridge.off('picker-cancelled', this.onPickerCancelled);
    if (typeof this.unsubscribeTheme === 'function') {
      this.unsubscribeTheme();
      this.unsubscribeTheme = null;
    }

    if (this.parentWindow && typeof this.parentWindow.removeListener === 'function') {
      this.parentWindow.removeListener('closed', this.onParentClosed);
    }
    if (activePickerWindow === this) {
      activePickerWindow = null;
    }
  }

  finish (resolved) {
    if (this.finished) return;
    this.finished = true;
    this.cleanup();

    if (!resolved && !this.resolvedByUser) {
      scratchLinkBridge.cancelPicker(this.sessionId).catch(() => {});
    }

    if (!this.window.isDestroyed()) {
      this.window.destroy();
    }
  }

  getDimensions () {
    return {
      width: 470,
      height: 430
    };
  }

  getPreload () {
    return 'abb-picker';
  }

  isPopup () {
    return true;
  }

  /**
   * Opens (or focuses) the compact Bluetooth device picker window for an active Uli ABB session.
   * @param {Electron.BrowserWindow | null} parentWindow
   * @param {{sessionId: string, mode?: string}} options
   * @returns {ABBPickerWindow}
   */
  static openForSession (parentWindow, options) {
    const sessionId = String((options && options.sessionId) || '');
    if (activePickerWindow && !activePickerWindow.finished && !activePickerWindow.window.isDestroyed()) {
      if (activePickerWindow.sessionId === sessionId) {
        activePickerWindow.show();
        return activePickerWindow;
      }
      activePickerWindow.finish(false);
    }
    activePickerWindow = new ABBPickerWindow(parentWindow, options || {});
    return activePickerWindow;
  }
}

module.exports = ABBPickerWindow;

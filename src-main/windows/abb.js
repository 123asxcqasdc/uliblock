const fsPromises = require('fs/promises');
const path = require('path');
const {dialog} = require('electron');
const AbstractWindow = require('./abstract');
const {translate, getStrings, getLocale} = require('../l10n');
const {APP_NAME} = require('../brand');
const scratchLinkBridge = require('../scratch-link-bridge');
const {matchesDeviceFilterRule} = require('../abb-filter');
const {getResolvedWindowTheme, onWindowThemeChanged} = require('../window-theme');

class ABBWindow extends AbstractWindow {
  constructor () {
    super();

    const initialTheme = getResolvedWindowTheme();
    if (typeof this.window.setBackgroundColor === 'function') {
      this.window.setBackgroundColor(initialTheme.isDark ? '#111611' : '#f5f9f5');
    }

    this.window.setTitle(`${translate('abb.title')} - ${APP_NAME}`);
    this.requestedTab = 'devices';

    this.ipc.on('abb/init', (event) => {
      event.returnValue = {
        locale: getLocale(),
        strings: getStrings(),
        status: scratchLinkBridge.getStatus(),
        logs: scratchLinkBridge.getLogs({limit: 500}).logs,
        initialTab: this.requestedTab,
        theme: getResolvedWindowTheme()
      };
    });

    this.ipc.handle('abb/get-status', () => scratchLinkBridge.getStatus());

    this.ipc.handle('abb/get-logs', (_event, options) => scratchLinkBridge.getLogs(options || {}));

    this.ipc.handle('abb/clear-logs', () => scratchLinkBridge.clearLogs());

    this.ipc.handle('abb/update-config', (_event, patch) => scratchLinkBridge.updateConfig(patch || {}));

    this.ipc.handle('abb/select-device', (_event, {sessionId, peripheralId}) =>
      scratchLinkBridge.selectDevice(sessionId, peripheralId)
    );

    this.ipc.handle('abb/cancel-picker', (_event, sessionId) =>
      scratchLinkBridge.cancelPicker(sessionId)
    );

    this.ipc.handle('abb/rescan', (_event, sessionId) =>
      scratchLinkBridge.rescan(sessionId)
    );

    this.ipc.handle('abb/disconnect-session', (_event, sessionId) =>
      scratchLinkBridge.disconnectSession(sessionId)
    );

    this.ipc.handle('abb/test-filter', (_event, {rule, sampleName}) =>
      matchesDeviceFilterRule({name: sampleName || ''}, rule || '')
    );

    this.ipc.handle('abb/export-logs', async () => {
      const result = await dialog.showSaveDialog(this.window, {
        title: translate('abb.export-logs-title'),
        defaultPath: `uli-abb-logs-${new Date().toISOString().replace(/[:.]/g, '-')}.json`,
        filters: [
          {name: 'JSON Log', extensions: ['json']},
          {name: 'Text Log', extensions: ['txt']}
        ]
      });
      if (result.canceled || !result.filePath) {
        return {saved: false};
      }
      const logs = scratchLinkBridge.getLogs().logs;
      const ext = path.extname(result.filePath).toLowerCase();
      let content;
      if (ext === '.txt') {
        content = logs.map((entry) => {
          const dataStr = entry.data ? ` ${JSON.stringify(entry.data)}` : '';
          return `[${entry.iso}] [${entry.level.toUpperCase()}] [${entry.source}]${entry.sessionId ? ` [${entry.sessionId}]` : ''} ${entry.message}${dataStr}`;
        }).join('\n');
      } else {
        content = JSON.stringify({
          exportedAt: new Date().toISOString(),
          status: scratchLinkBridge.getStatus(),
          logs
        }, null, 2);
      }
      await fsPromises.writeFile(result.filePath, content, 'utf8');
      return {saved: true, filePath: result.filePath};
    });

    const safeSend = (channel, payload) => {
      if (!this.window.isDestroyed() && !this.window.webContents.isDestroyed()) {
        this.window.webContents.send(channel, payload);
      }
    };

    const onLog = (entry) => safeSend('abb/log', entry);
    const onLogsCleared = () => safeSend('abb/logs-cleared');
    const onStatusChanged = (status) => safeSend('abb/status-changed', status);
    const onSessionsChanged = (sessions) => safeSend('abb/sessions-changed', sessions);
    const unsubscribeTheme = onWindowThemeChanged((theme) => safeSend('window-theme-changed', theme));

    scratchLinkBridge.on('log', onLog);
    scratchLinkBridge.on('logs-cleared', onLogsCleared);
    scratchLinkBridge.on('status-changed', onStatusChanged);
    scratchLinkBridge.on('sessions-changed', onSessionsChanged);

    this.window.on('closed', () => {
      scratchLinkBridge.off('log', onLog);
      scratchLinkBridge.off('logs-cleared', onLogsCleared);
      scratchLinkBridge.off('status-changed', onStatusChanged);
      scratchLinkBridge.off('sessions-changed', onSessionsChanged);
      unsubscribeTheme();
      if (scratchLinkBridge.activePickerSessionId) {
        scratchLinkBridge.cancelPicker(scratchLinkBridge.activePickerSessionId).catch(() => {});
      }
    });

    this.loadURL('tw-abb://./abb.html');
  }

  getDimensions () {
    return {
      width: 780,
      height: 620
    };
  }

  getPreload () {
    return 'abb';
  }

  isPopup () {
    return false;
  }

  setRequestedTab (tab) {
    this.requestedTab = tab;
    if (!this.window.isDestroyed() && !this.window.webContents.isDestroyed()) {
      this.window.webContents.send('abb/focus-tab', tab);
    }
  }

  static show (options = {}) {
    const window = AbstractWindow.singleton(ABBWindow);
    if (options.focusTab) {
      window.setRequestedTab(options.focusTab);
    }
    window.show();
    return window;
  }

  static showForPicker () {
    return ABBWindow.show({focusTab: 'devices'});
  }
}

module.exports = ABBWindow;

const fsPromises = require('fs/promises');
const path = require('path')
const AbtractWindow = require('./abstract');
const settings = require('../settings');
const askForMediaAccess = require('../media-permissions');
const SecurityPromptWindow = require('./security-prompt');
const {extensionCache} = require('../extension-cache');
const scratchLinkBridge = require('../scratch-link-bridge');
const ABBWindow = require('./abb');
const {
  getDeferredUpdateSnapshot,
  onDeferredUpdateProgress,
  dismissDeferredUpdateError
} = require('../auto-updater');
const {setUiTheme} = require('../window-theme');

const listLocalFiles = async () => {
  const files = await fsPromises.readdir(path.join(__dirname, '../../dist-library-files/'));
  return files.map(filename => filename.replace('.br', ''));
};

let cached = null;
const listLocalFilesCached = () => {
  if (!cached) {
    cached = listLocalFiles()
      .catch((error) => {
        console.error(error);
        return [];
      });
  }
  return cached;
};

/**
 * @param {string} url
 * @returns {string|null} eg. "https:" or null if invalid URL
 */
const getProtocol = url => {
  try {
    return new URL(url).protocol;
  } catch (e) {
    return null;
  }
};

const WEB_PROTOCOLS = ['http:', 'https:'];

class ProjectRunningWindow extends AbtractWindow {
  constructor (options = {}) {
    super(options);

    this.ipc.handle('abb:get-status', () => scratchLinkBridge.getStatus());
    this.ipc.handle('abb:get-config', () => scratchLinkBridge.getConfig());
    this.ipc.handle('abb:update-config', (_event, patch) => scratchLinkBridge.updateConfig(patch || {}));
    this.ipc.handle('abb:get-logs', (_event, opts) => scratchLinkBridge.getLogs(opts || {}));
    this.ipc.handle('abb:clear-logs', () => scratchLinkBridge.clearLogs());
    this.ipc.handle('abb:get-devices', (_event, sessionId) => scratchLinkBridge.getDevices(sessionId || null));
    this.ipc.handle('abb:select-device', (_event, {sessionId, peripheralId}) =>
      scratchLinkBridge.selectDevice(sessionId, peripheralId)
    );
    this.ipc.handle('abb:cancel-picker', (_event, sessionId) => scratchLinkBridge.cancelPicker(sessionId));
    this.ipc.handle('abb:rescan', (_event, sessionId) => scratchLinkBridge.rescan(sessionId));
    this.ipc.handle('abb:request-device', (_event, opts) => scratchLinkBridge.requestDevice(opts || {}));
    this.ipc.handle('abb:open-window', (_event, opts) => {
      ABBWindow.show(opts || {});
      return true;
    });
    this.ipc.handle('update:get-deferred-state', () => getDeferredUpdateSnapshot());
    this.ipc.handle('update:dismiss-deferred-error', () => dismissDeferredUpdateError());
    this.ipc.handle('theme:sync', (_event, payload) => setUiTheme(payload));

    const safeSend = (channel, payload) => {
      if (!this.window.isDestroyed() && !this.window.webContents.isDestroyed()) {
        this.window.webContents.send(channel, payload);
      }
    };

    const onLog = (entry) => safeSend('abb:log', entry);
    const onStatus = (status) => safeSend('abb:status-changed', status);
    const onSessions = (sessions) => safeSend('abb:sessions-changed', sessions);
    const onPickerCancelled = (info) => safeSend('abb:picker-cancelled', info);
    const onPickerResolved = (info) => safeSend('abb:picker-resolved', info);
    const unsubscribeDeferredUpdate = onDeferredUpdateProgress((snapshot) => {
      safeSend('update:deferred-progress', snapshot);
    });

    scratchLinkBridge.on('log', onLog);
    scratchLinkBridge.on('status-changed', onStatus);
    scratchLinkBridge.on('sessions-changed', onSessions);
    scratchLinkBridge.on('picker-cancelled', onPickerCancelled);
    scratchLinkBridge.on('picker-resolved', onPickerResolved);

    this.window.on('closed', () => {
      scratchLinkBridge.off('log', onLog);
      scratchLinkBridge.off('status-changed', onStatus);
      scratchLinkBridge.off('sessions-changed', onSessions);
      scratchLinkBridge.off('picker-cancelled', onPickerCancelled);
      scratchLinkBridge.off('picker-resolved', onPickerResolved);
      unsubscribeDeferredUpdate();
    });
  }

  handlePermissionCheck (permission, details) {
    return (
      // Autoplay audio and media device enumeration
      permission === 'media' ||

      // Entering fullscreen with enhanced fullscreen addon
      permission === 'window-placement' ||

      // Notifications extension
      // Actually displaying notifications also requires handlePermissionRequest check
      permission === 'notifications' ||

      // Custom fonts menu
      permission === 'local-fonts' ||

      // Web Serial API (Arduino, ESP32, etc.)
      permission === 'serial' ||

      // Web Bluetooth API
      permission === 'bluetooth' ||
      permission === 'bluetoothScanning'
    );
  }

  async handlePermissionRequest (permission, details) {
    // Attempting to record video or audio
    if (permission === 'media') {
      // mediaTypes is not guaranteed to exist
      const mediaTypes = details.mediaTypes || [];
      for (const mediaType of mediaTypes) {
        const hasPermission = await askForMediaAccess(this.window, mediaType);
        if (!hasPermission) {
          return false;
        }
      }
      return true;
    }

    // Clipboard extension
    if (permission === 'clipboard-read') {
      return SecurityPromptWindow.requestReadClipboard(this.window);
    }

    // Notifications extension
    if (permission === 'notifications') {
      return SecurityPromptWindow.requestNotifications(this.window);
    }

    return (
      // Enhanced fullscreen addon
      permission === 'fullscreen' ||

      // Pointerlock extension and experiment
      permission === 'pointerLock' ||

      // Clipboard extension
      // Writing is safer than reading
      permission === 'clipboard-sanitized-write' ||

      // Wake Lock extension
      permission === 'screen-wake-lock' ||

      // Backpack, restore points want persistent storage
      permission === 'persistent-storage' ||

      // Web Serial API (Arduino, ESP32, etc.)
      permission === 'serial' ||

      // Web Bluetooth API
      permission === 'bluetooth' ||
      permission === 'bluetoothScanning'
    );
  }

  onBeforeRequest (details, callback) {
    if (details.resourceType === 'cspReport' || details.resourceType === 'ping') {
      return callback({
        cancel: true
      });
    }

    const parsed = new URL(details.url);

    if (parsed.origin === 'https://cdn.assets.scratch.mit.edu' || parsed.origin === 'https://assets.scratch.mit.edu') {
      const match = parsed.href.match(/[0-9a-f]{32}\.\w{3}/i);
      if (match) {
        const md5ext = match[0];
        return listLocalFilesCached().then((localLibraryFiles) => {
          if (localLibraryFiles.includes(md5ext)) {
            return callback({
              redirectURL: `tw-library://./${md5ext}`
            });
          }
          callback({});
        });
      }
    }

    if (parsed.origin === 'https://extensions.turbowarp.org') {
      return callback({
        // pathname always has a leading / already
        redirectURL: `tw-extensions://.${parsed.pathname}`
      });
    }

    const cachedCommunityRedirect = extensionCache.getRedirectUrlForCachedExtension(details.url);
    if (cachedCommunityRedirect) {
      return callback({
        redirectURL: cachedCommunityRedirect
      });
    }

    super.onBeforeRequest(details, callback);
  }

  onBeforeSendHeaders (details, callback) {
    const parsed = new URL(details.url);

    if (WEB_PROTOCOLS.includes(parsed.protocol)) {
      // Some third-party APIs (eg. YouTube embeds) require a non-empty referer header.
      // The website being contacted already receives "turbowarp-desktop/x.y.z" in the user-agent so this isn't
      // revealing any metadata that they couldn't already have access to.
      return callback({
        requestHeaders: {
          ...details.requestHeaders,
          referer: 'https://desktop.turbowarp.org/referer.html'
        }
      });
    }

    callback({});
  }

  onHeadersReceived (details, callback) {
    if (
      settings.bypassCORS &&
      // Don't give extra powers when fetching our custom protocols
      WEB_PROTOCOLS.includes(getProtocol(details.url))
    ) {
      const newHeaders = {};

      const isMainFrame = details.frame === this.window.webContents.mainFrame;
      if (isMainFrame) {
        newHeaders['access-control-allow-origin'] = '*';
      }

      for (const [key, headers] of Object.entries(details.responseHeaders)) {
        switch (key.toLowerCase()) {
          case 'access-control-allow-origin':
            if (isMainFrame) {
              // Above we forced this header to be *, so ignore any other value
            } else {
              newHeaders[key] = headers;
            }
            break;

          // Remove x-frame-options so that embedding is allowed
          case 'x-frame-options':
            break;

          // Modify CSP frame-ancestors to allow embedding
          // We modify the report-only header to reduce console spam
          case 'content-security-policy':
          case 'content-security-policy-report-only': {
            // We try to add allowed origins rather than completely remove/replace to reduce possible security impact.
            const extraFrameAncestors = this.protocol ? this.protocol : null;
            if (extraFrameAncestors) {
              // Note that frame-ancestors does not fall back to default-src.
              // Regex based on ABNF from https://www.w3.org/TR/CSP3/#grammardef-serialized-policy
              newHeaders[key] = headers.map(csp => (
                csp.replace(
                  /((?:;[\x09\x0A\x0C\x0D\x20]*)?frame-ancestors[\x09\x0A\x0C\x0D\x20]+)([^;,]+)/ig,
                  (_, directiveName, directiveValue) => `${directiveName}${directiveValue} ${extraFrameAncestors}`
                )
              ));
            }
            break;  
          }

          default:
            newHeaders[key] = headers;
            break;
        }
      }

      return callback({
        responseHeaders: newHeaders
      });
    }

    super.onHeadersReceived(details, callback);
  }

  handleWindowOpen (details) {
    const parsed = new URL(details.url);
    if (parsed.protocol === 'data:') {
      // Imported lazily due to circular dependencies
      const DataPreviewWindow = require('./data-preview');
      DataPreviewWindow.open(this.window, details.url);

      return {
        action: 'deny'
      };
    }

    return super.handleWindowOpen(details);
  }
}

module.exports = ProjectRunningWindow;

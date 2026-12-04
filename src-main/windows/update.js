const AbstractWindow = require('./abstract');
const {getLocale, getStrings} = require('../l10n');
const {APP_NAME} = require('../brand');
const openExternal = require('../open-external');
const {startSelfUpdate, scheduleUpdateAfterWork} = require('../auto-updater');
const {getResolvedWindowTheme, onWindowThemeChanged} = require('../window-theme');

let openUpdateWindow = null;

class UpdateWindow extends AbstractWindow {
  constructor ({currentVersion, latestVersion, tag, releaseUrl, releaseNotes}) {
    super();

    const initialTheme = getResolvedWindowTheme();
    if (typeof this.window.setBackgroundColor === 'function') {
      this.window.setBackgroundColor(initialTheme.isDark ? '#121712' : '#f6faf6');
    }

    openUpdateWindow = this;
    this.isUpdating = false;
    this.isDeferred = false;

    const isRu = String(getLocale() || '').toLowerCase().startsWith('ru');
    this.window.setTitle(isRu ? `Обновление ${APP_NAME}` : `${APP_NAME} Update`);

    this.ipc.on('get-strings', (event) => {
      event.returnValue = {
        appName: APP_NAME,
        locale: getLocale(),
        strings: getStrings(),
        theme: getResolvedWindowTheme()
      };
    });

    this.ipc.on('get-info', (event) => {
      event.returnValue = {
        currentVersion,
        latestVersion,
        tag: tag || `v${latestVersion}`,
        releaseUrl: releaseUrl || `https://github.com/123asxcqasdc/uliblock/releases/tag/v${latestVersion}`,
        releaseNotes: releaseNotes || '',
        platform: process.platform
      };
    });

    const sendProgress = (payload) => {
      if (!this.window.isDestroyed()) {
        this.window.webContents.send('update-progress', payload);
      }
    };

    const unsubscribeTheme = onWindowThemeChanged((theme) => {
      if (!this.window.isDestroyed() && this.window.webContents && !this.window.webContents.isDestroyed()) {
        this.window.webContents.send('window-theme-changed', theme);
      }
    });

    this.ipc.handle('start-update', async () => {
      if (this.isUpdating) {
        return {ok: true};
      }
      this.isUpdating = true;

      try {
        await startSelfUpdate({
          version: latestVersion,
          tag: tag || `v${latestVersion}`,
          onStatus: (status) => {
            sendProgress({status});
          },
          onProgress: (progress) => {
            sendProgress(progress);
          }
        });
        return {ok: true};
      } catch (err) {
        this.isUpdating = false;
        const message = err && err.message ? err.message : String(err);
        sendProgress({error: message});
        return {ok: false, error: message};
      }
    });

    this.ipc.handle('schedule-update-after-work', () => {
      if (this.isUpdating || this.isDeferred) {
        if (!this.window.isDestroyed()) {
          this.window.destroy();
        }
        return {ok: true, closed: true};
      }
      this.isDeferred = true;

      scheduleUpdateAfterWork({
        version: latestVersion,
        tag: tag || `v${latestVersion}`
      }).catch((err) => {
        console.error('Deferred update download failed:', err);
      });

      if (!this.window.isDestroyed()) {
        this.window.destroy();
      }
      return {ok: true, closed: true};
    });

    this.ipc.handle('open-release-page', () => {
      openExternal(releaseUrl || `https://github.com/123asxcqasdc/uliblock/releases/tag/v${latestVersion}`);
    });

    const ignore = (permanently) => {
      if (!permanently) {
        // User clicked "Later" or closed the window: check again on next launch.
        return;
      }
      // 3000 ought to be enough years into the future...
      const until = new Date(3000, 0, 0);
      const {ignoreUpdate} = require('../update-checker');
      ignoreUpdate(latestVersion, until);
    };

    this.ipc.handle('ignore', (event, permanently) => {
      if (this.isUpdating) {
        return;
      }
      if (!this.isDeferred) {
        ignore(Boolean(permanently));
      }
      this.window.destroy();
    });

    this.window.on('closed', () => {
      unsubscribeTheme();
      if (openUpdateWindow === this) {
        openUpdateWindow = null;
      }
    });

    this.window.webContents.on('did-finish-load', () => {
      this.show();
    });

    this.loadURL('tw-update://./update.html');
  }

  getDimensions () {
    return {
      width: 640,
      height: 500
    };
  }

  getPreload () {
    return 'update';
  }

  isPopup () {
    return true;
  }

  static isOpen () {
    return Boolean(openUpdateWindow && !openUpdateWindow.window.isDestroyed());
  }

  static closeIfOpen () {
    if (openUpdateWindow && !openUpdateWindow.window.isDestroyed()) {
      openUpdateWindow.window.destroy();
    }
  }

  static updateAvailable (details) {
    if (UpdateWindow.isOpen()) {
      openUpdateWindow.window.focus();
      return;
    }
    new UpdateWindow(details);
  }
}

module.exports = UpdateWindow;

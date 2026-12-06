const AbstractWindow = require('./abstract');
const DesktopSettingsWindow = require('./desktop-settings');
const {translate, getLocale} = require('../l10n');
const {APP_NAME} = require('../brand');
const {getResolvedWindowTheme, onWindowThemeChanged} = require('../window-theme');

class PrivacyWindow extends AbstractWindow {
  constructor () {
    super();

    const initialTheme = getResolvedWindowTheme();
    if (typeof this.window.setBackgroundColor === 'function') {
      this.window.setBackgroundColor(initialTheme.bgColor || (initialTheme.isDark ? '#121712' : '#f6faf6'));
    }

    this.ipc.on('init', (e) => {
      e.returnValue = {
        locale: getLocale(),
        theme: getResolvedWindowTheme()
      };
    });

    this.ipc.handle('open-desktop-settings', () => {
      DesktopSettingsWindow.show();
    });

    const unsubscribeTheme = onWindowThemeChanged((theme) => {
      if (!this.window.isDestroyed() && this.window.webContents && !this.window.webContents.isDestroyed()) {
        this.window.webContents.send('window-theme-changed', theme);
      }
    });

    this.window.on('closed', () => {
      unsubscribeTheme();
    });

    this.window.setTitle(`${translate('privacy-policy')} - ${APP_NAME}`);
    this.window.setMinimizable(false);
    this.window.setMaximizable(false);
    this.loadURL('tw-privacy://./privacy.html');
  }

  getDimensions () {
    return {
      width: 800,
      height: 700
    };
  }

  getPreload () {
    return 'privacy';
  }

  isPopup () {
    return true;
  }

  static show () {
    const window = AbstractWindow.singleton(PrivacyWindow);
    window.show();
  }
}

module.exports = PrivacyWindow;

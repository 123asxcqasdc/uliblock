const AbstractWindow = require('./abstract');
const {translate} = require('../l10n');
const {PLATFORM_NAME} = require('../brand');

/**
 * @param {string} url
 * @returns {string|null} Normalized https://docs.turbowarp.org/... URL, or null if not a documentation URL
 */
const getDocsURL = (url) => {
  let parsed;
  try {
    parsed = new URL(url);
  } catch (e) {
    return null;
  }

  if (parsed.protocol !== 'https:' || parsed.host !== 'docs.turbowarp.org') {
    return null;
  }

  return parsed.toString();
};

class DocsWindow extends AbstractWindow {
  /**
   * @param {string} url https://docs.turbowarp.org/... URL
   */
  constructor (url) {
    super();

    const title = translate('documentation.title').replace('{APP_NAME}', PLATFORM_NAME);
    this.window.setTitle(title);

    this.window.on('page-title-updated', (event, newTitle) => {
      event.preventDefault();

      // Page titles will be like "Cloud Variables | TurboWarp Documentation"
      // Replace the last part with the translated string from desktop app resources
      const pageTitle = newTitle.split(' | ')[0];
      this.window.setTitle(`${pageTitle} - ${title}`);
    });

    this.loadURL(url);
  }

  getDimensions () {
    return {
      width: 1000,
      height: 750
    };
  }

  getBackgroundColor () {
    return '#131313';
  }

  handleWillNavigate (event, url) {
    if (!getDocsURL(url)) {
      super.handleWillNavigate(event, url);
    }
  }

  openLink (url) {
    const docsURL = getDocsURL(url);
    if (docsURL) {
      this.loadURL(docsURL);
      return;
    }

    super.openLink(url);
  }

  reload () {
    if (getDocsURL(this.window.webContents.getURL())) {
      this.window.webContents.reload();
    } else {
      super.reload();
    }
  }

  handlePermissionCheck (permission, details) {
    return (
      super.handlePermissionCheck(permission, details) ||
      // Copy buttons on code blocks
      permission === 'clipboard-sanitized-write'
    );
  }

  async handlePermissionRequest (permission, details) {
    return permission === 'clipboard-sanitized-write';
  }

  /**
   * Open a documentation URL in the app's embedded docs browser window, reusing an existing window if open.
   * @param {string} url Any URL
   * @returns {boolean} true if the URL was a documentation URL and was opened in the app
   */
  static tryOpen (url) {
    const docsURL = getDocsURL(url);
    if (!docsURL) {
      return false;
    }

    const existingWindow = AbstractWindow.getWindowsByClass(DocsWindow)[0];
    if (existingWindow) {
      existingWindow.loadURL(docsURL);
      existingWindow.show();
    } else {
      const newWindow = new DocsWindow(docsURL);
      newWindow.show();
    }
    return true;
  }
}

module.exports = DocsWindow;

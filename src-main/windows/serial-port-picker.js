const AbstractWindow = require('./abstract');
const {APP_NAME} = require('../brand');
const {getLocale} = require('../l10n');
const {getResolvedWindowTheme, onWindowThemeChanged} = require('../window-theme');

/** @type {WeakMap<Electron.BrowserWindow, SerialPortPickerWindow>} */
const activePickersByParent = new WeakMap();

const serializePort = (port) => ({
  portId: String((port && port.portId) || ''),
  portName: String((port && port.portName) || ''),
  displayName: String((port && port.displayName) || ''),
  vendorId: String((port && port.vendorId) || ''),
  productId: String((port && port.productId) || ''),
  usbDriverName: String((port && port.usbDriverName) || ''),
  serialNumber: String((port && port.serialNumber) || '')
});

class SerialPortPickerWindow extends AbstractWindow {
  /**
   * @param {Electron.BrowserWindow} parentWindow
   * @param {Electron.Session} session
   * @param {Electron.SerialPort[]} initialPorts
   * @param {(portId: string) => void} callback
   */
  constructor (parentWindow, session, initialPorts, callback) {
    super({
      parentWindow
    });

    const initialTheme = getResolvedWindowTheme();
    if (typeof this.window.setBackgroundColor === 'function') {
      this.window.setBackgroundColor(initialTheme.isDark ? '#121712' : '#f6faf6');
    }

    this.session = session;
    this.callback = callback;
    this.finished = false;
    this.ports = Array.isArray(initialPorts) ? initialPorts.map(serializePort).filter((p) => p.portId) : [];

    const locale = String(getLocale() || 'en');
    const isRu = locale.toLowerCase().startsWith('ru');

    this.onSerialPortAdded = (_event, port) => {
      const serialized = serializePort(port);
      if (!serialized.portId || this.ports.some((p) => p.portId === serialized.portId)) {
        return;
      }
      this.ports.push(serialized);
      this.pushPortsUpdate();
    };

    this.onSerialPortRemoved = (_event, port) => {
      const portId = port && port.portId ? String(port.portId) : '';
      if (!portId) return;
      const next = this.ports.filter((p) => p.portId !== portId);
      if (next.length !== this.ports.length) {
        this.ports = next;
        this.pushPortsUpdate();
      }
    };

    this.onParentClosed = () => {
      this.finish('');
    };

    if (this.session) {
      this.session.on('serial-port-added', this.onSerialPortAdded);
      this.session.on('serial-port-removed', this.onSerialPortRemoved);
    }
    if (this.parentWindow) {
      this.parentWindow.once('closed', this.onParentClosed);
      activePickersByParent.set(this.parentWindow, this);
    }

    this.unsubscribeTheme = onWindowThemeChanged((theme) => {
      if (!this.window.isDestroyed() && this.window.webContents && !this.window.webContents.isDestroyed()) {
        this.window.webContents.send('window-theme-changed', theme);
      }
    });

    this.ipc.on('init', (event) => {
      event.returnValue = {
        appName: APP_NAME,
        locale,
        ports: this.ports,
        theme: getResolvedWindowTheme()
      };
    });

    this.ipc.handle('select', (_event, portId) => {
      const cleanId = typeof portId === 'string' ? portId : '';
      this.finish(cleanId);
    });

    this.ipc.handle('cancel', () => {
      this.finish('');
    });

    this.window.on('close', () => {
      this.finish('');
    });

    this.window.setTitle(
      isRu ? `Выбор последовательного порта — ${APP_NAME}` : `Select Serial Port — ${APP_NAME}`
    );
    this.loadURL('tw-serial-port-picker://./serial-port-picker.html');
    this.show();
  }

  pushPortsUpdate () {
    if (!this.window.isDestroyed() && this.window.webContents && !this.window.webContents.isDestroyed()) {
      this.window.webContents.send('ports-updated', this.ports);
    }
  }

  cleanup () {
    if (this.session) {
      this.session.removeListener('serial-port-added', this.onSerialPortAdded);
      this.session.removeListener('serial-port-removed', this.onSerialPortRemoved);
    }
    if (this.parentWindow) {
      if (typeof this.parentWindow.removeListener === 'function') {
        this.parentWindow.removeListener('closed', this.onParentClosed);
      }
      if (activePickersByParent.get(this.parentWindow) === this) {
        activePickersByParent.delete(this.parentWindow);
      }
    }
    if (typeof this.unsubscribeTheme === 'function') {
      this.unsubscribeTheme();
      this.unsubscribeTheme = null;
    }
  }

  finish (selectedPortId) {
    if (this.finished) return;
    this.finished = true;
    this.cleanup();

    try {
      this.callback(selectedPortId || '');
    } catch (_e) {
      // ignore callback errors
    }

    if (!this.window.isDestroyed()) {
      this.window.destroy();
    }
  }

  getDimensions () {
    return {
      width: 470,
      height: 410
    };
  }

  getPreload () {
    return 'serial-port-picker';
  }

  isPopup () {
    return true;
  }

  /**
   * Opens a serial port picker dialog for `parentWindow` and invokes `callback(portId)`.
   * If a picker is already open for `parentWindow`, focuses it and cancels the duplicate request.
   * @param {Electron.BrowserWindow} parentWindow
   * @param {Electron.Session} session
   * @param {Electron.SerialPort[]} portList
   * @param {(portId: string) => void} callback
   */
  static selectPort (parentWindow, session, portList, callback) {
    if (parentWindow && activePickersByParent.has(parentWindow)) {
      const existing = activePickersByParent.get(parentWindow);
      if (existing && !existing.finished && !existing.window.isDestroyed()) {
        existing.show();
        callback('');
        return existing;
      }
    }
    return new SerialPortPickerWindow(parentWindow, session, portList, callback);
  }
}

module.exports = SerialPortPickerWindow;

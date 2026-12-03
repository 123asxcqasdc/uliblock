const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const {EventEmitter} = require('events');
const {spawn} = require('child_process');
const settings = require('./settings');
const {parseDeviceFilterRule, matchesDeviceFilterRule} = require('./abb-filter');
const packageJSON = require('../package.json');

const BRIDGE_HOST = '127.0.0.1';
const BRIDGE_PORT = 20112;
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_LOG_ENTRIES = 1000;
const AUTO_PICK_SINGLE_DELAY_MS = 1800;

/**
 * Formats base64 or UTF-8 payload into concise hex and ASCII previews for diagnostics.
 * @param {string} msg
 * @param {string} encoding
 * @returns {{byteLength: number, hex: string, ascii: string, truncated: boolean}}
 */
const formatPayloadPreview = (msg, encoding = 'base64') => {
  try {
    const buf = encoding === 'base64'
      ? Buffer.from(String(msg || ''), 'base64')
      : Buffer.from(String(msg || ''), 'utf8');
    const maxBytes = 48;
    const slice = buf.subarray(0, maxBytes);
    const hex = Array.from(slice, (b) => b.toString(16).padStart(2, '0').toUpperCase()).join(' ');
    let ascii = '';
    for (let i = 0; i < slice.length; i++) {
      const c = slice[i];
      ascii += (c >= 0x20 && c <= 0x7e) ? String.fromCharCode(c) : '.';
    }
    return {
      byteLength: buf.length,
      hex: buf.length > maxBytes ? `${hex} ...` : hex,
      ascii: buf.length > maxBytes ? `${ascii}...` : ascii,
      truncated: buf.length > maxBytes
    };
  } catch (_e) {
    return {
      byteLength: 0,
      hex: '',
      ascii: '',
      truncated: false
    };
  }
};

/**
 * Minimal RFC 6455 WebSocket connection over a net.Socket.
 */
class WebSocketConnection {
  constructor (socket, reqPath) {
    this.socket = socket;
    this.reqPath = reqPath;
    this.buffer = Buffer.alloc(0);
    this.closed = false;
    this.fragmentOpcode = null;
    this.fragmentChunks = [];

    this.onMessage = null;
    this.onClose = null;

    socket.on('data', (chunk) => this._onData(chunk));
    socket.on('close', () => this._handleClose());
    socket.on('error', () => this._handleClose());
  }

  _handleClose () {
    if (this.closed) return;
    this.closed = true;
    if (this.onClose) {
      this.onClose();
    }
  }

  _onData (chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    while (this.buffer.length >= 2) {
      const byte0 = this.buffer[0];
      const byte1 = this.buffer[1];
      const fin = (byte0 & 0x80) !== 0;
      const opcode = byte0 & 0x0f;
      const masked = (byte1 & 0x80) !== 0;
      let payloadLen = byte1 & 0x7f;
      let offset = 2;

      if (payloadLen === 126) {
        if (this.buffer.length < offset + 2) return;
        payloadLen = this.buffer.readUInt16BE(offset);
        offset += 2;
      } else if (payloadLen === 127) {
        if (this.buffer.length < offset + 8) return;
        const hi = this.buffer.readUInt32BE(offset);
        const lo = this.buffer.readUInt32BE(offset + 4);
        payloadLen = hi * 0x100000000 + lo;
        offset += 8;
      }

      if (masked && this.buffer.length < offset + 4) return;
      const maskKey = masked ? this.buffer.subarray(offset, offset + 4) : null;
      if (masked) offset += 4;

      if (this.buffer.length < offset + payloadLen) return;

      const payload = Buffer.from(this.buffer.subarray(offset, offset + payloadLen));
      this.buffer = this.buffer.subarray(offset + payloadLen);

      if (masked && maskKey) {
        for (let i = 0; i < payload.length; i++) {
          payload[i] ^= maskKey[i & 3];
        }
      }

      if (opcode === 0x8) {
        this.close();
        return;
      }
      if (opcode === 0x9) {
        this._sendFrame(0x0a, payload);
        continue;
      }
      if (opcode === 0x0a) {
        continue;
      }

      if (opcode === 0x0) {
        this.fragmentChunks.push(payload);
        if (fin && this.fragmentOpcode !== null) {
          const full = Buffer.concat(this.fragmentChunks);
          const op = this.fragmentOpcode;
          this.fragmentOpcode = null;
          this.fragmentChunks = [];
          if (op === 0x1 && this.onMessage) {
            this.onMessage(full.toString('utf8'));
          }
        }
      } else if (!fin) {
        this.fragmentOpcode = opcode;
        this.fragmentChunks = [payload];
      } else if (opcode === 0x1 && this.onMessage) {
        this.onMessage(payload.toString('utf8'));
      }
    }
  }

  _sendFrame (opcode, payloadBuffer) {
    if (this.closed || this.socket.destroyed) return;
    const len = payloadBuffer.length;
    let header;
    if (len < 126) {
      header = Buffer.alloc(2);
      header[0] = 0x80 | opcode;
      header[1] = len;
    } else if (len < 65536) {
      header = Buffer.alloc(4);
      header[0] = 0x80 | opcode;
      header[1] = 126;
      header.writeUInt16BE(len, 2);
    } else {
      header = Buffer.alloc(10);
      header[0] = 0x80 | opcode;
      header[1] = 127;
      header.writeUInt32BE(Math.floor(len / 0x100000000), 2);
      header.writeUInt32BE(len >>> 0, 6);
    }
    this.socket.write(Buffer.concat([header, payloadBuffer]));
  }

  sendText (text) {
    this._sendFrame(0x1, Buffer.from(text, 'utf8'));
  }

  sendJSON (obj) {
    this.sendText(JSON.stringify(obj));
  }

  close () {
    if (this.closed) return;
    try {
      this._sendFrame(0x8, Buffer.alloc(0));
    } catch (_e) {
      // ignore
    }
    this.socket.end();
    this._handleClose();
  }
}

class UliAdvancedBluetoothBridge extends EventEmitter {
  constructor () {
    super();
    this.server = null;
    this.helper = null;
    this.helperScriptPath = null;
    this.helperBuffer = '';
    this.helperPlatform = null;
    this.nextReqId = 1;
    this.pending = new Map();
    this.sessions = new Map(); // sessionId -> SessionState
    this.nextSessionId = 1;
    this.status = 'stopped'; // 'stopped' | 'running' | 'external' | 'error'
    this.lastError = null;

    this.logs = [];
    this.nextLogId = 1;
    this.activePickerSessionId = null;
  }

  isSupported () {
    return process.platform === 'linux' || process.platform === 'win32';
  }

  getConfig () {
    const rule = settings.abbFilterRule;
    const parsed = parseDeviceFilterRule(rule);
    return {
      enabled: settings.scratchLinkBridge,
      selectionMode: settings.abbSelectionMode,
      filterRule: rule,
      filterRuleKind: parsed.kind,
      filterRuleValid: parsed.valid,
      filterRuleError: parsed.error,
      ignoreExtensionFilters: settings.abbIgnoreExtensionFilters,
      autoPickSingle: settings.abbAutoPickSingle
    };
  }

  updateConfig (patch = {}) {
    let changed = false;
    if (typeof patch.enabled === 'boolean' && patch.enabled !== settings.scratchLinkBridge) {
      settings.scratchLinkBridge = patch.enabled;
      changed = true;
    }
    if (typeof patch.selectionMode === 'string' &&
        (patch.selectionMode === 'picker' || patch.selectionMode === 'list' || patch.selectionMode === 'auto') &&
        patch.selectionMode !== settings.abbSelectionMode) {
      settings.abbSelectionMode = patch.selectionMode;
      changed = true;
    }
    if (typeof patch.filterRule === 'string' && patch.filterRule !== settings.abbFilterRule) {
      settings.abbFilterRule = patch.filterRule;
      changed = true;
    }
    if (typeof patch.ignoreExtensionFilters === 'boolean' &&
        patch.ignoreExtensionFilters !== settings.abbIgnoreExtensionFilters) {
      settings.abbIgnoreExtensionFilters = patch.ignoreExtensionFilters;
      changed = true;
    }
    if (typeof patch.autoPickSingle === 'boolean' &&
        patch.autoPickSingle !== settings.abbAutoPickSingle) {
      settings.abbAutoPickSingle = patch.autoPickSingle;
      changed = true;
    }

    if (changed) {
      settings.save().catch((err) => {
        console.error('[UliABB] Failed to save settings:', err);
      });

      this._recomputeSessionFilters();
      this.addLog('info', 'abb', 'Updated Uli ABB configuration', this.getConfig());

      if (settings.scratchLinkBridge) {
        if (this.status === 'stopped') {
          this.start();
        }
      } else {
        this.stop();
      }

      this._emitStatusChanged();
      this._emitSessionsChanged();
    }

    return this.getStatus();
  }

  getStatus () {
    return {
      name: 'Uli ABB (Advanced Bluetooth Bridge)',
      version: packageJSON.version,
      platform: process.platform,
      supported: this.isSupported(),
      enabled: settings.scratchLinkBridge,
      status: this.status,
      port: BRIDGE_PORT,
      wsUrl: `ws://${BRIDGE_HOST}:${BRIDGE_PORT}`,
      endpoints: {
        ble: `ws://${BRIDGE_HOST}:${BRIDGE_PORT}/abb/ble`,
        bt: `ws://${BRIDGE_HOST}:${BRIDGE_PORT}/abb/bt`
      },
      lastError: this.lastError,
      config: this.getConfig(),
      activePickerSessionId: this.activePickerSessionId,
      sessionCount: this.sessions.size,
      sessions: this.getSessions()
    };
  }

  getSessions () {
    const out = [];
    for (const sess of this.sessions.values()) {
      out.push(this._serializeSession(sess));
    }
    return out;
  }

  _serializeSession (sess) {
    const devices = [];
    for (const dev of sess.devices.values()) {
      devices.push(Object.assign({}, dev));
    }
    devices.sort((a, b) => {
      if (a.visibleInPicker !== b.visibleInPicker) return a.visibleInPicker ? -1 : 1;
      if (a.matchedFilterRule !== b.matchedFilterRule) return a.matchedFilterRule ? -1 : 1;
      return (b.rssi || -100) - (a.rssi || -100);
    });
    return {
      sessionId: sess.sessionId,
      mode: sess.mode,
      state: sess.state, // 'idle' | 'discovering' | 'picking' | 'connecting' | 'connected' | 'cancelled'
      waitingForPick: sess.waitingForPick,
      pickedPeripheralId: sess.pickedPeripheralId,
      connectedPeripheralId: sess.connectedPeripheralId,
      connectedPeripheralName: sess.connectedPeripheralName,
      startedAt: sess.startedAt,
      discoverFilters: sess.discoverParams ? (sess.discoverParams.filters || []) : [],
      devices
    };
  }

  getDevices (sessionId = null) {
    if (sessionId) {
      const sess = this.sessions.get(sessionId);
      return sess ? this._serializeSession(sess).devices : [];
    }
    if (this.activePickerSessionId && this.sessions.has(this.activePickerSessionId)) {
      return this._serializeSession(this.sessions.get(this.activePickerSessionId)).devices;
    }
    const all = [];
    for (const sess of this.sessions.values()) {
      const s = this._serializeSession(sess);
      for (const d of s.devices) {
        all.push(Object.assign({sessionId: sess.sessionId}, d));
      }
    }
    return all;
  }

  getLogs (options = {}) {
    const sinceId = typeof options.sinceId === 'number' ? options.sinceId : 0;
    const limit = typeof options.limit === 'number' && options.limit > 0
      ? Math.min(options.limit, MAX_LOG_ENTRIES)
      : MAX_LOG_ENTRIES;
    const sessionId = options.sessionId || null;
    const level = options.level || null;

    let filtered = this.logs;
    if (sinceId > 0) {
      filtered = filtered.filter((entry) => entry.id > sinceId);
    }
    if (sessionId) {
      filtered = filtered.filter((entry) => entry.sessionId === sessionId);
    }
    if (level && level !== 'all') {
      filtered = filtered.filter((entry) => entry.level === level);
    }
    if (filtered.length > limit) {
      filtered = filtered.slice(filtered.length - limit);
    }
    return {
      logs: filtered,
      lastId: this.logs.length > 0 ? this.logs[this.logs.length - 1].id : sinceId
    };
  }

  clearLogs () {
    this.logs = [];
    this.addLog('info', 'abb', 'Cleared Uli ABB log buffer');
    this.emit('logs-cleared');
    return {cleared: true};
  }

  addLog (level, source, message, data = null, sessionId = null) {
    const now = Date.now();
    const entry = {
      id: this.nextLogId++,
      ts: now,
      iso: new Date(now).toISOString(),
      level: level || 'info',
      source: source || 'abb',
      sessionId: sessionId || null,
      message: String(message || ''),
      data: data || null
    };
    this.logs.push(entry);
    if (this.logs.length > MAX_LOG_ENTRIES) {
      this.logs.splice(0, this.logs.length - MAX_LOG_ENTRIES);
    }

    this.emit('log', entry);

    for (const sess of this.sessions.values()) {
      if (sess.logsSubscribed && !sess.ws.closed) {
        sess.ws.sendJSON({
          jsonrpc: '2.0',
          method: 'abb.didLog',
          params: entry
        });
      }
    }

    return entry;
  }

  _emitStatusChanged () {
    this.emit('status-changed', this.getStatus());
  }

  _emitSessionsChanged () {
    this.emit('sessions-changed', this.getSessions());
  }

  _clearSessionAutoPickTimer (sess) {
    if (sess && sess.autoPickTimer) {
      clearTimeout(sess.autoPickTimer);
      sess.autoPickTimer = null;
    }
  }

  _evaluateDeviceVisibility (sess, rawPeripheral) {
    const rule = settings.abbFilterRule;
    const parsed = parseDeviceFilterRule(rule);
    const ruleResult = matchesDeviceFilterRule(rawPeripheral, rule);
    const matchedExt = rawPeripheral.matchedExtensionFilters !== false;
    const ignoreExt = settings.abbIgnoreExtensionFilters;

    let visibleInPicker;
    if (ignoreExt) {
      visibleInPicker = parsed.active ? ruleResult.matched : true;
    } else if (parsed.active) {
      visibleInPicker = ruleResult.matched;
    } else {
      visibleInPicker = matchedExt;
    }

    return {
      matchedFilterRule: ruleResult.matched,
      filterMatchReason: ruleResult.reason,
      matchedExtensionFilters: matchedExt,
      visibleInPicker
    };
  }

  _recomputeSessionFilters () {
    for (const sess of this.sessions.values()) {
      for (const [id, dev] of sess.devices.entries()) {
        const evalRes = this._evaluateDeviceVisibility(sess, dev);
        sess.devices.set(id, Object.assign({}, dev, evalRes));
      }
    }
  }

  _ensureHelperScript () {
    if (this.helperScriptPath && fs.existsSync(this.helperScriptPath)) {
      return this.helperScriptPath;
    }
    if (process.platform === 'linux') {
      const sourcePath = path.join(__dirname, 'linux-scratch-link-helper.py');
      const code = fs.readFileSync(sourcePath, 'utf8');
      const tmpPath = path.join(os.tmpdir(), `uliblock-abb-helper-${process.pid}.py`);
      fs.writeFileSync(tmpPath, code, {mode: 0o700});
      this.helperScriptPath = tmpPath;
      return tmpPath;
    }
    if (process.platform === 'win32') {
      const sourcePath = path.join(__dirname, 'windows-scratch-link-helper.ps1');
      const code = fs.readFileSync(sourcePath, 'utf8');
      const tmpPath = path.join(os.tmpdir(), `uliblock-abb-helper-${process.pid}.ps1`);
      fs.writeFileSync(tmpPath, code, {encoding: 'utf8'});
      this.helperScriptPath = tmpPath;
      return tmpPath;
    }
    throw new Error(`Unsupported platform for Uli ABB helper: ${process.platform}`);
  }

  _ensureHelper () {
    if (this.helper && !this.helper.killed) {
      return this.helper;
    }

    const scriptPath = this._ensureHelperScript();
    let command;
    let args;
    if (process.platform === 'win32') {
      command = 'powershell.exe';
      args = [
        '-NoLogo',
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-File',
        scriptPath
      ];
    } else {
      command = 'python3';
      args = ['-u', scriptPath];
    }

    this.addLog('info', 'helper', `Starting ${process.platform} Bluetooth helper (${command})`);
    const child = spawn(command, args, {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true
    });
    this.helper = child;
    this.helperPlatform = process.platform;
    this.helperBuffer = '';

    child.stdout.on('data', (chunk) => {
      this.helperBuffer += chunk.toString('utf8');
      let nl;
      while ((nl = this.helperBuffer.indexOf('\n')) !== -1) {
        const line = this.helperBuffer.slice(0, nl).trim();
        this.helperBuffer = this.helperBuffer.slice(nl + 1);
        if (!line) continue;
        try {
          this._handleHelperMessage(JSON.parse(line));
        } catch (err) {
          this.addLog('warn', 'helper', `Malformed helper JSON: ${err.message}`, {line});
        }
      }
    });

    child.stderr.on('data', (chunk) => {
      const msg = chunk.toString('utf8').trim();
      if (msg) {
        this.addLog('warn', 'helper', msg);
      }
    });

    child.on('error', (err) => {
      this.addLog('error', 'helper', `Helper process error: ${err.message}`);
    });

    child.on('exit', (code, signal) => {
      if (this.helper === child) {
        this.helper = null;
      }
      this.addLog('warn', 'helper', `Bluetooth helper exited (code=${code}, signal=${signal || 'none'})`);
      for (const [, waiter] of this.pending) {
        waiter.reject(new Error('Bluetooth helper exited'));
      }
      this.pending.clear();
    });

    return child;
  }

  _sendPeripheralToWs (sess, dev) {
    if (!sess || sess.ws.closed) return;
    sess.ws.sendJSON({
      jsonrpc: '2.0',
      method: 'didDiscoverPeripheral',
      params: {
        peripheralId: dev.peripheralId,
        name: dev.name,
        rssi: dev.rssi,
        address: dev.address || '',
        serviceUuids: dev.serviceUuids || []
      }
    });
  }

  _maybeScheduleAutoPick (sess) {
    if (!settings.abbAutoPickSingle) return;
    if (!sess.waitingForPick || sess.pickedPeripheralId) return;
    if (sess.autoPickTimer) return;

    sess.autoPickTimer = setTimeout(() => {
      sess.autoPickTimer = null;
      if (!sess.waitingForPick || sess.pickedPeripheralId) return;
      const eligible = [];
      for (const dev of sess.devices.values()) {
        if (dev.visibleInPicker) {
          eligible.push(dev);
        }
      }
      if (eligible.length === 1) {
        this.addLog(
          'info',
          'picker',
          `Auto-selecting single matching device "${eligible[0].name}"`,
          {peripheralId: eligible[0].peripheralId},
          sess.sessionId
        );
        this.selectDevice(sess.sessionId, eligible[0].peripheralId);
      }
    }, AUTO_PICK_SINGLE_DELAY_MS);
  }

  _handleHelperMessage (msg) {
    if (msg.reqId !== undefined) {
      const waiter = this.pending.get(msg.reqId);
      if (waiter) {
        this.pending.delete(msg.reqId);
        if (msg.ok) {
          waiter.resolve(msg.result);
        } else {
          waiter.reject(new Error(msg.error || 'Bluetooth helper error'));
        }
      }
      return;
    }

    if (msg.event === 'ready') {
      this.addLog('info', 'helper', 'Bluetooth helper ready', {
        platform: process.platform,
        hasGi: msg.hasGi,
        backend: msg.backend
      });
      return;
    }

    if (msg.event === 'helperLog') {
      this.addLog(
        msg.level || 'debug',
        msg.source || 'helper',
        msg.message || '',
        msg.data || null,
        msg.sessionId || null
      );
      return;
    }

    if (!msg.event || !msg.sessionId) return;
    const sess = this.sessions.get(msg.sessionId);
    if (!sess || sess.ws.closed) return;

    if (msg.event === 'didDiscoverPeripheral') {
      const p = msg.peripheral || {};
      const peripheralId = String(p.peripheralId || '');
      if (!peripheralId) return;

      const prev = sess.devices.get(peripheralId);
      const now = Date.now();
      const rawRecord = {
        peripheralId,
        name: String(p.name || p.address || 'Bluetooth Device'),
        address: String(p.address || ''),
        rssi: typeof p.rssi === 'number' ? p.rssi : -60,
        transport: p.transport || sess.mode,
        serviceUuids: Array.isArray(p.serviceUuids)
          ? p.serviceUuids
          : (p.serviceUuids ? [String(p.serviceUuids)] : []),
        matchedExtensionFilters: p.matchedExtensionFilters !== false,
        firstSeenAt: prev ? prev.firstSeenAt : now,
        lastSeenAt: now
      };
      const evalRes = this._evaluateDeviceVisibility(sess, rawRecord);
      const dev = Object.assign({}, rawRecord, evalRes);
      sess.devices.set(peripheralId, dev);

      const meaningfulChange = !prev ||
        prev.name !== dev.name ||
        prev.visibleInPicker !== dev.visibleInPicker ||
        prev.serviceUuids.join(',') !== dev.serviceUuids.join(',');

      if (meaningfulChange) {
        this.addLog(
          dev.visibleInPicker ? 'info' : 'debug',
          sess.mode,
          `${prev ? 'Updated' : 'Discovered'} device "${dev.name}" (RSSI ${dev.rssi} dBm) -> ${dev.visibleInPicker ? 'MATCHED' : 'FILTERED OUT'} [${dev.filterMatchReason}]`,
          {
            peripheralId: dev.peripheralId,
            address: dev.address,
            rssi: dev.rssi,
            serviceUuids: dev.serviceUuids,
            matchedExtensionFilters: dev.matchedExtensionFilters,
            matchedFilterRule: dev.matchedFilterRule,
            visibleInPicker: dev.visibleInPicker
          },
          sess.sessionId
        );
      }

      this._emitSessionsChanged();

      const selectionMode = settings.abbSelectionMode;
      if (selectionMode === 'picker') {
        if (sess.waitingForPick) {
          this._maybeScheduleAutoPick(sess);
        }
      } else if (dev.visibleInPicker) {
        if (!sess.forwardedPeripherals.has(peripheralId) || p.updated) {
          sess.forwardedPeripherals.add(peripheralId);
          this._sendPeripheralToWs(sess, dev);
        }
      }
      return;
    }

    if (msg.event === 'characteristicDidChange') {
      const preview = formatPayloadPreview(msg.message, 'base64');
      this.addLog(
        'rx',
        'gatt',
        `Notify ${msg.serviceId}/${msg.characteristicId} (${preview.byteLength} B): ${preview.hex}`,
        {
          serviceId: msg.serviceId,
          characteristicId: msg.characteristicId,
          byteLength: preview.byteLength,
          hex: preview.hex,
          ascii: preview.ascii
        },
        sess.sessionId
      );
      sess.ws.sendJSON({
        jsonrpc: '2.0',
        method: 'characteristicDidChange',
        params: {
          serviceId: msg.serviceId,
          characteristicId: msg.characteristicId,
          message: msg.message,
          encoding: 'base64'
        }
      });
      return;
    }

    if (msg.event === 'didReceiveMessage') {
      const preview = formatPayloadPreview(msg.message, 'base64');
      this.addLog(
        'rx',
        'bt',
        `RFCOMM recv (${preview.byteLength} B): ${preview.hex}`,
        {
          byteLength: preview.byteLength,
          hex: preview.hex,
          ascii: preview.ascii
        },
        sess.sessionId
      );
      sess.ws.sendJSON({
        jsonrpc: '2.0',
        method: 'didReceiveMessage',
        params: {
          message: msg.message,
          encoding: 'base64'
        }
      });
      return;
    }

    if (msg.event === 'sessionDisconnected') {
      this.addLog('warn', sess.mode, 'Remote device disconnected', null, sess.sessionId);
      sess.state = 'idle';
      sess.connectedPeripheralId = null;
      sess.connectedPeripheralName = null;
      this._emitSessionsChanged();
      sess.ws.close();
    }
  }

  _callHelper (cmd, sessionId, params = {}) {
    const child = this._ensureHelper();
    const reqId = this.nextReqId++;
    return new Promise((resolve, reject) => {
      this.pending.set(reqId, {resolve, reject});
      child.stdin.write(`${JSON.stringify({reqId, cmd, sessionId, params})}\n`);
    });
  }

  async selectDevice (sessionId, peripheralId) {
    const targetSessionId = sessionId || this.activePickerSessionId;
    const sess = this.sessions.get(targetSessionId);
    if (!sess) {
      throw new Error('Bluetooth session is no longer active');
    }
    const dev = sess.devices.get(peripheralId);
    if (!dev) {
      throw new Error('Selected device not found in session');
    }

    this._clearSessionAutoPickTimer(sess);
    sess.waitingForPick = false;
    sess.pickedPeripheralId = peripheralId;
    sess.state = 'connecting';
    if (this.activePickerSessionId === targetSessionId) {
      this.activePickerSessionId = null;
    }

    this.addLog(
      'info',
      'picker',
      `User selected device "${dev.name}" (${dev.address || dev.peripheralId})`,
      {peripheralId: dev.peripheralId, name: dev.name, address: dev.address, rssi: dev.rssi},
      sess.sessionId
    );

    if (this.helper && !this.helper.killed) {
      this._callHelper('stopDiscover', sess.sessionId, {}).catch(() => {});
    }

    sess.forwardedPeripherals.add(dev.peripheralId);
    this._sendPeripheralToWs(sess, dev);

    if (sess.isVirtualRequest && sess._pickerResolve) {
      const resolve = sess._pickerResolve;
      sess._pickerResolve = null;
      sess._pickerReject = null;
      this.sessions.delete(sess.sessionId);
      resolve({
        peripheralId: dev.peripheralId,
        name: dev.name,
        address: dev.address,
        rssi: dev.rssi,
        transport: dev.transport,
        serviceUuids: dev.serviceUuids || [],
        wsUrl: `ws://${BRIDGE_HOST}:${BRIDGE_PORT}/abb/${sess.mode}`
      });
    }

    this._emitSessionsChanged();
    this._emitStatusChanged();
    this.emit('picker-resolved', {sessionId: sess.sessionId, peripheral: dev});

    return {selected: true, sessionId: sess.sessionId, peripheral: dev};
  }

  async cancelPicker (sessionId = null) {
    const targetSessionId = sessionId || this.activePickerSessionId;
    if (!targetSessionId) return {cancelled: false};
    const sess = this.sessions.get(targetSessionId);
    if (this.activePickerSessionId === targetSessionId) {
      this.activePickerSessionId = null;
    }
    if (!sess) {
      this._emitStatusChanged();
      return {cancelled: false};
    }

    this._clearSessionAutoPickTimer(sess);
    sess.waitingForPick = false;
    sess.state = 'cancelled';
    this.addLog('info', 'picker', 'User cancelled device selection', null, sess.sessionId);

    if (this.helper && !this.helper.killed) {
      this._callHelper('stopDiscover', sess.sessionId, {}).catch(() => {});
    }

    if (sess.isVirtualRequest && sess._pickerReject) {
      const reject = sess._pickerReject;
      sess._pickerResolve = null;
      sess._pickerReject = null;
      this.sessions.delete(sess.sessionId);
      reject(new Error('User cancelled Bluetooth device selection'));
    }

    this._emitSessionsChanged();
    this._emitStatusChanged();
    this.emit('picker-cancelled', {sessionId: sess.sessionId});
    return {cancelled: true, sessionId: sess.sessionId};
  }

  /**
   * High-level device picker API for extensions (similar to navigator.bluetooth.requestDevice).
   * Opens the compact Bluetooth device picker window without replacing Scratch Link.
   * @param {object} [options]
   * @returns {Promise<object>}
   */
  requestDevice (options = {}) {
    if (!this.isSupported()) {
      return Promise.reject(new Error(`Uli ABB is not supported on ${process.platform}`));
    }
    if (!settings.scratchLinkBridge) {
      return Promise.reject(new Error('Uli ABB is disabled in Desktop Settings'));
    }
    if (this.status === 'stopped') {
      this.start();
    }

    const mode = options.mode === 'bt' ? 'bt' : 'ble';
    const filters = Array.isArray(options.filters) ? options.filters : [];
    const sessionId = `s${this.nextSessionId++}`;
    const parsedRule = parseDeviceFilterRule(settings.abbFilterRule);
    const ignoreExt = Boolean(
      options.acceptAllDevices ||
      options.ignoreExtensionFilters ||
      settings.abbIgnoreExtensionFilters ||
      parsedRule.active
    );

    const discoverParams = {
      filters,
      majorDeviceClass: options.majorDeviceClass,
      minorDeviceClass: options.minorDeviceClass
    };

    return new Promise((resolve, reject) => {
      const sess = {
        sessionId,
        ws: {
          closed: false,
          sendJSON: () => {},
          close: () => {}
        },
        mode,
        state: 'picking',
        waitingForPick: true,
        pickedPeripheralId: null,
        connectedPeripheralId: null,
        connectedPeripheralName: null,
        discoverParams,
        devices: new Map(),
        forwardedPeripherals: new Set(),
        logsSubscribed: false,
        autoPickTimer: null,
        startedAt: Date.now(),
        isVirtualRequest: true,
        _pickerResolve: resolve,
        _pickerReject: reject
      };
      this.sessions.set(sessionId, sess);
      this.activePickerSessionId = sessionId;

      this.addLog(
        'info',
        'rpc',
        `requestDevice(${mode}) rule=${settings.abbFilterRule ? `"${settings.abbFilterRule}"` : '(none)'}`,
        {
          ignoreExtensionFilters: ignoreExt,
          extensionFilters: filters
        },
        sessionId
      );

      this._emitSessionsChanged();
      this._emitStatusChanged();
      this.emit('picker-requested', {
        sessionId,
        mode,
        filters
      });

      this._callHelper('discover', sessionId, Object.assign({
        mode,
        ignoreExtensionFilters: ignoreExt
      }, discoverParams)).catch((err) => {
        if (sess._pickerReject) {
          const rej = sess._pickerReject;
          sess._pickerResolve = null;
          sess._pickerReject = null;
          this.sessions.delete(sessionId);
          if (this.activePickerSessionId === sessionId) {
            this.activePickerSessionId = null;
          }
          this._emitSessionsChanged();
          this._emitStatusChanged();
          this.emit('picker-cancelled', {sessionId});
          rej(err);
        }
      });
    });
  }

  async rescan (sessionId = null) {
    const targetSessionId = sessionId || this.activePickerSessionId;
    const sess = this.sessions.get(targetSessionId);
    if (!sess) {
      throw new Error('No active session to rescan');
    }
    this._clearSessionAutoPickTimer(sess);
    sess.devices.clear();
    sess.forwardedPeripherals.clear();
    sess.state = settings.abbSelectionMode === 'picker' ? 'picking' : 'discovering';
    sess.waitingForPick = settings.abbSelectionMode === 'picker';

    const parsedRule = parseDeviceFilterRule(settings.abbFilterRule);
    const ignoreExt = Boolean(settings.abbIgnoreExtensionFilters || parsedRule.active);

    this.addLog('info', sess.mode, 'Restarting Bluetooth discovery from Uli ABB', null, sess.sessionId);
    await this._callHelper('discover', sess.sessionId, Object.assign({
      mode: sess.mode,
      ignoreExtensionFilters: ignoreExt
    }, sess.discoverParams || {}));

    this._emitSessionsChanged();
    return {rescanning: true, sessionId: sess.sessionId};
  }

  async disconnectSession (sessionId) {
    const sess = this.sessions.get(sessionId);
    if (!sess) return {disconnected: false};
    this.addLog('info', sess.mode, 'Disconnecting session from Uli ABB', null, sessionId);
    if (this.helper && !this.helper.killed) {
      await this._callHelper('disconnect', sessionId, {}).catch(() => {});
    }
    sess.ws.close();
    return {disconnected: true};
  }

  async _handleJsonRpc (sessionId, mode, ws, rawText) {
    let req;
    try {
      req = JSON.parse(rawText);
    } catch (_e) {
      return;
    }
    const sess = this.sessions.get(sessionId);
    const {id, method, params} = req;
    const reply = (result) => {
      if (id !== undefined && id !== null && !ws.closed) {
        ws.sendJSON({jsonrpc: '2.0', id, result: result === undefined ? null : result});
      }
    };
    const replyError = (code, message) => {
      if (id !== undefined && id !== null && !ws.closed) {
        ws.sendJSON({jsonrpc: '2.0', id, error: {code, message}});
      }
    };

    try {
      if (method === 'getVersion') {
        reply({protocol: '1.2', abb: packageJSON.version});
        return;
      }
      if (method === 'ping') {
        reply(42);
        return;
      }

      // Uli ABB JSON-RPC extensions for external/custom extensions
      if (method === 'abb.getStatus') {
        reply(this.getStatus());
        return;
      }
      if (method === 'abb.getLogs') {
        reply(this.getLogs(params || {}));
        return;
      }
      if (method === 'abb.clearLogs') {
        reply(this.clearLogs());
        return;
      }
      if (method === 'abb.subscribeLogs') {
        if (sess) sess.logsSubscribed = true;
        reply({subscribed: true});
        return;
      }
      if (method === 'abb.unsubscribeLogs') {
        if (sess) sess.logsSubscribed = false;
        reply({subscribed: false});
        return;
      }
      if (method === 'abb.setFilterRule') {
        const rule = params && typeof params.rule === 'string' ? params.rule : '';
        this.updateConfig({filterRule: rule});
        reply(this.getConfig());
        return;
      }
      if (method === 'abb.getDevices') {
        reply(this.getDevices((params && params.sessionId) || sessionId));
        return;
      }
      if (method === 'abb.selectDevice') {
        reply(await this.selectDevice((params && params.sessionId) || sessionId, params && params.peripheralId));
        return;
      }

      if (method === 'discover') {
        const p = params || {};
        const parsedRule = parseDeviceFilterRule(settings.abbFilterRule);
        const ignoreExt = Boolean(settings.abbIgnoreExtensionFilters || parsedRule.active);

        if (sess) {
          this._clearSessionAutoPickTimer(sess);
          sess.discoverParams = p;
          sess.devices.clear();
          sess.forwardedPeripherals.clear();
          sess.pickedPeripheralId = null;
          sess.waitingForPick = settings.abbSelectionMode === 'picker';
          sess.state = sess.waitingForPick ? 'picking' : 'discovering';
          if (sess.waitingForPick) {
            this.activePickerSessionId = sessionId;
          }
        }

        this.addLog(
          'info',
          'rpc',
          `discover(${mode}) mode=${settings.abbSelectionMode} rule=${settings.abbFilterRule ? `"${settings.abbFilterRule}"` : '(none)'}`,
          {
            selectionMode: settings.abbSelectionMode,
            filterRule: settings.abbFilterRule,
            ignoreExtensionFilters: ignoreExt,
            extensionFilters: p.filters || []
          },
          sessionId
        );

        if (sess && sess.waitingForPick) {
          this._emitSessionsChanged();
          this._emitStatusChanged();
          this.emit('picker-requested', {
            sessionId,
            mode,
            filters: p.filters || []
          });
        } else {
          this._emitSessionsChanged();
        }

        try {
          const result = await this._callHelper('discover', sessionId, Object.assign({
            mode,
            ignoreExtensionFilters: ignoreExt
          }, p));
          reply(result);
        } catch (err) {
          if (sess && sess.waitingForPick) {
            this._clearSessionAutoPickTimer(sess);
            sess.waitingForPick = false;
            sess.state = 'idle';
            if (this.activePickerSessionId === sessionId) {
              this.activePickerSessionId = null;
            }
            this._emitSessionsChanged();
            this._emitStatusChanged();
            this.emit('picker-cancelled', {sessionId});
          }
          throw err;
        }
        return;
      }

      if (method === 'connect') {
        const p = params || {};
        if (sess) {
          this._clearSessionAutoPickTimer(sess);
          sess.waitingForPick = false;
          sess.state = 'connecting';
          if (this.activePickerSessionId === sessionId) {
            this.activePickerSessionId = null;
          }
        }
        const dev = sess ? sess.devices.get(p.peripheralId) : null;
        this.addLog(
          'info',
          'rpc',
          `Connecting to "${dev ? dev.name : p.peripheralId}"`,
          {peripheralId: p.peripheralId, address: dev ? dev.address : undefined},
          sessionId
        );

        const result = await this._callHelper('connect', sessionId, Object.assign({mode}, p));
        if (sess) {
          sess.state = 'connected';
          sess.connectedPeripheralId = p.peripheralId;
          sess.connectedPeripheralName = dev ? dev.name : p.peripheralId;
        }
        this.addLog(
          'info',
          mode,
          `Connected to "${dev ? dev.name : p.peripheralId}"`,
          {peripheralId: p.peripheralId},
          sessionId
        );
        this._emitSessionsChanged();
        this._emitStatusChanged();
        reply(result);
        return;
      }

      if (method === 'startNotifications') {
        const p = params || {};
        this.addLog('debug', 'gatt', `startNotifications ${p.serviceId}/${p.characteristicId}`, p, sessionId);
        const result = await this._callHelper('startNotifications', sessionId, p);
        reply(result);
        return;
      }

      if (method === 'stopNotifications') {
        const p = params || {};
        this.addLog('debug', 'gatt', `stopNotifications ${p.serviceId}/${p.characteristicId}`, p, sessionId);
        const result = await this._callHelper('stopNotifications', sessionId, p);
        reply(result);
        return;
      }

      if (method === 'read') {
        const p = params || {};
        const result = await this._callHelper('read', sessionId, p);
        const preview = result && result.message ? formatPayloadPreview(result.message, result.encoding || 'base64') : null;
        this.addLog(
          'rx',
          'gatt',
          `Read ${p.serviceId}/${p.characteristicId} (${preview ? preview.byteLength : 0} B): ${preview ? preview.hex : ''}`,
          preview ? Object.assign({serviceId: p.serviceId, characteristicId: p.characteristicId}, preview) : null,
          sessionId
        );
        reply(result);
        return;
      }

      if (method === 'write') {
        const p = params || {};
        const preview = formatPayloadPreview(p.message, p.encoding || 'base64');
        this.addLog(
          'tx',
          'gatt',
          `Write ${p.serviceId}/${p.characteristicId} (${preview.byteLength} B${p.withResponse ? ', withResponse' : ''}): ${preview.hex}`,
          {
            serviceId: p.serviceId,
            characteristicId: p.characteristicId,
            withResponse: Boolean(p.withResponse),
            byteLength: preview.byteLength,
            hex: preview.hex,
            ascii: preview.ascii
          },
          sessionId
        );
        const result = await this._callHelper('write', sessionId, p);
        reply(result);
        return;
      }

      if (method === 'send') {
        const p = params || {};
        const preview = formatPayloadPreview(p.message, p.encoding || 'base64');
        this.addLog(
          'tx',
          'bt',
          `RFCOMM send (${preview.byteLength} B): ${preview.hex}`,
          {
            byteLength: preview.byteLength,
            hex: preview.hex,
            ascii: preview.ascii
          },
          sessionId
        );
        const result = await this._callHelper('send', sessionId, p);
        reply(result);
        return;
      }

      replyError(-32601, `Method not found: ${method}`);
    } catch (err) {
      this.addLog('error', 'rpc', `${method} failed: ${err.message || err}`, null, sessionId);
      if (sess && method === 'connect') {
        sess.state = 'idle';
        this._emitSessionsChanged();
      }
      replyError(-32000, err.message || String(err));
    }
  }

  start () {
    if (!this.isSupported()) return;
    if (!settings.scratchLinkBridge) {
      this.stop();
      return;
    }
    if (this.server) return;

    const server = http.createServer((_req, res) => {
      res.writeHead(426, {'Content-Type': 'text/plain'});
      res.end('UliBlock Uli ABB (Advanced Bluetooth Bridge) expects a WebSocket connection.');
    });

    server.on('upgrade', (req, socket) => {
      const rawUrl = req.url || '';
      const [reqPath, queryString = ''] = rawUrl.split('?');
      let mode = null;
      if (reqPath === '/abb/ble' || reqPath === '/scratch/ble') {
        mode = 'ble';
      } else if (reqPath === '/abb/bt' || reqPath === '/scratch/bt') {
        mode = 'bt';
      } else {
        socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
        socket.destroy();
        return;
      }

      const key = req.headers['sec-websocket-key'];
      if (!key) {
        socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
        socket.destroy();
        return;
      }

      const accept = crypto
        .createHash('sha1')
        .update(key + WS_GUID)
        .digest('base64');

      socket.write(
        'HTTP/1.1 101 Switching Protocols\r\n' +
        'Upgrade: websocket\r\n' +
        'Connection: Upgrade\r\n' +
        `Sec-WebSocket-Accept: ${accept}\r\n` +
        '\r\n'
      );

      const ws = new WebSocketConnection(socket, reqPath);
      const sessionId = `s${this.nextSessionId++}`;
      const queryParams = new URLSearchParams(queryString);
      const sess = {
        sessionId,
        ws,
        mode,
        state: 'idle',
        waitingForPick: false,
        pickedPeripheralId: null,
        connectedPeripheralId: null,
        connectedPeripheralName: null,
        discoverParams: null,
        devices: new Map(),
        forwardedPeripherals: new Set(),
        logsSubscribed: queryParams.get('abbLogs') === '1',
        autoPickTimer: null,
        startedAt: Date.now()
      };
      this.sessions.set(sessionId, sess);
      this.addLog('info', mode, `WebSocket client connected (${reqPath})`, null, sessionId);
      this._emitSessionsChanged();
      this._emitStatusChanged();

      ws.onMessage = (text) => {
        this._handleJsonRpc(sessionId, mode, ws, text);
      };
      ws.onClose = () => {
        this._clearSessionAutoPickTimer(sess);
        this.sessions.delete(sessionId);
        if (this.activePickerSessionId === sessionId) {
          this.activePickerSessionId = null;
        }
        this.addLog('info', mode, 'WebSocket client disconnected', null, sessionId);
        if (this.helper && !this.helper.killed) {
          this._callHelper('disconnect', sessionId, {}).catch(() => {});
        }
        this._emitSessionsChanged();
        this._emitStatusChanged();
      };
    });

    server.on('error', (err) => {
      if (err && err.code === 'EADDRINUSE') {
        this.status = 'error';
        this.lastError = `Port ${BRIDGE_PORT} is already in use`;
        this.addLog('error', 'abb', `Port ${BRIDGE_PORT} is already in use`);
      } else {
        this.status = 'error';
        this.lastError = err ? err.message : String(err);
        this.addLog('error', 'abb', `Bridge server error: ${this.lastError}`);
      }
      if (this.server === server) {
        this.server = null;
      }
      this._emitStatusChanged();
    });

    server.listen(BRIDGE_PORT, BRIDGE_HOST, () => {
      this.status = 'running';
      this.lastError = null;
      this.addLog('info', 'abb', `Uli ABB listening on ws://${BRIDGE_HOST}:${BRIDGE_PORT} (${process.platform})`);
      this._emitStatusChanged();
    });

    this.server = server;
  }

  stop () {
    for (const sess of this.sessions.values()) {
      this._clearSessionAutoPickTimer(sess);
      if (sess.isVirtualRequest && sess._pickerReject) {
        try {
          sess._pickerReject(new Error('Uli ABB stopped'));
        } catch (_e) {
          // ignore
        }
        sess._pickerResolve = null;
        sess._pickerReject = null;
      }
      if (sess.ws && typeof sess.ws.close === 'function') {
        sess.ws.close();
      }
    }
    this.sessions.clear();
    this.activePickerSessionId = null;

    if (this.server) {
      try {
        this.server.close();
      } catch (_e) {
        // ignore
      }
      this.server = null;
    }
    if (this.helper && !this.helper.killed) {
      try {
        this.helper.kill();
      } catch (_e) {
        // ignore
      }
      this.helper = null;
    }
    if (this.helperScriptPath && fs.existsSync(this.helperScriptPath)) {
      try {
        fs.unlinkSync(this.helperScriptPath);
      } catch (_e) {
        // ignore
      }
      this.helperScriptPath = null;
    }
    this.status = 'stopped';
    this.addLog('info', 'abb', 'Uli ABB stopped');
    this._emitSessionsChanged();
    this._emitStatusChanged();
  }
}

module.exports = new UliAdvancedBluetoothBridge();

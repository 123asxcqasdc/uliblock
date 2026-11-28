const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const {spawn} = require('child_process');
const settings = require('./settings');

const BRIDGE_HOST = '127.0.0.1';
const BRIDGE_PORT = 20111;
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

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
        // Close frame
        this.close();
        return;
      }
      if (opcode === 0x9) {
        // Ping -> Pong
        this._sendFrame(0x0a, payload);
        continue;
      }
      if (opcode === 0x0a) {
        // Pong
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

class ScratchLinkLinuxBridge {
  constructor () {
    this.server = null;
    this.helper = null;
    this.helperScriptPath = null;
    this.helperBuffer = '';
    this.nextReqId = 1;
    this.pending = new Map();
    this.sessions = new Map(); // sessionId -> {ws, mode}
    this.nextSessionId = 1;
    this.status = 'stopped'; // 'stopped' | 'running' | 'external' | 'error'
    this.lastError = null;
  }

  getStatus () {
    return {
      supported: process.platform === 'linux',
      enabled: settings.scratchLinkBridge,
      status: this.status,
      port: BRIDGE_PORT,
      lastError: this.lastError
    };
  }

  _ensureHelperScript () {
    if (this.helperScriptPath && fs.existsSync(this.helperScriptPath)) {
      return this.helperScriptPath;
    }
    const sourcePath = path.join(__dirname, 'linux-scratch-link-helper.py');
    const code = fs.readFileSync(sourcePath, 'utf8');
    const tmpPath = path.join(os.tmpdir(), `uliblock-scratch-link-${process.pid}.py`);
    fs.writeFileSync(tmpPath, code, {mode: 0o700});
    this.helperScriptPath = tmpPath;
    return tmpPath;
  }

  _ensureHelper () {
    if (this.helper && !this.helper.killed) {
      return this.helper;
    }

    const scriptPath = this._ensureHelperScript();
    const child = spawn('python3', ['-u', scriptPath], {
      stdio: ['pipe', 'pipe', 'pipe']
    });
    this.helper = child;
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
          console.error('[ScratchLinkBridge] Bad helper JSON:', line, err);
        }
      }
    });

    child.stderr.on('data', (chunk) => {
      const msg = chunk.toString('utf8').trim();
      if (msg) {
        console.warn('[ScratchLinkBridge helper]', msg);
      }
    });

    child.on('exit', () => {
      if (this.helper === child) {
        this.helper = null;
      }
      for (const [, waiter] of this.pending) {
        waiter.reject(new Error('Linux Bluetooth helper exited'));
      }
      this.pending.clear();
    });

    return child;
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

    if (msg.event && msg.sessionId) {
      const sess = this.sessions.get(msg.sessionId);
      if (!sess || sess.ws.closed) return;

      if (msg.event === 'didDiscoverPeripheral') {
        sess.ws.sendJSON({
          jsonrpc: '2.0',
          method: 'didDiscoverPeripheral',
          params: msg.peripheral
        });
      } else if (msg.event === 'characteristicDidChange') {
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
      } else if (msg.event === 'didReceiveMessage') {
        sess.ws.sendJSON({
          jsonrpc: '2.0',
          method: 'didReceiveMessage',
          params: {
            message: msg.message,
            encoding: 'base64'
          }
        });
      } else if (msg.event === 'sessionDisconnected') {
        sess.ws.close();
      }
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

  async _handleJsonRpc (sessionId, mode, ws, rawText) {
    let req;
    try {
      req = JSON.parse(rawText);
    } catch (_e) {
      return;
    }
    const {id, method, params} = req;
    const reply = (result) => {
      if (id !== undefined && id !== null) {
        ws.sendJSON({jsonrpc: '2.0', id, result: result === undefined ? null : result});
      }
    };
    const replyError = (code, message) => {
      if (id !== undefined && id !== null) {
        ws.sendJSON({jsonrpc: '2.0', id, error: {code, message}});
      }
    };

    try {
      if (method === 'getVersion') {
        reply({protocol: '1.2'});
        return;
      }
      if (method === 'ping') {
        reply(42);
        return;
      }
      if (method === 'discover') {
        const result = await this._callHelper('discover', sessionId, Object.assign({mode}, params || {}));
        reply(result);
        return;
      }
      if (method === 'connect') {
        const result = await this._callHelper('connect', sessionId, Object.assign({mode}, params || {}));
        reply(result);
        return;
      }
      if (method === 'startNotifications') {
        const result = await this._callHelper('startNotifications', sessionId, params || {});
        reply(result);
        return;
      }
      if (method === 'stopNotifications') {
        const result = await this._callHelper('stopNotifications', sessionId, params || {});
        reply(result);
        return;
      }
      if (method === 'read') {
        const result = await this._callHelper('read', sessionId, params || {});
        reply(result);
        return;
      }
      if (method === 'write') {
        const result = await this._callHelper('write', sessionId, params || {});
        reply(result);
        return;
      }
      if (method === 'send') {
        const result = await this._callHelper('send', sessionId, params || {});
        reply(result);
        return;
      }
      replyError(-32601, `Method not found: ${method}`);
    } catch (err) {
      replyError(-32000, err.message || String(err));
    }
  }

  start () {
    if (process.platform !== 'linux') return;
    if (!settings.scratchLinkBridge) {
      this.stop();
      return;
    }
    if (this.server) return;

    const server = http.createServer((_req, res) => {
      res.writeHead(426, {'Content-Type': 'text/plain'});
      res.end('UliBlock Scratch Link Bridge expects a WebSocket connection.');
    });

    server.on('upgrade', (req, socket) => {
      const reqUrl = (req.url || '').split('?')[0];
      let mode = null;
      if (reqUrl === '/scratch/ble') {
        mode = 'ble';
      } else if (reqUrl === '/scratch/bt') {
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

      const ws = new WebSocketConnection(socket, reqUrl);
      const sessionId = `s${this.nextSessionId++}`;
      this.sessions.set(sessionId, {ws, mode});

      ws.onMessage = (text) => {
        this._handleJsonRpc(sessionId, mode, ws, text);
      };
      ws.onClose = () => {
        this.sessions.delete(sessionId);
        if (this.helper && !this.helper.killed) {
          this._callHelper('disconnect', sessionId, {}).catch(() => {});
        }
      };
    });

    server.on('error', (err) => {
      if (err && err.code === 'EADDRINUSE') {
        // Another Scratch Link service is already listening on 20111; yield gracefully.
        this.status = 'external';
        this.lastError = null;
      } else {
        this.status = 'error';
        this.lastError = err ? err.message : String(err);
        console.error('[ScratchLinkBridge] Server error:', err);
      }
      if (this.server === server) {
        this.server = null;
      }
    });

    server.listen(BRIDGE_PORT, BRIDGE_HOST, () => {
      this.status = 'running';
      this.lastError = null;
    });

    this.server = server;
  }

  stop () {
    for (const [, sess] of this.sessions) {
      sess.ws.close();
    }
    this.sessions.clear();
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
  }
}

module.exports = new ScratchLinkLinuxBridge();

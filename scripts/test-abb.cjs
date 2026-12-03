const assert = require('assert');
const crypto = require('crypto');
const net = require('net');
const os = require('os');
const path = require('path');
const Module = require('module');
const {EventEmitter} = require('events');

const {parseDeviceFilterRule, matchesDeviceFilterRule} = require('../src-main/abb-filter');

// 1. Unit tests for abb-filter.js
{
  const parsed = parseDeviceFilterRule('ROBOT_XXXX');
  assert.strictEqual(parsed.valid, true);
  assert.strictEqual(parsed.active, true);
  assert.strictEqual(parsed.kind, 'mask');

  assert.strictEqual(matchesDeviceFilterRule({name: 'ROBOT_0001'}, 'ROBOT_XXXX').matched, true);
  assert.strictEqual(matchesDeviceFilterRule({name: 'robot_4821'}, 'ROBOT_XXXX').matched, true);
  assert.strictEqual(matchesDeviceFilterRule({name: 'ROBOT_ABCD'}, 'ROBOT_XXXX').matched, false);
  assert.strictEqual(matchesDeviceFilterRule({name: 'ROBOT_123'}, 'ROBOT_XXXX').matched, false);
  assert.strictEqual(matchesDeviceFilterRule({name: 'ROBOT_12345'}, 'ROBOT_XXXX').matched, false);

  assert.strictEqual(matchesDeviceFilterRule({name: 'BOT_09_AB'}, 'BOT_##_??').matched, true);
  assert.strictEqual(matchesDeviceFilterRule({name: 'BOT_9_AB'}, 'BOT_##_??').matched, false);

  assert.strictEqual(matchesDeviceFilterRule({name: 'ESP32_CAR'}, 'ESP32_*, Arduino_*').matched, true);
  assert.strictEqual(matchesDeviceFilterRule({name: 'Arduino_Uno_R4'}, 'ESP32_*, Arduino_*').matched, true);
  assert.strictEqual(matchesDeviceFilterRule({name: 'JBL_Flip'}, 'ESP32_*, Arduino_*').matched, false);

  assert.strictEqual(matchesDeviceFilterRule({name: 'CAR_905'}, '/^CAR_\\d{3}$/i').matched, true);
  assert.strictEqual(matchesDeviceFilterRule({name: 'CAR_90'}, '/^CAR_\\d{3}$/i').matched, false);

  const badRegex = parseDeviceFilterRule('/[unclosed/');
  assert.strictEqual(badRegex.valid, false);
  assert.strictEqual(matchesDeviceFilterRule({name: 'ANY'}, '/[unclosed/').matched, false);

  assert.strictEqual(matchesDeviceFilterRule({name: 'Anything'}, '').matched, true);
  assert.strictEqual(
    matchesDeviceFilterRule({name: 'Dev', serviceUuids: ['6e400001-b5a3-f393-e0a9-e50e24dcca9e']}, '6e400001').matched,
    true
  );
  console.log('[PASS] abb-filter.js unit tests');
}

// 2. Integration test for UliAdvancedBluetoothBridge WebSocket + picker + filter + logs
const runBridgeTest = async () => {
  const tmpDir = path.join(os.tmpdir(), `uli-abb-test-${process.pid}-${Date.now()}`);
  const origLoad = Module._load;
  Module._load = function (request, parent, isMain) {
    if (request === 'electron') {
      return {
        app: {
          getPath: () => tmpDir
        }
      };
    }
    return origLoad.apply(this, arguments);
  };

  let bridge;
  try {
    const settings = require('../src-main/settings');
    settings.scratchLinkBridge = true;
    settings.abbSelectionMode = 'picker';
    settings.abbFilterRule = 'ROBOT_XXXX';
    settings.abbIgnoreExtensionFilters = false;
    settings.abbAutoPickSingle = false;

    bridge = require('../src-main/scratch-link-bridge');

    // Mock helper communication without touching real Bluetooth hardware
    const fakeHelper = new EventEmitter();
    fakeHelper.killed = false;
    fakeHelper.kill = () => {
      fakeHelper.killed = true;
    };
    fakeHelper.stdin = {
      write: (line) => {
        const req = JSON.parse(line.trim());
        setImmediate(() => {
          bridge._handleHelperMessage({reqId: req.reqId, ok: true, result: null});
          if (req.cmd === 'discover') {
            bridge._handleHelperMessage({
              event: 'didDiscoverPeripheral',
              sessionId: req.sessionId,
              peripheral: {
                peripheralId: 'dev-noise',
                name: 'Kitchen Speaker',
                address: 'AA:BB:CC:00:00:01',
                rssi: -40,
                transport: 'ble',
                serviceUuids: [],
                matchedExtensionFilters: true
              }
            });
            bridge._handleHelperMessage({
              event: 'didDiscoverPeripheral',
              sessionId: req.sessionId,
              peripheral: {
                peripheralId: 'dev-robot-1',
                name: 'ROBOT_1042',
                address: 'AA:BB:CC:00:00:02',
                rssi: -65,
                transport: 'ble',
                serviceUuids: ['f005'],
                matchedExtensionFilters: true
              }
            });
            bridge._handleHelperMessage({
              event: 'didDiscoverPeripheral',
              sessionId: req.sessionId,
              peripheral: {
                peripheralId: 'dev-robot-2',
                name: 'ROBOT_2099',
                address: 'AA:BB:CC:00:00:03',
                rssi: -70,
                transport: 'ble',
                serviceUuids: ['f005'],
                matchedExtensionFilters: true
              }
            });
          } else if (req.cmd === 'write') {
            bridge._handleHelperMessage({
              event: 'characteristicDidChange',
              sessionId: req.sessionId,
              serviceId: 'f005',
              characteristicId: 'f006',
              message: Buffer.from([0xDE, 0xAD, 0xBE, 0xEF]).toString('base64')
            });
          }
        });
      }
    };
    bridge._ensureHelper = () => fakeHelper;

    // Bind to an ephemeral port? ScratchLinkBridge uses 20111; check if free
    await new Promise((resolve) => {
      bridge.once('status-changed', (st) => {
        if (st.status === 'running' || st.status === 'error') resolve();
      });
      bridge.start();
    });
    assert.strictEqual(bridge.status, 'running', `Expected running status, got ${bridge.status}: ${bridge.lastError}`);
    assert.strictEqual(bridge.getStatus().port, 20112);
    assert.strictEqual(bridge.getStatus().wsUrl, 'ws://127.0.0.1:20112');

    let pickerRequestedCount = 0;
    bridge.on('picker-requested', () => {
      pickerRequestedCount += 1;
    });

    // Connect a minimal WebSocket client
    const ws = await new Promise((resolve, reject) => {
      const sock = net.createConnection({host: '127.0.0.1', port: 20112}, () => {
        const key = crypto.randomBytes(16).toString('base64');
        sock.write(
          'GET /abb/ble?abbLogs=1 HTTP/1.1\r\n' +
          'Host: 127.0.0.1:20112\r\n' +
          'Upgrade: websocket\r\n' +
          'Connection: Upgrade\r\n' +
          `Sec-WebSocket-Key: ${key}\r\n` +
          'Sec-WebSocket-Version: 13\r\n\r\n'
        );
      });
      let headBuf = Buffer.alloc(0);
      let upgraded = false;
      let frameBuf = Buffer.alloc(0);
      const messages = [];
      const waiters = [];

      const dispatchMsg = (txt) => {
        const parsed = JSON.parse(txt);
        if (waiters.length > 0) {
          for (let i = 0; i < waiters.length; i++) {
            if (waiters[i].pred(parsed)) {
              const w = waiters.splice(i, 1)[0];
              w.resolve(parsed);
              return;
            }
          }
        }
        messages.push(parsed);
      };

      sock.on('data', (chunk) => {
        if (!upgraded) {
          headBuf = Buffer.concat([headBuf, chunk]);
          const idx = headBuf.indexOf('\r\n\r\n');
          if (idx === -1) return;
          upgraded = true;
          frameBuf = headBuf.subarray(idx + 4);
          resolve({
            sendJSON: (obj) => {
              const data = Buffer.from(JSON.stringify(obj), 'utf8');
              const mask = crypto.randomBytes(4);
              let header;
              if (data.length < 126) {
                header = Buffer.alloc(2);
                header[0] = 0x81;
                header[1] = 0x80 | data.length;
              } else {
                header = Buffer.alloc(4);
                header[0] = 0x81;
                header[1] = 0x80 | 126;
                header.writeUInt16BE(data.length, 2);
              }
              const masked = Buffer.alloc(data.length);
              for (let i = 0; i < data.length; i++) masked[i] = data[i] ^ mask[i & 3];
              sock.write(Buffer.concat([header, mask, masked]));
            },
            waitFor: (pred, timeoutMs = 3000) => {
              for (let i = 0; i < messages.length; i++) {
                if (pred(messages[i])) {
                  return Promise.resolve(messages.splice(i, 1)[0]);
                }
              }
              return new Promise((res, rej) => {
                const t = setTimeout(() => rej(new Error('WS waitFor timeout')), timeoutMs);
                waiters.push({
                  pred,
                  resolve: (m) => {
                    clearTimeout(t);
                    res(m);
                  }
                });
              });
            },
            drainMessages: () => messages.splice(0, messages.length),
            close: () => sock.end()
          });
        } else {
          frameBuf = Buffer.concat([frameBuf, chunk]);
        }

        while (frameBuf.length >= 2) {
          let len = frameBuf[1] & 0x7f;
          let off = 2;
          if (len === 126) {
            if (frameBuf.length < 4) return;
            len = frameBuf.readUInt16BE(2);
            off = 4;
          }
          if (frameBuf.length < off + len) return;
          const payload = frameBuf.subarray(off, off + len);
          const opcode = frameBuf[0] & 0x0f;
          frameBuf = frameBuf.subarray(off + len);
          if (opcode === 0x1) dispatchMsg(payload.toString('utf8'));
        }
      });
      sock.on('error', reject);
    });

    ws.sendJSON({jsonrpc: '2.0', id: 1, method: 'getVersion'});
    const verResp = await ws.waitFor((m) => m.id === 1);
    assert.strictEqual(verResp.result.protocol, '1.2');
    assert.strictEqual(verResp.result.abb, require('../package.json').version);

    ws.sendJSON({jsonrpc: '2.0', id: 2, method: 'discover', params: {filters: [{services: ['f005']}]}});
    await ws.waitFor((m) => m.id === 2);

    // Wait briefly for simulated discoveries to arrive
    await new Promise((r) => setTimeout(r, 50));
    assert.strictEqual(pickerRequestedCount, 1);

    // In picker mode, NO didDiscoverPeripheral should have been forwarded to ws yet!
    const prePickMsgs = ws.drainMessages().filter((m) => m.method === 'didDiscoverPeripheral');
    assert.strictEqual(prePickMsgs.length, 0, 'Picker mode must not auto-forward devices before user picks');

    const sessions = bridge.getSessions();
    assert.strictEqual(sessions.length, 1);
    const sid = sessions[0].sessionId;
    const devices = bridge.getDevices(sid);
    assert.strictEqual(devices.length, 3);
    assert.strictEqual(devices.find((d) => d.peripheralId === 'dev-noise').visibleInPicker, false);
    assert.strictEqual(devices.find((d) => d.peripheralId === 'dev-robot-1').visibleInPicker, true);
    assert.strictEqual(devices.find((d) => d.peripheralId === 'dev-robot-2').visibleInPicker, true);

    // User picks the second robot (NOT the closest one!)
    await bridge.selectDevice(sid, 'dev-robot-2');
    const pickedCall = await ws.waitFor((m) => m.method === 'didDiscoverPeripheral');
    assert.strictEqual(pickedCall.params.peripheralId, 'dev-robot-2');
    assert.strictEqual(pickedCall.params.name, 'ROBOT_2099');

    ws.sendJSON({jsonrpc: '2.0', id: 3, method: 'connect', params: {peripheralId: 'dev-robot-2'}});
    await ws.waitFor((m) => m.id === 3);

    ws.sendJSON({
      jsonrpc: '2.0',
      id: 4,
      method: 'write',
      params: {
        serviceId: 'f005',
        characteristicId: 'f006',
        message: Buffer.from([0x01, 0x02, 0x03]).toString('base64'),
        encoding: 'base64'
      }
    });
    await ws.waitFor((m) => m.id === 4);

    // Expect notification + abb.didLog delivery back to extension!
    const notifyMsg = await ws.waitFor((m) => m.method === 'characteristicDidChange');
    assert.strictEqual(Buffer.from(notifyMsg.params.message, 'base64').toString('hex'), 'deadbeef');

    ws.sendJSON({jsonrpc: '2.0', id: 5, method: 'abb.getLogs', params: {limit: 50}});
    const logsResp = await ws.waitFor((m) => m.id === 5);
    assert(logsResp.result.logs.some((l) => l.level === 'tx' && l.message.includes('01 02 03')));
    assert(logsResp.result.logs.some((l) => l.level === 'rx' && l.message.includes('DE AD BE EF')));

    ws.close();

    // Test high-level window.UliABB.requestDevice() picker flow
    const reqPromise = bridge.requestDevice({mode: 'ble', acceptAllDevices: true});
    await new Promise((r) => setTimeout(r, 40));
    const reqSession = bridge.getSessions().find((s) => s.isVirtualRequest || s.waitingForPick);
    assert(reqSession, 'Expected active virtual requestDevice session');
    await bridge.selectDevice(reqSession.sessionId, 'dev-robot-1');
    const chosen = await reqPromise;
    assert.strictEqual(chosen.peripheralId, 'dev-robot-1');
    assert.strictEqual(chosen.name, 'ROBOT_1042');
    assert.strictEqual(chosen.wsUrl, 'ws://127.0.0.1:20112/abb/ble');

    console.log('[PASS] Uli ABB WebSocket + picker + filter + log delivery + requestDevice integration tests');
  } finally {
    if (bridge) bridge.stop();
    Module._load = origLoad;
  }
};

runBridgeTest().catch((err) => {
  console.error(err);
  process.exit(1);
});

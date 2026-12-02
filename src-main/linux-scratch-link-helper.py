#!/usr/bin/env python3
"""
UliBlock Linux Scratch Link Helper
Bridges Scratch Link JSON-RPC commands (BLE & Classic BT) to Linux BlueZ over D-Bus
and RFCOMM sockets. Uses PyGObject (Gio/GLib) when available, with a gdbus CLI fallback.
"""

import base64
import json
import os
import re
import socket
import subprocess
import sys
import threading
import time
import traceback

try:
    import gi
    gi.require_version('Gio', '2.0')
    gi.require_version('GLib', '2.0')
    from gi.repository import Gio, GLib
    HAS_GI = True
except Exception:
    HAS_GI = False


stdout_lock = threading.Lock()


def emit(obj):
    line = json.dumps(obj, separators=(',', ':'))
    with stdout_lock:
        sys.stdout.write(line + '\n')
        sys.stdout.flush()


def emit_log(level='info', source='helper', message='', data=None, session_id=''):
    payload = {
        'event': 'helperLog',
        'level': level,
        'source': source,
        'message': str(message),
    }
    if session_id:
        payload['sessionId'] = session_id
    if data is not None:
        payload['data'] = data
    emit(payload)


def normalize_uuid(val):
    if val is None:
        return ''
    if isinstance(val, int):
        return f'0000{val & 0xffff:04x}-0000-1000-8000-00805f9b34fb'
    s = str(val).strip().lower()
    if s.startswith('0x'):
        try:
            num = int(s, 16)
            return f'0000{num & 0xffff:04x}-0000-1000-8000-00805f9b34fb'
        except ValueError:
            pass
    if re.fullmatch(r'[0-9a-f]{4}', s):
        return f'0000{s}-0000-1000-8000-00805f9b34fb'
    if re.fullmatch(r'[0-9a-f]{8}', s):
        return f'{s}-0000-1000-8000-00805f9b34fb'
    return s


def match_manufacturer_data(device_mfg, filter_mfg):
    if not filter_mfg:
        return True
    if not isinstance(device_mfg, dict):
        return False
    for company_key, rule in filter_mfg.items():
        try:
            cid = int(company_key, 0) if isinstance(company_key, str) else int(company_key)
        except Exception:
            continue
        raw = device_mfg.get(cid)
        if raw is None:
            raw = device_mfg.get(str(cid))
        if raw is None:
            return False
        data_bytes = bytes(raw)
        prefix = rule.get('dataPrefix') or []
        mask = rule.get('mask') or []
        if len(data_bytes) < len(prefix):
            return False
        matched = True
        for i, expected in enumerate(prefix):
            m = mask[i] if i < len(mask) else 0xff
            if (data_bytes[i] & m) != (expected & m):
                matched = False
                break
        if matched:
            return True
    return False


def match_ble_filters(props, filters):
    if not filters:
        return bool(props.get('Name') or props.get('Alias'))
    dev_uuids = {normalize_uuid(u) for u in (props.get('UUIDs') or [])}
    dev_name = props.get('Name') or props.get('Alias') or ''
    dev_mfg = props.get('ManufacturerData') or {}

    for f in filters:
        if not isinstance(f, dict):
            continue
        ok = True
        services = f.get('services')
        if services:
            req_uuids = [normalize_uuid(s) for s in services]
            if not any(u in dev_uuids for u in req_uuids):
                ok = False
        if ok and 'name' in f and f['name']:
            if dev_name != f['name']:
                ok = False
        if ok and 'namePrefix' in f and f['namePrefix']:
            if not dev_name.startswith(f['namePrefix']):
                ok = False
        if ok and 'manufacturerData' in f and f['manufacturerData']:
            if not match_manufacturer_data(dev_mfg, f['manufacturerData']):
                ok = False
        if ok:
            return True
    return False


def match_bt_filters(props, params):
    major = params.get('majorDeviceClass')
    minor = params.get('minorDeviceClass')
    cls = props.get('Class')
    if major is None and minor is None:
        return bool(props.get('Name') or props.get('Alias'))
    if cls is None:
        return False
    dev_major = (int(cls) >> 8) & 0x1f
    dev_minor = (int(cls) >> 2) & 0x3f
    if major is not None and dev_major != int(major):
        return False
    if minor is not None and dev_minor != int(minor):
        return False
    return True


def find_rfcomm_channel(address):
    try:
        out = subprocess.check_output(
            ['sdptool', 'search', '--bdaddr', address, 'SP'],
            stderr=subprocess.DEVNULL,
            timeout=5,
            text=True,
        )
        m = re.search(r'Channel:\s*(\d+)', out)
        if m:
            return int(m.group(1))
    except Exception:
        pass
    return 1


class BlueZGiBackend:
    def __init__(self):
        self.bus = Gio.bus_get_sync(Gio.BusType.SYSTEM, None)
        self.sessions = {}
        self.lock = threading.RLock()
        self.discovered_sent = {}  # sessionId -> set(devicePath)
        self.notify_subs = {}  # (sessionId, charPath) -> subId

        self.bus.signal_subscribe(
            'org.bluez',
            'org.freedesktop.DBus.ObjectManager',
            'InterfacesAdded',
            '/',
            None,
            Gio.DBusSignalFlags.NONE,
            self._on_interfaces_added,
            None,
        )
        self.bus.signal_subscribe(
            'org.bluez',
            'org.freedesktop.DBus.Properties',
            'PropertiesChanged',
            None,
            None,
            Gio.DBusSignalFlags.NONE,
            self._on_properties_changed,
            None,
        )

    def _call(self, path, iface, method, params_variant=None, timeout_ms=15000):
        return self.bus.call_sync(
            'org.bluez',
            path,
            iface,
            method,
            params_variant,
            None,
            Gio.DBusCallFlags.NONE,
            timeout_ms,
            None,
        )

    def _get_managed_objects(self):
        res = self._call('/', 'org.freedesktop.DBus.ObjectManager', 'GetManagedObjects', None, 8000)
        return res.unpack()[0]

    def _get_adapter_path(self):
        objs = self._get_managed_objects()
        for path, ifaces in objs.items():
            adapter = ifaces.get('org.bluez.Adapter1')
            if adapter is not None:
                if adapter.get('Powered', False):
                    return path
        for path, ifaces in objs.items():
            if 'org.bluez.Adapter1' in ifaces:
                return path
        raise RuntimeError('No Bluetooth adapter found in BlueZ (org.bluez.Adapter1)')

    def _maybe_emit_device(self, session_id, sess, dev_path, props):
        mode = sess['mode']
        ignore_ext = bool(sess.get('ignoreExtensionFilters'))
        if mode == 'ble':
            matched_ext = match_ble_filters(props, sess.get('filters'))
        else:
            matched_ext = match_bt_filters(props, sess.get('params') or {})

        if not ignore_ext and not matched_ext:
            return

        name = str(props.get('Name') or props.get('Alias') or props.get('Address') or 'Bluetooth Device')
        address = str(props.get('Address') or '')
        uuids = sorted({normalize_uuid(u) for u in (props.get('UUIDs') or []) if u})
        sig = f"{name}|{','.join(uuids)}"

        sent = self.discovered_sent.setdefault(session_id, {})
        if isinstance(sent, set):
            sent = {}
            self.discovered_sent[session_id] = sent
        prev_sig = sent.get(dev_path)
        if prev_sig == sig:
            return
        is_update = prev_sig is not None
        sent[dev_path] = sig

        rssi = props.get('RSSI')
        if rssi is None:
            rssi = -60
        emit({
            'event': 'didDiscoverPeripheral',
            'sessionId': session_id,
            'peripheral': {
                'peripheralId': dev_path,
                'name': name,
                'address': address,
                'rssi': int(rssi),
                'transport': mode,
                'serviceUuids': uuids,
                'matchedExtensionFilters': bool(matched_ext),
                'updated': is_update,
            },
        })

    def _on_interfaces_added(self, _conn, _sender, _path, _iface, _signal, parameters):
        obj_path, ifaces = parameters.unpack()
        dev_props = ifaces.get('org.bluez.Device1')
        if not dev_props:
            return
        with self.lock:
            for sid, sess in list(self.sessions.items()):
                if sess.get('discovering'):
                    self._maybe_emit_device(sid, sess, obj_path, dev_props)

    def _on_properties_changed(self, _conn, _sender, obj_path, _iface, _signal, parameters):
        iface_name, changed, _invalidated = parameters.unpack()
        if iface_name == 'org.bluez.Device1':
            with self.lock:
                discovering_sessions = [
                    (sid, sess) for sid, sess in self.sessions.items() if sess.get('discovering')
                ]
            if discovering_sessions:
                try:
                    objs = self._get_managed_objects()
                    dev_props = objs.get(obj_path, {}).get('org.bluez.Device1', {})
                except Exception:
                    dev_props = changed
                with self.lock:
                    for sid, sess in discovering_sessions:
                        if sess.get('discovering'):
                            self._maybe_emit_device(sid, sess, obj_path, dev_props)
        elif iface_name == 'org.bluez.GattCharacteristic1' and 'Value' in changed:
            val_bytes = bytes(changed['Value'])
            b64 = base64.b64encode(val_bytes).decode('ascii')
            with self.lock:
                for sid, sess in list(self.sessions.items()):
                    char_info = (sess.get('notifyingChars') or {}).get(obj_path)
                    if char_info:
                        emit({
                            'event': 'characteristicDidChange',
                            'sessionId': sid,
                            'serviceId': char_info['serviceId'],
                            'characteristicId': char_info['characteristicId'],
                            'message': b64,
                        })

    def handle_discover(self, session_id, params):
        mode = params.get('mode', 'ble')
        ignore_ext = bool(params.get('ignoreExtensionFilters'))
        adapter_path = self._get_adapter_path()

        with self.lock:
            sess = self.sessions.setdefault(session_id, {'mode': mode})
            sess['mode'] = mode
            sess['filters'] = params.get('filters') or []
            sess['params'] = params
            sess['ignoreExtensionFilters'] = ignore_ext
            sess['discovering'] = True
            sess['adapterPath'] = adapter_path
            self.discovered_sent[session_id] = {}

        emit_log('debug', mode, f'BlueZ adapter {adapter_path} starting {mode.upper()} discovery', session_id=session_id)

        transport = 'le' if mode == 'ble' else 'bredr'
        try:
            self._call(
                adapter_path,
                'org.bluez.Adapter1',
                'SetDiscoveryFilter',
                GLib.Variant('(a{sv})', ({'Transport': GLib.Variant('s', transport)},)),
                5000,
            )
        except Exception:
            pass

        try:
            self._call(adapter_path, 'org.bluez.Adapter1', 'StartDiscovery', None, 5000)
        except Exception as err:
            if 'InProgress' not in str(err):
                raise

        objs = self._get_managed_objects()
        with self.lock:
            for obj_path, ifaces in objs.items():
                dev_props = ifaces.get('org.bluez.Device1')
                if dev_props:
                    self._maybe_emit_device(session_id, sess, obj_path, dev_props)
        return None

    def handle_stop_discover(self, session_id):
        adapter_path = None
        with self.lock:
            sess = self.sessions.get(session_id)
            if sess:
                sess['discovering'] = False
                adapter_path = sess.get('adapterPath')
            still_discovering = any(s.get('discovering') for s in self.sessions.values())
        if adapter_path and not still_discovering:
            self._stop_discovery(adapter_path)
        return None

    def _stop_discovery(self, adapter_path):
        if not adapter_path:
            return
        try:
            self._call(adapter_path, 'org.bluez.Adapter1', 'StopDiscovery', None, 3000)
        except Exception:
            pass

    def _refresh_gatt_map(self, session_id, dev_path):
        objs = self._get_managed_objects()
        services_by_path = {}
        chars_by_key = {}
        svc_summary = {}
        for obj_path, ifaces in objs.items():
            svc = ifaces.get('org.bluez.GattService1')
            if svc and svc.get('Device') == dev_path:
                suuid = normalize_uuid(svc.get('UUID'))
                services_by_path[obj_path] = suuid
                svc_summary.setdefault(suuid, [])
        for obj_path, ifaces in objs.items():
            ch = ifaces.get('org.bluez.GattCharacteristic1')
            if ch:
                svc_path = ch.get('Service')
                if svc_path in services_by_path:
                    suuid = services_by_path[svc_path]
                    cuuid = normalize_uuid(ch.get('UUID'))
                    chars_by_key[(suuid, cuuid)] = obj_path
                    svc_summary.setdefault(suuid, []).append(cuuid)
        with self.lock:
            sess = self.sessions.get(session_id)
            if sess:
                sess['chars'] = chars_by_key
        emit_log(
            'debug',
            'ble',
            f'Resolved {len(svc_summary)} GATT service(s) and {len(chars_by_key)} characteristic(s)',
            data={'services': [{'service': k, 'characteristics': v} for k, v in svc_summary.items()]},
            session_id=session_id,
        )
        return chars_by_key

    def _find_char_path(self, session_id, service_id, char_id):
        suuid = normalize_uuid(service_id)
        cuuid = normalize_uuid(char_id)
        with self.lock:
            sess = self.sessions.get(session_id)
            if not sess:
                raise RuntimeError('Session not connected')
            char_path = (sess.get('chars') or {}).get((suuid, cuuid))
            dev_path = sess.get('devicePath')
        if not char_path and dev_path:
            chars = self._refresh_gatt_map(session_id, dev_path)
            char_path = chars.get((suuid, cuuid))
        if not char_path:
            raise RuntimeError(f'Characteristic not found: {service_id}/{char_id}')
        return char_path

    def handle_connect(self, session_id, params):
        peripheral_id = params['peripheralId']
        with self.lock:
            sess = self.sessions.setdefault(session_id, {'mode': params.get('mode', 'ble')})
            sess['discovering'] = False
            sess['devicePath'] = peripheral_id
            adapter_path = sess.get('adapterPath')
            mode = sess.get('mode', 'ble')

        self._stop_discovery(adapter_path)

        objs = self._get_managed_objects()
        dev_props = objs.get(peripheral_id, {}).get('org.bluez.Device1')
        if not dev_props:
            raise RuntimeError(f'Bluetooth device not found: {peripheral_id}')

        if not dev_props.get('Connected', False):
            self._call(peripheral_id, 'org.bluez.Device1', 'Connect', None, 20000)

        if mode == 'ble':
            deadline = time.time() + 12.0
            while time.time() < deadline:
                objs = self._get_managed_objects()
                dp = objs.get(peripheral_id, {}).get('org.bluez.Device1', {})
                if dp.get('ServicesResolved', False):
                    break
                time.sleep(0.15)
            self._refresh_gatt_map(session_id, peripheral_id)
        else:
            address = dev_props.get('Address')
            if not address:
                raise RuntimeError('Bluetooth device has no MAC address')
            channel = find_rfcomm_channel(address)
            sock = socket.socket(socket.AF_BLUETOOTH, socket.SOCK_STREAM, socket.BTPROTO_RFCOMM)
            sock.settimeout(12.0)
            sock.connect((address, channel))
            sock.settimeout(None)
            with self.lock:
                sess['rfcomm'] = sock
            t = threading.Thread(target=self._rfcomm_reader, args=(session_id, sock), daemon=True)
            t.start()

        return None

    def _rfcomm_reader(self, session_id, sock):
        try:
            while True:
                data = sock.recv(4096)
                if not data:
                    break
                b64 = base64.b64encode(data).decode('ascii')
                emit({
                    'event': 'didReceiveMessage',
                    'sessionId': session_id,
                    'message': b64,
                })
        except Exception:
            pass
        finally:
            emit({'event': 'sessionDisconnected', 'sessionId': session_id})

    def handle_start_notifications(self, session_id, params):
        service_id = params['serviceId']
        char_id = params['characteristicId']
        char_path = self._find_char_path(session_id, service_id, char_id)
        with self.lock:
            sess = self.sessions[session_id]
            notifying = sess.setdefault('notifyingChars', {})
            notifying[char_path] = {
                'serviceId': service_id,
                'characteristicId': char_id,
            }
        try:
            self._call(char_path, 'org.bluez.GattCharacteristic1', 'StartNotify', None, 10000)
        except Exception as err:
            if 'Already notifying' not in str(err):
                raise
        return None

    def handle_stop_notifications(self, session_id, params):
        char_path = self._find_char_path(session_id, params['serviceId'], params['characteristicId'])
        with self.lock:
            sess = self.sessions.get(session_id)
            if sess and 'notifyingChars' in sess:
                sess['notifyingChars'].pop(char_path, None)
        try:
            self._call(char_path, 'org.bluez.GattCharacteristic1', 'StopNotify', None, 5000)
        except Exception:
            pass
        return None

    def handle_read(self, session_id, params):
        service_id = params['serviceId']
        char_id = params['characteristicId']
        char_path = self._find_char_path(session_id, service_id, char_id)
        res = self._call(
            char_path,
            'org.bluez.GattCharacteristic1',
            'ReadValue',
            GLib.Variant('(a{sv})', ({},)),
            10000,
        )
        raw = bytes(res.unpack()[0])
        if params.get('startNotifications'):
            self.handle_start_notifications(session_id, params)
        return {
            'message': base64.b64encode(raw).decode('ascii'),
            'encoding': 'base64',
        }

    def handle_write(self, session_id, params):
        char_path = self._find_char_path(session_id, params['serviceId'], params['characteristicId'])
        encoding = params.get('encoding', 'base64')
        msg = params.get('message', '')
        if encoding == 'base64':
            raw = base64.b64decode(msg)
        else:
            raw = msg.encode('utf-8')
        write_type = 'request' if params.get('withResponse') else 'command'
        self._call(
            char_path,
            'org.bluez.GattCharacteristic1',
            'WriteValue',
            GLib.Variant('(aya{sv})', (raw, {'type': GLib.Variant('s', write_type)})),
            10000,
        )
        return len(raw)

    def handle_send(self, session_id, params):
        with self.lock:
            sess = self.sessions.get(session_id)
            sock = sess.get('rfcomm') if sess else None
        if not sock:
            raise RuntimeError('RFCOMM socket not connected')
        encoding = params.get('encoding', 'base64')
        msg = params.get('message', '')
        raw = base64.b64decode(msg) if encoding == 'base64' else msg.encode('utf-8')
        sock.sendall(raw)
        return len(raw)

    def handle_disconnect(self, session_id):
        with self.lock:
            sess = self.sessions.pop(session_id, None)
            self.discovered_sent.pop(session_id, None)
        if not sess:
            return None
        if sess.get('discovering'):
            self._stop_discovery(sess.get('adapterPath'))
        sock = sess.get('rfcomm')
        if sock:
            try:
                sock.close()
            except Exception:
                pass
        for char_path in list((sess.get('notifyingChars') or {}).keys()):
            try:
                self._call(char_path, 'org.bluez.GattCharacteristic1', 'StopNotify', None, 2000)
            except Exception:
                pass
        return None


class BlueZGdbusFallbackBackend:
    """Fallback backend when python3-gi is absent, using gdbus CLI + AF_BLUETOOTH."""
    def __init__(self):
        self.sessions = {}
        self.lock = threading.RLock()
        self.discovered_sent = {}

    def _gdbus(self, args, timeout=12):
        return subprocess.check_output(
            ['gdbus', *args],
            stderr=subprocess.STDOUT,
            text=True,
            timeout=timeout,
        )

    def _find_adapter_and_devices(self):
        out = self._gdbus([
            'call', '--system', '--dest', 'org.bluez',
            '--object-path', '/',
            '--method', 'org.freedesktop.DBus.ObjectManager.GetManagedObjects',
        ])
        adapter_path = None
        devices = {}
        services = {}
        chars = {}
        # Split top-level object paths '/org/bluez/...'
        parts = re.split(r"(?='/org/bluez/)", out)
        for part in parts:
            m_path = re.match(r"^'(/org/bluez/[^']+)'\s*:", part)
            if not m_path:
                continue
            obj_path = m_path.group(1)
            if "'org.bluez.Adapter1'" in part and not adapter_path:
                adapter_path = obj_path
            if "'org.bluez.Device1'" in part:
                name_m = re.search(r"'Name':\s*<'([^']*)'>", part)
                alias_m = re.search(r"'Alias':\s*<'([^']*)'>", part)
                addr_m = re.search(r"'Address':\s*<'([^']*)'>", part)
                rssi_m = re.search(r"'RSSI':\s*<(?:int16\s+)?(-?\d+)>", part)
                cls_m = re.search(r"'Class':\s*<(?:uint32\s+)?(\d+)>", part)
                uuids_m = re.search(r"'UUIDs':\s*<\[([^\]]*)\]>", part)
                uuids = re.findall(r"'([^']+)'", uuids_m.group(1)) if uuids_m else []
                devices[obj_path] = {
                    'Name': name_m.group(1) if name_m else '',
                    'Alias': alias_m.group(1) if alias_m else '',
                    'Address': addr_m.group(1) if addr_m else '',
                    'RSSI': int(rssi_m.group(1)) if rssi_m else -60,
                    'Class': int(cls_m.group(1)) if cls_m else None,
                    'UUIDs': uuids,
                    'Connected': "'Connected': <true>" in part,
                    'ServicesResolved': "'ServicesResolved': <true>" in part,
                }
            if "'org.bluez.GattService1'" in part:
                dev_m = re.search(r"'Device':\s*<objectpath\s+'([^']+)'>", part)
                uuid_m = re.search(r"'UUID':\s*<'([^']+)'>", part)
                if dev_m and uuid_m:
                    services[obj_path] = (dev_m.group(1), normalize_uuid(uuid_m.group(1)))
            if "'org.bluez.GattCharacteristic1'" in part:
                svc_m = re.search(r"'Service':\s*<objectpath\s+'([^']+)'>", part)
                uuid_m = re.search(r"'UUID':\s*<'([^']+)'>", part)
                if svc_m and uuid_m:
                    chars[obj_path] = (svc_m.group(1), normalize_uuid(uuid_m.group(1)))
        return adapter_path, devices, services, chars

    def handle_discover(self, session_id, params):
        mode = params.get('mode', 'ble')
        ignore_ext = bool(params.get('ignoreExtensionFilters'))
        adapter_path, _, _, _ = self._find_adapter_and_devices()
        if not adapter_path:
            raise RuntimeError('No Bluetooth adapter found in BlueZ')

        with self.lock:
            sess = self.sessions.setdefault(session_id, {'mode': mode})
            sess['mode'] = mode
            sess['filters'] = params.get('filters') or []
            sess['params'] = params
            sess['ignoreExtensionFilters'] = ignore_ext
            sess['discovering'] = True
            sess['adapterPath'] = adapter_path
            self.discovered_sent[session_id] = {}

        emit_log('debug', mode, f'gdbus fallback adapter {adapter_path} starting {mode.upper()} discovery', session_id=session_id)

        transport = 'le' if mode == 'ble' else 'bredr'
        try:
            self._gdbus([
                'call', '--system', '--dest', 'org.bluez',
                '--object-path', adapter_path,
                '--method', 'org.bluez.Adapter1.SetDiscoveryFilter',
                f"{{'Transport': <'{transport}'>}}",
            ])
        except Exception:
            pass
        try:
            self._gdbus([
                'call', '--system', '--dest', 'org.bluez',
                '--object-path', adapter_path,
                '--method', 'org.bluez.Adapter1.StartDiscovery',
            ])
        except Exception as err:
            if 'InProgress' not in str(err):
                raise

        def poll_loop():
            while True:
                with self.lock:
                    cur = self.sessions.get(session_id)
                    if not cur or not cur.get('discovering'):
                        break
                try:
                    _, devices, _, _ = self._find_adapter_and_devices()
                    for dev_path, props in devices.items():
                        matched_ext = match_ble_filters(props, sess.get('filters')) if mode == 'ble' else match_bt_filters(props, params)
                        if not ignore_ext and not matched_ext:
                            continue
                        name = str(props.get('Name') or props.get('Alias') or props.get('Address') or 'Bluetooth Device')
                        uuids = sorted({normalize_uuid(u) for u in (props.get('UUIDs') or []) if u})
                        sig = f"{name}|{','.join(uuids)}"
                        sent = self.discovered_sent.setdefault(session_id, {})
                        prev_sig = sent.get(dev_path)
                        if prev_sig == sig:
                            continue
                        is_update = prev_sig is not None
                        sent[dev_path] = sig
                        emit({
                            'event': 'didDiscoverPeripheral',
                            'sessionId': session_id,
                            'peripheral': {
                                'peripheralId': dev_path,
                                'name': name,
                                'address': str(props.get('Address') or ''),
                                'rssi': int(props.get('RSSI') or -60),
                                'transport': mode,
                                'serviceUuids': uuids,
                                'matchedExtensionFilters': bool(matched_ext),
                                'updated': is_update,
                            },
                        })
                except Exception:
                    pass
                time.sleep(0.8)

        threading.Thread(target=poll_loop, daemon=True).start()
        return None

    def handle_stop_discover(self, session_id):
        adapter_path = None
        with self.lock:
            sess = self.sessions.get(session_id)
            if sess:
                sess['discovering'] = False
                adapter_path = sess.get('adapterPath')
            still_discovering = any(s.get('discovering') for s in self.sessions.values())
        if adapter_path and not still_discovering:
            try:
                self._gdbus([
                    'call', '--system', '--dest', 'org.bluez',
                    '--object-path', adapter_path,
                    '--method', 'org.bluez.Adapter1.StopDiscovery',
                ], timeout=3)
            except Exception:
                pass
        return None

    def _find_char_path(self, session_id, service_id, char_id):
        suuid = normalize_uuid(service_id)
        cuuid = normalize_uuid(char_id)
        with self.lock:
            sess = self.sessions.get(session_id)
            if not sess:
                raise RuntimeError('Session not connected')
            dev_path = sess.get('devicePath')
        _, _, services, chars = self._find_adapter_and_devices()
        for char_path, (svc_path, ch_uuid) in chars.items():
            svc_info = services.get(svc_path)
            if svc_info and svc_info[0] == dev_path and svc_info[1] == suuid and ch_uuid == cuuid:
                return char_path
        raise RuntimeError(f'Characteristic not found: {service_id}/{char_id}')

    def handle_connect(self, session_id, params):
        peripheral_id = params['peripheralId']
        with self.lock:
            sess = self.sessions.setdefault(session_id, {'mode': params.get('mode', 'ble')})
            sess['discovering'] = False
            sess['devicePath'] = peripheral_id
            adapter_path = sess.get('adapterPath')
            mode = sess.get('mode', 'ble')

        if adapter_path:
            try:
                self._gdbus([
                    'call', '--system', '--dest', 'org.bluez',
                    '--object-path', adapter_path,
                    '--method', 'org.bluez.Adapter1.StopDiscovery',
                ], timeout=4)
            except Exception:
                pass

        _, devices, _, _ = self._find_adapter_and_devices()
        dev_props = devices.get(peripheral_id)
        if not dev_props:
            raise RuntimeError(f'Bluetooth device not found: {peripheral_id}')
        if not dev_props.get('Connected'):
            self._gdbus([
                'call', '--system', '--dest', 'org.bluez',
                '--object-path', peripheral_id,
                '--method', 'org.bluez.Device1.Connect',
            ], timeout=20)

        if mode == 'ble':
            deadline = time.time() + 12.0
            while time.time() < deadline:
                _, devices, _, _ = self._find_adapter_and_devices()
                if devices.get(peripheral_id, {}).get('ServicesResolved'):
                    break
                time.sleep(0.2)
        else:
            address = dev_props.get('Address')
            if not address:
                raise RuntimeError('Bluetooth device has no MAC address')
            channel = find_rfcomm_channel(address)
            sock = socket.socket(socket.AF_BLUETOOTH, socket.SOCK_STREAM, socket.BTPROTO_RFCOMM)
            sock.settimeout(12.0)
            sock.connect((address, channel))
            sock.settimeout(None)
            with self.lock:
                sess['rfcomm'] = sock

            def rfcomm_reader():
                try:
                    while True:
                        data = sock.recv(4096)
                        if not data:
                            break
                        emit({
                            'event': 'didReceiveMessage',
                            'sessionId': session_id,
                            'message': base64.b64encode(data).decode('ascii'),
                        })
                except Exception:
                    pass
                finally:
                    emit({'event': 'sessionDisconnected', 'sessionId': session_id})

            threading.Thread(target=rfcomm_reader, daemon=True).start()
        return None

    def handle_start_notifications(self, session_id, params):
        service_id = params['serviceId']
        char_id = params['characteristicId']
        char_path = self._find_char_path(session_id, service_id, char_id)
        self._gdbus([
            'call', '--system', '--dest', 'org.bluez',
            '--object-path', char_path,
            '--method', 'org.bluez.GattCharacteristic1.StartNotify',
        ])
        proc = subprocess.Popen(
            ['gdbus', 'monitor', '--system', '--dest', 'org.bluez', '--object-path', char_path],
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            text=True,
        )
        with self.lock:
            sess = self.sessions[session_id]
            procs = sess.setdefault('monitorProcs', {})
            procs[char_path] = proc

        def monitor_loop():
            try:
                for line in proc.stdout:
                    if "'Value':" in line:
                        m = re.search(r"'Value':\s*<\[([^\]]*)\]>", line)
                        if m:
                            vals = [int(x.strip(), 0) for x in m.group(1).split(',') if x.strip()]
                            emit({
                                'event': 'characteristicDidChange',
                                'sessionId': session_id,
                                'serviceId': service_id,
                                'characteristicId': char_id,
                                'message': base64.b64encode(bytes(vals)).decode('ascii'),
                            })
            except Exception:
                pass

        threading.Thread(target=monitor_loop, daemon=True).start()
        return None

    def handle_stop_notifications(self, session_id, params):
        char_path = self._find_char_path(session_id, params['serviceId'], params['characteristicId'])
        with self.lock:
            sess = self.sessions.get(session_id)
            proc = (sess.get('monitorProcs') or {}).pop(char_path, None) if sess else None
        if proc:
            try:
                proc.terminate()
            except Exception:
                pass
        try:
            self._gdbus([
                'call', '--system', '--dest', 'org.bluez',
                '--object-path', char_path,
                '--method', 'org.bluez.GattCharacteristic1.StopNotify',
            ], timeout=4)
        except Exception:
            pass
        return None

    def handle_read(self, session_id, params):
        char_path = self._find_char_path(session_id, params['serviceId'], params['characteristicId'])
        out = self._gdbus([
            'call', '--system', '--dest', 'org.bluez',
            '--object-path', char_path,
            '--method', 'org.bluez.GattCharacteristic1.ReadValue',
            '{}',
        ])
        m = re.search(r'\[([^\]]*)\]', out)
        vals = [int(x.strip(), 0) for x in m.group(1).split(',') if x.strip()] if m else []
        if params.get('startNotifications'):
            self.handle_start_notifications(session_id, params)
        return {
            'message': base64.b64encode(bytes(vals)).decode('ascii'),
            'encoding': 'base64',
        }

    def handle_write(self, session_id, params):
        char_path = self._find_char_path(session_id, params['serviceId'], params['characteristicId'])
        encoding = params.get('encoding', 'base64')
        msg = params.get('message', '')
        raw = base64.b64decode(msg) if encoding == 'base64' else msg.encode('utf-8')
        arr_str = '[' + ', '.join(f'byte {b}' for b in raw) + ']'
        write_type = 'request' if params.get('withResponse') else 'command'
        self._gdbus([
            'call', '--system', '--dest', 'org.bluez',
            '--object-path', char_path,
            '--method', 'org.bluez.GattCharacteristic1.WriteValue',
            arr_str,
            f"{{'type': <'{write_type}'>}}",
        ])
        return len(raw)

    def handle_send(self, session_id, params):
        with self.lock:
            sess = self.sessions.get(session_id)
            sock = sess.get('rfcomm') if sess else None
        if not sock:
            raise RuntimeError('RFCOMM socket not connected')
        encoding = params.get('encoding', 'base64')
        msg = params.get('message', '')
        raw = base64.b64decode(msg) if encoding == 'base64' else msg.encode('utf-8')
        sock.sendall(raw)
        return len(raw)

    def handle_disconnect(self, session_id):
        with self.lock:
            sess = self.sessions.pop(session_id, None)
            self.discovered_sent.pop(session_id, None)
        if not sess:
            return None
        if sess.get('discovering') and sess.get('adapterPath'):
            try:
                self._gdbus([
                    'call', '--system', '--dest', 'org.bluez',
                    '--object-path', sess['adapterPath'],
                    '--method', 'org.bluez.Adapter1.StopDiscovery',
                ], timeout=3)
            except Exception:
                pass
        sock = sess.get('rfcomm')
        if sock:
            try:
                sock.close()
            except Exception:
                pass
        for proc in (sess.get('monitorProcs') or {}).values():
            try:
                proc.terminate()
            except Exception:
                pass
        return None


def main():
    backend = BlueZGiBackend() if HAS_GI else BlueZGdbusFallbackBackend()

    def dispatch_request(req):
        req_id = req.get('reqId')
        cmd = req.get('cmd')
        session_id = req.get('sessionId', '')
        params = req.get('params') or {}
        try:
            if cmd == 'ping':
                result = {'pong': True, 'hasGi': HAS_GI}
            elif cmd == 'discover':
                result = backend.handle_discover(session_id, params)
            elif cmd == 'stopDiscover':
                result = backend.handle_stop_discover(session_id)
            elif cmd == 'connect':
                result = backend.handle_connect(session_id, params)
            elif cmd == 'startNotifications':
                result = backend.handle_start_notifications(session_id, params)
            elif cmd == 'stopNotifications':
                result = backend.handle_stop_notifications(session_id, params)
            elif cmd == 'read':
                result = backend.handle_read(session_id, params)
            elif cmd == 'write':
                result = backend.handle_write(session_id, params)
            elif cmd == 'send':
                result = backend.handle_send(session_id, params)
            elif cmd == 'disconnect':
                result = backend.handle_disconnect(session_id)
            else:
                raise RuntimeError(f'Unknown command: {cmd}')
            if req_id is not None:
                emit({'reqId': req_id, 'ok': True, 'result': result})
        except Exception as err:
            if req_id is not None:
                emit({
                    'reqId': req_id,
                    'ok': False,
                    'error': str(err),
                    'trace': traceback.format_exc(),
                })

    def stdin_loop(main_loop=None):
        try:
            for line in sys.stdin:
                line = line.strip()
                if not line:
                    continue
                try:
                    req = json.loads(line)
                except Exception:
                    continue
                t = threading.Thread(target=dispatch_request, args=(req,), daemon=True)
                t.start()
        finally:
            if main_loop is not None:
                GLib.idle_add(main_loop.quit)

    emit({'event': 'ready', 'hasGi': HAS_GI})

    if HAS_GI:
        loop = GLib.MainLoop()
        t = threading.Thread(target=stdin_loop, args=(loop,), daemon=True)
        t.start()
        loop.run()
    else:
        stdin_loop(None)


if __name__ == '__main__':
    main()

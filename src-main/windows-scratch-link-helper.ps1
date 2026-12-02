<#
UliBlock Windows Uli ABB (Advanced Bluetooth Bridge) Helper
Bridges Scratch Link JSON-RPC commands (BLE & Classic BT/RFCOMM) to Windows 10/11 WinRT APIs.
Runs out of the box on Windows PowerShell 5.1+ with zero external dependencies.
#>

$ErrorActionPreference = 'Stop'

try {
    [Console]::InputEncoding = [System.Text.Encoding]::UTF8
    [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
} catch {
}

$script:StdoutLock = New-Object object

function Emit-Json {
    param([Parameter(Mandatory = $true)][hashtable]$Obj)
    $json = $Obj | ConvertTo-Json -Compress -Depth 10
    [System.Threading.Monitor]::Enter($script:StdoutLock)
    try {
        [Console]::Out.WriteLine($json)
        [Console]::Out.Flush()
    } finally {
        [System.Threading.Monitor]::Exit($script:StdoutLock)
    }
}

function Emit-Log {
    param(
        [string]$Level = 'info',
        [string]$Source = 'helper',
        [string]$Message = '',
        [hashtable]$Data = $null,
        [string]$SessionId = ''
    )
    $payload = @{
        event = 'helperLog'
        level = $Level
        source = $Source
        message = $Message
    }
    if ($SessionId) { $payload.sessionId = $SessionId }
    if ($Data) { $payload.data = $Data }
    Emit-Json $payload
}

# Load WinRT assemblies and types
try {
    Add-Type -AssemblyName System.Runtime.WindowsRuntime
    $null = [Windows.Devices.Bluetooth.BluetoothLEDevice, Windows.Devices.Bluetooth, ContentType = WindowsRuntime]
    $null = [Windows.Devices.Bluetooth.BluetoothDevice, Windows.Devices.Bluetooth, ContentType = WindowsRuntime]
    $null = [Windows.Devices.Bluetooth.BluetoothCacheMode, Windows.Devices.Bluetooth, ContentType = WindowsRuntime]
    $null = [Windows.Devices.Bluetooth.Advertisement.BluetoothLEAdvertisementWatcher, Windows.Devices.Bluetooth.Advertisement, ContentType = WindowsRuntime]
    $null = [Windows.Devices.Bluetooth.Advertisement.BluetoothLEScanningMode, Windows.Devices.Bluetooth.Advertisement, ContentType = WindowsRuntime]
    $null = [Windows.Devices.Bluetooth.GenericAttributeProfile.GattDeviceService, Windows.Devices.Bluetooth.GenericAttributeProfile, ContentType = WindowsRuntime]
    $null = [Windows.Devices.Bluetooth.GenericAttributeProfile.GattDeviceServicesResult, Windows.Devices.Bluetooth.GenericAttributeProfile, ContentType = WindowsRuntime]
    $null = [Windows.Devices.Bluetooth.GenericAttributeProfile.GattCharacteristicsResult, Windows.Devices.Bluetooth.GenericAttributeProfile, ContentType = WindowsRuntime]
    $null = [Windows.Devices.Bluetooth.GenericAttributeProfile.GattCharacteristic, Windows.Devices.Bluetooth.GenericAttributeProfile, ContentType = WindowsRuntime]
    $null = [Windows.Devices.Bluetooth.GenericAttributeProfile.GattReadResult, Windows.Devices.Bluetooth.GenericAttributeProfile, ContentType = WindowsRuntime]
    $null = [Windows.Devices.Bluetooth.GenericAttributeProfile.GattCommunicationStatus, Windows.Devices.Bluetooth.GenericAttributeProfile, ContentType = WindowsRuntime]
    $null = [Windows.Devices.Bluetooth.GenericAttributeProfile.GattClientCharacteristicConfigurationDescriptorValue, Windows.Devices.Bluetooth.GenericAttributeProfile, ContentType = WindowsRuntime]
    $null = [Windows.Devices.Bluetooth.GenericAttributeProfile.GattWriteOption, Windows.Devices.Bluetooth.GenericAttributeProfile, ContentType = WindowsRuntime]
    $null = [Windows.Devices.Bluetooth.Rfcomm.RfcommDeviceService, Windows.Devices.Bluetooth.Rfcomm, ContentType = WindowsRuntime]
    $null = [Windows.Devices.Bluetooth.Rfcomm.RfcommServiceId, Windows.Devices.Bluetooth.Rfcomm, ContentType = WindowsRuntime]
    $null = [Windows.Devices.Bluetooth.Rfcomm.RfcommDeviceServicesResult, Windows.Devices.Bluetooth.Rfcomm, ContentType = WindowsRuntime]
    $null = [Windows.Devices.Enumeration.DeviceInformation, Windows.Devices.Enumeration, ContentType = WindowsRuntime]
    $null = [Windows.Devices.Enumeration.DeviceInformationCollection, Windows.Devices.Enumeration, ContentType = WindowsRuntime]
    $null = [Windows.Networking.Sockets.StreamSocket, Windows.Networking.Sockets, ContentType = WindowsRuntime]
    $null = [Windows.Storage.Streams.IBuffer, Windows.Storage.Streams, ContentType = WindowsRuntime]
    $null = [Windows.Storage.Streams.Buffer, Windows.Storage.Streams, ContentType = WindowsRuntime]
    $null = [Windows.Storage.Streams.IInputStream, Windows.Storage.Streams, ContentType = WindowsRuntime]
    $null = [Windows.Storage.Streams.IOutputStream, Windows.Storage.Streams, ContentType = WindowsRuntime]
    $null = [Windows.Storage.Streams.DataReader, Windows.Storage.Streams, ContentType = WindowsRuntime]
    $null = [Windows.Storage.Streams.DataWriter, Windows.Storage.Streams, ContentType = WindowsRuntime]
} catch {
    Emit-Log -Level 'error' -Source 'helper' -Message "Failed to load Windows WinRT Bluetooth APIs: $($_.Exception.Message)"
    throw
}

# Native C# WinRT event & buffer bridge:
# 1) Windows PowerShell 5.1's Register-ObjectEvent fails on WinRT TypedEventHandler events.
# 2) Windows PowerShell 5.1 often wraps IBuffer values as System.__ComObject without WinRT projection,
#    causing DataReader.FromBuffer / WindowsRuntimeBufferExtensions.ToArray to fail with cast errors.
if (-not ('UliWinRtEventBridge' -as [type])) {
    $bridgeCode = @'
using System;
using System.Collections.Concurrent;
using System.Linq.Expressions;
using System.Reflection;
using System.Runtime.InteropServices;

public sealed class UliWinRtEventBridge : IDisposable {
    [ComImport]
    [Guid("905a0fe0-bc53-11df-8c49-001e4fc686da")]
    [InterfaceType(ComInterfaceType.InterfaceIsIInspectable)]
    private interface INativeIBuffer {
        uint Capacity { get; }
        uint Length { get; set; }
    }

    [ComImport]
    [Guid("905a0fef-bc53-11df-8c49-001e4fc686da")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IBufferByteAccess {
        void Buffer(out IntPtr value);
    }

    public sealed class EventItem {
        public string Tag;
        public object Metadata;
        public object Sender;
        public object Args;
    }

    public static byte[] ReadBuffer(object bufferObj) {
        if (bufferObj == null) return new byte[0];
        byte[] direct = bufferObj as byte[];
        if (direct != null) return direct;

        INativeIBuffer nativeBuf = bufferObj as INativeIBuffer;
        IBufferByteAccess byteAccess = bufferObj as IBufferByteAccess;
        if (nativeBuf != null && byteAccess != null) {
            uint len = nativeBuf.Length;
            if (len == 0) return new byte[0];
            IntPtr ptr;
            byteAccess.Buffer(out ptr);
            if (ptr == IntPtr.Zero) return new byte[0];
            byte[] result = new byte[(int)len];
            Marshal.Copy(ptr, result, 0, (int)len);
            GC.KeepAlive(bufferObj);
            return result;
        }
        return null;
    }

    private readonly object _target;
    private readonly EventInfo _eventInfo;
    private readonly Delegate _handler;
    private readonly object _token;
    private readonly bool _returnsToken;
    private bool _disposed;

    private UliWinRtEventBridge(object target, string eventName, ConcurrentQueue<EventItem> queue, string tag, object metadata) {
        if (target == null) throw new ArgumentNullException("target");
        _target = target;
        _eventInfo = target.GetType().GetEvent(eventName);
        if (_eventInfo == null) {
            throw new ArgumentException("WinRT event not found: " + eventName + " on " + target.GetType().FullName);
        }

        Type handlerType = _eventInfo.EventHandlerType;
        MethodInfo invoke = handlerType.GetMethod("Invoke");
        ParameterInfo[] pars = invoke.GetParameters();
        ParameterExpression[] pExps = new ParameterExpression[pars.Length];
        for (int i = 0; i < pars.Length; i++) {
            pExps[i] = Expression.Parameter(pars[i].ParameterType, "p" + i);
        }

        Expression senderExpr = pExps.Length > 0
            ? (Expression)Expression.Convert(pExps[0], typeof(object))
            : Expression.Constant(null, typeof(object));
        Expression argsExpr = pExps.Length > 1
            ? (Expression)Expression.Convert(pExps[1], typeof(object))
            : Expression.Constant(null, typeof(object));

        MethodInfo pushMethod = typeof(UliWinRtEventBridge).GetMethod("PushItem", BindingFlags.Static | BindingFlags.Public);
        MethodCallExpression body = Expression.Call(
            pushMethod,
            Expression.Constant(queue, typeof(ConcurrentQueue<EventItem>)),
            Expression.Constant(tag, typeof(string)),
            Expression.Constant(metadata, typeof(object)),
            senderExpr,
            argsExpr
        );

        _handler = Expression.Lambda(handlerType, body, pExps).Compile();
        _returnsToken = _eventInfo.AddMethod.ReturnType != typeof(void);
        _token = _eventInfo.AddMethod.Invoke(_target, new object[] { _handler });
    }

    public static UliWinRtEventBridge Subscribe(object target, string eventName, ConcurrentQueue<EventItem> queue, string tag, object metadata) {
        return new UliWinRtEventBridge(target, eventName, queue, tag, metadata);
    }

    public static void PushItem(ConcurrentQueue<EventItem> queue, string tag, object metadata, object sender, object args) {
        if (queue == null) return;
        queue.Enqueue(new EventItem {
            Tag = tag,
            Metadata = metadata,
            Sender = sender,
            Args = args
        });
    }

    public void Dispose() {
        if (_disposed) return;
        _disposed = true;
        try {
            if (_eventInfo != null && _eventInfo.RemoveMethod != null) {
                if (_returnsToken) {
                    if (_token != null) {
                        _eventInfo.RemoveMethod.Invoke(_target, new object[] { _token });
                    }
                } else {
                    _eventInfo.RemoveMethod.Invoke(_target, new object[] { _handler });
                }
            }
        } catch {
        }
    }
}
'@
    try {
        Add-Type -TypeDefinition $bridgeCode -Language CSharp -ErrorAction Stop
    } catch {
        Emit-Log -Level 'error' -Source 'helper' -Message "Failed to compile WinRT event bridge: $($_.Exception.Message)"
        throw
    }
}

$script:AsTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and
    $_.IsGenericMethodDefinition -and
    $_.GetGenericArguments().Count -eq 1 -and
    $_.GetParameters().Count -eq 1 -and
    $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
})[0]

$script:AsTaskAction = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and
    -not $_.IsGenericMethodDefinition -and
    $_.GetParameters().Count -eq 1 -and
    $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncAction'
})[0]

function Await-WinRtOp {
    param(
        [Parameter(Mandatory = $true)]$Op,
        [Parameter(Mandatory = $true)][Type]$ResultType
    )
    $netTask = $script:AsTaskGeneric.MakeGenericMethod(@($ResultType)).Invoke($null, @($Op))
    return $netTask.GetAwaiter().GetResult()
}

function Await-WinRtAction {
    param([Parameter(Mandatory = $true)]$Action)
    $netTask = $script:AsTaskAction.Invoke($null, @($Action))
    $netTask.GetAwaiter().GetResult()
}

function Normalize-Uuid {
    param($Val)
    if ($null -eq $Val) { return '' }
    if ($Val -is [int] -or $Val -is [long] -or $Val -is [uint32]) {
        return ('0000{0:x4}-0000-1000-8000-00805f9b34fb' -f ([int64]$Val -band 0xffff))
    }
    $s = ([string]$Val).Trim().ToLowerInvariant()
    if ($s.StartsWith('0x')) {
        try {
            $num = [Convert]::ToInt64($s.Substring(2), 16)
            return ('0000{0:x4}-0000-1000-8000-00805f9b34fb' -f ($num -band 0xffff))
        } catch {
        }
    }
    if ($s -match '^[0-9a-f]{4}$') {
        return "0000$s-0000-1000-8000-00805f9b34fb"
    }
    if ($s -match '^[0-9a-f]{8}$') {
        return "$s-0000-1000-8000-00805f9b34fb"
    }
    return $s
}

function Format-BtAddress {
    param([uint64]$Addr)
    $hex = $Addr.ToString('X12')
    return (($hex -split '(.{2})' | Where-Object { $_ -ne '' }) -join ':')
}

function Read-IBufferBytes {
    param($Buffer)
    if ($null -eq $Buffer) {
        return [byte[]]@()
    }
    $rawBuffer = if ($Buffer -is [PSObject]) { $Buffer.PSObject.BaseObject } else { $Buffer }
    $nativeBytes = [UliWinRtEventBridge]::ReadBuffer($rawBuffer)
    if ($null -ne $nativeBytes) {
        return $nativeBytes
    }
    if ($Buffer.Length -eq 0) {
        return [byte[]]@()
    }
    try {
        return [System.Runtime.InteropServices.WindowsRuntime.WindowsRuntimeBufferExtensions]::ToArray($rawBuffer)
    } catch {
        $reader = [Windows.Storage.Streams.DataReader]::FromBuffer($rawBuffer)
        $bytes = New-Object byte[] $Buffer.Length
        $reader.ReadBytes($bytes)
        try { $reader.Dispose() } catch {}
        return $bytes
    }
}

function Match-ManufacturerData {
    param($DevMfg, $FilterMfg)
    if (-not $FilterMfg) { return $true }
    if (-not $DevMfg -or $DevMfg.Count -eq 0) { return $false }
    foreach ($prop in $FilterMfg.PSObject.Properties) {
        $keyStr = [string]$prop.Name
        try {
            if ($keyStr.StartsWith('0x', [System.StringComparison]::OrdinalIgnoreCase)) {
                $cid = [Convert]::ToInt32($keyStr.Substring(2), 16)
            } else {
                $cid = [int]$keyStr
            }
        } catch {
            continue
        }
        if (-not $DevMfg.ContainsKey($cid)) { continue }
        $dataBytes = [byte[]]$DevMfg[$cid]
        $rule = $prop.Value
        $prefix = @()
        if ($rule.dataPrefix) { $prefix = @($rule.dataPrefix) }
        $mask = @()
        if ($rule.mask) { $mask = @($rule.mask) }
        if ($dataBytes.Length -lt $prefix.Length) { continue }
        $ok = $true
        for ($i = 0; $i -lt $prefix.Length; $i++) {
            $m = if ($i -lt $mask.Length) { [int]$mask[$i] } else { 0xff }
            if (([int]$dataBytes[$i] -band $m) -ne ([int]$prefix[$i] -band $m)) {
                $ok = $false
                break
            }
        }
        if ($ok) { return $true }
    }
    return $false
}

function Test-BleFilters {
    param(
        [string]$Name,
        [string[]]$Uuids,
        [hashtable]$MfgData,
        $Filters,
        [bool]$IgnoreExtensionFilters
    )
    if ($IgnoreExtensionFilters) {
        return $true
    }
    if (-not $Filters -or $Filters.Count -eq 0) {
        return (-not [string]::IsNullOrWhiteSpace($Name))
    }
    foreach ($f in $Filters) {
        $ok = $true
        if ($f.services -and $f.services.Count -gt 0) {
            $matchedSvc = $false
            foreach ($req in $f.services) {
                $nu = Normalize-Uuid $req
                if ($Uuids -contains $nu) {
                    $matchedSvc = $true
                    break
                }
            }
            if (-not $matchedSvc) { $ok = $false }
        }
        if ($ok -and $f.name) {
            if ($Name -ne [string]$f.name) { $ok = $false }
        }
        if ($ok -and $f.namePrefix) {
            if (-not $Name.StartsWith([string]$f.namePrefix)) { $ok = $false }
        }
        if ($ok -and $f.manufacturerData) {
            if (-not (Match-ManufacturerData -DevMfg $MfgData -FilterMfg $f.manufacturerData)) {
                $ok = $false
            }
        }
        if ($ok) { return $true }
    }
    return $false
}

function Test-BtFilters {
    param($MajorClass, $MinorClass, [string]$Name, $Params, [bool]$IgnoreExtensionFilters)
    if ($IgnoreExtensionFilters) { return $true }
    $reqMajor = $Params.majorDeviceClass
    $reqMinor = $Params.minorDeviceClass
    if ($null -eq $reqMajor -and $null -eq $reqMinor) {
        return (-not [string]::IsNullOrWhiteSpace($Name))
    }
    if ($null -ne $reqMajor -and $MajorClass -ne [int]$reqMajor) { return $false }
    if ($null -ne $reqMinor -and $MinorClass -ne [int]$reqMinor) { return $false }
    return $true
}

$script:Sessions = @{}
$script:BleCacheByAddr = @{}   # uint64 -> @{ name, uuids, mfg, rssi }
$script:ActiveBleWatcher = $null
$script:BleWatcherBridge = $null
$script:BleWatcherStoppedBridge = $null
$script:WinRtEventQueue = [System.Collections.Concurrent.ConcurrentQueue[UliWinRtEventBridge+EventItem]]::new()
$script:RfcommQueue = [System.Collections.Concurrent.ConcurrentQueue[hashtable]]::new()

function Subscribe-WinRtEvent {
    param(
        [Parameter(Mandatory = $true)]$Target,
        [Parameter(Mandatory = $true)][string]$EventName,
        [Parameter(Mandatory = $true)][string]$Tag,
        $Metadata = $null
    )
    $rawTarget = if ($Target -is [PSObject]) { $Target.PSObject.BaseObject } else { $Target }
    return [UliWinRtEventBridge]::Subscribe($rawTarget, $EventName, $script:WinRtEventQueue, $Tag, $Metadata)
}

function Unsubscribe-WinRtEvent {
    param($Bridge)
    if ($null -ne $Bridge) {
        try { $Bridge.Dispose() } catch {}
    }
}

function Stop-BleWatcherIfUnused {
    $anyDiscovering = $false
    foreach ($s in $script:Sessions.Values) {
        if ($s.discovering -and $s.mode -eq 'ble') {
            $anyDiscovering = $true
            break
        }
    }
    if (-not $anyDiscovering -and $null -ne $script:ActiveBleWatcher) {
        Unsubscribe-WinRtEvent $script:BleWatcherBridge
        Unsubscribe-WinRtEvent $script:BleWatcherStoppedBridge
        $script:BleWatcherBridge = $null
        $script:BleWatcherStoppedBridge = $null
        try { $script:ActiveBleWatcher.Stop() } catch {}
        $script:ActiveBleWatcher = $null
        Emit-Log -Level 'debug' -Source 'ble' -Message 'Stopped Windows BLE advertisement watcher'
    }
}

function Ensure-BleWatcher {
    if ($null -ne $script:ActiveBleWatcher) { return }
    $watcher = New-Object Windows.Devices.Bluetooth.Advertisement.BluetoothLEAdvertisementWatcher
    $watcher.ScanningMode = [Windows.Devices.Bluetooth.Advertisement.BluetoothLEScanningMode]::Active
    $advBridge = $null
    $stopBridge = $null
    try {
        $advBridge = Subscribe-WinRtEvent -Target $watcher -EventName 'Received' -Tag 'ble_adv'
        $stopBridge = Subscribe-WinRtEvent -Target $watcher -EventName 'Stopped' -Tag 'ble_stopped'
        $watcher.Start()
        $script:BleWatcherBridge = $advBridge
        $script:BleWatcherStoppedBridge = $stopBridge
        $script:ActiveBleWatcher = $watcher
        Emit-Log -Level 'debug' -Source 'ble' -Message 'Started Windows BLE advertisement watcher (Active mode)'
    } catch {
        Unsubscribe-WinRtEvent $advBridge
        Unsubscribe-WinRtEvent $stopBridge
        try { $watcher.Stop() } catch {}
        throw
    }
}

function Emit-BleDeviceCandidate {
    param(
        [string]$SessionId,
        [hashtable]$Sess,
        [uint64]$Addr,
        [string]$Name,
        [int]$Rssi,
        [string[]]$Uuids,
        [hashtable]$MfgData
    )
    $ignoreExt = [bool]$Sess.ignoreExtensionFilters
    $matchedExt = Test-BleFilters -Name $Name -Uuids $Uuids -MfgData $MfgData -Filters $Sess.filters -IgnoreExtensionFilters $false
    if (-not $ignoreExt -and -not $matchedExt) {
        return
    }
    $addrStr = Format-BtAddress $Addr
    $hexAddr = $Addr.ToString('X12')
    $pid = "ble:$hexAddr"
    $displayName = if (-not [string]::IsNullOrWhiteSpace($Name)) { $Name } else { $addrStr }
    $sig = "$displayName|$($Uuids -join ',')"

    if (-not $Sess.emitted) { $Sess.emitted = @{} }
    if ($Sess.emitted.ContainsKey($pid) -and $Sess.emitted[$pid] -eq $sig) {
        return
    }
    $isUpdate = $Sess.emitted.ContainsKey($pid)
    $Sess.emitted[$pid] = $sig

    Emit-Json @{
        event = 'didDiscoverPeripheral'
        sessionId = $SessionId
        peripheral = @{
            peripheralId = $pid
            name = $displayName
            address = $addrStr
            rssi = $Rssi
            transport = 'ble'
            serviceUuids = @($Uuids)
            matchedExtensionFilters = [bool]$matchedExt
            updated = [bool]$isUpdate
        }
    }
}

function Handle-Discover {
    param([string]$SessionId, $Params)
    $mode = if ($Params.mode) { [string]$Params.mode } else { 'ble' }
    $ignoreExt = [bool]$Params.ignoreExtensionFilters

    $sess = $script:Sessions[$SessionId]
    if (-not $sess) {
        $sess = @{}
        $script:Sessions[$SessionId] = $sess
    }
    $sess.mode = $mode
    $sess.filters = if ($Params.filters) { @($Params.filters) } else { @() }
    $sess.params = $Params
    $sess.ignoreExtensionFilters = $ignoreExt
    $sess.discovering = $true
    $sess.emitted = @{}

    if ($mode -eq 'ble') {
        Ensure-BleWatcher
        # Also emit already known/paired BLE devices
        try {
            $selector = [Windows.Devices.Bluetooth.BluetoothLEDevice]::GetDeviceSelector()
            $devInfos = Await-WinRtOp ([Windows.Devices.Enumeration.DeviceInformation]::FindAllAsync($selector)) ([Windows.Devices.Enumeration.DeviceInformationCollection])
            foreach ($di in $devInfos) {
                try {
                    $bleDev = Await-WinRtOp ([Windows.Devices.Bluetooth.BluetoothLEDevice]::FromIdAsync($di.Id)) ([Windows.Devices.Bluetooth.BluetoothLEDevice])
                    if ($null -eq $bleDev) { continue }
                    $addr = [uint64]$bleDev.BluetoothAddress
                    $name = if ($bleDev.Name) { [string]$bleDev.Name } else { [string]$di.Name }
                    $uuids = @()
                    try {
                        $svcsRes = Await-WinRtOp ($bleDev.GetGattServicesAsync([Windows.Devices.Bluetooth.BluetoothCacheMode]::Cached)) ([Windows.Devices.Bluetooth.GenericAttributeProfile.GattDeviceServicesResult])
                        if ($svcsRes -and $svcsRes.Services) {
                            foreach ($svc in $svcsRes.Services) {
                                $uuids += (Normalize-Uuid $svc.Uuid.ToString())
                            }
                        }
                    } catch {}
                    try { $bleDev.Dispose() } catch {}
                    Emit-BleDeviceCandidate -SessionId $SessionId -Sess $sess -Addr $addr -Name $name -Rssi -60 -Uuids $uuids -MfgData @{}
                } catch {}
            }
        } catch {
            Emit-Log -Level 'warn' -Source 'ble' -SessionId $SessionId -Message "Paired BLE enumeration error: $($_.Exception.Message)"
        }
    } else {
        # Classic Bluetooth (BT / RFCOMM)
        Emit-Log -Level 'debug' -Source 'bt' -SessionId $SessionId -Message 'Enumerating Windows Classic Bluetooth devices'
        foreach ($pairedState in @($true, $false)) {
            try {
                $selector = [Windows.Devices.Bluetooth.BluetoothDevice]::GetDeviceSelectorFromPairingState($pairedState)
                $devInfos = Await-WinRtOp ([Windows.Devices.Enumeration.DeviceInformation]::FindAllAsync($selector)) ([Windows.Devices.Enumeration.DeviceInformationCollection])
                foreach ($di in $devInfos) {
                    try {
                        $btDev = Await-WinRtOp ([Windows.Devices.Bluetooth.BluetoothDevice]::FromIdAsync($di.Id)) ([Windows.Devices.Bluetooth.BluetoothDevice])
                        if ($null -eq $btDev) { continue }
                        $addr = [uint64]$btDev.BluetoothAddress
                        $addrStr = Format-BtAddress $addr
                        $name = if ($btDev.Name) { [string]$btDev.Name } elseif ($di.Name) { [string]$di.Name } else { $addrStr }
                        $major = $null
                        $minor = $null
                        if ($btDev.ClassOfDevice) {
                            $major = [int]$btDev.ClassOfDevice.MajorClass
                            $minor = [int]$btDev.ClassOfDevice.MinorClass
                        }
                        $matchedExt = Test-BtFilters -MajorClass $major -MinorClass $minor -Name $name -Params $Params -IgnoreExtensionFilters $false
                        if ($ignoreExt -or $matchedExt) {
                            $pid = "bt:$($di.Id)"
                            if (-not $sess.emitted.ContainsKey($pid)) {
                                $sess.emitted[$pid] = $name
                                Emit-Json @{
                                    event = 'didDiscoverPeripheral'
                                    sessionId = $SessionId
                                    peripheral = @{
                                        peripheralId = $pid
                                        name = $name
                                        address = $addrStr
                                        rssi = -60
                                        transport = 'bt'
                                        serviceUuids = @()
                                        matchedExtensionFilters = [bool]$matchedExt
                                    }
                                }
                            }
                        }
                        try { $btDev.Dispose() } catch {}
                    } catch {}
                }
            } catch {
                Emit-Log -Level 'warn' -Source 'bt' -SessionId $SessionId -Message "BT enumeration (paired=$pairedState) error: $($_.Exception.Message)"
            }
        }
    }
    return $null
}

function Handle-StopDiscover {
    param([string]$SessionId)
    $sess = $script:Sessions[$SessionId]
    if ($sess) {
        $sess.discovering = $false
    }
    Stop-BleWatcherIfUnused
    return $null
}

function Refresh-GattMap {
    param([hashtable]$Sess, [string]$SessionId)
    $bleDev = $Sess.bleDevice
    $svcsResult = Await-WinRtOp ($bleDev.GetGattServicesAsync([Windows.Devices.Bluetooth.BluetoothCacheMode]::Uncached)) ([Windows.Devices.Bluetooth.GenericAttributeProfile.GattDeviceServicesResult])
    if ($svcsResult.Status -ne [Windows.Devices.Bluetooth.GenericAttributeProfile.GattCommunicationStatus]::Success) {
        throw "Failed to enumerate GATT services: $($svcsResult.Status)"
    }
    $charsMap = @{}
    $svcObjects = @()
    $svcSummary = @()
    foreach ($svc in $svcsResult.Services) {
        $svcObjects += $svc
        $suuid = Normalize-Uuid $svc.Uuid.ToString()
        $charsResult = Await-WinRtOp ($svc.GetCharacteristicsAsync([Windows.Devices.Bluetooth.BluetoothCacheMode]::Uncached)) ([Windows.Devices.Bluetooth.GenericAttributeProfile.GattCharacteristicsResult])
        $charUuids = @()
        if ($charsResult.Status -eq [Windows.Devices.Bluetooth.GenericAttributeProfile.GattCommunicationStatus]::Success) {
            foreach ($ch in $charsResult.Characteristics) {
                $cuuid = Normalize-Uuid $ch.Uuid.ToString()
                $charsMap["$suuid|$cuuid"] = $ch
                $charUuids += $cuuid
            }
        }
        $svcSummary += @{ service = $suuid; characteristics = $charUuids }
    }
    $Sess.gattServices = $svcObjects
    $Sess.gattChars = $charsMap
    Emit-Log -Level 'debug' -Source 'ble' -SessionId $SessionId -Message "Resolved $($svcSummary.Count) GATT service(s) and $($charsMap.Count) characteristic(s)" -Data @{ services = $svcSummary }
}

function Find-GattChar {
    param([hashtable]$Sess, [string]$SessionId, $ServiceId, $CharId)
    $suuid = Normalize-Uuid $ServiceId
    $cuuid = Normalize-Uuid $CharId
    $key = "$suuid|$cuuid"
    if (-not $Sess.gattChars -or -not $Sess.gattChars.ContainsKey($key)) {
        Refresh-GattMap -Sess $Sess -SessionId $SessionId
    }
    if (-not $Sess.gattChars.ContainsKey($key)) {
        throw "Characteristic not found: $ServiceId / $CharId"
    }
    return $Sess.gattChars[$key]
}

function Handle-Connect {
    param([string]$SessionId, $Params)
    $pid = [string]$Params.peripheralId
    $sess = $script:Sessions[$SessionId]
    if (-not $sess) {
        $sess = @{}
        $script:Sessions[$SessionId] = $sess
    }
    $sess.discovering = $false
    Stop-BleWatcherIfUnused

    if ($pid.StartsWith('ble:')) {
        $sess.mode = 'ble'
        $hexAddr = $pid.Substring(4)
        $addr = [Convert]::ToUInt64($hexAddr, 16)
        Emit-Log -Level 'info' -Source 'ble' -SessionId $SessionId -Message "Connecting to BLE device $(Format-BtAddress $addr)..."
        $bleDev = Await-WinRtOp ([Windows.Devices.Bluetooth.BluetoothLEDevice]::FromBluetoothAddressAsync($addr)) ([Windows.Devices.Bluetooth.BluetoothLEDevice])
        if ($null -eq $bleDev) {
            throw "BLE device not found or unreachable: $pid"
        }
        $sess.bleDevice = $bleDev
        Refresh-GattMap -Sess $sess -SessionId $SessionId
        Emit-Log -Level 'info' -Source 'ble' -SessionId $SessionId -Message "Connected to BLE device $($bleDev.Name) ($(Format-BtAddress $addr))"
    } elseif ($pid.StartsWith('bt:')) {
        $sess.mode = 'bt'
        $devId = $pid.Substring(3)
        Emit-Log -Level 'info' -Source 'bt' -SessionId $SessionId -Message "Connecting to Classic BT device $devId..."
        $btDev = Await-WinRtOp ([Windows.Devices.Bluetooth.BluetoothDevice]::FromIdAsync($devId)) ([Windows.Devices.Bluetooth.BluetoothDevice])
        if ($null -eq $btDev) {
            throw "Bluetooth Classic device not found: $devId"
        }
        $rfcommResult = Await-WinRtOp ($btDev.GetRfcommServicesForIdAsync([Windows.Devices.Bluetooth.Rfcomm.RfcommServiceId]::SerialPort)) ([Windows.Devices.Bluetooth.Rfcomm.RfcommDeviceServicesResult])
        if ($rfcommResult.Services.Count -eq 0) {
            $btDev.Dispose()
            throw 'No RFCOMM SerialPort service found on Bluetooth device'
        }
        $svc = $rfcommResult.Services[0]
        $sock = New-Object Windows.Networking.Sockets.StreamSocket
        Await-WinRtAction ($sock.ConnectAsync($svc.ConnectionHostName, $svc.ConnectionServiceName))
        $sess.btDevice = $btDev
        $sess.rfcommService = $svc
        $sess.streamSocket = $sock
        try {
            $sess.writeStream = [System.IO.WindowsRuntimeStreamExtensions]::AsStreamForWrite($sock.OutputStream)
            $readStream = [System.IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($sock.InputStream)
        } catch {
            $sess.writeStream = $sock.OutputStream.AsStreamForWrite()
            $readStream = $sock.InputStream.AsStreamForRead()
        }

        # Start async reader task for RFCOMM stream
        $queueRef = $script:RfcommQueue
        $sidCopy = $SessionId
        $readerRs = [runspacefactory]::CreateRunspace()
        $readerRs.Open()
        $readerPs = [powershell]::Create()
        $readerPs.Runspace = $readerRs
        $null = $readerPs.AddScript({
            param($Stream, $Queue, $Sid)
            $buf = New-Object byte[] 4096
            try {
                while ($true) {
                    $n = $Stream.Read($buf, 0, $buf.Length)
                    if ($n -le 0) { break }
                    $slice = New-Object byte[] $n
                    [Array]::Copy($buf, 0, $slice, 0, $n)
                    $Queue.Enqueue(@{
                        type = 'data'
                        sessionId = $Sid
                        message = [Convert]::ToBase64String($slice)
                    })
                }
            } catch {
            } finally {
                $Queue.Enqueue(@{
                    type = 'closed'
                    sessionId = $Sid
                })
            }
        }).AddArgument($readStream).AddArgument($queueRef).AddArgument($sidCopy)
        $sess.rfcommReaderPs = $readerPs
        $sess.rfcommReaderRs = $readerRs
        $sess.rfcommReaderHandle = $readerPs.BeginInvoke()
        Emit-Log -Level 'info' -Source 'bt' -SessionId $SessionId -Message "Connected RFCOMM SerialPort to $($btDev.Name)"
    } else {
        throw "Unsupported peripheralId format: $pid"
    }
    return $null
}

function Handle-StartNotifications {
    param([string]$SessionId, $Params)
    $sess = $script:Sessions[$SessionId]
    if (-not $sess) { throw 'Session not connected' }
    $ch = Find-GattChar -Sess $sess -SessionId $SessionId -ServiceId $Params.serviceId -CharId $Params.characteristicId
    $status = Await-WinRtOp ($ch.WriteClientCharacteristicConfigurationDescriptorAsync([Windows.Devices.Bluetooth.GenericAttributeProfile.GattClientCharacteristicConfigurationDescriptorValue]::Notify)) ([Windows.Devices.Bluetooth.GenericAttributeProfile.GattCommunicationStatus])
    if ($status -ne [Windows.Devices.Bluetooth.GenericAttributeProfile.GattCommunicationStatus]::Success) {
        throw "Failed to enable notifications: $status"
    }
    $msgData = @{
        sessionId = $SessionId
        serviceId = [string]$Params.serviceId
        characteristicId = [string]$Params.characteristicId
    }
    $bridge = Subscribe-WinRtEvent -Target $ch -EventName 'ValueChanged' -Tag 'gatt_notify' -Metadata $msgData
    if (-not $sess.notifySubs) { $sess.notifySubs = @{} }
    $key = "$($Params.serviceId)|$($Params.characteristicId)"
    if ($sess.notifySubs.ContainsKey($key)) {
        Unsubscribe-WinRtEvent $sess.notifySubs[$key].bridge
    }
    $sess.notifySubs[$key] = @{
        bridge = $bridge
        char = $ch
    }
    return $null
}

function Handle-StopNotifications {
    param([string]$SessionId, $Params)
    $sess = $script:Sessions[$SessionId]
    if (-not $sess -or -not $sess.notifySubs) { return $null }
    $key = "$($Params.serviceId)|$($Params.characteristicId)"
    $entry = $sess.notifySubs[$key]
    if ($entry) {
        Unsubscribe-WinRtEvent $entry.bridge
        try {
            $null = Await-WinRtOp ($entry.char.WriteClientCharacteristicConfigurationDescriptorAsync([Windows.Devices.Bluetooth.GenericAttributeProfile.GattClientCharacteristicConfigurationDescriptorValue]::None)) ([Windows.Devices.Bluetooth.GenericAttributeProfile.GattCommunicationStatus])
        } catch {}
        $sess.notifySubs.Remove($key)
    }
    return $null
}

function Handle-Read {
    param([string]$SessionId, $Params)
    $sess = $script:Sessions[$SessionId]
    if (-not $sess) { throw 'Session not connected' }
    $ch = Find-GattChar -Sess $sess -SessionId $SessionId -ServiceId $Params.serviceId -CharId $Params.characteristicId
    $res = Await-WinRtOp ($ch.ReadValueAsync([Windows.Devices.Bluetooth.BluetoothCacheMode]::Uncached)) ([Windows.Devices.Bluetooth.GenericAttributeProfile.GattReadResult])
    if ($res.Status -ne [Windows.Devices.Bluetooth.GenericAttributeProfile.GattCommunicationStatus]::Success) {
        throw "GATT read failed: $($res.Status)"
    }
    $bytes = Read-IBufferBytes $res.Value
    if ($Params.startNotifications) {
        $null = Handle-StartNotifications -SessionId $SessionId -Params $Params
    }
    return @{
        message = [Convert]::ToBase64String($bytes)
        encoding = 'base64'
    }
}

function Handle-Write {
    param([string]$SessionId, $Params)
    $sess = $script:Sessions[$SessionId]
    if (-not $sess) { throw 'Session not connected' }
    $ch = Find-GattChar -Sess $sess -SessionId $SessionId -ServiceId $Params.serviceId -CharId $Params.characteristicId
    $encoding = if ($Params.encoding) { [string]$Params.encoding } else { 'base64' }
    $msg = if ($null -ne $Params.message) { [string]$Params.message } else { '' }
    if ($encoding -eq 'base64') {
        $bytes = [Convert]::FromBase64String($msg)
    } else {
        $bytes = [System.Text.Encoding]::UTF8.GetBytes($msg)
    }
    $buffer = $null
    $writer = $null
    try {
        $writer = New-Object Windows.Storage.Streams.DataWriter
        $writer.WriteBytes($bytes)
        $buffer = $writer.DetachBuffer()
    } catch {
        $buffer = [System.Runtime.InteropServices.WindowsRuntime.WindowsRuntimeBufferExtensions]::AsBuffer($bytes)
    }
    $writeOpt = if ($Params.withResponse) {
        [Windows.Devices.Bluetooth.GenericAttributeProfile.GattWriteOption]::WriteWithResponse
    } else {
        [Windows.Devices.Bluetooth.GenericAttributeProfile.GattWriteOption]::WriteWithoutResponse
    }
    $status = Await-WinRtOp ($ch.WriteValueAsync($buffer, $writeOpt)) ([Windows.Devices.Bluetooth.GenericAttributeProfile.GattCommunicationStatus])
    if ($writer) { try { $writer.Dispose() } catch {} }
    if ($status -ne [Windows.Devices.Bluetooth.GenericAttributeProfile.GattCommunicationStatus]::Success) {
        throw "GATT write failed: $status"
    }
    return $bytes.Length
}

function Handle-Send {
    param([string]$SessionId, $Params)
    $sess = $script:Sessions[$SessionId]
    if (-not $sess -or -not $sess.writeStream) { throw 'RFCOMM socket not connected' }
    $encoding = if ($Params.encoding) { [string]$Params.encoding } else { 'base64' }
    $msg = if ($null -ne $Params.message) { [string]$Params.message } else { '' }
    $bytes = if ($encoding -eq 'base64') { [Convert]::FromBase64String($msg) } else { [System.Text.Encoding]::UTF8.GetBytes($msg) }
    $sess.writeStream.Write($bytes, 0, $bytes.Length)
    $sess.writeStream.Flush()
    return $bytes.Length
}

function Handle-Disconnect {
    param([string]$SessionId)
    $sess = $script:Sessions[$SessionId]
    if (-not $sess) { return $null }
    $script:Sessions.Remove($SessionId)
    $sess.discovering = $false
    Stop-BleWatcherIfUnused

    if ($sess.notifySubs) {
        foreach ($entry in $sess.notifySubs.Values) {
            Unsubscribe-WinRtEvent $entry.bridge
        }
    }
    if ($sess.gattServices) {
        foreach ($svc in $sess.gattServices) {
            try { $svc.Dispose() } catch {}
        }
    }
    if ($sess.bleDevice) {
        try { $sess.bleDevice.Dispose() } catch {}
    }
    if ($sess.writeStream) {
        try { $sess.writeStream.Dispose() } catch {}
    }
    if ($sess.streamSocket) {
        try { $sess.streamSocket.Dispose() } catch {}
    }
    if ($sess.rfcommService) {
        try { $sess.rfcommService.Dispose() } catch {}
    }
    if ($sess.btDevice) {
        try { $sess.btDevice.Dispose() } catch {}
    }
    if ($sess.rfcommReaderPs) {
        try { $sess.rfcommReaderPs.Stop() } catch {}
        try { $sess.rfcommReaderPs.Dispose() } catch {}
    }
    if ($sess.rfcommReaderRs) {
        try { $sess.rfcommReaderRs.Close() } catch {}
        try { $sess.rfcommReaderRs.Dispose() } catch {}
    }
    return $null
}

# Background stdin reader so the main loop can process WinRT events concurrently
$script:StdinQueue = [System.Collections.Concurrent.ConcurrentQueue[string]]::new()
$script:StdinState = [hashtable]::Synchronized(@{ closed = $false })

$stdinRs = [runspacefactory]::CreateRunspace()
$stdinRs.Open()
$stdinPs = [powershell]::Create()
$stdinPs.Runspace = $stdinRs
$null = $stdinPs.AddScript({
    param($Queue, $State)
    try {
        while ($true) {
            $line = [Console]::In.ReadLine()
            if ($null -eq $line) { break }
            $Queue.Enqueue($line)
        }
    } catch {
    } finally {
        $State.closed = $true
    }
}).AddArgument($script:StdinQueue).AddArgument($script:StdinState)
$null = $stdinPs.BeginInvoke()

Emit-Log -Level 'info' -Source 'helper' -Message 'Windows WinRT Bluetooth helper ready'

try {
    while ($true) {
        $didWork = $false

        # 1. Process incoming commands from Node.js
        $line = $null
        while ($script:StdinQueue.TryDequeue([ref]$line)) {
            $didWork = $true
            $trimmed = if ($line) { $line.Trim() } else { '' }
            if (-not $trimmed) { continue }
            $req = $null
            try {
                $req = $trimmed | ConvertFrom-Json
            } catch {
                Emit-Log -Level 'warn' -Source 'helper' -Message "Invalid JSON command: $trimmed"
                continue
            }
            $reqId = $req.reqId
            $cmd = [string]$req.cmd
            $sid = [string]$req.sessionId
            $params = $req.params
            try {
                $result = $null
                switch ($cmd) {
                    'discover' { $result = Handle-Discover -SessionId $sid -Params $params }
                    'stopDiscover' { $result = Handle-StopDiscover -SessionId $sid }
                    'connect' { $result = Handle-Connect -SessionId $sid -Params $params }
                    'startNotifications' { $result = Handle-StartNotifications -SessionId $sid -Params $params }
                    'stopNotifications' { $result = Handle-StopNotifications -SessionId $sid -Params $params }
                    'read' { $result = Handle-Read -SessionId $sid -Params $params }
                    'write' { $result = Handle-Write -SessionId $sid -Params $params }
                    'send' { $result = Handle-Send -SessionId $sid -Params $params }
                    'disconnect' { $result = Handle-Disconnect -SessionId $sid }
                    default { throw "Unknown command: $cmd" }
                }
                Emit-Json @{ reqId = $reqId; ok = $true; result = $result }
            } catch {
                Emit-Json @{ reqId = $reqId; ok = $false; error = $_.Exception.Message }
            }
        }

        # 2. Process WinRT events (BLE advertisements + watcher stopped + GATT ValueChanged)
        $evItem = $null
        while ($script:WinRtEventQueue.TryDequeue([ref]$evItem)) {
            $didWork = $true
            try {
                if ($evItem.Tag -eq 'ble_adv') {
                    $args = $evItem.Args
                    $addr = [uint64]$args.BluetoothAddress
                    $rssi = [int]$args.RawSignalStrengthInDBm
                    $adv = $args.Advertisement

                    $cached = $script:BleCacheByAddr[$addr]
                    if (-not $cached) {
                        $cached = @{ name = ''; uuids = @(); mfg = @{} }
                        $script:BleCacheByAddr[$addr] = $cached
                    }
                    if ($adv.LocalName) {
                        $cached.name = [string]$adv.LocalName
                    }
                    $uuidSet = New-Object System.Collections.Generic.HashSet[string]
                    foreach ($u in $cached.uuids) { $null = $uuidSet.Add($u) }
                    if ($adv.ServiceUuids) {
                        foreach ($u in $adv.ServiceUuids) {
                            $null = $uuidSet.Add((Normalize-Uuid $u.ToString()))
                        }
                    }
                    $cached.uuids = @($uuidSet)
                    if ($adv.ManufacturerData) {
                        foreach ($md in $adv.ManufacturerData) {
                            try {
                                $cached.mfg[[int]$md.CompanyId] = Read-IBufferBytes $md.Data
                            } catch {
                            }
                        }
                    }

                    foreach ($kv in @($script:Sessions.GetEnumerator())) {
                        $sid = $kv.Key
                        $sess = $kv.Value
                        if ($sess.discovering -and $sess.mode -eq 'ble') {
                            Emit-BleDeviceCandidate -SessionId $sid -Sess $sess -Addr $addr -Name $cached.name -Rssi $rssi -Uuids $cached.uuids -MfgData $cached.mfg
                        }
                    }
                } elseif ($evItem.Tag -eq 'ble_stopped') {
                    $errVal = if ($evItem.Args -and $evItem.Args.Error) { [string]$evItem.Args.Error } else { 'None' }
                    if ($errVal -ne 'Success' -and $errVal -ne 'None') {
                        Emit-Log -Level 'error' -Source 'ble' -Message "Windows BLE watcher stopped: $errVal (check that Bluetooth is turned on)"
                    } else {
                        Emit-Log -Level 'debug' -Source 'ble' -Message "Windows BLE watcher stopped ($errVal)"
                    }
                } elseif ($evItem.Tag -eq 'gatt_notify') {
                    $msgData = $evItem.Metadata
                    $args = $evItem.Args
                    $bytes = Read-IBufferBytes $args.CharacteristicValue
                    Emit-Json @{
                        event = 'characteristicDidChange'
                        sessionId = $msgData.sessionId
                        serviceId = $msgData.serviceId
                        characteristicId = $msgData.characteristicId
                        message = [Convert]::ToBase64String($bytes)
                    }
                }
            } catch {
                Emit-Log -Level 'warn' -Source 'helper' -Message "Event handling error: $($_.Exception.Message)"
            }
        }

        # 3. Process RFCOMM incoming data
        $rfItem = $null
        while ($script:RfcommQueue.TryDequeue([ref]$rfItem)) {
            $didWork = $true
            if ($rfItem.type -eq 'data') {
                Emit-Json @{
                    event = 'didReceiveMessage'
                    sessionId = $rfItem.sessionId
                    message = $rfItem.message
                }
            } elseif ($rfItem.type -eq 'closed') {
                Emit-Json @{
                    event = 'sessionDisconnected'
                    sessionId = $rfItem.sessionId
                }
            }
        }

        if ($script:StdinState.closed -and $script:StdinQueue.IsEmpty) {
            break
        }

        if (-not $didWork) {
            Start-Sleep -Milliseconds 20
        }
    }
} finally {
    foreach ($sid in @($script:Sessions.Keys)) {
        try { Handle-Disconnect -SessionId $sid } catch {}
    }
    try { $stdinPs.Stop(); $stdinPs.Dispose() } catch {}
    try { $stdinRs.Close(); $stdinRs.Dispose() } catch {}
}

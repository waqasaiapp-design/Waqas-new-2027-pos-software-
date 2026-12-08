import {
  CombinedInventoryAlertRow,
  Customer,
  CustomerLedgerEntry,
  DailyHisabRow,
  DEFAULT_PRINTER_SETTINGS,
  DEFAULT_RECEIPT_SETTINGS,
  ExpenseEntry,
  ExpiryAlertRow,
  LowStockAlertRow,
  PrinterConnectionType,
  PrinterPaperSize,
  PrinterSettings,
  Product,
  PurchaseReturn,
  PurchaseTransaction,
  ReceiptSettings,
  SaleReturn,
  SaleTransaction,
  ShopAccount,
  StaffMember,
  StoreBranding,
  SubscriptionPaymentRecord,
  Supplier,
  SupplierLedgerEntry,
} from '../types/pos';
import { formatRs } from '../data/defaultProducts';
import type { ComputedDetailsDailyHisabDayResult } from './detailsDailyHisabHelpers';

const PRINTER_SETTINGS_KEY = 'waqas_mart_printer_settings_v1';
const DUPLICATE_PRINT_COOLDOWN_MS = 2500;

export interface PrintExecutionResult {
  ok: boolean;
  method: PrinterConnectionType;
  message: string;
}

export interface ReceiptPaymentSummary {
  subtotal: number;
  discount: number;
  taxAmount: number;
  grandTotal: number;
  paidAmount: number;
  remainingBalance: number;
  changeReturned: number;
}

export interface DocumentRenderOptions {
  paperSize?: PrinterPaperSize;
  orientation?: 'portrait' | 'landscape';
  title?: string;
}

// Active hardware device handles kept in session memory
let activeBtDevice: any = null;
let activeBtCharacteristic: any = null;
let activeUsbDevice: any = null;
let activeSerialPort: any = null;
let activePrintInProgress = false;
const recentInvoicePrintTimestamps = new Map<string, number>();

export function resetPrintGuardsForTests(): void {
  activePrintInProgress = false;
  recentInvoicePrintTimestamps.clear();
}

export function isPrintJobActive(): boolean {
  return activePrintInProgress;
}

export function loadPrinterSettings(): PrinterSettings {
  try {
    const raw = localStorage.getItem(PRINTER_SETTINGS_KEY);
    if (raw) {
      return { ...DEFAULT_PRINTER_SETTINGS, ...JSON.parse(raw) };
    }
  } catch {}
  return { ...DEFAULT_PRINTER_SETTINGS };
}

export function savePrinterSettings(settings: PrinterSettings): void {
  try {
    localStorage.setItem(PRINTER_SETTINGS_KEY, JSON.stringify(settings));
  } catch {}
}

export interface DetectedPrinterInfo {
  id: string;
  name: string;
  source: 'windows_os' | 'windows_bridge' | 'webusb' | 'webserial' | 'bluetooth';
  portName?: string;
  driverName?: string;
  isUsb?: boolean;
  isDefault?: boolean;
}

export interface PrinterDetectionResult {
  serverPlatform: string;
  serverOsSupported: boolean;
  bridgeOnline: boolean;
  printers: DetectedPrinterInfo[];
  usbSupported: boolean;
  serialSupported: boolean;
  bluetoothSupported: boolean;
  summary: string;
}

export function getPrinterHardwareStatus() {
  return {
    bluetoothSupported: typeof navigator !== 'undefined' && !!(navigator as any).bluetooth,
    usbSupported: typeof navigator !== 'undefined' && !!(navigator as any).usb,
    serialSupported: typeof navigator !== 'undefined' && !!(navigator as any).serial,
    bluetoothConnected: Boolean(activeBtDevice?.gatt?.connected && activeBtCharacteristic),
    bluetoothDeviceName: activeBtDevice?.name || null,
    usbConnected: Boolean(activeUsbDevice?.opened || activeSerialPort?.writable),
    usbDeviceName: activeUsbDevice?.productName || (activeSerialPort ? 'USB/Serial Printer' : null),
  };
}

export async function detectAvailablePrinters(
  settingsInput?: PrinterSettings
): Promise<PrinterDetectionResult> {
  const settings = settingsInput || loadPrinterSettings();
  const hw = getPrinterHardwareStatus();
  const discovered: DetectedPrinterInfo[] = [];
  const seenNames = new Set<string>();

  const pushUnique = (item: DetectedPrinterInfo) => {
    const key = `${item.source}:${item.name.toLowerCase()}`;
    if (!seenNames.has(key)) {
      seenNames.add(key);
      discovered.push(item);
    }
  };

  let serverPlatform = 'browser';
  let serverOsSupported = false;

  // 1. Check backend /api/printers (returns live Windows installed USB printers when server runs on Windows)
  if (typeof fetch === 'function') {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 2500);
      const res = await fetch('/api/printers', { method: 'GET', signal: controller.signal });
      clearTimeout(timer);
      if (res.ok) {
        const data = await res.json().catch(() => null);
        if (data) {
          serverPlatform = String(data.platform || 'unknown');
          serverOsSupported = Boolean(data.osSupported);
          if (Array.isArray(data.printers)) {
            data.printers.forEach((p: any, idx: number) => {
              const name = String(p?.name || '').trim();
              if (!name) return;
              pushUnique({
                id: `win-os-${idx}-${name}`,
                name,
                source: 'windows_os',
                portName: p?.portName || undefined,
                driverName: p?.driverName || undefined,
                isUsb: Boolean(p?.isUsb),
                isDefault: Boolean(p?.isDefault),
              });
            });
          }
        }
      }
    } catch {}
  }

  // 2. Check local Windows USB Print Bridge (works even when app is hosted in cloud & opened on Windows Chrome/Edge)
  let bridgeOnline = false;
  if (typeof fetch === 'function') {
    const bridge = await checkWindowsBridgeHealth(settings.windowsBridgeUrl || 'http://127.0.0.1:9191/print');
    bridgeOnline = bridge.ok;
    if (bridge.ok && Array.isArray(bridge.printers)) {
      bridge.printers.forEach((rawName, idx) => {
        const name = String(rawName || '').trim();
        if (!name) return;
        pushUnique({
          id: `win-bridge-${idx}-${name}`,
          name,
          source: 'windows_bridge',
          isUsb: /usb|pos|thermal|80|58|tm-|xp-|bc-/i.test(name),
        });
      });
    }
  }

  // 3. Check already-paired WebUSB devices & WebSerial COM ports
  if (typeof navigator !== 'undefined') {
    if ((navigator as any).usb?.getDevices) {
      try {
        const usbDevices = await (navigator as any).usb.getDevices();
        (usbDevices || []).forEach((dev: any, idx: number) => {
          const name = dev?.productName || dev?.manufacturerName || `USB Printer #${idx + 1}`;
          pushUnique({
            id: `webusb-${idx}-${dev?.vendorId || 0}-${dev?.productId || 0}`,
            name,
            source: 'webusb',
            isUsb: true,
          });
        });
      } catch {}
    }
    if ((navigator as any).serial?.getPorts) {
      try {
        const ports = await (navigator as any).serial.getPorts();
        (ports || []).forEach((port: any, idx: number) => {
          const info = port?.getInfo?.() || {};
          const name = info.usbProductId
            ? `USB Serial Port (VID:${info.usbVendorId || '?'} PID:${info.usbProductId})`
            : `USB Serial COM Port #${idx + 1}`;
          pushUnique({
            id: `webserial-${idx}`,
            name,
            source: 'webserial',
            isUsb: true,
          });
        });
      } catch {}
    }
  }

  if (hw.bluetoothConnected && hw.bluetoothDeviceName) {
    pushUnique({
      id: 'bt-active',
      name: hw.bluetoothDeviceName,
      source: 'bluetooth',
      isUsb: false,
    });
  }

  let summary = '';
  if (discovered.length > 0) {
    summary = `Detected ${discovered.length} printer(s) ready for selection.`;
  } else if (serverOsSupported) {
    summary = 'No installed Windows printers found yet. Connect your USB printer and install its Windows driver, or use Windows System Print.';
  } else {
    summary =
      'Cloud browser security hides Windows Control Panel printer names unless Waqas Print Bridge (.ps1) is running on your Windows PC. You can still print immediately using "Windows USB / System" (no IP or Port 9100 needed) and pick your USB printer in the print dialog.';
  }

  return {
    serverPlatform,
    serverOsSupported,
    bridgeOnline,
    printers: discovered,
    usbSupported: hw.usbSupported,
    serialSupported: hw.serialSupported,
    bluetoothSupported: hw.bluetoothSupported,
    summary,
  };
}

export async function connectBluetoothThermalPrinter(): Promise<{ ok: boolean; deviceName?: string; message: string }> {
  if (typeof navigator === 'undefined' || !(navigator as any).bluetooth) {
    return {
      ok: false,
      message:
        'Web Bluetooth is not available in this browser. Use Chrome on Android/Desktop or select Windows USB / System Printer.',
    };
  }
  try {
    const bt = (navigator as any).bluetooth;
    const device = await bt.requestDevice({
      acceptAllDevices: true,
      optionalServices: [
        '000018f0-0000-1000-8000-00805f9b34fb',
        'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
        '49535343-fe7d-4ae5-8fa9-9fafd205e455',
      ],
    });
    if (!device?.gatt) {
      return { ok: false, message: 'Selected Bluetooth device does not support GATT printing.' };
    }
    const server = await device.gatt.connect();
    const services = await server.getPrimaryServices();
    let writableChar: any = null;
    for (const svc of services) {
      try {
        const chars = await svc.getCharacteristics();
        for (const ch of chars) {
          if (ch.properties?.write || ch.properties?.writeWithoutResponse) {
            writableChar = ch;
            break;
          }
        }
        if (writableChar) break;
      } catch {}
    }

    if (!writableChar) {
      device.gatt.disconnect?.();
      return {
        ok: false,
        message: 'Bluetooth printer connected, but no writable print service was found on this device.',
      };
    }

    activeBtDevice = device;
    activeBtCharacteristic = writableChar;
    device.addEventListener?.('gattserverdisconnected', () => {
      activeBtCharacteristic = null;
    });

    const settings = loadPrinterSettings();
    savePrinterSettings({
      ...settings,
      connectionType: 'bluetooth',
      printerName: device.name || 'Bluetooth Thermal Printer',
      bluetoothDeviceName: device.name || 'Bluetooth Thermal Printer',
    });

    return {
      ok: true,
      deviceName: device.name || 'Bluetooth Thermal Printer',
      message: `Connected to Bluetooth printer "${device.name || 'Thermal Printer'}".`,
    };
  } catch (err: any) {
    if (err?.name === 'NotFoundError') {
      return { ok: false, message: 'No Bluetooth printer selected. Pairing was cancelled.' };
    }
    return {
      ok: false,
      message: err?.message || 'Failed to connect to Bluetooth printer.',
    };
  }
}

export async function disconnectBluetoothPrinter(): Promise<void> {
  try {
    activeBtDevice?.gatt?.disconnect?.();
  } catch {}
  activeBtDevice = null;
  activeBtCharacteristic = null;
}

export async function connectUsbOrSerialPrinter(): Promise<{ ok: boolean; deviceName?: string; message: string }> {
  if (typeof navigator === 'undefined') {
    return { ok: false, message: 'USB/Serial API unavailable in non-browser environment.' };
  }
  // Prefer WebSerial first (COM/Virtual Serial USB thermal printers)
  if ((navigator as any).serial) {
    try {
      const port = await (navigator as any).serial.requestPort();
      await port.open({ baudRate: 9600 });
      activeSerialPort = port;
      const settings = loadPrinterSettings();
      savePrinterSettings({
        ...settings,
        connectionType: 'usb',
        printerName: 'USB / Serial Thermal Printer',
        usbDeviceName: 'USB Serial Printer',
      });
      return {
        ok: true,
        deviceName: 'USB Serial Printer',
        message: 'Connected to USB/Serial thermal printer.',
      };
    } catch (err: any) {
      if (err?.name !== 'NotFoundError' && !(navigator as any).usb) {
        return { ok: false, message: err?.message || 'Could not open USB Serial printer.' };
      }
    }
  }

  if ((navigator as any).usb) {
    try {
      const dev = await (navigator as any).usb.requestDevice({ filters: [{ classCode: 7 }] }).catch(() =>
        (navigator as any).usb.requestDevice({ filters: [] })
      );
      await dev.open();
      if (dev.configuration === null) {
        await dev.selectConfiguration(1);
      }
      const iface = dev.configuration?.interfaces?.[0];
      if (iface) {
        await dev.claimInterface(iface.interfaceNumber);
      }
      activeUsbDevice = dev;
      const name = dev.productName || 'USB Thermal Printer';
      const settings = loadPrinterSettings();
      savePrinterSettings({
        ...settings,
        connectionType: 'usb',
        printerName: name,
        usbDeviceName: name,
      });
      return {
        ok: true,
        deviceName: name,
        message: `Connected to USB printer "${name}".`,
      };
    } catch (err: any) {
      if (err?.name === 'NotFoundError') {
        return { ok: false, message: 'No USB printer selected.' };
      }
      if (err?.name === 'SecurityError' || err?.name === 'NetworkError' || /access|claim|driver/i.test(err?.message || '')) {
        return {
          ok: false,
          message:
            'Windows USB printer driver already manages this printer. Switch to "Windows USB / System" (no IP/9100 needed) or "Win USB Bridge" for silent printing.',
        };
      }
      return { ok: false, message: err?.message || 'USB printer connection failed.' };
    }
  }

  return {
    ok: false,
    message: 'WebUSB/WebSerial is not available. Select "Windows USB / System" to print directly through your installed Windows USB driver (no IP/9100 needed).',
  };
}

export async function disconnectUsbOrSerialPrinter(): Promise<void> {
  try {
    if (activeUsbDevice?.opened) await activeUsbDevice.close();
  } catch {}
  try {
    if (activeSerialPort) await activeSerialPort.close();
  } catch {}
  activeUsbDevice = null;
  activeSerialPort = null;
}

// ============================================================================
// ESC/POS ENCODER FOR 58MM / 80MM THERMAL PRINTERS
// ============================================================================
function buildEscPosBytes(lines: string[], autoCut = true, openDrawer = false): Uint8Array {
  const encoder = new TextEncoder();
  const chunks: number[] = [];
  // Initialize printer ESC @
  chunks.push(0x1b, 0x40);
  if (openDrawer) {
    chunks.push(0x1b, 0x70, 0x00, 0x19, 0xfa); // ESC p 0 25 250 cash drawer kick
  }
  // Standard ASCII lines
  for (const line of lines) {
    const clean = (line || '').replace(/[^\x20-\x7E\n\r]/g, ' ');
    const bytes = encoder.encode(clean + '\n');
    for (let i = 0; i < bytes.length; i++) chunks.push(bytes[i]);
  }
  chunks.push(0x0a, 0x0a, 0x0a, 0x0a);
  if (autoCut) {
    chunks.push(0x1d, 0x56, 0x41, 0x03); // GS V A 3 partial cut
  }
  return new Uint8Array(chunks);
}

async function sendEscPosToBluetooth(bytes: Uint8Array): Promise<PrintExecutionResult> {
  if (!activeBtDevice?.gatt?.connected || !activeBtCharacteristic) {
    return {
      ok: false,
      method: 'bluetooth',
      message: 'Bluetooth printer is disconnected. Please connect it in Printer Settings or switch to System Printer.',
    };
  }
  try {
    const chunkSize = 100;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      const slice = bytes.slice(i, i + chunkSize);
      if (activeBtCharacteristic.properties?.writeWithoutResponse) {
        await activeBtCharacteristic.writeValueWithoutResponse(slice);
      } else {
        await activeBtCharacteristic.writeValue(slice);
      }
    }
    return { ok: true, method: 'bluetooth', message: 'Sent to Bluetooth thermal printer.' };
  } catch (err: any) {
    return {
      ok: false,
      method: 'bluetooth',
      message: err?.message || 'Bluetooth transfer failed. Check printer power & range.',
    };
  }
}

async function tryReattachAuthorizedUsbOrSerial(): Promise<void> {
  if (typeof navigator === 'undefined') return;
  if (!activeSerialPort?.writable && (navigator as any).serial?.getPorts) {
    try {
      const ports = await (navigator as any).serial.getPorts();
      if (ports && ports.length > 0) {
        const port = ports[0];
        if (!port.writable) {
          await port.open({ baudRate: 9600 }).catch(() => {});
        }
        if (port.writable) {
          activeSerialPort = port;
          return;
        }
      }
    } catch {}
  }
  if (!activeUsbDevice?.opened && (navigator as any).usb?.getDevices) {
    try {
      const devices = await (navigator as any).usb.getDevices();
      if (devices && devices.length > 0) {
        const dev = devices[0];
        if (!dev.opened) {
          await dev.open();
          if (dev.configuration === null) await dev.selectConfiguration(1);
          const iface = dev.configuration?.interfaces?.[0];
          if (iface) await dev.claimInterface(iface.interfaceNumber);
        }
        if (dev.opened) {
          activeUsbDevice = dev;
        }
      }
    } catch {}
  }
}

async function sendEscPosToUsbOrSerial(bytes: Uint8Array): Promise<PrintExecutionResult> {
  await tryReattachAuthorizedUsbOrSerial();
  if (activeSerialPort?.writable) {
    try {
      const writer = activeSerialPort.writable.getWriter();
      await writer.write(bytes);
      writer.releaseLock();
      return { ok: true, method: 'usb', message: 'Sent to USB/Serial thermal printer.' };
    } catch (err: any) {
      return { ok: false, method: 'usb', message: err?.message || 'USB/Serial write error.' };
    }
  }
  if (activeUsbDevice?.opened) {
    try {
      const iface = activeUsbDevice.configuration?.interfaces?.[0];
      const ep = iface?.alternate?.endpoints?.find((e: any) => e.direction === 'out');
      if (!ep) {
        return { ok: false, method: 'usb', message: 'USB printer endpoint unavailable.' };
      }
      await activeUsbDevice.transferOut(ep.endpointNumber, bytes);
      return { ok: true, method: 'usb', message: 'Sent to USB thermal printer.' };
    } catch (err: any) {
      return { ok: false, method: 'usb', message: err?.message || 'USB print transfer failed.' };
    }
  }
  return {
    ok: false,
    method: 'usb',
    message:
      'Direct WebUSB device is not paired. For Windows USB thermal printers using their normal Windows driver, switch to "Windows USB / System" (no IP or Port 9100 required).',
  };
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export async function checkWindowsBridgeHealth(
  bridgeUrl = 'http://127.0.0.1:9191/print'
): Promise<{ ok: boolean; printers?: string[]; message: string }> {
  try {
    const base = bridgeUrl.replace(/\/print\/?$/, '');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2000);
    const res = await fetch(`${base}/health`, { method: 'GET', signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) {
      return { ok: false, message: `Windows Print Bridge responded with HTTP ${res.status}.` };
    }
    const json = await res.json().catch(() => ({}));
    return {
      ok: true,
      printers: Array.isArray(json?.printers) ? json.printers : [],
      message: 'Windows Print Bridge is online and ready.',
    };
  } catch {
    return {
      ok: false,
      message:
        'Windows Print Bridge is not running on 127.0.0.1:9191. Start Waqas Print Bridge on your Windows PC, or use "Windows USB / System" (no bridge or Wi-Fi IP needed).',
    };
  }
}

async function sendEscPosToWindowsBridge(
  bytes: Uint8Array,
  settings: PrinterSettings
): Promise<PrintExecutionResult> {
  const endpoint = (settings.windowsBridgeUrl || 'http://127.0.0.1:9191/print').trim();
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        printerName: settings.windowsPrinterName?.trim() || '',
        dataBase64: uint8ToBase64(bytes),
        copies: Math.max(1, Number(settings.copies) || 1),
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);
    const payload = await res.json().catch(() => ({}));
    if (!res.ok || payload?.ok === false) {
      return {
        ok: false,
        method: 'windows_bridge',
        message: payload?.message || `Windows Print Bridge failed (HTTP ${res.status}).`,
      };
    }
    return {
      ok: true,
      method: 'windows_bridge',
      message: payload?.message || 'Receipt printed silently via Windows USB Print Bridge.',
    };
  } catch {
    // Fallback to local Windows server spooler if app server itself runs directly on Windows
    try {
      const localRes = await fetch('/api/printers/raw', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          printerName: settings.windowsPrinterName?.trim() || '',
          dataBase64: uint8ToBase64(bytes),
        }),
      });
      if (localRes.ok) {
        const localPayload = await localRes.json().catch(() => null);
        if (localPayload?.ok) {
          return {
            ok: true,
            method: 'windows_bridge',
            message: localPayload.message || 'Receipt sent to Windows USB printer.',
          };
        }
      }
    } catch {}
    return {
      ok: false,
      method: 'windows_bridge',
      message:
        'Cannot reach local Windows Print Bridge (127.0.0.1:9191). Run waqas-print-bridge.ps1 on your Windows PC, or switch Connection Type to "Windows USB / System".',
    };
  }
}

export function buildWindowsPrintBridgeScript(defaultPrinterName = ''): string {
  const escapedPrinter = (defaultPrinterName || '').replace(/'/g, "''");
  return `# WAQAS MART POS - Windows USB Thermal Print Bridge (PowerShell)
# Allows silent one-click ESC/POS printing to your installed Windows USB Thermal Printer.
# Run by right-clicking -> Run with PowerShell (or via waqas-print-bridge.bat)
$port = 9191
$defaultPrinter = '${escapedPrinter}'

Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;

public class RawPrinterHelper {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Ansi)]
  public class DOCINFOA {
    [MarshalAs(UnmanagedType.LPStr)] public string pDocName;
    [MarshalAs(UnmanagedType.LPStr)] public string pOutputFile;
    [MarshalAs(UnmanagedType.LPStr)] public string pDataType;
  }
  [DllImport("winspool.Drv", EntryPoint="OpenPrinterA", SetLastError=true, CharSet=CharSet.Ansi, ExactSpelling=true)]
  public static extern bool OpenPrinter([MarshalAs(UnmanagedType.LPStr)] string szPrinter, out IntPtr hPrinter, IntPtr pd);
  [DllImport("winspool.Drv", EntryPoint="ClosePrinter", SetLastError=true, ExactSpelling=true)]
  public static extern bool ClosePrinter(IntPtr hPrinter);
  [DllImport("winspool.Drv", EntryPoint="StartDocPrinterA", SetLastError=true, CharSet=CharSet.Ansi, ExactSpelling=true)]
  public static extern bool StartDocPrinter(IntPtr hPrinter, Int32 level, [In, MarshalAs(UnmanagedType.LPStruct)] DOCINFOA di);
  [DllImport("winspool.Drv", EntryPoint="EndDocPrinter", SetLastError=true, ExactSpelling=true)]
  public static extern bool EndDocPrinter(IntPtr hPrinter);
  [DllImport("winspool.Drv", EntryPoint="StartPagePrinter", SetLastError=true, ExactSpelling=true)]
  public static extern bool StartPagePrinter(IntPtr hPrinter);
  [DllImport("winspool.Drv", EntryPoint="EndPagePrinter", SetLastError=true, ExactSpelling=true)]
  public static extern bool EndPagePrinter(IntPtr hPrinter);
  [DllImport("winspool.Drv", EntryPoint="WritePrinter", SetLastError=true, ExactSpelling=true)]
  public static extern bool WritePrinter(IntPtr hPrinter, IntPtr pBytes, Int32 dwCount, out Int32 dwWritten);

  public static bool SendBytesToPrinter(string printerName, byte[] bytes) {
    IntPtr hPrinter = IntPtr.Zero;
    DOCINFOA di = new DOCINFOA { pDocName = "WAQAS MART Receipt", pDataType = "RAW" };
    if (!OpenPrinter(printerName, out hPrinter, IntPtr.Zero)) return false;
    bool success = false;
    if (StartDocPrinter(hPrinter, 1, di)) {
      if (StartPagePrinter(hPrinter)) {
        IntPtr pUnmanagedBytes = Marshal.AllocCoTaskMem(bytes.Length);
        Marshal.Copy(bytes, 0, pUnmanagedBytes, bytes.Length);
        int written = 0;
        success = WritePrinter(hPrinter, pUnmanagedBytes, bytes.Length, out written);
        Marshal.FreeCoTaskMem(pUnmanagedBytes);
        EndPagePrinter(hPrinter);
      }
      EndDocPrinter(hPrinter);
    }
    ClosePrinter(hPrinter);
    return success;
  }
}
"@

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://127.0.0.1:$port/")
$listener.Start()
Write-Host "WAQAS MART Print Bridge running on http://127.0.0.1:$port" -ForegroundColor Green

while ($listener.IsListening) {
  $ctx = $listener.GetContext()
  $req = $ctx.Request
  $res = $ctx.Response
  $res.Headers.Add("Access-Control-Allow-Origin", "*")
  $res.Headers.Add("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
  $res.Headers.Add("Access-Control-Allow-Headers", "Content-Type")
  if ($req.HttpMethod -eq "OPTIONS") { $res.StatusCode = 204; $res.Close(); continue }

  try {
    if ($req.Url.AbsolutePath -eq "/health") {
      $printers = @(Get-Printer | Select-Object -ExpandProperty Name)
      $json = @{ ok = $true; printers = $printers } | ConvertTo-Json -Compress
      $buf = [System.Text.Encoding]::UTF8.GetBytes($json)
      $res.ContentType = "application/json"
      $res.OutputStream.Write($buf, 0, $buf.Length)
    } elseif ($req.Url.AbsolutePath -eq "/print" -and $req.HttpMethod -eq "POST") {
      $reader = New-Object System.IO.StreamReader($req.InputStream)
      $body = $reader.ReadToEnd() | ConvertFrom-Json
      $target = if ($body.printerName) { $body.printerName } elseif ($defaultPrinter) { $defaultPrinter } else { (Get-CimInstance Win32_Printer | Where-Object Default -eq $true | Select-Object -First 1 -ExpandProperty Name) }
      if (-not $target) { throw "No Windows default printer found. Set a printer name." }
      $raw = [Convert]::FromBase64String($body.dataBase64)
      $ok = [RawPrinterHelper]::SendBytesToPrinter($target, $raw)
      if (-not $ok) { throw "Failed to send RAW receipt bytes to Windows printer: $target" }
      $json = @{ ok = $true; message = "Printed on $target" } | ConvertTo-Json -Compress
      $buf = [System.Text.Encoding]::UTF8.GetBytes($json)
      $res.ContentType = "application/json"
      $res.OutputStream.Write($buf, 0, $buf.Length)
    } else {
      $res.StatusCode = 404
    }
  } catch {
    $res.StatusCode = 500
    $json = @{ ok = $false; message = $_.Exception.Message } | ConvertTo-Json -Compress
    $buf = [System.Text.Encoding]::UTF8.GetBytes($json)
    $res.ContentType = "application/json"
    $res.OutputStream.Write($buf, 0, $buf.Length)
  } finally {
    $res.Close()
  }
}
`;
}

// ============================================================================
// ISOLATED OFF-SCREEN IFRAME HTML PRINT ENGINE (ZERO BLANK RECEIPTS)
// ============================================================================
function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildPrintableHtmlDocument(
  bodyHtml: string,
  options: DocumentRenderOptions = {}
): string {
  const paperSize = options.paperSize || 'a4';
  const orientation = options.orientation || 'portrait';
  const title = options.title || 'WAQAS POS Print Document';
  const isThermal = paperSize === '58mm' || paperSize === '80mm';

  const pageSizeRule =
    paperSize === '58mm'
      ? '58mm auto'
      : paperSize === '80mm'
      ? '80mm auto'
      : `A4 ${orientation}`;

  const pageMargin = paperSize === 'a4' ? '10mm' : '0mm';
  // True printable roll widths for Windows 58mm (48mm printable) and 80mm (72mm printable) thermal heads
  const containerWidth =
    paperSize === '58mm' ? '48mm' : paperSize === '80mm' ? '72mm' : '100%';
  const baseFontSize =
    paperSize === '58mm' ? '9.5px' : paperSize === '80mm' ? '11px' : '12px';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)}</title>
  <style>
    @page {
      size: ${pageSizeRule};
      margin: ${pageMargin};
    }
    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    html, body {
      margin: 0;
      padding: 0;
      width: ${isThermal ? containerWidth : '100%'};
      background: #ffffff;
      color: ${isThermal ? '#000000' : '#0f172a'};
      font-family: ${isThermal ? "'Consolas', 'Courier New', 'Segoe UI', Arial, sans-serif" : "'Plus Jakarta Sans', 'Segoe UI', system-ui, -apple-system, sans-serif"};
      font-size: ${baseFontSize};
      line-height: ${isThermal ? '1.32' : '1.4'};
    }
    .print-sheet {
      width: 100%;
      max-width: ${containerWidth};
      margin: 0 auto;
      padding: ${paperSize === 'a4' ? '0' : paperSize === '58mm' ? '1.5mm 1mm' : '2mm 1.5mm'};
      color: ${isThermal ? '#000000' : '#0f172a'};
      background: #ffffff;
    }
    .font-urdu {
      font-family: 'Noto Nastaliq Urdu', 'Segoe UI', sans-serif;
      line-height: 1.65;
    }
    .header-box {
      text-align: center;
      padding-bottom: ${isThermal ? '5px' : '8px'};
      margin-bottom: ${isThermal ? '6px' : '10px'};
      border-bottom: ${isThermal ? '1.5px dashed #000000' : '2px solid #047857'};
    }
    .store-title {
      margin: 0;
      font-size: ${paperSize === '58mm' ? '13.5px' : paperSize === '80mm' ? '16px' : '20px'};
      font-weight: 900;
      color: ${isThermal ? '#000000' : '#064e3b'};
      letter-spacing: 0.3px;
    }
    .doc-badge {
      display: inline-block;
      margin-top: 3px;
      padding: ${isThermal ? '1.5px 6px' : '2px 10px'};
      border-radius: ${isThermal ? '2px' : '4px'};
      background: ${isThermal ? '#ffffff' : '#047857'};
      color: ${isThermal ? '#000000' : '#ffffff'};
      border: ${isThermal ? '1px solid #000000' : 'none'};
      font-weight: 900;
      font-size: ${paperSize === '58mm' ? '8.5px' : '10px'};
      text-transform: uppercase;
      letter-spacing: 0.4px;
    }
    .meta-grid {
      display: grid;
      grid-template-columns: ${paperSize === 'a4' ? 'repeat(4, minmax(0, 1fr))' : 'repeat(2, minmax(0, 1fr))'};
      gap: 6px;
      margin-bottom: 10px;
      padding: 8px;
      background: #f8fafc;
      border: 1px solid #cbd5e1;
      border-radius: 6px;
    }
    .meta-label {
      font-size: 9.5px;
      color: #64748b;
      text-transform: uppercase;
      font-weight: 700;
    }
    .meta-value {
      font-size: 11px;
      font-weight: 800;
      color: #0f172a;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: ${isThermal ? '5px' : '10px'};
      font-variant-numeric: tabular-nums;
      table-layout: ${isThermal ? 'fixed' : 'auto'};
    }
    th, td {
      border: ${isThermal ? 'none' : '1px solid #cbd5e1'};
      border-bottom: ${isThermal ? '1px dotted #000000' : '1px solid #cbd5e1'};
      padding: ${paperSize === 'a4' ? '6px 8px' : paperSize === '58mm' ? '2.5px 1px' : '3px 2px'};
      text-align: left;
      vertical-align: top;
      word-break: break-word;
      color: ${isThermal ? '#000000' : 'inherit'};
    }
    th {
      background: ${isThermal ? '#ffffff' : '#064e3b'};
      color: ${isThermal ? '#000000' : '#ffffff'};
      border-top: ${isThermal ? '1.5px dashed #000000' : 'none'};
      border-bottom: ${isThermal ? '1.5px dashed #000000' : 'none'};
      font-weight: 900;
      font-size: ${paperSize === 'a4' ? '10.5px' : paperSize === '58mm' ? '8.5px' : '9.5px'};
      text-transform: uppercase;
    }
    tbody tr:nth-child(even) {
      background: ${isThermal ? '#ffffff' : '#f8fafc'};
    }
    tfoot td {
      background: ${isThermal ? '#ffffff' : '#ecfdf5'};
      font-weight: 900;
      color: ${isThermal ? '#000000' : '#064e3b'};
      border-top: 2px solid ${isThermal ? '#000000' : '#047857'};
    }
    .text-right { text-align: right; }
    .text-center { text-align: center; }
    .num { font-variant-numeric: tabular-nums; font-weight: 700; white-space: nowrap; }
    .summary-box {
      margin-top: 5px;
      padding: ${isThermal ? '4px 0' : '8px 10px'};
      background: ${isThermal ? '#ffffff' : '#f0fdf4'};
      border: ${isThermal ? 'none' : '1.5px solid #047857'};
      border-top: ${isThermal ? '1.5px dashed #000000' : '1.5px solid #047857'};
      border-bottom: ${isThermal ? '1.5px dashed #000000' : '1.5px solid #047857'};
      border-radius: ${isThermal ? '0' : '6px'};
    }
    .summary-row {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 6px;
      padding: 1.5px 0;
      color: #000000;
    }
    .grand-row {
      margin-top: 3px;
      padding: 4px 0 3px 0;
      border-top: 1.5px dashed ${isThermal ? '#000000' : '#047857'};
      border-bottom: ${isThermal ? '1px dashed #000000' : 'none'};
      font-size: ${paperSize === '58mm' ? '11.5px' : '13.5px'};
      font-weight: 900;
      color: ${isThermal ? '#000000' : '#064e3b'};
    }
    .footer-note {
      margin-top: ${isThermal ? '6px' : '12px'};
      padding-top: ${isThermal ? '5px' : '8px'};
      border-top: 1px dashed ${isThermal ? '#000000' : '#94a3b8'};
      text-align: center;
      font-size: ${paperSize === '58mm' ? '8.5px' : '9.5px'};
      color: ${isThermal ? '#000000' : '#475569'};
    }
    .thermal-line {
      border-top: 1px dashed #000000;
      margin: 4px 0;
    }
    .avoid-break {
      break-inside: avoid;
      page-break-inside: avoid;
    }
  </style>
</head>
<body>
  <div class="print-sheet">
    ${bodyHtml}
  </div>
</body>
</html>`;
}

function detectIframeWidthFromHtml(fullHtml: string): string {
  if (/size:\s*58mm\b/i.test(fullHtml)) return '58mm';
  if (/size:\s*80mm\b/i.test(fullHtml)) return '80mm';
  return '210mm';
}

export async function printHtmlDocument(
  fullHtml: string
): Promise<PrintExecutionResult> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return { ok: false, method: 'system', message: 'Print engine requires a browser environment.' };
  }

  if (!fullHtml || !fullHtml.trim()) {
    return {
      ok: false,
      method: 'system',
      message: 'Cannot print empty receipt content.',
    };
  }

  if (typeof window.print !== 'function') {
    return {
      ok: false,
      method: 'system',
      message: 'This device or WebView does not support system printing.',
    };
  }

  if (activePrintInProgress) {
    return {
      ok: false,
      method: 'system',
      message: 'A print dialog is already active. Finish or close the current print job first.',
    };
  }

  activePrintInProgress = true;
  const frameWidth = detectIframeWidthFromHtml(fullHtml);

  return new Promise<PrintExecutionResult>((resolve) => {
    let settledResult = false;
    let cleanedUp = false;
    let iframe: HTMLIFrameElement | null = null;
    let fallbackTimer: ReturnType<typeof setTimeout> | null = null;

    const cleanupIframe = () => {
      if (cleanedUp) return;
      cleanedUp = true;
      if (fallbackTimer) {
        clearTimeout(fallbackTimer);
        fallbackTimer = null;
      }
      activePrintInProgress = false;
      try {
        iframe?.remove();
      } catch {}
      iframe = null;
    };

    const finish = (res: PrintExecutionResult, delayCleanupMs = 90_000) => {
      // Release re-entrancy mutex once print() call itself finishes (or fails)
      activePrintInProgress = false;
      if (!settledResult) {
        settledResult = true;
        resolve(res);
      }
      if (delayCleanupMs <= 0) {
        cleanupIframe();
      } else {
        if (fallbackTimer) clearTimeout(fallbackTimer);
        fallbackTimer = setTimeout(cleanupIframe, delayCleanupMs);
      }
    };

    try {
      // Clean up any leftover completed iframe from an earlier job before creating the new one
      const prevFrame = document.getElementById('waqas-isolated-print-frame');
      if (prevFrame) {
        try {
          prevFrame.remove();
        } catch {}
      }
      iframe = document.createElement('iframe');
      iframe.id = 'waqas-isolated-print-frame';
      iframe.style.position = 'fixed';
      iframe.style.left = '-10000px';
      iframe.style.top = '0';
      iframe.style.width = frameWidth;
      iframe.style.height = '1200px';
      iframe.style.border = '0';
      iframe.style.visibility = 'hidden';
      iframe.style.pointerEvents = 'none';
      iframe.setAttribute('aria-hidden', 'true');
      document.body.appendChild(iframe);

      const win = iframe.contentWindow;
      const doc = win?.document || iframe.contentDocument;
      if (!doc || !win) {
        cleanupIframe();
        finish({
          ok: false,
          method: 'system',
          message: 'Could not initialize isolated print frame.',
        }, 0);
        return;
      }

      doc.open();
      doc.write(fullHtml);
      doc.close();

      let printed = false;
      const triggerPrint = async () => {
        if (printed || cleanedUp) return;
        printed = true;

        try {
          if ((doc as any).fonts?.ready) {
            await Promise.race([
              (doc as any).fonts.ready,
              new Promise((r) => setTimeout(r, 500)),
            ]);
          }
          await new Promise<void>((r) => {
            if (typeof win.requestAnimationFrame === 'function') {
              win.requestAnimationFrame(() => win.requestAnimationFrame(() => r()));
            } else {
              setTimeout(r, 60);
            }
          });

          const textLength = (doc.body?.innerText || doc.body?.textContent || '').trim().length;
          if (textLength === 0) {
            finish({
              ok: false,
              method: 'system',
              message: 'Receipt content is empty. Print aborted to prevent blank receipt.',
            }, 0);
            return;
          }

          win.addEventListener(
            'afterprint',
            () => {
              setTimeout(cleanupIframe, 400);
            },
            { once: true }
          );

          win.focus();
          win.print();
          const currentSettings = loadPrinterSettings();
          const chosenPrinter = currentSettings.windowsPrinterName?.trim();
          const sizeLabel = frameWidth === '210mm' ? 'A4' : frameWidth.toUpperCase();
          // Keep iframe mounted for Windows Print Spooler / Preview until afterprint or 90s fallback
          finish(
            {
              ok: true,
              method: 'system',
              message: chosenPrinter
                ? `Print dialog prepared (${sizeLabel}) for "${chosenPrinter}". Confirm in Windows print dialog to print paper receipt.`
                : `Print dialog prepared (${sizeLabel} thermal slip). Select your Windows USB printer in the print dialog and print to verify paper output.`,
            },
            90_000
          );
        } catch (err: any) {
          finish(
            {
              ok: false,
              method: 'system',
              message: err?.message || 'Printer unavailable or print dialog blocked.',
            },
            0
          );
        }
      };

      const images = Array.from(doc.images || []);
      if (images.length === 0) {
        setTimeout(() => void triggerPrint(), 100);
      } else {
        let settledImgs = 0;
        const onImgDone = () => {
          settledImgs += 1;
          if (settledImgs >= images.length) {
            void triggerPrint();
          }
        };
        images.forEach((img) => {
          if (img.complete) onImgDone();
          else {
            img.addEventListener('load', onImgDone, { once: true });
            img.addEventListener('error', onImgDone, { once: true });
          }
        });
        // Never stall printing if external avatar/logo is offline
        setTimeout(() => void triggerPrint(), 1100);
      }
    } catch (err: any) {
      finish(
        {
          ok: false,
          method: 'system',
          message: err?.message || 'Unexpected error while preparing print job.',
        },
        0
      );
    }
  });
}

async function executeThermalOrHtmlPrint(
  htmlDoc: string,
  escPosLines: string[],
  preferredMethod?: PrinterSettings['connectionType']
): Promise<PrintExecutionResult> {
  const settings = loadPrinterSettings();
  const mode = preferredMethod || settings.connectionType || 'system';

  if (mode === 'bluetooth') {
    const bytes = buildEscPosBytes(escPosLines, settings.autoCut, settings.openCashDrawer);
    return sendEscPosToBluetooth(bytes);
  }
  if (mode === 'usb') {
    const bytes = buildEscPosBytes(escPosLines, settings.autoCut, settings.openCashDrawer);
    return sendEscPosToUsbOrSerial(bytes);
  }
  if (mode === 'windows_bridge') {
    const bytes = buildEscPosBytes(escPosLines, settings.autoCut, settings.openCashDrawer);
    return sendEscPosToWindowsBridge(bytes, settings);
  }
  if (mode === 'network') {
    if (!settings.networkPrinterHost?.trim()) {
      return {
        ok: false,
        method: 'network',
        message: 'Wi-Fi / Network printer IP is not configured. Open Printer Settings or use System Printer.',
      };
    }
    return printHtmlDocument(htmlDoc);
  }

  return printHtmlDocument(htmlDoc);
}

// ============================================================================
// 1. SALE RECEIPT (58MM / 80MM / A4) — NEW SALE & OLD SALE REPRINT
// ============================================================================
export function computeReceiptPaymentSummary(tx: SaleTransaction): ReceiptPaymentSummary {
  const subtotal = Math.max(0, Number(tx.subtotal) || 0);
  const discount = Math.max(0, Number(tx.discount) || 0);
  const taxAmount = Math.max(0, Number(tx.taxAmount) || 0);
  const grandTotal = Math.max(0, Number(tx.grandTotal) || 0);
  const hasExplicitTender = tx.cashTendered !== undefined && tx.cashTendered !== null;
  const rawTender = hasExplicitTender ? Math.max(0, Number(tx.cashTendered) || 0) : null;

  if (tx.paymentMethod === 'credit') {
    const paidAmount = rawTender !== null ? rawTender : 0;
    const remainingBalance = Math.max(0, grandTotal - paidAmount);
    const changeReturned = Math.max(0, paidAmount - grandTotal);
    return {
      subtotal,
      discount,
      taxAmount,
      grandTotal,
      paidAmount,
      remainingBalance,
      changeReturned,
    };
  }

  const paidAmount = rawTender !== null ? rawTender : grandTotal;
  const remainingBalance = Math.max(0, grandTotal - paidAmount);
  const changeReturned =
    tx.changeDue !== undefined && tx.changeDue !== null
      ? Math.max(0, Number(tx.changeDue) || 0)
      : Math.max(0, paidAmount - grandTotal);

  return {
    subtotal,
    discount,
    taxAmount,
    grandTotal,
    paidAmount,
    remainingBalance,
    changeReturned,
  };
}

export function formatPaymentMethodLabel(tx: SaleTransaction): string {
  switch (tx.paymentMethod) {
    case 'cash':
      return 'CASH';
    case 'card':
      return tx.cardBank ? `CARD (${tx.cardBank})` : 'CARD';
    case 'digital':
      return tx.cardBank ? `DIGITAL (${tx.cardBank})` : 'DIGITAL WALLET';
    case 'credit':
      return 'CREDIT / KHATA';
    default:
      return String(tx.paymentMethod || 'CASH').toUpperCase();
  }
}

export function buildSaleReceiptHtml(
  tx: SaleTransaction,
  branding?: StoreBranding,
  receiptSettings: ReceiptSettings = DEFAULT_RECEIPT_SETTINGS,
  paperOverride?: PrinterPaperSize
): string {
  const settings = loadPrinterSettings();
  const paper = paperOverride || settings.defaultReceiptSize || receiptSettings.paperSize || '80mm';
  const storeName = receiptSettings.storeName || branding?.storeName || 'WAQAS MART';
  const storeUrdu = receiptSettings.storeUrduName || '';
  const isThermal = paper === '58mm' || paper === '80mm';
  const is58 = paper === '58mm';
  const customerDisplay = tx.customerName?.trim() || 'Walk-in Customer';
  const paymentSummary = computeReceiptPaymentSummary(tx);
  const paymentLabel = formatPaymentMethodLabel(tx);

  const ownerPhotoBlock =
    !is58 && receiptSettings.showOwnerPhoto && receiptSettings.ownerPhotoUrl
      ? `<div style="margin-bottom:4px;text-align:center;">
           <img src="${escapeHtml(receiptSettings.ownerPhotoUrl)}" alt="Owner" onerror="this.style.display='none'" style="width:${
             isThermal ? '42px' : '64px'
           };height:${isThermal ? '42px' : '64px'};object-fit:cover;border-radius:${
             receiptSettings.ownerPhotoShape === 'square'
               ? '6px'
               : receiptSettings.ownerPhotoShape === 'rounded'
               ? '12px'
               : '9999px'
           };border:1.5px solid ${isThermal ? '#000000' : escapeHtml(receiptSettings.accentColor || '#d97706')};" />
           ${
             receiptSettings.ownerName
               ? `<div style="font-size:9px;font-weight:800;color:${
                   isThermal ? '#000000' : escapeHtml(receiptSettings.primaryColor || '#047857')
                 };margin-top:2px;">${escapeHtml(receiptSettings.ownerName)}</div>`
               : ''
           }
         </div>`
      : '';

  const rowsHtml = (tx.items || [])
    .map(
      (it, idx) => `
      <tr>
        ${!isThermal ? `<td class="text-center">${idx + 1}</td>` : ''}
        <td style="width:${isThermal ? (is58 ? '44%' : '46%') : 'auto'};">
          <div style="font-weight:800;">${escapeHtml(it.product.name)}</div>
          ${it.product.urduName && !is58 ? `<div class="font-urdu" style="font-size:8.5px;">${escapeHtml(it.product.urduName)}</div>` : ''}
        </td>
        <td class="text-center num" style="width:${isThermal ? '12%' : 'auto'};">${it.quantity}</td>
        <td class="text-right num" style="width:${isThermal ? '20%' : 'auto'};">${Number(it.unitPrice).toFixed(0)}</td>
        <td class="text-right num" style="width:${isThermal ? '24%' : 'auto'};font-weight:900;">${Number(it.lineTotal).toFixed(0)}</td>
      </tr>`
    )
    .join('');

  const body = `
    <div class="header-box">
      ${ownerPhotoBlock}
      <h1 class="store-title">${escapeHtml(storeName)}</h1>
      ${storeUrdu ? `<div class="font-urdu" style="font-weight:700;font-size:${is58 ? '10px' : '11.5px'};">${escapeHtml(storeUrdu)}</div>` : ''}
      ${receiptSettings.tagline ? `<div style="font-size:${is58 ? '8px' : '9px'};">${escapeHtml(receiptSettings.tagline)}</div>` : ''}
      ${receiptSettings.phone ? `<div style="font-size:${is58 ? '8.5px' : '9.5px'};font-weight:800;">Ph: ${escapeHtml(receiptSettings.phone)}</div>` : ''}
      ${receiptSettings.address ? `<div style="font-size:${is58 ? '8px' : '8.5px'};">${escapeHtml(receiptSettings.address)}</div>` : ''}
      <span class="doc-badge">${escapeHtml(receiptSettings.receiptTitle || 'OFFICIAL CASH RECEIPT')}</span>
    </div>

    <div style="display:grid;grid-template-columns:1fr;gap:2px;margin-bottom:6px;font-size:${is58 ? '9px' : '10px'};">
      <div style="display:flex;justify-content:space-between;gap:4px;">
        <span><strong>Invoice:</strong> ${escapeHtml(tx.invoiceNumber)}</span>
        <span><strong>Pay:</strong> ${escapeHtml(paymentLabel)}</span>
      </div>
      <div style="display:flex;justify-content:space-between;gap:4px;">
        <span><strong>Date:</strong> ${escapeHtml(tx.dateTime)}</span>
      </div>
      <div style="display:flex;justify-content:space-between;gap:4px;">
        <span><strong>Customer:</strong> ${escapeHtml(customerDisplay)}${
          tx.customerPhone ? ` (${escapeHtml(tx.customerPhone)})` : ''
        }</span>
      </div>
      ${
        receiptSettings.showCashierName && tx.cashierName
          ? `<div><strong>Cashier:</strong> ${escapeHtml(tx.cashierName)}</div>`
          : ''
      }
    </div>

    <table>
      <thead>
        <tr>
          ${!isThermal ? '<th class="text-center" style="width:28px;">#</th>' : ''}
          <th style="width:${isThermal ? (is58 ? '44%' : '46%') : 'auto'};">Product</th>
          <th class="text-center" style="width:${isThermal ? '12%' : 'auto'};">Qty</th>
          <th class="text-right" style="width:${isThermal ? '20%' : 'auto'};">Rate</th>
          <th class="text-right" style="width:${isThermal ? '24%' : 'auto'};">Total</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml}
      </tbody>
    </table>

    <div class="summary-box avoid-break">
      <div class="summary-row"><span>Subtotal:</span><span class="num">${formatRs(paymentSummary.subtotal)}</span></div>
      <div class="summary-row"><span>Discount:</span><span class="num">${
        paymentSummary.discount > 0 ? `-${formatRs(paymentSummary.discount)}` : formatRs(0)
      }</span></div>
      ${
        paymentSummary.taxAmount > 0
          ? `<div class="summary-row"><span>Tax / GST:</span><span class="num">${formatRs(paymentSummary.taxAmount)}</span></div>`
          : ''
      }
      <div class="summary-row grand-row"><span>GRAND TOTAL:</span><span class="num">${formatRs(paymentSummary.grandTotal)}</span></div>
      <div class="summary-row"><span>Payment Method:</span><span class="num">${escapeHtml(paymentLabel)}</span></div>
      <div class="summary-row"><span>Paid Amount:</span><span class="num">${formatRs(paymentSummary.paidAmount)}</span></div>
      <div class="summary-row"><span>Remaining Balance:</span><span class="num">${formatRs(paymentSummary.remainingBalance)}</span></div>
      ${
        paymentSummary.changeReturned > 0
          ? `<div class="summary-row"><span>Change Returned:</span><span class="num">${formatRs(paymentSummary.changeReturned)}</span></div>`
          : ''
      }
    </div>

    <div class="footer-note avoid-break">
      ${receiptSettings.thankYouMessage ? `<div style="font-weight:800;">${escapeHtml(receiptSettings.thankYouMessage)}</div>` : ''}
      ${receiptSettings.thankYouUrduMessage ? `<div class="font-urdu" style="font-weight:700;">${escapeHtml(receiptSettings.thankYouUrduMessage)}</div>` : ''}
      ${receiptSettings.footerPromo ? `<div class="font-urdu">${escapeHtml(receiptSettings.footerPromo)}</div>` : ''}
      <div style="margin-top:3px;font-family:monospace;font-size:9.5px;font-weight:800;">*${escapeHtml(tx.invoiceNumber)}*</div>
      <div style="margin-top:2px;font-size:8px;">${escapeHtml(receiptSettings.softwareCredit || 'WAQAS MART POS')}</div>
    </div>
  `;

  return buildPrintableHtmlDocument(body, {
    paperSize: paper,
    title: `Invoice ${tx.invoiceNumber}`,
  });
}

function wrapFixedText(text: string, maxWidth: number): string[] {
  const clean = (text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return [''];
  if (clean.length <= maxWidth) return [clean];
  const out: string[] = [];
  let cursor = 0;
  while (cursor < clean.length) {
    out.push(clean.slice(cursor, cursor + maxWidth));
    cursor += maxWidth;
  }
  return out;
}

function formatLeftRightEscLine(left: string, right: string, widthChars: number): string {
  const safeRight = right.slice(0, Math.max(1, widthChars - 2));
  const maxLeft = Math.max(1, widthChars - safeRight.length - 1);
  const safeLeft = left.slice(0, maxLeft);
  const spaces = Math.max(1, widthChars - safeLeft.length - safeRight.length);
  return `${safeLeft}${' '.repeat(spaces)}${safeRight}`;
}

export function buildSaleEscPosLines(
  tx: SaleTransaction,
  branding?: StoreBranding,
  receiptSettings: ReceiptSettings = DEFAULT_RECEIPT_SETTINGS,
  paperOverride?: PrinterPaperSize
): string[] {
  const settings = loadPrinterSettings();
  const paper = paperOverride || settings.defaultReceiptSize || receiptSettings.paperSize || '80mm';
  const widthChars = paper === '58mm' ? 32 : 46;
  const divider = '-'.repeat(widthChars);
  const storeName = (receiptSettings.storeName || branding?.storeName || 'WAQAS MART').toUpperCase();
  const paymentSummary = computeReceiptPaymentSummary(tx);
  const paymentLabel = formatPaymentMethodLabel(tx);
  const customerDisplay = tx.customerName?.trim() || 'Walk-in Customer';

  const lines: string[] = [
    ...wrapFixedText(storeName, widthChars),
    ...(receiptSettings.phone ? wrapFixedText(`Ph: ${receiptSettings.phone}`, widthChars) : []),
    divider,
    ...wrapFixedText(`Invoice: ${tx.invoiceNumber}`, widthChars),
    ...wrapFixedText(`Date: ${tx.dateTime}`, widthChars),
    ...wrapFixedText(`Customer: ${customerDisplay}`, widthChars),
    ...wrapFixedText(`Payment: ${paymentLabel}`, widthChars),
    divider,
    formatLeftRightEscLine('PRODUCT / QTY x RATE', 'TOTAL', widthChars),
    divider,
  ];

  for (const it of tx.items || []) {
    const itemNameLines = wrapFixedText(it.product.name || 'Item', widthChars);
    lines.push(...itemNameLines);
    const leftDetail = `  ${it.quantity} x Rs.${Number(it.unitPrice).toFixed(0)}`;
    const rightTotal = `Rs.${Number(it.lineTotal).toFixed(0)}`;
    lines.push(formatLeftRightEscLine(leftDetail, rightTotal, widthChars));
  }

  lines.push(divider);
  lines.push(formatLeftRightEscLine('Subtotal:', `Rs.${paymentSummary.subtotal.toFixed(0)}`, widthChars));
  lines.push(
    formatLeftRightEscLine(
      'Discount:',
      paymentSummary.discount > 0 ? `-Rs.${paymentSummary.discount.toFixed(0)}` : 'Rs.0',
      widthChars
    )
  );
  if (paymentSummary.taxAmount > 0) {
    lines.push(formatLeftRightEscLine('Tax:', `Rs.${paymentSummary.taxAmount.toFixed(0)}`, widthChars));
  }
  lines.push(formatLeftRightEscLine('GRAND TOTAL:', `Rs.${paymentSummary.grandTotal.toFixed(0)}`, widthChars));
  lines.push(formatLeftRightEscLine('Paid Amount:', `Rs.${paymentSummary.paidAmount.toFixed(0)}`, widthChars));
  lines.push(formatLeftRightEscLine('Remaining Bal:', `Rs.${paymentSummary.remainingBalance.toFixed(0)}`, widthChars));
  if (paymentSummary.changeReturned > 0) {
    lines.push(formatLeftRightEscLine('Change:', `Rs.${paymentSummary.changeReturned.toFixed(0)}`, widthChars));
  }
  lines.push(divider);
  lines.push(...wrapFixedText(receiptSettings.thankYouMessage || 'Thank you for shopping at WAQAS MART!', widthChars));
  return lines;
}

export async function printSaleReceipt(
  tx: SaleTransaction | null | undefined,
  branding?: StoreBranding,
  receiptSettings: ReceiptSettings = DEFAULT_RECEIPT_SETTINGS,
  paperOverride?: PrinterPaperSize,
  options?: { allowDuplicate?: boolean }
): Promise<PrintExecutionResult> {
  const settings = loadPrinterSettings();
  const mode = settings.connectionType || 'system';

  if (!tx || !tx.invoiceNumber || !Array.isArray(tx.items) || tx.items.length === 0) {
    return {
      ok: false,
      method: mode,
      message: 'Cannot print empty or unsaved bill. Complete and save the invoice first.',
    };
  }

  if (activePrintInProgress) {
    return {
      ok: false,
      method: mode,
      message: 'Printing is already in progress. Please wait before printing again.',
    };
  }

  const now = Date.now();
  const lastPrintedAt = recentInvoicePrintTimestamps.get(tx.invoiceNumber);
  if (!options?.allowDuplicate && lastPrintedAt && now - lastPrintedAt < DUPLICATE_PRINT_COOLDOWN_MS) {
    return {
      ok: false,
      method: mode,
      message: `Duplicate print prevented for Invoice #${tx.invoiceNumber}. Wait 2 seconds or confirm reprint.`,
    };
  }

  const paper = paperOverride || settings.defaultReceiptSize || receiptSettings.paperSize || '80mm';
  const escLines = buildSaleEscPosLines(tx, branding, receiptSettings, paper);
  const html = buildSaleReceiptHtml(tx, branding, receiptSettings, paper);

  // Stamp timestamp immediately before sending so rapid double-taps cannot slip through async gap
  recentInvoicePrintTimestamps.set(tx.invoiceNumber, now);
  const result = await executeThermalOrHtmlPrint(html, escLines, mode);
  if (!result.ok) {
    // Allow immediate retry if print job failed
    recentInvoicePrintTimestamps.delete(tx.invoiceNumber);
  }
  return result;
}

// ============================================================================
// 2. PURCHASE INVOICE (NEW PURCHASE & OLD PURCHASE REPRINT)
// ============================================================================
export async function printPurchaseInvoice(
  purchase: PurchaseTransaction,
  branding?: StoreBranding,
  paperOverride?: PrinterPaperSize
): Promise<PrintExecutionResult> {
  const settings = loadPrinterSettings();
  const paper = paperOverride || settings.defaultReportSize || 'a4';
  const hasNegative = purchase.items.some((it) => it.quantity < 0);
  const rows = purchase.items
    .map((it, idx) => {
      const isNeg = it.quantity < 0;
      return `
      <tr style="${isNeg ? 'background:#fef2f2;' : ''}">
        <td class="text-center">${idx + 1}</td>
        <td>
          <strong>${escapeHtml(it.productName)}</strong>
          <div style="font-size:9px;color:#64748b;">${escapeHtml(it.barcode || '')}</div>
          ${isNeg ? `<div style="font-size:9px;font-weight:800;color:#b91c1c;">STOCK DEDUCTION (${it.quantity})</div>` : ''}
        </td>
        <td class="text-center num" style="${isNeg ? 'color:#b91c1c;font-weight:800;' : ''}">${it.quantity}</td>
        <td class="text-right num">${formatRs(it.purchaseCost)}</td>
        <td class="text-right num">${formatRs(it.discount || 0)}</td>
        <td class="text-right num" style="text-align:right;">${formatRs(it.vat ?? it.tax ?? 0)}</td>
        <td class="text-right num" style="${isNeg ? 'color:#b91c1c;font-weight:800;' : ''}">${formatRs(it.lineTotal)}</td>
      </tr>`;
    })
    .join('');

  const body = `
    <div class="header-box">
      <h1 class="store-title">${escapeHtml(branding?.storeName || 'WAQAS MART')}</h1>
      <span class="doc-badge">${hasNegative ? 'PURCHASE / STOCK ADJUSTMENT VOUCHER' : 'PURCHASE INVOICE VOUCHER'}</span>
    </div>

    <div class="meta-grid">
      <div><div class="meta-label">Purchase Invoice #</div><div class="meta-value">${escapeHtml(purchase.purchaseInvoiceNo)}</div></div>
      <div><div class="meta-label">Purchase Date</div><div class="meta-value">${escapeHtml(purchase.purchaseDate)}</div></div>
      <div><div class="meta-label">Supplier Name</div><div class="meta-value">${escapeHtml(purchase.supplierName)}</div></div>
      <div><div class="meta-label">Supplier Ref #</div><div class="meta-value">${escapeHtml(purchase.supplierInvoiceNo || purchase.refNo || 'N/A')}</div></div>
      ${purchase.userName ? `<div><div class="meta-label">Entered By</div><div class="meta-value">${escapeHtml(purchase.userName)}</div></div>` : ''}
      ${purchase.editBy ? `<div><div class="meta-label">Edited By</div><div class="meta-value">${escapeHtml(purchase.editBy)}</div></div>` : ''}
    </div>

    <table>
      <thead>
        <tr>
          <th class="text-center">#</th>
          <th>Product / Barcode</th>
          <th class="text-center">Qty</th>
          <th class="text-right">Unit Cost</th>
          <th class="text-right">Discount</th>
          <th class="text-right">VAT / Tax</th>
          <th class="text-right">Line Total</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>

    <div class="summary-box avoid-break">
      <div class="summary-row"><span>Total Items / Net Qty:</span><span class="num">${purchase.items.length} / ${purchase.items.reduce((s, i) => s + i.quantity, 0)}</span></div>
      <div class="summary-row"><span>Subtotal:</span><span class="num">${formatRs(purchase.subtotal)}</span></div>
      <div class="summary-row"><span>Discount:</span><span class="num">-${formatRs(purchase.totalDiscount || 0)}</span></div>
      <div class="summary-row"><span>Tax / VAT:</span><span class="num">${formatRs(purchase.totalTax || 0)}</span></div>
      <div class="summary-row grand-row"><span>GRAND TOTAL:</span><span>${formatRs(purchase.grandTotal)}</span></div>
      <div class="summary-row"><span>Amount Paid (${escapeHtml(purchase.paymentMethod)}):</span><span class="num">${formatRs(purchase.amountPaid)}</span></div>
      <div class="summary-row"><span>Remaining Payable:</span><span class="num">${formatRs(purchase.remainingBalance)}</span></div>
      ${purchase.notes ? `<div style="margin-top:6px;font-size:10px;color:#475569;">Notes: ${escapeHtml(purchase.notes)}</div>` : ''}
    </div>

    <div class="footer-note">WAQAS POS SOFTWARE · Purchase Stock Reconciliation Voucher</div>
  `;

  const escLines = [
    branding?.storeName || 'WAQAS MART',
    hasNegative ? 'PURCHASE / STOCK ADJUSTMENT' : 'PURCHASE INVOICE',
    `Inv: ${purchase.purchaseInvoiceNo}`,
    `Date: ${purchase.purchaseDate}`,
    `Supplier: ${purchase.supplierName}`,
    purchase.userName ? `User: ${purchase.userName}` : '',
    '--------------------------------',
    ...purchase.items.map((it) => `${it.productName.slice(0, 18)} x${it.quantity} = ${it.lineTotal.toFixed(0)}`),
    '--------------------------------',
    `Grand Total: Rs. ${purchase.grandTotal.toFixed(0)}`,
    `Paid:        Rs. ${purchase.amountPaid.toFixed(0)}`,
    `Remaining:   Rs. ${purchase.remainingBalance.toFixed(0)}`,
  ].filter(Boolean);

  return executeThermalOrHtmlPrint(
    buildPrintableHtmlDocument(body, { paperSize: paper, title: `Purchase ${purchase.purchaseInvoiceNo}` }),
    escLines
  );
}

// ============================================================================
// 3. PURCHASE RETURN RECEIPT & REPORT
// ============================================================================
export async function printPurchaseReturnReceipt(
  ret: PurchaseReturn,
  branding?: StoreBranding,
  paperOverride?: PrinterPaperSize
): Promise<PrintExecutionResult> {
  const settings = loadPrinterSettings();
  const paper = paperOverride || settings.defaultReportSize || 'a4';
  const rows = ret.items
    .map(
      (it, idx) => `
      <tr>
        <td class="text-center">${idx + 1}</td>
        <td><strong>${escapeHtml(it.productName)}</strong>${it.reason ? `<div style="font-size:9px;color:#64748b;">Reason: ${escapeHtml(it.reason)}</div>` : ''}</td>
        <td class="text-center num">${it.quantity}</td>
        <td class="text-right num">${formatRs(it.purchasePrice)}</td>
        <td class="text-right num">${formatRs(it.lineTotal)}</td>
      </tr>`
    )
    .join('');

  const body = `
    <div class="header-box">
      <h1 class="store-title">${escapeHtml(branding?.storeName || 'WAQAS MART')}</h1>
      <span class="doc-badge">PURCHASE RETURN RECEIPT</span>
    </div>
    <div class="meta-grid">
      <div><div class="meta-label">Return #</div><div class="meta-value">${escapeHtml(ret.returnNumber)}</div></div>
      <div><div class="meta-label">Date</div><div class="meta-value">${escapeHtml(ret.date)}</div></div>
      <div><div class="meta-label">Supplier</div><div class="meta-value">${escapeHtml(ret.supplierName)}</div></div>
      <div><div class="meta-label">Orig Purchase #</div><div class="meta-value">${escapeHtml(ret.originalInvoiceNumber || 'N/A')}</div></div>
    </div>
    <table>
      <thead>
        <tr><th class="text-center">#</th><th>Product</th><th class="text-center">Returned Qty</th><th class="text-right">Cost Price</th><th class="text-right">Refund Total</th></tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>
    <div class="summary-box avoid-break">
      <div class="summary-row"><span>Settlement Method:</span><span class="num">${ret.refundType === 'reduce_payable' ? 'Reduce Supplier Payable' : 'Cash Refund Received'}</span></div>
      <div class="summary-row grand-row"><span>TOTAL RETURN AMOUNT:</span><span>${formatRs(ret.totalRefund)}</span></div>
      ${ret.notes ? `<div style="margin-top:4px;font-size:10px;">Notes: ${escapeHtml(ret.notes)}</div>` : ''}
    </div>
    <div class="footer-note">WAQAS POS SOFTWARE · Purchase Return Stock Deduction Receipt</div>
  `;

  const escLines = [
    branding?.storeName || 'WAQAS MART',
    'PURCHASE RETURN RECEIPT',
    `Return #: ${ret.returnNumber}`,
    `Date: ${ret.date}`,
    `Supplier: ${ret.supplierName}`,
    '--------------------------------',
    ...ret.items.map((it) => `${it.productName.slice(0, 18)} x${it.quantity} = ${it.lineTotal.toFixed(0)}`),
    '--------------------------------',
    `Total Return: Rs. ${ret.totalRefund.toFixed(0)}`,
  ];

  return executeThermalOrHtmlPrint(
    buildPrintableHtmlDocument(body, { paperSize: paper, title: `Purchase Return ${ret.returnNumber}` }),
    escLines
  );
}

export async function printPurchaseReturnsSummaryReport(
  returns: PurchaseReturn[],
  branding?: StoreBranding
): Promise<PrintExecutionResult> {
  const totalRefund = returns.reduce((s, r) => s + r.totalRefund, 0);
  const rows = returns
    .map(
      (r, i) => `
      <tr>
        <td class="text-center">${i + 1}</td>
        <td><strong>${escapeHtml(r.returnNumber)}</strong></td>
        <td>${escapeHtml(r.date)}</td>
        <td>${escapeHtml(r.supplierName)}</td>
        <td>${escapeHtml(r.originalInvoiceNumber || '-')}</td>
        <td class="text-center num">${r.items.reduce((s, it) => s + it.quantity, 0)}</td>
        <td class="text-right num">${formatRs(r.totalRefund)}</td>
      </tr>`
    )
    .join('');

  const body = `
    <div class="header-box">
      <h1 class="store-title">${escapeHtml(branding?.storeName || 'WAQAS MART')}</h1>
      <span class="doc-badge">PURCHASE RETURNS REGISTER</span>
    </div>
    <table>
      <thead>
        <tr><th class="text-center">#</th><th>Return #</th><th>Date</th><th>Supplier</th><th>Orig Bill</th><th class="text-center">Items Qty</th><th class="text-right">Total Amount</th></tr>
      </thead>
      <tbody>${rows}</tbody>
      <tfoot>
        <tr><td colspan="6" class="text-right">TOTAL PURCHASE RETURNS (${returns.length})</td><td class="text-right num">${formatRs(totalRefund)}</td></tr>
      </tfoot>
    </table>
  `;
  return printHtmlDocument(buildPrintableHtmlDocument(body, { paperSize: 'a4', title: 'Purchase Returns Report' }));
}

// ============================================================================
// 4. CUSTOMER UDHAAR LEDGER (INDIVIDUAL & ALL CUSTOMERS)
// ============================================================================
export async function printCustomerLedgerReport(
  customer: Customer,
  entries: CustomerLedgerEntry[],
  branding?: StoreBranding
): Promise<PrintExecutionResult> {
  let running = Number(customer.previousBalance) || 0;
  const rows = entries
    .map((e, idx) => {
      running = running + (Number(e.credit) || 0) - (Number(e.debit) || 0);
      return `
        <tr>
          <td class="text-center">${idx + 1}</td>
          <td>${escapeHtml(e.date)}</td>
          <td>${escapeHtml(e.details)}${e.invoiceNumber ? ` <small>(#${escapeHtml(e.invoiceNumber)})</small>` : ''}</td>
          <td class="text-right num">${e.credit > 0 ? formatRs(e.credit) : '-'}</td>
          <td class="text-right num">${e.debit > 0 ? formatRs(e.debit) : '-'}</td>
          <td class="text-right num">${formatRs(running)}</td>
        </tr>`;
    })
    .join('');

  const totalCredit = entries.reduce((s, e) => s + (Number(e.credit) || 0), 0);
  const totalDebit = entries.reduce((s, e) => s + (Number(e.debit) || 0), 0);

  const body = `
    <div class="header-box">
      <h1 class="store-title">${escapeHtml(branding?.storeName || 'WAQAS MART')}</h1>
      <span class="doc-badge">CUSTOMER UDHAAR LEDGER (کھاتہ بیان)</span>
    </div>
    <div class="meta-grid">
      <div><div class="meta-label">Customer Name</div><div class="meta-value">${escapeHtml(customer.name)}</div></div>
      <div><div class="meta-label">Phone</div><div class="meta-value">${escapeHtml(customer.phone || 'N/A')}</div></div>
      <div><div class="meta-label">Opening Balance</div><div class="meta-value">${formatRs(customer.previousBalance || 0)}</div></div>
      <div><div class="meta-label">Current Receivable</div><div class="meta-value">${formatRs(running)}</div></div>
    </div>
    <table>
      <thead>
        <tr><th class="text-center">#</th><th>Date</th><th>Details</th><th class="text-right">Udhaar (+)</th><th class="text-right">Recovery (-)</th><th class="text-right">Balance</th></tr>
      </thead>
      <tbody>${rows}</tbody>
      <tfoot>
        <tr>
          <td colspan="3" class="text-right">TOTALS</td>
          <td class="text-right num">${formatRs(totalCredit)}</td>
          <td class="text-right num">${formatRs(totalDebit)}</td>
          <td class="text-right num">${formatRs(running)}</td>
        </tr>
      </tfoot>
    </table>
    <div class="footer-note">Printed on ${new Date().toLocaleString('en-PK')} · WAQAS POS SOFTWARE</div>
  `;
  return printHtmlDocument(buildPrintableHtmlDocument(body, { paperSize: 'a4', title: `Customer Ledger - ${customer.name}` }));
}

export async function printAllCustomersLedgerSummary(
  customers: Array<Customer & { totalCredit: number; totalDebit: number; currentBalance: number }>,
  branding?: StoreBranding
): Promise<PrintExecutionResult> {
  const grandTotalBalance = customers.reduce((s, c) => s + c.currentBalance, 0);
  const rows = customers
    .map(
      (c, i) => `
      <tr>
        <td class="text-center">${i + 1}</td>
        <td><strong>${escapeHtml(c.name)}</strong></td>
        <td>${escapeHtml(c.phone || '-')}</td>
        <td class="text-right num">${formatRs(c.previousBalance || 0)}</td>
        <td class="text-right num">${formatRs(c.totalCredit)}</td>
        <td class="text-right num">${formatRs(c.totalDebit)}</td>
        <td class="text-right num">${formatRs(c.currentBalance)}</td>
      </tr>`
    )
    .join('');

  const body = `
    <div class="header-box">
      <h1 class="store-title">${escapeHtml(branding?.storeName || 'WAQAS MART')}</h1>
      <span class="doc-badge">ALL CUSTOMERS UDHAAR SUMMARY</span>
    </div>
    <table>
      <thead>
        <tr><th class="text-center">#</th><th>Customer Name</th><th>Phone</th><th class="text-right">Opening</th><th class="text-right">Total Udhaar</th><th class="text-right">Recovered</th><th class="text-right">Net Balance</th></tr>
      </thead>
      <tbody>${rows}</tbody>
      <tfoot>
        <tr><td colspan="6" class="text-right">TOTAL MARKET RECEIVABLE (${customers.length} Customers)</td><td class="text-right num">${formatRs(grandTotalBalance)}</td></tr>
      </tfoot>
    </table>
  `;
  return printHtmlDocument(buildPrintableHtmlDocument(body, { paperSize: 'a4', title: 'All Customers Udhaar Report' }));
}

// ============================================================================
// 5. SUPPLIER LEDGER (INDIVIDUAL & ALL SUPPLIERS)
// ============================================================================
export async function printSupplierLedgerReport(
  supplier: Supplier,
  entries: Array<{ date: string; description: string; invoiceNumber?: string; credit: number; debit: number; runningBalance: number }>,
  currentPayable: number,
  branding?: StoreBranding
): Promise<PrintExecutionResult> {
  const totalCredit = entries.reduce((s, e) => s + (Number(e.credit) || 0), 0);
  const totalDebit = entries.reduce((s, e) => s + (Number(e.debit) || 0), 0);
  const rows = entries
    .map(
      (e, i) => `
      <tr>
        <td class="text-center">${i + 1}</td>
        <td>${escapeHtml(e.date)}</td>
        <td>${escapeHtml(e.description)}</td>
        <td>${escapeHtml(e.invoiceNumber || '-')}</td>
        <td class="text-right num">${e.credit > 0 ? formatRs(e.credit) : '-'}</td>
        <td class="text-right num">${e.debit > 0 ? formatRs(e.debit) : '-'}</td>
        <td class="text-right num">${formatRs(e.runningBalance)}</td>
      </tr>`
    )
    .join('');

  const body = `
    <div class="header-box">
      <h1 class="store-title">${escapeHtml(branding?.storeName || 'WAQAS MART')}</h1>
      <span class="doc-badge">SUPPLIER LEDGER STATEMENT</span>
    </div>
    <div class="meta-grid">
      <div><div class="meta-label">Supplier</div><div class="meta-value">${escapeHtml(supplier.name)}</div></div>
      <div><div class="meta-label">Phone</div><div class="meta-value">${escapeHtml(supplier.phone || 'N/A')}</div></div>
      <div><div class="meta-label">Total Billed</div><div class="meta-value">${formatRs(totalCredit)}</div></div>
      <div><div class="meta-label">Net Payable</div><div class="meta-value">${formatRs(currentPayable)}</div></div>
    </div>
    <table>
      <thead>
        <tr><th class="text-center">#</th><th>Date</th><th>Description</th><th>Ref #</th><th class="text-right">Bill (+)</th><th class="text-right">Paid (-)</th><th class="text-right">Payable</th></tr>
      </thead>
      <tbody>${rows}</tbody>
      <tfoot>
        <tr>
          <td colspan="4" class="text-right">TOTALS</td>
          <td class="text-right num">${formatRs(totalCredit)}</td>
          <td class="text-right num">${formatRs(totalDebit)}</td>
          <td class="text-right num">${formatRs(currentPayable)}</td>
        </tr>
      </tfoot>
    </table>
  `;
  return printHtmlDocument(buildPrintableHtmlDocument(body, { paperSize: 'a4', title: `Supplier Ledger - ${supplier.name}` }));
}

export async function printAllSuppliersSummary(
  suppliers: Array<Supplier & { computedPayable: number }>,
  branding?: StoreBranding
): Promise<PrintExecutionResult> {
  const total = suppliers.reduce((s, sup) => s + sup.computedPayable, 0);
  const rows = suppliers
    .map(
      (sup, i) => `
      <tr>
        <td class="text-center">${i + 1}</td>
        <td><strong>${escapeHtml(sup.name)}</strong></td>
        <td>${escapeHtml(sup.phone || '-')}</td>
        <td>${escapeHtml(sup.city || '-')}</td>
        <td class="text-right num">${formatRs(sup.computedPayable)}</td>
      </tr>`
    )
    .join('');

  const body = `
    <div class="header-box">
      <h1 class="store-title">${escapeHtml(branding?.storeName || 'WAQAS MART')}</h1>
      <span class="doc-badge">ALL SUPPLIERS PAYABLES REPORT</span>
    </div>
    <table>
      <thead>
        <tr><th class="text-center">#</th><th>Supplier Name</th><th>Phone</th><th>City</th><th class="text-right">Net Payable</th></tr>
      </thead>
      <tbody>${rows}</tbody>
      <tfoot>
        <tr><td colspan="4" class="text-right">TOTAL PAYABLE BALANCE</td><td class="text-right num">${formatRs(total)}</td></tr>
      </tfoot>
    </table>
  `;
  return printHtmlDocument(buildPrintableHtmlDocument(body, { paperSize: 'a4', title: 'All Suppliers Report' }));
}

// ============================================================================
// 6. DAILY HISAB REPORT (EXACT 15 COLUMNS, A4 LANDSCAPE)
// ============================================================================
export async function printDailyHisabReport(
  monthLabel: string,
  rowsData: DailyHisabRow[],
  totals: {
    sale: number;
    purchase: number;
    extra: number;
    credit: number;
    recovery: number;
    bankRecovery?: number;
    easypaisaReceived?: number;
    kitchen: number;
    expenses: number;
    wallet?: number;
    bank?: number;
    closingCash: number;
  },
  branding?: StoreBranding,
  accountLabels?: { walletName?: string; bankName?: string }
): Promise<PrintExecutionResult> {
  const firstOpeningCash = rowsData.length > 0 ? rowsData[0].openingCash : 0;
  const walletName = accountLabels?.walletName?.trim() || 'Mobile Wallet';
  const bankName = accountLabels?.bankName?.trim() || 'Bank';
  const bankRecTotal = totals.bankRecovery ?? rowsData.reduce((s, r) => s + (Number(r.bankRecovery) || 0), 0);
  const epRecTotal = totals.easypaisaReceived ?? rowsData.reduce((s, r) => s + (Number(r.easypaisaReceived) || 0), 0);
  const walletPaidTotal = totals.wallet ?? rowsData.reduce((s, r) => s + (Number(r.dailyWallet) || 0), 0);
  const bankPaidTotal = totals.bank ?? rowsData.reduce((s, r) => s + (Number(r.dailyBank) || 0), 0);
  const lastRow = rowsData.length > 0 ? rowsData[rowsData.length - 1] : undefined;
  const totalCashEnd = lastRow?.totalCash ?? lastRow?.closingCash ?? 0;
  const pCashEnd = lastRow?.hasPCashEntered ? (Number(lastRow.pCash) || 0) : 0;

  const rowsHtml = rowsData
    .map((r) => {
      const computedTotalCash =
        r.totalCash ??
        r.openingCash +
          r.dailySale +
          r.dailyRecovery +
          (Number(r.bankRecovery) || 0) +
          (Number(r.easypaisaReceived) || 0);
      const pCashCell = r.hasPCashEntered && r.pCash !== undefined ? Number(r.pCash).toLocaleString() : '—';
      const extraCell = r.hasPCashEntered ? Number(r.extraDifference ?? r.dailyExtra ?? 0).toLocaleString() : '—';
      return `
      <tr>
        <td class="text-center"><strong>${escapeHtml(r.date)}</strong></td>
        <td class="text-right num">${r.openingCash.toLocaleString()}</td>
        <td class="text-right num">${r.dailySale.toLocaleString()}</td>
        <td class="text-right num">${r.dailyRecovery.toLocaleString()}</td>
        <td class="text-right num">${(Number(r.bankRecovery) || 0).toLocaleString()}</td>
        <td class="text-right num">${(Number(r.easypaisaReceived) || 0).toLocaleString()}</td>
        <td class="text-right num"><strong>${computedTotalCash.toLocaleString()}</strong></td>
        <td class="text-right num">${r.dailyPurchase.toLocaleString()}</td>
        <td class="text-right num">${r.dailyCredit.toLocaleString()}</td>
        <td class="text-right num">${(Number(r.dailyWallet) || 0).toLocaleString()}</td>
        <td class="text-right num">${(Number(r.dailyBank) || 0).toLocaleString()}</td>
        <td class="text-right num">${r.dailyExpenses.toLocaleString()}</td>
        <td class="text-right num">${r.dailyKitchen.toLocaleString()}</td>
        <td class="text-right num"><strong>${r.closingCash.toLocaleString()}</strong></td>
        <td class="text-right num">${pCashCell}</td>
        <td class="text-right num">${extraCell}</td>
      </tr>`;
    })
    .join('');

  const body = `
    <div class="header-box">
      <h1 class="store-title">${escapeHtml(branding?.storeName || 'WAQAS MART')}</h1>
      <span class="doc-badge">DAILY HISAB REGISTER — ${escapeHtml(monthLabel)}</span>
    </div>
    <table style="font-size:9px;">
      <thead>
        <tr>
          <th class="text-center">Date</th>
          <th class="text-right">Opening Cash</th>
          <th class="text-right">Today Sale (+)</th>
          <th class="text-right">Credit Recovery (+)</th>
          <th class="text-right">Bank Recovery (+)</th>
          <th class="text-right">Easypaisa Received (+)</th>
          <th class="text-right">Total Cash (=)</th>
          <th class="text-right">Purchase (−)</th>
          <th class="text-right">Credit / Udhaar (−)</th>
          <th class="text-right">Easypaisa Paid (−) (${escapeHtml(walletName)})</th>
          <th class="text-right">Bank Paid (−) (${escapeHtml(bankName)})</th>
          <th class="text-right">Expenses (−)</th>
          <th class="text-right">Kitchen (−)</th>
          <th class="text-right">Re Cash (=)</th>
          <th class="text-right">P Cash</th>
          <th class="text-right">Extra (=)</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
      <tfoot>
        <tr>
          <td class="text-center">TOTAL</td>
          <td class="text-right num">${firstOpeningCash.toLocaleString()}</td>
          <td class="text-right num">${totals.sale.toLocaleString()}</td>
          <td class="text-right num">${totals.recovery.toLocaleString()}</td>
          <td class="text-right num">${bankRecTotal.toLocaleString()}</td>
          <td class="text-right num">${epRecTotal.toLocaleString()}</td>
          <td class="text-right num">${totalCashEnd.toLocaleString()}</td>
          <td class="text-right num">${totals.purchase.toLocaleString()}</td>
          <td class="text-right num">${totals.credit.toLocaleString()}</td>
          <td class="text-right num">${walletPaidTotal.toLocaleString()}</td>
          <td class="text-right num">${bankPaidTotal.toLocaleString()}</td>
          <td class="text-right num">${totals.expenses.toLocaleString()}</td>
          <td class="text-right num">${totals.kitchen.toLocaleString()}</td>
          <td class="text-right num">${totals.closingCash.toLocaleString()}</td>
          <td class="text-right num">${pCashEnd ? pCashEnd.toLocaleString() : '—'}</td>
          <td class="text-right num">${totals.extra.toLocaleString()}</td>
        </tr>
      </tfoot>
    </table>
    <div class="footer-note">WAQAS POS SOFTWARE · Printed ${new Date().toLocaleString('en-PK')}</div>
  `;

  return printHtmlDocument(
    buildPrintableHtmlDocument(body, {
      paperSize: 'a4',
      orientation: 'landscape',
      title: `Daily Hisab - ${monthLabel}`,
    })
  );
}

// ============================================================================
// 7. EXPENSES REPORT
// ============================================================================
export async function printExpenseReport(
  expenses: ExpenseEntry[],
  filterLabel: string,
  branding?: StoreBranding
): Promise<PrintExecutionResult> {
  const total = expenses.reduce((s, e) => s + e.amount, 0);
  const rows = expenses
    .map(
      (e, i) => `
      <tr>
        <td class="text-center">${i + 1}</td>
        <td>${escapeHtml(e.date)}</td>
        <td><strong>${escapeHtml(e.category)}</strong></td>
        <td>${escapeHtml(e.description)}</td>
        <td>${escapeHtml(e.paidTo || '-')}</td>
        <td class="text-center">${escapeHtml(e.paymentMethod.toUpperCase())}</td>
        <td class="text-right num">${formatRs(e.amount)}</td>
      </tr>`
    )
    .join('');

  const body = `
    <div class="header-box">
      <h1 class="store-title">${escapeHtml(branding?.storeName || 'WAQAS MART')}</h1>
      <span class="doc-badge">EXPENSES REPORT (${escapeHtml(filterLabel)})</span>
    </div>
    <table>
      <thead>
        <tr><th class="text-center">#</th><th>Date</th><th>Category</th><th>Description</th><th>Paid To</th><th class="text-center">Method</th><th class="text-right">Amount</th></tr>
      </thead>
      <tbody>${rows}</tbody>
      <tfoot>
        <tr><td colspan="6" class="text-right">TOTAL EXPENSES (${expenses.length} Entries)</td><td class="text-right num">${formatRs(total)}</td></tr>
      </tfoot>
    </table>
  `;
  return printHtmlDocument(buildPrintableHtmlDocument(body, { paperSize: 'a4', title: 'Expense Report' }));
}

// ============================================================================
// 8. STOCK REPORT (TOTAL STOCK / SUMMARY) & PRODUCTS LIST
// ============================================================================
export async function printStockReport(
  products: Product[],
  filterLabel: string,
  branding?: StoreBranding
): Promise<PrintExecutionResult> {
  const totalQty = products.reduce((s, p) => s + (Number(p.stock) || 0), 0);
  const totalCostVal = products.reduce((s, p) => s + Math.max(0, Number(p.stock) || 0) * (Number(p.costPrice) || 0), 0);
  const totalSaleVal = products.reduce((s, p) => s + Math.max(0, Number(p.stock) || 0) * (Number(p.price) || 0), 0);

  const rows = products
    .map(
      (p, i) => `
      <tr>
        <td class="text-center">${i + 1}</td>
        <td><strong>${escapeHtml(p.name)}</strong>${p.barcode ? `<div style="font-size:9px;color:#64748b;">${escapeHtml(p.barcode)}</div>` : ''}</td>
        <td>${escapeHtml(p.category)}</td>
        <td class="text-center num">${p.stock} ${escapeHtml(p.unit || 'Pcs')}</td>
        <td class="text-right num">${formatRs(p.costPrice)}</td>
        <td class="text-right num">${formatRs(p.price)}</td>
        <td class="text-right num">${formatRs(Math.max(0, p.stock) * p.costPrice)}</td>
      </tr>`
    )
    .join('');

  const body = `
    <div class="header-box">
      <h1 class="store-title">${escapeHtml(branding?.storeName || 'WAQAS MART')}</h1>
      <span class="doc-badge">STOCK INVENTORY REPORT (${escapeHtml(filterLabel)})</span>
    </div>
    <div class="meta-grid">
      <div><div class="meta-label">Total Products</div><div class="meta-value">${products.length}</div></div>
      <div><div class="meta-label">Total Stock Units</div><div class="meta-value">${totalQty.toLocaleString()}</div></div>
      <div><div class="meta-label">Cost Valuation</div><div class="meta-value">${formatRs(totalCostVal)}</div></div>
      <div><div class="meta-label">Retail Valuation</div><div class="meta-value">${formatRs(totalSaleVal)}</div></div>
    </div>
    <table>
      <thead>
        <tr><th class="text-center">#</th><th>Product & Barcode</th><th>Category</th><th class="text-center">Current Stock</th><th class="text-right">Cost Price</th><th class="text-right">Sale Price</th><th class="text-right">Stock Value</th></tr>
      </thead>
      <tbody>${rows}</tbody>
      <tfoot>
        <tr><td colspan="3" class="text-right">TOTALS</td><td class="text-center num">${totalQty}</td><td></td><td></td><td class="text-right num">${formatRs(totalCostVal)}</td></tr>
      </tfoot>
    </table>
  `;
  return printHtmlDocument(buildPrintableHtmlDocument(body, { paperSize: 'a4', title: 'Stock Valuation Report' }));
}

export async function printProductList(
  products: Product[],
  branding?: StoreBranding
): Promise<PrintExecutionResult> {
  const rows = products
    .map(
      (p, i) => `
      <tr>
        <td class="text-center">${i + 1}</td>
        <td style="font-family:monospace;">${escapeHtml(p.barcode || p.sku || '-')}</td>
        <td><strong>${escapeHtml(p.name)}</strong>${p.urduName ? ` <span class="font-urdu">(${escapeHtml(p.urduName)})</span>` : ''}</td>
        <td>${escapeHtml(p.category)}</td>
        <td class="text-center">${escapeHtml(p.unit || 'Pcs')}</td>
        <td class="text-right num">${formatRs(p.costPrice)}</td>
        <td class="text-right num">${formatRs(p.price)}</td>
      </tr>`
    )
    .join('');

  const body = `
    <div class="header-box">
      <h1 class="store-title">${escapeHtml(branding?.storeName || 'WAQAS MART')}</h1>
      <span class="doc-badge">COMPLETE PRODUCT CATALOG LIST (${products.length} ITEMS)</span>
    </div>
    <table>
      <thead>
        <tr><th class="text-center">#</th><th>Barcode / SKU</th><th>Product Name</th><th>Category</th><th class="text-center">Unit</th><th class="text-right">Cost Rate</th><th class="text-right">Sale Rate</th></tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>
    <div class="footer-note">WAQAS POS SOFTWARE · Product Price Catalog · ${new Date().toLocaleDateString('en-GB')}</div>
  `;
  return printHtmlDocument(buildPrintableHtmlDocument(body, { paperSize: 'a4', title: 'Product Catalog List' }));
}

// ============================================================================
// 9. REPORTS — SALES, PURCHASE & PROFIT REPORTS
// ============================================================================
export async function printSalesProfitReport(
  params: {
    reportTitle: string;
    dateLabel: string;
    totalRevenue: number;
    totalCogs: number;
    grossProfit: number;
    netProfit: number;
    totalRefunds: number;
    totalPurchaseSpend: number;
    transactions: SaleTransaction[];
    purchases: PurchaseTransaction[];
  },
  branding?: StoreBranding
): Promise<PrintExecutionResult> {
  const saleRows = params.transactions
    .map(
      (tx, i) => `
      <tr>
        <td class="text-center">${i + 1}</td>
        <td style="font-family:monospace;">${escapeHtml(tx.invoiceNumber)}</td>
        <td>${escapeHtml(tx.dateTime)}</td>
        <td>${escapeHtml(tx.customerName || 'Walk-in Customer')}</td>
        <td class="text-center">${escapeHtml(tx.paymentMethod.toUpperCase())}</td>
        <td class="text-right num">${formatRs(tx.grandTotal)}</td>
      </tr>`
    )
    .join('');

  const purchaseRows = params.purchases
    .map(
      (p, i) => `
      <tr>
        <td class="text-center">${i + 1}</td>
        <td style="font-family:monospace;">${escapeHtml(p.purchaseInvoiceNo)}</td>
        <td>${escapeHtml(p.purchaseDate)}</td>
        <td>${escapeHtml(p.supplierName)}</td>
        <td class="text-right num">${formatRs(p.grandTotal)}</td>
        <td class="text-right num">${formatRs(p.remainingBalance)}</td>
      </tr>`
    )
    .join('');

  const body = `
    <div class="header-box">
      <h1 class="store-title">${escapeHtml(branding?.storeName || 'WAQAS MART')}</h1>
      <span class="doc-badge">${escapeHtml(params.reportTitle)} (${escapeHtml(params.dateLabel)})</span>
    </div>
    <div class="meta-grid">
      <div><div class="meta-label">Total Sales</div><div class="meta-value">${formatRs(params.totalRevenue)}</div></div>
      <div><div class="meta-label">Purchase Spend</div><div class="meta-value">${formatRs(params.totalPurchaseSpend)}</div></div>
      <div><div class="meta-label">Cost of Goods</div><div class="meta-value">${formatRs(params.totalCogs)}</div></div>
      <div><div class="meta-label">Net Profit</div><div class="meta-value">${formatRs(params.netProfit)}</div></div>
    </div>

    <h3 style="margin:8px 0 4px;font-size:12px;color:#064e3b;">Sales Invoices (${params.transactions.length})</h3>
    <table>
      <thead>
        <tr><th class="text-center">#</th><th>Invoice #</th><th>Date & Time</th><th>Customer</th><th class="text-center">Payment</th><th class="text-right">Grand Total</th></tr>
      </thead>
      <tbody>${saleRows || '<tr><td colspan="6" class="text-center">No sales in selected period</td></tr>'}</tbody>
    </table>

    <h3 style="margin:12px 0 4px;font-size:12px;color:#064e3b;">Purchase Invoices (${params.purchases.length})</h3>
    <table>
      <thead>
        <tr><th class="text-center">#</th><th>Purchase Inv #</th><th>Date</th><th>Supplier</th><th class="text-right">Grand Total</th><th class="text-right">Payable</th></tr>
      </thead>
      <tbody>${purchaseRows || '<tr><td colspan="6" class="text-center">No purchases recorded</td></tr>'}</tbody>
    </table>

    <div class="summary-box avoid-break">
      <div class="summary-row"><span>Gross Revenue:</span><span class="num">${formatRs(params.totalRevenue)}</span></div>
      <div class="summary-row"><span>Sales Refunds:</span><span class="num">-${formatRs(params.totalRefunds)}</span></div>
      <div class="summary-row"><span>Gross Profit:</span><span class="num">${formatRs(params.grossProfit)}</span></div>
      <div class="summary-row grand-row"><span>NET BUSINESS PROFIT:</span><span>${formatRs(params.netProfit)}</span></div>
    </div>
  `;

  return printHtmlDocument(
    buildPrintableHtmlDocument(body, { paperSize: 'a4', title: params.reportTitle })
  );
}

// ============================================================================
// 10. STAFF DIRECTORY PRINT
// ============================================================================
export async function printStaffDirectoryReport(
  staffList: StaffMember[],
  branding?: StoreBranding
): Promise<PrintExecutionResult> {
  const totalPayroll = staffList.reduce((s, m) => s + (Number(m.salary) || 0), 0);
  const rows = staffList
    .map(
      (s, i) => `
      <tr>
        <td class="text-center">${i + 1}</td>
        <td style="font-family:monospace;">${escapeHtml(s.employeeId)}</td>
        <td><strong>${escapeHtml(s.name)}</strong></td>
        <td>${escapeHtml(s.role)}</td>
        <td>${escapeHtml(s.shift)}</td>
        <td>${escapeHtml(s.phone)}</td>
        <td class="text-right num">${formatRs(s.salary)}</td>
      </tr>`
    )
    .join('');

  const body = `
    <div class="header-box">
      <h1 class="store-title">${escapeHtml(branding?.storeName || 'WAQAS MART')}</h1>
      <span class="doc-badge">STAFF DIRECTORY & PAYROLL SUMMARY</span>
    </div>
    <table>
      <thead>
        <tr><th class="text-center">#</th><th>EMP ID</th><th>Name</th><th>Role</th><th>Shift</th><th>Phone</th><th class="text-right">Monthly Salary</th></tr>
      </thead>
      <tbody>${rows}</tbody>
      <tfoot>
        <tr><td colspan="6" class="text-right">TOTAL MONTHLY PAYROLL (${staffList.length} Staff)</td><td class="text-right num">${formatRs(totalPayroll)}</td></tr>
      </tfoot>
    </table>
  `;
  return printHtmlDocument(buildPrintableHtmlDocument(body, { paperSize: 'a4', title: 'Staff Directory Report' }));
}

export async function printStaffProfileReport(
  staff: StaffMember,
  branding?: StoreBranding
): Promise<PrintExecutionResult> {
  const perms = staff.permissions || ({} as StaffMember['permissions']);
  const moduleLabels: Array<[keyof StaffMember['permissions'], string]> = [
    ['newSale', 'New Sale'],
    ['oldSale', 'Old Sale'],
    ['newPurchase', 'New Purchase'],
    ['oldPurchase', 'Old Purchase'],
    ['stock', 'Stock Management'],
    ['products', 'Products'],
    ['customers', 'Customers'],
    ['suppliers', 'Suppliers'],
    ['expenses', 'Expenses'],
    ['reports', 'Reports'],
    ['printing', 'Printing'],
    ['settings', 'Settings'],
  ];
  const enabledModules = moduleLabels.filter(([k]) => Boolean(perms[k])).map(([, label]) => label);
  const restrictedModules = moduleLabels.filter(([k]) => !perms[k]).map(([, label]) => label);

  const payments = staff.salaryPayments || [];
  const totalPaid = payments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
  const salaryRows = payments.length
    ? payments
        .map(
          (p, idx) => `
          <tr>
            <td class="text-center">${idx + 1}</td>
            <td style="font-family:monospace;">${escapeHtml(p.date)}</td>
            <td><strong>${escapeHtml(p.month)}</strong></td>
            <td>${escapeHtml(p.paymentMethod)}</td>
            <td class="text-right num">${formatRs(p.amount)}</td>
          </tr>`
        )
        .join('')
    : `<tr><td colspan="5" class="text-center" style="color:#64748b;">No salary payments recorded yet.</td></tr>`;

  const attendance = staff.attendance || [];
  const presentCount = attendance.filter((a) => a.status === 'present').length;
  const absentCount = attendance.filter((a) => a.status === 'absent').length;
  const leaveCount = attendance.filter((a) => a.status === 'leave').length;
  const halfDayCount = attendance.filter((a) => a.status === 'half_day').length;

  const attendanceRows = attendance.length
    ? attendance
        .slice(0, 20)
        .map(
          (a, idx) => `
          <tr>
            <td class="text-center">${idx + 1}</td>
            <td style="font-family:monospace;">${escapeHtml(a.date)}</td>
            <td style="text-transform:uppercase;font-weight:700;">${escapeHtml(a.status.replace('_', ' '))}</td>
            <td style="font-family:monospace;">${escapeHtml(a.checkIn || '—')}</td>
            <td style="font-family:monospace;">${escapeHtml(a.checkOut || '—')}</td>
          </tr>`
        )
        .join('')
    : `<tr><td colspan="5" class="text-center" style="color:#64748b;">No attendance records logged yet.</td></tr>`;

  const safePhoto =
    typeof staff.photoUrl === 'string' &&
    (staff.photoUrl.startsWith('data:image/') || staff.photoUrl.startsWith('https://') || staff.photoUrl.startsWith('/'))
      ? staff.photoUrl
      : '';

  const body = `
    <div class="header-box">
      <h1 class="store-title">${escapeHtml(branding?.storeName || 'WAQAS MART')}</h1>
      <span class="doc-badge">INDIVIDUAL EMPLOYEE PROFILE & PAYROLL</span>
    </div>

    <div class="avoid-break" style="display:flex;align-items:center;justify-content:space-between;gap:14px;padding:10px 12px;border:1px solid #cbd5e1;border-radius:6px;background:#f8fafc;margin-bottom:10px;">
      <div style="display:flex;align-items:center;gap:12px;">
        ${
          safePhoto
            ? `<img src="${escapeHtml(safePhoto)}" alt="${escapeHtml(staff.name)}" style="width:58px;height:58px;object-fit:cover;border-radius:8px;border:1px solid #cbd5e1;" />`
            : `<div style="width:58px;height:58px;border-radius:8px;background:#e2e8f0;color:#0f172a;display:flex;align-items:center;justify-content:center;font-weight:900;font-size:18px;">${escapeHtml(staff.name.slice(0, 2).toUpperCase())}</div>`
        }
        <div>
          <div style="font-family:monospace;font-size:10px;font-weight:800;color:#0369a1;">${escapeHtml(staff.employeeId)} · ${escapeHtml(staff.accountStatus.toUpperCase())}</div>
          <div style="font-size:16px;font-weight:900;color:#0f172a;">${escapeHtml(staff.name)}</div>
          <div style="font-size:11px;color:#475569;">${escapeHtml(staff.role)} · ${escapeHtml(staff.department)} · ${escapeHtml(staff.shift)} Shift</div>
        </div>
      </div>
      <div style="text-align:right;">
        <div class="meta-label">Monthly Base Salary</div>
        <div style="font-size:16px;font-weight:900;color:#047857;" class="num">${formatRs(staff.salary)}</div>
        <div style="font-size:10px;color:#64748b;">Joined: ${escapeHtml(staff.joiningDate || '—')}</div>
      </div>
    </div>

    <div class="meta-grid avoid-break">
      <div><div class="meta-label">Phone Number</div><div class="meta-value">${escapeHtml(staff.phone || '—')}</div></div>
      <div><div class="meta-label">Login Username</div><div class="meta-value" style="font-family:monospace;">${escapeHtml(staff.username || '—')}</div></div>
      <div><div class="meta-label">Address</div><div class="meta-value">${escapeHtml(staff.address || '—')}</div></div>
      <div><div class="meta-label">Total Salary Paid</div><div class="meta-value num">${formatRs(totalPaid)}</div></div>
    </div>

    <div class="avoid-break" style="margin-bottom:10px;padding:8px 10px;border:1px solid #cbd5e1;border-radius:6px;">
      <div style="font-size:10.5px;font-weight:800;color:#064e3b;text-transform:uppercase;margin-bottom:4px;">Module Access Permissions</div>
      <div style="font-size:10.5px;margin-bottom:3px;"><strong>Allowed (${enabledModules.length}):</strong> ${escapeHtml(enabledModules.join(', ') || 'None')}</div>
      <div style="font-size:10.5px;color:#475569;margin-bottom:3px;"><strong>Restricted (${restrictedModules.length}):</strong> ${escapeHtml(restrictedModules.join(', ') || 'None')}</div>
      <div style="font-size:10px;color:#334155;">
        View Cost &amp; Profit: <strong>${perms.canViewCostAndProfit ? 'Yes' : 'No'}</strong> ·
        Edit Price: <strong>${perms.canEditPrice ? 'Yes' : 'No'}</strong> ·
        Apply Discounts: <strong>${perms.canGiveDiscount ? 'Yes' : 'No'}</strong> ·
        Delete Items: <strong>${perms.canDeleteItems ? 'Yes' : 'No'}</strong>
      </div>
    </div>

    <div class="avoid-break" style="margin-bottom:6px;font-size:10.5px;font-weight:800;color:#064e3b;text-transform:uppercase;">
      Attendance Summary (Present: ${presentCount} · Absent: ${absentCount} · Leave: ${leaveCount} · Half Day: ${halfDayCount})
    </div>
    <table>
      <thead>
        <tr><th class="text-center">#</th><th>Date</th><th>Status</th><th>Check In</th><th>Check Out</th></tr>
      </thead>
      <tbody>${attendanceRows}</tbody>
    </table>

    <div class="avoid-break" style="margin-bottom:6px;font-size:10.5px;font-weight:800;color:#064e3b;text-transform:uppercase;">
      Salary Payment History
    </div>
    <table>
      <thead>
        <tr><th class="text-center">#</th><th>Date</th><th>Month</th><th>Method</th><th class="text-right">Amount Paid</th></tr>
      </thead>
      <tbody>${salaryRows}</tbody>
      <tfoot>
        <tr><td colspan="4" class="text-right">TOTAL SALARY PAID (${payments.length} Payments)</td><td class="text-right num">${formatRs(totalPaid)}</td></tr>
      </tfoot>
    </table>
  `;

  return printHtmlDocument(
    buildPrintableHtmlDocument(body, { paperSize: 'a4', title: `Staff Profile - ${staff.name}` })
  );
}

// ============================================================================
// 11. TEST PRINT (FOR PRINTER SETTINGS MODAL)
// ============================================================================
export async function runTestPrint(
  settings: PrinterSettings,
  branding?: StoreBranding
): Promise<PrintExecutionResult> {
  const paper = settings.defaultReceiptSize || '80mm';
  const storeName = branding?.storeName || 'WAQAS MART';
  const widthChars = paper === '58mm' ? 32 : 46;
  const ruler = Array.from({ length: widthChars }, (_, idx) => ((idx + 1) % 10)).join('');
  const divider = '-'.repeat(widthChars);

  const html = buildPrintableHtmlDocument(
    `
    <div class="header-box">
      <h1 class="store-title">${escapeHtml(storeName)}</h1>
      <span class="doc-badge">THERMAL TEST PRINT (${escapeHtml(paper.toUpperCase())})</span>
    </div>
    <div class="summary-box">
      <div class="summary-row"><span>Status:</span><strong>READY FOR PRINTING</strong></div>
      <div class="summary-row"><span>Printer Mode:</span><strong>${escapeHtml(settings.connectionType.toUpperCase())}</strong></div>
      <div class="summary-row"><span>Selected Printer:</span><strong>${escapeHtml(settings.printerName)}</strong></div>
      <div class="summary-row"><span>Paper Width:</span><strong>${escapeHtml(paper.toUpperCase())}</strong></div>
      <div class="summary-row"><span>Time:</span><strong>${new Date().toLocaleString('en-PK')}</strong></div>
    </div>
    <div style="margin-top:6px;font-family:monospace;font-size:9px;text-align:center;word-break:break-all;">
      ${ruler}
    </div>
    <div class="footer-note">WAQAS POS SOFTWARE · Alignment &amp; Width Check (${paper.toUpperCase()})</div>
    `,
    { paperSize: paper, title: 'WAQAS POS Test Print' }
  );

  const escLines = [
    storeName.toUpperCase(),
    `THERMAL TEST PRINT (${paper.toUpperCase()})`,
    divider,
    `Mode: ${settings.connectionType.toUpperCase()}`,
    `Paper: ${paper.toUpperCase()} (${widthChars} cols)`,
    `Time: ${new Date().toLocaleString('en-PK')}`,
    divider,
    ruler,
    '1234567890 Alignment OK!',
  ];

  return executeThermalOrHtmlPrint(html, escLines, settings.connectionType);
}

// ============================================================================
// 12. SUBSCRIPTION PAYMENT RECEIPT (PRINT & DOWNLOAD)
// ============================================================================
export function buildSubscriptionReceiptHtml(
  payment: SubscriptionPaymentRecord,
  shop?: Partial<ShopAccount> | null
): string {
  const isLife = Boolean(shop?.isLifetime || payment.plan === 'lifetime');
  const expiryDisplay = isLife
    ? 'LIFETIME — NO EXPIRY'
    : shop?.expiryAt
    ? new Date(shop.expiryAt).toLocaleString('en-PK')
    : shop?.expiryDate || 'Active';
  const activationDisplay = shop?.activationAt
    ? new Date(shop.activationAt).toLocaleString('en-PK')
    : shop?.startDate || payment.paymentDate;

  const body = `
    <div class="header-box">
      <h1 class="store-title">WAQAS POS SOFTWARE</h1>
      <div class="store-sub">Official Mart Subscription Payment Receipt · WhatsApp: 03228570782</div>
      <span class="doc-badge">SUBSCRIPTION RECEIPT #${escapeHtml(payment.receiptNumber)}</span>
    </div>

    <div class="meta-grid avoid-break">
      <div><div class="meta-label">Mart Name</div><div class="meta-value">${escapeHtml(payment.shopName)}</div></div>
      <div><div class="meta-label">Shop ID &amp; Owner</div><div class="meta-value">${escapeHtml(payment.shopId)} · ${escapeHtml(payment.ownerName)}</div></div>
      <div><div class="meta-label">Plan &amp; Duration</div><div class="meta-value">${escapeHtml(payment.durationLabel || payment.plan)}</div></div>
      <div><div class="meta-label">Payment Date &amp; Method</div><div class="meta-value">${escapeHtml(payment.paymentDate)} · ${escapeHtml(payment.paymentMethod)}</div></div>
      <div><div class="meta-label">Activation</div><div class="meta-value">${escapeHtml(activationDisplay)}</div></div>
      <div><div class="meta-label">Expiry Status</div><div class="meta-value">${escapeHtml(expiryDisplay)}</div></div>
    </div>

    <table>
      <thead>
        <tr>
          <th>Description</th>
          <th class="text-right">Amount (PKR)</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>Original Subscription Price (${escapeHtml(payment.durationLabel || payment.plan)})</td>
          <td class="text-right num">${formatRs(payment.totalAmount)}</td>
        </tr>
        <tr>
          <td>Discount Applied</td>
          <td class="text-right num">- ${formatRs(payment.discount || 0)}</td>
        </tr>
        <tr>
          <td><strong>Final Payable Amount</strong></td>
          <td class="text-right num"><strong>${formatRs(payment.finalAmount)}</strong></td>
        </tr>
        <tr>
          <td><strong>Amount Paid</strong> (${escapeHtml(payment.paymentMethod)})</td>
          <td class="text-right num" style="color:#047857;"><strong>${formatRs(payment.amountPaid)}</strong></td>
        </tr>
      </tbody>
      <tfoot>
        <tr>
          <td>REMAINING BALANCE DUE</td>
          <td class="text-right num">${formatRs(payment.remainingBalance)}</td>
        </tr>
      </tfoot>
    </table>

    <div class="summary-box avoid-break">
      <div class="summary-row"><span>Payment Status:</span><strong>${escapeHtml(payment.status.toUpperCase())}</strong></div>
      <div class="summary-row"><span>Confirmed By:</span><strong>${escapeHtml(payment.confirmedBy || 'Master Admin')}</strong></div>
      ${payment.transactionReference ? `<div class="summary-row"><span>Reference #:</span><strong>${escapeHtml(payment.transactionReference)}</strong></div>` : ''}
      ${payment.notes ? `<div class="summary-row"><span>Notes:</span><span>${escapeHtml(payment.notes)}</span></div>` : ''}
    </div>

    <div class="footer-note">Thank you for choosing WAQAS POS SOFTWARE · Keep this receipt for your records.</div>
  `;

  return buildPrintableHtmlDocument(body, {
    paperSize: 'a4',
    title: `Subscription Receipt ${payment.receiptNumber}`,
  });
}

export async function printSubscriptionPaymentReceipt(
  payment: SubscriptionPaymentRecord,
  shop?: Partial<ShopAccount> | null
): Promise<PrintExecutionResult> {
  return printHtmlDocument(buildSubscriptionReceiptHtml(payment, shop));
}

function getAlertPrintBadgeStyle(status: string): string {
  switch (status) {
    case 'expired':
    case 'out_of_stock':
      return 'background:#fee2e2;color:#991b1b;border:1px solid #fecaca;';
    case 'urgent':
    case 'low_stock':
      return 'background:#ffedd5;color:#9a3412;border:1px solid #fed7aa;';
    case 'expiring_soon':
    case 'running_low':
      return 'background:#fef3c7;color:#92400e;border:1px solid #fde68a;';
    case 'safe':
    case 'adequate':
      return 'background:#dcfce7;color:#166534;border:1px solid #bbf7d0;';
    default:
      return 'background:#f1f5f9;color:#475569;border:1px solid #cbd5e1;';
  }
}

function buildAlertStoreHeaderHtml(
  branding: StoreBranding | undefined,
  reportTitle: string,
  subtitle: string
): string {
  const storeName = branding?.storeName || 'WAQAS POS SOFTWARE';
  const brandExtra = branding as (StoreBranding & { address?: string; phone?: string }) | undefined;
  const subParts = [brandExtra?.address || brandExtra?.subtitle, brandExtra?.phone ? `Tel: ${brandExtra.phone}` : '']
    .filter(Boolean)
    .join(' · ');
  return `
    <div class="doc-header">
      <div class="doc-title">${escapeHtml(storeName)}</div>
      ${subParts ? `<div class="doc-sub">${escapeHtml(subParts)}</div>` : ''}
      <div class="doc-badge">${escapeHtml(reportTitle)}</div>
      <div class="doc-sub" style="margin-top:4px;">${escapeHtml(subtitle)}</div>
    </div>
  `;
}

export async function printItemExpiryReport(params: {
  rows: ExpiryAlertRow[];
  branding?: StoreBranding;
  asOfDate: string;
  filterLabel?: string;
  canViewCost: boolean;
}): Promise<PrintExecutionResult> {
  const { rows, branding, asOfDate, filterLabel = 'All Expiry Alerts', canViewCost } = params;
  const totalUnits = rows.reduce((sum, r) => sum + (Number(r.availableQty) || 0), 0);
  const totalValue = canViewCost
    ? rows.reduce((sum, r) => sum + (Number(r.totalStockValue) || 0), 0)
    : null;
  const expiredCount = rows.filter((r) => r.expiryStatus === 'expired').length;
  const urgentCount = rows.filter((r) => r.expiryStatus === 'urgent').length;
  const soonCount = rows.filter((r) => r.expiryStatus === 'expiring_soon').length;

  const rowHtml =
    rows.length === 0
      ? `<tr><td colspan="12" class="text-center" style="padding:18px;color:#64748b;">No matching expiry batches found.</td></tr>`
      : rows
          .map(
            (r, idx) => `
          <tr>
            <td class="text-center num">${idx + 1}</td>
            <td><strong>${escapeHtml(r.productName)}</strong><div style="font-size:9.5px;color:#64748b;">${escapeHtml(r.category)}${r.sku ? ` · SKU: ${escapeHtml(r.sku)}` : ''}</div></td>
            <td class="num">${escapeHtml(r.barcode || '-')}</td>
            <td class="num">${escapeHtml(r.batchNumber)}</td>
            <td class="text-right num">${Number(r.availableQty || 0)} ${escapeHtml(r.unit || '')}</td>
            <td class="num">${escapeHtml(r.purchaseDate || '-')}</td>
            <td class="num">${escapeHtml(r.expiryDate || 'Not Entered')}</td>
            <td class="text-right num">${r.daysRemaining === null ? '-' : r.daysRemaining}</td>
            <td class="text-right num">${canViewCost && r.purchasePrice !== null ? formatRs(r.purchasePrice) : 'Restricted'}</td>
            <td class="text-right num">${canViewCost && r.totalStockValue !== null ? formatRs(r.totalStockValue) : 'Restricted'}</td>
            <td>${escapeHtml(r.supplierName || '-')}</td>
            <td><span style="display:inline-block;padding:2px 6px;border-radius:4px;font-size:9.5px;font-weight:700;${getAlertPrintBadgeStyle(r.expiryStatus)}">${escapeHtml(r.expiryStatusLabel)}</span></td>
          </tr>`
          )
          .join('');

  const body = `
    ${buildAlertStoreHeaderHtml(
      branding,
      'ITEM EXPIRY REPORT',
      `Filter: ${filterLabel} · As of ${asOfDate} · Printed ${new Date().toLocaleString('en-PK')}`
    )}
    <div class="meta-grid">
      <div><div class="meta-label">Total Batches</div><div class="meta-value num">${rows.length}</div></div>
      <div><div class="meta-label">Expired / Urgent / Soon</div><div class="meta-value num">${expiredCount} / ${urgentCount} / ${soonCount}</div></div>
      <div><div class="meta-label">Total Affected Qty</div><div class="meta-value num">${Math.round(totalUnits * 1000) / 1000}</div></div>
      <div><div class="meta-label">Affected Stock Value</div><div class="meta-value num">${totalValue !== null ? formatRs(totalValue) : 'Restricted'}</div></div>
    </div>
    <table>
      <thead>
        <tr>
          <th class="text-center">#</th>
          <th>Product</th>
          <th>Barcode</th>
          <th>Batch #</th>
          <th class="text-right">Avail Qty</th>
          <th>Purchase Date</th>
          <th>Expiry Date</th>
          <th class="text-right">Days Left</th>
          <th class="text-right">Cost</th>
          <th class="text-right">Total Value</th>
          <th>Supplier</th>
          <th>Status</th>
        </tr>
      </thead>
      <tbody>${rowHtml}</tbody>
      <tfoot>
        <tr>
          <td colspan="4">TOTAL (${rows.length} batches)</td>
          <td class="text-right num">${Math.round(totalUnits * 1000) / 1000}</td>
          <td colspan="4"></td>
          <td class="text-right num">${totalValue !== null ? formatRs(totalValue) : 'Restricted'}</td>
          <td colspan="2"></td>
        </tr>
      </tfoot>
    </table>
    <div class="footer-note">WAQAS POS SOFTWARE · Read-only expiry audit report. Quantities and accounting records are preserved.</div>
  `;

  return printHtmlDocument(
    buildPrintableHtmlDocument(body, {
      paperSize: 'a4',
      orientation: 'landscape',
      title: `Item Expiry Report (${asOfDate})`,
    })
  );
}

export async function printLowStockReport(params: {
  rows: LowStockAlertRow[];
  branding?: StoreBranding;
  filterLabel?: string;
  reportTitle?: string;
  canViewCost: boolean;
}): Promise<PrintExecutionResult> {
  const {
    rows,
    branding,
    filterLabel = 'All Stock Alerts',
    reportTitle = 'LOW STOCK & OUT OF STOCK REPORT',
    canViewCost,
  } = params;
  const totalCurrent = rows.reduce((sum, r) => sum + (Number(r.currentStock) || 0), 0);
  const totalShortage = rows.reduce((sum, r) => sum + (Number(r.shortageQty) || 0), 0);
  const totalValue = canViewCost
    ? rows.reduce((sum, r) => sum + (Number(r.totalStockValue) || 0), 0)
    : null;
  const outCount = rows.filter((r) => r.stockStatus === 'out_of_stock').length;
  const lowCount = rows.filter((r) => r.stockStatus === 'low_stock').length;
  const runningLowCount = rows.filter((r) => r.stockStatus === 'running_low').length;

  const rowHtml =
    rows.length === 0
      ? `<tr><td colspan="12" class="text-center" style="padding:18px;color:#64748b;">No matching stock alert products found.</td></tr>`
      : rows
          .map(
            (r, idx) => `
          <tr>
            <td class="text-center num">${idx + 1}</td>
            <td><strong>${escapeHtml(r.productName)}</strong><div style="font-size:9.5px;color:#64748b;">${escapeHtml(r.category)}${r.sku ? ` · SKU: ${escapeHtml(r.sku)}` : ''}</div></td>
            <td class="num">${escapeHtml(r.barcode || '-')}</td>
            <td class="text-right num">${Number(r.currentStock || 0)} ${escapeHtml(r.unit || '')}</td>
            <td class="text-right num">${r.minStockLevel === null ? 'Not Set' : r.minStockLevel}</td>
            <td class="text-right num">${Number(r.shortageQty || 0)}</td>
            <td class="text-right num">${canViewCost && r.purchasePrice !== null ? formatRs(r.purchasePrice) : 'Restricted'}</td>
            <td class="text-right num">${formatRs(r.salePrice || 0)}</td>
            <td class="text-right num">${canViewCost && r.totalStockValue !== null ? formatRs(r.totalStockValue) : 'Restricted'}</td>
            <td>${escapeHtml(r.supplierName || '-')}</td>
            <td class="num">${escapeHtml(r.lastPurchaseDate || '-')}</td>
            <td><span style="display:inline-block;padding:2px 6px;border-radius:4px;font-size:9.5px;font-weight:700;${getAlertPrintBadgeStyle(r.stockStatus)}">${escapeHtml(r.stockStatusLabel)}</span></td>
          </tr>`
          )
          .join('');

  const body = `
    ${buildAlertStoreHeaderHtml(
      branding,
      reportTitle,
      `Filter: ${filterLabel} · Printed ${new Date().toLocaleString('en-PK')}`
    )}
    <div class="meta-grid">
      <div><div class="meta-label">Total Products</div><div class="meta-value num">${rows.length}</div></div>
      <div><div class="meta-label">Out / Low / Running Low</div><div class="meta-value num">${outCount} / ${lowCount} / ${runningLowCount}</div></div>
      <div><div class="meta-label">Current Stock / Shortage</div><div class="meta-value num">${Math.round(totalCurrent * 1000) / 1000} / ${Math.round(totalShortage * 1000) / 1000}</div></div>
      <div><div class="meta-label">Stock Value (Cost)</div><div class="meta-value num">${totalValue !== null ? formatRs(totalValue) : 'Restricted'}</div></div>
    </div>
    <table>
      <thead>
        <tr>
          <th class="text-center">#</th>
          <th>Product</th>
          <th>Barcode</th>
          <th class="text-right">Stock</th>
          <th class="text-right">Min Alert</th>
          <th class="text-right">Shortage</th>
          <th class="text-right">Cost</th>
          <th class="text-right">Sale Price</th>
          <th class="text-right">Stock Value</th>
          <th>Supplier</th>
          <th>Last Purchase</th>
          <th>Status</th>
        </tr>
      </thead>
      <tbody>${rowHtml}</tbody>
      <tfoot>
        <tr>
          <td colspan="3">TOTAL (${rows.length} items)</td>
          <td class="text-right num">${Math.round(totalCurrent * 1000) / 1000}</td>
          <td></td>
          <td class="text-right num">${Math.round(totalShortage * 1000) / 1000}</td>
          <td colspan="2"></td>
          <td class="text-right num">${totalValue !== null ? formatRs(totalValue) : 'Restricted'}</td>
          <td colspan="3"></td>
        </tr>
      </tfoot>
    </table>
    <div class="footer-note">WAQAS POS SOFTWARE · Read-only stock threshold report.</div>
  `;

  return printHtmlDocument(
    buildPrintableHtmlDocument(body, {
      paperSize: 'a4',
      orientation: 'landscape',
      title: `${reportTitle}`,
    })
  );
}

export async function printCompleteInventoryAlertReport(params: {
  rows: CombinedInventoryAlertRow[];
  branding?: StoreBranding;
  asOfDate: string;
  filterLabel?: string;
  canViewCost: boolean;
}): Promise<PrintExecutionResult> {
  const { rows, branding, asOfDate, filterLabel = 'All Inventory Alerts', canViewCost } = params;
  const dualCount = rows.filter((r) => r.hasDualAlert).length;
  const expiredCount = rows.filter((r) => r.expiryStatus === 'expired').length;
  const outCount = rows.filter((r) => r.stockStatus === 'out_of_stock').length;
  const totalValue = canViewCost
    ? rows.reduce((sum, r) => sum + (Number(r.totalStockValue) || 0), 0)
    : null;

  const rowHtml =
    rows.length === 0
      ? `<tr><td colspan="13" class="text-center" style="padding:18px;color:#64748b;">No matching inventory alerts found.</td></tr>`
      : rows
          .map(
            (r, idx) => `
          <tr>
            <td class="text-center num">${idx + 1}</td>
            <td><strong>${escapeHtml(r.productName)}</strong><div style="font-size:9.5px;color:#64748b;">${escapeHtml(r.category)}${r.barcode ? ` · ${escapeHtml(r.barcode)}` : ''}</div></td>
            <td class="num">${escapeHtml(r.batchNumber || '-')}</td>
            <td class="text-right num">${r.batchQty !== null ? r.batchQty : '-'}</td>
            <td class="text-right num">${Number(r.currentStock || 0)} ${escapeHtml(r.unit || '')}</td>
            <td class="text-right num">${r.minStockLevel === null ? 'Not Set' : r.minStockLevel}</td>
            <td class="num">${escapeHtml(r.expiryDate || 'Not Entered')}</td>
            <td class="text-right num">${r.daysRemaining === null ? '-' : r.daysRemaining}</td>
            <td class="text-right num">${canViewCost && r.purchasePrice !== null ? formatRs(r.purchasePrice) : 'Restricted'}</td>
            <td class="text-right num">${canViewCost && r.totalStockValue !== null ? formatRs(r.totalStockValue) : 'Restricted'}</td>
            <td>${escapeHtml(r.supplierName || '-')}</td>
            <td><span style="display:inline-block;padding:2px 6px;border-radius:4px;font-size:9px;font-weight:700;${getAlertPrintBadgeStyle(r.expiryStatus)}">${escapeHtml(r.expiryStatusLabel)}</span></td>
            <td><span style="display:inline-block;padding:2px 6px;border-radius:4px;font-size:9px;font-weight:700;${getAlertPrintBadgeStyle(r.stockStatus)}">${escapeHtml(r.stockStatusLabel)}</span>${r.hasDualAlert ? '<div style="font-size:8.5px;font-weight:800;color:#7c2d12;margin-top:2px;">DUAL ALERT</div>' : ''}</td>
          </tr>`
          )
          .join('');

  const body = `
    ${buildAlertStoreHeaderHtml(
      branding,
      'COMPLETE INVENTORY ALERT REPORT',
      `Filter: ${filterLabel} · As of ${asOfDate} · Printed ${new Date().toLocaleString('en-PK')}`
    )}
    <div class="meta-grid">
      <div><div class="meta-label">Total Alert Rows</div><div class="meta-value num">${rows.length}</div></div>
      <div><div class="meta-label">Dual Alert Items</div><div class="meta-value num">${dualCount}</div></div>
      <div><div class="meta-label">Expired / Out of Stock</div><div class="meta-value num">${expiredCount} / ${outCount}</div></div>
      <div><div class="meta-label">Affected Value</div><div class="meta-value num">${totalValue !== null ? formatRs(totalValue) : 'Restricted'}</div></div>
    </div>
    <table>
      <thead>
        <tr>
          <th class="text-center">#</th>
          <th>Product</th>
          <th>Batch #</th>
          <th class="text-right">Batch Qty</th>
          <th class="text-right">Total Stock</th>
          <th class="text-right">Min Alert</th>
          <th>Expiry Date</th>
          <th class="text-right">Days Left</th>
          <th class="text-right">Cost</th>
          <th class="text-right">Value</th>
          <th>Supplier</th>
          <th>Expiry Alert</th>
          <th>Stock Alert</th>
        </tr>
      </thead>
      <tbody>${rowHtml}</tbody>
      <tfoot>
        <tr>
          <td colspan="9">TOTAL (${rows.length} alert entries)</td>
          <td class="text-right num">${totalValue !== null ? formatRs(totalValue) : 'Restricted'}</td>
          <td colspan="3"></td>
        </tr>
      </tfoot>
    </table>
    <div class="footer-note">WAQAS POS SOFTWARE · Unified Expiry & Low Stock audit report.</div>
  `;

  return printHtmlDocument(
    buildPrintableHtmlDocument(body, {
      paperSize: 'a4',
      orientation: 'landscape',
      title: `Complete Inventory Alert Report (${asOfDate})`,
    })
  );
}

// ============================================================================
// 11. DETAILS DAILY HISAB REGISTER (A4 REGISTER PRINT)
// ============================================================================
export async function printDetailsDailyHisabReport(
  computed: ComputedDetailsDailyHisabDayResult,
  branding?: StoreBranding
): Promise<PrintExecutionResult> {
  const {
    hisab,
    saleDetailItems,
    purchaseItems,
    qarzItems,
    karazReceiveItems,
    bankCashReceivedItems,
    easypaisaCashReceivedItems,
    expenseItems,
    kitchenItems,
    extraItems,
    accountsSummary,
    accountOrder,
    allDaysCredit,
  } = computed;
  const storeTitle = escapeHtml(branding?.storeName || 'WAQAS MART');
  const subtitle = escapeHtml(branding?.subtitle || 'Better Shop Better Business');
  const easypaisaLabel = accountsSummary['easypaisa']?.account.name || 'Mobile Wallet';
  const bankLabel = accountsSummary['bank']?.account.name || 'Bank';

  const hisabRows: Array<[number, string, number, string?]> = [
    [1, 'Opening Cash', hisab.openingCash, hisab.isOpeningCashManual ? 'Manual Override' : 'From Previous Day P Cash'],
    [2, 'Today Sale (+)', hisab.todaySale, `Cash: ${hisab.cashSale.toLocaleString()} | Credit: ${hisab.creditSale.toLocaleString()}`],
    [3, 'Credit Recovery (+)', hisab.creditReceive, 'Cash Recoveries added to Cash'],
    [4, 'Bank Received (+)', hisab.bankRecovery, `Withdrawn from ${bankLabel} -> Cash (− ${bankLabel} Bal: Rs. ${hisab.bankBalance.toLocaleString()})`],
    [5, 'Easypaisa Received (+)', hisab.easypaisaReceived, `Withdrawn from ${easypaisaLabel} -> Cash (− ${easypaisaLabel} Bal: Rs. ${hisab.easypaisaBalance.toLocaleString()})`],
    [6, 'Total Cash (=)', hisab.totalCash, 'Opening Cash + Today Sale + Credit Recovery + Bank Received + Easypaisa Received'],
    [7, 'Purchase (−)', hisab.cashPurchase, hisab.purchaseTotal !== hisab.cashPurchase ? `All Bills: ${hisab.purchaseTotal.toLocaleString()}` : undefined],
    [8, 'Credit / Udhaar (−)', hisab.creditTodayTotal, 'Today Qarz Total'],
    [9, 'Easypaisa Paid (−)', hisab.easypaisaPaid, `${easypaisaLabel} · Bal: Rs. ${hisab.easypaisaBalance.toLocaleString()}`],
    [10, 'Bank Paid (−)', hisab.bankPaid, `${bankLabel} · Bal: Rs. ${hisab.bankBalance.toLocaleString()}`],
    [11, 'Expenses (−)', hisab.cashExpenses, hisab.accountExpenses > 0 ? `Total incl. Accts: ${hisab.expensesTotal.toLocaleString()}` : undefined],
    [12, 'Kitchen (−)', hisab.kitchen],
    [13, 'Re Cash (=)', hisab.reCash, `Total Cash − Pur − Credit − Easypaisa Paid − Bank Paid − Exp − Kitchen`],
    [14, 'P Cash', hisab.pCash, hisab.hasPCashEntered ? 'Carried Forward to Next Day Opening Cash' : 'Not Entered Yet'],
    [15, 'Extra (=)', hisab.extra, hisab.hasPCashEntered ? 'P Cash − Re Cash' : 'Pending P Cash'],
  ];

  const accountSectionsHtml = accountOrder
    .map((id) => accountsSummary[id])
    .filter(Boolean)
    .map((acct) => {
      const borderColor =
        acct.account.kind === 'easypaisa'
          ? '#0d9488'
          : acct.account.kind === 'bank'
          ? '#1e3a8a'
          : '#475569';
      const sectionPrefix = acct.account.kind === 'easypaisa' ? '6. ' : acct.account.kind === 'bank' ? '7. ' : '';
      const rowsHtml =
        acct.rows.length > 0
          ? acct.rows
              .map(
                (r) => `
              <tr>
                <td>${escapeHtml(r.details)}</td>
                <td class="text-right num">${r.received > 0 ? r.received.toLocaleString() : '-'}</td>
                <td class="text-right num">${r.paid > 0 ? r.paid.toLocaleString() : '-'}</td>
              </tr>`
              )
              .join('')
          : `<tr><td colspan="3" style="text-align:center;color:#64748b;">No entries for this date</td></tr>`;

      return `
        <div style="border:2px solid ${borderColor};border-radius:8px;overflow:hidden;margin-bottom:10px;break-inside:avoid;">
          <div style="background:${borderColor};color:#fff;padding:6px 10px;font-weight:800;display:flex;justify-content:space-between;font-size:11px;">
            <span>${sectionPrefix}${escapeHtml(acct.account.name)} Details</span>
            <span>Open: Rs. ${acct.openingBalance.toLocaleString()} | Rec: ${acct.operatingReceived.toLocaleString()} | Paid: ${acct.operatingPaid.toLocaleString()} | Tr In: ${acct.transferIn.toLocaleString()} | Tr Out: ${acct.transferOut.toLocaleString()} | Bal: Rs. ${acct.currentBalance.toLocaleString()}</span>
          </div>
          <table style="margin:0;">
            <thead>
              <tr>
                <th>Transaction Details</th>
                <th class="text-right">Received (+)</th>
                <th class="text-right">Paid (−)</th>
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
            <tfoot>
              <tr>
                <td>Daily Total (Net: ${acct.dailyNet.toLocaleString()})</td>
                <td class="text-right num">${acct.totalReceived.toLocaleString()}</td>
                <td class="text-right num">${acct.totalPaid.toLocaleString()}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      `;
    })
    .join('');

  const recoveryDetailHtml = `
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:10px;">
      <div style="border:2px solid #1d4ed8;border-radius:8px;overflow:hidden;break-inside:avoid;">
        <div style="background:#1d4ed8;color:#fff;padding:6px 10px;font-weight:800;font-size:11px;display:flex;justify-content:space-between;">
          <span>Bank Received (+) Details (${escapeHtml(bankLabel)} → Cash)</span>
          <span>Rs. ${hisab.bankRecovery.toLocaleString()}</span>
        </div>
        <table style="margin:0;">
          <tbody>
            ${
              bankCashReceivedItems.length > 0
                ? bankCashReceivedItems.map((it) => `<tr><td>${escapeHtml(it.details)} <span style="font-size:9px;color:#475569;">(${escapeHtml(it.formattedDate)} · ${escapeHtml(it.formattedTime)})</span></td><td class="text-right num">${it.amount.toLocaleString()}</td></tr>`).join('')
                : `<tr><td colspan="2" style="text-align:center;color:#64748b;">No bank withdrawal to cash</td></tr>`
            }
          </tbody>
        </table>
      </div>
      <div style="border:2px solid #0d9488;border-radius:8px;overflow:hidden;break-inside:avoid;">
        <div style="background:#0d9488;color:#fff;padding:6px 10px;font-weight:800;font-size:11px;display:flex;justify-content:space-between;">
          <span>Easypaisa Received (+) Details (${escapeHtml(easypaisaLabel)} → Cash)</span>
          <span>Rs. ${hisab.easypaisaReceived.toLocaleString()}</span>
        </div>
        <table style="margin:0;">
          <tbody>
            ${
              easypaisaCashReceivedItems.length > 0
                ? easypaisaCashReceivedItems.map((it) => `<tr><td>${escapeHtml(it.details)} <span style="font-size:9px;color:#475569;">(${escapeHtml(it.formattedDate)} · ${escapeHtml(it.formattedTime)})</span></td><td class="text-right num">${it.amount.toLocaleString()}</td></tr>`).join('')
                : `<tr><td colspan="2" style="text-align:center;color:#64748b;">No wallet withdrawal to cash</td></tr>`
            }
          </tbody>
        </table>
      </div>
    </div>
  `;

  const body = `
    <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:3px solid #0f172a;padding-bottom:8px;margin-bottom:12px;">
      <div>
        <div style="font-size:20px;font-weight:900;color:#0f172a;">${storeTitle} — <span style="color:#047857;">${subtitle}</span></div>
        <div style="font-size:11px;color:#475569;font-weight:700;">DETAILS DAILY HISAB REGISTER</div>
      </div>
      <div style="text-align:right;font-size:12px;font-weight:800;color:#0f172a;">
        <div>Date: ${escapeHtml(computed.formattedDate)} (${escapeHtml(computed.dateIso)})</div>
        <div>Day: ${escapeHtml(computed.dayName)}</div>
      </div>
    </div>

    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:10px;">
      <div style="border:2px solid #b45309;border-radius:8px;overflow:hidden;break-inside:avoid;">
        <div style="background:#11141b;color:#fcd34d;padding:6px 10px;font-weight:800;font-size:12px;">Daily Hisab (1–15)</div>
        <table style="margin:0;">
          <tbody>
            ${hisabRows
              .map(
                ([num, label, val, sub]) => `
              <tr>
                <td style="width:28px;font-weight:800;">${num}.</td>
                <td><strong>${escapeHtml(label)}</strong>${sub ? `<div style="font-size:9px;color:#475569;">${escapeHtml(sub)}</div>` : ''}</td>
                <td class="text-right num"><strong>${val.toLocaleString()}</strong></td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>

      <div style="border:2px solid #2563eb;border-radius:8px;overflow:hidden;break-inside:avoid;">
        <div style="background:#2563eb;color:#fff;padding:6px 10px;font-weight:800;font-size:12px;display:flex;justify-content:space-between;">
          <span>2. Purchase Details</span>
          <span>Total: Rs. ${hisab.purchaseTotal.toLocaleString()}</span>
        </div>
        <table style="margin:0;">
          <thead>
            <tr><th>Supplier Name</th><th>Method</th><th class="text-right">Amount</th></tr>
          </thead>
          <tbody>
            ${
              purchaseItems.length > 0
                ? purchaseItems
                    .map(
                      (p) => `<tr><td>${escapeHtml(p.supplierName)}</td><td style="font-size:9px;">${escapeHtml(p.paymentLabel)}</td><td class="text-right num">${p.amount.toLocaleString()}</td></tr>`
                    )
                    .join('')
                : `<tr><td colspan="3" style="text-align:center;color:#64748b;">No purchases for this date</td></tr>`
            }
          </tbody>
        </table>
      </div>
    </div>

    <div style="border:2px solid #047857;border-radius:8px;overflow:hidden;margin-bottom:10px;break-inside:avoid;">
      <div style="background:#047857;color:#fff;padding:6px 10px;font-weight:800;font-size:12px;display:flex;justify-content:space-between;">
        <span>1. Daily Sale Details (${saleDetailItems.length} Invoices)</span>
        <span>Auto Total: Rs. ${hisab.todaySaleAuto.toLocaleString()}</span>
      </div>
      <table style="margin:0;">
        <thead>
          <tr><th>Invoice #</th><th>Customer</th><th>Items</th><th>Method</th><th class="text-right">Amount</th></tr>
        </thead>
        <tbody>
          ${
            saleDetailItems.length > 0
              ? saleDetailItems
                  .map(
                    (s) => `<tr><td>#${escapeHtml(s.invoiceNumber)}</td><td>${escapeHtml(s.customerName)}</td><td style="font-size:9px;">${escapeHtml(s.description)}</td><td style="font-size:9px;">${escapeHtml(s.paymentLabel)}</td><td class="text-right num">${s.amount.toLocaleString()}</td></tr>`
                  )
                  .join('')
              : `<tr><td colspan="5" style="text-align:center;color:#64748b;">No completed sales for this date</td></tr>`
          }
        </tbody>
      </table>
    </div>

    <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px;margin-bottom:10px;">
      <div style="border:2px solid #ca8a04;border-radius:8px;overflow:hidden;break-inside:avoid;">
        <div style="background:#eab308;color:#0f172a;padding:6px 10px;font-weight:800;font-size:12px;display:flex;justify-content:space-between;">
          <span>3. Qarz / Credit Details</span>
          <span>Rs. ${hisab.creditTodayTotal.toLocaleString()}</span>
        </div>
        <table style="margin:0;">
          <tbody>
            ${
              qarzItems.length > 0
                ? qarzItems
                    .map(
                      (q) => `<tr><td>${escapeHtml(q.customerName)}</td><td class="text-right num">${q.amount.toLocaleString()}</td></tr>`
                    )
                    .join('')
                : `<tr><td colspan="2" style="text-align:center;color:#64748b;">No credit given</td></tr>`
            }
          </tbody>
        </table>
      </div>

      <div style="border:2px solid #7e22ce;border-radius:8px;overflow:hidden;break-inside:avoid;">
        <div style="background:#7e22ce;color:#fff;padding:6px 10px;font-weight:800;font-size:12px;display:flex;justify-content:space-between;">
          <span>4. Karaz Receive Details</span>
          <span>Rs. ${hisab.creditReceive.toLocaleString()}</span>
        </div>
        <table style="margin:0;">
          <tbody>
            ${
              karazReceiveItems.length > 0
                ? karazReceiveItems
                    .map(
                      (k) => `<tr><td>${escapeHtml(k.customerName)} <span style="font-size:9px;color:#475569;">(${escapeHtml(k.receiveToAccountId)})</span></td><td class="text-right num">${k.amount.toLocaleString()}</td></tr>`
                    )
                    .join('')
                : `<tr><td colspan="2" style="text-align:center;color:#64748b;">No recovery</td></tr>`
            }
          </tbody>
        </table>
      </div>

      <div style="border:2px solid #15803d;border-radius:8px;overflow:hidden;break-inside:avoid;">
        <div style="background:#16a34a;color:#fff;padding:6px 10px;font-weight:800;font-size:12px;display:flex;justify-content:space-between;">
          <span>5. Expenses Details</span>
          <span>Rs. ${hisab.expensesTotal.toLocaleString()}</span>
        </div>
        <table style="margin:0;">
          <tbody>
            ${
              expenseItems.length > 0
                ? expenseItems
                    .map(
                      (ex) => `<tr><td>${escapeHtml(ex.name)} <span style="font-size:9px;color:#475569;">(${escapeHtml(ex.paidFromAccountId)})</span></td><td class="text-right num">${ex.amount.toLocaleString()}</td></tr>`
                    )
                    .join('')
                : `<tr><td colspan="2" style="text-align:center;color:#64748b;">No expenses</td></tr>`
            }
          </tbody>
        </table>
      </div>
    </div>

    ${recoveryDetailHtml}

    ${accountSectionsHtml}

    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:10px;">
      <div style="border:2px solid #ea580c;border-radius:8px;overflow:hidden;break-inside:avoid;">
        <div style="background:#ea580c;color:#fff;padding:6px 10px;font-weight:800;font-size:12px;display:flex;justify-content:space-between;">
          <span>8. Kitchen Details</span>
          <span>Total: Rs. ${hisab.kitchen.toLocaleString()}</span>
        </div>
        <table style="margin:0;">
          <tbody>
            ${
              kitchenItems.length > 0
                ? kitchenItems
                    .map(
                      (ki) => `<tr><td>${escapeHtml(ki.details)}</td><td class="text-right num">${ki.amount.toLocaleString()}</td></tr>`
                    )
                    .join('')
                : `<tr><td colspan="2" style="text-align:center;color:#64748b;">No kitchen entries</td></tr>`
            }
          </tbody>
        </table>
      </div>

      <div style="border:2px solid #4338ca;border-radius:8px;overflow:hidden;break-inside:avoid;">
        <div style="background:#4338ca;color:#fff;padding:6px 10px;font-weight:800;font-size:12px;display:flex;justify-content:space-between;">
          <span>9. Extra Details (P Cash − Re Cash)</span>
          <span>Rs. ${hisab.extra.toLocaleString()}</span>
        </div>
        <table style="margin:0;">
          <tbody>
            <tr>
              <td>P Cash (${hisab.pCash.toLocaleString()}) − Re Cash (${hisab.reCash.toLocaleString()})</td>
              <td class="text-right num"><strong>${hisab.extra.toLocaleString()}</strong></td>
            </tr>
            ${
              extraItems.length > 0
                ? extraItems
                    .map(
                      (ex) => `<tr><td>${escapeHtml(ex.details)}</td><td class="text-right num">${ex.amount !== undefined ? ex.amount.toLocaleString() : '-'}</td></tr>`
                    )
                    .join('')
                : ''
            }
          </tbody>
        </table>
      </div>
    </div>

    <div style="border:2px solid #0f172a;background:#f8fafc;border-radius:8px;padding:10px;display:flex;justify-content:space-between;align-items:center;font-size:12px;font-weight:800;break-inside:avoid;">
      <span>REMAINING ALL DAYS CREDIT (Credit Given: Rs. ${allDaysCredit.totalCreditGivenAllDays.toLocaleString()} − Recovered: Rs. ${allDaysCredit.totalCreditRecoveredAllDays.toLocaleString()})</span>
      <span style="font-size:16px;color:#b91c1c;">Rs. ${allDaysCredit.remainingAllDaysCredit.toLocaleString()}</span>
    </div>
    <div class="footer-note">WAQAS POS SOFTWARE · Printed ${new Date().toLocaleString('en-PK')}</div>
  `;

  return printHtmlDocument(
    buildPrintableHtmlDocument(body, {
      paperSize: 'a4',
      orientation: 'portrait',
      title: `Details Daily Hisab - ${computed.dateIso}`,
    })
  );
}



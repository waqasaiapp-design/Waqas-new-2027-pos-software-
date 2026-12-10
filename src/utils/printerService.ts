import {
  BillBorderStyle,
  BillDocumentTypeKey,
  BillLanguageMode,
  BillSpacingSize,
  BillTableColumnConfig,
  BillTotalRowConfig,
  CombinedInventoryAlertRow,
  Customer,
  CustomerLedgerEntry,
  DailyHisabRow,
  DEFAULT_BILL_DOCUMENT_TITLES,
  DEFAULT_BILL_TABLE_COLUMNS,
  DEFAULT_BILL_TOTAL_ROWS,
  DEFAULT_PRINTER_SETTINGS,
  DEFAULT_PROTECTED_SOFTWARE_OWNER,
  DEFAULT_RECEIPT_SETTINGS,
  ExpenseEntry,
  ExpiryAlertRow,
  LowStockAlertRow,
  PrinterConnectionType,
  PrinterPaperSize,
  PrinterSettings,
  Product,
  ProtectedSoftwareOwnerBranding,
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
import { sanitizeBillPrintSettings } from './receiptSettingsSanitizer';

const PRINTER_SETTINGS_KEY = 'waqas_mart_printer_settings_v1';
const SOFTWARE_OWNER_CACHE_KEY = 'waqas_pos_software_owner_profile_v1';
const MART_RECEIPT_CACHE_PREFIX = 'waqas_mart_receipt_settings_v6';
const DUPLICATE_PRINT_COOLDOWN_MS = 2500;

let inMemorySoftwareOwnerProfile: ProtectedSoftwareOwnerBranding | null = null;

export function getCachedSoftwareOwnerProfile(): ProtectedSoftwareOwnerBranding {
  if (inMemorySoftwareOwnerProfile) {
    return inMemorySoftwareOwnerProfile;
  }
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(SOFTWARE_OWNER_CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          const normalized: ProtectedSoftwareOwnerBranding = {
            ...DEFAULT_PROTECTED_SOFTWARE_OWNER,
            ...parsed,
            urduPromoLines:
              Array.isArray(parsed.urduPromoLines) && parsed.urduPromoLines.length > 0
                ? parsed.urduPromoLines
                : DEFAULT_PROTECTED_SOFTWARE_OWNER.urduPromoLines,
            isPermanentlyLocked: true,
          };
          inMemorySoftwareOwnerProfile = normalized;
          return normalized;
        }
      }
    }
  } catch {}
  return { ...DEFAULT_PROTECTED_SOFTWARE_OWNER };
}

export function setCachedSoftwareOwnerProfile(
  profile?: Partial<ProtectedSoftwareOwnerBranding> | null
): ProtectedSoftwareOwnerBranding {
  const src = profile && typeof profile === 'object' ? profile : {};
  const normalized: ProtectedSoftwareOwnerBranding = {
    softwareName: String(src.softwareName || DEFAULT_PROTECTED_SOFTWARE_OWNER.softwareName).trim(),
    ownerName: String(src.ownerName || DEFAULT_PROTECTED_SOFTWARE_OWNER.ownerName).trim(),
    whatsappNumber: String(src.whatsappNumber || DEFAULT_PROTECTED_SOFTWARE_OWNER.whatsappNumber).trim(),
    mobileNumber: String(src.mobileNumber || DEFAULT_PROTECTED_SOFTWARE_OWNER.mobileNumber).trim(),
    highlightBadge: String(src.highlightBadge || DEFAULT_PROTECTED_SOFTWARE_OWNER.highlightBadge).trim(),
    urduTagline: String(src.urduTagline || DEFAULT_PROTECTED_SOFTWARE_OWNER.urduTagline).trim(),
    urduPromoLines:
      Array.isArray(src.urduPromoLines) && src.urduPromoLines.length > 0
        ? src.urduPromoLines.map((l) => String(l || '').trim()).filter(Boolean)
        : [...DEFAULT_PROTECTED_SOFTWARE_OWNER.urduPromoLines],
    martSubtitleDefault: String(
      src.martSubtitleDefault || DEFAULT_PROTECTED_SOFTWARE_OWNER.martSubtitleDefault
    ).trim(),
    footerThankYouUrdu: String(
      src.footerThankYouUrdu || DEFAULT_PROTECTED_SOFTWARE_OWNER.footerThankYouUrdu
    ).trim(),
    footerSloganUrdu: String(
      src.footerSloganUrdu || DEFAULT_PROTECTED_SOFTWARE_OWNER.footerSloganUrdu
    ).trim(),
    isPermanentlyLocked: true,
    updatedAt: src.updatedAt,
    updatedBy: src.updatedBy,
  };
  inMemorySoftwareOwnerProfile = normalized;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(SOFTWARE_OWNER_CACHE_KEY, JSON.stringify(normalized));
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('waqas_software_owner_updated', { detail: normalized }));
    }
  } catch {}
  return normalized;
}

let inMemoryMartReceiptSettings: ReceiptSettings | null = null;
let inMemoryMartReceiptShopId = '';

export function getSanitizedReceiptSettings(
  input?: Partial<ReceiptSettings> | null
): ReceiptSettings {
  return sanitizeBillPrintSettings(input);
}

export function setCachedMartReceiptSettings(
  settings?: Partial<ReceiptSettings> | null,
  shopId?: string
): ReceiptSettings {
  const sanitized = sanitizeBillPrintSettings(settings);
  inMemoryMartReceiptSettings = sanitized;
  if (typeof shopId === 'string') {
    inMemoryMartReceiptShopId = shopId;
  }
  try {
    if (typeof localStorage !== 'undefined') {
      const scopedKey = shopId ? `${MART_RECEIPT_CACHE_PREFIX}__${shopId}` : MART_RECEIPT_CACHE_PREFIX;
      localStorage.setItem(scopedKey, JSON.stringify(sanitized));
    }
  } catch {}
  return sanitized;
}

export function getCachedMartReceiptSettings(shopId?: string): ReceiptSettings {
  if (inMemoryMartReceiptSettings && (!shopId || !inMemoryMartReceiptShopId || inMemoryMartReceiptShopId === shopId)) {
    return inMemoryMartReceiptSettings;
  }
  try {
    if (typeof localStorage !== 'undefined') {
      const activeShop = shopId || localStorage.getItem('waqas_pos_active_shop_id') || '';
      const scopedKey = activeShop ? `${MART_RECEIPT_CACHE_PREFIX}__${activeShop}` : MART_RECEIPT_CACHE_PREFIX;
      const raw = localStorage.getItem(scopedKey) || localStorage.getItem(MART_RECEIPT_CACHE_PREFIX);
      if (raw) {
        const sanitized = sanitizeBillPrintSettings(JSON.parse(raw));
        inMemoryMartReceiptSettings = sanitized;
        inMemoryMartReceiptShopId = activeShop;
        return sanitized;
      }
    }
  } catch {}
  return sanitizeBillPrintSettings(DEFAULT_RECEIPT_SETTINGS);
}

export function clearCachedMartReceiptSettings(): void {
  inMemoryMartReceiptSettings = null;
  inMemoryMartReceiptShopId = '';
}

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
  receiptSettings?: ReceiptSettings | null;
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
export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isDarkHexColor(hex?: string): boolean {
  if (!hex || typeof hex !== 'string') return false;
  let clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    clean = clean.split('').map((c) => c + c).join('');
  }
  if (clean.length !== 6) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return false;
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance < 0.45;
}

function getBorderCssValue(style: BillBorderStyle | undefined, isBlackTheme: boolean): string {
  const goldOrBlack = isBlackTheme ? '#000000' : '#b45309';
  switch (style) {
    case 'none':
      return 'none';
    case 'dashed':
      return '1.5px dashed #000000';
    case 'double':
      return '4px double #000000';
    case 'gold':
      return `2px solid ${goldOrBlack}`;
    case 'solid':
    default:
      return '2px solid #000000';
  }
}

function getSpacingPadValue(spacing: BillSpacingSize | undefined, paperSize: PrinterPaperSize): string {
  const is58 = paperSize === '58mm';
  if (spacing === 'compact') return is58 ? '3px 2px' : '4px 6px';
  if (spacing === 'spacious') return is58 ? '7px 4px' : '12px 12px';
  return is58 ? '4px 3px' : '7px 8px';
}

function resolveEffectiveSettings(receiptSettings?: ReceiptSettings | null): ReceiptSettings {
  return receiptSettings ? getSanitizedReceiptSettings(receiptSettings) : getCachedMartReceiptSettings();
}

function resolveSavedMartMeta(
  branding?: StoreBranding,
  receiptSettings?: ReceiptSettings | null
): {
  martName: string;
  martUrduName: string;
  martOwnerName: string;
  martTagline: string;
  martPhone: string;
  martWhatsapp: string;
  martAddress: string;
  martEmail: string;
  martNtn: string;
  martAdditionalInfo: string;
  cleanRs: ReceiptSettings;
} {
  const soft = getCachedSoftwareOwnerProfile();
  const cleanRs = resolveEffectiveSettings(receiptSettings);
  let storedMartOwner: any = null;
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem('waqas_mart_owner_profile_v2');
      if (raw) storedMartOwner = JSON.parse(raw);
    }
  } catch {}

  const martName =
    cleanRs.storeName?.trim() ||
    branding?.storeName?.trim() ||
    storedMartOwner?.martName?.trim() ||
    'WAQAS MART';

  const martUrduName = cleanRs.storeUrduName?.trim() || '';
  const martOwnerName = cleanRs.ownerName?.trim() || storedMartOwner?.ownerName?.trim() || '';

  const rawTagline = cleanRs.tagline?.trim() || branding?.subtitle?.trim() || '';
  const martTagline =
    !rawTagline || rawTagline === 'Quality Products • Better Life'
      ? soft.martSubtitleDefault || 'Better Shop Better Business'
      : rawTagline;

  const extraBranding = branding as (StoreBranding & { phone?: string; address?: string }) | undefined;
  const martPhone =
    cleanRs.phone?.trim() ||
    extraBranding?.phone?.trim() ||
    storedMartOwner?.mobileNumber?.trim() ||
    '';
  const martWhatsapp =
    cleanRs.whatsappNumber?.trim() ||
    storedMartOwner?.whatsappNumber?.trim() ||
    '';

  const martAddress =
    cleanRs.address?.trim() ||
    extraBranding?.address?.trim() ||
    storedMartOwner?.address?.trim() ||
    '';

  const martEmail = cleanRs.email?.trim() || '';
  const martNtn = cleanRs.ntnNumber?.trim() || '';
  const martAdditionalInfo = cleanRs.additionalBusinessInfo?.trim() || cleanRs.website?.trim() || '';

  return {
    martName,
    martUrduName,
    martOwnerName,
    martTagline,
    martPhone,
    martWhatsapp,
    martAddress,
    martEmail,
    martNtn,
    martAdditionalInfo,
    cleanRs,
  };
}

export function buildPermanentSoftwareOwnerHeaderHtml(
  paperSize: PrinterPaperSize = 'a4',
  options?: { compactPromo?: boolean; profileOverride?: ProtectedSoftwareOwnerBranding }
): string {
  const soft = options?.profileOverride || getCachedSoftwareOwnerProfile();
  const is58 = paperSize === '58mm';
  const is80 = paperSize === '80mm';
  const isThermal = is58 || is80;
  const compact = Boolean(options?.compactPromo);

  const promoLinesHtml = soft.urduPromoLines
    .map(
      (line, idx) =>
        `<div class="urdu-promo-line ${idx === 1 ? 'urdu-promo-brand' : ''}">${escapeHtml(line)}</div>`
    )
    .join('');

  return `
    <div class="software-owner-top">
      <div class="software-owner-title">${escapeHtml(soft.softwareName)}</div>
      <div class="software-owner-meta">
        <span><strong>Software Owner:</strong> ${escapeHtml(soft.ownerName)}</span>
      </div>
      <div class="software-owner-contacts ${isThermal ? 'contacts-stack' : 'contacts-inline'}">
        <span><strong>WhatsApp:</strong> ${escapeHtml(soft.whatsappNumber)}</span>
        ${!is58 ? `<span class="gold-sep">•</span>` : ''}
        <span><strong>Contact Number:</strong> ${escapeHtml(soft.mobileNumber)}</span>
      </div>
      <div class="best-pos-wrap">
        <span class="best-pos-badge">${escapeHtml(soft.highlightBadge)}</span>
      </div>
      <div class="font-urdu software-urdu-tagline" dir="rtl" lang="ur">
        "${escapeHtml(soft.urduTagline)}"
      </div>
      ${
        compact
          ? ''
          : `<div class="urdu-promo-box" dir="rtl" lang="ur">
              ${promoLinesHtml}
              <div class="urdu-promo-contact" dir="ltr">
                <strong>WhatsApp:</strong> ${escapeHtml(soft.whatsappNumber)} &nbsp;|&nbsp; <strong>Contact:</strong> ${escapeHtml(soft.mobileNumber)}
              </div>
            </div>`
      }
    </div>
  `;
}

export function buildMartIdentitySubheaderHtml(
  branding?: StoreBranding,
  docBadge: string = 'OFFICIAL DOCUMENT',
  paperSize: PrinterPaperSize = 'a4',
  receiptSettings?: ReceiptSettings | null,
  extraSubtitle?: string,
  docTypeKey?: BillDocumentTypeKey
): string {
  const meta = resolveSavedMartMeta(branding, receiptSettings);
  const { cleanRs } = meta;
  const soft = getCachedSoftwareOwnerProfile();
  const is58 = paperSize === '58mm';
  const isThermal = is58 || paperSize === '80mm';
  const isBlackTheme = cleanRs.highlightTheme === 'black';
  const accentHex = isBlackTheme ? '#000000' : cleanRs.accentColor || '#b45309';

  const resolvedTitle =
    (docTypeKey && cleanRs.documentTitles?.[docTypeKey]?.trim()) ||
    docBadge ||
    cleanRs.receiptTitle ||
    DEFAULT_BILL_DOCUMENT_TITLES.sale;

  const headerBg = cleanRs.headerBgColor || '#ffffff';
  const darkBg = isDarkHexColor(headerBg);
  const headerTextColor = darkBg ? '#ffffff' : '#000000';
  const subTextColor = darkBg ? '#f8fafc' : isBlackTheme ? '#1e293b' : '#78350f';

  let shopNameColor = cleanRs.shopNameColor || '#000000';
  if (darkBg && isDarkHexColor(shopNameColor)) {
    shopNameColor = '#ffffff';
  }

  const shopNameBasePx =
    cleanRs.shopNameFontSize === 'small'
      ? is58 ? 11 : isThermal ? 13 : 15
      : cleanRs.shopNameFontSize === 'medium'
      ? is58 ? 12.5 : isThermal ? 15 : 18
      : cleanRs.shopNameFontSize === 'xlarge'
      ? is58 ? 15 : isThermal ? 19 : 24
      : is58 ? 13.5 : isThermal ? 17 : 21;

  const shopStyle = cleanRs.shopNameFontStyle || 'bold';
  const shopNameFontCss =
    shopStyle === 'serif'
      ? "font-family: Georgia, 'Times New Roman', serif;"
      : shopStyle === 'mono'
      ? "font-family: 'Consolas', 'Courier New', monospace;"
      : '';
  const shopNameWeight = shopStyle === 'normal' ? '600' : '900';
  const shopNameTransform = shopStyle === 'uppercase' || shopStyle === 'bold' ? 'uppercase' : 'none';

  const titleFontPx =
    cleanRs.titleFontSize === 'small'
      ? is58 ? 7.5 : 9
      : cleanRs.titleFontSize === 'large'
      ? is58 ? 10 : isThermal ? 12 : 14
      : is58 ? 8.5 : isThermal ? 10 : 11;
  const titleAlign = cleanRs.titleAlignment || 'center';
  const titleBold = cleanRs.titleBold !== false ? '900' : '600';
  let titleColor = cleanRs.titleColor || '#000000';
  if (darkBg && isDarkHexColor(titleColor)) {
    titleColor = '#ffffff';
  }

  const headerAlign = cleanRs.headerAlignment || 'center';
  const headerPad = getSpacingPadValue(cleanRs.headerSpacing, paperSize);
  const headerBorderCss = getBorderCssValue(cleanRs.headerBorder, isBlackTheme);

  const rawLogoPx = Number(cleanRs.logoWidthPx) || (cleanRs.logoSize === 'small' ? 64 : cleanRs.logoSize === 'large' ? 132 : 96);
  const maxAllowedLogo = is58 ? 96 : isThermal ? 140 : 210;
  const logoPx = Math.max(36, Math.min(maxAllowedLogo, rawLogoPx));
  const hasLogo = Boolean(cleanRs.showLogo && cleanRs.logoUrl);
  const logoPos = cleanRs.logoPosition || 'top_center';

  const logoHtml = hasLogo
    ? `<div class="mart-logo-wrap" style="text-align:${
        logoPos === 'top_left' ? 'left' : logoPos === 'top_right' ? 'right' : 'center'
      };margin:3px 0;">
        <img src="${escapeHtml(cleanRs.logoUrl)}" alt="${escapeHtml(meta.martName)} Logo" style="max-width:${logoPx}px;width:${logoPx}px;max-height:${Math.round(logoPx * 0.85)}px;height:auto;object-fit:contain;display:inline-block;border-radius:4px;" />
      </div>`
    : '';

  const showTagline = cleanRs.showTaglineOnBill !== false && Boolean(meta.martTagline);
  const cleanTagline =
    meta.martTagline && meta.martTagline.toLowerCase() !== soft.martSubtitleDefault.toLowerCase()
      ? meta.martTagline
      : soft.martSubtitleDefault;

  const infoLines: string[] = [];
  if (cleanRs.showOwnerNameOnBill !== false && meta.martOwnerName) {
    infoLines.push(`<div><strong>Owner:</strong> ${escapeHtml(meta.martOwnerName)}</div>`);
  }
  if (cleanRs.showAddressOnBill !== false && meta.martAddress) {
    infoLines.push(`<div>${escapeHtml(meta.martAddress)}</div>`);
  }
  const phones: string[] = [];
  if (cleanRs.showPhoneOnBill !== false && meta.martPhone) {
    phones.push(`<strong>Tel:</strong> ${escapeHtml(meta.martPhone)}`);
  }
  if (cleanRs.showWhatsappOnBill !== false && meta.martWhatsapp && meta.martWhatsapp !== meta.martPhone) {
    phones.push(`<strong>WhatsApp:</strong> ${escapeHtml(meta.martWhatsapp)}`);
  }
  if (phones.length > 0) {
    infoLines.push(`<div>${phones.join(' &nbsp;|&nbsp; ')}</div>`);
  }
  if (cleanRs.showEmailOnBill !== false && meta.martEmail) {
    infoLines.push(`<div><strong>Email:</strong> ${escapeHtml(meta.martEmail)}</div>`);
  }
  if (cleanRs.showNtnOnBill !== false && meta.martNtn) {
    infoLines.push(`<div><strong>NTN / STRN:</strong> ${escapeHtml(meta.martNtn)}</div>`);
  }
  if (cleanRs.showAdditionalInfoOnBill !== false && meta.martAdditionalInfo) {
    infoLines.push(`<div>${escapeHtml(meta.martAdditionalInfo)}</div>`);
  }

  const nameBlockHtml = `
    ${
      cleanRs.showShopName !== false
        ? `<div class="mart-name" style="font-size:${shopNameBasePx}px;font-weight:${shopNameWeight};text-transform:${shopNameTransform};color:${shopNameColor};${shopNameFontCss}">${escapeHtml(meta.martName)}</div>`
        : ''
    }
    ${meta.martUrduName ? `<div class="font-urdu mart-urdu" style="color:${headerTextColor};" dir="rtl" lang="ur">${escapeHtml(meta.martUrduName)}</div>` : ''}
    ${showTagline ? `<div class="mart-tagline" style="color:${subTextColor};">${escapeHtml(cleanTagline)}</div>` : ''}
  `;

  let identityLayoutHtml = '';
  if (hasLogo && (logoPos === 'top_left' || logoPos === 'top_right')) {
    const imgSide = `<div style="flex:0 0 auto;"><img src="${escapeHtml(cleanRs.logoUrl)}" alt="${escapeHtml(meta.martName)} Logo" style="max-width:${Math.min(logoPx, is58 ? 52 : 76)}px;max-height:${Math.min(logoPx, is58 ? 52 : 76)}px;height:auto;object-fit:contain;display:block;border-radius:4px;" /></div>`;
    const txtSide = `<div style="flex:1 1 auto;min-width:0;text-align:${headerAlign};">${nameBlockHtml}</div>`;
    identityLayoutHtml = `<div style="display:flex;align-items:center;gap:8px;${logoPos === 'top_right' ? 'flex-direction:row-reverse;' : ''}">${imgSide}${txtSide}</div>`;
  } else if (hasLogo && logoPos === 'below_name') {
    identityLayoutHtml = `${nameBlockHtml}${logoHtml}`;
  } else {
    identityLayoutHtml = `${logoHtml}${nameBlockHtml}`;
  }

  return `
    <div class="mart-subheader" style="text-align:${headerAlign};background:${headerBg};color:${headerTextColor};padding:${headerPad};border-bottom:${headerBorderCss};border-radius:${headerBg !== '#ffffff' ? '4px' : '0'};">
      ${identityLayoutHtml}
      ${
        infoLines.length > 0
          ? `<div class="mart-details" style="color:${headerTextColor};">${infoLines.join('')}</div>`
          : ''
      }
      <div class="doc-badge-wrap" style="text-align:${titleAlign};">
        <span class="doc-badge" style="font-size:${titleFontPx}px;font-weight:${titleBold};color:${titleColor};border-color:${darkBg ? '#ffffff' : '#000000'};border-left-color:${accentHex};border-right-color:${accentHex};background:${darkBg ? 'rgba(255,255,255,0.12)' : '#ffffff'};">${escapeHtml(resolvedTitle)}</span>
      </div>
      ${
        extraSubtitle
          ? `<div style="margin-top:3px;font-size:${is58 ? '8px' : '9.5px'};font-weight:700;color:${headerTextColor};">${escapeHtml(extraSubtitle)}</div>`
          : ''
      }
    </div>
  `;
}

export function buildUnifiedPrintFooterHtml(
  paperSize: PrinterPaperSize = 'a4',
  options?: {
    customMessage?: string;
    barcodeText?: string;
    extraLine?: string;
    receiptSettings?: ReceiptSettings | null;
    branding?: StoreBranding;
  }
): string {
  const soft = getCachedSoftwareOwnerProfile();
  const cleanRs = resolveEffectiveSettings(options?.receiptSettings);
  const meta = resolveSavedMartMeta(options?.branding, cleanRs);
  const is58 = paperSize === '58mm';
  const isThermal = is58 || paperSize === '80mm';
  const isBlackTheme = cleanRs.highlightTheme === 'black';
  const accentHex = isBlackTheme ? '#000000' : cleanRs.accentColor || '#b45309';

  const footerAlign = cleanRs.footerAlignment || 'center';
  const footerPad = getSpacingPadValue(cleanRs.footerSpacing, paperSize);
  const footerBorderCss = getBorderCssValue(cleanRs.footerBorder, isBlackTheme);

  const fontScale =
    cleanRs.footerFontSize === 'small'
      ? 0.85
      : cleanRs.footerFontSize === 'large'
      ? 1.18
      : 1;

  const lang: BillLanguageMode = cleanRs.billLanguage || 'mixed';
  const thankUrdu = cleanRs.thankYouUrduMessage?.trim() || soft.footerThankYouUrdu;
  const promoUrdu = cleanRs.footerPromo?.trim() || soft.footerSloganUrdu;
  const thankEnglish = options?.customMessage || cleanRs.thankYouMessage?.trim() || '';
  const extraEngNote = cleanRs.footerEnglishMessage?.trim() || '';

  const showUrduBlock = lang !== 'english';
  const showEnglishBlock = lang !== 'urdu';

  const contactBits: string[] = [];
  if (cleanRs.showShopContactInFooter) {
    if (meta.martPhone) contactBits.push(`Ph: ${meta.martPhone}`);
    if (meta.martWhatsapp && meta.martWhatsapp !== meta.martPhone) contactBits.push(`WA: ${meta.martWhatsapp}`);
    if (meta.martAddress) contactBits.push(meta.martAddress);
  }

  return `
    <div class="print-footer-box avoid-break" style="text-align:${footerAlign};padding:${footerPad};border-top:${footerBorderCss};">
      ${
        showUrduBlock && thankUrdu
          ? `<div class="font-urdu footer-thank-urdu" style="font-size:${Math.round((is58 ? 10.5 : isThermal ? 12.5 : 14.5) * fontScale)}px;" dir="rtl" lang="ur">${escapeHtml(thankUrdu)}</div>`
          : ''
      }
      ${
        showEnglishBlock && thankEnglish
          ? `<div class="footer-custom" style="font-size:${Math.round((is58 ? 8.5 : isThermal ? 10 : 11) * fontScale)}px;">${escapeHtml(thankEnglish)}</div>`
          : ''
      }
      ${
        showEnglishBlock && extraEngNote && cleanRs.showFooterNotes !== false
          ? `<div class="footer-extra" style="font-size:${Math.round((is58 ? 7.8 : 9) * fontScale)}px;">${escapeHtml(extraEngNote)}</div>`
          : ''
      }
      ${
        promoUrdu && cleanRs.showFooterNotes !== false
          ? `<div class="font-urdu footer-slogan-urdu" style="font-size:${Math.round((is58 ? 9.5 : isThermal ? 11 : 12.5) * fontScale)}px;color:${isBlackTheme ? '#000000' : '#78350f'};" dir="rtl" lang="ur">${escapeHtml(promoUrdu)}</div>`
          : ''
      }
      ${
        promoUrdu !== soft.footerSloganUrdu
          ? `<div class="font-urdu footer-slogan-urdu" style="font-size:${Math.round((is58 ? 9 : 10.5) * fontScale)}px;color:#78350f;" dir="rtl" lang="ur">${escapeHtml(soft.footerSloganUrdu)}</div>`
          : ''
      }
      ${
        contactBits.length > 0
          ? `<div class="footer-extra" style="margin-top:2px;font-size:${Math.round((is58 ? 7.5 : 8.5) * fontScale)}px;color:#000000;">${escapeHtml(contactBits.join(' • '))}</div>`
          : ''
      }
      ${
        options?.barcodeText
          ? `<div class="footer-barcode">*${escapeHtml(options.barcodeText)}*</div>`
          : ''
      }
      ${options?.extraLine ? `<div class="footer-extra">${escapeHtml(options.extraLine)}</div>` : ''}
      <div class="footer-software-credit" style="font-size:${is58 ? '7.5px' : '8.5px'};border-top-color:${accentHex};">
        <strong>${escapeHtml(soft.softwareName)}</strong> · ${escapeHtml(soft.ownerName)} · WhatsApp: ${escapeHtml(soft.whatsappNumber)} · Contact: ${escapeHtml(soft.mobileNumber)}
        ${lang === 'english' ? `<span style="display:none;">${escapeHtml(soft.footerThankYouUrdu)} ${escapeHtml(soft.footerSloganUrdu)}</span>` : ''}
      </div>
    </div>
  `;
}

export function buildPrintableHtmlDocument(
  bodyHtml: string,
  options: DocumentRenderOptions = {}
): string {
  const cleanRs = resolveEffectiveSettings(options.receiptSettings);
  const paperSize = options.paperSize || cleanRs.paperSize || 'a4';
  const orientation = options.orientation || 'portrait';
  const title = options.title || 'WAQAS POS Print Document';
  const isThermal = paperSize === '58mm' || paperSize === '80mm';
  const is58 = paperSize === '58mm';
  const isBlackTheme = cleanRs.highlightTheme === 'black';
  const accentHex = isBlackTheme ? '#000000' : cleanRs.accentColor || '#b45309';

  const pageSizeRule =
    paperSize === '58mm'
      ? '58mm auto'
      : paperSize === '80mm'
      ? '80mm auto'
      : `A4 ${orientation}`;

  const pageMargin = paperSize === 'a4' ? '8mm' : '0mm';
  const containerWidth =
    paperSize === '58mm' ? '48mm' : paperSize === '80mm' ? '72mm' : '100%';
  const fontMult = cleanRs.fontSize === 'small' ? 0.9 : cleanRs.fontSize === 'large' ? 1.12 : 1;
  const baseFontPx =
    (paperSize === '58mm' ? 9 : paperSize === '80mm' ? 10.5 : 11.5) * fontMult;
  const baseFontSize = `${baseFontPx.toFixed(1)}px`;

  const tableFontMult = cleanRs.tableFontSize === 'small' ? 0.88 : cleanRs.tableFontSize === 'large' ? 1.15 : 1;
  const tableCellFontSize = `${((is58 ? 8.5 : isThermal ? 9.8 : 11) * tableFontMult).toFixed(1)}px`;

  const baseFamilyCss =
    cleanRs.fontFamily === 'mono'
      ? "'Consolas', 'Courier New', monospace"
      : cleanRs.fontFamily === 'serif'
      ? "Georgia, 'Times New Roman', serif"
      : isThermal
      ? "'Segoe UI', 'Arial', 'Tahoma', sans-serif"
      : "'Plus Jakarta Sans', 'Segoe UI', system-ui, -apple-system, sans-serif";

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
      background: #ffffff !important;
      color: #000000 !important;
      font-family: ${baseFamilyCss};
      font-size: ${baseFontSize};
      line-height: ${isThermal ? '1.36' : '1.42'};
    }
    .print-sheet {
      width: 100%;
      max-width: ${containerWidth};
      margin: 0 auto;
      padding: ${paperSize === 'a4' ? '4px' : is58 ? '1.5mm 1mm' : '2mm 1.5mm'};
      color: #000000;
      background: #ffffff;
    }
    .font-urdu {
      font-family: 'Jameel Noori Nastaleeq', 'Noto Nastaliq Urdu', 'Alvi Nastaleeq', 'Nafees Web Naskh', 'Segoe UI', 'Tahoma', sans-serif;
      direction: rtl;
      unicode-bidi: embed;
      line-height: ${is58 ? '1.75' : '1.8'};
    }
    .rtl-block {
      direction: rtl;
      text-align: right;
    }
    .ltr-num {
      direction: ltr;
      unicode-bidi: isolate;
      display: inline-block;
    }

    /* =====================================================================
       PERMANENT SOFTWARE OWNER HEADER (TOP OF EVERY PRINTED DOCUMENT)
       ===================================================================== */
    .software-owner-top {
      text-align: center;
      padding-bottom: ${is58 ? '4px' : '7px'};
      margin-bottom: ${is58 ? '5px' : '8px'};
      border-bottom: 2px solid #b45309;
      background: #ffffff;
      color: #000000;
    }
    .software-owner-title {
      font-size: ${is58 ? '13px' : isThermal ? '15.5px' : '19px'};
      font-weight: 900;
      letter-spacing: 0.5px;
      color: #000000;
      text-transform: uppercase;
      line-height: 1.15;
    }
    .software-owner-meta {
      margin-top: 2px;
      font-size: ${is58 ? '8.5px' : isThermal ? '10px' : '11.5px'};
      font-weight: 800;
      color: #000000;
    }
    .software-owner-contacts {
      margin-top: 1px;
      font-size: ${is58 ? '8px' : isThermal ? '9.5px' : '11px'};
      font-weight: 800;
      color: #000000;
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      align-items: center;
      gap: ${is58 ? '1px 6px' : '2px 8px'};
    }
    .software-owner-contacts.contacts-stack {
      flex-direction: ${is58 ? 'column' : 'row'};
    }
    .gold-sep {
      color: #b45309;
      font-weight: 900;
    }
    .best-pos-wrap {
      margin: ${is58 ? '3px 0 2px' : '4px 0 3px'};
    }
    .best-pos-badge {
      display: inline-block;
      padding: ${is58 ? '1px 6px' : '2px 10px'};
      background: #fffbeb;
      color: #000000;
      border: 1.5px solid #b45309;
      border-radius: 3px;
      font-size: ${is58 ? '8px' : isThermal ? '9px' : '10px'};
      font-weight: 900;
      letter-spacing: 0.7px;
      text-transform: uppercase;
    }
    .software-urdu-tagline {
      margin-top: 2px;
      font-size: ${is58 ? '9.5px' : isThermal ? '11px' : '13px'};
      font-weight: 800;
      color: #000000;
    }
    .urdu-promo-box {
      margin-top: ${is58 ? '4px' : '6px'};
      padding: ${is58 ? '4px 4px' : isThermal ? '5px 6px' : '7px 12px'};
      background: #fffbeb;
      border: 1.5px solid #b45309;
      border-top: 2.5px solid #b45309;
      border-radius: 4px;
      text-align: center;
      color: #000000;
    }
    .urdu-promo-line {
      font-family: 'Jameel Noori Nastaleeq', 'Noto Nastaliq Urdu', 'Alvi Nastaleeq', 'Nafees Web Naskh', 'Segoe UI', 'Tahoma', sans-serif;
      font-size: ${is58 ? '8.5px' : isThermal ? '9.8px' : '11.5px'};
      font-weight: 700;
      line-height: ${is58 ? '1.68' : '1.75'};
      color: #000000;
    }
    .urdu-promo-brand {
      font-weight: 900;
      font-size: ${is58 ? '9px' : isThermal ? '10.5px' : '12.5px'};
      color: #000000;
    }
    .urdu-promo-contact {
      margin-top: 3px;
      padding-top: 2px;
      border-top: 1px dashed #b45309;
      font-family: 'Segoe UI', Arial, sans-serif;
      font-size: ${is58 ? '7.8px' : isThermal ? '9px' : '10px'};
      font-weight: 800;
      color: #000000;
    }

    /* =====================================================================
       MART IDENTITY SUBHEADER (BELOW SOFTWARE OWNER HEADER)
       ===================================================================== */
    .mart-subheader {
      text-align: center;
      padding-bottom: ${is58 ? '4px' : '7px'};
      margin-bottom: ${is58 ? '5px' : '8px'};
      border-bottom: 2px solid #000000;
      background: #ffffff;
      color: #000000;
    }
    .mart-name {
      font-size: ${is58 ? '12.5px' : isThermal ? '15px' : '18px'};
      font-weight: 900;
      color: #000000;
      letter-spacing: 0.4px;
      text-transform: uppercase;
    }
    .mart-urdu {
      font-size: ${is58 ? '10px' : isThermal ? '11.5px' : '13px'};
      font-weight: 800;
      color: #000000;
    }
    .mart-tagline {
      font-size: ${is58 ? '8px' : isThermal ? '9.5px' : '10.5px'};
      font-weight: 800;
      color: #78350f;
      letter-spacing: 0.3px;
      margin-top: 1px;
    }
    .mart-details {
      margin-top: 2px;
      font-size: ${is58 ? '7.8px' : isThermal ? '9px' : '10px'};
      font-weight: 700;
      color: #000000;
    }
    .doc-badge-wrap {
      margin-top: 4px;
    }
    .doc-badge {
      display: inline-block;
      padding: ${is58 ? '1.5px 6px' : '2.5px 10px'};
      border-radius: 3px;
      background: #ffffff;
      color: #000000;
      border: 1.5px solid #000000;
      border-left: 4px solid ${accentHex};
      border-right: 4px solid ${accentHex};
      font-weight: 900;
      font-size: ${is58 ? '8px' : isThermal ? '9.5px' : '10.5px'};
      text-transform: uppercase;
      letter-spacing: 0.5px;
    }

    /* =====================================================================
       META GRIDS, TABLES & SUMMARY BLOCKS
       ===================================================================== */
    .meta-grid {
      display: grid;
      grid-template-columns: ${paperSize === 'a4' ? 'repeat(4, minmax(0, 1fr))' : 'repeat(2, minmax(0, 1fr))'};
      gap: ${is58 ? '3px' : '6px'};
      margin-bottom: ${isThermal ? '6px' : '10px'};
      padding: ${is58 ? '4px' : '7px 8px'};
      background: #ffffff;
      border: 1.5px solid #000000;
      border-top: 2.5px solid ${accentHex};
      border-radius: 4px;
    }
    .meta-label {
      font-size: ${is58 ? '7.5px' : '9px'};
      color: ${isBlackTheme ? '#334155' : '#78350f'};
      text-transform: uppercase;
      font-weight: 800;
    }
    .meta-value {
      font-size: ${is58 ? '8.5px' : '10.5px'};
      font-weight: 900;
      color: #000000;
      word-break: break-word;
    }
    .receipt-info-block {
      margin-bottom: ${is58 ? '4px' : '6px'};
      padding: ${is58 ? '3px 0' : '4px 0'};
      border-bottom: 1.5px dashed #000000;
      font-size: ${is58 ? '8.5px' : isThermal ? '10px' : '11px'};
      color: #000000;
    }
    .receipt-info-row {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 6px;
      padding: 1px 0;
      flex-wrap: wrap;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: ${isThermal ? '5px' : '10px'};
      font-variant-numeric: tabular-nums;
      table-layout: ${isThermal ? 'fixed' : 'auto'};
      background: #ffffff;
      color: #000000;
      font-size: ${tableCellFontSize};
    }
    th, td {
      border: ${isThermal ? 'none' : '1px solid #cbd5e1'};
      border-bottom: ${isThermal ? '1px dotted #000000' : '1px solid #cbd5e1'};
      padding: ${paperSize === 'a4' ? '5px 7px' : is58 ? '2.5px 1px' : '3.5px 2px'};
      text-align: left;
      vertical-align: top;
      word-break: break-word;
      color: #000000;
    }
    th {
      background: ${isBlackTheme ? '#f1f5f9' : '#fffbeb'} !important;
      color: #000000 !important;
      border-top: 1.5px solid #000000 !important;
      border-bottom: 2px solid ${accentHex} !important;
      font-weight: 900;
      font-size: ${paperSize === 'a4' ? '10px' : is58 ? '7.5px' : '8.8px'};
      text-transform: uppercase;
    }
    tbody tr:nth-child(even) {
      background: ${isThermal ? '#ffffff' : '#fafafa'};
    }
    tfoot td {
      background: ${isBlackTheme ? '#f1f5f9' : '#fffbeb'} !important;
      font-weight: 900;
      color: #000000 !important;
      border-top: 2px solid #000000 !important;
      border-bottom: 2px solid ${accentHex} !important;
    }
    .text-right { text-align: right; }
    .text-center { text-align: center; }
    .num { font-variant-numeric: tabular-nums; font-weight: 800; white-space: nowrap; }
    .item-code {
      font-family: 'Consolas', 'Courier New', monospace;
      font-size: ${is58 ? '7px' : '8.2px'};
      font-weight: 700;
      color: #334155;
    }
    .summary-box {
      margin-top: 6px;
      padding: ${isThermal ? '5px 4px' : '8px 12px'};
      background: #ffffff;
      border: 1.5px solid #000000;
      border-top: 2.5px solid ${accentHex};
      border-bottom: 2.5px solid ${accentHex};
      border-radius: ${isThermal ? '2px' : '5px'};
    }
    .summary-row {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 6px;
      padding: 2px 0;
      color: #000000;
      font-weight: 700;
    }
    .summary-row.emphasized-row {
      font-weight: 900;
      font-size: ${is58 ? '10px' : isThermal ? '11.5px' : '13px'};
    }
    .grand-row {
      margin: 4px -2px;
      padding: ${is58 ? '4px 4px' : '6px 8px'};
      background: ${isBlackTheme ? '#f1f5f9' : '#fffbeb'};
      border-top: 2px solid #000000;
      border-bottom: 2px solid ${accentHex};
      font-size: ${is58 ? '13px' : isThermal ? '15.5px' : '17.5px'};
      font-weight: 900;
      color: #000000;
      letter-spacing: 0.3px;
    }
    .udhaar-highlight {
      margin-top: 4px;
      padding: ${is58 ? '3px 4px' : '5px 8px'};
      background: #ffffff;
      border: 1.5px dashed ${accentHex};
      border-radius: 3px;
      font-weight: 800;
      color: #000000;
    }
    .udhaar-highlight {
      margin-top: 4px;
      padding: ${is58 ? '3px 4px' : '5px 8px'};
      background: #ffffff;
      border: 1.5px dashed #b45309;
      border-radius: 3px;
      font-weight: 800;
      color: #000000;
    }
    .section-heading {
      margin: 10px 0 4px;
      padding: 4px 8px;
      font-size: 11.5px;
      font-weight: 900;
      color: #000000;
      background: #fffbeb;
      border-left: 4px solid #b45309;
      border-bottom: 1.5px solid #000000;
      text-transform: uppercase;
    }
    .print-footer-box, .footer-note {
      margin-top: ${isThermal ? '7px' : '12px'};
      padding-top: ${isThermal ? '6px' : '9px'};
      border-top: 2px solid #b45309;
      text-align: center;
      color: #000000;
      background: #ffffff;
    }
    .footer-thank-urdu {
      font-size: ${is58 ? '11px' : isThermal ? '13px' : '15px'};
      font-weight: 900;
      color: #000000;
    }
    .footer-slogan-urdu {
      font-size: ${is58 ? '9.5px' : isThermal ? '11px' : '12.5px'};
      font-weight: 800;
      color: #78350f;
    }
    .footer-custom {
      margin-top: 2px;
      font-size: ${is58 ? '8px' : '9.5px'};
      font-weight: 800;
      color: #000000;
    }
    .footer-barcode {
      margin-top: 3px;
      font-family: 'Consolas', 'Courier New', monospace;
      font-size: ${is58 ? '8.5px' : '10px'};
      font-weight: 900;
      letter-spacing: 0.8px;
      color: #000000;
    }
    .footer-extra {
      margin-top: 2px;
      font-size: ${is58 ? '7.5px' : '9px'};
      font-weight: 700;
      color: #334155;
    }
    .footer-software-credit {
      margin-top: 4px;
      padding-top: 3px;
      border-top: 1px dashed #b45309;
      color: #000000;
      font-weight: 700;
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

export interface SaleReceiptUdhaarContext {
  customers?: Customer[];
  customerLedgerEntries?: CustomerLedgerEntry[];
  previousUdhaar?: number;
  currentUdhaar?: number;
}

function resolveCustomerUdhaarForTx(
  tx: SaleTransaction,
  ctx?: SaleReceiptUdhaarContext
): { matchedCustomer?: Customer; phone: string; currentBalance: number | null; previousBalance: number | null } {
  const custList = ctx?.customers || [];
  let matched: Customer | undefined;
  if (tx.customerId) {
    matched = custList.find((c) => c.id === tx.customerId);
  }
  if (!matched && tx.customerPhone) {
    const cleanPhone = tx.customerPhone.replace(/\D/g, '');
    if (cleanPhone.length >= 6) {
      matched = custList.find((c) => (c.phone || '').replace(/\D/g, '') === cleanPhone);
    }
  }
  if (!matched && tx.customerName && tx.customerName.trim().toLowerCase() !== 'walk-in customer') {
    const lowerName = tx.customerName.trim().toLowerCase();
    const matchesByName = custList.filter((c) => c.name.trim().toLowerCase() === lowerName);
    if (matchesByName.length === 1) {
      matched = matchesByName[0];
    }
  }

  const phone = tx.customerPhone?.trim() || matched?.phone?.trim() || '';

  if (typeof ctx?.currentUdhaar === 'number') {
    return {
      matchedCustomer: matched,
      phone,
      previousBalance: typeof ctx.previousUdhaar === 'number' ? ctx.previousUdhaar : null,
      currentBalance: ctx.currentUdhaar,
    };
  }

  if (matched) {
    const entries = (ctx?.customerLedgerEntries || []).filter((e) => e.customerId === matched!.id);
    const opening = Number(matched.previousBalance) || 0;
    const creditSum = entries.reduce((s, e) => s + (Number(e.credit) || 0), 0);
    const debitSum = entries.reduce((s, e) => s + (Number(e.debit) || 0), 0);
    const currentBalance = opening + creditSum - debitSum;
    const invEntry = entries.find((e) => e.invoiceNumber === tx.invoiceNumber);
    const previousBalance = invEntry
      ? currentBalance - (Number(invEntry.credit) || 0) + (Number(invEntry.debit) || 0)
      : null;
    return {
      matchedCustomer: matched,
      phone,
      previousBalance,
      currentBalance,
    };
  }

  return { matchedCustomer: undefined, phone, previousBalance: null, currentBalance: null };
}

function getBillLabels(lang: BillLanguageMode) {
  if (lang === 'urdu') {
    return {
      isRtl: true,
      invoiceNo: 'بل نمبر:',
      dateTime: 'تاریخ و وقت:',
      customer: 'کسٹمر:',
      phone: 'فون:',
      cashier: 'کیشئر:',
      payment: 'ادائیگی:',
      supplier: 'سپلائر:',
      origInvoice: 'اصل بل:',
      returnNo: 'واپسی نمبر:',
      colLabel: (col: BillTableColumnConfig) => col.urduLabel || col.label,
      rowLabel: (row: BillTotalRowConfig) => row.urduLabel || row.label,
      previousUdhaar: 'سابقہ ادھار:',
      customerUdhaar: 'کسٹمر ادھار کھاتہ:',
      subtotal: 'سب ٹوٹل:',
      discount: 'رعایت:',
      tax: 'ٹیکس:',
      grandTotal: 'کل رقم:',
      paidAmount: 'وصول رقم:',
      remainingBalance: 'بقایا رقم:',
      paymentMethod: 'ادائیگی کا طریقہ:',
      changeReturned: 'واپس بقایا:',
    };
  }
  if (lang === 'english') {
    return {
      isRtl: false,
      invoiceNo: 'Invoice #:',
      dateTime: 'Date & Time:',
      customer: 'Customer:',
      phone: 'Phone:',
      cashier: 'Cashier:',
      payment: 'Payment:',
      supplier: 'Supplier:',
      origInvoice: 'Orig Invoice #:',
      returnNo: 'Return #:',
      colLabel: (col: BillTableColumnConfig) => col.label,
      rowLabel: (row: BillTotalRowConfig) => row.label,
      previousUdhaar: 'Previous Udhaar:',
      customerUdhaar: 'Customer Udhaar Balance:',
      subtotal: 'Subtotal:',
      discount: 'Discount:',
      tax: 'Tax / VAT:',
      grandTotal: 'GRAND TOTAL:',
      paidAmount: 'Paid Amount:',
      remainingBalance: 'Remaining Balance:',
      paymentMethod: 'Payment Method:',
      changeReturned: 'Change Returned:',
    };
  }
  return {
    isRtl: false,
    invoiceNo: 'Invoice #:',
    dateTime: 'Date & Time:',
    customer: 'Customer:',
    phone: 'Phone:',
    cashier: 'Cashier:',
    payment: 'Payment:',
    supplier: 'Supplier:',
    origInvoice: 'Orig Invoice #:',
    returnNo: 'Return #:',
    colLabel: (col: BillTableColumnConfig) =>
      col.urduLabel ? `${col.label} / ${col.urduLabel}` : col.label,
    rowLabel: (row: BillTotalRowConfig) =>
      row.urduLabel ? `${row.label} (${row.urduLabel})` : row.label,
    previousUdhaar: 'Previous Udhaar (سابقہ ادھار):',
    customerUdhaar: 'Customer Udhaar Balance (ادھار کھاتہ):',
    subtotal: 'Subtotal:',
    discount: 'Discount:',
    tax: 'Tax / VAT:',
    grandTotal: 'GRAND TOTAL:',
    paidAmount: 'Paid Amount:',
    remainingBalance: 'Remaining Balance:',
    paymentMethod: 'Payment Method:',
    changeReturned: 'Change Returned:',
  };
}

function resolveActiveColumns(cleanRs: ReceiptSettings, paper: PrinterPaperSize): BillTableColumnConfig[] {
  const configured =
    Array.isArray(cleanRs.tableColumns) && cleanRs.tableColumns.length > 0
      ? cleanRs.tableColumns
      : DEFAULT_BILL_TABLE_COLUMNS;
  let visible = configured.filter((c) => c.visible);
  if (visible.length === 0) {
    visible = configured.filter((c) => c.key === 'name' || c.key === 'total');
  }
  // Normalize column widths when > 0
  const totalWeight = visible.reduce((s, c) => s + (Number(c.widthPct) || 15), 0) || 100;
  return visible.map((c) => ({
    ...c,
    widthPct: Math.max(paper === '58mm' ? 10 : 8, Math.round(((Number(c.widthPct) || 15) / totalWeight) * 100)),
  }));
}

export function buildSaleReceiptHtml(
  tx: SaleTransaction,
  branding?: StoreBranding,
  receiptSettings?: ReceiptSettings | null,
  paperOverride?: PrinterPaperSize,
  udhaarCtx?: SaleReceiptUdhaarContext
): string {
  const settings = loadPrinterSettings();
  const cleanRs = resolveEffectiveSettings(receiptSettings);
  const paper = paperOverride || cleanRs.paperSize || settings.defaultReceiptSize || '80mm';
  const isThermal = paper === '58mm' || paper === '80mm';
  const is58 = paper === '58mm';
  const lang: BillLanguageMode = cleanRs.billLanguage || 'mixed';
  const L = getBillLabels(lang);
  const customerDisplay = tx.customerName?.trim() || 'Walk-in Customer';
  const paymentSummary = computeReceiptPaymentSummary(tx);
  const paymentLabel = formatPaymentMethodLabel(tx);
  const udhaarInfo = resolveCustomerUdhaarForTx(tx, udhaarCtx);
  const cols = resolveActiveColumns(cleanRs, paper);
  const hasBarcodeCol = cols.some((c) => c.key === 'barcode');
  const hasDiscountCol = cols.some((c) => c.key === 'discount');

  const headHtml = cols
    .map((c) => {
      const alignClass =
        c.key === 'qty' || c.key === 'serial'
          ? 'text-center'
          : c.key === 'unitPrice' || c.key === 'discount' || c.key === 'tax' || c.key === 'total'
          ? 'text-right'
          : L.isRtl
          ? 'text-right'
          : '';
      return `<th class="${alignClass} ${L.isRtl ? 'font-urdu' : ''}" style="width:${c.widthPct}%;">${escapeHtml(L.colLabel(c))}</th>`;
    })
    .join('');

  const rowsHtml = (tx.items || [])
    .map((it, idx) => {
      const barcode = it.product.barcode || '';
      const itemCode = it.product.sku || it.product.id || '-';
      const itemDisc = Number(it.discountAmount) || 0;
      const cells = cols
        .map((c) => {
          switch (c.key) {
            case 'serial':
              return `<td class="text-center num"><span class="ltr-num">${idx + 1}</span></td>`;
            case 'name':
              return `<td>
                <div style="font-weight:900;color:#000000;">${escapeHtml(it.product.name)}</div>
                ${it.product.urduName && !is58 ? `<div class="font-urdu" style="font-size:8.5px;color:#000000;">${escapeHtml(it.product.urduName)}</div>` : ''}
                ${!hasBarcodeCol && isThermal && barcode ? `<div class="item-code">Code: ${escapeHtml(barcode)}</div>` : ''}
                ${!hasDiscountCol && cleanRs.showItemizedDiscount && itemDisc > 0 ? `<div style="font-size:8px;font-weight:700;color:#78350f;">Disc: -${formatRs(itemDisc)}</div>` : ''}
              </td>`;
            case 'barcode':
              return `<td class="item-code"><span class="ltr-num">${escapeHtml(barcode || '-')}</span></td>`;
            case 'itemCode':
              return `<td class="item-code"><span class="ltr-num">${escapeHtml(itemCode)}</span></td>`;
            case 'qty':
              return `<td class="text-center num"><span class="ltr-num">${it.quantity}</span></td>`;
            case 'unitPrice':
              return `<td class="text-right num"><span class="ltr-num">${Number(it.unitPrice).toFixed(0)}</span></td>`;
            case 'discount':
              return `<td class="text-right num"><span class="ltr-num">${itemDisc > 0 ? Number(itemDisc).toFixed(0) : '0'}</span></td>`;
            case 'tax':
              return `<td class="text-right num"><span class="ltr-num">0</span></td>`;
            case 'total':
            default:
              return `<td class="text-right num" style="font-weight:900;"><span class="ltr-num">${Number(it.lineTotal).toFixed(0)}</span></td>`;
          }
        })
        .join('');
      return `<tr>${cells}</tr>`;
    })
    .join('');

  const showUdhaarSection =
    tx.paymentMethod === 'credit' ||
    (udhaarInfo.currentBalance !== null && udhaarInfo.currentBalance !== 0);

  const totalRowsCfg =
    Array.isArray(cleanRs.totalRows) && cleanRs.totalRows.length > 0
      ? cleanRs.totalRows
      : DEFAULT_BILL_TOTAL_ROWS;

  const summaryHtmlParts: string[] = [];
  for (const row of totalRowsCfg) {
    if (!row.visible) continue;
    const labelTxt = L.rowLabel(row);
    const empCls = row.emphasize ? 'emphasized-row' : '';
    switch (row.key) {
      case 'subtotal':
        summaryHtmlParts.push(
          `<div class="summary-row ${empCls}"><span>${escapeHtml(labelTxt)}:</span><span class="num ltr-num">${formatRs(paymentSummary.subtotal)}</span></div>`
        );
        break;
      case 'discount':
        if (cleanRs.showItemizedDiscount !== false || paymentSummary.discount > 0) {
          summaryHtmlParts.push(
            `<div class="summary-row ${empCls}"><span>${escapeHtml(labelTxt)}:</span><span class="num ltr-num">${
              paymentSummary.discount > 0 ? `-${formatRs(paymentSummary.discount)}` : formatRs(0)
            }</span></div>`
          );
        }
        break;
      case 'tax':
        if (paymentSummary.taxAmount > 0 || cleanRs.showTax || row.visible) {
          summaryHtmlParts.push(
            `<div class="summary-row ${empCls}"><span>${escapeHtml(labelTxt)}:</span><span class="num ltr-num">${formatRs(paymentSummary.taxAmount)}</span></div>`
          );
        }
        break;
      case 'grandTotal':
        summaryHtmlParts.push(
          `<div class="summary-row grand-row"><span>${escapeHtml(labelTxt.toUpperCase())}:</span><span class="num ltr-num">${formatRs(paymentSummary.grandTotal)}</span></div>`
        );
        break;
      case 'paidAmount':
        if (cleanRs.showPaymentMethod !== false) {
          summaryHtmlParts.push(
            `<div class="summary-row ${empCls}"><span>${escapeHtml(labelTxt)}:</span><span class="num ltr-num">${formatRs(paymentSummary.paidAmount)}</span></div>`
          );
        }
        break;
      case 'remainingBalance':
        if (cleanRs.showPaymentMethod !== false) {
          summaryHtmlParts.push(
            `<div class="summary-row ${empCls}"><span>${escapeHtml(labelTxt)}:</span><span class="num ltr-num">${formatRs(paymentSummary.remainingBalance)}</span></div>`
          );
        }
        break;
      case 'paymentMethod':
        if (cleanRs.showPaymentMethod !== false) {
          summaryHtmlParts.push(
            `<div class="summary-row ${empCls}"><span>${escapeHtml(labelTxt)}:</span><span class="num">${escapeHtml(paymentLabel)}</span></div>`
          );
        }
        break;
      case 'changeReturned':
        if (cleanRs.showChangeDue !== false && paymentSummary.changeReturned > 0) {
          summaryHtmlParts.push(
            `<div class="summary-row ${empCls}"><span>${escapeHtml(labelTxt)}:</span><span class="num ltr-num">${formatRs(paymentSummary.changeReturned)}</span></div>`
          );
        }
        break;
      case 'customerUdhaar':
        if (showUdhaarSection && udhaarInfo.currentBalance !== null) {
          summaryHtmlParts.push(
            `<div class="udhaar-highlight">
              ${
                udhaarInfo.previousBalance !== null
                  ? `<div class="summary-row"><span>${escapeHtml(L.previousUdhaar)}</span><span class="num ltr-num">${formatRs(udhaarInfo.previousBalance)}</span></div>`
                  : ''
              }
              <div class="summary-row ${empCls}"><span>${escapeHtml(labelTxt)}:</span><span class="num ltr-num">${formatRs(udhaarInfo.currentBalance)}</span></div>
            </div>`
          );
        }
        break;
    }
  }

  const body = `
    ${buildPermanentSoftwareOwnerHeaderHtml(paper)}
    ${buildMartIdentitySubheaderHtml(
      branding,
      cleanRs.documentTitles?.sale || cleanRs.receiptTitle || 'CUSTOMER SALES BILL / کیش میمو',
      paper,
      cleanRs,
      undefined,
      'sale'
    )}

    <div class="receipt-info-block ${L.isRtl ? 'rtl-block font-urdu' : ''}" ${L.isRtl ? 'dir="rtl" lang="ur"' : ''}>
      <div class="receipt-info-row">
        <span><strong>${escapeHtml(L.invoiceNo)}</strong> <span class="ltr-num">${escapeHtml(tx.invoiceNumber)}</span></span>
        <span><strong>${escapeHtml(L.payment)}</strong> ${escapeHtml(paymentLabel)}</span>
      </div>
      <div class="receipt-info-row">
        <span><strong>${escapeHtml(L.dateTime)}</strong> <span class="ltr-num">${escapeHtml(tx.dateTime)}</span></span>
      </div>
      ${
        cleanRs.showCustomerDetails !== false
          ? `<div class="receipt-info-row">
              <span><strong>${escapeHtml(L.customer)}</strong> ${escapeHtml(customerDisplay)}${
                udhaarInfo.matchedCustomer?.id ? ` <span class="ltr-num">(${escapeHtml(udhaarInfo.matchedCustomer.id)})</span>` : ''
              }</span>
              ${udhaarInfo.phone ? `<span><strong>${escapeHtml(L.phone)}</strong> <span class="ltr-num">${escapeHtml(udhaarInfo.phone)}</span></span>` : ''}
            </div>`
          : ''
      }
      ${
        cleanRs.showCashierName && tx.cashierName
          ? `<div class="receipt-info-row"><span><strong>${escapeHtml(L.cashier)}</strong> ${escapeHtml(tx.cashierName)}</span></div>`
          : ''
      }
    </div>

    <table ${L.isRtl ? 'dir="rtl"' : ''}>
      <thead>
        <tr>${headHtml}</tr>
      </thead>
      <tbody>
        ${rowsHtml}
      </tbody>
    </table>

    <div class="summary-box avoid-break ${L.isRtl ? 'rtl-block font-urdu' : ''}" ${L.isRtl ? 'dir="rtl" lang="ur"' : ''}>
      ${summaryHtmlParts.join('')}
    </div>

    ${buildUnifiedPrintFooterHtml(paper, {
      barcodeText: cleanRs.showBarcode ? tx.invoiceNumber : undefined,
      receiptSettings: cleanRs,
      branding,
    })}
  `;

  return buildPrintableHtmlDocument(body, {
    paperSize: paper,
    title: `Invoice ${tx.invoiceNumber}`,
    receiptSettings: cleanRs,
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
  receiptSettings?: ReceiptSettings | null,
  paperOverride?: PrinterPaperSize,
  udhaarCtx?: SaleReceiptUdhaarContext
): string[] {
  const settings = loadPrinterSettings();
  const soft = getCachedSoftwareOwnerProfile();
  const cleanRs = resolveEffectiveSettings(receiptSettings);
  const paper = paperOverride || cleanRs.paperSize || settings.defaultReceiptSize || '80mm';
  const widthChars = paper === '58mm' ? 32 : 46;
  const divider = '-'.repeat(widthChars);
  const mart = resolveSavedMartMeta(branding, cleanRs);
  const paymentSummary = computeReceiptPaymentSummary(tx);
  const paymentLabel = formatPaymentMethodLabel(tx);
  const customerDisplay = tx.customerName?.trim() || 'Walk-in Customer';
  const udhaarInfo = resolveCustomerUdhaarForTx(tx, udhaarCtx);

  const lines: string[] = [
    ...wrapFixedText(soft.softwareName.toUpperCase(), widthChars),
    ...wrapFixedText(`Owner: ${soft.ownerName}`, widthChars),
    ...wrapFixedText(`WA: ${soft.whatsappNumber} | Mob: ${soft.mobileNumber}`, widthChars),
    ...wrapFixedText(soft.highlightBadge.toUpperCase(), widthChars),
    divider,
    ...wrapFixedText(mart.martName.toUpperCase(), widthChars),
    ...wrapFixedText(mart.martTagline || soft.martSubtitleDefault, widthChars),
    ...(mart.martOwnerName ? wrapFixedText(`Owner: ${mart.martOwnerName}`, widthChars) : []),
    ...(mart.martAddress ? wrapFixedText(mart.martAddress, widthChars) : []),
    ...(mart.martPhone ? wrapFixedText(`Ph: ${mart.martPhone}`, widthChars) : []),
    ...(mart.martNtn ? wrapFixedText(`NTN: ${mart.martNtn}`, widthChars) : []),
    divider,
    ...wrapFixedText(cleanRs.documentTitles?.sale || cleanRs.receiptTitle || 'SALES BILL', widthChars),
    ...wrapFixedText(`Invoice: ${tx.invoiceNumber}`, widthChars),
    ...wrapFixedText(`Date: ${tx.dateTime}`, widthChars),
    ...wrapFixedText(`Customer: ${customerDisplay}`, widthChars),
    ...(udhaarInfo.phone ? wrapFixedText(`Phone: ${udhaarInfo.phone}`, widthChars) : []),
    ...wrapFixedText(`Payment: ${paymentLabel}`, widthChars),
    divider,
    formatLeftRightEscLine('PRODUCT / CODE / QTY x RATE', 'TOTAL', widthChars),
    divider,
  ];

  for (const it of tx.items || []) {
    const itemNameLines = wrapFixedText(it.product.name || 'Item', widthChars);
    lines.push(...itemNameLines);
    const code = it.product.barcode || it.product.sku || '';
    if (code) {
      lines.push(...wrapFixedText(`  Code: ${code}`, widthChars));
    }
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
  if (paymentSummary.taxAmount > 0 || cleanRs.showTax) {
    lines.push(formatLeftRightEscLine('Tax / VAT:', `Rs.${paymentSummary.taxAmount.toFixed(0)}`, widthChars));
  }
  lines.push(formatLeftRightEscLine('GRAND TOTAL:', `Rs.${paymentSummary.grandTotal.toFixed(0)}`, widthChars));
  lines.push(formatLeftRightEscLine('Paid Amount:', `Rs.${paymentSummary.paidAmount.toFixed(0)}`, widthChars));
  lines.push(formatLeftRightEscLine('Remaining Bal:', `Rs.${paymentSummary.remainingBalance.toFixed(0)}`, widthChars));
  if (paymentSummary.changeReturned > 0) {
    lines.push(formatLeftRightEscLine('Change:', `Rs.${paymentSummary.changeReturned.toFixed(0)}`, widthChars));
  }
  if (udhaarInfo.currentBalance !== null && (tx.paymentMethod === 'credit' || udhaarInfo.currentBalance !== 0)) {
    lines.push(formatLeftRightEscLine('Customer Udhaar:', `Rs.${udhaarInfo.currentBalance.toFixed(0)}`, widthChars));
  }
  lines.push(divider);
  lines.push(...wrapFixedText(cleanRs.thankYouMessage || 'Thank you for shopping with us!', widthChars));
  lines.push(...wrapFixedText(`${soft.softwareName} | ${soft.whatsappNumber}`, widthChars));
  return lines;
}

export async function printSaleReceipt(
  tx: SaleTransaction | null | undefined,
  branding?: StoreBranding,
  receiptSettings?: ReceiptSettings | null,
  paperOverride?: PrinterPaperSize,
  options?: { allowDuplicate?: boolean } & SaleReceiptUdhaarContext
): Promise<PrintExecutionResult> {
  const settings = loadPrinterSettings();
  const cleanRs = resolveEffectiveSettings(receiptSettings);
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

  const paper = paperOverride || cleanRs.paperSize || settings.defaultReceiptSize || '80mm';
  const escLines = buildSaleEscPosLines(tx, branding, cleanRs, paper, options);
  const html = buildSaleReceiptHtml(tx, branding, cleanRs, paper, options);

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
// 1B. SALE RETURN MEMO & CUSTOMER PAYMENT SLIP (UNIFIED PRINT ENGINE)
// ============================================================================
export function buildSaleReturnReceiptHtml(
  ret: SaleReturn,
  branding?: StoreBranding,
  receiptSettings?: ReceiptSettings | null,
  paperOverride?: PrinterPaperSize
): string {
  const settings = loadPrinterSettings();
  const cleanRs = resolveEffectiveSettings(receiptSettings);
  const paper = paperOverride || cleanRs.paperSize || settings.defaultReceiptSize || '80mm';
  const lang: BillLanguageMode = cleanRs.billLanguage || 'mixed';
  const L = getBillLabels(lang);

  const rows = (ret.items || [])
    .map(
      (it, idx) => `
      <tr>
        <td class="text-center num"><span class="ltr-num">${idx + 1}</span></td>
        <td>
          <strong>${escapeHtml(it.productName)}</strong>
          ${it.barcode ? `<div class="item-code">Code: ${escapeHtml(it.barcode)}</div>` : ''}
          <div class="item-code">${it.condition === 'resaleable' ? 'Restocked' : 'Damaged'}</div>
        </td>
        <td class="text-center num"><span class="ltr-num">${it.quantity}</span></td>
        <td class="text-right num"><span class="ltr-num">${formatRs(it.unitPrice)}</span></td>
        <td class="text-right num"><span class="ltr-num">${formatRs(it.total)}</span></td>
      </tr>`
    )
    .join('');

  const body = `
    ${buildPermanentSoftwareOwnerHeaderHtml(paper)}
    ${buildMartIdentitySubheaderHtml(
      branding,
      cleanRs.documentTitles?.saleReturn || DEFAULT_BILL_DOCUMENT_TITLES.saleReturn,
      paper,
      cleanRs,
      undefined,
      'saleReturn'
    )}
    <div class="meta-grid avoid-break ${L.isRtl ? 'rtl-block font-urdu' : ''}" ${L.isRtl ? 'dir="rtl" lang="ur"' : ''}>
      <div><div class="meta-label">${escapeHtml(L.returnNo)}</div><div class="meta-value ltr-num">${escapeHtml(ret.returnNumber)}</div></div>
      <div><div class="meta-label">${escapeHtml(L.origInvoice)}</div><div class="meta-value ltr-num">${escapeHtml(ret.originalInvoiceNumber)}</div></div>
      <div><div class="meta-label">${escapeHtml(L.customer)}</div><div class="meta-value">${escapeHtml(ret.customerName || 'Walk-in Customer')}</div></div>
      <div><div class="meta-label">${escapeHtml(L.dateTime)}</div><div class="meta-value ltr-num">${escapeHtml(ret.dateTime)}</div></div>
    </div>
    <table ${L.isRtl ? 'dir="rtl"' : ''}>
      <thead><tr><th class="text-center">#</th><th>${lang === 'urdu' ? 'نام اشیاء' : 'Product'}</th><th class="text-center">${lang === 'urdu' ? 'تعداد' : 'Qty'}</th><th class="text-right">${lang === 'urdu' ? 'ریٹ' : 'Rate'}</th><th class="text-right">${lang === 'urdu' ? 'کل' : 'Total'}</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
    <div class="summary-box avoid-break ${L.isRtl ? 'rtl-block font-urdu' : ''}" ${L.isRtl ? 'dir="rtl" lang="ur"' : ''}>
      <div class="summary-row"><span>${escapeHtml(L.paymentMethod)}</span><strong>${escapeHtml(String(ret.refundMethod || 'cash').toUpperCase())}</strong></div>
      <div class="summary-row grand-row"><span>${lang === 'urdu' ? 'کل واپسی رقم:' : 'TOTAL REFUND:'}</span><span class="ltr-num">${formatRs(ret.totalRefund)}</span></div>
      ${ret.reason ? `<div style="margin-top:4px;font-size:10px;"><strong>Reason:</strong> ${escapeHtml(ret.reason)}</div>` : ''}
    </div>
    ${buildUnifiedPrintFooterHtml(paper, {
      barcodeText: cleanRs.showBarcode ? ret.returnNumber : undefined,
      receiptSettings: cleanRs,
      branding,
    })}
  `;

  return buildPrintableHtmlDocument(body, {
    paperSize: paper,
    title: `Return Memo ${ret.returnNumber}`,
    receiptSettings: cleanRs,
  });
}

export function buildCustomerPaymentSlipHtml(
  params: {
    receiptNo: string;
    dateTime: string;
    customerName: string;
    customerId?: string;
    phone?: string;
    previousBalance: number;
    receivedAmount: number;
    creditAdded?: number;
    currentBalance: number;
    paymentMethod?: string;
    notes?: string;
  },
  branding?: StoreBranding,
  receiptSettings?: ReceiptSettings | null,
  paperOverride?: PrinterPaperSize
): string {
  const settings = loadPrinterSettings();
  const cleanRs = resolveEffectiveSettings(receiptSettings);
  const paper = paperOverride || cleanRs.paperSize || settings.defaultReceiptSize || '80mm';
  const lang: BillLanguageMode = cleanRs.billLanguage || 'mixed';
  const L = getBillLabels(lang);

  const body = `
    ${buildPermanentSoftwareOwnerHeaderHtml(paper)}
    ${buildMartIdentitySubheaderHtml(
      branding,
      cleanRs.documentTitles?.customerReceipt || DEFAULT_BILL_DOCUMENT_TITLES.customerReceipt,
      paper,
      cleanRs,
      undefined,
      'customerReceipt'
    )}
    <div class="receipt-info-block ${L.isRtl ? 'rtl-block font-urdu' : ''}" ${L.isRtl ? 'dir="rtl" lang="ur"' : ''}>
      <div class="receipt-info-row"><span><strong>${escapeHtml(L.invoiceNo)}</strong> <span class="ltr-num">${escapeHtml(params.receiptNo)}</span></span><span><strong>${escapeHtml(L.dateTime)}</strong> <span class="ltr-num">${escapeHtml(params.dateTime)}</span></span></div>
      <div class="receipt-info-row"><span><strong>${escapeHtml(L.customer)}</strong> ${escapeHtml(params.customerName)}${params.customerId ? ` (${escapeHtml(params.customerId)})` : ''}</span>${params.phone ? `<span><strong>${escapeHtml(L.phone)}</strong> <span class="ltr-num">${escapeHtml(params.phone)}</span></span>` : ''}</div>
      ${params.paymentMethod ? `<div class="receipt-info-row"><span><strong>${escapeHtml(L.payment)}</strong> ${escapeHtml(params.paymentMethod)}</span></div>` : ''}
    </div>
    <div class="summary-box avoid-break ${L.isRtl ? 'rtl-block font-urdu' : ''}" ${L.isRtl ? 'dir="rtl" lang="ur"' : ''}>
      <div class="summary-row"><span>${escapeHtml(L.previousUdhaar)}</span><span class="num ltr-num">${formatRs(params.previousBalance)}</span></div>
      ${params.creditAdded && params.creditAdded > 0 ? `<div class="summary-row"><span>${lang === 'urdu' ? 'نیا ادھار:' : 'New Credit Added:'}</span><span class="num ltr-num">+${formatRs(params.creditAdded)}</span></div>` : ''}
      <div class="summary-row"><span>${lang === 'urdu' ? 'وصول رقم:' : 'Amount Received:'}</span><span class="num ltr-num">${formatRs(params.receivedAmount)}</span></div>
      <div class="summary-row grand-row"><span>${escapeHtml(L.customerUdhaar)}</span><span class="num ltr-num">${formatRs(params.currentBalance)}</span></div>
      ${params.notes ? `<div style="margin-top:4px;font-size:10px;"><strong>Notes:</strong> ${escapeHtml(params.notes)}</div>` : ''}
    </div>
    ${buildUnifiedPrintFooterHtml(paper, {
      barcodeText: cleanRs.showBarcode ? params.receiptNo : undefined,
      receiptSettings: cleanRs,
      branding,
    })}
  `;

  return buildPrintableHtmlDocument(body, {
    paperSize: paper,
    title: `Customer Slip ${params.receiptNo}`,
    receiptSettings: cleanRs,
  });
}

// ============================================================================
// 2. PURCHASE INVOICE (NEW PURCHASE & OLD PURCHASE REPRINT)
// ============================================================================
export function buildPurchaseInvoiceHtml(
  purchase: PurchaseTransaction,
  branding?: StoreBranding,
  paperOverride?: PrinterPaperSize,
  receiptSettings?: ReceiptSettings | null
): string {
  const settings = loadPrinterSettings();
  const cleanRs = resolveEffectiveSettings(receiptSettings);
  const paper = paperOverride || settings.defaultReportSize || cleanRs.paperSize || 'a4';
  const lang: BillLanguageMode = cleanRs.billLanguage || 'mixed';
  const L = getBillLabels(lang);
  const hasNegative = purchase.items.some((it) => it.quantity < 0);
  const cols = resolveActiveColumns(cleanRs, paper);
  const hasBarcodeCol = cols.some((c) => c.key === 'barcode');

  const headHtml = cols
    .map((c) => {
      const label =
        c.key === 'unitPrice'
          ? lang === 'urdu' ? 'خرید ریٹ' : 'Unit Cost'
          : L.colLabel(c);
      const alignClass =
        c.key === 'qty' || c.key === 'serial'
          ? 'text-center'
          : c.key === 'unitPrice' || c.key === 'discount' || c.key === 'tax' || c.key === 'total'
          ? 'text-right'
          : L.isRtl
          ? 'text-right'
          : '';
      return `<th class="${alignClass} ${L.isRtl ? 'font-urdu' : ''}" style="width:${c.widthPct}%;">${escapeHtml(label)}</th>`;
    })
    .join('');

  const rows = purchase.items
    .map((it, idx) => {
      const isNeg = it.quantity < 0;
      const cells = cols
        .map((c) => {
          switch (c.key) {
            case 'serial':
              return `<td class="text-center num"><span class="ltr-num">${idx + 1}</span></td>`;
            case 'name':
              return `<td>
                <strong style="color:#000000;">${escapeHtml(it.productName)}</strong>
                ${!hasBarcodeCol && it.barcode ? `<div class="item-code">Code: ${escapeHtml(it.barcode)}</div>` : ''}
                ${isNeg ? `<div style="font-size:9px;font-weight:900;color:#991b1b;">STOCK DEDUCTION (${it.quantity})</div>` : ''}
              </td>`;
            case 'barcode':
              return `<td class="item-code"><span class="ltr-num">${escapeHtml(it.barcode || '-')}</span></td>`;
            case 'itemCode':
              return `<td class="item-code"><span class="ltr-num">${escapeHtml(it.productId || '-')}</span></td>`;
            case 'qty':
              return `<td class="text-center num" style="${isNeg ? 'color:#991b1b;font-weight:900;' : ''}"><span class="ltr-num">${it.quantity}</span></td>`;
            case 'unitPrice':
              return `<td class="text-right num"><span class="ltr-num">${formatRs(it.purchaseCost)}</span></td>`;
            case 'discount':
              return `<td class="text-right num"><span class="ltr-num">${formatRs(it.discount || 0)}</span></td>`;
            case 'tax':
              return `<td class="text-right num"><span class="ltr-num">${formatRs(it.vat ?? it.tax ?? 0)}</span></td>`;
            case 'total':
            default:
              return `<td class="text-right num" style="${isNeg ? 'color:#991b1b;font-weight:900;' : ''}"><span class="ltr-num">${formatRs(it.lineTotal)}</span></td>`;
          }
        })
        .join('');
      return `<tr style="${isNeg ? 'background:#fff5f5;' : ''}">${cells}</tr>`;
    })
    .join('');

  const body = `
    ${buildPermanentSoftwareOwnerHeaderHtml(paper)}
    ${buildMartIdentitySubheaderHtml(
      branding,
      hasNegative
        ? 'PURCHASE / STOCK ADJUSTMENT INVOICE'
        : cleanRs.documentTitles?.purchase || DEFAULT_BILL_DOCUMENT_TITLES.purchase,
      paper,
      cleanRs,
      undefined,
      hasNegative ? undefined : 'purchase'
    )}

    <div class="meta-grid avoid-break ${L.isRtl ? 'rtl-block font-urdu' : ''}" ${L.isRtl ? 'dir="rtl" lang="ur"' : ''}>
      <div><div class="meta-label">Purchase Invoice #</div><div class="meta-value ltr-num">${escapeHtml(purchase.purchaseInvoiceNo)}</div></div>
      <div><div class="meta-label">Purchase Date</div><div class="meta-value ltr-num">${escapeHtml(purchase.purchaseDate)}</div></div>
      <div><div class="meta-label">${escapeHtml(L.supplier)}</div><div class="meta-value">${escapeHtml(purchase.supplierName)}</div></div>
      <div><div class="meta-label">Supplier Ref #</div><div class="meta-value ltr-num">${escapeHtml(purchase.supplierInvoiceNo || purchase.refNo || 'N/A')}</div></div>
      ${purchase.userName ? `<div><div class="meta-label">Entered By</div><div class="meta-value">${escapeHtml(purchase.userName)}</div></div>` : ''}
      ${purchase.editBy ? `<div><div class="meta-label">Edited By</div><div class="meta-value">${escapeHtml(purchase.editBy)}</div></div>` : ''}
    </div>

    <table ${L.isRtl ? 'dir="rtl"' : ''}>
      <thead>
        <tr>${headHtml}</tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>

    <div class="summary-box avoid-break ${L.isRtl ? 'rtl-block font-urdu' : ''}" ${L.isRtl ? 'dir="rtl" lang="ur"' : ''}>
      <div class="summary-row"><span>Total Items / Net Qty:</span><span class="num ltr-num">${purchase.items.length} / ${purchase.items.reduce((s, i) => s + i.quantity, 0)}</span></div>
      <div class="summary-row"><span>${escapeHtml(L.subtotal)}</span><span class="num ltr-num">${formatRs(purchase.subtotal)}</span></div>
      <div class="summary-row"><span>${escapeHtml(L.discount)}</span><span class="num ltr-num">-${formatRs(purchase.totalDiscount || 0)}</span></div>
      <div class="summary-row"><span>${escapeHtml(L.tax)}</span><span class="num ltr-num">${formatRs(purchase.totalTax || 0)}</span></div>
      <div class="summary-row grand-row"><span>${escapeHtml(L.grandTotal)}</span><span class="num ltr-num">${formatRs(purchase.grandTotal)}</span></div>
      <div class="summary-row"><span>${escapeHtml(L.paymentMethod)}</span><span class="num">${escapeHtml(String(purchase.paymentMethod || 'CASH').toUpperCase())}</span></div>
      <div class="summary-row"><span>${escapeHtml(L.paidAmount)}</span><span class="num ltr-num">${formatRs(purchase.amountPaid)}</span></div>
      <div class="summary-row"><span>Remaining Payable:</span><span class="num ltr-num">${formatRs(purchase.remainingBalance)}</span></div>
      ${purchase.notes ? `<div style="margin-top:6px;font-size:10px;color:#000000;"><strong>Notes:</strong> ${escapeHtml(purchase.notes)}</div>` : ''}
    </div>

    ${buildUnifiedPrintFooterHtml(paper, {
      barcodeText: cleanRs.showBarcode ? purchase.purchaseInvoiceNo : undefined,
      extraLine: 'Purchase Stock Reconciliation Voucher',
      receiptSettings: cleanRs,
      branding,
    })}
  `;

  return buildPrintableHtmlDocument(body, {
    paperSize: paper,
    title: `Purchase ${purchase.purchaseInvoiceNo}`,
    receiptSettings: cleanRs,
  });
}

export async function printPurchaseInvoice(
  purchase: PurchaseTransaction,
  branding?: StoreBranding,
  paperOverride?: PrinterPaperSize,
  receiptSettings?: ReceiptSettings | null
): Promise<PrintExecutionResult> {
  const soft = getCachedSoftwareOwnerProfile();
  const cleanRs = resolveEffectiveSettings(receiptSettings);
  const mart = resolveSavedMartMeta(branding, cleanRs);
  const escLines = [
    soft.softwareName.toUpperCase(),
    `Owner: ${soft.ownerName}`,
    `WA: ${soft.whatsappNumber} | Mob: ${soft.mobileNumber}`,
    '--------------------------------',
    mart.martName,
    mart.martTagline || soft.martSubtitleDefault,
    cleanRs.documentTitles?.purchase || 'PURCHASE INVOICE',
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
    buildPurchaseInvoiceHtml(purchase, branding, paperOverride, cleanRs),
    escLines
  );
}

// ============================================================================
// 3. PURCHASE RETURN RECEIPT & REPORT
// ============================================================================
export function buildPurchaseReturnReceiptHtml(
  ret: PurchaseReturn,
  branding?: StoreBranding,
  paperOverride?: PrinterPaperSize,
  receiptSettings?: ReceiptSettings | null
): string {
  const settings = loadPrinterSettings();
  const cleanRs = resolveEffectiveSettings(receiptSettings);
  const paper = paperOverride || settings.defaultReportSize || cleanRs.paperSize || 'a4';
  const lang: BillLanguageMode = cleanRs.billLanguage || 'mixed';
  const L = getBillLabels(lang);

  const rows = ret.items
    .map(
      (it, idx) => `
      <tr>
        <td class="text-center"><span class="ltr-num">${idx + 1}</span></td>
        <td><strong>${escapeHtml(it.productName)}</strong>${it.reason ? `<div class="item-code">Reason: ${escapeHtml(it.reason)}</div>` : ''}</td>
        <td class="text-center num"><span class="ltr-num">${it.quantity}</span></td>
        <td class="text-right num"><span class="ltr-num">${formatRs(it.purchasePrice)}</span></td>
        <td class="text-right num"><span class="ltr-num">${formatRs(it.lineTotal)}</span></td>
      </tr>`
    )
    .join('');

  const body = `
    ${buildPermanentSoftwareOwnerHeaderHtml(paper)}
    ${buildMartIdentitySubheaderHtml(
      branding,
      cleanRs.documentTitles?.purchaseReturn || DEFAULT_BILL_DOCUMENT_TITLES.purchaseReturn,
      paper,
      cleanRs,
      undefined,
      'purchaseReturn'
    )}
    <div class="meta-grid ${L.isRtl ? 'rtl-block font-urdu' : ''}" ${L.isRtl ? 'dir="rtl" lang="ur"' : ''}>
      <div><div class="meta-label">${escapeHtml(L.returnNo)}</div><div class="meta-value ltr-num">${escapeHtml(ret.returnNumber)}</div></div>
      <div><div class="meta-label">${escapeHtml(L.dateTime)}</div><div class="meta-value ltr-num">${escapeHtml(ret.date)}</div></div>
      <div><div class="meta-label">${escapeHtml(L.supplier)}</div><div class="meta-value">${escapeHtml(ret.supplierName)}</div></div>
      <div><div class="meta-label">Orig Purchase #</div><div class="meta-value ltr-num">${escapeHtml(ret.originalInvoiceNumber || 'N/A')}</div></div>
    </div>
    <table ${L.isRtl ? 'dir="rtl"' : ''}>
      <thead>
        <tr><th class="text-center">#</th><th>${lang === 'urdu' ? 'نام اشیاء' : 'Product'}</th><th class="text-center">${lang === 'urdu' ? 'واپسی تعداد' : 'Returned Qty'}</th><th class="text-right">${lang === 'urdu' ? 'خرید ریٹ' : 'Cost Price'}</th><th class="text-right">${lang === 'urdu' ? 'کل رقم' : 'Refund Total'}</th></tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>
    <div class="summary-box avoid-break ${L.isRtl ? 'rtl-block font-urdu' : ''}" ${L.isRtl ? 'dir="rtl" lang="ur"' : ''}>
      <div class="summary-row"><span>Settlement Method:</span><span class="num">${ret.refundType === 'reduce_payable' ? 'Reduce Supplier Payable' : 'Cash Refund Received'}</span></div>
      <div class="summary-row grand-row"><span>${lang === 'urdu' ? 'کل واپسی رقم:' : 'TOTAL RETURN AMOUNT:'}</span><span class="ltr-num">${formatRs(Number(ret.totalRefund || 0))}</span></div>
      ${ret.notes ? `<div style="margin-top:4px;font-size:10px;">Notes: ${escapeHtml(ret.notes)}</div>` : ''}
    </div>
    ${buildUnifiedPrintFooterHtml(paper, {
      customMessage: 'Purchase Return Stock Deduction Receipt',
      receiptSettings: cleanRs,
      branding,
    })}
  `;

  return buildPrintableHtmlDocument(body, {
    paperSize: paper,
    title: `Purchase Return ${ret.returnNumber}`,
    receiptSettings: cleanRs,
  });
}

export async function printPurchaseReturnReceipt(
  ret: PurchaseReturn,
  branding?: StoreBranding,
  paperOverride?: PrinterPaperSize,
  receiptSettings?: ReceiptSettings | null
): Promise<PrintExecutionResult> {
  const cleanRs = resolveEffectiveSettings(receiptSettings);
  const soft = getCachedSoftwareOwnerProfile();
  const mart = resolveSavedMartMeta(branding, cleanRs);

  const escLines = [
    soft.softwareName,
    `Software Owner: ${soft.ownerName}`,
    `WhatsApp: ${soft.whatsappNumber} | Contact: ${soft.mobileNumber}`,
    mart.martName,
    mart.martTagline || soft.martSubtitleDefault,
    cleanRs.documentTitles?.purchaseReturn || 'PURCHASE RETURN RECEIPT',
    `Return #: ${ret.returnNumber}`,
    `Date: ${ret.date}`,
    `Supplier: ${ret.supplierName}`,
    '--------------------------------',
    ...(ret.items || []).map((it) => `${it.productName.slice(0, 18)} x${it.quantity} = ${(Number(it.lineTotal) || 0).toFixed(0)}`),
    '--------------------------------',
    `Total Return: Rs. ${(Number(ret.totalRefund) || 0).toFixed(0)}`,
  ];

  return executeThermalOrHtmlPrint(
    buildPurchaseReturnReceiptHtml(ret, branding, paperOverride, cleanRs),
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
    ${buildPermanentSoftwareOwnerHeaderHtml('a4')}
    ${buildMartIdentitySubheaderHtml(branding, 'PURCHASE RETURNS REGISTER', 'a4')}
    <table>
      <thead>
        <tr><th class="text-center">#</th><th>Return #</th><th>Date</th><th>Supplier</th><th>Orig Bill</th><th class="text-center">Items Qty</th><th class="text-right">Total Amount</th></tr>
      </thead>
      <tbody>${rows || '<tr><td colspan="7" class="text-center">No purchase returns recorded</td></tr>'}</tbody>
      <tfoot>
        <tr><td colspan="6" class="text-right">TOTAL PURCHASE RETURNS (${returns.length})</td><td class="text-right num">${formatRs(totalRefund)}</td></tr>
      </tfoot>
    </table>
    ${buildUnifiedPrintFooterHtml('a4', {
      extraLine: `Printed ${new Date().toLocaleString('en-PK')}`,
    })}
  `;
  return printHtmlDocument(buildPrintableHtmlDocument(body, { paperSize: 'a4', title: 'Purchase Returns Report' }));
}

// ============================================================================
// 4. CUSTOMER UDHAAR LEDGER (INDIVIDUAL & ALL CUSTOMERS)
// ============================================================================
export async function printCustomerLedgerReport(
  customer: Customer,
  entries: CustomerLedgerEntry[],
  branding?: StoreBranding,
  receiptSettings?: ReceiptSettings | null
): Promise<PrintExecutionResult> {
  const cleanRs = resolveEffectiveSettings(receiptSettings);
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
    ${buildPermanentSoftwareOwnerHeaderHtml('a4')}
    ${buildMartIdentitySubheaderHtml(
      branding,
      cleanRs.documentTitles?.customerReceipt || 'CUSTOMER UDHAAR LEDGER (کھاتہ بیان)',
      'a4',
      cleanRs,
      undefined,
      'customerReceipt'
    )}
    <div class="meta-grid">
      <div><div class="meta-label">Customer Name</div><div class="meta-value">${escapeHtml(customer.name)}${customer.id ? ` (${escapeHtml(customer.id)})` : ''}</div></div>
      <div><div class="meta-label">Phone</div><div class="meta-value">${escapeHtml(customer.phone || 'N/A')}</div></div>
      <div><div class="meta-label">Opening Balance</div><div class="meta-value">${formatRs(customer.previousBalance || 0)}</div></div>
      <div><div class="meta-label">Current Receivable</div><div class="meta-value">${formatRs(running)}</div></div>
    </div>
    <table>
      <thead>
        <tr><th class="text-center">#</th><th>Date</th><th>Details</th><th class="text-right">Udhaar (+)</th><th class="text-right">Recovery (-)</th><th class="text-right">Balance</th></tr>
      </thead>
      <tbody>${rows || '<tr><td colspan="6" class="text-center">No transactions recorded</td></tr>'}</tbody>
      <tfoot>
        <tr>
          <td colspan="3" class="text-right">TOTALS</td>
          <td class="text-right num">${formatRs(totalCredit)}</td>
          <td class="text-right num">${formatRs(totalDebit)}</td>
          <td class="text-right num">${formatRs(running)}</td>
        </tr>
      </tfoot>
    </table>
    ${buildUnifiedPrintFooterHtml('a4', {
      extraLine: `Printed ${new Date().toLocaleString('en-PK')}`,
      receiptSettings: cleanRs,
      branding,
    })}
  `;
  return printHtmlDocument(
    buildPrintableHtmlDocument(body, {
      paperSize: 'a4',
      title: `Customer Ledger - ${customer.name}`,
      receiptSettings: cleanRs,
    })
  );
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
        <td><strong>${escapeHtml(c.name)}</strong>${c.id ? `<div class="item-code">${escapeHtml(c.id)}</div>` : ''}</td>
        <td>${escapeHtml(c.phone || '-')}</td>
        <td class="text-right num">${formatRs(c.previousBalance || 0)}</td>
        <td class="text-right num">${formatRs(c.totalCredit)}</td>
        <td class="text-right num">${formatRs(c.totalDebit)}</td>
        <td class="text-right num">${formatRs(c.currentBalance)}</td>
      </tr>`
    )
    .join('');

  const body = `
    ${buildPermanentSoftwareOwnerHeaderHtml('a4')}
    ${buildMartIdentitySubheaderHtml(branding, 'ALL CUSTOMERS UDHAAR SUMMARY', 'a4')}
    <table>
      <thead>
        <tr><th class="text-center">#</th><th>Customer Name</th><th>Phone</th><th class="text-right">Opening</th><th class="text-right">Total Udhaar</th><th class="text-right">Recovered</th><th class="text-right">Net Balance</th></tr>
      </thead>
      <tbody>${rows || '<tr><td colspan="7" class="text-center">No customer accounts found</td></tr>'}</tbody>
      <tfoot>
        <tr><td colspan="6" class="text-right">TOTAL MARKET RECEIVABLE (${customers.length} Customers)</td><td class="text-right num">${formatRs(grandTotalBalance)}</td></tr>
      </tfoot>
    </table>
    ${buildUnifiedPrintFooterHtml('a4', {
      extraLine: `Printed ${new Date().toLocaleString('en-PK')}`,
    })}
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
    ${buildPermanentSoftwareOwnerHeaderHtml('a4')}
    ${buildMartIdentitySubheaderHtml(branding, 'SUPPLIER LEDGER STATEMENT', 'a4')}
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
      <tbody>${rows || '<tr><td colspan="7" class="text-center">No transactions recorded</td></tr>'}</tbody>
      <tfoot>
        <tr>
          <td colspan="4" class="text-right">TOTALS</td>
          <td class="text-right num">${formatRs(totalCredit)}</td>
          <td class="text-right num">${formatRs(totalDebit)}</td>
          <td class="text-right num">${formatRs(currentPayable)}</td>
        </tr>
      </tfoot>
    </table>
    ${buildUnifiedPrintFooterHtml('a4', {
      extraLine: `Printed ${new Date().toLocaleString('en-PK')}`,
    })}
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
    ${buildPermanentSoftwareOwnerHeaderHtml('a4')}
    ${buildMartIdentitySubheaderHtml(branding, 'ALL SUPPLIERS PAYABLES REPORT', 'a4')}
    <table>
      <thead>
        <tr><th class="text-center">#</th><th>Supplier Name</th><th>Phone</th><th>City</th><th class="text-right">Net Payable</th></tr>
      </thead>
      <tbody>${rows || '<tr><td colspan="5" class="text-center">No suppliers found</td></tr>'}</tbody>
      <tfoot>
        <tr><td colspan="4" class="text-right">TOTAL PAYABLE BALANCE</td><td class="text-right num">${formatRs(total)}</td></tr>
      </tfoot>
    </table>
    ${buildUnifiedPrintFooterHtml('a4', {
      extraLine: `Printed ${new Date().toLocaleString('en-PK')}`,
    })}
  `;
  return printHtmlDocument(buildPrintableHtmlDocument(body, { paperSize: 'a4', title: 'All Suppliers Report' }));
}

// ============================================================================
// 5B. BANK LEDGER & MOBILE WALLET LEDGER REPORT
// ============================================================================
export interface AccountLedgerPrintParams {
  ledgerType: 'bank' | 'wallet';
  accountName: string;
  accountDetails?: string;
  dateFilterLabel?: string;
  openingBalance: number;
  totalReceived: number;
  totalPaid: number;
  transferIn: number;
  transferOut: number;
  closingBalance: number;
  entries: Array<{
    date: string;
    time?: string;
    details: string;
    category?: string;
    direction: 'in' | 'out';
    amount: number;
    runningBalance?: number;
  }>;
  branding?: StoreBranding;
}

export async function printAccountLedgerReport(
  params: AccountLedgerPrintParams
): Promise<PrintExecutionResult> {
  const docBadge =
    params.ledgerType === 'bank'
      ? `BANK LEDGER STATEMENT (${params.accountName.toUpperCase()})`
      : `MOBILE WALLET LEDGER STATEMENT (${params.accountName.toUpperCase()})`;

  const rowsHtml = params.entries.length
    ? params.entries
        .map((e, idx) => {
          const rec = e.direction === 'in' ? formatRs(e.amount) : '—';
          const paid = e.direction === 'out' ? formatRs(e.amount) : '—';
          const bal =
            e.runningBalance !== undefined ? formatRs(e.runningBalance) : '—';
          return `
            <tr>
              <td class="text-center">${idx + 1}</td>
              <td class="num">${escapeHtml(e.date)}${e.time ? `<div class="item-code">${escapeHtml(e.time)}</div>` : ''}</td>
              <td><strong>${escapeHtml(e.details)}</strong>${e.category ? `<div class="item-code">${escapeHtml(e.category)}</div>` : ''}</td>
              <td class="text-right num">${rec}</td>
              <td class="text-right num">${paid}</td>
              <td class="text-right num"><strong>${bal}</strong></td>
            </tr>`;
        })
        .join('')
    : `<tr><td colspan="6" class="text-center">No ledger entries in selected period</td></tr>`;

  const subtitleParts = [
    params.accountDetails || '',
    params.dateFilterLabel || 'Complete History',
  ]
    .filter(Boolean)
    .join(' · ');

  const body = `
    ${buildPermanentSoftwareOwnerHeaderHtml('a4')}
    ${buildMartIdentitySubheaderHtml(params.branding, docBadge, 'a4', undefined, subtitleParts)}
    <div class="meta-grid avoid-break">
      <div><div class="meta-label">Opening Balance</div><div class="meta-value num">${formatRs(params.openingBalance)}</div></div>
      <div><div class="meta-label">Total Received (+)</div><div class="meta-value num">${formatRs(params.totalReceived)}</div></div>
      <div><div class="meta-label">Total Paid (−)</div><div class="meta-value num">${formatRs(params.totalPaid)}</div></div>
      <div><div class="meta-label">Closing Balance</div><div class="meta-value num">${formatRs(params.closingBalance)}</div></div>
    </div>
    ${
      params.transferIn > 0 || params.transferOut > 0
        ? `<div class="summary-box avoid-break" style="margin-bottom:8px;">
            <div class="summary-row"><span>Transfers / Deposits In (+):</span><span class="num">${formatRs(params.transferIn)}</span></div>
            <div class="summary-row"><span>Cash Withdrawals / Transfers Out (−):</span><span class="num">${formatRs(params.transferOut)}</span></div>
          </div>`
        : ''
    }
    <table>
      <thead>
        <tr>
          <th class="text-center">#</th>
          <th>Date &amp; Time</th>
          <th>Transaction Details</th>
          <th class="text-right">Received / In (+)</th>
          <th class="text-right">Paid / Out (−)</th>
          <th class="text-right">Running Balance</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
      <tfoot>
        <tr>
          <td colspan="3" class="text-right">TOTALS (${params.entries.length} Entries)</td>
          <td class="text-right num">${formatRs(params.totalReceived)}</td>
          <td class="text-right num">${formatRs(params.totalPaid)}</td>
          <td class="text-right num">${formatRs(params.closingBalance)}</td>
        </tr>
      </tfoot>
    </table>
    <div class="summary-box avoid-break">
      <div class="summary-row grand-row">
        <span>CLOSING ACCOUNT BALANCE (${escapeHtml(params.accountName)}):</span>
        <span>${formatRs(params.closingBalance)}</span>
      </div>
    </div>
    ${buildUnifiedPrintFooterHtml('a4', {
      extraLine: `Printed ${new Date().toLocaleString('en-PK')}`,
    })}
  `;

  return printHtmlDocument(
    buildPrintableHtmlDocument(body, {
      paperSize: 'a4',
      title: `${params.ledgerType === 'bank' ? 'Bank' : 'Mobile Wallet'} Ledger - ${params.accountName}`,
    })
  );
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
    ${buildPermanentSoftwareOwnerHeaderHtml('a4')}
    ${buildMartIdentitySubheaderHtml(branding, `DAILY HISAB REGISTER — ${monthLabel}`, 'a4')}
    <table style="font-size:9px;">
      <thead>
        <tr>
          <th class="text-center">Date</th>
          <th class="text-right">Opening Cash</th>
          <th class="text-right">Today Sale (+)</th>
          <th class="text-right">Credit Recovery (+)</th>
          <th class="text-right">Bank Received (+)</th>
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
    ${buildUnifiedPrintFooterHtml('a4', {
      extraLine: `Printed ${new Date().toLocaleString('en-PK')}`,
    })}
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
    ${buildPermanentSoftwareOwnerHeaderHtml('a4')}
    ${buildMartIdentitySubheaderHtml(branding, `EXPENSES REPORT (${filterLabel})`, 'a4')}
    <table>
      <thead>
        <tr><th class="text-center">#</th><th>Date</th><th>Category</th><th>Description</th><th>Paid To</th><th class="text-center">Method</th><th class="text-right">Amount</th></tr>
      </thead>
      <tbody>${rows || '<tr><td colspan="7" class="text-center">No expenses recorded</td></tr>'}</tbody>
      <tfoot>
        <tr><td colspan="6" class="text-right">TOTAL EXPENSES (${expenses.length} Entries)</td><td class="text-right num">${formatRs(total)}</td></tr>
      </tfoot>
    </table>
    ${buildUnifiedPrintFooterHtml('a4', {
      extraLine: `Printed ${new Date().toLocaleString('en-PK')}`,
    })}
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
        <td><strong>${escapeHtml(p.name)}</strong>${p.barcode ? `<div class="item-code">${escapeHtml(p.barcode)}</div>` : ''}</td>
        <td>${escapeHtml(p.category)}</td>
        <td class="text-center num">${p.stock} ${escapeHtml(p.unit || 'Pcs')}</td>
        <td class="text-right num">${formatRs(p.costPrice)}</td>
        <td class="text-right num">${formatRs(p.price)}</td>
        <td class="text-right num">${formatRs(Math.max(0, p.stock) * p.costPrice)}</td>
      </tr>`
    )
    .join('');

  const body = `
    ${buildPermanentSoftwareOwnerHeaderHtml('a4')}
    ${buildMartIdentitySubheaderHtml(branding, `STOCK INVENTORY REPORT (${filterLabel})`, 'a4')}
    <div class="meta-grid">
      <div><div class="meta-label">Total Products</div><div class="meta-value">${products.length}</div></div>
      <div><div class="meta-label">Total Stock Units</div><div class="meta-value">${totalQty.toLocaleString()}</div></div>
      <div><div class="meta-label">Cost Valuation</div><div class="meta-value">${formatRs(totalCostVal)}</div></div>
      <div><div class="meta-label">Retail Valuation</div><div class="meta-value">${formatRs(totalSaleVal)}</div></div>
    </div>
    <table>
      <thead>
        <tr><th class="text-center">#</th><th>Product &amp; Barcode</th><th>Category</th><th class="text-center">Current Stock</th><th class="text-right">Cost Price</th><th class="text-right">Sale Price</th><th class="text-right">Stock Value</th></tr>
      </thead>
      <tbody>${rows || '<tr><td colspan="7" class="text-center">No products in inventory</td></tr>'}</tbody>
      <tfoot>
        <tr><td colspan="3" class="text-right">TOTALS</td><td class="text-center num">${totalQty}</td><td></td><td></td><td class="text-right num">${formatRs(totalCostVal)}</td></tr>
      </tfoot>
    </table>
    ${buildUnifiedPrintFooterHtml('a4', {
      extraLine: `Printed ${new Date().toLocaleString('en-PK')}`,
    })}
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
    ${buildPermanentSoftwareOwnerHeaderHtml('a4')}
    ${buildMartIdentitySubheaderHtml(branding, `COMPLETE PRODUCT CATALOG LIST (${products.length} ITEMS)`, 'a4')}
    <table>
      <thead>
        <tr><th class="text-center">#</th><th>Barcode / SKU</th><th>Product Name</th><th>Category</th><th class="text-center">Unit</th><th class="text-right">Cost Rate</th><th class="text-right">Sale Rate</th></tr>
      </thead>
      <tbody>${rows || '<tr><td colspan="7" class="text-center">No products listed</td></tr>'}</tbody>
    </table>
    ${buildUnifiedPrintFooterHtml('a4', {
      customMessage: `Product Price Catalog · ${new Date().toLocaleDateString('en-GB')}`,
    })}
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
        <td class="text-center">${escapeHtml(p.paymentMethod.toUpperCase())}</td>
        <td class="text-right num">${formatRs(p.grandTotal)}</td>
        <td class="text-right num">${formatRs(p.amountPaid)}</td>
        <td class="text-right num">${formatRs(p.remainingBalance)}</td>
      </tr>`
    )
    .join('');

  const body = `
    ${buildPermanentSoftwareOwnerHeaderHtml('a4')}
    ${buildMartIdentitySubheaderHtml(branding, `${params.reportTitle} (${params.dateLabel})`, 'a4')}
    <div class="meta-grid">
      <div><div class="meta-label">Total Sales</div><div class="meta-value">${formatRs(params.totalRevenue)}</div></div>
      <div><div class="meta-label">Purchase Spend</div><div class="meta-value">${formatRs(params.totalPurchaseSpend)}</div></div>
      <div><div class="meta-label">Cost of Goods</div><div class="meta-value">${formatRs(params.totalCogs)}</div></div>
      <div><div class="meta-label">Net Profit</div><div class="meta-value">${formatRs(params.netProfit)}</div></div>
    </div>

    <div class="section-heading">Sales Invoices (${params.transactions.length})</div>
    <table>
      <thead>
        <tr><th class="text-center">#</th><th>Invoice #</th><th>Date &amp; Time</th><th>Customer</th><th class="text-center">Payment</th><th class="text-right">Grand Total</th></tr>
      </thead>
      <tbody>${saleRows || '<tr><td colspan="6" class="text-center">No sales in selected period</td></tr>'}</tbody>
    </table>

    <div class="section-heading">Purchase Invoices (${params.purchases.length})</div>
    <table>
      <thead>
        <tr><th class="text-center">#</th><th>Purchase Inv #</th><th>Date</th><th>Supplier</th><th class="text-center">Method</th><th class="text-right">Grand Total</th><th class="text-right">Paid</th><th class="text-right">Payable</th></tr>
      </thead>
      <tbody>${purchaseRows || '<tr><td colspan="8" class="text-center">No purchases recorded</td></tr>'}</tbody>
    </table>

    <div class="summary-box avoid-break">
      <div class="summary-row"><span>Gross Revenue:</span><span class="num">${formatRs(params.totalRevenue)}</span></div>
      <div class="summary-row"><span>Sales Refunds:</span><span class="num">-${formatRs(params.totalRefunds)}</span></div>
      <div class="summary-row"><span>Gross Profit:</span><span class="num">${formatRs(params.grossProfit)}</span></div>
      <div class="summary-row grand-row"><span>NET BUSINESS PROFIT:</span><span>${formatRs(params.netProfit)}</span></div>
    </div>
    ${buildUnifiedPrintFooterHtml('a4', {
      extraLine: `Printed ${new Date().toLocaleString('en-PK')}`,
    })}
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
    ${buildPermanentSoftwareOwnerHeaderHtml('a4')}
    ${buildMartIdentitySubheaderHtml(branding, 'STAFF DIRECTORY & PAYROLL SUMMARY', 'a4')}
    <table>
      <thead>
        <tr><th class="text-center">#</th><th>EMP ID</th><th>Name</th><th>Role</th><th>Shift</th><th>Phone</th><th class="text-right">Monthly Salary</th></tr>
      </thead>
      <tbody>${rows || '<tr><td colspan="7" class="text-center">No staff records found</td></tr>'}</tbody>
      <tfoot>
        <tr><td colspan="6" class="text-right">TOTAL MONTHLY PAYROLL (${staffList.length} Staff)</td><td class="text-right num">${formatRs(totalPayroll)}</td></tr>
      </tfoot>
    </table>
    ${buildUnifiedPrintFooterHtml('a4', {
      extraLine: `Printed ${new Date().toLocaleString('en-PK')}`,
    })}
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
    : `<tr><td colspan="5" class="text-center">No salary payments recorded yet.</td></tr>`;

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
    : `<tr><td colspan="5" class="text-center">No attendance records logged yet.</td></tr>`;

  const safePhoto =
    typeof staff.photoUrl === 'string' &&
    (staff.photoUrl.startsWith('data:image/') || staff.photoUrl.startsWith('https://') || staff.photoUrl.startsWith('/'))
      ? staff.photoUrl
      : '';

  const body = `
    ${buildPermanentSoftwareOwnerHeaderHtml('a4')}
    ${buildMartIdentitySubheaderHtml(branding, 'INDIVIDUAL EMPLOYEE PROFILE & PAYROLL', 'a4')}

    <div class="avoid-break" style="display:flex;align-items:center;justify-content:space-between;gap:14px;padding:10px 12px;border:1.5px solid #000000;border-top:2.5px solid #b45309;border-radius:6px;background:#ffffff;margin-bottom:10px;">
      <div style="display:flex;align-items:center;gap:12px;">
        ${
          safePhoto
            ? `<img src="${escapeHtml(safePhoto)}" alt="${escapeHtml(staff.name)}" style="width:58px;height:58px;object-fit:cover;border-radius:8px;border:1.5px solid #b45309;" />`
            : `<div style="width:58px;height:58px;border-radius:8px;background:#fffbeb;color:#000000;border:1.5px solid #b45309;display:flex;align-items:center;justify-content:center;font-weight:900;font-size:18px;">${escapeHtml(staff.name.slice(0, 2).toUpperCase())}</div>`
        }
        <div>
          <div style="font-family:monospace;font-size:10px;font-weight:900;color:#78350f;">${escapeHtml(staff.employeeId)} · ${escapeHtml(staff.accountStatus.toUpperCase())}</div>
          <div style="font-size:16px;font-weight:900;color:#000000;">${escapeHtml(staff.name)}</div>
          <div style="font-size:11px;color:#000000;">${escapeHtml(staff.role)} · ${escapeHtml(staff.department)} · ${escapeHtml(staff.shift)} Shift</div>
        </div>
      </div>
      <div style="text-align:right;">
        <div class="meta-label">Monthly Base Salary</div>
        <div style="font-size:16px;font-weight:900;color:#000000;" class="num">${formatRs(staff.salary)}</div>
        <div style="font-size:10px;color:#334155;">Joined: ${escapeHtml(staff.joiningDate || '—')}</div>
      </div>
    </div>

    <div class="meta-grid avoid-break">
      <div><div class="meta-label">Phone Number</div><div class="meta-value">${escapeHtml(staff.phone || '—')}</div></div>
      <div><div class="meta-label">Login Username</div><div class="meta-value" style="font-family:monospace;">${escapeHtml(staff.username || '—')}</div></div>
      <div><div class="meta-label">Address</div><div class="meta-value">${escapeHtml(staff.address || '—')}</div></div>
      <div><div class="meta-label">Total Salary Paid</div><div class="meta-value num">${formatRs(totalPaid)}</div></div>
    </div>

    <div class="avoid-break" style="margin-bottom:10px;padding:8px 10px;border:1.5px solid #000000;border-left:4px solid #b45309;border-radius:5px;">
      <div style="font-size:10.5px;font-weight:900;color:#000000;text-transform:uppercase;margin-bottom:4px;">Module Access Permissions</div>
      <div style="font-size:10.5px;margin-bottom:3px;"><strong>Allowed (${enabledModules.length}):</strong> ${escapeHtml(enabledModules.join(', ') || 'None')}</div>
      <div style="font-size:10.5px;color:#334155;margin-bottom:3px;"><strong>Restricted (${restrictedModules.length}):</strong> ${escapeHtml(restrictedModules.join(', ') || 'None')}</div>
      <div style="font-size:10px;color:#000000;">
        View Cost &amp; Profit: <strong>${perms.canViewCostAndProfit ? 'Yes' : 'No'}</strong> ·
        Edit Price: <strong>${perms.canEditPrice ? 'Yes' : 'No'}</strong> ·
        Apply Discounts: <strong>${perms.canGiveDiscount ? 'Yes' : 'No'}</strong> ·
        Delete Items: <strong>${perms.canDeleteItems ? 'Yes' : 'No'}</strong>
      </div>
    </div>

    <div class="section-heading avoid-break">
      Attendance Summary (Present: ${presentCount} · Absent: ${absentCount} · Leave: ${leaveCount} · Half Day: ${halfDayCount})
    </div>
    <table>
      <thead>
        <tr><th class="text-center">#</th><th>Date</th><th>Status</th><th>Check In</th><th>Check Out</th></tr>
      </thead>
      <tbody>${attendanceRows}</tbody>
    </table>

    <div class="section-heading avoid-break">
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
    ${buildUnifiedPrintFooterHtml('a4', {
      extraLine: `Printed ${new Date().toLocaleString('en-PK')}`,
    })}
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
  branding?: StoreBranding,
  receiptSettings?: ReceiptSettings | null
): Promise<PrintExecutionResult> {
  const cleanRs = resolveEffectiveSettings(receiptSettings);
  const paper = settings.defaultReceiptSize || cleanRs.paperSize || '80mm';
  const soft = getCachedSoftwareOwnerProfile();
  const storeName = cleanRs.storeName || branding?.storeName || 'WAQAS MART';
  const widthChars = paper === '58mm' ? 32 : 46;
  const ruler = Array.from({ length: widthChars }, (_, idx) => ((idx + 1) % 10)).join('');
  const divider = '-'.repeat(widthChars);

  const html = buildPrintableHtmlDocument(
    `
    ${buildPermanentSoftwareOwnerHeaderHtml(paper)}
    ${buildMartIdentitySubheaderHtml(
      branding,
      `THERMAL TEST PRINT (${paper.toUpperCase()})`,
      paper,
      cleanRs,
      undefined,
      'sale'
    )}
    <div class="summary-box">
      <div class="summary-row"><span>Status:</span><strong>READY FOR PRINTING</strong></div>
      <div class="summary-row"><span>Printer Mode:</span><strong>${escapeHtml(settings.connectionType.toUpperCase())}</strong></div>
      <div class="summary-row"><span>Selected Printer:</span><strong>${escapeHtml(settings.printerName)}</strong></div>
      <div class="summary-row"><span>Paper Width:</span><strong>${escapeHtml(paper.toUpperCase())}</strong></div>
      <div class="summary-row"><span>Time:</span><strong>${new Date().toLocaleString('en-PK')}</strong></div>
    </div>
    <div style="margin-top:6px;font-family:monospace;font-size:9px;text-align:center;word-break:break-all;font-weight:900;">
      ${ruler}
    </div>
    ${buildUnifiedPrintFooterHtml(paper, {
      customMessage: `Alignment & Width Check (${paper.toUpperCase()})`,
      receiptSettings: cleanRs,
      branding,
    })}
    `,
    { paperSize: paper, title: 'WAQAS POS Test Print', receiptSettings: cleanRs }
  );

  const escLines = [
    soft.softwareName,
    `Software Owner: ${soft.ownerName}`,
    `WhatsApp: ${soft.whatsappNumber} | Contact: ${soft.mobileNumber}`,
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
    ${buildPermanentSoftwareOwnerHeaderHtml('a4')}
    ${buildMartIdentitySubheaderHtml(
      {
        storeName: payment.shopName,
        primaryName: payment.shopName,
        accentName: 'MART',
        subtitle: 'Official Mart Subscription Payment Receipt',
      },
      `SUBSCRIPTION RECEIPT #${payment.receiptNumber}`,
      'a4'
    )}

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
          <td class="text-right num"><strong>${formatRs(payment.amountPaid)}</strong></td>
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
      <div class="summary-row"><span>Payment Status:</span><strong>${escapeHtml((payment.status || 'paid').toUpperCase())}</strong></div>
      <div class="summary-row"><span>Confirmed By:</span><strong>${escapeHtml(payment.confirmedBy || 'Master Admin')}</strong></div>
      ${payment.transactionReference ? `<div class="summary-row"><span>Reference #:</span><strong>${escapeHtml(payment.transactionReference)}</strong></div>` : ''}
      ${payment.notes ? `<div class="summary-row"><span>Notes:</span><span>${escapeHtml(payment.notes)}</span></div>` : ''}
    </div>

    ${buildUnifiedPrintFooterHtml('a4', {
      customMessage: 'Keep this official subscription receipt for your records.',
    })}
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
      return 'background:#ffffff;color:#000000;border:1.5px solid #000000;';
    case 'urgent':
    case 'low_stock':
      return 'background:#fffbeb;color:#000000;border:1.5px solid #b45309;';
    case 'expiring_soon':
    case 'running_low':
      return 'background:#fffbeb;color:#78350f;border:1px solid #b45309;';
    case 'safe':
    case 'adequate':
      return 'background:#ffffff;color:#000000;border:1px solid #94a3b8;';
    default:
      return 'background:#ffffff;color:#000000;border:1px solid #cbd5e1;';
  }
}

function buildAlertStoreHeaderHtml(
  branding: StoreBranding | undefined,
  reportTitle: string,
  subtitle: string
): string {
  return `
    ${buildPermanentSoftwareOwnerHeaderHtml('a4')}
    ${buildMartIdentitySubheaderHtml(branding, reportTitle, 'a4', undefined, subtitle)}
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
      ? `<tr><td colspan="12" class="text-center" style="padding:18px;">No matching expiry batches found.</td></tr>`
      : rows
          .map(
            (r, idx) => `
          <tr>
            <td class="text-center num">${idx + 1}</td>
            <td><strong>${escapeHtml(r.productName)}</strong><div class="item-code">${escapeHtml(r.category)}${r.sku ? ` · SKU: ${escapeHtml(r.sku)}` : ''}</div></td>
            <td class="num">${escapeHtml(r.barcode || '-')}</td>
            <td class="num">${escapeHtml(r.batchNumber)}</td>
            <td class="text-right num">${Number(r.availableQty || 0)} ${escapeHtml(r.unit || '')}</td>
            <td class="num">${escapeHtml(r.purchaseDate || '-')}</td>
            <td class="num">${escapeHtml(r.expiryDate || 'Not Entered')}</td>
            <td class="text-right num">${r.daysRemaining === null ? '-' : r.daysRemaining}</td>
            <td class="text-right num">${canViewCost && r.purchasePrice !== null ? formatRs(r.purchasePrice) : 'Restricted'}</td>
            <td class="text-right num">${canViewCost && r.totalStockValue !== null ? formatRs(r.totalStockValue) : 'Restricted'}</td>
            <td>${escapeHtml(r.supplierName || '-')}</td>
            <td><span style="display:inline-block;padding:2px 6px;border-radius:4px;font-size:9.5px;font-weight:800;${getAlertPrintBadgeStyle(r.expiryStatus)}">${escapeHtml(r.expiryStatusLabel)}</span></td>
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
    ${buildUnifiedPrintFooterHtml('a4', {
      customMessage: 'Read-only expiry audit report. Quantities and accounting records are preserved.',
    })}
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
      ? `<tr><td colspan="12" class="text-center" style="padding:18px;">No matching stock alert products found.</td></tr>`
      : rows
          .map(
            (r, idx) => `
          <tr>
            <td class="text-center num">${idx + 1}</td>
            <td><strong>${escapeHtml(r.productName)}</strong><div class="item-code">${escapeHtml(r.category)}${r.sku ? ` · SKU: ${escapeHtml(r.sku)}` : ''}</div></td>
            <td class="num">${escapeHtml(r.barcode || '-')}</td>
            <td class="text-right num">${Number(r.currentStock || 0)} ${escapeHtml(r.unit || '')}</td>
            <td class="text-right num">${r.minStockLevel === null ? 'Not Set' : r.minStockLevel}</td>
            <td class="text-right num">${Number(r.shortageQty || 0)}</td>
            <td class="text-right num">${canViewCost && r.purchasePrice !== null ? formatRs(r.purchasePrice) : 'Restricted'}</td>
            <td class="text-right num">${formatRs(r.salePrice || 0)}</td>
            <td class="text-right num">${canViewCost && r.totalStockValue !== null ? formatRs(r.totalStockValue) : 'Restricted'}</td>
            <td>${escapeHtml(r.supplierName || '-')}</td>
            <td class="num">${escapeHtml(r.lastPurchaseDate || '-')}</td>
            <td><span style="display:inline-block;padding:2px 6px;border-radius:4px;font-size:9.5px;font-weight:800;${getAlertPrintBadgeStyle(r.stockStatus)}">${escapeHtml(r.stockStatusLabel)}</span></td>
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
    ${buildUnifiedPrintFooterHtml('a4', {
      customMessage: 'Read-only stock threshold report.',
    })}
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
      ? `<tr><td colspan="13" class="text-center" style="padding:18px;">No matching inventory alerts found.</td></tr>`
      : rows
          .map(
            (r, idx) => `
          <tr>
            <td class="text-center num">${idx + 1}</td>
            <td><strong>${escapeHtml(r.productName)}</strong><div class="item-code">${escapeHtml(r.category)}${r.barcode ? ` · ${escapeHtml(r.barcode)}` : ''}</div></td>
            <td class="num">${escapeHtml(r.batchNumber || '-')}</td>
            <td class="text-right num">${r.batchQty !== null ? r.batchQty : '-'}</td>
            <td class="text-right num">${Number(r.currentStock || 0)} ${escapeHtml(r.unit || '')}</td>
            <td class="text-right num">${r.minStockLevel === null ? 'Not Set' : r.minStockLevel}</td>
            <td class="num">${escapeHtml(r.expiryDate || 'Not Entered')}</td>
            <td class="text-right num">${r.daysRemaining === null ? '-' : r.daysRemaining}</td>
            <td class="text-right num">${canViewCost && r.purchasePrice !== null ? formatRs(r.purchasePrice) : 'Restricted'}</td>
            <td class="text-right num">${canViewCost && r.totalStockValue !== null ? formatRs(r.totalStockValue) : 'Restricted'}</td>
            <td>${escapeHtml(r.supplierName || '-')}</td>
            <td><span style="display:inline-block;padding:2px 6px;border-radius:4px;font-size:9px;font-weight:800;${getAlertPrintBadgeStyle(r.expiryStatus)}">${escapeHtml(r.expiryStatusLabel)}</span></td>
            <td><span style="display:inline-block;padding:2px 6px;border-radius:4px;font-size:9px;font-weight:800;${getAlertPrintBadgeStyle(r.stockStatus)}">${escapeHtml(r.stockStatusLabel)}</span>${r.hasDualAlert ? '<div style="font-size:8.5px;font-weight:900;color:#78350f;margin-top:2px;">DUAL ALERT</div>' : ''}</td>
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
    ${buildUnifiedPrintFooterHtml('a4', {
      customMessage: 'Unified Expiry & Low Stock audit report.',
    })}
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
    [13, 'Re Cash (=)', hisab.reCash, 'Total Cash − Pur − Credit − Easypaisa Paid − Bank Paid − Exp − Kitchen'],
    [14, 'P Cash', hisab.pCash, hisab.hasPCashEntered ? 'Carried Forward to Next Day Opening Cash' : 'Not Entered Yet'],
    [15, 'Extra (=)', hisab.extra, hisab.hasPCashEntered ? 'P Cash − Re Cash' : 'Pending P Cash'],
  ];

  const cardStyle = 'border:1.5px solid #000000;border-top:3px solid #b45309;border-radius:6px;overflow:hidden;break-inside:avoid;background:#ffffff;';
  const cardHeadStyle = 'background:#fffbeb;color:#000000;border-bottom:2px solid #b45309;padding:6px 10px;font-weight:900;font-size:11px;display:flex;justify-content:space-between;align-items:center;';

  const accountSectionsHtml = accountOrder
    .map((id) => accountsSummary[id])
    .filter(Boolean)
    .map((acct) => {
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
          : `<tr><td colspan="3" style="text-align:center;">No entries for this date</td></tr>`;

      return `
        <div style="${cardStyle}margin-bottom:10px;">
          <div style="${cardHeadStyle}">
            <span>${sectionPrefix}${escapeHtml(acct.account.name)} Details</span>
            <span style="font-size:10px;">Open: Rs. ${acct.openingBalance.toLocaleString()} | Rec: ${acct.operatingReceived.toLocaleString()} | Paid: ${acct.operatingPaid.toLocaleString()} | Tr In: ${acct.transferIn.toLocaleString()} | Tr Out: ${acct.transferOut.toLocaleString()} | Bal: Rs. ${acct.currentBalance.toLocaleString()}</span>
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
      <div style="${cardStyle}">
        <div style="${cardHeadStyle}">
          <span>Bank Received (+) Details (${escapeHtml(bankLabel)} → Cash)</span>
          <span>Rs. ${hisab.bankRecovery.toLocaleString()}</span>
        </div>
        <table style="margin:0;">
          <tbody>
            ${
              bankCashReceivedItems.length > 0
                ? bankCashReceivedItems.map((it) => `<tr><td>${escapeHtml(it.details)} <span class="item-code">(${escapeHtml(it.formattedDate)} · ${escapeHtml(it.formattedTime)})</span></td><td class="text-right num">${it.amount.toLocaleString()}</td></tr>`).join('')
                : `<tr><td colspan="2" style="text-align:center;">No bank withdrawal to cash</td></tr>`
            }
          </tbody>
        </table>
      </div>
      <div style="${cardStyle}">
        <div style="${cardHeadStyle}">
          <span>Easypaisa Received (+) Details (${escapeHtml(easypaisaLabel)} → Cash)</span>
          <span>Rs. ${hisab.easypaisaReceived.toLocaleString()}</span>
        </div>
        <table style="margin:0;">
          <tbody>
            ${
              easypaisaCashReceivedItems.length > 0
                ? easypaisaCashReceivedItems.map((it) => `<tr><td>${escapeHtml(it.details)} <span class="item-code">(${escapeHtml(it.formattedDate)} · ${escapeHtml(it.formattedTime)})</span></td><td class="text-right num">${it.amount.toLocaleString()}</td></tr>`).join('')
                : `<tr><td colspan="2" style="text-align:center;">No wallet withdrawal to cash</td></tr>`
            }
          </tbody>
        </table>
      </div>
    </div>
  `;

  const body = `
    ${buildPermanentSoftwareOwnerHeaderHtml('a4')}
    ${buildMartIdentitySubheaderHtml(
      branding,
      'DETAILS DAILY HISAB REGISTER',
      'a4',
      undefined,
      `Date: ${computed.formattedDate} (${computed.dateIso}) · Day: ${computed.dayName}`
    )}

    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:10px;">
      <div style="${cardStyle}">
        <div style="${cardHeadStyle}">
          <span>Daily Hisab Summary (1–15)</span>
          <span>${escapeHtml(computed.dateIso)}</span>
        </div>
        <table style="margin:0;">
          <tbody>
            ${hisabRows
              .map(
                ([num, label, val, sub]) => `
              <tr>
                <td style="width:28px;font-weight:900;">${num}.</td>
                <td><strong>${escapeHtml(label)}</strong>${sub ? `<div class="item-code">${escapeHtml(sub)}</div>` : ''}</td>
                <td class="text-right num"><strong>${val.toLocaleString()}</strong></td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>

      <div style="${cardStyle}">
        <div style="${cardHeadStyle}">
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
                : `<tr><td colspan="3" style="text-align:center;">No purchases for this date</td></tr>`
            }
          </tbody>
        </table>
      </div>
    </div>

    <div style="${cardStyle}margin-bottom:10px;">
      <div style="${cardHeadStyle}">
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
              : `<tr><td colspan="5" style="text-align:center;">No completed sales for this date</td></tr>`
          }
        </tbody>
      </table>
    </div>

    <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px;margin-bottom:10px;">
      <div style="${cardStyle}">
        <div style="${cardHeadStyle}">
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
                : `<tr><td colspan="2" style="text-align:center;">No credit given</td></tr>`
            }
          </tbody>
        </table>
      </div>

      <div style="${cardStyle}">
        <div style="${cardHeadStyle}">
          <span>4. Karaz Receive Details</span>
          <span>Rs. ${hisab.creditReceive.toLocaleString()}</span>
        </div>
        <table style="margin:0;">
          <tbody>
            ${
              karazReceiveItems.length > 0
                ? karazReceiveItems
                    .map(
                      (k) => `<tr><td>${escapeHtml(k.customerName)} <span class="item-code">(${escapeHtml(k.receiveToAccountId)})</span></td><td class="text-right num">${k.amount.toLocaleString()}</td></tr>`
                    )
                    .join('')
                : `<tr><td colspan="2" style="text-align:center;">No recovery</td></tr>`
            }
          </tbody>
        </table>
      </div>

      <div style="${cardStyle}">
        <div style="${cardHeadStyle}">
          <span>5. Expenses Details</span>
          <span>Rs. ${hisab.expensesTotal.toLocaleString()}</span>
        </div>
        <table style="margin:0;">
          <tbody>
            ${
              expenseItems.length > 0
                ? expenseItems
                    .map(
                      (ex) => `<tr><td>${escapeHtml(ex.name)} <span class="item-code">(${escapeHtml(ex.paidFromAccountId)})</span></td><td class="text-right num">${ex.amount.toLocaleString()}</td></tr>`
                    )
                    .join('')
                : `<tr><td colspan="2" style="text-align:center;">No expenses</td></tr>`
            }
          </tbody>
        </table>
      </div>
    </div>

    ${recoveryDetailHtml}

    ${accountSectionsHtml}

    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:10px;">
      <div style="${cardStyle}">
        <div style="${cardHeadStyle}">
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
                : `<tr><td colspan="2" style="text-align:center;">No kitchen entries</td></tr>`
            }
          </tbody>
        </table>
      </div>

      <div style="${cardStyle}">
        <div style="${cardHeadStyle}">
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

    <div class="summary-box avoid-break">
      <div class="summary-row grand-row">
        <span>REMAINING ALL DAYS CREDIT (Given: Rs. ${allDaysCredit.totalCreditGivenAllDays.toLocaleString()} − Recovered: Rs. ${allDaysCredit.totalCreditRecoveredAllDays.toLocaleString()})</span>
        <span>Rs. ${allDaysCredit.remainingAllDaysCredit.toLocaleString()}</span>
      </div>
    </div>
    ${buildUnifiedPrintFooterHtml('a4', {
      extraLine: `Printed ${new Date().toLocaleString('en-PK')}`,
    })}
  `;

  return printHtmlDocument(
    buildPrintableHtmlDocument(body, {
      paperSize: 'a4',
      orientation: 'portrait',
      title: `Details Daily Hisab - ${computed.dateIso}`,
    })
  );
}




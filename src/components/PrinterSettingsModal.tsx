import React, { useCallback, useEffect, useState } from 'react';
import {
  X,
  Printer,
  Bluetooth,
  Usb,
  Wifi,
  CheckCircle2,
  AlertCircle,
  Eye,
  Play,
  Unplug,
  Sliders,
  Download,
  Monitor,
  RefreshCw,
  Save,
  Search,
} from 'lucide-react';
import {
  DEFAULT_RECEIPT_SETTINGS,
  PrinterConnectionType,
  PrinterPaperSize,
  PrinterSettings,
  StoreBranding,
} from '../types/pos';
import {
  buildSaleReceiptHtml,
  buildWindowsPrintBridgeScript,
  connectBluetoothThermalPrinter,
  connectUsbOrSerialPrinter,
  detectAvailablePrinters,
  DetectedPrinterInfo,
  disconnectBluetoothPrinter,
  disconnectUsbOrSerialPrinter,
  getCachedMartReceiptSettings,
  getPrinterHardwareStatus,
  loadPrinterSettings,
  PrinterDetectionResult,
  runTestPrint,
  savePrinterSettings,
} from '../utils/printerService';
import { FullScreenPageHeader } from './FullScreenPageHeader';

interface PrinterSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  branding?: StoreBranding;
  onSettingsUpdated?: (settings: PrinterSettings) => void;
  onOpenBillPrintSettings?: () => void;
  asPage?: boolean;
}

export const PrinterSettingsModal: React.FC<PrinterSettingsModalProps> = ({
  isOpen,
  onClose,
  branding,
  onSettingsUpdated,
  onOpenBillPrintSettings,
  asPage = false,
}) => {
  const [settings, setSettings] = useState<PrinterSettings>(() => loadPrinterSettings());
  const [hwStatus, setHwStatus] = useState(() => getPrinterHardwareStatus());
  const [detection, setDetection] = useState<PrinterDetectionResult | null>(null);
  const [isDetecting, setIsDetecting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);
  const [isTesting, setIsTesting] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const onSettingsUpdatedRef = React.useRef(onSettingsUpdated);
  onSettingsUpdatedRef.current = onSettingsUpdated;

  const runDetection = useCallback(async (silent = false, targetSettings?: PrinterSettings) => {
    setIsDetecting(true);
    try {
      const active = targetSettings || loadPrinterSettings();
      const result = await detectAvailablePrinters(active);
      setDetection(result);
      setHwStatus(getPrinterHardwareStatus());

      // Auto-pick default/USB Windows printer if none is selected yet
      if (result.printers.length > 0 && !active.windowsPrinterName) {
        const preferred =
          result.printers.find((p) => p.isUsb) ||
          result.printers.find((p) => p.isDefault) ||
          result.printers[0];
        if (preferred && (preferred.source === 'windows_os' || preferred.source === 'windows_bridge')) {
          const next: PrinterSettings = {
            ...active,
            windowsPrinterName: preferred.name,
            printerName: preferred.name,
          };
          setSettings(next);
          savePrinterSettings(next);
          onSettingsUpdatedRef.current?.(next);
        }
      }

      if (!silent) {
        setFeedback({
          type: result.printers.length > 0 ? 'success' : 'info',
          text: result.summary,
        });
      }
    } finally {
      setIsDetecting(false);
    }
  }, []);

  useEffect(() => {
    if (isOpen) {
      const loaded = loadPrinterSettings();
      setSettings(loaded);
      setHwStatus(getPrinterHardwareStatus());
      setFeedback(null);
      void runDetection(true, loaded);
    }
  }, [isOpen, runDetection]);

  if (!isOpen) return null;

  const updateSettingsState = (next: PrinterSettings, persistImmediately = true) => {
    setSettings(next);
    if (persistImmediately) {
      savePrinterSettings(next);
      onSettingsUpdated?.(next);
    }
  };

  const handleSaveSettingsExplicit = (closeAfter = false) => {
    setIsSaving(true);
    const cleanedPrinterName =
      settings.connectionType === 'system'
        ? settings.windowsPrinterName?.trim() || 'Windows USB / System Printer'
        : settings.connectionType === 'windows_bridge'
        ? settings.windowsPrinterName?.trim() || 'Windows USB Print Bridge'
        : settings.printerName?.trim() || 'Thermal Printer';

    const finalized: PrinterSettings = {
      ...settings,
      printerName: cleanedPrinterName,
      windowsPrinterName: settings.windowsPrinterName?.trim() || '',
      networkPrinterHost:
        settings.connectionType === 'network' ? settings.networkPrinterHost?.trim() || '' : '',
      networkPrinterPort:
        settings.connectionType === 'network' ? Number(settings.networkPrinterPort) || 9100 : 9100,
    };

    setSettings(finalized);
    savePrinterSettings(finalized);
    onSettingsUpdated?.(finalized);
    setFeedback({
      type: 'success',
      text: `Settings saved! Printer: ${finalized.printerName} · Receipt Paper: ${finalized.defaultReceiptSize.toUpperCase()} · No Wi-Fi IP needed for USB printing.`,
    });
    setIsSaving(false);
    if (closeAfter) {
      onClose();
    }
  };

  const handleSelectDetectedPrinter = (printer: DetectedPrinterInfo) => {
    let nextMode: PrinterConnectionType = settings.connectionType;
    if (printer.source === 'windows_bridge' && settings.connectionType !== 'system') {
      nextMode = 'windows_bridge';
    } else if (printer.source === 'windows_os' && settings.connectionType === 'network') {
      nextMode = 'system';
    } else if (printer.source === 'webusb' || printer.source === 'webserial') {
      nextMode = 'usb';
    } else if (printer.source === 'bluetooth') {
      nextMode = 'bluetooth';
    }

    const next: PrinterSettings = {
      ...settings,
      connectionType: nextMode,
      printerName: printer.name,
      windowsPrinterName:
        printer.source === 'windows_os' || printer.source === 'windows_bridge'
          ? printer.name
          : settings.windowsPrinterName,
      usbDeviceName:
        printer.source === 'webusb' || printer.source === 'webserial'
          ? printer.name
          : settings.usbDeviceName,
    };
    updateSettingsState(next, true);
    setFeedback({
      type: 'success',
      text: `Selected printer "${printer.name}" (${printer.portName || printer.source.replace('_', ' ').toUpperCase()}).`,
    });
  };

  const handleConnectBluetooth = async () => {
    setIsConnecting(true);
    setFeedback(null);
    const res = await connectBluetoothThermalPrinter();
    setHwStatus(getPrinterHardwareStatus());
    const reloaded = loadPrinterSettings();
    setSettings(reloaded);
    onSettingsUpdated?.(reloaded);
    setFeedback({ type: res.ok ? 'success' : 'error', text: res.message });
    setIsConnecting(false);
  };

  const handleConnectUsb = async () => {
    setIsConnecting(true);
    setFeedback(null);
    const res = await connectUsbOrSerialPrinter();
    setHwStatus(getPrinterHardwareStatus());
    const reloaded = loadPrinterSettings();
    setSettings(reloaded);
    onSettingsUpdated?.(reloaded);
    setFeedback({ type: res.ok ? 'success' : 'error', text: res.message });
    setIsConnecting(false);
  };

  const handleDownloadBridgeScript = () => {
    const scriptContent = buildWindowsPrintBridgeScript(settings.windowsPrinterName || '');
    const blob = new Blob([scriptContent], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'waqas-print-bridge.ps1';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setFeedback({
      type: 'info',
      text: 'Downloaded waqas-print-bridge.ps1. Right-click it on Windows -> Run with PowerShell to detect Windows USB printers automatically and enable silent printing.',
    });
  };

  const handleTestPrint = async () => {
    if (isTesting) return;
    setIsTesting(true);
    setFeedback(null);
    const latest: PrinterSettings = {
      ...loadPrinterSettings(),
      ...settings,
      printerName:
        settings.connectionType === 'system'
          ? settings.windowsPrinterName?.trim() || 'Windows USB / System Printer'
          : settings.printerName,
    };
    savePrinterSettings(latest);
    onSettingsUpdated?.(latest);
    const res = await runTestPrint(latest, branding, getCachedMartReceiptSettings());
    setFeedback({
      type: res.ok ? 'success' : 'error',
      text: res.message,
    });
    setIsTesting(false);
  };

  const detectedList = detection?.printers || [];
  const windowsDetectedNames = Array.from(
    new Set(
      detectedList
        .filter((p) => p.source === 'windows_os' || p.source === 'windows_bridge')
        .map((p) => p.name)
    )
  );

  const previewHtml = buildSaleReceiptHtml(
    {
      invoiceNumber: 'SAMPLE-PRINT-CHECK',
      dateTime: new Date().toLocaleString('en-PK'),
      mode: 'sale',
      items: [
        {
          id: 'preview-1',
          product: {
            id: 'preview-p1',
            barcode: '000001',
            name: 'Sample Thermal Line Check',
            category: 'Check',
            price: 100,
            costPrice: 80,
            stock: 1,
            unit: 'Pcs',
          },
          quantity: 1,
          unitPrice: 100,
          discountAmount: 0,
          lineTotal: 100,
        },
      ],
      subtotal: 100,
      discount: 0,
      taxAmount: 0,
      grandTotal: 100,
      paymentMethod: 'cash',
      cashTendered: 100,
      changeDue: 0,
      cashierName: 'Counter 01',
      status: 'completed',
    },
    branding,
    { ...DEFAULT_RECEIPT_SETTINGS, paperSize: settings.defaultReceiptSize },
    settings.defaultReceiptSize
  );

  return (
    <div
      className={
        asPage
          ? 'flex-1 min-h-full w-full bg-slate-50 flex flex-col font-sans'
          : 'fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-2 sm:p-4 backdrop-blur-xs overflow-y-auto'
      }
    >
      {asPage && (
        <FullScreenPageHeader
          title="Printer Settings"
          subtitle="Windows USB Thermal Printer (58mm / 80mm) · بغير Wi-Fi IP یا Port 9100 کے براہِ راست پرنٹ سیٹنگز"
          icon={<Printer className="w-5 h-5 text-emerald-600" />}
          onBackToHome={onClose}
          accentColor="emerald"
        />
      )}
      <div
        className={
          asPage
            ? 'w-full max-w-6xl mx-auto my-4 rounded-3xl bg-white shadow-sm border border-slate-200 overflow-hidden flex flex-col flex-1'
            : 'w-full max-w-4xl rounded-3xl bg-white shadow-2xl border border-slate-200 overflow-hidden my-auto flex flex-col max-h-[94vh]'
        }
      >
        {/* Header */}
        <div className="px-5 py-4 bg-gradient-to-r from-[#064e3b] via-[#047857] to-[#0284c7] text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-white/15 flex items-center justify-center">
              <Printer className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-black tracking-tight">
                Printer System Settings (پرنٹر سیٹنگز)
              </h2>
              <p className="text-xs text-emerald-100">
                Windows USB Cable Thermal Printers · 58mm / 80mm &amp; A4 · No IP / Port 9100 Required for USB
              </p>
            </div>
          </div>
          {!asPage && (
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl hover:bg-white/15 text-white cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-5 bg-slate-50">
          {/* Left Column: Controls */}
          <div className="lg:col-span-7 space-y-4">
            {feedback && (
              <div
                data-testid="printer-settings-feedback"
                className={`p-3.5 rounded-2xl border flex items-start gap-2.5 text-xs font-bold ${
                  feedback.type === 'success'
                    ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                    : feedback.type === 'error'
                    ? 'bg-red-50 border-red-300 text-red-900'
                    : 'bg-blue-50 border-blue-300 text-blue-900'
                }`}
              >
                {feedback.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
                ) : feedback.type === 'error' ? (
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                ) : (
                  <Printer className="w-4 h-4 shrink-0 mt-0.5 text-blue-600" />
                )}
                <span>{feedback.text}</span>
              </div>
            )}

            {/* Connection Method */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-black text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                  <Sliders className="w-4 h-4 text-emerald-600" />
                  1. Printer Connection Type (USB requires NO Wi-Fi IP)
                </h3>
                <button
                  type="button"
                  onClick={() => void runDetection(false, settings)}
                  disabled={isDetecting}
                  data-testid="printer-detect-btn"
                  className="px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 font-bold text-[11px] flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Search className={`w-3.5 h-3.5 ${isDetecting ? 'animate-pulse' : ''}`} />
                  <span>{isDetecting ? 'Detecting...' : 'Detect Printers'}</span>
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                {(
                  [
                    { id: 'system', label: 'Windows USB / System', icon: Usb },
                    { id: 'windows_bridge', label: 'Win USB Bridge', icon: Monitor },
                    { id: 'usb', label: 'WebUSB / COM', icon: Usb },
                    { id: 'bluetooth', label: 'Bluetooth', icon: Bluetooth },
                    { id: 'network', label: 'Wi-Fi / LAN IP', icon: Wifi },
                  ] as Array<{ id: PrinterConnectionType; label: string; icon: any }>
                ).map((item) => {
                  const Icon = item.icon;
                  const active = settings.connectionType === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      data-testid={`printer-conn-${item.id}`}
                      onClick={() =>
                        updateSettingsState({
                          ...settings,
                          connectionType: item.id,
                          printerName:
                            item.id === 'system'
                              ? settings.windowsPrinterName?.trim() || 'Windows USB / System Printer'
                              : item.id === 'windows_bridge'
                              ? settings.windowsPrinterName?.trim() || 'Windows USB Print Bridge'
                              : item.id === 'network'
                              ? settings.networkPrinterHost
                                ? `Wi-Fi (${settings.networkPrinterHost})`
                                : 'Wi-Fi / LAN Printer'
                              : settings.printerName,
                        })
                      }
                      className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer flex flex-col gap-1.5 ${
                        active
                          ? 'bg-emerald-50 border-emerald-600 text-emerald-900 shadow-xs'
                          : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-white'
                      }`}
                    >
                      <Icon className={`w-4 h-4 ${active ? 'text-emerald-700' : 'text-slate-500'}`} />
                      <span className="text-[11px] font-black leading-tight">{item.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Auto-Detected Printers Panel */}
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-black text-slate-800">
                    Detected Windows / USB Printers ({detectedList.length})
                  </span>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white border border-slate-200 text-slate-600">
                    {detection?.serverOsSupported
                      ? 'Windows Host Detected'
                      : detection?.bridgeOnline
                      ? 'Win USB Bridge Online'
                      : 'Browser Mode'}
                  </span>
                </div>

                {detectedList.length > 0 ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {detectedList.map((p) => {
                      const isSelected =
                        settings.printerName === p.name || settings.windowsPrinterName === p.name;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => handleSelectDetectedPrinter(p)}
                          data-testid={`detected-printer-${p.name}`}
                          className={`p-2.5 rounded-xl border text-left cursor-pointer transition-all ${
                            isSelected
                              ? 'bg-emerald-50 border-emerald-600 text-emerald-950'
                              : 'bg-white border-slate-200 hover:border-emerald-400 text-slate-800'
                          }`}
                        >
                          <div className="font-black text-xs flex items-center justify-between gap-1">
                            <span className="truncate">{p.name}</span>
                            {p.isUsb && (
                              <span className="text-[9px] px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 shrink-0">
                                USB
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] text-slate-500 truncate mt-0.5">
                            {p.portName ? `Port: ${p.portName}` : p.source.replace('_', ' ').toUpperCase()}
                            {p.isDefault ? ' · Default' : ''}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="text-[11px] text-slate-600 leading-relaxed">
                    {detection?.summary ||
                      'Scanning available Windows/USB printers... No Wi-Fi IP or Port 9100 is required for USB cable printing.'}
                  </div>
                )}
              </div>

              {settings.connectionType === 'system' && (
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 space-y-2.5">
                  <div>
                    <div className="font-black">
                      Windows USB / Installed Printer (Recommended — No IP or Port 9100 Required)
                    </div>
                    <div className="text-[11px] text-emerald-800 mt-0.5">
                      Prints only the clean {settings.defaultReceiptSize.toUpperCase()} thermal slip directly to your USB printer connected via Windows cable. Pick your printer below or choose it in the Windows print dialog.
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[10px] font-bold text-emerald-900 mb-1">
                        Select Detected Windows Printer
                      </label>
                      <select
                        data-testid="windows-printer-select"
                        value={
                          windowsDetectedNames.includes(settings.windowsPrinterName || '')
                            ? settings.windowsPrinterName
                            : ''
                        }
                        onChange={(e) => {
                          const val = e.target.value;
                          updateSettingsState({
                            ...settings,
                            windowsPrinterName: val,
                            printerName: val || 'Windows USB / System Printer',
                          });
                        }}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-emerald-300 bg-white text-xs font-bold text-slate-900"
                      >
                        <option value="">Windows Default / Pick in Print Dialog</option>
                        {windowsDetectedNames.map((name) => (
                          <option key={name} value={name}>
                            {name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-emerald-900 mb-1">
                        Or Label Your USB Printer Name (Optional)
                      </label>
                      <input
                        type="text"
                        data-testid="windows-printer-input"
                        value={settings.windowsPrinterName || ''}
                        onChange={(e) => {
                          const val = e.target.value;
                          updateSettingsState({
                            ...settings,
                            windowsPrinterName: val,
                            printerName: val.trim() || 'Windows USB / System Printer',
                          });
                        }}
                        placeholder="e.g. POS-80C / BlackCopper / XP-58"
                        className="w-full px-2.5 py-1.5 rounded-lg border border-emerald-300 bg-white text-xs font-semibold text-slate-900"
                      />
                    </div>
                  </div>
                </div>
              )}

              {settings.connectionType === 'windows_bridge' && (
                <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 space-y-2.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="font-black text-blue-950">
                        Silent Windows USB ESC/POS Print Bridge (No Wi-Fi IP Needed)
                      </div>
                      <div className="text-[11px] text-blue-800">
                        Auto-lists your installed Windows USB printers and enables silent 1-click printing without a print dialog.
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void runDetection(false, settings)}
                        disabled={isDetecting}
                        className="px-2.5 py-1.5 rounded-lg bg-white border border-blue-300 text-blue-800 font-bold text-[11px] flex items-center gap-1 cursor-pointer"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${isDetecting ? 'animate-spin' : ''}`} />
                        <span>Check Bridge</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleDownloadBridgeScript}
                        className="px-2.5 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white font-bold text-[11px] flex items-center gap-1 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Download Bridge (.ps1)</span>
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[10px] font-bold text-blue-900 mb-1">Windows Printer Name</label>
                      {windowsDetectedNames.length > 0 ? (
                        <select
                          value={settings.windowsPrinterName || ''}
                          onChange={(e) =>
                            updateSettingsState({
                              ...settings,
                              windowsPrinterName: e.target.value,
                              printerName: e.target.value || 'Windows USB Print Bridge',
                            })
                          }
                          className="w-full px-2.5 py-1.5 rounded-lg border border-blue-300 bg-white text-xs font-bold"
                        >
                          <option value="">Default Windows Printer</option>
                          {windowsDetectedNames.map((p) => (
                            <option key={p} value={p}>
                              {p}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          type="text"
                          value={settings.windowsPrinterName || ''}
                          onChange={(e) =>
                            updateSettingsState({
                              ...settings,
                              windowsPrinterName: e.target.value,
                              printerName: e.target.value || 'Windows USB Print Bridge',
                            })
                          }
                          placeholder="e.g. POS-80C or BlackCopper BC-85AC"
                          className="w-full px-2.5 py-1.5 rounded-lg border border-blue-300 bg-white text-xs font-mono"
                        />
                      )}
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-blue-900 mb-1">Local Helper URL (PC Only)</label>
                      <input
                        type="text"
                        value={settings.windowsBridgeUrl || 'http://127.0.0.1:9191/print'}
                        onChange={(e) => updateSettingsState({ ...settings, windowsBridgeUrl: e.target.value })}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-blue-300 bg-white text-xs font-mono"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* Connection Specific Actions */}
              {settings.connectionType === 'bluetooth' && (
                <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div>
                    <div className="font-black text-blue-950">
                      {hwStatus.bluetoothConnected
                        ? `Connected: ${hwStatus.bluetoothDeviceName || 'Thermal Printer'}`
                        : 'No Bluetooth printer connected'}
                    </div>
                    <div className="text-[11px] text-blue-700">
                      {hwStatus.bluetoothSupported
                        ? 'Works in Chrome on Android & Desktop for 58mm/80mm ESC/POS.'
                        : 'Web Bluetooth unavailable on this browser. Switch to Windows USB / System mode.'}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {hwStatus.bluetoothConnected && (
                      <button
                        type="button"
                        onClick={async () => {
                          await disconnectBluetoothPrinter();
                          setHwStatus(getPrinterHardwareStatus());
                          setFeedback({ type: 'info', text: 'Bluetooth printer disconnected.' });
                        }}
                        className="px-3 py-1.5 rounded-lg bg-white border border-red-200 text-red-700 font-bold text-xs flex items-center gap-1 cursor-pointer"
                      >
                        <Unplug className="w-3.5 h-3.5" />
                        Disconnect
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleConnectBluetooth}
                      disabled={isConnecting}
                      className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs cursor-pointer disabled:opacity-50"
                    >
                      {isConnecting ? 'Pairing...' : 'Select Bluetooth Printer'}
                    </button>
                  </div>
                </div>
              )}

              {settings.connectionType === 'usb' && (
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div>
                    <div className="font-black text-emerald-950">
                      {hwStatus.usbConnected
                        ? `Connected: ${hwStatus.usbDeviceName || 'USB Printer'}`
                        : 'Direct WebUSB / Serial COM Mode'}
                    </div>
                    <div className="text-[11px] text-emerald-700">
                      {hwStatus.usbSupported || hwStatus.serialSupported
                        ? 'Use this only for raw WebUSB/COM ports. If your Windows USB printer uses a normal Windows driver, select "Windows USB / System" instead.'
                        : 'Direct WebUSB not available here. Use "Windows USB / System" for any installed Windows USB driver.'}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {hwStatus.usbConnected && (
                      <button
                        type="button"
                        onClick={async () => {
                          await disconnectUsbOrSerialPrinter();
                          setHwStatus(getPrinterHardwareStatus());
                          setFeedback({ type: 'info', text: 'USB printer disconnected.' });
                        }}
                        className="px-3 py-1.5 rounded-lg bg-white border border-red-200 text-red-700 font-bold text-xs flex items-center gap-1 cursor-pointer"
                      >
                        <Unplug className="w-3.5 h-3.5" />
                        Disconnect
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleConnectUsb}
                      disabled={isConnecting}
                      className="px-3.5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs cursor-pointer disabled:opacity-50"
                    >
                      {isConnecting ? 'Connecting...' : 'Pair Raw USB / COM'}
                    </button>
                  </div>
                </div>
              )}

              {settings.connectionType === 'network' && (
                <div className="p-3 rounded-xl bg-slate-100 border border-slate-200 space-y-2 text-xs">
                  <div className="text-[11px] font-bold text-slate-600">
                    Optional Wi-Fi / LAN Printer settings only. Do NOT use this tab for USB cable printers.
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">
                        Wi-Fi / LAN Printer IP Address
                      </label>
                      <input
                        type="text"
                        value={settings.networkPrinterHost || ''}
                        onChange={(e) =>
                          updateSettingsState({
                            ...settings,
                            networkPrinterHost: e.target.value,
                            printerName: e.target.value ? `Wi-Fi (${e.target.value})` : 'Wi-Fi / LAN Printer',
                          })
                        }
                        placeholder="192.168.1.200"
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white font-mono text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">Port</label>
                      <input
                        type="number"
                        value={settings.networkPrinterPort || 9100}
                        onChange={(e) =>
                          updateSettingsState({
                            ...settings,
                            networkPrinterPort: Number(e.target.value) || 9100,
                          })
                        }
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white font-mono text-xs"
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Paper Sizes */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
              <h3 className="text-xs font-black text-slate-800 uppercase tracking-wider">
                2. Receipt Paper Size &amp; Calibration
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1.5">
                    Thermal Receipt Size (New Sale &amp; Old Sale)
                  </label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(['58mm', '80mm', 'a4'] as PrinterPaperSize[]).map((sz) => (
                      <button
                        key={sz}
                        type="button"
                        data-testid={`printer-settings-size-${sz}`}
                        onClick={() => updateSettingsState({ ...settings, defaultReceiptSize: sz })}
                        className={`py-2 px-2 rounded-xl text-xs font-black border cursor-pointer ${
                          settings.defaultReceiptSize === sz
                            ? 'bg-emerald-700 text-white border-emerald-700'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-white'
                        }`}
                      >
                        {sz.toUpperCase()}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1.5">
                    Reports, Ledgers &amp; Invoices
                  </label>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(['a4', '80mm'] as const).map((sz) => (
                      <button
                        key={sz}
                        type="button"
                        onClick={() => updateSettingsState({ ...settings, defaultReportSize: sz })}
                        className={`py-2 px-2 rounded-xl text-xs font-black border cursor-pointer ${
                          settings.defaultReportSize === sz
                            ? 'bg-blue-700 text-white border-blue-700'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-white'
                        }`}
                      >
                        {sz.toUpperCase()} {sz === 'a4' ? '(Standard)' : '(Roll)'}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-4 pt-2 border-t border-slate-100 text-xs">
                <label className="flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settings.autoCut}
                    onChange={(e) => updateSettingsState({ ...settings, autoCut: e.target.checked })}
                    className="rounded border-slate-300 text-emerald-600"
                  />
                  <span>Auto Paper Cut (ESC/POS)</span>
                </label>
                <label className="flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settings.openCashDrawer}
                    onChange={(e) => updateSettingsState({ ...settings, openCashDrawer: e.target.checked })}
                    className="rounded border-slate-300 text-emerald-600"
                  />
                  <span>Open Cash Drawer on Sale</span>
                </label>
              </div>
            </div>

            {/* Active Printer Summary & Test Print */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-[11px] font-bold text-slate-500 uppercase">Active Printer Profile</div>
                <div className="text-sm font-black text-slate-900" data-testid="active-printer-name">
                  {settings.printerName}
                </div>
                <div className="text-xs text-slate-500">
                  Receipts: {settings.defaultReceiptSize.toUpperCase()} · Reports: {settings.defaultReportSize.toUpperCase()}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {onOpenBillPrintSettings && (
                  <button
                    type="button"
                    onClick={onOpenBillPrintSettings}
                    className="px-4 py-2.5 rounded-xl bg-slate-950 hover:bg-black text-amber-300 border border-amber-500 font-bold text-xs flex items-center gap-2 shadow-sm cursor-pointer"
                  >
                    <Sliders className="w-4 h-4" />
                    <span>Bill Print Settings</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleTestPrint}
                  disabled={isTesting}
                  data-testid="printer-settings-test-print-btn"
                  className="px-4 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-black text-xs flex items-center gap-2 shadow-sm cursor-pointer disabled:opacity-50"
                >
                  <Play className="w-4 h-4" />
                  <span>{isTesting ? 'Printing...' : 'Send Test Print'}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Right Column: Live Print Preview */}
          <div className="lg:col-span-5 flex flex-col bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="px-4 py-2.5 bg-slate-100 border-b border-slate-200 flex items-center justify-between">
              <span className="text-xs font-black text-slate-700 flex items-center gap-1.5">
                <Eye className="w-4 h-4 text-blue-600" />
                Live Print Preview ({settings.defaultReceiptSize.toUpperCase()})
              </span>
              <span className="text-[11px] font-bold text-slate-500">Exact Print Output</span>
            </div>
            <div className="flex-1 bg-slate-200/70 p-3 flex justify-center overflow-auto min-h-[340px]">
              <iframe
                title="Printer Settings Live Preview"
                srcDoc={previewHtml}
                className={`bg-white border border-slate-300 rounded-xl shadow-md h-[380px] ${
                  settings.defaultReceiptSize === '58mm'
                    ? 'w-[240px]'
                    : settings.defaultReceiptSize === '80mm'
                    ? 'w-[320px]'
                    : 'w-full'
                }`}
              />
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-white border-t border-slate-200 flex flex-wrap items-center justify-end gap-2 shrink-0">
          <button
            type="button"
            disabled={isSaving}
            onClick={() => handleSaveSettingsExplicit(false)}
            data-testid="printer-save-settings-btn"
            className="px-4 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-black text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" />
            <span>Save Settings</span>
          </button>
          <button
            type="button"
            onClick={() => handleSaveSettingsExplicit(true)}
            data-testid="printer-save-close-btn"
            className="px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-black text-white font-bold text-xs cursor-pointer"
          >
            Save &amp; Close
          </button>
        </div>
      </div>
    </div>
  );
};

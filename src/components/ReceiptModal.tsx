import React, { useEffect, useRef, useState } from 'react';
import {
  Printer,
  Check,
  X,
  Share2,
  Sliders,
  AlertCircle,
  Settings,
  ArrowRight,
  Play,
} from 'lucide-react';
import {
  Customer,
  CustomerLedgerEntry,
  SaleTransaction,
  StoreBranding,
  ReceiptSettings,
  DEFAULT_RECEIPT_SETTINGS,
  ReceiptPaperSize,
} from '../types/pos';
import { formatRs } from '../data/defaultProducts';
import { ReceiptDesignerModal } from './ReceiptDesignerModal';
import {
  buildSaleReceiptHtml,
  computeReceiptPaymentSummary,
  formatPaymentMethodLabel,
  getCachedSoftwareOwnerProfile,
  getSanitizedReceiptSettings,
  loadPrinterSettings,
  printSaleReceipt,
  runTestPrint,
  savePrinterSettings,
} from '../utils/printerService';

interface ReceiptModalProps {
  isOpen: boolean;
  transaction: SaleTransaction | null;
  onClose: () => void;
  onNewSale: () => void;
  storeBranding?: StoreBranding;
  receiptSettings?: ReceiptSettings;
  onSaveReceiptSettings?: (settings: ReceiptSettings) => void;
  onOpenPrinterSettings?: () => void;
  onOpenBillPrintSettings?: () => void;
  customers?: Customer[];
  customerLedgerEntries?: CustomerLedgerEntry[];
}

export const ReceiptModal: React.FC<ReceiptModalProps> = ({
  isOpen,
  transaction,
  onClose,
  onNewSale,
  storeBranding,
  receiptSettings = DEFAULT_RECEIPT_SETTINGS,
  onSaveReceiptSettings,
  onOpenPrinterSettings,
  onOpenBillPrintSettings,
  customers,
  customerLedgerEntries,
}) => {
  const [isDesignerOpen, setIsDesignerOpen] = useState(false);
  const [activePaperSize, setActivePaperSize] = useState<ReceiptPaperSize>(
    () => loadPrinterSettings().defaultReceiptSize || receiptSettings.paperSize || '80mm'
  );
  const [isPrinting, setIsPrinting] = useState(false);
  const [isTestingPrint, setIsTestingPrint] = useState(false);
  const [printFeedback, setPrintFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [shareFeedback, setShareFeedback] = useState<string | null>(null);
  const [iframeHeight, setIframeHeight] = useState<number>(620);
  const [softwareVersion, setSoftwareVersion] = useState<number>(0);
  const printLockRef = useRef(false);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      const printerDefaults = loadPrinterSettings();
      setActivePaperSize(printerDefaults.defaultReceiptSize || receiptSettings.paperSize || '80mm');
      setPrintFeedback(null);
      setShareFeedback(null);
    }
  }, [isOpen, transaction?.invoiceNumber, receiptSettings.paperSize]);

  useEffect(() => {
    const onSoftwareUpdated = () => setSoftwareVersion((v) => v + 1);
    window.addEventListener('waqas_software_owner_updated', onSoftwareUpdated);
    return () => window.removeEventListener('waqas_software_owner_updated', onSoftwareUpdated);
  }, []);

  if (!isOpen || !transaction) return null;

  const cleanSettings = getSanitizedReceiptSettings(receiptSettings);
  const currentSettings: ReceiptSettings = {
    ...cleanSettings,
    storeName: cleanSettings.storeName || storeBranding?.storeName || 'WAQAS MART',
    paperSize: activePaperSize,
  };

  const udhaarContext = {
    customers,
    customerLedgerEntries,
  };

  const paymentSummary = computeReceiptPaymentSummary(transaction);
  const paymentMethodLabel = formatPaymentMethodLabel(transaction);
  const customerDisplay = transaction.customerName?.trim() || 'Walk-in Customer';
  // Read softwareVersion so preview refreshes immediately on Super Admin updates
  void softwareVersion;
  const thermalPreviewHtml = buildSaleReceiptHtml(
    transaction,
    storeBranding,
    currentSettings,
    activePaperSize,
    udhaarContext
  );

  const handlePaperSizeSwitch = (size: ReceiptPaperSize) => {
    setActivePaperSize(size);
    const printerDefaults = loadPrinterSettings();
    savePrinterSettings({ ...printerDefaults, defaultReceiptSize: size });
    if (onSaveReceiptSettings && receiptSettings.paperSize !== size) {
      onSaveReceiptSettings({ ...cleanSettings, paperSize: size });
    }
  };

  const handlePrint = async (allowDuplicate = false) => {
    if (printLockRef.current || isPrinting) return;
    printLockRef.current = true;
    setIsPrinting(true);
    setPrintFeedback(null);
    try {
      const result = await printSaleReceipt(
        transaction,
        storeBranding,
        currentSettings,
        activePaperSize,
        { allowDuplicate, ...udhaarContext }
      );
      setPrintFeedback({
        type: result.ok ? 'success' : 'error',
        message: result.message,
      });
    } finally {
      setIsPrinting(false);
      printLockRef.current = false;
    }
  };

  const handleTestPrint = async () => {
    if (printLockRef.current || isTestingPrint) return;
    printLockRef.current = true;
    setIsTestingPrint(true);
    setPrintFeedback(null);
    try {
      const printerDefaults = loadPrinterSettings();
      const result = await runTestPrint(
        { ...printerDefaults, defaultReceiptSize: activePaperSize },
        storeBranding,
        currentSettings
      );
      setPrintFeedback({
        type: result.ok ? 'success' : 'error',
        message: result.message,
      });
    } finally {
      setIsTestingPrint(false);
      printLockRef.current = false;
    }
  };

  const syncIframeHeight = () => {
    try {
      const doc = iframeRef.current?.contentDocument;
      if (doc?.documentElement) {
        const h = Math.max(420, Math.min(2400, doc.documentElement.scrollHeight + 16));
        setIframeHeight(h);
      }
    } catch {}
  };

  const martTitle = currentSettings.storeName || 'WAQAS MART';

  const handleWhatsAppShare = async () => {
    const soft = getCachedSoftwareOwnerProfile();
    const textLines = [
      `*${soft.softwareName}*`,
      `Software Owner: ${soft.ownerName} | WA: ${soft.whatsappNumber}`,
      `*${martTitle}*${currentSettings.storeUrduName ? ` - ${currentSettings.storeUrduName}` : ''}`,
      `Invoice #: ${transaction.invoiceNumber}`,
      `Date: ${transaction.dateTime}`,
      `Cashier: ${transaction.cashierName}`,
      `Customer: ${customerDisplay}${transaction.customerPhone ? ` (${transaction.customerPhone})` : ''}`,
      `--------------------------------`,
      ...transaction.items.map(
        (item) => `${item.quantity}x ${item.product.name} @ ${formatRs(item.unitPrice)} = ${formatRs(item.lineTotal)}`
      ),
      `--------------------------------`,
      `Subtotal: ${formatRs(paymentSummary.subtotal)}`,
      `Discount: ${paymentSummary.discount > 0 ? `-${formatRs(paymentSummary.discount)}` : formatRs(0)}`,
      paymentSummary.taxAmount > 0 ? `Tax: ${formatRs(paymentSummary.taxAmount)}` : null,
      `*Grand Total: ${formatRs(paymentSummary.grandTotal)}*`,
      `Payment Method: ${paymentMethodLabel}`,
      `Paid Amount: ${formatRs(paymentSummary.paidAmount)}`,
      `Remaining Balance: ${formatRs(paymentSummary.remainingBalance)}`,
      paymentSummary.changeReturned > 0
        ? `Change Returned: ${formatRs(paymentSummary.changeReturned)}`
        : null,
      `--------------------------------`,
      soft.footerThankYouUrdu,
      soft.footerSloganUrdu,
      currentSettings.phone ? `Mart Ph: ${currentSettings.phone}` : null,
    ]
      .filter(Boolean)
      .join('\n');

    try {
      if (navigator.share) {
        await navigator.share({ title: `Invoice #${transaction.invoiceNumber}`, text: textLines });
        return;
      }
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(textLines);
        setShareFeedback('Receipt text copied to clipboard!');
        setTimeout(() => setShareFeedback(null), 3000);
        return;
      }
    } catch {}
    setShareFeedback('Ready to share.');
    setTimeout(() => setShareFeedback(null), 2500);
  };

  return (
    <>
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-2 sm:p-4 backdrop-blur-xs overflow-y-auto">
        <div className="w-full max-w-2xl rounded-3xl bg-white shadow-2xl overflow-hidden border-2 border-amber-500/80 my-auto flex flex-col max-h-[95vh]">
          {/* Modal Top Bar (White + Bold Black + Gold) */}
          <div className="flex items-center justify-between px-5 py-3.5 bg-white border-b-2 border-amber-500 text-slate-950 shrink-0">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-amber-100 border border-amber-500 flex items-center justify-center text-slate-950">
                <Check className="w-4 h-4 stroke-[2.75]" />
              </div>
              <div>
                <span className="font-black text-sm tracking-tight block text-slate-950">
                  Sale Completed / بل مکمل ہو گیا
                </span>
                <span className="text-[11px] text-amber-800 font-mono font-bold block">
                  #{transaction.invoiceNumber}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              {onOpenBillPrintSettings && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenBillPrintSettings();
                  }}
                  className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-950 hover:bg-black border border-amber-500 text-amber-300 text-xs font-bold transition-all cursor-pointer"
                  title="Open Full Bill Print Settings Page"
                >
                  <Sliders className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Bill Settings</span>
                </button>
              )}
              {onSaveReceiptSettings && (
                <button
                  type="button"
                  onClick={() => setIsDesignerOpen(true)}
                  className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-400 text-slate-950 text-xs font-bold transition-all cursor-pointer"
                  title="Quick Receipt Customizer"
                >
                  <Sliders className="w-3.5 h-3.5 text-amber-700" />
                  <span className="hidden sm:inline">بل سیٹنگز</span>
                </button>
              )}

              <button
                onClick={onClose}
                className="p-1.5 text-slate-700 hover:text-slate-950 rounded-xl hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Paper Size Selector & Printer Settings */}
          <div className="px-4 py-2 bg-amber-50/60 border-b border-amber-200 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-black text-slate-900 flex items-center gap-1.5">
              <Printer className="w-3.5 h-3.5 text-amber-700" />
              <span>پرنٹر سائز ({activePaperSize.toUpperCase()}):</span>
            </span>

            <div className="flex items-center gap-1.5">
              <div className="flex items-center gap-1 bg-white p-0.5 rounded-xl border border-amber-300">
                {(['80mm', '58mm', 'a4'] as ReceiptPaperSize[]).map((size) => (
                  <button
                    key={size}
                    type="button"
                    onClick={() => handlePaperSizeSwitch(size)}
                    className={`px-2.5 py-1 rounded-lg font-black text-[11px] transition-all cursor-pointer ${
                      activePaperSize === size
                        ? 'bg-slate-950 text-amber-300 shadow-xs'
                        : 'text-slate-700 hover:text-slate-950'
                    }`}
                  >
                    {size.toUpperCase()}
                  </button>
                ))}
              </div>
              {onOpenPrinterSettings && (
                <button
                  type="button"
                  onClick={onOpenPrinterSettings}
                  className="px-2.5 py-1 rounded-xl bg-white border border-slate-300 hover:bg-slate-50 text-slate-900 font-bold text-[11px] flex items-center gap-1 cursor-pointer"
                  title="Printer Settings"
                >
                  <Settings className="w-3 h-3 text-amber-700" />
                  <span>Printers</span>
                </button>
              )}
            </div>
          </div>

          {/* Unified Print Preview Area (Exact 1:1 with Paper Output) */}
          <div className="p-3 sm:p-5 bg-slate-100 overflow-y-auto flex-1 flex justify-center items-start">
            <div
              id="printable-receipt"
              className="w-full flex flex-col items-center gap-2"
            >
              <iframe
                ref={iframeRef}
                title="Customer Sales Bill Print Preview"
                data-testid="receipt-thermal-preview-iframe"
                srcDoc={thermalPreviewHtml}
                onLoad={syncIframeHeight}
                style={{ height: `${iframeHeight}px` }}
                className={`bg-white border-2 border-amber-500/80 rounded-lg shadow-xl transition-all ${
                  activePaperSize === '58mm'
                    ? 'w-[245px]'
                    : activePaperSize === '80mm'
                    ? 'w-[335px]'
                    : 'w-full max-w-[680px]'
                }`}
              />
            </div>
          </div>

          {/* Action Buttons */}
          <div className="p-3.5 bg-white border-t border-slate-200 shrink-0 space-y-2">
            {printFeedback && (
              <div
                className={`text-xs font-bold rounded-xl px-3 py-2 border flex items-center justify-between gap-2 ${
                  printFeedback.type === 'success'
                    ? 'text-emerald-900 bg-emerald-50 border-emerald-300'
                    : 'text-red-900 bg-red-50 border-red-300'
                }`}
              >
                <div className="flex items-center gap-2">
                  {printFeedback.type === 'error' ? (
                    <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
                  ) : (
                    <Check className="w-4 h-4 shrink-0 text-emerald-600" />
                  )}
                  <span>{printFeedback.message}</span>
                </div>
                {printFeedback.type === 'error' && /Duplicate print prevented/i.test(printFeedback.message) && (
                  <button
                    type="button"
                    onClick={() => void handlePrint(true)}
                    className="px-2 py-1 rounded-lg bg-red-600 text-white text-[10px] font-black shrink-0 cursor-pointer"
                  >
                    Print Again
                  </button>
                )}
              </div>
            )}
            {shareFeedback && (
              <div className="text-center text-xs font-bold text-slate-900 bg-amber-50 border border-amber-300 rounded-xl py-1.5">
                {shareFeedback}
              </div>
            )}
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                disabled={isPrinting}
                onClick={() => void handlePrint(false)}
                data-testid="receipt-print-bill-btn"
                className="col-span-2 flex items-center justify-center gap-1.5 py-2.5 px-3 bg-slate-950 hover:bg-black disabled:bg-slate-400 text-amber-300 border border-amber-500 rounded-xl font-black text-xs transition-colors cursor-pointer shadow-sm active:scale-98"
              >
                <Printer className="w-4 h-4" />
                <span>{isPrinting ? 'Printing...' : 'Print Bill (پرنٹ کریں)'}</span>
              </button>
              <button
                type="button"
                disabled={isTestingPrint}
                onClick={() => void handleTestPrint()}
                data-testid="receipt-test-print-btn"
                className="flex items-center justify-center gap-1 py-2.5 px-2 bg-amber-50 hover:bg-amber-100 disabled:opacity-50 text-slate-950 border border-amber-400 rounded-xl font-bold text-xs transition-colors cursor-pointer active:scale-98"
                title="Send Test Print to Thermal Printer"
              >
                <Play className="w-3.5 h-3.5 text-amber-700" />
                <span>{isTestingPrint ? 'Testing...' : 'Test Print'}</span>
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handleWhatsAppShare}
                className="flex items-center justify-center gap-1.5 py-2.5 px-3 bg-slate-100 hover:bg-slate-200 text-slate-900 border border-slate-300 rounded-xl font-bold text-xs transition-colors cursor-pointer active:scale-98"
              >
                <Share2 className="w-4 h-4 text-amber-700" />
                <span>Share Receipt</span>
              </button>
              <button
                onClick={onNewSale}
                className="py-2.5 px-4 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-xl font-black text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer shadow-xs active:scale-98"
              >
                <span>Next Sale (اگلا بل)</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Embedded Receipt Designer Modal */}
      {onSaveReceiptSettings && (
        <ReceiptDesignerModal
          isOpen={isDesignerOpen}
          onClose={() => setIsDesignerOpen(false)}
          settings={currentSettings}
          onSaveSettings={onSaveReceiptSettings}
          sampleTransaction={transaction}
          onOpenFullBillPrintSettings={
            onOpenBillPrintSettings
              ? () => {
                  setIsDesignerOpen(false);
                  onClose();
                  onOpenBillPrintSettings();
                }
              : undefined
          }
        />
      )}
    </>
  );
};

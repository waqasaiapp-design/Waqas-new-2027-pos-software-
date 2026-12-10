import React, { useEffect, useRef, useState } from 'react';
import { X, Printer, CheckCircle2, AlertCircle } from 'lucide-react';
import { PurchaseTransaction, StoreBranding, PrinterPaperSize } from '../types/pos';
import {
  buildPurchaseInvoiceHtml,
  getCachedMartReceiptSettings,
  printPurchaseInvoice,
} from '../utils/printerService';

interface PrintPurchaseModalProps {
  isOpen: boolean;
  purchase: PurchaseTransaction | null;
  onClose: () => void;
  branding?: StoreBranding;
}

export const PrintPurchaseModal: React.FC<PrintPurchaseModalProps> = ({
  isOpen,
  purchase,
  onClose,
  branding,
}) => {
  const [paperSize, setPaperSize] = useState<PrinterPaperSize>(
    () => getCachedMartReceiptSettings().paperSize || 'a4'
  );
  const [isPrinting, setIsPrinting] = useState(false);
  const [printFeedback, setPrintFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [iframeHeight, setIframeHeight] = useState<number>(640);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      setPaperSize(getCachedMartReceiptSettings().paperSize || 'a4');
      setPrintFeedback(null);
    }
  }, [isOpen, purchase?.purchaseInvoiceNo]);

  if (!isOpen || !purchase) return null;

  const activeReceiptSettings = getCachedMartReceiptSettings();
  const previewHtml = buildPurchaseInvoiceHtml(purchase, branding, paperSize, activeReceiptSettings);

  const handlePrint = async () => {
    setIsPrinting(true);
    setPrintFeedback(null);
    const result = await printPurchaseInvoice(purchase, branding, paperSize, activeReceiptSettings);
    setIsPrinting(false);
    setPrintFeedback({
      type: result.ok ? 'success' : 'error',
      message: result.message,
    });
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

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 backdrop-blur-xs overflow-y-auto">
      <div className="w-full max-w-2xl rounded-2xl bg-white shadow-2xl overflow-hidden border-2 border-amber-500/80 my-auto flex flex-col max-h-[94vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 bg-white border-b-2 border-amber-500 text-slate-950 shrink-0">
          <div className="flex items-center gap-2">
            <Printer className="w-5 h-5 text-amber-700" />
            <div>
              <h3 className="font-black text-sm text-slate-950">Purchase Invoice Voucher</h3>
              <span className="text-[11px] font-mono font-bold text-amber-800">
                #{purchase.purchaseInvoiceNo}
              </span>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-slate-600 hover:text-slate-950 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Paper size bar */}
        <div className="px-4 py-2 bg-amber-50/60 border-b border-amber-200 flex items-center justify-between text-xs shrink-0">
          <span className="font-black text-slate-900">Paper Format:</span>
          <div className="flex items-center gap-1 bg-white p-0.5 rounded-xl border border-amber-300">
            {(['a4', '80mm', '58mm'] as PrinterPaperSize[]).map((sz) => (
              <button
                key={sz}
                type="button"
                onClick={() => setPaperSize(sz)}
                className={`px-2.5 py-1 rounded-lg font-black text-[11px] cursor-pointer transition-colors ${
                  paperSize === sz ? 'bg-slate-950 text-amber-300' : 'text-slate-700 hover:text-slate-950'
                }`}
              >
                {sz.toUpperCase()}
              </button>
            ))}
          </div>
        </div>

        {/* Unified White + Black + Gold Purchase Invoice Preview */}
        <div className="p-4 bg-slate-100 flex justify-center flex-1 overflow-y-auto">
          <div id="printable-receipt" className="w-full flex justify-center">
            <iframe
              ref={iframeRef}
              title="Purchase Invoice Print Preview"
              data-testid="purchase-print-preview-iframe"
              srcDoc={previewHtml}
              onLoad={syncIframeHeight}
              style={{ height: `${iframeHeight}px` }}
              className={`bg-white border-2 border-amber-500/80 rounded-lg shadow-xl transition-all ${
                paperSize === '58mm'
                  ? 'w-[245px]'
                  : paperSize === '80mm'
                  ? 'w-[335px]'
                  : 'w-full max-w-[680px]'
              }`}
            />
          </div>
        </div>

        {/* Buttons & Feedback */}
        <div className="p-3 bg-white border-t border-slate-200 space-y-2 shrink-0">
          {printFeedback && (
            <div
              className={`text-xs font-bold rounded-xl px-3 py-2 border flex items-center gap-2 ${
                printFeedback.type === 'success'
                  ? 'text-emerald-900 bg-emerald-50 border-emerald-300'
                  : 'text-red-900 bg-red-50 border-red-300'
              }`}
            >
              {printFeedback.type === 'error' ? (
                <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
              ) : (
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
              )}
              <span>{printFeedback.message}</span>
            </div>
          )}
          <div className="flex justify-between gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-bold cursor-pointer"
            >
              Close
            </button>
            <button
              type="button"
              disabled={isPrinting}
              onClick={handlePrint}
              data-testid="print-purchase-invoice-btn"
              className="px-5 py-2 bg-slate-950 hover:bg-black disabled:bg-slate-400 text-amber-300 border border-amber-500 rounded-xl text-xs font-black flex items-center gap-1.5 transition-colors shadow-xs cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span>{isPrinting ? 'Sending to Printer...' : 'Print Invoice'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

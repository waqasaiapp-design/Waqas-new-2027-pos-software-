import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  RotateCcw,
  Save,
  Eye,
  Type,
  Layout,
  CheckCircle2,
  Lock,
  ShieldCheck,
  Store,
  Printer,
} from 'lucide-react';
import {
  ReceiptSettings,
  ReceiptPaperSize,
  DEFAULT_RECEIPT_SETTINGS,
  SaleTransaction,
} from '../types/pos';
import {
  buildSaleReceiptHtml,
  getCachedSoftwareOwnerProfile,
  getSanitizedReceiptSettings,
} from '../utils/printerService';

interface ReceiptDesignerModalProps {
  isOpen: boolean;
  onClose: () => void;
  settings: ReceiptSettings;
  onSaveSettings: (settings: ReceiptSettings) => void;
  sampleTransaction?: SaleTransaction | null;
  onOpenFullBillPrintSettings?: () => void;
}

export const ReceiptDesignerModal: React.FC<ReceiptDesignerModalProps> = ({
  isOpen,
  onClose,
  settings,
  onSaveSettings,
  sampleTransaction,
  onOpenFullBillPrintSettings,
}) => {
  const [activeTab, setActiveTab] = useState<'mart' | 'content' | 'paper' | 'sections'>('mart');
  const [current, setCurrent] = useState<ReceiptSettings>(() =>
    getSanitizedReceiptSettings(settings)
  );
  const [isSavedAlert, setIsSavedAlert] = useState(false);
  const [showRestoreConfirm, setShowRestoreConfirm] = useState(false);
  const [iframeHeight, setIframeHeight] = useState<number>(620);
  const [softwareProfile, setSoftwareProfile] = useState(() => getCachedSoftwareOwnerProfile());
  const previewIframeRef = useRef<HTMLIFrameElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      setCurrent(getSanitizedReceiptSettings(settings));
      setSoftwareProfile(getCachedSoftwareOwnerProfile());
    }
  }, [isOpen, settings]);

  useEffect(() => {
    const onSwUpdate = () => setSoftwareProfile(getCachedSoftwareOwnerProfile());
    window.addEventListener('waqas_software_owner_updated', onSwUpdate);
    return () => window.removeEventListener('waqas_software_owner_updated', onSwUpdate);
  }, []);

  if (!isOpen) return null;

  const handleSave = () => {
    const clean = getSanitizedReceiptSettings(current);
    onSaveSettings(clean);
    setIsSavedAlert(true);
    setTimeout(() => {
      setIsSavedAlert(false);
      onClose();
    }, 900);
  };

  const handleRestoreDefault = () => {
    setCurrent(getSanitizedReceiptSettings(DEFAULT_RECEIPT_SETTINGS));
    setShowRestoreConfirm(false);
  };

  const previewTx: SaleTransaction = sampleTransaction || {
    invoiceNumber: 'WM-398512',
    dateTime:
      new Date().toLocaleDateString('en-GB') +
      ' ' +
      new Date().toLocaleTimeString('en-PK', { hour: '2-digit', minute: '2-digit' }),
    mode: 'sale',
    items: [
      {
        id: '1',
        product: {
          id: 'p1',
          name: 'Dalda Cooking Oil 5L',
          barcode: '8961001234501',
          price: 2850,
          costPrice: 2600,
          stock: 20,
          category: 'Groceries',
          unit: 'Tin',
        },
        quantity: 1,
        unitPrice: 2850,
        discountAmount: 0,
        lineTotal: 2850,
      },
      {
        id: '2',
        product: {
          id: 'p2',
          name: 'Coca Cola 1.5L',
          barcode: '5449000054227',
          price: 220,
          costPrice: 185,
          stock: 40,
          category: 'Beverages',
          unit: 'Bottle',
        },
        quantity: 2,
        unitPrice: 220,
        discountAmount: 0,
        lineTotal: 440,
      },
    ],
    subtotal: 3290,
    discount: 90,
    taxAmount: 0,
    grandTotal: 3200,
    paymentMethod: 'cash',
    cashTendered: 3500,
    changeDue: 300,
    cashierName: 'Cashier',
    customerName: 'Haji Aslam Khan',
    customerPhone: '03001234567',
    status: 'completed',
  };

  const liveHtml = buildSaleReceiptHtml(
    previewTx,
    {
      storeName: current.storeName || 'WAQAS MART',
      primaryName: (current.storeName || 'WAQAS MART').split(' ')[0] || 'WAQAS',
      accentName: (current.storeName || 'WAQAS MART').split(' ').slice(1).join(' ') || 'MART',
      subtitle: current.tagline || 'Better Shop Better Business',
    },
    current,
    current.paperSize
  );

  const syncIframeHeight = () => {
    try {
      const doc = previewIframeRef.current?.contentDocument;
      if (doc?.documentElement) {
        setIframeHeight(Math.max(440, Math.min(2400, doc.documentElement.scrollHeight + 16)));
      }
    } catch {}
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xs p-2 sm:p-4 overflow-y-auto">
      <div className="w-full max-w-6xl bg-white rounded-3xl shadow-2xl border-2 border-amber-500/80 overflow-hidden flex flex-col max-h-[92vh] my-auto">
        {/* Modal Top Header */}
        <div className="px-5 py-4 bg-white border-b-2 border-amber-500 text-slate-950 flex items-center justify-between shadow-xs">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-amber-100 flex items-center justify-center border border-amber-500 shadow-xs">
              <Printer className="w-5 h-5 text-slate-950" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-black tracking-tight text-slate-950">
                  Unified Print Design &amp; Mart Settings
                </h2>
                <span className="text-[10px] bg-slate-950 text-amber-300 px-2 py-0.5 rounded-md font-black uppercase tracking-wider border border-amber-500">
                  White + Black + Gold
                </span>
              </div>
              <p className="text-xs text-amber-900 font-urdu mt-0.5">
                مارٹ کا نام، پتہ اور بل کی تفصیلات سیٹ کریں — سافٹ ویئر اونر برانڈنگ مستقل اور محفوظ ہے
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {onOpenFullBillPrintSettings && (
              <button
                type="button"
                onClick={onOpenFullBillPrintSettings}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-950 hover:bg-black border border-amber-500 text-amber-300 text-xs font-bold transition-all cursor-pointer"
                title="Open Full Bill Print Settings Page"
              >
                <Layout className="w-3.5 h-3.5" />
                <span>Full Bill Print Settings</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowRestoreConfirm(true)}
              className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-300 text-slate-900 text-xs font-bold transition-all cursor-pointer"
              title="Restore Default Mart Settings"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>ڈیفالٹ سیٹنگز</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 text-slate-700 hover:text-slate-950 rounded-xl hover:bg-slate-100 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {isSavedAlert && (
          <div className="bg-slate-950 text-amber-300 px-4 py-2 flex items-center justify-center gap-2 text-xs font-bold">
            <CheckCircle2 className="w-4 h-4" />
            <span>مارٹ رسید کی ترتیبات محفوظ ہو گئیں!</span>
          </div>
        )}

        <div className="flex-1 flex flex-col lg:flex-row overflow-hidden">
          {/* LEFT COLUMN */}
          <div className="lg:w-7/12 flex flex-col border-b lg:border-b-0 lg:border-r border-slate-200 bg-slate-50 overflow-hidden">
            {/* Permanent Software Owner Locked Notice */}
            <div
              data-testid="locked-software-owner-banner"
              className="m-3 mb-0 p-3.5 rounded-2xl bg-amber-50 border-2 border-amber-500 text-slate-950 shadow-xs"
            >
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  <Lock className="w-4 h-4 text-amber-700 shrink-0" />
                  <span className="text-xs font-black uppercase tracking-wider">
                    Permanent Software Owner Branding (Locked)
                  </span>
                </div>
                <span className="inline-flex items-center gap-1 text-[10px] font-black bg-slate-950 text-amber-300 px-2 py-0.5 rounded">
                  <ShieldCheck className="w-3 h-3" />
                  <span>Super Admin Only</span>
                </span>
              </div>
              <div className="mt-2 text-xs font-bold text-slate-900 grid grid-cols-1 sm:grid-cols-2 gap-1">
                <div>Software: {softwareProfile.softwareName}</div>
                <div>Owner: {softwareProfile.ownerName}</div>
                <div>WhatsApp: {softwareProfile.whatsappNumber}</div>
                <div>Contact: {softwareProfile.mobileNumber}</div>
              </div>
              <p className="mt-1.5 text-[11px] font-semibold text-amber-950">
                This header and Urdu advertisement are permanently printed at the top of every receipt, invoice, and report. Shop users cannot edit or hide this section.
              </p>
            </div>

            {/* Tabs */}
            <div className="flex items-center border-b border-slate-200 bg-white px-3 pt-2 mt-3 gap-1 overflow-x-auto">
              {[
                { id: 'mart' as const, label: 'Mart Identity', icon: Store },
                { id: 'content' as const, label: 'Titles & Notes', icon: Type },
                { id: 'paper' as const, label: 'Paper Size', icon: Printer },
                { id: 'sections' as const, label: 'Fields Visibility', icon: Layout },
              ].map((t) => {
                const Icon = t.icon;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setActiveTab(t.id)}
                    className={`flex items-center gap-1.5 px-3 py-2.5 text-xs font-black rounded-t-xl transition-all border-b-2 cursor-pointer whitespace-nowrap ${
                      activeTab === t.id
                        ? 'border-amber-600 text-slate-950 bg-amber-50/70'
                        : 'border-transparent text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 text-amber-700" />
                    <span>{t.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
              {activeTab === 'mart' && (
                <div className="p-4 bg-white rounded-2xl border border-slate-200 shadow-xs space-y-3">
                  <h4 className="text-xs font-black text-slate-900 uppercase tracking-wider">
                    Mart Subheader Details (Shown Below Software Owner Header)
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="text-[11px] font-bold text-slate-700 block mb-1">
                        Mart Name (اسٹور کا نام)
                      </label>
                      <input
                        type="text"
                        value={current.storeName}
                        onChange={(e) => setCurrent({ ...current, storeName: e.target.value })}
                        className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl font-bold"
                        placeholder="WAQAS MART"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-slate-700 block mb-1">
                        Mart Urdu Name (اختیاری)
                      </label>
                      <input
                        type="text"
                        value={current.storeUrduName || ''}
                        onChange={(e) => setCurrent({ ...current, storeUrduName: e.target.value })}
                        className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl font-urdu text-right"
                        placeholder="وقاص مارٹ"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-slate-700 block mb-1">
                        Mart Tagline
                      </label>
                      <input
                        type="text"
                        value={current.tagline}
                        onChange={(e) => setCurrent({ ...current, tagline: e.target.value })}
                        className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl font-medium"
                        placeholder="Better Shop Better Business"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-slate-700 block mb-1">
                        Mart Phone (Leave blank if not set)
                      </label>
                      <input
                        type="text"
                        value={current.phone}
                        onChange={(e) => setCurrent({ ...current, phone: e.target.value })}
                        className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl font-medium"
                        placeholder="e.g. 0300-0000000"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="text-[11px] font-bold text-slate-700 block mb-1">
                        Mart Address (Leave blank if not set)
                      </label>
                      <input
                        type="text"
                        value={current.address}
                        onChange={(e) => setCurrent({ ...current, address: e.target.value })}
                        className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl font-medium"
                        placeholder="Shop address..."
                      />
                    </div>
                  </div>
                </div>
              )}

              {activeTab === 'content' && (
                <div className="p-4 bg-white rounded-2xl border border-slate-200 shadow-xs space-y-3">
                  <h4 className="text-xs font-black text-slate-900 uppercase tracking-wider">
                    Bill Title &amp; Mart Footer Policy
                  </h4>
                  <div>
                    <label className="text-[11px] font-bold text-slate-700 block mb-1">
                      Receipt Title Badge
                    </label>
                    <input
                      type="text"
                      value={current.receiptTitle}
                      onChange={(e) => setCurrent({ ...current, receiptTitle: e.target.value })}
                      className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl font-bold"
                      placeholder="CUSTOMER SALES BILL / کیش میمو"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-slate-700 block mb-1">
                      Custom Store Note / Return Policy (Shown above credit line)
                    </label>
                    <textarea
                      rows={2}
                      value={current.footerPromo}
                      onChange={(e) => setCurrent({ ...current, footerPromo: e.target.value })}
                      className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl font-urdu text-right"
                      placeholder="تبدیلی کے لیے ۳ دن کے اندر اصل بل لانا ضروری ہے۔"
                    />
                  </div>
                </div>
              )}

              {activeTab === 'paper' && (
                <div className="p-4 bg-white rounded-2xl border border-slate-200 shadow-xs space-y-3">
                  <label className="text-xs font-black text-slate-900 uppercase tracking-wider block">
                    Thermal Printer &amp; Paper Size
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { id: '80mm', title: '80 mm (Standard)', desc: 'Standard thermal POS printer' },
                      { id: '58mm', title: '58 mm (Compact)', desc: 'Portable small thermal printer' },
                      { id: 'a4', title: 'A4 Full Page', desc: 'Laser / Inkjet office printer' },
                    ].map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setCurrent({ ...current, paperSize: item.id as ReceiptPaperSize })}
                        className={`p-3 rounded-xl border text-left cursor-pointer transition-all ${
                          current.paperSize === item.id
                            ? 'border-amber-600 bg-amber-50 shadow-xs'
                            : 'border-slate-200 bg-white hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-black text-xs text-slate-950">{item.title}</span>
                          {current.paperSize === item.id && (
                            <CheckCircle2 className="w-4 h-4 text-amber-700" />
                          )}
                        </div>
                        <p className="text-[10px] text-slate-600 mt-0.5">{item.desc}</p>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {activeTab === 'sections' && (
                <div className="p-4 bg-white rounded-2xl border border-slate-200 shadow-xs space-y-3">
                  <h4 className="text-xs font-black text-slate-900 uppercase tracking-wider">
                    Show / Hide Bill Details
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {[
                      { key: 'showCashierName', label: 'Cashier Name' },
                      { key: 'showCustomerDetails', label: 'Customer Name & Phone' },
                      { key: 'showItemizedDiscount', label: 'Discount Line' },
                      { key: 'showTax', label: 'Tax / VAT Line' },
                      { key: 'showPaymentMethod', label: 'Payment Method & Paid/Balance' },
                      { key: 'showChangeDue', label: 'Change Returned' },
                      { key: 'showBarcode', label: 'Invoice Verification Barcode' },
                      { key: 'showFooterNotes', label: 'Store Return Policy Note' },
                    ].map((item) => (
                      <label
                        key={item.key}
                        className="flex items-center justify-between p-2.5 rounded-xl border border-slate-200 bg-slate-50/70 cursor-pointer"
                      >
                        <span className="text-xs font-bold text-slate-800">{item.label}</span>
                        <input
                          type="checkbox"
                          checked={Boolean((current as any)[item.key])}
                          onChange={(e) => setCurrent({ ...current, [item.key]: e.target.checked })}
                          className="w-4 h-4 accent-amber-600 rounded"
                        />
                      </label>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Bottom Actions Bar */}
            <div className="p-4 bg-white border-t border-slate-200 flex items-center justify-between gap-3">
              {showRestoreConfirm ? (
                <div className="flex items-center gap-2 bg-amber-50 border border-amber-300 px-3 py-1.5 rounded-xl text-xs">
                  <span className="font-bold text-amber-900">ڈیفالٹ بحال کریں؟</span>
                  <button
                    type="button"
                    onClick={handleRestoreDefault}
                    className="px-2.5 py-1 rounded-lg bg-amber-600 text-white font-bold cursor-pointer"
                  >
                    Confirm
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowRestoreConfirm(false)}
                    className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-slate-700 font-bold cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowRestoreConfirm(true)}
                  className="text-xs text-slate-600 hover:text-slate-900 font-bold cursor-pointer"
                >
                  Restore Defaults
                </button>
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSave}
                  className="flex items-center gap-2 px-5 py-2 bg-slate-950 hover:bg-black text-amber-300 border border-amber-500 rounded-xl text-xs font-black shadow-md cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  <span>Save Changes</span>
                </button>
              </div>
            </div>
          </div>

          {/* RIGHT COLUMN: LIVE UNIFIED PRINT PREVIEW */}
          <div className="lg:w-5/12 bg-slate-200/80 p-4 sm:p-5 flex flex-col items-center justify-start overflow-y-auto">
            <div className="w-full flex items-center justify-between mb-3 px-1 text-slate-800 text-xs font-black">
              <span className="flex items-center gap-1.5">
                <Eye className="w-4 h-4 text-amber-700" />
                <span>Live Print Preview</span>
              </span>
              <span className="text-[10px] bg-white px-2 py-0.5 rounded-full border border-amber-400 font-mono">
                {current.paperSize.toUpperCase()}
              </span>
            </div>

            <iframe
              ref={previewIframeRef}
              title="Receipt Designer Live Preview"
              data-testid="designer-live-preview-iframe"
              srcDoc={liveHtml}
              onLoad={syncIframeHeight}
              style={{ height: `${iframeHeight}px` }}
              className={`bg-white border-2 border-amber-500 rounded-lg shadow-2xl ${
                current.paperSize === '58mm'
                  ? 'w-[245px]'
                  : current.paperSize === '80mm'
                  ? 'w-[335px]'
                  : 'w-full'
              }`}
            />
          </div>
        </div>
      </div>
    </div>
  );
};

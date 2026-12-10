import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Edit3,
  Eye,
  FileText,
  Image as ImageIcon,
  Languages,
  LayoutTemplate,
  ListChecks,
  Lock,
  Palette,
  Printer,
  RotateCcw,
  Save,
  ShieldCheck,
  Sparkles,
  Store,
  Table2,
  Trash2,
  Upload,
  X,
  AlertCircle,
} from 'lucide-react';
import {
  BillBorderStyle,
  BillDocumentTypeKey,
  BillFontScale,
  BillHighlightTheme,
  BillLanguageMode,
  BillLogoPosition,
  BillShopNameStyle,
  BillSpacingSize,
  BillTableColumnConfig,
  BillTextAlignment,
  BillTotalRowConfig,
  DEFAULT_BILL_DOCUMENT_TITLES,
  DEFAULT_RECEIPT_SETTINGS,
  PrinterPaperSize,
  ReceiptSettings,
  SaleReturn,
  SaleTransaction,
  PurchaseReturn,
  PurchaseTransaction,
  StoreBranding,
} from '../types/pos';
import { FullScreenPageHeader } from './FullScreenPageHeader';
import {
  buildCustomerPaymentSlipHtml,
  buildPurchaseInvoiceHtml,
  buildPurchaseReturnReceiptHtml,
  buildSaleReceiptHtml,
  buildSaleReturnReceiptHtml,
  getCachedSoftwareOwnerProfile,
  getSanitizedReceiptSettings,
  loadPrinterSettings,
  runTestPrint,
  savePrinterSettings,
  setCachedMartReceiptSettings,
} from '../utils/printerService';
import {
  fetchMartBillPrintSettings,
  resetMartBillPrintSettings,
  saveMartBillPrintSettings,
} from '../utils/authClient';

export interface BillPrintSettingsPageProps {
  receiptSettings: ReceiptSettings;
  branding: StoreBranding;
  shopId?: string;
  sampleTransaction?: SaleTransaction | null;
  onSaveSettings: (settings: ReceiptSettings) => void;
  onUpdateBranding?: (branding: StoreBranding) => void;
  onBackToHome: () => void;
}

type EditorSectionId =
  | 'mart'
  | 'header'
  | 'titles'
  | 'table'
  | 'totals'
  | 'paper'
  | 'footer';

const HEADER_BG_PRESETS = [
  { label: 'Classic White', hex: '#ffffff' },
  { label: 'Warm Cream', hex: '#fffbeb' },
  { label: 'Soft Slate', hex: '#f8fafc' },
  { label: 'Jet Black', hex: '#09090b' },
  { label: 'Deep Navy', hex: '#0f172a' },
];

const TEXT_COLOR_PRESETS = [
  { label: 'Pure Black', hex: '#000000' },
  { label: 'Charcoal', hex: '#0f172a' },
  { label: 'Rich Gold', hex: '#b45309' },
  { label: 'Crisp White', hex: '#ffffff' },
  { label: 'Warm Amber', hex: '#d97706' },
];

function buildSampleDocuments(martName: string, phone: string) {
  const nowStr = '10 Dec 2026, 03:45 PM';
  const todayDate = '10/12/2026';
  const createdIso = '2026-12-10T10:45:00.000Z';
  const saleTx: SaleTransaction = {
    invoiceNumber: 'INV-88421',
    dateTime: nowStr,
    mode: 'sale',
    status: 'completed',
    cashierName: 'Main Counter',
    customerId: 'CUST-104',
    customerName: 'Haji Muhammad Aslam',
    customerPhone: '0300-1234567',
    paymentMethod: 'credit',
    cashTendered: 2000,
    changeDue: 0,
    subtotal: 3450,
    discount: 150,
    taxAmount: 50,
    grandTotal: 3350,
    items: [
      {
        id: 'sample-1',
        product: {
          id: 'p1',
          name: 'Dalda Cooking Oil 5L Tin',
          urduName: 'ڈالڈا کوکنگ آئل 5 لیٹر',
          barcode: '896100112201',
          sku: 'OIL-5L',
          price: 2850,
          costPrice: 2620,
          stock: 24,
          category: 'Groceries',
          unit: 'Tin',
        },
        quantity: 1,
        unitPrice: 2850,
        discountAmount: 100,
        lineTotal: 2750,
      },
      {
        id: 'sample-2',
        product: {
          id: 'p2',
          name: 'Tapal Danedar Tea 450g',
          urduName: 'ٹپال دانے دار چائے',
          barcode: '896100994412',
          sku: 'TEA-450',
          price: 700,
          costPrice: 630,
          stock: 38,
          category: 'Tea & Coffee',
          unit: 'Pack',
        },
        quantity: 1,
        unitPrice: 700,
        discountAmount: 50,
        lineTotal: 650,
      },
    ],
  };

  const purchaseTx: PurchaseTransaction = {
    id: 'PUR-501',
    purchaseInvoiceNo: 'PUR-2026-501',
    purchaseDate: todayDate,
    supplierId: 'SUP-01',
    supplierName: 'Al-Rehman Wholesale Traders',
    supplierInvoiceNo: 'WH-9910',
    paymentMethod: 'cash',
    amountPaid: 45000,
    remainingBalance: 5000,
    subtotal: 50000,
    totalDiscount: 0,
    totalTax: 0,
    grandTotal: 50000,
    userName: 'Mart Admin',
    createdAt: createdIso,
    status: 'saved',
    items: [
      {
        id: 'pi-1',
        productId: 'p1',
        productName: 'Dalda Cooking Oil 5L Carton (4x)',
        barcode: '896100112201',
        currentStock: 24,
        quantity: 5,
        purchaseCost: 10000,
        discount: 0,
        tax: 0,
        lineTotal: 50000,
      },
    ],
  };

  const saleReturnTx: SaleReturn = {
    id: 'SR-204',
    returnNumber: 'SR-2026-204',
    originalInvoiceNumber: 'INV-88421',
    date: todayDate,
    dateTime: nowStr,
    cashierName: 'Main Counter',
    customerId: 'CUST-104',
    customerName: 'Haji Muhammad Aslam',
    refundMethod: 'cash',
    totalRefund: 650,
    reason: 'Sealed pack exchanged',
    createdAt: createdIso,
    items: [
      {
        productId: 'p2',
        productName: 'Tapal Danedar Tea 450g',
        barcode: '896100994412',
        quantity: 1,
        unitPrice: 650,
        total: 650,
        condition: 'resaleable',
      },
    ],
  };

  const purchaseReturnTx: PurchaseReturn = {
    id: 'PR-109',
    returnNumber: 'PR-2026-109',
    originalInvoiceNumber: 'PUR-2026-501',
    supplierId: 'SUP-01',
    supplierName: 'Al-Rehman Wholesale Traders',
    date: todayDate,
    refundType: 'reduce_payable',
    totalRefund: 10000,
    notes: '1 damaged carton returned',
    createdAt: createdIso,
    items: [
      {
        productId: 'p1',
        productName: 'Dalda Cooking Oil 5L Carton',
        barcode: '896100112201',
        quantity: 1,
        purchasePrice: 10000,
        lineTotal: 10000,
      },
    ],
  };

  const customerSlipParams = {
    receiptNo: 'UDH-7741',
    dateTime: nowStr,
    customerName: 'Haji Muhammad Aslam',
    customerId: 'CUST-104',
    phone: phone || '0300-1234567',
    previousBalance: 12500,
    creditAdded: 0,
    receivedAmount: 5000,
    currentBalance: 7500,
    paymentMethod: 'Cash Recovery',
    notes: `Received at ${martName || 'Mart Counter'}`,
  };

  return {
    saleTx,
    purchaseTx,
    saleReturnTx,
    purchaseReturnTx,
    customerSlipParams,
  };
}

async function compressLogoFileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read selected image file.'));
    reader.onload = () => {
      const rawDataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!rawDataUrl) {
        reject(new Error('Invalid image file content.'));
        return;
      }
      const img = new Image();
      img.onerror = () => reject(new Error('Could not decode image file.'));
      img.onload = () => {
        try {
          const maxDim = 360;
          let targetW = img.width || 200;
          let targetH = img.height || 200;
          if (targetW > maxDim || targetH > maxDim) {
            const ratio = Math.min(maxDim / targetW, maxDim / targetH);
            targetW = Math.max(24, Math.round(targetW * ratio));
            targetH = Math.max(24, Math.round(targetH * ratio));
          }
          const canvas = document.createElement('canvas');
          canvas.width = targetW;
          canvas.height = targetH;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(rawDataUrl);
            return;
          }
          ctx.clearRect(0, 0, targetW, targetH);
          ctx.drawImage(img, 0, 0, targetW, targetH);
          const pngUrl = canvas.toDataURL('image/png');
          if (pngUrl.length <= 360_000) {
            resolve(pngUrl);
            return;
          }
          const jpegUrl = canvas.toDataURL('image/jpeg', 0.85);
          resolve(jpegUrl);
        } catch {
          resolve(rawDataUrl);
        }
      };
      img.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
  });
}

export const BillPrintSettingsPage: React.FC<BillPrintSettingsPageProps> = ({
  receiptSettings,
  branding,
  shopId,
  sampleTransaction,
  onSaveSettings,
  onUpdateBranding,
  onBackToHome,
}) => {
  const [draft, setDraft] = useState<ReceiptSettings>(() =>
    getSanitizedReceiptSettings(receiptSettings)
  );
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [isResetting, setIsResetting] = useState<boolean>(false);
  const [isTestingPrint, setIsTestingPrint] = useState<boolean>(false);
  const [showResetConfirm, setShowResetConfirm] = useState<boolean>(false);
  const [showFullPreviewModal, setShowFullPreviewModal] = useState<boolean>(false);
  const [activeSection, setActiveSection] = useState<EditorSectionId>('mart');
  const [mobilePane, setMobilePane] = useState<'customize' | 'preview'>('customize');
  const [previewDocType, setPreviewDocType] = useState<BillDocumentTypeKey>('sale');
  const [previewPaper, setPreviewPaper] = useState<PrinterPaperSize>(
    () => getSanitizedReceiptSettings(receiptSettings).paperSize || '80mm'
  );
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);
  const [iframeHeight, setIframeHeight] = useState<number>(640);
  const [softwareProfile, setSoftwareProfile] = useState(() => getCachedSoftwareOwnerProfile());

  const martNameInputRef = useRef<HTMLInputElement | null>(null);
  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const inlineIframeRef = useRef<HTMLIFrameElement | null>(null);
  const modalIframeRef = useRef<HTMLIFrameElement | null>(null);

  useEffect(() => {
    const clean = getSanitizedReceiptSettings(receiptSettings);
    setDraft(clean);
    setPreviewPaper(clean.paperSize || '80mm');
  }, [receiptSettings]);

  // Fetch authoritative Mart Bill Print Settings from backend on mount
  useEffect(() => {
    let mounted = true;
    fetchMartBillPrintSettings()
      .then((res) => {
        if (!mounted || !res) return;
        const clean = getSanitizedReceiptSettings(res.receiptSettings);
        setDraft(clean);
        setPreviewPaper(clean.paperSize || '80mm');
        setCachedMartReceiptSettings(clean, shopId);
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [shopId]);

  useEffect(() => {
    const onSwUpdate = () => setSoftwareProfile(getCachedSoftwareOwnerProfile());
    window.addEventListener('waqas_software_owner_updated', onSwUpdate);
    return () => window.removeEventListener('waqas_software_owner_updated', onSwUpdate);
  }, []);

  const updateDraft = (updater: (prev: ReceiptSettings) => ReceiptSettings) => {
    setDraft((prev) => updater(prev));
  };

  const previewBranding: StoreBranding = useMemo(() => {
    const name = (draft.storeName || branding.storeName || 'WAQAS MART').trim();
    const parts = name.split(/\s+/);
    return {
      ...branding,
      storeName: name,
      primaryName: parts[0] || branding.primaryName || 'WAQAS',
      accentName: parts.slice(1).join(' ') || branding.accentName || 'MART',
      subtitle: draft.tagline || branding.subtitle,
      logoUrl: draft.logoUrl || '',
    };
  }, [branding, draft.storeName, draft.tagline, draft.logoUrl]);

  const sampleDocs = useMemo(
    () => buildSampleDocuments(draft.storeName || 'WAQAS MART', draft.phone || ''),
    [draft.storeName, draft.phone]
  );

  const livePreviewHtml = useMemo(() => {
    const cleanDraft = getSanitizedReceiptSettings(draft);
    const tx = sampleTransaction || sampleDocs.saleTx;
    if (previewDocType === 'purchase') {
      return buildPurchaseInvoiceHtml(sampleDocs.purchaseTx, previewBranding, previewPaper, cleanDraft);
    }
    if (previewDocType === 'saleReturn') {
      return buildSaleReturnReceiptHtml(sampleDocs.saleReturnTx, previewBranding, cleanDraft, previewPaper);
    }
    if (previewDocType === 'purchaseReturn') {
      return buildPurchaseReturnReceiptHtml(
        sampleDocs.purchaseReturnTx,
        previewBranding,
        previewPaper,
        cleanDraft
      );
    }
    if (previewDocType === 'customerReceipt') {
      return buildCustomerPaymentSlipHtml(
        sampleDocs.customerSlipParams,
        previewBranding,
        cleanDraft,
        previewPaper
      );
    }
    return buildSaleReceiptHtml(tx, previewBranding, cleanDraft, previewPaper);
  }, [draft, previewBranding, previewDocType, previewPaper, sampleDocs, sampleTransaction]);

  const syncIframeHeight = (ref: React.RefObject<HTMLIFrameElement | null>) => {
    try {
      const doc = ref.current?.contentDocument;
      if (doc?.documentElement) {
        const h = Math.max(460, Math.min(2400, doc.documentElement.scrollHeight + 24));
        setIframeHeight(h);
      }
    } catch {}
  };

  const handleEditClick = () => {
    setShowResetConfirm(false);
    setActiveSection('mart');
    setMobilePane('customize');
    setFeedback({
      type: 'info',
      text: 'Mart Name & all shop business details are unlocked and ready to edit. Click Save Settings when finished.',
    });
    setTimeout(() => {
      martNameInputRef.current?.focus();
      martNameInputRef.current?.select();
    }, 50);
  };

  const handleSaveClick = async () => {
    if (isSaving) return;
    setIsSaving(true);
    setFeedback(null);
    const sanitized = getSanitizedReceiptSettings(draft);
    try {
      const apiRes = await saveMartBillPrintSettings(sanitized);
      const finalSaved = getSanitizedReceiptSettings(apiRes?.receiptSettings || sanitized);
      setDraft(finalSaved);
      setCachedMartReceiptSettings(finalSaved, shopId);
      onSaveSettings(finalSaved);
      if (onUpdateBranding && finalSaved.storeName) {
        onUpdateBranding({
          ...branding,
          storeName: finalSaved.storeName,
          subtitle: finalSaved.tagline || branding.subtitle,
          logoUrl: finalSaved.logoUrl || '',
        });
      }
      const pSettings = loadPrinterSettings();
      if (finalSaved.paperSize && pSettings.defaultReceiptSize !== finalSaved.paperSize) {
        savePrinterSettings({ ...pSettings, defaultReceiptSize: finalSaved.paperSize });
      }
      setFeedback({
        type: 'success',
        text: 'Mart Name & Bill Print Settings saved permanently for your Mart across all new and reprinted bills!',
      });
    } catch (err: any) {
      // Fallback to workspace sync if offline while notifying clearly
      setCachedMartReceiptSettings(sanitized, shopId);
      onSaveSettings(sanitized);
      setFeedback({
        type: 'info',
        text: err?.message
          ? `Saved locally and queued for sync (${err.message}).`
          : 'Saved locally and queued for sync.',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleResetConfirm = async () => {
    if (isResetting) return;
    setIsResetting(true);
    setFeedback(null);
    try {
      const apiRes = await resetMartBillPrintSettings();
      const resetSettings = getSanitizedReceiptSettings(
        apiRes?.receiptSettings || {
          ...DEFAULT_RECEIPT_SETTINGS,
          storeName: branding.storeName || DEFAULT_RECEIPT_SETTINGS.storeName,
        }
      );
      setDraft(resetSettings);
      setPreviewPaper(resetSettings.paperSize || '80mm');
      setCachedMartReceiptSettings(resetSettings, shopId);
      onSaveSettings(resetSettings);
      if (onUpdateBranding) {
        onUpdateBranding({
          ...branding,
          storeName: resetSettings.storeName || DEFAULT_RECEIPT_SETTINGS.storeName,
          subtitle: resetSettings.tagline || 'Better Shop Better Business',
          logoUrl: '',
        });
      }
      setShowResetConfirm(false);
      setFeedback({
        type: 'success',
        text: 'Mart bill design reset to clean defaults. Software Owner branding remains permanently locked; Mart Name remains editable.',
      });
    } catch {
      const fallbackReset = getSanitizedReceiptSettings({
        ...DEFAULT_RECEIPT_SETTINGS,
        storeName: DEFAULT_RECEIPT_SETTINGS.storeName,
      });
      setDraft(fallbackReset);
      setPreviewPaper(fallbackReset.paperSize || '80mm');
      setCachedMartReceiptSettings(fallbackReset, shopId);
      onSaveSettings(fallbackReset);
      if (onUpdateBranding) {
        onUpdateBranding({
          ...branding,
          storeName: fallbackReset.storeName || DEFAULT_RECEIPT_SETTINGS.storeName,
          subtitle: fallbackReset.tagline || 'Better Shop Better Business',
          logoUrl: '',
        });
      }
      setShowResetConfirm(false);
      setFeedback({
        type: 'info',
        text: 'Mart bill design reset locally. Software Owner branding remains permanently locked; Mart Name remains editable.',
      });
    } finally {
      setIsResetting(false);
    }
  };

  const handleTestPrint = async () => {
    if (isTestingPrint) return;
    setIsTestingPrint(true);
    setFeedback(null);
    try {
      const cleanDraft = getSanitizedReceiptSettings(draft);
      const basePrinter = loadPrinterSettings();
      const res = await runTestPrint(
        {
          ...basePrinter,
          defaultReceiptSize: previewPaper || cleanDraft.paperSize || '80mm',
        },
        previewBranding,
        cleanDraft
      );
      setFeedback({
        type: res.ok ? 'success' : 'error',
        text: res.message,
      });
    } finally {
      setIsTestingPrint(false);
    }
  };

  const handlePreviewBillClick = () => {
    setMobilePane('preview');
    setShowFullPreviewModal(true);
  };

  const handleLogoFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setFeedback({ type: 'error', text: 'Please select a PNG, JPG, or WEBP image file for your shop logo.' });
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setFeedback({ type: 'error', text: 'Logo image is larger than 5 MB. Please choose a smaller image.' });
      return;
    }
    try {
      const dataUrl = await compressLogoFileToDataUrl(file);
      updateDraft((prev) => ({
        ...prev,
        logoUrl: dataUrl,
        showLogo: true,
      }));
      setFeedback({ type: 'success', text: 'Shop logo updated in preview. Click Save Settings to apply permanently.' });
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Failed to load shop logo.' });
    }
  };

  const moveTableColumn = (index: number, delta: -1 | 1) => {
    updateDraft((prev) => {
      const list = [...(prev.tableColumns || [])];
      const nextIdx = index + delta;
      if (nextIdx < 0 || nextIdx >= list.length) return prev;
      const [moved] = list.splice(index, 1);
      list.splice(nextIdx, 0, moved);
      return { ...prev, tableColumns: list };
    });
  };

  const updateTableColumn = (index: number, patch: Partial<BillTableColumnConfig>) => {
    updateDraft((prev) => ({
      ...prev,
      tableColumns: (prev.tableColumns || []).map((col, idx) =>
        idx === index ? { ...col, ...patch } : col
      ),
    }));
  };

  const moveTotalRow = (index: number, delta: -1 | 1) => {
    updateDraft((prev) => {
      const list = [...(prev.totalRows || [])];
      const nextIdx = index + delta;
      if (nextIdx < 0 || nextIdx >= list.length) return prev;
      const [moved] = list.splice(index, 1);
      list.splice(nextIdx, 0, moved);
      return { ...prev, totalRows: list };
    });
  };

  const updateTotalRow = (index: number, patch: Partial<BillTotalRowConfig>) => {
    updateDraft((prev) => ({
      ...prev,
      totalRows: (prev.totalRows || []).map((row, idx) =>
        idx === index ? { ...row, ...patch } : row
      ),
    }));
  };

  const sectionItems: Array<{ id: EditorSectionId; label: string; icon: React.ComponentType<any> }> = [
    { id: 'mart', label: 'Mart Info & Logo', icon: Store },
    { id: 'header', label: 'Header & Colors', icon: Palette },
    { id: 'titles', label: 'Bill Titles', icon: FileText },
    { id: 'table', label: 'Product Table', icon: Table2 },
    { id: 'totals', label: 'Bill Totals', icon: ListChecks },
    { id: 'paper', label: 'Paper & Language', icon: Languages },
    { id: 'footer', label: 'Bill Footer', icon: LayoutTemplate },
  ];

  const renderSectionInputsDisabledNotice = () => null;

  return (
    <div
      data-testid="bill-print-settings-page"
      className="flex-1 flex flex-col min-h-full bg-slate-100 text-slate-900 overflow-x-hidden"
    >
      <FullScreenPageHeader
        title="BILL PRINT SETTINGS"
        subtitle="Customize your Mart Name & printed bills for thermal (58mm / 80mm) and A4 printers — only Software Owner header is locked"
        icon={<Printer className="w-4 h-4" />}
        storeName={draft.storeName || branding.storeName || 'WAQAS MART'}
        onBack={onBackToHome}
        actions={
          <span
            data-testid="bill-settings-mode-badge"
            className="px-3 py-1.5 rounded-lg text-xs font-bold border bg-emerald-500/20 border-emerald-400 text-emerald-200"
          >
            Mart Editable • Owner Locked
          </span>
        }
      />

      {/* Sticky Top Action Toolbar (Desktop + Tablet) */}
      <div className="bg-white border-b border-slate-200 px-3 sm:px-6 py-3 sticky top-0 z-20 shadow-xs">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2.5">
          {/* Mobile / Tablet Pane Toggle */}
          <div className="flex lg:hidden items-center bg-slate-100 p-1 rounded-xl border border-slate-200 w-full sm:w-auto">
            <button
              type="button"
              onClick={() => setMobilePane('customize')}
              data-testid="bill-settings-mobile-tab-customize"
              className={`flex-1 sm:flex-initial min-h-[44px] px-4 py-2 rounded-lg text-sm font-bold flex items-center justify-center gap-2 cursor-pointer transition-colors ${
                mobilePane === 'customize'
                  ? 'bg-slate-950 text-amber-300 shadow-xs'
                  : 'text-slate-700 hover:text-slate-950'
              }`}
            >
              <Edit3 className="w-4 h-4" />
              <span>Customize Settings</span>
            </button>
            <button
              type="button"
              onClick={() => setMobilePane('preview')}
              data-testid="bill-settings-mobile-tab-preview"
              className={`flex-1 sm:flex-initial min-h-[44px] px-4 py-2 rounded-lg text-sm font-bold flex items-center justify-center gap-2 cursor-pointer transition-colors ${
                mobilePane === 'preview'
                  ? 'bg-slate-950 text-amber-300 shadow-xs'
                  : 'text-slate-700 hover:text-slate-950'
              }`}
            >
              <Eye className="w-4 h-4" />
              <span>Live Preview</span>
            </button>
          </div>

          {/* 5 Required Action Buttons (Desktop / Tablet Top Bar) */}
          <div className="hidden sm:flex flex-wrap items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={handleEditClick}
              data-testid="bill-settings-edit-btn"
              className="min-h-[44px] px-4 py-2 rounded-xl text-xs sm:text-sm font-bold flex items-center gap-2 border cursor-pointer transition-colors bg-amber-100 border-amber-500 text-amber-950 hover:bg-amber-200"
            >
              <Edit3 className="w-4 h-4 text-amber-800" />
              <span>Edit Settings</span>
            </button>

            <button
              type="button"
              onClick={handleSaveClick}
              disabled={isSaving}
              data-testid="bill-settings-save-btn"
              className="min-h-[44px] px-5 py-2 rounded-xl bg-slate-950 hover:bg-black disabled:bg-slate-300 disabled:text-slate-500 text-amber-300 border border-amber-500 text-xs sm:text-sm font-black flex items-center gap-2 cursor-pointer disabled:cursor-not-allowed transition-colors shadow-xs"
            >
              <Save className="w-4 h-4" />
              <span>{isSaving ? 'Saving...' : 'Save Settings'}</span>
            </button>

            {showResetConfirm ? (
              <div className="flex items-center gap-1.5 bg-red-50 border border-red-300 px-2.5 py-1.5 rounded-xl">
                <span className="text-xs font-bold text-red-900">Reset Mart Design?</span>
                <button
                  type="button"
                  disabled={isResetting}
                  onClick={handleResetConfirm}
                  data-testid="bill-settings-reset-confirm-btn"
                  className="min-h-[34px] px-3 py-1 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-bold cursor-pointer"
                >
                  {isResetting ? 'Resetting...' : 'Confirm'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowResetConfirm(false)}
                  className="min-h-[34px] px-2.5 py-1 rounded-lg bg-white border border-slate-300 text-slate-700 text-xs font-bold cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setShowResetConfirm(true)}
                data-testid="bill-settings-reset-btn"
                className="min-h-[44px] px-4 py-2 rounded-xl bg-white hover:bg-red-50 border border-slate-300 hover:border-red-300 text-slate-800 hover:text-red-700 text-xs sm:text-sm font-bold flex items-center gap-2 cursor-pointer transition-colors"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Reset Mart Bill Design</span>
              </button>
            )}

            <button
              type="button"
              onClick={handlePreviewBillClick}
              data-testid="bill-settings-preview-btn"
              className="min-h-[44px] px-4 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-400 text-slate-950 text-xs sm:text-sm font-bold flex items-center gap-2 cursor-pointer transition-colors"
            >
              <Eye className="w-4 h-4 text-amber-700" />
              <span>Preview Bill</span>
            </button>

            <button
              type="button"
              onClick={handleTestPrint}
              disabled={isTestingPrint}
              data-testid="bill-settings-test-print-btn"
              className="min-h-[44px] px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-slate-950 text-xs sm:text-sm font-black flex items-center gap-2 cursor-pointer transition-colors shadow-xs"
            >
              <Printer className="w-4 h-4" />
              <span>{isTestingPrint ? 'Printing...' : 'Test Print'}</span>
            </button>
          </div>
        </div>

        {/* Feedback Banner */}
        {feedback && (
          <div
            data-testid="bill-settings-feedback"
            className={`max-w-7xl mx-auto mt-2.5 px-4 py-2.5 rounded-xl border text-xs sm:text-sm font-bold flex items-center justify-between gap-3 ${
              feedback.type === 'success'
                ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                : feedback.type === 'error'
                ? 'bg-red-50 border-red-300 text-red-900'
                : 'bg-amber-50 border-amber-300 text-slate-900'
            }`}
          >
            <div className="flex items-center gap-2">
              {feedback.type === 'error' ? (
                <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
              )}
              <span>{feedback.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="p-1 rounded-lg hover:bg-black/5 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>

      {/* Main Content Grid */}
      <div className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 py-4 sm:py-6 pb-24 sm:pb-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* LEFT COLUMN: PERMANENT LOCKED BRANDING + MART SETTINGS EDITOR */}
          <div
            className={`lg:col-span-7 space-y-5 ${
              mobilePane === 'preview' ? 'hidden lg:block' : 'block'
            }`}
          >
            {/* 1. PERMANENT LOCKED SOFTWARE OWNER BRANDING (NEVER EDITABLE BY MART) */}
            <section
              data-testid="bill-settings-locked-owner-card"
              aria-label="Permanent Software Owner Branding"
              className="rounded-2xl bg-slate-950 text-white border-2 border-amber-500 p-4 sm:p-5 shadow-md"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-amber-500/30">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-amber-500/20 border border-amber-400/50 flex items-center justify-center text-amber-300 shrink-0">
                    <Lock className="w-4 h-4" />
                  </div>
                  <div>
                    <h2 className="text-sm sm:text-base font-black tracking-tight text-amber-300">
                      Permanent Software Owner Branding (Protected)
                    </h2>
                    <p className="text-xs text-slate-300">
                      Only WAQAS POS SOFTWARE / Software Owner info is permanently locked. Your Mart Name &amp; shop details stay editable.
                    </p>
                  </div>
                </div>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-500 text-slate-950 text-[11px] font-black uppercase">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Read-Only</span>
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3.5 text-sm">
                <div className="bg-white/5 rounded-xl px-3.5 py-2.5 border border-white/10">
                  <span className="text-[11px] uppercase tracking-wider text-slate-400 block">
                    Software Name
                  </span>
                  <strong className="text-white font-black">{softwareProfile.softwareName}</strong>
                </div>
                <div className="bg-white/5 rounded-xl px-3.5 py-2.5 border border-white/10">
                  <span className="text-[11px] uppercase tracking-wider text-slate-400 block">
                    Software Owner
                  </span>
                  <strong className="text-white font-black">{softwareProfile.ownerName}</strong>
                </div>
                <div className="bg-white/5 rounded-xl px-3.5 py-2.5 border border-white/10">
                  <span className="text-[11px] uppercase tracking-wider text-slate-400 block">
                    WhatsApp Number
                  </span>
                  <strong className="text-amber-300 font-mono font-bold tabular-nums">
                    {softwareProfile.whatsappNumber}
                  </strong>
                </div>
                <div className="bg-white/5 rounded-xl px-3.5 py-2.5 border border-white/10">
                  <span className="text-[11px] uppercase tracking-wider text-slate-400 block">
                    Contact Number
                  </span>
                  <strong className="text-amber-300 font-mono font-bold tabular-nums">
                    {softwareProfile.mobileNumber}
                  </strong>
                </div>
              </div>

              <div
                dir="rtl"
                lang="ur"
                className="mt-3 rounded-xl bg-amber-500/10 border border-amber-400/30 px-3.5 py-2.5 text-right font-urdu text-xs sm:text-sm text-amber-200"
              >
                &ldquo;{softwareProfile.urduTagline}&rdquo;
              </div>
            </section>

            {/* Section Tabs Navigation */}
            <nav
              aria-label="Bill customization sections"
              className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar"
            >
              {sectionItems.map((sec) => {
                const Icon = sec.icon;
                const active = activeSection === sec.id;
                return (
                  <button
                    key={sec.id}
                    type="button"
                    data-testid={`bill-section-tab-${sec.id}`}
                    onClick={() => setActiveSection(sec.id)}
                    className={`min-h-[44px] px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold flex items-center gap-2 whitespace-nowrap border cursor-pointer transition-colors shrink-0 ${
                      active
                        ? 'bg-slate-950 text-amber-300 border-amber-500 shadow-xs'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50 hover:text-slate-950'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{sec.label}</span>
                  </button>
                );
              })}
            </nav>

            {/* Section Workspace Card */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-xs">
              {renderSectionInputsDisabledNotice()}

              {/* SECTION 1: MART OWNER INFORMATION & SHOP LOGO */}
              {activeSection === 'mart' && (
                <div className="space-y-5" data-testid="bill-section-mart">
                  <div>
                    <h3 className="text-base sm:text-lg font-black text-slate-950">
                      Mart Owner Information &amp; Shop Logo
                    </h3>
                    <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
                      Each Mart Owner controls only their own shop&apos;s header identity and logo.
                    </p>
                  </div>

                  {/* Logo Upload, Replace, Resize, Remove */}
                  <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <div className="w-16 h-16 rounded-xl border border-slate-300 bg-white flex items-center justify-center overflow-hidden shrink-0">
                          {draft.logoUrl ? (
                            <img
                              src={draft.logoUrl}
                              alt="Shop Logo Preview"
                              data-testid="bill-settings-logo-preview"
                              className="w-full h-full object-contain p-1"
                            />
                          ) : (
                            <ImageIcon className="w-6 h-6 text-slate-400" />
                          )}
                        </div>
                        <div>
                          <div className="text-sm font-bold text-slate-900">
                            Shop Logo / Picture (Optional)
                          </div>
                          <div className="text-xs text-slate-600">
                            {draft.logoUrl
                              ? `Logo active · Print width ${draft.logoWidthPx || 88}px`
                              : 'No logo uploaded — receipts print cleanly without broken icons'}
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          ref={logoInputRef}
                          type="file"
                          accept="image/png,image/jpeg,image/webp,image/svg+xml"
                          onChange={handleLogoFileSelected}
                          className="hidden"
                          data-testid="bill-settings-logo-input"
                        />
                        <button
                          type="button"
                          disabled={false}
                          onClick={() => logoInputRef.current?.click()}
                          data-testid="bill-settings-upload-logo-btn"
                          className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-950 hover:bg-black disabled:bg-slate-300 text-amber-300 disabled:text-slate-500 text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:cursor-not-allowed"
                        >
                          <Upload className="w-4 h-4" />
                          <span>{draft.logoUrl ? 'Replace Logo' : 'Upload Logo'}</span>
                        </button>
                        {draft.logoUrl && (
                          <button
                            type="button"
                            disabled={false}
                            onClick={() =>
                              updateDraft((prev) => ({
                                ...prev,
                                logoUrl: '',
                                showLogo: false,
                              }))
                            }
                            data-testid="bill-settings-remove-logo-btn"
                            className="min-h-[44px] px-3.5 py-2 rounded-xl bg-white hover:bg-red-50 disabled:opacity-50 border border-red-300 text-red-700 text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:cursor-not-allowed"
                          >
                            <Trash2 className="w-4 h-4" />
                            <span>Remove</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Logo Size & Position Controls */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-slate-200">
                      <div>
                        <div className="flex items-center justify-between text-xs font-bold text-slate-700 mb-1.5">
                          <span>Logo Width</span>
                          <span className="font-mono text-slate-950 tabular-nums">
                            {draft.logoWidthPx || 88}px
                          </span>
                        </div>
                        <input
                          type="range"
                          min={40}
                          max={240}
                          step={4}
                          disabled={false}
                          value={draft.logoWidthPx || 88}
                          onChange={(e) =>
                            updateDraft((prev) => ({
                              ...prev,
                              logoWidthPx: Number(e.target.value),
                            }))
                          }
                          className="w-full accent-amber-600 cursor-pointer disabled:opacity-50"
                        />
                        <div className="flex items-center gap-1.5 mt-2">
                          {[
                            { label: 'Small', px: 64 },
                            { label: 'Medium', px: 96 },
                            { label: 'Large', px: 148 },
                          ].map((preset) => (
                            <button
                              key={preset.label}
                              type="button"
                              disabled={false}
                              onClick={() =>
                                updateDraft((prev) => ({ ...prev, logoWidthPx: preset.px }))
                              }
                              className={`flex-1 min-h-[36px] rounded-lg text-xs font-bold border cursor-pointer disabled:opacity-50 ${
                                (draft.logoWidthPx || 88) === preset.px
                                  ? 'bg-slate-950 text-amber-300 border-amber-500'
                                  : 'bg-white text-slate-700 border-slate-300'
                              }`}
                            >
                              {preset.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div>
                        <label className="text-xs font-bold text-slate-700 block mb-1.5">
                          Logo Position on Bill
                        </label>
                        <div className="grid grid-cols-2 gap-1.5">
                          {(
                            [
                              { id: 'top_center', label: 'Top Center' },
                              { id: 'top_left', label: 'Top Left' },
                              { id: 'top_right', label: 'Top Right' },
                              { id: 'below_name', label: 'Below Name' },
                            ] as Array<{ id: BillLogoPosition; label: string }>
                          ).map((pos) => (
                            <button
                              key={pos.id}
                              type="button"
                              disabled={false}
                              onClick={() =>
                                updateDraft((prev) => ({ ...prev, logoPosition: pos.id }))
                              }
                              className={`min-h-[40px] px-2.5 py-1.5 rounded-lg text-xs font-bold border cursor-pointer disabled:opacity-50 ${
                                draft.logoPosition === pos.id
                                  ? 'bg-slate-950 text-amber-300 border-amber-500'
                                  : 'bg-white text-slate-700 border-slate-300'
                              }`}
                            >
                              {pos.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Mart Text Fields */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="text-xs font-bold text-slate-700 block mb-1.5">
                        Mart Name (Shop Name) — <span className="text-emerald-700">Always Editable</span>
                      </label>
                      <input
                        ref={martNameInputRef}
                        type="text"
                        data-testid="bill-input-storeName"
                        value={draft.storeName}
                        onChange={(e) =>
                          updateDraft((prev) => ({ ...prev, storeName: e.target.value }))
                        }
                        className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border-2 border-amber-400 bg-white text-sm font-bold text-slate-950 focus:outline-none focus:ring-2 focus:ring-amber-500"
                        placeholder="e.g. AL-MADINA SUPER STORE"
                      />
                    </div>

                    <div>
                      <label className="text-xs font-bold text-slate-700 block mb-1.5">
                        Mart Urdu Name (اختیاری)
                      </label>
                      <input
                        type="text"
                        dir="rtl"
                        disabled={false}
                        data-testid="bill-input-storeUrduName"
                        value={draft.storeUrduName || ''}
                        onChange={(e) =>
                          updateDraft((prev) => ({ ...prev, storeUrduName: e.target.value }))
                        }
                        className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white disabled:bg-slate-100 text-sm font-urdu text-right text-slate-950 focus:outline-none focus:ring-2 focus:ring-amber-500"
                        placeholder="المدینہ سپر سٹور"
                      />
                    </div>

                    <div>
                      <label className="text-xs font-bold text-slate-700 block mb-1.5">
                        Mart Owner Name
                      </label>
                      <input
                        type="text"
                        disabled={false}
                        data-testid="bill-input-martOwnerName"
                        value={draft.ownerName || ''}
                        onChange={(e) =>
                          updateDraft((prev) => ({ ...prev, ownerName: e.target.value }))
                        }
                        className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white disabled:bg-slate-100 text-sm font-semibold text-slate-950 focus:outline-none focus:ring-2 focus:ring-amber-500"
                        placeholder="e.g. Haji Tariq Mahmood"
                      />
                    </div>

                    <div>
                      <label className="text-xs font-bold text-slate-700 block mb-1.5">
                        Shop Tagline
                      </label>
                      <input
                        type="text"
                        disabled={false}
                        data-testid="bill-input-tagline"
                        value={draft.tagline || ''}
                        onChange={(e) =>
                          updateDraft((prev) => ({ ...prev, tagline: e.target.value }))
                        }
                        className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white disabled:bg-slate-100 text-sm font-semibold text-slate-950 focus:outline-none focus:ring-2 focus:ring-amber-500"
                        placeholder="Quality Products • Everyday Low Prices"
                      />
                    </div>

                    <div>
                      <label className="text-xs font-bold text-slate-700 block mb-1.5">
                        Mobile / Contact Number
                      </label>
                      <input
                        type="text"
                        disabled={false}
                        data-testid="bill-input-phone"
                        value={draft.phone || ''}
                        onChange={(e) =>
                          updateDraft((prev) => ({ ...prev, phone: e.target.value }))
                        }
                        className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white disabled:bg-slate-100 text-sm font-mono font-bold text-slate-950 focus:outline-none focus:ring-2 focus:ring-amber-500"
                        placeholder="0300-0000000"
                      />
                    </div>

                    <div>
                      <label className="text-xs font-bold text-slate-700 block mb-1.5">
                        WhatsApp Number
                      </label>
                      <input
                        type="text"
                        disabled={false}
                        data-testid="bill-input-whatsappNumber"
                        value={draft.whatsappNumber || ''}
                        onChange={(e) =>
                          updateDraft((prev) => ({ ...prev, whatsappNumber: e.target.value }))
                        }
                        className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white disabled:bg-slate-100 text-sm font-mono font-bold text-slate-950 focus:outline-none focus:ring-2 focus:ring-amber-500"
                        placeholder="0300-0000000"
                      />
                    </div>

                    <div>
                      <label className="text-xs font-bold text-slate-700 block mb-1.5">
                        Email Address
                      </label>
                      <input
                        type="email"
                        disabled={false}
                        data-testid="bill-input-email"
                        value={draft.email || ''}
                        onChange={(e) =>
                          updateDraft((prev) => ({ ...prev, email: e.target.value }))
                        }
                        className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white disabled:bg-slate-100 text-sm font-medium text-slate-950 focus:outline-none focus:ring-2 focus:ring-amber-500"
                        placeholder="shop@example.com"
                      />
                    </div>

                    <div>
                      <label className="text-xs font-bold text-slate-700 block mb-1.5">
                        NTN / STRN Number (Optional)
                      </label>
                      <input
                        type="text"
                        disabled={false}
                        data-testid="bill-input-ntnNumber"
                        value={draft.ntnNumber || ''}
                        onChange={(e) =>
                          updateDraft((prev) => ({ ...prev, ntnNumber: e.target.value }))
                        }
                        className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white disabled:bg-slate-100 text-sm font-mono font-bold text-slate-950 focus:outline-none focus:ring-2 focus:ring-amber-500"
                        placeholder="NTN 1234567-8"
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <label className="text-xs font-bold text-slate-700 block mb-1.5">
                        Shop Address
                      </label>
                      <input
                        type="text"
                        disabled={false}
                        data-testid="bill-input-address"
                        value={draft.address || ''}
                        onChange={(e) =>
                          updateDraft((prev) => ({ ...prev, address: e.target.value }))
                        }
                        className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white disabled:bg-slate-100 text-sm font-medium text-slate-950 focus:outline-none focus:ring-2 focus:ring-amber-500"
                        placeholder="Main Bazar, Shop #12, Multan"
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <label className="text-xs font-bold text-slate-700 block mb-1.5">
                        Additional Business Info (Branch, Timings, License, etc.)
                      </label>
                      <textarea
                        rows={2}
                        disabled={false}
                        data-testid="bill-input-additionalBusinessInfo"
                        value={draft.additionalBusinessInfo || ''}
                        onChange={(e) =>
                          updateDraft((prev) => ({
                            ...prev,
                            additionalBusinessInfo: e.target.value,
                          }))
                        }
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white disabled:bg-slate-100 text-sm font-medium text-slate-950 focus:outline-none focus:ring-2 focus:ring-amber-500"
                        placeholder="Open Daily 9:00 AM - 11:00 PM · Free Home Delivery"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* SECTION 2: BILL HEADER DESIGN & COLORS */}
              {activeSection === 'header' && (
                <div className="space-y-6" data-testid="bill-section-header">
                  <div>
                    <h3 className="text-base sm:text-lg font-black text-slate-950">
                      Bill Header Design &amp; Highlight Theme
                    </h3>
                    <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
                      Control header fields visibility, shop name style, alignment, borders, and gold or black highlights.
                    </p>
                  </div>

                  {/* Highlight Theme: Gold vs Simple Black */}
                  <div className="space-y-2">
                    <label className="text-xs font-bold text-slate-700 uppercase tracking-wider block">
                      Highlight Theme
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {(
                        [
                          {
                            id: 'gold',
                            title: 'Gold Highlights',
                            desc: 'Crisp black text with warm gold borders & badges',
                          },
                          {
                            id: 'black',
                            title: 'Simple Black Monochrome',
                            desc: 'High-contrast pure black & white thermal style',
                          },
                        ] as Array<{ id: BillHighlightTheme; title: string; desc: string }>
                      ).map((theme) => (
                        <button
                          key={theme.id}
                          type="button"
                          disabled={false}
                          data-testid={`bill-theme-${theme.id}`}
                          onClick={() =>
                            updateDraft((prev) => ({
                              ...prev,
                              highlightTheme: theme.id,
                              accentColor: theme.id === 'black' ? '#000000' : '#b45309',
                              headerBorder:
                                theme.id === 'gold' && prev.headerBorder === 'solid'
                                  ? 'gold'
                                  : prev.headerBorder,
                            }))
                          }
                          className={`p-3.5 rounded-xl border text-left cursor-pointer disabled:opacity-60 transition-colors ${
                            draft.highlightTheme === theme.id
                              ? 'border-amber-600 bg-amber-50'
                              : 'border-slate-200 bg-white hover:bg-slate-50'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-black text-sm text-slate-950 flex items-center gap-1.5">
                              <Sparkles className="w-4 h-4 text-amber-700" />
                              {theme.title}
                            </span>
                            {draft.highlightTheme === theme.id && (
                              <CheckCircle2 className="w-4 h-4 text-amber-700 shrink-0" />
                            )}
                          </div>
                          <p className="text-xs text-slate-600 mt-1">{theme.desc}</p>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Header Typography & Alignment */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="text-xs font-bold text-slate-700 block mb-1.5">
                        Shop Name Font Size
                      </label>
                      <div className="grid grid-cols-4 gap-1.5">
                        {(['small', 'medium', 'large', 'xlarge'] as BillFontScale[]).map((sz) => (
                          <button
                            key={sz}
                            type="button"
                            disabled={false}
                            onClick={() =>
                              updateDraft((prev) => ({ ...prev, shopNameFontSize: sz }))
                            }
                            className={`min-h-[42px] rounded-lg text-xs font-bold capitalize border cursor-pointer disabled:opacity-50 ${
                              draft.shopNameFontSize === sz
                                ? 'bg-slate-950 text-amber-300 border-amber-500'
                                : 'bg-white text-slate-700 border-slate-300'
                            }`}
                          >
                            {sz === 'xlarge' ? 'XL' : sz}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <label className="text-xs font-bold text-slate-700 block mb-1.5">
                        Shop Name Style
                      </label>
                      <select
                        disabled={false}
                        value={draft.shopNameFontStyle || 'bold'}
                        onChange={(e) =>
                          updateDraft((prev) => ({
                            ...prev,
                            shopNameFontStyle: e.target.value as BillShopNameStyle,
                          }))
                        }
                        className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 bg-white disabled:bg-slate-100 text-sm font-bold text-slate-900"
                      >
                        <option value="bold">Bold Modern</option>
                        <option value="uppercase">Uppercase Bold</option>
                        <option value="normal">Clean Regular</option>
                        <option value="serif">Classic Serif</option>
                        <option value="mono">Thermal Mono</option>
                      </select>
                    </div>

                    <div>
                      <label className="text-xs font-bold text-slate-700 block mb-1.5">
                        Header Text Alignment
                      </label>
                      <div className="grid grid-cols-3 gap-1.5">
                        {(
                          [
                            { id: 'left', label: 'Left', icon: AlignLeft },
                            { id: 'center', label: 'Center', icon: AlignCenter },
                            { id: 'right', label: 'Right', icon: AlignRight },
                          ] as Array<{ id: BillTextAlignment; label: string; icon: React.ComponentType<any> }>
                        ).map((al) => {
                          const Icon = al.icon;
                          return (
                            <button
                              key={al.id}
                              type="button"
                              disabled={false}
                              onClick={() =>
                                updateDraft((prev) => ({ ...prev, headerAlignment: al.id }))
                              }
                              className={`min-h-[44px] rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 border cursor-pointer disabled:opacity-50 ${
                                draft.headerAlignment === al.id
                                  ? 'bg-slate-950 text-amber-300 border-amber-500'
                                  : 'bg-white text-slate-700 border-slate-300'
                              }`}
                            >
                              <Icon className="w-3.5 h-3.5" />
                              <span>{al.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div>
                      <label className="text-xs font-bold text-slate-700 block mb-1.5">
                        General Bill Text Size
                      </label>
                      <div className="grid grid-cols-3 gap-1.5">
                        {(['small', 'medium', 'large'] as const).map((sz) => (
                          <button
                            key={sz}
                            type="button"
                            disabled={false}
                            onClick={() =>
                              updateDraft((prev) => ({ ...prev, fontSize: sz }))
                            }
                            className={`min-h-[44px] rounded-lg text-xs font-bold capitalize border cursor-pointer disabled:opacity-50 ${
                              draft.fontSize === sz
                                ? 'bg-slate-950 text-amber-300 border-amber-500'
                                : 'bg-white text-slate-700 border-slate-300'
                            }`}
                          >
                            {sz}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <label className="text-xs font-bold text-slate-700 block mb-1.5">
                        Header Spacing
                      </label>
                      <div className="grid grid-cols-3 gap-1.5">
                        {(['compact', 'normal', 'spacious'] as BillSpacingSize[]).map((sp) => (
                          <button
                            key={sp}
                            type="button"
                            disabled={false}
                            onClick={() =>
                              updateDraft((prev) => ({ ...prev, headerSpacing: sp }))
                            }
                            className={`min-h-[42px] rounded-lg text-xs font-bold capitalize border cursor-pointer disabled:opacity-50 ${
                              draft.headerSpacing === sp
                                ? 'bg-slate-950 text-amber-300 border-amber-500'
                                : 'bg-white text-slate-700 border-slate-300'
                            }`}
                          >
                            {sp}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <label className="text-xs font-bold text-slate-700 block mb-1.5">
                        Header Border Style
                      </label>
                      <select
                        disabled={false}
                        value={draft.headerBorder || 'gold'}
                        onChange={(e) =>
                          updateDraft((prev) => ({
                            ...prev,
                            headerBorder: e.target.value as BillBorderStyle,
                          }))
                        }
                        className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 bg-white disabled:bg-slate-100 text-sm font-bold text-slate-900"
                      >
                        <option value="gold">Gold Border (Elegant)</option>
                        <option value="solid">Solid Line</option>
                        <option value="dashed">Dashed Thermal Line</option>
                        <option value="double">Double Border</option>
                        <option value="none">No Border</option>
                      </select>
                    </div>
                  </div>

                  {/* Header Colors */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-200">
                    <div>
                      <label className="text-xs font-bold text-slate-700 block mb-2">
                        Header Background Color
                      </label>
                      <div className="flex flex-wrap items-center gap-2">
                        {HEADER_BG_PRESETS.map((c) => (
                          <button
                            key={c.hex}
                            type="button"
                            disabled={false}
                            title={c.label}
                            onClick={() =>
                              updateDraft((prev) => ({ ...prev, headerBgColor: c.hex }))
                            }
                            className={`w-9 h-9 rounded-lg border-2 cursor-pointer disabled:opacity-50 ${
                              draft.headerBgColor.toLowerCase() === c.hex.toLowerCase()
                                ? 'border-amber-600 ring-2 ring-amber-400'
                                : 'border-slate-300'
                            }`}
                            style={{ backgroundColor: c.hex }}
                          />
                        ))}
                        <input
                          type="color"
                          disabled={false}
                          value={draft.headerBgColor}
                          onChange={(e) =>
                            updateDraft((prev) => ({ ...prev, headerBgColor: e.target.value }))
                          }
                          aria-label="Custom Header Background Color"
                          className="w-9 h-9 rounded-lg border border-slate-300 cursor-pointer"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="text-xs font-bold text-slate-700 block mb-2">
                        Shop Name Color
                      </label>
                      <div className="flex flex-wrap items-center gap-2">
                        {TEXT_COLOR_PRESETS.map((c) => (
                          <button
                            key={c.hex}
                            type="button"
                            disabled={false}
                            title={c.label}
                            onClick={() =>
                              updateDraft((prev) => ({ ...prev, shopNameColor: c.hex }))
                            }
                            className={`w-9 h-9 rounded-lg border-2 cursor-pointer disabled:opacity-50 ${
                              (draft.shopNameColor || '#000000').toLowerCase() ===
                              c.hex.toLowerCase()
                                ? 'border-amber-600 ring-2 ring-amber-400'
                                : 'border-slate-300'
                            }`}
                            style={{ backgroundColor: c.hex }}
                          />
                        ))}
                        <input
                          type="color"
                          disabled={false}
                          value={draft.shopNameColor || '#000000'}
                          onChange={(e) =>
                            updateDraft((prev) => ({ ...prev, shopNameColor: e.target.value }))
                          }
                          aria-label="Custom Shop Name Color"
                          className="w-9 h-9 rounded-lg border border-slate-300 cursor-pointer"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Header Visibility Checkboxes */}
                  <div className="pt-2 border-t border-slate-200">
                    <label className="text-xs font-bold text-slate-700 uppercase tracking-wider block mb-3">
                      Show / Hide Header &amp; Slip Fields
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {(
                        [
                          { key: 'showLogo', label: 'Show Shop Logo' },
                          { key: 'showShopName', label: 'Show Mart / Shop Name' },
                          { key: 'showOwnerNameOnBill', label: 'Show Mart Owner Name' },
                          { key: 'showTaglineOnBill', label: 'Show Shop Tagline' },
                          { key: 'showAddressOnBill', label: 'Show Shop Address' },
                          { key: 'showPhoneOnBill', label: 'Show Mobile / Contact Number' },
                          { key: 'showWhatsappOnBill', label: 'Show WhatsApp Number' },
                          { key: 'showEmailOnBill', label: 'Show Email Address' },
                          { key: 'showNtnOnBill', label: 'Show NTN / STRN Number' },
                          { key: 'showAdditionalInfoOnBill', label: 'Show Additional Business Info' },
                          { key: 'showCashierName', label: 'Show Cashier Name' },
                          { key: 'showCustomerDetails', label: 'Show Customer Info' },
                          { key: 'showBarcode', label: 'Show Invoice Barcode' },
                        ] as Array<{ key: keyof ReceiptSettings; label: string }>
                      ).map((item) => (
                        <label
                          key={item.key}
                          className="min-h-[44px] flex items-center justify-between px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer"
                        >
                          <span className="text-sm font-semibold text-slate-800">
                            {item.label}
                          </span>
                          <input
                            type="checkbox"
                            disabled={false}
                            checked={Boolean(draft[item.key])}
                            onChange={(e) =>
                              updateDraft((prev) => ({
                                ...prev,
                                [item.key]: e.target.checked,
                              }))
                            }
                            className="w-5 h-5 accent-amber-600 rounded cursor-pointer"
                          />
                        </label>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* SECTION 3: CUSTOM BILL TITLES */}
              {activeSection === 'titles' && (
                <div className="space-y-5" data-testid="bill-section-titles">
                  <div>
                    <h3 className="text-base sm:text-lg font-black text-slate-950">
                      Custom Bill Titles (Per Document Type)
                    </h3>
                    <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
                      Set distinct titles for Sale Bills, Purchase Bills, Sale Returns, Purchase Returns, and Customer Udhaar Slips.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {(
                      [
                        {
                          key: 'sale',
                          label: 'Sale Bill Title',
                          placeholder: DEFAULT_BILL_DOCUMENT_TITLES.sale,
                        },
                        {
                          key: 'purchase',
                          label: 'Purchase Bill Title',
                          placeholder: DEFAULT_BILL_DOCUMENT_TITLES.purchase,
                        },
                        {
                          key: 'saleReturn',
                          label: 'Sale Return Bill Title',
                          placeholder: DEFAULT_BILL_DOCUMENT_TITLES.saleReturn,
                        },
                        {
                          key: 'purchaseReturn',
                          label: 'Purchase Return Bill Title',
                          placeholder: DEFAULT_BILL_DOCUMENT_TITLES.purchaseReturn,
                        },
                        {
                          key: 'customerReceipt',
                          label: 'Customer Receipt / Udhaar Slip Title',
                          placeholder: DEFAULT_BILL_DOCUMENT_TITLES.customerReceipt,
                        },
                      ] as Array<{ key: BillDocumentTypeKey; label: string; placeholder: string }>
                    ).map((doc) => (
                      <div key={doc.key} className={doc.key === 'customerReceipt' ? 'sm:col-span-2' : ''}>
                        <label className="text-xs font-bold text-slate-700 block mb-1.5">
                          {doc.label}
                        </label>
                        <input
                          type="text"
                          disabled={false}
                          data-testid={`bill-title-input-${doc.key}`}
                          value={draft.documentTitles?.[doc.key] || ''}
                          onChange={(e) => {
                            const val = e.target.value;
                            updateDraft((prev) => ({
                              ...prev,
                              receiptTitle: doc.key === 'sale' ? val : prev.receiptTitle,
                              documentTitles: {
                                ...DEFAULT_BILL_DOCUMENT_TITLES,
                                ...(prev.documentTitles || {}),
                                [doc.key]: val,
                              },
                            }));
                          }}
                          className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white disabled:bg-slate-100 text-sm font-bold text-slate-950 focus:outline-none focus:ring-2 focus:ring-amber-500"
                          placeholder={doc.placeholder}
                        />
                      </div>
                    ))}
                  </div>

                  {/* Title Styling */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-3 border-t border-slate-200">
                    <div>
                      <label className="text-xs font-bold text-slate-700 block mb-1.5">
                        Title Font Size
                      </label>
                      <div className="grid grid-cols-3 gap-1">
                        {(['small', 'medium', 'large'] as const).map((sz) => (
                          <button
                            key={sz}
                            type="button"
                            disabled={false}
                            onClick={() =>
                              updateDraft((prev) => ({ ...prev, titleFontSize: sz }))
                            }
                            className={`min-h-[40px] rounded-lg text-xs font-bold capitalize border cursor-pointer disabled:opacity-50 ${
                              draft.titleFontSize === sz
                                ? 'bg-slate-950 text-amber-300 border-amber-500'
                                : 'bg-white text-slate-700 border-slate-300'
                            }`}
                          >
                            {sz}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <label className="text-xs font-bold text-slate-700 block mb-1.5">
                        Title Alignment
                      </label>
                      <div className="grid grid-cols-3 gap-1">
                        {(['left', 'center', 'right'] as BillTextAlignment[]).map((al) => (
                          <button
                            key={al}
                            type="button"
                            disabled={false}
                            onClick={() =>
                              updateDraft((prev) => ({ ...prev, titleAlignment: al }))
                            }
                            className={`min-h-[40px] rounded-lg text-xs font-bold capitalize border cursor-pointer disabled:opacity-50 ${
                              draft.titleAlignment === al
                                ? 'bg-slate-950 text-amber-300 border-amber-500'
                                : 'bg-white text-slate-700 border-slate-300'
                            }`}
                          >
                            {al}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex items-end gap-3">
                      <label className="flex-1 min-h-[42px] flex items-center justify-between px-3 rounded-xl border border-slate-300 bg-slate-50 cursor-pointer">
                        <span className="text-xs font-bold text-slate-800">Bold Title</span>
                        <input
                          type="checkbox"
                          disabled={false}
                          checked={draft.titleBold !== false}
                          onChange={(e) =>
                            updateDraft((prev) => ({ ...prev, titleBold: e.target.checked }))
                          }
                          className="w-5 h-5 accent-amber-600 rounded"
                        />
                      </label>
                      <input
                        type="color"
                        disabled={false}
                        value={draft.titleColor || '#000000'}
                        onChange={(e) =>
                          updateDraft((prev) => ({ ...prev, titleColor: e.target.value }))
                        }
                        title="Bill Title Color"
                        className="w-11 h-11 rounded-xl border border-slate-300 cursor-pointer shrink-0"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* SECTION 4: PRODUCT TABLE CUSTOMIZATION */}
              {activeSection === 'table' && (
                <div className="space-y-5" data-testid="bill-section-table">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="text-base sm:text-lg font-black text-slate-950">
                        Product Table Columns &amp; Font Size
                      </h3>
                      <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
                        Show, hide, reorder, or adjust column width hints. Stored sale prices &amp; quantities never change.
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-xl border border-slate-200">
                      {(['small', 'medium', 'large'] as const).map((sz) => (
                        <button
                          key={sz}
                          type="button"
                          disabled={false}
                          onClick={() => updateDraft((prev) => ({ ...prev, tableFontSize: sz }))}
                          className={`min-h-[38px] px-3 rounded-lg text-xs font-bold capitalize cursor-pointer disabled:opacity-50 ${
                            draft.tableFontSize === sz
                              ? 'bg-slate-950 text-amber-300'
                              : 'text-slate-700 hover:text-slate-950'
                          }`}
                        >
                          {sz}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-2.5">
                    {(draft.tableColumns || []).map((col, idx) => (
                      <div
                        key={col.key}
                        data-testid={`bill-table-col-${col.key}`}
                        className={`p-3 rounded-xl border flex flex-wrap items-center justify-between gap-2.5 ${
                          col.visible
                            ? 'bg-white border-slate-300'
                            : 'bg-slate-50 border-slate-200 opacity-75'
                        }`}
                      >
                        <label className="flex items-center gap-3 min-w-[170px] cursor-pointer">
                          <input
                            type="checkbox"
                            disabled={false}
                            checked={col.visible}
                            onChange={(e) => updateTableColumn(idx, { visible: e.target.checked })}
                            className="w-5 h-5 accent-amber-600 rounded cursor-pointer"
                          />
                          <div>
                            <span className="text-sm font-bold text-slate-900 block">
                              {col.label}
                            </span>
                            <span className="text-[11px] font-urdu text-slate-500 block">
                              {col.urduLabel}
                            </span>
                          </div>
                        </label>

                        <div className="flex items-center gap-2 ml-auto">
                          <div className="flex items-center gap-1 text-xs text-slate-600">
                            <span className="hidden sm:inline">Width %</span>
                            <input
                              type="number"
                              min={5}
                              max={65}
                              disabled={false}
                              value={col.widthPct || 12}
                              onChange={(e) =>
                                updateTableColumn(idx, {
                                  widthPct: Math.max(5, Math.min(65, Number(e.target.value) || 12)),
                                })
                              }
                              className="w-16 min-h-[38px] px-2 rounded-lg border border-slate-300 bg-white disabled:bg-slate-100 text-xs font-mono font-bold text-center tabular-nums"
                            />
                          </div>

                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => moveTableColumn(idx, -1)}
                            title="Move Up"
                            className="w-10 h-10 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-40 flex items-center justify-center cursor-pointer"
                          >
                            <ArrowUp className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === (draft.tableColumns || []).length - 1}
                            onClick={() => moveTableColumn(idx, 1)}
                            title="Move Down"
                            className="w-10 h-10 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-40 flex items-center justify-center cursor-pointer"
                          >
                            <ArrowDown className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* SECTION 5: BILL TOTALS & PAYMENT SUMMARY */}
              {activeSection === 'totals' && (
                <div className="space-y-5" data-testid="bill-section-totals">
                  <div>
                    <h3 className="text-base sm:text-lg font-black text-slate-950">
                      Bill Totals &amp; Payment Summary Rows
                    </h3>
                    <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
                      Choose which totals appear, reorder rows, or emphasize Grand Total / Balance. Calculation math is 100% preserved.
                    </p>
                  </div>

                  <div className="space-y-2.5">
                    {(draft.totalRows || []).map((row, idx) => (
                      <div
                        key={row.key}
                        data-testid={`bill-total-row-${row.key}`}
                        className={`p-3 rounded-xl border flex flex-wrap items-center justify-between gap-2.5 ${
                          row.visible
                            ? 'bg-white border-slate-300'
                            : 'bg-slate-50 border-slate-200 opacity-75'
                        }`}
                      >
                        <label className="flex items-center gap-3 min-w-[180px] cursor-pointer">
                          <input
                            type="checkbox"
                            disabled={false}
                            checked={row.visible}
                            onChange={(e) => updateTotalRow(idx, { visible: e.target.checked })}
                            className="w-5 h-5 accent-amber-600 rounded cursor-pointer"
                          />
                          <div>
                            <span className="text-sm font-bold text-slate-900 block">
                              {row.label}
                            </span>
                            <span className="text-[11px] font-urdu text-slate-500 block">
                              {row.urduLabel}
                            </span>
                          </div>
                        </label>

                        <div className="flex items-center gap-2 ml-auto">
                          <button
                            type="button"
                            disabled={false}
                            onClick={() => updateTotalRow(idx, { emphasize: !row.emphasize })}
                            className={`min-h-[38px] px-3 rounded-lg text-xs font-bold border cursor-pointer disabled:opacity-50 ${
                              row.emphasize
                                ? 'bg-slate-950 text-amber-300 border-amber-500'
                                : 'bg-white text-slate-700 border-slate-300'
                            }`}
                          >
                            {row.emphasize ? 'Highlighted' : 'Highlight'}
                          </button>

                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => moveTotalRow(idx, -1)}
                            title="Move Up"
                            className="w-10 h-10 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-40 flex items-center justify-center cursor-pointer"
                          >
                            <ArrowUp className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === (draft.totalRows || []).length - 1}
                            onClick={() => moveTotalRow(idx, 1)}
                            title="Move Down"
                            className="w-10 h-10 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-40 flex items-center justify-center cursor-pointer"
                          >
                            <ArrowDown className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* SECTION 6: PAPER SIZE & BILL LANGUAGE */}
              {activeSection === 'paper' && (
                <div className="space-y-6" data-testid="bill-section-paper">
                  <div>
                    <h3 className="text-base sm:text-lg font-black text-slate-950">
                      Paper Size &amp; Bill Language
                    </h3>
                    <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
                      Match your shop&apos;s thermal roll or A4 printer and select Urdu RTL, English LTR, or Mixed layout.
                    </p>
                  </div>

                  {/* Paper Size Selector */}
                  <div>
                    <label className="text-xs font-bold text-slate-700 uppercase tracking-wider block mb-2.5">
                      Default Bill Paper Size
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      {(
                        [
                          { id: '58mm', title: '58mm Thermal', desc: 'Compact portable roll' },
                          { id: '80mm', title: '80mm Thermal', desc: 'Standard POS counter roll' },
                          { id: 'a4', title: 'A4 Full Page', desc: 'Office laser / inkjet sheet' },
                        ] as Array<{ id: PrinterPaperSize; title: string; desc: string }>
                      ).map((sz) => (
                        <button
                          key={sz.id}
                          type="button"
                          disabled={false}
                          data-testid={`bill-paper-size-${sz.id}`}
                          onClick={() => {
                            updateDraft((prev) => ({ ...prev, paperSize: sz.id }));
                            setPreviewPaper(sz.id);
                          }}
                          className={`p-4 rounded-xl border text-left cursor-pointer disabled:opacity-60 transition-colors ${
                            draft.paperSize === sz.id
                              ? 'border-amber-600 bg-amber-50'
                              : 'border-slate-200 bg-white hover:bg-slate-50'
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-sm font-black text-slate-950">{sz.title}</span>
                            {draft.paperSize === sz.id && (
                              <CheckCircle2 className="w-4 h-4 text-amber-700" />
                            )}
                          </div>
                          <p className="text-xs text-slate-600 mt-1">{sz.desc}</p>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Language Mode Selector */}
                  <div className="pt-2 border-t border-slate-200">
                    <label className="text-xs font-bold text-slate-700 uppercase tracking-wider block mb-2.5">
                      Bill Language &amp; Text Direction
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      {(
                        [
                          {
                            id: 'urdu',
                            title: 'Urdu (اردو RTL)',
                            desc: 'Right-to-left Urdu labels & Nastaleeq alignment',
                          },
                          {
                            id: 'english',
                            title: 'English (LTR)',
                            desc: 'Clean English labels left-to-right',
                          },
                          {
                            id: 'mixed',
                            title: 'Mixed (Urdu + English)',
                            desc: 'Bilingual Pakistani supermarket layout',
                          },
                        ] as Array<{ id: BillLanguageMode; title: string; desc: string }>
                      ).map((lang) => (
                        <button
                          key={lang.id}
                          type="button"
                          disabled={false}
                          data-testid={`bill-language-${lang.id}`}
                          onClick={() =>
                            updateDraft((prev) => ({ ...prev, billLanguage: lang.id }))
                          }
                          className={`p-4 rounded-xl border text-left cursor-pointer disabled:opacity-60 transition-colors ${
                            draft.billLanguage === lang.id
                              ? 'border-amber-600 bg-amber-50'
                              : 'border-slate-200 bg-white hover:bg-slate-50'
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-sm font-black text-slate-950">{lang.title}</span>
                            {draft.billLanguage === lang.id && (
                              <CheckCircle2 className="w-4 h-4 text-amber-700" />
                            )}
                          </div>
                          <p className="text-xs text-slate-600 mt-1">{lang.desc}</p>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* SECTION 7: BILL FOOTER SETTINGS */}
              {activeSection === 'footer' && (
                <div className="space-y-5" data-testid="bill-section-footer">
                  <div>
                    <h3 className="text-base sm:text-lg font-black text-slate-950">
                      Bill Footer &amp; Customer Note Settings
                    </h3>
                    <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
                      Customize your Mart&apos;s thank you messages, return policy, footer contact, spacing, and border.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="text-xs font-bold text-slate-700 block mb-1.5">
                        Thank You Message (English)
                      </label>
                      <input
                        type="text"
                        disabled={false}
                        data-testid="bill-input-footerThankYouEn"
                        value={draft.thankYouMessage || ''}
                        onChange={(e) =>
                          updateDraft((prev) => ({ ...prev, thankYouMessage: e.target.value }))
                        }
                        className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white disabled:bg-slate-100 text-sm font-semibold text-slate-950"
                        placeholder="Thank you for shopping with us!"
                      />
                    </div>

                    <div>
                      <label className="text-xs font-bold text-slate-700 block mb-1.5">
                        Thank You Message (Urdu)
                      </label>
                      <input
                        type="text"
                        dir="rtl"
                        disabled={false}
                        data-testid="bill-input-footerThankYouUrdu"
                        value={draft.thankYouUrduMessage || ''}
                        onChange={(e) =>
                          updateDraft((prev) => ({
                            ...prev,
                            thankYouUrduMessage: e.target.value,
                          }))
                        }
                        className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white disabled:bg-slate-100 text-sm font-urdu text-right text-slate-950"
                        placeholder="آپ کی خریداری کا شکریہ!"
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <label className="text-xs font-bold text-slate-700 block mb-1.5">
                        Additional English Footer Message / Policy
                      </label>
                      <input
                        type="text"
                        disabled={false}
                        data-testid="bill-input-footerMessageEn"
                        value={draft.footerEnglishMessage || ''}
                        onChange={(e) =>
                          updateDraft((prev) => ({
                            ...prev,
                            footerEnglishMessage: e.target.value,
                          }))
                        }
                        className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white disabled:bg-slate-100 text-sm font-medium text-slate-950"
                        placeholder="Goods can be exchanged within 3 days with original receipt."
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <label className="text-xs font-bold text-slate-700 block mb-1.5">
                        Urdu Return Policy / Promo Message
                      </label>
                      <textarea
                        rows={2}
                        dir="rtl"
                        disabled={false}
                        data-testid="bill-input-footerPromo"
                        value={draft.footerPromo || ''}
                        onChange={(e) =>
                          updateDraft((prev) => ({ ...prev, footerPromo: e.target.value }))
                        }
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white disabled:bg-slate-100 text-sm font-urdu text-right text-slate-950"
                        placeholder="تبدیلی کے لیے ۳ دن کے اندر اصل بل لانا ضروری ہے۔"
                      />
                    </div>
                  </div>

                  {/* Footer Formatting & Toggles */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-3 border-t border-slate-200">
                    <div>
                      <label className="text-xs font-bold text-slate-700 block mb-1.5">
                        Footer Alignment
                      </label>
                      <div className="grid grid-cols-3 gap-1">
                        {(['left', 'center', 'right'] as BillTextAlignment[]).map((al) => (
                          <button
                            key={al}
                            type="button"
                            disabled={false}
                            onClick={() =>
                              updateDraft((prev) => ({ ...prev, footerAlignment: al }))
                            }
                            className={`min-h-[40px] rounded-lg text-xs font-bold capitalize border cursor-pointer disabled:opacity-50 ${
                              draft.footerAlignment === al
                                ? 'bg-slate-950 text-amber-300 border-amber-500'
                                : 'bg-white text-slate-700 border-slate-300'
                            }`}
                          >
                            {al}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <label className="text-xs font-bold text-slate-700 block mb-1.5">
                        Footer Font Size
                      </label>
                      <div className="grid grid-cols-3 gap-1">
                        {(['small', 'medium', 'large'] as const).map((sz) => (
                          <button
                            key={sz}
                            type="button"
                            disabled={false}
                            onClick={() =>
                              updateDraft((prev) => ({ ...prev, footerFontSize: sz }))
                            }
                            className={`min-h-[40px] rounded-lg text-xs font-bold capitalize border cursor-pointer disabled:opacity-50 ${
                              draft.footerFontSize === sz
                                ? 'bg-slate-950 text-amber-300 border-amber-500'
                                : 'bg-white text-slate-700 border-slate-300'
                            }`}
                          >
                            {sz}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <label className="text-xs font-bold text-slate-700 block mb-1.5">
                        Footer Spacing
                      </label>
                      <div className="grid grid-cols-3 gap-1">
                        {(['compact', 'normal', 'spacious'] as BillSpacingSize[]).map((sp) => (
                          <button
                            key={sp}
                            type="button"
                            disabled={false}
                            onClick={() =>
                              updateDraft((prev) => ({ ...prev, footerSpacing: sp }))
                            }
                            className={`min-h-[40px] rounded-lg text-xs font-bold capitalize border cursor-pointer disabled:opacity-50 ${
                              draft.footerSpacing === sp
                                ? 'bg-slate-950 text-amber-300 border-amber-500'
                                : 'bg-white text-slate-700 border-slate-300'
                            }`}
                          >
                            {sp}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="text-xs font-bold text-slate-700 block mb-1.5">
                        Footer Divider Border
                      </label>
                      <select
                        disabled={false}
                        value={draft.footerBorder || 'dashed'}
                        onChange={(e) =>
                          updateDraft((prev) => ({
                            ...prev,
                            footerBorder: e.target.value as BillBorderStyle,
                          }))
                        }
                        className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 bg-white disabled:bg-slate-100 text-sm font-bold text-slate-900"
                      >
                        <option value="dashed">Dashed Thermal Divider</option>
                        <option value="gold">Gold Divider</option>
                        <option value="solid">Solid Black Line</option>
                        <option value="double">Double Line</option>
                        <option value="none">No Divider</option>
                      </select>
                    </div>

                    <div className="flex flex-col justify-end gap-2">
                      <label className="min-h-[44px] flex items-center justify-between px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer">
                        <span className="text-xs sm:text-sm font-bold text-slate-800">
                          Show Mart Footer Notes
                        </span>
                        <input
                          type="checkbox"
                          disabled={false}
                          checked={draft.showFooterNotes !== false}
                          onChange={(e) =>
                            updateDraft((prev) => ({
                              ...prev,
                              showFooterNotes: e.target.checked,
                            }))
                          }
                          className="w-5 h-5 accent-amber-600 rounded"
                        />
                      </label>
                      <label className="min-h-[44px] flex items-center justify-between px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer">
                        <span className="text-xs sm:text-sm font-bold text-slate-800">
                          Show Mart Phone in Footer
                        </span>
                        <input
                          type="checkbox"
                          disabled={false}
                          checked={draft.showShopContactInFooter !== false}
                          onChange={(e) =>
                            updateDraft((prev) => ({
                              ...prev,
                              showShopContactInFooter: e.target.checked,
                            }))
                          }
                          className="w-5 h-5 accent-amber-600 rounded"
                        />
                      </label>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* RIGHT COLUMN: LIVE RESPONSIVE BILL PREVIEW */}
          <div
            className={`lg:col-span-5 lg:sticky lg:top-[84px] ${
              mobilePane === 'customize' ? 'hidden lg:block' : 'block'
            }`}
          >
            <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
              <div className="px-4 py-3 bg-slate-950 text-white flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Eye className="w-4 h-4 text-amber-400" />
                  <span className="text-sm font-black">Live Bill Preview</span>
                </div>
                <div className="flex items-center gap-1 bg-white/10 p-0.5 rounded-lg">
                  {(['58mm', '80mm', 'a4'] as PrinterPaperSize[]).map((sz) => (
                    <button
                      key={sz}
                      type="button"
                      data-testid={`bill-preview-paper-${sz}`}
                      onClick={() => setPreviewPaper(sz)}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-black uppercase cursor-pointer ${
                        previewPaper === sz
                          ? 'bg-amber-400 text-slate-950'
                          : 'text-slate-200 hover:text-white'
                      }`}
                    >
                      {sz}
                    </button>
                  ))}
                </div>
              </div>

              {/* Sample Document Type Selector */}
              <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                {(
                  [
                    { id: 'sale', label: 'Sale Bill' },
                    { id: 'purchase', label: 'Purchase' },
                    { id: 'saleReturn', label: 'Sale Return' },
                    { id: 'purchaseReturn', label: 'Pur. Return' },
                    { id: 'customerReceipt', label: 'Udhaar Slip' },
                  ] as Array<{ id: BillDocumentTypeKey; label: string }>
                ).map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    data-testid={`bill-preview-doc-${d.id}`}
                    onClick={() => setPreviewDocType(d.id)}
                    className={`min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-bold whitespace-nowrap border cursor-pointer shrink-0 ${
                      previewDocType === d.id
                        ? 'bg-slate-950 text-amber-300 border-amber-500'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                    }`}
                  >
                    {d.label}
                  </button>
                ))}
              </div>

              {/* Preview Paper Viewport */}
              <div className="p-3 sm:p-4 bg-slate-200/80 flex justify-center overflow-x-auto max-h-[75vh] overflow-y-auto">
                <iframe
                  ref={inlineIframeRef}
                  title="Mart Bill Live Preview"
                  data-testid="bill-settings-live-preview-iframe"
                  srcDoc={livePreviewHtml}
                  onLoad={() => syncIframeHeight(inlineIframeRef)}
                  style={{ height: `${iframeHeight}px` }}
                  className={`bg-white border-2 border-amber-500/80 rounded-lg shadow-xl max-w-full ${
                    previewPaper === '58mm'
                      ? 'w-[245px]'
                      : previewPaper === '80mm'
                      ? 'w-[335px]'
                      : 'w-full'
                  }`}
                />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Compact Sticky Mobile Bottom Action Bar (<= 12% viewport height, clean touch targets) */}
      <div className="sm:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur-md border-t border-slate-200 px-3 py-2 shadow-lg">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleSaveClick}
            disabled={isSaving}
            data-testid="bill-settings-mobile-save-btn"
            className="flex-1 min-h-[44px] px-2.5 rounded-xl bg-slate-950 text-amber-300 border border-amber-500 text-xs font-black flex items-center justify-center gap-1 cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{isSaving ? 'Saving...' : 'Save'}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowResetConfirm(true)}
            data-testid="bill-settings-mobile-reset-btn"
            className="min-h-[44px] px-2.5 rounded-xl bg-white border border-slate-300 text-slate-800 text-xs font-bold flex items-center justify-center gap-1 cursor-pointer"
            title="Reset Mart Bill Design"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset</span>
          </button>

          <button
            type="button"
            onClick={handlePreviewBillClick}
            data-testid="bill-settings-mobile-preview-btn"
            className="min-h-[44px] px-2.5 rounded-xl bg-amber-50 border border-amber-400 text-slate-950 text-xs font-bold flex items-center justify-center gap-1 cursor-pointer"
          >
            <Eye className="w-3.5 h-3.5" />
            <span>Preview</span>
          </button>

          <button
            type="button"
            onClick={handleTestPrint}
            disabled={isTestingPrint}
            data-testid="bill-settings-mobile-test-print-btn"
            className="min-h-[44px] px-3 rounded-xl bg-amber-500 text-slate-950 text-xs font-black flex items-center justify-center gap-1 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print</span>
          </button>
        </div>

        {showResetConfirm && (
          <div className="mt-2 p-2.5 rounded-xl bg-red-50 border border-red-300 flex items-center justify-between gap-2 text-xs">
            <span className="font-bold text-red-900">Reset Mart bill design?</span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleResetConfirm}
                className="px-3 py-1.5 rounded-lg bg-red-600 text-white font-bold"
              >
                Confirm
              </button>
              <button
                type="button"
                onClick={() => setShowResetConfirm(false)}
                className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-700 font-bold"
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Full-Screen Preview Modal (Triggered by Preview Bill button on any device) */}
      {showFullPreviewModal && (
        <div
          data-testid="bill-preview-modal"
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-2 sm:p-5 overflow-y-auto"
        >
          <div className="w-full max-w-3xl bg-white rounded-2xl border-2 border-amber-500 shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
            <div className="px-4 py-3 bg-slate-950 text-white flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2">
                <Eye className="w-4 h-4 text-amber-400" />
                <span className="text-sm font-black">
                  Full Bill Preview ({previewPaper.toUpperCase()})
                </span>
              </div>
              <div className="flex items-center gap-2">
                <div className="flex items-center gap-1 bg-white/10 p-0.5 rounded-lg">
                  {(['58mm', '80mm', 'a4'] as PrinterPaperSize[]).map((sz) => (
                    <button
                      key={sz}
                      type="button"
                      onClick={() => setPreviewPaper(sz)}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-black uppercase cursor-pointer ${
                        previewPaper === sz
                          ? 'bg-amber-400 text-slate-950'
                          : 'text-slate-200 hover:text-white'
                      }`}
                    >
                      {sz}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => setShowFullPreviewModal(false)}
                  data-testid="bill-preview-modal-close"
                  className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="p-4 bg-slate-200/80 flex-1 overflow-y-auto flex justify-center">
              <iframe
                ref={modalIframeRef}
                title="Full Bill Preview Modal"
                srcDoc={livePreviewHtml}
                onLoad={() => syncIframeHeight(modalIframeRef)}
                style={{ height: `${iframeHeight}px` }}
                className={`bg-white border-2 border-amber-500 rounded-lg shadow-2xl max-w-full ${
                  previewPaper === '58mm'
                    ? 'w-[245px]'
                    : previewPaper === '80mm'
                    ? 'w-[335px]'
                    : 'w-full'
                }`}
              />
            </div>

            <div className="px-4 py-3 bg-white border-t border-slate-200 flex items-center justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={handleTestPrint}
                disabled={isTestingPrint}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black flex items-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>{isTestingPrint ? 'Printing...' : 'Test Print'}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowFullPreviewModal(false)}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-slate-950 text-white text-xs font-bold cursor-pointer"
              >
                Close Preview
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

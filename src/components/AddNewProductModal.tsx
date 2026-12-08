import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  X,
  Camera,
  Image as ImageIcon,
  ScanBarcode,
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Trash2,
  Sparkles,
  PackagePlus,
  RefreshCw,
  BellRing,
  Tag,
  Truck,
  FileText,
  DollarSign,
  Boxes,
  Percent,
  RotateCcw,
  Loader2,
  Check,
  Search,
} from 'lucide-react';
import { Product, CategoryInfo, Supplier } from '../types/pos';
import { BarcodeScannerModal } from './BarcodeScannerModal';
import { ManageCategoriesModal } from './ManageCategoriesModal';
import { STOCK_ALREADY_ZERO_MESSAGE } from '../utils/stockValidation';
import { AppDatePicker } from './AppDatePicker';
import { queryLowStockAlerts, classifyStockStatus } from '../utils/inventoryAlerts';
import {
  loadNewItemDraft,
  saveNewItemDraft,
  clearNewItemDraft,
} from '../utils/safeStorage';
import { formatRs } from '../data/defaultProducts';

export interface SaveProductResult {
  ok: boolean;
  message?: string;
}

interface AddNewProductModalProps {
  isOpen: boolean;
  categories: CategoryInfo[];
  existingProducts: Product[];
  suppliers?: Supplier[];
  shopId?: string;
  onClose: () => void;
  onSaveProduct: (product: Product) => Promise<SaveProductResult> | SaveProductResult | void;
  onUpdateCategories: (categories: CategoryInfo[]) => void;
}

const IMAGE_MAX_DIM = 800;

async function compressImageDataUrl(rawUrl: string): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const w = img.naturalWidth || img.width;
        const h = img.naturalHeight || img.height;
        if (!w || !h) {
          resolve(rawUrl);
          return;
        }
        const scale = Math.min(1, IMAGE_MAX_DIM / Math.max(w, h));
        const targetW = Math.max(1, Math.round(w * scale));
        const targetH = Math.max(1, Math.round(h * scale));
        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(rawUrl);
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, targetW, targetH);
        ctx.drawImage(img, 0, 0, targetW, targetH);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      } catch {
        resolve(rawUrl);
      }
    };
    img.onerror = () => resolve(rawUrl);
    img.src = rawUrl;
  });
}

export const AddNewProductModal: React.FC<AddNewProductModalProps> = ({
  isOpen,
  categories,
  existingProducts,
  suppliers = [],
  shopId,
  onClose,
  onSaveProduct,
  onUpdateCategories,
}) => {
  const defaultCategory = categories[0]?.name || 'All Items (General)';

  // 14 Required New Item Fields + supporting pricing/batch details
  const [barcode, setBarcode] = useState<string>('');
  const [sku, setSku] = useState<string>('');
  const [name, setName] = useState<string>('');
  const [category, setCategory] = useState<string>(defaultCategory);
  const [price, setPrice] = useState<string>('');
  const [costPrice, setCostPrice] = useState<string>('');
  const [wholesalePrice, setWholesalePrice] = useState<string>('');
  const [stock, setStock] = useState<string>('0');
  const [unit, setUnit] = useState<string>('Pcs');
  const [taxPercent, setTaxPercent] = useState<string>('');
  const [expiryDate, setExpiryDate] = useState<string>('');
  const [primarySupplierId, setPrimarySupplierId] = useState<string>('');
  const [description, setDescription] = useState<string>('');
  const [photoUrl, setPhotoUrl] = useState<string>('');
  const [lowStockAlert, setLowStockAlert] = useState<string>('');
  const [batchNumber, setBatchNumber] = useState<string>('');

  // UI & Camera State
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [isManageCategoriesOpen, setIsManageCategoriesOpen] = useState(false);
  const [isCameraActive, setIsCameraActive] = useState(false);
  const [isCameraReady, setIsCameraReady] = useState(false);
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [draftRestoredNotice, setDraftRestoredNotice] = useState(false);

  // Submission & Validation State
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [lowStockSearch, setLowStockSearch] = useState('');
  const [showLowStockMonitor, setShowLowStockMonitor] = useState(true);

  const saveLockRef = useRef(false);
  const draftHydratedRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const nativeCameraInputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const nameInputRef = useRef<HTMLInputElement | null>(null);

  // Hydrate unsaved draft when modal opens (prevents data loss on refresh/accidental close)
  useEffect(() => {
    if (!isOpen) {
      draftHydratedRef.current = false;
      return;
    }
    setError(null);
    setSuccessMsg(null);
    const saved = loadNewItemDraft(shopId);
    if (saved) {
      setBarcode(saved.barcode || '');
      setSku(saved.sku || '');
      setName(saved.name || '');
      setCategory(saved.category || defaultCategory);
      setPrice(saved.price || '');
      setCostPrice(saved.costPrice || '');
      setWholesalePrice(saved.wholesalePrice || '');
      setStock(saved.stock || '0');
      setUnit(saved.unit || 'Pcs');
      setTaxPercent(saved.taxPercent || '');
      setLowStockAlert(saved.lowStockAlert || '');
      setExpiryDate(saved.expiryDate || '');
      setBatchNumber(saved.batchNumber || '');
      setPrimarySupplierId(saved.primarySupplierId || '');
      setDescription(saved.description || '');
      setPhotoUrl(saved.imageUrl || '');
      setDraftRestoredNotice(true);
    } else {
      setDraftRestoredNotice(false);
    }
    draftHydratedRef.current = true;
  }, [isOpen, shopId]);

  // Keep category valid if categories list changes
  useEffect(() => {
    if (categories.length > 0 && !categories.some((c) => c.name === category)) {
      setCategory(categories[0].name);
    }
  }, [categories, category]);

  // Continuously save draft whenever form fields change while open
  useEffect(() => {
    if (!isOpen || !draftHydratedRef.current || isSaving) return;
    saveNewItemDraft(shopId, {
      barcode,
      sku,
      name,
      category,
      price,
      costPrice,
      wholesalePrice,
      stock,
      unit,
      taxPercent,
      lowStockAlert,
      expiryDate,
      batchNumber,
      primarySupplierId,
      description,
      imageUrl: photoUrl,
    });
  }, [
    isOpen,
    isSaving,
    shopId,
    barcode,
    sku,
    name,
    category,
    price,
    costPrice,
    wholesalePrice,
    stock,
    unit,
    taxPercent,
    lowStockAlert,
    expiryDate,
    batchNumber,
    primarySupplierId,
    description,
    photoUrl,
  ]);

  // Attach MediaStream to <video> AFTER <video> element mounts when isCameraActive toggles true
  useEffect(() => {
    const videoEl = videoRef.current;
    if (!isCameraActive || !cameraStream || !videoEl) return;

    setIsCameraReady(false);
    videoEl.srcObject = cameraStream;
    const handleCanPlay = () => {
      setIsCameraReady(true);
    };
    videoEl.addEventListener('loadedmetadata', handleCanPlay);
    videoEl.addEventListener('canplay', handleCanPlay);
    videoEl.play().catch(() => {
      // Autoplay might resolve slightly later
    });

    return () => {
      videoEl.removeEventListener('loadedmetadata', handleCanPlay);
      videoEl.removeEventListener('canplay', handleCanPlay);
    };
  }, [isCameraActive, cameraStream]);

  // Clean up camera tracks when camera closes or modal closes
  const stopCameraTracks = () => {
    if (cameraStream) {
      cameraStream.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {}
      });
      setCameraStream(null);
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setIsCameraActive(false);
    setIsCameraReady(false);
  };

  useEffect(() => {
    if (!isOpen) {
      stopCameraTracks();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  // Live profit & margin calculation for the new item
  const pricingSummary = useMemo(() => {
    const saleVal = Number(price);
    const costVal = Number(costPrice);
    const validSale = price !== '' && Number.isFinite(saleVal) && saleVal > 0;
    const validCost = costPrice !== '' && Number.isFinite(costVal) && costVal >= 0;
    const profit = validSale && validCost ? saleVal - costVal : 0;
    const marginPercent = validSale && validCost && saleVal > 0 ? (profit / saleVal) * 100 : 0;
    return {
      validSale,
      validCost,
      profit,
      marginPercent,
    };
  }, [price, costPrice]);

  // Live Low Stock Alert preview for current item
  const currentItemAlertStatus = useMemo(() => {
    const stQty = stock === '' ? 0 : Math.max(0, Number(stock) || 0);
    const minAlert = lowStockAlert === '' ? undefined : Math.max(0, Number(lowStockAlert) || 0);
    return classifyStockStatus(stQty, minAlert);
  }, [stock, lowStockAlert]);

  // Live Store Low Stock Monitor integrated with existing stock & alert utility
  const storeLowStockMonitor = useMemo(() => {
    const query = queryLowStockAlerts({
      products: existingProducts,
      filters: {
        q: lowStockSearch,
        statusFilter: 'all_alerts',
        sort: 'lowest_stock',
      },
    });
    // Ensure unique products only
    const seenIds = new Set<string>();
    const uniqueRows = query.rows.filter((r) => {
      if (seenIds.has(r.productId)) return false;
      seenIds.add(r.productId);
      return true;
    });
    return {
      ...query,
      uniqueRows,
    };
  }, [existingProducts, lowStockSearch]);

  if (!isOpen) return null;

  const selectedSupplier = suppliers.find((s) => s.id === primarySupplierId) || null;

  // Generate unique GS1-style barcode guaranteed not to collide with existingProducts
  const handleAutoGenerateBarcode = () => {
    const existingSet = new Set(
      existingProducts.map((p) => (p.barcode || '').trim().toLowerCase()).filter(Boolean)
    );
    let candidate = '';
    for (let attempt = 0; attempt < 25; attempt++) {
      const randomPart = Math.floor(100000000 + Math.random() * 899999999).toString();
      const trial = `896${randomPart}`;
      if (!existingSet.has(trial.toLowerCase())) {
        candidate = trial;
        break;
      }
    }
    if (!candidate) {
      candidate = `896${Date.now().toString().slice(-10)}`;
    }
    setBarcode(candidate);
    if (!sku.trim()) {
      setSku(`WM-${candidate.slice(-5)}`);
    }
    setError(null);
  };

  // Prevent accidental submit/exit when hardware scanner or Enter key is pressed in inputs
  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  // Photo Gallery / Native Camera File Handler with compression
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setCameraError(null);
    setError(null);

    const reader = new FileReader();
    reader.onload = async (event) => {
      const raw = event.target?.result;
      if (typeof raw === 'string') {
        const compressed = await compressImageDataUrl(raw);
        setPhotoUrl(compressed);
      }
    };
    reader.readAsDataURL(file);
  };

  // Start Live Camera (rear camera preferred on mobile, webcam fallback on desktop)
  const handleStartCamera = async () => {
    setCameraError(null);
    setError(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      // Fallback to native file camera capture on unsupported contexts
      nativeCameraInputRef.current?.click();
      return;
    }

    try {
      stopCameraTracks();
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });
      } catch {
        // Fallback to any available video camera
        stream = await navigator.mediaDevices.getUserMedia({
          video: true,
          audio: false,
        });
      }
      setCameraStream(stream);
      setIsCameraActive(true);
    } catch (err) {
      console.warn('Live getUserMedia camera fallback:', err);
      setCameraError(
        'Live camera preview permission was blocked. Opening device camera / photo picker instead, or use Choose Image.'
      );
      nativeCameraInputRef.current?.click();
    }
  };

  const handleCaptureSnapshot = () => {
    const videoEl = videoRef.current;
    if (!videoEl || videoEl.videoWidth === 0 || videoEl.videoHeight === 0) {
      setCameraError('Camera is still initializing. Wait 1 second and try Capture again.');
      return;
    }
    const rawW = videoEl.videoWidth;
    const rawH = videoEl.videoHeight;
    const scale = Math.min(1, IMAGE_MAX_DIM / Math.max(rawW, rawH));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(rawW * scale));
    canvas.height = Math.max(1, Math.round(rawH * scale));
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.84);
      setPhotoUrl(dataUrl);
    }
    stopCameraTracks();
  };

  const resetAllFields = () => {
    stopCameraTracks();
    setBarcode('');
    setSku('');
    setName('');
    setCategory(defaultCategory);
    setPrice('');
    setCostPrice('');
    setWholesalePrice('');
    setStock('0');
    setUnit('Pcs');
    setTaxPercent('');
    setExpiryDate('');
    setPrimarySupplierId('');
    setDescription('');
    setPhotoUrl('');
    setLowStockAlert('');
    setBatchNumber('');
    setError(null);
    setCameraError(null);
    setSuccessMsg(null);
    setDraftRestoredNotice(false);
    clearNewItemDraft(shopId);
  };

  const handleClearFormClick = () => {
    resetAllFields();
    setTimeout(() => nameInputRef.current?.focus(), 40);
  };

  // Explicit Save Item Handler — ONLY triggered by Save Item button click
  const handleExplicitSaveItem = async () => {
    if (saveLockRef.current || isSaving) return;
    setError(null);
    setSuccessMsg(null);

    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('Item Name is required. Please enter the product name.');
      nameInputRef.current?.focus();
      return;
    }

    if (price === '' || !Number.isFinite(Number(price)) || Number(price) <= 0) {
      setError('Sale Price is required and must be greater than Rs. 0.');
      return;
    }

    if (costPrice === '' || !Number.isFinite(Number(costPrice)) || Number(costPrice) < 0) {
      setError('Purchase Price is required (enter 0 or actual purchase cost).');
      return;
    }

    const parsedStock = stock === '' ? 0 : Number(stock);
    if (!Number.isFinite(parsedStock) || parsedStock < 0) {
      setError(STOCK_ALREADY_ZERO_MESSAGE);
      return;
    }

    const parsedTax = taxPercent === '' ? undefined : Number(taxPercent);
    if (parsedTax !== undefined && (!Number.isFinite(parsedTax) || parsedTax < 0 || parsedTax > 100)) {
      setError('Tax / VAT % must be between 0 and 100.');
      return;
    }

    const parsedMinAlert = lowStockAlert === '' ? undefined : Number(lowStockAlert);
    if (parsedMinAlert !== undefined && (!Number.isFinite(parsedMinAlert) || parsedMinAlert < 0)) {
      setError('Low Stock Alert limit cannot be negative.');
      return;
    }

    // Barcode validation & duplicate prevention
    const finalBarcode =
      barcode.trim() ||
      `896${Math.floor(100000000 + Math.random() * 899999999).toString()}`;
    const dupByBarcode = existingProducts.find(
      (p) => (p.barcode || '').trim().toLowerCase() === finalBarcode.toLowerCase()
    );
    if (dupByBarcode) {
      setError(
        `Barcode "${finalBarcode}" already belongs to "${dupByBarcode.name}". Please use a unique barcode or click Auto Barcode.`
      );
      return;
    }

    const trimmedSku = sku.trim();
    if (trimmedSku) {
      const dupBySku = existingProducts.find(
        (p) => (p.sku || '').trim().toLowerCase() === trimmedSku.toLowerCase()
      );
      if (dupBySku) {
        setError(
          `Item Code "${trimmedSku}" is already used by "${dupBySku.name}". Please enter a unique Item Code.`
        );
        return;
      }
    }

    const newProduct: Product = {
      id: `prod-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: trimmedName,
      barcode: finalBarcode,
      sku: trimmedSku || `WM-${finalBarcode.slice(-5)}`,
      batchNumber: batchNumber.trim() || undefined,
      category: category || defaultCategory,
      price: Number(price),
      costPrice: Number(costPrice),
      wholesalePrice: wholesalePrice === '' ? undefined : Math.max(0, Number(wholesalePrice)),
      stock: Math.max(0, parsedStock),
      unit: unit || 'Pcs',
      taxPercent: parsedTax,
      lowStockAlert: parsedMinAlert !== undefined ? Math.max(0, parsedMinAlert) : undefined,
      expiryDate: expiryDate || undefined,
      primarySupplierId: selectedSupplier?.id || undefined,
      primarySupplierName: selectedSupplier?.name || undefined,
      description: description.trim() || undefined,
      imageUrl: photoUrl || undefined,
    };

    saveLockRef.current = true;
    setIsSaving(true);
    try {
      const res = await Promise.resolve(onSaveProduct(newProduct));
      if (res && typeof res === 'object' && res.ok === false) {
        // Keep ALL entered data untouched on failure!
        setError(res.message || 'Could not save item to database. Your entered data is safe.');
        return;
      }

      // Confirmed saved: clear draft, reset form cleanly, and close
      stopCameraTracks();
      clearNewItemDraft(shopId);
      resetAllFields();
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Unexpected error saving item. Your entered data has been preserved.');
    } finally {
      setIsSaving(false);
      saveLockRef.current = false;
    }
  };

  return (
    <div
      data-modal-open="true"
      data-testid="new-item-modal"
      className="fixed inset-0 z-50 flex items-stretch sm:items-center justify-center bg-slate-900/45 sm:p-4 backdrop-blur-xs overflow-hidden"
    >
      <div className="w-full h-full sm:h-auto sm:max-h-[94vh] sm:max-w-5xl bg-[#f8fafc] sm:rounded-3xl shadow-2xl border border-amber-200/80 flex flex-col overflow-hidden">
        {/* TOP COLORFUL LIGHT HEADER */}
        <header className="shrink-0 bg-gradient-to-r from-white via-amber-50/70 to-blue-50/80 border-b border-amber-200/80 px-4 py-3 sm:px-6 sm:py-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-2xl bg-gradient-to-br from-amber-500 via-orange-500 to-amber-600 text-white flex items-center justify-center shadow-md shadow-amber-500/25 shrink-0">
              <PackagePlus className="w-5 h-5 sm:w-6 sm:h-6" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base sm:text-xl font-black text-slate-900 tracking-tight truncate">
                  New Item / نیا آئٹم شامل کریں
                </h2>
                <span className="px-2 py-0.5 rounded-md bg-blue-100 text-blue-800 border border-blue-200 text-[10px] font-black uppercase tracking-wider">
                  POS Inventory
                </span>
              </div>
              <p className="text-[11px] sm:text-xs text-slate-500 font-semibold truncate">
                All fields auto-protected as draft • Saves only when you tap Save Item
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleClearFormClick}
              disabled={isSaving}
              data-testid="new-item-header-clear-btn"
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-xs font-black transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Clear Form</span>
            </button>
            <button
              type="button"
              onClick={() => {
                stopCameraTracks();
                onClose();
              }}
              disabled={isSaving}
              data-testid="new-item-close-btn"
              className="w-10 h-10 rounded-xl bg-white hover:bg-red-50 text-slate-600 hover:text-red-600 border border-slate-200 hover:border-red-200 flex items-center justify-center transition-colors cursor-pointer shadow-xs"
              aria-label="Close New Item"
            >
              <X className="w-5 h-5 stroke-[2.5]" />
            </button>
          </div>
        </header>

        {/* SCROLLABLE BODY (Mobile stacked, Desktop 2-column grid — ZERO horizontal scroll) */}
        <div className="flex-1 overflow-y-auto overflow-x-hidden p-3 sm:p-6 space-y-4">
          {/* Status / Error / Draft Restored Notices */}
          {draftRestoredNotice && !error && (
            <div className="px-3.5 py-2.5 rounded-2xl bg-blue-50 border border-blue-200 text-blue-900 text-xs font-bold flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <CheckCircle2 className="w-4 h-4 text-blue-600 shrink-0" />
                <span className="truncate">
                  Unsaved item draft restored automatically so your data stays safe.
                </span>
              </div>
              <button
                type="button"
                onClick={handleClearFormClick}
                className="px-2.5 py-1 rounded-lg bg-white border border-blue-200 text-blue-700 hover:bg-blue-100 text-[11px] font-black shrink-0 cursor-pointer"
              >
                Clear Draft
              </button>
            </div>
          )}

          {error && (
            <div
              role="alert"
              data-testid="new-item-error-banner"
              className="p-3.5 bg-red-50 border border-red-300 rounded-2xl text-xs sm:text-sm text-red-800 font-bold flex items-start gap-2.5 shadow-xs"
            >
              <AlertCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
              <span className="flex-1">{error}</span>
            </div>
          )}

          {successMsg && (
            <div className="p-3.5 bg-emerald-50 border border-emerald-300 rounded-2xl text-xs sm:text-sm text-emerald-800 font-bold flex items-center gap-2.5">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}

          {/* MAIN RESPONSIVE GRID: Mobile 1-col, Desktop 12-col (7 + 5) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            {/* RIGHT COLUMN SHOWN FIRST ON MOBILE FOR EASY PHOTO/PREVIEW OR LEFT?
                Keep Product Identification first on Mobile so Barcode + Name are immediately accessible! */}
            <div className="lg:col-span-7 space-y-4 min-w-0">
              {/* CARD 1: BARCODE, ITEM CODE & BASIC IDENTITY (Blue & Golden Accents) */}
              <section className="bg-white rounded-2xl border border-blue-200/80 shadow-xs p-4 sm:p-5 space-y-4">
                <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-xl bg-blue-100 text-blue-700 flex items-center justify-center">
                      <Tag className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="text-sm font-black text-slate-900">
                        1. Product Identification & Barcode
                      </h3>
                      <p className="text-[11px] text-slate-500 font-semibold">
                        Scan or auto-generate barcode, SKU & item name
                      </p>
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-800 text-[10px] font-black uppercase">
                    Step 1
                  </span>
                </div>

                {/* Barcode + Scan Barcode + Auto Barcode */}
                <div className="space-y-2">
                  <label className="block text-xs font-black tracking-wide text-blue-800 uppercase">
                    1. Barcode
                  </label>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <div className="flex-1 flex items-center bg-slate-50 border border-blue-200 rounded-xl px-3 min-h-[46px] focus-within:ring-2 focus-within:ring-blue-500 focus-within:bg-white">
                      <ScanBarcode className="w-4 h-4 text-blue-600 mr-2 shrink-0" />
                      <input
                        type="text"
                        value={barcode}
                        onChange={(e) => setBarcode(e.target.value)}
                        onKeyDown={handleInputKeyDown}
                        data-testid="new-item-barcode-input"
                        placeholder="Scan or type barcode..."
                        className="w-full bg-transparent text-sm font-mono font-bold text-slate-900 placeholder:text-slate-400 focus:outline-none min-w-0"
                      />
                    </div>
                    <div className="grid grid-cols-2 sm:flex gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setIsScannerOpen(true)}
                        data-testid="new-item-scan-barcode-btn"
                        className="min-h-[46px] px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-black text-xs flex items-center justify-center gap-1.5 shadow-sm active:scale-98 cursor-pointer"
                      >
                        <ScanBarcode className="w-4 h-4 shrink-0" />
                        <span>Scan Barcode</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleAutoGenerateBarcode}
                        data-testid="new-item-auto-barcode-btn"
                        className="min-h-[46px] px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-black text-xs flex items-center justify-center gap-1.5 shadow-sm active:scale-98 cursor-pointer"
                      >
                        <Sparkles className="w-4 h-4 shrink-0" />
                        <span>Auto Barcode</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* Item Code & Item Name */}
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                  <div className="sm:col-span-4">
                    <label className="block text-xs font-black tracking-wide text-violet-700 uppercase mb-1.5">
                      4. Item Code (SKU)
                    </label>
                    <input
                      type="text"
                      value={sku}
                      onChange={(e) => setSku(e.target.value)}
                      onKeyDown={handleInputKeyDown}
                      data-testid="new-item-sku-input"
                      placeholder="e.g. WM-102"
                      className="w-full min-h-[46px] px-3.5 py-2.5 bg-slate-50 border border-violet-200 rounded-xl text-sm font-mono font-bold text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-violet-500 focus:bg-white"
                    />
                  </div>

                  <div className="sm:col-span-8">
                    <label className="block text-xs font-black tracking-wide text-red-600 uppercase mb-1.5">
                      5. Item Name *
                    </label>
                    <input
                      ref={nameInputRef}
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      onKeyDown={handleInputKeyDown}
                      data-testid="new-item-name-input"
                      placeholder="Enter Product / Item Name (e.g. Tapal Danedar 450g)"
                      className="w-full min-h-[46px] px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm font-bold text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:bg-white"
                    />
                  </div>
                </div>

                {/* Category + Manage Categories & Batch */}
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                  <div className="sm:col-span-7">
                    <div className="flex items-center justify-between mb-1.5 gap-2">
                      <label className="text-xs font-black tracking-wide text-slate-600 uppercase">
                        6. Category
                      </label>
                      <button
                        type="button"
                        onClick={() => setIsManageCategoriesOpen(true)}
                        className="text-[11px] font-black text-blue-600 hover:text-blue-700 hover:underline uppercase cursor-pointer"
                      >
                        + Manage Categories
                      </button>
                    </div>
                    <select
                      value={category}
                      onChange={(e) => setCategory(e.target.value)}
                      data-testid="new-item-category-select"
                      className="w-full min-h-[46px] px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white cursor-pointer"
                    >
                      {categories.map((cat) => (
                        <option key={cat.id} value={cat.name}>
                          {cat.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="sm:col-span-5">
                    <label className="block text-xs font-black tracking-wide text-slate-500 uppercase mb-1.5">
                      Batch / Lot #
                    </label>
                    <input
                      type="text"
                      value={batchNumber}
                      onChange={(e) => setBatchNumber(e.target.value)}
                      onKeyDown={handleInputKeyDown}
                      placeholder="Optional Batch #"
                      className="w-full min-h-[46px] px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-mono font-semibold text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-500 focus:bg-white"
                    />
                  </div>
                </div>
              </section>

              {/* CARD 2: PRICING, TAX & STOCK QUANTITY (Green, Golden & Orange Accents) */}
              <section className="bg-white rounded-2xl border border-emerald-200/80 shadow-xs p-4 sm:p-5 space-y-4">
                <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center">
                      <DollarSign className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="text-sm font-black text-slate-900">
                        2. Pricing, Tax & Opening Stock
                      </h3>
                      <p className="text-[11px] text-slate-500 font-semibold">
                        Sale price, purchase cost, stock quantity & VAT
                      </p>
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 text-[10px] font-black uppercase">
                    Step 2
                  </span>
                </div>

                {/* Sale Price, Purchase Price, Wholesale Price */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-black tracking-wide text-emerald-700 uppercase mb-1.5">
                      7. Sale Price (Rs.) *
                    </label>
                    <input
                      type="number"
                      step="any"
                      min="1"
                      value={price}
                      onChange={(e) => setPrice(e.target.value)}
                      onKeyDown={handleInputKeyDown}
                      data-testid="new-item-price-input"
                      placeholder="Enter Sale Price"
                      className="w-full min-h-[46px] px-3.5 py-2.5 bg-emerald-50/50 border border-emerald-300 rounded-xl text-sm font-black tabular-nums text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:bg-white"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-black tracking-wide text-orange-700 uppercase mb-1.5">
                      8. Purchase Price *
                    </label>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      value={costPrice}
                      onChange={(e) => setCostPrice(e.target.value)}
                      onKeyDown={handleInputKeyDown}
                      data-testid="new-item-cost-input"
                      placeholder="Enter Purchase Cost"
                      className="w-full min-h-[46px] px-3.5 py-2.5 bg-orange-50/50 border border-orange-300 rounded-xl text-sm font-black tabular-nums text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-orange-500 focus:bg-white"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-black tracking-wide text-amber-700 uppercase mb-1.5">
                      Wholesale Price
                    </label>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      value={wholesalePrice}
                      onChange={(e) => setWholesalePrice(e.target.value)}
                      onKeyDown={handleInputKeyDown}
                      placeholder="Optional"
                      className="w-full min-h-[46px] px-3.5 py-2.5 bg-amber-50/40 border border-amber-200 rounded-xl text-sm font-bold tabular-nums text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-500 focus:bg-white"
                    />
                  </div>
                </div>

                {/* Live Margin Banner */}
                {(pricingSummary.validSale || pricingSummary.validCost) && (
                  <div className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-emerald-50 via-amber-50 to-blue-50 border border-emerald-200/80 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-bold text-slate-700">
                      Estimated Profit / Unit:
                    </span>
                    <div className="flex items-center gap-3 font-black tabular-nums">
                      <span
                        className={
                          pricingSummary.profit >= 0 ? 'text-emerald-700' : 'text-red-600'
                        }
                      >
                        {formatRs(pricingSummary.profit)}
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-white border border-amber-200 text-amber-800">
                        {pricingSummary.marginPercent.toFixed(1)}% Margin
                      </span>
                    </div>
                  </div>
                )}

                {/* Stock Quantity, Unit, Tax / VAT */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-black tracking-wide text-blue-700 uppercase mb-1.5">
                      9. Stock Quantity
                    </label>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      value={stock}
                      onChange={(e) => setStock(e.target.value)}
                      onKeyDown={handleInputKeyDown}
                      data-testid="new-item-stock-input"
                      placeholder="0"
                      className="w-full min-h-[46px] px-3.5 py-2.5 bg-blue-50/40 border border-blue-200 rounded-xl text-sm font-black tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-black tracking-wide text-slate-600 uppercase mb-1.5">
                      Stock Unit
                    </label>
                    <select
                      value={unit}
                      onChange={(e) => setUnit(e.target.value)}
                      data-testid="new-item-unit-select"
                      className="w-full min-h-[46px] px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
                    >
                      <option value="Pcs">Pcs</option>
                      <option value="Pack">Pack</option>
                      <option value="Kg">Kg</option>
                      <option value="Liter">Liter</option>
                      <option value="Box">Box</option>
                      <option value="Dozen">Dozen</option>
                      <option value="Bag">Bag</option>
                    </select>
                  </div>

                  <div>
                    <label className="flex items-center gap-1 text-xs font-black tracking-wide text-violet-700 uppercase mb-1.5">
                      <Percent className="w-3.5 h-3.5" />
                      <span>10. Tax / VAT (%)</span>
                    </label>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      max="100"
                      value={taxPercent}
                      onChange={(e) => setTaxPercent(e.target.value)}
                      onKeyDown={handleInputKeyDown}
                      data-testid="new-item-tax-input"
                      placeholder="0%"
                      className="w-full min-h-[46px] px-3.5 py-2.5 bg-violet-50/40 border border-violet-200 rounded-xl text-sm font-bold tabular-nums text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-violet-500 focus:bg-white"
                    />
                  </div>
                </div>
              </section>

              {/* CARD 3: EXPIRY, SUPPLIER & DESCRIPTION (Purple & Golden Accents) */}
              <section className="bg-white rounded-2xl border border-violet-200/80 shadow-xs p-4 sm:p-5 space-y-4">
                <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-xl bg-violet-100 text-violet-700 flex items-center justify-center">
                      <Truck className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="text-sm font-black text-slate-900">
                        3. Expiry Date, Supplier & Description
                      </h3>
                      <p className="text-[11px] text-slate-500 font-semibold">
                        Expiry tracking, supplier linking & product notes
                      </p>
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded-md bg-violet-100 text-violet-800 text-[10px] font-black uppercase">
                    Step 3
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-black tracking-wide text-amber-700 uppercase mb-1.5">
                      11. Expiry Date
                    </label>
                    <AppDatePicker
                      value={expiryDate}
                      onChange={setExpiryDate}
                      allowClear
                      placeholder="Select Expiry Date"
                      ariaLabel="Product Expiry Date"
                      className="w-full min-h-[46px] px-3.5 py-2.5 bg-amber-50/50 border border-amber-200 rounded-xl text-sm font-semibold text-slate-800 hover:border-amber-400"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-black tracking-wide text-blue-700 uppercase mb-1.5">
                      12. Supplier
                    </label>
                    <select
                      value={primarySupplierId}
                      onChange={(e) => setPrimarySupplierId(e.target.value)}
                      data-testid="new-item-supplier-select"
                      className="w-full min-h-[46px] px-3.5 py-2.5 bg-blue-50/40 border border-blue-200 rounded-xl text-sm font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
                    >
                      <option value="">Select Supplier (Optional)</option>
                      {suppliers.map((sup) => (
                        <option key={sup.id} value={sup.id}>
                          {sup.name}
                          {sup.businessName ? ` — ${sup.businessName}` : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="flex items-center gap-1.5 text-xs font-black tracking-wide text-slate-600 uppercase mb-1.5">
                    <FileText className="w-3.5 h-3.5 text-violet-600" />
                    <span>13. Item Description</span>
                  </label>
                  <textarea
                    rows={2}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    data-testid="new-item-description-input"
                    placeholder="Pack size, brand details, rack/shelf location, or special notes..."
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-violet-500 focus:bg-white resize-y"
                  />
                </div>
              </section>

              {/* CARD 4: LOW STOCK ALERT CONFIGURATION (Orange & Golden Accents) */}
              <section className="bg-gradient-to-br from-white to-orange-50/50 rounded-2xl border border-orange-200 shadow-xs p-4 sm:p-5 space-y-3">
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-orange-100">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-xl bg-orange-100 text-orange-600 flex items-center justify-center">
                      <BellRing className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="text-sm font-black text-slate-900">
                        Low Stock Alert Setup
                      </h3>
                      <p className="text-[11px] text-slate-500 font-semibold">
                        Automatically triggers alerts when sales reduce stock to or below limit
                      </p>
                    </div>
                  </div>
                  <span
                    className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase border ${
                      currentItemAlertStatus.status === 'out_of_stock'
                        ? 'bg-red-100 text-red-700 border-red-200'
                        : currentItemAlertStatus.status === 'low_stock' ||
                          currentItemAlertStatus.status === 'running_low'
                        ? 'bg-orange-100 text-orange-700 border-orange-200'
                        : currentItemAlertStatus.status === 'adequate'
                        ? 'bg-emerald-100 text-emerald-700 border-emerald-200'
                        : 'bg-slate-100 text-slate-600 border-slate-200'
                    }`}
                  >
                    {currentItemAlertStatus.label}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                  <div className="sm:col-span-6">
                    <label className="block text-xs font-black tracking-wide text-orange-700 uppercase mb-1.5">
                      Custom Minimum Stock Limit
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={lowStockAlert}
                      onChange={(e) => setLowStockAlert(e.target.value)}
                      onKeyDown={handleInputKeyDown}
                      data-testid="new-item-low-stock-input"
                      placeholder="e.g. 5, 10, 20 or custom"
                      className="w-full min-h-[46px] px-3.5 py-2.5 bg-white border border-orange-300 rounded-xl text-sm font-black tabular-nums text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-orange-500"
                    />
                  </div>
                  <div className="sm:col-span-6">
                    <span className="block text-[11px] font-bold text-slate-500 mb-1.5">
                      Quick Presets:
                    </span>
                    <div className="grid grid-cols-4 gap-1.5">
                      {[5, 10, 20].map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setLowStockAlert(String(preset))}
                          data-testid={`low-stock-preset-${preset}`}
                          className={`min-h-[46px] rounded-xl font-black text-xs border transition-all cursor-pointer ${
                            lowStockAlert === String(preset)
                              ? 'bg-orange-500 text-white border-orange-600 shadow-sm'
                              : 'bg-white text-orange-700 border-orange-200 hover:bg-orange-50'
                          }`}
                        >
                          {preset}
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => setLowStockAlert('')}
                        className="min-h-[46px] rounded-xl font-bold text-xs bg-slate-100 hover:bg-slate-200 text-slate-600 border border-slate-200 cursor-pointer"
                      >
                        Off
                      </button>
                    </div>
                  </div>
                </div>
              </section>
            </div>

            {/* RIGHT COLUMN: PRODUCT PICTURE STUDIO + LIVE CARD PREVIEW + LOW STOCK MONITOR */}
            <div className="lg:col-span-5 space-y-4 min-w-0">
              {/* CARD 5: 14. PRODUCT PICTURE (CAMERA + GALLERY + PREVIEW + REPLACE/REMOVE) */}
              <section className="bg-white rounded-2xl border border-amber-200 shadow-xs p-4 sm:p-5 space-y-3">
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center">
                      <Camera className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="text-sm font-black text-slate-900">
                        14. Product Picture
                      </h3>
                      <p className="text-[11px] text-slate-500 font-semibold">
                        Take photo with camera or choose from gallery
                      </p>
                    </div>
                  </div>
                  {photoUrl && (
                    <span className="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-700 text-[10px] font-black uppercase">
                      Image Ready
                    </span>
                  )}
                </div>

                {cameraError && (
                  <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] font-bold text-amber-800 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <span>{cameraError}</span>
                  </div>
                )}

                {isCameraActive ? (
                  <div className="rounded-2xl overflow-hidden border-2 border-blue-300 bg-slate-900 relative aspect-video flex flex-col items-center justify-center">
                    <video
                      ref={videoRef}
                      autoPlay
                      playsInline
                      muted
                      className="w-full h-full object-cover"
                    />
                    {!isCameraReady && (
                      <div className="absolute inset-0 bg-slate-900/70 flex flex-col items-center justify-center text-white text-xs font-bold gap-2">
                        <Loader2 className="w-6 h-6 animate-spin text-amber-400" />
                        <span>Starting camera...</span>
                      </div>
                    )}
                    <div className="absolute bottom-3 inset-x-3 flex items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={handleCaptureSnapshot}
                        disabled={!isCameraReady}
                        data-testid="new-item-capture-photo-btn"
                        className="min-h-[44px] px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-black text-xs shadow-lg flex items-center gap-1.5 cursor-pointer"
                      >
                        <Camera className="w-4 h-4" />
                        <span>Capture Photo</span>
                      </button>
                      <button
                        type="button"
                        onClick={stopCameraTracks}
                        className="min-h-[44px] px-4 py-2 rounded-xl bg-white/90 hover:bg-white text-slate-800 font-bold text-xs shadow-lg cursor-pointer"
                      >
                        Cancel Camera
                      </button>
                    </div>
                  </div>
                ) : photoUrl ? (
                  <div className="space-y-2.5">
                    <div className="relative rounded-2xl overflow-hidden border border-amber-200 bg-slate-50 aspect-video flex items-center justify-center">
                      <img
                        src={photoUrl}
                        alt={name || 'Product preview'}
                        data-testid="new-item-photo-preview"
                        className="w-full h-full object-contain"
                      />
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      <button
                        type="button"
                        onClick={handleStartCamera}
                        className="min-h-[44px] px-2.5 py-2 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 font-black text-xs flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <Camera className="w-3.5 h-3.5" />
                        <span>Retake</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="min-h-[44px] px-2.5 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 font-black text-xs flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Replace</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setPhotoUrl('')}
                        data-testid="new-item-remove-photo-btn"
                        className="min-h-[44px] px-2.5 py-2 rounded-xl bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 font-black text-xs flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Remove</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    <div className="rounded-2xl border-2 border-dashed border-amber-200 bg-gradient-to-br from-amber-50/50 via-white to-blue-50/40 p-5 text-center space-y-2">
                      <div className="w-12 h-12 rounded-2xl bg-amber-100 text-amber-600 mx-auto flex items-center justify-center">
                        <ImageIcon className="w-6 h-6" />
                      </div>
                      <p className="text-xs font-bold text-slate-700">
                        Add a clear product photo for faster counter recognition
                      </p>
                    </div>
                    <div className="grid grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={handleStartCamera}
                        data-testid="new-item-take-photo-btn"
                        className="min-h-[48px] px-3 py-2.5 rounded-xl bg-gradient-to-r from-blue-600 to-blue-700 hover:brightness-105 text-white font-black text-xs flex items-center justify-center gap-2 shadow-sm cursor-pointer active:scale-98"
                      >
                        <Camera className="w-4 h-4" />
                        <span>Take Photo</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        data-testid="new-item-choose-image-btn"
                        className="min-h-[48px] px-3 py-2.5 rounded-xl bg-gradient-to-r from-emerald-600 to-emerald-700 hover:brightness-105 text-white font-black text-xs flex items-center justify-center gap-2 shadow-sm cursor-pointer active:scale-98"
                      >
                        <ImageIcon className="w-4 h-4" />
                        <span>Choose Image</span>
                      </button>
                    </div>
                  </div>
                )}

                {/* Hidden Gallery Input & Native Mobile Camera Capture Fallback */}
                <input
                  type="file"
                  ref={fileInputRef}
                  accept="image/*"
                  onChange={handleFileChange}
                  data-testid="new-item-file-input"
                  className="hidden"
                />
                <input
                  type="file"
                  ref={nativeCameraInputRef}
                  accept="image/*"
                  capture="environment"
                  onChange={handleFileChange}
                  className="hidden"
                />
              </section>

              {/* CARD 6: LIVE STORE LOW STOCK MONITOR */}
              <section className="bg-white rounded-2xl border border-slate-200 shadow-xs p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="w-8 h-8 rounded-xl bg-red-100 text-red-600 flex items-center justify-center shrink-0">
                      <Boxes className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-xs sm:text-sm font-black text-slate-900 truncate">
                        Low Stock Alert List ({storeLowStockMonitor.uniqueRows.length})
                      </h3>
                      <p className="text-[10px] text-slate-500 font-semibold truncate">
                        Out of Stock: {storeLowStockMonitor.outOfStockCount} • Low:{' '}
                        {storeLowStockMonitor.lowStockCount}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowLowStockMonitor(!showLowStockMonitor)}
                    className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-black cursor-pointer shrink-0"
                  >
                    {showLowStockMonitor ? 'Hide' : 'Show'}
                  </button>
                </div>

                {showLowStockMonitor && (
                  <div className="space-y-2">
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                      <input
                        type="text"
                        value={lowStockSearch}
                        onChange={(e) => setLowStockSearch(e.target.value)}
                        onKeyDown={handleInputKeyDown}
                        placeholder="Filter low stock items..."
                        className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-1 focus:ring-orange-400"
                      />
                    </div>
                    <div className="max-h-48 overflow-y-auto divide-y divide-slate-100 border border-slate-100 rounded-xl bg-slate-50/50">
                      {storeLowStockMonitor.uniqueRows.length === 0 ? (
                        <div className="p-4 text-center text-xs font-semibold text-emerald-700 flex items-center justify-center gap-1.5">
                          <Check className="w-4 h-4" />
                          <span>All tracked items have healthy stock!</span>
                        </div>
                      ) : (
                        storeLowStockMonitor.uniqueRows.slice(0, 12).map((row) => (
                          <div
                            key={row.productId}
                            className="px-3 py-2 flex items-center justify-between gap-2 text-xs bg-white/80"
                          >
                            <div className="min-w-0">
                              <span className="font-bold text-slate-900 block truncate">
                                {row.productName}
                              </span>
                              <span className="text-[10px] text-slate-500 font-mono">
                                Min: {row.minStockLevel ?? 'Unset'} • {row.category}
                              </span>
                            </div>
                            <span
                              className={`px-2 py-0.5 rounded-md font-black text-[10px] shrink-0 tabular-nums ${
                                row.currentStock <= 0
                                  ? 'bg-red-100 text-red-700'
                                  : 'bg-orange-100 text-orange-700'
                              }`}
                            >
                              {row.currentStock} {row.unit}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </section>
            </div>
          </div>
        </div>

        {/* STICKY ACTION FOOTER: SAVE ITEM, CLEAR FORM, CANCEL */}
        <footer className="shrink-0 bg-white border-t border-slate-200 px-3 py-3 sm:px-6 sm:py-4 flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between gap-2.5 shadow-[0_-4px_20px_rgba(15,23,42,0.06)]">
          <div className="grid grid-cols-2 sm:flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                stopCameraTracks();
                onClose();
              }}
              disabled={isSaving}
              data-testid="new-item-cancel-btn"
              className="min-h-[46px] px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-black text-xs sm:text-sm cursor-pointer transition-colors"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleClearFormClick}
              disabled={isSaving}
              data-testid="new-item-clear-btn"
              className="min-h-[46px] px-4 py-2.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 font-black text-xs sm:text-sm flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Clear Form</span>
            </button>
          </div>

          <button
            type="button"
            onClick={handleExplicitSaveItem}
            disabled={isSaving}
            data-testid="new-item-save-btn"
            className="min-h-[48px] sm:min-w-[220px] px-6 py-3 rounded-xl bg-gradient-to-r from-emerald-600 via-emerald-600 to-green-700 hover:brightness-105 disabled:opacity-60 text-white font-black text-sm uppercase tracking-wider shadow-lg shadow-emerald-600/25 flex items-center justify-center gap-2 cursor-pointer active:scale-98"
          >
            {isSaving ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Saving Item...</span>
              </>
            ) : (
              <>
                <CheckCircle2 className="w-4 h-4" />
                <span>Save Item</span>
              </>
            )}
          </button>
        </footer>
      </div>

      {/* Barcode Camera Scanner */}
      <BarcodeScannerModal
        isOpen={isScannerOpen}
        onClose={() => setIsScannerOpen(false)}
        onBarcodeDetected={(code) => {
          setBarcode(code);
          if (!sku.trim()) {
            setSku(`WM-${code.slice(-5)}`);
          }
          setError(null);
        }}
        pageContext="product"
        lang="bi"
      />

      {/* Manage Categories Modal */}
      <ManageCategoriesModal
        isOpen={isManageCategoriesOpen}
        categories={categories}
        onClose={() => setIsManageCategoriesOpen(false)}
        onAddCategory={(cat) => {
          onUpdateCategories([...categories, cat]);
          setCategory(cat.name);
        }}
        onDeleteCategory={(catId) => {
          onUpdateCategories(categories.filter((c) => c.id !== catId));
        }}
      />
    </div>
  );
};

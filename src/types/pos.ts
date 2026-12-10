export interface Product {
  id: string;
  barcode: string;
  sku?: string;
  name: string;
  urduName?: string;
  category: string;
  price: number; // Retail Price in Rs.
  costPrice: number; // Last Purchase Cost in Rs.
  wholesalePrice?: number; // Wholesale Price in Rs.
  stock: number;
  unit: string; // 'Pcs' | 'Pack' | 'Kg' | 'Liter' | 'Box' | 'Dozen'
  lowStockAlert?: number;
  expiryDate?: string;
  batchNumber?: string;
  lastPurchaseDate?: string;
  primarySupplierId?: string;
  primarySupplierName?: string;
  primarySupplierInvoiceNo?: string;
  imageUrl?: string;
  taxPercent?: number;
  description?: string;
}

export interface CartItem {
  id: string;
  product: Product;
  quantity: number;
  unitPrice: number; // In Rs. (actual sale price charged)
  discountAmount: number; // In Rs.
  lineTotal: number; // In Rs.
  discountPercent?: number; // In %
  taxPercent?: number; // In %
  taxAmount?: number; // In Rs.
  netAmount?: number; // In Rs.
  customPriceReason?: string;
}

export type PaymentMethod = 'cash' | 'card' | 'digital' | 'credit';

export type POSMode = 'sale' | 'purchase' | 'return';

export interface SaleReturnItem {
  productId: string;
  productName: string;
  barcode?: string;
  quantity: number;
  unitPrice: number;
  total: number;
  condition: 'resaleable' | 'damaged'; // 'resaleable' is returned to sellable stock; 'damaged' is not
  reason?: string;
}

export interface SaleReturn {
  id: string;
  returnNumber: string; // e.g. "RET-109283"
  originalInvoiceNumber: string;
  originalInvoiceId?: string;
  date: string; // DD/MM/YYYY
  dateTime: string;
  customerId?: string;
  customerName?: string;
  items: SaleReturnItem[];
  totalRefund: number;
  refundMethod: 'cash' | 'card' | 'credit';
  reason: string;
  cashierName: string;
  createdAt: string;
}

export interface SaleTransaction {
  invoiceNumber: string;
  dateTime: string;
  mode: POSMode;
  items: CartItem[];
  subtotal: number;
  discount: number;
  taxAmount: number;
  grandTotal: number;
  paymentMethod: PaymentMethod;
  cashTendered?: number;
  changeDue?: number;
  cardReference?: string;
  cardBank?: string;
  customerId?: string;
  customerName?: string;
  customerPhone?: string;
  cashierName: string;
  status: 'completed' | 'refunded' | 'void';
}

export interface HeldBill {
  id: string;
  holdNumber: string; // e.g. "HOLD-101"
  createdAt: string;
  mode: POSMode;
  items: CartItem[];
  subtotal: number;
  discount: number;
  taxAmount?: number;
  grandTotal: number;
  totalQty: number;
  customerName?: string;
  customerPhone?: string;
  note?: string;
  sourcePage?: 'New Sale' | 'Old Sale' | string;
}

export interface CategoryInfo {
  id: string;
  name: string;
  urduName?: string;
}

export interface Supplier {
  id: string;
  name: string;
  phone?: string;
  city?: string;
  address?: string;
  businessName?: string;
  trn?: string;
  remarks?: string;
  payableBalance: number; // In Rs.
  createdAt?: string;
}

export interface PurchaseItem {
  id: string;
  productId: string;
  productName: string;
  barcode: string;
  currentStock: number;
  quantity: number; // Positive (+1, +10) adds stock; Negative (-1, -5) deducts stock
  purchaseCost: number;
  salePrice?: number;
  discount: number;
  tax: number;
  lineTotal: number;
  netAmount?: number;
  vat?: number;
  wvat?: number;
  fPrice?: number;
  store?: string;
  location?: string;
  shelf?: string;
  wCost?: number;
  serialImei?: string;
  batchNumber?: string;
  expiryDate?: string;
  imageUrl?: string;
}

export interface PurchaseTransaction {
  id: string;
  purchaseInvoiceNo: string;
  purchaseDate: string;
  supplierId: string;
  supplierName: string;
  supplierInvoiceNo: string;
  items: PurchaseItem[];
  subtotal: number;
  totalDiscount: number;
  totalTax: number;
  grandTotal: number;
  amountPaid: number;
  remainingBalance: number;
  paymentMethod: string;
  notes?: string;
  refNo?: string;
  entryDate?: string;
  vatType?: 'Default VAT' | 'Out of Scope';
  store?: string;
  roundoff?: number;
  grossTotal?: number;
  outstanding?: number;
  totalQty?: number;
  trn?: string;
  supplierPhone?: string;
  supplierAddress?: string;
  expensesLabel?: string;
  expensesAmount?: number;
  userName?: string;
  editBy?: string;
  hasNegativeAdjustment?: boolean;
  createdAt: string;
  updatedAt?: string;
  status: 'saved' | 'edited' | 'cancelled';
}

export interface Customer {
  id: string;
  customerCode?: string; // Permanent auto-generated unique Customer ID e.g. WM-C-1001
  name: string;
  phone?: string;
  address?: string;
  photoUrl?: string;
  previousBalance: number; // Opening balance in Rs.
  createdAt: string;
}

export interface CustomerLedgerEntry {
  id: string;
  customerId: string;
  date: string; // DD/MM/YYYY or YYYY-MM-DD
  time?: string; // HH:MM or 02:30 PM
  details: string; // e.g. "Invoice WM-398597" or "Cash Recovery via Counter"
  credit: number; // Udhar given / amount lent (+)
  debit: number; // Received back / payment (-)
  runningBalance: number; // Calculated running balance in Rs.
  invoiceNumber?: string;
  paymentMethod?: string;
  storekeeperName?: string;
  createdBy?: string;
  source?: 'credit_page' | 'udhaar_page' | 'pos_sale' | 'daily_hisab';
  notes?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface DailyHisabRow {
  date: string; // DD/MM/YYYY
  dateIso: string; // YYYY-MM-DD
  openingCash: number; // First numeric column (from previous day P Cash)
  isOpeningCashManual?: boolean;
  dailySale: number;
  dailyPurchase: number;
  dailyExtra: number;
  dailyCredit: number;
  dailyRecovery: number; // Cash Credit Recovery (+)
  bankRecovery?: number; // Bank Received (Withdrawn from Bank -> Physical Cash)
  easypaisaReceived?: number; // Easypaisa Received (Withdrawn from Easypaisa -> Physical Cash)
  totalCash?: number; // Opening Cash + Today Sale + Credit Recovery + Bank Received + Easypaisa Received
  dailyKitchen: number;
  dailyExpenses: number;
  dailyWallet?: number; // Easypaisa Paid (−)
  dailyBank?: number; // Bank Paid (−)
  walletBalance?: number;
  bankBalance?: number;
  details: string;
  closingCash: number; // Re Cash (=)
  pCash?: number; // Manual Physical Cash -> next day Opening Cash
  hasPCashEntered?: boolean;
  extraDifference?: number; // Extra (= P Cash - Re Cash)
  isEditedByUser?: boolean;
  isSaved?: boolean;
  isLocked?: boolean;
  savedAt?: string;
  savedBy?: string;
  lastEditedAt?: string;
  lastEditedBy?: string;
  editAuditLogs?: Array<{
    id: string;
    timestamp: string;
    dateIso: string;
    action: 'saved' | 'edited';
    actorEmail: string;
    actorRole: string;
    summary?: string;
  }>;
}

export interface DailyHisabMonthRecord {
  monthKey: string; // e.g. "2026-10"
  initialOpeningCash: number;
  rows: Record<string, DailyHisabRow>; // dateIso -> row
}

export interface UserProfile {
  id: string; // UUID e.g. "USR-9a2f-483b-9c71"
  displayName: string;
  email?: string;
  phone?: string;
  role: 'Master Admin' | 'Store Manager' | 'Head Cashier' | 'Cashier' | 'Shop Owner' | UserRole;
  avatarUrl?: string;
  createdAt: string;
}

export interface DeviceInfo {
  deviceId: string; // UUID e.g. "DEV-8c14-22df-7701"
  sessionToken?: string;
  deviceName: string;
  deviceType: 'Android Mobile' | 'Windows PC' | 'Tablet / iPad' | 'Web Browser';
  browser: string;
  os: string;
  isCurrentDevice?: boolean;
  firstRegistered: string;
  lastActive: string;
  status: 'active' | 'pending' | 'revoked';
  shopId?: string;
  ipAddress?: string;
  connectionState?: 'online' | 'offline';
  pairedViaQr?: boolean;
  authPolicyVersion?: string;
}

export type NetworkStatus = 'online' | 'offline' | 'syncing' | 'error';

export interface StoreBranding {
  storeName: string;
  primaryName: string;
  accentName: string;
  subtitle: string;
  logoUrl?: string;
  bannerUrl?: string;
  sidebarPromoTitle?: string;
  sidebarPromoBadge?: string;
  sidebarPromoImage?: string;
  bottomBannerTitle?: string;
  bottomBannerSubtitle?: string;
  bottomBannerImage?: string;
  purchaseBannerTitle?: string;
  purchaseBannerSubtitle?: string;
  terminalDeviceId?: string;
  primaryColor?: string;
}

export interface SoftwareOwnerProfile {
  readonly martName: string;
  readonly softwareName: string;
  readonly tagline: string;
  readonly badge: string;
  readonly ownerName: string;
  readonly whatsappNumber: string;
  readonly mobileNumber: string;
  readonly photoUrl: string;
}

export interface ProtectedSoftwareOwnerBranding {
  softwareName: string;
  ownerName: string;
  whatsappNumber: string;
  mobileNumber: string;
  highlightBadge: string;
  urduTagline: string;
  urduPromoLines: string[];
  martSubtitleDefault: string;
  footerThankYouUrdu: string;
  footerSloganUrdu: string;
  isPermanentlyLocked: boolean;
  updatedAt?: string;
  updatedBy?: string;
}

export const DEFAULT_PROTECTED_SOFTWARE_OWNER: ProtectedSoftwareOwnerBranding = {
  softwareName: 'WAQAS POS SOFTWARE',
  ownerName: 'Muhammad Waqas',
  whatsappNumber: '03228570782',
  mobileNumber: '03429634133',
  highlightBadge: 'BEST POS SOFTWARE',
  urduTagline: 'آپ کی دکان کا ہر حساب، ہر لمحہ آپ کے کنٹرول میں!',
  urduPromoLines: [
    'کیا آپ بھی اپنی دکان کا حساب آسان اور محفوظ بنانا چاہتے ہیں؟',
    'WAQAS POS SOFTWARE استعمال کریں!',
    'اپنی دکان کی سیل، خریداری، اسٹاک، کسٹمر ادھار اور روزانہ حساب ایک ہی جگہ پر آسانی سے سنبھالیں۔',
    'اپنی دکان کو بنائیں جدید، حساب کو بنائیں آسان، کاروبار کو دیں ترقی کی نئی رفتار!',
    'بہتر دکان، بہتر کاروبار!',
    'مزید معلومات اور سافٹ ویئر حاصل کرنے کے لیے ہم سے رابطہ کریں۔',
  ],
  martSubtitleDefault: 'Better Shop Better Business',
  footerThankYouUrdu: 'آپ کی خریداری کا شکریہ!',
  footerSloganUrdu: 'بہتر دکان، بہتر کاروبار!',
  isPermanentlyLocked: true,
};

export const LOCKED_SOFTWARE_OWNER: SoftwareOwnerProfile = {
  martName: 'WAQAS MART',
  softwareName: 'WAQAS POS SOFTWARE',
  tagline: 'Better Shop Better Business',
  badge: 'SOFTWARE OWNER',
  ownerName: 'Muhammad Waqas',
  whatsappNumber: '03228570782',
  mobileNumber: '03429634133',
  photoUrl: '/5c454cea45cc8c39a24b57a83fbbc5cf_0.webp',
};

export interface MartOwnerProfile {
  martName: string;
  badge: string;
  ownerName: string;
  designation?: string;
  mobileNumber: string;
  whatsappNumber?: string;
  address?: string;
  photoUrl: string;
  softwareName?: string;
  tagline?: string;
}

export const DEFAULT_MART_OWNER: MartOwnerProfile = {
  martName: 'WAQAS MART',
  badge: 'MART OWNER',
  ownerName: 'Fatima Bibi',
  designation: 'Proprietor & Manager',
  mobileNumber: '03228570782',
  whatsappNumber: '03228570782',
  address: 'Commercial Market, Multan, Pakistan',
  photoUrl: '/assets/aistudio/female_owner_portrait.svg',
};

// Backward compatibility alias
export const DEFAULT_OWNER_PROFILE: MartOwnerProfile = {
  ...DEFAULT_MART_OWNER,
  softwareName: 'WAQAS POS SOFTWARE',
  tagline: 'Better Shop Better Business',
};

export interface CandidateDevice {
  deviceId: string;
  deviceName: string;
  deviceType: 'Android Mobile' | 'Windows PC' | 'Tablet / iPad' | 'Web Browser';
  browser: string;
  os: string;
}

export interface PairingSession {
  pairingToken: string;
  manualCode: string;
  shopId?: string;
  createdAt: number;
  expiresAt: number;
  status: 'pending_scan' | 'pending_approval' | 'approved' | 'rejected' | 'expired' | 'cancelled';
  candidateDevice?: CandidateDevice;
  approvedDeviceId?: string;
}

export type SyncEventType =
  | 'store:sync'
  | 'sale:completed'
  | 'purchase:added'
  | 'purchase:updated'
  | 'purchase:deleted'
  | 'return:processed'
  | 'purchase_return:processed'
  | 'stock:updated'
  | 'customer:ledger_updated'
  | 'supplier:ledger_updated'
  | 'expenses:updated'
  | 'staff:updated'
  | 'daily_hisab:updated'
  | 'details_daily_hisab:updated'
  | 'categories:updated'
  | 'printer:updated'
  | 'receipt:updated'
  | 'software_owner:updated'
  | 'device:updated'
  | 'device:revoked'
  | 'device:pairing_request'
  | 'device:approved'
  | 'auth:shop_restricted'
  | 'subscription:alert'
  | 'subscription:expired'
  | 'subscription:renewed'
  | 'subscription:updated'
  | 'alerts:updated'
  | 'ping';

export interface SyncEvent {
  type: SyncEventType;
  sourceDeviceId?: string;
  timestamp: number;
  payload?: any;
}

export interface QueuedMutation {
  opId: string;
  action: string;
  payload: any;
  timestamp: number;
  baseSyncVersion?: number;
  retryCount: number;
  lastError?: string;
}

export interface SyncConflict {
  id: string;
  action: string;
  message: string;
  timestamp: number;
  localPayload?: any;
  serverVersion?: number;
}

export interface SyncStatusSnapshot {
  networkStatus: NetworkStatus;
  isOnline: boolean;
  sseConnected: boolean;
  pendingCount: number;
  conflicts: SyncConflict[];
  lastSyncTime: string;
  syncVersion: number;
  isRevoked: boolean;
}

export interface StoreFullState {
  products: Product[];
  transactions: SaleTransaction[];
  purchases: PurchaseTransaction[];
  customers: Customer[];
  customerLedgers: CustomerLedgerEntry[];
  saleReturns: SaleReturn[];
  suppliers: Supplier[];
  heldBills: HeldBill[];
  branding: StoreBranding;
  stockHistory?: StockTransaction[];
  purchaseReturns?: PurchaseReturn[];
  supplierLedgers?: SupplierLedgerEntry[];
  expenses?: ExpenseEntry[];
  staffList?: StaffMember[];
  printerSettings?: PrinterSettings;
  categories?: CategoryInfo[];
  dailyHisab?: Record<string, Record<string, Partial<DailyHisabRow>>>;
  detailsDailyHisab?: DetailsDailyHisabStore;
  receiptSettings?: ReceiptSettings;
  cctvCameras?: CctvCamera[];
  dvrConfig?: DvrNvrConfig;
  cctvGroups?: string[];
  cctvMotionEvents?: CctvMotionEvent[];
  cctvSettings?: CctvSystemSettings;
  priceSearchHistory?: OnlinePriceSearchQueryRecord[];
  priceSearchFavourites?: OnlinePriceFavouriteItem[];
  priceSearchComparisons?: SavedPriceComparisonRecord[];
  productBatches?: ProductBatch[];
  inventoryAlertSettings?: InventoryAlertSettings;
  softwareOwnerProfile?: ProtectedSoftwareOwnerBranding;
  syncVersion?: number;
  lastUpdated?: string;
}

export type ReceiptPaperSize = '58mm' | '80mm' | 'a4';
export type OwnerPhotoShape = 'circle' | 'rounded' | 'square';
export type OwnerPhotoSize = 'small' | 'medium' | 'large' | 'xlarge';
export type OwnerPhotoPosition = 'top_above_name' | 'below_name' | 'below_logo';

export type BillLanguageMode = 'urdu' | 'english' | 'mixed';
export type BillLogoPosition = 'top_center' | 'top_left' | 'top_right' | 'below_name';
export type BillSpacingSize = 'compact' | 'normal' | 'spacious';
export type BillBorderStyle = 'none' | 'solid' | 'dashed' | 'double' | 'gold';
export type BillHighlightTheme = 'gold' | 'black';
export type BillTextAlignment = 'left' | 'center' | 'right';
export type BillShopNameStyle = 'bold' | 'normal' | 'uppercase' | 'serif' | 'mono';
export type BillFontScale = 'small' | 'medium' | 'large' | 'xlarge';

export type BillDocumentTypeKey =
  | 'sale'
  | 'purchase'
  | 'saleReturn'
  | 'purchaseReturn'
  | 'customerReceipt';

export interface BillDocumentTitles {
  sale: string;
  purchase: string;
  saleReturn: string;
  purchaseReturn: string;
  customerReceipt: string;
}

export type BillTableColumnKey =
  | 'serial'
  | 'name'
  | 'barcode'
  | 'itemCode'
  | 'qty'
  | 'unitPrice'
  | 'discount'
  | 'tax'
  | 'total';

export interface BillTableColumnConfig {
  key: BillTableColumnKey;
  label: string;
  urduLabel?: string;
  visible: boolean;
  widthPct?: number;
}

export type BillTotalRowKey =
  | 'subtotal'
  | 'discount'
  | 'tax'
  | 'grandTotal'
  | 'paidAmount'
  | 'remainingBalance'
  | 'paymentMethod'
  | 'changeReturned'
  | 'customerUdhaar';

export interface BillTotalRowConfig {
  key: BillTotalRowKey;
  label: string;
  urduLabel?: string;
  visible: boolean;
  emphasize?: boolean;
}

export const DEFAULT_BILL_DOCUMENT_TITLES: BillDocumentTitles = {
  sale: 'CUSTOMER SALES BILL / کسٹمر سیلز بل',
  purchase: 'PURCHASE INVOICE / خریداری بل',
  saleReturn: 'SALE RETURN MEMO / سیل واپسی بل',
  purchaseReturn: 'PURCHASE RETURN RECEIPT / خریداری واپسی',
  customerReceipt: 'CUSTOMER UDHAAR SLIP / کسٹمر ادھار رسید',
};

export const DEFAULT_BILL_TABLE_COLUMNS: BillTableColumnConfig[] = [
  { key: 'serial', label: 'Serial #', urduLabel: 'نمبر', visible: true, widthPct: 8 },
  { key: 'name', label: 'Product Name', urduLabel: 'نام اشیاء', visible: true, widthPct: 36 },
  { key: 'barcode', label: 'Barcode', urduLabel: 'بارکوڈ', visible: true, widthPct: 16 },
  { key: 'itemCode', label: 'Item Code', urduLabel: 'کوڈ', visible: false, widthPct: 12 },
  { key: 'qty', label: 'Qty', urduLabel: 'تعداد', visible: true, widthPct: 10 },
  { key: 'unitPrice', label: 'Unit Price', urduLabel: 'ریٹ', visible: true, widthPct: 14 },
  { key: 'discount', label: 'Discount', urduLabel: 'رعایت', visible: false, widthPct: 10 },
  { key: 'tax', label: 'Tax', urduLabel: 'ٹیکس', visible: false, widthPct: 10 },
  { key: 'total', label: 'Total Price', urduLabel: 'کل رقم', visible: true, widthPct: 16 },
];

export const DEFAULT_BILL_TOTAL_ROWS: BillTotalRowConfig[] = [
  { key: 'subtotal', label: 'Subtotal', urduLabel: 'سب ٹوٹل', visible: true, emphasize: false },
  { key: 'discount', label: 'Discount', urduLabel: 'رعایت', visible: true, emphasize: false },
  { key: 'tax', label: 'Tax / VAT', urduLabel: 'ٹیکس', visible: false, emphasize: false },
  { key: 'grandTotal', label: 'Grand Total', urduLabel: 'کل رقم', visible: true, emphasize: true },
  { key: 'paidAmount', label: 'Paid Amount', urduLabel: 'وصول رقم', visible: true, emphasize: false },
  { key: 'remainingBalance', label: 'Remaining Balance', urduLabel: 'بقایا رقم', visible: true, emphasize: false },
  { key: 'paymentMethod', label: 'Payment Method', urduLabel: 'ادائیگی کا طریقہ', visible: true, emphasize: false },
  { key: 'changeReturned', label: 'Change Returned', urduLabel: 'واپس بقایا', visible: true, emphasize: false },
  { key: 'customerUdhaar', label: 'Customer Udhaar Balance', urduLabel: 'کسٹمر ادھار کھاتہ', visible: true, emphasize: true },
];

export interface ReceiptSettings {
  // Store & Owner Identity (Editable per Mart)
  storeName: string;
  storeUrduName?: string;
  ownerName: string;
  ownerPhotoUrl?: string;
  ownerPhotoShape: OwnerPhotoShape;
  ownerPhotoSize: OwnerPhotoSize;
  ownerPhotoPosition: OwnerPhotoPosition;
  showOwnerPhoto: boolean;

  // Logo & Contact Details
  logoUrl?: string;
  showLogo: boolean;
  logoSize: 'small' | 'medium' | 'large';
  logoWidthPx?: number;
  logoPosition?: BillLogoPosition;
  tagline: string;
  phone: string;
  whatsappNumber?: string;
  address: string;
  email?: string;
  website?: string;
  ntnNumber?: string;
  additionalBusinessInfo?: string;

  // Header Customization
  showShopName?: boolean;
  shopNameFontSize?: BillFontScale;
  shopNameFontStyle?: BillShopNameStyle;
  shopNameColor?: string;
  showOwnerNameOnBill?: boolean;
  showAddressOnBill?: boolean;
  showPhoneOnBill?: boolean;
  showWhatsappOnBill?: boolean;
  showEmailOnBill?: boolean;
  showNtnOnBill?: boolean;
  showTaglineOnBill?: boolean;
  showAdditionalInfoOnBill?: boolean;
  headerSpacing?: BillSpacingSize;
  headerBorder?: BillBorderStyle;
  highlightTheme?: BillHighlightTheme;

  // Messages & Custom Document Titles
  receiptTitle: string; // Sale bill title (synced with documentTitles.sale)
  documentTitles?: BillDocumentTitles;
  titleFontSize?: 'small' | 'medium' | 'large';
  titleBold?: boolean;
  titleAlignment?: BillTextAlignment;
  titleColor?: string;

  welcomeMessage: string;
  thankYouMessage: string;
  thankYouUrduMessage?: string;
  footerEnglishMessage?: string;
  footerPromo: string; // Urdu footer message / store return note
  softwareCredit: string; // Locked reference string

  // Footer Customization
  showShopContactInFooter?: boolean;
  footerAlignment?: BillTextAlignment;
  footerFontSize?: 'small' | 'medium' | 'large';
  footerSpacing?: BillSpacingSize;
  footerBorder?: BillBorderStyle;

  // Design, Colors, Paper Size, Language & Typography
  paperSize: ReceiptPaperSize; // '58mm' | '80mm' | 'a4'
  billLanguage?: BillLanguageMode; // 'urdu' | 'english' | 'mixed'
  primaryColor: string;
  accentColor: string;
  headerBgColor: string;
  fontSize: 'small' | 'medium' | 'large';
  fontFamily: 'sans' | 'mono' | 'serif';
  headerAlignment: BillTextAlignment;
  borderStyle: 'dashed' | 'solid' | 'double' | 'gradient';

  // Product Table & Totals Customization
  tableColumns?: BillTableColumnConfig[];
  tableFontSize?: 'small' | 'medium' | 'large';
  totalRows?: BillTotalRowConfig[];

  // Legacy Section Visibility Toggles (kept synced cleanly)
  showBarcode: boolean;
  showQrCode: boolean;
  showCashierName: boolean;
  showCustomerDetails: boolean;
  showItemizedDiscount: boolean;
  showTax: boolean;
  showPaymentMethod: boolean;
  showChangeDue: boolean;
  showFooterNotes: boolean;
}

export const DEFAULT_RECEIPT_SETTINGS: ReceiptSettings = {
  storeName: 'WAQAS MART',
  storeUrduName: 'وقاص مارٹ',
  ownerName: '',
  ownerPhotoUrl: '',
  ownerPhotoShape: 'rounded',
  ownerPhotoSize: 'medium',
  ownerPhotoPosition: 'top_above_name',
  showOwnerPhoto: false,

  logoUrl: '',
  showLogo: false,
  logoSize: 'medium',
  logoWidthPx: 96,
  logoPosition: 'top_center',
  tagline: 'Better Shop Better Business',
  phone: '',
  whatsappNumber: '',
  address: '',
  email: '',
  website: '',
  ntnNumber: '',
  additionalBusinessInfo: '',

  showShopName: true,
  shopNameFontSize: 'large',
  shopNameFontStyle: 'bold',
  shopNameColor: '#000000',
  showOwnerNameOnBill: true,
  showAddressOnBill: true,
  showPhoneOnBill: true,
  showWhatsappOnBill: true,
  showEmailOnBill: true,
  showNtnOnBill: true,
  showTaglineOnBill: true,
  showAdditionalInfoOnBill: true,
  headerSpacing: 'normal',
  headerBorder: 'solid',
  highlightTheme: 'gold',

  receiptTitle: DEFAULT_BILL_DOCUMENT_TITLES.sale,
  documentTitles: { ...DEFAULT_BILL_DOCUMENT_TITLES },
  titleFontSize: 'medium',
  titleBold: true,
  titleAlignment: 'center',
  titleColor: '#000000',

  welcomeMessage: 'WAQAS MART',
  thankYouMessage: 'Thank you for shopping with us!',
  thankYouUrduMessage: 'آپ کی خریداری کا شکریہ!',
  footerEnglishMessage: 'Please verify items and bill before leaving the counter.',
  footerPromo: 'بہتر دکان، بہتر کاروبار!',
  softwareCredit: 'WAQAS POS SOFTWARE • WhatsApp: 03228570782 • Contact: 03429634133',

  showShopContactInFooter: true,
  footerAlignment: 'center',
  footerFontSize: 'medium',
  footerSpacing: 'normal',
  footerBorder: 'gold',

  paperSize: '80mm',
  billLanguage: 'mixed',
  primaryColor: '#000000',
  accentColor: '#b45309',
  headerBgColor: '#ffffff',
  fontSize: 'medium',
  fontFamily: 'sans',
  headerAlignment: 'center',
  borderStyle: 'solid',

  tableColumns: DEFAULT_BILL_TABLE_COLUMNS.map((c) => ({ ...c })),
  tableFontSize: 'medium',
  totalRows: DEFAULT_BILL_TOTAL_ROWS.map((r) => ({ ...r })),

  showBarcode: true,
  showQrCode: false,
  showCashierName: true,
  showCustomerDetails: true,
  showItemizedDiscount: true,
  showTax: false,
  showPaymentMethod: true,
  showChangeDue: true,
  showFooterNotes: true,
};

// 1. SUPPLIER LEDGERS
export interface SupplierLedgerEntry {
  id: string;
  supplierId: string;
  date: string; // DD/MM/YYYY
  description: string;
  invoiceNumber?: string;
  debit: number; // Payment made to supplier (-)
  credit: number; // Purchase made / bill amount (+)
  runningBalance: number; // Running payable balance in Rs.
  paymentMethod?: string;
  notes?: string;
  createdAt: string;
}

// 2. EXPENSES
export type ExpenseCategory =
  | 'Electricity'
  | 'Rent'
  | 'Salary'
  | 'Transport'
  | 'Maintenance'
  | 'Kitchen'
  | 'Other';

export interface ExpenseEntry {
  id: string;
  date: string; // DD/MM/YYYY
  category: ExpenseCategory;
  amount: number; // In Rs.
  paymentMethod: 'cash' | 'bank' | 'card' | 'wallet';
  description: string;
  paidTo?: string;
  receiptNo?: string;
  recordedBy: string;
  createdAt: string;
}

// 3. PURCHASE RETURNS
export interface PurchaseReturnItem {
  productId: string;
  productName: string;
  barcode: string;
  quantity: number;
  purchasePrice: number;
  lineTotal: number;
  reason?: string;
}

export interface PurchaseReturn {
  id: string;
  returnNumber: string; // e.g. "PR-10023"
  originalInvoiceNumber: string;
  originalPurchaseId?: string;
  supplierId: string;
  supplierName: string;
  date: string; // DD/MM/YYYY
  items: PurchaseReturnItem[];
  totalRefund: number;
  refundType: 'reduce_payable' | 'cash_refund';
  notes?: string;
  createdAt: string;
}

// 4. SECURITY AUDIT SUMMARY (NO LOCAL PIN/FINGERPRINT LOCKS)

// 5. CCTV DVR / NVR & IP CAMERAS
export type CctvCameraType =
  | 'ip'
  | 'rtsp'
  | 'onvif'
  | 'dvr'
  | 'nvr'
  | 'hls'
  | 'webrtc'
  | 'mjpeg';

export type CctvErrorCode =
  | 'OK'
  | 'CAMERA_DISCONNECTED'
  | 'AUTH_FAILED'
  | 'INVALID_IP_OR_URL'
  | 'UNSUPPORTED_FORMAT'
  | 'GATEWAY_UNAVAILABLE'
  | 'NETWORK_FAILURE';

export type CctvPlaybackProtocol =
  | 'hls'
  | 'mjpeg'
  | 'mp4'
  | 'webrtc'
  | 'snapshot-poll'
  | 'none';

export interface CctvCapabilities {
  liveVideo: boolean;
  audio: boolean;
  snapshot: boolean;
  ptz: boolean;
  recording: boolean;
  playback: boolean;
  playbackProtocol: CctvPlaybackProtocol;
}

export type CctvRecordingMode = 'manual' | 'continuous' | 'motion' | 'scheduled';

export interface CctvRecordingSchedule {
  enabled: boolean;
  days: number[]; // 0 (Sun) .. 6 (Sat)
  startTime: string; // "HH:MM"
  endTime: string;   // "HH:MM"
}

export interface CctvCamera {
  id: string;
  name: string;
  model?: string;
  group?: string;
  channelNumber: number;
  cameraType: CctvCameraType;
  ipAddress?: string;
  port?: number;
  username?: string;
  hasPassword?: boolean;
  streamUrlMasked?: string; // Sanitized URL with credentials redacted (never exposes password)
  /** @deprecated Legacy local field; stripped on server responses */
  streamUrl?: string;
  onvifPath?: string;
  status: 'online' | 'offline' | 'connecting';
  errorCode?: CctvErrorCode;
  lastError?: string;
  latencyMs?: number;
  location: string;
  description?: string;
  resolution: string;
  codec?: string;
  supportsPtz?: boolean;
  supportsAudio?: boolean;
  supportsRecording?: boolean;
  capabilities?: CctvCapabilities;
  isRecording?: boolean;
  recordingMode?: CctvRecordingMode;
  schedule?: CctvRecordingSchedule;
  motionDetectionEnabled?: boolean;
  motionSensitivity?: number;
  lastPing?: string;
  lastCheckedAt?: string;
  lastConnectedAt?: string;
  updatedAt?: string;
}

export interface CctvCameraInput {
  id?: string;
  name: string;
  model?: string;
  group?: string;
  channelNumber: number;
  cameraType: CctvCameraType;
  ipAddress?: string;
  port?: number;
  username?: string;
  password?: string;
  keepExistingPassword?: boolean;
  streamUrl?: string;
  keepExistingStreamUrl?: boolean;
  onvifPath?: string;
  location: string;
  description?: string;
  resolution?: string;
  supportsPtz?: boolean;
  supportsAudio?: boolean;
  recordingMode?: CctvRecordingMode;
  schedule?: CctvRecordingSchedule;
  motionDetectionEnabled?: boolean;
  motionSensitivity?: number;
}

export interface CctvConnectionTestResult {
  ok: boolean;
  status: 'online' | 'offline';
  errorCode: CctvErrorCode;
  message: string;
  latencyMs?: number;
  resolution?: string;
  codec?: string;
  capabilities: CctvCapabilities;
}

export interface CctvRecordingEntry {
  id: string;
  cameraId: string;
  cameraName: string;
  startedAt: string;
  endedAt?: string;
  durationSec?: number;
  sizeBytes: number;
  trigger?: 'manual' | 'scheduled' | 'continuous' | 'motion';
  status: 'recording' | 'ready' | 'failed';
}

export interface CctvMotionEvent {
  id: string;
  cameraId: string;
  cameraName: string;
  timestamp: string;
  confidenceScore: number;
  source: 'ffmpeg-frame-diff' | 'onvif-event';
  recordingId?: string;
  notes?: string;
}

export interface CctvStorageSummary {
  usedBytes: number;
  availableBytes: number | null;
  totalDiskBytes: number | null;
  maxStorageMb: number;
  retentionDays: number;
  autoDeleteExpired: boolean;
  warningThresholdPercent: number;
  warningTriggered: boolean;
  usagePercent: number;
  recordingsCount: number;
  perCamera: Array<{
    cameraId: string;
    cameraName: string;
    usedBytes: number;
    recordingsCount: number;
  }>;
}

export interface CctvSystemSettings {
  defaultGridLayout: '1x1' | '2x2' | '3x3' | '4x4';
  defaultRecordingMode: CctvRecordingMode;
  schedule: CctvRecordingSchedule;
  motionDetection: {
    enabled: boolean;
    sensitivity: number; // 1..100
    recordOnMotion: boolean;
    notifyInApp: boolean;
    alertSound: boolean;
  };
  storage: {
    retentionDays: number;
    maxStorageMb: number;
    autoDeleteExpired: boolean;
    warningThresholdPercent: number;
  };
  security: {
    pinEnabled: boolean;
    staffViewOnly: boolean;
  };
}

export interface CctvGatewayStatus {
  ffmpegAvailable: boolean;
  ffprobeAvailable: boolean;
  activeStreamsCount: number;
  activeRecordingsCount?: number;
  cloudEnvironment: boolean;
}

export interface DvrNvrConfig {
  brand: 'Hikvision' | 'Dahua' | 'Uniview' | 'CP PLUS' | 'Generic ONVIF' | 'Custom RTSP/IP';
  dvrIp: string;
  port: number;
  username: string;
  hasPassword?: boolean;
  channelCount: number;
  connected: boolean;
  lastCheckedAt?: string;
  lastError?: string;
}

// 6. ALL STAFF MANAGEMENT
export interface StaffSalaryPayment {
  id: string;
  date: string;
  month: string;
  amount: number;
  paymentMethod: string;
  notes?: string;
}

export interface StaffAttendanceRecord {
  id: string;
  date: string;
  status: 'present' | 'absent' | 'leave' | 'half_day';
  checkIn?: string;
  checkOut?: string;
}

export interface StaffModulePermissions {
  newSale: boolean;
  oldSale: boolean;
  newPurchase: boolean;
  oldPurchase: boolean;
  stock: boolean;
  products: boolean;
  customers: boolean;
  suppliers: boolean;
  expenses: boolean;
  reports: boolean;
  printing: boolean;
  settings: boolean;
  // Granular action & sensitive visibility permissions
  canEditPrice: boolean;
  canGiveDiscount: boolean;
  canDeleteItems: boolean;
  canAccessReports: boolean;
  canAccessSettings: boolean;
  canAccessLedgers: boolean;
  canViewCostAndProfit: boolean;
  canViewCctv?: boolean;
  canManageCctv?: boolean;
}

export const DEFAULT_STAFF_PERMISSIONS: StaffModulePermissions = {
  newSale: true,
  oldSale: true,
  newPurchase: false,
  oldPurchase: false,
  stock: true,
  products: false,
  customers: true,
  suppliers: false,
  expenses: false,
  reports: false,
  printing: true,
  settings: false,
  canEditPrice: false,
  canGiveDiscount: false,
  canDeleteItems: false,
  canAccessReports: false,
  canAccessSettings: false,
  canAccessLedgers: false,
  canViewCostAndProfit: false,
  canViewCctv: false,
  canManageCctv: false,
};

export interface StaffMember {
  id: string;
  employeeId: string; // e.g. "WM-EMP-001"
  name: string;
  photoUrl?: string;
  phone: string;
  address: string;
  role: 'Manager' | 'Cashier' | 'Sales Staff' | 'Stock Keeper' | 'Security' | 'Cleaner';
  department: 'Sales' | 'Inventory' | 'Accounts' | 'General Operations';
  joiningDate: string;
  salary: number; // Monthly base salary in Rs.
  username: string;
  passwordHash?: string;
  accountStatus: 'active' | 'suspended' | 'resigned';
  shift: 'Morning' | 'Evening' | 'Full Day' | 'Night';
  notes?: string;
  permissions: StaffModulePermissions;
  salaryPayments?: StaffSalaryPayment[];
  attendance?: StaffAttendanceRecord[];
  createdAt: string;
}

// ==============================================================
// 7. SUPER ADMIN, MULTI-SHOP SUBSCRIPTIONS & PAYMENT MANAGEMENT
// ==============================================================
export type SubscriptionPlanType =
  | 'hourly'
  | '1_day'
  | '7_days'
  | '1_month'
  | '3_months'
  | '6_months'
  | '8_months'
  | '12_months'
  | 'lifetime'
  | 'custom';
export type AccountStatus = 'active' | 'inactive' | 'expiring_soon' | 'expired' | 'terminated' | 'suspended' | 'blocked';
export type PaymentMethodType = 'Cash' | 'Easypaisa' | 'JazzCash' | 'Bank Transfer' | 'Other';
export type PaymentStatusType = 'Paid' | 'Partially Paid' | 'Unpaid' | 'Pending Verification';
export type SubscriptionDiscountType = 'fixed' | 'percent';
export type SubscriptionAlertMilestone = '7_days' | '3_days' | '1_day' | '12_hours' | '1_hour' | 'expired';

export interface SubscriptionPackageConfig {
  id: string;
  planKey: SubscriptionPlanType;
  name: string;
  description: string;
  enabled: boolean;
  durationType: 'hours' | 'days' | 'months' | 'lifetime';
  durationValue: number; // e.g., 1 for 1_month, 8 for 8_months, 24 or 1 for hourly, 0 for lifetime
  defaultPrice: number; // PKR
  sortOrder: number;
  updatedAt: string;
  updatedBy?: string;
}

export interface ShopCustomPricing {
  oneDay?: number;
  sevenDays?: number;
  hourlyRate?: number;
  lifetime?: number;
  oneMonth: number;
  threeMonths: number;
  sixMonths: number;
  eightMonths?: number;
  twelveMonths: number;
  customPricePerMonth: number;
  lastUpdated: string;
}

export interface ShopAccount {
  id: string; // Permanent Mart ID e.g. "SHOP-101"
  userId?: string; // Permanent Owner User ID e.g. "usr-shop101"
  shopName: string;
  ownerName: string;
  ownerUsername?: string;
  hasOwnerLogin?: boolean;
  email: string;
  phone: string;
  whatsapp: string;
  address: string;
  status: AccountStatus;
  plan: SubscriptionPlanType;
  startDate: string; // ISO date "YYYY-MM-DD"
  expiryDate: string; // ISO date "YYYY-MM-DD" or "LIFETIME"
  activationAt?: string; // Exact ISO-8601 activation timestamp
  expiryAt?: string | null; // Exact ISO-8601 expiry timestamp, null when isLifetime is true
  isLifetime?: boolean;
  hoursCount?: number;
  hourlyRateApplied?: number;
  agreedPrice?: number;
  discountType?: SubscriptionDiscountType;
  discountValue?: number;
  discount?: number;
  finalPrice?: number;
  paymentStatus?: PaymentStatusType;
  lastPaymentDate?: string;
  pricing: ShopCustomPricing;
  customPackagePrices?: Partial<Record<SubscriptionPlanType, number>>;
  initialPayment: number;
  remainingBalance: number;
  totalPaid: number;
  totalIncome: number;
  renewalsCount: number;
  terminatedAt?: string | null;
  terminationReason?: string;
  terminatedBy?: string;
  mustChangePasswordOnFirstLogin?: boolean;
  createdAt: string;
}

export interface SubscriptionPaymentRecord {
  id: string;
  receiptNumber: string; // e.g. "RCP-9821"
  shopId: string;
  shopName: string;
  ownerName: string;
  ownerEmail: string;
  plan: SubscriptionPlanType;
  durationLabel: string;
  hoursCount?: number;
  hourlyRateApplied?: number;
  paymentMode?: 'subscription_charge' | 'balance_settlement' | 'renewal';
  totalAmount: number;
  discount: number;
  finalAmount: number;
  amountPaid: number;
  remainingBalance: number;
  paymentMethod: PaymentMethodType;
  paymentDate: string;
  transactionReference?: string;
  confirmedBy: string; // "Muhammad Waqas"
  notes?: string;
  status: PaymentStatusType;
  createdAt: string;
  updatedAt?: string;
  updatedBy?: string;
}

export interface SubscriptionRenewalRecord {
  id: string;
  shopId: string;
  shopName: string;
  plan: SubscriptionPlanType;
  previousPlan?: SubscriptionPlanType;
  durationDays: number;
  durationLabel?: string;
  hoursCount?: number;
  hourlyRateApplied?: number;
  isLifetime?: boolean;
  previousExpiry: string;
  newExpiry: string;
  previousExpiryAt?: string | null;
  newExpiryAt?: string | null;
  paymentReceiptNumber: string;
  agreedPrice?: number;
  discount?: number;
  finalAmount?: number;
  amountPaid?: number;
  remainingBalance?: number;
  amount: number;
  notes?: string;
  renewedAt: string;
  confirmedBy: string;
}

export interface SubscriptionPriceHistoryEntry {
  id: string;
  planKey:
    | 'oneDay'
    | 'sevenDays'
    | 'hourlyRate'
    | 'lifetime'
    | 'oneMonth'
    | 'threeMonths'
    | 'sixMonths'
    | 'eightMonths'
    | 'twelveMonths'
    | 'customMartPrice';
  planLabel: string;
  shopId?: string;
  shopName?: string;
  previousPrice: number;
  newPrice: number;
  changedBy: string;
  changedAt: string;
  notes?: string;
}

export interface SubscriptionLifecycleEvent {
  id: string;
  shopId: string;
  shopName: string;
  eventType:
    | 'CREATED'
    | 'PACKAGE_SELECTED'
    | 'PACKAGE_CHANGED'
    | 'PRICE_CHANGED'
    | 'RENEWED'
    | 'EXTENDED'
    | 'PAYMENT'
    | 'PAYMENT_RECEIVED'
    | 'PAYMENT_UPDATED'
    | 'DISCOUNT_APPLIED'
    | 'ACTIVATED'
    | 'SUSPENDED'
    | 'REACTIVATED'
    | 'EXPIRED'
    | 'TERMINATED'
    | 'PLAN_CHANGED'
    | 'RENEWAL_REQUESTED'
    | 'RENEWAL_APPROVED'
    | 'RENEWAL_REJECTED';
  userId?: string;
  plan?: SubscriptionPlanType;
  previousPlan?: SubscriptionPlanType;
  newPlan?: SubscriptionPlanType;
  durationLabel?: string;
  agreedPrice?: number;
  discountType?: SubscriptionDiscountType;
  discountValue?: number;
  discount?: number;
  finalAmount?: number;
  amountPaid?: number;
  remainingBalance?: number;
  previousValue?: string;
  newValue?: string;
  expiryAt?: string | null;
  previousExpiryAt?: string | null;
  newExpiryAt?: string | null;
  activationAt?: string | null;
  terminatedAt?: string | null;
  terminationReason?: string;
  receiptNumber?: string;
  notes?: string;
  actor: string;
  timestamp: string;
}

export interface MartRenewalRequest {
  id: string;
  shopId: string;
  shopName: string;
  userId?: string;
  ownerName: string;
  ownerUsername?: string;
  currentPlan: SubscriptionPlanType;
  currentExpiryAt?: string | null;
  requestedPlan: SubscriptionPlanType;
  requestedHours?: number;
  packageName?: string;
  originalPrice: number;
  discountType: SubscriptionDiscountType;
  discountValue: number;
  discountAmount: number;
  finalAmount: number;
  amountPaid: number;
  remainingBalance: number;
  paymentMethod: PaymentMethodType;
  transactionReference?: string;
  paymentDate?: string;
  notes?: string;
  status: 'pending' | 'approved' | 'rejected';
  requestedAt: string;
  requestedBy: string;
  reviewedAt?: string;
  reviewedBy?: string;
  reviewNotes?: string;
  receiptNumber?: string;
}

export interface SubscriptionExpiryAlertRecord {
  id: string;
  shopId: string;
  shopName: string;
  milestone: SubscriptionAlertMilestone;
  title: string;
  message: string;
  expiryAt: string;
  remainingLabel: string;
  createdAt: string;
  readByShopAt?: string | null;
  channels: ('in_app' | 'sse')[];
}

// ==============================================================
// 8. MULTI-TENANT AUTHENTICATION, SUPER ADMIN, ROLES & AUDIT LOGS
// ==============================================================
export type UserRole = 'SUPER_ADMIN' | 'SHOP_OWNER' | 'STAFF';

export interface SuperAdminAccount {
  id: string;
  gmail: string;
  googleSub?: string;
  mobile?: string;
  fullName: string;
  status: 'active';
  verifiedGmail: boolean;
  verifiedMobile?: boolean;
  createdAt: string;
  lastLoginAt?: string;
}

export interface BootstrapAuthStatus {
  superAdminConfigured: boolean;
  superAdminSetupLocked?: boolean;
  registrationDisabled?: boolean;
  googleOAuthEnabled?: boolean;
}

export interface AuthUser {
  id: string;
  email?: string;
  gmail?: string;
  username?: string;
  fullName: string;
  phone?: string;
  mobile?: string;
  whatsapp?: string;
  role: UserRole;
  shopId?: string;
  shopName?: string;
  staffId?: string;
  permissions?: StaffModulePermissions;
  verifiedGmail?: boolean;
  verifiedMobile?: boolean;
  mustChangePasswordOnFirstLogin?: boolean;
  createdAt: string;
}

export interface AuthSession {
  token: string;
  user: AuthUser;
  shop?: ShopAccount;
  expiresAt?: string;
  policyVersion?: string;
  serverNowMs?: number;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  action: string;
  actorEmail: string;
  actorRole: UserRole;
  ipAddress?: string;
  shopId?: string;
  details: string;
}

export interface DefaultSubscriptionPricing {
  oneDay: number;
  sevenDays: number;
  hourlyRate: number;
  lifetime: number;
  oneMonth: number;
  threeMonths: number;
  sixMonths: number;
  eightMonths: number;
  twelveMonths: number;
  previousPrices?: Partial<
    Record<
      | 'oneDay'
      | 'sevenDays'
      | 'hourlyRate'
      | 'lifetime'
      | 'oneMonth'
      | 'threeMonths'
      | 'sixMonths'
      | 'eightMonths'
      | 'twelveMonths',
      number
    >
  >;
  lastUpdated?: string;
  updatedBy?: string;
}

// ==============================================================
// 9. STOCK TRANSACTION HISTORY & PROTECTION
// ==============================================================
export type StockTransactionType =
  | 'Purchase'
  | 'Purchase Edit'
  | 'Purchase Cancel'
  | 'Stock Adjustment'
  | 'Sale'
  | 'Sale Return'
  | 'Purchase Return'
  | 'Opening Stock';

export interface StockTransaction {
  id: string;
  productId: string;
  productName: string;
  barcode?: string;
  previousStock: number;
  quantityChange: number; // + for restock, - for deduction
  newStock: number;
  transactionType: StockTransactionType;
  invoiceNumber: string;
  dateTime: string;
  userName?: string;
  notes?: string;
}

// ==============================================================
// 10. COMPLETE PRINTER SYSTEM SETTINGS
// ==============================================================
export type PrinterConnectionType = 'system' | 'bluetooth' | 'usb' | 'network' | 'windows_bridge';
export type PrinterPaperSize = '58mm' | '80mm' | 'a4';

export interface PrinterSettings {
  connectionType: PrinterConnectionType;
  printerName: string;
  defaultReceiptSize: PrinterPaperSize; // For thermal bills & receipts (58mm / 80mm / a4)
  defaultReportSize: 'a4' | '80mm'; // For reports & ledgers (default a4)
  autoCut: boolean;
  openCashDrawer: boolean;
  networkPrinterHost?: string;
  networkPrinterPort?: number;
  bluetoothDeviceName?: string;
  usbDeviceName?: string;
  windowsBridgeUrl?: string;
  windowsPrinterName?: string;
  copies: number;
}

export const DEFAULT_PRINTER_SETTINGS: PrinterSettings = {
  connectionType: 'system',
  printerName: 'System / Wi-Fi / Windows Default Printer',
  defaultReceiptSize: '80mm',
  defaultReportSize: 'a4',
  autoCut: true,
  openCashDrawer: false,
  networkPrinterHost: '',
  networkPrinterPort: 9100,
  windowsBridgeUrl: 'http://127.0.0.1:9191/print',
  windowsPrinterName: '',
  copies: 1,
};

// ==============================================================
// 11. APP LOCK, BIOMETRIC WEBAUTHN & EXIT SECURITY
// ==============================================================
export type AppLockTimeoutOption = 'immediate' | '30s' | '1m' | '5m' | '10m' | '15m';
export type AppLockUnlockMethod = 'fingerprint' | 'pin' | 'password';

export interface WebAuthnCredentialRecord {
  id: string;
  rawIdBase64Url: string;
  publicKeySpkiBase64?: string;
  alg?: number;
  counter: number;
  deviceLabel: string;
  authenticatorType: string;
  transports?: string[];
  createdAt: string;
  lastUsedAt?: string;
}

export interface AppLockStoredConfig {
  enabled: boolean;
  pinSalt?: string;
  pinHash?: string;
  pinLength?: number;
  passwordSalt?: string;
  passwordHash?: string;
  defaultUnlockMethod: AppLockUnlockMethod;
  autoLockTimeout: AppLockTimeoutOption;
  requireAuthOnExit: boolean;
  requireAuthOnReopen: boolean;
  webauthnCredentials: WebAuthnCredentialRecord[];
  failedAttempts: number;
  lastFailedAt?: string;
  lockedOutUntil?: string;
  updatedAt?: string;
}

export interface AppLockPublicCredential {
  id: string;
  rawIdBase64Url: string;
  deviceLabel: string;
  authenticatorType: string;
  transports?: string[];
  createdAt: string;
  lastUsedAt?: string;
}

export interface AppLockPublicConfig {
  enabled: boolean;
  hasPin: boolean;
  pinLength: number;
  hasPassword: boolean;
  defaultUnlockMethod: AppLockUnlockMethod;
  autoLockTimeout: AppLockTimeoutOption;
  requireAuthOnExit: boolean;
  requireAuthOnReopen: boolean;
  webauthnCredentials: AppLockPublicCredential[];
  failedAttempts: number;
  lastFailedAt?: string;
  lockedOutUntil?: string;
  updatedAt?: string;
}

export const DEFAULT_APP_LOCK_PUBLIC_CONFIG: AppLockPublicConfig = {
  enabled: false,
  hasPin: false,
  pinLength: 4,
  hasPassword: false,
  defaultUnlockMethod: 'pin',
  autoLockTimeout: '1m',
  requireAuthOnExit: true,
  requireAuthOnReopen: true,
  webauthnCredentials: [],
  failedAttempts: 0,
};

// ==============================================================
// 12. GOOGLE ONLINE PRODUCT PRICE SEARCH SYSTEM
// ==============================================================
export type OnlinePriceSearchMode = 'name' | 'barcode' | 'item_code' | 'google_live' | 'online_price';
export type OnlinePriceRegionFilter = 'all' | 'pakistan' | 'international';
export type OnlinePriceMatchQuality = 'exact' | 'possible' | 'mismatch';
export type OnlinePriceAvailability = 'in_stock' | 'out_of_stock' | 'limited' | 'unverified';
export type OnlinePriceBarcodeStatus = 'found' | 'not_found' | 'error' | 'not_applicable';
export type OnlinePriceProviderSource =
  | 'google_cse_offer'
  | 'google_cse_web'
  | 'serpapi_shopping'
  | 'openfoodfacts';

export interface OnlinePriceResultItem {
  id: string;
  title: string;
  brand?: string;
  model?: string;
  category?: string;
  barcode?: string;
  packSize?: string;
  websiteName: string;
  websiteDomain: string;
  websiteUrl: string;
  imageUrl?: string;
  price: number | null;
  currency: string | null;
  priceDisplay: string;
  hasVerifiedPrice: boolean;
  availability: OnlinePriceAvailability;
  availabilityLabel: string;
  region: 'pakistan' | 'international';
  sourceType: OnlinePriceProviderSource;
  sourceLabel: string;
  matchQuality: OnlinePriceMatchQuality;
  matchScore: number;
  matchReason: string;
  mismatchWarning?: string;
  snippet?: string;
  lastCheckedAt: string;
  cached: boolean;
}

export interface OnlinePriceCurrencyComparison {
  currency: string;
  comparableCount: number;
  websiteCount: number;
  lowestPrice: number;
  lowestItemId: string;
  lowestWebsite: string;
  highestPrice: number;
  highestItemId: string;
  highestWebsite: string;
  averagePrice: number | null;
}

export interface OnlinePriceComparisonSummary {
  totalResults: number;
  verifiedPricedCount: number;
  exactMatchCount: number;
  pakistaniCount: number;
  internationalCount: number;
  hasExactMatch: boolean;
  currencyComparisons: OnlinePriceCurrencyComparison[];
  primaryPkrComparison: OnlinePriceCurrencyComparison | null;
}

export interface OnlinePriceResolvedProductMeta {
  productName?: string;
  brand?: string;
  model?: string;
  category?: string;
  barcode?: string;
  packSize?: string;
  imageUrl?: string;
  countries?: string;
  stores?: string;
  source?: string;
}

export interface OnlinePriceLocalShopMatch {
  id: string;
  name: string;
  barcode?: string;
  sku?: string;
  category?: string;
  salePrice: number;
  purchasePrice?: number | null;
  stock: number;
  unit: string;
  canViewPurchasePrice: boolean;
}

export interface OnlinePriceSearchQueryRecord {
  id: string;
  query: string;
  searchMode: OnlinePriceSearchMode;
  barcode?: string;
  itemCode?: string;
  brand?: string;
  model?: string;
  category?: string;
  region: OnlinePriceRegionFilter;
  searchedAt: string;
  resultCount: number;
  verifiedPricedCount: number;
  lowestPkrPrice?: number | null;
  lowestWebsite?: string;
  localProductId?: string;
  localProductName?: string;
  cached: boolean;
}

export interface OnlinePriceFavouriteItem {
  id: string;
  title: string;
  query: string;
  searchMode: OnlinePriceSearchMode;
  barcode?: string;
  itemCode?: string;
  brand?: string;
  model?: string;
  category?: string;
  websiteName?: string;
  websiteUrl?: string;
  imageUrl?: string;
  price?: number | null;
  currency?: string | null;
  localProductId?: string;
  savedAt: string;
}

export interface SavedPriceComparisonRecord {
  id: string;
  query: string;
  searchedAt: string;
  savedAt: string;
  localProductId?: string;
  localProductName?: string;
  localSalePrice?: number;
  lowestPkrPrice?: number | null;
  averagePkrPrice?: number | null;
  highestPkrPrice?: number | null;
  websiteCount: number;
  results: OnlinePriceResultItem[];
}

export interface OnlinePriceProviderStatus {
  googleCseConfigured: boolean;
  googleCseApiKeySet?: boolean;
  googleCseCxSet?: boolean;
  serpApiConfigured: boolean;
  openFoodFactsEnabled: boolean;
  hasLiveShoppingOrSearchProvider: boolean;
  missingKeys?: Array<'GOOGLE_CSE_API_KEY' | 'GOOGLE_CSE_CX' | 'SERPAPI_API_KEY'>;
  requiredMissingKeys?: Array<'GOOGLE_CSE_API_KEY' | 'GOOGLE_CSE_CX'>;
  optionalMissingKeys?: Array<'SERPAPI_API_KEY'>;
  missingConfigSummary: string;
  setupInstructions: string[];
}

export interface OnlinePriceProviderError {
  provider: 'google_cse' | 'serpapi' | 'openfoodfacts';
  code: 'INVALID_API_KEY' | 'INVALID_CX' | 'API_NOT_ENABLED' | 'QUOTA_EXCEEDED' | 'NETWORK_ERROR' | 'UPSTREAM_ERROR';
  message: string;
}

export interface OnlinePriceSearchResponse {
  success: boolean;
  query: string;
  normalizedQuery: string;
  searchMode: OnlinePriceSearchMode;
  region: OnlinePriceRegionFilter;
  searchedAt: string;
  cached: boolean;
  cacheExpiresAt?: string;
  providerStatus: OnlinePriceProviderStatus;
  barcodeStatus?: OnlinePriceBarcodeStatus;
  barcodeMessage?: string;
  resolvedMeta?: OnlinePriceResolvedProductMeta;
  localProductMatch?: OnlinePriceLocalShopMatch | null;
  results: OnlinePriceResultItem[];
  comparison: OnlinePriceComparisonSummary;
  providerErrors?: OnlinePriceProviderError[];
  warnings: string[];
  notices: string[];
}

// ==============================================================
// 13. COMPLETE EXPIRY & LOW STOCK ALERT AND REPORT SYSTEM
// ==============================================================
export type ExpiryAlertStatus = 'expired' | 'urgent' | 'expiring_soon' | 'safe' | 'missing';
export type StockAlertStatus = 'out_of_stock' | 'low_stock' | 'running_low' | 'adequate' | 'unconfigured';

export interface InventoryAlertSettings {
  urgentDays: number; // Default 7 (1-7 days remaining)
  expiringSoonDays: number; // Default 30 (8-30 days remaining)
  runningLowExtraUnits: number; // Default 5 (minStock < stock <= minStock + extra)
  updatedAt?: string;
  updatedBy?: string;
}

export const DEFAULT_INVENTORY_ALERT_SETTINGS: InventoryAlertSettings = {
  urgentDays: 7,
  expiringSoonDays: 30,
  runningLowExtraUnits: 5,
};

export interface ProductBatch {
  id: string;
  productId: string;
  productName: string;
  barcode?: string;
  sku?: string;
  category?: string;
  imageUrl?: string;
  batchNumber: string;
  purchaseId?: string;
  purchaseDate?: string; // YYYY-MM-DD or DD/MM/YYYY
  expiryDate?: string; // YYYY-MM-DD (empty if missing)
  initialQty: number;
  remainingQty: number;
  purchasePrice: number;
  supplierId?: string;
  supplierName?: string;
  supplierInvoiceNo?: string;
  createdAt: string;
  updatedAt?: string;
  isDerivedLegacy?: boolean;
}

export interface ExpiryAlertRow {
  batchId: string;
  productId: string;
  productName: string;
  imageUrl?: string;
  barcode: string;
  sku: string;
  category: string;
  unit: string;
  batchNumber: string;
  availableQty: number;
  purchaseDate: string;
  expiryDate: string;
  daysRemaining: number | null;
  purchasePrice: number | null;
  totalStockValue: number | null;
  supplierId: string;
  supplierName: string;
  supplierInvoiceNo: string;
  expiryStatus: ExpiryAlertStatus;
  expiryStatusLabel: string;
  isDerivedLegacy?: boolean;
}

export interface LowStockAlertRow {
  productId: string;
  productName: string;
  imageUrl?: string;
  barcode: string;
  sku: string;
  category: string;
  unit: string;
  currentStock: number;
  minStockLevel: number | null;
  warningLevel: number | null;
  shortageQty: number;
  purchasePrice: number | null;
  salePrice: number;
  totalStockValue: number | null;
  supplierId: string;
  supplierName: string;
  lastPurchaseDate: string;
  stockStatus: StockAlertStatus;
  stockStatusLabel: string;
}

export interface CombinedInventoryAlertRow {
  rowKey: string;
  productId: string;
  batchId?: string;
  productName: string;
  imageUrl?: string;
  barcode: string;
  sku: string;
  category: string;
  unit: string;
  batchNumber: string;
  currentStock: number;
  batchQty: number | null;
  minStockLevel: number | null;
  warningLevel: number | null;
  shortageQty: number;
  purchaseDate: string;
  expiryDate: string;
  daysRemaining: number | null;
  purchasePrice: number | null;
  salePrice: number;
  totalStockValue: number | null;
  supplierId: string;
  supplierName: string;
  supplierInvoiceNo: string;
  expiryStatus: ExpiryAlertStatus;
  expiryStatusLabel: string;
  stockStatus: StockAlertStatus;
  stockStatusLabel: string;
  hasExpiryAlert: boolean;
  hasStockAlert: boolean;
  hasDualAlert: boolean;
  alertBadges: string[];
}

export interface InventoryAlertSummaryTotals {
  asOfDate: string;
  settings: InventoryAlertSettings;
  expiredBatchesCount: number;
  urgentBatchesCount: number;
  expiringSoonBatchesCount: number;
  totalExpiringSoonWithUrgentCount: number;
  missingExpiryBatchesCount: number;
  outOfStockCount: number;
  lowStockOnlyCount: number;
  runningLowCount: number;
  totalLowAndRunningLowCount: number;
  unconfiguredMinStockCount: number;
  dualAlertProductsCount: number;
  totalInventoryAlerts: number;
  expiredUnitsTotal: number;
  expiringSoonUnitsTotal: number;
  expiredStockValue: number | null;
  expiringSoonStockValue: number | null;
  lowStockShortageUnitsTotal: number;
}

// ============================================================================
// DETAILS DAILY HISAB REGISTER (SEPARATE FULL-SCREEN ACCOUNTING PAGE)
// ============================================================================

export type DetailsAccountKind = 'easypaisa' | 'bank' | 'custom';

export interface DetailsAccountDefinition {
  id: string;
  name: string;
  kind: DetailsAccountKind;
  initialOpeningBalance: number;
  createdAt: string;
}

export interface DetailsAccountTxRow {
  id: string;
  accountId: string;
  details: string;
  received: number;
  paid: number;
  notes?: string;
  createdBy?: string;
  createdAt: string;
}

export interface DetailsTransferRow {
  id: string;
  fromAccountId: 'cash' | string;
  toAccountId: 'cash' | string;
  amount: number;
  details: string;
  createdBy?: string;
  createdAt: string;
  source?: 'bank_received' | 'easypaisa_received' | 'transfer';
}

export interface DetailsPaymentSplit {
  cashAmount?: number;
  creditAmount?: number;
  accountSplits?: Record<string, number>;
}

export interface DetailsPurchaseRow {
  id: string;
  supplierName: string;
  amount: number;
  paymentMethod: 'cash' | 'credit' | 'split' | string;
  split?: DetailsPaymentSplit;
  notes?: string;
  createdBy?: string;
  createdAt: string;
}

export interface DetailsQarzRow {
  id: string;
  customerId?: string;
  customerName: string;
  details?: string;
  amount: number;
  createdBy?: string;
  createdAt: string;
}

export interface DetailsKarazReceiveRow {
  id: string;
  customerId?: string;
  customerName: string;
  amount: number;
  receiveToAccountId: 'cash' | string;
  details?: string;
  createdBy?: string;
  createdAt: string;
}

export interface DetailsExpenseRow {
  id: string;
  name: string;
  amount: number;
  paidFromAccountId: 'cash' | string;
  notes?: string;
  createdBy?: string;
  createdAt: string;
}

export interface DetailsKitchenRow {
  id: string;
  details: string;
  amount: number;
  createdBy?: string;
  createdAt: string;
}

export interface DetailsExtraRow {
  id: string;
  details: string;
  amount?: number;
  createdBy?: string;
  createdAt: string;
}

export interface DetailsOpeningCashAuditEntry {
  id: string;
  timestamp: string;
  dateIso: string;
  previousAmount: number;
  newAmount: number;
  actorEmail: string;
  actorRole: string;
  reason?: string;
  sourcePage: 'daily_hisab' | 'details_daily_hisab';
}

export interface DetailsDailyHisabDayAuditEntry {
  id: string;
  timestamp: string;
  dateIso: string;
  action: 'saved' | 'edited';
  actorEmail: string;
  actorRole: string;
  summary?: string;
}

export interface DetailsDailyHisabSavedSnapshot {
  openingCash: number;
  todaySale: number;
  creditReceive: number;
  bankRecovery: number;
  easypaisaReceived: number;
  totalCash: number;
  cashPurchase: number;
  purchaseTotal: number;
  creditTodayTotal: number;
  easypaisaPaid: number;
  bankPaid: number;
  cashExpenses: number;
  expensesTotal: number;
  kitchen: number;
  reCash: number;
  pCash?: number;
  hasPCashEntered?: boolean;
  extra: number;
  totalTransactions: number;
  totalReceived: number;
  totalPaid: number;
}

export interface DetailsDailyHisabDayRecord {
  dateIso: string;
  openingCash?: number;
  isOpeningCashManual?: boolean;
  openingCashAuditLogs?: DetailsOpeningCashAuditEntry[];
  todaySaleOverride?: number;
  isTodaySaleManual?: boolean;
  easypaisaOverride?: number;
  isEasypaisaManual?: boolean;
  bankOverride?: number;
  isBankManual?: boolean;
  kitchen?: number;
  kitchenItems?: DetailsKitchenRow[];
  pCash?: number;
  extra?: number;
  extraNotes?: string;
  extraItems?: DetailsExtraRow[];
  notes?: string;
  manualPurchases: DetailsPurchaseRow[];
  purchaseSplitOverrides?: Record<string, DetailsPaymentSplit>;
  manualQarz: DetailsQarzRow[];
  manualKarazReceive: DetailsKarazReceiveRow[];
  ledgerRecoveryAccountOverrides?: Record<string, 'cash' | string>;
  manualExpenses: DetailsExpenseRow[];
  expenseAccountOverrides?: Record<string, 'cash' | string>;
  accountTransactions: DetailsAccountTxRow[];
  accountOpeningOverrides?: Record<string, number>;
  transfers: DetailsTransferRow[];
  legacyBankReceivedMigrated?: boolean;
  legacyEasypaisaReceivedMigrated?: boolean;
  isSaved?: boolean;
  isLocked?: boolean;
  savedAt?: string;
  savedBy?: string;
  lastEditedAt?: string;
  lastEditedBy?: string;
  savedSnapshot?: DetailsDailyHisabSavedSnapshot;
  dayAuditLogs?: DetailsDailyHisabDayAuditEntry[];
  updatedAt?: string;
}

export interface DetailsDailyHisabStore {
  version: number;
  accounts: DetailsAccountDefinition[];
  days: Record<string, DetailsDailyHisabDayRecord>;
  openingCashAuditLogs?: DetailsOpeningCashAuditEntry[];
  dayAuditLogs?: DetailsDailyHisabDayAuditEntry[];
  updatedAt?: string;
}



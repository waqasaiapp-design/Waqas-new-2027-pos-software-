import {
  BillBorderStyle,
  BillDocumentTitles,
  BillFontScale,
  BillHighlightTheme,
  BillLanguageMode,
  BillLogoPosition,
  BillShopNameStyle,
  BillSpacingSize,
  BillTableColumnConfig,
  BillTableColumnKey,
  BillTextAlignment,
  BillTotalRowConfig,
  BillTotalRowKey,
  DEFAULT_BILL_DOCUMENT_TITLES,
  DEFAULT_BILL_TABLE_COLUMNS,
  DEFAULT_BILL_TOTAL_ROWS,
  DEFAULT_RECEIPT_SETTINGS,
  ReceiptPaperSize,
  ReceiptSettings,
} from '../types/pos.ts';

const LEGACY_UNSPLASH_OWNER_SUBSTR = 'images.unsplash.com/photo-1507003211169';

const HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
const SAFE_DATA_IMAGE_RE = /^data:image\/(?:png|jpeg|jpg|webp|gif|svg\+xml);base64,[A-Za-z0-9+/=]+$/i;

function clampStr(val: unknown, maxLen: number, fallback = ''): string {
  if (typeof val !== 'string') return fallback;
  return val.slice(0, maxLen);
}

function sanitizeHexColor(val: unknown, fallback: string): string {
  if (typeof val !== 'string') return fallback;
  const trimmed = val.trim();
  return HEX_COLOR_RE.test(trimmed) ? trimmed.toLowerCase() : fallback;
}

function sanitizeLogoUrl(val: unknown): string {
  if (typeof val !== 'string') return '';
  const trimmed = val.trim();
  if (!trimmed || trimmed.includes(LEGACY_UNSPLASH_OWNER_SUBSTR)) return '';
  if (trimmed.length > 420000) return '';
  if (SAFE_DATA_IMAGE_RE.test(trimmed)) return trimmed;
  if (trimmed.startsWith('https://') || (trimmed.startsWith('/') && !trimmed.startsWith('//'))) {
    return trimmed.slice(0, 1024);
  }
  return '';
}

function oneOf<T extends string>(val: unknown, allowed: readonly T[], fallback: T): T {
  return typeof val === 'string' && (allowed as readonly string[]).includes(val) ? (val as T) : fallback;
}

export function normalizeBillTableColumns(rawCols: unknown): BillTableColumnConfig[] {
  const defaultMap = new Map<BillTableColumnKey, BillTableColumnConfig>(
    DEFAULT_BILL_TABLE_COLUMNS.map((c) => [c.key, c])
  );
  const seen = new Set<BillTableColumnKey>();
  const result: BillTableColumnConfig[] = [];

  if (Array.isArray(rawCols)) {
    for (const entry of rawCols) {
      if (!entry || typeof entry !== 'object') continue;
      const key = (entry as any).key as BillTableColumnKey;
      const def = defaultMap.get(key);
      if (!def || seen.has(key)) continue;
      seen.add(key);
      const rawWidth = Number((entry as any).widthPct);
      result.push({
        key,
        label: clampStr((entry as any).label, 48, def.label).trim() || def.label,
        urduLabel: clampStr((entry as any).urduLabel, 48, def.urduLabel || '').trim() || def.urduLabel,
        visible: typeof (entry as any).visible === 'boolean' ? (entry as any).visible : def.visible,
        widthPct: Number.isFinite(rawWidth) && rawWidth >= 5 && rawWidth <= 70 ? Math.round(rawWidth) : def.widthPct,
      });
    }
  }

  for (const def of DEFAULT_BILL_TABLE_COLUMNS) {
    if (!seen.has(def.key)) {
      result.push({ ...def });
    }
  }
  return result;
}

export function normalizeBillTotalRows(rawRows: unknown): BillTotalRowConfig[] {
  const defaultMap = new Map<BillTotalRowKey, BillTotalRowConfig>(
    DEFAULT_BILL_TOTAL_ROWS.map((r) => [r.key, r])
  );
  const seen = new Set<BillTotalRowKey>();
  const result: BillTotalRowConfig[] = [];

  if (Array.isArray(rawRows)) {
    for (const entry of rawRows) {
      if (!entry || typeof entry !== 'object') continue;
      const key = (entry as any).key as BillTotalRowKey;
      const def = defaultMap.get(key);
      if (!def || seen.has(key)) continue;
      seen.add(key);
      result.push({
        key,
        label: clampStr((entry as any).label, 64, def.label).trim() || def.label,
        urduLabel: clampStr((entry as any).urduLabel, 64, def.urduLabel || '').trim() || def.urduLabel,
        visible: typeof (entry as any).visible === 'boolean' ? (entry as any).visible : def.visible,
        emphasize: typeof (entry as any).emphasize === 'boolean' ? (entry as any).emphasize : def.emphasize,
      });
    }
  }

  for (const def of DEFAULT_BILL_TOTAL_ROWS) {
    if (!seen.has(def.key)) {
      result.push({ ...def });
    }
  }
  return result;
}

export function sanitizeBillPrintSettings(input?: Partial<ReceiptSettings> | Record<string, any> | null): ReceiptSettings {
  const src: Record<string, any> = input && typeof input === 'object' ? { ...input } : {};

  // Strip any attempted Software Owner injection keys
  delete src.softwareOwner;
  delete src.softwareOwnerProfile;
  delete src.softwareOwnerName;
  delete src.softwareName;
  delete src.isSoftwareOwnerLocked;

  const isLegacyEmeraldCombo =
    String(src.headerBgColor || '').toLowerCase() === '#065f46' ||
    String(src.primaryColor || '').toLowerCase() === '#047857';

  const paperSize = oneOf<ReceiptPaperSize>(src.paperSize, ['58mm', '80mm', 'a4'], DEFAULT_RECEIPT_SETTINGS.paperSize);
  const billLanguage = oneOf<BillLanguageMode>(src.billLanguage, ['urdu', 'english', 'mixed'], 'mixed');
  const highlightTheme = oneOf<BillHighlightTheme>(src.highlightTheme, ['gold', 'black'], 'gold');

  const rawDocTitles = src.documentTitles && typeof src.documentTitles === 'object' ? src.documentTitles : {};
  const saleTitle =
    clampStr(rawDocTitles.sale, 160).trim() ||
    clampStr(src.receiptTitle, 160).trim() ||
    DEFAULT_BILL_DOCUMENT_TITLES.sale;

  const documentTitles: BillDocumentTitles = {
    sale: saleTitle,
    purchase: clampStr(rawDocTitles.purchase, 160).trim() || DEFAULT_BILL_DOCUMENT_TITLES.purchase,
    saleReturn: clampStr(rawDocTitles.saleReturn, 160).trim() || DEFAULT_BILL_DOCUMENT_TITLES.saleReturn,
    purchaseReturn: clampStr(rawDocTitles.purchaseReturn, 160).trim() || DEFAULT_BILL_DOCUMENT_TITLES.purchaseReturn,
    customerReceipt: clampStr(rawDocTitles.customerReceipt, 160).trim() || DEFAULT_BILL_DOCUMENT_TITLES.customerReceipt,
  };

  const logoSize = oneOf<'small' | 'medium' | 'large'>(src.logoSize, ['small', 'medium', 'large'], 'medium');
  const rawLogoPx = Number(src.logoWidthPx);
  const defaultPxForSize = logoSize === 'small' ? 64 : logoSize === 'large' ? 140 : 96;
  const logoWidthPx =
    Number.isFinite(rawLogoPx) && rawLogoPx >= 40 && rawLogoPx <= 240 ? Math.round(rawLogoPx) : defaultPxForSize;

  const rawHeaderBg = isLegacyEmeraldCombo
    ? '#ffffff'
    : sanitizeHexColor(src.headerBgColor, DEFAULT_RECEIPT_SETTINGS.headerBgColor);
  const rawPrimary = isLegacyEmeraldCombo
    ? '#000000'
    : sanitizeHexColor(src.primaryColor, DEFAULT_RECEIPT_SETTINGS.primaryColor);
  const rawAccent = sanitizeHexColor(
    src.accentColor,
    highlightTheme === 'black' ? '#000000' : DEFAULT_RECEIPT_SETTINGS.accentColor
  );

  const sanitizedLogoUrl = sanitizeLogoUrl(src.logoUrl);

  return {
    ...DEFAULT_RECEIPT_SETTINGS,
    storeName: clampStr(src.storeName, 120, DEFAULT_RECEIPT_SETTINGS.storeName),
    storeUrduName: clampStr(src.storeUrduName, 120, DEFAULT_RECEIPT_SETTINGS.storeUrduName || ''),
    ownerName: clampStr(src.ownerName, 120, ''),
    ownerPhotoUrl: '',
    ownerPhotoShape: 'rounded',
    ownerPhotoSize: 'medium',
    ownerPhotoPosition: 'top_above_name',
    showOwnerPhoto: false,

    logoUrl: sanitizedLogoUrl,
    showLogo: typeof src.showLogo === 'boolean' ? src.showLogo && Boolean(sanitizedLogoUrl) : Boolean(sanitizedLogoUrl),
    logoSize,
    logoWidthPx,
    logoPosition: oneOf<BillLogoPosition>(src.logoPosition, ['top_center', 'top_left', 'top_right', 'below_name'], 'top_center'),
    tagline: clampStr(src.tagline, 160, DEFAULT_RECEIPT_SETTINGS.tagline),
    phone: clampStr(src.phone, 60, ''),
    whatsappNumber: clampStr(src.whatsappNumber, 60, ''),
    address: clampStr(src.address, 260, ''),
    email: clampStr(src.email, 120, ''),
    website: clampStr(src.website, 160, ''),
    ntnNumber: clampStr(src.ntnNumber, 80, ''),
    additionalBusinessInfo: clampStr(src.additionalBusinessInfo, 260, ''),

    showShopName: typeof src.showShopName === 'boolean' ? src.showShopName : true,
    shopNameFontSize: oneOf<BillFontScale>(src.shopNameFontSize, ['small', 'medium', 'large', 'xlarge'], 'large'),
    shopNameFontStyle: oneOf<BillShopNameStyle>(src.shopNameFontStyle, ['bold', 'normal', 'uppercase', 'serif', 'mono'], 'bold'),
    shopNameColor: isLegacyEmeraldCombo ? '#000000' : sanitizeHexColor(src.shopNameColor || src.primaryColor, '#000000'),
    showOwnerNameOnBill: typeof src.showOwnerNameOnBill === 'boolean' ? src.showOwnerNameOnBill : true,
    showAddressOnBill: typeof src.showAddressOnBill === 'boolean' ? src.showAddressOnBill : true,
    showPhoneOnBill: typeof src.showPhoneOnBill === 'boolean' ? src.showPhoneOnBill : true,
    showWhatsappOnBill: typeof src.showWhatsappOnBill === 'boolean' ? src.showWhatsappOnBill : true,
    showEmailOnBill: typeof src.showEmailOnBill === 'boolean' ? src.showEmailOnBill : true,
    showNtnOnBill: typeof src.showNtnOnBill === 'boolean' ? src.showNtnOnBill : true,
    showTaglineOnBill: typeof src.showTaglineOnBill === 'boolean' ? src.showTaglineOnBill : true,
    showAdditionalInfoOnBill: typeof src.showAdditionalInfoOnBill === 'boolean' ? src.showAdditionalInfoOnBill : true,
    headerSpacing: oneOf<BillSpacingSize>(src.headerSpacing, ['compact', 'normal', 'spacious'], 'normal'),
    headerBorder: oneOf<BillBorderStyle>(src.headerBorder, ['none', 'solid', 'dashed', 'double', 'gold'], 'solid'),
    highlightTheme,

    receiptTitle: saleTitle,
    documentTitles,
    titleFontSize: oneOf<'small' | 'medium' | 'large'>(src.titleFontSize, ['small', 'medium', 'large'], 'medium'),
    titleBold: typeof src.titleBold === 'boolean' ? src.titleBold : true,
    titleAlignment: oneOf<BillTextAlignment>(src.titleAlignment, ['left', 'center', 'right'], 'center'),
    titleColor: isLegacyEmeraldCombo ? '#000000' : sanitizeHexColor(src.titleColor, '#000000'),

    welcomeMessage: clampStr(src.welcomeMessage, 160, DEFAULT_RECEIPT_SETTINGS.welcomeMessage),
    thankYouMessage: clampStr(src.thankYouMessage, 240, DEFAULT_RECEIPT_SETTINGS.thankYouMessage),
    thankYouUrduMessage: clampStr(src.thankYouUrduMessage, 240, DEFAULT_RECEIPT_SETTINGS.thankYouUrduMessage || ''),
    footerEnglishMessage: clampStr(src.footerEnglishMessage, 240, DEFAULT_RECEIPT_SETTINGS.footerEnglishMessage || ''),
    footerPromo: clampStr(src.footerPromo, 260, DEFAULT_RECEIPT_SETTINGS.footerPromo),
    softwareCredit: DEFAULT_RECEIPT_SETTINGS.softwareCredit,

    showShopContactInFooter: typeof src.showShopContactInFooter === 'boolean' ? src.showShopContactInFooter : true,
    footerAlignment: oneOf<BillTextAlignment>(src.footerAlignment, ['left', 'center', 'right'], 'center'),
    footerFontSize: oneOf<'small' | 'medium' | 'large'>(src.footerFontSize, ['small', 'medium', 'large'], 'medium'),
    footerSpacing: oneOf<BillSpacingSize>(src.footerSpacing, ['compact', 'normal', 'spacious'], 'normal'),
    footerBorder: oneOf<BillBorderStyle>(src.footerBorder, ['none', 'solid', 'dashed', 'double', 'gold'], 'gold'),

    paperSize,
    billLanguage,
    primaryColor: rawPrimary,
    accentColor: rawAccent,
    headerBgColor: rawHeaderBg,
    fontSize: oneOf<'small' | 'medium' | 'large'>(src.fontSize, ['small', 'medium', 'large'], 'medium'),
    fontFamily: oneOf<'sans' | 'mono' | 'serif'>(src.fontFamily, ['sans', 'mono', 'serif'], 'sans'),
    headerAlignment: oneOf<BillTextAlignment>(src.headerAlignment, ['left', 'center', 'right'], 'center'),
    borderStyle: oneOf<'dashed' | 'solid' | 'double' | 'gradient'>(src.borderStyle, ['dashed', 'solid', 'double', 'gradient'], 'solid'),

    tableColumns: normalizeBillTableColumns(src.tableColumns),
    tableFontSize: oneOf<'small' | 'medium' | 'large'>(src.tableFontSize, ['small', 'medium', 'large'], 'medium'),
    totalRows: normalizeBillTotalRows(src.totalRows),

    showBarcode: typeof src.showBarcode === 'boolean' ? src.showBarcode : true,
    showQrCode: typeof src.showQrCode === 'boolean' ? src.showQrCode : false,
    showCashierName: typeof src.showCashierName === 'boolean' ? src.showCashierName : true,
    showCustomerDetails: typeof src.showCustomerDetails === 'boolean' ? src.showCustomerDetails : true,
    showItemizedDiscount: typeof src.showItemizedDiscount === 'boolean' ? src.showItemizedDiscount : true,
    showTax: typeof src.showTax === 'boolean' ? src.showTax : false,
    showPaymentMethod: typeof src.showPaymentMethod === 'boolean' ? src.showPaymentMethod : true,
    showChangeDue: typeof src.showChangeDue === 'boolean' ? src.showChangeDue : true,
    showFooterNotes: typeof src.showFooterNotes === 'boolean' ? src.showFooterNotes : true,
  };
}

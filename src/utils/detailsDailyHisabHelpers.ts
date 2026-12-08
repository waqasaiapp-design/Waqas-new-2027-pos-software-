import {
  Customer,
  CustomerLedgerEntry,
  DailyHisabRow,
  DetailsAccountDefinition,
  DetailsAccountTxRow,
  DetailsDailyHisabDayAuditEntry,
  DetailsDailyHisabDayRecord,
  DetailsDailyHisabSavedSnapshot,
  DetailsDailyHisabStore,
  DetailsExpenseRow,
  DetailsExtraRow,
  DetailsKarazReceiveRow,
  DetailsKitchenRow,
  DetailsOpeningCashAuditEntry,
  DetailsPaymentSplit,
  DetailsPurchaseRow,
  DetailsQarzRow,
  DetailsTransferRow,
  ExpenseEntry,
  PurchaseTransaction,
  SaleTransaction,
} from '../types/pos';
import { getLocalTodayIso } from '../components/AppDatePicker';

export const DEFAULT_DETAILS_ACCOUNTS: DetailsAccountDefinition[] = [
  {
    id: 'easypaisa',
    name: 'Mobile Wallet',
    kind: 'easypaisa',
    initialOpeningBalance: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'bank',
    name: 'Bank',
    kind: 'bank',
    initialOpeningBalance: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
];

export function roundMoney2(n: number): number {
  const num = Number(n);
  if (!Number.isFinite(num)) return 0;
  return Math.round((num + Number.EPSILON) * 100) / 100;
}

export function toLocalIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function parseAnyDateToIso(raw?: string): string {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return trimmed;
  }
  if (/^\d{4}-\d{2}-\d{2}[T\s]/.test(trimmed)) {
    const parsedIso = new Date(trimmed);
    if (!isNaN(parsedIso.getTime())) {
      return toLocalIsoDate(parsedIso);
    }
    return trimmed.slice(0, 10);
  }
  const slashMatch = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (slashMatch) {
    const dd = slashMatch[1].padStart(2, '0');
    const mm = slashMatch[2].padStart(2, '0');
    const yyyy = slashMatch[3];
    return `${yyyy}-${mm}-${dd}`;
  }
  const monMatch = trimmed.match(/^(\d{1,2})\s+([A-Za-z]{3,9})\s+(\d{4})/);
  if (monMatch) {
    const dayNum = parseInt(monMatch[1], 10);
    const monStr = monMatch[2].toLowerCase().slice(0, 3);
    const yrNum = parseInt(monMatch[3], 10);
    const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
    const mIdx = months.indexOf(monStr);
    if (mIdx >= 0 && Number.isFinite(dayNum) && Number.isFinite(yrNum)) {
      return `${yrNum}-${String(mIdx + 1).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
    }
  }
  const parsed = new Date(trimmed);
  if (!isNaN(parsed.getTime())) {
    return toLocalIsoDate(parsed);
  }
  return '';
}

export function getDayNameFromIso(isoDate: string): string {
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some((x) => !Number.isFinite(x))) return '';
  const d = new Date(parts[0], parts[1] - 1, parts[2]);
  return d.toLocaleDateString('en-US', { weekday: 'long' });
}

export function formatReadableDateFromIso(isoDate: string): string {
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some((x) => !Number.isFinite(x))) return isoDate;
  const d = new Date(parts[0], parts[1] - 1, parts[2]);
  return d.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function formatLocalTimeFromIso(rawIso?: string): string {
  if (!rawIso || typeof rawIso !== 'string') return '-';
  const d = new Date(rawIso);
  if (isNaN(d.getTime())) return '-';
  return d.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

function formatEntryTimeLabel(timeRaw?: string, createdAt?: string): string {
  const t = String(timeRaw || '').trim();
  if (t) {
    if (/\b(am|pm)\b/i.test(t)) return t;
    const m = t.match(/^(\d{1,2}):(\d{2})/);
    if (m) {
      const h = Number(m[1]);
      if (Number.isFinite(h)) {
        const ampm = h >= 12 ? 'PM' : 'AM';
        const h12 = h % 12 === 0 ? 12 : h % 12;
        return `${String(h12).padStart(2, '0')}:${m[2]} ${ampm}`;
      }
    }
    return t;
  }
  return formatLocalTimeFromIso(createdAt);
}

export function shiftIsoDate(isoDate: string, deltaDays: number): string {
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some((x) => !Number.isFinite(x))) return getLocalTodayIso();
  const d = new Date(parts[0], parts[1] - 1, parts[2]);
  d.setDate(d.getDate() + deltaDays);
  return toLocalIsoDate(d);
}

export function createEmptyDayRecord(dateIso: string): DetailsDailyHisabDayRecord {
  return {
    dateIso,
    manualPurchases: [],
    purchaseSplitOverrides: {},
    manualQarz: [],
    manualKarazReceive: [],
    ledgerRecoveryAccountOverrides: {},
    manualExpenses: [],
    expenseAccountOverrides: {},
    accountTransactions: [],
    accountOpeningOverrides: {},
    transfers: [],
    kitchenItems: [],
    extraItems: [],
    openingCashAuditLogs: [],
  };
}

export function createDefaultDetailsDailyHisabStore(): DetailsDailyHisabStore {
  return {
    version: 1,
    accounts: DEFAULT_DETAILS_ACCOUNTS.map((a) => ({ ...a })),
    days: {},
  };
}

export function normalizeDetailsDailyHisabStore(raw: any): DetailsDailyHisabStore {
  if (!raw || typeof raw !== 'object') {
    return createDefaultDetailsDailyHisabStore();
  }

  const incomingAccounts: DetailsAccountDefinition[] = Array.isArray(raw.accounts) ? raw.accounts : [];
  const accountMap = new Map<string, DetailsAccountDefinition>();
  for (const def of DEFAULT_DETAILS_ACCOUNTS) {
    accountMap.set(def.id, { ...def });
  }
  for (const acc of incomingAccounts) {
    if (!acc || typeof acc !== 'object' || !acc.id) continue;
    const id = String(acc.id).trim();
    if (!id) continue;
    const base = accountMap.get(id);
    accountMap.set(id, {
      id,
      name: String(acc.name || base?.name || id).trim() || id,
      kind:
        id === 'easypaisa'
          ? 'easypaisa'
          : id === 'bank'
          ? 'bank'
          : acc.kind === 'easypaisa' || acc.kind === 'bank'
          ? acc.kind
          : 'custom',
      initialOpeningBalance: Number(acc.initialOpeningBalance) || 0,
      createdAt: String(acc.createdAt || base?.createdAt || new Date().toISOString()),
    });
  }

  const normalizedDays: Record<string, DetailsDailyHisabDayRecord> = {};
  if (raw.days && typeof raw.days === 'object') {
    for (const [key, dayRaw] of Object.entries(raw.days)) {
      if (!dayRaw || typeof dayRaw !== 'object') continue;
      const d = dayRaw as Partial<DetailsDailyHisabDayRecord>;
      const dateIso = parseAnyDateToIso(String(d.dateIso || key)) || key;
      normalizedDays[dateIso] = {
        ...createEmptyDayRecord(dateIso),
        ...d,
        dateIso,
        pCash: d.pCash === undefined || d.pCash === null ? undefined : Number(d.pCash),
        manualPurchases: Array.isArray(d.manualPurchases) ? d.manualPurchases : [],
        purchaseSplitOverrides:
          d.purchaseSplitOverrides && typeof d.purchaseSplitOverrides === 'object'
            ? d.purchaseSplitOverrides
            : {},
        manualQarz: Array.isArray(d.manualQarz) ? d.manualQarz : [],
        manualKarazReceive: Array.isArray(d.manualKarazReceive) ? d.manualKarazReceive : [],
        ledgerRecoveryAccountOverrides:
          d.ledgerRecoveryAccountOverrides && typeof d.ledgerRecoveryAccountOverrides === 'object'
            ? d.ledgerRecoveryAccountOverrides
            : {},
        manualExpenses: Array.isArray(d.manualExpenses) ? d.manualExpenses : [],
        expenseAccountOverrides:
          d.expenseAccountOverrides && typeof d.expenseAccountOverrides === 'object'
            ? d.expenseAccountOverrides
            : {},
        accountTransactions: Array.isArray(d.accountTransactions) ? d.accountTransactions : [],
        accountOpeningOverrides:
          d.accountOpeningOverrides && typeof d.accountOpeningOverrides === 'object'
            ? d.accountOpeningOverrides
            : {},
        transfers: Array.isArray(d.transfers) ? d.transfers : [],
        kitchenItems: Array.isArray(d.kitchenItems) ? d.kitchenItems : [],
        extraItems: Array.isArray(d.extraItems) ? d.extraItems : [],
        openingCashAuditLogs: Array.isArray(d.openingCashAuditLogs) ? d.openingCashAuditLogs : [],
        isSaved: Boolean(d.isSaved || d.isLocked),
        isLocked: Boolean(d.isLocked),
        savedAt: typeof d.savedAt === 'string' ? d.savedAt : undefined,
        savedBy: typeof d.savedBy === 'string' ? d.savedBy : undefined,
        lastEditedAt: typeof d.lastEditedAt === 'string' ? d.lastEditedAt : undefined,
        lastEditedBy: typeof d.lastEditedBy === 'string' ? d.lastEditedBy : undefined,
        savedSnapshot:
          d.savedSnapshot && typeof d.savedSnapshot === 'object'
            ? (d.savedSnapshot as DetailsDailyHisabSavedSnapshot)
            : undefined,
        dayAuditLogs: Array.isArray(d.dayAuditLogs) ? d.dayAuditLogs : [],
      };
    }
  }

  return {
    version: Number(raw.version) || 1,
    accounts: Array.from(accountMap.values()),
    days: normalizedDays,
    openingCashAuditLogs: Array.isArray(raw.openingCashAuditLogs) ? raw.openingCashAuditLogs : [],
    dayAuditLogs: Array.isArray(raw.dayAuditLogs) ? raw.dayAuditLogs : [],
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : undefined,
  };
}

export function getDayRecord(
  store: DetailsDailyHisabStore,
  dateIso: string
): DetailsDailyHisabDayRecord {
  return store.days[dateIso] || createEmptyDayRecord(dateIso);
}

export function deduplicateCompletedSales(transactions: SaleTransaction[]): SaleTransaction[] {
  const seen = new Set<string>();
  const out: SaleTransaction[] = [];
  for (const tx of transactions || []) {
    if (!tx) continue;
    const mode = String(tx.mode || 'sale').toLowerCase();
    if (mode !== 'sale') continue;
    const status = String(tx.status || 'completed').toLowerCase();
    if (status !== 'completed') continue;
    const key = String(tx.invoiceNumber || '').trim();
    if (key) {
      if (seen.has(key)) continue;
      seen.add(key);
    }
    out.push(tx);
  }
  return out;
}

export function getSaleCashAndCreditSplit(
  tx: SaleTransaction,
  ledgerCreditByInvoice?: Map<string, number>
): {
  grandTotal: number;
  cashPart: number;
  digitalPart: number;
  creditPart: number;
} {
  const grandTotal = Math.max(0, Number(tx.grandTotal) || 0);
  const pm = String(tx.paymentMethod || 'cash').trim().toLowerCase();
  if (pm === 'credit' || pm === 'credit / pay later' || pm === 'udhaar') {
    const invKey = String(tx.invoiceNumber || '').trim().toLowerCase();
    const ledgerCredit = invKey && ledgerCreditByInvoice ? ledgerCreditByInvoice.get(invKey) : undefined;
    if (ledgerCredit !== undefined && ledgerCredit > 0) {
      const creditPart = Math.min(grandTotal, roundMoney2(ledgerCredit));
      const cashPart = Math.max(0, roundMoney2(grandTotal - creditPart));
      return {
        grandTotal,
        cashPart,
        digitalPart: 0,
        creditPart,
      };
    }

    const rawTendered = Number(tx.cashTendered);
    // Guard against POS legacy fallback where cashTendered was saved as grandTotal when cashier left cash input blank on a Credit sale
    const upfront =
      Number.isFinite(rawTendered) && rawTendered > 0 && rawTendered < grandTotal
        ? rawTendered
        : 0;
    const creditPart = Math.max(0, roundMoney2(grandTotal - upfront));
    return {
      grandTotal,
      cashPart: roundMoney2(upfront),
      digitalPart: 0,
      creditPart,
    };
  }
  if (
    pm === 'card' ||
    pm === 'digital' ||
    pm === 'easypaisa' ||
    pm === 'bank' ||
    pm.includes('easy') ||
    pm.includes('bank')
  ) {
    return {
      grandTotal,
      cashPart: 0,
      digitalPart: roundMoney2(grandTotal),
      creditPart: 0,
    };
  }
  return {
    grandTotal,
    cashPart: roundMoney2(grandTotal),
    digitalPart: 0,
    creditPart: 0,
  };
}

export function mapPaymentMethodToAccountId(
  rawMethod: string | undefined,
  accounts: DetailsAccountDefinition[]
): 'cash' | 'credit' | string {
  const m = String(rawMethod || 'cash').trim().toLowerCase();
  if (!m || m === 'cash') return 'cash';
  if (m === 'credit' || m === 'credit / pay later' || m === 'udhaar') return 'credit';
  const found = accounts.find(
    (a) => a.id.toLowerCase() === m || a.name.trim().toLowerCase() === m
  );
  if (found) return found.id;
  if (m === 'easypaisa' || m === 'wallet' || m.includes('easy') || m.includes('wallet') || m.includes('jazz')) return 'easypaisa';
  if (m === 'bank' || m === 'card' || m.includes('bank') || m.includes('card')) return 'bank';
  return 'cash';
}

export function resolvePosDigitalAccountId(
  tx: SaleTransaction,
  accounts: DetailsAccountDefinition[]
): 'easypaisa' | 'bank' | string {
  const pmRaw = String(tx.paymentMethod || '').trim().toLowerCase();
  const cardBankRaw = String(tx.cardBank || '').trim();
  if (cardBankRaw) {
    const mappedCardBank = mapPaymentMethodToAccountId(cardBankRaw, accounts);
    if (mappedCardBank !== 'cash' && mappedCardBank !== 'credit') {
      return mappedCardBank;
    }
    const cbLower = cardBankRaw.toLowerCase();
    if (cbLower.includes('bank') || cbLower.includes('pos') || cbLower.includes('card')) {
      return 'bank';
    }
    if (
      cbLower.includes('jazz') ||
      cbLower.includes('easy') ||
      cbLower.includes('wallet') ||
      cbLower.includes('sadapay') ||
      cbLower.includes('nayapay') ||
      cbLower.includes('raast')
    ) {
      return 'easypaisa';
    }
  }
  if (pmRaw === 'card' || pmRaw === 'bank' || pmRaw.includes('bank')) return 'bank';
  if (
    pmRaw === 'digital' ||
    pmRaw === 'easypaisa' ||
    pmRaw === 'wallet' ||
    pmRaw.includes('easy') ||
    pmRaw.includes('wallet')
  ) {
    return 'easypaisa';
  }
  return 'bank';
}

export function resolveNormalizedPaymentSplit(params: {
  totalAmount: number;
  paymentMethod?: string;
  explicitPaidAmount?: number;
  explicitRemaining?: number;
  split?: DetailsPaymentSplit;
  accounts: DetailsAccountDefinition[];
}): {
  total: number;
  cashAmount: number;
  creditAmount: number;
  accountSplits: Record<string, number>;
  accountPaidTotal: number;
} {
  const total = Math.max(0, Number(params.totalAmount) || 0);
  if (params.split) {
    const cashAmount = Math.max(0, Number(params.split.cashAmount) || 0);
    const creditAmount = Math.max(0, Number(params.split.creditAmount) || 0);
    const accountSplits: Record<string, number> = {};
    let accountPaidTotal = 0;
    if (params.split.accountSplits) {
      for (const [acctId, val] of Object.entries(params.split.accountSplits)) {
        const amt = Math.max(0, Number(val) || 0);
        if (amt > 0) {
          accountSplits[acctId] = roundMoney2(amt);
          accountPaidTotal += amt;
        }
      }
    }
    return {
      total: roundMoney2(total),
      cashAmount: roundMoney2(cashAmount),
      creditAmount: roundMoney2(creditAmount),
      accountSplits,
      accountPaidTotal: roundMoney2(accountPaidTotal),
    };
  }

  const mapped = mapPaymentMethodToAccountId(params.paymentMethod, params.accounts);
  const paid =
    params.explicitPaidAmount !== undefined
      ? Math.min(total, Math.max(0, Number(params.explicitPaidAmount) || 0))
      : mapped === 'credit'
      ? 0
      : total;
  const creditAmount =
    params.explicitRemaining !== undefined
      ? Math.max(0, Number(params.explicitRemaining) || 0)
      : Math.max(0, roundMoney2(total - paid));

  if (paid <= 0) {
    return {
      total: roundMoney2(total),
      cashAmount: 0,
      creditAmount: roundMoney2(creditAmount),
      accountSplits: {},
      accountPaidTotal: 0,
    };
  }

  if (mapped === 'cash' || mapped === 'credit') {
    return {
      total: roundMoney2(total),
      cashAmount: roundMoney2(paid),
      creditAmount: roundMoney2(creditAmount),
      accountSplits: {},
      accountPaidTotal: 0,
    };
  }

  return {
    total: roundMoney2(total),
    cashAmount: 0,
    creditAmount: roundMoney2(creditAmount),
    accountSplits: { [mapped]: roundMoney2(paid) },
    accountPaidTotal: roundMoney2(paid),
  };
}

export interface ComputedSaleDetailItem {
  invoiceNumber: string;
  dateTime: string;
  customerName: string;
  description: string;
  paymentMethod: string;
  paymentLabel: string;
  cashPart: number;
  digitalPart: number;
  creditPart: number;
  amount: number;
  cashierName?: string;
}

export interface ComputedKitchenItem {
  id: string;
  source: 'item' | 'legacy_total' | 'auto_expense';
  details: string;
  amount: number;
  paidFromAccountId?: 'cash' | string;
  createdAt?: string;
  createdBy?: string;
  raw?: DetailsKitchenRow;
}

export interface ComputedExtraItem {
  id: string;
  details: string;
  amount?: number;
  createdAt?: string;
  createdBy?: string;
  raw?: DetailsExtraRow;
}

export interface ComputedPurchaseDetailItem {
  id: string;
  source: 'auto_purchase' | 'manual';
  invoiceNo?: string;
  supplierName: string;
  amount: number;
  cashAmount: number;
  creditAmount: number;
  accountSplits: Record<string, number>;
  paymentLabel: string;
  notes?: string;
  createdAt?: string;
  createdBy?: string;
  rawManual?: DetailsPurchaseRow;
}

export interface ComputedQarzItem {
  id: string;
  source: 'auto_sale' | 'auto_ledger' | 'manual';
  customerId?: string;
  customerDisplayId?: string;
  customerName: string;
  details: string;
  amount: number;
  invoiceNumber?: string;
  time?: string;
  createdAt?: string;
  createdBy?: string;
  rawManual?: DetailsQarzRow;
}

export interface ComputedKarazReceiveItem {
  id: string;
  source: 'auto_ledger' | 'manual';
  customerId?: string;
  customerDisplayId?: string;
  customerName: string;
  amount: number;
  receiveToAccountId: 'cash' | string;
  details: string;
  time?: string;
  createdAt?: string;
  createdBy?: string;
  rawManual?: DetailsKarazReceiveRow;
}

export interface ComputedExpenseDetailItem {
  id: string;
  source: 'auto_expense' | 'manual';
  name: string;
  amount: number;
  paidFromAccountId: 'cash' | string;
  notes?: string;
  createdAt?: string;
  createdBy?: string;
  rawManual?: DetailsExpenseRow;
}

export interface ComputedAccountLedgerRow {
  id: string;
  source:
    | 'manual'
    | 'auto_sale'
    | 'auto_recovery'
    | 'auto_purchase'
    | 'auto_expense'
    | 'auto_qarz'
    | 'transfer_in'
    | 'transfer_out';
  details: string;
  received: number;
  paid: number;
  balanceDelta: number;
  notes?: string;
  createdBy?: string;
  createdAt?: string;
  rawManual?: DetailsAccountTxRow;
  rawTransfer?: DetailsTransferRow;
}

export interface ComputedAccountRecoveryDetailItem {
  id: string;
  dateIso: string;
  formattedDate: string;
  accountId: string;
  accountName: string;
  description: string;
  amount: number;
  source: 'manual' | 'auto_recovery' | 'auto_sale';
  notes?: string;
}

export interface ComputedAccountCashReceivedItem {
  id: string;
  dateIso: string;
  formattedDate: string;
  formattedTime: string;
  accountId: 'bank' | 'easypaisa' | string;
  accountName: string;
  details: string;
  amount: number;
  createdAt: string;
  sourceKind: 'transfer' | 'ledger_tx';
  staffName: string;
  rawTransfer?: DetailsTransferRow;
  rawManual?: DetailsAccountTxRow;
}

export interface ComputedAccountDaySummary {
  account: DetailsAccountDefinition;
  openingBalance: number;
  isOpeningManual: boolean;
  operatingReceived: number;
  operatingPaid: number;
  transferIn: number;
  transferOut: number;
  totalReceived: number;
  totalPaid: number;
  balancePlusTotal: number;
  balanceMinusTotal: number;
  dailyNet: number;
  dailyMinusAmount: number;
  currentBalance: number;
  rows: ComputedAccountLedgerRow[];
}

export interface ComputedDailyHisabSummaryRows {
  openingCash: number;
  isOpeningCashManual: boolean;
  todaySaleAuto: number;
  todaySale: number;
  isTodaySaleManual: boolean;
  cashSale: number;
  digitalSale: number;
  creditSale: number;
  creditReceive: number; // Cash Credit Recovery (+ PLUS)
  cashCreditReceive: number;
  accountCreditReceive: number;
  bankRecovery: number; // Bank Received (Withdrawn from Bank -> Physical Cash, added to Total Cash & subtracted from Bank Ledger)
  easypaisaReceived: number; // Easypaisa Received (Withdrawn from Easypaisa -> Physical Cash, added to Total Cash & subtracted from Easypaisa Ledger)
  bankCashReceived: number;
  easypaisaCashReceived: number;
  otherTransfersIntoCash: number;
  bankAccountInflows: number; // Direct POS/Karaz deposits into Bank (updates Bank Bal only)
  easypaisaAccountInflows: number; // Direct POS/Karaz deposits into Easypaisa (updates Easypaisa Bal only)
  totalCash: number; // Opening Cash + Today Sale + Credit Recovery + Bank Received + Easypaisa Received (+ custom cash transfers)
  purchaseTotal: number;
  cashPurchase: number; // Used in Daily Hisab Purchase (- MINUS)
  accountPurchase: number;
  creditPurchase: number;
  expensesTotal: number;
  cashExpenses: number; // Used in Daily Hisab Expense (- MINUS)
  accountExpenses: number;
  easypaisaPaid: number; // Easypaisa Paid (− MINUS)
  bankPaid: number; // Bank Paid (− MINUS)
  easypaisaMinus: number; // Alias of easypaisaPaid
  easypaisaMinusAuto: number;
  isEasypaisaManual: boolean;
  easypaisaBalance: number;
  easypaisaNetToday: number;
  bankMinus: number; // Alias of bankPaid
  bankMinusAuto: number;
  isBankManual: boolean;
  bankBalance: number;
  bankNetToday: number;
  creditTodayTotal: number; // Today Credit / Udhaar (− MINUS)
  cashCreditGiven: number;
  kitchen: number; // Today Kitchen (− MINUS)
  reCash: number; // Total Cash - Purchase - Credit - Easypaisa Paid - Bank Paid - Expenses - Kitchen (= AUTOMATIC)
  pCash: number; // Manually entered Physical Cash -> carried forward as NEXT DAY Opening Cash
  hasPCashEntered: boolean;
  extra: number; // P Cash - Re Cash (= AUTOMATIC)
  transfersIntoCash: number;
  transfersOutOfCash: number;
}

export interface ComputedAllDaysCreditSummary {
  openingCustomerBalances: number;
  allTimeCreditSales: number;
  allTimeExtraLedgerCredits: number;
  allTimeManualQarz: number;
  totalCreditGivenAllDays: number;
  allTimeLedgerRecoveries: number;
  allTimeManualRecoveries: number;
  totalCreditRecoveredAllDays: number;
  previousRemainingCredit: number;
  todayQarz: number;
  todayKarazReceive: number;
  remainingAllDaysCredit: number;
}

export interface ComputedDetailsDailyHisabDayResult {
  dateIso: string;
  dayName: string;
  formattedDate: string;
  dayRecord: DetailsDailyHisabDayRecord;
  hisab: ComputedDailyHisabSummaryRows;
  salesForDate: SaleTransaction[];
  saleDetailItems: ComputedSaleDetailItem[];
  purchaseItems: ComputedPurchaseDetailItem[];
  qarzItems: ComputedQarzItem[];
  karazReceiveItems: ComputedKarazReceiveItem[];
  bankRecoveryItems: ComputedAccountRecoveryDetailItem[];
  easypaisaReceivedItems: ComputedAccountRecoveryDetailItem[];
  bankCashReceivedItems: ComputedAccountCashReceivedItem[];
  easypaisaCashReceivedItems: ComputedAccountCashReceivedItem[];
  expenseItems: ComputedExpenseDetailItem[];
  kitchenItems: ComputedKitchenItem[];
  extraItems: ComputedExtraItem[];
  accountsSummary: Record<string, ComputedAccountDaySummary>;
  accountOrder: string[];
  transfers: DetailsTransferRow[];
  allDaysCredit: ComputedAllDaysCreditSummary;
}

export function buildPaymentLabel(
  cashAmount: number,
  creditAmount: number,
  accountSplits: Record<string, number>,
  accounts: DetailsAccountDefinition[]
): string {
  const parts: string[] = [];
  if (cashAmount > 0) parts.push(`Cash: ${cashAmount.toLocaleString('en-PK')}`);
  for (const [id, amt] of Object.entries(accountSplits)) {
    if (amt > 0) {
      const name = accounts.find((a) => a.id === id)?.name || id;
      parts.push(`${name}: ${amt.toLocaleString('en-PK')}`);
    }
  }
  if (creditAmount > 0) parts.push(`Credit: ${creditAmount.toLocaleString('en-PK')}`);
  return parts.length > 0 ? parts.join(' | ') : 'Cash';
}

export function computeDetailsDailyHisabForDate(params: {
  selectedDateIso: string;
  store: DetailsDailyHisabStore;
  transactions: SaleTransaction[];
  purchases: PurchaseTransaction[];
  customers: Customer[];
  customerLedgerEntries: CustomerLedgerEntry[];
  expenses: ExpenseEntry[];
  collectAccountDays?: Map<
    string,
    {
      accountsSummary: Record<string, ComputedAccountDaySummary>;
      transfers: DetailsTransferRow[];
      kitchenTotal?: number;
      cashTransfersIn?: number;
      hisab?: ComputedDailyHisabSummaryRows;
    }
  >;
}): ComputedDetailsDailyHisabDayResult {
  const store = normalizeDetailsDailyHisabStore(params.store);
  const selectedDateIso = parseAnyDateToIso(params.selectedDateIso) || getLocalTodayIso();
  const dedupedSales = deduplicateCompletedSales(params.transactions || []);

  // Deduplicate ledger entries by id
  const dedupedLedgers: CustomerLedgerEntry[] = [];
  const seenLedgerIds = new Set<string>();
  const ledgerCreditByInvoice = new Map<string, number>();
  for (const le of params.customerLedgerEntries || []) {
    if (!le) continue;
    const lid = String(le.id || '').trim();
    if (lid) {
      if (seenLedgerIds.has(lid)) continue;
      seenLedgerIds.add(lid);
    }
    dedupedLedgers.push(le);
    const creditAmt = Math.max(0, Number(le.credit) || 0);
    if (creditAmt > 0) {
      const invRef =
        le.invoiceNumber?.trim().toLowerCase() ||
        (le.id?.startsWith('LED-SALE-') ? le.id.slice('LED-SALE-'.length).trim().toLowerCase() : '');
      if (invRef) {
        ledgerCreditByInvoice.set(invRef, roundMoney2((ledgerCreditByInvoice.get(invRef) || 0) + creditAmt));
      }
    }
  }

  // Build set of POS credit sale invoice numbers (so LED-SALE-<inv> is never double-counted)
  const posCreditInvoiceNumbers = new Set<string>();
  for (const tx of dedupedSales) {
    const split = getSaleCashAndCreditSplit(tx, ledgerCreditByInvoice);
    if (split.creditPart > 0 && tx.invoiceNumber) {
      posCreditInvoiceNumbers.add(String(tx.invoiceNumber).trim().toLowerCase());
    }
  }

  // Deduplicate purchases (exclude cancelled, void, or deleted)
  const validPurchases: PurchaseTransaction[] = [];
  const seenPurchaseIds = new Set<string>();
  for (const p of params.purchases || []) {
    if (!p) continue;
    const pStatus = String(p.status || 'saved').toLowerCase();
    if (
      pStatus === 'cancelled' ||
      pStatus === 'void' ||
      pStatus === 'deleted' ||
      (p as any).deleted === true
    ) {
      continue;
    }
    const pid = String(p.id || p.purchaseInvoiceNo || '').trim();
    if (pid) {
      if (seenPurchaseIds.has(pid)) continue;
      seenPurchaseIds.add(pid);
    }
    validPurchases.push(p);
  }

  const customerMap = new Map<string, Customer>();
  for (const c of params.customers || []) {
    if (c?.id) customerMap.set(c.id, c);
  }

  // Deduplicate expenses by id (exclude cancelled, void, or deleted)
  const dedupedExpenses: ExpenseEntry[] = [];
  const seenExpenseIds = new Set<string>();
  for (const exp of params.expenses || []) {
    if (!exp) continue;
    const expStatus = String((exp as any).status || '').toLowerCase();
    if (
      expStatus === 'cancelled' ||
      expStatus === 'void' ||
      expStatus === 'deleted' ||
      (exp as any).deleted === true
    ) {
      continue;
    }
    const eid = String(exp.id || '').trim();
    if (eid) {
      if (seenExpenseIds.has(eid)) continue;
      seenExpenseIds.add(eid);
    }
    dedupedExpenses.push(exp);
  }

  // Gather all relevant sorted dates up to selectedDateIso (for running cash & account carry-forward)
  const allDateSet = new Set<string>([selectedDateIso]);
  for (const dKey of Object.keys(store.days)) {
    const norm = parseAnyDateToIso(dKey);
    if (norm) allDateSet.add(norm);
  }
  for (const tx of dedupedSales) {
    const d = parseAnyDateToIso(tx.dateTime);
    if (d) allDateSet.add(d);
  }
  for (const p of validPurchases) {
    const d = parseAnyDateToIso(p.purchaseDate || p.entryDate || p.createdAt);
    if (d) allDateSet.add(d);
  }
  for (const le of dedupedLedgers) {
    const d = parseAnyDateToIso(le.date || le.createdAt);
    if (d) allDateSet.add(d);
  }
  for (const exp of dedupedExpenses) {
    const d = parseAnyDateToIso(exp.date || exp.createdAt);
    if (d) allDateSet.add(d);
  }

  const sortedDatesUpToSelected = Array.from(allDateSet)
    .filter((d) => d <= selectedDateIso)
    .sort();

  // Pre-index records by date for O(N) processing
  const salesByDate = new Map<string, SaleTransaction[]>();
  for (const tx of dedupedSales) {
    const d = parseAnyDateToIso(tx.dateTime);
    if (!d) continue;
    const arr = salesByDate.get(d) || [];
    arr.push(tx);
    salesByDate.set(d, arr);
  }

  const purchasesByDate = new Map<string, PurchaseTransaction[]>();
  for (const p of validPurchases) {
    const d = parseAnyDateToIso(p.purchaseDate || p.entryDate || p.createdAt);
    if (!d) continue;
    const arr = purchasesByDate.get(d) || [];
    arr.push(p);
    purchasesByDate.set(d, arr);
  }

  const ledgersByDate = new Map<string, CustomerLedgerEntry[]>();
  for (const le of dedupedLedgers) {
    const d = parseAnyDateToIso(le.date || le.createdAt);
    if (!d) continue;
    const arr = ledgersByDate.get(d) || [];
    arr.push(le);
    ledgersByDate.set(d, arr);
  }

  const expensesByDate = new Map<string, ExpenseEntry[]>();
  for (const exp of dedupedExpenses) {
    const d = parseAnyDateToIso(exp.date || exp.createdAt);
    if (!d) continue;
    const arr = expensesByDate.get(d) || [];
    arr.push(exp);
    expensesByDate.set(d, arr);
  }

  // Running balances carried day-by-day chronologically up to selectedDateIso
  // IMPORTANT: Next day's Opening Cash comes strictly from previous day's P Cash (NEVER Re Cash or Extra).
  let runningNextDayOpeningCash = 0;
  const runningAccountBalances: Record<string, number> = {};
  for (const acct of store.accounts) {
    runningAccountBalances[acct.id] = Number(acct.initialOpeningBalance) || 0;
  }

  let selectedResult: ComputedDetailsDailyHisabDayResult | null = null;

  for (const dateIso of sortedDatesUpToSelected) {
    const dayRecord = getDayRecord(store, dateIso);
    const daySales = salesByDate.get(dateIso) || [];
    const dayPurchases = purchasesByDate.get(dateIso) || [];
    const dayLedgers = ledgersByDate.get(dateIso) || [];
    const dayExpenses = expensesByDate.get(dateIso) || [];

    // 1. Sales aggregation (cash vs digital vs credit) & Sale Detail rows
    let cashSale = 0;
    let digitalSale = 0;
    let creditSale = 0;
    const daySaleDetailItems: ComputedSaleDetailItem[] = [];
    const dayQarzItems: ComputedQarzItem[] = [];
    const posDigitalSalesByAccount: Record<
      string,
      Array<{ id: string; label: string; amount: number; createdAt?: string; createdBy?: string }>
    > = {};

    const walletAcctName = store.accounts.find((a) => a.id === 'easypaisa')?.name || 'Mobile Wallet';
    const bankAcctName = store.accounts.find((a) => a.id === 'bank')?.name || 'Bank';

    for (const tx of daySales) {
      const s = getSaleCashAndCreditSplit(tx, ledgerCreditByInvoice);
      cashSale += s.cashPart;
      digitalSale += s.digitalPart;
      creditSale += s.creditPart;

      const itemsSummary = Array.isArray(tx.items) && tx.items.length > 0
        ? tx.items
            .slice(0, 3)
            .map((it) => `${it.product?.name || 'Item'}×${it.quantity}`)
            .join(', ') + (tx.items.length > 3 ? ` +${tx.items.length - 3} more` : '')
        : 'POS Sale';

      const targetDigitalAcct = s.digitalPart > 0 ? resolvePosDigitalAccountId(tx, store.accounts) : '';
      const resolvedDigitalLabel =
        targetDigitalAcct === 'easypaisa'
          ? walletAcctName
          : targetDigitalAcct === 'bank'
          ? bankAcctName
          : store.accounts.find((a) => a.id === targetDigitalAcct)?.name || walletAcctName;

      const paymentLabel =
        s.creditPart > 0 && s.cashPart > 0
          ? `Credit (Paid Rs. ${s.cashPart.toLocaleString('en-PK')} + Credit Rs. ${s.creditPart.toLocaleString('en-PK')})`
          : s.creditPart > 0
          ? 'Credit'
          : s.digitalPart > 0
          ? tx.cardBank?.trim() || resolvedDigitalLabel
          : 'Cash';

      daySaleDetailItems.push({
        invoiceNumber: tx.invoiceNumber || '-',
        dateTime: tx.dateTime || dateIso,
        customerName: tx.customerName || 'Walk-in Customer',
        description: itemsSummary,
        paymentMethod: tx.paymentMethod || 'cash',
        paymentLabel,
        cashPart: s.cashPart,
        digitalPart: s.digitalPart,
        creditPart: s.creditPart,
        amount: s.grandTotal,
        cashierName: tx.cashierName || undefined,
      });

      if (s.digitalPart > 0) {
        const targetAcct = targetDigitalAcct || 'bank';
        if (!posDigitalSalesByAccount[targetAcct]) posDigitalSalesByAccount[targetAcct] = [];
        posDigitalSalesByAccount[targetAcct].push({
          id: `sale-${tx.invoiceNumber || tx.dateTime}`,
          label: `POS Sale #${tx.invoiceNumber || ''} (${paymentLabel})`,
          amount: s.digitalPart,
          createdAt: tx.dateTime,
          createdBy: tx.cashierName || undefined,
        });
      }

      if (s.creditPart > 0) {
        dayQarzItems.push({
          id: `auto-sale-${tx.invoiceNumber || tx.dateTime}`,
          source: 'auto_sale',
          customerId: tx.customerId,
          customerName: tx.customerName || 'Credit Customer',
          details: `Sale Bill #${tx.invoiceNumber || ''}`,
          amount: s.creditPart,
          invoiceNumber: tx.invoiceNumber,
          createdAt: tx.dateTime,
          createdBy: tx.cashierName || undefined,
        });
      }
    }

    const todaySaleAuto = roundMoney2(cashSale + digitalSale + creditSale);
    const isTodaySaleManual = Boolean(
      dayRecord.isTodaySaleManual && dayRecord.todaySaleOverride !== undefined
    );
    const todaySale = isTodaySaleManual
      ? roundMoney2(Number(dayRecord.todaySaleOverride) || 0)
      : todaySaleAuto;

    // 2. Non-sale customer ledger credits & manual Qarz -> Credit Given
    let cashCreditGiven = 0;
    const creditPaidByAccount: Record<
      string,
      Array<{ id: string; label: string; amount: number; createdAt?: string }>
    > = {};

    for (const le of dayLedgers) {
      const creditAmt = Math.max(0, Number(le.credit) || 0);
      if (creditAmt <= 0) continue;
      const invRef =
        le.invoiceNumber?.trim().toLowerCase() ||
        (le.id?.startsWith('LED-SALE-') ? le.id.slice('LED-SALE-'.length).trim().toLowerCase() : '');
      if (invRef && posCreditInvoiceNumbers.has(invRef)) {
        continue; // Already included from POS sale record -> NEVER double count!
      }
      const cust = customerMap.get(le.customerId);
      const custName = cust?.name || 'Customer Ledger';
      const custDisplayId = cust?.customerCode || cust?.id || le.customerId;
      const roundedAmt = roundMoney2(creditAmt);
      dayQarzItems.push({
        id: `auto-led-${le.id}`,
        source: 'auto_ledger',
        customerId: le.customerId,
        customerDisplayId: custDisplayId,
        customerName: custName,
        details: le.details || 'Ledger Udhaar',
        amount: roundedAmt,
        invoiceNumber: le.invoiceNumber,
        time: formatEntryTimeLabel(le.time, le.createdAt),
        createdAt: le.createdAt || le.date,
        createdBy: le.storekeeperName || le.createdBy || undefined,
      });

      const mappedCreditAcct = mapPaymentMethodToAccountId(le.paymentMethod, store.accounts);
      if (mappedCreditAcct === 'cash' || mappedCreditAcct === 'credit') {
        cashCreditGiven += roundedAmt;
      } else {
        if (!creditPaidByAccount[mappedCreditAcct]) creditPaidByAccount[mappedCreditAcct] = [];
        creditPaidByAccount[mappedCreditAcct].push({
          id: `led-${le.id}`,
          label: `Qarz Given: ${custName}`,
          amount: roundedAmt,
          createdAt: le.createdAt || le.date,
        });
      }
    }

    // Manual Qarz rows (Credit Given in Register)
    for (const mq of dayRecord.manualQarz || []) {
      const amt = roundMoney2(Math.max(0, Number(mq.amount) || 0));
      dayQarzItems.push({
        id: mq.id,
        source: 'manual',
        customerId: mq.customerId,
        customerName: mq.customerName || 'Walk-in Credit',
        details: mq.details || 'Manual Qarz',
        amount: amt,
        createdAt: mq.createdAt,
        createdBy: mq.createdBy,
        rawManual: mq,
      });
      cashCreditGiven += amt;
    }

    cashCreditGiven = roundMoney2(cashCreditGiven);
    const creditTodayTotal = roundMoney2(
      dayQarzItems.reduce((sum, item) => sum + item.amount, 0)
    );

    // 3. Karaz Receive (Ledger recoveries + manual Karaz Receive rows)
    const dayKarazItems: ComputedKarazReceiveItem[] = [];
    for (const le of dayLedgers) {
      const debitAmt = Math.max(0, Number(le.debit) || 0);
      if (debitAmt <= 0) continue;
      const cust = customerMap.get(le.customerId);
      const custName = cust?.name || 'Customer Recovery';
      const custDisplayId = cust?.customerCode || cust?.id || le.customerId;
      const overrideAcct = dayRecord.ledgerRecoveryAccountOverrides?.[le.id];
      const mappedAcct =
        overrideAcct ||
        mapPaymentMethodToAccountId(le.paymentMethod, store.accounts);
      const safeAcct = mappedAcct === 'credit' ? 'cash' : mappedAcct;
      dayKarazItems.push({
        id: `auto-rec-${le.id}`,
        source: 'auto_ledger',
        customerId: le.customerId,
        customerDisplayId: custDisplayId,
        customerName: custName,
        amount: roundMoney2(debitAmt),
        receiveToAccountId: safeAcct,
        details: le.details || 'Ledger Payment Received',
        time: formatEntryTimeLabel(le.time, le.createdAt),
        createdAt: le.createdAt || le.date,
        createdBy: le.storekeeperName || le.createdBy || undefined,
      });
    }

    for (const mr of dayRecord.manualKarazReceive || []) {
      const amt = Math.max(0, Number(mr.amount) || 0);
      const acct = mr.receiveToAccountId || 'cash';
      dayKarazItems.push({
        id: mr.id,
        source: 'manual',
        customerId: mr.customerId,
        customerName: mr.customerName || 'Customer',
        amount: roundMoney2(amt),
        receiveToAccountId: acct,
        details: mr.details || 'Karaz Receive',
        createdAt: mr.createdAt,
        createdBy: mr.createdBy,
        rawManual: mr,
      });
    }

    let creditReceive = 0;
    let cashCreditReceive = 0;
    let accountCreditReceive = 0;
    const recoveryByAccount: Record<string, { total: number; items: ComputedKarazReceiveItem[] }> = {};

    for (const rec of dayKarazItems) {
      creditReceive += rec.amount;
      if (rec.receiveToAccountId === 'cash') {
        cashCreditReceive += rec.amount;
      } else {
        accountCreditReceive += rec.amount;
        if (!recoveryByAccount[rec.receiveToAccountId]) {
          recoveryByAccount[rec.receiveToAccountId] = { total: 0, items: [] };
        }
        recoveryByAccount[rec.receiveToAccountId].total += rec.amount;
        recoveryByAccount[rec.receiveToAccountId].items.push(rec);
      }
    }
    creditReceive = roundMoney2(creditReceive);
    cashCreditReceive = roundMoney2(cashCreditReceive);
    accountCreditReceive = roundMoney2(accountCreditReceive);

    // 4. Purchase Details (auto existing purchases + manual rows, split-payment safe)
    const dayPurchaseItems: ComputedPurchaseDetailItem[] = [];
    for (const p of dayPurchases) {
      const splitOverride = dayRecord.purchaseSplitOverrides?.[p.id];
      const resolved = resolveNormalizedPaymentSplit({
        totalAmount: Number(p.grandTotal) || 0,
        paymentMethod: p.paymentMethod,
        explicitPaidAmount: p.amountPaid,
        explicitRemaining: p.remainingBalance,
        split: splitOverride,
        accounts: store.accounts,
      });
      dayPurchaseItems.push({
        id: `auto-pur-${p.id}`,
        source: 'auto_purchase',
        invoiceNo: p.purchaseInvoiceNo,
        supplierName: p.supplierName || 'Supplier',
        amount: resolved.total,
        cashAmount: resolved.cashAmount,
        creditAmount: resolved.creditAmount,
        accountSplits: resolved.accountSplits,
        paymentLabel: buildPaymentLabel(
          resolved.cashAmount,
          resolved.creditAmount,
          resolved.accountSplits,
          store.accounts
        ),
        notes: p.purchaseInvoiceNo ? `Bill #${p.purchaseInvoiceNo}` : p.notes,
        createdAt: p.createdAt || p.purchaseDate,
      });
    }

    for (const mp of dayRecord.manualPurchases || []) {
      const resolved = resolveNormalizedPaymentSplit({
        totalAmount: Number(mp.amount) || 0,
        paymentMethod: mp.paymentMethod,
        split: mp.split,
        accounts: store.accounts,
      });
      dayPurchaseItems.push({
        id: mp.id,
        source: 'manual',
        supplierName: mp.supplierName || 'Supplier',
        amount: resolved.total,
        cashAmount: resolved.cashAmount,
        creditAmount: resolved.creditAmount,
        accountSplits: resolved.accountSplits,
        paymentLabel: buildPaymentLabel(
          resolved.cashAmount,
          resolved.creditAmount,
          resolved.accountSplits,
          store.accounts
        ),
        notes: mp.notes,
        createdAt: mp.createdAt,
        createdBy: mp.createdBy,
        rawManual: mp,
      });
    }

    let purchaseTotal = 0;
    let cashPurchase = 0;
    let accountPurchase = 0;
    let creditPurchase = 0;
    const purchasePaidByAccount: Record<
      string,
      Array<{ label: string; amount: number; id: string; createdAt?: string; createdBy?: string }>
    > = {};

    for (const pi of dayPurchaseItems) {
      purchaseTotal += pi.amount;
      cashPurchase += pi.cashAmount;
      creditPurchase += pi.creditAmount;
      for (const [acctId, amt] of Object.entries(pi.accountSplits)) {
        if (amt > 0) {
          accountPurchase += amt;
          if (!purchasePaidByAccount[acctId]) purchasePaidByAccount[acctId] = [];
          purchasePaidByAccount[acctId].push({
            id: `${pi.id}-${acctId}`,
            label: `Purchase: ${pi.supplierName}${pi.invoiceNo ? ` (#${pi.invoiceNo})` : ''}`,
            amount: roundMoney2(amt),
            createdAt: pi.createdAt,
            createdBy: pi.createdBy,
          });
        }
      }
    }
    purchaseTotal = roundMoney2(purchaseTotal);
    cashPurchase = roundMoney2(cashPurchase);
    accountPurchase = roundMoney2(accountPurchase);
    creditPurchase = roundMoney2(creditPurchase);

    // 5. Expenses (auto existing non-Kitchen expenses + manual expenses)
    const dayExpenseItems: ComputedExpenseDetailItem[] = [];
    const dayAutoKitchenExpenses: Array<{
      id: string;
      details: string;
      amount: number;
      paidFromAccountId: string;
      createdAt?: string;
      createdBy?: string;
    }> = [];

    for (const exp of dayExpenses) {
      const overrideAcct = dayRecord.expenseAccountOverrides?.[exp.id];
      const mapped = overrideAcct || mapPaymentMethodToAccountId(exp.paymentMethod, store.accounts);
      const paidFrom = mapped === 'credit' ? 'cash' : mapped;
      const amt = roundMoney2(Math.max(0, Number(exp.amount) || 0));
      const catLower = String(exp.category || '').trim().toLowerCase();

      if (catLower === 'kitchen') {
        dayAutoKitchenExpenses.push({
          id: `auto-exp-kitchen-${exp.id}`,
          details: exp.description ? `${exp.description}` : 'Kitchen Expense',
          amount: amt,
          paidFromAccountId: paidFrom,
          createdAt: exp.createdAt || exp.date,
          createdBy: exp.recordedBy || undefined,
        });
        continue;
      }

      dayExpenseItems.push({
        id: `auto-exp-${exp.id}`,
        source: 'auto_expense',
        name: exp.description ? `${exp.category}: ${exp.description}` : exp.category,
        amount: amt,
        paidFromAccountId: paidFrom,
        notes: exp.paidTo ? `Paid to ${exp.paidTo}` : undefined,
        createdAt: exp.createdAt || exp.date,
        createdBy: exp.recordedBy || undefined,
      });
    }

    for (const me of dayRecord.manualExpenses || []) {
      dayExpenseItems.push({
        id: me.id,
        source: 'manual',
        name: me.name || 'Expense',
        amount: roundMoney2(Math.max(0, Number(me.amount) || 0)),
        paidFromAccountId: me.paidFromAccountId || 'cash',
        notes: me.notes,
        createdAt: me.createdAt,
        createdBy: me.createdBy,
        rawManual: me,
      });
    }

    let expensesTotal = 0;
    let cashExpenses = 0;
    let accountExpenses = 0;
    const expensesPaidByAccount: Record<
      string,
      Array<{ id: string; label: string; amount: number; createdAt?: string; createdBy?: string }>
    > = {};

    for (const ex of dayExpenseItems) {
      expensesTotal += ex.amount;
      if (ex.paidFromAccountId === 'cash') {
        cashExpenses += ex.amount;
      } else {
        accountExpenses += ex.amount;
        if (!expensesPaidByAccount[ex.paidFromAccountId]) {
          expensesPaidByAccount[ex.paidFromAccountId] = [];
        }
        expensesPaidByAccount[ex.paidFromAccountId].push({
          id: ex.id,
          label: `Expense: ${ex.name}`,
          amount: ex.amount,
          createdAt: ex.createdAt,
          createdBy: ex.createdBy,
        });
      }
    }

    for (const kExp of dayAutoKitchenExpenses) {
      if (kExp.paidFromAccountId !== 'cash') {
        if (!expensesPaidByAccount[kExp.paidFromAccountId]) {
          expensesPaidByAccount[kExp.paidFromAccountId] = [];
        }
        expensesPaidByAccount[kExp.paidFromAccountId].push({
          id: kExp.id,
          label: `Kitchen: ${kExp.details}`,
          amount: kExp.amount,
          createdAt: kExp.createdAt,
          createdBy: kExp.createdBy,
        });
      }
    }

    expensesTotal = roundMoney2(expensesTotal);
    cashExpenses = roundMoney2(cashExpenses);
    accountExpenses = roundMoney2(accountExpenses);

    // 6. Account-to-account transfers (Cash <-> Easypaisa <-> Bank <-> Custom)
    let transfersIntoCash = 0;
    let transfersOutOfCash = 0;
    let bankCashReceived = 0;
    let easypaisaCashReceived = 0;
    let otherTransfersIntoCash = 0;
    const cashToAccountTransfers: Record<string, number> = {};
    const accountToCashTransfers: Record<string, number> = {};
    const transferRowsByAccount: Record<string, ComputedAccountLedgerRow[]> = {};
    const dayBankCashReceivedItems: ComputedAccountCashReceivedItem[] = [];
    const dayEasypaisaCashReceivedItems: ComputedAccountCashReceivedItem[] = [];
    const formattedDateForDay = formatReadableDateFromIso(dateIso);

    for (const tr of dayRecord.transfers || []) {
      const amt = roundMoney2(Math.max(0, Number(tr.amount) || 0));
      if (amt <= 0 || tr.fromAccountId === tr.toAccountId) continue;

      const fromName =
        tr.fromAccountId === 'cash'
          ? 'Cash'
          : store.accounts.find((a) => a.id === tr.fromAccountId)?.name || tr.fromAccountId;
      const toName =
        tr.toAccountId === 'cash'
          ? 'Cash'
          : store.accounts.find((a) => a.id === tr.toAccountId)?.name || tr.toAccountId;

      if (tr.fromAccountId === 'cash') {
        // Cash -> Bank and Cash -> Easypaisa are deducted ONCE via bankPaid / easypaisaPaid.
        // Only transfers to custom accounts go into transfersOutOfCash so Re Cash is never double-deducted.
        if (tr.toAccountId !== 'bank' && tr.toAccountId !== 'easypaisa') {
          transfersOutOfCash += amt;
        }
        cashToAccountTransfers[tr.toAccountId] = roundMoney2(
          (cashToAccountTransfers[tr.toAccountId] || 0) + amt
        );
      } else {
        if (!transferRowsByAccount[tr.fromAccountId]) transferRowsByAccount[tr.fromAccountId] = [];
        transferRowsByAccount[tr.fromAccountId].push({
          id: `${tr.id}-out`,
          source: 'transfer_out',
          details: `Transfer to ${toName}${tr.details ? ` (${tr.details})` : ''}`,
          received: 0,
          paid: roundMoney2(amt),
          balanceDelta: roundMoney2(-amt),
          notes: tr.toAccountId === 'cash' ? 'Cash Withdrawal (− Account · + Total Cash)' : 'Account Transfer',
          createdBy: tr.createdBy,
          createdAt: tr.createdAt,
          rawTransfer: tr,
        });
      }

      if (tr.toAccountId === 'cash') {
        transfersIntoCash += amt;
        accountToCashTransfers[tr.fromAccountId] = roundMoney2(
          (accountToCashTransfers[tr.fromAccountId] || 0) + amt
        );
        if (tr.fromAccountId === 'bank') {
          bankCashReceived += amt;
          dayBankCashReceivedItems.push({
            id: tr.id,
            dateIso,
            formattedDate: formattedDateForDay,
            formattedTime: formatLocalTimeFromIso(tr.createdAt),
            accountId: 'bank',
            accountName: fromName,
            details: tr.details || `${fromName} Received (Cash Withdrawal)`,
            amount: amt,
            createdAt: tr.createdAt || '',
            sourceKind: 'transfer',
            staffName: tr.createdBy || 'Owner',
            rawTransfer: tr,
          });
        } else if (tr.fromAccountId === 'easypaisa') {
          easypaisaCashReceived += amt;
          dayEasypaisaCashReceivedItems.push({
            id: tr.id,
            dateIso,
            formattedDate: formattedDateForDay,
            formattedTime: formatLocalTimeFromIso(tr.createdAt),
            accountId: 'easypaisa',
            accountName: fromName,
            details: tr.details || `${fromName} Received (Cash Withdrawal)`,
            amount: amt,
            createdAt: tr.createdAt || '',
            sourceKind: 'transfer',
            staffName: tr.createdBy || 'Owner',
            rawTransfer: tr,
          });
        } else {
          otherTransfersIntoCash += amt;
        }
      } else {
        if (!transferRowsByAccount[tr.toAccountId]) transferRowsByAccount[tr.toAccountId] = [];
        transferRowsByAccount[tr.toAccountId].push({
          id: `${tr.id}-in`,
          source: 'transfer_in',
          details: `Transfer from ${fromName}${tr.details ? ` (${tr.details})` : ''}`,
          received: roundMoney2(amt),
          paid: 0,
          balanceDelta: roundMoney2(amt),
          notes: tr.fromAccountId === 'cash' ? 'Cash Deposit (+ Account · − Re Cash)' : 'Account Transfer',
          createdBy: tr.createdBy,
          createdAt: tr.createdAt,
          rawTransfer: tr,
        });
      }
    }

    transfersIntoCash = roundMoney2(transfersIntoCash);
    transfersOutOfCash = roundMoney2(transfersOutOfCash);
    otherTransfersIntoCash = roundMoney2(otherTransfersIntoCash);

    // 7. Separate Digital/Bank/Custom Accounts ledgers, balances & daily Cash Paid / Received links
    const accountsSummary: Record<string, ComputedAccountDaySummary> = {};
    const manualPaidByAccount: Record<string, number> = {};

    for (const acct of store.accounts) {
      const hasOverride =
        dayRecord.accountOpeningOverrides &&
        dayRecord.accountOpeningOverrides[acct.id] !== undefined;
      const openingBalance = hasOverride
        ? roundMoney2(Number(dayRecord.accountOpeningOverrides![acct.id]) || 0)
        : roundMoney2(runningAccountBalances[acct.id] || 0);

      const rows: ComputedAccountLedgerRow[] = [];
      let manualReceived = 0;
      let manualPaid = 0;

      // Manual rows from Bank & Wallet Ledger / Details Account sections:
      // - Paid (+) -> increases (+ balanceDelta) account balance, counts in Bank/Easypaisa Paid (− Re Cash)
      // - Received (−) -> decreases (− balanceDelta) account balance, counts in Bank/Easypaisa Received (+ Total Cash)
      for (const txRow of dayRecord.accountTransactions || []) {
        if (txRow.accountId !== acct.id) continue;
        const txStatus = String((txRow as any).status || '').toLowerCase();
        if (
          txStatus === 'cancelled' ||
          txStatus === 'void' ||
          txStatus === 'deleted' ||
          (txRow as any).deleted === true
        ) {
          continue;
        }
        const recAmt = roundMoney2(Math.max(0, Number(txRow.received) || 0));
        const paidAmt = roundMoney2(Math.max(0, Number(txRow.paid) || 0));
        manualReceived += recAmt;
        manualPaid += paidAmt;
        rows.push({
          id: txRow.id,
          source: 'manual',
          details: txRow.details || 'Account Entry',
          received: recAmt,
          paid: paidAmt,
          balanceDelta: roundMoney2(paidAmt - recAmt),
          notes: txRow.notes,
          createdBy: txRow.createdBy,
          createdAt: txRow.createdAt,
          rawManual: txRow,
        });

        if (recAmt > 0) {
          transfersIntoCash = roundMoney2(transfersIntoCash + recAmt);
          if (acct.id === 'bank') {
            bankCashReceived = roundMoney2(bankCashReceived + recAmt);
            dayBankCashReceivedItems.push({
              id: txRow.id,
              dateIso,
              formattedDate: formattedDateForDay,
              formattedTime: formatLocalTimeFromIso(txRow.createdAt),
              accountId: 'bank',
              accountName: acct.name,
              details: txRow.details || `${acct.name} Received (Cash Withdrawal)`,
              amount: recAmt,
              createdAt: txRow.createdAt || '',
              sourceKind: 'ledger_tx',
              staffName: txRow.createdBy || 'Owner',
              rawManual: txRow,
            });
          } else if (acct.id === 'easypaisa') {
            easypaisaCashReceived = roundMoney2(easypaisaCashReceived + recAmt);
            dayEasypaisaCashReceivedItems.push({
              id: txRow.id,
              dateIso,
              formattedDate: formattedDateForDay,
              formattedTime: formatLocalTimeFromIso(txRow.createdAt),
              accountId: 'easypaisa',
              accountName: acct.name,
              details: txRow.details || `${acct.name} Received (Cash Withdrawal)`,
              amount: recAmt,
              createdAt: txRow.createdAt || '',
              sourceKind: 'ledger_tx',
              staffName: txRow.createdBy || 'Owner',
              rawManual: txRow,
            });
          } else {
            otherTransfersIntoCash = roundMoney2(otherTransfersIntoCash + recAmt);
          }
        }
      }

      manualPaidByAccount[acct.id] = roundMoney2(manualPaid);

      // Auto-linked POS Card/Digital sales settled to this account (+ balanceDelta, not Paid (−) from cash)
      for (const saleItem of posDigitalSalesByAccount[acct.id] || []) {
        rows.push({
          id: `acct-sale-${saleItem.id}`,
          source: 'auto_sale',
          details: saleItem.label,
          received: saleItem.amount,
          paid: 0,
          balanceDelta: roundMoney2(saleItem.amount),
          notes: 'Auto from POS Sale App (Non-Cash)',
          createdBy: saleItem.createdBy,
          createdAt: saleItem.createdAt,
        });
      }

      // Auto-linked Karaz Recoveries into this account (+ balanceDelta)
      for (const rec of recoveryByAccount[acct.id]?.items || []) {
        rows.push({
          id: `acct-rec-${rec.id}`,
          source: 'auto_recovery',
          details: `Karaz Receive: ${rec.customerName}`,
          received: rec.amount,
          paid: 0,
          balanceDelta: roundMoney2(rec.amount),
          notes: rec.details,
          createdBy: rec.createdBy,
          createdAt: rec.createdAt,
        });
      }

      // Auto-linked Purchases paid from this account (− balanceDelta)
      for (const pur of purchasePaidByAccount[acct.id] || []) {
        rows.push({
          id: `acct-pur-${pur.id}`,
          source: 'auto_purchase',
          details: pur.label,
          received: 0,
          paid: pur.amount,
          balanceDelta: roundMoney2(-pur.amount),
          createdBy: pur.createdBy,
          createdAt: pur.createdAt,
        });
      }

      // Auto-linked Expenses paid from this account (− balanceDelta)
      for (const exp of expensesPaidByAccount[acct.id] || []) {
        rows.push({
          id: `acct-exp-${exp.id}`,
          source: 'auto_expense',
          details: exp.label,
          received: 0,
          paid: exp.amount,
          balanceDelta: roundMoney2(-exp.amount),
          createdBy: exp.createdBy,
          createdAt: exp.createdAt,
        });
      }

      // Auto-linked non-sale Qarz/Credit paid from this account (− balanceDelta)
      for (const qPay of creditPaidByAccount[acct.id] || []) {
        rows.push({
          id: `acct-qarz-${qPay.id}`,
          source: 'auto_qarz',
          details: qPay.label,
          received: 0,
          paid: qPay.amount,
          balanceDelta: roundMoney2(-qPay.amount),
          createdAt: qPay.createdAt,
        });
      }

      // Account transfers
      for (const trRow of transferRowsByAccount[acct.id] || []) {
        rows.push(trRow);
      }

      let operatingReceived = 0;
      let operatingPaid = 0;
      let transferIn = 0;
      let transferOut = 0;
      let balancePlusTotal = 0;
      let balanceMinusTotal = 0;

      for (const r of rows) {
        if (r.source === 'transfer_in') {
          transferIn += r.received;
        } else if (r.source === 'transfer_out') {
          transferOut += r.paid;
        } else {
          operatingReceived += r.received;
          operatingPaid += r.paid;
        }
        if (r.balanceDelta > 0) {
          balancePlusTotal += r.balanceDelta;
        } else if (r.balanceDelta < 0) {
          balanceMinusTotal += Math.abs(r.balanceDelta);
        }
      }
      operatingReceived = roundMoney2(operatingReceived);
      operatingPaid = roundMoney2(operatingPaid);
      transferIn = roundMoney2(transferIn);
      transferOut = roundMoney2(transferOut);
      balancePlusTotal = roundMoney2(balancePlusTotal);
      balanceMinusTotal = roundMoney2(balanceMinusTotal);

      const totalReceived = roundMoney2(operatingReceived + transferIn);
      const totalPaid = roundMoney2(operatingPaid + transferOut);
      const dailyNet = roundMoney2(balancePlusTotal - balanceMinusTotal);
      const currentBalance = roundMoney2(openingBalance + dailyNet);

      // Daily Hisab Paid (−) for Cash->Account payments/deposits:
      // manual Paid (+) in ledger + Cash->Account transfers
      const cashDepositForAccount = roundMoney2(
        manualPaid + (cashToAccountTransfers[acct.id] || 0)
      );
      const dailyMinusAmount =
        acct.id === 'bank' || acct.id === 'easypaisa'
          ? cashDepositForAccount
          : roundMoney2(manualPaid);

      runningAccountBalances[acct.id] = currentBalance;

      accountsSummary[acct.id] = {
        account: acct,
        openingBalance,
        isOpeningManual: Boolean(hasOverride),
        operatingReceived,
        operatingPaid,
        transferIn,
        transferOut,
        totalReceived,
        totalPaid,
        balancePlusTotal,
        balanceMinusTotal,
        dailyNet,
        dailyMinusAmount,
        currentBalance,
        rows,
      };
    }

    bankCashReceived = roundMoney2(bankCashReceived);
    easypaisaCashReceived = roundMoney2(easypaisaCashReceived);

    // 8. Daily Hisab Exact 15-Row Cash Formulas
    const isOpeningCashManual = Boolean(
      dayRecord.isOpeningCashManual && dayRecord.openingCash !== undefined
    );
    const openingCash = isOpeningCashManual
      ? roundMoney2(Number(dayRecord.openingCash) || 0)
      : roundMoney2(runningNextDayOpeningCash);

    const easypaisaSummary = accountsSummary['easypaisa'];
    const bankSummary = accountsSummary['bank'];

    // Direct account-only POS/Recovery inflows (update Bank/Easypaisa balances separately)
    const bankAccountInflows = roundMoney2(
      (posDigitalSalesByAccount['bank'] || []).reduce((s, x) => s + x.amount, 0) +
        (recoveryByAccount['bank']?.total || 0)
    );
    const easypaisaAccountInflows = roundMoney2(
      (posDigitalSalesByAccount['easypaisa'] || []).reduce((s, x) => s + x.amount, 0) +
        (recoveryByAccount['easypaisa']?.total || 0)
    );

    // Row 4: Bank Received (+) & Row 5: Easypaisa Received (+)
    // Cash withdrawn from Bank / Easypaisa into physical Cash Drawer:
    // - Subtracts from Bank / Easypaisa Ledger balance (− balanceDelta)
    // - Adds to Physical Total Cash once (never double counted)
    const bankRecovery = bankCashReceived;
    const easypaisaReceived = easypaisaCashReceived;

    // Row 3: Credit Recovery (+) = cash customer recoveries ONLY (Bank/Easypaisa recoveries stay in their ledgers)
    // Row 6: Total Cash (=) = Opening Cash + Today Sale + Credit Recovery + Bank Received + Easypaisa Received (+ other transfers into cash)
    const totalCash = roundMoney2(
      openingCash +
        todaySale +
        cashCreditReceive +
        bankCashReceived +
        easypaisaCashReceived +
        otherTransfersIntoCash
    );

    // Row 9: Easypaisa Paid (−) & Row 10: Bank Paid (−) — strictly separate & 100% automatic from ledgers
    const easypaisaPaid = easypaisaSummary ? easypaisaSummary.dailyMinusAmount : 0;
    const easypaisaMinusAuto = easypaisaPaid;
    const isEasypaisaManual = false;
    const easypaisaMinus = easypaisaPaid;

    const bankPaid = bankSummary ? bankSummary.dailyMinusAmount : 0;
    const bankMinusAuto = bankPaid;
    const isBankManual = false;
    const bankMinus = bankPaid;

    // Any extra custom accounts (e.g. 3rd custom wallet) cash outflows
    let customAccountsCashMinus = 0;
    for (const acct of store.accounts) {
      if (acct.id === 'easypaisa' || acct.id === 'bank') continue;
      customAccountsCashMinus += manualPaidByAccount[acct.id] || 0;
    }
    customAccountsCashMinus = roundMoney2(customAccountsCashMinus);

    // Non-sale Ledger Udhaar paid strictly from Easypaisa/Bank does NOT come out of Cash Drawer
    let accountPaidQarzTotal = 0;
    for (const arr of Object.values(creditPaidByAccount)) {
      for (const item of arr) accountPaidQarzTotal += item.amount;
    }
    const creditDeductedFromCash = roundMoney2(Math.max(0, creditTodayTotal - accountPaidQarzTotal));

    // Row 12: Kitchen (−), 100% automatic from saved Kitchen Details + Expenses (Kitchen category)
    const savedKitchenItems = (dayRecord.kitchenItems || []).filter((k) => k && (k.amount > 0 || k.details));
    const dayKitchenItems: ComputedKitchenItem[] = [];
    let kitchen = 0;
    if (savedKitchenItems.length > 0) {
      for (const ki of savedKitchenItems) {
        const amt = roundMoney2(Math.max(0, Number(ki.amount) || 0));
        kitchen += amt;
        dayKitchenItems.push({
          id: ki.id,
          source: 'item',
          details: ki.details || 'Kitchen Expense',
          amount: amt,
          paidFromAccountId: 'cash',
          createdAt: ki.createdAt,
          createdBy: ki.createdBy,
          raw: ki,
        });
      }
    } else if (Number(dayRecord.kitchen) > 0) {
      const legacyKitchenAmt = roundMoney2(Math.max(0, Number(dayRecord.kitchen) || 0));
      kitchen += legacyKitchenAmt;
      dayKitchenItems.push({
        id: `legacy-kitchen-${dateIso}`,
        source: 'legacy_total',
        details: 'Kitchen Expense',
        amount: legacyKitchenAmt,
        paidFromAccountId: 'cash',
      });
    }

    for (const kExp of dayAutoKitchenExpenses) {
      dayKitchenItems.push({
        id: kExp.id,
        source: 'auto_expense',
        details: kExp.details,
        amount: kExp.amount,
        paidFromAccountId: kExp.paidFromAccountId,
        createdAt: kExp.createdAt,
        createdBy: kExp.createdBy,
      });
      if (kExp.paidFromAccountId === 'cash') {
        kitchen += kExp.amount;
      }
    }
    kitchen = roundMoney2(kitchen);

    // Row 13: Re Cash (=) = Total Cash − Purchase − Credit − Easypaisa Paid − Bank Paid − Expenses − Kitchen (− explicit Cash->Custom Transfers Out)
    const reCash = roundMoney2(
      totalCash -
        cashPurchase -
        creditDeductedFromCash -
        easypaisaPaid -
        bankPaid -
        customAccountsCashMinus -
        cashExpenses -
        kitchen -
        transfersOutOfCash
    );

    // Row 14: P Cash (MANUALLY ENTERED) & Row 15: Extra (= P Cash - Re Cash)
    const hasPCashEntered =
      dayRecord.pCash !== undefined && dayRecord.pCash !== null;
    const pCash = hasPCashEntered
      ? roundMoney2(Math.max(0, Number(dayRecord.pCash) || 0))
      : 0;
    const extra = hasPCashEntered ? roundMoney2(pCash - reCash) : 0;

    // Extra Details notes list
    const dayExtraItems: ComputedExtraItem[] = (dayRecord.extraItems || []).map((ex) => ({
      id: ex.id,
      details: ex.details || '',
      amount: ex.amount !== undefined ? roundMoney2(Number(ex.amount) || 0) : undefined,
      createdAt: ex.createdAt,
      createdBy: ex.createdBy,
      raw: ex,
    }));

    const dayHisabSummary: ComputedDailyHisabSummaryRows = {
      openingCash,
      isOpeningCashManual,
      todaySaleAuto,
      todaySale,
      isTodaySaleManual,
      cashSale: roundMoney2(cashSale),
      digitalSale: roundMoney2(digitalSale),
      creditSale: roundMoney2(creditSale),
      creditReceive: cashCreditReceive,
      cashCreditReceive,
      accountCreditReceive,
      bankRecovery,
      easypaisaReceived,
      bankCashReceived,
      easypaisaCashReceived,
      otherTransfersIntoCash,
      bankAccountInflows,
      easypaisaAccountInflows,
      totalCash,
      purchaseTotal,
      cashPurchase,
      accountPurchase,
      creditPurchase,
      expensesTotal,
      cashExpenses,
      accountExpenses,
      easypaisaPaid,
      bankPaid,
      easypaisaMinus,
      easypaisaMinusAuto,
      isEasypaisaManual,
      easypaisaBalance: easypaisaSummary ? easypaisaSummary.currentBalance : 0,
      easypaisaNetToday: easypaisaSummary ? easypaisaSummary.dailyNet : 0,
      bankMinus,
      bankMinusAuto,
      isBankManual,
      bankBalance: bankSummary ? bankSummary.currentBalance : 0,
      bankNetToday: bankSummary ? bankSummary.dailyNet : 0,
      creditTodayTotal,
      cashCreditGiven,
      kitchen,
      reCash,
      pCash,
      hasPCashEntered,
      extra,
      transfersIntoCash,
      transfersOutOfCash,
    };

    if (params.collectAccountDays) {
      params.collectAccountDays.set(dateIso, {
        accountsSummary,
        transfers: dayRecord.transfers || [],
        kitchenTotal: kitchen,
        cashTransfersIn: transfersIntoCash,
        hisab: dayHisabSummary,
      });
    }

    // Carry forward strictly previous day's P Cash (NEVER Re Cash or Extra)
    if (hasPCashEntered) {
      runningNextDayOpeningCash = pCash;
    }

    if (dateIso === selectedDateIso) {
      const formattedSelected = formatReadableDateFromIso(dateIso);
      const buildAccountRecoveryItems = (
        summary: ComputedAccountDaySummary | undefined
      ): ComputedAccountRecoveryDetailItem[] => {
        if (!summary) return [];
        const items: ComputedAccountRecoveryDetailItem[] = [];
        const seen = new Set<string>();
        for (const r of summary.rows) {
          if (r.received <= 0 || r.source === 'transfer_in' || r.source === 'transfer_out') continue;
          if (seen.has(r.id)) continue;
          seen.add(r.id);
          items.push({
            id: r.id,
            dateIso,
            formattedDate: formattedSelected,
            accountId: summary.account.id,
            accountName: summary.account.name,
            description: r.details,
            amount: r.received,
            source:
              r.source === 'auto_recovery'
                ? 'auto_recovery'
                : r.source === 'auto_sale'
                ? 'auto_sale'
                : 'manual',
            notes: r.notes,
          });
        }
        return items;
      };

      selectedResult = {
        dateIso,
        dayName: getDayNameFromIso(dateIso),
        formattedDate: formattedSelected,
        dayRecord,
        hisab: dayHisabSummary,
        salesForDate: daySales,
        saleDetailItems: daySaleDetailItems,
        purchaseItems: dayPurchaseItems,
        qarzItems: dayQarzItems,
        karazReceiveItems: dayKarazItems,
        bankRecoveryItems: buildAccountRecoveryItems(bankSummary),
        easypaisaReceivedItems: buildAccountRecoveryItems(easypaisaSummary),
        bankCashReceivedItems: dayBankCashReceivedItems,
        easypaisaCashReceivedItems: dayEasypaisaCashReceivedItems,
        expenseItems: dayExpenseItems,
        kitchenItems: dayKitchenItems,
        extraItems: dayExtraItems,
        accountsSummary,
        accountOrder: store.accounts.map((a) => a.id),
        transfers: dayRecord.transfers || [],
        allDaysCredit: {
          openingCustomerBalances: 0,
          allTimeCreditSales: 0,
          allTimeExtraLedgerCredits: 0,
          allTimeManualQarz: 0,
          totalCreditGivenAllDays: 0,
          allTimeLedgerRecoveries: 0,
          allTimeManualRecoveries: 0,
          totalCreditRecoveredAllDays: 0,
          previousRemainingCredit: 0,
          todayQarz: creditTodayTotal,
          todayKarazReceive: roundMoney2(cashCreditReceive + accountCreditReceive),
          remainingAllDaysCredit: 0,
        },
      };
    }
  }

  // 9. Compute Running All-Days Credit Total through selectedDateIso (for both today & previous saved dates)
  const openingCustomerBalances = roundMoney2(
    (params.customers || []).reduce((s, c) => s + Math.max(0, Number(c.previousBalance) || 0), 0)
  );

  let allTimeCreditSales = 0;
  for (const tx of dedupedSales) {
    const txDate = parseAnyDateToIso(tx.dateTime);
    if (txDate && txDate > selectedDateIso) continue;
    allTimeCreditSales += getSaleCashAndCreditSplit(tx, ledgerCreditByInvoice).creditPart;
  }
  allTimeCreditSales = roundMoney2(allTimeCreditSales);

  let allTimeExtraLedgerCredits = 0;
  let allTimeLedgerRecoveries = 0;
  for (const le of dedupedLedgers) {
    const leDate = parseAnyDateToIso(le.date || le.createdAt);
    if (leDate && leDate > selectedDateIso) continue;
    const creditAmt = Math.max(0, Number(le.credit) || 0);
    if (creditAmt > 0) {
      const invRef =
        le.invoiceNumber?.trim().toLowerCase() ||
        (le.id?.startsWith('LED-SALE-') ? le.id.slice('LED-SALE-'.length).trim().toLowerCase() : '');
      if (!invRef || !posCreditInvoiceNumbers.has(invRef)) {
        allTimeExtraLedgerCredits += creditAmt;
      }
    }
    const debitAmt = Math.max(0, Number(le.debit) || 0);
    if (debitAmt > 0) {
      allTimeLedgerRecoveries += debitAmt;
    }
  }
  allTimeExtraLedgerCredits = roundMoney2(allTimeExtraLedgerCredits);
  allTimeLedgerRecoveries = roundMoney2(allTimeLedgerRecoveries);

  let allTimeManualQarz = 0;
  let allTimeManualRecoveries = 0;
  for (const [dayKey, day] of Object.entries(store.days)) {
    const dIso = parseAnyDateToIso(day.dateIso || dayKey) || dayKey;
    if (dIso && dIso > selectedDateIso) continue;
    for (const mq of day.manualQarz || []) {
      allTimeManualQarz += Math.max(0, Number(mq.amount) || 0);
    }
    for (const mr of day.manualKarazReceive || []) {
      allTimeManualRecoveries += Math.max(0, Number(mr.amount) || 0);
    }
  }
  allTimeManualQarz = roundMoney2(allTimeManualQarz);
  allTimeManualRecoveries = roundMoney2(allTimeManualRecoveries);

  const totalCreditGivenAllDays = roundMoney2(
    openingCustomerBalances + allTimeCreditSales + allTimeExtraLedgerCredits + allTimeManualQarz
  );
  const totalCreditRecoveredAllDays = roundMoney2(
    allTimeLedgerRecoveries + allTimeManualRecoveries
  );
  const remainingAllDaysCredit = roundMoney2(
    totalCreditGivenAllDays - totalCreditRecoveredAllDays
  );

  const fallback = selectedResult!;
  const previousRemainingCredit = roundMoney2(
    remainingAllDaysCredit - fallback.hisab.creditTodayTotal + fallback.allDaysCredit.todayKarazReceive
  );

  fallback.allDaysCredit = {
    openingCustomerBalances,
    allTimeCreditSales,
    allTimeExtraLedgerCredits,
    allTimeManualQarz,
    totalCreditGivenAllDays,
    allTimeLedgerRecoveries,
    allTimeManualRecoveries,
    totalCreditRecoveredAllDays,
    previousRemainingCredit,
    todayQarz: fallback.hisab.creditTodayTotal,
    todayKarazReceive: fallback.allDaysCredit.todayKarazReceive,
    remainingAllDaysCredit,
  };

  return fallback;
}

export function getWalletAndBankNames(store?: DetailsDailyHisabStore): {
  walletName: string;
  bankName: string;
} {
  const normalized = normalizeDetailsDailyHisabStore(store);
  const walletName =
    normalized.accounts.find((a) => a.id === 'easypaisa' || a.kind === 'easypaisa')?.name ||
    'Mobile Wallet';
  const bankName =
    normalized.accounts.find((a) => a.id === 'bank' || a.kind === 'bank')?.name || 'Bank';
  return { walletName, bankName };
}

export function renameAccountByIdInStore(
  store: DetailsDailyHisabStore | undefined,
  accountId: string,
  nextName: string
): DetailsDailyHisabStore {
  const normalized = normalizeDetailsDailyHisabStore(store);
  const clean = nextName.trim();
  if (!clean) return normalized;
  return {
    ...normalized,
    accounts: normalized.accounts.map((a) =>
      a.id === accountId ? { ...a, name: clean } : a
    ),
    updatedAt: new Date().toISOString(),
  };
}

export function renameWalletAccountInStore(
  store: DetailsDailyHisabStore | undefined,
  nextWalletName: string
): DetailsDailyHisabStore {
  const normalized = normalizeDetailsDailyHisabStore(store);
  const clean = nextWalletName.trim();
  if (!clean) return normalized;
  return {
    ...normalized,
    accounts: normalized.accounts.map((a) =>
      a.id === 'easypaisa' || a.kind === 'easypaisa' ? { ...a, name: clean } : a
    ),
    updatedAt: new Date().toISOString(),
  };
}

export function renameBankAccountInStore(
  store: DetailsDailyHisabStore | undefined,
  nextBankName: string
): DetailsDailyHisabStore {
  const normalized = normalizeDetailsDailyHisabStore(store);
  const clean = nextBankName.trim();
  if (!clean) return normalized;
  return {
    ...normalized,
    accounts: normalized.accounts.map((a) =>
      a.id === 'bank' || a.kind === 'bank' ? { ...a, name: clean } : a
    ),
    updatedAt: new Date().toISOString(),
  };
}

export function computeMonthBankAndWalletMinus(params: {
  monthPrefix: string; // e.g. "2026-12"
  store?: DetailsDailyHisabStore;
  transactions: SaleTransaction[];
  customerLedgerEntries: CustomerLedgerEntry[];
  purchases?: PurchaseTransaction[];
  expenses?: ExpenseEntry[];
}): Record<
  string,
  {
    walletMinus: number;
    bankMinus: number;
    kitchenTotal: number;
    walletBalance: number;
    bankBalance: number;
    cashTransfersIn: number;
    bankCashReceived: number;
    easypaisaCashReceived: number;
    otherTransfersIntoCash: number;
    isWalletManual: boolean;
    isBankManual: boolean;
  }
> {
  const store = normalizeDetailsDailyHisabStore(params.store);
  const [yrStr, moStr] = params.monthPrefix.split('-');
  const yrNum = parseInt(yrStr, 10) || new Date().getFullYear();
  const moNum = parseInt(moStr, 10) || new Date().getMonth() + 1;
  const daysInMonth = new Date(yrNum, moNum, 0).getDate();
  const endOfMonthIso = `${yrNum}-${String(moNum).padStart(2, '0')}-${String(daysInMonth).padStart(2, '0')}`;
  const startOfMonthIso = `${yrNum}-${String(moNum).padStart(2, '0')}-01`;

  const collectAccountDays = new Map<
    string,
    {
      accountsSummary: Record<string, ComputedAccountDaySummary>;
      transfers: DetailsTransferRow[];
      kitchenTotal?: number;
      cashTransfersIn?: number;
      hisab?: ComputedDailyHisabSummaryRows;
    }
  >();

  computeDetailsDailyHisabForDate({
    selectedDateIso: endOfMonthIso,
    store,
    transactions: params.transactions || [],
    purchases: params.purchases || [],
    customers: [],
    customerLedgerEntries: params.customerLedgerEntries || [],
    expenses: params.expenses || [],
    collectAccountDays,
  });

  // Seed carried-forward Wallet & Bank balances immediately prior to day 1 of the month
  let runningWalletBal = roundMoney2(
    Number(store.accounts.find((a) => a.id === 'easypaisa')?.initialOpeningBalance) || 0
  );
  let runningBankBal = roundMoney2(
    Number(store.accounts.find((a) => a.id === 'bank')?.initialOpeningBalance) || 0
  );

  const sortedCollected = Array.from(collectAccountDays.keys()).sort();
  for (const dIso of sortedCollected) {
    if (dIso >= startOfMonthIso) break;
    const dayData = collectAccountDays.get(dIso);
    if (!dayData) continue;
    if (dayData.accountsSummary['easypaisa']) {
      runningWalletBal = dayData.accountsSummary['easypaisa'].currentBalance;
    }
    if (dayData.accountsSummary['bank']) {
      runningBankBal = dayData.accountsSummary['bank'].currentBalance;
    }
  }

  const result: Record<
    string,
    {
      walletMinus: number;
      bankMinus: number;
      kitchenTotal: number;
      walletBalance: number;
      bankBalance: number;
      cashTransfersIn: number;
      bankCashReceived: number;
      easypaisaCashReceived: number;
      otherTransfersIntoCash: number;
      isWalletManual: boolean;
      isBankManual: boolean;
    }
  > = {};

  for (let day = 1; day <= daysInMonth; day++) {
    const dIso = `${yrNum}-${String(moNum).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const dayData = collectAccountDays.get(dIso);

    if (dayData) {
      const ep = dayData.accountsSummary['easypaisa'];
      const bk = dayData.accountsSummary['bank'];
      if (ep) runningWalletBal = ep.currentBalance;
      if (bk) runningBankBal = bk.currentBalance;

      result[dIso] = {
        walletMinus: ep ? ep.dailyMinusAmount : 0,
        bankMinus: bk ? bk.dailyMinusAmount : 0,
        kitchenTotal: roundMoney2(dayData.kitchenTotal || 0),
        walletBalance: roundMoney2(runningWalletBal),
        bankBalance: roundMoney2(runningBankBal),
        cashTransfersIn: roundMoney2(dayData.cashTransfersIn || 0),
        bankCashReceived: roundMoney2(dayData.hisab?.bankCashReceived || 0),
        easypaisaCashReceived: roundMoney2(dayData.hisab?.easypaisaCashReceived || 0),
        otherTransfersIntoCash: roundMoney2(dayData.hisab?.otherTransfersIntoCash || 0),
        isWalletManual: false,
        isBankManual: false,
      };
    } else {
      result[dIso] = {
        walletMinus: 0,
        bankMinus: 0,
        kitchenTotal: 0,
        walletBalance: roundMoney2(runningWalletBal),
        bankBalance: roundMoney2(runningBankBal),
        cashTransfersIn: 0,
        bankCashReceived: 0,
        easypaisaCashReceived: 0,
        otherTransfersIntoCash: 0,
        isWalletManual: false,
        isBankManual: false,
      };
    }
  }

  return result;
}

export interface AccountHistoryEntry {
  id: string;
  dateIso: string;
  formattedDate: string;
  accountId: string;
  source: ComputedAccountLedgerRow['source'];
  details: string;
  notes?: string;
  createdBy?: string;
  createdAt?: string;
  received: number;
  paid: number;
  balanceDelta: number;
  runningBalance: number;
  transferId?: string;
  rawManual?: DetailsAccountTxRow;
  rawTransfer?: DetailsTransferRow;
}

export interface AccountLedgerTransferEntry {
  id: string;
  dateIso: string;
  formattedDate: string;
  fromAccountId: 'cash' | string;
  fromLabel: string;
  toAccountId: 'cash' | string;
  toLabel: string;
  amount: number;
  details?: string;
  createdBy?: string;
  rawTransfer: DetailsTransferRow;
}

export interface AccountLedgerSnapshot {
  account: DetailsAccountDefinition;
  initialOpeningBalance: number;
  totalReceived: number;
  totalPaid: number;
  totalPlus: number;
  totalMinus: number;
  currentBalance: number;
  entries: AccountHistoryEntry[];
  balanceBeforeDate: Record<string, number>;
}

export function computeAccountLedgerSnapshots(params: {
  store: DetailsDailyHisabStore;
  transactions: SaleTransaction[];
  purchases: PurchaseTransaction[];
  customers: Customer[];
  customerLedgerEntries: CustomerLedgerEntry[];
  expenses: ExpenseEntry[];
}): {
  accounts: Record<string, AccountLedgerSnapshot>;
  accountOrder: string[];
  transfers: AccountLedgerTransferEntry[];
  sortedDates: string[];
} {
  const store = normalizeDetailsDailyHisabStore(params.store);
  const todayIso = getLocalTodayIso();
  const dateCandidates = new Set<string>([todayIso]);

  for (const k of Object.keys(store.days)) {
    const d = parseAnyDateToIso(k);
    if (d) dateCandidates.add(d);
  }
  for (const tx of params.transactions || []) {
    const d = parseAnyDateToIso(tx?.dateTime);
    if (d) dateCandidates.add(d);
  }
  for (const p of params.purchases || []) {
    const d = parseAnyDateToIso(p?.purchaseDate || p?.entryDate || p?.createdAt);
    if (d) dateCandidates.add(d);
  }
  for (const le of params.customerLedgerEntries || []) {
    const d = parseAnyDateToIso(le?.date || le?.createdAt);
    if (d) dateCandidates.add(d);
  }
  for (const ex of params.expenses || []) {
    const d = parseAnyDateToIso(ex?.date || ex?.createdAt);
    if (d) dateCandidates.add(d);
  }

  const allDatesSorted = Array.from(dateCandidates).sort();
  const maxDateIso = allDatesSorted[allDatesSorted.length - 1] || todayIso;

  const collectAccountDays = new Map<
    string,
    { accountsSummary: Record<string, ComputedAccountDaySummary>; transfers: DetailsTransferRow[] }
  >();

  computeDetailsDailyHisabForDate({
    selectedDateIso: maxDateIso,
    store,
    transactions: params.transactions,
    purchases: params.purchases,
    customers: params.customers,
    customerLedgerEntries: params.customerLedgerEntries,
    expenses: params.expenses,
    collectAccountDays,
  });

  const sortedCollectedDates = Array.from(collectAccountDays.keys()).sort();
  const snapshots: Record<string, AccountLedgerSnapshot> = {};
  const allTransfers: AccountLedgerTransferEntry[] = [];

  const resolveAccountLabel = (acctId: string) => {
    if (acctId === 'cash') return 'Cash';
    return store.accounts.find((a) => a.id === acctId)?.name || acctId;
  };

  for (const dateIso of sortedCollectedDates) {
    const dayData = collectAccountDays.get(dateIso);
    if (!dayData) continue;
    for (const tr of dayData.transfers || []) {
      const amt = roundMoney2(Math.max(0, Number(tr.amount) || 0));
      if (amt <= 0 || tr.fromAccountId === tr.toAccountId) continue;
      allTransfers.push({
        id: tr.id,
        dateIso,
        formattedDate: formatReadableDateFromIso(dateIso),
        fromAccountId: tr.fromAccountId,
        fromLabel: resolveAccountLabel(tr.fromAccountId),
        toAccountId: tr.toAccountId,
        toLabel: resolveAccountLabel(tr.toAccountId),
        amount: amt,
        details: tr.details,
        createdBy: tr.createdBy,
        rawTransfer: tr,
      });
    }
  }

  for (const acct of store.accounts) {
    const initialOpening = roundMoney2(Number(acct.initialOpeningBalance) || 0);
    let runningBal = initialOpening;
    let totalReceived = 0;
    let totalPaid = 0;
    let totalPlus = 0;
    let totalMinus = 0;
    const entries: AccountHistoryEntry[] = [];
    const balanceBeforeDate: Record<string, number> = {};

    for (const dateIso of sortedCollectedDates) {
      const daySummary = collectAccountDays.get(dateIso)?.accountsSummary?.[acct.id];
      const dayTransfers = collectAccountDays.get(dateIso)?.transfers || [];
      if (daySummary?.isOpeningManual) {
        runningBal = roundMoney2(daySummary.openingBalance);
      }
      balanceBeforeDate[dateIso] = roundMoney2(runningBal);

      if (!daySummary) continue;
      const formattedDate = formatReadableDateFromIso(dateIso);

      for (const row of daySummary.rows) {
        const rec = roundMoney2(Math.max(0, Number(row.received) || 0));
        const paid = roundMoney2(Math.max(0, Number(row.paid) || 0));
        const delta = roundMoney2(Number(row.balanceDelta) || 0);
        totalReceived = roundMoney2(totalReceived + rec);
        totalPaid = roundMoney2(totalPaid + paid);
        if (delta > 0) totalPlus = roundMoney2(totalPlus + delta);
        else if (delta < 0) totalMinus = roundMoney2(totalMinus + Math.abs(delta));
        runningBal = roundMoney2(runningBal + delta);

        let transferId: string | undefined;
        let rawTransfer: DetailsTransferRow | undefined;
        if (row.source === 'transfer_in' || row.source === 'transfer_out') {
          transferId = row.id.replace(/-(in|out)$/, '');
          rawTransfer = dayTransfers.find((t) => t.id === transferId);
        }

        entries.push({
          id: `${dateIso}__${row.id}`,
          dateIso,
          formattedDate,
          accountId: acct.id,
          source: row.source,
          details: row.details,
          notes: row.notes,
          createdBy: row.createdBy || rawTransfer?.createdBy || row.rawManual?.createdBy,
          createdAt: row.createdAt || rawTransfer?.createdAt || row.rawManual?.createdAt,
          received: rec,
          paid,
          balanceDelta: delta,
          runningBalance: runningBal,
          transferId,
          rawManual: row.rawManual,
          rawTransfer,
        });
      }
    }

    snapshots[acct.id] = {
      account: acct,
      initialOpeningBalance: initialOpening,
      totalReceived,
      totalPaid,
      totalPlus,
      totalMinus,
      currentBalance: roundMoney2(runningBal),
      entries,
      balanceBeforeDate,
    };
  }

  return {
    accounts: snapshots,
    accountOrder: store.accounts.map((a) => a.id),
    transfers: allTransfers,
    sortedDates: sortedCollectedDates,
  };
}

export interface PeriodDailyHisabDayRow {
  dateIso: string;
  formattedDate: string;
  displayDate: string;
  dayName: string;
  openingCash: number;
  isOpeningCashManual: boolean;
  todaySale: number;
  creditRecovery: number;
  bankRecovery: number;
  easypaisaReceived: number;
  totalCash: number;
  purchase: number;
  creditUdhaar: number;
  easypaisaPaid: number;
  bankPaid: number;
  expenses: number;
  kitchen: number;
  reCash: number;
  pCash: number;
  hasPCashEntered: boolean;
  extra: number;
  transfersIntoCash: number;
  transfersOutOfCash: number;
  bankBalance: number;
  easypaisaBalance: number;
  details: string;
}

export interface ComputedDailyHisabPeriodSummary {
  periodType: 'month' | 'year';
  periodKey: string;
  periodLabel: string;
  rows: PeriodDailyHisabDayRow[];
  openingCashStart: number;
  todaySaleTotal: number;
  creditRecoveryTotal: number;
  bankRecoveryTotal: number;
  easypaisaReceivedTotal: number;
  totalCashEnd: number;
  purchaseTotal: number;
  creditUdhaarTotal: number;
  easypaisaPaidTotal: number;
  bankPaidTotal: number;
  expensesTotal: number;
  kitchenTotal: number;
  reCashEnd: number;
  pCashEnd: number;
  extraTotal: number;
  bankBalanceEnd: number;
  easypaisaBalanceEnd: number;
  activeDaysCount: number;
}

export function computeDailyHisabPeriodSummary(params: {
  periodType: 'month' | 'year';
  year: number;
  month?: number; // 1..12 when periodType === 'month'
  store?: DetailsDailyHisabStore;
  transactions: SaleTransaction[];
  purchases: PurchaseTransaction[];
  customers: Customer[];
  customerLedgerEntries: CustomerLedgerEntry[];
  expenses: ExpenseEntry[];
}): ComputedDailyHisabPeriodSummary {
  const store = normalizeDetailsDailyHisabStore(params.store);
  const yr = Math.max(1990, Math.min(2150, Number(params.year) || new Date().getFullYear()));
  const mo = params.month ? Math.max(1, Math.min(12, Number(params.month))) : 12;
  const endDay = params.periodType === 'month' ? new Date(yr, mo, 0).getDate() : 31;
  const startIso =
    params.periodType === 'month'
      ? `${yr}-${String(mo).padStart(2, '0')}-01`
      : `${yr}-01-01`;
  const endIso =
    params.periodType === 'month'
      ? `${yr}-${String(mo).padStart(2, '0')}-${String(endDay).padStart(2, '0')}`
      : `${yr}-12-31`;

  const collectAccountDays = new Map<
    string,
    {
      accountsSummary: Record<string, ComputedAccountDaySummary>;
      transfers: DetailsTransferRow[];
      kitchenTotal?: number;
      cashTransfersIn?: number;
      hisab?: ComputedDailyHisabSummaryRows;
    }
  >();

  computeDetailsDailyHisabForDate({
    selectedDateIso: endIso,
    store,
    transactions: params.transactions || [],
    purchases: params.purchases || [],
    customers: params.customers || [],
    customerLedgerEntries: params.customerLedgerEntries || [],
    expenses: params.expenses || [],
    collectAccountDays,
  });

  // Track running Opening Cash (from prior P Cash) & running Bank/Wallet balances strictly chronologically
  let runningOpeningCash = 0;
  let runningBankBal = roundMoney2(
    Number(store.accounts.find((a) => a.id === 'bank')?.initialOpeningBalance) || 0
  );
  let runningWalletBal = roundMoney2(
    Number(store.accounts.find((a) => a.id === 'easypaisa')?.initialOpeningBalance) || 0
  );

  const sortedAll = Array.from(collectAccountDays.keys()).sort();
  for (const dIso of sortedAll) {
    if (dIso >= startIso) break;
    const item = collectAccountDays.get(dIso);
    if (!item) continue;
    if (item.hisab?.hasPCashEntered) {
      runningOpeningCash = item.hisab.pCash;
    }
    if (item.accountsSummary['bank']) {
      runningBankBal = item.accountsSummary['bank'].currentBalance;
    }
    if (item.accountsSummary['easypaisa']) {
      runningWalletBal = item.accountsSummary['easypaisa'].currentBalance;
    }
  }

  const targetDates: string[] = [];
  if (params.periodType === 'month') {
    for (let d = 1; d <= endDay; d++) {
      targetDates.push(`${yr}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
    }
  } else {
    for (const dIso of sortedAll) {
      if (dIso >= startIso && dIso <= endIso) {
        targetDates.push(dIso);
      }
    }
  }

  const rows: PeriodDailyHisabDayRow[] = [];
  let todaySaleTotal = 0;
  let creditRecoveryTotal = 0;
  let bankRecoveryTotal = 0;
  let easypaisaReceivedTotal = 0;
  let purchaseTotal = 0;
  let creditUdhaarTotal = 0;
  let easypaisaPaidTotal = 0;
  let bankPaidTotal = 0;
  let expensesTotal = 0;
  let kitchenTotal = 0;
  let extraTotal = 0;
  let activeDaysCount = 0;

  for (const dIso of targetDates) {
    const parts = dIso.split('-');
    const displayDate = `${parts[2]}/${parts[1]}/${parts[0]}`;
    const collected = collectAccountDays.get(dIso);
    const dayRec = store.days[dIso];

    let row: PeriodDailyHisabDayRow;
    if (collected?.hisab) {
      const h = collected.hisab;
      if (collected.accountsSummary['bank']) {
        runningBankBal = collected.accountsSummary['bank'].currentBalance;
      }
      if (collected.accountsSummary['easypaisa']) {
        runningWalletBal = collected.accountsSummary['easypaisa'].currentBalance;
      }
      row = {
        dateIso: dIso,
        formattedDate: formatReadableDateFromIso(dIso),
        displayDate,
        dayName: getDayNameFromIso(dIso),
        openingCash: h.openingCash,
        isOpeningCashManual: h.isOpeningCashManual,
        todaySale: h.todaySale,
        creditRecovery: h.creditReceive,
        bankRecovery: h.bankRecovery,
        easypaisaReceived: h.easypaisaReceived,
        totalCash: h.totalCash,
        purchase: h.cashPurchase,
        creditUdhaar: h.creditTodayTotal,
        easypaisaPaid: h.easypaisaPaid,
        bankPaid: h.bankPaid,
        expenses: h.cashExpenses,
        kitchen: h.kitchen,
        reCash: h.reCash,
        pCash: h.pCash,
        hasPCashEntered: h.hasPCashEntered,
        extra: h.extra,
        transfersIntoCash: h.transfersIntoCash,
        transfersOutOfCash: h.transfersOutOfCash,
        bankBalance: roundMoney2(runningBankBal),
        easypaisaBalance: roundMoney2(runningWalletBal),
        details: dayRec?.notes || '',
      };
      if (h.hasPCashEntered) {
        runningOpeningCash = h.pCash;
      }
    } else {
      const opening = roundMoney2(runningOpeningCash);
      row = {
        dateIso: dIso,
        formattedDate: formatReadableDateFromIso(dIso),
        displayDate,
        dayName: getDayNameFromIso(dIso),
        openingCash: opening,
        isOpeningCashManual: false,
        todaySale: 0,
        creditRecovery: 0,
        bankRecovery: 0,
        easypaisaReceived: 0,
        totalCash: opening,
        purchase: 0,
        creditUdhaar: 0,
        easypaisaPaid: 0,
        bankPaid: 0,
        expenses: 0,
        kitchen: 0,
        reCash: opening,
        pCash: 0,
        hasPCashEntered: false,
        extra: 0,
        transfersIntoCash: 0,
        transfersOutOfCash: 0,
        bankBalance: roundMoney2(runningBankBal),
        easypaisaBalance: roundMoney2(runningWalletBal),
        details: dayRec?.notes || '',
      };
    }

    const hasActivity =
      row.todaySale > 0 ||
      row.creditRecovery > 0 ||
      row.bankRecovery > 0 ||
      row.easypaisaReceived > 0 ||
      row.purchase > 0 ||
      row.creditUdhaar > 0 ||
      row.easypaisaPaid > 0 ||
      row.bankPaid > 0 ||
      row.expenses > 0 ||
      row.kitchen > 0 ||
      row.hasPCashEntered ||
      row.isOpeningCashManual ||
      row.transfersIntoCash > 0 ||
      row.transfersOutOfCash > 0;

    if (hasActivity) activeDaysCount++;

    todaySaleTotal = roundMoney2(todaySaleTotal + row.todaySale);
    creditRecoveryTotal = roundMoney2(creditRecoveryTotal + row.creditRecovery);
    bankRecoveryTotal = roundMoney2(bankRecoveryTotal + row.bankRecovery);
    easypaisaReceivedTotal = roundMoney2(easypaisaReceivedTotal + row.easypaisaReceived);
    purchaseTotal = roundMoney2(purchaseTotal + row.purchase);
    creditUdhaarTotal = roundMoney2(creditUdhaarTotal + row.creditUdhaar);
    easypaisaPaidTotal = roundMoney2(easypaisaPaidTotal + row.easypaisaPaid);
    bankPaidTotal = roundMoney2(bankPaidTotal + row.bankPaid);
    expensesTotal = roundMoney2(expensesTotal + row.expenses);
    kitchenTotal = roundMoney2(kitchenTotal + row.kitchen);
    extraTotal = roundMoney2(extraTotal + row.extra);

    rows.push(row);
  }

  const monthNames = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ];
  const periodKey =
    params.periodType === 'month' ? `${yr}-${String(mo).padStart(2, '0')}` : `${yr}`;
  const periodLabel =
    params.periodType === 'month' ? `${monthNames[mo - 1]} ${yr}` : `Year ${yr}`;

  const firstRow = rows[0];
  const lastRow = rows[rows.length - 1];

  return {
    periodType: params.periodType,
    periodKey,
    periodLabel,
    rows,
    openingCashStart: firstRow ? firstRow.openingCash : 0,
    todaySaleTotal,
    creditRecoveryTotal,
    bankRecoveryTotal,
    easypaisaReceivedTotal,
    totalCashEnd: lastRow ? lastRow.totalCash : 0,
    purchaseTotal,
    creditUdhaarTotal,
    easypaisaPaidTotal,
    bankPaidTotal,
    expensesTotal,
    kitchenTotal,
    reCashEnd: lastRow ? lastRow.reCash : 0,
    pCashEnd: lastRow ? lastRow.pCash : 0,
    extraTotal,
    bankBalanceEnd: lastRow ? lastRow.bankBalance : runningBankBal,
    easypaisaBalanceEnd: lastRow ? lastRow.easypaisaBalance : runningWalletBal,
    activeDaysCount,
  };
}

/**
 * Sets or updates the cash-withdrawal total ("Bank Received" or "Easypaisa Received")
 * for a specific date cleanly inside DetailsDailyHisabStore.transfers without creating
 * duplicate transfers. Setting amount <= 0 removes matching transfers and reverses
 * previous ledger & cash effects cleanly.
 */
export function setAccountCashReceivedForDate(
  store: DetailsDailyHisabStore | undefined,
  params: {
    dateIso: string;
    fromAccountId: 'bank' | 'easypaisa';
    totalAmount: number;
    details?: string;
    createdBy?: string;
  }
): DetailsDailyHisabStore {
  const normalized = normalizeDetailsDailyHisabStore(store);
  const dateIso = parseAnyDateToIso(params.dateIso) || params.dateIso;
  const fromAccountId = params.fromAccountId;
  const targetAmt = roundMoney2(Math.max(0, Number(params.totalAmount) || 0));
  const accountName =
    normalized.accounts.find((a) => a.id === fromAccountId)?.name ||
    (fromAccountId === 'bank' ? 'Bank' : 'Easypaisa');

  const dayRecord = getDayRecord(normalized, dateIso);
  const matching: DetailsTransferRow[] = [];
  const others: DetailsTransferRow[] = [];

  for (const tr of dayRecord.transfers || []) {
    if (tr.fromAccountId === fromAccountId && tr.toAccountId === 'cash') {
      matching.push(tr);
    } else {
      others.push(tr);
    }
  }

  // Handle manual ledger_tx received rows on the same account so editing or clearing 0 always matches exact targetAmt
  let nextAccountTx = [...(dayRecord.accountTransactions || [])];
  let manualRecSum = roundMoney2(
    nextAccountTx.reduce((s, tx) => {
      if (tx.accountId !== fromAccountId) return s;
      const st = String((tx as any).status || '').toLowerCase();
      if (st === 'cancelled' || st === 'void' || st === 'deleted' || (tx as any).deleted === true) {
        return s;
      }
      return s + Math.max(0, Number(tx.received) || 0);
    }, 0)
  );

  if (targetAmt === 0 || targetAmt < manualRecSum) {
    // Scale back or clear manual received amounts first
    if (targetAmt === 0) {
      nextAccountTx = nextAccountTx
        .map((tx) => (tx.accountId === fromAccountId ? { ...tx, received: 0 } : tx))
        .filter((tx) => tx.accountId !== fromAccountId || Number(tx.paid) > 0);
      manualRecSum = 0;
    } else {
      let remaining = targetAmt;
      nextAccountTx = nextAccountTx
        .map((tx) => {
          if (tx.accountId !== fromAccountId || !(Number(tx.received) > 0)) return tx;
          const take = Math.min(remaining, roundMoney2(Number(tx.received) || 0));
          remaining = roundMoney2(remaining - take);
          return { ...tx, received: take };
        })
        .filter((tx) => tx.accountId !== fromAccountId || Number(tx.paid) > 0 || Number(tx.received) > 0);
      manualRecSum = roundMoney2(targetAmt - remaining);
    }
  }

  const transferTargetAmt = roundMoney2(Math.max(0, targetAmt - manualRecSum));
  let nextMatching: DetailsTransferRow[] = [];
  const nowIso = new Date().toISOString();

  if (transferTargetAmt > 0) {
    if (matching.length === 1) {
      nextMatching = [
        {
          ...matching[0],
          amount: transferTargetAmt,
          details:
            params.details?.trim() ||
            matching[0].details ||
            `${accountName} Received (Cash Withdrawal)`,
          createdBy: matching[0].createdBy || params.createdBy,
          createdAt: matching[0].createdAt || nowIso,
          source: fromAccountId === 'bank' ? 'bank_received' : 'easypaisa_received',
        },
      ];
    } else if (matching.length > 1) {
      const priorSum = roundMoney2(
        matching.slice(0, -1).reduce((s, t) => s + Math.max(0, Number(t.amount) || 0), 0)
      );
      if (transferTargetAmt > priorSum) {
        const last = matching[matching.length - 1];
        nextMatching = [
          ...matching.slice(0, -1),
          {
            ...last,
            amount: roundMoney2(transferTargetAmt - priorSum),
          },
        ];
      } else {
        nextMatching = [
          {
            id: `${fromAccountId === 'bank' ? 'br' : 'epr'}-${dateIso}-${Date.now().toString(36)}`,
            fromAccountId,
            toAccountId: 'cash',
            amount: transferTargetAmt,
            details: params.details?.trim() || `${accountName} Received (Cash Withdrawal)`,
            createdBy: params.createdBy,
            createdAt: nowIso,
            source: fromAccountId === 'bank' ? 'bank_received' : 'easypaisa_received',
          },
        ];
      }
    } else {
      nextMatching = [
        {
          id: `${fromAccountId === 'bank' ? 'br' : 'epr'}-${dateIso}-${Date.now().toString(36)}`,
          fromAccountId,
          toAccountId: 'cash',
          amount: transferTargetAmt,
          details: params.details?.trim() || `${accountName} Received (Cash Withdrawal)`,
          createdBy: params.createdBy,
          createdAt: nowIso,
          source: fromAccountId === 'bank' ? 'bank_received' : 'easypaisa_received',
        },
      ];
    }
  }

  const nextDay: DetailsDailyHisabDayRecord = {
    ...dayRecord,
    dateIso,
    accountTransactions: nextAccountTx,
    transfers: [...others, ...nextMatching],
    ...(fromAccountId === 'bank'
      ? { legacyBankReceivedMigrated: true }
      : { legacyEasypaisaReceivedMigrated: true }),
    updatedAt: nowIso,
  };

  return {
    ...normalized,
    days: {
      ...normalized.days,
      [dateIso]: nextDay,
    },
    updatedAt: nowIso,
  };
}

/**
 * Migrates any pre-existing legacy Main Daily Hisab Bank Received / Easypaisa Received
 * values once into DetailsDailyHisabStore.transfers so old records work seamlessly without duplicates.
 */
export function reconcileLegacyHisabReceivedIntoStore(
  legacyHisab: Record<string, Record<string, Partial<DailyHisabRow> & { bankReceived?: number }>> | undefined,
  detailsStore: DetailsDailyHisabStore | undefined
): { store: DetailsDailyHisabStore; changed: boolean } {
  const normalized = normalizeDetailsDailyHisabStore(detailsStore);
  if (!legacyHisab || typeof legacyHisab !== 'object') {
    return { store: normalized, changed: false };
  }

  let changed = false;
  const nextDays = { ...normalized.days };

  for (const monthObj of Object.values(legacyHisab)) {
    if (!monthObj || typeof monthObj !== 'object') continue;
    for (const [rawDateKey, row] of Object.entries(monthObj)) {
      if (!row || typeof row !== 'object') continue;
      const dateIso = parseAnyDateToIso(row.dateIso || rawDateKey) || rawDateKey;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateIso)) continue;

      const legacyBank = roundMoney2(
        Math.max(0, Number(row.bankReceived ?? row.bankRecovery ?? 0) || 0)
      );
      const legacyEp = roundMoney2(
        Math.max(0, Number(row.easypaisaReceived ?? 0) || 0)
      );
      if (legacyBank <= 0 && legacyEp <= 0) continue;

      const curDay = nextDays[dateIso] || createEmptyDayRecord(dateIso);
      if (curDay.isLocked) continue;
      let dayTransfers = [...(curDay.transfers || [])];
      let dayChanged = false;
      let bankMigrated = Boolean(curDay.legacyBankReceivedMigrated);
      let epMigrated = Boolean(curDay.legacyEasypaisaReceivedMigrated);

      if (legacyBank > 0 && !bankMigrated) {
        const hasBankTransfer = dayTransfers.some(
          (t) => t.fromAccountId === 'bank' && t.toAccountId === 'cash' && Number(t.amount) > 0
        );
        if (!hasBankTransfer) {
          dayTransfers.push({
            id: `tr-mig-bank-${dateIso}`,
            fromAccountId: 'bank',
            toAccountId: 'cash',
            amount: legacyBank,
            details: 'Bank Received (Cash Withdrawal)',
            createdAt: new Date().toISOString(),
            source: 'bank_received',
          });
        }
        bankMigrated = true;
        dayChanged = true;
      }

      if (legacyEp > 0 && !epMigrated) {
        const hasEpTransfer = dayTransfers.some(
          (t) => t.fromAccountId === 'easypaisa' && t.toAccountId === 'cash' && Number(t.amount) > 0
        );
        if (!hasEpTransfer) {
          dayTransfers.push({
            id: `tr-mig-ep-${dateIso}`,
            fromAccountId: 'easypaisa',
            toAccountId: 'cash',
            amount: legacyEp,
            details: 'Easypaisa Received (Cash Withdrawal)',
            createdAt: new Date().toISOString(),
            source: 'easypaisa_received',
          });
        }
        epMigrated = true;
        dayChanged = true;
      }

      if (dayChanged) {
        changed = true;
        nextDays[dateIso] = {
          ...curDay,
          dateIso,
          transfers: dayTransfers,
          legacyBankReceivedMigrated: bankMigrated,
          legacyEasypaisaReceivedMigrated: epMigrated,
        };
      }
    }
  }

  if (!changed) {
    return { store: normalized, changed: false };
  }

  return {
    store: {
      ...normalized,
      days: nextDays,
      updatedAt: new Date().toISOString(),
    },
    changed: true,
  };
}

/**
 * Mirrors Bank Received (bank->cash transfers + Bank Ledger Received (−))
 * and Easypaisa Received (easypaisa->cash transfers + Easypaisa Ledger Received (−))
 * totals from DetailsDailyHisabStore into Main Daily Hisab records for persistence.
 */
export function syncLegacyHisabFromDetailsTransfers(
  legacyHisab: Record<string, Record<string, Partial<DailyHisabRow> & { bankReceived?: number }>> | undefined,
  detailsStore: DetailsDailyHisabStore,
  dateIsoList?: string[]
): {
  nextHisab: Record<string, Record<string, Partial<DailyHisabRow> & { bankReceived?: number }>>;
  changed: boolean;
} {
  const base: Record<string, Record<string, Partial<DailyHisabRow> & { bankReceived?: number }>> = {
    ...(legacyHisab || {}),
  };
  const targetDates = dateIsoList && dateIsoList.length > 0 ? dateIsoList : Object.keys(detailsStore.days || {});
  let changed = false;

  for (const dIso of targetDates) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dIso)) continue;
    const mKey = dIso.slice(0, 7);
    const day = detailsStore.days?.[dIso];
    const bankTransferSum = (day?.transfers || []).reduce(
      (s, t) => s + (t.fromAccountId === 'bank' && t.toAccountId === 'cash' ? Math.max(0, Number(t.amount) || 0) : 0),
      0
    );
    const bankLedgerRecSum = (day?.accountTransactions || []).reduce((s, tx) => {
      if (tx.accountId !== 'bank') return s;
      const st = String((tx as any).status || '').toLowerCase();
      if (st === 'cancelled' || st === 'void' || st === 'deleted' || (tx as any).deleted === true) return s;
      return s + Math.max(0, Number(tx.received) || 0);
    }, 0);
    const bankSum = roundMoney2(bankTransferSum + bankLedgerRecSum);

    const epTransferSum = (day?.transfers || []).reduce(
      (s, t) => s + (t.fromAccountId === 'easypaisa' && t.toAccountId === 'cash' ? Math.max(0, Number(t.amount) || 0) : 0),
      0
    );
    const epLedgerRecSum = (day?.accountTransactions || []).reduce((s, tx) => {
      if (tx.accountId !== 'easypaisa') return s;
      const st = String((tx as any).status || '').toLowerCase();
      if (st === 'cancelled' || st === 'void' || st === 'deleted' || (tx as any).deleted === true) return s;
      return s + Math.max(0, Number(tx.received) || 0);
    }, 0);
    const epSum = roundMoney2(epTransferSum + epLedgerRecSum);

    const monthObj = base[mKey] || {};
    const existingRow = monthObj[dIso];
    if ((existingRow as any)?.isLocked || (existingRow as any)?.isSaved) continue;
    const prevBank = roundMoney2(Number(existingRow?.bankReceived ?? existingRow?.bankRecovery ?? 0) || 0);
    const prevEp = roundMoney2(Number(existingRow?.easypaisaReceived ?? 0) || 0);

    if (prevBank !== bankSum || prevEp !== epSum) {
      changed = true;
      base[mKey] = {
        ...monthObj,
        [dIso]: {
          ...(existingRow || {}),
          bankReceived: bankSum,
          bankRecovery: bankSum,
          easypaisaReceived: epSum,
        },
      };
    }
  }

  return { nextHisab: base, changed };
}

// ============================================================================
// UNIFIED 12-CATEGORY TRANSACTION LEDGER & MULTI-DAY HISTORY
// ============================================================================

export const UNIFIED_HISAB_CATEGORIES = [
  'Opening Cash',
  'Today Sale',
  'Credit Recovery',
  'Bank Received',
  'Easypaisa Received',
  'Bank Paid',
  'Easypaisa Paid',
  'Purchase',
  'Credit (New)',
  'Kitchen',
  'Expenses',
  'Other Payments',
] as const;

export type UnifiedHisabTransactionCategory = (typeof UNIFIED_HISAB_CATEGORIES)[number];

export interface UnifiedHisabTransactionRow {
  id: string;
  dateIso: string;
  formattedDate: string;
  formattedTime: string;
  timestampMs: number;
  category: UnifiedHisabTransactionCategory;
  direction: 'received' | 'paid' | 'neutral';
  description: string;
  amount: number;
  transactionType: string;
  staffName: string;
  sourcePage: string;
}

function parseTimestampMs(rawIso: string | undefined, fallbackDateIso: string): number {
  if (rawIso) {
    const parsed = new Date(rawIso);
    if (!isNaN(parsed.getTime())) return parsed.getTime();
  }
  const parts = fallbackDateIso.split('-').map(Number);
  if (parts.length === 3 && parts.every((n) => Number.isFinite(n))) {
    return new Date(parts[0], parts[1] - 1, parts[2], 0, 0, 0).getTime();
  }
  return 0;
}

export function computeUnifiedDailyHisabTransactions(params: {
  store: DetailsDailyHisabStore;
  transactions: SaleTransaction[];
  purchases: PurchaseTransaction[];
  customers: Customer[];
  customerLedgerEntries: CustomerLedgerEntry[];
  expenses: ExpenseEntry[];
  defaultStaffName?: string;
}): {
  rows: UnifiedHisabTransactionRow[];
  availableDates: string[];
} {
  const store = normalizeDetailsDailyHisabStore(params.store);
  const defaultStaff = params.defaultStaffName?.trim() || 'Owner';
  const todayIso = getLocalTodayIso();
  const dedupedSales = deduplicateCompletedSales(params.transactions || []);

  const dateCandidates = new Set<string>([todayIso]);
  for (const k of Object.keys(store.days)) {
    const d = parseAnyDateToIso(k);
    if (d) dateCandidates.add(d);
  }
  for (const tx of dedupedSales) {
    const d = parseAnyDateToIso(tx?.dateTime);
    if (d) dateCandidates.add(d);
  }
  for (const p of params.purchases || []) {
    const d = parseAnyDateToIso(p?.purchaseDate || p?.entryDate || p?.createdAt);
    if (d) dateCandidates.add(d);
  }
  for (const le of params.customerLedgerEntries || []) {
    const d = parseAnyDateToIso(le?.date || le?.createdAt);
    if (d) dateCandidates.add(d);
  }
  for (const ex of params.expenses || []) {
    const d = parseAnyDateToIso(ex?.date || ex?.createdAt);
    if (d) dateCandidates.add(d);
  }

  const allDatesSorted = Array.from(dateCandidates).sort();
  const maxDateIso = allDatesSorted[allDatesSorted.length - 1] || todayIso;

  const collectAccountDays = new Map<
    string,
    {
      accountsSummary: Record<string, ComputedAccountDaySummary>;
      transfers: DetailsTransferRow[];
      kitchenTotal?: number;
      cashTransfersIn?: number;
      hisab?: ComputedDailyHisabSummaryRows;
    }
  >();

  computeDetailsDailyHisabForDate({
    selectedDateIso: maxDateIso,
    store,
    transactions: params.transactions || [],
    purchases: params.purchases || [],
    customers: params.customers || [],
    customerLedgerEntries: params.customerLedgerEntries || [],
    expenses: params.expenses || [],
    collectAccountDays,
  });

  // Pre-index records by date for unified ledger row enrichment
  const customerMap = new Map<string, Customer>();
  for (const c of params.customers || []) {
    if (c?.id) customerMap.set(c.id, c);
  }

  const salesByDate = new Map<string, SaleTransaction[]>();
  for (const tx of dedupedSales) {
    const d = parseAnyDateToIso(tx.dateTime);
    if (!d) continue;
    const arr = salesByDate.get(d) || [];
    arr.push(tx);
    salesByDate.set(d, arr);
  }

  const ledgerCreditByInvoice = new Map<string, number>();
  const dedupedLedgers: CustomerLedgerEntry[] = [];
  const seenLid = new Set<string>();
  for (const le of params.customerLedgerEntries || []) {
    if (!le) continue;
    if (le.id) {
      if (seenLid.has(le.id)) continue;
      seenLid.add(le.id);
    }
    dedupedLedgers.push(le);
    const creditAmt = Math.max(0, Number(le.credit) || 0);
    if (creditAmt > 0) {
      const invRef =
        le.invoiceNumber?.trim().toLowerCase() ||
        (le.id?.startsWith('LED-SALE-') ? le.id.slice('LED-SALE-'.length).trim().toLowerCase() : '');
      if (invRef) {
        ledgerCreditByInvoice.set(invRef, roundMoney2((ledgerCreditByInvoice.get(invRef) || 0) + creditAmt));
      }
    }
  }

  const posCreditInvoiceNumbers = new Set<string>();
  for (const tx of dedupedSales) {
    const sp = getSaleCashAndCreditSplit(tx, ledgerCreditByInvoice);
    if (sp.creditPart > 0 && tx.invoiceNumber) {
      posCreditInvoiceNumbers.add(String(tx.invoiceNumber).trim().toLowerCase());
    }
  }

  const purchasesByDate = new Map<string, PurchaseTransaction[]>();
  const seenPid = new Set<string>();
  for (const p of params.purchases || []) {
    if (!p) continue;
    const st = String(p.status || 'saved').toLowerCase();
    if (st === 'cancelled' || st === 'void' || st === 'deleted' || (p as any).deleted === true) continue;
    const pid = String(p.id || p.purchaseInvoiceNo || '').trim();
    if (pid) {
      if (seenPid.has(pid)) continue;
      seenPid.add(pid);
    }
    const d = parseAnyDateToIso(p.purchaseDate || p.entryDate || p.createdAt);
    if (!d) continue;
    const arr = purchasesByDate.get(d) || [];
    arr.push(p);
    purchasesByDate.set(d, arr);
  }

  const ledgersByDate = new Map<string, CustomerLedgerEntry[]>();
  for (const le of dedupedLedgers) {
    const d = parseAnyDateToIso(le.date || le.createdAt);
    if (!d) continue;
    const arr = ledgersByDate.get(d) || [];
    arr.push(le);
    ledgersByDate.set(d, arr);
  }

  const expensesByDate = new Map<string, ExpenseEntry[]>();
  const seenEid = new Set<string>();
  for (const exp of params.expenses || []) {
    if (!exp) continue;
    const st = String((exp as any).status || '').toLowerCase();
    if (st === 'cancelled' || st === 'void' || st === 'deleted' || (exp as any).deleted === true) continue;
    if (exp.id) {
      if (seenEid.has(exp.id)) continue;
      seenEid.add(exp.id);
    }
    const d = parseAnyDateToIso(exp.date || exp.createdAt);
    if (!d) continue;
    const arr = expensesByDate.get(d) || [];
    arr.push(exp);
    expensesByDate.set(d, arr);
  }

  const walletAcctName = store.accounts.find((a) => a.id === 'easypaisa')?.name || 'Mobile Wallet';
  const bankAcctName = store.accounts.find((a) => a.id === 'bank')?.name || 'Bank';
  const resolveAcctName = (acctId: string): string => {
    if (acctId === 'cash') return 'Cash';
    return store.accounts.find((a) => a.id === acctId)?.name || acctId;
  };

  const rows: UnifiedHisabTransactionRow[] = [];

  for (const dateIso of allDatesSorted) {
    const dayRecord = getDayRecord(store, dateIso);
    const collected = collectAccountDays.get(dateIso);
    const hisab = collected?.hisab;
    const formattedDate = formatReadableDateFromIso(dateIso);

    // 1. Opening Cash
    if (hisab && (hisab.openingCash > 0 || hisab.isOpeningCashManual)) {
      const latestAudit = (dayRecord.openingCashAuditLogs || [])[0];
      const staff = latestAudit?.actorEmail || defaultStaff;
      const timeStr = latestAudit?.timestamp ? formatLocalTimeFromIso(latestAudit.timestamp) : '08:00 AM';
      rows.push({
        id: `uni-open-${dateIso}`,
        dateIso,
        formattedDate,
        formattedTime: timeStr === '-' ? '08:00 AM' : timeStr,
        timestampMs: parseTimestampMs(latestAudit?.timestamp, dateIso),
        category: 'Opening Cash',
        direction: 'received',
        description: hisab.isOpeningCashManual
          ? `Manual Opening Cash${latestAudit?.reason ? ` (${latestAudit.reason})` : ''}`
          : 'Carried Forward Opening Cash (From Prev. Day P Cash)',
        amount: hisab.openingCash,
        transactionType: 'Opening Cash',
        staffName: staff,
        sourcePage: latestAudit?.sourcePage === 'daily_hisab' ? 'Main Daily Hisab' : 'Details Daily Hisab',
      });
    }

    // 2. Today Sale & 9. Credit (New) from POS sales
    const daySales = salesByDate.get(dateIso) || [];
    for (const tx of daySales) {
      const s = getSaleCashAndCreditSplit(tx, ledgerCreditByInvoice);
      const itemsSummary =
        Array.isArray(tx.items) && tx.items.length > 0
          ? tx.items
              .slice(0, 3)
              .map((it) => `${it.product?.name || 'Item'}×${it.quantity}`)
              .join(', ') + (tx.items.length > 3 ? ` +${tx.items.length - 3} more` : '')
          : 'POS Sale';
      const targetDigitalAcct = s.digitalPart > 0 ? resolvePosDigitalAccountId(tx, store.accounts) : '';
      const pmLabel =
        s.creditPart > 0 && s.cashPart > 0
          ? `Credit Split (Cash Rs. ${s.cashPart} + Credit Rs. ${s.creditPart})`
          : s.creditPart > 0
          ? 'Credit'
          : s.digitalPart > 0
          ? tx.cardBank?.trim() || resolveAcctName(targetDigitalAcct)
          : 'Cash';
      const staff = tx.cashierName?.trim() || defaultStaff;
      const tMs = parseTimestampMs(tx.dateTime, dateIso);
      const fTime = formatLocalTimeFromIso(tx.dateTime);

      rows.push({
        id: `uni-sale-${dateIso}-${tx.invoiceNumber || tMs}`,
        dateIso,
        formattedDate,
        formattedTime: fTime,
        timestampMs: tMs,
        category: 'Today Sale',
        direction: 'received',
        description: `Bill #${tx.invoiceNumber || '-'} · ${tx.customerName || 'Walk-in'} (${itemsSummary}) · [${pmLabel}]`,
        amount: s.grandTotal,
        transactionType: `Today Sale (${pmLabel})`,
        staffName: staff,
        sourcePage: 'POS Sale',
      });

      if (s.creditPart > 0) {
        rows.push({
          id: `uni-cred-sale-${dateIso}-${tx.invoiceNumber || tMs}`,
          dateIso,
          formattedDate,
          formattedTime: fTime,
          timestampMs: tMs,
          category: 'Credit (New)',
          direction: 'paid',
          description: `${tx.customerName || 'Credit Customer'} · Sale Bill #${tx.invoiceNumber || '-'}`,
          amount: s.creditPart,
          transactionType: 'Credit (New)',
          staffName: staff,
          sourcePage: 'POS Sale (Udhaar)',
        });
      }
    }

    if (dayRecord.isTodaySaleManual && dayRecord.todaySaleOverride !== undefined) {
      const ov = roundMoney2(Number(dayRecord.todaySaleOverride) || 0);
      const autoSum = hisab?.todaySaleAuto || 0;
      if (daySales.length === 0 || Math.abs(ov - autoSum) > 0.01) {
        rows.push({
          id: `uni-sale-override-${dateIso}`,
          dateIso,
          formattedDate,
          formattedTime: dayRecord.updatedAt ? formatLocalTimeFromIso(dayRecord.updatedAt) : '-',
          timestampMs: parseTimestampMs(dayRecord.updatedAt, dateIso),
          category: 'Today Sale',
          direction: 'received',
          description:
            daySales.length === 0
              ? 'Manual Today Sale Entry'
              : `Manual Today Sale Override (Auto Rs. ${autoSum.toLocaleString('en-PK')} -> Rs. ${ov.toLocaleString('en-PK')})`,
          amount: ov,
          transactionType: 'Today Sale (Manual Override)',
          staffName: defaultStaff,
          sourcePage: 'Daily Hisab',
        });
      }
    }

    // 3. Credit Recovery & 9. Credit (New) from Customer Ledgers + Manual Rows
    const dayLedgers = ledgersByDate.get(dateIso) || [];
    for (const le of dayLedgers) {
      const custName = customerMap.get(le.customerId)?.name || 'Customer';
      const creditAmt = roundMoney2(Math.max(0, Number(le.credit) || 0));
      const debitAmt = roundMoney2(Math.max(0, Number(le.debit) || 0));
      const fTime = formatEntryTimeLabel(le.time, le.createdAt);
      const tMs = parseTimestampMs(le.createdAt, dateIso);
      const staff = String(le.storekeeperName || le.createdBy || defaultStaff).trim() || defaultStaff;

      if (creditAmt > 0) {
        const invRef =
          le.invoiceNumber?.trim().toLowerCase() ||
          (le.id?.startsWith('LED-SALE-') ? le.id.slice('LED-SALE-'.length).trim().toLowerCase() : '');
        if (!invRef || !posCreditInvoiceNumbers.has(invRef)) {
          rows.push({
            id: `uni-cred-led-${le.id}`,
            dateIso,
            formattedDate,
            formattedTime: fTime,
            timestampMs: tMs,
            category: 'Credit (New)',
            direction: 'paid',
            description: `${custName} · ${le.details || 'Ledger Udhaar'}`,
            amount: creditAmt,
            transactionType: 'Credit (New)',
            staffName: staff,
            sourcePage: 'Customer Ledger',
          });
        }
      }

      if (debitAmt > 0) {
        const ovAcct = dayRecord.ledgerRecoveryAccountOverrides?.[le.id];
        const mappedAcct = ovAcct || mapPaymentMethodToAccountId(le.paymentMethod, store.accounts);
        const safeAcct = mappedAcct === 'credit' ? 'cash' : mappedAcct;
        rows.push({
          id: `uni-rec-led-${le.id}`,
          dateIso,
          formattedDate,
          formattedTime: fTime,
          timestampMs: tMs,
          category: 'Credit Recovery',
          direction: 'received',
          description: `${custName} · ${le.details || 'Payment Received'} → ${resolveAcctName(safeAcct)}`,
          amount: debitAmt,
          transactionType: `Credit Recovery (${resolveAcctName(safeAcct)})`,
          staffName: staff,
          sourcePage: 'Customer Ledger',
        });
      }
    }

    for (const mq of dayRecord.manualQarz || []) {
      const amt = roundMoney2(Math.max(0, Number(mq.amount) || 0));
      if (amt <= 0) continue;
      rows.push({
        id: `uni-mq-${mq.id}`,
        dateIso,
        formattedDate,
        formattedTime: formatLocalTimeFromIso(mq.createdAt),
        timestampMs: parseTimestampMs(mq.createdAt, dateIso),
        category: 'Credit (New)',
        direction: 'paid',
        description: `${mq.customerName || 'Walk-in Credit'}${mq.details ? ` · ${mq.details}` : ''}`,
        amount: amt,
        transactionType: 'Credit (New)',
        staffName: mq.createdBy || defaultStaff,
        sourcePage: 'Details Daily Hisab',
      });
    }

    for (const mr of dayRecord.manualKarazReceive || []) {
      const amt = roundMoney2(Math.max(0, Number(mr.amount) || 0));
      if (amt <= 0) continue;
      const acctLabel = resolveAcctName(mr.receiveToAccountId || 'cash');
      rows.push({
        id: `uni-mkr-${mr.id}`,
        dateIso,
        formattedDate,
        formattedTime: formatLocalTimeFromIso(mr.createdAt),
        timestampMs: parseTimestampMs(mr.createdAt, dateIso),
        category: 'Credit Recovery',
        direction: 'received',
        description: `${mr.customerName || 'Customer'}${mr.details ? ` · ${mr.details}` : ''} → ${acctLabel}`,
        amount: amt,
        transactionType: `Credit Recovery (${acctLabel})`,
        staffName: mr.createdBy || defaultStaff,
        sourcePage: 'Details Daily Hisab',
      });
    }

    // 4. Bank Received, 5. Easypaisa Received, 6. Bank Paid, 7. Easypaisa Paid, 12. Other Payments
    for (const txRow of dayRecord.accountTransactions || []) {
      const st = String((txRow as any).status || '').toLowerCase();
      if (st === 'cancelled' || st === 'void' || st === 'deleted' || (txRow as any).deleted === true) {
        continue;
      }
      const recAmt = roundMoney2(Math.max(0, Number(txRow.received) || 0));
      const paidAmt = roundMoney2(Math.max(0, Number(txRow.paid) || 0));
      const fTime = formatLocalTimeFromIso(txRow.createdAt);
      const tMs = parseTimestampMs(txRow.createdAt, dateIso);
      const staff = txRow.createdBy || defaultStaff;
      const acctName = resolveAcctName(txRow.accountId);

      if (paidAmt > 0) {
        if (txRow.accountId === 'bank') {
          rows.push({
            id: `uni-atx-paid-${txRow.id}`,
            dateIso,
            formattedDate,
            formattedTime: fTime,
            timestampMs: tMs,
            category: 'Bank Paid',
            direction: 'paid',
            description: `${txRow.details || `${bankAcctName} Deposit`} (${bankAcctName})${txRow.notes ? ` · ${txRow.notes}` : ''}`,
            amount: paidAmt,
            transactionType: 'Bank Paid',
            staffName: staff,
            sourcePage: 'Bank & Wallet Ledger',
          });
        } else if (txRow.accountId === 'easypaisa') {
          rows.push({
            id: `uni-atx-paid-${txRow.id}`,
            dateIso,
            formattedDate,
            formattedTime: fTime,
            timestampMs: tMs,
            category: 'Easypaisa Paid',
            direction: 'paid',
            description: `${txRow.details || `${walletAcctName} Deposit`} (${walletAcctName})${txRow.notes ? ` · ${txRow.notes}` : ''}`,
            amount: paidAmt,
            transactionType: 'Easypaisa Paid',
            staffName: staff,
            sourcePage: 'Bank & Wallet Ledger',
          });
        } else {
          rows.push({
            id: `uni-atx-paid-${txRow.id}`,
            dateIso,
            formattedDate,
            formattedTime: fTime,
            timestampMs: tMs,
            category: 'Other Payments',
            direction: 'paid',
            description: `${acctName}: ${txRow.details || 'Account Paid'}`,
            amount: paidAmt,
            transactionType: `Other Payments (${acctName} Paid)`,
            staffName: staff,
            sourcePage: 'Details Daily Hisab',
          });
        }
      }

      if (recAmt > 0) {
        if (txRow.accountId === 'bank') {
          rows.push({
            id: `uni-atx-rec-${txRow.id}`,
            dateIso,
            formattedDate,
            formattedTime: fTime,
            timestampMs: tMs,
            category: 'Bank Received',
            direction: 'received',
            description: `${txRow.details || `${bankAcctName} Cash Withdrawal`} (${bankAcctName} → Cash)${txRow.notes ? ` · ${txRow.notes}` : ''}`,
            amount: recAmt,
            transactionType: 'Bank Received',
            staffName: staff,
            sourcePage: 'Bank & Wallet Ledger',
          });
        } else if (txRow.accountId === 'easypaisa') {
          rows.push({
            id: `uni-atx-rec-${txRow.id}`,
            dateIso,
            formattedDate,
            formattedTime: fTime,
            timestampMs: tMs,
            category: 'Easypaisa Received',
            direction: 'received',
            description: `${txRow.details || `${walletAcctName} Cash Withdrawal`} (${walletAcctName} → Cash)${txRow.notes ? ` · ${txRow.notes}` : ''}`,
            amount: recAmt,
            transactionType: 'Easypaisa Received',
            staffName: staff,
            sourcePage: 'Bank & Wallet Ledger',
          });
        } else {
          rows.push({
            id: `uni-atx-rec-${txRow.id}`,
            dateIso,
            formattedDate,
            formattedTime: fTime,
            timestampMs: tMs,
            category: 'Other Payments',
            direction: 'received',
            description: `${acctName}: ${txRow.details || 'Cash Received'}`,
            amount: recAmt,
            transactionType: `Other Payments (${acctName} Received)`,
            staffName: staff,
            sourcePage: 'Details Daily Hisab',
          });
        }
      }
    }

    for (const tr of dayRecord.transfers || []) {
      const amt = roundMoney2(Math.max(0, Number(tr.amount) || 0));
      if (amt <= 0 || tr.fromAccountId === tr.toAccountId) continue;
      const fTime = formatLocalTimeFromIso(tr.createdAt);
      const tMs = parseTimestampMs(tr.createdAt, dateIso);
      const staff = tr.createdBy || defaultStaff;
      const fromName = resolveAcctName(tr.fromAccountId);
      const toName = resolveAcctName(tr.toAccountId);

      if (tr.fromAccountId === 'bank' && tr.toAccountId === 'cash') {
        rows.push({
          id: `uni-tr-${tr.id}`,
          dateIso,
          formattedDate,
          formattedTime: fTime,
          timestampMs: tMs,
          category: 'Bank Received',
          direction: 'received',
          description: `${tr.details || `${bankAcctName} Received (Cash Withdrawal)`} (${fromName} → Cash)`,
          amount: amt,
          transactionType: 'Bank Received',
          staffName: staff,
          sourcePage: 'Bank & Details Daily Hisab',
        });
      } else if (tr.fromAccountId === 'easypaisa' && tr.toAccountId === 'cash') {
        rows.push({
          id: `uni-tr-${tr.id}`,
          dateIso,
          formattedDate,
          formattedTime: fTime,
          timestampMs: tMs,
          category: 'Easypaisa Received',
          direction: 'received',
          description: `${tr.details || `${walletAcctName} Received (Cash Withdrawal)`} (${fromName} → Cash)`,
          amount: amt,
          transactionType: 'Easypaisa Received',
          staffName: staff,
          sourcePage: 'Easypaisa & Details Daily Hisab',
        });
      } else if (tr.fromAccountId === 'cash' && tr.toAccountId === 'bank') {
        rows.push({
          id: `uni-tr-${tr.id}`,
          dateIso,
          formattedDate,
          formattedTime: fTime,
          timestampMs: tMs,
          category: 'Bank Paid',
          direction: 'paid',
          description: `${tr.details || `Cash Deposit to ${bankAcctName}`} (Cash → ${toName})`,
          amount: amt,
          transactionType: 'Bank Paid',
          staffName: staff,
          sourcePage: 'Bank & Wallet Ledger',
        });
      } else if (tr.fromAccountId === 'cash' && tr.toAccountId === 'easypaisa') {
        rows.push({
          id: `uni-tr-${tr.id}`,
          dateIso,
          formattedDate,
          formattedTime: fTime,
          timestampMs: tMs,
          category: 'Easypaisa Paid',
          direction: 'paid',
          description: `${tr.details || `Cash Deposit to ${walletAcctName}`} (Cash → ${toName})`,
          amount: amt,
          transactionType: 'Easypaisa Paid',
          staffName: staff,
          sourcePage: 'Bank & Wallet Ledger',
        });
      } else {
        rows.push({
          id: `uni-tr-${tr.id}`,
          dateIso,
          formattedDate,
          formattedTime: fTime,
          timestampMs: tMs,
          category: 'Other Payments',
          direction: tr.toAccountId === 'cash' ? 'received' : tr.fromAccountId === 'cash' ? 'paid' : 'neutral',
          description: `Transfer: ${fromName} → ${toName}${tr.details ? ` (${tr.details})` : ''}`,
          amount: amt,
          transactionType: `Other Payments (Transfer)`,
          staffName: staff,
          sourcePage: 'Account Transfer',
        });
      }
    }

    // 8. Purchase
    for (const p of purchasesByDate.get(dateIso) || []) {
      const splitOverride = dayRecord.purchaseSplitOverrides?.[p.id];
      const resolved = resolveNormalizedPaymentSplit({
        totalAmount: Number(p.grandTotal) || 0,
        paymentMethod: p.paymentMethod,
        explicitPaidAmount: p.amountPaid,
        explicitRemaining: p.remainingBalance,
        split: splitOverride,
        accounts: store.accounts,
      });
      const pLabel = buildPaymentLabel(
        resolved.cashAmount,
        resolved.creditAmount,
        resolved.accountSplits,
        store.accounts
      );
      rows.push({
        id: `uni-pur-${p.id}`,
        dateIso,
        formattedDate,
        formattedTime: formatLocalTimeFromIso(p.createdAt),
        timestampMs: parseTimestampMs(p.createdAt, dateIso),
        category: 'Purchase',
        direction: 'paid',
        description: `${p.supplierName || 'Supplier'}${p.purchaseInvoiceNo ? ` (#${p.purchaseInvoiceNo})` : ''} · [${pLabel}]`,
        amount: resolved.total,
        transactionType: `Purchase (${pLabel})`,
        staffName: defaultStaff,
        sourcePage: 'Purchases',
      });
    }

    for (const mp of dayRecord.manualPurchases || []) {
      const resolved = resolveNormalizedPaymentSplit({
        totalAmount: Number(mp.amount) || 0,
        paymentMethod: mp.paymentMethod,
        split: mp.split,
        accounts: store.accounts,
      });
      const pLabel = buildPaymentLabel(
        resolved.cashAmount,
        resolved.creditAmount,
        resolved.accountSplits,
        store.accounts
      );
      rows.push({
        id: `uni-mpur-${mp.id}`,
        dateIso,
        formattedDate,
        formattedTime: formatLocalTimeFromIso(mp.createdAt),
        timestampMs: parseTimestampMs(mp.createdAt, dateIso),
        category: 'Purchase',
        direction: 'paid',
        description: `${mp.supplierName || 'Supplier'} · [${pLabel}]${mp.notes ? ` · ${mp.notes}` : ''}`,
        amount: resolved.total,
        transactionType: `Purchase (${pLabel})`,
        staffName: mp.createdBy || defaultStaff,
        sourcePage: 'Details Daily Hisab',
      });
    }

    // 10. Kitchen & 11. Expenses
    const savedKitchenItems = (dayRecord.kitchenItems || []).filter((k) => k && (k.amount > 0 || k.details));
    if (savedKitchenItems.length > 0) {
      for (const ki of savedKitchenItems) {
        const amt = roundMoney2(Math.max(0, Number(ki.amount) || 0));
        if (amt <= 0) continue;
        rows.push({
          id: `uni-kit-${ki.id}`,
          dateIso,
          formattedDate,
          formattedTime: formatLocalTimeFromIso(ki.createdAt),
          timestampMs: parseTimestampMs(ki.createdAt, dateIso),
          category: 'Kitchen',
          direction: 'paid',
          description: ki.details || 'Kitchen Expense',
          amount: amt,
          transactionType: 'Kitchen',
          staffName: ki.createdBy || defaultStaff,
          sourcePage: 'Details Daily Hisab',
        });
      }
    } else if (Number(dayRecord.kitchen) > 0) {
      rows.push({
        id: `uni-kit-legacy-${dateIso}`,
        dateIso,
        formattedDate,
        formattedTime: '-',
        timestampMs: parseTimestampMs(dayRecord.updatedAt, dateIso),
        category: 'Kitchen',
        direction: 'paid',
        description: 'Kitchen Expense',
        amount: roundMoney2(Number(dayRecord.kitchen)),
        transactionType: 'Kitchen',
        staffName: defaultStaff,
        sourcePage: 'Daily Hisab',
      });
    }

    for (const exp of expensesByDate.get(dateIso) || []) {
      const amt = roundMoney2(Math.max(0, Number(exp.amount) || 0));
      if (amt <= 0) continue;
      const overrideAcct = dayRecord.expenseAccountOverrides?.[exp.id];
      const mapped = overrideAcct || mapPaymentMethodToAccountId(exp.paymentMethod, store.accounts);
      const paidFrom = mapped === 'credit' ? 'cash' : mapped;
      const acctLabel = resolveAcctName(paidFrom);
      const catLower = String(exp.category || '').trim().toLowerCase();
      const staff = exp.recordedBy?.trim() || defaultStaff;
      const fTime = formatLocalTimeFromIso(exp.createdAt);
      const tMs = parseTimestampMs(exp.createdAt, dateIso);

      if (catLower === 'kitchen') {
        rows.push({
          id: `uni-exp-kit-${exp.id}`,
          dateIso,
          formattedDate,
          formattedTime: fTime,
          timestampMs: tMs,
          category: 'Kitchen',
          direction: 'paid',
          description: `${exp.description || 'Kitchen Expense'} (${acctLabel})`,
          amount: amt,
          transactionType: `Kitchen (${acctLabel})`,
          staffName: staff,
          sourcePage: 'Expenses',
        });
      } else {
        rows.push({
          id: `uni-exp-${exp.id}`,
          dateIso,
          formattedDate,
          formattedTime: fTime,
          timestampMs: tMs,
          category: 'Expenses',
          direction: 'paid',
          description: `${exp.category}${exp.description ? `: ${exp.description}` : ''} (${acctLabel})${exp.paidTo ? ` · Paid to ${exp.paidTo}` : ''}`,
          amount: amt,
          transactionType: `Expenses (${acctLabel})`,
          staffName: staff,
          sourcePage: 'Expenses',
        });
      }
    }

    for (const me of dayRecord.manualExpenses || []) {
      const amt = roundMoney2(Math.max(0, Number(me.amount) || 0));
      if (amt <= 0) continue;
      const acctLabel = resolveAcctName(me.paidFromAccountId || 'cash');
      rows.push({
        id: `uni-mexp-${me.id}`,
        dateIso,
        formattedDate,
        formattedTime: formatLocalTimeFromIso(me.createdAt),
        timestampMs: parseTimestampMs(me.createdAt, dateIso),
        category: 'Expenses',
        direction: 'paid',
        description: `${me.name || 'Expense'} (${acctLabel})${me.notes ? ` · ${me.notes}` : ''}`,
        amount: amt,
        transactionType: `Expenses (${acctLabel})`,
        staffName: me.createdBy || defaultStaff,
        sourcePage: 'Details Daily Hisab',
      });
    }

    // 12. Extra item notes with amount -> Other Payments
    for (const ex of dayRecord.extraItems || []) {
      if (ex.amount === undefined || ex.amount === null) continue;
      const rawAmt = roundMoney2(Number(ex.amount) || 0);
      if (rawAmt === 0) continue;
      rows.push({
        id: `uni-extra-${ex.id}`,
        dateIso,
        formattedDate,
        formattedTime: formatLocalTimeFromIso(ex.createdAt),
        timestampMs: parseTimestampMs(ex.createdAt, dateIso),
        category: 'Other Payments',
        direction: rawAmt > 0 ? 'received' : 'paid',
        description: `Extra Note: ${ex.details || 'Adjustment'}`,
        amount: Math.abs(rawAmt),
        transactionType: 'Other Payments (Extra Note)',
        staffName: ex.createdBy || defaultStaff,
        sourcePage: 'Details Daily Hisab',
      });
    }
  }

  // Sort newest date and timestamp first
  rows.sort((a, b) => {
    if (a.dateIso !== b.dateIso) return b.dateIso.localeCompare(a.dateIso);
    return b.timestampMs - a.timestampMs;
  });

  const availableDates = Array.from(new Set(rows.map((r) => r.dateIso))).sort().reverse();
  return { rows, availableDates };
}

export interface DetailsDailyHistoryRow {
  dateIso: string;
  formattedDate: string;
  dayName: string;
  totalTransactions: number;
  totalReceived: number;
  totalPaid: number;
  openingCash: number;
  todaySale: number;
  totalCash: number;
  reCash: number;
  pCash?: number;
  hasPCashEntered: boolean;
  extra: number;
  isSaved: boolean;
  isLocked: boolean;
  savedAt?: string;
  savedBy?: string;
  lastEditedAt?: string;
  lastEditedBy?: string;
  dayAuditLogs: DetailsDailyHisabDayAuditEntry[];
}

export function computeDetailsDailyHisabHistorySummaries(params: {
  store: DetailsDailyHisabStore;
  transactions: SaleTransaction[];
  purchases: PurchaseTransaction[];
  customers: Customer[];
  customerLedgerEntries: CustomerLedgerEntry[];
  expenses: ExpenseEntry[];
  defaultStaffName?: string;
}): DetailsDailyHistoryRow[] {
  const store = normalizeDetailsDailyHisabStore(params.store);
  const todayIso = getLocalTodayIso();
  const dedupedSales = deduplicateCompletedSales(params.transactions || []);

  const dateCandidates = new Set<string>([todayIso]);
  for (const k of Object.keys(store.days)) {
    const d = parseAnyDateToIso(k);
    if (d) dateCandidates.add(d);
  }
  for (const tx of dedupedSales) {
    const d = parseAnyDateToIso(tx?.dateTime);
    if (d) dateCandidates.add(d);
  }
  for (const p of params.purchases || []) {
    const d = parseAnyDateToIso(p?.purchaseDate || p?.entryDate || p?.createdAt);
    if (d) dateCandidates.add(d);
  }
  for (const le of params.customerLedgerEntries || []) {
    const d = parseAnyDateToIso(le?.date || le?.createdAt);
    if (d) dateCandidates.add(d);
  }
  for (const ex of params.expenses || []) {
    const d = parseAnyDateToIso(ex?.date || ex?.createdAt);
    if (d) dateCandidates.add(d);
  }

  const allDatesSorted = Array.from(dateCandidates).sort();
  const maxDateIso = allDatesSorted[allDatesSorted.length - 1] || todayIso;

  const collectAccountDays = new Map<
    string,
    {
      accountsSummary: Record<string, ComputedAccountDaySummary>;
      transfers: DetailsTransferRow[];
      kitchenTotal?: number;
      cashTransfersIn?: number;
      hisab?: ComputedDailyHisabSummaryRows;
    }
  >();

  computeDetailsDailyHisabForDate({
    selectedDateIso: maxDateIso,
    store,
    transactions: params.transactions || [],
    purchases: params.purchases || [],
    customers: params.customers || [],
    customerLedgerEntries: params.customerLedgerEntries || [],
    expenses: params.expenses || [],
    collectAccountDays,
  });

  const unified = computeUnifiedDailyHisabTransactions(params);
  const txStatsByDate = new Map<string, { count: number; received: number; paid: number }>();
  for (const row of unified.rows) {
    if (row.category === 'Opening Cash') continue;
    const prev = txStatsByDate.get(row.dateIso) || { count: 0, received: 0, paid: 0 };
    prev.count += 1;
    if (row.direction === 'received') {
      prev.received = roundMoney2(prev.received + row.amount);
    } else if (row.direction === 'paid') {
      prev.paid = roundMoney2(prev.paid + row.amount);
    }
    txStatsByDate.set(row.dateIso, prev);
  }

  const out: DetailsDailyHistoryRow[] = [];
  for (const dateIso of [...allDatesSorted].reverse()) {
    const dayRecord = store.days[dateIso];
    const stats = txStatsByDate.get(dateIso) || { count: 0, received: 0, paid: 0 };
    const hisab = collectAccountDays.get(dateIso)?.hisab;
    const isSaved = Boolean(dayRecord?.isSaved || dayRecord?.isLocked);
    const isLocked = Boolean(dayRecord?.isLocked);

    // Show dates that either have transactions, manual day record, or are today
    if (!dayRecord && stats.count === 0 && dateIso !== todayIso) {
      continue;
    }

    const snap = dayRecord?.savedSnapshot;
    const useSnap = isLocked && snap;

    out.push({
      dateIso,
      formattedDate: formatReadableDateFromIso(dateIso),
      dayName: getDayNameFromIso(dateIso),
      totalTransactions: useSnap ? snap.totalTransactions : stats.count,
      totalReceived: useSnap ? snap.totalReceived : stats.received,
      totalPaid: useSnap ? snap.totalPaid : stats.paid,
      openingCash: useSnap ? snap.openingCash : hisab?.openingCash ?? 0,
      todaySale: useSnap ? snap.todaySale : hisab?.todaySale ?? 0,
      totalCash: useSnap ? snap.totalCash : hisab?.totalCash ?? 0,
      reCash: useSnap ? snap.reCash : hisab?.reCash ?? 0,
      pCash: useSnap ? snap.pCash : hisab?.hasPCashEntered ? hisab.pCash : undefined,
      hasPCashEntered: useSnap ? Boolean(snap.hasPCashEntered) : Boolean(hisab?.hasPCashEntered),
      extra: useSnap ? snap.extra : hisab?.extra ?? 0,
      isSaved,
      isLocked,
      savedAt: dayRecord?.savedAt,
      savedBy: dayRecord?.savedBy,
      lastEditedAt: dayRecord?.lastEditedAt,
      lastEditedBy: dayRecord?.lastEditedBy,
      dayAuditLogs: Array.isArray(dayRecord?.dayAuditLogs) ? dayRecord.dayAuditLogs : [],
    });
  }

  return out;
}






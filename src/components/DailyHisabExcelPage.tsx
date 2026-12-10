import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Calendar,
  Download,
  Printer,
  RotateCcw,
  FileSpreadsheet,
  TrendingUp,
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
  AlertCircle,
  X,
  Edit3,
  Wallet,
  Landmark,
  BookOpen,
  Lock,
  Save,
  Unlock,
} from 'lucide-react';
import {
  Customer,
  DailyHisabRow,
  DetailsDailyHisabStore,
  SaleTransaction,
  PurchaseTransaction,
  CustomerLedgerEntry,
  ExpenseEntry,
  StoreBranding,
} from '../types/pos';
import { FullScreenPageHeader } from './FullScreenPageHeader';
import { AppYearPickerButton, getLocalTodayIso } from './AppDatePicker';
import { printDailyHisabReport } from '../utils/printerService';
import { safeStorageSetJson } from '../utils/safeStorage';
import {
  computeMonthBankAndWalletMinus,
  deduplicateCompletedSales,
  getWalletAndBankNames,
  normalizeDetailsDailyHisabStore,
  parseAnyDateToIso,
  reconcileLegacyHisabReceivedIntoStore,
  renameBankAccountInStore,
  renameWalletAccountInStore,
  roundMoney2,
  setAccountCashReceivedForDate,
} from '../utils/detailsDailyHisabHelpers';

interface DailyHisabExcelPageProps {
  transactions: SaleTransaction[];
  purchases: PurchaseTransaction[];
  customers?: Customer[];
  customerLedgerEntries: CustomerLedgerEntry[];
  expenses?: ExpenseEntry[];
  serverDailyHisab?: Record<string, Record<string, Partial<DailyHisabRow>>>;
  onSyncDailyHisab?: (data: Record<string, Record<string, Partial<DailyHisabRow>>>) => void;
  serverDetailsDailyHisab?: DetailsDailyHisabStore;
  onSyncDetailsDailyHisab?: (store: DetailsDailyHisabStore) => void;
  branding?: StoreBranding;
  canEditOpeningCash?: boolean;
  canEditSavedHisab?: boolean;
  actorEmail?: string;
  actorRole?: string;
  onNavigateToSummary?: () => void;
  onNavigateToLedgers?: () => void;
  onNavigateToBankWalletLedger?: () => void;
  onNavigateToDetailsDailyHisab?: () => void;
  onRecordRecovery?: (dateIso: string) => void;
  onBackToHome?: () => void;
}

type StoredDailyHisabRow = Partial<DailyHisabRow> & {
  isDailySaleManual?: boolean;
  isPurchaseManual?: boolean;
  isCreditManual?: boolean;
  isRecoveryManual?: boolean;
  isExpensesManual?: boolean;
  bankReceived?: number;
};

const STORAGE_KEY_HISAB = 'waqas_mart_daily_hisab_v2';
const DEFAULT_INITIAL_OPENING_CASH = 25320;

function fmtRs(val: number): string {
  const num = roundMoney2(Number(val) || 0);
  return num.toLocaleString('en-PK', {
    minimumFractionDigits: num % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });
}

function parseNumericInput(raw: string): number {
  const cleaned = raw.replace(/,/g, '').trim();
  if (!cleaned) return 0;
  const parsed = parseFloat(cleaned);
  return Number.isFinite(parsed) ? parsed : 0;
}

function getSaleCreditPart(
  tx: SaleTransaction,
  ledgerCreditByInvoice: Map<string, number>
): number {
  const grandTotal = Math.max(0, Number(tx.grandTotal) || 0);
  const invKey = String(tx.invoiceNumber || '').trim().toLowerCase();
  const method = String(tx.paymentMethod || '').toLowerCase();
  if (method !== 'credit') return 0;

  if (invKey && ledgerCreditByInvoice.has(invKey)) {
    return roundMoney2(Math.min(grandTotal, ledgerCreditByInvoice.get(invKey) || 0));
  }
  const tendered = Math.max(0, Number(tx.cashTendered) || 0);
  // Guard legacy bug where credit sales defaulted cashTendered === grandTotal
  if (tendered >= grandTotal) {
    return roundMoney2(grandTotal);
  }
  return roundMoney2(Math.max(0, grandTotal - tendered));
}

export const DailyHisabExcelPage: React.FC<DailyHisabExcelPageProps> = ({
  transactions,
  purchases,
  customerLedgerEntries,
  expenses = [],
  serverDailyHisab,
  onSyncDailyHisab,
  serverDetailsDailyHisab,
  onSyncDetailsDailyHisab,
  branding,
  canEditOpeningCash = true,
  canEditSavedHisab,
  actorEmail = 'Owner',
  actorRole = 'SHOP_ADMIN',
  onNavigateToSummary,
  onNavigateToLedgers,
  onNavigateToBankWalletLedger,
  onNavigateToDetailsDailyHisab,
  onBackToHome,
}) => {
  const canAuthorizeSavedEdit = canEditSavedHisab ?? canEditOpeningCash;
  const todayIso = useMemo(() => getLocalTodayIso(), []);
  const [selectedYear, setSelectedYear] = useState<number>(() => Number(todayIso.slice(0, 4)) || new Date().getFullYear());
  const [selectedMonth, setSelectedMonth] = useState<number>(() => Number(todayIso.slice(5, 7)) || new Date().getMonth() + 1);
  const monthKey = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}`;

  const [activeDateIso, setActiveDateIso] = useState<string>(() => todayIso);

  useEffect(() => {
    if (!activeDateIso.startsWith(monthKey)) {
      if (todayIso.startsWith(monthKey)) {
        setActiveDateIso(todayIso);
      } else {
        setActiveDateIso(`${monthKey}-01`);
      }
    }
  }, [monthKey, todayIso, activeDateIso]);

  const monthNames = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ];
  const activeMonthName = monthNames[selectedMonth - 1] || '';

  const [sharedDetailsStore, setSharedDetailsStore] = useState<DetailsDailyHisabStore>(() =>
    normalizeDetailsDailyHisabStore(serverDetailsDailyHisab)
  );
  const storeRef = useRef<DetailsDailyHisabStore>(sharedDetailsStore);

  useEffect(() => {
    if (serverDetailsDailyHisab) {
      const normalized = normalizeDetailsDailyHisabStore(serverDetailsDailyHisab);
      storeRef.current = normalized;
      setSharedDetailsStore(normalized);
    }
  }, [serverDetailsDailyHisab]);

  const mergeLegacyMaps = (
    localMap: Record<string, Record<string, StoredDailyHisabRow>>,
    incomingMap?: Record<string, Record<string, Partial<DailyHisabRow>>>
  ): Record<string, Record<string, StoredDailyHisabRow>> => {
    if (!incomingMap || typeof incomingMap !== 'object') return localMap;
    const out: Record<string, Record<string, StoredDailyHisabRow>> = { ...localMap };
    for (const [mKey, daysObj] of Object.entries(incomingMap)) {
      if (!daysObj || typeof daysObj !== 'object') continue;
      out[mKey] = { ...(out[mKey] || {}), ...(daysObj as Record<string, StoredDailyHisabRow>) };
    }
    return out;
  };

  const [savedLegacyHisab, setSavedLegacyHisab] = useState<
    Record<string, Record<string, StoredDailyHisabRow>>
  >(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_HISAB);
      const localParsed = raw ? JSON.parse(raw) : {};
      if (serverDailyHisab && Object.keys(serverDailyHisab).length > 0) {
        return mergeLegacyMaps(localParsed, serverDailyHisab);
      }
      return localParsed;
    } catch {
      return (serverDailyHisab as Record<string, Record<string, StoredDailyHisabRow>>) || {};
    }
  });
  const hisabRef = useRef<Record<string, Record<string, StoredDailyHisabRow>>>(savedLegacyHisab);

  useEffect(() => {
    if (serverDailyHisab && Object.keys(serverDailyHisab).length > 0) {
      const merged = mergeLegacyMaps(hisabRef.current, serverDailyHisab);
      hisabRef.current = merged;
      setSavedLegacyHisab(merged);
      safeStorageSetJson(STORAGE_KEY_HISAB, merged);
    }
  }, [serverDailyHisab]);

  useEffect(() => {
    const { store: reconciled, changed } = reconcileLegacyHisabReceivedIntoStore(
      hisabRef.current,
      storeRef.current
    );
    if (changed) {
      storeRef.current = reconciled;
      setSharedDetailsStore(reconciled);
      onSyncDetailsDailyHisab?.(reconciled);
    }
  }, [savedLegacyHisab]);

  const [saveSuccessMsg, setSaveSuccessMsg] = useState<string | null>(null);
  const toastTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [isPrintModalOpen, setIsPrintModalOpen] = useState(false);
  const [isPrinting, setIsPrinting] = useState(false);
  const [printFeedback, setPrintFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [renameAccountTarget, setRenameAccountTarget] = useState<'wallet' | 'bank' | null>(null);
  const [accountNameDraft, setAccountNameDraft] = useState('');

  // Active cell draft state for smooth Excel typing
  const [draftCell, setDraftCell] = useState<{ key: string; value: string } | null>(null);

  // Explicit card-level Opening Cash, Today Sale, Bank Received & Easypaisa Received inline editors
  const [isEditingCardOpening, setIsEditingCardOpening] = useState(false);
  const [cardOpeningDraft, setCardOpeningDraft] = useState('');
  const [isEditingCardSale, setIsEditingCardSale] = useState(false);
  const [cardSaleDraft, setCardSaleDraft] = useState('');
  const [isEditingCardBankReceived, setIsEditingCardBankReceived] = useState(false);
  const [cardBankReceivedDraft, setCardBankReceivedDraft] = useState('');
  const [isEditingCardEasypaisaReceived, setIsEditingCardEasypaisaReceived] = useState(false);
  const [cardEasypaisaReceivedDraft, setCardEasypaisaReceivedDraft] = useState('');

  // Per-date unlocked state for authorized editing of Saved / Locked days
  const [editingUnlockedDates, setEditingUnlockedDates] = useState<Record<string, boolean>>({});

  const inputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const tableScrollRef = useRef<HTMLDivElement | null>(null);
  const topScrollbarRef = useRef<HTMLDivElement | null>(null);
  const scrollSyncSourceRef = useRef<'top' | 'main' | null>(null);
  const scrollSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const syncTopToMain = () => {
    if (scrollSyncSourceRef.current === 'main') return;
    const topEl = topScrollbarRef.current;
    const mainEl = tableScrollRef.current;
    if (!topEl || !mainEl) return;
    if (Math.abs(mainEl.scrollLeft - topEl.scrollLeft) < 1) return;
    scrollSyncSourceRef.current = 'top';
    mainEl.scrollLeft = topEl.scrollLeft;
    if (scrollSyncTimerRef.current) clearTimeout(scrollSyncTimerRef.current);
    scrollSyncTimerRef.current = setTimeout(() => {
      scrollSyncSourceRef.current = null;
    }, 90);
  };

  const syncMainToTop = () => {
    if (scrollSyncSourceRef.current === 'top') return;
    const topEl = topScrollbarRef.current;
    const mainEl = tableScrollRef.current;
    if (!topEl || !mainEl) return;
    if (Math.abs(topEl.scrollLeft - mainEl.scrollLeft) < 1) return;
    scrollSyncSourceRef.current = 'main';
    topEl.scrollLeft = mainEl.scrollLeft;
    if (scrollSyncTimerRef.current) clearTimeout(scrollSyncTimerRef.current);
    scrollSyncTimerRef.current = setTimeout(() => {
      scrollSyncSourceRef.current = null;
    }, 90);
  };

  const scrollTableHorizontal = (delta: number) => {
    const el = tableScrollRef.current;
    if (!el) return;
    el.scrollBy({ left: delta, behavior: 'smooth' });
  };

  const handleHorizontalWheelScroll = (e: React.WheelEvent<HTMLDivElement>) => {
    if (e.shiftKey && Math.abs(e.deltaY) > 0) {
      e.currentTarget.scrollLeft += e.deltaY;
    }
  };

  useEffect(() => {
    setIsEditingCardOpening(false);
    setIsEditingCardSale(false);
    setIsEditingCardBankReceived(false);
    setIsEditingCardEasypaisaReceived(false);
    setDraftCell(null);
  }, [activeDateIso]);

  useEffect(() => {
    return () => {
      if (toastTimeoutRef.current) clearTimeout(toastTimeoutRef.current);
      if (scrollSyncTimerRef.current) clearTimeout(scrollSyncTimerRef.current);
    };
  }, []);

  const showNotice = (msg: string) => {
    setSaveSuccessMsg(msg);
    if (toastTimeoutRef.current) clearTimeout(toastTimeoutRef.current);
    toastTimeoutRef.current = setTimeout(() => setSaveSuccessMsg(null), 3200);
  };

  const { walletName, bankName } = useMemo(
    () => getWalletAndBankNames(sharedDetailsStore),
    [sharedDetailsStore]
  );

  // Deduplicated sales & pre-indexed daily auto metrics across all recorded dates
  const autoDailyAggregates = useMemo(() => {
    const dedupedSales = deduplicateCompletedSales(transactions || []);
    const ledgerCreditByInvoice = new Map<string, number>();
    const posCreditInvoiceNumbers = new Set<string>();

    for (const le of customerLedgerEntries || []) {
      if (!le || Number(le.credit) <= 0) continue;
      const invRef =
        le.invoiceNumber?.trim().toLowerCase() ||
        (le.id?.startsWith('LED-SALE-') ? le.id.slice('LED-SALE-'.length).trim().toLowerCase() : '');
      if (invRef) {
        ledgerCreditByInvoice.set(invRef, (ledgerCreditByInvoice.get(invRef) || 0) + (Number(le.credit) || 0));
      }
    }

    const salesByDate = new Map<string, number>();
    const creditSalesByDate = new Map<string, number>();

    for (const tx of dedupedSales) {
      const dIso = parseAnyDateToIso(tx.dateTime);
      if (!dIso) continue;
      const gt = Math.max(0, Number(tx.grandTotal) || 0);
      salesByDate.set(dIso, roundMoney2((salesByDate.get(dIso) || 0) + gt));

      const creditPart = getSaleCreditPart(tx, ledgerCreditByInvoice);
      if (creditPart > 0) {
        creditSalesByDate.set(dIso, roundMoney2((creditSalesByDate.get(dIso) || 0) + creditPart));
        const invKey = String(tx.invoiceNumber || '').trim().toLowerCase();
        if (invKey) posCreditInvoiceNumbers.add(invKey);
      }
    }

    const purchasesByDate = new Map<string, number>();
    for (const p of purchases || []) {
      if (!p || p.status === 'cancelled') continue;
      const dIso = parseAnyDateToIso(p.purchaseDate || p.entryDate || p.createdAt);
      if (!dIso) continue;
      purchasesByDate.set(dIso, roundMoney2((purchasesByDate.get(dIso) || 0) + Math.max(0, Number(p.grandTotal) || 0)));
    }

    const extraCreditByDate = new Map<string, number>();
    const recoveryByDate = new Map<string, number>();
    for (const le of customerLedgerEntries || []) {
      if (!le) continue;
      const dIso = parseAnyDateToIso(le.date || le.createdAt);
      if (!dIso) continue;

      const cAmt = Math.max(0, Number(le.credit) || 0);
      if (cAmt > 0) {
        const invRef =
          le.invoiceNumber?.trim().toLowerCase() ||
          (le.id?.startsWith('LED-SALE-') ? le.id.slice('LED-SALE-'.length).trim().toLowerCase() : '');
        if (!invRef || !posCreditInvoiceNumbers.has(invRef)) {
          extraCreditByDate.set(dIso, roundMoney2((extraCreditByDate.get(dIso) || 0) + cAmt));
        }
      }

      const dAmt = Math.max(0, Number(le.debit) || 0);
      if (dAmt > 0) {
        recoveryByDate.set(dIso, roundMoney2((recoveryByDate.get(dIso) || 0) + dAmt));
      }
    }

    const expensesByDate = new Map<string, number>();
    for (const ex of expenses || []) {
      if (!ex || (ex as any).status === 'cancelled') continue;
      if (String(ex.category || '').trim().toLowerCase() === 'kitchen') continue;
      const dIso = parseAnyDateToIso(ex.date || ex.createdAt);
      if (!dIso) continue;
      expensesByDate.set(dIso, roundMoney2((expensesByDate.get(dIso) || 0) + Math.max(0, Number(ex.amount) || 0)));
    }

    return {
      salesByDate,
      creditSalesByDate,
      purchasesByDate,
      extraCreditByDate,
      recoveryByDate,
      expensesByDate,
    };
  }, [transactions, purchases, customerLedgerEntries, expenses]);

  // Automatic Bank (-), Wallet (-), Kitchen, Balances for every day of active month
  const bwMonthMap = useMemo(
    () =>
      computeMonthBankAndWalletMinus({
        monthPrefix: monthKey,
        store: sharedDetailsStore,
        transactions: transactions || [],
        customerLedgerEntries: customerLedgerEntries || [],
        purchases: purchases || [],
        expenses: expenses || [],
      }),
    [monthKey, sharedDetailsStore, transactions, customerLedgerEntries, purchases, expenses]
  );

  // Helper to build all rows of a given month with carry-forward closing cash -> next day opening cash
  const buildMonthRows = (
    yr: number,
    mo: number,
    initialOpeningCash: number,
    bwMapOverride?: ReturnType<typeof computeMonthBankAndWalletMinus>
  ): DailyHisabRow[] => {
    const mKey = `${yr}-${String(mo).padStart(2, '0')}`;
    const daysInMonth = new Date(yr, mo, 0).getDate();
    const savedMonth = savedLegacyHisab[mKey] || {};
    const bwData =
      bwMapOverride ||
      computeMonthBankAndWalletMinus({
        monthPrefix: mKey,
        store: sharedDetailsStore,
        transactions: transactions || [],
        customerLedgerEntries: customerLedgerEntries || [],
        purchases: purchases || [],
        expenses: expenses || [],
      });

    const out: DailyHisabRow[] = [];
    let runningOpening = roundMoney2(initialOpeningCash);

    for (let d = 1; d <= daysInMonth; d++) {
      const dd = String(d).padStart(2, '0');
      const mm = String(mo).padStart(2, '0');
      const dateIso = `${yr}-${mm}-${dd}`;
      const displayDate = `${dd}/${mm}/${yr}`;
      const saved = savedMonth[dateIso];

      const isOpeningManual = Boolean(saved?.isOpeningCashManual);
      const openingCash =
        isOpeningManual && saved?.openingCash !== undefined
          ? roundMoney2(Number(saved.openingCash) || 0)
          : roundMoney2(runningOpening);

      const autoSale = autoDailyAggregates.salesByDate.get(dateIso) || 0;
      const isSaleManual = Boolean(saved?.isDailySaleManual);
      const dailySale =
        isSaleManual && saved?.dailySale !== undefined
          ? roundMoney2(Number(saved.dailySale) || 0)
          : roundMoney2(autoSale);

      const autoPurchase = autoDailyAggregates.purchasesByDate.get(dateIso) || 0;
      const isPurchaseManual = Boolean(saved?.isPurchaseManual);
      const dailyPurchase =
        isPurchaseManual && saved?.dailyPurchase !== undefined
          ? roundMoney2(Number(saved.dailyPurchase) || 0)
          : roundMoney2(autoPurchase);

      const dailyExtra = saved?.dailyExtra !== undefined ? roundMoney2(Number(saved.dailyExtra) || 0) : 0;

      const autoCredit = roundMoney2(
        (autoDailyAggregates.creditSalesByDate.get(dateIso) || 0) +
          (autoDailyAggregates.extraCreditByDate.get(dateIso) || 0)
      );
      const isCreditManual = Boolean(saved?.isCreditManual);
      const dailyCredit =
        isCreditManual && saved?.dailyCredit !== undefined
          ? roundMoney2(Number(saved.dailyCredit) || 0)
          : autoCredit;

      const autoRecovery = autoDailyAggregates.recoveryByDate.get(dateIso) || 0;
      const isRecoveryManual = Boolean(saved?.isRecoveryManual);
      const dailyRecovery =
        isRecoveryManual && saved?.dailyRecovery !== undefined
          ? roundMoney2(Number(saved.dailyRecovery) || 0)
          : roundMoney2(autoRecovery);

      const bwDay = bwData[dateIso];
      const dailyKitchen = roundMoney2(bwDay?.kitchenTotal || 0);
      const dailyWallet = roundMoney2(bwDay?.walletMinus || 0);
      const dailyBank = roundMoney2(bwDay?.bankMinus || 0);

      // Bank Received & Easypaisa Received (cash withdrawn from Bank / Easypaisa into physical Cash):
      // Subtracts from Bank / Easypaisa Ledger balance and adds to physical Total Cash & Closing Cash without double counting.
      const bankReceived = bwDay
        ? roundMoney2(bwDay.bankCashReceived || 0)
        : roundMoney2(Math.max(0, Number(saved?.bankReceived ?? saved?.bankRecovery ?? 0) || 0));
      const easypaisaReceived = bwDay
        ? roundMoney2(bwDay.easypaisaCashReceived || 0)
        : roundMoney2(Math.max(0, Number(saved?.easypaisaReceived ?? 0) || 0));
      const otherCashTransfersIn = roundMoney2(bwDay?.otherTransfersIntoCash || 0);

      const autoExpenses = autoDailyAggregates.expensesByDate.get(dateIso) || 0;
      const isExpensesManual = Boolean(saved?.isExpensesManual);
      const dailyExpenses =
        isExpensesManual && saved?.dailyExpenses !== undefined
          ? roundMoney2(Number(saved.dailyExpenses) || 0)
          : roundMoney2(autoExpenses);

      const details = String(saved?.details || '');

      const totalCash = roundMoney2(
        openingCash +
          dailySale +
          dailyRecovery +
          bankReceived +
          easypaisaReceived +
          otherCashTransfersIn
      );

      const closingCash = roundMoney2(
        totalCash +
          dailyExtra -
          dailyPurchase -
          dailyCredit -
          dailyKitchen -
          dailyExpenses -
          dailyWallet -
          dailyBank
      );

      out.push({
        date: displayDate,
        dateIso,
        openingCash,
        isOpeningCashManual: isOpeningManual,
        dailySale,
        dailyPurchase,
        dailyExtra,
        dailyCredit,
        dailyRecovery,
        bankRecovery: bankReceived,
        easypaisaReceived,
        totalCash,
        dailyKitchen,
        dailyExpenses,
        dailyWallet,
        dailyBank,
        walletBalance: bwDay?.walletBalance ?? 0,
        bankBalance: bwDay?.bankBalance ?? 0,
        details,
        closingCash,
        isEditedByUser: Boolean(saved?.isEditedByUser),
        isSaved: Boolean(saved?.isSaved || saved?.isLocked),
        isLocked: Boolean(saved?.isLocked),
        savedAt: saved?.savedAt,
        savedBy: saved?.savedBy,
        lastEditedAt: saved?.lastEditedAt,
        lastEditedBy: saved?.lastEditedBy,
        editAuditLogs: saved?.editAuditLogs,
      });

      runningOpening = closingCash;
    }

    return out;
  };

  // Determine previous month carry-forward if any earlier month had saved overrides or POS activity; otherwise 25,320
  const initialMonthOpeningCash = useMemo(() => {
    const firstIso = `${monthKey}-01`;
    const priorMonthKeys = new Set<string>();

    for (const mk of Object.keys(savedLegacyHisab || {})) {
      if (/^\d{4}-\d{2}$/.test(mk) && mk < monthKey) {
        const vals = Object.values(savedLegacyHisab[mk] || {});
        if (vals.some((v) => v && (v.isEditedByUser || v.isOpeningCashManual || v.isDailySaleManual || (v.dailyExtra ?? 0) !== 0 || Boolean(v.details)))) {
          priorMonthKeys.add(mk);
        }
      }
    }
    for (const d of autoDailyAggregates.salesByDate.keys()) {
      if (d < firstIso) priorMonthKeys.add(d.slice(0, 7));
    }
    for (const d of autoDailyAggregates.purchasesByDate.keys()) {
      if (d < firstIso) priorMonthKeys.add(d.slice(0, 7));
    }
    for (const d of autoDailyAggregates.recoveryByDate.keys()) {
      if (d < firstIso) priorMonthKeys.add(d.slice(0, 7));
    }
    for (const d of autoDailyAggregates.expensesByDate.keys()) {
      if (d < firstIso) priorMonthKeys.add(d.slice(0, 7));
    }

    if (priorMonthKeys.size === 0) {
      return DEFAULT_INITIAL_OPENING_CASH;
    }

    const sortedPrior = Array.from(priorMonthKeys).sort();
    const earliest = sortedPrior[0];
    const [eY, eM] = earliest.split('-').map(Number);
    let curY = eY;
    let curM = eM;
    let carry = DEFAULT_INITIAL_OPENING_CASH;
    let guard = 0;

    while ((curY < selectedYear || (curY === selectedYear && curM < selectedMonth)) && guard < 36) {
      guard++;
      const mRows = buildMonthRows(curY, curM, carry);
      if (mRows.length > 0) {
        carry = mRows[mRows.length - 1].closingCash;
      }
      if (curM === 12) {
        curY += 1;
        curM = 1;
      } else {
        curM += 1;
      }
    }

    return carry;
  }, [monthKey, selectedYear, selectedMonth, savedLegacyHisab, autoDailyAggregates, sharedDetailsStore, transactions, purchases, customerLedgerEntries, expenses]);

  const monthRows = useMemo(
    () => buildMonthRows(selectedYear, selectedMonth, initialMonthOpeningCash, bwMonthMap),
    [selectedYear, selectedMonth, initialMonthOpeningCash, bwMonthMap, savedLegacyHisab, autoDailyAggregates]
  );

  const monthTotals = useMemo(() => {
    return monthRows.reduce(
      (acc, r) => ({
        dailySale: roundMoney2(acc.dailySale + r.dailySale),
        dailyPurchase: roundMoney2(acc.dailyPurchase + r.dailyPurchase),
        dailyExtra: roundMoney2(acc.dailyExtra + r.dailyExtra),
        dailyCredit: roundMoney2(acc.dailyCredit + r.dailyCredit),
        dailyRecovery: roundMoney2(acc.dailyRecovery + r.dailyRecovery),
        dailyKitchen: roundMoney2(acc.dailyKitchen + r.dailyKitchen),
        dailyExpenses: roundMoney2(acc.dailyExpenses + r.dailyExpenses),
        dailyWallet: roundMoney2(acc.dailyWallet + (r.dailyWallet || 0)),
        dailyBank: roundMoney2(acc.dailyBank + (r.dailyBank || 0)),
        bankReceived: roundMoney2(acc.bankReceived + (r.bankRecovery || 0)),
        easypaisaReceived: roundMoney2(acc.easypaisaReceived + (r.easypaisaReceived || 0)),
      }),
      {
        dailySale: 0,
        dailyPurchase: 0,
        dailyExtra: 0,
        dailyCredit: 0,
        dailyRecovery: 0,
        dailyKitchen: 0,
        dailyExpenses: 0,
        dailyWallet: 0,
        dailyBank: 0,
        bankReceived: 0,
        easypaisaReceived: 0,
      }
    );
  }, [monthRows]);

  const activeRow = useMemo(() => {
    return (
      monthRows.find((r) => r.dateIso === activeDateIso) ||
      monthRows.find((r) => r.dateIso === todayIso) ||
      monthRows[0]
    );
  }, [monthRows, activeDateIso, todayIso]);

  const activeSavedRow: StoredDailyHisabRow = useMemo(() => {
    if (!activeRow) return {};
    return savedLegacyHisab[monthKey]?.[activeRow.dateIso] || {};
  }, [savedLegacyHisab, monthKey, activeRow]);

  const isRowSavedLocked = (dateIso: string): boolean => {
    const mKey = dateIso.slice(0, 7);
    const existing = hisabRef.current[mKey]?.[dateIso];
    return Boolean(existing?.isLocked || existing?.isSaved);
  };

  const isRowEditable = (dateIso: string): boolean => {
    if (!isRowSavedLocked(dateIso)) return true;
    return Boolean(canAuthorizeSavedEdit && editingUnlockedDates[dateIso]);
  };

  const activeDateSavedLocked = activeRow ? isRowSavedLocked(activeRow.dateIso) : false;
  const activeDateEditingUnlocked = activeRow ? Boolean(canAuthorizeSavedEdit && editingUnlockedDates[activeRow.dateIso]) : false;
  const activeDateEditable = !activeDateSavedLocked || activeDateEditingUnlocked;

  // Persist changes for a single date cell to localStorage + backend sync
  const updateDateRow = (
    dateIso: string,
    patch: Partial<StoredDailyHisabRow>,
    toastText?: string
  ) => {
    if (!isRowEditable(dateIso)) {
      showNotice('This date is Saved / Locked. Authorized user must press Edit first.');
      return;
    }
    const mKey = dateIso.slice(0, 7);
    const prev = hisabRef.current;
    const monthMap = { ...(prev[mKey] || {}) };
    const existing = monthMap[dateIso] || {};
    const nextRow: StoredDailyHisabRow = {
      ...existing,
      ...patch,
      isEditedByUser: true,
    };
    monthMap[dateIso] = nextRow;
    const nextAll = { ...prev, [mKey]: monthMap };
    hisabRef.current = nextAll;
    setSavedLegacyHisab(nextAll);
    safeStorageSetJson(STORAGE_KEY_HISAB, nextAll);
    onSyncDailyHisab?.(nextAll as Record<string, Record<string, Partial<DailyHisabRow>>>);
    if (toastText) showNotice(toastText);
  };

  const handleSaveOrCommitDayRecord = (row: DailyHisabRow, mode: 'save' | 'save_changes') => {
    const mKey = row.dateIso.slice(0, 7);
    const prev = hisabRef.current;
    const monthMap = { ...(prev[mKey] || {}) };
    const existing = monthMap[row.dateIso] || {};
    const wasLocked = Boolean(existing.isLocked || existing.isSaved);
    if (wasLocked && (!canAuthorizeSavedEdit || !editingUnlockedDates[row.dateIso])) {
      showNotice('Only authorized users can edit & save changes to a locked date.');
      return;
    }
    const nowIso = new Date().toISOString();
    const auditEntry = {
      id: `DHA-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: nowIso,
      dateIso: row.dateIso,
      action: (mode === 'save_changes' || wasLocked ? 'edited' : 'saved') as 'saved' | 'edited',
      actorEmail: actorEmail || 'Owner',
      actorRole: actorRole || 'SHOP_ADMIN',
      summary: `Opening ${fmtRs(row.openingCash)} · Sale ${fmtRs(row.dailySale)} · Closing ${fmtRs(row.closingCash)}`,
    };
    const nextRow: StoredDailyHisabRow = {
      ...existing,
      isEditedByUser: true,
      isSaved: true,
      isLocked: true,
      savedAt: existing.savedAt || nowIso,
      savedBy: existing.savedBy || actorEmail || 'Owner',
      ...(mode === 'save_changes' || wasLocked
        ? { lastEditedAt: nowIso, lastEditedBy: actorEmail || 'Owner' }
        : {}),
      editAuditLogs: [auditEntry, ...(Array.isArray(existing.editAuditLogs) ? existing.editAuditLogs : [])].slice(0, 50),
    };
    monthMap[row.dateIso] = nextRow;
    const nextAll = { ...prev, [mKey]: monthMap };
    hisabRef.current = nextAll;
    setSavedLegacyHisab(nextAll);
    safeStorageSetJson(STORAGE_KEY_HISAB, nextAll);
    onSyncDailyHisab?.(nextAll as Record<string, Record<string, Partial<DailyHisabRow>>>);

    setEditingUnlockedDates((prevUnlocked) => {
      if (!prevUnlocked[row.dateIso]) return prevUnlocked;
      const copy = { ...prevUnlocked };
      delete copy[row.dateIso];
      return copy;
    });
    setDraftCell(null);
    if (activeDateIso === row.dateIso) {
      setIsEditingCardOpening(false);
      setIsEditingCardSale(false);
      setIsEditingCardBankReceived(false);
      setIsEditingCardEasypaisaReceived(false);
    }
    showNotice(
      mode === 'save_changes' || wasLocked
        ? `Changes saved & ${row.date} locked again.`
        : `Daily Hisab for ${row.date} saved & locked.`
    );
  };

  const handleUnlockDayForEdit = (dateIso: string, displayDate: string) => {
    if (!canAuthorizeSavedEdit) {
      showNotice('Only authorized users can unlock and edit a saved record.');
      return;
    }
    setActiveDateIso(dateIso);
    setEditingUnlockedDates((prev) => ({ ...prev, [dateIso]: true }));
    showNotice(`Unlocked ${displayDate} for editing. Press Save Changes when finished.`);
  };

  // Explicit Card-Level Save Handlers for Opening Cash & Today Sale
  const handleSaveCardOpeningCash = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEditOpeningCash || !activeRow || !isRowEditable(activeRow.dateIso)) return;
    const val = roundMoney2(Math.max(0, parseNumericInput(cardOpeningDraft)));
    updateDateRow(
      activeRow.dateIso,
      { openingCash: val, isOpeningCashManual: true },
      `Opening Cash updated to Rs. ${fmtRs(val)}`
    );
    setIsEditingCardOpening(false);
  };

  const handleResetOpeningCash = (dateIso: string) => {
    if (!canEditOpeningCash || !isRowEditable(dateIso)) return;
    updateDateRow(
      dateIso,
      { openingCash: undefined, isOpeningCashManual: false },
      'Opening Cash restored to automatic carry-forward.'
    );
  };

  const handleSaveCardTodaySale = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRow || !isRowEditable(activeRow.dateIso)) return;
    const val = roundMoney2(Math.max(0, parseNumericInput(cardSaleDraft)));
    updateDateRow(
      activeRow.dateIso,
      { dailySale: val, isDailySaleManual: true },
      `Today Sale updated to Rs. ${fmtRs(val)}`
    );
    setIsEditingCardSale(false);
  };

  const handleResetTodaySale = (dateIso: string) => {
    if (!isRowEditable(dateIso)) return;
    updateDateRow(
      dateIso,
      { dailySale: undefined, isDailySaleManual: false },
      'Today Sale restored to automatic POS total.'
    );
  };

  const handleUpdateAccountCashReceived = (
    dateIso: string,
    accountId: 'bank' | 'easypaisa',
    rawAmount: number,
    toastText?: string
  ) => {
    if (!isRowEditable(dateIso)) {
      showNotice('This date is Saved / Locked. Authorized user must press Edit first.');
      return;
    }
    const val = roundMoney2(Math.max(0, Number(rawAmount) || 0));
    const nextStore = setAccountCashReceivedForDate(storeRef.current, {
      dateIso,
      fromAccountId: accountId,
      totalAmount: val,
    });
    storeRef.current = nextStore;
    setSharedDetailsStore(nextStore);
    onSyncDetailsDailyHisab?.(nextStore);

    if (accountId === 'bank') {
      updateDateRow(dateIso, { bankReceived: val, bankRecovery: val }, toastText);
    } else {
      updateDateRow(dateIso, { easypaisaReceived: val }, toastText);
    }
  };

  const handleSaveCardBankReceived = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRow || !isRowEditable(activeRow.dateIso)) return;
    const val = roundMoney2(Math.max(0, parseNumericInput(cardBankReceivedDraft)));
    handleUpdateAccountCashReceived(
      activeRow.dateIso,
      'bank',
      val,
      `Bank Received updated to Rs. ${fmtRs(val)} (${bankName} Ledger & Cash synced)`
    );
    setIsEditingCardBankReceived(false);
  };

  const handleSaveCardEasypaisaReceived = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRow || !isRowEditable(activeRow.dateIso)) return;
    const val = roundMoney2(Math.max(0, parseNumericInput(cardEasypaisaReceivedDraft)));
    handleUpdateAccountCashReceived(
      activeRow.dateIso,
      'easypaisa',
      val,
      `Easypaisa Received updated to Rs. ${fmtRs(val)} (${walletName} Ledger & Cash synced)`
    );
    setIsEditingCardEasypaisaReceived(false);
  };

  // Rename Wallet or Bank Account (persists across Daily Hisab, Details Daily Hisab, and Bank & Wallet Ledger)
  const handleSaveAccountRename = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = accountNameDraft.trim();
    if (!clean || !renameAccountTarget) return;
    const nextStore =
      renameAccountTarget === 'bank'
        ? renameBankAccountInStore(storeRef.current, clean)
        : renameWalletAccountInStore(storeRef.current, clean);
    storeRef.current = nextStore;
    setSharedDetailsStore(nextStore);
    onSyncDetailsDailyHisab?.(nextStore);
    showNotice(`${renameAccountTarget === 'bank' ? 'Bank' : 'Wallet'} renamed to "${clean}"`);
    setRenameAccountTarget(null);
  };

  const handlePrevMonth = () => {
    if (selectedMonth === 1) {
      setSelectedYear((y) => y - 1);
      setSelectedMonth(12);
    } else {
      setSelectedMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (selectedMonth === 12) {
      setSelectedYear((y) => y + 1);
      setSelectedMonth(1);
    } else {
      setSelectedMonth((m) => m + 1);
    }
  };

  const handleExportCSV = () => {
    const headers = [
      '1. DATE',
      '2. OPENING CASH',
      '3. DAILY SALE',
      '4. DAILY PURCHASE',
      '5. EXTRA INCOME',
      '6. CREDIT',
      '7. RECOVERY',
      '8. KITCHEN',
      '9. EXPENSES',
      `10. ${walletName} (-)`,
      `11. ${bankName} (-)`,
      'Bank Received',
      'Easypaisa Received',
      '12. DETAILS',
      '13. CLOSING / REMAINING CASH',
    ];

    const rows = monthRows.map((r) => [
      r.date,
      r.openingCash,
      r.dailySale,
      r.dailyPurchase,
      r.dailyExtra,
      r.dailyCredit,
      r.dailyRecovery,
      r.dailyKitchen,
      r.dailyExpenses,
      r.dailyWallet || 0,
      r.dailyBank || 0,
      r.bankRecovery || 0,
      r.easypaisaReceived || 0,
      `"${(r.details || '').replace(/"/g, '""')}"`,
      r.closingCash,
    ]);

    const totalRow = [
      'TOTAL',
      monthRows[0]?.openingCash || 0,
      monthTotals.dailySale,
      monthTotals.dailyPurchase,
      monthTotals.dailyExtra,
      monthTotals.dailyCredit,
      monthTotals.dailyRecovery,
      monthTotals.dailyKitchen,
      monthTotals.dailyExpenses,
      monthTotals.dailyWallet,
      monthTotals.dailyBank,
      monthTotals.bankReceived,
      monthTotals.easypaisaReceived,
      '',
      monthRows[monthRows.length - 1]?.closingCash || 0,
    ];

    const csvContent =
      'data:text/csv;charset=utf-8,\uFEFF' +
      [headers.join(','), ...rows.map((r) => r.join(',')), totalRow.join(',')].join('\n');

    const link = document.createElement('a');
    link.setAttribute('href', encodeURI(csvContent));
    link.setAttribute('download', `Waqas_Mart_Daily_Hisab_${monthKey}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handlePrintDailyHisab = async () => {
    setIsPrinting(true);
    setPrintFeedback(null);
    const result = await printDailyHisabReport(
      `${activeMonthName} ${selectedYear}`,
      monthRows,
      {
        sale: monthTotals.dailySale,
        purchase: monthTotals.dailyPurchase,
        extra: monthTotals.dailyExtra,
        credit: monthTotals.dailyCredit,
        recovery: monthTotals.dailyRecovery,
        bankRecovery: monthTotals.bankReceived,
        easypaisaReceived: monthTotals.easypaisaReceived,
        kitchen: monthTotals.dailyKitchen,
        expenses: monthTotals.dailyExpenses,
        wallet: monthTotals.dailyWallet,
        bank: monthTotals.dailyBank,
        closingCash: monthRows[monthRows.length - 1]?.closingCash || 0,
      },
      branding,
      { walletName, bankName }
    );
    setIsPrinting(false);
    setPrintFeedback({ type: result.ok ? 'success' : 'error', message: result.message });
  };

  const storeTitle = branding?.storeName?.trim() || 'WAQAS MART';
  const activeWalletBal = activeRow?.walletBalance ?? bwMonthMap[activeRow?.dateIso || todayIso]?.walletBalance ?? 0;
  const activeBankBal = activeRow?.bankBalance ?? bwMonthMap[activeRow?.dateIso || todayIso]?.bankBalance ?? 0;

  return (
    <div
      data-testid="main-daily-hisab-page"
      className="flex-1 w-full min-h-full bg-[#f8fafc] text-slate-900 font-sans flex flex-col"
    >
      <FullScreenPageHeader
        title="Daily Hisab"
        urduTitle="روزانہ حساب کھاتہ"
        subtitle={`Excel Cash Register · Separate ${walletName} & ${bankName} Tracking`}
        icon={<FileSpreadsheet className="w-5 h-5 lg:w-6 lg:h-6 text-amber-300" />}
        storeName={storeTitle}
        onBackToHome={onBackToHome}
        badge={`${activeMonthName} ${selectedYear}`}
        badgeColor="bg-amber-500/20 text-amber-300 border-amber-400/50"
        actions={
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            {onNavigateToDetailsDailyHisab && (
              <button
                type="button"
                onClick={onNavigateToDetailsDailyHisab}
                className="px-2.5 py-1.5 lg:px-3.5 lg:py-2 bg-neutral-900 hover:bg-neutral-800 text-amber-300 border border-amber-500/40 font-bold rounded-xl text-xs lg:text-sm flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <BookOpen className="w-3.5 h-3.5 lg:w-4 lg:h-4" />
                <span className="hidden sm:inline">Details Daily Hisab</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setIsPrintModalOpen(true)}
              className="px-2.5 py-1.5 lg:px-3.5 lg:py-2 bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 font-bold rounded-xl text-xs lg:text-sm cursor-pointer whitespace-nowrap"
            >
              Preview
            </button>
            <button
              type="button"
              onClick={handlePrintDailyHisab}
              disabled={isPrinting}
              className="px-2.5 py-1.5 lg:px-4 lg:py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-black rounded-xl text-xs lg:text-sm flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-50"
            >
              <Printer className="w-3.5 h-3.5 lg:w-4 lg:h-4" />
              <span>{isPrinting ? 'Printing...' : 'Print Register'}</span>
            </button>
            <button
              type="button"
              onClick={handleExportCSV}
              className="px-2.5 py-1.5 lg:px-3.5 lg:py-2 bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 font-bold rounded-xl text-xs lg:text-sm flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 lg:w-4 lg:h-4 text-amber-400" />
              <span className="hidden sm:inline">CSV Export</span>
            </button>
          </div>
        }
      />

      <div className="flex-1 min-h-0 p-3 sm:p-4 lg:p-6 w-full max-w-[1920px] mx-auto space-y-4 lg:space-y-5 overflow-y-auto hisab-scrollbar-visible">
        {(saveSuccessMsg || printFeedback) && (
          <div
            className={`px-4 py-2.5 lg:px-5 lg:py-3 rounded-xl border flex items-center justify-between gap-2 text-xs lg:text-sm font-bold ${
              printFeedback?.type === 'error'
                ? 'bg-red-50 border-red-200 text-red-700'
                : 'bg-emerald-50 border-emerald-200 text-emerald-800'
            }`}
          >
            <div className="flex items-center gap-2">
              {printFeedback?.type === 'error' ? (
                <AlertCircle className="w-4 h-4 text-red-500 shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              )}
              <span>{printFeedback?.message || saveSuccessMsg}</span>
            </div>
            <button
              type="button"
              onClick={() => {
                setSaveSuccessMsg(null);
                setPrintFeedback(null);
              }}
              className="text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* MONTH / YEAR NAVIGATION & QUICK LINKS */}
        <div className="bg-white border border-slate-200 lg:border-amber-300/70 rounded-2xl p-3 sm:p-4 lg:p-5 flex flex-wrap items-center justify-between gap-3 shadow-xs lg:shadow-sm">
          <div className="flex flex-wrap items-center gap-2 lg:gap-2.5">
            <button
              type="button"
              onClick={handlePrevMonth}
              className="p-2 lg:h-11 lg:w-11 lg:flex lg:items-center lg:justify-center rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-200 text-slate-700 cursor-pointer"
              title="Previous Month"
              aria-label="Previous Month"
            >
              <ChevronLeft className="w-4 h-4 lg:w-5 lg:h-5" />
            </button>
            <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5 lg:px-3.5 lg:h-11">
              <Calendar className="w-4 h-4 text-amber-600" />
              <select
                aria-label="Select Month"
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(Number(e.target.value))}
                className="bg-transparent text-slate-900 text-xs lg:text-sm font-extrabold focus:outline-none cursor-pointer"
              >
                {monthNames.map((name, idx) => (
                  <option key={name} value={idx + 1}>
                    {name}
                  </option>
                ))}
              </select>
            </div>
            <AppYearPickerButton
              year={selectedYear}
              onChange={(y) => setSelectedYear(y)}
              minYear={1990}
              maxYear={2150}
            />
            <button
              type="button"
              onClick={handleNextMonth}
              className="p-2 lg:h-11 lg:w-11 lg:flex lg:items-center lg:justify-center rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-200 text-slate-700 cursor-pointer"
              title="Next Month"
              aria-label="Next Month"
            >
              <ChevronRight className="w-4 h-4 lg:w-5 lg:h-5" />
            </button>
            <button
              type="button"
              onClick={() => {
                const now = getLocalTodayIso();
                setSelectedYear(Number(now.slice(0, 4)));
                setSelectedMonth(Number(now.slice(5, 7)));
                setActiveDateIso(now);
              }}
              className="px-3 py-2 lg:px-5 lg:h-11 rounded-xl bg-neutral-950 hover:bg-neutral-800 text-amber-300 border border-amber-500/70 text-xs lg:text-sm font-black cursor-pointer"
            >
              Today
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs lg:text-sm">
            {onNavigateToBankWalletLedger && (
              <button
                type="button"
                data-testid="main-hisab-bank-wallet-ledger-btn"
                onClick={onNavigateToBankWalletLedger}
                className="px-3 py-2 lg:px-4 lg:h-11 bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-200 rounded-xl font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Landmark className="w-4 h-4 text-blue-600" />
                <span>Bank & Wallet Ledger</span>
              </button>
            )}
            {onNavigateToLedgers && (
              <button
                type="button"
                onClick={onNavigateToLedgers}
                className="px-3 py-2 lg:px-4 lg:h-11 bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-200 rounded-xl font-bold cursor-pointer"
              >
                Customer Ledgers
              </button>
            )}
            {onNavigateToSummary && (
              <button
                type="button"
                onClick={onNavigateToSummary}
                className="px-3 py-2 lg:px-4 lg:h-11 bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-200 rounded-xl font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <TrendingUp className="w-4 h-4 text-emerald-600" />
                <span>Sale Summary</span>
              </button>
            )}
          </div>
        </div>

        {/* ACTIVE DAY SUMMARY CARDS + SEPARATE WALLET, BANK, BANK RECEIVED & EASYPAISA RECEIVED BAR */}
        <div
          data-testid="main-hisab-wallet-bank-bar"
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 lg:gap-4"
        >
          {/* 1. OPENING CASH CARD (WITH EDITING OPTION) */}
          <div className="bg-white border border-slate-200 lg:border-amber-300/70 rounded-2xl p-3.5 lg:p-5 shadow-xs lg:shadow-sm flex flex-col justify-between">
            <div className="flex items-center justify-between gap-1.5">
              <div>
                <span className="text-[11px] lg:text-xs font-extrabold uppercase tracking-wider text-slate-600 block">
                  Opening Cash
                </span>
                <span className="text-[10px] lg:text-xs font-semibold text-slate-400">
                  {activeRow?.date || ''} {activeRow?.isOpeningCashManual ? '· Edited' : '· Auto'}
                </span>
              </div>
              <div className="flex items-center gap-1">
                {canEditOpeningCash && activeDateEditable ? (
                  <button
                    type="button"
                    data-testid="main-hisab-edit-opening-cash-btn"
                    onClick={() => {
                      setCardOpeningDraft(String(activeRow?.openingCash ?? 0));
                      setIsEditingCardOpening((v) => !v);
                    }}
                    title="Edit Opening Cash"
                    className="px-2 py-1 lg:px-2.5 lg:py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 text-[11px] lg:text-xs font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <Edit3 className="w-3 h-3 lg:w-3.5 lg:h-3.5" />
                    <span>Edit</span>
                  </button>
                ) : (
                  <span title={activeDateSavedLocked ? 'Saved & Locked' : 'Authorized edit only'} className="p-1 text-slate-400">
                    <Lock className="w-3.5 h-3.5" />
                  </span>
                )}
                {canEditOpeningCash && activeDateEditable && activeRow?.isOpeningCashManual && (
                  <button
                    type="button"
                    onClick={() => activeRow && handleResetOpeningCash(activeRow.dateIso)}
                    title="Reset Opening Cash to Auto"
                    className="p-1 lg:p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3 lg:w-3.5 lg:h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {isEditingCardOpening && canEditOpeningCash && activeDateEditable ? (
              <form onSubmit={handleSaveCardOpeningCash} className="mt-2.5 flex items-center gap-1.5">
                <input
                  type="number"
                  step="any"
                  min="0"
                  aria-label="Edit Opening Cash"
                  data-testid="main-hisab-card-opening-input"
                  value={cardOpeningDraft}
                  onChange={(e) => setCardOpeningDraft(e.target.value)}
                  className="w-full px-2 py-1 lg:px-3 lg:h-10 rounded-lg border border-amber-400 bg-amber-50/40 text-slate-900 font-mono font-bold text-xs lg:text-sm text-right focus:outline-none"
                  autoFocus
                />
                <button
                  type="submit"
                  data-testid="main-hisab-card-opening-save"
                  className="px-2 py-1 lg:px-3 lg:h-10 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] lg:text-xs font-bold cursor-pointer"
                >
                  Save
                </button>
              </form>
            ) : (
              <div className="mt-2.5 text-lg lg:text-2xl font-black font-mono text-slate-900 tabular-nums">
                Rs. {fmtRs(activeRow?.openingCash || 0)}
              </div>
            )}
          </div>

          {/* 2. TODAY SALE CARD (WITH EDITING OPTION) */}
          <div className="bg-white border border-emerald-200 rounded-2xl p-3.5 lg:p-5 shadow-xs lg:shadow-sm flex flex-col justify-between">
            <div className="flex items-center justify-between gap-1.5">
              <div>
                <span className="text-[11px] lg:text-xs font-extrabold uppercase tracking-wider text-emerald-700 block">
                  Today Sale
                </span>
                <span className="text-[10px] lg:text-xs font-semibold text-slate-400">
                  {activeRow?.date || ''} {activeSavedRow.isDailySaleManual ? '· Edited' : '· Auto POS'}
                </span>
              </div>
              <div className="flex items-center gap-1">
                {activeDateEditable ? (
                  <button
                    type="button"
                    data-testid="main-hisab-edit-today-sale-btn"
                    onClick={() => {
                      setCardSaleDraft(String(activeRow?.dailySale ?? 0));
                      setIsEditingCardSale((v) => !v);
                    }}
                    title="Edit Today Sale"
                    className="px-2 py-1 lg:px-2.5 lg:py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-[11px] lg:text-xs font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <Edit3 className="w-3 h-3 lg:w-3.5 lg:h-3.5" />
                    <span>Edit</span>
                  </button>
                ) : (
                  <span title="Saved & Locked" className="p-1 text-slate-400">
                    <Lock className="w-3.5 h-3.5" />
                  </span>
                )}
                {activeDateEditable && activeSavedRow.isDailySaleManual && (
                  <button
                    type="button"
                    onClick={() => activeRow && handleResetTodaySale(activeRow.dateIso)}
                    title="Reset Today Sale to Auto POS"
                    className="p-1 lg:p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3 lg:w-3.5 lg:h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {isEditingCardSale && activeDateEditable ? (
              <form onSubmit={handleSaveCardTodaySale} className="mt-2.5 flex items-center gap-1.5">
                <input
                  type="number"
                  step="any"
                  min="0"
                  aria-label="Edit Today Sale"
                  data-testid="main-hisab-card-sale-input"
                  value={cardSaleDraft}
                  onChange={(e) => setCardSaleDraft(e.target.value)}
                  className="w-full px-2 py-1 lg:px-3 lg:h-10 rounded-lg border border-emerald-500 bg-emerald-50/40 text-slate-900 font-mono font-bold text-xs lg:text-sm text-right focus:outline-none"
                  autoFocus
                />
                <button
                  type="submit"
                  data-testid="main-hisab-card-sale-save"
                  className="px-2 py-1 lg:px-3 lg:h-10 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] lg:text-xs font-bold cursor-pointer"
                >
                  Save
                </button>
              </form>
            ) : (
              <div className="mt-2.5 text-lg lg:text-2xl font-black font-mono text-emerald-700 tabular-nums">
                Rs. {fmtRs(activeRow?.dailySale || 0)}
              </div>
            )}
          </div>

          {/* 3. AUTOMATIC KITCHEN CARD */}
          <div className="bg-white border border-orange-200 rounded-2xl p-3.5 lg:p-5 shadow-xs lg:shadow-sm flex flex-col justify-between">
            <div className="flex items-center justify-between gap-1.5">
              <span className="text-[11px] lg:text-xs font-extrabold uppercase tracking-wider text-orange-700">
                Kitchen (−)
              </span>
              <span className="text-[10px] lg:text-xs font-bold text-orange-600 uppercase">Auto</span>
            </div>
            <div className="mt-2 flex items-baseline justify-between gap-2">
              <span
                data-testid="main-hisab-kitchen-value"
                className="text-base lg:text-2xl font-black font-mono text-rose-600 tabular-nums"
              >
                − {fmtRs(activeRow?.dailyKitchen || 0)}
              </span>
              <span className="text-[10px] lg:text-xs text-slate-400 font-semibold">
                {activeRow?.date || ''}
              </span>
            </div>
          </div>

          {/* 4. CLOSING / REMAINING CASH CARD (BLACK & GOLD) */}
          <div
            data-testid="main-hisab-closing-cash-card"
            className="bg-neutral-950 border-2 border-amber-400/80 rounded-2xl p-3.5 lg:p-5 shadow-md flex flex-col justify-between text-white"
          >
            <div className="flex items-center justify-between gap-1.5">
              <span className="text-[11px] lg:text-xs font-extrabold uppercase tracking-wider text-amber-300">
                Closing Cash
              </span>
              <span className="text-[10px] lg:text-xs font-semibold text-amber-200/80">
                {activeRow?.date || ''}
              </span>
            </div>
            <div className="mt-2.5 text-lg lg:text-2xl font-black font-mono text-amber-300 tabular-nums">
              Rs. {fmtRs(activeRow?.closingCash || 0)}
            </div>
          </div>

          {/* 5. SEPARATE WALLET CARD (AUTOMATIC + EDITABLE NAME) */}
          <div
            data-testid="main-hisab-wallet-card"
            className="bg-white border border-teal-200 rounded-2xl p-3.5 lg:p-5 shadow-xs lg:shadow-sm flex flex-col justify-between"
          >
            <div className="flex items-center justify-between gap-1.5">
              <div className="flex items-center gap-1.5 min-w-0">
                <Wallet className="w-4 h-4 lg:w-5 lg:h-5 text-teal-600 shrink-0" />
                <span
                  data-testid="main-hisab-wallet-name"
                  className="text-xs lg:text-sm font-extrabold text-teal-900 truncate"
                >
                  {walletName}
                </span>
                <button
                  type="button"
                  data-testid="main-hisab-edit-wallet-btn"
                  onClick={() => {
                    setAccountNameDraft(walletName);
                    setRenameAccountTarget('wallet');
                  }}
                  title="Edit Wallet Name"
                  className="p-1 lg:p-1.5 rounded-lg bg-teal-50 hover:bg-teal-100 text-teal-700 border border-teal-200 cursor-pointer shrink-0"
                >
                  <Edit3 className="w-3 h-3 lg:w-3.5 lg:h-3.5" />
                </button>
              </div>
              <span className="text-[10px] lg:text-xs font-bold text-teal-600 uppercase">Auto</span>
            </div>
            <div className="mt-2 flex items-baseline justify-between gap-2">
              <span
                data-testid="main-hisab-wallet-value"
                className="text-base lg:text-xl font-black font-mono text-rose-600 tabular-nums"
              >
                − {fmtRs(activeRow?.dailyWallet || 0)}
              </span>
              <span
                data-testid="main-hisab-wallet-balance"
                className="text-[11px] lg:text-xs font-bold text-teal-800 tabular-nums"
              >
                Balance: Rs. {fmtRs(activeWalletBal)}
              </span>
            </div>
          </div>

          {/* 6. SEPARATE BANK CARD (AUTOMATIC + EDITABLE NAME) */}
          <div
            data-testid="main-hisab-bank-card"
            className="bg-white border border-blue-200 rounded-2xl p-3.5 lg:p-5 shadow-xs lg:shadow-sm flex flex-col justify-between"
          >
            <div className="flex items-center justify-between gap-1.5">
              <div className="flex items-center gap-1.5 min-w-0">
                <Landmark className="w-4 h-4 lg:w-5 lg:h-5 text-blue-600 shrink-0" />
                <span
                  data-testid="main-hisab-bank-name"
                  className="text-xs lg:text-sm font-extrabold text-blue-900 truncate"
                >
                  {bankName}
                </span>
                <button
                  type="button"
                  data-testid="main-hisab-edit-bank-btn"
                  onClick={() => {
                    setAccountNameDraft(bankName);
                    setRenameAccountTarget('bank');
                  }}
                  title="Edit Bank Name"
                  className="p-1 lg:p-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 cursor-pointer shrink-0"
                >
                  <Edit3 className="w-3 h-3 lg:w-3.5 lg:h-3.5" />
                </button>
              </div>
              <span className="text-[10px] lg:text-xs font-bold text-blue-600 uppercase">Auto</span>
            </div>
            <div className="mt-2 flex items-baseline justify-between gap-2">
              <span
                data-testid="main-hisab-bank-value"
                className="text-base lg:text-xl font-black font-mono text-rose-600 tabular-nums"
              >
                − {fmtRs(activeRow?.dailyBank || 0)}
              </span>
              <span
                data-testid="main-hisab-bank-balance"
                className="text-[11px] lg:text-xs font-bold text-blue-800 tabular-nums"
              >
                Balance: Rs. {fmtRs(activeBankBal)}
              </span>
            </div>
          </div>

          {/* 7. BANK RECEIVED (WITHDRAWN FROM BANK -> PHYSICAL CASH) */}
          <div
            data-testid="main-hisab-bank-received-card"
            className="bg-white border border-sky-200 rounded-2xl p-3.5 lg:p-5 shadow-xs lg:shadow-sm flex flex-col justify-between"
          >
            <div className="flex items-center justify-between gap-1.5">
              <div>
                <span className="text-[11px] lg:text-xs font-extrabold uppercase tracking-wider text-sky-800 block">
                  Bank Received
                </span>
                <span className="text-[10px] lg:text-xs font-semibold text-slate-500">
                  {activeRow?.date || ''} · − {bankName} Bal · + Cash
                </span>
              </div>
              {activeDateEditable ? (
                <button
                  type="button"
                  data-testid="main-hisab-edit-bank-received-btn"
                  onClick={() => {
                    setCardBankReceivedDraft(String(activeRow?.bankRecovery ?? 0));
                    setIsEditingCardBankReceived((v) => !v);
                  }}
                  title="Edit Bank Received"
                  className="px-2 py-1 lg:px-2.5 lg:py-1.5 rounded-lg bg-sky-50 hover:bg-sky-100 text-sky-700 border border-sky-200 text-[11px] lg:text-xs font-bold flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <Edit3 className="w-3 h-3 lg:w-3.5 lg:h-3.5" />
                  <span>Edit</span>
                </button>
              ) : (
                <span title="Saved & Locked" className="p-1 text-slate-400">
                  <Lock className="w-3.5 h-3.5" />
                </span>
              )}
            </div>

            {isEditingCardBankReceived && activeDateEditable ? (
              <form onSubmit={handleSaveCardBankReceived} className="mt-2.5 flex items-center gap-1.5">
                <input
                  type="number"
                  step="any"
                  min="0"
                  aria-label="Edit Bank Received"
                  data-testid="main-hisab-card-bank-received-input"
                  value={cardBankReceivedDraft}
                  onChange={(e) => setCardBankReceivedDraft(e.target.value)}
                  className="w-full px-2 py-1 lg:px-3 lg:h-10 rounded-lg border border-sky-500 bg-sky-50/40 text-slate-900 font-mono font-bold text-xs lg:text-sm text-right focus:outline-none"
                  autoFocus
                />
                <button
                  type="submit"
                  data-testid="main-hisab-card-bank-received-save"
                  className="px-2 py-1 lg:px-3 lg:h-10 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-[11px] lg:text-xs font-bold cursor-pointer"
                >
                  Save
                </button>
              </form>
            ) : (
              <div
                data-testid="main-hisab-bank-received-value"
                className="mt-2.5 text-lg lg:text-2xl font-black font-mono text-sky-700 tabular-nums"
              >
                Rs. {fmtRs(activeRow?.bankRecovery || 0)}
              </div>
            )}
          </div>

          {/* 8. EASYPAISA RECEIVED (WITHDRAWN FROM EASYPAISA -> PHYSICAL CASH) */}
          <div
            data-testid="main-hisab-easypaisa-received-card"
            className="bg-white border border-emerald-200 rounded-2xl p-3.5 lg:p-5 shadow-xs lg:shadow-sm flex flex-col justify-between"
          >
            <div className="flex items-center justify-between gap-1.5">
              <div>
                <span className="text-[11px] lg:text-xs font-extrabold uppercase tracking-wider text-teal-800 block">
                  Easypaisa Received
                </span>
                <span className="text-[10px] lg:text-xs font-semibold text-slate-500">
                  {activeRow?.date || ''} · − {walletName} Bal · + Cash
                </span>
              </div>
              {activeDateEditable ? (
                <button
                  type="button"
                  data-testid="main-hisab-edit-easypaisa-received-btn"
                  onClick={() => {
                    setCardEasypaisaReceivedDraft(String(activeRow?.easypaisaReceived ?? 0));
                    setIsEditingCardEasypaisaReceived((v) => !v);
                  }}
                  title="Edit Easypaisa Received"
                  className="px-2 py-1 lg:px-2.5 lg:py-1.5 rounded-lg bg-teal-50 hover:bg-teal-100 text-teal-700 border border-teal-200 text-[11px] lg:text-xs font-bold flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <Edit3 className="w-3 h-3 lg:w-3.5 lg:h-3.5" />
                  <span>Edit</span>
                </button>
              ) : (
                <span title="Saved & Locked" className="p-1 text-slate-400">
                  <Lock className="w-3.5 h-3.5" />
                </span>
              )}
            </div>

            {isEditingCardEasypaisaReceived && activeDateEditable ? (
              <form onSubmit={handleSaveCardEasypaisaReceived} className="mt-2.5 flex items-center gap-1.5">
                <input
                  type="number"
                  step="any"
                  min="0"
                  aria-label="Edit Easypaisa Received"
                  data-testid="main-hisab-card-easypaisa-received-input"
                  value={cardEasypaisaReceivedDraft}
                  onChange={(e) => setCardEasypaisaReceivedDraft(e.target.value)}
                  className="w-full px-2 py-1 lg:px-3 lg:h-10 rounded-lg border border-teal-500 bg-teal-50/40 text-slate-900 font-mono font-bold text-xs lg:text-sm text-right focus:outline-none"
                  autoFocus
                />
                <button
                  type="submit"
                  data-testid="main-hisab-card-easypaisa-received-save"
                  className="px-2 py-1 lg:px-3 lg:h-10 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-[11px] lg:text-xs font-bold cursor-pointer"
                >
                  Save
                </button>
              </form>
            ) : (
              <div
                data-testid="main-hisab-easypaisa-received-value"
                className="mt-2.5 text-lg lg:text-2xl font-black font-mono text-teal-700 tabular-nums"
              >
                Rs. {fmtRs(activeRow?.easypaisaReceived || 0)}
              </div>
            )}
          </div>
        </div>

        {/* ORIGINAL EXCEL MONTHLY REGISTER TABLE + SYNCED BANK RECEIVED & EASYPAISA RECEIVED */}
        <div className="bg-white border border-slate-200 lg:border-2 lg:border-amber-400/60 rounded-2xl shadow-sm lg:shadow-md overflow-hidden">
          <div
            data-testid="main-hisab-sheet-banner"
            className="px-4 py-2.5 lg:px-6 lg:py-4 bg-neutral-950 text-white border-b-2 border-amber-500/75 flex flex-wrap items-center justify-between gap-2 lg:gap-3"
          >
            <div className="flex flex-wrap items-center gap-2 lg:gap-3">
              <FileSpreadsheet className="w-4 h-4 lg:w-5 lg:h-5 text-amber-400" />
              <h2 className="text-xs sm:text-sm lg:text-lg font-black tracking-wide text-amber-300">
                {activeMonthName} {selectedYear} — Daily Hisab Sheet
              </h2>
              {activeRow && (
                <div className="flex flex-wrap items-center gap-1.5 ml-1">
                  <span className="text-[11px] lg:text-xs font-mono text-amber-100/80">
                    ({activeRow.date})
                  </span>
                  {activeDateSavedLocked && !activeDateEditingUnlocked ? (
                    <>
                      <span
                        data-testid="main-hisab-active-status"
                        className="inline-flex items-center gap-1 px-2 py-0.5 lg:px-2.5 lg:py-1 rounded-md bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 text-[10px] lg:text-xs font-black"
                      >
                        <Lock className="w-3 h-3" /> Saved / Locked
                      </span>
                      {canAuthorizeSavedEdit && (
                        <button
                          type="button"
                          data-testid="main-hisab-active-edit-btn"
                          onClick={() => handleUnlockDayForEdit(activeRow.dateIso, activeRow.date)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 lg:px-3.5 lg:py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-[11px] lg:text-xs font-black cursor-pointer"
                        >
                          <Edit3 className="w-3 h-3 lg:w-3.5 lg:h-3.5" /> Edit
                        </button>
                      )}
                    </>
                  ) : activeDateSavedLocked && activeDateEditingUnlocked ? (
                    <>
                      <span
                        data-testid="main-hisab-active-status"
                        className="inline-flex items-center gap-1 px-2 py-0.5 lg:px-2.5 lg:py-1 rounded-md bg-amber-500/20 border border-amber-400/40 text-amber-300 text-[10px] lg:text-xs font-black"
                      >
                        <Unlock className="w-3 h-3" /> Editing
                      </span>
                      <button
                        type="button"
                        data-testid="main-hisab-active-save-changes-btn"
                        onClick={() => handleSaveOrCommitDayRecord(activeRow, 'save_changes')}
                        className="inline-flex items-center gap-1 px-2.5 py-1 lg:px-3.5 lg:py-1.5 rounded-lg bg-blue-500 hover:bg-blue-400 text-white text-[11px] lg:text-xs font-black cursor-pointer"
                      >
                        <Save className="w-3 h-3 lg:w-3.5 lg:h-3.5" /> Save Changes
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      data-testid="main-hisab-active-save-btn"
                      onClick={() => handleSaveOrCommitDayRecord(activeRow, 'save')}
                      className="inline-flex items-center gap-1 px-2.5 py-1 lg:px-3.5 lg:py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-[11px] lg:text-xs font-black cursor-pointer"
                    >
                      <Save className="w-3 h-3 lg:w-3.5 lg:h-3.5" /> Save Day
                    </button>
                  )}
                </div>
              )}
            </div>
            <span className="text-[11px] lg:text-xs text-amber-100/80 font-semibold">
              Bank Received & Easypaisa Received subtract from Bank / {walletName} Ledger & add to Cash
            </span>
          </div>

          {/* DESKTOP SYNCED TOP HORIZONTAL SCROLLBAR + LEFT / RIGHT NUDGE CONTROLS */}
          <div className="hidden lg:flex items-center gap-3 px-6 py-2.5 bg-amber-50/70 border-b border-amber-200">
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                data-testid="main-hisab-scroll-left-btn"
                onClick={() => scrollTableHorizontal(-320)}
                className="px-2.5 py-1.5 rounded-lg bg-neutral-950 hover:bg-neutral-800 text-amber-300 border border-amber-500/60 text-xs font-extrabold flex items-center gap-1 cursor-pointer"
                title="Scroll Register Left"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Left</span>
              </button>
              <button
                type="button"
                data-testid="main-hisab-scroll-right-btn"
                onClick={() => scrollTableHorizontal(320)}
                className="px-2.5 py-1.5 rounded-lg bg-neutral-950 hover:bg-neutral-800 text-amber-300 border border-amber-500/60 text-xs font-extrabold flex items-center gap-1 cursor-pointer"
                title="Scroll Register Right"
              >
                <span>Right</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
            <div
              ref={topScrollbarRef}
              data-testid="main-hisab-top-scrollbar"
              onScroll={syncTopToMain}
              className="flex-1 overflow-x-auto overflow-y-hidden hisab-scrollbar-visible"
            >
              <div className="min-w-[2520px] h-px" />
            </div>
            <span className="text-[11px] font-bold text-slate-600 shrink-0 whitespace-nowrap">
              Shift + Wheel to scroll horizontally
            </span>
          </div>

          <div
            ref={tableScrollRef}
            data-testid="main-hisab-table-scroll"
            onScroll={syncMainToTop}
            onWheel={handleHorizontalWheelScroll}
            className="overflow-x-auto hisab-scrollbar-visible"
          >
            <table
              data-testid="daily-hisab-table"
              className="w-full min-w-[1620px] lg:min-w-[2520px] text-xs lg:text-sm border-collapse"
            >
              <thead className="bg-neutral-950 text-amber-200 border-b-2 border-amber-500/70">
                <tr>
                  <th className="sticky left-0 z-20 bg-neutral-950 text-amber-300 px-3 py-2.5 lg:min-w-[270px] lg:px-4 lg:py-3.5 text-left font-black border-r border-amber-500/40 whitespace-nowrap">
                    1. DATE
                  </th>
                  <th className="px-2.5 py-2.5 lg:px-3.5 lg:py-3.5 text-right font-black border-r border-neutral-800 whitespace-nowrap">
                    2. OPENING CASH
                  </th>
                  <th className="px-2.5 py-2.5 lg:px-3.5 lg:py-3.5 text-right font-black border-r border-neutral-800 whitespace-nowrap text-emerald-300">
                    3. DAILY SALE
                  </th>
                  <th className="px-2.5 py-2.5 lg:px-3.5 lg:py-3.5 text-right font-black border-r border-neutral-800 whitespace-nowrap text-rose-300">
                    4. DAILY PURCHASE
                  </th>
                  <th className="px-2.5 py-2.5 lg:px-3.5 lg:py-3.5 text-right font-black border-r border-neutral-800 whitespace-nowrap">
                    5. EXTRA INCOME
                  </th>
                  <th className="px-2.5 py-2.5 lg:px-3.5 lg:py-3.5 text-right font-black border-r border-neutral-800 whitespace-nowrap text-rose-300">
                    6. CREDIT
                  </th>
                  <th className="px-2.5 py-2.5 lg:px-3.5 lg:py-3.5 text-right font-black border-r border-neutral-800 whitespace-nowrap text-emerald-300">
                    7. RECOVERY
                  </th>
                  <th className="px-2.5 py-2.5 lg:px-3.5 lg:py-3.5 text-right font-black border-r border-neutral-800 whitespace-nowrap text-orange-300">
                    8. KITCHEN
                  </th>
                  <th className="px-2.5 py-2.5 lg:px-3.5 lg:py-3.5 text-right font-black border-r border-neutral-800 whitespace-nowrap text-rose-300">
                    9. EXPENSES
                  </th>
                  <th className="px-2.5 py-2.5 lg:px-3.5 lg:py-3.5 text-right font-black border-r border-neutral-800 whitespace-nowrap text-teal-300">
                    10. {walletName} (−)
                  </th>
                  <th className="px-2.5 py-2.5 lg:px-3.5 lg:py-3.5 text-right font-black border-r border-neutral-800 whitespace-nowrap text-blue-300">
                    11. {bankName} (−)
                  </th>
                  <th className="px-2.5 py-2.5 lg:px-3.5 lg:py-3.5 text-right font-black border-r border-neutral-800 whitespace-nowrap text-sky-300 bg-neutral-900">
                    Bank Received
                  </th>
                  <th className="px-2.5 py-2.5 lg:px-3.5 lg:py-3.5 text-right font-black border-r border-neutral-800 whitespace-nowrap text-teal-300 bg-neutral-900">
                    Easypaisa Received
                  </th>
                  <th className="px-2.5 py-2.5 lg:px-3.5 lg:py-3.5 text-left font-black border-r border-neutral-800 whitespace-nowrap min-w-[160px] lg:min-w-[220px]">
                    12. DETAILS
                  </th>
                  <th className="px-3 py-2.5 lg:px-4 lg:py-3.5 text-right font-black whitespace-nowrap bg-neutral-900 text-amber-300 border-l border-amber-500/50">
                    13. CLOSING / REMAINING CASH
                  </th>
                </tr>
              </thead>

              <tbody className="divide-y divide-slate-200">
                {monthRows.map((row) => {
                  const isToday = row.dateIso === todayIso;
                  const isSelected = row.dateIso === activeDateIso;
                  const savedMeta = savedLegacyHisab[monthKey]?.[row.dateIso] || {};
                  const rowSavedLocked = Boolean(savedMeta.isLocked || savedMeta.isSaved);
                  const rowEditingUnlocked = Boolean(canAuthorizeSavedEdit && editingUnlockedDates[row.dateIso]);
                  const rowEditable = !rowSavedLocked || rowEditingUnlocked;
                  const openCellKey = `${row.dateIso}:openingCash`;
                  const saleCellKey = `${row.dateIso}:dailySale`;
                  const purCellKey = `${row.dateIso}:dailyPurchase`;
                  const extraCellKey = `${row.dateIso}:dailyExtra`;
                  const credCellKey = `${row.dateIso}:dailyCredit`;
                  const recCellKey = `${row.dateIso}:dailyRecovery`;
                  const expCellKey = `${row.dateIso}:dailyExpenses`;
                  const bankRecCellKey = `${row.dateIso}:bankReceived`;
                  const epRecCellKey = `${row.dateIso}:easypaisaReceived`;

                  return (
                    <tr
                      key={row.dateIso}
                      data-testid={`main-hisab-row-${row.dateIso}`}
                      onClick={() => setActiveDateIso(row.dateIso)}
                      className={`transition-colors ${
                        isToday
                          ? 'bg-amber-50/70'
                          : isSelected
                          ? 'bg-emerald-50/50'
                          : 'hover:bg-slate-50'
                      }`}
                    >
                      {/* 1. DATE + INDEPENDENT SAVE / SAVED-LOCKED / EDIT CONTROLS */}
                      <td
                        className={`sticky left-0 z-10 px-3 py-2 lg:min-w-[270px] lg:px-4 lg:py-2.5 font-mono font-bold border-r border-slate-200 whitespace-nowrap ${
                          isToday
                            ? 'bg-amber-50 text-amber-950'
                            : isSelected
                            ? 'bg-emerald-50 text-emerald-950'
                            : 'bg-white text-slate-800'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5">
                            <span>{row.date}</span>
                            {isToday && (
                              <span className="px-1.5 py-0.5 rounded bg-neutral-950 text-amber-300 border border-amber-500/60 text-[9px] lg:text-[10px] font-black">
                                TODAY
                              </span>
                            )}
                            {rowSavedLocked && !rowEditingUnlocked && (
                              <span
                                data-testid={`main-hisab-status-badge-${row.dateIso}`}
                                title={
                                  savedMeta.lastEditedBy
                                    ? `Saved / Locked · Last edited by ${savedMeta.lastEditedBy}`
                                    : savedMeta.savedBy
                                    ? `Saved / Locked by ${savedMeta.savedBy}`
                                    : 'Saved / Locked'
                                }
                                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-300 text-[9px] lg:text-[10px] font-black font-sans"
                              >
                                <Lock className="w-2.5 h-2.5" />
                                Saved / Locked
                              </span>
                            )}
                            {rowSavedLocked && rowEditingUnlocked && (
                              <span
                                data-testid={`main-hisab-status-badge-${row.dateIso}`}
                                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-300 text-[9px] lg:text-[10px] font-black font-sans"
                              >
                                <Unlock className="w-2.5 h-2.5" />
                                Editing
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-1 font-sans shrink-0">
                            {!rowSavedLocked ? (
                              <button
                                type="button"
                                data-testid={`main-hisab-save-btn-${row.dateIso}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleSaveOrCommitDayRecord(row, 'save');
                                }}
                                title={`Save & lock ${row.date}`}
                                className="inline-flex items-center gap-1 px-2 py-0.5 lg:px-2.5 lg:py-1 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] lg:text-xs font-black cursor-pointer"
                              >
                                <Save className="w-2.5 h-2.5 lg:w-3 lg:h-3" />
                                <span>Save</span>
                              </button>
                            ) : rowEditingUnlocked ? (
                              <button
                                type="button"
                                data-testid={`main-hisab-save-changes-btn-${row.dateIso}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleSaveOrCommitDayRecord(row, 'save_changes');
                                }}
                                title={`Save changes & lock ${row.date} again`}
                                className="inline-flex items-center gap-1 px-2 py-0.5 lg:px-2.5 lg:py-1 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-[10px] lg:text-xs font-black cursor-pointer"
                              >
                                <Save className="w-2.5 h-2.5 lg:w-3 lg:h-3" />
                                <span>Save Changes</span>
                              </button>
                            ) : canAuthorizeSavedEdit ? (
                              <button
                                type="button"
                                data-testid={`main-hisab-edit-btn-${row.dateIso}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleUnlockDayForEdit(row.dateIso, row.date);
                                }}
                                title={`Unlock & edit ${row.date}`}
                                className="inline-flex items-center gap-1 px-2 py-0.5 lg:px-2.5 lg:py-1 rounded-md bg-amber-500 hover:bg-amber-600 text-slate-950 text-[10px] lg:text-xs font-black cursor-pointer"
                              >
                                <Edit3 className="w-2.5 h-2.5 lg:w-3 lg:h-3" />
                                <span>Edit</span>
                              </button>
                            ) : (
                              <span
                                data-testid={`main-hisab-locked-only-${row.dateIso}`}
                                title="Only authorized users can edit saved records"
                                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-slate-200 text-slate-600 text-[9px] lg:text-[10px] font-bold"
                              >
                                <Lock className="w-2.5 h-2.5" />
                                Locked
                              </span>
                            )}
                          </div>
                        </div>
                      </td>

                      {/* 2. OPENING CASH (EDITABLE) */}
                      <td className="px-2 py-1.5 lg:px-3 lg:py-2 border-r border-slate-200">
                        <div className="flex items-center justify-end gap-1">
                          <input
                            ref={(el) => {
                              inputRefs.current[openCellKey] = el;
                            }}
                            type="number"
                            step="any"
                            readOnly={!canEditOpeningCash || !rowEditable}
                            aria-label={`Opening Cash ${row.date}`}
                            data-testid={`main-hisab-opening-input-${row.dateIso}`}
                            value={
                              draftCell?.key === openCellKey
                                ? draftCell.value
                                : String(row.openingCash)
                            }
                            onFocus={() =>
                              canEditOpeningCash &&
                              rowEditable &&
                              setDraftCell({ key: openCellKey, value: String(row.openingCash) })
                            }
                            onBlur={() => setDraftCell(null)}
                            onChange={(e) => {
                              if (!canEditOpeningCash || !rowEditable) return;
                              const raw = e.target.value;
                              setDraftCell({ key: openCellKey, value: raw });
                              const num = roundMoney2(Math.max(0, parseNumericInput(raw)));
                              updateDateRow(row.dateIso, {
                                openingCash: num,
                                isOpeningCashManual: true,
                              });
                            }}
                            className={`w-24 lg:w-28 px-1.5 py-1 lg:px-2.5 lg:py-1.5 lg:h-10 rounded-lg border text-right font-mono font-bold text-xs lg:text-sm tabular-nums focus:outline-none ${
                              row.isOpeningCashManual
                                ? 'border-amber-400 bg-amber-50 text-amber-950'
                                : 'border-slate-200 bg-white text-slate-900 focus:border-amber-500'
                            } ${!canEditOpeningCash || !rowEditable ? 'opacity-75 cursor-not-allowed bg-slate-100' : ''}`}
                          />
                          {canEditOpeningCash && rowEditable ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                const el = inputRefs.current[openCellKey];
                                el?.focus();
                                el?.select();
                              }}
                              title="Edit Opening Cash"
                              className="p-1 rounded hover:bg-amber-100 text-amber-700 cursor-pointer shrink-0"
                            >
                              <Edit3 className="w-3 h-3 lg:w-3.5 lg:h-3.5" />
                            </button>
                          ) : (
                            <Lock className="w-3 h-3 lg:w-3.5 lg:h-3.5 text-slate-400 shrink-0" />
                          )}
                          {canEditOpeningCash && rowEditable && row.isOpeningCashManual && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleResetOpeningCash(row.dateIso);
                              }}
                              title="Reset Opening Cash to Auto"
                              className="p-1 rounded hover:bg-slate-200 text-slate-500 cursor-pointer shrink-0"
                            >
                              <RotateCcw className="w-3 h-3 lg:w-3.5 lg:h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>

                      {/* 3. DAILY SALE (EDITABLE) */}
                      <td className="px-2 py-1.5 lg:px-3 lg:py-2 border-r border-slate-200">
                        <div className="flex items-center justify-end gap-1">
                          <input
                            ref={(el) => {
                              inputRefs.current[saleCellKey] = el;
                            }}
                            type="number"
                            step="any"
                            min="0"
                            readOnly={!rowEditable}
                            aria-label={`Daily Sale ${row.date}`}
                            data-testid={`main-hisab-sale-input-${row.dateIso}`}
                            value={
                              draftCell?.key === saleCellKey
                                ? draftCell.value
                                : String(row.dailySale)
                            }
                            onFocus={() =>
                              rowEditable &&
                              setDraftCell({ key: saleCellKey, value: String(row.dailySale) })
                            }
                            onBlur={() => setDraftCell(null)}
                            onChange={(e) => {
                              if (!rowEditable) return;
                              const raw = e.target.value;
                              setDraftCell({ key: saleCellKey, value: raw });
                              const num = roundMoney2(Math.max(0, parseNumericInput(raw)));
                              updateDateRow(row.dateIso, {
                                dailySale: num,
                                isDailySaleManual: true,
                              });
                            }}
                            className={`w-24 lg:w-28 px-1.5 py-1 lg:px-2.5 lg:py-1.5 lg:h-10 rounded-lg border text-right font-mono font-bold text-xs lg:text-sm tabular-nums focus:outline-none ${
                              savedMeta.isDailySaleManual
                                ? 'border-emerald-500 bg-emerald-50 text-emerald-950'
                                : 'border-slate-200 bg-white text-emerald-700 focus:border-emerald-500'
                            } ${!rowEditable ? 'opacity-75 cursor-not-allowed bg-slate-100' : ''}`}
                          />
                          {rowEditable && (
                            <button
                              type="button"
                              data-testid={`main-hisab-row-edit-sale-btn-${row.dateIso}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                const el = inputRefs.current[saleCellKey];
                                el?.focus();
                                el?.select();
                              }}
                              title="Edit Today Sale"
                              className="p-1 rounded hover:bg-emerald-100 text-emerald-700 cursor-pointer shrink-0"
                            >
                              <Edit3 className="w-3 h-3 lg:w-3.5 lg:h-3.5" />
                            </button>
                          )}
                          {rowEditable && savedMeta.isDailySaleManual && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleResetTodaySale(row.dateIso);
                              }}
                              title="Reset Today Sale to Auto POS"
                              className="p-1 rounded hover:bg-slate-200 text-slate-500 cursor-pointer shrink-0"
                            >
                              <RotateCcw className="w-3 h-3 lg:w-3.5 lg:h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>

                      {/* 4. DAILY PURCHASE */}
                      <td className="px-2 py-1.5 lg:px-3 lg:py-2 border-r border-slate-200">
                        <div className="flex items-center justify-end gap-1">
                          <input
                            type="number"
                            step="any"
                            min="0"
                            readOnly={!rowEditable}
                            aria-label={`Daily Purchase ${row.date}`}
                            value={
                              draftCell?.key === purCellKey
                                ? draftCell.value
                                : String(row.dailyPurchase)
                            }
                            onFocus={() =>
                              rowEditable &&
                              setDraftCell({ key: purCellKey, value: String(row.dailyPurchase) })
                            }
                            onBlur={() => setDraftCell(null)}
                            onChange={(e) => {
                              if (!rowEditable) return;
                              const raw = e.target.value;
                              setDraftCell({ key: purCellKey, value: raw });
                              const num = roundMoney2(Math.max(0, parseNumericInput(raw)));
                              updateDateRow(row.dateIso, {
                                dailyPurchase: num,
                                isPurchaseManual: true,
                              });
                            }}
                            className={`w-24 lg:w-28 px-1.5 py-1 lg:px-2.5 lg:py-1.5 lg:h-10 rounded-lg border border-slate-200 bg-white text-right font-mono font-semibold text-xs lg:text-sm text-rose-700 tabular-nums focus:border-amber-500 focus:outline-none ${!rowEditable ? 'opacity-75 cursor-not-allowed bg-slate-100' : ''}`}
                          />
                        </div>
                      </td>

                      {/* 5. EXTRA INCOME */}
                      <td className="px-2 py-1.5 lg:px-3 lg:py-2 border-r border-slate-200">
                        <input
                          type="number"
                          step="any"
                          readOnly={!rowEditable}
                          aria-label={`Extra Income ${row.date}`}
                          data-testid={`main-hisab-extra-input-${row.dateIso}`}
                          value={
                            draftCell?.key === extraCellKey
                              ? draftCell.value
                              : String(row.dailyExtra)
                          }
                          onFocus={() =>
                            rowEditable &&
                            setDraftCell({ key: extraCellKey, value: String(row.dailyExtra) })
                          }
                          onBlur={() => setDraftCell(null)}
                          onChange={(e) => {
                            if (!rowEditable) return;
                            const raw = e.target.value;
                            setDraftCell({ key: extraCellKey, value: raw });
                            const num = roundMoney2(parseNumericInput(raw));
                            updateDateRow(row.dateIso, { dailyExtra: num });
                          }}
                          className={`w-20 lg:w-24 px-1.5 py-1 lg:px-2.5 lg:py-1.5 lg:h-10 rounded-lg border border-slate-200 bg-white text-right font-mono font-semibold text-xs lg:text-sm text-slate-800 tabular-nums focus:border-amber-500 focus:outline-none ${!rowEditable ? 'opacity-75 cursor-not-allowed bg-slate-100' : ''}`}
                        />
                      </td>

                      {/* 6. CREDIT */}
                      <td className="px-2 py-1.5 lg:px-3 lg:py-2 border-r border-slate-200">
                        <input
                          type="number"
                          step="any"
                          min="0"
                          readOnly={!rowEditable}
                          aria-label={`Credit ${row.date}`}
                          value={
                            draftCell?.key === credCellKey
                              ? draftCell.value
                              : String(row.dailyCredit)
                          }
                          onFocus={() =>
                            rowEditable &&
                            setDraftCell({ key: credCellKey, value: String(row.dailyCredit) })
                          }
                          onBlur={() => setDraftCell(null)}
                          onChange={(e) => {
                            if (!rowEditable) return;
                            const raw = e.target.value;
                            setDraftCell({ key: credCellKey, value: raw });
                            const num = roundMoney2(Math.max(0, parseNumericInput(raw)));
                            updateDateRow(row.dateIso, {
                              dailyCredit: num,
                              isCreditManual: true,
                            });
                          }}
                          className={`w-20 lg:w-24 px-1.5 py-1 lg:px-2.5 lg:py-1.5 lg:h-10 rounded-lg border border-slate-200 bg-white text-right font-mono font-semibold text-xs lg:text-sm text-rose-700 tabular-nums focus:border-amber-500 focus:outline-none ${!rowEditable ? 'opacity-75 cursor-not-allowed bg-slate-100' : ''}`}
                        />
                      </td>

                      {/* 7. RECOVERY */}
                      <td className="px-2 py-1.5 lg:px-3 lg:py-2 border-r border-slate-200">
                        <input
                          type="number"
                          step="any"
                          min="0"
                          readOnly={!rowEditable}
                          aria-label={`Recovery ${row.date}`}
                          value={
                            draftCell?.key === recCellKey
                              ? draftCell.value
                              : String(row.dailyRecovery)
                          }
                          onFocus={() =>
                            rowEditable &&
                            setDraftCell({ key: recCellKey, value: String(row.dailyRecovery) })
                          }
                          onBlur={() => setDraftCell(null)}
                          onChange={(e) => {
                            if (!rowEditable) return;
                            const raw = e.target.value;
                            setDraftCell({ key: recCellKey, value: raw });
                            const num = roundMoney2(Math.max(0, parseNumericInput(raw)));
                            updateDateRow(row.dateIso, {
                              dailyRecovery: num,
                              isRecoveryManual: true,
                            });
                          }}
                          className={`w-20 lg:w-24 px-1.5 py-1 lg:px-2.5 lg:py-1.5 lg:h-10 rounded-lg border border-slate-200 bg-white text-right font-mono font-semibold text-xs lg:text-sm text-emerald-700 tabular-nums focus:border-amber-500 focus:outline-none ${!rowEditable ? 'opacity-75 cursor-not-allowed bg-slate-100' : ''}`}
                        />
                      </td>

                      {/* 8. KITCHEN (AUTOMATIC) */}
                      <td className="px-2.5 py-2 lg:px-3.5 lg:py-2.5 border-r border-slate-200 text-right font-mono font-bold text-orange-700 tabular-nums bg-orange-50/30">
                        {fmtRs(row.dailyKitchen)}
                      </td>

                      {/* 9. EXPENSES */}
                      <td className="px-2 py-1.5 lg:px-3 lg:py-2 border-r border-slate-200">
                        <input
                          type="number"
                          step="any"
                          min="0"
                          readOnly={!rowEditable}
                          aria-label={`Expenses ${row.date}`}
                          value={
                            draftCell?.key === expCellKey
                              ? draftCell.value
                              : String(row.dailyExpenses)
                          }
                          onFocus={() =>
                            rowEditable &&
                            setDraftCell({ key: expCellKey, value: String(row.dailyExpenses) })
                          }
                          onBlur={() => setDraftCell(null)}
                          onChange={(e) => {
                            if (!rowEditable) return;
                            const raw = e.target.value;
                            setDraftCell({ key: expCellKey, value: raw });
                            const num = roundMoney2(Math.max(0, parseNumericInput(raw)));
                            updateDateRow(row.dateIso, {
                              dailyExpenses: num,
                              isExpensesManual: true,
                            });
                          }}
                          className={`w-20 lg:w-24 px-1.5 py-1 lg:px-2.5 lg:py-1.5 lg:h-10 rounded-lg border border-slate-200 bg-white text-right font-mono font-semibold text-xs lg:text-sm text-rose-700 tabular-nums focus:border-amber-500 focus:outline-none ${!rowEditable ? 'opacity-75 cursor-not-allowed bg-slate-100' : ''}`}
                        />
                      </td>

                      {/* 10. WALLET (−) (AUTOMATIC, SEPARATE) */}
                      <td className="px-2.5 py-2 lg:px-3.5 lg:py-2.5 border-r border-slate-200 text-right font-mono font-bold text-teal-800 tabular-nums bg-teal-50/30">
                        {fmtRs(row.dailyWallet || 0)}
                      </td>

                      {/* 11. BANK (−) (AUTOMATIC, SEPARATE) */}
                      <td className="px-2.5 py-2 lg:px-3.5 lg:py-2.5 border-r border-slate-200 text-right font-mono font-bold text-blue-800 tabular-nums bg-blue-50/30">
                        {fmtRs(row.dailyBank || 0)}
                      </td>

                      {/* BANK RECEIVED (WITHDRAWN FROM BANK -> PHYSICAL CASH) */}
                      <td className="px-2 py-1.5 lg:px-3 lg:py-2 border-r border-slate-200 bg-sky-50/20">
                        <div className="flex items-center justify-end gap-1">
                          <input
                            ref={(el) => {
                              inputRefs.current[bankRecCellKey] = el;
                            }}
                            type="number"
                            step="any"
                            min="0"
                            readOnly={!rowEditable}
                            aria-label={`Bank Received ${row.date}`}
                            data-testid={`main-hisab-bank-received-input-${row.dateIso}`}
                            value={
                              draftCell?.key === bankRecCellKey
                                ? draftCell.value
                                : String(row.bankRecovery || 0)
                            }
                            onFocus={() =>
                              rowEditable &&
                              setDraftCell({
                                key: bankRecCellKey,
                                value: String(row.bankRecovery || 0),
                              })
                            }
                            onBlur={() => setDraftCell(null)}
                            onChange={(e) => {
                              if (!rowEditable) return;
                              const raw = e.target.value;
                              setDraftCell({ key: bankRecCellKey, value: raw });
                              const num = roundMoney2(Math.max(0, parseNumericInput(raw)));
                              handleUpdateAccountCashReceived(row.dateIso, 'bank', num);
                            }}
                            className={`w-24 lg:w-28 px-1.5 py-1 lg:px-2.5 lg:py-1.5 lg:h-10 rounded-lg border border-sky-200 bg-white text-right font-mono font-semibold text-xs lg:text-sm text-sky-800 tabular-nums focus:border-sky-500 focus:outline-none ${!rowEditable ? 'opacity-75 cursor-not-allowed bg-slate-100' : ''}`}
                          />
                          {rowEditable && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                const el = inputRefs.current[bankRecCellKey];
                                el?.focus();
                                el?.select();
                              }}
                              title="Edit Bank Received"
                              className="p-1 rounded hover:bg-sky-100 text-sky-700 cursor-pointer shrink-0"
                            >
                              <Edit3 className="w-3 h-3 lg:w-3.5 lg:h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>

                      {/* EASYPAISA RECEIVED (WITHDRAWN FROM EASYPAISA -> PHYSICAL CASH) */}
                      <td className="px-2 py-1.5 lg:px-3 lg:py-2 border-r border-slate-200 bg-teal-50/20">
                        <div className="flex items-center justify-end gap-1">
                          <input
                            ref={(el) => {
                              inputRefs.current[epRecCellKey] = el;
                            }}
                            type="number"
                            step="any"
                            min="0"
                            readOnly={!rowEditable}
                            aria-label={`Easypaisa Received ${row.date}`}
                            data-testid={`main-hisab-easypaisa-received-input-${row.dateIso}`}
                            value={
                              draftCell?.key === epRecCellKey
                                ? draftCell.value
                                : String(row.easypaisaReceived || 0)
                            }
                            onFocus={() =>
                              rowEditable &&
                              setDraftCell({
                                key: epRecCellKey,
                                value: String(row.easypaisaReceived || 0),
                              })
                            }
                            onBlur={() => setDraftCell(null)}
                            onChange={(e) => {
                              if (!rowEditable) return;
                              const raw = e.target.value;
                              setDraftCell({ key: epRecCellKey, value: raw });
                              const num = roundMoney2(Math.max(0, parseNumericInput(raw)));
                              handleUpdateAccountCashReceived(row.dateIso, 'easypaisa', num);
                            }}
                            className={`w-24 lg:w-28 px-1.5 py-1 lg:px-2.5 lg:py-1.5 lg:h-10 rounded-lg border border-teal-200 bg-white text-right font-mono font-semibold text-xs lg:text-sm text-teal-800 tabular-nums focus:border-teal-500 focus:outline-none ${!rowEditable ? 'opacity-75 cursor-not-allowed bg-slate-100' : ''}`}
                          />
                          {rowEditable && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                const el = inputRefs.current[epRecCellKey];
                                el?.focus();
                                el?.select();
                              }}
                              title="Edit Easypaisa Received"
                              className="p-1 rounded hover:bg-teal-100 text-teal-700 cursor-pointer shrink-0"
                            >
                              <Edit3 className="w-3 h-3 lg:w-3.5 lg:h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>

                      {/* 12. DETAILS */}
                      <td className="px-2 py-1.5 lg:px-3 lg:py-2 border-r border-slate-200">
                        <input
                          type="text"
                          readOnly={!rowEditable}
                          aria-label={`Details ${row.date}`}
                          data-testid={`main-hisab-details-input-${row.dateIso}`}
                          value={row.details}
                          placeholder="Notes..."
                          onChange={(e) => {
                            if (!rowEditable) return;
                            updateDateRow(row.dateIso, { details: e.target.value });
                          }}
                          className={`w-full min-w-[140px] lg:min-w-[210px] px-2 py-1 lg:px-3 lg:py-1.5 lg:h-10 rounded-lg border border-slate-200 bg-white text-slate-800 text-xs lg:text-sm focus:border-amber-500 focus:outline-none ${!rowEditable ? 'opacity-75 cursor-not-allowed bg-slate-100' : ''}`}
                        />
                      </td>

                      {/* 13. CLOSING / REMAINING CASH */}
                      <td
                        data-testid={`main-hisab-closing-${row.dateIso}`}
                        className="px-3 py-2 lg:px-4 lg:py-2.5 text-right font-mono font-black text-amber-950 bg-amber-50/90 border-l border-amber-200 tabular-nums"
                      >
                        {fmtRs(row.closingCash)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>

              <tfoot className="bg-neutral-950 text-white font-black border-t-2 border-amber-500 lg:text-sm">
                <tr>
                  <td className="sticky left-0 z-20 bg-neutral-950 text-amber-300 px-3 py-2.5 lg:px-4 lg:py-3.5 text-left border-r border-amber-500/40">
                    TOTAL
                  </td>
                  <td className="px-2.5 py-2.5 lg:px-3.5 lg:py-3.5 text-right font-mono tabular-nums border-r border-neutral-800">
                    {fmtRs(monthRows[0]?.openingCash || 0)}
                  </td>
                  <td className="px-2.5 py-2.5 lg:px-3.5 lg:py-3.5 text-right font-mono tabular-nums border-r border-neutral-800 text-emerald-300">
                    {fmtRs(monthTotals.dailySale)}
                  </td>
                  <td className="px-2.5 py-2.5 lg:px-3.5 lg:py-3.5 text-right font-mono tabular-nums border-r border-neutral-800 text-rose-300">
                    {fmtRs(monthTotals.dailyPurchase)}
                  </td>
                  <td className="px-2.5 py-2.5 lg:px-3.5 lg:py-3.5 text-right font-mono tabular-nums border-r border-neutral-800">
                    {fmtRs(monthTotals.dailyExtra)}
                  </td>
                  <td className="px-2.5 py-2.5 lg:px-3.5 lg:py-3.5 text-right font-mono tabular-nums border-r border-neutral-800 text-rose-300">
                    {fmtRs(monthTotals.dailyCredit)}
                  </td>
                  <td className="px-2.5 py-2.5 lg:px-3.5 lg:py-3.5 text-right font-mono tabular-nums border-r border-neutral-800 text-emerald-300">
                    {fmtRs(monthTotals.dailyRecovery)}
                  </td>
                  <td className="px-2.5 py-2.5 lg:px-3.5 lg:py-3.5 text-right font-mono tabular-nums border-r border-neutral-800 text-orange-300">
                    {fmtRs(monthTotals.dailyKitchen)}
                  </td>
                  <td className="px-2.5 py-2.5 lg:px-3.5 lg:py-3.5 text-right font-mono tabular-nums border-r border-neutral-800 text-rose-300">
                    {fmtRs(monthTotals.dailyExpenses)}
                  </td>
                  <td className="px-2.5 py-2.5 lg:px-3.5 lg:py-3.5 text-right font-mono tabular-nums border-r border-neutral-800 text-teal-300">
                    {fmtRs(monthTotals.dailyWallet)}
                  </td>
                  <td className="px-2.5 py-2.5 lg:px-3.5 lg:py-3.5 text-right font-mono tabular-nums border-r border-neutral-800 text-blue-300">
                    {fmtRs(monthTotals.dailyBank)}
                  </td>
                  <td className="px-2.5 py-2.5 lg:px-3.5 lg:py-3.5 text-right font-mono tabular-nums border-r border-neutral-800 text-sky-300">
                    {fmtRs(monthTotals.bankReceived)}
                  </td>
                  <td className="px-2.5 py-2.5 lg:px-3.5 lg:py-3.5 text-right font-mono tabular-nums border-r border-neutral-800 text-teal-300">
                    {fmtRs(monthTotals.easypaisaReceived)}
                  </td>
                  <td className="px-2.5 py-2.5 lg:px-3.5 lg:py-3.5 border-r border-neutral-800"></td>
                  <td className="px-3 py-2.5 lg:px-4 lg:py-3.5 text-right font-mono tabular-nums text-amber-300 bg-neutral-900 border-l border-amber-500/50">
                    {fmtRs(monthRows[monthRows.length - 1]?.closingCash || 0)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      </div>

      {/* RENAME WALLET / BANK MODAL */}
      {renameAccountTarget && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveAccountRename}
            className="w-full max-w-sm bg-white border-2 border-amber-400/80 rounded-2xl p-5 space-y-4 text-xs lg:text-sm shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-amber-200 pb-2.5">
              <h3 className="text-sm lg:text-base font-black text-slate-900">
                {renameAccountTarget === 'bank' ? 'Rename Bank Account' : 'Rename Wallet Account'}
              </h3>
              <button
                type="button"
                onClick={() => setRenameAccountTarget(null)}
                className="p-1 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2">
              <input
                type="text"
                aria-label={renameAccountTarget === 'bank' ? 'Bank Name' : 'Wallet Name'}
                value={accountNameDraft}
                onChange={(e) => setAccountNameDraft(e.target.value)}
                className="w-full px-3 py-2 lg:h-11 rounded-xl border border-slate-300 font-bold text-slate-900 focus:border-amber-500 focus:outline-none"
                autoFocus
              />
              <div className="flex flex-wrap gap-1.5">
                {(renameAccountTarget === 'bank'
                  ? ['Bank', 'HBL', 'Meezan Bank', 'UBL']
                  : ['Easypaisa', 'JazzCash', 'Mobile Wallet', 'SadaPay']
                ).map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setAccountNameDraft(preset)}
                    className="px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 font-bold text-[11px] lg:text-xs cursor-pointer"
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setRenameAccountTarget(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-neutral-950 hover:bg-neutral-800 text-amber-300 border border-amber-500/70 font-black cursor-pointer"
              >
                Save Name
              </button>
            </div>
          </form>
        </div>
      )}

      {/* PRINT PREVIEW MODAL */}
      {isPrintModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-2 sm:p-4 backdrop-blur-xs overflow-y-auto">
          <div className="bg-white text-slate-900 rounded-2xl shadow-2xl border border-slate-300 w-full max-w-6xl max-h-[92vh] flex flex-col overflow-hidden">
            <div className="p-4 bg-slate-900 text-white flex items-center justify-between border-b border-slate-800 shrink-0">
              <div className="flex items-center gap-2.5">
                <Printer className="w-5 h-5 text-emerald-400" />
                <h3 className="font-black text-sm sm:text-base">
                  Monthly Business Hisab Bill & Register — {activeMonthName} {selectedYear}
                </h3>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handlePrintDailyHisab}
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-black rounded-xl text-xs cursor-pointer"
                >
                  Print Now
                </button>
                <button
                  type="button"
                  onClick={() => setIsPrintModalOpen(false)}
                  className="px-3 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold rounded-xl text-xs cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-auto p-4 bg-slate-100">
              <div className="bg-white p-4 rounded-xl border border-slate-300 text-[10px]">
                <h1 className="text-lg font-black text-slate-950 mb-2">
                  {storeTitle} — Monthly Business Hisab Bill & Register ({activeMonthName} {selectedYear})
                </h1>
                <table className="w-full border-collapse border border-slate-400">
                  <thead>
                    <tr className="bg-slate-200 font-bold">
                      <th className="border border-slate-400 p-1">Date</th>
                      <th className="border border-slate-400 p-1 text-right">Opening Cash</th>
                      <th className="border border-slate-400 p-1 text-right">Daily Sale</th>
                      <th className="border border-slate-400 p-1 text-right">Daily Purchase</th>
                      <th className="border border-slate-400 p-1 text-right">Extra Income</th>
                      <th className="border border-slate-400 p-1 text-right">Credit</th>
                      <th className="border border-slate-400 p-1 text-right">Recovery</th>
                      <th className="border border-slate-400 p-1 text-right">Kitchen</th>
                      <th className="border border-slate-400 p-1 text-right">Expenses</th>
                      <th className="border border-slate-400 p-1 text-right">{walletName} (−)</th>
                      <th className="border border-slate-400 p-1 text-right">{bankName} (−)</th>
                      <th className="border border-slate-400 p-1 text-right">Bank Received</th>
                      <th className="border border-slate-400 p-1 text-right">Easypaisa Received</th>
                      <th className="border border-slate-400 p-1 text-left">Details</th>
                      <th className="border border-slate-400 p-1 text-right">Closing / Remaining Cash</th>
                    </tr>
                  </thead>
                  <tbody>
                    {monthRows.map((r) => (
                      <tr key={r.dateIso}>
                        <td className="border border-slate-400 p-1 text-center font-mono">{r.date}</td>
                        <td className="border border-slate-400 p-1 text-right font-mono">{fmtRs(r.openingCash)}</td>
                        <td className="border border-slate-400 p-1 text-right font-mono">{fmtRs(r.dailySale)}</td>
                        <td className="border border-slate-400 p-1 text-right font-mono">{fmtRs(r.dailyPurchase)}</td>
                        <td className="border border-slate-400 p-1 text-right font-mono">{fmtRs(r.dailyExtra)}</td>
                        <td className="border border-slate-400 p-1 text-right font-mono">{fmtRs(r.dailyCredit)}</td>
                        <td className="border border-slate-400 p-1 text-right font-mono">{fmtRs(r.dailyRecovery)}</td>
                        <td className="border border-slate-400 p-1 text-right font-mono">{fmtRs(r.dailyKitchen)}</td>
                        <td className="border border-slate-400 p-1 text-right font-mono">{fmtRs(r.dailyExpenses)}</td>
                        <td className="border border-slate-400 p-1 text-right font-mono">{fmtRs(r.dailyWallet || 0)}</td>
                        <td className="border border-slate-400 p-1 text-right font-mono">{fmtRs(r.dailyBank || 0)}</td>
                        <td className="border border-slate-400 p-1 text-right font-mono">{fmtRs(r.bankRecovery || 0)}</td>
                        <td className="border border-slate-400 p-1 text-right font-mono">{fmtRs(r.easypaisaReceived || 0)}</td>
                        <td className="border border-slate-400 p-1 text-left">{r.details || '-'}</td>
                        <td className="border border-slate-400 p-1 text-right font-mono font-bold">{fmtRs(r.closingCash)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="bg-slate-200 font-black">
                      <td className="border border-slate-400 p-1 text-center">TOTAL</td>
                      <td className="border border-slate-400 p-1 text-right font-mono">{fmtRs(monthRows[0]?.openingCash || 0)}</td>
                      <td className="border border-slate-400 p-1 text-right font-mono">{fmtRs(monthTotals.dailySale)}</td>
                      <td className="border border-slate-400 p-1 text-right font-mono">{fmtRs(monthTotals.dailyPurchase)}</td>
                      <td className="border border-slate-400 p-1 text-right font-mono">{fmtRs(monthTotals.dailyExtra)}</td>
                      <td className="border border-slate-400 p-1 text-right font-mono">{fmtRs(monthTotals.dailyCredit)}</td>
                      <td className="border border-slate-400 p-1 text-right font-mono">{fmtRs(monthTotals.dailyRecovery)}</td>
                      <td className="border border-slate-400 p-1 text-right font-mono">{fmtRs(monthTotals.dailyKitchen)}</td>
                      <td className="border border-slate-400 p-1 text-right font-mono">{fmtRs(monthTotals.dailyExpenses)}</td>
                      <td className="border border-slate-400 p-1 text-right font-mono">{fmtRs(monthTotals.dailyWallet)}</td>
                      <td className="border border-slate-400 p-1 text-right font-mono">{fmtRs(monthTotals.dailyBank)}</td>
                      <td className="border border-slate-400 p-1 text-right font-mono">{fmtRs(monthTotals.bankReceived)}</td>
                      <td className="border border-slate-400 p-1 text-right font-mono">{fmtRs(monthTotals.easypaisaReceived)}</td>
                      <td className="border border-slate-400 p-1"></td>
                      <td className="border border-slate-400 p-1 text-right font-mono">
                        {fmtRs(monthRows[monthRows.length - 1]?.closingCash || 0)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

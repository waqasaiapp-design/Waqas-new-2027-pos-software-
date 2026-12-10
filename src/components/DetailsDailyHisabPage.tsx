import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  BookOpen,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Edit3,
  History,
  Landmark,
  Lock,
  Plus,
  Printer,
  RotateCcw,
  Save,
  Search,
  Split,
  Trash2,
  Unlock,
  Upload,
  Wallet,
  X,
  AlertCircle,
} from 'lucide-react';
import {
  Customer,
  CustomerLedgerEntry,
  DetailsAccountDefinition,
  DetailsDailyHisabDayAuditEntry,
  DetailsDailyHisabDayRecord,
  DetailsDailyHisabSavedSnapshot,
  DetailsDailyHisabStore,
  DetailsOpeningCashAuditEntry,
  DetailsPaymentSplit,
  ExpenseEntry,
  PurchaseTransaction,
  SaleTransaction,
  StoreBranding,
  Supplier,
} from '../types/pos';
import { FullScreenPageHeader } from './FullScreenPageHeader';
import { AppDatePicker, AppYearPickerButton, getLocalTodayIso } from './AppDatePicker';
import {
  DetailsDailyHistoryRow,
  UNIFIED_HISAB_CATEGORIES,
  UnifiedHisabTransactionCategory,
  computeDailyHisabPeriodSummary,
  computeDetailsDailyHisabForDate,
  computeDetailsDailyHisabHistorySummaries,
  computeUnifiedDailyHisabTransactions,
  formatLocalTimeFromIso,
  formatReadableDateFromIso,
  getDayRecord,
  normalizeDetailsDailyHisabStore,
  roundMoney2,
  setAccountCashReceivedForDate,
  shiftIsoDate,
} from '../utils/detailsDailyHisabHelpers';
import { printDetailsDailyHisabReport } from '../utils/printerService';
import {
  buildDuplicateNameSet,
  buildEntryCreatedAtIso,
  computeCustomerLedgerStats,
  findDuplicateCustomerCandidate,
  generateUniqueCustomerCode,
  generateUniqueTransactionId,
  getCustomerDisplayId,
  getLocalCurrentTime24,
  searchCustomersWithStats,
} from '../utils/customerUdhaarHelpers';

interface DetailsDailyHisabPageProps {
  transactions: SaleTransaction[];
  purchases: PurchaseTransaction[];
  customers: Customer[];
  customerLedgerEntries: CustomerLedgerEntry[];
  expenses: ExpenseEntry[];
  suppliers?: Supplier[];
  branding?: StoreBranding;
  serverDetailsDailyHisab?: DetailsDailyHisabStore;
  onSyncDetailsDailyHisab: (nextStore: DetailsDailyHisabStore) => void;
  onSaveCustomer?: (customer: Customer) => void;
  onSaveLedgerEntry?: (entry: CustomerLedgerEntry) => void;
  onDeleteLedgerEntry?: (entryId: string) => void;
  canEditOpeningCash?: boolean;
  canEditSavedHisab?: boolean;
  actorEmail?: string;
  actorRole?: string;
  onBackToHome: () => void;
  onNavigateToDailyHisab?: () => void;
  onNavigateToSummary?: () => void;
  onNavigateToLedgers?: () => void;
  onNavigateToBankWalletLedger?: () => void;
}

function fmtMoney(val: number): string {
  const num = roundMoney2(Number(val) || 0);
  return num.toLocaleString('en-PK', {
    minimumFractionDigits: num % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });
}

function createId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

export const DetailsDailyHisabPage: React.FC<DetailsDailyHisabPageProps> = ({
  transactions,
  purchases,
  customers,
  customerLedgerEntries,
  expenses,
  suppliers = [],
  branding,
  serverDetailsDailyHisab,
  onSyncDetailsDailyHisab,
  onSaveCustomer,
  onSaveLedgerEntry,
  onDeleteLedgerEntry,
  canEditOpeningCash = true,
  canEditSavedHisab,
  actorEmail = 'Owner',
  actorRole = 'SHOP_ADMIN',
  onBackToHome,
  onNavigateToDailyHisab,
  onNavigateToSummary,
  onNavigateToLedgers,
  onNavigateToBankWalletLedger,
}) => {
  const canAuthorizeSavedEdit = canEditSavedHisab ?? canEditOpeningCash;
  const [selectedDateIso, setSelectedDateIso] = useState<string>(() => getLocalTodayIso());
  const [editingUnlockedDates, setEditingUnlockedDates] = useState<Record<string, boolean>>({});
  const [historyFilterMode, setHistoryFilterMode] = useState<'all' | 'saved' | 'unsaved'>('all');
  const [store, setStore] = useState<DetailsDailyHisabStore>(() =>
    normalizeDetailsDailyHisabStore(serverDetailsDailyHisab)
  );
  const storeRef = useRef<DetailsDailyHisabStore>(store);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (serverDetailsDailyHisab) {
      const normalized = normalizeDetailsDailyHisabStore(serverDetailsDailyHisab);
      storeRef.current = normalized;
      setStore(normalized);
    }
  }, [serverDetailsDailyHisab]);

  const persistStore = (updater: (prev: DetailsDailyHisabStore) => DetailsDailyHisabStore) => {
    const next = normalizeDetailsDailyHisabStore({
      ...updater(storeRef.current),
      updatedAt: new Date().toISOString(),
    });
    storeRef.current = next;
    setStore(next);
    onSyncDetailsDailyHisab(next);
  };

  const currentDayRecord = store.days[selectedDateIso];
  const isCurrentDaySaved = Boolean(currentDayRecord?.isSaved || currentDayRecord?.isLocked);
  const isCurrentDaySavedLocked = Boolean(currentDayRecord?.isLocked);
  const isCurrentDayEditingUnlocked = Boolean(
    isCurrentDaySavedLocked && canAuthorizeSavedEdit && editingUnlockedDates[selectedDateIso]
  );
  const isCurrentDateLocked = Boolean(isCurrentDaySavedLocked && !isCurrentDayEditingUnlocked);

  const updateCurrentDay = (
    updater: (day: DetailsDailyHisabDayRecord) => DetailsDailyHisabDayRecord
  ) => {
    persistStore((prev) => {
      const curDay = getDayRecord(prev, selectedDateIso);
      if (curDay.isLocked && !(canAuthorizeSavedEdit && editingUnlockedDates[selectedDateIso])) {
        return prev;
      }
      const updatedDay = {
        ...updater(curDay),
        dateIso: selectedDateIso,
        updatedAt: new Date().toISOString(),
      };
      return {
        ...prev,
        days: {
          ...prev.days,
          [selectedDateIso]: updatedDay,
        },
      };
    });
  };

  const computed = useMemo(
    () =>
      computeDetailsDailyHisabForDate({
        selectedDateIso,
        store,
        transactions,
        purchases,
        customers,
        customerLedgerEntries,
        expenses,
      }),
    [selectedDateIso, store, transactions, purchases, customers, customerLedgerEntries, expenses]
  );

  // Period Summary (Monthly / Yearly)
  const selectedYear = Number(selectedDateIso.slice(0, 4)) || new Date().getFullYear();
  const selectedMonth = Number(selectedDateIso.slice(5, 7)) || new Date().getMonth() + 1;
  const [summaryMode, setSummaryMode] = useState<'month' | 'year'>('month');
  const [dateSearchText, setDateSearchText] = useState('');

  const periodSummary = useMemo(
    () =>
      computeDailyHisabPeriodSummary({
        periodType: summaryMode,
        year: selectedYear,
        month: selectedMonth,
        store,
        transactions,
        purchases,
        customers,
        customerLedgerEntries,
        expenses,
      }),
    [summaryMode, selectedYear, selectedMonth, store, transactions, purchases, customers, customerLedgerEntries, expenses]
  );

  // Unified 12-Category Transaction Ledger & Multi-Day History state
  const [unifiedDateScope, setUnifiedDateScope] = useState<'selected' | 'all' | 'range'>('selected');
  const [unifiedDateFrom, setUnifiedDateFrom] = useState<string>(() => getLocalTodayIso());
  const [unifiedDateTo, setUnifiedDateTo] = useState<string>(() => getLocalTodayIso());
  const [unifiedCategoryFilter, setUnifiedCategoryFilter] = useState<'all' | UnifiedHisabTransactionCategory>('all');
  const [unifiedSearchQuery, setUnifiedSearchQuery] = useState<string>('');

  const unifiedLedgerData = useMemo(
    () =>
      computeUnifiedDailyHisabTransactions({
        store,
        transactions,
        purchases,
        customers,
        customerLedgerEntries,
        expenses,
        defaultStaffName: actorEmail || 'Owner',
      }),
    [store, transactions, purchases, customers, customerLedgerEntries, expenses, actorEmail]
  );

  const unifiedFilteredRows = useMemo(() => {
    const q = unifiedSearchQuery.trim().toLowerCase();
    return unifiedLedgerData.rows.filter((row) => {
      if (unifiedDateScope === 'selected' && row.dateIso !== selectedDateIso) {
        return false;
      }
      if (unifiedDateScope === 'range') {
        if (unifiedDateFrom && row.dateIso < unifiedDateFrom) return false;
        if (unifiedDateTo && row.dateIso > unifiedDateTo) return false;
      }
      if (unifiedCategoryFilter !== 'all' && row.category !== unifiedCategoryFilter) {
        return false;
      }
      if (q) {
        const hay = `${row.category} ${row.transactionType} ${row.description} ${row.staffName} ${row.formattedDate} ${row.dateIso} ${row.formattedTime} ${row.amount}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    unifiedLedgerData.rows,
    unifiedDateScope,
    selectedDateIso,
    unifiedDateFrom,
    unifiedDateTo,
    unifiedCategoryFilter,
    unifiedSearchQuery,
  ]);

  const unifiedCategoryCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const c of UNIFIED_HISAB_CATEGORIES) counts[c] = 0;
    for (const row of unifiedLedgerData.rows) {
      if (unifiedDateScope === 'selected' && row.dateIso !== selectedDateIso) continue;
      if (unifiedDateScope === 'range') {
        if (unifiedDateFrom && row.dateIso < unifiedDateFrom) continue;
        if (unifiedDateTo && row.dateIso > unifiedDateTo) continue;
      }
      counts[row.category] = (counts[row.category] || 0) + 1;
    }
    return counts;
  }, [unifiedLedgerData.rows, unifiedDateScope, selectedDateIso, unifiedDateFrom, unifiedDateTo]);

  const unifiedTotals = useMemo(() => {
    let receivedTotal = 0;
    let paidTotal = 0;
    for (const row of unifiedFilteredRows) {
      if (row.direction === 'received') receivedTotal = roundMoney2(receivedTotal + row.amount);
      else if (row.direction === 'paid') paidTotal = roundMoney2(paidTotal + row.amount);
    }
    return { receivedTotal, paidTotal };
  }, [unifiedFilteredRows]);

  const dailyHistoryRows: DetailsDailyHistoryRow[] = useMemo(
    () =>
      computeDetailsDailyHisabHistorySummaries({
        store,
        transactions,
        purchases,
        customers,
        customerLedgerEntries,
        expenses,
        defaultStaffName: actorEmail || 'Owner',
      }),
    [store, transactions, purchases, customers, customerLedgerEntries, expenses, actorEmail]
  );

  const filteredDailyHistoryRows = useMemo(() => {
    const q = dateSearchText.trim().toLowerCase();
    return dailyHistoryRows.filter((row) => {
      if (historyFilterMode === 'saved' && !row.isLocked) return false;
      if (historyFilterMode === 'unsaved' && row.isLocked) return false;
      if (q) {
        const hay = `${row.dateIso} ${row.formattedDate} ${row.dayName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [dailyHistoryRows, historyFilterMode, dateSearchText]);

  // Saved dates for quick review + search filter
  const savedDatesList = useMemo(() => {
    const set = new Set<string>(Object.keys(store.days || {}));
    set.add(getLocalTodayIso());
    set.add(selectedDateIso);
    const q = dateSearchText.trim().toLowerCase();
    const sorted = Array.from(set).sort().reverse();
    if (!q) return sorted.slice(0, 40);
    return sorted.filter(
      (d) =>
        d.toLowerCase().includes(q) ||
        formatReadableDateFromIso(d).toLowerCase().includes(q)
    );
  }, [store.days, selectedDateIso, dateSearchText]);

  // Toast / feedback banner
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error' | 'info'; message: string } | null>(null);
  const [isPrinting, setIsPrinting] = useState(false);
  const importFileRef = useRef<HTMLInputElement | null>(null);

  const notify = (type: 'success' | 'error' | 'info', message: string) => {
    setFeedback({ type, message });
    setTimeout(() => {
      setFeedback((prev) => (prev?.message === message ? null : prev));
    }, 4000);
  };

  // Opening Cash authorized edit modal/inline state
  const [isEditingOpeningCash, setIsEditingOpeningCash] = useState(false);
  const [openingCashDraft, setOpeningCashDraft] = useState('');
  const [openingCashReason, setOpeningCashReason] = useState('');

  // Confirmation dialog before deleting any entry
  const [pendingDeleteAction, setPendingDeleteAction] = useState<{
    title: string;
    description: string;
    onConfirm: () => void;
  } | null>(null);

  // Section New-Row Draft States
  const [purSupplier, setPurSupplier] = useState('');
  const [purAmount, setPurAmount] = useState('');
  const [purMethod, setPurMethod] = useState<'cash' | 'credit' | 'split' | string>('cash');
  const [purSplitCash, setPurSplitCash] = useState('');
  const [purSplitAccountAmt, setPurSplitAccountAmt] = useState('');
  const [purSplitAccountId, setPurSplitAccountId] = useState('easypaisa');
  const [purSplitCredit, setPurSplitCredit] = useState('');
  const [purNotes, setPurNotes] = useState('');

  const [splitEditorTarget, setSplitEditorTarget] = useState<{
    kind: 'auto_purchase' | 'manual_purchase';
    id: string;
    label: string;
    total: number;
    cashAmount: string;
    creditAmount: string;
    accountAmounts: Record<string, string>;
  } | null>(null);

  const [qarzCustomer, setQarzCustomer] = useState('');
  const [selectedQarzCustomerId, setSelectedQarzCustomerId] = useState<string | null>(null);
  const [qarzDropdownOpen, setQarzDropdownOpen] = useState(false);
  const [qarzDetails, setQarzDetails] = useState('');
  const [qarzAmount, setQarzAmount] = useState('');

  const [karazCustomer, setKarazCustomer] = useState('');
  const [selectedKarazCustomerId, setSelectedKarazCustomerId] = useState<string | null>(null);
  const [karazDropdownOpen, setKarazDropdownOpen] = useState(false);
  const [karazAmount, setKarazAmount] = useState('');
  const [karazAccountId, setKarazAccountId] = useState<'cash' | string>('cash');
  const [karazDetails, setKarazDetails] = useState('');

  const [quickNewCustomerTarget, setQuickNewCustomerTarget] = useState<'qarz' | 'karaz' | null>(null);
  const [quickNewCustName, setQuickNewCustName] = useState('');
  const [quickNewCustPhone, setQuickNewCustPhone] = useState('');
  const [quickNewCustAddress, setQuickNewCustAddress] = useState('');

  const [expName, setExpName] = useState('');
  const [expAmount, setExpAmount] = useState('');
  const [expAccountId, setExpAccountId] = useState<'cash' | string>('cash');

  const [acctRowDrafts, setAcctRowDrafts] = useState<
    Record<string, { details: string; received: string; paid: string }>
  >({});

  const [isTransferOpen, setIsTransferOpen] = useState(false);
  const [trFrom, setTrFrom] = useState<string>('bank');
  const [trTo, setTrTo] = useState<string>('cash');
  const [trAmount, setTrAmount] = useState('');
  const [trDetails, setTrDetails] = useState('');

  const [isAddAccountOpen, setIsAddAccountOpen] = useState(false);
  const [newAccountName, setNewAccountName] = useState('');
  const [newAccountOpening, setNewAccountOpening] = useState('0');

  const [bankReceivedDetailsInput, setBankReceivedDetailsInput] = useState('');
  const [bankReceivedAmtInput, setBankReceivedAmtInput] = useState('');
  const [epReceivedDetailsInput, setEpReceivedDetailsInput] = useState('');
  const [epReceivedAmtInput, setEpReceivedAmtInput] = useState('');

  const [kitchenDesc, setKitchenDesc] = useState('');
  const [kitchenAmt, setKitchenAmt] = useState('');

  const [extraNoteDesc, setExtraNoteDesc] = useState('');
  const [extraNoteAmt, setExtraNoteAmt] = useState('');

  const [renameTarget, setRenameTarget] = useState<{ id: string; name: string } | null>(null);

  const [editingRow, setEditingRow] = useState<
    | { kind: 'purchase'; id: string; supplierName: string; amount: string; paymentMethod: string; notes: string }
    | { kind: 'qarz'; id: string; source: 'manual' | 'auto_ledger'; ledgerId?: string; customerName: string; details: string; amount: string }
    | { kind: 'karaz'; id: string; source: 'manual' | 'auto_ledger'; ledgerId?: string; customerName: string; amount: string; receiveToAccountId: string; details: string }
    | { kind: 'expense'; id: string; name: string; amount: string; paidFromAccountId: string }
    | { kind: 'account_tx'; id: string; accountId: string; details: string; received: string; paid: string }
    | { kind: 'transfer'; id: string; fromAccountId: string; toAccountId: string; details: string; amount: string }
    | { kind: 'kitchen'; id: string; details: string; amount: string }
    | { kind: 'extra'; id: string; details: string; amount: string }
    | null
  >(null);

  const parseNumInput = (v: string): number => {
    const cleaned = v.replace(/,/g, '').trim();
    if (!cleaned) return 0;
    const n = parseFloat(cleaned);
    return Number.isFinite(n) ? n : 0;
  };

  const paymentAccountOptions = useMemo(
    () => [
      { id: 'cash', label: 'Cash Drawer' },
      ...store.accounts.map((a) => ({ id: a.id, label: a.name })),
    ],
    [store.accounts]
  );

  const customersWithUdhaar = useMemo(() => {
    return (customers || []).map((c) => {
      const stats = computeCustomerLedgerStats(c, customerLedgerEntries);
      return {
        ...c,
        displayId: getCustomerDisplayId(c),
        remainingBalance: stats.remainingBalance,
      };
    });
  }, [customers, customerLedgerEntries]);

  const duplicateCustomerNames = useMemo(
    () => buildDuplicateNameSet(customers),
    [customers]
  );

  const qarzCustomerMatches = useMemo(() => {
    const q = qarzCustomer.trim();
    if (!q) return customersWithUdhaar.slice(0, 8);
    return searchCustomersWithStats(customersWithUdhaar, q).slice(0, 12);
  }, [customersWithUdhaar, qarzCustomer]);

  const karazCustomerMatches = useMemo(() => {
    const q = karazCustomer.trim();
    if (!q) return customersWithUdhaar.slice(0, 8);
    return searchCustomersWithStats(customersWithUdhaar, q).slice(0, 12);
  }, [customersWithUdhaar, karazCustomer]);

  const selectedQarzCustomerObj = useMemo(
    () => customersWithUdhaar.find((c) => c.id === selectedQarzCustomerId) || null,
    [customersWithUdhaar, selectedQarzCustomerId]
  );

  const selectedKarazCustomerObj = useMemo(
    () => customersWithUdhaar.find((c) => c.id === selectedKarazCustomerId) || null,
    [customersWithUdhaar, selectedKarazCustomerId]
  );

  useEffect(() => {
    setEditingRow(null);
    setSplitEditorTarget(null);
    setPendingDeleteAction(null);
    setIsEditingOpeningCash(false);
    setIsTransferOpen(false);
  }, [selectedDateIso]);

  const requireSelectedDateEditable = (): boolean => {
    if (!isCurrentDateLocked) return true;
    notify(
      'error',
      `${computed.formattedDate} is Saved & Locked. ${
        canAuthorizeSavedEdit
          ? 'Press Edit to unlock this date before making changes.'
          : 'Only authorized Admin / Manager can edit saved dates.'
      }`
    );
    return false;
  };

  const buildSnapshotForDate = (
    targetStore: DetailsDailyHisabStore,
    targetDateIso: string
  ): DetailsDailyHisabSavedSnapshot => {
    const dayComp = computeDetailsDailyHisabForDate({
      selectedDateIso: targetDateIso,
      store: targetStore,
      transactions,
      purchases,
      customers,
      customerLedgerEntries,
      expenses,
    });
    const unified = computeUnifiedDailyHisabTransactions({
      store: targetStore,
      transactions,
      purchases,
      customers,
      customerLedgerEntries,
      expenses,
      defaultStaffName: actorEmail || 'Owner',
    });
    const dayTxRows = unified.rows.filter(
      (r) => r.dateIso === targetDateIso && r.category !== 'Opening Cash'
    );
    const totalReceived = roundMoney2(
      dayTxRows.filter((r) => r.direction === 'received').reduce((s, r) => s + r.amount, 0)
    );
    const totalPaid = roundMoney2(
      dayTxRows.filter((r) => r.direction === 'paid').reduce((s, r) => s + r.amount, 0)
    );
    const h = dayComp.hisab;
    return {
      openingCash: h.openingCash,
      todaySale: h.todaySale,
      creditReceive: h.creditReceive,
      bankRecovery: h.bankRecovery,
      easypaisaReceived: h.easypaisaReceived,
      totalCash: h.totalCash,
      cashPurchase: h.cashPurchase,
      purchaseTotal: h.purchaseTotal,
      creditTodayTotal: h.creditTodayTotal,
      easypaisaPaid: h.easypaisaPaid,
      bankPaid: h.bankPaid,
      cashExpenses: h.cashExpenses,
      expensesTotal: h.expensesTotal,
      kitchen: h.kitchen,
      reCash: h.reCash,
      pCash: h.hasPCashEntered ? h.pCash : undefined,
      hasPCashEntered: h.hasPCashEntered,
      extra: h.extra,
      totalTransactions: dayTxRows.length,
      totalReceived,
      totalPaid,
    };
  };

  const handleSaveDayAccounting = (
    targetDateIso: string = selectedDateIso,
    mode: 'save' | 'save_changes' = 'save'
  ) => {
    const existingDay = storeRef.current.days[targetDateIso];
    const isUnlocked = Boolean(canAuthorizeSavedEdit && editingUnlockedDates[targetDateIso]);

    if (mode === 'save' && existingDay?.isLocked && !isUnlocked) {
      notify('info', `${formatReadableDateFromIso(targetDateIso)} is already Saved & Locked.`);
      return;
    }
    if (mode === 'save_changes' && !canAuthorizeSavedEdit) {
      notify('error', 'Only authorized Admin / Manager can save edits to locked accounting.');
      return;
    }

    const snap = buildSnapshotForDate(storeRef.current, targetDateIso);
    const nowIso = new Date().toISOString();
    const auditAction: 'saved' | 'edited' =
      mode === 'save_changes' || Boolean(existingDay?.isSaved) ? 'edited' : 'saved';
    const auditEntry: DetailsDailyHisabDayAuditEntry = {
      id: createId('AUD-DDAY'),
      timestamp: nowIso,
      dateIso: targetDateIso,
      action: auditAction,
      actorEmail: actorEmail || 'Owner',
      actorRole: actorRole || 'SHOP_ADMIN',
      summary: `Tx: ${snap.totalTransactions} · Sale: Rs. ${fmtMoney(snap.todaySale)} · Total Cash: Rs. ${fmtMoney(snap.totalCash)} · Re Cash: Rs. ${fmtMoney(snap.reCash)}`,
    };

    persistStore((prev) => {
      const curDay = getDayRecord(prev, targetDateIso);
      return {
        ...prev,
        dayAuditLogs: [auditEntry, ...(prev.dayAuditLogs || [])].slice(0, 200),
        days: {
          ...prev.days,
          [targetDateIso]: {
            ...curDay,
            dateIso: targetDateIso,
            isSaved: true,
            isLocked: true,
            savedAt: curDay.savedAt || nowIso,
            savedBy: curDay.savedBy || actorEmail || 'Owner',
            ...(auditAction === 'edited'
              ? { lastEditedAt: nowIso, lastEditedBy: actorEmail || 'Owner' }
              : {}),
            savedSnapshot: snap,
            dayAuditLogs: [auditEntry, ...(curDay.dayAuditLogs || [])].slice(0, 50),
            updatedAt: nowIso,
          },
        },
      };
    });

    setEditingUnlockedDates((prev) => {
      if (!prev[targetDateIso]) return prev;
      const next = { ...prev };
      delete next[targetDateIso];
      return next;
    });
    setEditingRow(null);
    setSplitEditorTarget(null);
    setPendingDeleteAction(null);
    setIsEditingOpeningCash(false);
    setIsTransferOpen(false);

    notify(
      'success',
      auditAction === 'edited'
        ? `Changes saved & ${formatReadableDateFromIso(targetDateIso)} re-locked cleanly.`
        : `${formatReadableDateFromIso(targetDateIso)} Daily Accounting saved & locked.`
    );
  };

  const handleUnlockDateForEdit = (targetDateIso: string) => {
    if (!canAuthorizeSavedEdit) {
      notify('error', 'Only authorized Admin / Manager can edit saved Daily Accounting.');
      return;
    }
    setSelectedDateIso(targetDateIso);
    setEditingUnlockedDates((prev) => ({
      ...prev,
      [targetDateIso]: true,
    }));
    notify(
      'info',
      `${formatReadableDateFromIso(targetDateIso)} unlocked for editing. Press "Save Changes" when finished.`
    );
  };

  // Opening Cash Audit Save / Reset
  const handleSaveOpeningCashEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEditOpeningCash) return;
    if (!requireSelectedDateEditable()) return;
    const prevVal = roundMoney2(computed.hisab.openingCash);
    const nextVal = roundMoney2(Math.max(0, parseNumInput(openingCashDraft)));
    const auditEntry: DetailsOpeningCashAuditEntry = {
      id: createId('AUD-OC'),
      timestamp: new Date().toISOString(),
      dateIso: selectedDateIso,
      previousAmount: prevVal,
      newAmount: nextVal,
      actorEmail: actorEmail || 'Owner',
      actorRole: actorRole || 'SHOP_ADMIN',
      reason: openingCashReason.trim() || undefined,
      sourcePage: 'details_daily_hisab',
    };
    persistStore((prev) => {
      const curDay = getDayRecord(prev, selectedDateIso);
      return {
        ...prev,
        openingCashAuditLogs: [auditEntry, ...(prev.openingCashAuditLogs || [])].slice(0, 200),
        days: {
          ...prev.days,
          [selectedDateIso]: {
            ...curDay,
            dateIso: selectedDateIso,
            openingCash: nextVal,
            isOpeningCashManual: true,
            openingCashAuditLogs: [auditEntry, ...(curDay.openingCashAuditLogs || [])],
            updatedAt: new Date().toISOString(),
          },
        },
      };
    });
    setIsEditingOpeningCash(false);
    setOpeningCashReason('');
    notify('success', `Opening Cash updated to Rs. ${fmtMoney(nextVal)} and saved in Audit History.`);
  };

  const handleResetOpeningCashAuto = () => {
    if (!canEditOpeningCash) return;
    if (!requireSelectedDateEditable()) return;
    const prevVal = roundMoney2(computed.hisab.openingCash);
    const auditEntry: DetailsOpeningCashAuditEntry = {
      id: createId('AUD-OC'),
      timestamp: new Date().toISOString(),
      dateIso: selectedDateIso,
      previousAmount: prevVal,
      newAmount: 0,
      actorEmail: actorEmail || 'Owner',
      actorRole: actorRole || 'SHOP_ADMIN',
      reason: 'Reset Opening Cash to Auto (Previous Day P Cash)',
      sourcePage: 'details_daily_hisab',
    };
    persistStore((prev) => {
      const curDay = getDayRecord(prev, selectedDateIso);
      return {
        ...prev,
        openingCashAuditLogs: [auditEntry, ...(prev.openingCashAuditLogs || [])].slice(0, 200),
        days: {
          ...prev.days,
          [selectedDateIso]: {
            ...curDay,
            dateIso: selectedDateIso,
            openingCash: undefined,
            isOpeningCashManual: false,
            openingCashAuditLogs: [auditEntry, ...(curDay.openingCashAuditLogs || [])],
            updatedAt: new Date().toISOString(),
          },
        },
      };
    });
    notify('info', 'Opening Cash restored to automatic Previous Day P Cash.');
  };

  // Handlers
  const handleAddManualPurchase = (e: React.FormEvent) => {
    e.preventDefault();
    if (!requireSelectedDateEditable()) return;
    const supplierName = purSupplier.trim();
    if (!supplierName) {
      notify('error', 'Please enter supplier name.');
      return;
    }

    let finalAmount = Math.max(0, parseNumInput(purAmount));
    let split: DetailsPaymentSplit | undefined;

    if (purMethod === 'split') {
      const cashAmt = Math.max(0, parseNumInput(purSplitCash));
      const acctAmt = Math.max(0, parseNumInput(purSplitAccountAmt));
      const credAmt = Math.max(0, parseNumInput(purSplitCredit));
      const splitTotal = roundMoney2(cashAmt + acctAmt + credAmt);
      if (splitTotal <= 0) {
        notify('error', 'Enter split amounts (Cash / Account / Credit).');
        return;
      }
      finalAmount = finalAmount > 0 ? finalAmount : splitTotal;
      split = {
        cashAmount: cashAmt,
        creditAmount: credAmt,
        accountSplits: acctAmt > 0 ? { [purSplitAccountId]: acctAmt } : {},
      };
    } else if (finalAmount <= 0) {
      notify('error', 'Please enter a valid purchase amount.');
      return;
    }

    updateCurrentDay((day) => ({
      ...day,
      manualPurchases: [
        ...day.manualPurchases,
        {
          id: createId('dpur'),
          supplierName,
          amount: roundMoney2(finalAmount),
          paymentMethod: purMethod,
          split,
          notes: purNotes.trim() || undefined,
          createdBy: actorEmail || 'Owner',
          createdAt: new Date().toISOString(),
        },
      ],
    }));

    setPurSupplier('');
    setPurAmount('');
    setPurSplitCash('');
    setPurSplitAccountAmt('');
    setPurSplitCredit('');
    setPurNotes('');
  };

  const handleOpenSplitEditor = (item: (typeof computed.purchaseItems)[number]) => {
    if (!requireSelectedDateEditable()) return;
    const accountAmounts: Record<string, string> = {};
    for (const a of store.accounts) {
      const val = item.accountSplits[a.id] || 0;
      accountAmounts[a.id] = val > 0 ? String(val) : '';
    }
    setSplitEditorTarget({
      kind: item.source === 'auto_purchase' ? 'auto_purchase' : 'manual_purchase',
      id: item.source === 'auto_purchase' ? item.id.replace(/^auto-pur-/, '') : item.id,
      label: item.supplierName + (item.invoiceNo ? ` (#${item.invoiceNo})` : ''),
      total: item.amount,
      cashAmount: item.cashAmount > 0 ? String(item.cashAmount) : '',
      creditAmount: item.creditAmount > 0 ? String(item.creditAmount) : '',
      accountAmounts,
    });
  };

  const handleSaveSplitEditor = (e: React.FormEvent) => {
    e.preventDefault();
    if (!splitEditorTarget) return;
    if (!requireSelectedDateEditable()) return;
    const cashAmt = Math.max(0, parseNumInput(splitEditorTarget.cashAmount));
    const credAmt = Math.max(0, parseNumInput(splitEditorTarget.creditAmount));
    const accountSplits: Record<string, number> = {};
    for (const [aid, strVal] of Object.entries(splitEditorTarget.accountAmounts)) {
      const n = Math.max(0, parseNumInput(strVal));
      if (n > 0) accountSplits[aid] = roundMoney2(n);
    }
    const split: DetailsPaymentSplit = {
      cashAmount: roundMoney2(cashAmt),
      creditAmount: roundMoney2(credAmt),
      accountSplits,
    };

    if (splitEditorTarget.kind === 'auto_purchase') {
      updateCurrentDay((day) => ({
        ...day,
        purchaseSplitOverrides: {
          ...(day.purchaseSplitOverrides || {}),
          [splitEditorTarget.id]: split,
        },
      }));
    } else {
      const sumSplit =
        cashAmt + credAmt + Object.values(accountSplits).reduce((s, x) => s + x, 0);
      updateCurrentDay((day) => ({
        ...day,
        manualPurchases: day.manualPurchases.map((mp) =>
          mp.id === splitEditorTarget.id
            ? {
                ...mp,
                paymentMethod: 'split',
                amount: sumSplit > 0 ? roundMoney2(sumSplit) : mp.amount,
                split,
              }
            : mp
        ),
      }));
    }
    setSplitEditorTarget(null);
    notify('success', 'Purchase payment split updated.');
  };

  const handleSaveQuickNewCustomer = (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSaveCustomer || !quickNewCustomerTarget) return;
    const name = quickNewCustName.trim();
    if (!name) {
      notify('error', 'Enter customer name.');
      return;
    }
    const dup = findDuplicateCustomerCandidate(customers, {
      name,
      phone: quickNewCustPhone,
      address: quickNewCustAddress,
    });
    if (dup) {
      notify(
        'error',
        `Customer already exists: ${dup.customer.name} (${getCustomerDisplayId(dup.customer)}).`
      );
      return;
    }
    const newCustomer: Customer = {
      id: `cust-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      customerCode: generateUniqueCustomerCode(customers),
      name,
      phone: quickNewCustPhone.trim() || undefined,
      address: quickNewCustAddress.trim() || undefined,
      previousBalance: 0,
      createdAt: new Date().toISOString(),
    };
    onSaveCustomer(newCustomer);
    if (quickNewCustomerTarget === 'qarz') {
      setSelectedQarzCustomerId(newCustomer.id);
      setQarzCustomer(newCustomer.name);
      setQarzDropdownOpen(false);
    } else {
      setSelectedKarazCustomerId(newCustomer.id);
      setKarazCustomer(newCustomer.name);
      setKarazDropdownOpen(false);
    }
    setQuickNewCustomerTarget(null);
    setQuickNewCustName('');
    setQuickNewCustPhone('');
    setQuickNewCustAddress('');
    notify('success', `Customer ${newCustomer.name} (${newCustomer.customerCode}) added & selected.`);
  };

  const handleAddQarz = (e: React.FormEvent) => {
    e.preventDefault();
    if (!requireSelectedDateEditable()) return;
    const customerName = qarzCustomer.trim();
    const amount = Math.max(0, parseNumInput(qarzAmount));
    if (!customerName || amount <= 0) {
      notify('error', 'Enter customer name and Qarz amount.');
      return;
    }

    if (selectedQarzCustomerObj && onSaveLedgerEntry) {
      const chosenTime = getLocalCurrentTime24();
      const newBalance = roundMoney2(selectedQarzCustomerObj.remainingBalance + amount);
      onSaveLedgerEntry({
        id: generateUniqueTransactionId('CRED'),
        customerId: selectedQarzCustomerObj.id,
        date: selectedDateIso,
        time: chosenTime,
        details: qarzDetails.trim() || 'Credit / Udhaar Given',
        credit: roundMoney2(amount),
        debit: 0,
        runningBalance: newBalance,
        paymentMethod: 'Credit / Udhaar',
        storekeeperName: actorEmail || 'Owner',
        createdBy: actorEmail || 'Owner',
        source: 'daily_hisab',
        createdAt: buildEntryCreatedAtIso(selectedDateIso, chosenTime),
      });
      setQarzCustomer('');
      setSelectedQarzCustomerId(null);
      setQarzDropdownOpen(false);
      setQarzDetails('');
      setQarzAmount('');
      notify('success', `Credit saved for ${selectedQarzCustomerObj.name} (${selectedQarzCustomerObj.displayId}).`);
      return;
    }

    const sameNameMatches = customers.filter(
      (c) => c.name.trim().toLowerCase() === customerName.toLowerCase()
    );
    if (sameNameMatches.length > 1) {
      notify('error', 'Multiple customers share this name. Please select the exact Customer ID from the search list.');
      setQarzDropdownOpen(true);
      return;
    }

    if (sameNameMatches.length === 1 && onSaveLedgerEntry) {
      const matched = sameNameMatches[0];
      const matchedStats = customersWithUdhaar.find((c) => c.id === matched.id);
      const chosenTime = getLocalCurrentTime24();
      const newBalance = roundMoney2((matchedStats?.remainingBalance || 0) + amount);
      onSaveLedgerEntry({
        id: generateUniqueTransactionId('CRED'),
        customerId: matched.id,
        date: selectedDateIso,
        time: chosenTime,
        details: qarzDetails.trim() || 'Credit / Udhaar Given',
        credit: roundMoney2(amount),
        debit: 0,
        runningBalance: newBalance,
        paymentMethod: 'Credit / Udhaar',
        storekeeperName: actorEmail || 'Owner',
        createdBy: actorEmail || 'Owner',
        source: 'daily_hisab',
        createdAt: buildEntryCreatedAtIso(selectedDateIso, chosenTime),
      });
    } else {
      updateCurrentDay((day) => ({
        ...day,
        manualQarz: [
          ...day.manualQarz,
          {
            id: createId('dqarz'),
            customerId: sameNameMatches[0]?.id,
            customerName,
            details: qarzDetails.trim() || undefined,
            amount: roundMoney2(amount),
            createdBy: actorEmail || 'Owner',
            createdAt: new Date().toISOString(),
          },
        ],
      }));
    }
    setQarzCustomer('');
    setSelectedQarzCustomerId(null);
    setQarzDropdownOpen(false);
    setQarzDetails('');
    setQarzAmount('');
  };

  const handleAddKarazReceive = (e: React.FormEvent) => {
    e.preventDefault();
    if (!requireSelectedDateEditable()) return;
    const customerName = karazCustomer.trim();
    const amount = Math.max(0, parseNumInput(karazAmount));
    if (!customerName || amount <= 0) {
      notify('error', 'Enter customer name and received amount.');
      return;
    }
    const chosenAcct = karazAccountId || 'cash';
    const paymentMethodLabel =
      chosenAcct === 'cash'
        ? 'Cash'
        : paymentAccountOptions.find((o) => o.id === chosenAcct)?.label || chosenAcct;

    if (selectedKarazCustomerObj && onSaveLedgerEntry) {
      const chosenTime = getLocalCurrentTime24();
      const newBalance = roundMoney2(selectedKarazCustomerObj.remainingBalance - amount);
      onSaveLedgerEntry({
        id: generateUniqueTransactionId('REC'),
        customerId: selectedKarazCustomerObj.id,
        date: selectedDateIso,
        time: chosenTime,
        details: karazDetails.trim() || 'Karaz Receive (Payment Received)',
        credit: 0,
        debit: roundMoney2(amount),
        runningBalance: newBalance,
        paymentMethod: paymentMethodLabel,
        storekeeperName: actorEmail || 'Owner',
        createdBy: actorEmail || 'Owner',
        source: 'daily_hisab',
        createdAt: buildEntryCreatedAtIso(selectedDateIso, chosenTime),
      });
      setKarazCustomer('');
      setSelectedKarazCustomerId(null);
      setKarazDropdownOpen(false);
      setKarazAmount('');
      setKarazDetails('');
      notify('success', `Recovery saved for ${selectedKarazCustomerObj.name} (${selectedKarazCustomerObj.displayId}).`);
      return;
    }

    const sameNameMatches = customers.filter(
      (c) => c.name.trim().toLowerCase() === customerName.toLowerCase()
    );
    if (sameNameMatches.length > 1) {
      notify('error', 'Multiple customers share this name. Please select the exact Customer ID from the search list.');
      setKarazDropdownOpen(true);
      return;
    }

    if (sameNameMatches.length === 1 && onSaveLedgerEntry) {
      const matched = sameNameMatches[0];
      const matchedStats = customersWithUdhaar.find((c) => c.id === matched.id);
      const chosenTime = getLocalCurrentTime24();
      const newBalance = roundMoney2((matchedStats?.remainingBalance || 0) - amount);
      onSaveLedgerEntry({
        id: generateUniqueTransactionId('REC'),
        customerId: matched.id,
        date: selectedDateIso,
        time: chosenTime,
        details: karazDetails.trim() || 'Karaz Receive (Payment Received)',
        credit: 0,
        debit: roundMoney2(amount),
        runningBalance: newBalance,
        paymentMethod: paymentMethodLabel,
        storekeeperName: actorEmail || 'Owner',
        createdBy: actorEmail || 'Owner',
        source: 'daily_hisab',
        createdAt: buildEntryCreatedAtIso(selectedDateIso, chosenTime),
      });
    } else {
      updateCurrentDay((day) => ({
        ...day,
        manualKarazReceive: [
          ...day.manualKarazReceive,
          {
            id: createId('dkaraz'),
            customerId: sameNameMatches[0]?.id,
            customerName,
            amount: roundMoney2(amount),
            receiveToAccountId: chosenAcct,
            details: karazDetails.trim() || undefined,
            createdBy: actorEmail || 'Owner',
            createdAt: new Date().toISOString(),
          },
        ],
      }));
    }
    setKarazCustomer('');
    setSelectedKarazCustomerId(null);
    setKarazDropdownOpen(false);
    setKarazAmount('');
    setKarazDetails('');
  };

  const handleAddExpense = (e: React.FormEvent) => {
    e.preventDefault();
    if (!requireSelectedDateEditable()) return;
    const name = expName.trim();
    const amount = Math.max(0, parseNumInput(expAmount));
    if (!name || amount <= 0) {
      notify('error', 'Enter expense name and amount.');
      return;
    }
    updateCurrentDay((day) => ({
      ...day,
      manualExpenses: [
        ...day.manualExpenses,
        {
          id: createId('dexp'),
          name,
          amount: roundMoney2(amount),
          paidFromAccountId: expAccountId || 'cash',
          createdBy: actorEmail || 'Owner',
          createdAt: new Date().toISOString(),
        },
      ],
    }));
    setExpName('');
    setExpAmount('');
  };

  const handleAddAccountTx = (accountId: string, e: React.FormEvent) => {
    e.preventDefault();
    if (!requireSelectedDateEditable()) return;
    const draft = acctRowDrafts[accountId] || { details: '', received: '', paid: '' };
    const details = draft.details.trim();
    const received = Math.max(0, parseNumInput(draft.received));
    const paid = Math.max(0, parseNumInput(draft.paid));
    if (!details || (received <= 0 && paid <= 0)) {
      notify('error', 'Enter transaction details and paid or received amount.');
      return;
    }
    updateCurrentDay((day) => ({
      ...day,
      accountTransactions: [
        ...day.accountTransactions,
        {
          id: createId('datx'),
          accountId,
          details,
          received: roundMoney2(received),
          paid: roundMoney2(paid),
          createdBy: actorEmail || 'Owner',
          createdAt: new Date().toISOString(),
        },
      ],
    }));
    setAcctRowDrafts((prev) => ({
      ...prev,
      [accountId]: { details: '', received: '', paid: '' },
    }));
  };

  const handleAddTransfer = (e: React.FormEvent) => {
    e.preventDefault();
    if (!requireSelectedDateEditable()) return;
    const amount = Math.max(0, parseNumInput(trAmount));
    if (!trFrom || !trTo || trFrom === trTo) {
      notify('error', 'Select two different accounts to transfer between.');
      return;
    }
    if (amount <= 0) {
      notify('error', 'Enter a valid transfer amount.');
      return;
    }
    updateCurrentDay((day) => ({
      ...day,
      transfers: [
        ...day.transfers,
        {
          id: createId('dtr'),
          fromAccountId: trFrom,
          toAccountId: trTo,
          amount: roundMoney2(amount),
          details: trDetails.trim() || 'Transfer to Cash',
          createdBy: actorEmail || 'Owner',
          createdAt: new Date().toISOString(),
        },
      ],
    }));
    setTrAmount('');
    setTrDetails('');
    setIsTransferOpen(false);
    notify('success', `Transferred Rs. ${fmtMoney(amount)} safely without affecting Sales/Expenses.`);
  };

  const handleAddAccountCashReceivedEntry = (
    fromAccountId: 'bank' | 'easypaisa',
    e: React.FormEvent
  ) => {
    e.preventDefault();
    if (!requireSelectedDateEditable()) return;
    const rawAmt = fromAccountId === 'bank' ? bankReceivedAmtInput : epReceivedAmtInput;
    const rawDetails = fromAccountId === 'bank' ? bankReceivedDetailsInput : epReceivedDetailsInput;
    const amount = roundMoney2(Math.max(0, parseNumInput(rawAmt)));
    if (amount <= 0) {
      notify('error', `Enter a valid ${fromAccountId === 'bank' ? bankLabel : easypaisaLabel} Received amount.`);
      return;
    }
    const acctName = fromAccountId === 'bank' ? bankLabel : easypaisaLabel;
    const details = rawDetails.trim() || `${acctName} Received (Cash Withdrawal)`;

    updateCurrentDay((day) => ({
      ...day,
      transfers: [
        ...(day.transfers || []),
        {
          id: createId(fromAccountId === 'bank' ? 'dbr' : 'depr'),
          fromAccountId,
          toAccountId: 'cash',
          amount,
          details,
          createdBy: actorEmail || 'Owner',
          createdAt: new Date().toISOString(),
          source: fromAccountId === 'bank' ? 'bank_received' : 'easypaisa_received',
        },
      ],
      ...(fromAccountId === 'bank'
        ? { legacyBankReceivedMigrated: true }
        : { legacyEasypaisaReceivedMigrated: true }),
    }));

    if (fromAccountId === 'bank') {
      setBankReceivedDetailsInput('');
      setBankReceivedAmtInput('');
    } else {
      setEpReceivedDetailsInput('');
      setEpReceivedAmtInput('');
    }
    notify('success', `Rs. ${fmtMoney(amount)} withdrawn from ${acctName} and added to Cash Drawer.`);
  };

  const handleAddCustomAccount = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newAccountName.trim();
    if (!cleanName) {
      notify('error', 'Please enter account name (e.g. JazzCash, HBL, Meezan Bank).');
      return;
    }
    const slugBase =
      cleanName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'account';
    const newId = `acct-${slugBase}-${Date.now().toString(36)}`;
    const duplicate = store.accounts.some(
      (a) => a.name.trim().toLowerCase() === cleanName.toLowerCase()
    );
    if (duplicate) {
      notify('error', `Account "${cleanName}" already exists.`);
      return;
    }
    const opening = parseNumInput(newAccountOpening);
    const created: DetailsAccountDefinition = {
      id: newId,
      name: cleanName,
      kind: 'custom',
      initialOpeningBalance: roundMoney2(opening),
      createdAt: new Date().toISOString(),
    };
    persistStore((prev) => ({
      ...prev,
      accounts: [...prev.accounts, created],
    }));
    setNewAccountName('');
    setNewAccountOpening('0');
    setIsAddAccountOpen(false);
    notify('success', `Custom account "${cleanName}" created with separate ledger.`);
  };

  const handleRenameAccount = (e: React.FormEvent) => {
    e.preventDefault();
    if (!renameTarget) return;
    const clean = renameTarget.name.trim();
    if (!clean) {
      notify('error', 'Account label cannot be empty.');
      return;
    }
    const duplicate = store.accounts.some(
      (a) => a.id !== renameTarget.id && a.name.trim().toLowerCase() === clean.toLowerCase()
    );
    if (duplicate) {
      notify('error', `Another account already uses the name "${clean}".`);
      return;
    }
    persistStore((prev) => ({
      ...prev,
      accounts: prev.accounts.map((a) => (a.id === renameTarget.id ? { ...a, name: clean } : a)),
    }));
    setRenameTarget(null);
    notify('success', `Account label updated to "${clean}".`);
  };

  const handleAddKitchenItem = (e: React.FormEvent) => {
    e.preventDefault();
    if (!requireSelectedDateEditable()) return;
    const details = kitchenDesc.trim() || 'Kitchen Expense';
    const amount = Math.max(0, parseNumInput(kitchenAmt));
    if (amount <= 0) {
      notify('error', 'Please enter a valid Kitchen expense amount.');
      return;
    }
    updateCurrentDay((day) => {
      const existingItems = [...(day.kitchenItems || [])];
      if (existingItems.length === 0 && Number(day.kitchen) > 0) {
        existingItems.push({
          id: createId('dkit-legacy'),
          details: 'Previous Kitchen Entry',
          amount: roundMoney2(Number(day.kitchen)),
          createdAt: new Date().toISOString(),
        });
      }
      const nextItems = [
        ...existingItems,
        {
          id: createId('dkit'),
          details,
          amount: roundMoney2(amount),
          createdBy: actorEmail || 'Owner',
          createdAt: new Date().toISOString(),
        },
      ];
      const nextSum = roundMoney2(nextItems.reduce((s, it) => s + (Number(it.amount) || 0), 0));
      return {
        ...day,
        kitchenItems: nextItems,
        kitchen: nextSum,
      };
    });
    setKitchenDesc('');
    setKitchenAmt('');
  };

  const handleAddExtraItem = (e: React.FormEvent) => {
    e.preventDefault();
    if (!requireSelectedDateEditable()) return;
    const details = extraNoteDesc.trim();
    if (!details) {
      notify('error', 'Please enter Extra detail / note.');
      return;
    }
    const amtRaw = extraNoteAmt.trim();
    const amtParsed = amtRaw ? parseNumInput(amtRaw) : undefined;
    updateCurrentDay((day) => ({
      ...day,
      extraItems: [
        ...(day.extraItems || []),
        {
          id: createId('dext'),
          details,
          amount: amtParsed !== undefined && Number.isFinite(amtParsed) ? roundMoney2(amtParsed) : undefined,
          createdBy: actorEmail || 'Owner',
          createdAt: new Date().toISOString(),
        },
      ],
    }));
    setExtraNoteDesc('');
    setExtraNoteAmt('');
  };

  const handleSaveEditedRow = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRow) return;
    if (!requireSelectedDateEditable()) return;

    if (editingRow.kind === 'purchase') {
      const supplierName = editingRow.supplierName.trim();
      const amount = Math.max(0, parseNumInput(editingRow.amount));
      if (!supplierName || amount <= 0) {
        notify('error', 'Enter supplier name and valid amount.');
        return;
      }
      updateCurrentDay((day) => ({
        ...day,
        manualPurchases: day.manualPurchases.map((mp) =>
          mp.id === editingRow.id
            ? {
                ...mp,
                supplierName,
                amount: roundMoney2(amount),
                paymentMethod: editingRow.paymentMethod,
                split: undefined,
                notes: editingRow.notes.trim() || undefined,
              }
            : mp
        ),
      }));
      notify('success', 'Purchase entry updated.');
    } else if (editingRow.kind === 'qarz') {
      const customerName = editingRow.customerName.trim();
      const amount = Math.max(0, parseNumInput(editingRow.amount));
      if (!customerName || amount <= 0) {
        notify('error', 'Enter customer name and valid Qarz amount.');
        return;
      }
      if (editingRow.source === 'auto_ledger' && editingRow.ledgerId && onSaveLedgerEntry) {
        const existing = customerLedgerEntries.find((le) => le.id === editingRow.ledgerId);
        if (existing) {
          onSaveLedgerEntry({
            ...existing,
            credit: roundMoney2(amount),
            details: editingRow.details.trim() || existing.details,
            updatedAt: new Date().toISOString(),
          });
          notify('success', 'Synced Credit ledger entry updated.');
        }
      } else {
        updateCurrentDay((day) => ({
          ...day,
          manualQarz: day.manualQarz.map((mq) =>
            mq.id === editingRow.id
              ? {
                  ...mq,
                  customerName,
                  details: editingRow.details.trim() || undefined,
                  amount: roundMoney2(amount),
                }
              : mq
          ),
        }));
        notify('success', 'Qarz entry updated.');
      }
    } else if (editingRow.kind === 'karaz') {
      const customerName = editingRow.customerName.trim();
      const amount = Math.max(0, parseNumInput(editingRow.amount));
      if (!customerName || amount <= 0) {
        notify('error', 'Enter customer name and valid received amount.');
        return;
      }
      if (editingRow.source === 'auto_ledger' && editingRow.ledgerId && onSaveLedgerEntry) {
        const existing = customerLedgerEntries.find((le) => le.id === editingRow.ledgerId);
        if (existing) {
          const acctId = editingRow.receiveToAccountId || 'cash';
          const acctLabel =
            acctId === 'cash'
              ? 'Cash'
              : paymentAccountOptions.find((o) => o.id === acctId)?.label || acctId;
          onSaveLedgerEntry({
            ...existing,
            debit: roundMoney2(amount),
            paymentMethod: acctLabel,
            details: editingRow.details.trim() || existing.details,
            updatedAt: new Date().toISOString(),
          });
          updateCurrentDay((day) => ({
            ...day,
            ledgerRecoveryAccountOverrides: {
              ...(day.ledgerRecoveryAccountOverrides || {}),
              [existing.id]: acctId,
            },
          }));
          notify('success', 'Synced Recovery ledger entry updated.');
        }
      } else {
        updateCurrentDay((day) => ({
          ...day,
          manualKarazReceive: day.manualKarazReceive.map((mr) =>
            mr.id === editingRow.id
              ? {
                  ...mr,
                  customerName,
                  amount: roundMoney2(amount),
                  receiveToAccountId: editingRow.receiveToAccountId || 'cash',
                  details: editingRow.details.trim() || undefined,
                }
              : mr
          ),
        }));
        notify('success', 'Karaz Receive entry updated.');
      }
    } else if (editingRow.kind === 'expense') {
      const name = editingRow.name.trim();
      const amount = Math.max(0, parseNumInput(editingRow.amount));
      if (!name || amount <= 0) {
        notify('error', 'Enter expense name and valid amount.');
        return;
      }
      updateCurrentDay((day) => ({
        ...day,
        manualExpenses: day.manualExpenses.map((me) =>
          me.id === editingRow.id
            ? {
                ...me,
                name,
                amount: roundMoney2(amount),
                paidFromAccountId: editingRow.paidFromAccountId || 'cash',
              }
            : me
        ),
      }));
      notify('success', 'Expense entry updated.');
    } else if (editingRow.kind === 'account_tx') {
      const details = editingRow.details.trim();
      const received = Math.max(0, parseNumInput(editingRow.received));
      const paid = Math.max(0, parseNumInput(editingRow.paid));
      if (!details || (received <= 0 && paid <= 0)) {
        notify('error', 'Enter transaction details and received or paid amount.');
        return;
      }
      updateCurrentDay((day) => ({
        ...day,
        accountTransactions: day.accountTransactions.map((tx) =>
          tx.id === editingRow.id
            ? {
                ...tx,
                details,
                received: roundMoney2(received),
                paid: roundMoney2(paid),
              }
            : tx
        ),
      }));
      notify('success', 'Account transaction updated.');
    } else if (editingRow.kind === 'transfer') {
      const details = editingRow.details.trim() || 'Transfer to Cash';
      const amount = roundMoney2(Math.max(0, parseNumInput(editingRow.amount)));
      if (amount <= 0) {
        notify('error', 'Enter a valid amount greater than 0.');
        return;
      }
      updateCurrentDay((day) => ({
        ...day,
        transfers: (day.transfers || []).map((tr) =>
          tr.id === editingRow.id
            ? {
                ...tr,
                details,
                amount,
              }
            : tr
        ),
      }));
      notify('success', 'Received / Transfer entry updated.');
    } else if (editingRow.kind === 'kitchen') {
      const details = editingRow.details.trim() || 'Kitchen Expense';
      const amount = Math.max(0, parseNumInput(editingRow.amount));
      if (amount <= 0) {
        notify('error', 'Enter valid Kitchen amount.');
        return;
      }
      updateCurrentDay((day) => {
        const nextItems = (day.kitchenItems || []).map((ki) =>
          ki.id === editingRow.id ? { ...ki, details, amount: roundMoney2(amount) } : ki
        );
        const nextSum = roundMoney2(nextItems.reduce((s, it) => s + (Number(it.amount) || 0), 0));
        return {
          ...day,
          kitchenItems: nextItems,
          kitchen: nextSum,
        };
      });
      notify('success', 'Kitchen entry updated.');
    } else if (editingRow.kind === 'extra') {
      const details = editingRow.details.trim();
      if (!details) {
        notify('error', 'Enter Extra note details.');
        return;
      }
      const amtRaw = editingRow.amount.trim();
      const amtParsed = amtRaw ? parseNumInput(amtRaw) : undefined;
      updateCurrentDay((day) => ({
        ...day,
        extraItems: (day.extraItems || []).map((ex) =>
          ex.id === editingRow.id
            ? {
                ...ex,
                details,
                amount: amtParsed !== undefined && Number.isFinite(amtParsed) ? roundMoney2(amtParsed) : undefined,
              }
            : ex
        ),
      }));
      notify('success', 'Extra detail updated.');
    }

    setEditingRow(null);
  };

  const handlePrint = async () => {
    setIsPrinting(true);
    const result = await printDetailsDailyHisabReport(computed, branding);
    setIsPrinting(false);
    notify(result.ok ? 'success' : 'error', result.message);
  };

  const handleExportCsv = () => {
    const h = computed.hisab;
    const easypaisaLabel = store.accounts.find((a) => a.id === 'easypaisa')?.name || 'Mobile Wallet';
    const bankLabel = store.accounts.find((a) => a.id === 'bank')?.name || 'Bank';
    const rows: Array<[string, string | number, string]> = [
      ['1. Opening Cash', h.openingCash, h.isOpeningCashManual ? 'Manual Override' : 'From Prev Day P Cash'],
      ['2. Today Sale (+)', h.todaySale, `Cash: ${h.cashSale} | Credit: ${h.creditSale}`],
      ['3. Credit Recovery (+)', h.creditReceive, 'Cash Customer Recovery'],
      ['4. Bank Received (+)', h.bankRecovery, `Withdrawn from ${bankLabel} -> Cash (− ${bankLabel} Bal: ${h.bankBalance} · + Total Cash)`],
      ['5. Easypaisa Received (+)', h.easypaisaReceived, `Withdrawn from ${easypaisaLabel} -> Cash (− ${easypaisaLabel} Bal: ${h.easypaisaBalance} · + Total Cash)`],
      ['6. Total Cash (=)', h.totalCash, 'Opening Cash + Today Sale + Credit Recovery + Bank Received + Easypaisa Received'],
      ['7. Purchase (-)', h.cashPurchase, `All Bills: ${h.purchaseTotal}`],
      ['8. Credit / Udhaar (-)', h.creditTodayTotal, 'Today Qarz Total'],
      ['9. Easypaisa Paid (-)', h.easypaisaPaid, `${easypaisaLabel} Outgoing`],
      ['10. Bank Paid (-)', h.bankPaid, `${bankLabel} Outgoing`],
      ['11. Expenses (-)', h.cashExpenses, `All Expenses: ${h.expensesTotal}`],
      ['12. Kitchen (-)', h.kitchen, 'Auto Kitchen Expenses'],
      ['13. Re Cash (=)', h.reCash, 'Total Cash - Deductions'],
      ['14. P Cash', h.hasPCashEntered ? h.pCash : '', 'Manual Physical Cash (Next Day Opening)'],
      ['15. Extra (=)', h.hasPCashEntered ? h.extra : '', 'P Cash - Re Cash'],
    ];

    const csv =
      'data:text/csv;charset=utf-8,\uFEFF' +
      [
        `WAQAS MART — Details Daily Hisab (${computed.dateIso} · ${computed.dayName})`,
        'Row,Amount (Rs.),Notes',
        ...rows.map(([r, amt, note]) => `"${r}",${amt},"${String(note).replace(/"/g, '""')}"`),
      ].join('\n');

    const a = document.createElement('a');
    a.setAttribute('href', encodeURI(csv));
    a.setAttribute('download', `Waqas_Mart_Details_Daily_Hisab_${selectedDateIso}.csv`);
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    notify('success', `CSV exported for ${computed.formattedDate}.`);
  };

  const handleExportJson = () => {
    const payload = {
      software: 'WAQAS POS SOFTWARE',
      module: 'Details Daily Hisab',
      exportedAt: new Date().toISOString(),
      detailsDailyHisab: store,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Waqas_Mart_Details_Daily_Hisab_${selectedDateIso}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    notify('success', 'Details Daily Hisab JSON backup exported.');
  };

  const handleImportJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || '{}'));
        const candidate = parsed.detailsDailyHisab || parsed;
        if (!candidate || typeof candidate !== 'object' || !candidate.days) {
          notify('error', 'Invalid Details Daily Hisab JSON file.');
          return;
        }
        const normalized = normalizeDetailsDailyHisabStore(candidate);
        persistStore(() => normalized);
        notify('success', 'Details Daily Hisab backup restored cleanly!');
      } catch {
        notify('error', 'Could not parse JSON backup file.');
      } finally {
        if (importFileRef.current) importFileRef.current.value = '';
      }
    };
    reader.readAsText(file);
  };

  const { dayRecord, hisab, allDaysCredit } = computed;
  const easypaisaLabel = store.accounts.find((a) => a.id === 'easypaisa')?.name || 'Mobile Wallet';
  const bankLabel = store.accounts.find((a) => a.id === 'bank')?.name || 'Bank';
  const storeTitle = branding?.storeName?.trim() || 'WAQAS MART';
  const subtitle = branding?.subtitle?.trim() || 'Better Shop Better Business';
  const auditLogs = useMemo(() => (store.openingCashAuditLogs || []).slice(0, 15), [store.openingCashAuditLogs]);
  const dayAuditLogs = useMemo(() => {
    const map = new Map<string, DetailsDailyHisabDayAuditEntry>();
    for (const entry of store.dayAuditLogs || []) {
      if (entry && entry.id) map.set(entry.id, entry);
    }
    for (const day of Object.values(store.days || {})) {
      for (const entry of day?.dayAuditLogs || []) {
        if (entry && entry.id && !map.has(entry.id)) map.set(entry.id, entry);
      }
    }
    return Array.from(map.values())
      .sort((a, b) => String(b.timestamp).localeCompare(String(a.timestamp)))
      .slice(0, 40);
  }, [store.dayAuditLogs, store.days]);

  const handleHorizontalWheelScroll = (e: React.WheelEvent<HTMLDivElement>) => {
    if (e.shiftKey && Math.abs(e.deltaY) > 0) {
      e.currentTarget.scrollLeft += e.deltaY;
    }
  };

  return (
    <div
      data-testid="details-daily-hisab-page"
      className="flex-1 w-full min-h-full bg-[#f8fafc] text-slate-900 font-sans flex flex-col"
    >
      <FullScreenPageHeader
        variant="whiteGold"
        title="Details Daily Hisab"
        urduTitle="تفصیلی روزانہ حساب رجسٹر"
        subtitle={`15-Row Cash Register · Separate ${bankLabel} & ${easypaisaLabel} Ledgers`}
        icon={<BookOpen className="w-5 h-5 lg:w-6 lg:h-6 text-amber-700" />}
        storeName={storeTitle}
        onBackToHome={onBackToHome}
        badge={`${computed.formattedDate} · ${computed.dayName}`}
        badgeColor="bg-amber-50 text-amber-900 border-amber-400"
        actions={
          <div className="flex flex-wrap items-center gap-1.5 lg:gap-2">
            <button
              type="button"
              disabled={isCurrentDateLocked}
              onClick={() => {
                if (!requireSelectedDateEditable()) return;
                setTrFrom('bank');
                setTrTo('cash');
                setIsTransferOpen(true);
              }}
              className={`px-3 py-1.5 lg:px-4 lg:py-2 font-black rounded-xl text-xs lg:text-sm flex items-center gap-1.5 whitespace-nowrap shadow-xs ${
                isCurrentDateLocked
                  ? 'bg-slate-100 text-slate-400 border border-slate-200 cursor-not-allowed'
                  : 'bg-amber-500 hover:bg-amber-400 text-slate-950 cursor-pointer'
              }`}
              title={
                isCurrentDateLocked
                  ? 'Day is Saved & Locked'
                  : `Transfer funds between ${bankLabel}, ${easypaisaLabel}, and Cash Drawer`
              }
            >
              <ArrowLeftRight className="w-4 h-4" />
              <span>Transfer</span>
            </button>

            <button
              type="button"
              onClick={() => setIsAddAccountOpen(true)}
              className="px-3 py-1.5 lg:px-4 lg:py-2 bg-white hover:bg-amber-50 text-amber-800 border border-amber-300 font-bold rounded-xl text-xs lg:text-sm flex items-center gap-1.5 cursor-pointer whitespace-nowrap shadow-xs"
            >
              <Plus className="w-4 h-4" />
              <span className="hidden sm:inline">Add Account</span>
            </button>

            <button
              type="button"
              onClick={handlePrint}
              disabled={isPrinting}
              className="px-3 py-1.5 lg:px-4 lg:py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl text-xs lg:text-sm flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap shadow-xs"
            >
              <Printer className="w-4 h-4" />
              <span>{isPrinting ? 'Printing...' : 'Print'}</span>
            </button>

            <button
              type="button"
              onClick={handleExportCsv}
              className="px-3 py-1.5 lg:px-3.5 lg:py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 font-bold rounded-xl text-xs lg:text-sm flex items-center gap-1.5 cursor-pointer whitespace-nowrap shadow-xs"
            >
              <Download className="w-4 h-4 text-amber-600" />
              <span className="hidden md:inline">CSV</span>
            </button>

            <button
              type="button"
              onClick={handleExportJson}
              className="px-3 py-1.5 lg:px-3.5 lg:py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 font-bold rounded-xl text-xs lg:text-sm flex items-center gap-1.5 cursor-pointer whitespace-nowrap shadow-xs"
              title="Export JSON Backup"
            >
              <Download className="w-4 h-4 text-blue-600" />
              <span className="hidden lg:inline">JSON</span>
            </button>

            <input
              ref={importFileRef}
              type="file"
              accept=".json,application/json"
              onChange={handleImportJson}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => importFileRef.current?.click()}
              className="px-3 py-1.5 lg:px-3.5 lg:py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 font-bold rounded-xl text-xs lg:text-sm flex items-center gap-1.5 cursor-pointer whitespace-nowrap shadow-xs"
              title="Restore Details Daily Hisab JSON"
            >
              <Upload className="w-4 h-4 text-amber-600" />
              <span className="hidden lg:inline">Restore</span>
            </button>
          </div>
        }
      />

      <div
        ref={scrollContainerRef}
        className="flex-1 min-h-0 p-3 sm:p-4 lg:p-6 w-full max-w-[1920px] mx-auto space-y-5 overflow-y-auto hisab-scrollbar-visible"
      >
        {feedback && (
          <div
            className={`px-4 py-3 rounded-xl border flex items-center justify-between gap-2 text-xs lg:text-sm font-bold shadow-xs ${
              feedback.type === 'success'
                ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                : feedback.type === 'error'
                ? 'bg-rose-50 border-rose-300 text-rose-900'
                : 'bg-amber-50 border-amber-300 text-amber-900'
            }`}
          >
            <div className="flex items-center gap-2">
              {feedback.type === 'error' ? (
                <AlertCircle className="w-4 h-4 shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              )}
              <span>{feedback.message}</span>
            </div>
            <button type="button" onClick={() => setFeedback(null)} className="cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* REGISTER HEADER BAR: WHITE + GOLD WAQAS MART BRANDING + DATE CONTROLS + SEARCH */}
        <div className="bg-white border-2 border-amber-400/75 rounded-2xl shadow-md p-4 sm:p-5">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div>
              <h1 className="text-xl sm:text-2xl lg:text-3xl font-black tracking-tight text-slate-900">
                <span className="text-amber-700">{storeTitle}</span> —{' '}
                <span className="text-slate-700 font-bold text-lg sm:text-xl">{subtitle}</span>
              </h1>
              <div className="flex flex-wrap items-center gap-2 mt-3 text-xs lg:text-sm">
                {onNavigateToDailyHisab && (
                  <button
                    type="button"
                    onClick={onNavigateToDailyHisab}
                    className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black cursor-pointer shadow-xs"
                  >
                    Main Daily Hisab
                  </button>
                )}
                {onNavigateToBankWalletLedger && (
                  <button
                    type="button"
                    data-testid="details-bank-wallet-ledger-btn"
                    onClick={onNavigateToBankWalletLedger}
                    className="px-3.5 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 font-bold cursor-pointer shadow-xs"
                  >
                    Bank & Wallet Ledger
                  </button>
                )}
                {onNavigateToLedgers && (
                  <button
                    type="button"
                    onClick={onNavigateToLedgers}
                    className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 font-bold cursor-pointer"
                  >
                    Customer Ledgers
                  </button>
                )}
                {onNavigateToSummary && (
                  <button
                    type="button"
                    onClick={onNavigateToSummary}
                    className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 font-bold cursor-pointer"
                  >
                    Sale Summary
                  </button>
                )}
              </div>
            </div>

            {/* Date Picker, Date Search & Saved Date Jump */}
            <div className="flex flex-col sm:items-end gap-2.5">
              <div className="flex flex-wrap items-center gap-2.5 bg-amber-50 border border-amber-300 text-slate-900 px-4 py-2.5 rounded-xl shadow-xs">
                <Calendar className="w-4 h-4 lg:w-5 lg:h-5 text-amber-600 shrink-0" />
                <span className="text-xs lg:text-sm font-bold text-slate-500">Date:</span>
                <span data-testid="register-date-label" className="text-sm lg:text-base font-black tabular-nums text-amber-900">
                  {computed.formattedDate}
                </span>
                <span className="text-amber-300">|</span>
                <span className="text-xs lg:text-sm font-bold text-slate-500">Day:</span>
                <span data-testid="register-day-label" className="text-sm lg:text-base font-black text-slate-900">
                  {computed.dayName}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedDateIso((d) => shiftIsoDate(d, -1))}
                  className="p-2.5 rounded-xl border border-slate-300 bg-white hover:bg-amber-50 text-amber-700 cursor-pointer shadow-xs"
                  title="Previous Day"
                  aria-label="Previous Day"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <div className="w-44 text-slate-900">
                  <AppDatePicker
                    value={selectedDateIso}
                    onChange={(iso) => {
                      if (iso) setSelectedDateIso(iso);
                    }}
                    valueFormat="YYYY-MM-DD"
                    displayFormat="DD/MM/YYYY"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedDateIso((d) => shiftIsoDate(d, 1))}
                  className="p-2.5 rounded-xl border border-slate-300 bg-white hover:bg-amber-50 text-amber-700 cursor-pointer shadow-xs"
                  title="Next Day"
                  aria-label="Next Day"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedDateIso(getLocalTodayIso())}
                  className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs lg:text-sm font-black cursor-pointer shadow-xs"
                >
                  Today
                </button>
                <div className="flex items-center gap-1.5 bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs lg:text-sm shadow-xs">
                  <Search className="w-4 h-4 text-amber-600" />
                  <input
                    type="text"
                    aria-label="Search Date"
                    placeholder="Search date..."
                    value={dateSearchText}
                    onChange={(e) => setDateSearchText(e.target.value)}
                    className="w-28 bg-transparent text-slate-900 placeholder:text-slate-400 text-xs lg:text-sm focus:outline-none"
                  />
                </div>
                <select
                  aria-label="Saved Dates"
                  value={selectedDateIso}
                  onChange={(e) => setSelectedDateIso(e.target.value)}
                  className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs lg:text-sm font-bold text-slate-800 cursor-pointer shadow-xs"
                >
                  {savedDatesList.map((d) => (
                    <option key={d} value={d}>
                      {d === getLocalTodayIso() ? `${d} (Today)` : d}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* DAY-WISE SAVE / LOCK / EDIT CONTROL BAR */}
          <div
            data-testid="details-day-save-bar"
            className="mt-4 pt-3.5 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <div className="flex flex-wrap items-center gap-2.5 text-xs lg:text-sm">
              <span
                data-testid="details-day-status-badge"
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-black border ${
                  isCurrentDayEditingUnlocked
                    ? 'bg-amber-100 text-amber-900 border-amber-400'
                    : isCurrentDaySavedLocked
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                    : 'bg-slate-100 text-slate-700 border-slate-300'
                }`}
              >
                {isCurrentDayEditingUnlocked ? (
                  <>
                    <Unlock className="w-4 h-4" />
                    <span>Editing Unlocked</span>
                  </>
                ) : isCurrentDaySavedLocked ? (
                  <>
                    <Lock className="w-4 h-4" />
                    <span>Saved / Locked</span>
                  </>
                ) : (
                  <>
                    <Edit3 className="w-4 h-4" />
                    <span>Unsaved Draft</span>
                  </>
                )}
              </span>

              {isCurrentDaySaved && currentDayRecord?.savedAt && (
                <span className="text-xs text-slate-600 font-semibold">
                  Saved by <strong className="text-slate-900">{currentDayRecord.savedBy || 'Owner'}</strong> on{' '}
                  {new Date(currentDayRecord.savedAt).toLocaleString('en-PK')}
                </span>
              )}
              {currentDayRecord?.lastEditedAt && (
                <span className="text-xs text-amber-800 font-semibold">
                  · Last edited by <strong>{currentDayRecord.lastEditedBy || 'Owner'}</strong> on{' '}
                  {new Date(currentDayRecord.lastEditedAt).toLocaleString('en-PK')}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {!isCurrentDaySavedLocked ? (
                <button
                  type="button"
                  data-testid="details-save-day-btn"
                  onClick={() => handleSaveDayAccounting(selectedDateIso, 'save')}
                  className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs lg:text-sm flex items-center gap-2 cursor-pointer shadow-sm"
                >
                  <Save className="w-4 h-4" />
                  <span>Save Daily Accounting</span>
                </button>
              ) : isCurrentDayEditingUnlocked ? (
                <button
                  type="button"
                  data-testid="details-save-changes-day-btn"
                  onClick={() => handleSaveDayAccounting(selectedDateIso, 'save_changes')}
                  className="px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs lg:text-sm flex items-center gap-2 cursor-pointer shadow-sm"
                >
                  <Save className="w-4 h-4" />
                  <span>Save Changes</span>
                </button>
              ) : canAuthorizeSavedEdit ? (
                <button
                  type="button"
                  data-testid="details-edit-day-btn"
                  onClick={() => handleUnlockDateForEdit(selectedDateIso)}
                  className="px-4 py-2.5 rounded-xl bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-400 font-black text-xs lg:text-sm flex items-center gap-2 cursor-pointer shadow-xs"
                >
                  <Unlock className="w-4 h-4" />
                  <span>Edit</span>
                </button>
              ) : (
                <span
                  data-testid="details-edit-locked-badge"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 border border-slate-300 text-slate-600 text-xs lg:text-sm font-bold"
                >
                  <Lock className="w-4 h-4" />
                  <span>Edit Locked (Admin Only)</span>
                </span>
              )}
            </div>
          </div>
        </div>

        {/* ================================================================= */}
        {/* ROW 1: LEFT (EXACT 15-ROW DAILY HISAB) + RIGHT (PURCHASE DETAILS) */}
        {/* ================================================================= */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* EXACT 15-ROW DAILY HISAB SECTION (WHITE + GOLD) */}
          <section
            data-testid="section-daily-hisab"
            className="lg:col-span-6 bg-white border-2 border-amber-400/80 rounded-2xl overflow-hidden shadow-md"
          >
            <div className="bg-gradient-to-r from-amber-50 via-white to-amber-50 border-b border-amber-300 px-4 py-3 lg:px-5 lg:py-3.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h2 className="text-base lg:text-lg font-black uppercase tracking-wide text-slate-900">
                  Daily Hisab
                </h2>
                {isCurrentDateLocked && (
                  <span className="inline-flex items-center gap-1 text-xs font-black bg-emerald-100 text-emerald-800 border border-emerald-300 px-2.5 py-0.5 rounded-md">
                    <Lock className="w-3.5 h-3.5" /> Locked
                  </span>
                )}
              </div>
              <span className="text-xs font-black bg-amber-500 text-slate-950 px-3 py-1 rounded-lg shadow-xs">
                15-Row Cash Register
              </span>
            </div>

            <div className="divide-y divide-slate-200 text-sm lg:text-base">
              {/* 1. Opening Cash (Authorized Edit + Audit Log) */}
              <div className="grid grid-cols-12 items-center px-3.5 py-3 lg:px-4 bg-slate-50/80 gap-2">
                <div className="col-span-1 font-black text-amber-700">1.</div>
                <div className="col-span-6">
                  <div className="font-bold text-slate-900 flex flex-wrap items-center gap-1.5">
                    <span>Opening Cash</span>
                    {!canEditOpeningCash && (
                      <span title="Authorized edit only">
                        <Lock className="w-3.5 h-3.5 text-slate-400" />
                      </span>
                    )}
                    {hisab.isOpeningCashManual ? (
                      <span className="text-[11px] font-bold bg-amber-100 text-amber-800 border border-amber-300 px-2 py-0.5 rounded">
                        Manual Edit
                      </span>
                    ) : (
                      <span className="text-xs font-semibold text-slate-500">(From Prev. P Cash)</span>
                    )}
                  </div>
                  {isEditingOpeningCash && canEditOpeningCash && (
                    <form onSubmit={handleSaveOpeningCashEdit} className="mt-2 p-2.5 rounded-xl bg-white border border-amber-400 space-y-2 shadow-sm">
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="number"
                          step="any"
                          min="0"
                          aria-label="Opening Cash"
                          data-testid="details-opening-cash-input"
                          value={openingCashDraft}
                          onChange={(e) => setOpeningCashDraft(e.target.value)}
                          className="w-36 h-10 text-right font-mono font-black px-2.5 rounded-lg bg-slate-50 border border-amber-400 text-slate-900 text-sm"
                          autoFocus
                        />
                        <button
                          type="submit"
                          data-testid="details-opening-cash-save"
                          className="px-3 h-10 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs cursor-pointer"
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={() => setIsEditingOpeningCash(false)}
                          className="px-3 h-10 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                      <input
                        type="text"
                        placeholder="Edit reason (for Audit History)"
                        value={openingCashReason}
                        onChange={(e) => setOpeningCashReason(e.target.value)}
                        className="w-full h-9 px-2.5 rounded-lg bg-slate-50 border border-slate-300 text-slate-900 text-xs"
                      />
                    </form>
                  )}
                </div>
                <div className="col-span-5 flex items-center justify-end gap-2">
                  <span
                    data-testid="daily-hisab-opening-cash"
                    className="font-mono font-black text-slate-900 tabular-nums text-base lg:text-lg"
                  >
                    Rs. {fmtMoney(hisab.openingCash)}
                  </span>
                  {canEditOpeningCash && !isCurrentDateLocked && !isEditingOpeningCash && (
                    <button
                      type="button"
                      data-testid="details-edit-opening-cash-btn"
                      onClick={() => {
                        setOpeningCashDraft(String(hisab.openingCash));
                        setOpeningCashReason('');
                        setIsEditingOpeningCash(true);
                      }}
                      title="Edit Opening Cash (recorded in Audit History)"
                      className="p-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 cursor-pointer"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                  )}
                  {canEditOpeningCash && !isCurrentDateLocked && hisab.isOpeningCashManual && !isEditingOpeningCash && (
                    <button
                      type="button"
                      onClick={handleResetOpeningCashAuto}
                      title="Reset Opening Cash to Auto (Previous Day P Cash)"
                      className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                    >
                      <RotateCcw className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>

              {/* 2. Today Sale (+) */}
              <div className="grid grid-cols-12 items-center px-3.5 py-3 lg:px-4 gap-2 bg-emerald-50/35">
                <div className="col-span-1 font-black text-emerald-700">2.</div>
                <div className="col-span-6">
                  <div className="font-bold text-slate-900 flex flex-wrap items-center gap-1.5">
                    <span>Today Sale (+)</span>
                    {hisab.isTodaySaleManual && !isCurrentDateLocked && (
                      <button
                        type="button"
                        onClick={() => {
                          if (!requireSelectedDateEditable()) return;
                          updateCurrentDay((day) => ({
                            ...day,
                            todaySaleOverride: undefined,
                            isTodaySaleManual: false,
                          }));
                        }}
                        className="text-xs font-bold text-amber-700 underline cursor-pointer inline-flex items-center gap-0.5"
                      >
                        <RotateCcw className="w-3 h-3" /> Reset Auto
                      </button>
                    )}
                  </div>
                  <div className="text-xs text-slate-600 tabular-nums mt-0.5">
                    Cash: <strong className="text-emerald-700">{fmtMoney(hisab.cashSale)}</strong>
                    {' · '}Credit: <strong className="text-amber-700">{fmtMoney(hisab.creditSale)}</strong>
                  </div>
                </div>
                <div className="col-span-5">
                  <input
                    type="number"
                    step="any"
                    aria-label="Today Sale"
                    readOnly={isCurrentDateLocked}
                    disabled={isCurrentDateLocked}
                    value={dayRecord.isTodaySaleManual ? dayRecord.todaySaleOverride ?? '' : hisab.todaySale}
                    onChange={(e) => {
                      if (!requireSelectedDateEditable()) return;
                      const val = parseNumInput(e.target.value);
                      updateCurrentDay((day) => ({
                        ...day,
                        todaySaleOverride: val,
                        isTodaySaleManual: true,
                      }));
                    }}
                    className={`w-full h-10 lg:h-11 text-right text-base lg:text-lg font-mono font-black tabular-nums px-3 rounded-xl border border-emerald-400 bg-white text-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-500 ${
                      isCurrentDateLocked ? 'opacity-75 cursor-not-allowed bg-slate-100' : ''
                    }`}
                  />
                </div>
              </div>

              {/* 3. Credit Recovery (+) */}
              <div className="grid grid-cols-12 items-center px-3.5 py-3 lg:px-4 gap-2 bg-emerald-50/35">
                <div className="col-span-1 font-black text-emerald-700">3.</div>
                <div className="col-span-6">
                  <div className="font-bold text-slate-900">Credit Recovery (+)</div>
                  <div className="text-xs font-semibold text-slate-500">
                    Cash recoveries added to physical Total Cash
                  </div>
                </div>
                <div
                  data-testid="daily-hisab-credit-receive"
                  className="col-span-5 text-right text-base lg:text-lg font-mono font-black tabular-nums px-2 py-1 text-emerald-700"
                >
                  + {fmtMoney(hisab.creditReceive)}
                </div>
              </div>

              {/* 4. Bank Received (+) — Withdrawn from Bank into Physical Cash */}
              <div className="grid grid-cols-12 items-center px-3.5 py-3 lg:px-4 bg-emerald-50/35 gap-2">
                <div className="col-span-1 font-black text-emerald-700">4.</div>
                <div className="col-span-6">
                  <div className="font-bold text-slate-900 flex flex-wrap items-center gap-1.5">
                    <span>Bank Received (+)</span>
                    {bankLabel !== 'Bank' && (
                      <span className="text-xs text-amber-700 font-semibold">({bankLabel})</span>
                    )}
                    <button
                      type="button"
                      data-testid="details-row-edit-bank-recovery-btn"
                      onClick={() => setRenameTarget({ id: 'bank', name: bankLabel })}
                      title="Rename Bank Account"
                      className="p-1 rounded bg-white hover:bg-amber-50 text-amber-700 border border-amber-300 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="text-xs font-semibold text-slate-600">
                    {bankLabel} → Cash · − {bankLabel} Bal (Rs. {fmtMoney(hisab.bankBalance)}) · + Total Cash
                  </div>
                </div>
                <div
                  data-testid="daily-hisab-bank-recovery"
                  className="col-span-5"
                >
                  <input
                    type="number"
                    step="any"
                    min="0"
                    aria-label="Bank Received"
                    data-testid="details-bank-received-input"
                    readOnly={isCurrentDateLocked}
                    disabled={isCurrentDateLocked}
                    value={hisab.bankRecovery > 0 ? hisab.bankRecovery : ''}
                    placeholder="0"
                    onChange={(e) => {
                      if (!requireSelectedDateEditable()) return;
                      const raw = e.target.value.trim();
                      const val = raw === '' ? 0 : Math.max(0, parseNumInput(raw));
                      persistStore((prev) =>
                        setAccountCashReceivedForDate(prev, {
                          dateIso: selectedDateIso,
                          fromAccountId: 'bank',
                          totalAmount: val,
                          createdBy: actorEmail || 'Owner',
                        })
                      );
                    }}
                    className={`w-full h-10 lg:h-11 text-right text-base lg:text-lg font-mono font-black tabular-nums px-3 rounded-xl border border-emerald-400 bg-white text-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-500 ${
                      isCurrentDateLocked ? 'opacity-75 cursor-not-allowed bg-slate-100' : ''
                    }`}
                  />
                </div>
              </div>

              {/* 5. Easypaisa Received (+) — Withdrawn from Easypaisa/Wallet into Physical Cash */}
              <div className="grid grid-cols-12 items-center px-3.5 py-3 lg:px-4 bg-emerald-50/35 gap-2">
                <div className="col-span-1 font-black text-emerald-700">5.</div>
                <div className="col-span-6">
                  <div className="font-bold text-slate-900 flex flex-wrap items-center gap-1.5">
                    <span>Easypaisa Received (+)</span>
                    <span className="text-xs text-amber-700 font-semibold">({easypaisaLabel})</span>
                    <button
                      type="button"
                      data-testid="details-row-edit-wallet-received-btn"
                      onClick={() => setRenameTarget({ id: 'easypaisa', name: easypaisaLabel })}
                      title="Rename Wallet (e.g. Easypaisa, JazzCash, Mobile Wallet)"
                      className="p-1 rounded bg-white hover:bg-amber-50 text-amber-700 border border-amber-300 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="text-xs font-semibold text-slate-600">
                    {easypaisaLabel} → Cash · − {easypaisaLabel} Bal (Rs. {fmtMoney(hisab.easypaisaBalance)}) · + Total Cash
                  </div>
                </div>
                <div
                  data-testid="daily-hisab-easypaisa-received"
                  className="col-span-5"
                >
                  <input
                    type="number"
                    step="any"
                    min="0"
                    aria-label="Easypaisa Received"
                    data-testid="details-easypaisa-received-input"
                    readOnly={isCurrentDateLocked}
                    disabled={isCurrentDateLocked}
                    value={hisab.easypaisaReceived > 0 ? hisab.easypaisaReceived : ''}
                    placeholder="0"
                    onChange={(e) => {
                      if (!requireSelectedDateEditable()) return;
                      const raw = e.target.value.trim();
                      const val = raw === '' ? 0 : Math.max(0, parseNumInput(raw));
                      persistStore((prev) =>
                        setAccountCashReceivedForDate(prev, {
                          dateIso: selectedDateIso,
                          fromAccountId: 'easypaisa',
                          totalAmount: val,
                          createdBy: actorEmail || 'Owner',
                        })
                      );
                    }}
                    className={`w-full h-10 lg:h-11 text-right text-base lg:text-lg font-mono font-black tabular-nums px-3 rounded-xl border border-emerald-400 bg-white text-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-500 ${
                      isCurrentDateLocked ? 'opacity-75 cursor-not-allowed bg-slate-100' : ''
                    }`}
                  />
                </div>
              </div>

              {/* 6. Total Cash (=) */}
              <div className="grid grid-cols-12 items-center px-3.5 py-3.5 lg:px-4 bg-amber-50 border-y-2 border-amber-300 gap-2">
                <div className="col-span-1 font-black text-amber-800">6.</div>
                <div className="col-span-6">
                  <div className="font-black text-amber-900">Total Cash (=)</div>
                  <div className="text-xs font-semibold text-amber-800/80">
                    Opening Cash + Today Sale + Credit Recovery + Bank Received + Easypaisa Received
                    {hisab.otherTransfersIntoCash > 0 ? ` + Transfer (${fmtMoney(hisab.otherTransfersIntoCash)})` : ''}
                  </div>
                </div>
                <div
                  data-testid="daily-hisab-total-cash"
                  className="col-span-5 text-right font-mono font-black text-lg lg:text-xl tabular-nums px-2 text-amber-900"
                >
                  Rs. {fmtMoney(hisab.totalCash)}
                </div>
              </div>

              {/* 7. Purchase (−) */}
              <div className="grid grid-cols-12 items-center px-3.5 py-3 lg:px-4 gap-2 bg-rose-50/35">
                <div className="col-span-1 font-black text-rose-700">7.</div>
                <div className="col-span-6">
                  <div className="font-bold text-slate-900">Purchase (−)</div>
                  <div className="text-xs font-semibold text-slate-600 tabular-nums">
                    Cash: {fmtMoney(hisab.cashPurchase)}
                    {hisab.purchaseTotal !== hisab.cashPurchase ? ` · All Bills: ${fmtMoney(hisab.purchaseTotal)}` : ''}
                  </div>
                </div>
                <div
                  data-testid="daily-hisab-purchase"
                  className="col-span-5 text-right text-base lg:text-lg font-mono font-black tabular-nums px-2 py-1 text-rose-700"
                >
                  − {fmtMoney(hisab.cashPurchase)}
                </div>
              </div>

              {/* 8. Credit / Udhaar (−) */}
              <div className="grid grid-cols-12 items-center px-3.5 py-3 lg:px-4 gap-2 bg-rose-50/35">
                <div className="col-span-1 font-black text-rose-700">8.</div>
                <div className="col-span-6">
                  <div className="font-bold text-slate-900">Credit / Udhaar (−)</div>
                  <div className="text-xs font-semibold text-slate-600 tabular-nums">
                    POS Credit: {fmtMoney(hisab.creditSale)} · Cash Qarz: {fmtMoney(hisab.cashCreditGiven)}
                  </div>
                </div>
                <div
                  data-testid="daily-hisab-credit"
                  className="col-span-5 text-right text-base lg:text-lg font-mono font-black tabular-nums px-2 py-1 text-rose-700"
                >
                  − {fmtMoney(hisab.creditTodayTotal)}
                </div>
              </div>

              {/* 9. Easypaisa Paid (−) */}
              <div className="grid grid-cols-12 items-center px-3.5 py-3 lg:px-4 gap-2 bg-rose-50/35">
                <div className="col-span-1 font-black text-rose-700">9.</div>
                <div className="col-span-6">
                  <div className="font-bold text-slate-900 flex flex-wrap items-center gap-1.5">
                    <span>Easypaisa Paid (−)</span>
                    <span className="text-xs text-amber-700 font-semibold">({easypaisaLabel})</span>
                    <button
                      type="button"
                      data-testid="details-row-edit-wallet-btn"
                      onClick={() => setRenameTarget({ id: 'easypaisa', name: easypaisaLabel })}
                      title="Rename Wallet (e.g. Easypaisa, JazzCash, Mobile Wallet)"
                      className="p-1 rounded bg-white hover:bg-amber-50 text-amber-700 border border-amber-300 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="text-xs font-semibold text-slate-600 tabular-nums">
                    Auto from {easypaisaLabel} Ledger · Bal: Rs. {fmtMoney(hisab.easypaisaBalance)}
                  </div>
                </div>
                <div
                  data-testid="daily-hisab-easypaisa"
                  className="col-span-5 text-right text-base lg:text-lg font-mono font-black tabular-nums px-2 py-1 text-rose-700"
                >
                  − {fmtMoney(hisab.easypaisaPaid)}
                </div>
              </div>

              {/* 10. Bank Paid (−) */}
              <div className="grid grid-cols-12 items-center px-3.5 py-3 lg:px-4 gap-2 bg-rose-50/35">
                <div className="col-span-1 font-black text-rose-700">10.</div>
                <div className="col-span-6">
                  <div className="font-bold text-slate-900 flex flex-wrap items-center gap-1.5">
                    <span>Bank Paid (−)</span>
                    {bankLabel !== 'Bank' && (
                      <span className="text-xs text-amber-700 font-semibold">({bankLabel})</span>
                    )}
                    <button
                      type="button"
                      data-testid="details-row-edit-bank-btn"
                      onClick={() => setRenameTarget({ id: 'bank', name: bankLabel })}
                      title="Rename Bank Account"
                      className="p-1 rounded bg-white hover:bg-amber-50 text-amber-700 border border-amber-300 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="text-xs font-semibold text-slate-600 tabular-nums">
                    Auto from {bankLabel} Ledger · Bal: Rs. {fmtMoney(hisab.bankBalance)}
                  </div>
                </div>
                <div
                  data-testid="daily-hisab-bank"
                  className="col-span-5 text-right text-base lg:text-lg font-mono font-black tabular-nums px-2 py-1 text-rose-700"
                >
                  − {fmtMoney(hisab.bankPaid)}
                </div>
              </div>

              {/* 11. Expenses (−) */}
              <div className="grid grid-cols-12 items-center px-3.5 py-3 lg:px-4 gap-2 bg-rose-50/35">
                <div className="col-span-1 font-black text-rose-700">11.</div>
                <div className="col-span-6">
                  <div className="font-bold text-slate-900">Expenses (−)</div>
                  <div className="text-xs font-semibold text-slate-600 tabular-nums">
                    Cash: {fmtMoney(hisab.cashExpenses)}
                    {hisab.accountExpenses > 0 ? ` · Accts: ${fmtMoney(hisab.accountExpenses)}` : ''}
                  </div>
                </div>
                <div
                  data-testid="daily-hisab-expenses"
                  className="col-span-5 text-right text-base lg:text-lg font-mono font-black tabular-nums px-2 py-1 text-rose-700"
                >
                  − {fmtMoney(hisab.cashExpenses)}
                </div>
              </div>

              {/* 12. Kitchen (−) */}
              <div className="grid grid-cols-12 items-center px-3.5 py-3 lg:px-4 gap-2 bg-rose-50/35">
                <div className="col-span-1 font-black text-rose-700">12.</div>
                <div className="col-span-6">
                  <div className="font-bold text-slate-900">Kitchen (−)</div>
                  <div className="text-xs font-semibold text-slate-600">
                    {computed.kitchenItems.length > 0
                      ? `Auto sum of ${computed.kitchenItems.length} Kitchen entries`
                      : 'Auto from Kitchen Details & Expenses'}
                  </div>
                </div>
                <div
                  data-testid="daily-hisab-kitchen"
                  className="col-span-5 text-right text-base lg:text-lg font-mono font-black tabular-nums px-2 py-1 text-rose-700"
                >
                  − {fmtMoney(hisab.kitchen)}
                </div>
              </div>

              {/* 13. Re Cash (=) */}
              <div className="grid grid-cols-12 items-center px-3.5 py-3.5 lg:px-4 bg-gradient-to-r from-amber-400 to-yellow-400 text-slate-950 gap-2">
                <div className="col-span-1 font-black">13.</div>
                <div className="col-span-6">
                  <div className="font-black text-base lg:text-lg">Re Cash (=)</div>
                  <div className="text-xs font-bold text-slate-900/80">
                    Total Cash − Pur − Credit − Easypaisa Paid − Bank Paid − Exp − Kitchen
                  </div>
                </div>
                <div
                  data-testid="daily-hisab-re-cash"
                  className="col-span-5 text-right font-mono font-black text-lg lg:text-xl tabular-nums px-2"
                >
                  Rs. {fmtMoney(hisab.reCash)}
                </div>
              </div>

              {/* 14. P Cash */}
              <div className="grid grid-cols-12 items-center px-3.5 py-3 lg:px-4 bg-slate-50 gap-2">
                <div className="col-span-1 font-black text-amber-700">14.</div>
                <div className="col-span-6">
                  <div className="font-bold text-slate-900">P Cash</div>
                  <div className="text-xs font-semibold text-amber-800">
                    Manual physical cash · Next day Opening Cash
                  </div>
                </div>
                <div className="col-span-5">
                  <input
                    type="number"
                    step="any"
                    min="0"
                    aria-label="P Cash"
                    data-testid="daily-hisab-p-cash"
                    readOnly={isCurrentDateLocked}
                    disabled={isCurrentDateLocked}
                    value={dayRecord.pCash ?? ''}
                    placeholder="Enter counted cash"
                    onChange={(e) => {
                      if (!requireSelectedDateEditable()) return;
                      const raw = e.target.value.trim();
                      const val = raw === '' ? undefined : Math.max(0, parseNumInput(raw));
                      updateCurrentDay((day) => ({ ...day, pCash: val }));
                    }}
                    className={`w-full h-10 lg:h-11 text-right text-base lg:text-lg font-mono font-black tabular-nums px-3 rounded-xl border-2 border-amber-400 bg-white text-slate-900 focus:outline-none focus:border-amber-600 ${
                      isCurrentDateLocked ? 'opacity-75 cursor-not-allowed bg-slate-100' : ''
                    }`}
                  />
                </div>
              </div>

              {/* 15. Extra (=) */}
              <div className="grid grid-cols-12 items-center px-3.5 py-3.5 lg:px-4 bg-white gap-2">
                <div className="col-span-1 font-black text-amber-700">15.</div>
                <div className="col-span-6">
                  <div className="font-black text-base text-slate-900">Extra (=)</div>
                  <div className="text-xs font-semibold text-slate-500">
                    {hisab.hasPCashEntered
                      ? `P Cash (${fmtMoney(hisab.pCash)}) − Re Cash (${fmtMoney(hisab.reCash)})`
                      : 'Enter P Cash above to compute Extra'}
                  </div>
                </div>
                <div
                  data-testid="daily-hisab-extra"
                  className={`col-span-5 text-right font-mono font-black text-lg lg:text-xl tabular-nums px-2 ${
                    !hisab.hasPCashEntered
                      ? 'text-slate-400'
                      : hisab.extra >= 0
                      ? 'text-emerald-700'
                      : 'text-rose-700'
                  }`}
                >
                  {hisab.hasPCashEntered ? `Rs. ${hisab.extra > 0 ? '+' : ''}${fmtMoney(hisab.extra)}` : 'Rs. 0'}
                </div>
              </div>
            </div>
          </section>

          {/* PURCHASE DETAILS */}
          <section
            data-testid="section-purchase-details"
            className="lg:col-span-6 bg-white border-2 border-amber-400/75 rounded-2xl overflow-hidden shadow-md flex flex-col"
          >
            <div className="bg-gradient-to-r from-amber-50 via-white to-amber-50 border-b border-amber-300 px-4 py-3 lg:px-5 lg:py-3.5 flex items-center justify-between gap-2">
              <h2 className="text-base lg:text-lg font-black uppercase tracking-wide text-slate-900">
                2. Purchase Details
              </h2>
              <span className="text-xs lg:text-sm font-mono font-black tabular-nums bg-rose-50 text-rose-700 border border-rose-300 px-3 py-1 rounded-lg">
                Total: Rs. {fmtMoney(hisab.purchaseTotal)}
              </span>
            </div>

            <div
              onWheel={handleHorizontalWheelScroll}
              className="overflow-x-auto overflow-y-auto max-h-[460px] hisab-scrollbar-visible"
            >
              <table className="w-full min-w-[560px] text-xs lg:text-sm">
                <thead className="sticky top-0 z-10 bg-slate-100 border-b border-slate-200 text-slate-700 font-black">
                  <tr>
                    <th className="text-left px-3.5 py-2.5">Supplier / Bill</th>
                    <th className="text-left px-3 py-2.5">Payment Method / Split</th>
                    <th className="text-right px-3.5 py-2.5 text-rose-700">Amount</th>
                    <th className="w-24 px-2 py-2.5 text-center">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {computed.purchaseItems.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-4 py-7 text-center text-slate-500 font-semibold">
                        No purchases recorded for {computed.formattedDate}. Add supplier entry below.
                      </td>
                    </tr>
                  ) : (
                    computed.purchaseItems.map((item) => (
                      <tr key={item.id} className="hover:bg-amber-50/40">
                        <td className="px-3.5 py-2.5 font-bold text-slate-900">
                          <div>{item.supplierName}</div>
                          <div className="text-[11px] text-slate-500 font-semibold">
                            {computed.formattedDate}
                            {item.invoiceNo ? ` · #${item.invoiceNo}` : ''}
                            {item.notes ? ` · ${item.notes}` : ''}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-xs font-semibold text-amber-800">
                          {item.paymentLabel}
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-mono font-black tabular-nums text-rose-700">
                          − {fmtMoney(item.amount)}
                        </td>
                        <td className="px-2 py-2.5 text-center">
                          {isCurrentDateLocked ? (
                            <span className="text-xs font-bold text-slate-400">Locked</span>
                          ) : (
                            <div className="inline-flex items-center gap-1">
                              {item.source === 'manual' && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setEditingRow({
                                      kind: 'purchase',
                                      id: item.id,
                                      supplierName: item.supplierName,
                                      amount: String(item.amount),
                                      paymentMethod: item.rawManual?.paymentMethod || 'cash',
                                      notes: item.rawManual?.notes || '',
                                    })
                                  }
                                  title="Edit row"
                                  className="p-1.5 rounded-lg text-amber-700 hover:bg-amber-100 cursor-pointer"
                                >
                                  <Edit3 className="w-4 h-4" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handleOpenSplitEditor(item)}
                                title={`Edit payment split (Cash / ${easypaisaLabel} / ${bankLabel} / Credit)`}
                                className="p-1.5 rounded-lg text-blue-700 hover:bg-blue-50 cursor-pointer"
                              >
                                <Split className="w-4 h-4" />
                              </button>
                              {item.source === 'manual' && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPendingDeleteAction({
                                      title: 'Delete Purchase Entry',
                                      description: `Delete purchase from "${item.supplierName}" (Rs. ${fmtMoney(item.amount)})?`,
                                      onConfirm: () =>
                                        updateCurrentDay((day) => ({
                                          ...day,
                                          manualPurchases: day.manualPurchases.filter((x) => x.id !== item.id),
                                        })),
                                    })
                                  }
                                  title="Delete row"
                                  className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <form onSubmit={handleAddManualPurchase} className="p-4 bg-slate-50 border-t border-slate-200 space-y-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                <input
                  type="text"
                  list="details-suppliers-list"
                  placeholder="Supplier Name"
                  disabled={isCurrentDateLocked}
                  value={purSupplier}
                  onChange={(e) => setPurSupplier(e.target.value)}
                  className="sm:col-span-5 h-10 lg:h-11 px-3 rounded-xl border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 text-xs lg:text-sm font-semibold disabled:opacity-60"
                />
                <datalist id="details-suppliers-list">
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.name} />
                  ))}
                </datalist>

                <select
                  aria-label="Purchase Payment Method"
                  disabled={isCurrentDateLocked}
                  value={purMethod}
                  onChange={(e) => setPurMethod(e.target.value)}
                  className="sm:col-span-4 h-10 lg:h-11 px-2.5 rounded-xl border border-slate-300 bg-white text-slate-900 text-xs lg:text-sm font-bold disabled:opacity-60"
                >
                  <option value="cash">Cash</option>
                  {store.accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                  <option value="credit">Credit (Unpaid)</option>
                  <option value="split">Split (Cash + Acct + Credit)</option>
                </select>

                {purMethod !== 'split' ? (
                  <input
                    type="number"
                    step="any"
                    min="0"
                    placeholder="Amount"
                    disabled={isCurrentDateLocked}
                    value={purAmount}
                    onChange={(e) => setPurAmount(e.target.value)}
                    className="sm:col-span-3 h-10 lg:h-11 px-3 rounded-xl border border-rose-300 bg-white text-rose-700 placeholder:text-slate-400 text-xs lg:text-sm font-black text-right tabular-nums disabled:opacity-60"
                  />
                ) : (
                  <div className="sm:col-span-3 h-10 lg:h-11 text-xs font-bold text-amber-700 flex items-center justify-end">
                    Split Mode Active
                  </div>
                )}
              </div>

              {purMethod === 'split' && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 bg-white p-2.5 rounded-xl border border-amber-300">
                  <input
                    type="number"
                    step="any"
                    min="0"
                    placeholder="Cash Rs."
                    disabled={isCurrentDateLocked}
                    value={purSplitCash}
                    onChange={(e) => setPurSplitCash(e.target.value)}
                    className="h-10 px-2.5 rounded-lg border border-slate-300 bg-slate-50 text-slate-900 text-xs font-bold tabular-nums disabled:opacity-60"
                  />
                  <select
                    disabled={isCurrentDateLocked}
                    value={purSplitAccountId}
                    onChange={(e) => setPurSplitAccountId(e.target.value)}
                    className="h-10 px-2.5 rounded-lg border border-slate-300 bg-slate-50 text-slate-900 text-xs font-bold disabled:opacity-60"
                  >
                    {store.accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    placeholder="Acct Rs."
                    disabled={isCurrentDateLocked}
                    value={purSplitAccountAmt}
                    onChange={(e) => setPurSplitAccountAmt(e.target.value)}
                    className="h-10 px-2.5 rounded-lg border border-slate-300 bg-slate-50 text-slate-900 text-xs font-bold tabular-nums disabled:opacity-60"
                  />
                  <input
                    type="number"
                    step="any"
                    min="0"
                    placeholder="Credit Rs."
                    disabled={isCurrentDateLocked}
                    value={purSplitCredit}
                    onChange={(e) => setPurSplitCredit(e.target.value)}
                    className="h-10 px-2.5 rounded-lg border border-slate-300 bg-slate-50 text-slate-900 text-xs font-bold tabular-nums disabled:opacity-60"
                  />
                </div>
              )}

              <div className="flex items-center gap-2.5">
                <input
                  type="text"
                  placeholder="Optional note / bill #"
                  disabled={isCurrentDateLocked}
                  value={purNotes}
                  onChange={(e) => setPurNotes(e.target.value)}
                  className="flex-1 h-10 lg:h-11 px-3 rounded-xl border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 text-xs lg:text-sm disabled:opacity-60"
                />
                <button
                  type="submit"
                  disabled={isCurrentDateLocked}
                  className="h-10 lg:h-11 px-4 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs lg:text-sm font-black flex items-center gap-1.5 cursor-pointer shrink-0 disabled:opacity-50 disabled:cursor-not-allowed shadow-xs"
                >
                  <Plus className="w-4 h-4" /> Add Supplier
                </button>
              </div>
            </form>
          </section>
        </div>

        {/* ================================================================= */}
        {/* BANK RECEIVED (+) & EASYPAISA RECEIVED (+) CASH WITHDRAWAL LOGS   */}
        {/* ================================================================= */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
          {/* BANK RECEIVED (+) DETAILS */}
          <section
            data-testid="section-bank-recovery-details"
            className="bg-white border-2 border-amber-400/75 rounded-2xl overflow-hidden shadow-md"
          >
            <div className="bg-gradient-to-r from-amber-50 via-white to-amber-50 border-b border-amber-300 px-4 py-3 lg:px-5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <Landmark className="w-5 h-5 text-amber-700 shrink-0" />
                <div>
                  <h2 className="text-sm lg:text-base font-black text-slate-900 uppercase flex items-center gap-1.5">
                    <span>Bank Received (+) Details · {bankLabel}</span>
                    <button
                      type="button"
                      onClick={() => setRenameTarget({ id: 'bank', name: bankLabel })}
                      title="Rename Bank Account"
                      className="p-1 rounded bg-white hover:bg-amber-100 text-amber-700 border border-amber-300 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                  </h2>
                  <p className="text-xs text-slate-600 font-semibold">
                    Withdrawn from {bankLabel} → Physical Cash (− {bankLabel} Ledger · + Total Cash)
                  </p>
                </div>
              </div>
              <span className="text-xs lg:text-sm font-mono font-black bg-emerald-50 text-emerald-700 border border-emerald-300 px-3 py-1 rounded-lg">
                Total: + Rs. {fmtMoney(hisab.bankRecovery)}
              </span>
            </div>
            <div
              onWheel={handleHorizontalWheelScroll}
              className="overflow-x-auto overflow-y-auto max-h-[380px] hisab-scrollbar-visible"
            >
              <table className="w-full min-w-[520px] text-xs lg:text-sm">
                <thead className="sticky top-0 z-10 bg-slate-100 text-slate-700 border-b border-slate-200 font-black">
                  <tr>
                    <th className="text-left px-3.5 py-2.5">Date / Time</th>
                    <th className="text-left px-3.5 py-2.5">Details</th>
                    <th className="text-right px-3.5 py-2.5 text-emerald-700">Amount</th>
                    <th className="w-16 px-2 py-2.5 text-center">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {computed.bankCashReceivedItems.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-4 py-6 text-center text-slate-500 font-semibold">
                        No {bankLabel} cash withdrawal entries on {computed.formattedDate}.
                      </td>
                    </tr>
                  ) : (
                    computed.bankCashReceivedItems.map((item) => (
                      <tr key={item.id} className="hover:bg-amber-50/40">
                        <td className="px-3.5 py-2.5 whitespace-nowrap">
                          <div className="font-mono text-slate-900 font-semibold">{item.formattedDate}</div>
                          <div className="text-[11px] font-mono text-slate-500">{item.formattedTime}</div>
                        </td>
                        <td className="px-3.5 py-2.5 text-slate-900">
                          <div className="font-bold">{item.details}</div>
                          <div className="text-[11px] text-slate-500 font-semibold">
                            {item.accountName} → Cash Drawer · Staff: {item.staffName}
                          </div>
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-mono font-black text-emerald-700 tabular-nums">
                          + Rs. {fmtMoney(item.amount)}
                        </td>
                        <td className="px-2 py-2.5 text-center">
                          {isCurrentDateLocked ? (
                            <span className="text-xs font-bold text-slate-400">Locked</span>
                          ) : (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  if (item.sourceKind === 'ledger_tx' && item.rawManual) {
                                    setEditingRow({
                                      kind: 'account_tx',
                                      id: item.rawManual.id,
                                      accountId: item.rawManual.accountId,
                                      details: item.rawManual.details,
                                      received: String(item.rawManual.received || ''),
                                      paid: String(item.rawManual.paid || ''),
                                    });
                                  } else if (item.rawTransfer) {
                                    setEditingRow({
                                      kind: 'transfer',
                                      id: item.id,
                                      fromAccountId: item.rawTransfer.fromAccountId,
                                      toAccountId: item.rawTransfer.toAccountId,
                                      details: item.details,
                                      amount: String(item.amount),
                                    });
                                  }
                                }}
                                title="Edit Bank Received entry"
                                className="p-1.5 text-amber-700 hover:bg-amber-100 rounded-lg cursor-pointer"
                              >
                                <Edit3 className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setPendingDeleteAction({
                                    title: 'Delete Bank Received Entry',
                                    description: `Delete "${item.details}" (Rs. ${fmtMoney(item.amount)})? This will restore Rs. ${fmtMoney(item.amount)} to ${bankLabel} Ledger and deduct it from Total Cash.`,
                                    onConfirm: () =>
                                      updateCurrentDay((day) => {
                                        if (item.sourceKind === 'ledger_tx' && item.rawManual) {
                                          return {
                                            ...day,
                                            accountTransactions: (day.accountTransactions || [])
                                              .map((tx) =>
                                                tx.id === item.rawManual!.id ? { ...tx, received: 0 } : tx
                                              )
                                              .filter((tx) => Number(tx.paid) > 0 || Number(tx.received) > 0),
                                            legacyBankReceivedMigrated: true,
                                          };
                                        }
                                        return {
                                          ...day,
                                          transfers: (day.transfers || []).filter((t) => t.id !== item.id),
                                          legacyBankReceivedMigrated: true,
                                        };
                                      }),
                                  })
                                }
                                title="Delete Bank Received entry"
                                className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            {hisab.bankAccountInflows > 0 && (
              <div className="px-4 py-2 bg-amber-50/60 border-t border-amber-200 text-xs font-semibold text-amber-900">
                Direct {bankLabel} POS/Recovery/Paid deposits credited inside Section 7 ({bankLabel} Details): Rs. {fmtMoney(hisab.bankAccountInflows)}
              </div>
            )}
            <form
              onSubmit={(e) => handleAddAccountCashReceivedEntry('bank', e)}
              className="p-4 bg-slate-50 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-12 gap-2.5"
            >
              <input
                type="text"
                placeholder={`${bankLabel} withdrawal details`}
                disabled={isCurrentDateLocked}
                value={bankReceivedDetailsInput}
                onChange={(e) => setBankReceivedDetailsInput(e.target.value)}
                className="sm:col-span-6 h-10 lg:h-11 px-3 rounded-xl border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 text-xs lg:text-sm font-semibold disabled:opacity-60"
              />
              <input
                type="number"
                step="any"
                min="0"
                placeholder="Amount"
                data-testid="bank-received-add-amount"
                disabled={isCurrentDateLocked}
                value={bankReceivedAmtInput}
                onChange={(e) => setBankReceivedAmtInput(e.target.value)}
                className="sm:col-span-3 h-10 lg:h-11 px-3 rounded-xl border border-emerald-400 bg-white text-emerald-700 placeholder:text-slate-400 text-xs lg:text-sm font-black text-right tabular-nums disabled:opacity-60"
              />
              <button
                type="submit"
                data-testid="bank-received-add-submit"
                disabled={isCurrentDateLocked}
                className="sm:col-span-3 h-10 lg:h-11 px-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs lg:text-sm font-black flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shadow-xs"
              >
                <Plus className="w-4 h-4" /> Add
              </button>
            </form>
          </section>

          {/* EASYPAISA RECEIVED (+) DETAILS */}
          <section
            data-testid="section-easypaisa-received-details"
            className="bg-white border-2 border-amber-400/75 rounded-2xl overflow-hidden shadow-md"
          >
            <div className="bg-gradient-to-r from-amber-50 via-white to-amber-50 border-b border-amber-300 px-4 py-3 lg:px-5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <Wallet className="w-5 h-5 text-amber-700 shrink-0" />
                <div>
                  <h2 className="text-sm lg:text-base font-black text-slate-900 uppercase flex items-center gap-1.5">
                    <span>Easypaisa Received (+) Details · {easypaisaLabel}</span>
                    <button
                      type="button"
                      onClick={() => setRenameTarget({ id: 'easypaisa', name: easypaisaLabel })}
                      title="Rename Wallet (e.g. Easypaisa, JazzCash, Mobile Wallet)"
                      className="p-1 rounded bg-white hover:bg-amber-100 text-amber-700 border border-amber-300 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                  </h2>
                  <p className="text-xs text-slate-600 font-semibold">
                    Withdrawn from {easypaisaLabel} → Physical Cash (− {easypaisaLabel} Ledger · + Total Cash)
                  </p>
                </div>
              </div>
              <span className="text-xs lg:text-sm font-mono font-black bg-emerald-50 text-emerald-700 border border-emerald-300 px-3 py-1 rounded-lg">
                Total: + Rs. {fmtMoney(hisab.easypaisaReceived)}
              </span>
            </div>
            <div
              onWheel={handleHorizontalWheelScroll}
              className="overflow-x-auto overflow-y-auto max-h-[380px] hisab-scrollbar-visible"
            >
              <table className="w-full min-w-[520px] text-xs lg:text-sm">
                <thead className="sticky top-0 z-10 bg-slate-100 text-slate-700 border-b border-slate-200 font-black">
                  <tr>
                    <th className="text-left px-3.5 py-2.5">Date / Time</th>
                    <th className="text-left px-3.5 py-2.5">Details</th>
                    <th className="text-right px-3.5 py-2.5 text-emerald-700">Amount</th>
                    <th className="w-16 px-2 py-2.5 text-center">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {computed.easypaisaCashReceivedItems.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-4 py-6 text-center text-slate-500 font-semibold">
                        No {easypaisaLabel} cash withdrawal entries on {computed.formattedDate}.
                      </td>
                    </tr>
                  ) : (
                    computed.easypaisaCashReceivedItems.map((item) => (
                      <tr key={item.id} className="hover:bg-amber-50/40">
                        <td className="px-3.5 py-2.5 whitespace-nowrap">
                          <div className="font-mono text-slate-900 font-semibold">{item.formattedDate}</div>
                          <div className="text-[11px] font-mono text-slate-500">{item.formattedTime}</div>
                        </td>
                        <td className="px-3.5 py-2.5 text-slate-900">
                          <div className="font-bold">{item.details}</div>
                          <div className="text-[11px] text-slate-500 font-semibold">
                            {item.accountName} → Cash Drawer · Staff: {item.staffName}
                          </div>
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-mono font-black text-emerald-700 tabular-nums">
                          + Rs. {fmtMoney(item.amount)}
                        </td>
                        <td className="px-2 py-2.5 text-center">
                          {isCurrentDateLocked ? (
                            <span className="text-xs font-bold text-slate-400">Locked</span>
                          ) : (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  if (item.sourceKind === 'ledger_tx' && item.rawManual) {
                                    setEditingRow({
                                      kind: 'account_tx',
                                      id: item.rawManual.id,
                                      accountId: item.rawManual.accountId,
                                      details: item.rawManual.details,
                                      received: String(item.rawManual.received || ''),
                                      paid: String(item.rawManual.paid || ''),
                                    });
                                  } else if (item.rawTransfer) {
                                    setEditingRow({
                                      kind: 'transfer',
                                      id: item.id,
                                      fromAccountId: item.rawTransfer.fromAccountId,
                                      toAccountId: item.rawTransfer.toAccountId,
                                      details: item.details,
                                      amount: String(item.amount),
                                    });
                                  }
                                }}
                                title="Edit Easypaisa Received entry"
                                className="p-1.5 text-amber-700 hover:bg-amber-100 rounded-lg cursor-pointer"
                              >
                                <Edit3 className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setPendingDeleteAction({
                                    title: 'Delete Easypaisa Received Entry',
                                    description: `Delete "${item.details}" (Rs. ${fmtMoney(item.amount)})? This will restore Rs. ${fmtMoney(item.amount)} to ${easypaisaLabel} Ledger and deduct it from Total Cash.`,
                                    onConfirm: () =>
                                      updateCurrentDay((day) => {
                                        if (item.sourceKind === 'ledger_tx' && item.rawManual) {
                                          return {
                                            ...day,
                                            accountTransactions: (day.accountTransactions || [])
                                              .map((tx) =>
                                                tx.id === item.rawManual!.id ? { ...tx, received: 0 } : tx
                                              )
                                              .filter((tx) => Number(tx.paid) > 0 || Number(tx.received) > 0),
                                            legacyEasypaisaReceivedMigrated: true,
                                          };
                                        }
                                        return {
                                          ...day,
                                          transfers: (day.transfers || []).filter((t) => t.id !== item.id),
                                          legacyEasypaisaReceivedMigrated: true,
                                        };
                                      }),
                                  })
                                }
                                title="Delete Easypaisa Received entry"
                                className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            {hisab.easypaisaAccountInflows > 0 && (
              <div className="px-4 py-2 bg-amber-50/60 border-t border-amber-200 text-xs font-semibold text-amber-900">
                Direct {easypaisaLabel} POS/Recovery deposits credited inside Section 6 ({easypaisaLabel} Details): Rs. {fmtMoney(hisab.easypaisaAccountInflows)}
              </div>
            )}
            <form
              onSubmit={(e) => handleAddAccountCashReceivedEntry('easypaisa', e)}
              className="p-4 bg-slate-50 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-12 gap-2.5"
            >
              <input
                type="text"
                placeholder={`${easypaisaLabel} withdrawal details`}
                disabled={isCurrentDateLocked}
                value={epReceivedDetailsInput}
                onChange={(e) => setEpReceivedDetailsInput(e.target.value)}
                className="sm:col-span-6 h-10 lg:h-11 px-3 rounded-xl border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 text-xs lg:text-sm font-semibold disabled:opacity-60"
              />
              <input
                type="number"
                step="any"
                min="0"
                placeholder="Amount"
                data-testid="easypaisa-received-add-amount"
                disabled={isCurrentDateLocked}
                value={epReceivedAmtInput}
                onChange={(e) => setEpReceivedAmtInput(e.target.value)}
                className="sm:col-span-3 h-10 lg:h-11 px-3 rounded-xl border border-emerald-400 bg-white text-emerald-700 placeholder:text-slate-400 text-xs lg:text-sm font-black text-right tabular-nums disabled:opacity-60"
              />
              <button
                type="submit"
                data-testid="easypaisa-received-add-submit"
                disabled={isCurrentDateLocked}
                className="sm:col-span-3 h-10 lg:h-11 px-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs lg:text-sm font-black flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shadow-xs"
              >
                <Plus className="w-4 h-4" /> Add
              </button>
            </form>
          </section>
        </div>

        {/* ================================================================= */}
        {/* SECTION 1: DAILY SALE DETAILS (AUTO-SYNCED FROM SALE APP)         */}
        {/* ================================================================= */}
        <section
          data-testid="section-daily-sale-details"
          className="bg-white border-2 border-amber-400/75 rounded-2xl overflow-hidden shadow-md"
        >
          <div className="bg-gradient-to-r from-amber-50 via-white to-amber-50 border-b border-amber-300 px-4 py-3 lg:px-5 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base lg:text-lg font-black uppercase tracking-wide text-slate-900">
              1. Daily Sale Details (Sale App Records)
            </h2>
            <div className="flex flex-wrap items-center gap-2.5 text-xs lg:text-sm font-mono font-black tabular-nums">
              <span className="bg-slate-100 text-slate-800 border border-slate-300 px-3 py-1 rounded-lg">
                Invoices: {computed.saleDetailItems.length}
              </span>
              <span className="bg-emerald-50 text-emerald-700 border border-emerald-300 px-3 py-1 rounded-lg">
                Auto Total: + Rs. {fmtMoney(hisab.todaySaleAuto)}
              </span>
            </div>
          </div>

          <div
            onWheel={handleHorizontalWheelScroll}
            className="overflow-x-auto overflow-y-auto max-h-[420px] hisab-scrollbar-visible"
          >
            <table className="w-full min-w-[680px] text-xs lg:text-sm">
              <thead className="sticky top-0 z-10 bg-slate-100 border-b border-slate-200 text-slate-700 font-black">
                <tr>
                  <th className="text-left px-4 py-2.5">Date / Time</th>
                  <th className="text-left px-4 py-2.5">Invoice #</th>
                  <th className="text-left px-4 py-2.5">Customer</th>
                  <th className="text-left px-4 py-2.5">Description</th>
                  <th className="text-left px-4 py-2.5">Payment Method</th>
                  <th className="text-right px-4 py-2.5 text-emerald-700">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {computed.saleDetailItems.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-7 text-center text-slate-500 font-semibold">
                      No completed sales recorded in Sale App for {computed.formattedDate}. (Held, cancelled &amp; void bills are automatically excluded.)
                    </td>
                  </tr>
                ) : (
                  computed.saleDetailItems.map((sale) => (
                    <tr key={sale.invoiceNumber} className="hover:bg-amber-50/40">
                      <td className="px-4 py-2.5 text-slate-600 font-semibold whitespace-nowrap">
                        {sale.dateTime}
                      </td>
                      <td className="px-4 py-2.5 font-black text-amber-800 whitespace-nowrap">
                        #{sale.invoiceNumber}
                      </td>
                      <td className="px-4 py-2.5 font-bold text-slate-900">{sale.customerName}</td>
                      <td className="px-4 py-2.5 text-slate-700">{sale.description}</td>
                      <td className="px-4 py-2.5 font-bold text-slate-800">{sale.paymentLabel}</td>
                      <td className="px-4 py-2.5 text-right font-mono font-black tabular-nums text-emerald-700">
                        + Rs. {fmtMoney(sale.amount)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* ================================================================= */}
        {/* ROW 2: 3. QARZ + 4. KARAZ RECEIVE + 5. EXPENSES DETAILS           */}
        {/* ================================================================= */}
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5 items-start">
          {/* 3. QARZ / CREDIT DETAILS */}
          <section
            data-testid="section-qarz"
            className="bg-white border-2 border-amber-400/75 rounded-2xl overflow-hidden shadow-md flex flex-col"
          >
            <div className="bg-gradient-to-r from-amber-50 via-white to-amber-50 border-b border-amber-300 px-4 py-3 flex items-center justify-between gap-2">
              <h2 className="text-base lg:text-lg font-black uppercase tracking-wide text-slate-900">
                3. Qarz / Credit Details
              </h2>
              <span className="text-xs lg:text-sm font-mono font-black tabular-nums bg-rose-50 text-rose-700 border border-rose-300 px-3 py-1 rounded-lg">
                Total: Rs. {fmtMoney(hisab.creditTodayTotal)}
              </span>
            </div>

            <div
              onWheel={handleHorizontalWheelScroll}
              className="overflow-x-auto overflow-y-auto max-h-[380px] hisab-scrollbar-visible"
            >
              <table className="w-full min-w-[440px] text-xs lg:text-sm">
                <thead className="sticky top-0 z-10 bg-slate-100 border-b border-slate-200 text-slate-700 font-black">
                  <tr>
                    <th className="text-left px-3.5 py-2.5">Customer / Details</th>
                    <th className="text-right px-3.5 py-2.5 text-rose-700">Credit</th>
                    <th className="w-16 px-2 py-2.5 text-center">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {computed.qarzItems.length === 0 ? (
                    <tr>
                      <td colSpan={3} className="px-4 py-6 text-center text-slate-500 font-semibold">
                        No credit given on {computed.formattedDate}.
                      </td>
                    </tr>
                  ) : (
                    computed.qarzItems.map((q) => (
                      <tr key={q.id} className="hover:bg-amber-50/40">
                        <td className="px-3.5 py-2.5">
                          <div className="font-bold text-slate-900 flex flex-wrap items-center gap-1.5">
                            <span>{q.customerName}</span>
                            {q.customerDisplayId && (
                              <span className="font-mono text-[11px] text-amber-800 bg-amber-100 border border-amber-300 px-1.5 py-0.5 rounded">
                                {q.customerDisplayId}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500 font-semibold">
                            {computed.formattedDate}
                            {q.time && q.time !== '-' ? ` · ${q.time}` : ''}
                            {q.createdBy ? ` · ${q.createdBy}` : ''} · {q.details}{' '}
                            {q.source !== 'manual' ? '(Auto Sync)' : ''}
                          </div>
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-mono font-black tabular-nums text-rose-700">
                          − {fmtMoney(q.amount)}
                        </td>
                        <td className="px-2 py-2.5 text-center">
                          {isCurrentDateLocked ? (
                            <span className="text-xs font-bold text-slate-400">Locked</span>
                          ) : (q.source === 'manual' || (q.source === 'auto_ledger' && Boolean(onSaveLedgerEntry && onDeleteLedgerEntry))) && (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() =>
                                  setEditingRow({
                                    kind: 'qarz',
                                    id: q.id,
                                    source: q.source === 'auto_ledger' ? 'auto_ledger' : 'manual',
                                    ledgerId: q.source === 'auto_ledger' ? q.id.replace(/^auto-led-/, '') : undefined,
                                    customerName: q.customerName,
                                    details: q.source === 'auto_ledger' ? q.details : q.rawManual?.details || '',
                                    amount: String(q.amount),
                                  })
                                }
                                title="Edit Qarz"
                                className="p-1.5 text-amber-700 hover:bg-amber-100 rounded-lg cursor-pointer"
                              >
                                <Edit3 className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setPendingDeleteAction({
                                    title: 'Delete Qarz Entry',
                                    description: `Delete Qarz entry for "${q.customerName}" (Rs. ${fmtMoney(q.amount)})?`,
                                    onConfirm: () => {
                                      if (!requireSelectedDateEditable()) return;
                                      if (q.source === 'auto_ledger' && onDeleteLedgerEntry) {
                                        onDeleteLedgerEntry(q.id.replace(/^auto-led-/, ''));
                                      } else {
                                        updateCurrentDay((day) => ({
                                          ...day,
                                          manualQarz: day.manualQarz.filter((x) => x.id !== q.id),
                                        }));
                                      }
                                    },
                                  })
                                }
                                title="Delete Qarz"
                                className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <form onSubmit={handleAddQarz} className="p-4 bg-slate-50 border-t border-slate-200 space-y-2.5 relative">
              {selectedQarzCustomerObj && (
                <div className="flex items-center justify-between gap-2 bg-amber-100 border border-amber-300 rounded-xl px-3 py-1.5 text-xs">
                  <span className="font-bold text-amber-900 truncate">
                    Selected: {selectedQarzCustomerObj.name} ({selectedQarzCustomerObj.displayId}) · Prev: Rs. {fmtMoney(selectedQarzCustomerObj.remainingBalance)}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedQarzCustomerId(null);
                      setQarzCustomer('');
                    }}
                    className="text-amber-800 font-black cursor-pointer shrink-0"
                  >
                    Clear
                  </button>
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 relative">
                <div className="sm:col-span-5 relative">
                  <input
                    type="text"
                    placeholder="Customer Name"
                    disabled={isCurrentDateLocked}
                    value={qarzCustomer}
                    onFocus={() => setQarzDropdownOpen(true)}
                    onBlur={() => setTimeout(() => setQarzDropdownOpen(false), 180)}
                    onChange={(e) => {
                      setQarzCustomer(e.target.value);
                      setSelectedQarzCustomerId(null);
                      setQarzDropdownOpen(true);
                    }}
                    className="w-full h-10 lg:h-11 px-3 rounded-xl border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 text-xs lg:text-sm font-semibold disabled:opacity-60"
                  />
                  {!isCurrentDateLocked && qarzDropdownOpen && qarzCustomerMatches.length > 0 && (
                    <div className="absolute left-0 right-0 bottom-full mb-1 z-30 max-h-52 overflow-y-auto bg-white border-2 border-amber-400 rounded-xl shadow-2xl divide-y divide-slate-200">
                      {qarzCustomerMatches.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onMouseDown={(ev) => {
                            ev.preventDefault();
                            setSelectedQarzCustomerId(c.id);
                            setQarzCustomer(c.name);
                            setQarzDropdownOpen(false);
                          }}
                          className="w-full text-left px-3 py-2.5 hover:bg-amber-50 cursor-pointer text-xs"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-slate-900 truncate">
                              {c.name}{' '}
                              <span className="font-mono text-amber-700">({c.displayId})</span>
                            </span>
                            <span className="font-mono font-bold text-rose-700 shrink-0">
                              Rs. {fmtMoney(c.remainingBalance)}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500 font-mono truncate">
                            {c.phone || 'No mobile'} {c.address ? `· ${c.address}` : ''}
                            {duplicateCustomerNames.has(c.name.trim().toLowerCase()) ? ' · Verify ID' : ''}
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <input
                  type="text"
                  placeholder="Details (optional)"
                  disabled={isCurrentDateLocked}
                  value={qarzDetails}
                  onChange={(e) => setQarzDetails(e.target.value)}
                  className="sm:col-span-4 h-10 lg:h-11 px-3 rounded-xl border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 text-xs lg:text-sm disabled:opacity-60"
                />
                <input
                  type="number"
                  step="any"
                  min="0"
                  placeholder="Amount"
                  disabled={isCurrentDateLocked}
                  value={qarzAmount}
                  onChange={(e) => setQarzAmount(e.target.value)}
                  className="sm:col-span-3 h-10 lg:h-11 px-3 rounded-xl border border-rose-300 bg-white text-rose-700 placeholder:text-slate-400 text-xs lg:text-sm font-black text-right tabular-nums disabled:opacity-60"
                />
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  disabled={isCurrentDateLocked}
                  className="flex-1 h-10 lg:h-11 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs lg:text-sm font-black flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shadow-xs"
                >
                  <Plus className="w-4 h-4" /> Add Qarz Entry
                </button>
                {onSaveCustomer && (
                  <button
                    type="button"
                    disabled={isCurrentDateLocked}
                    onClick={() => {
                      if (!requireSelectedDateEditable()) return;
                      setQuickNewCustName(qarzCustomer.trim());
                      setQuickNewCustPhone('');
                      setQuickNewCustAddress('');
                      setQuickNewCustomerTarget('qarz');
                    }}
                    className="h-10 lg:h-11 px-3 rounded-xl border border-amber-400 bg-white hover:bg-amber-50 text-amber-800 text-xs font-bold cursor-pointer shrink-0 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    + Customer
                  </button>
                )}
              </div>
            </form>
          </section>

          {/* 4. KARAZ RECEIVE DETAILS */}
          <section
            data-testid="section-karaz-receive"
            className="bg-white border-2 border-amber-400/75 rounded-2xl overflow-hidden shadow-md flex flex-col"
          >
            <div className="bg-gradient-to-r from-amber-50 via-white to-amber-50 border-b border-amber-300 px-4 py-3 flex items-center justify-between gap-2">
              <h2 className="text-base lg:text-lg font-black uppercase tracking-wide text-slate-900">
                4. Karaz Receive Details
              </h2>
              <span className="text-xs lg:text-sm font-mono font-black tabular-nums bg-emerald-50 text-emerald-700 border border-emerald-300 px-3 py-1 rounded-lg">
                Cash: + Rs. {fmtMoney(hisab.creditReceive)}
              </span>
            </div>

            <div
              onWheel={handleHorizontalWheelScroll}
              className="overflow-x-auto overflow-y-auto max-h-[380px] hisab-scrollbar-visible"
            >
              <table className="w-full min-w-[460px] text-xs lg:text-sm">
                <thead className="sticky top-0 z-10 bg-slate-100 border-b border-slate-200 text-slate-700 font-black">
                  <tr>
                    <th className="text-left px-3.5 py-2.5">Customer</th>
                    <th className="text-left px-2.5 py-2.5">Account</th>
                    <th className="text-right px-3.5 py-2.5 text-emerald-700">Received</th>
                    <th className="w-16 px-2 py-2.5 text-center">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {computed.karazReceiveItems.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-4 py-6 text-center text-slate-500 font-semibold">
                        No credit recoveries on {computed.formattedDate}.
                      </td>
                    </tr>
                  ) : (
                    computed.karazReceiveItems.map((k) => (
                      <tr key={k.id} className="hover:bg-amber-50/40">
                        <td className="px-3.5 py-2.5">
                          <div className="font-bold text-slate-900 flex flex-wrap items-center gap-1.5">
                            <span>{k.customerName}</span>
                            {k.customerDisplayId && (
                              <span className="font-mono text-[11px] text-amber-800 bg-amber-100 border border-amber-300 px-1.5 py-0.5 rounded">
                                {k.customerDisplayId}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500 font-semibold">
                            {computed.formattedDate}
                            {k.time && k.time !== '-' ? ` · ${k.time}` : ''}
                            {k.createdBy ? ` · ${k.createdBy}` : ''} · {k.details}
                          </div>
                        </td>
                        <td className="px-2.5 py-2.5">
                          {k.source === 'auto_ledger' ? (
                            <select
                              aria-label={`Receiving account for ${k.customerName}`}
                              disabled={isCurrentDateLocked}
                              value={k.receiveToAccountId}
                              onChange={(e) => {
                                if (!requireSelectedDateEditable()) return;
                                const ledgerId = k.id.replace(/^auto-rec-/, '');
                                const val = e.target.value;
                                updateCurrentDay((day) => ({
                                  ...day,
                                  ledgerRecoveryAccountOverrides: {
                                    ...(day.ledgerRecoveryAccountOverrides || {}),
                                    [ledgerId]: val,
                                  },
                                }));
                              }}
                              className="h-9 px-2 rounded-lg border border-slate-300 bg-white text-xs font-bold text-slate-800 disabled:opacity-60"
                            >
                              {paymentAccountOptions.map((opt) => (
                                <option key={opt.id} value={opt.id}>
                                  {opt.label}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <span className="text-xs font-bold text-amber-800">
                              {paymentAccountOptions.find((o) => o.id === k.receiveToAccountId)?.label ||
                                k.receiveToAccountId}
                            </span>
                          )}
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-mono font-black tabular-nums text-emerald-700">
                          + {fmtMoney(k.amount)}
                        </td>
                        <td className="px-2 py-2.5 text-center">
                          {isCurrentDateLocked ? (
                            <span className="text-xs font-bold text-slate-400">Locked</span>
                          ) : (k.source === 'manual' || (k.source === 'auto_ledger' && Boolean(onSaveLedgerEntry && onDeleteLedgerEntry))) && (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() =>
                                  setEditingRow({
                                    kind: 'karaz',
                                    id: k.id,
                                    source: k.source === 'auto_ledger' ? 'auto_ledger' : 'manual',
                                    ledgerId: k.source === 'auto_ledger' ? k.id.replace(/^auto-rec-/, '') : undefined,
                                    customerName: k.customerName,
                                    amount: String(k.amount),
                                    receiveToAccountId: k.receiveToAccountId,
                                    details: k.source === 'auto_ledger' ? k.details : k.rawManual?.details || '',
                                  })
                                }
                                title="Edit Karaz Receive"
                                className="p-1.5 text-amber-700 hover:bg-amber-100 rounded-lg cursor-pointer"
                              >
                                <Edit3 className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setPendingDeleteAction({
                                    title: 'Delete Recovery Entry',
                                    description: `Delete recovery from "${k.customerName}" (Rs. ${fmtMoney(k.amount)})?`,
                                    onConfirm: () => {
                                      if (!requireSelectedDateEditable()) return;
                                      if (k.source === 'auto_ledger' && onDeleteLedgerEntry) {
                                        onDeleteLedgerEntry(k.id.replace(/^auto-rec-/, ''));
                                      } else {
                                        updateCurrentDay((day) => ({
                                          ...day,
                                          manualKarazReceive: day.manualKarazReceive.filter((x) => x.id !== k.id),
                                        }));
                                      }
                                    },
                                  })
                                }
                                title="Delete Karaz Receive"
                                className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <form onSubmit={handleAddKarazReceive} className="p-4 bg-slate-50 border-t border-slate-200 space-y-2.5 relative">
              {selectedKarazCustomerObj && (
                <div className="flex items-center justify-between gap-2 bg-emerald-50 border border-emerald-300 rounded-xl px-3 py-1.5 text-xs">
                  <span className="font-bold text-emerald-900 truncate">
                    Selected: {selectedKarazCustomerObj.name} ({selectedKarazCustomerObj.displayId}) · Due: Rs. {fmtMoney(selectedKarazCustomerObj.remainingBalance)}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedKarazCustomerId(null);
                      setKarazCustomer('');
                    }}
                    className="text-emerald-800 font-black cursor-pointer shrink-0"
                  >
                    Clear
                  </button>
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 relative">
                <div className="sm:col-span-5 relative">
                  <input
                    type="text"
                    placeholder="Customer Name"
                    disabled={isCurrentDateLocked}
                    value={karazCustomer}
                    onFocus={() => setKarazDropdownOpen(true)}
                    onBlur={() => setTimeout(() => setKarazDropdownOpen(false), 180)}
                    onChange={(e) => {
                      setKarazCustomer(e.target.value);
                      setSelectedKarazCustomerId(null);
                      setKarazDropdownOpen(true);
                    }}
                    className="w-full h-10 lg:h-11 px-3 rounded-xl border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 text-xs lg:text-sm font-semibold disabled:opacity-60"
                  />
                  {!isCurrentDateLocked && karazDropdownOpen && karazCustomerMatches.length > 0 && (
                    <div className="absolute left-0 right-0 bottom-full mb-1 z-30 max-h-52 overflow-y-auto bg-white border-2 border-amber-400 rounded-xl shadow-2xl divide-y divide-slate-200">
                      {karazCustomerMatches.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onMouseDown={(ev) => {
                            ev.preventDefault();
                            setSelectedKarazCustomerId(c.id);
                            setKarazCustomer(c.name);
                            setKarazDropdownOpen(false);
                          }}
                          className="w-full text-left px-3 py-2.5 hover:bg-amber-50 cursor-pointer text-xs"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-slate-900 truncate">
                              {c.name}{' '}
                              <span className="font-mono text-amber-700">({c.displayId})</span>
                            </span>
                            <span className="font-mono font-bold text-rose-700 shrink-0">
                              Rs. {fmtMoney(c.remainingBalance)}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500 font-mono truncate">
                            {c.phone || 'No mobile'} {c.address ? `· ${c.address}` : ''}
                            {duplicateCustomerNames.has(c.name.trim().toLowerCase()) ? ' · Verify ID' : ''}
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <select
                  aria-label="Karaz Receive Account"
                  disabled={isCurrentDateLocked}
                  value={karazAccountId}
                  onChange={(e) => setKarazAccountId(e.target.value)}
                  className="sm:col-span-4 h-10 lg:h-11 px-2.5 rounded-xl border border-slate-300 bg-white text-slate-900 text-xs lg:text-sm font-bold disabled:opacity-60"
                >
                  {paymentAccountOptions.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  step="any"
                  min="0"
                  placeholder="Amount"
                  disabled={isCurrentDateLocked}
                  value={karazAmount}
                  onChange={(e) => setKarazAmount(e.target.value)}
                  className="sm:col-span-3 h-10 lg:h-11 px-3 rounded-xl border border-emerald-400 bg-white text-emerald-700 placeholder:text-slate-400 text-xs lg:text-sm font-black text-right tabular-nums disabled:opacity-60"
                />
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  placeholder="Note (optional)"
                  disabled={isCurrentDateLocked}
                  value={karazDetails}
                  onChange={(e) => setKarazDetails(e.target.value)}
                  className="flex-1 h-10 lg:h-11 px-3 rounded-xl border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 text-xs lg:text-sm disabled:opacity-60"
                />
                {onSaveCustomer && (
                  <button
                    type="button"
                    disabled={isCurrentDateLocked}
                    onClick={() => {
                      if (!requireSelectedDateEditable()) return;
                      setQuickNewCustName(karazCustomer.trim());
                      setQuickNewCustPhone('');
                      setQuickNewCustAddress('');
                      setQuickNewCustomerTarget('karaz');
                    }}
                    className="h-10 lg:h-11 px-3 rounded-xl border border-amber-400 bg-white hover:bg-amber-50 text-amber-800 text-xs font-bold cursor-pointer shrink-0 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    + Customer
                  </button>
                )}
                <button
                  type="submit"
                  disabled={isCurrentDateLocked}
                  className="h-10 lg:h-11 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs lg:text-sm font-black flex items-center gap-1.5 cursor-pointer shrink-0 disabled:opacity-50 disabled:cursor-not-allowed shadow-xs"
                >
                  <Plus className="w-4 h-4" /> Add Receive
                </button>
              </div>
            </form>
          </section>

          {/* 5. EXPENSES DETAILS */}
          <section
            data-testid="section-expenses"
            className="bg-white border-2 border-amber-400/75 rounded-2xl overflow-hidden shadow-md flex flex-col"
          >
            <div className="bg-gradient-to-r from-amber-50 via-white to-amber-50 border-b border-amber-300 px-4 py-3 flex items-center justify-between gap-2">
              <h2 className="text-base lg:text-lg font-black uppercase tracking-wide text-slate-900">
                5. Expenses Details
              </h2>
              <span className="text-xs lg:text-sm font-mono font-black tabular-nums bg-rose-50 text-rose-700 border border-rose-300 px-3 py-1 rounded-lg">
                Total: − Rs. {fmtMoney(hisab.expensesTotal)}
              </span>
            </div>

            <div
              onWheel={handleHorizontalWheelScroll}
              className="overflow-x-auto overflow-y-auto max-h-[380px] hisab-scrollbar-visible"
            >
              <table className="w-full min-w-[460px] text-xs lg:text-sm">
                <thead className="sticky top-0 z-10 bg-slate-100 border-b border-slate-200 text-slate-700 font-black">
                  <tr>
                    <th className="text-left px-3.5 py-2.5">Expense Name</th>
                    <th className="text-left px-2.5 py-2.5">Paid From</th>
                    <th className="text-right px-3.5 py-2.5 text-rose-700">Amount</th>
                    <th className="w-16 px-2 py-2.5 text-center">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {computed.expenseItems.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-4 py-6 text-center text-slate-500 font-semibold">
                        No expenses on {computed.formattedDate}.
                      </td>
                    </tr>
                  ) : (
                    computed.expenseItems.map((ex) => (
                      <tr key={ex.id} className="hover:bg-amber-50/40">
                        <td className="px-3.5 py-2.5">
                          <div className="font-bold text-slate-900">{ex.name}</div>
                          <div className="text-[11px] text-slate-500">
                            {computed.formattedDate}
                            {ex.notes ? ` · ${ex.notes}` : ''}
                          </div>
                        </td>
                        <td className="px-2.5 py-2.5">
                          {ex.source === 'auto_expense' ? (
                            <select
                              aria-label={`Paid from for ${ex.name}`}
                              disabled={isCurrentDateLocked}
                              value={ex.paidFromAccountId}
                              onChange={(e) => {
                                if (!requireSelectedDateEditable()) return;
                                const expId = ex.id.replace(/^auto-exp-/, '');
                                const val = e.target.value;
                                updateCurrentDay((day) => ({
                                  ...day,
                                  expenseAccountOverrides: {
                                    ...(day.expenseAccountOverrides || {}),
                                    [expId]: val,
                                  },
                                }));
                              }}
                              className="h-9 px-2 rounded-lg border border-slate-300 bg-white text-xs font-bold text-slate-800 disabled:opacity-60"
                            >
                              {paymentAccountOptions.map((opt) => (
                                <option key={opt.id} value={opt.id}>
                                  {opt.label}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <span className="text-xs font-bold text-amber-800">
                              {paymentAccountOptions.find((o) => o.id === ex.paidFromAccountId)?.label ||
                                ex.paidFromAccountId}
                            </span>
                          )}
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-mono font-black tabular-nums text-rose-700">
                          − {fmtMoney(ex.amount)}
                        </td>
                        <td className="px-2 py-2.5 text-center">
                          {isCurrentDateLocked ? (
                            <span className="text-xs font-bold text-slate-400">Locked</span>
                          ) : ex.source === 'manual' && (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() =>
                                  setEditingRow({
                                    kind: 'expense',
                                    id: ex.id,
                                    name: ex.name,
                                    amount: String(ex.amount),
                                    paidFromAccountId: ex.paidFromAccountId,
                                  })
                                }
                                title="Edit Expense"
                                className="p-1.5 text-amber-700 hover:bg-amber-100 rounded-lg cursor-pointer"
                              >
                                <Edit3 className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setPendingDeleteAction({
                                    title: 'Delete Expense Entry',
                                    description: `Delete expense "${ex.name}" (Rs. ${fmtMoney(ex.amount)})?`,
                                    onConfirm: () =>
                                      updateCurrentDay((day) => ({
                                        ...day,
                                        manualExpenses: day.manualExpenses.filter((x) => x.id !== ex.id),
                                      })),
                                  })
                                }
                                title="Delete Expense"
                                className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <form onSubmit={handleAddExpense} className="p-4 bg-slate-50 border-t border-slate-200 space-y-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                <input
                  type="text"
                  placeholder="Expense Name (e.g. Bill, Tea)"
                  disabled={isCurrentDateLocked}
                  value={expName}
                  onChange={(e) => setExpName(e.target.value)}
                  className="sm:col-span-5 h-10 lg:h-11 px-3 rounded-xl border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 text-xs lg:text-sm font-semibold disabled:opacity-60"
                />
                <select
                  aria-label="Expense Paid From"
                  disabled={isCurrentDateLocked}
                  value={expAccountId}
                  onChange={(e) => setExpAccountId(e.target.value)}
                  className="sm:col-span-4 h-10 lg:h-11 px-2.5 rounded-xl border border-slate-300 bg-white text-slate-900 text-xs lg:text-sm font-bold disabled:opacity-60"
                >
                  {paymentAccountOptions.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  step="any"
                  min="0"
                  placeholder="Amount"
                  disabled={isCurrentDateLocked}
                  value={expAmount}
                  onChange={(e) => setExpAmount(e.target.value)}
                  className="sm:col-span-3 h-10 lg:h-11 px-3 rounded-xl border border-rose-300 bg-white text-rose-700 placeholder:text-slate-400 text-xs lg:text-sm font-black text-right tabular-nums disabled:opacity-60"
                />
              </div>
              <button
                type="submit"
                disabled={isCurrentDateLocked}
                className="w-full h-10 lg:h-11 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs lg:text-sm font-black flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shadow-xs"
              >
                <Plus className="w-4 h-4" /> Add Expense
              </button>
            </form>
          </section>
        </div>

        <datalist id="details-customers-list">
          {customers.map((c) => (
            <option key={c.id} value={c.name} />
          ))}
        </datalist>

        {/* ================================================================= */}
        {/* ROW 3: SEPARATE 6. EASYPAISA & 7. BANK DETAILS (6 METRICS EACH)   */}
        {/* ================================================================= */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
          {computed.accountOrder.map((acctId) => {
            const summary = computed.accountsSummary[acctId];
            if (!summary) return null;
            const {
              account,
              openingBalance,
              isOpeningManual,
              transferIn,
              transferOut,
              balancePlusTotal,
              balanceMinusTotal,
              dailyMinusAmount,
              currentBalance,
              rows,
            } = summary;
            const isEasypaisa = account.kind === 'easypaisa';
            const isBank = account.kind === 'bank';
            const sectionNum = isEasypaisa ? '6. ' : isBank ? '7. ' : '';

            const borderCls = 'border-2 border-amber-400/75';
            const headerCls = 'bg-gradient-to-r from-amber-50 via-white to-amber-50 text-slate-900 border-b border-amber-300';
            const btnCls = 'bg-amber-500 hover:bg-amber-400 text-slate-950';

            const draft = acctRowDrafts[acctId] || { details: '', received: '', paid: '' };

            return (
              <section
                key={acctId}
                data-testid={`section-account-${acctId}`}
                className={`bg-white ${borderCls} rounded-2xl overflow-hidden shadow-md flex flex-col`}
              >
                <div className={`${headerCls} px-4 py-3 lg:px-5 flex flex-wrap items-center justify-between gap-2`}>
                  <div className="flex items-center gap-2">
                    <h2 className="text-base lg:text-lg font-black uppercase tracking-wide text-slate-900">
                      {sectionNum}{account.name} Details
                    </h2>
                    <button
                      type="button"
                      onClick={() => setRenameTarget({ id: account.id, name: account.name })}
                      title="Rename wallet/account label (e.g. JazzCash, HBL)"
                      className="p-1.5 rounded-lg bg-white hover:bg-amber-100 text-amber-700 border border-amber-300 cursor-pointer"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    {account.kind === 'custom' && (
                      <button
                        type="button"
                        onClick={() =>
                          setPendingDeleteAction({
                            title: 'Delete Custom Account',
                            description: `Remove custom account "${account.name}"?`,
                            onConfirm: () => {
                              persistStore((prev) => ({
                                ...prev,
                                accounts: prev.accounts.filter((a) => a.id !== account.id),
                              }));
                              notify('info', `Custom account "${account.name}" removed.`);
                            },
                          })
                        }
                        title="Remove custom account"
                        className="p-1.5 rounded-lg bg-white hover:bg-rose-50 text-rose-600 border border-rose-200 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs lg:text-sm font-mono font-black tabular-nums">
                    <span className="bg-rose-50 border border-rose-300 px-3 py-1 rounded-lg text-rose-700">
                      Daily Paid (− Cash): Rs. {fmtMoney(dailyMinusAmount)}
                    </span>
                    <span className="bg-amber-100 border border-amber-300 px-3 py-1 rounded-lg text-amber-900">
                      Balance: Rs. {fmtMoney(currentBalance)}
                    </span>
                  </div>
                </div>

                {/* 6-Field Account Balance Formula Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 px-4 py-3 bg-slate-50 border-b border-slate-200 text-xs lg:text-sm">
                  <div className="bg-white border border-slate-200 rounded-xl p-2.5 shadow-2xs">
                    <div className="text-[11px] font-bold text-slate-500 uppercase flex items-center justify-between gap-1">
                      <span>Opening Balance</span>
                      {isOpeningManual && !isCurrentDateLocked && (
                        <button
                          type="button"
                          onClick={() => {
                            if (!requireSelectedDateEditable()) return;
                            updateCurrentDay((day) => {
                              const nextOv = { ...(day.accountOpeningOverrides || {}) };
                              delete nextOv[acctId];
                              return { ...day, accountOpeningOverrides: nextOv };
                            });
                          }}
                          className="text-xs text-amber-700 underline cursor-pointer"
                        >
                          Auto
                        </button>
                      )}
                    </div>
                    <input
                      type="number"
                      step="any"
                      aria-label={`${account.name} Opening Balance`}
                      readOnly={isCurrentDateLocked}
                      disabled={isCurrentDateLocked}
                      value={
                        dayRecord.accountOpeningOverrides?.[acctId] !== undefined
                          ? dayRecord.accountOpeningOverrides[acctId]
                          : openingBalance
                      }
                      onChange={(e) => {
                        if (!requireSelectedDateEditable()) return;
                        const val = parseNumInput(e.target.value);
                        updateCurrentDay((day) => ({
                          ...day,
                          accountOpeningOverrides: {
                            ...(day.accountOpeningOverrides || {}),
                            [acctId]: val,
                          },
                        }));
                      }}
                      className="mt-1.5 w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-slate-50 text-slate-900 font-mono font-black tabular-nums text-xs lg:text-sm disabled:opacity-60"
                    />
                  </div>
                  <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-2.5 flex flex-col justify-center">
                    <span className="text-[11px] font-bold text-emerald-700 uppercase">Paid / In (+)</span>
                    <strong className="text-sm lg:text-base font-mono font-black tabular-nums text-emerald-700 mt-1">
                      + Rs. {fmtMoney(balancePlusTotal)}
                    </strong>
                  </div>
                  <div className="bg-rose-50/70 border border-rose-200 rounded-xl p-2.5 flex flex-col justify-center">
                    <span className="text-[11px] font-bold text-rose-700 uppercase">Received / Out (−)</span>
                    <strong className="text-sm lg:text-base font-mono font-black tabular-nums text-rose-700 mt-1">
                      − Rs. {fmtMoney(balanceMinusTotal)}
                    </strong>
                  </div>
                  <div className="bg-white border border-slate-200 rounded-xl p-2.5 flex flex-col justify-center">
                    <span className="text-[11px] font-bold text-slate-500 uppercase">Transfer In (+)</span>
                    <strong className="text-sm lg:text-base font-mono font-black tabular-nums text-emerald-700 mt-1">
                      Rs. {fmtMoney(transferIn)}
                    </strong>
                  </div>
                  <div className="bg-white border border-slate-200 rounded-xl p-2.5 flex flex-col justify-center">
                    <span className="text-[11px] font-bold text-slate-500 uppercase">Transfer Out (−)</span>
                    <strong className="text-sm lg:text-base font-mono font-black tabular-nums text-rose-700 mt-1">
                      Rs. {fmtMoney(transferOut)}
                    </strong>
                  </div>
                  <div className="bg-amber-50 border-2 border-amber-300 rounded-xl p-2.5 flex flex-col justify-center">
                    <span className="text-[11px] font-bold text-amber-800 uppercase">Current Balance</span>
                    <strong
                      data-testid={`account-current-balance-${acctId}`}
                      className="text-base lg:text-lg font-mono font-black tabular-nums text-amber-900 mt-1"
                    >
                      Rs. {fmtMoney(currentBalance)}
                    </strong>
                  </div>
                </div>

                {/* Account Transactions Table */}
                <div
                  onWheel={handleHorizontalWheelScroll}
                  className="overflow-x-auto overflow-y-auto max-h-[380px] hisab-scrollbar-visible"
                >
                  <table className="w-full min-w-[540px] text-xs lg:text-sm">
                    <thead className="sticky top-0 z-10 bg-slate-100 border-b border-slate-200 text-slate-700 font-black">
                      <tr>
                        <th className="text-left px-3.5 py-2.5">Transaction Details</th>
                        <th className="text-right px-2.5 py-2.5 text-emerald-700">Paid (+ In)</th>
                        <th className="text-right px-3.5 py-2.5 text-rose-700">Received (− Out)</th>
                        <th className="w-16 px-2 py-2.5 text-center">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {rows.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="px-4 py-6 text-center text-slate-500 font-semibold">
                            No {account.name} transactions for {computed.formattedDate}.
                          </td>
                        </tr>
                      ) : (
                        rows.map((r) => (
                          <tr key={r.id} className="hover:bg-amber-50/40">
                            <td className="px-3.5 py-2.5">
                              <div className="font-bold text-slate-900">{r.details}</div>
                              <div className="text-[11px] text-slate-500 font-semibold">
                                {computed.formattedDate}
                                {r.createdAt ? ` · ${formatLocalTimeFromIso(r.createdAt)}` : ''}
                                {r.createdBy ? ` · Staff: ${r.createdBy}` : ''}
                                {r.notes ? ` · ${r.notes}` : ''}
                              </div>
                            </td>
                            <td className="px-2.5 py-2.5 text-right font-mono font-black tabular-nums text-emerald-700">
                              {r.balanceDelta > 0 ? `+ ${fmtMoney(r.balanceDelta)}` : '-'}
                            </td>
                            <td className="px-3.5 py-2.5 text-right font-mono font-black tabular-nums text-rose-700">
                              {r.balanceDelta < 0 ? `− ${fmtMoney(Math.abs(r.balanceDelta))}` : '-'}
                            </td>
                            <td className="px-2 py-2.5 text-center">
                              {isCurrentDateLocked ? (
                                <span className="text-xs font-bold text-slate-400">Locked</span>
                              ) : r.source === 'manual' && r.rawManual ? (
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setEditingRow({
                                        kind: 'account_tx',
                                        id: r.id,
                                        accountId: acctId,
                                        details: r.details,
                                        received: String(r.received || ''),
                                        paid: String(r.paid || ''),
                                      })
                                    }
                                    title="Edit entry"
                                    className="p-1.5 text-amber-700 hover:bg-amber-100 rounded-lg cursor-pointer"
                                  >
                                    <Edit3 className="w-4 h-4" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setPendingDeleteAction({
                                        title: `Delete ${account.name} Entry`,
                                        description: `Delete "${r.details}" (${r.balanceDelta > 0 ? `+Rs. ${fmtMoney(r.balanceDelta)}` : `−Rs. ${fmtMoney(Math.abs(r.balanceDelta))}`})?`,
                                        onConfirm: () =>
                                          updateCurrentDay((day) => ({
                                            ...day,
                                            accountTransactions: day.accountTransactions.filter(
                                              (x) => x.id !== r.id
                                            ),
                                          })),
                                      })
                                    }
                                    title="Delete entry"
                                    className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                </div>
                              ) : (r.source === 'transfer_in' || r.source === 'transfer_out') && r.rawTransfer ? (
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setEditingRow({
                                        kind: 'transfer',
                                        id: r.rawTransfer!.id,
                                        fromAccountId: r.rawTransfer!.fromAccountId,
                                        toAccountId: r.rawTransfer!.toAccountId,
                                        details: r.rawTransfer!.details || r.details,
                                        amount: String(r.rawTransfer!.amount || ''),
                                      })
                                    }
                                    title="Edit transfer"
                                    className="p-1.5 text-amber-700 hover:bg-amber-100 rounded-lg cursor-pointer"
                                  >
                                    <Edit3 className="w-4 h-4" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setPendingDeleteAction({
                                        title: 'Delete Account Transfer',
                                        description: `Delete "${r.details}" (Rs. ${fmtMoney(r.rawTransfer!.amount)})? Account & Cash balances will recalculate automatically.`,
                                        onConfirm: () =>
                                          updateCurrentDay((day) => ({
                                            ...day,
                                            transfers: (day.transfers || []).filter(
                                              (t) => t.id !== r.rawTransfer!.id
                                            ),
                                            ...(r.rawTransfer!.fromAccountId === 'bank'
                                              ? { legacyBankReceivedMigrated: true }
                                              : r.rawTransfer!.fromAccountId === 'easypaisa'
                                              ? { legacyEasypaisaReceivedMigrated: true }
                                              : {}),
                                          })),
                                      })
                                    }
                                    title="Delete transfer"
                                    className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                </div>
                              ) : null}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                    <tfoot className="bg-slate-100 border-t border-slate-300 font-black">
                      <tr>
                        <td className="px-3.5 py-2.5 text-slate-900">Daily Totals (incl. Transfers)</td>
                        <td className="px-2.5 py-2.5 text-right font-mono tabular-nums text-emerald-700">
                          + {fmtMoney(balancePlusTotal)}
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-mono tabular-nums text-rose-700">
                          − {fmtMoney(balanceMinusTotal)}
                        </td>
                        <td></td>
                      </tr>
                    </tfoot>
                  </table>
                </div>

                {/* Add Account Transaction Form */}
                <form
                  onSubmit={(e) => handleAddAccountTx(acctId, e)}
                  className="p-4 border-t border-slate-200 bg-slate-50 grid grid-cols-1 sm:grid-cols-12 gap-2.5"
                >
                  <input
                    type="text"
                    placeholder="Transaction details"
                    disabled={isCurrentDateLocked}
                    value={draft.details}
                    onChange={(e) =>
                      setAcctRowDrafts((prev) => ({
                        ...prev,
                        [acctId]: { ...draft, details: e.target.value },
                      }))
                    }
                    className="sm:col-span-5 h-10 lg:h-11 px-3 rounded-xl border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 text-xs lg:text-sm font-semibold disabled:opacity-60"
                  />
                  <input
                    type="number"
                    step="any"
                    min="0"
                    placeholder="Paid (+ In)"
                    disabled={isCurrentDateLocked}
                    value={draft.paid}
                    onChange={(e) =>
                      setAcctRowDrafts((prev) => ({
                        ...prev,
                        [acctId]: { ...draft, paid: e.target.value },
                      }))
                    }
                    className="sm:col-span-2 h-10 lg:h-11 px-2.5 rounded-xl border border-emerald-400 bg-white text-emerald-700 placeholder:text-slate-400 text-xs lg:text-sm font-black text-right tabular-nums disabled:opacity-60"
                  />
                  <input
                    type="number"
                    step="any"
                    min="0"
                    placeholder="Rec (− Out)"
                    disabled={isCurrentDateLocked}
                    value={draft.received}
                    onChange={(e) =>
                      setAcctRowDrafts((prev) => ({
                        ...prev,
                        [acctId]: { ...draft, received: e.target.value },
                      }))
                    }
                    className="sm:col-span-2 h-10 lg:h-11 px-2.5 rounded-xl border border-rose-400 bg-white text-rose-700 placeholder:text-slate-400 text-xs lg:text-sm font-black text-right tabular-nums disabled:opacity-60"
                  />
                  <button
                    type="submit"
                    disabled={isCurrentDateLocked}
                    className={`sm:col-span-3 h-10 lg:h-11 px-3 rounded-xl ${btnCls} text-xs lg:text-sm font-black flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shadow-xs`}
                  >
                    <Plus className="w-4 h-4" /> Add
                  </button>
                </form>
              </section>
            );
          })}
        </div>

        {/* ================================================================= */}
        {/* ROW 4: 8. KITCHEN DETAILS + 9. EXTRA DETAILS                      */}
        {/* ================================================================= */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
          {/* 8. KITCHEN DETAILS */}
          <section
            data-testid="section-kitchen-details"
            className="bg-white border-2 border-amber-400/75 rounded-2xl overflow-hidden shadow-md flex flex-col"
          >
            <div className="bg-gradient-to-r from-amber-50 via-white to-amber-50 border-b border-amber-300 px-4 py-3 lg:px-5 flex items-center justify-between gap-2">
              <h2 className="text-base lg:text-lg font-black uppercase tracking-wide text-slate-900">
                8. Kitchen Details
              </h2>
              <span className="text-xs lg:text-sm font-mono font-black tabular-nums bg-rose-50 text-rose-700 border border-rose-300 px-3 py-1 rounded-lg">
                Total: − Rs. {fmtMoney(hisab.kitchen)}
              </span>
            </div>

            <div
              onWheel={handleHorizontalWheelScroll}
              className="overflow-x-auto overflow-y-auto max-h-[380px] hisab-scrollbar-visible"
            >
              <table className="w-full min-w-[460px] text-xs lg:text-sm">
                <thead className="sticky top-0 z-10 bg-slate-100 border-b border-slate-200 text-slate-700 font-black">
                  <tr>
                    <th className="text-left px-3.5 py-2.5">Date</th>
                    <th className="text-left px-3.5 py-2.5">Description / Item</th>
                    <th className="text-right px-3.5 py-2.5 text-rose-700">Amount</th>
                    <th className="w-16 px-2 py-2.5 text-center">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {computed.kitchenItems.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-4 py-6 text-center text-slate-500 font-semibold">
                        No kitchen expenses entered for {computed.formattedDate}.
                      </td>
                    </tr>
                  ) : (
                    computed.kitchenItems.map((ki) => (
                      <tr key={ki.id} className="hover:bg-amber-50/40">
                        <td className="px-3.5 py-2.5 text-slate-600 font-semibold whitespace-nowrap">
                          {computed.formattedDate}
                        </td>
                        <td className="px-3.5 py-2.5 font-bold text-slate-900">{ki.details}</td>
                        <td className="px-3.5 py-2.5 text-right font-mono font-black tabular-nums text-rose-700">
                          − {fmtMoney(ki.amount)}
                        </td>
                        <td className="px-2 py-2.5 text-center">
                          {isCurrentDateLocked ? (
                            <span className="text-xs font-bold text-slate-400">Locked</span>
                          ) : ki.source === 'item' ? (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() =>
                                  setEditingRow({
                                    kind: 'kitchen',
                                    id: ki.id,
                                    details: ki.details,
                                    amount: String(ki.amount),
                                  })
                                }
                                title="Edit Kitchen entry"
                                className="p-1.5 text-amber-700 hover:bg-amber-100 rounded-lg cursor-pointer"
                              >
                                <Edit3 className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setPendingDeleteAction({
                                    title: 'Delete Kitchen Entry',
                                    description: `Delete Kitchen entry "${ki.details}" (Rs. ${fmtMoney(ki.amount)})?`,
                                    onConfirm: () =>
                                      updateCurrentDay((day) => {
                                        const nextItems = (day.kitchenItems || []).filter((x) => x.id !== ki.id);
                                        const nextSum = roundMoney2(
                                          nextItems.reduce((s, it) => s + (Number(it.amount) || 0), 0)
                                        );
                                        return {
                                          ...day,
                                          kitchenItems: nextItems,
                                          kitchen: nextItems.length > 0 ? nextSum : undefined,
                                        };
                                      }),
                                  })
                                }
                                title="Delete Kitchen entry"
                                className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          ) : ki.source === 'auto_expense' ? (
                            <span className="text-[11px] font-bold text-amber-800 bg-amber-100 border border-amber-300 px-2 py-0.5 rounded">
                              Expenses
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() =>
                                setPendingDeleteAction({
                                  title: 'Clear Legacy Kitchen Entry',
                                  description: `Clear Kitchen total (Rs. ${fmtMoney(ki.amount)})?`,
                                  onConfirm: () => updateCurrentDay((day) => ({ ...day, kitchen: undefined })),
                                })
                              }
                              title="Clear Kitchen total"
                              className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <form onSubmit={handleAddKitchenItem} className="p-4 bg-slate-50 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-12 gap-2.5">
              <input
                type="text"
                placeholder="Kitchen item (e.g. Tea, Milk, Lunch)"
                disabled={isCurrentDateLocked}
                value={kitchenDesc}
                onChange={(e) => setKitchenDesc(e.target.value)}
                className="sm:col-span-6 h-10 lg:h-11 px-3 rounded-xl border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 text-xs lg:text-sm font-semibold disabled:opacity-60"
              />
              <input
                type="number"
                step="any"
                min="0"
                placeholder="Amount"
                disabled={isCurrentDateLocked}
                value={kitchenAmt}
                onChange={(e) => setKitchenAmt(e.target.value)}
                className="sm:col-span-3 h-10 lg:h-11 px-3 rounded-xl border border-rose-300 bg-white text-rose-700 placeholder:text-slate-400 text-xs lg:text-sm font-black text-right tabular-nums disabled:opacity-60"
              />
              <button
                type="submit"
                disabled={isCurrentDateLocked}
                className="sm:col-span-3 h-10 lg:h-11 px-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs lg:text-sm font-black flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shadow-xs"
              >
                <Plus className="w-4 h-4" /> Add Kitchen
              </button>
            </form>
          </section>

          {/* 9. EXTRA DETAILS (P CASH - RE CASH + NOTES) */}
          <section
            data-testid="section-extra-details"
            className="bg-white border-2 border-amber-400/75 rounded-2xl overflow-hidden shadow-md flex flex-col"
          >
            <div className="bg-gradient-to-r from-amber-50 via-white to-amber-50 border-b border-amber-300 px-4 py-3 lg:px-5 flex items-center justify-between gap-2">
              <h2 className="text-base lg:text-lg font-black uppercase tracking-wide text-slate-900">
                9. Extra Details (P Cash − Re Cash)
              </h2>
              <span className="text-xs lg:text-sm font-mono font-black tabular-nums bg-amber-100 text-amber-900 border border-amber-300 px-3 py-1 rounded-lg">
                {hisab.hasPCashEntered
                  ? `Extra: Rs. ${hisab.extra > 0 ? '+' : ''}${fmtMoney(hisab.extra)}`
                  : 'Pending P Cash'}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2.5 px-4 py-3 bg-slate-50 border-b border-slate-200 text-xs lg:text-sm">
              <div className="bg-white border border-slate-200 rounded-xl p-2.5">
                <span className="text-[11px] font-bold text-slate-500 uppercase block">P Cash (Counted)</span>
                <strong className="text-sm lg:text-base font-mono font-black tabular-nums text-slate-900">
                  {hisab.hasPCashEntered ? `Rs. ${fmtMoney(hisab.pCash)}` : 'Not entered'}
                </strong>
              </div>
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-2.5">
                <span className="text-[11px] font-bold text-amber-800 uppercase block">Re Cash (Expected)</span>
                <strong className="text-sm lg:text-base font-mono font-black tabular-nums text-amber-900">
                  Rs. {fmtMoney(hisab.reCash)}
                </strong>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-2.5 text-right">
                <span className="text-[11px] font-bold text-slate-500 uppercase block">
                  Extra {hisab.hasPCashEntered ? (hisab.extra >= 0 ? '(Surplus)' : '(Shortage)') : ''}
                </span>
                <strong
                  className={`text-sm lg:text-base font-mono font-black tabular-nums ${
                    !hisab.hasPCashEntered
                      ? 'text-slate-400'
                      : hisab.extra >= 0
                      ? 'text-emerald-700'
                      : 'text-rose-700'
                  }`}
                >
                  {hisab.hasPCashEntered ? `Rs. ${hisab.extra > 0 ? '+' : ''}${fmtMoney(hisab.extra)}` : 'Rs. 0'}
                </strong>
              </div>
            </div>

            <div
              onWheel={handleHorizontalWheelScroll}
              className="overflow-x-auto overflow-y-auto max-h-[380px] hisab-scrollbar-visible"
            >
              <table className="w-full min-w-[460px] text-xs lg:text-sm">
                <thead className="sticky top-0 z-10 bg-slate-100 border-b border-slate-200 text-slate-700 font-black">
                  <tr>
                    <th className="text-left px-3.5 py-2.5">Date</th>
                    <th className="text-left px-3.5 py-2.5">Extra / Cash Difference Reason</th>
                    <th className="text-right px-3.5 py-2.5">Amount Note</th>
                    <th className="w-16 px-2 py-2.5 text-center">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {computed.extraItems.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-4 py-6 text-center text-slate-500 font-semibold">
                        Extra is automatically calculated as P Cash − Re Cash. Add optional explanation notes below.
                      </td>
                    </tr>
                  ) : (
                    computed.extraItems.map((ex) => (
                      <tr key={ex.id} className="hover:bg-amber-50/40">
                        <td className="px-3.5 py-2.5 text-slate-600 font-semibold whitespace-nowrap">
                          {computed.formattedDate}
                        </td>
                        <td className="px-3.5 py-2.5 font-bold text-slate-900">{ex.details}</td>
                        <td className="px-3.5 py-2.5 text-right font-mono font-black tabular-nums text-amber-800">
                          {ex.amount !== undefined ? fmtMoney(ex.amount) : '-'}
                        </td>
                        <td className="px-2 py-2.5 text-center">
                          {isCurrentDateLocked ? (
                            <span className="text-xs font-bold text-slate-400">Locked</span>
                          ) : (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() =>
                                  setEditingRow({
                                    kind: 'extra',
                                    id: ex.id,
                                    details: ex.details,
                                    amount: ex.amount !== undefined ? String(ex.amount) : '',
                                  })
                                }
                                title="Edit Extra note"
                                className="p-1.5 text-amber-700 hover:bg-amber-100 rounded-lg cursor-pointer"
                              >
                                <Edit3 className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setPendingDeleteAction({
                                    title: 'Delete Extra Note',
                                    description: `Delete note "${ex.details}"?`,
                                    onConfirm: () =>
                                      updateCurrentDay((day) => ({
                                        ...day,
                                        extraItems: (day.extraItems || []).filter((x) => x.id !== ex.id),
                                      })),
                                  })
                                }
                                title="Delete Extra note"
                                className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <form onSubmit={handleAddExtraItem} className="p-4 bg-slate-50 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-12 gap-2.5">
              <input
                type="text"
                placeholder="Extra reason / note (e.g. Loose coins excess)"
                disabled={isCurrentDateLocked}
                value={extraNoteDesc}
                onChange={(e) => setExtraNoteDesc(e.target.value)}
                className="sm:col-span-6 h-10 lg:h-11 px-3 rounded-xl border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 text-xs lg:text-sm font-semibold disabled:opacity-60"
              />
              <input
                type="number"
                step="any"
                placeholder="Note Rs. (opt)"
                disabled={isCurrentDateLocked}
                value={extraNoteAmt}
                onChange={(e) => setExtraNoteAmt(e.target.value)}
                className="sm:col-span-3 h-10 lg:h-11 px-3 rounded-xl border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 text-xs lg:text-sm font-black text-right tabular-nums disabled:opacity-60"
              />
              <button
                type="submit"
                disabled={isCurrentDateLocked}
                className="sm:col-span-3 h-10 lg:h-11 px-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs lg:text-sm font-black flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shadow-xs"
              >
                <Plus className="w-4 h-4" /> Add Note
              </button>
            </form>
          </section>
        </div>

        {/* Account Transfers List */}
        {computed.transfers.length > 0 && (
          <section className="bg-white border-2 border-amber-400/75 rounded-2xl p-4 shadow-md">
            <div className="flex items-center justify-between mb-2.5">
              <h3 className="text-sm font-black uppercase text-slate-900 flex items-center gap-2">
                <ArrowLeftRight className="w-4 h-4 text-amber-600" />
                Account Transfers on {computed.formattedDate} (Added once without double counting)
              </h3>
            </div>
            <div className="flex flex-wrap gap-2">
              {computed.transfers.map((tr) => {
                const fromLabel =
                  paymentAccountOptions.find((o) => o.id === tr.fromAccountId)?.label || tr.fromAccountId;
                const toLabel =
                  paymentAccountOptions.find((o) => o.id === tr.toAccountId)?.label || tr.toAccountId;
                return (
                  <div
                    key={tr.id}
                    className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-amber-50 border border-amber-300 text-xs lg:text-sm font-bold text-slate-800"
                  >
                    <span>
                      {fromLabel} → {toLabel}: <strong className="font-mono text-amber-900">Rs. {fmtMoney(tr.amount)}</strong>
                      {tr.details ? ` (${tr.details})` : ''}
                    </span>
                    {!isCurrentDateLocked && (
                      <button
                        type="button"
                        onClick={() =>
                          setPendingDeleteAction({
                            title: 'Delete Account Transfer',
                            description: `Delete transfer "${fromLabel} → ${toLabel}" (Rs. ${fmtMoney(tr.amount)})?`,
                            onConfirm: () =>
                              updateCurrentDay((day) => ({
                                ...day,
                                transfers: day.transfers.filter((x) => x.id !== tr.id),
                              })),
                          })
                        }
                        className="text-rose-600 hover:text-rose-700 cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* ================================================================= */}
        {/* UNIFIED 12-CATEGORY TRANSACTION LEDGER & MULTI-DAY HISTORY         */}
        {/* ================================================================= */}
        <section
          data-testid="section-unified-transactions"
          className="bg-white border-2 border-amber-400/80 rounded-2xl overflow-hidden shadow-md"
        >
          <div className="px-4 py-3.5 lg:px-5 bg-gradient-to-r from-amber-50 via-white to-amber-50 border-b border-amber-300 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base lg:text-lg font-black uppercase tracking-wide text-slate-900">
                12-Category Unified Transaction Ledger &amp; History
              </h2>
              <p className="text-xs text-slate-600 font-medium">
                Opening Cash, Sale, Credit Recovery, Bank &amp; Easypaisa Received/Paid, Purchase, Credit (New), Kitchen, Expenses &amp; Other Payments
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs lg:text-sm font-mono font-black tabular-nums">
              <span className="px-3 py-1 rounded-lg bg-slate-100 border border-slate-300 text-slate-800">
                Entries: {unifiedFilteredRows.length}
              </span>
              <span className="px-3 py-1 rounded-lg bg-emerald-50 border border-emerald-300 text-emerald-700">
                + Rs. {fmtMoney(unifiedTotals.receivedTotal)}
              </span>
              <span className="px-3 py-1 rounded-lg bg-rose-50 border border-rose-300 text-rose-700">
                − Rs. {fmtMoney(unifiedTotals.paidTotal)}
              </span>
            </div>
          </div>

          {/* Search, Date Range & Category Controls */}
          <div className="p-4 bg-slate-50 border-b border-slate-200 space-y-3 text-xs lg:text-sm">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              {/* Date Scope Buttons */}
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex items-center p-1 bg-white border border-slate-300 rounded-xl shadow-2xs">
                  <button
                    type="button"
                    data-testid="unified-scope-selected"
                    onClick={() => setUnifiedDateScope('selected')}
                    className={`px-3 py-1.5 rounded-lg font-bold cursor-pointer whitespace-nowrap ${
                      unifiedDateScope === 'selected'
                        ? 'bg-amber-500 text-slate-950'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Selected Date ({computed.formattedDate})
                  </button>
                  <button
                    type="button"
                    data-testid="unified-scope-all"
                    onClick={() => setUnifiedDateScope('all')}
                    className={`px-3 py-1.5 rounded-lg font-bold cursor-pointer whitespace-nowrap ${
                      unifiedDateScope === 'all'
                        ? 'bg-amber-500 text-slate-950'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    All Saved History
                  </button>
                  <button
                    type="button"
                    data-testid="unified-scope-range"
                    onClick={() => setUnifiedDateScope('range')}
                    className={`px-3 py-1.5 rounded-lg font-bold cursor-pointer whitespace-nowrap ${
                      unifiedDateScope === 'range'
                        ? 'bg-amber-500 text-slate-950'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Date Range
                  </button>
                </div>

                {unifiedDateScope === 'range' && (
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex items-center gap-1.5 bg-white border border-slate-300 rounded-xl px-3 py-1.5">
                      <span className="text-slate-500 font-semibold">From:</span>
                      <input
                        type="date"
                        aria-label="History From Date"
                        data-testid="unified-date-from"
                        value={unifiedDateFrom}
                        onChange={(e) => setUnifiedDateFrom(e.target.value)}
                        className="bg-transparent text-slate-900 font-mono text-xs lg:text-sm focus:outline-none"
                      />
                    </div>
                    <div className="flex items-center gap-1.5 bg-white border border-slate-300 rounded-xl px-3 py-1.5">
                      <span className="text-slate-500 font-semibold">To:</span>
                      <input
                        type="date"
                        aria-label="History To Date"
                        data-testid="unified-date-to"
                        value={unifiedDateTo}
                        onChange={(e) => setUnifiedDateTo(e.target.value)}
                        className="bg-transparent text-slate-900 font-mono text-xs lg:text-sm focus:outline-none"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Category Select & Text Search */}
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 flex-1 lg:max-w-xl justify-end">
                <select
                  aria-label="Filter by Transaction Type"
                  data-testid="unified-category-select"
                  value={unifiedCategoryFilter}
                  onChange={(e) =>
                    setUnifiedCategoryFilter(
                      e.target.value === 'all' ? 'all' : (e.target.value as UnifiedHisabTransactionCategory)
                    )
                  }
                  className="h-10 lg:h-11 px-3 rounded-xl border border-slate-300 bg-white text-slate-900 font-bold text-xs lg:text-sm cursor-pointer shadow-2xs"
                >
                  <option value="all">All 12 Transaction Types</option>
                  {UNIFIED_HISAB_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat} ({unifiedCategoryCounts[cat] || 0})
                    </option>
                  ))}
                </select>

                <div className="flex items-center gap-2 h-10 lg:h-11 bg-white border border-slate-300 rounded-xl px-3 flex-1 min-w-0 shadow-2xs">
                  <Search className="w-4 h-4 text-amber-600 shrink-0" />
                  <input
                    type="text"
                    aria-label="Search transactions by description, user, date, or amount"
                    data-testid="unified-search-input"
                    value={unifiedSearchQuery}
                    onChange={(e) => setUnifiedSearchQuery(e.target.value)}
                    placeholder="Search description, staff, date, amount..."
                    className="w-full min-w-0 bg-transparent text-slate-900 placeholder:text-slate-400 text-xs lg:text-sm focus:outline-none"
                  />
                  {unifiedSearchQuery && (
                    <button
                      type="button"
                      onClick={() => setUnifiedSearchQuery('')}
                      className="text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* 12 Separate Category Quick Filters */}
            <div className="flex flex-wrap gap-1.5 pt-0.5">
              <button
                type="button"
                data-testid="unified-cat-all"
                onClick={() => setUnifiedCategoryFilter('all')}
                className={`px-3 py-1.5 rounded-lg border text-xs font-bold cursor-pointer transition-colors ${
                  unifiedCategoryFilter === 'all'
                    ? 'bg-amber-500 border-amber-500 text-slate-950'
                    : 'bg-white border-slate-300 text-slate-700 hover:border-amber-400'
                }`}
              >
                All Categories
              </button>
              {UNIFIED_HISAB_CATEGORIES.map((cat) => {
                const active = unifiedCategoryFilter === cat;
                const count = unifiedCategoryCounts[cat] || 0;
                return (
                  <button
                    key={cat}
                    type="button"
                    data-testid={`unified-cat-${cat}`}
                    onClick={() => setUnifiedCategoryFilter(cat)}
                    className={`px-3 py-1.5 rounded-lg border text-xs font-bold cursor-pointer transition-colors ${
                      active
                        ? 'bg-amber-500 border-amber-500 text-slate-950'
                        : 'bg-white border-slate-300 text-slate-700 hover:border-amber-400'
                    }`}
                  >
                    {cat} ({count})
                  </button>
                );
              })}
            </div>
          </div>

          {/* Desktop / Tablet Ledger Table */}
          <div
            onWheel={handleHorizontalWheelScroll}
            className="hidden md:block overflow-x-auto max-h-[540px] overflow-y-auto hisab-scrollbar-visible"
          >
            <table className="w-full min-w-[780px] text-xs lg:text-sm border-collapse" data-testid="unified-transactions-table">
              <thead className="sticky top-0 z-10 bg-slate-100 text-slate-700 border-b border-slate-200 font-black">
                <tr>
                  <th className="text-left px-4 py-3 whitespace-nowrap">Date / Time</th>
                  <th className="text-left px-4 py-3 whitespace-nowrap">Transaction Type</th>
                  <th className="text-left px-4 py-3">Description</th>
                  <th className="text-left px-4 py-3 whitespace-nowrap">User / Staff</th>
                  <th className="text-right px-4 py-3 whitespace-nowrap">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {unifiedFilteredRows.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-slate-500 font-semibold">
                      No transactions match the selected date or category filter.
                    </td>
                  </tr>
                ) : (
                  unifiedFilteredRows.map((row) => (
                    <tr key={row.id} className="hover:bg-amber-50/40 transition-colors">
                      <td className="px-4 py-3 font-mono whitespace-nowrap align-top">
                        <div className="font-semibold text-slate-900">{row.formattedDate}</div>
                        <div className="text-xs text-slate-500">{row.formattedTime}</div>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap align-top">
                        <div
                          className={`font-bold ${
                            row.direction === 'received'
                              ? 'text-emerald-700'
                              : row.direction === 'paid'
                              ? 'text-rose-700'
                              : 'text-amber-800'
                          }`}
                        >
                          {row.category}
                        </div>
                        <div className="text-xs text-slate-500">{row.sourcePage}</div>
                      </td>
                      <td className="px-4 py-3 text-slate-900 align-top">
                        <div className="font-semibold">{row.description}</div>
                      </td>
                      <td className="px-4 py-3 text-slate-700 font-semibold whitespace-nowrap align-top">
                        {row.staffName}
                      </td>
                      <td
                        className={`px-4 py-3 text-right font-mono font-black tabular-nums whitespace-nowrap align-top ${
                          row.direction === 'received'
                            ? 'text-emerald-700'
                            : row.direction === 'paid'
                            ? 'text-rose-700'
                            : 'text-slate-800'
                        }`}
                      >
                        {row.direction === 'received'
                          ? `+ Rs. ${fmtMoney(row.amount)}`
                          : row.direction === 'paid'
                          ? `− Rs. ${fmtMoney(row.amount)}`
                          : `Rs. ${fmtMoney(row.amount)}`}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Mobile Card View (Zero Horizontal Scroll) */}
          <div className="md:hidden divide-y divide-slate-200 max-h-[520px] overflow-y-auto" data-testid="unified-transactions-mobile">
            {unifiedFilteredRows.length === 0 ? (
              <div className="px-4 py-8 text-center text-xs text-slate-500 font-semibold">
                No transactions match the selected date or category filter.
              </div>
            ) : (
              unifiedFilteredRows.map((row) => (
                <div key={row.id} className="p-3.5 space-y-1.5 text-xs bg-white">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div
                        className={`font-black ${
                          row.direction === 'received'
                            ? 'text-emerald-700'
                            : row.direction === 'paid'
                            ? 'text-rose-700'
                            : 'text-amber-800'
                        }`}
                      >
                        {row.category}
                      </div>
                      <div className="text-[11px] font-mono text-slate-500">
                        {row.formattedDate} · {row.formattedTime}
                      </div>
                    </div>
                    <div
                      className={`font-mono font-black tabular-nums shrink-0 text-sm ${
                        row.direction === 'received'
                          ? 'text-emerald-700'
                          : row.direction === 'paid'
                          ? 'text-rose-700'
                          : 'text-slate-800'
                      }`}
                    >
                      {row.direction === 'received'
                        ? `+ Rs. ${fmtMoney(row.amount)}`
                        : row.direction === 'paid'
                        ? `− Rs. ${fmtMoney(row.amount)}`
                        : `Rs. ${fmtMoney(row.amount)}`}
                    </div>
                  </div>
                  <div className="font-semibold text-slate-900 break-words">{row.description}</div>
                  <div className="flex items-center justify-between text-[11px] text-slate-500">
                    <span>Staff: {row.staffName}</span>
                    <span>{row.sourcePage}</span>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

        {/* ================================================================= */}
        {/* MONTHLY & YEARLY SUMMARY REGISTER                                 */}
        {/* ================================================================= */}
        <section
          data-testid="details-monthly-yearly-summary"
          className="bg-white border-2 border-amber-400/75 rounded-2xl overflow-hidden shadow-md"
        >
          <div className="px-4 py-3 lg:px-5 bg-gradient-to-r from-amber-50 via-white to-amber-50 border-b border-amber-300 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="flex items-center gap-1 p-1 bg-white border border-slate-300 rounded-xl text-xs lg:text-sm">
                <button
                  type="button"
                  onClick={() => setSummaryMode('month')}
                  className={`px-3.5 py-1.5 rounded-lg font-black cursor-pointer ${
                    summaryMode === 'month' ? 'bg-amber-500 text-slate-950' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Monthly Summary
                </button>
                <button
                  type="button"
                  onClick={() => setSummaryMode('year')}
                  className={`px-3.5 py-1.5 rounded-lg font-black cursor-pointer ${
                    summaryMode === 'year' ? 'bg-amber-500 text-slate-950' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Yearly Summary
                </button>
              </div>
              <span className="text-xs lg:text-sm font-black text-amber-800">{periodSummary.periodLabel}</span>
            </div>
            <AppYearPickerButton
              year={selectedYear}
              onChange={(y) => setSelectedDateIso(`${y}-${String(selectedMonth).padStart(2, '0')}-01`)}
              minYear={1990}
              maxYear={2150}
            />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5 p-4 bg-slate-50 text-xs lg:text-sm">
            <div className="p-3 rounded-xl bg-white border border-slate-200">
              <span className="text-[11px] font-bold text-slate-500 block">Today Sale (+)</span>
              <strong className="font-mono text-sm lg:text-base font-black text-emerald-700">Rs. {fmtMoney(periodSummary.todaySaleTotal)}</strong>
            </div>
            <div className="p-3 rounded-xl bg-white border border-slate-200">
              <span className="text-[11px] font-bold text-slate-500 block">Credit Recovery (+)</span>
              <strong className="font-mono text-sm lg:text-base font-black text-emerald-700">Rs. {fmtMoney(periodSummary.creditRecoveryTotal)}</strong>
            </div>
            <div className="p-3 rounded-xl bg-white border border-slate-200">
              <span className="text-[11px] font-bold text-slate-500 block">Bank Received (+)</span>
              <strong className="font-mono text-sm lg:text-base font-black text-emerald-700">Rs. {fmtMoney(periodSummary.bankRecoveryTotal)}</strong>
            </div>
            <div className="p-3 rounded-xl bg-white border border-slate-200">
              <span className="text-[11px] font-bold text-slate-500 block">Easypaisa Rec (+)</span>
              <strong className="font-mono text-sm lg:text-base font-black text-emerald-700">Rs. {fmtMoney(periodSummary.easypaisaReceivedTotal)}</strong>
            </div>
            <div className="p-3 rounded-xl bg-white border border-slate-200">
              <span className="text-[11px] font-bold text-slate-500 block">Purchase (−)</span>
              <strong className="font-mono text-sm lg:text-base font-black text-rose-700">Rs. {fmtMoney(periodSummary.purchaseTotal)}</strong>
            </div>
            <div className="p-3 rounded-xl bg-white border border-slate-200">
              <span className="text-[11px] font-bold text-slate-500 block">EP Paid / Bank Paid</span>
              <strong className="font-mono text-sm lg:text-base font-black text-rose-700">
                {fmtMoney(periodSummary.easypaisaPaidTotal)} / {fmtMoney(periodSummary.bankPaidTotal)}
              </strong>
            </div>
            <div className="p-3 rounded-xl bg-amber-50 border-2 border-amber-300">
              <span className="text-[11px] font-bold text-amber-800 block">End Re Cash</span>
              <strong className="font-mono text-sm lg:text-base font-black text-amber-900">Rs. {fmtMoney(periodSummary.reCashEnd)}</strong>
            </div>
          </div>
        </section>

        {/* ================================================================= */}
        {/* DAILY HISTORY (DATE-WISE SAVED / UNSAVED RECORDS & LOCKS)         */}
        {/* ================================================================= */}
        <section
          data-testid="section-daily-history"
          className="bg-white border-2 border-amber-400/80 rounded-2xl overflow-hidden shadow-md"
        >
          <div className="px-4 py-3.5 lg:px-5 bg-gradient-to-r from-amber-50 via-white to-amber-50 border-b border-amber-300 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base lg:text-lg font-black uppercase tracking-wide text-slate-900 flex items-center gap-2">
                <Calendar className="w-4 h-4 lg:w-5 lg:h-5 text-amber-600" />
                <span>Daily History</span>
              </h2>
              <p className="text-xs text-slate-600 font-medium">
                Date-wise accounting totals, Saved / Locked status, and authorized day-by-day Save &amp; Edit controls
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs lg:text-sm">
              <div className="inline-flex items-center p-1 bg-white border border-slate-300 rounded-xl">
                {(['all', 'saved', 'unsaved'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setHistoryFilterMode(mode)}
                    className={`px-3 py-1.5 rounded-lg font-bold cursor-pointer ${
                      historyFilterMode === mode
                        ? 'bg-amber-500 text-slate-950'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {mode === 'all' ? 'All Days' : mode === 'saved' ? 'Saved / Locked' : 'Unsaved'}
                  </button>
                ))}
              </div>
              <span className="px-3 py-1.5 rounded-xl bg-slate-100 border border-slate-300 text-slate-800 font-mono font-bold">
                Days: {filteredDailyHistoryRows.length}
              </span>
            </div>
          </div>

          {/* Desktop Daily History Table */}
          <div
            onWheel={handleHorizontalWheelScroll}
            className="hidden md:block overflow-x-auto max-h-[460px] overflow-y-auto hisab-scrollbar-visible"
          >
            <table className="w-full min-w-[820px] text-xs lg:text-sm border-collapse" data-testid="details-daily-history-table">
              <thead className="sticky top-0 z-10 bg-slate-100 text-slate-700 border-b border-slate-200 font-black">
                <tr>
                  <th className="text-left px-4 py-3 whitespace-nowrap">Date</th>
                  <th className="text-right px-4 py-3 whitespace-nowrap">Transactions</th>
                  <th className="text-right px-4 py-3 whitespace-nowrap text-emerald-700">Total Received</th>
                  <th className="text-right px-4 py-3 whitespace-nowrap text-rose-700">Total Paid</th>
                  <th className="text-right px-4 py-3 whitespace-nowrap">Daily Totals (Re Cash)</th>
                  <th className="text-left px-4 py-3 whitespace-nowrap">Status</th>
                  <th className="text-right px-4 py-3 whitespace-nowrap">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredDailyHistoryRows.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-7 text-center text-slate-500 font-semibold">
                      No daily accounting records match your filter.
                    </td>
                  </tr>
                ) : (
                  filteredDailyHistoryRows.map((row) => {
                    const isSelected = row.dateIso === selectedDateIso;
                    const isRowUnlocked = Boolean(
                      row.isLocked && canAuthorizeSavedEdit && editingUnlockedDates[row.dateIso]
                    );
                    return (
                      <tr
                        key={row.dateIso}
                        data-testid={`details-history-row-${row.dateIso}`}
                        className={isSelected ? 'bg-amber-50' : 'hover:bg-amber-50/40'}
                      >
                        <td className="px-4 py-3 whitespace-nowrap">
                          <div className="font-bold text-slate-900 flex items-center gap-1.5">
                            <span>{row.formattedDate}</span>
                            {isSelected && (
                              <span className="text-[11px] font-black bg-amber-500 text-slate-950 px-2 py-0.5 rounded">
                                Active
                              </span>
                            )}
                          </div>
                          <div className="text-xs font-mono text-slate-500">
                            {row.dateIso} · {row.dayName}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-black tabular-nums text-slate-800">
                          {row.totalTransactions}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-black tabular-nums text-emerald-700">
                          + Rs. {fmtMoney(row.totalReceived)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-black tabular-nums text-rose-700">
                          − Rs. {fmtMoney(row.totalPaid)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums">
                          <div className="font-black text-amber-800">Re: Rs. {fmtMoney(row.reCash)}</div>
                          <div className="text-[11px] text-slate-500">
                            Open: {fmtMoney(row.openingCash)} · Cash: {fmtMoney(row.totalCash)}
                            {row.hasPCashEntered && row.pCash !== undefined ? ` · P: ${fmtMoney(row.pCash)}` : ''}
                          </div>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span
                            data-testid={`details-history-status-${row.dateIso}`}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-bold text-xs border ${
                              isRowUnlocked
                                ? 'bg-amber-100 text-amber-900 border-amber-400'
                                : row.isLocked
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                                : 'bg-slate-100 text-slate-700 border-slate-300'
                            }`}
                          >
                            {isRowUnlocked ? (
                              <>
                                <Unlock className="w-3.5 h-3.5" /> Editing
                              </>
                            ) : row.isLocked ? (
                              <>
                                <Lock className="w-3.5 h-3.5" /> Saved / Locked
                              </>
                            ) : (
                              'Unsaved'
                            )}
                          </span>
                          {row.lastEditedAt ? (
                            <div className="text-[11px] text-amber-700 mt-0.5 font-semibold">
                              Edited: {row.lastEditedBy || 'Owner'}
                            </div>
                          ) : row.savedAt ? (
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              By: {row.savedBy || 'Owner'}
                            </div>
                          ) : null}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              data-testid={`details-history-open-${row.dateIso}`}
                              onClick={() => {
                                setSelectedDateIso(row.dateIso);
                                scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
                              }}
                              className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold cursor-pointer"
                            >
                              Open
                            </button>
                            {!row.isLocked ? (
                              <button
                                type="button"
                                data-testid={`details-history-save-${row.dateIso}`}
                                onClick={() => handleSaveDayAccounting(row.dateIso, 'save')}
                                className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-black cursor-pointer inline-flex items-center gap-1"
                              >
                                <Save className="w-3.5 h-3.5" /> Save
                              </button>
                            ) : isRowUnlocked ? (
                              <button
                                type="button"
                                data-testid={`details-history-save-changes-${row.dateIso}`}
                                onClick={() => handleSaveDayAccounting(row.dateIso, 'save_changes')}
                                className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-black cursor-pointer inline-flex items-center gap-1"
                              >
                                <Save className="w-3.5 h-3.5" /> Save Changes
                              </button>
                            ) : canAuthorizeSavedEdit ? (
                              <button
                                type="button"
                                data-testid={`details-history-edit-${row.dateIso}`}
                                onClick={() => handleUnlockDateForEdit(row.dateIso)}
                                className="px-3 py-1.5 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-400 font-black cursor-pointer inline-flex items-center gap-1"
                              >
                                <Unlock className="w-3.5 h-3.5" /> Edit
                              </button>
                            ) : (
                              <span className="px-2.5 py-1 rounded-lg bg-slate-100 border border-slate-300 text-slate-500 font-bold">
                                Locked
                              </span>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Mobile Daily History Cards (Zero Horizontal Scroll) */}
          <div className="md:hidden divide-y divide-slate-200 max-h-[420px] overflow-y-auto" data-testid="details-daily-history-mobile">
            {filteredDailyHistoryRows.length === 0 ? (
              <div className="px-4 py-6 text-center text-xs text-slate-500 font-semibold">
                No daily accounting records match your filter.
              </div>
            ) : (
              filteredDailyHistoryRows.map((row) => {
                const isSelected = row.dateIso === selectedDateIso;
                const isRowUnlocked = Boolean(
                  row.isLocked && canAuthorizeSavedEdit && editingUnlockedDates[row.dateIso]
                );
                return (
                  <div
                    key={row.dateIso}
                    className={`p-3.5 space-y-2 text-xs ${isSelected ? 'bg-amber-50' : 'bg-white'}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-black text-slate-900">{row.formattedDate}</div>
                        <div className="text-[11px] font-mono text-slate-500">
                          {row.dateIso} · {row.dayName} · {row.totalTransactions} tx
                        </div>
                      </div>
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-bold text-[11px] border shrink-0 ${
                          isRowUnlocked
                            ? 'bg-amber-100 text-amber-900 border-amber-400'
                            : row.isLocked
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                            : 'bg-slate-100 text-slate-700 border-slate-300'
                        }`}
                      >
                        {isRowUnlocked ? 'Editing' : row.isLocked ? 'Saved / Locked' : 'Unsaved'}
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-2 bg-slate-50 border border-slate-200 rounded-lg p-2 font-mono text-[11px]">
                      <div>
                        <span className="text-[10px] text-slate-500 block">Received</span>
                        <strong className="text-emerald-700">+ {fmtMoney(row.totalReceived)}</strong>
                      </div>
                      <div>
                        <span className="text-[10px] text-slate-500 block">Paid</span>
                        <strong className="text-rose-700">− {fmtMoney(row.totalPaid)}</strong>
                      </div>
                      <div className="text-right">
                        <span className="text-[10px] text-slate-500 block">Re Cash</span>
                        <strong className="text-amber-800">{fmtMoney(row.reCash)}</strong>
                      </div>
                    </div>
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedDateIso(row.dateIso);
                          scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
                        }}
                        className="px-3 py-1.5 rounded-lg bg-slate-100 text-slate-800 font-bold cursor-pointer"
                      >
                        Open
                      </button>
                      {!row.isLocked ? (
                        <button
                          type="button"
                          onClick={() => handleSaveDayAccounting(row.dateIso, 'save')}
                          className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-black cursor-pointer"
                        >
                          Save
                        </button>
                      ) : isRowUnlocked ? (
                        <button
                          type="button"
                          onClick={() => handleSaveDayAccounting(row.dateIso, 'save_changes')}
                          className="px-3 py-1.5 rounded-lg bg-amber-500 text-slate-950 font-black cursor-pointer"
                        >
                          Save Changes
                        </button>
                      ) : canAuthorizeSavedEdit ? (
                        <button
                          type="button"
                          onClick={() => handleUnlockDateForEdit(row.dateIso)}
                          className="px-3 py-1.5 rounded-lg bg-amber-100 text-amber-900 border border-amber-400 font-black cursor-pointer"
                        >
                          Edit
                        </button>
                      ) : null}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>

        {/* DAILY ACCOUNTING SAVE & EDIT AUDIT HISTORY */}
        {dayAuditLogs.length > 0 && (
          <section
            data-testid="details-day-audit-history"
            className="bg-white border-2 border-amber-400/75 rounded-2xl overflow-hidden shadow-md"
          >
            <div className="px-4 py-3 bg-gradient-to-r from-amber-50 via-white to-amber-50 border-b border-amber-300 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <History className="w-4 h-4 text-emerald-700" />
                <h3 className="text-sm lg:text-base font-black text-slate-900">
                  Daily Accounting Save &amp; Edit Audit History
                </h3>
              </div>
              <span className="text-xs font-mono text-slate-500">{dayAuditLogs.length} entries</span>
            </div>
            <div className="divide-y divide-slate-200 text-xs lg:text-sm max-h-56 overflow-y-auto hisab-scrollbar-visible">
              {dayAuditLogs.map((entry) => (
                <div key={entry.id} className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-bold text-amber-800">
                      {formatReadableDateFromIso(entry.dateIso)}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded text-[11px] font-black uppercase ${
                        entry.action === 'edited'
                          ? 'bg-amber-100 text-amber-900 border border-amber-300'
                          : 'bg-emerald-50 text-emerald-800 border border-emerald-300'
                      }`}
                    >
                      {entry.action === 'edited' ? 'Edited & Re-Locked' : 'Saved & Locked'}
                    </span>
                    {entry.summary && <span className="text-slate-700">{entry.summary}</span>}
                  </div>
                  <div className="text-xs font-mono text-slate-500">
                    {entry.actorEmail} ({entry.actorRole}) · {new Date(entry.timestamp).toLocaleString('en-PK')}
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* OPENING CASH EDIT AUDIT LOG HISTORY */}
        {auditLogs.length > 0 && (
          <section
            data-testid="details-opening-cash-audit"
            className="bg-white border-2 border-amber-400/75 rounded-2xl overflow-hidden shadow-md"
          >
            <div className="px-4 py-3 bg-gradient-to-r from-amber-50 via-white to-amber-50 border-b border-amber-300 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <History className="w-4 h-4 text-amber-700" />
                <h3 className="text-sm lg:text-base font-black text-slate-900">
                  Opening Cash Edit Audit History
                </h3>
              </div>
              <span className="text-xs font-mono text-slate-500">{auditLogs.length} entries</span>
            </div>
            <div className="divide-y divide-slate-200 text-xs lg:text-sm max-h-52 overflow-y-auto hisab-scrollbar-visible">
              {auditLogs.map((a) => (
                <div key={a.id} className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-mono font-bold text-amber-800">{formatReadableDateFromIso(a.dateIso)}</span>
                    <span className="text-slate-400 mx-1.5">·</span>
                    <span className="font-semibold text-slate-900">
                      Rs. {fmtMoney(a.previousAmount)} → Rs. {fmtMoney(a.newAmount)}
                    </span>
                    {a.reason && <span className="text-slate-500 ml-2">({a.reason})</span>}
                  </div>
                  <div className="text-xs font-mono text-slate-500">
                    {a.actorEmail} ({a.actorRole}) · {new Date(a.timestamp).toLocaleString('en-PK')}
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* ================================================================= */}
        {/* BOTTOM SECTION: REMAINING ALL DAYS CREDIT                         */}
        {/* ================================================================= */}
        <section
          data-testid="section-remaining-all-days-credit"
          className="bg-white text-slate-900 border-2 border-amber-400 rounded-2xl p-4 sm:p-5 shadow-md"
        >
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div>
              <h2 className="text-base lg:text-lg font-black uppercase tracking-wide text-slate-900">
                Remaining All Days Credit
              </h2>
              <p className="text-xs lg:text-sm text-slate-600 mt-0.5">
                Total credit given across all saved days − Total credit recovered across all saved days = Remaining Credit
              </p>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs lg:text-sm">
              <div className="bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5">
                <span className="text-slate-500 block text-[11px] font-bold uppercase">Prev. Credit</span>
                <strong className="text-sm lg:text-base font-mono font-black tabular-nums text-slate-900">
                  Rs. {fmtMoney(allDaysCredit.previousRemainingCredit)}
                </strong>
              </div>
              <div className="bg-rose-50 border border-rose-200 rounded-xl px-3.5 py-2.5">
                <span className="text-rose-700 block text-[11px] font-bold uppercase">+ Today Qarz</span>
                <strong className="text-sm lg:text-base font-mono font-black tabular-nums text-rose-700">
                  Rs. {fmtMoney(allDaysCredit.todayQarz)}
                </strong>
              </div>
              <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-3.5 py-2.5">
                <span className="text-emerald-700 block text-[11px] font-bold uppercase">− Today Receive</span>
                <strong className="text-sm lg:text-base font-mono font-black tabular-nums text-emerald-700">
                  Rs. {fmtMoney(allDaysCredit.todayKarazReceive)}
                </strong>
              </div>
              <div className="bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5">
                <span className="text-slate-500 block text-[11px] font-bold uppercase">All Given / Rec</span>
                <strong className="text-xs lg:text-sm font-mono font-black tabular-nums text-slate-800">
                  {fmtMoney(allDaysCredit.totalCreditGivenAllDays)} / {fmtMoney(allDaysCredit.totalCreditRecoveredAllDays)}
                </strong>
              </div>
              <div className="bg-gradient-to-r from-amber-400 to-yellow-400 border border-amber-500 rounded-xl px-4 py-2.5 flex flex-col justify-center col-span-2 sm:col-span-1 shadow-xs">
                <span className="text-slate-900 block text-[11px] font-black uppercase">Remaining Credit</span>
                <strong
                  data-testid="remaining-all-days-credit-value"
                  className="text-lg lg:text-xl font-mono font-black tabular-nums text-slate-950"
                >
                  Rs. {fmtMoney(allDaysCredit.remainingAllDaysCredit)}
                </strong>
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* CONFIRMATION MODAL FOR DELETIONS */}
      {pendingDeleteAction && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div
            data-testid="delete-confirm-modal"
            className="w-full max-w-md bg-white border-2 border-rose-500 rounded-2xl p-6 space-y-4 text-sm shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-black text-rose-700">{pendingDeleteAction.title}</h3>
              <button
                type="button"
                onClick={() => setPendingDeleteAction(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-slate-700 font-semibold">{pendingDeleteAction.description}</p>
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
              <button
                type="button"
                data-testid="delete-confirm-cancel"
                onClick={() => setPendingDeleteAction(null)}
                className="px-4 py-2.5 rounded-xl border border-slate-300 text-slate-700 font-bold cursor-pointer hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                data-testid="delete-confirm-proceed"
                onClick={() => {
                  pendingDeleteAction.onConfirm();
                  setPendingDeleteAction(null);
                  notify('info', 'Entry deleted cleanly.');
                }}
                className="px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-black cursor-pointer"
              >
                Confirm Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 1: PURCHASE PAYMENT SPLIT EDITOR */}
      {splitEditorTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveSplitEditor}
            className="w-full max-w-md bg-white rounded-2xl border-2 border-amber-500 shadow-2xl p-6 space-y-4 text-sm"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="text-base font-black text-slate-900 flex items-center gap-1.5">
                  <Edit3 className="w-4 h-4 text-amber-600" />
                  <span>Split Purchase Payment</span>
                </h3>
                <p className="text-xs text-slate-500 font-semibold mt-0.5">
                  {splitEditorTarget.label} · Bill Total: Rs. {fmtMoney(splitEditorTarget.total)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSplitEditorTarget(null)}
                className="p-1 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <label className="font-bold text-slate-700">Cash Paid (Cash Drawer)</label>
                <input
                  type="number"
                  step="any"
                  min="0"
                  value={splitEditorTarget.cashAmount}
                  onChange={(e) =>
                    setSplitEditorTarget({ ...splitEditorTarget, cashAmount: e.target.value })
                  }
                  className="w-40 h-10 text-right font-mono font-black tabular-nums px-3 rounded-xl border border-slate-300 bg-slate-50 text-slate-900"
                />
              </div>

              {store.accounts.map((a) => (
                <div key={a.id} className="flex items-center justify-between gap-3">
                  <label className="font-bold text-slate-700">{a.name} Paid</label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    value={splitEditorTarget.accountAmounts[a.id] ?? ''}
                    onChange={(e) =>
                      setSplitEditorTarget({
                        ...splitEditorTarget,
                        accountAmounts: {
                          ...splitEditorTarget.accountAmounts,
                          [a.id]: e.target.value,
                        },
                      })
                    }
                    className="w-40 h-10 text-right font-mono font-black tabular-nums px-3 rounded-xl border border-slate-300 bg-slate-50 text-slate-900"
                  />
                </div>
              ))}

              <div className="flex items-center justify-between gap-3">
                <label className="font-bold text-amber-800">Credit (Remaining Unpaid)</label>
                <input
                  type="number"
                  step="any"
                  min="0"
                  value={splitEditorTarget.creditAmount}
                  onChange={(e) =>
                    setSplitEditorTarget({ ...splitEditorTarget, creditAmount: e.target.value })
                  }
                  className="w-40 h-10 text-right font-mono font-black tabular-nums px-3 rounded-xl border border-amber-400 bg-amber-50 text-amber-900"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setSplitEditorTarget(null)}
                className="px-4 py-2.5 rounded-xl border border-slate-300 text-slate-700 font-bold cursor-pointer hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black cursor-pointer"
              >
                Save Split
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL 2: ACCOUNT TRANSFER */}
      {isTransferOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleAddTransfer}
            className="w-full max-w-md bg-white rounded-2xl border-2 border-amber-500 shadow-2xl p-6 space-y-4 text-sm"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-black text-slate-900 flex items-center gap-1.5">
                <ArrowLeftRight className="w-4 h-4 text-amber-600" />
                <span>Account-to-Account Transfer</span>
              </h3>
              <button
                type="button"
                onClick={() => setIsTransferOpen(false)}
                className="p-1 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-600 font-semibold">
              Moves funds cleanly between Cash Drawer, {easypaisaLabel}, {bankLabel}, or custom accounts — added to cash only once without double counting.
            </p>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="font-bold text-slate-700 block mb-1">From Account</label>
                <select
                  value={trFrom}
                  onChange={(e) => setTrFrom(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-slate-50 text-slate-900 font-bold"
                >
                  {paymentAccountOptions.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="font-bold text-slate-700 block mb-1">To Account</label>
                <select
                  value={trTo}
                  onChange={(e) => setTrTo(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-slate-50 text-slate-900 font-bold"
                >
                  {paymentAccountOptions.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-3">
              <div>
                <label className="font-bold text-slate-700 block mb-1">Amount (Rs.)</label>
                <input
                  type="number"
                  step="any"
                  min="0"
                  value={trAmount}
                  onChange={(e) => setTrAmount(e.target.value)}
                  placeholder="0"
                  className="w-full h-11 px-3 rounded-xl border border-slate-300 bg-slate-50 text-slate-900 font-mono font-black text-right tabular-nums"
                />
              </div>
              <div>
                <label className="font-bold text-slate-700 block mb-1">Details / Reference</label>
                <input
                  type="text"
                  value={trDetails}
                  onChange={(e) => setTrDetails(e.target.value)}
                  placeholder="e.g. Transfer to Cash Drawer"
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-slate-50 text-slate-900"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setIsTransferOpen(false)}
                className="px-4 py-2.5 rounded-xl border border-slate-300 text-slate-700 font-bold cursor-pointer hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black cursor-pointer"
              >
                Record Transfer
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL 3: CREATE CUSTOM ACCOUNT */}
      {isAddAccountOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleAddCustomAccount}
            className="w-full max-w-md bg-white rounded-2xl border-2 border-amber-500 shadow-2xl p-6 space-y-4 text-sm"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-black text-slate-900">
                Create Custom Account (Separate Ledger)
              </h3>
              <button
                type="button"
                onClick={() => setIsAddAccountOpen(false)}
                className="p-1 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="font-bold text-slate-700 block mb-1">
                  Account Name (e.g. JazzCash, HBL, Meezan Bank)
                </label>
                <input
                  type="text"
                  value={newAccountName}
                  onChange={(e) => setNewAccountName(e.target.value)}
                  placeholder="JazzCash"
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-slate-50 text-slate-900 font-bold"
                />
              </div>
              <div>
                <label className="font-bold text-slate-700 block mb-1">
                  Initial Opening Balance (Rs.)
                </label>
                <input
                  type="number"
                  step="any"
                  value={newAccountOpening}
                  onChange={(e) => setNewAccountOpening(e.target.value)}
                  className="w-full h-11 px-3 rounded-xl border border-slate-300 bg-slate-50 text-slate-900 font-mono font-black text-right tabular-nums"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setIsAddAccountOpen(false)}
                className="px-4 py-2.5 rounded-xl border border-slate-300 text-slate-700 font-bold cursor-pointer hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black cursor-pointer"
              >
                Create Account
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL 4: RENAME WALLET / ACCOUNT LABEL */}
      {renameTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleRenameAccount}
            className="w-full max-w-sm bg-white rounded-2xl border-2 border-amber-500 shadow-2xl p-6 space-y-4 text-sm"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-black text-slate-900">Rename Account Label</h3>
              <button
                type="button"
                onClick={() => setRenameTarget(null)}
                className="p-1 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="font-bold text-slate-700 block mb-1">
                Account Label (e.g. Easypaisa, JazzCash, Mobile Wallet, HBL)
              </label>
              <input
                type="text"
                aria-label="Account Label"
                value={renameTarget.name}
                onChange={(e) => setRenameTarget({ ...renameTarget, name: e.target.value })}
                className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-slate-50 text-slate-900 font-bold"
                autoFocus
              />
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setRenameTarget(null)}
                className="px-4 py-2.5 rounded-xl border border-slate-300 text-slate-700 font-bold cursor-pointer hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black cursor-pointer"
              >
                Save Label
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL 5: EDIT REGISTER ENTRY */}
      {editingRow && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveEditedRow}
            className="w-full max-w-md bg-white rounded-2xl border-2 border-amber-500 shadow-2xl p-6 space-y-4 text-sm"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-black text-slate-900 flex items-center gap-1.5">
                <Edit3 className="w-4 h-4 text-amber-600" />
                <span>Edit Register Entry</span>
              </h3>
              <button
                type="button"
                onClick={() => setEditingRow(null)}
                className="p-1 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {editingRow.kind === 'purchase' && (
              <div className="space-y-3">
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Supplier Name</label>
                  <input
                    type="text"
                    value={editingRow.supplierName}
                    onChange={(e) => setEditingRow({ ...editingRow, supplierName: e.target.value })}
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-slate-50 text-slate-900 font-bold"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Payment Method</label>
                    <select
                      value={editingRow.paymentMethod}
                      onChange={(e) => setEditingRow({ ...editingRow, paymentMethod: e.target.value })}
                      className="w-full h-10 px-2.5 rounded-xl border border-slate-300 bg-slate-50 text-slate-900 font-bold"
                    >
                      <option value="cash">Cash</option>
                      {store.accounts.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                        </option>
                      ))}
                      <option value="credit">Credit</option>
                    </select>
                  </div>
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Amount (Rs.)</label>
                    <input
                      type="number"
                      step="any"
                      value={editingRow.amount}
                      onChange={(e) => setEditingRow({ ...editingRow, amount: e.target.value })}
                      className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-slate-50 text-slate-900 font-mono font-black text-right tabular-nums"
                    />
                  </div>
                </div>
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Notes</label>
                  <input
                    type="text"
                    value={editingRow.notes}
                    onChange={(e) => setEditingRow({ ...editingRow, notes: e.target.value })}
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-slate-50 text-slate-900"
                  />
                </div>
              </div>
            )}

            {editingRow.kind === 'qarz' && (
              <div className="space-y-3">
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Customer Name</label>
                  <input
                    type="text"
                    readOnly={editingRow.source === 'auto_ledger'}
                    value={editingRow.customerName}
                    onChange={(e) => setEditingRow({ ...editingRow, customerName: e.target.value })}
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-slate-50 text-slate-900 font-bold"
                  />
                </div>
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Details</label>
                  <input
                    type="text"
                    value={editingRow.details}
                    onChange={(e) => setEditingRow({ ...editingRow, details: e.target.value })}
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-slate-50 text-slate-900"
                  />
                </div>
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Amount (Rs.)</label>
                  <input
                    type="number"
                    step="any"
                    value={editingRow.amount}
                    onChange={(e) => setEditingRow({ ...editingRow, amount: e.target.value })}
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-slate-50 text-slate-900 font-mono font-black text-right tabular-nums"
                  />
                </div>
              </div>
            )}

            {editingRow.kind === 'karaz' && (
              <div className="space-y-3">
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Customer Name</label>
                  <input
                    type="text"
                    readOnly={editingRow.source === 'auto_ledger'}
                    value={editingRow.customerName}
                    onChange={(e) => setEditingRow({ ...editingRow, customerName: e.target.value })}
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-slate-50 text-slate-900 font-bold"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Account</label>
                    <select
                      value={editingRow.receiveToAccountId}
                      onChange={(e) =>
                        setEditingRow({ ...editingRow, receiveToAccountId: e.target.value })
                      }
                      className="w-full h-10 px-2.5 rounded-xl border border-slate-300 bg-slate-50 text-slate-900 font-bold"
                    >
                      {paymentAccountOptions.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Amount (Rs.)</label>
                    <input
                      type="number"
                      step="any"
                      value={editingRow.amount}
                      onChange={(e) => setEditingRow({ ...editingRow, amount: e.target.value })}
                      className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-slate-50 text-slate-900 font-mono font-black text-right tabular-nums"
                    />
                  </div>
                </div>
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Details</label>
                  <input
                    type="text"
                    value={editingRow.details}
                    onChange={(e) => setEditingRow({ ...editingRow, details: e.target.value })}
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-slate-50 text-slate-900"
                  />
                </div>
              </div>
            )}

            {editingRow.kind === 'expense' && (
              <div className="space-y-3">
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Expense Name</label>
                  <input
                    type="text"
                    value={editingRow.name}
                    onChange={(e) => setEditingRow({ ...editingRow, name: e.target.value })}
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-slate-50 text-slate-900 font-bold"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Paid From</label>
                    <select
                      value={editingRow.paidFromAccountId}
                      onChange={(e) =>
                        setEditingRow({ ...editingRow, paidFromAccountId: e.target.value })
                      }
                      className="w-full h-10 px-2.5 rounded-xl border border-slate-300 bg-slate-50 text-slate-900 font-bold"
                    >
                      {paymentAccountOptions.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Amount (Rs.)</label>
                    <input
                      type="number"
                      step="any"
                      value={editingRow.amount}
                      onChange={(e) => setEditingRow({ ...editingRow, amount: e.target.value })}
                      className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-slate-50 text-slate-900 font-mono font-black text-right tabular-nums"
                    />
                  </div>
                </div>
              </div>
            )}

            {editingRow.kind === 'account_tx' && (
              <div className="space-y-3">
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Transaction Details</label>
                  <input
                    type="text"
                    value={editingRow.details}
                    onChange={(e) => setEditingRow({ ...editingRow, details: e.target.value })}
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-slate-50 text-slate-900 font-bold"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="font-bold text-emerald-700 block mb-1">Paid (+ Deposit to Acct)</label>
                    <input
                      type="number"
                      step="any"
                      value={editingRow.paid}
                      onChange={(e) => setEditingRow({ ...editingRow, paid: e.target.value })}
                      className="w-full h-10 px-3 rounded-xl border border-emerald-400 bg-emerald-50/40 text-emerald-800 font-mono font-black text-right tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="font-bold text-rose-700 block mb-1">Received (− Withdraw to Cash)</label>
                    <input
                      type="number"
                      step="any"
                      value={editingRow.received}
                      onChange={(e) => setEditingRow({ ...editingRow, received: e.target.value })}
                      className="w-full h-10 px-3 rounded-xl border border-rose-400 bg-rose-50/40 text-rose-800 font-mono font-black text-right tabular-nums"
                    />
                  </div>
                </div>
              </div>
            )}

            {editingRow.kind === 'transfer' && (
              <div className="space-y-3">
                <div className="px-3.5 py-2.5 rounded-xl bg-amber-50 border border-amber-300 text-slate-700 font-bold">
                  Route:{' '}
                  <span className="text-amber-800">
                    {paymentAccountOptions.find((o) => o.id === editingRow.fromAccountId)?.label || editingRow.fromAccountId}
                  </span>{' '}
                  →{' '}
                  <span className="text-emerald-700">
                    {paymentAccountOptions.find((o) => o.id === editingRow.toAccountId)?.label || editingRow.toAccountId}
                  </span>
                </div>
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Details</label>
                  <input
                    type="text"
                    value={editingRow.details}
                    onChange={(e) => setEditingRow({ ...editingRow, details: e.target.value })}
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-slate-50 text-slate-900 font-bold"
                  />
                </div>
                <div>
                  <label className="font-bold text-amber-800 block mb-1">Amount (Rs.)</label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    value={editingRow.amount}
                    onChange={(e) => setEditingRow({ ...editingRow, amount: e.target.value })}
                    className="w-full h-10 px-3 rounded-xl border border-amber-400 bg-amber-50 text-amber-900 font-mono font-black text-right tabular-nums"
                  />
                </div>
              </div>
            )}

            {(editingRow.kind === 'kitchen' || editingRow.kind === 'extra') && (
              <div className="space-y-3">
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Description / Details</label>
                  <input
                    type="text"
                    value={editingRow.details}
                    onChange={(e) => setEditingRow({ ...editingRow, details: e.target.value })}
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-slate-50 text-slate-900 font-bold"
                  />
                </div>
                <div>
                  <label className="font-bold text-slate-700 block mb-1">
                    {editingRow.kind === 'kitchen' ? 'Amount (Rs.)' : 'Amount Note (Optional Rs.)'}
                  </label>
                  <input
                    type="number"
                    step="any"
                    value={editingRow.amount}
                    onChange={(e) => setEditingRow({ ...editingRow, amount: e.target.value })}
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-slate-50 text-slate-900 font-mono font-black text-right tabular-nums"
                  />
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setEditingRow(null)}
                className="px-4 py-2.5 rounded-xl border border-slate-300 text-slate-700 font-bold cursor-pointer hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black cursor-pointer"
              >
                Save Changes
              </button>
            </div>
          </form>
        </div>
      )}

      {quickNewCustomerTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleSaveQuickNewCustomer}
            className="bg-white border-2 border-amber-500 rounded-2xl w-full max-w-sm p-6 shadow-2xl space-y-3.5 text-sm"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-black text-slate-900">Add New Customer</h3>
              <span className="font-mono text-xs font-bold text-amber-800 bg-amber-100 border border-amber-300 px-2.5 py-0.5 rounded-md">
                {generateUniqueCustomerCode(customers)}
              </span>
            </div>
            <div>
              <label className="font-bold text-slate-700 block mb-1">Customer Name *</label>
              <input
                type="text"
                required
                value={quickNewCustName}
                onChange={(e) => setQuickNewCustName(e.target.value)}
                className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-slate-50 text-slate-900 font-bold"
              />
            </div>
            <div>
              <label className="font-bold text-slate-700 block mb-1">Mobile Number</label>
              <input
                type="tel"
                value={quickNewCustPhone}
                onChange={(e) => setQuickNewCustPhone(e.target.value)}
                placeholder="03XX-XXXXXXX"
                className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-slate-50 text-slate-900 font-mono"
              />
            </div>
            <div>
              <label className="font-bold text-slate-700 block mb-1">Address (Optional)</label>
              <input
                type="text"
                value={quickNewCustAddress}
                onChange={(e) => setQuickNewCustAddress(e.target.value)}
                className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-slate-50 text-slate-900"
              />
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setQuickNewCustomerTarget(null)}
                className="px-4 py-2.5 rounded-xl border border-slate-300 text-slate-700 font-bold cursor-pointer hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black cursor-pointer"
              >
                Save & Select
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};


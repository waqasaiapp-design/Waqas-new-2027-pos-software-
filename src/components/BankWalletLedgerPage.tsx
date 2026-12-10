import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  BookOpen,
  Calendar,
  CheckCircle2,
  Edit3,
  FileSpreadsheet,
  Landmark,
  Plus,
  Printer,
  Search,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import {
  Customer,
  CustomerLedgerEntry,
  DetailsAccountTxRow,
  DetailsDailyHisabStore,
  DetailsTransferRow,
  ExpenseEntry,
  PurchaseTransaction,
  SaleTransaction,
  StoreBranding,
} from '../types/pos';
import { FullScreenPageHeader } from './FullScreenPageHeader';
import { getLocalTodayIso } from './AppDatePicker';
import {
  AccountHistoryEntry,
  AccountLedgerSnapshot,
  computeAccountLedgerSnapshots,
  createEmptyDayRecord,
  formatLocalTimeFromIso,
  formatReadableDateFromIso,
  getWalletAndBankNames,
  normalizeDetailsDailyHisabStore,
  renameBankAccountInStore,
  renameWalletAccountInStore,
  roundMoney2,
} from '../utils/detailsDailyHisabHelpers';
import { printAccountLedgerReport } from '../utils/printerService';

interface BankWalletLedgerPageProps {
  transactions: SaleTransaction[];
  purchases: PurchaseTransaction[];
  customers: Customer[];
  customerLedgerEntries: CustomerLedgerEntry[];
  expenses: ExpenseEntry[];
  branding?: StoreBranding;
  serverDetailsDailyHisab?: DetailsDailyHisabStore;
  actorEmail?: string;
  onSyncDetailsDailyHisab?: (store: DetailsDailyHisabStore) => void;
  onBackToHome?: () => void;
  onNavigateToDailyHisab?: () => void;
  onNavigateToDetailsDailyHisab?: () => void;
}

type AccountSectionKey = 'bank' | 'easypaisa';

interface AccountDraftState {
  dateIso: string;
  direction: 'received' | 'paid';
  description: string;
  amount: string;
  notes: string;
}

interface EditTxState {
  id: string;
  originalDateIso: string;
  dateIso: string;
  accountId: string;
  accountLabel: string;
  direction: 'received' | 'paid';
  description: string;
  amount: string;
  notes: string;
}

interface EditTransferState {
  id: string;
  originalDateIso: string;
  dateIso: string;
  fromAccountId: string;
  toAccountId: string;
  amount: string;
  details: string;
}

function fmtRs(val: number): string {
  const num = roundMoney2(Number(val) || 0);
  return num.toLocaleString('en-PK', {
    minimumFractionDigits: num % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });
}

function getSourceBadgeText(source: AccountHistoryEntry['source']): string {
  switch (source) {
    case 'auto_sale':
      return 'POS Sale';
    case 'auto_recovery':
      return 'Customer Recovery';
    case 'auto_purchase':
      return 'Purchase Payment';
    case 'auto_expense':
      return 'Expense Payment';
    case 'auto_qarz':
      return 'Qarz Payment';
    case 'transfer_in':
      return 'Transfer In (+)';
    case 'transfer_out':
      return 'Transfer Out (−)';
    default:
      return 'Manual Entry';
  }
}

export const BankWalletLedgerPage: React.FC<BankWalletLedgerPageProps> = ({
  transactions,
  purchases,
  customers,
  customerLedgerEntries,
  expenses,
  branding,
  serverDetailsDailyHisab,
  actorEmail = 'Owner',
  onSyncDetailsDailyHisab,
  onBackToHome,
  onNavigateToDailyHisab,
  onNavigateToDetailsDailyHisab,
}) => {
  const todayIso = getLocalTodayIso();
  const [store, setStore] = useState<DetailsDailyHisabStore>(() =>
    normalizeDetailsDailyHisabStore(serverDetailsDailyHisab)
  );
  const storeRef = useRef<DetailsDailyHisabStore>(store);

  useEffect(() => {
    if (serverDetailsDailyHisab) {
      const normalized = normalizeDetailsDailyHisabStore(serverDetailsDailyHisab);
      storeRef.current = normalized;
      setStore(normalized);
    }
  }, [serverDetailsDailyHisab]);

  const [focusView, setFocusView] = useState<'both' | 'bank' | 'wallet'>('both');
  const [globalDateFrom, setGlobalDateFrom] = useState<string>('');
  const [globalDateTo, setGlobalDateTo] = useState<string>('');
  const [globalSearch, setGlobalSearch] = useState<string>('');

  // Per-account local search/date filter (optional override inside each card)
  const [acctDateFilter, setAcctDateFilter] = useState<Record<AccountSectionKey, string>>({
    bank: '',
    easypaisa: '',
  });
  const [acctTextSearch, setAcctTextSearch] = useState<Record<AccountSectionKey, string>>({
    bank: '',
    easypaisa: '',
  });

  // Add new manual transaction drafts per account (default: Paid / Deposit into account)
  const [drafts, setDrafts] = useState<Record<AccountSectionKey, AccountDraftState>>({
    bank: { dateIso: todayIso, direction: 'paid', description: '', amount: '', notes: '' },
    easypaisa: { dateIso: todayIso, direction: 'paid', description: '', amount: '', notes: '' },
  });

  // Inline Rename Name state (no separate settings page!)
  const [renamingKey, setRenamingKey] = useState<AccountSectionKey | null>(null);
  const [renameDraft, setRenameDraft] = useState<string>('');

  // Inline Opening Balance edit state
  const [editingOpeningKey, setEditingOpeningKey] = useState<AccountSectionKey | null>(null);
  const [openingDraft, setOpeningDraft] = useState<string>('');

  // Edit transaction & Edit transfer modals
  const [editingTx, setEditingTx] = useState<EditTxState | null>(null);
  const [editingTransfer, setEditingTransfer] = useState<EditTransferState | null>(null);

  // New Transfer form state (also accessible from modal or inline panel)
  const [isTransferModalOpen, setIsTransferModalOpen] = useState<boolean>(false);
  const [transferDate, setTransferDate] = useState<string>(todayIso);
  const [transferFrom, setTransferFrom] = useState<string>('cash');
  const [transferTo, setTransferTo] = useState<string>('bank');
  const [transferAmount, setTransferAmount] = useState<string>('');
  const [transferDetails, setTransferDetails] = useState<string>('');

  const [toast, setToast] = useState<string | null>(null);

  const showFeedback = (msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 3200);
  };

  const commitStore = (updater: (prev: DetailsDailyHisabStore) => DetailsDailyHisabStore, msg?: string) => {
    const next = normalizeDetailsDailyHisabStore({
      ...updater(storeRef.current),
      updatedAt: new Date().toISOString(),
    });
    storeRef.current = next;
    setStore(next);
    onSyncDetailsDailyHisab?.(next);
    if (msg) showFeedback(msg);
  };

  const { walletName, bankName } = useMemo(() => getWalletAndBankNames(store), [store]);

  const ledgerData = useMemo(
    () =>
      computeAccountLedgerSnapshots({
        store,
        transactions,
        purchases,
        customers,
        customerLedgerEntries,
        expenses,
      }),
    [store, transactions, purchases, customers, customerLedgerEntries, expenses]
  );

  const bankSnapshot = ledgerData.accounts['bank'];
  const walletSnapshot = ledgerData.accounts['easypaisa'];

  // Filter entries & calculate Opening, Paid (+), Received (−), Closing for each section
  const buildFilteredView = (snap: AccountLedgerSnapshot | undefined, key: AccountSectionKey) => {
    if (!snap) {
      return {
        opening: 0,
        plusTotal: 0,
        minusTotal: 0,
        operatingPlus: 0,
        operatingMinus: 0,
        transferIn: 0,
        transferOut: 0,
        closing: 0,
        rows: [] as AccountHistoryEntry[],
        isFilteredByDate: false,
      };
    }

    const singleDate = acctDateFilter[key].trim();
    const effFrom = singleDate || globalDateFrom.trim();
    const effTo = singleDate || globalDateTo.trim();
    const query = (acctTextSearch[key].trim() || globalSearch.trim()).toLowerCase();
    const isDateFiltered = Boolean(effFrom || effTo);

    // Determine period opening balance cleanly without double-counting
    let periodOpening = snap.initialOpeningBalance;
    if (effFrom) {
      const entriesBefore = snap.entries.filter((e) => e.dateIso < effFrom);
      const deltaBefore = entriesBefore.reduce((sum, e) => sum + e.balanceDelta, 0);
      periodOpening = roundMoney2(snap.initialOpeningBalance + deltaBefore);
    }

    const dateFilteredEntries = snap.entries.filter((e) => {
      if (effFrom && e.dateIso < effFrom) return false;
      if (effTo && e.dateIso > effTo) return false;
      return true;
    });

    const searchedEntries = query
      ? dateFilteredEntries.filter((e) => {
          const srcLabel = getSourceBadgeText(e.source).toLowerCase();
          return (
            e.details.toLowerCase().includes(query) ||
            (e.notes || '').toLowerCase().includes(query) ||
            (e.createdBy || '').toLowerCase().includes(query) ||
            e.formattedDate.toLowerCase().includes(query) ||
            e.dateIso.includes(query) ||
            srcLabel.includes(query) ||
            String(e.received).includes(query) ||
            String(e.paid).includes(query)
          );
        })
      : dateFilteredEntries;

    const operatingPlus = roundMoney2(
      searchedEntries.reduce(
        (s, e) => s + (e.source !== 'transfer_in' && e.balanceDelta > 0 ? e.balanceDelta : 0),
        0
      )
    );
    const transferIn = roundMoney2(
      searchedEntries.reduce(
        (s, e) => s + (e.source === 'transfer_in' && e.balanceDelta > 0 ? e.balanceDelta : 0),
        0
      )
    );
    const operatingMinus = roundMoney2(
      searchedEntries.reduce(
        (s, e) => s + (e.source !== 'transfer_out' && e.balanceDelta < 0 ? Math.abs(e.balanceDelta) : 0),
        0
      )
    );
    const transferOut = roundMoney2(
      searchedEntries.reduce(
        (s, e) => s + (e.source === 'transfer_out' && e.balanceDelta < 0 ? Math.abs(e.balanceDelta) : 0),
        0
      )
    );
    const plusTotal = roundMoney2(operatingPlus + transferIn);
    const minusTotal = roundMoney2(operatingMinus + transferOut);
    const closing = query
      ? snap.currentBalance
      : roundMoney2(periodOpening + plusTotal - minusTotal);

    // Show newest date first while keeping each row's chronological runningBalance intact
    const displayRows = [...searchedEntries].reverse();

    return {
      opening: periodOpening,
      plusTotal,
      minusTotal,
      operatingPlus,
      operatingMinus,
      transferIn,
      transferOut,
      closing,
      rows: displayRows,
      isFilteredByDate: isDateFiltered,
    };
  };

  const bankView = useMemo(
    () => buildFilteredView(bankSnapshot, 'bank'),
    [bankSnapshot, acctDateFilter, acctTextSearch, globalDateFrom, globalDateTo, globalSearch]
  );
  const walletView = useMemo(
    () => buildFilteredView(walletSnapshot, 'easypaisa'),
    [walletSnapshot, acctDateFilter, acctTextSearch, globalDateFrom, globalDateTo, globalSearch]
  );

  // Filtered transfers list
  const filteredTransfers = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    return [...ledgerData.transfers]
      .filter((t) => {
        if (globalDateFrom && t.dateIso < globalDateFrom) return false;
        if (globalDateTo && t.dateIso > globalDateTo) return false;
        if (q) {
          return (
            t.fromLabel.toLowerCase().includes(q) ||
            t.toLabel.toLowerCase().includes(q) ||
            (t.details || '').toLowerCase().includes(q) ||
            t.dateIso.includes(q) ||
            String(t.amount).includes(q)
          );
        }
        return true;
      })
      .reverse();
  }, [ledgerData.transfers, globalDateFrom, globalDateTo, globalSearch]);

  // Handlers
  const handleStartRename = (key: AccountSectionKey) => {
    setRenamingKey(key);
    setRenameDraft(key === 'bank' ? bankName : walletName);
  };

  const handleSaveRename = (e: React.FormEvent) => {
    e.preventDefault();
    if (!renamingKey) return;
    const clean = renameDraft.trim();
    if (!clean) return;
    commitStore(
      (prev) =>
        renamingKey === 'bank'
          ? renameBankAccountInStore(prev, clean)
          : renameWalletAccountInStore(prev, clean),
      `${renamingKey === 'bank' ? 'Bank' : 'Wallet'} renamed to "${clean}" everywhere without changing any balances or transactions.`
    );
    setRenamingKey(null);
  };

  const handleStartEditOpening = (key: AccountSectionKey) => {
    const currentOpening =
      key === 'bank'
        ? bankSnapshot?.initialOpeningBalance ?? 0
        : walletSnapshot?.initialOpeningBalance ?? 0;
    setEditingOpeningKey(key);
    setOpeningDraft(String(currentOpening));
  };

  const handleSaveOpening = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingOpeningKey) return;
    const nextOpening = roundMoney2(Number(openingDraft) || 0);
    const targetId = editingOpeningKey;
    commitStore(
      (prev) => ({
        ...prev,
        accounts: prev.accounts.map((a) =>
          a.id === targetId ? { ...a, initialOpeningBalance: nextOpening } : a
        ),
      }),
      `Opening Balance updated to Rs. ${fmtRs(nextOpening)}.`
    );
    setEditingOpeningKey(null);
  };

  const handleAddAccountTx = (key: AccountSectionKey, e: React.FormEvent) => {
    e.preventDefault();
    const d = drafts[key];
    const amt = roundMoney2(Number(d.amount) || 0);
    if (amt <= 0) {
      showFeedback('Please enter an amount greater than 0.');
      return;
    }
    const txDateIso = d.dateIso || todayIso;
    const acctLabel = key === 'bank' ? bankName : walletName;
    const desc =
      d.description.trim() ||
      (d.direction === 'paid'
        ? `${acctLabel} Paid (Cash Deposit)`
        : `${acctLabel} Received (Cash Withdrawal)`);
    const staffName = actorEmail || 'Owner';

    const row: DetailsAccountTxRow = {
      id: `bwl-${key}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      accountId: key,
      details: desc,
      received: d.direction === 'received' ? amt : 0,
      paid: d.direction === 'paid' ? amt : 0,
      notes: d.notes.trim() || undefined,
      createdBy: staffName,
      createdAt: new Date().toISOString(),
    };

    commitStore(
      (prev) => {
        const existingDay = prev.days[txDateIso] || createEmptyDayRecord(txDateIso);
        return {
          ...prev,
          days: {
            ...prev.days,
            [txDateIso]: {
              ...existingDay,
              accountTransactions: [...(existingDay.accountTransactions || []), row],
            },
          },
        };
      },
      d.direction === 'paid'
        ? `+ Rs. ${fmtRs(amt)} deposited to ${acctLabel} Ledger (Synced to ${key === 'bank' ? 'Bank Paid' : 'Easypaisa Paid'}).`
        : `− Rs. ${fmtRs(amt)} withdrawn from ${acctLabel} Ledger (Synced to ${key === 'bank' ? 'Bank Received' : 'Easypaisa Received'}).`
    );

    setDrafts((prev) => ({
      ...prev,
      [key]: { ...prev[key], description: '', amount: '', notes: '' },
    }));
  };

  const handleSaveEditedTx = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTx) return;
    const amt = roundMoney2(Number(editingTx.amount) || 0);
    if (amt <= 0) return;
    const targetDate = editingTx.dateIso || editingTx.originalDateIso;

    commitStore((prev) => {
      const nextDays = { ...prev.days };
      const origDay = nextDays[editingTx.originalDateIso] || createEmptyDayRecord(editingTx.originalDateIso);
      const origTx = (origDay.accountTransactions || []).find((x) => x.id === editingTx.id);
      const filteredOrig = (origDay.accountTransactions || []).filter((x) => x.id !== editingTx.id);
      nextDays[editingTx.originalDateIso] = {
        ...origDay,
        accountTransactions: filteredOrig,
      };

      const destDay = nextDays[targetDate] || createEmptyDayRecord(targetDate);
      const updatedRow: DetailsAccountTxRow = {
        id: editingTx.id,
        accountId: editingTx.accountId,
        details: editingTx.description.trim() || origTx?.details || 'Updated Entry',
        received: editingTx.direction === 'received' ? amt : 0,
        paid: editingTx.direction === 'paid' ? amt : 0,
        notes: editingTx.notes.trim() || undefined,
        createdBy: origTx?.createdBy || actorEmail || 'Owner',
        createdAt: origTx?.createdAt || new Date().toISOString(),
      };
      nextDays[targetDate] = {
        ...destDay,
        accountTransactions: [...(destDay.accountTransactions || []), updatedRow],
      };

      return { ...prev, days: nextDays };
    }, `${editingTx.accountLabel} entry updated & Details Daily Hisab synced.`);

    setEditingTx(null);
  };

  const handleDeleteManualTx = (entry: AccountHistoryEntry) => {
    commitStore((prev) => {
      const dayRec = prev.days[entry.dateIso];
      if (!dayRec) return prev;
      return {
        ...prev,
        days: {
          ...prev.days,
          [entry.dateIso]: {
            ...dayRec,
            accountTransactions: (dayRec.accountTransactions || []).filter(
              (x) => x.id !== entry.rawManual?.id
            ),
          },
        },
      };
    }, 'Transaction deleted & balances recalculated.');
  };

  const handleCreateTransfer = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = roundMoney2(Number(transferAmount) || 0);
    if (amt <= 0 || transferFrom === transferTo) return;
    const tDate = transferDate || todayIso;

    const newTr: DetailsTransferRow = {
      id: `tr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      fromAccountId: transferFrom,
      toAccountId: transferTo,
      amount: amt,
      details: transferDetails.trim() || 'Fund Transfer',
      createdBy: actorEmail || 'Owner',
      createdAt: new Date().toISOString(),
    };

    commitStore((prev) => {
      const dayRec = prev.days[tDate] || createEmptyDayRecord(tDate);
      return {
        ...prev,
        days: {
          ...prev.days,
          [tDate]: {
            ...dayRec,
            transfers: [...(dayRec.transfers || []), newTr],
          },
        },
      };
    }, `Transfer of Rs. ${fmtRs(amt)} recorded & synced to Details Daily Hisab.`);

    setTransferAmount('');
    setTransferDetails('');
    setIsTransferModalOpen(false);
  };

  const handleSaveEditedTransfer = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTransfer) return;
    const amt = roundMoney2(Number(editingTransfer.amount) || 0);
    if (amt <= 0 || editingTransfer.fromAccountId === editingTransfer.toAccountId) return;
    const targetDate = editingTransfer.dateIso || editingTransfer.originalDateIso;

    commitStore((prev) => {
      const nextDays = { ...prev.days };
      const origDay =
        nextDays[editingTransfer.originalDateIso] ||
        createEmptyDayRecord(editingTransfer.originalDateIso);
      const origTr = (origDay.transfers || []).find((t) => t.id === editingTransfer.id);
      nextDays[editingTransfer.originalDateIso] = {
        ...origDay,
        transfers: (origDay.transfers || []).filter((t) => t.id !== editingTransfer.id),
      };

      const destDay = nextDays[targetDate] || createEmptyDayRecord(targetDate);
      const updatedTr: DetailsTransferRow = {
        id: editingTransfer.id,
        fromAccountId: editingTransfer.fromAccountId,
        toAccountId: editingTransfer.toAccountId,
        amount: amt,
        details: editingTransfer.details.trim() || 'Fund Transfer',
        createdBy: origTr?.createdBy || actorEmail || 'Owner',
        createdAt: origTr?.createdAt || new Date().toISOString(),
      };
      nextDays[targetDate] = {
        ...destDay,
        transfers: [...(destDay.transfers || []), updatedTr],
      };

      return { ...prev, days: nextDays };
    }, 'Transfer updated & balances recalculated.');

    setEditingTransfer(null);
  };

  const handleDeleteTransfer = (dateIso: string, transferId: string) => {
    commitStore((prev) => {
      const dayRec = prev.days[dateIso];
      if (!dayRec) return prev;
      return {
        ...prev,
        days: {
          ...prev.days,
          [dateIso]: {
            ...dayRec,
            transfers: (dayRec.transfers || []).filter((t) => t.id !== transferId),
          },
        },
      };
    }, 'Transfer deleted & balances recalculated.');
  };

  const transferAccountOptions = useMemo(
    () => [
      { id: 'cash', label: 'Cash Drawer (کیش)' },
      { id: 'bank', label: bankName },
      { id: 'easypaisa', label: walletName },
    ],
    [bankName, walletName]
  );

  const resolveOptionLabel = (id: string) =>
    transferAccountOptions.find((o) => o.id === id)?.label || id;

  const storeTitle = branding?.storeName?.trim() || 'WAQAS MART';

  const handleHorizontalWheelScroll = (e: React.WheelEvent<HTMLDivElement>) => {
    if (e.shiftKey && Math.abs(e.deltaY) > 0) {
      e.currentTarget.scrollLeft += e.deltaY;
    }
  };

  const handlePrintAccountLedger = async (key: AccountSectionKey) => {
    const isBank = key === 'bank';
    const view = isBank ? bankView : walletView;
    const accountName = isBank ? bankName : walletName;
    const singleDate = acctDateFilter[key].trim();
    const effFrom = singleDate || globalDateFrom.trim();
    const effTo = singleDate || globalDateTo.trim();
    const dateFilterLabel = singleDate
      ? `Date: ${singleDate}`
      : effFrom || effTo
        ? `Period: ${effFrom || 'Start'} to ${effTo || 'Today'}`
        : 'Complete History';

    const chronologicalRows = [...view.rows].reverse();
    const res = await printAccountLedgerReport({
      ledgerType: isBank ? 'bank' : 'wallet',
      accountName,
      accountDetails: `${storeTitle} · ${isBank ? 'Bank Ledger' : 'Mobile Wallet Ledger'}`,
      dateFilterLabel,
      openingBalance: view.opening,
      totalReceived: view.plusTotal,
      totalPaid: view.minusTotal,
      transferIn: view.transferIn,
      transferOut: view.transferOut,
      closingBalance: view.closing,
      entries: chronologicalRows.map((entry) => ({
        date: entry.formattedDate || entry.dateIso,
        time: entry.createdAt ? formatLocalTimeFromIso(entry.createdAt) : undefined,
        details: entry.details,
        category: `${getSourceBadgeText(entry.source)}${entry.notes ? ` · ${entry.notes}` : ''}`,
        direction: entry.balanceDelta >= 0 ? 'in' : 'out',
        amount: Math.abs(entry.balanceDelta || entry.received || entry.paid || 0),
        runningBalance: entry.runningBalance,
      })),
      branding,
    });
    if (res.ok) {
      showFeedback(`${accountName} ledger print opened (${res.message}).`);
    } else {
      showFeedback(`Unable to print ${accountName} ledger: ${res.message}`);
    }
  };

  const renderAccountLedgerCard = (params: {
    key: AccountSectionKey;
    testId: string;
    label: string;
    icon: React.ReactNode;
    view: ReturnType<typeof buildFilteredView>;
    snapshot: AccountLedgerSnapshot | undefined;
  }) => {
    const { key, testId, label, icon, view, snapshot } = params;
    const draft = drafts[key];
    const isRenaming = renamingKey === key;
    const isEditingOpening = editingOpeningKey === key;
    const prefixTest = key === 'bank' ? 'bank' : 'wallet';

    return (
      <section
        data-testid={testId}
        className="bg-white border-2 border-amber-400/70 rounded-2xl overflow-hidden shadow-md flex flex-col h-full"
      >
        {/* Identical White & Gold Account Header */}
        <div className="bg-gradient-to-r from-amber-50 via-white to-amber-50/75 px-4 sm:px-5 py-4 border-b border-amber-300/75 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 lg:w-11 lg:h-11 rounded-xl bg-amber-100 border border-amber-300 text-amber-700 flex items-center justify-center shrink-0 shadow-xs">
              {icon}
            </div>

            {isRenaming ? (
              <form onSubmit={handleSaveRename} className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  aria-label={`Edit ${key === 'bank' ? 'Bank' : 'Wallet'} Account Name`}
                  data-testid={`${prefixTest}-rename-input`}
                  value={renameDraft}
                  onChange={(e) => setRenameDraft(e.target.value)}
                  placeholder={key === 'bank' ? 'e.g. HBL / Meezan Bank' : 'e.g. JazzCash, Easypaisa, Mobile Wallet'}
                  className="px-3 py-2 rounded-xl bg-white border-2 border-amber-400 text-slate-900 text-sm font-bold focus:outline-none w-48 sm:w-56"
                  autoFocus
                />
                <button
                  type="submit"
                  data-testid={`${prefixTest}-rename-save-btn`}
                  className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs lg:text-sm font-black cursor-pointer whitespace-nowrap shadow-xs"
                >
                  Save Name
                </button>
                <button
                  type="button"
                  onClick={() => setRenamingKey(null)}
                  className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 text-xs lg:text-sm font-bold cursor-pointer"
                >
                  Cancel
                </button>
              </form>
            ) : (
              <div className="flex items-center gap-2 min-w-0">
                <h2
                  data-testid={`${prefixTest}-ledger-account-name`}
                  className="text-lg lg:text-xl font-black text-slate-900 tracking-tight truncate"
                >
                  {label}
                </h2>
                <button
                  type="button"
                  data-testid={`${prefixTest}-ledger-edit-name-btn`}
                  onClick={() => handleStartRename(key)}
                  title={
                    key === 'bank'
                      ? 'Rename Bank Account (e.g. Bank, HBL, Meezan Bank)'
                      : 'Rename Wallet (e.g. Easypaisa, JazzCash, Mobile Wallet)'
                  }
                  className="p-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-700 border border-amber-300 cursor-pointer shrink-0 transition-colors"
                >
                  <Edit3 className="w-4 h-4" />
                </button>
                <span className="text-xs lg:text-sm text-slate-500 font-semibold hidden sm:inline">
                  · {key === 'bank' ? 'Bank Account Ledger' : 'Mobile Wallet Ledger'}
                </span>
              </div>
            )}
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              data-testid={`${prefixTest}-print-ledger-btn`}
              onClick={() => void handlePrintAccountLedger(key)}
              className="px-3 py-2 rounded-xl bg-slate-950 hover:bg-black text-amber-300 border border-amber-500 text-xs font-black flex items-center gap-1.5 cursor-pointer shadow-xs whitespace-nowrap"
              title={`Print ${label} Ledger Statement`}
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print {key === 'bank' ? 'Bank' : 'Wallet'}</span>
            </button>
            <div className="text-right">
              <div className="text-xs font-bold uppercase tracking-wide text-slate-500">Current Balance</div>
              <div
                data-testid={`${prefixTest}-ledger-current-balance`}
                className="text-xl lg:text-2xl font-black font-mono tabular-nums text-amber-700"
              >
                Rs. {fmtRs(snapshot?.currentBalance ?? 0)}
              </div>
            </div>
          </div>
        </div>

        {/* 4-Column Financial Formula Bar (Opening | + Paid | - Received | Closing) */}
        <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 bg-slate-50 border-b border-slate-200">
          {/* Opening Balance */}
          <div className="p-3.5 lg:p-4">
            <div className="flex items-center justify-between gap-1">
              <span className="text-xs font-bold text-slate-600">
                {view.isFilteredByDate ? 'Period Opening' : 'Opening Balance'}
              </span>
              {!view.isFilteredByDate && (
                <button
                  type="button"
                  data-testid={`${prefixTest}-edit-opening-btn`}
                  onClick={() => handleStartEditOpening(key)}
                  title={`Edit ${label} Opening Balance`}
                  className="p-1.5 rounded-lg bg-white hover:bg-amber-50 text-amber-700 border border-amber-300 cursor-pointer"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            {isEditingOpening ? (
              <form onSubmit={handleSaveOpening} className="mt-1.5 flex items-center gap-1.5">
                <input
                  type="number"
                  step="any"
                  aria-label={`${label} Opening Balance`}
                  data-testid={`${prefixTest}-opening-input`}
                  value={openingDraft}
                  onChange={(e) => setOpeningDraft(e.target.value)}
                  className="w-24 px-2.5 py-1.5 rounded-lg bg-white border-2 border-amber-400 text-slate-900 font-mono text-sm font-bold tabular-nums focus:outline-none"
                  autoFocus
                />
                <button
                  type="submit"
                  data-testid={`${prefixTest}-opening-save-btn`}
                  className="px-2.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black cursor-pointer"
                >
                  Save
                </button>
                <button
                  type="button"
                  onClick={() => setEditingOpeningKey(null)}
                  className="p-1.5 text-slate-500 hover:text-slate-900 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </form>
            ) : (
              <div
                data-testid={`${prefixTest}-ledger-opening-balance`}
                className="mt-1 text-base lg:text-lg font-black font-mono tabular-nums text-slate-900"
              >
                Rs. {fmtRs(view.opening)}
              </div>
            )}
          </div>

          {/* Paid (+) [Deposit / Balance In] */}
          <div className="p-3.5 lg:p-4 bg-emerald-50/45">
            <div className="text-xs font-bold text-emerald-800">Paid (+) Deposit / In</div>
            <div
              data-testid={`${prefixTest}-ledger-total-paid`}
              className="mt-1 text-base lg:text-lg font-black font-mono tabular-nums text-emerald-700"
            >
              + Rs. {fmtRs(view.plusTotal)}
            </div>
          </div>

          {/* Received (−) [Withdraw / Balance Out] */}
          <div className="p-3.5 lg:p-4 bg-rose-50/45">
            <div className="text-xs font-bold text-rose-800">Received (−) Withdraw / Out</div>
            <div
              data-testid={`${prefixTest}-ledger-total-received`}
              className="mt-1 text-base lg:text-lg font-black font-mono tabular-nums text-rose-700"
            >
              − Rs. {fmtRs(view.minusTotal)}
            </div>
          </div>

          {/* Closing / Current Balance */}
          <div className="p-3.5 lg:p-4 bg-amber-50/85">
            <div className="text-xs font-bold text-amber-900">
              {view.isFilteredByDate ? 'Period Closing' : 'Closing Balance'}
            </div>
            <div
              data-testid={`${prefixTest}-ledger-closing-balance`}
              className="mt-1 text-base lg:text-lg font-black font-mono tabular-nums text-amber-700"
            >
              Rs. {fmtRs(view.closing)}
            </div>
          </div>
        </div>

        {/* Operating vs Transfer Breakdown Bar */}
        <div className="px-4 sm:px-5 py-2.5 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs lg:text-sm font-mono">
          <span className="text-slate-600">
            Operating In: <strong className="text-emerald-700">+ Rs. {fmtRs(view.operatingPlus)}</strong>
            {' · '}
            Operating Out: <strong className="text-rose-700">− Rs. {fmtRs(view.operatingMinus)}</strong>
          </span>
          <span className="text-slate-600">
            Transfer In (+): <strong data-testid={`${prefixTest}-ledger-transfer-in`} className="text-blue-700">Rs. {fmtRs(view.transferIn)}</strong>
            {' · '}
            Transfer Out (−): <strong data-testid={`${prefixTest}-ledger-transfer-out`} className="text-orange-700">Rs. {fmtRs(view.transferOut)}</strong>
          </span>
        </div>

        {/* Date Search & Transaction Search for This Account */}
        <div className="px-4 sm:px-5 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center gap-2.5 text-xs lg:text-sm">
          <div className="flex items-center gap-2 bg-white border border-slate-300 rounded-xl px-3 h-10 lg:h-11">
            <Calendar className="w-4 h-4 text-amber-600 shrink-0" />
            <input
              type="date"
              aria-label={`Search ${label} by Date`}
              data-testid={`${prefixTest}-date-search`}
              value={acctDateFilter[key]}
              onChange={(e) => setAcctDateFilter((p) => ({ ...p, [key]: e.target.value }))}
              className="bg-transparent text-slate-900 text-xs lg:text-sm font-mono focus:outline-none"
            />
            {acctDateFilter[key] && (
              <button
                type="button"
                onClick={() => setAcctDateFilter((p) => ({ ...p, [key]: '' }))}
                className="text-slate-400 hover:text-amber-700 cursor-pointer"
                title="Clear date filter"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="flex-1 min-w-[180px] flex items-center gap-2 bg-white border border-slate-300 rounded-xl px-3 h-10 lg:h-11">
            <Search className="w-4 h-4 text-amber-600 shrink-0" />
            <input
              type="text"
              aria-label={`Search ${label} transactions`}
              data-testid={`${prefixTest}-text-search`}
              value={acctTextSearch[key]}
              onChange={(e) => setAcctTextSearch((p) => ({ ...p, [key]: e.target.value }))}
              placeholder={`Search ${label} descriptions or amounts...`}
              className="w-full bg-transparent text-slate-900 placeholder:text-slate-400 text-xs lg:text-sm focus:outline-none"
            />
            {acctTextSearch[key] && (
              <button
                type="button"
                onClick={() => setAcctTextSearch((p) => ({ ...p, [key]: '' }))}
                className="text-slate-400 hover:text-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Add Transaction Form */}
        <form
          onSubmit={(e) => handleAddAccountTx(key, e)}
          data-testid={`${prefixTest}-add-tx-form`}
          className="px-4 sm:px-5 py-3.5 bg-amber-50/45 border-b border-amber-200 grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center text-xs lg:text-sm"
        >
          <input
            type="date"
            aria-label={`${label} Entry Date`}
            data-testid={`${prefixTest}-add-date`}
            value={draft.dateIso}
            onChange={(e) =>
              setDrafts((p) => ({ ...p, [key]: { ...p[key], dateIso: e.target.value } }))
            }
            className="sm:col-span-3 h-10 lg:h-11 px-2.5 rounded-xl bg-white border border-slate-300 text-slate-900 font-mono text-xs lg:text-sm focus:border-amber-500 focus:outline-none"
          />

          <input
            type="text"
            aria-label={`${label} Transaction Description`}
            data-testid={`${prefixTest}-add-description`}
            placeholder="Transaction description..."
            value={draft.description}
            onChange={(e) =>
              setDrafts((p) => ({ ...p, [key]: { ...p[key], description: e.target.value } }))
            }
            className="sm:col-span-4 h-10 lg:h-11 px-3 rounded-xl bg-white border border-slate-300 text-slate-900 placeholder:text-slate-400 text-xs lg:text-sm focus:border-amber-500 focus:outline-none"
          />

          <div className="sm:col-span-2 grid grid-cols-2 rounded-xl bg-white border border-slate-300 p-1 h-10 lg:h-11">
            <button
              type="button"
              data-testid={`${prefixTest}-dir-paid`}
              onClick={() =>
                setDrafts((p) => ({ ...p, [key]: { ...p[key], direction: 'paid' } }))
              }
              title={`Paid (+) deposits into ${label} & syncs to Details Daily Hisab`}
              className={`rounded-lg font-black text-xs cursor-pointer transition-colors ${
                draft.direction === 'paid'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'text-slate-600 hover:text-emerald-700'
              }`}
            >
              + Paid
            </button>
            <button
              type="button"
              data-testid={`${prefixTest}-dir-received`}
              onClick={() =>
                setDrafts((p) => ({ ...p, [key]: { ...p[key], direction: 'received' } }))
              }
              title={`Received (−) withdraws from ${label} to Cash Drawer & syncs to Details Daily Hisab`}
              className={`rounded-lg font-black text-xs cursor-pointer transition-colors ${
                draft.direction === 'received'
                  ? 'bg-rose-600 text-white shadow-xs'
                  : 'text-slate-600 hover:text-rose-700'
              }`}
            >
              − Rec
            </button>
          </div>

          <input
            type="number"
            min="0"
            step="any"
            aria-label={`${label} Amount`}
            data-testid={`${prefixTest}-add-amount`}
            placeholder="Amount"
            value={draft.amount}
            onChange={(e) =>
              setDrafts((p) => ({ ...p, [key]: { ...p[key], amount: e.target.value } }))
            }
            className="sm:col-span-2 h-10 lg:h-11 px-3 rounded-xl bg-white border border-slate-300 text-right font-mono font-bold text-slate-900 placeholder:text-slate-400 text-sm tabular-nums focus:border-amber-500 focus:outline-none"
          />

          <button
            type="submit"
            data-testid={`${prefixTest}-add-submit`}
            className="sm:col-span-1 h-10 lg:h-11 px-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap shadow-xs"
            title={`Add transaction to ${label}`}
          >
            <Plus className="w-4 h-4" />
            <span className="sm:hidden">Add Entry</span>
          </button>
        </form>

        {/* Date-Wise Transaction History Table with Real Working Dual Scroll */}
        <div
          onWheel={handleHorizontalWheelScroll}
          className="hisab-scrollbar-visible overflow-x-auto flex-1 max-h-[540px] overflow-y-auto"
        >
          <table className="w-full min-w-[680px] text-sm border-collapse" data-testid={`${prefixTest}-ledger-table`}>
            <thead className="sticky top-0 z-10 bg-slate-100 text-slate-800 border-b-2 border-amber-300/80">
              <tr>
                <th className="text-left px-3.5 py-3 font-black whitespace-nowrap">Date / Time</th>
                <th className="text-left px-3.5 py-3 font-black">Description</th>
                <th className="text-right px-3.5 py-3 font-black text-emerald-700 whitespace-nowrap">
                  Paid (+ In)
                </th>
                <th className="text-right px-3.5 py-3 font-black text-rose-700 whitespace-nowrap">
                  Received (− Out)
                </th>
                <th className="text-right px-3.5 py-3 font-black text-amber-800 whitespace-nowrap">
                  Balance
                </th>
                <th className="text-center px-3 py-3 font-black w-24">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 bg-white">
              {view.rows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-slate-500 font-semibold">
                    No {label} transactions found for the current filter. Use the form above to record an entry.
                  </td>
                </tr>
              ) : (
                view.rows.map((entry) => (
                  <tr
                    key={entry.id}
                    className="hover:bg-amber-50/40 transition-colors"
                  >
                    <td className="px-3.5 py-3 font-mono text-slate-700 whitespace-nowrap align-top">
                      <div className="font-semibold text-slate-900">{entry.formattedDate}</div>
                      {entry.createdAt && (
                        <div className="text-xs text-slate-500">
                          {formatLocalTimeFromIso(entry.createdAt)}
                        </div>
                      )}
                    </td>
                    <td className="px-3.5 py-3 align-top">
                      <div className="font-bold text-slate-900">{entry.details}</div>
                      <div className="text-xs text-slate-500 mt-0.5 font-medium">
                        {getSourceBadgeText(entry.source)}
                        {entry.createdBy ? ` · Staff: ${entry.createdBy}` : ''}
                        {entry.notes ? ` · ${entry.notes}` : ''}
                      </div>
                    </td>
                    <td className="px-3.5 py-3 text-right font-mono font-bold tabular-nums text-emerald-700 whitespace-nowrap align-top">
                      {entry.balanceDelta > 0 ? `+ ${fmtRs(entry.balanceDelta)}` : '—'}
                    </td>
                    <td className="px-3.5 py-3 text-right font-mono font-bold tabular-nums text-rose-700 whitespace-nowrap align-top">
                      {entry.balanceDelta < 0 ? `− ${fmtRs(Math.abs(entry.balanceDelta))}` : '—'}
                    </td>
                    <td className="px-3.5 py-3 text-right font-mono font-black tabular-nums text-slate-900 whitespace-nowrap align-top">
                      Rs. {fmtRs(entry.runningBalance)}
                    </td>
                    <td className="px-3 py-3 text-center align-top">
                      {entry.source === 'manual' && entry.rawManual ? (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            data-testid={`edit-tx-${entry.rawManual.id}`}
                            onClick={() =>
                              setEditingTx({
                                id: entry.rawManual!.id,
                                originalDateIso: entry.dateIso,
                                dateIso: entry.dateIso,
                                accountId: entry.accountId,
                                accountLabel: label,
                                direction: entry.balanceDelta < 0 ? 'received' : 'paid',
                                description: entry.details,
                                amount: String(
                                  entry.paid > 0
                                    ? entry.paid
                                    : entry.received > 0
                                    ? entry.received
                                    : Math.abs(entry.balanceDelta)
                                ),
                                notes: entry.notes || '',
                              })
                            }
                            title="Edit transaction"
                            className="p-1.5 rounded-lg hover:bg-amber-100 text-amber-700 cursor-pointer"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            data-testid={`delete-tx-${entry.rawManual.id}`}
                            onClick={() => handleDeleteManualTx(entry)}
                            title="Delete transaction"
                            className="p-1.5 rounded-lg hover:bg-rose-100 text-rose-600 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      ) : (entry.source === 'transfer_in' || entry.source === 'transfer_out') &&
                        entry.rawTransfer ? (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              setEditingTransfer({
                                id: entry.rawTransfer!.id,
                                originalDateIso: entry.dateIso,
                                dateIso: entry.dateIso,
                                fromAccountId: entry.rawTransfer!.fromAccountId,
                                toAccountId: entry.rawTransfer!.toAccountId,
                                amount: String(entry.rawTransfer!.amount),
                                details: entry.rawTransfer!.details || '',
                              })
                            }
                            title="Edit transfer"
                            className="p-1.5 rounded-lg hover:bg-amber-100 text-amber-700 cursor-pointer"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              handleDeleteTransfer(entry.dateIso, entry.rawTransfer!.id)
                            }
                            title="Delete transfer"
                            className="p-1.5 rounded-lg hover:bg-rose-100 text-rose-600 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      ) : (
                        <span className="text-xs font-semibold text-slate-400">Auto</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    );
  };

  return (
    <div
      data-testid="bank-wallet-ledger-page"
      className="flex-1 w-full min-h-full bg-[#f8fafc] text-slate-900 font-sans flex flex-col"
    >
      <FullScreenPageHeader
        variant="whiteGold"
        title="Bank & Wallet Ledger"
        urduTitle="بینک اور والٹ کھاتہ"
        subtitle={`Separate ${bankName} & ${walletName} Ledgers · Synced with Daily Hisab`}
        icon={<Landmark className="w-5 h-5 text-slate-950" />}
        storeName={storeTitle}
        onBackToHome={onBackToHome}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {onNavigateToDailyHisab && (
              <button
                type="button"
                onClick={onNavigateToDailyHisab}
                className="px-3 py-2 bg-slate-100 hover:bg-amber-50 text-slate-800 border border-slate-300 hover:border-amber-400 font-bold rounded-xl text-xs lg:text-sm flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <FileSpreadsheet className="w-4 h-4 text-amber-600" />
                <span className="hidden sm:inline">Daily Hisab</span>
              </button>
            )}
            {onNavigateToDetailsDailyHisab && (
              <button
                type="button"
                onClick={onNavigateToDetailsDailyHisab}
                className="px-3 py-2 bg-slate-100 hover:bg-amber-50 text-slate-800 border border-slate-300 hover:border-amber-400 font-bold rounded-xl text-xs lg:text-sm flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <BookOpen className="w-4 h-4 text-amber-600" />
                <span className="hidden sm:inline">Details Daily Hisab</span>
              </button>
            )}
            <button
              type="button"
              data-testid="open-transfer-modal-btn"
              onClick={() => setIsTransferModalOpen(true)}
              className="px-3.5 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-black rounded-xl text-xs lg:text-sm flex items-center gap-1.5 cursor-pointer whitespace-nowrap shadow-xs"
            >
              <ArrowLeftRight className="w-4 h-4" />
              <span>Transfer Funds</span>
            </button>
          </div>
        }
      />

      <div className="flex-1 min-h-0 p-3 sm:p-5 lg:p-6 space-y-5 overflow-y-auto">
        {toast && (
          <div className="px-4 py-3 rounded-2xl bg-amber-50 border border-amber-300 text-amber-950 text-sm font-bold flex items-center justify-between gap-2 shadow-xs">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-5 h-5 text-amber-600 shrink-0" />
              <span>{toast}</span>
            </div>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="text-amber-700 hover:text-slate-900 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Top Control Toolbar: Account View Filter + Date Range + Global Search */}
        <div className="bg-white border border-amber-300/75 rounded-2xl p-3.5 lg:p-4 flex flex-wrap items-center justify-between gap-3 text-xs lg:text-sm shadow-xs">
          {/* Segmented View Tabs */}
          <div className="flex items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-xl">
            <button
              type="button"
              onClick={() => setFocusView('both')}
              className={`px-3.5 py-2 rounded-lg font-black cursor-pointer whitespace-nowrap transition-colors ${
                focusView === 'both'
                  ? 'bg-amber-500 text-slate-950 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Both Separate
            </button>
            <button
              type="button"
              onClick={() => setFocusView('bank')}
              className={`px-3.5 py-2 rounded-lg font-black cursor-pointer whitespace-nowrap transition-colors ${
                focusView === 'bank'
                  ? 'bg-amber-500 text-slate-950 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {bankName}
            </button>
            <button
              type="button"
              onClick={() => setFocusView('wallet')}
              className={`px-3.5 py-2 rounded-lg font-black cursor-pointer whitespace-nowrap transition-colors ${
                focusView === 'wallet'
                  ? 'bg-amber-500 text-slate-950 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {walletName}
            </button>
          </div>

          {/* Global Date Range & Transaction Search */}
          <div className="flex flex-wrap items-center gap-2.5 flex-1 justify-end">
            <div className="flex items-center gap-2 bg-slate-50 border border-slate-300 rounded-xl px-3 h-10 lg:h-11">
              <span className="text-slate-600 font-bold">From:</span>
              <input
                type="date"
                aria-label="Filter From Date"
                value={globalDateFrom}
                onChange={(e) => setGlobalDateFrom(e.target.value)}
                className="bg-transparent text-slate-900 font-mono text-xs lg:text-sm focus:outline-none"
              />
            </div>

            <div className="flex items-center gap-2 bg-slate-50 border border-slate-300 rounded-xl px-3 h-10 lg:h-11">
              <span className="text-slate-600 font-bold">To:</span>
              <input
                type="date"
                aria-label="Filter To Date"
                value={globalDateTo}
                onChange={(e) => setGlobalDateTo(e.target.value)}
                className="bg-transparent text-slate-900 font-mono text-xs lg:text-sm focus:outline-none"
              />
            </div>

            {(globalDateFrom || globalDateTo || globalSearch) && (
              <button
                type="button"
                onClick={() => {
                  setGlobalDateFrom('');
                  setGlobalDateTo('');
                  setGlobalSearch('');
                }}
                className="h-10 lg:h-11 px-3.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 font-black cursor-pointer whitespace-nowrap"
              >
                All Dates
              </button>
            )}

            <div className="flex items-center gap-2 bg-slate-50 border border-slate-300 rounded-xl px-3 h-10 lg:h-11 min-w-[200px] sm:min-w-[260px]">
              <Search className="w-4 h-4 text-amber-600 shrink-0" />
              <input
                type="text"
                aria-label="Global Transaction Search"
                data-testid="ledger-global-search"
                value={globalSearch}
                onChange={(e) => setGlobalSearch(e.target.value)}
                placeholder="Search any transaction or amount..."
                className="w-full bg-transparent text-slate-900 placeholder:text-slate-400 text-xs lg:text-sm focus:outline-none"
              />
            </div>
          </div>
        </div>

        {/* Separate Bank Ledger & Separate Custom Wallet Ledger (Identical Twin Cards) */}
        <div
          className={`grid gap-5 lg:gap-6 items-stretch ${
            focusView === 'both' ? 'grid-cols-1 lg:grid-cols-2' : 'grid-cols-1'
          }`}
        >
          {(focusView === 'both' || focusView === 'bank') &&
            renderAccountLedgerCard({
              key: 'bank',
              testId: 'bank-ledger-section',
              label: bankName,
              icon: <Landmark className="w-5 h-5" />,
              view: bankView,
              snapshot: bankSnapshot,
            })}

          {(focusView === 'both' || focusView === 'wallet') &&
            renderAccountLedgerCard({
              key: 'easypaisa',
              testId: 'wallet-ledger-section',
              label: walletName,
              icon: <Wallet className="w-5 h-5" />,
              view: walletView,
              snapshot: walletSnapshot,
            })}
        </div>

        {/* Dedicated Cash <-> Bank <-> Wallet Transfers Section */}
        <section
          data-testid="bank-wallet-transfers-section"
          className="bg-white border-2 border-amber-300/80 rounded-2xl overflow-hidden shadow-md"
        >
          <div className="px-4 sm:px-5 py-3.5 bg-gradient-to-r from-amber-50 via-white to-amber-50/75 border-b border-amber-300/75 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-amber-100 border border-amber-300 text-amber-700 flex items-center justify-center shrink-0">
                <ArrowLeftRight className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-base lg:text-lg font-black text-slate-900">
                  Account Transfers (Cash ↔ {bankName} ↔ {walletName})
                </h3>
                <span className="text-xs text-slate-500 hidden md:inline font-medium">
                  Moves funds cleanly without counting as Income or Expense
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setIsTransferModalOpen(true)}
              className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs lg:text-sm font-black flex items-center gap-1.5 cursor-pointer whitespace-nowrap shadow-xs"
            >
              <Plus className="w-4 h-4" /> New Transfer
            </button>
          </div>

          <div
            onWheel={handleHorizontalWheelScroll}
            className="hisab-scrollbar-visible overflow-x-auto max-h-[420px] overflow-y-auto"
          >
            <table className="w-full min-w-[660px] text-sm border-collapse" data-testid="transfers-history-table">
              <thead className="sticky top-0 z-10 bg-slate-100 text-slate-800 border-b-2 border-amber-300/80">
                <tr>
                  <th className="text-left px-4 py-3 font-black whitespace-nowrap">Date</th>
                  <th className="text-left px-4 py-3 font-black">From (−)</th>
                  <th className="text-left px-4 py-3 font-black">To (+)</th>
                  <th className="text-left px-4 py-3 font-black">Description</th>
                  <th className="text-right px-4 py-3 font-black text-amber-800">Amount</th>
                  <th className="text-center px-3 py-3 font-black w-24">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 bg-white">
                {filteredTransfers.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-500 font-semibold">
                      No account transfers recorded yet. Click "New Transfer" to move funds between Cash, {bankName}, and {walletName}.
                    </td>
                  </tr>
                ) : (
                  filteredTransfers.map((tr) => (
                    <tr key={tr.id} className="hover:bg-amber-50/40 transition-colors">
                      <td className="px-4 py-3 font-mono text-slate-700 whitespace-nowrap font-semibold">
                        {tr.formattedDate}
                      </td>
                      <td className="px-4 py-3 font-bold text-rose-700">
                        {tr.fromLabel} (−)
                      </td>
                      <td className="px-4 py-3 font-bold text-emerald-700">
                        {tr.toLabel} (+)
                      </td>
                      <td className="px-4 py-3 text-slate-800 font-medium">
                        {tr.details || 'Account Transfer'}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-black tabular-nums text-amber-800">
                        Rs. {fmtRs(tr.amount)}
                      </td>
                      <td className="px-3 py-3 text-center">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              setEditingTransfer({
                                id: tr.id,
                                originalDateIso: tr.dateIso,
                                dateIso: tr.dateIso,
                                fromAccountId: tr.fromAccountId,
                                toAccountId: tr.toAccountId,
                                amount: String(tr.amount),
                                details: tr.details || '',
                              })
                            }
                            title="Edit transfer"
                            className="p-1.5 rounded-lg hover:bg-amber-100 text-amber-700 cursor-pointer"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteTransfer(tr.dateIso, tr.id)}
                            title="Delete transfer"
                            className="p-1.5 rounded-lg hover:bg-rose-100 text-rose-600 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* MODAL: NEW TRANSFER (White + Gold) */}
      {isTransferModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateTransfer}
            data-testid="new-transfer-modal"
            className="w-full max-w-md bg-white border-2 border-amber-400 rounded-2xl p-6 space-y-4 text-sm text-slate-900 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
                <ArrowLeftRight className="w-5 h-5 text-amber-600" />
                <span>Transfer Funds (Cash / {bankName} / {walletName})</span>
              </h3>
              <button
                type="button"
                onClick={() => setIsTransferModalOpen(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="font-bold text-slate-700 block mb-1 text-xs uppercase tracking-wide">Date</label>
                <input
                  type="date"
                  aria-label="Transfer Date"
                  value={transferDate}
                  onChange={(e) => setTransferDate(e.target.value)}
                  className="w-full h-11 px-3 rounded-xl bg-slate-50 border border-slate-300 text-slate-900 font-mono"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-slate-700 block mb-1 text-xs uppercase tracking-wide">From Account (−)</label>
                  <select
                    aria-label="Transfer From Account"
                    data-testid="transfer-from-select"
                    value={transferFrom}
                    onChange={(e) => setTransferFrom(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl bg-slate-50 border border-slate-300 text-slate-900 font-bold"
                  >
                    {transferAccountOptions.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1 text-xs uppercase tracking-wide">To Account (+)</label>
                  <select
                    aria-label="Transfer To Account"
                    data-testid="transfer-to-select"
                    value={transferTo}
                    onChange={(e) => setTransferTo(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl bg-slate-50 border border-slate-300 text-slate-900 font-bold"
                  >
                    {transferAccountOptions.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {transferFrom === transferTo ? (
                <p className="text-xs font-bold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
                  Please choose two different accounts.
                </p>
              ) : (
                <p className="text-xs font-semibold text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                  {resolveOptionLabel(transferFrom)} (−) → {resolveOptionLabel(transferTo)} (+) · Transfer only, not counted as income or expense.
                </p>
              )}

              <div>
                <label className="font-bold text-slate-700 block mb-1 text-xs uppercase tracking-wide">Amount (Rs.)</label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  required
                  aria-label="Transfer Amount"
                  data-testid="transfer-amount-input"
                  value={transferAmount}
                  onChange={(e) => setTransferAmount(e.target.value)}
                  placeholder="0"
                  className="w-full h-11 px-3 rounded-xl bg-white border border-slate-300 text-slate-900 font-mono font-black text-right tabular-nums text-base"
                />
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1 text-xs uppercase tracking-wide">Description / Note (Optional)</label>
                <input
                  type="text"
                  aria-label="Transfer Description"
                  data-testid="transfer-details-input"
                  value={transferDetails}
                  onChange={(e) => setTransferDetails(e.target.value)}
                  placeholder="e.g. Evening cash deposit / wallet settlement"
                  className="w-full h-11 px-3 rounded-xl bg-white border border-slate-300 text-slate-900"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setIsTransferModalOpen(false)}
                className="px-4 py-2.5 rounded-xl border border-slate-300 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                data-testid="transfer-submit-btn"
                disabled={transferFrom === transferTo || !(Number(transferAmount) > 0)}
                className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 font-black cursor-pointer shadow-xs"
              >
                Confirm Transfer
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: EDIT MANUAL TRANSACTION (White + Gold) */}
      {editingTx && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveEditedTx}
            data-testid="edit-tx-modal"
            className="w-full max-w-md bg-white border-2 border-amber-400 rounded-2xl p-6 space-y-4 text-sm text-slate-900 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-black text-slate-900">
                Edit {editingTx.accountLabel} Transaction
              </h3>
              <button
                type="button"
                onClick={() => setEditingTx(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="font-bold text-slate-700 block mb-1 text-xs uppercase tracking-wide">Date</label>
                <input
                  type="date"
                  aria-label="Edit Transaction Date"
                  value={editingTx.dateIso}
                  onChange={(e) => setEditingTx({ ...editingTx, dateIso: e.target.value })}
                  className="w-full h-11 px-3 rounded-xl bg-slate-50 border border-slate-300 text-slate-900 font-mono"
                />
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1 text-xs uppercase tracking-wide">Description</label>
                <input
                  type="text"
                  aria-label="Edit Transaction Description"
                  value={editingTx.description}
                  onChange={(e) => setEditingTx({ ...editingTx, description: e.target.value })}
                  className="w-full h-11 px-3 rounded-xl bg-white border border-slate-300 text-slate-900"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-slate-700 block mb-1 text-xs uppercase tracking-wide">Type</label>
                  <select
                    aria-label="Edit Transaction Type"
                    value={editingTx.direction}
                    onChange={(e) =>
                      setEditingTx({
                        ...editingTx,
                        direction: e.target.value === 'paid' ? 'paid' : 'received',
                      })
                    }
                    className="w-full h-11 px-3 rounded-xl bg-slate-50 border border-slate-300 text-slate-900 font-bold"
                  >
                    <option value="paid">Paid (+ Deposit to Account)</option>
                    <option value="received">Received (− Withdraw to Cash)</option>
                  </select>
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1 text-xs uppercase tracking-wide">Amount (Rs.)</label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    required
                    aria-label="Edit Transaction Amount"
                    value={editingTx.amount}
                    onChange={(e) => setEditingTx({ ...editingTx, amount: e.target.value })}
                    className="w-full h-11 px-3 rounded-xl bg-white border border-slate-300 text-slate-900 font-mono font-black text-right tabular-nums"
                  />
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setEditingTx(null)}
                className="px-4 py-2.5 rounded-xl border border-slate-300 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black cursor-pointer shadow-xs"
              >
                Save Changes
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: EDIT TRANSFER (White + Gold) */}
      {editingTransfer && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveEditedTransfer}
            data-testid="edit-transfer-modal"
            className="w-full max-w-md bg-white border-2 border-amber-400 rounded-2xl p-6 space-y-4 text-sm text-slate-900 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-black text-slate-900">Edit Transfer</h3>
              <button
                type="button"
                onClick={() => setEditingTransfer(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="font-bold text-slate-700 block mb-1 text-xs uppercase tracking-wide">Date</label>
                <input
                  type="date"
                  value={editingTransfer.dateIso}
                  onChange={(e) =>
                    setEditingTransfer({ ...editingTransfer, dateIso: e.target.value })
                  }
                  className="w-full h-11 px-3 rounded-xl bg-slate-50 border border-slate-300 text-slate-900 font-mono"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-slate-700 block mb-1 text-xs uppercase tracking-wide">From (−)</label>
                  <select
                    value={editingTransfer.fromAccountId}
                    onChange={(e) =>
                      setEditingTransfer({ ...editingTransfer, fromAccountId: e.target.value })
                    }
                    className="w-full h-11 px-3 rounded-xl bg-slate-50 border border-slate-300 text-slate-900 font-bold"
                  >
                    {transferAccountOptions.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1 text-xs uppercase tracking-wide">To (+)</label>
                  <select
                    value={editingTransfer.toAccountId}
                    onChange={(e) =>
                      setEditingTransfer({ ...editingTransfer, toAccountId: e.target.value })
                    }
                    className="w-full h-11 px-3 rounded-xl bg-slate-50 border border-slate-300 text-slate-900 font-bold"
                  >
                    {transferAccountOptions.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1 text-xs uppercase tracking-wide">Amount (Rs.)</label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  required
                  value={editingTransfer.amount}
                  onChange={(e) =>
                    setEditingTransfer({ ...editingTransfer, amount: e.target.value })
                  }
                  className="w-full h-11 px-3 rounded-xl bg-white border border-slate-300 text-slate-900 font-mono font-black text-right tabular-nums"
                />
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1 text-xs uppercase tracking-wide">Description</label>
                <input
                  type="text"
                  value={editingTransfer.details}
                  onChange={(e) =>
                    setEditingTransfer({ ...editingTransfer, details: e.target.value })
                  }
                  className="w-full h-11 px-3 rounded-xl bg-white border border-slate-300 text-slate-900"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setEditingTransfer(null)}
                className="px-4 py-2.5 rounded-xl border border-slate-300 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={
                  editingTransfer.fromAccountId === editingTransfer.toAccountId ||
                  !(Number(editingTransfer.amount) > 0)
                }
                className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 font-black cursor-pointer shadow-xs"
              >
                Save Transfer
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

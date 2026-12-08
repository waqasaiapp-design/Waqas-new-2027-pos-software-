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
    if (amt <= 0) return;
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
        className="bg-[#11141b] border border-amber-500/30 rounded-xl overflow-hidden flex flex-col"
      >
        {/* Account Header (Black & Gold) */}
        <div className="bg-gradient-to-r from-[#171a22] via-[#1b1f29] to-[#171a22] px-4 py-3 border-b border-amber-500/25 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-amber-500/15 border border-amber-400/40 text-amber-400 flex items-center justify-center shrink-0">
              {icon}
            </div>

            {isRenaming ? (
              <form onSubmit={handleSaveRename} className="flex flex-wrap items-center gap-1.5">
                <input
                  type="text"
                  aria-label={`Edit ${key === 'bank' ? 'Bank' : 'Wallet'} Account Name`}
                  data-testid={`${prefixTest}-rename-input`}
                  value={renameDraft}
                  onChange={(e) => setRenameDraft(e.target.value)}
                  placeholder={key === 'bank' ? 'e.g. HBL / Meezan Bank' : 'e.g. JazzCash, Easypaisa, Mobile Wallet'}
                  className="px-2.5 py-1.5 rounded-lg bg-neutral-950 border border-amber-400 text-white text-sm font-bold focus:outline-none w-48 sm:w-56"
                  autoFocus
                />
                <button
                  type="submit"
                  data-testid={`${prefixTest}-rename-save-btn`}
                  className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-neutral-950 text-xs font-black cursor-pointer whitespace-nowrap"
                >
                  Save Name
                </button>
                <button
                  type="button"
                  onClick={() => setRenamingKey(null)}
                  className="px-2.5 py-1.5 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-neutral-300 text-xs font-bold cursor-pointer"
                >
                  Cancel
                </button>
              </form>
            ) : (
              <div className="flex items-center gap-2 min-w-0">
                <h2
                  data-testid={`${prefixTest}-ledger-account-name`}
                  className="text-base sm:text-lg font-black text-amber-300 tracking-tight truncate"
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
                  className="p-1.5 rounded-lg bg-neutral-800 hover:bg-amber-500/20 text-amber-300 border border-amber-500/30 cursor-pointer shrink-0 transition-colors"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                </button>
                <span className="text-xs text-neutral-400 hidden sm:inline">
                  · {key === 'bank' ? 'Bank Account Ledger' : 'Custom Wallet Ledger'}
                </span>
              </div>
            )}
          </div>

          <div className="text-right">
            <div className="text-[11px] font-semibold text-neutral-400">Current Balance</div>
            <div
              data-testid={`${prefixTest}-ledger-current-balance`}
              className="text-lg sm:text-xl font-black font-mono tabular-nums text-amber-300"
            >
              Rs. {fmtRs(snapshot?.currentBalance ?? 0)}
            </div>
          </div>
        </div>

        {/* 4-Column Financial Formula Bar (Opening | + Received | - Paid | Closing) */}
        <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-neutral-800 bg-[#0d1016] border-b border-neutral-800">
          {/* Opening Balance */}
          <div className="p-3">
            <div className="flex items-center justify-between gap-1">
              <span className="text-[11px] font-semibold text-neutral-400">
                {view.isFilteredByDate ? 'Period Opening' : 'Opening Balance'}
              </span>
              {!view.isFilteredByDate && (
                <button
                  type="button"
                  data-testid={`${prefixTest}-edit-opening-btn`}
                  onClick={() => handleStartEditOpening(key)}
                  title={`Edit ${label} Opening Balance`}
                  className="p-1 rounded bg-neutral-800 hover:bg-neutral-700 text-amber-300 cursor-pointer"
                >
                  <Edit3 className="w-3 h-3" />
                </button>
              )}
            </div>
            {isEditingOpening ? (
              <form onSubmit={handleSaveOpening} className="mt-1 flex items-center gap-1">
                <input
                  type="number"
                  step="any"
                  aria-label={`${label} Opening Balance`}
                  data-testid={`${prefixTest}-opening-input`}
                  value={openingDraft}
                  onChange={(e) => setOpeningDraft(e.target.value)}
                  className="w-24 px-2 py-1 rounded bg-neutral-950 border border-amber-400 text-white font-mono text-xs font-bold tabular-nums focus:outline-none"
                  autoFocus
                />
                <button
                  type="submit"
                  data-testid={`${prefixTest}-opening-save-btn`}
                  className="px-2 py-1 rounded bg-amber-500 text-neutral-950 text-[11px] font-black cursor-pointer"
                >
                  Save
                </button>
                <button
                  type="button"
                  onClick={() => setEditingOpeningKey(null)}
                  className="p-1 text-neutral-400 hover:text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </form>
            ) : (
              <div
                data-testid={`${prefixTest}-ledger-opening-balance`}
                className="mt-1 text-sm sm:text-base font-black font-mono tabular-nums text-neutral-100"
              >
                Rs. {fmtRs(view.opening)}
              </div>
            )}
          </div>

          {/* Paid (+) [Deposit / Balance In] */}
          <div className="p-3">
            <div className="text-[11px] font-semibold text-neutral-400">Paid (+) Deposit / In</div>
            <div
              data-testid={`${prefixTest}-ledger-total-paid`}
              className="mt-1 text-sm sm:text-base font-black font-mono tabular-nums text-emerald-400"
            >
              + Rs. {fmtRs(view.plusTotal)}
            </div>
          </div>

          {/* Received (−) [Withdraw / Balance Out] */}
          <div className="p-3">
            <div className="text-[11px] font-semibold text-neutral-400">Received (−) Withdraw / Out</div>
            <div
              data-testid={`${prefixTest}-ledger-total-received`}
              className="mt-1 text-sm sm:text-base font-black font-mono tabular-nums text-rose-400"
            >
              − Rs. {fmtRs(view.minusTotal)}
            </div>
          </div>

          {/* Closing / Current Balance */}
          <div className="p-3 bg-amber-500/5">
            <div className="text-[11px] font-semibold text-amber-300/90">
              {view.isFilteredByDate ? 'Period Closing' : 'Closing Balance'}
            </div>
            <div
              data-testid={`${prefixTest}-ledger-closing-balance`}
              className="mt-1 text-sm sm:text-base font-black font-mono tabular-nums text-amber-300"
            >
              Rs. {fmtRs(view.closing)}
            </div>
          </div>
        </div>

        {/* Transfer In / Transfer Out Breakdown Bar */}
        <div className="px-4 py-1.5 bg-[#0b0e14] border-b border-neutral-800 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
          <span className="text-neutral-400">
            Operating In: <strong className="text-emerald-400">+ Rs. {fmtRs(view.operatingPlus)}</strong>
            {' · '}
            Operating Out: <strong className="text-rose-400">− Rs. {fmtRs(view.operatingMinus)}</strong>
          </span>
          <span className="text-neutral-400">
            Transfer In (+): <strong data-testid={`${prefixTest}-ledger-transfer-in`} className="text-blue-300">Rs. {fmtRs(view.transferIn)}</strong>
            {' · '}
            Transfer Out (−): <strong data-testid={`${prefixTest}-ledger-transfer-out`} className="text-orange-300">Rs. {fmtRs(view.transferOut)}</strong>
          </span>
        </div>

        {/* Date Search & Transaction Search for This Account */}
        <div className="px-4 py-2.5 bg-[#121620] border-b border-neutral-800 flex flex-wrap items-center gap-2 text-xs">
          <div className="flex items-center gap-1.5 bg-neutral-950 border border-neutral-700 rounded-lg px-2.5 py-1.5">
            <Calendar className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <input
              type="date"
              aria-label={`Search ${label} by Date`}
              data-testid={`${prefixTest}-date-search`}
              value={acctDateFilter[key]}
              onChange={(e) => setAcctDateFilter((p) => ({ ...p, [key]: e.target.value }))}
              className="bg-transparent text-neutral-100 text-xs font-mono focus:outline-none"
            />
            {acctDateFilter[key] && (
              <button
                type="button"
                onClick={() => setAcctDateFilter((p) => ({ ...p, [key]: '' }))}
                className="text-neutral-400 hover:text-amber-300 cursor-pointer"
                title="Clear date filter"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex-1 min-w-[180px] flex items-center gap-2 bg-neutral-950 border border-neutral-700 rounded-lg px-2.5 py-1.5">
            <Search className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
            <input
              type="text"
              aria-label={`Search ${label} transactions`}
              data-testid={`${prefixTest}-text-search`}
              value={acctTextSearch[key]}
              onChange={(e) => setAcctTextSearch((p) => ({ ...p, [key]: e.target.value }))}
              placeholder={`Search ${label} descriptions or amounts...`}
              className="w-full bg-transparent text-neutral-100 placeholder:text-neutral-500 text-xs focus:outline-none"
            />
            {acctTextSearch[key] && (
              <button
                type="button"
                onClick={() => setAcctTextSearch((p) => ({ ...p, [key]: '' }))}
                className="text-neutral-400 hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Add Transaction Form */}
        <form
          onSubmit={(e) => handleAddAccountTx(key, e)}
          data-testid={`${prefixTest}-add-tx-form`}
          className="px-4 py-3 bg-[#151923] border-b border-neutral-800 grid grid-cols-1 sm:grid-cols-12 gap-2 items-center text-xs"
        >
          <input
            type="date"
            aria-label={`${label} Entry Date`}
            data-testid={`${prefixTest}-add-date`}
            value={draft.dateIso}
            onChange={(e) =>
              setDrafts((p) => ({ ...p, [key]: { ...p[key], dateIso: e.target.value } }))
            }
            className="sm:col-span-3 px-2.5 py-2 rounded-lg bg-neutral-950 border border-neutral-700 text-neutral-100 font-mono text-xs focus:border-amber-400 focus:outline-none"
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
            className="sm:col-span-4 px-2.5 py-2 rounded-lg bg-neutral-950 border border-neutral-700 text-neutral-100 placeholder:text-neutral-500 text-xs focus:border-amber-400 focus:outline-none"
          />

          <div className="sm:col-span-2 grid grid-cols-2 rounded-lg bg-neutral-950 border border-neutral-700 p-0.5">
            <button
              type="button"
              data-testid={`${prefixTest}-dir-paid`}
              onClick={() =>
                setDrafts((p) => ({ ...p, [key]: { ...p[key], direction: 'paid' } }))
              }
              title={`Paid (+) deposits into ${label} & syncs to Details Daily Hisab`}
              className={`py-1.5 rounded-md font-black text-[11px] cursor-pointer transition-colors ${
                draft.direction === 'paid'
                  ? 'bg-emerald-600 text-white'
                  : 'text-neutral-400 hover:text-white'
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
              className={`py-1.5 rounded-md font-black text-[11px] cursor-pointer transition-colors ${
                draft.direction === 'received'
                  ? 'bg-rose-600 text-white'
                  : 'text-neutral-400 hover:text-white'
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
            className="sm:col-span-2 px-2.5 py-2 rounded-lg bg-neutral-950 border border-neutral-700 text-right font-mono font-bold text-neutral-100 placeholder:text-neutral-500 text-xs tabular-nums focus:border-amber-400 focus:outline-none"
          />

          <button
            type="submit"
            data-testid={`${prefixTest}-add-submit`}
            className="sm:col-span-1 py-2 px-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-neutral-950 font-black flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
            title={`Add transaction to ${label}`}
          >
            <Plus className="w-4 h-4" />
            <span className="sm:hidden">Add Entry</span>
          </button>
        </form>

        {/* Date-Wise Transaction History Table */}
        <div className="overflow-x-auto flex-1 max-h-[460px] overflow-y-auto">
          <table className="w-full text-xs border-collapse" data-testid={`${prefixTest}-ledger-table`}>
            <thead className="sticky top-0 z-10 bg-[#181c26] text-neutral-300 border-b border-neutral-700">
              <tr>
                <th className="text-left px-3 py-2.5 font-bold whitespace-nowrap">Date / Time</th>
                <th className="text-left px-3 py-2.5 font-bold">Description</th>
                <th className="text-right px-3 py-2.5 font-bold text-emerald-400 whitespace-nowrap">
                  Paid (+ In)
                </th>
                <th className="text-right px-3 py-2.5 font-bold text-rose-400 whitespace-nowrap">
                  Received (− Out)
                </th>
                <th className="text-right px-3 py-2.5 font-bold text-amber-300 whitespace-nowrap">
                  Balance
                </th>
                <th className="text-center px-2 py-2.5 font-bold w-20">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-800/80">
              {view.rows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-neutral-400">
                    No {label} transactions found for the current filter. Use the form above to record an entry.
                  </td>
                </tr>
              ) : (
                view.rows.map((entry) => (
                  <tr
                    key={entry.id}
                    className="hover:bg-neutral-800/40 transition-colors"
                  >
                    <td className="px-3 py-2.5 font-mono text-neutral-300 whitespace-nowrap align-top">
                      <div>{entry.formattedDate}</div>
                      {entry.createdAt && (
                        <div className="text-[10px] text-neutral-400">
                          {formatLocalTimeFromIso(entry.createdAt)}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2.5 align-top">
                      <div className="font-bold text-neutral-100">{entry.details}</div>
                      <div className="text-[11px] text-neutral-400 mt-0.5">
                        {getSourceBadgeText(entry.source)}
                        {entry.createdBy ? ` · Staff: ${entry.createdBy}` : ''}
                        {entry.notes ? ` · ${entry.notes}` : ''}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-bold tabular-nums text-emerald-400 whitespace-nowrap align-top">
                      {entry.balanceDelta > 0 ? `+ ${fmtRs(entry.balanceDelta)}` : '—'}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-bold tabular-nums text-rose-400 whitespace-nowrap align-top">
                      {entry.balanceDelta < 0 ? `− ${fmtRs(Math.abs(entry.balanceDelta))}` : '—'}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-black tabular-nums text-amber-200 whitespace-nowrap align-top">
                      Rs. {fmtRs(entry.runningBalance)}
                    </td>
                    <td className="px-2 py-2.5 text-center align-top">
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
                            className="p-1.5 rounded hover:bg-neutral-700 text-amber-300 cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            data-testid={`delete-tx-${entry.rawManual.id}`}
                            onClick={() => handleDeleteManualTx(entry)}
                            title="Delete transaction"
                            className="p-1.5 rounded hover:bg-rose-950/60 text-rose-400 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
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
                            className="p-1.5 rounded hover:bg-neutral-700 text-amber-300 cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              handleDeleteTransfer(entry.dateIso, entry.rawTransfer!.id)
                            }
                            title="Delete transfer"
                            className="p-1.5 rounded hover:bg-rose-950/60 text-rose-400 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <span className="text-[10px] text-neutral-500">Auto</span>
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
      className="flex-1 w-full min-h-full bg-[#090b0f] text-neutral-100 font-sans flex flex-col"
    >
      <FullScreenPageHeader
        title="Bank & Wallet Ledger"
        urduTitle="بینک اور والٹ کھاتہ"
        subtitle={`Separate ${bankName} & ${walletName} Ledgers · Synced with Daily Hisab`}
        icon={<Landmark className="w-5 h-5 text-amber-300" />}
        storeName={storeTitle}
        onBackToHome={onBackToHome}
        actions={
          <div className="flex flex-wrap items-center gap-1.5">
            {onNavigateToDailyHisab && (
              <button
                type="button"
                onClick={onNavigateToDailyHisab}
                className="px-2.5 py-1.5 bg-neutral-800 hover:bg-neutral-700 text-neutral-200 border border-neutral-700 font-bold rounded-xl text-xs flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-amber-400" />
                <span className="hidden sm:inline">Daily Hisab</span>
              </button>
            )}
            {onNavigateToDetailsDailyHisab && (
              <button
                type="button"
                onClick={onNavigateToDetailsDailyHisab}
                className="px-2.5 py-1.5 bg-neutral-800 hover:bg-neutral-700 text-neutral-200 border border-neutral-700 font-bold rounded-xl text-xs flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <BookOpen className="w-3.5 h-3.5 text-amber-400" />
                <span className="hidden sm:inline">Details Daily Hisab</span>
              </button>
            )}
            <button
              type="button"
              data-testid="open-transfer-modal-btn"
              onClick={() => setIsTransferModalOpen(true)}
              className="px-3 py-1.5 bg-amber-500 hover:bg-amber-400 text-neutral-950 font-black rounded-xl text-xs flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <ArrowLeftRight className="w-3.5 h-3.5" />
              <span>Transfer Funds</span>
            </button>
          </div>
        }
      />

      <div className="flex-1 min-h-0 p-3 sm:p-4 lg:p-5 space-y-4 overflow-y-auto">
        {toast && (
          <div className="px-4 py-2.5 rounded-xl bg-amber-500/15 border border-amber-400/40 text-amber-200 text-xs font-bold flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-amber-400 shrink-0" />
              <span>{toast}</span>
            </div>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="text-amber-300 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Top Control Toolbar: Account View Filter + Date Range + Global Search */}
        <div className="bg-[#11141b] border border-neutral-800 rounded-xl p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
          {/* Segmented View Tabs */}
          <div className="flex items-center gap-1 p-1 bg-neutral-950 border border-neutral-800 rounded-lg">
            <button
              type="button"
              onClick={() => setFocusView('both')}
              className={`px-3 py-1.5 rounded-md font-bold cursor-pointer whitespace-nowrap transition-colors ${
                focusView === 'both'
                  ? 'bg-amber-500 text-neutral-950'
                  : 'text-neutral-400 hover:text-white'
              }`}
            >
              Both Separate
            </button>
            <button
              type="button"
              onClick={() => setFocusView('bank')}
              className={`px-3 py-1.5 rounded-md font-bold cursor-pointer whitespace-nowrap transition-colors ${
                focusView === 'bank'
                  ? 'bg-amber-500 text-neutral-950'
                  : 'text-neutral-400 hover:text-white'
              }`}
            >
              {bankName}
            </button>
            <button
              type="button"
              onClick={() => setFocusView('wallet')}
              className={`px-3 py-1.5 rounded-md font-bold cursor-pointer whitespace-nowrap transition-colors ${
                focusView === 'wallet'
                  ? 'bg-amber-500 text-neutral-950'
                  : 'text-neutral-400 hover:text-white'
              }`}
            >
              {walletName}
            </button>
          </div>

          {/* Global Date Range & Transaction Search */}
          <div className="flex flex-wrap items-center gap-2 flex-1 justify-end">
            <div className="flex items-center gap-1.5 bg-neutral-950 border border-neutral-700 rounded-lg px-2.5 py-1.5">
              <span className="text-neutral-400 font-semibold">From:</span>
              <input
                type="date"
                aria-label="Filter From Date"
                value={globalDateFrom}
                onChange={(e) => setGlobalDateFrom(e.target.value)}
                className="bg-transparent text-neutral-100 font-mono text-xs focus:outline-none"
              />
            </div>

            <div className="flex items-center gap-1.5 bg-neutral-950 border border-neutral-700 rounded-lg px-2.5 py-1.5">
              <span className="text-neutral-400 font-semibold">To:</span>
              <input
                type="date"
                aria-label="Filter To Date"
                value={globalDateTo}
                onChange={(e) => setGlobalDateTo(e.target.value)}
                className="bg-transparent text-neutral-100 font-mono text-xs focus:outline-none"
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
                className="px-2.5 py-1.5 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-amber-300 font-bold cursor-pointer whitespace-nowrap"
              >
                All Dates
              </button>
            )}

            <div className="flex items-center gap-2 bg-neutral-950 border border-neutral-700 rounded-lg px-2.5 py-1.5 min-w-[200px] sm:min-w-[240px]">
              <Search className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <input
                type="text"
                aria-label="Global Transaction Search"
                data-testid="ledger-global-search"
                value={globalSearch}
                onChange={(e) => setGlobalSearch(e.target.value)}
                placeholder="Search any transaction or amount..."
                className="w-full bg-transparent text-neutral-100 placeholder:text-neutral-500 text-xs focus:outline-none"
              />
            </div>
          </div>
        </div>

        {/* Separate Bank Ledger & Separate Custom Wallet Ledger */}
        <div
          className={`grid gap-5 items-start ${
            focusView === 'both' ? 'grid-cols-1 xl:grid-cols-2' : 'grid-cols-1'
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
          className="bg-[#11141b] border border-amber-500/25 rounded-xl overflow-hidden"
        >
          <div className="px-4 py-3 bg-[#171a22] border-b border-neutral-800 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ArrowLeftRight className="w-4 h-4 text-amber-400" />
              <h3 className="text-sm font-black text-amber-300">
                Account Transfers (Cash ↔ {bankName} ↔ {walletName})
              </h3>
              <span className="text-xs text-neutral-400 hidden md:inline">
                · Moves funds cleanly without counting as Income or Expense
              </span>
            </div>
            <button
              type="button"
              onClick={() => setIsTransferModalOpen(true)}
              className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-neutral-950 text-xs font-black flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" /> New Transfer
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse" data-testid="transfers-history-table">
              <thead className="bg-[#181c26] text-neutral-300 border-b border-neutral-800">
                <tr>
                  <th className="text-left px-3 py-2 font-bold whitespace-nowrap">Date</th>
                  <th className="text-left px-3 py-2 font-bold">From (−)</th>
                  <th className="text-left px-3 py-2 font-bold">To (+)</th>
                  <th className="text-left px-3 py-2 font-bold">Description</th>
                  <th className="text-right px-3 py-2 font-bold text-amber-300">Amount</th>
                  <th className="text-center px-2 py-2 font-bold w-20">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-800/80">
                {filteredTransfers.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-5 text-center text-neutral-400">
                      No account transfers recorded yet. Click "New Transfer" to move funds between Cash, {bankName}, and {walletName}.
                    </td>
                  </tr>
                ) : (
                  filteredTransfers.map((tr) => (
                    <tr key={tr.id} className="hover:bg-neutral-800/40">
                      <td className="px-3 py-2 font-mono text-neutral-300 whitespace-nowrap">
                        {tr.formattedDate}
                      </td>
                      <td className="px-3 py-2 font-bold text-rose-400">
                        {tr.fromLabel} (−)
                      </td>
                      <td className="px-3 py-2 font-bold text-emerald-400">
                        {tr.toLabel} (+)
                      </td>
                      <td className="px-3 py-2 text-neutral-300">
                        {tr.details || 'Account Transfer'}
                      </td>
                      <td className="px-3 py-2 text-right font-mono font-black tabular-nums text-amber-300">
                        Rs. {fmtRs(tr.amount)}
                      </td>
                      <td className="px-2 py-2 text-center">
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
                            className="p-1.5 rounded hover:bg-neutral-700 text-amber-300 cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteTransfer(tr.dateIso, tr.id)}
                            title="Delete transfer"
                            className="p-1.5 rounded hover:bg-rose-950/60 text-rose-400 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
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

      {/* MODAL: NEW TRANSFER */}
      {isTransferModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateTransfer}
            data-testid="new-transfer-modal"
            className="w-full max-w-md bg-[#11141b] border-2 border-amber-500 rounded-2xl p-5 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between border-b border-neutral-800 pb-2.5">
              <h3 className="text-sm font-black text-amber-300 flex items-center gap-2">
                <ArrowLeftRight className="w-4 h-4" />
                <span>Transfer Funds (Cash / {bankName} / {walletName})</span>
              </h3>
              <button
                type="button"
                onClick={() => setIsTransferModalOpen(false)}
                className="p-1 rounded-lg hover:bg-neutral-800 text-neutral-400 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="font-bold text-neutral-300 block mb-1">Date</label>
                <input
                  type="date"
                  aria-label="Transfer Date"
                  value={transferDate}
                  onChange={(e) => setTransferDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-neutral-950 border border-neutral-700 text-neutral-100 font-mono"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-neutral-300 block mb-1">From Account (−)</label>
                  <select
                    aria-label="Transfer From Account"
                    data-testid="transfer-from-select"
                    value={transferFrom}
                    onChange={(e) => setTransferFrom(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-lg bg-neutral-950 border border-neutral-700 text-neutral-100 font-bold"
                  >
                    {transferAccountOptions.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="font-bold text-neutral-300 block mb-1">To Account (+)</label>
                  <select
                    aria-label="Transfer To Account"
                    data-testid="transfer-to-select"
                    value={transferTo}
                    onChange={(e) => setTransferTo(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-lg bg-neutral-950 border border-neutral-700 text-neutral-100 font-bold"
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
                <p className="text-[11px] font-bold text-rose-400">
                  Please choose two different accounts.
                </p>
              ) : (
                <p className="text-[11px] font-semibold text-amber-300/90 bg-amber-500/10 border border-amber-500/20 rounded-lg px-3 py-2">
                  {resolveOptionLabel(transferFrom)} (−) → {resolveOptionLabel(transferTo)} (+) · Transfer only, not counted as income or expense.
                </p>
              )}

              <div>
                <label className="font-bold text-neutral-300 block mb-1">Amount (Rs.)</label>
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
                  className="w-full px-3 py-2 rounded-lg bg-neutral-950 border border-neutral-700 text-neutral-100 font-mono font-bold text-right tabular-nums"
                />
              </div>

              <div>
                <label className="font-bold text-neutral-300 block mb-1">Description / Note (Optional)</label>
                <input
                  type="text"
                  aria-label="Transfer Description"
                  data-testid="transfer-details-input"
                  value={transferDetails}
                  onChange={(e) => setTransferDetails(e.target.value)}
                  placeholder="e.g. Evening cash deposit / wallet settlement"
                  className="w-full px-3 py-2 rounded-lg bg-neutral-950 border border-neutral-700 text-neutral-100"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-neutral-800">
              <button
                type="button"
                onClick={() => setIsTransferModalOpen(false)}
                className="px-4 py-2 rounded-xl border border-neutral-700 text-neutral-300 font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                data-testid="transfer-submit-btn"
                disabled={transferFrom === transferTo || !(Number(transferAmount) > 0)}
                className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-neutral-950 font-black cursor-pointer"
              >
                Confirm Transfer
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: EDIT MANUAL TRANSACTION */}
      {editingTx && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveEditedTx}
            data-testid="edit-tx-modal"
            className="w-full max-w-md bg-[#11141b] border-2 border-amber-500 rounded-2xl p-5 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between border-b border-neutral-800 pb-2.5">
              <h3 className="text-sm font-black text-amber-300">
                Edit {editingTx.accountLabel} Transaction
              </h3>
              <button
                type="button"
                onClick={() => setEditingTx(null)}
                className="p-1 rounded-lg hover:bg-neutral-800 text-neutral-400 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="font-bold text-neutral-300 block mb-1">Date</label>
                <input
                  type="date"
                  aria-label="Edit Transaction Date"
                  value={editingTx.dateIso}
                  onChange={(e) => setEditingTx({ ...editingTx, dateIso: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg bg-neutral-950 border border-neutral-700 text-neutral-100 font-mono"
                />
              </div>

              <div>
                <label className="font-bold text-neutral-300 block mb-1">Description</label>
                <input
                  type="text"
                  aria-label="Edit Transaction Description"
                  value={editingTx.description}
                  onChange={(e) => setEditingTx({ ...editingTx, description: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg bg-neutral-950 border border-neutral-700 text-neutral-100"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-neutral-300 block mb-1">Type</label>
                  <select
                    aria-label="Edit Transaction Type"
                    value={editingTx.direction}
                    onChange={(e) =>
                      setEditingTx({
                        ...editingTx,
                        direction: e.target.value === 'paid' ? 'paid' : 'received',
                      })
                    }
                    className="w-full px-2.5 py-2 rounded-lg bg-neutral-950 border border-neutral-700 text-neutral-100 font-bold"
                  >
                    <option value="paid">Paid (+ Deposit to Account)</option>
                    <option value="received">Received (− Withdraw to Cash)</option>
                  </select>
                </div>

                <div>
                  <label className="font-bold text-neutral-300 block mb-1">Amount (Rs.)</label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    required
                    aria-label="Edit Transaction Amount"
                    value={editingTx.amount}
                    onChange={(e) => setEditingTx({ ...editingTx, amount: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg bg-neutral-950 border border-neutral-700 text-neutral-100 font-mono font-bold text-right tabular-nums"
                  />
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-neutral-800">
              <button
                type="button"
                onClick={() => setEditingTx(null)}
                className="px-4 py-2 rounded-xl border border-neutral-700 text-neutral-300 font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-neutral-950 font-black cursor-pointer"
              >
                Save Changes
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: EDIT TRANSFER */}
      {editingTransfer && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveEditedTransfer}
            data-testid="edit-transfer-modal"
            className="w-full max-w-md bg-[#11141b] border-2 border-amber-500 rounded-2xl p-5 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between border-b border-neutral-800 pb-2.5">
              <h3 className="text-sm font-black text-amber-300">Edit Transfer</h3>
              <button
                type="button"
                onClick={() => setEditingTransfer(null)}
                className="p-1 rounded-lg hover:bg-neutral-800 text-neutral-400 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="font-bold text-neutral-300 block mb-1">Date</label>
                <input
                  type="date"
                  value={editingTransfer.dateIso}
                  onChange={(e) =>
                    setEditingTransfer({ ...editingTransfer, dateIso: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-lg bg-neutral-950 border border-neutral-700 text-neutral-100 font-mono"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-neutral-300 block mb-1">From (−)</label>
                  <select
                    value={editingTransfer.fromAccountId}
                    onChange={(e) =>
                      setEditingTransfer({ ...editingTransfer, fromAccountId: e.target.value })
                    }
                    className="w-full px-2.5 py-2 rounded-lg bg-neutral-950 border border-neutral-700 text-neutral-100 font-bold"
                  >
                    {transferAccountOptions.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="font-bold text-neutral-300 block mb-1">To (+)</label>
                  <select
                    value={editingTransfer.toAccountId}
                    onChange={(e) =>
                      setEditingTransfer({ ...editingTransfer, toAccountId: e.target.value })
                    }
                    className="w-full px-2.5 py-2 rounded-lg bg-neutral-950 border border-neutral-700 text-neutral-100 font-bold"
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
                <label className="font-bold text-neutral-300 block mb-1">Amount (Rs.)</label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  required
                  value={editingTransfer.amount}
                  onChange={(e) =>
                    setEditingTransfer({ ...editingTransfer, amount: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-lg bg-neutral-950 border border-neutral-700 text-neutral-100 font-mono font-bold text-right tabular-nums"
                />
              </div>

              <div>
                <label className="font-bold text-neutral-300 block mb-1">Description</label>
                <input
                  type="text"
                  value={editingTransfer.details}
                  onChange={(e) =>
                    setEditingTransfer({ ...editingTransfer, details: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-lg bg-neutral-950 border border-neutral-700 text-neutral-100"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-neutral-800">
              <button
                type="button"
                onClick={() => setEditingTransfer(null)}
                className="px-4 py-2 rounded-xl border border-neutral-700 text-neutral-300 font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={
                  editingTransfer.fromAccountId === editingTransfer.toAccountId ||
                  !(Number(editingTransfer.amount) > 0)
                }
                className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-neutral-950 font-black cursor-pointer"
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

import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  Users,
  Search,
  Plus,
  ArrowLeft,
  Phone,
  MapPin,
  CreditCard,
  Banknote,
  FileText,
  Printer,
  Download,
  Trash2,
  Edit2,
  Camera,
  CheckCircle2,
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  UserPlus,
  UserCheck,
  X,
  Wallet,
} from 'lucide-react';
import { Customer, CustomerLedgerEntry, StoreBranding } from '../types/pos';
import { formatRs } from '../data/defaultProducts';
import { WaqasDualProfileCards } from './WaqasDualProfileCards';
import { FullScreenPageHeader } from './FullScreenPageHeader';
import {
  printAllCustomersLedgerSummary,
  printCustomerLedgerReport,
} from '../utils/printerService';
import { AppDatePicker, getLocalTodayIso } from './AppDatePicker';
import { parseAnyDateToIso } from '../utils/detailsDailyHisabHelpers';
import {
  buildDuplicateNameSet,
  buildEntryCreatedAtIso,
  computeCustomerChronologicalHistory,
  computeCustomerLedgerStats,
  deduplicateCustomerLedgers,
  deduplicateCustomers,
  findDuplicateCustomerCandidate,
  generateUniqueCustomerCode,
  generateUniqueTransactionId,
  getCustomerDisplayId,
  getLocalCurrentTime24,
  roundUdhaarMoney,
  searchCustomersWithStats,
} from '../utils/customerUdhaarHelpers';
import {
  StoreScaleMeta,
  ShopDashboardSummary,
  listCustomersRemote,
  listCustomerLedgerRemote,
  fetchDashboardSummaryRemote,
} from '../utils/scaleClient';

interface CustomerLedgersPageProps {
  customers: Customer[];
  ledgerEntries: CustomerLedgerEntry[];
  branding?: StoreBranding;
  scaleMeta?: StoreScaleMeta | null;
  walletName?: string;
  bankName?: string;
  actorName?: string;
  initialTab?: 'credit' | 'customers' | 'udhaar' | 'ledger';
  onSaveCustomer: (customer: Customer) => void;
  onDeleteCustomer: (customerId: string) => void;
  onSaveLedgerEntry: (entry: CustomerLedgerEntry) => void;
  onDeleteLedgerEntry: (entryId: string) => void;
  onDeleteAllCustomers?: () => void;
  initialSelectedCustomerId?: string | null;
  onBackToPos?: () => void;
  onNavigateToDailyHisab?: () => void;
  onBackToHome?: () => void;
}

type ViewSection = 'credit' | 'udhaar';

export const CustomerLedgersPage: React.FC<CustomerLedgersPageProps> = ({
  customers,
  ledgerEntries,
  branding,
  scaleMeta = null,
  walletName = 'Mobile Wallet',
  bankName = 'Bank',
  actorName = 'Owner',
  initialTab = 'udhaar',
  onSaveCustomer,
  onDeleteCustomer,
  onSaveLedgerEntry,
  onDeleteLedgerEntry,
  onDeleteAllCustomers,
  initialSelectedCustomerId = null,
  onBackToPos,
  onNavigateToDailyHisab,
  onBackToHome,
}) => {
  const [viewSection, setViewSection] = useState<ViewSection>(() =>
    initialTab === 'credit' ? 'credit' : 'udhaar'
  );
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(
    initialSelectedCustomerId
  );

  // =========================================================================
  // CREDIT SECTION STATE (when navigated to Credit / New Udhaar)
  // =========================================================================
  const [creditSearchQuery, setCreditSearchQuery] = useState('');
  const [selectedCreditCustomerId, setSelectedCreditCustomerId] = useState<string | null>(null);
  const [creditAmount, setCreditAmount] = useState('');
  const [creditDateIso, setCreditDateIso] = useState(() => getLocalTodayIso());
  const [creditTime, setCreditTime] = useState(() => getLocalCurrentTime24());
  const [creditDetails, setCreditDetails] = useState('');
  const [creditStorekeeper, setCreditStorekeeper] = useState(actorName || 'Owner');
  const [lastSavedCreditInfo, setLastSavedCreditInfo] = useState<{
    customerId: string;
    customerName: string;
    amount: number;
  } | null>(null);
  const creditSaveLockRef = useRef(false);

  // Add New Customer inline form inside Credit section
  const [isCreditNewCustomerOpen, setIsCreditNewCustomerOpen] = useState(false);
  const [creditNewCustName, setCreditNewCustName] = useState('');
  const [creditNewCustPhone, setCreditNewCustPhone] = useState('');
  const [creditNewCustAddress, setCreditNewCustAddress] = useState('');
  const [creditDuplicateMatch, setCreditDuplicateMatch] = useState<Customer | null>(null);

  // =========================================================================
  // ORIGINAL CUSTOMER UDHAAR DIRECTORY & PAGINATION STATE
  // =========================================================================
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<'balance' | 'name' | 'recent'>('balance');
  const [onlyWithUdhaar, setOnlyWithUdhaar] = useState<boolean>(initialTab === 'udhaar');
  const [custPage, setCustPage] = useState<number>(1);
  const [custPageSize, setCustPageSize] = useState<number>(25);
  const [ledgerPage, setLedgerPage] = useState<number>(1);
  const ledgerPageSize = 50;

  const isRemoteCustomers =
    Boolean(scaleMeta?.isWindowed) ||
    (scaleMeta?.totalCustomers ?? 0) > customers.length ||
    customers.length >= 200;
  const [remoteCustomersState, setRemoteCustomersState] = useState<{
    items: Customer[];
    totalCount: number;
    totalPages: number;
  } | null>(null);
  const [remoteLedgerState, setRemoteLedgerState] = useState<{
    items: CustomerLedgerEntry[];
    totalCount: number;
    totalPages: number;
  } | null>(null);
  const [remoteSummary, setRemoteSummary] = useState<ShopDashboardSummary | null>(null);

  useEffect(() => {
    if (initialTab === 'credit') {
      setViewSection('credit');
      setSelectedCustomerId(null);
    } else {
      setViewSection('udhaar');
      setOnlyWithUdhaar(initialTab === 'udhaar');
    }
    setCustPage(1);
  }, [initialTab]);

  useEffect(() => {
    if (initialSelectedCustomerId) {
      setSelectedCustomerId(initialSelectedCustomerId);
      setViewSection('udhaar');
    }
  }, [initialSelectedCustomerId]);

  useEffect(() => {
    setCreditStorekeeper((prev) => (prev.trim() ? prev : actorName || 'Owner'));
  }, [actorName]);

  useEffect(() => {
    setLedgerPage(1);
    setRemoteLedgerState(null);
  }, [selectedCustomerId]);

  useEffect(() => {
    if (!isRemoteCustomers) {
      setRemoteSummary(null);
      return;
    }
    const ac = new AbortController();
    fetchDashboardSummaryRemote(undefined, ac.signal)
      .then((res) => {
        if (!ac.signal.aborted && res) setRemoteSummary(res);
      })
      .catch(() => {});
    return () => ac.abort();
  }, [isRemoteCustomers, customers.length, scaleMeta?.totalCustomers]);

  useEffect(() => {
    if (!isRemoteCustomers || selectedCustomerId || viewSection === 'credit') {
      if (!isRemoteCustomers) setRemoteCustomersState(null);
      return;
    }
    const ac = new AbortController();
    const timer = setTimeout(() => {
      listCustomersRemote(
        {
          q: searchQuery.trim() || undefined,
          udhaarOnly: searchQuery.trim() ? false : onlyWithUdhaar,
          page: custPage,
          pageSize: custPageSize,
        },
        ac.signal
      )
        .then((res) => {
          if (!ac.signal.aborted && res) {
            setRemoteCustomersState({
              items: res.items,
              totalCount: res.totalCount,
              totalPages: res.totalPages,
            });
          }
        })
        .catch(() => {});
    }, searchQuery.trim() ? 220 : 40);
    return () => {
      clearTimeout(timer);
      ac.abort();
    };
  }, [
    isRemoteCustomers,
    selectedCustomerId,
    viewSection,
    searchQuery,
    onlyWithUdhaar,
    custPage,
    custPageSize,
    customers.length,
  ]);

  useEffect(() => {
    if (!selectedCustomerId || (!isRemoteCustomers && ledgerEntries.length < 250)) {
      return;
    }
    const ac = new AbortController();
    listCustomerLedgerRemote(
      selectedCustomerId,
      { page: ledgerPage, pageSize: ledgerPageSize },
      ac.signal
    )
      .then((res) => {
        if (!ac.signal.aborted && res) {
          setRemoteLedgerState({
            items: res.items,
            totalCount: res.totalCount,
            totalPages: res.totalPages,
          });
        }
      })
      .catch(() => {});
    return () => ac.abort();
  }, [selectedCustomerId, isRemoteCustomers, ledgerPage, ledgerEntries.length]);

  // =========================================================================
  // MODALS STATE (ORIGINAL CUSTOMER UDHAAR MODALS)
  // =========================================================================
  const [isCustomerModalOpen, setIsCustomerModalOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);

  const [isEntryModalOpen, setIsEntryModalOpen] = useState(false);
  const [entryTargetCustomerId, setEntryTargetCustomerId] = useState<string | null>(null);
  const [entryType, setEntryType] = useState<'credit' | 'debit'>('debit');
  const [editingEntry, setEditingEntry] = useState<CustomerLedgerEntry | null>(null);

  // Print Modals
  const [isCustomerBillModalOpen, setIsCustomerBillModalOpen] = useState(false);
  const [isAllUdharModalOpen, setIsAllUdharModalOpen] = useState(false);
  const [customerToPreview, setCustomerToPreview] = useState<Customer | null>(null);
  const [isPrinting, setIsPrinting] = useState(false);

  // Delete All Customers Verification Modal
  const [isDeleteAllModalOpen, setIsDeleteAllModalOpen] = useState(false);
  const [deleteAllConfirmInput, setDeleteAllConfirmInput] = useState('');

  // Form states for Customer Modal
  const [custName, setCustName] = useState('');
  const [custPhone, setCustPhone] = useState('');
  const [custAddress, setCustAddress] = useState('');
  const [custPrevBalance, setCustPrevBalance] = useState('');
  const [custPhotoUrl, setCustPhotoUrl] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Form states for Entry Modal
  const [entryDate, setEntryDate] = useState(() => getLocalTodayIso());
  const [entryTime, setEntryTime] = useState(() => getLocalCurrentTime24());
  const [entryAmount, setEntryAmount] = useState('');
  const [entryDetails, setEntryDetails] = useState('');
  const [entryPaymentMethod, setEntryPaymentMethod] = useState('Cash');
  const [entryStorekeeper, setEntryStorekeeper] = useState(actorName || 'Owner');

  // Feedback / inline confirms
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [customerToDelete, setCustomerToDelete] = useState<Customer | null>(null);
  const [entryToDeleteId, setEntryToDeleteId] = useState<string | null>(null);
  const [printFeedback, setPrintFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3500);
  };

  // Deduplicated sources
  const cleanCustomers = useMemo(() => deduplicateCustomers(customers), [customers]);
  const cleanLedgers = useMemo(() => deduplicateCustomerLedgers(ledgerEntries), [ledgerEntries]);
  const duplicateNameSet = useMemo(() => buildDuplicateNameSet(cleanCustomers), [cleanCustomers]);
  const nextAutoCustomerCode = useMemo(
    () => generateUniqueCustomerCode(cleanCustomers),
    [cleanCustomers]
  );

  // Computed customer statistics: Remaining Udhaar = Total Credit − Total Received
  const customersWithStats = useMemo(() => {
    return cleanCustomers.map((c) => {
      const stats = computeCustomerLedgerStats(c, cleanLedgers);
      return {
        ...c,
        displayId: getCustomerDisplayId(c),
        totalCredit: stats.totalCredit,
        totalNewCredit: stats.totalNewCredit,
        totalDebit: stats.totalReceived,
        totalReceived: stats.totalReceived,
        currentBalance: stats.remainingBalance,
        remainingBalance: stats.remainingBalance,
        entriesCount: stats.transactionCount,
        lastDate: stats.lastActivityIso,
      };
    });
  }, [cleanCustomers, cleanLedgers]);

  // Fast Credit Section customer search results
  const creditSearchResults = useMemo(() => {
    const q = creditSearchQuery.trim();
    const base = q ? searchCustomersWithStats(customersWithStats, q) : customersWithStats;
    return base.slice(0, q ? 30 : 12);
  }, [customersWithStats, creditSearchQuery]);

  const selectedCreditCustomer = useMemo(
    () => customersWithStats.find((c) => c.id === selectedCreditCustomerId) || null,
    [customersWithStats, selectedCreditCustomerId]
  );

  // Recent Credit entries for Credit Section
  const todayIso = getLocalTodayIso();
  const recentCreditEntries = useMemo(() => {
    const custMap = new Map(customersWithStats.map((c) => [c.id, c]));
    return cleanLedgers
      .filter((e) => (Number(e.credit) || 0) > 0)
      .slice()
      .sort((a, b) => {
        const tA = b.createdAt || b.date || '';
        const tB = a.createdAt || a.date || '';
        return tA.localeCompare(tB);
      })
      .slice(0, 20)
      .map((e) => {
        const c = custMap.get(e.customerId);
        return {
          entry: e,
          customerName: c?.name || 'Customer',
          customerDisplayId: c ? getCustomerDisplayId(c) : e.customerId,
          customerPhone: c?.phone || '',
          dateIso: parseAnyDateToIso(e.date) || parseAnyDateToIso(e.createdAt) || e.date,
        };
      });
  }, [cleanLedgers, customersWithStats]);

  // Filtered and Sorted Customers for Customer Udhaar
  const filteredCustomers = useMemo(() => {
    let baseList = customersWithStats;

    const q = searchQuery.trim();
    const hasAnyDue = customersWithStats.some((c) => c.currentBalance > 0);
    if (onlyWithUdhaar && !q && hasAnyDue) {
      baseList = baseList.filter((c) => c.currentBalance > 0);
    }

    if (q) {
      baseList = searchCustomersWithStats(baseList, q);
    } else {
      baseList = [...baseList].sort((a, b) => {
        if (sortBy === 'balance') return b.currentBalance - a.currentBalance;
        if (sortBy === 'name') return a.name.localeCompare(b.name);
        if (sortBy === 'recent') return (b.lastDate || '').localeCompare(a.lastDate || '');
        return 0;
      });
    }

    return baseList;
  }, [customersWithStats, searchQuery, sortBy, onlyWithUdhaar]);

  useEffect(() => {
    setCustPage(1);
  }, [searchQuery, onlyWithUdhaar, sortBy, custPageSize]);

  const effectiveTotalCustomersCount =
    isRemoteCustomers && remoteCustomersState && !searchQuery.trim()
      ? remoteCustomersState.totalCount
      : filteredCustomers.length;
  const totalCustPages =
    isRemoteCustomers && remoteCustomersState && !searchQuery.trim()
      ? Math.max(1, remoteCustomersState.totalPages)
      : Math.max(1, Math.ceil(filteredCustomers.length / custPageSize));
  const safeCustPage = Math.min(custPage, totalCustPages);

  const displayedCustomers = useMemo(() => {
    if (isRemoteCustomers && remoteCustomersState && !searchQuery.trim()) {
      return remoteCustomersState.items.map((c) => {
        const stats = computeCustomerLedgerStats(c, cleanLedgers);
        return {
          ...c,
          displayId: getCustomerDisplayId(c),
          totalCredit: stats.totalCredit,
          totalNewCredit: stats.totalNewCredit,
          totalDebit: stats.totalReceived,
          totalReceived: stats.totalReceived,
          currentBalance: stats.remainingBalance,
          remainingBalance: stats.remainingBalance,
          entriesCount: stats.transactionCount,
          lastDate: stats.lastActivityIso,
        };
      });
    }
    const startIdx = (safeCustPage - 1) * custPageSize;
    return filteredCustomers.slice(startIdx, startIdx + custPageSize);
  }, [
    isRemoteCustomers,
    remoteCustomersState,
    searchQuery,
    filteredCustomers,
    safeCustPage,
    custPageSize,
    cleanLedgers,
  ]);

  const visibleCustPages = useMemo(() => {
    if (totalCustPages <= 7) return Array.from({ length: totalCustPages }, (_, i) => i + 1);
    const out: (number | 'ellipsis')[] = [1];
    const start = Math.max(2, safeCustPage - 1);
    const end = Math.min(totalCustPages - 1, safeCustPage + 1);
    if (start > 2) out.push('ellipsis');
    for (let p = start; p <= end; p++) out.push(p);
    if (end < totalCustPages - 1) out.push('ellipsis');
    out.push(totalCustPages);
    return out;
  }, [safeCustPage, totalCustPages]);

  // Grand Totals across all customers
  const grandSummary = useMemo(() => {
    if (isRemoteCustomers && remoteSummary) {
      const localNewCredit = cleanLedgers.reduce((s, e) => s + (Number(e.credit) || 0), 0);
      const localPrev = cleanCustomers.reduce((s, c) => s + (Number(c.previousBalance) || 0), 0);
      const localRec = cleanLedgers.reduce((s, e) => s + (Number(e.debit) || 0), 0);
      return {
        totalCustomers: Math.max(remoteSummary.accounts.totalCustomers, cleanCustomers.length),
        customersWithUdhaar: customersWithStats.filter((c) => c.currentBalance > 0).length,
        totalPreviousBalance: localPrev,
        totalGiven: Math.max(roundUdhaarMoney(localPrev + localNewCredit), 0),
        totalReceived: Math.max(localRec, 0),
        totalOutstanding: Math.max(
          remoteSummary.accounts.totalCustomerUdhaar,
          customersWithStats.reduce((s, c) => s + Math.max(0, c.currentBalance), 0)
        ),
      };
    }
    return {
      totalCustomers: customersWithStats.length,
      customersWithUdhaar: customersWithStats.filter((c) => c.currentBalance > 0).length,
      totalPreviousBalance: customersWithStats.reduce(
        (s, c) => s + (Number(c.previousBalance) || 0),
        0
      ),
      totalGiven: customersWithStats.reduce((s, c) => s + c.totalCredit, 0),
      totalReceived: customersWithStats.reduce((s, c) => s + c.totalReceived, 0),
      totalOutstanding: customersWithStats.reduce((s, c) => s + c.currentBalance, 0),
    };
  }, [customersWithStats, isRemoteCustomers, remoteSummary, cleanCustomers, cleanLedgers]);

  // Active Customer selected in Udhaar view
  const activeCustomer = useMemo(() => {
    if (!selectedCustomerId) return null;
    return customersWithStats.find((c) => c.id === selectedCustomerId) || null;
  }, [customersWithStats, selectedCustomerId]);

  const activeCustomerChronological = useMemo(() => {
    if (!activeCustomer) return [];
    const localCount = cleanLedgers.filter((e) => e.customerId === activeCustomer.id).length;
    const sourceEntries =
      remoteLedgerState && remoteLedgerState.items.length > 0 && localCount === 0
        ? remoteLedgerState.items
        : cleanLedgers;
    return computeCustomerChronologicalHistory(activeCustomer, sourceEntries);
  }, [activeCustomer, cleanLedgers, remoteLedgerState]);

  const ledgerTotalPages = Math.max(
    1,
    Math.ceil(activeCustomerChronological.length / ledgerPageSize)
  );
  const safeLedgerPage = Math.min(ledgerPage, ledgerTotalPages);
  const paginatedCustomerHistory = useMemo(() => {
    const startIdx = (safeLedgerPage - 1) * ledgerPageSize;
    return activeCustomerChronological.slice(startIdx, startIdx + ledgerPageSize);
  }, [activeCustomerChronological, safeLedgerPage]);

  // =========================================================================
  // CREDIT SECTION: HANDLERS (AUTOMATIC CONNECTION WITH CUSTOMER UDHAAR)
  // =========================================================================
  const handleOpenCreditNewCustomer = () => {
    setCreditDuplicateMatch(null);
    setFormError(null);
    setCreditNewCustName(creditSearchQuery.trim());
    setCreditNewCustPhone('');
    setCreditNewCustAddress('');
    setIsCreditNewCustomerOpen(true);
  };

  const handleSaveCreditNewCustomer = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = creditNewCustName.trim();
    if (!trimmedName) {
      setFormError('Customer Name is required');
      return;
    }

    const dup = findDuplicateCustomerCandidate(cleanCustomers, {
      name: trimmedName,
      phone: creditNewCustPhone,
      address: creditNewCustAddress,
    });
    if (dup) {
      setCreditDuplicateMatch(dup.customer);
      setFormError(
        dup.reason === 'phone'
          ? `A customer with this mobile number already exists (${dup.customer.name} · ${getCustomerDisplayId(dup.customer)}).`
          : `A matching customer already exists (${dup.customer.name} · ${getCustomerDisplayId(dup.customer)}).`
      );
      return;
    }

    const newCustomer: Customer = {
      id: `cust-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      customerCode: generateUniqueCustomerCode(cleanCustomers),
      name: trimmedName,
      phone: creditNewCustPhone.trim() || undefined,
      address: creditNewCustAddress.trim() || undefined,
      previousBalance: 0,
      createdAt: new Date().toISOString(),
    };

    onSaveCustomer(newCustomer);
    setSelectedCreditCustomerId(newCustomer.id);
    setCreditSearchQuery('');
    setCreditDuplicateMatch(null);
    setIsCreditNewCustomerOpen(false);
    setFormError(null);
    showToast(`Customer "${newCustomer.name}" (${newCustomer.customerCode}) created and selected.`);
  };

  const handleSaveCreditFromCreditPage = (e: React.FormEvent) => {
    e.preventDefault();
    if (creditSaveLockRef.current) return;
    if (!selectedCreditCustomer) {
      setFormError('Please search and select a customer before adding credit.');
      return;
    }
    const amt = roundUdhaarMoney(Number(creditAmount) || 0);
    if (amt <= 0) {
      setFormError('Please enter a valid Credit Amount greater than 0.');
      return;
    }

    creditSaveLockRef.current = true;
    try {
      const chosenDate = creditDateIso || getLocalTodayIso();
      const chosenTime = creditTime || getLocalCurrentTime24();
      const detailsText = creditDetails.trim() || 'Credit / New Udhaar';
      const storekeeper = creditStorekeeper.trim() || actorName || 'Owner';
      const newBalance = roundUdhaarMoney(selectedCreditCustomer.remainingBalance + amt);

      // Automatically link strictly by existing Customer ID (customer.id) — never creates duplicates
      const newEntry: CustomerLedgerEntry = {
        id: generateUniqueTransactionId('CRED'),
        customerId: selectedCreditCustomer.id,
        date: chosenDate,
        time: chosenTime,
        details: detailsText,
        credit: amt,
        debit: 0,
        runningBalance: newBalance,
        paymentMethod: 'Credit / Udhaar',
        storekeeperName: storekeeper,
        createdBy: storekeeper,
        source: 'credit_page',
        createdAt: buildEntryCreatedAtIso(chosenDate, chosenTime),
      };

      onSaveLedgerEntry(newEntry);
      setLastSavedCreditInfo({
        customerId: selectedCreditCustomer.id,
        customerName: selectedCreditCustomer.name,
        amount: amt,
      });
      setCreditAmount('');
      setCreditDetails('');
      setCreditTime(getLocalCurrentTime24());
      setFormError(null);
      showToast(
        `Rs. ${amt.toLocaleString('en-PK')} Credit added to ${selectedCreditCustomer.name}'s Udhaar account.`
      );
    } finally {
      setTimeout(() => {
        creditSaveLockRef.current = false;
      }, 250);
    }
  };

  // =========================================================================
  // CUSTOMER MODAL & ENTRY MODAL HANDLERS (ORIGINAL UDHAAR FLOWS)
  // =========================================================================
  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      setFormError('Image size must be less than 2MB');
      return;
    }
    const reader = new FileReader();
    reader.onloadend = () => {
      setCustPhotoUrl(reader.result as string);
    };
    reader.readAsDataURL(file);
  };

  const openNewCustomerModal = () => {
    setEditingCustomer(null);
    setCustName('');
    setCustPhone('');
    setCustAddress('');
    setCustPrevBalance('0');
    setCustPhotoUrl('');
    setFormError(null);
    setIsCustomerModalOpen(true);
  };

  const openEditCustomerModal = (customer: Customer) => {
    setEditingCustomer(customer);
    setCustName(customer.name);
    setCustPhone(customer.phone || '');
    setCustAddress(customer.address || '');
    setCustPrevBalance((Number(customer.previousBalance) || 0).toString());
    setCustPhotoUrl(customer.photoUrl || '');
    setFormError(null);
    setIsCustomerModalOpen(true);
  };

  const handleSaveCustomerSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!custName.trim()) {
      setFormError('Customer Name is required');
      return;
    }
    const dup = findDuplicateCustomerCandidate(cleanCustomers, {
      name: custName,
      phone: custPhone,
      address: custAddress,
      excludeId: editingCustomer?.id,
    });
    if (dup && dup.reason === 'phone') {
      setFormError(
        `Mobile number already belongs to ${dup.customer.name} (${getCustomerDisplayId(dup.customer)}).`
      );
      return;
    }

    const customerData: Customer = {
      id: editingCustomer?.id || `cust-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      customerCode: editingCustomer?.customerCode || generateUniqueCustomerCode(cleanCustomers),
      name: custName.trim(),
      phone: custPhone.trim() || undefined,
      address: custAddress.trim() || undefined,
      photoUrl: custPhotoUrl || undefined,
      previousBalance: roundUdhaarMoney(Math.max(0, Number(custPrevBalance) || 0)),
      createdAt: editingCustomer?.createdAt || new Date().toISOString(),
    };

    onSaveCustomer(customerData);
    setIsCustomerModalOpen(false);
    setFormError(null);
    showToast(editingCustomer ? 'Customer updated successfully' : 'New customer added successfully');
  };

  const openNewEntryModal = (type: 'credit' | 'debit', targetCustomerId?: string) => {
    const cid = targetCustomerId || activeCustomer?.id || null;
    if (!cid) return;
    setEditingEntry(null);
    setEntryTargetCustomerId(cid);
    setEntryType(type);
    setEntryDate(getLocalTodayIso());
    setEntryTime(getLocalCurrentTime24());
    setEntryAmount('');
    setEntryDetails(type === 'credit' ? 'Credit / Udhaar Given' : 'Udhaar Payment Received');
    setEntryPaymentMethod(type === 'debit' ? 'Cash' : 'Credit / Udhaar');
    setEntryStorekeeper(actorName || 'Owner');
    setFormError(null);
    setIsEntryModalOpen(true);
  };

  const openEditEntryModal = (entry: CustomerLedgerEntry) => {
    setEditingEntry(entry);
    setEntryTargetCustomerId(entry.customerId);
    const isCredit = (Number(entry.credit) || 0) > 0;
    setEntryType(isCredit ? 'credit' : 'debit');
    setEntryDate(parseAnyDateToIso(entry.date) || getLocalTodayIso());
    setEntryTime(entry.time || getLocalCurrentTime24());
    setEntryAmount((isCredit ? entry.credit : entry.debit).toString());
    setEntryDetails(entry.details);
    setEntryPaymentMethod(entry.paymentMethod || (isCredit ? 'Credit / Udhaar' : 'Cash'));
    setEntryStorekeeper(entry.storekeeperName || entry.createdBy || actorName || 'Owner');
    setFormError(null);
    setIsEntryModalOpen(true);
  };

  const entryModalCustomer = useMemo(() => {
    const cid = editingEntry?.customerId || entryTargetCustomerId || activeCustomer?.id;
    return cid ? customersWithStats.find((c) => c.id === cid) || null : null;
  }, [customersWithStats, editingEntry, entryTargetCustomerId, activeCustomer]);

  const handleSaveEntrySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const targetCid = editingEntry?.customerId || entryTargetCustomerId || activeCustomer?.id;
    if (!targetCid) return;
    const amt = roundUdhaarMoney(Number(entryAmount) || 0);
    if (amt <= 0) {
      setFormError('Please enter a valid positive amount');
      return;
    }

    const chosenDate = entryDate || getLocalTodayIso();
    const chosenTime = entryTime || getLocalCurrentTime24();
    const storekeeper = entryStorekeeper.trim() || actorName || 'Owner';
    const currentCustomerBal = entryModalCustomer?.remainingBalance || 0;
    const prevDelta = editingEntry
      ? (Number(editingEntry.credit) || 0) - (Number(editingEntry.debit) || 0)
      : 0;
    const nextDelta = entryType === 'credit' ? amt : -amt;
    const predictedBal = roundUdhaarMoney(currentCustomerBal - prevDelta + nextDelta);

    const newEntry: CustomerLedgerEntry = {
      id: editingEntry?.id || generateUniqueTransactionId(entryType === 'credit' ? 'CRED' : 'REC'),
      customerId: targetCid,
      date: chosenDate,
      time: chosenTime,
      details:
        entryDetails.trim() ||
        (entryType === 'credit' ? 'Credit / Udhaar Given' : 'Udhaar Payment Received'),
      credit: entryType === 'credit' ? amt : 0,
      debit: entryType === 'debit' ? amt : 0,
      runningBalance: predictedBal,
      invoiceNumber: editingEntry?.invoiceNumber,
      paymentMethod: entryType === 'credit' ? 'Credit / Udhaar' : entryPaymentMethod || 'Cash',
      storekeeperName: storekeeper,
      createdBy: editingEntry?.createdBy || storekeeper,
      source: editingEntry?.source || 'udhaar_page',
      createdAt: editingEntry
        ? editingEntry.createdAt
        : buildEntryCreatedAtIso(chosenDate, chosenTime),
      updatedAt: editingEntry ? new Date().toISOString() : undefined,
    };

    onSaveLedgerEntry(newEntry);
    setIsEntryModalOpen(false);
    setFormError(null);
    showToast(
      editingEntry
        ? 'Transaction updated cleanly'
        : entryType === 'credit'
        ? 'New credit recorded & synced'
        : 'Payment received & synced'
    );
  };

  // Export CSV
  const handleExportCustomerCSV = () => {
    if (!activeCustomer) return;
    const headers = [
      'Date',
      'Time',
      'Description',
      'Storekeeper',
      'Method',
      'Credit',
      'Received',
      'Remaining Udhaar',
    ];
    const rows = [
      [
        '-',
        '-',
        'Opening / Previous Balance',
        '-',
        '-',
        String(activeCustomer.previousBalance || 0),
        '0',
        String(activeCustomer.previousBalance || 0),
      ],
      ...activeCustomerChronological.map((r) => [
        r.formattedDate,
        r.displayTime,
        `"${(r.entry.details || '').replace(/"/g, '""')}"`,
        `"${r.storekeeper.replace(/"/g, '""')}"`,
        `"${(r.entry.paymentMethod || 'Cash').replace(/"/g, '""')}"`,
        String(r.credit),
        String(r.debit),
        String(r.runningBalance),
      ]),
    ];

    const csvContent =
      'data:text/csv;charset=utf-8,\uFEFF' +
      [
        headers.join(','),
        ...rows.map((r) => r.join(',')),
        `TOTALS,,,,,"${activeCustomer.totalCredit}","${activeCustomer.totalReceived}","${activeCustomer.remainingBalance}"`,
      ].join('\n');

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute(
      'download',
      `Waqas_Mart_Udhaar_${activeCustomer.name.replace(/\s+/g, '_')}_${getCustomerDisplayId(activeCustomer)}.csv`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Print handlers
  const handlePrintCustomerBill = async (targetCust?: Customer | null) => {
    const custBase = targetCust || activeCustomer;
    if (!custBase) return;
    const chrono = computeCustomerChronologicalHistory(custBase, cleanLedgers).map((r) => r.entry);
    setIsPrinting(true);
    setPrintFeedback(null);
    const res = await printCustomerLedgerReport(custBase, chrono, branding);
    setPrintFeedback({ ok: res.ok, text: res.message });
    setIsPrinting(false);
  };

  const handlePrintAllCustomersUdhar = async () => {
    setIsPrinting(true);
    setPrintFeedback(null);
    const res = await printAllCustomersLedgerSummary(customersWithStats, branding);
    setPrintFeedback({ ok: res.ok, text: res.message });
    setIsPrinting(false);
  };

  // =========================================================================
  // RENDER — RESTORED ORIGINAL LIGHT-THEME DESIGN & LAYOUT
  // =========================================================================
  return (
    <div className="flex-1 w-full min-h-full bg-[#f8fafc] text-slate-900 font-sans flex flex-col">
      <FullScreenPageHeader
        title={
          viewSection === 'credit'
            ? 'Credit / New Udhaar'
            : initialTab === 'customers'
            ? 'Customers Management'
            : 'Customer Udhaar & Ledgers'
        }
        urduTitle={viewSection === 'credit' ? 'نیا ادھار اندراج' : 'گاہک ادھار اور کھاتہ جات'}
        icon={
          viewSection === 'credit' ? (
            <CreditCard className="w-5 h-5 text-white" />
          ) : (
            <Users className="w-5 h-5 text-white" />
          )
        }
        onBackToHome={() => {
          if (onBackToHome) onBackToHome();
          else if (onBackToPos) onBackToPos();
        }}
        badge={`${grandSummary.totalCustomers} Customers`}
        badgeColor="bg-emerald-500/20 text-emerald-300 border-emerald-500/30"
        actions={
          <div className="flex items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={openNewCustomerModal}
              className="px-2.5 py-1.5 sm:px-3 sm:py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs flex items-center gap-1 shadow-sm transition active:scale-95 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>+ Add Customer</span>
            </button>
            <button
              type="button"
              onClick={handlePrintAllCustomersUdhar}
              disabled={isPrinting}
              className="px-2.5 py-1.5 sm:px-3 sm:py-1.5 bg-slate-800 hover:bg-slate-700 disabled:opacity-60 text-slate-200 border border-slate-700 font-bold rounded-xl text-xs flex items-center gap-1 shadow-sm transition active:scale-95 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5 text-amber-400" />
              <span className="hidden sm:inline">{isPrinting ? 'Printing...' : 'Print All'}</span>
            </button>
          </div>
        }
      />

      <div className="flex-1 min-h-0 p-3 sm:p-5 lg:p-6 w-full space-y-4 overflow-y-auto">
        {printFeedback && (
          <div
            className={`px-4 py-2.5 rounded-xl border text-xs font-bold flex items-center justify-between gap-2 ${
              printFeedback.ok
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-red-50 border-red-200 text-red-700'
            }`}
          >
            <span>{printFeedback.text}</span>
            <button
              type="button"
              onClick={() => setPrintFeedback(null)}
              className="font-black cursor-pointer"
            >
              ×
            </button>
          </div>
        )}

        {/* Toast Feedback */}
        {toastMsg && (
          <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 px-4 py-3 rounded-2xl shadow-sm flex flex-wrap items-center justify-between gap-3 text-xs sm:text-sm font-bold">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{toastMsg}</span>
            </div>
            {lastSavedCreditInfo && viewSection === 'credit' && (
              <button
                type="button"
                onClick={() => {
                  setViewSection('udhaar');
                  setSelectedCustomerId(lastSavedCreditInfo.customerId);
                }}
                className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shrink-0 cursor-pointer"
              >
                Open Customer Udhaar →
              </button>
            )}
          </div>
        )}

        {/* WAQAS MART Dual Profile Cards */}
        <div className="space-y-2">
          <WaqasDualProfileCards variant="sidebar" />
        </div>

        {/* ================================================================= */}
        {/* VIEW A: CREDIT / NEW UDHAAR SECTION (CONNECTED TO CUSTOMER UDHAAR)*/}
        {/* ================================================================= */}
        {viewSection === 'credit' ? (
          <div className="space-y-4">
            {/* Header Card */}
            <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-xl bg-amber-600 text-white flex items-center justify-center shadow-xs">
                  <CreditCard className="w-6 h-6 stroke-[2.2]" />
                </div>
                <div>
                  <h2 className="text-base sm:text-lg font-black text-slate-900 leading-tight">
                    Credit / New Udhaar (نیا ادھار اندراج)
                  </h2>
                  <p className="text-xs text-slate-500">
                    Search customer by Name, Mobile or ID — saves directly to Customer Udhaar & Details Daily Hisab
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {onNavigateToDailyHisab && (
                  <button
                    type="button"
                    onClick={onNavigateToDailyHisab}
                    className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <FileText className="w-4 h-4" />
                    <span>Daily Hisab</span>
                  </button>
                )}
                <button
                  type="button"
                  data-testid="tab-udhaar-page"
                  onClick={() => {
                    setSelectedCustomerId(null);
                    setViewSection('udhaar');
                    setOnlyWithUdhaar(false);
                  }}
                  className="px-3.5 py-2 bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs rounded-xl flex items-center gap-1.5 shadow-xs transition-all cursor-pointer"
                >
                  <Wallet className="w-4 h-4" />
                  <span>Customer Udhaar (کھاتہ)</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
              {/* LEFT: FAST CUSTOMER SEARCH + ADD NEW CUSTOMER */}
              <div className="lg:col-span-6 bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4 shadow-xs">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b border-slate-100 pb-3">
                  <div>
                    <h3 className="text-sm sm:text-base font-black text-slate-900">
                      1. Find or Add Customer
                    </h3>
                    <p className="text-xs text-slate-500">
                      Search by Customer Name, Mobile Number, or Customer ID
                    </p>
                  </div>
                  <button
                    type="button"
                    data-testid="credit-add-new-customer-btn"
                    onClick={handleOpenCreditNewCustomer}
                    className="px-3.5 py-2 bg-emerald-700 hover:bg-emerald-800 text-white font-bold rounded-xl text-xs flex items-center justify-center gap-1.5 shadow-xs transition cursor-pointer shrink-0"
                  >
                    <UserPlus className="w-4 h-4" />
                    <span>Add New Customer</span>
                  </button>
                </div>

                {/* Live Search Input */}
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    data-testid="credit-customer-search-input"
                    value={creditSearchQuery}
                    onChange={(e) => setCreditSearchQuery(e.target.value)}
                    placeholder="Type Name, Mobile (0300...), or Customer ID (WM-C-...)..."
                    className="w-full pl-10 pr-9 py-2.5 bg-slate-50 border border-slate-200 focus:border-emerald-600 focus:bg-white rounded-xl text-sm text-slate-900 placeholder-slate-400 font-semibold outline-none"
                  />
                  {creditSearchQuery && (
                    <button
                      type="button"
                      onClick={() => setCreditSearchQuery('')}
                      aria-label="Clear search"
                      className="p-1.5 text-slate-400 hover:text-slate-700 absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>

                {/* Inline Add New Customer Form inside Credit Page */}
                {isCreditNewCustomerOpen && (
                  <form
                    data-testid="credit-new-customer-form"
                    onSubmit={handleSaveCreditNewCustomer}
                    className="bg-emerald-50/60 border border-emerald-200 rounded-xl p-4 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-xs sm:text-sm font-black text-emerald-900 flex items-center gap-1.5">
                        <UserPlus className="w-4 h-4 text-emerald-700" />
                        <span>New Customer Account</span>
                      </h4>
                      <span className="text-[11px] font-mono font-bold text-emerald-800 bg-white border border-emerald-200 px-2 py-0.5 rounded-lg">
                        ID: {nextAutoCustomerCode}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">
                          Customer Name *
                        </label>
                        <input
                          type="text"
                          data-testid="credit-new-cust-name"
                          required
                          value={creditNewCustName}
                          onChange={(e) => {
                            setCreditNewCustName(e.target.value);
                            setCreditDuplicateMatch(null);
                          }}
                          placeholder="Full name"
                          className="w-full px-3 py-2 bg-white border border-slate-200 focus:border-emerald-600 rounded-xl text-xs font-semibold text-slate-900 outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">
                          Mobile Number
                        </label>
                        <input
                          type="tel"
                          data-testid="credit-new-cust-phone"
                          value={creditNewCustPhone}
                          onChange={(e) => {
                            setCreditNewCustPhone(e.target.value);
                            setCreditDuplicateMatch(null);
                          }}
                          placeholder="03XX-XXXXXXX"
                          className="w-full px-3 py-2 bg-white border border-slate-200 focus:border-emerald-600 rounded-xl text-xs font-mono text-slate-900 outline-none"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">
                          Address (Optional)
                        </label>
                        <input
                          type="text"
                          data-testid="credit-new-cust-address"
                          value={creditNewCustAddress}
                          onChange={(e) => setCreditNewCustAddress(e.target.value)}
                          placeholder="Street / Mohalla / Shop"
                          className="w-full px-3 py-2 bg-white border border-slate-200 focus:border-emerald-600 rounded-xl text-xs text-slate-900 outline-none"
                        />
                      </div>
                    </div>

                    {creditDuplicateMatch && (
                      <div className="bg-red-50 border border-red-200 rounded-xl p-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                        <span className="text-red-800 font-semibold">
                          Existing customer found: <strong>{creditDuplicateMatch.name}</strong> (
                          {getCustomerDisplayId(creditDuplicateMatch)} ·{' '}
                          {creditDuplicateMatch.phone || '-'})
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedCreditCustomerId(creditDuplicateMatch.id);
                            setIsCreditNewCustomerOpen(false);
                            setCreditDuplicateMatch(null);
                            setFormError(null);
                          }}
                          className="px-3 py-1.5 bg-emerald-700 text-white font-bold rounded-lg text-xs cursor-pointer shrink-0"
                        >
                          Select This Customer
                        </button>
                      </div>
                    )}

                    <div className="flex items-center justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setIsCreditNewCustomerOpen(false);
                          setCreditDuplicateMatch(null);
                        }}
                        className="px-3.5 py-2 border border-slate-200 bg-white hover:bg-slate-100 rounded-xl text-xs font-bold text-slate-600 cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        data-testid="credit-new-cust-save-btn"
                        className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white font-bold rounded-xl text-xs cursor-pointer"
                      >
                        Save & Select Customer
                      </button>
                    </div>
                  </form>
                )}

                {/* Search Results List */}
                <div
                  className="space-y-2 max-h-[380px] overflow-y-auto pr-0.5"
                  data-testid="credit-search-results"
                >
                  {creditSearchResults.length === 0 ? (
                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-6 text-center space-y-2">
                      <p className="text-xs sm:text-sm font-bold text-slate-700">
                        No matching customer found for "{creditSearchQuery}".
                      </p>
                      <button
                        type="button"
                        onClick={handleOpenCreditNewCustomer}
                        className="px-3.5 py-2 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 rounded-xl text-xs font-bold cursor-pointer"
                      >
                        + Add "{creditSearchQuery || 'New Customer'}" Now
                      </button>
                    </div>
                  ) : (
                    creditSearchResults.map((c) => {
                      const isSelected = c.id === selectedCreditCustomerId;
                      const isDupName = duplicateNameSet.has(c.name.trim().toLowerCase());
                      return (
                        <button
                          key={c.id}
                          type="button"
                          data-testid={`credit-search-result-${c.id}`}
                          onClick={() => {
                            setSelectedCreditCustomerId(c.id);
                            setFormError(null);
                          }}
                          className={`w-full text-left p-3 rounded-xl border transition cursor-pointer flex items-start justify-between gap-3 ${
                            isSelected
                              ? 'bg-emerald-50 border-emerald-600 ring-1 ring-emerald-500/40'
                              : 'bg-white border-slate-200 hover:border-emerald-400 hover:bg-slate-50'
                          }`}
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-bold text-sm text-slate-900 truncate">
                                {c.name}
                              </span>
                              <span className="font-mono text-[11px] font-bold text-slate-700 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded">
                                {c.displayId}
                              </span>
                              {isDupName && (
                                <span className="text-[10px] font-bold text-amber-800 bg-amber-100 border border-amber-300 px-1.5 py-0.5 rounded">
                                  Same Name · Verify ID/Phone
                                </span>
                              )}
                            </div>
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-600">
                              <span className="font-mono flex items-center gap-1">
                                <Phone className="w-3 h-3 text-emerald-600" />
                                {c.phone || 'No mobile'}
                              </span>
                              {c.address && (
                                <span className="flex items-center gap-1 text-slate-500 truncate max-w-[260px]">
                                  <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
                                  {c.address}
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="text-right shrink-0">
                            <span className="block text-[10px] uppercase font-bold text-slate-400">
                              Prev Udhaar
                            </span>
                            <span
                              className={`font-mono font-black text-sm tabular-nums ${
                                c.remainingBalance > 0 ? 'text-red-700' : 'text-emerald-700'
                              }`}
                            >
                              {formatRs(c.remainingBalance)}
                            </span>
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>

              {/* RIGHT: ADD CREDIT ENTRY FORM */}
              <div className="lg:col-span-6 bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4 shadow-xs">
                <div className="border-b border-slate-100 pb-3">
                  <h3 className="text-sm sm:text-base font-black text-slate-900">
                    2. Record Credit / New Udhaar
                  </h3>
                  <p className="text-xs text-slate-500">
                    Automatically adds to selected Customer Udhaar account & Details Daily Hisab
                  </p>
                </div>

                {!selectedCreditCustomer ? (
                  <div
                    data-testid="credit-no-customer-prompt"
                    className="bg-slate-50 border border-dashed border-slate-300 rounded-xl p-8 text-center space-y-2"
                  >
                    <UserCheck className="w-8 h-8 text-emerald-600 mx-auto" />
                    <p className="text-sm font-black text-slate-800">Select a Customer First</p>
                    <p className="text-xs text-slate-500 max-w-sm mx-auto">
                      Search by Name, Mobile Number, or Customer ID on the left and tap the correct customer account before entering Credit.
                    </p>
                  </div>
                ) : (
                  <form
                    data-testid="credit-entry-form"
                    onSubmit={handleSaveCreditFromCreditPage}
                    className="space-y-3.5"
                  >
                    {/* Selected Customer Banner */}
                    <div
                      data-testid="credit-selected-customer-card"
                      className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm sm:text-base font-black text-slate-900">
                            {selectedCreditCustomer.name}
                          </span>
                          <span className="font-mono text-xs font-bold text-emerald-800 bg-white border border-emerald-200 px-2 py-0.5 rounded">
                            {selectedCreditCustomer.displayId}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
                          <span className="font-mono">
                            {selectedCreditCustomer.phone || 'No mobile'}
                          </span>
                          {selectedCreditCustomer.address && (
                            <span className="text-slate-500 truncate max-w-[240px]">
                              {selectedCreditCustomer.address}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center sm:flex-col sm:items-end justify-between gap-1.5 shrink-0">
                        <div className="text-left sm:text-right">
                          <span className="block text-[10px] uppercase font-bold text-slate-500">
                            Current Udhaar
                          </span>
                          <span className="font-mono font-black text-base text-red-700 tabular-nums">
                            {formatRs(selectedCreditCustomer.remainingBalance)}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setViewSection('udhaar');
                            setSelectedCustomerId(selectedCreditCustomer.id);
                          }}
                          className="text-[11px] font-bold text-emerald-700 hover:underline cursor-pointer"
                        >
                          Open Udhaar Account →
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-bold text-slate-600 mb-1">
                          Credit Amount (Rs.) *
                        </label>
                        <input
                          type="number"
                          step="any"
                          min="1"
                          required
                          data-testid="credit-amount-input"
                          value={creditAmount}
                          onChange={(e) => setCreditAmount(e.target.value)}
                          placeholder="Enter Credit Amount"
                          className="w-full px-3.5 py-2.5 bg-white border border-slate-300 focus:border-emerald-600 rounded-xl font-mono text-lg font-black text-slate-900 tabular-nums outline-none"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-slate-600 mb-1">
                          Date *
                        </label>
                        <AppDatePicker
                          value={creditDateIso}
                          onChange={setCreditDateIso}
                          theme="light"
                          className="w-full"
                          ariaLabel="Credit Date"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-slate-600 mb-1">
                          Time *
                        </label>
                        <input
                          type="time"
                          data-testid="credit-time-input"
                          value={creditTime}
                          onChange={(e) => setCreditTime(e.target.value)}
                          className="w-full px-3 py-2 bg-white border border-slate-300 focus:border-emerald-600 rounded-xl font-mono text-sm text-slate-900 outline-none"
                        />
                      </div>

                      <div className="sm:col-span-2">
                        <label className="block text-xs font-bold text-slate-600 mb-1">
                          Description / Details
                        </label>
                        <input
                          type="text"
                          data-testid="credit-details-input"
                          value={creditDetails}
                          onChange={(e) => setCreditDetails(e.target.value)}
                          placeholder="e.g. Monthly Grocery, Sugar & Rice, Counter Udhaar"
                          className="w-full px-3 py-2 bg-white border border-slate-300 focus:border-emerald-600 rounded-xl text-xs sm:text-sm text-slate-900 outline-none"
                        />
                      </div>

                      <div className="sm:col-span-2">
                        <label className="block text-xs font-bold text-slate-600 mb-1">
                          Storekeeper Name *
                        </label>
                        <input
                          type="text"
                          required
                          data-testid="credit-storekeeper-input"
                          value={creditStorekeeper}
                          onChange={(e) => setCreditStorekeeper(e.target.value)}
                          placeholder="Storekeeper / Cashier Name"
                          className="w-full px-3 py-2 bg-white border border-slate-300 focus:border-emerald-600 rounded-xl text-xs sm:text-sm font-semibold text-slate-900 outline-none"
                        />
                      </div>
                    </div>

                    {/* New Balance Preview */}
                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 flex items-center justify-between text-xs">
                      <span className="text-slate-600 font-bold">
                        Updated Udhaar Balance After Save
                      </span>
                      <span className="font-mono font-black text-base text-red-700 tabular-nums">
                        {formatRs(
                          roundUdhaarMoney(
                            selectedCreditCustomer.remainingBalance + (Number(creditAmount) || 0)
                          )
                        )}
                      </span>
                    </div>

                    <button
                      type="submit"
                      data-testid="credit-save-btn"
                      className="w-full py-3 bg-emerald-700 hover:bg-emerald-800 text-white font-bold rounded-xl text-sm shadow-xs transition active:scale-[0.99] cursor-pointer"
                    >
                      Save Credit & Update Customer Udhaar
                    </button>
                  </form>
                )}
              </div>
            </div>

            {/* RECENT CREDIT TRANSACTIONS */}
            <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
              <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                <h3 className="text-xs sm:text-sm font-black text-slate-800">
                  Recent Credit Transactions (
                  {recentCreditEntries.filter((r) => r.dateIso === todayIso).length} Today)
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    setViewSection('udhaar');
                    setOnlyWithUdhaar(false);
                  }}
                  className="text-xs font-bold text-emerald-700 hover:underline cursor-pointer"
                >
                  Open Customer Udhaar →
                </button>
              </div>
              {recentCreditEntries.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-400">
                  No credit transactions recorded yet.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead className="bg-slate-100 border-b border-slate-200 text-slate-700 font-bold uppercase text-[10px]">
                      <tr>
                        <th className="px-4 py-2.5">Date & Time</th>
                        <th className="px-4 py-2.5">Customer</th>
                        <th className="px-4 py-2.5">Description</th>
                        <th className="px-4 py-2.5">Storekeeper</th>
                        <th className="px-4 py-2.5 text-right">Credit</th>
                        <th className="px-4 py-2.5 text-center">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {recentCreditEntries.map(
                        ({ entry, customerName, customerDisplayId, dateIso }) => (
                          <tr key={entry.id} className="hover:bg-slate-50">
                            <td className="px-4 py-2.5 font-mono text-slate-600 whitespace-nowrap">
                              <div>{dateIso}</div>
                              <div className="text-[10px] text-slate-400">
                                {entry.time || '-'}
                              </div>
                            </td>
                            <td className="px-4 py-2.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setViewSection('udhaar');
                                  setSelectedCustomerId(entry.customerId);
                                }}
                                className="text-left hover:underline cursor-pointer"
                              >
                                <div className="font-bold text-slate-900">{customerName}</div>
                                <div className="font-mono text-[10px] text-slate-500">
                                  {customerDisplayId}
                                </div>
                              </button>
                            </td>
                            <td className="px-4 py-2.5 text-slate-700">{entry.details}</td>
                            <td className="px-4 py-2.5 text-slate-600 font-semibold">
                              {entry.storekeeperName || entry.createdBy || 'Owner'}
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono font-bold text-red-700 tabular-nums">
                              {formatRs(entry.credit)}
                            </td>
                            <td className="px-4 py-2.5 text-center">
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => openEditEntryModal(entry)}
                                  title="Edit Credit"
                                  className="p-1.5 text-slate-500 hover:text-emerald-700 hover:bg-slate-100 rounded-lg cursor-pointer"
                                >
                                  <Edit2 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEntryToDeleteId(entry.id)}
                                  title="Delete Credit"
                                  className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        )
                      )}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        ) : (
          /* ================================================================= */
          /* VIEW B: RESTORED ORIGINAL CUSTOMER UDHAAR & LEDGERS PAGE          */
          /* ================================================================= */
          <>
            {/* Header and Switcher (Matches Original SupplierLedgersPage Design) */}
            <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-xl bg-emerald-700 text-white flex items-center justify-center shadow-xs">
                  <Users className="w-6 h-6 stroke-[2.2]" />
                </div>
                <div>
                  <h2 className="text-base sm:text-lg font-black text-slate-900 leading-tight">
                    Customer Udhaar & Ledgers (گاہک ادھار و کھاتہ جات)
                  </h2>
                  <p className="text-xs text-slate-500">
                    Complete Udhaar balances, credit bills, payment recoveries and account history
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {onNavigateToDailyHisab && (
                  <button
                    type="button"
                    onClick={onNavigateToDailyHisab}
                    className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <FileText className="w-4 h-4" />
                    <span>Daily Hisab</span>
                  </button>
                )}

                {onBackToPos && (
                  <button
                    type="button"
                    onClick={onBackToPos}
                    className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" />
                    <span>Back to POS</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setIsAllUdharModalOpen(true)}
                  className="px-3 py-2 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 font-bold text-xs rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <FileText className="w-4 h-4" />
                  <span>Master Udhar Report</span>
                </button>

                <button
                  type="button"
                  onClick={openNewCustomerModal}
                  className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 active:scale-95 text-white font-bold text-xs rounded-xl flex items-center gap-1.5 shadow-xs transition-all cursor-pointer"
                >
                  <Plus className="w-4 h-4 stroke-[3]" />
                  <span>+ Add Customer (نیا گاہک)</span>
                </button>

                {cleanCustomers.length > 0 && onDeleteAllCustomers && (
                  <button
                    type="button"
                    onClick={() => {
                      setDeleteAllConfirmInput('');
                      setIsDeleteAllModalOpen(true);
                    }}
                    className="px-3.5 py-2 bg-red-600 hover:bg-red-700 active:scale-95 text-white font-bold text-xs rounded-xl flex items-center gap-1 shadow-xs transition-all cursor-pointer"
                    title="Delete all customers"
                  >
                    <Trash2 className="w-4 h-4" />
                    <span>All Delete ({cleanCustomers.length})</span>
                  </button>
                )}
              </div>
            </div>

            {/* Summary KPI Cards */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs">
                <span className="text-[10px] uppercase font-bold text-slate-400 block">
                  Total Customers
                </span>
                <span className="text-xl font-black text-slate-900 tabular-nums">
                  {grandSummary.totalCustomers}
                </span>
                <span className="block text-[11px] text-slate-500 mt-0.5">
                  {grandSummary.customersWithUdhaar} active Udhaar accounts
                </span>
              </div>

              <div className="bg-amber-50/70 border border-amber-200 rounded-2xl p-4 shadow-xs">
                <span className="text-[10px] uppercase font-bold text-amber-800 block">
                  Total Credit / Udhaar
                </span>
                <span className="text-xl font-black text-amber-950 tabular-nums">
                  {formatRs(grandSummary.totalGiven)}
                </span>
                <span className="block text-[11px] text-amber-700 mt-0.5">
                  Opening + Credit Given
                </span>
              </div>

              <div className="bg-emerald-50/70 border border-emerald-200 rounded-2xl p-4 shadow-xs">
                <span className="text-[10px] uppercase font-bold text-emerald-700 block">
                  Total Received (وصولی)
                </span>
                <span className="text-xl font-black text-emerald-950 tabular-nums">
                  {formatRs(grandSummary.totalReceived)}
                </span>
                <span className="block text-[11px] text-emerald-700 mt-0.5">
                  Total Cash & Account Recovery
                </span>
              </div>

              <div className="bg-red-50/70 border border-red-200 rounded-2xl p-4 shadow-xs">
                <span className="text-[10px] uppercase font-bold text-red-700 block">
                  Remaining Udhaar Due
                </span>
                <span className="text-xl font-black text-red-950 tabular-nums">
                  {formatRs(grandSummary.totalOutstanding)}
                </span>
                <span className="block text-[11px] text-red-700 mt-0.5">
                  Total Credit − Total Received
                </span>
              </div>
            </div>

            {selectedCustomerId && activeCustomer ? (
              /* =========================================================== */
              /* INDIVIDUAL CUSTOMER ACCOUNT & TRANSACTION HISTORY           */
              /* =========================================================== */
              <div className="space-y-4" data-testid="selected-customer-account-view">
                {/* Customer Detail Header */}
                <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => setSelectedCustomerId(null)}
                    className="flex items-center gap-1.5 text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 px-3 py-2 rounded-xl transition-colors cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" />
                    <span>Back to All Customers (تمام گاہک)</span>
                  </button>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      data-testid="udhaar-receive-payment-btn"
                      onClick={() => openNewEntryModal('debit', activeCustomer.id)}
                      className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl flex items-center gap-1.5 shadow-xs transition-all cursor-pointer"
                    >
                      <Banknote className="w-4 h-4" />
                      <span>+ Receive Payment (رقم وصولی)</span>
                    </button>

                    <button
                      type="button"
                      data-testid="udhaar-add-credit-btn"
                      onClick={() => openNewEntryModal('credit', activeCustomer.id)}
                      className="px-4 py-2 bg-amber-500 hover:bg-amber-600 text-white font-bold text-xs rounded-xl flex items-center gap-1.5 shadow-xs transition-all cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                      <span>+ Add Credit (نیا ادھار)</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setCustomerToPreview(activeCustomer);
                        setIsCustomerBillModalOpen(true);
                      }}
                      className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <FileText className="w-4 h-4" />
                      <span>Preview</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handlePrintCustomerBill(activeCustomer)}
                      disabled={isPrinting}
                      className="px-3 py-2 bg-slate-100 hover:bg-slate-200 disabled:opacity-60 text-slate-700 font-bold text-xs rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <Printer className="w-4 h-4" />
                      <span>{isPrinting ? 'Printing...' : 'Print Ledger'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleExportCustomerCSV}
                      className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <Download className="w-4 h-4" />
                      <span>Export CSV</span>
                    </button>
                  </div>
                </div>

                {/* Customer Profile Card */}
                <div className="bg-gradient-to-r from-emerald-900 to-slate-900 text-white p-4 sm:p-5 rounded-2xl shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="flex items-start gap-3.5 min-w-0">
                    <div className="w-14 h-14 rounded-xl bg-white/15 border border-white/25 text-white font-black flex items-center justify-center text-xl overflow-hidden shrink-0">
                      {activeCustomer.photoUrl ? (
                        <img
                          src={activeCustomer.photoUrl}
                          alt={activeCustomer.name}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        activeCustomer.name.charAt(0).toUpperCase()
                      )}
                    </div>
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[10px] font-black uppercase text-emerald-300 tracking-wider">
                          Customer Account
                        </span>
                        <span
                          data-testid="selected-customer-id-badge"
                          className="font-mono text-[11px] font-bold text-amber-200 bg-white/10 border border-white/20 px-2 py-0.5 rounded"
                        >
                          {activeCustomer.displayId}
                        </span>
                        <button
                          type="button"
                          onClick={() => openEditCustomerModal(activeCustomer)}
                          className="p-1 text-slate-300 hover:text-white rounded cursor-pointer"
                          title="Edit Customer Details"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <h3 className="text-xl font-black text-white truncate">
                        {activeCustomer.name}
                      </h3>
                      <p className="text-xs text-slate-300">
                        {activeCustomer.phone ? `Phone: ${activeCustomer.phone}` : 'No mobile'}
                        {activeCustomer.address ? ` • ${activeCustomer.address}` : ''}
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 shrink-0">
                    <div className="bg-white/10 border border-white/20 p-2.5 rounded-xl text-right">
                      <span className="text-[10px] font-bold text-slate-300 uppercase block">
                        Opening
                      </span>
                      <span className="text-sm sm:text-base font-black text-white font-mono tabular-nums">
                        {formatRs(activeCustomer.previousBalance || 0)}
                      </span>
                    </div>
                    <div className="bg-white/10 border border-white/20 p-2.5 rounded-xl text-right">
                      <span className="text-[10px] font-bold text-amber-200 uppercase block">
                        Total Credit
                      </span>
                      <span
                        data-testid="selected-customer-total-credit"
                        className="text-sm sm:text-base font-black text-amber-300 font-mono tabular-nums"
                      >
                        {formatRs(activeCustomer.totalCredit)}
                      </span>
                    </div>
                    <div className="bg-white/10 border border-white/20 p-2.5 rounded-xl text-right">
                      <span className="text-[10px] font-bold text-emerald-200 uppercase block">
                        Total Received
                      </span>
                      <span
                        data-testid="selected-customer-total-received"
                        className="text-sm sm:text-base font-black text-emerald-300 font-mono tabular-nums"
                      >
                        {formatRs(activeCustomer.totalReceived)}
                      </span>
                    </div>
                    <div className="bg-white/15 border border-amber-300/40 p-2.5 rounded-xl text-right">
                      <span className="text-[10px] font-bold text-amber-100 uppercase block">
                        Remaining Udhaar
                      </span>
                      <span
                        data-testid="selected-customer-remaining-balance"
                        className="text-base sm:text-lg font-black text-amber-300 font-mono tabular-nums"
                      >
                        {formatRs(activeCustomer.remainingBalance)}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Transaction History Table */}
                <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
                  <div className="p-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-700">
                      Transaction History ({activeCustomerChronological.length} records)
                    </span>
                  </div>

                  {/* Mobile Cards */}
                  <div className="md:hidden divide-y divide-slate-100">
                    {(activeCustomer.previousBalance || 0) !== 0 && (
                      <div className="p-3.5 bg-slate-50 flex items-center justify-between gap-2 text-xs">
                        <div>
                          <div className="font-bold text-slate-800">
                            Opening / Previous Balance
                          </div>
                          <div className="text-[11px] text-slate-500">Brought forward</div>
                        </div>
                        <div className="font-mono font-black text-red-700 tabular-nums">
                          {formatRs(activeCustomer.previousBalance)}
                        </div>
                      </div>
                    )}

                    {paginatedCustomerHistory.length === 0 ? (
                      <div className="p-10 text-center text-slate-400">
                        <Users className="w-10 h-10 mx-auto text-slate-300 mb-2" />
                        <p className="font-bold text-slate-600 text-xs">
                          No ledger entries recorded yet
                        </p>
                      </div>
                    ) : (
                      paginatedCustomerHistory.map((row) => (
                        <div
                          key={row.entry.id}
                          data-testid={`history-row-${row.entry.id}`}
                          className="p-3.5 space-y-2"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="font-bold text-sm text-slate-900">
                                {row.entry.details}
                              </div>
                              <div className="text-[11px] text-slate-500 font-mono flex flex-wrap items-center gap-x-2">
                                <span>{row.formattedDate}</span>
                                <span>· {row.displayTime}</span>
                                <span className="font-sans text-slate-600">· {row.storekeeper}</span>
                              </div>
                              {row.entry.paymentMethod && (
                                <div className="text-[11px] text-slate-500 mt-0.5">
                                  Method: {row.entry.paymentMethod}
                                </div>
                              )}
                            </div>
                            <div className="text-right shrink-0">
                              {row.credit > 0 ? (
                                <div className="font-mono font-black text-sm text-red-700 tabular-nums">
                                  + {formatRs(row.credit)}
                                </div>
                              ) : (
                                <div className="font-mono font-black text-sm text-emerald-700 tabular-nums">
                                  − {formatRs(row.debit)}
                                </div>
                              )}
                              <div className="text-[11px] font-mono text-slate-700 font-bold tabular-nums">
                                Bal: {formatRs(row.runningBalance)}
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center justify-end gap-2 pt-1">
                            <button
                              type="button"
                              data-testid={`edit-ledger-${row.entry.id}`}
                              onClick={() => openEditEntryModal(row.entry)}
                              className="px-3 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-bold cursor-pointer"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              data-testid={`delete-ledger-${row.entry.id}`}
                              onClick={() => setEntryToDeleteId(row.entry.id)}
                              className="px-3 py-1 bg-red-50 hover:bg-red-100 text-red-700 rounded-lg text-xs font-bold cursor-pointer"
                            >
                              Delete
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>

                  {/* Desktop Table */}
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead className="bg-slate-100 text-slate-700 font-bold text-[11px] uppercase tracking-wider">
                        <tr>
                          <th className="py-2.5 px-3">Date & Time</th>
                          <th className="py-2.5 px-3">Description</th>
                          <th className="py-2.5 px-3">Payment Method</th>
                          <th className="py-2.5 px-3 text-right text-red-800">Credit (+)</th>
                          <th className="py-2.5 px-3 text-right text-emerald-800">
                            Received (−)
                          </th>
                          <th className="py-2.5 px-3 text-right font-black">Remaining Balance</th>
                          <th className="py-2.5 px-3 text-center">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {(activeCustomer.previousBalance || 0) !== 0 && (
                          <tr className="bg-slate-50/70">
                            <td className="py-2.5 px-3 font-mono text-[11px] text-slate-400">-</td>
                            <td className="py-2.5 px-3 font-bold text-slate-700">
                              Opening / Previous Balance
                            </td>
                            <td className="py-2.5 px-3 text-slate-400">-</td>
                            <td className="py-2.5 px-3 text-right font-mono font-bold text-red-700">
                              {formatRs(activeCustomer.previousBalance)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono text-slate-400">-</td>
                            <td className="py-2.5 px-3 text-right font-mono font-black text-slate-900">
                              {formatRs(activeCustomer.previousBalance)}
                            </td>
                            <td className="py-2.5 px-3 text-center text-slate-400">-</td>
                          </tr>
                        )}

                        {paginatedCustomerHistory.length === 0 ? (
                          <tr>
                            <td colSpan={7} className="py-12 text-center text-slate-400">
                              <Users className="w-10 h-10 mx-auto text-slate-300 mb-2" />
                              <p className="font-bold text-slate-600">
                                No ledger entries recorded yet
                              </p>
                              <p className="text-[11px] text-slate-400 mt-0.5">
                                Credit bills, Credit entries, and Received payments for this customer appear here automatically.
                              </p>
                            </td>
                          </tr>
                        ) : (
                          paginatedCustomerHistory.map((row) => (
                            <tr
                              key={row.entry.id}
                              data-testid={`history-row-${row.entry.id}`}
                              className="hover:bg-slate-50 transition-colors"
                            >
                              <td className="py-2.5 px-3 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                                <div>{row.formattedDate}</div>
                                <div className="text-[10px] text-slate-400">{row.displayTime}</div>
                              </td>
                              <td className="py-2.5 px-3">
                                <div className="font-medium text-slate-900">
                                  {row.entry.details}
                                </div>
                                <div className="text-[10px] text-slate-400">
                                  By {row.storekeeper}
                                  {row.entry.invoiceNumber ? ` · #${row.entry.invoiceNumber}` : ''}
                                </div>
                              </td>
                              <td className="py-2.5 px-3 text-slate-600 uppercase text-[10px] font-semibold">
                                {row.entry.paymentMethod ||
                                  (row.credit > 0 ? 'Credit / Udhaar' : 'Cash')}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono font-bold text-red-700 tabular-nums">
                                {row.credit > 0 ? formatRs(row.credit) : '-'}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono font-bold text-emerald-700 tabular-nums">
                                {row.debit > 0 ? formatRs(row.debit) : '-'}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono font-black text-slate-900 tabular-nums">
                                {formatRs(row.runningBalance)}
                              </td>
                              <td className="py-2.5 px-3 text-center">
                                {entryToDeleteId === row.entry.id ? (
                                  <div className="flex items-center justify-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        onDeleteLedgerEntry(row.entry.id);
                                        setEntryToDeleteId(null);
                                        showToast('Transaction deleted');
                                      }}
                                      className="px-2 py-0.5 bg-red-600 text-white rounded text-[10px] font-bold cursor-pointer"
                                    >
                                      Delete
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setEntryToDeleteId(null)}
                                      className="px-2 py-0.5 bg-slate-200 text-slate-700 rounded text-[10px] font-bold cursor-pointer"
                                    >
                                      Cancel
                                    </button>
                                  </div>
                                ) : (
                                  <div className="inline-flex items-center gap-1">
                                    <button
                                      type="button"
                                      data-testid={`edit-ledger-${row.entry.id}`}
                                      onClick={() => openEditEntryModal(row.entry)}
                                      className="p-1 text-slate-500 hover:text-emerald-700 rounded transition-colors cursor-pointer"
                                      title="Edit Entry"
                                    >
                                      <Edit2 className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      data-testid={`delete-ledger-${row.entry.id}`}
                                      onClick={() => setEntryToDeleteId(row.entry.id)}
                                      className="p-1 text-slate-400 hover:text-red-600 rounded transition-colors cursor-pointer"
                                      title="Delete Entry"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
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

                  {ledgerTotalPages > 1 && (
                    <div className="p-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-xs text-slate-600">
                      <span className="font-semibold">
                        Page {safeLedgerPage} of {ledgerTotalPages} (
                        {activeCustomerChronological.length.toLocaleString('en-PK')} entries)
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={safeLedgerPage <= 1}
                          onClick={() => setLedgerPage((p) => Math.max(1, p - 1))}
                          className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 cursor-pointer flex items-center gap-1 font-bold"
                        >
                          <ChevronLeft className="w-3.5 h-3.5" />
                          <span>Prev</span>
                        </button>
                        <button
                          type="button"
                          disabled={safeLedgerPage >= ledgerTotalPages}
                          onClick={() => setLedgerPage((p) => Math.min(ledgerTotalPages, p + 1))}
                          className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 cursor-pointer flex items-center gap-1 font-bold"
                        >
                          <span>Next</span>
                          <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              /* =========================================================== */
              /* CUSTOMER MASTER DIRECTORY TABLE & ORIGINAL SEARCH           */
              /* =========================================================== */
              <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
                <div className="p-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                  <div className="relative flex-1 min-w-[220px] max-w-md">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
                    <input
                      type="text"
                      data-testid="udhaar-customer-search-input"
                      placeholder="Search customer name, phone, ID, address..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className="w-full pl-9 pr-8 py-1.5 bg-white border border-slate-200 rounded-xl text-xs outline-none focus:border-emerald-600"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        aria-label="Clear customer search"
                        className="p-1 text-slate-400 hover:text-slate-600 absolute right-2 top-1.5 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setOnlyWithUdhaar((prev) => !prev)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                        onlyWithUdhaar
                          ? 'bg-emerald-700 text-white border-emerald-700'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {onlyWithUdhaar ? 'Udhaar Due Only' : 'All Customers'}
                    </button>

                    <select
                      aria-label="Sort customers"
                      value={sortBy}
                      onChange={(e) => setSortBy(e.target.value as 'balance' | 'name' | 'recent')}
                      className="bg-white border border-slate-200 rounded-xl px-2.5 py-1.5 text-xs font-semibold text-slate-700 cursor-pointer outline-none"
                    >
                      <option value="balance">Highest Udhaar</option>
                      <option value="name">Name (A-Z)</option>
                      <option value="recent">Recent Activity</option>
                    </select>

                    <select
                      value={custPageSize}
                      onChange={(e) => setCustPageSize(Number(e.target.value) || 25)}
                      className="bg-white border border-slate-200 rounded-xl px-2.5 py-1.5 text-xs font-semibold text-slate-700 cursor-pointer outline-none"
                    >
                      <option value={25}>25 / page</option>
                      <option value={50}>50 / page</option>
                      <option value={100}>100 / page</option>
                    </select>

                    <span className="text-xs font-bold text-slate-500">
                      Showing {effectiveTotalCustomersCount.toLocaleString('en-PK')} customers
                    </span>
                  </div>
                </div>

                {/* Mobile Cards List */}
                <div
                  className="md:hidden divide-y divide-slate-100"
                  data-testid="udhaar-customers-mobile-list"
                >
                  {displayedCustomers.length === 0 ? (
                    <div className="p-10 text-center text-slate-400">
                      <Users className="w-10 h-10 mx-auto text-slate-300 mb-2" />
                      <p className="font-bold text-slate-700 text-xs">
                        No matching customers found
                      </p>
                    </div>
                  ) : (
                    displayedCustomers.map((c) => {
                      const isDupName = duplicateNameSet.has(c.name.trim().toLowerCase());
                      return (
                        <div
                          key={c.id}
                          data-testid={`customer-row-${c.id}`}
                          className="p-3.5 space-y-2.5"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => setSelectedCustomerId(c.id)}
                              className="text-left min-w-0 flex-1 cursor-pointer"
                            >
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-bold text-sm text-slate-900">{c.name}</span>
                                <span className="font-mono text-[10px] font-bold text-slate-600 bg-slate-100 border border-slate-200 px-1.5 py-0.5 rounded">
                                  {c.displayId}
                                </span>
                                {isDupName && (
                                  <span className="text-[10px] font-bold text-amber-800 bg-amber-100 px-1.5 py-0.5 rounded">
                                    Verify ID
                                  </span>
                                )}
                              </div>
                              <div className="text-xs text-slate-500 font-mono mt-0.5">
                                {c.phone || 'No mobile'} {c.address ? `· ${c.address}` : ''}
                              </div>
                            </button>

                            <div className="text-right shrink-0">
                              <span className="block text-[10px] text-slate-400 uppercase font-bold">
                                Remaining
                              </span>
                              <span
                                className={`font-mono font-black text-sm tabular-nums ${
                                  c.remainingBalance > 0 ? 'text-red-700' : 'text-emerald-700'
                                }`}
                              >
                                {formatRs(c.remainingBalance)}
                              </span>
                            </div>
                          </div>

                          <div className="grid grid-cols-2 gap-2 text-[11px] bg-slate-50 rounded-lg p-2 border border-slate-100">
                            <div>
                              <span className="text-slate-500">Total Credit: </span>
                              <span className="font-mono font-bold text-slate-800 tabular-nums">
                                {formatRs(c.totalCredit)}
                              </span>
                            </div>
                            <div className="text-right">
                              <span className="text-slate-500">Received: </span>
                              <span className="font-mono font-bold text-emerald-700 tabular-nums">
                                {formatRs(c.totalReceived)}
                              </span>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setSelectedCustomerId(c.id)}
                              className="flex-1 py-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 font-bold rounded-lg text-xs cursor-pointer"
                            >
                              View Ledger
                            </button>
                            <button
                              type="button"
                              onClick={() => openNewEntryModal('debit', c.id)}
                              className="flex-1 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg text-xs cursor-pointer"
                            >
                              Receive
                            </button>
                            <button
                              type="button"
                              onClick={() => openNewEntryModal('credit', c.id)}
                              className="px-2.5 py-2 bg-amber-500 hover:bg-amber-600 text-white font-bold rounded-lg text-xs cursor-pointer"
                            >
                              + Credit
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditCustomerModal(c)}
                              aria-label="Edit customer"
                              className="p-2 bg-slate-100 border border-slate-200 text-slate-600 rounded-lg cursor-pointer"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Desktop Table */}
                <div className="hidden md:block overflow-x-auto" data-testid="udhaar-customers-table">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-[#f8fafc] text-slate-700 font-bold border-b border-slate-200 text-[11px] uppercase tracking-wider">
                      <tr>
                        <th className="py-3 px-3.5">Customer Name</th>
                        <th className="py-3 px-3">Mobile / Address</th>
                        <th className="py-3 px-3 text-right text-amber-800">Total Credit</th>
                        <th className="py-3 px-3 text-right text-emerald-800">Total Received</th>
                        <th className="py-3 px-3.5 text-right font-black text-red-950 bg-red-50/50">
                          Remaining Udhaar
                        </th>
                        <th className="py-3 px-3 text-center">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {displayedCustomers.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="py-14 text-center text-slate-400">
                            <Users className="w-12 h-12 mx-auto text-slate-300 mb-2" />
                            <p className="font-bold text-slate-700">No customers found</p>
                            <p className="text-xs text-slate-400 mt-0.5">
                              Click "+ Add Customer" above to add a customer account.
                            </p>
                          </td>
                        </tr>
                      ) : (
                        displayedCustomers.map((c) => {
                          const isDupName = duplicateNameSet.has(c.name.trim().toLowerCase());
                          return (
                            <tr
                              key={c.id}
                              data-testid={`customer-row-${c.id}`}
                              onClick={() => setSelectedCustomerId(c.id)}
                              className="hover:bg-slate-50 transition-colors cursor-pointer"
                            >
                              <td className="py-3 px-3.5">
                                <div className="flex items-center gap-2.5">
                                  <div className="w-8 h-8 rounded-lg bg-emerald-100 text-emerald-800 font-black flex items-center justify-center text-xs overflow-hidden shrink-0">
                                    {c.photoUrl ? (
                                      <img
                                        src={c.photoUrl}
                                        alt={c.name}
                                        className="w-full h-full object-cover"
                                      />
                                    ) : (
                                      c.name.charAt(0).toUpperCase()
                                    )}
                                  </div>
                                  <div>
                                    <div className="font-bold text-slate-900 flex items-center gap-1.5">
                                      <span>{c.name}</span>
                                      {isDupName && (
                                        <span className="text-[10px] font-bold text-amber-800 bg-amber-100 px-1.5 py-0.5 rounded">
                                          Duplicate Name
                                        </span>
                                      )}
                                    </div>
                                    <div className="font-mono text-[10px] text-slate-500">
                                      ID: {c.displayId}
                                    </div>
                                  </div>
                                </div>
                              </td>
                              <td className="py-3 px-3 text-slate-600">
                                <div className="font-mono text-[11px]">{c.phone || '-'}</div>
                                {c.address && (
                                  <div className="text-[11px] text-slate-400 truncate max-w-[200px]">
                                    {c.address}
                                  </div>
                                )}
                              </td>
                              <td className="py-3 px-3 text-right font-mono font-semibold text-amber-800 tabular-nums">
                                {formatRs(c.totalCredit)}
                              </td>
                              <td className="py-3 px-3 text-right font-mono font-semibold text-emerald-700 tabular-nums">
                                {formatRs(c.totalReceived)}
                              </td>
                              <td
                                className={`py-3 px-3.5 text-right font-mono font-black text-sm tabular-nums bg-red-50/40 ${
                                  c.remainingBalance > 0 ? 'text-red-700' : 'text-emerald-700'
                                }`}
                              >
                                {formatRs(c.remainingBalance)}
                              </td>
                              <td className="py-3 px-3 text-center">
                                <div className="flex items-center justify-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      openNewEntryModal('debit', c.id);
                                    }}
                                    className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold cursor-pointer"
                                  >
                                    Receive
                                  </button>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      openNewEntryModal('credit', c.id);
                                    }}
                                    className="px-2.5 py-1 bg-amber-500 hover:bg-amber-600 text-white rounded-lg text-xs font-bold cursor-pointer"
                                  >
                                    + Credit
                                  </button>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setSelectedCustomerId(c.id);
                                    }}
                                    className="px-2.5 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-lg text-xs font-bold cursor-pointer"
                                  >
                                    View Ledger
                                  </button>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handlePrintCustomerBill(c);
                                    }}
                                    disabled={isPrinting}
                                    className="p-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-bold cursor-pointer"
                                    title="Print Customer Ledger"
                                  >
                                    <Printer className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      openEditCustomerModal(c);
                                    }}
                                    className="p-1.5 text-slate-500 hover:text-emerald-700 hover:bg-slate-100 rounded-lg cursor-pointer"
                                    title="Edit Customer"
                                  >
                                    <Edit2 className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setCustomerToDelete(c);
                                    }}
                                    className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg cursor-pointer"
                                    title="Delete Customer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>

                {/* Pagination */}
                {effectiveTotalCustomersCount > 0 && (
                  <div className="p-3 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                    <span className="font-semibold">
                      Showing{' '}
                      {((safeCustPage - 1) * custPageSize + 1).toLocaleString('en-PK')}–
                      {Math.min(
                        safeCustPage * custPageSize,
                        effectiveTotalCustomersCount
                      ).toLocaleString('en-PK')}{' '}
                      of {effectiveTotalCustomersCount.toLocaleString('en-PK')} customers
                    </span>
                    {totalCustPages > 1 && (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={safeCustPage <= 1}
                          onClick={() => setCustPage((p) => Math.max(1, p - 1))}
                          className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                        >
                          <ChevronLeft className="w-3.5 h-3.5" />
                        </button>
                        {visibleCustPages.map((p, idx) =>
                          p === 'ellipsis' ? (
                            <span key={`el-${idx}`} className="px-1.5 text-slate-400">
                              …
                            </span>
                          ) : (
                            <button
                              key={p}
                              type="button"
                              onClick={() => setCustPage(p)}
                              className={`px-2.5 py-1 rounded-lg text-xs font-bold cursor-pointer ${
                                p === safeCustPage
                                  ? 'bg-emerald-700 text-white'
                                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                              }`}
                            >
                              {p}
                            </button>
                          )
                        )}
                        <button
                          type="button"
                          disabled={safeCustPage >= totalCustPages}
                          onClick={() => setCustPage((p) => Math.min(totalCustPages, p + 1))}
                          className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                        >
                          <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {/* MODAL: ADD / EDIT CUSTOMER (ORIGINAL LIGHT MODAL) */}
        {isCustomerModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
            <div className="bg-white rounded-3xl w-full max-w-md p-5 shadow-2xl border border-slate-100 space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <div className="flex items-center gap-2">
                  <Users className="w-5 h-5 text-emerald-600" />
                  <div>
                    <h3 className="font-bold text-slate-800 text-sm">
                      {editingCustomer
                        ? 'گاہک کی تفصیل ترمیم (Edit Customer)'
                        : 'نیا گاہک شامل کریں (Add Customer)'}
                    </h3>
                    <p className="text-[11px] text-slate-400 font-mono">
                      ID: {editingCustomer ? getCustomerDisplayId(editingCustomer) : nextAutoCustomerCode}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsCustomerModalOpen(false)}
                  className="text-slate-400 hover:text-slate-600 p-1 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleSaveCustomerSubmit} className="space-y-3">
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">
                    Customer Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={custName}
                    onChange={(e) => setCustName(e.target.value)}
                    placeholder="Customer Name"
                    className="w-full text-xs font-semibold px-3 py-2 rounded-xl border border-slate-200 outline-none focus:border-emerald-600"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-600 mb-1">
                      Mobile Number
                    </label>
                    <input
                      type="tel"
                      value={custPhone}
                      onChange={(e) => setCustPhone(e.target.value)}
                      placeholder="03XX-XXXXXXX"
                      className="w-full text-xs font-mono font-semibold px-3 py-2 rounded-xl border border-slate-200 outline-none focus:border-emerald-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-600 mb-1">
                      Opening Balance (Rs.)
                    </label>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      value={custPrevBalance}
                      onChange={(e) => setCustPrevBalance(e.target.value)}
                      placeholder="0"
                      className="w-full text-xs font-mono font-semibold px-3 py-2 rounded-xl border border-slate-200 text-right outline-none focus:border-emerald-600"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">
                    Address (Optional)
                  </label>
                  <input
                    type="text"
                    value={custAddress}
                    onChange={(e) => setCustAddress(e.target.value)}
                    placeholder="Mohalla / Village / Shop"
                    className="w-full text-xs font-semibold px-3 py-2 rounded-xl border border-slate-200 outline-none focus:border-emerald-600"
                  />
                </div>
                <div>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handlePhotoUpload}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="px-3 py-2 bg-slate-50 border border-slate-200 hover:bg-slate-100 rounded-xl text-xs font-bold text-slate-700 flex items-center gap-1.5 cursor-pointer"
                  >
                    <Camera className="w-3.5 h-3.5 text-emerald-600" />
                    <span>{custPhotoUrl ? 'Change Photo' : 'Upload Photo (Optional)'}</span>
                  </button>
                </div>

                <div className="pt-2 flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setIsCustomerModalOpen(false)}
                    className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-5 py-2 text-xs font-bold bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl shadow-sm cursor-pointer"
                  >
                    {editingCustomer ? 'Save Changes' : 'Save Customer'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* MODAL: ADD / EDIT CREDIT OR RECEIVED PAYMENT (ORIGINAL LIGHT MODAL) */}
        {isEntryModalOpen && entryModalCustomer && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
            <div className="bg-white rounded-3xl w-full max-w-md p-5 shadow-2xl border border-slate-100 space-y-3">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <div className="flex items-center gap-2">
                  <Banknote
                    className={`w-5 h-5 ${
                      entryType === 'debit' ? 'text-emerald-600' : 'text-amber-600'
                    }`}
                  />
                  <h3 className="font-bold text-slate-800 text-sm">
                    {editingEntry
                      ? 'Edit Transaction (ترمیم اندراج)'
                      : entryType === 'debit'
                      ? 'رقم وصولی (Receive Payment)'
                      : 'نیا ادھار (Add Credit / Udhaar)'}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setIsEntryModalOpen(false)}
                  className="text-slate-400 hover:text-slate-600 p-1 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="bg-slate-50 p-2.5 rounded-xl text-xs flex items-center justify-between">
                <div>
                  <span className="text-slate-500">Customer: </span>
                  <strong className="text-slate-900">{entryModalCustomer.name}</strong>
                  <span className="text-[10px] font-mono text-slate-500 ml-1.5">
                    ({entryModalCustomer.displayId})
                  </span>
                </div>
                <div className="text-red-700 font-bold tabular-nums">
                  Due: {formatRs(entryModalCustomer.remainingBalance)}
                </div>
              </div>

              <form onSubmit={handleSaveEntrySubmit} className="space-y-3">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-bold text-slate-600">Amount (Rs.) *</label>
                    {entryType === 'debit' &&
                      !editingEntry &&
                      entryModalCustomer.remainingBalance > 0 && (
                        <button
                          type="button"
                          data-testid="entry-modal-full-pay-btn"
                          onClick={() => setEntryAmount(String(entryModalCustomer.remainingBalance))}
                          className="text-[11px] font-bold text-emerald-700 hover:underline cursor-pointer"
                        >
                          Full Pay ({formatRs(entryModalCustomer.remainingBalance)})
                        </button>
                      )}
                  </div>
                  <input
                    type="number"
                    step="any"
                    min="0.01"
                    required
                    data-testid="entry-modal-amount-input"
                    value={entryAmount}
                    onChange={(e) => setEntryAmount(e.target.value)}
                    placeholder="0.00"
                    className="w-full text-sm font-bold px-3 py-2 rounded-xl border border-slate-200 outline-none focus:border-emerald-600 font-mono tabular-nums"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-600 mb-1">Date *</label>
                    <AppDatePicker
                      value={entryDate}
                      onChange={setEntryDate}
                      theme="light"
                      className="w-full"
                      ariaLabel="Entry Date"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-600 mb-1">Time *</label>
                    <input
                      type="time"
                      data-testid="entry-modal-time-input"
                      value={entryTime}
                      onChange={(e) => setEntryTime(e.target.value)}
                      className="w-full text-xs font-mono font-semibold px-3 py-2 rounded-xl border border-slate-200 outline-none focus:border-emerald-600"
                    />
                  </div>
                </div>

                {entryType === 'debit' && (
                  <div>
                    <label className="block text-xs font-bold text-slate-600 mb-1">
                      Receiving Account
                    </label>
                    <select
                      value={entryPaymentMethod}
                      onChange={(e) => setEntryPaymentMethod(e.target.value)}
                      className="w-full text-xs font-semibold px-3 py-2 rounded-xl border border-slate-200 outline-none bg-white"
                    >
                      <option value="Cash">Cash (کیش وصولی → Credit Recovery)</option>
                      <option value={bankName}>{bankName} (Bank Account Ledger)</option>
                      <option value={walletName}>{walletName} (Mobile Wallet Ledger)</option>
                    </select>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">
                    Description / Note *
                  </label>
                  <input
                    type="text"
                    required
                    data-testid="entry-modal-details-input"
                    value={entryDetails}
                    onChange={(e) => setEntryDetails(e.target.value)}
                    placeholder="e.g. Received cash at counter"
                    className="w-full text-xs font-semibold px-3 py-2 rounded-xl border border-slate-200 outline-none focus:border-emerald-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">
                    Storekeeper / Recorded By *
                  </label>
                  <input
                    type="text"
                    required
                    data-testid="entry-modal-storekeeper-input"
                    value={entryStorekeeper}
                    onChange={(e) => setEntryStorekeeper(e.target.value)}
                    placeholder="Storekeeper Name"
                    className="w-full text-xs font-semibold px-3 py-2 rounded-xl border border-slate-200 outline-none focus:border-emerald-600"
                  />
                </div>

                <div className="pt-2 flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setIsEntryModalOpen(false)}
                    className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    data-testid="entry-modal-save-btn"
                    className={`px-5 py-2 text-xs font-bold text-white rounded-xl shadow-sm cursor-pointer ${
                      entryType === 'debit'
                        ? 'bg-emerald-600 hover:bg-emerald-700'
                        : 'bg-amber-500 hover:bg-amber-600'
                    }`}
                  >
                    {editingEntry ? 'Save Changes' : 'Confirm & Save'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* MODAL: INDIVIDUAL CUSTOMER DETAIL UDHAR BILL PREVIEW */}
        {isCustomerBillModalOpen &&
          (customerToPreview || activeCustomer) &&
          (() => {
            const custBase = (customerToPreview || activeCustomer)!;
            const cust = customersWithStats.find((c) => c.id === custBase.id) || {
              ...custBase,
              displayId: getCustomerDisplayId(custBase),
              totalCredit: 0,
              totalDebit: 0,
              totalReceived: 0,
              currentBalance: Number(custBase.previousBalance) || 0,
              remainingBalance: Number(custBase.previousBalance) || 0,
              entriesCount: 0,
              lastDate: '',
            };
            const computed = computeCustomerChronologicalHistory(custBase, cleanLedgers);

            return (
              <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-2 sm:p-4 backdrop-blur-xs overflow-y-auto">
                <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden">
                  <div className="p-4 bg-slate-900 text-white flex items-center justify-between shrink-0">
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center font-bold">
                        <Printer className="w-5 h-5" />
                      </div>
                      <div>
                        <h3 className="font-bold text-sm sm:text-base">
                          Customer Udhaar Statement ({cust.displayId})
                        </h3>
                        <p className="text-[11px] text-slate-300">{cust.name}</p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handlePrintCustomerBill(cust)}
                        className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs flex items-center gap-1.5 cursor-pointer"
                      >
                        <Printer className="w-4 h-4" />
                        <span>Print Bill</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setIsCustomerBillModalOpen(false);
                          setCustomerToPreview(null);
                        }}
                        className="p-2 text-slate-400 hover:text-white rounded-lg cursor-pointer"
                      >
                        <X className="w-5 h-5" />
                      </button>
                    </div>
                  </div>

                  <div className="flex-1 overflow-auto p-4 sm:p-6 bg-slate-100">
                    <div className="bg-white p-5 rounded-xl border border-slate-300 text-slate-900 text-xs">
                      <div className="flex justify-between items-start border-b-2 border-emerald-600 pb-3 mb-3">
                        <div>
                          <h1 className="text-xl font-black text-slate-900">
                            {branding?.storeName || 'WAQAS MART'}
                          </h1>
                          <p className="text-xs font-bold text-slate-600">
                            Customer Udhaar Statement · {cust.name} ({cust.displayId})
                          </p>
                        </div>
                        <div className="text-right text-[11px] text-slate-600">
                          <div>Phone: {cust.phone || 'N/A'}</div>
                          <div>Address: {cust.address || 'N/A'}</div>
                        </div>
                      </div>

                      <table className="w-full border-collapse border border-slate-300 text-[11px]">
                        <thead>
                          <tr className="bg-slate-800 text-white font-bold">
                            <th className="border border-slate-400 p-1.5">#</th>
                            <th className="border border-slate-400 p-1.5">Date & Time</th>
                            <th className="border border-slate-400 p-1.5 text-left">Description</th>
                            <th className="border border-slate-400 p-1.5">Storekeeper</th>
                            <th className="border border-slate-400 p-1.5 text-right">Credit</th>
                            <th className="border border-slate-400 p-1.5 text-right">Received</th>
                            <th className="border border-slate-400 p-1.5 text-right">Remaining</th>
                          </tr>
                        </thead>
                        <tbody>
                          {computed.map((r, idx) => (
                            <tr key={r.entry.id}>
                              <td className="border border-slate-300 p-1.5 text-center">
                                {idx + 1}
                              </td>
                              <td className="border border-slate-300 p-1.5 font-mono">
                                {r.formattedDate} {r.displayTime}
                              </td>
                              <td className="border border-slate-300 p-1.5">{r.entry.details}</td>
                              <td className="border border-slate-300 p-1.5">{r.storekeeper}</td>
                              <td className="border border-slate-300 p-1.5 text-right font-mono">
                                {r.credit > 0 ? formatRs(r.credit) : '-'}
                              </td>
                              <td className="border border-slate-300 p-1.5 text-right font-mono text-emerald-700">
                                {r.debit > 0 ? formatRs(r.debit) : '-'}
                              </td>
                              <td className="border border-slate-300 p-1.5 text-right font-mono font-bold">
                                {formatRs(r.runningBalance)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              </div>
            );
          })()}

        {/* MODAL: ALL CUSTOMERS MASTER UDHAR PREVIEW */}
        {isAllUdharModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-2 sm:p-4 backdrop-blur-xs overflow-y-auto">
            <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden">
              <div className="p-4 bg-slate-900 text-white flex items-center justify-between shrink-0">
                <div>
                  <h3 className="font-bold text-sm sm:text-base">
                    All Customers Master Udhaar Report
                  </h3>
                  <p className="text-[11px] text-slate-300">
                    {grandSummary.totalCustomers} Customers · Remaining:{' '}
                    {formatRs(grandSummary.totalOutstanding)}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handlePrintAllCustomersUdhar}
                    className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs flex items-center gap-1.5 cursor-pointer"
                  >
                    <Printer className="w-4 h-4" />
                    <span>Print Grand Bill</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsAllUdharModalOpen(false)}
                    className="p-2 text-slate-400 hover:text-white rounded-lg cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-auto p-4 sm:p-6 bg-slate-100">
                <table className="w-full bg-white border-collapse border border-slate-300 text-xs text-slate-900">
                  <thead>
                    <tr className="bg-slate-800 text-white font-bold">
                      <th className="border border-slate-400 p-2">ID</th>
                      <th className="border border-slate-400 p-2 text-left">Customer</th>
                      <th className="border border-slate-400 p-2">Mobile</th>
                      <th className="border border-slate-400 p-2 text-right">Total Credit</th>
                      <th className="border border-slate-400 p-2 text-right">Received</th>
                      <th className="border border-slate-400 p-2 text-right">Remaining</th>
                    </tr>
                  </thead>
                  <tbody>
                    {customersWithStats.map((c) => (
                      <tr key={c.id}>
                        <td className="border border-slate-300 p-2 font-mono text-center">
                          {c.displayId}
                        </td>
                        <td className="border border-slate-300 p-2 font-bold">{c.name}</td>
                        <td className="border border-slate-300 p-2 font-mono text-center">
                          {c.phone || '-'}
                        </td>
                        <td className="border border-slate-300 p-2 text-right font-mono">
                          {formatRs(c.totalCredit)}
                        </td>
                        <td className="border border-slate-300 p-2 text-right font-mono text-emerald-700">
                          {formatRs(c.totalReceived)}
                        </td>
                        <td className="border border-slate-300 p-2 text-right font-mono font-bold text-red-700">
                          {formatRs(c.remainingBalance)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* MODAL: DELETE CUSTOMER CONFIRM */}
        {customerToDelete && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
            <div className="bg-white rounded-3xl w-full max-w-sm p-5 shadow-2xl border border-slate-100 space-y-4">
              <h4 className="font-bold text-slate-900 text-sm">
                Delete Customer "{customerToDelete.name}" ({getCustomerDisplayId(customerToDelete)})?
              </h4>
              <p className="text-xs text-slate-500">
                This permanently removes this customer and all transactions linked to this account.
              </p>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCustomerToDelete(null)}
                  className="px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onDeleteCustomer(customerToDelete.id);
                    if (selectedCustomerId === customerToDelete.id) setSelectedCustomerId(null);
                    if (selectedCreditCustomerId === customerToDelete.id)
                      setSelectedCreditCustomerId(null);
                    setCustomerToDelete(null);
                    showToast('Customer deleted');
                  }}
                  className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold cursor-pointer"
                >
                  Confirm Delete
                </button>
              </div>
            </div>
          </div>
        )}

        {/* MODAL: DELETE LEDGER ENTRY CONFIRM */}
        {entryToDeleteId && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
            <div className="bg-white rounded-3xl w-full max-w-sm p-5 shadow-2xl border border-slate-100 space-y-4">
              <h4 className="font-bold text-slate-900 text-sm">Delete This Transaction?</h4>
              <p className="text-xs text-slate-500">
                Deleting this entry removes it from Customer Udhaar, Details Daily Hisab, and Daily Hisab automatically.
              </p>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEntryToDeleteId(null)}
                  className="px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  data-testid="confirm-delete-ledger-btn"
                  onClick={() => {
                    onDeleteLedgerEntry(entryToDeleteId);
                    setEntryToDeleteId(null);
                    showToast('Transaction deleted and synced');
                  }}
                  className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold cursor-pointer"
                >
                  Confirm Delete
                </button>
              </div>
            </div>
          </div>
        )}

        {/* MODAL: DELETE ALL CUSTOMERS */}
        {isDeleteAllModalOpen && onDeleteAllCustomers && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
            <div className="bg-white rounded-3xl w-full max-w-md p-5 shadow-2xl border border-red-200 space-y-4">
              <h4 className="font-bold text-red-700 text-base">Delete All Customers?</h4>
              <p className="text-xs text-slate-600">
                Type <strong>DELETE</strong> to permanently clear all customer accounts and ledger records.
              </p>
              <input
                type="text"
                value={deleteAllConfirmInput}
                onChange={(e) => setDeleteAllConfirmInput(e.target.value)}
                placeholder="Type DELETE"
                className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-sm font-mono text-slate-900"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsDeleteAllModalOpen(false)}
                  className="px-3.5 py-2 border border-slate-200 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={deleteAllConfirmInput !== 'DELETE'}
                  onClick={() => {
                    onDeleteAllCustomers();
                    setIsDeleteAllModalOpen(false);
                    setSelectedCustomerId(null);
                    setSelectedCreditCustomerId(null);
                  }}
                  className="px-4 py-2 bg-red-600 hover:bg-red-700 disabled:opacity-40 text-white rounded-xl text-xs font-bold cursor-pointer"
                >
                  Delete Everything
                </button>
              </div>
            </div>
          </div>
        )}

        {formError && (
          <div className="fixed bottom-4 right-4 z-[60] bg-red-600 text-white px-4 py-2.5 rounded-xl shadow-lg text-xs font-bold flex items-center gap-2 max-w-md">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{formError}</span>
            <button
              type="button"
              onClick={() => setFormError(null)}
              className="font-black cursor-pointer ml-1"
            >
              ×
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

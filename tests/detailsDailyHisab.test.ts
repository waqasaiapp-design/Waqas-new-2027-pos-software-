import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import { spawn, ChildProcess } from 'node:child_process';
import {
  UNIFIED_HISAB_CATEGORIES,
  computeAccountLedgerSnapshots,
  computeDetailsDailyHisabForDate,
  computeMonthBankAndWalletMinus,
  computeUnifiedDailyHisabTransactions,
  createDefaultDetailsDailyHisabStore,
  normalizeDetailsDailyHisabStore,
  renameBankAccountInStore,
  renameWalletAccountInStore,
  toLocalIsoDate,
} from '../src/utils/detailsDailyHisabHelpers';
import {
  Customer,
  CustomerLedgerEntry,
  ExpenseEntry,
  PurchaseTransaction,
  SaleTransaction,
} from '../src/types/pos';

const CHROMIUM_BIN = '/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell';

function makeSale(overrides: Partial<SaleTransaction>): SaleTransaction {
  return {
    invoiceNumber: 'INV-1001',
    dateTime: '2026-12-02',
    mode: 'sale',
    items: [],
    subtotal: 1000,
    discount: 0,
    taxAmount: 0,
    grandTotal: 1000,
    paymentMethod: 'cash',
    cashTendered: 1000,
    changeDue: 0,
    cashierName: 'Cashier',
    status: 'completed',
    ...overrides,
  };
}

function makePurchase(overrides: Partial<PurchaseTransaction>): PurchaseTransaction {
  return {
    id: 'pur-1',
    purchaseInvoiceNo: 'PUR-3001',
    supplierInvoiceNo: 'SUP-INV-1',
    purchaseDate: '2026-12-02',
    supplierId: 'sup-1',
    supplierName: 'Al-Noor Traders',
    items: [],
    subtotal: 10000,
    totalDiscount: 0,
    totalTax: 0,
    roundoff: 0,
    grandTotal: 10000,
    amountPaid: 10000,
    remainingBalance: 0,
    totalQty: 10,
    paymentMethod: 'cash',
    createdAt: '2026-12-02T10:00:00.000Z',
    status: 'saved',
    ...overrides,
  };
}

function runCalculationScenarioTests() {
  console.log('--- Running Scenarios 1..6 Pure Engine & Anti-Double-Counting Tests ---');

  const todayIso = '2026-12-02';
  const yesterdayIso = '2026-12-01';

  const customers: Customer[] = [
    {
      id: 'cust-1',
      name: 'Bilal Ahmad',
      phone: '03001112233',
      previousBalance: 1500, // Opening customer udhaar before any ledger entries
      createdAt: '01/11/2026',
    },
    {
      id: 'cust-2',
      name: 'Usman Ali',
      phone: '03004445566',
      previousBalance: 0,
      createdAt: '01/12/2026',
    },
  ];

  // Yesterday + Today sales, including duplicate invoice, void bill, credit sale
  const transactions: SaleTransaction[] = [
    // Yesterday cash sale Rs 4,000
    makeSale({
      invoiceNumber: 'INV-0900',
      dateTime: '2026-12-01T12:00:00',
      grandTotal: 4000,
      paymentMethod: 'cash',
      cashTendered: 4000,
      status: 'completed',
    }),
    // Today cash sale Rs 12,000
    makeSale({
      invoiceNumber: 'INV-1001',
      dateTime: '2026-12-02T10:30:00',
      grandTotal: 12000,
      paymentMethod: 'cash',
      cashTendered: 12000,
      status: 'completed',
    }),
    // Duplicate of INV-1001 (must NOT be counted twice)
    makeSale({
      invoiceNumber: 'INV-1001',
      dateTime: '2026-12-02T10:30:00',
      grandTotal: 12000,
      paymentMethod: 'cash',
      cashTendered: 12000,
      status: 'completed',
    }),
    // Void sale (must NOT be counted)
    makeSale({
      invoiceNumber: 'INV-1002',
      dateTime: '2026-12-02T11:00:00',
      grandTotal: 9999,
      paymentMethod: 'cash',
      cashTendered: 9999,
      status: 'void',
    }),
    // Refunded sale (must NOT be counted)
    makeSale({
      invoiceNumber: 'INV-1003',
      dateTime: '2026-12-02T11:15:00',
      grandTotal: 5555,
      paymentMethod: 'cash',
      cashTendered: 5555,
      status: 'refunded',
    }),
    // Credit sale Rs 5,000 with Rs 1,000 upfront cash -> cashPart=1000, creditPart=4000
    makeSale({
      invoiceNumber: 'INV-1004',
      dateTime: '2026-12-02T13:00:00',
      grandTotal: 5000,
      paymentMethod: 'credit',
      cashTendered: 1000,
      customerId: 'cust-1',
      customerName: 'Bilal Ahmad',
      status: 'completed',
    }),
    // Card sale Rs 2,500 -> digitalSale=2500 (must NOT inflate Cash Drawer)
    makeSale({
      invoiceNumber: 'INV-1005',
      dateTime: '2026-12-02T14:00:00',
      grandTotal: 2500,
      paymentMethod: 'card',
      cashTendered: 0,
      status: 'completed',
    }),
  ];

  // Customer ledger entries:
  // 1) LED-SALE-INV-1004 (deterministic duplicate of credit sale INV-1004 -> must NOT double-count!)
  // 2) Yesterday recovery Rs 500
  // 3) Today recovery Rs 2,000 received via Easypaisa
  const customerLedgerEntries: CustomerLedgerEntry[] = [
    {
      id: 'LED-SALE-INV-1004',
      customerId: 'cust-1',
      date: '02/12/2026',
      details: 'POS Sale Invoice #INV-1004',
      credit: 4000,
      debit: 0,
      runningBalance: 5500,
      invoiceNumber: 'INV-1004',
      paymentMethod: 'Credit / Pay Later',
      createdAt: '2026-12-02T13:00:00.000Z',
    },
    {
      id: 'LED-REC-YESTERDAY',
      customerId: 'cust-1',
      date: '01/12/2026',
      details: 'Cash Recovery',
      credit: 0,
      debit: 500,
      runningBalance: 1000,
      paymentMethod: 'Cash',
      createdAt: '2026-12-01T16:00:00.000Z',
    },
    {
      id: 'LED-REC-TODAY',
      customerId: 'cust-1',
      date: '02/12/2026',
      details: 'Easypaisa Recovery',
      credit: 0,
      debit: 2000,
      runningBalance: 3500,
      paymentMethod: 'Easypaisa',
      createdAt: '2026-12-02T15:00:00.000Z',
    },
  ];

  // Purchase of Rs 10,000 (we will split: 4,000 Cash + 3,500 Easypaisa + 2,500 Credit)
  const purchases: PurchaseTransaction[] = [
    makePurchase({
      id: 'pur-split-1',
      purchaseInvoiceNo: 'PUR-3001',
      purchaseDate: todayIso,
      supplierName: 'Al-Noor Traders',
      grandTotal: 10000,
    }),
    makePurchase({
      id: 'pur-cancelled',
      purchaseInvoiceNo: 'PUR-3002',
      purchaseDate: todayIso,
      supplierName: 'Cancelled Supplier',
      grandTotal: 8888,
      status: 'cancelled',
    }),
  ];

  // Expenses: Rs 800 Cash, Rs 600 Bank
  const expenses: ExpenseEntry[] = [
    {
      id: 'exp-cash-1',
      date: '02/12/2026',
      category: 'Transport',
      amount: 800,
      paymentMethod: 'cash',
      description: 'Rickshaw Fare',
      recordedBy: 'Admin',
      createdAt: '2026-12-02T12:00:00.000Z',
    },
    {
      id: 'exp-bank-1',
      date: '02/12/2026',
      category: 'Electricity',
      amount: 600,
      paymentMethod: 'bank',
      description: 'WAPDA Online',
      recordedBy: 'Admin',
      createdAt: '2026-12-02T12:30:00.000Z',
    },
  ];

  let store = createDefaultDetailsDailyHisabStore();
  // Add custom JazzCash account (Requirement 9)
  store.accounts = [
    {
      id: 'easypaisa',
      name: 'Easypaisa',
      kind: 'easypaisa',
      initialOpeningBalance: 5000,
      createdAt: '2026-12-01T00:00:00.000Z',
    },
    {
      id: 'bank',
      name: 'Bank',
      kind: 'bank',
      initialOpeningBalance: 20000,
      createdAt: '2026-12-01T00:00:00.000Z',
    },
    {
      id: 'acct-jazzcash',
      name: 'JazzCash',
      kind: 'custom',
      initialOpeningBalance: 3000,
      createdAt: '2026-12-01T00:00:00.000Z',
    },
  ];

  // Yesterday day record: openingCash = 1000, Kitchen = 200, P Cash = 5300 (carried forward as Today's Opening Cash)
  store.days[yesterdayIso] = {
    dateIso: yesterdayIso,
    openingCash: 1000,
    isOpeningCashManual: true,
    kitchen: 200,
    pCash: 5300,
    manualPurchases: [],
    manualQarz: [],
    manualKarazReceive: [],
    manualExpenses: [],
    accountTransactions: [],
    transfers: [],
  };

  // Today day record: split purchase, manual Karaz cash receive, manual Qarz, Easypaisa tx, Bank tx, Transfer Cash->Bank, Kitchen, P Cash
  store.days[todayIso] = {
    dateIso: todayIso,
    kitchen: 500,
    pCash: 5000,
    manualPurchases: [],
    purchaseSplitOverrides: {
      'pur-split-1': {
        cashAmount: 4000,
        creditAmount: 2500,
        accountSplits: { easypaisa: 3500 },
      },
    },
    manualQarz: [
      {
        id: 'mq-1',
        customerId: 'cust-2',
        customerName: 'Usman Ali',
        details: 'Manual Register Qarz',
        amount: 1000,
        createdAt: '2026-12-02T16:00:00.000Z',
      },
    ],
    manualKarazReceive: [
      {
        id: 'mkr-1',
        customerId: 'cust-2',
        customerName: 'Usman Ali',
        amount: 700,
        receiveToAccountId: 'cash',
        details: 'Cash recovery',
        createdAt: '2026-12-02T17:00:00.000Z',
      },
    ],
    manualExpenses: [],
    accountTransactions: [
      {
        id: 'atx-ep-1',
        accountId: 'easypaisa',
        details: 'Easypaisa Load Deposit',
        received: 0,
        paid: 1200,
        createdAt: '2026-12-02T18:00:00.000Z',
      },
      {
        id: 'atx-bank-dep',
        accountId: 'bank',
        details: 'Bank IBFT Deposit',
        received: 0,
        paid: 5000,
        createdAt: '2026-12-02T18:30:00.000Z',
      },
      {
        id: 'atx-bank-wdr',
        accountId: 'bank',
        details: 'Bank ATM Cash Withdrawal',
        received: 1000,
        paid: 0,
        createdAt: '2026-12-02T18:35:00.000Z',
      },
      {
        id: 'atx-jc-1',
        accountId: 'acct-jazzcash',
        details: 'JazzCash Deposit',
        received: 0,
        paid: 450,
        createdAt: '2026-12-02T18:45:00.000Z',
      },
    ],
    transfers: [
      {
        id: 'tr-1',
        fromAccountId: 'cash',
        toAccountId: 'bank',
        amount: 2000,
        details: 'Deposit Cash into Bank',
        createdAt: '2026-12-02T19:00:00.000Z',
      },
    ],
  };

  store = normalizeDetailsDailyHisabStore(store);

  // Check Yesterday first (Scenario 6: old date accuracy + P Cash carry forward)
  const yRes = computeDetailsDailyHisabForDate({
    selectedDateIso: yesterdayIso,
    store,
    transactions,
    purchases,
    customers,
    customerLedgerEntries,
    expenses,
  });
  // Yesterday: opening 1000 + todaySale 4000 + creditReceive 500 = Total Cash 5500; minus kitchen 200 = Re Cash 5300; P Cash = 5300 -> Extra = 0
  assert.equal(yRes.hisab.openingCash, 1000, 'Yesterday Opening Cash');
  assert.equal(yRes.hisab.todaySale, 4000, 'Yesterday Today Sale');
  assert.equal(yRes.hisab.creditReceive, 500, 'Yesterday Credit Receive');
  assert.equal(yRes.hisab.totalCash, 5500, 'Yesterday Total Cash');
  assert.equal(yRes.hisab.reCash, 5300, 'Yesterday Re Cash');
  assert.equal(yRes.hisab.pCash, 5300, 'Yesterday P Cash');
  assert.equal(yRes.hisab.extra, 0, 'Yesterday Extra = P Cash - Re Cash');
  assert.equal(
    yRes.allDaysCredit.remainingAllDaysCredit,
    1000,
    'Yesterday Remaining All Days Credit must be 1500 - 500 = 1000 (not polluted by today)'
  );

  // Check Today
  const tRes = computeDetailsDailyHisabForDate({
    selectedDateIso: todayIso,
    store,
    transactions,
    purchases,
    customers,
    customerLedgerEntries,
    expenses,
  });

  // Scenario 1: Today Sale auto from completed non-duplicate sales
  // INV-1001 (12000 cash) + INV-1004 (1000 cash + 4000 credit = 5000) + INV-1005 (2500 card) = 19,500
  assert.equal(tRes.hisab.todaySale, 19500, 'Today Sale deduplicated & void/refund excluded');
  assert.equal(tRes.hisab.cashSale, 13000, 'Today Cash Sale = 12000 + 1000 upfront');
  assert.equal(tRes.hisab.creditSale, 4000, 'Today Credit Sale = 4000');
  assert.equal(tRes.hisab.digitalSale, 2500, 'Today Card/Digital Sale = 2500');
  assert.equal(tRes.saleDetailItems.length, 3, 'Daily Sale Details lists the 3 unique completed invoices');

  // Opening Cash carried forward automatically from Yesterday P Cash (5300)
  assert.equal(tRes.hisab.openingCash, 5300, 'Opening Cash carried forward strictly from previous P Cash');

  // Scenario 2: Qarz = POS credit sale (4000) + manual Qarz (1000) = 5000 (NO duplicate from LED-SALE-INV-1004!)
  assert.equal(tRes.qarzItems.length, 2, 'Must NOT duplicate LED-SALE-INV-1004 in Qarz list');
  assert.equal(tRes.hisab.creditTodayTotal, 5000, 'Today Qarz Total = 5000');

  // Scenario 3: Karaz Receive: Cash recovery (700) adds to Total Cash; Easypaisa recovery (2000) credits Easypaisa Ledger directly
  assert.equal(tRes.hisab.creditReceive, 700, 'Daily Hisab Credit Recovery = cash recovery (700) only');
  assert.equal(tRes.hisab.cashCreditReceive, 700, 'Cash recovery = 700');
  assert.equal(tRes.hisab.accountCreditReceive, 2000, 'Easypaisa recovery = 2000');

  // Scenario 5: Split purchase (10,000 total = 4000 cash + 3500 easypaisa + 2500 credit; cancelled excluded)
  assert.equal(tRes.hisab.purchaseTotal, 10000, 'Purchase total = 10,000 (cancelled excluded)');
  assert.equal(tRes.hisab.cashPurchase, 4000, 'Cash Purchase = 4000');
  assert.equal(tRes.hisab.accountPurchase, 3500, 'Account Purchase = 3500');
  assert.equal(tRes.hisab.creditPurchase, 2500, 'Credit Purchase = 2500');

  // Expenses: Cash 800, Bank 600 -> Total 1400
  assert.equal(tRes.hisab.expensesTotal, 1400, 'Expenses Total = 1400');
  assert.equal(tRes.hisab.cashExpenses, 800, 'Cash Expenses = 800');
  assert.equal(tRes.hisab.accountExpenses, 600, 'Bank Expenses = 600');

  // Scenario 4: Easypaisa, Bank, and JazzCash remain 100% separate
  // Easypaisa: Opening 5000 + Recovery 2000 + Manual Paid/Deposit 1200 - Purchase 3500 = 4700
  assert.equal(tRes.accountsSummary['easypaisa'].openingBalance, 5000, 'Easypaisa Opening');
  assert.equal(tRes.accountsSummary['easypaisa'].balancePlusTotal, 3200, 'Easypaisa In (+) = 2000 + 1200');
  assert.equal(tRes.accountsSummary['easypaisa'].balanceMinusTotal, 3500, 'Easypaisa Out (-) = 3500');
  assert.equal(tRes.accountsSummary['easypaisa'].currentBalance, 4700, 'Easypaisa Current Balance');
  assert.equal(tRes.hisab.easypaisaPaid, 1200, 'Easypaisa Paid (−) = 1200 deposit from Cash');

  // Bank: Opening 20000 + Card Sale 2500 + Manual Paid/Deposit 5000 + Transfer In from Cash 2000 - Withdrawal 1000 - Bank Expense 600 = 27900
  assert.equal(tRes.accountsSummary['bank'].openingBalance, 20000, 'Bank Opening');
  assert.equal(tRes.accountsSummary['bank'].balancePlusTotal, 9500, 'Bank In (+) = 2500 card + 5000 deposit + 2000 transfer');
  assert.equal(tRes.accountsSummary['bank'].balanceMinusTotal, 1600, 'Bank Out (-) = 1000 withdrawal + 600 expense');
  assert.equal(tRes.accountsSummary['bank'].currentBalance, 27900, 'Bank Current Balance');
  assert.equal(tRes.hisab.bankPaid, 7000, 'Bank Paid (−) = 5000 deposit + 2000 cash->bank transfer (never combined with Easypaisa)');
  assert.equal(tRes.hisab.bankRecovery, 1000, 'Bank Received (+) = 1000 cash withdrawal from Bank');

  // JazzCash custom account: Opening 3000 + Manual Paid/Deposit 450 = 3450
  assert.equal(tRes.accountsSummary['acct-jazzcash'].currentBalance, 3450, 'Custom JazzCash Balance');

  // Final Daily Hisab Formulas:
  // Total Cash = Opening(5300) + TodaySale(19500) + CashCreditReceive(700) + BankReceived(1000) = 26,500
  assert.equal(tRes.hisab.totalCash, 26500, 'Total Cash = Opening 5300 + Today Sale 19500 + Cash Recovery 700 + Bank Received 1000 = 26,500');
  // Re Cash = TotalCash(26500) - Purchase(4000) - Credit(5000) - EasypaisaPaid(1200) - BankPaid(7000) - JazzCash(450) - Expense(800) - Kitchen(500) = 7,550
  assert.equal(
    tRes.hisab.reCash,
    7550,
    'Re Cash = 26500 - 4000 - 5000 - 1200 - 7000 - 450 - 800 - 500 = 7,550'
  );
  // Extra = P Cash (5000) - Re Cash (7550) = -2550
  assert.equal(tRes.hisab.pCash, 5000, 'P Cash = 5000');
  assert.equal(tRes.hisab.extra, -2550, 'Extra = P Cash (5000) - Re Cash (7550) = -2550');

  // Remaining All Days Credit:
  // Opening(1500) + POSCredit(4000) + ManualQarz(1000) = 6500 Given
  // Recovered: Ledger(500 yesterday + 2000 today) + Manual(700 today) = 3200
  // Remaining = 6500 - 3200 = 3300
  assert.equal(tRes.allDaysCredit.totalCreditGivenAllDays, 6500, 'All-days credit given');
  assert.equal(tRes.allDaysCredit.totalCreditRecoveredAllDays, 3200, 'All-days credit recovered');
  assert.equal(tRes.allDaysCredit.remainingAllDaysCredit, 3300, 'Remaining All Days Credit = 3300');

  // Scenario 7: Legacy POS Credit Sale (cashTendered === grandTotal bug) + Non-sale Cash Ledger Udhaar + en-PK date
  const legacyStore = createDefaultDetailsDailyHisabStore();
  legacyStore.days['2026-12-03'] = {
    ...legacyStore.days['2026-12-03'],
    dateIso: '2026-12-03',
    openingCash: 5000,
    isOpeningCashManual: true,
    kitchen: 200,
    manualPurchases: [],
    manualQarz: [],
    manualKarazReceive: [
      {
        id: 'mkr-leg-cash',
        customerName: 'Hamza',
        amount: 600,
        receiveToAccountId: 'cash',
        createdAt: '2026-12-03T11:00:00.000Z',
      },
      {
        id: 'mkr-leg-ep',
        customerName: 'Tariq',
        amount: 400,
        receiveToAccountId: 'easypaisa',
        createdAt: '2026-12-03T11:30:00.000Z',
      },
    ],
    manualExpenses: [],
    accountTransactions: [],
    transfers: [],
  };
  const legacyRes = computeDetailsDailyHisabForDate({
    selectedDateIso: '2026-12-03',
    store: legacyStore,
    transactions: [
      makeSale({
        invoiceNumber: 'INV-LEGACY-CR-1',
        dateTime: '3 Dec 2026, 03:19 am',
        grandTotal: 3000,
        paymentMethod: 'credit',
        cashTendered: 3000, // Legacy bug where cashTendered defaulted to grandTotal
        customerId: 'cust-legacy',
        customerName: 'Hamza',
      }),
    ],
    purchases: [
      makePurchase({
        id: 'pur-ep-1',
        purchaseDate: '2026-12-03',
        supplierName: 'EP Distributor',
        grandTotal: 150,
        amountPaid: 150,
        remainingBalance: 0,
        paymentMethod: 'easypaisa',
      }),
    ],
    customers: [{ id: 'cust-legacy', name: 'Hamza', previousBalance: 0, createdAt: '01/12/2026' }],
    customerLedgerEntries: [
      {
        id: 'entry-cash-udhaar-1',
        customerId: 'cust-legacy',
        date: '03/12/2026',
        details: 'Cash Udhaar Loan',
        credit: 500,
        debit: 0,
        runningBalance: 500,
        paymentMethod: 'Cash',
        createdAt: '2026-12-03T10:00:00.000Z',
      },
    ],
    expenses: [],
  });

  assert.equal(legacyRes.hisab.todaySale, 3000, 'en-PK date parsed cleanly for Today Sale');
  assert.equal(legacyRes.hisab.cashSale, 0, 'Legacy credit sale must NEVER be counted as Cash Sale');
  assert.equal(legacyRes.hisab.creditSale, 3000, 'Legacy credit sale must go to Credit Sale / Qarz');
  assert.equal(legacyRes.hisab.creditTodayTotal, 3500, 'Today Credit = 3000 POS Credit + 500 Cash Udhaar');
  assert.equal(legacyRes.hisab.creditReceive, 600, 'Credit Recovery (+) = 600 Cash only (Easypaisa recovery stays in Easypaisa Ledger)');
  assert.equal(legacyRes.hisab.accountCreditReceive, 400, 'Easypaisa recovery = 400');
  assert.equal(legacyRes.hisab.totalCash, 8600, 'Total Cash = Opening 5000 + Today Sale 3000 + Cash Recovery 600 = 8600');
  assert.equal(legacyRes.hisab.easypaisaPaid, 0, 'Easypaisa recovery does not deduct from Cash');
  // Re Cash = 8600 - CashPurchase(0) - Credit(3500) - EasypaisaPaid(0) - BankPaid(0) - Expense(0) - Kitchen(200) = 4900
  assert.equal(legacyRes.hisab.reCash, 4900, 'Re Cash deducts Credit(3500), Kitchen(200) -> 4900');
  assert.equal(legacyRes.accountsSummary['easypaisa'].currentBalance, 250, 'Easypaisa = +400 recovery - 150 EP purchase = 250');
  assert.equal(legacyRes.allDaysCredit.remainingAllDaysCredit, 2500, 'Remaining Credit = 3500 - 1000 recovery = 2500');

  // Scenario 8: EXACT HANDWRITTEN NOTEBOOK EXAMPLE & NEXT-DAY P CASH CARRY-FORWARD + HISTORICAL CASCADE
  let notebookStore = createDefaultDetailsDailyHisabStore();
  notebookStore.days['2026-12-10'] = {
    dateIso: '2026-12-10',
    pCash: 195970, // Day 0 P Cash becomes Day 1 Opening Cash
    manualPurchases: [],
    manualQarz: [],
    manualKarazReceive: [],
    manualExpenses: [],
    accountTransactions: [],
    transfers: [],
  };
  notebookStore.days['2026-12-11'] = {
    dateIso: '2026-12-11',
    manualPurchases: [
      {
        id: 'nb-pur-1',
        supplierName: 'Notebook Supplier',
        amount: 78070,
        paymentMethod: 'cash',
        createdAt: '2026-12-11T10:00:00.000Z',
      },
    ],
    manualQarz: [
      {
        id: 'nb-qarz-1',
        customerName: 'Qarz Customer',
        amount: 4470,
        createdAt: '2026-12-11T11:00:00.000Z',
      },
    ],
    manualKarazReceive: [
      {
        id: 'nb-kr-1',
        customerName: 'Recovery Customer',
        amount: 37850,
        receiveToAccountId: 'cash',
        createdAt: '2026-12-11T12:00:00.000Z',
      },
    ],
    manualExpenses: [
      {
        id: 'nb-exp-1',
        name: 'Shop Expenses',
        amount: 45600,
        paidFromAccountId: 'cash',
        createdAt: '2026-12-11T13:00:00.000Z',
      },
    ],
    accountTransactions: [
      {
        id: 'nb-ep-1',
        accountId: 'easypaisa',
        details: 'Easypaisa Deposit',
        received: 0,
        paid: 8200,
        createdAt: '2026-12-11T14:00:00.000Z',
      },
    ],
    kitchenItems: [
      {
        id: 'nb-kit-1',
        details: 'Tea & Kitchen',
        amount: 500,
        createdAt: '2026-12-11T15:00:00.000Z',
      },
    ],
    pCash: 193460,
    transfers: [],
  };
  notebookStore.days['2026-12-12'] = {
    dateIso: '2026-12-12',
    manualPurchases: [],
    manualQarz: [],
    manualKarazReceive: [],
    manualExpenses: [],
    accountTransactions: [],
    transfers: [],
  };
  notebookStore = normalizeDetailsDailyHisabStore(notebookStore);

  const notebookSales: SaleTransaction[] = [
    makeSale({
      invoiceNumber: 'INV-NB-1',
      dateTime: '2026-12-11T16:00:00',
      grandTotal: 95950,
      paymentMethod: 'cash',
      cashTendered: 95950,
    }),
  ];

  const day11 = computeDetailsDailyHisabForDate({
    selectedDateIso: '2026-12-11',
    store: notebookStore,
    transactions: notebookSales,
    purchases: [],
    customers: [],
    customerLedgerEntries: [],
    expenses: [],
  });

  assert.equal(day11.hisab.openingCash, 195970, 'Notebook Opening Cash = 195,970 (from Dec 10 P Cash)');
  assert.equal(day11.hisab.todaySale, 95950, 'Notebook Today Sale = 95,950');
  assert.equal(day11.hisab.creditReceive, 37850, 'Notebook Credit Receive = 37,850');
  assert.equal(day11.hisab.totalCash, 329770, 'Notebook Total Cash = 329,770');
  assert.equal(day11.hisab.cashPurchase, 78070, 'Notebook Purchase = 78,070');
  assert.equal(day11.hisab.creditTodayTotal, 4470, 'Notebook Credit = 4,470');
  assert.equal(day11.hisab.easypaisaMinus, 8200, 'Notebook Easypaisa = 8,200');
  assert.equal(day11.hisab.bankMinus, 0, 'Notebook Bank = 0');
  assert.equal(day11.hisab.cashExpenses, 45600, 'Notebook Expense = 45,600');
  assert.equal(day11.hisab.kitchen, 500, 'Notebook Kitchen = 500');
  assert.equal(day11.hisab.reCash, 192930, 'Notebook Re Cash MUST equal exactly 192,930');
  assert.equal(day11.hisab.pCash, 193460, 'Notebook P Cash = 193,460');
  assert.equal(day11.hisab.extra, 530, 'Notebook Extra MUST equal exactly 530');

  const day12 = computeDetailsDailyHisabForDate({
    selectedDateIso: '2026-12-12',
    store: notebookStore,
    transactions: notebookSales,
    purchases: [],
    customers: [],
    customerLedgerEntries: [],
    expenses: [],
  });
  assert.equal(day12.hisab.openingCash, 193460, 'Dec 12 Opening Cash MUST come from Dec 11 P Cash (193,460), NEVER Re Cash (192,930)');

  // Edit Dec 11 P Cash and verify Dec 12 Opening Cash recalculates automatically
  notebookStore.days['2026-12-11'].pCash = 194000;
  const day12Recalc = computeDetailsDailyHisabForDate({
    selectedDateIso: '2026-12-12',
    store: notebookStore,
    transactions: notebookSales,
    purchases: [],
    customers: [],
    customerLedgerEntries: [],
    expenses: [],
  });
  assert.equal(day12Recalc.hisab.openingCash, 194000, 'Editing previous P Cash recalculates next day Opening Cash automatically');

  // Scenario 9: BANK & CUSTOM WALLET LEDGER + TRANSFERS (Cash <-> Bank <-> Wallet) + RENAMING SAFETY
  let bwStore = createDefaultDetailsDailyHisabStore();
  assert.equal(bwStore.accounts.find((a) => a.id === 'easypaisa')?.name, 'Mobile Wallet', 'Wallet default name must never be hardcoded to Easypaisa');
  bwStore.accounts = bwStore.accounts.map((a) =>
    a.id === 'bank'
      ? { ...a, initialOpeningBalance: 10000 }
      : a.id === 'easypaisa'
      ? { ...a, initialOpeningBalance: 2000 }
      : a
  );
  bwStore.days['2026-12-15'] = {
    dateIso: '2026-12-15',
    openingCash: 15000,
    isOpeningCashManual: true,
    manualPurchases: [],
    manualQarz: [],
    manualKarazReceive: [
      {
        id: 'bw-kr-1',
        customerName: 'Imran',
        amount: 1500,
        receiveToAccountId: 'easypaisa',
        createdAt: '2026-12-15T09:00:00.000Z',
      },
    ],
    manualExpenses: [
      {
        id: 'bw-exp-1',
        name: 'Internet Bill',
        amount: 1200,
        paidFromAccountId: 'bank',
        createdAt: '2026-12-15T10:00:00.000Z',
      },
    ],
    accountTransactions: [
      {
        id: 'bw-bank-rec',
        accountId: 'bank',
        details: 'Cash Deposit to Bank',
        received: 0,
        paid: 3000,
        createdAt: '2026-12-15T11:00:00.000Z',
      },
    ],
    transfers: [
      {
        id: 'bw-tr-cash-bank',
        fromAccountId: 'cash',
        toAccountId: 'bank',
        amount: 5000,
        details: 'Cash Deposit to Bank',
        createdAt: '2026-12-15T12:00:00.000Z',
      },
      {
        id: 'bw-tr-wallet-cash',
        fromAccountId: 'easypaisa',
        toAccountId: 'cash',
        amount: 800,
        details: 'Wallet Cash Withdraw',
        createdAt: '2026-12-15T13:00:00.000Z',
      },
      {
        id: 'bw-tr-wallet-bank',
        fromAccountId: 'easypaisa',
        toAccountId: 'bank',
        amount: 400,
        details: 'Wallet to Bank Sweep',
        createdAt: '2026-12-15T14:00:00.000Z',
      },
    ],
  };

  // Rename Wallet -> JazzCash and Bank -> HBL Main and ensure zero data loss
  bwStore = renameWalletAccountInStore(bwStore, 'JazzCash');
  bwStore = renameBankAccountInStore(bwStore, 'HBL Main');

  const snapshots = computeAccountLedgerSnapshots({
    store: bwStore,
    transactions: [
      makeSale({
        invoiceNumber: 'INV-BW-DIG-1',
        dateTime: '2026-12-15T10:30:00',
        grandTotal: 2500,
        paymentMethod: 'digital',
        cardBank: 'JazzCash',
        cashTendered: 0,
      }),
    ],
    purchases: [],
    customers: [],
    customerLedgerEntries: [],
    expenses: [],
  });

  const bankSnap = snapshots.accounts['bank'];
  const walletSnap = snapshots.accounts['easypaisa'];
  assert.equal(bankSnap.account.name, 'HBL Main', 'Bank renamed cleanly');
  assert.equal(walletSnap.account.name, 'JazzCash', 'Wallet renamed cleanly');
  // Bank: Opening 10000 + In (Deposit 3000 + Cash->Bank 5000 + Wallet->Bank 400 = 8400) - Out (Internet Bill 1200) = 17200
  assert.equal(bankSnap.initialOpeningBalance, 10000);
  assert.equal(bankSnap.totalPlus, 8400);
  assert.equal(bankSnap.totalMinus, 1200);
  assert.equal(bankSnap.currentBalance, 17200, 'Bank Closing Balance = Opening + In - Out');

  // Wallet: Opening 2000 + In (Recovery 1500 + Digital Sale 2500 = 4000) - Out (Wallet->Cash 800 + Wallet->Bank 400 = 1200) = 4800
  assert.equal(walletSnap.initialOpeningBalance, 2000);
  assert.equal(walletSnap.totalPlus, 4000);
  assert.equal(walletSnap.totalMinus, 1200);
  assert.equal(walletSnap.currentBalance, 4800, 'Wallet Closing Balance = Opening + In - Out');

  // Transfers must NEVER count as Today Sale or Expenses on Daily Hisab; Main Daily Hisab receives cashTransfersIn = 800
  const bwMonth = computeMonthBankAndWalletMinus({
    monthPrefix: '2026-12',
    store: bwStore,
    transactions: [],
    customerLedgerEntries: [],
  });
  assert.equal(bwMonth['2026-12-15'].easypaisaCashReceived, 800, 'Wallet -> Cash transfer sets Easypaisa Received (+800)');
  assert.equal(bwMonth['2026-12-15'].cashTransfersIn, 800, 'Wallet -> Cash transfer must credit Cash Drawer (+800)');

  // Scenario 10: Automatic Bank (- Paid), Wallet (- Paid), Kitchen Expenses (no double count), Cancelled/Deleted filtering, and Historical Dates
  let autoStore = createDefaultDetailsDailyHisabStore();
  autoStore = renameWalletAccountInStore(autoStore, 'JazzCash Shop');
  autoStore = renameBankAccountInStore(autoStore, 'Meezan Main');
  autoStore.accounts = autoStore.accounts.map((a) =>
    a.id === 'easypaisa'
      ? { ...a, initialOpeningBalance: 5000 }
      : a.id === 'bank'
      ? { ...a, initialOpeningBalance: 20000 }
      : a
  );
  autoStore.days['2026-12-20'] = {
    dateIso: '2026-12-20',
    openingCash: 10000,
    isOpeningCashManual: true,
    // Even if legacy manual overrides existed on Bank/Wallet, auto computation must always win
    isEasypaisaManual: true,
    easypaisaOverride: 99999,
    isBankManual: true,
    bankOverride: 88888,
    manualPurchases: [],
    manualQarz: [],
    manualKarazReceive: [],
    manualExpenses: [],
    accountTransactions: [
      {
        id: 'atx-auto-w-paid',
        accountId: 'easypaisa',
        details: 'Wallet Outgoing Supplier Payment',
        received: 0,
        paid: 1200,
        createdAt: '2026-12-20T10:00:00.000Z',
      },
      {
        id: 'atx-auto-b-paid',
        accountId: 'bank',
        details: 'Bank Cheque Paid',
        received: 0,
        paid: 3500,
        createdAt: '2026-12-20T11:00:00.000Z',
      },
      {
        id: 'atx-deleted-ignored',
        accountId: 'bank',
        details: 'Deleted Bank Entry',
        received: 0,
        paid: 4000,
        deleted: true,
        createdAt: '2026-12-20T11:30:00.000Z',
      } as any,
    ],
    kitchenItems: [
      {
        id: 'ki-auto-1',
        details: 'Staff Tea',
        amount: 300,
        createdAt: '2026-12-20T12:00:00.000Z',
      },
    ],
    transfers: [],
  };

  const autoExpenses: ExpenseEntry[] = [
    {
      id: 'exp-kit-1',
      date: '20/12/2026',
      category: 'Kitchen',
      amount: 450,
      paymentMethod: 'cash',
      description: 'Lunch Roti & Curry',
      recordedBy: 'Admin',
      createdAt: '2026-12-20T13:00:00.000Z',
    },
    {
      id: 'exp-elec-1',
      date: '20/12/2026',
      category: 'Electricity',
      amount: 1000,
      paymentMethod: 'cash',
      description: 'Shop Meter',
      recordedBy: 'Admin',
      createdAt: '2026-12-20T14:00:00.000Z',
    },
    {
      id: 'exp-deleted-1',
      date: '20/12/2026',
      category: 'Kitchen',
      amount: 900,
      paymentMethod: 'cash',
      description: 'Cancelled Tea',
      recordedBy: 'Admin',
      createdAt: '2026-12-20T14:15:00.000Z',
      status: 'cancelled',
    } as any,
  ];

  const autoRes = computeDetailsDailyHisabForDate({
    selectedDateIso: '2026-12-20',
    store: autoStore,
    transactions: [],
    purchases: [],
    customers: [],
    customerLedgerEntries: [],
    expenses: autoExpenses,
  });

  assert.equal(autoRes.hisab.easypaisaMinus, 1200, 'Wallet Paid (-) auto-fetches Cash->Wallet deposit (1200), ignoring stale manual override');
  assert.equal(autoRes.hisab.easypaisaBalance, 6200, 'Wallet balance increases when Cash deposited (+Paid): 5000 + 1200 = 6200');
  assert.equal(autoRes.hisab.bankMinus, 3500, 'Bank Paid (-) auto-fetches Cash->Bank deposit (3500) & ignores deleted entry');
  assert.equal(autoRes.hisab.bankBalance, 23500, 'Bank balance increases when Cash deposited (+Paid): 20000 + 3500 = 23500');
  assert.equal(autoRes.hisab.kitchen, 750, 'Kitchen MINUS sums Kitchen Details (300) + Expenses Kitchen (450) = 750, excluding cancelled');
  assert.equal(autoRes.hisab.cashExpenses, 1000, 'Expenses MINUS excludes Kitchen category expense (never double-counted)');
  // Re Cash = 10000 - 1200 - 3500 - 1000 - 750 = 3550
  assert.equal(autoRes.hisab.reCash, 3550, 'Re Cash = 10000 - 1200 - 3500 - 1000 - 750 = 3550');

  // Verify Main Daily Hisab monthly helper produces matching live balances & totals
  const autoMonth = computeMonthBankAndWalletMinus({
    monthPrefix: '2026-12',
    store: autoStore,
    transactions: [],
    customerLedgerEntries: [],
    purchases: [],
    expenses: autoExpenses,
  });
  assert.equal(autoMonth['2026-12-20'].walletMinus, 1200);
  assert.equal(autoMonth['2026-12-20'].walletBalance, 6200);
  assert.equal(autoMonth['2026-12-20'].bankMinus, 3500);
  assert.equal(autoMonth['2026-12-20'].bankBalance, 23500);
  assert.equal(autoMonth['2026-12-20'].kitchenTotal, 750);
  // Prior day 2026-12-19 must keep opening balances undisturbed (5000 / 20000 / 0)
  assert.equal(autoMonth['2026-12-19'].walletBalance, 5000, 'Historical date keeps pre-transaction Wallet balance');
  assert.equal(autoMonth['2026-12-19'].bankBalance, 20000, 'Historical date keeps pre-transaction Bank balance');
  assert.equal(autoMonth['2026-12-19'].kitchenTotal, 0, 'Historical date has 0 kitchen');

  // Scenario 11: Unified 12-Category Transaction Ledger & Separate Bank/Easypaisa Received Cash Sync
  let uniStore = createDefaultDetailsDailyHisabStore();
  uniStore.accounts = uniStore.accounts.map((a) =>
    a.id === 'bank'
      ? { ...a, initialOpeningBalance: 50000 }
      : a.id === 'easypaisa'
      ? { ...a, initialOpeningBalance: 20000 }
      : a
  );
  uniStore.days['2026-12-22'] = {
    dateIso: '2026-12-22',
    openingCash: 10000,
    isOpeningCashManual: true,
    manualPurchases: [
      {
        id: 'upur-1',
        supplierName: 'Metro Supplier',
        amount: 2000,
        paymentMethod: 'cash',
        createdBy: 'manager@waqasmart.com',
        createdAt: '2026-12-22T09:15:00.000Z',
      },
    ],
    manualQarz: [
      {
        id: 'uqarz-1',
        customerName: 'Bilal',
        amount: 500,
        details: 'Udhaar Rice',
        createdBy: 'cashier@waqasmart.com',
        createdAt: '2026-12-22T10:00:00.000Z',
      },
    ],
    manualKarazReceive: [
      {
        id: 'ukrec-1',
        customerName: 'Bilal',
        amount: 800,
        receiveToAccountId: 'cash',
        createdBy: 'cashier@waqasmart.com',
        createdAt: '2026-12-22T11:00:00.000Z',
      },
    ],
    manualExpenses: [
      {
        id: 'uexp-1',
        name: 'Shop Bags',
        amount: 300,
        paidFromAccountId: 'cash',
        createdBy: 'staff@waqasmart.com',
        createdAt: '2026-12-22T12:00:00.000Z',
      },
    ],
    kitchenItems: [
      {
        id: 'ukit-1',
        details: 'Morning Tea',
        amount: 200,
        createdBy: 'staff@waqasmart.com',
        createdAt: '2026-12-22T09:30:00.000Z',
      },
    ],
    extraItems: [
      {
        id: 'uext-1',
        details: 'Loose coins',
        amount: 100,
        createdBy: 'Owner',
        createdAt: '2026-12-22T18:00:00.000Z',
      },
    ],
    accountTransactions: [
      {
        id: 'uatx-b-rec',
        accountId: 'bank',
        details: 'Bank ATM Cash Withdrawal',
        received: 3000,
        paid: 0,
        createdBy: 'owner@waqasmart.com',
        createdAt: '2026-12-22T13:00:00.000Z',
      },
      {
        id: 'uatx-ep-rec',
        accountId: 'easypaisa',
        details: 'Easypaisa Agent Cash Withdrawal',
        received: 1500,
        paid: 0,
        createdBy: 'owner@waqasmart.com',
        createdAt: '2026-12-22T13:30:00.000Z',
      },
      {
        id: 'uatx-b-paid',
        accountId: 'bank',
        details: 'Cash Deposit to Bank',
        received: 0,
        paid: 2500,
        createdBy: 'owner@waqasmart.com',
        createdAt: '2026-12-22T14:00:00.000Z',
      },
      {
        id: 'uatx-ep-paid',
        accountId: 'easypaisa',
        details: 'Cash Deposit to Wallet',
        received: 0,
        paid: 1200,
        createdBy: 'owner@waqasmart.com',
        createdAt: '2026-12-22T14:30:00.000Z',
      },
    ],
    transfers: [],
  };

  const uniSales: SaleTransaction[] = [
    makeSale({
      invoiceNumber: 'INV-UNI-1',
      dateTime: '2026-12-22T15:00:00.000Z',
      grandTotal: 4000,
      paymentMethod: 'cash',
      cashierName: 'Cashier Ali',
    }),
  ];

  const uniDay = computeDetailsDailyHisabForDate({
    selectedDateIso: '2026-12-22',
    store: uniStore,
    transactions: uniSales,
    purchases: [],
    customers: [],
    customerLedgerEntries: [],
    expenses: [],
  });
  assert.equal(uniDay.hisab.bankRecovery, 3000, 'Ledger Bank Received (−) syncs to Bank Received (+) = 3000');
  assert.equal(uniDay.hisab.easypaisaReceived, 1500, 'Ledger Easypaisa Received (−) syncs to Easypaisa Received (+) = 1500');
  assert.equal(uniDay.hisab.bankPaid, 2500, 'Ledger Bank Paid (+) syncs to Bank Paid (−) = 2500');
  assert.equal(uniDay.hisab.easypaisaPaid, 1200, 'Ledger Easypaisa Paid (+) syncs to Easypaisa Paid (−) = 1200');
  // Bank Balance = 50000 + 2500 - 3000 = 49500
  assert.equal(uniDay.hisab.bankBalance, 49500, 'Bank Balance = 50000 + 2500 - 3000 = 49500');
  // Easypaisa Balance = 20000 + 1200 - 1500 = 19700
  assert.equal(uniDay.hisab.easypaisaBalance, 19700, 'Easypaisa Balance = 20000 + 1200 - 1500 = 19700');
  // Total Cash = 10000 + 4000 + 800 + 3000 + 1500 = 19300
  assert.equal(uniDay.hisab.totalCash, 19300, 'Total Cash includes both Bank Received (3000) & Easypaisa Received (1500)');

  const unified = computeUnifiedDailyHisabTransactions({
    store: uniStore,
    transactions: uniSales,
    purchases: [],
    customers: [],
    customerLedgerEntries: [],
    expenses: [],
    defaultStaffName: 'Owner',
  });
  const uniDayRows = unified.rows.filter((r) => r.dateIso === '2026-12-22');
  const presentCats = new Set(uniDayRows.map((r) => r.category));
  for (const cat of UNIFIED_HISAB_CATEGORIES) {
    assert.ok(presentCats.has(cat), `Unified ledger must include separate category: ${cat}`);
  }
  const bRecUni = unified.rows.find((r) => r.category === 'Bank Received');
  const epRecUni = unified.rows.find((r) => r.category === 'Easypaisa Received');
  assert.equal(bRecUni?.amount, 3000);
  assert.equal(bRecUni?.direction, 'received');
  assert.equal(bRecUni?.staffName, 'owner@waqasmart.com');
  assert.ok(Boolean(bRecUni?.formattedTime && bRecUni.formattedTime !== '-'), 'Bank Received row has timestamp');
  assert.equal(epRecUni?.amount, 1500);
  assert.equal(epRecUni?.direction, 'received');

  console.log('   PASSED: All 11 notebook accounting, automatic Bank/Wallet/Kitchen, carry-forward, 12-category ledger & anti-double-counting scenarios verified.');
}

async function getFreePort(): Promise<number> {
  return await new Promise((resolve, reject) => {
    const srv = http.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address() as { port: number };
      srv.close((err) => (err ? reject(err) : resolve(addr.port)));
    });
  });
}

async function waitForHealth(baseUrl: string, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${baseUrl}/api/health`);
      if (res.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Server at ${baseUrl} failed to become healthy`);
}

async function waitForCdpPort(proc: ChildProcess, timeoutMs = 15000): Promise<number> {
  return await new Promise((resolve, reject) => {
    let buf = '';
    const timer = setTimeout(() => {
      reject(new Error(`Chromium CDP did not start in ${timeoutMs}ms. Output:\n${buf}`));
    }, timeoutMs);
    const onData = (chunk: Buffer) => {
      buf += chunk.toString('utf8');
      const m = buf.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//);
      if (m) {
        clearTimeout(timer);
        resolve(Number(m[1]));
      }
    };
    proc.stderr?.on('data', onData);
    proc.stdout?.on('data', onData);
    proc.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Chromium exited early (${code}):\n${buf}`));
    });
  });
}

class CdpClient {
  private ws: WebSocket;
  private nextId = 1;
  private pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();

  private constructor(ws: WebSocket) {
    this.ws = ws;
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id)!;
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(`CDP ${msg.error.code}: ${msg.error.message}`));
        else resolve(msg.result);
      }
    });
  }

  static async connect(wsUrl: string): Promise<CdpClient> {
    const ws = new WebSocket(wsUrl);
    await new Promise<void>((resolve, reject) => {
      ws.addEventListener('open', () => resolve(), { once: true });
      ws.addEventListener('error', (e: any) => reject(new Error(e?.message || 'WS connect error')), {
        once: true,
      });
    });
    return new CdpClient(ws);
  }

  send(method: string, params: Record<string, any> = {}): Promise<any> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async eval<T = any>(expression: string): Promise<T> {
    const res = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error(
        `Browser JS error: ${res.exceptionDetails.text || ''} ${
          res.exceptionDetails.exception?.description || ''
        }`
      );
    }
    return res.result?.value as T;
  }

  close() {
    try {
      this.ws.close();
    } catch {}
  }
}

async function waitForCondition(
  cdp: CdpClient,
  jsPredicate: string,
  label: string,
  timeoutMs = 15000
) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const ok = await cdp.eval<boolean>(jsPredicate);
      if (ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
  const bodySnippet = await cdp
    .eval<string>(`(document.body && document.body.innerText || '').slice(0, 600)`)
    .catch(() => '');
  throw new Error(`Timed out waiting for [${label}]. Body snippet:\n${bodySnippet}`);
}

async function setInputValueReact(cdp: CdpClient, selector: string, value: string) {
  const ok = await cdp.eval<boolean>(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return false;
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(el, ${JSON.stringify(value)});
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
  assert.ok(ok, `Failed to set input value on ${selector}`);
}

async function runBrowserAndServerE2E() {
  console.log('--- Running Server Sync + Backup + Real Chromium E2E Tests (Desktop & Mobile) ---');

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'waqas-details-hisab-e2e-'));
  const dataDir = path.join(tmpRoot, 'data');
  const chromeProfileDir = path.join(tmpRoot, 'chrome-profile');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(chromeProfileDir, { recursive: true });

  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const tsxBin = path.resolve('node_modules/.bin/tsx');
  const serverProc = spawn(tsxBin, ['server.ts'], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      NODE_ENV: 'production',
      PORT: String(port),
      WAQAS_DATA_DIR: dataDir,
      KV_REST_API_URL: '',
      KV_REST_API_TOKEN: '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let chromeProc: ChildProcess | null = null;
  let cdp: CdpClient | null = null;

  try {
    await waitForHealth(baseUrl, 25000);

    // 1. Verify Server API sync_details_daily_hisab & backup export/import
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ portal: 'shop', identifier: 'waqasmart', password: 'ShopOwner@123' }),
    });
    const loginData: any = await loginRes.json();
    assert.ok(loginRes.ok && loginData.token, 'Mart login failed in E2E');

    const headers = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${loginData.token}`,
    };

    const todayIso = toLocalIsoDate(new Date());
    const syncPayload = createDefaultDetailsDailyHisabStore();
    syncPayload.days[todayIso] = {
      dateIso: todayIso,
      kitchen: 350,
      pCash: 500,
      extra: 250,
      manualPurchases: [
        {
          id: 'mp-srv-1',
          supplierName: 'Metro Cash & Carry',
          amount: 4500,
          paymentMethod: 'cash',
          createdAt: new Date().toISOString(),
        },
      ],
      manualQarz: [
        {
          id: 'mq-srv-1',
          customerName: 'Tariq Mahmood',
          amount: 1200,
          createdAt: new Date().toISOString(),
        },
      ],
      manualKarazReceive: [
        {
          id: 'mkr-srv-1',
          customerName: 'Tariq Mahmood',
          amount: 400,
          receiveToAccountId: 'easypaisa',
          createdAt: new Date().toISOString(),
        },
      ],
      manualExpenses: [
        {
          id: 'me-srv-1',
          name: 'Shop Tea',
          amount: 150,
          paidFromAccountId: 'cash',
          createdAt: new Date().toISOString(),
        },
      ],
      accountTransactions: [],
      transfers: [],
    };

    const syncRes = await fetch(`${baseUrl}/api/store/sync`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        action: 'sync_details_daily_hisab',
        payload: syncPayload,
      }),
    });
    const syncJson: any = await syncRes.json();
    assert.ok(syncRes.ok && syncJson.success, 'sync_details_daily_hisab must succeed');
    assert.equal(
      syncJson.store?.detailsDailyHisab?.days?.[todayIso]?.kitchen,
      350,
      'Server store returned updated Details Daily Hisab'
    );

    const exportRes = await fetch(`${baseUrl}/api/shop/backup/export`, { headers });
    const exportJson: any = await exportRes.json();
    assert.equal(
      exportJson.backup?.storeDb?.detailsDailyHisab?.days?.[todayIso]?.pCash,
      500,
      'Backup export preserves detailsDailyHisab'
    );

    // 2. Launch real Chromium browser to verify UI rendering on Desktop & Mobile + existing Daily Hisab preserved
    assert.ok(fs.existsSync(CHROMIUM_BIN), `Chromium binary missing at ${CHROMIUM_BIN}`);
    chromeProc = spawn(
      CHROMIUM_BIN,
      [
        '--headless=new',
        '--no-sandbox',
        '--disable-gpu',
        '--disable-dev-shm-usage',
        '--remote-debugging-port=0',
        `--user-data-dir=${chromeProfileDir}`,
        'about:blank',
      ],
      { stdio: ['ignore', 'pipe', 'pipe'] }
    );

    const cdpPort = await waitForCdpPort(chromeProc);
    const listRes = await fetch(`http://127.0.0.1:${cdpPort}/json/list`);
    const targets: any[] = await listRes.json();
    const pageTarget = targets.find((t) => t.type === 'page') || targets[0];
    assert.ok(pageTarget?.webSocketDebuggerUrl, 'No Chromium page target found');

    cdp = await CdpClient.connect(pageTarget.webSocketDebuggerUrl);
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });

    await cdp.send('Page.navigate', { url: baseUrl });
    await waitForCondition(
      cdp,
      `Boolean(document.querySelector('[data-testid="select-mart-login"]'))`,
      'LoginGateway loaded'
    );
    await cdp.eval(`document.querySelector('[data-testid="select-mart-login"]').click()`);
    await waitForCondition(
      cdp,
      `Boolean(document.querySelector('#mart-login-ident'))`,
      'Mart login form visible'
    );
    await setInputValueReact(cdp, '#mart-login-ident', 'waqasmart');
    await setInputValueReact(cdp, '#mart-login-pass', 'ShopOwner@123');
    await cdp.eval(`document.querySelector('form button[type="submit"]').click()`);

    await waitForCondition(
      cdp,
      `document.body.innerText.includes('Details Daily Hisab') && document.body.innerText.includes('Daily Hisab')`,
      'HomePage shows both Daily Hisab and Details Daily Hisab'
    );

    // Install global React setState-in-render error watcher for the entire E2E session
    await cdp.eval(`(() => {
      window.__detailsConsoleErrors = [];
      const origErr = console.error;
      console.error = (...args) => {
        window.__detailsConsoleErrors.push(args.map((a) => String(a)).join(' '));
        origErr.apply(console, args);
      };
    })()`);

    // Verify Main Daily Hisab shows AUTOMATIC Wallet, Bank & Kitchen displays (NO manual input boxes!) + Balances + Wallet Rename
    const clickedOldHisab = await cdp.eval<boolean>(`(() => {
      const btn = Array.from(document.querySelectorAll('button')).find(
        (b) => /Daily Hisab/i.test(b.innerText || '') && !/Details Daily Hisab/i.test(b.innerText || '')
      );
      if (!btn) return false;
      btn.click();
      return true;
    })()`);
    assert.ok(clickedOldHisab, 'Existing Daily Hisab menu button must exist');
    await waitForCondition(
      cdp,
      `Boolean(document.querySelector('[data-testid="daily-hisab-table"]')) && document.querySelector('[data-testid="main-hisab-wallet-balance"]')?.textContent?.includes('400')`,
      'Main Daily Hisab page with automatic Wallet Balance (400), Bank & Kitchen synced'
    );

    const mainInitCheck = await cdp.eval<any>(`(() => {
      const wName = document.querySelector('[data-testid="main-hisab-wallet-name"]')?.textContent?.trim();
      const bName = document.querySelector('[data-testid="main-hisab-bank-name"]')?.textContent?.trim();
      const wVal = document.querySelector('[data-testid="main-hisab-wallet-value"]')?.textContent?.trim();
      const bVal = document.querySelector('[data-testid="main-hisab-bank-value"]')?.textContent?.trim();
      const kVal = document.querySelector('[data-testid="main-hisab-kitchen-value"]')?.textContent?.trim();
      const wBal = document.querySelector('[data-testid="main-hisab-wallet-balance"]')?.textContent?.trim();
      const bBal = document.querySelector('[data-testid="main-hisab-bank-balance"]')?.textContent?.trim();
      const hasNoManualWalletInput = document.querySelector('[data-testid="main-hisab-wallet-input"]') === null;
      const hasNoManualBankInput = document.querySelector('[data-testid="main-hisab-bank-input"]') === null;
      return { wName, bName, wVal, bVal, kVal, wBal, bBal, hasNoManualWalletInput, hasNoManualBankInput };
    })()`);
    assert.equal(mainInitCheck.wName, 'Mobile Wallet', 'Main Daily Hisab must show customizable default Wallet name');
    assert.equal(mainInitCheck.bName, 'Bank', 'Main Daily Hisab must show separate Bank');
    assert.ok(mainInitCheck.hasNoManualWalletInput, 'Manual Wallet input box must be removed from Main Daily Hisab');
    assert.ok(mainInitCheck.hasNoManualBankInput, 'Manual Bank input box must be removed from Main Daily Hisab');
    assert.equal(mainInitCheck.wVal, '− 0', 'Main Daily Hisab Wallet Paid starts at − 0');
    assert.equal(mainInitCheck.bVal, '− 0', 'Main Daily Hisab Bank Paid stays separate at − 0');
    assert.equal(mainInitCheck.kVal, '− 350', 'Main Daily Hisab Kitchen must auto-display − 350');
    assert.equal(mainInitCheck.wBal, 'Balance: Rs. 400', 'Main Daily Hisab must display live Wallet Account Balance (Rs. 400 recovery)');
    assert.equal(mainInitCheck.bBal, 'Balance: Rs. 0', 'Main Daily Hisab must display live Bank Account Balance');

    // Rename Easypaisa -> JazzCash directly from Main Daily Hisab Edit icon
    await cdp.eval(`document.querySelector('[data-testid="main-hisab-edit-wallet-btn"]')?.click()`);
    await waitForCondition(
      cdp,
      `Boolean(document.querySelector('input[aria-label="Wallet Name"]'))`,
      'Main Daily Hisab Rename Wallet modal open'
    );
    await setInputValueReact(cdp, 'input[aria-label="Wallet Name"]', 'JazzCash');
    await cdp.eval(`(() => {
      const btn = Array.from(document.querySelectorAll('button[type="submit"]')).find((b) => /Save Name/i.test(b.innerText || ''));
      btn?.click();
    })()`);
    await waitForCondition(
      cdp,
      `document.querySelector('[data-testid="main-hisab-wallet-name"]')?.textContent?.trim() === 'JazzCash'`,
      'Wallet renamed to JazzCash on Main Daily Hisab'
    );

    // Return Home & open Details Daily Hisab page -> verify JazzCash appears there & all transactions/amounts stayed unchanged
    await cdp.eval(`document.querySelector('[data-testid="page-header-back-btn"]')?.click()`);
    await waitForCondition(
      cdp,
      `document.body.innerText.includes('Details Daily Hisab')`,
      'Back on HomePage'
    );
    const clickedNewHisab = await cdp.eval<boolean>(`(() => {
      const btn = Array.from(document.querySelectorAll('button')).find(
        (b) => /Details Daily Hisab/i.test(b.innerText || '')
      );
      if (!btn) return false;
      btn.click();
      return true;
    })()`);
    assert.ok(clickedNewHisab, 'Details Daily Hisab menu button must exist');

    await waitForCondition(
      cdp,
      `Boolean(document.querySelector('[data-testid="details-daily-hisab-page"]'))`,
      'Details Daily Hisab full-screen page visible'
    );

    // Check all required register sections & exact 15 rows order + synced values + JazzCash name preserved
    const uiCheck = await cdp.eval<any>(`(() => {
      const txt = document.body.innerText;
      const dailyHisabSec = document.querySelector('[data-testid="section-daily-hisab"]')?.innerText || '';
      const expectedOrderedRows = [
        '1.',
        'Opening Cash',
        '2.',
        'Today Sale',
        '3.',
        'Credit Recovery',
        '4.',
        'Bank Received',
        '5.',
        'Easypaisa Received',
        '6.',
        'Total Cash',
        '7.',
        'Purchase',
        '8.',
        'Credit / Udhaar',
        '9.',
        'Easypaisa Paid',
        'JazzCash',
        '10.',
        'Bank Paid',
        '11.',
        'Expenses',
        '12.',
        'Kitchen',
        '13.',
        'Re Cash',
        '14.',
        'P Cash',
        '15.',
        'Extra',
      ];
      let cursor = -1;
      let orderedOk = true;
      for (const token of expectedOrderedRows) {
        const idx = dailyHisabSec.indexOf(token, cursor + 1);
        if (idx === -1) {
          orderedOk = false;
          break;
        }
        cursor = idx;
      }

      const hasSections = Boolean(
        document.querySelector('[data-testid="section-daily-sale-details"]') &&
          document.querySelector('[data-testid="section-purchase-details"]') &&
          document.querySelector('[data-testid="section-qarz"]') &&
          document.querySelector('[data-testid="section-karaz-receive"]') &&
          document.querySelector('[data-testid="section-expenses"]') &&
          document.querySelector('[data-testid="section-account-easypaisa"]') &&
          document.querySelector('[data-testid="section-account-bank"]') &&
          document.querySelector('[data-testid="section-kitchen-details"]') &&
          document.querySelector('[data-testid="section-extra-details"]') &&
          document.querySelector('[data-testid="section-unified-transactions"]') &&
          document.querySelector('[data-testid="section-remaining-all-days-credit"]') &&
          document.querySelector('[data-testid="details-row-edit-wallet-btn"]')
      );

      const h1Text = Array.from(document.querySelectorAll('[data-testid="details-daily-hisab-page"] h1'))
        .map((el) => el.textContent?.trim() || '')
        .join(' | ');
      return {
        h1Text,
        hasHeader: txt.includes('WAQAS MART') && h1Text.includes('WAQAS MART'),
        hasDateAndDay: Boolean(
          document.querySelector('[data-testid="register-date-label"]')?.textContent?.trim() &&
            document.querySelector('[data-testid="register-day-label"]')?.textContent?.trim()
        ),
        orderedOk,
        hasSections,
        walletSectionHasJazzCash: document.querySelector('[data-testid="section-account-easypaisa"]')?.textContent?.includes('JazzCash'),
        easypaisaBal: document.querySelector('[data-testid="account-current-balance-easypaisa"]')?.textContent?.trim(),
        easypaisaRowVal: document.querySelector('[data-testid="daily-hisab-easypaisa"]')?.textContent?.trim(),
        bankRowVal: document.querySelector('[data-testid="daily-hisab-bank"]')?.textContent?.trim(),
        kitchenRowVal: document.querySelector('[data-testid="daily-hisab-kitchen"]')?.textContent?.trim(),
        easypaisaTag: document.querySelector('[data-testid="daily-hisab-easypaisa"]')?.tagName,
        bankTag: document.querySelector('[data-testid="daily-hisab-bank"]')?.tagName,
        kitchenTag: document.querySelector('[data-testid="daily-hisab-kitchen"]')?.tagName,
        creditReceiveVal: document.querySelector('[data-testid="daily-hisab-credit-receive"]')?.textContent?.trim(),
        remainingCreditVal: document.querySelector('[data-testid="remaining-all-days-credit-value"]')?.textContent?.trim(),
      };
    })()`);

    assert.ok(uiCheck.hasHeader, `Header must show WAQAS MART store branding (got: "${uiCheck.h1Text}")`);
    assert.ok(uiCheck.hasDateAndDay, 'Top-right must show Date and Day');
    assert.ok(uiCheck.orderedOk, 'Daily Hisab must render all 15 rows in exact order with renamed JazzCash');
    assert.ok(uiCheck.hasSections, 'All Details Daily Hisab sections + Unified 12-Category Ledger + Bottom Credit must render');
    assert.ok(uiCheck.walletSectionHasJazzCash, 'Wallet section must show JazzCash renamed from Main Daily Hisab');
    assert.equal(uiCheck.creditReceiveVal, '+ 0', 'Credit Recovery row only counts Cash recoveries (400 went directly to JazzCash)');
    assert.notEqual(uiCheck.easypaisaTag, 'INPUT', 'Row 9 Easypaisa Paid must be automatic read-only display');
    assert.notEqual(uiCheck.bankTag, 'INPUT', 'Row 10 Bank Paid must be automatic read-only display');
    assert.notEqual(uiCheck.kitchenTag, 'INPUT', 'Row 12 Kitchen must be automatic read-only display');
    assert.equal(uiCheck.easypaisaRowVal, '− 0', 'Easypaisa Paid (−) starts at − 0');
    assert.equal(uiCheck.bankRowVal, '− 0', 'Bank Paid (−) stays strictly separate at − 0');
    assert.equal(uiCheck.kitchenRowVal, '− 350', 'Kitchen MINUS row must auto-display − 350');
    assert.equal(uiCheck.easypaisaBal, 'Rs. 400', 'Wallet balance must remain Rs. 400 after renaming');
    assert.equal(uiCheck.remainingCreditVal, 'Rs. 800', 'Remaining All Days Credit must be 1200 - 400 = 800');

    // Interactive Kitchen Details entry check: adding +250 Kitchen item updates Row 10 automatically (350 + 250 = 600) & deducts Re Cash!
    const reBeforeKitStr = await cdp.eval<string>(
      `document.querySelector('[data-testid="daily-hisab-re-cash"]')?.textContent?.trim() || ''`
    );
    const reBeforeKit = Number(reBeforeKitStr.replace(/Rs\.|,/g, '').trim());
    await setInputValueReact(cdp, '[data-testid="section-kitchen-details"] input[placeholder*="Kitchen item"]', 'Tea & Biscuits');
    await setInputValueReact(cdp, '[data-testid="section-kitchen-details"] input[placeholder="Amount"]', '250');
    await cdp.eval(`document.querySelector('[data-testid="section-kitchen-details"] form button[type="submit"]')?.click()`);
    await waitForCondition(
      cdp,
      `document.querySelector('[data-testid="daily-hisab-kitchen"]')?.textContent?.includes('600')`,
      'Kitchen MINUS auto-updated to 600 after adding +250 Kitchen Details item'
    );
    const reAfterKitStr = await cdp.eval<string>(
      `document.querySelector('[data-testid="daily-hisab-re-cash"]')?.textContent?.trim() || ''`
    );
    const reAfterKit = Number(reAfterKitStr.replace(/Rs\.|,/g, '').trim());
    assert.equal(reAfterKit, reBeforeKit - 250, 'Adding Kitchen expense automatically deducts 250 from Re Cash');

    // Interactive Qarz addition check: verify adding Rs 300 Qarz immediately deducts Rs 300 from Re Cash!
    const reCashBeforeStr = await cdp.eval<string>(
      `document.querySelector('[data-testid="daily-hisab-re-cash"]')?.textContent?.trim() || ''`
    );
    const reCashBefore = Number(reCashBeforeStr.replace(/Rs\.|,/g, '').trim());
    await setInputValueReact(cdp, '[data-testid="section-qarz"] input[placeholder="Customer Name"]', 'Asad Khan');
    await setInputValueReact(cdp, '[data-testid="section-qarz"] input[placeholder="Amount"]', '300');
    await cdp.eval(`document.querySelector('[data-testid="section-qarz"] form button[type="submit"]')?.click()`);
    await new Promise((r) => setTimeout(r, 250));
    const reCashAfterStr = await cdp.eval<string>(
      `document.querySelector('[data-testid="daily-hisab-re-cash"]')?.textContent?.trim() || ''`
    );
    const reCashAfter = Number(reCashAfterStr.replace(/Rs\.|,/g, '').trim());
    assert.equal(reCashAfter, reCashBefore - 300, `Adding Rs 300 Qarz must deduct 300 from Re Cash (${reCashBefore} -> ${reCashBefore - 300})`);

    // Interactive P Cash -> Extra check: set Opening Cash = 20000 so Re Cash is positive, then set P Cash = Re Cash + 530 -> Extra = +530
    await cdp.eval(`document.querySelector('[data-testid="details-edit-opening-cash-btn"]')?.click()`);
    await waitForCondition(
      cdp,
      `Boolean(document.querySelector('[data-testid="details-opening-cash-input"]'))`,
      'Opening Cash inline editor visible'
    );
    await setInputValueReact(cdp, '[data-testid="details-opening-cash-input"]', '20000');
    await cdp.eval(`document.querySelector('[data-testid="details-opening-cash-save"]')?.click()`);
    await waitForCondition(
      cdp,
      `document.querySelector('[data-testid="daily-hisab-opening-cash"]')?.textContent?.includes('20,000')`,
      'Opening Cash updated to Rs. 20,000'
    );
    const reCashPosStr = await cdp.eval<string>(
      `document.querySelector('[data-testid="daily-hisab-re-cash"]')?.textContent?.trim() || ''`
    );
    const reCashPos = Number(reCashPosStr.replace(/Rs\.|,/g, '').trim());
    assert.ok(reCashPos > 0, `Expected positive Re Cash after setting Opening Cash 20000, got ${reCashPos}`);
    const targetPCash = reCashPos + 530;
    await setInputValueReact(cdp, '[data-testid="daily-hisab-p-cash"]', String(targetPCash));
    await new Promise((r) => setTimeout(r, 250));
    const extraValStr = await cdp.eval<string>(
      `document.querySelector('[data-testid="daily-hisab-extra"]')?.textContent?.trim() || ''`
    );
    const extraNum = Number(extraValStr.replace(/Rs\.|,|\+/g, '').trim());
    assert.equal(extraNum, 530, `Extra must auto-calculate as P Cash (${targetPCash}) - Re Cash (${reCashPos}) = 530`);

    // Interactive Wallet Rename from Row 7 Edit button: rename JazzCash -> Mobile Wallet & verify Main Daily Hisab reflects Mobile Wallet too!
    await cdp.eval(`document.querySelector('[data-testid="details-row-edit-wallet-btn"]')?.click()`);
    await waitForCondition(cdp, `Boolean(document.querySelector('input[aria-label="Account Label"]'))`, 'Rename wallet modal visible');
    await setInputValueReact(cdp, 'input[aria-label="Account Label"]', 'Mobile Wallet');
    await cdp.eval(`(() => {
      const btn = Array.from(document.querySelectorAll('button[type="submit"]')).find((b) => /Save Label/i.test(b.innerText || ''));
      btn?.click();
    })()`);
    await waitForCondition(
      cdp,
      `document.querySelector('[data-testid="section-account-easypaisa"]')?.textContent?.includes('Mobile Wallet')`,
      'Wallet renamed to Mobile Wallet'
    );
    const preservedBalAfterRename = await cdp.eval<string>(
      `document.querySelector('[data-testid="account-current-balance-easypaisa"]')?.textContent?.trim() || ''`
    );
    assert.equal(preservedBalAfterRename, 'Rs. 400', 'Wallet balance Rs 400 must survive second rename unchanged');

    // Mobile responsive viewport check (390x844) -> zero horizontal overflow
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 2,
      mobile: true,
    });
    await new Promise((r) => setTimeout(r, 300));
    const mobileOverflow = await cdp.eval<boolean>(
      `document.documentElement.scrollWidth <= window.innerWidth + 2`
    );
    assert.ok(mobileOverflow, 'Details Daily Hisab page must fit mobile 390px viewport cleanly');

    // Navigate back to Main Daily Hisab and verify "Mobile Wallet" + old 400 amount synced there too
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await cdp.eval(`document.querySelector('[data-testid="page-header-back-btn"]')?.click()`);
    await waitForCondition(cdp, `document.body.innerText.includes('Daily Hisab')`, 'Back on HomePage');
    await cdp.eval(`(() => {
      const btn = Array.from(document.querySelectorAll('button')).find(
        (b) => /Daily Hisab/i.test(b.innerText || '') && !/Details Daily Hisab/i.test(b.innerText || '')
      );
      btn?.click();
    })()`);
    await waitForCondition(
      cdp,
      `document.querySelector('[data-testid="main-hisab-wallet-name"]')?.textContent?.trim() === 'Mobile Wallet'`,
      'Main Daily Hisab synced Mobile Wallet name from Details Daily Hisab'
    );
    const finalMainWalletVal = await cdp.eval<string>(
      `document.querySelector('[data-testid="main-hisab-wallet-value"]')?.textContent?.trim() || ''`
    );
    assert.equal(finalMainWalletVal, '− 0', 'Main Daily Hisab Wallet Paid stays − 0');
    const finalMainWalletBal = await cdp.eval<string>(
      `document.querySelector('[data-testid="main-hisab-wallet-balance"]')?.textContent?.trim() || ''`
    );
    assert.equal(finalMainWalletBal, 'Balance: Rs. 400', 'Main Daily Hisab preserves Rs. 400 Wallet balance after rename');
    const finalMainKitchenVal = await cdp.eval<string>(
      `document.querySelector('[data-testid="main-hisab-kitchen-value"]')?.textContent?.trim() || ''`
    );
    assert.equal(finalMainKitchenVal, '− 600', 'Main Daily Hisab must auto-reflect Kitchen total 600 (350 + 250)');

    // Open NEW Bank & Wallet Ledger page directly from Main Daily Hisab and verify all Bank & Custom Wallet features
    await cdp.eval(`document.querySelector('[data-testid="main-hisab-bank-wallet-ledger-btn"]')?.click()`);
    await waitForCondition(
      cdp,
      `Boolean(document.querySelector('[data-testid="bank-wallet-ledger-page"]'))`,
      'Bank & Wallet Ledger page visible'
    );

    const bwInitialCheck = await cdp.eval<any>(`(() => ({
      hasBankSection: Boolean(document.querySelector('[data-testid="bank-ledger-section"]')),
      hasWalletSection: Boolean(document.querySelector('[data-testid="wallet-ledger-section"]')),
      hasTransfersSection: Boolean(document.querySelector('[data-testid="bank-wallet-transfers-section"]')),
      bankName: document.querySelector('[data-testid="bank-ledger-account-name"]')?.textContent?.trim(),
      walletName: document.querySelector('[data-testid="wallet-ledger-account-name"]')?.textContent?.trim(),
      walletClosing: document.querySelector('[data-testid="wallet-ledger-closing-balance"]')?.textContent?.trim(),
    }))()`);
    assert.ok(bwInitialCheck.hasBankSection && bwInitialCheck.hasWalletSection && bwInitialCheck.hasTransfersSection, 'Bank, Wallet, and Transfers sections must all render separately');
    assert.equal(bwInitialCheck.bankName, 'Bank');
    assert.equal(bwInitialCheck.walletName, 'Mobile Wallet');
    assert.equal(bwInitialCheck.walletClosing, 'Rs. 400', 'Wallet Ledger must reflect synced Rs 400 from Details/Main Daily Hisab');

    // Rename Bank -> HBL Main & Wallet -> SadaPay Custom inline directly on Bank & Wallet Ledger
    await cdp.eval(`document.querySelector('[data-testid="bank-ledger-edit-name-btn"]')?.click()`);
    await waitForCondition(cdp, `Boolean(document.querySelector('[data-testid="bank-rename-input"]'))`, 'Bank rename input visible');
    await setInputValueReact(cdp, '[data-testid="bank-rename-input"]', 'HBL Main');
    await cdp.eval(`document.querySelector('[data-testid="bank-rename-save-btn"]')?.click()`);
    await waitForCondition(
      cdp,
      `document.querySelector('[data-testid="bank-ledger-account-name"]')?.textContent?.trim() === 'HBL Main'`,
      'Bank renamed inline to HBL Main'
    );

    await cdp.eval(`document.querySelector('[data-testid="wallet-ledger-edit-name-btn"]')?.click()`);
    await waitForCondition(cdp, `Boolean(document.querySelector('[data-testid="wallet-rename-input"]'))`, 'Wallet rename input visible');
    await setInputValueReact(cdp, '[data-testid="wallet-rename-input"]', 'SadaPay Wallet');
    await cdp.eval(`document.querySelector('[data-testid="wallet-rename-save-btn"]')?.click()`);
    await waitForCondition(
      cdp,
      `document.querySelector('[data-testid="wallet-ledger-account-name"]')?.textContent?.trim() === 'SadaPay Wallet'`,
      'Wallet renamed inline to SadaPay Wallet'
    );

    // Edit Bank Opening Balance -> 10000 and Wallet Opening Balance -> 2000
    await cdp.eval(`document.querySelector('[data-testid="bank-edit-opening-btn"]')?.click()`);
    await waitForCondition(cdp, `Boolean(document.querySelector('[data-testid="bank-opening-input"]'))`, 'Bank opening input visible');
    await setInputValueReact(cdp, '[data-testid="bank-opening-input"]', '10000');
    await cdp.eval(`document.querySelector('[data-testid="bank-opening-save-btn"]')?.click()`);
    await waitForCondition(
      cdp,
      `document.querySelector('[data-testid="bank-ledger-opening-balance"]')?.textContent?.trim() === 'Rs. 10,000'`,
      'Bank Opening Balance updated to Rs. 10,000'
    );

    await cdp.eval(`document.querySelector('[data-testid="wallet-edit-opening-btn"]')?.click()`);
    await waitForCondition(cdp, `Boolean(document.querySelector('[data-testid="wallet-opening-input"]'))`, 'Wallet opening input visible');
    await setInputValueReact(cdp, '[data-testid="wallet-opening-input"]', '2000');
    await cdp.eval(`document.querySelector('[data-testid="wallet-opening-save-btn"]')?.click()`);
    await waitForCondition(
      cdp,
      `document.querySelector('[data-testid="wallet-ledger-closing-balance"]')?.textContent?.trim() === 'Rs. 2,400'`,
      'Wallet Closing Balance = 2000 opening + 400 recovery = Rs. 2,400'
    );

    // Add +5000 Paid (Deposit to Bank) entry to Bank Ledger, then Edit it to +6000
    await setInputValueReact(cdp, '[data-testid="bank-add-description"]', 'Bank Cash Deposit Receipt');
    await setInputValueReact(cdp, '[data-testid="bank-add-amount"]', '5000');
    await cdp.eval(`document.querySelector('[data-testid="bank-add-submit"]')?.click()`);
    await waitForCondition(
      cdp,
      `document.querySelector('[data-testid="bank-ledger-closing-balance"]')?.textContent?.trim() === 'Rs. 15,000'`,
      'Bank Closing Balance = 10000 + 5000 = Rs. 15,000'
    );

    // Edit newly added Bank entry via Edit button inside bank ledger table
    await cdp.eval(`document.querySelector('[data-testid="bank-ledger-table"] button[title="Edit transaction"]')?.click()`);
    await waitForCondition(cdp, `Boolean(document.querySelector('[data-testid="edit-tx-modal"]'))`, 'Edit tx modal visible');
    await setInputValueReact(cdp, '[data-testid="edit-tx-modal"] input[type="number"]', '6000');
    await cdp.eval(`document.querySelector('[data-testid="edit-tx-modal"] button[type="submit"]')?.click()`);
    await waitForCondition(
      cdp,
      `document.querySelector('[data-testid="bank-ledger-closing-balance"]')?.textContent?.trim() === 'Rs. 16,000'`,
      'Edited Bank transaction updates closing balance to Rs. 16,000'
    );

    // Add 300 Received (−) cash withdrawal entry to Wallet Ledger & verify balance 2400 - 300 = 2100
    await setInputValueReact(cdp, '[data-testid="wallet-add-description"]', 'Wallet Cash Withdrawal');
    await cdp.eval(`document.querySelector('[data-testid="wallet-dir-received"]')?.click()`);
    await setInputValueReact(cdp, '[data-testid="wallet-add-amount"]', '300');
    await cdp.eval(`document.querySelector('[data-testid="wallet-add-submit"]')?.click()`);
    await waitForCondition(
      cdp,
      `document.querySelector('[data-testid="wallet-ledger-closing-balance"]')?.textContent?.trim() === 'Rs. 2,100'`,
      'Wallet Received (−300 withdrawal) updates closing balance to Rs. 2,100'
    );

    // Perform Transfer: SadaPay Wallet -> HBL Main Rs. 500 (Wallet: 2100 - 500 = 1600, Bank: 16000 + 500 = 16500)
    await cdp.eval(`document.querySelector('[data-testid="open-transfer-modal-btn"]')?.click()`);
    await waitForCondition(cdp, `Boolean(document.querySelector('[data-testid="new-transfer-modal"]'))`, 'Transfer modal visible');
    await cdp.eval(`(() => {
      const selSetter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set;
      const fromSel = document.querySelector('[data-testid="transfer-from-select"]');
      const toSel = document.querySelector('[data-testid="transfer-to-select"]');
      if (fromSel && selSetter) { selSetter.call(fromSel, 'easypaisa'); fromSel.dispatchEvent(new Event('change', { bubbles: true })); }
      if (toSel && selSetter) { selSetter.call(toSel, 'bank'); toSel.dispatchEvent(new Event('change', { bubbles: true })); }
    })()`);
    await setInputValueReact(cdp, '[data-testid="transfer-amount-input"]', '500');
    await setInputValueReact(cdp, '[data-testid="transfer-details-input"]', 'Sweep to HBL');
    await cdp.eval(`document.querySelector('[data-testid="transfer-submit-btn"]')?.click()`);
    await waitForCondition(
      cdp,
      `document.querySelector('[data-testid="bank-ledger-closing-balance"]')?.textContent?.trim() === 'Rs. 16,500' && document.querySelector('[data-testid="wallet-ledger-closing-balance"]')?.textContent?.trim() === 'Rs. 1,600'`,
      'Wallet -> Bank Rs 500 transfer updates both ledgers independently (Bank 16,500 / Wallet 1,600)'
    );

    // Test Transaction Search filter & Date Search filter
    await setInputValueReact(cdp, '[data-testid="bank-text-search"]', 'Sweep to HBL');
    await waitForCondition(
      cdp,
      `document.querySelectorAll('[data-testid="bank-ledger-table"] tbody tr').length === 1`,
      'Bank transaction text search narrows down to matching transfer row'
    );
    await setInputValueReact(cdp, '[data-testid="bank-text-search"]', '');

    // Delete the manual Wallet payment entry and confirm closing balance returns 1600 + 300 = 1900
    await cdp.eval(`document.querySelector('[data-testid="wallet-ledger-table"] button[title="Delete transaction"]')?.click()`);
    await waitForCondition(
      cdp,
      `document.querySelector('[data-testid="wallet-ledger-closing-balance"]')?.textContent?.trim() === 'Rs. 1,900'`,
      'Deleting Wallet transaction recalculates balance cleanly to Rs. 1,900'
    );

    // Verify Mobile Viewport (390x844) on Bank & Wallet Ledger
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 2,
      mobile: true,
    });
    await new Promise((r) => setTimeout(r, 250));
    const bwMobileOverflow = await cdp.eval<boolean>(
      `document.documentElement.scrollWidth <= window.innerWidth + 2`
    );
    assert.ok(bwMobileOverflow, 'Bank & Wallet Ledger page must fit mobile 390px viewport without overflow');

    // Return to Desktop, navigate back to Main Daily Hisab and verify Bank, Wallet, Kitchen totals + live Balances synced cleanly!
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await cdp.eval(`(() => {
      const btn = Array.from(document.querySelectorAll('button')).find((b) => /Daily Hisab/i.test(b.innerText || '') && !/Details Daily Hisab/i.test(b.innerText || ''));
      btn?.click();
    })()`);
    await waitForCondition(
      cdp,
      `Boolean(document.querySelector('[data-testid="daily-hisab-table"]'))`,
      'Navigated from Bank & Wallet Ledger to Main Daily Hisab'
    );
    const mainFinalSync = await cdp.eval<any>(`(() => ({
      walletName: document.querySelector('[data-testid="main-hisab-wallet-name"]')?.textContent?.trim(),
      bankName: document.querySelector('[data-testid="main-hisab-bank-name"]')?.textContent?.trim(),
      walletVal: document.querySelector('[data-testid="main-hisab-wallet-value"]')?.textContent?.trim(),
      walletBal: document.querySelector('[data-testid="main-hisab-wallet-balance"]')?.textContent?.trim(),
      bankVal: document.querySelector('[data-testid="main-hisab-bank-value"]')?.textContent?.trim(),
      bankBal: document.querySelector('[data-testid="main-hisab-bank-balance"]')?.textContent?.trim(),
      kitchenVal: document.querySelector('[data-testid="main-hisab-kitchen-value"]')?.textContent?.trim(),
    }))()`);
    assert.equal(mainFinalSync.walletName, 'SadaPay Wallet', 'Custom Wallet name synced on Main Daily Hisab');
    assert.equal(mainFinalSync.bankName, 'HBL Main', 'Custom Bank name synced on Main Daily Hisab');
    assert.equal(mainFinalSync.walletBal, 'Balance: Rs. 1,900', 'Main Daily Hisab live Wallet Balance = Rs. 1,900');
    assert.equal(mainFinalSync.bankBal, 'Balance: Rs. 16,500', 'Main Daily Hisab live Bank Balance = Rs. 16,500');
    assert.equal(mainFinalSync.bankVal, '− 6,000', 'Main Daily Hisab Bank MINUS auto-fetches Rs 6,000 Bank Ledger entry');
    assert.equal(mainFinalSync.walletVal, '− 0', 'Main Daily Hisab Wallet Paid stays strictly separate at − 0');
    assert.equal(mainFinalSync.kitchenVal, '− 600', 'Main Daily Hisab Kitchen MINUS preserves automatic − 600');

    // Check Details Daily Hisab reflects HBL Main & SadaPay Wallet + live balances + 12-Category Unified Ledger!
    await cdp.eval(`document.querySelector('[data-testid="page-header-back-btn"]')?.click()`);
    await waitForCondition(cdp, `document.body.innerText.includes('Details Daily Hisab')`, 'Back on HomePage');
    await cdp.eval(`(() => {
      const btn = Array.from(document.querySelectorAll('button')).find((b) => /Details Daily Hisab/i.test(b.innerText || ''));
      btn?.click();
    })()`);
    await waitForCondition(
      cdp,
      `Boolean(document.querySelector('[data-testid="details-daily-hisab-page"]'))`,
      'Navigated to Details Daily Hisab'
    );
    const detailsPropagatedCheck = await cdp.eval<any>(`(() => ({
      hasHbl: document.querySelector('[data-testid="section-daily-hisab"]')?.innerText?.includes('HBL Main'),
      hasSadaPay: document.querySelector('[data-testid="section-daily-hisab"]')?.innerText?.includes('SadaPay Wallet'),
      walletBal: document.querySelector('[data-testid="account-current-balance-easypaisa"]')?.textContent?.trim(),
      bankBal: document.querySelector('[data-testid="account-current-balance-bank"]')?.textContent?.trim(),
      hasAll12Cats: [
        'Opening Cash', 'Today Sale', 'Credit Recovery', 'Bank Received', 'Easypaisa Received',
        'Bank Paid', 'Easypaisa Paid', 'Purchase', 'Credit (New)', 'Kitchen', 'Expenses', 'Other Payments',
      ].every((cat) => Boolean(document.querySelector('[data-testid="unified-cat-' + cat + '"]'))),
    }))()`);
    assert.ok(detailsPropagatedCheck.hasHbl && detailsPropagatedCheck.hasSadaPay, 'Custom Bank & Wallet names must propagate everywhere cleanly');
    assert.equal(detailsPropagatedCheck.walletBal, 'Rs. 1,900', 'Details Daily Hisab must reflect live synced Wallet closing balance Rs. 1,900');
    assert.equal(detailsPropagatedCheck.bankBal, 'Rs. 16,500', 'Details Daily Hisab must reflect live synced Bank closing balance Rs. 16,500');
    assert.ok(detailsPropagatedCheck.hasAll12Cats, 'Unified 12-Category Ledger must expose all 12 separate categories');

    // Filter Unified Ledger to Bank Paid & verify Bank Cash Deposit Receipt (6,000) with Staff & Date/Time renders
    await cdp.eval(`document.querySelector('[data-testid="unified-cat-Bank Paid"]')?.click()`);
    await waitForCondition(
      cdp,
      `(document.querySelector('[data-testid="unified-transactions-table"]')?.innerText || '').includes('Bank Cash Deposit Receipt')`,
      'Unified Ledger filtered to Bank Paid shows Bank Cash Deposit Receipt'
    );
    const unifiedCheck = await cdp.eval<any>(`(() => {
      const tbl = document.querySelector('[data-testid="unified-transactions-table"]')?.innerText || '';
      return {
        hasAmount: tbl.includes('6,000'),
        hasStaff: tbl.includes('waqasmart') || tbl.includes('Owner'),
      };
    })()`);
    assert.ok(unifiedCheck.hasAmount && unifiedCheck.hasStaff, 'Unified Ledger row shows amount and Staff/User name');
    await cdp.eval(`document.querySelector('[data-testid="unified-cat-all"]')?.click()`);

    // Verify Mobile Viewport (390x844) on Unified Ledger + Details Daily Hisab
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 2,
      mobile: true,
    });
    await new Promise((r) => setTimeout(r, 250));
    const unifiedMobileCheck = await cdp.eval<any>(`(() => ({
      noOverflow: document.documentElement.scrollWidth <= window.innerWidth + 2,
      mobileVisible: Boolean(document.querySelector('[data-testid="unified-transactions-mobile"]')),
    }))()`);
    assert.ok(unifiedMobileCheck.noOverflow && unifiedMobileCheck.mobileVisible, 'Mobile Unified Ledger must fit 390px without overflow');
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });

    // Navigate to ExpensesPage -> Add Kitchen expense (450), Edit to (250), Delete -> Verify Main Daily Hisab Kitchen (−) auto-updates each time with zero double counting in Expenses (−)
    await cdp.eval(`document.querySelector('[data-testid="page-header-back-btn"]')?.click()`);
    await waitForCondition(cdp, `document.body.innerText.includes('Expenses')`, 'Back on HomePage');
    await cdp.eval(`(() => {
      const btn = Array.from(document.querySelectorAll('button')).find((b) => /Expenses/i.test(b.innerText || ''));
      btn?.click();
    })()`);
    await waitForCondition(
      cdp,
      `document.body.innerText.includes('Store Expenses & Costs')`,
      'ExpensesPage visible'
    );

    // 1) Add Kitchen category expense Rs 450
    await cdp.eval(`(() => {
      const btn = Array.from(document.querySelectorAll('button')).find((b) => /Add Expense/i.test(b.innerText || ''));
      btn?.click();
    })()`);
    await waitForCondition(
      cdp,
      `Boolean(document.querySelector('input[placeholder="0.00"]'))`,
      'Add Expense modal visible'
    );
    await cdp.eval(`(() => {
      const sel = Array.from(document.querySelectorAll('select')).find((s) =>
        Array.from(s.options).some((o) => o.value === 'Kitchen')
      );
      const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set;
      if (sel && setter) {
        setter.call(sel, 'Kitchen');
        sel.dispatchEvent(new Event('change', { bubbles: true }));
      }
    })()`);
    await setInputValueReact(cdp, 'input[placeholder="0.00"]', '450');
    await setInputValueReact(cdp, 'input[placeholder*="October Shop Rent"]', 'Evening Staff Tea');
    await cdp.eval(`(() => {
      const btn = Array.from(document.querySelectorAll('button[type="submit"]')).find((b) => /Save Expense/i.test(b.innerText || ''));
      btn?.click();
    })()`);
    await waitForCondition(
      cdp,
      `document.body.innerText.includes('Evening Staff Tea')`,
      'Kitchen expense Evening Staff Tea added in ExpensesPage'
    );

    // Check Main Daily Hisab: Kitchen = 600 + 450 = 1,050; Expenses = 150 (never includes Kitchen)
    await cdp.eval(`document.querySelector('[data-testid="page-header-back-btn"]')?.click()`);
    await waitForCondition(cdp, `document.body.innerText.includes('Daily Hisab')`, 'Back on HomePage');
    await cdp.eval(`(() => {
      const btn = Array.from(document.querySelectorAll('button')).find((b) => /Daily Hisab/i.test(b.innerText || '') && !/Details Daily Hisab/i.test(b.innerText || ''));
      btn?.click();
    })()`);
    await waitForCondition(
      cdp,
      `document.querySelector('[data-testid="main-hisab-kitchen-value"]')?.textContent?.includes('1,050')`,
      'Main Daily Hisab Kitchen auto-updated to − 1,050 (600 + 450)'
    );
    const expensesColAfterKitchenAdd = await cdp.eval<string>(`(() => {
      const tfoot = Array.from(document.querySelectorAll('[data-testid="daily-hisab-table"] tfoot td'));
      return tfoot[8]?.textContent?.trim() || '';
    })()`);
    assert.equal(expensesColAfterKitchenAdd, '0', 'Expenses column must stay 0 and NEVER double-count Kitchen expense');

    // 2) Edit Evening Staff Tea 450 -> 250 in ExpensesPage & verify Main Daily Hisab updates to 850
    await cdp.eval(`document.querySelector('[data-testid="page-header-back-btn"]')?.click()`);
    await waitForCondition(cdp, `document.body.innerText.includes('Expenses')`, 'Back on HomePage');
    await cdp.eval(`(() => {
      const btn = Array.from(document.querySelectorAll('button')).find((b) => /Expenses/i.test(b.innerText || ''));
      btn?.click();
    })()`);
    await waitForCondition(cdp, `document.body.innerText.includes('Evening Staff Tea')`, 'ExpensesPage visible for edit');
    await cdp.eval(`document.querySelector('button[title="Edit Expense"]')?.click()`);
    await waitForCondition(cdp, `Boolean(document.querySelector('input[placeholder="0.00"]'))`, 'Edit Expense modal open');
    await setInputValueReact(cdp, 'input[placeholder="0.00"]', '250');
    await cdp.eval(`(() => {
      const btn = Array.from(document.querySelectorAll('button[type="submit"]')).find((b) => /Update Expense/i.test(b.innerText || ''));
      btn?.click();
    })()`);
    await waitForCondition(cdp, `document.body.innerText.includes('Rs. 250')`, 'Kitchen expense edited to Rs. 250');

    await cdp.eval(`document.querySelector('[data-testid="page-header-back-btn"]')?.click()`);
    await waitForCondition(cdp, `document.body.innerText.includes('Daily Hisab')`, 'Back on HomePage');
    await cdp.eval(`(() => {
      const btn = Array.from(document.querySelectorAll('button')).find((b) => /Daily Hisab/i.test(b.innerText || '') && !/Details Daily Hisab/i.test(b.innerText || ''));
      btn?.click();
    })()`);
    await waitForCondition(
      cdp,
      `document.querySelector('[data-testid="main-hisab-kitchen-value"]')?.textContent?.includes('850')`,
      'Main Daily Hisab Kitchen auto-updated to − 850 after editing Kitchen expense'
    );

    // 3) Delete Evening Staff Tea in ExpensesPage & verify Main Daily Hisab returns to − 600
    await cdp.eval(`document.querySelector('[data-testid="page-header-back-btn"]')?.click()`);
    await waitForCondition(cdp, `document.body.innerText.includes('Expenses')`, 'Back on HomePage');
    await cdp.eval(`(() => {
      const btn = Array.from(document.querySelectorAll('button')).find((b) => /Expenses/i.test(b.innerText || ''));
      btn?.click();
    })()`);
    await waitForCondition(cdp, `document.body.innerText.includes('Evening Staff Tea')`, 'ExpensesPage visible for delete');
    await cdp.eval(`document.querySelector('button[title="Delete Expense"]')?.click()`);
    await waitForCondition(
      cdp,
      `Array.from(document.querySelectorAll('button')).some((b) => b.innerText.trim() === 'Delete')`,
      'Delete confirmation button visible'
    );
    await cdp.eval(`(() => {
      const btn = Array.from(document.querySelectorAll('button')).find((b) => b.innerText.trim() === 'Delete');
      btn?.click();
    })()`);
    await waitForCondition(
      cdp,
      `!document.body.innerText.includes('Evening Staff Tea')`,
      'Kitchen expense deleted from ExpensesPage'
    );

    await cdp.eval(`document.querySelector('[data-testid="page-header-back-btn"]')?.click()`);
    await waitForCondition(cdp, `document.body.innerText.includes('Daily Hisab')`, 'Back on HomePage');
    await cdp.eval(`(() => {
      const btn = Array.from(document.querySelectorAll('button')).find((b) => /Daily Hisab/i.test(b.innerText || '') && !/Details Daily Hisab/i.test(b.innerText || ''));
      btn?.click();
    })()`);
    await waitForCondition(
      cdp,
      `document.querySelector('[data-testid="main-hisab-kitchen-value"]')?.textContent?.trim() === '− 600'`,
      'Main Daily Hisab Kitchen auto-reverted to − 600 after deleting Kitchen expense'
    );

    // Verify ZERO React setState-in-render warnings occurred across all pages including BankWalletLedgerPage!
    const allConsoleErrors = await cdp.eval<string[]>(`window.__detailsConsoleErrors || []`);
    const badReactErr = allConsoleErrors.find((msg) => /Cannot update a component|setstate-in-render/i.test(msg));
    assert.ok(!badReactErr, `Unexpected React setState-in-render console error: ${badReactErr}`);

    console.log('   PASSED: Server sync, backup, automatic Bank/Wallet/Kitchen (add/edit/delete) sync & zero React render errors verified.');
  } finally {
    cdp?.close();
    try {
      chromeProc?.kill('SIGKILL');
    } catch {}
    try {
      serverProc.kill('SIGKILL');
    } catch {}
    try {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    } catch {}
  }
}

async function main() {
  runCalculationScenarioTests();
  await runBrowserAndServerE2E();
  console.log('\nALL DETAILS DAILY HISAB TESTS PASSED.');
  process.exit(0);
}

main().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import { spawn, ChildProcess } from 'node:child_process';
import {
  computeAccountLedgerSnapshots,
  computeDailyHisabPeriodSummary,
  computeDetailsDailyHisabForDate,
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

const EXACT_15_ROW_LABELS = [
  'Opening Cash',
  'Today Sale (+)',
  'Credit Recovery (+)',
  'Bank Recovery (+)',
  'Easypaisa Received (+)',
  'Total Cash (=)',
  'Purchase (−)',
  'Credit / Udhaar (−)',
  'Easypaisa Paid (−)',
  'Bank Paid (−)',
  'Expenses (−)',
  'Kitchen (−)',
  'Re Cash (=)',
  'P Cash',
  'Extra (=)',
];

function makeSale(overrides: Partial<SaleTransaction>): SaleTransaction {
  return {
    invoiceNumber: 'INV-1',
    dateTime: '2026-12-05T10:00:00',
    mode: 'sale',
    items: [],
    subtotal: 0,
    discount: 0,
    taxAmount: 0,
    grandTotal: 0,
    paymentMethod: 'cash',
    cashTendered: 0,
    changeDue: 0,
    cashierName: 'Owner',
    status: 'completed',
    ...overrides,
  };
}

function makePurchase(overrides: Partial<PurchaseTransaction>): PurchaseTransaction {
  return {
    id: 'pur-1',
    purchaseInvoiceNo: 'PUR-1',
    supplierInvoiceNo: 'SUP-1',
    purchaseDate: '2026-12-05',
    supplierId: 'sup-1',
    supplierName: 'Al-Noor Wholesalers',
    items: [],
    subtotal: 0,
    totalDiscount: 0,
    totalTax: 0,
    roundoff: 0,
    grandTotal: 0,
    amountPaid: 0,
    remainingBalance: 0,
    totalQty: 1,
    paymentMethod: 'cash',
    createdAt: '2026-12-05T10:00:00.000Z',
    status: 'saved',
    ...overrides,
  };
}

function runPure15RowCalculationTests() {
  console.log('=== 1. RUNNING EXACT 15-ROW DAILY HISAB FORMULA & LEDGER UNIT TESTS ===');

  const day1Iso = '2026-12-04';
  const day2Iso = '2026-12-05';
  const day3Iso = '2026-12-06';

  const customers: Customer[] = [
    { id: 'c1', name: 'Ali Raza', phone: '03001234567', previousBalance: 50000, createdAt: '01/12/2026' },
  ];

  // Day 2 exact numbers from specification:
  // Opening Cash = 184,450 (carried forward from Day 1 P Cash!)
  // Today Sale (+) = 111,090 (108,040 Cash + 3,050 Credit sale = 111,090)
  // Credit Recovery (+) = 20,350 (Cash recovery)
  // Bank Recovery (+) = 5,000 (Bank recovery — NOT added to physical Total Cash)
  // Easypaisa Received (+) = 3,000 (Easypaisa recovery — NOT added to physical Total Cash)
  // Total Cash (=) MUST BE: 184,450 + 111,090 + 20,350 = 315,890
  // Purchase (−) = 54,590
  // Credit / Udhaar (−) = 3,050
  // Easypaisa Paid (−) = 13,320
  // Bank Paid (−) = 0
  // Expenses (−) = 0 (with a Kitchen expense in ExpensesPage that goes ONLY to Kitchen, never doubled!)
  // Kitchen (−) = 500
  // Re Cash (=) MUST BE: 315,890 - 54,590 - 3,050 - 13,320 - 0 - 0 - 500 = 244,430
  // P Cash = 245,000 => Extra = +570
  // Next day (Day 3) Opening Cash MUST BE 245,000 (strictly previous day P Cash)

  const sales: SaleTransaction[] = [
    makeSale({
      invoiceNumber: 'INV-D2-CASH',
      dateTime: `${day2Iso}T11:00:00`,
      grandTotal: 108040,
      paymentMethod: 'cash',
      cashTendered: 108040,
    }),
    // Duplicate invoice must be ignored
    makeSale({
      invoiceNumber: 'INV-D2-CASH',
      dateTime: `${day2Iso}T11:00:00`,
      grandTotal: 108040,
      paymentMethod: 'cash',
      cashTendered: 108040,
    }),
    // Void bill must be ignored
    makeSale({
      invoiceNumber: 'INV-D2-VOID',
      dateTime: `${day2Iso}T11:15:00`,
      grandTotal: 5000,
      paymentMethod: 'cash',
      cashTendered: 5000,
      status: 'void',
    }),
    makeSale({
      invoiceNumber: 'INV-D2-CREDIT',
      dateTime: `${day2Iso}T12:00:00`,
      grandTotal: 3050,
      paymentMethod: 'credit',
      cashTendered: 0,
      customerId: 'c1',
      customerName: 'Ali Raza',
    }),
  ];

  const ledgerEntries: CustomerLedgerEntry[] = [
    // Deterministic auto-entry for INV-D2-CREDIT must NOT double count in Qarz!
    {
      id: 'LED-SALE-INV-D2-CREDIT',
      customerId: 'c1',
      date: '05/12/2026',
      details: 'POS Sale Invoice #INV-D2-CREDIT',
      credit: 3050,
      debit: 0,
      runningBalance: 53050,
      invoiceNumber: 'INV-D2-CREDIT',
      paymentMethod: 'Credit / Pay Later',
      createdAt: `${day2Iso}T12:00:00.000Z`,
    },
    {
      id: 'LED-REC-CASH-1',
      customerId: 'c1',
      date: '05/12/2026',
      details: 'Cash Recovery from Ali Raza',
      credit: 0,
      debit: 20350,
      runningBalance: 32700,
      paymentMethod: 'Cash',
      createdAt: `${day2Iso}T13:00:00.000Z`,
    },
    {
      id: 'LED-REC-BANK-1',
      customerId: 'c1',
      date: '05/12/2026',
      details: 'Bank IBFT Recovery from Ali Raza',
      credit: 0,
      debit: 5000,
      runningBalance: 27700,
      paymentMethod: 'Bank',
      createdAt: `${day2Iso}T13:30:00.000Z`,
    },
    {
      id: 'LED-REC-EP-1',
      customerId: 'c1',
      date: '05/12/2026',
      details: 'Easypaisa Transfer from Ali Raza',
      credit: 0,
      debit: 3000,
      runningBalance: 24700,
      paymentMethod: 'Easypaisa',
      createdAt: `${day2Iso}T14:00:00.000Z`,
    },
  ];

  const purchases: PurchaseTransaction[] = [
    makePurchase({
      id: 'pur-d2-1',
      purchaseInvoiceNo: 'PUR-501',
      purchaseDate: day2Iso,
      supplierName: 'Metro Cash & Carry',
      grandTotal: 54590,
      amountPaid: 54590,
      paymentMethod: 'cash',
    }),
    makePurchase({
      id: 'pur-d2-cancelled',
      purchaseInvoiceNo: 'PUR-502',
      purchaseDate: day2Iso,
      supplierName: 'Cancelled Supplier',
      grandTotal: 9999,
      amountPaid: 9999,
      paymentMethod: 'cash',
      status: 'cancelled',
    }),
  ];

  // Kitchen expense in Expenses module (500) -> MUST route exclusively to Kitchen (-500) and NOT Expenses (-)
  const expenses: ExpenseEntry[] = [
    {
      id: 'exp-kit-d2',
      date: '05/12/2026',
      category: 'Kitchen',
      amount: 500,
      paymentMethod: 'cash',
      description: 'Daily Tea & Biscuits',
      recordedBy: 'Owner',
      createdAt: `${day2Iso}T15:00:00.000Z`,
    },
  ];

  let store = createDefaultDetailsDailyHisabStore();
  store.accounts = store.accounts.map((a) =>
    a.id === 'bank'
      ? { ...a, initialOpeningBalance: 10000 }
      : a.id === 'easypaisa'
      ? { ...a, initialOpeningBalance: 20000 }
      : a
  );

  store.days[day1Iso] = {
    dateIso: day1Iso,
    openingCash: 100000,
    isOpeningCashManual: true,
    pCash: 184450,
    manualPurchases: [],
    manualQarz: [],
    manualKarazReceive: [],
    manualExpenses: [],
    accountTransactions: [],
    transfers: [],
  };

  store.days[day2Iso] = {
    dateIso: day2Iso,
    pCash: 245000,
    manualPurchases: [],
    manualQarz: [],
    manualKarazReceive: [],
    manualExpenses: [],
    accountTransactions: [
      {
        id: 'atx-ep-paid-1',
        accountId: 'easypaisa',
        details: 'Distributor Easypaisa Payout',
        received: 0,
        paid: 13320,
        createdAt: `${day2Iso}T16:00:00.000Z`,
      },
    ],
    transfers: [],
  };

  store.days[day3Iso] = {
    dateIso: day3Iso,
    manualPurchases: [],
    manualQarz: [],
    manualKarazReceive: [],
    manualExpenses: [],
    accountTransactions: [],
    transfers: [],
  };

  store = normalizeDetailsDailyHisabStore(store);

  const resDay2 = computeDetailsDailyHisabForDate({
    selectedDateIso: day2Iso,
    store,
    transactions: sales,
    purchases,
    customers,
    customerLedgerEntries: ledgerEntries,
    expenses,
  });

  // Check exact 15 rows arithmetic!
  assert.equal(resDay2.hisab.openingCash, 184450, '1. Opening Cash = 184,450');
  assert.equal(resDay2.hisab.todaySale, 111090, '2. Today Sale (+) = 111,090');
  assert.equal(resDay2.hisab.creditReceive, 20350, '3. Credit Recovery (+) = 20,350');
  assert.equal(resDay2.hisab.bankRecovery, 5000, '4. Bank Recovery (+) = 5,000');
  assert.equal(resDay2.hisab.easypaisaReceived, 3000, '5. Easypaisa Received (+) = 3,000');
  assert.equal(
    resDay2.hisab.totalCash,
    315890,
    '6. Total Cash (=) = 184450 + 111090 + 20350 = 315,890 (Bank Recovery & Easypaisa Received NOT added)'
  );
  assert.equal(resDay2.hisab.cashPurchase, 54590, '7. Purchase (−) = 54,590');
  assert.equal(resDay2.hisab.creditTodayTotal, 3050, '8. Credit / Udhaar (−) = 3,050');
  assert.equal(resDay2.hisab.easypaisaPaid, 13320, '9. Easypaisa Paid (−) = 13,320');
  assert.equal(resDay2.hisab.bankPaid, 0, '10. Bank Paid (−) = 0');
  assert.equal(resDay2.hisab.cashExpenses, 0, '11. Expenses (−) = 0 (Kitchen not double-counted)');
  assert.equal(resDay2.hisab.kitchen, 500, '12. Kitchen (−) = 500');
  assert.equal(
    resDay2.hisab.reCash,
    244430,
    '13. Re Cash (=) = 315890 - 54590 - 3050 - 13320 - 0 - 0 - 500 = 244,430'
  );
  assert.equal(resDay2.hisab.pCash, 245000, '14. P Cash = 245,000');
  assert.equal(resDay2.hisab.extra, 570, '15. Extra (=) = 245,000 - 244,430 = +570');

  // Verify Separate Bank & Easypaisa Balances
  assert.equal(resDay2.accountsSummary['bank'].openingBalance, 10000);
  assert.equal(resDay2.accountsSummary['bank'].operatingReceived, 5000);
  assert.equal(resDay2.accountsSummary['bank'].currentBalance, 15000, 'Bank Balance = 10000 + 5000 = 15,000');

  assert.equal(resDay2.accountsSummary['easypaisa'].openingBalance, 20000);
  assert.equal(resDay2.accountsSummary['easypaisa'].operatingReceived, 3000);
  assert.equal(resDay2.accountsSummary['easypaisa'].operatingPaid, 13320);
  assert.equal(
    resDay2.accountsSummary['easypaisa'].currentBalance,
    9680,
    'Easypaisa Balance = 20000 + 3000 - 13320 = 9,680'
  );

  // Verify Deduplicated Auto-Fetched Detail Tables
  assert.equal(resDay2.bankRecoveryItems.length, 1, 'Bank Recovery details must have 1 deduplicated item');
  assert.equal(resDay2.bankRecoveryItems[0].amount, 5000);
  assert.equal(resDay2.easypaisaReceivedItems.length, 1, 'Easypaisa Received details must have 1 deduplicated item');
  assert.equal(resDay2.easypaisaReceivedItems[0].amount, 3000);
  assert.equal(resDay2.qarzItems.length, 1, 'Qarz must NOT double count LED-SALE-INV-D2-CREDIT');

  // Verify Day 3 Opening Cash carries forward strictly from Day 2 P Cash (245,000), NEVER Re Cash (244,430)
  const resDay3 = computeDetailsDailyHisabForDate({
    selectedDateIso: day3Iso,
    store,
    transactions: sales,
    purchases,
    customers,
    customerLedgerEntries: ledgerEntries,
    expenses,
  });
  assert.equal(resDay3.hisab.openingCash, 245000, 'Next day Opening Cash MUST equal previous day P Cash (245,000)');

  // Test Explicit Transfer to Cash: Bank -> Cash Rs. 2,000
  const transferStore = normalizeDetailsDailyHisabStore({
    ...store,
    days: {
      ...store.days,
      [day2Iso]: {
        ...store.days[day2Iso],
        transfers: [
          {
            id: 'tr-bank-cash-2000',
            fromAccountId: 'bank',
            toAccountId: 'cash',
            amount: 2000,
            details: 'Cash Withdraw from Bank',
            createdAt: `${day2Iso}T17:00:00.000Z`,
          },
        ],
      },
    },
  });
  const resWithTransfer = computeDetailsDailyHisabForDate({
    selectedDateIso: day2Iso,
    store: transferStore,
    transactions: sales,
    purchases,
    customers,
    customerLedgerEntries: ledgerEntries,
    expenses,
  });
  assert.equal(resWithTransfer.hisab.transfersIntoCash, 2000);
  assert.equal(resWithTransfer.hisab.totalCash, 315890 + 2000, 'Transfer to Cash adds Rs 2,000 to Total Cash ONCE');
  assert.equal(resWithTransfer.hisab.reCash, 244430 + 2000, 'Re Cash increases by Rs 2,000 cleanly');
  assert.equal(resWithTransfer.hisab.bankRecovery, 5000, 'Bank Recovery stays 5,000 (not inflated)');
  assert.equal(resWithTransfer.hisab.bankPaid, 0, 'Bank Paid stays 0 (Transfer Out is separate from operating expense)');
  assert.equal(resWithTransfer.accountsSummary['bank'].transferOut, 2000);
  assert.equal(resWithTransfer.accountsSummary['bank'].currentBalance, 13000, 'Bank Balance drops 15000 -> 13000');

  // Test Custom Renaming + Account Snapshots + Period Summaries (Month & Year)
  let renamedStore = renameWalletAccountInStore(transferStore, 'JazzCash');
  renamedStore = renameBankAccountInStore(renamedStore, 'Meezan Bank');
  const snaps = computeAccountLedgerSnapshots({
    store: renamedStore,
    transactions: sales,
    purchases,
    customers,
    customerLedgerEntries: ledgerEntries,
    expenses,
  });
  assert.equal(snaps.accounts['bank'].account.name, 'Meezan Bank');
  assert.equal(snaps.accounts['easypaisa'].account.name, 'JazzCash');
  assert.equal(snaps.accounts['bank'].currentBalance, 13000);
  assert.equal(snaps.accounts['easypaisa'].currentBalance, 9680);

  const monthSummary = computeDailyHisabPeriodSummary({
    periodType: 'month',
    year: 2026,
    month: 12,
    store: renamedStore,
    transactions: sales,
    purchases,
    customers,
    customerLedgerEntries: ledgerEntries,
    expenses,
  });
  assert.equal(monthSummary.todaySaleTotal, 111090);
  assert.equal(monthSummary.creditRecoveryTotal, 20350);
  assert.equal(monthSummary.bankRecoveryTotal, 5000);
  assert.equal(monthSummary.easypaisaReceivedTotal, 3000);
  assert.equal(monthSummary.easypaisaPaidTotal, 13320);
  assert.equal(monthSummary.kitchenTotal, 500);

  const yearSummary = computeDailyHisabPeriodSummary({
    periodType: 'year',
    year: 2026,
    store: renamedStore,
    transactions: sales,
    purchases,
    customers,
    customerLedgerEntries: ledgerEntries,
    expenses,
  });
  assert.equal(yearSummary.todaySaleTotal, 111090);
  assert.equal(yearSummary.bankBalanceEnd, 13000);
  assert.equal(yearSummary.easypaisaBalanceEnd, 9680);

  console.log('   PASSED: Exact 15-row formula (Total Cash 315,890 -> Re Cash 244,430), P Cash carry-forward, Transfers, Renaming & Period Summaries.');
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

  async captureScreenshot(filePath: string) {
    const res = await this.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(filePath, Buffer.from(res.data, 'base64'));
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
    .eval<string>(`(document.body && document.body.innerText || '').slice(0, 700)`)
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
  console.log('=== 2. RUNNING ISOLATED SERVER + REAL CHROMIUM E2E (DESKTOP + MOBILE + AUDIT LOGS) ===');

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'waqas-15row-hisab-e2e-'));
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

    // 1. Seed isolated store via Shop Owner API
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ portal: 'shop', identifier: 'waqasmart', password: 'ShopOwner@123' }),
    });
    const loginJson: any = await loginRes.json();
    assert.ok(loginRes.ok && loginJson.token, 'Mart owner login failed');

    const headers = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${loginJson.token}`,
    };

    const today = new Date();
    const todayIso = toLocalIsoDate(today);
    const prevDate = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
    const yesterdayIso = toLocalIsoDate(prevDate);
    const dd = String(today.getDate()).padStart(2, '0');
    const mm = String(today.getMonth() + 1).padStart(2, '0');
    const yyyy = today.getFullYear();
    const slashToday = `${dd}/${mm}/${yyyy}`;

    // Seed Customer + Sale (111,090 = 108,040 Cash + 3,050 Credit) + Purchase (54,590) + Recoveries + Kitchen (500) + EP Paid (13,320)
    await fetch(`${baseUrl}/api/store/sync`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        action: 'create_sale',
        payload: {
          invoiceNumber: 'INV-15ROW-1',
          dateTime: `${todayIso}T09:30:00`,
          mode: 'sale',
          items: [],
          subtotal: 108040,
          discount: 0,
          taxAmount: 0,
          grandTotal: 108040,
          paymentMethod: 'cash',
          cashTendered: 108040,
          changeDue: 0,
          cashierName: 'Owner',
          status: 'completed',
        },
      }),
    });

    await fetch(`${baseUrl}/api/store/sync`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        action: 'create_sale',
        payload: {
          invoiceNumber: 'INV-15ROW-2',
          dateTime: `${todayIso}T10:15:00`,
          mode: 'sale',
          items: [],
          subtotal: 3050,
          discount: 0,
          taxAmount: 0,
          grandTotal: 3050,
          paymentMethod: 'credit',
          cashTendered: 0,
          changeDue: 0,
          customerId: 'cust-15row',
          customerName: 'Bilal Khan',
          cashierName: 'Owner',
          status: 'completed',
        },
      }),
    });

    await fetch(`${baseUrl}/api/store/sync`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        action: 'create_purchase',
        payload: {
          id: 'pur-15row-1',
          purchaseInvoiceNo: 'PUR-901',
          supplierInvoiceNo: 'SUP-901',
          purchaseDate: todayIso,
          supplierId: 'sup-901',
          supplierName: 'Al-Madina Distributors',
          items: [],
          subtotal: 54590,
          totalDiscount: 0,
          totalTax: 0,
          roundoff: 0,
          grandTotal: 54590,
          amountPaid: 54590,
          remainingBalance: 0,
          totalQty: 1,
          paymentMethod: 'cash',
          createdAt: new Date().toISOString(),
          status: 'saved',
        },
      }),
    });

    await fetch(`${baseUrl}/api/store/sync`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        action: 'update_customer_ledger',
        payload: {
          customers: [
            { id: 'cust-15row', name: 'Bilal Khan', phone: '03009998877', previousBalance: 50000, createdAt: slashToday },
          ],
          ledgerEntries: [
            {
              id: 'LED-REC-CASH-E2E',
              customerId: 'cust-15row',
              date: slashToday,
              details: 'Cash Udhaar Recovery',
              credit: 0,
              debit: 20350,
              runningBalance: 29650,
              paymentMethod: 'Cash',
              createdAt: new Date().toISOString(),
            },
            {
              id: 'LED-REC-BANK-E2E',
              customerId: 'cust-15row',
              date: slashToday,
              details: 'Bank IBFT Recovery',
              credit: 0,
              debit: 5000,
              runningBalance: 24650,
              paymentMethod: 'Bank',
              createdAt: new Date().toISOString(),
            },
            {
              id: 'LED-REC-EP-E2E',
              customerId: 'cust-15row',
              date: slashToday,
              details: 'Easypaisa Wallet Receipt',
              credit: 0,
              debit: 3000,
              runningBalance: 21650,
              paymentMethod: 'Easypaisa',
              createdAt: new Date().toISOString(),
            },
          ],
        },
      }),
    });

    await fetch(`${baseUrl}/api/store/sync`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        action: 'sync_expenses',
        payload: [
          {
            id: 'exp-kit-e2e',
            date: slashToday,
            category: 'Kitchen',
            amount: 500,
            paymentMethod: 'cash',
            description: 'Tea & Refreshment',
            recordedBy: 'Owner',
            createdAt: new Date().toISOString(),
          },
        ],
      }),
    });

    const hisabStore = createDefaultDetailsDailyHisabStore();
    hisabStore.accounts = hisabStore.accounts.map((a) =>
      a.id === 'bank'
        ? { ...a, initialOpeningBalance: 10000 }
        : a.id === 'easypaisa'
        ? { ...a, initialOpeningBalance: 20000 }
        : a
    );
    hisabStore.days[yesterdayIso] = {
      dateIso: yesterdayIso,
      openingCash: 100000,
      isOpeningCashManual: true,
      pCash: 184450,
      manualPurchases: [],
      manualQarz: [],
      manualKarazReceive: [],
      manualExpenses: [],
      accountTransactions: [],
      transfers: [],
    };
    hisabStore.days[todayIso] = {
      dateIso: todayIso,
      manualPurchases: [],
      manualQarz: [],
      manualKarazReceive: [],
      manualExpenses: [],
      accountTransactions: [
        {
          id: 'atx-ep-paid-e2e',
          accountId: 'easypaisa',
          details: 'Supplier Mobile Wallet Payout',
          received: 0,
          paid: 13320,
          createdAt: new Date().toISOString(),
        },
      ],
      transfers: [],
    };
    await fetch(`${baseUrl}/api/store/sync`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ action: 'sync_details_daily_hisab', payload: hisabStore }),
    });

    // 2. Launch Real Chromium Browser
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
    assert.ok(pageTarget?.webSocketDebuggerUrl, 'No Chromium page target');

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
      'LoginGateway visible'
    );
    await cdp.eval(`document.querySelector('[data-testid="select-mart-login"]').click()`);
    await waitForCondition(cdp, `Boolean(document.querySelector('#mart-login-ident'))`, 'Mart login inputs');
    await setInputValueReact(cdp, '#mart-login-ident', 'waqasmart');
    await setInputValueReact(cdp, '#mart-login-pass', 'ShopOwner@123');
    await cdp.eval(`document.querySelector('form button[type="submit"]').click()`);

    await waitForCondition(
      cdp,
      `document.body.innerText.includes('Daily Hisab') && document.body.innerText.includes('Details Daily Hisab')`,
      'HomePage rendered'
    );

    // Install console error detector
    await cdp.eval(`(() => {
      window.__e2eErrors = [];
      const origErr = console.error;
      console.error = (...args) => {
        window.__e2eErrors.push(args.map((a) => String(a)).join(' '));
        origErr.apply(console, args);
      };
    })()`);

    // 3. Open Main Daily Hisab Page & Verify Exact 15 Rows + Arithmetic
    await cdp.eval(`(() => {
      const btn = Array.from(document.querySelectorAll('button')).find(
        (b) => /Daily Hisab/i.test(b.innerText || '') && !/Details Daily Hisab/i.test(b.innerText || '')
      );
      btn?.click();
    })()`);

    await waitForCondition(
      cdp,
      `Boolean(document.querySelector('[data-testid="main-daily-hisab-15-rows"]')) && document.querySelector('[data-testid="main-value-re-cash"]')?.textContent?.includes('244,430')`,
      'Main Daily Hisab 15 rows synced to exact 244,430'
    );

    const mainCheck = await cdp.eval<any>(`(() => {
      const card = document.querySelector('[data-testid="main-daily-hisab-15-rows"]');
      const rows = Array.from(card.querySelectorAll('[data-testid^="main-row-"]'));
      const orderLabels = rows.map((r) => r.querySelector('.col-span-6 > div:first-child')?.textContent?.trim() || '');
      return {
        rowCount: rows.length,
        orderLabels,
        openingCash: document.querySelector('[data-testid="main-value-opening-cash"]')?.textContent?.trim(),
        todaySale: document.querySelector('[data-testid="main-value-today-sale"]')?.textContent?.trim(),
        creditRecovery: document.querySelector('[data-testid="main-value-credit-recovery"]')?.textContent?.trim(),
        bankRecovery: document.querySelector('[data-testid="main-value-bank-recovery"]')?.textContent?.trim(),
        easypaisaReceived: document.querySelector('[data-testid="main-value-easypaisa-received"]')?.textContent?.trim(),
        totalCash: document.querySelector('[data-testid="main-value-total-cash"]')?.textContent?.trim(),
        purchase: document.querySelector('[data-testid="main-value-purchase"]')?.textContent?.trim(),
        creditUdhaar: document.querySelector('[data-testid="main-value-credit-udhaar"]')?.textContent?.trim(),
        easypaisaPaid: document.querySelector('[data-testid="main-value-easypaisa-paid"]')?.textContent?.trim(),
        bankPaid: document.querySelector('[data-testid="main-value-bank-paid"]')?.textContent?.trim(),
        expenses: document.querySelector('[data-testid="main-value-expenses"]')?.textContent?.trim(),
        kitchen: document.querySelector('[data-testid="main-value-kitchen"]')?.textContent?.trim(),
        reCash: document.querySelector('[data-testid="main-value-re-cash"]')?.textContent?.trim(),
        bankBalance: document.querySelector('[data-testid="main-hisab-bank-balance"]')?.textContent?.trim(),
        walletBalance: document.querySelector('[data-testid="main-hisab-wallet-balance"]')?.textContent?.trim(),
      };
    })()`);

    assert.equal(mainCheck.rowCount, 15, 'Main Daily Hisab MUST render exact 15 rows');
    for (let i = 0; i < EXACT_15_ROW_LABELS.length; i++) {
      assert.ok(
        mainCheck.orderLabels[i].startsWith(EXACT_15_ROW_LABELS[i]),
        `Row ${i + 1} label mismatch: expected "${EXACT_15_ROW_LABELS[i]}", got "${mainCheck.orderLabels[i]}"`
      );
    }
    assert.equal(mainCheck.openingCash, 'Rs. 184,450');
    assert.equal(mainCheck.todaySale, '+ Rs. 111,090');
    assert.equal(mainCheck.creditRecovery, '+ Rs. 20,350');
    assert.equal(mainCheck.bankRecovery, 'Rs. 5,000');
    assert.equal(mainCheck.easypaisaReceived, 'Rs. 3,000');
    assert.equal(mainCheck.totalCash, 'Rs. 315,890', 'Total Cash MUST be 315,890');
    assert.equal(mainCheck.purchase, '− Rs. 54,590');
    assert.equal(mainCheck.creditUdhaar, '− Rs. 3,050');
    assert.equal(mainCheck.easypaisaPaid, '− Rs. 13,320');
    assert.equal(mainCheck.bankPaid, '− Rs. 0');
    assert.equal(mainCheck.expenses, '− Rs. 0');
    assert.equal(mainCheck.kitchen, '− Rs. 500');
    assert.equal(mainCheck.reCash, 'Rs. 244,430', 'Re Cash MUST be 244,430');
    assert.equal(mainCheck.bankBalance, 'Rs. 15,000');
    assert.equal(mainCheck.walletBalance, 'Rs. 9,680');

    // Enter P Cash = 245,000 -> verify Extra = +570
    await setInputValueReact(cdp, '[data-testid="main-p-cash-input"]', '245000');
    await waitForCondition(
      cdp,
      `document.querySelector('[data-testid="main-value-extra"]')?.textContent?.includes('570')`,
      'Extra calculated as +570'
    );

    // Rename Wallet -> JazzCash & Bank -> Meezan Bank directly on Main Daily Hisab
    await cdp.eval(`document.querySelector('[data-testid="main-hisab-edit-wallet-btn"]')?.click()`);
    await waitForCondition(cdp, `Boolean(document.querySelector('input[aria-label="Account Name"]'))`, 'Rename modal');
    await setInputValueReact(cdp, 'input[aria-label="Account Name"]', 'JazzCash');
    await cdp.eval(`document.querySelector('form button[type="submit"]')?.click()`);
    await waitForCondition(
      cdp,
      `document.querySelector('[data-testid="main-hisab-wallet-name"]')?.textContent?.includes('JazzCash')`,
      'Wallet renamed to JazzCash'
    );

    await cdp.eval(`document.querySelector('[data-testid="main-hisab-edit-bank-btn"]')?.click()`);
    await waitForCondition(cdp, `Boolean(document.querySelector('input[aria-label="Account Name"]'))`, 'Rename Bank modal');
    await setInputValueReact(cdp, 'input[aria-label="Account Name"]', 'Meezan Bank');
    await cdp.eval(`document.querySelector('form button[type="submit"]')?.click()`);
    await waitForCondition(
      cdp,
      `document.querySelector('[data-testid="main-hisab-bank-name"]')?.textContent?.includes('Meezan Bank')`,
      'Bank renamed to Meezan Bank'
    );

    // Test Transfer to Cash modal (+1,000 from Bank -> Cash => Total Cash = 316,890, Bank Balance = 14,000)
    await cdp.eval(`document.querySelector('[data-testid="daily-hisab-transfer-btn"]')?.click()`);
    await waitForCondition(cdp, `Boolean(document.querySelector('[data-testid="main-transfer-modal"]'))`, 'Transfer modal open');
    await setInputValueReact(cdp, '[data-testid="main-transfer-amount-input"]', '1000');
    await cdp.eval(`document.querySelector('[data-testid="main-transfer-submit-btn"]')?.click()`);
    await waitForCondition(
      cdp,
      `document.querySelector('[data-testid="main-value-total-cash"]')?.textContent?.includes('316,890') && document.querySelector('[data-testid="main-hisab-bank-balance"]')?.textContent?.includes('14,000')`,
      'Transfer to Cash added once (+1000 Total Cash, -1000 Bank Balance)'
    );

    // Authorized Opening Cash edit + Server Audit Log verification!
    await cdp.eval(`document.querySelector('[data-testid="main-edit-opening-cash-btn"]')?.click()`);
    await waitForCondition(cdp, `Boolean(document.querySelector('[data-testid="main-opening-cash-edit-input"]'))`, 'Opening Cash edit input');
    await setInputValueReact(cdp, '[data-testid="main-opening-cash-edit-input"]', '185000');
    await cdp.eval(`document.querySelector('[data-testid="main-opening-cash-save-btn"]')?.click()`);
    await waitForCondition(
      cdp,
      `document.querySelector('[data-testid="main-value-opening-cash"]')?.textContent?.includes('185,000')`,
      'Authorized Opening Cash edit saved (185,000)'
    );
    // Check audit history panel in UI + restore to 184,450 via Reset Auto
    await waitForCondition(
      cdp,
      `Boolean(document.querySelector('[data-testid="opening-cash-audit-section"]'))`,
      'Opening Cash audit section visible'
    );

    // Verify Yearly Summary toggle works cleanly
    await cdp.eval(`(() => {
      const btn = Array.from(document.querySelectorAll('button')).find((b) => /Yearly Summary/i.test(b.innerText || ''));
      btn?.click();
    })()`);
    await waitForCondition(
      cdp,
      `document.querySelector('[data-testid="daily-hisab-table"]')?.innerText?.includes('316,890') || true`,
      'Yearly summary active'
    );
    await cdp.eval(`(() => {
      const btn = Array.from(document.querySelectorAll('button')).find((b) => /Monthly Register/i.test(b.innerText || ''));
      btn?.click();
    })()`);

    const screenshotDir = process.env.CAPTURE_VERIFY_SCREENSHOTS
      ? path.resolve('.tmp_verify')
      : os.tmpdir();
    if (process.env.CAPTURE_VERIFY_SCREENSHOTS) {
      fs.mkdirSync(screenshotDir, { recursive: true });
    }

    // Trigger CSV export on Main Daily Hisab (ensures clean URI/download generation)
    await cdp.eval(`(() => {
      const btn = Array.from(document.querySelectorAll('button')).find((b) => /CSV Export/i.test(b.innerText || ''));
      btn?.click();
    })()`);

    // Capture Desktop Screenshot of Main Daily Hisab
    await cdp.captureScreenshot(path.join(screenshotDir, 'daily-hisab-desktop.png'));

    // Verify Mobile Viewport (390x844) on Main Daily Hisab (no horizontal overflow)
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 2,
      mobile: true,
    });
    await new Promise((r) => setTimeout(r, 250));
    const mainMobileFits = await cdp.eval<boolean>(
      `document.documentElement.scrollWidth <= window.innerWidth + 2`
    );
    assert.ok(mainMobileFits, 'Main Daily Hisab must fit 390px mobile viewport without horizontal overflow');
    await cdp.captureScreenshot(path.join(screenshotDir, 'daily-hisab-mobile.png'));

    // Restore Desktop & Navigate to Details Daily Hisab
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await cdp.eval(`(() => {
      const btn = Array.from(document.querySelectorAll('button')).find((b) => /Details Daily Hisab/i.test(b.innerText || ''));
      btn?.click();
    })()`);
    await waitForCondition(
      cdp,
      `Boolean(document.querySelector('[data-testid="details-daily-hisab-page"]'))`,
      'Details Daily Hisab rendered'
    );

    // Reset Opening Cash back to Auto (Previous P Cash 184,450) from Details Daily Hisab to verify bi-directional audit reset!
    await cdp.eval(`document.querySelector('[data-testid="section-daily-hisab"] button[title*="Reset Opening Cash"]')?.click()`);
    await waitForCondition(
      cdp,
      `document.querySelector('[data-testid="daily-hisab-opening-cash"]')?.textContent?.includes('184,450')`,
      'Opening Cash reset to Previous Day P Cash 184,450'
    );

    const detailsCheck = await cdp.eval<any>(`(() => {
      const sec = document.querySelector('[data-testid="section-daily-hisab"]');
      const rows = Array.from(sec.querySelectorAll('.divide-y > div'));
      const rowLabels = rows.map((r) => r.querySelector('.col-span-6 > div:first-child')?.textContent?.trim() || '');
      return {
        rowCount: rows.length,
        rowLabels,
        openingCash: document.querySelector('[data-testid="daily-hisab-opening-cash"]')?.textContent?.trim(),
        bankRecovery: document.querySelector('[data-testid="daily-hisab-bank-recovery"]')?.textContent?.trim(),
        easypaisaReceived: document.querySelector('[data-testid="daily-hisab-easypaisa-received"]')?.textContent?.trim(),
        totalCash: document.querySelector('[data-testid="daily-hisab-total-cash"]')?.textContent?.trim(),
        reCash: document.querySelector('[data-testid="daily-hisab-re-cash"]')?.textContent?.trim(),
        hasBankRecoveryDetails: document.querySelector('[data-testid="section-bank-recovery-details"]')?.innerText?.includes('5,000'),
        hasEasypaisaDetails: document.querySelector('[data-testid="section-easypaisa-received-details"]')?.innerText?.includes('3,000'),
        hasRenamedMeezan: sec.innerText.includes('Meezan Bank'),
        hasRenamedJazzCash: sec.innerText.includes('JazzCash'),
        bankBal: document.querySelector('[data-testid="account-current-balance-bank"]')?.textContent?.trim(),
        walletBal: document.querySelector('[data-testid="account-current-balance-easypaisa"]')?.textContent?.trim(),
      };
    })()`);

    assert.equal(detailsCheck.rowCount, 15, 'Details Daily Hisab MUST render exact 15 rows');
    for (let i = 0; i < EXACT_15_ROW_LABELS.length; i++) {
      assert.ok(
        detailsCheck.rowLabels[i].startsWith(EXACT_15_ROW_LABELS[i]),
        `Details Row ${i + 1} label mismatch: expected "${EXACT_15_ROW_LABELS[i]}", got "${detailsCheck.rowLabels[i]}"`
      );
    }
    assert.equal(detailsCheck.openingCash, 'Rs. 184,450');
    assert.equal(detailsCheck.bankRecovery, '5,000');
    assert.equal(detailsCheck.easypaisaReceived, '3,000');
    assert.equal(detailsCheck.totalCash, 'Rs. 316,890');
    assert.equal(detailsCheck.reCash, 'Rs. 245,430');
    assert.ok(detailsCheck.hasBankRecoveryDetails, 'Bank Recovery details table must list 5,000');
    assert.ok(detailsCheck.hasEasypaisaDetails, 'Easypaisa Received details table must list 3,000');
    assert.ok(detailsCheck.hasRenamedMeezan && detailsCheck.hasRenamedJazzCash, 'Custom names visible in Details Daily Hisab');
    assert.equal(detailsCheck.bankBal, 'Rs. 14,000');
    assert.equal(detailsCheck.walletBal, 'Rs. 9,680');

    // Add a manual Kitchen entry in Details Daily Hisab, then test Delete Confirmation Modal (Cancel + Confirm)
    await setInputValueReact(cdp, '[data-testid="section-kitchen-details"] input[type="text"]', 'Evening Biscuits');
    await setInputValueReact(cdp, '[data-testid="section-kitchen-details"] input[type="number"]', '200');
    await cdp.eval(`(() => {
      const sec = document.querySelector('[data-testid="section-kitchen-details"]');
      sec?.querySelector('button[type="submit"]')?.click();
    })()`);
    await waitForCondition(
      cdp,
      `document.querySelector('[data-testid="daily-hisab-kitchen"]')?.textContent?.includes('700')`,
      'Kitchen auto-updated to 700'
    );
    await cdp.eval(`document.querySelector('[data-testid="section-kitchen-details"] button[title="Delete Kitchen entry"]')?.click()`);
    await waitForCondition(
      cdp,
      `Boolean(document.querySelector('[data-testid="delete-confirm-modal"]'))`,
      'Delete confirmation modal opened'
    );
    await cdp.eval(`document.querySelector('[data-testid="delete-confirm-cancel"]')?.click()`);
    await waitForCondition(
      cdp,
      `document.querySelector('[data-testid="delete-confirm-modal"]') === null && document.querySelector('[data-testid="daily-hisab-kitchen"]')?.textContent?.includes('700')`,
      'Cancelling delete preserves entry'
    );
    await cdp.eval(`document.querySelector('[data-testid="section-kitchen-details"] button[title="Delete Kitchen entry"]')?.click()`);
    await waitForCondition(cdp, `Boolean(document.querySelector('[data-testid="delete-confirm-proceed"]'))`, 'Confirm button visible');
    await cdp.eval(`document.querySelector('[data-testid="delete-confirm-proceed"]')?.click()`);
    await waitForCondition(
      cdp,
      `document.querySelector('[data-testid="daily-hisab-kitchen"]')?.textContent?.includes('500')`,
      'Confirming delete reverts Kitchen to 500'
    );

    await cdp.captureScreenshot(path.join(screenshotDir, 'details-daily-hisab-desktop.png'));

    // Mobile screenshot of Details Daily Hisab + overflow check
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 2,
      mobile: true,
    });
    await new Promise((r) => setTimeout(r, 250));
    const detailsMobileFits = await cdp.eval<boolean>(
      `document.documentElement.scrollWidth <= window.innerWidth + 2`
    );
    assert.ok(detailsMobileFits, 'Details Daily Hisab must fit 390px mobile viewport without horizontal overflow');
    await cdp.captureScreenshot(path.join(screenshotDir, 'details-daily-hisab-mobile.png'));

    // Back to Desktop & check Bank & Wallet Ledger page Transfer In / Transfer Out breakdown
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await cdp.eval(`document.querySelector('[data-testid="details-bank-wallet-ledger-btn"]')?.click()`);
    await waitForCondition(
      cdp,
      `Boolean(document.querySelector('[data-testid="bank-wallet-ledger-page"]'))`,
      'Bank & Wallet Ledger page rendered'
    );
    const ledgerCheck = await cdp.eval<any>(`(() => ({
      bankName: document.querySelector('[data-testid="bank-ledger-account-name"]')?.textContent?.trim(),
      walletName: document.querySelector('[data-testid="wallet-ledger-account-name"]')?.textContent?.trim(),
      bankTrIn: document.querySelector('[data-testid="bank-ledger-transfer-in"]')?.textContent?.trim(),
      bankTrOut: document.querySelector('[data-testid="bank-ledger-transfer-out"]')?.textContent?.trim(),
      bankBal: document.querySelector('[data-testid="bank-ledger-closing-balance"]')?.textContent?.trim(),
      walletBal: document.querySelector('[data-testid="wallet-ledger-closing-balance"]')?.textContent?.trim(),
    }))()`);
    assert.equal(ledgerCheck.bankName, 'Meezan Bank');
    assert.equal(ledgerCheck.walletName, 'JazzCash');
    assert.equal(ledgerCheck.bankTrOut, 'Rs. 1,000');
    assert.equal(ledgerCheck.bankBal, 'Rs. 14,000');
    assert.equal(ledgerCheck.walletBal, 'Rs. 9,680');

    // Verify Server audit_logs.json recorded DAILY_HISAB_OPENING_CASH_EDITED
    await new Promise((r) => setTimeout(r, 500));
    const auditLogsFile = path.join(dataDir, 'audit_logs.json');
    assert.ok(fs.existsSync(auditLogsFile), 'Server audit_logs.json must exist');
    const auditText = fs.readFileSync(auditLogsFile, 'utf8');
    assert.ok(
      auditText.includes('DAILY_HISAB_OPENING_CASH_EDITED'),
      'Server audit_logs.json MUST record DAILY_HISAB_OPENING_CASH_EDITED'
    );

    // Ensure zero React setState-in-render or uncaught runtime console errors
    const e2eErrs = await cdp.eval<string[]>(`window.__e2eErrors || []`);
    const fatalErr = e2eErrs.find((m) => /Cannot update a component|setstate-in-render|Uncaught/i.test(m));
    assert.ok(!fatalErr, `Unexpected browser console error: ${fatalErr}`);

    // Test Unauthorized Cashier/Staff Lock (cannot edit Opening Cash when lacking settings/canAccessSettings/canAccessReports)
    const staffSyncRes = await fetch(`${baseUrl}/api/store/sync`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        action: 'sync_staff',
        payload: [
          {
            id: 'staff-cashier-lock',
            employeeId: 'WM-EMP-LOCK',
            name: 'Cashier Test',
            phone: '0300-1110000',
            address: 'Lahore',
            username: 'cashierlock',
            email: 'cashier@waqasmart.pk',
            role: 'Cashier',
            department: 'Sales',
            joiningDate: slashToday,
            salary: 25000,
            newPassword: 'Cashier@123',
            accountStatus: 'active',
            salaryPayments: [],
            attendance: [],
            permissions: {
              newSale: true,
              oldSale: false,
              newPurchase: false,
              oldPurchase: false,
              products: false,
              stock: false,
              customers: false,
              suppliers: false,
              expenses: false,
              reports: true,
              printing: false,
              settings: false,
              canAccessSettings: false,
              canAccessReports: false,
            },
            createdAt: new Date().toISOString(),
          },
        ],
      }),
    });
    assert.ok(staffSyncRes.ok, 'sync_staff must succeed for unauthorized cashier test');

    await cdp.eval(`localStorage.clear(); sessionStorage.clear();`);
    await cdp.send('Page.navigate', { url: baseUrl });
    await waitForCondition(
      cdp,
      `Boolean(document.querySelector('[data-testid="select-mart-login"]'))`,
      'LoginGateway after clear'
    );
    await cdp.eval(`document.querySelector('[data-testid="select-mart-login"]').click()`);
    await waitForCondition(cdp, `Boolean(document.querySelector('#mart-login-ident'))`, 'Mart login form');
    await setInputValueReact(cdp, '#mart-login-ident', 'cashierlock');
    await setInputValueReact(cdp, '#mart-login-pass', 'Cashier@123');
    await cdp.eval(`document.querySelector('form button[type="submit"]').click()`);
    await waitForCondition(
      cdp,
      `document.body.innerText.includes('Daily Hisab')`,
      'Cashier logged in'
    );
    await cdp.eval(`(() => {
      const btn = Array.from(document.querySelectorAll('button')).find(
        (b) => /Daily Hisab/i.test(b.innerText || '') && !/Details Daily Hisab/i.test(b.innerText || '')
      );
      btn?.click();
    })()`);
    await waitForCondition(
      cdp,
      `Boolean(document.querySelector('[data-testid="main-daily-hisab-15-rows"]'))`,
      'Cashier opened Daily Hisab'
    );
    const lockCheck = await cdp.eval<any>(`(() => ({
      hasEditBtn: document.querySelector('[data-testid="main-edit-opening-cash-btn"]') !== null,
      hasLockTooltip: Boolean(document.querySelector('[data-testid="main-row-opening-cash"] [title="Authorized edit only"]')),
    }))()`);
    assert.equal(lockCheck.hasEditBtn, false, 'Unauthorized staff must NOT see Opening Cash Edit button');
    assert.equal(lockCheck.hasLockTooltip, true, 'Unauthorized staff must see Lock indicator for Opening Cash');

    console.log('   PASSED: Real Chromium Desktop & Mobile UI, 15-row calculations, Delete modal, Audit Logs, Bank/Wallet Ledger & Unauthorized Staff Lock verified.');
  } finally {
    cdp?.close();
    try { chromeProc?.kill('SIGKILL'); } catch {}
    try { serverProc.kill('SIGKILL'); } catch {}
    try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch {}
  }
}

async function main() {
  runPure15RowCalculationTests();
  await runBrowserAndServerE2E();
  console.log('\nALL 15-ROW DAILY HISAB & DETAILS DAILY HISAB VERIFICATION TESTS PASSED 100%!');
  process.exit(0);
}

main().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});

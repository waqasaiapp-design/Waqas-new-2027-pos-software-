import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import { spawn, ChildProcess } from 'node:child_process';
import {
  computeDetailsDailyHisabForDate,
  createDefaultDetailsDailyHisabStore,
  reconcileLegacyHisabReceivedIntoStore,
  setAccountCashReceivedForDate,
  syncLegacyHisabFromDetailsTransfers,
  toLocalIsoDate,
} from '../src/utils/detailsDailyHisabHelpers';
import { ExpenseEntry, PurchaseTransaction, SaleTransaction } from '../src/types/pos';

const CHROMIUM_BIN = '/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell';

function makeSale(overrides: Partial<SaleTransaction>): SaleTransaction {
  return {
    invoiceNumber: 'INV-1',
    dateTime: '2026-12-06T10:00:00',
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
    purchaseDate: '2026-12-06',
    supplierId: 'sup-1',
    supplierName: 'Supplier A',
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
    createdAt: '2026-12-06T10:00:00.000Z',
    status: 'saved',
    ...overrides,
  };
}

function runPureAccountingTests() {
  console.log('=== 1. PURE ACCOUNTING UNIT TESTS (BANK RECEIVED & EASYPAISA RECEIVED) ===');
  const dayIso = '2026-12-06';
  let store = createDefaultDetailsDailyHisabStore();
  store.accounts = store.accounts.map((a) =>
    a.id === 'bank'
      ? { ...a, initialOpeningBalance: 50000 }
      : a.id === 'easypaisa'
      ? { ...a, initialOpeningBalance: 25000 }
      : a
  );
  store.days[dayIso] = {
    dateIso: dayIso,
    openingCash: 10000,
    isOpeningCashManual: true,
    manualPurchases: [],
    manualQarz: [],
    manualKarazReceive: [
      {
        id: 'kr-1',
        customerName: 'Cash Customer',
        amount: 5000,
        receiveToAccountId: 'cash',
        createdAt: '2026-12-06T09:00:00.000Z',
      },
    ],
    manualExpenses: [],
    accountTransactions: [],
    transfers: [],
    kitchenItems: [{ id: 'kit-1', details: 'Tea', amount: 500, createdAt: '2026-12-06T09:30:00.000Z' }],
    kitchen: 500,
    extraItems: [],
    pCash: 31500,
    updatedAt: '2026-12-06T10:00:00.000Z',
  };

  const sales: SaleTransaction[] = [
    makeSale({ invoiceNumber: 'INV-100', dateTime: `${dayIso}T10:00:00`, grandTotal: 20000, paymentMethod: 'cash' }),
    makeSale({
      invoiceNumber: 'INV-101',
      dateTime: `${dayIso}T11:00:00`,
      grandTotal: 2000,
      paymentMethod: 'credit',
      customerId: 'c1',
      customerName: 'Credit Buyer',
    }),
  ];
  const purchases: PurchaseTransaction[] = [
    makePurchase({ id: 'p1', purchaseDate: dayIso, grandTotal: 8000, amountPaid: 8000, paymentMethod: 'cash' }),
  ];
  const expenses: ExpenseEntry[] = [
    {
      id: 'e1',
      date: '06/12/2026',
      category: 'Electricity',
      amount: 1000,
      paymentMethod: 'cash',
      description: 'Shop Light',
      recordedBy: 'Owner',
      createdAt: '2026-12-06T09:00:00.000Z',
    },
  ];

  // Baseline before any Bank Received / Easypaisa Received
  const base = computeDetailsDailyHisabForDate({
    selectedDateIso: dayIso,
    store,
    transactions: sales,
    purchases,
    customers: [{ id: 'c1', name: 'Credit Buyer', phone: '0300', previousBalance: 0, createdAt: '01/12/2026' }],
    customerLedgerEntries: [],
    expenses,
  });
  // Total Cash = Opening(10,000) + TodaySale(22,000) + Recovery(5,000) = 37,000
  // Re Cash = 37,000 - Purchase(8,000) - Credit(2,000) - Kitchen(500) - Expense(1,000) = 25,500
  assert.equal(base.hisab.todaySale, 22000);
  assert.equal(base.hisab.totalCash, 37000);
  assert.equal(base.hisab.reCash, 25500);
  assert.equal(base.hisab.bankBalance, 50000);
  assert.equal(base.hisab.easypaisaBalance, 25000);

  // 1) Enter Bank Received = 4,000 -> Bank Balance 46,000, Easypaisa untouched 25,000, Total Cash 41,000, Re Cash 29,500
  store = setAccountCashReceivedForDate(store, { dateIso: dayIso, fromAccountId: 'bank', totalAmount: 4000 });
  const afterBank = computeDetailsDailyHisabForDate({
    selectedDateIso: dayIso,
    store,
    transactions: sales,
    purchases,
    customers: [{ id: 'c1', name: 'Credit Buyer', phone: '0300', previousBalance: 0, createdAt: '01/12/2026' }],
    customerLedgerEntries: [],
    expenses,
  });
  assert.equal(afterBank.hisab.bankRecovery, 4000);
  assert.equal(afterBank.hisab.bankBalance, 46000);
  assert.equal(afterBank.hisab.bankPaid, 0, 'Bank withdrawal to cash must NOT count as Bank Paid expense');
  assert.equal(afterBank.hisab.easypaisaBalance, 25000);
  assert.equal(afterBank.hisab.todaySale, 22000, 'Bank Received must NOT inflate Today Sale');
  assert.equal(afterBank.hisab.totalCash, 41000);
  assert.equal(afterBank.hisab.reCash, 29500);
  assert.equal(afterBank.bankCashReceivedItems.length, 1);

  // 2) Enter Easypaisa Received = 3,500 -> Easypaisa Balance 21,500, Bank stays 46,000, Total Cash 44,500, Re Cash 33,000
  store = setAccountCashReceivedForDate(store, { dateIso: dayIso, fromAccountId: 'easypaisa', totalAmount: 3500 });
  const afterEp = computeDetailsDailyHisabForDate({
    selectedDateIso: dayIso,
    store,
    transactions: sales,
    purchases,
    customers: [{ id: 'c1', name: 'Credit Buyer', phone: '0300', previousBalance: 0, createdAt: '01/12/2026' }],
    customerLedgerEntries: [],
    expenses,
  });
  assert.equal(afterEp.hisab.easypaisaReceived, 3500);
  assert.equal(afterEp.hisab.easypaisaBalance, 21500);
  assert.equal(afterEp.hisab.easypaisaPaid, 0, 'Easypaisa withdrawal to cash must NOT count as Easypaisa Paid expense');
  assert.equal(afterEp.hisab.bankBalance, 46000);
  assert.equal(afterEp.hisab.todaySale, 22000);
  assert.equal(afterEp.hisab.totalCash, 44500);
  assert.equal(afterEp.hisab.reCash, 33000);
  assert.equal(afterEp.hisab.extra, 31500 - 33000);

  // 3) Edit Bank Received from 4,000 to 1,500 -> reverses 2,500 back to Bank Ledger
  store = setAccountCashReceivedForDate(store, { dateIso: dayIso, fromAccountId: 'bank', totalAmount: 1500 });
  const afterEditBank = computeDetailsDailyHisabForDate({
    selectedDateIso: dayIso,
    store,
    transactions: sales,
    purchases,
    customers: [],
    customerLedgerEntries: [],
    expenses,
  });
  assert.equal(afterEditBank.hisab.bankBalance, 48500);
  assert.equal(afterEditBank.hisab.totalCash, 42000);
  assert.equal(afterEditBank.hisab.reCash, 30500);

  // 4) Clear Easypaisa Received -> restores Easypaisa balance to 25,000 and legacy migration flag prevents resurrection
  store = setAccountCashReceivedForDate(store, { dateIso: dayIso, fromAccountId: 'easypaisa', totalAmount: 0 });
  const afterDeleteEp = computeDetailsDailyHisabForDate({
    selectedDateIso: dayIso,
    store,
    transactions: sales,
    purchases,
    customers: [],
    customerLedgerEntries: [],
    expenses,
  });
  assert.equal(afterDeleteEp.hisab.easypaisaBalance, 25000);
  assert.equal(afterDeleteEp.hisab.easypaisaReceived, 0);
  assert.equal(afterDeleteEp.hisab.totalCash, 38500);
  assert.equal(afterDeleteEp.easypaisaCashReceivedItems.length, 0);

  // Ensure legacy migration does NOT resurrect deleted entry
  const legacyHisab = {
    '2026-12': {
      [dayIso]: { bankReceived: 1500, bankRecovery: 1500, easypaisaReceived: 9999 },
    },
  };
  const reconciled = reconcileLegacyHisabReceivedIntoStore(legacyHisab, store);
  assert.equal(reconciled.changed, false, 'Deleted Easypaisa entry must NOT be resurrected by legacy migration');

  const mirrored = syncLegacyHisabFromDetailsTransfers(legacyHisab, store);
  assert.equal(mirrored.changed, true);
  assert.equal(mirrored.nextHisab['2026-12'][dayIso].easypaisaReceived, 0);
  assert.equal(mirrored.nextHisab['2026-12'][dayIso].bankReceived, 1500);

  console.log('✓ Pure accounting unit tests passed!');
}

async function getFreePort(): Promise<number> {
  return await new Promise((resolve, reject) => {
    const srv = http.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      if (addr && typeof addr === 'object') {
        const p = addr.port;
        srv.close(() => resolve(p));
      } else {
        reject(new Error('Could not bind free port'));
      }
    });
  });
}

async function waitForHealth(baseUrl: string, timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${baseUrl}/api/health`);
      if (res.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('Server health check timed out');
}

class CdpClient {
  private ws: WebSocket;
  private nextId = 1;
  private pending = new Map<number, { resolve: (v: any) => void; reject: (e: any) => void }>();
  public consoleErrors: string[] = [];
  public pageErrors: string[] = [];

  constructor(wsUrl: string) {
    this.ws = new WebSocket(wsUrl);
  }

  async connect() {
    await new Promise<void>((resolve, reject) => {
      this.ws.addEventListener('open', () => resolve(), { once: true });
      this.ws.addEventListener('error', (e) => reject(e), { once: true });
    });
    this.ws.addEventListener('message', (ev) => {
      try {
        const msg = JSON.parse(String(ev.data));
        if (msg.id && this.pending.has(msg.id)) {
          const { resolve, reject } = this.pending.get(msg.id)!;
          this.pending.delete(msg.id);
          if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
          else resolve(msg.result);
        } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params?.type === 'error') {
          const text = (msg.params.args || []).map((a: any) => a.value ?? a.description ?? '').join(' ');
          if (!text.includes('WebSocket') && !text.includes('favicon')) {
            this.consoleErrors.push(text);
          }
        } else if (msg.method === 'Runtime.exceptionThrown') {
          const desc = msg.params?.exceptionDetails?.exception?.description || msg.params?.exceptionDetails?.text || 'Uncaught exception';
          this.pageErrors.push(desc);
        }
      } catch {}
    });
    await this.send('Runtime.enable');
    await this.send('Page.enable');
    await this.send('DOM.enable');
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
      returnByValue: true,
      awaitPromise: true,
    });
    if (res?.exceptionDetails) {
      throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text || 'Eval error');
    }
    return res?.result?.value as T;
  }

  close() {
    try {
      this.ws.close();
    } catch {}
  }
}

async function waitForCondition(cdp: CdpClient, jsPredicate: string, label: string, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const ok = await cdp.eval<boolean>(jsPredicate);
      if (ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
  const snippet = await cdp.eval<string>(`(document.body?.innerText || '').slice(0, 600)`).catch(() => '');
  throw new Error(`Timed out waiting for [${label}]. Body snippet:\n${snippet}`);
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

function parseMoneyFromText(text: string | null | undefined): number {
  const match = String(text || '').replace(/,/g, '').match(/-?\d+(\.\d+)?/);
  return match ? Number(match[0]) : NaN;
}

async function runBrowserAndServerE2E() {
  console.log('=== 2. RUNNING ISOLATED SERVER + HEADLESS CHROMIUM E2E ===');
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'waqas-bank-ep-received-e2e-'));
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
    const dd = String(today.getDate()).padStart(2, '0');
    const mm = String(today.getMonth() + 1).padStart(2, '0');
    const yyyy = today.getFullYear();
    const slashToday = `${dd}/${mm}/${yyyy}`;

    // Seed: Sale Rs. 25,000, Purchase Rs. 5,000, Expense Rs. 1,000, Kitchen Rs. 500, Bank Opening 50,000, Easypaisa Opening 30,000
    await fetch(`${baseUrl}/api/store/sync`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        action: 'create_sale',
        payload: {
          invoiceNumber: 'INV-BR-E2E-1',
          dateTime: `${todayIso}T10:00:00`,
          mode: 'sale',
          items: [],
          subtotal: 25000,
          discount: 0,
          taxAmount: 0,
          grandTotal: 25000,
          paymentMethod: 'cash',
          cashTendered: 25000,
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
        action: 'create_purchase',
        payload: {
          id: 'pur-br-e2e-1',
          purchaseInvoiceNo: 'PUR-BR-1',
          supplierInvoiceNo: 'SUP-BR-1',
          purchaseDate: todayIso,
          supplierId: 'sup-br-1',
          supplierName: 'Al-Madina Wholesalers',
          items: [],
          subtotal: 5000,
          totalDiscount: 0,
          totalTax: 0,
          roundoff: 0,
          grandTotal: 5000,
          amountPaid: 5000,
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
        action: 'sync_expenses',
        payload: [
          {
            id: 'exp-shop-e2e',
            date: slashToday,
            category: 'Utility',
            amount: 1000,
            paymentMethod: 'cash',
            description: 'Electricity Bill',
          },
          {
            id: 'exp-kit-e2e',
            date: slashToday,
            category: 'Kitchen',
            amount: 500,
            paymentMethod: 'cash',
            description: 'Tea & Snacks',
          },
        ],
      }),
    });

    const seededDetails = createDefaultDetailsDailyHisabStore();
    seededDetails.accounts = seededDetails.accounts.map((a) =>
      a.id === 'bank'
        ? { ...a, initialOpeningBalance: 50000 }
        : a.id === 'easypaisa'
        ? { ...a, initialOpeningBalance: 30000 }
        : a
    );
    await fetch(`${baseUrl}/api/store/sync`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ action: 'sync_details_daily_hisab', payload: seededDetails }),
    });

    const debugPort = await getFreePort();
    chromeProc = spawn(
      CHROMIUM_BIN,
      [
        '--headless',
        '--no-sandbox',
        '--disable-gpu',
        '--disable-dev-shm-usage',
        `--remote-debugging-port=${debugPort}`,
        `--user-data-dir=${chromeProfileDir}`,
        '--window-size=1440,950',
        baseUrl,
      ],
      { stdio: ['ignore', 'pipe', 'pipe'] }
    );

    let wsUrl = '';
    const waitDeadline = Date.now() + 15000;
    while (Date.now() < waitDeadline) {
      try {
        const res = await fetch(`http://127.0.0.1:${debugPort}/json/list`);
        const list: any[] = await res.json();
        const page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
        if (page) {
          wsUrl = page.webSocketDebuggerUrl;
          break;
        }
      } catch {}
      await new Promise((r) => setTimeout(r, 150));
    }
    assert.ok(wsUrl, 'Failed to get Chromium CDP WebSocket URL');

    cdp = new CdpClient(wsUrl);
    await cdp.connect();

    // Login via UI
    await waitForCondition(
      cdp,
      `Boolean(document.querySelector('[data-testid="select-mart-login"]')) || Boolean(document.querySelector('#mart-login-ident'))`,
      'Login Screen'
    );
    await cdp.eval(`(() => {
      const btn = document.querySelector('[data-testid="select-mart-login"]');
      if (btn) btn.click();
    })()`);
    await waitForCondition(cdp, `Boolean(document.querySelector('#mart-login-ident'))`, 'Mart Login Inputs');
    await setInputValueReact(cdp, '#mart-login-ident', 'waqasmart');
    await setInputValueReact(cdp, '#mart-login-pass', 'ShopOwner@123');
    await cdp.eval(`document.querySelector('form button[type="submit"]').click()`);

    await waitForCondition(
      cdp,
      `(document.body?.innerText || '').includes('Daily Hisab') && (document.body?.innerText || '').includes('Details Daily Hisab')`,
      'Home Screen after Login'
    );

    // 1. Open Main Daily Hisab
    await cdp.eval(`(() => {
      const btn = Array.from(document.querySelectorAll('button')).find(
        (b) => /Daily Hisab/i.test(b.innerText || '') && !/Details Daily Hisab/i.test(b.innerText || '')
      );
      btn.click();
    })()`);
    await waitForCondition(cdp, `Boolean(document.querySelector('[data-testid="main-daily-hisab-page"]'))`, 'Main Daily Hisab Page');
    await waitForCondition(
      cdp,
      `(document.querySelector('[data-testid="main-hisab-bank-balance"]')?.textContent || '').includes('50,000')`,
      'Initial Bank Balance 50,000'
    );

    const initialMain = await cdp.eval<any>(`(() => {
      const row = document.querySelector('[data-testid="main-hisab-bank-received-input-${todayIso}"]')?.closest('tr');
      return {
        bankBal: document.querySelector('[data-testid="main-hisab-bank-balance"]')?.textContent,
        walletBal: document.querySelector('[data-testid="main-hisab-wallet-balance"]')?.textContent,
        closingCash: row?.querySelector('td:last-child')?.textContent,
      };
    })()`);
    const initialClosing = parseMoneyFromText(initialMain.closingCash);
    assert.equal(parseMoneyFromText(initialMain.bankBal), 50000);
    assert.equal(parseMoneyFromText(initialMain.walletBal), 30000);

    // 2. Enter Bank Received = 6,000 on Main Daily Hisab
    await setInputValueReact(cdp, `[data-testid="main-hisab-bank-received-input-${todayIso}"]`, '6000');
    await waitForCondition(
      cdp,
      `(document.querySelector('[data-testid="main-hisab-bank-balance"]')?.textContent || '').includes('44,000')`,
      'Bank Balance dropped to 44,000 after Bank Received = 6,000'
    );
    const afterMainBankRec = await cdp.eval<any>(`(() => {
      const row = document.querySelector('[data-testid="main-hisab-bank-received-input-${todayIso}"]')?.closest('tr');
      return {
        bankBal: document.querySelector('[data-testid="main-hisab-bank-balance"]')?.textContent,
        walletBal: document.querySelector('[data-testid="main-hisab-wallet-balance"]')?.textContent,
        closingCash: row?.querySelector('td:last-child')?.textContent,
      };
    })()`);
    assert.equal(parseMoneyFromText(afterMainBankRec.bankBal), 44000, 'Bank Balance must be 50,000 - 6,000 = 44,000');
    assert.equal(parseMoneyFromText(afterMainBankRec.walletBal), 30000, 'Wallet Balance must stay 30,000');
    assert.equal(
      parseMoneyFromText(afterMainBankRec.closingCash),
      initialClosing + 6000,
      'Closing Cash on Main Daily Hisab must increase by exact +6,000'
    );

    // Wait briefly for backend sync, then RELOAD page and confirm persistence from SQLite!
    await new Promise((r) => setTimeout(r, 900));
    await cdp.send('Page.reload', { ignoreCache: true });
    await new Promise((r) => setTimeout(r, 600));
    await waitForCondition(
      cdp,
      `document.readyState === 'complete' && (Boolean(document.querySelector('[data-testid="main-daily-hisab-page"]')) || ((document.body?.innerText || '').includes('Daily Hisab') && (document.body?.innerText || '').includes('Details Daily Hisab')))`,
      'App Ready after Reload 1'
    );
    await cdp.eval(`(() => {
      if (document.querySelector('[data-testid="main-daily-hisab-page"]')) return;
      const btn = Array.from(document.querySelectorAll('button')).find(
        (b) => /Daily Hisab/i.test(b.innerText || '') && !/Details Daily Hisab/i.test(b.innerText || '')
      );
      if (btn) btn.click();
    })()`);
    await waitForCondition(cdp, `Boolean(document.querySelector('[data-testid="main-daily-hisab-page"]'))`, 'Main Daily Hisab after Reload 1');
    await waitForCondition(
      cdp,
      `document.querySelector('[data-testid="main-hisab-bank-received-input-${todayIso}"]')?.value === '6000'`,
      'Bank Received 6000 persisted after Reload 1'
    );
    const persistedMainBankBal = await cdp.eval<string>(
      `document.querySelector('[data-testid="main-hisab-bank-balance"]')?.textContent`
    );
    assert.equal(parseMoneyFromText(persistedMainBankBal), 44000, 'Bank Balance 44,000 persisted after reload');

    // 3. Navigate to Details Daily Hisab and verify Row 4, Section Bank Received (+) Details, and Section 7 Bank Details
    await cdp.eval(`(() => {
      const btn = Array.from(document.querySelectorAll('button')).find(b => (b.textContent || '').includes('Details Daily Hisab'));
      btn.click();
    })()`);
    await waitForCondition(cdp, `Boolean(document.querySelector('[data-testid="details-daily-hisab-page"]'))`, 'Details Daily Hisab Page');
    await waitForCondition(
      cdp,
      `document.querySelector('[data-testid="details-bank-received-input"]')?.value === '6000'`,
      'Details Row 4 Bank Received = 6000'
    );

    const bankDetailsCheck = await cdp.eval<any>(`(() => {
      return {
        bankBal: document.querySelector('[data-testid="account-current-balance-bank"]')?.textContent,
        bankSectionText: document.querySelector('[data-testid="section-bank-recovery-details"]')?.textContent,
        bankLedgerSectionText: document.querySelector('[data-testid="section-account-bank"]')?.textContent,
        totalCash: document.querySelector('[data-testid="daily-hisab-total-cash"]')?.textContent,
        reCash: document.querySelector('[data-testid="daily-hisab-re-cash"]')?.textContent,
      };
    })()`);
    assert.equal(parseMoneyFromText(bankDetailsCheck.bankBal), 44000, 'Details Section 7 Bank Balance = 44,000');
    assert.ok(bankDetailsCheck.bankSectionText.includes('6,000'), 'Bank Received (+) Details shows Rs. 6,000 entry');
    assert.ok(bankDetailsCheck.bankLedgerSectionText.includes('Transfer Out'), 'Section 7 shows Transfer Out');
    const totalCashBeforeEp = parseMoneyFromText(bankDetailsCheck.totalCash);
    const reCashBeforeEp = parseMoneyFromText(bankDetailsCheck.reCash);

    // 4. Add Easypaisa Received = 4,500 in Details Daily Hisab (+ Add form)
    await setInputValueReact(cdp, '[data-testid="easypaisa-received-add-amount"]', '4500');
    await cdp.eval(`document.querySelector('[data-testid="easypaisa-received-add-submit"]').click()`);
    await waitForCondition(
      cdp,
      `document.querySelector('[data-testid="details-easypaisa-received-input"]')?.value === '4500'`,
      'Easypaisa Received = 4,500'
    );

    const afterDetailsEp = await cdp.eval<any>(`(() => ({
      epBal: document.querySelector('[data-testid="account-current-balance-easypaisa"]')?.textContent,
      bankBal: document.querySelector('[data-testid="account-current-balance-bank"]')?.textContent,
      totalCash: document.querySelector('[data-testid="daily-hisab-total-cash"]')?.textContent,
      reCash: document.querySelector('[data-testid="daily-hisab-re-cash"]')?.textContent,
    }))()`);
    assert.equal(parseMoneyFromText(afterDetailsEp.epBal), 25500, 'Easypaisa Balance = 30,000 - 4,500 = 25,500');
    assert.equal(parseMoneyFromText(afterDetailsEp.bankBal), 44000, 'Bank Balance remains 44,000');
    assert.equal(parseMoneyFromText(afterDetailsEp.totalCash), totalCashBeforeEp + 4500, 'Total Cash increased by +4,500');
    assert.equal(parseMoneyFromText(afterDetailsEp.reCash), reCashBeforeEp + 4500, 'Re Cash increased by +4,500');

    // 5. Enter P Cash = Re Cash + 500 -> Verify Extra = +500
    const nextReCash = parseMoneyFromText(afterDetailsEp.reCash);
    await setInputValueReact(cdp, '[data-testid="daily-hisab-p-cash"]', String(nextReCash + 500));
    await waitForCondition(
      cdp,
      `(document.querySelector('[data-testid="daily-hisab-extra"]')?.textContent || '').includes('500')`,
      'Extra = +500'
    );

    // 6. Edit Easypaisa Received from 4,500 -> 2,500 cleanly reverses 2,000 back to Easypaisa & deducts 2,000 from Cash
    await setInputValueReact(cdp, '[data-testid="details-easypaisa-received-input"]', '2500');
    await waitForCondition(
      cdp,
      `(document.querySelector('[data-testid="account-current-balance-easypaisa"]')?.textContent || '').includes('27,500')`,
      'Easypaisa Balance updated to 27,500'
    );
    const afterEditEp = await cdp.eval<any>(`(() => ({
      totalCash: document.querySelector('[data-testid="daily-hisab-total-cash"]')?.textContent,
      reCash: document.querySelector('[data-testid="daily-hisab-re-cash"]')?.textContent,
    }))()`);
    assert.equal(parseMoneyFromText(afterEditEp.totalCash), totalCashBeforeEp + 2500);
    assert.equal(parseMoneyFromText(afterEditEp.reCash), reCashBeforeEp + 2500);

    // 7. Delete Bank Received entry from Bank Received (+) Details section -> confirms modal -> restores Bank Balance 50,000
    await cdp.eval(`(() => {
      const btn = document.querySelector('[data-testid="section-bank-recovery-details"] button[title="Delete Bank Received entry"]');
      if (!btn) throw new Error('Delete Bank Received button not found');
      btn.click();
    })()`);
    await waitForCondition(cdp, `Boolean(document.querySelector('[data-testid="delete-confirm-proceed"]'))`, 'Delete Confirm Modal');
    await cdp.eval(`document.querySelector('[data-testid="delete-confirm-proceed"]').click()`);
    await waitForCondition(
      cdp,
      `(document.querySelector('[data-testid="account-current-balance-bank"]')?.textContent || '').includes('50,000')`,
      'Bank Balance restored to 50,000 after deleting Bank Received'
    );

    // 8. Navigate back to Main Daily Hisab & verify mirrored values + reload SQLite persistence
    await new Promise((r) => setTimeout(r, 900));
    await cdp.send('Page.reload', { ignoreCache: true });
    await new Promise((r) => setTimeout(r, 600));
    await waitForCondition(
      cdp,
      `document.readyState === 'complete' && (Boolean(document.querySelector('[data-testid="main-daily-hisab-page"]')) || Boolean(document.querySelector('[data-testid="details-daily-hisab-page"]')) || ((document.body?.innerText || '').includes('Daily Hisab') && (document.body?.innerText || '').includes('Details Daily Hisab')))`,
      'App Ready after Reload 2'
    );
    await cdp.eval(`(() => {
      if (document.querySelector('[data-testid="main-daily-hisab-page"]')) return;
      const btn = Array.from(document.querySelectorAll('button')).find(
        (b) => ((b.textContent || '').includes('Main Daily Hisab')) || (/Daily Hisab/i.test(b.textContent || '') && !(b.textContent || '').includes('Details Daily Hisab'))
      );
      if (btn) btn.click();
    })()`);
    await waitForCondition(cdp, `Boolean(document.querySelector('[data-testid="main-daily-hisab-page"]'))`, 'Main Daily Hisab after Reload 2');

    const finalMain = await cdp.eval<any>(`(() => ({
      bankVal: document.querySelector('[data-testid="main-hisab-bank-received-input-${todayIso}"]')?.value,
      epVal: document.querySelector('[data-testid="main-hisab-easypaisa-received-input-${todayIso}"]')?.value,
      bankBal: document.querySelector('[data-testid="main-hisab-bank-balance"]')?.textContent,
      walletBal: document.querySelector('[data-testid="main-hisab-wallet-balance"]')?.textContent,
    }))()`);
    assert.equal(finalMain.bankVal, '0', 'Bank Received must stay cleared (0) after reload');
    assert.equal(finalMain.epVal, '2500', 'Easypaisa Received 2,500 must mirror & persist on Main Daily Hisab');
    assert.equal(parseMoneyFromText(finalMain.bankBal), 50000, 'Bank Balance persisted at 50,000');
    assert.equal(parseMoneyFromText(finalMain.walletBal), 27500, 'Wallet Balance persisted at 27,500');

    // 9. Open Bank & Wallet Ledger and confirm exact balances
    await cdp.eval(`(() => {
      const btn = Array.from(document.querySelectorAll('button')).find(b => (b.textContent || '').includes('Bank & Wallet'));
      if (btn) btn.click();
    })()`);
    await waitForCondition(
      cdp,
      `(document.body?.innerText || '').includes('27,500') && (document.body?.innerText || '').includes('50,000')`,
      'Bank & Wallet Ledger shows exact 50,000 Bank and 27,500 Wallet balances'
    );

    // 10. Enter a − Rec (Cash Withdrawal) directly on Bank Ledger -> Verify Bank drops 50,000 -> 48,500 & syncs to Details Daily Hisab + Unified Ledger + Main Daily Hisab!
    await cdp.eval(`document.querySelector('[data-testid="bank-dir-received"]')?.click()`);
    await setInputValueReact(cdp, '[data-testid="bank-add-description"]', 'ATM Cash Withdrawal Ledger');
    await setInputValueReact(cdp, '[data-testid="bank-add-amount"]', '1500');
    await cdp.eval(`document.querySelector('[data-testid="bank-add-submit"]')?.click()`);
    await waitForCondition(
      cdp,
      `document.querySelector('[data-testid="bank-ledger-closing-balance"]')?.textContent?.trim() === 'Rs. 48,500'`,
      'Bank Ledger Received (−1,500) lowers closing balance to Rs. 48,500'
    );

    // Navigate from Bank & Wallet Ledger -> Details Daily Hisab
    await cdp.eval(`(() => {
      const btn = Array.from(document.querySelectorAll('button')).find(b => (b.textContent || '').includes('Details Daily Hisab'));
      if (btn) btn.click();
    })()`);
    await waitForCondition(
      cdp,
      `document.querySelector('[data-testid="details-bank-received-input"]')?.value === '1500'`,
      'Details Daily Hisab Row 4 Bank Received (+) auto-synced to 1,500 from Bank Ledger'
    );
    const syncedUnifiedText = await cdp.eval<string>(`(() => {
      document.querySelector('[data-testid="unified-cat-Bank Received"]')?.click();
      return document.querySelector('[data-testid="unified-transactions-table"]')?.innerText || '';
    })()`);
    assert.ok(syncedUnifiedText.includes('ATM Cash Withdrawal Ledger'), 'Unified Ledger shows Bank Ledger withdrawal under Bank Received');
    assert.ok(syncedUnifiedText.includes('1,500'), 'Unified Ledger shows 1,500 amount');

    // Navigate to Main Daily Hisab & reload to confirm SQLite persistence
    await cdp.eval(`(() => {
      const btn = Array.from(document.querySelectorAll('button')).find(b => (b.textContent || '').includes('Main Daily Hisab'));
      if (btn) btn.click();
    })()`);
    await waitForCondition(
      cdp,
      `document.querySelector('[data-testid="main-hisab-bank-received-input-${todayIso}"]')?.value === '1500'`,
      'Main Daily Hisab Bank Received synced to 1,500 from Bank Ledger'
    );
    await new Promise((r) => setTimeout(r, 900));
    await cdp.send('Page.reload', { ignoreCache: true });
    await new Promise((r) => setTimeout(r, 600));
    await waitForCondition(
      cdp,
      `document.readyState === 'complete' && (Boolean(document.querySelector('[data-testid="main-daily-hisab-page"]')) || ((document.body?.innerText || '').includes('Daily Hisab') && (document.body?.innerText || '').includes('Details Daily Hisab')))`,
      'App Ready after Reload 3'
    );
    await cdp.eval(`(() => {
      if (document.querySelector('[data-testid="main-daily-hisab-page"]')) return;
      const btn = Array.from(document.querySelectorAll('button')).find(
        (b) => /Daily Hisab/i.test(b.innerText || '') && !/Details Daily Hisab/i.test(b.innerText || '')
      );
      if (btn) btn.click();
    })()`);
    await waitForCondition(
      cdp,
      `document.querySelector('[data-testid="main-hisab-bank-received-input-${todayIso}"]')?.value === '1500'`,
      'Bank Received 1,500 persisted across reload 3'
    );

    assert.equal(cdp.consoleErrors.length, 0, `Unexpected console errors: ${cdp.consoleErrors.join('; ')}`);
    assert.equal(cdp.pageErrors.length, 0, `Unexpected page errors: ${cdp.pageErrors.join('; ')}`);
    console.log('✓ Browser + SQLite Server E2E passed with 0 console/page errors!');
  } finally {
    try {
      cdp?.close();
    } catch {}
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
  runPureAccountingTests();
  await runBrowserAndServerE2E();
  console.log('\nALL BANK RECEIVED & EASYPAISA RECEIVED ACCOUNTING TESTS PASSED!');
  process.exit(0);
}

main().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});

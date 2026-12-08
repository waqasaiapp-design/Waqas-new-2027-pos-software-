import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import { spawn, ChildProcess } from 'node:child_process';
import {
  buildDuplicateNameSet,
  computeCustomerChronologicalHistory,
  computeCustomerLedgerStats,
  deduplicateCustomerLedgers,
  findDuplicateCustomerCandidate,
  generateUniqueCustomerCode,
  getCustomerDisplayId,
  searchCustomersWithStats,
} from '../src/utils/customerUdhaarHelpers';
import {
  computeDetailsDailyHisabForDate,
  computeUnifiedDailyHisabTransactions,
  createDefaultDetailsDailyHisabStore,
  toLocalIsoDate,
} from '../src/utils/detailsDailyHisabHelpers';
import { Customer, CustomerLedgerEntry } from '../src/types/pos';

const CHROMIUM_BIN = '/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell';

function runUnitTests() {
  console.log('--- 1. Running Customer Udhaar & Credit Pure Unit Tests ---');

  const baseCustomers: Customer[] = [
    {
      id: 'cust-legacy-1',
      name: 'Legacy Merchant',
      phone: '0300-1112233',
      address: 'Main Bazar',
      previousBalance: 1500,
      createdAt: '2026-01-01T10:00:00.000Z',
    },
    {
      id: 'cust-dup-a',
      customerCode: 'WM-C-1001',
      name: 'Tariq Mahmood',
      phone: '0301-1111111',
      address: 'Street 1',
      previousBalance: 0,
      createdAt: '2026-01-02T10:00:00.000Z',
    },
    {
      id: 'cust-dup-b',
      customerCode: 'WM-C-1002',
      name: 'Tariq Mahmood',
      phone: '0302-2222222',
      address: 'Street 5',
      previousBalance: 0,
      createdAt: '2026-01-02T11:00:00.000Z',
    },
  ];

  assert.equal(generateUniqueCustomerCode(baseCustomers), 'WM-C-1003');
  assert.equal(getCustomerDisplayId(baseCustomers[0]), 'cust-legacy-1');
  assert.equal(getCustomerDisplayId(baseCustomers[1]), 'WM-C-1001');

  // Duplicate phone blocked regardless of formatting (+92 / hyphens / spaces)
  const dupPhone = findDuplicateCustomerCandidate(baseCustomers, {
    name: 'Another Name',
    phone: '+92 300 1112233',
  });
  assert.ok(dupPhone && dupPhone.customer.id === 'cust-legacy-1', 'Normalized phone duplicate must be caught');

  // Same name with DIFFERENT phone allowed cleanly
  const sameNameDiffPhone = findDuplicateCustomerCandidate(baseCustomers, {
    name: 'Tariq Mahmood',
    phone: '0333-9999999',
  });
  assert.equal(sameNameDiffPhone, null, 'Same name with different mobile must be allowed');

  const dupSet = buildDuplicateNameSet(baseCustomers);
  assert.ok(dupSet.has('tariq mahmood'), 'Duplicate name set identifies identical names');

  // Search by Name, Mobile, Customer ID
  const byName = searchCustomersWithStats(baseCustomers, 'Tariq Mahmood');
  assert.equal(byName.length, 2, 'Searching identical name returns both entries');
  const byId = searchCustomersWithStats(baseCustomers, 'WM-C-1002');
  assert.equal(byId.length, 1);
  assert.equal(byId[0].id, 'cust-dup-b');
  const byPhone = searchCustomersWithStats(baseCustomers, '03011111111');
  assert.equal(byPhone.length, 1);
  assert.equal(byPhone[0].id, 'cust-dup-a');

  // Ledger calculations & deduplication
  const ledgers: CustomerLedgerEntry[] = [
    {
      id: 'CRED-1',
      customerId: 'cust-legacy-1',
      date: '2026-12-01',
      time: '10:15',
      details: 'Rashan Udhaar',
      credit: 3500,
      debit: 0,
      runningBalance: 5000,
      storekeeperName: 'Ali Storekeeper',
      createdAt: '2026-12-01T10:15:00.000Z',
    },
    // Duplicate ID should be ignored cleanly
    {
      id: 'CRED-1',
      customerId: 'cust-legacy-1',
      date: '2026-12-01',
      time: '10:15',
      details: 'Rashan Udhaar',
      credit: 3500,
      debit: 0,
      runningBalance: 5000,
      storekeeperName: 'Ali Storekeeper',
      createdAt: '2026-12-01T10:15:00.000Z',
    },
    {
      id: 'REC-1',
      customerId: 'cust-legacy-1',
      date: '2026-12-02',
      time: '14:30',
      details: 'Cash Payment Received',
      credit: 0,
      debit: 2000,
      runningBalance: 3000,
      paymentMethod: 'Cash',
      storekeeperName: 'Waqas Cashier',
      createdAt: '2026-12-02T14:30:00.000Z',
    },
  ];

  assert.equal(deduplicateCustomerLedgers(ledgers).length, 2, 'Deduplicates ledger entries by ID');
  const stats = computeCustomerLedgerStats(baseCustomers[0], ledgers);
  assert.equal(stats.openingBalance, 1500);
  assert.equal(stats.totalNewCredit, 3500);
  assert.equal(stats.totalCredit, 5000);
  assert.equal(stats.totalReceived, 2000);
  assert.equal(stats.remainingBalance, 3000);

  const chrono = computeCustomerChronologicalHistory(baseCustomers[0], ledgers);
  assert.equal(chrono.length, 2);
  assert.equal(chrono[0].runningBalance, 5000);
  assert.equal(chrono[0].displayTime, '10:15 AM');
  assert.equal(chrono[0].storekeeper, 'Ali Storekeeper');
  assert.equal(chrono[1].runningBalance, 3000);
  assert.equal(chrono[1].displayTime, '02:30 PM');

  // Details Daily Hisab propagation check
  const store = createDefaultDetailsDailyHisabStore();
  const dayRes = computeDetailsDailyHisabForDate({
    selectedDateIso: '2026-12-02',
    store,
    transactions: [],
    purchases: [],
    customers: baseCustomers,
    customerLedgerEntries: deduplicateCustomerLedgers(ledgers),
    expenses: [],
  });
  assert.equal(dayRes.hisab.creditReceive, 2000, 'Cash recovery syncs to Daily Hisab Credit Recovery');
  assert.equal(dayRes.karazReceiveItems[0].time, '02:30 PM');
  assert.equal(dayRes.karazReceiveItems[0].createdBy, 'Waqas Cashier');

  const unified = computeUnifiedDailyHisabTransactions({
    store,
    transactions: [],
    purchases: [],
    customers: baseCustomers,
    customerLedgerEntries: deduplicateCustomerLedgers(ledgers),
    expenses: [],
  });
  const unifiedCred = unified.rows.find((u) => u.id === 'uni-cred-led-CRED-1');
  assert.equal(unifiedCred?.staffName, 'Ali Storekeeper');
  assert.equal(unifiedCred?.formattedTime, '10:15 AM');

  console.log('✓ Pure unit tests passed!');
}

async function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = http.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address() as any;
      const p = Number(addr?.port);
      srv.close(() => resolve(p));
    });
    srv.on('error', reject);
  });
}

async function waitForHealth(baseUrl: string, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(`${baseUrl}/api/health`);
      if (r.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('Server health check timed out');
}

async function waitForCdpPort(proc: ChildProcess, timeoutMs = 15000): Promise<number> {
  const deadline = Date.now() + timeoutMs;
  let output = '';
  proc.stderr?.on('data', (chunk) => {
    output += String(chunk);
  });
  while (Date.now() < deadline) {
    const m = output.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//);
    if (m) return Number(m[1]);
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`Chromium CDP port timed out. stderr:\n${output}`);
}

class CdpClient {
  private ws: WebSocket;
  private nextId = 1;
  private pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();

  private constructor(ws: WebSocket) {
    this.ws = ws;
    ws.addEventListener('message', (evt) => {
      const msg = JSON.parse(String(evt.data));
      if (msg.id && this.pending.has(msg.id)) {
        const entry = this.pending.get(msg.id)!;
        this.pending.delete(msg.id);
        if (msg.error) rejectErr(entry.reject, msg.error);
        else entry.resolve(msg.result);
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

function rejectErr(reject: (e: Error) => void, err: any) {
  reject(new Error(`CDP ${err.code}: ${err.message}`));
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

async function runFullE2E() {
  console.log('--- 2. Running Full 12-Case Credit & Customer Udhaar E2E Suite ---');

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'waqas-credit-udhaar-e2e-'));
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

    // Seed pre-existing customer + duplicate-name customers via server sync API
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ portal: 'shop', identifier: 'waqasmart', password: 'ShopOwner@123' }),
    });
    const loginData: any = await loginRes.json();
    assert.ok(loginRes.ok && loginData.token, 'Mart login failed');
    const authHeaders = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${loginData.token}`,
    };

    const todayIso = toLocalIsoDate(new Date());
    const seededCustomers: Customer[] = [
      {
        id: 'cust-legacy-keep',
        name: 'Legacy Preserved Customer',
        phone: '0345-7778899',
        address: 'Old Market',
        previousBalance: 1500,
        createdAt: '2026-01-01T08:00:00.000Z',
      },
      {
        id: 'cust-tariq-1',
        customerCode: 'WM-C-1001',
        name: 'Tariq Mahmood',
        phone: '0300-1111111',
        address: 'Block A',
        previousBalance: 0,
        createdAt: '2026-01-02T08:00:00.000Z',
      },
      {
        id: 'cust-tariq-2',
        customerCode: 'WM-C-1002',
        name: 'Tariq Mahmood',
        phone: '0300-2222222',
        address: 'Block B',
        previousBalance: 0,
        createdAt: '2026-01-02T09:00:00.000Z',
      },
    ];
    const seededLedgers: CustomerLedgerEntry[] = [
      {
        id: 'CRED-LEGACY-1',
        customerId: 'cust-legacy-keep',
        date: '2026-11-10',
        time: '11:00',
        details: 'Legacy Credit Entry',
        credit: 500,
        debit: 0,
        runningBalance: 2000,
        storekeeperName: 'Old Cashier',
        createdAt: '2026-11-10T11:00:00.000Z',
      },
    ];

    const seedRes = await fetch(`${baseUrl}/api/store/sync`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        action: 'update_customer_ledger',
        payload: {
          customers: seededCustomers,
          ledgerEntries: seededLedgers,
        },
      }),
    });
    assert.ok(seedRes.ok, 'Seed customer sync must succeed');

    // Launch real Chromium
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
    const targets: any[] = await (await fetch(`http://127.0.0.1:${cdpPort}/json/list`)).json();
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
      'LoginGateway visible'
    );
    await cdp.eval(`document.querySelector('[data-testid="select-mart-login"]').click()`);
    await waitForCondition(cdp, `Boolean(document.querySelector('#mart-login-ident'))`, 'Login inputs ready');
    await setInputValueReact(cdp, '#mart-login-ident', 'waqasmart');
    await setInputValueReact(cdp, '#mart-login-pass', 'ShopOwner@123');
    await cdp.eval(`document.querySelector('form button[type="submit"]').click()`);

    await waitForCondition(
      cdp,
      `document.body.innerText.includes('Credit / New Udhaar') || document.body.innerText.includes('Credit / Udhaar')`,
      'HomePage loaded with Credit navigation'
    );

    await cdp.eval(`(() => {
      window.__e2eErrors = [];
      const origErr = console.error;
      console.error = (...args) => {
        window.__e2eErrors.push(args.map((a) => String(a)).join(' '));
        origErr.apply(console, args);
      };
      window.addEventListener('pageerror', (e) => window.__e2eErrors.push(String(e.message || e)));
    })()`);

    // Navigate to Credit Page from Home
    const clickedCredit = await cdp.eval<boolean>(`(() => {
      const btn = Array.from(document.querySelectorAll('button')).find((b) =>
        new RegExp('Credit / (New )?Udhaar', 'i').test(b.innerText || '')
      );
      if (!btn) return false;
      btn.click();
      return true;
    })()`);
    assert.ok(clickedCredit, 'Credit navigation button must exist on HomePage');

    await waitForCondition(
      cdp,
      `Boolean(document.querySelector('[data-testid="credit-customer-search-input"]'))`,
      'Credit page loaded'
    );

    // TEST 1 & TEST 8: Search by Name ("Tariq Mahmood") -> both distinguished by ID & mobile, NEVER auto-selected
    await setInputValueReact(cdp, '[data-testid="credit-customer-search-input"]', 'Tariq Mahmood');
    await waitForCondition(
      cdp,
      `Boolean(document.querySelector('[data-testid="credit-search-result-cust-tariq-1"]')) && Boolean(document.querySelector('[data-testid="credit-search-result-cust-tariq-2"]')) && Boolean(document.querySelector('[data-testid="credit-no-customer-prompt"]'))`,
      'Both duplicate-name Tariq Mahmood entries shown cleanly without auto-selection'
    );

    // TEST 2: Search by Mobile Number ("03002222222") -> only Block B Tariq
    await setInputValueReact(cdp, '[data-testid="credit-customer-search-input"]', '03002222222');
    await waitForCondition(
      cdp,
      `!document.querySelector('[data-testid="credit-search-result-cust-tariq-1"]') && Boolean(document.querySelector('[data-testid="credit-search-result-cust-tariq-2"]'))`,
      'Search by mobile number finds exact Tariq #2'
    );

    // TEST 3: Search by Customer ID ("WM-C-1001") -> only Block A Tariq
    await setInputValueReact(cdp, '[data-testid="credit-customer-search-input"]', 'WM-C-1001');
    await waitForCondition(
      cdp,
      `Boolean(document.querySelector('[data-testid="credit-search-result-cust-tariq-1"]')) && !document.querySelector('[data-testid="credit-search-result-cust-tariq-2"]')`,
      'Search by Customer ID finds exact Tariq #1'
    );

    // TEST 4: Add New Customer inside Credit Page (duplicate check + auto-select after save)
    await setInputValueReact(cdp, '[data-testid="credit-customer-search-input"]', '');
    await cdp.eval(`document.querySelector('[data-testid="credit-add-new-customer-btn"]').click()`);
    await waitForCondition(
      cdp,
      `Boolean(document.querySelector('[data-testid="credit-new-customer-form"]'))`,
      'Add New Customer form open in Credit page'
    );

    // Duplicate phone test
    await setInputValueReact(cdp, '[data-testid="credit-new-cust-name"]', 'Zainab Store');
    await setInputValueReact(cdp, '[data-testid="credit-new-cust-phone"]', '03001111111');
    await cdp.eval(`document.querySelector('[data-testid="credit-new-cust-save-btn"]').click()`);
    await waitForCondition(
      cdp,
      `document.body.innerText.includes('Existing customer found')`,
      'Duplicate phone rejected with clear existing customer prompt'
    );

    // Unique phone -> save & auto-select
    await setInputValueReact(cdp, '[data-testid="credit-new-cust-phone"]', '0321-9876543');
    await setInputValueReact(cdp, '[data-testid="credit-new-cust-address"]', 'Main Market Lane 3');
    await cdp.eval(`document.querySelector('[data-testid="credit-new-cust-save-btn"]').click()`);
    await waitForCondition(
      cdp,
      `document.querySelector('[data-testid="credit-selected-customer-card"]')?.innerText?.includes('Zainab Store') && document.querySelector('[data-testid="credit-selected-customer-card"]')?.innerText?.includes('WM-C-1003')`,
      'Newly created customer auto-selected with unique WM-C-1003 ID'
    );

    // TEST 5: Add Credit (5,000) with Date, Time, Description, Storekeeper Name
    await setInputValueReact(cdp, '[data-testid="credit-amount-input"]', '5000');
    await setInputValueReact(cdp, '[data-testid="credit-time-input"]', '14:30');
    await setInputValueReact(cdp, '[data-testid="credit-details-input"]', 'Monthly Sugar & Flour');
    await setInputValueReact(cdp, '[data-testid="credit-storekeeper-input"]', 'Waqas Cashier');
    await cdp.eval(`document.querySelector('[data-testid="credit-save-btn"]').click()`);
    await waitForCondition(
      cdp,
      `document.body.innerText.includes('Monthly Sugar & Flour') && document.body.innerText.includes('Waqas Cashier')`,
      'Saved credit entry visible in Recent Credit list'
    );

    // Switch to Customer Udhaar tab -> search Zainab by ID WM-C-1003 -> verify Total Credit = 5,000
    await cdp.eval(`document.querySelector('[data-testid="tab-udhaar-page"]').click()`);
    await waitForCondition(
      cdp,
      `Boolean(document.querySelector('[data-testid="udhaar-customer-search-input"]'))`,
      'Customer Udhaar search ready'
    );
    await setInputValueReact(cdp, '[data-testid="udhaar-customer-search-input"]', 'WM-C-1003');
    await waitForCondition(
      cdp,
      `document.body.innerText.includes('Zainab Store') && document.body.innerText.includes('5,000')`,
      'Zainab Store found by Customer ID in Customer Udhaar'
    );
    await cdp.eval(`(() => {
      const btn = Array.from(document.querySelectorAll('button')).find((b) => /View Ledger|Open Ledger/i.test(b.innerText || ''));
      btn?.click();
    })()`);
    await waitForCondition(
      cdp,
      `Boolean(document.querySelector('[data-testid="selected-customer-account-view"]'))`,
      'Selected customer account view open'
    );
    const balAfterCredit = await cdp.eval<string>(
      `document.querySelector('[data-testid="selected-customer-remaining-balance"]')?.textContent?.trim() || ''`
    );
    assert.ok(balAfterCredit.includes('5,000'), `Remaining balance must be Rs. 5,000, got ${balAfterCredit}`);

    // TEST 6: Receive Partial Payment (2,000 -> Remaining 3,000)
    await cdp.eval(`document.querySelector('[data-testid="udhaar-receive-payment-btn"]').click()`);
    await waitForCondition(
      cdp,
      `Boolean(document.querySelector('[data-testid="entry-modal-amount-input"]'))`,
      'Receive payment modal open'
    );
    await setInputValueReact(cdp, '[data-testid="entry-modal-amount-input"]', '2000');
    await setInputValueReact(cdp, '[data-testid="entry-modal-details-input"]', 'Partial Cash Recovery');
    await setInputValueReact(cdp, '[data-testid="entry-modal-storekeeper-input"]', 'Bilal Counter');
    await cdp.eval(`document.querySelector('[data-testid="entry-modal-save-btn"]').click()`);
    await waitForCondition(
      cdp,
      `(document.querySelector('[data-testid="selected-customer-remaining-balance"]')?.textContent || '').includes('3,000')`,
      'Partial payment reduced remaining Udhaar to Rs. 3,000'
    );

    // Verify Restored Original Light-Theme Customer Udhaar & Transaction History
    const restoredUdhaarCheck = await cdp.eval<any>(`(() => {
      const creditEl = document.querySelector('[data-testid="selected-customer-total-credit"]')?.textContent?.trim() || '';
      const receivedEl = document.querySelector('[data-testid="selected-customer-total-received"]')?.textContent?.trim() || '';
      const remainingEl = document.querySelector('[data-testid="selected-customer-remaining-balance"]')?.textContent?.trim() || '';
      const accountEl = document.querySelector('[data-testid="selected-customer-account-view"]');
      const hasAddedHistoryFilter = Boolean(document.querySelector('[data-testid="udhaar-history-search-input"]'));
      const rootEl = accountEl?.closest('.min-h-full');
      const bg = rootEl ? window.getComputedStyle(rootEl).backgroundColor : '';
      return {
        credit: creditEl,
        received: receivedEl,
        remaining: remainingEl,
        body: accountEl?.innerText || '',
        hasAddedHistoryFilter,
        bg,
      };
    })()`);
    assert.ok(restoredUdhaarCheck.credit.includes('5,000'));
    assert.ok(restoredUdhaarCheck.received.includes('2,000'));
    assert.ok(restoredUdhaarCheck.remaining.includes('3,000'));
    assert.ok(
      restoredUdhaarCheck.body.includes('Monthly Sugar & Flour') &&
        restoredUdhaarCheck.body.includes('Partial Cash Recovery') &&
        restoredUdhaarCheck.body.includes('02:30 PM') &&
        restoredUdhaarCheck.body.includes('Waqas Cashier')
    );
    assert.equal(
      restoredUdhaarCheck.hasAddedHistoryFilter,
      false,
      'Restored Customer Udhaar must not contain unwanted extra history filter bar'
    );
    assert.ok(
      restoredUdhaarCheck.bg.includes('248, 250, 252') || !restoredUdhaarCheck.bg.includes('10, 11, 14'),
      `Restored Customer Udhaar must use original light background, got ${restoredUdhaarCheck.bg}`
    );

    // TEST 9: Edit transaction (5,000 -> 4,500 => remaining becomes 2,500, NO duplicate rows)
    await cdp.eval(`(() => {
      const editBtn = Array.from(document.querySelectorAll('[data-testid^="edit-ledger-CRED-"]'))[0];
      editBtn?.click();
    })()`);
    await waitForCondition(
      cdp,
      `Boolean(document.querySelector('[data-testid="entry-modal-amount-input"]'))`,
      'Edit transaction modal open'
    );
    await setInputValueReact(cdp, '[data-testid="entry-modal-amount-input"]', '4500');
    await cdp.eval(`document.querySelector('[data-testid="entry-modal-save-btn"]').click()`);
    await waitForCondition(
      cdp,
      `(document.querySelector('[data-testid="selected-customer-remaining-balance"]')?.textContent || '').includes('2,500')`,
      'Edited Credit updated Remaining Balance to 2,500 without duplicate rows'
    );

    // Navigate back to Credit Page -> select existing customer Tariq Mahmood #2 (WM-C-1002) and add Credit Rs. 1,250
    await cdp.eval(`document.querySelector('[data-testid="page-header-back-btn"]').click()`);
    await waitForCondition(
      cdp,
      `document.body.innerText.includes('Credit / New Udhaar') || document.body.innerText.includes('Credit / Udhaar')`,
      'Home visible before existing-customer Credit test'
    );
    await cdp.eval(`(() => {
      const btn = Array.from(document.querySelectorAll('button')).find((b) =>
        new RegExp('Credit / (New )?Udhaar', 'i').test(b.innerText || '')
      );
      btn?.click();
    })()`);
    await waitForCondition(
      cdp,
      `Boolean(document.querySelector('[data-testid="credit-customer-search-input"]'))`,
      'Credit page reopened for existing customer test'
    );
    await setInputValueReact(cdp, '[data-testid="credit-customer-search-input"]', 'WM-C-1002');
    await waitForCondition(
      cdp,
      `Boolean(document.querySelector('[data-testid="credit-search-result-cust-tariq-2"]'))`,
      'Existing customer Tariq #2 found by Customer ID'
    );
    await cdp.eval(`document.querySelector('[data-testid="credit-search-result-cust-tariq-2"]').click()`);
    await waitForCondition(
      cdp,
      `document.querySelector('[data-testid="credit-selected-customer-card"]')?.innerText?.includes('WM-C-1002')`,
      'Tariq #2 selected in Credit'
    );
    await setInputValueReact(cdp, '[data-testid="credit-amount-input"]', '1250');
    await setInputValueReact(cdp, '[data-testid="credit-time-input"]', '16:45');
    await setInputValueReact(cdp, '[data-testid="credit-details-input"]', 'Counter Rice Credit');
    await cdp.eval(`document.querySelector('[data-testid="credit-save-btn"]').click()`);
    await waitForCondition(
      cdp,
      `document.body.innerText.includes('Counter Rice Credit')`,
      'Existing customer Credit saved cleanly'
    );

    // Verify Tariq #2's existing Udhaar account updated automatically and Tariq #1 stayed untouched
    await cdp.eval(`document.querySelector('[data-testid="tab-udhaar-page"]').click()`);
    await waitForCondition(
      cdp,
      `Boolean(document.querySelector('[data-testid="udhaar-customer-search-input"]'))`,
      'Customer Udhaar opened to check existing customer sync'
    );
    await setInputValueReact(cdp, '[data-testid="udhaar-customer-search-input"]', 'Tariq Mahmood');
    await waitForCondition(
      cdp,
      `document.querySelector('[data-testid="customer-row-cust-tariq-2"]')?.innerText?.includes('1,250')`,
      'Tariq #2 row updated to Rs. 1,250 automatically'
    );
    const tariq1Text = await cdp.eval<string>(
      `document.querySelector('[data-testid="customer-row-cust-tariq-1"]')?.innerText || ''`
    );
    assert.ok(!tariq1Text.includes('1,250'), 'Duplicate-name customer Tariq #1 must remain unaffected');

    // TEST 10: Check Daily Hisab & Details Daily Hisab live sync
    await cdp.eval(`document.querySelector('[data-testid="page-header-back-btn"]').click()`);
    await waitForCondition(cdp, `document.body.innerText.includes('Daily Hisab')`, 'Back on Home');
    await cdp.eval(`(() => {
      const btn = Array.from(document.querySelectorAll('button')).find(
        (b) => /Daily Hisab/i.test(b.innerText || '') && !/Details Daily Hisab/i.test(b.innerText || '')
      );
      btn?.click();
    })()`);
    await waitForCondition(cdp, `Boolean(document.querySelector('[data-testid="daily-hisab-table"]'))`, 'Daily Hisab visible');

    // Verify Daily Hisab Credit (4,500 + 1,250 = 5,750) & Recovery (2,000)
    const dailyHisabText = await cdp.eval<string>(`document.querySelector('[data-testid="daily-hisab-table"]')?.innerText || ''`);
    assert.ok(dailyHisabText.includes('5,750') && dailyHisabText.includes('2,000'), 'Daily Hisab automatically reflects Credit 5,750 and Recovery 2,000');

    // Open Details Daily Hisab -> verify Zainab Store + Tariq #2 Credit & Zainab Recovery kept separate with date & time
    await cdp.eval(`document.querySelector('[data-testid="page-header-back-btn"]').click()`);
    await waitForCondition(cdp, `document.body.innerText.includes('Details Daily Hisab')`, 'Back on Home');
    await cdp.eval(`(() => {
      const btn = Array.from(document.querySelectorAll('button')).find((b) => /Details Daily Hisab/i.test(b.innerText || ''));
      btn?.click();
    })()`);
    await waitForCondition(cdp, `Boolean(document.querySelector('[data-testid="section-qarz"]'))`, 'Details Daily Hisab loaded');

    const detailsQarzAndRec = await cdp.eval<any>(`({
      qarz: document.querySelector('[data-testid="section-qarz"]')?.innerText || '',
      karaz: document.querySelector('[data-testid="section-karaz-receive"]')?.innerText || '',
    })`);
    assert.ok(
      detailsQarzAndRec.qarz.includes('Zainab Store') &&
        detailsQarzAndRec.qarz.includes('4,500') &&
        detailsQarzAndRec.qarz.includes('02:30 PM')
    );
    assert.ok(
      detailsQarzAndRec.qarz.includes('Tariq Mahmood') &&
        detailsQarzAndRec.qarz.includes('WM-C-1002') &&
        detailsQarzAndRec.qarz.includes('1,250') &&
        detailsQarzAndRec.qarz.includes('04:45 PM')
    );
    assert.ok(detailsQarzAndRec.karaz.includes('Zainab Store') && detailsQarzAndRec.karaz.includes('2,000'));
    assert.ok(!detailsQarzAndRec.karaz.includes('Counter Rice Credit'), 'Credit and Received entries remain separate');

    // Navigate back to Customer Udhaar -> Zainab Store -> Full Payment (2,500 -> Remaining 0)
    await cdp.eval(`document.querySelector('[data-testid="page-header-back-btn"]').click()`);
    await waitForCondition(cdp, `document.body.innerText.includes('Customer Udhaar')`, 'Home visible');
    await cdp.eval(`(() => {
      const btn = Array.from(document.querySelectorAll('button')).find((b) => /^Customer Udhaar$/i.test((b.innerText || '').trim()));
      btn?.click();
    })()`);
    await waitForCondition(cdp, `Boolean(document.querySelector('[data-testid="udhaar-customer-search-input"]'))`, 'Customer Udhaar open');
    await setInputValueReact(cdp, '[data-testid="udhaar-customer-search-input"]', 'Zainab Store');
    await waitForCondition(cdp, `document.body.innerText.includes('Zainab Store')`, 'Zainab visible');
    await cdp.eval(`(() => {
      const btn = Array.from(document.querySelectorAll('button')).find((b) => /View Ledger|Open Ledger/i.test(b.innerText || ''));
      btn?.click();
    })()`);
    await waitForCondition(cdp, `Boolean(document.querySelector('[data-testid="udhaar-receive-payment-btn"]'))`, 'Zainab ledger open');

    // TEST 7: Full Payment using Full Pay button
    await cdp.eval(`document.querySelector('[data-testid="udhaar-receive-payment-btn"]').click()`);
    await waitForCondition(cdp, `Boolean(document.querySelector('[data-testid="entry-modal-full-pay-btn"]'))`, 'Full Pay btn visible');
    await cdp.eval(`document.querySelector('[data-testid="entry-modal-full-pay-btn"]').click()`);
    await cdp.eval(`document.querySelector('[data-testid="entry-modal-save-btn"]').click()`);
    await waitForCondition(
      cdp,
      `(document.querySelector('[data-testid="selected-customer-remaining-balance"]')?.textContent || '').trim() === 'Rs. 0'`,
      'Full payment settled Remaining Udhaar to Rs. 0'
    );

    // Wait for serialized server sync flush, then TEST 11: Verify server DB + Reload browser & verify persisted state cleanly with 0 duplicates
    let srvCusts: Customer[] = [];
    let srvLedgers: CustomerLedgerEntry[] = [];
    let zainabCust: Customer | undefined;
    let zainabEntries: CustomerLedgerEntry[] = [];
    const syncDeadline = Date.now() + 4500;
    while (Date.now() < syncDeadline) {
      const storeCheckRes = await fetch(`${baseUrl}/api/shop/backup/export`, { headers: authHeaders });
      const storeCheckJson: any = await storeCheckRes.json();
      srvCusts = storeCheckJson?.backup?.storeDb?.customers || [];
      srvLedgers = storeCheckJson?.backup?.storeDb?.customerLedgers || [];
      zainabCust = srvCusts.find((c) => c.name === 'Zainab Store');
      zainabEntries = zainabCust ? srvLedgers.filter((e) => e.customerId === zainabCust!.id) : [];
      if (zainabCust && zainabEntries.length === 3) break;
      await new Promise((r) => setTimeout(r, 150));
    }
    const legacyCust = srvCusts.find((c) => c.id === 'cust-legacy-keep');
    assert.ok(legacyCust && legacyCust.previousBalance === 1500, 'Pre-existing customer data preserved');
    assert.ok(zainabCust && zainabCust.customerCode === 'WM-C-1003', 'New customer persisted with permanent ID');
    assert.equal(
      zainabEntries.length,
      3,
      `Exactly 3 transactions (1 Credit + 2 Payments), zero duplicates. Found: ${JSON.stringify(zainabEntries)}`
    );
    const legacyStats = computeCustomerLedgerStats(legacyCust, srvLedgers);
    assert.equal(legacyStats.remainingBalance, 2000, 'Legacy customer balance untouched at 2,000');

    // Real Page.reload to verify client reloads cleanly from server without losing or duplicating records
    await cdp.send('Page.reload', { ignoreCache: false });
    await waitForCondition(
      cdp,
      `document.body.innerText.includes('Customer Udhaar')`,
      'HomePage reloaded cleanly after server sync'
    );
    await cdp.eval(`(() => {
      const btn = Array.from(document.querySelectorAll('button')).find((b) => /^Customer Udhaar$/i.test((b.innerText || '').trim()));
      btn?.click();
    })()`);
    await waitForCondition(
      cdp,
      `Boolean(document.querySelector('[data-testid="udhaar-customer-search-input"]'))`,
      'Customer Udhaar reopened after reload'
    );
    await setInputValueReact(cdp, '[data-testid="udhaar-customer-search-input"]', 'Zainab Store');
    await waitForCondition(cdp, `document.body.innerText.includes('Zainab Store')`, 'Zainab Store visible after reload');
    await cdp.eval(`(() => {
      const btn = Array.from(document.querySelectorAll('button')).find((b) => /View Ledger|Open Ledger/i.test(b.innerText || ''));
      btn?.click();
    })()`);
    await waitForCondition(
      cdp,
      `(document.querySelector('[data-testid="selected-customer-remaining-balance"]')?.textContent || '').trim() === 'Rs. 0' && document.querySelectorAll('tbody tr[data-testid^="history-row-"]').length === 3`,
      'Reloaded Zainab Store ledger shows Rs. 0 remaining and exact 3 history rows'
    );

    // TEST 12: Mobile Responsiveness (390x844) & Zero Horizontal Overflow
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 2,
      mobile: true,
    });
    await cdp.eval(`document.querySelector('[data-testid="page-header-back-btn"]').click()`);
    await waitForCondition(
      cdp,
      `document.body.innerText.includes('Credit / New Udhaar') || document.body.innerText.includes('Credit / Udhaar')`,
      'HomePage mobile loaded'
    );
    await cdp.eval(`(() => {
      const btn = Array.from(document.querySelectorAll('button')).find((b) =>
        new RegExp('Credit / (New )?Udhaar', 'i').test(b.innerText || '')
      );
      btn?.click();
    })()`);
    await waitForCondition(
      cdp,
      `Boolean(document.querySelector('[data-testid="credit-customer-search-input"]'))`,
      'Credit page mobile rendered'
    );
    const mobileOverflowCredit = await cdp.eval<number>(
      `document.documentElement.scrollWidth - window.innerWidth`
    );
    assert.ok(mobileOverflowCredit <= 2, `Mobile Credit view overflowed by ${mobileOverflowCredit}px`);

    await cdp.eval(`document.querySelector('[data-testid="tab-udhaar-page"]').click()`);
    await waitForCondition(
      cdp,
      `Boolean(document.querySelector('[data-testid="udhaar-customers-mobile-list"]'))`,
      'Mobile Customer Udhaar list visible'
    );
    const mobileOverflowUdhaar = await cdp.eval<number>(
      `document.documentElement.scrollWidth - window.innerWidth`
    );
    assert.ok(mobileOverflowUdhaar <= 2, `Mobile Udhaar view overflowed by ${mobileOverflowUdhaar}px`);

    await cdp.eval(`(() => {
      const btn = Array.from(document.querySelectorAll('button')).find((b) => /View Ledger|Open Ledger/i.test(b.innerText || ''));
      btn?.click();
    })()`);
    await waitForCondition(
      cdp,
      `Boolean(document.querySelector('[data-testid="selected-customer-account-view"]'))`,
      'Mobile Customer Udhaar account view visible'
    );
    const mobileOverflowAccount = await cdp.eval<number>(
      `document.documentElement.scrollWidth - window.innerWidth`
    );
    assert.ok(mobileOverflowAccount <= 2, `Mobile Udhaar account view overflowed by ${mobileOverflowAccount}px`);

    // Check zero runtime console/page errors
    const errs = await cdp.eval<string[]>(`window.__e2eErrors || []`);
    assert.equal(errs.length, 0, `Unexpected browser errors: ${errs.join('\n')}`);

    console.log('✓ All 12 Credit & Customer Udhaar E2E scenarios passed (Desktop + Mobile, 0 errors)!');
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
  runUnitTests();
  await runFullE2E();
  console.log('ALL CREDIT & CUSTOMER UDHAAR SYSTEM TESTS PASSED.');
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

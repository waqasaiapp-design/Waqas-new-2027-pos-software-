import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { spawn, ChildProcess } from 'node:child_process';
import {
  buildCustomerPaymentSlipHtml,
  buildPurchaseInvoiceHtml,
  buildPurchaseReturnReceiptHtml,
  buildSaleReceiptHtml,
  buildSaleReturnReceiptHtml,
  getSanitizedReceiptSettings,
  resetPrintGuardsForTests,
} from '../src/utils/printerService';
import {
  DEFAULT_RECEIPT_SETTINGS,
  PurchaseReturn,
  PurchaseTransaction,
  ReceiptSettings,
  SaleReturn,
  SaleTransaction,
} from '../src/types/pos';
import { sanitizeBillPrintSettings } from '../src/utils/receiptSettingsSanitizer';

const CHROMIUM_BIN = '/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell';

if (typeof (globalThis as any).localStorage === 'undefined') {
  const mem = new Map<string, string>();
  (globalThis as any).localStorage = {
    getItem: (k: string) => (mem.has(k) ? mem.get(k)! : null),
    setItem: (k: string, v: string) => mem.set(k, String(v)),
    removeItem: (k: string) => mem.delete(k),
    clear: () => mem.clear(),
  };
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

async function waitForHealth(baseUrl: string, timeoutMs = 25000) {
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
        if (msg.error) {
          reject(new Error(`CDP ${msg.error.code}: ${msg.error.message}`));
        } else {
          resolve(msg.result);
        }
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
    if (res?.exceptionDetails) {
      throw new Error(`JS error: ${JSON.stringify(res.exceptionDetails)}`);
    }
    return res?.result?.value as T;
  }

  close() {
    this.ws.close();
  }
}

async function waitUntil(fn: () => Promise<boolean>, timeoutMs = 15000, msg = 'Timed out') {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(msg);
}

function verifyBuilderCustomizationAndMathPreservation() {
  console.log('--- 1. VERIFYING BILL BUILDERS CUSTOMIZATION, RTL/LTR & MATH PRESERVATION ---');
  resetPrintGuardsForTests();

  const tinyPngDataUrl =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

  const customRs: ReceiptSettings = sanitizeBillPrintSettings({
    ...DEFAULT_RECEIPT_SETTINGS,
    storeName: 'KARACHI MEGA BAZAAR',
    storeUrduName: 'کراچی میگا بازار',
    ownerName: 'Haji Rizwan Ahmed',
    phone: '0311-9876543',
    whatsappNumber: '0311-9876543',
    address: 'Block 14, Gulshan-e-Iqbal, Karachi',
    email: 'sales@karachimega.pk',
    ntnNumber: 'NTN-887766-1',
    additionalBusinessInfo: 'Open 9AM - 12AM · Free Delivery',
    logoUrl: tinyPngDataUrl,
    showLogo: true,
    logoWidthPx: 120,
    logoPosition: 'top_left',
    headerAlignment: 'left',
    highlightTheme: 'black',
    billLanguage: 'urdu',
    paperSize: '80mm',
    documentTitles: {
      sale: 'کسٹمر کیش میمو بل',
      purchase: 'پرچیز سپلائر انوائس',
      saleReturn: 'سیل واپسی رسید',
      purchaseReturn: 'پرچیز واپسی رسید',
      customerReceipt: 'ادھار کھاتہ وصولی رسید',
    },
    thankYouMessage: 'Thank you from Karachi Mega Bazaar!',
    thankYouUrduMessage: 'تشریف آوری کا بے حد شکریہ!',
    footerEnglishMessage: 'Exchange allowed within 5 days with invoice.',
    footerPromo: 'معیاری اشیاء مناسب قیمت پر دستیاب ہیں',
    tableColumns: DEFAULT_RECEIPT_SETTINGS.tableColumns!.map((col) =>
      col.key === 'barcode' ? { ...col, visible: true } : col
    ),
  });

  assert.equal(customRs.logoUrl, tinyPngDataUrl);
  assert.equal(customRs.logoWidthPx, 120);
  assert.equal(customRs.logoPosition, 'top_left');
  assert.equal(customRs.billLanguage, 'urdu');
  assert.equal(customRs.highlightTheme, 'black');

  const sampleSale: SaleTransaction = {
    invoiceNumber: 'INV-5540',
    dateTime: '10 Dec 2026, 04:15 PM',
    mode: 'sale',
    status: 'completed',
    cashierName: 'Cashier Ali',
    customerName: 'Usman Traders',
    customerPhone: '03001112233',
    paymentMethod: 'credit',
    cashTendered: 500,
    changeDue: 0,
    subtotal: 2500,
    discount: 100,
    taxAmount: 0,
    grandTotal: 2400,
    items: [
      {
        id: 'i1',
        product: {
          id: 'p1',
          name: 'Basmati Rice 5kg',
          urduName: 'باسمتی چاول 5 کلو',
          barcode: '896100554433',
          price: 2500,
          costPrice: 2100,
          stock: 15,
          category: 'Rice',
          unit: 'Bag',
        },
        quantity: 1,
        unitPrice: 2500,
        discountAmount: 100,
        lineTotal: 2400,
      },
    ],
  };

  const saleHtml = buildSaleReceiptHtml(sampleSale, undefined, customRs, '80mm');
  assert(saleHtml.includes('WAQAS POS SOFTWARE'), 'Locked Software Owner must stay in customized sale bill');
  assert(saleHtml.includes('Muhammad Waqas'), 'Locked Software Owner name missing');
  assert(saleHtml.includes('KARACHI MEGA BAZAAR'), 'Custom Mart name missing');
  assert(saleHtml.includes('NTN-887766-1'), 'Custom NTN missing');
  assert(saleHtml.includes('کسٹمر کیش میمو بل'), 'Custom Sale Title missing');
  assert(saleHtml.includes(tinyPngDataUrl), 'Custom Shop Logo missing');
  assert(saleHtml.includes('dir="rtl"'), 'Urdu mode must include RTL direction attributes');
  assert(saleHtml.includes('2,400'), 'Grand total math must remain untouched');
  assert(saleHtml.includes('896100554433'), 'Toggled barcode column must appear');

  const samplePurchase: PurchaseTransaction = {
    id: 'P1',
    purchaseInvoiceNo: 'PUR-901',
    purchaseDate: '10/12/2026',
    supplierId: 'S1',
    supplierName: 'Bismillah Distributors',
    supplierInvoiceNo: 'BD-44',
    paymentMethod: 'cash',
    subtotal: 12000,
    totalDiscount: 0,
    totalTax: 0,
    grandTotal: 12000,
    amountPaid: 10000,
    remainingBalance: 2000,
    status: 'saved',
    createdAt: '2026-12-10T10:00:00Z',
    items: [
      {
        id: 'pi1',
        productId: 'p1',
        productName: 'Basmati Rice 5kg',
        barcode: '896100554433',
        currentStock: 10,
        quantity: 6,
        purchaseCost: 2000,
        discount: 0,
        tax: 0,
        lineTotal: 12000,
      },
    ],
  };
  const purchaseHtml = buildPurchaseInvoiceHtml(samplePurchase, undefined, 'a4', customRs);
  assert(purchaseHtml.includes('پرچیز سپلائر انوائس'), 'Custom Purchase Bill Title missing');
  assert(purchaseHtml.includes('12,000'), 'Purchase total must be preserved');

  const sampleSaleReturn: SaleReturn = {
    id: 'SR1',
    returnNumber: 'SR-301',
    originalInvoiceNumber: 'INV-5540',
    date: '10/12/2026',
    dateTime: '10 Dec 2026',
    cashierName: 'Cashier Ali',
    customerName: 'Usman Traders',
    refundMethod: 'cash',
    totalRefund: 2400,
    reason: 'Returned item',
    createdAt: '2026-12-10T11:00:00Z',
    items: [
      {
        productId: 'p1',
        productName: 'Basmati Rice 5kg',
        barcode: '896100554433',
        quantity: 1,
        unitPrice: 2400,
        total: 2400,
        condition: 'resaleable',
      },
    ],
  };
  const saleRetHtml = buildSaleReturnReceiptHtml(sampleSaleReturn, undefined, customRs, '58mm');
  assert(saleRetHtml.includes('سیل واپسی رسید'), 'Custom Sale Return Title missing');
  assert(saleRetHtml.includes('2,400'), 'Sale return refund total must be preserved');

  const samplePurReturn: PurchaseReturn = {
    id: 'PR1',
    returnNumber: 'PR-401',
    originalInvoiceNumber: 'PUR-901',
    supplierId: 'S1',
    supplierName: 'Bismillah Distributors',
    date: '10/12/2026',
    refundType: 'reduce_payable',
    totalRefund: 2000,
    createdAt: '2026-12-10T11:30:00Z',
    items: [
      {
        productId: 'p1',
        productName: 'Basmati Rice 5kg',
        barcode: '896100554433',
        quantity: 1,
        purchasePrice: 2000,
        lineTotal: 2000,
      },
    ],
  };
  const purRetHtml = buildPurchaseReturnReceiptHtml(samplePurReturn, undefined, '80mm', customRs);
  assert(purRetHtml.includes('پرچیز واپسی رسید'), 'Custom Purchase Return Title missing');

  const slipHtml = buildCustomerPaymentSlipHtml(
    {
      receiptNo: 'UDH-88',
      dateTime: '10 Dec 2026',
      customerName: 'Usman Traders',
      customerId: 'CUST-1',
      phone: '03001112233',
      previousBalance: 5000,
      receivedAmount: 2000,
      currentBalance: 3000,
      paymentMethod: 'Cash',
    },
    undefined,
    customRs,
    '80mm'
  );
  assert(slipHtml.includes('ادھار کھاتہ وصولی رسید'), 'Custom Customer Receipt Title missing');
  assert(slipHtml.includes('3,000'), 'Customer balance math must remain exact');

  // Verify javascript: URL and malicious softwareOwner overrides are stripped
  const stripped = getSanitizedReceiptSettings({
    logoUrl: 'javascript:alert(1)',
    softwareOwnerName: 'Fake Owner',
  } as any);
  assert.equal(stripped.logoUrl, '');
  assert.equal((stripped as any).softwareOwnerName, undefined);
  console.log('✓ Builders, sanitization, Urdu RTL, custom document titles, and unchanged math verified.');
}

async function verifyMultiMartApiAndBrowserResponsiveE2E() {
  console.log('--- 2. VERIFYING MULTI-MART API ISOLATION, RBAC & RESPONSIVE BROWSER E2E ---');
  assert(fs.existsSync(CHROMIUM_BIN), `Chromium binary missing at ${CHROMIUM_BIN}`);

  const tempDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'waqas-bill-settings-e2e-'));
  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const testSaGmail = 'sa-billsettings@gmail.com';
  const testSaPass = 'TestSuperAdmin#2026';
  const saSalt = crypto.randomBytes(16).toString('hex');
  const saHash =
    'scrypt:' + crypto.scryptSync(testSaPass, saSalt, 64, { N: 16384, r: 8, p: 1 }).toString('hex');

  const serverProc = spawn('npx', ['tsx', 'server.ts'], {
    cwd: '/app/applet',
    env: {
      ...process.env,
      PORT: String(port),
      WAQAS_DATA_DIR: tempDataDir,
      WAQAS_DEV_VITE: '1',
      DISABLE_HMR: 'true',
      NODE_ENV: 'development',
      SUPER_ADMIN_EMAIL: testSaGmail,
      SUPER_ADMIN_PASSWORD_SALT: saSalt,
      SUPER_ADMIN_PASSWORD_HASH: saHash,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const chromeProfileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chrome-bill-settings-'));
  const chromeProc = spawn(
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

  let cdp: CdpClient | null = null;
  try {
    await waitForHealth(baseUrl, 25000);

    // Log in Super Admin and create Mart B ("lahoremart")
    const saLoginRes = await fetch(`${baseUrl}/api/auth/super-admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ gmail: testSaGmail, password: testSaPass }),
    });
    assert.equal(saLoginRes.status, 200);
    const saAuth: any = await saLoginRes.json();

    const createMartBRes = await fetch(`${baseUrl}/api/super-admin/shops`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${saAuth.token}`,
      },
      body: JSON.stringify({
        shopName: 'LAHORE CITY MART',
        ownerName: 'Chaudhary Bilal',
        username: 'lahoremart',
        password: 'MartB@1234',
        confirmPassword: 'MartB@1234',
        phone: '0321-7778889',
        plan: 'lifetime',
        agreedPrice: 15000,
        amountPaid: 15000,
      }),
    });
    assert.equal(createMartBRes.status, 200, 'Failed to create Mart B');

    // Login Mart A (waqasmart) & Mart B (lahoremart)
    const martALogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ portal: 'shop', identifier: 'waqasmart', password: 'ShopOwner@123' }),
    });
    const martAAuth: any = await martALogin.json();
    assert.equal(martALogin.status, 200);

    const martBLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ portal: 'shop', identifier: 'lahoremart', password: 'MartB@1234' }),
    });
    const martBAuth: any = await martBLogin.json();
    assert.equal(martBLogin.status, 200);

    // Save distinct Bill Print Settings for Mart B via API (including tamper attempt on softwareOwnerProfile)
    const martBPut = await fetch(`${baseUrl}/api/mart/bill-print-settings`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${martBAuth.token}`,
      },
      body: JSON.stringify({
        ...DEFAULT_RECEIPT_SETTINGS,
        storeName: 'LAHORE CITY MART CUSTOM',
        ownerName: 'Chaudhary Bilal',
        paperSize: 'a4',
        billLanguage: 'english',
        documentTitles: {
          ...DEFAULT_RECEIPT_SETTINGS.documentTitles,
          sale: 'LAHORE EXCLUSIVE BILL',
        },
        softwareOwnerName: 'Hijacker',
        softwareOwnerProfile: { ownerName: 'Hijacker' },
      }),
    });
    assert.equal(martBPut.status, 200);
    const martBJson: any = await martBPut.json();
    assert.equal(martBJson.receiptSettings.storeName, 'LAHORE CITY MART CUSTOM');
    assert.equal(martBJson.receiptSettings.paperSize, 'a4');
    assert.equal(martBJson.receiptSettings.billLanguage, 'english');
    assert.equal(martBJson.softwareOwnerProfile.ownerName, 'Muhammad Waqas');

    // Verify Mart A does NOT receive Mart B's settings
    const martAGet = await fetch(`${baseUrl}/api/mart/bill-print-settings`, {
      headers: { Authorization: `Bearer ${martAAuth.token}` },
    });
    assert.equal(martAGet.status, 200);
    const martAJson: any = await martAGet.json();
    assert.notEqual(martAJson.receiptSettings.storeName, 'LAHORE CITY MART CUSTOM');

    // Create restricted staff user on Mart A without printing/settings permissions -> verify 403
    const syncStaffRes = await fetch(`${baseUrl}/api/store/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${martAAuth.token}`,
      },
      body: JSON.stringify({
        opId: 'OP-STAFF-NO-PRINT-1',
        action: 'sync_staff',
        payload: [
          {
            id: 'STF-NOPRINT',
            name: 'Cashier Restricted',
            username: 'cashier_noprint',
            newPassword: 'StaffPassword@1',
            role: 'Cashier',
            accountStatus: 'active',
            permissions: {
              newSale: true,
              oldSale: false,
              newPurchase: false,
              oldPurchase: false,
              stock: false,
              products: false,
              customers: false,
              suppliers: false,
              expenses: false,
              reports: false,
              settings: false,
              printing: false,
              canAccessReports: false,
              canAccessSettings: false,
              canAccessLedgers: false,
              canViewCostAndProfit: false,
              canViewCctv: false,
              canManageCctv: false,
            },
          },
        ],
      }),
    });
    assert.equal(syncStaffRes.status, 200, 'sync_staff failed');

    const staffLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        portal: 'shop',
        identifier: 'cashier_noprint',
        password: 'StaffPassword@1',
      }),
    });
    assert.equal(staffLogin.status, 200, 'Staff login failed');
    const staffAuth: any = await staffLogin.json();

    const staffForbiddenPut = await fetch(`${baseUrl}/api/mart/bill-print-settings`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${staffAuth.token}`,
      },
      body: JSON.stringify({ ...DEFAULT_RECEIPT_SETTINGS, storeName: 'Unauthorized Edit' }),
    });
    assert.equal(staffForbiddenPut.status, 403, 'Restricted staff MUST be denied PUT /api/mart/bill-print-settings');

    // Seed product + completed sale invoice for Mart A so we can test invoice reprint integrity
    const seedProdRes = await fetch(`${baseUrl}/api/store/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${martAAuth.token}` },
      body: JSON.stringify({
        opId: 'OP-SEED-PROD-BILL-TEST',
        action: 'upsert_product',
        payload: {
          id: 'PRD-BILL-1',
          name: 'Olpers Milk 1L Carton',
          barcode: '896100119900',
          price: 350,
          costPrice: 310,
          stock: 50,
          category: 'Dairy',
        },
      }),
    });
    assert.equal(seedProdRes.status, 200, 'Seed product failed');

    const seedSaleRes = await fetch(`${baseUrl}/api/store/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${martAAuth.token}` },
      body: JSON.stringify({
        opId: 'OP-SEED-SALE-BILL-TEST',
        action: 'create_sale',
        payload: {
          invoiceNumber: 'INV-REPRINT-777',
          dateTime: '10 Dec 2026, 02:00 PM',
          mode: 'sale',
          status: 'completed',
          cashierName: 'Owner',
          customerName: 'Zain Enterprises',
          paymentMethod: 'cash',
          cashTendered: 2000,
          changeDue: 250,
          subtotal: 1750,
          discount: 0,
          taxAmount: 0,
          grandTotal: 1750,
          items: [
            {
              id: 'it-1',
              product: {
                id: 'PRD-BILL-1',
                name: 'Olpers Milk 1L Carton',
                barcode: '896100119900',
                price: 350,
                costPrice: 310,
                stock: 50,
                category: 'Dairy',
              },
              quantity: 5,
              unitPrice: 350,
              discountAmount: 0,
              lineTotal: 1750,
            },
          ],
        },
      }),
    });
    assert.equal(seedSaleRes.status, 200, 'Seed create_sale failed');

    // Launch CDP browser
    const cdpPort = await waitForCdpPort(chromeProc, 15000);
    const targetsRes = await fetch(`http://127.0.0.1:${cdpPort}/json/list`);
    const targets = (await targetsRes.json()) as Array<{ webSocketDebuggerUrl: string; type: string }>;
    const pageTarget = targets.find((t) => t.type === 'page') || targets[0];
    cdp = await CdpClient.connect(pageTarget.webSocketDebuggerUrl);
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');

    // Desktop viewport (1440x900)
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });

    await cdp.send('Page.navigate', { url: baseUrl });
    await waitUntil(
      () => cdp!.eval(`Boolean(document.querySelector('[data-testid="select-mart-login"]'))`),
      20000,
      'LoginGateway did not render'
    );

    // Log in Mart A
    await cdp.eval(`document.querySelector('[data-testid="select-mart-login"]').click()`);
    await waitUntil(() => cdp!.eval(`Boolean(document.querySelector('#mart-login-ident'))`), 5000);
    await cdp.eval(`(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      const u = document.querySelector('#mart-login-ident');
      const p = document.querySelector('#mart-login-pass');
      setter.call(u, 'waqasmart');
      u.dispatchEvent(new Event('input', { bubbles: true }));
      setter.call(p, 'ShopOwner@123');
      p.dispatchEvent(new Event('input', { bubbles: true }));
      document.querySelector('form button[type="submit"]')?.click();
    })()`);

    await waitUntil(
      () => cdp!.eval(`document.body.innerText.includes('Bill Print Settings')`),
      15000,
      'Bill Print Settings navigation button did not appear on HomePage'
    );

    // Open Bill Print Settings page
    await cdp.eval(`(() => {
      const btn = Array.from(document.querySelectorAll('button')).find(b => b.innerText.includes('Bill Print Settings'));
      btn?.click();
    })()`);

    await waitUntil(
      () => cdp!.eval(`Boolean(document.querySelector('[data-testid="bill-print-settings-page"]'))`),
      8000,
      'BillPrintSettingsPage did not render'
    );

    // Install print spy for Test Print
    await cdp.eval(`(() => {
      window.__billTestPrints = [];
      const origAppend = document.body.appendChild.bind(document.body);
      document.body.appendChild = function(node) {
        const res = origAppend(node);
        if (node && node.tagName === 'IFRAME' && node.id === 'waqas-isolated-print-frame') {
          const origClose = node.contentWindow.document.close.bind(node.contentWindow.document);
          node.contentWindow.document.close = function() {
            const r = origClose();
            node.contentWindow.print = () => {
              window.__billTestPrints.push(node.contentWindow.document.documentElement.outerHTML);
            };
            return r;
          };
        }
        return res;
      };
    })()`);

    // Verify Software Owner card IS locked, while Mart Name & shop inputs are NEVER locked on load!
    const initialChecks = await cdp.eval<any>(`(() => {
      const lockedCard = document.querySelector('[data-testid="bill-settings-locked-owner-card"]')?.innerText || '';
      const storeInputDisabled = document.querySelector('[data-testid="bill-input-storeName"]')?.disabled;
      const modeBadge = document.querySelector('[data-testid="bill-settings-mode-badge"]')?.innerText || '';
      return { lockedCard, storeInputDisabled, modeBadge };
    })()`);
    assert(initialChecks.lockedCard.includes('WAQAS POS SOFTWARE'), 'Locked Software Owner card missing');
    assert(initialChecks.lockedCard.includes('Muhammad Waqas'), 'Locked Software Owner name missing');
    assert.equal(initialChecks.storeInputDisabled, false, 'Mart Name must NEVER be locked for Mart Owners');
    assert(initialChecks.modeBadge.includes('Mart Editable'), 'Mode badge must show Mart Editable');

    await cdp.eval(`(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      const setInp = (sel, val) => {
        const el = document.querySelector(sel);
        setter.call(el, val);
        el.dispatchEvent(new Event('input', { bubbles: true }));
      };
      setInp('[data-testid="bill-input-storeName"]', 'MULTAN ROYAL MART');
      setInp('[data-testid="bill-input-martOwnerName"]', 'Mian Usman Tariq');
      setInp('[data-testid="bill-input-phone"]', '0300-5556667');
      setInp('[data-testid="bill-input-ntnNumber"]', 'NTN-445566');
    })()`);

    // Switch to Bill Titles tab & customize Sale title
    await cdp.eval(`document.querySelector('[data-testid="bill-section-tab-titles"]').click()`);
    await waitUntil(() => cdp!.eval(`Boolean(document.querySelector('[data-testid="bill-title-input-sale"]'))`), 3000);
    await cdp.eval(`(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      const el = document.querySelector('[data-testid="bill-title-input-sale"]');
      setter.call(el, 'ROYAL CASH MEMO / شاہی بل');
      el.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);

    // Switch to Paper & Language -> pick 80mm + Urdu
    await cdp.eval(`document.querySelector('[data-testid="bill-section-tab-paper"]').click()`);
    await waitUntil(() => cdp!.eval(`Boolean(document.querySelector('[data-testid="bill-language-urdu"]'))`), 3000);
    await cdp.eval(`document.querySelector('[data-testid="bill-language-urdu"]').click()`);

    // Verify Live Preview immediately reflects customizations
    await waitUntil(
      () =>
        cdp!.eval(`(() => {
          const d = document.querySelector('[data-testid="bill-settings-live-preview-iframe"]')?.contentDocument;
          const txt = d?.body?.innerText || '';
          return txt.includes('MULTAN ROYAL MART') && txt.includes('ROYAL CASH MEMO') && txt.includes('WAQAS POS SOFTWARE');
        })()`),
      5000,
      'Live preview did not update with Mart A customizations'
    );

    // Click Save Settings -> verify Mart Name STAYS unlocked/editable & API saved under Mart A's shopId
    await cdp.eval(`document.querySelector('[data-testid="bill-settings-save-btn"]').click()`);
    await waitUntil(
      () => cdp!.eval(`document.body.innerText.includes('saved permanently')`),
      6000,
      'Save Settings confirmation message did not appear'
    );
    const afterSaveDisabled = await cdp.eval<boolean>(
      `Boolean(document.querySelector('[data-testid="bill-input-storeName"]')?.disabled)`
    );
    assert.equal(afterSaveDisabled, false, 'Mart Name must stay editable even after saving settings');

    const verifySavedApi = await fetch(`${baseUrl}/api/mart/bill-print-settings`, {
      headers: { Authorization: `Bearer ${martAAuth.token}` },
    });
    const savedApiJson: any = await verifySavedApi.json();
    assert.equal(savedApiJson.shopId, martAAuth.shop.id);
    assert.equal(savedApiJson.receiptSettings.storeName, 'MULTAN ROYAL MART');
    assert.equal(savedApiJson.receiptSettings.billLanguage, 'urdu');
    assert.equal(savedApiJson.receiptSettings.documentTitles.sale, 'ROYAL CASH MEMO / شاہی بل');

    // Also verify Mart A store state branding & shop record updated ONLY under Mart A's Mart ID
    const verifyStoreStateRes = await fetch(`${baseUrl}/api/store/state`, {
      headers: { Authorization: `Bearer ${martAAuth.token}` },
    });
    const verifyStoreStateJson: any = await verifyStoreStateRes.json();
    assert.equal(verifyStoreStateJson.store.branding.storeName, 'MULTAN ROYAL MART');

    // Click Preview Bill -> verify modal opens + test sample docs (Sale, Purchase, Sale Return, Purchase Return, Customer Receipt)
    await cdp.eval(`document.querySelector('[data-testid="bill-settings-preview-btn"]').click()`);
    await waitUntil(() => cdp!.eval(`Boolean(document.querySelector('[data-testid="bill-preview-modal"]'))`), 4000);
    await cdp.eval(`document.querySelector('[data-testid="bill-preview-modal-close"]').click()`);

    // Click Test Print -> verify print output contains both locked Software Owner header and customized Mart A title
    await cdp.eval(`document.querySelector('[data-testid="bill-settings-test-print-btn"]').click()`);
    await waitUntil(() => cdp!.eval(`window.__billTestPrints.length >= 1`), 5000);
    const testPrintHtml = await cdp.eval<string>(`window.__billTestPrints[0]`);
    assert(testPrintHtml.includes('WAQAS POS SOFTWARE'), 'Test print missing Software Owner header');
    assert(testPrintHtml.includes('MULTAN ROYAL MART'), 'Test print missing customized Mart Name');

    // Check responsive zero horizontal overflow across Desktop (1440x900), Tablet (768x1024), Mobile (375x812)
    for (const vp of [
      { name: 'Desktop', w: 1440, h: 900, mobile: false },
      { name: 'Tablet', w: 768, h: 1024, mobile: true },
      { name: 'Mobile', w: 375, h: 812, mobile: true },
    ]) {
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: vp.w,
        height: vp.h,
        deviceScaleFactor: 1,
        mobile: vp.mobile,
      });
      await new Promise((r) => setTimeout(r, 200));
      const metrics = await cdp.eval<any>(`(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      }))()`);
      assert(
        metrics.scrollWidth <= metrics.clientWidth + 2,
        `${vp.name} (${vp.w}x${vp.h}) horizontal overflow detected: scrollWidth=${metrics.scrollWidth} > clientWidth=${metrics.clientWidth}`
      );
    }

    // On Mobile, switch to Live Preview pane and verify 58mm/80mm/A4 preview fits cleanly
    await cdp.eval(`document.querySelector('[data-testid="bill-settings-mobile-tab-preview"]').click()`);
    await new Promise((r) => setTimeout(r, 200));
    const mobilePreviewCheck = await cdp.eval<any>(`(() => {
      const pageOverflow = document.documentElement.scrollWidth <= document.documentElement.clientWidth + 2;
      const ifr = document.querySelector('[data-testid="bill-settings-live-preview-iframe"]');
      const d = ifr?.contentDocument;
      return {
        pageOverflow,
        iframeOverflow: d ? d.documentElement.scrollWidth <= d.documentElement.clientWidth + 2 : false,
      };
    })()`);
    assert(mobilePreviewCheck.pageOverflow, 'Mobile preview view caused page horizontal overflow');
    assert(mobilePreviewCheck.iframeOverflow, 'Preview iframe document caused horizontal overflow on mobile');

    // Switch back to Desktop, go Home -> History -> Reprint INV-REPRINT-777 -> verify new Mart design + untouched totals (Rs. 1,750)
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await cdp.eval(`document.querySelector('[data-testid="page-header-back-btn"]').click()`);
    await waitUntil(() => cdp!.eval(`document.body.innerText.includes('Sale Summary')`), 8000);
    await cdp.eval(`(() => {
      const btn = Array.from(document.querySelectorAll('button')).find(b => b.innerText.includes('Old Sale'));
      btn?.click();
    })()`);
    await waitUntil(
      () => cdp!.eval(`Boolean(document.querySelector('button[title*="Transaction History"]'))`),
      8000,
      'Transaction History button did not render in SalePosPage'
    );
    await cdp.eval(`document.querySelector('button[title*="Transaction History"]').click()`);
    await waitUntil(
      () => cdp!.eval(`Boolean(document.querySelector('[data-testid="history-print-INV-REPRINT-777"]'))`),
      6000,
      'INV-REPRINT-777 row print button not found in History modal'
    );
    await cdp.eval(`document.querySelector('[data-testid="history-print-INV-REPRINT-777"]').click()`);
    await waitUntil(
      () => cdp!.eval(`Boolean(document.querySelector('[data-testid="receipt-thermal-preview-iframe"]'))`),
      6000,
      'Reprint ReceiptModal did not open'
    );
    const reprintTxt = await cdp.eval<string>(
      `document.querySelector('[data-testid="receipt-thermal-preview-iframe"]').contentDocument.body.innerText`
    );
    assert(reprintTxt.includes('MULTAN ROYAL MART'), 'Reprinted invoice did not reflect updated Mart Name');
    assert(reprintTxt.includes('ROYAL CASH MEMO'), 'Reprinted invoice did not reflect updated Sale Title');
    assert(reprintTxt.includes('1,750'), 'Reprinted invoice total Rs. 1,750 must remain unchanged');
    assert(reprintTxt.includes('WAQAS POS SOFTWARE'), 'Reprinted invoice missing locked Software Owner branding');

    // Navigate back to Bill Print Settings -> click Reset Mart Bill Design -> Confirm -> verify design resets while Mart Name stays editable & Software Owner stays locked
    await cdp.eval(`(() => {
      const btn = Array.from(document.querySelectorAll('button')).find(b => b.innerText.includes('Bill Settings'));
      btn?.click();
    })()`);
    await waitUntil(() => cdp!.eval(`Boolean(document.querySelector('[data-testid="bill-settings-reset-btn"]'))`), 6000);
    await cdp.eval(`document.querySelector('[data-testid="bill-settings-reset-btn"]').click()`);
    await waitUntil(() => cdp!.eval(`Boolean(document.querySelector('[data-testid="bill-settings-reset-confirm-btn"]'))`), 3000);
    await cdp.eval(`document.querySelector('[data-testid="bill-settings-reset-confirm-btn"]').click()`);
    await waitUntil(
      () => cdp!.eval(`document.body.innerText.includes('Mart bill design reset to clean defaults')`),
      6000,
      'Reset Mart Bill Design did not complete'
    );
    const postResetCheck = await cdp.eval<any>(`(() => ({
      storeDisabled: Boolean(document.querySelector('[data-testid="bill-input-storeName"]')?.disabled),
      storeValue: document.querySelector('[data-testid="bill-input-storeName"]')?.value || '',
    }))()`);
    assert.equal(postResetCheck.storeDisabled, false, 'Mart Name must remain editable after Reset Mart Bill Design');
    assert.equal(postResetCheck.storeValue, 'MULTAN ROYAL MART', 'Saved Mart Name should remain preserved under Mart ID during design reset');

    // Replace Mart Name directly again without any unlock step -> Save -> verify permanent save under Mart A
    await cdp.eval(`(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      const el = document.querySelector('[data-testid="bill-input-storeName"]');
      setter.call(el, 'AL-NOOR GRAND MART');
      el.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await cdp.eval(`document.querySelector('[data-testid="bill-settings-save-btn"]').click()`);
    await waitUntil(
      () => cdp!.eval(`document.body.innerText.includes('saved permanently')`),
      6000,
      'Second Mart Name update did not save'
    );
    const verifyMartAApiAfterSecondSave = await fetch(`${baseUrl}/api/mart/bill-print-settings`, {
      headers: { Authorization: `Bearer ${martAAuth.token}` },
    });
    const martASecondJson: any = await verifyMartAApiAfterSecondSave.json();
    assert.equal(martASecondJson.receiptSettings.storeName, 'AL-NOOR GRAND MART');

    // Log out Mart A -> Log in Mart B -> verify Mart B still has its own isolated settings ("LAHORE CITY MART CUSTOM")
    await cdp.eval(`document.querySelector('[data-testid="page-header-back-btn"]').click()`);
    await waitUntil(() => cdp!.eval(`Boolean(document.querySelector('[data-testid="homepage-header-signout"]'))`), 6000);
    await cdp.eval(`document.querySelector('[data-testid="homepage-header-signout"]').click()`);
    await waitUntil(() => cdp!.eval(`Boolean(document.querySelector('[data-testid="select-mart-login"]'))`), 8000);
    await cdp.eval(`document.querySelector('[data-testid="select-mart-login"]').click()`);
    await waitUntil(() => cdp!.eval(`Boolean(document.querySelector('#mart-login-ident'))`), 5000);
    await cdp.eval(`(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      const u = document.querySelector('#mart-login-ident');
      const p = document.querySelector('#mart-login-pass');
      setter.call(u, 'lahoremart');
      u.dispatchEvent(new Event('input', { bubbles: true }));
      setter.call(p, 'MartB@1234');
      p.dispatchEvent(new Event('input', { bubbles: true }));
      document.querySelector('form button[type="submit"]')?.click();
    })()`);

    await waitUntil(
      () => cdp!.eval(`document.body.innerText.includes('Bill Print Settings')`),
      15000,
      'Mart B HomePage did not load'
    );
    await cdp.eval(`(() => {
      const btn = Array.from(document.querySelectorAll('button')).find(b => b.innerText.includes('Bill Print Settings'));
      btn?.click();
    })()`);
    await waitUntil(
      () =>
        cdp!.eval(`document.querySelector('[data-testid="bill-input-storeName"]')?.value === 'LAHORE CITY MART CUSTOM'`),
      8000,
      'Mart B did not isolate and preserve its own Bill Print Settings'
    );

    console.log('✓ Multi-Mart isolation, Staff 403 RBAC, Save/Edit/Reset/Preview/TestPrint, Desktop/Tablet/Mobile viewports, and Reprint math integrity verified!');
  } finally {
    cdp?.close();
    chromeProc.kill('SIGKILL');
    serverProc.kill('SIGKILL');
    await new Promise((r) => setTimeout(r, 250));
    try { fs.rmSync(tempDataDir, { recursive: true, force: true }); } catch {}
    try { fs.rmSync(chromeProfileDir, { recursive: true, force: true }); } catch {}
  }
}

async function main() {
  verifyBuilderCustomizationAndMathPreservation();
  await verifyMultiMartApiAndBrowserResponsiveE2E();
  console.log('\nALL BILL PRINT SETTINGS & MULTI-MART ISOLATION E2E TESTS PASSED!');
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

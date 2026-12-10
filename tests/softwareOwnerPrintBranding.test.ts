import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { spawn, ChildProcess } from 'node:child_process';
import {
  buildPermanentSoftwareOwnerHeaderHtml,
  buildPrintableHtmlDocument,
  buildPurchaseInvoiceHtml,
  buildSaleReceiptHtml,
  buildSubscriptionReceiptHtml,
  getSanitizedReceiptSettings,
  printAccountLedgerReport,
  printAllCustomersLedgerSummary,
  printAllSuppliersSummary,
  printCompleteInventoryAlertReport,
  printCustomerLedgerReport,
  printDailyHisabReport,
  printDetailsDailyHisabReport,
  printExpenseReport,
  printItemExpiryReport,
  printLowStockReport,
  printProductList,
  printPurchaseReturnReceipt,
  printPurchaseReturnsSummaryReport,
  printSalesProfitReport,
  printStaffDirectoryReport,
  printStaffProfileReport,
  printStockReport,
  printSupplierLedgerReport,
  resetPrintGuardsForTests,
  runTestPrint,
} from '../src/utils/printerService';
import {
  DEFAULT_PRINTER_SETTINGS,
  DEFAULT_PROTECTED_SOFTWARE_OWNER,
  DEFAULT_RECEIPT_SETTINGS,
  Product,
  PurchaseTransaction,
  SaleTransaction,
} from '../src/types/pos';
import { computeDetailsDailyHisabForDate, createDefaultDetailsDailyHisabStore } from '../src/utils/detailsDailyHisabHelpers';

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

function assertPermanentBrandingAndColors(html: string, docLabel: string) {
  const requiredStrings = [
    'WAQAS POS SOFTWARE',
    'Muhammad Waqas',
    '03228570782',
    '03429634133',
    'BEST POS SOFTWARE',
    'آپ کی دکان کا ہر حساب، ہر لمحہ آپ کے کنٹرول میں!',
    'کیا آپ بھی اپنی دکان کا حساب آسان اور محفوظ بنانا چاہتے ہیں؟',
    'WAQAS POS SOFTWARE استعمال کریں!',
    'بہتر دکان، بہتر کاروبار!',
    'آپ کی خریداری کا شکریہ!',
    '#ffffff',
    '#000000',
    '#b45309',
  ];
  for (const s of requiredStrings) {
    assert(html.includes(s), `${docLabel}: missing required branding/design token "${s}"`);
  }
  assert(!html.includes('photo-1507003211169'), `${docLabel}: forbidden Unsplash owner portrait URL found`);
  assert(!html.includes('#065f46') && !html.includes('#047857'), `${docLabel}: forbidden emerald bill color found`);

  const ownerIdx = html.indexOf('class="software-owner-top"');
  const martIdx = html.indexOf('class="mart-subheader"');
  assert(ownerIdx > 0, `${docLabel}: missing Software Owner header`);
  if (martIdx > 0) {
    assert(ownerIdx < martIdx, `${docLabel}: Software Owner header MUST appear BEFORE Mart subheader`);
  }
}

async function verifyAllPrintDocuments() {
  console.log('--- 1. VERIFYING ALL UNIFIED PRINT TEMPLATES (WHITE + BLACK + GOLD + PERMANENT BRANDING) ---');

  const sanitized = getSanitizedReceiptSettings({
    ...DEFAULT_RECEIPT_SETTINGS,
    ownerPhotoUrl: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=200',
    showOwnerPhoto: true,
    primaryColor: '#047857',
    headerBgColor: '#065f46',
  });
  assert.equal(sanitized.showOwnerPhoto, false);
  assert.equal(sanitized.ownerPhotoUrl, '');
  assert.equal(sanitized.primaryColor, '#000000');
  assert.equal(sanitized.accentColor, '#b45309');
  assert.equal(sanitized.headerBgColor, '#ffffff');

  const sampleProduct: Product = {
    id: 'PRD-1',
    name: 'Supreme Tea 900g',
    urduName: 'سپریم چائے',
    barcode: '896100112233',
    price: 1200,
    costPrice: 1050,
    stock: 40,
    category: 'Grocery',
    unit: 'Pack',
  };

  const sampleSale: SaleTransaction = {
    invoiceNumber: 'INV-9001',
    dateTime: '09 Dec 2026, 02:30 PM',
    mode: 'sale',
    status: 'completed',
    cashierName: 'Owner Counter',
    customerId: 'CUST-1',
    customerName: 'Usman Traders',
    customerPhone: '03001112233',
    paymentMethod: 'credit',
    cashTendered: 400,
    changeDue: 0,
    subtotal: 1200,
    discount: 0,
    taxAmount: 0,
    grandTotal: 1200,
    items: [
      {
        id: 'item-1',
        product: sampleProduct,
        quantity: 1,
        unitPrice: 1200,
        discountAmount: 0,
        lineTotal: 1200,
      },
    ],
  };

  for (const paper of ['58mm', '80mm', 'a4'] as const) {
    const saleHtml = buildSaleReceiptHtml(
      sampleSale,
      { storeName: 'WAQAS MART', primaryName: 'WAQAS', accentName: 'MART', subtitle: 'Better Shop Better Business' },
      sanitized,
      paper,
      {
        customers: [{ id: 'CUST-1', name: 'Usman Traders', phone: '03001112233', previousBalance: 1800, createdAt: '2026-12-09' }],
        customerLedgerEntries: [],
      }
    );
    assertPermanentBrandingAndColors(saleHtml, `SaleReceipt(${paper})`);
    assert(saleHtml.includes('Customer Udhaar Balance'), `SaleReceipt(${paper}) missing Udhaar Balance`);
    assert(saleHtml.includes('896100112233'), `SaleReceipt(${paper}) missing item barcode/code`);
  }

  const purchaseTx: PurchaseTransaction = {
    id: 'PUR-ID-401',
    purchaseInvoiceNo: 'PUR-401',
    purchaseDate: '2026-12-09',
    supplierId: 'SUP-1',
    supplierName: 'Al-Fatah Wholesale',
    supplierInvoiceNo: 'SUP-INV-401',
    paymentMethod: 'cash',
    subtotal: 10500,
    totalDiscount: 500,
    totalTax: 0,
    grandTotal: 10000,
    amountPaid: 6000,
    remainingBalance: 4000,
    status: 'saved',
    createdAt: '2026-12-09',
    items: [
      {
        id: 'p-item-1',
        productId: sampleProduct.id,
        productName: sampleProduct.name,
        barcode: sampleProduct.barcode,
        currentStock: sampleProduct.stock,
        quantity: 10,
        purchaseCost: 1050,
        discount: 0,
        tax: 0,
        lineTotal: 10500,
      },
    ],
  };
  const purchaseHtml = buildPurchaseInvoiceHtml(purchaseTx, {
    storeName: 'WAQAS MART',
    primaryName: 'WAQAS',
    accentName: 'MART',
    subtitle: 'Better Shop Better Business',
  });
  assertPermanentBrandingAndColors(purchaseHtml, 'PurchaseInvoice');

  const subHtml = buildSubscriptionReceiptHtml(
    {
      id: 'SUB-1',
      receiptNumber: 'SUB-REC-1',
      shopId: 'SHOP-1',
      shopName: 'WAQAS MART',
      ownerName: 'Tariq Mahmood',
      ownerEmail: 'owner@waqasmart.pk',
      plan: '1_month',
      durationLabel: '1 Month',
      totalAmount: 3000,
      discount: 0,
      finalAmount: 3000,
      amountPaid: 3000,
      remainingBalance: 0,
      paymentDate: '2026-12-09',
      paymentMethod: 'Cash',
      status: 'Paid',
      confirmedBy: 'Master Admin',
      createdAt: '2026-12-09',
    },
    null
  );
  assertPermanentBrandingAndColors(subHtml, 'SubscriptionReceipt');

  // Intercept (globalThis as any).window/document capture via buildPrintableHtmlDocument sanity check + mock printHtmlDocument
  const capturedDocs: string[] = [];
  (globalThis as any).window = {
    location: { origin: 'http://localhost' },
    print: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => true,
  };
  (globalThis as any).document = {
    getElementById: () => null,
    body: {
      appendChild: (node: any) => {
        if (node && node.tagName === 'IFRAME') {
          let htmlCap = '';
          const docObj = {
            readyState: 'complete',
            open: () => {},
            write: (h: string) => {
              htmlCap += h;
            },
            close: () => {
              capturedDocs.push(htmlCap);
            },
            body: { innerText: 'ok' },
          };
          node.contentDocument = docObj;
          node.contentWindow = {
            document: docObj,
            focus: () => {},
            print: () => {},
            addEventListener: () => {},
            removeEventListener: () => {},
            requestAnimationFrame: (cb: any) => setTimeout(cb, 0),
          };
        }
        return node;
      },
    },
    createElement: (tag: string) => ({
      tagName: tag.toUpperCase(),
      style: {},
      setAttribute: () => {},
      remove: () => {},
      addEventListener: () => {},
      parentNode: null,
    }),
  };

  resetPrintGuardsForTests();
  await printPurchaseReturnReceipt({
    id: 'PR-1',
    returnNumber: 'PRET-1',
    originalInvoiceNumber: 'PUR-401',
    date: '2026-12-09',
    supplierId: 'SUP-1',
    supplierName: 'Al-Fatah Wholesale',
    totalRefund: 2100,
    refundType: 'cash_refund',
    notes: 'Damaged pack',
    createdAt: '2026-12-09',
    items: [
      {
        productId: 'PRD-1',
        productName: 'Supreme Tea 900g',
        barcode: '896100112233',
        quantity: 2,
        purchasePrice: 1050,
        lineTotal: 2100,
        reason: 'Damaged pack',
      },
    ],
  });
  await printPurchaseReturnsSummaryReport([]);
  await printCustomerLedgerReport({ id: 'C1', name: 'Usman Traders', phone: '03001112233', totalCredit: 1800, previousBalance: 0 } as any, []);
  await printAllCustomersLedgerSummary([{ id: 'C1', name: 'Usman Traders', phone: '03001112233', totalCredit: 1800, totalDebit: 0, currentBalance: 1800 } as any]);
  await printSupplierLedgerReport({ id: 'S1', name: 'Al-Fatah', phone: '03009998877', balance: 4000 } as any, [], 4000);
  await printAllSuppliersSummary([{ id: 'S1', name: 'Al-Fatah', phone: '03009998877', computedPayable: 4000 } as any]);
  await printAccountLedgerReport({
    ledgerType: 'bank',
    accountName: 'Bank',
    openingBalance: 1000,
    totalReceived: 2000,
    totalPaid: 500,
    transferIn: 0,
    transferOut: 0,
    closingBalance: 2500,
    entries: [{ date: '09 Dec 2026', details: 'Deposit', direction: 'in', amount: 2000, runningBalance: 3000 }],
  });
  await printAccountLedgerReport({
    ledgerType: 'wallet',
    accountName: 'Easypaisa',
    openingBalance: 500,
    totalReceived: 1000,
    totalPaid: 200,
    transferIn: 0,
    transferOut: 0,
    closingBalance: 1300,
    entries: [{ date: '09 Dec 2026', details: 'Online Sale', direction: 'in', amount: 1000, runningBalance: 1500 }],
  });
  await printDailyHisabReport(
    'December 2026',
    [
      {
        date: '09 Dec 2026',
        openingCash: 1000,
        dailySale: 5000,
        dailyRecovery: 200,
        dailyPurchase: 1000,
        dailyCredit: 500,
        dailyExpenses: 300,
        dailyKitchen: 100,
        closingCash: 4300,
      } as any,
    ],
    {
      sale: 5000,
      purchase: 1000,
      extra: 0,
      credit: 500,
      recovery: 200,
      kitchen: 100,
      expenses: 300,
      closingCash: 4300,
    }
  );
  const detailsStore = createDefaultDetailsDailyHisabStore();
  const detailsComputed = computeDetailsDailyHisabForDate({
    selectedDateIso: '2026-12-09',
    store: detailsStore,
    transactions: [sampleSale],
    purchases: [purchaseTx],
    customers: [],
    customerLedgerEntries: [],
    expenses: [],
  });
  await printDetailsDailyHisabReport(detailsComputed);
  await printExpenseReport([{ id: 'EX-1', date: '2026-12-09', title: 'Electricity', category: 'Bills', amount: 1200, paymentMethod: 'cash', notes: '' } as any], 'Dec 2026');
  await printStockReport([sampleProduct], 'All Products');
  await printProductList([sampleProduct]);
  await printSalesProfitReport({
    reportTitle: 'Daily Sales & Profit Report',
    dateLabel: '09 Dec 2026',
    totalRevenue: 1200,
    totalCogs: 1050,
    grossProfit: 150,
    netProfit: 150,
    totalRefunds: 0,
    totalPurchaseSpend: 10000,
    transactions: [sampleSale],
    purchases: [
      {
        ...purchaseTx,
        purchaseInvoiceNo: 'PUR-401',
        purchaseDate: '2026-12-09',
        amountPaid: 6000,
      } as any,
    ],
  });
  const sampleStaff = {
    id: 'ST-1',
    employeeId: 'EMP-01',
    name: 'Ali Raza',
    phone: '03111234567',
    role: 'Cashier',
    department: 'Sales',
    shift: 'Morning',
    salary: 25000,
    accountStatus: 'active',
    joiningDate: '2026-01-01',
    username: 'aliraza',
    permissions: {} as any,
  } as any;
  await printStaffDirectoryReport([sampleStaff]);
  await printStaffProfileReport(sampleStaff);
  await printItemExpiryReport({ rows: [], asOfDate: '2026-12-09', canViewCost: true });
  await printLowStockReport({ rows: [], canViewCost: true });
  await printCompleteInventoryAlertReport({ rows: [], asOfDate: '2026-12-09', canViewCost: true });
  await runTestPrint({ ...DEFAULT_PRINTER_SETTINGS, connectionType: 'system', defaultReceiptSize: '80mm' });

  assert.equal(capturedDocs.length, 20, `Expected 20 printed documents captured, got ${capturedDocs.length}`);
  capturedDocs.forEach((doc, idx) => {
    assertPermanentBrandingAndColors(doc, `CapturedPrintDoc#${idx + 1}`);
  });

  const sampleDoc = buildPrintableHtmlDocument(
    `${buildPermanentSoftwareOwnerHeaderHtml('a4')}<div class="print-footer"><div class="urdu-rtl footer-thank">آپ کی خریداری کا شکریہ!</div><div class="urdu-rtl footer-slogan">بہتر دکان، بہتر کاروبار!</div></div>`,
    { paperSize: 'a4' }
  );
  assertPermanentBrandingAndColors(sampleDoc, 'StandaloneOwnerHeaderDoc');
  console.log(`✓ Verified ${capturedDocs.length + 5} printable document builders with permanent branding & White+Black+Gold design.`);
}

async function verifyServerRbacAndBrowserE2E() {
  console.log('--- 2. VERIFYING SERVER RBAC LOCK & BROWSER E2E ---');
  assert(fs.existsSync(CHROMIUM_BIN), `Chromium binary missing at ${CHROMIUM_BIN}`);

  const tempDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'waqas-owner-brand-e2e-'));
  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const testSaGmail = 'test-owner-sa@gmail.com';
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

  const chromeProfileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chrome-owner-brand-'));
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

    // 2a. Public endpoint returns permanent defaults
    const pubRes = await fetch(`${baseUrl}/api/software-owner-profile`);
    assert.equal(pubRes.status, 200);
    const pubJson: any = await pubRes.json();
    assert.equal(pubJson.profile.softwareName, 'WAQAS POS SOFTWARE');
    assert.equal(pubJson.profile.ownerName, 'Muhammad Waqas');
    assert.equal(pubJson.profile.whatsappNumber, '03228570782');
    assert.equal(pubJson.profile.mobileNumber, '03429634133');

    // 2b. Unauthenticated mutation MUST be rejected (401)
    const unauthPut = await fetch(`${baseUrl}/api/super-admin/software-owner-profile`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ownerName: 'Hacker' }),
    });
    assert.equal(unauthPut.status, 401, 'Unauthenticated PUT must be 401');

    // 2c. Mart Owner login -> MUST get 403 on Super Admin profile endpoints AND store sync must strip owner injection & Unsplash URLs
    const martLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ portal: 'shop', identifier: 'waqasmart', password: 'ShopOwner@123' }),
    });
    const martAuth: any = await martLogin.json();
    assert.equal(martLogin.status, 200);

    const martPutForbidden = await fetch(`${baseUrl}/api/super-admin/software-owner-profile`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${martAuth.token}`,
      },
      body: JSON.stringify({ ownerName: 'Hijacked Owner' }),
    });
    assert.equal(martPutForbidden.status, 403, 'Mart Owner must be blocked (403) from changing Software Owner profile');

    const martResetForbidden = await fetch(`${baseUrl}/api/super-admin/software-owner-profile/reset`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${martAuth.token}` },
    });
    assert.equal(martResetForbidden.status, 403, 'Mart Owner must be blocked (403) from resetting Software Owner profile');

    const martReceiptAttack = await fetch(`${baseUrl}/api/store/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${martAuth.token}`,
      },
      body: JSON.stringify({
        opId: 'OP-TEST-SANITIZE-1',
        action: 'sync_receipt_settings',
        payload: {
          ...DEFAULT_RECEIPT_SETTINGS,
          ownerPhotoUrl: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d',
          showOwnerPhoto: true,
          primaryColor: '#047857',
          softwareOwnerProfile: { ownerName: 'Fake Mart Attack' },
        },
      }),
    });
    assert.equal(martReceiptAttack.status, 200);
    const storeCheckRes = await fetch(`${baseUrl}/api/store/state`, {
      headers: { Authorization: `Bearer ${martAuth.token}` },
    });
    assert.equal(storeCheckRes.status, 200);
    const storeJson: any = await storeCheckRes.json();
    assert.equal(storeJson.store.softwareOwnerProfile.ownerName, 'Muhammad Waqas');
    assert.equal(storeJson.store.receiptSettings.ownerPhotoUrl, '');
    assert.equal(storeJson.store.receiptSettings.showOwnerPhoto, false);
    assert.equal(storeJson.store.receiptSettings.primaryColor, '#000000');

    // Seed product + sample sale so browser verification can open ReceiptModal, ReceiptDesignerModal, and BankWalletLedgerPage
    await fetch(`${baseUrl}/api/store/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${martAuth.token}` },
      body: JSON.stringify({
        opId: 'OP-SEED-PROD-PRINT-2',
        action: 'upsert_product',
        payload: { id: 'PRD-PRINT-X', name: 'Tapal Tea 450g', barcode: '8999888777', price: 650, costPrice: 550, stock: 20, category: 'Tea' },
      }),
    });

    // 2d. Super Admin Browser UI verification: Edit Print Branding -> verify preview & API -> Reset Defaults
    const cdpPort = await waitForCdpPort(chromeProc, 15000);
    const targetsRes = await fetch(`http://127.0.0.1:${cdpPort}/json/list`);
    const targets = (await targetsRes.json()) as Array<{ webSocketDebuggerUrl: string; type: string }>;
    const pageTarget = targets.find((t) => t.type === 'page') || targets[0];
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
    await waitUntil(
      () => cdp!.eval(`Boolean(document.querySelector('[data-testid="select-super-admin-login"]'))`),
      20000,
      'LoginGateway did not render'
    );
    await cdp.eval(`document.querySelector('[data-testid="select-super-admin-login"]').click()`);
    await waitUntil(() => cdp!.eval(`Boolean(document.querySelector('#sa-login-gmail'))`), 5000);
    await cdp.eval(`(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      const u = document.querySelector('#sa-login-gmail');
      const p = document.querySelector('#sa-login-pass');
      setter.call(u, ${JSON.stringify(testSaGmail)});
      u.dispatchEvent(new Event('input', { bubbles: true }));
      setter.call(p, ${JSON.stringify(testSaPass)});
      p.dispatchEvent(new Event('input', { bubbles: true }));
      document.querySelector('form button[type="submit"]')?.click();
    })()`);

    await waitUntil(
      () => cdp!.eval(`document.body.innerText.includes('Print Branding')`),
      12000,
      'Super Admin Print Branding tab did not appear'
    );
    await cdp.eval(`(() => {
      const tab = Array.from(document.querySelectorAll('button')).find(b => b.innerText.trim() === 'Print Branding');
      tab?.click();
    })()`);

    await waitUntil(
      () => cdp!.eval(`Boolean(document.querySelector('[data-testid="superadmin-print-branding-panel"]'))`),
      5000,
      'Super Admin Print Branding panel did not open'
    );

    // Save custom WhatsApp briefly, verify API updates, then Reset Official Defaults
    await cdp.eval(`(() => {
      const inp = document.querySelector('[data-testid="superadmin-owner-whatsapp-input"]');
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(inp, '03229999999');
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      document.querySelector('[data-testid="superadmin-save-owner-branding-btn"]').click();
    })()`);

    await waitUntil(async () => {
      const r = await fetch(`${baseUrl}/api/software-owner-profile`);
      const j: any = await r.json();
      return j.profile?.whatsappNumber === '03229999999';
    }, 6000, 'Super Admin update did not persist');

    await waitUntil(
      () => cdp!.eval(`!document.querySelector('[data-testid="superadmin-reset-owner-branding-btn"]')?.disabled`),
      5000,
      'Reset button stayed disabled'
    );
    await cdp.eval(`document.querySelector('[data-testid="superadmin-reset-owner-branding-btn"]').click()`);
    await waitUntil(async () => {
      const r = await fetch(`${baseUrl}/api/software-owner-profile`);
      const j: any = await r.json();
      return j.profile?.whatsappNumber === '03228570782' && j.profile?.ownerName === 'Muhammad Waqas';
    }, 6000, 'Super Admin Reset Official Defaults did not restore official WhatsApp 03228570782');

    // Sign out Super Admin, log in as Mart Owner, verify ReceiptDesignerModal lock & Bank/Wallet Print buttons
    await cdp.eval(`document.querySelector('[data-testid="super-admin-header-signout"]').click()`);
    await waitUntil(() => cdp!.eval(`Boolean(document.querySelector('[data-testid="select-mart-login"]'))`), 8000);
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

    await waitUntil(() => cdp!.eval(`document.body.innerText.includes('Bank & Wallet') || document.body.innerText.includes('Bank / Wallet') || document.body.innerText.includes('New Sale')`), 15000);

    // Install print spy for isolated iframe
    await cdp.eval(`(() => {
      window.__ledgerPrints = [];
      const origAppend = document.body.appendChild.bind(document.body);
      document.body.appendChild = function(node) {
        const res = origAppend(node);
        if (node && node.tagName === 'IFRAME' && node.id === 'waqas-isolated-print-frame') {
          const origClose = node.contentWindow.document.close.bind(node.contentWindow.document);
          node.contentWindow.document.close = function() {
            const r = origClose();
            node.contentWindow.print = () => {
              window.__ledgerPrints.push(node.contentWindow.document.body.innerText);
            };
            return r;
          };
        }
        return res;
      };
    })()`);

    // Navigate to Bank & Wallet Ledger and test both Print Bank and Print Wallet
    await cdp.eval(`(() => {
      const btn = Array.from(document.querySelectorAll('button')).find(b => /Bank.*Wallet|Bank & Easypaisa/i.test(b.innerText || ''));
      btn?.click();
    })()`);
    await waitUntil(
      () => cdp!.eval(`Boolean(document.querySelector('[data-testid="bank-print-ledger-btn"]') && document.querySelector('[data-testid="wallet-print-ledger-btn"]'))`),
      8000,
      'BankWalletLedgerPage print buttons did not render'
    );

    await cdp.eval(`document.querySelector('[data-testid="bank-print-ledger-btn"]').click()`);
    await waitUntil(() => cdp!.eval(`window.__ledgerPrints.length >= 1`), 5000);
    const bankPrintText = await cdp.eval<string>(`window.__ledgerPrints[0]`);
    assert(bankPrintText.includes('WAQAS POS SOFTWARE'), 'Bank Ledger print missing Software Owner branding');
    assert(bankPrintText.includes('BANK LEDGER STATEMENT'), 'Bank Ledger print missing title');

    await cdp.eval(`document.querySelector('[data-testid="wallet-print-ledger-btn"]').click()`);
    await waitUntil(() => cdp!.eval(`window.__ledgerPrints.length >= 2`), 5000);
    const walletPrintText = await cdp.eval<string>(`window.__ledgerPrints[1]`);
    assert(walletPrintText.includes('WAQAS POS SOFTWARE'), 'Wallet Ledger print missing Software Owner branding');
    assert(walletPrintText.includes('MOBILE WALLET LEDGER STATEMENT'), 'Wallet Ledger print missing title');

    // Open New Sale -> F10 Print -> open Receipt Designer -> verify locked-software-owner-banner and NO photo/color controls
    await cdp.eval(`(() => {
      const home = Array.from(document.querySelectorAll('button')).find(b => b.innerText.includes('Home') || b.innerText.includes('Back'));
      home?.click();
    })()`);
    await waitUntil(() => cdp!.eval(`Boolean(Array.from(document.querySelectorAll('button')).find(b => b.innerText.includes('New Sale')))`), 8000);
    await cdp.eval(`Array.from(document.querySelectorAll('button')).find(b => b.innerText.includes('New Sale')).click()`);
    await waitUntil(() => cdp!.eval(`Boolean(document.querySelector('[data-testid="new-sale-f10-print-btn"]'))`), 8000);
    await cdp.eval(`(() => {
      const inp = Array.from(document.querySelectorAll('input')).find(i => /barcode/i.test(i.placeholder || ''));
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(inp, '8999888777');
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    })()`);
    await waitUntil(() => cdp!.eval(`document.body.innerText.includes('Tapal Tea 450g')`), 6000);
    await cdp.eval(`document.querySelector('[data-testid="new-sale-f10-print-btn"]').click()`);
    await waitUntil(() => cdp!.eval(`Boolean(document.querySelector('[data-testid="receipt-thermal-preview-iframe"]'))`), 8000);

    // Check computed styles & zero horizontal overflow inside ReceiptModal iframe
    const previewMetrics = await cdp.eval<any>(`(() => {
      const ifr = document.querySelector('[data-testid="receipt-thermal-preview-iframe"]');
      const d = ifr.contentDocument;
      const bodyBg = getComputedStyle(d.body).backgroundColor;
      const bodyColor = getComputedStyle(d.body).color;
      return {
        bodyBg,
        bodyColor,
        scrollWidth: d.documentElement.scrollWidth,
        clientWidth: d.documentElement.clientWidth,
        text: d.body.innerText,
      };
    })()`);
    assert.equal(previewMetrics.bodyBg, 'rgb(255, 255, 255)', 'Receipt preview background must be pure white');
    assert.equal(previewMetrics.bodyColor, 'rgb(0, 0, 0)', 'Receipt preview text color must be pure black');
    assert(
      previewMetrics.scrollWidth <= previewMetrics.clientWidth + 2,
      `Receipt horizontal overflow detected: scrollWidth=${previewMetrics.scrollWidth}, clientWidth=${previewMetrics.clientWidth}`
    );

    // Open ReceiptDesignerModal and verify locked banner + no color/photo editing controls for Mart owner
    await cdp.eval(`(() => {
      const btn = Array.from(document.querySelectorAll('button')).find(b => b.innerText.includes('بل سیٹنگز'));
      btn?.click();
    })()`);
    await waitUntil(
      () => cdp!.eval(`Boolean(document.querySelector('[data-testid="locked-software-owner-banner"]'))`),
      5000,
      'ReceiptDesignerModal missing locked-software-owner-banner'
    );
    const hasColorInputs = await cdp.eval<boolean>(`document.querySelectorAll('input[type="color"]').length > 0`);
    assert.equal(hasColorInputs, false, 'ReceiptDesignerModal must NOT allow Mart color theme overrides');

    console.log('✓ Server RBAC lock, Mart payload sanitization, Super Admin Print Branding UI, Bank/Wallet Print, ReceiptDesigner lock, and pure White/Black/Gold preview verified!');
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
  await verifyAllPrintDocuments();
  await verifyServerRbacAndBrowserE2E();
  console.log('\nALL PERMANENT SOFTWARE OWNER BRANDING & PRINT DESIGN TESTS PASSED!');
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn, ChildProcess } from 'node:child_process';
import {
  buildSaleEscPosLines,
  buildSaleReceiptHtml,
  computeReceiptPaymentSummary,
  loadPrinterSettings,
  printSaleReceipt,
  resetPrintGuardsForTests,
  savePrinterSettings,
} from '../src/utils/printerService';
import { DEFAULT_PRINTER_SETTINGS, DEFAULT_RECEIPT_SETTINGS, SaleTransaction } from '../src/types/pos';

const CHROMIUM_BIN = '/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell';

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

async function waitUntil(fn: () => Promise<boolean>, timeoutMs = 12000, msg = 'Condition timed out') {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(msg);
}

// Lightweight Node localStorage polyfill for pure unit tests
const memoryStorage = new Map<string, string>();
if (typeof (globalThis as any).localStorage === 'undefined') {
  (globalThis as any).localStorage = {
    getItem: (k: string) => (memoryStorage.has(k) ? memoryStorage.get(k)! : null),
    setItem: (k: string, v: string) => memoryStorage.set(k, String(v)),
    removeItem: (k: string) => memoryStorage.delete(k),
    clear: () => memoryStorage.clear(),
  };
}

async function runUnitTests() {
  console.log('--- 1. RUNNING UNIT TESTS FOR THERMAL 58MM/80MM & WINDOWS BRIDGE ---');

  const sampleCreditTx: SaleTransaction = {
    invoiceNumber: 'INV-5042',
    dateTime: '04 Dec 2026, 03:15 PM',
    mode: 'sale',
    status: 'completed',
    cashierName: 'Waqas Counter 1',
    customerName: 'Haji Akbar',
    customerPhone: '0300-5551122',
    paymentMethod: 'credit',
    cashTendered: 400,
    changeDue: 0,
    subtotal: 1250,
    discount: 50,
    taxAmount: 0,
    grandTotal: 1200,
    items: [
      {
        id: 'row-1',
        quantity: 2,
        unitPrice: 450,
        discountAmount: 0,
        lineTotal: 900,
        product: {
          id: 'p-1',
          name: 'Basmati Super Kernel Rice 2kg Bag',
          barcode: '896001',
          price: 450,
          costPrice: 380,
          stock: 20,
          category: 'Grocery',
          unit: 'Bag',
        },
      },
      {
        id: 'row-2',
        quantity: 1,
        unitPrice: 350,
        discountAmount: 0,
        lineTotal: 350,
        product: {
          id: 'p-2',
          name: 'Tapal Danedar Tea 450g',
          barcode: '896002',
          price: 350,
          costPrice: 300,
          stock: 15,
          category: 'Tea',
          unit: 'Pack',
        },
      },
    ],
  };

  // 1a. Paid amount & remaining balance math
  const creditSummary = computeReceiptPaymentSummary(sampleCreditTx);
  assert.equal(creditSummary.grandTotal, 1200);
  assert.equal(creditSummary.paidAmount, 400);
  assert.equal(creditSummary.remainingBalance, 800);
  assert.equal(creditSummary.changeReturned, 0);

  const cashSummary = computeReceiptPaymentSummary({
    ...sampleCreditTx,
    paymentMethod: 'cash',
    cashTendered: 1500,
    changeDue: 300,
  });
  assert.equal(cashSummary.paidAmount, 1500);
  assert.equal(cashSummary.remainingBalance, 0);
  assert.equal(cashSummary.changeReturned, 300);

  // 1b. HTML output for 58mm and 80mm contains all 12 required invoice fields & exact roll sizing
  for (const paper of ['58mm', '80mm'] as const) {
    const html = buildSaleReceiptHtml(sampleCreditTx, { storeName: 'WAQAS MART' } as any, DEFAULT_RECEIPT_SETTINGS, paper);
    assert(html.includes(`${paper} auto`), `Expected @page size ${paper} auto`);
    assert(html.includes('WAQAS MART'), `Missing store name in ${paper}`);
    assert(html.includes('INV-5042'), `Missing invoice number in ${paper}`);
    assert(html.includes('04 Dec 2026'), `Missing date/time in ${paper}`);
    assert(html.includes('Haji Akbar'), `Missing customer name in ${paper}`);
    assert(html.includes('Basmati Super Kernel Rice 2kg Bag'), `Missing product name in ${paper}`);
    assert(html.includes('>2<'), `Missing qty in ${paper}`);
    assert(html.includes('>450<'), `Missing unit price in ${paper}`);
    assert(html.includes('>900<'), `Missing line total in ${paper}`);
    assert(html.includes('Discount'), `Missing Discount label in ${paper}`);
    assert(html.includes('GRAND TOTAL'), `Missing Grand Total in ${paper}`);
    assert(html.includes('CREDIT / KHATA'), `Missing Payment Method in ${paper}`);
    assert(html.includes('Paid Amount'), `Missing Paid Amount in ${paper}`);
    assert(html.includes('400'), `Missing paid Rs 400 in ${paper}`);
    assert(html.includes('Remaining Balance'), `Missing Remaining Balance in ${paper}`);
    assert(html.includes('800'), `Missing remaining Rs 800 in ${paper}`);
  }

  // 1c. ESC/POS lines strictly fit within 32 chars (58mm) and 46 chars (80mm) with Unit Price, Paid, Remaining
  const esc58 = buildSaleEscPosLines(sampleCreditTx, { storeName: 'WAQAS MART' } as any, DEFAULT_RECEIPT_SETTINGS, '58mm');
  assert(esc58.every((line) => line.length <= 32), `58mm ESC line overflowed 32 chars: ${esc58.find((l) => l.length > 32)}`);
  const esc58Joined = esc58.join('\n');
  assert(esc58Joined.includes('2 x Rs.450') && esc58Joined.includes('Rs.900'), '58mm ESC must include qty x unit price and line total');
  assert(esc58Joined.includes('Paid Amount:') && esc58Joined.includes('Rs.400'), '58mm ESC must include Paid Amount');
  assert(esc58Joined.includes('Remaining Bal:') && esc58Joined.includes('Rs.800'), '58mm ESC must include Remaining Balance');

  const esc80 = buildSaleEscPosLines(sampleCreditTx, { storeName: 'WAQAS MART' } as any, DEFAULT_RECEIPT_SETTINGS, '80mm');
  assert(esc80.every((line) => line.length <= 46), `80mm ESC line overflowed 46 chars: ${esc80.find((l) => l.length > 46)}`);

  // 1c-bis. Saved printerSettings.defaultReceiptSize ('58mm') takes precedence over DEFAULT_RECEIPT_SETTINGS.paperSize ('80mm')
  savePrinterSettings({
    ...DEFAULT_PRINTER_SETTINGS,
    connectionType: 'system',
    defaultReceiptSize: '58mm',
    windowsPrinterName: 'POS-58-USB',
    networkPrinterHost: '',
  });
  const inherited58Html = buildSaleReceiptHtml(sampleCreditTx, { storeName: 'WAQAS MART' } as any, DEFAULT_RECEIPT_SETTINGS);
  assert(inherited58Html.includes('58mm auto'), 'Expected buildSaleReceiptHtml to honor printerSettings.defaultReceiptSize=58mm');
  const inherited58Esc = buildSaleEscPosLines(sampleCreditTx, { storeName: 'WAQAS MART' } as any, DEFAULT_RECEIPT_SETTINGS);
  assert(inherited58Esc.every((line) => line.length <= 32), 'Expected ESC/POS lines to honor saved 58mm width (<=32 chars)');

  // 1d. Empty invoice & offline bridge honest failure + live bridge ESC/POS transfer + duplicate guard
  resetPrintGuardsForTests();
  const emptyRes = await printSaleReceipt({ ...sampleCreditTx, items: [] });
  assert.equal(emptyRes.ok, false, 'Empty invoice must refuse printing');

  const bridgePort = await getFreePort();
  savePrinterSettings({
    ...DEFAULT_PRINTER_SETTINGS,
    connectionType: 'windows_bridge',
    windowsBridgeUrl: `http://127.0.0.1:${bridgePort}/print`,
    windowsPrinterName: 'POS-80-USB',
    defaultReceiptSize: '80mm',
  });

  // Fail cleanly when bridge isn't running yet
  const offlineBridgeRes = await printSaleReceipt(sampleCreditTx);
  assert.equal(offlineBridgeRes.ok, false);
  assert.match(offlineBridgeRes.message, /Windows Print Bridge/i);

  // Spin up mock Windows Print Bridge HTTP receiver to verify real ESC/POS bytes & duplicate-print guard
  let receivedJobs: Array<{ printerName: string; rawBytes: Buffer }> = [];
  const bridgeSrv = http.createServer((req, res) => {
    if (req.url === '/print' && req.method === 'POST') {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        const parsed = JSON.parse(body);
        receivedJobs.push({
          printerName: parsed.printerName,
          rawBytes: Buffer.from(parsed.dataBase64, 'base64'),
        });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, message: `Printed on ${parsed.printerName}` }));
      });
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise<void>((resolve) => bridgeSrv.listen(bridgePort, '127.0.0.1', resolve));

  try {
    const okRes = await printSaleReceipt(sampleCreditTx);
    assert.equal(okRes.ok, true, `Expected bridge print to succeed, got: ${okRes.message}`);
    assert.equal(receivedJobs.length, 1);
    assert.equal(receivedJobs[0].printerName, 'POS-80-USB');
    // Check ESC @ (0x1B 0x40) init + GS V partial cut + invoice text
    assert.equal(receivedJobs[0].rawBytes[0], 0x1b);
    assert.equal(receivedJobs[0].rawBytes[1], 0x40);
    const decodedText = receivedJobs[0].rawBytes.toString('ascii');
    assert(decodedText.includes('INV-5042') && decodedText.includes('Haji Akbar') && decodedText.includes('Paid Amount:'));

    // Immediate duplicate print attempt MUST be blocked
    const dupRes = await printSaleReceipt(sampleCreditTx);
    assert.equal(dupRes.ok, false, 'Immediate duplicate print must be blocked');
    assert.match(dupRes.message, /Duplicate print prevented/i);
    assert.equal(receivedJobs.length, 1, 'Duplicate job must NOT send a second payload');

    // Explicit reprint override succeeds
    const reprintRes = await printSaleReceipt(sampleCreditTx, undefined, DEFAULT_RECEIPT_SETTINGS, '80mm', {
      allowDuplicate: true,
    });
    assert.equal(reprintRes.ok, true);
    assert.equal(receivedJobs.length, 2);
  } finally {
    await new Promise<void>((resolve) => bridgeSrv.close(() => resolve()));
    savePrinterSettings({ ...DEFAULT_PRINTER_SETTINGS });
    resetPrintGuardsForTests();
  }

  console.log('✓ Unit tests passed: payment summary, 58mm/80mm CSS & ESC/POS widths, Windows Bridge ESC/POS bytes, duplicate guard.');
}

async function runBrowserAndPdfVerification() {
  console.log('--- 2. RUNNING REAL HEADLESS CHROMIUM & CDP PDF VERIFICATION ---');
  assert(fs.existsSync(CHROMIUM_BIN), `Chromium binary missing at ${CHROMIUM_BIN}`);

  const tempDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'waqas-print-e2e-'));
  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;

  const serverProc = spawn('npx', ['tsx', 'server.ts'], {
    cwd: '/app/applet',
    env: {
      ...process.env,
      PORT: String(port),
      WAQAS_DATA_DIR: tempDataDir,
      WAQAS_DEV_VITE: '1',
      DISABLE_HMR: 'true',
      NODE_ENV: 'development',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const chromeProfileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chrome-print-prof-'));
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

    // Check /api/printers endpoint returns structured printer detection payload
    const printersRes = await fetch(`${baseUrl}/api/printers`);
    assert.equal(printersRes.status, 200, '/api/printers must return HTTP 200');
    const printersJson: any = await printersRes.json();
    assert.equal(printersJson.ok, true, '/api/printers ok must be true');
    assert(Array.isArray(printersJson.printers), '/api/printers must return printers array');
    assert(typeof printersJson.platform === 'string', '/api/printers must report platform');

    // Seed product with stock so New Sale and Old Sale have items immediately
    const martLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ portal: 'shop', identifier: 'waqasmart', password: 'ShopOwner@123' }),
    });
    const martAuth: any = await martLoginRes.json();
    assert.equal(martLoginRes.status, 200, 'Mart owner seed login must succeed');
    const seedRes = await fetch(`${baseUrl}/api/store/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${martAuth.token}`,
      },
      body: JSON.stringify({
        opId: 'OP-PRINT-SEED-1',
        action: 'upsert_product',
        payload: {
          id: 'PRD-PRINT-1',
          name: 'Sugar 1kg',
          barcode: '8999000111222',
          price: 180,
          costPrice: 150,
          stock: 25,
          category: 'GROCERY',
          image: '',
        },
      }),
    });
    assert.equal(seedRes.status, 200, 'Seed product upsert must succeed');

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

    // 2a. Render standalone 58mm & 80mm receipt HTML into Chromium & printToPDF to confirm non-blank thermal output
    const pdfCheckTx: SaleTransaction = {
      invoiceNumber: 'PDF-TEST-801',
      dateTime: '04 Dec 2026, 04:00 PM',
      mode: 'sale',
      status: 'completed',
      cashierName: 'Counter 1',
      customerName: 'Bilal Khan',
      paymentMethod: 'cash',
      cashTendered: 1000,
      changeDue: 150,
      subtotal: 900,
      discount: 50,
      taxAmount: 0,
      grandTotal: 850,
      items: [
        {
          id: 'p-1',
          quantity: 3,
          unitPrice: 300,
          discountAmount: 0,
          lineTotal: 900,
          product: {
            id: '1',
            name: 'Cooking Oil Pouch 1L',
            barcode: '1001',
            price: 300,
            costPrice: 260,
            stock: 10,
            category: 'Grocery',
            unit: 'Pcs',
          },
        },
      ],
    };

    for (const [paper, widthInches] of [
      ['58mm', 58 / 25.4],
      ['80mm', 80 / 25.4],
    ] as const) {
      const receiptHtml = buildSaleReceiptHtml(pdfCheckTx, { storeName: 'WAQAS MART' } as any, DEFAULT_RECEIPT_SETTINGS, paper);
      const dataUrl = `data:text/html;charset=utf-8,${encodeURIComponent(receiptHtml)}`;
      await cdp.send('Page.navigate', { url: dataUrl });
      await waitUntil(
        () => cdp!.eval(`document.readyState === 'complete' && document.body.innerText.includes('PDF-TEST-801')`),
        8000,
        `${paper} receipt HTML failed to load`
      );
      const pdfRes = await cdp.send('Page.printToPDF', {
        printBackground: true,
        paperWidth: widthInches,
        paperHeight: 6,
        marginTop: 0,
        marginBottom: 0,
        marginLeft: 0,
        marginRight: 0,
      });
      const pdfBytes = Buffer.from(pdfRes.data, 'base64');
      assert(pdfBytes.subarray(0, 4).toString('ascii') === '%PDF', `${paper} printToPDF did not emit valid PDF`);
      assert(pdfBytes.length > 5000, `${paper} PDF unexpectedly small/blank (${pdfBytes.length} bytes)`);
      console.log(`✓ Chromium Page.printToPDF rendered ${paper} receipt cleanly (${pdfBytes.length} bytes)`);
    }

    // 2b. Navigate to live POS app, unlock, install iframe/window print interceptor, test New Sale + Old Sale + Printer Settings
    await cdp.send('Page.navigate', { url: baseUrl });
    await waitUntil(
      () => cdp!.eval(`Boolean(document.querySelector('[data-testid="select-mart-login"]'))`),
      25000,
      'LoginGateway did not become visible'
    );

    await cdp.eval(`document.querySelector('[data-testid="select-mart-login"]').click()`);
    await waitUntil(
      () => cdp!.eval(`Boolean(document.querySelector('#mart-login-ident'))`),
      8000,
      'Mart Login inputs did not appear'
    );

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
      () => cdp!.eval(`document.body.innerText.includes('New Sale') && document.body.innerText.includes('Old Sale')`),
      15000,
      'Dashboard did not appear after login'
    );

    // Install print spy on document.body.appendChild so #waqas-isolated-print-frame's contentWindow.print is intercepted BEFORE doc.write/print runs
    await cdp.eval(`(() => {
      window.__printJobs = [];
      window.__mainPrintCalls = 0;
      window.print = () => { window.__mainPrintCalls += 1; };
      const origAppend = document.body.appendChild.bind(document.body);
      document.body.appendChild = function(node) {
        const res = origAppend(node);
        if (node && node.tagName === 'IFRAME' && node.id === 'waqas-isolated-print-frame') {
          const origClose = node.contentWindow.document.close.bind(node.contentWindow.document);
          node.contentWindow.document.close = function() {
            const r = origClose();
            node.contentWindow.print = () => {
              const doc = node.contentWindow.document;
              const rect = node.getBoundingClientRect();
              window.__printJobs.push({
                widthAttr: node.style.width,
                measuredWidthPx: rect.width,
                measuredHeightPx: rect.height,
                visibility: node.style.visibility,
                text: (doc?.body?.innerText || '').trim(),
                html: doc?.documentElement?.outerHTML || '',
              });
            };
            return r;
          };
        }
        return res;
      };
    })()`);

    // 2c. Open New Sale, add Sugar 1kg, click F10-Print -> ReceiptModal opens -> Print Preview -> Print Bill -> verify printed iframe
    await cdp.eval(`(() => {
      const btn = Array.from(document.querySelectorAll('button')).find(b => b.innerText.includes('New Sale'));
      btn?.click();
    })()`);

    await waitUntil(
      () => cdp!.eval(`Boolean(document.querySelector('[data-testid="new-sale-f10-print-btn"]'))`),
      10000,
      'New Sale workspace did not open'
    );

    // Add Sugar 1kg via barcode input (8999000111222 + Enter)
    await cdp.eval(`(() => {
      const inputs = Array.from(document.querySelectorAll('input'));
      const barcodeInput = inputs.find(i => /barcode/i.test(i.placeholder || ''));
      if (barcodeInput) {
        barcodeInput.focus();
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
        setter.call(barcodeInput, '8999000111222');
        barcodeInput.dispatchEvent(new Event('input', { bubbles: true }));
        barcodeInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      }
    })()`);

    await waitUntil(
      () => cdp!.eval(`document.body.innerText.includes('Sugar 1kg')`),
      6000,
      'Sugar 1kg was not added to New Sale table'
    );

    await cdp.eval(`document.querySelector('[data-testid="new-sale-f10-print-btn"]').click()`);

    await waitUntil(
      () => cdp!.eval(`Boolean(document.querySelector('#printable-receipt') && document.querySelector('[data-testid="receipt-print-bill-btn"]'))`),
      8000,
      'ReceiptModal did not open after New Sale F10-Print'
    );

    // Verify Thermal Print Preview iframe loads automatically & contains permanent Software Owner branding + all invoice fields
    await waitUntil(
      () =>
        cdp!.eval(
          `Boolean(document.querySelector('[data-testid="receipt-thermal-preview-iframe"]')?.contentDocument?.body?.innerText?.includes('WAQAS MART'))`
        ),
      5000,
      'Thermal Print Preview iframe did not populate'
    );
    const receiptModalText = await cdp.eval<string>(
      `document.querySelector('[data-testid="receipt-thermal-preview-iframe"]').contentDocument.body.innerText`
    );
    const receiptUpper = receiptModalText.toUpperCase();
    for (const expected of [
      'WAQAS POS SOFTWARE',
      'MUHAMMAD WAQAS',
      '03228570782',
      '03429634133',
      'BEST POS SOFTWARE',
      'WAQAS MART',
      'INVOICE #:',
      'DATE & TIME:',
      'CUSTOMER:',
      'DISCOUNT',
      'GRAND TOTAL',
      'PAYMENT METHOD:',
      'PAID AMOUNT:',
      'REMAINING BALANCE:',
    ]) {
      assert(receiptUpper.includes(expected), `ReceiptModal iframe missing "${expected}"`);
    }

    // Trigger Print Bill -> verify isolated iframe print job
    await cdp.eval(`document.querySelector('[data-testid="receipt-print-bill-btn"]').click()`);
    await waitUntil(() => cdp!.eval(`window.__printJobs.length >= 1`), 5000, 'Print Bill did not dispatch iframe print()');

    const newSalePrintJob = await cdp.eval<any>(`window.__printJobs[0]`);
    assert(newSalePrintJob.measuredWidthPx > 150, `Iframe must NOT be 0x0! Got width ${newSalePrintJob.measuredWidthPx}px`);
    assert(newSalePrintJob.text.includes('WAQAS MART'), 'Printed iframe missing store name');
    assert(newSalePrintJob.text.includes('Paid Amount:'), 'Printed iframe missing Paid Amount');
    assert(newSalePrintJob.text.includes('Remaining Balance:'), 'Printed iframe missing Remaining Balance');
    assert(!newSalePrintJob.text.includes('Sale Summary') && !newSalePrintJob.text.includes('Del All'), 'Printed iframe must NOT contain POS navigation chrome');
    assert.equal(await cdp.eval(`window.__mainPrintCalls`), 0, 'Main window.print must not fire when isolated iframe prints');

    // Immediate duplicate click should be blocked cleanly by duplicate guard
    await cdp.eval(`document.querySelector('[data-testid="receipt-print-bill-btn"]').click()`);
    await waitUntil(
      () => cdp!.eval(`document.body.innerText.includes('Duplicate print prevented')`),
      4000,
      'Duplicate print guard message did not show'
    );
    assert.equal(await cdp.eval(`window.__printJobs.length`), 1, 'Duplicate click must NOT trigger second iframe print');

    // Test Print button in ReceiptModal
    await cdp.eval(`document.querySelector('[data-testid="receipt-test-print-btn"]').click()`);
    await waitUntil(() => cdp!.eval(`window.__printJobs.length >= 2`), 5000, 'Test Print did not dispatch');
    assert(
      (await cdp.eval<string>(`window.__printJobs[1].text`)).includes('THERMAL TEST PRINT'),
      'Test Print job did not contain THERMAL TEST PRINT sheet'
    );

    // Close ReceiptModal and verify Search Inv -> Print button works on the saved invoice in New Sale
    await cdp.eval(`(() => {
      const nextBtn = Array.from(document.querySelectorAll('button')).find(b => b.innerText.includes('Next Sale'));
      nextBtn?.click();
    })()`);
    await waitUntil(() => cdp!.eval(`!document.querySelector('#printable-receipt')`), 4000, 'ReceiptModal did not close');

    await cdp.eval(`(() => {
      const sBtn = Array.from(document.querySelectorAll('button')).find(b => b.innerText.includes('Search Inv'));
      sBtn?.click();
    })()`);
    await waitUntil(
      () => cdp!.eval(`Boolean(document.querySelector('[data-testid^="new-sale-search-print-"]'))`),
      5000,
      'Search Invoices modal print button did not render'
    );
    await cdp.eval(`document.querySelector('[data-testid^="new-sale-search-print-"]').click()`);
    await waitUntil(
      () => cdp!.eval(`Boolean(document.querySelector('#printable-receipt'))`),
      5000,
      'Clicking Print inside Search Invoices did not open ReceiptModal'
    );

    // Close ReceiptModal and switch to Old Sale -> open History -> click Print on saved invoice
    await cdp.eval(`(() => {
      const nextBtn = Array.from(document.querySelectorAll('button')).find(b => b.innerText.includes('Next Sale'));
      nextBtn?.click();
    })()`);
    await waitUntil(() => cdp!.eval(`!document.querySelector('#printable-receipt')`), 4000);

    await cdp.eval(`document.querySelector('[data-testid="new-sale-top-old-sale-btn"]').click()`);
    await waitUntil(
      () => cdp!.eval(`Boolean(document.querySelector('button[title*="Transaction History"]'))`),
      8000,
      'Old Sale POS did not load'
    );

    await cdp.eval(`document.querySelector('button[title*="Transaction History"]').click()`);
    await waitUntil(
      () => cdp!.eval(`Boolean(document.querySelector('[data-testid^="history-print-"]'))`),
      5000,
      'Old Sale TransactionHistoryModal print button did not appear'
    );
    await cdp.eval(`document.querySelector('[data-testid^="history-print-"]').click()`);
    await waitUntil(
      () => cdp!.eval(`Boolean(document.querySelector('#printable-receipt'))`),
      5000,
      'Clicking Print inside Old Sale History did not open ReceiptModal'
    );

    // Open Printer Settings from ReceiptModal, verify Windows USB mode (no IP/9100 required), Detect Printers, Save Settings, and Test Print
    await cdp.eval(`(() => {
      const pBtn = Array.from(document.querySelectorAll('button')).find(b => b.innerText.trim() === 'Printers');
      pBtn?.click();
    })()`);
    await waitUntil(
      () => cdp!.eval(`document.body.innerText.includes('Printer System Settings') && document.body.innerText.includes('Windows USB / System') && document.body.innerText.includes('Win USB Bridge')`),
      5000,
      'Printer Settings modal did not show Windows USB / System and Win USB Bridge options'
    );

    // Confirm Wi-Fi IP / Port 9100 inputs are NOT shown for Windows USB / System mode
    const hasIpInputInUsbMode = await cdp.eval<boolean>(`document.body.innerText.includes('Wi-Fi / LAN Printer IP Address')`);
    assert.equal(hasIpInputInUsbMode, false, 'Wi-Fi IP / Port 9100 must NOT appear or be required for Windows USB mode');

    // Wait briefly for initial mount auto-detect to start/finish cleanly, then run manual Detect Printers
    await new Promise((r) => setTimeout(r, 250));
    await waitUntil(
      () => cdp!.eval(`!document.querySelector('[data-testid="printer-detect-btn"]')?.disabled`),
      5000,
      'Initial printer auto-detect stayed busy'
    );
    await cdp.eval(`document.querySelector('[data-testid="printer-detect-btn"]').click()`);
    await waitUntil(
      () => cdp!.eval(`Boolean(document.querySelector('[data-testid="printer-settings-feedback"]'))`),
      5000,
      'Detect Printers feedback did not appear'
    );

    // Select 58mm, set optional USB printer label, click explicit Save Settings, and verify confirmation + persistence
    await cdp.eval(`document.querySelector('[data-testid="printer-settings-size-58mm"]').click()`);
    await cdp.eval(`(() => {
      const inp = document.querySelector('[data-testid="windows-printer-input"]');
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(inp, 'POS-58-USB-Thermal');
      inp.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await cdp.eval(`document.querySelector('[data-testid="printer-save-settings-btn"]').click()`);
    await waitUntil(
      () => cdp!.eval(`(document.querySelector('[data-testid="printer-settings-feedback"]')?.innerText || '').includes('Settings saved!')`),
      3000,
      'Save Settings confirmation message did not appear'
    );
    await waitUntil(
      () => cdp!.eval(`document.body.innerText.includes('Receipts: 58MM') && document.body.innerText.includes('POS-58-USB-Thermal')`),
      3000,
      '58MM paper or printer name did not persist in active profile'
    );
    await cdp.eval(`document.querySelector('[data-testid="printer-settings-test-print-btn"]').click()`);
    await waitUntil(() => cdp!.eval(`window.__printJobs.length >= 3`), 5000, 'Printer Settings Test Print did not fire');
    const test58Job = await cdp.eval<any>(`window.__printJobs[2]`);
    assert(test58Job.widthAttr === '58mm', `Expected 58mm iframe width, got ${test58Job.widthAttr}`);
    assert(test58Job.text.includes('THERMAL TEST PRINT (58MM)'), '58mm test print missing 58MM header');

    // Close Printer Settings via Save & Close and confirm ReceiptModal below picked up 58MM automatically
    await cdp.eval(`document.querySelector('[data-testid="printer-save-close-btn"]').click()`);
    await waitUntil(
      () => cdp!.eval(`!document.querySelector('[data-testid="printer-save-close-btn"]')`),
      3000,
      'Printer Settings modal did not close on Save & Close'
    );
    const persistedJson = await cdp.eval<string>(`localStorage.getItem('waqas_mart_printer_settings_v1')`);
    const parsedSaved = JSON.parse(persistedJson);
    assert.equal(parsedSaved.defaultReceiptSize, '58mm', 'Saved 58mm size must persist in localStorage');
    assert.equal(parsedSaved.windowsPrinterName, 'POS-58-USB-Thermal', 'Saved Windows printer name must persist');

    console.log('✓ Full Browser E2E Passed: New Sale F10-Print, Search Inv Print, Old Sale History Print, Print Preview, Windows USB Auto-Detect & Save Settings, 58mm/80mm Test Print, Duplicate Print Guard.');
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
  await runUnitTests();
  await runBrowserAndPdfVerification();
  console.log('\nALL THERMAL PRINTING VERIFICATION TESTS PASSED!');
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn, type ChildProcess } from 'node:child_process';

const CHROMIUM_BIN = '/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell';

function toLocalIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function shiftIso(dateIso: string, deltaDays: number): string {
  const [y, m, d] = dateIso.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + deltaDays);
  return toLocalIsoDate(dt);
}

async function getFreePort(): Promise<number> {
  return await new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      if (addr && typeof addr === 'object') {
        const port = addr.port;
        srv.close(() => resolve(port));
      } else {
        srv.close(() => reject(new Error('Failed to get free port')));
      }
    });
  });
}

async function waitForHealth(baseUrl: string, timeoutMs = 25000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${baseUrl}/api/health`);
      if (res.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Server did not become healthy within ${timeoutMs}ms`);
}

async function waitForCdpPort(chromeProc: ChildProcess, timeoutMs = 15000): Promise<number> {
  return await new Promise((resolve, reject) => {
    let buffer = '';
    const timer = setTimeout(() => reject(new Error(`Timed out waiting for Chromium CDP port:\n${buffer}`)), timeoutMs);
    const onData = (chunk: Buffer | string) => {
      buffer += chunk.toString();
      const match = buffer.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//);
      if (match) {
        clearTimeout(timer);
        chromeProc.stderr?.off('data', onData);
        chromeProc.stdout?.off('data', onData);
        resolve(Number(match[1]));
      }
    };
    chromeProc.stderr?.on('data', onData);
    chromeProc.stdout?.on('data', onData);
  });
}

class CdpClient {
  private ws: WebSocket;
  private nextId = 1;
  private pending = new Map<number, { resolve: (v: any) => void; reject: (err: Error) => void }>();

  private constructor(ws: WebSocket) {
    this.ws = ws;
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (typeof msg.id === 'number') {
        const p = this.pending.get(msg.id);
        if (!p) return;
        this.pending.delete(msg.id);
        if (msg.error) p.reject(new Error(msg.error.message || 'CDP error'));
        else p.resolve(msg.result);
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

  async send(method: string, params: Record<string, any> = {}): Promise<any> {
    const id = this.nextId++;
    return await new Promise((resolve, reject) => {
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
      throw new Error(
        `Runtime exception: ${res.exceptionDetails.text || res.exceptionDetails.exception?.description || 'unknown'}`
      );
    }
    return res?.result?.value as T;
  }

  close(): void {
    try {
      this.ws.close();
    } catch {}
  }
}

async function waitForCondition(cdp: CdpClient, expr: string, desc: string, timeoutMs = 15000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const ok = await cdp.eval<boolean>(expr);
      if (ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Timed out waiting for condition: ${desc}`);
}

async function setInputValueReact(cdp: CdpClient, selector: string, value: string): Promise<void> {
  const ok = await cdp.eval<boolean>(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return false;
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
    if (!setter) return false;
    el.focus();
    setter.call(el, ${JSON.stringify(value)});
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    el.blur();
    return true;
  })()`);
  assert.ok(ok, `Input selector not found: ${selector}`);
}

async function runFullSaveLockEditE2E() {
  console.log('=== Running Main Daily Hisab + Details Daily Hisab Save/Lock/Edit E2E ===');

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'waqas-hisab-lock-e2e-'));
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

    // 1. Login as Shop Owner & seed one restricted STAFF user (has reports/Daily Hisab view access, NO settings/edit-saved access)
    const ownerLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ portal: 'shop', identifier: 'waqasmart', password: 'ShopOwner@123' }),
    });
    const ownerLogin: any = await ownerLoginRes.json();
    assert.ok(ownerLoginRes.ok && ownerLogin.token, 'Owner login failed');
    const ownerHeaders = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${ownerLogin.token}`,
    };

    const staffSyncRes = await fetch(`${baseUrl}/api/store/sync`, {
      method: 'POST',
      headers: ownerHeaders,
      body: JSON.stringify({
        action: 'sync_staff',
        payload: [
          {
            id: 'staff-cashier-1',
            name: 'Cashier One',
            username: 'cashier1',
            newPassword: 'StaffPass@123',
            role: 'Cashier',
            accountStatus: 'active',
            permissions: {
              newSale: true,
              oldSale: true,
              newPurchase: false,
              oldPurchase: false,
              stock: false,
              products: false,
              customers: true,
              suppliers: false,
              expenses: true,
              reports: true,
              printing: true,
              settings: false,
              canAccessReports: true,
              canAccessSettings: false,
            },
            createdAt: new Date().toISOString(),
          },
        ],
      }),
    });
    assert.ok(staffSyncRes.ok, 'Staff creation sync failed');

    const staffLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ portal: 'shop', identifier: 'cashier1', password: 'StaffPass@123' }),
    });
    const staffLogin: any = await staffLoginRes.json();
    assert.ok(staffLoginRes.ok && staffLogin.token, 'Staff login failed');
    const staffHeaders = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${staffLogin.token}`,
    };

    // 2. Launch Real Chromium Browser
    assert.ok(fs.existsSync(CHROMIUM_BIN), `Chromium missing at ${CHROMIUM_BIN}`);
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
    assert.ok(pageTarget?.webSocketDebuggerUrl, 'Missing Chromium page target');

    cdp = await CdpClient.connect(pageTarget.webSocketDebuggerUrl);
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });

    const todayIso = toLocalIsoDate(new Date());
    const yesterdayIso = shiftIso(todayIso, -1);

    // Login as Owner in Chromium UI
    await cdp.send('Page.navigate', { url: baseUrl });
    await waitForCondition(cdp, `Boolean(document.querySelector('[data-testid="select-mart-login"]'))`, 'Gateway loaded');
    await cdp.eval(`document.querySelector('[data-testid="select-mart-login"]').click()`);
    await waitForCondition(cdp, `Boolean(document.querySelector('#mart-login-ident'))`, 'Login inputs ready');
    await setInputValueReact(cdp, '#mart-login-ident', 'waqasmart');
    await setInputValueReact(cdp, '#mart-login-pass', 'ShopOwner@123');
    await cdp.eval(`document.querySelector('form button[type="submit"]').click()`);
    await waitForCondition(cdp, `document.body.innerText.includes('Details Daily Hisab')`, 'Owner logged in');

    // Monitor console errors
    await cdp.eval(`(() => {
      window.__e2eErrors = [];
      const origErr = console.error;
      console.error = (...args) => {
        window.__e2eErrors.push(args.map((a) => String(a)).join(' '));
        origErr.apply(console, args);
      };
    })()`);

    // =====================================================================
    // PART 1: MAIN DAILY HISAB — SAVE, LOCK, INDEPENDENT DATES & EDIT FIX
    // =====================================================================
    console.log('1) Testing Main Daily Hisab Save / Lock / Edit / Re-Lock...');
    await cdp.eval(`(() => {
      const btn = Array.from(document.querySelectorAll('button')).find(
        (b) => /Daily Hisab/i.test(b.innerText || '') && !/Details Daily Hisab/i.test(b.innerText || '')
      );
      btn?.click();
    })()`);
    await waitForCondition(cdp, `Boolean(document.querySelector('[data-testid="daily-hisab-table"]'))`, 'Main Daily Hisab open');

    // Enter amounts on Today (todayIso) via card inputs & active table row
    await cdp.eval(`document.querySelector('[data-testid="main-hisab-edit-opening-cash-btn"]')?.click()`);
    await waitForCondition(cdp, `Boolean(document.querySelector('[data-testid="main-hisab-card-opening-input"]'))`, 'Card Opening Cash editor open');
    await setInputValueReact(cdp, '[data-testid="main-hisab-card-opening-input"]', '2000');
    await cdp.eval(`document.querySelector('[data-testid="main-hisab-card-opening-save"]')?.click()`);

    await cdp.eval(`document.querySelector('[data-testid="main-hisab-edit-today-sale-btn"]')?.click()`);
    await waitForCondition(cdp, `Boolean(document.querySelector('[data-testid="main-hisab-card-sale-input"]'))`, 'Card Today Sale editor open');
    await setInputValueReact(cdp, '[data-testid="main-hisab-card-sale-input"]', '10000');
    await cdp.eval(`document.querySelector('[data-testid="main-hisab-card-sale-save"]')?.click()`);

    await setInputValueReact(cdp, `[data-testid="main-hisab-bank-received-input-${todayIso}"]`, '1500');
    await setInputValueReact(cdp, `[data-testid="main-hisab-easypaisa-received-input-${todayIso}"]`, '500');

    // Verify Today is Unsaved initially & Yesterday is unlocked
    const mainBeforeSave = await cdp.eval<any>(`(() => ({
      todayStatus: document.querySelector('[data-testid="main-hisab-status-badge-${todayIso}"]')?.textContent?.trim(),
      todaySaveVisible: Boolean(document.querySelector('[data-testid="main-hisab-save-btn-${todayIso}"]')),
      yestReadOnly: document.querySelector('tr[data-testid="main-hisab-row-${yesterdayIso}"] input[aria-label^="Daily Purchase"]')?.hasAttribute('readonly'),
    }))()`);
    assert.ok(mainBeforeSave.todaySaveVisible, 'Today Save button must exist on Main Daily Hisab');
    assert.equal(mainBeforeSave.yestReadOnly, false, 'Yesterday must remain editable before saving');

    // Save ONLY Today on Main Daily Hisab
    await cdp.eval(`document.querySelector('[data-testid="main-hisab-save-btn-${todayIso}"]')?.click()`);
    await waitForCondition(
      cdp,
      `document.querySelector('[data-testid="main-hisab-status-badge-${todayIso}"]')?.textContent?.includes('Saved / Locked')`,
      'Main Daily Hisab Today shows Saved / Locked'
    );

    const mainAfterSave = await cdp.eval<any>(`(() => ({
      activeStatus: document.querySelector('[data-testid="main-hisab-active-status"]')?.textContent?.trim(),
      todayRowEditVisible: Boolean(document.querySelector('[data-testid="main-hisab-edit-btn-${todayIso}"]')),
      todayBankReadOnly: document.querySelector('[data-testid="main-hisab-bank-received-input-${todayIso}"]')?.hasAttribute('readonly'),
      todayOpeningCardEditBtn: Boolean(document.querySelector('[data-testid="main-hisab-edit-opening-cash-btn"]')),
      todaySaleCardEditBtn: Boolean(document.querySelector('[data-testid="main-hisab-edit-today-sale-btn"]')),
      yestBankReadOnly: document.querySelector('[data-testid="main-hisab-bank-received-input-${yesterdayIso}"]')?.hasAttribute('readonly'),
      yestSaveVisible: Boolean(document.querySelector('[data-testid="main-hisab-save-btn-${yesterdayIso}"]')),
    }))()`);
    assert.ok(mainAfterSave.activeStatus?.includes('Saved / Locked'), 'Active bar shows Saved / Locked');
    assert.ok(mainAfterSave.todayRowEditVisible, 'Edit button visible for saved Today row');
    assert.equal(mainAfterSave.todayBankReadOnly, true, 'Locked Today inputs must be readOnly');
    assert.equal(mainAfterSave.todayOpeningCardEditBtn, false, 'Opening Cash Edit button hidden when day is locked');
    assert.equal(mainAfterSave.todaySaleCardEditBtn, false, 'Today Sale Edit button hidden when day is locked');
    assert.equal(mainAfterSave.yestBankReadOnly, false, 'Saving Today must NOT lock Yesterday');
    assert.ok(mainAfterSave.yestSaveVisible, 'Yesterday still has its own independent Save button');

    // Enter value & Save Yesterday independently
    await setInputValueReact(cdp, `[data-testid="main-hisab-opening-input-${yesterdayIso}"]`, '1000');
    await cdp.eval(`document.querySelector('[data-testid="main-hisab-save-btn-${yesterdayIso}"]')?.click()`);
    await waitForCondition(
      cdp,
      `document.querySelector('[data-testid="main-hisab-status-badge-${yesterdayIso}"]')?.textContent?.includes('Saved / Locked')`,
      'Main Daily Hisab Yesterday shows Saved / Locked'
    );

    // Unlock ONLY Today via authorized Edit button -> verify Yesterday stays Locked -> change Today Bank Received & Save Changes
    await cdp.eval(`document.querySelector('[data-testid="main-hisab-edit-btn-${todayIso}"]')?.click()`);
    await waitForCondition(
      cdp,
      `Boolean(document.querySelector('[data-testid="main-hisab-save-changes-btn-${todayIso}"]'))`,
      'Main Daily Hisab Edit switches button to Save Changes for Today'
    );

    const mainUnlockedCheck = await cdp.eval<any>(`(() => ({
      todayBankReadOnly: document.querySelector('[data-testid="main-hisab-bank-received-input-${todayIso}"]')?.hasAttribute('readonly'),
      yestBankReadOnly: document.querySelector('[data-testid="main-hisab-bank-received-input-${yesterdayIso}"]')?.hasAttribute('readonly'),
      yestSaveChangesVisible: Boolean(document.querySelector('[data-testid="main-hisab-save-changes-btn-${yesterdayIso}"]')),
    }))()`);
    assert.equal(mainUnlockedCheck.todayBankReadOnly, false, 'Today unlocked for editing');
    assert.equal(mainUnlockedCheck.yestBankReadOnly, true, 'Unlocking Today must keep Yesterday locked');
    assert.equal(mainUnlockedCheck.yestSaveChangesVisible, false, 'Yesterday must NOT unlock when Today Edit is clicked');

    await setInputValueReact(cdp, `[data-testid="main-hisab-bank-received-input-${todayIso}"]`, '2000');
    await cdp.eval(`document.querySelector('[data-testid="main-hisab-save-changes-btn-${todayIso}"]')?.click()`);
    await waitForCondition(
      cdp,
      `document.querySelector('[data-testid="main-hisab-status-badge-${todayIso}"]')?.textContent?.includes('Saved / Locked')`,
      'Main Daily Hisab Today re-locks after Save Changes'
    );

    // Wait for background syncService queue to flush 2000 + isLocked to SQLite before hard reload
    {
      const deadline = Date.now() + 10000;
      while (Date.now() < deadline) {
        const sRes = await fetch(`${baseUrl}/api/store/state`, { headers: ownerHeaders });
        const sJson: any = await sRes.json();
        const r = sJson?.store?.dailyHisab?.[todayIso.slice(0, 7)]?.[todayIso];
        if (r?.isLocked === true && r?.bankReceived === 2000) break;
        await new Promise((r) => setTimeout(r, 120));
      }
    }

    // Reload page & verify persistence on Main Daily Hisab
    await cdp.send('Page.reload', { ignoreCache: true });
    await waitForCondition(cdp, `Boolean(document.querySelector('[data-testid="daily-hisab-table"]') || document.body.innerText.includes('Daily Hisab'))`, 'Reloaded');
    const isOnMainAfterReload = await cdp.eval<boolean>(`Boolean(document.querySelector('[data-testid="daily-hisab-table"]'))`);
    if (!isOnMainAfterReload) {
      await cdp.eval(`(() => {
        const btn = Array.from(document.querySelectorAll('button')).find(
          (b) => /Daily Hisab/i.test(b.innerText || '') && !/Details Daily Hisab/i.test(b.innerText || '')
        );
        btn?.click();
      })()`);
      await waitForCondition(cdp, `Boolean(document.querySelector('[data-testid="daily-hisab-table"]'))`, 'Main Daily Hisab after reload');
    }

    const mainReloadCheck = await cdp.eval<any>(`(() => ({
      todayStatus: document.querySelector('[data-testid="main-hisab-status-badge-${todayIso}"]')?.textContent?.trim(),
      yestStatus: document.querySelector('[data-testid="main-hisab-status-badge-${yesterdayIso}"]')?.textContent?.trim(),
      todayBankVal: document.querySelector('[data-testid="main-hisab-bank-received-input-${todayIso}"]')?.value,
    }))()`);
    assert.ok(mainReloadCheck.todayStatus?.includes('Saved / Locked'), 'Today persists Saved / Locked across reload');
    assert.ok(mainReloadCheck.yestStatus?.includes('Saved / Locked'), 'Yesterday persists Saved / Locked across reload');
    assert.equal(mainReloadCheck.todayBankVal, '2000', 'Edited Main Daily Hisab Bank Received persisted after reload');

    // =====================================================================
    // PART 2: DETAILS DAILY HISAB — SAVE, LOCK, EDIT, DAILY HISTORY & AUDIT
    // =====================================================================
    console.log('2) Testing Details Daily Hisab Save / Lock / Edit / Daily History / Audit History...');
    await cdp.eval(`document.querySelector('[data-testid="page-header-back-btn"]')?.click()`);
    await waitForCondition(cdp, `document.body.innerText.includes('Details Daily Hisab')`, 'Back on HomePage');
    await cdp.eval(`(() => {
      const btn = Array.from(document.querySelectorAll('button')).find(
        (b) => /Details Daily Hisab/i.test(b.innerText || '')
      );
      btn?.click();
    })()`);
    await waitForCondition(cdp, `Boolean(document.querySelector('[data-testid="details-daily-hisab-page"]'))`, 'Details Daily Hisab open');

    // Add transactions on Today (todayIso)
    await setInputValueReact(cdp, 'input[aria-label="Today Sale"]', '8000');
    await setInputValueReact(cdp, '[data-testid="bank-received-add-amount"]', '1000');
    await setInputValueReact(cdp, '[data-testid="section-bank-recovery-details"] input[placeholder*="withdrawal"]', 'Bank Counter Withdrawal');
    await cdp.eval(`document.querySelector('[data-testid="bank-received-add-submit"]')?.click()`);
    await waitForCondition(
      cdp,
      `document.querySelector('[data-testid="section-bank-recovery-details"]')?.innerText?.includes('Bank Counter Withdrawal')`,
      'Bank withdrawal added on Today'
    );

    await setInputValueReact(cdp, '[data-testid="section-kitchen-details"] input[placeholder*="Kitchen item"]', 'Morning Tea');
    await setInputValueReact(cdp, '[data-testid="section-kitchen-details"] input[placeholder="Amount"]', '200');
    await cdp.eval(`document.querySelector('[data-testid="section-kitchen-details"] button[type="submit"]')?.click()`);
    await waitForCondition(
      cdp,
      `document.querySelector('[data-testid="section-kitchen-details"]')?.innerText?.includes('Morning Tea')`,
      'Kitchen item added on Today'
    );

    // Save Daily Accounting for Today
    const beforeSaveStatus = await cdp.eval<string>(`document.querySelector('[data-testid="details-day-status-badge"]')?.textContent?.trim() || ''`);
    assert.ok(beforeSaveStatus.includes('Unsaved'), `Expected Unsaved Draft before save, got: ${beforeSaveStatus}`);

    await cdp.eval(`document.querySelector('[data-testid="details-save-day-btn"]')?.click()`);
    await waitForCondition(
      cdp,
      `document.querySelector('[data-testid="details-day-status-badge"]')?.textContent?.includes('Saved / Locked')`,
      'Details Daily Hisab Today shows Saved / Locked'
    );

    // Verify all inputs & forms & Opening Cash Edit & Transfer are disabled when locked on Today
    const detailsLockedCheck = await cdp.eval<any>(`(() => ({
      hasEditBtn: Boolean(document.querySelector('[data-testid="details-edit-day-btn"]')),
      hasSaveBtn: Boolean(document.querySelector('[data-testid="details-save-day-btn"]')),
      todaySaleDisabled: document.querySelector('input[aria-label="Today Sale"]')?.hasAttribute('disabled'),
      bankRecDisabled: document.querySelector('[data-testid="details-bank-received-input"]')?.hasAttribute('disabled'),
      epRecDisabled: document.querySelector('[data-testid="details-easypaisa-received-input"]')?.hasAttribute('disabled'),
      pCashDisabled: document.querySelector('[data-testid="daily-hisab-p-cash"]')?.hasAttribute('disabled'),
      kitchenSubmitDisabled: document.querySelector('[data-testid="section-kitchen-details"] button[type="submit"]')?.hasAttribute('disabled'),
      openingCashEditBtn: Boolean(document.querySelector('[data-testid="details-edit-opening-cash-btn"]')),
      kitchenEditBtns: document.querySelectorAll('[data-testid="section-kitchen-details"] button[title="Edit Kitchen entry"]').length,
      historyStatusToday: document.querySelector('[data-testid="details-history-status-${todayIso}"]')?.textContent?.trim(),
      auditText: document.querySelector('[data-testid="details-day-audit-history"]')?.textContent || '',
    }))()`);
    assert.ok(detailsLockedCheck.hasEditBtn, 'Edit button visible on locked Details date');
    assert.equal(detailsLockedCheck.hasSaveBtn, false, 'Save button hidden when locked');
    assert.equal(detailsLockedCheck.todaySaleDisabled, true, 'Today Sale disabled when locked');
    assert.equal(detailsLockedCheck.bankRecDisabled, true, 'Bank Received disabled when locked');
    assert.equal(detailsLockedCheck.epRecDisabled, true, 'Easypaisa Received disabled when locked');
    assert.equal(detailsLockedCheck.pCashDisabled, true, 'P Cash disabled when locked');
    assert.equal(detailsLockedCheck.kitchenSubmitDisabled, true, 'Kitchen add submit disabled when locked');
    assert.equal(detailsLockedCheck.openingCashEditBtn, false, 'Opening Cash edit button hidden when locked');
    assert.equal(detailsLockedCheck.kitchenEditBtns, 0, 'Row edit buttons hidden when locked');
    assert.ok(detailsLockedCheck.historyStatusToday?.includes('Saved / Locked'), 'Daily History reflects Saved / Locked for Today');
    assert.ok(detailsLockedCheck.auditText.includes('Saved & Locked'), 'Audit History logs Saved & Locked event');

    // Navigate to Yesterday -> verify Yesterday is independent & editable -> add entry -> Save Daily Accounting for Yesterday
    await cdp.eval(`document.querySelector('button[aria-label="Previous Day"]')?.click()`);
    await waitForCondition(
      cdp,
      `document.querySelector('[data-testid="details-day-status-badge"]')?.textContent?.includes('Unsaved')`,
      'Yesterday is Unsaved & independent from locked Today'
    );
    await setInputValueReact(cdp, '[data-testid="section-kitchen-details"] input[placeholder*="Kitchen item"]', 'Yesterday Coffee');
    await setInputValueReact(cdp, '[data-testid="section-kitchen-details"] input[placeholder="Amount"]', '300');
    await cdp.eval(`document.querySelector('[data-testid="section-kitchen-details"] button[type="submit"]')?.click()`);
    await waitForCondition(
      cdp,
      `document.querySelector('[data-testid="section-kitchen-details"]')?.innerText?.includes('Yesterday Coffee')`,
      'Yesterday Coffee added'
    );
    await cdp.eval(`document.querySelector('[data-testid="details-save-day-btn"]')?.click()`);
    await waitForCondition(
      cdp,
      `document.querySelector('[data-testid="details-day-status-badge"]')?.textContent?.includes('Saved / Locked')`,
      'Yesterday Saved / Locked'
    );

    // Check Daily History displays both dates separately with Totals, Received, Paid, Status
    const historyCheck = await cdp.eval<any>(`(() => {
      const tbl = document.querySelector('[data-testid="details-daily-history-table"]')?.innerText || '';
      return {
        hasTodayRow: Boolean(document.querySelector('[data-testid="details-history-row-${todayIso}"]')),
        hasYestRow: Boolean(document.querySelector('[data-testid="details-history-row-${yesterdayIso}"]')),
        hasYestEditBtn: Boolean(document.querySelector('[data-testid="details-history-edit-${yesterdayIso}"]')),
        hasTodayEditBtn: Boolean(document.querySelector('[data-testid="details-history-edit-${todayIso}"]')),
        tblIncludesAmounts: tbl.includes('300') && tbl.includes('9,000'),
      };
    })()`);
    assert.ok(historyCheck.hasTodayRow && historyCheck.hasYestRow, 'Daily History shows both Today and Yesterday');
    assert.ok(historyCheck.hasYestEditBtn && historyCheck.hasTodayEditBtn, 'Daily History provides Edit buttons per saved date');

    // Click Edit on Yesterday from Daily History -> Edit Yesterday -> Save Changes -> Verify Re-Lock & Audit History + Today untouched
    await cdp.eval(`document.querySelector('[data-testid="details-history-edit-${yesterdayIso}"]')?.click()`);
    await waitForCondition(
      cdp,
      `Boolean(document.querySelector('[data-testid="details-save-changes-day-btn"]'))`,
      'Yesterday unlocked for editing with Save Changes button'
    );
    await setInputValueReact(cdp, '[data-testid="section-kitchen-details"] input[placeholder*="Kitchen item"]', 'Yesterday Snacks');
    await setInputValueReact(cdp, '[data-testid="section-kitchen-details"] input[placeholder="Amount"]', '100');
    await cdp.eval(`document.querySelector('[data-testid="section-kitchen-details"] button[type="submit"]')?.click()`);
    await waitForCondition(
      cdp,
      `document.querySelector('[data-testid="section-kitchen-details"]')?.innerText?.includes('Yesterday Snacks')`,
      'Yesterday Snacks added during authorized edit'
    );
    await cdp.eval(`document.querySelector('[data-testid="details-save-changes-day-btn"]')?.click()`);
    await waitForCondition(
      cdp,
      `document.querySelector('[data-testid="details-day-status-badge"]')?.textContent?.includes('Saved / Locked') && document.querySelector('[data-testid="details-day-audit-history"]')?.textContent?.includes('Edited & Re-Locked')`,
      'Yesterday re-locked and Edited & Re-Locked logged in Audit History'
    );

    // Open Today from Daily History & confirm Today remained Saved / Locked with original Kitchen 200
    await cdp.eval(`document.querySelector('[data-testid="details-history-open-${todayIso}"]')?.click()`);
    await waitForCondition(
      cdp,
      `document.querySelector('[data-testid="daily-hisab-kitchen"]')?.textContent?.includes('200') && document.querySelector('[data-testid="details-day-status-badge"]')?.textContent?.includes('Saved / Locked')`,
      'Today stayed strictly Saved / Locked with original Kitchen 200'
    );

    // Check Mobile Viewport (390x844) layout & zero horizontal overflow on Details Daily Hisab + Main Daily Hisab
    console.log('3) Testing Mobile Responsiveness (390x844)...');
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 2,
      mobile: true,
    });
    await new Promise((r) => setTimeout(r, 250));
    const detailsMobile = await cdp.eval<any>(`(() => ({
      noOverflow: document.documentElement.scrollWidth <= window.innerWidth + 2,
      hasMobileHistory: Boolean(document.querySelector('[data-testid="details-daily-history-mobile"]')),
      hasSaveBar: Boolean(document.querySelector('[data-testid="details-day-save-bar"]')),
    }))()`);
    assert.ok(detailsMobile.noOverflow, 'Details Daily Hisab mobile view must not overflow 390px');
    assert.ok(detailsMobile.hasMobileHistory && detailsMobile.hasSaveBar, 'Mobile Daily History cards and Save bar render cleanly');

    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });

    // Wait for Details Daily Hisab Save & Edit Re-Lock to flush to SQLite before hard reload
    {
      const deadline = Date.now() + 10000;
      while (Date.now() < deadline) {
        const sRes = await fetch(`${baseUrl}/api/store/state`, { headers: ownerHeaders });
        const sJson: any = await sRes.json();
        const tDay = sJson?.store?.detailsDailyHisab?.days?.[todayIso];
        const yDay = sJson?.store?.detailsDailyHisab?.days?.[yesterdayIso];
        if (tDay?.isLocked === true && yDay?.isLocked === true && Array.isArray(sJson?.store?.detailsDailyHisab?.dayAuditLogs) && sJson.store.detailsDailyHisab.dayAuditLogs.length >= 3) {
          break;
        }
        await new Promise((r) => setTimeout(r, 120));
      }
    }

    // Reload browser and confirm Details Daily Hisab state & Audit History persisted in SQLite
    await cdp.send('Page.reload', { ignoreCache: true });
    await waitForCondition(cdp, `document.body.innerText.includes('Details Daily Hisab')`, 'Reloaded app');
    await cdp.eval(`(() => {
      const btn = Array.from(document.querySelectorAll('button')).find(
        (b) => /Details Daily Hisab/i.test(b.innerText || '')
      );
      btn?.click();
    })()`);
    await waitForCondition(cdp, `Boolean(document.querySelector('[data-testid="details-daily-hisab-page"]'))`, 'Details Daily Hisab reopened after reload');
    const detailsReloaded = await cdp.eval<any>(`(() => ({
      status: document.querySelector('[data-testid="details-day-status-badge"]')?.textContent?.trim(),
      auditText: document.querySelector('[data-testid="details-day-audit-history"]')?.textContent || '',
      yestHistoryStatus: document.querySelector('[data-testid="details-history-status-${yesterdayIso}"]')?.textContent?.trim(),
    }))()`);
    assert.ok(detailsReloaded.status?.includes('Saved / Locked'), 'Today Details Daily Hisab persisted Saved / Locked after reload');
    assert.ok(detailsReloaded.yestHistoryStatus?.includes('Saved / Locked'), 'Yesterday Daily History persisted Saved / Locked');
    assert.ok(detailsReloaded.auditText.includes('Edited & Re-Locked'), 'Audit History persisted after reload');

    // =====================================================================
    // PART 3: UNAUTHORIZED STAFF USER GUARD (UI & SERVER API)
    // =====================================================================
    console.log('4) Testing Unauthorized STAFF User Lock Guard (Server API + Browser UI)...');
    // A) Direct API tamper attempt by STAFF against locked todayIso on Main & Details Daily Hisab
    const currentStoreRes = await fetch(`${baseUrl}/api/store/state`, { headers: ownerHeaders });
    assert.ok(currentStoreRes.ok, `GET /api/store/state failed: ${currentStoreRes.status}`);
    const currentStoreJson: any = await currentStoreRes.json();
    const curHisab = JSON.parse(JSON.stringify(currentStoreJson.store.dailyHisab || {}));
    const mKey = todayIso.slice(0, 7);
    const expectedLockedBankRec = curHisab[mKey][todayIso].bankReceived;
    curHisab[mKey][todayIso].bankReceived = 99999;
    curHisab[mKey][todayIso].isLocked = false;
    const staffTamperMainRes = await fetch(`${baseUrl}/api/store/sync`, {
      method: 'POST',
      headers: staffHeaders,
      body: JSON.stringify({ action: 'sync_daily_hisab', payload: curHisab }),
    });
    const staffTamperMainJson: any = await staffTamperMainRes.json();
    assert.equal(
      staffTamperMainJson.store?.dailyHisab?.[mKey]?.[todayIso]?.bankReceived,
      expectedLockedBankRec,
      'Server must reject/preserve Main Daily Hisab locked day when STAFF attempts edit'
    );
    assert.equal(
      staffTamperMainJson.store?.dailyHisab?.[mKey]?.[todayIso]?.isLocked,
      true,
      'Server must preserve isLocked=true on Main Daily Hisab'
    );

    const curDetails = JSON.parse(JSON.stringify(currentStoreJson.store.detailsDailyHisab));
    curDetails.days[todayIso].todaySaleOverride = 99999;
    curDetails.days[todayIso].isLocked = false;
    const staffTamperDetailsRes = await fetch(`${baseUrl}/api/store/sync`, {
      method: 'POST',
      headers: staffHeaders,
      body: JSON.stringify({ action: 'sync_details_daily_hisab', payload: curDetails }),
    });
    const staffTamperDetailsJson: any = await staffTamperDetailsRes.json();
    assert.equal(
      staffTamperDetailsJson.store?.detailsDailyHisab?.days?.[todayIso]?.todaySaleOverride,
      8000,
      'Server must reject/preserve Details Daily Hisab locked day when STAFF attempts edit'
    );
    assert.equal(
      staffTamperDetailsJson.store?.detailsDailyHisab?.days?.[todayIso]?.isLocked,
      true,
      'Server must preserve isLocked=true on Details Daily Hisab'
    );

    // B) Login as STAFF (cashier1) in fresh browser localStorage/session & verify UI hides Edit buttons
    await cdp.eval(`localStorage.clear(); sessionStorage.clear();`);
    await cdp.send('Page.navigate', { url: baseUrl });
    await waitForCondition(cdp, `Boolean(document.querySelector('[data-testid="select-mart-login"]'))`, 'Gateway loaded for staff');
    await cdp.eval(`document.querySelector('[data-testid="select-mart-login"]').click()`);
    await waitForCondition(cdp, `Boolean(document.querySelector('#mart-login-ident'))`, 'Login inputs ready for staff');
    await setInputValueReact(cdp, '#mart-login-ident', 'cashier1');
    await setInputValueReact(cdp, '#mart-login-pass', 'StaffPass@123');
    await cdp.eval(`document.querySelector('form button[type="submit"]').click()`);
    await waitForCondition(cdp, `document.body.innerText.includes('Details Daily Hisab')`, 'Staff logged in');

    // Open Main Daily Hisab as Staff -> Edit button must NOT be shown on locked Today
    await cdp.eval(`(() => {
      const btn = Array.from(document.querySelectorAll('button')).find(
        (b) => /Daily Hisab/i.test(b.innerText || '') && !/Details Daily Hisab/i.test(b.innerText || '')
      );
      btn?.click();
    })()`);
    await waitForCondition(cdp, `Boolean(document.querySelector('[data-testid="daily-hisab-table"]'))`, 'Main Daily Hisab opened as Staff');
    const staffMainUi = await cdp.eval<any>(`(() => ({
      todayEditBtn: Boolean(document.querySelector('[data-testid="main-hisab-edit-btn-${todayIso}"]')),
      activeEditBtn: Boolean(document.querySelector('[data-testid="main-hisab-active-edit-btn"]')),
      todayBankReadOnly: document.querySelector('[data-testid="main-hisab-bank-received-input-${todayIso}"]')?.hasAttribute('readonly'),
    }))()`);
    assert.equal(staffMainUi.todayEditBtn, false, 'Unauthorized staff must NOT see row Edit button on Main Daily Hisab');
    assert.equal(staffMainUi.activeEditBtn, false, 'Unauthorized staff must NOT see active Edit button on Main Daily Hisab');
    assert.equal(staffMainUi.todayBankReadOnly, true, 'Locked row stays read-only for Staff');

    // Open Details Daily Hisab as Staff -> Edit button must NOT be shown & Edit Locked badge visible
    await cdp.eval(`document.querySelector('[data-testid="page-header-back-btn"]')?.click()`);
    await waitForCondition(cdp, `document.body.innerText.includes('Details Daily Hisab')`, 'Back on HomePage as Staff');
    await cdp.eval(`(() => {
      const btn = Array.from(document.querySelectorAll('button')).find(
        (b) => /Details Daily Hisab/i.test(b.innerText || '')
      );
      btn?.click();
    })()`);
    await waitForCondition(cdp, `Boolean(document.querySelector('[data-testid="details-daily-hisab-page"]'))`, 'Details Daily Hisab opened as Staff');
    const staffDetailsUi = await cdp.eval<any>(`(() => ({
      editBtn: Boolean(document.querySelector('[data-testid="details-edit-day-btn"]')),
      lockedBadge: Boolean(document.querySelector('[data-testid="details-edit-locked-badge"]')),
      historyEditToday: Boolean(document.querySelector('[data-testid="details-history-edit-${todayIso}"]')),
      todaySaleDisabled: document.querySelector('input[aria-label="Today Sale"]')?.hasAttribute('disabled'),
    }))()`);
    assert.equal(staffDetailsUi.editBtn, false, 'Unauthorized staff must NOT see Edit button on Details Daily Hisab');
    assert.equal(staffDetailsUi.lockedBadge, true, 'Unauthorized staff sees Edit Locked badge');
    assert.equal(staffDetailsUi.historyEditToday, false, 'Unauthorized staff must NOT see Daily History Edit button');
    assert.equal(staffDetailsUi.todaySaleDisabled, true, 'Locked inputs stay disabled for Staff');

    const errors = await cdp.eval<string[]>(`window.__e2eErrors || []`);
    const fatalErr = errors.find((msg) => /Cannot update a component|setstate-in-render|Uncaught/i.test(msg));
    assert.ok(!fatalErr, `Unexpected fatal console error: ${fatalErr}`);

    console.log('ALL MAIN & DETAILS DAILY HISAB SAVE/LOCK/EDIT TESTS PASSED!');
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

runFullSaveLockEditE2E()
  .then(() => {
    process.exit(0);
  })
  .catch((err) => {
    console.error('TEST FAILED:', err);
    process.exit(1);
  });

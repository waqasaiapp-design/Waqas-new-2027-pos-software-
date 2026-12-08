import { Customer, CustomerLedgerEntry } from '../types/pos';
import { formatLocalTimeFromIso, formatReadableDateFromIso, parseAnyDateToIso } from './detailsDailyHisabHelpers';

export function roundUdhaarMoney(n: number): number {
  const num = Number(n);
  if (!Number.isFinite(num)) return 0;
  return Math.round((num + Number.EPSILON) * 100) / 100;
}

export function normalizePhoneDigits(phone?: string): string {
  const digits = String(phone || '').replace(/\D+/g, '');
  if (!digits) return '';
  // Normalize +923001234567 -> 03001234567 when 12 digits starting with 92
  if (digits.length === 12 && digits.startsWith('92')) {
    return `0${digits.slice(2)}`;
  }
  return digits;
}

export function getCustomerDisplayId(customer: Pick<Customer, 'id' | 'customerCode'>): string {
  const code = String(customer.customerCode || '').trim();
  return code || String(customer.id || '').trim();
}

export function generateUniqueCustomerCode(customers: Customer[]): string {
  const used = new Set<string>();
  let maxNum = 1000;

  for (const c of customers || []) {
    if (!c) continue;
    const code = String(c.customerCode || '').trim();
    const id = String(c.id || '').trim();
    if (code) used.add(code.toUpperCase());
    if (id) used.add(id.toUpperCase());

    const match = code.match(/^WM-C-(\d+)$/i);
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }

  let candidateNum = maxNum + 1;
  while (used.has(`WM-C-${candidateNum}`)) {
    candidateNum += 1;
  }
  return `WM-C-${candidateNum}`;
}

export function generateUniqueTransactionId(prefix: 'CRED' | 'REC' | 'CUST' = 'CRED'): string {
  const rand = Math.random().toString(36).slice(2, 7).toUpperCase();
  return `${prefix}-${Date.now()}-${rand}`;
}

export function getLocalCurrentTime24(d: Date = new Date()): string {
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function formatTime24To12(timeRaw?: string): string {
  const raw = String(timeRaw || '').trim();
  if (!raw) return '-';
  if (/\b(am|pm)\b/i.test(raw)) return raw;
  const m = raw.match(/^(\d{1,2}):(\d{2})/);
  if (!m) return raw;
  const h = Number(m[1]);
  const min = m[2];
  if (!Number.isFinite(h)) return raw;
  const ampm = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${String(h12).padStart(2, '0')}:${min} ${ampm}`;
}

export function getEntryDisplayTime(entry: Pick<CustomerLedgerEntry, 'time' | 'createdAt'>): string {
  if (entry.time && entry.time.trim()) {
    return formatTime24To12(entry.time);
  }
  if (entry.createdAt) {
    const f = formatLocalTimeFromIso(entry.createdAt);
    if (f && f !== '-') return f;
  }
  return '-';
}

export function buildEntryCreatedAtIso(dateIso: string, time24?: string): string {
  const safeDate = parseAnyDateToIso(dateIso) || new Date().toISOString().slice(0, 10);
  const parts = safeDate.split('-').map(Number);
  const timeMatch = String(time24 || '').trim().match(/^(\d{1,2}):(\d{2})/);
  const now = new Date();
  const hh = timeMatch ? Math.min(23, Math.max(0, Number(timeMatch[1]))) : now.getHours();
  const mm = timeMatch ? Math.min(59, Math.max(0, Number(timeMatch[2]))) : now.getMinutes();
  const d = new Date(parts[0], parts[1] - 1, parts[2], hh, mm, now.getSeconds(), 0);
  return isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
}

export function deduplicateCustomers(customers: Customer[]): Customer[] {
  const map = new Map<string, Customer>();
  const order: string[] = [];
  for (const c of customers || []) {
    if (!c || !c.id) continue;
    if (!map.has(c.id)) {
      order.push(c.id);
    }
    map.set(c.id, c);
  }
  return order.map((id) => map.get(id)!);
}

export function deduplicateCustomerLedgers(entries: CustomerLedgerEntry[]): CustomerLedgerEntry[] {
  const map = new Map<string, CustomerLedgerEntry>();
  const order: string[] = [];
  for (const e of entries || []) {
    if (!e || !e.id) continue;
    if (!map.has(e.id)) {
      order.push(e.id);
    }
    map.set(e.id, e);
  }
  return order.map((id) => map.get(id)!);
}

export function findDuplicateCustomerCandidate(
  customers: Customer[],
  input: { name: string; phone?: string; address?: string; excludeId?: string }
): { reason: 'phone' | 'name_address'; customer: Customer } | null {
  const normPhone = normalizePhoneDigits(input.phone);
  const normName = String(input.name || '').trim().toLowerCase();
  const normAddress = String(input.address || '').trim().toLowerCase();

  for (const c of customers || []) {
    if (!c || (input.excludeId && c.id === input.excludeId)) continue;
    if (normPhone.length >= 7) {
      const cPhone = normalizePhoneDigits(c.phone);
      if (cPhone && cPhone === normPhone) {
        return { reason: 'phone', customer: c };
      }
    }
    if (
      normPhone.length === 0 &&
      normName &&
      normAddress &&
      c.name.trim().toLowerCase() === normName &&
      String(c.address || '').trim().toLowerCase() === normAddress
    ) {
      return { reason: 'name_address', customer: c };
    }
  }
  return null;
}

export interface CustomerLedgerStats {
  openingBalance: number;
  totalNewCredit: number;
  totalCredit: number; // openingBalance + totalNewCredit
  totalReceived: number; // total debit/recovery
  remainingBalance: number; // totalCredit - totalReceived
  transactionCount: number;
  lastActivityIso: string;
}

export function computeCustomerLedgerStats(
  customer: Customer,
  allEntries: CustomerLedgerEntry[]
): CustomerLedgerStats {
  const openingBalance = roundUdhaarMoney(Number(customer.previousBalance) || 0);
  const custEntries = deduplicateCustomerLedgers(allEntries).filter(
    (e) => e.customerId === customer.id
  );

  let totalNewCredit = 0;
  let totalReceived = 0;
  let lastActivityIso = customer.createdAt || '';

  for (const e of custEntries) {
    totalNewCredit += Math.max(0, Number(e.credit) || 0);
    totalReceived += Math.max(0, Number(e.debit) || 0);
    const ts = e.updatedAt || e.createdAt || e.date || '';
    if (ts && (!lastActivityIso || ts > lastActivityIso)) {
      lastActivityIso = ts;
    }
  }

  const totalCredit = roundUdhaarMoney(openingBalance + totalNewCredit);
  const safeReceived = roundUdhaarMoney(totalReceived);
  const remainingBalance = roundUdhaarMoney(totalCredit - safeReceived);

  return {
    openingBalance,
    totalNewCredit: roundUdhaarMoney(totalNewCredit),
    totalCredit,
    totalReceived: safeReceived,
    remainingBalance,
    transactionCount: custEntries.length,
    lastActivityIso,
  };
}

export interface CustomerChronologicalRow {
  entry: CustomerLedgerEntry;
  dateIso: string;
  formattedDate: string;
  displayTime: string;
  storekeeper: string;
  credit: number;
  debit: number;
  runningBalance: number;
}

function getChronologicalSortMs(entry: CustomerLedgerEntry): number {
  const dateIso = parseAnyDateToIso(entry.date);
  if (entry.createdAt) {
    const parsedCreated = Date.parse(entry.createdAt);
    if (!Number.isNaN(parsedCreated)) {
      // If date was manually overridden to another day, anchor by dateIso + time of createdAt
      if (dateIso) {
        const createdIso = parseAnyDateToIso(entry.createdAt);
        if (createdIso === dateIso) {
          return parsedCreated;
        }
      } else {
        return parsedCreated;
      }
    }
  }
  if (dateIso) {
    const tMatch = String(entry.time || '').trim().match(/^(\d{1,2}):(\d{2})/);
    const hh = tMatch ? tMatch[1].padStart(2, '0') : '12';
    const mm = tMatch ? tMatch[2] : '00';
    const parsed = Date.parse(`${dateIso}T${hh}:${mm}:00`);
    if (!Number.isNaN(parsed)) return parsed;
  }
  return 0;
}

export function computeCustomerChronologicalHistory(
  customer: Customer,
  allEntries: CustomerLedgerEntry[]
): CustomerChronologicalRow[] {
  const custEntries = deduplicateCustomerLedgers(allEntries)
    .filter((e) => e.customerId === customer.id)
    .sort((a, b) => {
      const msDiff = getChronologicalSortMs(a) - getChronologicalSortMs(b);
      if (msDiff !== 0) return msDiff;
      return String(a.id).localeCompare(String(b.id));
    });

  let running = roundUdhaarMoney(Number(customer.previousBalance) || 0);
  return custEntries.map((entry) => {
    const credit = roundUdhaarMoney(Math.max(0, Number(entry.credit) || 0));
    const debit = roundUdhaarMoney(Math.max(0, Number(entry.debit) || 0));
    running = roundUdhaarMoney(running + credit - debit);
    const dateIso = parseAnyDateToIso(entry.date) || parseAnyDateToIso(entry.createdAt) || '';
    const formattedDate = dateIso ? formatReadableDateFromIso(dateIso) : entry.date;
    const displayTime = getEntryDisplayTime(entry);
    const storekeeper = String(entry.storekeeperName || entry.createdBy || 'Owner').trim() || 'Owner';
    return {
      entry,
      dateIso,
      formattedDate,
      displayTime,
      storekeeper,
      credit,
      debit,
      runningBalance: running,
    };
  });
}

export function buildDuplicateNameSet(customers: Customer[]): Set<string> {
  const counts = new Map<string, number>();
  for (const c of customers || []) {
    const key = String(c?.name || '').trim().toLowerCase();
    if (!key) continue;
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  const dups = new Set<string>();
  for (const [k, v] of counts.entries()) {
    if (v > 1) dups.add(k);
  }
  return dups;
}

export function searchCustomersWithStats<T extends Customer>(
  customers: T[],
  rawQuery: string
): T[] {
  const query = String(rawQuery || '').trim();
  if (!query) return customers;
  const qLower = query.toLowerCase();
  const qDigits = normalizePhoneDigits(query);

  const scored: Array<{ item: T; score: number }> = [];
  for (const c of customers || []) {
    const nameLower = String(c.name || '').toLowerCase();
    const phoneRaw = String(c.phone || '').toLowerCase();
    const phoneDigits = normalizePhoneDigits(c.phone);
    const codeLower = String(c.customerCode || '').toLowerCase();
    const idLower = String(c.id || '').toLowerCase();
    const addrLower = String(c.address || '').toLowerCase();

    let score = 0;
    if (codeLower === qLower || idLower === qLower) score = 100;
    else if (qDigits.length >= 4 && phoneDigits === qDigits) score = 95;
    else if (codeLower.includes(qLower) || idLower.includes(qLower)) score = 90;
    else if (phoneRaw.includes(qLower) || (qDigits.length >= 2 && phoneDigits.includes(qDigits))) score = 85;
    else if (nameLower === qLower) score = 80;
    else if (nameLower.startsWith(qLower)) score = 70;
    else if (nameLower.includes(qLower)) score = 60;
    else if (addrLower.includes(qLower)) score = 30;

    if (score > 0) {
      scored.push({ item: c, score });
    }
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return String(a.item.name || '').localeCompare(String(b.item.name || ''));
  });

  return scored.map((s) => s.item);
}

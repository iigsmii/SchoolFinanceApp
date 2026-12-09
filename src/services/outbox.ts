/**
 * Persistent outbox: every change the user makes is written here FIRST and then sent to
 * Google Sheets (through Apps Script) in order. Nothing is lost when the phone is offline,
 * the app is closed, or the server is temporarily unreachable.
 *
 * Idempotency: each entry owns a stable `request_id` that is re-sent on every retry, so the
 * Apps Script `Requests` sheet can replay the stored result instead of writing twice.
 */
import { idbGet, idbSet } from './idb';
import { postToAppsScript, type NetErrorKind } from './googleSheets';

export interface OutboxEntity {
  type: string; // student | tuition | expense | cheque | petty_income | worklog | payroll | bank_account | message | category | staff | school | manager | bank_upload | ...
  id?: number | string; // local id at enqueue time
  extra?: Record<string, any>;
}

export interface OutboxEntry {
  key: string;
  action: string;
  payload: Record<string, any>;
  entity?: OutboxEntity;
  /** Stable account owner; prevents a different signed-in manager from sending this mutation. */
  owner_username?: string;
  created_at: number;
  attempts: number;
  failed?: boolean;
  error?: string;
}

const KEY = 'outbox_v1';
let cache: OutboxEntry[] | null = null;
let draining = false;
let reordering = false;
const listeners = new Set<() => void>();

const uuid = (): string =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `req-${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;

export async function loadOutbox(): Promise<OutboxEntry[]> {
  if (!cache) cache = ((await idbGet<OutboxEntry[]>(KEY)) || []).slice();
  return cache;
}

async function persist(): Promise<void> {
  await idbSet(KEY, cache || []);
  listeners.forEach((fn) => {
    try { fn(); } catch { /* ignore listener errors */ }
  });
}

export function subscribeOutbox(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

export function outboxSnapshot(): OutboxEntry[] {
  return (cache || []).slice();
}

/** Reorders only the signed-in manager's entries, preserving every other account's slots. */
export async function reorderOutboxEntries(orderedKeys: string[], ownerUsername: string): Promise<boolean> {
  if (draining || reordering) return false;
  const owner = String(ownerUsername || '').trim().toLowerCase();
  if (!owner) return false;
  reordering = true;
  try {
    const list = await loadOutbox();
    if (draining) return false;
    const owned = list.filter((entry) => String(entry.owner_username || '').trim().toLowerCase() === owner);
    const currentKeys = owned.map((entry) => entry.key);
    if (orderedKeys.length !== currentKeys.length || new Set(orderedKeys).size !== orderedKeys.length) return false;
    if (orderedKeys.some((key) => !currentKeys.includes(key))) return false;
    const byKey = new Map(owned.map((entry) => [entry.key, entry]));
    let nextIndex = 0;
    for (let i = 0; i < list.length; i++) {
      if (String(list[i].owner_username || '').trim().toLowerCase() === owner) {
        const replacement = byKey.get(orderedKeys[nextIndex++]);
        if (!replacement) return false;
        list[i] = replacement;
      }
    }
    await persist();
    return true;
  } finally {
    reordering = false;
  }
}

export async function enqueue(entry: { action: string; payload: Record<string, any>; entity?: OutboxEntity; owner_username?: string }): Promise<OutboxEntry> {
  const list = await loadOutbox();
  const e: OutboxEntry = {
    key: uuid(),
    action: entry.action,
    payload: { ...entry.payload, action: entry.action, request_id: entry.payload.request_id || uuid() },
    entity: entry.entity,
    owner_username: String(entry.owner_username || '').trim().toLowerCase() || undefined,
    created_at: Date.now(),
    attempts: 0,
  };
  list.push(e);
  await persist();
  return e;
}

/** Rewrite queued payloads (used when a temporary local id is replaced by the server id). */
export async function rewriteOutbox(mutator: (e: OutboxEntry) => void): Promise<void> {
  const list = await loadOutbox();
  list.forEach(mutator);
  await persist();
}

export async function retryFailedEntries(): Promise<void> {
  const list = await loadOutbox();
  list.forEach((e) => {
    if (e.failed) {
      e.failed = false;
      e.attempts = 0;
      e.error = undefined;
      // The previous request_id may be parked as "needs review" on the server: use a new one.
      e.payload = { ...e.payload, request_id: uuid() };
    }
  });
  await persist();
}

export async function retryEntry(key: string): Promise<void> {
  const list = await loadOutbox();
  const e = list.find((x) => x.key === key);
  if (e && e.failed) {
    e.failed = false;
    e.attempts = 0;
    e.error = undefined;
    e.payload = { ...e.payload, request_id: uuid() };
    await persist();
  }
}

/** Explicitly claim legacy unowned queue entries after a user confirms which account created them. */
export async function bindUnownedEntriesToAccount(username: string): Promise<number> {
  const account = String(username || '').trim().toLowerCase();
  if (!account) return 0;
  const list = await loadOutbox();
  let changed = 0;
  list.forEach((e) => {
    if (!e.owner_username && !e.failed) {
      e.owner_username = account;
      changed++;
    }
  });
  if (changed) await persist();
  return changed;
}

export async function dismissEntry(key: string): Promise<void> {
  const list = await loadOutbox();
  const i = list.findIndex((e) => e.key === key);
  if (i >= 0) list.splice(i, 1);
  await persist();
}

export interface DrainResult {
  sent: number;
  failed: number;
  pending: number;
  offline: boolean;
  authExpired: boolean;
  /** The server was busy with another write; the queue keeps its entries and is retried later. */
  lockBusy?: boolean;
  /** Pending items owned by another account or legacy items not explicitly assigned. */
  blockedAccount?: number;
  /** Why the connection failed (when offline is true). */
  kind?: NetErrorKind;
}

export interface DrainProgress {
  sent: number;
  remaining: number;
  total: number;
  batchSize: number;
  batchIndex: number;
  totalBatches: number;
}

const isAuthError = (msg?: string) => /نشست|وارد سامانه|ورود/.test(String(msg || ''));
/** The server's global write lock was busy: transient, must not count as a failed attempt. */
const isLockError = (r?: { error?: string; message?: string }) => /قفل|lock/i.test(`${r?.error || ''} ${r?.message || ''}`);

/** Bank matches/annotations are tiny and can number in the hundreds: they are sent in batches. */
const BATCHABLE = new Set(['bank_match', 'bank_annotation']);
const BATCH_SIZE = 100;
const FINANCIAL_BATCHABLE = new Set(['tuition_add', 'tuition_update', 'tuition_delete', 'expense_add', 'expense_update', 'expense_delete', 'finance_transaction', 'transaction_delete', 'transaction_delete_request', 'transaction_delete_review', 'transaction_update', 'transaction_review', 'sms_log_add', 'staff_add', 'staff_update', 'staff_delete']);
const FINANCIAL_BATCH_SIZE = 100;
let batchUnsupported = false; // old backend without the bank_batch action
let financialBatchUnsupported = false; // old backend without the outbox_batch action

/**
 * Sends queued entries in order in batches of 100. Stops at the first network/auth/lock problem so ordering
 * (student before its payments) is preserved. Server-side rejections never block the queue.
 */
export async function drainOutbox(
  onSuccess: (entry: OutboxEntry, result: any) => void | Promise<void>,
  currentUsername?: string,
  onProgress?: (progress: DrainProgress) => void
): Promise<DrainResult> {
  const out: DrainResult = { sent: 0, failed: 0, pending: 0, offline: false, authExpired: false };
  if (draining || reordering) return out;
  const token = typeof localStorage !== 'undefined' ? localStorage.getItem('school_finance_auth_token') : '';
  const account = String(currentUsername || '').trim().toLowerCase();
  if (!token || !account) {
    out.authExpired = true;
    out.pending = (await loadOutbox()).filter((e) => !e.failed).length;
    return out;
  }
  draining = true;
  // After one failed/unsupported batch in this drain, stop re-trying a batch before every single send
  // (each failed batch is a full wasted round trip, which made the queue look like it goes one by one).
  let skipFinancialBatch = false;
  try {
    const list = await loadOutbox();
    const ownerOf = (e: OutboxEntry) => String(e.owner_username || '').trim().toLowerCase();
    const totalOwnedPending = list.filter((e) => !e.failed && ownerOf(e) === account).length;
    const totalBatches = Math.max(1, Math.ceil(totalOwnedPending / FINANCIAL_BATCH_SIZE));
    let batchIndex = 0;
    const attemptedThisPass = new Set<OutboxEntry>();

    const emitProgress = (batchSize: number) => {
      const remaining = list.filter((e) => !e.failed && ownerOf(e) === account).length;
      onProgress?.({ sent: out.sent, remaining, total: totalOwnedPending, batchSize, batchIndex, totalBatches });
    };

    // Sends ONE batch (up to 100 items) of "financial" or "bank" entries as a single request.
    // Returns 'handled' when the server answered, 'stop' on a transient/global failure, and
    // 'fallback' when the deployed script does not batch this action set (send them one by one).
    const flushBatch = async (kind: 'financial' | 'bank', entries: OutboxEntry[]): Promise<'handled' | 'stop' | 'fallback'> => {
      batchIndex += 1;
      const endpoint = kind === 'financial' ? 'outbox_batch' : 'bank_batch';
      const bres: any = await postToAppsScript({ action: endpoint, items: entries.map((e) => e.payload) });
      if (bres?.success && Array.isArray(bres.results) && bres.results.length === entries.length) {
        let batchSent = 0;
        let hasRetry = false;
        for (let k = 0; k < entries.length; k++) {
          const e = entries[k];
          const r = bres.results[k];
          const at = list.indexOf(e);
          if (r?.success) {
            if (at >= 0) list.splice(at, 1);
            try { await onSuccess(e, r); } catch (err) { console.warn('outbox onSuccess handler failed', err); }
            out.sent++;
            batchSent++;
          } else if (r?.network || r?.retry) {
            hasRetry = true;
            continue; // not processed (transient / server time budget): keep, no penalty
          } else if (r?.action && /پشتیبانی/.test(String(r?.error || ''))) {
            // The deployed script refuses this action inside a batch: send it alone instead.
            if (kind === 'financial') skipFinancialBatch = true; else batchUnsupported = true;
            attemptedThisPass.add(e);
          } else if (r?.needs_review) {
            e.failed = true;
            e.error = r?.error || 'نتیجه ثبت قبلی نیازمند بررسی است.';
            out.failed++;
          } else {
            e.attempts += 1;
            e.error = r?.error || r?.message || 'خطای نامشخص سرور';
            attemptedThisPass.add(e);
            if (e.attempts >= 3) { e.failed = true; out.failed++; }
          }
        }
        await persist();
        emitProgress(entries.length);
        if (hasRetry && batchSent === 0) {
          out.lockBusy = true;
          return 'stop';
        }
        return 'handled';
      }
      if (bres?.network) { out.offline = true; out.kind = bres.kind; return 'stop'; }
      if (isAuthError(bres?.error || bres?.message)) { out.authExpired = true; return 'stop'; }
      if (isLockError(bres)) { out.lockBusy = true; return 'stop'; }
      if (/Unknown action/i.test(String(bres?.error || bres?.message || ''))) {
        if (kind === 'financial') financialBatchUnsupported = true; else batchUnsupported = true;
      } else if (kind === 'financial') {
        skipFinancialBatch = true;
      } else {
        batchUnsupported = true;
      }
      return 'fallback';
    };

    for (let i = 0; i < list.length; ) {
      const entry = list[i];
      if (entry.failed || attemptedThisPass.has(entry)) { i++; continue; }
      if (ownerOf(entry) !== account) {
        out.blockedAccount = (out.blockedAccount || 0) + 1;
        i++;
        continue;
      }

      const canFin = (e: OutboxEntry) => !financialBatchUnsupported && !skipFinancialBatch && FINANCIAL_BATCHABLE.has(e.action) && !e.payload?.base64;
      const canBank = (e: OutboxEntry) => !batchUnsupported && BATCHABLE.has(e.action);

      if (canFin(entry) || canBank(entry)) {
        // Collect the contiguous run of still-batchable owned entries, group by endpoint,
        // and send strict 100-item chunks from the head of the queue so nothing is ever skipped
        // out of order when a chunk partially hits the server's time budget.
        const run: OutboxEntry[] = [];
        for (let k = i; k < list.length; k++) {
          const c = list[k];
          if (c.failed || attemptedThisPass.has(c) || ownerOf(c) !== account || (!canFin(c) && !canBank(c))) break;
          run.push(c);
        }
        const financial = run.filter(canFin);
        const bank = run.filter(canBank);

        if (financial.length > 1) {
          const chunk = financial.slice(0, FINANCIAL_BATCH_SIZE);
          const status = await flushBatch('financial', chunk);
          if (status === 'stop') break;
          if (status === 'handled') continue;
        } else if (financial.length === 0 && bank.length > 1) {
          const chunk = bank.slice(0, BATCH_SIZE);
          const status = await flushBatch('bank', chunk);
          if (status === 'stop') break;
          if (status === 'handled') continue;
        }
      }

      const res: any = await postToAppsScript(entry.payload);
      if (res?.success) {
        list.splice(i, 1);
        await persist();
        try { await onSuccess(entry, res); } catch (err) { console.warn('outbox onSuccess handler failed', err); }
        out.sent++;
        emitProgress(1);
        continue;
      }
      if (res?.network) { out.offline = true; out.kind = res.kind; break; }
      if (isAuthError(res?.error || res?.message)) { out.authExpired = true; break; }
      if (isLockError(res)) { out.lockBusy = true; break; }
      if (res?.needs_review) {
        // The server may or may not have written the row: never replay automatically.
        entry.failed = true;
        entry.error = res?.error || res?.message || 'نتیجه ثبت نیازمند بررسی است.';
        await persist();
        out.failed++;
        i++;
        continue;
      }
      entry.attempts += 1;
      entry.error = res?.message || res?.error || 'خطای نامشخص سرور';
      attemptedThisPass.add(entry);
      if (entry.attempts >= 3) {
        entry.failed = true;
        out.failed++;
      }
      await persist();
      i++;
    }
    out.pending = list.filter((e) => !e.failed).length;
    out.failed = list.filter((e) => e.failed).length;
    return out;
  } finally {
    draining = false;
  }
}

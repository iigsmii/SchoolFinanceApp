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

export const newRequestId = uuid;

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

export function isOutboxDraining(): boolean {
  return draining;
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

const isAuthError = (msg?: string) => /نشست|وارد سامانه|ورود/.test(String(msg || ''));
/** The server's global write lock was busy: transient, must not count as a failed attempt. */
const isLockError = (r?: { error?: string; message?: string }) => /قفل|lock/i.test(`${r?.error || ''} ${r?.message || ''}`);

/** Bank matches/annotations are tiny and can number in the hundreds: they are sent in batches. */
const BATCHABLE = new Set(['bank_match', 'bank_annotation']);
const BATCH_SIZE = 100;
const FINANCIAL_BATCHABLE = new Set(['tuition_add', 'tuition_update', 'tuition_delete', 'expense_add', 'expense_update', 'expense_delete', 'finance_transaction', 'transaction_delete', 'transaction_delete_request', 'transaction_delete_review', 'transaction_update', 'transaction_review']);
const FINANCIAL_BATCH_SIZE = 100;
let batchUnsupported = false; // old backend without the bank_batch action
let financialBatchUnsupported = false; // old backend without the outbox_batch action

/**
 * Sends queued entries in order. Stops at the first network/auth problem so ordering
 * (student before its payments) is preserved. Server-side rejections never block the queue.
 */
export async function drainOutbox(onSuccess: (entry: OutboxEntry, result: any) => void | Promise<void>, currentUsername?: string): Promise<DrainResult> {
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
    for (let i = 0; i < list.length; ) {
      const entry = list[i];
      if (entry.failed) { i++; continue; }
      if (String(entry.owner_username || '').trim().toLowerCase() !== account) {
        out.blockedAccount = (out.blockedAccount || 0) + 1;
        i++;
        continue;
      }

      if (!financialBatchUnsupported && !skipFinancialBatch && FINANCIAL_BATCHABLE.has(entry.action)) {
        const chunk: OutboxEntry[] = [];
        for (let k = i; k < list.length && chunk.length < FINANCIAL_BATCH_SIZE; k++) {
          const candidate = list[k];
          if (candidate.failed || String(candidate.owner_username || '').trim().toLowerCase() !== account || !FINANCIAL_BATCHABLE.has(candidate.action)) break;
          chunk.push(candidate);
        }
        if (chunk.length > 1) {
          const bres: any = await postToAppsScript({ action: 'outbox_batch', items: chunk.map((e) => e.payload) });
          if (bres?.success && Array.isArray(bres.results) && bres.results.length === chunk.length) {
            const after = list[list.indexOf(chunk[chunk.length - 1]) + 1];
            let firstRetry: OutboxEntry | undefined;
            for (let k = 0; k < chunk.length; k++) {
              const e = chunk[k];
              const r = bres.results[k];
              const at = list.indexOf(e);
              if (r?.success) {
                if (at >= 0) list.splice(at, 1);
                try { await onSuccess(e, r); } catch (err) { console.warn('outbox onSuccess handler failed', err); }
                out.sent++;
              } else if (r?.network || r?.retry) {
                if (!firstRetry) firstRetry = e;
                continue;
              } else if (r?.action && /پشتیبانی/.test(String(r?.error || ''))) {
                // Older deployed script does not batch this action: send it on its own, without counting an attempt.
                skipFinancialBatch = true;
                if (!firstRetry) firstRetry = e;
                continue;
              } else if (r?.needs_review) {
                e.failed = true;
                e.error = r?.error || 'نتیجه ثبت قبلی نیازمند بررسی است.';
                out.failed++;
              } else {
                e.attempts += 1;
                e.error = r?.error || r?.message || 'خطای نامشخص سرور';
                if (e.attempts >= 3) { e.failed = true; out.failed++; }
              }
            }
            await persist();
            i = firstRetry ? list.indexOf(firstRetry) : after ? list.indexOf(after) : list.length;
            continue;
          }
          if (bres?.network) { out.offline = true; out.kind = bres.kind; break; }
          if (isAuthError(bres?.error || bres?.message)) { out.authExpired = true; break; }
          if (isLockError(bres)) { out.lockBusy = true; break; }
          if (/Unknown action/i.test(String(bres?.error || bres?.message || ''))) financialBatchUnsupported = true;
          else skipFinancialBatch = true; // unexpected batch failure: fall back to single sends for the rest of this drain
        }
      }

      if (!batchUnsupported && BATCHABLE.has(entry.action)) {
        const chunk: OutboxEntry[] = [];
        for (let k = i; k < list.length && chunk.length < BATCH_SIZE; k++) {
          if (list[k].failed || String(list[k].owner_username || '').trim().toLowerCase() !== account || !BATCHABLE.has(list[k].action)) break;
          chunk.push(list[k]);
        }
        if (chunk.length > 1) {
          const bres: any = await postToAppsScript({ action: 'bank_batch', items: chunk.map((e) => e.payload) });
          if (bres?.success && Array.isArray(bres.results) && bres.results.length === chunk.length) {
            const after = list[list.indexOf(chunk[chunk.length - 1]) + 1]; // first entry that follows this batch
            let firstRetry: OutboxEntry | undefined;
            for (let k = 0; k < chunk.length; k++) {
              const e = chunk[k];
              const r = bres.results[k];
              const at = list.indexOf(e);
              if (r?.success) {
                if (at >= 0) list.splice(at, 1);
                try { await onSuccess(e, r); } catch (err) { console.warn('outbox onSuccess handler failed', err); }
                out.sent++;
              } else if (r?.retry) {
                // not processed (server time budget): keep as is, no penalty, send again right away
                if (!firstRetry) firstRetry = e;
                continue;
              } else {
                e.attempts += 1;
                e.error = r?.error || 'خطای نامشخص سرور';
                if (e.attempts >= 3) { e.failed = true; out.failed++; }
              }
            }
            await persist();
            i = firstRetry ? list.indexOf(firstRetry) : after ? list.indexOf(after) : list.length;
            continue;
          }
          if (bres?.network) { out.offline = true; out.kind = bres.kind; break; }
          if (isAuthError(bres?.error || bres?.message)) { out.authExpired = true; break; }
          if (isLockError(bres)) { out.lockBusy = true; break; }
          if (/Unknown action/i.test(String(bres?.error || ''))) batchUnsupported = true; // fall back to one by one
        }
      }

      const res: any = await postToAppsScript(entry.payload);
      if (res?.success) {
        list.splice(i, 1);
        await persist();
        try { await onSuccess(entry, res); } catch (err) { console.warn('outbox onSuccess handler failed', err); }
        out.sent++;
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

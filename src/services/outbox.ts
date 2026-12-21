/**
 * Persistent outbox: every change the user makes is written here FIRST and then sent to
 * Google Sheets (through Apps Script) in order. Nothing is lost when the phone is offline,
 * the app is closed, or the server is temporarily unreachable.
 *
 * Idempotency: each entry owns a stable `request_id` that is re-sent on every retry, so the
 * Apps Script `Requests` sheet can replay the stored result instead of writing twice.
 */
import { idbGet, idbSet, idbAvailable } from './idb';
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
  /** An ambiguous server outcome must never be replayed with a new request id. */
  needs_review?: boolean;
  /** Durable acknowledgment journal: replay local reconciliation after a restart. */
  acknowledged_result?: any;
  deferred_changes?: Record<string, any>;
  deferred_followup_key?: string;
  /** A user requested deletion while this add was already in flight. */
  cancel_requested?: boolean;
  deferred_delete_key?: string;
}

const KEY = 'outbox_v1';
let cache: OutboxEntry[] | null = null;
let loadPromise: Promise<OutboxEntry[]> | null = null;
let persistTail: Promise<void> = Promise.resolve();
let draining = false;
let reordering = false;
const inFlight = new Set<string>();
const listeners = new Set<() => void>();

const uuid = (): string =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `req-${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;

export async function loadOutbox(): Promise<OutboxEntry[]> {
  if (cache) return cache;
  if (!loadPromise) loadPromise = (async () => {
    let saved: OutboxEntry[] | undefined;
    try {
      if (await idbAvailable()) saved = await idbGet<OutboxEntry[]>(KEY);
    } catch { /* try the durable browser fallback */ }
    if (!saved && typeof localStorage !== 'undefined') {
      try { const raw = localStorage.getItem(KEY); if (raw) saved = JSON.parse(raw); } catch { /* corrupt/unavailable fallback */ }
    }
    if (!saved) saved = await idbGet<OutboxEntry[]>(KEY);
    cache = (Array.isArray(saved) ? saved : []).slice();
    let healed = false;
    for (const e of cache) {
      if (e.needs_review && NON_DUPLICATING_ACTIONS.has(String(e.action || '').toLowerCase())) {
        e.needs_review = false;
        e.failed = false;
        e.attempts = 0;
        e.error = undefined;
        if (e.payload) e.payload.request_id = uuid();
        healed = true;
      }
    }
    if (healed) {
      try {
        await idbSet(KEY, JSON.parse(JSON.stringify(cache)));
      } catch { /* fallback below */ }
      if (typeof localStorage !== 'undefined') {
        try { localStorage.setItem(KEY, JSON.stringify(cache)); } catch { /* ignore */ }
      }
    }
    return cache;
  })().finally(() => { loadPromise = null; });
  return loadPromise;
}

async function persist(): Promise<void> {
  await loadOutbox();
  const idbSnapshot = (cache || []).map((e) => ({
    ...e,
    payload: e.payload ? { ...e.payload } : e.payload,
  }));
  const write = persistTail.then(async () => {
    let saved = false;
    try { saved = await idbSet(KEY, idbSnapshot); } catch { saved = false; }
    if (typeof localStorage !== 'undefined') {
      if (!saved) {
        try { localStorage.setItem(KEY, JSON.stringify(idbSnapshot)); saved = true; } catch { saved = false; }
      } else {
        // Keep a compact recovery copy for small queues without blocking the UI on multi-MB base64 payloads.
        const approxSmall = idbSnapshot.length <= 200 && idbSnapshot.every((e) => !e.payload?.base64);
        if (approxSmall) {
          try {
            const raw = JSON.stringify(idbSnapshot);
            if (raw.length < 200_000) localStorage.setItem(KEY, raw);
          } catch { /* IndexedDB remains authoritative */ }
        }
      }
    }
    if (!saved) throw new Error('صف همگام‌سازی در ذخیره‌سازی پایدار ثبت نشد؛ عملیات محلی ذخیره نشد.');
    listeners.forEach((fn) => { try { fn(); } catch { /* ignore listener errors */ } });
  });
  persistTail = write.catch(() => {});
  await write;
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
  try { await persist(); }
  catch (err) {
    const index = list.findIndex((item) => item.key === e.key);
    if (index >= 0) list.splice(index, 1);
    throw err;
  }
  return e;
}

/** Rewrite queued payloads (used when a temporary local id is replaced by the server id). */
export async function rewriteOutbox(mutator: (e: OutboxEntry) => void): Promise<void> {
  const list = await loadOutbox();
  list.forEach((e) => {
    if (!inFlight.has(e.key)) { mutator(e); return; }
    const before = JSON.stringify(e.payload);
    const draft = { ...e, payload: { ...e.payload }, entity: e.entity ? { ...e.entity, extra: e.entity.extra ? { ...e.entity.extra } : undefined } : undefined };
    mutator(draft);
    if (JSON.stringify(draft.payload) !== before) {
      const changes: Record<string, any> = {};
      for (const [key, value] of Object.entries(draft.payload)) if (JSON.stringify(value) !== JSON.stringify(e.payload[key])) changes[key] = value;
      e.deferred_changes = { ...(e.deferred_changes || {}), ...changes };
    }
  });
  await persist();
}

/** Preserve a change arriving mid-flight as a distinct update dependent on the add's server ID. */
async function queueDeferredUpdate(entry: OutboxEntry, list: OutboxEntry[]): Promise<void> {
  if (!entry.deferred_changes || entry.deferred_followup_key || !entry.entity || entry.cancel_requested) return;
  const type = entry.entity.type;
  if (!['tuition', 'expense', 'petty_income'].includes(type)) return;
  const action = type === 'expense' ? 'expense_update' : type === 'tuition' ? 'tuition_update' : 'transaction_update';
  const key = uuid();
  entry.deferred_followup_key = key;
  list.push({
    key, action,
    payload: { ...entry.payload, ...entry.deferred_changes, id: entry.entity.id, action, request_id: uuid() },
    entity: { type: 'tx:edit', id: entry.entity.id }, owner_username: entry.owner_username,
    created_at: Date.now(), attempts: 0,
  });
  await persist();
}

/** Turn an in-flight optimistic add deletion into a dependent server delete using the returned ID. */
async function queueDeferredDelete(entry: OutboxEntry, result: any, list: OutboxEntry[]): Promise<void> {
  if (!entry.cancel_requested || entry.deferred_delete_key || !entry.entity) return;
  const type = entry.entity.type;
  const actionByType: Record<string, string> = {
    student: 'student_delete', tuition: 'tuition_delete', expense: 'expense_delete', petty_income: 'transaction_delete',
    cheque: 'cheque_delete', worklog: 'staff_worklog_delete', payroll: 'payroll_delete', bank_account: 'bank_account_delete',
    staff: 'staff_delete', school: 'school_delete', manager: 'manager_delete', category: 'category_delete', message: 'message_delete',
  };
  const action = actionByType[type];
  const serverId = result?.id;
  if (!action || serverId === undefined || serverId === null || String(serverId) === '') {
    throw new Error(`ثبت حذف پس از افزودن ${type} ممکن نیست: پاسخ سرور شناسهٔ واقعی ندارد.`);
  }
  const key = uuid();
  let localId: any = serverId;
  if (type === 'expense') localId = 100000 + Number(serverId);
  else if (type === 'petty_income') localId = 200000000 + Number(serverId);
  entry.deferred_delete_key = key;
  list.push({
    key, action,
    payload: { ...entry.payload, id: serverId, action, request_id: uuid() },
    entity: { type: `${type}:edit`, id: localId }, owner_username: entry.owner_username,
    created_at: Date.now(), attempts: 0,
  });
  await persist();
}

export async function retryFailedEntries(): Promise<void> {
  const list = await loadOutbox();
  list.forEach((e) => {
    const nonDup = NON_DUPLICATING_ACTIONS.has(String(e.action || '').toLowerCase());
    if (e.failed && (!e.needs_review || nonDup)) {
      e.failed = false;
      e.needs_review = false;
      e.attempts = 0;
      e.error = undefined;
      if (nonDup && e.payload) e.payload.request_id = uuid();
    }
  });
  await persist();
}

export async function retryEntry(key: string): Promise<void> {
  const list = await loadOutbox();
  const e = list.find((x) => x.key === key);
  const nonDup = e ? NON_DUPLICATING_ACTIONS.has(String(e.action || '').toLowerCase()) : false;
  if (e && e.failed && (!e.needs_review || nonDup)) {
    e.failed = false;
    e.needs_review = false;
    e.attempts = 0;
    e.error = undefined;
    if (nonDup && e.payload) e.payload.request_id = uuid();
    await persist();
  }
}

export async function clearReviewedEntry(key: string): Promise<void> {
  const list = await loadOutbox();
  const i = list.findIndex((e) => e.key === key);
  if (i >= 0 && !inFlight.has(list[i].key)) {
    list.splice(i, 1);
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
  if (i >= 0 && inFlight.has(key) && list[i].entity) list[i].cancel_requested = true;
  else if (i >= 0 && !inFlight.has(key)) list.splice(i, 1);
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

/** Unified batch size used across the entire send queue and UI. */
export const OUTBOX_BATCH_SIZE = 100;
/** Hard JSON budget per batch so oversized base64 images are sent individually without blocking 100-item batches. */
const OUTBOX_BATCH_MAX_BYTES = 2_000_000;
const OUTBOX_ITEM_MAX_BATCH_BYTES = 180_000;

/** Legacy endpoint still supported by older Apps Script deployments for bank matches/annotations. */
const LEGACY_BANK_BATCHABLE = new Set(['bank_match', 'bank_annotation']);

/** All queue actions eligible for the unified 100-item `outbox_batch` endpoint. */
export const OUTBOX_BATCHABLE = new Set([
  // Tuition & financial transactions
  'tuition_add', 'tuition_update', 'tuition_delete', 'tuition_bulk_debt',
  'expense_add', 'expense_update', 'expense_delete', 'claim_settle',
  'finance_transaction', 'transaction_delete', 'transaction_delete_request',
  'transaction_delete_review', 'transaction_update', 'transaction_review',
  // Bank reconciliation & accounts
  'bank_match', 'bank_annotation', 'bank_unmatch', 'bank_untag',
  'bank_rules_save', 'bank_notify',
  'bank_account_add', 'bank_account_update', 'bank_account_delete',
  // Students
  'student_add', 'student_update', 'student_delete',
  // Cheques
  'cheque_add', 'cheque_update', 'cheque_delete',
  'cheque_review', 'cheque_collection', 'cheque_return',
  // Staff & payroll
  'staff_add', 'staff_update', 'staff_delete',
  'staff_worklog_add', 'staff_worklog_delete',
  'payroll_add', 'payroll_delete',
  // Admin, settings, messages, SMS logs
  'school_add', 'school_update', 'school_delete',
  'manager_add', 'manager_update', 'manager_delete',
  'category_add', 'category_update', 'category_delete',
  'message_add', 'message_delete',
  'sms_log_add', 'sms_logs_clear',
]);

export const NON_DUPLICATING_ACTIONS = new Set([
  'tuition_update', 'expense_update', 'transaction_update', 'transaction_review',
  'transaction_delete', 'expense_delete', 'tuition_delete', 'transaction_delete_review',
  'staff_update', 'staff_delete', 'school_update', 'manager_update', 'category_update',
  'cheque_update', 'bank_account_update', 'sms_log_add', 'student_update', 'bank_match',
  'bank_annotation', 'bank_unmatch',
]);

let bankBatchUnsupported = false; // old backend without the bank_batch action
let outboxBatchUnsupported = false; // old backend without the outbox_batch action
// Actions rejected by an older deployed Apps Script inside outbox_batch (tracked per action so one
// unsupported action never disables 100-item batching for the rest of the queue).
const unsupportedInOutboxBatch = new Set<string>();

function approxEntryBytes(e: OutboxEntry): number {
  const b64 = e.payload?.base64;
  if (typeof b64 === 'string' && b64.length > 0) return b64.length + 1024;
  try { return JSON.stringify(e.payload || {}).length; } catch { return 1024; }
}

/**
 * Sends queued entries in strict order in unified batches of 100. Stops at the first network/auth/lock
 * problem so ordering (e.g., student before its payments) is preserved. Server-side rejections never
 * block the queue.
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
  try {
    const list = await loadOutbox();
    const ownerOf = (e: OutboxEntry) => String(e.owner_username || '').trim().toLowerCase();
    const totalOwnedPending = list.filter((e) => !e.failed && ownerOf(e) === account).length;
    const totalBatches = Math.max(1, Math.ceil(totalOwnedPending / OUTBOX_BATCH_SIZE));
    let batchIndex = 0;
    const attemptedThisPass = new Set<OutboxEntry>();

    // Replay durable server acknowledgments before sending any new request.
    for (const e of list) {
      if (!e.acknowledged_result || ownerOf(e) !== account) continue;
      inFlight.add(e.key);
      try {
        await queueDeferredDelete(e, e.acknowledged_result, list);
        await queueDeferredUpdate(e, list);
        await onSuccess(e, e.acknowledged_result);
        const at = list.findIndex((item) => item.key === e.key);
        if (at >= 0) list.splice(at, 1);
        inFlight.delete(e.key);
        await persist();
        out.sent++;
      } catch (err) {
        inFlight.delete(e.key);
        console.warn('outbox acknowledgment recovery failed', err);
        attemptedThisPass.add(e);
      }
    }

    const emitProgress = (batchSize: number) => {
      const remaining = list.filter((e) => !e.failed && ownerOf(e) === account).length;
      onProgress?.({ sent: out.sent, remaining, total: totalOwnedPending, batchSize, batchIndex, totalBatches });
    };

    const canUnified = (e: OutboxEntry) =>
      !outboxBatchUnsupported &&
      OUTBOX_BATCHABLE.has(e.action) &&
      !unsupportedInOutboxBatch.has(e.action) &&
      !e.acknowledged_result &&
      approxEntryBytes(e) <= OUTBOX_ITEM_MAX_BATCH_BYTES;

    const canLegacyBank = (e: OutboxEntry) =>
      !bankBatchUnsupported &&
      LEGACY_BANK_BATCHABLE.has(e.action) &&
      !e.acknowledged_result &&
      (outboxBatchUnsupported || unsupportedInOutboxBatch.has(e.action));

    // Sends ONE batch (up to 100 items) as a single HTTP request.
    // Returns 'handled' when the server answered, 'stop' on a transient/global failure, and
    // 'fallback' when the deployed script does not support the batch endpoint or action set.
    const flushBatch = async (endpoint: 'outbox_batch' | 'bank_batch', entries: OutboxEntry[]): Promise<'handled' | 'stop' | 'fallback'> => {
      batchIndex += 1;
      entries.forEach((e) => inFlight.add(e.key));
      let bres: any;
      try { bres = await postToAppsScript({ action: endpoint, items: entries.map((e) => e.payload) }); }
      catch (err) { entries.forEach((e) => inFlight.delete(e.key)); throw err; }
      if (bres?.success && Array.isArray(bres.results) && bres.results.length === entries.length) {
        let batchSent = 0;
        let hasRetry = false;
        let sawUnsupportedAction = false;
        const acked: Array<{ entry: OutboxEntry; result: any }> = [];
        for (let k = 0; k < entries.length; k++) {
          const e = entries[k];
          const r = bres.results[k];
          if (r?.success) {
            e.acknowledged_result = r;
            acked.push({ entry: e, result: r });
          } else if (r?.network || r?.retry) {
            hasRetry = true;
            continue; // not processed (transient / server time budget): keep, no penalty
          } else if (r?.action && /پشتیبانی/.test(String(r?.error || ''))) {
            // Only mark THIS action unsupported so all other items continue batching at 100.
            if (endpoint === 'outbox_batch') unsupportedInOutboxBatch.add(String(r.action));
            else bankBatchUnsupported = true;
            sawUnsupportedAction = true;
          } else if (r?.needs_review && !NON_DUPLICATING_ACTIONS.has(String(e.action || '').toLowerCase())) {
            e.failed = true;
            e.needs_review = true;
            e.error = r?.error || 'نتیجه ثبت قبلی نیازمند بررسی است.';
            out.failed++;
          } else {
            e.attempts += 1;
            e.error = r?.error || r?.message || 'خطای نامشخص سرور';
            if (NON_DUPLICATING_ACTIONS.has(String(e.action || '').toLowerCase()) && /شناسه عملیات|بررسی/.test(String(e.error)) && e.payload) {
              e.payload.request_id = uuid();
            }
            attemptedThisPass.add(e);
            if (e.attempts >= 3) { e.failed = true; out.failed++; }
          }
        }
        if (acked.length > 0) {
          // Persist durable acknowledgments once for the whole batch before running local callbacks.
          await persist();
          for (const { entry: e, result: r } of acked) {
            await queueDeferredDelete(e, r, list);
            await queueDeferredUpdate(e, list);
            try {
              await onSuccess(e, r);
              const at = list.findIndex((item) => item.key === e.key);
              if (at >= 0) list.splice(at, 1);
              delete e.acknowledged_result;
            } catch (err) { console.warn('outbox onSuccess handler failed; acknowledgment retained for recovery', err); }
            out.sent++;
            batchSent++;
          }
        }
        entries.forEach((e) => inFlight.delete(e.key));
        await persist();
        emitProgress(entries.length);
        if (hasRetry && batchSent === 0 && !sawUnsupportedAction) {
          out.lockBusy = true;
          return 'stop';
        }
        return 'handled';
      }
      entries.forEach((e) => inFlight.delete(e.key));
      if (bres?.network) { out.offline = true; out.kind = bres.kind; return 'stop'; }
      if (isAuthError(bres?.error || bres?.message)) { out.authExpired = true; return 'stop'; }
      if (isLockError(bres)) { out.lockBusy = true; return 'stop'; }
      if (/Unknown action/i.test(String(bres?.error || bres?.message || ''))) {
        if (endpoint === 'outbox_batch') outboxBatchUnsupported = true; else bankBatchUnsupported = true;
      } else if (endpoint === 'bank_batch') {
        bankBatchUnsupported = true;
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

      if (canUnified(entry)) {
        const chunk: OutboxEntry[] = [];
        let bytes = 0;
        for (let k = i; k < list.length && chunk.length < OUTBOX_BATCH_SIZE; k++) {
          const c = list[k];
          if (c.failed || attemptedThisPass.has(c) || ownerOf(c) !== account || !canUnified(c)) break;
          const size = approxEntryBytes(c);
          if (chunk.length > 0 && bytes + size > OUTBOX_BATCH_MAX_BYTES) break;
          chunk.push(c);
          bytes += size;
        }
        if (chunk.length > 1) {
          const status = await flushBatch('outbox_batch', chunk);
          if (status === 'stop') break;
          if (status === 'handled') continue;
        }
      } else if (canLegacyBank(entry)) {
        const chunk: OutboxEntry[] = [];
        for (let k = i; k < list.length && chunk.length < OUTBOX_BATCH_SIZE; k++) {
          const c = list[k];
          if (c.failed || attemptedThisPass.has(c) || ownerOf(c) !== account || !canLegacyBank(c)) break;
          chunk.push(c);
        }
        if (chunk.length > 1) {
          const status = await flushBatch('bank_batch', chunk);
          if (status === 'stop') break;
          if (status === 'handled') continue;
        }
      }

      if (entry.acknowledged_result) { i++; continue; }
      inFlight.add(entry.key);
      let res: any;
      try { res = await postToAppsScript(entry.payload); }
      catch (err) { inFlight.delete(entry.key); throw err; }
      if (res?.success) {
        entry.acknowledged_result = res;
        await persist();
        await queueDeferredDelete(entry, res, list);
        await queueDeferredUpdate(entry, list);
        try {
          await onSuccess(entry, res);
          const at = list.findIndex((item) => item.key === entry.key);
          if (at >= 0) list.splice(at, 1);
          delete entry.acknowledged_result;
        } catch (err) { console.warn('outbox onSuccess handler failed; acknowledgment retained for recovery', err); }
        inFlight.delete(entry.key);
        await persist();
        out.sent++;
        emitProgress(1);
        continue;
      }
      inFlight.delete(entry.key);
      if (res?.network) { out.offline = true; out.kind = res.kind; break; }
      if (isAuthError(res?.error || res?.message)) { out.authExpired = true; break; }
      if (isLockError(res)) { out.lockBusy = true; break; }
      if (res?.needs_review && !NON_DUPLICATING_ACTIONS.has(String(entry.action || '').toLowerCase())) {
        // The server may or may not have written the row: never replay automatically.
        entry.failed = true;
        entry.needs_review = true;
        entry.error = res?.error || res?.message || 'نتیجه ثبت نیازمند بررسی است.';
        await persist();
        out.failed++;
        i++;
        continue;
      }
      entry.attempts += 1;
      entry.error = res?.message || res?.error || 'خطای نامشخص سرور';
      if (NON_DUPLICATING_ACTIONS.has(String(entry.action || '').toLowerCase()) && /شناسه عملیات|بررسی/.test(String(entry.error)) && entry.payload) {
        entry.payload.request_id = uuid();
      }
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

import type { InsurancePdfBatch, TreasuryMovement } from '../types';
import { postToAppsScript } from './googleSheets';

const TREASURY_STORAGE_KEY = 'school_finance_treasury_movements_v1';
const INSURANCE_BATCHES_STORAGE_KEY = 'school_finance_insurance_batches_v1';

export type CloudSyncResult<T> = {
  items: T[];
  synced: boolean;
  cloudUnsupported?: boolean;
  error?: string;
};

function readLocalArray<T>(key: string): T[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalArray<T>(key: string, items: T[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(items));
  } catch {
    // Ignore quota errors cleanly
  }
}

function isUnknownActionError(err: unknown): boolean {
  const msg = String((err as any)?.message || err || '');
  return /unknown action|عملیات ناشناخته|not found/i.test(msg);
}

/* ==================== انتقال بین بانکی و قرض‌دهی ==================== */

export function loadLocalTreasuryMovements(): TreasuryMovement[] {
  return readLocalArray<TreasuryMovement>(TREASURY_STORAGE_KEY).sort((a, b) =>
    String(b.date || '').localeCompare(String(a.date || '')) ||
    String(b.created_at || '').localeCompare(String(a.created_at || ''))
  );
}

export function saveLocalTreasuryMovements(items: TreasuryMovement[]): void {
  writeLocalArray(TREASURY_STORAGE_KEY, items);
}

export async function fetchTreasuryMovements(): Promise<CloudSyncResult<TreasuryMovement>> {
  const local = loadLocalTreasuryMovements();
  try {
    const res: any = await postToAppsScript({ action: 'treasury_movements_get' });
    if (res?.success && Array.isArray(res.items)) {
      const serverItems = res.items as TreasuryMovement[];
      // Keep local items if server is empty (first migration) or merge by id preferring newer updated_at
      const mergedMap = new Map<string, TreasuryMovement>();
      for (const item of serverItems) {
        if (item?.id) mergedMap.set(item.id, item);
      }
      for (const item of local) {
        if (!item?.id) continue;
        const prev = mergedMap.get(item.id);
        if (!prev) {
          mergedMap.set(item.id, item);
        } else {
          const prevTime = new Date(prev.updated_at || prev.created_at || 0).getTime();
          const curTime = new Date(item.updated_at || item.created_at || 0).getTime();
          if (curTime > prevTime) mergedMap.set(item.id, item);
        }
      }
      const merged = Array.from(mergedMap.values()).sort((a, b) =>
        String(b.date || '').localeCompare(String(a.date || '')) ||
        String(b.created_at || '').localeCompare(String(a.created_at || ''))
      );
      saveLocalTreasuryMovements(merged);
      return { items: merged, synced: true };
    }
    const errText = String(res?.error || '');
    return {
      items: local,
      synced: false,
      cloudUnsupported: /unknown action|ناشناخته/i.test(errText),
      error: errText || undefined,
    };
  } catch (err) {
    return {
      items: local,
      synced: false,
      cloudUnsupported: isUnknownActionError(err),
      error: err instanceof Error ? err.message : undefined,
    };
  }
}

export async function persistTreasuryMovements(
  items: TreasuryMovement[]
): Promise<{ synced: boolean; cloudUnsupported?: boolean; error?: string }> {
  saveLocalTreasuryMovements(items);
  try {
    const res: any = await postToAppsScript({
      action: 'treasury_movements_save',
      items: items.slice(0, 400),
    });
    if (res?.success) return { synced: true };
    const errText = String(res?.error || '');
    return {
      synced: false,
      cloudUnsupported: /unknown action|ناشناخته/i.test(errText),
      error: errText || undefined,
    };
  } catch (err) {
    return {
      synced: false,
      cloudUnsupported: isUnknownActionError(err),
      error: err instanceof Error ? err.message : undefined,
    };
  }
}

/* ==================== سوابق آپلود PDF بیمه تأمین اجتماعی ==================== */

export function loadLocalInsuranceBatches(): InsurancePdfBatch[] {
  return readLocalArray<InsurancePdfBatch>(INSURANCE_BATCHES_STORAGE_KEY).sort((a, b) =>
    String(b.created_at || '').localeCompare(String(a.created_at || ''))
  );
}

export function saveLocalInsuranceBatches(items: InsurancePdfBatch[]): void {
  writeLocalArray(INSURANCE_BATCHES_STORAGE_KEY, items);
}

export async function fetchInsuranceBatches(): Promise<CloudSyncResult<InsurancePdfBatch>> {
  const local = loadLocalInsuranceBatches();
  try {
    const res: any = await postToAppsScript({ action: 'insurance_batches_get' });
    if (res?.success && Array.isArray(res.items)) {
      const mergedMap = new Map<string, InsurancePdfBatch>();
      for (const b of res.items as InsurancePdfBatch[]) {
        if (b?.id) mergedMap.set(b.id, b);
      }
      for (const b of local) {
        if (b?.id && !mergedMap.has(b.id)) mergedMap.set(b.id, b);
      }
      const merged = Array.from(mergedMap.values()).sort((a, b) =>
        String(b.created_at || '').localeCompare(String(a.created_at || ''))
      );
      saveLocalInsuranceBatches(merged);
      return { items: merged, synced: true };
    }
    const errText = String(res?.error || '');
    return {
      items: local,
      synced: false,
      cloudUnsupported: /unknown action|ناشناخته/i.test(errText),
      error: errText || undefined,
    };
  } catch (err) {
    return {
      items: local,
      synced: false,
      cloudUnsupported: isUnknownActionError(err),
      error: err instanceof Error ? err.message : undefined,
    };
  }
}

export async function persistInsuranceBatches(
  items: InsurancePdfBatch[]
): Promise<{ synced: boolean; cloudUnsupported?: boolean; error?: string }> {
  saveLocalInsuranceBatches(items);
  try {
    // Keep compact summary rows in Settings cell limit
    const compact = items.slice(0, 60);
    const res: any = await postToAppsScript({
      action: 'insurance_batches_save',
      items: compact,
    });
    if (res?.success) return { synced: true };
    const errText = String(res?.error || '');
    return {
      synced: false,
      cloudUnsupported: /unknown action|ناشناخته/i.test(errText),
      error: errText || undefined,
    };
  } catch (err) {
    return {
      synced: false,
      cloudUnsupported: isUnknownActionError(err),
      error: err instanceof Error ? err.message : undefined,
    };
  }
}

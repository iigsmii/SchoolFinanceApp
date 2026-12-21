export interface UnlinkedAutoExclude {
  bankIds: Set<number>;
  txIds: Set<number>;
}

interface StoredExclude {
  bankIds: number[];
  txIds: number[];
}

const STORAGE_PREFIX = 'school_finance_unlinked_auto_exclude_';

function storageKey(scopeKey: string): string {
  const clean = String(scopeKey || 'default').trim().replace(/[^a-zA-Z0-9_-]/g, '_');
  return `${STORAGE_PREFIX}${clean || 'default'}`;
}

function readStored(scopeKey: string): StoredExclude {
  try {
    if (typeof localStorage === 'undefined') return { bankIds: [], txIds: [] };
    const raw = localStorage.getItem(storageKey(scopeKey));
    if (!raw) return { bankIds: [], txIds: [] };
    const parsed = JSON.parse(raw);
    const bankIds: number[] = Array.isArray(parsed?.bankIds)
      ? Array.from(new Set<number>(parsed.bankIds.map((v: unknown) => Number(v)).filter((n: number) => Number.isFinite(n) && n > 0)))
      : [];
    const txIds: number[] = Array.isArray(parsed?.txIds)
      ? Array.from(new Set<number>(parsed.txIds.map((v: unknown) => Number(v)).filter((n: number) => Number.isFinite(n) && n !== 0)))
      : [];
    return { bankIds, txIds };
  } catch {
    return { bankIds: [], txIds: [] };
  }
}

function writeStored(scopeKey: string, data: StoredExclude): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(storageKey(scopeKey), JSON.stringify(data));
  } catch {
    // ignore quota / storage failures
  }
}

export function loadUnlinkedAutoExclude(scopeKey: string): UnlinkedAutoExclude {
  const stored = readStored(scopeKey);
  return {
    bankIds: new Set(stored.bankIds),
    txIds: new Set(stored.txIds),
  };
}

export function addUnlinkedAutoExclude(
  scopeKey: string,
  bankIds: number[],
  txIds: number[]
): UnlinkedAutoExclude {
  const stored = readStored(scopeKey);
  const bankSet = new Set(stored.bankIds);
  const txSet = new Set(stored.txIds);
  bankIds.map(Number).filter((n) => Number.isFinite(n) && n > 0).forEach((id) => bankSet.add(id));
  txIds.map(Number).filter((n) => Number.isFinite(n) && n !== 0).forEach((id) => txSet.add(id));
  writeStored(scopeKey, { bankIds: Array.from(bankSet), txIds: Array.from(txSet) });
  return { bankIds: bankSet, txIds: txSet };
}

export function removeUnlinkedAutoExclude(
  scopeKey: string,
  bankIds: number[],
  txIds: number[]
): UnlinkedAutoExclude {
  const stored = readStored(scopeKey);
  const removeBank = new Set(bankIds.map(Number));
  const removeTx = new Set(txIds.map(Number));
  const nextBank = stored.bankIds.filter((id) => !removeBank.has(id));
  const nextTx = stored.txIds.filter((id) => !removeTx.has(id));
  writeStored(scopeKey, { bankIds: nextBank, txIds: nextTx });
  return { bankIds: new Set(nextBank), txIds: new Set(nextTx) };
}

export function isAutoExcludedBank(bankId: number, exclude?: UnlinkedAutoExclude): boolean {
  return Boolean(exclude && exclude.bankIds.has(Number(bankId)));
}

export function isAutoExcludedTx(txId: number, exclude?: UnlinkedAutoExclude): boolean {
  return Boolean(exclude && exclude.txIds.has(Number(txId)));
}

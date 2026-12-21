import type { BankAccount, BankTransaction, Cheque, School, Transaction } from '../types';
import { isNonBankPaymentSource } from './claims';
import { isUncollectedChequeTx } from './cheques';
import { jalaliToIso } from './jalali';

/**
 * Pure bank-reconciliation logic (no React, no storage).
 *
 * Golden rule: a bank row is attached to a school ONLY through something the user registered —
 * a POS terminal number (school record or reconciliation rules) or a petty-cash card that carries a school.
 * There is NO default school; everything else stays "unassigned".
 * One terminal may be SHARED by several schools (e.g. morning and evening shifts): then the row belongs to
 * that group of schools until it is matched or registered for one of them.
 */

export interface PosTerminalRule { terminal: string; schoolId: number; schoolName?: string }
export interface PettyCardRule {
  card: string;
  managerName: string;
  managerId?: string | number;
  accountSuffix?: string;
  bankAccountId?: number;
  schoolId?: number;
  active?: boolean;
}

/** Which bank account a school's POS settlements are paid into (0 / missing = not specified). */
export interface PosAccountRule { schoolId: number; bankAccountId: number }

export type BankStream = 'pos' | 'petty' | 'fees' | 'other';

export const toLatinDigits = (val: unknown): string =>
  String(val ?? '')
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));

export const normalizeCard = (val: unknown): string => toLatinDigits(val).replace(/\D/g, '');
export const normalizeTerminal = (val: unknown): string => toLatinDigits(val).replace(/\D/g, '').replace(/^0+/, '');

const splitTerminals = (val: unknown): string[] =>
  String(val ?? '')
    .split(/[,،;؛\n\s]+/)
    .map(normalizeTerminal)
    .filter(Boolean);

/* ------------------------------------------------------------------ terminals */

export interface TerminalRegistry {
  /** Every school a terminal was registered for (several = shared terminal). */
  schoolsOf: (terminal: unknown) => number[];
  /** The school of a terminal, or 0 when unregistered or shared by several schools. */
  schoolOf: (terminal: unknown) => number;
  isRegistered: (terminal: unknown) => boolean;
  /** Bank account that receives this school's POS money, 0 when not specified. */
  posAccountOf: (schoolId: number) => number;
  /** Terminals registered for more than one school. */
  shared: Array<{ terminal: string; schoolIds: number[] }>;
}

export function buildTerminalRegistry(
  rules: PosTerminalRule[],
  schools: Pick<School, 'id' | 'pos_terminal_number'>[],
  posAccounts: PosAccountRule[] = [],
): TerminalRegistry {
  const accountOf = new Map<number, number>();
  posAccounts.forEach((p) => { if (Number(p.schoolId) && Number(p.bankAccountId)) accountOf.set(Number(p.schoolId), Number(p.bankAccountId)); });
  const map = new Map<string, Set<number>>();
  const add = (terminal: unknown, schoolId: unknown) => {
    const t = normalizeTerminal(terminal);
    const s = Number(schoolId || 0);
    if (!t || !s) return;
    if (!map.has(t)) map.set(t, new Set());
    map.get(t)!.add(s);
  };
  rules.forEach((r) => add(r.terminal, r.schoolId));
  schools.forEach((sc) => splitTerminals(sc.pos_terminal_number).forEach((t) => add(t, sc.id)));
  const schoolsOf = (terminal: unknown) => Array.from(map.get(normalizeTerminal(terminal)) || []);
  return {
    schoolsOf,
    schoolOf: (terminal) => {
      const list = schoolsOf(terminal);
      return list.length === 1 ? list[0] : 0;
    },
    isRegistered: (terminal) => schoolsOf(terminal).length > 0,
    posAccountOf: (schoolId) => accountOf.get(Number(schoolId)) || 0,
    shared: Array.from(map.entries())
      .filter(([, set]) => set.size > 1)
      .map(([terminal, set]) => ({ terminal, schoolIds: Array.from(set) })),
  };
}

/* ------------------------------------------------------------------ rows */

export function rowBelongsToAccount(row: BankTransaction, account: BankAccount | null): boolean {
  if (!account) return true;
  const rowAccount = String(row.bank_account || '').trim();
  const accountNumber = String(account.account_number || '').trim();
  if (rowAccount && (rowAccount === accountNumber || rowAccount === String(account.id) || rowAccount === String(account.name || ''))) return true;
  const rowDigits = toLatinDigits(rowAccount).replace(/\D/g, '');
  const accDigits = toLatinDigits(accountNumber).replace(/\D/g, '');
  if (rowDigits.length >= 4 && accDigits.length >= 4 && rowDigits === accDigits) return true;
  const suffix = accDigits.slice(-3);
  const rowSuffix = toLatinDigits(row.account_suffix || '').replace(/\D/g, '');
  return !!suffix && rowSuffix === suffix;
}

/** Resolve an imported row only when its account identifier points to exactly one configured account. */
export function uniqueBankAccountForRow(row: BankTransaction, accounts: BankAccount[]): BankAccount | undefined {
  const matches = accounts.filter((account) => rowBelongsToAccount(row, account));
  return matches.length === 1 ? matches[0] : undefined;
}

export function findPettyCard(row: BankTransaction, cards: PettyCardRule[], account: BankAccount | null): PettyCardRule | undefined {
  if (row.direction !== 'withdrawal') return undefined;
  const card = normalizeCard(row.source_card_number || row.card_number);
  if (!card) return undefined;
  return cards.find((c) =>
    c.active !== false &&
    normalizeCard(c.card) === card &&
    (!Number(c.bankAccountId) || !account || Number(c.bankAccountId) === Number(account.id)));
}

export const MAX_BANK_FEE_AMOUNT = 500000;

export const normalizeBankText = (val: unknown): string =>
  toLatinDigits(val)
    .replace(/[يى]/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[\u200c\u200f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

/**
 * True for the "شاپرک - تجمیعی" deposit lines of a bank statement (Arabic or Persian letters). Such a line is the
 * sum of many card-reader payments that are already in the books one by one, so it is never matched or
 * registered as a payment of its own (see utils/shaparakSettlement.ts).
 */
export const isShaparakAggregateRow = (row: Pick<BankTransaction, 'description' | 'direction'>): boolean => {
  if (row.direction === 'withdrawal' || row.direction === 'pos_sale') return false;
  const text = normalizeBankText(row.description);
  return text.includes('تجمیعی') && (text.includes('شاپرک') || text.includes('shaparak'));
};

const FEE_PREFIX_RE = /^(?:برداشت\s*(?:بابت\s*)?)?(?:کارمزد|ابونمان|آبونمان|ابونمه|آبونمه|هزینه\s*(?:پیامک|خدمات\s*بانکی)|commission\b|bank\s*fee\b|service\s*charge\b)/;

const isTransferOrAchNormalized = (norm: string): boolean => {
  if (!norm) return false;
  const mentionsAch = /(?:^|[^a-z])(?:ach|ahc|swift)(?:[a-z0-9]*)(?:$|[^a-z])/i.test(norm);
  const hasCompoundFee = /و\s*کارمزد/.test(norm);
  const startsWithFee = FEE_PREFIX_RE.test(norm);
  if (hasCompoundFee) return true;
  if (mentionsAch && !startsWithFee) return true;
  if (startsWithFee) return false;
  return /^(?:حواله|انتقال|واریز|برداشت|پایا|ساتنا|پل|شبا|خرید|پرداخت\s*قبض|چک|اقساط|تسهیلات)/i.test(norm) ||
    /(?:انتقال\s*وجه|کارت\s*به\s*کارت|واریز\s*از|برداشت\s*از|\bwire\s*transfer\b|\btransfer\b)/i.test(norm);
};

export const isBankFeeText = (description: unknown, assignedPurpose?: unknown): boolean => {
  const descNorm = normalizeBankText(description);
  if (isTransferOrAchNormalized(descNorm)) return false;
  if (FEE_PREFIX_RE.test(descNorm)) return true;
  if (/(?:کارمزد|ابونمان|آبونمان|ابونمه|آبونمه|پیامک|sms\s*fee|service\s*charge|commission|\bfee\b)/i.test(descNorm)) return true;
  const purposeNorm = normalizeBankText(assignedPurpose);
  return purposeNorm.includes('کارمزد');
};

export const isBankFeeRow = (
  row: Pick<BankTransaction, 'amount' | 'direction' | 'description' | 'assigned_purpose' | 'fee_amount' | 'terminal_number'>,
): boolean => {
  const amount = Number(row.amount || 0);
  if (!Number.isFinite(amount) || amount <= 0 || amount > MAX_BANK_FEE_AMOUNT) return false;
  if (row.direction === 'deposit' || row.direction === 'pos_sale') return false;
  const explicitFeeText = isBankFeeText(row.description, row.assigned_purpose);
  if (normalizeTerminal(row.terminal_number) && (row.direction !== 'withdrawal' || !explicitFeeText)) return false;
  const descNorm = normalizeBankText(row.description);
  if (isTransferOrAchNormalized(descNorm)) return false;
  if (explicitFeeText) return true;
  const feeAmt = Number(row.fee_amount || 0);
  return Number.isFinite(feeAmt) && feeAmt > 0 && feeAmt <= MAX_BANK_FEE_AMOUNT;
};

export const isFeeExpenseTx = (
  tx: Pick<Transaction, 'kind' | 'expense_category_id' | 'expense_category_name' | 'description' | 'comment' | 'tracking_code'>,
): boolean => {
  if (tx.kind !== 'هزینه') return false;
  if (String(tx.expense_category_id || '') === '10') return true;
  const blob = normalizeBankText([tx.expense_category_name, tx.description, tx.comment, tx.tracking_code].filter(Boolean).join(' '));
  return /(?:کارمزد|ابونمان|آبونمان|پیامک|bank\s*fee|^fee-)/i.test(blob);
};

export function classifyStream(row: BankTransaction, registry: TerminalRegistry, cards: PettyCardRule[], account: BankAccount | null): BankStream {
  if (row.direction === 'pos_sale') return 'pos';
  if (isBankFeeRow(row)) return 'fees';
  if (normalizeTerminal(row.terminal_number)) return 'pos';
  if (findPettyCard(row, cards, account)) return 'petty';
  return 'other';
}

/** Returns all schools allowed to use an account, while reading legacy single-school records safely. */
export const bankAccountSchoolIds = (account: Pick<BankAccount, 'school_id' | 'school_ids'> | null | undefined): number[] => {
  if (!account) return [];
  const raw: any = account.school_ids;
  const values = Array.isArray(raw) ? raw : String(raw || '').split(/[,،;؛\s]+/);
  const ids = Array.from(new Set(values.map(Number).filter((id) => Number.isFinite(id) && id > 0)));
  if (!ids.length && Number(account.school_id) > 0) ids.push(Number(account.school_id));
  return ids;
};

export interface RowOwner {
  schoolId: number; // 0 = unassigned (or shared, see candidateSchoolIds)
  /** Schools that may own the row: the terminal's schools whose POS money goes into this account. Empty = unknown. */
  candidateSchoolIds: number[];
  /** The terminal is registered, but only for schools whose POS account is a DIFFERENT bank account. */
  foreignAccount: boolean;
  managerName: string;
  managerId: string;
  cardNumber: string;
}

/** Who is responsible for a bank row. Never falls back to a default school. */
export function ownerOfRow(row: BankTransaction, registry: TerminalRegistry, cards: PettyCardRule[], account: BankAccount | null): RowOwner {
  const owner: RowOwner = { schoolId: 0, candidateSchoolIds: [], foreignAccount: false, managerName: '', managerId: '', cardNumber: '' };
  const terminal = normalizeTerminal(row.terminal_number);
  if (terminal) {
    // A row with a terminal gets its school from the registered terminal only. A school stored on the row
    // by older app versions (default "school 1") is ignored.
    const registered = registry.schoolsOf(terminal);
    // A school whose POS is paid into another account cannot own a row of this account.
    owner.candidateSchoolIds = registered.filter((id) => {
      const acc = registry.posAccountOf(id);
      return !acc || !account || acc === Number(account.id);
    });
    owner.foreignAccount = registered.length > 0 && owner.candidateSchoolIds.length === 0;
    owner.schoolId = owner.candidateSchoolIds.length === 1 ? owner.candidateSchoolIds[0] : 0;
    return owner;
  }
  const card = findPettyCard(row, cards, account);
  if (card) {
    owner.managerName = String(card.managerName || '').trim();
    owner.managerId = card.managerId === undefined || card.managerId === null ? '' : String(card.managerId);
    owner.cardNumber = normalizeCard(card.card);
    if (Number(card.schoolId) > 0) { owner.schoolId = Number(card.schoolId); owner.candidateSchoolIds = [owner.schoolId]; }
  }
  // An explicitly assigned/matched bank row keeps its concrete school. Otherwise, a shared
  // account constrains reference matching to the schools configured on that bank account.
  if (!owner.schoolId && Number(row.school_id) > 0 && (row.assigned_student_id || row.matched_transaction_id)) {
    owner.schoolId = Number(row.school_id);
    owner.candidateSchoolIds = [owner.schoolId];
  }
  if (!owner.candidateSchoolIds.length) {
    const accountSchools = bankAccountSchoolIds(account);
    owner.candidateSchoolIds = accountSchools;
    owner.schoolId = accountSchools.length === 1 ? accountSchools[0] : 0;
  }
  return owner;
}

/* ------------------------------------------------------------------ matching */

export interface AutoMatch {
  bankId: number;
  txId: number;
  tier: 'reference' | 'petty_card' | 'pos_terminal' | 'bank_fee';
  schoolId: number;
}

export const CODE_MATCH_DAYS = 5;
export const WIDE_CODE_MATCH_DAYS = 45;
export const STRONG_CODE_MATCH_DAYS = 180;
export const MATCHABLE_KINDS = new Set(['شهریه', 'هزینه', 'دریافت متفرقه', 'تسویه_مدیر', 'کمک به مجموعه']);
export const isOutgoingKind = (kind?: string): boolean => kind === 'هزینه' || kind === 'تسویه_مدیر';

export const txSchoolIds = (t: Pick<Transaction, 'kind' | 'school_id' | 'linked_account_name'>): number[] => {
  const ids = new Set<number>();
  if (Number(t.school_id) > 0) ids.add(Number(t.school_id));
  if (t.kind === 'تسویه_مدیر' && /^\s*\d+(\s*,\s*\d+)*\s*$/.test(String(t.linked_account_name || ''))) {
    String(t.linked_account_name || '')
      .split(',')
      .map((x) => Number(x.trim()))
      .filter((n) => Number.isFinite(n) && n > 0)
      .forEach((n) => ids.add(n));
  }
  return Array.from(ids);
};

export const isBankEligibleTransaction = (
  t: Pick<Transaction, 'kind' | 'review_status' | 'payment_source' | 'payment_method' | 'tracking_code'>,
  cheques: Cheque[] = [],
): boolean => {
  if (!MATCHABLE_KINDS.has(String(t.kind || ''))) return false;
  if (t.review_status === 'rejected' || t.review_status === 'delete_pending') return false;
  if (isNonBankPaymentSource(t.payment_source) || isNonBankPaymentSource(t.payment_method)) return false;
  if (cheques.length && isUncollectedChequeTx(t as Transaction, cheques)) return false;
  return true;
};

const normalizeIsoDay = (v: unknown): string => {
  const s = toLatinDigits(v).trim().replace(/\s+\d{1,2}:\d{1,2}.*$/, '').trim();
  if (/^(13|14)\d{2}[\/\-.]\d{1,2}[\/\-.]\d{1,2}$/.test(s)) {
    const m = s.match(/^(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})$/);
    if (m) {
      try { return jalaliToIso(`${m[1]}/${m[2]}/${m[3]}`); } catch { return s; }
    }
  }
  return s.replace(/\//g, '-').slice(0, 10);
};

const utcDayCache = new Map<string, number>();
const toUtcDayCached = (value: string): number => {
  const key = String(value ?? '');
  const hit = utcDayCache.get(key);
  if (hit !== undefined) return hit;
  const match = normalizeIsoDay(key).match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  let ms = NaN;
  if (match) {
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const candidate = Date.UTC(year, month - 1, day);
    const parsed = new Date(candidate);
    if (parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day) {
      ms = candidate;
    }
  }
  if (utcDayCache.size > 4000) utcDayCache.clear();
  utcDayCache.set(key, ms);
  return ms;
};

export const safeDayDiff = (a: string, b: string): number => {
  const x = toUtcDayCached(a);
  const y = toUtcDayCached(b);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return Infinity;
  return Math.abs((x - y) / 86400000);
};

const expandScientificDigits = (raw: string): string => {
  const m = raw.trim().match(/^(\d+)(?:\.(\d+))?[eE]\+?(\d+)$/);
  if (!m) return raw;
  const exp = Number(m[3]);
  if (!Number.isFinite(exp) || exp < 0 || exp > 40) return raw;
  const combined = m[1] + (m[2] || '');
  const shift = exp - (m[2] || '').length;
  return shift >= 0 ? combined + '0'.repeat(shift) : raw;
};

/** Digits/letters only, trailing float `.0` removed, no leading zeros: managers type "83363" for "083363". */
export const codeOf = (v: unknown): string =>
  expandScientificDigits(toLatinDigits(v).trim())
    .replace(/\.0+$/, '')
    .replace(/[^0-9A-Za-z]/g, '')
    .replace(/^0+(?=.)/, '');

const extractBankCodesCache = new Map<string, string[]>();

/** Extracts all candidate codes from a raw field (handles compound strings like "123456 / 987654321012"). */
export const extractBankCodes = (v: unknown): string[] => {
  const rawInput = String(v ?? '');
  if (!rawInput) return [];
  const cached = extractBankCodesCache.get(rawInput);
  if (cached) return cached;
  const raw = toLatinDigits(rawInput).trim();
  if (!raw) return [];
  const out: string[] = [];
  const add = (part: string) => {
    const c = codeOf(part);
    if (c && c !== 'بانکی' && !out.includes(c)) out.push(c);
  };
  add(raw);
  raw.split(/[:：/\\|،,;؛\s\-–—]+/).forEach((part) => {
    if (part && part.trim().length >= 2) add(part);
  });
  (raw.match(/\d{4,24}/g) || []).forEach((nr) => add(nr));
  if (extractBankCodesCache.size > 6000) extractBankCodesCache.clear();
  extractBankCodesCache.set(rawInput, out);
  return out;
};

export const sameBankCode = (a: string, b: string): boolean => {
  if (!a || !b) return false;
  if (a === b) return true;
  // Managers often type the trailing 5-6 digits of a 6-12 digit trace or 12-24 digit RRN,
  // or paste a mobile-bank combined receipt trace containing the 6+ digit trace inside.
  const minLen = Math.min(a.length, b.length);
  const maxLen = Math.max(a.length, b.length);
  if (minLen >= 5 && maxLen >= 6 && (a.endsWith(b) || b.endsWith(a))) return true;
  return (minLen >= 6 && maxLen >= 10) && (a.includes(b) || b.includes(a));
};

const BANK_ROW_LABELED_RE = /(?:(?:کد|شماره)\s*)?(?:پیگیری|رهگیری|مرجع|ارجاع|شبا|فیش|حواله|سند|سریال|شناسه|trace|rrn|ref|serial)[:：\s#-]*(\d{5,24})/gi;
const bankRowCodesCache = new WeakMap<object, { sig: string; codes: string[] }>();

export const bankRowCodes = (
  b: Pick<BankTransaction, 'tracking_code' | 'reference_number' | 'pos_reference_code'> & {
    description?: unknown;
    source_card_number?: unknown;
    destination_card_number?: unknown;
    card_number?: unknown;
  },
): string[] => {
  const sig = `${b.tracking_code ?? ''}|${b.reference_number ?? ''}|${b.pos_reference_code ?? ''}|${b.description ?? ''}|${b.source_card_number ?? ''}|${b.destination_card_number ?? ''}|${b.card_number ?? ''}`;
  const cached = b && typeof b === 'object' ? bankRowCodesCache.get(b) : undefined;
  if (cached && cached.sig === sig) return cached.codes;
  const out: string[] = [];
  [b.tracking_code, b.reference_number, b.pos_reference_code].forEach((val) => {
    extractBankCodes(val).forEach((c) => {
      if (!out.includes(c)) out.push(c);
    });
  });
  if (b.description) {
    const cards = new Set(
      [b.source_card_number, b.destination_card_number, b.card_number]
        .map((c) => normalizeCard(c).replace(/^0+(?=.)/, ''))
        .filter((c) => c.length >= 12),
    );
    const desc = toLatinDigits(b.description);
    const matches = desc.match(/\d{6,24}/g) || [];
    matches.forEach((raw) => {
      const c = codeOf(raw);
      if (c && c.length >= 5 && !cards.has(c) && !out.includes(c)) out.push(c);
    });
    BANK_ROW_LABELED_RE.lastIndex = 0;
    let lm: RegExpExecArray | null;
    while ((lm = BANK_ROW_LABELED_RE.exec(desc)) !== null) {
      const c = codeOf(lm[1]);
      if (c && c.length >= 5 && !cards.has(c) && !out.includes(c)) out.push(c);
    }
  }
  if (b && typeof b === 'object') bankRowCodesCache.set(b, { sig, codes: out });
  return out;
};

export const bankMatchesTxCode = (
  b: Pick<BankTransaction, 'tracking_code' | 'reference_number' | 'pos_reference_code'> & {
    description?: unknown;
    source_card_number?: unknown;
    destination_card_number?: unknown;
    card_number?: unknown;
  },
  txTrackingCode: unknown,
): boolean => {
  const bankCodes = bankRowCodes(b);
  const txCodes = extractBankCodes(txTrackingCode);
  if (!bankCodes.length || !txCodes.length) return false;
  return bankCodes.some((bc) => txCodes.some((tc) => sameBankCode(bc, tc)));
};

/** Edit distance (insert/delete/substitute), capped: returns max+1 as soon as it cannot be within `max`. */
export const codeEditDistance = (a: string, b: string, max = 2): number => {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      cur.push(v);
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
};

/** Date window and typo budget for a "mistyped receipt number" match. */
export const TYPO_CODE_MATCH_DAYS = 3;
/** Shortest receipt/reference number that proves a match on its own, whatever school, terminal or account the row is filed under. */
export const EXACT_CODE_MIN_LEN = 6;
export const TYPO_CODE_MIN_LEN = 10;

export function autoMatchBankRows(
  bankRows: BankTransaction[],
  transactions: Transaction[],
  cheques: Cheque[],
  ctx: { registry: TerminalRegistry; cards: PettyCardRule[]; account: BankAccount | null },
): AutoMatch[] {
  const used = new Set<number>();
  transactions.forEach((t) => { if (t.reconciled) used.add(t.id); });

  const eligible = transactions.filter((t) =>
    !t.reconciled &&
    Number(t.amount) > 0 &&
    isBankEligibleTransaction(t, cheques));

  const compatible = (b: BankTransaction, t: Transaction) => {
    if (!b.direction || b.direction === 'unknown') return true;
    return b.direction === 'withdrawal' ? isOutgoingKind(t.kind) : !isOutgoingKind(t.kind);
  };
  const txMatchesAllowedSchools = (
    t: Transaction,
    allowed: number[],
    b?: BankTransaction,
    owner?: RowOwner,
  ) => {
    if (t.kind === 'کمک به مجموعه' && Number(t.school_id || 0) === 0) {
      return !owner?.foreignAccount && !normalizeTerminal(b?.terminal_number) && !owner?.cardNumber;
    }
    return !allowed.length || txSchoolIds(t).some((sid) => allowed.includes(sid));
  };

  const out: AutoMatch[] = [];
  const reconciledTxIds = new Set<number>(transactions.filter((t) => t.reconciled).map((t) => Number(t.id)));
  const open = bankRows.filter((b) =>
    !b.reconciled &&
    !isShaparakAggregateRow(b) &&
    (!Number(b.matched_transaction_id || 0) || !reconciledTxIds.has(Number(b.matched_transaction_id))) &&
    Number(b.amount) > 0);

  const take = (b: BankTransaction, t: Transaction, tier: AutoMatch['tier'], schoolId: number) => {
    used.add(t.id);
    out.push({ bankId: b.id, txId: t.id, tier, schoolId: schoolId || Number(t.school_id) || 0 });
  };
  const done = new Set<number>();

  // Tier 0 — Recover explicit 1-to-1 links (e.g. bank_transaction_id on an auto-fee or desynced matched_transaction_id)
  // before falling through to code/date heuristics so linked rows never get stuck waiting for reconciliation.
  open.forEach((b) => {
    const owner = ownerOfRow(b, ctx.registry, ctx.cards, ctx.account);
    const feeRow = isBankFeeRow(b);
    const explicitHit = eligible.find((t) => {
      if (used.has(t.id) || Number(t.amount) !== Number(b.amount) || !compatible(b, t)) return false;
      const linkedToBank = Number(t.bank_transaction_id || 0) === Number(b.id) || Number(b.matched_transaction_id || 0) === Number(t.id);
      if (!linkedToBank) return false;
      if (feeRow && isFeeExpenseTx(t)) return true;
      if (t.kind === 'کمک به مجموعه' && Number(t.school_id) === 0) return true;
      return txMatchesAllowedSchools(t, owner.candidateSchoolIds, b, owner);
    });
    if (explicitHit) {
      take(
        b,
        explicitHit,
        isFeeExpenseTx(explicitHit) && feeRow ? 'bank_fee' : 'reference',
        owner.schoolId || Number(explicitHit.school_id) || 0,
      );
      done.add(b.id);
    }
  });

  const hasExplicitSchoolIds = Boolean(
    Array.isArray(ctx.account?.school_ids)
      ? ctx.account.school_ids.length > 0
      : String(ctx.account?.school_ids || '').trim(),
  );
  const canRelaxSharedRow = (b: BankTransaction, owner: RowOwner) =>
    !hasExplicitSchoolIds &&
    !normalizeTerminal(b.terminal_number) &&
    !findPettyCard(b, ctx.cards, ctx.account) &&
    !owner.foreignAccount;

  // Tier 1a — same code (tracking_code OR reference_number OR pos_reference_code) + exact amount within ±5 days.
  open.forEach((b) => {
    if (done.has(b.id)) return;
    const codes = bankRowCodes(b);
    if (!codes.length) return;
    const owner = ownerOfRow(b, ctx.registry, ctx.cards, ctx.account);
    const bankSchool = owner.schoolId;
    let hits = eligible.filter((t) =>
      !used.has(t.id) &&
      Number(t.amount) === Number(b.amount) &&
      compatible(b, t) &&
      txMatchesAllowedSchools(t, owner.candidateSchoolIds, b, owner) &&
      safeDayDiff(b.date, t.date) <= CODE_MATCH_DAYS &&
      bankMatchesTxCode(b, t.tracking_code));
    if (!hits.length && canRelaxSharedRow(b, owner) && codes.some((c) => c.length >= 5)) {
      hits = eligible.filter((t) =>
        !used.has(t.id) &&
        Number(t.amount) === Number(b.amount) &&
        compatible(b, t) &&
        !(isOutgoingKind(t.kind) && t.payment_source === 'petty_cash') &&
        extractBankCodes(t.tracking_code).some((c) => c.length >= 5) &&
        safeDayDiff(b.date, t.date) <= CODE_MATCH_DAYS &&
        bankMatchesTxCode(b, t.tracking_code));
    }
    if (hits.length === 1) { take(b, hits[0], 'reference', bankSchool); done.add(b.id); }
  });

  // Tier 1b — wider date window (±45 days) when exact amount + >=4-char unique tracking/reference code agrees.
  open.forEach((b) => {
    if (done.has(b.id)) return;
    const codes = bankRowCodes(b).filter((c) => c.length >= 4);
    if (!codes.length) return;
    const owner = ownerOfRow(b, ctx.registry, ctx.cards, ctx.account);
    const bankSchool = owner.schoolId;
    const matchTier1b = (allowCrossSchool: boolean) =>
      eligible.filter((t) => {
        if (used.has(t.id) || Number(t.amount) !== Number(b.amount) || !compatible(b, t)) return false;
        if (!allowCrossSchool) {
          if (!txMatchesAllowedSchools(t, owner.candidateSchoolIds, b, owner)) return false;
        } else if (isOutgoingKind(t.kind) && t.payment_source === 'petty_cash') {
          return false;
        }
        if (safeDayDiff(b.date, t.date) > WIDE_CODE_MATCH_DAYS) return false;
        const txCodes = extractBankCodes(t.tracking_code).filter((c) => c.length >= (allowCrossSchool ? 5 : 4));
        return txCodes.length > 0 && codes.some((bc) => txCodes.some((tc) => sameBankCode(bc, tc)));
      });
    let hits = matchTier1b(false);
    if (!hits.length && canRelaxSharedRow(b, owner) && codes.some((c) => c.length >= 5)) {
      hits = matchTier1b(true);
    }
    if (hits.length === 1) { take(b, hits[0], 'reference', bankSchool); done.add(b.id); }
  });

  // Tier 1c — long-window fallback (±180 days) for strong >=5-char card-to-card/RRN codes + exact amount.
  open.forEach((b) => {
    if (done.has(b.id)) return;
    const codes = bankRowCodes(b).filter((c) => c.length >= 5);
    if (!codes.length) return;
    const owner = ownerOfRow(b, ctx.registry, ctx.cards, ctx.account);
    const bankSchool = owner.schoolId;
    const matchTier1c = (allowCrossSchool: boolean) =>
      eligible.filter((t) => {
        if (used.has(t.id) || Number(t.amount) !== Number(b.amount) || !compatible(b, t)) return false;
        if (!allowCrossSchool) {
          if (!txMatchesAllowedSchools(t, owner.candidateSchoolIds, b, owner)) return false;
        } else if (isOutgoingKind(t.kind) && t.payment_source === 'petty_cash') {
          return false;
        }
        if (safeDayDiff(b.date, t.date) > STRONG_CODE_MATCH_DAYS) return false;
        const txCodes = extractBankCodes(t.tracking_code).filter((c) => c.length >= 5);
        return txCodes.length > 0 && codes.some((bc) => txCodes.some((tc) => sameBankCode(bc, tc)));
      });
    let hits = matchTier1c(false);
    if (!hits.length && canRelaxSharedRow(b, owner)) {
      hits = matchTier1c(true);
    }
    if (hits.length === 1) { take(b, hits[0], 'reference', bankSchool); done.add(b.id); }
  });

  // Tier 1d — the manager mistyped 1-2 digits of a long receipt number (>=10 digits). Same amount, <=3 days and the
  // pairing must be unique from BOTH sides (one bank row <-> one transaction), otherwise it is left for manual review.
  {
    const pairs: Array<{ b: BankTransaction; t: Transaction; schoolId: number }> = [];
    open.forEach((b) => {
      if (done.has(b.id)) return;
      const bankCodes = bankRowCodes(b).filter((c) => c.length >= TYPO_CODE_MIN_LEN);
      if (!bankCodes.length) return;
      const owner = ownerOfRow(b, ctx.registry, ctx.cards, ctx.account);
      eligible.forEach((t) => {
        if (used.has(t.id) || Number(t.amount) !== Number(b.amount) || !compatible(b, t)) return;
        if (!txMatchesAllowedSchools(t, owner.candidateSchoolIds)) return;
        if (safeDayDiff(b.date, t.date) > TYPO_CODE_MATCH_DAYS) return;
        const txCodes = extractBankCodes(t.tracking_code).filter((c) => c.length >= TYPO_CODE_MIN_LEN);
        if (txCodes.some((tc) => bankCodes.some((bc) => codeEditDistance(bc, tc, 2) <= 2))) {
          pairs.push({ b, t, schoolId: owner.schoolId });
        }
      });
    });
    const perBank = new Map<number, number>();
    const perTx = new Map<number, number>();
    pairs.forEach((p) => {
      perBank.set(p.b.id, (perBank.get(p.b.id) || 0) + 1);
      perTx.set(p.t.id, (perTx.get(p.t.id) || 0) + 1);
    });
    pairs.forEach((p) => {
      if (perBank.get(p.b.id) !== 1 || perTx.get(p.t.id) !== 1) return;
      if (done.has(p.b.id) || used.has(p.t.id)) return;
      take(p.b, p.t, 'reference', p.schoolId);
      done.add(p.b.id);
    });
  }

  // Tier 1e — school is NOT a condition here. A long receipt/reference number (>= EXACT_CODE_MIN_LEN) that agrees
  // exactly, with the same amount and a date within CODE_MATCH_DAYS, is proof enough even when the terminal or
  // account is filed under another school (card readers get carried between complexes, accounts are shared).
  // The payment's own school wins and is written onto the bank row. The pairing must be unique from BOTH sides
  // (one bank row <-> one payment), otherwise it stays for manual review.
  {
    const pairs: Array<{ b: BankTransaction; t: Transaction }> = [];
    open.forEach((b) => {
      if (done.has(b.id)) return;
      const bankCodes = bankRowCodes(b).filter((c) => c.length >= EXACT_CODE_MIN_LEN);
      if (!bankCodes.length) return;
      eligible.forEach((t) => {
        if (used.has(t.id) || Number(t.amount) !== Number(b.amount) || !compatible(b, t)) return;
        if (isOutgoingKind(t.kind) && t.payment_source === 'petty_cash') return;
        if (safeDayDiff(b.date, t.date) > CODE_MATCH_DAYS) return;
        const txCodes = extractBankCodes(t.tracking_code).filter((c) => c.length >= EXACT_CODE_MIN_LEN);
        if (txCodes.some((tc) => bankCodes.some((bc) => sameBankCode(bc, tc)))) pairs.push({ b, t });
      });
    });
    const perBank = new Map<number, number>();
    const perTx = new Map<number, number>();
    pairs.forEach((p) => {
      perBank.set(p.b.id, (perBank.get(p.b.id) || 0) + 1);
      perTx.set(p.t.id, (perTx.get(p.t.id) || 0) + 1);
    });
    pairs.forEach((p) => {
      if (perBank.get(p.b.id) !== 1 || perTx.get(p.t.id) !== 1) return;
      if (done.has(p.b.id) || used.has(p.t.id)) return;
      take(p.b, p.t, 'reference', Number(p.t.school_id) || ownerOfRow(p.b, ctx.registry, ctx.cards, ctx.account).schoolId || 0);
      done.add(p.b.id);
    });
  }

  // Tier 2 — petty-cash withdrawal: registered card + same amount + expense paid by that card within 4 days.
  open.forEach((b) => {
    if (done.has(b.id)) return;
    const card = findPettyCard(b, ctx.cards, ctx.account);
    if (!card) return;
    const cardNo = normalizeCard(card.card);
    const hits = eligible.filter((t) => {
      if (used.has(t.id) || t.kind !== 'هزینه' || t.payment_source !== 'petty_cash') return false;
      if (Number(t.amount) !== Number(b.amount)) return false;
      const tCard = normalizeCard(t.petty_cash_card);
      if (!tCard || !(cardNo.endsWith(tCard.slice(-4)) || tCard.endsWith(cardNo.slice(-4)))) return false;
      if (Number(card.schoolId) > 0 && Number(t.school_id) !== Number(card.schoolId)) return false;
      return safeDayDiff(b.date, t.date) <= 4;
    });
    if (hits.length === 1) { take(b, hits[0], 'petty_card', Number(card.schoolId) || 0); done.add(b.id); }
  });

  // Tier 3 — POS settlement from a REGISTERED terminal: one of its schools, same amount, paid by card reader, ±3 days.
  open.forEach((b) => {
    if (done.has(b.id)) return;
    const terminal = normalizeTerminal(b.terminal_number);
    const schoolIds = terminal ? ownerOfRow(b, ctx.registry, ctx.cards, ctx.account).candidateSchoolIds : [];
    if (!schoolIds.length) return;
    const hits = eligible.filter((t) => {
      if (used.has(t.id) || isOutgoingKind(t.kind) || !txMatchesAllowedSchools(t, schoolIds)) return false;
      if (Number(t.amount) !== Number(b.amount)) return false;
      const viaPos = normalizeTerminal(t.pos_terminal_number) === terminal || /کارت\s*خوان|پوز|pos/i.test(String(t.payment_method || t.payment_source || ''));
      return viaPos && safeDayDiff(b.date, t.date) <= 3;
    });
    if (hits.length === 1) { take(b, hits[0], 'pos_terminal', schoolIds.length === 1 ? schoolIds[0] : 0); done.add(b.id); }
  });

  // Tier 4 — Standalone bank fee (<= 500,000 Rials): match existing fee expenses even without tracking codes,
  // first within ±5 days and then cleanly falling back to ±45 days when unambiguous.
  const pickFeeCandidate = (b: BankTransaction, knownSchoolId: number, candidateSchoolIds: number[], maxDays: number): Transaction | null => {
    const candidates = eligible
      .filter((t) => {
        if (used.has(t.id) || !isFeeExpenseTx(t)) return false;
        if (Number(t.amount) !== Number(b.amount)) return false;
        if (knownSchoolId && Number(t.school_id) !== knownSchoolId) return false;
        if (!knownSchoolId && candidateSchoolIds.length && !candidateSchoolIds.includes(Number(t.school_id))) return false;
        return safeDayDiff(b.date, t.date) <= maxDays;
      })
      .sort((a, c) => safeDayDiff(b.date, a.date) - safeDayDiff(b.date, c.date) || Number(a.id) - Number(c.id));

    if (!candidates.length) return null;
    const minDiff = safeDayDiff(b.date, candidates[0].date);
    const nearest = candidates.filter((t) => safeDayDiff(b.date, t.date) === minDiff);
    const distinctSchools = new Set(nearest.map((t) => Number(t.school_id)));
    if (nearest.length === 1 || distinctSchools.size === 1) {
      return nearest[0];
    }
    const rowDescNorm = normalizeBankText(b.description);
    if (rowDescNorm.length >= 5) {
      const descHits = nearest.filter((t) => normalizeBankText(t.description).includes(rowDescNorm));
      const descSchools = new Set(descHits.map((t) => Number(t.school_id)));
      if (descHits.length === 1 || (descHits.length > 1 && descSchools.size === 1)) {
        return descHits[0];
      }
    }
    return null;
  };

  open.forEach((b) => {
    if (done.has(b.id) || !isBankFeeRow(b)) return;
    const owner = ownerOfRow(b, ctx.registry, ctx.cards, ctx.account);
    const knownSchoolId = owner.schoolId || Number(b.school_id || 0) || Number(ctx.account?.school_id || 0);
    const hit =
      pickFeeCandidate(b, knownSchoolId, owner.candidateSchoolIds, CODE_MATCH_DAYS) ||
      pickFeeCandidate(b, knownSchoolId, owner.candidateSchoolIds, WIDE_CODE_MATCH_DAYS);
    if (hit) {
      take(b, hit, 'bank_fee', knownSchoolId || Number(hit.school_id) || 0);
      done.add(b.id);
    }
  });

  // Tier 3b — Inter-bank card-to-card / bank-transfer 1-to-1 fallback:
  // When sender receipt tracking differs from the receiving bank's statement sequence (or was left blank),
  // safely pair an open non-POS, non-fee, non-petty bank row with the sole open matching transfer tx
  // sharing exact amount & direction compatibility within ±1d (guard ±3d), then ±3d (guard ±5d).
  const isCardToCardBankRow = (b: BankTransaction, owner: RowOwner) =>
    !done.has(b.id) &&
    !normalizeTerminal(b.terminal_number) &&
    b.direction !== 'pos_sale' &&
    !isBankFeeRow(b) &&
    !findPettyCard(b, ctx.cards, ctx.account) &&
    !owner.foreignAccount &&
    Number.isFinite(safeDayDiff(b.date, b.date));

  const isCardToCardTx = (t: Transaction) => {
    if (used.has(t.id)) return false;
    if (t.kind === 'تسویه_مدیر' || t.kind === 'شهریه_بدهی' || t.kind === 'تخفیف_شهریه') return false;
    if (isFeeExpenseTx(t)) return false;
    if (t.payment_source === 'چک' || t.payment_method === 'چک') return false;
    if (isOutgoingKind(t.kind) && t.payment_source === 'petty_cash') return false;
    if (normalizeTerminal(t.pos_terminal_number) || /کارت\s*خوان|پوز|pos/i.test(String(t.payment_method || t.payment_source || ''))) return false;
    return Number.isFinite(safeDayDiff(t.date, t.date));
  };

  const hasConflictingAlphaCode = (b: BankTransaction, t: Transaction) => {
    const bAlpha = bankRowCodes(b).filter((c) => /[A-Za-z]{2,}/.test(c));
    const tAlpha = extractBankCodes(t.tracking_code).filter((c) => /[A-Za-z]{2,}/.test(c));
    if (!bAlpha.length || !tAlpha.length) return false;
    return !bAlpha.some((bc) => tAlpha.some((tc) => sameBankCode(bc, tc)));
  };

  for (const [maxDays, guardDays] of [[1, 3], [3, 5]] as const) {
    open.forEach((b) => {
      const owner = ownerOfRow(b, ctx.registry, ctx.cards, ctx.account);
      if (!isCardToCardBankRow(b, owner)) return;
      const amt = Number(b.amount);
      const restrictToAllowed = hasExplicitSchoolIds || owner.candidateSchoolIds.length > 1;
      const txInGuard = eligible.filter((t) => {
        if (!isCardToCardTx(t) || Number(t.amount) !== amt || !compatible(b, t)) return false;
        if (restrictToAllowed && !txMatchesAllowedSchools(t, owner.candidateSchoolIds, b, owner)) return false;
        return safeDayDiff(b.date, t.date) <= guardDays;
      });
      if (txInGuard.length !== 1) return;
      const hitTx = txInGuard[0];
      if (safeDayDiff(b.date, hitTx.date) > maxDays) return;
      if (hasConflictingAlphaCode(b, hitTx)) return;

      const bankInGuard = open.filter((ob) => {
        const obOwner = ownerOfRow(ob, ctx.registry, ctx.cards, ctx.account);
        if (!isCardToCardBankRow(ob, obOwner) || Number(ob.amount) !== amt || !compatible(ob, hitTx)) return false;
        if (restrictToAllowed && !txMatchesAllowedSchools(hitTx, obOwner.candidateSchoolIds, ob, obOwner)) return false;
        return safeDayDiff(ob.date, hitTx.date) <= guardDays;
      });
      if (bankInGuard.length !== 1 || Number(bankInGuard[0].id) !== Number(b.id)) return;

      take(b, hitTx, 'reference', Number(hitTx.school_id) || owner.schoolId || 0);
      done.add(b.id);
    });
  }

  return out;
}

/* ------------------------------------------------------------------ report */

export interface ResponsibleGroup {
  key: string;
  kind: 'petty' | 'school' | 'shared' | 'unassigned';
  title: string;
  schoolId: number;
  schoolIds: number[];
  managerName: string;
  rows: BankTransaction[];
  total: number;
}

export interface TerminalSummary { terminal: string; count: number; total: number; schoolIds: number[] }

export interface AccountReport {
  groups: ResponsibleGroup[];
  unregisteredCount: number;
  unregisteredTotal: number;
  unknownTerminals: TerminalSummary[];
  /** POS rows imported into this account although their schools' POS money goes to another account. */
  foreignRows: BankTransaction[];
  sharedTerminals: TerminalSummary[];
  feeRows: BankTransaction[];
}

export function buildAccountReport(
  rows: BankTransaction[],
  ctx: { registry: TerminalRegistry; cards: PettyCardRule[]; account: BankAccount | null; schools: Pick<School, 'id' | 'name'>[] },
): AccountReport {
  const groups = new Map<string, ResponsibleGroup>();
  const unknown = new Map<string, TerminalSummary>();
  const shared = new Map<string, TerminalSummary>();
  const feeRows: BankTransaction[] = [];
  const foreignRows: BankTransaction[] = [];
  let unregisteredCount = 0;
  let unregisteredTotal = 0;
  const schoolName = (id: number) => ctx.schools.find((s) => s.id === id)?.name || `مدرسه ${id}`;

  rows.forEach((row) => {
    const stream = classifyStream(row, ctx.registry, ctx.cards, ctx.account);
    if (stream === 'fees') { if (!row.reconciled) feeRows.push(row); return; }
    if (row.reconciled) return;
    const owner = ownerOfRow(row, ctx.registry, ctx.cards, ctx.account);
    if (owner.foreignAccount) { foreignRows.push(row); return; }
    const amount = Number(row.amount || 0);
    unregisteredCount++;
    unregisteredTotal += amount;

    let key: string;
    let kind: ResponsibleGroup['kind'];
    let title: string;
    if (owner.managerName || owner.cardNumber) {
      key = `petty|${owner.managerId || owner.managerName}|${owner.cardNumber}`;
      kind = 'petty';
      title = `کارت تن‌خواه ${owner.managerName || 'بدون نام'} (…${owner.cardNumber.slice(-4)})`;
    } else if (owner.schoolId) {
      key = `school|${owner.schoolId}`;
      kind = 'school';
      title = schoolName(owner.schoolId);
    } else if (owner.candidateSchoolIds.length > 1) {
      const ids = [...owner.candidateSchoolIds].sort((a, b) => a - b);
      key = `shared|${ids.join(',')}`;
      kind = 'shared';
      title = `پایانه مشترک: ${ids.map(schoolName).join(' / ')}`;
    } else {
      key = 'unassigned';
      kind = 'unassigned';
      title = 'بدون مدرسه / مدیر مشخص';
    }
    if (!groups.has(key)) groups.set(key, { key, kind, title, schoolId: owner.schoolId, schoolIds: owner.candidateSchoolIds, managerName: owner.managerName, rows: [], total: 0 });
    const g = groups.get(key)!;
    g.rows.push(row);
    g.total += amount;

    const terminal = normalizeTerminal(row.terminal_number);
    if (terminal && !owner.schoolId) {
      const target = ctx.registry.isRegistered(terminal) ? shared : unknown;
      const cur = target.get(terminal) || { terminal, count: 0, total: 0, schoolIds: ctx.registry.schoolsOf(terminal) };
      cur.count++;
      cur.total += amount;
      target.set(terminal, cur);
    }
  });

  const order = { petty: 0, school: 1, shared: 2, unassigned: 3 } as const;
  return {
    groups: Array.from(groups.values()).sort((a, b) => order[a.kind] - order[b.kind] || b.rows.length - a.rows.length),
    unregisteredCount,
    unregisteredTotal,
    unknownTerminals: Array.from(unknown.values()).sort((a, b) => b.count - a.count),
    foreignRows,
    sharedTerminals: Array.from(shared.values()),
    feeRows,
  };
}

export interface ReconciledBankLookup {
  bankById: Map<number, BankTransaction>;
  reconciledBankByTxId: Map<number, BankTransaction>;
}

export function buildReconciledBankLookup(bankTransactions: readonly BankTransaction[]): ReconciledBankLookup {
  const bankById = new Map<number, BankTransaction>();
  const reconciledBankByTxId = new Map<number, BankTransaction>();
  for (const b of bankTransactions) {
    const id = Number(b.id || 0);
    if (id > 0) bankById.set(id, b);
    if (b.reconciled) {
      const mtx = Number(b.matched_transaction_id || 0);
      if (mtx !== 0 && !reconciledBankByTxId.has(mtx)) reconciledBankByTxId.set(mtx, b);
    }
  }
  return { bankById, reconciledBankByTxId };
}

export function resolveLinkedReconciledBankForTx(
  t: Pick<Transaction, 'id' | 'reconciled' | 'bank_transaction_id'>,
  lookup: ReconciledBankLookup
): BankTransaction | undefined {
  const direct = lookup.reconciledBankByTxId.get(Number(t.id));
  if (direct) return direct;
  const bid = Number(t.bank_transaction_id || 0);
  if (bid > 0) {
    const b = lookup.bankById.get(bid);
    if (
      b &&
      b.reconciled &&
      (!b.matched_transaction_id || Number(b.matched_transaction_id) === Number(t.id))
    ) {
      return b;
    }
  }
  return undefined;
}

export function getTransactionReconcileLock(
  t: Pick<Transaction, 'id' | 'reconciled' | 'bank_transaction_id'>,
  lookup: ReconciledBankLookup
): { effectivelyReconciled: boolean; matchedBank?: BankTransaction; linkedBankId: number } {
  const matchedBank = resolveLinkedReconciledBankForTx(t, lookup);
  const effectivelyReconciled = Boolean(t.reconciled || matchedBank);
  const linkedBankId = Number(
    matchedBank?.id || (effectivelyReconciled ? t.bank_transaction_id : 0) || 0
  );
  return { effectivelyReconciled, matchedBank, linkedBankId };
}


/* ------------------------------------------------------------------ bank line identity */

/** Amount as a number: accepts 2800, "2,800", "2٬800", "۲,۸۰۰", "2 800". 0 when unusable. */
export const parseBankAmount = (v: unknown): number => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  const s = toLatinDigits(v).replace(/[,٬،\s ]/g, '').replace(/٫/g, '.');
  if (!/^-?\d+(\.\d+)?$/.test(s)) return 0;
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
};

const identityAccount = (v: unknown): string => {
  const s = toLatinDigits(v).trim();
  if (/^[\d\s-]+$/.test(s)) return s.replace(/\D/g, '').replace(/^0+(?=.)/, '');
  return s.replace(/\s+/g, ' ').toLowerCase();
};

/** A code that can tell two lines apart: not empty and not only zeros (card-to-card deposits carry "0" in the POS-code column). */
const usableCode = (v: unknown): string => {
  const c = codeOf(v).toUpperCase();
  return c && !/^0+$/.test(c) ? c : '';
};

const identityDate = (v: unknown): string => toLatinDigits(v).trim().slice(0, 10).replace(/\//g, '-');

const identityTime = (v: unknown): string => {
  const m = toLatinDigits(v).match(/(\d{1,2}):(\d{2})/);
  return m ? `${`0${m[1]}`.slice(-2)}:${m[2]}` : '';
};

/**
 * Identity of ONE REAL bank statement line: account | date | amount | code, where
 * code = pos_reference_code, else reference_number, else tracking_code. school_id and the row id are not part
 * of it (re-imports get new ids; the same fee can sit under two schools). Mirrors bankLineIdentity_ in the
 * Apps Script. `strong` is false when the line has no usable code at all; such a line can only be matched by
 * description + time and must not be treated as a duplicate on identity alone.
 */
export function bankLineIdentity(
  row: Pick<BankTransaction, 'bank_account' | 'date' | 'amount' | 'tracking_code'> &
    Partial<Pick<BankTransaction, 'reference_number' | 'pos_reference_code' | 'description' | 'transaction_time' | 'card_number'>>,
): { key: string; strong: boolean } {
  const acct = identityAccount(row.bank_account || row.card_number || '');
  const date = identityDate(row.date);
  const amount = parseBankAmount(row.amount);
  const code = usableCode(row.pos_reference_code) || usableCode(row.reference_number) || usableCode(row.tracking_code);
  if (code) return { key: ['S', acct, date, amount, code].join('|'), strong: true };
  return { key: ['W', acct, date, amount, normalizeBankText(row.description), identityTime(row.transaction_time)].join('|'), strong: false };
}

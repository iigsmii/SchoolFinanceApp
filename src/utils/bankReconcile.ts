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

/**
 * Strict bank matching (owner's rule, Dec 2026):
 *   - the date must be EXACTLY the same day,
 *   - the amount must be EXACTLY the same,
 *   - the tracking code must be the same, or differ by at most two characters;
 *     a 3–4 digit code (card-reader / branch receipts) must be exactly the same, with no typo allowance.
 * Anything else (no code, other date, other amount, a code that differs by more) is left for a manual match.
 * A pair is only accepted when it is unique on both sides: one bank row with exactly one candidate transaction and
 * that transaction with exactly one candidate bank row. School, terminal and card are not conditions.
 */
export const STRICT_CODE_MIN_LEN = 5;
export const STRICT_CODE_MAX_EDITS = 2;
export const SHORT_CODE_MIN_LEN = 3;

export function autoMatchBankRows(
  bankRows: BankTransaction[],
  transactions: Transaction[],
  cheques: Cheque[],
  _ctx?: unknown,
): AutoMatch[] {
  const reconciledTxIds = new Set<number>(transactions.filter((t) => t.reconciled).map((t) => Number(t.id)));
  const eligible = transactions.filter((t) =>
    !t.reconciled &&
    !reconciledTxIds.has(Number(t.id)) &&
    Number(t.amount) > 0 &&
    isBankEligibleTransaction(t, cheques));
  const open = bankRows.filter((b) =>
    !b.reconciled &&
    !isShaparakAggregateRow(b) &&
    (!Number(b.matched_transaction_id || 0) || !reconciledTxIds.has(Number(b.matched_transaction_id))) &&
    Number(b.amount) > 0);

  const compatible = (b: BankTransaction, t: Transaction) => {
    if (!b.direction || b.direction === 'unknown') return true;
    return b.direction === 'withdrawal' ? isOutgoingKind(t.kind) : !isOutgoingKind(t.kind);
  };
  const trackingClose = (b: BankTransaction, t: Transaction) => {
    // Only when the whole entered code is short, never a 4-digit fragment of a longer text.
    const short = codeOf(t.tracking_code);
    if (short.length >= SHORT_CODE_MIN_LEN && short.length < STRICT_CODE_MIN_LEN && /^\d+$/.test(short)) {
      return bankRowCodes(b).includes(short);
    }
    const bankCodes = bankRowCodes(b).filter((c) => c.length >= STRICT_CODE_MIN_LEN);
    const txCodes = extractBankCodes(t.tracking_code).filter((c) => c.length >= STRICT_CODE_MIN_LEN);
    return bankCodes.some((x) => txCodes.some((y) =>
      x === y || codeEditDistance(x, y, STRICT_CODE_MAX_EDITS) <= STRICT_CODE_MAX_EDITS));
  };

  // Candidate lists in both directions.
  const candidatesOfBank = new Map<number, Transaction[]>();
  const candidatesOfTx = new Map<number, number>();
  open.forEach((b) => {
    const hits = eligible.filter((t) =>
      Number(t.amount) === Number(b.amount) &&
      safeDayDiff(b.date, t.date) === 0 &&
      compatible(b, t) &&
      trackingClose(b, t));
    if (!hits.length) return;
    candidatesOfBank.set(Number(b.id), hits);
    hits.forEach((t) => candidatesOfTx.set(Number(t.id), (candidatesOfTx.get(Number(t.id)) || 0) + 1));
  });

  const out: AutoMatch[] = [];
  candidatesOfBank.forEach((hits, bankId) => {
    if (hits.length !== 1) return;
    const t = hits[0];
    if (candidatesOfTx.get(Number(t.id)) !== 1) return;
    out.push({ bankId, txId: Number(t.id), tier: 'reference', schoolId: Number(t.school_id) || 0 });
  });
  return out;
}

/**
 * Applies the strict matches to copies of the rows (pure; used by the app's automatic reconcile pass).
 * Rows excluded by the caller are never touched.
 */
export function applyStrictAutoMatch(
  bankRows: BankTransaction[],
  transactions: Transaction[],
  cheques: Cheque[],
  isBankExcluded: (id: number) => boolean,
  isTxExcluded: (id: number) => boolean,
): { matchedCount: number; stateChanged: boolean; updatedBank: BankTransaction[]; updatedTxs: Transaction[] } {
  const matches = autoMatchBankRows(
    bankRows.filter((b) => !isBankExcluded(Number(b.id))),
    transactions.filter((t) => !isTxExcluded(Number(t.id))),
    cheques,
  );
  if (!matches.length) return { matchedCount: 0, stateChanged: false, updatedBank: bankRows, updatedTxs: transactions };
  const bankCopy = new Map<number, BankTransaction>(bankRows.map((b) => [Number(b.id), { ...b }]));
  const txCopy = new Map<number, Transaction>(transactions.map((t) => [Number(t.id), { ...t }]));
  matches.forEach((m) => {
    const bt = bankCopy.get(m.bankId);
    const tx = txCopy.get(m.txId);
    if (!bt || !tx) return;
    bt.reconciled = true;
    bt.matched_transaction_id = tx.id;
    if (!bt.school_id && tx.school_id) bt.school_id = tx.school_id;
    tx.reconciled = true;
    tx.bank_transaction_id = bt.id;
  });
  return {
    matchedCount: matches.length,
    stateChanged: true,
    updatedBank: bankRows.map((b) => bankCopy.get(Number(b.id)) || b),
    updatedTxs: transactions.map((t) => txCopy.get(Number(t.id)) || t),
  };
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

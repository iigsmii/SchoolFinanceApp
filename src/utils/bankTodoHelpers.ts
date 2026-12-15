import type { BankAccount, BankTransaction, School, Transaction, User } from '../types';
import {
  bankLineIdentity,
  buildTerminalRegistry,
  isBankFeeRow,
  isShaparakAggregateRow,
  normalizeCard,
  normalizeTerminal,
  ownerOfRow,
  uniqueBankAccountForRow,
  type PettyCardRule,
  type PosAccountRule,
  type PosTerminalRule,
} from './bankReconcile';

export interface TodoRow {
  id: number;
  date: string;
  amount: number;
  description?: string;
  direction?: string;
  bank_account?: string;
  terminal?: string;
  source_card?: string;
  school_id?: string | number;
  school_ids?: Array<string | number>;
  kind?: 'school' | 'petty' | 'shared' | 'unassigned';
  manager_ids?: string[];
  card?: string;
  card_owner_name?: string;
  tracking_code?: string;
  reference_number?: string;
  pos_reference_code?: string;
  transaction_time?: string;
  balance?: number;
  settlement_date?: string;
  account_suffix?: string;
  destination_card?: string;
  assigned_student_id?: number;
  assigned_student_name?: string;
  assigned_purpose?: string;
  is_shaparak_aggregate?: boolean;
  from_local_fallback?: boolean;
}

export interface ManagerFilterOption {
  /** Either String(user.id) for real accounts, or 'cardowner:<norm>' for card-only holders. */
  key: string;
  userId?: string;
  name: string;
  role?: 'manager' | 'senior' | 'admin' | 'card_holder';
  schoolNames?: string;
  cards: string[];
  normalizedNames: string[];
}

export const DEFAULT_KNOWN_PETTY_CARDS: PettyCardRule[] = [
  { card: '6037691263357071', managerName: 'علی هاشمیان', accountSuffix: '002', active: true },
  { card: '6037691263260770', managerName: 'محمدرضا آقاسی', accountSuffix: '002', active: true },
  { card: '6037691263260788', managerName: 'محمد عربی', accountSuffix: '002', active: true },
  { card: '6037691263260796', managerName: 'آرزو میرزایی', accountSuffix: '002', active: true },
  { card: '6037691263260804', managerName: 'فریبا سبزواری', accountSuffix: '002', active: true },
  { card: '6037691990633877', managerName: 'نامشخص - کارت متصل به حساب ۰۰۲', accountSuffix: '002', active: true },
  { card: '6037691261822589', managerName: 'مجید آقابزرگی', accountSuffix: '001', active: true },
  { card: '6037691263357089', managerName: 'سید محمدرضا گلزاری', accountSuffix: '001', active: true },
  { card: '6037691263357097', managerName: 'مجید آقابزرگی', accountSuffix: '001', active: true },
  { card: '6037697090013308', managerName: 'نامشخص - کارت متصل به حساب ۰۰۱', accountSuffix: '001', active: true },
];

export const normalizePersonName = (val: unknown): string =>
  String(val ?? '')
    .replace(/[يى]/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[()（）]/g, '')
    .replace(/[\s\u200c\u200f\-_.،,:;]+/g, '')
    .trim()
    .toLowerCase();

const isPlaceholderOwner = (name: unknown): boolean => {
  const clean = String(name ?? '').trim();
  return !clean || clean.startsWith('نامشخص');
};

const firstNonEmpty = <T>(...vals: T[]): T | undefined => {
  for (const v of vals) {
    if (v !== undefined && v !== null && v !== '') return v;
  }
  return undefined;
};

const isStaleAutoAnnotation = (purpose: unknown): boolean => {
  const clean = String(purpose ?? '').trim();
  return clean === 'تطبیق خودکار' || clean.startsWith('شهریه دانش‌آموز:');
};

/**
 * Merges a `bank_todo` row from GAS with the corresponding local `BankTransaction`.
 * Crucial: never lets `bank.school_id === 0` or empty local fields clobber resolved values from `row`.
 * Also suppresses stale auto-annotation student assignments when the bank row is still unmatched.
 */
export function mergeTodoWithBank(row: TodoRow, bank?: Partial<BankTransaction> | null): TodoRow {
  const rowSchoolNum = Number(row.school_id || 0);
  const bankSchoolNum = Number(bank?.school_id || 0);
  const resolvedSchoolId = rowSchoolNum > 0 ? row.school_id : bankSchoolNum > 0 ? bankSchoolNum : '';
  const rowSchoolIds = Array.isArray(row.school_ids) && row.school_ids.length > 0 ? row.school_ids : undefined;
  const rowPurpose = firstNonEmpty(row.assigned_purpose, bank?.assigned_purpose);
  const bankIsMatched = Boolean(bank?.reconciled || (bank?.matched_transaction_id && Number(bank.matched_transaction_id) > 0));
  const suppressStaleStudent = !bankIsMatched && isStaleAutoAnnotation(rowPurpose);

  return {
    ...row,
    id: Number(row.id || bank?.id || 0),
    date: String(firstNonEmpty(row.date, bank?.date) || ''),
    amount: Number(row.amount ?? bank?.amount ?? 0),
    description: firstNonEmpty(row.description, bank?.description),
    direction: firstNonEmpty(row.direction, bank?.direction) || 'unknown',
    bank_account: firstNonEmpty(row.bank_account, bank?.bank_account),
    terminal: firstNonEmpty(row.terminal, bank?.terminal_number),
    source_card: firstNonEmpty(row.source_card, bank?.source_card_number, bank?.card_number),
    destination_card: firstNonEmpty(row.destination_card, bank?.destination_card_number),
    tracking_code: firstNonEmpty(row.tracking_code, bank?.tracking_code),
    reference_number: firstNonEmpty(row.reference_number, bank?.reference_number),
    pos_reference_code: firstNonEmpty(row.pos_reference_code, bank?.pos_reference_code),
    transaction_time: firstNonEmpty(row.transaction_time, bank?.transaction_time),
    balance: row.balance !== undefined && row.balance !== null ? row.balance : bank?.balance,
    settlement_date: firstNonEmpty(row.settlement_date, bank?.settlement_date),
    account_suffix: firstNonEmpty(row.account_suffix, bank?.account_suffix),
    assigned_student_id: suppressStaleStudent ? undefined : firstNonEmpty(row.assigned_student_id, bank?.assigned_student_id),
    assigned_student_name: suppressStaleStudent ? undefined : firstNonEmpty(row.assigned_student_name, bank?.assigned_student_name),
    assigned_purpose: suppressStaleStudent ? undefined : rowPurpose,
    school_id: resolvedSchoolId,
    school_ids: rowSchoolIds,
    card: firstNonEmpty(row.card, normalizeCard(row.source_card || bank?.source_card_number || '')),
    is_shaparak_aggregate:
      row.is_shaparak_aggregate ??
      isShaparakAggregateRow({
        description: firstNonEmpty(row.description, bank?.description),
        direction: (firstNonEmpty(row.direction, bank?.direction) || 'unknown') as BankTransaction['direction'],
      }),
  };
}

/**
 * Filters out any todo rows that have already been reconciled, matched to a non-rejected ledger transaction,
 * share a strong line identity with an already-reconciled twin bank row, or represent settled Shaparak aggregates.
 */
export function filterActionableTodoRows(params: {
  rows: TodoRow[];
  bankTransactions: BankTransaction[];
  transactions: Transaction[];
  settledBankIds?: Set<number>;
}): TodoRow[] {
  const { rows, bankTransactions, transactions, settledBankIds } = params;
  const bankById = new Map<number, BankTransaction>();
  const matchedStrongKeys = new Set<string>();
  const linkedBankIds = new Set<number>();

  for (const t of transactions) {
    if (t.review_status === 'rejected') continue;
    const bid = Number(t.bank_transaction_id || 0);
    if (bid > 0) linkedBankIds.add(bid);
  }

  for (const b of bankTransactions) {
    const bid = Number(b.id || 0);
    if (bid > 0) bankById.set(bid, b);
    const isMatched =
      Boolean(b.reconciled) ||
      Boolean(b.matched_transaction_id && Number(b.matched_transaction_id) !== 0) ||
      linkedBankIds.has(bid);
    if (isMatched) {
      const ident = bankLineIdentity(b);
      if (ident.strong) matchedStrongKeys.add(ident.key);
    }
  }

  return rows.filter((row) => {
    const id = Number(row.id || 0);
    if (!id) return false;
    if (settledBankIds?.has(id) || linkedBankIds.has(id)) return false;
    const bank = bankById.get(id);
    if (bank) {
      if (bank.reconciled || (bank.matched_transaction_id && Number(bank.matched_transaction_id) !== 0)) {
        return false;
      }
      const ident = bankLineIdentity(bank);
      if (ident.strong && matchedStrongKeys.has(ident.key)) return false;
    } else if (row.bank_account && row.date && row.amount) {
      const ident = bankLineIdentity({
        bank_account: row.bank_account,
        date: row.date,
        amount: row.amount,
        tracking_code: row.tracking_code || '',
        reference_number: row.reference_number,
        pos_reference_code: row.pos_reference_code,
        description: row.description,
        transaction_time: row.transaction_time,
        card_number: row.card || row.source_card,
      });
      if (ident.strong && matchedStrongKeys.has(ident.key)) return false;
    }
    return true;
  });
}

/**
 * Builds the full filterable list of managers & card holders, ensuring:
 * 1. Both `manager` AND `senior`/`admin` users are included (e.g. Golzari / Hashemian),
 * 2. Active petty-cash card owners from `bank_rules_get` (e.g. علی هاشمیان, سید محمدرضا گلزاری, مجید آقابزرگی, etc.) are included even if not role='manager' or missing from Managers sheet,
 * 3. Any manager IDs / card owner names appearing in live `rows` are represented.
 */
export function buildManagerFilterOptions(params: {
  users: User[];
  pettyCards: PettyCardRule[];
  rows?: TodoRow[];
  schools?: School[];
}): ManagerFilterOption[] {
  const { users, pettyCards, rows = [], schools = [] } = params;
  const schoolNameById = new Map<number, string>(schools.map((s) => [Number(s.id), s.name]));
  const options: ManagerFilterOption[] = [];
  const byUserId = new Map<string, ManagerFilterOption>();
  const byNormName = new Map<string, ManagerFilterOption>();

  const registerOptionNames = (opt: ManagerFilterOption, rawName: string) => {
    const n = normalizePersonName(rawName);
    if (n && !opt.normalizedNames.includes(n)) opt.normalizedNames.push(n);
    if (n && !byNormName.has(n)) byNormName.set(n, opt);
  };

  for (const u of users) {
    if (!u || u.active === false) continue;
    const idStr = String(u.id);
    const schoolIds = Array.isArray(u.school_ids) && u.school_ids.length
      ? u.school_ids
      : String(u.school_id || '')
          .split(/[;,،；]/)
          .map((x) => Number(x.trim()))
          .filter((x) => Number.isFinite(x) && x > 0);
    const schoolLabel =
      u.role === 'senior' || u.role === 'admin'
        ? 'مدیر ارشد'
        : schoolIds.map((id) => schoolNameById.get(id)).filter(Boolean).join('، ') || u.school_name || '';

    const cards: string[] = [];
    if (u.petty_cash_card) {
      const c = normalizeCard(u.petty_cash_card);
      if (c) cards.push(c);
    }
    const opt: ManagerFilterOption = {
      key: idStr,
      userId: idStr,
      name: String(u.name || u.username || `کاربر ${idStr}`).trim(),
      role: u.role,
      schoolNames: schoolLabel,
      cards,
      normalizedNames: [],
    };
    registerOptionNames(opt, opt.name);
    registerOptionNames(opt, u.username || '');
    options.push(opt);
    byUserId.set(idStr, opt);
  }

  const findMatchingOption = (card: Pick<PettyCardRule, 'managerId' | 'managerName'>): ManagerFilterOption | undefined => {
    if (card.managerId !== undefined && card.managerId !== null && String(card.managerId) !== '') {
      const hit = byUserId.get(String(card.managerId));
      if (hit) return hit;
    }
    const own = normalizePersonName(card.managerName);
    if (!own) return undefined;
    const exact = byNormName.get(own);
    if (exact) return exact;
    const partial = options.filter((o) =>
      o.normalizedNames.some((n) => n.length >= 4 && own.length >= 4 && (own.includes(n) || n.includes(own)))
    );
    return partial.length === 1 ? partial[0] : undefined;
  };

  for (const card of pettyCards) {
    if (!card || card.active === false) continue;
    const cardNum = normalizeCard(card.card);
    const ownerName = String(card.managerName || '').trim();
    const matched = findMatchingOption(card);
    if (matched) {
      if (cardNum && !matched.cards.includes(cardNum)) matched.cards.push(cardNum);
      if (!isPlaceholderOwner(ownerName)) registerOptionNames(matched, ownerName);
      continue;
    }
    if (isPlaceholderOwner(ownerName)) continue;
    const norm = normalizePersonName(ownerName);
    const syntheticKey = `cardowner:${norm}`;
    const existing = byNormName.get(norm);
    if (existing) {
      if (cardNum && !existing.cards.includes(cardNum)) existing.cards.push(cardNum);
      continue;
    }
    const holderOpt: ManagerFilterOption = {
      key: syntheticKey,
      name: ownerName,
      role: 'card_holder',
      schoolNames: 'دارنده کارت تن‌خواه',
      cards: cardNum ? [cardNum] : [],
      normalizedNames: [norm],
    };
    options.push(holderOpt);
    byNormName.set(norm, holderOpt);
  }

  for (const r of rows) {
    if (!isPlaceholderOwner(r.card_owner_name)) {
      const own = String(r.card_owner_name).trim();
      const norm = normalizePersonName(own);
      if (norm && !byNormName.has(norm)) {
        const extraOpt: ManagerFilterOption = {
          key: `cardowner:${norm}`,
          name: own,
          role: 'card_holder',
          schoolNames: 'دارنده کارت تن‌خواه',
          cards: r.card ? [normalizeCard(r.card)] : [],
          normalizedNames: [norm],
        };
        options.push(extraOpt);
        byNormName.set(norm, extraOpt);
      }
    }
    for (const mid of r.manager_ids || []) {
      const idStr = String(mid);
      if (idStr && !byUserId.has(idStr)) {
        const placeholderOpt: ManagerFilterOption = {
          key: idStr,
          userId: idStr,
          name: `مدیر #${idStr}`,
          role: 'manager',
          cards: [],
          normalizedNames: [],
        };
        options.push(placeholderOpt);
        byUserId.set(idStr, placeholderOpt);
      }
    }
  }

  const roleWeight = (role?: ManagerFilterOption['role']) =>
    role === 'manager' ? 0 : role === 'card_holder' ? 1 : 2;
  return options.sort((a, b) => roleWeight(a.role) - roleWeight(b.role) || a.name.localeCompare(b.name, 'fa'));
}

export function resolveCardOwnerName(
  cardNum: unknown,
  pettyCards: PettyCardRule[]
): string {
  const normalized = normalizeCard(cardNum);
  if (!normalized) return '';
  const hit = pettyCards.find((c) => c && c.active !== false && normalizeCard(c.card) === normalized);
  return hit && !isPlaceholderOwner(hit.managerName) ? String(hit.managerName).trim() : '';
}

export function rowMatchesManagerOption(
  row: TodoRow,
  selectedKey: string,
  options: ManagerFilterOption[],
  pettyCards: PettyCardRule[]
): boolean {
  if (selectedKey === 'all') return true;
  if (selectedKey === 'unassigned') {
    const names = resolveRowManagerNames(row, options, pettyCards);
    return names.length === 0;
  }
  const target = options.find((o) => o.key === selectedKey);
  if (!target) return (row.manager_ids || []).map(String).includes(selectedKey);

  if (target.userId && (row.manager_ids || []).map(String).includes(target.userId)) return true;

  const rowCard = normalizeCard(row.card || row.source_card || '');
  if (rowCard && target.cards.includes(rowCard)) return true;

  const ownerFromCard = rowCard ? resolveCardOwnerName(rowCard, pettyCards) : '';
  const ownerNorm = normalizePersonName(row.card_owner_name || ownerFromCard);
  if (ownerNorm && target.normalizedNames.some((n) => n === ownerNorm || (n.length >= 4 && ownerNorm.length >= 4 && (n.includes(ownerNorm) || ownerNorm.includes(n))))) {
    return true;
  }
  return false;
}

export function resolveRowManagerNames(
  row: TodoRow,
  options: ManagerFilterOption[],
  pettyCards: PettyCardRule[]
): string[] {
  const names: string[] = [];
  const pushUnique = (name: string) => {
    const clean = name.trim();
    if (clean && !names.includes(clean)) names.push(clean);
  };

  for (const id of row.manager_ids || []) {
    const hit = options.find((o) => o.userId === String(id));
    if (hit) pushUnique(hit.name);
  }
  if (!isPlaceholderOwner(row.card_owner_name)) {
    pushUnique(String(row.card_owner_name));
  }
  const rowCard = normalizeCard(row.card || row.source_card || '');
  if (rowCard) {
    const fromCard = resolveCardOwnerName(rowCard, pettyCards);
    if (fromCard) pushUnique(fromCard);
  }
  return names;
}

/**
 * Local offline/fallback computation mirroring GAS `bankActionableRows_()`.
 * Ensures the pending list never renders blank when `bank_todo` is loading, offline, or unauthenticated.
 */
export function synthesizeLocalTodoRows(params: {
  bankTransactions: BankTransaction[];
  bankAccounts: BankAccount[];
  schools: School[];
  users: User[];
  pettyCards: PettyCardRule[];
  posTerminals: PosTerminalRule[];
  posAccounts: PosAccountRule[];
  excludedAccountSuffixes?: string[];
  currentUser?: User | null;
  allowedSchoolIds?: number[];
}): TodoRow[] {
  const {
    bankTransactions,
    bankAccounts,
    schools,
    users,
    pettyCards,
    posTerminals,
    posAccounts,
    excludedAccountSuffixes = ['009'],
    currentUser,
    allowedSchoolIds = [],
  } = params;

  const isSenior = currentUser?.role === 'senior' || currentUser?.role === 'admin';
  const registry = buildTerminalRegistry(posTerminals, schools, posAccounts);
  const managerOptions = buildManagerFilterOptions({ users, pettyCards, schools });
  const schoolManagers = users.filter((u) => u && u.role === 'manager' && u.active !== false);

  const userSchools = (u: User): number[] => {
    if (Array.isArray(u.school_ids) && u.school_ids.length) return u.school_ids.map(Number).filter(Boolean);
    return String(u.school_id || '')
      .split(/[;,،；]/)
      .map((x) => Number(x.trim()))
      .filter((n) => Number.isFinite(n) && n > 0);
  };

  const out: TodoRow[] = [];
  for (const b of bankTransactions) {
    if (b.reconciled || (b.matched_transaction_id && Number(b.matched_transaction_id) > 0)) continue;
    const suffix = String(b.account_suffix || '').replace(/\D/g, '');
    if (suffix && excludedAccountSuffixes.includes(suffix)) continue;
    if (isBankFeeRow(b)) continue;

    const account = uniqueBankAccountForRow(b, bankAccounts) || null;
    const owner = ownerOfRow(b, registry, pettyCards, account);
    if (owner.foreignAccount) continue;

    const term = normalizeTerminal(b.terminal_number);
    let kind: TodoRow['kind'] = 'unassigned';
    let schoolId: string | number = '';
    let schoolIds: number[] = [];
    let managerIds: string[] = [];
    let card = '';
    let cardOwnerName = '';

    if (b.direction === 'withdrawal' && (owner.cardNumber || owner.managerName)) {
      kind = 'petty';
      card = owner.cardNumber || normalizeCard(b.source_card_number || b.card_number);
      cardOwnerName = owner.managerName;
      if (owner.managerId) managerIds.push(String(owner.managerId));
      const matchedOpt = managerOptions.find(
        (o) =>
          (card && o.cards.includes(card)) ||
          (owner.managerName && o.normalizedNames.includes(normalizePersonName(owner.managerName)))
      );
      if (matchedOpt?.userId && !managerIds.includes(matchedOpt.userId)) {
        managerIds.push(matchedOpt.userId);
      }
      if (owner.schoolId > 0) schoolId = owner.schoolId;
    } else if (term) {
      if (owner.schoolId > 0) {
        kind = 'school';
        schoolId = owner.schoolId;
        managerIds = schoolManagers.filter((u) => userSchools(u).includes(owner.schoolId)).map((u) => String(u.id));
      } else if (owner.candidateSchoolIds.length > 1) {
        kind = 'shared';
        schoolIds = owner.candidateSchoolIds;
        managerIds = schoolManagers
          .filter((u) => userSchools(u).some((id) => owner.candidateSchoolIds.includes(id)))
          .map((u) => String(u.id));
      }
    } else if (Number(b.school_id) > 0 && b.assigned_student_id && !isStaleAutoAnnotation(b.assigned_purpose)) {
      kind = 'school';
      schoolId = Number(b.school_id);
      managerIds = schoolManagers.filter((u) => userSchools(u).includes(Number(b.school_id))).map((u) => String(u.id));
    }

    const cleanPurpose = isStaleAutoAnnotation(b.assigned_purpose) ? undefined : b.assigned_purpose;
    const row: TodoRow = {
      id: Number(b.id),
      date: String(b.date || ''),
      amount: Number(b.amount || 0),
      description: b.description,
      direction: b.direction || 'unknown',
      bank_account: b.bank_account,
      terminal: b.terminal_number,
      source_card: b.source_card_number || b.card_number,
      destination_card: b.destination_card_number,
      tracking_code: b.tracking_code,
      reference_number: b.reference_number,
      pos_reference_code: b.pos_reference_code,
      transaction_time: b.transaction_time,
      balance: b.balance,
      settlement_date: b.settlement_date,
      account_suffix: b.account_suffix,
      assigned_student_id: cleanPurpose === undefined && isStaleAutoAnnotation(b.assigned_purpose) ? undefined : b.assigned_student_id,
      assigned_student_name: cleanPurpose === undefined && isStaleAutoAnnotation(b.assigned_purpose) ? undefined : b.assigned_student_name,
      assigned_purpose: cleanPurpose,
      school_id: schoolId,
      school_ids: schoolIds,
      kind,
      manager_ids: managerIds,
      card,
      card_owner_name: cardOwnerName,
      is_shaparak_aggregate: isShaparakAggregateRow(b),
      from_local_fallback: true,
    };

    if (!isSenior && currentUser) {
      const rowSchools = row.school_ids?.length ? row.school_ids.map(Number) : [Number(row.school_id || 0)];
      const curOptKey = String(currentUser.id);
      const isMine =
        rowSchools.some((id) => allowedSchoolIds.includes(id)) ||
        rowMatchesManagerOption(row, curOptKey, managerOptions, pettyCards);
      if (!isMine) continue;
    }

    out.push(row);
  }
  return out;
}

import {
  Student,
  School,
  Transaction,
  Cheque,
  ExpenseCategory,
  User,
  BankTransaction,
  StaffMember,
  StaffWorkLog,
  PayrollPayment,
  BankAccount,
  SeniorMessage,
  ClaimSettlement,
  SmsLog,
  AnnouncementSmsLog,
} from '../types';
import { buildParsianCode } from '../utils/parsian';
import { isBankFeeText } from '../utils/bankReconcile';
import { resolveReviewStatus } from '../utils/reviewStatus';
import { jalaliFromGregorian, todayGregorian } from '../utils/jalali';
import { parseSchoolIdList } from '../utils/staffHelpers';
import { parseTuitionAmount } from '../utils/debt';
import * as XLSX from 'xlsx';

// Permanent configuration as requested by user
export const DEFAULT_SPREADSHEET_ID = '1bFTL1edC-btgjp2KvvkwIM5WaJnycVFylTmFQQFRixk';
export const DEFAULT_WEBAPP_URL = 'https://script.google.com/macros/s/AKfycbznVf-LPQDWAbZyoenKD8B6UYLjmrjRIqWZPlVJnzwwF2yBpqbqR6HZeGsd-WcQWKJoWA/exec';
export const OWNER_EMAIL = 's.mehdi.golzari@gmail.com';

/** Parse numeric cells consistently, including Persian/Arabic digits and localized separators. */
export const parseSheetAmount = (value: unknown): number => {
  const parsed = parseTuitionAmount(value);
  if (parsed !== null) return parsed;
  if (value == null || String(value).trim() === '') return 0;
  console.warn('Invalid financial amount received from Sheets; using 0 until the source value is corrected.', value);
  return 0;
};

export interface SheetLoadResult {
  success: boolean;
  students: Student[];
  schools: School[];
  transactions: Transaction[];
  cheques: Cheque[];
  categories: ExpenseCategory[];
  managers: User[];
  bankTransactions: BankTransaction[];
  messages?: SeniorMessage[];
  staffWorkLogs?: StaffWorkLog[];
  payroll?: PayrollPayment[];
  bankAccounts?: BankAccount[];
  activityLogs?: any[];
  smsLogs?: SmsLog[];
  announcementSmsLogs?: AnnouncementSmsLog[];
  claimSettlements?: ClaimSettlement[];
  stats: {
    studentsCount: number;
    transactionsCount: number;
    chequesCount: number;
    expensesCount: number;
  };
  error?: string;
  /** Why the load failed: no internet, slow server, unreachable server, bad server reply or expired login. */
  errorKind?: NetErrorKind | 'auth';
  /** Tables the server did not deliver this time (the device keeps its own copy of those). */
  failedParts?: string[];
  /** Human-readable note about the tables that did not arrive. */
  partialError?: string;
}

export const extractSpreadsheetId = (input: string): string => {
  if (!input) return DEFAULT_SPREADSHEET_ID;
  const trimmed = input.trim();
  const match = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
  if (match && match[1]) {
    return match[1];
  }
  return trimmed;
};

export const dateFromExcelSerial = (serial: any): string => {
  if (!serial) return '';
  if (typeof serial === 'string' && (serial.includes('-') || serial.includes('/'))) return serial.trim();
  const num = Number(serial);
  if (isNaN(num) || num <= 0) return String(serial).trim();
  // Excel base date (1900-01-01) with leap year bug adjustment (25569 days to 1970-01-01)
  const utcDays = Math.floor(num - 25569);
  const utcValue = utcDays * 86400;
  const dateInfo = new Date(utcValue * 1000);
  if (isNaN(dateInfo.getTime())) return String(serial).trim();
  return dateInfo.toISOString().split('T')[0];
};

const cleanHeader = (h: any) =>
  String(h || '')
    .trim()
    .toLowerCase()
    .replace(/[\u200c\u200f\u202a-\u202e\s_-]/g, '');

/** Why a request to the server failed (used for precise user-facing messages). */
export type NetErrorKind = 'offline' | 'timeout' | 'network' | 'server';

export const NET_MESSAGES: Record<NetErrorKind, string> = {
  offline: 'اینترنت دستگاه قطع است. اتصال را بررسی کنید و دوباره تلاش کنید.',
  timeout: 'پاسخ سرور دیر رسید؛ اینترنت ضعیف است یا سرور شلوغ است. چند لحظه بعد دوباره تلاش کنید.',
  network: 'اتصال به سرور برقرار نشد. اینترنت را بررسی کنید و دوباره تلاش کنید.',
  server: 'پاسخ نامعتبر از سرور دریافت شد؛ چند لحظه بعد دوباره تلاش کنید.',
};

/** Maps a thrown fetch error to a kind + Persian message (never "wrong password"). */
export const classifyFetchError = (err: any): { kind: NetErrorKind; message: string } => {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return { kind: 'offline', message: NET_MESSAGES.offline };
  if (err?.name === 'AbortError' || err?.name === 'TimeoutError') return { kind: 'timeout', message: NET_MESSAGES.timeout };
  return { kind: 'network', message: NET_MESSAGES.network };
};

/**
 * fetch + JSON parse under ONE time limit (the limit also covers reading the body, so a
 * half-open connection can never hang forever). Throws on network error or timeout.
 */
const requestJson = async (
  url: string,
  init: RequestInit,
  timeoutMs: number,
  externalSignal?: AbortSignal
): Promise<{ ok: boolean; status: number; data: any; parseFailed: boolean }> => {
  const controller = new AbortController();
  const onExternalAbort = () => controller.abort(externalSignal?.reason);
  if (externalSignal) {
    if (externalSignal.aborted) controller.abort(externalSignal.reason);
    else externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }
  const timer = setTimeout(() => controller.abort(new DOMException('Request timeout', 'TimeoutError')), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    let data: any = null;
    let parseFailed = false;
    try {
      data = await res.json();
    } catch (e: any) {
      if (e?.name === 'AbortError' || e?.name === 'TimeoutError') throw e;
      parseFailed = true;
    }
    return { ok: res.ok, status: res.status, data, parseFailed };
  } finally {
    clearTimeout(timer);
    if (externalSignal) externalSignal.removeEventListener('abort', onExternalAbort);
  }
};

const READ_ONLY_ACTIONS = ['app_version', 'bank_rules_get', 'bank_todo', 'my_petty_cash_cards', 'claim_settlements', 'sync_stamp', 'treasury_movements_get', 'insurance_batches_get'];

/**
 * Sends a mutation to the Google Apps Script Web App
 */
export const postToAppsScript = async (
  payload: Record<string, any>,
  webAppUrl: string = DEFAULT_WEBAPP_URL
): Promise<{ success: boolean; network?: boolean; kind?: NetErrorKind; needs_review?: boolean; review_status?: string; error?: string; code?: string; parsed?: any; data?: any; items?: any[]; id?: number; ids?: any[]; attachment_url?: string; url?: string; count?: number; skipped?: number; message?: string; matched?: number; unmatched?: number; rules?: any; cards?: any[]; posTerminals?: any[]; posAccounts?: any[]; excludedAccountSuffixes?: string[]; configured?: boolean; messages?: number; rows?: number; no_manager?: number; unassigned?: number; cleared?: number; deleted?: number; dry_run?: boolean; by_terminal?: Record<string, number>; total?: number }> => {
  try {
    const url = webAppUrl.trim();
    if (!url) return { success: false, error: 'آدرس وب‌اپ تعریف نشده است.' };

    const action = String(payload.action || payload.endpoint || '').replace(/^\/+/, '').toLowerCase();
    const idempotentActions = ['tuition_add', 'tuition_bulk_debt', 'expense_add', 'finance_transaction', 'cheque_review', 'cheque_collection'];
    // Send a client-generated operation ID so the server can replay a stored result
    // when the same operation is retried with the same payload/request_id.
    const requestId = payload.request_id || (idempotentActions.includes(action)
      ? ((typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function')
          ? crypto.randomUUID()
          : `req-${Date.now()}-${Math.random().toString(36).slice(2)}`)
      : undefined);
    const bodyData = JSON.stringify({
      ...payload,
      ...(requestId ? { request_id: requestId } : {}),
      token: (typeof localStorage !== 'undefined' && localStorage.getItem('school_finance_auth_token')) || 'sync_direct',
      owner: OWNER_EMAIL,
    });

    // Writes may legitimately wait for the server's write lock (up to 30 s) and can carry
    // images, so they get a generous limit; it only exists so a dead connection cannot hang forever.
    const timeoutMs = action === 'bank_todo' ? 60000 : READ_ONLY_ACTIONS.includes(action) ? 30000 : 90000;

    // Retry once (same body/request_id) only after a FAST failure. After a timeout the first
    // request may still be running on the server; the outbox retries later with the same
    // request_id, and the server then replays the stored result instead of writing twice.
    let lastError: any = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const r = await requestJson(url, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: bodyData,
          mode: 'cors',
        }, timeoutMs);
        if (!r.ok) return { success: false, network: true, kind: 'server', error: `خطای سرور (${r.status})؛ چند لحظه بعد دوباره تلاش کنید.` };
        if (r.parseFailed) { lastError = new Error('invalid json'); continue; }
        return r.data;
      } catch (err: any) {
        lastError = err;
        if (err?.name === 'AbortError') break;
        if (attempt === 0) continue;
      }
    }
    console.warn('Apps Script mutation failed:', lastError);
    if (lastError?.message === 'invalid json') return { success: false, network: true, kind: 'server', error: NET_MESSAGES.server };
    const c = classifyFetchError(lastError);
    return { success: false, network: true, kind: c.kind, error: c.message };
  } catch (err: any) {
    console.warn('Apps Script mutation failed:', err);
    const c = classifyFetchError(err);
    return { success: false, network: true, kind: c.kind, error: c.message };
  }
};

export type LoginFailureKind = 'credentials' | 'locked' | NetErrorKind;

const sleepMs = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (signal?.aborted) { resolve(); return; }
    const t = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => { clearTimeout(t); resolve(); }, { once: true });
  });

/** Authenticate against the Apps Script Managers table. Password hashes never leave the server. */
export const apiLogin = async (
  username: string,
  password: string,
  options?: { signal?: AbortSignal; onAttempt?: (attempt: number, maxAttempts: number) => void }
): Promise<{ success: boolean; token?: string; user?: User; error?: string; kind?: LoginFailureKind; aborted?: boolean }> => {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { success: false, kind: 'offline', error: NET_MESSAGES.offline };
  }

  const timeouts = [15000, 20000, 25000];
  const payload = JSON.stringify({ action: 'login', username: username.trim(), password });
  let lastFailure: { success: false; kind: LoginFailureKind; error: string } = {
    success: false,
    kind: 'network',
    error: NET_MESSAGES.network,
  };

  for (let attempt = 0; attempt < timeouts.length; attempt++) {
    if (options?.signal?.aborted) {
      return { success: false, kind: 'offline', error: 'ورود آنلاین توسط کاربر متوقف شد.', aborted: true };
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return { success: false, kind: 'offline', error: NET_MESSAGES.offline };
    }

    options?.onAttempt?.(attempt + 1, timeouts.length);
    try {
      const r = await requestJson(
        DEFAULT_WEBAPP_URL,
        {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: payload,
          mode: 'cors',
        },
        timeouts[attempt],
        options?.signal
      );

      if (r.parseFailed || !r.data) {
        lastFailure = {
          success: false,
          kind: 'server',
          error: r.ok ? NET_MESSAGES.server : `خطای سرور (${r.status})؛ چند لحظه بعد دوباره تلاش کنید.`,
        };
      } else {
        const result = r.data;
        if (r.ok && result.success && result.token && result.user) {
          if (typeof localStorage !== 'undefined') localStorage.setItem('school_finance_auth_token', result.token);
          return { success: true, token: result.token, user: result.user };
        }

        // Definite server rejections must never be retried or overridden offline.
        const msg = String(result.error || '').trim();
        const detail = String(result.message || '').trim();
        if (/بیش از حد/.test(msg)) return { success: false, kind: 'locked', error: msg };
        if (/اشتباه|الزامی|غیرفعال/.test(msg)) return { success: false, kind: 'credentials', error: msg };

        const fullServerMsg =
          msg && detail && msg.toLowerCase() === 'server error'
            ? `${msg} (${detail})`
            : msg || detail;

        lastFailure = {
          success: false,
          kind: 'server',
          error: fullServerMsg ? `خطای سرور: ${fullServerMsg}` : NET_MESSAGES.server,
        };
      }
    } catch (err: any) {
      if (options?.signal?.aborted) {
        return { success: false, kind: 'offline', error: 'ورود آنلاین توسط کاربر متوقف شد.', aborted: true };
      }
      const c = classifyFetchError(err);
      lastFailure = { success: false, kind: c.kind, error: c.message };
      if (c.kind === 'offline') return lastFailure;
    }

    if (attempt < timeouts.length - 1) {
      await sleepMs(attempt === 0 ? 350 : 700, options?.signal);
    }
  }

  return lastFailure;
};

export const isDataUrl = (u?: string | null): boolean => !!u && u.startsWith('data:');

/** Fields the Apps Script `saveAttachmentIfAny_` expects, or {} when there is nothing new to upload. */
export function attachmentUploadFields(url: string | undefined | null, baseName: string): Record<string, string> {
  if (!url || !isDataUrl(url)) return {};
  const m = /^data:([^;,]+)(?:;[^,]*)?;base64,(.*)$/s.exec(url);
  if (!m) return {};
  const mime = m[1].toLowerCase();
  const ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : mime === 'application/pdf' ? 'pdf' : 'jpg';
  return { base64: m[2], mime_type: mime, file_name: `${baseName}.${ext}` };
}


export const buildStudentPayload = (student: Partial<Student> & { id: number }, action: 'add' | 'update' | 'delete' = 'add') => ({
  action: action === 'delete' ? 'student_delete' : action === 'update' ? 'student_update' : 'student_add',
  id: student.id,
  name: student.name,
  grade: student.grade,
  class_name: student.class_name ?? '',
  father_name: student.father_name ?? '',
  phone: student.phone,
  father_phone: student.father_phone,
  mother_phone: student.mother_phone,
  home_phone: student.home_phone ?? '',
  national_id: student.national_id,
  shenasname_serial: student.shenasname_serial ?? '',
  birth_date: student.birth_date ?? '',
  birth_place: student.birth_place ?? '',
  gender: student.gender ?? '',
  address: student.address ?? '',
  postal_code: student.postal_code ?? '',
  notes: student.notes ?? '',
  school_id: student.school_id,
  active: action === 'delete' ? false : student.active !== false,
});

export const buildTuitionPayload = (tx: Partial<Transaction> & { amount: number; student_id?: number }) => {
  const isDebt = tx.kind === 'شهریه_بدهی';
  const isDiscount = tx.kind === 'تخفیف_شهریه';
  const isApproved = tx.review_status === 'approved';
  return {
    action: 'tuition_add',
    date: tx.date || todayGregorian(),
    student_id: tx.student_id,
    school_id: tx.school_id,
    type: isDebt ? 'debt' : 'payment',
    kind: tx.kind,
    amount: tx.amount,
    description: tx.description,
    payment_method: isDebt ? '' : (isDiscount ? 'تخفیف / بورسیه' : tx.payment_method || 'کارت به کارت'),
    tracking_code: tx.tracking_code || '',
    discount_reason: tx.discount_reason || '',
    debt_item_type: tx.debt_item_type || '',
    installment_index: tx.installment_index,
    total_installments: tx.total_installments,
    pos_terminal_number: tx.pos_terminal_number || '',
    ...(tx.bank_transaction_id !== undefined ? { bank_transaction_id: tx.bank_transaction_id } : {}),
    review_status: tx.review_status || (isDebt ? 'approved' : 'pending'),
    approved: isApproved,
    ...attachmentUploadFields(tx.attachment_url, `tuition_${tx.id || Date.now()}`),
  };
};

export const buildExpensePayload = (exp: Partial<Transaction> & { amount: number; category_name?: string }) => ({
  action: 'expense_add',
  date: exp.date || todayGregorian(),
  school_id: exp.school_id || 1,
  tafsili_code: exp.tafsili_code || '',
  category: exp.expense_category_name || exp.category_name || 'هزینه‌های متفرقه',
  category_id: exp.expense_category_id !== undefined ? String(exp.expense_category_id) : '',
  amount: exp.amount,
  description: exp.description || exp.comment || '',
  payment_source: exp.payment_method || exp.payment_source || 'حساب مدرسه',
  petty_cash_card: exp.petty_cash_card || '',
  linked_account_name: exp.linked_account_name || '',
  bank_transaction_id: exp.bank_transaction_id,
  tracking_code: exp.tracking_code || '',
  review_status: exp.review_status || 'pending',
  approved: exp.review_status === 'approved',
  ...attachmentUploadFields(exp.attachment_url, `expense_${exp.id || Date.now()}`),
});

export const buildChequePayload = (c: Partial<Cheque> & { amount: number }) => ({
  action: 'cheque_add',
  student_id: c.student_id,
  school_id: c.school_id,
  amount: c.amount,
  sayad_id: c.sayad_id || '',
  cheque_number: c.cheque_number || '',
  cheque_type: c.cheque_type || 'sayad',
  cheque_purpose: c.cheque_purpose || '',
  bank_name: c.bank_name || '',
  issuer_name: c.issuer_name || '',
  issue_date: c.issue_date,
  date: c.issue_date,
  due_date: c.due_date,
  description: c.note || '',
  in_favor_school: !!c.in_favor_confirmed,
  ...attachmentUploadFields(c.attachment_url, `cheque_${c.id || Date.now()}`),
});

export const buildPettyIncomePayload = (tx: Partial<Transaction> & { amount: number }, person: string) => ({
  action: 'finance_transaction',
  kind: 'cash_receipt',
  amount: tx.amount,
  date: tx.date,
  school_id: tx.school_id,
  person,
  description: tx.description || tx.comment || 'واریزی به کارت تن‌خواه',
  tracking_code: tx.tracking_code || '',
  petty_cash_card: tx.petty_cash_card || '',
  linked_account_name: tx.linked_account_name || '',
  bank_transaction_id: tx.bank_transaction_id,
});

export const buildComplexContributionPayload = (
  tx: Partial<Transaction> & { amount: number },
  donorName?: string
) => ({
  action: 'finance_transaction',
  kind: 'complex_contribution',
  amount: tx.amount,
  date: tx.date || todayGregorian(),
  school_id: tx.school_id ?? 0,
  person: donorName?.trim() || 'کمک به مجموعه',
  description: tx.description || tx.comment || 'کمک به مجموعه',
  tracking_code: tx.tracking_code || '',
  payment_source: tx.payment_method || tx.payment_source || 'کارت به کارت',
  linked_account_name: tx.linked_account_name || '',
  ...(tx.bank_transaction_id !== undefined ? { bank_transaction_id: tx.bank_transaction_id } : {}),
  ...attachmentUploadFields(tx.attachment_url, `contribution_${tx.id || Date.now()}`),
});

export const buildBankAccountPayload = (a: Partial<BankAccount> & { id?: number }, action: 'add' | 'update' | 'delete') => ({
  action: action === 'add' ? 'bank_account_add' : action === 'delete' ? 'bank_account_delete' : 'bank_account_update',
  id: a.id, name: a.name, bank_name: a.bank_name, branch_name: a.branch_name, account_number: a.account_number,
  card_number: a.card_number, sheba_number: a.sheba_number,
  school_id: (a.school_ids && a.school_ids.length ? a.school_ids[0] : a.school_id),
  school_ids: Array.from(new Set((a.school_ids && a.school_ids.length ? a.school_ids : [a.school_id]).map(Number).filter((id) => Number.isFinite(id) && id > 0))).join(','),
  pos_terminal_number: a.pos_terminal_number,
  kol_code: a.kol_code, moeen_code: a.moeen_code, tafsili_code: a.tafsili_code, initial_balance: a.initial_balance,
  is_active: a.is_active, notes: a.notes,
});

export const buildWorkLogPayload = (w: StaffWorkLog) => ({
  action: 'staff_worklog_add', staff_id: w.staff_id, school_id: w.school_id, month_name: w.month_name, work_hours: w.work_hours,
  overtime_hours: w.overtime_hours, sessions_count: w.sessions_count || 0, absent_hours: w.absent_hours || 0,
  leave_paid_hours: w.leave_paid_hours || 0, leave_unpaid_hours: w.leave_unpaid_hours || 0,
  seniority_monthly_amount: w.seniority_monthly_amount || 0,
  recorded_by: w.recorded_by, date: w.date, notes: w.notes || '',
});

export const buildPayrollPayload = (p: PayrollPayment) => ({
  action: 'payroll_add', staff_id: p.staff_id, month_name: p.month_name, payment_type: p.payment_type,
  gross_amount: p.gross_amount, insurance_deduction: p.insurance_deduction, net_paid_amount: p.net_paid_amount,
  payment_date: p.payment_date, tracking_code: p.tracking_code, source: p.source, notes: p.notes || '',
  ...attachmentUploadFields(p.attachment_url, `payroll_${p.id}`),
});

export const buildManagerPayload = (manager: Partial<User> & { id?: number }, action: 'add' | 'update' | 'delete' = 'update') => {
  const payload: Record<string, any> = {
    action: action === 'add' ? 'manager_add' : action === 'delete' ? 'manager_delete' : 'manager_update',
    id: manager.id, name: manager.name, username: manager.username, password: manager.password, gender: manager.gender,
    school_id: manager.role === 'senior' ? '' : (Array.isArray(manager.school_ids) && manager.school_ids.length ? [...new Set(manager.school_ids.map(Number).filter((id) => id > 0))].join(',') : manager.school_id), role: manager.role, active: manager.active,
    petty_cash_card: manager.petty_cash_card, petty_cash_bank: manager.petty_cash_bank,
    petty_cash_shaba: manager.petty_cash_shaba, petty_cash_limit: manager.petty_cash_limit,
    petty_cash_balance: manager.petty_cash_balance,
  };
  return payload;
};

export const buildSchoolPayload = (school: Partial<School> & { id?: number }, action: 'add' | 'update' | 'delete' = 'update') => ({
    action: action === 'add' ? 'school_add' : action === 'delete' ? 'school_delete' : 'school_update',
    id: school.id, name: school.name, code: school.code, type: school.type,
    moeen_code: school.moeen_code, expense_kol_code: school.expense_kol_code, income_moeen_code: school.income_moeen_code, tafsili_code: school.tafsili_code, petty_cash_card: school.petty_cash_card, pos_terminal_number: school.pos_terminal_number, active: school.active,
});

/** Optional staff fields that the user may empty; sent as '' on update so the sheet is cleared too. */
export const STAFF_CLEARABLE_FIELDS = [
  'father_name', 'birth_date', 'id_number', 'personnel_code', 'marital_status', 'spouse_alive',
  'children_count', 'unmarried_daughters', 'under18_sons', 'education_degree', 'education_field',
  'experience_years', 'weekly_hours', 'teaching_grade', 'student_count', 'private_teaching',
  'home_phone', 'eitaa_phone', 'shad_phone', 'address', 'bank_card_or_sheba', 'bank_account_number',
  'sheba_number', 'total_insurance_years', 'quran_school_insurance_years', 'insurance_code',
  'kol_code', 'moeen_code', 'tafsili_code',
] as const;

export const buildStaffPayload = (staff: Partial<StaffMember> & { id?: number }, action: 'add' | 'update' | 'delete' = 'update') => {
  const schoolIds = staff.school_ids && staff.school_ids.length
    ? Array.from(new Set(staff.school_ids.map(Number).filter((n) => Number.isFinite(n) && n > 0)))
    : (Number(staff.school_id) > 0 ? [Number(staff.school_id)] : []);
  const primarySchoolId = schoolIds[0] || Number(staff.school_id || 0) || undefined;
  const serializedSchoolIds = schoolIds.length ? schoolIds.join(',') : (primarySchoolId ? String(primarySchoolId) : '');
  const payload: Record<string, any> = {
    action: action === 'add' ? 'staff_add' : action === 'delete' ? 'staff_delete' : 'staff_update',
    id: staff.id,
    school_id: primarySchoolId,
    school_ids: serializedSchoolIds,
    is_all_schools: staff.is_all_schools !== undefined ? Boolean(staff.is_all_schools) : undefined,
    school_name: staff.school_name,
    name: staff.name,
    father_name: staff.father_name,
    national_id: staff.national_id,
    birth_date: staff.birth_date,
    id_number: staff.id_number,
    personnel_code: staff.personnel_code,
    marital_status: staff.marital_status,
    spouse_alive: staff.spouse_alive,
    children_count: staff.children_count,
    unmarried_daughters: staff.unmarried_daughters,
    under18_sons: staff.under18_sons,
    education_degree: staff.education_degree,
    education_field: staff.education_field,
    experience_years: staff.experience_years,
    hire_year: staff.hire_year,
    seniority_monthly_amount: staff.seniority_monthly_amount,
    weekly_hours: staff.weekly_hours,
    teaching_grade: staff.teaching_grade,
    student_count: staff.student_count,
    private_teaching: staff.private_teaching,
    phone: staff.phone,
    home_phone: staff.home_phone,
    eitaa_phone: staff.eitaa_phone,
    shad_phone: staff.shad_phone,
    address: staff.address,
    role_title: staff.role_title,
    contract_type: staff.contract_type,
    hourly_rate: staff.hourly_rate,
    base_salary: staff.base_salary,
    insurance_employer_share: staff.insurance_employer_share,
    insurance_employee_share: staff.insurance_employee_share,
    bank_card_or_sheba: staff.bank_card_or_sheba,
    bank_account_number: staff.bank_account_number,
    sheba_number: staff.sheba_number,
    total_insurance_years: staff.total_insurance_years,
    quran_school_insurance_years: staff.quran_school_insurance_years,
    insurance_code: staff.insurance_code,
    kol_code: staff.kol_code,
    moeen_code: staff.moeen_code,
    tafsili_code: staff.tafsili_code,
    active: staff.active,
    updated_at: staff.updated_at,
  };
  if (action === 'update') {
    // JSON.stringify drops `undefined`, and the server only patches keys that are present, so a field the
    // user emptied in the form never reached the sheet and other devices kept showing the old value.
    // An explicit empty string tells the server to clear it.
    for (const key of STAFF_CLEARABLE_FIELDS) {
      if (payload[key] === undefined || payload[key] === null) payload[key] = '';
    }
  }
  if (action !== 'delete') {
    if (staff.photo_url === '') {
      payload.photo_url = '';
    } else if (staff.photo_url) {
      const upload = attachmentUploadFields(staff.photo_url, `staff_${staff.id || Date.now()}`);
      if (upload.base64) {
        Object.assign(payload, upload);
      } else {
        payload.photo_url = staff.photo_url;
      }
    }
  }
  return payload;
};

/** Review / Approve or Reject a transaction. `source` identifies the Tuition/Expenses row. */
export const buildReviewPayload = (
  id: number,
  status: 'approved' | 'rejected' | 'pending',
  rejectionReason?: string
): Record<string, any> => {
  if (id >= 200000000 && id < 900000000) {
    // Ledger-only document (petty-cash deposit, voucher): reviewed through its ledger row.
    return { action: 'transaction_review', id: id - 200000000, status, review_status: status, approved: status === 'approved', rejection_reason: rejectionReason || '' } as Record<string, any>;
  }
  const isExpense = id >= 100000 && id < 200000000;
  return {
    action: 'transaction_review',
    source_type: isExpense ? 'expense' : 'tuition',
    source_id: isExpense ? id - 100000 : id,
    status,
    review_status: status,
    approved: status === 'approved',
    rejection_reason: rejectionReason || '',
  };
};
/** Which sheet row a transaction id points to, in the form the server's delete-request/review actions expect. */
export const txRowRef = (id: number): Record<string, any> => {
  if (id >= 200000000 && id < 900000000) return { id: id - 200000000 }; // ledger-only document
  const isExpense = id >= 100000 && id < 200000000;
  return { source_type: isExpense ? 'expense' : 'tuition', source_id: isExpense ? id - 100000 : id };
};

/**
 * Parses any Excel workbook (.xlsx / .xls) exported from Google Sheets or created locally.
 * Extracts Students, Schools, Staff, Tuition/Transactions, Cheques, Expenses, Categories.
 */
export const parseExcelWorkbook = (
  wb: XLSX.WorkBook
): SheetLoadResult & { staff: StaffMember[] } => {
  const getSheetRows = (sheetNameMatches: string[]): any[][] => {
    for (const name of wb.SheetNames) {
      const clean = cleanHeader(name);
      if (sheetNameMatches.some((m) => clean.includes(cleanHeader(m)))) {
        const ws = wb.Sheets[name];
        if (ws) {
          return XLSX.utils.sheet_to_json(ws, { header: 1 }) as any[][];
        }
      }
    }
    return [];
  };

  const rawStudents = getSheetRows(['Students', 'دانش آموزان', 'دانش‌آموزان']);
  const rawSchools = getSheetRows(['Schools', 'مدارس', 'مدرسه']);
  const rawTuition = getSheetRows(['Tuition', 'شهریه', 'شهریه‌ها']);
  const rawExpenses = getSheetRows(['Expenses', 'هزینه', 'هزینه‌ها']);
  const rawCheques = getSheetRows(['Cheques', 'چک', 'چک‌ها']);
  const rawCategories = getSheetRows(['ExpenseCategories', 'سرفصل', 'دسته‌بندی']);
  const rawManagers = getSheetRows(['Managers', 'مدیران']);
  const rawStaff = getSheetRows(['Staff', 'Teachers', 'پرسنل', 'معلمان', 'کارکنان', 'مربیان']);

  // Parse Schools
  const schools: School[] = [];
  if (rawSchools.length > 1) {
    const headers = rawSchools[0].map(cleanHeader);
    const idIdx = headers.indexOf('id');
    const nameIdx = headers.indexOf('name') >= 0 ? headers.indexOf('name') : headers.indexOf('نام');
    const codeIdx = headers.indexOf('code') >= 0 ? headers.indexOf('code') : headers.indexOf('کد');

    for (let i = 1; i < rawSchools.length; i++) {
      const row = rawSchools[i];
      if (!row || !row[nameIdx >= 0 ? nameIdx : 1]) continue;
      const id = Number(row[idIdx >= 0 ? idIdx : 0]) || i;
      let name = String(row[nameIdx >= 0 ? nameIdx : 1] || '').trim();
      if (id === 10 || name.includes('مرکز قرآنی') || name.includes('مهد مرکزی قرآنی')) {
        name = 'مهد برهان';
      }
      const code = String(row[codeIdx >= 0 ? codeIdx : 2] || '').trim();
      schools.push({ id, name, code, active: true });
    }
  }

  const schoolMap = new Map<number, string>();
  schools.forEach((s) => schoolMap.set(s.id, s.name));

  // Parse Students
  const students: Student[] = [];
  if (rawStudents.length > 1) {
    const headers = rawStudents[0].map(cleanHeader);
    const idIdx = headers.indexOf('id');
    const nameIdx = headers.indexOf('name') >= 0 ? headers.indexOf('name') : headers.indexOf('نام');
    const gradeIdx = headers.indexOf('grade') >= 0 ? headers.indexOf('grade') : headers.indexOf('پایه');
    const phoneIdx = headers.indexOf('phone') >= 0 ? headers.indexOf('phone') : headers.indexOf('تلفن');
    const fatherPhoneIdx = headers.indexOf('fatherphone');
    const motherPhoneIdx = headers.indexOf('motherphone');
    const homePhoneIdx = headers.indexOf('homephone');
    const classIdx = headers.indexOf('classname') >= 0 ? headers.indexOf('classname') : headers.indexOf('کلاس');
    const fatherNameIdx = headers.indexOf('fathername') >= 0 ? headers.indexOf('fathername') : headers.indexOf('نامپدر');
    const birthDateIdx = headers.indexOf('birthdate') >= 0 ? headers.indexOf('birthdate') : headers.indexOf('تاریختولد');
    const birthPlaceIdx = headers.indexOf('birthplace') >= 0 ? headers.indexOf('birthplace') : headers.indexOf('محلصدور');
    const serialIdx = headers.indexOf('shenasnameserial');
    const genderIdx = headers.indexOf('gender') >= 0 ? headers.indexOf('gender') : headers.indexOf('جنسیت');
    const addressIdx = headers.indexOf('address') >= 0 ? headers.indexOf('address') : headers.indexOf('آدرس');
    const postalIdx = headers.indexOf('postalcode') >= 0 ? headers.indexOf('postalcode') : headers.indexOf('کدپستی');
    const notesIdx = headers.indexOf('notes') >= 0 ? headers.indexOf('notes') : headers.indexOf('توضیحات');
    const nidIdx = headers.indexOf('nationalid') >= 0 ? headers.indexOf('nationalid') : headers.indexOf('کدملی');
    const schoolIdx = headers.indexOf('schoolid') >= 0 ? headers.indexOf('schoolid') : headers.indexOf('مدرسه');

    const cellStr = (r: any[], idx: number) => (idx >= 0 ? String(r[idx] ?? '').trim() : '');

    for (let i = 1; i < rawStudents.length; i++) {
      const row = rawStudents[i];
      if (!row || !row[nameIdx >= 0 ? nameIdx : 1]) continue;
      const id = Number(row[idIdx >= 0 ? idIdx : 0]) || i;
      const name = String(row[nameIdx >= 0 ? nameIdx : 1] || '').trim();
      const grade = String(row[gradeIdx >= 0 ? gradeIdx : 2] || '').trim();
      let phone = String(row[phoneIdx >= 0 ? phoneIdx : 3] || '').trim();
      if (/^9\d{9}$/.test(phone)) phone = '0' + phone;
      let national_id = String(row[nidIdx >= 0 ? nidIdx : 4] || '').trim();
      if (national_id.length < 10 && national_id.length > 0) {
        national_id = national_id.padStart(10, '0');
      }
      const school_id = Number(row[schoolIdx >= 0 ? schoolIdx : 5]) || 1;
      const parsian = buildParsianCode(national_id, school_id);

      students.push({
        id,
        name,
        grade,
        class_name: cellStr(row, classIdx),
        father_name: cellStr(row, fatherNameIdx),
        phone,
        father_phone: String(row[fatherPhoneIdx >= 0 ? fatherPhoneIdx : -1] || phone).trim() || phone,
        mother_phone: String(row[motherPhoneIdx >= 0 ? motherPhoneIdx : -1] || '').trim(),
        home_phone: cellStr(row, homePhoneIdx),
        national_id,
        shenasname_serial: cellStr(row, serialIdx),
        birth_date: cellStr(row, birthDateIdx),
        birth_place: cellStr(row, birthPlaceIdx),
        gender: cellStr(row, genderIdx),
        address: cellStr(row, addressIdx),
        postal_code: cellStr(row, postalIdx),
        notes: cellStr(row, notesIdx),
        school_id,
        school_name: schoolMap.get(school_id) || 'مدرسه',
        active: true,
        needs_fix: !/^\d{10}$/.test(national_id) || !grade,
        parsian_code: parsian.fullCode,
      });
    }
  }

  // Parse Categories
  const categories: ExpenseCategory[] = [];
  if (rawCategories.length > 1) {
    for (let i = 1; i < rawCategories.length; i++) {
      const row = rawCategories[i];
      if (!row || !row[1]) continue;
      categories.push({
        id: String(row[0] || i),
        name: String(row[1]).trim(),
        active: String(row[2]) !== 'false',
      });
    }
  }

  // Parse Managers
  const managers: User[] = [];
  if (rawManagers.length > 1) {
    for (let i = 1; i < rawManagers.length; i++) {
      const row = rawManagers[i];
      if (!row || !row[2]) continue;
      const id = Number(row[0]) || i;
      let name = String(row[1] || '').trim();
      if (name.includes('گلزاری')) name = 'سیدمهدی گلزاری';
      const username = String(row[2] || '').trim();
      const school_id = row[4] ? Number(row[4]) : undefined;
      const role = String(row[5] || 'manager').toLowerCase() === 'senior' || String(row[5] || '').toLowerCase() === 'admin' ? 'senior' : 'manager';
      managers.push({
        id,
        name,
        username,
        school_id,
        school_name: school_id ? schoolMap.get(school_id) : undefined,
        role,
        active: String(row[6]) !== 'false',
      });
    }
  }

  // Parse Staff
  const staff: StaffMember[] = [];
  if (rawStaff.length > 1) {
    const headers = rawStaff[0].map(cleanHeader);
    const nameIdx = headers.findIndex((h: string) => h.includes('نام') || h.includes('name'));
    const nidIdx = headers.findIndex((h: string) => h.includes('ملی') || h.includes('nid'));
    const phoneIdx = headers.findIndex((h: string) => h.includes('تلفن') || h.includes('همراه') || h.includes('phone'));
    const roleIdx = headers.findIndex((h: string) => h.includes('سمت') || h.includes('نقش') || h.includes('role'));
    const rateIdx = headers.findIndex((h: string) => h.includes('ساعتی') || h.includes('rate'));
    const baseIdx = headers.findIndex((h: string) => h.includes('پایه') || h.includes('salary'));
    const insEmpIdx = headers.findIndex((h: string) => h.includes('کارفرما'));
    const insEmplyIdx = headers.findIndex((h: string) => h.includes('کارمند') || h.includes('پرسنل'));
    const schoolIdx = headers.findIndex((h: string) => h.includes('مدرسه') || h.includes('school'));

    for (let i = 1; i < rawStaff.length; i++) {
      const row = rawStaff[i];
      if (!row || !row[nameIdx >= 0 ? nameIdx : 1]) continue;
      const id = i;
      const name = String(row[nameIdx >= 0 ? nameIdx : 1] || '').trim();
      let national_id = String(row[nidIdx >= 0 ? nidIdx : 2] || '').trim();
      if (national_id.length < 10 && national_id.length > 0) national_id = national_id.padStart(10, '0');
      let phone = String(row[phoneIdx >= 0 ? phoneIdx : 3] || '').trim();
      if (/^9\d{9}$/.test(phone)) phone = '0' + phone;
      const role = String(row[roleIdx >= 0 ? roleIdx : 4] || 'آموزگار').trim();
      const rate = Number(String(row[rateIdx >= 0 ? rateIdx : 6] || 0).replace(/\D/g, '')) || 0;
      const baseSalary = Number(String(row[baseIdx >= 0 ? baseIdx : 7] || 0).replace(/\D/g, '')) || 0;
      const insuranceEmployer = Number(String(row[insEmpIdx >= 0 ? insEmpIdx : 8] || 0).replace(/\D/g, '')) || 0;
      const insuranceEmployee = Number(String(row[insEmplyIdx >= 0 ? insEmplyIdx : 9] || 0).replace(/\D/g, '')) || 0;
      const rawSchoolCell = String(row[schoolIdx >= 0 ? schoolIdx : 5] || '').trim();
      const parsedSchoolIds = parseSchoolIdList(rawSchoolCell);
      const isAll = rawSchoolCell.toLowerCase() === 'all' || rawSchoolCell.includes('کل مجموعه');
      const primarySchoolId = parsedSchoolIds[0] || Number(rawSchoolCell) || 1;
      const resolvedIds = parsedSchoolIds.length ? parsedSchoolIds : [primarySchoolId];
      const resolvedNames = isAll ? ['در کل مجموعه'] : resolvedIds.map((sid) => schoolMap.get(sid) || `مدرسه ${sid}`);

      staff.push({
        id,
        name,
        national_id,
        phone,
        role_title: role,
        school_id: primarySchoolId,
        school_ids: resolvedIds,
        school_name: resolvedNames.join('، '),
        school_names: resolvedNames,
        is_all_schools: isAll,
        contract_type: rate > 0 ? 'hourly' : 'monthly',
        hourly_rate: rate,
        base_salary: baseSalary,
        insurance_employer_share: insuranceEmployer,
        insurance_employee_share: insuranceEmployee,
        active: true,
      });
    }
  }

  // Parse Transactions (Tuition + Expenses)
  const transactions: Transaction[] = [];

  if (rawTuition.length > 1) {
    for (let i = 1; i < rawTuition.length; i++) {
      const row = rawTuition[i];
      if (!row || !row[5]) continue;
      const isDebt = String(row[4] || '').toLowerCase() === 'debt' || String(row[4] || '').includes('بدهی');
      const amount = parseSheetAmount(row[5]);
      const studentId = Number(row[2]) || 1;
      const studentObj = students.find((s) => s.id === studentId);
      const schoolId = Number(row[3]) || studentObj?.school_id || 1;
      const dateVal = dateFromExcelSerial(row[1]) || todayGregorian();
      const rawApproved = row[12];
      const isApproved = rawApproved === true || String(rawApproved).toLowerCase() === 'true';
      const isRejected = String(rawApproved).toLowerCase() === 'rejected';
      const reviewStatus: 'approved' | 'rejected' | 'pending' = isDebt
        ? 'approved'
        : isRejected
        ? 'rejected'
        : isApproved
        ? 'approved'
        : 'pending';
      const imgUrl = String(row[8] || '').trim();

      transactions.push({
        id: Number(row[0]) || 200 + i,
        date: dateVal,
        jalali_date: dateVal ? jalaliFromGregorian(dateVal) : '',
        school_id: schoolId,
        school_name: schoolMap.get(schoolId) || studentObj?.school_name,
        student_id: studentId,
        student_name: studentObj?.name,
        student_grade: studentObj?.grade,
        kind: isDebt ? 'شهریه_بدهی' : 'شهریه',
        amount,
        debit: isDebt ? amount : 0,
        credit: !isDebt ? amount : 0,
        description: String(row[6] || (isDebt ? 'شهریه مصوب' : 'پرداخت شهریه')),
        payment_method: String(row[13] || 'کارت به کارت'),
        tracking_code: String(row[7] || ''),
        reconciled: String(row[11]).toLowerCase() === 'true',
        review_status: reviewStatus,
        attachment_url: imgUrl,
      });
    }
  }

  if (rawExpenses.length > 1) {
    for (let i = 1; i < rawExpenses.length; i++) {
      const row = rawExpenses[i];
      if (!row || !row[4]) continue;
      const amount = parseSheetAmount(row[4]);
      const schoolId = Number(row[2]) || 1;
      const desc = String(row[5] || row[3] || 'هزینه مدرسه');
      const isFee = isBankFeeText(desc);
      const dateVal = dateFromExcelSerial(row[1]) || todayGregorian();
      const rawApproved = row[11];
      const isApproved = rawApproved === true || String(rawApproved).toLowerCase() === 'true';
      const isRejected = String(rawApproved).toLowerCase() === 'rejected';
      const reviewStatus: 'approved' | 'rejected' | 'pending' = isFee
        ? 'approved'
        : isRejected
        ? 'rejected'
        : isApproved
        ? 'approved'
        : 'pending';
      const imgUrl = String(row[7] || '').trim();

      transactions.push({
        id: 100000 + (Number(row[0]) || i),
        date: dateVal,
        jalali_date: dateVal ? jalaliFromGregorian(dateVal) : '',
        school_id: schoolId,
        school_name: schoolMap.get(schoolId),
        kind: 'هزینه',
        amount,
        debit: amount,
        credit: 0,
        expense_category_name: isFee ? 'کارمزد بانک' : String(row[3] || 'هزینه‌های متفرقه اداری'),
        is_bank_fee: isFee,
        payment_source: String(row[12] || 'حساب مدرسه'),
        payment_method: String(row[12] || 'حساب مدرسه'),
        tracking_code: String(row[6] || ''),
        description: desc,
        reconciled: String(row[10]).toLowerCase() === 'true',
        review_status: reviewStatus,
        attachment_url: imgUrl,
      });
    }
  }

  // Parse Cheques
  const cheques: Cheque[] = [];
  if (rawCheques.length > 1) {
    for (let i = 1; i < rawCheques.length; i++) {
      const row = rawCheques[i];
      if (!row || !row[4]) continue;
      const studentId = Number(row[2]) || 1;
      const studentObj = students.find((s) => s.id === studentId);
      const schoolId = Number(row[3]) || studentObj?.school_id || 1;
      const issueDate = dateFromExcelSerial(row[1]) || todayGregorian();
      const dueDate = dateFromExcelSerial(row[6]) || todayGregorian();
      const statusVal = String(row[13] || 'pending').toLowerCase();

      cheques.push({
        id: Number(row[0]) || i,
        issue_date: issueDate,
        student_id: studentId,
        student_name: studentObj?.name || 'دانش‌آموز',
        school_id: schoolId,
        school_name: schoolMap.get(schoolId) || 'مدرسه',
        amount: parseSheetAmount(row[4]),
        sayad_id: String(row[5] || ''),
        due_date: dueDate,
        note: String(row[7] || ''),
        bank_name: String(row[10] || 'بانک ملی'),
        cheque_type: String(row[5]).length === 16 ? 'sayad' : 'non_sayad',
        status: (statusVal === 'approved' || statusVal === 'paid' || statusVal === 'bounced' ? statusVal : 'pending') as any,
        received_confirmed: true,
        in_favor_confirmed: true,
      });
    }
  }

  return {
    success: true,
    failedParts: ['bank', 'bankAccounts', 'smsLogs', 'staffWorkLogs', 'payroll', 'messages'],
    students,
    schools,
    transactions,
    cheques,
    categories,
    managers,
    bankTransactions: [],
    staff,
    stats: {
      studentsCount: students.length,
      transactionsCount: transactions.length,
      chequesCount: cheques.length,
      expensesCount: transactions.filter((t) => t.kind === 'هزینه').length,
    },
  };
};

/**
 * Loads an entire school accounting dataset from an uploaded Excel (.xlsx, .xls) file
 */
export const loadDataFromExcelFile = async (
  file: File | Blob
): Promise<SheetLoadResult & { staff: StaffMember[] }> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const data = new Uint8Array(e.target?.result as ArrayBuffer);
        const wb = XLSX.read(data, { type: 'array' });
        const result = parseExcelWorkbook(wb);
        resolve(result);
      } catch (err: any) {
        reject(new Error(`خطا در پردازش فایل اکسل: ${err.message || String(err)}`));
      }
    };
    reader.onerror = () => reject(new Error('خطا در خواندن فایل از حافظه'));
    reader.readAsArrayBuffer(file);
  });
};

/**
 * مهر آخرین تغییر فایل شیت (ارزان: یک درخواست کوچک). اگر تغییری نباشد، همگام‌سازی خودکار نیازی به
 * دریافت دوباره‌ی همه‌ی جدول‌ها ندارد. null یعنی نامشخص (باید همگام‌سازی کامل انجام شود).
 */
export const fetchSyncStamp = async (webAppUrl: string = DEFAULT_WEBAPP_URL): Promise<string | null> => {
  try {
    const r: any = await postToAppsScript({ action: 'sync_stamp' }, webAppUrl);
    return r?.success && r.stamp ? String(r.stamp) : null;
  } catch {
    return null;
  }
};

/**
 * Apps Script Web App Endpoint loader
 * Syncs all data in one atomic, reliable request with zero session error
 */
export const loadDataFromAppsScript = async (
  webAppUrl: string = DEFAULT_WEBAPP_URL,
  /** only: فقط همین جدول‌ها دریافت شوند (برای تازه‌سازی سریع یک صفحه)؛ بقیه «دریافت‌نشده» حساب می‌شوند و روی گوشی دست‌نخورده می‌مانند. */
  options: { only?: string[]; onProgress?: (done: number, total: number, label: string) => void } = {}
): Promise<SheetLoadResult & { staff: StaffMember[] }> => {
  const cleanUrl = webAppUrl.trim().replace(/\/+$/, '');
  const diagnostics: string[] = [];
  const failResult = (error: string, errorKind?: NetErrorKind | 'auth') => ({
    success: false, students: [], schools: [], transactions: [], cheques: [], categories: [],
    managers: [], bankTransactions: [], staff: [],
    stats: { studentsCount: 0, transactionsCount: 0, chequesCount: 0, expensesCount: 0 },
    error: diagnostics.length ? `${error} [جزئیات فنی: ${diagnostics.join(' | ')}]` : error,
    errorKind,
  });
  const isAuthMessage = (msg: unknown) => /نشست|وارد سامانه/.test(String(msg || ''));

  let rawData: any = null;
  const authToken = typeof localStorage !== 'undefined' ? (localStorage.getItem('school_finance_auth_token') || '') : '';
  if (!authToken) return failResult('ابتدا وارد سامانه شوید.', 'auth');

  // With no internet there is nothing to wait for: fail at once instead of burning timeouts.
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return failResult(NET_MESSAGES.offline, 'offline');

  // Download every table as its own request. One giant request used to run into the time limit
  // on a slow connection (or a big sheet) and left the phone with old data. Now each part has its
  // own time budget and one retry, and a slow table (for example the bank statement) can no
  // longer block the students or the payments.
  let role = '';
  try {
    role = String(JSON.parse(localStorage.getItem('school_finance_current_user') || 'null')?.role || '');
  } catch { /* ignore */ }
  const isSeniorRole = role === 'senior' || role === 'admin';

  const PARTS: Array<{ key: string; action: string; label: string; core?: boolean; seniorOnly?: boolean }> = [
    { key: 'students', action: 'students', label: 'دانش‌آموزان', core: true },
    { key: 'schools', action: 'schools', label: 'مدرسه‌ها', core: true },
    { key: 'tuition', action: 'tuition', label: 'شهریه‌ها' },
    { key: 'expenses', action: 'expenses', label: 'هزینه‌ها' },
    { key: 'cheques', action: 'cheques_all', label: 'چک‌ها' },
    { key: 'categories', action: 'categories', label: 'سرفصل هزینه' },
    { key: 'transactions', action: 'transactions', label: 'تراکنش‌ها' },
    { key: 'messages', action: 'messages', label: 'پیام‌ها' },
    { key: 'staff', action: 'staff', label: 'پرسنل' },
    { key: 'staffWorkLogs', action: 'staff_worklogs', label: 'کارکرد پرسنل' },
    { key: 'payroll', action: 'payroll', label: 'حقوق' },
    { key: 'bank', action: 'bank', label: 'بانک' },
    { key: 'smsLogs', action: 'sms_logs', label: 'سابقه پیامک‌ها' },
    { key: 'managers', action: 'managers', label: 'مدیران', seniorOnly: true },
    { key: 'bankAccounts', action: 'bank_accounts', label: 'حساب‌های بانکی', seniorOnly: true },
    { key: 'claimSettlements', action: 'claim_settlements', label: 'سابقه تسویه طلب' },
  ];

  const fetchBankChunked = async (): Promise<{ data?: any[]; auth?: string; net?: { kind: NetErrorKind; message: string }; serverError?: string }> => {
    const PAGE = 400;
    const all: any[] = [];
    let offset = 0;
    for (let page = 0; page < 50; page++) {
      const startedAt = Date.now();
      try {
        const r = await requestJson(cleanUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({ action: 'bank', offset, limit: PAGE, token: authToken, owner: OWNER_EMAIL }),
          mode: 'cors',
        }, 60000);
        const json = r.data;
        if (r.ok && json && json.success !== false && Array.isArray(json.data)) {
          all.push(...json.data);
          if (json.total === undefined || !json.has_more || json.data.length === 0) {
            return { data: all };
          }
          offset += json.data.length;
          continue;
        }
        if (json && json.success === false && isAuthMessage(json.error)) {
          return { auth: String(json.error) };
        }
        const errMsg = String(json?.error || (r.parseFailed ? 'پاسخ نامعتبر از سرور' : `خطای سرور (${r.status})`)).slice(0, 180);
        diagnostics.push(`bank[${offset}]: HTTP ${r.status}, ${Date.now() - startedAt}ms, ${errMsg}`);
        return { serverError: errMsg };
      } catch (err: any) {
        const net = classifyFetchError(err);
        diagnostics.push(`bank[${offset}]: ${err?.name || 'Error'}؛ ${String(err?.message || net.message).slice(0, 140)}؛ ${Date.now() - startedAt}ms`);
        return { net };
      }
    }
    return { data: all };
  };

  type PartOutcome = { key: string; label: string; core: boolean; data?: any[]; auth?: string; net?: { kind: NetErrorKind; message: string }; serverError?: string };
  const fetchPart = async (part: (typeof PARTS)[number]): Promise<PartOutcome> => {
    const out: PartOutcome = { key: part.key, label: part.label, core: !!part.core };
    for (let attempt = 0; attempt < 2; attempt++) {
      if (attempt === 1 && part.key === 'bank') {
        const chunked = await fetchBankChunked();
        if (chunked.data) {
          out.data = chunked.data;
          out.net = undefined;
          out.serverError = undefined;
          return out;
        }
        if (chunked.auth) { out.auth = chunked.auth; return out; }
        if (chunked.net) out.net = chunked.net;
        if (chunked.serverError) out.serverError = chunked.serverError;
        return out;
      }
      const startedAt = Date.now();
      try {
        const partTimeoutMs = (part.key === 'transactions' || part.key === 'bank') ? 90000 : 60000;
        const r = await requestJson(cleanUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({ action: part.action, token: authToken, owner: OWNER_EMAIL }),
          mode: 'cors',
        }, partTimeoutMs);
        const json = r.data;
        if (r.ok && json && json.success !== false && Array.isArray(json.data)) {
          out.data = json.data;
          out.net = undefined;
          out.serverError = undefined;
          return out;
        }
        if (json && json.success === false && isAuthMessage(json.error)) {
          out.auth = String(json.error);
          return out; // an expired login will not fix itself on retry
        }
        out.serverError = String(json?.error || (r.parseFailed ? 'پاسخ نامعتبر از سرور' : `خطای سرور (${r.status})`)).slice(0, 180);
        diagnostics.push(`${part.action}: HTTP ${r.status}, ${Date.now() - startedAt}ms, ${out.serverError}`);
      } catch (err: any) {
        out.net = classifyFetchError(err);
        diagnostics.push(`${part.action}: ${err?.name || 'Error'}؛ ${String(err?.message || out.net.message).slice(0, 140)}؛ ${Date.now() - startedAt}ms`);
        if (out.net.kind === 'offline') return out;
      }
    }
    return out;
  };

  // Full sync: try the single-shot atomic `sync` endpoint first (1 HTTP round-trip + shared server sheet cache).
  // Only fall back to per-table requests if single-shot fails or times out on a very large sheet.
  const onlySet = options.only && options.only.length ? new Set(options.only) : null;
  let failedParts: Array<{ key: string; label: string; net?: { kind: NetErrorKind; message: string }; serverError?: string }> = [];
  let notRequestedKeys: string[] = onlySet ? PARTS.filter((p) => !onlySet.has(p.key)).map((p) => p.key) : [];

  if (!onlySet) {
    const startedAt = Date.now();
    try {
      const r = await requestJson(cleanUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ action: 'sync', omit_dup_bank: true, token: authToken, owner: OWNER_EMAIL }),
        mode: 'cors',
      }, 60000);
      const json = r.data;
      if (r.ok && json && json.success === true && Array.isArray(json.students)) {
        rawData = json;
        rawData.bankTransactions = rawData.bank || rawData.bankTransactions || [];
      } else if (json && json.success === false && isAuthMessage(json.error)) {
        return failResult(String(json.error), 'auth');
      } else {
        diagnostics.push(`sync: HTTP ${r.status}, ${Date.now() - startedAt}ms, ${String(json?.error || (r.parseFailed ? 'invalid json' : 'fallback')).slice(0, 140)}`);
      }
    } catch (err: any) {
      const c = classifyFetchError(err);
      if (c.kind === 'offline') return failResult(c.message, 'offline');
      diagnostics.push(`sync: ${err?.name || 'Error'}; ${String(err?.message || c.message).slice(0, 120)}; ${Date.now() - startedAt}ms`);
    }
  }

  if (!rawData) {
    // Fallback / partial refresh (`only`): keep concurrency conservative to avoid starving mobile bandwidth or GAS.
    const queue = PARTS.filter((p) => (!p.seniorOnly || isSeniorRole) && (!onlySet || onlySet.has(p.key))).sort((a, b) => Number(!!b.core) - Number(!!a.core) || Number(a.key === 'bank') - Number(b.key === 'bank'));
    const totalParts = queue.length;
    let doneParts = 0;
    const outcomes: PartOutcome[] = [];
    const worker = async () => {
      for (let part = queue.shift(); part; part = queue.shift()) {
        outcomes.push(await fetchPart(part));
        doneParts += 1;
        options.onProgress?.(doneParts, totalParts, part.label);
      }
    };
    await Promise.all(Array.from({ length: Math.min(2, Math.max(1, queue.length)) }, worker));
    const authFail = outcomes.find((o) => o.auth);
    if (authFail) return failResult(authFail.auth!, 'auth');

    const byKey: Record<string, PartOutcome> = {};
    outcomes.forEach((o) => (byKey[o.key] = o));
    const studentsPart = byKey.students;
    if (!onlySet && !studentsPart?.data) {
      if (studentsPart?.net) return failResult(studentsPart.net.message, studentsPart.net.kind);
      return failResult(`دریافت دانش‌آموزان انجام نشد: ${studentsPart?.serverError || 'پاسخ سرور دریافت نشد.'}`, 'server');
    }

    rawData = { success: true } as any;
    PARTS.forEach((p) => {
      const o = byKey[p.key];
      if (o?.data) rawData[p.key] = o.data;
    });
    rawData.bankTransactions = rawData.bank;
    failedParts = outcomes.filter((o) => !o.data && !o.auth);
  }

  const partialError = failedParts.length
    ? `بخشی از اطلاعات دریافت نشد (${failedParts.map((o) => `${o.label}: ${o.net?.message || o.serverError || 'نامشخص'}`).join('، ')}). سایر بخش‌ها بروزرسانی شد.`
    : undefined;

  const rawStudents = rawData.students || [];
  const rawSchools = rawData.schools || [];
  const rawTuition = rawData.tuition || [];
  const rawExpenses = rawData.expenses || [];
  const rawCheques = rawData.cheques || [];
  const rawManagers = rawData.managers || [];
  const rawBank = rawData.bank || rawData.bankTransactions || [];
  const rawStaff = Array.isArray(rawData.staff) ? rawData.staff : [];

  const schools: School[] = rawSchools.map((sc: any) => ({
    id: Number(sc.id),
    name: sc.name,
    code: sc.code || '',
    active: sc.active !== false && String(sc.active) !== 'false',
    petty_cash_card: sc.petty_cash_card || '',
    type: sc.type || '',
    moeen_code: sc.moeen_code || '',
    expense_kol_code: sc.expense_kol_code || '',
    income_moeen_code: sc.income_moeen_code || '',
    pos_terminal_number: String(sc.pos_terminal_number || ''),
    tafsili_code: String(sc.tafsili_code || ''),
  }));

  const schoolMap = new Map<number, string>();
  schools.forEach((s) => schoolMap.set(s.id, s.name));

  const students: Student[] = rawStudents.map((s: any) => {
    const sid = Number(s.school_id) || 1;
    const name = String(s.name || '').trim();
    let phone = String(s.phone || '').trim();
    let nid = String(s.national_id || '').trim();
    if (nid.length < 10 && nid.length > 0) nid = nid.padStart(10, '0');

    return {
      id: Number(s.id),
      name,
      grade: String(s.grade || 'اول').trim(),
      class_name: String(s.class_name || '').trim(),
      father_name: String(s.father_name || '').trim(),
      phone,
      father_phone: String(s.father_phone || phone).trim(),
      mother_phone: String(s.mother_phone || '').trim(),
      home_phone: String(s.home_phone || '').trim(),
      national_id: nid,
      shenasname_serial: String(s.shenasname_serial || '').trim(),
      birth_date: String(s.birth_date || '').trim(),
      birth_place: String(s.birth_place || '').trim(),
      gender: String(s.gender || '').trim(),
      address: String(s.address || '').trim(),
      postal_code: String(s.postal_code || '').trim(),
      notes: String(s.notes || '').trim(),
      school_id: sid,
      school_name: s.school_name || schoolMap.get(sid) || 'مدرسه',
      active: s.active !== false && String(s.active) !== 'false',
      needs_fix: !!s.needs_fix,
      parsian_code: s.kol_code && s.moeen_code && s.tafsili_code ? `${s.tafsili_code}-${s.moeen_code}-${s.kol_code}` : '',
    };
  });

  const transactions: Transaction[] = [];

  const truthy = (v: any) => v === true || String(v).toLowerCase() === 'true';
  const num = parseSheetAmount;
  const rawLedger: any[] = Array.isArray(rawData.transactions) ? rawData.transactions : [];
  // Bank reconciliation is stored on the ledger rows; mirror it onto tuition / expense items.
  const ledgerReconciled = new Map<string, boolean>();
  const ledgerBankId = new Map<string, number>();
  // Bank rows reference ledger ids; the app identifies transactions by their source row id.
  const ledgerToAppId = new Map<string, number>();
  rawLedger.forEach((l: any) => {
    const k = String(l.kind || '');
    const group = k === 'expense' ? 'e' : k === 'payment' || k === 'debt' ? 't' : '';
    if (group) {
      const key = `${group}:${l.source_id}`;
      const isRec = truthy(l.reconciled);
      ledgerReconciled.set(key, ledgerReconciled.get(key) === true || isRec);
      const bid = Number(l.bank_transaction_id || 0);
      if (bid > 0 && (isRec || !ledgerBankId.has(key))) ledgerBankId.set(key, bid);
      ledgerToAppId.set(String(l.id), group === 'e' ? 100000 + Number(l.source_id) : Number(l.source_id));
    }
  });
  rawTuition.forEach((t: any, idx: number) => {
    const isDebt = t.type === 'debt' || String(t.type || '').includes('بدهی');
    const isDiscount = !isDebt && (String(t.kind || '') === 'تخفیف_شهریه' || String(t.payment_source || '') === 'تخفیف / بورسیه');
    const amountNum = num(t.amount);
    const dateStr = dateFromExcelSerial(t.date) || todayGregorian();
    const stId = Number(t.student_id);
    const stObj = students.find((s) => s.id === stId);
    const scId = Number(t.school_id) || stObj?.school_id || 1;
    const reviewStatus = resolveReviewStatus(t, isDebt || isDiscount);
    const imgUrl = t.image_url || t.attachment_url || t.attachment || '';
    const tid = Number(t.id) || 200 + idx;
    const explicitBankId = Number(t.bank_transaction_id || ledgerBankId.get(`t:${t.id}`) || 0) || undefined;

    transactions.push({
      id: tid,
      date: dateStr,
      jalali_date: dateStr ? jalaliFromGregorian(dateStr) : '',
      description: t.description || (isDebt ? 'شهریه تحصیلی' : 'پرداخت شهریه'),
      kind: isDebt ? 'شهریه_بدهی' : isDiscount ? 'تخفیف_شهریه' : 'شهریه',
      amount: amountNum,
      debit: isDebt ? amountNum : 0,
      credit: !isDebt ? amountNum : 0,
      student_id: stId,
      student_name: stObj?.name,
      student_grade: stObj?.grade,
      school_id: scId,
      school_name: schoolMap.get(scId) || stObj?.school_name,
      tracking_code: t.tracking_code || '',
      payment_method: isDebt ? undefined : (t.payment_source || (isDiscount ? 'تخفیف / بورسیه' : 'کارت به کارت')),
      discount_reason: t.discount_reason || undefined,
      debt_item_type: t.debt_item_type || undefined,
      installment_index: t.installment_index !== '' && t.installment_index !== undefined ? Number(t.installment_index) : undefined,
      total_installments: t.total_installments !== '' && t.total_installments !== undefined ? Number(t.total_installments) : undefined,
      pos_terminal_number: t.pos_terminal_number || undefined,
      bank_transaction_id: isDebt ? undefined : explicitBankId,
      registered_by: t.created_by,
      reconciled: truthy(t.reconciled) || ledgerReconciled.get(`t:${t.id}`) === true,
      review_status: reviewStatus,
      rejection_reason: t.rejection_reason || undefined,
      attachment_url: imgUrl,
    });
  });

  rawExpenses.forEach((e: any, idx: number) => {
    const amountNum = num(e.amount);
    const dateStr = dateFromExcelSerial(e.date) || todayGregorian();
    const scId = Number(e.school_id) || 1;
    // Sheet cells can contain numbers/booleans as well as text. Normalize before string checks.
    const desc = String(e.description ?? 'هزینه مدرسه');
    const isFee =
      String(e.category_id || '') === '10' ||
      String(e.category || '').includes('کارمزد') ||
      isBankFeeText(desc);
    const reviewStatus = resolveReviewStatus(e, isFee);
    const imgUrl = e.image_url || e.attachment_url || e.attachment || '';

    transactions.push({
      id: 100000 + (Number(e.id) || idx),
      date: dateStr,
      jalali_date: dateStr ? jalaliFromGregorian(dateStr) : '',
      description: desc,
      kind: 'هزینه',
      amount: amountNum,
      debit: amountNum,
      credit: 0,
      expense_category_id: e.category_id || undefined,
      expense_category_name: isFee ? 'کارمزد بانک' : (e.category || 'هزینه‌های متفرقه اداری'),
      is_bank_fee: isFee,
      school_id: scId,
      school_name: schoolMap.get(scId),
      tracking_code: e.tracking_code || '',
      payment_method: e.payment_source || 'حساب مدرسه',
      payment_source: e.payment_source || 'حساب مدرسه',
      petty_cash_card: e.petty_cash_card || undefined,
      linked_account_name: e.linked_account_name || undefined,
      bank_transaction_id: (Number(e.bank_transaction_id || ledgerBankId.get(`e:${e.id}`) || 0) || undefined),
      registered_by: e.created_by,
      reconciled: truthy(e.reconciled) || ledgerReconciled.get(`e:${e.id}`) === true,
      review_status: reviewStatus,
      rejection_reason: e.rejection_reason || undefined,
      attachment_url: imgUrl,
    });
  });

  // Ledger-only documents (petty-cash deposits, complex contributions, cash / cheque vouchers, manager claim settlements) have no Tuition/Expenses row.
  rawLedger.forEach((l: any) => {
    const k = String(l.kind || '');
    const isClaimSettlement = k === 'claim_settlement';
    const isContribution = k === 'complex_contribution';
    if (!isClaimSettlement && !isContribution && !['cash_receipt', 'cash_payment', 'cheque_receipt', 'cheque_payment'].includes(k)) return;
    const amountNum = num(l.amount);
    const dateStr = dateFromExcelSerial(l.date) || todayGregorian();
    const rawScId = l.school_id === '' || l.school_id === undefined ? (isContribution ? 0 : 1) : Number(l.school_id);
    const scId = isContribution ? (Number.isFinite(rawScId) ? rawScId : 0) : (rawScId || 1);
    const incoming = isContribution || (!isClaimSettlement && k.endsWith('receipt'));
    const petty = !!l.petty_cash_card;
    const imgUrl = l.image_url || l.attachment_url || l.attachment || undefined;
    transactions.push({
      id: 200000000 + Number(l.id),
      date: dateStr,
      jalali_date: dateStr ? jalaliFromGregorian(dateStr) : '',
      description: l.description || (isClaimSettlement ? 'تسویه حساب با مدیر' : isContribution ? 'کمک به مجموعه' : ''),
      kind: isContribution ? 'کمک به مجموعه' : isClaimSettlement ? 'تسویه_مدیر' : incoming ? 'دریافت متفرقه' : 'هزینه',
      amount: amountNum,
      debit: incoming ? 0 : amountNum,
      credit: incoming ? amountNum : 0,
      school_id: scId,
      school_name: isContribution && scId === 0 ? 'کل مجموعه' : schoolMap.get(scId),
      tracking_code: l.tracking_code || '',
      payment_method: isClaimSettlement ? 'حواله بانکی (تسویه مدیر)' : petty ? 'کارت تن‌خواه' : String(l.payment_source || ''),
      payment_source: isClaimSettlement ? 'bank' : petty ? 'petty_cash' : (String(l.payment_source || '') || undefined),
      petty_cash_card: l.petty_cash_card || undefined,
      linked_account_name: l.linked_account_name || undefined,
      source_id: l.source_id !== '' && l.source_id !== undefined ? Number(l.source_id) : undefined,
      bank_transaction_id: l.bank_transaction_id !== '' && l.bank_transaction_id !== undefined ? Number(l.bank_transaction_id) : undefined,
      registered_by: l.created_by,
      reconciled: truthy(l.reconciled),
      review_status: resolveReviewStatus(l),
      rejection_reason: l.rejection_reason || undefined,
      attachment_url: imgUrl,
    });
  });

  const cheques: Cheque[] = rawCheques.map((c: any, idx: number) => {
    const stId = Number(c.student_id);
    const stObj = students.find((s) => s.id === stId);
    const scId = Number(c.school_id) || stObj?.school_id || 1;
    const sayad = String(c.sayad_id || '');
    const cType = ['sayad', 'non_sayad', 'gharzolhasane', 'guarantee'].includes(String(c.cheque_type))
      ? (String(c.cheque_type) as Cheque['cheque_type'])
      : sayad.length === 16 ? 'sayad' : 'non_sayad';
    return {
      id: Number(c.id) || idx + 1,
      student_id: stId,
      student_name: c.student_name || stObj?.name || 'دانش‌آموز',
      school_id: scId,
      school_name: schoolMap.get(scId) || c.school_name || 'مدرسه',
      amount: num(c.amount),
      sayad_id: sayad,
      cheque_number: c.cheque_number || undefined,
      due_date: dateFromExcelSerial(c.due_date) || todayGregorian(),
      issue_date: dateFromExcelSerial(c.date) || todayGregorian(),
      note: c.description || '',
      status: c.status || 'pending',
      bank_name: c.bank_name || undefined,
      cheque_type: cType,
      cheque_purpose: (c.cheque_purpose || undefined) as Cheque['cheque_purpose'],
      issuer_name: c.issuer_name || undefined,
      in_favor_confirmed: truthy(c.in_favor_confirmed),
      received_confirmed: truthy(c.received_confirmed),
      attachment_url: c.image_url || c.attachment_url || undefined,
      collection_status: (['on_account', 'cleared', 'not_cleared', 'returned'].includes(String(c.collection_status)) ? String(c.collection_status) : '') as Cheque['collection_status'],
      return_date: dateFromExcelSerial(c.return_date) || undefined,
      return_reason: c.return_reason ? String(c.return_reason) : undefined,
      return_reversed: truthy(c.return_reversed),
      created_by: c.created_by === undefined || c.created_by === '' ? undefined : String(c.created_by),
      on_account_date: dateFromExcelSerial(c.on_account_date) || undefined,
      deposit_bank_account_id: Number(c.deposit_bank_account_id) || undefined,
      cleared_date: dateFromExcelSerial(c.cleared_date) || undefined,
      bank_reconciled: truthy(c.bank_reconciled),
      tuition_id: Number(c.tuition_id) || undefined,
    };
  });

  const managers: User[] = rawManagers.map((m: any, idx: number) => {
    const parsedSchoolIds = String(m.school_id || '')
      .split(/[;,،；]/)
      .map((v) => Number(v.trim()))
      .filter((v) => Number.isFinite(v) && v > 0);
    const primarySchoolId = parsedSchoolIds[0] || undefined;
    const schoolNames = parsedSchoolIds.map((sid) => schoolMap.get(sid)).filter(Boolean);
    return {
      id: Number(m.id) || idx + 1,
      name: m.name || 'مدیر',
      username: m.username || `user_${idx + 1}`,
      role: String(m.role || '').toLowerCase() === 'senior' || String(m.role || '').toLowerCase() === 'admin' ? 'senior' : 'manager',
      school_id: primarySchoolId,
      school_ids: parsedSchoolIds,
      school_name: schoolNames.length ? schoolNames.join('، ') : (primarySchoolId ? schoolMap.get(primarySchoolId) : undefined),
      active: m.active !== false && String(m.active) !== 'false',
      petty_cash_card: String(m.petty_cash_card || ''),
      petty_cash_bank: String(m.petty_cash_bank || ''),
      petty_cash_shaba: String(m.petty_cash_shaba || ''),
      petty_cash_limit: Number(m.petty_cash_limit || 0),
      petty_cash_balance: Number(m.petty_cash_balance || 0),
    };
  });

  return {
    success: true,
    failedParts: [...failedParts.map((o) => o.key), ...notRequestedKeys],
    partialError: partialError && diagnostics.length ? `${partialError} [${diagnostics.join(' | ')}]` : partialError,
    students,
    schools,
    transactions,
    cheques,
    categories: Array.isArray(rawData.categories) ? rawData.categories.map((x: any) => ({ id: String(x.id), name: String(x.name || ''), active: x.active !== false && String(x.active) !== 'false' })).filter((x: ExpenseCategory) => x.name) : [],
    managers,
    bankTransactions: (() => {
      const txById = new Map<number, Transaction>();
      const txByBankId = new Map<number, Transaction>();
      transactions.forEach((t) => {
        txById.set(t.id, t);
        if (t.bank_transaction_id) txByBankId.set(Number(t.bank_transaction_id), t);
      });
      const mapped = rawBank.map((b: any, idx: number) => {
        const bid = Number(b.id) || idx + 1;
        const matchedTxId = b.matched_transaction_id
          ? (ledgerToAppId.get(String(b.matched_transaction_id)) ?? (Number(b.matched_app_transaction_id) || (200000000 + Number(b.matched_transaction_id))))
          : undefined;
        const linkedTx = (matchedTxId ? txById.get(matchedTxId) : undefined) || txByBankId.get(bid);
        const bSchoolId = Number(b.school_id) || Number(linkedTx?.school_id) || 0;
        const assignedStudentId = b.assigned_student_id ? Number(b.assigned_student_id) : linkedTx?.student_id;
        const assignedStudentName = b.assigned_student_name || linkedTx?.student_name || undefined;
        let assignedPurpose = String(b.assigned_purpose || '').trim();
        if (!assignedPurpose && linkedTx) {
          if (assignedStudentName) assignedPurpose = `شهریه دانش‌آموز: ${assignedStudentName}`;
          else if (linkedTx.kind === 'هزینه') {
            assignedPurpose = linkedTx.expense_category_name
              ? (linkedTx.description && linkedTx.description !== linkedTx.expense_category_name ? `${linkedTx.expense_category_name} — ${linkedTx.description}` : linkedTx.expense_category_name)
              : (linkedTx.description || 'هزینه');
          } else if (linkedTx.description) {
            assignedPurpose = linkedTx.description;
          }
        }
        const isMatched = truthy(b.matched) || truthy(b.reconciled);
        if (isMatched && linkedTx && Number(linkedTx.amount) === parseSheetAmount(b.amount)) {
          linkedTx.reconciled = true;
          if (!linkedTx.bank_transaction_id) linkedTx.bank_transaction_id = bid;
        }
        return {
          id: bid, date: dateFromExcelSerial(b.date) || todayGregorian(),
          school_id: bSchoolId, school_name: bSchoolId ? schoolMap.get(bSchoolId) : undefined,
          amount: parseSheetAmount(b.amount),
          tracking_code: String(b.tracking_code || ''), bank_account: String(b.bank_account || ''),
          description: String(b.description || ''), reconciled: isMatched,
          matched_transaction_id: matchedTxId ?? (isMatched ? linkedTx?.id : undefined),
          direction: (b.direction || 'unknown') as BankTransaction['direction'],
          balance: b.balance !== '' && b.balance !== undefined && b.balance !== null ? Number(b.balance) : undefined,
          card_number: b.card_number || undefined,
          source_card_number: b.source_card_number || undefined,
          destination_card_number: b.destination_card_number || undefined,
          terminal_number: b.terminal_number || undefined,
          reference_number: b.reference_number || undefined,
          pos_reference_code: b.pos_reference_code || undefined,
          fee_amount: b.fee_amount !== '' && b.fee_amount !== undefined && b.fee_amount !== null ? Number(b.fee_amount) : undefined,
          account_suffix: b.account_suffix || undefined,
          transaction_time: b.transaction_time || undefined,
          settlement_date: b.settlement_date || undefined,
          assigned_student_id: assignedStudentId,
          assigned_student_name: assignedStudentName,
          assigned_purpose: assignedPurpose || undefined,
        };
      });
      // Strip orphaned duplicate bank_transaction_id from unreconciled transactions when that bank row is already confirmed matched to another transaction.
      const bankById = new Map<number, BankTransaction>();
      mapped.forEach((b: BankTransaction) => bankById.set(Number(b.id), b));
      transactions.forEach((t) => {
        if (!t.reconciled && t.bank_transaction_id) {
          const b = bankById.get(Number(t.bank_transaction_id));
          if (b && b.reconciled && b.matched_transaction_id && Number(b.matched_transaction_id) !== Number(t.id)) {
            t.bank_transaction_id = undefined;
          }
        }
      });
      return mapped;
    })(),
    messages: (Array.isArray(rawData.messages) ? rawData.messages : []).map((m: any) => ({
      id: String(m.id), message: String(m.message || ''), created_at: String(m.created_at || ''), author_name: String(m.author_name || ''),
    })).filter((m: SeniorMessage) => m.message),
    staffWorkLogs: (Array.isArray(rawData.staffWorkLogs) ? rawData.staffWorkLogs : []).map((w: any) => ({
      id: Number(w.id), staff_id: Number(w.staff_id), staff_name: String(w.staff_name || ''), school_id: Number(w.school_id),
      school_name: w.school_name || schoolMap.get(Number(w.school_id)), month_name: String(w.month_name || ''),
      work_hours: Number(w.work_hours || 0), overtime_hours: Number(w.overtime_hours || 0), sessions_count: Number(w.sessions_count || 0),
      absent_hours: Number(w.absent_hours || 0),
      leave_paid_hours: Number(w.leave_paid_hours || 0),
      leave_unpaid_hours: Number(w.leave_unpaid_hours || 0),
      seniority_monthly_amount: Number(w.seniority_monthly_amount || 0),
      recorded_by: String(w.recorded_by || ''), date: String(w.date || ''), notes: String(w.notes || ''),
    })),
    payroll: (Array.isArray(rawData.payroll) ? rawData.payroll : []).map((p: any) => ({
      id: Number(p.id), staff_id: Number(p.staff_id), staff_name: String(p.staff_name || ''), school_id: Number(p.school_id),
      school_name: p.school_name || schoolMap.get(Number(p.school_id)), month_name: String(p.month_name || ''),
      payment_type: (p.payment_type || 'salary') as PayrollPayment['payment_type'],
      gross_amount: Number(p.gross_amount || 0), insurance_deduction: Number(p.insurance_deduction || 0), net_paid_amount: Number(p.net_paid_amount || 0),
      payment_date: String(p.payment_date || ''), tracking_code: String(p.tracking_code || ''), source: (p.source === 'own' ? 'own' : 'bank') as PayrollPayment['source'],
      attachment_url: p.attachment_url || p.image_url || undefined, notes: String(p.notes || ''), created_at: String(p.created_at || ''),
    })),
    bankAccounts: (Array.isArray(rawData.bankAccounts) ? rawData.bankAccounts : []).map((a: any) => ({
      id: Number(a.id), name: String(a.name || ''), bank_name: String(a.bank_name || ''), branch_name: a.branch_name || undefined,
      account_number: String(a.account_number || ''), card_number: a.card_number || undefined, sheba_number: a.sheba_number || undefined,
      school_id: Number(a.school_id), school_name: a.school_name || schoolMap.get(Number(a.school_id)),
      pos_terminal_number: a.pos_terminal_number || undefined, kol_code: String(a.kol_code || '10'), moeen_code: String(a.moeen_code || ''),
      tafsili_code: a.tafsili_code || undefined, initial_balance: Number(a.initial_balance || 0), is_active: a.is_active !== false && String(a.is_active) !== 'false',
      notes: a.notes || undefined, created_at: a.created_at || undefined,
    })),
    activityLogs: Array.isArray(rawData.activityLogs) ? rawData.activityLogs : undefined,
    claimSettlements: Array.isArray(rawData.claimSettlements)
      ? rawData.claimSettlements.map((cs: any): ClaimSettlement => ({
          id: cs.id,
          date: dateFromExcelSerial(cs.date) || String(cs.date || ''),
          school_id: cs.school_id !== '' && cs.school_id !== undefined ? cs.school_id : undefined,
          manager_id: cs.manager_id,
          manager_name: cs.manager_name ? String(cs.manager_name) : undefined,
          amount: parseSheetAmount(cs.amount),
          tracking_code: cs.tracking_code ? String(cs.tracking_code) : undefined,
          expense_ids: Array.isArray(cs.expense_ids)
            ? cs.expense_ids.map((x: any) => String(x).trim()).filter(Boolean)
            : String(cs.expense_ids || '').split(',').map((x) => x.trim()).filter(Boolean),
          note: cs.note ? String(cs.note) : undefined,
          transaction_id: cs.transaction_id !== undefined && cs.transaction_id !== '' ? Number(cs.transaction_id) : undefined,
          bank_transaction_id: cs.bank_transaction_id !== undefined && cs.bank_transaction_id !== '' ? Number(cs.bank_transaction_id) : undefined,
          reconciled: cs.reconciled !== undefined ? truthy(cs.reconciled) : undefined,
          attachment_url: cs.attachment_url || cs.image_url || undefined,
        }))
      : undefined,
    smsLogs: Array.isArray(rawData.smsLogs)
      ? rawData.smsLogs
          .filter((r: any) => String(r.kind || 'tuition') !== 'announcement')
          .map((r: any): SmsLog => ({
            id: String(r.id || ''),
            kind: String(r.kind || '') === 'staff' ? 'staff' : 'tuition',
            student_id: Number(r.student_id) || 0,
            student_name: String(r.student_name || (String(r.kind || '') === 'staff' ? 'همکار' : 'دانش‌آموز')),
            school_id: Number(r.school_id) || undefined,
            school_name: String(r.school_name || '') || (Number(r.school_id) ? schoolMap.get(Number(r.school_id)) : undefined),
            grade: r.grade ? String(r.grade) : undefined,
            recipient: r.recipient === 'mother' || r.recipient === 'father' ? r.recipient : undefined,
            phone: String(r.phone || ''),
            amount: Number(r.amount || 0),
            overdue_days: Number(r.overdue_days || 0),
            message: String(r.message || ''),
            sent_at: String(r.sent_at || r.created_at || ''),
            sent_by: r.sent_by ? String(r.sent_by) : undefined,
            sent_by_id: r.sent_by_id ? Number(r.sent_by_id) : undefined,
            status: r.status === 'failed' ? 'failed' : r.status === 'delivered' ? 'delivered' : 'sent',
            error: r.error ? String(r.error) : undefined,
          }))
          .filter((r: SmsLog) => !!r.id)
      : undefined,
    announcementSmsLogs: Array.isArray(rawData.smsLogs)
      ? rawData.smsLogs
          .filter((r: any) => String(r.kind || '') === 'announcement')
          .map((r: any): AnnouncementSmsLog => ({
            id: String(r.id || ''),
            campaign: String(r.message || ''),
            phone: String(r.phone || ''),
            student_name: String(r.student_name || ''),
            school_id: Number(r.school_id) || undefined,
            school_name: String(r.school_name || '') || (Number(r.school_id) ? (schoolMap.get(Number(r.school_id)) || '') : ''),
            grade: String(r.grade || ''),
            recipient: r.recipient === 'father' ? 'father' : 'mother',
            status: r.status === 'failed' ? 'failed' : 'accepted',
            error: r.error ? String(r.error) : undefined,
            sent_at: String(r.sent_at || r.created_at || ''),
            sent_by: String(r.sent_by || ''),
            sent_by_id: r.sent_by_id ? Number(r.sent_by_id) : undefined,
          }))
          .filter((r: AnnouncementSmsLog) => !!r.id)
      : undefined,
    staff: rawStaff.map((st: any, idx: number) => {
      const isAll = truthy(st.is_all_schools) || String(st.school_id || '').trim().toLowerCase() === 'all';
      const parsedIds = Array.from(
        new Set([
          ...parseSchoolIdList(st.school_ids),
          ...parseSchoolIdList(st.school_id),
        ])
      );
      const primarySchoolId = parsedIds[0] || Number(st.school_id) || 1;
      const finalIds = isAll
        ? (schools.length ? schools.map((s) => s.id) : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11])
        : (parsedIds.length ? parsedIds : [primarySchoolId]);
      const resolvedNames = isAll
        ? ['در کل مجموعه']
        : finalIds.map((sid) => schoolMap.get(sid) || `مدرسه ${sid}`);
      let nid = String(st.national_id || '').trim();
      if (nid.length > 0 && nid.length < 10 && /^\d+$/.test(nid)) nid = nid.padStart(10, '0');
      let phone = String(st.phone || '').trim();
      if (/^9\d{9}$/.test(phone)) phone = '0' + phone;
      return {
        id: Number(st.id) || idx + 1,
        school_id: primarySchoolId,
        school_ids: finalIds,
        school_name: isAll ? 'در کل مجموعه' : (resolvedNames.join('، ') || st.school_name || schoolMap.get(primarySchoolId) || 'مدرسه'),
        school_names: resolvedNames,
        is_all_schools: isAll,
        photo_url: String(st.photo_url || st.image_url || '').trim() || undefined,
        name: String(st.name || '').trim(),
        father_name: String(st.father_name || '').trim() || undefined,
        national_id: nid,
        birth_date: String(st.birth_date || '').trim() || undefined,
        id_number: String(st.id_number || '').trim() || undefined,
        personnel_code: String(st.personnel_code || '').trim() || undefined,
        marital_status: String(st.marital_status || '').trim() || undefined,
        spouse_alive: String(st.spouse_alive || '').trim() || undefined,
        children_count: st.children_count !== '' && st.children_count !== undefined ? Number(st.children_count || 0) : undefined,
        unmarried_daughters: st.unmarried_daughters !== '' && st.unmarried_daughters !== undefined ? Number(st.unmarried_daughters || 0) : undefined,
        under18_sons: st.under18_sons !== '' && st.under18_sons !== undefined ? Number(st.under18_sons || 0) : undefined,
        education_degree: String(st.education_degree || '').trim() || undefined,
        education_field: String(st.education_field || '').trim() || undefined,
        experience_years: String(st.experience_years || '').trim() || undefined,
        hire_year: st.hire_year !== '' && st.hire_year !== undefined && Number(st.hire_year) > 0 ? Number(st.hire_year) : undefined,
        seniority_monthly_amount: st.seniority_monthly_amount !== '' && st.seniority_monthly_amount !== undefined ? Number(st.seniority_monthly_amount || 0) : undefined,
        weekly_hours: String(st.weekly_hours || '').trim() || undefined,
        teaching_grade: String(st.teaching_grade || '').trim() || undefined,
        student_count: String(st.student_count || '').trim() || undefined,
        private_teaching: String(st.private_teaching || '').trim() || undefined,
        phone,
        home_phone: String(st.home_phone || '').trim() || undefined,
        eitaa_phone: String(st.eitaa_phone || '').trim() || undefined,
        shad_phone: String(st.shad_phone || '').trim() || undefined,
        address: String(st.address || '').trim() || undefined,
        role_title: String(st.role_title || 'آموزگار'),
        contract_type: (['hourly', 'monthly', 'session'].includes(String(st.contract_type)) ? String(st.contract_type) : 'hourly') as StaffMember['contract_type'],
        hourly_rate: Number(st.hourly_rate || 0),
        base_salary: Number(st.base_salary || 0),
        insurance_employer_share: Number(st.insurance_employer_share || 0),
        insurance_employee_share: Number(st.insurance_employee_share || 0),
        bank_card_or_sheba: String(st.bank_card_or_sheba || ''),
        bank_account_number: String(st.bank_account_number || '').trim() || undefined,
        sheba_number: String(st.sheba_number || '').trim() || undefined,
        total_insurance_years: String(st.total_insurance_years || '').trim() || undefined,
        quran_school_insurance_years: String(st.quran_school_insurance_years || '').trim() || undefined,
        insurance_code: String(st.insurance_code || '').trim() || undefined,
        kol_code: String(st.kol_code || ''),
        moeen_code: String(st.moeen_code || ''),
        tafsili_code: String(st.tafsili_code || ''),
        active: st.active !== false && String(st.active) !== 'false',
        created_at: String(st.created_at || ''),
        updated_at: String(st.updated_at || '') || undefined,
      };
    }).filter((st: StaffMember) => st.name && st.active),
    stats: {
      studentsCount: students.length,
      transactionsCount: transactions.length,
      chequesCount: cheques.length,
      expensesCount: rawExpenses.length,
    },
  };
};

/**
 * Universal direct Google Sheet sync (Zero OAuth, zero Firebase, 100% automatic)
 * Tries:
 * 1. Google Apps Script Web App (Connected directly to s.mehdi.golzari@gmail.com sheet)
 * 2. Direct XLSX download from Google Docs export URL
 * 3. Local Vite / server proxy (/api/sync-sheet)
 * 4. Google Sheets GViz CSV queries
 */
export const loadDataFromPublicGoogleSheet = async (
  spreadsheetInput: string = DEFAULT_SPREADSHEET_ID,
  options: { skipAppsScript?: boolean } = {}
): Promise<SheetLoadResult & { staff: StaffMember[] }> => {
  // Strategy 1: Primary - Google Apps Script Web App (Live authoritative data for s.mehdi.golzari@gmail.com)
  // The caller passes skipAppsScript when it has just tried this and failed: repeating it only doubles the wait.
  if (!options.skipAppsScript) {
    try {
      const gasResult = await loadDataFromAppsScript(DEFAULT_WEBAPP_URL);
      if (gasResult && gasResult.success) {
        return gasResult;
      }
    } catch (e) {
      console.warn('Strategy 1 (Apps Script live backend) notice:', e);
    }
  }

  // Every request below is time-limited so a weak connection can never hang the sync.
  const fetchLimited = async (url: string, ms = 20000): Promise<Response> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ms);
    try {
      return await fetch(url, { signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
  };

  const spreadsheetId = extractSpreadsheetId(spreadsheetInput);

  // Strategy 2: Direct XLSX export from Google Docs
  try {
    const exportUrl = `https://docs.google.com/spreadsheets/d/${spreadsheetId}/export?format=xlsx`;
    const response = await fetchLimited(exportUrl, 30000);
    if (response.ok) {
      const buffer = await response.arrayBuffer();
      const wb = XLSX.read(new Uint8Array(buffer), { type: 'array' });
      const parsed = parseExcelWorkbook(wb);
      return parsed;
    }
  } catch (e) {
    console.warn('Strategy 2 (Direct XLSX export) notice:', e);
  }

  // Strategy 3: Local Vite / server proxy (/api/sync-sheet)
  try {
    const proxyUrl = `/api/sync-sheet?id=${encodeURIComponent(spreadsheetId)}`;
    const response = await fetchLimited(proxyUrl, 15000);
    if (response.ok) {
      const buffer = await response.arrayBuffer();
      const wb = XLSX.read(new Uint8Array(buffer), { type: 'array' });
      return parseExcelWorkbook(wb);
    }
  } catch (e) {
    console.warn('Strategy 3 (Proxy) notice:', e);
  }

  // Strategy 4: Fallback individual GViz CSVs
  const sheetNames = ['Students', 'Schools', 'Tuition', 'Expenses', 'Cheques', 'Staff', 'Managers', 'ExpenseCategories'];
  const wb = XLSX.utils.book_new();

  for (const name of sheetNames) {
    try {
      const csvUrl = `https://docs.google.com/spreadsheets/d/${spreadsheetId}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(name)}`;
      const res = await fetchLimited(csvUrl, 15000);
      if (res.ok) {
        const csvText = await res.text();
        const ws = XLSX.read(csvText, { type: 'string' }).Sheets['Sheet1'];
        if (ws) {
          XLSX.utils.book_append_sheet(wb, ws, name);
        }
      }
    } catch (err) {
      console.warn(`Could not fetch sheet ${name}:`, err);
      break; // a network failure/timeout will repeat for every remaining sheet
    }
  }

  if (wb.SheetNames.length > 0) {
    return parseExcelWorkbook(wb);
  }

  throw new Error('عدم امکان برقراری ارتباط با شیت گوگل. لطفاً اتصال اینترنت خود را بررسی فرمایید.');
};

export const apiClaimSettlements = async (): Promise<ClaimSettlement[] | null> => {
  const res = await postToAppsScript({ action: 'claim_settlements' });
  return res.success && Array.isArray(res.data) ? (res.data as ClaimSettlement[]) : null;
};

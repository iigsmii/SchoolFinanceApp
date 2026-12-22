import React, { createContext, useContext, useState, useEffect, useRef, useMemo, useSyncExternalStore } from 'react';
import {
  User,
  School,
  Student,
  Transaction,
  Cheque,
  ExpenseCategory,
  BankTransaction,
  SeniorMessage,
  ActivityLog,
  ScreenType,
  SmsLog,
  SmsConfig,
  AnnouncementSmsLog,
  StaffMember,
  StaffWorkLog,
  PayrollPayment,
  BankAccount,
  ManagerFeedback,
  ClaimSettlement,
} from '../types';
import { normalizeSmsPhone } from '../services/nativeSms';
import {
  INITIAL_SCHOOLS,
  INITIAL_USERS,
  INITIAL_CATEGORIES,
  INITIAL_STUDENTS,
  INITIAL_TRANSACTIONS,
  INITIAL_CHEQUES,
  INITIAL_BANK_TRANSACTIONS,
  INITIAL_MESSAGES,
  INITIAL_ACTIVITY_LOGS,
  INITIAL_SMS_LOGS,
  INITIAL_STAFF,
  INITIAL_WORK_LOGS,
  INITIAL_PAYROLL,
  INITIAL_BANK_ACCOUNTS,
  INITIAL_FEEDBACKS,
} from '../data/initialData';
import { buildParsianCode, setSchoolRegistry } from '../utils/parsian';
import {
  bankMatchesTxCode,
  bankRowCodes,
  buildTerminalRegistry,
  CODE_MATCH_DAYS,
  extractBankCodes,
  findPettyCard,
  isBankEligibleTransaction,
  isBankFeeRow,
  isFeeExpenseTx,
  isOutgoingKind,
  isShaparakAggregateRow,
  normalizeBankText,
  normalizeTerminal,
  ownerOfRow,
  rowBelongsToAccount,
  safeDayDiff,
  sameBankCode,
  STRONG_CODE_MATCH_DAYS,
  txSchoolIds,
  WIDE_CODE_MATCH_DAYS,
  type AutoMatch,
} from '../utils/bankReconcile';
import {
  addUnlinkedAutoExclude,
  isAutoExcludedBank,
  isAutoExcludedTx,
  loadUnlinkedAutoExclude,
  removeUnlinkedAutoExclude,
  type UnlinkedAutoExclude,
} from '../utils/unlinkedBankExclude';
import { canDeleteTransaction } from '../utils/transactionPermissions';
import { jalaliFromGregorian, todayGregorian, todayJalali, latinDigits } from '../utils/jalali';
import {
  computeStaffPayroll,
  getStaffSchoolIds,
  mergeServerWins,
  parseSchoolIdList,
  type StaffPayrollSummary,
  userAssignedSchoolIds,
} from '../utils/staffHelpers';
import { buildTuitionBalanceIndex, calculateStudentOverdue, DEFAULT_SMS_TEMPLATE, formatSmsTemplate } from '../utils/debt';
import { hasCompleteSyncArray, isReviewStatus, remapPairReferences, withTransactionAmount } from '../utils/syncReconciliation';
import {
  DEFAULT_SPREADSHEET_ID,
  DEFAULT_WEBAPP_URL,
  OWNER_EMAIL,
  loadDataFromAppsScript,
  fetchSyncStamp,
  loadDataFromExcelFile,
  loadDataFromPublicGoogleSheet,
  classifyFetchError,
  NET_MESSAGES,
  type NetErrorKind,
  extractSpreadsheetId,
  apiLogin,
  postToAppsScript,
  buildStudentPayload,
  buildTuitionPayload,
  buildExpensePayload,
  buildChequePayload,
  buildPettyIncomePayload,
  buildComplexContributionPayload,
  buildReviewPayload,
  txRowRef,
  buildManagerPayload,
  buildSchoolPayload,
  buildStaffPayload,
  buildBankAccountPayload,
  buildWorkLogPayload,
  buildPayrollPayload,
  attachmentUploadFields,
  isDataUrl,
  apiClaimSettlements,
} from '../services/googleSheets';
import {
  enqueue,
  loadOutbox,
  outboxSnapshot,
  subscribeOutbox,
  rewriteOutbox,
  dismissEntry,
  clearReviewedEntry,
  retryFailedEntries,
  retryEntry,
  drainOutbox,
  OUTBOX_BATCH_SIZE,
  bindUnownedEntriesToAccount,
  reorderOutboxEntries,
  type OutboxEntry,
  type OutboxEntity,
  type DrainResult,
} from '../services/outbox';
import { idbGet, idbSet, idbAvailable } from '../services/idb';
import {
  NOOR2_SIDA_ASSET_PATH,
  NOOR2_SIDA_SYNC_VERSION,
  normalizeSidaDigits,
  parseCsvMatrix,
  parseSidaStudents,
  type ImportedStudentDraft,
} from '../utils/sidaImport';
import { enableBackgroundAlerts, disableBackgroundAlerts } from '../services/backgroundAlerts';
import { primeAttachmentCache, stripInlineImages } from '../services/attachments';
import {
  playSuccessSound,
  playTransactionSound,
  playAlertSound,
  isSoundEnabled,
  setSoundEnabled as persistSoundEnabled,
} from '../utils/soundEffects';
import {
  hasOfflineCredential,
  saveOfflineCredential,
  verifyOfflineCredential,
  removeOfflineCredential,
} from '../utils/offlineAuth';
import {
  isBiometricEnabled,
  setBiometricEnabledPref,
  syncBiometricProfileOnPasswordLogin,
  verifyBiometricLogin,
} from '../utils/biometricAuth';

export interface BankUploadReport {
  at: number;
  added: number;
  skippedDuplicates: number;
  feesSkippedDuplicate: number;
  /** Lines already stored whose date/time/settlement the import corrected in place. */
  updated: number;
  /** Lines rejected because they had no believable date. */
  invalidDate: number;
}

interface AppContextType {
  // Official Signature
  managerSignature: string | null;
  setManagerSignature: (sig: string | null) => void;

  // Sound effects
  soundEnabled: boolean;
  setSoundEnabled: (en: boolean) => void;

  currentUser: User | null;
  setCurrentUser: (u: User | null) => void;
  currentScreen: ScreenType;
  setCurrentScreen: (s: ScreenType) => void;
  dashboardHubTab: 'finance' | 'bank' | 'people' | 'admin';
  setDashboardHubTab: (tab: 'finance' | 'bank' | 'people' | 'admin') => void;
  themeIndex: number;
  setThemeIndex: (idx: number) => void;
  fontScale: number;
  setFontScale: (scale: number) => void;
  accentColor: string;

  schools: School[];
  users: User[];
  students: Student[];
  transactions: Transaction[];
  cheques: Cheque[];
  categories: ExpenseCategory[];
  bankTransactions: BankTransaction[];
  seniorMessages: SeniorMessage[];
  activityLogs: ActivityLog[];
  feedbacks: ManagerFeedback[];
  addFeedback: (fb: Omit<ManagerFeedback, 'id' | 'tracking_code' | 'created_at' | 'created_at_jalali' | 'status'>) => ManagerFeedback;
  updateFeedbackStatus: (id: string, status: ManagerFeedback['status'], reply?: string) => void;
  deleteFeedback: (id: string) => void;
  smsLogs: SmsLog[];
  announcementSmsLogs: AnnouncementSmsLog[];
  smsConfig: SmsConfig;
  setSmsConfig: (cfg: Partial<SmsConfig>) => void;
  autoSmsEnabled: boolean;
  setAutoSmsEnabled: (enabled: boolean) => void;
  smsTemplate: string;
  setSmsTemplate: (t: string) => void;
  recordSmsLog: (entry: {
    kind?: 'tuition' | 'announcement' | 'staff';
    student_id?: number;
    student_name: string;
    school_id?: number;
    school_name?: string;
    grade?: string;
    recipient?: 'mother' | 'father';
    phone: string;
    amount?: number;
    overdue_days?: number;
    message: string;
    status: 'sent' | 'accepted' | 'delivered' | 'failed';
    error?: string;
  }) => SmsLog;
  sendSmsReminder: (studentId: number, customMessage?: string, targetPhone?: string, recipient?: 'mother' | 'father') => { success: boolean; message: string; log: SmsLog };
  sendBatchSmsReminders: (studentIds?: number[]) => { sentCount: number; failedCount: number };
  clearSmsLogs: (kind?: 'tuition' | 'announcement' | 'staff') => void;
  clearAnnouncementSmsLogs: () => void;

  // Google Sheets & Cloud Connection
  googleUser: any;
  googleAccessToken: string | null;
  isConnectedToGoogleSheets: boolean;
  spreadsheetId: string;
  setSpreadsheetId: (id: string) => void;
  webAppUrl: string;
  setWebAppUrl: (url: string) => void;
  syncStatus: 'idle' | 'syncing' | 'synced' | 'error';
  syncError: string | null;
  lastSyncTime: string | null;
  connectWithGoogle: () => Promise<boolean>;
  disconnectGoogle: () => Promise<void>;
  syncWithGoogleSheets: (targetSheetId?: string) => Promise<boolean>;
  /** تازه‌سازی سریع فقط بانک و حساب‌های بانکی (بدون همگام‌سازی کامل)؛ هنگام باز شدن صفحه‌های بانک صدا زده می‌شود. */
  refreshBankData: (opts?: { force?: boolean }) => Promise<boolean>;
  refreshStaffData: (opts?: { force?: boolean }) => Promise<boolean>;
  claimSettlements: ClaimSettlement[];
  refreshClaimSettlements: (opts?: { force?: boolean }) => Promise<boolean>;
  pendingSyncCount: number;
  outboxEntries: OutboxEntry[];
  reorderMyOutbox: (orderedKeys: string[]) => Promise<boolean>;
  removeMyOutboxEntry: (key: string, forceReviewed?: boolean) => Promise<boolean>;
  failedSyncItems: Array<{ key: string; action: string; label: string; error: string; needs_review?: boolean; payload?: Record<string, any>; entity?: OutboxEntity }>;
  retryFailedSync: () => void;
  retryFailedSyncOne: (key: string) => void;
  dismissFailedSync: (key: string, forceReviewed?: boolean) => void;
  syncStats: { studentsCount: number; transactionsCount: number; chequesCount: number; expensesCount: number } | null;

  // Student ops
  addStudent: (data: Omit<Student, 'id' | 'parsian_code'>) => Student;
  updateStudent: (id: number, data: Partial<Student>) => void;
  deleteStudent: (id: number) => void;
  withdrawStudent: (id: number) => void;
  importStudents: (
    newStudents: Array<Omit<Student, 'id' | 'parsian_code'>>,
    options?: { mode?: 'upsert' | 'skip' }
  ) => Promise<{ added: number; updated: number; skipped: number; invalid: number }>;
  syncNoor2Students: (force?: boolean) => Promise<{ added: number; updated: number; skipped: number; total: number }>;

  // Tuition & Transactions ops
  addTuitionDebt: (data: { student_id: number; amount: number; date: string; description: string; school_id?: number; debt_item_type?: Transaction['debt_item_type']; installment_index?: number; total_installments?: number }) => Transaction;
  addTuitionDiscount: (data: { student_id: number; amount: number; date: string; description: string; discount_reason: string; school_id?: number; attachment_url?: string }) => Transaction;
  addTuitionPayment: (data: {
    student_id: number;
    amount: number;
    date: string;
    description: string;
    payment_method: string;
    tracking_code?: string;
    pos_terminal_number?: string;
    bank_transaction_id?: number;
    school_id?: number;
    cheque_data?: {
      sayad_id?: string;
      due_date: string;
      in_favor_school: boolean;
      bank_name?: string;
      cheque_type?: 'sayad' | 'non_sayad' | 'gharzolhasane' | 'guarantee';
      cheque_number?: string;
      issuer_name?: string;
    };
    attachment_url?: string;
  }) => Transaction | undefined;
  addBulkDebt: (data: { student_ids: number[]; amount: number; date: string; description: string; school_id: number }) => number;
  deleteTransaction: (id: number) => void;
  unlinkAndDeleteTransaction: (id: number, bankId?: number) => void;
  updateTransaction: (id: number, data: Partial<Transaction>) => void;
  approveTransaction: (id: number) => Promise<boolean>;
  rejectTransaction: (id: number, reason?: string) => Promise<boolean>;

  // Expense ops
  addExpense: (data: {
    category_id: string;
    category_name?: string;
    amount: number;
    date: string;
    tracking_code: string;
    payment_source: string;
    comment: string;
    school_id?: number;
    attachment_url?: string;
    petty_cash_card?: string;
    linked_account_name?: string;
    bank_transaction_id?: number;
  }) => Transaction;
  addPettyCashIncome: (data: { amount: number; date: string; tracking_code: string; comment: string; school_id: number; card: string; linked_account_name: string; bank_transaction_id: number }) => Transaction;
  addComplexContribution: (data: {
    amount: number;
    date: string;
    school_id: number;
    donor_name?: string;
    payment_method: string;
    tracking_code?: string;
    description: string;
    attachment_url?: string;
    bank_transaction_id?: number;
    linked_account_name?: string;
  }) => Transaction;
  deleteExpense: (id: number) => void;
  updateExpense: (id: number, data: Partial<Transaction>) => void;
  addCategory: (name: string) => void;
  toggleCategory: (id: string, active: boolean) => void;

  // Cheque ops
  reviewCheque: (id: number, action: 'receive' | 'favor' | 'reject') => { success: boolean; status: string; message: string };
  /** سرحساب‌کردن چک، تأیید وصول یا عدم وصول در سررسید (فقط مدیر ارشد؛ مستقیم روی سرور انجام می‌شود). */
  returnCheque: (id: number, opts?: { date?: string; reason?: string }) => Promise<{ success: boolean; message: string }>;
  chequeCollection: (id: number, step: 'on_account' | 'undo_on_account' | 'cleared' | 'not_cleared', opts?: { bank_account_id?: number; date?: string }) => Promise<{ success: boolean; message: string }>;
  addDirectCheque: (cheque: Omit<Cheque, 'id'>) => Cheque;
  deleteCheque: (id: number) => void;
  updateCheque: (id: number, data: Partial<Cheque>) => void;

  // Offline & Public Sheet import
  loadOfflineExcel: (file: File) => Promise<boolean>;
  loadPublicSheet: (spreadsheetId?: string) => Promise<boolean>;

  // Navigation & Hardware Back History
  screenHistory: ScreenType[];
  goBack: () => void;
  showExitModal: boolean;
  setShowExitModal: (show: boolean) => void;

  // Bank reconciliation ops
  reconcileBank: (opts?: { feeSchoolId?: number; silent?: boolean }) => { matched: number; unmatched: number };
  applyBulkBankMatches: (matches: AutoMatch[], opts?: { feeSchoolId?: number; skipQueue?: boolean }) => number;
  manualReviewTransaction: (id: number, approve: boolean, note?: string) => void;
  importBankTransactions: (txs: Array<Omit<BankTransaction, 'id' | 'reconciled'> & { reconciled?: boolean }>, opts?: { feeSchoolId?: number }) => number;
  /** Server's answer to the last bank_upload: how many rows it stored and how many it skipped as already imported. */
  bankUploadReport: BankUploadReport | null;
  clearImportedBankTransactions: () => void;
  updateBankTransaction: (id: number, data: Partial<BankTransaction>) => void;
  unlinkBankMatch: (bankId: number) => void;

  // Managers & Schools ops
  addManager: (m: Omit<User, 'id'>) => void;
  updateManager: (id: number, m: Partial<User>) => void;
  deleteManager: (id: number) => void;
  addSchool: (s: Omit<School, 'id'>) => void;
  updateSchool: (id: number, s: Partial<School>) => void;
  deleteSchool: (id: number) => void;

  // Bank accounts management
  bankAccounts: BankAccount[];
  addBankAccount: (acc: Omit<BankAccount, 'id'>) => BankAccount;
  updateBankAccount: (id: number, data: Partial<BankAccount>) => void;
  deleteBankAccount: (id: number) => void;

  // Senior message ops
  addSeniorMessage: (msg: string) => void;
  deleteSeniorMessage: (id: string) => void;

  // Student balance calc
  getStudentBalance: (studentId: number) => { balance: number; debt: number; credit: number };

  // Staff & Teachers & Payroll ops
  staffMembers: StaffMember[];
  staffWorkLogs: StaffWorkLog[];
  payrollPayments: PayrollPayment[];
  addStaffMember: (staff: Omit<StaffMember, 'id'>) => StaffMember;
  updateStaffMember: (id: number, staff: Partial<StaffMember>) => void;
  deleteStaffMember: (id: number, scopeSchoolIds?: number[]) => 'deleted' | 'detached';
  pushMissingStaffToSheet?: () => Promise<number>;
  addStaffWorkLog: (log: Omit<StaffWorkLog, 'id'>) => StaffWorkLog;
  deleteStaffWorkLog: (id: number) => void;
  addPayrollPayment: (payment: Omit<PayrollPayment, 'id' | 'created_at'>, options?: { skipExpense?: boolean }) => PayrollPayment;
  deletePayrollPayment: (id: number) => void;
  calculateStaffPayroll: (staffId: number, monthName: string) => StaffPayrollSummary;

  // Auth
  isOfflineSession: boolean;
  biometricEnabled: boolean;
  setBiometricEnabled: (en: boolean) => void;
  login: (
    username: string,
    pass?: string,
    onProgress?: (percent: number, stage: string) => void,
    options?: { offlineOnly?: boolean; signal?: AbortSignal }
  ) => Promise<boolean>;
  loginWithBiometric: (username: string) => Promise<{ ok: boolean; error?: string }>;
  reauthenticateOnline: (password: string) => Promise<{ success: boolean; error?: string; kind?: string }>;
  logout: () => void;
}

const THEME_ACCENTS = [
  '#62205f', // 0: Plum / Original
  '#3f51b5', // 1: Indigo / Blue
  '#7b3082', // 2: Violet / Purple
  '#a85213', // 3: Amber / Saffron
  '#2c6c4b', // 4: Emerald / Green
  '#146a67', // 5: Teal / Dark Green
];

export const DEFAULT_SMS_CONFIG: SmsConfig = {
  sendMethod: 'sim',
  defaultRecipient: 'all',
  provider: 'kavenegar',
  apiKey: '',
  senderNumber: '10008585',
  apiUrl: 'https://api.kavenegar.com/v1/{API_KEY}/sms/send.json',
  patternCode: '',
  enabled: true,
  autoSendOnDebt: false,
  smsTemplate: DEFAULT_SMS_TEMPLATE,
};

const AppContext = createContext<AppContextType | null>(null);

// High-frequency sync progress lives outside AppContext so progress ticks never re-render the whole app tree.
type SyncProgressState = { syncProgress: number; syncStageText: string };
let syncProgressState: SyncProgressState = { syncProgress: 0, syncStageText: '' };
const syncProgressListeners = new Set<() => void>();
const emitSyncProgress = () => {
  syncProgressListeners.forEach((fn) => fn());
};
const setSyncProgress = (pct: number) => {
  if (syncProgressState.syncProgress === pct) return;
  syncProgressState = { ...syncProgressState, syncProgress: pct };
  emitSyncProgress();
};
const setSyncStageText = (text: string) => {
  if (syncProgressState.syncStageText === text) return;
  syncProgressState = { ...syncProgressState, syncStageText: text };
  emitSyncProgress();
};
const subscribeSyncProgress = (fn: () => void) => {
  syncProgressListeners.add(fn);
  return () => { syncProgressListeners.delete(fn); };
};
const getSyncProgressSnapshot = () => syncProgressState;
export const useSyncProgress = (): SyncProgressState =>
  useSyncExternalStore(subscribeSyncProgress, getSyncProgressSnapshot, getSyncProgressSnapshot);

// ───────── Data tables live in IndexedDB, not localStorage ─────────
// localStorage is capped at ~5 MB for the whole app; thousands of bank-statement rows, students and
// transactions exceed it and the save used to fail silently (lists were empty after a restart).
// These tables are kept in memory, mirrored to IndexedDB (debounced) and migrated once from the old
// localStorage copy. AppProvider renders only after they were read, so state starts from stored data.
const DATA_TABLES = [
  'students', 'schools', 'transactions', 'cheques', 'bank_txs', 'bank_accounts', 'categories', 'users',
  'staff_members', 'staff_work_logs', 'payroll_payments', 'claim_settlements', 'senior_msgs', 'manager_feedbacks', 'sms_logs', 'announcement_sms_logs', 'activity_logs',
];
const BIG_KEYS = new Set<string>([...DATA_TABLES, ...DATA_TABLES.map((t) => `synced_ids_${t}`)]);
const bigCache = new Map<string, any>();
const bigTimers = new Map<string, ReturnType<typeof setTimeout>>();
let bigLoaded = false;
let bigUseIdb = true;
const bigIdbKey = (key: string) => `big_${key}`;
const bigReady: Promise<void> = (async () => {
  bigUseIdb = await idbAvailable();
  await Promise.all(Array.from(BIG_KEYS).map(async (key) => {
    try {
      const fromIdb = bigUseIdb ? await idbGet(bigIdbKey(key)) : undefined;
      if (fromIdb !== undefined) {
        bigCache.set(key, fromIdb);
        try { localStorage.removeItem(`school_finance_${key}`); } catch { /* ignore */ }
        return;
      }
      const raw = localStorage.getItem(`school_finance_${key}`);
      if (raw) {
        const v = JSON.parse(raw);
        bigCache.set(key, v);
        // The old copy is only removed after IndexedDB confirmed the write.
        if (bigUseIdb && (await idbSet(bigIdbKey(key), v))) { try { localStorage.removeItem(`school_finance_${key}`); } catch { /* ignore */ } }
      }
    } catch (e) {
      console.warn(`Could not load ${key} from storage`, e);
    }
  }));
  bigLoaded = true;
})();
const flushBig = (key: string) => {
  const t = bigTimers.get(key);
  if (t) { clearTimeout(t); bigTimers.delete(key); }
  void idbSet(bigIdbKey(key), bigCache.get(key)).then((ok) => { if (!ok) console.error(`Failed to save ${key} to IndexedDB`); });
};
if (typeof window !== 'undefined') {
  const flushAll = () => { for (const key of Array.from(bigTimers.keys())) flushBig(key); };
  window.addEventListener('pagehide', flushAll);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushAll(); });
}

function loadFromStorage<T>(key: string, fallback: T): T {
  if (BIG_KEYS.has(key) && bigCache.has(key)) return bigCache.get(key) as T;
  try {
    const item = localStorage.getItem(`school_finance_${key}`);
    return item ? JSON.parse(item) : fallback;
  } catch {
    return fallback;
  }
}

function saveToStorage<T>(key: string, value: T) {
  if (BIG_KEYS.has(key)) {
    // Before the stored copy is loaded, the initial (possibly empty) state must not overwrite it.
    if (!bigLoaded) return;
    bigCache.set(key, value);
    if (bigUseIdb) {
      const old = bigTimers.get(key);
      if (old) clearTimeout(old);
      bigTimers.set(key, setTimeout(() => flushBig(key), 1200));
      return;
    }
    // No IndexedDB on this device: fall back to localStorage below.
  }
  try {
    localStorage.setItem(`school_finance_${key}`, JSON.stringify(value));
  } catch (e) {
    console.error(`Failed to save ${key} to localStorage`, e);
  }
}

/**
 * Field-by-field record comparison. A sync compares thousands of rows, and stringifying every one of
 * them twice froze the UI for a moment after each pull. Like JSON.stringify, it ignores undefined values.
 */
function sameRecord(a: any, b: any): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  let countA = 0;
  for (const k in a) {
    const x = a[k];
    if (x === undefined) continue;
    countA++;
    const y = b[k];
    if (x === y) continue;
    if (x && y && typeof x === 'object' && typeof y === 'object') {
      if (JSON.stringify(x) !== JSON.stringify(y)) return false;
    } else {
      return false;
    }
  }
  let countB = 0;
  for (const k in b) if (b[k] !== undefined) countB++;
  return countA === countB;
}

// Cloud records win on duplicate IDs, but missing cloud fields must not erase
// locally captured student details while a legacy Apps Script deployment catches up.
function mergeCloudAndLocal<T extends { id: string | number }>(remote: T[], local: T[]): T[] {
  const byId = new Map<string, T>();
  for (const item of local || []) byId.set(String(item.id), item);
  for (const item of remote || []) {
    const key = String(item.id);
    const previous = byId.get(key);
    if (previous) {
      const current = item as any;
      const prior = previous as any;
      byId.set(key, {
        ...prior,
        ...current,
        name: current.name?.trim() ? current.name : prior.name,
        phone: current.phone?.trim() ? current.phone : prior.phone,
        father_phone: current.father_phone?.trim() ? current.father_phone : prior.father_phone,
        mother_phone: current.mother_phone?.trim() ? current.mother_phone : prior.mother_phone,
        attachment_url: current.attachment_url?.trim() ? current.attachment_url : prior.attachment_url,
        photo_url: current.photo_url?.trim() ? current.photo_url : prior.photo_url,
        review_status: current.review_status || prior.review_status,
        rejection_reason: current.rejection_reason || prior.rejection_reason,
      } as T);
    } else {
      byId.set(key, item);
    }
  }
  return Array.from(byId.values());
}

const STAFF_SEED_FLAG_KEY = 'school_finance_staff_seed_v2026_1';
function hydrateInitialStaffRoster(existing: StaffMember[]): StaffMember[] {
  const list = Array.isArray(existing) ? existing.map((item) => ({ ...item })) : [];
  let alreadySeeded = false;
  try {
    alreadySeeded = localStorage.getItem(STAFF_SEED_FLAG_KEY) === '1';
  } catch { /* ignore */ }
  if (alreadySeeded && list.length > 0) return list;

  const normNid = (val: any) => {
    const d = String(val || '').replace(/\D/g, '');
    return d.length >= 7 && d.length < 10 ? d.padStart(10, '0') : d;
  };
  const byNid = new Map<string, number>();
  const byName = new Map<string, number>();
  let maxId = 0;
  list.forEach((item, idx) => {
    const idNum = Number(item.id) || 0;
    if (idNum > maxId && idNum < TEMP_BASE) maxId = idNum;
    const nid = normNid(item.national_id);
    if (nid) byNid.set(nid, idx);
    if (item.name) byName.set(item.name.trim(), idx);
  });

  const usedIds = new Set(list.map((x) => Number(x.id)));
  const optionalTextKeys: Array<keyof StaffMember> = [
    'father_name', 'birth_date', 'id_number', 'personnel_code', 'marital_status', 'spouse_alive',
    'education_degree', 'education_field', 'experience_years', 'weekly_hours', 'teaching_grade',
    'student_count', 'private_teaching', 'home_phone', 'eitaa_phone', 'shad_phone', 'address',
    'bank_card_or_sheba', 'bank_account_number', 'sheba_number', 'total_insurance_years',
    'quran_school_insurance_years', 'insurance_code',
  ];

  for (const seed of INITIAL_STAFF) {
    const seedNid = normNid(seed.national_id);
    const matchIdx = (seedNid && byNid.has(seedNid)) ? byNid.get(seedNid)! : (byName.has(seed.name.trim()) ? byName.get(seed.name.trim())! : -1);
    if (matchIdx >= 0) {
      const target = { ...list[matchIdx] };
      optionalTextKeys.forEach((k) => {
        if (!target[k] && seed[k]) (target as any)[k] = seed[k];
      });
      if (!target.school_ids?.length && seed.school_ids?.length) {
        target.school_ids = [...seed.school_ids];
        target.school_names = seed.school_names ? [...seed.school_names] : target.school_names;
      }
      if (target.is_all_schools === undefined && seed.is_all_schools !== undefined) {
        target.is_all_schools = seed.is_all_schools;
      }
      list[matchIdx] = target;
    } else {
      let nextId = Number(seed.id);
      if (usedIds.has(nextId)) {
        maxId = Math.max(maxId, nextId) + 1;
        nextId = maxId;
      } else {
        maxId = Math.max(maxId, nextId);
      }
      usedIds.add(nextId);
      list.push({ ...seed, id: nextId });
    }
  }

  try {
    localStorage.setItem(STAFF_SEED_FLAG_KEY, '1');
  } catch { /* ignore */ }
  return list;
}


// ───────── Temporary ids for records that exist only on this device until the server confirms them ─────────
const TEMP_BASE = 900000000;
const nextTempId = (): number => {
  try {
    const n = (Number(localStorage.getItem('school_finance_temp_seq')) || 0) + 1;
    localStorage.setItem('school_finance_temp_seq', String(n));
    return TEMP_BASE + n;
  } catch {
    return TEMP_BASE + Math.floor(Math.random() * 90000000);
  }
};
const tempStringId = (): string => `tmp_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
const isTempId = (id: any): boolean => (typeof id === 'string' ? id.startsWith('tmp_') : Number(id) >= TEMP_BASE);
/** Transaction ids in the app are shifted per sheet: expenses +100000, ledger-only documents +200000000. */
const txServerId = (id: number): number => (id >= 200000000 && id < TEMP_BASE ? id - 200000000 : id >= 100000 && id < 200000000 ? id - 100000 : id);

const ACTION_LABELS: Record<string, string> = {
  student_add: 'ثبت دانش‌آموز', student_update: 'ویرایش دانش‌آموز', student_delete: 'حذف دانش‌آموز',
  tuition_add: 'ثبت شهریه/بدهی/تخفیف', tuition_bulk_debt: 'ثبت گروهی بدهی', tuition_update: 'ویرایش شهریه', tuition_delete: 'حذف شهریه',
  expense_add: 'ثبت هزینه', expense_update: 'ویرایش هزینه', expense_delete: 'حذف هزینه', transaction_update: 'ویرایش سند', transaction_delete: 'حذف سند',
  transaction_review: 'تأیید/رد تراکنش', transaction_delete_request: 'درخواست حذف سند', transaction_delete_review: 'بررسی درخواست حذف', cheque_return: 'عودت چک', finance_transaction: 'ثبت واریزی', cheque_add: 'ثبت چک', cheque_update: 'ویرایش چک', cheque_delete: 'حذف چک', cheque_review: 'بررسی چک',
  staff_add: 'ثبت پرسنل', staff_update: 'ویرایش پرسنل', staff_delete: 'حذف پرسنل', staff_worklog_add: 'ثبت کارکرد', staff_worklog_delete: 'حذف کارکرد',
  payroll_add: 'ثبت پرداخت حقوق', payroll_delete: 'حذف پرداخت حقوق', bank_account_add: 'تعریف حساب بانکی', bank_account_update: 'ویرایش حساب بانکی', bank_account_delete: 'حذف حساب بانکی',
  bank_upload: 'ورود صورتحساب بانک', bank_reconcile: 'تطبیق بانکی', bank_annotation: 'تخصیص تراکنش بانکی', bank_match: 'تطبیق دستی بانک', bank_unmatch: 'لغو تطبیق بانکی',
  manager_add: 'ثبت مدیر', manager_update: 'ویرایش مدیر', manager_delete: 'حذف مدیر', school_add: 'ثبت مدرسه', school_update: 'ویرایش مدرسه', school_delete: 'حذف مدرسه',
  category_add: 'ثبت سرفصل هزینه', category_update: 'ویرایش سرفصل هزینه', message_add: 'ارسال پیام', message_delete: 'حذف پیام',
  sms_log_add: 'ثبت سابقه پیامک', sms_logs_clear: 'پاک‌سازی سابقه پیامک‌ها',
};

/**
 * Merges a server list into the local copy:
 *  - the server wins for ids it returns,
 *  - an item this device saw on the server earlier but that is gone now was deleted elsewhere → removed,
 *  - items never seen on the server (still waiting in the outbox) are kept.
 */
function reconcileEntity<T extends { id: string | number }>(name: string, remote: T[], local: T[]): T[] {
  const key = `synced_ids_${name}`;
  const seen = new Set<string>(loadFromStorage<string[]>(key, []));
  const remoteIds = new Set(remote.map((r) => String(r.id)));
  const keptLocal = (local || []).filter((l) => {
    const id = String(l.id);
    return remoteIds.has(id) || !seen.has(id) || isTempId(l.id);
  });
  // Staff: the server row replaces the local one outright. The generic merge keeps the local name/phone/photo
  // whenever the server value is empty, so an edit made on another phone never fully arrived.
  const merged = name === 'staff_members'
    ? mergeServerWins(remote, keptLocal)
    : mergeCloudAndLocal(remote, keptLocal);
  saveToStorage(key, Array.from(remoteIds));
  return merged;
}

const AppProviderInner: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [themeIndex, setThemeIndexState] = useState<number>(() => loadFromStorage('theme_index', 0));
  const [fontScale, setFontScaleState] = useState<number>(() => loadFromStorage('font_scale', 1));

  // Signature state
  const [managerSignature, setManagerSignatureState] = useState<string | null>(() =>
    loadFromStorage('signature', null)
  );
  const setManagerSignature = (sig: string | null) => {
    setManagerSignatureState(sig);
    saveToStorage('signature', sig);
  };

  // Sound effects state
  const [soundEnabled, setSoundEnabledState] = useState<boolean>(() => isSoundEnabled());
  const setSoundEnabled = (en: boolean) => {
    setSoundEnabledState(en);
    persistSoundEnabled(en);
  };

  // Biometric / Fingerprint login setting (defaults to enabled when supported)
  const [biometricEnabled, setBiometricEnabledState] = useState<boolean>(() => isBiometricEnabled());
  const setBiometricEnabled = (en: boolean) => {
    setBiometricEnabledState(en);
    setBiometricEnabledPref(en);
  };

  const normalizeSchoolName = (name: string): string => {
    if (!name) return name;
    let s = name;
    if (s.includes('دبستان') && !s.includes('غیر دولتی')) {
      s = s.replace(/دبستان\s*/g, 'دبستان غیر دولتی ');
    }
    if (s.startsWith('مهد ') && !s.includes('مهدالرضا')) {
      s = s.replace(/مهد\s*/g, 'مهدالرضا(علیه‌السلام) شعبه‌ی ');
    }
    return s.trim();
  };

  const normalizeUserName = (name: string): string => {
    if (!name) return name;
    return name.replace(/حاج‌آقا\s*مهدی\s*گلزاری|حاجاقامهدی\s*گلزاری/g, 'سیدمهدی گلزاری');
  };

  // Require explicit login on every fresh app session; never trust a previously cached role alone.
  const [currentUser, setCurrentUserState] = useState<User | null>(null);
  const currentUserRef = useRef<User | null>(null);
  currentUserRef.current = currentUser;
  // Strictly in-memory session credentials (never persisted) so an offline login or flaky
  // background refresh can silently mint an online token once internet recovers without
  // making the user retype their password.
  const sessionCredRef = useRef<{ username: string; password: string } | null>(null);
  const bgAuthPromiseRef = useRef<Promise<boolean> | null>(null);
  const lastSessionAuthErrorRef = useRef<string | null>(null);

  const [currentScreen, setCurrentScreenState] = useState<ScreenType>('dashboard');
  const currentScreenRef = useRef<ScreenType>('dashboard');
  const [dashboardHubTab, setDashboardHubTab] = useState<'finance' | 'bank' | 'people' | 'admin'>('finance');
  const [screenHistory, setScreenHistory] = useState<ScreenType[]>([]);
  const screenHistoryRef = useRef<ScreenType[]>([]);
  const screenScrollHistoryRef = useRef<number[]>([]);
  const [showExitModal, setShowExitModal] = useState<boolean>(false);

  const restoreScrollPosition = (top: number) => {
    if (typeof window === 'undefined') return;
    requestAnimationFrame(() => {
      window.scrollTo({ top: Math.max(0, top), behavior: 'auto' });
    });
  };

  const resetNavigationToDashboard = () => {
    screenHistoryRef.current = [];
    screenScrollHistoryRef.current = [];
    currentScreenRef.current = 'dashboard';
    setScreenHistory([]);
    setCurrentScreenState('dashboard');
    setDashboardHubTab('finance');
    setShowExitModal(false);
    restoreScrollPosition(0);
  };

  // Central navigation stack: every screen transition records its origin and scroll position.
  // Refs keep Back deterministic even across async transitions or rapid Android hardware events.
  const setCurrentScreen = (newScreen: ScreenType) => {
    const prev = currentScreenRef.current;
    if (prev === newScreen) return;
    const prevScroll = typeof window !== 'undefined'
      ? Math.max(window.scrollY || 0, document.documentElement.scrollTop || 0, document.body.scrollTop || 0)
      : 0;
    const nextHistory = [...screenHistoryRef.current, prev].slice(-40);
    const nextScrollHistory = [...screenScrollHistoryRef.current, prevScroll].slice(-40);
    screenHistoryRef.current = nextHistory;
    screenScrollHistoryRef.current = nextScrollHistory;
    currentScreenRef.current = newScreen;
    setScreenHistory(nextHistory);
    setCurrentScreenState(newScreen);
    setShowExitModal(false);
    restoreScrollPosition(0);
  };

  const goBack = () => {
    if (!currentUserRef.current) return;
    const history = screenHistoryRef.current;
    if (history.length > 0) {
      const previousScreen = history[history.length - 1];
      const previousScroll = screenScrollHistoryRef.current[screenScrollHistoryRef.current.length - 1] || 0;
      const nextHistory = history.slice(0, -1);
      const nextScrollHistory = screenScrollHistoryRef.current.slice(0, -1);
      screenHistoryRef.current = nextHistory;
      screenScrollHistoryRef.current = nextScrollHistory;
      currentScreenRef.current = previousScreen;
      setScreenHistory(nextHistory);
      setCurrentScreenState(previousScreen);
      restoreScrollPosition(previousScroll);
    } else if (currentScreenRef.current !== 'dashboard') {
      currentScreenRef.current = 'dashboard';
      setCurrentScreenState('dashboard');
      restoreScrollPosition(0);
    } else {
      setShowExitModal(true);
    }
  };

  const [schools, setSchools] = useState<School[]>(() => {
    const loaded = loadFromStorage('schools', INITIAL_SCHOOLS);
    return loaded.map((s: School) => ({
      ...s,
      name: normalizeSchoolName(s.name),
    }));
  });

  const [users, setUsers] = useState<User[]>(() => {
    const loaded = loadFromStorage('users', INITIAL_USERS);
    return loaded.map((u: User) => ({
      ...u,
      name: normalizeUserName(u.name),
      school_name: u.school_name ? normalizeSchoolName(u.school_name) : undefined,
    }));
  });

  const [categories, setCategories] = useState<ExpenseCategory[]>(() => {
    const loaded = loadFromStorage('categories', INITIAL_CATEGORIES);
    // If the local categories don't match the Google Sheet categories (e.g. old demo list), refresh to INITIAL_CATEGORIES
    if (loaded.some((c: ExpenseCategory) => c.name.includes('لوازم‌التحریر') || c.name.includes('تعمیرات، تأسیسات'))) {
      saveToStorage('categories', INITIAL_CATEGORIES);
      return INITIAL_CATEGORIES;
    }
    const hasBankFee = loaded.some((c: ExpenseCategory) => c.name === 'کارمزد بانک');
    if (!hasBankFee) {
      return [...loaded, { id: '10', name: 'کارمزد بانک', active: true }];
    }
    return loaded;
  });

  const [students, setStudents] = useState<Student[]>(() => {
    const loaded = loadFromStorage('students', INITIAL_STUDENTS);
    return loaded.map((st: Student) => ({
      ...st,
      school_name: st.school_name ? normalizeSchoolName(st.school_name) : undefined,
      grade: st.grade === 'مهد' ? 'پیش یک' : st.grade,
      father_phone: st.father_phone || st.phone,
      mother_phone: st.mother_phone || '',
    }));
  });
  const [transactions, setTransactions] = useState<Transaction[]>(() => loadFromStorage('transactions', INITIAL_TRANSACTIONS));
  // One stable lookup per `transactions` value. It used to be a new function on every provider render
  // that rescanned all transactions for each student, so any state change recomputed the debtor lists.
  const getStudentBalance = useMemo(() => buildTuitionBalanceIndex(transactions), [transactions]);
  const [cheques, setCheques] = useState<Cheque[]>(() => loadFromStorage('cheques', INITIAL_CHEQUES));
  const [bankTransactions, setBankTransactions] = useState<BankTransaction[]>(() => loadFromStorage('bank_txs', INITIAL_BANK_TRANSACTIONS));
  const [bankUploadReport, setBankUploadReport] = useState<BankUploadReport | null>(null);
  const [seniorMessages, setSeniorMessages] = useState<SeniorMessage[]>(() => loadFromStorage('senior_msgs', INITIAL_MESSAGES));
  const [activityLogs, setActivityLogs] = useState<ActivityLog[]>(() => loadFromStorage('activity_logs', INITIAL_ACTIVITY_LOGS));
  const [feedbacks, setFeedbacks] = useState<ManagerFeedback[]>(() => loadFromStorage('manager_feedbacks', INITIAL_FEEDBACKS));
  const [smsLogs, setSmsLogs] = useState<SmsLog[]>(() => loadFromStorage('sms_logs', INITIAL_SMS_LOGS));
  const [announcementSmsLogs, setAnnouncementSmsLogs] = useState<AnnouncementSmsLog[]>(() => {
    const stored = loadFromStorage<AnnouncementSmsLog[]>('announcement_sms_logs', []);
    try {
      const legacyRaw = localStorage.getItem('school_finance_announcement_sms_logs');
      const legacy: AnnouncementSmsLog[] = legacyRaw ? JSON.parse(legacyRaw) : [];
      if (Array.isArray(legacy) && legacy.length > 0) {
        const seen = new Set(stored.map((x) => String(x.id)));
        const extra = legacy.filter((x) => x?.id && !seen.has(String(x.id)));
        return [...extra, ...stored].slice(0, 1500);
      }
    } catch { /* ignore */ }
    return stored;
  });
  const [autoSmsEnabled, setAutoSmsEnabledState] = useState<boolean>(() => loadFromStorage('auto_sms_enabled', true));
  const [smsTemplate, setSmsTemplateState] = useState<string>(() => loadFromStorage('sms_template', DEFAULT_SMS_TEMPLATE));
  const [smsConfig, setSmsConfigState] = useState<SmsConfig>(() => ({
    ...DEFAULT_SMS_CONFIG,
    ...loadFromStorage<Partial<SmsConfig>>('sms_config', {}),
  }));

  // Staff, Teachers & Payroll State
  const [staffMembers, setStaffMembers] = useState<StaffMember[]>(() =>
    hydrateInitialStaffRoster(loadFromStorage('staff_members', INITIAL_STAFF))
  );
  const [staffWorkLogs, setStaffWorkLogs] = useState<StaffWorkLog[]>(() => loadFromStorage('staff_work_logs', INITIAL_WORK_LOGS));
  const [payrollPayments, setPayrollPayments] = useState<PayrollPayment[]>(() => loadFromStorage('payroll_payments', INITIAL_PAYROLL));
  const [claimSettlements, setClaimSettlements] = useState<ClaimSettlement[]>(() => loadFromStorage('claim_settlements', []));
  const [bankAccounts, setBankAccounts] = useState<BankAccount[]>(() => loadFromStorage('bank_accounts', INITIAL_BANK_ACCOUNTS));

  // Google Sheets & Cloud Connection State - Hardcoded to official school cloud
  const [googleUser] = useState<any>({
    email: OWNER_EMAIL,
    displayName: 'سیدمهدی گلزاری (مدیریت ارشد مدرسة القرآن)',
  });
  const [googleAccessToken] = useState<string | null>('active_cloud');
  const [spreadsheetId, setSpreadsheetIdState] = useState<string>(DEFAULT_SPREADSHEET_ID);
  const [webAppUrl, setWebAppUrlState] = useState<string>(DEFAULT_WEBAPP_URL);
  const [syncStatus, setSyncStatus] = useState<'idle' | 'syncing' | 'synced' | 'error'>('idle');
  const [syncError, setSyncError] = useState<string | null>(null);
  const [isOfflineSession, setIsOfflineSession] = useState<boolean>(false);
  const [lastSyncTime, setLastSyncTime] = useState<string | null>(() =>
    loadFromStorage('last_sync_time', null)
  );
  const [syncStats, setSyncStats] = useState<{
    studentsCount: number;
    transactionsCount: number;
    chequesCount: number;
    expensesCount: number;
  } | null>(() => loadFromStorage('sync_stats', null));

  useEffect(() => saveToStorage('theme_index', themeIndex), [themeIndex]);
  useEffect(() => {
    saveToStorage('font_scale', fontScale);
    const previous = document.documentElement.style.fontSize;
    document.documentElement.style.fontSize = `${16 * fontScale}px`;
    return () => { document.documentElement.style.fontSize = previous; };
  }, [fontScale]);
  useEffect(() => saveToStorage('current_user', currentUser), [currentUser]);
  useEffect(() => saveToStorage('schools', schools), [schools]);
  useEffect(() => saveToStorage('users', users), [users]);
  useEffect(() => saveToStorage('categories', categories), [categories]);
  useEffect(() => saveToStorage('students', students), [students]);
  useEffect(() => saveToStorage('transactions', stripInlineImages(transactions)), [transactions]);
  useEffect(() => saveToStorage('cheques', stripInlineImages(cheques)), [cheques]);
  useEffect(() => saveToStorage('bank_txs', bankTransactions), [bankTransactions]);
  useEffect(() => saveToStorage('bank_accounts', bankAccounts), [bankAccounts]);
  useEffect(() => saveToStorage('senior_msgs', seniorMessages), [seniorMessages]);
  useEffect(() => saveToStorage('activity_logs', activityLogs), [activityLogs]);
  useEffect(() => saveToStorage('manager_feedbacks', stripInlineImages(feedbacks)), [feedbacks]);
  useEffect(() => saveToStorage('sms_logs', smsLogs), [smsLogs]);
  useEffect(() => saveToStorage('announcement_sms_logs', announcementSmsLogs), [announcementSmsLogs]);
  useEffect(() => saveToStorage('auto_sms_enabled', autoSmsEnabled), [autoSmsEnabled]);
  useEffect(() => saveToStorage('sms_template', smsTemplate), [smsTemplate]);
  useEffect(() => saveToStorage('sms_config', smsConfig), [smsConfig]);
  useEffect(() => saveToStorage('staff_members', stripInlineImages(staffMembers)), [staffMembers]);
  useEffect(() => saveToStorage('staff_work_logs', staffWorkLogs), [staffWorkLogs]);
  useEffect(() => saveToStorage('payroll_payments', stripInlineImages(payrollPayments)), [payrollPayments]);
  useEffect(() => saveToStorage('claim_settlements', stripInlineImages(claimSettlements)), [claimSettlements]);

  const setThemeIndex = (idx: number) => setThemeIndexState(Math.max(0, Math.min(idx, THEME_ACCENTS.length - 1)));
  const setFontScale = (scale: number) => setFontScaleState(Math.max(0.85, Math.min(scale, 1.3)));
  const setCurrentUser = (u: User | null) => {
    currentUserRef.current = u;
    setCurrentUserState(u);
  };
  const setAutoSmsEnabled = (val: boolean) => setAutoSmsEnabledState(val);
  const setSmsTemplate = (tmpl: string) => setSmsTemplateState(tmpl);
  const setSmsConfig = (cfg: Partial<SmsConfig>) => {
    setSmsConfigState((prev) => ({ ...prev, ...cfg }));
  };

  const setSpreadsheetId = (id: string) => {
    setSpreadsheetIdState(id);
    saveToStorage('spreadsheet_id', id);
  };

  const setWebAppUrl = (url: string) => {
    setWebAppUrlState(url);
    saveToStorage('webapp_url', url);
  };

  const isConnectedToGoogleSheets = !!(spreadsheetId && (lastSyncTime || syncStats));
  const accentColor = THEME_ACCENTS[themeIndex] || THEME_ACCENTS[0];

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    root.style.setProperty('--app-accent', accentColor);
    root.style.setProperty('--app-accent-soft', `color-mix(in srgb, ${accentColor} 10%, white)`);
    root.style.setProperty('--app-accent-border', `color-mix(in srgb, ${accentColor} 24%, white)`);
    root.style.setProperty('--app-page-bg', `color-mix(in srgb, ${accentColor} 4%, white)`);
  }, [accentColor]);

  // اعلان‌های پس‌زمینه (وقتی برنامه بسته است): پس از ورود یا بازگشت نشست، روی اندروید فعال می‌شود.
  useEffect(() => {
    if (currentUser) void enableBackgroundAlerts(currentUser, DEFAULT_WEBAPP_URL);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser?.id]);

  // Retry synchronization when connectivity returns; never replace local data with an empty sheet response.
  useEffect(() => {
    const onOnline = () => {
      if (currentUser) void syncIfChanged();
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [currentUser, spreadsheetId]);

  // Safe Multi-Device Auto-Sync:
  // - Never runs while user is actively typing in an input/textarea (prevents keyboard clearing)
  // - Does not listen to window focus which triggers when opening virtual keyboard
  // - Syncs when tab becomes visible or periodically every 60s when idle
  useEffect(() => {
    if (!currentUser) return;

    const isUserTyping = () => {
      if (typeof document === 'undefined') return false;
      const el = document.activeElement;
      if (!el) return false;
      const tag = el.tagName?.toLowerCase();
      return tag === 'input' || tag === 'textarea' || (el as HTMLElement).isContentEditable;
    };

    const handleVisibility = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        if (!isUserTyping()) {
          void syncIfChanged();
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);

    const intervalId = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        if (!isUserTyping()) {
          void syncIfChanged();
        }
      }
    }, 60000);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      clearInterval(intervalId);
    };
  }, [currentUser, spreadsheetId]);

  // Cloud synchronization starts only after an authenticated login.

  const logActivity = (action: string, description: string, entity_type?: string, entity_id?: string | number) => {
    if (!currentUser) return;
    const newLog: ActivityLog = {
      id: 'act_' + Date.now() + Math.random().toString(36).substring(2, 5),
      user_id: currentUser.id,
      user_name: currentUser.name,
      school_id: currentUser.school_id,
      school_name: currentUser.school_name,
      action,
      description,
      entity_type,
      entity_id,
      date: jalaliFromGregorian(new Date().toISOString()) + ' ' + new Date().toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' }),
    };
    setActivityLogs((prev) => (prev.length >= 500 ? [newLog, ...prev.slice(0, 499)] : [newLog, ...prev]));
  };

  const loadOfflineExcel = async (file: File): Promise<boolean> => {
    setSyncStatus('syncing');
    setSyncError(null);
    try {
      const result = await loadDataFromExcelFile(file);
      if (result.success) {
        setStudents(result.students);
        if (result.schools && result.schools.length > 0) setSchools(result.schools);
        setTransactions(result.transactions);
        setCheques(result.cheques);
        if (result.categories && result.categories.length > 0) setCategories(result.categories);
        if (result.staff && result.staff.length > 0) setStaffMembers(result.staff);
        setSyncStats(result.stats);
        saveToStorage('sync_stats', result.stats);
        const timeStr =
          jalaliFromGregorian(new Date().toISOString()) +
          ' ' +
          new Date().toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' });
        setLastSyncTime(timeStr);
        saveToStorage('last_sync_time', timeStr);
        setSyncStatus('synced');
        logActivity(
          'ورود فایل اکسل شیت آفلاین',
          `بارگذاری کامل ${result.students.length} دانش‌آموز، ${result.transactions.length} تراکنش`
        );
        return true;
      }
      return false;
    } catch (e: any) {
      setSyncStatus('error');
      setSyncError(e.message || 'خطا در بارگذاری فایل اکسل');
      return false;
    }
  };

  const connectWithGoogle = async (): Promise<boolean> => {
    return await syncWithGoogleSheets(spreadsheetId);
  };

  const disconnectGoogle = async () => {
    setSyncStatus('idle');
    setLastSyncTime(null);
    saveToStorage('last_sync_time', null);
  };

  // ───────────────────────── Persistent send queue (outbox) ─────────────────────────
  // Every change is applied locally at once, written to a durable queue, then sent to Google
  // Sheets in order. Locally created records carry a temporary id that is replaced by the
  // server id once the write is confirmed.
  const [outboxInfo, setOutboxInfo] = useState<{ pending: number; failed: Array<{ key: string; action: string; label: string; error: string; payload?: Record<string, any>; entity?: OutboxEntity }>; entries: OutboxEntry[] }>({ pending: 0, failed: [], entries: [] });

  const outboxSigRef = useRef<string>('');
  const refreshOutboxInfo = () => {
    const list = outboxSnapshot();
    const sig = list.map((e) => `${e.key}:${e.failed ? 1 : 0}:${e.attempts}:${e.needs_review ? 1 : 0}:${e.error || ''}`).join('|');
    if (sig === outboxSigRef.current) return;
    outboxSigRef.current = sig;
    setOutboxInfo({
      pending: list.filter((e) => !e.failed).length,
      failed: list.filter((e) => e.failed).map((e) => ({ key: e.key, action: e.action, label: ACTION_LABELS[e.action] || e.action, error: e.error || '', needs_review: Boolean(e.needs_review), payload: e.payload, entity: e.entity })),
      entries: list.slice(),
    });
  };

  useEffect(() => {
    void loadOutbox().then(refreshOutboxInfo);
    return subscribeOutbox(refreshOutboxInfo);
  }, []);

  // One-time migration of the old retry list, then flush anything left from a previous session.
  useEffect(() => {
    void (async () => {
      const legacy = loadFromStorage<Student[]>('pending_student_uploads', []);
      if (legacy.length) {
        saveToStorage('pending_student_uploads', []);
        for (const st of legacy) {
          await enqueue({ action: 'student_add', payload: { ...buildStudentPayload(st, 'add'), id: undefined }, entity: { type: 'student', id: st.id } });
        }
      }
      if (currentUser) void syncWithGoogleSheets(spreadsheetId).catch(() => {});
    })();
  }, []);

  const replaceId = (setter: (fn: (prev: any[]) => any[]) => void, tmp: any, real: any, patch: Record<string, any> = {}) => {
    setter((prev) => {
      if (String(tmp) === String(real)) return prev.map((x) => (String(x.id) === String(tmp) ? { ...x, ...patch } : x));
      const hasReal = prev.some((x) => String(x.id) === String(real));
      if (hasReal) return prev.filter((x) => String(x.id) !== String(tmp));
      return prev.map((x) => (String(x.id) === String(tmp) ? { ...x, ...patch, id: real } : x));
    });
  };

  const rewriteRefs = (field: string, tmp: any, real: any) =>
    rewriteOutbox((e) => {
      const p = e.payload;
      if (String(p[field]) === String(tmp)) p[field] = real;
      if (field === 'student_id' && Array.isArray(p.student_ids)) p.student_ids = p.student_ids.map((x: any) => (String(x) === String(tmp) ? real : x));
      if (e.entity?.extra && Array.isArray(e.entity.extra.pairs)) {
        e.entity.extra.pairs = remapPairReferences(e.entity.extra.pairs, field, tmp, real);
      }
    });

  const remapQueuedEdits = (kind: string, tmp: any, real: any) =>
    rewriteOutbox((e) => {
      const en = e.entity;
      if (!en || String(en.id) !== String(tmp) || !en.type.startsWith(kind + ':')) return;
      en.id = real;
      if (kind === 'tx') {
        if (en.type === 'tx:review') Object.assign(e.payload, buildReviewPayload(Number(real), e.payload.status, e.payload.rejection_reason));
        else e.payload.id = txServerId(Number(real));
      } else e.payload.id = real;
    });

  const remapTx = async (tmp: number, real: number, patch: Record<string, any> = {}) => {
    replaceId(setTransactions as any, tmp, real, patch);
    await remapQueuedEdits('tx', tmp, real);
    await rewriteOutbox((e) => {
      if (e.entity?.type === 'bank:match' && String(e.entity.id) === String(tmp)) {
        e.entity.id = real;
        e.payload.source_id = txServerId(real);
      }
    });
  };

  const dropTempEntity = (ent: OutboxEntity) => {
    const id = ent.id;
    switch (ent.type) {
      case 'student': setStudents((p) => p.filter((x) => x.id !== id)); break;
      case 'tuition': case 'expense': case 'petty_income': case 'complex_contribution': setTransactions((p) => p.filter((x) => x.id !== id)); break;
      case 'bulk_debt': setTransactions((p) => p.filter((x) => !(ent.extra?.temp_ids || []).includes(x.id))); break;
      case 'cheque': setCheques((p) => p.filter((x) => x.id !== id)); if (ent.extra?.tx_temp_id) setTransactions((p) => p.filter((x) => x.id !== ent.extra?.tx_temp_id)); break;
      case 'worklog': setStaffWorkLogs((p) => p.filter((x) => x.id !== id)); break;
      case 'payroll': setPayrollPayments((p) => p.filter((x) => x.id !== id)); break;
      case 'bank_account': setBankAccounts((p) => p.filter((x) => x.id !== id)); break;
      case 'staff': setStaffMembers((p) => p.filter((x) => x.id !== id)); break;
      case 'school': setSchools((p) => p.filter((x) => x.id !== id)); break;
      case 'manager': setUsers((p) => p.filter((x) => x.id !== id)); break;
      case 'category': setCategories((p) => p.filter((x) => x.id !== id)); break;
      case 'message': setSeniorMessages((p) => p.filter((x) => x.id !== id)); break;
      case 'bank_upload': setBankTransactions((p) => p.filter((x) => !(ent.extra?.temp_ids || []).includes(x.id))); break;
      default: break;
    }
  };

  // ───────── Local-change journal ─────────
  // Every change made on this device is protected from being overwritten by a server snapshot
  // until the server shows it: while it waits in the outbox, and for a grace period after it was
  // sent (a pull that started before the send finished returns the old row). Without this an
  // approved transaction, an edit or a delete could "come back" after a sync.
  const localJournal = useRef<Map<string, { deleted: boolean; at: number }>>(new Map());
  const wholeTableJournal = useRef<Map<string, number>>(new Map());
  const LOCAL_GRACE_MS = 5 * 60 * 1000;
  const ENTITY_TABLE: Record<string, string> = {
    student: 'students', tuition: 'transactions', expense: 'transactions', petty_income: 'transactions', complex_contribution: 'transactions', tx: 'transactions',
    cheque: 'cheques', category: 'categories', manager: 'users', school: 'schools', bank_account: 'bank_accounts',
    message: 'senior_msgs', staff: 'staff_members', worklog: 'staff_work_logs', payroll: 'payroll_payments', bank: 'bank_txs',
    sms_log: 'sms_logs', announcement_sms_log: 'announcement_sms_logs',
  };
  // bank:match carries the matched transaction's id (the bank row is protected explicitly), so it maps to nothing here.
  const tableOf = (type: string): string | undefined => (type === 'bank:match' ? undefined : ENTITY_TABLE[type.split(':')[0]]);
  const touchLocal = (table: string | undefined, id: any, deleted = false) => {
    if (!table || id == null || id === '') return;
    localJournal.current.set(`${table}:${id}`, { deleted, at: Date.now() });
  };
  const touchEntry = (action: string, entity?: OutboxEntity) => {
    if (action === 'bank_reconcile') {
      wholeTableJournal.current.set('bank_txs', Date.now());
      wholeTableJournal.current.set('transactions', Date.now());
    }
    if (action === 'sms_logs_clear') {
      wholeTableJournal.current.set('sms_logs', Date.now());
      wholeTableJournal.current.set('announcement_sms_logs', Date.now());
    }
    if (!entity || entity.id == null) return;
    touchLocal(tableOf(entity.type), entity.id, /_delete$/.test(action));
  };
  /** Ids of `table` whose local version must win over the server snapshot right now. */
  const protectedIds = (table: string): Map<string, { deleted: boolean }> => {
    const out = new Map<string, { deleted: boolean }>();
    const now = Date.now();
    localJournal.current.forEach((v, k) => {
      if (now - v.at > LOCAL_GRACE_MS) { localJournal.current.delete(k); return; }
      if (k.startsWith(`${table}:`)) out.set(k.slice(table.length + 1), { deleted: v.deleted });
    });
    for (const e of outboxSnapshot()) {
      if (e.failed || !e.entity || e.entity.id == null || e.entity.type.indexOf(':') < 0) continue; // failed entries must not hide server records; plain adds are kept by temp id
      if (tableOf(e.entity.type) !== table) continue;
      out.set(String(e.entity.id), { deleted: /_delete$/.test(e.action) });
    }
    return out;
  };
  const tableProtected = (table: string): boolean => {
    const at = wholeTableJournal.current.get(table);
    if (at && Date.now() - at < LOCAL_GRACE_MS) return true;
    return outboxSnapshot().some((e) =>
      !e.failed && (
        (e.action === 'bank_reconcile' && (table === 'bank_txs' || table === 'transactions'))
        || (e.action === 'sms_logs_clear' && (table === 'sms_logs' || table === 'announcement_sms_logs'))
      )
    );
  };

  const onOutboxSuccess = async (entry: OutboxEntry, res: any) => {
    if (res?.image_url && entry.payload?.base64) {
      await primeAttachmentCache(res.image_url, `data:${entry.payload.mime_type || 'image/jpeg'};base64,${entry.payload.base64}`);
    }
    touchEntry(entry.action, entry.entity);
    const ent = entry.entity;
    if (!ent) return;
    const tmp = ent.id as any;
    const image: Record<string, any> = res?.image_url ? { attachment_url: res.image_url } : {};
    const review: Record<string, any> = res?.review_status ? { review_status: res.review_status } : {};
    switch (ent.type) {
      case 'student': {
        const real = Number(res.id);
        replaceId(setStudents as any, tmp, real);
        setTransactions((p) => p.map((t) => (t.student_id === tmp ? { ...t, student_id: real } : t)));
        setCheques((p) => p.map((c) => (c.student_id === tmp ? { ...c, student_id: real } : c)));
        setBankTransactions((p) => p.map((b) => (b.assigned_student_id === tmp ? { ...b, assigned_student_id: real } : b)));
        await rewriteRefs('student_id', tmp, real);
        await remapQueuedEdits('student', tmp, real);
        break;
      }
      case 'tuition': {
        const real = Number(res.id);
        await remapTx(tmp, real, { ...image, ...review, ...(res?.matched ? { reconciled: true } : {}) });
        const linkedBankId = Number(res?.bank_transaction_id || entry.payload?.bank_transaction_id || 0);
        if (linkedBankId > 0 && res?.matched) {
          touchLocal('bank_txs', linkedBankId);
          setBankTransactions((p) =>
            p.map((b) =>
              Number(b.id) === linkedBankId ? { ...b, reconciled: true, matched_transaction_id: real } : b
            )
          );
        }
        break;
      }
      case 'expense': {
        const real = 100000 + Number(res.id);
        await remapTx(tmp, real, { ...image, ...review, ...(res?.matched ? { reconciled: true } : {}) });
        const linkedBankId = Number(entry.payload?.bank_transaction_id || 0);
        if (linkedBankId > 0 && res?.matched) {
          touchLocal('bank_txs', linkedBankId);
          setBankTransactions((p) =>
            p.map((b) =>
              Number(b.id) === linkedBankId ? { ...b, reconciled: true, matched_transaction_id: real } : b
            )
          );
        }
        break;
      }
      case 'petty_income': await remapTx(tmp, 200000000 + Number(res.id), review); break;
      case 'complex_contribution': {
        const real = 200000000 + Number(res.id);
        await remapTx(tmp, real, { ...image, ...review, ...(res?.matched ? { reconciled: true } : {}) });
        const linkedBankId = Number(res?.bank_transaction_id || entry.payload?.bank_transaction_id || 0);
        if (linkedBankId > 0 && res?.matched) {
          touchLocal('bank_txs', linkedBankId);
          setBankTransactions((p) =>
            p.map((b) =>
              Number(b.id) === linkedBankId ? { ...b, reconciled: true, matched_transaction_id: real } : b
            )
          );
        }
        break;
      }
      case 'bulk_debt': {
        const pairs: Array<{ student_id: any; tmp: number }> = ent.extra?.pairs || [];
        for (const r of (Array.isArray(res.ids) ? res.ids : [])) {
          const pair = pairs.find((p) => String(p.student_id) === String(r.student_id));
          if (pair) await remapTx(pair.tmp, Number(r.id), { review_status: res.review_status || 'approved' });
        }
        break;
      }
      case 'cheque': {
        const chequePatch = {
          ...image,
          ...(res.status ? { status: res.status } : {}),
          ...(res.received_confirmed !== undefined ? { received_confirmed: res.received_confirmed } : {}),
          ...(res.in_favor_confirmed !== undefined ? { in_favor_confirmed: res.in_favor_confirmed } : {}),
        };
        replaceId(setCheques as any, tmp, Number(res.id), chequePatch);
        await remapQueuedEdits('cheque', tmp, Number(res.id));
        if (ent.extra?.tx_temp_id) {
          const tuitionId = Number(res.tuition_id);
          if (Number.isFinite(tuitionId) && tuitionId > 0) {
            await remapTx(ent.extra.tx_temp_id, tuitionId, { review_status: res.review_status || (res.status === 'approved' ? 'approved' : 'pending'), ...image });
          } else {
            // Server policy may leave a cheque pending; never leave an optimistic tuition payment behind.
            setTransactions((p) => p.filter((x) => String(x.id) !== String(ent.extra?.tx_temp_id)));
          }
        }
        break;
      }
      case 'cheque:review': {
        if (res.status) setCheques((p) => p.map((c) => (String(c.id) === String(ent.id) ? { ...c, status: res.status, received_confirmed: res.received_confirmed ?? c.received_confirmed, in_favor_confirmed: res.in_favor_confirmed ?? c.in_favor_confirmed } : c)));
        if (ent.extra?.tx_temp_id) {
          const tuitionId = Number(res.tuition_id);
          if (res.status === 'approved' && Number.isFinite(tuitionId) && tuitionId > 0) {
            await remapTx(ent.extra.tx_temp_id, tuitionId, { review_status: res.review_status || 'approved' });
          } else {
            // `pending` and `rejected` do not represent a student payment on the server.
            setTransactions((p) => p.filter((x) => String(x.id) !== String(ent.extra?.tx_temp_id)));
          }
        }
        break;
      }
      case 'tx:review':
      case 'tx:edit': {
        const status = isReviewStatus(res?.review_status) ? res.review_status
          : isReviewStatus(res?.status) ? res.status
          : isReviewStatus(entry.payload?.review_status) ? entry.payload.review_status
          : isReviewStatus(entry.payload?.status) ? entry.payload.status
          : undefined;
        if (entry.action === 'transaction_delete' || (entry.action === 'transaction_delete_review' && entry.payload?.status === 'approved')) {
          setTransactions((p) => p.filter((t) => String(t.id) !== String(ent.id)));
          const deletedTxId = txServerId(Number(ent.id));
          setClaimSettlements((prev) => prev.filter((s) => String(s.transaction_id || '') !== String(deletedTxId)));
        } else if (entry.action === 'transaction_delete_review' && entry.payload?.status === 'rejected') {
          setTransactions((p) => p.map((t) => String(t.id) === String(ent.id) ? { ...t, review_status: 'approved', rejection_reason: undefined } : t));
        } else {
          const patch: Record<string, any> = {};
          if (status) {
            patch.review_status = status;
            patch.rejection_reason = status === 'rejected' ? (res?.rejection_reason || entry.payload?.rejection_reason || undefined) : undefined;
          }
          if (res?.image_url !== undefined) {
            patch.attachment_url = res.image_url || undefined;
          }
          if (Object.keys(patch).length > 0) {
            setTransactions((p) => {
              let changed = false;
              const next = p.map((t) => {
                if (String(t.id) !== String(ent.id)) return t;
                const keys = Object.keys(patch);
                if (keys.every((k) => (t as any)[k] === patch[k])) return t;
                changed = true;
                return { ...t, ...patch };
              });
              return changed ? next : p;
            });
            if (res?.image_url !== undefined) {
              const serverTxId = txServerId(Number(ent.id));
              setClaimSettlements((prev) => {
                let changed = false;
                const nextVal = res.image_url || undefined;
                const next = prev.map((s) => {
                  if (String(s.transaction_id || '') !== String(serverTxId)) return s;
                  if (s.attachment_url === nextVal) return s;
                  changed = true;
                  return { ...s, attachment_url: nextVal };
                });
                return changed ? next : prev;
              });
            }
          }
        }
        break;
      }
      case 'worklog': replaceId(setStaffWorkLogs as any, tmp, Number(res.id)); break;
      case 'payroll': replaceId(setPayrollPayments as any, tmp, Number(res.id), image); break;
      case 'bank_account': replaceId(setBankAccounts as any, tmp, Number(res.id)); await remapQueuedEdits('bank_account', tmp, Number(res.id)); break;
      case 'staff': {
        const photoPatch: Record<string, any> = res?.image_url ? { photo_url: res.image_url } : {};
        replaceId(setStaffMembers as any, tmp, Number(res.id), photoPatch);
        await rewriteRefs('staff_id', tmp, Number(res.id));
        await remapQueuedEdits('staff', tmp, Number(res.id));
        break;
      }
      case 'staff:edit': {
        const photoPatch: Record<string, any> = res?.image_url ? { photo_url: res.image_url } : {};
        if (res?.id && Number(res.id) !== Number(tmp)) {
          replaceId(setStaffMembers as any, tmp, Number(res.id), photoPatch);
          await rewriteRefs('staff_id', tmp, Number(res.id));
          await remapQueuedEdits('staff', tmp, Number(res.id));
        } else if (res?.image_url) {
          setStaffMembers((p) => p.map((s) => (Number(s.id) === Number(tmp) ? { ...s, ...photoPatch } : s)));
        }
        break;
      }
      case 'school': {
        replaceId(setSchools as any, tmp, Number(res.id));
        await rewriteRefs('school_id', tmp, Number(res.id));
        await remapQueuedEdits('school', tmp, Number(res.id));
        break;
      }
      case 'manager': replaceId(setUsers as any, tmp, Number(res.id)); await remapQueuedEdits('manager', tmp, Number(res.id)); break;
      case 'category': replaceId(setCategories as any, tmp, String(res.id)); await remapQueuedEdits('category', tmp, String(res.id)); break;
      case 'message': replaceId(setSeniorMessages as any, tmp, String(res.id)); break;
      case 'bank_upload': {
        const tempIds: number[] = Array.isArray(ent.extra?.temp_ids) ? ent.extra.temp_ids : [];
        const realIds: Array<number | null> = Array.isArray(res?.row_ids) ? res.row_ids : [];
        for (let i = 0; i < tempIds.length; i++) {
          const realId = Number(realIds[i] || 0);
          if (realId > 0) {
            await rewriteRefs('bank_transaction_id', tempIds[i], realId);
            setTransactions((p) => p.map((t) =>
              Number(t.bank_transaction_id) === Number(tempIds[i])
                ? { ...t, bank_transaction_id: realId }
                : t
            ));
          }
        }
        setBankTransactions((p) => p.filter((b) => !tempIds.includes(b.id)));
        const skippedDuplicates = Number(res?.skipped_duplicates || 0);
        const feesSkippedDuplicate = Number(res?.fees_skipped_duplicate || 0);
        const updatedRows = Number(res?.updated || 0);
        const invalidDate = Number(res?.skipped_invalid_date || 0);
        if (skippedDuplicates > 0 || feesSkippedDuplicate > 0 || updatedRows > 0 || invalidDate > 0) {
          setBankUploadReport({ at: Date.now(), added: Number(res?.count || 0), skippedDuplicates, feesSkippedDuplicate, updated: updatedRows, invalidDate });
          logActivity('نتیجه ورود صورتحساب بانک', `${skippedDuplicates} ردیف تکراری (قبلاً وارد شده) نادیده گرفته شد${updatedRows ? `؛ ${updatedRows} ردیف موجود اصلاح شد` : ''}${invalidDate ? `؛ ${invalidDate} ردیف بدون تاریخ معتبر رد شد` : ''}${feesSkippedDuplicate ? `؛ ${feesSkippedDuplicate} کارمزد تکراری ثبت نشد` : ''}`);
        }
        break;
      }
      default: break;
    }
  };

  /**
   * Queue writes first, then give closely-spaced changes a short collection window.
   * Starting a full sync after every enqueue caused the first item to drain before the
   * next item reached the outbox, which effectively disabled the server's batch endpoint.
   */
  const queue = (action: string, payload: Record<string, any>, entity?: OutboxEntity) => {
    touchEntry(action, entity);
    return enqueue({ action, payload, entity, owner_username: currentUser?.username }).then(() => {
      // Push-only (`pull: false`) for routine optimistic mutations; full pull only when server bulk-generates state.
      const needsPull = action === 'bank_upload' || action === 'bank_reconcile' || action === 'cheque_add' || action === 'cheque_review';
      queuedSyncPull.current = queuedSyncPull.current || needsPull;
      if (queuedSyncTimer.current) clearTimeout(queuedSyncTimer.current);
      queuedSyncTimer.current = setTimeout(() => {
        const pull = queuedSyncPull.current;
        queuedSyncPull.current = false;
        queuedSyncTimer.current = null;
        void syncWithGoogleSheets(spreadsheetId, { pull }).catch(() => {});
      }, 1500);
    });
  };

  /** If the record has not been sent yet, fold the change into the queued add instead of queueing an edit. */
  const patchQueuedAdd = async (type: string, tmpId: any, changes: Record<string, any>): Promise<boolean> => {
    const list = await loadOutbox();
    const hit = list.find((e) => e.entity?.type === type && String(e.entity.id) === String(tmpId));
    if (!hit) return false;
    await rewriteOutbox((e) => { if (e === hit) Object.assign(e.payload, changes); });
    return true;
  };

  /** Deleting something that was never sent just cancels it (and anything queued about it). */
  const cancelQueued = async (tmpId: any, baseTypes: string[], editPrefix: string): Promise<boolean> => {
    const list = await loadOutbox();
    const mine = list.filter((e) => e.entity && String(e.entity.id) === String(tmpId) && (baseTypes.includes(e.entity.type) || e.entity.type.startsWith(editPrefix + ':')));
    if (!mine.some((e) => baseTypes.includes(e.entity!.type))) return false;
    for (const e of mine) await dismissEntry(e.key);
    return true;
  };

  const retryFailedSync = () => {
    void retryFailedEntries().then(() => syncWithGoogleSheets(spreadsheetId)).catch(() => {});
  };

  const retryFailedSyncOne = (key: string) => {
    void retryEntry(key).then(() => syncWithGoogleSheets(spreadsheetId)).catch(() => {});
  };

  const reorderMyOutbox = async (orderedKeys: string[]): Promise<boolean> => {
    const username = String(currentUser?.username || '').trim().toLowerCase();
    if (!username) return false;
    return reorderOutboxEntries(orderedKeys, username);
  };

  const removeMyOutboxEntry = async (key: string, forceReviewed = false): Promise<boolean> => {
    const username = String(currentUser?.username || '').trim().toLowerCase();
    if (!username) return false;
    const entry = outboxSnapshot().find((item) => item.key === key);
    if (!entry || String(entry.owner_username || '').trim().toLowerCase() !== username) return false;
    if (entry.needs_review && !forceReviewed) return false;
    if (forceReviewed) await clearReviewedEntry(key);
    else await dismissEntry(key);
    if (outboxSnapshot().some((item) => item.key === key)) return false;
    // Discarding an unsent local creation also removes its optimistic temporary row.
    if (entry.entity && isTempId(entry.entity.id)) dropTempEntity(entry.entity);
    if (forceReviewed) void syncWithGoogleSheets(spreadsheetId).catch(() => {});
    return true;
  };

  const dismissFailedSync = (key: string, forceReviewed = false) => {
    void (async () => {
      const entry = outboxSnapshot().find((e) => e.key === key);
      if (entry?.needs_review && !forceReviewed) {
        setSyncError('این عملیات ممکن است در سرور ثبت شده باشد؛ برای جلوگیری از ثبت تکراری، حذف/ارسال مجدد عادی مسدود است. پس از بررسی رکورد در شیت می‌توانید آن را تأیید و پاک کنید.');
        void syncWithGoogleSheets(spreadsheetId).catch(() => {});
        return;
      }
      if (forceReviewed) await clearReviewedEntry(key);
      else await dismissEntry(key);
      if (entry?.entity && isTempId(entry.entity.id)) dropTempEntity(entry.entity);
      void syncWithGoogleSheets(spreadsheetId).catch(() => {});
    })();
  };

  /** Applies a server snapshot: server wins on the same id; items deleted elsewhere disappear; unsent local items stay. */
  const applyRemoteData = (res: any, applyOpts: { light?: boolean } = {}) => {
    const put = <T extends { id: string | number }>(name: string, remote: T[] | undefined, setter: (v: T[]) => void, opts: { allowEmpty?: boolean } = {}) => {
      if (!Array.isArray(remote)) return;
      if (remote.length === 0 && !opts.allowEmpty) {
        // An empty answer never erases data this device still holds.
        return;
      }
      if (tableProtected(name)) return; // a bulk operation on this table is still being sent
      const existing = loadFromStorage<T[]>(name, []);
      const prot = protectedIds(name);
      if (prot.size) {
        // Local edits/deletes that the server has not confirmed yet win over the snapshot.
        const localById = new Map(existing.map((i) => [String(i.id), i]));
        remote = remote
          .filter((r) => !prot.get(String(r.id))?.deleted)
          .map((r) => (prot.has(String(r.id)) && localById.has(String(r.id)) ? localById.get(String(r.id))! : r));
      }
      const merged = reconcileEntity(name, remote, existing);
      // Compare complete records, not only IDs. Direct edits in Google Sheets keep the same
      // row IDs, so an ID-only check silently left stale names and other fields on the device.
      const isDiff = merged.length !== existing.length || merged.some((item, idx) => !sameRecord(item, existing[idx]));
      if (isDiff) {
        setter(merged);
      }
    };
    // Tables the server did not deliver this time are left exactly as they are on the device:
    // a missing table must never look like "everything was deleted".
    const failed = new Set<string>(Array.isArray(res.failedParts) ? res.failedParts : []);
    const anyFailed = (...keys: string[]) => keys.some((k) => failed.has(k));
    const allowEmptyFor = (key: string, ...relatedFailures: string[]) =>
      hasCompleteSyncArray(res, key, new Set([...failed, ...relatedFailures]));
    const normStudentNid = (val: unknown) => {
      const d = normalizeSidaDigits(val).replace(/\D/g, '');
      return d.length > 0 && d.length <= 10 ? d.padStart(10, '0') : d;
    };
    const remoteStudentsRaw: Student[] | undefined = Array.isArray(res.students) ? res.students : undefined;
    const localStudents = loadFromStorage<Student[]>('students', []);
    if (remoteStudentsRaw?.length === 0 && localStudents.length > 0 && !allowEmptyFor('students', 'students')) {
      console.warn('Cloud roster is empty or incomplete; preserving local students rather than deleting them.');
    }
    const localById = new Map(localStudents.map((s) => [String(s.id), s]));
    const localByNid = new Map(
      localStudents
        .map((s) => [normStudentNid(s.national_id), s] as const)
        .filter(([nid]) => nid.length === 10)
    );
    const extFields = [
      'class_name', 'father_name', 'birth_date', 'birth_place',
      'shenasname_serial', 'gender', 'address', 'postal_code', 'home_phone', 'notes',
    ] as const;
    const remoteStudents: Student[] | undefined = remoteStudentsRaw?.map((rs: Student) => {
      const prev = localById.get(String(rs.id)) || localByNid.get(normStudentNid(rs.national_id));
      if (!prev) return rs;
      const merged: Student = { ...rs };
      if (!merged.mother_phone && prev.mother_phone) merged.mother_phone = prev.mother_phone;
      for (const k of extFields) {
        if (!String(merged[k] ?? '').trim() && String(prev[k] ?? '').trim()) {
          merged[k] = prev[k];
        }
      }
      return merged;
    });
    const remoteNidSet = new Set((remoteStudents || []).map((s: Student) => normStudentNid(s.national_id)).filter((n: string) => n.length === 10));
    if (remoteStudents && remoteNidSet.size > 0 && localStudents.some((s) => isTempId(s.id) && remoteNidSet.has(normStudentNid(s.national_id)))) {
      saveToStorage(
        'students',
        localStudents.filter((s) => !(isTempId(s.id) && remoteNidSet.has(normStudentNid(s.national_id))))
      );
    }
    put('students', remoteStudents, setStudents, { allowEmpty: allowEmptyFor('students', 'students') });
    if (!anyFailed('schools')) put('schools', res.schools, setSchools, { allowEmpty: allowEmptyFor('schools', 'schools') });
    if (!anyFailed('tuition', 'expenses', 'transactions', 'cheques')) put('transactions', res.transactions, setTransactions, { allowEmpty: allowEmptyFor('transactions', 'tuition', 'expenses', 'transactions', 'cheques') });
    if (!anyFailed('bank')) put('bank_txs', res.bankTransactions, setBankTransactions, { allowEmpty: allowEmptyFor('bankTransactions', 'bank') });
    if (!anyFailed('cheques')) put('cheques', res.cheques, setCheques, { allowEmpty: allowEmptyFor('cheques', 'cheques') });
    if (!anyFailed('categories')) put('categories', res.categories, setCategories, { allowEmpty: allowEmptyFor('categories', 'categories') });
    if (!anyFailed('managers')) put('users', res.managers, setUsers, { allowEmpty: allowEmptyFor('managers', 'managers') });
    if (!anyFailed('staff')) put('staff_members', res.staff, setStaffMembers, { allowEmpty: allowEmptyFor('staff', 'staff') });
    if (!anyFailed('messages')) put('senior_msgs', res.messages, setSeniorMessages, { allowEmpty: allowEmptyFor('messages', 'messages') });
    if (!anyFailed('staffWorkLogs')) put('staff_work_logs', res.staffWorkLogs, setStaffWorkLogs, { allowEmpty: allowEmptyFor('staffWorkLogs', 'staffWorkLogs') });
    if (!anyFailed('payroll')) put('payroll_payments', res.payroll, setPayrollPayments, { allowEmpty: allowEmptyFor('payroll', 'payroll') });
    if (!anyFailed('bankAccounts')) put('bank_accounts', res.bankAccounts, setBankAccounts, { allowEmpty: allowEmptyFor('bankAccounts', 'bankAccounts') });
    if (!anyFailed('claimSettlements')) put('claim_settlements', res.claimSettlements, setClaimSettlements, { allowEmpty: allowEmptyFor('claimSettlements', 'claimSettlements') });
    if (!anyFailed('smsLogs')) {
      put('sms_logs', res.smsLogs, setSmsLogs, { allowEmpty: allowEmptyFor('smsLogs', 'smsLogs') });
      put('announcement_sms_logs', res.announcementSmsLogs, setAnnouncementSmsLogs, { allowEmpty: allowEmptyFor('announcementSmsLogs', 'smsLogs') });
    }
    // تازه‌سازی سبک (فقط بانک): آمار و زمان آخرین همگام‌سازی کامل را تغییر نمی‌دهد.
    if (applyOpts.light) return;
    if (res.stats) {
      setSyncStats(res.stats);
      saveToStorage('sync_stats', res.stats);
    }
    const timeStr =
      jalaliFromGregorian(new Date().toISOString()) +
      ' ' +
      new Date().toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' });
    setLastSyncTime(timeStr);
    saveToStorage('last_sync_time', timeStr);
    setSyncStatus('synced');
    setSyncError(res.partialError || null);
  };

  const syncLock = useRef<Promise<boolean> | null>(null);
  // مهر آخرین تغییرِ شیت در آخرین همگام‌سازی کامل و موفق؛ برای پرهیز از دریافت بی‌دلیل.
  const lastStamp = useRef<string | null>(null);
  const lastFullSyncAt = useRef(0);
  const bankRefreshAt = useRef(0);
  // Coalesce rapid queue() calls so drainOutbox can form real server-side batches.
  const queuedSyncTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const queuedSyncPull = useRef(false);
  const bankRefreshLock = useRef<Promise<boolean> | null>(null);
  const syncAgain = useRef(false);
  const syncAgainPull = useRef(false);

  /**
   * One sync at a time; a request made while syncing triggers one more pass afterwards.
   * `pull: false` only sends queued changes (used right after the user saves something) so
   * saving does not re-download the whole database every time.
   * A watchdog frees the lock if a pass never finishes, so one bad connection can no longer
   * leave every later sync waiting on a stuck one.
   */
  const syncWithGoogleSheets = (targetSheetId?: string, opts: { pull?: boolean } = {}): Promise<boolean> => {
    const wantPull = opts.pull !== false;
    if (syncLock.current) {
      syncAgain.current = true;
      if (wantPull) syncAgainPull.current = true;
      return syncLock.current;
    }
    let timedOut = false;
    let p!: Promise<boolean>;
    let watchdog: ReturnType<typeof setTimeout> | null = null;
    const resetWatchdog = () => {
      if (timedOut) return;
      if (watchdog) clearTimeout(watchdog);
      watchdog = setTimeout(() => {
        timedOut = true;
        if (syncLock.current === p) syncLock.current = null;
        setSyncProgress(0);
        setSyncStageText('');
        setSyncStatus('error');
        setSyncError('همگام‌سازی بیش از حد طول کشید و متوقف شد؛ اینترنت ضعیف است. تغییرات روی گوشی ذخیره‌اند؛ دوباره تلاش کنید.');
      }, 150000);
    };
    resetWatchdog();
    p = (async () => {
      try {
        let ok = await runSync(targetSheetId, wantPull, resetWatchdog);
        let guard = 0;
        while (syncAgain.current && guard++ < 3 && !timedOut) {
          const again = syncAgainPull.current;
          syncAgain.current = false;
          syncAgainPull.current = false;
          resetWatchdog();
          ok = await runSync(targetSheetId, again, resetWatchdog);
        }
        return ok;
      } finally {
        if (watchdog) clearTimeout(watchdog);
        if (!timedOut && syncLock.current === p) syncLock.current = null;
      }
    })();
    syncLock.current = p;
    return p;
  };

  const ensureOnlineSession = async (): Promise<boolean> => {
    const existingToken = typeof localStorage !== 'undefined' && !!localStorage.getItem('school_finance_auth_token');
    if (existingToken) return true;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
    if (bgAuthPromiseRef.current) {
      const ok = await bgAuthPromiseRef.current;
      if (ok) return true;
    }
    const cred = sessionCredRef.current;
    if (!cred) return false;
    let p: Promise<boolean> | null = null;
    p = (async () => {
      try {
        const res = await apiLogin(cred.username, cred.password);
        if (res.success && res.user) {
          const freshUser = normalizeAuthenticatedUser(res.user as User);
          await saveOfflineCredential(freshUser, cred.password);
          lastSessionAuthErrorRef.current = null;
          setIsOfflineSession(false);
          try { localStorage.removeItem('school_finance_offline_session'); } catch {}
          setCurrentUserState((prev) => (prev && prev.username === cred.username ? freshUser : prev));
          return true;
        }
        if (res.kind === 'credentials' || res.kind === 'locked') {
          sessionCredRef.current = null;
          if (/غیرفعال|اشتباه/.test(String(res.error || ''))) {
            removeOfflineCredential(cred.username);
          }
          try { localStorage.removeItem('school_finance_auth_token'); } catch {}
          setCurrentUserState((prev) => (prev && prev.username === cred.username ? null : prev));
        } else {
          lastSessionAuthErrorRef.current = res.error || NET_MESSAGES.server;
        }
        return false;
      } catch (err: any) {
        const c = classifyFetchError(err);
        lastSessionAuthErrorRef.current = c.message;
        return false;
      } finally {
        if (bgAuthPromiseRef.current === p) bgAuthPromiseRef.current = null;
      }
    })();
    bgAuthPromiseRef.current = p;
    return p;
  };

  /**
   * همگام‌سازی خودکار (دوره‌ای / برگشت به برنامه / برگشتن اینترنت): اگر فایل شیت از آخرین دریافت کامل تغییری
   * نکرده باشد فقط صف ارسال خالی می‌شود و جدول‌ها دوباره دانلود نمی‌شوند. دکمه‌های دستی همیشه کامل همگام می‌کنند.
   */
  const syncIfChanged = async (): Promise<boolean> => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
    if (typeof localStorage !== 'undefined' && !localStorage.getItem('school_finance_auth_token')) {
      const authed = await ensureOnlineSession();
      if (!authed) return false;
    }
    const stale = Date.now() - lastFullSyncAt.current > 10 * 60 * 1000;
    if (!stale && lastStamp.current) {
      const stamp = await fetchSyncStamp(DEFAULT_WEBAPP_URL);
      if (stamp && stamp === lastStamp.current) return syncWithGoogleSheets(spreadsheetId, { pull: false });
    }
    return syncWithGoogleSheets(spreadsheetId);
  };

  const refreshBankData = async (opts: { force?: boolean } = {}): Promise<boolean> => {
    if (bankRefreshLock.current) return bankRefreshLock.current;
    // تا ۲۰ ثانیه بعد از آخرین تازه‌سازی دوباره درخواست نمی‌دهیم (باز و بسته شدن پشت‌سرهم صفحه).
    if (!opts.force && Date.now() - bankRefreshAt.current < 20000) return true;
    const p = (async () => {
      try {
        await bigReady;
        // فقط بانک و حساب‌های بانکی؛ مدرسه‌ها و تراکنش‌ها برای نام مدرسه و شناسه‌ی تطبیق‌ها لازم‌اند اما اعمال نمی‌شوند.
        const res = await loadDataFromAppsScript(DEFAULT_WEBAPP_URL, { only: ['bank', 'bankAccounts', 'schools', 'transactions'] });
        if (!res.success) return false;
        const apply = { ...res, failedParts: [...(res.failedParts || []), 'schools', 'transactions', 'tuition', 'expenses', 'cheques'] };
        applyRemoteData(apply, { light: true });
        if (Array.isArray(res.bankTransactions) && res.bankTransactions.length) {
          const matchedBankByTxId = new Map<number, number>();
          const matchedBankIds = new Set<number>();
          res.bankTransactions.forEach((b) => {
            if (b.reconciled && b.matched_transaction_id) matchedBankByTxId.set(Number(b.matched_transaction_id), Number(b.id));
            if (b.reconciled) matchedBankIds.add(Number(b.id));
          });
          if (matchedBankByTxId.size || matchedBankIds.size) {
            setTransactions((prev) => {
              let changed = false;
              const next = prev.map((t) => {
                const bid = matchedBankByTxId.get(Number(t.id)) ||
                  (!t.reconciled && t.bank_transaction_id && matchedBankIds.has(Number(t.bank_transaction_id)) ? Number(t.bank_transaction_id) : undefined);
                if (bid && (!t.reconciled || Number(t.bank_transaction_id || 0) !== bid)) {
                  changed = true;
                  return { ...t, reconciled: true, bank_transaction_id: bid };
                }
                return t;
              });
              return changed ? next : prev;
            });
          }
        }
        bankRefreshAt.current = Date.now();
        return !res.failedParts?.includes('bank');
      } catch {
        return false;
      } finally {
        bankRefreshLock.current = null;
      }
    })();
    bankRefreshLock.current = p;
    return p;
  };

  /** Light refresh of staff only (used when the staff screen opens) so edits made by other users show up at once. */
  const staffRefreshAt = useRef(0);
  const staffRefreshLock = useRef<Promise<boolean> | null>(null);
  const refreshStaffData = async (opts: { force?: boolean } = {}): Promise<boolean> => {
    if (staffRefreshLock.current) return staffRefreshLock.current;
    if (!opts.force && Date.now() - staffRefreshAt.current < 15000) return true;
    const p = (async () => {
      try {
        await bigReady;
        if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
        // Unsent local edits must reach the server first, otherwise the pull would race them.
        if (outboxSnapshot().some((e) => !e.failed && e.action.startsWith('staff_'))) {
          await syncWithGoogleSheets(spreadsheetId, { pull: false }).catch(() => false);
        }
        const res = await loadDataFromAppsScript(DEFAULT_WEBAPP_URL, { only: ['staff', 'schools'] });
        if (!res.success || (res.failedParts || []).includes('staff')) return false;
        const apply = { ...res, failedParts: [...(res.failedParts || []), 'schools', 'tuition', 'expenses', 'transactions', 'cheques', 'bank', 'bankAccounts', 'categories', 'managers', 'messages', 'staffWorkLogs', 'payroll', 'smsLogs'] };
        applyRemoteData(apply, { light: true });
        staffRefreshAt.current = Date.now();
        return true;
      } catch {
        return false;
      } finally {
        staffRefreshLock.current = null;
      }
    })();
    staffRefreshLock.current = p;
    return p;
  };

  const claimRefreshAt = useRef(0);
  const claimRefreshLock = useRef<Promise<boolean> | null>(null);
  const refreshClaimSettlements = async (opts: { force?: boolean } = {}): Promise<boolean> => {
    if (claimRefreshLock.current) return claimRefreshLock.current;
    if (!opts.force && Date.now() - claimRefreshAt.current < 15000 && claimSettlements.length > 0) return true;
    const p = (async () => {
      try {
        await bigReady;
        if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
        const data = await apiClaimSettlements();
        if (!data) return false;
        const deletedKeys = new Set(
          outboxSnapshot()
            .filter((e) => !e.failed && e.action === 'transaction_delete')
            .map((e) => String(e.payload?.id || ''))
        );
        const filtered = deletedKeys.size
          ? data.filter((s) => !s.transaction_id || !deletedKeys.has(String(s.transaction_id)))
          : data;
        setClaimSettlements(filtered);
        claimRefreshAt.current = Date.now();
        return true;
      } catch {
        return false;
      } finally {
        claimRefreshLock.current = null;
      }
    })();
    claimRefreshLock.current = p;
    return p;
  };

  const runSync = async (targetSheetId?: string, pull: boolean = true, onHeartbeat?: () => void): Promise<boolean> => {
    await bigReady;
    const sId = extractSpreadsheetId(targetSheetId || spreadsheetId || DEFAULT_SPREADSHEET_ID);
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setSyncProgress(0);
      setSyncStageText('');
      setSyncStatus('error');
      setSyncError(NET_MESSAGES.offline);
      return false;
    }
    let hasAuthToken = typeof localStorage !== 'undefined' && !!localStorage.getItem('school_finance_auth_token');
    if (!hasAuthToken) {
      await ensureOnlineSession();
      hasAuthToken = typeof localStorage !== 'undefined' && !!localStorage.getItem('school_finance_auth_token');
    }
    if (!hasAuthToken) {
      setSyncProgress(0);
      setSyncStageText('');
      setSyncStatus('error');
      if (sessionCredRef.current && lastSessionAuthErrorRef.current) {
        setSyncError(lastSessionAuthErrorRef.current);
      } else {
        setIsOfflineSession(true);
        setSyncError('این جلسه به صورت آفلاین باز شده است؛ برای همگام‌سازی ابری، تأیید رمز ورود آنلاین را بزنید.');
      }
      return false;
    }
    lastSessionAuthErrorRef.current = null;
    setIsOfflineSession(false);
    // Avoid flipping global syncStatus (full-app re-render + header banner shift) on quiet background push-only passes.
    if (pull) {
      setSyncStatus('syncing');
      setSyncError(null);
      setSyncProgress(20);
      setSyncStageText('بررسی صف تغییرات محلی...');
    } else {
      setSyncError(null);
    }

    // 1) Send everything the user recorded while offline (in order) BEFORE reading, so a
    //    pull can never overwrite or duplicate a change that is still waiting to be sent.
    let drain: DrainResult | null = null;
    try {
      setSyncStageText('ارسال تغییرات ذخیره‌شده به سرور ابری...');
      // Legacy queue entries created before account ownership was stored must be assigned
      // explicitly; never silently send them using whichever manager is currently logged in.
      const legacyPending = outboxSnapshot().filter((entry) => !entry.owner_username && !entry.failed).length;
      if (legacyPending > 0 && currentUser?.username && typeof window !== 'undefined') {
        const claim = window.confirm(
          `${legacyPending} تغییر قدیمی در صف گوشی هست که حساب ثبت‌کننده‌شان مشخص نیست.\n\nاگر این تغییرات را با حساب «${currentUser.name}» ثبت کرده‌اید، تأیید کنید تا به همین حساب متصل و ارسال شوند. اگر با حساب مدیر دیگری ثبت شده‌اند، لغو کنید و با همان حساب وارد شوید.\n\nدر صورت تردید، لغو کنید؛ اطلاعات پاک نمی‌شود.`
        );
        if (claim) await bindUnownedEntriesToAccount(currentUser.username);
      }
      drain = await drainOutbox(onOutboxSuccess, currentUser?.username, (p) => {
        onHeartbeat?.();
        if (!pull && p.total <= 1) return;
        const pct = p.total > 0 ? (pull ? Math.min(58, 20 + Math.round((p.sent / p.total) * 38)) : Math.round((p.sent / p.total) * 100)) : 35;
        setSyncProgress(pct);
        setSyncStageText(
          `ارسال صف در دسته‌های ${OUTBOX_BATCH_SIZE.toLocaleString('fa-IR')} تایی (${p.sent.toLocaleString('fa-IR')} از ${p.total.toLocaleString('fa-IR')} مورد ارسال شد)...`
        );
      });
      onHeartbeat?.();
      if (pull) setSyncProgress(45);
    } catch (e) {
      console.warn('Outbox drain notice:', e);
    }

    const authMessage = 'نشست شما منقضی شده است؛ دوباره وارد شوید تا تغییرات ذخیره‌شده ارسال شود.';

    // Send-only pass (right after the user saved something): no need to download everything again.
    if (!pull) {
      setSyncProgress(0);
      setSyncStageText('');
      if (drain?.authExpired) {
        setIsOfflineSession(true);
        setSyncStatus('error');
        setSyncError(authMessage);
        return false;
      }
      if (drain?.offline) {
        setSyncStatus('error');
        setSyncError(`ارسال انجام نشد؛ تغییرات روی گوشی ذخیره شده و خودکار ارسال می‌شود. ${NET_MESSAGES[drain.kind || 'network']}`);
        return false;
      }
      if (drain?.lockBusy) {
        setSyncStatus('error');
        setSyncError('سرور موقتاً شلوغ بود؛ موارد ارسال‌شده ثبت شدند و باقی صف در انتظار ماند. دوباره «ارسال صف» را بزنید.');
        return false;
      }
      setSyncStatus('synced');
      return true;
    }

    // What went wrong, if anything — used for a precise message at the end.
    let failure: { kind: NetErrorKind | 'auth'; message: string } | null = null;
    if (drain?.authExpired) {
      setIsOfflineSession(true);
      failure = { kind: 'auth', message: authMessage };
    }

    // 2) Google Apps Script Web App (authoritative backend)
    try {
      onHeartbeat?.();
      setSyncStageText('دریافت آخرین اطلاعات از سرور Google Sheets...');
      setSyncProgress(65);
      const stampPromise = fetchSyncStamp(DEFAULT_WEBAPP_URL);
      const gasResult = await loadDataFromAppsScript(DEFAULT_WEBAPP_URL, {
        onProgress: (done, total, label) => {
          onHeartbeat?.();
          const pct = total > 0 ? Math.min(88, 65 + Math.round((done / total) * 23)) : 75;
          setSyncProgress(pct);
          setSyncStageText(`دریافت ${label} (${done.toLocaleString('fa-IR')} از ${total.toLocaleString('fa-IR')})...`);
        },
      });
      if (gasResult && gasResult.success) {
        if (!gasResult.partialError) { lastStamp.current = await stampPromise; lastFullSyncAt.current = Date.now(); } else { lastStamp.current = null; }
        setSyncProgress(90);
        setSyncStageText('بروزرسانی داده‌ها و ثبت در حافظه...');
        const stillPendingBankBulk = outboxSnapshot().some(
          (e) => !e.failed && (e.action === 'bank_reconcile' || e.action === 'bank_upload')
        );
        if (!stillPendingBankBulk) {
          wholeTableJournal.current.delete('bank_txs');
          wholeTableJournal.current.delete('transactions');
        }
        const stillPendingSmsClear = outboxSnapshot().some(
          (e) => !e.failed && e.action === 'sms_logs_clear'
        );
        if (!stillPendingSmsClear) {
          wholeTableJournal.current.delete('sms_logs');
          wholeTableJournal.current.delete('announcement_sms_logs');
        }
        applyRemoteData(gasResult);
        const mapRemoteLogs = (rows: any[]): ActivityLog[] => rows.map((row: any) => ({
          id: String(row.id || ''),
          user_id: Number(row.user_id || 0),
          user_name: String(row.user_name || row.username || ''),
          school_id: row.school_id === '' || row.school_id == null ? undefined : (Number(String(row.school_id).split(/[;,،；]/)[0]) || undefined),
          school_name: row.school_name || gasResult.schools.find(s => String(s.id) === String(row.school_id))?.name || schools.find(s => String(s.id) === String(row.school_id))?.name,
          action: String(row.action || ''),
          description: String(row.description || ''),
          entity_type: row.entity_type || undefined,
          entity_id: row.entity_id || undefined,
          date: String(row.date || ''),
        }));
        if (currentUser?.role === 'senior' || currentUser?.role === 'admin') {
          if (Array.isArray(gasResult.activityLogs)) {
            setActivityLogs(mapRemoteLogs(gasResult.activityLogs));
          } else {
            // Fallback for older deployments: refresh audit logs without blocking sync completion.
            void postToAppsScript({ action: 'activity_logs', all: true }, DEFAULT_WEBAPP_URL)
              .then((audit: any) => {
                if (audit?.success && Array.isArray(audit.data)) setActivityLogs(mapRemoteLogs(audit.data));
              })
              .catch((auditError) => console.warn('Activity log refresh failed:', auditError));
          }
        }
        logActivity('همگام‌سازی ابری گوگل شیت', `دریافت ${gasResult.students.length} دانش‌آموز و ${gasResult.transactions.length} تراکنش`);
        if (drain && drain.sent > 0) refreshOutboxInfo();
        setSyncProgress(100);
        if (drain?.blockedAccount) {
          setSyncStatus('error');
          setSyncError(`${drain.blockedAccount} تغییر در صف متعلق به حساب دیگری است یا هنوز به حساب مشخصی متصل نشده؛ برای جلوگیری از ارسال با مجوز اشتباه، ارسال نشد. با حساب ثبت‌کننده وارد شوید.`);
          setSyncStageText('بخشی از صف به حساب فعلی تعلق ندارد');
          return false;
        }
        if (drain?.lockBusy && drain.pending > 0) {
          setSyncStatus('error');
          setSyncError(`سرور موقتاً شلوغ بود؛ ${drain.sent.toLocaleString('fa-IR')} مورد ارسال شد و ${drain.pending.toLocaleString('fa-IR')} مورد در صف باقی ماند. دوباره «ارسال صف» را بزنید.`);
          setSyncStageText('بخشی از صف در انتظار ارسال مجدد است');
          return false;
        }
        setSyncStageText('همگام‌سازی با موفقیت انجام شد');
        setTimeout(() => {
          setSyncProgress(0);
          setSyncStageText('');
        }, 1200);
        return true;
      }
      if (gasResult && gasResult.success !== true) {
        if (gasResult.errorKind === 'auth') setIsOfflineSession(true);
        // Preserve the detailed error returned by the sync service even when an older
        // backend/client path omits errorKind. Never replace it with the generic message.
        failure = {
          kind: gasResult.errorKind || 'server',
          message: String(gasResult.error || 'سرور پاسخ همگام‌سازی معتبر برنگرداند.'),
        };
      }
    } catch (e: any) {
      console.warn('Apps Script sync attempt notice:', e);
      const c = classifyFetchError(e);
      const detail = String(e?.message || '').trim();
      failure = { kind: c.kind, message: detail ? `خطا در مرحله دریافت اطلاعات از Apps Script: ${detail}` : c.message };
    }

    // 3) Direct Google Sheet export / fallback (read-only snapshot). Only worth trying when the
    //    server answered but its data was unusable; with no connection / slow server / expired
    //    login it would just add more waiting.
    if (!failure || failure.kind === 'server') {
      try {
        setSyncStageText('دریافت اطلاعات از نسخه پشتیبان شیت...');
        setSyncProgress(80);
        const result = await loadDataFromPublicGoogleSheet(sId, { skipAppsScript: true });
        if (result.success) {
          setSyncProgress(95);
          setSyncStageText('تکمیل همگام‌سازی پشتیبان...');
          if (!outboxSnapshot().some((e) => !e.failed && (e.action === 'bank_reconcile' || e.action === 'bank_upload'))) {
            wholeTableJournal.current.delete('transactions');
          }
          applyRemoteData(result);
          logActivity('همگام‌سازی اکسل گوگل شیت', `دریافت ${result.students.length} دانش‌آموز`);
          setSyncProgress(100);
          setSyncStageText('همگام‌سازی با موفقیت انجام شد');
          setTimeout(() => {
            setSyncProgress(0);
            setSyncStageText('');
          }, 1200);
          return true;
        }
      } catch (err: any) {
        console.warn('Public sheet sync attempt notice:', err);
      }
    }

    setSyncProgress(0);
    setSyncStageText('');
    setSyncStatus('error');
    setSyncError(failure?.message || 'همگام‌سازی انجام نشد؛ لطفاً اتصال اینترنت را بررسی کنید و دوباره تلاش کنید.');
    return false;
  };

  const loadPublicSheet = async (id?: string) => {
    return await syncWithGoogleSheets(id);
  };

  const addStudent = (data: Omit<Student, 'id' | 'parsian_code'>): Student => {
    const newId = nextTempId();
    const schoolObj = schools.find((s) => s.id === data.school_id);
    const parsian = buildParsianCode(data.national_id, data.school_id);
    const cleanFullName = String(data.name ?? '').normalize('NFC').trim();

    const newStudent: Student = {
      ...data,
      name: cleanFullName,
      id: newId,
      school_name: schoolObj?.name || 'مدرسه',
      parsian_code: parsian.fullCode,
      active: true,
      created_at: new Date().toISOString(),
    };

    setStudents((prev) => [newStudent, ...prev]);
    logActivity('افزودن دانش‌آموز', `ثبت دانش‌آموز ${newStudent.name} در ${newStudent.school_name}`, 'student', newId);
    queue('student_add', { ...buildStudentPayload(newStudent, 'add'), id: undefined }, { type: 'student', id: newId });
    return newStudent;
  };

  const updateStudent = (id: number, data: Partial<Student>) => {
    const s = students.find((x) => x.id === id);
    if (!s) return;
    const updated: Student = {
      ...s,
      ...data,
      name: data.name !== undefined ? String(data.name).normalize('NFC').trim() : s.name,
    };
    if (data.national_id || data.school_id) {
      const sid = data.school_id ?? s.school_id;
      const nid = data.national_id ?? s.national_id;
      updated.parsian_code = buildParsianCode(nid, sid).fullCode;
      const sc = schools.find((x) => x.id === sid);
      if (sc) updated.school_name = sc.name;
    }
    setStudents((prev) => prev.map((x) => (x.id === id ? updated : x)));
    const payload = buildStudentPayload(updated, 'update');
    void (async () => {
      // A student that was never sent: fold the edit into the queued add.
      if (isTempId(id) && await patchQueuedAdd('student', id, { ...payload, action: 'student_add', id: undefined })) return;
      queue('student_update', payload, { type: 'student:edit', id });
    })();
    logActivity('ویرایش دانش‌آموز', `ویرایش اطلاعات دانش‌آموز شناسه ${id}`, 'student', id);
  };

  const deleteStudent = (id: number) => {
    const student = students.find((s) => s.id === id);
    if (!student) return;
    const hasTransactions = transactions.some((t) => Number(t.student_id) === Number(id));
    if (hasTransactions) {
      console.warn(`دانش‌آموز ${id} دارای گردش مالی است و حذف فیزیکی مجاز نیست.`);
      return;
    }
    setStudents((prev) => prev.filter((s) => s.id !== id));
    void (async () => {
      if (isTempId(id) && await cancelQueued(id, ['student'], 'student')) return;
      queue('student_delete', buildStudentPayload({ id }, 'delete'), { type: 'student:edit', id });
    })();
    logActivity('حذف دانش‌آموز', `حذف دانش‌آموز ${student.name}`, 'student', id);
  };

  const withdrawStudent = (id: number) => {
    const student = students.find((s) => s.id === id);
    if (!student) return;
    const updated = { ...student, active: false };
    setStudents((prev) => prev.map((s) => (s.id === id ? updated : s)));
    void (async () => {
      if (isTempId(id) && await patchQueuedAdd('student', id, { active: false })) return;
      queue('student_update', buildStudentPayload(updated, 'update'), { type: 'student:edit', id });
    })();
    logActivity('انصراف از مدرسه', `دانش‌آموز ${student.name} غیرفعال شد`, 'student', id);
  };

  const mergeStudentDraftsLocally = (drafts: Array<Omit<Student, 'id' | 'parsian_code'>>) => {
    const normNid = (val: unknown) => {
      const d = normalizeSidaDigits(val).replace(/\D/g, '');
      return d.length > 0 && d.length <= 10 ? d.padStart(10, '0') : d;
    };
    setStudents((prev) => {
      const next = prev.map((item) => ({ ...item }));
      const idxByNid = new Map<string, number>();
      next.forEach((s, idx) => {
        const nid = normNid(s.national_id);
        if (nid.length === 10 && !idxByNid.has(nid)) idxByNid.set(nid, idx);
      });
      for (const st of drafts) {
        const nid = normNid(st.national_id);
        const sid = Number(st.school_id || currentUser?.school_id || schools[0]?.id || 1);
        const scObj = schools.find((sc) => sc.id === sid);
        const parsian = buildParsianCode(nid, sid);
        if (nid.length === 10 && idxByNid.has(nid)) {
          const existingIdx = idxByNid.get(nid)!;
          const old = next[existingIdx];
          next[existingIdx] = {
            ...old,
            name: String(st.name || old.name).normalize('NFC').trim(),
            grade: st.grade || old.grade,
            class_name: st.class_name || old.class_name || '',
            father_name: st.father_name || old.father_name || '',
            phone: st.phone || st.father_phone || old.phone || '',
            father_phone: st.father_phone || st.phone || old.father_phone || old.phone || '',
            mother_phone: st.mother_phone || old.mother_phone || '',
            home_phone: st.home_phone || old.home_phone || '',
            national_id: nid,
            shenasname_serial: st.shenasname_serial || old.shenasname_serial || '',
            birth_date: st.birth_date || old.birth_date || '',
            birth_place: st.birth_place || old.birth_place || '',
            gender: st.gender || old.gender || '',
            address: st.address || old.address || '',
            postal_code: st.postal_code || old.postal_code || '',
            notes: st.notes || old.notes || '',
            school_id: sid,
            school_name: st.school_name || scObj?.name || old.school_name,
            parsian_code: parsian.fullCode,
            active: st.active !== false,
            needs_fix: Boolean(st.needs_fix),
          };
        } else {
          const created: Student = {
            ...st,
            id: nextTempId(),
            name: String(st.name || '').normalize('NFC').trim(),
            national_id: nid,
            school_id: sid,
            school_name: st.school_name || scObj?.name || 'مدرسه',
            parsian_code: parsian.fullCode,
            active: st.active !== false,
            created_at: new Date().toISOString(),
          };
          next.unshift(created);
          if (nid.length === 10) idxByNid.set(nid, 0);
        }
      }
      saveToStorage('students', next);
      return next;
    });
  };

  const importStudents = async (
    newStudents: Array<Omit<Student, 'id' | 'parsian_code'>>,
    options: { mode?: 'upsert' | 'skip' } = { mode: 'upsert' }
  ) => {
    if (!newStudents.length) return { added: 0, updated: 0, skipped: 0, invalid: 0 };
    const mode = options.mode || 'upsert';
    const response: any = await postToAppsScript({
      action: 'students_import',
      mode,
      update_existing: mode === 'upsert',
      school_id: String(newStudents[0]?.school_id || currentUser?.school_id || schools[0]?.id || 1),
      students: newStudents.map((st) => ({
        name: String(st.name || '').trim(),
        grade: st.grade || '',
        class_name: st.class_name || '',
        father_name: st.father_name || '',
        phone: st.phone || st.father_phone || st.mother_phone || '',
        father_phone: st.father_phone || '',
        mother_phone: st.mother_phone || '',
        home_phone: st.home_phone || '',
        national_id: String(st.national_id || ''),
        shenasname_serial: st.shenasname_serial || '',
        birth_date: st.birth_date || '',
        birth_place: st.birth_place || '',
        gender: st.gender || '',
        address: st.address || '',
        postal_code: st.postal_code || '',
        notes: st.notes || '',
        school_id: st.school_id || currentUser?.school_id || schools[0]?.id || 1,
        active: st.active !== false,
      })),
    });
    if (!response?.success) throw new Error(response?.error || 'ورود گروهی در سرور انجام نشد.');

    const added = Number(response.added || 0);
    let updated = Number(response.updated || 0);
    let skipped = Number(response.skipped || 0);
    const invalid = Number(response.invalid || 0);

    // Compatibility fallback: if the live deployed Apps Script does not support upsert yet,
    // push core updates for existing matched students via outbox_batch student_update calls.
    if (mode === 'upsert' && !response.upsert_supported && skipped > 0) {
      const normNid = (val: unknown) => {
        const d = normalizeSidaDigits(val).replace(/\D/g, '');
        return d.length > 0 && d.length <= 10 ? d.padStart(10, '0') : d;
      };
      const existingByNid = new Map(
        students
          .filter((s) => !isTempId(s.id))
          .map((s) => [normNid(s.national_id), s] as const)
          .filter(([nid]) => nid.length === 10)
      );
      const updateItems: Array<Record<string, any>> = [];
      for (const st of newStudents) {
        const nid = normNid(st.national_id);
        const old = existingByNid.get(nid);
        if (!old) continue;
        const nextSchool = Number(st.school_id || old.school_id);
        const nextPhone = st.father_phone || st.phone || old.father_phone || old.phone || '';
        const nextMother = st.mother_phone || old.mother_phone || '';
        const changed =
          String(old.name || '').trim() !== String(st.name || '').trim() ||
          String(old.grade || '').trim() !== String(st.grade || '').trim() ||
          String(old.father_phone || old.phone || '').trim() !== String(nextPhone).trim() ||
          String(old.mother_phone || '').trim() !== String(nextMother).trim() ||
          Number(old.school_id) !== nextSchool ||
          old.active === false;
        if (changed) {
          updateItems.push({
            ...buildStudentPayload(
              {
                ...old,
                ...st,
                id: old.id,
                phone: nextPhone,
                father_phone: nextPhone,
                mother_phone: nextMother,
                school_id: nextSchool,
                active: true,
              },
              'update'
            ),
            request_id: `noor-upd-${old.id}-${nid}`,
          });
        }
      }
      for (let i = 0; i < updateItems.length; i += OUTBOX_BATCH_SIZE) {
        const chunk = updateItems.slice(i, i + OUTBOX_BATCH_SIZE);
        try {
          const batchRes: any = await postToAppsScript({ action: 'outbox_batch', items: chunk });
          if (batchRes?.success && Array.isArray(batchRes.results)) {
            const okCount = batchRes.results.filter((r: any) => r?.success).length;
            updated += okCount;
            skipped = Math.max(0, skipped - okCount);
          }
        } catch {
          // Best-effort fallback; local extended state is still updated cleanly below
        }
      }
    }

    mergeStudentDraftsLocally(newStudents);
    await syncWithGoogleSheets(spreadsheetId);
    mergeStudentDraftsLocally(newStudents);
    logActivity('ورود گروهی دانش‌آموزان', `افزودن ${added}، بروزرسانی ${updated}، ${skipped} بدون تغییر، ${invalid} نامعتبر`);
    return { added, updated, skipped, invalid };
  };

  const noor2SyncInFlight = useRef<Promise<any> | null>(null);

  const syncNoor2Students = async (force = false) => {
    if (noor2SyncInFlight.current) return await noor2SyncInFlight.current;
    const task = (async () => {
      let csvText = '';
      try {
        const bundled = await import('../assets/noor2_sida.csv?raw');
        if (typeof bundled?.default === 'string' && bundled.default.trim() && !/^\s*</.test(bundled.default)) {
          csvText = bundled.default;
        }
      } catch {
        // Fallback to static fetch if dynamic chunk loading fails
      }
      if (!csvText) {
        const resp = await fetch(NOOR2_SIDA_ASSET_PATH);
        if (!resp.ok) throw new Error('فایل لیست دانش‌آموزان نور ۲ در دسترس نیست.');
        const fetchedText = await resp.text();
        if (/^\s*<!doctype|^\s*<html/i.test(fetchedText)) {
          throw new Error('فایل لیست دانش‌آموزان نور ۲ در دسترس نیست.');
        }
        csvText = fetchedText;
      }
      const matrix = parseCsvMatrix(csvText);
      const parsed = parseSidaStudents(matrix, { defaultSchoolId: 2, schools });
      const drafts: ImportedStudentDraft[] = parsed.students;
      if (!drafts.length) throw new Error('هیچ دانش‌آموزی از فایل نور ۲ استخراج نشد.');

      mergeStudentDraftsLocally(drafts);

      const syncDoneKey = `${NOOR2_SIDA_SYNC_VERSION}_${extractSpreadsheetId(spreadsheetId)}`;
      const authToken = typeof localStorage !== 'undefined' ? localStorage.getItem('school_finance_auth_token') : null;
      const canPushServer = Boolean(authToken && authToken !== 'sync_direct') && (typeof navigator === 'undefined' || navigator.onLine !== false);
      if (!canPushServer) {
        return { added: 0, updated: drafts.length, skipped: 0, total: drafts.length };
      }

      const normNid = (val: unknown) => {
        const d = normalizeSidaDigits(val).replace(/\D/g, '');
        return d.length > 0 && d.length <= 10 ? d.padStart(10, '0') : d;
      };
      const existingByNid = new Map(
        students
          .filter((s) => !isTempId(s.id))
          .map((s) => [normNid(s.national_id), s] as const)
          .filter(([nid]) => nid.length === 10)
      );
      const needsServerPush = force || drafts.some((d) => {
        const ex = existingByNid.get(normNid(d.national_id));
        if (!ex) return true;
        return (
          Number(ex.school_id) !== 2 ||
          ex.name !== d.name ||
          ex.grade !== d.grade ||
          (ex.father_phone || ex.phone || '') !== (d.father_phone || d.phone || '') ||
          (ex.mother_phone || '') !== (d.mother_phone || '') ||
          (ex.class_name || '') !== (d.class_name || '') ||
          (ex.father_name || '') !== (d.father_name || '') ||
          (ex.notes || '') !== (d.notes || '')
        );
      });

      if (!needsServerPush) {
        try { localStorage.setItem(syncDoneKey, '1'); } catch { /* ignore */ }
        return { added: 0, updated: 0, skipped: drafts.length, total: drafts.length };
      }

      const res = await importStudents(drafts, { mode: 'upsert' });
      try { localStorage.setItem(syncDoneKey, '1'); } catch { /* ignore */ }
      return { added: res.added, updated: res.updated, skipped: res.skipped, total: drafts.length };
    })();

    noor2SyncInFlight.current = task;
    try {
      return await task;
    } finally {
      noor2SyncInFlight.current = null;
    }
  };

  useEffect(() => {
    if (!currentUser) return;
    const allowedSchools = userAssignedSchoolIds(currentUser);
    const canAccessNoor2 =
      currentUser.role === 'senior' ||
      currentUser.role === 'admin' ||
      Number(currentUser.school_id) === 2 ||
      allowedSchools.includes(2);
    if (!canAccessNoor2) return;
    const syncDoneKey = `${NOOR2_SIDA_SYNC_VERSION}_${extractSpreadsheetId(spreadsheetId)}`;
    let alreadySynced = false;
    try { alreadySynced = localStorage.getItem(syncDoneKey) === '1'; } catch { /* ignore */ }
    if (alreadySynced) return;
    void syncNoor2Students(false).catch((err) => {
      console.warn('Auto Noor 2 SIDA sync notice:', err);
    });
  }, [currentUser?.id, spreadsheetId]);

  /** Shared by debt / discount / payment: builds the local transaction and queues the server write. */
  const commitTuitionTx = (newTx: Transaction) => {
    setTransactions((prev) => [newTx, ...prev]);
    queue('tuition_add', buildTuitionPayload(newTx), { type: 'tuition', id: newTx.id });
  };

  const addTuitionDebt = (data: {
    student_id: number;
    amount: number;
    date: string;
    description: string;
    school_id?: number;
    debt_item_type?: Transaction['debt_item_type'];
    installment_index?: number;
    total_installments?: number;
  }): Transaction => {
    const newId = nextTempId();
    const student = students.find((s) => s.id === data.student_id);
    const schoolId = data.school_id || student?.school_id || currentUser?.school_id || 1;
    const schoolObj = schools.find((s) => s.id === schoolId);

    const newTx: Transaction = {
      id: newId,
      date: data.date,
      jalali_date: jalaliFromGregorian(data.date),
      school_id: schoolId,
      school_name: schoolObj?.name || student?.school_name,
      student_id: data.student_id,
      student_name: student?.name,
      student_grade: student?.grade,
      kind: 'شهریه_بدهی',
      amount: data.amount,
      debit: data.amount,
      credit: 0,
      description: data.description || 'شهریه تحصیلی مصوب',
      debt_item_type: data.debt_item_type || 'tuition',
      installment_index: data.installment_index,
      total_installments: data.total_installments,
      reconciled: true,
      review_status: 'approved',
    };

    commitTuitionTx(newTx);
    playTransactionSound();
    logActivity('ثبت بدهی شهریه', `ثبت ${data.amount.toLocaleString('fa-IR')} ریال برای ${student?.name}`, 'transaction', newId);
    return newTx;
  };

  const addTuitionDiscount = (data: {
    student_id: number;
    amount: number;
    date: string;
    description: string;
    discount_reason: string;
    school_id?: number;
    attachment_url?: string;
  }): Transaction => {
    const newId = nextTempId();
    const student = students.find((s) => s.id === data.student_id);
    const schoolId = data.school_id || student?.school_id || currentUser?.school_id || 1;
    const schoolObj = schools.find((s) => s.id === schoolId);

    const newTx: Transaction = {
      id: newId,
      date: data.date,
      jalali_date: jalaliFromGregorian(data.date),
      school_id: schoolId,
      school_name: schoolObj?.name || student?.school_name,
      student_id: data.student_id,
      student_name: student?.name,
      student_grade: student?.grade,
      kind: 'تخفیف_شهریه',
      amount: data.amount,
      debit: 0,
      credit: data.amount,
      payment_method: 'تخفیف / بورسیه',
      description: data.description || `تخفیف شهریه (${data.discount_reason})`,
      discount_reason: data.discount_reason,
      attachment_url: data.attachment_url,
      reconciled: true,
      review_status: 'approved',
    };

    commitTuitionTx(newTx);
    playTransactionSound();
    logActivity('ثبت تخفیف شهریه', `تخفیف ${data.amount.toLocaleString('fa-IR')} ریال برای ${student?.name} (${data.discount_reason})`, 'transaction', newId);
    return newTx;
  };

  const addTuitionPayment = (data: {
    student_id: number;
    amount: number;
    date: string;
    description: string;
    payment_method: string;
    tracking_code?: string;
    pos_terminal_number?: string;
    bank_transaction_id?: number;
    school_id?: number;
    cheque_data?: {
      sayad_id?: string;
      due_date: string;
      in_favor_school: boolean;
      bank_name?: string;
      cheque_type?: 'sayad' | 'non_sayad' | 'gharzolhasane' | 'guarantee';
      cheque_number?: string;
      issuer_name?: string;
    };
    attachment_url?: string;
  }) => {
    const student = students.find((s) => s.id === data.student_id);
    const schoolId = data.school_id || student?.school_id || currentUser?.school_id || 1;
    const schoolObj = schools.find((s) => s.id === schoolId);
    const isSeniorUser = currentUser?.role === 'senior' || currentUser?.role === 'admin';

    if (data.payment_method === 'چک' && data.cheque_data) {
      const newChequeId = nextTempId();
      const cType = data.cheque_data.cheque_type || 'sayad';
      const typeLabel =
        cType === 'guarantee'
          ? 'چک ضمانتی'
          : cType === 'gharzolhasane'
          ? 'چک قرض‌الحسنه'
          : cType === 'non_sayad'
          ? 'چک غیر صیادی'
          : 'چک صیادی';

      // Same policy as the server: only a senior user can register a cheque that is already
      // confirmed; a school manager's cheque waits for senior confirmation.
      const confirmedNow = isSeniorUser && data.cheque_data.in_favor_school;
      const newCheque: Cheque = {
        id: newChequeId,
        sayad_id: data.cheque_data.sayad_id,
        cheque_number: data.cheque_data.cheque_number,
        bank_name: data.cheque_data.bank_name,
        cheque_type: cType,
        cheque_purpose: cType === 'guarantee' ? 'guarantee' : 'tuition',
        issuer_name: data.cheque_data.issuer_name || student?.name,
        student_id: data.student_id,
        student_name: student?.name || 'دانش‌آموز',
        school_id: schoolId,
        school_name: schoolObj?.name || 'مدرسه',
        amount: data.amount,
        due_date: data.cheque_data.due_date,
        issue_date: data.date,
        received_confirmed: isSeniorUser,
        in_favor_confirmed: confirmedNow,
        status: confirmedNow ? 'approved' : 'pending',
        note: data.description,
        attachment_url: data.attachment_url,
      };

      setCheques((prev) => [newCheque, ...prev]);
      logActivity(
        `ثبت دریافت ${typeLabel}`,
        `ثبت ${typeLabel} به مبلغ ${data.amount.toLocaleString('fa-IR')} ریال (${data.cheque_data.bank_name || 'بدون نام بانک'})`,
        'cheque',
        newChequeId
      );

      let txTempId: number | undefined;
      if (newCheque.status === 'approved') {
        txTempId = nextTempId();
        const newTx: Transaction = {
          id: txTempId,
          date: data.date,
          jalali_date: jalaliFromGregorian(data.date),
          school_id: schoolId,
          school_name: schoolObj?.name || student?.school_name,
          student_id: data.student_id,
          student_name: student?.name,
          student_grade: student?.grade,
          kind: 'شهریه',
          amount: data.amount,
          debit: 0,
          credit: data.amount,
          payment_method: 'چک',
          tracking_code: data.cheque_data.sayad_id,
          description: data.description || 'پرداخت با چک',
          reconciled: true,
          review_status: 'approved',
          attachment_url: data.attachment_url,
        };
        setTransactions((prev) => [newTx, ...prev]);
      }
      queue(
        'cheque_add',
        { ...buildChequePayload(newCheque), in_favor_school: data.cheque_data.in_favor_school },
        { type: 'cheque', id: newChequeId, extra: txTempId ? { tx_temp_id: txTempId } : undefined }
      );
      return undefined;
    }

    const initReviewStatus: 'approved' | 'pending' = isSeniorUser ? 'approved' : 'pending';
    const newTxId = nextTempId();
    const newTx: Transaction = {
      id: newTxId,
      date: data.date,
      jalali_date: jalaliFromGregorian(data.date),
      school_id: schoolId,
      school_name: schoolObj?.name || student?.school_name,
      student_id: data.student_id,
      student_name: student?.name,
      student_grade: student?.grade,
      kind: 'شهریه',
      amount: data.amount,
      debit: 0,
      credit: data.amount,
      payment_method: data.payment_method,
      tracking_code: data.tracking_code,
      pos_terminal_number: data.pos_terminal_number,
      bank_transaction_id: data.bank_transaction_id,
      description: data.description || `پرداخت شهریه (${data.payment_method})`,
      reconciled: data.payment_method === 'پول نقد' || Boolean(data.bank_transaction_id),
      review_status: initReviewStatus,
      registered_by: currentUser?.id,
      attachment_url: data.attachment_url,
    };

    commitTuitionTx(newTx);
    if (data.bank_transaction_id) {
      const bankId = Number(data.bank_transaction_id);
      touchLocal('bank_txs', bankId);
      setBankTransactions((prev) =>
        prev.map((item) =>
          Number(item.id) === bankId
            ? {
                ...item,
                reconciled: true,
                matched_transaction_id: newTxId,
                assigned_student_id: data.student_id,
                assigned_student_name: student?.name,
                assigned_purpose: student?.name ? `شهریه دانش‌آموز: ${student.name}` : newTx.description,
                school_id: schoolId,
                school_name: schoolObj?.name || item.school_name,
              }
            : item
        )
      );
    }
    playTransactionSound();
    logActivity(
      'ثبت دریافت شهریه',
      `دریافت ${data.amount.toLocaleString('fa-IR')} ریال از ${student?.name} (${isSeniorUser ? 'تأییدشده' : 'در انتظار تأیید ارشد'})`,
      'transaction',
      newTxId
    );
    return newTx;
  };

  const addBulkDebt = (data: { student_ids: number[]; amount: number; date: string; description: string; school_id: number }): number => {
    const schoolObj = schools.find((s) => s.id === data.school_id);
    const newTxs: Transaction[] = [];
    const pairs: Array<{ student_id: number; tmp: number }> = [];

    data.student_ids.forEach((stId) => {
      const tmp = nextTempId();
      const student = students.find((s) => s.id === stId);
      pairs.push({ student_id: stId, tmp });
      newTxs.push({
        id: tmp,
        date: data.date,
        jalali_date: jalaliFromGregorian(data.date),
        school_id: data.school_id,
        school_name: schoolObj?.name || student?.school_name,
        student_id: stId,
        student_name: student?.name,
        student_grade: student?.grade,
        kind: 'شهریه_بدهی',
        amount: data.amount,
        debit: data.amount,
        credit: 0,
        description: data.description || 'شهریه تحصیلی مصوب دوره',
        reconciled: true,
        review_status: 'approved',
      });
    });

    setTransactions((prev) => [...newTxs, ...prev]);
    queue(
      'tuition_bulk_debt',
      { student_ids: data.student_ids, amount: data.amount, date: data.date, description: data.description || 'شهریه تحصیلی مصوب دوره', school_id: data.school_id },
      { type: 'bulk_debt', id: pairs[0]?.tmp, extra: { pairs, temp_ids: pairs.map((p) => p.tmp) } }
    );
    logActivity('ثبت گروهی بدهی شهریه', `ثبت ${data.amount.toLocaleString('fa-IR')} ریال برای ${data.student_ids.length} دانش‌آموز`);
    return newTxs.length;
  };

  /** Decides which sheet row a transaction id belongs to. */
  const txRoute = (id: number, kind?: string): { base: 'tuition' | 'expense' | 'ledger'; pending: boolean } => {
    const pending = isTempId(id);
    if (pending) return { base: kind === 'هزینه' ? 'expense' : (kind === 'دریافت متفرقه' || kind === 'تسویه_مدیر' || kind === 'کمک به مجموعه') ? 'ledger' : 'tuition', pending };
    if (id >= 200000000) return { base: 'ledger', pending };
    if (id >= 100000) return { base: 'expense', pending };
    return { base: 'tuition', pending };
  };

  const deleteTransaction = (id: number) => {
    const tx = transactions.find((t) => t.id === id);
    if (!tx) return;
    const isSeniorUser = currentUser?.role === 'senior' || currentUser?.role === 'admin';
    if (!canDeleteTransaction(isSeniorUser, tx.registered_by, currentUser?.id)) return;
    if ((tx.review_status || 'approved') === 'approved' && !isSeniorUser) {
      setTransactions((prev) => prev.map((t) => t.id === id ? { ...t, review_status: 'delete_pending' } : t));
      logActivity('درخواست حذف تراکنش', `درخواست حذف تراکنش تأییدشده شناسه ${id} برای بررسی مدیر ارشد`, 'transaction', id);
      queue('transaction_delete_request', txRowRef(id), { type: 'tx:review', id });
      return;
    }
    const removeLocalClaimSettlement = (deletedTx: Transaction) => {
      if (deletedTx.kind !== 'تسویه_مدیر') return;
      const serverTxId = txServerId(deletedTx.id);
      const sourceId = deletedTx.source_id !== undefined ? String(deletedTx.source_id) : '';
      const target = claimSettlements.find(
        (s) => (sourceId && String(s.id) === sourceId) || (s.transaction_id !== undefined && String(s.transaction_id) === String(serverTxId))
      );
      const remaining = claimSettlements.filter((s) => s !== target && (!sourceId || String(s.id) !== sourceId) && (!s.transaction_id || String(s.transaction_id) !== String(serverTxId)));
      setClaimSettlements(remaining);
      if (target && target.expense_ids?.length) {
        const stillCovered = new Set<string>();
        remaining.forEach((s) => s.expense_ids.forEach((eid) => stillCovered.add(String(eid).trim())));
        const toRevert = new Set<number>();
        target.expense_ids.forEach((eid) => {
          const clean = String(eid).trim();
          if (clean && !stillCovered.has(clean)) toRevert.add(100000 + Number(clean));
        });
        if (toRevert.size > 0) {
          setTransactions((prev) =>
            prev.map((t) =>
              t.kind === 'هزینه' && toRevert.has(Number(t.id)) && t.payment_source === 'own_settled'
                ? { ...t, payment_source: 'own', payment_method: 'حساب شخصی مدیر (طلب)' }
                : t
            )
          );
        }
      }
    };
    setTransactions((prev) => prev.filter((t) => t.id !== id));
    removeLocalClaimSettlement(tx);
    logActivity('حذف تراکنش', `حذف تراکنش مالی شناسه ${id}`, 'transaction', id);
    const route = txRoute(id, tx.kind);
    void (async () => {
      if (route.pending) {
        const types = route.base === 'expense' ? ['expense'] : route.base === 'ledger' ? ['petty_income', 'complex_contribution'] : ['tuition'];
        if (await cancelQueued(id, types, 'tx')) return;
        return; // already being sent: the pending id is replaced and a later delete is not possible yet
      }
      const action = route.base === 'tuition' ? 'tuition_delete' : route.base === 'expense' ? 'expense_delete' : 'transaction_delete';
      queue(action, { id: txServerId(id) }, { type: 'tx:edit', id });
    })();
  };

  const unlinkAndDeleteTransaction = (id: number, bankId?: number) => {
    const isSeniorUser = currentUser?.role === 'senior' || currentUser?.role === 'admin';
    if (!isSeniorUser) return;
    const tx = transactions.find((t) => t.id === id);
    if (!tx) return;
    const matchedBank = bankTransactions.find(
      (item) =>
        (bankId && Number(item.id) === Number(bankId)) ||
        (item.reconciled && Number(item.matched_transaction_id || 0) === Number(id))
    );
    const resolvedBankId = Number(bankId || matchedBank?.id || tx.bank_transaction_id || 0);
    if (resolvedBankId > 0) {
      setBankTransactions((prev) =>
        prev.map((item) =>
          Number(item.id) === resolvedBankId
            ? { ...item, reconciled: false, matched_transaction_id: undefined }
            : item
        )
      );
      logActivity('لغو تطبیق بانکی', `لغو ارتباط ردیف بانکی شناسه ${resolvedBankId} پیش از حذف سند ${id}`, 'bank_transaction', resolvedBankId);
    }
    setTransactions((prev) =>
      prev
        .map((item) =>
          resolvedBankId > 0 && Number(item.bank_transaction_id) === resolvedBankId
            ? { ...item, reconciled: false, bank_transaction_id: undefined }
            : item
        )
        .filter((item) => item.id !== id)
    );
    if (tx.kind === 'تسویه_مدیر') {
      const serverTxId = txServerId(tx.id);
      const sourceId = tx.source_id !== undefined ? String(tx.source_id) : '';
      const target = claimSettlements.find(
        (s) => (sourceId && String(s.id) === sourceId) || (s.transaction_id !== undefined && String(s.transaction_id) === String(serverTxId))
      );
      const remaining = claimSettlements.filter((s) => s !== target && (!sourceId || String(s.id) !== sourceId) && (!s.transaction_id || String(s.transaction_id) !== String(serverTxId)));
      setClaimSettlements(remaining);
      if (target && target.expense_ids?.length) {
        const stillCovered = new Set<string>();
        remaining.forEach((s) => s.expense_ids.forEach((eid) => stillCovered.add(String(eid).trim())));
        const toRevert = new Set<number>();
        target.expense_ids.forEach((eid) => {
          const clean = String(eid).trim();
          if (clean && !stillCovered.has(clean)) toRevert.add(100000 + Number(clean));
        });
        if (toRevert.size > 0) {
          setTransactions((prev) =>
            prev.map((t) =>
              t.kind === 'هزینه' && toRevert.has(Number(t.id)) && t.payment_source === 'own_settled'
                ? { ...t, payment_source: 'own', payment_method: 'حساب شخصی مدیر (طلب)' }
                : t
            )
          );
        }
      }
    }
    logActivity('حذف تراکنش', `حذف تراکنش مالی شناسه ${id}`, 'transaction', id);
    const route = txRoute(id, tx.kind);
    void (async () => {
      if (resolvedBankId > 0 && !isTempId(resolvedBankId)) {
        await queue('bank_unmatch', { id: resolvedBankId }, { type: 'bank:unmatch', id: resolvedBankId });
      }
      if (route.pending) {
        const types = route.base === 'expense' ? ['expense'] : route.base === 'ledger' ? ['petty_income', 'complex_contribution'] : ['tuition'];
        await cancelQueued(id, types, 'tx');
        return;
      }
      const action = route.base === 'tuition' ? 'tuition_delete' : route.base === 'expense' ? 'expense_delete' : 'transaction_delete';
      await queue(action, { id: txServerId(id) }, { type: 'tx:edit', id });
    })();
  };

  const updateTransaction = (id: number, data: Partial<Transaction>) => {
    const tx = transactions.find((t) => t.id === id);
    const isClaimSettlement = tx?.kind === 'تسویه_مدیر';
    // A content edit (amount, date, description, tracking code, method, category...) sends non-settlement
    // transactions back to the approval queue. Claim settlements are edited directly by senior managers.
    const contentKeys: Array<keyof Transaction> = ['amount', 'date', 'school_id', 'description', 'comment', 'tracking_code', 'payment_method', 'payment_source', 'petty_cash_card', 'expense_category_name', 'expense_category_id'];
    const isContentEdit = contentKeys.some((k) => data[k] !== undefined);
    const requeue: Partial<Transaction> = isContentEdit
      ? (isClaimSettlement ? { review_status: 'approved', rejection_reason: undefined } : { review_status: 'pending', rejection_reason: undefined })
      : {};
    setTransactions((prev) => prev.map((t) => {
      if (t.id !== id) return t;
      const updated = { ...t, ...data, ...requeue };
      return data.amount !== undefined && Number.isFinite(Number(data.amount))
        ? withTransactionAmount(updated, Number(data.amount))
        : updated;
    }));
    if (tx && isClaimSettlement) {
      const serverTxId = txServerId(id);
      const sourceId = tx.source_id !== undefined ? String(tx.source_id) : '';
      setClaimSettlements((prev) =>
        prev.map((s) => {
          const hit = (sourceId && String(s.id) === sourceId) || (s.transaction_id !== undefined && String(s.transaction_id) === String(serverTxId));
          if (!hit) return s;
          return {
            ...s,
            ...(data.amount !== undefined ? { amount: Number(data.amount) } : {}),
            ...(data.date !== undefined ? { date: data.date } : {}),
            ...(data.tracking_code !== undefined ? { tracking_code: data.tracking_code } : {}),
            ...(data.description !== undefined ? { note: data.description } : data.comment !== undefined ? { note: data.comment } : {}),
            ...(data.attachment_url !== undefined ? { attachment_url: data.attachment_url || undefined } : {}),
          };
        })
      );
    }
    logActivity('ویرایش تراکنش', `ویرایش تراکنش شناسه ${id}${isContentEdit && !isClaimSettlement ? ' (بازگشت به صف تأیید)' : ''}`, 'transaction', id);
    if (!tx) return;
    const route = txRoute(id, tx.kind);
    const changes: Record<string, any> = {};
    if (data.amount !== undefined) changes.amount = data.amount;
    if (data.date !== undefined) changes.date = data.date;
    if (data.school_id !== undefined) changes.school_id = data.school_id;
    const desc = data.description !== undefined ? data.description : data.comment;
    if (desc !== undefined) changes.description = desc;
    if (data.tracking_code !== undefined) changes.tracking_code = data.tracking_code;
    if (route.base === 'tuition') {
      if (data.payment_method !== undefined) changes.payment_method = data.payment_method;
      if (data.discount_reason !== undefined) changes.discount_reason = data.discount_reason;
      if (data.attachment_url !== undefined) changes.attachment_url = data.attachment_url;
    }
    if (route.base === 'ledger' && data.attachment_url !== undefined) {
      if (isDataUrl(data.attachment_url)) {
        Object.assign(changes, attachmentUploadFields(data.attachment_url, `${isClaimSettlement ? 'claim_settlement' : 'tx'}_${txServerId(id)}_${Date.now()}`));
      } else if (data.attachment_url === '') {
        changes.attachment_url = '';
        changes.clear_attachment = true;
      }
    }
    if (route.base === 'expense') {
      const srcValue = data.payment_source !== undefined ? data.payment_source : data.payment_method;
      if (srcValue !== undefined) changes.payment_source = srcValue;
      if (data.petty_cash_card !== undefined) changes.petty_cash_card = data.petty_cash_card;
      if (data.expense_category_name !== undefined) changes.category = data.expense_category_name;
      if (data.expense_category_id !== undefined) changes.category_id = String(data.expense_category_id);
    }
    if (Object.keys(changes).length === 0) return; // only local flags (reconciled, review...) changed
    void (async () => {
      if (route.pending) {
        if (route.base === 'ledger') {
          const addChanges = { ...changes, ...(changes.description !== undefined ? { description: changes.description } : {}) };
          await patchQueuedAdd('petty_income', id, addChanges);
          await patchQueuedAdd('complex_contribution', id, addChanges);
        } else {
          await patchQueuedAdd(route.base === 'expense' ? 'expense' : 'tuition', id, changes);
        }
        return;
      }
      const action = route.base === 'tuition' ? 'tuition_update' : route.base === 'expense' ? 'expense_update' : 'transaction_update';
      queue(action, { id: txServerId(id), ...changes }, { type: 'tx:edit', id });
    })();
  };

  const reviewTx = (id: number, status: 'approved' | 'rejected', reason?: string) => {
    if (!(currentUser?.role === 'senior' || currentUser?.role === 'admin')) return;
    queue('transaction_review', buildReviewPayload(id, status, reason), { type: 'tx:review', id });
  };

  const approveTransaction = async (id: number): Promise<boolean> => {
    const tx = transactions.find((t) => t.id === id);
    if (tx?.review_status === 'delete_pending') {
      setTransactions((prev) => prev.filter((t) => t.id !== id));
      queue('transaction_delete_review', { ...txRowRef(id), status: 'approved' }, { type: 'tx:edit', id });
      playSuccessSound();
      logActivity('تأیید حذف تراکنش', `درخواست حذف تراکنش شناسه ${id} توسط مدیر ارشد تأیید شد`, 'transaction', id);
      return true;
    }
    if (tx && tx.review_status === 'approved' && !tx.rejection_reason) return true;
    setTransactions((prev) =>
      prev.map((t) => (t.id === id ? { ...t, review_status: 'approved', rejection_reason: undefined } : t))
    );
    playSuccessSound();
    logActivity('تأیید تراکنش مالی', `تأیید تراکنش شناسه ${id} توسط مدیر ارشد`, 'transaction', id);
    reviewTx(id, 'approved');
    return true;
  };

  const rejectTransaction = async (id: number, reason?: string): Promise<boolean> => {
    const tx = transactions.find((t) => t.id === id);
    if (tx?.review_status === 'delete_pending') {
      setTransactions((prev) => prev.map((t) => t.id === id ? { ...t, review_status: 'approved' } : t));
      queue('transaction_delete_review', { ...txRowRef(id), status: 'rejected', rejection_reason: reason || 'درخواست حذف رد شد' }, { type: 'tx:review', id });
      logActivity('رد درخواست حذف تراکنش', `درخواست حذف تراکنش شناسه ${id} رد شد`, 'transaction', id);
      playAlertSound();
      return true;
    }
    setTransactions((prev) =>
      prev.map((t) =>
        t.id === id ? { ...t, review_status: 'rejected', rejection_reason: reason || 'عدم تأیید توسط مدیریت ارشد' } : t
      )
    );
    playAlertSound();
    logActivity('رد تراکنش مالی', `رد تراکنش شناسه ${id} توسط مدیر ارشد: ${reason || 'عدم تأیید'}`, 'transaction', id);
    reviewTx(id, 'rejected', reason || 'عدم تأیید توسط مدیریت ارشد');
    return true;
  };

  const addExpense = (data: {
    category_id: string;
    category_name?: string;
    amount: number;
    date: string;
    tracking_code: string;
    payment_source: string;
    comment: string;
    school_id?: number;
    attachment_url?: string;
    petty_cash_card?: string;
    linked_account_name?: string;
    bank_transaction_id?: number;
  }): Transaction => {
    const isSeniorUser = currentUser?.role === 'senior' || currentUser?.role === 'admin';
    const initReviewStatus: 'approved' | 'pending' = isSeniorUser ? 'approved' : 'pending';

    const newId = nextTempId();
    const cat = categories.find((c) => c.id === data.category_id);
    const schoolId = data.school_id || currentUser?.school_id || 1;
    const schoolObj = schools.find((s) => s.id === schoolId);

    const newTx: Transaction = {
      id: newId,
      date: data.date,
      jalali_date: jalaliFromGregorian(data.date),
      school_id: schoolId,
      school_name: schoolObj?.name,
      tafsili_code: schoolObj?.tafsili_code || String(schoolId),
      kind: 'هزینه',
      amount: data.amount,
      debit: data.amount,
      credit: 0,
      expense_category_id: data.category_id,
      expense_category_name: data.category_name || cat?.name || 'هزینه‌های متفرقه',
      tracking_code: data.tracking_code,
      payment_method: data.payment_source,
      payment_source: data.payment_source,
      petty_cash_card: data.petty_cash_card,
      linked_account_name: data.linked_account_name,
      bank_transaction_id: data.bank_transaction_id,
      comment: data.comment,
      description: data.comment || `هزینه ${data.category_name || cat?.name || 'مدرسه'}`,
      reconciled: Boolean(data.bank_transaction_id),
      review_status: initReviewStatus,
      registered_by: currentUser?.id,
      attachment_url: data.attachment_url,
    };

    setTransactions((prev) => [newTx, ...prev]);
    if (data.bank_transaction_id) {
      const bankId = Number(data.bank_transaction_id);
      touchLocal('bank_txs', bankId);
      setBankTransactions((prev) =>
        prev.map((item) =>
          Number(item.id) === bankId
            ? {
                ...item,
                reconciled: true,
                matched_transaction_id: newId,
                assigned_purpose: data.category_name || cat?.name || data.comment,
                school_id: schoolId,
                school_name: schoolObj?.name || item.school_name,
              }
            : item
        )
      );
    }
    playTransactionSound();
    logActivity(
      'ثبت هزینه',
      `ثبت هزینه ${data.category_name || cat?.name || 'مدرسه'} به مبلغ ${data.amount.toLocaleString('fa-IR')} ریال (${isSeniorUser ? 'تأییدشده' : 'در انتظار تأیید ارشد'})`,
      'transaction',
      newId
    );
    queue('expense_add', buildExpensePayload(newTx), { type: 'expense', id: newId });
    return newTx;
  };

  const addPettyCashIncome = (data: { amount: number; date: string; tracking_code: string; comment: string; school_id: number; card: string; linked_account_name: string; bank_transaction_id: number }): Transaction => {
    const newId = nextTempId();
    const schoolObj = schools.find((s) => s.id === data.school_id);
    const newTx: Transaction = {
      id: newId, date: data.date, jalali_date: jalaliFromGregorian(data.date),
      school_id: data.school_id, school_name: schoolObj?.name,
      kind: 'دریافت متفرقه', amount: data.amount, debit: 0, credit: data.amount,
      payment_method: 'کارت تن‌خواه', payment_source: 'petty_cash', petty_cash_card: data.card,
      tracking_code: data.tracking_code, comment: data.comment,
      description: data.comment || 'واریزی به کارت تن‌خواه',
      reconciled: true, review_status: 'approved',
      bank_transaction_id: data.bank_transaction_id, linked_account_name: data.linked_account_name,
    };
    setTransactions((prev) => [newTx, ...prev]);
    logActivity('ثبت واریزی کارت تن‌خواه', `ثبت واریزی ${data.amount.toLocaleString('fa-IR')} ریال برای ${schoolObj?.name || 'مدرسه'}`, 'transaction', newId);
    queue('finance_transaction', buildPettyIncomePayload(newTx, currentUser?.name || 'مدیر تن‌خواه'), { type: 'petty_income', id: newId });
    return newTx;
  };

  const addComplexContribution: AppContextType['addComplexContribution'] = (data) => {
    const isSeniorUser = currentUser?.role === 'senior' || currentUser?.role === 'admin';
    const newId = nextTempId();
    const schoolId = Number.isFinite(Number(data.school_id)) ? Number(data.school_id) : (isSeniorUser ? 0 : (currentUser?.school_id || 1));
    const schoolObj = schoolId > 0 ? schools.find((s) => Number(s.id) === schoolId) : undefined;
    const initReviewStatus: 'pending' | 'approved' = isSeniorUser ? 'approved' : 'pending';
    const donor = data.donor_name?.trim();
    const baseDesc = data.description?.trim() || 'کمک به مجموعه';
    const fullDesc = donor && donor !== 'کمک به مجموعه' && !baseDesc.includes(donor)
      ? `اهداکننده: ${donor} | ${baseDesc}`
      : baseDesc;

    const newTx: Transaction = {
      id: newId,
      date: data.date,
      jalali_date: jalaliFromGregorian(data.date),
      school_id: schoolId,
      school_name: schoolId === 0 ? 'کل مجموعه' : (schoolObj?.name || 'مدرسه'),
      kind: 'کمک به مجموعه',
      amount: data.amount,
      debit: 0,
      credit: data.amount,
      payment_method: data.payment_method,
      payment_source: data.payment_method,
      tracking_code: data.tracking_code || '',
      bank_transaction_id: data.bank_transaction_id,
      linked_account_name: data.linked_account_name,
      description: fullDesc,
      reconciled: data.payment_method === 'پول نقد' || Boolean(data.bank_transaction_id),
      review_status: initReviewStatus,
      registered_by: currentUser?.id,
      attachment_url: data.attachment_url,
    };

    setTransactions((prev) => [newTx, ...prev]);
    if (data.bank_transaction_id) {
      const bankId = Number(data.bank_transaction_id);
      touchLocal('bank_txs', bankId);
      setBankTransactions((prev) =>
        prev.map((item) =>
          Number(item.id) === bankId
            ? {
                ...item,
                reconciled: true,
                matched_transaction_id: newId,
                assigned_purpose: `کمک به مجموعه — ${fullDesc}`,
                school_id: schoolId > 0 ? schoolId : item.school_id,
                school_name: schoolId > 0 ? (schoolObj?.name || item.school_name) : item.school_name,
              }
            : item
        )
      );
    }
    playTransactionSound();
    logActivity(
      'ثبت کمک به مجموعه',
      `ثبت کمک ${data.amount.toLocaleString('fa-IR')} ریال (${schoolId === 0 ? 'کل مجموعه' : (schoolObj?.name || 'مدرسه')})`,
      'transaction',
      newId
    );
    queue(
      'finance_transaction',
      buildComplexContributionPayload(newTx, donor),
      { type: 'complex_contribution', id: newId }
    );
    return newTx;
  };

  const deleteExpense = (id: number) => {
    deleteTransaction(id);
  };

  const updateExpense = (id: number, data: Partial<Transaction>) => {
    updateTransaction(id, data);
  };

  const addCategory = (name: string) => {
    const newId = tempStringId();
    const newCat: ExpenseCategory = { id: newId, name, active: true };
    setCategories((prev) => [...prev, newCat]);
    logActivity('افزودن سرفصل هزینه', `ثبت سرفصل ${name}`);
    queue('category_add', { name }, { type: 'category', id: newId });
  };

  const toggleCategory = (id: string, active: boolean) => {
    setCategories((prev) => prev.map((c) => (c.id === id ? { ...c, active } : c)));
    void (async () => {
      if (isTempId(id) && await patchQueuedAdd('category', id, { active })) return;
      queue('category_update', { id, active }, { type: 'category:edit', id });
    })();
  };

  const reviewCheque = (id: number, action: 'receive' | 'favor' | 'reject') => {
    const cheque = cheques.find((c) => c.id === id);
    if (!cheque) return { success: false, status: 'error', message: 'چک پیدا نشد' };

    let updatedStatus = cheque.status;
    let rec = cheque.received_confirmed;
    let fav = cheque.in_favor_confirmed;

    if (action === 'receive') {
      rec = true;
    } else if (action === 'favor') {
      fav = true;
    } else if (action === 'reject') {
      updatedStatus = 'rejected';
    }

    if (rec && fav && updatedStatus !== 'rejected') {
      updatedStatus = 'approved';
    }

    setCheques((prev) =>
      prev.map((c) => (c.id === id ? { ...c, received_confirmed: rec, in_favor_confirmed: fav, status: updatedStatus } : c))
    );

    let txTempId: number | undefined;
    if (updatedStatus === 'approved' && cheque.status !== 'approved') {
      txTempId = nextTempId();
      const student = students.find((s) => s.id === cheque.student_id);
      const newTx: Transaction = {
        id: txTempId,
        date: cheque.issue_date || todayGregorian(),
        jalali_date: jalaliFromGregorian(cheque.issue_date || todayGregorian()),
        school_id: cheque.school_id,
        school_name: cheque.school_name,
        student_id: cheque.student_id,
        student_name: cheque.student_name,
        student_grade: student?.grade,
        kind: 'شهریه',
        amount: cheque.amount,
        debit: 0,
        credit: cheque.amount,
        payment_method: 'چک',
        tracking_code: cheque.sayad_id,
        description: `پرداخت با چک ${cheque.sayad_id || cheque.cheque_number || ''} (سررسید: ${jalaliFromGregorian(cheque.due_date)})`,
        // تا وقتی چک سرحساب و وصول و با بانک تطبیق نخورده، روی موجودی بانک اثر ندارد.
        reconciled: false,
        review_status: 'approved',
      };
      setTransactions((prev) => [newTx, ...prev]);
    }

    queue('cheque_review', { id, review_action: action }, { type: 'cheque:review', id, extra: txTempId ? { tx_temp_id: txTempId } : undefined });
    logActivity('بررسی چک', `تغییر وضعیت چک ${cheque.sayad_id || cheque.cheque_number || id} به ${updatedStatus}`, 'cheque', id);

    return {
      success: true,
      status: updatedStatus,
      message:
        updatedStatus === 'approved'
          ? 'چک با موفقیت تأیید شد و پرداخت در ریز گردش ثبت گردید.'
          : updatedStatus === 'rejected'
          ? 'چک رد شد و از فهرست انتظار خارج گردید.'
          : 'تأیید ثبت شد؛ برای تأیید نهایی باید هر دو شرط تأیید دریافت و در وجه مدرسه احراز شوند.',
    };
  };

  const chequeCollection: AppContextType['chequeCollection'] = async (id, step, opts = {}) => {
    const cheque = cheques.find((c) => c.id === id);
    if (!cheque) return { success: false, message: 'چک پیدا نشد.' };
    if (isTempId(id)) return { success: false, message: 'این چک هنوز به سرور ارسال نشده است؛ ابتدا همگام‌سازی کنید.' };
    const res = await postToAppsScript({ action: 'cheque_collection', id, step, bank_account_id: opts.bank_account_id, date: opts.date });
    if (!res.success) {
      return { success: false, message: res.network ? 'اتصال برقرار نشد؛ اینترنت را بررسی و دوباره تلاش کنید.' : (res.error || 'انجام نشد.') };
    }
    const r: any = res;
    setCheques((prev) => prev.map((c) => (c.id === id ? {
      ...c,
      status: (r.status || c.status) as Cheque['status'],
      collection_status: (r.collection_status ?? c.collection_status ?? '') as Cheque['collection_status'],
      on_account_date: step === 'undo_on_account' ? undefined : (r.on_account_date || c.on_account_date),
      deposit_bank_account_id: step === 'undo_on_account' ? undefined : (r.deposit_bank_account_id ? Number(r.deposit_bank_account_id) : c.deposit_bank_account_id),
      cleared_date: r.cleared_date || c.cleared_date,
    } : c)));
    const label = ({ on_account: 'سرحساب شد', undo_on_account: 'سرحساب لغو شد', cleared: 'وصول شد', not_cleared: 'وصول نشد (برگشت)' } as const)[step];
    logActivity('وصول چک', `چک ${cheque.sayad_id || cheque.cheque_number || id}: ${label}`, 'cheque', id);
    // اگر چک برگشت خورد دفتر شهریه عوض شده است؛ دفتر را دوباره از سرور بگیر.
    if (step === 'not_cleared' || step === 'cleared') void syncWithGoogleSheets(spreadsheetId).catch(() => {});
    return {
      success: true,
      message: step === 'on_account' ? 'چک سرحساب شد. بعد از رسیدن سررسید وصول یا عدم وصول را تأیید کنید.'
        : step === 'undo_on_account' ? 'سرحساب چک لغو شد.'
        : step === 'cleared' ? 'وصول چک تأیید شد و مبلغ به حساب بانک واریز گردید؛ حالا در صفحه‌ی تطبیق بانک با صورتحساب تطبیق دهید.'
        : 'عدم وصول چک ثبت شد و پرداخت شهریه‌ی آن از دفتر دانش‌آموز برگشت خورد.',
    };
  };

  const returnCheque: AppContextType['returnCheque'] = async (id, opts = {}) => {
    const cheque = cheques.find((c) => c.id === id);
    if (!cheque) return { success: false, message: 'چک پیدا نشد.' };
    if (isTempId(id)) return { success: false, message: 'این چک هنوز به سرور ارسال نشده است؛ ابتدا همگام‌سازی کنید.' };
    const res = await postToAppsScript({ action: 'cheque_return', id, date: opts.date, reason: opts.reason });
    if (!res.success) {
      return { success: false, message: res.network ? 'اتصال برقرار نشد؛ اینترنت را بررسی و دوباره تلاش کنید.' : (res.error || 'عودت چک انجام نشد.') };
    }
    const r: any = res;
    setCheques((prev) => prev.map((c) => (c.id === id ? {
      ...c,
      status: 'returned',
      collection_status: 'returned',
      return_date: r.return_date || opts.date || c.return_date,
      return_reason: opts.reason || c.return_reason,
      return_reversed: !!r.return_reversed,
    } : c)));
    if (r.return_reversed && cheque.tuition_id) setTransactions((prev) => prev.filter((t) => t.id !== cheque.tuition_id));
    logActivity('عودت چک', `چک ${cheque.sayad_id || cheque.cheque_number || id} به صاحبش عودت داده شد${opts.reason ? ` (${opts.reason})` : ''}`, 'cheque', id);
    void syncWithGoogleSheets(spreadsheetId).catch(() => {});
    return {
      success: true,
      message: r.return_reversed
        ? 'چک به صاحبش عودت داده شد؛ پرداخت شهریه‌ی آن از دفتر دانش‌آموز برگشت خورد و در اسناد ثبت می‌شود.'
        : 'چک به صاحبش عودت داده شد.',
    };
  };

  const addDirectCheque = (chequeData: Omit<Cheque, 'id'>): Cheque => {
    const newChequeId = nextTempId();
    const newCheque: Cheque = {
      ...chequeData,
      id: newChequeId,
    };
    setCheques((prev) => [newCheque, ...prev]);
    const typeLabel =
      newCheque.cheque_type === 'guarantee'
        ? 'چک ضمانتی'
        : newCheque.cheque_type === 'gharzolhasane'
        ? 'چک قرض‌الحسنه'
        : newCheque.cheque_type === 'non_sayad'
        ? 'چک غیر صیادی'
        : 'چک صیادی';
    logActivity('ثبت چک', `ثبت ${typeLabel} به مبلغ ${newCheque.amount.toLocaleString('fa-IR')} ریال`, 'cheque', newChequeId);
    queue('cheque_add', buildChequePayload(newCheque), { type: 'cheque', id: newChequeId });
    return newCheque;
  };

  const deleteCheque = (id: number) => {
    setCheques((prev) => prev.filter((c) => c.id !== id));
    logActivity('حذف چک', `حذف چک شناسه ${id}`, 'cheque', id);
    void (async () => {
      if (isTempId(id) && await cancelQueued(id, ['cheque'], 'cheque')) return;
      queue('cheque_delete', { id }, { type: 'cheque:edit', id });
    })();
  };

  const updateCheque = (id: number, data: Partial<Cheque>) => {
    const before = cheques.find((c) => c.id === id);
    const changes: Record<string, any> = {};
    (['bank_name', 'cheque_number', 'issuer_name', 'cheque_purpose', 'cheque_type', 'due_date', 'issue_date', 'amount', 'sayad_id'] as const).forEach((k) => {
      if (data[k] !== undefined) changes[k] = data[k];
    });
    if (data.note !== undefined) changes.description = data.note;
    // A new photo (data URL) is uploaded to Drive by the server; an unchanged http(s) link is not sent again.
    const newImage = isDataUrl(data.attachment_url) ? data.attachment_url : undefined;
    const isContentEdit = Object.keys(changes).length > 0 || !!newImage;
    // Every content edit sends the cheque back to the approval queue; the payment it had created is taken back
    // (the server does the same and creates it again when the cheque is approved).
    const requeue: Partial<Cheque> = isContentEdit ? {
      status: 'pending', received_confirmed: false, in_favor_confirmed: false,
      collection_status: '', on_account_date: undefined, deposit_bank_account_id: undefined, tuition_id: undefined,
    } : {};
    setCheques((prev) => prev.map((c) => (c.id === id ? { ...c, ...data, ...requeue } : c)));
    if (isContentEdit && before?.tuition_id) setTransactions((prev) => prev.filter((t) => t.id !== before.tuition_id));
    logActivity('ویرایش مشخصات چک', `ویرایش چک شناسه ${id}${isContentEdit ? ' (بازگشت به صف تأیید)' : ''}`, 'cheque', id);
    if (!isContentEdit) return;
    const upload = newImage ? attachmentUploadFields(newImage, `cheque_${id}`) : {};
    void (async () => {
      if (isTempId(id) && await patchQueuedAdd('cheque', id, { ...changes, ...upload, ...(changes.issue_date ? { date: changes.issue_date } : {}) })) return;
      queue('cheque_update', { id, ...changes, ...upload }, { type: 'cheque:edit', id });
    })();
  };

  const computeReconciledState = (
    bankList: BankTransaction[],
    txList: Transaction[],
    chequeList: Cheque[],
    userList: User[],
    schoolList: School[] = schools,
    accountList: BankAccount[] = bankAccounts,
    autoExclude?: UnlinkedAutoExclude,
  ) => {
    if (!bankList.length || !txList.length) {
      return { matchedCount: 0, stateChanged: false, updatedBank: bankList, updatedTxs: txList };
    }
    let matchedCount = 0;
    let stateChanged = false;
    let bankCopied = false;
    let txCopied = false;
    let updatedBank = bankList;
    let updatedTxs = txList;
    const bankIdxById = new Map<number, number>();
    const txIdxById = new Map<number, number>();
    const bankById = new Map<number, BankTransaction>();
    const txById = new Map<number, Transaction>();
    const usedTxIds = new Set<number>();

    const ensureBankMutable = (bt: BankTransaction): BankTransaction => {
      if (!bankCopied) {
        updatedBank = bankList.map((b) => ({ ...b }));
        bankCopied = true;
        updatedBank.forEach((b, idx) => {
          bankById.set(Number(b.id), b);
          bankIdxById.set(Number(b.id), idx);
        });
      }
      return bankById.get(Number(bt.id)) || bt;
    };
    const ensureTxMutable = (t: Transaction): Transaction => {
      if (!txCopied) {
        updatedTxs = txList.map((x) => ({ ...x }));
        txCopied = true;
        updatedTxs.forEach((x, idx) => {
          txById.set(Number(x.id), x);
          txIdxById.set(Number(x.id), idx);
        });
      }
      return txById.get(Number(t.id)) || t;
    };

    const readJsonArray = (key: string): any[] => {
      try {
        const raw = localStorage.getItem(key);
        const parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed : [];
      } catch {
        return [];
      }
    };
    const savedPosTerminals = readJsonArray('school_finance_pos_terminals');
    const savedPettyCards = readJsonArray('school_finance_petty_cards');
    const savedPosAccounts = readJsonArray('school_finance_pos_accounts');
    const terminalReg = buildTerminalRegistry(savedPosTerminals, schoolList, savedPosAccounts);
    const pettyCardsList = savedPettyCards;

    // Pre-index accounts and manager petty-cash cards once (instead of scanning per row).
    const managersWithCards = userList
      .filter((u) => u.role === 'manager')
      .map((u) => ({
        user: u,
        cardDigits: latinDigits(String(u.petty_cash_card || '')).replace(/\D/g, ''),
        schoolIds: [
          Number(u.school_id || 0),
          ...(Array.isArray(u.school_ids) ? u.school_ids.map(Number) : []),
        ].filter((id) => id > 0),
      }))
      .filter((m) => m.cardDigits.length >= 4);

    const accountForBankRow = (bt: BankTransaction): BankAccount | null =>
      accountList.find((a) => rowBelongsToAccount(bt, a)) || null;

    const pushMap = <K, V>(map: Map<K, V[]>, key: K, val: V) => {
      const arr = map.get(key);
      if (arr) arr.push(val);
      else map.set(key, [val]);
    };

    const txsByBankId = new Map<number, Transaction[]>();
    const unreconciledEligibleByAmount = new Map<number, Transaction[]>();
    const unreconciledFeeByAmount = new Map<number, Transaction[]>();
    const unreconciledPosByAmount = new Map<number, Transaction[]>();
    const cardToCardTxByAmount = new Map<number, Transaction[]>();

    for (let i = 0; i < bankList.length; i++) {
      const b = bankList[i];
      const bid = Number(b.id);
      bankById.set(bid, b);
      bankIdxById.set(bid, i);
    }

    for (let i = 0; i < txList.length; i++) {
      const t = txList[i];
      const tid = Number(t.id);
      txById.set(tid, t);
      txIdxById.set(tid, i);
      const bRef = Number(t.bank_transaction_id || 0);
      if (bRef > 0) pushMap(txsByBankId, bRef, t);
      if (t.reconciled) {
        usedTxIds.add(tid);
        continue;
      }
      if (isAutoExcludedTx(tid, autoExclude)) continue;
      const amt = Number(t.amount || 0);
      if (amt <= 0) continue;
      if (!isBankEligibleTransaction(t, chequeList)) continue;
      pushMap(unreconciledEligibleByAmount, amt, t);
      if (isFeeExpenseTx(t)) pushMap(unreconciledFeeByAmount, amt, t);
      if (!isOutgoingKind(t.kind) && (normalizeTerminal(t.pos_terminal_number) || /کارت\s*خوان|پوز|pos/i.test(String(t.payment_method || '')))) {
        pushMap(unreconciledPosByAmount, amt, t);
      }
      if (
        t.kind !== 'تسویه_مدیر' &&
        t.kind !== 'شهریه_بدهی' &&
        t.kind !== 'تخفیف_شهریه' &&
        !isFeeExpenseTx(t) &&
        t.payment_source !== 'چک' &&
        t.payment_method !== 'چک' &&
        !(isOutgoingKind(t.kind) && t.payment_source === 'petty_cash') &&
        !normalizeTerminal(t.pos_terminal_number) &&
        !/کارت\s*خوان|پوز|pos/i.test(String(t.payment_method || t.payment_source || '')) &&
        Number.isFinite(safeDayDiff(t.date, t.date))
      ) {
        pushMap(cardToCardTxByAmount, amt, t);
      }
    }

    const getTx = (t: Transaction): Transaction => txById.get(Number(t.id)) || t;
    const getBank = (b: BankTransaction): BankTransaction => bankById.get(Number(b.id)) || b;

    const applyMatch = (btInput: BankTransaction, txInput: Transaction) => {
      const bt = ensureBankMutable(btInput);
      const matchedTx = ensureTxMutable(txInput);
      bt.reconciled = true;
      bt.matched_transaction_id = matchedTx.id;
      if (!bt.school_id && matchedTx.school_id) bt.school_id = matchedTx.school_id;
      if (matchedTx.student_id && !bt.assigned_student_id) bt.assigned_student_id = matchedTx.student_id;
      if (matchedTx.student_name && !bt.assigned_student_name) bt.assigned_student_name = matchedTx.student_name;
      if (!bt.assigned_purpose) {
        bt.assigned_purpose = matchedTx.student_name
          ? `شهریه دانش‌آموز: ${matchedTx.student_name}`
          : matchedTx.kind === 'هزینه'
            ? (matchedTx.expense_category_name ? `${matchedTx.expense_category_name}${matchedTx.description ? ` — ${matchedTx.description}` : ''}` : (matchedTx.description || 'هزینه'))
            : (matchedTx.description || 'تطبیق خودکار');
      }
      matchedTx.reconciled = true;
      matchedTx.bank_transaction_id = bt.id;
      usedTxIds.add(Number(matchedTx.id));
      matchedCount++;
      stateChanged = true;
    };

    // Step A: Repair one-sided desynced links where Bank row is already reconciled
    for (let i = 0; i < bankList.length; i++) {
      const bt = getBank(bankList[i]);
      if (!bt.reconciled || isAutoExcludedBank(bt.id, autoExclude)) continue;
      const linked = (bt.matched_transaction_id ? txById.get(Number(bt.matched_transaction_id)) : undefined) ||
        (txsByBankId.get(Number(bt.id))?.[0] ? getTx(txsByBankId.get(Number(bt.id))![0]) : undefined);
      if (linked && isAutoExcludedTx(linked.id, autoExclude)) continue;
      if (linked && (!linked.reconciled || Number(linked.bank_transaction_id || 0) !== Number(bt.id) || Number(bt.matched_transaction_id || 0) !== Number(linked.id))) {
        applyMatch(bt, linked);
      }
    }

    // Step A2: Repair ledger tx pointing to an already-reconciled bank row (or strip orphaned duplicate link)
    for (let i = 0; i < txList.length; i++) {
      const t = getTx(txList[i]);
      if (t.reconciled || !t.bank_transaction_id || isAutoExcludedTx(t.id, autoExclude)) continue;
      const bt = bankById.get(Number(t.bank_transaction_id));
      if (!bt || !bt.reconciled || isAutoExcludedBank(bt.id, autoExclude)) continue;
      const btMatchedId = Number(bt.matched_transaction_id || 0);
      if (!btMatchedId || btMatchedId === Number(t.id)) {
        applyMatch(bt, t);
      } else {
        const ownerTx = txById.get(btMatchedId);
        if (ownerTx && ownerTx.reconciled && Number(ownerTx.id) !== Number(t.id)) {
          ensureTxMutable(t).bank_transaction_id = undefined;
          stateChanged = true;
        }
      }
    }

    const compatible = (bt: BankTransaction, t: Transaction) => {
      if (bt.direction === 'withdrawal' && !isOutgoingKind(t.kind)) return false;
      if ((bt.direction === 'deposit' || bt.direction === 'pos_sale') && isOutgoingKind(t.kind)) return false;
      return true;
    };
    const txMatchesAllowedSchools = (t: Transaction, allowed: number[], _bt?: BankTransaction, isForeignPos?: boolean, hasCardOrPos?: boolean) => {
      if (t.kind === 'کمک به مجموعه' && Number(t.school_id || 0) === 0) {
        return !isForeignPos && !hasCardOrPos;
      }
      return !allowed.length || txSchoolIds(t).some((sid) => allowed.includes(sid));
    };

    // Step B (Tier 0): Recover explicit 1-to-1 links (O(1) lookup via txsByBankId / matched_transaction_id)
    for (let i = 0; i < bankList.length; i++) {
      const bt = getBank(bankList[i]);
      if (bt.reconciled || isAutoExcludedBank(bt.id, autoExclude)) continue;
      const feeRow = isBankFeeRow(bt);
      const candidates: Transaction[] = [];
      const seenCand = new Set<number>();
      const directByTxId = bt.matched_transaction_id ? txById.get(Number(bt.matched_transaction_id)) : undefined;
      if (directByTxId) { candidates.push(directByTxId); seenCand.add(Number(directByTxId.id)); }
      const byBank = txsByBankId.get(Number(bt.id));
      if (byBank) {
        for (const rawT of byBank) {
          const id = Number(rawT.id);
          if (!seenCand.has(id)) { candidates.push(getTx(rawT)); seenCand.add(id); }
        }
      }
      const explicitTx = candidates.find((t) => {
        if (t.reconciled || usedTxIds.has(Number(t.id)) || isAutoExcludedTx(t.id, autoExclude)) return false;
        if (!isBankEligibleTransaction(t, chequeList)) return false;
        if (Number(t.amount) !== Number(bt.amount)) return false;
        if (!compatible(bt, t)) return false;
        if (feeRow && isFeeExpenseTx(t)) return true;
        if (t.kind === 'کمک به مجموعه' && Number(t.school_id) === 0) return true;
        return !bt.school_id || txSchoolIds(t).includes(Number(bt.school_id));
      });
      if (explicitTx) applyMatch(bt, explicitTx);
    }

    // Cache account/owner metadata per unreconciled bank row for Step C and Step D.
    interface BankMeta {
      acc: BankAccount | null;
      owner: ReturnType<typeof ownerOfRow>;
      terminal: string;
      hasExplicitSchoolIds: boolean;
      cardManager?: User;
      cardManagerSchools?: number[];
      isFee: boolean;
      isCardToCardCandidate: boolean;
    }
    const bankMeta = new Map<number, BankMeta>();
    const getBankMeta = (bt: BankTransaction): BankMeta => {
      const bid = Number(bt.id);
      let hit = bankMeta.get(bid);
      if (hit) return hit;
      const acc = accountForBankRow(bt);
      const owner = ownerOfRow(bt, terminalReg, pettyCardsList, acc);
      const terminal = normalizeTerminal(bt.terminal_number);
      const bankCard = latinDigits(String(bt.source_card_number || bt.card_number || bt.bank_account || '')).replace(/\D/g, '');
      const cardMatch = bankCard.length >= 4
        ? managersWithCards.find((m) => bankCard.endsWith(m.cardDigits) || m.cardDigits.endsWith(bankCard))
        : undefined;
      const hasExplicitSchoolIds = Boolean(
        Array.isArray(acc?.school_ids) ? acc.school_ids.length > 0 : String(acc?.school_ids || '').trim(),
      );
      const isFee = isBankFeeRow(bt);
      const isCardToCardCandidate =
        !bt.reconciled &&
        !isShaparakAggregateRow(bt) &&
        Number(bt.amount || 0) > 0 &&
        !terminal &&
        bt.direction !== 'pos_sale' &&
        !isFee &&
        !findPettyCard(bt, pettyCardsList, acc) &&
        !owner.foreignAccount &&
        Number.isFinite(safeDayDiff(bt.date, bt.date));
      hit = {
        acc,
        owner,
        terminal,
        hasExplicitSchoolIds,
        cardManager: cardMatch?.user,
        cardManagerSchools: cardMatch?.schoolIds,
        isFee,
        isCardToCardCandidate,
      };
      bankMeta.set(bid, hit);
      return hit;
    };

    // Step C: Standard auto-matching tiers indexed by amount (O(B + T) instead of O(B * T))
    const cardToCardBankByAmount = new Map<number, BankTransaction[]>();
    for (let i = 0; i < bankList.length; i++) {
      const bt = getBank(bankList[i]);
      const amt = Number(bt.amount || 0);
      if (bt.reconciled || isAutoExcludedBank(bt.id, autoExclude) || isShaparakAggregateRow(bt) || amt <= 0) continue;
      const meta = getBankMeta(bt);
      const { acc, owner, terminal, hasExplicitSchoolIds, cardManager, cardManagerSchools, isFee } = meta;
      const amountCands = unreconciledEligibleByAmount.get(amt);
      if (amountCands && amountCands.length > 0) {
        const dedicatedAccountSchool = Number(acc?.school_id || 0);
        const strictSchools = owner.candidateSchoolIds.length
          ? owner.candidateSchoolIds
          : dedicatedAccountSchool > 0
            ? [dedicatedAccountSchool]
            : (bt.school_id && (terminal || cardManager) ? [Number(bt.school_id)] : []);
        const hasCardOrPos = Boolean(terminal || owner.cardNumber || cardManager);

        let codeHitsAll: Transaction[] = [];
        for (const rawT of amountCands) {
          const t = getTx(rawT);
          if (t.reconciled || usedTxIds.has(Number(t.id))) continue;
          if (!compatible(bt, t)) continue;
          if (!txMatchesAllowedSchools(t, strictSchools, bt, owner.foreignAccount, hasCardOrPos)) continue;
          if (bankMatchesTxCode(bt, t.tracking_code)) codeHitsAll.push(t);
        }
        if (!codeHitsAll.length && !hasCardOrPos && !hasExplicitSchoolIds && strictSchools.length <= 1) {
          for (const rawT of amountCands) {
            const t = getTx(rawT);
            if (t.reconciled || usedTxIds.has(Number(t.id))) continue;
            if (!compatible(bt, t)) continue;
            if (t.payment_source === 'petty_cash') continue;
            if (!extractBankCodes(t.tracking_code).some((c) => c.length >= 5)) continue;
            if (bankMatchesTxCode(bt, t.tracking_code)) codeHitsAll.push(t);
          }
        }
        const codeHits = bt.school_id && !strictSchools.length
          ? (() => {
              const sameSchool = codeHitsAll.filter((t) => txSchoolIds(t).includes(Number(bt.school_id)));
              if (sameSchool.length > 0) return sameSchool;
              const hasStrongCode = codeHitsAll.length === 1 && extractBankCodes(codeHitsAll[0].tracking_code).some((c) => c.length >= 5);
              return hasStrongCode ? codeHitsAll : [];
            })()
          : codeHitsAll;

        let matchedTx = codeHits.length === 1 && (
          safeDayDiff(bt.date, codeHits[0].date) <= WIDE_CODE_MATCH_DAYS ||
          (safeDayDiff(bt.date, codeHits[0].date) <= STRONG_CODE_MATCH_DAYS && extractBankCodes(codeHits[0].tracking_code).some((c) => c.length >= 5))
        ) ? codeHits[0] : undefined;
        if (!matchedTx && codeHits.length > 1) {
          const near = codeHits.filter((t) => safeDayDiff(bt.date, t.date) <= CODE_MATCH_DAYS);
          if (near.length === 1) matchedTx = near[0];
        }
        if (!matchedTx && cardManager && cardManagerSchools) {
          const pettyHits: Transaction[] = [];
          for (const rawT of amountCands) {
            const t = getTx(rawT);
            if (t.reconciled || usedTxIds.has(Number(t.id))) continue;
            if (t.payment_source !== 'petty_cash') continue;
            if (!cardManagerSchools.includes(Number(t.school_id))) continue;
            if (bt.school_id && Number(t.school_id) !== Number(bt.school_id)) continue;
            if (!compatible(bt, t)) continue;
            if (safeDayDiff(bt.date, t.date) <= CODE_MATCH_DAYS) pettyHits.push(t);
          }
          if (pettyHits.length === 1) matchedTx = pettyHits[0];
        }
        if (!matchedTx && terminal && owner.candidateSchoolIds.length) {
          const posCands = unreconciledPosByAmount.get(amt);
          if (posCands) {
            const posHits: Transaction[] = [];
            for (const rawT of posCands) {
              const t = getTx(rawT);
              if (t.reconciled || usedTxIds.has(Number(t.id))) continue;
              if (!owner.candidateSchoolIds.includes(Number(t.school_id))) continue;
              if (safeDayDiff(bt.date, t.date) <= 3) posHits.push(t);
            }
            if (posHits.length === 1) matchedTx = posHits[0];
          }
        }
        if (!matchedTx && isFee) {
          const feeCandsAll = unreconciledFeeByAmount.get(amt);
          if (feeCandsAll && feeCandsAll.length > 0) {
            const isSharedAccount = !!acc && !Number(acc.school_id || 0);
            const pickFeeMatch = (maxDays: number, restrictSchoolId: number): Transaction | undefined => {
              const feeCands = feeCandsAll
                .map(getTx)
                .filter((t) => {
                  if (t.reconciled || usedTxIds.has(Number(t.id))) return false;
                  if (restrictSchoolId && Number(t.school_id) !== restrictSchoolId) return false;
                  return safeDayDiff(bt.date, t.date) <= maxDays;
                })
                .sort((a, b) => safeDayDiff(bt.date, a.date) - safeDayDiff(bt.date, b.date) || Number(a.id) - Number(b.id));
              if (!feeCands.length) return undefined;
              const minDiff = safeDayDiff(bt.date, feeCands[0].date);
              const nearest = feeCands.filter((t) => safeDayDiff(bt.date, t.date) === minDiff);
              const distinctSchools = new Set(nearest.map((t) => Number(t.school_id)));
              if (nearest.length === 1 || distinctSchools.size === 1) return nearest[0];
              const rowDescNorm = normalizeBankText(bt.description);
              if (rowDescNorm.length >= 5) {
                const descHits = nearest.filter((t) => normalizeBankText(t.description).includes(rowDescNorm));
                const descSchools = new Set(descHits.map((t) => Number(t.school_id)));
                if (descHits.length === 1 || (descHits.length > 1 && descSchools.size === 1)) return descHits[0];
              }
              return undefined;
            };
            const strictSchool = owner.schoolId || Number(acc?.school_id || 0) || (isSharedAccount ? 0 : Number(bt.school_id || 0));
            matchedTx =
              (bt.school_id ? pickFeeMatch(CODE_MATCH_DAYS, Number(bt.school_id)) : undefined) ||
              pickFeeMatch(CODE_MATCH_DAYS, strictSchool) ||
              (bt.school_id ? pickFeeMatch(WIDE_CODE_MATCH_DAYS, Number(bt.school_id)) : undefined) ||
              pickFeeMatch(WIDE_CODE_MATCH_DAYS, strictSchool);
          }
        }
        if (matchedTx) {
          applyMatch(bt, matchedTx);
          continue;
        }
      }
      if (meta.isCardToCardCandidate) {
        pushMap(cardToCardBankByAmount, amt, bt);
      }
    }

    // Step D (Tier 3b): Strict 1-to-1 inter-bank card-to-card / bank-transfer fallback (indexed by amount!)
    const hasConflictingAlpha = (bt: BankTransaction, t: Transaction) => {
      const bAlpha = bankRowCodes(bt).filter((c) => /[A-Za-z]{2,}/.test(c));
      const tAlpha = extractBankCodes(t.tracking_code).filter((c) => /[A-Za-z]{2,}/.test(c));
      if (!bAlpha.length || !tAlpha.length) return false;
      return !bAlpha.some((bc) => tAlpha.some((tc) => sameBankCode(bc, tc)));
    };
    for (const [maxDays, guardDays] of [[1, 3], [3, 5]] as const) {
      cardToCardBankByAmount.forEach((bankBucket, amt) => {
        const txBucket = cardToCardTxByAmount.get(amt);
        if (!txBucket || !txBucket.length) return;
        for (const rawBt of bankBucket) {
          const bt = getBank(rawBt);
          if (bt.reconciled || isAutoExcludedBank(bt.id, autoExclude)) continue;
          const meta = getBankMeta(bt);
          const restrictToAllowed = meta.hasExplicitSchoolIds || meta.owner.candidateSchoolIds.length > 1;
          const txInGuard: Transaction[] = [];
          for (const rawT of txBucket) {
            const t = getTx(rawT);
            if (t.reconciled || usedTxIds.has(Number(t.id))) continue;
            if (!compatible(bt, t)) continue;
            if (restrictToAllowed && !txMatchesAllowedSchools(t, meta.owner.candidateSchoolIds, bt, meta.owner.foreignAccount, false)) continue;
            if (safeDayDiff(bt.date, t.date) <= guardDays) txInGuard.push(t);
          }
          if (txInGuard.length !== 1) continue;
          const hitTx = txInGuard[0];
          if (safeDayDiff(bt.date, hitTx.date) > maxDays) continue;
          if (hasConflictingAlpha(bt, hitTx)) continue;

          const bankInGuard: BankTransaction[] = [];
          for (const rawOb of bankBucket) {
            const ob = getBank(rawOb);
            if (ob.reconciled) continue;
            if (!compatible(ob, hitTx)) continue;
            const obMeta = getBankMeta(ob);
            const obRestrict = obMeta.hasExplicitSchoolIds || obMeta.owner.candidateSchoolIds.length > 1;
            if (obRestrict && !txMatchesAllowedSchools(hitTx, obMeta.owner.candidateSchoolIds, ob, obMeta.owner.foreignAccount, false)) continue;
            if (safeDayDiff(ob.date, hitTx.date) <= guardDays) bankInGuard.push(ob);
          }
          if (bankInGuard.length !== 1 || Number(bankInGuard[0].id) !== Number(bt.id)) continue;

          applyMatch(bt, hitTx);
        }
      });
    }

    return { matchedCount, stateChanged, updatedBank, updatedTxs };
  };

  const lastAutoReconcileSigRef = useRef<string>('');
  const lastReconcileInputSigRef = useRef<string>('');

  // Automatically repair desynced bank links and match standalone bank fees on startup and after every sync.
  // Guarded with a lightweight input fingerprint so routine approvals of already-eligible pending transactions
  // do not re-run reconciliation at all.
  useEffect(() => {
    if (!currentUser || (currentUser.role !== 'senior' && currentUser.role !== 'admin')) return;
    if (!bankTransactions.length || !transactions.length) return;

    let bankRecCount = 0;
    for (let i = 0; i < bankTransactions.length; i++) if (bankTransactions[i].reconciled) bankRecCount++;
    let txRecCount = 0;
    let txExcludedCount = 0;
    let txBankRefSum = 0;
    let txAmountSum = 0;
    for (let i = 0; i < transactions.length; i++) {
      const t = transactions[i];
      if (t.reconciled) txRecCount++;
      if (t.review_status === 'rejected' || t.review_status === 'delete_pending') txExcludedCount++;
      if (t.bank_transaction_id) txBankRefSum += Number(t.bank_transaction_id) || 0;
      txAmountSum += Number(t.amount) || 0;
    }
    const autoExclude = loadUnlinkedAutoExclude(extractSpreadsheetId(spreadsheetId));
    const inputSig = [
      bankTransactions.length, bankRecCount, bankTransactions[0]?.id || 0, bankTransactions[bankTransactions.length - 1]?.id || 0,
      transactions.length, txRecCount, txExcludedCount, txBankRefSum, txAmountSum, transactions[0]?.id || 0, transactions[transactions.length - 1]?.id || 0,
      cheques.length, bankAccounts.length, schools.length, users.length,
      autoExclude.bankIds.size, autoExclude.txIds.size,
    ].join('|');
    if (inputSig === lastReconcileInputSigRef.current) return;

    const runAutoReconcile = () => {
      lastReconcileInputSigRef.current = inputSig;
      const latestExclude = loadUnlinkedAutoExclude(extractSpreadsheetId(spreadsheetId));
      const { matchedCount, stateChanged, updatedBank, updatedTxs } = computeReconciledState(
        bankTransactions,
        transactions,
        cheques,
        users,
        schools,
        bankAccounts,
        latestExclude,
      );

      if (stateChanged) {
        setBankTransactions(updatedBank);
        setTransactions(updatedTxs);
      }

      const postUnrecFeeTxs = updatedTxs.filter(
        (t) =>
          !t.reconciled &&
          !isAutoExcludedTx(t.id, latestExclude) &&
          t.review_status !== 'rejected' &&
          t.review_status !== 'delete_pending' &&
          (isFeeExpenseTx(t) || Number(t.bank_transaction_id || 0) > 0),
      );
      const postUnrecBankFees = updatedBank.filter(
        (b) => !b.reconciled && !isAutoExcludedBank(b.id, latestExclude) && isBankFeeRow(b)
      );

      if (matchedCount === 0 && postUnrecFeeTxs.length === 0 && postUnrecBankFees.length === 0) return;

      const txIds = postUnrecFeeTxs.map((t) => Number(t.id)).sort((a, b) => a - b);
      const bankIds = postUnrecBankFees.map((b) => Number(b.id)).sort((a, b) => a - b);
      const postSig = `${txIds.length}:${txIds[0] || 0}:${txIds[txIds.length - 1] || 0}|${bankIds.length}:${bankIds[0] || 0}:${bankIds[bankIds.length - 1] || 0}`;

      const hasPendingBulk = outboxSnapshot().some(
        (e) => !e.failed && (e.action === 'bank_reconcile' || e.action === 'bank_upload'),
      );
      if (hasPendingBulk) {
        lastAutoReconcileSigRef.current = postSig;
        return;
      }

      const activeSchools = schools.filter((s) => s.active !== false);
      const inferredFeeSchoolId = (() => {
        if (activeSchools.length === 1) return Number(activeSchools[0].id);
        const candidates = new Set<number>();
        postUnrecBankFees.forEach((b) => {
          if (Number(b.school_id || 0) > 0) { candidates.add(Number(b.school_id)); return; }
          const acc = bankAccounts.find((a) =>
            (b.bank_account && (b.bank_account === a.account_number || b.bank_account === a.name || b.bank_account === String(a.id))) ||
            (b.account_suffix && String(a.account_number || '').replace(/\D/g, '').endsWith(String(b.account_suffix).replace(/\D/g, '')))
          );
          if (acc && Number(acc.school_id || 0) > 0) candidates.add(Number(acc.school_id));
        });
        return candidates.size === 1 ? Array.from(candidates)[0] : 0;
      })();

      const serverWorkNeeded =
        matchedCount > 0 ||
        postUnrecFeeTxs.some((t) => Number(t.bank_transaction_id || 0) > 0 || updatedBank.some((b) => !b.reconciled && isBankFeeRow(b) && Number(b.amount) === Number(t.amount))) ||
        (postUnrecBankFees.length > 0 && lastAutoReconcileSigRef.current !== postSig);

      if (serverWorkNeeded && (matchedCount > 0 || lastAutoReconcileSigRef.current !== postSig)) {
        lastAutoReconcileSigRef.current = postSig;
        queue('bank_reconcile', inferredFeeSchoolId ? { fee_school_id: inferredFeeSchoolId } : {});
      }
    };

    const ric = typeof window !== 'undefined' ? (window as any).requestIdleCallback : undefined;
    if (typeof ric === 'function') {
      const idleId = ric(runAutoReconcile, { timeout: 1200 });
      return () => {
        const cic = (window as any).cancelIdleCallback;
        if (typeof cic === 'function') cic(idleId);
      };
    }
    const timer = setTimeout(runAutoReconcile, 600);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser?.id, currentUser?.role, bankTransactions, transactions, cheques, bankAccounts, schools, users]);

  const reconcileBank = (opts?: { feeSchoolId?: number; silent?: boolean }) => {
    const autoExclude = loadUnlinkedAutoExclude(extractSpreadsheetId(spreadsheetId));
    const { matchedCount, stateChanged, updatedBank, updatedTxs } = computeReconciledState(
      bankTransactions,
      transactions,
      cheques,
      users,
      schools,
      bankAccounts,
      autoExclude,
    );

    if (stateChanged) {
      setBankTransactions(updatedBank);
      setTransactions(updatedTxs);
    }
    const unmatchedCount = updatedBank.filter((b) => !b.reconciled).length;
    const hasNonExcludedFeeRow = updatedBank.some(
      (b) => !b.reconciled && !isAutoExcludedBank(b.id, autoExclude) && isBankFeeRow(b)
    );
    // Avoid sending server-side bank_reconcile when there are no new non-excluded matches or fees,
    // so manually unlinked rows stay excluded from automatic reconciliation.
    if (
      (currentUser?.role === 'senior' || currentUser?.role === 'admin') &&
      (matchedCount > 0 || hasNonExcludedFeeRow)
    ) {
      const alreadyQueued = outboxSnapshot().some((e) => !e.failed && (e.action === 'bank_reconcile' || e.action === 'bank_upload'));
      if (!alreadyQueued) {
        const payload: Record<string, any> = opts?.feeSchoolId ? { fee_school_id: opts.feeSchoolId } : {};
        if (autoExclude.bankIds.size > 0) payload.exclude_bank_ids = Array.from(autoExclude.bankIds);
        if (autoExclude.txIds.size > 0) payload.exclude_tx_ids = Array.from(autoExclude.txIds);
        queue('bank_reconcile', payload);
      }
    }
    if (!opts?.silent) {
      logActivity('تطبیق هوشمند تراکنش‌های بانک', `${matchedCount} مورد تطبیق موفق، ${unmatchedCount} مورد نیازمند بررسی`);
    }
    return { matched: matchedCount, unmatched: unmatchedCount };
  };

  const applyBulkBankMatches = (matches: AutoMatch[], opts?: { feeSchoolId?: number; skipQueue?: boolean }): number => {
    if (!matches.length) return 0;
    const byBankId = new Map<number, AutoMatch>();
    const byTxId = new Map<number, AutoMatch>();
    const txById = new Map(transactions.map((t) => [Number(t.id), t]));
    matches.forEach((m) => {
      byBankId.set(Number(m.bankId), m);
      byTxId.set(Number(m.txId), m);
    });

    setBankTransactions((prev) =>
      prev.map((row) => {
        const m = byBankId.get(Number(row.id));
        if (!m) return row;
        const hit = txById.get(Number(m.txId));
        return {
          ...row,
          reconciled: true,
          matched_transaction_id: m.txId,
          assigned_student_id: row.assigned_student_id ?? hit?.student_id,
          assigned_student_name: row.assigned_student_name ?? hit?.student_name,
          assigned_purpose:
            row.assigned_purpose ||
            (hit?.student_name
              ? `شهریه دانش‌آموز: ${hit.student_name}`
              : hit?.expense_category_name
                ? `${hit.expense_category_name}${hit.description && hit.description !== hit.expense_category_name ? ` — ${hit.description}` : ''}`
                : (hit?.description || 'تطبیق خودکار')),
          // Once a shared-account row is matched, the transaction's school is the authoritative owner;
          // never preserve an old default school tag from the bank import.
          school_id: m.schoolId || hit?.school_id || row.school_id || 0,
        };
      })
    );

    setTransactions((prev) =>
      prev.map((t) => {
        const m = byTxId.get(Number(t.id));
        if (!m) return t;
        return { ...t, reconciled: true, bank_transaction_id: m.bankId };
      })
    );

    if (!opts?.skipQueue && (currentUser?.role === 'senior' || currentUser?.role === 'admin')) {
      const bankById = new Map(bankTransactions.map((b) => [Number(b.id), b]));
      matches
        .filter((m) => m.tier === 'petty_card' || m.tier === 'pos_terminal')
        .forEach((m) => {
          const row = bankById.get(Number(m.bankId));
          const matchedTx = txById.get(Number(m.txId));
          const route = matchedTx ? txRoute(matchedTx.id, matchedTx.kind) : undefined;
          if (row && matchedTx && route && !route.pending) {
            touchLocal('bank_txs', row.id);
            touchLocal('transactions', matchedTx.id);
            const sid = txServerId(matchedTx.id);
            queue(
              'bank_match',
              {
                ...(isTempId(row.id) ? {} : { id: row.id }),
                school_id: m.schoolId || row.school_id || matchedTx.school_id,
                date: row.date,
                amount: row.amount,
                tracking_code: row.tracking_code || row.reference_number || row.pos_reference_code || matchedTx.tracking_code || '',
                reference_number: row.reference_number || '',
                pos_reference_code: row.pos_reference_code || '',
                ...(route.base === 'ledger'
                  ? { transaction_id: sid }
                  : { source_type: route.base === 'expense' ? 'expense' : 'tuition', source_id: sid }),
              },
              { type: 'bank:match', id: matchedTx.id }
            );
          }
        });
      const needsServerReconcile = matches.some((m) => m.tier === 'bank_fee' || m.tier === 'reference');
      if (needsServerReconcile) {
        const alreadyQueued = outboxSnapshot().some(
          (e) => !e.failed && (e.action === 'bank_reconcile' || e.action === 'bank_upload')
        );
        if (!alreadyQueued) {
          queue('bank_reconcile', opts?.feeSchoolId ? { fee_school_id: opts.feeSchoolId } : {});
        }
      }
    }

    logActivity('تطبیق خودکار تراکنش‌های بانک', `${matches.length} مورد تطبیق داده شد`);
    return matches.length;
  };

  const manualReviewTransaction = (id: number, approve: boolean, note?: string) => {
    setTransactions((prev) =>
      prev.map((t) => (t.id === id ? { ...t, reconciled: approve, review_status: approve ? 'approved' : 'rejected', comment: note ? `${t.comment || ''} [${note}]` : t.comment } : t))
    );
    logActivity('بررسی دستی تطبیق تراکنش', `${approve ? 'تأیید' : 'رد'} تراکنش شناسه ${id}`, 'transaction', id);
    reviewTx(id, approve ? 'approved' : 'rejected', approve ? undefined : (note || 'رد توسط مدیر ارشد'));
  };

  // Local-only on purpose: removes the imported statement rows from THIS device. The rows stay in
  // the shared sheet, so nothing is lost for other devices or for accounting.
  const clearImportedBankTransactions = () => {
    setBankTransactions([]);
    saveToStorage('bank_txs', []);
    logActivity('پاک‌سازی صورتحساب بانکی', 'تمام ردیف‌های واردشدهٔ بانک و پوز از این دستگاه پاک شد؛ اسناد هزینه حذف نشدند.', 'bank', 0);
  };

  const importBankTransactions = (
    txs: Array<Omit<BankTransaction, 'id' | 'reconciled'> & { reconciled?: boolean }>,
    opts?: { feeSchoolId?: number },
  ) => {
    const newItems: BankTransaction[] = txs.map((t) => ({
      ...t,
      id: nextTempId(),
      reconciled: Boolean(t.reconciled),
    }));
    setBankTransactions((prev) => [...newItems, ...prev]);
    const matchedIds = new Set(newItems.filter((item) => item.reconciled && item.matched_transaction_id !== undefined).map((item) => Number(item.matched_transaction_id)));
    if (matchedIds.size) {
      setTransactions((prev) => prev.map((tx) => matchedIds.has(Number(tx.id)) ? { ...tx, reconciled: true } : tx));
    }
    if (newItems.length && (currentUser?.role === 'senior' || currentUser?.role === 'admin')) {
      queue(
        'bank_upload',
        {
          file_name: 'bank_statement',
          school_id: currentUser?.school_id || 1,
          ...(opts?.feeSchoolId ? { fee_school_id: opts.feeSchoolId } : {}),
          rows: txs.map((t) => ({ ...t, date: t.date })),
        },
        { type: 'bank_upload', id: newItems[0].id, extra: { temp_ids: newItems.map((i) => i.id) } }
      );
    }
    logActivity('ورود فایل صورتحساب بانک', `افزودن ${newItems.length} تراکنش بانکی جدید`);
    return newItems.length;
  };

  const unlinkBankMatch = (bankId: number) => {
    if (!(currentUser?.role === 'senior' || currentUser?.role === 'admin')) return;
    if (!bankId) return;
    const bankRow = bankTransactions.find((item) => Number(item.id) === Number(bankId));
    const linkedTxIds = transactions
      .filter(
        (item) =>
          Number(item.bank_transaction_id) === Number(bankId) ||
          (bankRow?.matched_transaction_id !== undefined &&
            Number(item.id) === Number(bankRow.matched_transaction_id))
      )
      .map((item) => Number(item.id));
    if (bankRow?.matched_transaction_id !== undefined) {
      linkedTxIds.push(Number(bankRow.matched_transaction_id));
    }

    // Persist auto-reconciliation exclusion so neither the unlinked bank row nor its transaction
    // is ever picked up again by automatic reconciliation (they stay available for manual matching).
    addUnlinkedAutoExclude(extractSpreadsheetId(spreadsheetId), [Number(bankId)], linkedTxIds);

    // Clear every local ledger reference to this bank row, even when the bank row is absent locally.
    setBankTransactions((prev) => prev.map((item) => Number(item.id) === Number(bankId)
      ? { ...item, reconciled: false, matched_transaction_id: undefined }
      : item));
    setTransactions((prev) => prev.map((item) =>
      Number(item.bank_transaction_id) === Number(bankId) ||
      (bankRow?.matched_transaction_id !== undefined && Number(item.id) === Number(bankRow.matched_transaction_id))
        ? { ...item, reconciled: false, bank_transaction_id: undefined }
        : item
    ));
    logActivity('لغو تطبیق بانکی', `لغو ارتباط ردیف بانکی شناسه ${bankId} با اسناد دفتر و خروج از تطبیق خودکار`, 'bank_transaction', bankId);
    queue('bank_unmatch', { id: bankId }, { type: 'bank:unmatch', id: bankId });
  };

  const updateBankTransaction = (id: number, data: Partial<BankTransaction>) => {
    const existing = bankTransactions.find((item) => item.id === id);
    if (data.reconciled && data.matched_transaction_id !== undefined) {
      // Explicit manual match clears auto-reconcile exclusion for both sides.
      removeUnlinkedAutoExclude(
        extractSpreadsheetId(spreadsheetId),
        [Number(id)],
        [Number(data.matched_transaction_id)]
      );
    }
    setBankTransactions((prev) => prev.map((item) => item.id === id ? { ...item, ...data } : item));
    logActivity('تخصیص تراکنش بانکی', `به‌روزرسانی توضیحات/تخصیص تراکنش بانکی شناسه ${id}`, 'bank_transaction', id);
    if (!existing) return;
    const merged = { ...existing, ...data };
    const touchesAssignment = ['assigned_student_id', 'assigned_student_name', 'assigned_purpose'].some((k) => k in data);
    if (touchesAssignment) {
      queue('bank_annotation', {
        school_id: merged.school_id,
        date: merged.date,
        amount: merged.amount,
        tracking_code: merged.tracking_code,
        bank_account: merged.bank_account,
        student_id: merged.assigned_student_id || '',
        student_name: merged.assigned_student_name || '',
        purpose: merged.assigned_purpose || '',
        direction: merged.direction || 'unknown',
        balance: merged.balance,
        card_number: merged.card_number || merged.source_card_number || merged.bank_account || '',
      }, { type: 'bank:edit', id });
    }
    if (data.matched_transaction_id !== undefined && data.reconciled && currentUser) {
      const matchedTx = transactions.find((t) => t.id === data.matched_transaction_id);
      const route = matchedTx ? txRoute(matchedTx.id, matchedTx.kind) : undefined;
      if (matchedTx && route && !route.pending) {
        touchLocal('bank_txs', id);
        touchLocal('transactions', matchedTx.id);
        const sid = txServerId(matchedTx.id);
        queue('bank_match', {
          ...(isTempId(id) ? {} : { id }),
          school_id: merged.school_id || matchedTx.school_id,
          date: merged.date,
          amount: merged.amount,
          tracking_code: merged.tracking_code || merged.reference_number || merged.pos_reference_code || matchedTx.tracking_code || '',
          reference_number: merged.reference_number || '',
          pos_reference_code: merged.pos_reference_code || '',
          ...(route.base === 'ledger'
            ? { transaction_id: sid }
            : { source_type: route.base === 'expense' ? 'expense' : 'tuition', source_id: sid }),
        }, { type: 'bank:match', id: matchedTx.id });
      }
    }
  };

  const addManager = (m: Omit<User, 'id'>) => {
    const newId = nextTempId();
    const { password, ...safeManager } = m;
    const assignedIds = [...new Set((safeManager.school_ids?.length ? safeManager.school_ids : (safeManager.school_id ? [safeManager.school_id] : [])).map(Number).filter((id) => id > 0))];
    const primarySchoolId = assignedIds[0];
    const assignedNames = assignedIds.map((id) => schools.find((school) => Number(school.id) === id)?.name).filter(Boolean);
    const newUser: User = {
      ...safeManager,
      id: newId,
      school_id: primarySchoolId,
      school_ids: assignedIds,
      school_name: assignedNames.join('، ') || undefined,
    };
    setUsers((prev) => [...prev, newUser]);
    if (password && newUser.username && newUser.active !== false) {
      void saveOfflineCredential(newUser, password);
    }
    queue('manager_add', { ...buildManagerPayload({ ...newUser, ...(password ? { password } : {}) }, 'add'), id: undefined }, { type: 'manager', id: newId });
    logActivity('افزودن مدیر جدید', `ثبت مدیر ${m.name} برای ${assignedNames.join('، ') || 'مدرسه'}`, 'manager', newId);
  };

  const updateManager = (id: number, m: Partial<User>) => {
    // Passwords are sent only to the authenticated server and never persisted in local state.
    const { password, ...safeChanges } = m;
    let updatedSnapshot: User | null = null;
    setUsers((prev) =>
      prev.map((u) => {
        if (u.id !== id) return u;
        const updated = { ...u, ...safeChanges };
        if (safeChanges.school_ids !== undefined || safeChanges.school_id !== undefined) {
          const assignedIds = [...new Set((safeChanges.school_ids?.length ? safeChanges.school_ids : (safeChanges.school_id ? [safeChanges.school_id] : [])).map(Number).filter((id) => id > 0))];
          updated.school_id = assignedIds[0];
          updated.school_ids = assignedIds;
          updated.school_name = assignedIds.map((schoolId) => schools.find((school) => Number(school.id) === schoolId)?.name).filter(Boolean).join('، ') || undefined;
        }
        updatedSnapshot = updated;
        return updated;
      })
    );
    const existingManager = users.find((u) => u.id === id);
    const resolvedManager = updatedSnapshot || (existingManager ? { ...existingManager, ...safeChanges } : null);
    if (resolvedManager?.username) {
      if (resolvedManager.active === false) {
        removeOfflineCredential(resolvedManager.username);
      } else if (password) {
        void saveOfflineCredential(resolvedManager, password);
      }
    }
    if (existingManager) {
      const payload = buildManagerPayload({ ...existingManager, ...safeChanges, ...(password ? { password } : {}), id }, 'update');
      void (async () => {
        if (isTempId(id) && await patchQueuedAdd('manager', id, { ...payload, action: 'manager_add', id: undefined })) return;
        queue('manager_update', payload, { type: 'manager:edit', id });
      })();
    }
    logActivity('ویرایش مدیر', `ویرایش مشخصات مدیر شناسه ${id}`, 'manager', id);
  };

  const deleteManager = (id: number) => {
    const existingManager = users.find((u) => u.id === id);
    if (existingManager?.username) removeOfflineCredential(existingManager.username);
    setUsers((prev) => prev.map((u) => u.id === id ? { ...u, active: false } : u));
    void (async () => {
      if (isTempId(id) && await cancelQueued(id, ['manager'], 'manager')) return;
      queue('manager_delete', buildManagerPayload({ id }, 'delete'), { type: 'manager:edit', id });
    })();
    logActivity('حذف مدیر', `حذف مدیر شناسه ${id}`, 'manager', id);
  };

  // حساب‌های پارسیان از روی همین فهرستِ همگام‌شده با شیت خوانده می‌شوند (نه جدول بر اساس شماره).
  setSchoolRegistry(schools);

  const addSchool = (s: Omit<School, 'id'>) => {
    const newId = nextTempId();
    const newSchool: School = { ...s, id: newId };
    setSchools((prev) => [...prev, newSchool]);
    queue('school_add', { ...buildSchoolPayload(newSchool, 'add'), id: undefined }, { type: 'school', id: newId });
    logActivity('افزودن مدرسه جدید', `ثبت مرکز/مدرسه ${s.name}`, 'school', newId);
  };

  const updateSchool = (id: number, s: Partial<School>) => {
    setSchools((prev) => prev.map((sc) => (sc.id === id ? { ...sc, ...s } : sc)));
    const payload = buildSchoolPayload({ ...schools.find((sc) => sc.id === id), ...s, id }, 'update');
    void (async () => {
      if (isTempId(id) && await patchQueuedAdd('school', id, { ...payload, action: 'school_add', id: undefined })) return;
      queue('school_update', payload, { type: 'school:edit', id });
    })();
    logActivity('ویرایش اطلاعات مدرسه', `ویرایش مرکز شناسه ${id}`, 'school', id);
  };

  const deleteSchool = (id: number) => {
    setSchools((prev) => prev.filter((sc) => sc.id !== id));
    void (async () => {
      if (isTempId(id) && await cancelQueued(id, ['school'], 'school')) return;
      queue('school_delete', buildSchoolPayload({ id }, 'delete'), { type: 'school:edit', id });
    })();
    logActivity('حذف مدرسه', `حذف مدرسه شناسه ${id}`, 'school', id);
  };

  const addBankAccount = (acc: Omit<BankAccount, 'id'>): BankAccount => {
    const newId = nextTempId();
    const schoolObj = schools.find((s) => s.id === acc.school_id);
    const newAcc: BankAccount = {
      ...acc,
      id: newId,
      school_name: acc.school_name || schoolObj?.name || 'مدرسه',
      created_at: new Date().toISOString(),
    };
    setBankAccounts((prev) => [newAcc, ...prev]);
    queue('bank_account_add', { ...buildBankAccountPayload(newAcc, 'add'), id: undefined }, { type: 'bank_account', id: newId });
    logActivity('تعریف حساب بانکی', `ثبت حساب ${newAcc.name} (${newAcc.bank_name})`, 'bank_account', newId);
    return newAcc;
  };

  const updateBankAccount = (id: number, data: Partial<BankAccount>) => {
    const current = bankAccounts.find((acc) => acc.id === id);
    setBankAccounts((prev) => prev.map((acc) => {
      if (acc.id !== id) return acc;
      const schoolObj = data.school_id ? schools.find((s) => s.id === data.school_id) : undefined;
      return { ...acc, ...data, school_name: data.school_name || schoolObj?.name || acc.school_name };
    }));
    if (current) {
      const payload = buildBankAccountPayload({ ...current, ...data, id }, 'update');
      void (async () => {
        if (isTempId(id) && await patchQueuedAdd('bank_account', id, { ...payload, action: 'bank_account_add', id: undefined })) return;
        queue('bank_account_update', payload, { type: 'bank_account:edit', id });
      })();
    }
    logActivity('ویرایش حساب بانکی', `ویرایش مشخصات حساب شناسه ${id}`, 'bank_account', id);
  };

  const deleteBankAccount = (id: number) => {
    const target = bankAccounts.find((b) => b.id === id);
    setBankAccounts((prev) => prev.filter((acc) => acc.id !== id));
    void (async () => {
      if (isTempId(id) && await cancelQueued(id, ['bank_account'], 'bank_account')) return;
      queue('bank_account_delete', { id }, { type: 'bank_account:edit', id });
    })();
    logActivity('حذف حساب بانکی', `حذف حساب ${target?.name || id}`, 'bank_account', id);
  };

  const addSeniorMessage = (message: string) => {
    const newMsg: SeniorMessage = {
      id: tempStringId(),
      message,
      created_at: new Date().toISOString(),
      author_name: currentUser?.name || 'مدیر ارشد',
    };
    setSeniorMessages((prev) => [newMsg, ...prev]);
    queue('message_add', { message }, { type: 'message', id: newMsg.id });
    logActivity('ارسال پیام عمومی به مدیران', message);
  };

  const deleteSeniorMessage = (id: string) => {
    setSeniorMessages((prev) => prev.filter((m) => m.id !== id));
    void (async () => {
      if (isTempId(id) && await cancelQueued(id, ['message'], 'message')) return;
      queue('message_delete', { id }, { type: 'message:edit', id });
    })();
  };

  const addFeedback = (fb: Omit<ManagerFeedback, 'id' | 'tracking_code' | 'created_at' | 'created_at_jalali' | 'status'>): ManagerFeedback => {
    const randomCode = Math.floor(1000 + Math.random() * 9000);
    const tracking_code = `MQ-${randomCode}`;
    const newFeedback: ManagerFeedback = {
      ...fb,
      id: `FB-${Date.now()}`,
      tracking_code,
      status: 'pending',
      created_at: new Date().toISOString(),
      created_at_jalali: todayJalali(),
    };
    setFeedbacks((prev) => [newFeedback, ...prev]);
    logActivity(
      'ارسال پیام به مدیر ارشد',
      `ثبت ${fb.type === 'bug' ? 'گزارش باگ' : fb.type === 'suggestion' ? 'پیشنهاد' : fb.type === 'criticism' ? 'انتقاد' : 'سوال'}: ${fb.title} با کد پیگیری ${tracking_code}`,
      'feedback',
      newFeedback.id
    );
    return newFeedback;
  };

  const updateFeedbackStatus = (id: string, status: ManagerFeedback['status'], reply?: string) => {
    setFeedbacks((prev) =>
      prev.map((f) => {
        if (f.id === id) {
          return {
            ...f,
            status,
            ...(reply !== undefined ? { senior_reply: reply, senior_reply_at: todayJalali() } : {}),
          };
        }
        return f;
      })
    );
    logActivity('پاسخ و بررسی بازخورد', `بروزرسانی وضعیت بازخورد ${id} به ${status}`, 'feedback', id);
  };

  const deleteFeedback = (id: string) => {
    setFeedbacks((prev) => prev.filter((f) => f.id !== id));
    logActivity('حذف بازخورد', `حذف بازخورد ${id}`, 'feedback', id);
  };

  const recordSmsLog: AppContextType['recordSmsLog'] = (entry) => {
    const kind: 'tuition' | 'announcement' | 'staff' =
      entry.kind === 'announcement' ? 'announcement' : entry.kind === 'staff' ? 'staff' : 'tuition';
    const id = `sms_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
    const sentAt = new Date().toISOString();
    const school = schools.find((sc) => Number(sc.id) === Number(entry.school_id));
    const schoolId = entry.school_id ?? currentUser?.school_id;
    const schoolName = entry.school_name || school?.name || currentUser?.school_name || '';
    const phone = normalizeSmsPhone(entry.phone) || String(entry.phone || '').trim();
    const normalizedStatus: SmsLog['status'] =
      entry.status === 'failed' ? 'failed' : entry.status === 'delivered' ? 'delivered' : 'sent';

    if (kind === 'announcement') {
      const annLog: AnnouncementSmsLog = {
        id,
        campaign: entry.message,
        phone,
        student_name: entry.student_name,
        school_id: schoolId,
        school_name: schoolName,
        grade: entry.grade || '',
        recipient: entry.recipient === 'father' ? 'father' : 'mother',
        status: entry.status === 'failed' ? 'failed' : 'accepted',
        error: entry.error,
        sent_at: sentAt,
        sent_by: currentUser?.name || '',
        sent_by_id: currentUser?.id,
      };
      setAnnouncementSmsLogs((prev) => [annLog, ...prev].slice(0, 1500));
    }

    const smsEntry: SmsLog = {
      id,
      kind,
      student_id: Number(entry.student_id || 0),
      student_name: entry.student_name,
      school_id: schoolId,
      school_name: schoolName,
      grade: entry.grade,
      recipient: entry.recipient,
      phone,
      amount: Number(entry.amount || 0),
      overdue_days: Number(entry.overdue_days || 0),
      message: entry.message,
      sent_at: sentAt,
      sent_by: currentUser?.name || '',
      sent_by_id: currentUser?.id,
      status: normalizedStatus,
      error: entry.error,
    };

    if (kind === 'tuition' || kind === 'staff') {
      setSmsLogs((prev) => [smsEntry, ...prev].slice(0, 2000));
    }

    void queue(
      'sms_log_add',
      {
        id,
        kind,
        student_id: smsEntry.student_id || '',
        student_name: smsEntry.student_name,
        school_id: schoolId ?? '',
        school_name: schoolName,
        grade: smsEntry.grade || '',
        recipient: smsEntry.recipient || '',
        phone,
        amount: smsEntry.amount,
        overdue_days: smsEntry.overdue_days,
        message: smsEntry.message,
        status: kind === 'announcement' ? (entry.status === 'failed' ? 'failed' : 'accepted') : normalizedStatus,
        error: smsEntry.error || '',
        sent_at: sentAt,
        sent_by: smsEntry.sent_by || '',
      },
      { type: kind === 'announcement' ? 'announcement_sms_log' : 'sms_log', id }
    );

    return smsEntry;
  };

  const sendSmsReminder = (
    studentId: number,
    customMessage?: string,
    targetPhone?: string,
    recipient?: 'mother' | 'father'
  ) => {
    const student = students.find((s) => s.id === studentId);
    if (!student) {
      return {
        success: false,
        message: 'دانش‌آموز یافت نشد',
        log: {
          id: 'err_' + Date.now(),
          student_id: studentId,
          student_name: 'نامشخص',
          phone: '',
          amount: 0,
          overdue_days: 0,
          message: '',
          sent_at: new Date().toISOString(),
          status: 'failed' as const,
        },
      };
    }

    const { debt } = getStudentBalance(studentId);
    const overdue = calculateStudentOverdue(student, transactions);
    const finalMsg =
      customMessage ||
      formatSmsTemplate(smsConfig.smsTemplate || smsTemplate, student, debt, overdue.overdueDays);
    const resolvedPhone = normalizeSmsPhone(targetPhone || student.mother_phone || student.father_phone || student.phone);
    const resolvedRecipient: 'mother' | 'father' | undefined = recipient
      || (resolvedPhone && resolvedPhone === normalizeSmsPhone(student.mother_phone) ? 'mother'
        : resolvedPhone ? 'father' : undefined);
    const valid = /^0\d{10}$/.test(resolvedPhone);

    const newLog = recordSmsLog({
      kind: 'tuition',
      student_id: student.id,
      student_name: student.name,
      school_id: student.school_id,
      school_name: student.school_name,
      grade: student.grade,
      recipient: resolvedRecipient,
      phone: resolvedPhone || student.phone || '',
      amount: debt,
      overdue_days: overdue.overdueDays,
      message: finalMsg,
      status: valid ? 'sent' : 'failed',
      error: valid ? undefined : 'شماره تماس دانش‌آموز نامعتبر است.',
    });

    logActivity('ارسال پیامک یادآوری بدهی', `ثبت پیامک برای ${student.name} (${resolvedPhone || student.phone})`, 'student', student.id);

    return {
      success: valid,
      message: valid ? `پیامک یادآوری برای شماره ${resolvedPhone} ثبت شد.` : 'شماره تماس دانش‌آموز نامعتبر است.',
      log: newLog,
    };
  };

  const sendBatchSmsReminders = (studentIds?: number[]) => {
    const targetIds = studentIds || students.filter((s) => getStudentBalance(s.id).debt > 0).map((s) => s.id);
    let sentCount = 0;
    let failedCount = 0;
    targetIds.forEach((id) => {
      const res = sendSmsReminder(id);
      if (res.success) sentCount++;
      else failedCount++;
    });
    return { sentCount, failedCount };
  };

  const clearSmsLogs = (kind?: 'tuition' | 'announcement' | 'staff') => {
    if (!kind) setSmsLogs([]);
    else if (kind === 'tuition' || kind === 'staff') {
      setSmsLogs((prev) => prev.filter((l) => (l.kind || 'tuition') !== kind));
    }
    if (!kind || kind === 'announcement') {
      setAnnouncementSmsLogs([]);
      try { localStorage.removeItem('school_finance_announcement_sms_logs'); } catch { /* ignore */ }
    }
    if (currentUser?.role === 'senior' || currentUser?.role === 'admin') {
      void queue('sms_logs_clear', kind ? { kind } : {});
    }
  };

  const clearAnnouncementSmsLogs = () => clearSmsLogs('announcement');

  // Staff & Teachers operations
  const resolveStaffSchoolMeta = (
    data: Partial<StaffMember>,
    fallback?: StaffMember
  ): Pick<StaffMember, 'school_id' | 'school_ids' | 'school_name' | 'school_names' | 'is_all_schools'> => {
    const isAll = data.is_all_schools !== undefined ? Boolean(data.is_all_schools) : Boolean(fallback?.is_all_schools);
    if (isAll) {
      const allIds = schools.filter((sc) => sc.active !== false).map((sc) => sc.id);
      const primary = Number(data.school_id || fallback?.school_id || allIds[0] || 1);
      return {
        is_all_schools: true,
        school_id: primary,
        school_ids: allIds.length ? allIds : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
        school_name: 'در کل مجموعه',
        school_names: ['در کل مجموعه'],
      };
    }
    const rawIds = data.school_ids !== undefined
      ? parseSchoolIdList(data.school_ids)
      : (data.school_id !== undefined ? [Number(data.school_id)] : getStaffSchoolIds(fallback || { school_id: 1 }));
    const schoolIds = rawIds.length ? rawIds : [Number(data.school_id || fallback?.school_id || 1)];
    const schoolNames = schoolIds.map((sid) => schools.find((sc) => sc.id === sid)?.name || `مدرسه ${sid}`);
    return {
      is_all_schools: false,
      school_id: schoolIds[0],
      school_ids: schoolIds,
      school_names: schoolNames,
      school_name: schoolNames.join('، '),
    };
  };

  const addStaffMember = (staffData: Omit<StaffMember, 'id'>): StaffMember => {
    const newId = nextTempId();
    const meta = resolveStaffSchoolMeta(staffData);
    const nowIso = new Date().toISOString();
    const newStaff: StaffMember = {
      ...staffData,
      ...meta,
      id: newId,
      created_at: staffData.created_at || nowIso,
      updated_at: nowIso,
    };
    setStaffMembers((prev) => [newStaff, ...prev]);
    queue('staff_add', { ...buildStaffPayload(newStaff, 'add'), id: undefined }, { type: 'staff', id: newId });
    logActivity('ثبت پرسنل/معلم جدید', `ثبت ${newStaff.name} (${newStaff.role_title}) در ${newStaff.school_name}`);
    return newStaff;
  };

  const updateStaffMember = (id: number, data: Partial<StaffMember>) => {
    const existing = staffMembers.find((item) => item.id === id);
    const meta = resolveStaffSchoolMeta(data, existing);
    const updatedAt = new Date().toISOString();
    const mergedStaff: StaffMember | undefined = existing
      ? { ...existing, ...data, ...meta, id, updated_at: updatedAt }
      : undefined;
    setStaffMembers((prev) =>
      prev.map((s) => (s.id === id ? { ...s, ...data, ...meta, updated_at: updatedAt } : s))
    );
    if (mergedStaff) {
      const payload = { ...buildStaffPayload(mergedStaff, 'update'), upsert: true };
      void (async () => {
        if (isTempId(id) && await patchQueuedAdd('staff', id, { ...payload, action: 'staff_add', id: undefined })) return;
        queue('staff_update', payload, { type: 'staff:edit', id });
      })();
    }
    logActivity('ویرایش اطلاعات پرسنل', `به‌روزرسانی ${mergedStaff?.name || `پرسنل شناسه ${id}`}`, 'staff', id);
  };

  const deleteStaffMember = (id: number, scopeSchoolIds?: number[]): 'deleted' | 'detached' => {
    const found = staffMembers.find((s) => s.id === id);
    if (!found) return 'deleted';
    const allowedSchools = scopeSchoolIds && scopeSchoolIds.length
      ? scopeSchoolIds
      : userAssignedSchoolIds(currentUser, schools);
    const currentSchoolIds = getStaffSchoolIds(found);
    const isSeniorUser = currentUser?.role === 'senior' || currentUser?.role === 'admin';
    const remainingSchools = !isSeniorUser
      ? currentSchoolIds.filter((sid) => !allowedSchools.includes(sid))
      : [];

    if (!isSeniorUser && remainingSchools.length > 0 && !found.is_all_schools) {
      updateStaffMember(id, {
        school_id: remainingSchools[0],
        school_ids: remainingSchools,
        is_all_schools: false,
      });
      logActivity('حذف پرسنل از مدرسه', `خارج کردن ${found.name} از لیست مدرسه جاری (باقی‌مانده در سایر مدارس)`, 'staff', id);
      return 'detached';
    }

    setStaffMembers((prev) => prev.filter((s) => s.id !== id));
    void (async () => {
      if (isTempId(id) && await cancelQueued(id, ['staff'], 'staff')) return;
      queue('staff_delete', { id, national_id: found.national_id }, { type: 'staff:edit', id });
    })();
    logActivity('حذف پرسنل', `حذف پرسنل ${found.name || id}`, 'staff', id);
    return 'deleted';
  };

  const pushMissingStaffToSheet = async (): Promise<number> => {
    if (!currentUser || (currentUser.role !== 'senior' && currentUser.role !== 'admin')) return 0;
    const syncedIds = new Set<string>(loadFromStorage<string[]>('synced_ids_staff_members', []));
    const outboxNids = new Set(
      outboxSnapshot()
        .filter((e) => e.action === 'staff_add' || e.action === 'staff_update')
        .map((e) => String(e.payload?.national_id || '').trim())
        .filter(Boolean)
    );
    const toPush = staffMembers.filter((s) => {
      if (!s.active) return false;
      if (syncedIds.has(String(s.id))) return false;
      if (s.national_id && outboxNids.has(s.national_id)) return false;
      return true;
    });
    for (const s of toPush) {
      const payload = { ...buildStaffPayload(s, 'update'), upsert: true };
      await enqueue({ action: 'staff_update', payload, entity: { type: 'staff:edit', id: s.id }, owner_username: currentUser.username });
    }
    if (toPush.length > 0) {
      void syncWithGoogleSheets(spreadsheetId, { pull: true }).catch(() => {});
    }
    return toPush.length;
  };

  const addStaffWorkLog = (logData: Omit<StaffWorkLog, 'id'>): StaffWorkLog => {
    const existing = staffWorkLogs.find((item) =>
      item.staff_id === logData.staff_id &&
      Number(item.school_id) === Number(logData.school_id) &&
      item.month_name === logData.month_name
    );
    const newId = existing?.id ?? nextTempId();
    const staff = staffMembers.find((s) => s.id === logData.staff_id);
    const school = schools.find((sc) => sc.id === logData.school_id);
    const newLog: StaffWorkLog = {
      ...existing,
      ...logData,
      id: newId,
      staff_name: staff?.name || logData.staff_name,
      school_name: school?.name || logData.school_name,
    };
    setStaffWorkLogs((prev) => existing
      ? prev.map((item) => item.id === existing.id ? newLog : item)
      : [newLog, ...prev]
    );
    void (async () => {
      if (existing && isTempId(existing.id) && await patchQueuedAdd('worklog', existing.id, buildWorkLogPayload(newLog))) {
        return;
      }
      queue('staff_worklog_add', buildWorkLogPayload(newLog), {
        type: existing && !isTempId(existing.id) ? 'worklog:edit' : 'worklog',
        id: newId,
      });
    })();
    logActivity(existing ? 'ویرایش کارکرد پرسنل' : 'ثبت کارکرد پرسنل',
      'ثبت/به‌روزرسانی کارکرد ماه ' + newLog.month_name + ' برای ' + newLog.staff_name + ' (' + newLog.work_hours + ' ساعت)');
    return newLog;
  };

  const deleteStaffWorkLog = (id: number) => {
    setStaffWorkLogs((prev) => prev.filter((l) => l.id !== id));
    void (async () => {
      if (isTempId(id) && await cancelQueued(id, ['worklog'], 'worklog')) return;
      queue('staff_worklog_delete', { id }, { type: 'worklog:edit', id });
    })();
  };

  const calculateStaffPayroll = (staffId: number, monthName: string): StaffPayrollSummary => {
    const staff = staffMembers.find((s) => s.id === staffId);
    return computeStaffPayroll(staff, staffWorkLogs, monthName);
  };

  const addPayrollPayment = (
    paymentData: Omit<PayrollPayment, 'id' | 'created_at'>,
    options?: { skipExpense?: boolean }
  ): PayrollPayment => {
    const newId = nextTempId();
    const staff = staffMembers.find((s) => s.id === paymentData.staff_id);
    const school = schools.find((sc) => sc.id === paymentData.school_id);
    const newPayment: PayrollPayment = {
      ...paymentData,
      id: newId,
      staff_name: staff?.name || paymentData.staff_name,
      school_name: school?.name || paymentData.school_name,
      created_at: new Date().toISOString(),
    };
    setPayrollPayments((prev) => [newPayment, ...prev]);
    queue('payroll_add', buildPayrollPayload(newPayment), { type: 'payroll', id: newId });

    // ثبت خودکار هر پرداخت پرسنلی در سرفصل مستقل هزینه‌های همان مدرسه (مگر در سرشکن تجمیعی بیمه که سند هر مدرسه یکجا ثبت می‌شود)
    if (!options?.skipExpense) {
      const expenseCategoryName = paymentData.payment_type === 'salary'
        ? 'حقوق کارکنان'
        : paymentData.payment_type === 'insurance'
        ? 'بیمه کارکنان'
        : paymentData.payment_type === 'advance'
        ? 'مساعده کارکنان'
        : 'مزایا و پاداش کارکنان';
      const expenseTitle = paymentData.payment_type === 'salary'
        ? `پرداخت حقوق ${newPayment.month_name} - ${newPayment.staff_name}`
        : paymentData.payment_type === 'insurance'
        ? `پرداخت حق بیمه تامین اجتماعی ${newPayment.month_name} - ${newPayment.staff_name}`
        : paymentData.payment_type === 'advance'
        ? `پرداخت مساعده ${newPayment.month_name} - ${newPayment.staff_name}`
        : `پرداخت مزایا/پاداش ${newPayment.month_name} - ${newPayment.staff_name}`;

      addExpense({
        category_id: '4',
        category_name: expenseCategoryName,
        amount: newPayment.net_paid_amount,
        date: newPayment.payment_date,
        tracking_code: newPayment.tracking_code || `PAY-${Date.now()}`,
        payment_source: newPayment.source,
        comment: `${expenseTitle} (پیگیری: ${newPayment.tracking_code})`,
        school_id: newPayment.school_id,
        attachment_url: newPayment.attachment_url,
      });
    }

    logActivity(
      paymentData.payment_type === 'salary' ? 'پرداخت حقوق معلم/پرسنل' : 'پرداخت بیمه پرسنل',
      `واریز مبلغ ${newPayment.net_paid_amount.toLocaleString('fa-IR')} ریال برای ${newPayment.staff_name} (${newPayment.school_name})`
    );

    return newPayment;
  };

  const deletePayrollPayment = (id: number) => {
    setPayrollPayments((prev) => prev.filter((p) => p.id !== id));
    void (async () => {
      if (isTempId(id) && await cancelQueued(id, ['payroll'], 'payroll')) return;
      queue('payroll_delete', { id }, { type: 'payroll:edit', id });
    })();
  };

  const normalizeAuthenticatedUser = (backendUser: User): User => {
    // Managers may be assigned multiple school IDs in Sheets (e.g. "5,6").
    const assignedSchoolIds = String((backendUser as any).school_id || '')
      .split(/[;,،；]/).map((value) => Number(value.trim())).filter((value) => Number.isFinite(value) && value > 0);
    const primarySchoolId = assignedSchoolIds[0] || Number(backendUser.school_id || 0) || undefined;
    const matchedSchool = schools.find((school) => String(school.id) === String(primarySchoolId));
    const authenticatedRole = backendUser.role === 'admin' ? 'senior' : backendUser.role;
    const isSeniorAccount = authenticatedRole === 'senior';
    return {
      ...backendUser,
      school_id: primarySchoolId,
      school_ids: assignedSchoolIds,
      active: true,
      role: authenticatedRole,
      // A senior manager represents the whole organization, not the first/default school.
      // Ignore any stale school_name accidentally stored on the senior account in Sheets.
      school_name: isSeniorAccount ? undefined : (backendUser.school_name || matchedSchool?.name),
    };
  };

  const login = async (
    username: string,
    pass?: string,
    onProgress?: (percent: number, stage: string) => void,
    options?: { offlineOnly?: boolean; signal?: AbortSignal }
  ): Promise<boolean> => {
    const cleanUsername = username.trim();
    if (!cleanUsername || !pass) return false;

    const refreshSessionInBackground = (expectedUsername: string, rawPassword: string) => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      let p: Promise<boolean> | null = null;
      p = (async () => {
        try {
          const bgRes = await apiLogin(expectedUsername, rawPassword);
          if (bgRes.success && bgRes.user) {
            const freshUser = normalizeAuthenticatedUser(bgRes.user as User);
            await saveOfflineCredential(freshUser, rawPassword);
            try { localStorage.setItem('school_finance_auth_token_owner', expectedUsername); } catch {}
            void syncBiometricProfileOnPasswordLogin(freshUser);
            lastSessionAuthErrorRef.current = null;
            setIsOfflineSession(false);
            try { localStorage.removeItem('school_finance_offline_session'); } catch {}
            setCurrentUserState((prev) => (prev && prev.username === expectedUsername ? freshUser : prev));
            void syncWithGoogleSheets(spreadsheetId).catch(() => {});
            return true;
          } else if (bgRes.kind === 'credentials' || bgRes.kind === 'locked') {
            // If an admin updated the password or disabled the user on the sheet, revoke local access.
            sessionCredRef.current = null;
            if (/غیرفعال|اشتباه/.test(String(bgRes.error || ''))) {
              removeOfflineCredential(expectedUsername);
            }
            try { localStorage.removeItem('school_finance_auth_token'); } catch {}
            setCurrentUserState((prev) => (prev && prev.username === expectedUsername ? null : prev));
            return false;
          } else {
            lastSessionAuthErrorRef.current = bgRes.error || NET_MESSAGES.server;
            return false;
          }
        } catch (err: any) {
          const c = classifyFetchError(err);
          lastSessionAuthErrorRef.current = c.message;
          return false;
        } finally {
          if (bgAuthPromiseRef.current === p) bgAuthPromiseRef.current = null;
        }
      })();
      bgAuthPromiseRef.current = p;
    };

    const isDeviceOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
    const hasLocal = hasOfflineCredential(cleanUsername);

    // Local-first authentication: verify against the device's cached credential immediately
    // without blocking on Google Sheets, then silently refresh the session & sync in background.
    if (hasLocal) {
      onProgress?.(45, 'بررسی اطلاعات ورود ذخیره‌شده روی دستگاه...');
      const localRes = await verifyOfflineCredential(cleanUsername, pass);
      if (localRes.ok) {
        onProgress?.(92, 'تأیید شد؛ در حال باز کردن میز کار...');
        const authenticatedUser = normalizeAuthenticatedUser(localRes.user);
        sessionCredRef.current = { username: cleanUsername, password: pass };
        lastSessionAuthErrorRef.current = null;
        setIsOfflineSession(false);
        try { localStorage.removeItem('school_finance_offline_session'); } catch {}
        setSyncError(null);
        setSyncStatus('idle');
        onProgress?.(100, 'ورود با موفقیت انجام شد! در حال انتقال...');
        setCurrentUser(authenticatedUser);
        resetNavigationToDashboard();
        logActivity('ورود به سیستم', `ورود کاربر ${authenticatedUser.name}`);
        void syncBiometricProfileOnPasswordLogin(authenticatedUser);
        refreshSessionInBackground(cleanUsername, pass);
        return true;
      }

      if (localRes.reason === 'locked') {
        const lockedErr: any = new Error(localRes.error);
        lockedErr.kind = 'locked';
        throw lockedErr;
      }

      // If password didn't match the cached copy and internet is off (or offline-only), reject now.
      if (options?.offlineOnly || isDeviceOffline) {
        const badErr: any = new Error(localRes.error);
        badErr.kind = 'credentials';
        throw badErr;
      }
      // Otherwise fall through once to Google Sheets in case the manager's password was changed on the server.
    }

    if (options?.offlineOnly || isDeviceOffline) {
      const missingErr: any = new Error(
        'اطلاعات ورود این حساب هنوز روی این گوشی ذخیره نشده است؛ فقط برای اولین ورود اتصال اینترنت لازم است.'
      );
      missingErr.kind = 'offline';
      throw missingErr;
    }

    onProgress?.(15, 'برقراری ارتباط امن با سرور ابری برای اولین ورود...');
    let currentPct = 15;
    const progressInterval = setInterval(() => {
      if (currentPct < 82) {
        currentPct += Math.floor(Math.random() * 6) + 3;
        if (currentPct > 82) currentPct = 82;
        const stageMsg = currentPct < 40
          ? 'برقراری ارتباط امن با سرور ابری...'
          : currentPct < 65
          ? 'دریافت و تأیید اطلاعات کاربری از شیت...'
          : 'ذخیره اطلاعات ورود روی گوشی و آماده‌سازی میز کار...';
        onProgress?.(currentPct, stageMsg);
      }
    }, 240);

    try {
      const result = await apiLogin(cleanUsername, pass, {
        signal: options?.signal,
        onAttempt: (attempt, total) => {
          if (attempt > 1) {
            onProgress?.(35 + attempt * 12, `تلاش مجدد خودکار اتصال به سرور (${attempt} از ${total})...`);
          }
        },
      });
      clearInterval(progressInterval);

      if (!result.success || !result.user) {
        if (result.kind === 'credentials' || result.kind === 'locked') {
          if (/غیرفعال/.test(String(result.error || ''))) {
            removeOfflineCredential(cleanUsername);
          }
        }
        const failure: any = new Error(result.error || 'نام کاربری یا رمز عبور اشتباه است.');
        failure.kind = result.kind || 'server';
        throw failure;
      }

      onProgress?.(90, 'ذخیره اطلاعات ورود روی دستگاه و آماده‌سازی میز کار...');
      const authenticatedUser = normalizeAuthenticatedUser(result.user as User);
      await saveOfflineCredential(authenticatedUser, pass);
      try { localStorage.setItem('school_finance_auth_token_owner', cleanUsername); } catch {}
      void syncBiometricProfileOnPasswordLogin(authenticatedUser);
      sessionCredRef.current = { username: cleanUsername, password: pass };
      lastSessionAuthErrorRef.current = null;
      setIsOfflineSession(false);
      try { localStorage.removeItem('school_finance_offline_session'); } catch {}

      onProgress?.(100, 'ورود با موفقیت انجام شد! در حال انتقال...');
      setCurrentUser(authenticatedUser);
      resetNavigationToDashboard();
      logActivity('ورود به سیستم', `ورود کاربر ${authenticatedUser.name}`);
      // Do not block navigation on cloud sync; the dashboard opens immediately and sync continues in background.
      void syncWithGoogleSheets(spreadsheetId).catch((err) => console.warn('Post-login sync failed:', err));
      return true;
    } catch (err: any) {
      clearInterval(progressInterval);
      throw err;
    }
  };

  const reauthenticateOnline = async (password: string): Promise<{ success: boolean; error?: string; kind?: string }> => {
    const cleanUsername = String(currentUser?.username || '').trim();
    if (!cleanUsername || !password) {
      return { success: false, kind: 'credentials', error: 'رمز عبور را وارد کنید.' };
    }
    const result = await apiLogin(cleanUsername, password);
    if (!result.success || !result.user) {
      if (result.kind === 'credentials' && /غیرفعال/.test(String(result.error || ''))) {
        removeOfflineCredential(cleanUsername);
      }
      return { success: false, kind: result.kind, error: result.error || 'تأیید ورود آنلاین انجام نشد.' };
    }
    const authenticatedUser = normalizeAuthenticatedUser(result.user as User);
    await saveOfflineCredential(authenticatedUser, password);
    try { localStorage.setItem('school_finance_auth_token_owner', cleanUsername); } catch {}
    void syncBiometricProfileOnPasswordLogin(authenticatedUser);
    sessionCredRef.current = { username: cleanUsername, password };
    lastSessionAuthErrorRef.current = null;
    setCurrentUser(authenticatedUser);
    setIsOfflineSession(false);
    try { localStorage.removeItem('school_finance_offline_session'); } catch {}
    setSyncError(null);
    void syncWithGoogleSheets(spreadsheetId).catch((err) => console.warn('Re-auth sync failed:', err));
    return { success: true };
  };

  const loginWithBiometric = async (username: string): Promise<{ ok: boolean; error?: string }> => {
    if (!biometricEnabled) {
      return { ok: false, error: 'ورود با اثر انگشت در تنظیمات غیرفعال است.' };
    }
    const cleanUsername = username.trim();
    const res = await verifyBiometricLogin(cleanUsername);
    if (!res.ok) {
      return { ok: false, error: res.error };
    }
    const authenticatedUser = normalizeAuthenticatedUser(res.user);
    let hasValidToken = false;
    try {
      const tok = localStorage.getItem('school_finance_auth_token') || '';
      const owner = localStorage.getItem('school_finance_auth_token_owner') || '';
      if (tok && owner && owner !== authenticatedUser.username) {
        localStorage.removeItem('school_finance_auth_token');
        localStorage.removeItem('school_finance_auth_token_owner');
      } else {
        hasValidToken = !!tok;
      }
    } catch {}

    sessionCredRef.current = null;
    lastSessionAuthErrorRef.current = null;
    setIsOfflineSession(!hasValidToken);
    try {
      if (!hasValidToken) localStorage.setItem('school_finance_offline_session', '1');
      else localStorage.removeItem('school_finance_offline_session');
    } catch {}
    setSyncError(null);
    setSyncStatus('idle');
    setCurrentUser(authenticatedUser);
    resetNavigationToDashboard();
    logActivity('ورود با اثر انگشت', `ورود کاربر ${authenticatedUser.name} با حسگر اثر انگشت`);
    if (hasValidToken) {
      void syncWithGoogleSheets(spreadsheetId).catch((err) => console.warn('Biometric post-login sync failed:', err));
    }
    return { ok: true };
  };

  const logout = () => {
    void disableBackgroundAlerts(DEFAULT_WEBAPP_URL);
    try {
      if (localStorage.getItem('school_finance_auth_token')) {
        void postToAppsScript({ action: 'logout' }, DEFAULT_WEBAPP_URL).catch(() => {});
      }
    } catch { /* local session can still be cleared when storage is unavailable */ }
    sessionCredRef.current = null;
    bgAuthPromiseRef.current = null;
    lastSessionAuthErrorRef.current = null;
    try {
      localStorage.removeItem('school_finance_auth_token');
      localStorage.removeItem('school_finance_auth_token_owner');
      localStorage.removeItem('school_finance_offline_session');
    } catch {}
    setIsOfflineSession(false);
    saveToStorage('current_user', null);
    setCurrentUser(null);
    resetNavigationToDashboard();
  };

  return (
    <AppContext.Provider
      value={{
        managerSignature,
        setManagerSignature,
        soundEnabled,
        setSoundEnabled,
        currentUser,
        setCurrentUser,
        currentScreen,
        setCurrentScreen,
        dashboardHubTab,
        setDashboardHubTab,
        themeIndex,
        setThemeIndex,
        fontScale,
        setFontScale,
        accentColor,
        schools,
        users,
        students,
        transactions,
        cheques,
        categories,
        bankTransactions,
        seniorMessages,
        activityLogs,
        feedbacks,
        addFeedback,
        updateFeedbackStatus,
        deleteFeedback,
        smsLogs,
        announcementSmsLogs,
        smsConfig,
        setSmsConfig,
        autoSmsEnabled,
        setAutoSmsEnabled,
        smsTemplate,
        setSmsTemplate,
        recordSmsLog,
        sendSmsReminder,
        sendBatchSmsReminders,
        clearSmsLogs,
        clearAnnouncementSmsLogs,
        googleUser,
        googleAccessToken,
        isConnectedToGoogleSheets,
        spreadsheetId,
        setSpreadsheetId,
        webAppUrl,
        setWebAppUrl,
        syncStatus,
        syncError,
        lastSyncTime,
        connectWithGoogle,
        disconnectGoogle,
        syncWithGoogleSheets,
        refreshBankData,
        refreshStaffData,
        claimSettlements,
        refreshClaimSettlements,
        pendingSyncCount: outboxInfo.pending,
        outboxEntries: outboxInfo.entries,
        reorderMyOutbox,
        removeMyOutboxEntry,
        failedSyncItems: outboxInfo.failed,
        retryFailedSync,
        retryFailedSyncOne,
        dismissFailedSync,
        syncStats,
        addStudent,
        updateStudent,
        deleteStudent,
        withdrawStudent,
        importStudents,
        syncNoor2Students,
        addTuitionDebt,
        addTuitionDiscount,
        addTuitionPayment,
        addBulkDebt,
        deleteTransaction,
        updateTransaction,
        approveTransaction,
        rejectTransaction,
        addExpense,
        addPettyCashIncome,
        addComplexContribution,
        deleteExpense,
        updateExpense,
        addCategory,
        toggleCategory,
        reviewCheque,
        chequeCollection,
        returnCheque,
        addDirectCheque,
        deleteCheque,
        updateCheque,
        loadOfflineExcel,
        loadPublicSheet,
        screenHistory,
        goBack,
        showExitModal,
        setShowExitModal,
        reconcileBank,
        applyBulkBankMatches,
        manualReviewTransaction,
        importBankTransactions,
        bankUploadReport,
        clearImportedBankTransactions,
        updateBankTransaction,
        unlinkBankMatch,
        unlinkAndDeleteTransaction,
        addManager,
        updateManager,
        deleteManager,
        addSchool,
        updateSchool,
        deleteSchool,
        bankAccounts,
        addBankAccount,
        updateBankAccount,
        deleteBankAccount,
        addSeniorMessage,
        deleteSeniorMessage,
        getStudentBalance,
        staffMembers,
        staffWorkLogs,
        payrollPayments,
        addStaffMember,
        updateStaffMember,
        deleteStaffMember,
        pushMissingStaffToSheet,
        addStaffWorkLog,
        deleteStaffWorkLog,
        addPayrollPayment,
        deletePayrollPayment,
        calculateStaffPayroll,
        isOfflineSession,
        biometricEnabled,
        setBiometricEnabled,
        login,
        loginWithBiometric,
        reauthenticateOnline,
        logout,
      }}
    >
      <div style={{ fontSize: `${fontScale}rem` }}>
        {children}
      </div>
    </AppContext.Provider>
  );
};

/** Waits until the stored tables were read from IndexedDB, then mounts the real provider. */
export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [ready, setReady] = useState(bigLoaded);
  useEffect(() => {
    let alive = true;
    void bigReady.then(() => { if (alive) setReady(true); });
    return () => { alive = false; };
  }, []);
  if (!ready) {
    return <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: 'inherit', color: '#64748b' }}>در حال بارگذاری اطلاعات...</div>;
  }
  return <AppProviderInner>{children}</AppProviderInner>;
};

export const useApp = () => {
  const context = useContext(AppContext);
  if (!context) throw new Error('useApp must be used within an AppProvider');
  return context;
};

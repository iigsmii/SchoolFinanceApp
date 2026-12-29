import React, { useEffect, useState, useMemo, useDeferredValue, useRef } from 'react';
import SchoolSelect from '../SchoolSelect';
import { useBackClose } from '../../hooks/useBackClose';
import { useApp } from '../../context/AppContext';
import { FormAlertDialog } from '../FormAlertDialog';
import { chequeForTransaction, chequeStage } from '../../utils/cheques';
import { canFetchFromBank, fetchBankStatement } from '../../services/bankBrowser';
import { Header } from '../Header';
import { formatRial, jalaliFromGregorian, todayJalali, jalaliToIso } from '../../utils/jalali';
import { matchesStudentSearch, matchTokens } from '../../utils/studentSearch';
import { PersianSearchInput } from '../PersianSearchInput';
import {
  Landmark,
  FileSpreadsheet,
  CheckCircle2,
  AlertCircle,
  Check,
  X,
  Upload,
  CreditCard,
  Building,
  Sparkles,
  Download,
  Link2,
  Unlink,
  ArrowDownLeft,
  ArrowUpRight,
  Calculator,
  ChevronDown,
  ChevronUp,
  Layers,
  FileText,
  Tag,
  Calendar,
  CalendarDays,
  CheckCheck,
  ArrowRightLeft,
  ShieldCheck,
  Zap,
  Trash2,
  SlidersHorizontal,
  ChevronLeft,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { postToAppsScript } from '../../services/googleSheets';
import { BankAccount, BankTransaction, Transaction, Student } from '../../types';
import {
  autoMatchBankRows,
  bankAccountSchoolIds,
  bankMatchesTxCode,
  buildAccountReport,
  bankLineIdentity,
  buildTerminalRegistry,
  classifyStream,
  isBankEligibleTransaction,
  isOutgoingKind,
  isShaparakAggregateRow,
  MAX_BANK_FEE_AMOUNT,
  normalizeCard,
  normalizeTerminal,
  ownerOfRow,
  type PosAccountRule,
  rowBelongsToAccount,
  safeDayDiff,
} from '../../utils/bankReconcile';
import { buildUnmatchedExplainer } from '../../utils/unmatchedReason';
import { parseBankExcel, sameAccountNumber, type BankExcelKind } from '../../utils/bankExcel';
import { groupShaparakSettlements } from '../../utils/shaparakSettlement';
import { BankTodoPanel } from '../bank/BankTodoPanel';
import { setNavHint, takeNavHint } from '../../utils/alerts';

// POS terminals must be explicitly registered by the senior manager.
// Never pre-assign terminals to schools: school IDs/order can differ between deployments.
export const DEFAULT_POS_TERMINALS: Array<{ terminal: string; schoolId: number; schoolName: string }> = [];

// Remove the obsolete hard-coded mappings shipped by older builds. These were
// sample assumptions, not verified terminal registrations.
const LEGACY_DEFAULT_POS_TERMINALS = new Set([
  '1:21435312',
  '2:91370748',
  '3:21435311',
  '4:21435313',
  '5:99213505',
  '6:91370739',
  '7:91370741',
]);
const removeLegacyDefaultTerminals = (items: any[]) =>
  items.filter((item) => !LEGACY_DEFAULT_POS_TERMINALS.has(
    `${Number(item.schoolId || 0)}:${normalizeDigits(String(item.terminal || '')).replace(/\D/g, '').replace(/^0+/, '')}`
  ));
const normalizeDigits = (value: string) =>
  value.replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
       .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));

// Petty-cash cards must also be registered explicitly (shared list in Google Sheets). The old built-in sample list
// assigned cards to school 1 and wrongly tagged bank rows, so nothing is pre-filled any more.
export const DEFAULT_SADERAT_CARDS: Array<{ card: string; managerName: string; managerId?: string | number; schoolId: number; accountSuffix: string; bankAccountId: number; active: boolean }> = [];

export const BankAccountPage: React.FC<{ account: BankAccount; onBack: () => void; managerTodoRows?: any[]; initialRowId?: number | null }> = ({ account, onBack, managerTodoRows = [], initialRowId = null }) => {
  const {
    transactions,
    cheques,
    students,
    bankTransactions,
    bankAccounts,
    schools,
    currentUser,
    reconcileBank,
    applyBulkBankMatches,
    importBankTransactions,
    bankUploadReport,
    clearImportedBankTransactions,
    updateBankTransaction,
    unlinkBankMatch,
    updateTransaction,
    addExpense,
    addTuitionPayment,
    categories,
    accentColor,
    setCurrentScreen,
    refreshBankData,
  } = useApp();

  const isSenior = currentUser?.role === 'senior' || currentUser?.role === 'admin';


  // Pull the bank lists on open so they never need a manual full sync.
  useEffect(() => {
    void refreshBankData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSenior]);

  // Navigation Tabs: Unmatched (Inbox) | Daily Feed (روز به روز) | Bank Fees | Matched | Statement | Settings
  const [activeTab, setActiveTab] = useState<'todo' | 'unmatched' | 'daily' | 'fees' | 'matched' | 'statement' | 'terminals_cards'>('todo');

  // Filter States
  const [selectedSchoolId, setSelectedSchoolId] = useState<number>(
    isSenior ? 0 : currentUser?.school_id || 0
  );
  // The page always works on exactly one bank account (chosen on the account list).
  const selectedBankAccount: BankAccount | null = account;
  const [searchQuery, setSearchQuery] = useState('');
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const [streamFilter, setStreamFilter] = useState<'all' | 'pos' | 'petty' | 'fees' | 'other'>('all');
  const [dateFilter, setDateFilter] = useState<'all' | 'today' | 'yesterday' | 'week' | 'month'>('all');
  const [statusFilter] = useState<'all' | 'unmatched' | 'matched'>('all');

  // Daily Accordion Collapse state (dates mapped to boolean true = expanded)
  const [expandedDates, setExpandedDates] = useState<Record<string, boolean>>({});

  // Notices & Alerts
  const [feeAlert, setFeeAlert] = useState('');
  const [bannerNotice, setBannerNotice] = useState<{ text: string; type: 'success' | 'info' | 'error' } | null>(null);

  // Collapsible secondary drawers to keep the reconciliation workspace calm
  const [showToolsMenu, setShowToolsMenu] = useState(false);
  const [showFilters, setShowFilters] = useState(false);

  // Pagination for heavy lists
  const [visibleCount, setVisibleCount] = useState(60);

  // Resolution Modal State (Unified for Student Tuition / Expense / Manual Match)
  const [resolveRow, setResolveRow] = useState<BankTransaction | null>(null);
  const [initialRowHandled, setInitialRowHandled] = useState(false);
  useBackClose(!!resolveRow, () => setResolveRow(null));
  const [resolveMode, setResolveMode] = useState<'tuition' | 'expense' | 'link'>('tuition');
  const [resolveSchoolId, setResolveSchoolId] = useState<number>(0);
  const [resolveStudentSearch, setResolveStudentSearch] = useState('');
  const [resolveSelectedStudent, setResolveSelectedStudent] = useState<Student | null>(null);
  const [resolveCategoryId, setResolveCategoryId] = useState<string>('');
  const [resolveComment, setResolveComment] = useState('');
  const [resolvePaymentSource, setResolvePaymentSource] = useState<'bank' | 'petty_cash'>('bank');
  const [resolveModalError, setResolveModalError] = useState('');
  const [resolveErrorTargetTxId, setResolveErrorTargetTxId] = useState<number | null>(null);

  // Rules state
  const [posTerminals, setPosTerminals] = useState(DEFAULT_POS_TERMINALS);
  const [pettyCashCards, setPettyCashCards] = useState(DEFAULT_SADERAT_CARDS);
  // Which bank account receives each school's POS money (0 / missing = not specified).
  const [posAccounts, setPosAccounts] = useState<PosAccountRule[]>([]);

  const managerCards = useMemo(() => !isSenior ? managerTodoRows.filter((r) => r.kind === 'petty' && r.card).map((r) => ({ card: String(r.card), managerName: currentUser?.name || '', managerId: currentUser?.id, schoolId: Number(r.school_id || currentUser?.school_id || 0), active: true })) : [], [isSenior, managerTodoRows, currentUser]);
  const managerTerminals = useMemo(() => !isSenior ? managerTodoRows.flatMap((r) => {
    const terminal = String(r.terminal || '').trim();
    const ids: number[] = Array.isArray(r.school_ids) && r.school_ids.length ? r.school_ids.map((schoolId: any) => Number(schoolId)) : [Number(r.school_id || currentUser?.school_id || 0)];
    return terminal ? ids.filter((id: number) => id > 0).map((schoolId: number) => ({ terminal, schoolId })) : [];
  }) : [], [isSenior, managerTodoRows, currentUser]);
  const effectivePettyCashCards = isSenior ? pettyCashCards : managerCards;
  const reportPosTerminals = isSenior ? posTerminals : managerTerminals;
  const managerAllowedSchoolIds = useMemo(() => new Set<number>([
    ...String(currentUser?.school_id || '').split(/[,،;؛]/).map((id: string) => Number(id.trim())),
    ...managerTodoRows.filter((r) => r.kind === 'petty').map((r) => Number(r.school_id || 0)),
  ].filter((id) => Number.isFinite(id) && id > 0)), [currentUser, managerTodoRows]);

  // Google Sheets is the shared source of truth; local storage is an offline fallback.
  useEffect(() => {
    let cancelled = false;
    try {
      const savedTerminals = localStorage.getItem('school_finance_pos_terminals');
      if (savedTerminals) setPosTerminals(removeLegacyDefaultTerminals(JSON.parse(savedTerminals)));
      const savedCards = localStorage.getItem('school_finance_petty_cards');
      if (savedCards) setPettyCashCards(JSON.parse(savedCards));
      const savedPosAccounts = localStorage.getItem('school_finance_pos_accounts');
      if (savedPosAccounts) setPosAccounts(JSON.parse(savedPosAccounts));
    } catch { /* use defaults if local cache is invalid */ }
    if (isSenior) {
      void postToAppsScript({ action: 'bank_rules_get' }).then((res) => {
        if (cancelled || !res?.success || !res.rules) return;
        const rules = res.rules;
        const localTerminals = (() => { try { const v = localStorage.getItem('school_finance_pos_terminals'); return v ? removeLegacyDefaultTerminals(JSON.parse(v)) : null; } catch { return null; } })();
        const localCards = (() => { try { const v = localStorage.getItem('school_finance_petty_cards'); return v ? JSON.parse(v) : null; } catch { return null; } })();
        const serverTerminals = Array.isArray(rules.posTerminals) ? rules.posTerminals.map((p: any) => ({
          ...p,
          terminal: String(p.terminal || ''),
          schoolId: Number(p.schoolId || 0),
          schoolName: p.schoolName || schools.find((sc) => sc.id === Number(p.schoolId || 0))?.name || ''
        })) : null;
        const serverPosAccounts: PosAccountRule[] = Array.isArray(rules.posAccounts)
          ? rules.posAccounts.map((x: any) => ({ schoolId: Number(x.schoolId || 0), bankAccountId: Number(x.bankAccountId || 0) })).filter((x: PosAccountRule) => x.schoolId && x.bankAccountId)
          : [];
        const cleanedServerTerminals = serverTerminals ? removeLegacyDefaultTerminals(serverTerminals) : null;
        const serverCards = Array.isArray(rules.pettyCashCards) ? rules.pettyCashCards.map((c: any) => ({
          ...c,
          card: String(c.card || ''),
          managerName: String(c.managerName || ''),
          accountSuffix: String(c.accountSuffix || ''),
          bankAccountId: Number(c.bankAccountId || 0),
          schoolId: Number(c.schoolId || 0),
          active: c.active !== false
        })) : null;
        if (res.configured === false) {
          // First-time migration: preserve explicitly saved device configuration; never invent POS assignments.
          const initialTerminals = localTerminals || [];
          const initialCards = localCards || DEFAULT_SADERAT_CARDS;
          void postToAppsScript({ action: 'bank_rules_save', rules: { version: 1, posTerminals: initialTerminals, pettyCashCards: initialCards } }).then((saved) => {
            if (cancelled || !saved?.success) return;
            const migratedTerminals = Array.isArray(saved.rules?.posTerminals) ? saved.rules.posTerminals.map((p: any) => ({ ...p, schoolName: p.schoolName || schools.find((sc) => sc.id === Number(p.schoolId || 0))?.name || '' })) : initialTerminals;
            const migratedCards = Array.isArray(saved.rules?.pettyCashCards) ? saved.rules.pettyCashCards : initialCards;
            setPosTerminals(migratedTerminals);
            setPettyCashCards(migratedCards);
            localStorage.setItem('school_finance_pos_terminals', JSON.stringify(migratedTerminals));
            localStorage.setItem('school_finance_petty_cards', JSON.stringify(migratedCards));
            setBannerNotice({ text: 'فهرست پایانه‌ها و کارت‌های تن‌خواه در Google Sheets ثبت شد و بین دستگاه‌ها همگام می‌شود.', type: 'success' });
          }).catch(() => {});
        } else if (cleanedServerTerminals && serverCards) {
          setPosTerminals(cleanedServerTerminals);
          setPettyCashCards(serverCards);
          setPosAccounts(serverPosAccounts);
          localStorage.setItem('school_finance_pos_accounts', JSON.stringify(serverPosAccounts));
          localStorage.setItem('school_finance_pos_terminals', JSON.stringify(cleanedServerTerminals));
          localStorage.setItem('school_finance_petty_cards', JSON.stringify(serverCards));
          // Persist removal of the obsolete built-in sample assignments to the shared source.
          if (cleanedServerTerminals.length !== serverTerminals.length) {
            void postToAppsScript({ action: 'bank_rules_save', rules: { version: 1, posTerminals: cleanedServerTerminals, pettyCashCards: serverCards, posAccounts: serverPosAccounts } }).catch(() => {});
          }
        }
      }).catch(() => { /* retain local offline cache */ });
    }
    return () => { cancelled = true; };
  }, [isSenior, schools]);

  const saveTerminalsAndCards = (newTerminals: typeof posTerminals, newCards: typeof pettyCashCards, newPosAccounts: PosAccountRule[] = posAccounts) => {
    setPosTerminals(newTerminals);
    setPettyCashCards(newCards);
    setPosAccounts(newPosAccounts);
    localStorage.setItem('school_finance_pos_accounts', JSON.stringify(newPosAccounts));
    localStorage.setItem('school_finance_pos_terminals', JSON.stringify(newTerminals));
    localStorage.setItem('school_finance_petty_cards', JSON.stringify(newCards));
    setBannerNotice({ text: 'در حال ذخیره و همگام‌سازی با Google Sheets…', type: 'info' });
    void postToAppsScript({
      action: 'bank_rules_save',
      rules: {
        version: 1,
        posTerminals: newTerminals.map((p) => ({ terminal: normalizeTerminal(p.terminal), schoolId: Number(p.schoolId || 0), schoolName: p.schoolName || schools.find((sc) => sc.id === Number(p.schoolId || 0))?.name || '' })),
        pettyCashCards: newCards.map((c) => ({ card: normalizeCard(c.card), managerName: c.managerName, accountSuffix: String(c.accountSuffix || ''), bankAccountId: Number(c.bankAccountId || 0), schoolId: Number(c.schoolId || 0), active: c.active !== false })),
        posAccounts: newPosAccounts.filter((x) => x.schoolId && x.bankAccountId),
      }
    }).then((res) => {
      if (res?.success) {
        const savedTerminals = Array.isArray(res.rules?.posTerminals) ? res.rules.posTerminals.map((p: any) => ({ ...p, schoolName: p.schoolName || schools.find((sc) => sc.id === Number(p.schoolId || 0))?.name || '' })) : newTerminals;
        const savedCards = Array.isArray(res.rules?.pettyCashCards) ? res.rules.pettyCashCards : newCards;
        setPosTerminals(savedTerminals);
        setPettyCashCards(savedCards);
        localStorage.setItem('school_finance_pos_terminals', JSON.stringify(savedTerminals));
        localStorage.setItem('school_finance_petty_cards', JSON.stringify(savedCards));
        setBannerNotice({ text: 'پایانه‌ها و کارت‌های تن‌خواه در Google Sheets ذخیره و همگام شد.', type: 'success' });
      } else {
        setBannerNotice({ text: 'تغییرات فقط روی این دستگاه ذخیره شد؛ همگام‌سازی ناموفق بود: ' + (res?.error || 'خطای سرور'), type: 'error' });
      }
    }).catch(() => setBannerNotice({ text: 'تغییرات فقط روی این دستگاه ذخیره شد؛ اتصال به Google Sheets برقرار نشد.', type: 'error' }));
  };

  // Group multiple bank cards under the same manager while retaining each card as an individual match key.
  const groupedPettyCashCards = useMemo(() => {
    const groups = new Map<string, { managerName: string; cards: typeof pettyCashCards }>();
    pettyCashCards.forEach((card) => {
      const managerName = String(card.managerName || 'مدیر بدون نام').trim() || 'مدیر بدون نام';
      if (!groups.has(managerName)) groups.set(managerName, { managerName, cards: [] });
      groups.get(managerName)!.cards.push(card);
    });
    return Array.from(groups.values());
  }, [pettyCashCards]);

  // Terminal list for the settings tab: rules + the POS number typed on each school's record.
  // One terminal may be shared by several schools (morning/evening shifts), so schools are merged per terminal.
  const effectivePosTerminals = useMemo(() => {
    const byTerminal = new Map<string, { terminal: string; schoolIds: number[] }>();
    const add = (terminal: unknown, schoolId: number) => {
      const t = normalizeTerminal(terminal);
      if (!t) return;
      const cur = byTerminal.get(t) || { terminal: t, schoolIds: [] };
      if (schoolId && !cur.schoolIds.includes(schoolId)) cur.schoolIds.push(schoolId);
      byTerminal.set(t, cur);
    };
    posTerminals.forEach((p) => add(p.terminal, Number(p.schoolId || 0)));
    schools.forEach((school) => {
      String(school.pos_terminal_number || '')
        .split(/[,،;؛\n\s]+/)
        .forEach((value) => add(value, Number(school.id)));
    });
    return Array.from(byTerminal.values()).map((x) => ({
      terminal: x.terminal,
      schoolId: x.schoolIds[0] || 0,
      schoolIds: x.schoolIds,
      schoolName: x.schoolIds.map((id) => schools.find((sc) => sc.id === id)?.name).filter(Boolean).join(' / '),
    }));
  }, [posTerminals, schools]);

  // Terminals the user explicitly registered (school record, rules). Nothing is guessed; a terminal may belong to several schools.
  const terminalRegistry = useMemo(
    () => buildTerminalRegistry(reportPosTerminals, schools, posAccounts),
    [reportPosTerminals, schools, posAccounts],
  );

  const activeSchools = useMemo(() => schools.filter((s) => s.active !== false), [schools]);

  const inferredAccountSchoolId = useMemo(() => {
    const linkedSchools = bankAccountSchoolIds(selectedBankAccount);
    if (linkedSchools.length === 1) return linkedSchools[0];
    if (linkedSchools.length > 1) return linkedSchools.includes(Number(selectedSchoolId)) ? Number(selectedSchoolId) : 0;
    const own = Number(selectedBankAccount?.school_id || 0);
    if (own > 0) return own;
    if (selectedBankAccount) {
      const posSchools = Array.from(
        new Set(
          posAccounts
            .filter((p) => Number(p.bankAccountId) === Number(selectedBankAccount.id) && Number(p.schoolId) > 0)
            .map((p) => Number(p.schoolId)),
        ),
      );
      if (posSchools.length === 1) return posSchools[0];
    }
    if (activeSchools.length === 1) return Number(activeSchools[0].id);
    return 0;
  }, [selectedBankAccount, selectedSchoolId, posAccounts, activeSchools]);

  const [feeTargetSchoolId, setFeeTargetSchoolId] = useState<number>(() => {
    const linked = bankAccountSchoolIds(selectedBankAccount);
    if (linked.length > 1) return linked.includes(Number(selectedSchoolId)) ? Number(selectedSchoolId) : 0;
    return inferredAccountSchoolId || selectedSchoolId || Number(activeSchools[0]?.id || 0);
  });

  useEffect(() => {
    if (inferredAccountSchoolId > 0) setFeeTargetSchoolId(inferredAccountSchoolId);
    else if (selectedSchoolId > 0) setFeeTargetSchoolId(selectedSchoolId);
    else if (bankAccountSchoolIds(selectedBankAccount).length > 1) setFeeTargetSchoolId(0);
    else if (!feeTargetSchoolId && activeSchools.length > 0) setFeeTargetSchoolId(Number(activeSchools[0].id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inferredAccountSchoolId, selectedSchoolId, selectedBankAccount, activeSchools]);

  const effectiveFeeSchoolId = inferredAccountSchoolId || feeTargetSchoolId || 0;

  // Stream of a bank row: pos / petty / fees / other
  const getTransactionStream = (row: BankTransaction) => classifyStream(row, terminalRegistry, effectivePettyCashCards, selectedBankAccount);

  // Stream, matched book transaction, and responsible school/manager for every bank row.
  // A row without a registered terminal or card stays unassigned (school 0) until matched.
  // «شاپرک - تجمیعی»: one bank deposit that pays many card-reader rows which are already in the books one by one.
  // The aggregate is matched with its detail rows so the same money is never counted (or registered) twice.
  const shaparak = useMemo(
    () => groupShaparakSettlements(bankTransactions.filter((r) => rowBelongsToAccount(r, selectedBankAccount))),
    [bankTransactions, selectedBankAccount],
  );

  // For managers, bank_todo is the authoritative, permission-scoped list. Keep those
  // rows visible even if the separate bank refresh request returned an empty/partial list.
  const bankRowsForView = useMemo(() => {
    if (isSenior || !managerTodoRows.length) return bankTransactions;
    const byId = new Map<number, (typeof bankTransactions)[number]>();
    bankTransactions.forEach((row) => byId.set(Number(row.id), row));
    managerTodoRows.forEach((todo: any) => {
      const id = Number(todo.id);
      if (!Number.isFinite(id) || id <= 0 || byId.has(id)) return;
      byId.set(id, {
        id,
        date: String(todo.date || ''),
        school_id: Number(todo.school_id || 0),
        amount: Number(todo.amount || 0),
        tracking_code: String(todo.tracking_code || todo.reference_number || todo.pos_reference_code || ''),
        bank_account: String(todo.bank_account || ''),
        description: String(todo.description || ''),
        reconciled: false,
        direction: todo.direction || 'unknown',
        balance: todo.balance === undefined ? undefined : Number(todo.balance),
        source_card_number: String(todo.source_card || ''),
        destination_card_number: String(todo.destination_card || ''),
        terminal_number: String(todo.terminal || ''),
        reference_number: String(todo.reference_number || ''),
        pos_reference_code: String(todo.pos_reference_code || ''),
        account_suffix: String(todo.account_suffix || ''),
        transaction_time: String(todo.transaction_time || ''),
        settlement_date: String(todo.settlement_date || ''),
        assigned_student_id: Number(todo.assigned_student_id || 0) || undefined,
        assigned_student_name: String(todo.assigned_student_name || ''),
        assigned_purpose: String(todo.assigned_purpose || ''),
      });
    });
    return Array.from(byId.values());
  }, [bankTransactions, managerTodoRows, isSenior]);

  const enrichedBankRows = useMemo(() => {
    const txById = new Map<number, Transaction>();
    const txByBankId = new Map<number, Transaction>();
    const reconciledByAmount = new Map<number, Transaction[]>();
    transactions.forEach((t) => {
      txById.set(t.id, t);
      if (t.bank_transaction_id) txByBankId.set(Number(t.bank_transaction_id), t);
      if (t.reconciled) {
        const amt = Number(t.amount || 0);
        const list = reconciledByAmount.get(amt);
        if (list) list.push(t);
        else reconciledByAmount.set(amt, [t]);
      }
    });
    const studentById = new Map(students.map((s) => [s.id, s]));

    return bankRowsForView.map((row) => {
      const owner = ownerOfRow(row, terminalRegistry, effectivePettyCashCards, selectedBankAccount);
      let matchedTx = (row.matched_transaction_id ? txById.get(row.matched_transaction_id) : undefined) || txByBankId.get(row.id);
      if (row.reconciled && !matchedTx && !row.assigned_purpose) {
        const pool = reconciledByAmount.get(Number(row.amount || 0)) || [];
        const candidates = pool.filter((t) => {
          if (owner.schoolId && Number(t.school_id) !== owner.schoolId) return false;
          if (row.direction === 'withdrawal' && !isOutgoingKind(t.kind)) return false;
          if ((row.direction === 'deposit' || row.direction === 'pos_sale') && isOutgoingKind(t.kind)) return false;
          return bankMatchesTxCode(row, t.tracking_code);
        });
        if (candidates.length === 1) matchedTx = candidates[0];
      }

      const resolvedStudentId = row.assigned_student_id || matchedTx?.student_id;
      const resolvedStudentName =
        row.assigned_student_name ||
        matchedTx?.student_name ||
        (resolvedStudentId ? studentById.get(resolvedStudentId)?.name : undefined);
      const rawPurpose = String(row.assigned_purpose || '').trim();
      let resolvedPurpose = rawPurpose && rawPurpose !== 'تطبیق خودکار' ? rawPurpose : '';
      if (!resolvedPurpose && resolvedStudentName) {
        resolvedPurpose = `شهریه دانش‌آموز: ${resolvedStudentName}`;
      } else if (!resolvedPurpose && matchedTx) {
        if (matchedTx.kind === 'هزینه') {
          resolvedPurpose = matchedTx.expense_category_name
            ? (matchedTx.description && matchedTx.description !== matchedTx.expense_category_name
                ? `${matchedTx.expense_category_name} — ${matchedTx.description}`
                : matchedTx.expense_category_name)
            : (matchedTx.description || 'هزینه ثبت‌شده');
        } else {
          resolvedPurpose = matchedTx.description || matchedTx.kind;
        }
      } else if (!resolvedPurpose) {
        resolvedPurpose = rawPurpose;
      }

      const matchedSchoolId = owner.schoolId || (row.reconciled ? Number(matchedTx?.school_id || row.school_id || 0) : 0);
      const matchedSchoolName = matchedSchoolId
        ? (schools.find((s) => s.id === matchedSchoolId)?.name || matchedTx?.school_name || row.school_name || '')
        : (matchedTx?.school_name || row.school_name || '');

      return {
        ...row,
        stream: classifyStream(row, terminalRegistry, effectivePettyCashCards, selectedBankAccount),
        shaparak: shaparak.roleOf(row),
        matchedSchoolId,
        matchedSchoolName,
        matchedManagerName: owner.managerName,
        matchedTx,
        resolvedStudentId,
        resolvedStudentName,
        resolvedPurpose: resolvedPurpose || undefined,
      };
    });
  }, [bankRowsForView, transactions, students, terminalRegistry, effectivePettyCashCards, schools, selectedBankAccount, shaparak]);

  // Role-based visibility filter. The server's bank_todo endpoint is the source of truth for managers.
  const visibleBankRows = useMemo(() => {
    return enrichedBankRows.filter((b) => {
      if (!isSenior && !managerTodoRows.some((row) => Number(row.id) === Number(b.id))) return false;

      // Bank-account scope: each account has an independent reconciliation view.
      if (!rowBelongsToAccount(b, selectedBankAccount)) return false;

      // Only senior users can apply a school-wide filter; manager scope comes from the server.
      if (isSenior && selectedSchoolId !== 0 && b.matchedSchoolId !== selectedSchoolId) return false;

      // Stream filter
      if (streamFilter !== 'all' && b.stream !== streamFilter) return false;

      // Status filter
      const settledAggregate = b.shaparak === 'aggregate_settled';
      if (statusFilter === 'matched' && !b.reconciled && !settledAggregate) return false;
      if (statusFilter === 'unmatched' && (b.reconciled || settledAggregate)) return false;

      // Date quick filter
      if (dateFilter !== 'all') {
        const jDate = jalaliFromGregorian(b.date);
        const todayJ = todayJalali();
        if (dateFilter === 'today' && jDate !== todayJ) return false;
        // Approximation for yesterday, week, month
        if (dateFilter === 'yesterday') {
          // compare gregorian date difference
          const diffDays = (new Date().getTime() - new Date(b.date).getTime()) / (1000 * 3600 * 24);
          if (diffDays < 0.8 || diffDays > 2.2) return false;
        }
        if (dateFilter === 'week') {
          const diffDays = (new Date().getTime() - new Date(b.date).getTime()) / (1000 * 3600 * 24);
          if (diffDays > 7.5 || diffDays < -0.5) return false;
        }
        if (dateFilter === 'month') {
          const curMonth = todayJ.split('/')[1];
          if (jDate.split('/')[1] !== curMonth) return false;
        }
      }

      // Search query (supports Persian/English digits, names, tracking, cards, terminals)
      if (deferredSearchQuery.trim()) {
        const combined = [
          b.tracking_code,
          b.reference_number,
          b.pos_reference_code,
          b.description,
          b.terminal_number,
          b.card_number,
          b.source_card_number,
          b.resolvedStudentName,
          b.resolvedPurpose,
          b.matchedTx?.tracking_code,
          b.matchedTx?.description,
          b.matchedTx?.expense_category_name,
          b.amount,
        ]
          .filter(Boolean)
          .join(' ');

        if (!matchTokens(combined, deferredSearchQuery)) return false;
      }

      return true;
    });
  }, [enrichedBankRows, isSenior, currentUser, managerTodoRows, selectedSchoolId, selectedBankAccount, streamFilter, statusFilter, dateFilter, deferredSearchQuery]);

  // Subsets
  const unmatchedRows = useMemo(() => visibleBankRows.filter((r) => !r.reconciled && r.shaparak !== 'aggregate_settled'), [visibleBankRows]);
  const unmatchedExplainer = useMemo(
    () => buildUnmatchedExplainer(bankTransactions, transactions, cheques, (id) => schools.find((sc) => Number(sc.id) === id)?.name || ''),
    [bankTransactions, transactions, cheques, schools],
  );
  const matchedRows = useMemo(() => visibleBankRows.filter((r) => r.reconciled || r.shaparak === 'aggregate_settled'), [visibleBankRows]);
  const feeRows = useMemo(() => visibleBankRows.filter((r) => r.stream === 'fees'), [visibleBankRows]);

  // Day-by-Day (روز به روز) Grouping
  const dailyGroups = useMemo(() => {
    const groups: Record<
      string,
      {
        jalaliDate: string;
        gregorianDate: string;
        rows: typeof visibleBankRows;
        totalDeposit: number;
        totalWithdrawal: number;
        matchedCount: number;
        unmatchedCount: number;
      }
    > = {};

    visibleBankRows.forEach((row) => {
      const jDate = jalaliFromGregorian(row.date);
      if (!groups[jDate]) {
        groups[jDate] = {
          jalaliDate: jDate,
          gregorianDate: row.date,
          rows: [],
          totalDeposit: 0,
          totalWithdrawal: 0,
          matchedCount: 0,
          unmatchedCount: 0,
        };
      }
      groups[jDate].rows.push(row);
      const amt = Number(row.amount || 0);
      // A card-reader row that is part of a settled aggregate is the same money as that aggregate: count it once.
      if (row.shaparak !== 'detail_covered' && (row.direction === 'deposit' || row.direction === 'pos_sale')) {
        groups[jDate].totalDeposit += amt;
      } else if (row.direction === 'withdrawal') {
        groups[jDate].totalWithdrawal += amt;
      }
      if (row.reconciled || row.shaparak === 'aggregate_settled') groups[jDate].matchedCount++;
      else groups[jDate].unmatchedCount++;
    });

    // Sort descending by gregorian date
    return Object.values(groups).sort((a, b) => b.gregorianDate.localeCompare(a.gregorianDate));
  }, [visibleBankRows]);

  // Overall Statistics
  const stats = useMemo(() => {
    let totalIn = 0;
    let totalOut = 0;
    let totalFees = 0;
    let unmatchedCount = 0;
    let matchedCount = 0;

    visibleBankRows.forEach((r) => {
      const amt = Number(r.amount || 0);
      if (r.shaparak !== 'detail_covered' && (r.direction === 'deposit' || r.direction === 'pos_sale')) totalIn += amt;
      else if (r.direction === 'withdrawal') totalOut += amt;
      if (r.stream === 'fees') totalFees += Number(r.fee_amount || amt);
      if (r.reconciled || r.shaparak === 'aggregate_settled') matchedCount++;
      else unmatchedCount++;
    });

    return {
      totalCount: visibleBankRows.length,
      unmatchedCount,
      matchedCount,
      totalIn,
      totalOut,
      totalFees,
    };
  }, [visibleBankRows]);

  // Toggle Day Accordion
  const toggleDateAccordion = (jDate: string) => {
    setExpandedDates((prev) => ({
      ...prev,
      [jDate]: prev[jDate] === undefined ? false : !prev[jDate],
    }));
  };

  // Expand all / Collapse all days
  const expandAllDays = () => {
    const next: Record<string, boolean> = {};
    dailyGroups.forEach((g) => { next[g.jalaliDate] = true; });
    setExpandedDates(next);
  };

  const collapseAllDays = () => {
    const next: Record<string, boolean> = {};
    dailyGroups.forEach((g) => { next[g.jalaliDate] = false; });
    setExpandedDates(next);
  };

  // AUTOMATIC MATCHING of this account's bank rows with the registered transactions.
  // Rules live in utils/bankReconcile.ts: same code + amount, registered petty card, registered POS terminal, or standalone fee;
  // an ambiguous row is never matched.
  const runAutoMatch = (matchedBankIdsOut?: Set<number>): number => {
    const accountRows = bankTransactions.filter((b) => rowBelongsToAccount(b, selectedBankAccount));
    const matches = autoMatchBankRows(accountRows, transactions, cheques, {
      registry: terminalRegistry,
      cards: pettyCashCards,
      account: selectedBankAccount,
    });
    if (!matches.length) return 0;
    matches.forEach((m) => matchedBankIdsOut?.add(m.bankId));
    return applyBulkBankMatches(matches, { feeSchoolId: effectiveFeeSchoolId || undefined });
  };

  // AUTOMATIC BANK FEE INGESTION DIRECTLY INTO EXPENSES
  // Pairs any matching existing fee expenses first, then creates Expense records under "کارمزد بانک" (Category 10) for remaining standalone fees.
  const autoRegisterAllBankFees = (opts?: { silent?: boolean; excludeBankIds?: Set<number> }) => {
    const excludeBankIds = opts?.excludeBankIds ? new Set(opts.excludeBankIds) : new Set<number>();
    if (!opts?.excludeBankIds) {
      runAutoMatch(excludeBankIds);
    }

    const feeCategory = categories.find((c) => c.id === '10' || c.name.includes('کارمزد'))?.id || '10';
    // One REAL bank line may exist as several rows (re-imported lists get new ids, maybe another school):
    // when any copy already has an expense, the other copies must not get a second one.
    const expenseTxs = transactions.filter((t) => t.kind === 'هزینه');
    const expenseTxIds = new Set(expenseTxs.map((t) => Number(t.id)));
    const expenseBankIds = new Set(expenseTxs.map((t) => Number(t.bank_transaction_id || 0)).filter((n) => n > 0));
    const registeredIdentities = new Set<string>();
    bankTransactions.forEach((b) => {
      const hasExpense = expenseBankIds.has(Number(b.id)) || (!!b.matched_transaction_id && expenseTxIds.has(Number(b.matched_transaction_id)));
      if (!hasExpense) return;
      const ident = bankLineIdentity(b);
      if (ident.strong) registeredIdentities.add(ident.key);
    });
    const unregisteredFees = bankTransactions.filter((b) => {
      if (b.reconciled || excludeBankIds.has(b.id)) return false;
      if (!rowBelongsToAccount(b, selectedBankAccount)) return false;
      if (getTransactionStream(b) !== 'fees') return false;
      const ident = bankLineIdentity(b);
      if (ident.strong) {
        if (registeredIdentities.has(ident.key)) return false;
        registeredIdentities.add(ident.key); // later copies of the same line in this pass are skipped
      }
      // Do not create a second expense when a previous auto-fee request already
      // stored this bank row id on its expense/ledger record but the Bank-side link is missing.
      const alreadyRegistered = transactions.some((t) =>
        (b.matched_transaction_id && Number(t.id) === Number(b.matched_transaction_id)) ||
        (Number(t.bank_transaction_id || 0) === Number(b.id) && t.kind === 'هزینه')
      );
      if (alreadyRegistered) return false;
      return true;
    });

    if (!unregisteredFees.length) {
      if (!opts?.silent) {
        setBannerNotice({
          text: excludeBankIds.size > 0
            ? `تعداد ${excludeBankIds.size} کارمزد بانکی با اسناد هزینه موجود تطبیق یافت و کارمزد ثبت‌نشده‌ای باقی نماند.`
            : 'تمامی کارمزدهای بانکی از پیش در بخش هزینه‌ها ثبت و تطبیق داده شده‌اند.',
          type: 'info',
        });
      }
      return { registeredCount: 0, registeredTotal: 0, skippedNoSchool: 0 };
    }

    const feeSchoolOf = (b: BankTransaction) =>
      ownerOfRow(b, terminalRegistry, pettyCashCards, selectedBankAccount).schoolId ||
      Number(b.school_id || 0) ||
      effectiveFeeSchoolId;
    // Most fee lines carry no school of their own: ask for one instead of silently skipping them.
    const withoutSchool = unregisteredFees.filter((b) => !feeSchoolOf(b)).length;
    if (withoutSchool > 0 && !opts?.silent) {
      setFeeAlert(`مدرسه‌ی ${withoutSchool.toLocaleString('fa-IR')} کارمزد مشخص نیست. اول از کادر «انتخاب مدرسه یا مرکز» بالای دکمه، مدرسه‌ای را که کارمزدها به حساب آن ثبت شوند انتخاب کنید و دوباره دکمه را بزنید.`);
      return { registeredCount: 0, registeredTotal: 0, skippedNoSchool: withoutSchool };
    }

    let registeredCount = 0;
    let registeredTotal = 0;
    let skippedNoSchool = 0;

    unregisteredFees.forEach((b) => {
      try {
        const amt = Number(b.fee_amount || b.amount || 0);
        const schoolId = feeSchoolOf(b);
        if (!schoolId) { skippedNoSchool++; return; }
        // addExpense also links the bank row, so no separate bank update is queued per fee.
        addExpense({
          silent: true,
          category_id: feeCategory,
          amount: amt,
          date: b.date,
          tracking_code: b.tracking_code || b.reference_number || 'کارمزد بانکی',
          payment_source: 'bank',
          comment: `کارمزد و خدمات بانکی خودکار - ${b.description || 'بانک صادرات'}`,
          school_id: schoolId,
          bank_transaction_id: b.id,
        });

        registeredCount++;
        registeredTotal += amt;
      } catch (err) {
        console.warn('Error auto-registering fee:', err);
      }
    });

    if (!opts?.silent) {
      if (registeredCount > 0) {
        setBannerNotice({
          text: `تعداد ${registeredCount} ردیف کارمزد بانکی به مجموع ${formatRial(registeredTotal)} ریال به صورت خودکار در بخش هزینه‌ها ثبت شد و تطبیق یافت.${skippedNoSchool ? ` (${skippedNoSchool} ردیف چون مدرسه‌اش معلوم نبود ثبت نشد)` : ''}`,
          type: 'success',
        });
      } else {
        setBannerNotice({
          text: 'مدرسه‌ای برای ثبت کارمزدها انتخاب نشده است؛ از کادر بالا مدرسه پیش‌فرض کارمزد را انتخاب کنید.',
          type: 'error',
        });
      }
    }
    return { registeredCount, registeredTotal, skippedNoSchool };
  };

  const handleSmartReconcile = () => {
    const matchedIds = new Set<number>();
    const count = runAutoMatch(matchedIds);
    const feeRes = isSenior
      ? autoRegisterAllBankFees({ silent: true, excludeBankIds: matchedIds })
      : { registeredCount: 0, registeredTotal: 0, skippedNoSchool: 0 };
    const totalDone = count + feeRes.registeredCount;
    setBannerNotice({
      text: totalDone > 0
        ? `تطبیق خودکار انجام شد: ${count} تراکنش با اسناد ثبت‌شده تطبیق یافت${feeRes.registeredCount ? ` و ${feeRes.registeredCount} کارمزد به صورت خودکار در هزینه‌ها ثبت شد` : ''}.`
        : 'مورد جدیدی برای تطبیق خودکار پیدا نشد. ردیف‌های باقی‌مانده در «اقدام لازم» هستند.',
      type: totalDone > 0 ? 'success' : 'info',
    });
  };

  // OPEN UNIFIED RESOLVE MODAL
  const openResolveModal = (row: BankTransaction) => {
    if (isShaparakAggregateRow(row)) {
      // An aggregate is the sum of card-reader rows already in the books; registering it would count the money twice.
      setBannerNotice({
        text: 'این واریز «شاپرک تجمیعی» جمع چند تراکنش کارتخوان است و نباید جداگانه ثبت شود. گزارش پوز (ریز تراکنش‌ها) همان روز را وارد کنید تا خودکار به آن‌ها وصل شود.',
        type: 'info',
      });
      return;
    }
    setResolveRow(row);
    setResolveModalError('');
    setResolveErrorTargetTxId(null);
    setResolveSelectedStudent(null);
    setResolveStudentSearch('');

    const stream = getTransactionStream(row);
    // Only a registered terminal / petty card decides the school. Otherwise the user must choose it.
    const todoRow = managerTodoRows.find((x) => Number(x.id) === Number(row.id));
    const todoSchools: number[] = Array.isArray(todoRow?.school_ids) ? todoRow.school_ids.map((id: any) => Number(id)) : [];
    const allowedTodoSchools = todoSchools.filter((id) => managerAllowedSchoolIds.has(id));
    const managerDefaultSchool = allowedTodoSchools.length === 1 ? allowedTodoSchools[0] : 0;
    const scId = ownerOfRow(row, terminalRegistry, effectivePettyCashCards, selectedBankAccount).schoolId || Number(todoRow?.school_id || 0) || managerDefaultSchool || Number(row.assigned_student_id ? row.school_id : 0) || (!isSenior && !todoRow ? Number(String(currentUser?.school_id || '').split(/[,،;؛]/)[0] || 0) : 0);
    setResolveSchoolId(scId);

    // Pick initial mode: deposit or POS -> tuition, withdrawal -> expense
    if (row.direction === 'deposit' || row.direction === 'pos_sale') {
      // A collected cheque of this amount is already in the books: offer linking it first, not a second payment.
      setResolveMode(cheques.some((c) => chequeStage(c) === 'cleared' && Number(c.amount) === Number(row.amount)) ? 'link' : 'tuition');
    } else {
      setResolveMode('expense');
    }

    setResolveComment(row.description || (row.direction === 'deposit' ? 'واریزی بانکی' : 'هزینه بانکی'));
    setResolvePaymentSource(stream === 'petty' || todoRow?.kind === 'petty' ? 'petty_cash' : 'bank');

    // Auto select bank fee category if stream is fees
    if (stream === 'fees') {
      const feeCat = categories.find((c) => c.id === '10' || c.name.includes('کارمزد'));
      setResolveCategoryId(feeCat ? feeCat.id : '');
    } else {
      setResolveCategoryId('');
    }
  };

  useEffect(() => {
    if (!initialRowId || initialRowHandled) return;
    const row = bankTransactions.find((item) => Number(item.id) === Number(initialRowId));
    if (!row) return;
    if (!isSenior && !managerTodoRows.some((item) => Number(item.id) === Number(initialRowId))) return;
    setInitialRowHandled(true);
    openResolveModal(row);
  }, [initialRowId, initialRowHandled, bankTransactions, managerTodoRows, isSenior]);

  // SUBMIT UNIFIED RESOLVE ACTION
  const handleResolveSubmit = () => {
    if (!resolveRow) return;
    setResolveModalError('');

    try {
      const amt = Number(resolveRow.amount || 0);
      const date = resolveRow.date;
      const tracking = resolveRow.tracking_code || resolveRow.reference_number || 'بانکی';
      const comment = resolveComment.trim() || resolveRow.description || 'تراکنش بانکی ثبت‌شده';
      if (resolveMode === 'expense' && !resolveSchoolId) {
        setResolveModalError('مدرسه‌ی این هزینه را انتخاب کنید.');
        return;
      }
      if (resolveMode === 'expense' && !resolveCategoryId) {
        setResolveModalError('سرفصل هزینه را انتخاب کنید.');
        return;
      }

      if (resolveMode === 'tuition') {
        if (!resolveSelectedStudent) {
          setResolveModalError('لطفاً دانش‌آموز مربوط به این واریزی را انتخاب کنید.');
          return;
        }

        const waitingCheque = cheques.find((c) =>
          chequeStage(c) === 'cleared' && c.student_id === resolveSelectedStudent.id && Number(c.amount) === amt);
        if (waitingCheque && !window.confirm(
          `«${resolveSelectedStudent.name}» یک چک وصول‌شده به همین مبلغ (${formatRial(amt)} ریال) دارد که هنوز تطبیق نخورده و قبلاً از بدهی‌اش کم شده است.\n\nاگر این واریزی همان چک است، «لغو» را بزنید و از «پیوند با سند موجود» آن را وصل کنید.\n\n«تأیید» را فقط وقتی بزنید که این یک پرداخت جداگانه است.`,
        )) {
          setResolveMode('link');
          return;
        }

        addTuitionPayment({
          student_id: resolveSelectedStudent.id,
          amount: amt,
          date,
          description: comment,
          payment_method: resolveRow.direction === 'pos_sale' ? 'کارت خوان' : 'کارت به کارت',
          tracking_code: tracking,
          pos_terminal_number: resolveRow.terminal_number || undefined,
          bank_transaction_id: resolveRow.id,
          school_id: resolveSchoolId || resolveSelectedStudent.school_id,
        });

        setBannerNotice({
          text: `شهریه به مبلغ ${formatRial(amt)} ریال برای «${resolveSelectedStudent.name}» در دفاتر ثبت شد و با ردیف بانک تطبیق یافت.`,
          type: 'success',
        });
      } else if (resolveMode === 'expense') {
        const catObj = categories.find((c) => c.id === resolveCategoryId);
        const card = normalizeCard(resolveRow.source_card_number || resolveRow.card_number);

        addExpense({
          category_id: resolveCategoryId,
          amount: amt,
          date,
          tracking_code: tracking,
          payment_source: resolvePaymentSource,
          comment,
          school_id: resolveSchoolId,
          petty_cash_card: card || undefined,
          bank_transaction_id: resolveRow.id,
        });

        setBannerNotice({
          text: `هزینه «${catObj?.name || 'مدرسه'}» به مبلغ ${formatRial(amt)} ریال در دفاتر ثبت شد و با ردیف بانک تطبیق یافت.`,
          type: 'success',
        });
      }

      setResolveRow(null);
    } catch (err) {
      setResolveModalError('خطا در ثبت: ' + String(err));
    }
  };

  // MANUAL LINK RESOLUTION (Link existing book tx to this bank row)
  const handleLinkExistingTx = (tx: Transaction) => {
    if (!resolveRow) return;
    setResolveErrorTargetTxId(null);
    updateBankTransaction(resolveRow.id, {
      reconciled: true,
      matched_transaction_id: tx.id,
      assigned_student_id: tx.student_id,
      assigned_student_name: tx.student_name,
      assigned_purpose: tx.student_name ? `شهریه ${tx.student_name}` : tx.expense_category_name || tx.description || 'ثبت دفتری',
      school_id: tx.school_id,
      school_name: tx.school_name,
    });
    updateTransaction(tx.id, {
      reconciled: true,
      bank_transaction_id: resolveRow.id,
    });
    setResolveRow(null);
    setBannerNotice({
      text: 'پیوند دستی با سند دفتری با موفقیت ثبت شد.',
      type: 'success',
    });
  };

  // UNLINK / DETACH
  const handleUnlink = (b: BankTransaction) => {
    if (!confirm('آیا از لغو تطبیق این ردیف با دفاتر اطمینان دارید؟')) return;
    unlinkBankMatch(b.id);
    updateBankTransaction(b.id, {
      assigned_student_id: undefined,
      assigned_student_name: undefined,
      assigned_purpose: undefined,
    });
    setBannerNotice({ text: 'درخواست لغو تطبیق ثبت شد؛ ارتباط در سرور نیز پاک می‌شود.', type: 'info' });
  };

  // EXCEL IMPORT — the POS file and the account statement are two different files, imported separately.
  const [importBusy, setImportBusy] = useState<BankExcelKind | null>(null);
  const [pendingAutoMatch, setPendingAutoMatch] = useState(false);

  // Rows older than this Jalali date are skipped on import, so a whole year of statement does not flood the managers.
  const fromKey = `school_finance_import_from_${account.id}`;
  const defaultFromJalali = () => {
    const d = new Date(); d.setDate(d.getDate() - 30);
    return jalaliFromGregorian(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
  };
  const [importFromJalali, setImportFromJalali] = useState<string>(() => {
    try { return localStorage.getItem(fromKey) || defaultFromJalali(); } catch { return defaultFromJalali(); }
  });
  const changeImportFrom = (v: string) => {
    setImportFromJalali(v);
    try { localStorage.setItem(fromKey, v); } catch { /* ignore */ }
  };

  const importFile = (kind: BankExcelKind) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    setImportBusy(kind);
    const reader = new FileReader();
    reader.onerror = () => { setImportBusy(null); setBannerNotice({ text: 'خواندن فایل ناموفق بود.', type: 'error' }); };
    reader.onload = (evt) => importExcelData(kind, evt.target?.result as ArrayBuffer);
    reader.readAsArrayBuffer(file);
  };

  const fetchFromBank = async (kind: BankExcelKind) => {
    try {
      const data = await fetchBankStatement();
      if (data) importRef.current(kind, data);
    } catch (err) {
      setBannerNotice({ text: 'دریافت از سایت بانک ناموفق بود: ' + (err instanceof Error ? err.message : String(err)), type: 'error' });
    }
  };

  const importExcelData = (kind: BankExcelKind, data: ArrayBuffer) => {
      try {
        let fromDate = '';
        if (importFromJalali.trim()) {
          try { fromDate = jalaliToIso(importFromJalali); } catch { throw new Error('«از تاریخ» معتبر نیست؛ مثل 1405/08/01 بنویسید یا خالی بگذارید.'); }
        }
        const parsed = parseBankExcel(data, kind, account, { fromDate });
        if (parsed.fileAccount && account.account_number && !sameAccountNumber(parsed.fileAccount, account.account_number)) {
          throw new Error(`این فایل مربوط به حساب ${parsed.fileAccount} است، ولی شما در صفحه‌ی «${account.name}» (${account.account_number}) هستید. فایل را در صفحه‌ی حساب درست وارد کنید.`);
        }
        const keyOf = (b: { date: string; amount: number; tracking_code?: string; reference_number?: string; pos_reference_code?: string; terminal_number?: string; direction?: string; source_card_number?: string }) =>
          [b.date, b.amount, b.tracking_code || '', b.reference_number || '', b.pos_reference_code || '', normalizeTerminal(b.terminal_number), b.direction || '', normalizeCard(b.source_card_number)].join('|');
        const existing = new Set(bankTransactions.filter((b) => rowBelongsToAccount(b, account)).map(keyOf));
        // Identity of the real bank line (account|date|amount|pos/ref/tracking code); unlike keyOf it survives the
        // amount coming back from the sheet as text ("2,800") or a re-import producing different row ids.
        const existingIdentities = new Set<string>();
        bankTransactions.forEach((b) => { const i = bankLineIdentity(b); if (i.strong) existingIdentities.add(i.key); });
        // Also deduplicate rows within the file being imported. A filter against
        // the pre-import set alone lets identical rows in the same workbook all pass.
        const seen = new Set(existing);
        const fresh = parsed.rows.filter((r) => {
          const key = keyOf(r);
          const ident = bankLineIdentity(r);
          if (seen.has(key) || (ident.strong && existingIdentities.has(ident.key))) return false;
          seen.add(key);
          if (ident.strong) existingIdentities.add(ident.key);
          return true;
        });
        const duplicates = parsed.rows.length - fresh.length;
        const label = kind === 'pos' ? 'پوز' : 'صورتحساب';
        if (!fresh.length) {
          setBannerNotice({ text: `از فایل ${label} ردیف جدیدی نبود${duplicates ? ` (${duplicates} ردیف قبلاً وارد شده بود)` : ''}.`, type: 'info' });
          return;
        }
        const count = importBankTransactions(fresh, { feeSchoolId: effectiveFeeSchoolId || undefined });
        setBannerNotice({
          text: `${count} ردیف جدید از اکسل ${label} وارد شد${parsed.skippedOld ? ` (${parsed.skippedOld} ردیف قدیمی‌تر از ${importFromJalali} رد شد)` : ''}${duplicates ? ` و ${duplicates} ردیف تکراری نادیده گرفته شد` : ''}${parsed.skippedNoAmount ? `؛ ${parsed.skippedNoAmount} ردیف بدون مبلغ/تاریخ رد شد` : ''}. تطبیق خودکار در حال اجراست و مدیران مربوط به‌زودی خبردار می‌شوند.`,
          type: 'success',
        });
        setActiveTab('todo');
        setPendingAutoMatch(true);
      } catch (err) {
        setBannerNotice({ text: 'خطا در خواندن فایل اکسل: ' + (err instanceof Error ? err.message : String(err)), type: 'error' });
      } finally {
        setImportBusy(null);
      }
  };
  // The bank site stays open for minutes; import with the data as it is when the file arrives, not when it was opened.
  const importRef = useRef(importExcelData);
  importRef.current = importExcelData;

  // The server also dedupes by the real bank line; tell the user how many rows it recognised as already imported.
  useEffect(() => {
    if (!bankUploadReport) return;
    const parts = [
      bankUploadReport.skippedDuplicates > 0 ? `سرور ${bankUploadReport.skippedDuplicates} ردیف تکراری (قبلاً وارد شده) را نادیده گرفت` : '',
      bankUploadReport.updated > 0 ? `${bankUploadReport.updated} ردیف موجود (تاریخ/ساعت اشتباه) اصلاح شد` : '',
      bankUploadReport.invalidDate > 0 ? `${bankUploadReport.invalidDate} ردیف بدون تاریخ معتبر وارد نشد` : '',
      bankUploadReport.feesSkippedDuplicate > 0 ? `${bankUploadReport.feesSkippedDuplicate} کارمزد تکراری دوباره در هزینه‌ها ثبت نشد` : '',
    ].filter(Boolean).join(' و ');
    if (parts) setBannerNotice({ text: `${parts}.`, type: 'info' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bankUploadReport]);

  // Run automatic matching on freshly imported rows (server handles bulk fee auto-registration inside bank_upload).
  useEffect(() => {
    if (!pendingAutoMatch) return;
    setPendingAutoMatch(false);
    const matchedIds = new Set<number>();
    const count = runAutoMatch(matchedIds);
    const feeRes = isSenior && !effectiveFeeSchoolId
      ? autoRegisterAllBankFees({ silent: true, excludeBankIds: matchedIds })
      : { registeredCount: 0, registeredTotal: 0, skippedNoSchool: 0 };
    if (count > 0 || feeRes.registeredCount > 0) {
      const parts = [
        count > 0 ? `${count} ردیف خودکار تطبیق خورد` : '',
        feeRes.registeredCount > 0 ? `${feeRes.registeredCount} کارمزد در هزینه‌ها ثبت شد` : '',
      ].filter(Boolean).join(' و ');
      setBannerNotice((prev) => ({ text: `${prev?.text || ''} ${parts}.`.trim(), type: 'success' }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingAutoMatch, bankTransactions]);

  // EXPORT 4-PART RECONCILIATION STATEMENT TO EXCEL
  const exportStatementToExcel = () => {
    const wb = XLSX.utils.book_new();

    // Sum calculations
    let bookDebits = 0;
    let bookCredits = 0;
    transactions.forEach((t) => {
      if (selectedSchoolId !== 0 && t.school_id !== selectedSchoolId) return;
      if (t.kind === 'شهریه' || t.kind === 'دریافت متفرقه' || t.kind === 'کمک به مجموعه') bookDebits += Number(t.amount || 0);
      else if (t.kind === 'هزینه') bookCredits += Number(t.amount || 0);
    });
    const bookBalance = bookDebits - bookCredits;

    let bankIn = 0;
    let bankOut = 0;
    let bankUnmatchedIn = 0;
    let bankUnmatchedOut = 0;
    visibleBankRows.forEach((b) => {
      const amt = Number(b.amount || 0);
      if (b.direction === 'deposit' || b.direction === 'pos_sale') {
        if (b.shaparak === 'detail_covered') return; // already inside its settled aggregate
        bankIn += amt;
        if (!b.reconciled && b.shaparak !== 'aggregate_settled') bankUnmatchedIn += amt;
      } else {
        bankOut += amt;
        if (!b.reconciled) bankUnmatchedOut += amt;
      }
    });
    const bankBalance = bankIn - bankOut;

    const data = [
      ['صورت مغایرت بانکی مدرسة القرآن', 'تاریخ گزارش:', todayJalali()],
      ['واحد / مدرسه:', selectedSchoolId === 0 ? 'کلیه مدارس و مراکز' : schools.find((s) => s.id === selectedSchoolId)?.name || ''],
      [],
      ['ردیف', 'شرح حسابداری', 'مبلغ (ریال)'],
      ['۱', 'مانده طبق دفاتر حسابداری', bookBalance],
      ['۲', '(+) اقلام باز بستانکار صورتحساب بانک (واریزی‌های ثبت‌نشده در دفاتر)', bankUnmatchedIn],
      ['۳', '(-) اقلام باز بدهکار صورتحساب بانک (برداشت‌ها و کارمزدهای ثبت‌نشده)', bankUnmatchedOut],
      ['۴', 'مانده تعدیل‌شده دفاتر', bookBalance + bankUnmatchedIn - bankUnmatchedOut],
      [],
      ['۵', 'مانده طبق صورتحساب بانک', bankBalance],
      ['۶', 'تراز و اختلاف نهایی', Math.abs((bookBalance + bankUnmatchedIn - bankUnmatchedOut) - bankBalance)],
    ];

    const ws = XLSX.utils.aoa_to_sheet(data);
    XLSX.utils.book_append_sheet(wb, ws, 'صورت مغایرت');
    const fileName = `صورت_مغایرت_بانکی_${todayJalali().replace(/\//g, '-')}.xlsx`;
    try {
      // Blob download is more reliable than XLSX.writeFile in Android WebView.
      const bytes = XLSX.write(wb, { bookType: 'xlsx', type: 'array', compression: true });
      const blob = new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = fileName;
      link.style.display = 'none';
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
      setBannerNotice({ text: 'فایل خروجی اکسل آماده شد. پوشهٔ دریافت‌ها را بررسی کنید.', type: 'success' });
    } catch (err) {
      setBannerNotice({ text: 'ساخت خروجی اکسل ناموفق بود: ' + (err instanceof Error ? err.message : String(err)), type: 'error' });
    }
  };

  // Filtered candidate students for resolution modal
  const candidateStudents = useMemo(() => {
    if (!resolveRow) return [];
    const pool = students.filter((s) => s.active && (!resolveSchoolId || s.school_id === resolveSchoolId));
    if (!resolveStudentSearch.trim()) return pool.slice(0, 15);
    return pool.filter((s) => matchesStudentSearch(s, resolveStudentSearch)).slice(0, 15);
  }, [students, resolveRow, resolveSchoolId, resolveStudentSearch]);

  // Candidate book transactions for manual link (code-matching candidates sorted first, then nearest date)
  const candidateBookTxs = useMemo(() => {
    if (!resolveRow) return [];
    return transactions
      .filter((t) => {
        if (t.reconciled) return false;
        if (!isBankEligibleTransaction(t, cheques)) return false;
        return Number(t.amount) === Number(resolveRow.amount);
      })
      .sort((a, b) => {
        const aCheque = chequeForTransaction(a, cheques) ? 0 : 1;
        const bCheque = chequeForTransaction(b, cheques) ? 0 : 1;
        if (aCheque !== bCheque) return aCheque - bCheque;
        const aCode = bankMatchesTxCode(resolveRow, a.tracking_code) ? 0 : 1;
        const bCode = bankMatchesTxCode(resolveRow, b.tracking_code) ? 0 : 1;
        if (aCode !== bCode) return aCode - bCode;
        // School is not a condition; documents of the chosen school are only listed first.
        const aSchool = !resolveSchoolId || Number(a.school_id) === Number(resolveSchoolId) ? 0 : 1;
        const bSchool = !resolveSchoolId || Number(b.school_id) === Number(resolveSchoolId) ? 0 : 1;
        if (aSchool !== bSchool) return aSchool - bSchool;
        return safeDayDiff(resolveRow.date, a.date) - safeDayDiff(resolveRow.date, b.date);
      })
      .slice(0, 30);
  }, [transactions, cheques, resolveRow, resolveSchoolId]);

  const openRelatedBookTransaction = (transactionId: number) => {
    setNavHint('transactions', `transaction:${transactionId}`);
    setCurrentScreen('transactions');
    setResolveRow(null);
  };

  // "Action needed" report: bank rows nobody registered yet, grouped by the responsible manager / school.
  const accountReport = useMemo(
    () => buildAccountReport(
      enrichedBankRows.filter((r) => {
        if (!rowBelongsToAccount(r, selectedBankAccount) || r.shaparak === 'aggregate_settled') return false;
        return isSenior || managerTodoRows.some((x) => Number(x.id) === Number(r.id));
      }).map((r) => {
        if (isSenior) return r;
        const todo = managerTodoRows.find((x) => Number(x.id) === Number(r.id));
        return todo ? { ...r, school_id: Number(todo.school_id || r.school_id || 0), terminal_number: todo.terminal || r.terminal_number, source_card_number: todo.source_card || r.source_card_number } : r;
      }),
      { registry: terminalRegistry, cards: effectivePettyCashCards, account: selectedBankAccount, schools },
    ),
    [enrichedBankRows, terminalRegistry, effectivePettyCashCards, selectedBankAccount, schools, isSenior, managerTodoRows],
  );

  const [todoBusy, setTodoBusy] = useState(false);

  const notifyManagers = async () => {
    setTodoBusy(true);
    try {
      const res = await postToAppsScript({ action: 'bank_notify' });
      if (!res?.success) throw new Error(res?.error || 'خطای سرور');
      const extra = [
        res.no_manager ? `${res.no_manager} ردیف مدیر مشخصی نداشت (کارت یا مدرسه‌اش مدیر ندارد)` : '',
        res.unassigned ? `${res.unassigned} ردیف هنوز مدرسه ندارد؛ ابتدا پایانه‌اش را ثبت کنید` : '',
      ].filter(Boolean).join('؛ ');
      setBannerNotice({
        text: res.messages
          ? `برای ${res.rows} ردیف ثبت‌نشده، ${res.messages} پیام به مدیران مربوط ارسال شد.${extra ? ' ' + extra + '.' : ''}`
          : `پیام تازه‌ای لازم نبود؛ مدیران قبلاً خبردار شده‌اند.${extra ? ' ' + extra + '.' : ''}`,
        type: res.messages ? 'success' : 'info',
      });
    } catch (err) {
      setBannerNotice({ text: 'ارسال اطلاع‌رسانی ناموفق بود: ' + (err instanceof Error ? err.message : String(err)), type: 'error' });
    } finally {
      setTodoBusy(false);
    }
  };

  // Registers a terminal for one or more schools (a terminal can be shared by several shifts/schools).
  const registerTerminalForSchool = (terminal: string, schoolIds: number[]) => {
    const t = normalizeTerminal(terminal);
    const ids = Array.from(new Set(schoolIds.filter(Boolean)));
    if (!t || !ids.length) return;
    saveTerminalsAndCards(
      [
        ...posTerminals.filter((p) => normalizeTerminal(p.terminal) !== t),
        ...ids.map((id) => ({ terminal: t, schoolId: id, schoolName: schools.find((sc) => sc.id === id)?.name || '' })),
      ],
      pettyCashCards,
    );
  };

  // Removes school tags that no registered terminal/card justifies (e.g. the old "everything is school 1").
  const cleanWrongTags = async () => {
    setTodoBusy(true);
    try {
      const dry = await postToAppsScript({ action: 'bank_untag', dry_run: true });
      if (!dry?.success) throw new Error(dry?.error || 'خطای سرور');
      if (!dry.cleared) { setBannerNotice({ text: 'برچسب اشتباهی پیدا نشد؛ همه‌ی برچسب‌ها با پایانه/کارت ثبت‌شده می‌خوانند.', type: 'success' }); return; }
      const detail = Object.entries(dry.by_terminal || {}).map(([t, n]) => `پایانه ${t}: ${n}`).join('، ');
      if (!window.confirm(`${dry.cleared} ردیف بانکی برچسب مدرسه‌ای دارند که هیچ پایانه یا کارت ثبت‌شده‌ای آن را تأیید نمی‌کند (${detail}).\nبرچسب این ردیف‌ها برداشته شود؟ خود ردیف‌های بانک حذف نمی‌شوند.`)) return;
      const res = await postToAppsScript({ action: 'bank_untag' });
      if (!res?.success) throw new Error(res?.error || 'خطای سرور');
      await refreshBankData({ force: true });
      setBannerNotice({ text: `برچسب اشتباه ${res.cleared} ردیف برداشته شد.`, type: 'success' });
    } catch (err) {
      setBannerNotice({ text: 'پاک‌سازی ناموفق بود: ' + (err instanceof Error ? err.message : String(err)), type: 'error' });
    } finally {
      setTodoBusy(false);
    }
  };

  // Deletes the not-yet-reconciled rows of THIS account on the server (wrong import / wrong dates), then re-import.
  const purgeAccountRows = async () => {
    setTodoBusy(true);
    try {
      const dry = await postToAppsScript({ action: 'bank_purge', bank_account_id: account.id, dry_run: true });
      if (!dry?.success) throw new Error(dry?.error || 'خطای سرور');
      if (!dry.deleted) { setBannerNotice({ text: 'ردیف تطبیق‌نشده‌ای در این حساب نیست که پاک شود.', type: 'info' }); return; }
      if (!window.confirm(`${dry.deleted} ردیف تطبیق‌نشده‌ی حساب «${account.name}» از Google Sheets پاک می‌شود تا فایل‌ها را دوباره وارد کنید.\nردیف‌های تطبیق‌خورده یا ثبت‌شده برای دانش‌آموز پاک نمی‌شوند. ادامه می‌دهید؟`)) return;
      const res = await postToAppsScript({ action: 'bank_purge', bank_account_id: account.id });
      if (!res?.success) throw new Error(res?.error || 'خطای سرور');
      await refreshBankData({ force: true });
      setBannerNotice({ text: `${res.deleted} ردیف تطبیق‌نشده پاک شد. حالا اکسل‌ها را دوباره وارد کنید.`, type: 'success' });
    } catch (err) {
      setBannerNotice({ text: 'پاک‌سازی ناموفق بود: ' + (err instanceof Error ? err.message : String(err)), type: 'error' });
    } finally {
      setTodoBusy(false);
    }
  };

  // Bulk deduplication for bank fees that share the same bank reference identifier.
  const dedupeFeeRowsByIdentifier = async () => {
    setTodoBusy(true);
    try {
      const payload = { action: 'bank_purge', mode: 'fee_identifier_duplicates', bank_account_id: account.id, dry_run: true };
      const dry = await postToAppsScript(payload);
      if (!dry?.success) throw new Error(dry?.error || dry?.message || 'خطای سرور');
      if (!dry.deleted) {
        setBannerNotice({
          text: (dry as any).protected
            ? `ردیف تکراریِ قابل حذف پیدا نشد؛ ${(dry as any).protected} ردیف به‌دلیل داشتن پیوند حسابداری/یادداشت محافظت شد.`
            : 'کارمزد تکراری با شناسه بانکی یکسان در این حساب پیدا نشد.',
          type: 'info',
        });
        return;
      }
      const details = `${dry.deleted} ردیف تکراری کارمزد در ${(dry as any).duplicate_groups || 0} گروه شناسایی شد. از هر گروه یک ردیف باقی می‌ماند. ردیف‌های دارای پیوند حسابداری یا یادداشت حذف نمی‌شوند.`;
      if (!window.confirm(details + '\nادامه می‌دهید؟')) return;
      const res = await postToAppsScript({ ...payload, dry_run: false });
      if (!res?.success) throw new Error(res?.error || res?.message || 'خطای سرور');
      await refreshBankData({ force: true });
      setBannerNotice({
        text: `${res.deleted || 0} ردیف تکراری کارمزد حذف شد؛ ${(res as any).protected || 0} ردیف محافظت‌شده دست‌نخورده ماند.`,
        type: 'success',
      });
    } catch (err) {
      setBannerNotice({ text: 'یکسان‌سازی کارمزدها ناموفق بود: ' + (err instanceof Error ? err.message : String(err)), type: 'error' });
    } finally {
      setTodoBusy(false);
    }
  };

  // Removes duplicate statement rows (the same file imported twice) of THIS account on the server.
  const dedupeAccountRows = async () => {
    setTodoBusy(true);
    try {
      const dry = await postToAppsScript({ action: 'bank_purge', mode: 'duplicates', bank_account_id: account.id, dry_run: true });
      if (!dry?.success) throw new Error(dry?.error || dry?.message || 'خطای سرور');
      if (!dry.deleted) { setBannerNotice({ text: 'ردیف تکراری در این حساب نیست.', type: 'info' }); return; }
      if (!window.confirm(`${dry.deleted} ردیف تکراری حساب «${account.name}» پاک می‌شود. از هر گروه تکراری یک ردیف می‌ماند (اولویت با ردیف تطبیق‌خورده، بعد ردیفِ دارای مدرسه). ادامه می‌دهید؟`)) return;
      const res = await postToAppsScript({ action: 'bank_purge', mode: 'duplicates', bank_account_id: account.id });
      if (!res?.success) throw new Error(res?.error || res?.message || 'خطای سرور');
      await refreshBankData({ force: true });
      setBannerNotice({ text: `${res.deleted} ردیف تکراری پاک شد.`, type: 'success' });
    } catch (err) {
      setBannerNotice({ text: 'حذف تکراری‌ها ناموفق بود: ' + (err instanceof Error ? err.message : String(err)), type: 'error' });
    } finally {
      setTodoBusy(false);
    }
  };

  const showFilterToolbar = activeTab !== 'todo' && activeTab !== 'terminals_cards';
  const tabs: Array<{ id: typeof activeTab; label: string; count?: number; tone?: string }> = [
    { id: 'todo', label: 'اقدام لازم', count: accountReport.unregisteredCount || undefined, tone: 'text-amber-700' },
    { id: 'unmatched', label: 'صف انتظار', count: stats.unmatchedCount || undefined, tone: 'text-amber-700' },
    { id: 'daily', label: 'گردش روزانه', count: dailyGroups.length || undefined },
    { id: 'fees', label: 'کارمزدها', count: feeRows.length || undefined },
    { id: 'matched', label: 'تطبیق‌یافته', count: stats.matchedCount || undefined, tone: 'text-teal-700' },
    { id: 'statement', label: 'صورت مغایرت' },
    ...(isSenior ? [{ id: 'terminals_cards' as const, label: 'کارت و پوز' }] : []),
  ];

  return (
    <div className="min-h-screen bg-[#f4f6f9] pb-24 text-slate-800 overflow-x-hidden">
      <Header title={`تطبیق حساب: ${account.name}`} onBack={onBack} />

      <main className="max-w-5xl mx-auto px-3 sm:px-5 py-5 space-y-4 min-w-0">

        {/* ACCOUNT SUMMARY & PRIMARY ACTIONS */}
        <section className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
          <div className="p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="min-w-0 space-y-1">
              <button
                type="button"
                onClick={onBack}
                className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-slate-900 transition-colors"
              >
                <ChevronDown className="w-3.5 h-3.5 rotate-90" />
                <span>همه حساب‌های بانکی</span>
              </button>
              <h1 className="text-lg sm:text-xl font-bold text-slate-900 truncate">{account.name}</h1>
              <div className="text-xs text-slate-500 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 tabular-nums">
                <span>{account.bank_name}</span>
                <span aria-hidden="true">·</span>
                <span dir="ltr">{account.account_number}</span>
              </div>
            </div>

            {isSenior && (
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <label
                  className={`cursor-pointer min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 rounded-xl text-white font-bold text-xs hover:opacity-90 active:scale-95 transition-all whitespace-nowrap ${importBusy ? 'opacity-60 pointer-events-none' : ''}`}
                  style={{ backgroundColor: accentColor }}
                >
                  <Upload className="w-4 h-4 shrink-0" />
                  <span>{importBusy === 'pos' ? 'در حال خواندن…' : 'ورود پوز'}</span>
                  <input type="file" accept=".xlsx,.xls" onChange={importFile('pos')} className="hidden" />
                </label>

                <label
                  className={`cursor-pointer min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs active:scale-95 transition-all whitespace-nowrap ${importBusy ? 'opacity-60 pointer-events-none' : ''}`}
                >
                  <FileSpreadsheet className="w-4 h-4 shrink-0" />
                  <span>{importBusy === 'statement' ? 'در حال خواندن…' : 'ورود صورتحساب'}</span>
                  <input type="file" accept=".xlsx,.xls" onChange={importFile('statement')} className="hidden" />
                </label>

                {canFetchFromBank() && ([['statement', 'دریافت صورتحساب از بانک'], ['pos', 'دریافت پوز از بانک']] as const).map(([kind, label]) => (
                  <button
                    key={kind}
                    type="button"
                    onClick={() => fetchFromBank(kind)}
                    disabled={!!importBusy}
                    className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs active:scale-95 transition-all whitespace-nowrap disabled:opacity-60"
                  >
                    {label}
                  </button>
                ))}

                <button
                  type="button"
                  onClick={() => setShowToolsMenu((v) => !v)}
                  className={`min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 rounded-xl border text-xs font-semibold transition-colors whitespace-nowrap ${
                    showToolsMenu
                      ? 'bg-slate-100 border-slate-300 text-slate-900'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                  aria-expanded={showToolsMenu}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
                  <span>ابزارها</span>
                </button>
              </div>
            )}
          </div>

          {/* Collapsible Data & Maintenance Tools */}
          {isSenior && showToolsMenu && (
            <div className="border-t border-slate-100 bg-slate-50/80 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700">
                  <span>شروع ورود اکسل از تاریخ:</span>
                  <input
                    type="text"
                    inputMode="numeric"
                    dir="ltr"
                    value={importFromJalali}
                    onChange={(e) => changeImportFrom(e.target.value)}
                    placeholder="1405/08/01"
                    className="w-28 min-h-[36px] rounded-xl bg-white border border-slate-200 text-slate-900 px-2.5 text-xs text-center font-semibold tabular-nums outline-none focus:border-slate-400"
                  />
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleSmartReconcile}
                    className="min-h-[36px] inline-flex items-center gap-1.5 px-3 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 text-slate-800 font-semibold text-xs transition-colors"
                  >
                    <Sparkles className="w-3.5 h-3.5 shrink-0" style={{ color: accentColor }} />
                    <span>تطبیق خودکار مجدد</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => autoRegisterAllBankFees()}
                    className="min-h-[36px] inline-flex items-center gap-1.5 px-3 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 text-slate-800 font-semibold text-xs transition-colors"
                  >
                    <Zap className="w-3.5 h-3.5 shrink-0 text-amber-600" />
                    <span>ثبت خودکار کارمزدها</span>
                  </button>
                </div>
              </div>

              <div className="pt-2.5 border-t border-slate-200/70 flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-medium text-slate-500 ml-1">نگهداری و پاک‌سازی:</span>
                <button
                  type="button"
                  onClick={dedupeAccountRows}
                  disabled={todoBusy}
                  className="min-h-[34px] inline-flex items-center gap-1.5 px-2.5 rounded-lg bg-white border border-slate-200 hover:border-amber-300 hover:bg-amber-50 text-slate-700 hover:text-amber-900 text-[11px] font-semibold disabled:opacity-50 transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>حذف تکراری‌ها</span>
                </button>
                <button
                  type="button"
                  onClick={dedupeFeeRowsByIdentifier}
                  disabled={todoBusy}
                  className="min-h-[34px] inline-flex items-center gap-1.5 px-2.5 rounded-lg bg-white border border-slate-200 hover:border-indigo-300 hover:bg-indigo-50 text-slate-700 hover:text-indigo-900 text-[11px] font-semibold disabled:opacity-50 transition-colors"
                >
                  <Layers className="w-3.5 h-3.5" />
                  <span>یکسان‌سازی کارمزدها</span>
                </button>
                <button
                  type="button"
                  onClick={purgeAccountRows}
                  disabled={todoBusy}
                  className="min-h-[34px] inline-flex items-center gap-1.5 px-2.5 rounded-lg bg-white border border-slate-200 hover:border-rose-300 hover:bg-rose-50 text-rose-700 text-[11px] font-semibold disabled:opacity-50 transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>پاک‌سازی تطبیق‌نشده‌ها</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!window.confirm('تمام ردیف‌های واردشده از اکسل بانک و پوز فقط از این دستگاه پاک شوند؟ اسناد حسابداری و اطلاعات Google Sheets حذف نمی‌شوند.')) return;
                    clearImportedBankTransactions();
                    setBannerNotice({ text: 'اطلاعات واردشده از اکسل بانک و پوز از این دستگاه پاک شد. اسناد حسابداری و اطلاعات مشترک دست‌نخورده ماندند.', type: 'success' });
                  }}
                  className="min-h-[34px] inline-flex items-center gap-1.5 px-2.5 rounded-lg bg-white border border-slate-200 hover:border-rose-300 hover:bg-rose-50 text-rose-700 text-[11px] font-semibold transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>صفر کردن کش اکسل</span>
                </button>
              </div>
            </div>
          )}

          {/* Clean 4-Column KPI Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 border-t border-slate-100 divide-y sm:divide-y-0 divide-x divide-x-reverse divide-slate-100">
            <button
              type="button"
              onClick={() => setActiveTab('unmatched')}
              className={`px-4 py-3 text-right transition-colors ${activeTab === 'unmatched' ? 'bg-slate-50' : 'hover:bg-slate-50/70'}`}
            >
              <div className="text-[11px] text-slate-500">در انتظار اقدام</div>
              <div className="text-base sm:text-lg font-bold text-amber-700 mt-0.5 tabular-nums">
                {stats.unmatchedCount.toLocaleString('fa-IR')} <span className="text-[11px] font-normal text-slate-500">ردیف</span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('daily')}
              className={`px-4 py-3 text-right transition-colors ${activeTab === 'daily' ? 'bg-slate-50' : 'hover:bg-slate-50/70'}`}
            >
              <div className="text-[11px] text-slate-500">واریزی و پوز</div>
              <div className="text-sm sm:text-base font-bold text-teal-700 mt-0.5 tabular-nums truncate">
                {formatRial(stats.totalIn)} <span className="text-[11px] font-normal text-slate-500">ریال</span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('daily')}
              className="px-4 py-3 text-right hover:bg-slate-50/70 transition-colors"
            >
              <div className="text-[11px] text-slate-500">برداشت و تن‌خواه</div>
              <div className="text-sm sm:text-base font-bold text-rose-700 mt-0.5 tabular-nums truncate">
                {formatRial(stats.totalOut)} <span className="text-[11px] font-normal text-slate-500">ریال</span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('fees')}
              className={`px-4 py-3 text-right transition-colors ${activeTab === 'fees' ? 'bg-slate-50' : 'hover:bg-slate-50/70'}`}
            >
              <div className="text-[11px] text-slate-500">کارمزدهای بانکی</div>
              <div className="text-sm sm:text-base font-bold text-slate-800 mt-0.5 tabular-nums truncate">
                {formatRial(stats.totalFees)} <span className="text-[11px] font-normal text-slate-500">ریال</span>
              </div>
            </button>
          </div>
        </section>

        {/* NOTICE BANNER */}
        <FormAlertDialog message={feeAlert} onClose={() => setFeeAlert('')} />
        {bannerNotice && (
          <div
            className={`px-4 py-3 rounded-2xl flex items-center justify-between gap-3 text-xs sm:text-sm font-medium border ${
              bannerNotice.type === 'success'
                ? 'bg-teal-50 text-teal-900 border-teal-200'
                : bannerNotice.type === 'error'
                ? 'bg-rose-50 text-rose-900 border-rose-200'
                : 'bg-sky-50 text-sky-900 border-sky-200'
            }`}
          >
            <div className="flex items-start gap-2 min-w-0">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="break-words min-w-0">{bannerNotice.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setBannerNotice(null)}
              className="p-1 rounded-lg hover:bg-black/5 shrink-0"
              aria-label="بستن اعلان"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* CLEAN SINGLE-LINE TAB BAR */}
        <nav className="flex items-center gap-1 overflow-x-auto border-b border-slate-200 -mx-1 px-1" aria-label="بخش‌های تطبیق بانک">
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`relative shrink-0 whitespace-nowrap px-3.5 py-2.5 text-xs sm:text-sm font-semibold border-b-2 transition-colors ${
                  active
                    ? 'text-slate-900 font-bold'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
                style={active ? { borderBottomColor: accentColor, color: accentColor } : undefined}
              >
                <span>{tab.label}</span>
                {tab.count !== undefined && (
                  <span className={`mr-1.5 text-[11px] tabular-nums ${active ? 'opacity-80' : tab.tone || 'text-slate-400'}`}>
                    {tab.count.toLocaleString('fa-IR')}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* COMPACT SEARCH & FILTER TOOLBAR (only on list/report tabs) */}
        {showFilterToolbar && (
          <div className="bg-white rounded-2xl p-3 border border-slate-200 space-y-2.5">
            <div className="flex items-center gap-2">
              <PersianSearchInput
                value={searchQuery}
                onChange={setSearchQuery}
                placeholder="جستجو با پیگیری، شماره کارت، نام یا مبلغ..."
                className="flex-1 min-w-0"
                buttonLabel="جستجو"
              />
              <button
                type="button"
                onClick={() => setShowFilters((v) => !v)}
                className={`md:hidden min-h-[40px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 ${
                  showFilters || selectedSchoolId !== 0 || streamFilter !== 'all' || dateFilter !== 'all'
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-slate-200'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>فیلتر</span>
              </button>
              <button
                type="button"
                onClick={exportStatementToExcel}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-3 rounded-xl bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold border border-slate-200 shrink-0 whitespace-nowrap"
                title="خروجی اکسل مغایرت"
              >
                <Download className="w-3.5 h-3.5 text-teal-700" />
                <span className="hidden sm:inline">اکسل مغایرت</span>
              </button>
            </div>

            <div className={`${showFilters ? 'grid' : 'hidden'} md:flex grid-cols-1 sm:grid-cols-3 md:flex-wrap items-center gap-2`}>
              {isSenior && (
                <SchoolSelect
                  schools={schools}
                  value={selectedSchoolId}
                  onChange={(value) => setSelectedSchoolId(Number(value))}
                  className="text-xs min-h-[38px] py-1.5 px-3 rounded-xl bg-slate-50 border border-slate-200 focus:outline-none focus:border-slate-400 font-medium"
                  includeAll
                  allValue={0}
                  allLabel="همه مدارس"
                />
              )}

              <select
                value={streamFilter}
                onChange={(e) => setStreamFilter(e.target.value as any)}
                className="text-xs min-h-[38px] py-1.5 px-3 rounded-xl bg-slate-50 border border-slate-200 focus:outline-none focus:border-slate-400 font-medium"
              >
                <option value="all">همه جریان‌ها</option>
                <option value="pos">پایانه‌های پوز</option>
                <option value="petty">کارت‌های تن‌خواه</option>
                <option value="fees">کارمزدهای بانکی</option>
                <option value="other">سایر انتقال‌ها</option>
              </select>

              <select
                value={dateFilter}
                onChange={(e) => setDateFilter(e.target.value as any)}
                className="text-xs min-h-[38px] py-1.5 px-3 rounded-xl bg-slate-50 border border-slate-200 focus:outline-none focus:border-slate-400 font-medium"
              >
                <option value="all">کل دوره</option>
                <option value="today">امروز</option>
                <option value="yesterday">دیروز</option>
                <option value="week">۷ روز اخیر</option>
                <option value="month">ماه جاری</option>
              </select>
            </div>
          </div>
        )}

        {/* TAB 1: TODO PANEL */}
        {activeTab === 'todo' && (
          <BankTodoPanel
            report={accountReport}
            shaparak={{
              settledCount: shaparak.settledAggregateIds.size,
              settledTotal: bankTransactions
                .filter((r) => shaparak.settledAggregateIds.has(r.id))
                .reduce((n, r) => n + Number(r.amount || 0), 0),
              missing: bankTransactions.filter((r) => shaparak.missingAggregateIds.has(r.id)),
              unmatchedDetails: shaparak.unmatchedDetails.filter(
                (g) => g.day <= bankTransactions.reduce((m, r) => (shaparak.settledAggregateIds.has(r.id) || shaparak.missingAggregateIds.has(r.id)) && r.date > m ? r.date : m, ''),
              ),
            }}
            schools={schools}
            busy={todoBusy}
            isSenior={isSenior}
            accentColor={accentColor}
            onResolve={openResolveModal}
            onNotify={notifyManagers}
            onRegisterTerminal={registerTerminalForSchool}
            onCleanTags={cleanWrongTags}
          />
        )}

        {activeTab === 'unmatched' && (
          <section className="space-y-3">
            <div className="bg-white border border-slate-200 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs sm:text-sm font-bold text-slate-900 tabular-nums">
                صف انتظار تطبیق · {unmatchedRows.length.toLocaleString('fa-IR')} ردیف
              </div>
              {isSenior && unmatchedRows.length > 0 && (
                <button
                  type="button"
                  onClick={handleSmartReconcile}
                  className="min-h-[36px] px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold text-xs transition-colors"
                >
                  تطبیق خودکار مجدد
                </button>
              )}
            </div>

            {unmatchedRows.length === 0 ? (
              <div className="bg-white rounded-2xl p-10 text-center border border-slate-200 space-y-2">
                <CheckCheck className="w-8 h-8 text-teal-600 mx-auto" />
                <h3 className="text-sm font-bold text-slate-900">هیچ تراکنش بلاتکلیفی وجود ندارد</h3>
                <p className="text-xs text-slate-500">همه ردیف‌های این حساب در دفاتر ثبت و تطبیق شده‌اند.</p>
              </div>
            ) : (
              <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden divide-y divide-slate-100">
                {unmatchedRows.slice(0, visibleCount).map((row) => {
                  const streamLabel = isShaparakAggregateRow(row)
                    ? 'تجمیعی شاپرک'
                    : row.shaparak === 'detail_covered'
                    ? 'جزو تجمیعی'
                    : row.stream === 'pos'
                    ? 'پایانه پوز'
                    : row.stream === 'petty'
                    ? 'کارت تن‌خواه'
                    : row.stream === 'fees'
                    ? 'کارمزد بانکی'
                    : 'انتقال بانکی';
                  const reason = isShaparakAggregateRow(row) ? null : unmatchedExplainer.forBankRow(row);
                  const isOut = row.direction === 'withdrawal';
                  return (
                    <div
                      key={row.id}
                      className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/60 transition-colors min-w-0"
                    >
                      <div className="space-y-1 flex-1 min-w-0">
                        <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 tabular-nums">
                          <span className="font-semibold text-slate-700">{streamLabel}</span>
                          {row.matchedSchoolName && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-slate-700">{row.matchedSchoolName}</span>
                            </>
                          )}
                          {row.matchedManagerName && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{row.matchedManagerName}</span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span>{jalaliFromGregorian(row.date)}</span>
                          {row.transaction_time && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{row.transaction_time}</span>
                            </>
                          )}
                        </div>

                        <div className="text-xs sm:text-sm text-slate-900 font-semibold break-words leading-5">
                          {row.description || 'تراکنش بانکی'}
                        </div>

                        <div className="text-[11px] text-slate-400 tabular-nums flex flex-wrap gap-x-2.5 gap-y-0.5">
                          {row.tracking_code && <span>پیگیری: {row.tracking_code}</span>}
                          {row.reference_number && <span>ارجاع: {row.reference_number}</span>}
                          {row.pos_reference_code && <span>حواله: {row.pos_reference_code}</span>}
                          {row.terminal_number && <span>پایانه: {row.terminal_number}</span>}
                          {row.card_number && <span>کارت: {row.card_number}</span>}
                        </div>

                        {reason && (
                          <div className="text-[11px] text-amber-800 pt-0.5 leading-5 break-words">
                            <span className="font-semibold">علت: {reason.text}</span>
                            {reason.hint ? <span className="text-amber-700/90"> · {reason.hint}</span> : null}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center justify-between sm:justify-end gap-3 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-100 shrink-0">
                        <div className="text-right">
                          <div className={`text-sm sm:text-base font-bold tabular-nums whitespace-nowrap ${isOut ? 'text-rose-700' : 'text-teal-700'}`}>
                            {isOut ? '-' : '+'}
                            {formatRial(row.amount)} <span className="text-[11px] font-normal text-slate-500">ریال</span>
                          </div>
                          <div className="text-[11px] text-slate-400">{isOut ? 'برداشت' : 'واریز'}</div>
                        </div>

                        {isShaparakAggregateRow(row) ? (
                          <span className="text-[11px] font-medium text-amber-800 whitespace-nowrap">
                            ریز پوز وارد نشده
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => openResolveModal(row)}
                            className="min-h-[38px] px-3.5 rounded-xl text-white font-bold text-xs hover:opacity-90 active:scale-95 transition-all whitespace-nowrap"
                            style={{ backgroundColor: accentColor }}
                          >
                            تعیین تکلیف
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}

                {unmatchedRows.length > visibleCount && (
                  <button
                    type="button"
                    onClick={() => setVisibleCount((p) => p + 50)}
                    className="w-full py-3 bg-slate-50 text-slate-600 font-semibold text-xs hover:bg-slate-100"
                  >
                    نمایش ۵۰ مورد بیشتر
                  </button>
                )}
              </div>
            )}
          </section>
        )}

        {/* ========================================================================= */}
        {/* TAB 2: DAILY FEED (روز به روز)                                            */}
        {/* ========================================================================= */}
        {activeTab === 'daily' && (
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 bg-white px-4 py-3 rounded-2xl border border-slate-200">
              <div className="text-xs sm:text-sm text-slate-700 font-bold tabular-nums">
                گردش روزانه · {dailyGroups.length.toLocaleString('fa-IR')} روز
              </div>
              <div className="flex items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={expandAllDays}
                  className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold"
                >
                  باز کردن همه
                </button>
                <button
                  type="button"
                  onClick={collapseAllDays}
                  className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-50 text-slate-600 font-semibold"
                >
                  بستن همه
                </button>
              </div>
            </div>

            {dailyGroups.length === 0 ? (
              <div className="bg-white rounded-2xl p-10 text-center border border-slate-200 text-slate-500 text-xs">
                هیچ صورتحسابی در این بازه تاریخی یافت نشد.
              </div>
            ) : (
              <div className="space-y-2.5">
                {dailyGroups.map((group) => {
                  const isExpanded = expandedDates[group.jalaliDate] !== false;
                  return (
                    <div
                      key={group.jalaliDate}
                      className="bg-white rounded-2xl border border-slate-200 overflow-hidden"
                    >
                      <button
                        type="button"
                        onClick={() => toggleDateAccordion(group.jalaliDate)}
                        className="w-full px-4 py-3.5 hover:bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-right transition-colors"
                      >
                        <div className="flex items-center gap-2 text-sm min-w-0">
                          <span className="font-bold text-slate-900 tabular-nums">{group.jalaliDate}</span>
                          <span aria-hidden="true" className="text-slate-300">·</span>
                          <span className="text-xs text-slate-500 tabular-nums">{group.rows.length.toLocaleString('fa-IR')} ردیف</span>
                          <span aria-hidden="true" className="text-slate-300">·</span>
                          <span className={`text-xs font-semibold tabular-nums ${group.unmatchedCount > 0 ? 'text-amber-700' : 'text-teal-700'}`}>
                            {group.unmatchedCount > 0 ? `${group.unmatchedCount.toLocaleString('fa-IR')} باز` : 'تطبیق کامل'}
                          </span>
                        </div>

                        <div className="flex items-center justify-between sm:justify-end gap-3 text-xs tabular-nums shrink-0">
                          <span className="text-teal-700 font-semibold">+{formatRial(group.totalDeposit)}</span>
                          <span className="text-rose-700 font-semibold">-{formatRial(group.totalWithdrawal)}</span>
                          {isExpanded ? <ChevronUp className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-slate-400" />}
                        </div>
                      </button>

                      {isExpanded && (
                        <div className="border-t border-slate-100 divide-y divide-slate-100">
                          {group.rows.map((row) => {
                            const isOut = row.direction === 'withdrawal';
                            return (
                              <div
                                key={row.id}
                                className={`px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs ${
                                  row.reconciled ? 'bg-white' : 'bg-amber-50/35'
                                }`}
                              >
                                <div className="space-y-0.5 flex-1 min-w-0">
                                  <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-slate-500">
                                    <span className={`font-semibold ${row.reconciled ? 'text-teal-700' : 'text-amber-700'}`}>
                                      {row.reconciled ? 'تطبیق‌شده' : 'باز'}
                                    </span>
                                    {row.matchedSchoolName && (
                                      <>
                                        <span aria-hidden="true">·</span>
                                        <span>{row.matchedSchoolName}</span>
                                      </>
                                    )}
                                    {row.stream === 'pos' && row.terminal_number && (
                                      <>
                                        <span aria-hidden="true">·</span>
                                        <span className="tabular-nums">پوز {row.terminal_number}</span>
                                      </>
                                    )}
                                    {row.stream === 'petty' && (
                                      <>
                                        <span aria-hidden="true">·</span>
                                        <span>تن‌خواه {row.matchedManagerName || row.card_number}</span>
                                      </>
                                    )}
                                    {row.stream === 'fees' && (
                                      <>
                                        <span aria-hidden="true">·</span>
                                        <span>کارمزد</span>
                                      </>
                                    )}
                                  </div>

                                  <div className="font-semibold text-slate-900 break-words">
                                    {row.description || 'گردش حساب'}
                                  </div>

                                  <div className="text-slate-400 text-[11px] tabular-nums flex flex-wrap gap-x-2 gap-y-0.5">
                                    {row.transaction_time && <span>{row.transaction_time}</span>}
                                    {row.tracking_code && <span>پیگیری: {row.tracking_code}</span>}
                                    {row.reference_number && <span>ارجاع: {row.reference_number}</span>}
                                    {row.pos_reference_code && <span>حواله: {row.pos_reference_code}</span>}
                                    {row.resolvedPurpose && (
                                      <span className="text-slate-700 font-medium">بابت: {row.resolvedPurpose}</span>
                                    )}
                                  </div>
                                </div>

                                <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                                  <div className={`font-bold text-sm tabular-nums whitespace-nowrap ${isOut ? 'text-rose-700' : 'text-teal-700'}`}>
                                    {isOut ? '-' : '+'}
                                    {formatRial(row.amount)} <span className="text-[11px] font-normal text-slate-500">ریال</span>
                                  </div>

                                  {isShaparakAggregateRow(row) ? (
                                    row.shaparak === 'aggregate_settled' ? (
                                      <span className="text-[11px] font-medium text-teal-700 whitespace-nowrap">
                                        تسویه ({(shaparak.matches.get(row.id)?.detailIds.length || 0).toLocaleString('fa-IR')})
                                      </span>
                                    ) : (
                                      <span className="text-[11px] font-medium text-amber-800 whitespace-nowrap">بدون ریز</span>
                                    )
                                  ) : !row.reconciled ? (
                                    <button
                                      type="button"
                                      onClick={() => openResolveModal(row)}
                                      className="min-h-[34px] px-3 rounded-lg text-white font-bold text-[11px] hover:opacity-90 active:scale-95"
                                      style={{ backgroundColor: accentColor }}
                                    >
                                      تعیین تکلیف
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => handleUnlink(row)}
                                      className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                                      title="لغو تطبیق"
                                    >
                                      <Unlink className="w-4 h-4" />
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* ========================================================================= */}
        {/* TAB 3: BANK FEES (کارمزدهای بانکی خودکار)                                 */}
        {/* ========================================================================= */}
        {activeTab === 'fees' && (
          <section className="space-y-3">
            <div className="bg-white rounded-2xl p-4 border border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-sm sm:text-base font-bold text-slate-900">
                  کارمزدهای بانکی ({feeRows.length.toLocaleString('fa-IR')})
                </h3>
                <p className="text-xs text-slate-500 mt-0.5 leading-5">
                  کارمزدهای تا سقف {formatRial(MAX_BANK_FEE_AMOUNT)} ریال خودکار در سرفصل «کارمزد بانک» ثبت می‌شوند.
                </p>
              </div>

              {isSenior && (
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {inferredAccountSchoolId === 0 && activeSchools.length > 1 && (
                    <SchoolSelect
                      schools={activeSchools}
                      value={feeTargetSchoolId}
                      onChange={(value) => setFeeTargetSchoolId(Number(value))}
                      className="text-xs min-h-[38px] px-3 rounded-xl bg-slate-50 text-slate-800 font-semibold border border-slate-200"
                    />
                  )}
                  <button
                    type="button"
                    onClick={() => autoRegisterAllBankFees()}
                    className="min-h-[38px] shrink-0 px-4 rounded-xl text-white font-bold text-xs hover:opacity-90 active:scale-95 transition-all"
                    style={{ backgroundColor: accentColor }}
                  >
                    ثبت خودکار همه کارمزدها
                  </button>
                </div>
              )}
            </div>

            {feeRows.length === 0 ? (
              <div className="bg-white rounded-2xl p-10 text-center border border-slate-200 text-slate-500 text-xs">
                هیچ ردیف کارمزد بانکی شناسایی نشد.
              </div>
            ) : (
              <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden divide-y divide-slate-100">
                {feeRows.map((row) => (
                  <div key={row.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-slate-500 tabular-nums">
                        <span className={`font-semibold ${row.reconciled ? 'text-teal-700' : 'text-rose-700'}`}>
                          {row.reconciled ? 'ثبت‌شده در هزینه' : 'ثبت‌نشده'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{jalaliFromGregorian(row.date)}</span>
                        {row.tracking_code && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>پیگیری {row.tracking_code}</span>
                          </>
                        )}
                      </div>
                      <div className="font-semibold text-slate-900 break-words">{row.description}</div>
                      {row.resolvedPurpose && <div className="text-slate-600">{row.resolvedPurpose}</div>}
                    </div>

                    <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                      <div className="font-bold text-sm text-rose-700 tabular-nums whitespace-nowrap">
                        {formatRial(row.fee_amount || row.amount)} <span className="text-[11px] font-normal text-slate-500">ریال</span>
                      </div>

                      {!row.reconciled ? (
                        <button
                          type="button"
                          onClick={() => openResolveModal(row)}
                          className="min-h-[34px] px-3 rounded-lg text-white font-bold text-[11px]"
                          style={{ backgroundColor: accentColor }}
                        >
                          ثبت سند
                        </button>
                      ) : (
                        <span className="text-teal-700 font-semibold text-[11px] whitespace-nowrap">تطبیق‌شده</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {/* ========================================================================= */}
        {/* TAB 4: MATCHED & RECONCILED (تطبیق‌یافته و متناظر)                        */}
        {/* ========================================================================= */}
        {activeTab === 'matched' && (
          <section className="space-y-3">
            <div className="text-xs font-semibold text-slate-500 px-1 tabular-nums">
              {matchedRows.length.toLocaleString('fa-IR')} تراکنش متناظر با اسناد دفتری
            </div>

            {matchedRows.length === 0 ? (
              <div className="bg-white rounded-2xl p-10 text-center border border-slate-200 text-slate-500 text-xs">
                هنوز تراکنشی با دفاتر تطبیق نیافته است.
              </div>
            ) : (
              <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden divide-y divide-slate-100">
                {matchedRows.slice(0, visibleCount).map((row) => {
                  const isOut = row.direction === 'withdrawal';
                  return (
                    <div key={row.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs hover:bg-slate-50/50">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-slate-500 tabular-nums">
                          <span className="font-semibold text-teal-700">تطبیق‌یافته</span>
                          {row.matchedSchoolName && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-slate-700">{row.matchedSchoolName}</span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span>{jalaliFromGregorian(row.date)}</span>
                        </div>
                        <div className="font-semibold text-slate-900 break-words">{row.description || 'تراکنش بانکی'}</div>
                        {row.resolvedPurpose && (
                          <div className="text-slate-700 font-medium break-words">
                            بابت: {row.resolvedPurpose}
                            {row.matchedTx?.student_grade ? ` (${row.matchedTx.student_grade})` : ''}
                          </div>
                        )}
                        <div className="text-slate-400 text-[11px] tabular-nums flex flex-wrap gap-x-2.5 gap-y-0.5">
                          {row.tracking_code && <span>پیگیری: {row.tracking_code}</span>}
                          {row.reference_number && <span>ارجاع: {row.reference_number}</span>}
                          {row.pos_reference_code && <span>حواله: {row.pos_reference_code}</span>}
                          {row.matchedTx && (
                            <button
                              type="button"
                              onClick={() => openRelatedBookTransaction(row.matchedTx!.id)}
                              className="text-slate-700 hover:text-slate-950 underline decoration-dotted font-semibold"
                            >
                              مشاهده سند ({row.matchedTx.kind})
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                        <div className={`font-bold text-sm tabular-nums whitespace-nowrap ${isOut ? 'text-rose-700' : 'text-teal-700'}`}>
                          {isOut ? '-' : '+'}
                          {formatRial(row.amount)} <span className="text-[11px] font-normal text-slate-500">ریال</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleUnlink(row)}
                          className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                          title="لغو تطبیق با دفاتر"
                        >
                          <Unlink className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}

                {matchedRows.length > visibleCount && (
                  <button
                    type="button"
                    onClick={() => setVisibleCount((p) => p + 50)}
                    className="w-full py-3 bg-slate-50 hover:bg-slate-100 text-slate-600 font-semibold text-xs"
                  >
                    نمایش ۵۰ مورد بیشتر
                  </button>
                )}
              </div>
            )}
          </section>
        )}

        {/* ========================================================================= */}
        {/* TAB 5: STATEMENT & 4-PART BALANCE (صورت مغایرت و تراز)                    */}
        {/* ========================================================================= */}
        {activeTab === 'statement' && (
          <section className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100">
              <div>
                <h3 className="text-base font-bold text-slate-900">صورت مغایرت ۴بخشی بانکی</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  تطبیق گردش دفاتر مالی با صورتحساب بانک
                </p>
              </div>
              <button
                type="button"
                onClick={exportStatementToExcel}
                className="min-h-[38px] inline-flex items-center justify-center gap-1.5 px-4 rounded-xl text-white font-bold text-xs hover:opacity-90"
                style={{ backgroundColor: accentColor }}
              >
                <Download className="w-4 h-4" />
                <span>دانلود اکسل</span>
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x md:divide-x-reverse divide-slate-100">
              <div className="p-5 space-y-3">
                <div className="font-bold text-slate-900 text-sm">۱. تعدیل مانده دفاتر حسابداری</div>
                <div className="space-y-2 text-xs tabular-nums">
                  <div className="flex justify-between gap-2 text-slate-700">
                    <span>مانده دوره طبق دفاتر</span>
                    <span className="font-bold">{formatRial(stats.totalIn - stats.totalOut)} ریال</span>
                  </div>
                  <div className="flex justify-between gap-2 text-teal-700">
                    <span>(+) واریزی‌های ثبت‌نشده</span>
                    <span className="font-semibold">
                      +{formatRial(unmatchedRows.filter((r) => r.direction === 'deposit' || r.direction === 'pos_sale').reduce((s, r) => s + Number(r.amount || 0), 0))} ریال
                    </span>
                  </div>
                  <div className="flex justify-between gap-2 text-rose-700">
                    <span>(-) برداشت‌های ثبت‌نشده</span>
                    <span className="font-semibold">
                      -{formatRial(unmatchedRows.filter((r) => r.direction === 'withdrawal').reduce((s, r) => s + Number(r.amount || 0), 0))} ریال
                    </span>
                  </div>
                  <div className="pt-2.5 border-t border-slate-200 flex justify-between gap-2 font-bold text-sm text-slate-900">
                    <span>مانده تعدیل‌شده دفاتر</span>
                    <span>{formatRial(stats.totalIn - stats.totalOut)} ریال</span>
                  </div>
                </div>
              </div>

              <div className="p-5 space-y-3">
                <div className="font-bold text-slate-900 text-sm">۲. تعدیل مانده صورتحساب بانک</div>
                <div className="space-y-2 text-xs tabular-nums">
                  <div className="flex justify-between gap-2 text-slate-700">
                    <span>مانده طبق صورتحساب بانک</span>
                    <span className="font-bold">{formatRial(stats.totalIn - stats.totalOut)} ریال</span>
                  </div>
                  <div className="flex justify-between gap-2 text-teal-700">
                    <span>(+) سپرده‌های در راه</span>
                    <span className="font-semibold">۰ ریال</span>
                  </div>
                  <div className="flex justify-between gap-2 text-rose-700">
                    <span>(-) چک‌ها و پرداخت‌های معوق</span>
                    <span className="font-semibold">۰ ریال</span>
                  </div>
                  <div className="pt-2.5 border-t border-slate-200 flex justify-between gap-2 font-bold text-sm text-slate-900">
                    <span>مانده تعدیل‌شده بانک</span>
                    <span>{formatRial(stats.totalIn - stats.totalOut)} ریال</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs font-semibold">
              <span className="text-slate-600">وضعیت نهایی دوره</span>
              {unmatchedRows.length === 0 ? (
                <span className="text-teal-700 inline-flex items-center gap-1.5 font-bold">
                  <ShieldCheck className="w-4 h-4" />
                  تراز کامل بدون مغایرت
                </span>
              ) : (
                <span className="text-amber-700 inline-flex items-center gap-1.5 font-bold tabular-nums">
                  <AlertCircle className="w-4 h-4" />
                  {unmatchedRows.length.toLocaleString('fa-IR')} ردیف باز باقی مانده است
                </span>
              )}
            </div>
          </section>
        )}

        {/* ========================================================================= */}
        {/* TAB 6: TERMINALS & PETTY CARDS ROSTER (پایانه‌ها و کارت‌های تن‌خواه)        */}
        {/* ========================================================================= */}
        {activeTab === 'terminals_cards' && isSenior && (
          <section className="space-y-6">
            {/* Which bank account receives each school's POS money */}
            <div className="bg-white rounded-3xl p-6 border border-gray-100 shadow-sm space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-100 pb-3">
                <div className="flex items-center gap-2">
                  <Landmark className="w-5 h-5 text-purple-700" />
                  <h3 className="font-black text-gray-900 text-base">حساب بانکی پوز هر مدرسه</h3>
                </div>
                <div className="flex items-center gap-2 text-xs">
                  <span className="text-gray-500">همه‌ی مدارس →</span>
                  <select
                    value=""
                    onChange={(e) => {
                      const id = Number(e.target.value);
                      if (!id) return;
                      saveTerminalsAndCards(posTerminals, pettyCashCards, schools.filter((sc) => sc.active !== false).map((sc) => ({ schoolId: sc.id, bankAccountId: id })));
                    }}
                    className="py-2 px-2 rounded-lg border border-gray-200 bg-gray-50"
                  >
                    <option value="">انتخاب حساب…</option>
                    {bankAccounts.filter((a) => a.is_active !== false).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </select>
                </div>
              </div>
              <p className="text-xs text-gray-500 leading-relaxed">
                اگر پوز مدرسه‌ای به حساب دیگری وصل است، اکسل پوزش را فقط در همان حساب وارد کنید. ردیف پوزی که در حساب غلط وارد شود به مدیر اطلاع داده نمی‌شود و در «اقدام لازم» هشدار می‌گیرد. مدرسه‌ای که حسابش انتخاب نشده باشد در همه‌ی حساب‌ها پذیرفته می‌شود.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {schools.filter((sc) => sc.active !== false).map((sc) => {
                  const current = posAccounts.find((x) => x.schoolId === sc.id)?.bankAccountId || 0;
                  return (
                    <label key={sc.id} className="flex items-center justify-between gap-2 p-2.5 rounded-xl border border-gray-100 bg-gray-50/60">
                      <span className="text-xs font-bold text-gray-800 truncate">{sc.name}</span>
                      <select
                        value={current}
                        onChange={(e) => {
                          const id = Number(e.target.value);
                          const next = posAccounts.filter((x) => x.schoolId !== sc.id);
                          if (id) next.push({ schoolId: sc.id, bankAccountId: id });
                          saveTerminalsAndCards(posTerminals, pettyCashCards, next);
                        }}
                        className="text-xs py-1.5 px-2 rounded-lg border border-gray-200 bg-white max-w-[170px]"
                      >
                        <option value={0}>مشخص نشده</option>
                        {bankAccounts.filter((a) => a.is_active !== false).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                      </select>
                    </label>
                  );
                })}
              </div>
            </div>

            {/* POS Terminals Grid */}
            <div className="bg-white rounded-3xl p-6 border border-gray-100 shadow-sm space-y-4">
              <div className="flex items-center justify-between border-b border-gray-100 pb-3">
                <div className="flex items-center gap-2">
                  <Tag className="w-5 h-5 text-purple-700" />
                  <h3 className="font-black text-gray-900 text-base">پایانه‌های کارتخوان پوز مدارس ({effectivePosTerminals.length})</h3>
                </div>
                <button type="button" onClick={() => { const v = window.prompt('شماره پایانه پوز جدید:'); if (v === null) return; const terminal = normalizeTerminal(v); if (!terminal) { setBannerNotice({text:'شماره پایانه معتبر نیست.',type:'error'}); return; } if (effectivePosTerminals.some((x) => normalizeTerminal(x.terminal) === terminal)) { setBannerNotice({text:'این شماره پایانه قبلاً ثبت شده است.',type:'error'}); return; } saveTerminalsAndCards([...posTerminals, {terminal, schoolId:0, schoolName:''}], pettyCashCards); }} className="px-3 py-2 rounded-xl bg-purple-700 text-white text-xs font-bold">+ افزودن پایانه</button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {effectivePosTerminals.map((pos) => (
                  <div key={pos.terminal} className="p-3.5 rounded-2xl border border-gray-200 bg-gray-50/50 space-y-2">
                    <div className="flex items-center justify-between"><span className="font-mono font-black text-purple-900 text-sm">{pos.terminal}</span><span className="px-2 py-0.5 rounded-md bg-purple-100 text-purple-800 text-[10px] font-bold">پوز شاپرک</span></div>
                    <div className="font-bold text-xs text-gray-800">{pos.schoolName ? (pos.schoolIds.length > 1 ? `مشترک: ${pos.schoolName}` : pos.schoolName) : 'بدون انتساب به مدرسه'}</div>
                    <div className="flex gap-2">
                      <button type="button" onClick={() => { const v = window.prompt('شماره پایانه:', pos.terminal); if (v === null) return; const terminal = normalizeTerminal(v); if (!terminal) { setBannerNotice({text:'شماره پایانه معتبر نیست.',type:'error'}); return; } if (effectivePosTerminals.some((x) => normalizeTerminal(x.terminal) === terminal && normalizeTerminal(x.terminal) !== normalizeTerminal(pos.terminal))) { setBannerNotice({text:'شماره پایانه تکراری است.',type:'error'}); return; } saveTerminalsAndCards(posTerminals.map((x) => normalizeTerminal(x.terminal) === normalizeTerminal(pos.terminal) ? {...x, terminal} : x), pettyCashCards); }} className="flex-1 px-3 py-2 rounded-lg bg-purple-100 text-purple-800 text-xs font-bold">ویرایش شماره</button>
                      <button type="button" onClick={() => { if (window.confirm('پایانه ' + pos.terminal + ' حذف شود؟')) saveTerminalsAndCards(posTerminals.filter((x) => normalizeTerminal(x.terminal) !== normalizeTerminal(pos.terminal)), pettyCashCards); }} className="px-3 py-2 rounded-lg bg-rose-100 text-rose-700 text-xs font-bold">حذف</button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Saderat Petty Cash Cards Grid */}
            <div className="bg-white rounded-3xl p-6 border border-gray-100 shadow-sm space-y-4">
              <div className="flex items-center justify-between border-b border-gray-100 pb-3">
                <div className="flex items-center gap-2">
                  <CreditCard className="w-5 h-5 text-blue-700" />
                  <h3 className="font-black text-gray-900 text-base">کارت‌های تن‌خواه مدیران ({pettyCashCards.length} کارت)</h3>
                </div>
                <button type="button" onClick={() => { const v = window.prompt('شماره کارت تن‌خواه جدید (۱۶ رقم):'); if (v === null) return; const card = normalizeCard(v); if (card.length !== 16) { setBannerNotice({text:'شماره کارت باید ۱۶ رقم باشد.',type:'error'}); return; } if (pettyCashCards.some((x) => normalizeCard(x.card) === card)) { setBannerNotice({text:'این شماره کارت قبلاً ثبت شده است.',type:'error'}); return; } const managerName = window.prompt('نام مدیر / دارنده کارت:'); if (managerName === null || !managerName.trim()) return; const accountSuffix = window.prompt('سه رقم انتهایی حساب (۰۰۱ یا ۰۰۲):','002'); if (accountSuffix === null) return; saveTerminalsAndCards(posTerminals, [...pettyCashCards, {card, managerName:managerName.trim(), schoolId:0, accountSuffix:accountSuffix.trim(), bankAccountId:0, active:true}]); }} className="px-3 py-2 rounded-xl bg-blue-700 text-white text-xs font-bold">+ افزودن کارت</button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {groupedPettyCashCards.map((group) => (
                  <div key={group.managerName} className="p-4 rounded-2xl border border-blue-200 bg-blue-50/40 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="font-black text-sm text-gray-900">{group.managerName}</div>
                      <span className="shrink-0 px-2 py-0.5 rounded-md bg-blue-100 text-blue-800 text-[10px] font-bold">{group.cards.length} کارت</span>
                    </div>
                    <button type="button" onClick={() => {
                      const newName = window.prompt('نام یکپارچه مدیر / دارنده این کارت‌ها:', group.managerName);
                      if (newName === null || !newName.trim()) return;
                      saveTerminalsAndCards(posTerminals, pettyCashCards.map((item) => group.cards.some((c) => c.card === item.card) ? { ...item, managerName: newName.trim() } : item));
                    }} className="w-full px-3 py-2 rounded-lg bg-white border border-blue-200 text-blue-800 text-xs font-bold">یکپارچه‌سازی / ویرایش نام مدیر</button>
                    <button type="button" onClick={() => {
                      const v = window.prompt('شماره کارت جدید برای «' + group.managerName + '» (۱۶ رقم):');
                      if (v === null) return;
                      const card = normalizeCard(v);
                      if (card.length !== 16) { setBannerNotice({text:'شماره کارت باید ۱۶ رقم باشد.',type:'error'}); return; }
                      if (pettyCashCards.some((x) => normalizeCard(x.card) === card)) { setBannerNotice({text:'این شماره کارت قبلاً ثبت شده است.',type:'error'}); return; }
                      const first = group.cards[0];
                      const accountSuffix = window.prompt('سه رقم انتهایی حساب متصل به این کارت (۰۰۱ یا ۰۰۲):', String(first?.accountSuffix || '002'));
                      if (accountSuffix === null) return;
                      if (!['001', '002', '۰۰۱', '۰۰۲'].includes(accountSuffix.trim())) { setBannerNotice({text:'حساب باید ۰۰۱ یا ۰۰۲ باشد.',type:'error'}); return; }
                      const normalizedSuffix = accountSuffix.trim().replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
                      saveTerminalsAndCards(posTerminals, [...pettyCashCards, { card, managerName: group.managerName, schoolId: first?.schoolId || 0, accountSuffix: normalizedSuffix, bankAccountId: Number(first?.bankAccountId || 0), active: true }]);
                    }} className="w-full px-3 py-2 rounded-lg bg-blue-700 text-white text-xs font-bold">+ افزودن کارت برای این مدیر</button>
                    <div className="space-y-2">
                      {group.cards.map((card) => (
                        <div key={card.card} className="rounded-xl border border-gray-200 bg-white p-3 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono font-black text-blue-900 text-xs tracking-wider" dir="ltr">{card.card.replace(/(\d{4})/g, '$1-').slice(0, 19)}</span>
                            <span className="shrink-0 px-2 py-0.5 rounded-md bg-blue-100 text-blue-800 text-[10px] font-bold">حساب {card.accountSuffix}</span>
                          </div>
                          <label className="block space-y-1 text-[11px] font-bold text-gray-600">
                            <span>حساب بانکی متصل به این کارت</span>
                            <select value={Number(card.bankAccountId || 0)} onChange={(e) => {
                              const accountId = Number(e.target.value) || 0;
                              const account = bankAccounts.find((item) => Number(item.id) === accountId);
                              saveTerminalsAndCards(posTerminals, pettyCashCards.map((item) => item.card === card.card ? { ...item, bankAccountId: accountId, accountSuffix: account ? String(account.account_number || '').replace(/\D/g, '').slice(-3) : item.accountSuffix } : item));
                            }} className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs">
                              <option value={0}>بدون اتصال به حساب</option>
                              {bankAccounts.map((account) => <option key={account.id} value={account.id}>{account.name} — {account.bank_name} ({String(account.account_number || '').slice(-4)})</option>)}
                            </select>
                          </label>
                          <div className="flex gap-2">
                            <button type="button" onClick={() => {
                              const v = window.prompt('شماره کارت ۱۶ رقمی:', card.card);
                              if (v === null) return;
                              const number = normalizeCard(v);
                              if (number.length !== 16) { setBannerNotice({text:'شماره کارت باید ۱۶ رقم باشد.',type:'error'}); return; }
                              if (pettyCashCards.some((x) => normalizeCard(x.card) === number && x.card !== card.card)) { setBannerNotice({text:'شماره کارت تکراری است.',type:'error'}); return; }
                              saveTerminalsAndCards(posTerminals, pettyCashCards.map((x) => x.card === card.card ? {...x, card:number} : x));
                            }} className="flex-1 px-3 py-2 rounded-lg bg-blue-100 text-blue-800 text-xs font-bold">ویرایش شماره</button>
                            <button type="button" onClick={() => {
                              if (window.confirm('کارت ' + card.card + ' حذف شود؟')) saveTerminalsAndCards(posTerminals, pettyCashCards.filter((x) => x.card !== card.card));
                            }} className="px-3 py-2 rounded-lg bg-rose-100 text-rose-700 text-xs font-bold">حذف کارت</button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </section>
        )}

      </main>

      {/* ========================================================================= */}
      {/* UNIFIED RESOLUTION MODAL (تعیین تکلیف و ثبت در دفاتر)                     */}
      {/* ========================================================================= */}
      {resolveRow && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white rounded-t-3xl sm:rounded-3xl w-full max-w-xl max-h-[90dvh] border border-slate-200 shadow-2xl overflow-hidden flex flex-col">
            {/* Modal Header */}
            <div className="shrink-0 px-5 py-4 text-white flex items-center justify-between gap-3" style={{ backgroundColor: accentColor }}>
              <div className="min-w-0">
                <div className="text-[11px] opacity-85">تعیین تکلیف تراکنش بانکی</div>
                <div className="text-base sm:text-lg font-bold tabular-nums mt-0.5 truncate">
                  {resolveRow.direction === 'withdrawal' ? 'برداشت: ' : 'واریز: '}
                  {formatRial(resolveRow.amount)} ریال
                </div>
              </div>
              <button
                type="button"
                onClick={() => setResolveRow(null)}
                className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl bg-white/15 hover:bg-white/25 text-white shrink-0"
                aria-label="بستن"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="flex-1 overflow-y-auto p-5 space-y-4 min-w-0">
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 text-xs text-slate-700 space-y-1">
                <div className="flex flex-wrap gap-x-2 gap-y-0.5 tabular-nums">
                  <span>تاریخ: <strong className="text-slate-900">{jalaliFromGregorian(resolveRow.date)}</strong></span>
                  <span aria-hidden="true" className="text-slate-300">·</span>
                  <span>پیگیری: <strong className="text-slate-900">{resolveRow.tracking_code || '—'}</strong></span>
                  {resolveRow.reference_number && (
                    <>
                      <span aria-hidden="true" className="text-slate-300">·</span>
                      <span>ارجاع: <strong className="text-slate-900">{resolveRow.reference_number}</strong></span>
                    </>
                  )}
                </div>
                <div className="text-slate-600 break-words">{resolveRow.description || '—'}</div>
              </div>

              {/* Mode Switcher */}
              <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 text-xs font-semibold text-center">
                <button
                  type="button"
                  onClick={() => setResolveMode('tuition')}
                  className={`min-h-[38px] rounded-lg transition-all ${
                    resolveMode === 'tuition' ? 'bg-white text-slate-900 shadow-xs font-bold' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  دریافت شهریه
                </button>
                <button
                  type="button"
                  onClick={() => setResolveMode('expense')}
                  className={`min-h-[38px] rounded-lg transition-all ${
                    resolveMode === 'expense' ? 'bg-white text-slate-900 shadow-xs font-bold' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  هزینه / تن‌خواه
                </button>
                <button
                  type="button"
                  onClick={() => setResolveMode('link')}
                  className={`min-h-[38px] rounded-lg transition-all ${
                    resolveMode === 'link' ? 'bg-white text-slate-900 shadow-xs font-bold' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  پیوند با سند
                </button>
              </div>

              {isSenior && (
                <button
                  type="button"
                  onClick={() => {
                    const rowId = resolveRow.id;
                    setResolveRow(null);
                    setNavHint('transfers_loans', `bank_tx:${rowId}`);
                    setCurrentScreen('transfers_loans');
                  }}
                  className="w-full py-2.5 px-3 rounded-xl border border-indigo-200 bg-indigo-50/70 hover:bg-indigo-100 text-indigo-900 text-xs font-bold flex items-center justify-center gap-2 transition-colors"
                >
                  <ArrowRightLeft className="w-4 h-4 text-indigo-700" />
                  <span>ثبت به‌عنوان انتقال بین بانکی یا قرض (بدون تأثیر در هزینه/درآمد)</span>
                </button>
              )}

              {resolveModalError && (
                <div className="rounded-xl bg-rose-50 text-rose-800 text-xs font-bold border border-rose-200 overflow-hidden">
                  {resolveErrorTargetTxId ? (
                    <button type="button" onClick={() => openRelatedBookTransaction(resolveErrorTargetTxId)} className="w-full p-3 text-right hover:bg-rose-100 transition-colors underline decoration-dotted underline-offset-4">
                      {resolveModalError}
                      <span className="block mt-1 text-[10px] font-black">مشاهده تراکنش مرتبط ←</span>
                    </button>
                  ) : <div className="p-3">{resolveModalError}</div>}
                </div>
              )}

              {/* MODE 1: TUITION */}
              {resolveMode === 'tuition' && (
                <div className="space-y-3">
                  <div>
                    <label className="text-xs font-bold text-gray-700 block mb-1">مدرسه مربوطه</label>
                    <SchoolSelect schools={isSenior ? schools : schools.filter((s) => managerAllowedSchoolIds.has(Number(s.id)))} value={resolveSchoolId} onChange={(value) => {
                        setResolveSchoolId(Number(value));
                        setResolveSelectedStudent(null);
                      }} className="w-full text-xs p-2.5 rounded-xl border border-gray-200 bg-gray-50 focus:outline-none focus:ring-2 focus:ring-purple-400" />
                  </div>

                  <div>
                    <label className="text-xs font-bold text-gray-700 block mb-1">جستجوی نام یا کد ملی دانش‌آموز</label>
                    <input
                      type="text"
                      placeholder="نام دانش‌آموز را تایپ کنید..."
                      value={resolveStudentSearch}
                      onChange={(e) => setResolveStudentSearch(e.target.value)}
                      className="w-full text-xs p-2.5 rounded-xl border border-gray-200 focus:outline-none focus:ring-2 focus:ring-purple-400"
                    />
                  </div>

                  {/* Student list */}
                  <div className="max-h-40 overflow-y-auto space-y-1.5 border border-gray-100 rounded-2xl p-2 bg-gray-50/50">
                    {candidateStudents.map((st) => (
                      <div
                        key={st.id}
                        onClick={() => setResolveSelectedStudent(st)}
                        className={`p-2.5 rounded-xl cursor-pointer text-xs flex items-center justify-between transition-all ${
                          resolveSelectedStudent?.id === st.id
                            ? 'bg-purple-700 text-white font-bold'
                            : 'bg-white hover:bg-purple-50 text-gray-800'
                        }`}
                      >
                        <div>
                          <div>{st.name}</div>
                          <div className={`text-[10px] ${resolveSelectedStudent?.id === st.id ? 'text-purple-200' : 'text-gray-400'}`}>
                            پایه: {st.grade} · کدملی: {st.national_id}
                          </div>
                        </div>
                        {resolveSelectedStudent?.id === st.id && <Check className="w-4 h-4 text-amber-300" />}
                      </div>
                    ))}
                    {candidateStudents.length === 0 && (
                      <div className="text-center text-xs text-gray-400 py-3">دانش‌آموزی با این مشخصات یافت نشد.</div>
                    )}
                  </div>

                  <div>
                    <label className="text-xs font-bold text-gray-700 block mb-1">شرح یا توضیحات دریافت</label>
                    <input
                      type="text"
                      value={resolveComment}
                      onChange={(e) => setResolveComment(e.target.value)}
                      className="w-full text-xs p-2.5 rounded-xl border border-gray-200 focus:outline-none focus:ring-2 focus:ring-purple-400"
                    />
                  </div>
                </div>
              )}

              {/* MODE 2: EXPENSE */}
              {resolveMode === 'expense' && (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="text-xs font-bold text-gray-700 block mb-1">مدرسه</label>
                      <SchoolSelect schools={isSenior ? schools : schools.filter((s) => managerAllowedSchoolIds.has(Number(s.id)))} value={resolveSchoolId} onChange={(value) => setResolveSchoolId(Number(value))} className="w-full text-xs p-2.5 rounded-xl border border-gray-200 bg-gray-50" />
                    </div>

                    <div>
                      <label className="text-xs font-bold text-gray-700 block mb-1">سرفصل هزینه</label>
                      <select
                        value={resolveCategoryId}
                        onChange={(e) => setResolveCategoryId(e.target.value)}
                        className="w-full text-xs p-2.5 rounded-xl border border-gray-200 bg-gray-50"
                      >
                        <option value="">— انتخاب سرفصل هزینه —</option>
                        {categories.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="text-xs font-bold text-gray-700 block mb-1">محل پرداخت</label>
                    <select
                      value={resolvePaymentSource}
                      onChange={(e) => setResolvePaymentSource(e.target.value as any)}
                      className="w-full text-xs p-2.5 rounded-xl border border-gray-200 bg-gray-50"
                    >
                      <option value="bank">حساب جاری بانک (مستقیم)</option>
                      <option value="petty_cash">کارت تن‌خواه مدیر مدرسه</option>
                    </select>
                  </div>

                  <div>
                    <label className="text-xs font-bold text-gray-700 block mb-1">شرح هزینه / بابت</label>
                    <input
                      type="text"
                      value={resolveComment}
                      onChange={(e) => setResolveComment(e.target.value)}
                      className="w-full text-xs p-2.5 rounded-xl border border-gray-200 focus:outline-none focus:ring-2 focus:ring-purple-400"
                    />
                  </div>
                </div>
              )}

              {/* MODE 3: LINK EXISTING */}
              {resolveMode === 'link' && (
                <div className="space-y-3">
                  <div className="text-xs text-gray-600">
                    اسناد دفتری ثبت‌شده با مبلغ مشابه ({formatRial(resolveRow.amount)} ریال) که هنوز تطبیق نخورده‌اند:
                  </div>

                  <div className="max-h-52 overflow-y-auto space-y-1.5 border border-gray-100 rounded-2xl p-2 bg-gray-50/50">
                    {candidateBookTxs.map((tx) => {
                      const codeMatches = bankMatchesTxCode(resolveRow, tx.tracking_code);
                      return (
                        <div
                          key={tx.id}
                          onClick={() => handleLinkExistingTx(tx)}
                          className={`p-3 rounded-xl cursor-pointer flex items-center justify-between text-xs border ${
                            codeMatches
                              ? 'bg-emerald-50/70 hover:bg-emerald-100/70 border-emerald-300'
                              : 'bg-white hover:bg-purple-50 border-gray-200'
                          }`}
                        >
                          <div>
                            <div className="font-bold text-gray-800 flex flex-wrap items-center gap-1.5">
                              <span>سند #{tx.id} · {tx.kind} {tx.student_name ? `(${tx.student_name})` : ''}</span>
                              <span className="px-1.5 py-0.5 rounded-md bg-gray-100 text-gray-600 text-[10px] font-bold">
                                {tx.school_name || schools.find((sc) => Number(sc.id) === Number(tx.school_id))?.name || `مدرسه ${tx.school_id}`}
                              </span>
                              {chequeForTransaction(tx, cheques) && (
                                <span className="px-1.5 py-0.5 rounded-md bg-amber-100 text-amber-800 text-[10px] font-black">
                                  چک وصول‌شده
                                </span>
                              )}
                              {codeMatches && (
                                <span className="px-1.5 py-0.5 rounded-md bg-emerald-600 text-white text-[10px] font-black">
                                  کد منطبق
                                </span>
                              )}
                            </div>
                            <div className="text-gray-400 text-[10px]">
                              تاریخ: {jalaliFromGregorian(tx.date)} · پیگیری/ارجاع: {tx.tracking_code || '—'}
                            </div>
                          </div>
                          <div className="text-purple-700 font-bold flex items-center gap-1 shrink-0">
                            <span>پیوند با این سند</span>
                            <Link2 className="w-3.5 h-3.5" />
                          </div>
                        </div>
                      );
                    })}
                    {candidateBookTxs.length === 0 && (
                      <div className="text-center text-xs text-gray-400 py-4">
                        هیچ سند ثبت‌شده با این مبلغ دقیق در دفاتر یافت نشد. می‌توانید از گزینه‌های ثبت شهریه یا ثبت هزینه استفاده کنید.
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Modal Actions */}
            {resolveMode !== 'link' && (
              <div className="shrink-0 p-4 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setResolveRow(null)}
                  className="min-h-[40px] px-4 rounded-xl text-slate-600 hover:bg-slate-200 text-xs font-semibold"
                >
                  انصراف
                </button>
                <button
                  type="button"
                  onClick={handleResolveSubmit}
                  className="min-h-[40px] px-5 rounded-xl text-white font-bold text-xs hover:opacity-90 active:scale-95"
                  style={{ backgroundColor: accentColor }}
                >
                  ثبت و تطبیق
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

/**
 * Entry of the reconciliation section: every defined bank account first. Choosing one opens its own page
 * (separate POS / statement imports, automatic matching, unregistered rows, notifications).
 */
export const BankScreen: React.FC = () => {
  const { bankAccounts, bankTransactions, currentUser, accentColor, setCurrentScreen, refreshBankData } = useApp();
  const isSenior = currentUser?.role === 'senior' || currentUser?.role === 'admin';
  const [accountId, setAccountId] = useState<number | null>(null);
  const [managerTodoRows, setManagerTodoRows] = useState<any[]>([]);
  const [managerTodoError, setManagerTodoError] = useState('');
  const [initialRowId, setInitialRowId] = useState<number | null>(null);

  useEffect(() => {
    const hint = takeNavHint('bank');
    if (hint?.startsWith('row:')) {
      const id = Number(hint.slice(4));
      if (Number.isFinite(id) && id > 0) setInitialRowId(id);
    }
    void refreshBankData();
    if (!isSenior) {
      let cancelled = false;
      setManagerTodoError('');
      const loadManagerTodo = async () => {
        try {
          const allRows: any[] = [];
          const pageSize = 500;
          let offset = 0;
          let total = Number.POSITIVE_INFINITY;
          while (offset < total) {
            const res = await postToAppsScript({ action: 'bank_todo', limit: pageSize, offset }) as {
              success?: boolean; data?: any[]; error?: string; total?: number; has_more?: boolean;
            };
            if (!res?.success || !Array.isArray(res.data)) {
              throw new Error(res?.error || 'دریافت تراکنش‌های بانکی در انتظار اقدام ناموفق بود.');
            }
            allRows.push(...res.data);
            total = Number.isFinite(Number(res.total)) ? Number(res.total) : allRows.length;
            if (res.has_more === false || res.data.length === 0 || offset + res.data.length >= total) break;
            offset += res.data.length;
          }
          if (!cancelled) setManagerTodoRows(allRows);
        } catch (error) {
          if (!cancelled) setManagerTodoError(error instanceof Error ? error.message : String(error));
        }
      };
      void loadManagerTodo();
      return () => { cancelled = true; };
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSenior]);

  useEffect(() => {
    if (!initialRowId || !managerTodoRows.length || !bankAccounts.length) return;
    const row = managerTodoRows.find((item) => Number(item.id) === Number(initialRowId));
    if (!row) return;
    const target = bankAccounts.find((item) => String(row.bank_account || '') === String(item.account_number || '') || String(row.bank_account || '') === String(item.name || ''));
    if (target) setAccountId(Number(target.id));
  }, [initialRowId, managerTodoRows, bankAccounts]);

  const account = accountId === null ? null : bankAccounts.find((a) => Number(a.id) === accountId) || null;
  useBackClose(!!account, () => setAccountId(null));
  if (account) return <BankAccountPage key={account.id} account={account} onBack={() => setAccountId(null)} managerTodoRows={managerTodoRows} initialRowId={initialRowId} />;

  const accountHasManagerTodo = (a: BankAccount) => managerTodoRows.some((r) => String(r.bank_account || '') === String(a.account_number || '') || String(r.bank_account || '') === String(a.name || ''));
  const active = bankAccounts.filter((a) => a.is_active !== false && (isSenior || accountHasManagerTodo(a)));
  return (
    <div className="min-h-screen bg-[#f4f6f9] pb-24 text-slate-800 overflow-x-hidden">
      <Header title="تطبیق بانکی" />
      <main className="max-w-3xl mx-auto px-3 sm:px-5 py-5 space-y-4">
        <p className="text-xs sm:text-sm text-slate-600 leading-relaxed px-1">
          یک حساب بانکی را انتخاب کنید تا گردش، کارمزدها و ردیف‌های تطبیق‌نشده آن نمایش داده شود.
        </p>

        {managerTodoError && !isSenior && (
          <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800 leading-6">
            دریافت اطلاعات بانکی انجام نشد: {managerTodoError}
            <button type="button" onClick={() => {
              setManagerTodoError('');
              const reload = async () => {
                try {
                  const allRows: any[] = [];
                  const pageSize = 500;
                  let offset = 0;
                  let total = Number.POSITIVE_INFINITY;
                  while (offset < total) {
                    const res = await postToAppsScript({ action: 'bank_todo', limit: pageSize, offset }) as { success?: boolean; data?: any[]; error?: string; total?: number; has_more?: boolean };
                    if (!res?.success || !Array.isArray(res.data)) throw new Error(res?.error || 'دریافت فهرست ناموفق بود.');
                    allRows.push(...res.data);
                    total = Number.isFinite(Number(res.total)) ? Number(res.total) : allRows.length;
                    if (res.has_more === false || !res.data.length || offset + res.data.length >= total) break;
                    offset += res.data.length;
                  }
                  setManagerTodoRows(allRows);
                } catch (error) {
                  setManagerTodoError(error instanceof Error ? error.message : String(error));
                }
              };
              void reload();
            }} className="mr-2 underline font-bold">تلاش دوباره</button>
          </div>
        )}

        {active.length === 0 ? (
          <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-10 text-center space-y-3">
            <Landmark className="w-10 h-10 text-slate-300 mx-auto" />
            <p className="text-sm text-slate-600">هنوز حساب بانکی تعریف نشده است.</p>
            <button
              type="button"
              onClick={() => setCurrentScreen('bank_accounts')}
              className="min-h-[40px] px-4 rounded-xl text-white text-xs font-bold"
              style={{ backgroundColor: accentColor }}
            >
              تعریف حساب بانکی
            </button>
          </div>
        ) : (
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden divide-y divide-slate-100">
            {active.map((a) => {
              const rows = bankTransactions.filter((b) => rowBelongsToAccount(b, a));
              const open = isSenior ? rows.filter((b) => !b.reconciled).length : managerTodoRows.filter((r) => String(r.bank_account || '') === String(a.account_number || '') || String(r.bank_account || '') === String(a.name || '')).length;
              const last = rows.reduce((m, b) => (b.date > m ? b.date : m), '');
              return (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => setAccountId(Number(a.id))}
                  className="w-full text-right hover:bg-slate-50 active:bg-slate-100 transition-colors p-4 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
                      <Landmark className="w-5 h-5" />
                    </div>
                    <div className="min-w-0 space-y-0.5">
                      <div className="font-bold text-slate-900 text-sm truncate">{a.name}</div>
                      <div className="text-xs text-slate-500 truncate">
                        {a.bank_name}{a.branch_name ? ` · ${a.branch_name}` : ''}
                      </div>
                      <div className="text-[11px] text-slate-400 tabular-nums truncate" dir="ltr">
                        {a.account_number}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <div className="text-left space-y-0.5">
                      <div className={`text-xs font-bold tabular-nums ${open ? 'text-amber-700' : rows.length ? 'text-teal-700' : 'text-slate-400'}`}>
                        {open ? `${open.toLocaleString('fa-IR')} ردیف باز` : rows.length ? 'تطبیق کامل' : 'بدون ردیف'}
                      </div>
                      <div className="text-[11px] text-slate-400 tabular-nums">
                        {last ? jalaliFromGregorian(last) : 'بدون اکسل'}
                      </div>
                    </div>
                    <ChevronLeft className="w-4 h-4 text-slate-400" />
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
};

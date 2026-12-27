import { setNavHint, takeNavHint } from '../../utils/alerts';
import React, { useState, useMemo, useDeferredValue, useEffect } from 'react';
import { useBackClose } from '../../hooks/useBackClose';
import { useApp } from '../../context/AppContext';
import { useOnChange, useScreenMemory } from '../../utils/screenMemory';
import { matchTokens } from '../../utils/studentSearch';
import { Header } from '../Header';
import SchoolSelect from '../SchoolSelect';
import { PersianSearchInput } from '../PersianSearchInput';
import { formatRial, jalaliFromGregorian, jalaliToIso, latinDigits, todayJalali } from '../../utils/jalali';
import { JalaliDatePicker } from '../JalaliDatePicker';
import { QuickAmountPad } from '../QuickAmountPad';
import {
  Trash2,
  Image as ImageIcon,
  Eye,
  X,
  CheckCircle2,
  XCircle,
  Clock,
  Check,
  AlertTriangle,
  Download,
  Filter,
  Pencil,
  Lock,
  Info,
  Landmark,
  Link2,
  Unlink,
  Mic,
  HandHeart,
} from 'lucide-react';
import { Transaction, BankTransaction } from '../../types';
import { isBankEligibleTransaction } from '../../utils/bankReconcile';
import { buildUnmatchedExplainer } from '../../utils/unmatchedReason';
import { canDeleteTransaction } from '../../utils/transactionPermissions';
import { initialTransactionStatusFilter, matchesTransactionStatus, safeTransactionPage } from '../../utils/transactionsScreen';
import type { TransactionStatusFilter } from '../../utils/transactionsScreen';
import { isManagerReviewQueueItem } from '../../utils/reviewStatus';
import { AttachmentImg } from '../AttachmentImg';
import { AttachmentViewer } from '../AttachmentViewer';
import { VoiceTransactionModal } from '../VoiceTransactionModal';
import { ComplexContributionModal } from '../ComplexContributionModal';
import { ManualBankMatchModal } from '../ManualBankMatchModal';
import { MatchedBankModal } from '../MatchedBankModal';
import { ReceiptImageUploader } from '../ReceiptImageUploader';
import { duplicatePaymentGroups } from '../../utils/duplicateReference';

const formatPaymentMethodLabel = (method?: string, source?: string): string => {
  const raw = String(method || source || '').trim();
  const norm = raw.toLowerCase();
  if (norm === 'bank') return 'حساب بانکی مدرسه';
  if (norm === 'petty_cash') return 'کارت تن‌خواه';
  if (norm === 'own') return 'حساب شخصی مدیر (طلب)';
  if (norm === 'own_settled') return 'حساب شخصی مدیر (تسویه شده)';
  if (norm === 'personal') return 'حساب شخصی';
  if (norm === 'cash') return 'پول نقد';
  if (raw === 'حساب مدرسه') return 'حساب بانکی مدرسه';
  return raw;
};

export const TransactionsScreen: React.FC = () => {
  const {
    transactions,
    bankTransactions,
    unlinkBankMatch,
    updateBankTransaction,
    unlinkAndDeleteTransaction,
    currentUser,
    deleteTransaction,
    updateTransaction,
    cheques,
    approveTransaction,
    rejectTransaction,
    accentColor,
    schools,
    setCurrentScreen,
    reconcileBank,
  } = useApp();

  const isSenior = currentUser?.role === 'senior' || currentUser?.role === 'admin';
  const { saved, remember } = useScreenMemory<{
    selectedSchool: number; filterKind: 'all' | 'debt' | 'payment' | 'expense' | 'contribution';
    filterStatus: TransactionStatusFilter; searchQuery: string; filterAccount: string; transactionPage: number;
  }>('transactions');
  const [selectedSchool, setSelectedSchool] = useState<number>(saved.selectedSchool ?? 0);
  // The hint is consumed once; reading it again (re-render / initializer) would return null.
  const [initialTransactionHint] = useState<string | null>(() => takeNavHint('transactions'));
  const initialTransactionId = initialTransactionHint?.startsWith('transaction:') ? Number(initialTransactionHint.slice('transaction:'.length)) : null;
  const [focusTransactionId] = useState<number | null>(initialTransactionId && Number.isFinite(initialTransactionId) ? initialTransactionId : null);

  const [filterKind, setFilterKind] = useState<'all' | 'debt' | 'payment' | 'expense' | 'contribution'>(saved.filterKind ?? 'all');
  const [filterStatus, setFilterStatus] = useState<TransactionStatusFilter>(() => saved.filterStatus ?? initialTransactionStatusFilter(initialTransactionHint));
  const [searchQuery, setSearchQuery] = useState(saved.searchQuery ?? '');
  const deferredQuery = useDeferredValue(searchQuery);
  const [filterAccount, setFilterAccount] = useState(saved.filterAccount ?? 'all');
  const [transactionPage, setTransactionPage] = useState(saved.transactionPage ?? 0);
  remember({ selectedSchool, filterKind, filterStatus, searchQuery, filterAccount, transactionPage });
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  useBackClose(!!editingTx, () => setEditingTx(null));
  const [editAmount, setEditAmount] = useState('');
  const [editDateJalali, setEditDateJalali] = useState(todayJalali());
  const [editTracking, setEditTracking] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editAttachment, setEditAttachment] = useState('');
  const [editError, setEditError] = useState('');
  const TRANSACTION_PAGE_SIZE = 50;

  useOnChange([filterAccount, filterKind, filterStatus, deferredQuery, selectedSchool], () => setTransactionPage(0));
  const [selectedAttachment, setSelectedAttachment] = useState<{ url: string; title: string } | null>(null);
  useBackClose(!!selectedAttachment, () => setSelectedAttachment(null));

  // Reject Modal state
  const [rejectModalTx, setRejectModalTx] = useState<Transaction | null>(null);
  useBackClose(!!rejectModalTx, () => setRejectModalTx(null));
  const [rejectionReasonInput, setRejectionReasonInput] = useState('');
  const [isSubmittingReview, setIsSubmittingReview] = useState(false);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const rejectModalIsDeleteRequest = rejectModalTx?.review_status === 'delete_pending';
  const [isVoiceModalOpen, setIsVoiceModalOpen] = useState(false);
  const [manualMatchTx, setManualMatchTx] = useState<Transaction | null>(null);
  const [matchedBankModal, setMatchedBankModal] = useState<{ tx: Transaction; bankRow?: BankTransaction; linkedBankId: number } | null>(null);
  const [isContributionModalOpen, setIsContributionModalOpen] = useState(false);

  // مدیر ارشد می‌تواند همه مدارس یا یک مدرسه مشخص را ببیند؛ سایر کاربران همیشه فقط مدرسه خودشان را می‌بینند.
  const scopedTxs = useMemo(() => {
    if (!isSenior) {
      return transactions.filter((t) =>
        Number(t.school_id) === Number(currentUser?.school_id) ||
        (t.kind === 'کمک به مجموعه' && Number(t.school_id || 0) === 0 && String(t.registered_by ?? '') === String(currentUser?.id ?? ''))
      );
    }
    return selectedSchool > 0
      ? transactions.filter((t) => Number(t.school_id) === selectedSchool)
      : transactions;
  }, [transactions, isSenior, currentUser?.school_id, currentUser?.id, selectedSchool]);

  const { bankById, reconciledBankByTxId } = useMemo(() => {
    const byId = new Map<number, BankTransaction>();
    const byTx = new Map<number, BankTransaction>();
    bankTransactions.forEach((b) => {
      const id = Number(b.id || 0);
      if (id > 0) byId.set(id, b);
      if (b.reconciled) {
        const mtx = Number(b.matched_transaction_id || 0);
        if (mtx !== 0 && !byTx.has(mtx)) byTx.set(mtx, b);
      }
    });
    return { bankById: byId, reconciledBankByTxId: byTx };
  }, [bankTransactions]);

  const schoolNameById = useMemo(() => {
    const map = new Map<number, string>();
    schools.forEach((sc) => map.set(Number(sc.id), sc.name));
    return map;
  }, [schools]);

  const deferredTransactions = useDeferredValue(transactions);
  const deferredScopedTxs = useDeferredValue(scopedTxs);

  // Only the senior manager loads the full bank list, so only they get a reason (other users would see a wrong "not in the statement").
  const unmatchedExplainer = useMemo(
    () => (isSenior && bankTransactions.length > 0
      ? buildUnmatchedExplainer(bankTransactions, deferredTransactions, cheques, (id) => schoolNameById.get(id) || '')
      : null),
    [isSenior, bankTransactions, deferredTransactions, cheques, schoolNameById],
  );

  const resolveLinkedReconciledBank = (t: Transaction): BankTransaction | undefined => {
    const direct = reconciledBankByTxId.get(Number(t.id));
    if (direct) return direct;
    const bid = Number(t.bank_transaction_id || 0);
    if (bid > 0) {
      const b = bankById.get(bid);
      if (
        b &&
        b.reconciled &&
        (
          !b.matched_transaction_id ||
          Number(b.matched_transaction_id) === Number(t.id)
        )
      ) {
        return b;
      }
    }
    return undefined;
  };

  const isEffectivelyReconciled = (t: Transaction): boolean =>
    Boolean(t.reconciled || resolveLinkedReconciledBank(t));

  const isBankEligibleTx = (t: Transaction): boolean => isBankEligibleTransaction(t, cheques);

  const counts = useMemo(() => {
    let pending = 0;
    let pendingManagerActions = 0;
    let approved = 0;
    let rejected = 0;
    let deletePending = 0;
    let bankReconciled = 0;
    let bankPending = 0;
    scopedTxs.forEach((t) => {
      const st = t.review_status || 'approved';
      if (isManagerReviewQueueItem(st, t.kind)) pendingManagerActions++;
      if (st === 'pending') {
        pending++;
      }
      else if (st === 'approved') approved++;
      else if (st === 'rejected') rejected++;
      else if (st === 'delete_pending') {
        deletePending++;
      }
      if (isBankEligibleTransaction(t, cheques)) {
        if (isEffectivelyReconciled(t)) bankReconciled++;
        else bankPending++;
      }
    });
    return { pending, pendingManagerActions, approved, rejected, deletePending, bankReconciled, bankPending, total: scopedTxs.length };
  }, [scopedTxs, cheques, bankById, reconciledBankByTxId]);

  const linkedAccounts = useMemo(() => {
    return Array.from(
      new Set(scopedTxs.map((t) => t.linked_account_name).filter((x): x is string => !!x))
    ).sort();
  }, [scopedTxs]);

  const filtered = useMemo(() => {
    return scopedTxs.filter((t) => {
      if (filterAccount !== 'all' && t.linked_account_name !== filterAccount) return false;
      if (filterKind === 'debt' && t.kind !== 'شهریه_بدهی') return false;
      if (filterKind === 'payment' && t.kind !== 'شهریه') return false;
      if (filterKind === 'expense' && t.kind !== 'هزینه') return false;
      if (filterKind === 'contribution' && t.kind !== 'کمک به مجموعه') return false;

      const st = t.review_status || 'approved';
      const effectiveRec = isEffectivelyReconciled(t);
      if (filterStatus === 'needs_action' && !isManagerReviewQueueItem(st, t.kind)) return false;
      if (filterStatus === 'bank_reconciled') {
        if (!(isBankEligibleTx(t) && effectiveRec)) return false;
      } else if (filterStatus === 'bank_pending') {
        if (!(isBankEligibleTx(t) && !effectiveRec)) return false;
      } else if (!matchesTransactionStatus(st, filterStatus)) {
        return false;
      }

      if (deferredQuery.trim()) {
        const combined = [
          t.description,
          t.comment,
          t.student_name,
          t.expense_category_name,
          t.tracking_code,
          t.linked_account_name,
          t.amount,
        ]
          .filter(Boolean)
          .join(' ');

        return matchTokens(combined, deferredQuery);
      }
      return true;
    }).sort((a, b) => {
      if (focusTransactionId) {
        if (Number(a.id) === Number(focusTransactionId)) return -1;
        if (Number(b.id) === Number(focusTransactionId)) return 1;
      }
      // Newest first: by transaction date, then by id (ids grow with creation time) as the tie-breaker.
      const ad = String(a.date || '');
      const bd = String(b.date || '');
      if (bd !== ad) return bd > ad ? 1 : -1;
      return Number(b.id) - Number(a.id);
    });
  }, [scopedTxs, filterAccount, filterKind, filterStatus, deferredQuery, focusTransactionId, bankById, reconciledBankByTxId, cheques]);

  useEffect(() => {
    setTransactionPage((page) => safeTransactionPage(page, filtered.length, TRANSACTION_PAGE_SIZE));
  }, [filtered.length]);

  useEffect(() => {
    if (!focusTransactionId) return;
    setTransactionPage(0);
    const timer = window.setTimeout(() => {
      document.getElementById(`transaction-card-${focusTransactionId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 120);
    return () => window.clearTimeout(timer);
  }, [focusTransactionId, filtered.length]);

  // Read-only duplicate audit for expenses. Strong bank-link matches take priority;
  // otherwise require exact date, amount, school and expense identity.
  const duplicateGroups = useMemo(() => {
    if (!isSenior) return [];
    const groups = new Map<string, Transaction[]>();
    const normalize = (value: unknown) => String(value ?? '').trim().toLocaleLowerCase('fa-IR')
      .replace(/[يى]/g, 'ی').replace(/ك/g, 'ک').replace(/[\s\u200c]+/g, ' ');
    deferredScopedTxs.forEach((tx) => {
      if (tx.kind !== 'هزینه') return;
      const amount = Number(tx.amount || 0);
      const date = String(tx.date || '').slice(0, 10);
      const schoolId = Number(tx.school_id || 0);
      if (!amount || !date || !schoolId) return;

      const bankId = Number(tx.bank_transaction_id || 0);
      const tracking = normalize(tx.tracking_code);
      const category = normalize(tx.expense_category_id || tx.expense_category_name);
      const description = normalize(tx.description || tx.comment);
      let signature = '';

      if (bankId > 0) {
        signature = ['bank', schoolId, bankId, amount].join('|');
      } else if (tracking) {
        signature = ['tracking', schoolId, date, amount, category, tracking].join('|');
      } else if (category && description) {
        signature = ['details', schoolId, date, amount, category, description].join('|');
      } else {
        return;
      }

      const group = groups.get(signature) || [];
      group.push(tx);
      groups.set(signature, group);
    });
    return Array.from(groups.values())
      .filter((group) => group.length > 1)
      .map((group) => group.sort((a, b) => Number(a.id) - Number(b.id)))
      .sort((a, b) => {
        const ad = String(a[0].date || '');
        const bd = String(b[0].date || '');
        return bd === ad ? 0 : bd > ad ? 1 : -1;
      });
  }, [isSenior, deferredScopedTxs]);

  // Only groups linked to the exact same bank transaction identifier are eligible
  // for bulk cleanup. Similar descriptions/tracking codes remain review-only.
  const bankIdentifierDuplicateGroups = useMemo(() => {
    if (!isSenior) return [];
    const groups = new Map<string, Transaction[]>();
    deferredScopedTxs.forEach((tx) => {
      if (tx.kind !== 'هزینه') return;
      const bankId = Number(tx.bank_transaction_id || 0);
      const schoolId = Number(tx.school_id || 0);
      if (bankId <= 0 || schoolId <= 0) return;
      const key = `${schoolId}|${bankId}`;
      const group = groups.get(key) || [];
      group.push(tx);
      groups.set(key, group);
    });
    return Array.from(groups.values())
      .filter((group) => group.length > 1)
      .map((group) => group.sort((a, b) => Number(a.id) - Number(b.id)));
  }, [isSenior, deferredScopedTxs]);

  // Tuition payments entered twice (same student, amount and receipt number). The reconciled copy is kept and a
  // reconciled copy is never removed, so a duplicate can no longer sit unmatched next to its twin.
  const duplicatePayments = useMemo(() => (isSenior ? duplicatePaymentGroups(deferredScopedTxs) : []), [isSenior, deferredScopedTxs]);
  const duplicatePaymentRemoveCount = useMemo(
    () => duplicatePayments.reduce((sum, g) => sum + g.remove.length, 0),
    [duplicatePayments]
  );

  const removeDuplicatePayments = () => {
    if (!isSenior || duplicatePaymentRemoveCount === 0) return;
    const message = [
      `${duplicatePayments.length.toLocaleString('fa-IR')} پرداخت شهریه دوبار ثبت شده است (دانش‌آموز، مبلغ و کد پیگیری یکسان).`,
      'در هر گروه، سند تطبیق‌شده نگه داشته می‌شود و اگر هیچ‌کدام تطبیق نشده بود، قدیمی‌ترین سند.',
      `تعداد سندهایی که حذف می‌شوند: ${duplicatePaymentRemoveCount.toLocaleString('fa-IR')}`,
      '',
      'آیا ادامه می‌دهید؟',
    ].join('\n');
    if (!window.confirm(message)) return;
    duplicatePayments.forEach((g) => g.remove.forEach((tx) => deleteTransaction(tx.id)));
    setActionNotice(`درخواست حذف ${duplicatePaymentRemoveCount.toLocaleString('fa-IR')} پرداخت تکراری ثبت شد.`);
  };

  const duplicateExpenseRows = useMemo(
    () => duplicateGroups.flat().sort((a, b) => {
      const ad = String(a.date || '');
      const bd = String(b.date || '');
      return bd !== ad ? (bd > ad ? 1 : -1) : Number(a.id) - Number(b.id);
    }),
    [duplicateGroups]
  );

  const removeBankIdentifierDuplicates = () => {
    if (!isSenior) return;
    const duplicateIds = bankIdentifierDuplicateGroups.flatMap((group) =>
      group.slice(1).map((tx) => tx.id)
    );
    if (duplicateIds.length === 0) return;
    const keepCount = bankIdentifierDuplicateGroups.length;
    const message = [
      `از ${bankIdentifierDuplicateGroups.length.toLocaleString('fa-IR')} گروه دارای شناسه بانکی یکسان، قدیمی‌ترین سند هر گروه باقی می‌ماند.`,
      `تعداد سندهایی که حذف می‌شوند: ${duplicateIds.length.toLocaleString('fa-IR')}`,
      `تعداد سندهای باقی‌مانده: ${keepCount.toLocaleString('fa-IR')}`,
      '',
      'این عملیات فقط هزینه‌های دارای شناسه بانکی یکسان در یک مدرسه را شامل می‌شود؛ مبلغ یا شرح متفاوت مانع گروه‌بندی نیست. موارد مشابه بدون شناسه بانکی حذف نمی‌شوند.',
      '',
      'آیا ادامه می‌دهید؟',
    ].join('\\n');
    if (!window.confirm(message)) return;
    duplicateIds.forEach((id) => deleteTransaction(id));
    setActionNotice(`درخواست حذف ${duplicateIds.length.toLocaleString('fa-IR')} سند تکراری ثبت شد. حذف نهایی پس از همگام‌سازی با سرور انجام می‌شود.`);
  };

  const exportDuplicateExpenseReport = () => {
    const columns = [
      'شناسه سند', 'شناسه مدرسه', 'نام مدرسه', 'تاریخ', 'مبلغ ریال',
      'دسته هزینه', 'شرح', 'روش پرداخت', 'کد پیگیری', 'شناسه تراکنش بانکی',
      'شناسه منبع', 'حساب مرتبط', 'وضعیت تطبیق', 'وضعیت تأیید',
    ];
    const cell = (value: unknown) => {
      const text = String(value ?? '').replace(/"/g, '""');
      return `"${text}"`;
    };
    const rows = duplicateExpenseRows.map((tx) => [
      tx.id, tx.school_id, tx.school_name || '', tx.date, tx.amount,
      tx.expense_category_name || tx.expense_category_id || '',
      tx.description || tx.comment || '', tx.payment_method || tx.payment_source || '',
      tx.tracking_code || '', tx.bank_transaction_id || '', tx.source_id || '',
      tx.linked_account_name || '', tx.reconciled ? 'تطبیق شده' : 'تطبیق نشده',
      tx.review_status || 'approved',
    ]);
    const csv = '\uFEFF' + [columns, ...rows].map((row) => row.map(cell).join(',')).join('\r\n');
    const url = window.URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `گزارش-هزینه‌های-مشکوک-به-تکرار-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.URL.revokeObjectURL(url);
  };

  const transactionPageCount = Math.max(1, Math.ceil(filtered.length / TRANSACTION_PAGE_SIZE));
  const effectiveTransactionPage = safeTransactionPage(transactionPage, filtered.length, TRANSACTION_PAGE_SIZE);
  const visibleTransactions = filtered.slice(
    effectiveTransactionPage * TRANSACTION_PAGE_SIZE,
    (effectiveTransactionPage + 1) * TRANSACTION_PAGE_SIZE
  );

  const activeChequeTuitionIds = useMemo(() => {
    const ids = new Set<number>();
    for (const c of cheques) {
      if (c.tuition_id && c.status !== 'returned' && c.status !== 'bounced') {
        ids.add(Number(c.tuition_id));
      }
    }
    return ids;
  }, [cheques]);

  const handleApprove = (txId: number) => {
    void approveTransaction(txId);
  };

  /** آیا این سند از این صفحه قابل ویرایش است؟ در غیر این صورت دلیلش را برمی‌گرداند. */
  const editability = (t: Transaction): { ok: boolean; reason?: string } => {
    if (!['شهریه', 'تخفیف_شهریه', 'هزینه', 'دریافت متفرقه', 'کمک به مجموعه', 'تسویه_مدیر'].includes(String(t.kind))) return { ok: false };
    if (t.kind === 'تسویه_مدیر' && !isSenior) return { ok: false };
    const mine = isSenior || String(t.registered_by ?? '') === String(currentUser?.id ?? '');
    if (!mine) return { ok: false };
    if ((t.review_status || 'approved') === 'delete_pending') return { ok: false, reason: 'درخواست حذف این سند در انتظار تصمیم مدیر ارشد است.' };
    if (t.kind === 'شهریه' && !t.payment_method?.includes('تخفیف') && activeChequeTuitionIds.has(Number(t.id)))
      return { ok: false, reason: 'این پرداخت از روی چک ثبت شده؛ آن را از صفحه‌ی چک‌ها ویرایش کنید.' };
    return { ok: true };
  };

  const handleEditTx = (tx: Transaction) => {
    if (tx.kind === 'هزینه') {
      setNavHint('expenses', `edit-expense:${tx.id}`);
      setCurrentScreen('expenses');
      return;
    }
    if (tx.kind === 'تخفیف_شهریه' || tx.payment_method?.includes('تخفیف')) {
      setNavHint('tuition', `edit-discount:${tx.id}`);
      setCurrentScreen('tuition');
      return;
    }
    if (tx.kind === 'شهریه') {
      setNavHint('tuition', `edit-payment:${tx.id}`);
      setCurrentScreen('tuition');
      return;
    }
    setEditingTx(tx);
    const amt = Number(tx.amount || 0);
    setEditAmount(amt ? amt.toLocaleString('en-US') : '');
    setEditDateJalali(tx.date ? jalaliFromGregorian(String(tx.date).slice(0, 10)) : todayJalali());
    setEditTracking(latinDigits(String(tx.tracking_code || '')));
    setEditDescription(String(tx.description || tx.comment || ''));
    setEditAttachment(String(tx.attachment_url || ''));
    setEditError('');
  };

  const handleSaveTx = () => {
    if (!editingTx) return;
    const amount = Number(latinDigits(editAmount).replace(/\D/g, '')) || 0;
    const iso = jalaliToIso(editDateJalali);
    if (amount <= 0) { setEditError('مبلغ را به ریال و درست وارد کنید.'); return; }
    if (!iso) { setEditError('تاریخ را انتخاب کنید.'); return; }
    const isClaimSettle = editingTx.kind === 'تسویه_مدیر';
    const prevAttachment = String(editingTx.attachment_url || '');
    const attachmentChanged = editAttachment !== prevAttachment;
    updateTransaction(editingTx.id, {
      amount,
      ...(editingTx.kind === 'دریافت متفرقه' || editingTx.kind === 'کمک به مجموعه'
        ? { debit: 0, credit: amount }
        : isClaimSettle
        ? { debit: amount, credit: 0 }
        : {}),
      date: iso,
      tracking_code: latinDigits(editTracking).trim(),
      description: editDescription.trim(),
      comment: editDescription.trim(),
      ...(attachmentChanged ? { attachment_url: editAttachment } : {}),
    });
    setEditingTx(null);
  };

  const handleOpenReject = (tx: Transaction) => {
    setRejectModalTx(tx);
    setRejectionReasonInput(tx.rejection_reason || '');
  };

  const handleConfirmReject = async () => {
    if (!rejectModalTx) return;
    setIsSubmittingReview(true);
    try {
      await rejectTransaction(rejectModalTx.id, rejectionReasonInput.trim() || 'عدم تأیید توسط مدیر ارشد');
      setRejectModalTx(null);
      setRejectionReasonInput('');
    } finally {
      setIsSubmittingReview(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#f8f5f9] pb-16 w-full max-w-full overflow-x-hidden">
      <Header title="دفتر کل و کاردکس تراکنش‌ها" />

      <main className="max-w-4xl mx-auto px-4 py-6 space-y-5 w-full min-w-0">
        {actionNotice && (
          <div className="flex items-start justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs font-semibold text-amber-950 shadow-xs">
            <div className="flex items-start gap-2">
              <Info className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <span>{actionNotice}</span>
            </div>
            <button type="button" onClick={() => setActionNotice(null)} className="text-amber-700 hover:text-amber-950 shrink-0" aria-label="بستن">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
        {/* Status Filters Bar */}
        <div className="bg-white rounded-3xl p-4 border border-[#e5dde8] shadow-xs space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-gray-100">
            <span className="text-xs font-bold text-[#341648] flex items-center gap-1.5">
              <Filter className="w-4 h-4 text-purple-700" />
              وضعیت تراکنش و تطبیق با بانک:
            </span>
            <div className="flex items-center gap-2">
              {isSenior && counts.pendingManagerActions > 0 && (
                <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300 animate-pulse">
                  {counts.pendingManagerActions} مورد در انتظار بررسی شما
                </span>
              )}
              <button
                type="button"
                onClick={() => setIsContributionModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-200 text-xs font-bold shadow-2xs active:scale-95 transition-all"
              >
                <HandHeart className="w-3.5 h-3.5" />
                <span>ثبت کمک به مجموعه</span>
              </button>
              <button
                type="button"
                onClick={() => setIsVoiceModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-purple-50 hover:bg-purple-100 text-[#62205f] border border-purple-200 text-xs font-bold shadow-2xs active:scale-95 transition-all"
              >
                <Mic className="w-3.5 h-3.5" />
                <span>ثبت صوتی تراکنش</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {[
              { id: 'all', label: 'همه تراکنش‌ها', count: counts.total, color: 'gray' },
              isSenior
                ? { id: 'needs_action', label: 'نیازمند تأیید و اقدام', count: counts.pendingManagerActions, color: 'amber' }
                : { id: 'pending', label: 'در انتظار تأیید', count: counts.pending, color: 'amber' },
              { id: 'approved', label: 'تأیید شده (سبز)', count: counts.approved, color: 'emerald' },
              { id: 'rejected', label: 'رد شده (قرمز)', count: counts.rejected, color: 'rose' },
              { id: 'bank_reconciled', label: 'تطبیق یافته با بانک', count: counts.bankReconciled, color: 'teal' },
              { id: 'bank_pending', label: 'در انتظار تطبیق', count: counts.bankPending, color: 'indigo' },
              ...(!isSenior && counts.deletePending > 0 ? [{ id: 'delete_pending', label: 'درخواست حذف', count: counts.deletePending, color: 'orange' }] : []),
            ].map((st) => {
              const active = filterStatus === st.id;
              return (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setFilterStatus(st.id as typeof filterStatus)}
                  className={`py-2 px-3 rounded-2xl text-xs font-bold flex items-center justify-between gap-1.5 transition-all ${
                    active
                      ? st.id === 'approved'
                        ? 'bg-emerald-600 text-white shadow-xs'
                        : st.id === 'rejected'
                        ? 'bg-rose-600 text-white shadow-xs'
                        : (st.id === 'pending' || st.id === 'needs_action')
                        ? 'bg-amber-500 text-white shadow-xs'
                        : st.id === 'bank_reconciled'
                        ? 'bg-teal-600 text-white shadow-xs'
                        : st.id === 'bank_pending'
                        ? 'bg-indigo-600 text-white shadow-xs'
                        : st.id === 'delete_pending'
                        ? 'bg-orange-600 text-white shadow-xs'
                        : 'bg-[#341648] text-white shadow-xs'
                      : 'bg-[#fcfaff] text-gray-700 border border-[#e5dde8] hover:bg-gray-50'
                  }`}
                >
                  <span>{st.label}</span>
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono ${
                      active ? 'bg-white/25 text-white' : 'bg-gray-100 text-gray-700'
                    }`}
                  >
                    {st.count}
                  </span>
                </button>
              );
            })}
          </div>

          {isSenior && (
            <label className="block text-xs font-bold text-gray-700">
              فیلتر مدرسه
              <SchoolSelect
                schools={schools}
                value={selectedSchool}
                onChange={(value) => setSelectedSchool(Number(value))}
                className="mt-1 w-full rounded-xl border border-[#e5dde8] bg-white p-3 text-sm"
                includeAll
                allValue={0}
                allLabel={`همه مدارس مجموعه (${schools.length} مرکز)`}
              />
            </label>
          )}

          {/* Search Box with dedicated button */}
          <div className="pt-1">
            <PersianSearchInput
              value={searchQuery}
              onChange={setSearchQuery}
              placeholder="جست‌وجو بر اساس شرح، نام دانش‌آموز، کد پیگیری..."
              buttonLabel="جستجو"
            />
          </div>

          {linkedAccounts.length > 0 && (
            <label className="block text-xs font-bold text-gray-700">
              ریزگردش حساب
              <select
                value={filterAccount}
                onChange={(e) => setFilterAccount(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#e5dde8] bg-white p-3 text-sm"
              >
                <option value="all">همه حساب‌ها</option>
                {linkedAccounts.map((account) => (
                  <option key={account} value={account}>
                    {account}
                  </option>
                ))}
              </select>
            </label>
          )}

          {/* Kind Filter Buttons */}
          <div className="flex flex-wrap gap-2 pt-1">
            {[
              { id: 'all', label: 'همه انواع' },
              { id: 'debt', label: 'بدهی شهریه' },
              { id: 'payment', label: 'دریافت شهریه' },
              { id: 'contribution', label: 'کمک به مجموعه' },
              { id: 'expense', label: 'هزینه‌ها' },
            ].map((f) => (
              <button
                key={f.id}
                onClick={() => setFilterKind(f.id as typeof filterKind)}
                className={`py-1.5 px-3.5 rounded-xl text-xs font-bold transition-all ${
                  filterKind === f.id
                    ? 'bg-[#62205f] text-white shadow-xs'
                    : 'bg-[#fcfaff] text-gray-700 border border-[#e5dde8] hover:bg-gray-50'
                }`}
                style={filterKind === f.id ? { backgroundColor: accentColor } : {}}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {isSenior && duplicateGroups.length > 0 && (
          <section className="rounded-3xl border border-amber-200 bg-amber-50/60 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-amber-950 font-black text-sm">
                <AlertTriangle className="w-5 h-5" />
                <span>گزارش هزینه‌های مشکوک به تکرار</span>
              </div>
              <span className="rounded-full bg-amber-100 px-2.5 py-1 text-xs font-black text-amber-900">
                {duplicateGroups.length.toLocaleString('fa-IR')} گروه · {duplicateExpenseRows.length.toLocaleString('fa-IR')} سند
              </span>
            </div>
            <p className="text-[11px] leading-6 text-amber-950/80">
              این گزارش فقط هزینه‌ها را بررسی می‌کند. تطبیق بر اساس شناسه تراکنش بانکی، یا در نبود آن بر اساس کد پیگیری و مشخصات دقیق سند انجام می‌شود.
              مشابه بودن اطلاعات به‌تنهایی اثبات تکراری بودن نیست. این بخش فقط‌خواندنی است و هیچ سندی را حذف یا ویرایش نمی‌کند.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={exportDuplicateExpenseReport}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#341648] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#4b2166]"
              >
                <Download className="h-4 w-4" />
                خروجی کامل گزارش CSV
              </button>
              {bankIdentifierDuplicateGroups.length > 0 && (
                <button
                  type="button"
                  onClick={removeBankIdentifierDuplicates}
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-rose-300 bg-rose-50 px-4 py-2.5 text-xs font-bold text-rose-800 hover:bg-rose-100"
                >
                  <Trash2 className="h-4 w-4" />
                  حذف تکراری‌های شناسه بانکی ({bankIdentifierDuplicateGroups.reduce((sum, group) => sum + group.length - 1, 0).toLocaleString('fa-IR')})
                </button>
              )}
              <span className="text-[10px] text-amber-900">خروجی شامل شناسه سند، مدرسه، تاریخ، مبلغ، شرح، کد پیگیری و شناسه بانکی است.</span>
            </div>
            {duplicateGroups.slice(0, 30).map((group) => (
              <div key={group.map((tx) => tx.id).join('-')} className="rounded-2xl border border-amber-200 bg-white p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-gray-800">
                  <span>{group[0].expense_category_name || group[0].description || 'هزینه بدون شرح'}</span>
                  <span>{formatRial(group[0].amount)} ریال · {jalaliFromGregorian(group[0].date)}</span>
                </div>
                {group.map((tx) => (
                  <div key={tx.id} className="border-t border-gray-100 pt-2 text-xs">
                    <div className="font-bold text-gray-800">شناسه سند #{tx.id} · {tx.school_name || `مدرسه ${tx.school_id}`}</div>
                    <div className="mt-1 text-[10px] leading-5 text-gray-600 break-words">
                      {tx.description || tx.comment || 'بدون شرح'}
                      {' · '}دسته: {tx.expense_category_name || tx.expense_category_id || 'نامشخص'}
                      {' · '}روش: {tx.payment_method || tx.payment_source || 'نامشخص'}
                      {tx.tracking_code ? ` · پیگیری: ${tx.tracking_code}` : ''}
                      {tx.bank_transaction_id ? ` · شناسه بانکی: ${tx.bank_transaction_id}` : ''}
                      {tx.source_id ? ` · شناسه منبع: ${tx.source_id}` : ''}
                      {tx.linked_account_name ? ` · حساب: ${tx.linked_account_name}` : ''}
                      {tx.reconciled ? ' · تطبیق‌شده' : ' · تطبیق‌نشده'}
                    </div>
                  </div>
                ))}
              </div>
            ))}
            {duplicateGroups.length > 30 && (
              <p className="text-center text-[11px] text-amber-900">۳۰ گروه اول در صفحه نمایش داده شده؛ خروجی CSV شامل تمام {duplicateGroups.length.toLocaleString('fa-IR')} گروه است.</p>
            )}
          </section>
        )}

        {isSenior && duplicatePayments.length > 0 && (
          <section className="rounded-3xl border border-rose-200 bg-rose-50/60 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-rose-950 font-black text-sm">
                <AlertTriangle className="w-5 h-5" />
                <span>پرداخت‌های شهریه‌ی تکراری</span>
              </div>
              <button
                type="button"
                onClick={removeDuplicatePayments}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-rose-300 bg-white px-4 py-2 text-xs font-bold text-rose-800 hover:bg-rose-100"
              >
                <Trash2 className="h-4 w-4" />
                حذف تکراری‌ها ({duplicatePaymentRemoveCount.toLocaleString('fa-IR')})
              </button>
            </div>
            <p className="text-[11px] leading-6 text-rose-950/80">
              هر گروه یک دانش‌آموز با مبلغ و کد پیگیری یکسان است. سند تطبیق‌شده (یا در نبود آن، قدیمی‌ترین) می‌ماند و بقیه حذف می‌شوند؛ سند تطبیق‌شده هرگز حذف نمی‌شود.
            </p>
            {duplicatePayments.slice(0, 20).map((g) => (
              <div key={g.keep.id} className="rounded-2xl border border-rose-200 bg-white p-3 text-xs space-y-1">
                <div className="font-bold text-gray-800">
                  {g.keep.student_name || 'دانش‌آموز'} · {formatRial(g.keep.amount)} ریال · {jalaliFromGregorian(g.keep.date)}
                </div>
                <div className="text-[10px] text-gray-600">
                  پیگیری: {g.keep.tracking_code} · می‌ماند: #{g.keep.id}{g.keep.reconciled ? ' (تطبیق‌شده)' : ''} · حذف می‌شود: {g.remove.map((t) => `#${t.id}`).join('، ')}
                </div>
              </div>
            ))}
            {duplicatePayments.length > 20 && (
              <p className="text-center text-[11px] text-rose-900">۲۰ گروه اول نمایش داده شده؛ دکمه حذف همه‌ی گروه‌ها را شامل می‌شود.</p>
            )}
          </section>
        )}

        {/* Transactions List */}
        <div className="space-y-3">
          {isSenior && filterStatus === 'bank_pending' && filtered.length > 0 && (
            <div className="bg-indigo-50 border border-indigo-200 rounded-2xl p-3 flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs text-indigo-950 font-bold">
                تراکنش‌های کارت به کارت یا حواله که صورتحساب بانکی آن‌ها وارد شده با تطبیق خودکار متصل می‌شوند.
              </div>
              <button
                type="button"
                onClick={() => {
                  const res = reconcileBank({ silent: false });
                  setActionNotice(
                    res.matched > 0
                      ? `${res.matched.toLocaleString('fa-IR')} تراکنش به‌صورت خودکار با صورتحساب بانک تطبیق داده شد و برای همگام‌سازی در صف قرار گرفت.`
                      : 'مورد جدیدی برای تطبیق خودکار پیدا نشد؛ مطمئن شوید اکسل صورتحساب و پوز مربوطه وارد شده باشد.'
                  );
                }}
                className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs active:scale-95 transition-all"
              >
                <Landmark className="w-3.5 h-3.5" />
                <span>تطبیق خودکار با بانک</span>
              </button>
            </div>
          )}

          <div className="text-xs text-gray-500 font-semibold flex items-center justify-between">
            <span>نمایش {filtered.length === 0 ? 0 : effectiveTransactionPage * TRANSACTION_PAGE_SIZE + 1} تا {Math.min((effectiveTransactionPage + 1) * TRANSACTION_PAGE_SIZE, filtered.length)} از {filtered.length.toLocaleString('fa-IR')} تراکنش</span>
          </div>

          {filtered.length === 0 ? (
            <div className="bg-white rounded-3xl p-8 text-center text-gray-400 border border-[#e5dde8]">
              تراکنشی با این شرایط پیدا نشد.
            </div>
          ) : (
            visibleTransactions.map((t) => {
              const isDebt = t.kind === 'شهریه_بدهی';
              const isExpense = t.kind === 'هزینه';
              const isSettlement = t.kind === 'تسویه_مدیر';
              const isOtherReceipt = t.kind === 'دریافت متفرقه';
              const isContribution = t.kind === 'کمک به مجموعه';
              const status = t.review_status || 'approved';
              const isApproved = status === 'approved';
              const isRejected = status === 'rejected';
              const isPending = status === 'pending';

              // Visual styling matching user requirement:
              // تأیید شده -> رنگ سبز (Green)
              // رد شده -> رنگ قرمز (Red)
              // در انتظار بررسی -> کهربایی/زرد (Amber)
              const cardBorderClass = isApproved
                ? 'border-emerald-300 bg-emerald-50/15'
                : isRejected
                ? 'border-rose-300 bg-rose-50/25'
                : status === 'delete_pending'
                ? 'border-orange-300 bg-orange-50/20'
                : 'border-amber-300 bg-amber-50/20';

              return (
                <div
                  key={t.id}
                  id={`transaction-card-${t.id}`}
                  className={`bg-white rounded-3xl p-4 sm:p-5 border-2 shadow-xs flex flex-col justify-between gap-3 overflow-hidden transition-all ${cardBorderClass} ${focusTransactionId === Number(t.id) ? 'ring-4 ring-purple-400 ring-offset-2' : ''}`}
                >
                  <div className="min-w-0 flex-1 space-y-2">
                    {/* Header Row: Kind Tag & Approval Status Badge */}
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className={`text-[11px] font-bold px-2.5 py-0.5 rounded-lg ${
                            isDebt
                              ? 'bg-rose-100 text-rose-800'
                              : isExpense
                              ? 'bg-purple-100 text-purple-800'
                              : isSettlement
                              ? 'bg-indigo-100 text-indigo-800'
                              : isContribution
                              ? 'bg-teal-100 text-teal-800'
                              : isOtherReceipt
                              ? 'bg-blue-100 text-blue-800'
                              : 'bg-emerald-100 text-emerald-800'
                          }`}
                        >
                          {isDebt
                            ? 'بدهی شهریه'
                            : isExpense
                            ? 'هزینه جاری'
                            : isSettlement
                            ? 'تسویه طلب مدیر'
                            : isContribution
                            ? 'کمک به مجموعه'
                            : isOtherReceipt
                            ? 'واریزی تن‌خواه'
                            : 'دریافت شهریه'}
                        </span>
                        <h4 className="font-bold text-sm text-[#341648] truncate">
                          {Number(t.student_id) > 0 && t.student_name ? (
                            <button
                              type="button"
                              onClick={() => {
                                setNavHint('statement', `student:${t.student_id}`);
                                setCurrentScreen('statement');
                              }}
                              className="font-bold underline decoration-dotted underline-offset-4 active:opacity-60"
                              title="مشاهده ریز تراکنش‌های دانش‌آموز"
                            >
                              {t.student_name}
                            </button>
                          ) : (
                            t.student_name || t.expense_category_name || t.description
                          )}
                        </h4>
                      </div>

                      {/* Approval & Bank Reconciliation Status Badges */}
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {isBankEligibleTx(t) && (
                          isEffectivelyReconciled(t) ? (
                            <button
                              type="button"
                              onClick={() => {
                                const bankRow = resolveLinkedReconciledBank(t);
                                const linkedBankId = Number(bankRow?.id || t.bank_transaction_id || 0);
                                setMatchedBankModal({ tx: t, bankRow, linkedBankId });
                              }}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-xl text-[11px] font-bold bg-teal-50 text-teal-800 border border-teal-200 shadow-2xs hover:bg-teal-100 active:scale-95 transition-all cursor-pointer"
                              title="مشاهده تراکنش بانکی تطبیق‌یافته"
                            >
                              <Landmark className="w-3 h-3 text-teal-700" />
                              تطبیق یافته با بانک
                            </button>
                          ) : (
                            <>
                              <span className="inline-flex items-center gap-1 px-2 py-1 rounded-xl text-[11px] font-bold bg-indigo-50 text-indigo-800 border border-indigo-200 shadow-2xs">
                                <Clock className="w-3 h-3 text-indigo-600" />
                                در انتظار تطبیق
                              </span>
                              {isSenior && (
                                <button
                                  type="button"
                                  onClick={() => setManualMatchTx(t)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-[11px] font-bold bg-white text-[#62205f] border border-[#62205f]/40 hover:bg-[#62205f]/5 active:scale-95"
                                >
                                  <Link2 className="w-3 h-3" />
                                  تطبیق دستی
                                </button>
                              )}
                              {(() => {
                                const reason = unmatchedExplainer?.forTransaction(t);
                                if (!reason) return null;
                                return (
                                  <div className="basis-full rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] leading-5 text-amber-900">
                                    <div className="font-bold">چرا تطبیق نخورده؟ {reason.text}</div>
                                    <div className="text-amber-800/90">{reason.hint}</div>
                                  </div>
                                );
                              })()}
                            </>
                          )
                        )}
                        {isApproved && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-[11px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300 shadow-2xs">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" />
                            تأیید شده
                          </span>
                        )}
                        {isRejected && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-[11px] font-bold bg-rose-100 text-rose-800 border border-rose-300 shadow-2xs">
                            <XCircle className="w-3.5 h-3.5 text-rose-700" />
                            رد شده توسط ارشد
                          </span>
                        )}
                        {isPending && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-[11px] font-bold bg-amber-100 text-amber-900 border border-amber-300 shadow-2xs">
                            <Clock className="w-3.5 h-3.5 text-amber-700" />
                            در انتظار بررسی مدیر ارشد
                          </span>
                        )}
                        {status === 'delete_pending' && <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-[11px] font-bold bg-orange-100 text-orange-900 border border-orange-300">درخواست حذف در انتظار تأیید ارشد</span>}
                      </div>
                    </div>

                    {/* Metadata Details */}
                    <div className="text-xs text-gray-500 flex flex-wrap gap-x-4 gap-y-1 pt-0.5">
                      <span>تاریخ: {jalaliFromGregorian(t.date)}</span>
                      <span>مدرسه: {t.school_name || (Number(t.school_id) === 0 ? 'کل مجموعه' : 'مدرسه')}</span>
                      {(t.payment_method || t.payment_source) && <span>روش پرداخت: {formatPaymentMethodLabel(t.payment_method, t.payment_source)}</span>}
                      {t.tracking_code && (
                        <span>
                          پیگیری: <span className="font-mono font-bold text-gray-700">{t.tracking_code}</span>
                        </span>
                      )}
                    </div>

                    {t.linked_account_name && (
                      <div className="text-xs text-indigo-700 font-semibold">
                        حساب مرتبط: {t.linked_account_name}
                      </div>
                    )}
                    {t.petty_cash_card && (
                      <div className="text-xs text-gray-500">
                        کارت تن‌خواه: <span className="font-mono">{t.petty_cash_card}</span>
                      </div>
                    )}
                    {t.description && (
                      <div className="text-xs text-gray-700 bg-white/70 p-2 rounded-xl border border-gray-200/60 break-words">
                        شرح: {t.description}
                      </div>
                    )}

                    {/* Rejection Note */}
                    {isRejected && t.rejection_reason && (
                      <div className="p-2.5 bg-rose-50 rounded-xl border border-rose-200 text-xs font-semibold text-rose-900 flex items-start gap-1.5">
                        <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                        <div>
                          <span className="font-bold">علت رد تراکنش: </span>
                          <span>{t.rejection_reason}</span>
                        </div>
                      </div>
                    )}

                    {/* Attachment Photo Section */}
                    {t.attachment_url && (
                      <div className="mt-2 rounded-2xl border border-indigo-100 bg-indigo-50/60 p-3 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <AttachmentImg
                            src={t.attachment_url}
                            alt="رسید تراکنش"
                            loading="lazy"
                            onClick={() =>
                              setSelectedAttachment({
                                url: t.attachment_url!,
                                title: `پیوست تراکنش شناسه ${t.id} - ${t.student_name || t.expense_category_name || ''}`,
                              })
                            }
                            className="w-14 h-14 object-cover rounded-xl border border-indigo-200 bg-white shadow-xs cursor-pointer hover:scale-105 transition-transform"
                          />
                          <div>
                            <div className="text-xs font-bold text-indigo-950 flex items-center gap-1">
                              <ImageIcon className="w-3.5 h-3.5 text-indigo-700" />
                              تصویر فاکتور / رسید پیوست
                            </div>
                            <span className="text-[11px] text-gray-500">برای بزرگ‌نمایی تصویر کلیک کنید</span>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() =>
                            setSelectedAttachment({
                              url: t.attachment_url!,
                              title: `پیوست تراکنش شماره ${t.id}`,
                            })
                          }
                          className="px-3 py-1.5 rounded-xl bg-white border border-indigo-200 text-indigo-800 text-xs font-bold flex items-center gap-1 shadow-2xs hover:bg-indigo-50"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>مشاهده</span>
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Amount and Action Buttons */}
                  <div className="flex items-center justify-between w-full pt-2 border-t border-gray-100 flex-wrap gap-2">
                    <div
                      className={`text-base font-black font-mono ${
                        isDebt || isExpense || isSettlement ? 'text-gray-900' : 'text-emerald-700'
                      }`}
                    >
                      {formatRial(t.amount)} ریال
                    </div>

                    <div className="flex items-center gap-2">
                      {(() => {
                        const ed = editability(t);
                        if (ed.ok) {
                          return (
                            <button type="button" onClick={() => handleEditTx(t)}
                              className="px-3 py-1.5 rounded-xl border border-indigo-200 bg-indigo-50 text-indigo-800 text-xs font-bold flex items-center gap-1 hover:bg-indigo-100 active:scale-95 transition-all"
                              title="ویرایش و ارسال دوباره برای تأیید">
                              <Pencil className="w-3.5 h-3.5" />
                              <span>ویرایش</span>
                            </button>
                          );
                        }
                        return ed.reason ? (
                          <button type="button" onClick={() => setActionNotice(ed.reason!)} className="p-1.5 rounded-lg text-gray-400 hover:bg-gray-50" title={ed.reason}>
                            <Lock className="w-4 h-4" />
                          </button>
                        ) : null;
                      })()}
                      {/* Senior Manager Quick Approval Buttons */}
                      {isSenior && (
                        <div className="flex items-center gap-1.5">
                          {!isApproved && (
                            <button
                              type="button"
                              onClick={() => handleApprove(t.id)}
                              disabled={isSubmittingReview}
                              className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white text-xs font-bold flex items-center gap-1 shadow-xs transition-all disabled:opacity-50"
                              title="تأیید تراکنش توسط مدیر ارشد"
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>{status === 'delete_pending' ? 'تأیید حذف' : 'تأیید'}</span>
                            </button>
                          )}

                          {!isRejected && (
                            <button
                              type="button"
                              onClick={() => handleOpenReject(t)}
                              disabled={isSubmittingReview}
                              className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 active:scale-95 text-white text-xs font-bold flex items-center gap-1 shadow-xs transition-all disabled:opacity-50"
                              title="رد تراکنش و ثبت علت"
                            >
                              <X className="w-3.5 h-3.5" />
                              <span>رد</span>
                            </button>
                          )}
                        </div>
                      )}

                      {isSenior && (() => {
                        const matchedBank = resolveLinkedReconciledBank(t);
                        const effectivelyRec = Boolean(t.reconciled || matchedBank);
                        const linkedBankId = Number(
                          matchedBank?.id ||
                          (effectivelyRec ? t.bank_transaction_id : 0) ||
                          0
                        );
                        if (effectivelyRec && linkedBankId > 0) {
                          return (
                            <button
                              type="button"
                              onClick={() => {
                                if (window.confirm('تطبیق بانکی این سند لغو شود؟ پس از لغو می‌توانید سند را حذف یا ویرایش کنید.')) unlinkBankMatch(linkedBankId);
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] font-bold text-amber-800 hover:bg-amber-100"
                              title="لغو تطبیق بانکی"
                            >
                              <Unlink className="w-3.5 h-3.5" />
                              لغو تطبیق
                            </button>
                          );
                        }
                        const orphanBankId = !effectivelyRec ? Number(t.bank_transaction_id || 0) : 0;
                        if (orphanBankId > 0) {
                          return (
                            <button
                              type="button"
                              onClick={() => {
                                if (window.confirm('اتصال ناقص این سند به ردیف بانکی قطع شود؟')) unlinkBankMatch(orphanBankId);
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
                              title="قطع اتصال ناقص بانکی"
                            >
                              <Unlink className="w-3.5 h-3.5" />
                              قطع اتصال ناقص
                            </button>
                          );
                        }
                        return null;
                      })()}
                      {status !== 'delete_pending' && canDeleteTransaction(isSenior, t.registered_by, currentUser?.id) && (() => {
                        const matchedBank = resolveLinkedReconciledBank(t);
                        const effectivelyRec = Boolean(t.reconciled || matchedBank);
                        const linkedBankId = Number(
                          matchedBank?.id ||
                          (effectivelyRec ? t.bank_transaction_id : 0) ||
                          0
                        );
                        const lockBlockedForNonSenior = effectivelyRec && !isSenior;
                        return (
                          <button
                            onClick={() => {
                              if (lockBlockedForNonSenior) {
                                setActionNotice('این سند با صورتحساب بانک تطبیق شده است؛ برای حذف ابتدا باید مدیر ارشد تطبیق بانکی را لغو کند.');
                                return;
                              }
                              if (effectivelyRec && isSenior) {
                                if (linkedBankId > 0) {
                                  if (window.confirm('این سند با صورتحساب بانک تطبیق شده است. با حذف، تطبیق هم خودکار لغو می‌شود. حذف شود؟')) {
                                    unlinkAndDeleteTransaction(t.id, linkedBankId);
                                  }
                                } else if (window.confirm('آیا از حذف این سند مطمئن هستید؟')) {
                                  deleteTransaction(t.id);
                                }
                                return;
                              }
                              const needsRequest = isApproved && !isSenior;
                              const msg = needsRequest
                                ? 'این سند تأیید شده است. درخواست حذف برای بررسی مدیر ارشد ارسال شود؟'
                                : 'آیا از حذف این تراکنش مطمئن هستید؟';
                              if (window.confirm(msg)) deleteTransaction(t.id);
                            }}
                            className={`p-1.5 rounded-lg transition-colors ${
                              lockBlockedForNonSenior
                                ? 'text-gray-300 hover:bg-gray-100 cursor-not-allowed'
                                : 'text-gray-400 hover:text-rose-600 hover:bg-rose-50'
                            }`}
                            title={
                              lockBlockedForNonSenior
                                ? 'با بانک تطبیق شده؛ برای حذف ابتدا تطبیق باید لغو شود'
                                : effectivelyRec && isSenior
                                ? 'لغو تطبیق بانکی و حذف سند'
                                : isApproved && !isSenior
                                ? 'درخواست حذف'
                                : 'حذف تراکنش'
                            }
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        );
                      })()}
                    </div>
                  </div>
                </div>
              );
            })
          )}
          {filtered.length > TRANSACTION_PAGE_SIZE && (
            <div className="flex items-center justify-center gap-3 rounded-2xl border border-[#e5dde8] bg-white p-3">
              <button type="button" onClick={() => setTransactionPage((page) => Math.max(0, page - 1))} disabled={effectiveTransactionPage === 0} className="rounded-xl border border-[#e5dde8] px-4 py-2 text-xs font-bold text-[#341648] disabled:cursor-not-allowed disabled:opacity-40">صفحه قبل</button>
              <span className="text-xs font-semibold text-gray-600">صفحه { (effectiveTransactionPage + 1).toLocaleString('fa-IR') } از {transactionPageCount.toLocaleString('fa-IR')}</span>
              <button type="button" onClick={() => setTransactionPage((page) => Math.min(transactionPageCount - 1, page + 1))} disabled={effectiveTransactionPage >= transactionPageCount - 1} className="rounded-xl border border-[#e5dde8] px-4 py-2 text-xs font-bold text-[#341648] disabled:cursor-not-allowed disabled:opacity-40">صفحه بعد</button>
            </div>
          )}
        </div>
      </main>

      {editingTx && (() => {
        const st = editingTx.review_status || 'approved';
        const isClaimSettle = editingTx.kind === 'تسویه_مدیر';
        const title = editingTx.kind === 'هزینه'
          ? 'ویرایش هزینه'
          : editingTx.kind === 'شهریه'
          ? 'ویرایش پرداخت شهریه'
          : isClaimSettle
          ? 'ویرایش تسویه طلب مدیر'
          : 'ویرایش سند';
        return (
          <div className="fixed inset-0 z-50 bg-black/60 flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={() => setEditingTx(null)}>
            <div className="bg-white w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl shadow-2xl border border-[#e5dde8] max-h-[92vh] flex flex-col overflow-hidden" onClick={(e) => e.stopPropagation()}>
              <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-[#efe8f1]" style={{ background: `linear-gradient(135deg, ${accentColor}14, transparent)` }}>
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-2xl flex items-center justify-center text-white shrink-0" style={{ backgroundColor: accentColor }}>
                    <Pencil className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-black text-[#341648] text-sm">{title}</h3>
                    <p className="text-[11px] text-gray-500 truncate">
                      سند #{editingTx.id}{editingTx.student_name ? ` · ${editingTx.student_name}` : editingTx.expense_category_name ? ` · ${editingTx.expense_category_name}` : ''}
                    </p>
                  </div>
                </div>
                <button type="button" aria-label="بستن" onClick={() => setEditingTx(null)} className="w-8 h-8 rounded-full flex items-center justify-center text-gray-400 hover:bg-gray-100"><X className="w-5 h-5" /></button>
              </div>

              <div className="overflow-y-auto px-5 py-4 space-y-4">
                <div className={`rounded-2xl border p-3 text-[11px] leading-6 flex items-start gap-2 ${isClaimSettle ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : st === 'rejected' ? 'bg-rose-50 border-rose-200 text-rose-900' : st === 'approved' ? 'bg-amber-50 border-amber-200 text-amber-900' : 'bg-sky-50 border-sky-200 text-sky-900'}`}>
                  <Info className="w-4 h-4 shrink-0 mt-1" />
                  <div>
                    {isClaimSettle
                      ? 'تغییرات مبلغ، تاریخ، شماره پیگیری، توضیح و تصویر رسید هم در دفتر تراکنش‌ها و هم در سابقه تسویه طلب تنخواه ذخیره و همگام می‌شود.'
                      : (
                        <>
                          {st === 'rejected' && editingTx.rejection_reason && <div className="font-bold">دلیل رد: {editingTx.rejection_reason}</div>}
                          {st === 'approved'
                            ? 'این سند تأیید شده است. با ذخیره‌ی ویرایش، دوباره به صف تأیید مدیر ارشد می‌رود و تا تأیید مجدد، نهایی حساب نمی‌شود.'
                            : st === 'rejected'
                            ? 'پس از اصلاح و ذخیره، سند دوباره برای تأیید مدیر ارشد ارسال می‌شود.'
                            : 'سند هنوز در انتظار تأیید است؛ تغییرات ذخیره می‌شود و بررسی ادامه دارد.'}
                        </>
                      )}
                  </div>
                </div>

                {editError && <div className="rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold p-3">{editError}</div>}

                <div>
                  <label className="block text-xs font-bold text-[#341648] mb-1.5">مبلغ (ریال)</label>
                  <input type="tel" inputMode="numeric" autoComplete="off" value={editAmount}
                    onChange={(e) => { const raw = latinDigits(e.target.value).replace(/\D/g, ''); setEditAmount(raw ? Number(raw).toLocaleString('en-US') : ''); }}
                    className="w-full px-4 py-3 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-base font-black font-mono text-left" dir="ltr" />
                  <QuickAmountPad value={editAmount} onChange={setEditAmount} accentColor={accentColor} />
                </div>

                <JalaliDatePicker label="تاریخ" value={editDateJalali} onChange={setEditDateJalali} required />

                <div>
                  <label className="block text-xs font-bold text-[#341648] mb-1.5">شماره پیگیری</label>
                  <input type="tel" inputMode="numeric" pattern="[0-9]*" autoComplete="off" value={editTracking}
                    onChange={(e) => setEditTracking(latinDigits(e.target.value))}
                    className="w-full px-4 py-3 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-sm font-mono text-left" dir="ltr" />
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#341648] mb-1.5">شرح</label>
                  <textarea value={editDescription} onChange={(e) => setEditDescription(e.target.value)} rows={3}
                    className="w-full px-4 py-3 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-sm" />
                </div>

                <ReceiptImageUploader
                  label="تصویر رسید / فیش پرداخت (اختیاری)"
                  value={editAttachment}
                  onChange={setEditAttachment}
                  required={false}
                  emptyTitle="افزودن یا تغییر عکس رسید پرداخت"
                  onScanResult={(scan) => {
                    const filled: string[] = [];
                    if (scan.amountRial && !latinDigits(editAmount).replace(/\D/g, '')) {
                      setEditAmount(Number(scan.amountRial).toLocaleString('en-US'));
                      filled.push('مبلغ');
                    }
                    if (scan.jalaliDate) {
                      setEditDateJalali(scan.jalaliDate);
                      filled.push('تاریخ');
                    }
                    if (scan.trackingCode && !editTracking.trim()) {
                      setEditTracking(latinDigits(scan.trackingCode));
                      filled.push('کد پیگیری');
                    }
                    return { filled, warnings: [] };
                  }}
                />
              </div>

              <div className="flex items-center gap-3 px-5 py-4 border-t border-[#efe8f1] bg-white">
                <button type="button" onClick={handleSaveTx} className="flex-1 py-3 rounded-xl text-white font-bold text-sm shadow-md active:scale-95 transition-colors flex items-center justify-center gap-2" style={{ backgroundColor: accentColor }}>
                  <Check className="w-4 h-4" />
                  <span>{isClaimSettle ? 'ذخیره تغییرات' : 'ذخیره و ارسال برای تأیید'}</span>
                </button>
                <button type="button" onClick={() => setEditingTx(null)} className="py-3 px-5 rounded-xl text-gray-700 bg-gray-100 hover:bg-gray-200 text-sm font-semibold">انصراف</button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Reject Reason Modal for Senior */}
      {rejectModalTx && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-rose-200 space-y-4 animate-in fade-in">
            <div className="flex items-center justify-between pb-3 border-b border-gray-100">
              <div className="flex items-center gap-2 text-rose-700 font-bold text-sm">
                <XCircle className="w-5 h-5 text-rose-600" />
                <span>{rejectModalIsDeleteRequest ? 'رد درخواست حذف سند' : 'رد تراکنش'} شناسه {rejectModalTx.id}</span>
              </div>
              <button
                type="button"
                onClick={() => setRejectModalTx(null)}
                className="p-1 rounded-xl text-gray-400 hover:text-gray-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-gray-600 leading-relaxed">
              {rejectModalIsDeleteRequest
                ? 'با رد درخواست حذف، سند فعال می‌ماند. علت رد را برای ثبت سوابق وارد کنید:'
                : 'لطفاً علت رد این تراکنش را ثبت فرمایید تا در سامانه و برای مدیر شعبه نمایش داده شود:'}
            </p>

            <textarea
              value={rejectionReasonInput}
              onChange={(e) => setRejectionReasonInput(e.target.value)}
              placeholder={rejectModalIsDeleteRequest ? 'مثال: این سند باید به‌عنوان سابقه باقی بماند...' : 'مثال: شماره پیگیری با گردش حساب همخوانی ندارد، عکس رسید ناخواناست و...'}
              rows={3}
              className="w-full p-3 text-xs bg-[#fdfcfd] rounded-2xl border border-gray-300 focus:outline-hidden focus:border-rose-500"
            />

            <div className="flex items-center gap-2 pt-2">
              <button
                type="button"
                onClick={handleConfirmReject}
                disabled={isSubmittingReview}
                className="flex-1 py-2.5 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs shadow-md active:scale-95 transition-all"
              >
                {rejectModalIsDeleteRequest ? 'رد درخواست حذف' : 'تأیید رد تراکنش (قرمز)'}
              </button>
              <button
                type="button"
                onClick={() => setRejectModalTx(null)}
                className="py-2.5 px-4 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold text-xs"
              >
                انصراف
              </button>
            </div>
          </div>
        </div>
      )}

      {selectedAttachment && <AttachmentViewer attachment={selectedAttachment} onClose={() => setSelectedAttachment(null)} />}

      <VoiceTransactionModal
        isOpen={isVoiceModalOpen}
        onClose={() => setIsVoiceModalOpen(false)}
      />

      {manualMatchTx && (
        <ManualBankMatchModal
          transaction={manualMatchTx}
          bankRows={bankTransactions}
          schoolName={(id) => schools.find((sc) => Number(sc.id) === Number(id))?.name || ''}
          onClose={() => setManualMatchTx(null)}
          onPick={(row) => {
            const tx = manualMatchTx;
            updateBankTransaction(row.id, {
              reconciled: true,
              matched_transaction_id: tx.id,
              assigned_student_id: tx.student_id,
              assigned_student_name: tx.student_name,
              assigned_purpose: tx.student_name ? `شهریه ${tx.student_name}` : tx.expense_category_name || tx.description || 'ثبت دفتری',
              school_id: tx.school_id,
              school_name: tx.school_name,
            });
            updateTransaction(tx.id, { reconciled: true, bank_transaction_id: row.id });
            setManualMatchTx(null);
            setActionNotice(`پیوند دستی سند #${tx.id} با ردیف بانکی #${row.id} ثبت شد.`);
          }}
        />
      )}

      {matchedBankModal && (
        <MatchedBankModal
          transaction={matchedBankModal.tx}
          bankRow={matchedBankModal.bankRow}
          linkedBankId={matchedBankModal.linkedBankId}
          schoolName={matchedBankModal.bankRow?.school_name || schoolNameById.get(Number(matchedBankModal.bankRow?.school_id || matchedBankModal.tx.school_id)) || ''}
          canUnlink={isSenior}
          onUnlink={(bankId) => unlinkBankMatch(bankId)}
          onClose={() => setMatchedBankModal(null)}
        />
      )}

      <ComplexContributionModal
        isOpen={isContributionModalOpen}
        onClose={() => setIsContributionModalOpen(false)}
        onSuccess={(msg) => setActionNotice(msg)}
      />
    </div>
  );
};

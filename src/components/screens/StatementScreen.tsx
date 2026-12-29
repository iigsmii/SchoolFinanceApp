import React, { useState, useMemo, useDeferredValue } from 'react';
import { useBackClose } from '../../hooks/useBackClose';
import { useApp } from '../../context/AppContext';
import { useScreenMemory } from '../../utils/screenMemory';
import { Header } from '../Header';
import { Student, Transaction } from '../../types';
import { InvoicePrintModal } from '../InvoicePrintModal';
import { PersianSearchInput } from '../PersianSearchInput';
import { formatRial, jalaliFromGregorian, jalaliToIso, latinDigits, todayJalali } from '../../utils/jalali';
import { JalaliDatePicker } from '../JalaliDatePicker';
import { QuickAmountPad } from '../QuickAmountPad';
import { matchesStudentSearch } from '../../utils/studentSearch';
import {
  FileText,
  BookOpen,
  Receipt,
  Image as ImageIcon,
  Eye,
  X,
  Pencil,
  Trash2,
  Lock,
  Check,
  Info,
} from 'lucide-react';
import { AttachmentImg } from '../AttachmentImg';
import { AttachmentViewer } from '../AttachmentViewer';
import { setNavHint, takeNavHint } from '../../utils/alerts';
import { buildReconciledBankLookup, getTransactionReconcileLock } from '../../utils/bankReconcile';
import { parseTuitionAmount } from '../../utils/debt';
import { userAssignedSchoolIds } from '../../utils/staffHelpers';

type StudentList = 'creditor' | 'no_debt' | null;

export const StatementScreen: React.FC = () => {
  const {
    students,
    transactions,
    bankTransactions,
    currentUser,
    accentColor,
    getStudentBalance,
    schools,
    deleteTransaction,
    unlinkAndDeleteTransaction,
    updateTransaction,
    cheques,
    setCurrentScreen,
  } = useApp();

  const isSenior = currentUser?.role === 'senior' || currentUser?.role === 'admin';
  const reconcileLookup = useMemo(() => buildReconciledBankLookup(bankTransactions), [bankTransactions]);
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  const { saved, remember } = useScreenMemory<{ studentId: number; showExpenseLedger: boolean; studentList: StudentList }>('statement');
  const [searchQuery, setSearchQuery] = useState('');
  const deferredQuery = useDeferredValue(searchQuery);
  const [selectedStudent, setSelectedStudent] = useState<Student | null>(() => {
    const hint = takeNavHint('statement');
    const studentId = hint?.startsWith('student:') ? Number(hint.slice('student:'.length)) : Number(saved.studentId || NaN);
    return Number.isFinite(studentId) ? students.find((student) => Number(student.id) === studentId) || null : null;
  });
  const [showExpenseLedger, setShowExpenseLedger] = useState(saved.showExpenseLedger ?? false);
  const [studentList, setStudentList] = useState<StudentList>(saved.studentList ?? null);
  remember({ studentId: Number(selectedStudent?.id || 0), showExpenseLedger, studentList });
  const [isInvoiceModalOpen, setIsInvoiceModalOpen] = useState(false);
  const [selectedAttachment, setSelectedAttachment] = useState<{ url: string; title: string } | null>(null);
  useBackClose(!!selectedAttachment, () => setSelectedAttachment(null));
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  useBackClose(!!editingTx, () => setEditingTx(null));
  const [editAmount, setEditAmount] = useState('');
  const [editDateJalali, setEditDateJalali] = useState(todayJalali());
  const [editTracking, setEditTracking] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editError, setEditError] = useState('');

  const assignedSchoolIds = useMemo(() => userAssignedSchoolIds(currentUser, schools), [currentUser, schools]);
  const permittedStudents = useMemo(
    () => students.filter((s) => isSenior || assignedSchoolIds.length === 0 || assignedSchoolIds.includes(Number(s.school_id))),
    [students, isSenior, assignedSchoolIds]
  );
  const availableStudents = useMemo(
    () => permittedStudents.filter((s) => matchesStudentSearch(s, deferredQuery)),
    [permittedStudents, deferredQuery]
  );
  const visibleStudents = availableStudents.slice(0, 50);

  // Active students who are in credit, and those for whom no tuition debt was ever registered.
  const { creditorStudents, noDebtStudents } = useMemo(() => {
    // A debt still waiting for approval counts as registered, so it is not entered twice.
    const withDebt = new Set(
      transactions
        .filter((t) => t.kind === 'شهریه_بدهی' && String(t.review_status || 'approved') !== 'rejected')
        .map((t) => Number(t.student_id))
    );
    const active = permittedStudents.filter((s) => s.active !== false);
    return {
      creditorStudents: active
        .filter((s) => getStudentBalance(s.id).balance < 0)
        .sort((a, b) => getStudentBalance(a.id).balance - getStudentBalance(b.id).balance),
      noDebtStudents: active.filter((s) => !withDebt.has(Number(s.id))),
    };
  }, [permittedStudents, transactions, getStudentBalance]);
  const listedStudents = studentList === 'creditor' ? creditorStudents : studentList === 'no_debt' ? noDebtStudents : [];

  const openTuitionForm = (form: 'debt' | 'payment' | 'discount') => {
    if (!selectedStudent) return;
    setNavHint('tuition', `new-${form}:${selectedStudent.id}`);
    setCurrentScreen('tuition');
  };

  const editability = (tx: Transaction): { ok: boolean; reason?: string } => {
    if (!['شهریه', 'هزینه', 'دریافت متفرقه'].includes(String(tx.kind))) return { ok: false };
    const mine = isSenior || String(tx.registered_by ?? '') === String(currentUser?.id ?? '');
    if (!mine) return { ok: false };
    if ((tx.review_status || 'approved') === 'delete_pending') return { ok: false, reason: 'درخواست حذف این سند در انتظار تصمیم مدیر ارشد است.' };
    if (tx.kind === 'شهریه' && cheques.some((cheque) => Number(cheque.tuition_id) === Number(tx.id) && cheque.status !== 'returned' && cheque.status !== 'bounced')) {
      return { ok: false, reason: 'این پرداخت از روی چک ثبت شده؛ آن را از صفحه چک‌ها ویرایش کنید.' };
    }
    return { ok: true };
  };

  const handleDeleteTx = (t: Transaction) => {
    const status = t.review_status || 'approved';
    if (status === 'delete_pending') {
      setActionNotice('درخواست حذف این سند قبلاً ثبت شده و در انتظار تصمیم مدیر ارشد است.');
      return;
    }
    const { effectivelyReconciled, linkedBankId } = getTransactionReconcileLock(t, reconcileLookup);
    if (effectivelyReconciled && !isSenior) {
      setActionNotice('این سند با صورتحساب بانک تطبیق شده است؛ برای حذف ابتدا باید مدیر ارشد تطبیق بانکی را لغو کند.');
      return;
    }
    if (effectivelyReconciled && isSenior) {
      if (linkedBankId > 0) {
        if (window.confirm('این سند با صورتحساب بانک تطبیق شده است. با حذف، تطبیق هم خودکار لغو می‌شود. حذف شود؟')) {
          unlinkAndDeleteTransaction(t.id, linkedBankId);
        }
      } else if (window.confirm('آیا از حذف این سند مطمئن هستید؟')) {
        deleteTransaction(t.id);
      }
      return;
    }
    const needsRequest = status === 'approved' && !isSenior;
    const msg = needsRequest
      ? 'این سند تأیید شده است. درخواست حذف برای بررسی مدیر ارشد ارسال شود؟'
      : 'آیا از حذف این تراکنش مطمئن هستید؟';
    if (window.confirm(msg)) deleteTransaction(t.id);
  };

  const handleEditTx = (tx: Transaction) => {
    if (tx.kind === 'هزینه') {
      setNavHint('expenses', `edit-expense:${tx.id}`);
      setCurrentScreen('expenses');
      return;
    }
    if (tx.kind === 'شهریه') {
      setNavHint('tuition', `edit-payment:${tx.id}`);
      setCurrentScreen('tuition');
      return;
    }
    setEditingTx(tx);
    const amount = Number(tx.amount || 0);
    setEditAmount(amount ? amount.toLocaleString('en-US') : '');
    setEditDateJalali(tx.date ? jalaliFromGregorian(String(tx.date).slice(0, 10)) : todayJalali());
    setEditTracking(latinDigits(String(tx.tracking_code || '')));
    setEditDescription(String(tx.description || tx.comment || ''));
    setEditError('');
  };

  const handleSaveTx = () => {
    if (!editingTx) return;
    const amount = parseTuitionAmount(editAmount);
    const iso = jalaliToIso(editDateJalali);
    if (amount === null || amount <= 0) { setEditError('مبلغ را به ریال و درست وارد کنید.'); return; }
    if (!iso) { setEditError('تاریخ را انتخاب کنید.'); return; }
    updateTransaction(editingTx.id, {
      amount,
      ...(editingTx.kind === 'دریافت متفرقه' || editingTx.kind === 'کمک به مجموعه' ? { debit: 0, credit: amount } : {}),
      date: iso,
      tracking_code: latinDigits(editTracking).trim(),
      description: editDescription.trim(),
      comment: editDescription.trim(),
    });
    setEditingTx(null);
  };

  const handleSelectStudent = (st: Student) => {
    setSelectedStudent(st);
    setShowExpenseLedger(false);
    setSearchQuery('');
  };

  const studentTxs = selectedStudent
    ? transactions
        .filter((t) => Number(t.student_id) === Number(selectedStudent.id) && t.review_status !== 'rejected')
        .sort((a, b) => (new Date(a.date).getTime() || 0) - (new Date(b.date).getTime() || 0))
    : [];

  const balanceData = selectedStudent ? getStudentBalance(selectedStudent.id) : null;

  const expenseTxs = transactions.filter((t) => {
    if (t.kind !== 'هزینه') return false;
    if (t.review_status === 'rejected') return false;
    if (!isSenior && Number(t.school_id) !== Number(currentUser?.school_id)) return false;
    return true;
  });

  return (
    <div className="min-h-screen bg-[#f8f5f9] pb-12">
      <Header title="ریز گردش حساب و فاکتور" />

      <main className="max-w-4xl mx-auto px-4 py-6 space-y-5">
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
        {/* Search Student Box */}
        <div className="bg-white rounded-3xl p-5 border border-[#e5dde8] shadow-xs space-y-3">
          <div className="flex flex-col sm:flex-row gap-3">
            <PersianSearchInput
              value={searchQuery}
              onChange={setSearchQuery}
              placeholder="جست‌وجوی نام یا کد ملی دانش‌آموز جهت صدور فاکتور..."
              className="flex-1"
              buttonLabel="جستجو"
            />

            <button
              onClick={() => {
                setShowExpenseLedger(!showExpenseLedger);
                setSelectedStudent(null);
              }}
              className={`px-4 py-3 rounded-2xl font-bold text-xs sm:text-sm border transition-all flex items-center justify-center gap-2 ${
                showExpenseLedger
                  ? 'bg-purple-100 text-purple-900 border-purple-300'
                  : 'bg-white text-gray-700 border-[#e5dde8] hover:bg-gray-50'
              }`}
            >
              <Receipt className="w-4 h-4 text-purple-600" />
              <span>{showExpenseLedger ? 'بستن هزینه‌ها' : 'نمایش تاریخچه هزینه‌ها'}</span>
            </button>
          </div>

          {searchQuery.trim() && (
            <div className="mt-2 max-h-56 overflow-y-auto rounded-2xl border border-[#e5dde8] divide-y divide-gray-100 bg-white shadow-md">
              {availableStudents.length === 0 ? (
                <div className="p-3 text-center text-xs text-gray-500">دانش‌آموزی پیدا نشد</div>
              ) : (
                visibleStudents.map((st) => (
                  <button
                    key={st.id}
                    onClick={() => handleSelectStudent(st)}
                    className="w-full text-right p-3 hover:bg-[#fcf8fd] flex items-center justify-between text-xs transition-colors"
                  >
                    <div>
                      <span className="font-bold text-[#341648]">{st.name}</span>
                      <span className="text-gray-400 mr-2">| پایه {st.grade}</span>
                      <span className="text-gray-400 mr-2">| {st.school_name}</span>
                    </div>
                    <span className="font-mono text-gray-500">{st.national_id}</span>
                  </button>
                ))
              )}
            </div>
          )}
        </div>

        {/* Creditors and students without a registered debt */}
        {!selectedStudent && !showExpenseLedger && (
          <div className="bg-white rounded-3xl p-4 sm:p-5 border border-[#e5dde8] shadow-sm space-y-3">
            <div className="grid grid-cols-2 gap-3">
              {([
                ['creditor', 'بستانکاران', creditorStudents.length, 'bg-teal-50 border-teal-200 text-teal-800'],
                ['no_debt', 'بدون ثبت بدهی', noDebtStudents.length, 'bg-amber-50 border-amber-200 text-amber-800'],
              ] as const).map(([key, label, count, tone]) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={studentList === key}
                  onClick={() => setStudentList(studentList === key ? null : key)}
                  className={`rounded-2xl border p-3 text-center active:scale-95 transition-all ${tone} ${studentList === key ? 'ring-2 ring-[#62205f]' : ''}`}
                >
                  <div className="text-xs font-bold mb-1">{label}</div>
                  <div className="text-lg font-black">{count.toLocaleString('fa-IR')} نفر</div>
                </button>
              ))}
            </div>

            {studentList && (listedStudents.length === 0 ? (
              <div className="text-center py-4 text-xs text-gray-400">دانش‌آموزی در این فهرست نیست.</div>
            ) : (
              <div className="divide-y divide-[#f2eaf3]">
                {listedStudents.map((st) => {
                  const balance = getStudentBalance(st.id).balance;
                  return (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => handleSelectStudent(st)}
                      className="w-full text-right py-3 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-[#341648] break-words">{st.name}</div>
                        <div className="text-gray-400 mt-0.5">پایه {st.grade} | {st.school_name}</div>
                      </div>
                      <span className={`shrink-0 font-bold ${balance < 0 ? 'text-teal-700' : balance > 0 ? 'text-rose-700' : 'text-gray-400'}`}>
                        {balance === 0 ? 'بدون مانده' : `${formatRial(Math.abs(balance))} ریال ${balance < 0 ? 'بستانکار' : 'بدهکار'}`}
                      </span>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        )}

        {/* Expense Ledger Mode */}
        {showExpenseLedger && (
          <div className="bg-white rounded-3xl p-6 border border-[#e5dde8] shadow-sm space-y-4">
            <h3 className="text-base font-black text-[#341648] pb-3 border-b border-[#e5dde8]">
              تاریخچه گردش هزینه‌های مدرسه ({expenseTxs.length} سند)
            </h3>
            {expenseTxs.length === 0 ? (
              <div className="text-center py-6 text-xs text-gray-400">هزینه‌ای ثبت نشده است.</div>
            ) : (
              <div className="space-y-3">
                {expenseTxs.map((t) => (
                  <div
                    key={t.id}
                    className="p-4 rounded-2xl border border-[#ede5ef] bg-[#fcfaff] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs min-w-0"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-[#341648] text-sm break-words">
                        {t.expense_category_name || t.description}
                      </div>
                      <div className="text-gray-500 mt-1 break-words">
                        تاریخ: {jalaliFromGregorian(t.date)} | پیگیری: {t.tracking_code || '—'} | منبع:{' '}
                        {t.payment_source === 'own' ? 'حساب شخصی مدیر (طلب)' : t.payment_source === 'own_settled' ? 'حساب شخصی مدیر (تسویه شده)' : t.payment_source === 'petty_cash' ? 'کارت تن‌خواه' : 'بانک مدرسه'}
                      </div>

                      {t.attachment_url && (
                        <button
                          type="button"
                          onClick={() => setSelectedAttachment({ url: t.attachment_url!, title: `پیوست هزینه شماره ${t.id}` })}
                          className="mt-3 flex items-center gap-2 rounded-xl border border-indigo-200 bg-white p-2 text-indigo-800 hover:bg-indigo-50 transition-colors"
                        >
                          <AttachmentImg src={t.attachment_url} alt="پیش‌نمایش رسید هزینه" loading="lazy" className="w-16 h-16 rounded-lg object-cover border border-gray-200 bg-gray-50" onError={(event) => { event.currentTarget.style.display = 'none'; }} />
                          <span className="text-xs font-bold flex items-center gap-1.5"><ImageIcon className="w-4 h-4" /> مشاهده تصویر رسید هزینه <Eye className="w-3.5 h-3.5" /></span>
                        </button>
                      )}
                    </div>
                    <div className="flex flex-col items-end gap-2 shrink-0">
                      <div className="font-black font-mono text-purple-900 text-sm">{formatRial(t.amount)} ریال</div>
                      <div className="flex items-center gap-1">
                        {(() => {
                          const permission = editability(t);
                          return permission.ok ? (
                            <button type="button" onClick={() => handleEditTx(t)} className="rounded-lg border border-indigo-200 bg-indigo-50 px-2 py-1.5 text-[10px] font-bold text-indigo-800 inline-flex items-center gap-1">
                              <Pencil className="w-3 h-3" /> ویرایش
                            </button>
                          ) : permission.reason ? (
                            <button type="button" onClick={() => setActionNotice(permission.reason!)} title={permission.reason} className="p-1.5 text-gray-400"><Lock className="w-3.5 h-3.5" /></button>
                          ) : null;
                        })()}
                        {t.review_status !== 'delete_pending' && (() => {
                          const { effectivelyReconciled } = getTransactionReconcileLock(t, reconcileLookup);
                          const lockBlockedForNonSenior = effectivelyReconciled && !isSenior;
                          return (
                            <button
                              type="button"
                              onClick={() => handleDeleteTx(t)}
                              className={`rounded-lg p-1.5 transition-colors ${
                                lockBlockedForNonSenior
                                  ? 'text-gray-300 hover:bg-gray-100 cursor-not-allowed'
                                  : 'text-gray-400 hover:bg-rose-50 hover:text-rose-600'
                              }`}
                              title={
                                lockBlockedForNonSenior
                                  ? 'با بانک تطبیق شده؛ برای حذف ابتدا تطبیق باید لغو شود'
                                  : effectivelyReconciled && isSenior
                                  ? 'لغو تطبیق بانکی و حذف سند'
                                  : t.review_status === 'approved' && !isSenior
                                  ? 'درخواست حذف'
                                  : 'حذف تراکنش'
                              }
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          );
                        })()}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Selected Student Ledger */}
        {selectedStudent && (
          <div className="space-y-4">
            {studentList && (
              <button type="button" onClick={() => setSelectedStudent(null)} className="text-xs font-bold text-[#62205f]">
                ← بازگشت به فهرست {studentList === 'creditor' ? 'بستانکاران' : 'بدون ثبت بدهی'}
              </button>
            )}
            {/* Student Header Card */}
            <div className="bg-white rounded-3xl p-6 border border-[#e5dde8] shadow-sm flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
              <div>
                <div className="text-xs text-gray-500 font-semibold mb-0.5">ریز گردش حساب دانش‌آموز:</div>
                <h2 className="text-xl font-black text-[#341648] flex items-center gap-2">
                  <span>{selectedStudent.name}</span>
                  <span className="text-xs px-2.5 py-0.5 rounded-lg bg-[#f2eaf3] text-[#62205f] font-bold">
                    پایه {selectedStudent.grade}
                  </span>
                </h2>
                <div className="text-xs text-gray-500 mt-1 flex flex-wrap gap-x-4">
                  <span>کد ملی: <span className="font-mono">{selectedStudent.national_id}</span></span>
                  <span>مدرسه: {selectedStudent.school_name}</span>
                  <span>کد پارسیان: <span className="font-mono">{selectedStudent.parsian_code}</span></span>
                </div>
              </div>

              <button
                onClick={() => setIsInvoiceModalOpen(true)}
                className="w-full sm:w-auto py-3 px-5 rounded-2xl text-white font-bold text-sm shadow-md active:scale-95 transition-all flex items-center justify-center gap-2"
                style={{ backgroundColor: accentColor }}
              >
                <FileText className="w-5 h-5" />
                دریافت فاکتور رسمی PDF
              </button>
            </div>

            {/* Balance Status Banner */}
            <div className="grid grid-cols-2 gap-3">
              <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 text-center">
                <div className="text-xs font-semibold text-gray-500 mb-1">مانده بدهی</div>
                <div className="text-lg font-black font-mono text-rose-800">
                  {balanceData && balanceData.balance > 0
                    ? `${formatRial(balanceData.balance)} ریال`
                    : '۰ ریال'}
                </div>
              </div>

              <div className="bg-teal-50 border border-teal-200 rounded-2xl p-4 text-center">
                <div className="text-xs font-semibold text-gray-500 mb-1">مانده بستانکاری</div>
                <div className="text-lg font-black font-mono text-teal-800">
                  {balanceData && balanceData.balance < 0
                    ? `${formatRial(Math.abs(balanceData.balance))} ریال`
                    : '۰ ریال'}
                </div>
              </div>
            </div>

            {/* Register debt, payment or discount for this student */}
            {selectedStudent.active !== false && (
              <div className="grid grid-cols-3 gap-2">
                <button type="button" onClick={() => openTuitionForm('debt')} className="py-3 px-2 rounded-xl text-white font-bold text-xs shadow-md active:scale-95 transition-all bg-rose-600">
                  ثبت بدهی
                </button>
                <button type="button" onClick={() => openTuitionForm('payment')} className="py-3 px-2 rounded-xl text-white font-bold text-xs shadow-md active:scale-95 transition-all" style={{ backgroundColor: accentColor }}>
                  ثبت شهریه
                </button>
                <button type="button" onClick={() => openTuitionForm('discount')} className="py-3 px-2 rounded-xl text-[#341648] bg-amber-100 border border-amber-300 font-bold text-xs active:scale-95 transition-all">
                  ثبت تخفیف
                </button>
              </div>
            )}

            {/* Transactions Ledger */}
            <div className="bg-white rounded-3xl p-4 sm:p-5 border border-[#e5dde8] shadow-sm overflow-x-hidden">
              <div className="flex items-center justify-between gap-2 mb-4">
                <h3 className="text-sm font-bold text-[#341648]">گردش تفصیلی حساب</h3>
                <span className="text-[11px] text-gray-400 tabular-nums">{studentTxs.length.toLocaleString('fa-IR')} ردیف</span>
              </div>

              {studentTxs.length === 0 ? (
                <div className="text-center py-6 text-xs text-gray-400">گردشی برای این دانش‌آموز ثبت نشده است.</div>
              ) : (
                <>
                  {/* Mobile stacked list (no horizontal scroll) */}
                  <div className="sm:hidden divide-y divide-[#f2eaf3]">
                    {studentTxs.map((t, idx) => {
                      const isDebt = t.kind === 'شهریه_بدهی';
                      const isDiscount = t.kind === 'تخفیف_شهریه' || String(t.payment_method || '').includes('تخفیف');
                      const typeLabel = isDebt ? 'بدهی' : isDiscount ? 'تخفیف' : 'پرداخت';
                      const typeColor = isDebt ? 'text-rose-700' : isDiscount ? 'text-amber-700' : 'text-teal-700';
                      const permission = editability(t);
                      const { effectivelyReconciled } = getTransactionReconcileLock(t, reconcileLookup);
                      const lockBlockedForNonSenior = effectivelyReconciled && !isSenior;
                      return (
                        <div key={t.id} className="py-3.5 space-y-2 min-w-0">
                          <div className="flex items-center justify-between gap-2 text-[11px] text-gray-500">
                            <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                              <span className="tabular-nums text-gray-400">{(idx + 1).toLocaleString('fa-IR')}</span>
                              <span aria-hidden="true">·</span>
                              <span className="tabular-nums font-medium text-gray-600">{jalaliFromGregorian(t.date)}</span>
                              <span aria-hidden="true">·</span>
                              <span className={`font-bold ${typeColor}`}>{typeLabel}</span>
                            </div>
                            <div className={`font-mono tabular-nums font-bold text-xs shrink-0 ${isDebt ? 'text-rose-800' : 'text-teal-700'}`}>
                              {isDebt ? `${formatRial(t.amount)} بدهکار` : `${formatRial(t.amount)} بستانکار`}
                            </div>
                          </div>
                          <div className="text-xs font-semibold text-gray-900 break-words">
                            {t.description || t.comment || '—'}
                            {t.tracking_code && (
                              <span className="text-gray-400 mr-2 font-mono text-[11px] break-all">({t.tracking_code})</span>
                            )}
                          </div>
                          {t.attachment_url && (
                            <button
                              type="button"
                              onClick={() => setSelectedAttachment({ url: t.attachment_url!, title: `پیوست گردش حساب شماره ${t.id}` })}
                              className="flex items-center gap-2 rounded-lg border border-indigo-200 bg-indigo-50/70 p-1.5 text-indigo-800"
                            >
                              <AttachmentImg src={t.attachment_url} alt="پیش‌نمایش پیوست گردش حساب" loading="lazy" className="w-10 h-10 rounded-md object-cover border border-gray-200 bg-white" onError={(event) => { event.currentTarget.style.display = 'none'; }} />
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold"><ImageIcon className="w-3.5 h-3.5" /> مشاهده پیوست</span>
                            </button>
                          )}
                          {(permission.ok || permission.reason || t.review_status !== 'delete_pending') && (
                            <div className="flex items-center justify-end gap-1.5 pt-0.5">
                              {permission.ok ? (
                                <button type="button" onClick={() => handleEditTx(t)} className="rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-[11px] font-bold text-indigo-800 inline-flex items-center gap-1">
                                  <Pencil className="w-3 h-3" /> ویرایش
                                </button>
                              ) : permission.reason ? (
                                <button type="button" onClick={() => setActionNotice(permission.reason!)} title={permission.reason} className="p-1.5 text-gray-400"><Lock className="w-3.5 h-3.5" /></button>
                              ) : null}
                              {t.review_status !== 'delete_pending' && (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteTx(t)}
                                  className={`rounded-lg p-1.5 transition-colors ${
                                    lockBlockedForNonSenior
                                      ? 'text-gray-300 hover:bg-gray-100 cursor-not-allowed'
                                      : 'text-gray-400 hover:bg-rose-50 hover:text-rose-600'
                                  }`}
                                  title={
                                    lockBlockedForNonSenior
                                      ? 'با بانک تطبیق شده؛ برای حذف ابتدا تطبیق باید لغو شود'
                                      : effectivelyReconciled && isSenior
                                      ? 'لغو تطبیق بانکی و حذف سند'
                                      : t.review_status === 'approved' && !isSenior
                                      ? 'درخواست حذف'
                                      : 'حذف تراکنش'
                                  }
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {/* Desktop table (fixed layout, no horizontal scroll) */}
                  <div className="hidden sm:block">
                    <table className="w-full table-fixed text-right text-xs">
                      <thead>
                        <tr className="border-b border-[#e5dde8] text-gray-400 font-bold">
                          <th className="pb-3 text-center w-10">ردیف</th>
                          <th className="pb-3 w-24">تاریخ</th>
                          <th className="pb-3">شرح</th>
                          <th className="pb-3 text-center w-16">نوع</th>
                          <th className="pb-3 text-left w-28">بدهکار (ریال)</th>
                          <th className="pb-3 text-left w-28">بستانکار (ریال)</th>
                          <th className="pb-3 text-center w-24">عملیات</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#f2eaf3]">
                        {studentTxs.map((t, idx) => {
                          const isDebt = t.kind === 'شهریه_بدهی';
                          const isDiscount = t.kind === 'تخفیف_شهریه' || String(t.payment_method || '').includes('تخفیف');
                          const typeLabel = isDebt ? 'بدهی' : isDiscount ? 'تخفیف' : 'پرداخت';
                          const typeColor = isDebt ? 'text-rose-700' : isDiscount ? 'text-amber-700' : 'text-teal-700';
                          return (
                            <tr key={t.id} className="hover:bg-[#fcfaff]">
                              <td className="py-3 text-center text-gray-400 font-mono tabular-nums">{idx + 1}</td>
                              <td className="py-3 font-mono tabular-nums font-medium text-gray-600">
                                {jalaliFromGregorian(t.date)}
                              </td>
                              <td className="py-3 break-words min-w-0 pl-2">
                                <span className="font-semibold text-gray-900">{t.description || t.comment || '—'}</span>
                                {t.tracking_code && (
                                  <span className="text-gray-400 mr-2 font-mono text-[11px] break-all">({t.tracking_code})</span>
                                )}

                                {t.attachment_url && (
                                  <button
                                    type="button"
                                    onClick={() => setSelectedAttachment({ url: t.attachment_url!, title: `پیوست گردش حساب شماره ${t.id}` })}
                                    className="mt-2 flex items-center gap-2 rounded-lg border border-indigo-200 bg-indigo-50/70 p-1.5 text-indigo-800"
                                  >
                                    <AttachmentImg src={t.attachment_url} alt="پیش‌نمایش پیوست گردش حساب" loading="lazy" className="w-12 h-12 rounded-md object-cover border border-gray-200 bg-white" onError={(event) => { event.currentTarget.style.display = 'none'; }} />
                                    <span className="inline-flex items-center gap-1 text-[10px] font-bold"><ImageIcon className="w-3.5 h-3.5" /> مشاهده پیوست</span>
                                  </button>
                                )}
                              </td>
                              <td className={`py-3 text-center font-bold text-[11px] ${typeColor}`}>
                                {typeLabel}
                              </td>
                              <td className="py-3 text-left font-mono tabular-nums font-bold text-gray-900">
                                {isDebt ? formatRial(t.amount) : '—'}
                              </td>
                              <td className="py-3 text-left font-mono tabular-nums font-bold text-teal-700">
                                {!isDebt ? formatRial(t.amount) : '—'}
                              </td>
                              <td className="py-3">
                                <div className="flex items-center justify-center gap-1">
                                  {(() => {
                                    const permission = editability(t);
                                    return permission.ok ? (
                                      <button type="button" onClick={() => handleEditTx(t)} className="rounded-lg border border-indigo-200 bg-indigo-50 px-2 py-1.5 text-[10px] font-bold text-indigo-800 inline-flex items-center gap-1 whitespace-nowrap">
                                        <Pencil className="w-3 h-3" /> ویرایش
                                      </button>
                                    ) : permission.reason ? (
                                      <button type="button" onClick={() => setActionNotice(permission.reason!)} title={permission.reason} className="p-1.5 text-gray-400"><Lock className="w-3.5 h-3.5" /></button>
                                    ) : null;
                                  })()}
                                  {t.review_status !== 'delete_pending' && (() => {
                                    const { effectivelyReconciled } = getTransactionReconcileLock(t, reconcileLookup);
                                    const lockBlockedForNonSenior = effectivelyReconciled && !isSenior;
                                    return (
                                      <button
                                        type="button"
                                        onClick={() => handleDeleteTx(t)}
                                        className={`rounded-lg p-1.5 transition-colors ${
                                          lockBlockedForNonSenior
                                            ? 'text-gray-300 hover:bg-gray-100 cursor-not-allowed'
                                            : 'text-gray-400 hover:bg-rose-50 hover:text-rose-600'
                                        }`}
                                        title={
                                          lockBlockedForNonSenior
                                            ? 'با بانک تطبیق شده؛ برای حذف ابتدا تطبیق باید لغو شود'
                                            : effectivelyReconciled && isSenior
                                            ? 'لغو تطبیق بانکی و حذف سند'
                                            : t.review_status === 'approved' && !isSenior
                                            ? 'درخواست حذف'
                                            : 'حذف تراکنش'
                                        }
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    );
                                  })()}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          </div>
        )}

        {!selectedStudent && !showExpenseLedger && (
          <div className="bg-white rounded-3xl p-10 text-center text-gray-400 border border-[#e5dde8]">
            <BookOpen className="w-12 h-12 mx-auto mb-3 opacity-40" />
            <p className="text-sm font-semibold">دانش‌آموزی انتخاب نشده است.</p>
            <p className="text-xs text-gray-400 mt-1">
              جهت صدور فاکتور یا مشاهده صورتحساب مالی، دانش‌آموز را از کادر بالا جست‌وجو نمایید.
            </p>
          </div>
        )}
      </main>

      {editingTx && (() => {
        const status = editingTx.review_status || 'approved';
        const title = editingTx.kind === 'دریافت متفرقه' ? 'ویرایش دریافت' : 'ویرایش سند';
        return (
          <div className="fixed inset-0 z-[90] bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={() => setEditingTx(null)}>
            <div className="bg-white w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl shadow-2xl max-h-[92vh] flex flex-col overflow-hidden" onClick={(event) => event.stopPropagation()}>
              <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
                <div><h3 className="font-black text-[#341648] text-sm">{title}</h3><p className="text-[11px] text-gray-500">سند #{editingTx.id}</p></div>
                <button type="button" onClick={() => setEditingTx(null)} className="p-2 rounded-xl hover:bg-gray-100"><X className="w-5 h-5" /></button>
              </div>
              <div className="overflow-y-auto px-5 py-4 space-y-4">
                <div className={`rounded-xl border p-3 text-[11px] leading-6 flex gap-2 ${status === 'approved' ? 'bg-amber-50 border-amber-200 text-amber-900' : 'bg-sky-50 border-sky-200 text-sky-900'}`}>
                  <Info className="w-4 h-4 shrink-0 mt-1" />
                  <span>{status === 'approved' ? 'با ذخیره ویرایش، سند دوباره برای تأیید مدیر ارشد ارسال می‌شود.' : 'تغییرات ثبت و برای بررسی ارسال می‌شود.'}</span>
                </div>
                {editError && <div className="rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold p-3">{editError}</div>}
                <div>
                  <label className="block text-xs font-bold text-[#341648] mb-1.5">مبلغ (ریال)</label>
                  <input type="tel" inputMode="numeric" value={editAmount} onChange={(event) => { const raw = latinDigits(event.target.value).replace(/\D/g, ''); setEditAmount(raw ? Number(raw).toLocaleString('en-US') : ''); }} className="w-full px-4 py-3 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-base font-black font-mono text-left" dir="ltr" />
                  <QuickAmountPad value={editAmount} onChange={setEditAmount} accentColor={accentColor} />
                </div>
                <JalaliDatePicker label="تاریخ" value={editDateJalali} onChange={setEditDateJalali} required />
                <div><label className="block text-xs font-bold text-[#341648] mb-1.5">شماره پیگیری</label><input type="tel" inputMode="numeric" value={editTracking} onChange={(event) => setEditTracking(latinDigits(event.target.value))} className="w-full px-4 py-3 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-sm font-mono text-left" dir="ltr" /></div>
                <div><label className="block text-xs font-bold text-[#341648] mb-1.5">شرح</label><textarea value={editDescription} onChange={(event) => setEditDescription(event.target.value)} rows={3} className="w-full px-4 py-3 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-sm" /></div>
              </div>
              <div className="flex items-center gap-3 px-5 py-4 border-t border-gray-100">
                <button type="button" onClick={handleSaveTx} className="flex-1 py-3 rounded-xl text-white font-bold text-sm" style={{ backgroundColor: accentColor }}><Check className="w-4 h-4 inline ml-1" /> ذخیره و ارسال برای تأیید</button>
                <button type="button" onClick={() => setEditingTx(null)} className="py-3 px-5 rounded-xl bg-gray-100 text-sm font-semibold">انصراف</button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Invoice Modal for Printing & PDF */}
      {isInvoiceModalOpen && selectedStudent && (
        <InvoicePrintModal
          student={selectedStudent}
          transactions={transactions}
          balance={balanceData?.balance || 0}
          onClose={() => setIsInvoiceModalOpen(false)}
        />
      )}

      {selectedAttachment && <AttachmentViewer attachment={selectedAttachment} onClose={() => setSelectedAttachment(null)} />}
    </div>
  );
};

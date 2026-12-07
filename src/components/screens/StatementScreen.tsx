import React, { useState, useMemo, useDeferredValue, useRef } from 'react';
import { useBackClose } from '../../hooks/useBackClose';
import { useApp } from '../../context/AppContext';
import { Header } from '../Header';
import { Student, Transaction } from '../../types';
import { InvoicePrintModal } from '../InvoicePrintModal';
import { PersianSearchInput } from '../PersianSearchInput';
import { formatRial, jalaliFromGregorian, jalaliToIso, latinDigits, todayJalali } from '../../utils/jalali';
import { JalaliDatePicker } from '../JalaliDatePicker';
import { QuickAmountPad } from '../QuickAmountPad';
import { matchesStudentSearch } from '../../utils/studentSearch';
import {
  Search,
  FileText,
  Printer,
  BookOpen,
  ArrowDownLeft,
  ArrowUpRight,
  Receipt,
  User,
  Image as ImageIcon,
  Eye,
  X,
  Pencil,
  Trash2,
  Lock,
  Check,
  Info,
  AlertTriangle,
} from 'lucide-react';
import { AttachmentImg } from '../AttachmentImg';
import { setNavHint, takeNavHint } from '../../utils/alerts';

export const StatementScreen: React.FC = () => {
  const {
    students,
    transactions,
    currentUser,
    accentColor,
    getStudentBalance,
    deleteTransaction,
    updateTransaction,
    cheques,
    setCurrentScreen,
  } = useApp();

  const isSenior = currentUser?.role === 'senior' || currentUser?.role === 'admin';

  const [searchQuery, setSearchQuery] = useState('');
  const deferredQuery = useDeferredValue(searchQuery);
  const [selectedStudent, setSelectedStudent] = useState<Student | null>(() => {
    const hint = takeNavHint('statement');
    const studentId = hint?.startsWith('student:') ? Number(hint.slice('student:'.length)) : NaN;
    return Number.isFinite(studentId) ? students.find((student) => Number(student.id) === studentId) || null : null;
  });
  const [showExpenseLedger, setShowExpenseLedger] = useState(false);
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
  const imagePointers = useRef(new Map<number, { x: number; y: number }>());
  const pinchStart = useRef<{ distance: number; scale: number } | null>(null);
  const panStart = useRef<{ x: number; y: number; offsetX: number; offsetY: number } | null>(null);
  const [imageTransform, setImageTransform] = useState({ scale: 1, x: 0, y: 0 });
  const resetImageTransform = () => {
    imagePointers.current.clear();
    pinchStart.current = null;
    panStart.current = null;
    setImageTransform({ scale: 1, x: 0, y: 0 });
  };
  const distanceBetween = (a: { x: number; y: number }, b: { x: number; y: number }) =>
    Math.hypot(a.x - b.x, a.y - b.y);
  const handleImagePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    imagePointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const points = Array.from(imagePointers.current.values());
    if (points.length === 2) {
      pinchStart.current = { distance: distanceBetween(points[0], points[1]), scale: imageTransform.scale };
      panStart.current = null;
    } else {
      panStart.current = { x: event.clientX, y: event.clientY, offsetX: imageTransform.x, offsetY: imageTransform.y };
    }
  };
  const handleImagePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!imagePointers.current.has(event.pointerId)) return;
    imagePointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const points = Array.from(imagePointers.current.values());
    if (points.length >= 2 && pinchStart.current) {
      const scale = Math.min(5, Math.max(1, pinchStart.current.scale * distanceBetween(points[0], points[1]) / Math.max(1, pinchStart.current.distance)));
      setImageTransform((prev) => ({ ...prev, scale, x: scale === 1 ? 0 : prev.x, y: scale === 1 ? 0 : prev.y }));
    } else if (points.length === 1 && panStart.current && imageTransform.scale > 1) {
      setImageTransform((prev) => ({
        ...prev,
        x: panStart.current!.offsetX + event.clientX - panStart.current!.x,
        y: panStart.current!.offsetY + event.clientY - panStart.current!.y,
      }));
    }
  };
  const handleImagePointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    imagePointers.current.delete(event.pointerId);
    if (imagePointers.current.size < 2) pinchStart.current = null;
    const remaining = Array.from(imagePointers.current.values())[0];
    panStart.current = remaining && imageTransform.scale > 1
      ? { x: remaining.x, y: remaining.y, offsetX: imageTransform.x, offsetY: imageTransform.y }
      : null;
  };

  const availableStudents = useMemo(() => {
    return students.filter((s) => {
      if (!isSenior && Number(s.school_id) !== Number(currentUser?.school_id)) return false;
      return matchesStudentSearch(s, deferredQuery);
    });
  }, [students, isSenior, currentUser?.school_id, deferredQuery]);
  const visibleStudents = availableStudents.slice(0, 50);

  const editability = (tx: Transaction): { ok: boolean; reason?: string } => {
    if (!['شهریه', 'هزینه', 'دریافت متفرقه'].includes(String(tx.kind))) return { ok: false };
    const mine = isSenior || String(tx.registered_by ?? '') === String(currentUser?.id ?? '');
    if (!mine) return { ok: false };
    if ((tx.review_status || 'approved') === 'delete_pending') return { ok: false, reason: 'درخواست حذف این سند در انتظار تصمیم مدیر ارشد است.' };
    if (tx.reconciled) return { ok: false, reason: 'با صورتحساب بانک تطبیق شده؛ ابتدا تطبیق بانکی را لغو کنید.' };
    if (tx.kind === 'شهریه' && cheques.some((cheque) => Number(cheque.tuition_id) === Number(tx.id) && cheque.status !== 'returned' && cheque.status !== 'bounced')) {
      return { ok: false, reason: 'این پرداخت از روی چک ثبت شده؛ آن را از صفحه چک‌ها ویرایش کنید.' };
    }
    return { ok: true };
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
    const amount = Number(latinDigits(editAmount).replace(/\\D/g, '')) || 0;
    const iso = jalaliToIso(editDateJalali);
    if (amount <= 0) { setEditError('مبلغ را به ریال و درست وارد کنید.'); return; }
    if (!iso) { setEditError('تاریخ را انتخاب کنید.'); return; }
    updateTransaction(editingTx.id, {
      amount,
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
    ? transactions.filter((t) => t.student_id === selectedStudent.id)
    : [];

  const balanceData = selectedStudent ? getStudentBalance(selectedStudent.id) : null;

  const expenseTxs = transactions.filter((t) => {
    if (t.kind !== 'هزینه') return false;
    if (!isSenior && Number(t.school_id) !== Number(currentUser?.school_id)) return false;
    return true;
  });

  return (
    <div className="min-h-screen bg-[#f8f5f9] pb-12">
      <Header title="ریز گردش حساب و فاکتور" />

      <main className="max-w-4xl mx-auto px-4 py-6 space-y-5">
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
                    className="p-4 rounded-2xl border border-[#ede5ef] bg-[#fcfaff] flex items-center justify-between gap-3 text-xs"
                  >
                    <div>
                      <div className="font-bold text-[#341648] text-sm">
                        {t.expense_category_name || t.description}
                      </div>
                      <div className="text-gray-500 mt-1">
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
                            <button type="button" onClick={() => window.alert(permission.reason)} title={permission.reason} className="p-1.5 text-gray-400"><Lock className="w-3.5 h-3.5" /></button>
                          ) : null;
                        })()}
                        {t.review_status !== 'delete_pending' && (
                          <button type="button" onClick={() => {
                            const needsRequest = (t.review_status || 'approved') === 'approved' && !isSenior;
                            if (window.confirm(needsRequest ? 'این سند تأیید شده است. درخواست حذف برای بررسی مدیر ارشد ارسال شود؟' : 'آیا از حذف این تراکنش مطمئن هستید؟')) deleteTransaction(t.id);
                          }} className="rounded-lg p-1.5 text-gray-400 hover:bg-rose-50 hover:text-rose-600" title={t.review_status === 'approved' && !isSenior ? 'درخواست حذف' : 'حذف تراکنش'}>
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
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

            {/* Transactions Ledger Table */}
            <div className="bg-white rounded-3xl p-5 border border-[#e5dde8] shadow-sm">
              <h3 className="text-sm font-bold text-[#341648] mb-4">گردش تفصیلی حساب</h3>

              {studentTxs.length === 0 ? (
                <div className="text-center py-6 text-xs text-gray-400">گردشی برای این دانش‌آموز ثبت نشده است.</div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-right text-xs">
                    <thead>
                      <tr className="border-b border-[#e5dde8] text-gray-400 font-bold">
                        <th className="pb-3 text-center w-10">ردیف</th>
                        <th className="pb-3 w-28">تاریخ</th>
                        <th className="pb-3">شرح</th>
                        <th className="pb-3 text-center w-20">نوع</th>
                        <th className="pb-3 text-left w-32">بدهکار (ریال)</th>
                        <th className="pb-3 text-left w-32">بستانکار (ریال)</th>
                        <th className="pb-3 text-center w-28">عملیات</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#f2eaf3]">
                      {studentTxs.map((t, idx) => {
                        const isDebt = t.kind === 'شهریه_بدهی';
                        return (
                          <tr key={t.id} className="hover:bg-[#fcfaff]">
                            <td className="py-3 text-center text-gray-400 font-mono">{idx + 1}</td>
                            <td className="py-3 font-mono font-medium text-gray-600">
                              {jalaliFromGregorian(t.date)}
                            </td>
                            <td className="py-3">
                              <span className="font-semibold text-gray-900">{t.description || t.comment || '—'}</span>
                              {t.tracking_code && (
                                <span className="text-gray-400 mr-2 font-mono">({t.tracking_code})</span>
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
                            <td className="py-3 text-center">
                              <span
                                className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                                  isDebt ? 'bg-rose-100 text-rose-800' : 'bg-emerald-100 text-emerald-800'
                                }`}
                              >
                                {isDebt ? 'بدهی' : 'پرداخت'}
                              </span>
                            </td>
                            <td className="py-3 text-left font-mono font-bold text-gray-900">
                              {isDebt ? formatRial(t.amount) : '—'}
                            </td>
                            <td className="py-3 text-left font-mono font-bold text-teal-700">
                              {!isDebt ? formatRial(t.amount) : '—'}
                            </td>
                            <td className="py-3">
                              <div className="flex items-center justify-center gap-1.5">
                                {(() => {
                                  const permission = editability(t);
                                  return permission.ok ? (
                                    <button type="button" onClick={() => handleEditTx(t)} className="rounded-lg border border-indigo-200 bg-indigo-50 px-2 py-1.5 text-[10px] font-bold text-indigo-800 inline-flex items-center gap-1">
                                      <Pencil className="w-3 h-3" /> ویرایش
                                    </button>
                                  ) : permission.reason ? (
                                    <button type="button" onClick={() => window.alert(permission.reason)} title={permission.reason} className="p-1.5 text-gray-400"><Lock className="w-3.5 h-3.5" /></button>
                                  ) : null;
                                })()}
                                {t.review_status !== 'delete_pending' && (
                                  <button type="button" onClick={() => {
                                    const needsRequest = (t.review_status || 'approved') === 'approved' && !isSenior;
                                    if (window.confirm(needsRequest ? 'این سند تأیید شده است. درخواست حذف برای بررسی مدیر ارشد ارسال شود؟' : 'آیا از حذف این تراکنش مطمئن هستید؟')) deleteTransaction(t.id);
                                  }} className="rounded-lg p-1.5 text-gray-400 hover:bg-rose-50 hover:text-rose-600" title={t.review_status === 'approved' && !isSenior ? 'درخواست حذف' : 'حذف تراکنش'}>
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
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
                  <input type="tel" inputMode="numeric" value={editAmount} onChange={(event) => { const raw = latinDigits(event.target.value).replace(/\\D/g, ''); setEditAmount(raw ? Number(raw).toLocaleString('en-US') : ''); }} className="w-full px-4 py-3 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-base font-black font-mono text-left" dir="ltr" />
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

      {selectedAttachment && (
        <div className="fixed inset-0 z-[100] bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6" onClick={() => setSelectedAttachment(null)}>
          <div className="bg-white rounded-2xl w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl" onClick={(event) => event.stopPropagation()}>
            <div className="p-4 border-b border-gray-100 flex items-center justify-between gap-3">
              <h3 className="font-bold text-sm text-[#341648]">{selectedAttachment.title}</h3>
              <button type="button" onClick={() => setSelectedAttachment(null)} className="p-2 rounded-xl hover:bg-gray-100" aria-label="بستن تصویر"><X className="w-5 h-5" /></button>
            </div>
            <div
              className="p-3 sm:p-5 overflow-hidden flex items-center justify-center bg-gray-950/5 min-h-40 select-none"
              style={{ touchAction: 'none', cursor: imageTransform.scale > 1 ? 'grab' : 'zoom-in' }}
              onDoubleClick={() => setImageTransform((prev) => prev.scale > 1 ? { scale: 1, x: 0, y: 0 } : { scale: 2, x: 0, y: 0 })}
              onPointerDown={handleImagePointerDown}
              onPointerMove={handleImagePointerMove}
              onPointerUp={handleImagePointerUp}
              onPointerCancel={handleImagePointerUp}
            >
              <AttachmentImg
                src={selectedAttachment.url}
                alt={selectedAttachment.title}
                draggable={false}
                className="max-w-full max-h-[72vh] object-contain rounded-lg"
                style={{ transform: `translate(${imageTransform.x}px, ${imageTransform.y}px) scale(${imageTransform.scale})`, transformOrigin: 'center', transition: imagePointers.current.size ? 'none' : 'transform 100ms ease-out', willChange: 'transform', pointerEvents: 'none' }}
              />
            </div>

          </div>
        </div>
      )}
    </div>
  );
};

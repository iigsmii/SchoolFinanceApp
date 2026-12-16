import React, { useState, useMemo, useDeferredValue, useEffect } from 'react';
import SchoolSelect from '../SchoolSelect';
import { useApp } from '../../context/AppContext';
import { matchesStudentSearch } from '../../utils/studentSearch';
import { DashboardClock } from '../DashboardClock';
import { FailedSyncDialog } from '../FailedSyncDialog';
import { describeFailedItem } from '../../utils/outboxDescribe';
import { TuitionMonthlyChart } from '../TuitionMonthlyChart';
import { ManagerFeedbackModal } from '../ManagerFeedbackModal';
import { StaffOccasionSmsModal, type AudienceFilter } from '../StaffOccasionSmsModal';
import { VoiceTransactionModal } from '../VoiceTransactionModal';
import { AttachmentImg } from '../AttachmentImg';
import { PersianSearchInput } from '../PersianSearchInput';
import {
  Users,
  CreditCard,
  MessageSquarePlus,
  FileCheck,
  Receipt,
  ArrowLeftRight,
  BookOpen,
  Wallet,
  ClipboardList,
  Settings,
  Building2,
  UserCog,
  FileSpreadsheet,
  Megaphone,
  Landmark,
  AlertCircle,
  FileText,
  Sparkles,
  Cloud,
  Database,
  RefreshCw,
  CheckCircle2,
  MessageSquare,
  GraduationCap,
  Upload,
  X,
  ArrowUpDown,
  TrendingUp,
  Lock,
  Loader2,
  Cake,
  Send,
  Mic,
  User as UserIcon,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  Cell,
} from 'recharts';
import { ScreenType } from '../../types';
import { formatRial, toPersianDigits } from '../../utils/jalali';
import { playClickSound } from '../../utils/soundEffects';
import { chequeAlerts, markRejectedSeen, myRejectedTransactions, seenRejectedIds, setNavHint } from '../../utils/alerts';
import { isManagerReviewQueueItem } from '../../utils/reviewStatus';
import { getStaffSchoolNames } from '../../utils/staffHelpers';
import {
  dismissBirthdayBannerToday,
  formatBirthdayCountdownLabel,
  getUpcomingStaffBirthdays,
  isBirthdayBannerDismissedToday,
  notifyUpcomingBirthdaysOncePerDay,
  wasStaffGreetedRecently,
} from '../../utils/staffBirthdays';

const CHART_COLORS = ['#62205f', '#10b981', '#f59e0b', '#3b82f6', '#ec4899', '#8b5cf6', '#14b8a6', '#f43f5e'];

export const DashboardScreen: React.FC<{ overviewOnly?: boolean }> = ({ overviewOnly = false }) => {
  const {
    currentUser,
    setCurrentScreen,
    accentColor,
    schools,
    students,
    transactions,
    cheques,
    bankTransactions,
    getStudentBalance,
    isConnectedToGoogleSheets,
    syncStatus,
    syncProgress,
    syncStageText,
    syncError,
    pendingSyncCount,
    failedSyncItems,
    retryFailedSync,
    dismissFailedSync,
    lastSyncTime,
    syncWithGoogleSheets,
    connectWithGoogle,
    loadOfflineExcel,
    feedbacks,
    staffMembers,
    smsLogs,
    isOfflineSession,
    reauthenticateOnline,
  } = useApp();

  const isSenior = currentUser?.role === 'senior' || currentUser?.role === 'admin';

  const [reauthOpen, setReauthOpen] = useState(false);
  const [reauthPassword, setReauthPassword] = useState('');
  const [reauthBusy, setReauthBusy] = useState(false);
  const [reauthError, setReauthError] = useState('');

  const [openFailedKey, setOpenFailedKey] = useState<string | null>(null);
  const openFailed = openFailedKey ? failedSyncItems.find((i) => i.key === openFailedKey) : undefined;

  // State for offline excel feedback
  const [offlineSuccessNotice, setOfflineSuccessNotice] = useState<string | null>(null);

  // Manager Feedback modal state
  const [isFeedbackModalOpen, setIsFeedbackModalOpen] = useState(false);
  const [feedbackModalDefaultTab, setFeedbackModalDefaultTab] = useState<'new' | 'history'>('new');

  // Staff Occasion & Birthday SMS Modal state
  const [staffSmsModal, setStaffSmsModal] = useState<{
    open: boolean;
    templateId?: string;
    staffIds?: number[];
    audience?: AudienceFilter;
  }>({ open: false });
  const [isVoiceModalOpen, setIsVoiceModalOpen] = useState(false);
  const [birthdayDismissTick, setBirthdayDismissTick] = useState(0);

  const upcomingBirthdays = useMemo(
    () => getUpcomingStaffBirthdays(staffMembers, currentUser, schools, 7),
    [staffMembers, currentUser, schools]
  );

  useEffect(() => {
    if (!currentUser || upcomingBirthdays.length === 0) return;
    notifyUpcomingBirthdaysOncePerDay(upcomingBirthdays, currentUser.id);
  }, [currentUser, upcomingBirthdays]);

  const showDashboardBirthdays = useMemo(() => {
    if (!currentUser || upcomingBirthdays.length === 0) return false;
    return !isBirthdayBannerDismissedToday(currentUser.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser, upcomingBirthdays, birthdayDismissTick]);

  // Feedback calculations
  const pendingFeedbackCount = useMemo(() => {
    return feedbacks.filter((f) => f.status === 'pending').length;
  }, [feedbacks]);

  // Financial Status Box School Filter
  // Senior can select 0 (all schools) or any specific school. Manager is restricted to their own school.
  const [selectedFinancialSchoolId, setSelectedFinancialSchoolId] = useState<number>(
    isSenior ? 0 : currentUser?.school_id || 1
  );

  // Debtors sorting & filtering state
  const [debtorSearchQuery, setDebtorSearchQuery] = useState('');
  const deferredDebtorSearchQuery = useDeferredValue(debtorSearchQuery);
  const [debtorSortBy, setDebtorSortBy] = useState<'debt_desc' | 'debt_asc' | 'name' | 'grade' | 'school'>('debt_desc');
  const [showAllDebtors, setShowAllDebtors] = useState(false);
  const [selectedDebtorGrade, setSelectedDebtorGrade] = useState('all');

  // Pending items for Senior Manager review
  const pendingReviewCount = useMemo(() => {
    return transactions.filter((t) => isManagerReviewQueueItem(t.review_status, t.kind)).length;
  }, [transactions]);

  // مدیر: تراکنش‌های ردشده‌ای که هنوز ندیده است؛ مدیر ارشد: چک‌های نیازمند تأیید
  const [rejectedSeenTick, setRejectedSeenTick] = useState(0);
  const unseenRejected = useMemo(() => {
    if (isSenior || !currentUser) return [];
    const seen = seenRejectedIds(currentUser.id);
    return myRejectedTransactions(transactions, currentUser).filter((t) => !seen.has(String(t.id)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [transactions, currentUser, isSenior, rejectedSeenTick]);
  const chequeAlertInfo = useMemo(() => (isSenior ? chequeAlerts(cheques) : null), [cheques, isSenior]);
  const chequeAlertTotal = chequeAlertInfo
    ? chequeAlertInfo.pendingReview.length + chequeAlertInfo.dueForCollection.length + chequeAlertInfo.notOnAccount.length
    : 0;

  const openAlertTransaction = (transactionId: number) => {
    setNavHint('transactions', `transaction:${transactionId}`);
    setCurrentScreen('transactions');
  };

  const openAlertCheque = (chequeId: number, tab: 'review' | 'collect') => {
    setNavHint('cheques', `${tab}:cheque:${chequeId}`);
    setCurrentScreen('cheques');
  };

  const handleOfflineExcelUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const ok = await loadOfflineExcel(file);
    if (ok) {
      setOfflineSuccessNotice('اطلاعات شیت با موفقیت از فایل اکسل در نرم‌افزار بارگذاری شد.');
    }
    e.target.value = '';
  };

  // Base scope for student data
  const baseStudents = useMemo(() => {
    if (isSenior) return students;
    return students.filter((s) => s.school_id === currentUser?.school_id);
  }, [students, isSenior, currentUser]);

  // Financial Box scoped data based on selectedFinancialSchoolId
  const financialStudents = useMemo(() => {
    if (selectedFinancialSchoolId === 0) return baseStudents;
    return baseStudents.filter((s) => s.school_id === selectedFinancialSchoolId);
  }, [baseStudents, selectedFinancialSchoolId]);

  const financialStudentIds = useMemo(() => new Set(financialStudents.map((s) => s.id)), [financialStudents]);

  const financialTxs = useMemo(() => {
    if (selectedFinancialSchoolId === 0) {
      return isSenior
        ? transactions
        : transactions.filter((t) => t.school_id === currentUser?.school_id || (t.student_id && financialStudentIds.has(t.student_id)));
    }
    return transactions.filter(
      (t) => t.school_id === selectedFinancialSchoolId || (t.student_id && financialStudentIds.has(t.student_id))
    );
  }, [transactions, selectedFinancialSchoolId, isSenior, currentUser, financialStudentIds]);

  // Aggregate metrics for Financial Status Box
  const financialMetrics = useMemo(() => {
    let totalTuitionAssigned = 0;
    let totalTuitionCollected = 0;
    let totalContributions = 0;
    let totalExpenses = 0;
    const expenseByCategory: Record<string, number> = {};

    financialTxs.forEach((t) => {
      if (t.review_status === 'rejected') return;
      if (t.kind === 'شهریه_بدهی') {
        totalTuitionAssigned += t.debit || 0;
      } else if (t.kind === 'شهریه') {
        totalTuitionCollected += t.credit || 0;
      } else if (t.kind === 'کمک به مجموعه') {
        totalContributions += t.credit || t.amount || 0;
      } else if (t.kind === 'هزینه') {
        const amt = t.debit || t.amount || 0;
        totalExpenses += amt;
        const expenseText = `${t.comment || ''} ${t.description || ''}`;
        const catName = expenseText.includes('پرداخت حق بیمه')
          ? 'بیمه کارکنان'
          : expenseText.includes('پرداخت حقوق')
          ? 'حقوق کارکنان'
          : t.expense_category_name || 'سایر هزینه‌ها';
        expenseByCategory[catName] = (expenseByCategory[catName] || 0) + amt;
      }
    });

    const totalOutstandingDebt = Math.max(0, totalTuitionAssigned - totalTuitionCollected);
    const collectionRate = totalTuitionAssigned > 0
      ? Math.min(100, Math.round((totalTuitionCollected / totalTuitionAssigned) * 100))
      : 100;

    const expenseCategoryData = Object.entries(expenseByCategory).map(([name, value]) => ({
      name,
      value,
      formatted: formatRial(value),
    }));

    // Bar comparison data
    const comparisonData = [
      { name: 'شهریه مصوب', amount: Math.round(totalTuitionAssigned / 1000000), color: '#3b82f6' },
      { name: 'وصولی', amount: Math.round(totalTuitionCollected / 1000000), color: '#10b981' },
      { name: 'کمک به مدرسه', amount: Math.round(totalContributions / 1000000), color: '#0d9488' },
      { name: 'مانده بدهی', amount: Math.round(totalOutstandingDebt / 1000000), color: '#f43f5e' },
      { name: 'کل هزینه‌ها', amount: Math.round(totalExpenses / 1000000), color: '#f59e0b' },
    ];

    return {
      totalTuitionAssigned,
      totalTuitionCollected,
      totalContributions,
      totalOutstandingDebt,
      totalExpenses,
      collectionRate,
      expenseCategoryData,
      comparisonData,
    };
  }, [financialTxs]);

  // Full Debtors calculation — always follow the school selected in the financial report.
  const debtorsList = useMemo(() => {
    const list = financialStudents
      .map((student) => {
        const balanceInfo = getStudentBalance(student.id);
        return {
          student,
          debt: balanceInfo.balance,
          paid: balanceInfo.credit,
          totalAssigned: balanceInfo.debt,
        };
      })
      .filter((item) => item.debt > 0);

    // Apply search with deferred query
    const filtered = list.filter((item) =>
      matchesStudentSearch(item.student, deferredDebtorSearchQuery)
    );

    // Apply sort
    filtered.sort((a, b) => {
      switch (debtorSortBy) {
        case 'debt_desc':
          return b.debt - a.debt;
        case 'debt_asc':
          return a.debt - b.debt;
        case 'name':
          return a.student.name.localeCompare(b.student.name, 'fa');
        case 'grade':
          return a.student.grade.localeCompare(b.student.grade, 'fa');
        case 'school':
          return (a.student.school_name || '').localeCompare(b.student.school_name || '', 'fa');
        default:
          return b.debt - a.debt;
      }
    });

    return filtered;
  }, [financialStudents, getStudentBalance, deferredDebtorSearchQuery, debtorSortBy]);

  const debtorGradeOptions = useMemo(
    () => Array.from(new Set(debtorsList.map((item) => item.student.grade).filter(Boolean)))
      .sort((a, b) => a.localeCompare(b, 'fa')),
    [debtorsList]
  );

  const gradeDebtorSummary = useMemo(() => {
    const summary = new Map<string, { count: number; debt: number }>();
    debtorsList.forEach(({ student, debt }) => {
      const grade = student.grade || 'بدون پایه';
      const current = summary.get(grade) || { count: 0, debt: 0 };
      current.count += 1;
      current.debt += debt;
      summary.set(grade, current);
    });
    return Array.from(summary.entries())
      .map(([grade, values]) => ({ grade, ...values }))
      .sort((a, b) => b.debt - a.debt);
  }, [debtorsList]);

  const gradeFilteredDebtors = selectedDebtorGrade === 'all'
    ? debtorsList
    : debtorsList.filter((item) => item.student.grade === selectedDebtorGrade);
  const displayedDebtors = showAllDebtors ? gradeFilteredDebtors : gradeFilteredDebtors.slice(0, 5);

  const menuItems = [
    { id: 'voice_tx', label: 'ثبت صوتی تراکنش', icon: Mic, color: 'text-purple-700', bg: 'bg-purple-100' },
    { id: 'students', label: 'دانش‌آموزان', icon: Users, color: 'text-blue-600', bg: 'bg-blue-50' },
    { id: 'tuition', label: 'دریافت شهریه', icon: CreditCard, color: 'text-emerald-600', bg: 'bg-emerald-50' },
    { id: 'finance_overview', label: 'گزارش مالی و بدهکاران', icon: TrendingUp, color: 'text-purple-600', bg: 'bg-purple-50' },
    { id: 'staff', label: 'معلمان و پرسنل', icon: GraduationCap, color: 'text-amber-600', bg: 'bg-amber-50' },
    { id: 'staff_sms', label: 'پیامک به پرسنل', icon: Cake, color: 'text-amber-700', bg: 'bg-amber-50' },
    { id: 'sms_reminders', label: 'سامانه پیامک شهریه', icon: MessageSquare, color: 'text-purple-600', bg: 'bg-purple-50' },
    { id: 'announcements', label: 'اطلاع‌رسانی به والدین', icon: Megaphone, color: 'text-amber-700', bg: 'bg-amber-50' },
    { id: 'cheque_list', label: 'لیست چک‌ها', icon: FileCheck, color: 'text-amber-600', bg: 'bg-amber-50' },
    { id: 'expenses', label: 'هزینه‌ها', icon: Receipt, color: 'text-purple-600', bg: 'bg-purple-50' },
    { id: 'transactions', label: 'تراکنش‌ها', icon: ArrowLeftRight, color: 'text-indigo-600', bg: 'bg-indigo-50' },
    { id: 'bank_todo', label: 'تراکنش‌های در انتظار اقدام', icon: Landmark, color: 'text-amber-700', bg: 'bg-amber-50' },
    { id: 'outbox', label: 'صف ارسال اطلاعات', icon: ArrowLeftRight, color: 'text-amber-700', bg: 'bg-amber-50' },
    { id: 'statement', label: 'گردش حساب', icon: BookOpen, color: 'text-teal-600', bg: 'bg-teal-50' },
    { id: 'claim', label: 'طلب تن‌خواه', icon: Wallet, color: 'text-rose-600', bg: 'bg-rose-50' },
    { id: 'activity', label: 'فعالیت‌ها', icon: ClipboardList, color: 'text-slate-600', bg: 'bg-slate-50' },
    { id: 'feedback_modal', label: 'انتقادات و پیشنهادات', icon: MessageSquarePlus, color: 'text-rose-600', bg: 'bg-rose-50' },
    { id: 'settings', label: 'تنظیمات', icon: Settings, color: 'text-gray-600', bg: 'bg-gray-100' },
  ];



  const seniorExtraItems = [
    { id: 'feedback', label: 'صندوق پیشنهادات', icon: MessageSquare, color: 'text-rose-600', bg: 'bg-rose-50' },
    { id: 'staff', label: 'حقوق و بیمه', icon: GraduationCap, color: 'text-purple-600', bg: 'bg-purple-50' },
    { id: 'cheques', label: 'تأیید چک صیادی', icon: FileCheck, color: 'text-rose-600', bg: 'bg-rose-50' },
    { id: 'bank', label: 'تطبیق بانک', icon: Landmark, color: 'text-emerald-600', bg: 'bg-emerald-50' },
    { id: 'bank_accounts', label: 'حساب‌های بانکی', icon: Landmark, color: 'text-emerald-700', bg: 'bg-emerald-50' },
    { id: 'managers', label: 'مدیران مدارس', icon: UserCog, color: 'text-indigo-600', bg: 'bg-indigo-50' },
    { id: 'schools', label: 'واحدهای آموزشی', icon: Building2, color: 'text-amber-600', bg: 'bg-amber-50' },
    { id: 'google_settings', label: 'تنظیمات گوگل', icon: Database, color: 'text-emerald-600', bg: 'bg-emerald-50' },
    { id: 'export', label: 'خروجی پارسیان', icon: FileSpreadsheet, color: 'text-teal-600', bg: 'bg-teal-50' },
    { id: 'messages', label: 'ارسال بخشنامه', icon: Megaphone, color: 'text-purple-600', bg: 'bg-purple-50' },
  ];

  return (
    <div className="max-w-4xl mx-auto px-3 sm:px-4 py-3 sm:py-4 space-y-3.5 sm:space-y-4">
      {overviewOnly && (
        <div className="bg-white rounded-2xl border border-[#e5dde8] p-3 flex items-center justify-between gap-3">
          <div><h2 className="font-black text-[#341648] text-base">گزارش مالی و بدهکاران</h2><p className="text-xs text-gray-500 mt-1">صورت وضعیت مالی، عملکرد و فهرست بدهکاران شهریه</p></div>
          <button onClick={() => setCurrentScreen('dashboard')} className="px-3 py-2 rounded-xl bg-purple-50 border border-purple-200 text-[#62205f] text-xs font-bold">بازگشت</button>
        </div>
      )}
      {!overviewOnly && (
      <>
      {/* 1. Header Banner: Exactly on ONE single line */}
      <div
        className="rounded-2xl px-4 py-3 text-white shadow-md relative overflow-hidden border border-amber-400/30 flex items-center justify-between gap-3"
        style={{
          background: 'linear-gradient(135deg, #2a0b33 0%, #4a1550 50%, #200827 100%)',
        }}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <img
            src="/app-logo.jpg"
            alt="لوگو"
            referrerPolicy="no-referrer"
            className="w-8 h-8 rounded-lg object-cover border border-amber-300/40 shrink-0 shadow-xs"
          />
          <h1 className="text-sm sm:text-base md:text-lg font-black font-neyrizi text-amber-100 tracking-wide truncate">
            مدرسة القرآن الکریم شهرضا
          </h1>
        </div>

        <div className="shrink-0 flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-400/20 border border-amber-300/30 text-amber-200 text-[11px] font-bold">
          <Sparkles className="w-3 h-3 text-amber-300" />
          <span>سیستم مالی</span>
        </div>
      </div>

      {/* 2. Compact Single-Line Greeting & Clock Bar */}
      <div
        className="rounded-2xl px-3.5 py-2 text-white shadow-sm flex flex-wrap items-center justify-between gap-2 text-xs"
        style={{
          background: `linear-gradient(135deg, ${accentColor} 0%, #341648 100%)`,
        }}
      >
        <div className="flex items-center gap-2">
          <span className="font-bold">
            خوش آمدید، {currentUser?.gender === 'female' ? 'سرکار خانم' : currentUser?.gender === 'male' ? 'جناب آقای' : ''}{currentUser?.gender ? ' ' : ''}{currentUser?.name || 'مدیر محترم'}
          </span>
          <span className="opacity-60 text-[10px]">|</span>
          <span className="text-[11px] text-purple-200">
            {currentUser?.school_name || (isSenior ? 'مدیریت ارشد مجموعه' : 'مدیر مرکز')}
          </span>
        </div>
        <DashboardClock />
      </div>

      {/* 3. Compact Google Sheets & Excel Connection Bar */}
      <div className={`rounded-2xl px-3.5 py-2.5 border shadow-2xs transition-all flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2 ${
        isConnectedToGoogleSheets
          ? 'bg-emerald-500/10 border-emerald-300/50'
          : 'bg-purple-500/5 border-purple-200/80'
      }`}>
        <div className="flex items-center gap-2.5 min-w-0">
          <div className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
            isConnectedToGoogleSheets ? 'bg-emerald-600 text-white' : 'bg-purple-700 text-white'
          }`}>
            <Database className="w-3.5 h-3.5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-xs font-bold text-[#341648]">
              <span className="truncate">
                {'همگام‌سازی داده'}
              </span>
              <span className={`text-[9px] px-1.5 py-0.2 rounded font-bold ${
                isConnectedToGoogleSheets ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
              }`}>
                {isConnectedToGoogleSheets ? 'متصل' : 'آفلاین'}
              </span>
            </div>
            {lastSyncTime && (
              <div className="text-[10px] text-gray-500">آخرین همگام‌سازی: {lastSyncTime}</div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 self-end sm:self-auto shrink-0">
          {/* Upload Excel Button */}
          <label className="px-2.5 py-1 rounded-lg bg-white hover:bg-gray-50 text-[#341648] border border-purple-200 text-[11px] font-bold flex items-center gap-1 shadow-2xs cursor-pointer active:scale-95 transition-all">
            <Upload className="w-3 h-3 text-emerald-600" />
            <span>بارگذاری اکسل</span>
            <input
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={handleOfflineExcelUpload}
              className="hidden"
            />
          </label>

          {isConnectedToGoogleSheets ? (
            <button
              type="button"
              onClick={() => syncWithGoogleSheets()}
              disabled={syncStatus === 'syncing'}
              className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold flex items-center gap-1.5 shadow-2xs active:scale-95 transition-all"
            >
              <RefreshCw className={`w-3 h-3 ${syncStatus === 'syncing' ? 'animate-spin' : ''}`} />
              <span>{syncStatus === 'syncing' ? `همگام‌سازی (${toPersianDigits(syncProgress)}٪)` : 'همگام‌سازی'}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => connectWithGoogle()}
              disabled={syncStatus === 'syncing'}
              className="px-2.5 py-1 rounded-lg bg-purple-700 hover:bg-purple-800 text-white text-[11px] font-bold flex items-center gap-1 shadow-2xs active:scale-95 transition-all"
            >
              <Cloud className="w-3 h-3" />
              <span>اتصال ابری</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setCurrentScreen('settings')}
            className="p-1 rounded-lg bg-white/80 hover:bg-white text-gray-700 text-xs border border-gray-200"
            title="تنظیمات"
          >
            <Settings className="w-3.5 h-3.5 text-gray-600" />
          </button>
        </div>
      </div>

      {/* Progress Bar inside Dashboard Sync Card when actively syncing */}
      {syncStatus === 'syncing' && (
        <div className="rounded-xl p-2.5 bg-amber-50/90 border border-amber-200/90 space-y-1.5 text-xs animate-in fade-in duration-200" dir="rtl">
          <div className="flex items-center justify-between text-[11px] text-amber-900 font-bold">
            <div className="flex items-center gap-1.5">
              <RefreshCw className="w-3 h-3 animate-spin text-amber-600 shrink-0" />
              <span>{syncStageText || 'در حال همگام‌سازی داده‌های ابری...'}</span>
            </div>
            <span className="font-mono tabular-nums text-xs font-black">{toPersianDigits(syncProgress)}٪</span>
          </div>
          <div className="w-full h-1.5 bg-amber-200/60 rounded-full overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-amber-500 via-purple-600 to-emerald-500 transition-all duration-300 ease-out rounded-full"
              style={{ width: `${Math.max(6, syncProgress)}%` }}
            />
          </div>
        </div>
      )}

      {(syncError || failedSyncItems.length > 0 || pendingSyncCount > 0) && (
        <section
          className={`rounded-3xl border p-4 space-y-3 shadow-xs ${failedSyncItems.length > 0 || syncError ? 'border-rose-200 bg-gradient-to-br from-rose-50 to-white' : 'border-amber-200 bg-amber-50/60'}`}
          dir="rtl"
        >
          <div className="flex items-center justify-between gap-2">
            <div className={`flex items-center gap-2 font-black text-xs sm:text-sm ${failedSyncItems.length > 0 || syncError ? 'text-rose-900' : 'text-amber-900'}`}>
              <span className={`w-8 h-8 rounded-xl flex items-center justify-center ${failedSyncItems.length > 0 || syncError ? 'bg-rose-100' : 'bg-amber-100'}`}>
                <AlertCircle className="w-4 h-4 shrink-0" />
              </span>
              <span>
                {failedSyncItems.length > 0
                  ? `${failedSyncItems.length.toLocaleString('fa-IR')} مورد در گوگل‌شیت ثبت نشد`
                  : syncError
                  ? 'خطا در همگام‌سازی'
                  : `${pendingSyncCount.toLocaleString('fa-IR')} تغییر در صف ارسال`}
              </span>
            </div>
            {failedSyncItems.length > 0 && (
              <button type="button" onClick={retryFailedSync} className="rounded-xl bg-rose-700 hover:bg-rose-800 px-3 py-1.5 text-[11px] font-bold text-white active:scale-95 transition-all">تلاش مجدد برای همه</button>
            )}
          </div>

          {syncError && (
            <div className="rounded-2xl border border-rose-200 bg-white p-3 space-y-2.5">
              <button type="button" onClick={() => setCurrentScreen('settings')} className="w-full text-right text-[11px] text-rose-800 font-semibold">
                {syncError}
                <span className="block mt-1 text-[10px] font-black underline decoration-dotted">بررسی در تنظیمات ←</span>
              </button>
              {isOfflineSession && (
                <button
                  type="button"
                  onClick={() => {
                    setReauthError('');
                    setReauthPassword('');
                    setReauthOpen(true);
                  }}
                  className="rounded-xl px-3.5 py-2 text-[11px] font-bold text-white shadow-2xs active:scale-95 transition-all"
                  style={{ backgroundColor: accentColor }}
                >
                  تأیید و اتصال آنلاین
                </button>
              )}
            </div>
          )}

          {pendingSyncCount > 0 && failedSyncItems.length === 0 && !syncError && (
            <p className="text-[11px] leading-6 text-amber-900">این تغییرها روی دستگاه ذخیره شده‌اند و با اتصال به اینترنت خودکار به گوگل‌شیت می‌روند.</p>
          )}

          {failedSyncItems.length > 0 && (
            <div className="space-y-2">
              {failedSyncItems.slice(0, 6).map((item) => {
                const info = describeFailedItem(item, { students, schools, transactions, bankTransactions, cheques });
                return (
                  <div key={item.key} className="rounded-2xl bg-white border border-rose-100 p-3 flex items-center justify-between gap-2">
                    <button type="button" onClick={() => setOpenFailedKey(item.key)} className="min-w-0 flex-1 text-right">
                      <span className="block text-[12px] font-black text-rose-900">{item.label}{info.summary ? ` — ${info.summary}` : ''}{item.needs_review ? ' — نتیجه نامطمئن؛ بررسی دستی لازم' : ''}</span>
                      {item.error && <span className="block mt-0.5 text-[10px] text-rose-700 break-words">{item.error}</span>}
                      <span className="block mt-1 text-[10px] font-black text-purple-800">مشاهده رکورد و چاره‌جویی ←</span>
                    </button>
                    <button type="button" disabled={item.needs_review} onClick={() => dismissFailedSync(item.key)} className="shrink-0 rounded-lg px-2.5 py-1 text-[10px] font-bold text-gray-600 border border-gray-200 hover:bg-gray-50 disabled:opacity-40" title={item.needs_review ? 'نتیجه باید در شیت بررسی شود' : undefined}>{item.needs_review ? 'بررسی' : 'حذف'}</button>
                  </div>
                );
              })}
              {failedSyncItems.length > 6 && (
                <p className="text-[10px] text-rose-800 text-center">و {(failedSyncItems.length - 6).toLocaleString('fa-IR')} مورد دیگر (در تنظیمات همگام‌سازی)</p>
              )}
            </div>
          )}
        </section>
      )}
      {openFailed && <FailedSyncDialog item={openFailed} onClose={() => setOpenFailedKey(null)} />}
      {reauthOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4" onClick={() => !reauthBusy && setReauthOpen(false)}>
          <div className="bg-white rounded-3xl max-w-sm w-full p-5 shadow-2xl border border-[#e5dde8] space-y-4" onClick={(e) => e.stopPropagation()} dir="rtl">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="w-9 h-9 rounded-xl bg-purple-50 text-[#62205f] flex items-center justify-center">
                  <Lock className="w-4 h-4" />
                </span>
                <div>
                  <h3 className="text-sm font-black text-[#341648]">اتصال و همگام‌سازی آنلاین</h3>
                  <p className="text-[11px] text-gray-500">حساب: {currentUser?.name}</p>
                </div>
              </div>
              <button type="button" onClick={() => !reauthBusy && setReauthOpen(false)} className="text-gray-400 hover:text-gray-600 p-1">
                <X className="w-4 h-4" />
              </button>
            </div>

            {reauthError && (
              <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
                {reauthError}
              </div>
            )}

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (reauthBusy || !reauthPassword) return;
                setReauthBusy(true);
                setReauthError('');
                const res = await reauthenticateOnline(reauthPassword);
                setReauthBusy(false);
                if (res.success) {
                  setReauthOpen(false);
                  setReauthPassword('');
                } else {
                  setReauthError(res.error || 'تأیید ورود آنلاین انجام نشد.');
                }
              }}
              className="space-y-3"
            >
              <div>
                <label className="block text-xs font-bold text-[#341648] mb-1">رمز عبور خود را وارد کنید</label>
                <input
                  type="password"
                  value={reauthPassword}
                  onChange={(e) => setReauthPassword(e.target.value)}
                  disabled={reauthBusy}
                  placeholder="••••••••"
                  className="w-full px-3.5 py-2.5 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-sm font-mono focus:outline-hidden focus:border-[#62205f]"
                  dir="ltr"
                  autoFocus
                />
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setReauthOpen(false)}
                  disabled={reauthBusy}
                  className="flex-1 py-2.5 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-bold"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  disabled={reauthBusy || !reauthPassword}
                  className="flex-1 py-2.5 rounded-xl text-white text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-60"
                  style={{ backgroundColor: accentColor }}
                >
                  {reauthBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                  <span>{reauthBusy ? 'در حال اتصال...' : 'تأیید و ارسال صف'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {offlineSuccessNotice && (
        <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-800 text-xs font-semibold flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{offlineSuccessNotice}</span>
          </div>
          <button onClick={() => setOfflineSuccessNotice(null)} className="text-emerald-700 p-1">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Senior Review Pending Notification Banner */}
      {isSenior && pendingReviewCount > 0 && (
        <div className="p-3 bg-gradient-to-r from-amber-50 via-orange-50 to-amber-50 border-2 border-amber-400 rounded-2xl text-amber-950 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-xs">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0 shadow-xs">
              <AlertCircle className="w-5 h-5" />
            </div>
            <div>
              <div className="text-xs sm:text-sm font-black flex items-center gap-1.5 text-amber-950">
                <span>{pendingReviewCount.toLocaleString('fa-IR')} تراکنش یا درخواست حذف نیازمند اقدام شماست</span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-600 text-white animate-pulse">
                  نیاز به اقدام
                </span>
              </div>
              <p className="text-[11px] text-amber-800 mt-0.5">
                دربارهٔ تأیید تراکنش‌های جدید یا درخواست‌های حذف تصمیم بگیرید.
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {transactions.filter((t) => isManagerReviewQueueItem(t.review_status, t.kind)).slice(0, 8).map((t) => (
                  <button key={t.id} type="button" onClick={() => openAlertTransaction(t.id)} className="rounded-lg border border-amber-300 bg-white/80 px-2 py-1 text-[10px] font-bold text-amber-900 hover:bg-amber-100">
                    {t.review_status === 'delete_pending' ? 'درخواست حذف · ' : ''}سند #{t.id} · {t.student_name || t.expense_category_name || t.description || 'تراکنش'} · {formatRial(t.amount || t.debit || t.credit || 0)} ریال
                    <span className="mr-1 underline">مشاهده ←</span>
                  </button>
                ))}
                {pendingReviewCount > 8 && <span className="self-center text-[10px] text-amber-800">و { (pendingReviewCount - 8).toLocaleString('fa-IR')} مورد دیگر</span>}
              </div>
            </div>
          </div>
          <button
            onClick={() => {
              setNavHint('transactions', 'needs_action');
              setCurrentScreen('transactions');
            }}
            className="w-full sm:w-auto px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-black shadow-sm active:scale-95 transition-all flex items-center justify-center gap-1.5 shrink-0"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>مشاهده و بررسی ({pendingReviewCount.toLocaleString('fa-IR')})</span>
          </button>
        </div>
      )}

      {/* Rejected transactions alert for the registering manager */}
      {!isSenior && unseenRejected.length > 0 && (
        <div className="p-3 bg-gradient-to-r from-rose-50 via-red-50 to-rose-50 border-2 border-rose-400 rounded-2xl text-rose-950 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-xs">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-rose-600 text-white flex items-center justify-center shrink-0 shadow-xs">
              <AlertCircle className="w-5 h-5" />
            </div>
            <div>
              <div className="text-xs sm:text-sm font-black flex items-center gap-1.5 flex-wrap">
                <span>{unseenRejected.length.toLocaleString('fa-IR')} تراکنش یا هزینهٔ ثبت‌شدهٔ شما توسط مدیریت ارشد رد شد</span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-600 text-white animate-pulse">نیاز به اصلاح</span>
              </div>
              <p className="text-[11px] text-rose-800 mt-0.5">
                {unseenRejected[0].rejection_reason ? `دلیل رد (آخرین مورد): ${unseenRejected[0].rejection_reason}` : 'برای دیدن دلیل رد و اصلاح یا ثبت مجدد، وارد فهرست رد‌شده‌ها شوید.'}
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {unseenRejected.slice(0, 8).map((t) => (
                  <button key={t.id} type="button" onClick={() => {
                    if (currentUser) markRejectedSeen(currentUser.id, [t.id]);
                    openAlertTransaction(t.id);
                  }} className="rounded-lg border border-rose-300 bg-white/80 px-2 py-1 text-[10px] font-bold text-rose-900 hover:bg-rose-100">
                    سند #{t.id} · {t.student_name || t.expense_category_name || t.description || 'تراکنش'} · مشاهده دلیل رد ←
                  </button>
                ))}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 w-full sm:w-auto">
            <button
              onClick={() => {
                if (currentUser) markRejectedSeen(currentUser.id, unseenRejected.map((t) => t.id));
                setNavHint('transactions', 'rejected');
                setRejectedSeenTick((n) => n + 1);
                setCurrentScreen('transactions');
              }}
              className="flex-1 sm:flex-none px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black shadow-sm active:scale-95 transition-all"
            >
              مشاهده ردشده‌ها ({unseenRejected.length.toLocaleString('fa-IR')})
            </button>
            <button
              onClick={() => { if (currentUser) markRejectedSeen(currentUser.id, unseenRejected.map((t) => t.id)); setRejectedSeenTick((n) => n + 1); }}
              className="p-2 rounded-xl text-rose-700 hover:bg-rose-100"
              aria-label="بستن هشدار"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Cheque approvals / collection confirmations for the senior manager */}
      {isSenior && chequeAlertInfo && chequeAlertTotal > 0 && (
        <div className="p-3 bg-gradient-to-r from-sky-50 via-indigo-50 to-sky-50 border-2 border-sky-400 rounded-2xl text-sky-950 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-xs">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-sky-600 text-white flex items-center justify-center shrink-0 shadow-xs">
              <AlertCircle className="w-5 h-5" />
            </div>
            <div>
              <div className="text-xs sm:text-sm font-black flex items-center gap-1.5 flex-wrap">
                <span>چک‌های نیازمند اقدام شما</span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-600 text-white animate-pulse">نیاز به اقدام</span>
              </div>
              <ul className="text-[11px] text-sky-900 mt-0.5 space-y-0.5">
                {chequeAlertInfo.pendingReview.length > 0 && <li>{chequeAlertInfo.pendingReview.length.toLocaleString('fa-IR')} چک در انتظار تأیید</li>}
                {chequeAlertInfo.dueForCollection.length > 0 && <li>{chequeAlertInfo.dueForCollection.length.toLocaleString('fa-IR')} چک سرحساب‌شده به سررسید رسیده؛ منتظر تأیید وصول یا عدم وصول</li>}
                {chequeAlertInfo.notOnAccount.length > 0 && <li>{chequeAlertInfo.notOnAccount.length.toLocaleString('fa-IR')} چک تأییدشدهٔ سررسیدرسیده هنوز سرحساب نشده</li>}
              </ul>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {chequeAlertInfo.pendingReview.slice(0, 6).map((c) => (
                  <button key={c.id} type="button" onClick={() => openAlertCheque(c.id, 'review')} className="rounded-lg border border-sky-300 bg-white/80 px-2 py-1 text-[10px] font-bold text-sky-900 hover:bg-sky-100">
                    {c.student_name} · چک #{c.id} · بررسی ←
                  </button>
                ))}
                {chequeAlertInfo.dueForCollection.slice(0, 6).map((c) => (
                  <button key={c.id} type="button" onClick={() => openAlertCheque(c.id, 'collect')} className="rounded-lg border border-sky-300 bg-white/80 px-2 py-1 text-[10px] font-bold text-sky-900 hover:bg-sky-100">
                    {c.student_name} · چک #{c.id} · تأیید وصول ←
                  </button>
                ))}
                {chequeAlertInfo.notOnAccount.slice(0, 6).map((c) => (
                  <button key={c.id} type="button" onClick={() => openAlertCheque(c.id, 'collect')} className="rounded-lg border border-sky-300 bg-white/80 px-2 py-1 text-[10px] font-bold text-sky-900 hover:bg-sky-100">
                    {c.student_name} · چک #{c.id} · سرحساب‌کردن ←
                  </button>
                ))}
              </div>
            </div>
          </div>
          <button
            onClick={() => {
              // اول تأیید چک‌های ثبت‌شده، وگرنه تب «وصول»
              if (chequeAlertInfo.pendingReview.length > 0) setNavHint('cheques', 'review');
              else setNavHint('cheques', 'collect');
              setCurrentScreen('cheques');
            }}
            className="w-full sm:w-auto px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-black shadow-sm active:scale-95 transition-all shrink-0"
          >
            بررسی چک‌ها ({chequeAlertTotal.toLocaleString('fa-IR')})
          </button>
        </div>
      )}

      {/* Pending Manager Feedbacks for Senior Manager */}
      {isSenior && pendingFeedbackCount > 0 && (
        <div className="p-3 bg-gradient-to-r from-purple-50 via-indigo-50 to-purple-50 border-2 border-purple-300 rounded-2xl text-purple-950 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-xs">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-purple-600 text-white flex items-center justify-center shrink-0 shadow-xs">
              <MessageSquare className="w-5 h-5" />
            </div>
            <div>
              <div className="text-xs sm:text-sm font-black flex items-center gap-1.5 text-purple-950">
                <span>{pendingFeedbackCount.toLocaleString('fa-IR')} باگ و پیشنهاد جدید از مدیران مدارس</span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-700 text-white">
                  صندوق نظرات
                </span>
              </div>
              <p className="text-[11px] text-purple-800 mt-0.5">
                همکاران مدارس گزارش‌ها، انتقادات یا پیشنهادات جدیدی ارسال کرده‌اند که نیاز به بررسی و پاسخ دارد.
              </p>
            </div>
          </div>
          <button
            onClick={() => {
              playClickSound();
              setCurrentScreen('feedback');
            }}
            className="w-full sm:w-auto px-4 py-2 rounded-xl bg-purple-700 hover:bg-purple-800 text-white text-xs font-black shadow-sm active:scale-95 transition-all flex items-center justify-center gap-1.5 shrink-0"
          >
            <MessageSquare className="w-4 h-4" />
            <span>مشاهده صندوق بازخوردها</span>
          </button>
        </div>
      )}

      {showDashboardBirthdays && (
        <section className="rounded-3xl bg-white border border-amber-200 p-4 shadow-xs space-y-3" dir="rtl">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-2xl bg-amber-50 border border-amber-200/80 text-amber-700 flex items-center justify-center shrink-0">
                <Cake className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h3 className="text-xs sm:text-sm font-black text-[#341648] truncate">
                  یادآوری تولد همکاران ({toPersianDigits(upcomingBirthdays.length)} نفر در ۷ روز آینده)
                </h3>
                <p className="text-[11px] text-gray-500 mt-0.5 truncate">
                  ارسال پیامک تبریک تولد یا مناسبت‌های دیگر با نام همکار
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-auto">
              {upcomingBirthdays.some((b) => b.hasValidPhone) && (
                <button
                  type="button"
                  onClick={() => {
                    playClickSound();
                    setStaffSmsModal({
                      open: true,
                      templateId: 'birthday_warm',
                      staffIds: upcomingBirthdays.filter((b) => b.hasValidPhone).map((b) => b.staff.id),
                      audience: 'birthdays_week',
                    });
                  }}
                  className="px-3 py-2 rounded-xl text-white text-xs font-bold flex items-center gap-1.5 shadow-2xs active:scale-95 transition-all whitespace-nowrap"
                  style={{ backgroundColor: accentColor }}
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>تبریک به همه</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  if (currentUser) dismissBirthdayBannerToday(currentUser.id);
                  setBirthdayDismissTick((n) => n + 1);
                }}
                className="p-2 rounded-xl text-gray-400 hover:text-gray-700 hover:bg-gray-100"
                title="مخفی کردن تا فردا"
                aria-label="بستن یادآوری تولد امروز"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="divide-y divide-gray-100 rounded-2xl border border-[#ede5ef] bg-[#fcfaff] overflow-hidden">
            {upcomingBirthdays.slice(0, 6).map((item) => {
              const greeted = wasStaffGreetedRecently(item.staff, smsLogs, 10);
              const schoolNames = getStaffSchoolNames(item.staff, schools).join('، ');
              return (
                <div
                  key={item.staff.id}
                  className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {item.staff.photo_url ? (
                      <div className="w-9 h-9 rounded-xl overflow-hidden border border-[#e5dde8] bg-white shrink-0">
                        <AttachmentImg
                          src={item.staff.photo_url}
                          alt={item.staff.name}
                          className="w-full h-full object-cover"
                        />
                      </div>
                    ) : (
                      <div className="w-9 h-9 rounded-xl bg-white border border-[#e5dde8] text-[#62205f] flex items-center justify-center shrink-0">
                        <UserIcon className="w-4 h-4" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="font-bold text-[#341648] truncate">{item.staff.name}</div>
                      <div className="text-[11px] text-gray-500 mt-0.5 truncate">
                        {formatBirthdayCountdownLabel(item.daysUntil)} · {item.jalaliDateLabel} · {item.staff.role_title} · {schoolNames}
                        {greeted ? ' · تبریک ارسال شد' : ''}
                      </div>
                    </div>
                  </div>

                  {item.hasValidPhone ? (
                    <button
                      type="button"
                      onClick={() => {
                        playClickSound();
                        setStaffSmsModal({
                          open: true,
                          templateId: 'birthday_warm',
                          staffIds: [item.staff.id],
                          audience: 'birthdays_week',
                        });
                      }}
                      className="px-3 py-1.5 rounded-xl bg-white border border-purple-200 hover:bg-purple-50 text-[#62205f] text-[11px] font-bold shrink-0 whitespace-nowrap"
                    >
                      {greeted ? 'ارسال مجدد' : 'ارسال تبریک'}
                    </button>
                  ) : (
                    <span className="text-[10px] text-rose-600 font-semibold shrink-0 whitespace-nowrap">
                      بدون موبایل معتبر
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 4. Compact Quick Access Menu Grid (Less Scrolling) */}
      <div>
        <div className="text-xs font-bold text-[#341648] mb-2 flex items-center justify-between">
          <span>دسترسی سریع</span>
          <span className="text-[11px] text-gray-400 font-normal">بخش‌های پرکاربرد</span>
        </div>
        <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 gap-2 sm:gap-2.5">
          {menuItems.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                onClick={() => {
                  playClickSound();
                  if (item.id === 'voice_tx') {
                    setIsVoiceModalOpen(true);
                  } else if (item.id === 'feedback_modal') {
                    setFeedbackModalDefaultTab('new');
                    setIsFeedbackModalOpen(true);
                  } else if (item.id === 'staff_sms') {
                    setStaffSmsModal({
                      open: true,
                      templateId: upcomingBirthdays.length > 0 ? 'birthday_warm' : 'eid_nowruz',
                      audience: 'all',
                    });
                  } else {
                    setCurrentScreen(item.id as ScreenType);
                  }
                }}
                className="flex flex-col items-center justify-center p-2.5 rounded-2xl bg-white border border-[#e5dde8] hover:border-[#62205f] hover:shadow-xs active:scale-95 transition-all text-center min-h-[78px] group"
              >
                <div className={`w-8 h-8 rounded-xl ${item.bg} flex items-center justify-center mb-1 group-hover:scale-105 transition-transform`}>
                  <Icon className={`w-4 h-4 ${item.color}`} />
                </div>
                <span className="text-[11px] font-bold text-[#341648] leading-tight line-clamp-1">
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      </>
      )}

      {overviewOnly && (
      <>
      {/* 5. Dedicated Comprehensive School Financial Status Box */}
      <div className="bg-white rounded-3xl p-4 sm:p-5 border border-[#e5dde8] shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3 border-b border-[#f2eaf3] gap-2">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-purple-100 flex items-center justify-center text-[#62205f]">
              <TrendingUp className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-black text-[#341648]">
                صورت وضعیت مالی و عملکرد {isSenior && selectedFinancialSchoolId === 0 ? 'کل مجموعه مدارس' : ''}
              </h3>
              <p className="text-[11px] text-gray-400">
                گزارش تفکیکی درآمدها، وصولی‌ها، بدهی‌ها و هزینه‌های عملیاتی
              </p>
            </div>
          </div>

          {/* Senior School Selector / Filter */}
          {isSenior ? (
            <div className="flex items-center gap-1.5 self-start sm:self-auto">
              <span className="text-xs text-gray-500 font-bold shrink-0">مرکز:</span>
              <SchoolSelect schools={schools} value={selectedFinancialSchoolId} onChange={(value) => setSelectedFinancialSchoolId(Number(value))} className="px-2.5 py-1.5 rounded-xl border border-gray-200 bg-[#fcfaff] text-xs font-bold text-[#341648] focus:border-[#62205f] outline-hidden" includeAll allValue={0} allLabel={`همه مراکز و مهدها (کل مجموعه)`} />
            </div>
          ) : (
            <div className="text-xs px-2.5 py-1 bg-purple-50 text-[#62205f] rounded-lg font-bold border border-purple-200">
              {currentUser?.school_name}
            </div>
          )}
        </div>

        {/* 5 Financial Metric Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 sm:gap-3">
          <div className="bg-[#fcfaff] p-3 rounded-2xl border border-[#ede5ef]">
            <div className="text-[11px] text-gray-500 font-medium">شهریه مصوب</div>
            <div className="text-sm sm:text-base font-black text-[#341648] mt-0.5 font-mono">
              {formatRial(financialMetrics.totalTuitionAssigned)}
            </div>
            <div className="text-[10px] text-gray-400 mt-0.5">ریال</div>
          </div>

          <div className="bg-emerald-50/60 p-3 rounded-2xl border border-emerald-200/60">
            <div className="text-[11px] text-emerald-800 font-medium">وصولی کل شهریه</div>
            <div className="text-sm sm:text-base font-black text-emerald-700 mt-0.5 font-mono">
              {formatRial(financialMetrics.totalTuitionCollected)}
            </div>
            <div className="text-[10px] text-emerald-600 mt-0.5">
              {financialMetrics.collectionRate}٪ وصول شده
            </div>
          </div>

          <div className="bg-teal-50/70 p-3 rounded-2xl border border-teal-200/70">
            <div className="text-[11px] text-teal-800 font-medium">کمک به مجموعه</div>
            <div className="text-sm sm:text-base font-black text-teal-700 mt-0.5 font-mono">
              {formatRial(financialMetrics.totalContributions)}
            </div>
            <div className="text-[10px] text-teal-600 mt-0.5">هدایا و مشارکت‌ها</div>
          </div>

          <div className="bg-rose-50/60 p-3 rounded-2xl border border-rose-200/60">
            <div className="text-[11px] text-rose-800 font-medium">مانده بدهی معوقه</div>
            <div className="text-sm sm:text-base font-black text-rose-700 mt-0.5 font-mono">
              {formatRial(financialMetrics.totalOutstandingDebt)}
            </div>
            <div className="text-[10px] text-rose-600 mt-0.5">مطالبات از اولیا</div>
          </div>

          <div className="bg-amber-50/60 p-3 rounded-2xl border border-amber-200/60 col-span-2 sm:col-span-1">
            <div className="text-[11px] text-amber-900 font-medium">جمع کل هزینه‌ها</div>
            <div className="text-sm sm:text-base font-black text-amber-800 mt-0.5 font-mono">
              {formatRial(financialMetrics.totalExpenses)}
            </div>
            <div className="text-[10px] text-amber-700 mt-0.5">عملیاتی و تن‌خواه</div>
          </div>
        </div>

        {/* Collection Rate Progress Bar */}
        <div className="space-y-1">
          <div className="flex justify-between text-xs text-gray-600 font-medium">
            <span>درصد وصول شهریه‌های مصوب:</span>
            <span className="font-mono font-bold text-emerald-700">{financialMetrics.collectionRate}٪</span>
          </div>
          <div className="w-full bg-gray-200 rounded-full h-2.5 overflow-hidden">
            <div
              className="bg-emerald-600 h-2.5 rounded-full transition-all duration-500"
              style={{ width: `${financialMetrics.collectionRate}%` }}
            />
          </div>
        </div>

        {/* Charts & Expense Breakdown Sub-grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
          {/* Comparison Bar Chart */}
          <div className="bg-[#fcfaff] p-3 rounded-2xl border border-[#ede5ef] space-y-2">
            <div className="text-xs font-bold text-[#341648] flex items-center justify-between">
              <span>مقایسه وضعیت مالی (میلیون ریال)</span>
            </div>
            <div className="h-44 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={financialMetrics.comparisonData} margin={{ top: 10, right: 10, left: -20, bottom: 18 }}>
                  <XAxis dataKey="name" interval={0} height={58} angle={-25} textAnchor="end" tick={{ fontSize: 10 }} />
                  <YAxis tick={{ fontSize: 10 }} />
                  <Tooltip
                    formatter={(val: any) => [`${formatRial(Number(val) * 1000000)} ریال`, 'مبلغ']}
                    contentStyle={{ borderRadius: '12px', fontSize: '11px', textAlign: 'right', direction: 'rtl' }}
                  />
                  <Bar dataKey="amount" radius={[6, 6, 0, 0]}>
                    {financialMetrics.comparisonData.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={entry.color} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Expense Categories Breakdown */}
          <div className="bg-[#fcfaff] p-3 rounded-2xl border border-[#ede5ef] space-y-2 flex flex-col justify-between">
            <div className="text-xs font-bold text-[#341648] flex items-center justify-between">
              <span>تفکیک هزینه‌ها به سرفصل‌ها</span>
              <span className="text-[11px] text-gray-400 font-normal">
                {financialMetrics.expenseCategoryData.length} سرفصل هزینه
              </span>
            </div>

            {financialMetrics.expenseCategoryData.length === 0 ? (
              <div className="p-6 text-center text-xs text-gray-400">
                هزینه‌ای برای این مرکز ثبت نشده است.
              </div>
            ) : (
              <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
                {financialMetrics.expenseCategoryData.map((cat, idx) => {
                  const percent = financialMetrics.totalExpenses > 0
                    ? Math.round((cat.value / financialMetrics.totalExpenses) * 100)
                    : 0;
                  return (
                    <div key={idx} className="flex items-center justify-between p-1.5 rounded-lg bg-white border border-gray-100 text-[11px]">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: CHART_COLORS[idx % CHART_COLORS.length] }}
                        />
                        <span className="truncate text-gray-800 font-medium">{cat.name}</span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0 font-mono">
                        <span className="text-gray-500 text-[10px]">({percent}٪)</span>
                        <span className="font-bold text-amber-900">{cat.formatted}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      </>
      )}

      {overviewOnly && isSenior && selectedFinancialSchoolId === 0 && (
        <div className="bg-white rounded-3xl p-4 sm:p-5 border border-[#e5dde8] shadow-xs space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-black text-[#341648]">مقایسه عملکرد مالی مدارس</h3>
              <p className="text-[11px] text-gray-400 mt-1">مقایسه وصول شهریه، بدهی و هزینه‌ها در تمام واحدهای آموزشی</p>
            </div>
            <span className="text-[10px] font-bold text-purple-700 bg-purple-50 rounded-lg px-2 py-1">مدیریت ارشد</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-xs text-right">
              <thead><tr className="text-gray-500 border-b border-gray-100">
                <th className="py-2 px-2 font-bold">مدرسه</th><th className="py-2 px-2 font-bold">شهریه مصوب</th><th className="py-2 px-2 font-bold">وصولی</th><th className="py-2 px-2 font-bold">کمک به مجموعه</th><th className="py-2 px-2 font-bold">درصد وصول</th><th className="py-2 px-2 font-bold">مانده بدهی</th><th className="py-2 px-2 font-bold">هزینه‌ها</th>
              </tr></thead>
              <tbody>
                {schools.filter((school) => school.active).map((school) => {
                  const schoolTransactions = transactions.filter((t) => t.school_id === school.id && t.review_status !== 'rejected');
                  const assigned = schoolTransactions.filter((t) => t.kind === 'شهریه_بدهی').reduce((sum, t) => sum + (t.debit || 0), 0);
                  const collected = schoolTransactions.filter((t) => t.kind === 'شهریه').reduce((sum, t) => sum + (t.credit || 0), 0);
                  const contributions = schoolTransactions.filter((t) => t.kind === 'کمک به مجموعه').reduce((sum, t) => sum + (t.credit || t.amount || 0), 0);
                  const expenses = schoolTransactions.filter((t) => t.kind === 'هزینه').reduce((sum, t) => sum + (t.debit || t.amount || 0), 0);
                  const outstanding = students.filter((student) => student.school_id === school.id)
                    .reduce((sum, student) => sum + Math.max(0, getStudentBalance(student.id).balance), 0);
                  const rate = assigned > 0 ? Math.min(100, Math.round((collected / assigned) * 100)) : 100;
                  return <tr key={school.id} className="border-b border-gray-50 last:border-0">
                    <td className="py-2.5 px-2 font-bold text-[#341648]">{school.name}</td>
                    <td className="py-2.5 px-2 font-mono">{formatRial(assigned)}</td>
                    <td className="py-2.5 px-2 font-mono text-emerald-700">{formatRial(collected)}</td>
                    <td className="py-2.5 px-2 font-mono text-teal-700">{formatRial(contributions)}</td>
                    <td className="py-2.5 px-2"><span className={rate < 50 ? 'text-rose-700 font-bold' : 'text-emerald-700 font-bold'}>{toPersianDigits(rate)}٪</span></td>
                    <td className="py-2.5 px-2 font-mono text-rose-700">{formatRial(outstanding)}</td>
                    <td className="py-2.5 px-2 font-mono">{formatRial(expenses)}</td>
                  </tr>;
                })}
                {(() => {
                  const headquartersContribs = transactions
                    .filter((t) => t.kind === 'کمک به مجموعه' && Number(t.school_id || 0) === 0 && t.review_status !== 'rejected')
                    .reduce((sum, t) => sum + (t.credit || t.amount || 0), 0);
                  if (headquartersContribs <= 0) return null;
                  return (
                    <tr className="bg-teal-50/50 border-t border-teal-200">
                      <td className="py-2.5 px-2 font-bold text-teal-900">کل مجموعه (ستاد / مشترک)</td>
                      <td className="py-2.5 px-2 font-mono text-gray-400">—</td>
                      <td className="py-2.5 px-2 font-mono text-gray-400">—</td>
                      <td className="py-2.5 px-2 font-mono font-bold text-teal-800">{formatRial(headquartersContribs)}</td>
                      <td className="py-2.5 px-2 text-gray-400">—</td>
                      <td className="py-2.5 px-2 font-mono text-gray-400">—</td>
                      <td className="py-2.5 px-2 font-mono text-gray-400">—</td>
                    </tr>
                  );
                })()}
              </tbody>
            </table>
          </div>
          <p className="text-[10px] text-gray-400">درصد وصول از نسبت وصولی به شهریه مصوب محاسبه می‌شود؛ مانده بدهی بر اساس مانده حساب دانش‌آموزان است.</p>
        </div>
      )}

      {overviewOnly && (
      <>
      {/* Tuition collection trend belongs with financial reports and debtors */}
      <TuitionMonthlyChart transactions={financialTxs} accentColor={accentColor} />

      {/* 6. Sortable Full Debtors List Section */}
      <div className="bg-white rounded-3xl p-4 sm:p-5 border border-[#e5dde8] shadow-xs space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-2 border-b border-[#f2eaf3] gap-2">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-rose-50 flex items-center justify-center text-rose-600">
              <AlertCircle className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm sm:text-base font-black text-[#341648]">لیست بدهکاران شهریه</h3>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 font-bold">
                  {gradeFilteredDebtors.length} دانش‌آموز بدهکار
                </span>
              </div>
              <p className="text-[11px] text-gray-400">
                پیگیری مطالبات اولیا و ثبت پرداخت شهریه
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select value={selectedDebtorGrade} onChange={(e) => setSelectedDebtorGrade(e.target.value)} className="px-2 py-1.5 rounded-xl border border-gray-200 bg-[#fcfaff] text-xs font-bold text-[#341648]" aria-label="فیلتر پایه تحصیلی بدهکاران">
              <option value="all">همه پایه‌ها</option>
              {debtorGradeOptions.map((grade) => <option key={grade} value={grade}>پایه {grade}</option>)}
            </select>
            {/* Sort Selector */}
            <div className="flex items-center gap-1 bg-[#fcfaff] px-2 py-1 rounded-xl border border-gray-200 text-xs">
              <ArrowUpDown className="w-3.5 h-3.5 text-gray-500" />
              <select
                value={debtorSortBy}
                onChange={(e) => setDebtorSortBy(e.target.value as any)}
                className="bg-transparent text-xs font-bold text-[#341648] outline-hidden cursor-pointer"
              >
                <option value="debt_desc">بیشترین بدهی (پیش‌فرض)</option>
                <option value="debt_asc">کمترین بدهی</option>
                <option value="name">نام دانش‌آموز (الفبا)</option>
                <option value="grade">پایه تحصیلی</option>
                <option value="school">نام مدرسه</option>
              </select>
            </div>

            <button
              onClick={() => setShowAllDebtors(!showAllDebtors)}
              className="text-xs font-bold text-[#62205f] hover:underline px-2 py-1"
              style={{ color: accentColor }}
            >
              {showAllDebtors ? 'نمایش خلاصه (۵ نفر)' : `مشاهده همه (${gradeFilteredDebtors.length} نفر)`}
            </button>
          </div>
        </div>

        {gradeDebtorSummary.length > 0 && (
          <div className="rounded-2xl border border-[#ede5ef] bg-[#fcfaff] p-3 space-y-2">
            <div className="text-xs font-bold text-[#341648]">خلاصه بدهکاران به تفکیک پایه</div>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
              {gradeDebtorSummary.map((item) => (
                <button key={item.grade} type="button" onClick={() => setSelectedDebtorGrade(selectedDebtorGrade === item.grade ? 'all' : item.grade)} className={`rounded-xl border p-2 text-right transition-all ${selectedDebtorGrade === item.grade ? 'border-[#62205f] bg-purple-100' : 'border-gray-200 bg-white hover:border-purple-300'}`}>
                  <div className="text-[10px] text-gray-500">پایه {item.grade}</div>
                  <div className="text-xs font-black text-[#341648] mt-1">{toPersianDigits(item.count)} بدهکار</div>
                  <div className="text-[10px] font-bold text-rose-700 mt-1">{formatRial(item.debt)} ریال</div>
                </button>
              ))}
            </div>
            {selectedDebtorGrade !== 'all' && <button type="button" onClick={() => setSelectedDebtorGrade('all')} className="text-[11px] font-bold text-purple-700">حذف فیلتر پایه</button>}
          </div>
        )}

        {/* Search input with dedicated search button */}
        <PersianSearchInput
          value={debtorSearchQuery}
          onChange={setDebtorSearchQuery}
          placeholder="جستجوی نام دانش‌آموز، کد ملی، نام مدرسه یا شماره تماس اولیا..."
          accentColor={accentColor}
          buttonLabel="جستجو"
        />

        {displayedDebtors.length === 0 ? (
          <div className="p-5 text-center text-xs text-gray-400 bg-[#fcfaff] rounded-2xl border border-[#ede5ef]">
            هیچ دانش‌آموزی با شرایط انتخابی دارای بدهی معوقه نیست.
          </div>
        ) : (
          <div className="space-y-2">
            {displayedDebtors.map((item, idx) => (
              <div key={item.student.id} className="space-y-2">
              <div
                className="p-3 rounded-2xl border border-[#ede5ef] bg-[#fcfaff] hover:border-[#62205f]/40 hover:bg-white transition-all flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2.5 text-xs"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="w-6 h-6 rounded-lg bg-rose-100 text-rose-700 font-bold font-mono text-xs flex items-center justify-center shrink-0">
                    {idx + 1}
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-bold text-[#341648] text-xs sm:text-sm">{item.student.name}</span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#f2eaf3] text-[#62205f] font-semibold">
                        پایه {item.student.grade}
                      </span>
                      {isSenior && item.student.school_name && (
                        <span className="text-[10px] text-gray-400">({item.student.school_name})</span>
                      )}
                    </div>
                    <div className="text-[11px] text-gray-500 mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                      {item.student.father_phone && (
                        <span className="inline-flex items-center gap-1">
                          <span>پدر:</span>
                          <a href={`tel:${item.student.father_phone}`} className="font-mono text-blue-600 hover:underline">
                            {item.student.father_phone}
                          </a>
                        </span>
                      )}
                      {item.student.mother_phone && (
                        <span className="inline-flex items-center gap-1">
                          <span>مادر:</span>
                          <a href={`tel:${item.student.mother_phone}`} className="font-mono text-purple-600 hover:underline">
                            {item.student.mother_phone}
                          </a>
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between sm:justify-end w-full sm:w-auto gap-3 pt-2 sm:pt-0 border-t sm:border-t-0 border-gray-100">
                  <div className="text-right sm:text-left">
                    <div className="text-[10px] text-gray-400">مانده بدهی:</div>
                    <div className="font-mono font-black text-rose-700 text-xs sm:text-sm">
                      {formatRial(item.debt)} ریال
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setNavHint('statement', `student:${item.student.id}`);
                        setCurrentScreen('statement');
                      }}
                      className="inline-flex items-center gap-1 px-2 py-1.5 rounded-xl bg-white border border-purple-200 text-[#62205f] font-bold text-[10px] hover:bg-purple-50"
                      title="مشاهده گردش حساب دانش‌آموز"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      ریز گردش حساب
                    </button>
                    <button
                      onClick={() => {
                        setCurrentScreen('sms_reminders');
                      }}
                      className="p-1.5 rounded-xl bg-purple-600 hover:bg-purple-700 text-white shadow-2xs active:scale-95 transition-all"
                      title="ارسال پیامک یادآوری بدهی"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
              </div>
            ))}
          </div>
        )}
      </div>

      </>
      )}

      {!overviewOnly && (
      <>
      {/* Quick invoice is now the first item in the Quick Access grid. */}

      {/* 8. Senior Only Section: Tuition Trend Chart + Management tools */}
      {isSenior && (
        <div className="pt-2 space-y-3">
          <div className="text-xs font-bold text-[#62205f] flex items-center gap-1.5" style={{ color: accentColor }}>
            <Sparkles className="w-3.5 h-3.5" />
            <span>بخش ویژه مدیریت ارشد مجموعه</span>
          </div>
          <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-7 gap-2">
            {seniorExtraItems.map((item) => {
              const Icon = item.icon;
              return (
                <button key={item.id} onClick={() => { playClickSound(); setCurrentScreen(item.id as ScreenType); }}
                  className="flex flex-col items-center justify-center p-2.5 rounded-2xl bg-white border border-[#e5dde8] hover:border-[#62205f] hover:shadow-xs active:scale-95 transition-all text-center min-h-[75px] group">
                  <div className={`w-8 h-8 rounded-xl ${item.bg} flex items-center justify-center mb-1 group-hover:scale-105 transition-transform`}>
                    <Icon className={`w-4 h-4 ${item.color}`} />
                  </div>
                  <span className="text-[10px] sm:text-[11px] font-bold text-[#341648] leading-tight line-clamp-1">{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
            </>
      )}

      {/* Direct Communication Modal with Senior Manager */}
      <ManagerFeedbackModal
        isOpen={isFeedbackModalOpen}
        onClose={() => setIsFeedbackModalOpen(false)}
        defaultTab={feedbackModalDefaultTab}
      />

      {/* Staff Occasion & Birthday SMS Center */}
      <StaffOccasionSmsModal
        isOpen={staffSmsModal.open}
        onClose={() => setStaffSmsModal({ open: false })}
        initialTemplateId={staffSmsModal.templateId}
        initialSelectedStaffIds={staffSmsModal.staffIds}
        initialAudienceFilter={staffSmsModal.audience}
      />

      {/* Voice Smart Transaction Modal */}
      <VoiceTransactionModal
        isOpen={isVoiceModalOpen}
        onClose={() => setIsVoiceModalOpen(false)}
      />
    </div>
  );
};

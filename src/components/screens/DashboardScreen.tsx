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
import { ComplexContributionModal } from '../ComplexContributionModal';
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
  HeartHandshake,
  Search,
  ChevronLeft,
  FileBarChart2,
  type LucideIcon,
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
import {
  chequeAlerts,
  markRejectedSeen,
  myRejectedTransactions,
  seenRejectedIds,
  setNavHint,
} from '../../utils/alerts';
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

type WorkflowCategoryId = 'operations' | 'ledger' | 'people' | 'management';
type CategoryFilterId = 'all' | WorkflowCategoryId;

interface WorkflowItem {
  id: string;
  label: string;
  description: string;
  icon: LucideIcon;
  iconColor: string;
  seniorOnly?: boolean;
  badgeCount?: number;
  badgeTone?: 'amber' | 'rose' | 'purple';
  keywords?: string;
}

interface WorkflowCategory {
  id: WorkflowCategoryId;
  title: string;
  subtitle: string;
  items: WorkflowItem[];
}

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

  const [offlineSuccessNotice, setOfflineSuccessNotice] = useState<string | null>(null);
  const [contributionSuccessNotice, setContributionSuccessNotice] = useState<string | null>(null);

  const [isFeedbackModalOpen, setIsFeedbackModalOpen] = useState(false);
  const [feedbackModalDefaultTab, setFeedbackModalDefaultTab] = useState<'new' | 'history'>('new');
  const [isContributionModalOpen, setIsContributionModalOpen] = useState(false);

  const [staffSmsModal, setStaffSmsModal] = useState<{
    open: boolean;
    templateId?: string;
    staffIds?: number[];
    audience?: AudienceFilter;
  }>({ open: false });
  const [isVoiceModalOpen, setIsVoiceModalOpen] = useState(false);
  const [birthdayDismissTick, setBirthdayDismissTick] = useState(0);

  const [activeCategory, setActiveCategory] = useState<CategoryFilterId>('all');
  const [moduleSearchQuery, setModuleSearchQuery] = useState('');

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

  const pendingFeedbackCount = useMemo(
    () => feedbacks.filter((f) => f.status === 'pending').length,
    [feedbacks]
  );

  const [selectedFinancialSchoolId, setSelectedFinancialSchoolId] = useState<number>(
    isSenior ? 0 : currentUser?.school_id || 1
  );

  const [debtorSearchQuery, setDebtorSearchQuery] = useState('');
  const deferredDebtorSearchQuery = useDeferredValue(debtorSearchQuery);
  const [debtorSortBy, setDebtorSortBy] = useState<'debt_desc' | 'debt_asc' | 'name' | 'grade' | 'school'>('debt_desc');
  const [showAllDebtors, setShowAllDebtors] = useState(false);
  const [selectedDebtorGrade, setSelectedDebtorGrade] = useState('all');

  const pendingReviewQueue = useMemo(
    () => transactions.filter((t) => isManagerReviewQueueItem(t.review_status, t.kind)),
    [transactions]
  );
  const pendingReviewCount = pendingReviewQueue.length;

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

  const baseStudents = useMemo(() => {
    if (isSenior) return students;
    return students.filter((s) => s.school_id === currentUser?.school_id);
  }, [students, isSenior, currentUser]);

  const financialStudents = useMemo(() => {
    if (selectedFinancialSchoolId === 0) return baseStudents;
    return baseStudents.filter((s) => s.school_id === selectedFinancialSchoolId);
  }, [baseStudents, selectedFinancialSchoolId]);

  const financialStudentIds = useMemo(
    () => new Set(financialStudents.map((s) => s.id)),
    [financialStudents]
  );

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

  const pulseMetrics = useMemo(() => {
    const scopeTxs = isSenior
      ? transactions
      : transactions.filter((t) => t.school_id === currentUser?.school_id || t.school_id === 0);

    let totalAssigned = 0;
    let totalCollected = 0;
    let totalContributions = 0;
    let totalExpenses = 0;

    scopeTxs.forEach((t) => {
      if (t.review_status === 'rejected') return;
      if (t.kind === 'شهریه_بدهی') totalAssigned += t.debit || 0;
      else if (t.kind === 'شهریه') totalCollected += t.credit || 0;
      else if (t.kind === 'کمک به مجموعه') totalContributions += t.credit || t.amount || 0;
      else if (t.kind === 'هزینه') totalExpenses += t.debit || t.amount || 0;
    });

    const debtorsCount = baseStudents.filter((s) => getStudentBalance(s.id).balance > 0).length;
    const outstandingDebt = Math.max(0, totalAssigned - totalCollected);
    const collectionRate = totalAssigned > 0 ? Math.min(100, Math.round((totalCollected / totalAssigned) * 100)) : 100;

    return {
      studentCount: baseStudents.length,
      debtorsCount,
      totalCollected,
      totalContributions,
      totalExpenses,
      outstandingDebt,
      collectionRate,
    };
  }, [isSenior, transactions, currentUser?.school_id, baseStudents, getStudentBalance]);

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

    const filtered = list.filter((item) =>
      matchesStudentSearch(item.student, deferredDebtorSearchQuery)
    );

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

  const workflowCategories: WorkflowCategory[] = useMemo(() => {
    const outboxTotal = pendingSyncCount + failedSyncItems.length;
    const raw: WorkflowCategory[] = [
      {
        id: 'operations',
        title: 'عملیات مالی و ثبت سریع',
        subtitle: 'ثبت دریافتی‌ها، هزینه‌ها و امور روزمره',
        items: [
          {
            id: 'tuition',
            label: 'دریافت شهریه',
            description: 'ثبت پرداخت، اقساط و صدور قبض',
            icon: CreditCard,
            iconColor: 'text-emerald-700',
            keywords: 'شهریه واریز قسط پرداخت تخفیف',
          },
          {
            id: 'expenses',
            label: 'ثبت هزینه و تن‌خواه',
            description: 'ثبت هزینه‌های مرکز و بارگذاری رسید',
            icon: Receipt,
            iconColor: 'text-[#62205f]',
            keywords: 'هزینه قبض خرید فاکتور تنخواه',
          },
          {
            id: 'bank_todo',
            label: 'در انتظار اقدام بانکی',
            description: 'تعیین تکلیف واریزها و برداشت‌های بانک',
            icon: Landmark,
            iconColor: 'text-amber-700',
            keywords: 'بانک پوز واریز برداشت تطبیق',
          },
          {
            id: 'complex_contribution',
            label: 'کمک به مجموعه',
            description: 'ثبت هدایا و مشارکت‌های مالی',
            icon: HeartHandshake,
            iconColor: 'text-teal-700',
            keywords: 'کمک هدیه مشارکت خیر مجموعه ستاد',
          },
          {
            id: 'voice_tx',
            label: 'ثبت صوتی تراکنش',
            description: 'ثبت سریع شهریه یا هزینه با گفتار',
            icon: Mic,
            iconColor: 'text-purple-700',
            keywords: 'صوت صدا هوشمند سریع',
          },
        ],
      },
      {
        id: 'ledger',
        title: 'بانک، چک‌ها و دفاتر حسابداری',
        subtitle: 'اسناد مالی، تطبیق بانکی و وضعیت چک‌ها',
        items: [
          {
            id: 'transactions',
            label: 'دفتر تراکنش‌ها',
            description: 'جستجو، فیلتر و پیگیری تمام اسناد',
            icon: ArrowLeftRight,
            iconColor: 'text-indigo-700',
            badgeCount: isSenior && pendingReviewCount > 0 ? pendingReviewCount : undefined,
            badgeTone: 'amber',
            keywords: 'سند اسناد تایید حذف رد شده',
          },
          {
            id: 'cheque_list',
            label: 'فهرست چک‌ها',
            description: 'پیگیری سررسید و وضعیت چک‌های ثبت‌شده',
            icon: FileCheck,
            iconColor: 'text-amber-700',
            keywords: 'چک سررسید لیست',
          },
          {
            id: 'statement',
            label: 'گردش حساب دانش‌آموز',
            description: 'کاردکس مالی و ریز بدهی و واریزها',
            icon: BookOpen,
            iconColor: 'text-teal-700',
            keywords: 'کاردکس صورتحساب پرینت',
          },
          {
            id: 'claim',
            label: 'طلب و تن‌خواه مدیر',
            description: 'مشاهده و تسویه هزینه‌های شخصی مدیر',
            icon: Wallet,
            iconColor: 'text-rose-700',
            keywords: 'طلب تسویه تنخواه مدیر',
          },
          {
            id: 'cheques',
            label: 'تأیید چک صیادی',
            description: 'بررسی، سرحساب‌کردن و وصول چک‌ها',
            icon: FileCheck,
            iconColor: 'text-sky-700',
            seniorOnly: true,
            badgeCount: chequeAlertTotal > 0 ? chequeAlertTotal : undefined,
            badgeTone: 'amber',
            keywords: 'صیادی چک وصول تایید',
          },
          {
            id: 'bank',
            label: 'تطبیق صورتحساب بانک',
            description: 'انطباق گردش فایل بانکی با تراکنش‌ها',
            icon: Landmark,
            iconColor: 'text-emerald-700',
            seniorOnly: true,
            keywords: 'اکسل بانک تطبیق مغایرت',
          },
          {
            id: 'bank_accounts',
            label: 'حساب‌های بانکی',
            description: 'مدیریت شماره حساب‌ها و پایانه‌های پوز',
            icon: Landmark,
            iconColor: 'text-emerald-800',
            seniorOnly: true,
            keywords: 'شبا کارت پوز حساب',
          },
        ],
      },
      {
        id: 'people',
        title: 'دانش‌آموزان، پرسنل و ارتباطات',
        subtitle: 'مدیریت افراد، پیامک‌های گروهی و بازخورد',
        items: [
          {
            id: 'students',
            label: 'دانش‌آموزان',
            description: 'پرونده، پایه تحصیلی و اطلاعات تماس',
            icon: Users,
            iconColor: 'text-blue-700',
            keywords: 'شاگرد ثبت نام پرونده کد ملی',
          },
          {
            id: 'staff',
            label: 'معلمان، پرسنل و حقوق',
            description: 'کادر آموزشی، پرداخت حقوق و بیمه',
            icon: GraduationCap,
            iconColor: 'text-amber-700',
            keywords: 'استاد مربی معلم بیمه حقوق فیش',
          },
          {
            id: 'sms_reminders',
            label: 'پیامک یادآوری شهریه',
            description: 'ارسال پیامک بدهی به اولیای دانش‌آموزان',
            icon: MessageSquare,
            iconColor: 'text-purple-700',
            keywords: 'اس ام اس پیامک بدهکار یادآوری',
          },
          {
            id: 'announcements',
            label: 'اطلاع‌رسانی به والدین',
            description: 'ارسال اطلاعیه‌ها و پیام‌های عمومی مرکز',
            icon: Megaphone,
            iconColor: 'text-amber-700',
            keywords: 'والدین اطلاعیه پیام',
          },
          {
            id: 'staff_sms',
            label: 'پیامک مناسبت پرسنل',
            description: 'تبریک تولد و مناسبت‌های همکاران',
            icon: Cake,
            iconColor: 'text-rose-700',
            keywords: 'تولد مناسبت عید تبریک همکار',
          },
          {
            id: 'feedback_modal',
            label: 'انتقادات و پیشنهادات',
            description: 'ارسال گزارش خطا یا پیشنهاد به مدیریت ارشد',
            icon: MessageSquarePlus,
            iconColor: 'text-rose-700',
            keywords: 'باگ خطا تیکت پشتیبانی پیشنهاد',
          },
        ],
      },
      {
        id: 'management',
        title: 'گزارش‌ها، همگام‌سازی و راهبری',
        subtitle: 'گزارش‌های تحلیلی، صف ارسال و تنظیمات سیستم',
        items: [
          {
            id: 'finance_overview',
            label: 'گزارش مالی و بدهکاران',
            description: 'نمودارها، مقایسه مراکز و لیست بدهکاران',
            icon: TrendingUp,
            iconColor: 'text-[#62205f]',
            keywords: 'نمودار آمار بدهکار گزارش عملکرد',
          },
          {
            id: 'report',
            label: 'صورت‌های مالی و تراز',
            description: 'گزارش سود و زیان، هزینه‌ها و تراز مرکز',
            icon: FileBarChart2,
            iconColor: 'text-indigo-700',
            keywords: 'ترازنامه سود زیان گزارش جامع',
          },
          {
            id: 'outbox',
            label: 'صف ارسال اطلاعات',
            description: 'وضعیت تغییرات در صف همگام‌سازی ابری',
            icon: ArrowLeftRight,
            iconColor: 'text-amber-700',
            badgeCount: outboxTotal > 0 ? outboxTotal : undefined,
            badgeTone: failedSyncItems.length > 0 ? 'rose' : 'amber',
            keywords: 'صف همگام سازی خطا ارسال',
          },
          {
            id: 'activity',
            label: 'تاریخچه فعالیت‌ها',
            description: 'مرور ثبت‌ها و رویدادهای اخیر کاربر',
            icon: ClipboardList,
            iconColor: 'text-slate-700',
            keywords: 'لاگ سابقه تاریخچه',
          },
          {
            id: 'settings',
            label: 'تنظیمات و امنیت',
            description: 'ورود با اثر انگشت، ظاهر و حساب کاربری',
            icon: Settings,
            iconColor: 'text-gray-700',
            keywords: 'اثر انگشت بیومتریک رمز رنگ تنظیمات',
          },
          {
            id: 'export',
            label: 'خروجی حسابداری پارسیان',
            description: 'دریافت فایل سند حسابداری پارسیان',
            icon: FileSpreadsheet,
            iconColor: 'text-teal-700',
            seniorOnly: true,
            keywords: 'اکسل پارسیان سند حسابداری',
          },
          {
            id: 'managers',
            label: 'مدیران و دسترسی‌ها',
            description: 'تعریف مدیران مراکز و کارت تن‌خواه',
            icon: UserCog,
            iconColor: 'text-indigo-700',
            seniorOnly: true,
            keywords: 'کاربر مدیر رمز تنخواه',
          },
          {
            id: 'schools',
            label: 'واحدهای آموزشی',
            description: 'مدیریت مدارس، مهدها و کد تفصیلی',
            icon: Building2,
            iconColor: 'text-amber-700',
            seniorOnly: true,
            keywords: 'مدرسه مهد مرکز کد تفصیلی',
          },
          {
            id: 'feedback',
            label: 'صندوق بازخورد مدیران',
            description: 'پاسخ به گزارش‌ها و پیشنهادات همکاران',
            icon: MessageSquare,
            iconColor: 'text-rose-700',
            seniorOnly: true,
            badgeCount: pendingFeedbackCount > 0 ? pendingFeedbackCount : undefined,
            badgeTone: 'purple',
            keywords: 'بازخورد پیام مدیران تیکت',
          },
          {
            id: 'messages',
            label: 'ارسال بخشنامه',
            description: 'ارسال پیام و ابلاغیه به مدیران مراکز',
            icon: Megaphone,
            iconColor: 'text-purple-700',
            seniorOnly: true,
            keywords: 'بخشنامه ابلاغیه مدیران',
          },
          {
            id: 'google_settings',
            label: 'تنظیمات گوگل‌شیت',
            description: 'پیکربندی اتصال و ساختار شیت ابری',
            icon: Database,
            iconColor: 'text-emerald-700',
            seniorOnly: true,
            keywords: 'شیت اسکریپت ابری گوگل',
          },
        ],
      },
    ];

    return raw.map((cat) => ({
      ...cat,
      items: cat.items.filter((item) => !item.seniorOnly || isSenior),
    }));
  }, [
    isSenior,
    pendingReviewCount,
    chequeAlertTotal,
    pendingSyncCount,
    failedSyncItems.length,
    pendingFeedbackCount,
  ]);

  const filteredCategories = useMemo(() => {
    const query = moduleSearchQuery.trim().toLowerCase();
    return workflowCategories
      .filter((cat) => activeCategory === 'all' || cat.id === activeCategory)
      .map((cat) => {
        if (!query) return cat;
        const catMatches = cat.title.toLowerCase().includes(query) || cat.subtitle.toLowerCase().includes(query);
        const items = catMatches
          ? cat.items
          : cat.items.filter(
              (item) =>
                item.label.toLowerCase().includes(query) ||
                item.description.toLowerCase().includes(query) ||
                (item.keywords && item.keywords.toLowerCase().includes(query))
            );
        return { ...cat, items };
      })
      .filter((cat) => cat.items.length > 0);
  }, [workflowCategories, activeCategory, moduleSearchQuery]);

  const handleWorkflowItemClick = (itemId: string) => {
    playClickSound();
    if (itemId === 'voice_tx') {
      setIsVoiceModalOpen(true);
    } else if (itemId === 'complex_contribution') {
      setIsContributionModalOpen(true);
    } else if (itemId === 'feedback_modal') {
      setFeedbackModalDefaultTab('new');
      setIsFeedbackModalOpen(true);
    } else if (itemId === 'staff_sms') {
      setStaffSmsModal({
        open: true,
        templateId: upcomingBirthdays.length > 0 ? 'birthday_warm' : 'eid_nowruz',
        audience: 'all',
      });
    } else {
      setCurrentScreen(itemId as ScreenType);
    }
  };

  const hasUrgentQueueItems =
    (isSenior && pendingReviewCount > 0) ||
    (!isSenior && unseenRejected.length > 0) ||
    (isSenior && chequeAlertTotal > 0) ||
    (isSenior && pendingFeedbackCount > 0);

  const roleTitle = currentUser?.school_name || (isSenior ? 'مدیریت ارشد مجموعه' : 'مدیر مرکز');
  const greetingPrefix =
    currentUser?.gender === 'female' ? 'سرکار خانم' : currentUser?.gender === 'male' ? 'جناب آقای' : '';

  return (
    <div className="max-w-6xl mx-auto px-3 sm:px-5 py-3.5 sm:py-5 space-y-4">
      {overviewOnly && (
        <div className="bg-white rounded-2xl border border-[#e5dde8] px-4 py-3 flex items-center justify-between gap-3">
          <div>
            <h2 className="font-black text-[#341648] text-base">گزارش مالی و بدهکاران</h2>
            <p className="text-xs text-gray-500 mt-0.5">صورت وضعیت مالی، عملکرد و فهرست بدهکاران شهریه</p>
          </div>
          <button
            type="button"
            onClick={() => setCurrentScreen('dashboard')}
            className="px-3.5 py-2 min-h-[40px] rounded-xl bg-purple-50 hover:bg-purple-100 border border-purple-200 text-[#62205f] text-xs font-bold whitespace-nowrap shrink-0 transition-colors"
          >
            بازگشت به داشبورد
          </button>
        </div>
      )}

      {!overviewOnly && (
        <>
          {/* 1. Unified Institutional Header & Sync Bar */}
          <header className="bg-white rounded-2xl border border-[#e5dde8] overflow-hidden" dir="rtl">
            <div className="px-4 py-3 sm:px-5 sm:py-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <img
                  src="/app-logo.jpg"
                  alt="لوگو"
                  referrerPolicy="no-referrer"
                  className="w-10 h-10 rounded-xl object-cover border border-[#e5dde8] shrink-0"
                />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                    <h1 className="text-base sm:text-lg font-black font-neyrizi text-[#341648] tracking-wide truncate">
                      مدرسة القرآن الکریم شهرضا
                    </h1>
                    <span className="text-gray-300 hidden sm:inline">·</span>
                    <DashboardClock variant="light" />
                  </div>
                  <div className="text-xs text-gray-600 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="font-bold text-[#341648]">
                      خوش آمدید، {greetingPrefix}{greetingPrefix ? ' ' : ''}{currentUser?.name || 'مدیر محترم'}
                    </span>
                    <span className="text-gray-300">·</span>
                    <span className="text-[#62205f] font-medium">{roleTitle}</span>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between lg:justify-end gap-2 pt-2.5 lg:pt-0 border-t lg:border-t-0 border-[#f2ebf4]">
                <div className="flex items-center gap-2 text-[11px] min-w-0">
                  <Database className={`w-3.5 h-3.5 shrink-0 ${isConnectedToGoogleSheets ? 'text-emerald-600' : 'text-[#62205f]'}`} />
                  <span className={`font-bold whitespace-nowrap ${isConnectedToGoogleSheets ? 'text-emerald-700' : 'text-amber-700'}`}>
                    {isConnectedToGoogleSheets ? 'متصل به گوگل‌شیت' : 'حالت آفلاین'}
                  </span>
                  {lastSyncTime && (
                    <>
                      <span className="text-gray-300">·</span>
                      <span className="text-gray-500 truncate">آخرین بروزرسانی: {lastSyncTime}</span>
                    </>
                  )}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <label className="min-h-[40px] px-3 py-2 rounded-xl bg-[#fcfaff] hover:bg-gray-50 text-[#341648] border border-[#e5dde8] text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors">
                    <Upload className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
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
                      className="min-h-[40px] px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors disabled:opacity-60"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${syncStatus === 'syncing' ? 'animate-spin' : ''}`} />
                      <span>{syncStatus === 'syncing' ? `همگام‌سازی (${toPersianDigits(syncProgress)}٪)` : 'همگام‌سازی'}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => connectWithGoogle()}
                      disabled={syncStatus === 'syncing'}
                      className="min-h-[40px] px-3.5 py-2 rounded-xl text-white text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors disabled:opacity-60"
                      style={{ backgroundColor: accentColor }}
                    >
                      <Cloud className="w-3.5 h-3.5 shrink-0" />
                      <span>اتصال ابری</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      playClickSound();
                      setCurrentScreen('settings');
                    }}
                    className="min-w-[40px] min-h-[40px] rounded-xl bg-[#fcfaff] hover:bg-gray-100 text-gray-700 border border-[#e5dde8] flex items-center justify-center shrink-0 transition-colors"
                    title="تنظیمات"
                    aria-label="تنظیمات"
                  >
                    <Settings className="w-4 h-4 text-gray-600" />
                  </button>
                </div>
              </div>
            </div>

            {syncStatus === 'syncing' && (
              <div className="border-t border-[#f2ebf4] bg-amber-50/70 px-4 py-2 space-y-1.5" dir="rtl">
                <div className="flex items-center justify-between text-[11px] text-amber-900 font-bold">
                  <div className="flex items-center gap-1.5">
                    <RefreshCw className="w-3 h-3 animate-spin text-amber-600 shrink-0" />
                    <span>{syncStageText || 'در حال همگام‌سازی داده‌های ابری...'}</span>
                  </div>
                  <span className="font-mono tabular-nums text-xs font-black">{toPersianDigits(syncProgress)}٪</span>
                </div>
                <div className="w-full h-1.5 bg-amber-200/70 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-amber-600 transition-all duration-300 ease-out rounded-full"
                    style={{ width: `${Math.max(6, syncProgress)}%` }}
                  />
                </div>
              </div>
            )}
          </header>

          {/* Local Success Notices */}
          {(offlineSuccessNotice || contributionSuccessNotice) && (
            <div className="space-y-2" dir="rtl">
              {offlineSuccessNotice && (
                <div className="px-4 py-2.5 bg-emerald-50 border border-emerald-200 rounded-2xl text-emerald-900 text-xs font-semibold flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>{offlineSuccessNotice}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setOfflineSuccessNotice(null)}
                    className="text-emerald-700 hover:bg-emerald-100 p-1.5 rounded-lg"
                    aria-label="بستن"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
              {contributionSuccessNotice && (
                <div className="px-4 py-2.5 bg-teal-50 border border-teal-200 rounded-2xl text-teal-900 text-xs font-semibold flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-teal-600 shrink-0" />
                    <span>{contributionSuccessNotice}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setContributionSuccessNotice(null)}
                    className="text-teal-700 hover:bg-teal-100 p-1.5 rounded-lg"
                    aria-label="بستن"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Sync Errors & Outbox Queue */}
          {(syncError || failedSyncItems.length > 0 || pendingSyncCount > 0) && (
            <section
              className={`rounded-2xl border p-4 space-y-3 ${
                failedSyncItems.length > 0 || syncError
                  ? 'border-rose-200 bg-rose-50/50'
                  : 'border-amber-200 bg-amber-50/50'
              }`}
              dir="rtl"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div
                  className={`flex items-center gap-2 font-black text-xs sm:text-sm ${
                    failedSyncItems.length > 0 || syncError ? 'text-rose-900' : 'text-amber-900'
                  }`}
                >
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>
                    {failedSyncItems.length > 0
                      ? `${failedSyncItems.length.toLocaleString('fa-IR')} مورد در گوگل‌شیت ثبت نشد`
                      : syncError
                      ? 'خطا در همگام‌سازی ابری'
                      : `${pendingSyncCount.toLocaleString('fa-IR')} تغییر در صف ارسال`}
                  </span>
                </div>
                {failedSyncItems.length > 0 && (
                  <button
                    type="button"
                    onClick={retryFailedSync}
                    className="rounded-xl bg-rose-700 hover:bg-rose-800 px-3 py-1.5 min-h-[36px] text-xs font-bold text-white whitespace-nowrap shrink-0 transition-colors"
                  >
                    تلاش مجدد برای همه
                  </button>
                )}
              </div>

              {syncError && (
                <div className="rounded-xl border border-rose-200 bg-white p-3 space-y-2.5">
                  <button
                    type="button"
                    onClick={() => setCurrentScreen('settings')}
                    className="w-full text-right text-xs text-rose-800 font-semibold"
                  >
                    {syncError}
                    <span className="block mt-1 text-[11px] font-black underline decoration-dotted">
                      بررسی در تنظیمات ←
                    </span>
                  </button>
                  {isOfflineSession && (
                    <button
                      type="button"
                      onClick={() => {
                        setReauthError('');
                        setReauthPassword('');
                        setReauthOpen(true);
                      }}
                      className="rounded-xl px-3.5 py-2 min-h-[40px] text-xs font-bold text-white whitespace-nowrap"
                      style={{ backgroundColor: accentColor }}
                    >
                      تأیید و اتصال آنلاین
                    </button>
                  )}
                </div>
              )}

              {pendingSyncCount > 0 && failedSyncItems.length === 0 && !syncError && (
                <p className="text-xs leading-6 text-amber-900">
                  این تغییرها روی دستگاه ذخیره شده‌اند و با اتصال به اینترنت خودکار به گوگل‌شیت می‌روند.
                </p>
              )}

              {failedSyncItems.length > 0 && (
                <div className="divide-y divide-rose-100 rounded-xl bg-white border border-rose-200 overflow-hidden">
                  {failedSyncItems.slice(0, 6).map((item) => {
                    const info = describeFailedItem(item, { students, schools, transactions, bankTransactions, cheques });
                    return (
                      <div key={item.key} className="p-3 flex items-center justify-between gap-2">
                        <button type="button" onClick={() => setOpenFailedKey(item.key)} className="min-w-0 flex-1 text-right">
                          <span className="block text-xs font-black text-rose-900">
                            {item.label}
                            {info.summary ? ` — ${info.summary}` : ''}
                            {item.needs_review ? ' — نتیجه نامطمئن؛ بررسی دستی لازم' : ''}
                          </span>
                          {item.error && <span className="block mt-0.5 text-[11px] text-rose-700 break-words">{item.error}</span>}
                          <span className="block mt-1 text-[11px] font-bold text-purple-800">مشاهده رکورد و چاره‌جویی ←</span>
                        </button>
                        <button
                          type="button"
                          disabled={item.needs_review}
                          onClick={() => dismissFailedSync(item.key)}
                          className="shrink-0 rounded-lg px-2.5 py-1.5 text-[11px] font-bold text-gray-600 border border-gray-200 hover:bg-gray-50 disabled:opacity-40"
                          title={item.needs_review ? 'نتیجه باید در شیت بررسی شود' : undefined}
                        >
                          {item.needs_review ? 'بررسی' : 'حذف'}
                        </button>
                      </div>
                    );
                  })}
                  {failedSyncItems.length > 6 && (
                    <p className="p-2 text-[11px] text-rose-800 text-center bg-rose-50/40">
                      و {(failedSyncItems.length - 6).toLocaleString('fa-IR')} مورد دیگر (در تنظیمات همگام‌سازی)
                    </p>
                  )}
                </div>
              )}
            </section>
          )}

          {openFailed && <FailedSyncDialog item={openFailed} onClose={() => setOpenFailedKey(null)} />}

          {reauthOpen && (
            <div
              className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4"
              onClick={() => !reauthBusy && setReauthOpen(false)}
            >
              <div
                className="bg-white rounded-3xl max-w-sm w-full p-5 shadow-2xl border border-[#e5dde8] space-y-4"
                onClick={(e) => e.stopPropagation()}
                dir="rtl"
              >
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
                  <button
                    type="button"
                    onClick={() => !reauthBusy && setReauthOpen(false)}
                    className="text-gray-400 hover:text-gray-600 p-1"
                  >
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

          {/* 2. Consolidated Urgent Action Center */}
          {hasUrgentQueueItems && (
            <section className="bg-white rounded-2xl border border-[#e5dde8] overflow-hidden" dir="rtl">
              <div className="px-4 py-2.5 bg-[#fcfaff] border-b border-[#efe7f1] flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-black text-[#341648]">
                  <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>کارتابل اقدام فوری</span>
                </div>
                <span className="text-[11px] text-gray-500">مواردی که نیاز به بررسی یا اصلاح دارند</span>
              </div>

              <div className="divide-y divide-[#f1eaf3]">
                {isSenior && pendingReviewCount > 0 && (
                  <div className="p-3.5 sm:px-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="space-y-1.5 min-w-0 flex-1">
                      <div className="text-xs sm:text-sm font-black text-[#341648]">
                        {toPersianDigits(pendingReviewCount)} تراکنش یا درخواست حذف منتظر تأیید شماست
                      </div>
                      <p className="text-[11px] text-gray-500">
                        تراکنش‌های ثبت‌شده یا درخواست‌های حذف را بررسی و تأیید یا رد کنید.
                      </p>
                      <div className="pt-1 flex flex-wrap gap-1.5">
                        {pendingReviewQueue.slice(0, 6).map((t) => (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => openAlertTransaction(t.id)}
                            className="rounded-lg border border-amber-200 bg-amber-50/70 hover:bg-amber-100 px-2.5 py-1 text-[11px] font-bold text-amber-950 transition-colors"
                          >
                            {t.review_status === 'delete_pending' ? 'حذف · ' : ''}سند #{toPersianDigits(t.id)} ·{' '}
                            {t.student_name || t.expense_category_name || t.description || 'تراکنش'} ·{' '}
                            <span className="font-mono tabular-nums">{formatRial(t.amount || t.debit || t.credit || 0)}</span> ریال
                          </button>
                        ))}
                        {pendingReviewCount > 6 && (
                          <span className="self-center text-[11px] text-gray-500">
                            و {toPersianDigits(pendingReviewCount - 6)} مورد دیگر
                          </span>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setNavHint('transactions', 'needs_action');
                        setCurrentScreen('transactions');
                      }}
                      className="min-h-[40px] px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                    >
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>بررسی ({toPersianDigits(pendingReviewCount)})</span>
                    </button>
                  </div>
                )}

                {!isSenior && unseenRejected.length > 0 && (
                  <div className="p-3.5 sm:px-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="space-y-1.5 min-w-0 flex-1">
                      <div className="text-xs sm:text-sm font-black text-rose-900">
                        {toPersianDigits(unseenRejected.length)} تراکنش یا هزینهٔ ثبت‌شدهٔ شما رد شد
                      </div>
                      <p className="text-[11px] text-rose-700">
                        {unseenRejected[0].rejection_reason
                          ? `دلیل رد (آخرین مورد): ${unseenRejected[0].rejection_reason}`
                          : 'برای مشاهده دلیل رد و اصلاح یا ثبت مجدد، فهرست ردشده‌ها را باز کنید.'}
                      </p>
                      <div className="pt-1 flex flex-wrap gap-1.5">
                        {unseenRejected.slice(0, 6).map((t) => (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => {
                              if (currentUser) markRejectedSeen(currentUser.id, [t.id]);
                              openAlertTransaction(t.id);
                            }}
                            className="rounded-lg border border-rose-200 bg-rose-50/70 hover:bg-rose-100 px-2.5 py-1 text-[11px] font-bold text-rose-900 transition-colors"
                          >
                            سند #{toPersianDigits(t.id)} · {t.student_name || t.expense_category_name || t.description || 'تراکنش'}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          if (currentUser) markRejectedSeen(currentUser.id, unseenRejected.map((t) => t.id));
                          setNavHint('transactions', 'rejected');
                          setRejectedSeenTick((n) => n + 1);
                          setCurrentScreen('transactions');
                        }}
                        className="min-h-[40px] px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold whitespace-nowrap transition-colors"
                      >
                        مشاهده ردشده‌ها ({toPersianDigits(unseenRejected.length)})
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (currentUser) markRejectedSeen(currentUser.id, unseenRejected.map((t) => t.id));
                          setRejectedSeenTick((n) => n + 1);
                        }}
                        className="min-w-[40px] min-h-[40px] rounded-xl text-rose-700 hover:bg-rose-50 flex items-center justify-center"
                        aria-label="بستن هشدار"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                )}

                {isSenior && chequeAlertInfo && chequeAlertTotal > 0 && (
                  <div className="p-3.5 sm:px-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="space-y-1.5 min-w-0 flex-1">
                      <div className="text-xs sm:text-sm font-black text-[#341648]">
                        {toPersianDigits(chequeAlertTotal)} چک نیازمند تأیید یا پیگیری وصول است
                      </div>
                      <div className="text-[11px] text-gray-600 flex flex-wrap gap-x-3 gap-y-0.5">
                        {chequeAlertInfo.pendingReview.length > 0 && (
                          <span>{toPersianDigits(chequeAlertInfo.pendingReview.length)} چک در انتظار تأیید</span>
                        )}
                        {chequeAlertInfo.dueForCollection.length > 0 && (
                          <span>{toPersianDigits(chequeAlertInfo.dueForCollection.length)} چک سررسید شده منتظر تأیید وصول</span>
                        )}
                        {chequeAlertInfo.notOnAccount.length > 0 && (
                          <span>{toPersianDigits(chequeAlertInfo.notOnAccount.length)} چک هنوز سرحساب نشده</span>
                        )}
                      </div>
                      <div className="pt-1 flex flex-wrap gap-1.5">
                        {chequeAlertInfo.pendingReview.slice(0, 4).map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => openAlertCheque(c.id, 'review')}
                            className="rounded-lg border border-sky-200 bg-sky-50/70 hover:bg-sky-100 px-2.5 py-1 text-[11px] font-bold text-sky-900"
                          >
                            {c.student_name} · چک #{toPersianDigits(c.id)} · بررسی
                          </button>
                        ))}
                        {chequeAlertInfo.dueForCollection.slice(0, 4).map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => openAlertCheque(c.id, 'collect')}
                            className="rounded-lg border border-sky-200 bg-sky-50/70 hover:bg-sky-100 px-2.5 py-1 text-[11px] font-bold text-sky-900"
                          >
                            {c.student_name} · چک #{toPersianDigits(c.id)} · تأیید وصول
                          </button>
                        ))}
                        {chequeAlertInfo.notOnAccount.slice(0, 4).map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => openAlertCheque(c.id, 'collect')}
                            className="rounded-lg border border-sky-200 bg-sky-50/70 hover:bg-sky-100 px-2.5 py-1 text-[11px] font-bold text-sky-900"
                          >
                            {c.student_name} · چک #{toPersianDigits(c.id)} · سرحساب‌کردن
                          </button>
                        ))}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (chequeAlertInfo.pendingReview.length > 0) setNavHint('cheques', 'review');
                        else setNavHint('cheques', 'collect');
                        setCurrentScreen('cheques');
                      }}
                      className="min-h-[40px] px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold whitespace-nowrap shrink-0 transition-colors"
                    >
                      بررسی چک‌ها ({toPersianDigits(chequeAlertTotal)})
                    </button>
                  </div>
                )}

                {isSenior && pendingFeedbackCount > 0 && (
                  <div className="p-3.5 sm:px-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-xs sm:text-sm font-black text-[#341648]">
                        {toPersianDigits(pendingFeedbackCount)} پیام و گزارش جدید در صندوق بازخورد مدیران
                      </div>
                      <p className="text-[11px] text-gray-500 mt-0.5">
                        همکاران مراکز پیشنهاد یا گزارش خطا ارسال کرده‌اند.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        playClickSound();
                        setCurrentScreen('feedback');
                      }}
                      className="min-h-[40px] px-4 py-2 rounded-xl text-white text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                      style={{ backgroundColor: accentColor }}
                    >
                      <MessageSquare className="w-4 h-4 shrink-0" />
                      <span>مشاهده صندوق نظرات</span>
                    </button>
                  </div>
                )}
              </div>
            </section>
          )}

          {/* Upcoming Staff Birthdays */}
          {showDashboardBirthdays && (
            <section className="rounded-2xl bg-white border border-[#e5dde8] overflow-hidden" dir="rtl">
              <div className="px-4 py-3 border-b border-[#f0eaf3] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-amber-50 border border-amber-200/80 text-amber-700 flex items-center justify-center shrink-0">
                    <Cake className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-xs sm:text-sm font-black text-[#341648] truncate">
                      یادآوری تولد همکاران · {toPersianDigits(upcomingBirthdays.length)} نفر در ۷ روز آینده
                    </h3>
                    <p className="text-[11px] text-gray-500 mt-0.5 truncate">
                      ارسال پیامک تبریک تولد یا مناسبت‌ها با نام همکار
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
                      className="min-h-[40px] px-3.5 py-2 rounded-xl text-white text-xs font-bold flex items-center gap-1.5 whitespace-nowrap transition-opacity hover:opacity-90"
                      style={{ backgroundColor: accentColor }}
                    >
                      <Send className="w-3.5 h-3.5 shrink-0" />
                      <span>تبریک به همه</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      if (currentUser) dismissBirthdayBannerToday(currentUser.id);
                      setBirthdayDismissTick((n) => n + 1);
                    }}
                    className="min-w-[40px] min-h-[40px] rounded-xl text-gray-400 hover:text-gray-700 hover:bg-gray-100 flex items-center justify-center"
                    title="مخفی کردن تا فردا"
                    aria-label="بستن یادآوری تولد امروز"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="divide-y divide-[#f2ebf4]">
                {upcomingBirthdays.slice(0, 6).map((item) => {
                  const greeted = wasStaffGreetedRecently(item.staff, smsLogs, 10);
                  const schoolNames = getStaffSchoolNames(item.staff, schools).join('، ');
                  return (
                    <div
                      key={item.staff.id}
                      className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs"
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
                          <div className="w-9 h-9 rounded-xl bg-[#fcfaff] border border-[#e5dde8] text-[#62205f] flex items-center justify-center shrink-0">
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
                          className="min-h-[36px] px-3 py-1.5 rounded-xl bg-[#fcfaff] border border-purple-200 hover:bg-purple-50 text-[#62205f] text-xs font-bold shrink-0 whitespace-nowrap"
                        >
                          {greeted ? 'ارسال مجدد' : 'ارسال تبریک'}
                        </button>
                      ) : (
                        <span className="text-[11px] text-rose-600 font-semibold shrink-0 whitespace-nowrap">
                          بدون موبایل معتبر
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* 3. Live Operational & Financial Pulse Strip */}
          <section className="bg-white rounded-2xl border border-[#e5dde8] overflow-hidden" dir="rtl">
            <div className="px-4 py-2.5 border-b border-[#f0eaf3] flex items-center justify-between gap-2">
              <div className="text-xs font-black text-[#341648]">
                نمای لحظه‌ای · {isSenior ? 'کل مجموعه مدارس' : roleTitle}
              </div>
              <button
                type="button"
                onClick={() => {
                  playClickSound();
                  setCurrentScreen('finance_overview');
                }}
                className="text-xs font-bold text-[#62205f] hover:underline flex items-center gap-1 whitespace-nowrap shrink-0"
                style={{ color: accentColor }}
              >
                <span>گزارش تحلیلی و بدهکاران</span>
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 divide-x divide-x-reverse divide-[#f0eaf3]">
              <button
                type="button"
                onClick={() => {
                  playClickSound();
                  setCurrentScreen('students');
                }}
                className="p-3.5 sm:px-4 text-right hover:bg-[#fcfaff] transition-colors"
              >
                <div className="text-[11px] text-gray-500 font-medium">دانش‌آموزان در محدوده</div>
                <div className="text-base sm:text-lg font-black text-[#341648] mt-1 font-mono tabular-nums">
                  {toPersianDigits(pulseMetrics.studentCount)} نفر
                </div>
                <div className="text-[11px] text-rose-700 font-semibold mt-0.5 font-mono tabular-nums">
                  {toPersianDigits(pulseMetrics.debtorsCount)} دانش‌آموز بدهکار
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  playClickSound();
                  setCurrentScreen('tuition');
                }}
                className="p-3.5 sm:px-4 text-right hover:bg-[#fcfaff] transition-colors"
              >
                <div className="text-[11px] text-gray-500 font-medium">وصولی شهریه</div>
                <div className="text-base sm:text-lg font-black text-emerald-700 mt-1 font-mono tabular-nums">
                  {formatRial(pulseMetrics.totalCollected)} <span className="text-[11px] font-sans font-normal">ریال</span>
                </div>
                <div className="text-[11px] text-emerald-700 font-semibold mt-0.5 font-mono tabular-nums">
                  {toPersianDigits(pulseMetrics.collectionRate)}٪ از شهریه مصوب
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  playClickSound();
                  setCurrentScreen('finance_overview');
                }}
                className="p-3.5 sm:px-4 text-right hover:bg-[#fcfaff] transition-colors"
              >
                <div className="text-[11px] text-gray-500 font-medium">مانده بدهی معوقه</div>
                <div className="text-base sm:text-lg font-black text-rose-700 mt-1 font-mono tabular-nums">
                  {formatRial(pulseMetrics.outstandingDebt)} <span className="text-[11px] font-sans font-normal">ریال</span>
                </div>
                <div className="text-[11px] text-gray-500 mt-0.5">
                  مطالبات ثبت‌شده از اولیا
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  playClickSound();
                  setCurrentScreen('report');
                }}
                className="p-3.5 sm:px-4 text-right hover:bg-[#fcfaff] transition-colors"
              >
                <div className="text-[11px] text-gray-500 font-medium">هزینه‌ها و کمک به مجموعه</div>
                <div className="text-base sm:text-lg font-black text-amber-800 mt-1 font-mono tabular-nums">
                  {formatRial(pulseMetrics.totalExpenses)} <span className="text-[11px] font-sans font-normal">ریال</span>
                </div>
                <div className="text-[11px] text-teal-700 font-semibold mt-0.5 font-mono tabular-nums">
                  کمک‌ها: {formatRial(pulseMetrics.totalContributions)} ریال
                </div>
              </button>
            </div>
          </section>

          {/* 4. Categorized Command & Workflow Hub */}
          <section className="space-y-3.5" dir="rtl">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5">
              {/* Category Filter Bar */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 md:pb-0">
                {(
                  [
                    { id: 'all', label: 'همه بخش‌ها' },
                    { id: 'operations', label: 'عملیات روزانه' },
                    { id: 'ledger', label: 'بانک و دفاتر' },
                    { id: 'people', label: 'افراد و پیامک' },
                    { id: 'management', label: 'گزارش و مدیریت' },
                  ] as const
                ).map((tab) => {
                  const active = activeCategory === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => {
                        playClickSound();
                        setActiveCategory(tab.id);
                      }}
                      className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 transition-colors border ${
                        active
                          ? 'text-white border-transparent'
                          : 'bg-white text-[#341648] border-[#e5dde8] hover:border-[#cbb6d2]'
                      }`}
                      style={active ? { backgroundColor: accentColor } : undefined}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              {/* Quick Jump Search */}
              <div className="relative w-full md:w-64 shrink-0">
                <Search className="w-4 h-4 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={moduleSearchQuery}
                  onChange={(e) => setModuleSearchQuery(e.target.value)}
                  placeholder="جستجوی سریع بخش (مثلاً چک، حقوق...)"
                  className="w-full min-h-[40px] pr-9 pl-8 py-2 rounded-xl bg-white border border-[#e5dde8] text-xs text-[#341648] placeholder:text-gray-400 focus:outline-hidden focus:border-[#62205f]"
                />
                {moduleSearchQuery && (
                  <button
                    type="button"
                    onClick={() => setModuleSearchQuery('')}
                    className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 p-0.5"
                    aria-label="پاک کردن جستجو"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {filteredCategories.length === 0 ? (
              <div className="bg-white rounded-2xl border border-[#e5dde8] p-8 text-center space-y-2">
                <div className="text-sm font-bold text-[#341648]">بخشی با این عبارت پیدا نشد</div>
                <p className="text-xs text-gray-500">عبارت دیگری جستجو کنید یا فیلتر دسته‌بندی را روی «همه بخش‌ها» بگذارید.</p>
                <button
                  type="button"
                  onClick={() => {
                    setModuleSearchQuery('');
                    setActiveCategory('all');
                  }}
                  className="mt-1 px-4 py-2 rounded-xl text-xs font-bold text-white"
                  style={{ backgroundColor: accentColor }}
                >
                  نمایش همه بخش‌ها
                </button>
              </div>
            ) : (
              <div
                className={`grid gap-4 ${
                  activeCategory === 'all' && !moduleSearchQuery.trim()
                    ? 'grid-cols-1 lg:grid-cols-2'
                    : 'grid-cols-1'
                }`}
              >
                {filteredCategories.map((category) => (
                  <div
                    key={category.id}
                    className="bg-white rounded-2xl border border-[#e5dde8] overflow-hidden flex flex-col"
                  >
                    <div className="px-4 py-3 border-b border-[#f0eaf3] flex items-center justify-between gap-2 bg-[#fcfaff]">
                      <div>
                        <h2 className="text-sm font-black text-[#341648]">{category.title}</h2>
                        <p className="text-[11px] text-gray-500 mt-0.5">{category.subtitle}</p>
                      </div>
                      <span className="text-[11px] text-gray-400 font-mono tabular-nums shrink-0">
                        {toPersianDigits(category.items.length)} بخش
                      </span>
                    </div>

                    <div
                      className={`p-2.5 grid gap-1.5 ${
                        activeCategory !== 'all' || moduleSearchQuery.trim()
                          ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'
                          : 'grid-cols-1 sm:grid-cols-2'
                      }`}
                    >
                      {category.items.map((item) => {
                        const Icon = item.icon;
                        const countTone =
                          item.badgeTone === 'rose'
                            ? 'text-rose-700'
                            : item.badgeTone === 'purple'
                            ? 'text-[#62205f]'
                            : 'text-amber-700';

                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => handleWorkflowItemClick(item.id)}
                            className="min-h-[56px] px-3 py-2.5 rounded-xl bg-[#fcfaff] hover:bg-[#f4ebf7] border border-transparent hover:border-[#dccae2] flex items-center gap-3 text-right transition-colors group"
                          >
                            <div className="w-9 h-9 rounded-xl bg-white border border-[#eadfed] flex items-center justify-center shrink-0">
                              <Icon className={`w-4 h-4 ${item.iconColor}`} />
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-bold text-[#341648] truncate">
                                  {item.label}
                                </span>
                                {item.badgeCount !== undefined && item.badgeCount > 0 && (
                                  <span className={`text-[11px] font-black font-mono tabular-nums shrink-0 ${countTone}`}>
                                    {toPersianDigits(item.badgeCount)} مورد
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-gray-500 truncate mt-0.5">
                                {item.description}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}

      {/* 5. Financial Overview & Debtors (overviewOnly mode) */}
      {overviewOnly && (
        <>
          <div className="bg-white rounded-2xl p-4 sm:p-5 border border-[#e5dde8] space-y-5" dir="rtl">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3 border-b border-[#f0eaf3] gap-2">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-purple-50 border border-purple-200 flex items-center justify-center text-[#62205f] shrink-0">
                  <TrendingUp className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-black text-[#341648]">
                    صورت وضعیت مالی و عملکرد {isSenior && selectedFinancialSchoolId === 0 ? 'کل مجموعه مدارس' : ''}
                  </h3>
                  <p className="text-[11px] text-gray-500">
                    گزارش تفکیکی درآمدها، وصولی‌ها، بدهی‌ها و هزینه‌های عملیاتی
                  </p>
                </div>
              </div>

              {isSenior ? (
                <div className="flex items-center gap-2 self-start sm:self-auto">
                  <span className="text-xs text-gray-500 font-bold shrink-0">مرکز:</span>
                  <SchoolSelect
                    schools={schools}
                    value={selectedFinancialSchoolId}
                    onChange={(value) => setSelectedFinancialSchoolId(Number(value))}
                    className="min-h-[40px] px-3 py-1.5 rounded-xl border border-[#e5dde8] bg-[#fcfaff] text-xs font-bold text-[#341648] focus:border-[#62205f] outline-hidden"
                    includeAll
                    allValue={0}
                    allLabel="همه مراکز و مهدها (کل مجموعه)"
                  />
                </div>
              ) : (
                <div className="text-xs text-[#62205f] font-bold">
                  {currentUser?.school_name}
                </div>
              )}
            </div>

            {/* Clean Hairline KPI Strip */}
            <div className="rounded-2xl border border-[#e5dde8] bg-[#fcfaff] overflow-hidden grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 divide-y sm:divide-y-0 divide-x divide-x-reverse divide-[#eae0ed]">
              <div className="p-3.5">
                <div className="text-[11px] text-gray-500 font-medium">شهریه مصوب</div>
                <div className="text-sm sm:text-base font-black text-[#341648] mt-1 font-mono tabular-nums">
                  {formatRial(financialMetrics.totalTuitionAssigned)}
                </div>
                <div className="text-[11px] text-gray-400 mt-0.5">ریال</div>
              </div>

              <div className="p-3.5">
                <div className="text-[11px] text-emerald-800 font-medium">وصولی کل شهریه</div>
                <div className="text-sm sm:text-base font-black text-emerald-700 mt-1 font-mono tabular-nums">
                  {formatRial(financialMetrics.totalTuitionCollected)}
                </div>
                <div className="text-[11px] text-emerald-700 mt-0.5 font-mono tabular-nums">
                  {toPersianDigits(financialMetrics.collectionRate)}٪ وصول شده
                </div>
              </div>

              <div className="p-3.5">
                <div className="text-[11px] text-teal-800 font-medium">کمک به مجموعه</div>
                <div className="text-sm sm:text-base font-black text-teal-700 mt-1 font-mono tabular-nums">
                  {formatRial(financialMetrics.totalContributions)}
                </div>
                <div className="text-[11px] text-teal-700 mt-0.5">هدایا و مشارکت‌ها</div>
              </div>

              <div className="p-3.5">
                <div className="text-[11px] text-rose-800 font-medium">مانده بدهی معوقه</div>
                <div className="text-sm sm:text-base font-black text-rose-700 mt-1 font-mono tabular-nums">
                  {formatRial(financialMetrics.totalOutstandingDebt)}
                </div>
                <div className="text-[11px] text-rose-600 mt-0.5">مطالبات از اولیا</div>
              </div>

              <div className="p-3.5 col-span-2 sm:col-span-1">
                <div className="text-[11px] text-amber-900 font-medium">جمع کل هزینه‌ها</div>
                <div className="text-sm sm:text-base font-black text-amber-800 mt-1 font-mono tabular-nums">
                  {formatRial(financialMetrics.totalExpenses)}
                </div>
                <div className="text-[11px] text-amber-700 mt-0.5">عملیاتی و تن‌خواه</div>
              </div>
            </div>

            {/* Collection Rate Progress */}
            <div className="space-y-1.5">
              <div className="flex justify-between text-xs text-gray-600 font-medium">
                <span>درصد وصول شهریه‌های مصوب</span>
                <span className="font-mono tabular-nums font-bold text-emerald-700">
                  {toPersianDigits(financialMetrics.collectionRate)}٪
                </span>
              </div>
              <div className="w-full bg-gray-200 rounded-full h-2 overflow-hidden">
                <div
                  className="bg-emerald-600 h-2 rounded-full transition-all duration-500"
                  style={{ width: `${financialMetrics.collectionRate}%` }}
                />
              </div>
            </div>

            {/* Chart & Expense Breakdown */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
              <div className="border border-[#ede5ef] rounded-2xl p-3.5 space-y-2">
                <div className="text-xs font-bold text-[#341648]">
                  مقایسه وضعیت مالی (میلیون ریال)
                </div>
                <div className="h-44 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={financialMetrics.comparisonData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                      <XAxis dataKey="name" tick={{ fontSize: 10 }} />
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

              <div className="border border-[#ede5ef] rounded-2xl p-3.5 space-y-2 flex flex-col justify-between">
                <div className="text-xs font-bold text-[#341648] flex items-center justify-between">
                  <span>تفکیک هزینه‌ها به سرفصل‌ها</span>
                  <span className="text-[11px] text-gray-500 font-normal">
                    {toPersianDigits(financialMetrics.expenseCategoryData.length)} سرفصل هزینه
                  </span>
                </div>

                {financialMetrics.expenseCategoryData.length === 0 ? (
                  <div className="p-6 text-center text-xs text-gray-400">
                    هزینه‌ای برای این مرکز ثبت نشده است.
                  </div>
                ) : (
                  <div className="divide-y divide-[#f2ebf4] max-h-44 overflow-y-auto pr-1">
                    {financialMetrics.expenseCategoryData.map((cat, idx) => {
                      const percent = financialMetrics.totalExpenses > 0
                        ? Math.round((cat.value / financialMetrics.totalExpenses) * 100)
                        : 0;
                      return (
                        <div key={idx} className="flex items-center justify-between py-2 text-[11px]">
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className="w-2.5 h-2.5 rounded-full shrink-0"
                              style={{ backgroundColor: CHART_COLORS[idx % CHART_COLORS.length] }}
                            />
                            <span className="truncate text-gray-800 font-medium">{cat.name}</span>
                          </div>
                          <div className="flex items-center gap-2 shrink-0 font-mono tabular-nums">
                            <span className="text-gray-500 text-[10px]">({toPersianDigits(percent)}٪)</span>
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

          {isSenior && selectedFinancialSchoolId === 0 && (
            <div className="bg-white rounded-2xl p-4 sm:p-5 border border-[#e5dde8] space-y-3" dir="rtl">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-black text-[#341648]">مقایسه عملکرد مالی مدارس</h3>
                  <p className="text-[11px] text-gray-500 mt-0.5">مقایسه وصول شهریه، بدهی و هزینه‌ها در تمام واحدهای آموزشی</p>
                </div>
                <span className="text-[11px] font-bold text-[#62205f]">مدیریت ارشد</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[680px] text-xs text-right">
                  <thead>
                    <tr className="text-gray-500 border-b border-gray-200">
                      <th className="py-2.5 px-2 font-bold">مدرسه</th>
                      <th className="py-2.5 px-2 font-bold">شهریه مصوب</th>
                      <th className="py-2.5 px-2 font-bold">وصولی</th>
                      <th className="py-2.5 px-2 font-bold">کمک به مجموعه</th>
                      <th className="py-2.5 px-2 font-bold">درصد وصول</th>
                      <th className="py-2.5 px-2 font-bold">مانده بدهی</th>
                      <th className="py-2.5 px-2 font-bold">هزینه‌ها</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {schools.filter((school) => school.active).map((school) => {
                      const schoolTransactions = transactions.filter((t) => t.school_id === school.id && t.review_status !== 'rejected');
                      const assigned = schoolTransactions.filter((t) => t.kind === 'شهریه_بدهی').reduce((sum, t) => sum + (t.debit || 0), 0);
                      const collected = schoolTransactions.filter((t) => t.kind === 'شهریه').reduce((sum, t) => sum + (t.credit || 0), 0);
                      const contributions = schoolTransactions.filter((t) => t.kind === 'کمک به مجموعه').reduce((sum, t) => sum + (t.credit || t.amount || 0), 0);
                      const expenses = schoolTransactions.filter((t) => t.kind === 'هزینه').reduce((sum, t) => sum + (t.debit || t.amount || 0), 0);
                      const outstanding = students
                        .filter((student) => student.school_id === school.id)
                        .reduce((sum, student) => sum + Math.max(0, getStudentBalance(student.id).balance), 0);
                      const rate = assigned > 0 ? Math.min(100, Math.round((collected / assigned) * 100)) : 100;
                      return (
                        <tr key={school.id}>
                          <td className="py-2.5 px-2 font-bold text-[#341648]">{school.name}</td>
                          <td className="py-2.5 px-2 font-mono tabular-nums">{formatRial(assigned)}</td>
                          <td className="py-2.5 px-2 font-mono tabular-nums text-emerald-700">{formatRial(collected)}</td>
                          <td className="py-2.5 px-2 font-mono tabular-nums text-teal-700">{formatRial(contributions)}</td>
                          <td className="py-2.5 px-2 font-mono tabular-nums">
                            <span className={rate < 50 ? 'text-rose-700 font-bold' : 'text-emerald-700 font-bold'}>
                              {toPersianDigits(rate)}٪
                            </span>
                          </td>
                          <td className="py-2.5 px-2 font-mono tabular-nums text-rose-700">{formatRial(outstanding)}</td>
                          <td className="py-2.5 px-2 font-mono tabular-nums">{formatRial(expenses)}</td>
                        </tr>
                      );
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
                          <td className="py-2.5 px-2 font-mono tabular-nums font-bold text-teal-800">{formatRial(headquartersContribs)}</td>
                          <td className="py-2.5 px-2 text-gray-400">—</td>
                          <td className="py-2.5 px-2 font-mono text-gray-400">—</td>
                          <td className="py-2.5 px-2 font-mono text-gray-400">—</td>
                        </tr>
                      );
                    })()}
                  </tbody>
                </table>
              </div>
              <p className="text-[11px] text-gray-500">
                درصد وصول از نسبت وصولی به شهریه مصوب محاسبه می‌شود؛ مانده بدهی بر اساس مانده حساب دانش‌آموزان است.
              </p>
            </div>
          )}

          <TuitionMonthlyChart transactions={financialTxs} accentColor={accentColor} />

          {/* Sortable Full Debtors List */}
          <div className="bg-white rounded-2xl p-4 sm:p-5 border border-[#e5dde8] space-y-4" dir="rtl">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3 border-b border-[#f0eaf3] gap-2">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-rose-50 border border-rose-200 flex items-center justify-center text-rose-600 shrink-0">
                  <AlertCircle className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-black text-[#341648]">
                    لیست بدهکاران شهریه · {toPersianDigits(gradeFilteredDebtors.length)} نفر
                  </h3>
                  <p className="text-[11px] text-gray-500">
                    پیگیری مطالبات اولیا و ثبت پرداخت شهریه
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={selectedDebtorGrade}
                  onChange={(e) => setSelectedDebtorGrade(e.target.value)}
                  className="min-h-[38px] px-2.5 py-1.5 rounded-xl border border-[#e5dde8] bg-[#fcfaff] text-xs font-bold text-[#341648]"
                  aria-label="فیلتر پایه تحصیلی بدهکاران"
                >
                  <option value="all">همه پایه‌ها</option>
                  {debtorGradeOptions.map((grade) => (
                    <option key={grade} value={grade}>پایه {grade}</option>
                  ))}
                </select>

                <div className="flex items-center gap-1 bg-[#fcfaff] min-h-[38px] px-2.5 py-1 rounded-xl border border-[#e5dde8] text-xs">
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
                  type="button"
                  onClick={() => setShowAllDebtors(!showAllDebtors)}
                  className="text-xs font-bold hover:underline px-2 py-1"
                  style={{ color: accentColor }}
                >
                  {showAllDebtors ? 'نمایش خلاصه (۵ نفر)' : `مشاهده همه (${toPersianDigits(gradeFilteredDebtors.length)} نفر)`}
                </button>
              </div>
            </div>

            {gradeDebtorSummary.length > 0 && (
              <div className="space-y-2">
                <div className="text-xs font-bold text-[#341648]">خلاصه بدهکاران به تفکیک پایه</div>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
                  {gradeDebtorSummary.map((item) => (
                    <button
                      key={item.grade}
                      type="button"
                      onClick={() => setSelectedDebtorGrade(selectedDebtorGrade === item.grade ? 'all' : item.grade)}
                      className={`rounded-xl border p-2.5 text-right transition-colors ${
                        selectedDebtorGrade === item.grade
                          ? 'border-[#62205f] bg-purple-50'
                          : 'border-[#e5dde8] bg-[#fcfaff] hover:border-purple-300'
                      }`}
                    >
                      <div className="text-[11px] text-gray-500">پایه {item.grade}</div>
                      <div className="text-xs font-black text-[#341648] mt-1">{toPersianDigits(item.count)} بدهکار</div>
                      <div className="text-[11px] font-bold text-rose-700 mt-0.5 font-mono tabular-nums">
                        {formatRial(item.debt)} ریال
                      </div>
                    </button>
                  ))}
                </div>
                {selectedDebtorGrade !== 'all' && (
                  <button
                    type="button"
                    onClick={() => setSelectedDebtorGrade('all')}
                    className="text-xs font-bold text-purple-700 hover:underline"
                  >
                    حذف فیلتر پایه
                  </button>
                )}
              </div>
            )}

            <PersianSearchInput
              value={debtorSearchQuery}
              onChange={setDebtorSearchQuery}
              placeholder="جستجوی نام دانش‌آموز، کد ملی، نام مدرسه یا شماره تماس اولیا..."
              accentColor={accentColor}
              buttonLabel="جستجو"
            />

            {displayedDebtors.length === 0 ? (
              <div className="p-6 text-center text-xs text-gray-400 bg-[#fcfaff] rounded-xl border border-[#ede5ef]">
                هیچ دانش‌آموزی با شرایط انتخابی دارای بدهی معوقه نیست.
              </div>
            ) : (
              <div className="divide-y divide-[#f0eaf3] rounded-2xl border border-[#e5dde8] overflow-hidden">
                {displayedDebtors.map((item, idx) => (
                  <div
                    key={item.student.id}
                    className="p-3.5 bg-white hover:bg-[#fcfaff] transition-colors flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 text-xs"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-7 h-7 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 font-bold font-mono tabular-nums text-xs flex items-center justify-center shrink-0">
                        {toPersianDigits(idx + 1)}
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-[#341648] text-xs sm:text-sm">{item.student.name}</span>
                          <span className="text-[11px] text-[#62205f] font-semibold">پایه {item.student.grade}</span>
                          {isSenior && item.student.school_name && (
                            <span className="text-[11px] text-gray-500">· {item.student.school_name}</span>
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
                        <div className="text-[11px] text-gray-500">مانده بدهی</div>
                        <div className="font-mono tabular-nums font-black text-rose-700 text-xs sm:text-sm">
                          {formatRial(item.debt)} ریال
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setNavHint('statement', `student:${item.student.id}`);
                            setCurrentScreen('statement');
                          }}
                          className="min-h-[36px] inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#fcfaff] border border-purple-200 text-[#62205f] font-bold text-[11px] hover:bg-purple-50 whitespace-nowrap"
                          title="مشاهده گردش حساب دانش‌آموز"
                        >
                          <FileText className="w-3.5 h-3.5 shrink-0" />
                          <span>گردش حساب</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setCurrentScreen('sms_reminders')}
                          className="min-w-[36px] min-h-[36px] rounded-xl text-white flex items-center justify-center hover:opacity-90 transition-opacity"
                          style={{ backgroundColor: accentColor }}
                          title="ارسال پیامک یادآوری بدهی"
                          aria-label="ارسال پیامک یادآوری بدهی"
                        >
                          <MessageSquare className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}

      {/* Modals */}
      <ManagerFeedbackModal
        isOpen={isFeedbackModalOpen}
        onClose={() => setIsFeedbackModalOpen(false)}
        defaultTab={feedbackModalDefaultTab}
      />

      <StaffOccasionSmsModal
        isOpen={staffSmsModal.open}
        onClose={() => setStaffSmsModal({ open: false })}
        initialTemplateId={staffSmsModal.templateId}
        initialSelectedStaffIds={staffSmsModal.staffIds}
        initialAudienceFilter={staffSmsModal.audience}
      />

      <VoiceTransactionModal
        isOpen={isVoiceModalOpen}
        onClose={() => setIsVoiceModalOpen(false)}
      />

      <ComplexContributionModal
        isOpen={isContributionModalOpen}
        onClose={() => setIsContributionModalOpen(false)}
        onSuccess={(msg) => setContributionSuccessNotice(msg)}
      />
    </div>
  );
};

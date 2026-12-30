import React, { useState, useMemo, useDeferredValue, useEffect } from 'react';
import SchoolSelect from '../SchoolSelect';
import { useApp, useSyncProgress } from '../../context/AppContext';
import { useBackClose } from '../../hooks/useBackClose';
import { matchesStudentSearch } from '../../utils/studentSearch';
import { DashboardClock } from '../DashboardClock';
import { FailedSyncDialog } from '../FailedSyncDialog';
import { describeFailedItem } from '../../utils/outboxDescribe';
import { TuitionMonthlyChart } from '../TuitionMonthlyChart';
import { ManagerFeedbackModal } from '../ManagerFeedbackModal';
import { StaffOccasionSmsModal, type AudienceFilter } from '../StaffOccasionSmsModal';
import { StudentBirthdaySmsModal } from '../StudentBirthdaySmsModal';
import { getUpcomingStudentBirthdays, wasStudentBirthdayGreetedRecently } from '../../utils/studentBirthdays';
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
  Database,
  CheckCircle2,
  MessageSquare,
  GraduationCap,
  X,
  ArrowRight,
  ArrowUpDown,
  TrendingUp,
  Lock,
  Loader2,
  Cake,
  Send,
  Mic,
  User as UserIcon,
  HeartHandshake,
  ChevronLeft,
  ChevronDown,
  ChevronUp,
  FileBarChart2,
  PlayCircle,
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
import { getThemePalette } from '../../utils/themeColors';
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

const BASE_CHART_COLORS = ['#62205f', '#10b981', '#f59e0b', '#3b82f6', '#ec4899', '#8b5cf6', '#14b8a6', '#f43f5e'];

type HubTabId = 'finance' | 'bank' | 'people' | 'admin';

interface DockItem {
  id: string;
  label: string;
  subtitle: string;
  icon: LucideIcon;
  iconClass: string;
  tileBgClass: string;
  useThemeAccent?: boolean;
  badgeCount?: number;
  badgeTone?: 'amber' | 'rose' | 'purple';
}

const DashboardSyncStrip: React.FC = React.memo(() => {
  const { syncProgress, syncStageText } = useSyncProgress();
  return (
    <div className="rounded-2xl px-3.5 py-2 bg-amber-50 border border-amber-200 space-y-1.5" dir="rtl">
      <div className="flex items-center justify-between text-[11px] text-amber-900 font-bold">
        <span>{syncStageText || 'در حال همگام‌سازی داده‌ها...'}</span>
        <span className="tabular-nums">{toPersianDigits(syncProgress)}٪</span>
      </div>
      <div className="w-full h-1.5 bg-amber-200/70 rounded-full overflow-hidden">
        <div
          className="h-full bg-amber-600 transition-transform duration-300 origin-right rounded-full"
          style={{ transform: `scaleX(${Math.max(0.06, Math.min(1, syncProgress / 100))})` }}
        />
      </div>
    </div>
  );
});

export const DashboardScreen: React.FC<{ overviewOnly?: boolean }> = ({ overviewOnly = false }) => {
  const {
    currentUser,
    setCurrentScreen,
    dashboardHubTab,
    setDashboardHubTab,
    goBack,
    accentColor,
    schools,
    students,
    transactions,
    cheques,
    bankTransactions,
    getStudentBalance,
    syncStatus,
    syncError,
    pendingSyncCount,
    failedSyncItems,
    retryFailedSync,
    dismissFailedSync,
    feedbacks,
    staffMembers,
    smsLogs,
    isOfflineSession,
    reauthenticateOnline,
  } = useApp();

  const theme = useMemo(() => getThemePalette(accentColor), [accentColor]);
  const CHART_COLORS = useMemo(() => [theme.accent, ...BASE_CHART_COLORS.slice(1)], [theme.accent]);
  const activeHubTab = dashboardHubTab;
  const setActiveHubTab = setDashboardHubTab;
  const isSenior = currentUser?.role === 'senior' || currentUser?.role === 'admin';

  const [reauthOpen, setReauthOpen] = useState(false);
  useBackClose(reauthOpen, () => { if (!reauthBusy) setReauthOpen(false); });
  const [reauthPassword, setReauthPassword] = useState('');
  const [reauthBusy, setReauthBusy] = useState(false);
  const [reauthError, setReauthError] = useState('');

  const [openFailedKey, setOpenFailedKey] = useState<string | null>(null);
  const openFailed = openFailedKey ? failedSyncItems.find((i) => i.key === openFailedKey) : undefined;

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
  const [studentBirthdaySmsModal, setStudentBirthdaySmsModal] = useState<{
    open: boolean;
    studentIds?: number[];
  }>({ open: false });
  const [isVoiceModalOpen, setIsVoiceModalOpen] = useState(false);
  const [birthdayDismissTick, setBirthdayDismissTick] = useState(0);

  const [alertsExpanded, setAlertsExpanded] = useState(false);

  const upcomingBirthdays = useMemo(
    () => getUpcomingStaffBirthdays(staffMembers, currentUser, schools, 7),
    [staffMembers, currentUser, schools]
  );

  const upcomingStudentBirthdays = useMemo(
    () => getUpcomingStudentBirthdays(students, currentUser, schools, 7),
    [students, currentUser, schools]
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

  const baseStudents = useMemo(() => {
    if (isSenior) return students;
    return students.filter((s) => Number(s.school_id) === Number(currentUser?.school_id));
  }, [students, isSenior, currentUser]);

  const financialStudents = useMemo(() => {
    if (Number(selectedFinancialSchoolId) === 0) return baseStudents;
    return baseStudents.filter((s) => Number(s.school_id) === Number(selectedFinancialSchoolId));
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

  const heroDebtorsCount = useMemo(
    () => financialStudents.filter((s) => getStudentBalance(s.id).balance > 0).length,
    [financialStudents, getStudentBalance]
  );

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

  const gradeFilteredDebtors = useMemo(
    () => (selectedDebtorGrade === 'all'
      ? debtorsList
      : debtorsList.filter((item) => item.student.grade === selectedDebtorGrade)),
    [debtorsList, selectedDebtorGrade]
  );
  const displayedDebtors = useMemo(
    () => (showAllDebtors ? gradeFilteredDebtors : gradeFilteredDebtors.slice(0, 5)),
    [showAllDebtors, gradeFilteredDebtors]
  );

  const hubTabs: Array<{ id: HubTabId; label: string; items: DockItem[] }> = useMemo(() => {
    const outboxTotal = pendingSyncCount + failedSyncItems.length;
    return [
      {
        id: 'finance',
        label: 'اسناد و گزارش',
        items: [
          {
            id: 'transactions',
            label: 'دفتر تراکنش‌ها',
            subtitle: 'مشاهده، ویرایش و تأیید اسناد',
            icon: ArrowLeftRight,
            iconClass: 'text-indigo-700',
            tileBgClass: 'bg-indigo-50',
            badgeCount: isSenior && pendingReviewCount > 0 ? pendingReviewCount : undefined,
            badgeTone: 'amber',
          },
          {
            id: isSenior ? 'cheques' : 'cheque_list',
            label: isSenior ? 'مدیریت چک‌ها' : 'فهرست چک‌ها',
            subtitle: 'چک‌های صیادی و سررسیدها',
            icon: FileCheck,
            iconClass: 'text-amber-700',
            tileBgClass: 'bg-amber-50',
            badgeCount: isSenior && chequeAlertTotal > 0 ? chequeAlertTotal : undefined,
            badgeTone: 'amber',
          },
          {
            id: 'statement',
            label: 'گردش حساب',
            subtitle: 'صورت‌حساب دقیق دانش‌آموزان',
            icon: BookOpen,
            iconClass: 'text-teal-700',
            tileBgClass: 'bg-teal-50',
          },
          {
            id: 'finance_overview',
            label: 'بدهکاران و آمار',
            subtitle: 'فهرست مطالبات و نمودار وصول',
            icon: TrendingUp,
            iconClass: 'text-rose-700',
            tileBgClass: 'bg-rose-50',
          },
          {
            id: 'report',
            label: 'صورت سود و زیان',
            subtitle: 'تراز درآمد و هزینه‌های مراکز',
            icon: FileBarChart2,
            iconClass: 'text-emerald-700',
            tileBgClass: 'bg-emerald-50',
          },
          {
            id: 'voice_tx',
            label: 'دستیار صوتی',
            subtitle: 'ثبت گفتاری شهریه و هزینه',
            icon: Mic,
            iconClass: '',
            tileBgClass: '',
            useThemeAccent: true,
          },
        ],
      },
      {
        id: 'bank',
        label: 'بانک و تن‌خواه',
        items: [
          {
            id: 'bank_todo',
            label: 'اقدام بانکی',
            subtitle: 'ثبت واریزی و برداشت‌های باز',
            icon: Landmark,
            iconClass: 'text-amber-700',
            tileBgClass: 'bg-amber-50',
          },
          {
            id: 'claim',
            label: 'طلب تن‌خواه',
            subtitle: 'مانده تسویه و کارکرد تن‌خواه',
            icon: Wallet,
            iconClass: 'text-rose-700',
            tileBgClass: 'bg-rose-50',
          },
          ...(isSenior
            ? [
                {
                  id: 'bank',
                  label: 'تطبیق بانک',
                  subtitle: 'مغایرت‌گیری صورتحساب بانکی',
                  icon: Landmark,
                  iconClass: 'text-emerald-700',
                  tileBgClass: 'bg-emerald-50',
                },
                {
                  id: 'bank_accounts',
                  label: 'حساب‌های بانکی',
                  subtitle: 'تعریف شماره‌حساب و موجودی',
                  icon: Landmark,
                  iconClass: 'text-teal-700',
                  tileBgClass: 'bg-teal-50',
                },
                {
                  id: 'transfers_loans',
                  label: 'انتقال و قرض',
                  subtitle: 'جابه‌جایی بین بانکی و قرض‌ها',
                  icon: ArrowLeftRight,
                  iconClass: 'text-amber-700',
                  tileBgClass: 'bg-amber-50',
                },
                {
                  id: 'export',
                  label: 'خروجی پارسیان',
                  subtitle: 'فایل اکسل سند حسابداری',
                  icon: FileSpreadsheet,
                  iconClass: 'text-indigo-700',
                  tileBgClass: 'bg-indigo-50',
                },
              ]
            : []),
        ],
      },
      {
        id: 'people',
        label: 'افراد و پیامک',
        items: [
          {
            id: 'students',
            label: 'دانش‌آموزان',
            subtitle: 'پرونده، پایه و کد تفضیلی',
            icon: Users,
            iconClass: 'text-blue-700',
            tileBgClass: 'bg-blue-50',
          },
          {
            id: 'staff',
            label: 'پرسنل و حقوق',
            subtitle: 'حضور، فیش حقوقی و بیمه',
            icon: GraduationCap,
            iconClass: 'text-amber-700',
            tileBgClass: 'bg-amber-50',
          },
          {
            id: 'sms_reminders',
            label: 'پیامک شهریه',
            subtitle: 'یادآوری هوشمند به اولیا',
            icon: MessageSquare,
            iconClass: '',
            tileBgClass: '',
            useThemeAccent: true,
          },
          {
            id: 'announcements',
            label: 'پیام به والدین',
            subtitle: 'ارسال پیامک مناسبتی و گروهی',
            icon: Megaphone,
            iconClass: 'text-orange-700',
            tileBgClass: 'bg-orange-50',
          },
          {
            id: 'staff_sms',
            label: 'پیامک همکاران',
            subtitle: 'تبریک تولد و مناسبت پرسنل',
            icon: Cake,
            iconClass: 'text-rose-700',
            tileBgClass: 'bg-rose-50',
          },
          ...(isSenior
            ? [
                {
                  id: 'feedback',
                  label: 'صندوق نظرات',
                  subtitle: 'پیام‌ها و پیشنهادهای مدیران',
                  icon: MessageSquarePlus,
                  iconClass: '',
                  tileBgClass: '',
                  useThemeAccent: true,
                  badgeCount: pendingFeedbackCount > 0 ? pendingFeedbackCount : undefined,
                  badgeTone: 'purple' as const,
                },
              ]
            : [
                {
                  id: 'feedback_modal',
                  label: 'ارسال بازخورد',
                  subtitle: 'گزارش پیشنهاد به مدیر ارشد',
                  icon: MessageSquarePlus,
                  iconClass: 'text-rose-700',
                  tileBgClass: 'bg-rose-50',
                },
              ]),
        ],
      },
      {
        id: 'admin',
        label: 'مدیریت و تنظیمات',
        items: [
          {
            id: 'tutorial',
            label: 'فیلم آموزشی مدیران',
            subtitle: 'موشن‌گرافی کامل مراحل مالی',
            icon: PlayCircle,
            iconClass: 'text-indigo-700',
            tileBgClass: 'bg-indigo-50',
          },
          {
            id: 'settings',
            label: 'تنظیمات و امنیت',
            subtitle: 'اثر انگشت، رمز و صداها',
            icon: Settings,
            iconClass: 'text-gray-700',
            tileBgClass: 'bg-gray-100',
          },
          {
            id: 'outbox',
            label: 'صف ارسال ابری',
            subtitle: 'وضعیت اسناد در انتظار ثبت',
            icon: ArrowLeftRight,
            iconClass: 'text-amber-700',
            tileBgClass: 'bg-amber-50',
            badgeCount: outboxTotal > 0 ? outboxTotal : undefined,
            badgeTone: failedSyncItems.length > 0 ? 'rose' : 'amber',
          },
          {
            id: 'activity',
            label: 'تاریخچه فعالیت',
            subtitle: 'گزارش رخدادها و تغییرات',
            icon: ClipboardList,
            iconClass: 'text-slate-700',
            tileBgClass: 'bg-slate-100',
          },
          ...(isSenior
            ? [
                {
                  id: 'managers',
                  label: 'مدیران مدارس',
                  subtitle: 'دسترسی‌ها و کارت تن‌خواه',
                  icon: UserCog,
                  iconClass: 'text-indigo-700',
                  tileBgClass: 'bg-indigo-50',
                },
                {
                  id: 'schools',
                  label: 'واحدهای آموزشی',
                  subtitle: 'شعبه‌ها و کدهای تفصیلی',
                  icon: Building2,
                  iconClass: 'text-amber-700',
                  tileBgClass: 'bg-amber-50',
                },
                {
                  id: 'messages',
                  label: 'ارسال بخشنامه',
                  subtitle: 'اطلاعیه رسمی برای مدیران',
                  icon: Megaphone,
                  iconClass: '',
                  tileBgClass: '',
                  useThemeAccent: true,
                },
                {
                  id: 'google_settings',
                  label: 'تنظیمات گوگل',
                  subtitle: 'اتصال شیت و پشتیبان‌گیری',
                  icon: Database,
                  iconClass: 'text-emerald-700',
                  tileBgClass: 'bg-emerald-50',
                },
              ]
            : []),
        ],
      },
    ];
  }, [
    isSenior,
    pendingReviewCount,
    chequeAlertTotal,
    pendingSyncCount,
    failedSyncItems.length,
    pendingFeedbackCount,
  ]);

  const activeTabObj = hubTabs.find((t) => t.id === activeHubTab) || hubTabs[0];

  const handleDockItemClick = (itemId: string) => {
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

  const hasSyncAlert = Boolean(syncError || failedSyncItems.length > 0 || pendingSyncCount > 0);
  const hasActionQueue =
    (isSenior && pendingReviewCount > 0) ||
    (!isSenior && unseenRejected.length > 0) ||
    (isSenior && chequeAlertTotal > 0) ||
    (isSenior && pendingFeedbackCount > 0) ||
    showDashboardBirthdays ||
    upcomingStudentBirthdays.length > 0 ||
    hasSyncAlert;

  const roleTitle = currentUser?.school_name || (isSenior ? 'مدیریت ارشد مجموعه' : 'مدیر مرکز');

  return (
    <div className="max-w-4xl mx-auto px-3 sm:px-4 py-3 sm:py-4 space-y-3">
      {overviewOnly && (
        <div
          className="bg-white rounded-2xl px-4 py-3 flex items-center justify-between gap-3"
          style={{ borderWidth: 1, borderColor: theme.borderSubtle }}
        >
          <div>
            <h2 className="font-black text-base" style={{ color: theme.heading }}>گزارش مالی و بدهکاران</h2>
            <p className="text-xs text-gray-500 mt-0.5">صورت وضعیت مالی، عملکرد و فهرست بدهکاران شهریه</p>
          </div>
          <button
            type="button"
            onClick={goBack}
            className="px-3.5 py-2 min-h-[40px] rounded-xl text-xs font-bold whitespace-nowrap shrink-0 transition-colors flex items-center gap-1.5"
            style={{
              backgroundColor: theme.softBg,
              borderWidth: 1,
              borderColor: theme.softBorder,
              color: theme.accent,
            }}
          >
            <ArrowRight className="w-4 h-4" />
            <span>بازگشت به صفحه قبل</span>
          </button>
        </div>
      )}

      {!overviewOnly && (
        <>
          {/* 1. Refined Neo-Bank Header */}
          <header className="flex items-start sm:items-center justify-between gap-2.5 px-0.5" dir="rtl">
            <div className="flex items-start sm:items-center gap-2.5 min-w-0 flex-1">
              <img
                src="/app-logo.jpg"
                alt="لوگو"
                referrerPolicy="no-referrer"
                className="w-10 h-10 rounded-2xl object-cover shadow-2xs shrink-0 mt-0.5 sm:mt-0"
                style={{ borderWidth: 1, borderColor: theme.borderSubtle }}
              />
              <div className="min-w-0 flex-1">
                <div
                  className="text-sm sm:text-base font-black font-neyrizi leading-tight"
                  style={{ color: theme.heading }}
                >
                  مدرسة القرآن الکریم شهرضا
                </div>
                <div className="text-[11px] sm:text-xs text-gray-500 mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 leading-snug">
                  <span className="font-bold" style={{ color: theme.heading }}>
                    {currentUser?.name || 'مدیر محترم'}
                  </span>
                  <span className="text-gray-300">|</span>
                  <span className="font-semibold" style={{ color: theme.accent }}>
                    {roleTitle}
                  </span>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                playClickSound();
                setCurrentScreen('settings');
              }}
              className="min-w-[42px] min-h-[42px] rounded-2xl bg-white hover:bg-gray-50 text-gray-700 shadow-2xs flex items-center justify-center shrink-0 transition-colors"
              style={{ borderWidth: 1, borderColor: theme.borderSubtle }}
              title="تنظیمات"
              aria-label="تنظیمات"
            >
              <Settings className="w-4 h-4" style={{ color: theme.accent }} />
            </button>
          </header>

          {/* Compact Progress Strip while syncing */}
          {syncStatus === 'syncing' && <DashboardSyncStrip />}

          {/* Toast Notices */}
          {contributionSuccessNotice && (
            <div className="space-y-1.5" dir="rtl">
              <div className="px-3.5 py-2.5 bg-teal-50 border border-teal-200 rounded-2xl text-teal-900 text-xs font-semibold flex items-center justify-between gap-2">
                <span className="truncate">{contributionSuccessNotice}</span>
                <button type="button" onClick={() => setContributionSuccessNotice(null)} className="text-teal-700 p-1">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* 2. Modern Neo-Bank Hero Balance Card */}
          <section
            className="rounded-3xl p-4 sm:p-5 text-white relative overflow-hidden shadow-lg transition-all"
            style={{ background: theme.heroGradient }}
            dir="rtl"
          >
            {/* Subtle ambient geometric sheen */}
            <div className="pointer-events-none absolute -top-16 -left-16 w-48 h-48 rounded-full bg-white/[0.06]" />
            <div className="pointer-events-none absolute -bottom-20 -right-12 w-44 h-44 rounded-full bg-amber-300/[0.06]" />

            <div className="relative flex flex-wrap items-center justify-between gap-2">
              {isSenior ? (
                <SchoolSelect
                  schools={schools.filter((s) => s.active !== false)}
                  value={selectedFinancialSchoolId}
                  onChange={(value) => setSelectedFinancialSchoolId(Number(value))}
                  className="min-h-[34px] px-3 py-1 rounded-xl bg-white/12 hover:bg-white/18 border border-white/15 text-[11px] font-bold text-white outline-hidden cursor-pointer"
                  includeAll
                  allValue={0}
                  allLabel="تراز کل مجموعه مدارس"
                />
              ) : (
                <span className="text-xs font-bold" style={{ color: theme.heroLabel }}>
                  تراز مالی {roleTitle}
                </span>
              )}
              <DashboardClock variant="dark" />
            </div>

            <div className="relative mt-3.5 flex items-end justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[11px] flex items-center gap-2" style={{ color: theme.heroLabel }}>
                  <span>جمع وصولی شهریه</span>
                  <span className="text-emerald-300 font-bold tabular-nums">
                    ({toPersianDigits(financialMetrics.collectionRate)}٪ وصول شده)
                  </span>
                </div>
                <div className="text-2xl sm:text-3xl font-black tabular-nums tracking-tight mt-1 text-white">
                  {formatRial(financialMetrics.totalTuitionCollected)}{' '}
                  <span className="text-xs font-semibold" style={{ color: theme.heroLabel }}>ریال</span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  playClickSound();
                  setCurrentScreen('finance_overview');
                }}
                className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 border border-white/15 text-white text-xs font-bold flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors"
              >
                <span>آمار و بدهکاران</span>
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Collection Progress Gauge */}
            <div className="relative mt-3 w-full h-1.5 bg-white/15 rounded-full overflow-hidden">
              <div
                className="h-full bg-emerald-400 rounded-full transition-all duration-500"
                style={{ width: `${Math.max(4, financialMetrics.collectionRate)}%` }}
              />
            </div>

            <div className="relative mt-3.5 pt-3 border-t border-white/15 grid grid-cols-3 gap-2 text-right">
              <button
                type="button"
                onClick={() => {
                  playClickSound();
                  setCurrentScreen('finance_overview');
                }}
                className="hover:opacity-85 transition-opacity text-right min-w-0"
              >
                <div className="text-[10px] truncate tabular-nums" style={{ color: theme.heroLabel }}>
                  مطالبات ({toPersianDigits(heroDebtorsCount)} نفر)
                </div>
                <div className="text-xs sm:text-sm font-black tabular-nums text-rose-200 mt-0.5 truncate">
                  {formatRial(financialMetrics.totalOutstandingDebt)} <span className="text-[10px] font-normal">ریال</span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  playClickSound();
                  setCurrentScreen('expenses');
                }}
                className="hover:opacity-85 transition-opacity text-right min-w-0 border-r border-white/15 pr-2.5"
              >
                <div className="text-[10px] truncate" style={{ color: theme.heroLabel }}>کل هزینه‌ها</div>
                <div className="text-xs sm:text-sm font-black tabular-nums text-amber-200 mt-0.5 truncate">
                  {formatRial(financialMetrics.totalExpenses)} <span className="text-[10px] font-normal">ریال</span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  playClickSound();
                  setCurrentScreen('report');
                }}
                className="hover:opacity-85 transition-opacity text-right min-w-0 border-r border-white/15 pr-2.5"
              >
                <div className="text-[10px] truncate" style={{ color: theme.heroLabel }}>کمک به مجموعه</div>
                <div className="text-xs sm:text-sm font-black tabular-nums text-emerald-200 mt-0.5 truncate">
                  {formatRial(financialMetrics.totalContributions)} <span className="text-[10px] font-normal">ریال</span>
                </div>
              </button>
            </div>
          </section>

          {/* 3. Quick Actions Row + Direct Voice Entry Strip */}
          <section className="space-y-2" dir="rtl">
            <div className="grid grid-cols-4 gap-2">
              {[
                {
                  id: 'tuition',
                  label: 'دریافت شهریه',
                  icon: CreditCard,
                  color: 'text-emerald-700',
                  bg: 'bg-emerald-50 border-emerald-200/80',
                  useTheme: false,
                },
                {
                  id: 'expenses',
                  label: 'ثبت هزینه',
                  icon: Receipt,
                  color: '',
                  bg: '',
                  useTheme: true,
                },
                {
                  id: 'complex_contribution',
                  label: 'کمک مجموعه',
                  icon: HeartHandshake,
                  color: 'text-teal-700',
                  bg: 'bg-teal-50 border-teal-200/80',
                  useTheme: false,
                },
                {
                  id: 'bank_todo',
                  label: 'اقدام بانکی',
                  icon: Landmark,
                  color: 'text-amber-700',
                  bg: 'bg-amber-50 border-amber-200/80',
                  useTheme: false,
                },
              ].map((q) => {
                const Icon = q.icon;
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => handleDockItemClick(q.id)}
                    className="flex flex-col items-center justify-center gap-1.5 py-3 px-1 rounded-2xl bg-white shadow-2xs active:scale-[0.98] transition-all"
                    style={{ borderWidth: 1, borderColor: theme.borderSubtle }}
                  >
                    <span
                      className={`w-10 h-10 rounded-xl border flex items-center justify-center ${q.useTheme ? '' : q.bg}`}
                      style={
                        q.useTheme
                          ? { backgroundColor: theme.softBg, borderColor: theme.softBorder }
                          : undefined
                      }
                    >
                      <Icon
                        className={`w-5 h-5 ${q.useTheme ? '' : q.color}`}
                        style={q.useTheme ? { color: theme.accent } : undefined}
                      />
                    </span>
                    <span
                      className="text-[11px] font-bold whitespace-nowrap truncate max-w-full px-1"
                      style={{ color: theme.heading }}
                    >
                      {q.label}
                    </span>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => {
                playClickSound();
                setIsVoiceModalOpen(true);
              }}
              className="w-full px-3.5 py-2.5 rounded-2xl bg-white shadow-2xs flex items-center justify-between gap-3 transition-colors group"
              style={{ borderWidth: 1, borderColor: theme.borderSubtle }}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className="w-9 h-9 rounded-xl text-white flex items-center justify-center shrink-0"
                  style={{ backgroundColor: theme.accent }}
                >
                  <Mic className="w-4 h-4 text-amber-200" />
                </span>
                <div className="text-right min-w-0">
                  <div className="text-xs font-black" style={{ color: theme.heading }}>ثبت صوتی هوشمند شهریه و هزینه</div>
                  <div className="text-[10px] text-gray-500 truncate">
                    مبلغ، تاریخ، دانش‌آموز و کد پیگیری را بگویید تا فرم خودکار پر شود
                  </div>
                </div>
              </div>
              <ChevronLeft className="w-4 h-4 shrink-0" style={{ color: theme.accent }} />
            </button>

            <button
              type="button"
              onClick={() => handleDockItemClick('tutorial')}
              className="w-full px-3.5 py-2.5 rounded-2xl bg-white shadow-2xs flex items-center justify-between gap-3 hover:bg-slate-50 transition-colors"
              style={{ borderWidth: 1, borderColor: theme.borderSubtle }}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-700 border border-indigo-200/70 flex items-center justify-center shrink-0">
                  <PlayCircle className="w-4 h-4" />
                </span>
                <div className="text-right min-w-0">
                  <div className="text-xs font-black" style={{ color: theme.heading }}>فیلم آموزشی مدیران</div>
                  <div className="text-[10px] text-gray-500 truncate">
                    موشن‌گرافی صدادار (APK): ۱۲ گام کامل از ورود تا گزارش و اقدام بانکی
                  </div>
                </div>
              </div>
              <ChevronLeft className="w-4 h-4 shrink-0 text-indigo-700" />
            </button>
          </section>

          {/* 4. Compact Collapsible Urgent Queue Bar (Zero Vertical Bloat) */}
          {hasActionQueue && (
            <section
              className="bg-white rounded-2xl overflow-hidden"
              style={{ borderWidth: 1, borderColor: theme.borderSubtle }}
              dir="rtl"
            >
              <div className="px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                  <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                  {isSenior && pendingReviewCount > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setNavHint('transactions', 'needs_action');
                        setCurrentScreen('transactions');
                      }}
                      className="px-2.5 py-1 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-900 text-[11px] font-bold whitespace-nowrap tabular-nums"
                    >
                      {toPersianDigits(pendingReviewCount)} منتظر تأیید ←
                    </button>
                  )}
                  {!isSenior && unseenRejected.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        if (currentUser) markRejectedSeen(currentUser.id, unseenRejected.map((t) => t.id));
                        setNavHint('transactions', 'rejected');
                        setRejectedSeenTick((n) => n + 1);
                        setCurrentScreen('transactions');
                      }}
                      className="px-2.5 py-1 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-800 text-[11px] font-bold whitespace-nowrap tabular-nums"
                    >
                      {toPersianDigits(unseenRejected.length)} سند ردشده ←
                    </button>
                  )}
                  {isSenior && chequeAlertTotal > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        if (chequeAlertInfo?.pendingReview.length) setNavHint('cheques', 'review');
                        else setNavHint('cheques', 'collect');
                        setCurrentScreen('cheques');
                      }}
                      className="px-2.5 py-1 rounded-xl bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-900 text-[11px] font-bold whitespace-nowrap tabular-nums"
                    >
                      {toPersianDigits(chequeAlertTotal)} چک ←
                    </button>
                  )}
                  {isSenior && pendingFeedbackCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setCurrentScreen('feedback')}
                      className="px-2.5 py-1 rounded-xl text-[11px] font-bold whitespace-nowrap tabular-nums"
                      style={{
                        backgroundColor: theme.softBg,
                        borderWidth: 1,
                        borderColor: theme.softBorder,
                        color: theme.accent,
                      }}
                    >
                      {toPersianDigits(pendingFeedbackCount)} نظر جدید ←
                    </button>
                  )}
                  {hasSyncAlert && (
                    <button
                      type="button"
                      onClick={() => setAlertsExpanded((v) => !v)}
                      className={`px-2.5 py-1 rounded-xl border text-[11px] font-bold whitespace-nowrap tabular-nums ${
                        syncError || failedSyncItems.length > 0
                          ? 'bg-rose-50 border-rose-200 text-rose-800'
                          : 'bg-amber-50 border-amber-200 text-amber-800'
                      }`}
                    >
                      {failedSyncItems.length > 0
                        ? `${toPersianDigits(failedSyncItems.length)} خطای همگام‌سازی`
                        : syncError
                        ? 'خطای اتصال ابری'
                        : `${toPersianDigits(pendingSyncCount)} در صف ارسال`}
                    </button>
                  )}
                  {showDashboardBirthdays && (
                    <button
                      type="button"
                      onClick={() => setAlertsExpanded((v) => !v)}
                      className="px-2.5 py-1 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-900 text-[11px] font-bold whitespace-nowrap inline-flex items-center gap-1 tabular-nums"
                    >
                      <Cake className="w-3 h-3" />
                      <span>{toPersianDigits(upcomingBirthdays.length)} تولد همکار</span>
                    </button>
                  )}
                  {upcomingStudentBirthdays.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setAlertsExpanded((v) => !v)}
                      className="px-2.5 py-1 rounded-xl bg-pink-50 hover:bg-pink-100 border border-pink-200 text-pink-900 text-[11px] font-bold whitespace-nowrap inline-flex items-center gap-1 tabular-nums"
                    >
                      <Cake className="w-3 h-3" />
                      <span>{toPersianDigits(upcomingStudentBirthdays.length)} تولد دانش‌آموز</span>
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setAlertsExpanded((v) => !v)}
                  className="text-[11px] font-bold hover:underline flex items-center gap-0.5 whitespace-nowrap shrink-0 px-1.5 py-1"
                  style={{ color: theme.accent }}
                >
                  <span>{alertsExpanded ? 'بستن' : 'جزئیات'}</span>
                  {alertsExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                </button>
              </div>

              {alertsExpanded && (
                <div
                  className="p-3 space-y-3 text-xs"
                  style={{ borderTopWidth: 1, borderColor: theme.borderSubtle, backgroundColor: theme.itemBg }}
                >
                  {hasSyncAlert && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2 font-bold text-rose-900">
                        <span>
                          {failedSyncItems.length > 0
                            ? `${toPersianDigits(failedSyncItems.length)} مورد در گوگل‌شیت ثبت نشد`
                            : syncError || `${toPersianDigits(pendingSyncCount)} تغییر در صف ارسال`}
                        </span>
                        {failedSyncItems.length > 0 && (
                          <button
                            type="button"
                            onClick={retryFailedSync}
                            className="rounded-lg bg-rose-700 text-white px-2.5 py-1 text-[11px] font-bold"
                          >
                            تلاش مجدد
                          </button>
                        )}
                      </div>
                      {syncError && isOfflineSession && (
                        <button
                          type="button"
                          onClick={() => {
                            setReauthError('');
                            setReauthPassword('');
                            setReauthOpen(true);
                          }}
                          className="rounded-lg px-3 py-1.5 text-[11px] font-bold text-white"
                          style={{ backgroundColor: theme.accent }}
                        >
                          تأیید رمز و اتصال آنلاین
                        </button>
                      )}
                      {failedSyncItems.slice(0, 5).map((item) => {
                        const info = describeFailedItem(item, { students, schools, transactions, bankTransactions, cheques });
                        return (
                          <div key={item.key} className="rounded-xl bg-white border border-rose-200 p-2.5 flex items-center justify-between gap-2">
                            <button type="button" onClick={() => setOpenFailedKey(item.key)} className="text-right min-w-0 flex-1">
                              <div className="font-bold text-rose-900 truncate">
                                {item.label}{info.summary ? ` — ${info.summary}` : ''}
                              </div>
                              {item.error && <div className="text-[10px] text-rose-700 truncate">{item.error}</div>}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (item.needs_review) {
                                  if (window.confirm('آیا وضعیت این رکورد را در Google Sheet بررسی کرده‌اید و از پاک کردن آن از صف مطمئنید؟')) {
                                    dismissFailedSync(item.key, true);
                                  }
                                } else {
                                  dismissFailedSync(item.key);
                                }
                              }}
                              className={`px-2 py-1 text-[10px] font-bold rounded-lg border shrink-0 ${
                                item.needs_review
                                  ? 'text-amber-800 bg-amber-50 border-amber-300 hover:bg-amber-100'
                                  : 'text-gray-600 border-gray-200 hover:bg-gray-50'
                              }`}
                            >
                              {item.needs_review ? 'بررسی شد؛ پاک شود' : 'حذف'}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {isSenior && pendingReviewCount > 0 && (
                    <div className="space-y-1.5">
                      <div className="font-bold" style={{ color: theme.heading }}>اسناد منتظر بررسی شما:</div>
                      <div className="flex flex-wrap gap-1.5">
                        {pendingReviewQueue.slice(0, 6).map((t) => (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => openAlertTransaction(t.id)}
                            className="rounded-lg border border-amber-200 bg-white px-2.5 py-1 text-[11px] font-bold text-amber-950 hover:bg-amber-50"
                          >
                            {t.review_status === 'delete_pending' ? 'حذف · ' : ''}سند #{toPersianDigits(t.id)} ·{' '}
                            {t.student_name || t.expense_category_name || t.description || 'تراکنش'} ·{' '}
                            <span className="font-mono">{formatRial(t.amount || t.debit || t.credit || 0)}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {isSenior && chequeAlertInfo && chequeAlertTotal > 0 && (
                    <div className="space-y-1.5">
                      <div className="font-bold" style={{ color: theme.heading }}>چک‌های نیازمند اقدام:</div>
                      <div className="flex flex-wrap gap-1.5">
                        {chequeAlertInfo.pendingReview.slice(0, 4).map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => openAlertCheque(c.id, 'review')}
                            className="rounded-lg border border-sky-200 bg-white px-2.5 py-1 text-[11px] font-bold text-sky-900"
                          >
                            {c.student_name} · چک #{toPersianDigits(c.id)} (تأیید)
                          </button>
                        ))}
                        {chequeAlertInfo.dueForCollection.slice(0, 4).map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => openAlertCheque(c.id, 'collect')}
                            className="rounded-lg border border-sky-200 bg-white px-2.5 py-1 text-[11px] font-bold text-sky-900"
                          >
                            {c.student_name} · چک #{toPersianDigits(c.id)} (وصول)
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {showDashboardBirthdays && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold" style={{ color: theme.heading }}>یادآوری تولد همکاران</span>
                        <div className="flex items-center gap-1.5">
                          {upcomingBirthdays.some((b) => b.hasValidPhone) && (
                            <button
                              type="button"
                              onClick={() =>
                                setStaffSmsModal({
                                  open: true,
                                  templateId: 'birthday_warm',
                                  staffIds: upcomingBirthdays.filter((b) => b.hasValidPhone).map((b) => b.staff.id),
                                  audience: 'birthdays_week',
                                })
                              }
                              className="px-2.5 py-1 rounded-lg text-white text-[11px] font-bold flex items-center gap-1"
                              style={{ backgroundColor: theme.accent }}
                            >
                              <Send className="w-3 h-3" />
                              <span>تبریک به همه</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              if (currentUser) dismissBirthdayBannerToday(currentUser.id);
                              setBirthdayDismissTick((n) => n + 1);
                            }}
                            className="px-2 py-1 text-[11px] text-gray-500 hover:text-gray-800"
                          >
                            بستن امروز
                          </button>
                        </div>
                      </div>
                      <div
                        className="divide-y rounded-xl bg-white overflow-hidden"
                        style={{ borderWidth: 1, borderColor: theme.borderSubtle }}
                      >
                        {upcomingBirthdays.slice(0, 5).map((item) => {
                          const greeted = wasStaffGreetedRecently(item.staff, smsLogs, 10);
                          const schoolNames = getStaffSchoolNames(item.staff, schools).join('، ');
                          return (
                            <div key={item.staff.id} className="flex items-center justify-between gap-2 px-3 py-2">
                              <div className="flex items-center gap-2 min-w-0">
                                {item.staff.photo_url ? (
                                  <AttachmentImg
                                    src={item.staff.photo_url}
                                    alt={item.staff.name}
                                    className="w-7 h-7 rounded-lg object-cover shrink-0"
                                  />
                                ) : (
                                  <div
                                    className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0"
                                    style={{ backgroundColor: theme.softBg, color: theme.accent }}
                                  >
                                    <UserIcon className="w-3.5 h-3.5" />
                                  </div>
                                )}
                                <div className="min-w-0">
                                  <div className="font-bold truncate" style={{ color: theme.heading }}>{item.staff.name}</div>
                                  <div className="text-[10px] text-gray-500 truncate">
                                    {formatBirthdayCountdownLabel(item.daysUntil)} · {item.jalaliDateLabel} · {schoolNames}
                                  </div>
                                </div>
                              </div>
                              {item.hasValidPhone && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setStaffSmsModal({
                                      open: true,
                                      templateId: 'birthday_warm',
                                      staffIds: [item.staff.id],
                                      audience: 'birthdays_week',
                                    })
                                  }
                                  className="px-2.5 py-1 rounded-lg text-[11px] font-bold shrink-0"
                                  style={{
                                    borderWidth: 1,
                                    borderColor: theme.softBorder,
                                    color: theme.accent,
                                  }}
                                >
                                  {greeted ? 'ارسال مجدد' : 'تبریک'}
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {upcomingStudentBirthdays.length > 0 && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold" style={{ color: theme.heading }}>یادآوری تولد دانش‌آموزان</span>
                        {upcomingStudentBirthdays.some((b) => b.hasValidPhone) && (
                          <button
                            type="button"
                            onClick={() =>
                              setStudentBirthdaySmsModal({
                                open: true,
                                studentIds: upcomingStudentBirthdays.filter((b) => b.hasValidPhone).map((b) => b.student.id),
                              })
                            }
                            className="px-2.5 py-1 rounded-lg text-white text-[11px] font-bold flex items-center gap-1"
                            style={{ backgroundColor: theme.accent }}
                          >
                            <Send className="w-3 h-3" />
                            <span>تبریک به همه</span>
                          </button>
                        )}
                      </div>
                      <div
                        className="divide-y rounded-xl bg-white overflow-hidden"
                        style={{ borderWidth: 1, borderColor: theme.borderSubtle }}
                      >
                        {upcomingStudentBirthdays.slice(0, 5).map((item) => {
                          const greeted = wasStudentBirthdayGreetedRecently(item.student, smsLogs);
                          return (
                            <div key={item.student.id} className="flex items-center justify-between gap-2 px-3 py-2">
                              <div className="min-w-0">
                                <div className="font-bold truncate" style={{ color: theme.heading }}>{item.student.name}</div>
                                <div className="text-[10px] text-gray-500 truncate">
                                  {formatBirthdayCountdownLabel(item.daysUntil)} · {item.jalaliDateLabel} · پایه {item.student.grade} · {item.student.school_name}
                                </div>
                              </div>
                              {item.hasValidPhone && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setStudentBirthdaySmsModal({
                                      open: true,
                                      studentIds: [item.student.id],
                                    })
                                  }
                                  className="px-2.5 py-1 rounded-lg text-[11px] font-bold shrink-0"
                                  style={{
                                    borderWidth: 1,
                                    borderColor: theme.softBorder,
                                    color: theme.accent,
                                  }}
                                >
                                  {greeted ? 'ارسال مجدد' : 'تبریک'}
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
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
                className="bg-white rounded-3xl max-w-sm w-full p-5 shadow-2xl space-y-4"
                style={{ borderWidth: 1, borderColor: theme.borderSubtle }}
                onClick={(e) => e.stopPropagation()}
                dir="rtl"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span
                      className="w-9 h-9 rounded-xl flex items-center justify-center"
                      style={{ backgroundColor: theme.softBg, color: theme.accent }}
                    >
                      <Lock className="w-4 h-4" />
                    </span>
                    <div>
                      <h3 className="text-sm font-black" style={{ color: theme.heading }}>اتصال و همگام‌سازی آنلاین</h3>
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
                    <label className="block text-xs font-bold mb-1" style={{ color: theme.heading }}>رمز عبور خود را وارد کنید</label>
                    <input
                      type="password"
                      value={reauthPassword}
                      onChange={(e) => setReauthPassword(e.target.value)}
                      disabled={reauthBusy}
                      placeholder="••••••••"
                      className="w-full px-3.5 py-2.5 rounded-xl text-sm font-mono focus:outline-hidden"
                      style={{
                        backgroundColor: theme.itemBg,
                        borderWidth: 1,
                        borderColor: theme.borderSubtle,
                      }}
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
                      style={{ backgroundColor: theme.accent }}
                    >
                      {reauthBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                      <span>{reauthBusy ? 'در حال اتصال...' : 'تأیید و ارسال صف'}</span>
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}

          {/* 5. Single-Panel Fintech Hub with Segmented Bar & 2-Column Service Rows */}
          <section
            className="bg-white rounded-3xl overflow-hidden shadow-2xs"
            style={{ borderWidth: 1, borderColor: theme.borderSubtle }}
            dir="rtl"
          >
            <div
              className="p-2"
              style={{
                borderBottomWidth: 1,
                borderColor: theme.borderSubtle,
                backgroundColor: theme.tabTrackBg,
              }}
            >
              <div className="grid grid-cols-4 gap-1">
                {hubTabs.map((tab) => {
                  const active = activeHubTab === tab.id;
                  const tabCount = tab.items.reduce((sum, i) => sum + (i.badgeCount || 0), 0);
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => {
                        playClickSound();
                        setActiveHubTab(tab.id);
                      }}
                      className={`min-h-[40px] px-1.5 py-2 rounded-xl text-[11px] sm:text-xs font-bold whitespace-nowrap transition-all flex items-center justify-center gap-1 ${
                        active ? 'bg-white shadow-xs' : 'hover:opacity-90'
                      }`}
                      style={
                        active
                          ? {
                              color: theme.accent,
                              borderWidth: 1,
                              borderColor: theme.softBorder,
                            }
                          : { color: theme.muted }
                      }
                    >
                      <span className="truncate">{tab.label}</span>
                      {tabCount > 0 && (
                        <span className="text-[10px] font-black tabular-nums text-amber-700">
                          ({toPersianDigits(tabCount)})
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="p-3 grid grid-cols-1 sm:grid-cols-2 gap-2">
              {activeTabObj.items.map((item) => {
                const Icon = item.icon;
                const toneColor =
                  item.badgeTone === 'rose'
                    ? 'text-rose-700 bg-rose-50 border-rose-200'
                    : item.badgeTone === 'purple'
                    ? ''
                    : 'text-amber-800 bg-amber-50 border-amber-200';

                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleDockItemClick(item.id)}
                    className="group flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-2xl active:scale-[0.99] transition-all text-right min-h-[60px]"
                    style={{
                      backgroundColor: theme.itemBg,
                      borderWidth: 1,
                      borderColor: theme.borderSubtle,
                    }}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                          item.useThemeAccent ? '' : item.tileBgClass
                        }`}
                        style={item.useThemeAccent ? { backgroundColor: theme.softBg } : undefined}
                      >
                        <Icon
                          className={`w-4 h-4 ${item.useThemeAccent ? '' : item.iconClass}`}
                          style={item.useThemeAccent ? { color: theme.accent } : undefined}
                        />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-black truncate" style={{ color: theme.heading }}>{item.label}</div>
                        <div className="text-[10px] text-gray-500 truncate mt-0.5">{item.subtitle}</div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {item.badgeCount !== undefined && item.badgeCount > 0 && (
                        <span
                          className={`px-2 py-0.5 rounded-lg border text-[10px] font-black tabular-nums ${toneColor}`}
                          style={
                            item.badgeTone === 'purple'
                              ? {
                                  backgroundColor: theme.softBg,
                                  borderColor: theme.softBorder,
                                  color: theme.accent,
                                }
                              : undefined
                          }
                        >
                          {toPersianDigits(item.badgeCount)}
                        </span>
                      )}
                      <ChevronLeft className="w-4 h-4 shrink-0" style={{ color: theme.accent }} />
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        </>
      )}

      {/* Financial Overview & Debtors (overviewOnly mode) */}
      {overviewOnly && (
        <>
          <div
            className="bg-white rounded-2xl p-4 sm:p-5 space-y-5"
            style={{ borderWidth: 1, borderColor: theme.borderSubtle }}
            dir="rtl"
          >
            <div
              className="flex flex-col sm:flex-row sm:items-center justify-between pb-3 gap-2"
              style={{ borderBottomWidth: 1, borderColor: theme.borderSubtle }}
            >
              <div className="flex items-center gap-2.5">
                <div
                  className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
                  style={{
                    backgroundColor: theme.softBg,
                    borderWidth: 1,
                    borderColor: theme.softBorder,
                    color: theme.accent,
                  }}
                >
                  <TrendingUp className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-black" style={{ color: theme.heading }}>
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
                    className="min-h-[40px] px-3 py-1.5 rounded-xl border border-[#e5dde8] bg-[#fcfaff] text-xs font-bold text-[#341648] outline-hidden"
                    includeAll
                    allValue={0}
                    allLabel="همه مراکز و مهدها (کل مجموعه)"
                  />
                </div>
              ) : (
                <div className="text-xs font-bold" style={{ color: theme.accent }}>
                  {currentUser?.school_name}
                </div>
              )}
            </div>

            <div
              className="rounded-2xl overflow-hidden grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 divide-y sm:divide-y-0 divide-x divide-x-reverse divide-gray-200"
              style={{
                borderWidth: 1,
                borderColor: theme.borderSubtle,
                backgroundColor: theme.itemBg,
              }}
            >
              <div className="p-3.5">
                <div className="text-[11px] text-gray-500 font-medium">شهریه مصوب</div>
                <div className="text-sm sm:text-base font-black mt-1 font-mono tabular-nums" style={{ color: theme.heading }}>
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
                      <Bar dataKey="amount" radius={[6, 6, 0, 0]} isAnimationActive={false}>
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
            <div
              className="bg-white rounded-2xl p-4 sm:p-5 space-y-3"
              style={{ borderWidth: 1, borderColor: theme.borderSubtle }}
              dir="rtl"
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-black" style={{ color: theme.heading }}>مقایسه عملکرد مالی مدارس</h3>
                  <p className="text-[11px] text-gray-500 mt-0.5">مقایسه وصول شهریه، بدهی و هزینه‌ها در تمام واحدهای آموزشی</p>
                </div>
                <span className="text-[11px] font-bold" style={{ color: theme.accent }}>مدیریت ارشد</span>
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
                      const schoolTransactions = transactions.filter((t) => Number(t.school_id) === Number(school.id) && t.review_status !== 'rejected');
                      const assigned = schoolTransactions.filter((t) => t.kind === 'شهریه_بدهی').reduce((sum, t) => sum + (t.debit || 0), 0);
                      const collected = schoolTransactions.filter((t) => t.kind === 'شهریه').reduce((sum, t) => sum + (t.credit || 0), 0);
                      const contributions = schoolTransactions.filter((t) => t.kind === 'کمک به مجموعه').reduce((sum, t) => sum + (t.credit || t.amount || 0), 0);
                      const expenses = schoolTransactions.filter((t) => t.kind === 'هزینه').reduce((sum, t) => sum + (t.debit || t.amount || 0), 0);
                      const outstanding = students
                        .filter((student) => Number(student.school_id) === Number(school.id))
                        .reduce((sum, student) => sum + Math.max(0, getStudentBalance(student.id).balance), 0);
                      const rate = assigned > 0 ? Math.min(100, Math.round((collected / assigned) * 100)) : 100;
                      return (
                        <tr key={school.id}>
                          <td className="py-2.5 px-2 font-bold" style={{ color: theme.heading }}>{school.name}</td>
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

          <div
            className="bg-white rounded-2xl p-4 sm:p-5 space-y-4"
            style={{ borderWidth: 1, borderColor: theme.borderSubtle }}
            dir="rtl"
          >
            <div
              className="flex flex-col sm:flex-row sm:items-center justify-between pb-3 gap-2"
              style={{ borderBottomWidth: 1, borderColor: theme.borderSubtle }}
            >
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-rose-50 border border-rose-200 flex items-center justify-center text-rose-600 shrink-0">
                  <AlertCircle className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-black" style={{ color: theme.heading }}>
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
                  className="min-h-[38px] px-2.5 py-1.5 rounded-xl text-xs font-bold"
                  style={{
                    borderWidth: 1,
                    borderColor: theme.borderSubtle,
                    backgroundColor: theme.itemBg,
                    color: theme.heading,
                  }}
                  aria-label="فیلتر پایه تحصیلی بدهکاران"
                >
                  <option value="all">همه پایه‌ها</option>
                  {debtorGradeOptions.map((grade) => (
                    <option key={grade} value={grade}>پایه {grade}</option>
                  ))}
                </select>

                <div
                  className="flex items-center gap-1 min-h-[38px] px-2.5 py-1 rounded-xl text-xs"
                  style={{
                    borderWidth: 1,
                    borderColor: theme.borderSubtle,
                    backgroundColor: theme.itemBg,
                  }}
                >
                  <ArrowUpDown className="w-3.5 h-3.5 text-gray-500" />
                  <select
                    value={debtorSortBy}
                    onChange={(e) => setDebtorSortBy(e.target.value as any)}
                    className="bg-transparent text-xs font-bold outline-hidden cursor-pointer"
                    style={{ color: theme.heading }}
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
                  style={{ color: theme.accent }}
                >
                  {showAllDebtors ? 'نمایش خلاصه (۵ نفر)' : `مشاهده همه (${toPersianDigits(gradeFilteredDebtors.length)} نفر)`}
                </button>
              </div>
            </div>

            {gradeDebtorSummary.length > 0 && (
              <div className="space-y-2">
                <div className="text-xs font-bold" style={{ color: theme.heading }}>خلاصه بدهکاران به تفکیک پایه</div>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
                  {gradeDebtorSummary.map((item) => (
                    <button
                      key={item.grade}
                      type="button"
                      onClick={() => setSelectedDebtorGrade(selectedDebtorGrade === item.grade ? 'all' : item.grade)}
                      className="rounded-xl p-2.5 text-right transition-colors"
                      style={
                        selectedDebtorGrade === item.grade
                          ? {
                              borderWidth: 1,
                              borderColor: theme.accent,
                              backgroundColor: theme.softBg,
                            }
                          : {
                              borderWidth: 1,
                              borderColor: theme.borderSubtle,
                              backgroundColor: theme.itemBg,
                            }
                      }
                    >
                      <div className="text-[11px] text-gray-500">پایه {item.grade}</div>
                      <div className="text-xs font-black mt-1" style={{ color: theme.heading }}>{toPersianDigits(item.count)} بدهکار</div>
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
                    className="text-xs font-bold hover:underline"
                    style={{ color: theme.accent }}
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
              <div
                className="p-6 text-center text-xs text-gray-400 rounded-xl"
                style={{
                  backgroundColor: theme.itemBg,
                  borderWidth: 1,
                  borderColor: theme.borderSubtle,
                }}
              >
                هیچ دانش‌آموزی با شرایط انتخابی دارای بدهی معوقه نیست.
              </div>
            ) : (
              <div
                className="divide-y rounded-2xl overflow-hidden"
                style={{ borderWidth: 1, borderColor: theme.borderSubtle }}
              >
                {displayedDebtors.map((item, idx) => (
                  <div
                    key={item.student.id}
                    className="p-3.5 bg-white hover:bg-gray-50/80 transition-colors flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 text-xs"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-7 h-7 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 font-bold font-mono tabular-nums text-xs flex items-center justify-center shrink-0">
                        {toPersianDigits(idx + 1)}
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-xs sm:text-sm" style={{ color: theme.heading }}>{item.student.name}</span>
                          <span className="text-[11px] font-semibold" style={{ color: theme.accent }}>پایه {item.student.grade}</span>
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
                              <a href={`tel:${item.student.mother_phone}`} className="font-mono text-teal-700 hover:underline">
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
                          className="min-h-[36px] inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl font-bold text-[11px] whitespace-nowrap"
                          style={{
                            backgroundColor: theme.itemBg,
                            borderWidth: 1,
                            borderColor: theme.softBorder,
                            color: theme.accent,
                          }}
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

      <StudentBirthdaySmsModal
        isOpen={studentBirthdaySmsModal.open}
        onClose={() => setStudentBirthdaySmsModal({ open: false })}
        initialSelectedStudentIds={studentBirthdaySmsModal.studentIds}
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

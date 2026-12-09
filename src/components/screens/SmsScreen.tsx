import React, { useState, useMemo, useDeferredValue, useEffect } from 'react';
import SchoolSelect from '../SchoolSelect';
import { useBackClose } from '../../hooks/useBackClose';
import { useApp } from '../../context/AppContext';
import { Header } from '../Header';
import { formatRial } from '../../utils/jalali';
import { matchesStudentSearch } from '../../utils/studentSearch';
import { calculateStudentOverdue, DEFAULT_SMS_TEMPLATE, formatSmsTemplate } from '../../utils/debt';
import { PersianVoiceTypingButton } from '../PersianVoiceTypingButton';
import { PersianSearchInput } from '../PersianSearchInput';
import { Student } from '../../types';
import { setNavHint } from '../../utils/alerts';
import {
  formatSmsSentAt,
  isNativeSmsAvailable,
  isValidMobilePhone,
  normalizeSmsPhone,
  requestNativeSmsPermission,
  sendNativeSimSms,
} from '../../services/nativeSms';
import {
  MessageSquare,
  FileText,
  Send,
  Users,
  AlertTriangle,
  CheckCircle2,
  Settings,
  Key,
  Globe,
  Trash2,
  Check,
  ShieldAlert,
  Smartphone,
  Copy,
  Edit3,
  Clock,
  Building2,
  UserCheck,
} from 'lucide-react';

type RecipientMode = 'all' | 'mothers' | 'fathers' | 'both';
type SendMethod = 'sim' | 'panel';

interface SmsTarget {
  student: Student;
  phone: string;
  who: 'mother' | 'father';
  debt: number;
  overdueDays: number;
  message: string;
}

export const SmsScreen: React.FC = () => {
  const {
    currentUser,
    setCurrentScreen,
    accentColor,
    students,
    schools,
    transactions,
    getStudentBalance,
    smsLogs,
    announcementSmsLogs,
    smsConfig,
    setSmsConfig,
    recordSmsLog,
    clearSmsLogs,
  } = useApp();

  const isSenior = currentUser?.role === 'senior' || currentUser?.role === 'admin';

  const [activeTab, setActiveTab] = useState<'send' | 'settings' | 'logs'>('send');
  const [selectedSchoolId, setSelectedSchoolId] = useState<number>(
    isSenior ? 0 : currentUser?.school_id || 0
  );
  const [searchQuery, setSearchQuery] = useState('');
  const deferredQuery = useDeferredValue(searchQuery);
  const [filterType, setFilterType] = useState<'all' | 'high_debt' | 'overdue'>('all');
  const [targetRecipient, setTargetRecipient] = useState<RecipientMode>(
    smsConfig.defaultRecipient || 'all'
  );
  const [targetGrade, setTargetGrade] = useState<string>('all');
  const [sendMethod, setSendMethod] = useState<SendMethod>(smsConfig.sendMethod || 'sim');

  // Preview & Edit State
  const [previewStudent, setPreviewStudent] = useState<Student | null>(null);
  useBackClose(!!previewStudent, () => setPreviewStudent(null));
  const [previewTargetPhone, setPreviewTargetPhone] = useState<string>('');
  const [previewRecipient, setPreviewRecipient] = useState<'mother' | 'father'>('mother');
  const [editableMessage, setEditableMessage] = useState('');
  const [copiedNotice, setCopiedNotice] = useState(false);

  // Batch & Single Sending State
  const [isBatchConfirmOpen, setIsBatchConfirmOpen] = useState(false);
  useBackClose(isBatchConfirmOpen, () => !isSendingBatch && setIsBatchConfirmOpen(false));
  const [batchResult, setBatchResult] = useState<{ sentCount: number; failedCount: number } | null>(null);
  const [sendNotice, setSendNotice] = useState<string>('');
  const [isSendingBatch, setIsSendingBatch] = useState(false);
  const [sendingSingleId, setSendingSingleId] = useState<number | null>(null);
  const [batchProgress, setBatchProgress] = useState<{ processed: number; total: number } | null>(null);
  const [showSmsGuide, setShowSmsGuide] = useState(false);
  const [debtorPage, setDebtorPage] = useState(0);
  const DEBTOR_PAGE_SIZE = 50;

  // Settings State
  const [settingsMethod, setSettingsMethod] = useState<SendMethod>(smsConfig.sendMethod || 'sim');
  const [settingsRecipient, setSettingsRecipient] = useState<RecipientMode>(
    smsConfig.defaultRecipient || 'all'
  );
  const [provider, setProvider] = useState(smsConfig.provider);
  const [apiKey, setApiKey] = useState(smsConfig.apiKey);
  const [senderNumber, setSenderNumber] = useState(smsConfig.senderNumber);
  const [apiUrl, setApiUrl] = useState(smsConfig.apiUrl);
  const [patternCode, setPatternCode] = useState(smsConfig.patternCode);
  const [smsTemplate, setTemplateText] = useState(smsConfig.smsTemplate || DEFAULT_SMS_TEMPLATE);
  const [enabled, setEnabled] = useState(smsConfig.enabled);
  const [saveSuccess, setSaveSuccess] = useState(false);

  // Test SMS State
  const [testPhone, setTestPhone] = useState('');
  const [testStatus, setTestStatus] = useState<string | null>(null);
  const [isTestingSms, setIsTestingSms] = useState(false);

  // Logs Filter State (includes all managers' logs for senior)
  const [logKindFilter, setLogKindFilter] = useState<'all' | 'tuition' | 'announcement' | 'staff'>('all');
  const [logSchoolId, setLogSchoolId] = useState<number>(isSenior ? 0 : currentUser?.school_id || 0);
  const [logSearch, setLogSearch] = useState('');

  useEffect(() => {
    if (smsConfig.sendMethod) {
      setSendMethod(smsConfig.sendMethod);
      setSettingsMethod(smsConfig.sendMethod);
    }
    if (smsConfig.defaultRecipient) {
      setTargetRecipient(smsConfig.defaultRecipient);
      setSettingsRecipient(smsConfig.defaultRecipient);
    }
  }, [smsConfig.sendMethod, smsConfig.defaultRecipient]);

  // Filter debtors
  const filteredStudents = useMemo(() => {
    return students.filter((s) => {
      if (s.active === false) return false;
      if (selectedSchoolId !== 0 && Number(s.school_id) !== Number(selectedSchoolId)) return false;
      if (targetGrade !== 'all' && s.grade !== targetGrade) return false;
      if (targetRecipient === 'mothers' && !isValidMobilePhone(s.mother_phone)) return false;
      if (targetRecipient === 'fathers' && !isValidMobilePhone(s.father_phone || s.phone)) return false;

      if (!matchesStudentSearch(s, deferredQuery)) return false;
      const { debt } = getStudentBalance(s.id);
      if (debt <= 0) return false;

      if (filterType === 'high_debt' && debt < 50000000) return false;
      if (filterType === 'overdue') {
        const overdue = calculateStudentOverdue(s, transactions);
        if (overdue.overdueDays < 15) return false;
      }
      return true;
    });
  }, [students, selectedSchoolId, targetGrade, targetRecipient, deferredQuery, getStudentBalance, filterType, transactions]);

  useEffect(() => {
    setDebtorPage(0);
  }, [selectedSchoolId, targetGrade, targetRecipient, deferredQuery, filterType]);

  const debtorPageCount = Math.max(1, Math.ceil(filteredStudents.length / DEBTOR_PAGE_SIZE));
  const visibleDebtors = useMemo(
    () => filteredStudents.slice(debtorPage * DEBTOR_PAGE_SIZE, (debtorPage + 1) * DEBTOR_PAGE_SIZE),
    [filteredStudents, debtorPage]
  );

  // Multi-select for Batch SMS
  const [selectedStudentIds, setSelectedStudentIds] = useState<number[]>([]);

  const totalDebtorsCount = filteredStudents.length;
  const totalDebtSum = useMemo(
    () => filteredStudents.reduce((sum, s) => sum + getStudentBalance(s.id).debt, 0),
    [filteredStudents, getStudentBalance]
  );

  const getSchoolName = (student: Student) =>
    schools.find((sc) => Number(sc.id) === Number(student.school_id))?.name || student.school_name || '';

  const getFormattedMessage = (student: Student, customTemplate?: string) => {
    const { debt } = getStudentBalance(student.id);
    const overdue = calculateStudentOverdue(student, transactions);
    return formatSmsTemplate(
      customTemplate || smsConfig.smsTemplate || DEFAULT_SMS_TEMPLATE,
      { ...student, school_name: getSchoolName(student) || student.school_name },
      debt,
      overdue.overdueDays
    );
  };

  const resolveTargetsForStudent = (student: Student, mode: RecipientMode): SmsTarget[] => {
    const { debt } = getStudentBalance(student.id);
    const overdue = calculateStudentOverdue(student, transactions);
    const message = getFormattedMessage(student);
    const mother = normalizeSmsPhone(student.mother_phone);
    const father = normalizeSmsPhone(student.father_phone || student.phone);

    const candidates: Array<{ phone: string; who: 'mother' | 'father' }> = [];
    if (mode === 'mothers') {
      if (isValidMobilePhone(mother)) candidates.push({ phone: mother, who: 'mother' });
    } else if (mode === 'fathers') {
      if (isValidMobilePhone(father)) candidates.push({ phone: father, who: 'father' });
    } else if (mode === 'both') {
      if (isValidMobilePhone(mother)) candidates.push({ phone: mother, who: 'mother' });
      if (isValidMobilePhone(father) && father !== mother) candidates.push({ phone: father, who: 'father' });
    } else {
      if (isValidMobilePhone(mother)) candidates.push({ phone: mother, who: 'mother' });
      else if (isValidMobilePhone(father)) candidates.push({ phone: father, who: 'father' });
    }

    return candidates.map((c) => ({
      student,
      phone: c.phone,
      who: c.who,
      debt,
      overdueDays: overdue.overdueDays,
      message,
    }));
  };

  const batchTargets = useMemo(() => {
    const chosen = selectedStudentIds.length > 0
      ? filteredStudents.filter((s) => selectedStudentIds.includes(s.id))
      : filteredStudents;
    return chosen.flatMap((st) => resolveTargetsForStudent(st, targetRecipient));
  }, [filteredStudents, selectedStudentIds, targetRecipient, transactions, smsConfig.smsTemplate]);

  // Combined synced history (tuition + announcements from all managers)
  const combinedLogs = useMemo(() => {
    const tuitionEntries = smsLogs.map((l) => ({
      id: l.id,
      kind: (l.kind || 'tuition') as 'tuition' | 'announcement' | 'staff',
      student_name: l.student_name,
      school_id: l.school_id,
      school_name: l.school_name || schools.find((s) => Number(s.id) === Number(l.school_id))?.name || '',
      grade: l.grade || '',
      recipient: l.recipient,
      phone: l.phone,
      amount: l.amount || 0,
      overdue_days: l.overdue_days || 0,
      message: l.message,
      sent_at: l.sent_at,
      sent_by: l.sent_by || '',
      status: l.status,
      error: l.error,
    }));

    const annEntries = announcementSmsLogs.map((a) => ({
      id: a.id,
      kind: 'announcement' as const,
      student_name: a.student_name,
      school_id: a.school_id,
      school_name: a.school_name || schools.find((s) => Number(s.id) === Number(a.school_id))?.name || '',
      grade: a.grade || '',
      recipient: a.recipient,
      phone: a.phone,
      amount: 0,
      overdue_days: 0,
      message: a.campaign,
      sent_at: a.sent_at,
      sent_by: a.sent_by || '',
      status: a.status === 'failed' ? ('failed' as const) : ('sent' as const),
      error: a.error,
    }));

    const map = new Map<string, (typeof tuitionEntries)[number]>();
    [...tuitionEntries, ...annEntries].forEach((item) => {
      if (!map.has(item.id)) map.set(item.id, item);
    });

    const q = logSearch.trim().toLowerCase();
    return Array.from(map.values())
      .filter((item) => {
        if (logKindFilter !== 'all' && item.kind !== logKindFilter) return false;
        if (logSchoolId !== 0 && Number(item.school_id) !== Number(logSchoolId)) return false;
        if (!q) return true;
        return (
          item.student_name.toLowerCase().includes(q)
          || item.phone.toLowerCase().includes(q)
          || item.school_name.toLowerCase().includes(q)
          || item.sent_by.toLowerCase().includes(q)
          || item.message.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const ta = Date.parse(a.sent_at || '') || 0;
        const tb = Date.parse(b.sent_at || '') || 0;
        return tb - ta;
      });
  }, [smsLogs, announcementSmsLogs, schools, logKindFilter, logSchoolId, logSearch]);

  const handleToggleSelectAll = () => {
    if (selectedStudentIds.length === filteredStudents.length) {
      setSelectedStudentIds([]);
    } else {
      setSelectedStudentIds(filteredStudents.map((s) => s.id));
    }
  };

  const handleToggleSelectStudent = (id: number) => {
    setSelectedStudentIds((prev) =>
      prev.includes(id) ? prev.filter((sid) => sid !== id) : [...prev, id]
    );
  };

  const handleCopySelectedPhones = () => {
    const phones = Array.from(new Set(batchTargets.map((t) => t.phone)));
    if (phones.length === 0) {
      setSendNotice('شماره موبایل معتبری در فهرست انتخاب‌شده یافت نشد.');
      return;
    }
    navigator.clipboard.writeText(phones.join('\n'));
    setSendNotice(`تعداد ${phones.length.toLocaleString('fa-IR')} شماره تلفن معتبر در کلیپ‌بورد کپی شد.`);
  };

  const handleOpenPreview = (student: Student, specificPhone?: string) => {
    const mother = normalizeSmsPhone(student.mother_phone);
    const father = normalizeSmsPhone(student.father_phone || student.phone);
    const defaultPhone = normalizeSmsPhone(specificPhone)
      || (targetRecipient === 'fathers' ? (father || mother) : (mother || father));
    setPreviewStudent(student);
    setPreviewTargetPhone(defaultPhone || student.mother_phone || student.father_phone || student.phone || '');
    setPreviewRecipient(defaultPhone && defaultPhone === mother ? 'mother' : 'father');
    setEditableMessage(getFormattedMessage(student));
  };

  const handleSendFromPhone = (student: Student, customText?: string, specificPhone?: string) => {
    const textToSend =
      customText ||
      (previewStudent?.id === student.id && editableMessage ? editableMessage : getFormattedMessage(student));
    const rawPhone = specificPhone || (previewStudent?.id === student.id ? previewTargetPhone : '') || student.father_phone || student.phone || student.mother_phone;
    const phone = normalizeSmsPhone(rawPhone);
    if (!phone || !/^0\d{10}$/.test(phone)) {
      setSendNotice('شماره تلفن همراه انتخاب‌شده نامعتبر است.');
      return;
    }
    const { debt } = getStudentBalance(student.id);
    const overdue = calculateStudentOverdue(student, transactions);
    const who: 'mother' | 'father' = phone === normalizeSmsPhone(student.mother_phone) ? 'mother' : 'father';

    recordSmsLog({
      kind: 'tuition',
      student_id: student.id,
      student_name: student.name,
      school_id: student.school_id,
      school_name: getSchoolName(student),
      grade: student.grade,
      recipient: who,
      phone,
      amount: debt,
      overdue_days: overdue.overdueDays,
      message: textToSend,
      status: 'sent',
    });

    const isIOS = typeof navigator !== 'undefined' && /iPad|iPhone|iPod/.test(navigator.userAgent);
    const separator = isIOS ? '&' : '?';
    window.location.href = `sms:${phone}${separator}body=${encodeURIComponent(textToSend)}`;
  };

  const handleCopyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedNotice(true);
    setTimeout(() => setCopiedNotice(false), 3000);
  };

  const sendTargetsViaAutoSim = async (targets: SmsTarget[], onStep?: (done: number, total: number) => void) => {
    if (!isNativeSmsAvailable()) {
      setSendNotice(
        'ارسال خودکار مستقیم با سیم‌کارت فقط در نسخه نصب‌شده اندروید (APK) فعال است. در مرورگر می‌توانید از دکمه‌های «پیام به مادر / پدر» استفاده کنید.'
      );
      return { sentCount: 0, failedCount: 0, aborted: true };
    }
    const perm = await requestNativeSmsPermission();
    if (!perm.granted) {
      setShowSmsGuide(true);
      setSendNotice('مجوز پیامک اندروید هنوز فعال نیست. راهنمای فعال‌سازی در پایین صفحه تنظیمات قرار دارد.');
      return { sentCount: 0, failedCount: 0, aborted: true };
    }
    setShowSmsGuide(false);
    let sentCount = 0;
    let failedCount = 0;

    for (let i = 0; i < targets.length; i++) {
      const target = targets[i];
      const schoolName = getSchoolName(target.student);
      try {
        await sendNativeSimSms(target.phone, target.message);
        recordSmsLog({
          kind: 'tuition',
          student_id: target.student.id,
          student_name: target.student.name,
          school_id: target.student.school_id,
          school_name: schoolName,
          grade: target.student.grade,
          recipient: target.who,
          phone: target.phone,
          amount: target.debt,
          overdue_days: target.overdueDays,
          message: target.message,
          status: 'sent',
        });
        sentCount++;
      } catch (err) {
        recordSmsLog({
          kind: 'tuition',
          student_id: target.student.id,
          student_name: target.student.name,
          school_id: target.student.school_id,
          school_name: schoolName,
          grade: target.student.grade,
          recipient: target.who,
          phone: target.phone,
          amount: target.debt,
          overdue_days: target.overdueDays,
          message: target.message,
          status: 'failed',
          error: err instanceof Error ? err.message : 'خطا در ارسال پیامک',
        });
        failedCount++;
      }
      onStep?.(i + 1, targets.length);
      if (i + 1 < targets.length) {
        await new Promise((resolve) => setTimeout(resolve, 450));
      }
    }
    return { sentCount, failedCount, aborted: false };
  };

  const handleSendSingleAuto = async (
    student: Student,
    customText?: string,
    overridePhone?: string,
    overrideWho?: 'mother' | 'father'
  ) => {
    if (sendingSingleId !== null || isSendingBatch) return;
    setSendNotice('');

    if (sendMethod === 'panel') {
      setSendNotice(
        smsConfig.apiKey.trim()
          ? 'ارسال مستقیم از پنل پیامکی نیازمند اتصال سرور پیامکی است؛ فعلاً روش «سیم‌کارت گوشی (خودکار)» را انتخاب کنید.'
          : 'پنل پیامکی هنوز پیکربندی نشده است؛ روش ارسال را روی «سیم‌کارت گوشی (خودکار)» بگذارید یا کلید API را در تنظیمات ثبت کنید.'
      );
      return;
    }

    const targets = overridePhone
      ? [
          {
            student,
            phone: normalizeSmsPhone(overridePhone),
            who: overrideWho || 'mother',
            debt: getStudentBalance(student.id).debt,
            overdueDays: calculateStudentOverdue(student, transactions).overdueDays,
            message: customText || getFormattedMessage(student),
          },
        ]
      : resolveTargetsForStudent(student, targetRecipient).map((t) => ({
          ...t,
          message: customText || t.message,
        }));

    const validTargets = targets.filter((t) => isValidMobilePhone(t.phone));
    if (validTargets.length === 0) {
      setSendNotice(`شماره موبایل معتبری برای ${student.name} ثبت نشده است.`);
      return;
    }

    setSendingSingleId(student.id);
    try {
      const res = await sendTargetsViaAutoSim(validTargets);
      if (!res.aborted) {
        if (res.sentCount > 0) {
          setSendNotice(`پیامک یادآوری برای ${student.name} به سیم‌کارت گوشی ارسال و در تاریخچه ثبت شد.`);
        } else {
          setSendNotice(`ارسال خودکار برای ${student.name} ناموفق بود؛ جزئیات در تاریخچه ثبت شد.`);
        }
      }
    } finally {
      setSendingSingleId(null);
    }
  };

  const handleExecuteBatch = async () => {
    if (isSendingBatch) return;
    if (sendMethod === 'panel') {
      setSendNotice(
        smsConfig.apiKey.trim()
          ? 'ارسال گروهی از پنل وب‌سرویس نیازمند سرویس سرور پیامکی است؛ برای ارسال فوری و خودکار از روش «سیم‌کارت گوشی (خودکار)» استفاده کنید.'
          : 'پنل پیامکی پیکربندی نشده است؛ روش ارسال را روی «سیم‌کارت گوشی (خودکار)» قرار دهید.'
      );
      setIsBatchConfirmOpen(false);
      return;
    }

    if (batchTargets.length === 0) {
      setSendNotice('هیچ شماره موبایل معتبری در دانش‌آموزان انتخاب‌شده وجود ندارد.');
      setIsBatchConfirmOpen(false);
      return;
    }

    setIsSendingBatch(true);
    setBatchProgress({ processed: 0, total: batchTargets.length });
    setBatchResult(null);
    setSendNotice('');
    try {
      const res = await sendTargetsViaAutoSim(batchTargets, (done, total) => {
        setBatchProgress({ processed: done, total });
      });
      if (!res.aborted) {
        setBatchResult({ sentCount: res.sentCount, failedCount: res.failedCount });
        setIsBatchConfirmOpen(false);
        setTimeout(() => setBatchResult(null), 8000);
      }
    } finally {
      setIsSendingBatch(false);
      setBatchProgress(null);
    }
  };

  const handleSaveSettings = (e: React.FormEvent) => {
    e.preventDefault();
    setSendMethod(settingsMethod);
    setTargetRecipient(settingsRecipient);
    setSmsConfig({
      sendMethod: settingsMethod,
      defaultRecipient: settingsRecipient,
      provider,
      apiKey: apiKey.trim(),
      senderNumber: senderNumber.trim(),
      apiUrl: apiUrl.trim(),
      patternCode: patternCode.trim(),
      smsTemplate: smsTemplate.trim() || DEFAULT_SMS_TEMPLATE,
      enabled,
    });
    setSaveSuccess(true);
    setTimeout(() => setSaveSuccess(false), 3000);
  };

  const handleTestSms = async () => {
    const normalized = normalizeSmsPhone(testPhone);
    if (!isValidMobilePhone(normalized)) {
      setTestStatus('شماره موبایل آزمایشی باید ۱۱ رقمی و با ۰۹ شروع شود.');
      return;
    }
    if (settingsMethod === 'panel') {
      setTestStatus(
        apiKey.trim()
          ? 'ارسال واقعی با پنل پیامکی نیازمند اتصال درگاه سمت سرور است.'
          : 'کلید API پنل وارد نشده است. برای ارسال خودکار از سیم‌کارت گوشی استفاده کنید.'
      );
      return;
    }
    if (!isNativeSmsAvailable()) {
      setTestStatus('ارسال آزمایشی سیم‌کارت فقط روی برنامه نصب‌شده اندروید فعال است.');
      return;
    }
    setIsTestingSms(true);
    setTestStatus('در حال بررسی مجوز و ارسال پیامک آزمایشی...');
    try {
      const perm = await requestNativeSmsPermission();
      if (!perm.granted) {
        setShowSmsGuide(true);
        setTestStatus('مجوز پیامک فعال نیست؛ راهنمای فعال‌سازی در همین صفحه را انجام دهید.');
        return;
      }
      await sendNativeSimSms(normalized, 'پیامک آزمایشی سامانه مالی مدرسة القرآن');
      setTestStatus(`پیامک آزمایشی به شماره ${normalized} توسط سیم‌کارت پذیرفته شد.`);
    } catch (err) {
      setTestStatus(err instanceof Error ? err.message : 'خطا در ارسال پیامک آزمایشی');
    } finally {
      setIsTestingSms(false);
    }
  };

  const insertPlaceholder = (token: string) => {
    setTemplateText((prev) => `${prev}${prev && !prev.endsWith(' ') ? ' ' : ''}${token}`);
  };

  return (
    <div className="min-h-screen bg-[#f8f5f9] pb-12" dir="rtl">
      <Header title="سامانه پیامک و یادآوری بدهی" />

      <main className="max-w-4xl mx-auto px-4 py-6 space-y-5">
        {/* Top Summary Banner */}
        <div className="bg-gradient-to-r from-purple-800 to-indigo-900 rounded-3xl p-5 text-white shadow-lg relative overflow-hidden">
          <div className="relative z-10 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs bg-white/20 px-2.5 py-0.5 rounded-full font-bold">
                  اطلاع‌رسانی خودکار شهریه
                </span>
                <span
                  className={`text-[11px] px-2 py-0.5 rounded-full font-bold ${
                    sendMethod === 'sim' || (smsConfig.enabled && smsConfig.apiKey.trim())
                      ? 'bg-emerald-500/30 text-emerald-200'
                      : 'bg-amber-500/30 text-amber-200'
                  }`}
                >
                  {sendMethod === 'sim'
                    ? '● ارسال خودکار با سیم‌کارت گوشی'
                    : smsConfig.apiKey.trim()
                      ? '● پنل پیامکی تنظیم‌شده'
                      : '○ پنل پیامکی نیازمند کلید API'}
                </span>
              </div>
              <h2 className="text-xl font-black mt-1">سامانه ارسال خودکار پیامک یادآوری شهریه</h2>
              <p className="text-xs text-white/80 mt-1 max-w-xl">
                محاسبه روزهای معوق بر اساس تاریخ آخرین پرداخت دانش‌آموز، ارسال مستقیم با سیم‌کارت گوشی و همگام‌سازی سابقه تمام مدیران برای مدیر ارشد
              </p>
            </div>

            <div className="flex items-center gap-2 self-stretch sm:self-auto">
              <button
                onClick={() => setIsBatchConfirmOpen(true)}
                disabled={batchTargets.length === 0 || isSendingBatch}
                className="w-full sm:w-auto px-5 py-3 rounded-2xl bg-amber-400 hover:bg-amber-300 active:scale-95 text-[#341648] font-black text-xs shadow-md transition-all flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Send className="w-4 h-4" />
                <span>ارسال گروهی ({batchTargets.length.toLocaleString('fa-IR')} پیامک)</span>
              </button>
            </div>
          </div>
        </div>

        {/* Notices */}
        {batchResult && (
          <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-2xl text-emerald-800 text-xs font-semibold flex items-center justify-between shadow-xs">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
              <span>
                صف ارسال گروهی پایان یافت: {batchResult.sentCount.toLocaleString('fa-IR')} پیامک ارسال و ثبت شد و {batchResult.failedCount.toLocaleString('fa-IR')} مورد ناموفق بود.
              </span>
            </div>
          </div>
        )}

        {sendNotice && (
          <div className="p-3.5 bg-blue-50 border border-blue-200 rounded-2xl text-blue-900 text-xs font-semibold flex items-center justify-between gap-2">
            <span>{sendNotice}</span>
            <button type="button" onClick={() => setSendNotice('')} className="text-blue-700 font-bold px-2">
              ✕
            </button>
          </div>
        )}

        {/* Navigation Tabs */}
        <div className="flex items-center gap-2 bg-white p-1.5 rounded-2xl border border-[#e5dde8] shadow-xs overflow-x-auto">
          <button
            onClick={() => setActiveTab('send')}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-all shrink-0 ${
              activeTab === 'send'
                ? 'bg-[#62205f] text-white shadow-xs'
                : 'text-gray-600 hover:text-gray-900 hover:bg-gray-50'
            }`}
            style={activeTab === 'send' ? { backgroundColor: accentColor } : {}}
          >
            <Users className="w-4 h-4" />
            <span>فهرست بدهکاران ({totalDebtorsCount})</span>
          </button>

          <button
            onClick={() => setActiveTab('logs')}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-all shrink-0 ${
              activeTab === 'logs'
                ? 'bg-[#62205f] text-white shadow-xs'
                : 'text-gray-600 hover:text-gray-900 hover:bg-gray-50'
            }`}
            style={activeTab === 'logs' ? { backgroundColor: accentColor } : {}}
          >
            <MessageSquare className="w-4 h-4" />
            <span>تاریخچه پیامک‌های ارسالی ({combinedLogs.length})</span>
          </button>

          <button
            onClick={() => setActiveTab('settings')}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-all shrink-0 ${
              activeTab === 'settings'
                ? 'bg-[#62205f] text-white shadow-xs'
                : 'text-gray-600 hover:text-gray-900 hover:bg-gray-50'
            }`}
            style={activeTab === 'settings' ? { backgroundColor: accentColor } : {}}
          >
            <Settings className="w-4 h-4" />
            <span>تنظیمات ارسال و قالب پیامک</span>
          </button>
        </div>

        {/* Tab 1: Send Reminders & Debtors List */}
        {activeTab === 'send' && (
          <div className="space-y-4">
            {/* Filters Box */}
            <div className="bg-white rounded-3xl p-5 border border-[#e5dde8] shadow-xs space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-6 gap-2.5">
                {/* Search */}
                <div className="sm:col-span-2">
                  <PersianSearchInput
                    value={searchQuery}
                    onChange={setSearchQuery}
                    placeholder="جستجوی نام، تلفن، کدملی..."
                    buttonLabel="جستجو"
                  />
                </div>

                {/* Send Method Quick Switch (matches AnnouncementsScreen) */}
                <div>
                  <select
                    value={sendMethod}
                    onChange={(e) => {
                      const next = e.target.value as SendMethod;
                      setSendMethod(next);
                      setSettingsMethod(next);
                      setSmsConfig({ sendMethod: next });
                    }}
                    className="w-full py-2.5 px-3 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-xs font-bold text-[#302735] focus:outline-hidden"
                  >
                    <option value="sim">روش: سیم‌کارت گوشی (خودکار)</option>
                    <option value="panel">روش: پنل پیامکی</option>
                  </select>
                </div>

                {/* Recipient Target */}
                <div>
                  <select
                    value={targetRecipient}
                    onChange={(e) => {
                      const next = e.target.value as RecipientMode;
                      setTargetRecipient(next);
                      setSettingsRecipient(next);
                      setSmsConfig({ defaultRecipient: next });
                    }}
                    className="w-full py-2.5 px-3 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-xs font-bold text-[#302735] focus:outline-hidden"
                  >
                    <option value="all">مخاطب: اول مادر یا پدر</option>
                    <option value="mothers">فقط مادران</option>
                    <option value="fathers">فقط پدران</option>
                    <option value="both">هر دو (مادر و پدر)</option>
                  </select>
                </div>

                {/* Grade Target */}
                <div>
                  <select
                    value={targetGrade}
                    onChange={(e) => {
                      setTargetGrade(e.target.value);
                      setSelectedStudentIds([]);
                    }}
                    className="w-full py-2.5 px-3 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-xs font-bold text-[#302735] focus:outline-hidden"
                  >
                    <option value="all">پایه: همه پایه‌ها</option>
                    {Array.from(
                      new Set(
                        students
                          .filter(
                            (student) =>
                              student.active !== false
                              && (selectedSchoolId === 0 || Number(student.school_id) === Number(selectedSchoolId))
                          )
                          .map((student) => String(student.grade || '').trim())
                          .filter(Boolean)
                      )
                    )
                      .sort((a, b) => a.localeCompare(b, 'fa'))
                      .map((grade) => (
                        <option key={grade} value={grade}>
                          پایه {grade}
                        </option>
                      ))}
                  </select>
                </div>

                {/* School Selector */}
                {isSenior ? (
                  <SchoolSelect
                    schools={schools}
                    value={selectedSchoolId}
                    onChange={(value) => {
                      setSelectedSchoolId(Number(value));
                      setTargetGrade('all');
                      setSelectedStudentIds([]);
                    }}
                    className="py-2.5 px-3 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-xs font-bold text-[#302735]"
                    includeAll
                    allValue={0}
                    allLabel="همه مراکز آموزشی"
                  />
                ) : (
                  <div className="py-2.5 px-3 bg-gray-50 rounded-xl border border-gray-200 text-xs font-bold text-gray-600 flex items-center truncate">
                    {currentUser?.school_name || 'مرکز شما'}
                  </div>
                )}

                {/* Debt Filter */}
                <select
                  value={filterType}
                  onChange={(e) => setFilterType(e.target.value as any)}
                  className="py-2.5 px-3 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-xs font-bold text-[#302735] sm:col-span-2 md:col-span-2"
                >
                  <option value="all">همه مبالغ بدهی</option>
                  <option value="high_debt">بدهی بالای ۵ میلیون تومان</option>
                  <option value="overdue">تاخیر بالای ۱۵ روز از آخرین پرداخت</option>
                </select>
              </div>

              {/* Stat Chips */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-gray-100 text-xs">
                <div className="text-gray-500 font-medium flex flex-wrap items-center gap-2">
                  <span>بدهکاران واجد شرایط:</span>
                  <span className="font-bold text-[#341648] bg-purple-100 px-2 py-0.5 rounded-md font-mono">
                    {totalDebtorsCount} نفر
                  </span>
                  <span className="text-[10px] bg-emerald-50 text-emerald-800 border border-emerald-200 font-bold px-2 py-0.5 rounded-md">
                    روز معوق از تاریخ آخرین پرداخت محاسبه می‌شود
                  </span>
                  {targetRecipient !== 'all' && (
                    <span className="text-[10px] bg-blue-100 text-blue-800 font-bold px-2 py-0.5 rounded-md">
                      {targetRecipient === 'mothers' ? 'فقط مادران' : targetRecipient === 'fathers' ? 'فقط پدران' : 'مادر و پدر'}
                    </span>
                  )}
                  {targetGrade !== 'all' && (
                    <span className="text-[10px] bg-amber-100 text-amber-800 font-bold px-2 py-0.5 rounded-md">
                      پایه {targetGrade}
                    </span>
                  )}
                </div>
                <div className="text-gray-500 font-medium">
                  مجموع مطالبات فیلترشده: <span className="font-bold text-rose-700 font-mono">{formatRial(totalDebtSum)} ریال</span>
                </div>
              </div>
            </div>

            {/* Batch Selection Action Bar */}
            <div className="bg-[#fcfaff] rounded-2xl p-3 border border-[#ede5ef] flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-3">
                <label className="flex items-center gap-2 font-bold text-[#341648] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={filteredStudents.length > 0 && selectedStudentIds.length === filteredStudents.length}
                    onChange={handleToggleSelectAll}
                    className="w-4 h-4 rounded text-purple-700 accent-[#62205f]"
                  />
                  <span>انتخاب همه ({filteredStudents.length} بدهکار)</span>
                </label>
                {selectedStudentIds.length > 0 && (
                  <span className="bg-purple-100 text-purple-900 px-2.5 py-0.5 rounded-full font-bold text-[11px]">
                    {selectedStudentIds.length} نفر انتخاب شده ({batchTargets.length} پیامک)
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopySelectedPhones}
                  className="px-3 py-1.5 rounded-xl bg-white hover:bg-gray-50 border border-gray-200 text-gray-700 text-xs font-bold transition-all shadow-2xs flex items-center gap-1.5"
                >
                  <Copy className="w-3.5 h-3.5 text-gray-500" />
                  <span>کپی شماره‌ها</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsBatchConfirmOpen(true)}
                  disabled={batchTargets.length === 0 || isSendingBatch}
                  className="px-4 py-1.5 rounded-xl bg-[#62205f] hover:opacity-95 text-white text-xs font-bold transition-all shadow-sm flex items-center gap-1.5 disabled:opacity-50"
                  style={{ backgroundColor: accentColor }}
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>ارسال گروهی ({batchTargets.length})</span>
                </button>
              </div>
            </div>

            {/* Debtors List Table */}
            <div className="bg-white rounded-3xl border border-[#e5dde8] shadow-xs overflow-hidden">
              {filteredStudents.length === 0 ? (
                <div className="p-12 text-center text-gray-400 space-y-2">
                  <CheckCircle2 className="w-10 h-10 mx-auto text-emerald-500/50" />
                  <p className="text-sm font-bold text-gray-600">دانش‌آموز بدهکاری مطابق فیلترهای انتخابی یافت نشد.</p>
                  <p className="text-xs">تمامی حساب‌های این بخش تسویه هستند یا فیلتر را تغییر دهید.</p>
                </div>
              ) : (
                <div className="divide-y divide-gray-100">
                  {visibleDebtors.map((st) => {
                    const balance = getStudentBalance(st.id);
                    const overdue = calculateStudentOverdue(st, transactions);
                    const fatherPhone = st.father_phone || st.phone;
                    const motherPhone = st.mother_phone;
                    const isSelected = selectedStudentIds.includes(st.id);

                    return (
                      <div
                        key={st.id}
                        className={`p-4 transition-colors flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 ${
                          isSelected ? 'bg-purple-50/60' : 'hover:bg-[#fcfaff]'
                        }`}
                      >
                        <div className="flex items-start gap-3 flex-1 min-w-0">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => handleToggleSelectStudent(st.id)}
                            className="w-4 h-4 mt-1 rounded text-purple-700 accent-[#62205f] cursor-pointer"
                          />
                          <div className="space-y-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-sm font-bold text-[#341648]">{st.name}</span>
                              <span className="text-[10px] bg-purple-100 text-purple-900 font-semibold px-2 py-0.5 rounded-md">
                                {getSchoolName(st) || 'مدرسه'} - پایه {st.grade}
                              </span>
                            </div>

                            <div className="flex flex-wrap items-center gap-2.5 text-xs text-gray-500">
                              {motherPhone && (
                                <span className="flex items-center gap-1 font-mono text-purple-700 bg-purple-50/70 px-1.5 py-0.5 rounded">
                                  <span className="font-sans text-[10px] text-purple-900 font-bold">مادر:</span>
                                  <span>{motherPhone}</span>
                                </span>
                              )}
                              {fatherPhone && (
                                <span className="flex items-center gap-1 font-mono text-blue-700 bg-blue-50/70 px-1.5 py-0.5 rounded">
                                  <span className="font-sans text-[10px] text-blue-900 font-bold">پدر:</span>
                                  <span>{fatherPhone}</span>
                                </span>
                              )}
                              <span>•</span>
                              <span>
                                مانده بدهی: <strong className="text-rose-700 font-mono font-bold">{formatRial(balance.debt)} ریال</strong>
                              </span>
                              <span>•</span>
                              <span className="inline-flex items-center gap-1 text-amber-800 bg-amber-50 px-2 py-0.5 rounded-md font-semibold">
                                <Clock className="w-3 h-3" />
                                <span>{overdue.overdueDays.toLocaleString('fa-IR')} روز معوق</span>
                                <span className="text-[10px] text-amber-700 font-normal">
                                  {overdue.usedLastPayment && overdue.lastPaymentJalali
                                    ? `(از آخرین پرداخت ${overdue.lastPaymentJalali})`
                                    : `(از ثبت بدهی ${overdue.oldestDebtJalali})`}
                                </span>
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto self-end sm:self-auto justify-end">
                          <button
                            type="button"
                            onClick={() => {
                              setNavHint('statement', `student:${st.id}`);
                              setCurrentScreen('statement');
                            }}
                            className="px-2.5 py-1.5 rounded-xl border border-purple-200 bg-white hover:bg-purple-50 text-[#62205f] text-xs font-bold transition-all flex items-center gap-1"
                            title="مشاهده گردش حساب دانش‌آموز"
                          >
                            <FileText className="w-3.5 h-3.5" />
                            ریز گردش حساب
                          </button>
                          {motherPhone && (
                            <button
                              type="button"
                              onClick={() => handleSendFromPhone(st, undefined, motherPhone)}
                              className="px-2.5 py-1.5 rounded-xl bg-purple-50 hover:bg-purple-100 text-purple-800 border border-purple-200 text-xs font-bold transition-all shadow-2xs flex items-center gap-1"
                              title={`باز کردن پیامک گوشی برای مادر (${motherPhone})`}
                            >
                              <Smartphone className="w-3 h-3 text-purple-600" />
                              <span>پیام به مادر</span>
                            </button>
                          )}

                          {fatherPhone && (
                            <button
                              type="button"
                              onClick={() => handleSendFromPhone(st, undefined, fatherPhone)}
                              className="px-2.5 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-800 border border-blue-200 text-xs font-bold transition-all shadow-2xs flex items-center gap-1"
                              title={`باز کردن پیامک گوشی برای پدر (${fatherPhone})`}
                            >
                              <Smartphone className="w-3 h-3 text-blue-600" />
                              <span>پیام به پدر</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => handleOpenPreview(st)}
                            className="px-3 py-1.5 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 text-gray-700 text-xs font-bold transition-all flex items-center gap-1.5 shadow-2xs"
                            title="ویرایش متن پیامک قبل از ارسال"
                          >
                            <Edit3 className="w-3.5 h-3.5 text-purple-700" />
                            <span>پیش‌نمایش</span>
                          </button>

                          <button
                            type="button"
                            disabled={sendingSingleId === st.id || isSendingBatch}
                            onClick={() => handleSendSingleAuto(st)}
                            className="px-3 py-1.5 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold transition-all shadow-2xs flex items-center gap-1 disabled:opacity-50"
                            style={{ backgroundColor: accentColor }}
                            title="ارسال خودکار با سیم‌کارت گوشی"
                          >
                            <Send className="w-3.5 h-3.5" />
                            <span>{sendingSingleId === st.id ? 'در حال ارسال...' : 'ارسال خودکار'}</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
              {filteredStudents.length > DEBTOR_PAGE_SIZE && (
                <div className="flex items-center justify-between gap-3 border-t border-gray-100 p-3 text-xs">
                  <span className="text-gray-500">
                    نمایش {debtorPage * DEBTOR_PAGE_SIZE + 1} تا {Math.min((debtorPage + 1) * DEBTOR_PAGE_SIZE, filteredStudents.length)} از {filteredStudents.length} بدهکار
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={debtorPage === 0}
                      onClick={() => setDebtorPage((p) => Math.max(0, p - 1))}
                      className="px-3 py-2 rounded-lg border border-gray-200 disabled:opacity-40"
                    >
                      قبلی
                    </button>
                    <span className="font-bold text-[#341648]">
                      {debtorPage + 1} / {debtorPageCount}
                    </span>
                    <button
                      type="button"
                      disabled={debtorPage >= debtorPageCount - 1}
                      onClick={() => setDebtorPage((p) => Math.min(debtorPageCount - 1, p + 1))}
                      className="px-3 py-2 rounded-lg border border-gray-200 disabled:opacity-40"
                    >
                      بعدی
                    </button>
                  </div>
                </div>
              )}
            </div>

            {showSmsGuide && (
              <section className="bg-white rounded-2xl border border-[#e5dde8] p-4 space-y-2 text-xs text-gray-700 leading-7">
                <div className="font-bold text-sm flex items-center gap-2 text-[#341648]">
                  <Smartphone className="w-4 h-4" /> راهنمای فعال‌سازی مجوز پیامک در اندروید
                </div>
                <ol className="list-decimal pr-5 space-y-1">
                  <li>وارد تنظیمات گوشی شوید و بخش «برنامه‌ها / Apps» را باز کنید.</li>
                  <li>برنامه «SchoolFinanceApp» را انتخاب کنید.</li>
                  <li>از منوی سه‌نقطه بالای صفحه، گزینه «Allow restricted settings» را تأیید کنید.</li>
                  <li>وارد «Permissions / مجوزها» شوید، گزینه «SMS» را باز و «Allow» را انتخاب کنید.</li>
                  <li>به برنامه برگردید و ارسال را دوباره بزنید.</li>
                </ol>
              </section>
            )}
          </div>
        )}

        {/* Tab 2: SMS History Logs (All managers synced for senior) */}
        {activeTab === 'logs' && (
          <div className="bg-white rounded-3xl p-5 border border-[#e5dde8] shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-gray-100">
              <div>
                <h3 className="text-sm font-bold text-[#341648]">تاریخچه پیامک‌های ارسال‌شده</h3>
                <p className="text-xs text-gray-500">
                  {isSenior
                    ? 'گزارش همگام‌سازی‌شده پیامک‌های ارسالی تمام مدیران (شهریه، اطلاع‌رسانی و پرسنل)'
                    : 'گزارش پیامک‌های یادآوری شهریه، اطلاع‌رسانی والدین و پیامک پرسنل مدرسه شما'}
                </p>
              </div>

              {isSenior && (smsLogs.length > 0 || announcementSmsLogs.length > 0) && (
                <button
                  type="button"
                  onClick={() => clearSmsLogs(logKindFilter === 'all' ? undefined : logKindFilter)}
                  className="px-3 py-1.5 rounded-xl text-rose-700 bg-rose-50 hover:bg-rose-100 text-xs font-bold transition-all flex items-center gap-1"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>پاک‌سازی تاریخچه</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <PersianSearchInput
                value={logSearch}
                onChange={setLogSearch}
                placeholder="جستجو بر اساس نام، شماره، فرستنده..."
                buttonLabel="جستجو"
              />
              <select
                value={logKindFilter}
                onChange={(e) => setLogKindFilter(e.target.value as any)}
                className="py-2.5 px-3 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-xs font-bold text-[#302735]"
              >
                <option value="all">همه پیامک‌ها (شهریه، اطلاع‌رسانی و پرسنل)</option>
                <option value="tuition">فقط یادآوری شهریه</option>
                <option value="announcement">فقط اطلاع‌رسانی والدین</option>
                <option value="staff">فقط پیامک پرسنل</option>
              </select>
              {isSenior ? (
                <SchoolSelect
                  schools={schools}
                  value={logSchoolId}
                  onChange={(v) => setLogSchoolId(Number(v))}
                  includeAll
                  allValue={0}
                  allLabel="همه مدارس"
                  className="py-2.5 px-3 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-xs font-bold text-[#302735]"
                />
              ) : (
                <div className="py-2.5 px-3 bg-gray-50 rounded-xl border border-gray-200 text-xs font-bold text-gray-600 flex items-center truncate">
                  {currentUser?.school_name || 'مدرسه شما'}
                </div>
              )}
            </div>

            {combinedLogs.length === 0 ? (
              <div className="p-8 text-center text-gray-400 text-xs">
                هنوز هیچ پیامکی مطابق فیلتر انتخابی ثبت نشده است.
              </div>
            ) : (
              <div className="divide-y divide-gray-100">
                {combinedLogs.map((log) => (
                  <div key={log.id} className="py-3 flex flex-col gap-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-bold text-[#341648]">
                          {log.student_name}
                          {log.grade ? ` · پایه ${log.grade}` : ''}
                        </span>
                        <span className="text-[11px] font-mono text-gray-600 bg-gray-100 px-1.5 py-0.5 rounded">
                          {log.phone}
                        </span>
                        {log.kind !== 'staff' && log.recipient && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-blue-50 text-blue-800">
                            {log.recipient === 'mother' ? 'مادر' : 'پدر'}
                          </span>
                        )}
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${
                            log.kind === 'staff'
                              ? 'bg-amber-100 text-amber-800'
                              : log.kind === 'announcement'
                              ? 'bg-indigo-100 text-indigo-800'
                              : 'bg-purple-100 text-purple-800'
                          }`}
                        >
                          {log.kind === 'staff'
                            ? 'پیامک پرسنل'
                            : log.kind === 'announcement'
                            ? 'اطلاع‌رسانی والدین'
                            : 'یادآوری شهریه'}
                        </span>
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${
                            log.status === 'sent' || log.status === 'delivered'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-rose-100 text-rose-800'
                          }`}
                        >
                          {log.status === 'sent' || log.status === 'delivered' ? 'ارسال موفق' : 'ناموفق'}
                        </span>
                      </div>

                      <span className="text-[11px] text-gray-400">{formatSmsSentAt(log.sent_at)}</span>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 text-[11px] text-gray-500">
                      {log.school_name && (
                        <span className="inline-flex items-center gap-1">
                          <Building2 className="w-3 h-3 text-gray-400" />
                          <span>{log.school_name}</span>
                        </span>
                      )}
                      {log.sent_by && (
                        <span className="inline-flex items-center gap-1 font-bold text-purple-800">
                          <UserCheck className="w-3 h-3" />
                          <span>فرستنده: {log.sent_by}</span>
                        </span>
                      )}
                      {log.kind === 'tuition' && log.amount > 0 && (
                        <span>
                          بدهی: <strong className="font-mono">{formatRial(log.amount)}</strong> ریال ({log.overdue_days.toLocaleString('fa-IR')} روز معوق)
                        </span>
                      )}
                    </div>

                    {log.error && <p className="text-[11px] text-rose-700 font-semibold">{log.error}</p>}
                    <p className="text-xs text-gray-700 bg-gray-50 p-2.5 rounded-xl whitespace-pre-wrap">{log.message}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Tab 3: Settings (Unified SIM-first Automatic Mode + Optional Panel + Template) */}
        {activeTab === 'settings' && (
          <div className="space-y-4">
            <div className="bg-white rounded-3xl p-6 border border-[#e5dde8] shadow-xs space-y-5">
              <div className="flex items-center justify-between border-b border-[#e5dde8] pb-4">
                <div>
                  <h3 className="text-sm font-bold text-[#341648]">تنظیمات ارسال خودکار پیامک شهریه</h3>
                  <p className="text-xs text-gray-500 mt-0.5">
                    مشابه بخش اطلاع‌رسانی والدین، ارسال پیش‌فرض از سیم‌کارت گوشی بدون نیاز به کلید API انجام می‌شود
                  </p>
                </div>
                <span className="text-xs font-bold bg-emerald-50 text-emerald-800 border border-emerald-200 px-3 py-1 rounded-xl">
                  {settingsMethod === 'sim' ? 'ارسال خودکار سیم‌کارت' : 'حالت پنل وب‌سرویس'}
                </span>
              </div>

              {saveSuccess && (
                <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-2xl text-emerald-800 text-xs font-semibold flex items-center gap-2">
                  <Check className="w-4 h-4 text-emerald-600" />
                  <span>تنظیمات ارسال و قالب پیامک با موفقیت ذخیره شد.</span>
                </div>
              )}

              <form onSubmit={handleSaveSettings} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-[#341648] mb-1.5">روش ارسال خودکار پیامک</label>
                    <select
                      value={settingsMethod}
                      onChange={(e) => setSettingsMethod(e.target.value as SendMethod)}
                      className="w-full py-2.5 px-3 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-xs font-bold text-[#302735]"
                    >
                      <option value="sim">سیم‌کارت همین گوشی اندروید (خودکار - پیشنهادی)</option>
                      <option value="panel">پنل پیامکی (نیازمند اتصال سرور و کلید API)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#341648] mb-1.5">گیرنده پیش‌فرض پیام</label>
                    <select
                      value={settingsRecipient}
                      onChange={(e) => setSettingsRecipient(e.target.value as RecipientMode)}
                      className="w-full py-2.5 px-3 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-xs font-bold text-[#302735]"
                    >
                      <option value="all">خودکار (اول شماره مادر، در نبود شماره پدر)</option>
                      <option value="mothers">فقط مادران</option>
                      <option value="fathers">فقط پدران</option>
                      <option value="both">مادر و پدر</option>
                    </select>
                  </div>
                </div>

                {/* Template Text */}
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                    <label className="block text-xs font-bold text-[#341648]">قالب متن پیامک یادآوری بدهی</label>
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        { label: 'نام دانش‌آموز', token: '{نام_دانش‌آموز}' },
                        { label: 'مبلغ ریال', token: '{مبلغ}' },
                        { label: 'روز معوق', token: '{تعداد_روز}' },
                        { label: 'نام مدرسه', token: '{نام_مدرسه}' },
                      ].map((chip) => (
                        <button
                          key={chip.token}
                          type="button"
                          onClick={() => insertPlaceholder(chip.token)}
                          className="text-[10px] font-bold px-2 py-1 rounded-lg bg-purple-50 text-purple-800 hover:bg-purple-100"
                        >
                          + {chip.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <textarea
                    value={smsTemplate}
                    onChange={(e) => setTemplateText(e.target.value)}
                    rows={3}
                    className="w-full p-3 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-xs font-medium text-[#302735] leading-6"
                  />
                  <p className="text-[11px] text-gray-500 mt-1">
                    مقدار «{'{تعداد_روز}'}» به‌صورت خودکار بر اساس فاصله امروز تا تاریخ آخرین پرداخت شهریه دانش‌آموز محاسبه می‌شود.
                  </p>
                </div>

                {/* Panel settings shown only when 'panel' method is selected */}
                {settingsMethod === 'panel' && (
                  <div className="p-4 rounded-2xl bg-gray-50 border border-gray-200 space-y-4">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-[#341648]">پیکربندی درگاه وب‌سرویس پیامکی</span>
                      {!isSenior && (
                        <span className="text-[11px] text-amber-800 flex items-center gap-1">
                          <ShieldAlert className="w-3.5 h-3.5" /> مخصوص مدیر ارشد
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-bold text-[#341648] mb-1.5">انتخاب سامانه پیامکی</label>
                        <select
                          disabled={!isSenior}
                          value={provider}
                          onChange={(e) => {
                            const p = e.target.value as any;
                            setProvider(p);
                            if (p === 'kavenegar') setApiUrl('https://api.kavenegar.com/v1/{API_KEY}/sms/send.json');
                            if (p === 'faraz') setApiUrl('https://ippanel.com/services.jspd');
                            if (p === 'mellipayamak') setApiUrl('https://rest.payamak-panel.com/api/SendSMS/SendSMS');
                            if (p === 'magfa') setApiUrl('https://sms.magfa.com/api/http/sms/v2/send');
                          }}
                          className="w-full py-2.5 px-3 bg-white rounded-xl border border-[#e5dde8] text-xs font-bold text-[#302735] disabled:bg-gray-100"
                        >
                          <option value="kavenegar">کاوه‌نگار (Kavenegar)</option>
                          <option value="faraz">فراز اس‌ام‌اس / صباپیامک (IPPanel)</option>
                          <option value="mellipayamak">ملی پیامک (Melli Payamak)</option>
                          <option value="magfa">مگفا (Magfa)</option>
                          <option value="custom">وب‌سرویس سفارشی REST API</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-[#341648] mb-1.5">شماره خط اختصاصی ارسال‌کننده</label>
                        <input
                          type="text"
                          disabled={!isSenior}
                          value={senderNumber}
                          onChange={(e) => setSenderNumber(e.target.value)}
                          placeholder="مثال: 10008585"
                          className="w-full py-2.5 px-3 bg-white rounded-xl border border-[#e5dde8] text-xs font-mono text-[#302735] disabled:bg-gray-100"
                          dir="ltr"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-[#341648] mb-1.5">کلید API یا توکن دسترسی</label>
                      <div className="relative">
                        <input
                          type="text"
                          disabled={!isSenior}
                          value={apiKey}
                          onChange={(e) => setApiKey(e.target.value)}
                          placeholder="کلید ارائه‌شده توسط پنل پیامکی..."
                          className="w-full pl-3 pr-10 py-2.5 bg-white rounded-xl border border-[#e5dde8] text-xs font-mono text-[#302735] disabled:bg-gray-100"
                          dir="ltr"
                        />
                        <Key className="w-4 h-4 text-gray-400 absolute right-3.5 top-3" />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-bold text-[#341648] mb-1.5">آدرس وب‌سرویس (API URL)</label>
                        <div className="relative">
                          <input
                            type="text"
                            disabled={!isSenior}
                            value={apiUrl}
                            onChange={(e) => setApiUrl(e.target.value)}
                            className="w-full pl-3 pr-10 py-2.5 bg-white rounded-xl border border-[#e5dde8] text-xs font-mono text-[#302735] disabled:bg-gray-100"
                            dir="ltr"
                          />
                          <Globe className="w-4 h-4 text-gray-400 absolute right-3.5 top-3" />
                        </div>
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-[#341648] mb-1.5">کد الگو (اختیاری)</label>
                        <input
                          type="text"
                          disabled={!isSenior}
                          value={patternCode}
                          onChange={(e) => setPatternCode(e.target.value)}
                          placeholder="مثال: 123456"
                          className="w-full py-2.5 px-3 bg-white rounded-xl border border-[#e5dde8] text-xs font-mono text-[#302735] disabled:bg-gray-100"
                          dir="ltr"
                        />
                      </div>
                    </div>

                    <label className="flex items-center gap-2 cursor-pointer select-none text-xs font-bold text-[#341648]">
                      <input
                        type="checkbox"
                        disabled={!isSenior}
                        checked={enabled}
                        onChange={(e) => setEnabled(e.target.checked)}
                        className="rounded border-[#e5dde8] text-purple-700"
                      />
                      <span>فعال بودن درگاه پنل پیامکی</span>
                    </label>
                  </div>
                )}

                <div className="pt-2 flex items-center gap-3">
                  <button
                    type="submit"
                    className="px-6 py-2.5 rounded-xl bg-[#62205f] hover:opacity-95 text-white font-bold text-xs shadow-md transition-all active:scale-95"
                    style={{ backgroundColor: accentColor }}
                  >
                    ذخیره تنظیمات ارسال
                  </button>
                </div>
              </form>

              {/* Test SMS Card */}
              <div className="p-4 rounded-2xl bg-gray-50 border border-gray-200 space-y-3">
                <div className="text-xs font-bold text-[#341648] flex items-center gap-2">
                  <Send className="w-4 h-4 text-purple-700" />
                  <span>آزمایش ارسال پیامک روی گوشی</span>
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={testPhone}
                    onChange={(e) => setTestPhone(e.target.value)}
                    placeholder="0913..."
                    className="px-3 py-2 bg-white rounded-xl border border-gray-300 text-xs font-mono w-full sm:w-60"
                    dir="ltr"
                  />
                  <button
                    type="button"
                    disabled={isTestingSms}
                    onClick={handleTestSms}
                    className="px-4 py-2 bg-purple-700 hover:bg-purple-800 text-white rounded-xl text-xs font-bold transition-all disabled:opacity-50"
                  >
                    {isTestingSms ? 'در حال ارسال...' : 'ارسال پیامک آزمایشی'}
                  </button>
                </div>
                {testStatus && (
                  <div className="text-xs text-purple-900 bg-purple-50 p-2.5 rounded-xl border border-purple-200">
                    {testStatus}
                  </div>
                )}
              </div>
            </div>

            {/* Android Permission Guide (matches AnnouncementsScreen) */}
            <section className="bg-white rounded-2xl border border-[#e5dde8] p-4 space-y-3">
              <button
                type="button"
                onClick={() => setShowSmsGuide((v) => !v)}
                className="w-full flex items-center justify-between gap-2 text-right font-bold text-sm"
              >
                <span className="flex items-center gap-2">
                  <Smartphone className="w-4 h-4" /> راهنمای فعال‌سازی مجوز پیامک در اندروید
                </span>
                <span>{showSmsGuide ? '−' : '+'}</span>
              </button>
              {showSmsGuide && (
                <div className="text-xs text-gray-700 leading-7 space-y-2">
                  <p>
                    این مراحل فقط برای اولین بار و در نصب APK خارج از Google Play ممکن است لازم باشد. اندروید برای محافظت از گوشی، فعال‌سازی این مجوز را به تأیید خودتان واگذار می‌کند.
                  </p>
                  <ol className="list-decimal pr-5 space-y-1">
                    <li>وارد تنظیمات گوشی شوید و بخش «برنامه‌ها / Apps» را باز کنید.</li>
                    <li>برنامه «SchoolFinanceApp» را انتخاب کنید.</li>
                    <li>از منوی سه‌نقطهٔ بالای صفحه، گزینهٔ «Allow restricted settings / اجازه تنظیمات محدودشده» را انتخاب و تأیید کنید.</li>
                    <li>به صفحه اطلاعات برنامه برگردید و وارد «Permissions / مجوزها» شوید.</li>
                    <li>گزینه «SMS» را باز کنید و «Allow / اجازه دادن» را انتخاب کنید.</li>
                    <li>به برنامه برگردید و ارسال را دوباره شروع کنید؛ برنامه مجوز را مجدداً بررسی می‌کند.</li>
                  </ol>
                </div>
              )}
            </section>
          </div>
        )}
      </main>

      {/* Preview & Edit Modal */}
      {previewStudent && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 space-y-4 shadow-2xl border border-[#e5dde8]">
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <div>
                <h4 className="text-sm font-bold text-[#341648]">ویرایش و ارسال پیامک یادآوری بدهی</h4>
                <p className="text-[11px] text-gray-500 mt-0.5">می‌توانید متن پیامک را قبل از ارسال خودکار یا دستی ویرایش کنید</p>
              </div>
              <button
                onClick={() => setPreviewStudent(null)}
                className="text-gray-400 hover:text-gray-600 text-sm font-bold p-1 rounded-lg"
              >
                ✕
              </button>
            </div>

            <div className="space-y-2 text-xs bg-gray-50 p-3 rounded-2xl border border-gray-100">
              <div className="flex justify-between items-center gap-2">
                <span>
                  گیرنده: <strong className="text-gray-900">{previewStudent.name}</strong>
                </span>
                <span className="font-mono text-purple-900 bg-purple-100/70 px-2 py-0.5 rounded-md font-bold">
                  {previewTargetPhone || 'بدون شماره'}
                </span>
              </div>
              {(previewStudent.mother_phone || previewStudent.father_phone || previewStudent.phone) && (
                <div className="flex flex-wrap gap-1.5">
                  {previewStudent.mother_phone && (
                    <button
                      type="button"
                      onClick={() => {
                        setPreviewTargetPhone(normalizeSmsPhone(previewStudent.mother_phone) || previewStudent.mother_phone!);
                        setPreviewRecipient('mother');
                      }}
                      className={`px-2 py-1 rounded-lg text-[11px] font-bold border ${
                        previewRecipient === 'mother'
                          ? 'bg-purple-600 text-white border-purple-600'
                          : 'bg-white text-purple-800 border-purple-200'
                      }`}
                    >
                      شماره مادر ({previewStudent.mother_phone})
                    </button>
                  )}
                  {(previewStudent.father_phone || previewStudent.phone) && (
                    <button
                      type="button"
                      onClick={() => {
                        const fp = previewStudent.father_phone || previewStudent.phone || '';
                        setPreviewTargetPhone(normalizeSmsPhone(fp) || fp);
                        setPreviewRecipient('father');
                      }}
                      className={`px-2 py-1 rounded-lg text-[11px] font-bold border ${
                        previewRecipient === 'father'
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-white text-blue-800 border-blue-200'
                      }`}
                    >
                      شماره پدر ({previewStudent.father_phone || previewStudent.phone})
                    </button>
                  )}
                </div>
              )}
              <div className="flex justify-between items-center text-gray-600">
                <span>
                  مدرسه: <strong>{getSchoolName(previewStudent) || previewStudent.school_name}</strong>
                </span>
                <span>
                  مانده بدهی: <strong className="text-rose-700 font-mono">{formatRial(getStudentBalance(previewStudent.id).debt)} ریال</strong>
                </span>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <div className="flex items-center gap-2">
                  <label className="text-xs font-bold text-[#341648]">متن پیامک (قابل ویرایش دستی):</label>
                  <PersianVoiceTypingButton
                    onTranscript={(text) => setEditableMessage((prev) => (prev ? `${prev} ${text}` : text))}
                  />
                </div>
                <span className="text-[10px] text-gray-500 font-mono">
                  {editableMessage.length} نویسه • {Math.ceil(editableMessage.length / 70) || 1} پارت پیامک
                </span>
              </div>
              <textarea
                value={editableMessage}
                onChange={(e) => setEditableMessage(e.target.value)}
                rows={4}
                className="w-full p-3 bg-[#fcfaff] rounded-2xl border border-purple-200 text-xs text-[#302735] leading-relaxed focus:outline-hidden focus:border-purple-600"
                placeholder="متن پیامک را تایپ کنید..."
              />
            </div>

            {copiedNotice && (
              <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-800 text-xs font-semibold flex items-center gap-1.5">
                <Check className="w-4 h-4 text-emerald-600" />
                <span>متن پیامک در کلیپ‌بورد کپی شد.</span>
              </div>
            )}

            <div className="flex flex-col sm:flex-row items-center justify-between gap-2 pt-2 border-t border-gray-100">
              <button
                type="button"
                onClick={() => handleCopyToClipboard(editableMessage)}
                className="w-full sm:w-auto px-3.5 py-2.5 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 text-xs font-bold text-gray-700 flex items-center justify-center gap-1.5 shadow-2xs"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>کپی متن</span>
              </button>

              <div className="flex items-center gap-2 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => {
                    void handleSendSingleAuto(previewStudent, editableMessage, previewTargetPhone, previewRecipient);
                    setPreviewStudent(null);
                  }}
                  className="flex-1 sm:flex-none px-4 py-2.5 rounded-xl bg-purple-700 hover:bg-purple-800 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-md"
                  style={{ backgroundColor: accentColor }}
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>ارسال خودکار با سیم‌کارت</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    handleSendFromPhone(previewStudent, editableMessage, previewTargetPhone);
                    setPreviewStudent(null);
                  }}
                  className="flex-1 sm:flex-none px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-2 shadow-md active:scale-95 transition-all"
                  title="باز شدن برنامه پیام‌رسان گوشی همراه با شماره و متن آماده"
                >
                  <Smartphone className="w-4 h-4" />
                  <span>پیام‌رسان گوشی</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Batch Send Confirmation Modal */}
      {isBatchConfirmOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 space-y-4 shadow-xl border border-[#e5dde8]">
            <div className="flex items-center gap-3 text-amber-600">
              <AlertTriangle className="w-6 h-6 shrink-0" />
              <h4 className="text-base font-bold text-[#341648]">تأیید ارسال گروهی پیامک بدهی</h4>
            </div>

            <p className="text-xs text-gray-600 leading-relaxed">
              آیا از ارسال خودکار پیامک یادآوری شهریه به تعداد <strong className="text-purple-900">{batchTargets.length.toLocaleString('fa-IR')} شماره</strong> از طریق{' '}
              <strong>{sendMethod === 'sim' ? 'سیم‌کارت گوشی' : 'پنل پیامکی'}</strong> اطمینان دارید؟
            </p>

            <div className="p-3 bg-amber-50 rounded-xl border border-amber-200 text-[11px] text-amber-900 leading-6">
              ارسال با فاصله زمانی کوتاه انجام می‌شود و تمام سوابق در تاریخچه پیامک‌ها برای بررسی مدیر و مدیر ارشد ثبت می‌گردد.
            </div>
            {isSendingBatch && batchProgress && (
              <div className="rounded-xl border border-purple-200 bg-purple-50 p-3 space-y-2">
                <div className="flex justify-between text-xs font-bold text-purple-900">
                  <span>در حال ارسال خودکار پیامک‌ها...</span>
                  <span>
                    {batchProgress.processed} از {batchProgress.total}
                  </span>
                </div>
                <div className="h-2 rounded-full bg-purple-100 overflow-hidden">
                  <div
                    className="h-full bg-purple-700 transition-all"
                    style={{ width: `${batchProgress.total ? (batchProgress.processed / batchProgress.total) * 100 : 0}%` }}
                  />
                </div>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => !isSendingBatch && setIsBatchConfirmOpen(false)}
                disabled={isSendingBatch}
                className="px-4 py-2 rounded-xl border border-gray-300 text-xs font-bold text-gray-600 disabled:opacity-40"
              >
                انصراف
              </button>
              <button
                type="button"
                onClick={handleExecuteBatch}
                disabled={isSendingBatch}
                className="px-5 py-2.5 rounded-xl bg-purple-700 hover:bg-purple-800 text-white text-xs font-bold flex items-center gap-1.5 shadow-md active:scale-95 disabled:opacity-50"
                style={{ backgroundColor: accentColor }}
              >
                <Send className="w-4 h-4" />
                <span>{isSendingBatch ? 'در حال ارسال...' : 'تأیید و شروع ارسال'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};


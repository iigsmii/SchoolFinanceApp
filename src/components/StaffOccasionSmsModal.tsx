import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  History,
  MessageSquare,
  RotateCcw,
  Save,
  Search,
  Send,
  User as UserIcon,
  X,
  AlertCircle,
  Cake,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useBackClose } from '../hooks/useBackClose';
import {
  formatSmsSentAt,
  normalizeSmsPhone,
  requestNativeSmsPermission,
  sendNativeSimSms,
} from '../services/nativeSms';
import { StaffMember } from '../types';
import { toPersianDigits } from '../utils/jalali';
import {
  canUserAccessStaff,
  getStaffSchoolIds,
  getStaffSchoolNames,
  staffWorksAtSchool,
  userAssignedSchoolIds,
} from '../utils/staffHelpers';
import {
  countSmsPages,
  formatBirthdayCountdownLabel,
  getCurrentJalaliMonthBirthdays,
  getSavedStaffSmsTemplate,
  getUpcomingStaffBirthdays,
  isValidStaffSmsPhone,
  renderStaffSmsTemplate,
  resetStaffSmsTemplate,
  saveStaffSmsTemplate,
  STAFF_SMS_TEMPLATES,
  StaffSmsTemplateCategory,
  wasStaffGreetedRecently,
} from '../utils/staffBirthdays';
import { AttachmentImg } from './AttachmentImg';
import SchoolSelect from './SchoolSelect';

export type AudienceFilter = 'all' | 'birthdays_week' | 'birthdays_month' | 'teachers' | 'admin';

export interface StaffOccasionSmsModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialTemplateId?: string;
  initialSelectedStaffIds?: number[];
  initialSchoolId?: number;
  initialAudienceFilter?: AudienceFilter;
}

const TEMPLATE_VARIABLES = [
  { token: '{نام}', label: 'نام کامل' },
  { token: '{نام_کوچک}', label: 'نام کوچک' },
  { token: '{سمت}', label: 'سمت' },
  { token: '{مدرسه}', label: 'نام مدرسه' },
  { token: '{سابقه}', label: 'سابقه همکاری' },
];

const CATEGORIES: Array<'همه' | StaffSmsTemplateCategory> = ['همه', 'اعیاد', 'تولد', 'تقدیر', 'اداری'];

export const StaffOccasionSmsModal: React.FC<StaffOccasionSmsModalProps> = ({
  isOpen,
  onClose,
  initialTemplateId,
  initialSelectedStaffIds,
  initialSchoolId,
  initialAudienceFilter,
}) => {
  useBackClose(isOpen, onClose);

  const {
    currentUser,
    accentColor,
    schools,
    staffMembers,
    smsLogs,
    recordSmsLog,
  } = useApp();

  const isSenior = currentUser?.role === 'senior' || currentUser?.role === 'admin';
  const activeSchools = useMemo(() => schools.filter((s) => s.active !== false), [schools]);
  const managerSchoolIds = useMemo(
    () => userAssignedSchoolIds(currentUser, schools),
    [currentUser, schools]
  );
  const accessibleSchools = useMemo(
    () => (isSenior ? activeSchools : activeSchools.filter((s) => managerSchoolIds.includes(Number(s.id)))),
    [isSenior, activeSchools, managerSchoolIds]
  );

  const [activeTab, setActiveTab] = useState<'compose' | 'history'>('compose');
  const [selectedCategory, setSelectedCategory] = useState<'همه' | StaffSmsTemplateCategory>('همه');
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(STAFF_SMS_TEMPLATES[0].id);
  const [messageTemplate, setMessageTemplate] = useState<string>(STAFF_SMS_TEMPLATES[0].defaultText);
  const [templateSavedNotice, setTemplateSavedNotice] = useState<string | null>(null);

  const [schoolFilterId, setSchoolFilterId] = useState<number>(0);
  const [audienceFilter, setAudienceFilter] = useState<AudienceFilter>('all');
  const [recipientSearch, setRecipientSearch] = useState('');
  const [selectedStaffIds, setSelectedStaffIds] = useState<number[]>([]);

  const [isSending, setIsSending] = useState(false);
  const [sendProgress, setSendProgress] = useState<{ done: number; total: number } | null>(null);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [historySearch, setHistorySearch] = useState('');

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const accessibleStaff = useMemo(() => {
    return staffMembers
      .filter((s) => s.active !== false && canUserAccessStaff(currentUser, s, schools))
      .sort((a, b) => a.name.localeCompare(b.name, 'fa'));
  }, [staffMembers, currentUser, schools]);

  const weekBirthdays = useMemo(
    () => getUpcomingStaffBirthdays(staffMembers, currentUser, schools, 7),
    [staffMembers, currentUser, schools]
  );
  const weekBirthdayMap = useMemo(() => {
    const map = new Map<number, (typeof weekBirthdays)[number]>();
    weekBirthdays.forEach((b) => map.set(b.staff.id, b));
    return map;
  }, [weekBirthdays]);

  const monthBirthdays = useMemo(
    () => getCurrentJalaliMonthBirthdays(staffMembers, currentUser, schools),
    [staffMembers, currentUser, schools]
  );
  const monthBirthdayMap = useMemo(() => {
    const map = new Map<number, (typeof monthBirthdays)[number]>();
    monthBirthdays.forEach((b) => map.set(b.staff.id, b));
    return map;
  }, [monthBirthdays]);

  // Reset / sync modal state cleanly each time it opens
  useEffect(() => {
    if (!isOpen) return;
    setActiveTab('compose');
    setNotice(null);
    setTemplateSavedNotice(null);
    setSendProgress(null);
    setRecipientSearch('');
    setHistorySearch('');

    const tplId =
      initialTemplateId && STAFF_SMS_TEMPLATES.some((t) => t.id === initialTemplateId)
        ? initialTemplateId
        : initialAudienceFilter === 'birthdays_week' || initialAudienceFilter === 'birthdays_month'
        ? 'birthday_warm'
        : 'eid_nowruz';
    const tplObj = STAFF_SMS_TEMPLATES.find((t) => t.id === tplId) || STAFF_SMS_TEMPLATES[0];
    setSelectedCategory(tplObj.category);
    setSelectedTemplateId(tplObj.id);
    setMessageTemplate(getSavedStaffSmsTemplate(tplObj.id, tplObj.defaultText));

    const defaultSchool =
      typeof initialSchoolId === 'number'
        ? initialSchoolId
        : !isSenior && accessibleSchools.length === 1
        ? Number(accessibleSchools[0].id)
        : 0;
    setSchoolFilterId(defaultSchool);

    const aud = initialAudienceFilter || 'all';
    setAudienceFilter(aud);

    if (Array.isArray(initialSelectedStaffIds) && initialSelectedStaffIds.length > 0) {
      setSelectedStaffIds(initialSelectedStaffIds);
    } else if (aud === 'birthdays_week') {
      setSelectedStaffIds(
        weekBirthdays.filter((b) => b.hasValidPhone).map((b) => b.staff.id)
      );
    } else if (aud === 'birthdays_month') {
      setSelectedStaffIds(
        monthBirthdays.filter((b) => b.hasValidPhone).map((b) => b.staff.id)
      );
    } else {
      setSelectedStaffIds([]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, initialTemplateId, initialSchoolId, initialAudienceFilter, initialSelectedStaffIds]);

  const filteredTemplates = useMemo(() => {
    if (selectedCategory === 'همه') return STAFF_SMS_TEMPLATES;
    return STAFF_SMS_TEMPLATES.filter((t) => t.category === selectedCategory);
  }, [selectedCategory]);

  const filteredRecipients = useMemo(() => {
    const q = recipientSearch.trim().toLowerCase();
    return accessibleStaff.filter((person) => {
      if (schoolFilterId !== 0 && !staffWorksAtSchool(person, schoolFilterId)) return false;

      if (audienceFilter === 'birthdays_week' && !weekBirthdayMap.has(person.id)) return false;
      if (audienceFilter === 'birthdays_month' && !monthBirthdayMap.has(person.id)) return false;
      if (audienceFilter === 'teachers') {
        const r = String(person.role_title || '');
        if (!/(آموزگار|مربی|معلم|کمک مربی)/.test(r)) return false;
      }
      if (audienceFilter === 'admin') {
        const r = String(person.role_title || '');
        if (!/(مدیر|معاون|اداری|دفتری|مشاور|خدمات|بهداشت)/.test(r)) return false;
      }

      if (!q) return true;
      const schoolNames = getStaffSchoolNames(person, schools).join(' ');
      return (
        String(person.name || '').toLowerCase().includes(q) ||
        String(person.role_title || '').toLowerCase().includes(q) ||
        String(person.phone || '').toLowerCase().includes(q) ||
        schoolNames.toLowerCase().includes(q)
      );
    });
  }, [
    accessibleStaff,
    schoolFilterId,
    audienceFilter,
    weekBirthdayMap,
    monthBirthdayMap,
    recipientSearch,
    schools,
  ]);

  const validFilteredRecipients = useMemo(
    () => filteredRecipients.filter((p) => isValidStaffSmsPhone(p.phone)),
    [filteredRecipients]
  );

  const selectedTargets = useMemo(() => {
    const idSet = new Set(selectedStaffIds);
    return accessibleStaff.filter((p) => idSet.has(p.id) && isValidStaffSmsPhone(p.phone));
  }, [accessibleStaff, selectedStaffIds]);

  const previewTarget: StaffMember | undefined = useMemo(
    () => selectedTargets[0] || filteredRecipients[0] || accessibleStaff[0],
    [selectedTargets, filteredRecipients, accessibleStaff]
  );

  const previewMessage = useMemo(() => {
    if (!previewTarget) return messageTemplate;
    return renderStaffSmsTemplate(
      messageTemplate,
      previewTarget,
      schools,
      schoolFilterId || undefined
    );
  }, [messageTemplate, previewTarget, schools, schoolFilterId]);

  const smsStats = useMemo(() => countSmsPages(previewMessage), [previewMessage]);

  const staffHistoryLogs = useMemo(() => {
    const allowedSet = new Set(managerSchoolIds);
    const q = historySearch.trim().toLowerCase();
    return smsLogs
      .filter((log) => log.kind === 'staff')
      .filter((log) => {
        if (isSenior) return true;
        if (log.school_id && allowedSet.has(Number(log.school_id))) return true;
        if (currentUser?.name && log.sent_by === currentUser.name) return true;
        return false;
      })
      .filter((log) => {
        if (!q) return true;
        return (
          String(log.student_name || '').toLowerCase().includes(q) ||
          String(log.phone || '').toLowerCase().includes(q) ||
          String(log.message || '').toLowerCase().includes(q) ||
          String(log.school_name || '').toLowerCase().includes(q) ||
          String(log.sent_by || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => (Date.parse(b.sent_at || '') || 0) - (Date.parse(a.sent_at || '') || 0));
  }, [smsLogs, isSenior, managerSchoolIds, currentUser?.name, historySearch]);

  if (!isOpen) return null;

  const activeTemplateObj =
    STAFF_SMS_TEMPLATES.find((t) => t.id === selectedTemplateId) || STAFF_SMS_TEMPLATES[0];
  const savedDefaultForCurrent = getSavedStaffSmsTemplate(
    activeTemplateObj.id,
    activeTemplateObj.defaultText
  );
  const isModifiedFromDefault = messageTemplate.trim() !== activeTemplateObj.defaultText.trim();
  const isModifiedFromSaved = messageTemplate.trim() !== savedDefaultForCurrent.trim();

  const handleSelectTemplate = (tplId: string) => {
    const tpl = STAFF_SMS_TEMPLATES.find((t) => t.id === tplId);
    if (!tpl) return;
    setSelectedTemplateId(tpl.id);
    setMessageTemplate(getSavedStaffSmsTemplate(tpl.id, tpl.defaultText));
    setTemplateSavedNotice(null);
  };

  const handleInsertVariable = (token: string) => {
    const el = textareaRef.current;
    if (!el) {
      setMessageTemplate((prev) => `${prev}${prev.endsWith(' ') || !prev ? '' : ' '}${token}`);
      return;
    }
    const start = el.selectionStart ?? messageTemplate.length;
    const end = el.selectionEnd ?? messageTemplate.length;
    const next = messageTemplate.slice(0, start) + token + messageTemplate.slice(end);
    setMessageTemplate(next);
    requestAnimationFrame(() => {
      el.focus();
      const pos = start + token.length;
      el.setSelectionRange(pos, pos);
    });
  };

  const handleSaveTemplateDefault = () => {
    saveStaffSmsTemplate(activeTemplateObj.id, messageTemplate);
    setTemplateSavedNotice('متن این الگو به‌عنوان پیش‌فرض شخصی شما ذخیره شد.');
    setTimeout(() => setTemplateSavedNotice(null), 3500);
  };

  const handleResetTemplateDefault = () => {
    resetStaffSmsTemplate(activeTemplateObj.id);
    setMessageTemplate(activeTemplateObj.defaultText);
    setTemplateSavedNotice('متن الگو به حالت اولیه بازگردانی شد.');
    setTimeout(() => setTemplateSavedNotice(null), 3500);
  };

  const handleToggleRecipient = (person: StaffMember) => {
    if (!isValidStaffSmsPhone(person.phone)) return;
    setSelectedStaffIds((prev) =>
      prev.includes(person.id) ? prev.filter((id) => id !== person.id) : [...prev, person.id]
    );
  };

  const handleSelectAllFiltered = () => {
    const filteredValidIds = validFilteredRecipients.map((p) => p.id);
    setSelectedStaffIds((prev) => Array.from(new Set([...prev, ...filteredValidIds])));
  };

  const handleClearSelection = () => {
    setSelectedStaffIds([]);
  };

  const handleCopyPhonesAndSample = () => {
    const phones = Array.from(
      new Set(
        selectedTargets
          .map((p) => normalizeSmsPhone(p.phone))
          .filter((ph) => /^09\d{9}$/.test(ph))
      )
    );
    if (!phones.length) {
      setNotice({ type: 'error', text: 'ابتدا حداقل یک همکار با شماره موبایل معتبر انتخاب کنید.' });
      return;
    }
    const bundle = `${previewMessage}\n\nشماره‌ها:\n${phones.join('\n')}`;
    navigator.clipboard.writeText(bundle);
    setNotice({
      type: 'success',
      text: `متن نمونه و ${toPersianDigits(phones.length)} شماره معتبر در کلیپ‌بورد کپی شد.`,
    });
  };

  const resolveStaffLogSchool = (person: StaffMember): { schoolId: number; schoolName: string } => {
    const personSchools = getStaffSchoolIds(person);
    if (schoolFilterId > 0 && (person.is_all_schools || personSchools.includes(schoolFilterId))) {
      const sc = schools.find((s) => Number(s.id) === Number(schoolFilterId));
      return { schoolId: schoolFilterId, schoolName: sc?.name || person.school_name || '' };
    }
    if (!isSenior && managerSchoolIds.length > 0) {
      const matchId = personSchools.find((id) => managerSchoolIds.includes(id)) || managerSchoolIds[0];
      const sc = schools.find((s) => Number(s.id) === Number(matchId));
      return { schoolId: matchId, schoolName: sc?.name || person.school_name || '' };
    }
    const primaryId = Number(person.school_id) || personSchools[0] || activeSchools[0]?.id || 1;
    const sc = schools.find((s) => Number(s.id) === primaryId);
    return {
      schoolId: primaryId,
      schoolName: sc?.name || person.school_name || (person.is_all_schools ? 'کل مجموعه' : ''),
    };
  };

  const handleSendAll = async () => {
    if (!messageTemplate.trim()) {
      setNotice({ type: 'error', text: 'متن پیامک نمی‌تواند خالی باشد.' });
      return;
    }
    if (!selectedTargets.length) {
      setNotice({ type: 'error', text: 'حداقل یک همکار دارای شماره موبایل معتبر انتخاب کنید.' });
      return;
    }

    setIsSending(true);
    setNotice(null);
    setSendProgress({ done: 0, total: selectedTargets.length });

    try {
      const permission = await requestNativeSmsPermission();
      if (!permission.granted) {
        setNotice({
          type: 'error',
          text: permission.webOnly
            ? 'ارسال خودکار با سیم‌کارت فقط در نسخه اندروید فعال است؛ در نسخه وب می‌توانید از دکمه «کپی متن و شماره‌ها» استفاده کنید.'
            : 'مجوز ارسال پیامک (SMS) صادر نشد؛ لطفاً در تنظیمات اندروید دسترسی پیامک را فعال کنید.',
        });
        return;
      }

      let sentCount = 0;
      let failedCount = 0;

      for (let i = 0; i < selectedTargets.length; i++) {
        const person = selectedTargets[i];
        const phone = normalizeSmsPhone(person.phone);
        const text = renderStaffSmsTemplate(
          messageTemplate,
          person,
          schools,
          schoolFilterId || undefined
        );
        const { schoolId, schoolName } = resolveStaffLogSchool(person);

        try {
          await sendNativeSimSms(phone, text);
          recordSmsLog({
            kind: 'staff',
            student_id: person.id,
            student_name: person.name,
            school_id: schoolId,
            school_name: schoolName,
            grade: person.role_title,
            phone,
            message: text,
            status: 'sent',
          });
          sentCount++;
        } catch (err) {
          recordSmsLog({
            kind: 'staff',
            student_id: person.id,
            student_name: person.name,
            school_id: schoolId,
            school_name: schoolName,
            grade: person.role_title,
            phone,
            message: text,
            status: 'failed',
            error: err instanceof Error ? err.message : 'خطا در ارسال پیامک',
          });
          failedCount++;
        }

        setSendProgress({ done: i + 1, total: selectedTargets.length });
      }

      if (failedCount === 0) {
        setNotice({
          type: 'success',
          text: `پیامک برای ${toPersianDigits(sentCount)} همکار با موفقیت به سیم‌کارت ارسال و در تاریخچه ثبت شد.`,
        });
      } else {
        setNotice({
          type: 'error',
          text: `${toPersianDigits(sentCount)} مورد ارسال شد و ${toPersianDigits(failedCount)} مورد ناموفق بود (جزئیات در تاریخچه ثبت شد).`,
        });
      }
    } catch (error) {
      setNotice({
        type: 'error',
        text: error instanceof Error ? error.message : 'خطا در ارسال پیامک به پرسنل.',
      });
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] bg-black/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={() => !isSending && onClose()}
      dir="rtl"
    >
      <div
        className="bg-white rounded-t-3xl sm:rounded-3xl max-w-3xl w-full shadow-2xl border border-[#e5dde8] max-h-[92vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 sm:px-6 py-4 border-b border-gray-100 flex items-center justify-between gap-3 shrink-0 bg-[#fcfaff]">
          <div className="min-w-0">
            <h3 className="text-base font-black text-[#341648] truncate">
              مرکز پیامک مناسبتی و تبریک پرسنل
            </h3>
            <p className="text-[11px] text-gray-500 mt-0.5 truncate">
              {isSenior
                ? 'دسترسی کامل به همکاران تمام مدارس مجموعه'
                : `محدوده دسترسی: ${accessibleSchools.map((s) => s.name).join('، ') || currentUser?.school_name || 'مدرسه شما'}`}
            </p>
          </div>
          <button
            type="button"
            onClick={() => !isSending && onClose()}
            disabled={isSending}
            className="min-h-[44px] min-w-[44px] rounded-2xl bg-white border border-[#e5dde8] text-gray-500 hover:text-gray-800 flex items-center justify-center shrink-0"
            aria-label="بستن"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Segmented Tabs */}
        <div className="px-4 sm:px-6 pt-3 pb-2 border-b border-gray-100 flex items-center gap-2 bg-white shrink-0">
          <div className="flex items-center gap-1 p-1 bg-[#f5f2f7] rounded-xl w-full sm:w-auto">
            <button
              type="button"
              onClick={() => setActiveTab('compose')}
              className={`flex-1 sm:flex-none px-4 py-2 rounded-lg text-xs font-bold transition-all whitespace-nowrap flex items-center justify-center gap-1.5 min-h-[40px] ${
                activeTab === 'compose'
                  ? 'bg-white text-[#341648] shadow-xs'
                  : 'text-gray-600 hover:text-[#341648]'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>ارسال پیامک مناسبتی</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('history')}
              className={`flex-1 sm:flex-none px-4 py-2 rounded-lg text-xs font-bold transition-all whitespace-nowrap flex items-center justify-center gap-1.5 min-h-[40px] ${
                activeTab === 'history'
                  ? 'bg-white text-[#341648] shadow-xs'
                  : 'text-gray-600 hover:text-[#341648]'
              }`}
            >
              <History className="w-3.5 h-3.5" />
              <span className="tabular-nums">
                تاریخچه پرسنل ({toPersianDigits(staffHistoryLogs.length)})
              </span>
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
          {notice && (
            <div
              className={`p-3 rounded-2xl border text-xs font-bold flex items-start justify-between gap-2 ${
                notice.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-rose-50 border-rose-200 text-rose-900'
              }`}
            >
              <div className="flex items-start gap-2">
                {notice.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                )}
                <span>{notice.text}</span>
              </div>
              <button
                type="button"
                onClick={() => setNotice(null)}
                className="p-1 rounded-lg hover:bg-black/5 shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {activeTab === 'compose' ? (
            <>
              {/* Step 1: Occasion & Message Composer */}
              <section className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-black text-[#341648]">
                    ۱. انتخاب مناسبت و متن پیامک
                  </span>
                  <div className="flex flex-wrap items-center gap-1 p-1 bg-[#f5f2f7] rounded-xl">
                    {CATEGORIES.map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setSelectedCategory(cat)}
                        className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-all whitespace-nowrap ${
                          selectedCategory === cat
                            ? 'bg-white text-[#341648] shadow-2xs'
                            : 'text-gray-600 hover:text-[#341648]'
                        }`}
                      >
                        {cat}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Template Choices */}
                <div className="flex items-center gap-2 overflow-x-auto pb-1">
                  {filteredTemplates.map((tpl) => {
                    const active = tpl.id === selectedTemplateId;
                    return (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => handleSelectTemplate(tpl.id)}
                        className={`px-3 py-2 rounded-xl border text-xs font-bold whitespace-nowrap shrink-0 transition-all min-h-[40px] ${
                          active
                            ? 'bg-[#62205f] text-white border-[#62205f] shadow-xs'
                            : 'bg-[#fcfaff] text-[#341648] border-[#e5dde8] hover:border-purple-300'
                        }`}
                        style={active ? { backgroundColor: accentColor, borderColor: accentColor } : {}}
                      >
                        {tpl.title}
                      </button>
                    );
                  })}
                </div>

                {/* Textarea */}
                <div className="space-y-2">
                  <textarea
                    ref={textareaRef}
                    rows={3}
                    value={messageTemplate}
                    onChange={(e) => setMessageTemplate(e.target.value)}
                    placeholder="متن پیامک به همکاران را بنویسید..."
                    className="w-full p-3.5 rounded-2xl border border-[#e5dde8] bg-[#fdfcfd] text-xs sm:text-sm leading-6 text-[#341648] focus:outline-hidden focus:border-[#62205f]"
                  />

                  {/* Variable chips + Save default + Counter */}
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-gray-500 font-semibold">درج خودکار:</span>
                      {TEMPLATE_VARIABLES.map((v) => (
                        <button
                          key={v.token}
                          type="button"
                          onClick={() => handleInsertVariable(v.token)}
                          className="px-2.5 py-1 rounded-lg bg-[#f5f2f7] hover:bg-purple-100 text-[#341648] font-bold border border-[#e5dde8] transition-colors whitespace-nowrap"
                        >
                          {v.label}
                        </button>
                      ))}
                    </div>

                    <div className="flex items-center gap-3 text-gray-500 tabular-nums">
                      <span>
                        {toPersianDigits(smsStats.length)} کاراکتر · {toPersianDigits(smsStats.pages)} پیامک
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {isModifiedFromSaved && (
                        <button
                          type="button"
                          onClick={handleSaveTemplateDefault}
                          className="px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-[11px] font-bold flex items-center gap-1"
                        >
                          <Save className="w-3.5 h-3.5" />
                          <span>ذخیره به‌عنوان پیش‌فرض الگو</span>
                        </button>
                      )}
                      {isModifiedFromDefault && (
                        <button
                          type="button"
                          onClick={handleResetTemplateDefault}
                          className="px-3 py-1.5 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 text-[11px] font-bold flex items-center gap-1"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>بازنشانی متن اصلی</span>
                        </button>
                      )}
                    </div>
                    {templateSavedNotice && (
                      <span className="text-[11px] font-bold text-emerald-700">
                        {templateSavedNotice}
                      </span>
                    )}
                  </div>
                </div>

                {/* Live Personalized Preview */}
                {previewTarget && (
                  <div className="rounded-2xl bg-[#fcfaff] border border-[#ede5ef] p-3 space-y-1">
                    <div className="text-[11px] font-bold text-gray-500 flex items-center justify-between">
                      <span>پیش‌نمایش پیام برای «{previewTarget.name}»</span>
                      <span>{previewTarget.role_title}</span>
                    </div>
                    <p className="text-xs text-[#341648] leading-6 whitespace-pre-wrap">
                      {previewMessage}
                    </p>
                  </div>
                )}
              </section>

              <div className="border-t border-gray-100" />

              {/* Step 2: Recipients */}
              <section className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-black text-[#341648] tabular-nums">
                    ۲. انتخاب همکاران ({toPersianDigits(selectedTargets.length)} نفر انتخاب‌شده)
                  </span>
                  <div className="flex items-center gap-2 text-xs">
                    <button
                      type="button"
                      onClick={handleSelectAllFiltered}
                      disabled={validFilteredRecipients.length === 0}
                      className="px-3 py-1.5 rounded-xl bg-[#f5f2f7] hover:bg-purple-100 text-[#341648] font-bold disabled:opacity-40 whitespace-nowrap"
                    >
                      انتخاب همه ({toPersianDigits(validFilteredRecipients.length)})
                    </button>
                    <button
                      type="button"
                      onClick={handleClearSelection}
                      disabled={selectedStaffIds.length === 0}
                      className="px-3 py-1.5 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold disabled:opacity-40 whitespace-nowrap"
                    >
                      پاک کردن انتخاب
                    </button>
                  </div>
                </div>

                {/* Audience quick filters */}
                <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                  {[
                    { id: 'all', label: 'همه همکاران', count: accessibleStaff.length },
                    { id: 'birthdays_week', label: 'تولدهای ۷ روز آینده', count: weekBirthdays.length },
                    { id: 'birthdays_month', label: 'تولدهای این ماه', count: monthBirthdays.length },
                    { id: 'teachers', label: 'آموزگاران و مربیان' },
                    { id: 'admin', label: 'کادر اداری و مدیریت' },
                  ].map((item) => {
                    const active = audienceFilter === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setAudienceFilter(item.id as AudienceFilter)}
                        className={`px-3 py-2 rounded-xl border text-[11px] font-bold whitespace-nowrap shrink-0 transition-all min-h-[40px] ${
                          active
                            ? 'bg-[#341648] text-white border-[#341648]'
                            : 'bg-white text-gray-700 border-[#e5dde8] hover:border-purple-300'
                        }`}
                      >
                        {item.label}
                        {typeof item.count === 'number'
                          ? ` (${toPersianDigits(item.count)})`
                          : ''}
                      </button>
                    );
                  })}
                </div>

                {/* School + Search */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="relative">
                    <Search className="w-4 h-4 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={recipientSearch}
                      onChange={(e) => setRecipientSearch(e.target.value)}
                      placeholder="جستجوی نام، سمت یا شماره همراه..."
                      className="w-full pr-9 pl-3 py-2.5 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-xs font-semibold text-[#341648] focus:outline-hidden focus:border-[#62205f]"
                    />
                  </div>

                  {isSenior || accessibleSchools.length > 1 ? (
                    <SchoolSelect
                      schools={isSenior ? activeSchools : accessibleSchools}
                      value={schoolFilterId}
                      onChange={(v) => setSchoolFilterId(Number(v))}
                      includeAll
                      allValue={0}
                      allLabel={isSenior ? 'همه مدارس مجموعه' : `همه مدارس من (${accessibleSchools.length})`}
                      className="w-full px-3 py-2.5 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-xs font-bold text-[#341648]"
                    />
                  ) : (
                    <div className="px-3 py-2.5 bg-gray-50 rounded-xl border border-gray-200 text-xs font-bold text-gray-600 flex items-center truncate">
                      {accessibleSchools[0]?.name || currentUser?.school_name || 'مدرسه شما'}
                    </div>
                  )}
                </div>

                {/* Staff Checklist */}
                {filteredRecipients.length === 0 ? (
                  <div className="p-6 text-center text-xs text-gray-400 bg-[#fcfaff] rounded-2xl border border-[#ede5ef]">
                    همکاری مطابق فیلتر انتخابی یافت نشد.
                  </div>
                ) : (
                  <div className="divide-y divide-gray-100 rounded-2xl border border-[#e5dde8] overflow-hidden max-h-72 overflow-y-auto bg-white">
                    {filteredRecipients.map((person) => {
                      const validPhone = isValidStaffSmsPhone(person.phone);
                      const checked = validPhone && selectedStaffIds.includes(person.id);
                      const weekBday = weekBirthdayMap.get(person.id);
                      const monthBday = monthBirthdayMap.get(person.id);
                      const bdayInfo = weekBday || monthBday;
                      const greeted = wasStaffGreetedRecently(person, smsLogs, 10);
                      const schoolNames = getStaffSchoolNames(person, schools).join('، ');

                      return (
                        <label
                          key={person.id}
                          className={`flex items-center justify-between gap-3 px-3.5 py-3 min-h-[58px] transition-colors ${
                            validPhone
                              ? checked
                                ? 'bg-purple-50/70 cursor-pointer'
                                : 'hover:bg-gray-50 cursor-pointer'
                              : 'bg-gray-50/60 opacity-70 cursor-not-allowed'
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={!validPhone || isSending}
                              onChange={() => handleToggleRecipient(person)}
                              className="w-4 h-4 accent-[#62205f] shrink-0"
                            />

                            {person.photo_url ? (
                              <div className="w-9 h-9 rounded-xl overflow-hidden border border-[#e5dde8] bg-[#f5f2f7] shrink-0">
                                <AttachmentImg
                                  src={person.photo_url}
                                  alt={person.name}
                                  className="w-full h-full object-cover"
                                />
                              </div>
                            ) : (
                              <div className="w-9 h-9 rounded-xl bg-[#f5f2f7] text-[#62205f] flex items-center justify-center shrink-0">
                                <UserIcon className="w-4 h-4" />
                              </div>
                            )}

                            <div className="min-w-0">
                              <div className="text-xs font-bold text-[#341648] truncate">
                                {person.name}
                              </div>
                              <div className="text-[11px] text-gray-500 truncate mt-0.5">
                                {person.role_title} · {schoolNames}
                              </div>
                              <div className="flex flex-wrap items-center gap-2 text-[11px] mt-0.5">
                                <span
                                  className={`font-mono tabular-nums ${
                                    validPhone ? 'text-gray-700' : 'text-rose-600 font-bold'
                                  }`}
                                  dir="ltr"
                                >
                                  {validPhone ? normalizeSmsPhone(person.phone) : 'شماره همراه نامعتبر'}
                                </span>
                                {bdayInfo && (
                                  <span className="text-amber-800 font-bold inline-flex items-center gap-1">
                                    <Cake className="w-3 h-3 text-amber-600" />
                                    <span>
                                      {bdayInfo.jalaliDateLabel} (
                                      {formatBirthdayCountdownLabel(bdayInfo.daysUntil)})
                                    </span>
                                  </span>
                                )}
                                {greeted && (
                                  <span className="text-emerald-700 font-bold">
                                    · پیام اخیر ارسال شده
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                )}
              </section>
            </>
          ) : (
            /* History Tab */
            <section className="space-y-3">
              <div className="relative">
                <Search className="w-4 h-4 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={historySearch}
                  onChange={(e) => setHistorySearch(e.target.value)}
                  placeholder="جستجو در نام همکار، شماره، متن پیامک یا فرستنده..."
                  className="w-full pr-9 pl-3 py-2.5 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-xs font-semibold text-[#341648] focus:outline-hidden focus:border-[#62205f]"
                />
              </div>

              {staffHistoryLogs.length === 0 ? (
                <div className="p-8 text-center text-xs text-gray-400 bg-[#fcfaff] rounded-2xl border border-[#ede5ef]">
                  هنوز پیامکی برای پرسنل ثبت نشده است.
                </div>
              ) : (
                <div className="divide-y divide-gray-100 rounded-2xl border border-[#e5dde8] bg-white">
                  {staffHistoryLogs.map((log) => {
                    const ok = log.status === 'sent' || log.status === 'delivered';
                    return (
                      <div key={log.id} className="p-3.5 space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="text-xs font-bold text-[#341648]">
                            {log.student_name}
                            {log.grade ? ` · ${log.grade}` : ''}
                            <span className="text-gray-400 mx-1.5">·</span>
                            <span className="font-mono text-gray-600 tabular-nums" dir="ltr">
                              {log.phone}
                            </span>
                          </div>
                          <div className="flex items-center gap-2 text-[11px]">
                            <span className={ok ? 'text-emerald-700 font-bold' : 'text-rose-700 font-bold'}>
                              {ok ? 'ارسال موفق' : 'ناموفق'}
                            </span>
                            <span className="text-gray-400">·</span>
                            <span className="text-gray-400">{formatSmsSentAt(log.sent_at)}</span>
                          </div>
                        </div>
                        <div className="text-[11px] text-gray-500">
                          {[log.school_name, log.sent_by ? `فرستنده: ${log.sent_by}` : '']
                            .filter(Boolean)
                            .join(' · ')}
                        </div>
                        <p className="text-xs text-[#302735] bg-[#fcfaff] rounded-xl p-2.5 border border-gray-100 whitespace-pre-wrap leading-6">
                          {log.message}
                        </p>
                        {log.error && (
                          <div className="text-[11px] text-rose-700 font-semibold">{log.error}</div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          )}
        </div>

        {/* Footer Actions */}
        {activeTab === 'compose' && (
          <div className="px-4 sm:px-6 py-3.5 border-t border-gray-100 bg-[#fcfaff] flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCopyPhonesAndSample}
                disabled={isSending || selectedTargets.length === 0}
                className="min-h-[44px] px-3.5 py-2 rounded-xl border border-[#e5dde8] bg-white hover:bg-gray-50 text-[#341648] text-xs font-bold flex items-center gap-1.5 disabled:opacity-40 whitespace-nowrap"
              >
                <Copy className="w-4 h-4 text-gray-500" />
                <span>کپی متن و شماره‌ها</span>
              </button>
            </div>

            <div className="flex items-center gap-2 flex-1 sm:flex-none justify-end">
              <button
                type="button"
                onClick={() => !isSending && onClose()}
                disabled={isSending}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-gray-200 bg-white text-xs font-bold text-gray-700 hover:bg-gray-50 whitespace-nowrap"
              >
                بستن
              </button>
              <button
                type="button"
                onClick={() => void handleSendAll()}
                disabled={isSending || selectedTargets.length === 0 || !messageTemplate.trim()}
                className="min-h-[44px] px-5 py-2 rounded-xl text-white text-xs font-bold shadow-sm active:scale-95 transition-all flex items-center justify-center gap-2 disabled:opacity-50 whitespace-nowrap"
                style={{ backgroundColor: accentColor }}
              >
                <Send className="w-4 h-4" />
                <span>
                  {isSending && sendProgress
                    ? `در حال ارسال ${toPersianDigits(sendProgress.done)} از ${toPersianDigits(sendProgress.total)}...`
                    : `ارسال پیامک (${toPersianDigits(selectedTargets.length)} همکار)`}
                </span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

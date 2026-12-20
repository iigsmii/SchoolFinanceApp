import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Cake, CheckCircle2, MessageSquare, Save, Search, Send, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useBackClose } from '../hooks/useBackClose';
import { groupSmsByMessage, type SmsComposeGroup } from '../services/nativeSms';
import { Student } from '../types';
import { toPersianDigits } from '../utils/jalali';
import {
  canUserAccessStudent,
  countSmsPages,
  formatBirthdayCountdownLabel,
  getCurrentJalaliMonthStudentBirthdays,
  getSavedStudentBirthdayTemplate,
  getStudentSmsTargets,
  getUpcomingStudentBirthdays,
  renderStudentBirthdayTemplate,
  saveStudentBirthdayTemplate,
  STUDENT_BIRTHDAY_TEMPLATES,
  StudentBirthdayItem,
  StudentBirthdayTargetMode,
  wasStudentBirthdayGreetedRecently,
} from '../utils/studentBirthdays';
import { SmsComposeQueueModal } from './SmsComposeQueueModal';
import SchoolSelect from './SchoolSelect';
import { userAssignedSchoolIds } from '../utils/staffHelpers';

export type StudentBirthdayScope = 'week' | 'month' | 'all_with_birth';

export interface StudentBirthdaySmsModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialScope?: StudentBirthdayScope;
  initialSelectedStudentIds?: number[];
  initialSchoolId?: number;
}

const TEMPLATE_VARIABLES = [
  { token: '{نام}', label: 'نام دانش‌آموز' },
  { token: '{نام_کوچک}', label: 'نام کوچک' },
  { token: '{پایه}', label: 'پایه' },
  { token: '{مدرسه}', label: 'نام مدرسه' },
];

interface QueueEntry {
  student: Student;
  phone: string;
  recipient: 'mother' | 'father';
}

export const StudentBirthdaySmsModal: React.FC<StudentBirthdaySmsModalProps> = ({
  isOpen,
  onClose,
  initialScope = 'week',
  initialSelectedStudentIds,
  initialSchoolId = 0,
}) => {
  useBackClose(isOpen, onClose);

  const {
    currentUser,
    accentColor,
    schools,
    students,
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

  const [scope, setScope] = useState<StudentBirthdayScope>(initialScope);
  const [schoolFilterId, setSchoolFilterId] = useState<number>(initialSchoolId);
  const [gradeFilter, setGradeFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [targetMode, setTargetMode] = useState<StudentBirthdayTargetMode>('mother');
  const [selectedStudentIds, setSelectedStudentIds] = useState<number[]>([]);

  const [selectedTemplateId, setSelectedTemplateId] = useState(STUDENT_BIRTHDAY_TEMPLATES[0].id);
  const [messageTemplate, setMessageTemplate] = useState(() =>
    getSavedStudentBirthdayTemplate(STUDENT_BIRTHDAY_TEMPLATES[0].id, STUDENT_BIRTHDAY_TEMPLATES[0].defaultText)
  );
  const [savedNotice, setSavedNotice] = useState('');
  const [queueGroups, setQueueGroups] = useState<SmsComposeGroup<QueueEntry>[] | null>(null);
  const [notice, setNotice] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const weekBirthdays = useMemo(
    () => getUpcomingStudentBirthdays(students, currentUser, schools, 7),
    [students, currentUser, schools]
  );
  const monthBirthdays = useMemo(
    () => getCurrentJalaliMonthStudentBirthdays(students, currentUser, schools),
    [students, currentUser, schools]
  );
  const yearBirthdays = useMemo(
    () => getUpcomingStudentBirthdays(students, currentUser, schools, 365),
    [students, currentUser, schools]
  );

  useEffect(() => {
    if (!isOpen) return;
    setScope(initialScope);
    setSchoolFilterId(initialSchoolId || 0);
    setGradeFilter('all');
    setSearch('');
    setNotice('');
    setQueueGroups(null);
    if (initialSelectedStudentIds && initialSelectedStudentIds.length > 0) {
      setSelectedStudentIds(initialSelectedStudentIds);
    } else {
      const source = initialScope === 'month' ? monthBirthdays : initialScope === 'all_with_birth' ? yearBirthdays : weekBirthdays;
      setSelectedStudentIds(source.filter((b) => b.hasValidPhone).map((b) => b.student.id));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, initialScope, initialSchoolId]);

  const activeList: StudentBirthdayItem[] = useMemo(() => {
    const base =
      scope === 'week'
        ? weekBirthdays
        : scope === 'month'
        ? monthBirthdays
        : yearBirthdays;
    const q = search.trim().toLowerCase();
    return base.filter((item) => {
      if (!canUserAccessStudent(currentUser, item.student, schools)) return false;
      if (schoolFilterId > 0 && Number(item.student.school_id) !== Number(schoolFilterId)) return false;
      if (gradeFilter !== 'all' && String(item.student.grade || '').trim() !== gradeFilter) return false;
      if (!q) return true;
      return (
        String(item.student.name || '').toLowerCase().includes(q)
        || String(item.student.grade || '').toLowerCase().includes(q)
        || String(item.student.school_name || '').toLowerCase().includes(q)
      );
    });
  }, [scope, weekBirthdays, monthBirthdays, yearBirthdays, currentUser, schools, schoolFilterId, gradeFilter, search]);

  const gradeOptions = useMemo(() => {
    const source = scope === 'week' ? weekBirthdays : scope === 'month' ? monthBirthdays : yearBirthdays;
    return Array.from(new Set(source.map((b) => String(b.student.grade || '').trim()).filter(Boolean)))
      .sort((a, b) => a.localeCompare(b, 'fa'));
  }, [scope, weekBirthdays, monthBirthdays, yearBirthdays]);

  const sampleStudent = useMemo(() => {
    const firstSelected = activeList.find((item) => selectedStudentIds.includes(item.student.id));
    return firstSelected?.student || activeList[0]?.student || students[0];
  }, [activeList, selectedStudentIds, students]);

  const previewText = useMemo(
    () => (sampleStudent ? renderStudentBirthdayTemplate(messageTemplate, sampleStudent, schools) : messageTemplate),
    [messageTemplate, sampleStudent, schools]
  );
  const smsStats = useMemo(() => countSmsPages(previewText), [previewText]);

  if (!isOpen) return null;

  const handleSelectTemplate = (tplId: string) => {
    const tpl = STUDENT_BIRTHDAY_TEMPLATES.find((t) => t.id === tplId);
    if (!tpl) return;
    setSelectedTemplateId(tpl.id);
    setMessageTemplate(getSavedStudentBirthdayTemplate(tpl.id, tpl.defaultText));
    setSavedNotice('');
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
      el.setSelectionRange(start + token.length, start + token.length);
    });
  };

  const handleToggleStudent = (item: StudentBirthdayItem) => {
    if (!item.hasValidPhone) return;
    setSelectedStudentIds((prev) =>
      prev.includes(item.student.id)
        ? prev.filter((id) => id !== item.student.id)
        : [...prev, item.student.id]
    );
  };

  const handleStartCompose = () => {
    setNotice('');
    if (!messageTemplate.trim()) {
      setNotice('متن پیام تبریک خالی است.');
      return;
    }
    const entries: Array<{ phone: string; message: string; item: QueueEntry }> = [];
    activeList.forEach((item) => {
      if (!selectedStudentIds.includes(item.student.id)) return;
      const targets = getStudentSmsTargets(item.student, targetMode);
      const text = renderStudentBirthdayTemplate(messageTemplate, item.student, schools);
      targets.forEach((t) => {
        entries.push({
          phone: t.phone,
          message: text,
          item: { student: item.student, phone: t.phone, recipient: t.recipient },
        });
      });
    });
    const groups = groupSmsByMessage(entries);
    if (groups.length === 0) {
      setNotice('هیچ دانش‌آموز دارای شماره موبایل معتبر انتخاب نشده است.');
      return;
    }
    setQueueGroups(groups);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4" dir="rtl">
      <div className="bg-white rounded-3xl w-full max-w-2xl max-h-[92vh] supports-[height:100dvh]:max-h-[92dvh] flex flex-col overflow-hidden shadow-2xl border border-[#e5dde8]">
        {/* Header */}
        <div className="shrink-0 flex items-center justify-between gap-3 px-5 py-4 border-b border-[#e5dde8] bg-[#fcfaff]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
              <Cake className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-black text-[#341648] truncate">
                تولد دانش‌آموزان و پیامک تبریک
              </h2>
              <p className="text-[11px] text-gray-500 truncate">
                ارسال از برنامه پیامک گوشی به شماره مادر یا پدر (بدون صفحه سفید)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl hover:bg-gray-100 text-gray-500"
            aria-label="بستن"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-4">
          {notice && (
            <div className="rounded-2xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs font-bold text-rose-800">
              {notice}
            </div>
          )}

          {/* Scope Tabs */}
          <div className="grid grid-cols-3 gap-2">
            {[
              { id: 'week' as const, label: `۷ روز آینده (${toPersianDigits(weekBirthdays.length)})` },
              { id: 'month' as const, label: `این ماه (${toPersianDigits(monthBirthdays.length)})` },
              { id: 'all_with_birth' as const, label: `همه (${toPersianDigits(yearBirthdays.length)})` },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setScope(tab.id)}
                className={`py-2 px-2 rounded-xl border text-xs font-bold transition-all ${
                  scope === tab.id
                    ? 'text-white border-transparent shadow-xs'
                    : 'bg-white border-[#e5dde8] text-gray-700 hover:bg-gray-50'
                }`}
                style={scope === tab.id ? { backgroundColor: accentColor } : undefined}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Filters */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <div className="flex items-center gap-1.5 rounded-xl border border-[#e5dde8] bg-[#fcfaff] px-3 py-2">
              <Search className="w-4 h-4 text-gray-400 shrink-0" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="جستجوی دانش‌آموز..."
                className="w-full bg-transparent text-xs outline-hidden"
              />
            </div>
            {(isSenior || accessibleSchools.length > 1) && (
              <SchoolSelect
                schools={accessibleSchools}
                value={schoolFilterId}
                onChange={(v) => setSchoolFilterId(Number(v))}
                includeAll
                allValue={0}
                allLabel="همه مدارس"
                className="px-3 py-2 rounded-xl border border-[#e5dde8] bg-[#fcfaff] text-xs font-bold text-[#341648]"
              />
            )}
            <select
              value={gradeFilter}
              onChange={(e) => setGradeFilter(e.target.value)}
              className="px-3 py-2 rounded-xl border border-[#e5dde8] bg-[#fcfaff] text-xs font-bold text-[#341648]"
            >
              <option value="all">همه پایه‌ها</option>
              {gradeOptions.map((g) => (
                <option key={g} value={g}>پایه {g}</option>
              ))}
            </select>
          </div>

          {/* Target Phone Mode */}
          <div className="flex flex-wrap items-center justify-between gap-2 bg-[#fcfaff] border border-[#e5dde8] rounded-2xl p-3">
            <span className="text-xs font-bold text-[#341648]">شماره گیرنده پیامک:</span>
            <div className="flex items-center gap-1.5">
              {[
                { id: 'mother' as const, label: 'مادر' },
                { id: 'father' as const, label: 'پدر' },
                { id: 'both' as const, label: 'هر دو' },
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setTargetMode(m.id)}
                  className={`px-3 py-1 rounded-lg border text-xs font-bold ${
                    targetMode === m.id
                      ? 'bg-purple-100 border-purple-400 text-[#341648]'
                      : 'bg-white border-gray-200 text-gray-600'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          {/* Student List */}
          <div className="rounded-2xl border border-[#e5dde8] overflow-hidden">
            <div className="flex items-center justify-between px-3 py-2 bg-gray-50 border-b border-[#e5dde8] text-[11px] font-bold text-gray-600">
              <span>{toPersianDigits(selectedStudentIds.length)} نفر انتخاب شده از {toPersianDigits(activeList.length)} نفر</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setSelectedStudentIds(activeList.filter((b) => b.hasValidPhone).map((b) => b.student.id))
                  }
                  className="text-[#62205f] hover:underline"
                >
                  انتخاب همه
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedStudentIds([])}
                  className="text-gray-500 hover:underline"
                >
                  لغو
                </button>
              </div>
            </div>
            <div className="max-h-52 overflow-y-auto divide-y divide-gray-100">
              {activeList.length === 0 ? (
                <div className="p-5 text-center text-xs text-gray-400">
                  {scope === 'week'
                    ? 'در ۷ روز آینده تولد ثبت‌شده‌ای برای دانش‌آموزان یافت نشد.'
                    : 'دانش‌آموزی با تاریخ تولد در این بازه ثبت نشده است.'}
                </div>
              ) : (
                activeList.map((item) => {
                  const selected = selectedStudentIds.includes(item.student.id);
                  const greeted = wasStudentBirthdayGreetedRecently(item.student, smsLogs);
                  return (
                    <label
                      key={item.student.id}
                      className={`flex items-center justify-between gap-3 px-3 py-2.5 text-xs ${
                        item.hasValidPhone ? 'cursor-pointer hover:bg-purple-50/50' : 'opacity-55'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          checked={selected}
                          disabled={!item.hasValidPhone}
                          onChange={() => handleToggleStudent(item)}
                          className="accent-purple-800 shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="font-bold text-[#341648] truncate flex items-center gap-1.5">
                            <span>{item.student.name}</span>
                            {greeted && (
                              <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded-md">
                                <CheckCircle2 className="w-2.5 h-2.5" /> تبریک داده شده
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-gray-500 truncate">
                            {formatBirthdayCountdownLabel(item.daysUntil)} · {item.jalaliDateLabel} · پایه {item.student.grade} · {item.student.school_name}
                          </div>
                        </div>
                      </div>
                      <span className="text-[10px] font-mono text-gray-500 shrink-0" dir="ltr">
                        {item.hasValidPhone
                          ? (targetMode === 'father' ? (item.fatherPhone || item.motherPhone) : (item.motherPhone || item.fatherPhone))
                          : 'بدون شماره'}
                      </span>
                    </label>
                  );
                })
              )}
            </div>
          </div>

          {/* Template & Editor */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {STUDENT_BIRTHDAY_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => handleSelectTemplate(tpl.id)}
                  className={`px-2.5 py-1 rounded-xl border text-[11px] font-bold ${
                    selectedTemplateId === tpl.id
                      ? 'bg-amber-100 border-amber-400 text-amber-950'
                      : 'bg-gray-50 border-gray-200 text-gray-700'
                  }`}
                >
                  {tpl.title}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {TEMPLATE_VARIABLES.map((v) => (
                <button
                  key={v.token}
                  type="button"
                  onClick={() => handleInsertVariable(v.token)}
                  className="px-2 py-1 rounded-lg bg-purple-50 border border-purple-200 text-[11px] font-bold text-[#62205f] hover:bg-purple-100"
                >
                  + {v.label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  saveStudentBirthdayTemplate(selectedTemplateId, messageTemplate);
                  setSavedNotice('متن الگو ذخیره شد.');
                  window.setTimeout(() => setSavedNotice(''), 2500);
                }}
                className="mr-auto inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-800 text-[11px] font-bold"
              >
                <Save className="w-3 h-3" /> ذخیره الگو
              </button>
            </div>
            {savedNotice && <p className="text-[11px] text-emerald-700 font-bold">{savedNotice}</p>}

            <textarea
              ref={textareaRef}
              rows={3}
              value={messageTemplate}
              onChange={(e) => setMessageTemplate(e.target.value)}
              className="w-full rounded-2xl border border-[#e5dde8] bg-[#fcfaff] p-3 text-xs leading-6 text-[#341648] focus:outline-hidden focus:border-[#62205f]"
            />
            <div className="flex items-center justify-between text-[11px] text-gray-500">
              <span className="inline-flex items-center gap-1">
                <MessageSquare className="w-3.5 h-3.5" />
                {toPersianDigits(smsStats.length)} کاراکتر ({toPersianDigits(smsStats.pages)} صفحه پیامک)
              </span>
            </div>

            {previewText && (
              <div className="rounded-xl bg-gray-50 border border-gray-200 p-2.5 text-[11px] text-gray-700 leading-6">
                <span className="font-bold text-[#341648]">پیش‌نمایش: </span>
                {previewText}
              </div>
            )}
          </div>
        </div>

        {/* Sticky Footer */}
        <div className="shrink-0 p-4 border-t border-[#e5dde8] bg-white flex items-center gap-2">
          <button
            type="button"
            onClick={handleStartCompose}
            className="flex-1 py-3 px-4 rounded-xl text-white font-bold text-sm flex items-center justify-center gap-2 shadow-md active:scale-95 transition-all"
            style={{ backgroundColor: accentColor }}
          >
            <Send className="w-4 h-4" />
            <span>آماده‌سازی و ارسال پیامک تبریک</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="py-3 px-4 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold text-sm"
          >
            بستن
          </button>
        </div>
      </div>

      {queueGroups && (
        <SmsComposeQueueModal<QueueEntry>
          title="ارسال تبریک تولد دانش‌آموزان"
          groups={queueGroups}
          nameOf={(entry) => `${entry.student.name} (${entry.recipient === 'mother' ? 'مادر' : 'پدر'})`}
          onOpened={(group) => {
            group.items.forEach((entry) => {
              recordSmsLog({
                student_id: entry.student.id,
                student_name: entry.student.name,
                school_id: entry.student.school_id,
                school_name: entry.student.school_name,
                grade: entry.student.grade,
                phone: entry.phone,
                recipient: entry.recipient,
                amount: 0,
                overdue_days: 0,
                message: group.message,
                status: 'sent',
                kind: 'announcement',
              });
            });
          }}
          onClose={() => setQueueGroups(null)}
        />
      )}
    </div>
  );
};

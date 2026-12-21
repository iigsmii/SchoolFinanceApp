import React, { useEffect, useMemo, useState } from 'react';
import { Header } from '../Header';
import SchoolSelect from '../SchoolSelect';
import { useApp } from '../../context/AppContext';
import { useBackClose } from '../../hooks/useBackClose';
import { Student } from '../../types';
import {
  formatSmsSentAt,
  groupSmsByMessage,
  isValidMobilePhone,
  normalizeSmsPhone,
} from '../../services/nativeSms';
import { SmsComposeQueueModal } from '../SmsComposeQueueModal';
import { Megaphone, Send, Users, Smartphone, Globe, History, CheckCircle2, XCircle, AlertTriangle, Trash2 } from 'lucide-react';

export const AnnouncementsScreen: React.FC = () => {
  const {
    currentUser,
    students,
    schools,
    accentColor,
    announcementSmsLogs,
    recordSmsLog,
    clearAnnouncementSmsLogs,
  } = useApp();
  const senior = currentUser?.role === 'senior' || currentUser?.role === 'admin';
  const [schoolId, setSchoolId] = useState<number>(senior ? 0 : currentUser?.school_id || 0);
  const [grade, setGrade] = useState('all');
  const [recipient, setRecipient] = useState<'mother' | 'father' | 'both'>('mother');
  const [provider, setProvider] = useState<'sim' | 'panel'>('sim');
  const [message, setMessage] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  useBackClose(confirmed, () => setConfirmed(false));
  const [queue, setQueue] = useState<ReturnType<typeof groupSmsByMessage<{ student: Student; phone: string; who: 'mother' | 'father' }>> | null>(null);
  const [tab, setTab] = useState<'compose' | 'history'>('compose');
  const [notice, setNotice] = useState('');
  const [selectedStudentIds, setSelectedStudentIds] = useState<number[]>([]);
  const [historySchoolId, setHistorySchoolId] = useState<number>(senior ? 0 : currentUser?.school_id || 0);

  const filteredStudents = useMemo(
    () => students.filter((s) => s.active !== false && (schoolId === 0 || s.school_id === schoolId) && (grade === 'all' || String(s.grade) === grade)),
    [students, schoolId, grade]
  );
  useEffect(() => { setSelectedStudentIds(filteredStudents.map((s) => s.id)); }, [filteredStudents]);

  const grades = useMemo(
    () =>
      Array.from(new Set(students.filter((s) => s.active !== false && (schoolId === 0 || s.school_id === schoolId)).map((s) => String(s.grade || '').trim()).filter(Boolean)))
        .sort((a, b) => a.localeCompare(b, 'fa')),
    [students, schoolId]
  );

  const targets = useMemo(() => {
    const rows: { student: Student; phone: string; who: 'mother' | 'father' }[] = [];
    filteredStudents
      .filter((student) => selectedStudentIds.includes(student.id))
      .forEach((student) => {
        const phones =
          recipient === 'both'
            ? [{ phone: student.mother_phone, who: 'mother' as const }, { phone: student.father_phone || student.phone, who: 'father' as const }]
            : recipient === 'mother'
              ? [{ phone: student.mother_phone, who: 'mother' as const }]
              : [{ phone: student.father_phone || student.phone, who: 'father' as const }];
        phones.forEach((x) => {
          const phone = normalizeSmsPhone(x.phone);
          if (isValidMobilePhone(phone)) rows.push({ student, phone, who: x.who });
        });
      });
    // یک والد با چند فرزند در این فیلتر فقط یک پیام دریافت می‌کند.
    return rows.filter((x, i, all) => all.findIndex((y) => y.phone === x.phone) === i);
  }, [filteredStudents, selectedStudentIds, recipient]);

  const sortedLogs = useMemo(() => {
    return [...announcementSmsLogs]
      .filter((log) => (historySchoolId === 0 ? true : Number(log.school_id) === Number(historySchoolId)))
      .sort((a, b) => {
        const ta = Date.parse(a.sent_at || '') || 0;
        const tb = Date.parse(b.sent_at || '') || 0;
        return tb - ta;
      });
  }, [announcementSmsLogs, historySchoolId]);

  const logTarget = (target: { student: Student; phone: string; who: 'mother' | 'father' }, status: 'accepted' | 'failed', error?: string) => {
    const school = schools.find((sc) => sc.id === target.student.school_id);
    recordSmsLog({
      kind: 'announcement',
      student_id: target.student.id,
      student_name: target.student.name,
      school_id: target.student.school_id,
      school_name: school?.name || target.student.school_name || '',
      grade: target.student.grade,
      recipient: target.who,
      phone: target.phone,
      message: message.trim(),
      status,
      ...(error ? { error } : {}),
    });
  };

  // Everyone gets the same text, so all selected numbers go into ONE group message in the phone's messaging app.
  const sendCampaign = () => {
    if (!message.trim() || !targets.length) return;
    if (provider === 'panel') {
      setNotice('اتصال پنل پیامکی هنوز پیکربندی نشده است؛ فعلاً ارسال با برنامه پیامک گوشی در دسترس است.');
      return;
    }
    setNotice('');
    setConfirmed(false);
    setQueue(groupSmsByMessage(targets.map((t) => ({ phone: t.phone, message: message.trim(), item: t }))));
  };

  return <div className="min-h-screen bg-[#f8f5f9] pb-12" dir="rtl">
    <Header title="اطلاع‌رسانی و پیامک والدین" />
    <main className="max-w-4xl mx-auto px-4 py-5 space-y-4">
      <div className="flex gap-2 bg-white p-1.5 rounded-2xl border border-[#e5dde8]">
        <button onClick={() => setTab('compose')} className={`flex-1 rounded-xl py-2.5 text-sm font-bold ${tab === 'compose' ? 'text-white' : 'text-gray-600'}`} style={tab === 'compose' ? { background: accentColor } : {}}>ارسال پیام جدید</button>
        <button onClick={() => setTab('history')} className={`flex-1 rounded-xl py-2.5 text-sm font-bold ${tab === 'history' ? 'text-white' : 'text-gray-600'}`} style={tab === 'history' ? { background: accentColor } : {}}>گزارش ارسال‌ها ({sortedLogs.length})</button>
      </div>
      {tab === 'compose' ? <>
        <section className="bg-white rounded-3xl border border-[#e5dde8] p-5 space-y-4">
          <div className="flex items-center gap-2 font-black text-[#341648]"><Megaphone style={{ color: accentColor }} /> پیام عمومی؛ مستقل از پیامک شهریه</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="text-xs font-bold space-y-1.5">مرکز آموزشی
              {senior ? <SchoolSelect schools={schools} value={schoolId} onChange={(v) => { setSchoolId(Number(v)); setGrade('all'); }} includeAll allValue={0} allLabel="همه مدارس" className="w-full p-3 rounded-xl border border-[#e5dde8] bg-white" /> : <div className="p-3 rounded-xl bg-gray-50 border">{currentUser?.school_name || 'مدرسه شما'}</div>}
            </label>
            <label className="text-xs font-bold space-y-1.5">پایه تحصیلی
              <select value={grade} onChange={(e) => setGrade(e.target.value)} className="w-full p-3 rounded-xl border border-[#e5dde8] bg-white"><option value="all">همه پایه‌ها</option>{grades.map((g) => <option key={g} value={g}>{g}</option>)}</select>
            </label>
            <label className="text-xs font-bold space-y-1.5">گیرنده پیام
              <select value={recipient} onChange={(e) => setRecipient(e.target.value as any)} className="w-full p-3 rounded-xl border border-[#e5dde8] bg-white"><option value="mother">فقط مادران</option><option value="father">فقط پدران</option><option value="both">مادر و پدر</option></select>
            </label>
            <label className="text-xs font-bold space-y-1.5">روش ارسال
              <select value={provider} onChange={(e) => setProvider(e.target.value as any)} className="w-full p-3 rounded-xl border border-[#e5dde8] bg-white"><option value="sim">برنامه پیامک همین گوشی</option><option value="panel">پنل پیامکی (نیازمند اتصال پنل)</option></select>
            </label>
          </div>
          <section className="rounded-2xl border border-[#e5dde8] p-3 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-bold text-sm">انتخاب دانش‌آموزان</div>
              <div className="flex gap-2">
                <button type="button" onClick={() => setSelectedStudentIds(filteredStudents.map((s) => s.id))} className="text-xs font-bold text-purple-700 px-3 py-2 rounded-lg bg-purple-50">انتخاب همه</button>
                <button type="button" onClick={() => setSelectedStudentIds([])} className="text-xs font-bold text-rose-700 px-3 py-2 rounded-lg bg-rose-50">لغو انتخاب همه</button>
              </div>
            </div>
            <div className="text-xs text-gray-500">{selectedStudentIds.length.toLocaleString('fa-IR')} از {filteredStudents.length.toLocaleString('fa-IR')} دانش‌آموز انتخاب شده‌اند. با برداشتن تیک هر دانش‌آموز، پیام برای والدین او ارسال نمی‌شود.</div>
            <div className="max-h-64 overflow-y-auto divide-y divide-gray-100 rounded-xl border border-gray-100">
              {filteredStudents.map((student) => <label key={student.id} className="flex items-center gap-3 p-3 text-sm cursor-pointer hover:bg-gray-50">
                <input type="checkbox" checked={selectedStudentIds.includes(student.id)} onChange={(e) => setSelectedStudentIds((prev) => e.target.checked ? [...prev, student.id] : prev.filter((id) => id !== student.id))} className="w-4 h-4 accent-purple-700" />
                <span className="flex-1 min-w-0"><span className="font-bold">{student.name}</span><span className="block text-xs text-gray-500">{student.grade || 'بدون پایه'} · {student.mother_phone || student.father_phone || student.phone ? 'دارای شماره تماس' : 'بدون شماره تماس ثبت‌شده'}</span></span>
              </label>)}
              {filteredStudents.length === 0 && <p className="text-center text-xs text-gray-400 p-4">دانش‌آموزی در این فیلتر وجود ندارد.</p>}
            </div>
          </section>
          <div className="rounded-2xl bg-purple-50 border border-purple-100 p-3 flex items-center gap-2 text-xs text-purple-900"><Users className="w-4 h-4 shrink-0" /> {selectedStudentIds.length.toLocaleString('fa-IR')} دانش‌آموز انتخاب شده · {targets.length.toLocaleString('fa-IR')} شماره معتبر برای ارسال. پیام برای هر شماره جداگانه فرستاده می‌شود.</div>
          <label className="block text-xs font-bold space-y-2">متن پیام
            <textarea rows={5} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="مثلاً: اولیای گرامی، فرارسیدن عید ... را تبریک عرض می‌کنیم." className="w-full p-4 rounded-2xl border border-[#e5dde8] bg-[#fdfcfd] text-sm leading-7 resize-y" />
          </label>
          <div className="rounded-2xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900 leading-6"><AlertTriangle className="w-4 h-4 inline ml-1" /> ارسال گروهی پس از تأیید نهایی آغاز می‌شود. بسته به اپراتور، پوشش شبکه و محدودیت گوشی ممکن است پیامکی ناموفق بماند. وضعیت پذیرفته‌شده به معنی تحویل قطعی نیست.</div>
          {!confirmed ? <button disabled={!message.trim() || !targets.length} onClick={() => setConfirmed(true)} className="w-full rounded-xl py-3 text-white font-black disabled:opacity-40" style={{ background: accentColor }}>بازبینی و تأیید ارسال ({targets.length.toLocaleString('fa-IR')} پیامک)</button> : <div className="rounded-2xl border-2 border-amber-300 p-4 space-y-3"><div className="font-black text-sm">تأیید نهایی ارسال</div><p className="text-xs text-gray-600">برای {targets.length.toLocaleString('fa-IR')} شماره، به‌صورت یک گروه در {provider === 'sim' ? 'برنامه پیامک گوشی' : 'پنل پیامکی'} باز شود؟</p><div className="bg-gray-50 rounded-xl p-3 text-sm whitespace-pre-wrap">{message}</div><div className="flex gap-2"><button onClick={() => setConfirmed(false)} className="flex-1 rounded-xl py-3 border font-bold">بازگشت</button><button onClick={sendCampaign} className="flex-1 rounded-xl py-3 text-white font-bold flex items-center justify-center gap-2" style={{ background: accentColor }}><Send className="w-4 h-4" /> تأیید و باز کردن در برنامه پیامک</button></div></div>}
          {notice && <p className="text-xs leading-6 rounded-xl p-3 bg-blue-50 text-blue-900">{notice}</p>}
        </section>
        <section className="bg-white rounded-2xl border border-[#e5dde8] p-4 space-y-2"><div className="font-bold text-sm flex items-center gap-2"><Smartphone className="w-4 h-4" /> ارسال با برنامه پیامک گوشی</div><p className="text-xs text-gray-600 leading-6">شماره‌های انتخاب‌شده با متن پیام در برنامه پیامک خود گوشی به‌صورت یک گروه باز می‌شوند و شما دکمه‌ی ارسال همان برنامه را می‌زنید؛ سیم‌کارت را هم همان‌جا انتخاب می‌کنید. برنامه به‌تنهایی پیامک نمی‌فرستد و مجوز پیامک نمی‌خواهد.</p><div className="font-bold text-sm flex items-center gap-2"><Globe className="w-4 h-4" /> پنل پیامکی</div><p className="text-xs text-gray-600 leading-6">گزینه پنل در ساختار صفحه پیش‌بینی شده، اما برای ارسال واقعی باید API امن پنل و اطلاعات سرویس‌دهنده در بک‌اند مدرسه تنظیم شود؛ کلید API نباید داخل APK یا مرورگر ذخیره شود.</p></section>
      </> : <section className="bg-white rounded-3xl border border-[#e5dde8] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-gray-100">
          <div className="font-bold flex items-center gap-2"><History className="w-4 h-4" /> سوابق ارسال‌ها ({sortedLogs.length})</div>
          <div className="flex items-center gap-2">
            {senior && (
              <SchoolSelect
                schools={schools}
                value={historySchoolId}
                onChange={(v) => setHistorySchoolId(Number(v))}
                includeAll
                allValue={0}
                allLabel="همه مدارس"
                className="py-1.5 px-3 rounded-xl border border-[#e5dde8] text-xs font-bold bg-white"
              />
            )}
            {senior && announcementSmsLogs.length > 0 && (
              <button
                type="button"
                onClick={clearAnnouncementSmsLogs}
                className="px-3 py-1.5 rounded-xl text-rose-700 bg-rose-50 hover:bg-rose-100 text-xs font-bold flex items-center gap-1"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>پاک‌سازی</span>
              </button>
            )}
          </div>
        </div>
        {sortedLogs.length === 0 ? <p className="text-center text-gray-400 py-8 text-sm">هنوز سابقه‌ای ثبت نشده است.</p> : sortedLogs.map((log) => <div key={log.id} className="border border-gray-100 rounded-xl p-3 space-y-1">
          <div className="flex justify-between gap-2">
            <b className="text-sm">{log.student_name}{log.grade ? ` · ${log.grade}` : ''}</b>
            <span className={`text-xs font-bold ${log.status === 'accepted' ? 'text-emerald-700' : 'text-rose-700'}`}>{log.status === 'accepted' ? <><CheckCircle2 className="inline w-3 h-3" /> در برنامه پیامک باز شد</> : <><XCircle className="inline w-3 h-3" /> ناموفق</>}</span>
          </div>
          <div className="text-xs text-gray-500 flex flex-wrap gap-x-2 gap-y-0.5">
            <span>{log.school_name || 'مدرسه'}</span>
            <span>·</span>
            <span className="font-mono">{log.phone}</span>
            <span>·</span>
            <span>{log.recipient === 'mother' ? 'مادر' : 'پدر'}</span>
            {log.sent_by && <><span>·</span><span className="font-bold text-purple-800">فرستنده: {log.sent_by}</span></>}
            <span>·</span>
            <span>{formatSmsSentAt(log.sent_at)}</span>
          </div>
          {log.error && <div className="text-xs text-rose-700">{log.error}</div>}
          <p className="text-xs text-gray-700 whitespace-pre-wrap">{log.campaign}</p>
        </div>)}
      </section>}
    </main>
    {queue && <SmsComposeQueueModal
      title="ارسال گروهی پیام"
      groups={queue}
      nameOf={(t) => t.student.name}
      onOpened={(group) => group.items.forEach((t) => logTarget(t, 'accepted'))}
      onFailed={(group, error) => group.items.forEach((t) => logTarget(t, 'failed', error))}
      onClose={() => { setQueue(null); setNotice('پیام در برنامه پیامک آماده شد؛ ارسال نهایی را همان‌جا انجام دهید. سابقه در گزارش ثبت شد.'); }}
    />}
  </div>;
};


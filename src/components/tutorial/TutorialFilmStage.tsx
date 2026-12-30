import React from 'react';
import {
  ArrowRight,
  BarChart3,
  Check,
  CheckCircle2,
  ChevronLeft,
  CloudUpload,
  CreditCard,
  FileSpreadsheet,
  Fingerprint,
  HandCoins,
  Landmark,
  Layers,
  Lock,
  MessageSquare,
  Mic,
  MousePointer2,
  Receipt,
  ScanLine,
  Search,
  Smartphone,
  Upload,
  User,
  UserPlus,
  Wifi,
} from 'lucide-react';
import appLogo from '../../assets/images/quran_school_finance_logo_1792312844966.jpg';
import {
  TUTORIAL_CHAPTERS,
  clamp01,
  easeInOutCubic,
  easeOutCubic,
  getActiveCueText,
  progressBetween,
  sliceTypedText,
  type TutorialChapter,
} from './tutorialData';

interface TutorialFilmStageProps {
  chapterIndex: number;
  chapter: TutorialChapter;
  localSec: number;
  isFullscreen?: boolean;
}

const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const toFa = (n: number | string) =>
  String(n).replace(/\d/g, (d) => PERSIAN_DIGITS[Number(d)]);
const fmtRialFa = (n: number) => Math.round(n).toLocaleString('fa-IR');

/** 8-point Shamseh geometric star matching the real LoginScreen aesthetic */
const ShamsehEmblem: React.FC<{ rotationDeg: number; className?: string; stroke?: string }> = ({
  rotationDeg,
  className,
  stroke = 'currentColor',
}) => (
  <svg
    viewBox="0 0 120 120"
    className={className}
    style={{ transform: `rotate(${rotationDeg}deg)` }}
    aria-hidden="true"
  >
    <g fill="none" stroke={stroke} strokeWidth="1.5">
      <rect x="24" y="24" width="72" height="72" rx="3" />
      <rect x="24" y="24" width="72" height="72" rx="3" transform="rotate(45 60 60)" />
      <circle cx="60" cy="60" r="22" strokeDasharray="3 3" />
      <circle cx="60" cy="60" r="7" />
    </g>
  </svg>
);

/** Animated pointer inside the APK phone screen (percentage coords) */
const PhoneTap: React.FC<{ x: number; y: number; active: boolean; visible?: boolean }> = ({
  x,
  y,
  active,
  visible = true,
}) => {
  if (!visible) return null;
  return (
    <div
      className="pointer-events-none absolute z-30"
      style={{
        left: `${x}%`,
        top: `${y}%`,
        transform: `translate(-4px, -4px) scale(${active ? 0.85 : 1})`,
      }}
    >
      {active && (
        <span className="absolute -inset-2 rounded-full border-2 border-amber-400 bg-amber-300/25" />
      )}
      <MousePointer2
        className="w-4 h-4 text-white fill-[#231531] drop-shadow-[0_2px_4px_rgba(0,0,0,0.45)]"
        strokeWidth={2}
      />
    </div>
  );
};

/** Compact reusable APK input field */
const ApkField: React.FC<{
  label: string;
  value: string;
  placeholder?: string;
  mono?: boolean;
  active?: boolean;
}> = ({ label, value, placeholder, mono, active }) => (
  <div>
    <div className="text-[8px] font-bold text-slate-500 mb-0.5">{label}</div>
    <div
      className={`h-6 px-2 rounded-lg border flex items-center text-[8.5px] font-bold ${
        active
          ? 'border-[#62205f] bg-[#fcf7fc] text-[#341648]'
          : 'border-[#e0d8e4] bg-white text-slate-800'
      }`}
      dir={mono ? 'ltr' : 'rtl'}
    >
      <span className={`truncate ${mono ? 'font-mono' : ''} ${!value ? 'text-slate-300 font-normal' : ''}`}>
        {value || placeholder || '—'}
      </span>
      {active && <span className="inline-block w-0.5 h-3 bg-[#62205f] mr-0.5 shrink-0" />}
    </div>
  </div>
);

/** Real Android APK header inside the phone frame */
const ApkHeader: React.FC<{ title: string; color?: string; subtitle?: string }> = ({
  title,
  color = '#62205f',
  subtitle,
}) => (
  <div
    className="px-2.5 py-2 text-white flex items-center justify-between shrink-0"
    style={{ backgroundColor: color }}
  >
    <div className="flex items-center gap-1.5 min-w-0">
      <ArrowRight className="w-3 h-3 opacity-85 shrink-0" />
      <div className="min-w-0">
        <div className="text-[9.5px] font-black truncate leading-tight">{title}</div>
        {subtitle && <div className="text-[7px] opacity-80 truncate">{subtitle}</div>}
      </div>
    </div>
    <img
      src={appLogo}
      alt=""
      className="w-5 h-5 rounded-md object-cover border border-white/30 shrink-0"
    />
  </div>
);

/** Real Android APK outer bezel + status bar + bottom home pill */
const ApkPhoneFrame: React.FC<{
  children: React.ReactNode;
  accentHex?: string;
}> = ({ children, accentHex = '#62205f' }) => (
  <div
    className="relative mx-auto w-[218px] sm:w-[236px] lg:w-[248px] h-[360px] sm:h-[382px] lg:h-[404px] rounded-[28px] bg-[#16101f] p-[6px] shadow-[0_20px_50px_rgba(0,0,0,0.55)] border border-white/20 shrink-0 flex flex-col"
    style={{ boxShadow: `0 20px 45px rgba(0,0,0,0.5), 0 0 0 1px ${accentHex}44` }}
  >
    {/* Inner Android screen */}
    <div className="relative flex-1 w-full rounded-[22px] overflow-hidden bg-[#f8f5f9] text-slate-800 flex flex-col">
      {/* Android status bar */}
      <div className="h-5 px-3 bg-[#1f1330] text-white/90 flex items-center justify-between text-[7.5px] font-bold shrink-0 select-none" dir="ltr">
        <span>09:45</span>
        <span className="w-10 h-2.5 rounded-full bg-black/75" />
        <span className="flex items-center gap-1">
          <Wifi className="w-2.5 h-2.5" />
          <span>86%</span>
        </span>
      </div>

      {/* Screen body */}
      <div className="relative flex-1 overflow-hidden flex flex-col bg-[#f8f5f9]" dir="rtl">
        {children}
      </div>

      {/* Android gesture indicator */}
      <div className="h-3 bg-[#f8f5f9] flex items-center justify-center shrink-0">
        <span className="w-14 h-1 rounded-full bg-slate-300" />
      </div>
    </div>
  </div>
);

/* -------------------------------------------------------------------------- */
/* Individual APK-faithful mobile screens (ALWAYS opacity: 1 at frame 0!)     */
/* -------------------------------------------------------------------------- */

const PhoneIntroScreen: React.FC<{ t: number }> = ({ t }) => {
  const items = [
    'ورود امن و داشبورد',
    'دانش‌آموزان و اکسل',
    'بدهی تکی و گروهی',
    'هزینه و اسکن رسید',
    'پرداخت و چک صیادی',
    'حسابگو صوتی هوشمند',
    'اقدام بانکی و تطبیق',
    'پیامک، گزارش و ابر',
  ];
  const activeIdx = Math.floor((t / 13.5) * items.length) % items.length;
  return (
    <div className="flex-1 flex flex-col bg-[#f8f5f9] p-3 relative overflow-hidden">
      <div className="absolute -top-6 -left-6 w-28 h-28 text-[#d4a64a]/35 pointer-events-none">
        <ShamsehEmblem rotationDeg={t * 10} className="w-full h-full" />
      </div>
      <div className="flex items-center gap-2 mb-2.5 relative z-10">
        <img
          src={appLogo}
          alt=""
          className="w-9 h-9 rounded-xl object-cover border border-[#e2d4e8] shadow-xs"
        />
        <div>
          <div className="text-[10px] font-black text-[#341648]">مدرسة القرآن الکریم شهرضا</div>
          <div className="text-[7.5px] text-slate-500 font-medium">سامانه مالی · نسخه موبایل APK</div>
        </div>
      </div>

      <div className="text-[8px] font-bold text-[#62205f] mb-1.5 relative z-10">
        مسیر کامل آموزش مدیران
      </div>

      <div className="space-y-1 flex-1 relative z-10">
        {items.map((label, i) => {
          const isCurrent = i === activeIdx;
          const isDone = i < activeIdx;
          return (
            <div
              key={label}
              className={`px-2 py-1 rounded-lg border flex items-center justify-between text-[8px] font-bold ${
                isCurrent
                  ? 'bg-[#62205f] text-white border-[#62205f]'
                  : isDone
                  ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
                  : 'bg-white text-slate-600 border-[#e5dde8]'
              }`}
            >
              <span className="truncate">{toFa(i + 1)}. {label}</span>
              {isDone ? (
                <Check className="w-2.5 h-2.5 text-emerald-600 shrink-0" />
              ) : isCurrent ? (
                <ChevronLeft className="w-2.5 h-2.5 shrink-0" />
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
};

const PhoneLoginScreen: React.FC<{ t: number }> = ({ t }) => {
  const userText = sliceTypedText('modir_noor', progressBetween(t, 1.5, 4.2));
  const passText = sliceTypedText('••••••••', progressBetween(t, 4.4, 6.4));
  const loggedIn = t >= 9.6;
  const tapClick = t >= 7.8 && t <= 8.5;

  return (
    <div className="flex-1 flex flex-col items-center justify-center p-3 bg-[#f8f5f9] relative overflow-hidden">
      {/* Subtle gold spinning Shamseh like real LoginScreen */}
      <div className="absolute top-3 left-1/2 -translate-x-1/2 w-36 h-36 text-[#c99732]/45 pointer-events-none">
        <ShamsehEmblem rotationDeg={t * 14} className="w-full h-full" />
      </div>

      <div className="relative z-10 w-full flex flex-col items-center">
        <img
          src={appLogo}
          alt=""
          className="w-12 h-12 rounded-2xl object-cover shadow-md border-2 border-[#d4a64a]/60 mb-2"
        />
        <div className="font-neyrizi text-[13px] text-[#341648] font-normal tracking-wide mb-3">
          مدرسة القرآن الکریم شهرضا
        </div>

        <div className="w-full bg-white rounded-2xl border border-[#e5dde8] p-2.5 space-y-2 shadow-xs">
          <div className="space-y-0.5">
            <div className="text-[7.5px] font-bold text-slate-500">نام کاربری</div>
            <div className="h-6 px-2 rounded-lg border border-[#dfd5e5] bg-[#faf7fc] flex items-center gap-1.5 text-[8.5px]" dir="ltr">
              <User className="w-2.5 h-2.5 text-[#62205f]" />
              <span className="font-mono font-bold text-slate-800">{userText || 'username'}</span>
            </div>
          </div>

          <div className="space-y-0.5">
            <div className="text-[7.5px] font-bold text-slate-500">رمز عبور</div>
            <div className="h-6 px-2 rounded-lg border border-[#dfd5e5] bg-[#faf7fc] flex items-center gap-1.5 text-[8.5px]" dir="ltr">
              <Lock className="w-2.5 h-2.5 text-[#62205f]" />
              <span className="font-mono font-bold text-slate-800">{passText || 'password'}</span>
            </div>
          </div>

          <div
            className={`h-7 rounded-xl text-white text-[9px] font-black flex items-center justify-center gap-1 shadow-xs ${
              loggedIn ? 'bg-emerald-600' : 'bg-[#62205f]'
            }`}
            style={{ transform: tapClick ? 'scale(0.95)' : 'scale(1)' }}
          >
            {loggedIn ? (
              <>
                <CheckCircle2 className="w-3 h-3" />
                <span>ورود موفق · در حال باز کردن داشبورد</span>
              </>
            ) : (
              <span>ورود به سامانه</span>
            )}
          </div>

          <div className="h-6 rounded-lg border border-[#e5dde8] bg-slate-50 flex items-center justify-center gap-1 text-[8px] font-bold text-[#62205f]">
            <Fingerprint className="w-3 h-3" />
            <span>ورود با اثر انگشت</span>
          </div>
        </div>
      </div>

      <PhoneTap x={50} y={71} active={tapClick} visible={t >= 6.8 && t <= 9.2} />
    </div>
  );
};

const PhoneDashboardScreen: React.FC<{ t: number }> = ({ t }) => {
  const focusTiles = t >= 5.2 && t < 10.6;
  const focusTabs = t >= 10.6;
  const activeQuick = Math.floor(progressBetween(t, 5.2, 10.4) * 3.99);
  const activeTab = Math.floor(progressBetween(t, 10.6, 16.5) * 3.99);

  const quickActions = [
    { label: 'دریافت شهریه', icon: CreditCard, bg: '#eef2ff', color: '#3730a3' },
    { label: 'ثبت هزینه', icon: Receipt, bg: '#fff1f2', color: '#be123c' },
    { label: 'کمک مجموعه', icon: HandCoins, bg: '#fefce8', color: '#a16207' },
    { label: 'اقدام بانکی', icon: Landmark, bg: '#ecfdf5', color: '#047857' },
  ];

  const tabs = ['امور مالی', 'بانک و تن‌خواه', 'افراد و پیامک', 'مدیریت'];

  return (
    <div className="flex-1 flex flex-col bg-[#f8f5f9] overflow-hidden">
      {/* Real Plum Dashboard Top Bar */}
      <div className="px-2.5 pt-2 pb-3 bg-gradient-to-b from-[#4f1d56] to-[#62205f] text-white space-y-2">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5 min-w-0">
            <img src={appLogo} alt="" className="w-6 h-6 rounded-lg object-cover border border-white/25" />
            <div className="min-w-0">
              <div className="text-[8.5px] font-black truncate">دبستان دخترانه نور</div>
              <div className="text-[6.8px] opacity-75">مدرسة القرآن الکریم شهرضا</div>
            </div>
          </div>
          <span className="text-[7px] px-1.5 py-0.5 rounded bg-white/15 font-bold">آنلاین</span>
        </div>

        {/* Hero KPI Card */}
        <div className="bg-white/12 border border-white/15 rounded-xl p-2 space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[7px] text-amber-200 font-bold">تراز کل مجموعه مدارس</span>
            <span className="text-[10px] font-black tabular-nums">{fmtRialFa(482_500_000)}</span>
          </div>
          <div className="grid grid-cols-2 gap-1 text-[6.8px] pt-1 border-t border-white/10">
            <div className="flex justify-between"><span className="opacity-75">وصولی:</span><strong className="tabular-nums">۶۴۰ م</strong></div>
            <div className="flex justify-between"><span className="opacity-75">مطالبات:</span><strong className="tabular-nums text-amber-200">۲۱۵ م</strong></div>
            <div className="flex justify-between"><span className="opacity-75">هزینه‌ها:</span><strong className="tabular-nums text-rose-200">۱۵۷ م</strong></div>
            <div className="flex justify-between"><span className="opacity-75">کمک:</span><strong className="tabular-nums">۱۲ م</strong></div>
          </div>
        </div>
      </div>

      {/* Body */}
      <div className="flex-1 p-2 space-y-2 overflow-hidden">
        {/* 4 Quick Actions Grid */}
        <div className="grid grid-cols-2 gap-1.5">
          {quickActions.map((qa, i) => {
            const Icon = qa.icon;
            const hi = focusTiles && i === activeQuick;
            return (
              <div
                key={qa.label}
                className="rounded-xl p-2 border flex items-center gap-1.5"
                style={{
                  backgroundColor: hi ? qa.color : '#ffffff',
                  borderColor: hi ? qa.color : '#e5dde8',
                  color: hi ? '#ffffff' : '#341648',
                }}
              >
                <span
                  className="w-6 h-6 rounded-lg flex items-center justify-center shrink-0"
                  style={{ backgroundColor: hi ? 'rgba(255,255,255,0.2)' : qa.bg, color: hi ? '#fff' : qa.color }}
                >
                  <Icon className="w-3 h-3" />
                </span>
                <span className="text-[7.5px] font-black leading-tight">{qa.label}</span>
              </div>
            );
          })}
        </div>

        {/* Voice Entry Strip (Exact APK label) */}
        <div className="rounded-xl bg-white border border-[#e5dde8] p-2 flex items-center justify-between gap-1.5">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="w-6 h-6 rounded-lg bg-[#f3e8ff] text-[#7e22ce] flex items-center justify-center shrink-0">
              <Mic className="w-3 h-3" />
            </span>
            <div className="min-w-0">
              <div className="text-[7.5px] font-black text-[#341648] truncate">ثبت صوتی هوشمند شهریه و هزینه</div>
              <div className="text-[6.5px] text-slate-400">با یک جمله فارسی ثبت کنید</div>
            </div>
          </div>
          <ChevronLeft className="w-3 h-3 text-slate-400 shrink-0" />
        </div>

        {/* 4 Hub Tabs */}
        <div className="pt-0.5">
          <div className="text-[7px] font-bold text-slate-500 mb-1">بخش‌های اصلی مدیریت</div>
          <div className="grid grid-cols-2 gap-1">
            {tabs.map((tab, i) => {
              const hi = focusTabs && i === activeTab;
              return (
                <div
                  key={tab}
                  className={`py-1.5 px-2 rounded-lg border text-[7.5px] font-black text-center ${
                    hi
                      ? 'bg-[#62205f] text-white border-[#62205f]'
                      : 'bg-white text-slate-700 border-[#e5dde8]'
                  }`}
                >
                  {tab}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};

const PhoneStudentsManualScreen: React.FC<{ t: number }> = ({ t }) => {
  const showModal = t >= 4.2 && t < 13.6;
  const saved = t >= 13.6;
  const tapAdd = t >= 3.6 && t <= 4.3;
  const tapSave = t >= 12.8 && t <= 13.5;

  return (
    <div className="flex-1 flex flex-col bg-[#f8f5f9] relative overflow-hidden">
      <ApkHeader title="مدیریت دانش‌آموزان" subtitle="افراد و پیامک · دبستان دخترانه نور" />

      <div className="p-2 space-y-1.5 flex-1">
        {/* Top Action Buttons */}
        <div className="grid grid-cols-2 gap-1">
          <div
            className="h-7 rounded-lg bg-[#62205f] text-white text-[7.5px] font-black flex items-center justify-center gap-1"
            style={{ transform: tapAdd ? 'scale(0.93)' : 'scale(1)' }}
          >
            <UserPlus className="w-3 h-3" />
            <span>افزودن دانش‌آموز</span>
          </div>
          <div className="h-7 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-[7px] font-black flex items-center justify-center gap-1">
            <Upload className="w-2.5 h-2.5" />
            <span>اکسل و سیدا</span>
          </div>
        </div>

        {/* Search box */}
        <div className="h-6 rounded-lg bg-white border border-[#e5dde8] px-2 flex items-center gap-1 text-[7.5px] text-slate-400">
          <Search className="w-2.5 h-2.5" />
          <span>جستجوی نام یا کد ملی...</span>
        </div>

        {/* Existing Student Card */}
        <div className="bg-white rounded-xl border border-[#e5dde8] p-2 space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-[8.5px] font-black text-[#341648]">فاطمه حسینی</span>
            <span className="text-[7px] font-bold text-[#62205f]">پایه دوم</span>
          </div>
          <div className="text-[7px] font-mono text-slate-500">کد ملی: 1190345612</div>
          <div className="flex flex-wrap gap-1 text-[6.5px] font-mono">
            <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">پدر: 09131112233</span>
            <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">ثابت: 03153221100</span>
          </div>
        </div>

        {/* Newly Added Student Card */}
        <div
          className={`rounded-xl border p-2 space-y-1 ${
            saved ? 'bg-emerald-50 border-emerald-300' : 'bg-white border-dashed border-slate-200 opacity-55'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[8.5px] font-black text-emerald-950 flex items-center gap-1">
              {saved && <CheckCircle2 className="w-2.5 h-2.5 text-emerald-600" />}
              <span>{saved ? 'زهرا محمدی' : 'پرونده جدید'}</span>
            </span>
            <span className="text-[7px] font-bold text-emerald-700">{saved ? 'پایه اول · ثبت شد' : '—'}</span>
          </div>
          {saved && (
            <>
              <div className="text-[7px] font-mono text-emerald-800">کد ملی: 1190482715</div>
              <div className="flex flex-wrap gap-1 text-[6.5px] font-mono">
                <span className="px-1.5 py-0.5 rounded bg-white text-emerald-800 border border-emerald-200">پدر: 09131234567</span>
                <span className="px-1.5 py-0.5 rounded bg-white text-emerald-800 border border-emerald-200">مادر: 09139876543</span>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Add Student Modal Sheet */}
      {showModal && (
        <div className="absolute inset-0 bg-slate-950/45 flex items-end p-1.5">
          <div className="w-full bg-white rounded-2xl p-2.5 shadow-2xl border border-[#e5dde8] space-y-1.5">
            <div className="text-[9px] font-black text-[#341648]">افزودن دانش‌آموز جدید</div>
            <ApkField label="نام و نام خانوادگی" value={sliceTypedText('زهرا محمدی', progressBetween(t, 4.8, 6.4))} active={t >= 4.8 && t < 6.5} />
            <div className="grid grid-cols-2 gap-1.5">
              <ApkField label="کد ملی (۱۰ رقمی)" value={sliceTypedText('1190482715', progressBetween(t, 6.5, 8.2))} mono active={t >= 6.5 && t < 8.3} />
              <ApkField label="پایه تحصیلی" value={sliceTypedText('پایه اول', progressBetween(t, 8.3, 9.2))} active={t >= 8.3 && t < 9.3} />
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <ApkField label="موبایل پدر" value={sliceTypedText('09131234567', progressBetween(t, 9.3, 10.9))} mono active={t >= 9.3 && t < 11.0} />
              <ApkField label="موبایل مادر" value={sliceTypedText('09139876543', progressBetween(t, 11.0, 12.4))} mono active={t >= 11.0 && t < 12.5} />
            </div>
            <div className="h-7 rounded-lg bg-[#62205f] text-white text-[8.5px] font-black flex items-center justify-center gap-1" style={{ transform: tapSave ? 'scale(0.95)' : 'scale(1)' }}>
              <Check className="w-3 h-3" />
              <span>ذخیره پرونده دانش‌آموز</span>
            </div>
          </div>
        </div>
      )}

      <PhoneTap x={74} y={22} active={tapAdd} visible={t >= 2.2 && t <= 4.3} />
      <PhoneTap x={50} y={89} active={tapSave} visible={t >= 12.4 && t <= 13.5} />
    </div>
  );
};

const PhoneStudentsExcelScreen: React.FC<{ t: number }> = ({ t }) => {
  const dropped = t >= 4.2;
  const scanP = progressBetween(t, 6.0, 12.0);
  const doneCount = Math.round(easeOutCubic(progressBetween(t, 11.5, 16.5)) * 24);
  const rows = [
    { name: 'مریم کریمی', raw: '9134561122', fixed: '09134561122', grade: 'اول' },
    { name: 'سارا رضایی', raw: '09137894455', fixed: '09137894455', grade: 'دوم' },
    { name: 'ریحانه قاسمی', raw: '9132223344', fixed: '09132223344', grade: 'اول' },
    { name: 'نرگس عباسی', raw: '9136667788', fixed: '09136667788', grade: 'سوم' },
  ];

  return (
    <div className="flex-1 flex flex-col bg-[#f8f5f9] overflow-hidden">
      <ApkHeader title="ورود / آپدیت با اکسل و سیدا" color="#059669" subtitle="پشتیبانی از .xlsx · .xls · .csv" />

      <div className="p-2 space-y-2 flex-1 flex flex-col">
        <div
          className={`rounded-xl border-2 border-dashed p-2 flex items-center gap-2 ${
            dropped ? 'bg-emerald-50 border-emerald-400' : 'bg-white border-slate-300'
          }`}
        >
          <span className="w-8 h-8 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
            <FileSpreadsheet className="w-4 h-4" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-[8px] font-black text-emerald-950 truncate">
              {dropped ? 'students_1405.xlsx آماده است' : 'انتخاب فایل اکسل یا سیدا'}
            </div>
            <div className="text-[6.8px] text-slate-500">نگاشت خودکار ستون‌ها</div>
          </div>
          {dropped && (
            <span className="text-[8px] font-black text-emerald-700 tabular-nums shrink-0">
              {toFa(doneCount)}/{toFa(24)}
            </span>
          )}
        </div>

        {/* Mapping Table */}
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden relative flex-1">
          <div className="grid grid-cols-12 bg-slate-100 px-2 py-1 text-[6.8px] font-black text-slate-600 border-b border-slate-200">
            <span className="col-span-5">نام</span>
            <span className="col-span-2">پایه</span>
            <span className="col-span-5 text-left" dir="ltr">شماره موبایل</span>
          </div>
          <div className="divide-y divide-slate-100">
            {rows.map((r, i) => {
              const ready = scanP >= (i + 0.5) / rows.length;
              return (
                <div
                  key={r.name}
                  className={`grid grid-cols-12 items-center px-2 py-2 text-[7.5px] ${
                    ready ? 'bg-emerald-50/70' : ''
                  }`}
                >
                  <span className="col-span-5 font-bold text-slate-800 truncate">{r.name}</span>
                  <span className="col-span-2 text-slate-500">{r.grade}</span>
                  <span className="col-span-5 font-mono text-left flex items-center justify-end gap-0.5" dir="ltr">
                    <span className={ready ? 'text-emerald-700 font-bold' : 'text-amber-700'}>
                      {ready ? r.fixed : r.raw}
                    </span>
                    {ready && <Check className="w-2.5 h-2.5 text-emerald-600 shrink-0" />}
                  </span>
                </div>
              );
            })}
          </div>
          {t >= 6.0 && t <= 12.2 && (
            <div
              className="pointer-events-none absolute left-0 right-0 h-1 bg-emerald-500 shadow-[0_0_8px_#10b981]"
              style={{ top: `${18 + scanP * 76}%` }}
            />
          )}
        </div>

        {/* Progress Bar */}
        <div className="space-y-1">
          <div className="h-2 rounded-full bg-slate-200 overflow-hidden">
            <div
              className="h-full bg-emerald-600 rounded-full"
              style={{ width: `${easeOutCubic(progressBetween(t, 11.5, 16.5)) * 100}%` }}
            />
          </div>
          <div className="flex justify-between text-[7px] font-bold text-slate-600">
            <span>{t >= 16.2 ? 'تمام پرونده‌ها ذخیره شدند' : 'اصلاح صفر اول شماره و ثبت یکجا...'}</span>
            <span className="tabular-nums text-emerald-700">
              {toFa(Math.round(easeOutCubic(progressBetween(t, 11.5, 16.5)) * 100))}٪
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};

const PhoneTuitionDebtSingleScreen: React.FC<{ t: number }> = ({ t }) => {
  const amt = sliceTypedText('180,000,000', progressBetween(t, 3.0, 6.2));
  const title = sliceTypedText('شهریه مصوب سالانه ۱۴۰۵', progressBetween(t, 6.4, 9.2));
  const saved = t >= 12.6;
  const tapClick = t >= 11.8 && t <= 12.5;

  return (
    <div className="flex-1 flex flex-col bg-[#f8f5f9] overflow-hidden relative">
      <ApkHeader title="دریافت شهریه" color="#4f46e5" subtitle="ثبت بدهی جدید (فردی)" />
      <div className="p-2 space-y-2 flex-1">
        {/* Student Summary Card */}
        <div className="bg-white rounded-xl border border-indigo-200 p-2 flex items-center justify-between">
          <div>
            <div className="text-[9px] font-black text-[#341648]">زهرا محمدی</div>
            <div className="text-[7px] text-slate-500">پایه اول · دبستان نور</div>
          </div>
          <div className="text-left">
            <div className="text-[6.8px] text-slate-400">مانده بدهی</div>
            <div className={`text-[9px] font-black tabular-nums ${saved ? 'text-rose-700' : 'text-slate-700'}`}>
              {fmtRialFa(saved ? 180_000_000 : 0)} ریال
            </div>
          </div>
        </div>

        {/* Form Card */}
        <div className="bg-white rounded-xl border border-[#e5dde8] p-2.5 space-y-2">
          <div className="text-[8.5px] font-black text-indigo-900">ثبت بدهی جدید</div>
          <ApkField label="مبلغ مصوب (ریال)" value={amt} placeholder="مثال: 180,000,000" mono active={t >= 3.0 && t < 6.4} />
          <div className={`rounded-lg px-2 py-1.5 text-[7.5px] font-bold border ${t >= 5.5 ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-slate-50 border-slate-200 text-slate-400'}`}>
            معادل به حروف (تومان): {t >= 5.5 ? 'هجده میلیون تومان' : '—'}
          </div>
          <ApkField label="عنوان بدهی" value={title} placeholder="عنوان مصوب" active={t >= 6.4 && t < 9.4} />
          <ApkField label="تاریخ ثبت" value="1405/07/01" mono />

          <div
            className={`h-7 rounded-xl text-white text-[8.5px] font-black flex items-center justify-center gap-1 ${
              saved ? 'bg-emerald-600' : 'bg-indigo-700'
            }`}
            style={{ transform: tapClick ? 'scale(0.95)' : 'scale(1)' }}
          >
            <Check className="w-3 h-3" />
            <span>{saved ? 'بدهی مصوب ثبت شد' : 'ثبت قطعی بدهی'}</span>
          </div>
        </div>
      </div>
      <PhoneTap x={50} y={84} active={tapClick} visible={t >= 10.6 && t <= 12.6} />
    </div>
  );
};

const PhoneTuitionDebtBulkScreen: React.FC<{ t: number }> = ({ t }) => {
  const checkedCount = Math.min(4, Math.floor(progressBetween(t, 5.2, 11.2) * 4.99));
  const done = t >= 13.6;
  const students = ['زهرا محمدی', 'فاطمه حسینی', 'مریم کریمی', 'ریحانه قاسمی'];

  return (
    <div className="flex-1 flex flex-col bg-[#f8f5f9] overflow-hidden">
      <ApkHeader title="ثبت گروهی بدهی شهریه" color="#4338ca" subtitle="پایه اول · ۲۴ دانش‌آموز" />
      <div className="p-2 space-y-2 flex-1 flex flex-col">
        <div className="grid grid-cols-2 gap-1.5">
          <ApkField label="پایه تحصیلی" value="پایه اول (۲۴ نفر)" />
          <ApkField label="مبلغ هر نفر (ریال)" value="180,000,000" mono />
        </div>

        <div className="bg-emerald-50 border border-emerald-200 rounded-lg px-2 py-1 text-[7px] font-bold text-emerald-800">
          جمع کل گروهی: ۴٬۳۲۰٬۰۰۰٬۰۰۰ ریال (۴۳۲ میلیون تومان)
        </div>

        <div className="space-y-1 flex-1">
          {students.map((nm, i) => {
            const checked = i < checkedCount || i === 0;
            return (
              <div
                key={nm}
                className={`px-2 py-1.5 rounded-lg border flex items-center justify-between text-[8px] font-bold ${
                  done
                    ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                    : checked
                    ? 'bg-indigo-50 border-indigo-300 text-indigo-950'
                    : 'bg-white border-slate-200 text-slate-600'
                }`}
              >
                <div className="flex items-center gap-1.5">
                  <span
                    className={`w-3.5 h-3.5 rounded flex items-center justify-center border ${
                      done
                        ? 'bg-emerald-600 border-emerald-600 text-white'
                        : checked
                        ? 'bg-indigo-600 border-indigo-600 text-white'
                        : 'border-slate-300'
                    }`}
                  >
                    {checked && <Check className="w-2.5 h-2.5" />}
                  </span>
                  <span>{nm}</span>
                </div>
                <span className="text-[7px] opacity-80">{done ? 'ثبت شد' : 'پایه اول'}</span>
              </div>
            );
          })}
        </div>

        <div
          className={`h-7 rounded-xl text-white text-[8px] font-black flex items-center justify-center gap-1 ${
            done ? 'bg-emerald-600' : 'bg-indigo-700'
          }`}
        >
          <Layers className="w-3 h-3" />
          <span>{done ? 'برای ۲۴ دانش‌آموز ثبت شد' : 'ثبت بدهی برای ۲۴ دانش‌آموز'}</span>
        </div>
      </div>
    </div>
  );
};

const PhoneExpensesScreen: React.FC<{ t: number }> = ({ t }) => {
  const sourceActive = t >= 3.2 ? 0 : -1;
  const scanning = t >= 7.6 && t <= 11.8;
  const scanned = t >= 11.8;
  const saved = t >= 14.5;
  const scanP = progressBetween(t, 7.6, 11.8);

  return (
    <div className="flex-1 flex flex-col bg-[#f8f5f9] overflow-hidden">
      <ApkHeader title="ثبت هزینه جدید" color="#be123c" subtitle="کسر از تن‌خواه یا حساب" />
      <div className="p-2 space-y-2 flex-1">
        <div>
          <div className="text-[7.5px] font-bold text-slate-500 mb-1">محل پرداخت</div>
          <div className="grid grid-cols-3 gap-1">
            {['کارت تن‌خواه', 'از حساب خودم', 'حساب بانکی'].map((lbl, i) => (
              <div
                key={lbl}
                className={`py-1.5 rounded-lg border text-center text-[6.8px] font-black ${
                  i === sourceActive
                    ? 'bg-rose-700 text-white border-rose-700'
                    : 'bg-white text-slate-600 border-slate-200'
                }`}
              >
                {lbl}
              </div>
            ))}
          </div>
        </div>

        {/* Receipt scan box */}
        <div className="relative rounded-xl bg-white border border-dashed border-rose-300 p-2 overflow-hidden">
          <div className="flex items-center justify-between text-[7.5px] font-black text-rose-800 mb-1">
            <span className="flex items-center gap-1"><ScanLine className="w-3 h-3" /> اسکن رسید / فاکتور</span>
            <span className={scanned ? 'text-emerald-700' : 'text-slate-400'}>{scanned ? 'خوانده شد' : 'آماده'}</span>
          </div>
          <div className="bg-slate-50 rounded-lg p-1.5 font-mono text-[7px] space-y-0.5 text-slate-600">
            <div className="flex justify-between"><span>مبلغ کل:</span><strong className="text-slate-900">4,250,000</strong></div>
            <div className="flex justify-between"><span>کد پیگیری:</span><strong className="text-slate-900">894120</strong></div>
          </div>
          {scanning && (
            <div
              className="pointer-events-none absolute left-0 right-0 h-1 bg-amber-500 shadow-[0_0_8px_#f59e0b]"
              style={{ top: `${12 + scanP * 80}%` }}
            />
          )}
        </div>

        <ApkField label="سرفصل هزینه" value={t >= 5.5 ? 'لوازم‌التحریر و اداری' : ''} placeholder="انتخاب سرفصل" />
        <div className="grid grid-cols-2 gap-1.5">
          <ApkField label="مبلغ (ریال)" value={scanned ? '4,250,000' : ''} placeholder="0" mono active={scanning} />
          <ApkField label="کد پیگیری" value={scanned ? '894120' : ''} placeholder="—" mono />
        </div>

        <div className={`h-7 rounded-xl text-white text-[8.5px] font-black flex items-center justify-center gap-1 ${saved ? 'bg-emerald-600' : 'bg-rose-700'}`}>
          <Check className="w-3 h-3" />
          <span>{saved ? 'هزینه در تن‌خواه ثبت شد' : 'ثبت قطعی هزینه'}</span>
        </div>
      </div>
    </div>
  );
};

const PhoneTuitionPaymentScreen: React.FC<{ t: number }> = ({ t }) => {
  const methods = ['کارت خوان', 'کارت به کارت', 'پول نقد', 'چک صیادی'];
  const activeMethod = t < 5.0 ? 0 : t < 8.4 ? 1 : t < 14.2 ? 3 : 0;
  const isCheck = activeMethod === 3;
  const saved = t >= 15.2;
  const balance = saved ? 90_000_000 : 180_000_000;

  return (
    <div className="flex-1 flex flex-col bg-[#f8f5f9] overflow-hidden">
      <ApkHeader title="ثبت پرداخت / فیش" color="#0284c7" subtitle="زهرا محمدی · پایه اول" />
      <div className="p-2 space-y-2 flex-1">
        <div className="bg-white rounded-xl border border-sky-200 px-2.5 py-1.5 flex items-center justify-between">
          <span className="text-[7.5px] text-slate-500 font-bold">مانده فعلی بدهی</span>
          <span className="text-[9px] font-black text-sky-900 tabular-nums">{fmtRialFa(balance)} ریال</span>
        </div>

        <div className="grid grid-cols-2 gap-1">
          {methods.map((m, i) => (
            <div
              key={m}
              className={`py-1.5 rounded-lg border text-center text-[7.5px] font-black ${
                i === activeMethod
                  ? 'bg-sky-700 text-white border-sky-700'
                  : 'bg-white text-slate-600 border-slate-200'
              }`}
            >
              {m}
            </div>
          ))}
        </div>

        {isCheck ? (
          <div className="bg-amber-50 rounded-xl border border-amber-200 p-2 space-y-1.5">
            <div className="text-[8px] font-black text-amber-950">اطلاعات چک صیادی</div>
            <ApkField label="شناسه صیاد (۱۶ رقم)" value="4120987654321098" mono active />
            <ApkField label="سررسید چک" value="1405/11/15" mono />
            <div className="flex items-start gap-1 text-[6.8px] font-bold text-amber-900 leading-tight pt-0.5">
              <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0 mt-0.5" />
              <span>ثبت چک در وجه مدرسه القرآن الکریم در سامانه صیاد انجام شده است</span>
            </div>
          </div>
        ) : (
          <div className="bg-white rounded-xl border border-[#e5dde8] p-2 space-y-1.5">
            <ApkField label="مبلغ واریزی (ریال)" value="90,000,000" mono />
            <ApkField label="کد پیگیری / ارجاع" value="77451209" mono />
            <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
              <div
                className="h-full bg-emerald-500 rounded-full"
                style={{ width: `${saved ? 50 : 0}%` }}
              />
            </div>
          </div>
        )}

        <div className={`h-7 rounded-xl text-white text-[8.5px] font-black flex items-center justify-center gap-1 ${saved ? 'bg-emerald-600' : 'bg-sky-700'}`}>
          <Check className="w-3 h-3" />
          <span>{saved ? 'پرداخت ثبت و کسر شد' : 'ثبت قطعی پرداخت'}</span>
        </div>
      </div>
    </div>
  );
};

const PhoneVoiceTxScreen: React.FC<{ t: number }> = ({ t }) => {
  const speaking = t < 9.2;
  const parsed = t >= 9.2;
  const bars = [0.35, 0.72, 0.95, 0.58, 0.88, 0.46, 0.78, 0.62, 0.9, 0.4];

  return (
    <div className="flex-1 flex flex-col bg-[#f8f5f9] overflow-hidden">
      <ApkHeader title="ثبت صوتی هوشمند" color="#7e22ce" subtitle="حسابگو صوتی فارسی" />
      <div className="p-2.5 space-y-2 flex-1 flex flex-col">
        <div className="rounded-2xl bg-gradient-to-b from-[#6b21a8] to-[#4c1d95] text-white p-3 flex flex-col items-center text-center space-y-2">
          <div className="w-10 h-10 rounded-full bg-white/20 flex items-center justify-center border border-white/30">
            <Mic className="w-5 h-5" />
          </div>
          <div className="flex items-end justify-center gap-1 h-6">
            {bars.map((b, i) => {
              const h = speaking
                ? 22 + Math.abs(Math.sin(t * 5.2 + i * 0.8)) * b * 78
                : 20;
              return (
                <span
                  key={i}
                  className="w-1 rounded-full bg-amber-300"
                  style={{ height: `${h}%` }}
                />
              );
            })}
          </div>
          <div className="text-[7.8px] leading-relaxed font-medium text-white/95">
            «پانصد هزار تومان خرید لوازم‌التحریر از کارت تن‌خواه»
          </div>
        </div>

        {/* Parsed Output Preview */}
        <div className={`bg-white rounded-xl border p-2 space-y-1.5 flex-1 ${parsed ? 'border-emerald-300' : 'border-slate-200'}`}>
          <div className="flex items-center justify-between text-[7.5px] font-black">
            <span className="text-[#341648]">پیش‌نویس استخراج‌شده</span>
            <span className={parsed ? 'text-emerald-700' : 'text-slate-400'}>
              {parsed ? 'تبدیل تومان ← ریال' : 'در حال شنیدن...'}
            </span>
          </div>
          <ApkField label="نوع سند" value={parsed ? 'هزینه مدرسه (کارت تن‌خواه)' : '—'} />
          <ApkField label="سرفصل" value={parsed ? 'لوازم‌التحریر و اداری' : '—'} />
          <ApkField label="مبلغ نهایی به ریال" value={parsed ? '5,000,000' : '—'} mono active={parsed} />
        </div>

        <div className={`h-7 rounded-xl text-white text-[8.5px] font-black flex items-center justify-center gap-1 ${t >= 13.4 ? 'bg-emerald-600' : 'bg-[#7e22ce]'}`}>
          <Check className="w-3 h-3" />
          <span>{t >= 13.4 ? 'با موفقیت ثبت شد' : 'تأیید و ثبت سند'}</span>
        </div>
      </div>
    </div>
  );
};

const PhoneBankActionScreen: React.FC<{ t: number }> = ({ t }) => {
  const m1 = t >= 8.2;
  const m2 = t >= 13.8;
  const openCount = (m1 ? 0 : 1) + (m2 ? 0 : 1);

  return (
    <div className="flex-1 flex flex-col bg-[#f8f5f9] overflow-hidden">
      <ApkHeader title="اقدام بانکی" color="#b45309" subtitle={`${toFa(openCount)} ردیف باز صورتحساب`} />
      <div className="p-2 space-y-2 flex-1">
        {/* Card 1: Incoming POS */}
        <div className={`rounded-xl border p-2 space-y-1.5 ${m1 ? 'bg-emerald-50 border-emerald-300' : 'bg-white border-amber-200'}`}>
          <div className="flex items-center justify-between">
            <span className="text-[8px] font-black text-emerald-900">واریز کارتخوان</span>
            <span className="text-[7px] font-mono text-slate-500">پیگیری: 77451209</span>
          </div>
          <div className="text-[9.5px] font-black tabular-nums text-slate-900">90,000,000 ریال</div>
          {m1 ? (
            <div className="flex items-center gap-1 text-[7.5px] font-black text-emerald-700 bg-white rounded-lg px-2 py-1 border border-emerald-200">
              <CheckCircle2 className="w-3 h-3 shrink-0" />
              <span>تطبیق یافته با بانک · زهرا محمدی</span>
            </div>
          ) : (
            <div className="h-6 rounded-lg bg-emerald-700 text-white text-[7.5px] font-black flex items-center justify-center">
              ثبت دریافت شهریه
            </div>
          )}
        </div>

        {/* Card 2: Petty Cash Withdrawal */}
        <div className={`rounded-xl border p-2 space-y-1.5 ${m2 ? 'bg-emerald-50 border-emerald-300' : 'bg-white border-rose-200'}`}>
          <div className="flex items-center justify-between">
            <span className="text-[8px] font-black text-rose-900">برداشت کارت تن‌خواه</span>
            <span className="text-[7px] font-mono text-slate-500">پیگیری: 894120</span>
          </div>
          <div className="text-[9.5px] font-black tabular-nums text-slate-900">4,250,000 ریال</div>
          {m2 ? (
            <div className="flex items-center gap-1 text-[7.5px] font-black text-emerald-700 bg-white rounded-lg px-2 py-1 border border-emerald-200">
              <CheckCircle2 className="w-3 h-3 shrink-0" />
              <span>تطبیق یافته با بانک · لوازم‌التحریر</span>
            </div>
          ) : (
            <div className="h-6 rounded-lg bg-rose-700 text-white text-[7.5px] font-black flex items-center justify-center">
              ثبت هزینه تن‌خواه
            </div>
          )}
        </div>

        {/* Balanced Footer */}
        <div className={`rounded-xl p-2 text-center text-[7.8px] font-black border ${m1 && m2 ? 'bg-[#1f1330] text-amber-200 border-amber-400/40' : 'bg-white text-slate-500 border-slate-200'}`}>
          {m1 && m2 ? '✓ تمام ردیف‌ها تطبیق داده شد؛ حساب تراز است' : 'روی هر ردیف بزنید تا مستقیم ثبت شود'}
        </div>
      </div>
    </div>
  );
};

const PhoneReportsSmsScreen: React.FC<{ t: number }> = ({ t }) => {
  const focusSms = t < 5.2;
  const focusReports = t >= 5.2 && t < 10.4;
  const focusCloud = t >= 10.4;

  return (
    <div className="flex-1 flex flex-col bg-[#f8f5f9] overflow-hidden">
      <ApkHeader title="پیامک، گزارش و ابر" color="#0f766e" subtitle="کنترل نهایی مدیر مدرسه" />
      <div className="p-2 space-y-2 flex-1">
        {/* SMS Reminder */}
        <div className={`rounded-xl border p-2 space-y-1 ${focusSms ? 'bg-teal-50 border-teal-400' : 'bg-white border-slate-200'}`}>
          <div className="flex items-center gap-1.5 text-[8px] font-black text-teal-900">
            <MessageSquare className="w-3 h-3" />
            <span>پیامک شهریه</span>
          </div>
          <div className="text-[7px] text-slate-600 leading-relaxed">
            ارسال یادآوری مانده بدهی و لینک فیش به اولیای بدهکار
          </div>
        </div>

        {/* Profit/Loss & Debtors */}
        <div className={`rounded-xl border p-2 space-y-1.5 ${focusReports ? 'bg-indigo-50 border-indigo-400' : 'bg-white border-slate-200'}`}>
          <div className="flex items-center gap-1.5 text-[8px] font-black text-indigo-900">
            <BarChart3 className="w-3 h-3" />
            <span>آمار و بدهکاران · صورت سود و زیان</span>
          </div>
          <div className="grid grid-cols-3 gap-1 h-8 items-end px-1">
            {[65, 92, 48].map((h, i) => (
              <div key={i} className="w-full rounded-t bg-indigo-500/80" style={{ height: `${h}%` }} />
            ))}
          </div>
        </div>

        {/* Cloud Outbox */}
        <div className={`rounded-xl border p-2 space-y-1 ${focusCloud ? 'bg-emerald-50 border-emerald-400' : 'bg-white border-slate-200'}`}>
          <div className="flex items-center justify-between text-[8px] font-black text-emerald-900">
            <span className="flex items-center gap-1"><CloudUpload className="w-3 h-3" /> صف ارسال ابری</span>
            <span className="text-emerald-700">همگام</span>
          </div>
          <div className="text-[7px] text-emerald-800 flex items-center gap-1">
            <CheckCircle2 className="w-2.5 h-2.5 shrink-0" />
            <span>همه اسناد بدون خطا روی سرور ذخیره شدند</span>
          </div>
        </div>
      </div>
    </div>
  );
};

function renderPhoneContent(chapterId: string, t: number) {
  switch (chapterId) {
    case 'intro':
      return <PhoneIntroScreen t={t} />;
    case 'login':
      return <PhoneLoginScreen t={t} />;
    case 'dashboard':
      return <PhoneDashboardScreen t={t} />;
    case 'students_manual':
      return <PhoneStudentsManualScreen t={t} />;
    case 'students_excel':
      return <PhoneStudentsExcelScreen t={t} />;
    case 'tuition_debt_single':
      return <PhoneTuitionDebtSingleScreen t={t} />;
    case 'tuition_debt_bulk':
      return <PhoneTuitionDebtBulkScreen t={t} />;
    case 'expenses':
      return <PhoneExpensesScreen t={t} />;
    case 'tuition_payment':
      return <PhoneTuitionPaymentScreen t={t} />;
    case 'voice_tx':
      return <PhoneVoiceTxScreen t={t} />;
    case 'bank_action':
      return <PhoneBankActionScreen t={t} />;
    case 'reports_sms':
      return <PhoneReportsSmsScreen t={t} />;
    default:
      return <PhoneIntroScreen t={t} />;
  }
}

export const TutorialFilmStage: React.FC<TutorialFilmStageProps> = ({
  chapterIndex,
  chapter,
  localSec,
  isFullscreen,
}) => {
  const activeCue = getActiveCueText(chapter, localSec);
  const chapterProgress = chapter.durationSec > 0 ? clamp01(localSec / chapter.durationSec) : 0;
  const activeBulletIdx = Math.min(2, Math.floor(chapterProgress * 3));
  const slideShift = Math.round((1 - easeInOutCubic(progressBetween(localSec, 0, 0.35))) * 10);

  return (
    <div
      className={`relative w-full overflow-hidden bg-[#160f22] text-white flex flex-col justify-between ${
        isFullscreen ? 'h-full' : 'min-h-[540px] sm:min-h-[470px] lg:min-h-[500px] rounded-2xl'
      }`}
      style={{
        backgroundImage: `radial-gradient(circle at 82% 18%, ${chapter.accentHex}40 0%, transparent 45%), radial-gradient(circle at 18% 82%, rgba(212, 166, 74, 0.16) 0%, transparent 48%), linear-gradient(155deg, #1b1228 0%, #110c19 100%)`,
      }}
      dir="rtl"
    >
      {/* Subtle geometric background grid */}
      <div
        className="pointer-events-none absolute inset-0 opacity-[0.06]"
        style={{
          backgroundImage:
            'linear-gradient(rgba(255,255,255,0.45) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.45) 1px, transparent 1px)',
          backgroundSize: '36px 36px',
        }}
      />

      {/* Quiet Top Strip */}
      <div className="relative z-10 px-4 sm:px-6 pt-3 sm:pt-4 flex items-center justify-between gap-2 text-white/90">
        <div className="flex items-center gap-2 min-w-0 text-[10.5px] sm:text-xs font-bold">
          <span className="text-amber-300 whitespace-nowrap">{chapter.indexLabel}</span>
          <span className="text-white/35">·</span>
          <span className="text-white/80 truncate">{chapter.apkScreenLabel}</span>
        </div>
        <span className="text-[10px] sm:text-[11px] text-white/60 tabular-nums whitespace-nowrap pl-8">
          {toFa(chapterIndex + 1)} / {toFa(TUTORIAL_CHAPTERS.length)}
        </span>
      </div>

      {/* Main 2-Column Content: Persian Guide + Exact Android APK Phone */}
      <div
        className="relative z-10 flex-1 px-4 sm:px-6 py-3 flex flex-col sm:flex-row items-center justify-center gap-4 sm:gap-7"
        style={{ transform: `translate3d(0, ${slideShift}px, 0)` }}
      >
        {/* Text & Live Checklist Panel */}
        <div className="w-full sm:flex-1 max-w-sm space-y-2.5 sm:space-y-3.5 text-right">
          <div className="space-y-1">
            <h2 className="text-base sm:text-xl lg:text-2xl font-black text-white leading-snug">
              {chapter.title}
            </h2>
            <p className="text-[11px] sm:text-xs text-slate-200/85 leading-relaxed">
              {chapter.subtitle}
            </p>
          </div>

          <div className="space-y-1.5 sm:space-y-2 hidden sm:block">
            {chapter.bullets.map((bullet, idx) => {
              const active = idx === activeBulletIdx;
              const done = idx < activeBulletIdx;
              return (
                <div
                  key={bullet}
                  className={`flex items-start gap-2 rounded-xl px-3 py-2 border text-xs leading-5 ${
                    active
                      ? 'bg-white/12 border-amber-300/60 text-white font-bold'
                      : done
                      ? 'bg-emerald-500/12 border-emerald-400/30 text-emerald-100'
                      : 'bg-white/5 border-white/10 text-slate-300'
                  }`}
                >
                  <span
                    className={`w-4 h-4 rounded-full flex items-center justify-center shrink-0 mt-0.5 text-[9px] font-black ${
                      done
                        ? 'bg-emerald-500 text-white'
                        : active
                        ? 'bg-amber-400 text-[#1b1228]'
                        : 'bg-white/15 text-white/75'
                    }`}
                  >
                    {done ? <Check className="w-2.5 h-2.5" /> : toFa(idx + 1)}
                  </span>
                  <span>{bullet}</span>
                </div>
              );
            })}
          </div>

          <div className="hidden sm:flex items-center gap-1.5 text-[10.5px] text-amber-200/85 pt-0.5">
            <Smartphone className="w-3.5 h-3.5 shrink-0" />
            <span>نمای واقعی اپلیکیشن موبایل (APK)</span>
          </div>
        </div>

        {/* Real Android APK Phone Mockup (ALWAYS visible, NEVER blank!) */}
        <div className="shrink-0">
          <ApkPhoneFrame accentHex={chapter.accentHex}>
            {renderPhoneContent(chapter.id, localSec)}
          </ApkPhoneFrame>
        </div>
      </div>

      {/* Bottom Subtitle Scrim + Progress Line */}
      <div className="relative z-20 bg-gradient-to-t from-black/95 via-black/75 to-transparent px-4 sm:px-8 pt-3 pb-3.5">
        <p className="text-center text-[11.5px] sm:text-sm font-bold text-white leading-relaxed min-h-[2.2rem] flex items-center justify-center">
          {activeCue}
        </p>
      </div>

      <div className="relative z-20 h-1.5 w-full bg-white/15">
        <div
          className="h-full"
          style={{ width: `${chapterProgress * 100}%`, backgroundColor: chapter.accentHex }}
        />
      </div>
    </div>
  );
};

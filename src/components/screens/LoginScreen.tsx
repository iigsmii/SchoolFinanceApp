import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../../context/AppContext';
import {
  Lock,
  User,
  Eye,
  EyeOff,
  ShieldCheck,
  Loader2,
  CheckCircle2,
  WifiOff,
  Fingerprint,
  Building2,
} from 'lucide-react';
import { toPersianDigits } from '../../utils/jalali';
import { playSuccessSound } from '../../utils/soundEffects';
import {
  detectBiometricSupport,
  listBiometricProfiles,
  type BiometricProfile,
  type BiometricSupport,
} from '../../utils/biometricAuth';

const SHOWCASE_PHRASES = [
  'شفافیت و انضباط یکپارچه مالی در تمام مدارس و شعب مجموعه',
  'ثبت سریع و آفلاین اسناد شهریه و هزینه با همگام‌سازی خودکار',
  'تطبیق هوشمند گردش بانکی، چک‌ها و گزارش‌گیری دقیق حسابداری',
];

const SHOWCASE_PILLARS = [
  {
    index: '۰۱',
    title: 'مدیریت متمرکز شعب',
    desc: 'ثبت و کنترل شهریه، تخفیف‌ها و هزینه‌های جاری تمام مدارس در یک بستر واحد.',
  },
  {
    index: '۰۲',
    title: 'کارکرد مطمئن آفلاین',
    desc: 'ادامه بی‌وقفه ثبت اسناد هنگام قطع اینترنت و ارسال دسته‌ای در نخستین اتصال.',
  },
  {
    index: '۰۳',
    title: 'تطبیق و شفافیت بانکی',
    desc: 'پیوند دقیق صورتحساب بانک با اسناد دفتر، پیگیری چک‌ها و تسویه حساب مدیران.',
  },
];

function getPersianGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'صبح بخیر';
  if (hour < 17) return 'روز بخیر';
  if (hour < 20) return 'عصر بخیر';
  return 'شب بخیر';
}

/** Subtle 8-point Persian geometric star (Shamseh) motif drawn with clean hairlines. */
const ShamsehGeometry: React.FC<{ className?: string; strokeWidth?: number }> = ({
  className = '',
  strokeWidth = 0.8,
}) => (
  <svg
    viewBox="0 0 240 240"
    fill="none"
    aria-hidden="true"
    className={className}
  >
    <g stroke="currentColor" strokeWidth={strokeWidth}>
      <rect x="44" y="44" width="152" height="152" />
      <rect x="44" y="44" width="152" height="152" transform="rotate(45 120 120)" />
      <circle cx="120" cy="120" r="107" strokeDasharray="3 5" />
      <circle cx="120" cy="120" r="88" strokeOpacity="0.65" />
      <rect x="66" y="66" width="108" height="108" strokeOpacity="0.55" />
      <rect x="66" y="66" width="108" height="108" transform="rotate(45 120 120)" strokeOpacity="0.55" />
      <circle cx="120" cy="120" r="54" strokeOpacity="0.45" />
    </g>
  </svg>
);

export const LoginScreen: React.FC = () => {
  const { login, loginWithBiometric, biometricEnabled, accentColor } = useApp();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [remember, setRemember] = useState(() => {
    try { return localStorage.getItem('schoolfinance_remember_login') === '1'; } catch { return false; }
  });
  const [error, setError] = useState('');
  // true when the problem is the connection/server, not the username or password
  const [isConnectionError, setIsConnectionError] = useState(false);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine !== false : true
  );
  const [logoFailed, setLogoFailed] = useState(false);

  // Subtle ambient UI state
  const [phraseIndex, setPhraseIndex] = useState(0);
  const greeting = useMemo(() => getPersianGreeting(), []);

  // Live percentage progress & stage feedback
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [isBiometricBusy, setIsBiometricBusy] = useState(false);
  const [loginProgress, setLoginProgress] = useState(0);
  const [loginStage, setLoginStage] = useState('');
  const [isSuccess, setIsSuccess] = useState(false);
  const [isExiting, setIsExiting] = useState(false);

  const [biometricSupport, setBiometricSupport] = useState<BiometricSupport>({
    supported: false,
    mode: 'none',
    label: '',
  });
  const [enrolledProfiles, setEnrolledProfiles] = useState<BiometricProfile[]>([]);
  const [biometricChecked, setBiometricChecked] = useState(false);
  const autoBiometricTriggeredRef = useRef(false);

  useEffect(() => {
    try {
      const profiles = listBiometricProfiles();
      setEnrolledProfiles(profiles);
      if (localStorage.getItem('schoolfinance_remember_login') === '1') {
        setUsername(localStorage.getItem('schoolfinance_saved_username') || '');
      } else if (profiles.length === 1) {
        setUsername(profiles[0].username);
      }
      localStorage.removeItem('schoolfinance_saved_password');
    } catch {}

    let cancelled = false;
    void detectBiometricSupport().then((support) => {
      if (!cancelled) {
        setBiometricSupport(support);
        setBiometricChecked(true);
      }
    });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => {
      setPhraseIndex((prev) => (prev + 1) % SHOWCASE_PHRASES.length);
    }, 4200);
    return () => window.clearInterval(id);
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLoggingIn) return;
    setError('');
    setIsConnectionError(false);

    if (!username.trim() || !password) {
      setError('نام کاربری و رمز عبور را وارد کنید');
      return;
    }

    setIsLoggingIn(true);
    setLoginProgress(15);
    setLoginStage('بررسی اطلاعات ورود روی دستگاه...');

    try {
      const success = await login(
        username.trim(),
        password,
        (pct, stage) => {
          setLoginProgress(pct);
          setLoginStage(stage);
        }
      );

      if (!success) {
        setIsLoggingIn(false);
        setLoginProgress(0);
        setLoginStage('');
        setError('نام کاربری یا رمز عبور نامعتبر است یا حساب غیرفعال شده است');
      } else {
        setIsSuccess(true);
        setLoginProgress(100);
        setLoginStage('ورود با موفقیت انجام شد! خوش آمدید...');
        playSuccessSound();

        try {
          localStorage.setItem('schoolfinance_remember_login', remember ? '1' : '0');
          if (remember) {
            localStorage.setItem('schoolfinance_saved_username', username.trim());
          } else {
            localStorage.removeItem('schoolfinance_saved_username');
          }
          localStorage.removeItem('schoolfinance_saved_password');
        } catch {}

        // Graceful exit transition before dashboard mounts
        setTimeout(() => {
          setIsExiting(true);
        }, 350);
      }
    } catch (err: any) {
      setIsLoggingIn(false);
      setLoginProgress(0);
      setLoginStage('');
      setIsConnectionError(['offline', 'timeout', 'network', 'server'].includes(err?.kind));
      setError(err?.message || 'ورود انجام نشد. اینترنت را بررسی کنید و دوباره تلاش کنید.');
    }
  };

  const targetBiometricProfile = useMemo(() => {
    const clean = username.trim();
    if (clean) {
      const hit = enrolledProfiles.find((p) => p.username === clean);
      if (hit) return hit;
    }
    return enrolledProfiles[0] || null;
  }, [username, enrolledProfiles]);

  const handleBiometricLogin = async (forcedUsername?: string, options?: { silentOnCancel?: boolean }) => {
    if (isLoggingIn || isBiometricBusy) return;
    const targetUsername = (forcedUsername || targetBiometricProfile?.username || username).trim();
    if (!targetUsername) {
      if (!options?.silentOnCancel) setError('ابتدا نام کاربری خود را انتخاب یا وارد کنید.');
      return;
    }

    if (!options?.silentOnCancel) {
      setError('');
      setIsConnectionError(false);
    }
    setIsBiometricBusy(true);

    try {
      const res = await loginWithBiometric(targetUsername);
      if (!res.ok) {
        if (!options?.silentOnCancel) {
          setError(res.error || 'تأیید اثر انگشت یا الگو انجام نشد.');
        }
        return;
      }
      setIsSuccess(true);
      setLoginProgress(100);
      setLoginStage('ورود با اثر انگشت انجام شد! خوش آمدید...');
      playSuccessSound();
      try {
        if (remember) {
          localStorage.setItem('schoolfinance_remember_login', '1');
          localStorage.setItem('schoolfinance_saved_username', targetUsername);
        }
      } catch {}
      setTimeout(() => {
        setIsExiting(true);
      }, 350);
    } catch {
      if (!options?.silentOnCancel) {
        setError('تأیید اثر انگشت یا الگو انجام نشد.');
      }
    } finally {
      setIsBiometricBusy(false);
    }
  };

  useEffect(() => {
    if (autoBiometricTriggeredRef.current) return;
    if (!biometricChecked || !biometricEnabled || !biometricSupport.supported) return;
    if (!targetBiometricProfile || isLoggingIn || isBiometricBusy || isSuccess) return;
    if (password.length > 0) return;

    autoBiometricTriggeredRef.current = true;
    const timer = window.setTimeout(() => {
      void handleBiometricLogin(targetBiometricProfile.username, { silentOnCancel: true });
    }, 250);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [biometricChecked, biometricEnabled, biometricSupport.supported, targetBiometricProfile]);

  const logoElement = (sizeClass: string) =>
    logoFailed ? (
      <div
        className={`${sizeClass} rounded-2xl bg-gradient-to-br from-[#f8efd4] to-[#e4c882] flex items-center justify-center border border-[#d4a238]/60 shadow-xl`}
      >
        <Building2 className="w-8 h-8 text-[#341648]" />
      </div>
    ) : (
      <img
        src="/app-logo.jpg"
        alt="لوگوی مدرسة القرآن الکریم شهرضا"
        referrerPolicy="no-referrer"
        onError={() => setLogoFailed(true)}
        className={`${sizeClass} rounded-2xl object-contain bg-white border border-[#e6c97a]/70 shadow-xl`}
      />
    );

  return (
    <div
      dir="rtl"
      className={`relative min-h-[100dvh] w-full bg-[#f8f5f9] text-[#302735] flex flex-col justify-center lg:justify-normal lg:grid lg:grid-cols-12 transition-all duration-500 ease-out ${
        isExiting ? 'opacity-0 scale-[0.985] -translate-y-2' : 'opacity-100 scale-100 translate-y-0'
      }`}
    >
      {/* Full-canvas clipped ambient geometry (prevents mid-screen seam clipping on mobile) */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        <ShamsehGeometry
          strokeWidth={1.2}
          className="login-shamseh-spin absolute -top-16 -left-16 w-[210px] h-[210px] sm:w-[290px] sm:h-[290px] lg:-top-20 lg:left-[36%] xl:left-[34%] lg:w-[420px] lg:h-[420px] text-[#b37b10]/45"
        />
        <ShamsehGeometry className="hidden lg:block absolute -bottom-32 -right-24 w-[360px] h-[360px] text-[#62205f]/10" />
        <span className="login-float-a absolute top-[12%] right-[14%] lg:top-[22%] lg:right-[16%] w-1.5 h-1.5 rotate-45 bg-[#bd8618]/45" />
        <span className="login-float-b hidden sm:block absolute top-[58%] left-[18%] lg:left-[58%] w-2 h-2 rotate-45 bg-[#bd8618]/35" />
        <span className="login-float-c hidden lg:block absolute bottom-[22%] right-[28%] w-1 h-1 rotate-45 bg-[#62205f]/35" />
      </div>

      {/* Right Hero Showcase (RTL primary brand panel on clean #f8f5f9 canvas) */}
      <aside className="relative z-10 lg:col-span-6 xl:col-span-7 text-[#341648] flex flex-col justify-between px-5 pt-4 pb-2 sm:px-8 sm:pt-6 sm:pb-3 lg:px-14 lg:py-12">
        {/* Center Brand & Calligraphic Shimmer Title */}
        <div className="my-0 lg:my-auto py-0 lg:py-8 text-center lg:text-right max-w-2xl lg:max-w-xl mx-auto lg:mx-0">
          <div className="relative inline-flex items-center justify-center mb-2.5 sm:mb-3 lg:mb-6 login-reveal login-reveal-d1">
            <div
              aria-hidden="true"
              className="login-logo-halo absolute -inset-1.5 sm:-inset-2 lg:-inset-2.5 rounded-[18px] lg:rounded-[24px] border border-[#bd8618]/40 bg-[#bd8618]/8"
            />
            <div className="relative">{logoElement('w-12 h-12 sm:w-16 sm:h-16 lg:w-24 lg:h-24')}</div>
          </div>

          <p className="login-reveal login-reveal-d1 text-xs sm:text-sm lg:text-lg font-bold text-[#341648]/90 leading-snug lg:leading-relaxed tracking-wide">
            سامانه‌ی یکپارچه حسابداری مدارس و زیرمجموعه‌های
          </p>

          <div className="login-reveal login-reveal-d2">
            <h1
              className="login-gold-shimmer mt-0.5 sm:mt-1 lg:mt-2 font-neyrizi font-normal leading-[1.25] lg:leading-[1.35] text-[clamp(1.65rem,6.8vw,3.5rem)]"
              style={{ wordSpacing: '-0.06em', letterSpacing: '-0.01em', textWrap: 'balance' }}
            >
              مدرسة القرآن الکریم شهرضا
            </h1>
          </div>

          {/* Ornamental Center-Out Gold Hairline */}
          <div className="login-draw-line my-2 sm:my-3 lg:my-5 flex items-center justify-center lg:justify-start gap-2.5" aria-hidden="true">
            <span className="h-px w-14 sm:w-20 lg:w-24 bg-gradient-to-l from-[#bd8618]/85 to-transparent" />
            <span className="w-1.5 h-1.5 rotate-45 bg-[#bd8618]" />
            <span className="h-px w-14 sm:w-20 lg:w-24 bg-gradient-to-r from-[#bd8618]/85 to-transparent" />
          </div>

          {/* Rotating Institutional Subtitle */}
          <div className="min-h-[1.35rem] sm:min-h-[1.7rem] lg:min-h-[2rem] flex items-center justify-center lg:justify-start">
            <p
              key={phraseIndex}
              className="login-phrase-cycle text-[11px] sm:text-sm lg:text-[15px] font-medium text-[#5c4864] leading-snug lg:leading-relaxed"
            >
              {SHOWCASE_PHRASES[phraseIndex]}
            </p>
          </div>
        </div>

        {/* Desktop Quiet Pillars (unboxed editorial layout, hairline dividers) */}
        <div className="hidden lg:grid grid-cols-3 gap-6 pt-6 border-t border-[#e5dde8] login-reveal login-reveal-d4">
          {SHOWCASE_PILLARS.map((pillar) => (
            <div key={pillar.index} className="space-y-1.5">
              <div className="flex items-baseline gap-2">
                <span className="text-xs font-bold tabular-nums text-[#a87510]">{pillar.index}</span>
                <span className="text-sm font-bold text-[#341648] tracking-wide">{pillar.title}</span>
              </div>
              <p className="text-xs text-[#66516d] leading-6">{pillar.desc}</p>
            </div>
          ))}
        </div>
      </aside>

      {/* Left Login Form Studio */}
      <main className="relative z-10 lg:col-span-6 xl:col-span-5 flex flex-col justify-start lg:justify-between items-center px-4 pt-2 pb-3 sm:px-8 sm:py-6 lg:px-12 lg:py-12">
        <div className="hidden lg:block w-full max-w-[440px]" aria-hidden="true" />

        <div className="w-full max-w-[440px] login-reveal login-reveal-d2">
          <div className="bg-white rounded-2xl sm:rounded-3xl p-4 sm:p-6 lg:p-8 shadow-[0_18px_50px_-24px_rgba(52,22,72,0.28)] border border-[#e7dfec]">
            {/* Greeting & Heading */}
            <div className="mb-3.5 pb-2.5 lg:mb-6 lg:pb-4 border-b border-[#efe9f2] flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] lg:text-xs font-medium text-[#7b5882] mb-0.5 lg:mb-1">
                  {greeting}، خوش آمدید
                </p>
                <h2 className="text-lg sm:text-xl lg:text-2xl font-black text-[#341648] tracking-tight">
                  ورود به حساب کاربری
                </h2>
                <p className="text-[11px] lg:text-xs text-gray-500 mt-0.5 lg:mt-1.5 leading-4 lg:leading-5">
                  نام کاربری و رمز عبور اختصاصی خود را برای دسترسی به میز کار وارد کنید.
                </p>
              </div>
              {isLoggingIn && (
                <span className="font-mono tabular-nums text-sm font-black text-[#62205f] shrink-0 pt-1">
                  {toPersianDigits(loginProgress)}٪
                </span>
              )}
            </div>

            {/* Offline Banner */}
            {!isOnline && !error && (
              <div className="p-2.5 mb-2.5 lg:p-3 lg:mb-4 rounded-xl border border-amber-200 bg-amber-50 text-amber-900 text-[11px] lg:text-xs font-medium flex items-start gap-2 leading-4 lg:leading-5">
                <WifiOff className="w-4 h-4 shrink-0 text-amber-600 mt-0.5" />
                <span>
                  اینترنت دستگاه قطع است؛ کاربرانی که قبلاً با این دستگاه وارد شده‌اند، بلافاصله به‌صورت آفلاین وارد می‌شوند.
                </span>
              </div>
            )}

            {/* Error Banner */}
            {error && (
              <div
                role="alert"
                className={`p-2.5 mb-2.5 lg:p-3 lg:mb-4 rounded-xl border text-[11px] lg:text-xs font-semibold flex items-start gap-2 leading-4 lg:leading-5 ${
                  isConnectionError
                    ? 'bg-amber-50 border-amber-200 text-amber-900'
                    : 'bg-rose-50 border-rose-200 text-rose-800'
                }`}
              >
                <span className="shrink-0 text-sm leading-5">{isConnectionError ? '📡' : '⚠️'}</span>
                <span>{error}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-2.5 sm:space-y-3 lg:space-y-4">
              {/* Username Field */}
              <div>
                <label htmlFor="login-username" className="block text-xs font-bold text-[#341648] mb-1 lg:mb-1.5">
                  نام کاربری
                </label>
                <div className="relative group">
                  <input
                    id="login-username"
                    type="text"
                    autoComplete="username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    disabled={isLoggingIn}
                    placeholder="نام کاربری اختصاصی شما"
                    className="w-full min-h-[44px] lg:min-h-[48px] pl-4 pr-10 lg:pr-11 py-2 lg:py-3 bg-[#fcfafd] rounded-xl border border-[#e3d9e8] text-sm font-medium text-[#302735] placeholder:text-gray-400 focus:outline-hidden focus:bg-white focus:border-[#62205f] focus:ring-2 focus:ring-[#62205f]/15 transition-all disabled:opacity-60"
                    dir="ltr"
                  />
                  <User className="w-[18px] h-[18px] lg:w-5 lg:h-5 text-gray-400 group-focus-within:text-[#62205f] transition-colors absolute right-3 lg:right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
              </div>

              {/* Password Field */}
              <div>
                <label htmlFor="login-password" className="block text-xs font-bold text-[#341648] mb-1 lg:mb-1.5">
                  رمز عبور
                </label>
                <div className="relative group">
                  <input
                    id="login-password"
                    type={showPass ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    disabled={isLoggingIn}
                    placeholder="••••••••"
                    className="w-full min-h-[44px] lg:min-h-[48px] pl-11 pr-10 lg:pl-12 lg:pr-11 py-2 lg:py-3 bg-[#fcfafd] rounded-xl border border-[#e3d9e8] text-sm font-medium text-[#302735] placeholder:text-gray-400 focus:outline-hidden focus:bg-white focus:border-[#62205f] focus:ring-2 focus:ring-[#62205f]/15 transition-all font-mono disabled:opacity-60"
                    dir="ltr"
                  />
                  <Lock className="w-[18px] h-[18px] lg:w-5 lg:h-5 text-gray-400 group-focus-within:text-[#62205f] transition-colors absolute right-3 lg:right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <button
                    type="button"
                    onClick={() => setShowPass(!showPass)}
                    disabled={isLoggingIn}
                    aria-label={showPass ? 'مخفی کردن رمز عبور' : 'نمایش رمز عبور'}
                    className="min-w-[40px] min-h-[40px] lg:min-w-[44px] lg:min-h-[44px] flex items-center justify-center rounded-lg text-gray-400 hover:text-[#62205f] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[#62205f]/40 transition-colors absolute left-1 top-1/2 -translate-y-1/2"
                  >
                    {showPass ? <EyeOff className="w-[18px] h-[18px] lg:w-5 lg:h-5" /> : <Eye className="w-[18px] h-[18px] lg:w-5 lg:h-5" />}
                  </button>
                </div>
              </div>

              {/* Remember Username */}
              <div className="pt-0 space-y-0.5 lg:pt-0.5 lg:space-y-1">
                <label className="inline-flex items-center gap-2 text-xs font-medium text-gray-700 select-none cursor-pointer min-h-[26px] lg:min-h-[32px]">
                  <input
                    type="checkbox"
                    checked={remember}
                    onChange={(e) => setRemember(e.target.checked)}
                    disabled={isLoggingIn}
                    className="w-4 h-4 rounded accent-[#62205f] cursor-pointer"
                  />
                  ذخیره نام کاربری در این دستگاه
                </label>
                <p className="text-[10px] lg:text-[11px] text-gray-500 leading-4 lg:leading-5">
                  رمز عبور ذخیره نمی‌شود؛ پس از اولین ورود، دسترسی آفلاین با اعتبارسنجی امن محلی فعال می‌ماند.
                </p>
              </div>

              {/* Live Progress Bar with Exact Percentage & Persian Stage Description */}
              {isLoggingIn && (
                <div className="p-2.5 lg:p-3.5 rounded-2xl bg-[#fbf8fc] border border-[#e5d8ea] space-y-1.5 lg:space-y-2">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 text-[#341648] font-bold min-w-0">
                      {isSuccess ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      ) : (
                        <Loader2
                          className="w-4 h-4 animate-spin text-[#62205f] shrink-0"
                          style={{ color: accentColor }}
                        />
                      )}
                      <span className="truncate">{loginStage}</span>
                    </div>
                    <span className="font-mono tabular-nums font-black text-xs text-[#341648] shrink-0">
                      {toPersianDigits(loginProgress)}٪
                    </span>
                  </div>

                  <div className="w-full h-2.5 bg-[#ece6f0] rounded-full overflow-hidden p-0.5">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ease-out login-progress-sheen ${
                        isSuccess
                          ? 'bg-gradient-to-r from-emerald-500 via-teal-400 to-emerald-500'
                          : 'bg-gradient-to-r from-[#62205f] via-[#a64b9f] to-[#62205f]'
                      }`}
                      style={{
                        width: `${Math.max(8, loginProgress)}%`,
                        ...(isSuccess ? {} : { backgroundColor: accentColor }),
                      }}
                    />
                  </div>
                </div>
              )}

              {/* Primary Submit CTA */}
              <button
                type="submit"
                disabled={isLoggingIn || isBiometricBusy}
                className={`login-btn-sheen w-full min-h-[44px] lg:min-h-[50px] py-2.5 lg:py-3.5 px-6 rounded-xl text-white font-bold text-sm transition-all duration-200 shadow-[0_10px_24px_-10px_rgba(98,32,95,0.65)] mt-0.5 lg:mt-1 flex items-center justify-center gap-2 whitespace-nowrap focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#62205f] ${
                  isLoggingIn ? 'opacity-90 cursor-wait' : 'hover:brightness-110 active:scale-[0.98]'
                }`}
                style={{
                  backgroundColor: isSuccess ? '#059669' : accentColor,
                }}
              >
                {isSuccess ? (
                  <>
                    <CheckCircle2 className="w-5 h-5 text-white shrink-0" />
                    <span>ورود موفق! در حال انتقال به میز کار...</span>
                  </>
                ) : isLoggingIn ? (
                  <>
                    <Loader2 className="w-5 h-5 animate-spin text-white shrink-0" />
                    <span>در حال ورود ({toPersianDigits(loginProgress)}٪)...</span>
                  </>
                ) : (
                  <>
                    <ShieldCheck className="w-5 h-5 shrink-0" />
                    <span>{isOnline ? 'ورود به سامانه' : 'ورود آفلاین به سامانه'}</span>
                  </>
                )}
              </button>

              {/* Biometric Quick Login Section */}
              {biometricEnabled && biometricSupport.supported && (
                <div className="pt-2.5 mt-1 lg:pt-4 lg:mt-2 border-t border-[#f0eaf3] space-y-2 lg:space-y-2.5">
                  {enrolledProfiles.length > 0 ? (
                    <>
                      {enrolledProfiles.length > 1 && (
                        <div className="flex flex-wrap gap-1.5" role="group" aria-label="انتخاب حساب برای اثر انگشت">
                          {enrolledProfiles.map((p) => (
                            <button
                              key={p.username}
                              type="button"
                              onClick={() => setUsername(p.username)}
                              className={`min-h-[34px] lg:min-h-[36px] px-3 py-1 lg:py-1.5 rounded-lg text-xs font-bold border transition-colors whitespace-nowrap ${
                                targetBiometricProfile?.username === p.username
                                  ? 'bg-[#f6eef9] border-[#62205f]/60 text-[#341648]'
                                  : 'bg-[#faf8fb] border-[#e7dfec] text-gray-600 hover:border-[#cbb6d4]'
                              }`}
                            >
                              {p.user.name}
                            </button>
                          ))}
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleBiometricLogin()}
                        disabled={isLoggingIn || isBiometricBusy}
                        className="w-full min-h-[42px] lg:min-h-[48px] py-2 lg:py-3 px-4 rounded-xl border border-[#dfd4e5] hover:border-[#62205f] bg-[#fbf9fc] hover:bg-[#f6eff8] text-[#341648] font-bold text-xs sm:text-sm flex items-center justify-center gap-2 transition-all duration-200 active:scale-[0.98] disabled:opacity-60 whitespace-nowrap focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[#62205f]/30"
                      >
                        {isBiometricBusy ? (
                          <Loader2
                            className="w-[18px] h-[18px] lg:w-5 lg:h-5 animate-spin text-[#62205f] shrink-0"
                            style={{ color: accentColor }}
                          />
                        ) : (
                          <Fingerprint
                            className="w-[18px] h-[18px] lg:w-5 lg:h-5 text-[#62205f] shrink-0"
                            style={{ color: accentColor }}
                          />
                        )}
                        <span className="truncate">
                          {isBiometricBusy
                            ? 'در انتظار تأیید اثر انگشت...'
                            : targetBiometricProfile
                            ? `ورود سریع با اثر انگشت (${targetBiometricProfile.user.name})`
                            : 'ورود سریع با اثر انگشت'}
                        </span>
                      </button>
                    </>
                  ) : (
                    <div className="rounded-xl bg-[#fbf9fc] border border-[#eae1ef] p-2.5 lg:p-3 text-[10.5px] lg:text-[11px] text-gray-600 flex items-start gap-2 leading-4 lg:leading-5">
                      <Fingerprint
                        className="w-4 h-4 shrink-0 text-[#62205f] mt-0.5"
                        style={{ color: accentColor }}
                      />
                      <span>
                        ورود با اثر انگشت فعال است؛ پس از یک‌بار ورود با رمز عبور روی این دستگاه، دکمه اثر انگشت آماده استفاده می‌شود.
                      </span>
                    </div>
                  )}
                </div>
              )}
            </form>
          </div>

          {/* Mobile compact pillars separator */}
          <div className="lg:hidden mt-2.5 flex items-center justify-center gap-2 text-[10.5px] text-gray-500 whitespace-nowrap">
            <span>مدیریت شعب</span>
            <span aria-hidden="true" className="text-[#bd8618]">·</span>
            <span>ثبت آفلاین</span>
            <span aria-hidden="true" className="text-[#bd8618]">·</span>
            <span>تطبیق بانکی</span>
          </div>
        </div>

        {/* Quiet Footer Attribution */}
        <footer className="w-full max-w-[440px] mt-2.5 lg:mt-0 pt-0 lg:pt-2 text-center">
          <p className="text-[10px] lg:text-[10.5px] leading-4 lg:leading-5 text-gray-500">
            این نرم‌افزار با تلاش واحد مالی و حسابداری مدرسة القرآن الکریم شهرضا طراحی و توسعه یافته است؛ با هدف سامان‌دهی و تسهیل فرایندهای مالی مجموعه.
          </p>
        </footer>
      </main>
    </div>
  );
};

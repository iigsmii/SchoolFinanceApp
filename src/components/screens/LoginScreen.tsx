import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { Lock, User, Eye, EyeOff, ShieldCheck, Loader2, CheckCircle2, WifiOff, Fingerprint } from 'lucide-react';
import { toPersianDigits } from '../../utils/jalali';
import { playSuccessSound } from '../../utils/soundEffects';
import {
  detectBiometricSupport,
  listBiometricProfiles,
  type BiometricProfile,
  type BiometricSupport,
} from '../../utils/biometricAuth';

export const LoginScreen: React.FC = () => {
  const { login, loginWithBiometric, biometricEnabled, accentColor } = useApp();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [remember, setRemember] = useState(() => { try { return localStorage.getItem('schoolfinance_remember_login') === '1'; } catch { return false; } });
  const [error, setError] = useState('');
  // true when the problem is the connection/server, not the username or password
  const [isConnectionError, setIsConnectionError] = useState(false);
  const [isOnline, setIsOnline] = useState<boolean>(() => (typeof navigator !== 'undefined' ? navigator.onLine !== false : true));

  // Live percentage progress & stage feedback
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [isBiometricBusy, setIsBiometricBusy] = useState(false);
  const [loginProgress, setLoginProgress] = useState(0);
  const [loginStage, setLoginStage] = useState('');
  const [isSuccess, setIsSuccess] = useState(false);
  const [isExiting, setIsExiting] = useState(false);

  const [biometricSupport, setBiometricSupport] = useState<BiometricSupport>({ supported: false, mode: 'none', label: '' });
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

  return (
    <div
      className={`min-h-screen bg-[#f8f5f9] flex flex-col justify-center items-center px-4 py-3 sm:py-4 transition-all duration-500 ease-out ${
        isExiting ? 'opacity-0 scale-95 -translate-y-2 blur-[1px]' : 'opacity-100 scale-100 translate-y-0'
      }`}
    >
      <div className="max-w-md w-full">
        {/* Compact Header Branding */}
        <div className="text-center mb-4">
          <div className="inline-flex items-center justify-center mb-2 transition-transform duration-300 hover:scale-105">
            <img src="/app-logo.jpg" alt="لوگوی سامانه" className="w-16 h-16 rounded-2xl object-contain shadow-lg bg-white border border-[#e5dde8]" />
          </div>
          <h1 className="whitespace-nowrap text-[clamp(0.72rem,3.5vw,1.25rem)] font-extrabold tracking-tight text-[#341648] leading-relaxed">
            سامانه‌ی یکپارچه حسابداری مدارس و زیرمجموعه‌های
          </h1>
          <div className="mt-0.5 text-[1.8rem] sm:text-3xl font-black font-neyrizi leading-tight text-[#bd8618]" style={{ wordSpacing: "-0.12em", letterSpacing: "-0.035em" }}>
            مدرسة القرآن الکریم شهرضا
          </div>
        </div>

        {/* Login Box */}
        <div className="bg-white rounded-3xl p-5 sm:p-6 shadow-xl border border-[#e5dde8] mb-4">
          <div className="mb-4 pb-3 border-b border-[#e5dde8] flex items-center justify-between">
            <div>
              <h2 className="text-lg font-bold text-[#341648]">ورود به سامانه</h2>
              <p className="text-xs text-gray-500 mt-0.5">برای ورود، نام کاربری و رمز عبور اختصاصی خود را وارد کنید.</p>
            </div>
            {isLoggingIn && (
              <span className="font-mono tabular-nums text-xs font-bold px-2 py-0.5 rounded-lg bg-purple-50 text-[#62205f] border border-purple-200">
                {toPersianDigits(loginProgress)}٪
              </span>
            )}
          </div>

          {!isOnline && !error && (
            <div className="p-3 mb-4 rounded-xl border border-amber-200 bg-amber-50 text-amber-800 text-xs font-semibold flex items-center gap-2">
              <WifiOff className="w-4 h-4 shrink-0 text-amber-600" />
              <span>اینترنت دستگاه قطع است؛ کاربرانی که قبلاً با این دستگاه وارد شده‌اند، بلافاصله به‌صورت آفلاین وارد می‌شوند.</span>
            </div>
          )}

          {error && (
            <div
              className={`p-3 mb-4 rounded-xl border text-xs font-semibold flex items-center gap-2 animate-in fade-in duration-200 ${
                isConnectionError
                  ? 'bg-amber-50 border-amber-200 text-amber-800'
                  : 'bg-rose-50 border-rose-200 text-rose-700'
              }`}
            >
              <span className="shrink-0">{isConnectionError ? '📡' : '⚠️'}</span>
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-3.5">
            <div>
              <label className="block text-xs font-bold text-[#341648] mb-1.5">نام کاربری</label>
              <div className="relative">
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  disabled={isLoggingIn}
                  placeholder="نام کاربری اختصاصی شما"
                  className="w-full pl-4 pr-11 py-2.5 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-sm font-medium text-[#302735] focus:outline-hidden focus:border-[#62205f] focus:ring-2 focus:ring-[#62205f]/20 transition-all disabled:opacity-60"
                  dir="ltr"
                />
                <User className="w-5 h-5 text-gray-400 absolute right-3.5 top-3.5" />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-[#341648] mb-1.5">رمز عبور</label>
              <div className="relative">
                <input
                  type={showPass ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={isLoggingIn}
                  placeholder="••••••••"
                  className="w-full pl-11 pr-11 py-2.5 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-sm font-medium text-[#302735] focus:outline-hidden focus:border-[#62205f] focus:ring-2 focus:ring-[#62205f]/20 transition-all font-mono disabled:opacity-60"
                  dir="ltr"
                />
                <Lock className="w-5 h-5 text-gray-400 absolute right-3.5 top-3.5" />
                <button
                  type="button"
                  onClick={() => setShowPass(!showPass)}
                  disabled={isLoggingIn}
                  className="absolute left-3.5 top-3.5 text-gray-400 hover:text-gray-600 transition-colors"
                >
                  {showPass ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                </button>
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs text-gray-600 select-none">
              <input
                type="checkbox"
                checked={remember}
                onChange={(e) => setRemember(e.target.checked)}
                disabled={isLoggingIn}
                className="accent-purple-800"
              />
              ذخیره نام کاربری در این دستگاه
            </label>
            <p className="text-[10px] text-gray-500">رمز عبور ذخیره نمی‌شود. ورود آفلاین پس از اولین ورود، با اعتبارسنجی محلی انجام می‌شود.</p>

            {/* Live Progress Bar with Exact Percentage & Persian Stage Description */}
            {isLoggingIn && (
              <div className="p-3 rounded-2xl bg-[#fdfafc] border border-purple-200/90 shadow-2xs space-y-2 animate-in fade-in duration-200">
                <div className="flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2 text-[#341648] font-bold">
                    {isSuccess ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    ) : (
                      <Loader2 className="w-4 h-4 animate-spin text-[#62205f] shrink-0" style={{ color: accentColor }} />
                    )}
                    <span className="truncate">{loginStage}</span>
                  </div>
                  <span className="font-mono tabular-nums font-black text-xs text-[#341648]">
                    {toPersianDigits(loginProgress)}٪
                  </span>
                </div>

                <div className="w-full h-2.5 bg-gray-100 rounded-full overflow-hidden p-0.5 border border-gray-200">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ease-out ${
                      isSuccess
                        ? 'bg-gradient-to-r from-emerald-500 to-teal-500 shadow-xs'
                        : 'bg-gradient-to-r from-[#62205f] via-purple-600 to-indigo-600'
                    }`}
                    style={{
                      width: `${Math.max(8, loginProgress)}%`,
                      ...(isSuccess ? {} : { backgroundColor: accentColor }),
                    }}
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={isLoggingIn || isBiometricBusy}
              className={`w-full py-3.5 px-4 rounded-xl text-white font-bold text-sm transition-all shadow-md mt-2 flex items-center justify-center gap-2 ${
                isLoggingIn ? 'opacity-90 cursor-wait' : 'hover:opacity-95 active:scale-98'
              }`}
              style={{ backgroundColor: isSuccess ? '#059669' : accentColor }}
            >
              {isSuccess ? (
                <>
                  <CheckCircle2 className="w-5 h-5 text-white" />
                  <span>ورود موفق! در حال انتقال به میز کار...</span>
                </>
              ) : isLoggingIn ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin text-white" />
                  <span>در حال ورود ({toPersianDigits(loginProgress)}٪)...</span>
                </>
              ) : (
                <>
                  <ShieldCheck className="w-5 h-5" />
                  <span>{isOnline ? 'ورود به سامانه' : 'ورود آفلاین به سامانه'}</span>
                </>
              )}
            </button>

            {biometricEnabled && biometricSupport.supported && (
              <div className="pt-2 border-t border-[#f0eaf3] space-y-2">
                {enrolledProfiles.length > 0 ? (
                  <>
                    {enrolledProfiles.length > 1 && (
                      <div className="flex flex-wrap gap-1.5">
                        {enrolledProfiles.map((p) => (
                          <button
                            key={p.username}
                            type="button"
                            onClick={() => setUsername(p.username)}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors ${
                              targetBiometricProfile?.username === p.username
                                ? 'bg-purple-50 border-purple-400 text-[#341648]'
                                : 'bg-gray-50 border-gray-200 text-gray-600'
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
                      className="w-full py-3 px-4 rounded-xl border-2 border-[#e5dde8] hover:border-[#62205f] bg-[#fcfaff] text-[#341648] font-bold text-sm flex items-center justify-center gap-2 transition-all active:scale-98 disabled:opacity-60"
                    >
                      {isBiometricBusy ? (
                        <Loader2 className="w-5 h-5 animate-spin text-[#62205f]" style={{ color: accentColor }} />
                      ) : (
                        <Fingerprint className="w-5 h-5 text-[#62205f]" style={{ color: accentColor }} />
                      )}
                      <span>
                        {isBiometricBusy
                          ? 'در انتظار تأیید اثر انگشت...'
                          : targetBiometricProfile
                          ? `ورود سریع با اثر انگشت (${targetBiometricProfile.user.name})`
                          : 'ورود سریع با اثر انگشت'}
                      </span>
                    </button>
                  </>
                ) : (
                  <div className="rounded-xl bg-[#fcfaff] border border-[#e5dde8] p-2.5 text-[11px] text-gray-600 flex items-center gap-2">
                    <Fingerprint className="w-4 h-4 shrink-0 text-[#62205f]" style={{ color: accentColor }} />
                    <span>
                      ورود با اثر انگشت فعال است؛ پس از یک‌بار ورود با رمز عبور روی این دستگاه، دکمه اثر انگشت آماده استفاده می‌شود.
                    </span>
                  </div>
                )}
              </div>
            )}
          </form>
        </div>

        <p className="mx-auto max-w-sm px-3 text-center text-[9px] leading-4 text-gray-500/90">
          این نرم‌افزار با تلاش واحد مالی و حسابداری مدرسة القرآن الکریم شهرضا طراحی و توسعه یافته است؛ با هدف سامان‌دهی و تسهیل فرایندهای مالی مجموعه.
        </p>
      </div>
    </div>
  );
};

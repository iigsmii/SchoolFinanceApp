import React, { useEffect, useState } from 'react';
import { useApp, useSyncProgress } from '../../context/AppContext';
import { Header } from '../Header';
import {
  Palette,
  Type,
  FileSpreadsheet,
  LogOut,
  RefreshCw,
  Check,
  ExternalLink,
  AlertCircle,
  Database,
  Users,
  CreditCard,
  Receipt,
  Fingerprint,
  Trash2,
  Minus,
  Plus,
  Download,
  User as UserIcon,
  ChevronDown,
} from 'lucide-react';
import { DEFAULT_SPREADSHEET_ID, postToAppsScript } from '../../services/googleSheets';
import { toPersianDigits } from '../../utils/jalali';
import packageJson from '../../../package.json';
import { UpdateOverlay, UpdateInfo, resolveAvailableUpdate } from '../AppUpdatePrompt';
import {
  DEFAULT_DELTA_BASE_URL,
  DEFAULT_DELTA_MANIFEST_URL,
  formatShortUpdateNotes,
  MAX_SHORT_NOTES_LENGTH,
} from '../../utils/deltaUpdate';
import { BackgroundAlertsCard } from '../BackgroundAlertsCard';
import {
  detectBiometricSupport,
  enrollBiometricUser,
  hasBiometricEnrollment,
  listBiometricProfiles,
  removeBiometricEnrollment,
  type BiometricProfile,
  type BiometricSupport,
} from '../../utils/biometricAuth';

const THEME_NAMES = [
  { name: 'بنفش سلطنتی', color: '#62205f' },
  { name: 'آبی کلاسیک', color: '#3f51b5' },
  { name: 'بنفش ارغوانی', color: '#7b3082' },
  { name: 'نارنجی کهربایی', color: '#a85213' },
  { name: 'سبز زمردی', color: '#2c6c4b' },
  { name: 'فیروزه‌ای تیره', color: '#146a67' },
];

export const SettingsScreen: React.FC<{ googleOnly?: boolean }> = ({ googleOnly = false }) => {
  const {
    themeIndex,
    setThemeIndex,
    fontScale,
    setFontScale,
    logout,
    accentColor,
    currentUser,
    spreadsheetId,
    setSpreadsheetId,
    webAppUrl,
    setWebAppUrl,
    syncStatus,
    syncError,
    lastSyncTime,
    syncWithGoogleSheets,
    syncStats,
    biometricEnabled,
    setBiometricEnabled,
  } = useApp();
  const { syncProgress, syncStageText } = useSyncProgress();

  const isSenior = currentUser?.role === 'senior' || currentUser?.role === 'admin';
  const [updateMsg, setUpdateMsg] = useState<string | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [inputSheetId, setInputSheetId] = useState(spreadsheetId);
  const [inputWebAppUrl, setInputWebAppUrl] = useState(webAppUrl);
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);
  const [releaseEnabled, setReleaseEnabled] = useState(false);
  const [releaseVersion, setReleaseVersion] = useState(String(packageJson.version || '2.16.0'));
  const [releaseApkUrl, setReleaseApkUrl] = useState(
    'https://github.com/iigsmii/SchoolFinanceApp/releases/latest/download/SchoolFinanceApp-latest.apk'
  );
  const [releaseNotes, setReleaseNotes] = useState('');
  const [releaseForce, setReleaseForce] = useState(false);
  const [deltaEnabled, setDeltaEnabled] = useState(true);
  const [deltaManifestUrl, setDeltaManifestUrl] = useState(DEFAULT_DELTA_MANIFEST_URL);
  const [deltaBaseUrl, setDeltaBaseUrl] = useState(DEFAULT_DELTA_BASE_URL);
  const [manualUpdate, setManualUpdate] = useState<UpdateInfo | null>(null);
  const [manualLocalVersion, setManualLocalVersion] = useState(String(packageJson.version || '0.0.0'));
  const [releaseBusy, setReleaseBusy] = useState(false);
  const [notesBusy, setNotesBusy] = useState(false);

  const [biometricSupport, setBiometricSupport] = useState<BiometricSupport>({
    supported: false,
    mode: 'none',
    label: '',
  });
  const [biometricProfiles, setBiometricProfiles] = useState<BiometricProfile[]>(() => listBiometricProfiles());
  const [biometricBusy, setBiometricBusy] = useState(false);
  const [biometricMsg, setBiometricMsg] = useState<{ text: string; type: 'success' | 'error' } | null>(null);

  useEffect(() => {
    let cancelled = false;
    void detectBiometricSupport().then((s) => {
      if (!cancelled) setBiometricSupport(s);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const currentUserEnrolled = currentUser ? hasBiometricEnrollment(currentUser.username) : false;

  const handleToggleBiometric = () => {
    const next = !biometricEnabled;
    setBiometricEnabled(next);
    setBiometricMsg({
      text: next ? 'ورود با اثر انگشت در صفحه ورود فعال شد.' : 'ورود با اثر انگشت غیرفعال شد.',
      type: 'success',
    });
  };

  const handleEnrollCurrentUser = async () => {
    if (!currentUser || biometricBusy) return;
    setBiometricBusy(true);
    setBiometricMsg(null);
    try {
      const res = await enrollBiometricUser(currentUser);
      setBiometricProfiles(listBiometricProfiles());
      if (res.ok) {
        if (!biometricEnabled) setBiometricEnabled(true);
        setBiometricMsg({
          text: `اثر انگشت برای حساب «${currentUser.name}» روی این دستگاه ثبت و تأیید شد.`,
          type: 'success',
        });
      } else {
        setBiometricMsg({ text: res.error, type: 'error' });
      }
    } finally {
      setBiometricBusy(false);
    }
  };

  const handleClearBiometrics = () => {
    removeBiometricEnrollment();
    setBiometricProfiles(listBiometricProfiles());
    setBiometricMsg({ text: 'اثر انگشت‌های ذخیره‌شده روی این دستگاه پاک شدند.', type: 'success' });
  };

  const handleReleaseVersionChange = (value: string) => {
    setReleaseVersion(value);
    const version = value.trim();
    const isRepoReleaseLink = /^https:\/\/github\.com\/iigsmii\/SchoolFinanceApp\/releases\//i.test(
      releaseApkUrl.trim()
    );
    if (/^\d+\.\d+\.\d+$/.test(version) && (!releaseApkUrl.trim() || isRepoReleaseLink)) {
      setReleaseApkUrl(
        `https://github.com/iigsmii/SchoolFinanceApp/releases/download/v${version}/SchoolFinanceApp-${version}-release.apk`
      );
    }
  };

  useEffect(() => {
    if (!googleOnly || !isSenior) return;
    let cancelled = false;
    postToAppsScript({ action: 'app_version' }, webAppUrl)
      .then((result: any) => {
        if (cancelled || !result?.success) return;
        setReleaseEnabled(Boolean(result.release_enabled));
        if (result.version) setReleaseVersion(String(result.version));
        if (result.apk_url) setReleaseApkUrl(String(result.apk_url));
        if (result.notes !== undefined) setReleaseNotes(formatShortUpdateNotes(String(result.notes || '')));
        setReleaseForce(result.force_update === true);
        setDeltaEnabled(result.delta_enabled !== false);
        if (result.delta_manifest_url) setDeltaManifestUrl(String(result.delta_manifest_url));
        if (result.delta_base_url) setDeltaBaseUrl(String(result.delta_base_url));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [googleOnly, isSenior, webAppUrl]);

  const saveShortNotesOnly = async () => {
    setNotesBusy(true);
    setSaveFeedback(null);
    const cleaned = formatShortUpdateNotes(releaseNotes);
    try {
      const result: any = await postToAppsScript(
        { action: 'update_settings', notes_only: true, notes: cleaned },
        webAppUrl
      );
      if (!result?.success) {
        throw new Error(result?.error || result?.message || 'ذخیره خلاصه تغییرات انجام نشد.');
      }
      setReleaseNotes(formatShortUpdateNotes(result.notes ?? cleaned));
      setSaveFeedback('خلاصه تغییرات نسخه ذخیره شد.');
    } catch (error: any) {
      setSaveFeedback(error?.message || 'ذخیره خلاصه تغییرات ناموفق بود.');
    } finally {
      setNotesBusy(false);
    }
  };

  const saveReleaseSettings = async (enabled: boolean) => {
    if (enabled && !/^\d+\.\d+\.\d+/.test(releaseVersion.trim())) {
      setSaveFeedback('شماره نسخه معتبر (مانند 2.25.0) وارد کنید.');
      return;
    }
    if (
      enabled &&
      !deltaEnabled &&
      (!/^https:\/\//i.test(releaseApkUrl.trim()) ||
        !/\.apk(?:$|[?#])/i.test(releaseApkUrl.trim()))
    ) {
      setSaveFeedback('شماره نسخه و لینک مستقیم APK معتبر را وارد کنید.');
      return;
    }
    if (deltaEnabled && !/^https:\/\//i.test(deltaManifestUrl.trim())) {
      setSaveFeedback('نشانی فایل manifest باید امن (HTTPS) باشد.');
      return;
    }
    if (deltaEnabled && !/^https:\/\//i.test(deltaBaseUrl.trim())) {
      setSaveFeedback('نشانی پایه فایل‌های آپدیت باید امن (HTTPS) باشد.');
      return;
    }
    setReleaseBusy(true);
    try {
      const cleanedNotes = formatShortUpdateNotes(releaseNotes);
      const result: any = await postToAppsScript(
        {
          action: 'update_settings',
          version: releaseVersion.trim(),
          apk_url: releaseApkUrl.trim(),
          notes: cleanedNotes,
          force_update: releaseForce,
          release_enabled: enabled,
          delta_enabled: deltaEnabled,
          delta_manifest_url: deltaManifestUrl.trim(),
          delta_base_url: deltaBaseUrl.trim().replace(/\/+$/, ''),
        },
        webAppUrl
      );
      if (!result?.success) throw new Error(result?.error || result?.message || 'ذخیره تنظیمات انتشار انجام نشد.');
      setReleaseEnabled(enabled);
      setReleaseNotes(formatShortUpdateNotes(result.notes ?? cleanedNotes));
      setSaveFeedback(enabled ? 'انتشار بروزرسانی برای مدیران فعال شد.' : 'انتشار بروزرسانی غیرفعال شد.');
    } catch (error: any) {
      setSaveFeedback(error?.message || 'ذخیره تنظیمات انتشار ناموفق بود.');
    } finally {
      setReleaseBusy(false);
    }
  };

  const handleCheckUpdate = async () => {
    setCheckingUpdate(true);
    setUpdateMsg(null);
    try {
      const res = await resolveAvailableUpdate(webAppUrl);
      setManualLocalVersion(res.localVersion);
      if (!res.update) {
        setUpdateMsg(
          res.reason || 'برنامه شما به‌روز است؛ نسخه فعلی ' + toPersianDigits(res.localVersion)
        );
        return;
      }
      setManualUpdate(res.update);
    } catch (_) {
      setUpdateMsg('ارتباط با سرور بروزرسانی برقرار نشد؛ لطفاً بعداً دوباره امتحان کنید.');
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleSaveSheetId = () => {
    const clean = inputSheetId.trim();
    if (!clean) return;
    setSpreadsheetId(clean);
    setSaveFeedback('شناسه گوگل شیت با موفقیت ذخیره شد.');
    setTimeout(() => setSaveFeedback(null), 3000);
  };

  const handleSaveWebAppUrl = () => {
    const clean = inputWebAppUrl.trim();
    setWebAppUrl(clean);
    setSaveFeedback('نشانی وب‌اپ گوگل ذخیره شد.');
    setTimeout(() => setSaveFeedback(null), 3000);
  };

  const handleResetDefaultSheet = () => {
    setInputSheetId(DEFAULT_SPREADSHEET_ID);
    setSpreadsheetId(DEFAULT_SPREADSHEET_ID);
    setSaveFeedback('شناسه شیت به شناسه اصلی سامانه بازگردانده شد.');
    setTimeout(() => setSaveFeedback(null), 3000);
  };

  const handleManualSync = async () => {
    await syncWithGoogleSheets(inputSheetId);
  };

  const appVersion = String(packageJson.version || '2.16.0');
  const roleLabel = isSenior ? 'مدیریت ارشد مجموعه' : currentUser?.school_name || 'مدیر مرکز آموزشی';

  return (
    <div className="min-h-screen pb-12" style={{ backgroundColor: 'var(--app-page-bg, #f8f5f9)' }} dir="rtl">
      <Header title={googleOnly ? 'تنظیمات اتصال و همگام‌سازی' : 'تنظیمات سامانه'} />

      <main className="max-w-3xl mx-auto px-3 sm:px-4 py-5 space-y-4">
        {!googleOnly && (
          <>
            {/* Compact User Profile Card */}
            {currentUser && (
              <section
                className="bg-white rounded-2xl p-4 sm:p-5 flex items-center justify-between gap-3"
                style={{ borderWidth: 1, borderColor: 'var(--app-accent-border, #e5dde8)' }}
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div
                    className="w-12 h-12 rounded-2xl text-white flex items-center justify-center shrink-0 font-black text-base shadow-xs"
                    style={{ backgroundColor: accentColor }}
                  >
                    <UserIcon className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-sm sm:text-base font-black text-[#341648]">
                      {currentUser.name}
                    </h2>
                    <p className="text-xs text-gray-500 mt-0.5">{roleLabel}</p>
                  </div>
                </div>
                <div
                  className="px-2.5 py-1 rounded-lg text-[11px] font-bold tabular-nums shrink-0"
                  style={{
                    backgroundColor: 'var(--app-accent-soft, #f6f1f8)',
                    borderWidth: 1,
                    borderColor: 'var(--app-accent-border, #e5dde8)',
                    color: accentColor,
                  }}
                >
                  نسخه {toPersianDigits(appVersion)}
                </div>
              </section>
            )}

            <BackgroundAlertsCard />

            {/* Biometric Security Card */}
            <section
              className="bg-white rounded-2xl p-4 sm:p-5 space-y-4"
              style={{ borderWidth: 1, borderColor: 'var(--app-accent-border, #e5dde8)' }}
            >
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <div
                    className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                    style={{ backgroundColor: 'var(--app-accent-soft, #f6f1f8)', color: accentColor }}
                  >
                    <Fingerprint className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm font-black text-[#341648]">ورود با اثر انگشت</h3>
                    <p className="text-xs text-gray-500 mt-0.5 leading-relaxed">
                      {biometricSupport.supported
                        ? `سنسور فعال: ${biometricSupport.label}`
                        : 'حسگر بیومتریک در این محیط در دسترس نیست یا فعال نشده است.'}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={biometricEnabled}
                  aria-label="تغییر وضعیت ورود با اثر انگشت"
                  onClick={handleToggleBiometric}
                  className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors ${
                    biometricEnabled
                      ? 'bg-emerald-600 border-emerald-600'
                      : 'bg-gray-200 border-gray-300'
                  }`}
                >
                  <span
                    className={`inline-block h-5 w-5 rounded-full bg-white shadow-xs transition-transform ${
                      biometricEnabled ? '-translate-x-6' : '-translate-x-1'
                    }`}
                  />
                </button>
              </div>

              {biometricEnabled && biometricSupport.supported && currentUser && (
                <div className="pt-3.5 border-t border-[#f0e9f2] space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-gray-600">وضعیت اثر انگشت حساب شما:</span>
                    <span
                      className={`px-2.5 py-1 rounded-lg font-bold ${
                        currentUserEnrolled
                          ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                          : 'bg-amber-50 text-amber-800 border border-amber-200'
                      }`}
                    >
                      {currentUserEnrolled ? 'ثبت و آماده استفاده' : 'هنوز روی دستگاه ثبت نشده'}
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void handleEnrollCurrentUser()}
                      disabled={biometricBusy}
                      className="flex-1 min-w-[180px] min-h-[42px] px-4 py-2 rounded-xl text-white text-xs font-bold flex items-center justify-center gap-2 transition-opacity hover:opacity-95 active:scale-[0.98] disabled:opacity-60"
                      style={{ backgroundColor: accentColor }}
                    >
                      <Fingerprint className="w-4 h-4 shrink-0" />
                      <span>
                        {biometricBusy
                          ? 'در انتظار تأیید حسگر...'
                          : currentUserEnrolled
                          ? 'بروزرسانی اثر انگشت ثبت‌شده'
                          : 'ثبت اثر انگشت برای ورود سریع'}
                      </span>
                    </button>

                    {biometricProfiles.length > 0 && (
                      <button
                        type="button"
                        onClick={handleClearBiometrics}
                        className="min-h-[42px] px-3.5 py-2 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold flex items-center gap-1.5 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>حذف از دستگاه</span>
                      </button>
                    )}
                  </div>
                </div>
              )}

              {biometricMsg && (
                <div
                  className={`p-3 rounded-xl text-xs font-semibold border ${
                    biometricMsg.type === 'success'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-rose-50 border-rose-200 text-rose-800'
                  }`}
                >
                  {biometricMsg.text}
                </div>
              )}
            </section>

            {/* Appearance & Typography Section */}
            <section className="bg-white rounded-2xl border border-[#e5dde8] overflow-hidden">
              {/* Theme Picker */}
              <div className="p-4 sm:p-5 space-y-3.5">
                <div className="flex items-center gap-2.5">
                  <div
                    className="w-9 h-9 rounded-xl bg-[#f6f1f8] flex items-center justify-center shrink-0"
                    style={{ color: accentColor }}
                  >
                    <Palette className="w-4.5 h-4.5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-black text-[#341648]">رنگ و تم محیط کاربری</h3>
                    <p className="text-[11px] text-gray-500">انتخاب رنگ اصلی دکمه‌ها و نوارهای برنامه</p>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  {THEME_NAMES.map((t, idx) => {
                    const active = themeIndex === idx;
                    return (
                      <button
                        key={t.name}
                        type="button"
                        onClick={() => setThemeIndex(idx)}
                        className={`min-h-[44px] px-3 py-2.5 rounded-xl border text-xs font-bold flex items-center justify-between gap-2 transition-all text-right ${
                          active
                            ? 'border-[#341648] bg-[#fcfaff] shadow-xs'
                            : 'border-[#e5dde8] hover:border-gray-300 bg-white text-gray-700'
                        }`}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-4 h-4 rounded-md shrink-0 border border-black/10"
                            style={{ backgroundColor: t.color }}
                          />
                          <span className="truncate">{t.name}</span>
                        </span>
                        {active && <Check className="w-3.5 h-3.5 text-[#341648] shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Font Scale Divider */}
              <div className="border-t border-[#f0e9f2] p-4 sm:p-5 space-y-3.5">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <div
                      className="w-9 h-9 rounded-xl bg-[#f6f1f8] flex items-center justify-center shrink-0"
                      style={{ color: accentColor }}
                    >
                      <Type className="w-4.5 h-4.5" />
                    </div>
                    <div>
                      <h3 className="text-sm font-black text-[#341648]">اندازه قلم و نوشته‌ها</h3>
                      <p className="text-[11px] text-gray-500">تنظیم خوانایی متن‌ها در تمام صفحات</p>
                    </div>
                  </div>
                  <span className="text-xs font-black text-[#341648] bg-[#f6f1f8] border border-[#e5dde8] px-2.5 py-1 rounded-lg tabular-nums">
                    {toPersianDigits(Math.round(fontScale * 100))}٪
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setFontScale(fontScale - 0.05)}
                    className="min-h-[44px] rounded-xl border border-[#e5dde8] hover:border-[#62205f] bg-[#fcfaff] text-xs font-bold text-[#341648] flex items-center justify-center gap-1.5 active:scale-[0.98] transition-all"
                  >
                    <Minus className="w-4 h-4" />
                    <span>کوچک‌تر</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setFontScale(1)}
                    className={`min-h-[44px] rounded-xl border text-xs font-bold transition-colors ${
                      Math.round(fontScale * 100) === 100
                        ? 'border-[#62205f] bg-purple-50 text-[#62205f]'
                        : 'border-[#e5dde8] bg-white text-gray-600 hover:bg-gray-50'
                    }`}
                  >
                    پیش‌فرض (۱۰۰٪)
                  </button>

                  <button
                    type="button"
                    onClick={() => setFontScale(fontScale + 0.05)}
                    className="min-h-[44px] rounded-xl border border-[#e5dde8] hover:border-[#62205f] bg-[#fcfaff] text-xs font-bold text-[#341648] flex items-center justify-center gap-1.5 active:scale-[0.98] transition-all"
                  >
                    <Plus className="w-4 h-4" />
                    <span>بزرگ‌تر</span>
                  </button>
                </div>

                <div className="rounded-xl bg-[#faf7fb] border border-[#eee6f0] px-3.5 py-2.5 text-gray-600 leading-relaxed">
                  <span style={{ fontSize: `${12 * fontScale}px` }}>
                    پیش‌نمایش متن: ثبت دریافت شهریه و هزینه‌های مراکز آموزشی مدرسة القرآن
                  </span>
                </div>
              </div>
            </section>

            {/* Software Update Checker */}
            <section className="bg-white rounded-2xl p-4 sm:p-5 border border-[#e5dde8] space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div
                    className="w-9 h-9 rounded-xl bg-[#f6f1f8] flex items-center justify-center shrink-0"
                    style={{ color: accentColor }}
                  >
                    <Download className="w-4.5 h-4.5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-black text-[#341648]">بروزرسانی برنامه</h3>
                    <p className="text-[11px] text-gray-500 tabular-nums">
                      نسخه نصب‌شده روی دستگاه: {toPersianDigits(appVersion)}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleCheckUpdate}
                  disabled={checkingUpdate}
                  className="min-h-[42px] px-4 py-2 rounded-xl border border-[#e5dde8] hover:border-[#62205f] bg-[#fcfaff] hover:bg-purple-50/50 text-xs font-bold text-[#341648] flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
                >
                  <RefreshCw className={`w-4 h-4 ${checkingUpdate ? 'animate-spin' : ''}`} />
                  <span>{checkingUpdate ? 'در حال بررسی...' : 'بررسی نسخه جدید'}</span>
                </button>
              </div>

              {updateMsg && (
                <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 text-blue-900 text-xs leading-6 font-medium">
                  {updateMsg}
                </div>
              )}
            </section>

            {/* Sign Out CTA */}
            <button
              type="button"
              onClick={logout}
              className="w-full min-h-[48px] py-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 hover:bg-rose-100 font-bold text-sm flex items-center justify-center gap-2 active:scale-[0.98] transition-all"
            >
              <LogOut className="w-4.5 h-4.5" />
              <span>خروج از حساب کاربری</span>
            </button>
          </>
        )}

        {googleOnly && isSenior && (
          <>
            {/* Unified Google Sheets Sync & Config */}
            <section className="bg-white rounded-2xl p-4 sm:p-6 border border-[#e5dde8] space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#f0e9f2] pb-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
                    <Database className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-black text-[#341648]">همگام‌سازی و پایگاه داده Google Sheets</h3>
                    <p className="text-xs text-gray-500 mt-0.5">
                      {lastSyncTime
                        ? `آخرین همگام‌سازی موفق: ${lastSyncTime}`
                        : 'داده‌ها هنوز از شیت بارگذاری نشده‌اند.'}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleManualSync}
                  disabled={syncStatus === 'syncing'}
                  className="w-full sm:w-auto min-h-[42px] px-4 py-2 text-white font-bold text-xs rounded-xl shadow-xs active:scale-[0.98] transition-all flex items-center justify-center gap-2 disabled:opacity-60"
                  style={{ backgroundColor: accentColor }}
                >
                  <RefreshCw className={`w-4 h-4 ${syncStatus === 'syncing' ? 'animate-spin' : ''}`} />
                  <span className="tabular-nums">
                    {syncStatus === 'syncing'
                      ? `در حال همگام‌سازی (${toPersianDigits(syncProgress)}٪)...`
                      : 'همگام‌سازی کامل با شیت'}
                  </span>
                </button>
              </div>

              {syncStatus === 'syncing' && (
                <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl space-y-2">
                  <div className="flex items-center justify-between text-xs text-amber-900 font-bold">
                    <div className="flex items-center gap-2">
                      <RefreshCw className="w-3.5 h-3.5 animate-spin text-amber-600 shrink-0" />
                      <span>{syncStageText || 'ارسال و دریافت اطلاعات از گوگل شیت...'}</span>
                    </div>
                    <span className="font-mono tabular-nums text-xs font-black">
                      {toPersianDigits(syncProgress)}٪
                    </span>
                  </div>
                  <div className="w-full h-1.5 bg-amber-200/70 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-amber-600 transition-all duration-300 ease-out rounded-full"
                      style={{ width: `${Math.max(6, syncProgress)}%` }}
                    />
                  </div>
                </div>
              )}

              {syncError && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 text-xs font-semibold flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>{syncError}</span>
                </div>
              )}

              {syncStats && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div className="bg-[#fcfaff] p-3 rounded-xl border border-[#e5dde8] text-center">
                    <div className="text-gray-500 text-[11px] flex items-center justify-center gap-1">
                      <Users className="w-3.5 h-3.5 text-indigo-500" />
                      <span>دانش‌آموزان</span>
                    </div>
                    <div className="text-base font-black text-[#341648] mt-1 tabular-nums">
                      {toPersianDigits(syncStats.studentsCount)}
                    </div>
                  </div>

                  <div className="bg-[#fcfaff] p-3 rounded-xl border border-[#e5dde8] text-center">
                    <div className="text-gray-500 text-[11px] flex items-center justify-center gap-1">
                      <CreditCard className="w-3.5 h-3.5 text-emerald-500" />
                      <span>تراکنش‌ها</span>
                    </div>
                    <div className="text-base font-black text-[#341648] mt-1 tabular-nums">
                      {toPersianDigits(syncStats.transactionsCount)}
                    </div>
                  </div>

                  <div className="bg-[#fcfaff] p-3 rounded-xl border border-[#e5dde8] text-center">
                    <div className="text-gray-500 text-[11px] flex items-center justify-center gap-1">
                      <Receipt className="w-3.5 h-3.5 text-amber-500" />
                      <span>چک‌ها</span>
                    </div>
                    <div className="text-base font-black text-[#341648] mt-1 tabular-nums">
                      {toPersianDigits(syncStats.chequesCount)}
                    </div>
                  </div>

                  <div className="bg-[#fcfaff] p-3 rounded-xl border border-[#e5dde8] text-center">
                    <div className="text-gray-500 text-[11px] flex items-center justify-center gap-1">
                      <FileSpreadsheet className="w-3.5 h-3.5 text-rose-500" />
                      <span>هزینه‌ها</span>
                    </div>
                    <div className="text-base font-black text-[#341648] mt-1 tabular-nums">
                      {toPersianDigits(syncStats.expensesCount)}
                    </div>
                  </div>
                </div>
              )}

              {/* Spreadsheet ID configuration */}
              <div className="space-y-2.5 pt-2 border-t border-[#f0e9f2]">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-bold text-[#341648]">شناسه فایل Google Sheet:</label>
                  <button
                    type="button"
                    onClick={handleResetDefaultSheet}
                    className="text-[11px] text-[#62205f] hover:underline font-bold"
                  >
                    بازنشانی به شناسه پیش‌فرض
                  </button>
                </div>

                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={inputSheetId}
                    onChange={(e) => setInputSheetId(e.target.value)}
                    placeholder="1bFTL1edC-btgjp2KvvkwIM5WaJnycVFylTmFQQFRixk"
                    className="grow px-3.5 py-2.5 bg-[#fcfaff] rounded-xl border border-[#e5dde8] text-xs font-mono text-[#302735] focus:outline-hidden focus:border-[#62205f]"
                    dir="ltr"
                  />
                  <button
                    type="button"
                    onClick={handleSaveSheetId}
                    className="min-h-[40px] px-4 py-2 bg-gray-100 hover:bg-gray-200 text-gray-800 text-xs font-bold rounded-xl border border-gray-300 transition-colors shrink-0"
                  >
                    ذخیره شناسه
                  </button>
                  <a
                    href={`https://docs.google.com/spreadsheets/d/${inputSheetId.trim()}`}
                    target="_blank"
                    rel="noreferrer"
                    className="min-h-[40px] px-4 py-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-bold rounded-xl border border-emerald-200 transition-colors shrink-0 flex items-center justify-center gap-1.5"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>باز کردن شیت</span>
                  </a>
                </div>
              </div>

              {/* Advanced Apps Script Endpoint */}
              <details className="pt-2 border-t border-[#f0e9f2] text-xs text-gray-600 group">
                <summary className="font-bold text-[#341648] cursor-pointer hover:text-[#62205f] flex items-center justify-between select-none py-1">
                  <span>تنظیمات نشانی Google Apps Script Web App</span>
                  <ChevronDown className="w-4 h-4 text-gray-400 group-open:rotate-180 transition-transform" />
                </summary>
                <div className="mt-3 p-3.5 bg-[#fcfaff] rounded-xl border border-[#e5dde8] space-y-2.5">
                  <p className="text-[11px] text-gray-500 leading-relaxed">
                    در صورت انتشار نسخه شخصی Apps Script، نشانی /exec را در کادر زیر وارد و ذخیره کنید:
                  </p>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={inputWebAppUrl}
                      onChange={(e) => setInputWebAppUrl(e.target.value)}
                      placeholder="https://script.google.com/macros/s/.../exec"
                      className="grow px-3 py-2 bg-white rounded-xl border border-[#e5dde8] text-xs font-mono"
                      dir="ltr"
                    />
                    <button
                      type="button"
                      onClick={handleSaveWebAppUrl}
                      className="min-h-[40px] px-4 py-2 bg-[#62205f] text-white rounded-xl text-xs font-bold"
                      style={{ backgroundColor: accentColor }}
                    >
                      ذخیره نشانی
                    </button>
                  </div>
                </div>
              </details>

              {saveFeedback && (
                <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-800 text-xs font-semibold flex items-center gap-2">
                  <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>{saveFeedback}</span>
                </div>
              )}
            </section>

            {/* App Release Manager */}
            <section className="bg-white rounded-2xl p-4 sm:p-6 border border-[#e5dde8] space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-sm font-black text-[#341648]">مدیریت انتشار بروزرسانی</h3>
                  <p className="text-xs text-gray-500 mt-1 leading-relaxed">
                    نسخه‌های جدید پس از فعال‌سازی در این بخش به سایر مدیران نمایش داده می‌شوند.
                  </p>
                </div>
                <span
                  className={`text-xs font-bold px-2.5 py-1 rounded-lg border shrink-0 ${
                    releaseEnabled
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      : 'bg-gray-100 text-gray-600 border-gray-200'
                  }`}
                >
                  {releaseEnabled ? 'انتشار فعال' : 'متوقف'}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="text-xs font-bold text-gray-600 space-y-1 block">
                  <span>شماره نسخه</span>
                  <input
                    value={releaseVersion}
                    onChange={(e) => handleReleaseVersionChange(e.target.value)}
                    placeholder="2.24.0"
                    dir="ltr"
                    className="w-full rounded-xl border border-[#e5dde8] bg-[#fcfaff] px-3 py-2.5 text-sm font-mono"
                  />
                </label>
                <label className="text-xs font-bold text-gray-600 space-y-1 block">
                  <span>لینک مستقیم APK</span>
                  <input
                    value={releaseApkUrl}
                    onChange={(e) => setReleaseApkUrl(e.target.value)}
                    placeholder="https://.../SchoolFinanceApp-latest.apk"
                    dir="ltr"
                    className="w-full rounded-xl border border-[#e5dde8] bg-[#fcfaff] px-3 py-2.5 text-xs font-mono"
                  />
                </label>
              </div>

              <fieldset className="space-y-2">
                <legend className="text-xs font-bold text-gray-600">نوع بروزرسانی</legend>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setReleaseForce(false)}
                    aria-pressed={!releaseForce}
                    className={`rounded-xl border px-3 py-2.5 text-xs font-bold ${
                      !releaseForce ? 'border-[#62205f] bg-purple-50 text-[#341648]' : 'border-[#e5dde8] text-gray-600'
                    }`}
                  >
                    اختیاری
                    <span className="block font-normal text-[11px] text-gray-500 mt-0.5">کاربر می‌تواند رد کند</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setReleaseForce(true)}
                    aria-pressed={releaseForce}
                    className={`rounded-xl border px-3 py-2.5 text-xs font-bold ${
                      releaseForce ? 'border-rose-500 bg-rose-50 text-rose-800' : 'border-[#e5dde8] text-gray-600'
                    }`}
                  >
                    اجباری
                    <span className="block font-normal text-[11px] text-gray-500 mt-0.5">نیاز به نصب فوری</span>
                  </button>
                </div>
              </fieldset>

              <fieldset className="space-y-2">
                <legend className="text-xs font-bold text-gray-600">روش دریافت بروزرسانی</legend>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setDeltaEnabled(true)}
                    aria-pressed={deltaEnabled}
                    className={`rounded-xl border px-3 py-2.5 text-xs font-bold ${
                      deltaEnabled ? 'border-emerald-600 bg-emerald-50 text-emerald-900' : 'border-[#e5dde8] text-gray-600'
                    }`}
                  >
                    فقط تغییرات جدید
                    <span className="block font-normal text-[11px] text-gray-500 mt-0.5">کم‌حجم و سریع (پیشنهادی)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeltaEnabled(false)}
                    aria-pressed={!deltaEnabled}
                    className={`rounded-xl border px-3 py-2.5 text-xs font-bold ${
                      !deltaEnabled ? 'border-[#62205f] bg-purple-50 text-[#341648]' : 'border-[#e5dde8] text-gray-600'
                    }`}
                  >
                    فایل کامل APK
                    <span className="block font-normal text-[11px] text-gray-500 mt-0.5">برای تغییرات پایه‌ای</span>
                  </button>
                </div>
              </fieldset>

              {deltaEnabled && (
                <details className="rounded-xl border border-[#e5dde8] bg-[#fcfaff] p-3">
                  <summary className="text-xs font-bold text-[#341648] cursor-pointer">
                    تنظیمات پیشرفته نشانی فایل‌های تغییرات
                  </summary>
                  <div className="mt-3 space-y-2.5">
                    <label className="text-[11px] font-bold text-gray-600 space-y-1 block">
                      <span>نشانی delta-manifest.json</span>
                      <input
                        value={deltaManifestUrl}
                        onChange={(e) => setDeltaManifestUrl(e.target.value)}
                        dir="ltr"
                        className="w-full rounded-lg border border-[#e5dde8] bg-white px-2.5 py-2 text-[11px] font-mono"
                      />
                    </label>
                    <label className="text-[11px] font-bold text-gray-600 space-y-1 block">
                      <span>نشانی پایه فایل‌های وب (ota-web)</span>
                      <input
                        value={deltaBaseUrl}
                        onChange={(e) => setDeltaBaseUrl(e.target.value)}
                        dir="ltr"
                        className="w-full rounded-lg border border-[#e5dde8] bg-white px-2.5 py-2 text-[11px] font-mono"
                      />
                    </label>
                  </div>
                </details>
              )}

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="release-short-notes" className="text-xs font-bold text-gray-600">
                    خلاصه کوتاه تغییرات نسخه
                  </label>
                  <span className="text-[11px] text-gray-500">
                    {toPersianDigits(releaseNotes.length)} / {toPersianDigits(MAX_SHORT_NOTES_LENGTH)} نویسه
                  </span>
                </div>
                <textarea
                  id="release-short-notes"
                  value={releaseNotes}
                  maxLength={MAX_SHORT_NOTES_LENGTH}
                  onChange={(e) => setReleaseNotes(e.target.value)}
                  rows={3}
                  className="w-full rounded-xl border border-[#e5dde8] bg-[#fcfaff] px-3 py-2.5 text-sm leading-6"
                  placeholder="• افزایش سرعت اسکن رسید&#10;• بهبود تطبیق بانک"
                />
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <p className="text-[11px] text-gray-500">
                    حداکثر ۴ خط کوتاه؛ این متن هنگام اعلان آپدیت به مدیران نمایش داده می‌شود.
                  </p>
                  <button
                    type="button"
                    disabled={notesBusy || releaseBusy}
                    onClick={() => void saveShortNotesOnly()}
                    className="shrink-0 min-h-[38px] rounded-xl border border-[#62205f]/30 bg-purple-50 hover:bg-purple-100 text-[#341648] px-3.5 py-2 text-xs font-bold disabled:opacity-50"
                  >
                    {notesBusy ? 'در حال ذخیره...' : 'ذخیره خلاصه تغییرات'}
                  </button>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <button
                  type="button"
                  disabled={releaseBusy}
                  onClick={() => saveReleaseSettings(true)}
                  className="flex-1 min-h-[42px] rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white px-4 py-2.5 text-xs font-bold disabled:opacity-50"
                >
                  {releaseBusy ? 'در حال ذخیره...' : 'فعال‌سازی انتشار برای مدیران'}
                </button>
                <button
                  type="button"
                  disabled={releaseBusy}
                  onClick={() => saveReleaseSettings(false)}
                  className="flex-1 min-h-[42px] rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 px-4 py-2.5 text-xs font-bold disabled:opacity-50"
                >
                  توقف / لغو انتشار
                </button>
              </div>
            </section>
          </>
        )}

        {googleOnly && !isSenior && (
          <div className="rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm font-bold text-rose-800">
            این صفحه فقط برای مدیر ارشد قابل دسترسی است.
          </div>
        )}
      </main>
      {manualUpdate && (
        <UpdateOverlay
          update={manualUpdate}
          localVersion={manualLocalVersion}
          onDismiss={() => setManualUpdate(null)}
          onNotesUpdated={(notes) => {
            setReleaseNotes(notes);
            setManualUpdate((prev) => (prev ? { ...prev, notes } : prev));
          }}
        />
      )}
    </div>
  );
};

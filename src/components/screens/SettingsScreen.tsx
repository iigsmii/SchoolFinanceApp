import React, { useEffect, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { Header } from '../Header';
import {
  Palette,
  Type,
  FileSpreadsheet,
  LogOut,
  RefreshCw,
  Check,
  Server,
  Cloud,
  ExternalLink,
  ShieldCheck,
  AlertCircle,
  Database,
  Users,
  CreditCard,
  Receipt,
  Fingerprint,
  Trash2,
} from 'lucide-react';
import { DEFAULT_SPREADSHEET_ID, postToAppsScript } from '../../services/googleSheets';
import { toPersianDigits } from '../../utils/jalali';
import packageJson from '../../../package.json';
import { UpdateOverlay, UpdateInfo } from '../AppUpdatePrompt';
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
  { name: 'بنفش سلطنتی (اصلی)', color: '#62205f' },
  { name: 'آبی کلاسیک', color: '#3f51b5' },
  { name: 'بنفش ارغوانی', color: '#7b3082' },
  { name: 'نارنجی کهربایی', color: '#a85213' },
  { name: 'سبز زمردی', color: '#2c6c4b' },
  { name: 'سبز فیروزه‌ای تیره', color: '#146a67' },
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
    googleUser,
    isConnectedToGoogleSheets,
    spreadsheetId,
    setSpreadsheetId,
    webAppUrl,
    setWebAppUrl,
    syncStatus,
    syncProgress,
    syncStageText,
    syncError,
    lastSyncTime,
    connectWithGoogle,
    disconnectGoogle,
    syncWithGoogleSheets,
    syncStats,
    biometricEnabled,
    setBiometricEnabled,
  } = useApp();

  const isSenior = currentUser?.role === 'senior' || currentUser?.role === 'admin';
  const [updateMsg, setUpdateMsg] = useState<string | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [inputSheetId, setInputSheetId] = useState(spreadsheetId);
  const [inputWebAppUrl, setInputWebAppUrl] = useState(webAppUrl);
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);
  const [releaseEnabled, setReleaseEnabled] = useState(false);
  const [releaseVersion, setReleaseVersion] = useState(String(packageJson.version || '2.16.0'));
  const [releaseApkUrl, setReleaseApkUrl] = useState('https://github.com/iigsmii/SchoolFinanceApp/releases/latest/download/SchoolFinanceApp-latest.apk');
  const [releaseNotes, setReleaseNotes] = useState('');
  const [releaseForce, setReleaseForce] = useState(false);
  const [manualUpdate, setManualUpdate] = useState<UpdateInfo | null>(null);
  const [releaseBusy, setReleaseBusy] = useState(false);

  const [biometricSupport, setBiometricSupport] = useState<BiometricSupport>({ supported: false, mode: 'none', label: '' });
  const [biometricProfiles, setBiometricProfiles] = useState<BiometricProfile[]>(() => listBiometricProfiles());
  const [biometricBusy, setBiometricBusy] = useState(false);
  const [biometricMsg, setBiometricMsg] = useState<{ text: string; type: 'success' | 'error' } | null>(null);

  useEffect(() => {
    let cancelled = false;
    void detectBiometricSupport().then((s) => {
      if (!cancelled) setBiometricSupport(s);
    });
    return () => { cancelled = true; };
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
        setBiometricMsg({ text: `اثر انگشت برای حساب «${currentUser.name}» روی این دستگاه ثبت و تأیید شد.`, type: 'success' });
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
  // Each build is stored as its own GitHub Release; typing the version fills that exact APK link
  // (only when the link is still one of this repository's release links, never a custom one).
  const handleReleaseVersionChange = (value: string) => {
    setReleaseVersion(value);
    const version = value.trim();
    const isRepoReleaseLink = /^https:\/\/github\.com\/iigsmii\/SchoolFinanceApp\/releases\//i.test(releaseApkUrl.trim());
    if (/^\d+\.\d+\.\d+$/.test(version) && (!releaseApkUrl.trim() || isRepoReleaseLink)) {
      setReleaseApkUrl(`https://github.com/iigsmii/SchoolFinanceApp/releases/download/v${version}/SchoolFinanceApp-${version}-release.apk`);
    }
  };

  useEffect(() => {
    if (!googleOnly || !isSenior) return;
    let cancelled = false;
    postToAppsScript({ action: 'app_version' }, webAppUrl).then((result: any) => {
      if (cancelled || !result?.success) return;
      setReleaseEnabled(Boolean(result.release_enabled));
      if (result.version) setReleaseVersion(String(result.version));
      if (result.apk_url) setReleaseApkUrl(String(result.apk_url));
      if (result.notes) setReleaseNotes(String(result.notes));
      setReleaseForce(result.force_update === true);
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [googleOnly, isSenior, webAppUrl]);

  const saveReleaseSettings = async (enabled: boolean) => {
    if (enabled && (!/^\d+\.\d+\.\d+/.test(releaseVersion.trim()) || !/^https:\/\//i.test(releaseApkUrl.trim()) || !/\.apk(?:$|[?#])/i.test(releaseApkUrl.trim()))) {
      setSaveFeedback('شماره نسخه و لینک مستقیم APK معتبر را وارد کنید.');
      return;
    }
    setReleaseBusy(true);
    try {
      const result: any = await postToAppsScript({ action: 'update_settings', version: releaseVersion.trim(), apk_url: releaseApkUrl.trim(), notes: releaseNotes.trim(), force_update: releaseForce, release_enabled: enabled }, webAppUrl);
      if (!result?.success) throw new Error(result?.error || result?.message || 'ذخیره تنظیمات انتشار انجام نشد.');
      setReleaseEnabled(enabled);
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
      // Apps Script is authoritative for update visibility; GitHub JSON must not bypass manual publication.
      const latest: any = await postToAppsScript({ action: 'app_version' }, webAppUrl);
      if (!latest?.success) {
        setUpdateMsg(latest?.error || 'دریافت وضعیت انتشار از سرور ممکن نشد.');
        return;
      }
      if (!latest.release_enabled) {
        setUpdateMsg('در حال حاضر مدیر ارشد انتشار نسخه جدید را فعال نکرده است.');
        return;
      }
      if (!latest?.version || !/^https:\/\//i.test(String(latest.apk_url || ''))) {
        setUpdateMsg('بررسی بروزرسانی انجام نشد؛ اتصال اینترنت را بررسی کنید و دوباره تلاش کنید.');
        return;
      }
      const currentVersion = String(packageJson.version || '0.0.0');
      const remoteVersion = String(latest.version);
      const currentParts = currentVersion.split('.').map(Number);
      const remoteParts = remoteVersion.split('.').map(Number);
      let hasUpdate = false;
      for (let i = 0; i < Math.max(currentParts.length, remoteParts.length); i++) {
        if ((remoteParts[i] || 0) > (currentParts[i] || 0)) { hasUpdate = true; break; }
        if ((remoteParts[i] || 0) < (currentParts[i] || 0)) break;
      }
      if (!hasUpdate) {
        setUpdateMsg('برنامه شما به‌روز است؛ نسخه فعلی ' + currentVersion);
        return;
      }
      setManualUpdate({ version: remoteVersion, apk_url: String(latest.apk_url), notes: latest.notes ? String(latest.notes) : undefined, force_update: latest.force_update === true });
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
    setSaveFeedback('شناسه شیت به شناسه اصلی سامانه مدرسة القرآن بازگردانده شد.');
    setTimeout(() => setSaveFeedback(null), 3000);
  };

  const handleManualSync = async () => {
    await syncWithGoogleSheets(inputSheetId);
  };

  return (
    <div className="min-h-screen bg-[#f8f5f9] pb-12">
      <Header title={googleOnly ? "تنظیمات اتصال گوگل" : "تنظیمات سامانه"} />

      <main className="max-w-4xl mx-auto px-4 py-6 space-y-5">
        {!googleOnly && <>
        <BackgroundAlertsCard />
        {/* Simple update checker: no manager-only fields or duplicate version panels */}
        <section className="bg-white rounded-3xl p-5 border border-[#e5dde8] shadow-xs space-y-4">
          <button
            type="button"
            onClick={handleCheckUpdate}
            disabled={checkingUpdate}
            className="w-full flex items-center justify-center gap-2 px-4 py-3 rounded-xl border border-[#e5dde8] hover:border-[#62205f] text-sm font-bold text-[#341648] hover:bg-gray-50 transition-all disabled:opacity-60"
          >
            <RefreshCw className={`w-4 h-4 text-gray-500 ${checkingUpdate ? 'animate-spin' : ''}`} />
            {checkingUpdate ? 'در حال بررسی بروزرسانی...' : 'بررسی بروزرسانی'}
          </button>
          {updateMsg && <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 text-blue-800 text-xs leading-6">{updateMsg}</div>}
        </section>

        {/* Biometric / Fingerprint Login Toggle & Enrollment */}
        <section className="bg-white rounded-3xl p-5 sm:p-6 border border-[#e5dde8] shadow-xs space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-2xl bg-purple-50 text-[#62205f] flex items-center justify-center shrink-0">
                <Fingerprint className="w-5 h-5" style={{ color: accentColor }} />
              </div>
              <div>
                <h3 className="text-sm font-bold text-[#341648]">ورود با اثر انگشت (قفل زیست‌سنجی)</h3>
                <p className="text-xs text-gray-500 mt-1 leading-relaxed">
                  {biometricSupport.supported
                    ? `سنسور شناسایی‌شده: ${biometricSupport.label}`
                    : 'سنسور اثر انگشت در این مرورگر/پنجره شناسایی نشد یا هنوز تنظیم نشده است.'}
                </p>
              </div>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={biometricEnabled}
              onClick={handleToggleBiometric}
              className={`shrink-0 px-3.5 py-2 rounded-xl text-xs font-bold border transition-all ${
                biometricEnabled
                  ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                  : 'bg-gray-100 border-gray-300 text-gray-600'
              }`}
            >
              {biometricEnabled ? 'فعال است' : 'غیرفعال است'}
            </button>
          </div>

          {biometricEnabled && biometricSupport.supported && currentUser && (
            <div className="rounded-2xl bg-[#fcfaff] border border-[#ede5ef] p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-bold text-[#341648]">وضعیت حساب فعلی ({currentUser.name}):</span>
                <span
                  className={`px-2.5 py-1 rounded-lg font-bold ${
                    currentUserEnrolled ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                  }`}
                >
                  {currentUserEnrolled ? 'اثر انگشت ثبت شده است' : 'هنوز روی این دستگاه ثبت نشده'}
                </span>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void handleEnrollCurrentUser()}
                  disabled={biometricBusy}
                  className="flex-1 min-w-[180px] px-4 py-2.5 rounded-xl text-white text-xs font-bold flex items-center justify-center gap-2 transition-all active:scale-98 disabled:opacity-60"
                  style={{ backgroundColor: accentColor }}
                >
                  <Fingerprint className="w-4 h-4" />
                  <span>
                    {biometricBusy
                      ? 'در انتظار تأیید اثر انگشت...'
                      : currentUserEnrolled
                      ? 'تأیید و ثبت مجدد اثر انگشت'
                      : 'فعال‌سازی و ثبت اثر انگشت همین حساب'}
                  </span>
                </button>

                {biometricProfiles.length > 0 && (
                  <button
                    type="button"
                    onClick={handleClearBiometrics}
                    className="px-3.5 py-2.5 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold flex items-center gap-1.5"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>حذف اثر انگشت‌های دستگاه</span>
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

        </>}
        {googleOnly && isSenior && <>
        <section className="bg-white rounded-3xl p-5 border border-[#e5dde8] shadow-xs space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div><h3 className="text-sm font-bold text-[#341648]">مدیریت انتشار بروزرسانی</h3><p className="text-xs text-gray-500 mt-1">هر بیلد جدید خودکار در بخش Releases گیت‌هاب ساخته می‌شود، اما تا زمان فعال‌سازی دستی شما، پیام بروزرسانی به مدیران دیگر نمایش داده نمی‌شود. شماره نسخه را وارد کنید تا لینک همان APK پر شود.</p></div>
            <span className={`text-xs font-bold px-3 py-1.5 rounded-full ${releaseEnabled ? 'bg-emerald-100 text-emerald-700' : 'bg-gray-100 text-gray-600'}`}>{releaseEnabled ? 'انتشار فعال' : 'انتشار متوقف'}</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="text-xs font-semibold text-gray-600 space-y-1 block"><span>شماره نسخه</span><input value={releaseVersion} onChange={e => handleReleaseVersionChange(e.target.value)} placeholder="2.24.0" dir="ltr" className="w-full rounded-xl border border-gray-200 px-3 py-2.5 text-sm font-mono" /></label>
            <label className="text-xs font-semibold text-gray-600 space-y-1 block"><span>لینک مستقیم APK</span><input value={releaseApkUrl} onChange={e => setReleaseApkUrl(e.target.value)} placeholder="https://.../SchoolFinanceApp-latest.apk" dir="ltr" className="w-full rounded-xl border border-gray-200 px-3 py-2.5 text-xs font-mono" /></label>
          </div>
          <fieldset className="space-y-2">
            <legend className="text-xs font-semibold text-gray-600">نوع بروزرسانی برای کاربران</legend>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => setReleaseForce(false)} aria-pressed={!releaseForce}
                className={`rounded-xl border px-3 py-2.5 text-xs font-bold ${!releaseForce ? 'border-[#62205f] bg-purple-50 text-[#341648]' : 'border-gray-200 text-gray-600'}`}>
                اختیاری<span className="block font-normal text-[11px] text-gray-500 mt-0.5">کاربر می‌تواند «بعداً» بزند</span>
              </button>
              <button type="button" onClick={() => setReleaseForce(true)} aria-pressed={releaseForce}
                className={`rounded-xl border px-3 py-2.5 text-xs font-bold ${releaseForce ? 'border-rose-500 bg-rose-50 text-rose-800' : 'border-gray-200 text-gray-600'}`}>
                اجباری<span className="block font-normal text-[11px] text-gray-500 mt-0.5">تا نصب نسخه جدید امکان کار نیست</span>
              </button>
            </div>
          </fieldset>
          <label className="text-xs font-semibold text-gray-600 space-y-1 block"><span>تغییرات نسخه</span><textarea value={releaseNotes} onChange={e => setReleaseNotes(e.target.value)} rows={3} className="w-full rounded-xl border border-gray-200 px-3 py-2.5 text-sm" placeholder="شرح تغییرات این نسخه..." /></label>
          <div className="flex flex-col sm:flex-row gap-2">
            <button type="button" disabled={releaseBusy} onClick={() => saveReleaseSettings(true)} className="flex-1 rounded-xl bg-emerald-700 text-white px-4 py-3 text-sm font-bold disabled:opacity-50">{releaseBusy ? 'در حال ذخیره...' : 'فعال‌سازی انتشار برای همه مدیران'}</button>
            <button type="button" disabled={releaseBusy} onClick={() => saveReleaseSettings(false)} className="flex-1 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 px-4 py-3 text-sm font-bold disabled:opacity-50">توقف / لغو انتشار</button>
          </div>
          {saveFeedback && <div className="rounded-xl bg-blue-50 border border-blue-100 text-blue-800 p-3 text-xs">{saveFeedback}</div>}
        </section>

        {/* Google Sheets Cloud Connection Section */}
        <div className="bg-white rounded-3xl p-6 border border-[#e5dde8] shadow-xs space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#e5dde8] pb-4">
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-2xl bg-emerald-50 text-emerald-700 flex items-center justify-center shadow-xs">
                <Database className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-[#341648]">اتصال به Google Sheets (پایگاه داده زنده)</h3>
                <p className="text-xs text-gray-500">ارتباط مستقیم و رایگان با فایل شیت اطلاعات دانش‌آموزان و تراکنش‌های مالی</p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold ${
                  isConnectedToGoogleSheets
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-amber-100 text-amber-800'
                }`}
              >
                <span
                  className={`w-2 h-2 rounded-full ${
                    isConnectedToGoogleSheets ? 'bg-emerald-600 animate-pulse' : 'bg-amber-500'
                  }`}
                />
                {isConnectedToGoogleSheets ? 'متصل به گوگل شیت' : 'در انتظار اتصال'}
              </span>
            </div>
          </div>

          {/* Account & OAuth Connection Card */}
          <div className="bg-[#fcfaff] rounded-2xl p-4 border border-[#ede5ef] space-y-3">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
              <div>
                <div className="text-xs font-bold text-[#341648] flex items-center gap-2">
                  <Cloud className="w-4 h-4 text-purple-600" />
                  <span>حساب کاربری Google متصل به شیت:</span>
                </div>
                <div className="text-xs text-gray-600 mt-1">
                  {googleUser ? (
                    <span className="font-mono text-purple-900 font-bold">{googleUser.email || googleUser.displayName}</span>
                  ) : (
                    <span>هنوز به حساب گوگل متصل نشده‌اید. برای اتصال روی دکمه زیر کلیک کنید:</span>
                  )}
                </div>
              </div>

              {googleUser ? (
                <button
                  type="button"
                  onClick={disconnectGoogle}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 transition-all shadow-xs"
                >
                  قطع اتصال حساب گوگل
                </button>
              ) : (
                <button
                  type="button"
                  onClick={connectWithGoogle}
                  disabled={syncStatus === 'syncing'}
                  className="px-4 py-2.5 rounded-xl bg-purple-700 hover:bg-purple-800 text-white text-xs font-bold flex items-center gap-2 transition-all shadow-md active:scale-95"
                >
                  {syncStatus === 'syncing' ? (
                    <RefreshCw className="w-4 h-4 animate-spin" />
                  ) : (
                    <ShieldCheck className="w-4 h-4" />
                  )}
                  <span>اتصال با حساب Google</span>
                </button>
              )}
            </div>
          </div>

          {/* Spreadsheet ID configuration */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-[#341648]">شناسه فایل Google Sheet (Spreadsheet ID):</label>
              <button
                type="button"
                onClick={handleResetDefaultSheet}
                className="text-[11px] text-purple-700 hover:underline font-medium"
              >
                بازنشانی به شناسه پیش‌فرض مدرسة القرآن
              </button>
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={inputSheetId}
                onChange={(e) => setInputSheetId(e.target.value)}
                placeholder="مثال: 1bFTL1edC-btgjp2KvvkwIM5WaJnycVFylTmFQQFRixk"
                className="grow px-3.5 py-2.5 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-xs font-mono text-[#302735] focus:outline-hidden focus:border-purple-600 focus:ring-2 focus:ring-purple-600/20"
                dir="ltr"
              />
              <button
                type="button"
                onClick={handleSaveSheetId}
                className="px-4 py-2.5 bg-gray-100 hover:bg-gray-200 text-gray-800 text-xs font-bold rounded-xl border border-gray-300 transition-all shrink-0"
              >
                ذخیره شناسه
              </button>
              <a
                href={`https://docs.google.com/spreadsheets/d/${inputSheetId.trim()}`}
                target="_blank"
                rel="noreferrer"
                className="px-4 py-2.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-bold rounded-xl border border-emerald-200 transition-all shrink-0 flex items-center justify-center gap-1.5"
                title="مشاهده شیت در گوگل شیتس"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>باز کردن شیت</span>
              </a>
            </div>

            {saveFeedback && (
              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-800 text-xs font-semibold flex items-center gap-2">
                <Check className="w-4 h-4 text-emerald-600" />
                <span>{saveFeedback}</span>
              </div>
            )}
          </div>

          {/* Sync action button & Stats */}
          <div className="p-4 rounded-2xl bg-gray-50 border border-[#e5dde8] space-y-4">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
              <div>
                <div className="text-xs font-bold text-[#341648]">همگام‌سازی کامل داده‌ها:</div>
                <div className="text-[11px] text-gray-500 mt-0.5">
                  {lastSyncTime ? (
                    <span>آخرین همگام‌سازی موفق: {lastSyncTime}</span>
                  ) : (
                    <span>داده‌ها هنوز از شیت بارگذاری نشده‌اند.</span>
                  )}
                </div>
              </div>

              <button
                type="button"
                onClick={handleManualSync}
                disabled={syncStatus === 'syncing'}
                className="w-full sm:w-auto px-5 py-2.5 bg-[#62205f] hover:opacity-95 text-white font-bold text-xs rounded-xl shadow-md active:scale-95 transition-all flex items-center justify-center gap-2"
                style={{ backgroundColor: accentColor }}
              >
                <RefreshCw className={`w-4 h-4 ${syncStatus === 'syncing' ? 'animate-spin' : ''}`} />
                <span>
                  {syncStatus === 'syncing'
                    ? `در حال همگام‌سازی (${toPersianDigits(syncProgress)}٪)...`
                    : 'همگام‌سازی و بارگذاری زنده از Google Sheets'}
                </span>
              </button>
            </div>

            {/* Live Progress Bar in Settings Screen */}
            {syncStatus === 'syncing' && (
              <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl space-y-2 animate-in fade-in duration-200">
                <div className="flex items-center justify-between text-xs text-amber-900 font-bold">
                  <div className="flex items-center gap-2">
                    <RefreshCw className="w-3.5 h-3.5 animate-spin text-amber-600 shrink-0" />
                    <span>{syncStageText || 'ارسال و دریافت اطلاعات از گوگل شیت...'}</span>
                  </div>
                  <span className="font-mono tabular-nums text-xs font-black">{toPersianDigits(syncProgress)}٪</span>
                </div>
                <div className="w-full h-2 bg-amber-200/70 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-amber-500 via-purple-600 to-emerald-500 transition-all duration-300 ease-out rounded-full"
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
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-2">
                <div className="bg-white p-3 rounded-xl border border-gray-200 text-center">
                  <div className="text-gray-400 text-[10px] flex items-center justify-center gap-1">
                    <Users className="w-3 h-3 text-indigo-500" />
                    <span>دانش‌آموزان شیت</span>
                  </div>
                  <div className="text-base font-black text-gray-800 mt-1">{syncStats.studentsCount}</div>
                </div>

                <div className="bg-white p-3 rounded-xl border border-gray-200 text-center">
                  <div className="text-gray-400 text-[10px] flex items-center justify-center gap-1">
                    <CreditCard className="w-3 h-3 text-emerald-500" />
                    <span>تراکنش‌ها و شهریه</span>
                  </div>
                  <div className="text-base font-black text-gray-800 mt-1">{syncStats.transactionsCount}</div>
                </div>

                <div className="bg-white p-3 rounded-xl border border-gray-200 text-center">
                  <div className="text-gray-400 text-[10px] flex items-center justify-center gap-1">
                    <Receipt className="w-3 h-3 text-amber-500" />
                    <span>چک‌های صیادی</span>
                  </div>
                  <div className="text-base font-black text-gray-800 mt-1">{syncStats.chequesCount}</div>
                </div>

                <div className="bg-white p-3 rounded-xl border border-gray-200 text-center">
                  <div className="text-gray-400 text-[10px] flex items-center justify-center gap-1">
                    <FileSpreadsheet className="w-3 h-3 text-rose-500" />
                    <span>هزینه‌های ثبت‌شده</span>
                  </div>
                  <div className="text-base font-black text-gray-800 mt-1">{syncStats.expensesCount}</div>
                </div>
              </div>
            )}
          </div>

          {/* Apps Script Web App Endpoint Alternative */}
          <div className="pt-2 border-t border-gray-100">
            <details className="text-xs text-gray-600 group">
              <summary className="font-bold text-[#341648] cursor-pointer hover:text-purple-700 flex items-center gap-2 select-none">
                <span>➕ تنظیمات پیشرفته نشانی Google Apps Script Web App (اختیاری)</span>
              </summary>
              <div className="mt-3 p-4 bg-gray-50 rounded-2xl border border-gray-200 space-y-3">
                <p className="text-[11px] text-gray-500 leading-relaxed">
                  اگر اسکریپت <code className="bg-gray-200 px-1 py-0.5 rounded font-mono">SchoolFinanceApp_GoogleAppsScript_FINAL.gs</code> را در Extensions &gt; Apps Script منتشر کرده‌اید، می‌توانید آدرس /exec را در زیر وارد کنید:
                </p>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={inputWebAppUrl}
                    onChange={(e) => setInputWebAppUrl(e.target.value)}
                    placeholder="https://script.google.com/macros/s/.../exec"
                    className="grow px-3 py-2 bg-white rounded-xl border border-gray-300 text-xs font-mono"
                    dir="ltr"
                  />
                  <button
                    type="button"
                    onClick={handleSaveWebAppUrl}
                    className="px-4 py-2 bg-purple-700 hover:bg-purple-800 text-white rounded-xl text-xs font-bold"
                  >
                    ذخیره نشانی
                  </button>
                </div>
              </div>
            </details>
          </div>
        </div>

        </>}
        {!googleOnly && <>
        {/* Color Theme Selector matching Android themeIndex */}
        <div className="bg-white rounded-3xl p-6 border border-[#e5dde8] shadow-xs space-y-4">
          <div className="text-sm font-bold text-[#341648] flex items-center gap-2">
            <Palette className="w-5 h-5 text-[#62205f]" style={{ color: accentColor }} />
            <span>تم و رنگ‌بندی محیط کاربری</span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {THEME_NAMES.map((t, idx) => (
              <button
                key={t.name}
                type="button"
                onClick={() => setThemeIndex(idx)}
                className={`p-3 rounded-2xl border text-xs font-bold flex items-center gap-2.5 transition-all text-right ${
                  themeIndex === idx
                    ? 'border-gray-900 shadow-md ring-2 ring-[#62205f]/20 bg-[#fcfaff]'
                    : 'border-[#e5dde8] hover:border-gray-400 bg-white'
                }`}
              >
                <div
                  className="w-5 h-5 rounded-full shadow-inner shrink-0"
                  style={{ backgroundColor: t.color }}
                />
                <span className="truncate">{t.name}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Font Size Scaler matching Android fontScale minus/plus A buttons */}
        <div className="bg-white rounded-3xl p-6 border border-[#e5dde8] shadow-xs space-y-4">
          <div className="flex items-center justify-between">
            <div className="text-sm font-bold text-[#341648] flex items-center gap-2">
              <Type className="w-5 h-5 text-[#62205f]" style={{ color: accentColor }} />
              <span>اندازه قلم و نوشته‌ها</span>
            </div>
            <span className="text-xs font-bold text-gray-600 bg-gray-100 px-3 py-1 rounded-xl">
              اندازه فعلی: {Math.round(fontScale * 100)}٪
            </span>
          </div>

          <div className="flex items-center justify-center gap-4 py-2">
            <button
              onClick={() => setFontScale(fontScale - 0.05)}
              className="w-20 h-20 rounded-2xl border-2 border-[#e5dde8] hover:border-[#62205f] bg-white flex flex-col items-center justify-center active:scale-95 transition-all shadow-xs group"
              title="کوچک‌تر کردن نوشته‌ها"
            >
              <span className="text-xl font-black text-gray-600 group-hover:text-[#62205f]">➖</span>
              <span className="text-sm font-bold text-gray-500">A</span>
            </button>

            <button
              onClick={() => setFontScale(1)}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-gray-500 hover:bg-gray-100 transition-colors"
            >
              پیش‌فرض (۱۰۰٪)
            </button>

            <button
              onClick={() => setFontScale(fontScale + 0.05)}
              className="w-20 h-20 rounded-2xl border-2 border-[#e5dde8] hover:border-[#62205f] bg-white flex flex-col items-center justify-center active:scale-95 transition-all shadow-xs group"
              title="بزرگ‌تر کردن نوشته‌ها"
            >
              <span className="text-xl font-black text-gray-600 group-hover:text-[#62205f]">➕</span>
              <span className="text-base font-black text-gray-800 group-hover:text-[#62205f]">A</span>
            </button>
          </div>
        </div>

        {/* Cloud & Service Architecture Note */}
        <div className="bg-[#fcfaff] rounded-3xl p-5 border border-[#ede5ef] space-y-2 text-xs text-gray-600 leading-relaxed">
          <div className="font-bold text-[#341648] flex items-center gap-2">
            <Server className="w-4 h-4 text-[#62205f]" style={{ color: accentColor }} />
            <span>مشخصات فنی و زیرساخت ابری</span>
          </div>
          <div>پایگاه داده زنده: Google Sheets (شناسه: {spreadsheetId})</div>
          <div>احراز هویت و امنیت: Google Workspace OAuth 2.0 و رمزنگاری AES-GCM</div>
          <div>پیوست‌ها و اسناد: Google Drive Folder (SchoolFinanceApp_Attachments)</div>
        </div>

        {/* Logout Button */}
        <button
          onClick={logout}
          className="w-full py-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 hover:bg-rose-100 font-bold text-sm flex items-center justify-center gap-2 active:scale-98 transition-all"
        >
          <LogOut className="w-5 h-5" />
          خروج از حساب کاربری
        </button>
        </>}
        {googleOnly && !isSenior && (
          <div className="rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm font-bold text-rose-800">
            این صفحه فقط برای مدیر ارشد قابل دسترسی است.
          </div>
        )}
      </main>
      {manualUpdate && <UpdateOverlay update={manualUpdate} onDismiss={() => setManualUpdate(null)} />}
    </div>
  );
};

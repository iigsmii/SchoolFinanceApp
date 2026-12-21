import React from 'react';
import appLogo from '../assets/images/quran_school_finance_logo_1792312844966.jpg';
import { useApp, useSyncProgress } from '../context/AppContext';
import { ArrowRight, UserCircle, Settings, RefreshCw, CheckCircle2 } from 'lucide-react';
import { PWAInstallButton } from './PWAInstallButton';
import { FailedSyncDialog } from './FailedSyncDialog';
import { describeFailedItem } from '../utils/outboxDescribe';
import { ScreenType } from '../types';

import { toPersianDigits } from '../utils/jalali';
import { getThemePalette } from '../utils/themeColors';

interface HeaderProps {
  title: string;
  showBack?: boolean;
  onBack?: () => void;
}

export const Header: React.FC<HeaderProps> = React.memo(({ title, showBack = true, onBack }) => {
  const {
    currentUser,
    setCurrentScreen,
    accentColor,
    syncStatus,
    lastSyncTime,
    syncWithGoogleSheets,
    goBack,
    pendingSyncCount,
    failedSyncItems,
    retryFailedSync,
    dismissFailedSync,
    students,
    schools,
    transactions,
    bankTransactions,
    cheques,
  } = useApp();
  const { syncProgress, syncStageText } = useSyncProgress();
  const [openFailedKey, setOpenFailedKey] = React.useState<string | null>(null);
  const [showAllFailed, setShowAllFailed] = React.useState(false);
  const openFailed = openFailedKey ? failedSyncItems.find((i) => i.key === openFailedKey) : undefined;
  const theme = React.useMemo(() => getThemePalette(accentColor), [accentColor]);

  const handleSyncClick = async () => {
    await syncWithGoogleSheets();
  };

  return (
    <header
      className="sticky top-0 z-30 px-4 py-3 transition-colors relative"
      style={{
        backgroundColor: theme.pageBg,
        borderBottomWidth: 1,
        borderColor: theme.borderSubtle,
      }}
    >
      {/* Hairline Progress Bar along the bottom of the Header during Sync */}
      {syncStatus === 'syncing' && (
        <div className="absolute bottom-0 left-0 right-0 h-1 bg-amber-100 overflow-hidden">
          <div
            className="h-full transition-all duration-300 ease-out"
            style={{
              width: `${Math.max(6, syncProgress)}%`,
              background: `linear-gradient(to right, #f59e0b, ${theme.accent}, #10b981)`,
            }}
          />
        </div>
      )}

      <div className="max-w-4xl mx-auto flex items-center justify-between">
        <div className="flex items-center gap-3">
          {showBack && (
            <button
              type="button"
              onClick={onBack || goBack}
              className="p-2 min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl hover:bg-white/80 active:scale-95 transition-all shadow-sm"
              style={{ color: theme.heading, borderWidth: 1, borderColor: theme.borderSubtle }}
              title="بازگشت به صفحه قبل"
              aria-label="بازگشت به صفحه قبل"
            >
              <ArrowRight className="w-5 h-5" />
            </button>
          )}
          <img
            src={appLogo}
            alt="لوگوی سیستم مالی مدرسة القرآن"
            referrerPolicy="no-referrer"
            className="w-10 h-10 rounded-xl object-cover shadow-2xs border border-amber-300/60 shrink-0"
          />
          <div>
            <div className="text-xs font-semibold flex items-center gap-1.5" style={{ color: theme.accent }}>
              <span>مدرسة القرآن الکریم شهرضا</span>
              <span className="opacity-50">/</span>
              <span>سیستم مالی</span>
            </div>
            <h1 className="text-lg sm:text-xl font-black leading-tight" style={{ color: theme.heading }}>{title}</h1>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {/* PWA Install Button */}
          <PWAInstallButton variant="header" />

          {/* Unified Sync Button */}
          <button
            type="button"
            onClick={handleSyncClick}
            disabled={syncStatus === 'syncing'}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 min-h-[38px] rounded-xl border text-xs font-bold transition-all shadow-xs ${
              syncStatus === 'syncing'
                ? 'bg-amber-50 text-amber-800 border-amber-300'
                : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border-emerald-200'
            }`}
            title={lastSyncTime ? `آخرین همگام‌سازی: ${lastSyncTime}` : 'همگام‌سازی با شیت'}
          >
            {syncStatus === 'syncing' ? (
              <>
                <RefreshCw className="w-3.5 h-3.5 animate-spin text-amber-600 shrink-0" />
                <span className="hidden xs:inline">همگام‌سازی</span>
                <span className="font-mono tabular-nums font-black px-1.5 py-0.5 rounded-md bg-amber-200/90 text-amber-950 text-[11px]">
                  {toPersianDigits(syncProgress)}٪
                </span>
              </>
            ) : (
              <>
                {lastSyncTime ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                )}
                <span className="hidden sm:inline">همگام‌سازی</span>
              </>
            )}
          </button>

          {currentUser && (
            <div
              className="hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-xl bg-white shadow-xs text-xs font-medium text-[#302735]"
              style={{ borderWidth: 1, borderColor: theme.borderSubtle }}
            >
              <UserCircle className="w-4 h-4" style={{ color: theme.accent }} />
              <span className="truncate max-w-[150px]">{currentUser.name}</span>
              {currentUser.school_name && (
                <span
                  className="text-[10px] px-2 py-0.5 rounded-md font-bold"
                  style={{ backgroundColor: theme.softBg, color: theme.accent }}
                >
                  {currentUser.school_name}
                </span>
              )}
            </div>
          )}

          <button
            onClick={() => setCurrentScreen('settings' as ScreenType)}
            className="p-2.5 rounded-xl hover:bg-white/80 active:scale-95 transition-all shadow-sm"
            style={{ color: theme.heading, borderWidth: 1, borderColor: theme.borderSubtle }}
            title="تنظیمات سامانه"
          >
            <Settings className="w-5 h-5" style={{ color: theme.heading }} />
          </button>
        </div>
      </div>
      {syncStatus === 'syncing' && syncStageText && (
        <div className="max-w-4xl mx-auto mt-2 text-xs flex items-center justify-between px-3 py-1.5 rounded-xl bg-amber-50/90 border border-amber-200 text-amber-900 shadow-2xs animate-in fade-in duration-200" dir="rtl">
          <div className="flex items-center gap-2">
            <RefreshCw className="w-3.5 h-3.5 animate-spin text-amber-600 shrink-0" />
            <span className="font-medium">{syncStageText}</span>
          </div>
          <span className="font-mono tabular-nums font-black text-xs text-amber-950 bg-amber-200/70 px-2 py-0.5 rounded-md">
            {toPersianDigits(syncProgress)}٪
          </span>
        </div>
      )}
      {(pendingSyncCount > 0 || failedSyncItems.length > 0) && (
        <div className="max-w-4xl mx-auto mt-2 text-xs" dir="rtl">
          {pendingSyncCount > 0 && failedSyncItems.length === 0 && (
            <div className="rounded-xl bg-amber-50 border border-amber-200 text-amber-800 px-3 py-1.5">
              {pendingSyncCount.toLocaleString('fa-IR')} تغییر روی این دستگاه ذخیره شده و پس از اتصال به اینترنت به گوگل‌شیت ارسال می‌شود.
            </div>
          )}
          {failedSyncItems.length > 0 && (
            <div className="rounded-xl bg-red-50 border border-red-200 text-red-800 px-3 py-2 space-y-1.5">
              <div className="font-bold">{failedSyncItems.length.toLocaleString('fa-IR')} مورد در گوگل‌شیت ثبت نشد:</div>
              {(showAllFailed ? failedSyncItems : failedSyncItems.slice(0, 5)).map((item) => {
                const info = describeFailedItem(item, { students, schools, transactions, bankTransactions, cheques });
                return (
                  <div key={item.key} className="flex items-center justify-between gap-2">
                    <button type="button" onClick={() => setOpenFailedKey(item.key)} className="flex-1 min-w-0 text-right underline decoration-dotted underline-offset-4">
                      <span className="font-bold">{item.label}</span>
                      {item.needs_review && <span className="text-amber-800 font-bold"> — نتیجه نامطمئن؛ بررسی دستی لازم</span>}
                      {info.summary ? <span className="text-red-700"> — {info.summary}</span> : null}
                      {item.error ? <span className="block text-[11px] text-red-600 font-normal">{item.error}</span> : null}
                      <span className="text-[11px] font-bold text-red-900"> ‹ مشاهدهٔ رکورد</span>
                    </button>
                    <button type="button" disabled={item.needs_review} onClick={() => dismissFailedSync(item.key)} className="px-2 py-0.5 rounded-lg bg-white border border-red-200 font-bold shrink-0 disabled:opacity-40" title={item.needs_review ? 'نتیجه باید در شیت بررسی شود' : undefined}>{item.needs_review ? 'بررسی' : 'حذف'}</button>
                  </div>
                );
              })}
              {failedSyncItems.length > 5 && !showAllFailed && (
                <button type="button" onClick={() => setShowAllFailed(true)} className="font-bold underline">نمایش همهٔ {failedSyncItems.length.toLocaleString('fa-IR')} مورد</button>
              )}
              <button type="button" onClick={retryFailedSync} className="px-3 py-1 rounded-lg bg-red-600 text-white font-bold">تلاش مجدد برای همه</button>
            </div>
          )}
        </div>
      )}
      {openFailed && <FailedSyncDialog item={openFailed} onClose={() => setOpenFailedKey(null)} />}
    </header>
  );
});

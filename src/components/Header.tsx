import React from 'react';
import appLogo from '../assets/images/quran_school_finance_logo_1792312844966.jpg';
import { useApp } from '../context/AppContext';
import { ArrowRight, UserCircle, Settings, Cloud, RefreshCw, CheckCircle2 } from 'lucide-react';
import { PWAInstallButton } from './PWAInstallButton';
import { FailedSyncDialog } from './FailedSyncDialog';
import { describeFailedItem } from '../utils/outboxDescribe';
import { ScreenType } from '../types';

import { toPersianDigits } from '../utils/jalali';

interface HeaderProps {
  title: string;
  showBack?: boolean;
}

export const Header: React.FC<HeaderProps> = ({ title, showBack = true }) => {
  const {
    currentUser,
    setCurrentScreen,
    accentColor,
    isConnectedToGoogleSheets,
    syncStatus,
    syncProgress,
    syncStageText,
    syncWithGoogleSheets,
    connectWithGoogle,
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
  const [openFailedKey, setOpenFailedKey] = React.useState<string | null>(null);
  const [showAllFailed, setShowAllFailed] = React.useState(false);
  const openFailed = openFailedKey ? failedSyncItems.find((i) => i.key === openFailedKey) : undefined;

  const handleSyncClick = async () => {
    if (isConnectedToGoogleSheets) {
      await syncWithGoogleSheets();
    } else {
      await connectWithGoogle();
    }
  };

  return (
    <header className="sticky top-0 z-30 bg-[#f8f5f9]/95 backdrop-blur-md border-b border-[#e5dde8] px-4 py-3 transition-colors relative">
      {/* Hairline Progress Bar along the bottom of the Header during Sync */}
      {syncStatus === 'syncing' && (
        <div className="absolute bottom-0 left-0 right-0 h-1 bg-amber-100 overflow-hidden">
          <div
            className="h-full bg-gradient-to-r from-amber-500 via-purple-600 to-emerald-500 transition-all duration-300 ease-out"
            style={{ width: `${Math.max(6, syncProgress)}%` }}
          />
        </div>
      )}

      <div className="max-w-4xl mx-auto flex items-center justify-between">
        <div className="flex items-center gap-3">
          {showBack && (
            <button
              onClick={goBack}
              className="p-2 rounded-xl text-[#341648] hover:bg-white/80 active:scale-95 transition-all shadow-sm border border-[#e5dde8]"
              title="بازگشت به صفحه قبل"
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
            <div className="text-xs font-semibold text-[#62205f] flex items-center gap-1.5" style={{ color: accentColor }}>
              <span>مدرسة القرآن الکریم شهرضا</span>
              <span className="text-[#a98ea0]">/</span>
              <span>سیستم مالی</span>
            </div>
            <h1 className="text-lg sm:text-xl font-black text-[#341648] leading-tight">{title}</h1>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {/* PWA Install Button */}
          <PWAInstallButton variant="header" />

          {/* Cloud Sync Status Badge with Live Percentage */}
          <button
            onClick={handleSyncClick}
            disabled={syncStatus === 'syncing'}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-bold transition-all shadow-xs ${
              syncStatus === 'syncing'
                ? 'bg-amber-50 text-amber-800 border-amber-300'
                : isConnectedToGoogleSheets
                ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border-emerald-200'
                : 'bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border-indigo-200'
            }`}
            title={
              isConnectedToGoogleSheets
                ? 'متصل به Google Sheets - کلیک برای همگام‌سازی لحظه‌ای'
                : 'اتصال به Google Sheets'
            }
          >
            {syncStatus === 'syncing' ? (
              <>
                <RefreshCw className="w-3.5 h-3.5 animate-spin text-amber-600 shrink-0" />
                <span className="hidden xs:inline">همگام‌سازی</span>
                <span className="font-mono tabular-nums font-black px-1.5 py-0.5 rounded-md bg-amber-200/90 text-amber-950 text-[11px]">
                  {toPersianDigits(syncProgress)}٪
                </span>
              </>
            ) : isConnectedToGoogleSheets ? (
              <>
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                <span className="hidden md:inline">متصل به شیت</span>
                <RefreshCw className="w-3 h-3 text-emerald-700 opacity-60 hover:opacity-100" />
              </>
            ) : (
              <>
                <Cloud className="w-3.5 h-3.5 text-indigo-600" />
                <span className="hidden sm:inline">اتصال به شیت</span>
              </>
            )}
          </button>

          {currentUser && (
            <div className="hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-xl bg-white border border-[#e5dde8] shadow-xs text-xs font-medium text-[#302735]">
              <UserCircle className="w-4 h-4 text-[#62205f]" style={{ color: accentColor }} />
              <span className="truncate max-w-[150px]">{currentUser.name}</span>
              {currentUser.school_name && (
                <span className="text-[10px] bg-[#f2eaf3] text-[#62205f] px-2 py-0.5 rounded-md font-bold">
                  {currentUser.school_name}
                </span>
              )}
            </div>
          )}

          <button
            onClick={() => setCurrentScreen('settings' as ScreenType)}
            className="p-2.5 rounded-xl text-[#341648] hover:bg-white/80 active:scale-95 transition-all shadow-sm border border-[#e5dde8]"
            title="تنظیمات سامانه"
          >
            <Settings className="w-5 h-5 text-[#341648]" />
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
};

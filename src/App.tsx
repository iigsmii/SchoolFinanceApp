import React, { useEffect, useRef, useState } from 'react';
import { runTopBackHandler, useBackClose } from './hooks/useBackClose';
import { App as CapacitorApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { useApp } from './context/AppContext';
import { getThemePalette } from './utils/themeColors';
import { LoginScreen } from './components/screens/LoginScreen';
import { DashboardScreen } from './components/screens/DashboardScreen';
import { StudentsScreen } from './components/screens/StudentsScreen';
import { TuitionScreen } from './components/screens/TuitionScreen';
import { ChequesScreen } from './components/screens/ChequesScreen';
import { ExpensesScreen } from './components/screens/ExpensesScreen';
import { TransactionsScreen } from './components/screens/TransactionsScreen';
import { StatementScreen } from './components/screens/StatementScreen';
import { MyClaimScreen } from './components/screens/MyClaimScreen';
import { ReportScreen } from './components/screens/ReportScreen';
import { BankScreen } from './components/screens/BankScreen';
import { BankTodoScreen } from './components/screens/BankTodoScreen';
import { ManagersScreen } from './components/screens/ManagersScreen';
import { SchoolsScreen } from './components/screens/SchoolsScreen';
import { MessagesScreen } from './components/screens/MessagesScreen';
import { ActivityScreen } from './components/screens/ActivityScreen';
import { SettingsScreen } from './components/screens/SettingsScreen';
import { OutboxScreen } from './components/screens/OutboxScreen';
import { SmsScreen } from './components/screens/SmsScreen';
import { AnnouncementsScreen } from './components/screens/AnnouncementsScreen';
import { StaffScreen } from './components/screens/StaffScreen';
import { ParsianExportScreen } from './components/screens/ParsianExportScreen';
import { BankAccountsScreen } from './components/screens/BankAccountsScreen';
import { TransfersLoansScreen } from './components/screens/TransfersLoansScreen';
import { FeedbackScreen } from './components/screens/FeedbackScreen';
import { TutorialFilmScreen } from './components/screens/TutorialFilmScreen';
import { PWAUpdatePrompt } from './components/PWAUpdatePrompt';
import { AppUpdatePrompt } from './components/AppUpdatePrompt';
import { markDeltaBundleHealthy } from './services/deltaUpdater';
import { LogOut, AlertTriangle } from 'lucide-react';

export const App: React.FC = () => {
  const {
    currentUser,
    currentScreen,
    goBack,
    showExitModal,
    setShowExitModal,
    logout,
    accentColor,
    syncWithGoogleSheets,
    syncStatus,
    spreadsheetId,
  } = useApp();

  const theme = getThemePalette(accentColor);
  const [pullRefreshing, setPullRefreshing] = useState(false);
  const touchStartY = useRef<number | null>(null);
  const pullTriggered = useRef(false);

  const syncRef = useRef(syncWithGoogleSheets);
  const sheetIdRef = useRef(spreadsheetId);
  const syncStatusRef = useRef(syncStatus);
  syncRef.current = syncWithGoogleSheets;
  sheetIdRef.current = spreadsheetId;
  syncStatusRef.current = syncStatus;

  // Pull down from the top of the page to refresh cloud data and drain pending syncs.
  useEffect(() => {
    const getScrollTop = () => Math.max(
      window.scrollY || 0,
      document.documentElement.scrollTop || 0,
      document.body.scrollTop || 0
    );
    const onTouchStart = (event: TouchEvent) => {
      if (event.touches.length !== 1) return;
      touchStartY.current = event.touches[0].clientY;
      pullTriggered.current = false;
    };
    const onTouchEnd = (event: TouchEvent) => {
      if (touchStartY.current === null || pullTriggered.current) return;
      const distance = event.changedTouches[0].clientY - touchStartY.current;
      touchStartY.current = null;
      if (distance < 85 || getScrollTop() > 2 || syncStatusRef.current === 'syncing') return;
      pullTriggered.current = true;
      setPullRefreshing(true);
      void syncRef.current(sheetIdRef.current)
        .catch((error) => console.warn('Pull-to-refresh sync failed:', error))
        .finally(() => setPullRefreshing(false));
    };
    const onTouchCancel = () => { touchStartY.current = null; };
    document.addEventListener('touchstart', onTouchStart, { passive: true });
    document.addEventListener('touchend', onTouchEnd, { passive: true });
    document.addEventListener('touchcancel', onTouchCancel, { passive: true });
    return () => {
      document.removeEventListener('touchstart', onTouchStart);
      document.removeEventListener('touchend', onTouchEnd);
      document.removeEventListener('touchcancel', onTouchCancel);
    };
  }, []);

  const isSenior = currentUser?.role === 'senior' || currentUser?.role === 'admin';

  // Keep a fresh navigation callback without repeatedly tearing down native listeners.
  const goBackRef = useRef(goBack);
  useEffect(() => {
    goBackRef.current = goBack;
  }, [goBack]);

  useBackClose(showExitModal, () => setShowExitModal(false));

  useEffect(() => {
    void markDeltaBundleHealthy();
  }, []);

  // Browser Back and Android's native Back are separate events. Capacitor's
  // App plugin is the supported native entry point; popstate is only the web fallback.
  useEffect(() => {
    const installBrowserGuard = () => {
      try {
        window.history.pushState({ screen: 'app-back-guard' }, '', window.location.href);
      } catch {
        // Some embedded WebViews restrict history state changes.
      }
    };

    installBrowserGuard();
    let handlingBack = false;
    const dispatchBack = (fromPopState: boolean) => {
      if (handlingBack) return;
      handlingBack = true;
      try {
        // The top-most open modal/preview/sub-view closes first; Back only leaves the screen when none is open.
        if (runTopBackHandler()) return;
        goBackRef.current();
      } finally {
        if (fromPopState) installBrowserGuard();
        queueMicrotask(() => { handlingBack = false; });
      }
    };

    const handlePopState = () => dispatchBack(true);
    window.addEventListener('popstate', handlePopState);

    let listenerHandle: { remove: () => Promise<void> | void } | undefined;
    let disposed = false;
    // App.addListener is backed by the native Android plugin after cap sync.
    CapacitorApp.addListener('backButton', () => dispatchBack(false))
      .then((handle) => {
        if (disposed) {
          void handle.remove();
        } else {
          listenerHandle = handle;
        }
      })
      .catch(() => {
        // On ordinary browsers there is no native plugin; popstate remains active.
      });

    return () => {
      disposed = true;
      window.removeEventListener('popstate', handlePopState);
      if (listenerHandle) void listenerHandle.remove();
    };
  }, []);

  if (!currentUser) {
    return <LoginScreen />;
  }

  const handleExitApp = () => {
    setShowExitModal(false);
    // Exit only after the user explicitly confirms the dashboard exit prompt.
    if (Capacitor.isNativePlatform()) {
      void CapacitorApp.exitApp();
    } else {
      logout();
    }
  };

  const renderScreen = () => {
    switch (currentScreen) {
      case 'finance_overview':
        return <DashboardScreen overviewOnly />;
      case 'students':
        return <StudentsScreen />;
      case 'tuition':
        return <TuitionScreen />;
      case 'cheques':
        return <ChequesScreen initialMode="review" />;
      case 'cheque_list':
        return <ChequesScreen initialMode="list" />;
      case 'expenses':
        return <ExpensesScreen />;
      case 'transactions':
        return <TransactionsScreen />;
      case 'statement':
        return <StatementScreen />;
      case 'claim':
        return <MyClaimScreen />;
      case 'report':
        return <ReportScreen />;
      case 'bank':
        return <BankScreen />;
      case 'bank_todo':
        return <BankTodoScreen />;
      case 'bank_accounts':
        return isSenior ? <BankAccountsScreen /> : <DashboardScreen />;
      case 'transfers_loans':
        return isSenior ? <TransfersLoansScreen /> : <DashboardScreen />;
      case 'managers':
        return <ManagersScreen />;
      case 'schools':
        return <SchoolsScreen />;
      case 'messages':
        return <MessagesScreen />;
      case 'feedback':
        return <FeedbackScreen />;
      case 'activity':
        return <ActivityScreen />;
      case 'outbox':
        return <OutboxScreen />;
      case 'sms_reminders':
        return <SmsScreen />;
      case 'announcements':
        return <AnnouncementsScreen />;
      case 'staff':
        return <StaffScreen />;
      case 'google_settings':
        return currentUser?.role === 'senior' || currentUser?.role === 'admin'
          ? <SettingsScreen googleOnly />
          : <DashboardScreen />;
      case 'settings':
        return <SettingsScreen />;
      case 'export':
        return <ParsianExportScreen />;
      case 'tutorial':
        return <TutorialFilmScreen />;
      case 'dashboard':
      default:
        return <DashboardScreen />;
    }
  };

  return (
    <div
      className="min-h-screen transition-colors"
      style={{ backgroundColor: theme.pageBg }}
    >
      {pullRefreshing && (
        <div className="fixed top-3 left-1/2 -translate-x-1/2 z-[90] rounded-full bg-white shadow-lg border border-slate-200 px-4 py-2 flex items-center gap-2 text-xs font-bold text-slate-700">
          <span className="w-4 h-4 rounded-full border-2 border-slate-300 border-t-indigo-600 animate-spin" />
          در حال همگام‌سازی و تازه‌سازی...
        </div>
      )}
      {renderScreen()}

      {/* Confirmation Modal when user presses Back on Dashboard to Exit App */}
      {showExitModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 animate-in fade-in duration-150">
          <div
            className="bg-white rounded-3xl max-w-sm w-full p-6 shadow-2xl border text-center space-y-4"
            style={{ borderColor: theme.borderSubtle }}
          >
            <div className="w-14 h-14 mx-auto rounded-full bg-rose-100 text-rose-600 flex items-center justify-center shadow-xs">
              <AlertTriangle className="w-7 h-7 text-rose-600" />
            </div>

            <div>
              <h3 className="text-lg font-black" style={{ color: theme.heading }}>خروج از سامانه</h3>
              <p className="text-xs text-gray-500 mt-2 leading-relaxed">
                آیا مطمئن هستید که می‌خواهید از سیستم جامع امور مالی و حسابداری مدرسه القرآن الکریم خارج شوید؟
              </p>
            </div>

            <div className="flex items-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => setShowExitModal(false)}
                className="flex-1 py-3 px-4 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold text-xs active:scale-95 transition-all"
              >
                انصراف و ماندن
              </button>

              <button
                type="button"
                onClick={handleExitApp}
                className="flex-1 py-3 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs shadow-md active:scale-95 transition-all flex items-center justify-center gap-1.5"
              >
                <LogOut className="w-4 h-4" />
                <span>تأیید و خروج</span>
              </button>
            </div>
          </div>
        </div>
      )}
      {/* PWA Update notification banner */}
      <PWAUpdatePrompt />
      <AppUpdatePrompt />
    </div>
  );
};

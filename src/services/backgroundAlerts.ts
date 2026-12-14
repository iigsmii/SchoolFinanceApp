import { Capacitor, registerPlugin } from '@capacitor/core';
import { postToAppsScript } from './googleSheets';

/** پلاگین بومی اندروید (scripts/install-native-alerts.py هنگام بیلد آن را نصب می‌کند). */
interface BackgroundAlertsPlugin {
  requestPermission(): Promise<{ granted: boolean }>;
  start(options: { url: string; token: string; userId: string }): Promise<void>;
  stop(): Promise<void>;
  status(): Promise<{ notifications: boolean; batteryIgnoring: boolean; manufacturer: string; tokenReady?: boolean }>;
  openNotificationSettings(): Promise<void>;
  requestIgnoreBatteryOptimizations(): Promise<void>;
  openAutoStartSettings(): Promise<void>;
}
const Plugin = registerPlugin<BackgroundAlertsPlugin>('BackgroundAlerts');

const STORE_KEY = 'school_finance_alert_token';
const REFRESH_AFTER_MS = 20 * 24 * 3600 * 1000; // توکن سمت سرور ۴۵ روز اعتبار دارد
let activationGeneration = 0;
let activeUserId: string | null = null;
let nativeQueue: Promise<void> = Promise.resolve();

export const canUseBackgroundAlerts = (): boolean =>
  Capacitor.getPlatform() === 'android' && Capacitor.isPluginAvailable('BackgroundAlerts');

interface Stored { token: string; userId: string; at: number }
const readStored = (): Stored | null => {
  try { return JSON.parse(localStorage.getItem(STORE_KEY) || 'null'); } catch { return null; }
};
const isCurrent = (generation: number, userId: string): boolean =>
  activationGeneration === generation && activeUserId === userId;
const clearStored = (token?: string): void => {
  const current = readStored();
  if (!token || current?.token === token) {
    try { localStorage.removeItem(STORE_KEY); } catch { /* ignore */ }
  }
};
const queueNative = <T,>(operation: () => Promise<T>): Promise<T> => {
  const result = nativeQueue.then(operation, operation);
  nativeQueue = result.then(() => undefined, () => undefined);
  return result;
};
const unregisterToken = async (token: string, webAppUrl: string): Promise<void> => {
  try { await postToAppsScript({ action: 'alerts_unregister', alert_token: token }, webAppUrl); } catch { /* ignore */ }
};

/**
 * اعلان‌های پس‌زمینه (وقتی برنامه بسته است): یک توکن فقط‌خواندنی از سرور می‌گیرد و کار دوره‌ای
 * اندروید را (هر ~۱۵ دقیقه) برای بررسی تراکنش/چک‌های نیازمند اقدام برنامه‌ریزی می‌کند.
 */
export async function enableBackgroundAlerts(user: { id: number | string }, webAppUrl: string): Promise<void> {
  if (!canUseBackgroundAlerts()) return;
  const userId = String(user.id);
  const generation = ++activationGeneration;
  activeUserId = userId;
  let issuedToken: string | null = null;
  try {
    const stored = readStored();
    let nativeStatus = await Plugin.status();
    if (!isCurrent(generation, userId)) return;

    // Worker may have dropped a revoked/expired native token; do not resurrect its JS cache.
    const cachedValid = stored && stored.userId === userId && Date.now() - stored.at < REFRESH_AFTER_MS;
    let token: string | null = cachedValid && nativeStatus.tokenReady ? stored.token : null;
    if (stored && stored.userId !== userId) {
      clearStored(stored.token);
      await unregisterToken(stored.token, webAppUrl);
      if (!isCurrent(generation, userId)) return;
    } else if (stored && cachedValid && !nativeStatus.tokenReady) {
      clearStored(stored.token);
      await unregisterToken(stored.token, webAppUrl);
      if (!isCurrent(generation, userId)) return;
    }

    if (!token) {
      const r: any = await postToAppsScript({ action: 'alerts_register' }, webAppUrl);
      if (!isCurrent(generation, userId)) {
        if (r?.success && r.alert_token) await unregisterToken(String(r.alert_token), webAppUrl);
        return;
      }
      if (!r?.success || !r.alert_token) return;
      token = String(r.alert_token);
      issuedToken = token;
      try { localStorage.setItem(STORE_KEY, JSON.stringify({ token, userId, at: Date.now() })); } catch { /* ignore */ }
    }

    // اجازه‌ی اعلان: پنجره‌ی خود سیستم داخل برنامه باز می‌شود (بدون رفتن به تنظیمات).
    await Plugin.requestPermission().catch(() => undefined);
    if (!isCurrent(generation, userId)) {
      if (issuedToken) { clearStored(issuedToken); await unregisterToken(issuedToken, webAppUrl); }
      return;
    }

    await queueNative(async () => {
      if (!isCurrent(generation, userId)) return;
      await Plugin.start({ url: webAppUrl, token: token!, userId });
      if (!isCurrent(generation, userId)) await Plugin.stop();
    });
    if (!isCurrent(generation, userId)) {
      if (issuedToken) { clearStored(issuedToken); await unregisterToken(issuedToken, webAppUrl); }
      return;
    }
    await askBatteryOnce(generation, userId);
  } catch (e) {
    if (issuedToken && !isCurrent(generation, userId)) {
      clearStored(issuedToken);
      await unregisterToken(issuedToken, webAppUrl);
    }
    console.warn('Background alerts setup failed:', e);
  }
}

/** هنگام خروج از حساب: عملیات فعال‌سازی قبلی باطل، کار پس‌زمینه متوقف و توکن سمت سرور باطل می‌شود. */
export async function disableBackgroundAlerts(webAppUrl: string): Promise<void> {
  ++activationGeneration;
  activeUserId = null;
  const stored = readStored();
  clearStored();
  if (!canUseBackgroundAlerts()) {
    if (stored?.token) await unregisterToken(stored.token, webAppUrl);
    return;
  }
  await queueNative(() => Plugin.stop());
  if (stored?.token) await unregisterToken(stored.token, webAppUrl);
}

const BATTERY_ASKED_KEY = 'school_finance_battery_asked';

/** یک‌بار (بعد از ورود) درخواست «اجازه‌ی کار در پس‌زمینه» را با پنجره‌ی خود سیستم نشان می‌دهد. */
async function askBatteryOnce(generation: number, userId: string): Promise<void> {
  try {
    if (!isCurrent(generation, userId) || localStorage.getItem(BATTERY_ASKED_KEY)) return;
    const st = await Plugin.status();
    if (!isCurrent(generation, userId) || st.batteryIgnoring) return;
    localStorage.setItem(BATTERY_ASKED_KEY, '1');
    const ok = typeof window !== 'undefined' && typeof window.confirm === 'function'
      ? window.confirm('برای رسیدن اعلان‌ها وقتی برنامه بسته است، باید اجازه‌ی «کار در پس‌زمینه» به برنامه داده شود. در پنجره‌ی بعدی گزینه‌ی «اجازه» را بزنید.')
      : true;
    if (ok && isCurrent(generation, userId)) await Plugin.requestIgnoreBatteryOptimizations();
  } catch { /* ignore */ }
}

export interface AlertsPermissionState { notifications: boolean; batteryIgnoring: boolean; manufacturer: string; tokenReady?: boolean }

export async function getAlertsPermissionState(): Promise<AlertsPermissionState | null> {
  if (!canUseBackgroundAlerts()) return null;
  try { return await Plugin.status(); } catch { return null; }
}

/** دکمه‌ی «فعال‌سازی کامل» در تنظیمات: همه‌ی مجوزها را یکی‌یکی با پنجره‌ی خود سیستم می‌پرسد. */
export async function setupBackgroundAlertsInteractive(user: { id: number | string }, webAppUrl: string): Promise<AlertsPermissionState | null> {
  if (!canUseBackgroundAlerts()) return null;
  try { localStorage.removeItem(BATTERY_ASKED_KEY); } catch { /* ignore */ }
  await enableBackgroundAlerts(user, webAppUrl);
  let st = await getAlertsPermissionState();
  if (st && !st.notifications) {
    try { await Plugin.openNotificationSettings(); } catch { /* ignore */ }
    st = await getAlertsPermissionState();
  }
  if (st && !st.batteryIgnoring) {
    try { await Plugin.requestIgnoreBatteryOptimizations(); } catch { /* ignore */ }
    st = await getAlertsPermissionState();
  }
  return st;
}

export async function openNotificationSettings(): Promise<void> {
  if (canUseBackgroundAlerts()) { try { await Plugin.openNotificationSettings(); } catch { /* ignore */ } }
}

export async function openAutoStartSettings(): Promise<void> {
  if (canUseBackgroundAlerts()) { try { await Plugin.openAutoStartSettings(); } catch { /* ignore */ } }
}

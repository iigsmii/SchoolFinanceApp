import React, { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Download, X, CheckCircle2, AlertTriangle, Zap, Pencil, Save } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { postToAppsScript } from '../services/googleSheets';
import { useBackClose } from '../hooks/useBackClose';
import { canInstallInApp, downloadApk, installApk, DownloadProgress } from '../services/apkUpdater';
import {
  checkDeltaUpdate,
  downloadAndApplyDelta,
  isNativeDeltaAvailable,
  readLocalDeltaState,
  type CheckedDeltaUpdate,
  type DeltaApplyProgress,
} from '../services/deltaUpdater';
import {
  DEFAULT_DELTA_BASE_URL,
  DEFAULT_DELTA_MANIFEST_URL,
  formatDeltaSize,
  formatShortUpdateNotes,
  isVersionNewer,
  MAX_SHORT_NOTES_LENGTH,
} from '../utils/deltaUpdate';
import { toPersianDigits } from '../utils/jalali';
import packageJson from '../../package.json';

export const CURRENT_VERSION = String(packageJson.version);

export type UpdateInfo = {
  version: string;
  apk_url?: string;
  notes?: string;
  force_update?: boolean;
  delta_enabled?: boolean;
  delta_manifest_url?: string;
  delta_base_url?: string;
  native_min_version?: string;
  deltaUpdate?: CheckedDeltaUpdate | null;
};

export function newer(remote: string, local: string) {
  return isVersionNewer(remote, local);
}

/** Resolves either a tiny file-level delta update (preferred on supported Android APKs) or full APK fallback. */
export async function resolveAvailableUpdate(webAppUrl: string): Promise<{
  update: UpdateInfo | null;
  reason?: string;
  localVersion: string;
}> {
  const localState = await readLocalDeltaState().catch(() => ({
    activeVersion: CURRENT_VERSION,
    apkVersion: CURRENT_VERSION,
    manifest: null,
  }));
  const localVersion = newer(localState.activeVersion, CURRENT_VERSION)
    ? localState.activeVersion
    : CURRENT_VERSION;

  const result: any = await postToAppsScript({ action: 'app_version' }, webAppUrl);
  if (!result?.success) {
    return {
      update: null,
      reason: result?.error || 'دریافت وضعیت انتشار از سرور ممکن نشد.',
      localVersion,
    };
  }
  const info = (result.data && typeof result.data === 'object' ? result.data : result) as Partial<UpdateInfo> & {
    release_enabled?: boolean;
  };
  if (info.release_enabled !== true) {
    return {
      update: null,
      reason: 'در حال حاضر مدیر ارشد انتشار نسخه جدید را فعال نکرده است.',
      localVersion,
    };
  }

  const shortNotes = formatShortUpdateNotes(info.notes || '');
  const deltaAllowed = info.delta_enabled !== false;
  const manifestUrl = String(info.delta_manifest_url || DEFAULT_DELTA_MANIFEST_URL).trim();
  const baseUrl = String(info.delta_base_url || DEFAULT_DELTA_BASE_URL).trim();
  const minNativeFromServer = String(info.native_min_version || '').trim();
  const serverNeedsFullApk = Boolean(
    minNativeFromServer && newer(minNativeFromServer, localState.apkVersion || CURRENT_VERSION)
  );

  if (deltaAllowed && isNativeDeltaAvailable() && !serverNeedsFullApk) {
    try {
      const delta = await checkDeltaUpdate(manifestUrl, baseUrl, localVersion);
      if (delta && !delta.needsFullApk && delta.plan.changedFiles.length > 0) {
        return {
          localVersion,
          update: {
            version: delta.remoteManifest.version,
            apk_url: info.apk_url,
            notes: shortNotes,
            force_update: info.force_update === true,
            delta_enabled: true,
            delta_manifest_url: manifestUrl,
            delta_base_url: baseUrl,
            native_min_version: minNativeFromServer || delta.remoteManifest.native_min_version,
            deltaUpdate: delta,
          },
        };
      }
      if (delta && !delta.needsFullApk && delta.plan.changedFiles.length === 0) {
        return { update: null, localVersion };
      }
    } catch {
      // Fall back cleanly to APK link if delta manifest cannot be fetched.
    }
  }

  const remoteVersion = String(info.version || '');
  const hasValidApk = Boolean(info.apk_url && /^https:\/\//i.test(String(info.apk_url)));
  if (!remoteVersion || !newer(remoteVersion, localVersion)) {
    return { update: null, localVersion };
  }
  if (!hasValidApk) {
    return {
      update: null,
      reason: 'بررسی بروزرسانی انجام نشد؛ نشانی فایل بروزرسانی معتبر نیست.',
      localVersion,
    };
  }
  return {
    localVersion,
    update: {
      version: remoteVersion,
      apk_url: String(info.apk_url),
      notes: shortNotes,
      force_update: info.force_update === true,
      delta_enabled: deltaAllowed,
      delta_manifest_url: manifestUrl,
      delta_base_url: baseUrl,
      native_min_version: minNativeFromServer,
      deltaUpdate: null,
    },
  };
}

const formatMb = (bytes: number) => toPersianDigits((bytes / 1048576).toFixed(1));

/** کارت دانلود و نصب: اولویت با آپدیت سریع (فقط تغییرات)، و نمایش خلاصه تغییرات قابل ویرایش توسط مدیر ارشد. */
export const UpdateCard: React.FC<{
  update: UpdateInfo;
  localVersion?: string;
  onDismiss: () => void;
  onBusyChange?: (busy: boolean) => void;
  onNotesUpdated?: (notes: string) => void;
}> = ({ update, localVersion, onDismiss, onBusyChange, onNotesUpdated }) => {
  type Phase = 'idle' | 'downloading' | 'applying' | 'ready' | 'error';
  const { currentUser, webAppUrl } = useApp();
  const isSenior = currentUser?.role === 'senior' || currentUser?.role === 'admin';
  const [phase, setPhase] = useState<Phase>('idle');
  const [progress, setProgress] = useState<DownloadProgress>({ loaded: 0, total: 0 });
  const [deltaProgress, setDeltaProgress] = useState<DeltaApplyProgress>({
    doneFiles: 0,
    totalFiles: update.deltaUpdate?.plan.changedFiles.length || 0,
    downloadedBytes: 0,
    totalBytes: update.deltaUpdate?.plan.downloadBytes || 0,
  });
  const [filePath, setFilePath] = useState('');
  const [message, setMessage] = useState('');
  const [savedNotes, setSavedNotes] = useState(() => formatShortUpdateNotes(update.notes || ''));
  const [editingNotes, setEditingNotes] = useState(false);
  const [draftNotes, setDraftNotes] = useState(() => formatShortUpdateNotes(update.notes || ''));
  const [savingNotes, setSavingNotes] = useState(false);
  const [notesFeedback, setNotesFeedback] = useState<string | null>(null);

  const isDelta = Boolean(update.deltaUpdate && isNativeDeltaAvailable());
  const nativeApk = canInstallInApp();
  const displayLocalVersion = localVersion || CURRENT_VERSION;

  const apkPercent =
    progress.total > 0 ? Math.min(100, Math.round((progress.loaded / progress.total) * 100)) : null;
  const deltaPercent =
    deltaProgress.totalBytes > 0
      ? Math.min(100, Math.round((deltaProgress.downloadedBytes / deltaProgress.totalBytes) * 100))
      : deltaProgress.totalFiles > 0
      ? Math.min(100, Math.round((deltaProgress.doneFiles / deltaProgress.totalFiles) * 100))
      : 0;

  useEffect(() => {
    const clean = formatShortUpdateNotes(update.notes || '');
    setSavedNotes(clean);
    if (!editingNotes) setDraftNotes(clean);
  }, [update.notes, editingNotes]);

  useEffect(() => {
    onBusyChange?.(phase === 'downloading' || phase === 'applying');
  }, [phase, onBusyChange]);

  const startDeltaUpdate = async () => {
    if (!update.deltaUpdate) return;
    setPhase('downloading');
    setMessage('');
    setDeltaProgress({
      doneFiles: 0,
      totalFiles: update.deltaUpdate.plan.changedFiles.length,
      downloadedBytes: 0,
      totalBytes: update.deltaUpdate.plan.downloadBytes,
    });
    try {
      await downloadAndApplyDelta(update.deltaUpdate, (p) => {
        setDeltaProgress(p);
      });
      setPhase('applying');
    } catch (error: any) {
      setPhase('error');
      setMessage(
        error?.message ? String(error.message) : 'دریافت تغییرات انجام نشد؛ اینترنت را بررسی کنید.'
      );
    }
  };

  const startApkDownload = async () => {
    if (!update.apk_url) return;
    setPhase('downloading');
    setMessage('');
    setProgress({ loaded: 0, total: 0 });
    try {
      const path = await downloadApk(update.apk_url, update.version, setProgress);
      setFilePath(path);
      setPhase('ready');
    } catch (error: any) {
      setPhase('error');
      setMessage(
        error?.message
          ? String(error.message)
          : 'دانلود انجام نشد؛ اینترنت را بررسی و دوباره تلاش کنید.'
      );
    }
  };

  const startInstall = async () => {
    setMessage('');
    try {
      const result = await installApk(filePath);
      if (result === 'needs_permission') {
        setMessage(
          'برای نصب، اجازه‌ی «نصب برنامه از این منبع» را در صفحه‌ی بازشده فعال کنید، سپس به برنامه برگردید و دوباره «نصب» را بزنید.'
        );
      }
    } catch (error: any) {
      setMessage(error?.message ? String(error.message) : 'نصب شروع نشد؛ دوباره تلاش کنید.');
    }
  };

  const handleSaveShortNotes = async () => {
    setSavingNotes(true);
    setNotesFeedback(null);
    const cleaned = formatShortUpdateNotes(draftNotes);
    try {
      const res: any = await postToAppsScript(
        { action: 'update_settings', notes_only: true, notes: cleaned },
        webAppUrl
      );
      if (!res?.success) {
        throw new Error(res?.error || res?.message || 'ذخیره خلاصه تغییرات انجام نشد.');
      }
      const persisted = formatShortUpdateNotes(res.notes ?? cleaned);
      setSavedNotes(persisted);
      setDraftNotes(persisted);
      setEditingNotes(false);
      setNotesFeedback('خلاصه تغییرات ذخیره شد.');
      onNotesUpdated?.(persisted);
    } catch (err: any) {
      setNotesFeedback(err?.message || 'ذخیره خلاصه تغییرات ناموفق بود.');
    } finally {
      setSavingNotes(false);
    }
  };

  const deltaPlan = update.deltaUpdate?.plan;

  return (
    <section
      className="w-full max-w-md max-h-[88vh] supports-[height:100dvh]:max-h-[88dvh] rounded-3xl bg-white shadow-2xl flex flex-col overflow-hidden"
      dir="rtl"
    >
      {/* Fixed Header */}
      <div className="shrink-0 flex items-start gap-3 p-5 sm:p-6 pb-3 border-b border-gray-100">
        <div
          className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${
            isDelta ? 'bg-emerald-100 text-emerald-800' : 'bg-purple-100 text-purple-800'
          }`}
        >
          {isDelta ? <Zap className="w-5 h-5" /> : <Download className="w-5 h-5" />}
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="text-base font-black text-[#341648]">
              {update.force_update ? 'به‌روزرسانی ضروری برنامه' : 'نسخه جدید برنامه آماده است'}
            </h2>
            {isDelta && (
              <span className="text-[10px] font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-lg">
                آپدیت سریع · فقط تغییرات
              </span>
            )}
          </div>
          <p className="text-xs sm:text-sm text-gray-600 mt-1">
            نسخه فعلی {toPersianDigits(displayLocalVersion)} · نسخه جدید {toPersianDigits(update.version)}
          </p>
        </div>
        {!update.force_update && phase !== 'downloading' && phase !== 'applying' && (
          <button
            onClick={onDismiss}
            aria-label="بستن"
            className="p-2 rounded-lg hover:bg-gray-100 shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Scrollable Notes & Details */}
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 sm:px-6 py-4 space-y-3">
        {isDelta && deltaPlan && (
          <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2.5 flex items-center justify-between gap-2 text-xs text-emerald-900">
            <span className="font-bold">
              فقط {toPersianDigits(deltaPlan.changedFiles.length)} فایل تغییر کرده دانلود می‌شود
            </span>
            <span className="font-mono font-bold shrink-0" dir="ltr">
              {toPersianDigits(formatDeltaSize(deltaPlan.downloadBytes))}
              {deltaPlan.savingsPercent > 0 ? ` (${toPersianDigits(deltaPlan.savingsPercent)}٪ کمتر)` : ''}
            </span>
          </div>
        )}

        {/* Concise Release Notes + Inline Senior Editor */}
        <div className="rounded-xl bg-gray-50 border border-gray-200 p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-gray-500">خلاصه تغییرات</span>
            {isSenior && !editingNotes && phase !== 'downloading' && phase !== 'applying' && (
              <button
                type="button"
                onClick={() => {
                  setDraftNotes(savedNotes);
                  setNotesFeedback(null);
                  setEditingNotes(true);
                }}
                className="inline-flex items-center gap-1 text-[11px] font-bold text-[#62205f] hover:underline"
              >
                <Pencil className="w-3 h-3" /> ویرایش خلاصه
              </button>
            )}
          </div>

          {editingNotes ? (
            <div className="space-y-2">
              <textarea
                value={draftNotes}
                maxLength={MAX_SHORT_NOTES_LENGTH}
                onChange={(e) => setDraftNotes(e.target.value)}
                rows={3}
                placeholder="مثال: • افزایش سرعت اسکن رسید • رفع خطای پیامک"
                className="w-full rounded-lg border border-purple-200 bg-white px-2.5 py-2 text-xs leading-6 text-gray-800 focus:outline-none focus:ring-2 focus:ring-purple-200"
              />
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] text-gray-500">
                  {toPersianDigits(draftNotes.length)} / {toPersianDigits(MAX_SHORT_NOTES_LENGTH)} نویسه (حداکثر ۴ خط کوتاه)
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={savingNotes}
                    onClick={() => {
                      setEditingNotes(false);
                      setDraftNotes(savedNotes);
                    }}
                    className="px-2.5 py-1 rounded-lg border border-gray-200 bg-white text-[11px] font-bold text-gray-600"
                  >
                    انصراف
                  </button>
                  <button
                    type="button"
                    disabled={savingNotes}
                    onClick={() => void handleSaveShortNotes()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#62205f] text-white text-[11px] font-bold disabled:opacity-50"
                  >
                    <Save className="w-3 h-3" /> {savingNotes ? 'در حال ذخیره...' : 'ذخیره خلاصه'}
                  </button>
                </div>
              </div>
            </div>
          ) : savedNotes ? (
            <div className="text-sm text-gray-700 leading-7 whitespace-pre-wrap break-words">
              {savedNotes}
            </div>
          ) : (
            <div className="text-xs text-gray-400">
              بهبود سرعت و رفع ایرادهای جزئی در این نسخه.
            </div>
          )}

          {notesFeedback && (
            <p className="text-[11px] font-bold text-emerald-700">{notesFeedback}</p>
          )}
        </div>

        {update.force_update && (
          <p className="text-xs font-bold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl p-3 leading-6">
            مدیر ارشد این بروزرسانی را اجباری کرده است؛ تا نصب نسخه جدید امکان ادامه‌ی کار نیست.
          </p>
        )}

        {isDelta ? (
          phase === 'idle' && (
            <p className="text-xs text-gray-600 leading-6">
              بدون نیاز به دانلود کل برنامه، فقط بخش‌های تغییرکرده دریافت و به‌صورت خودکار اعمال می‌شوند.
            </p>
          )
        ) : nativeApk ? (
          phase === 'idle' && (
            <p className="text-xs text-gray-600 leading-6">
              با زدن دکمه‌ی زیر نسخه جدید داخل همین برنامه دانلود می‌شود و بعد از آن می‌توانید همین‌جا نصب کنید.
            </p>
          )
        ) : (
          <p className="text-xs text-gray-600 leading-6">
            برای دریافت نسخه جدید دکمه زیر را بزنید. پس از دانلود، فایل برنامه را باز کنید و گزینه «نصب» را تأیید کنید.
          </p>
        )}

        {message && (
          <div
            className={`text-xs leading-6 rounded-xl border p-3 flex items-start gap-2 ${
              phase === 'error'
                ? 'bg-rose-50 border-rose-200 text-rose-800'
                : 'bg-amber-50 border-amber-200 text-amber-900'
            }`}
          >
            <AlertTriangle className="w-4 h-4 shrink-0 mt-1" />
            <span className="break-words">{message}</span>
          </div>
        )}
      </div>

      {/* Always-Visible Action Footer */}
      <div className="shrink-0 p-4 sm:p-5 pt-3 border-t border-gray-100 bg-white space-y-2.5">
        {isDelta ? (
          <>
            {phase === 'idle' && (
              <button
                onClick={() => void startDeltaUpdate()}
                className="w-full rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white py-3.5 font-bold text-sm flex items-center justify-center gap-2 shadow-sm active:scale-[0.99] transition-transform"
              >
                <Zap className="w-4 h-4" />
                دریافت و اعمال تغییرات ({toPersianDigits(formatDeltaSize(deltaPlan?.downloadBytes || 0))})
              </button>
            )}
            {phase === 'downloading' && (
              <div className="space-y-2" aria-live="polite">
                <div className="flex items-center justify-between text-xs font-bold text-[#341648]">
                  <span>
                    در حال دریافت تغییرات ({toPersianDigits(deltaProgress.doneFiles)} از{' '}
                    {toPersianDigits(deltaProgress.totalFiles)} فایل)
                  </span>
                  <span dir="ltr">{toPersianDigits(deltaPercent)}٪</span>
                </div>
                <div
                  className="h-3 rounded-full bg-gray-100 overflow-hidden"
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={deltaPercent}
                >
                  <div
                    className="h-full rounded-full bg-emerald-600 transition-[width] duration-200"
                    style={{ width: `${deltaPercent}%` }}
                  />
                </div>
                <div className="text-[11px] text-gray-500 text-left" dir="ltr">
                  {toPersianDigits(formatDeltaSize(deltaProgress.downloadedBytes))} /{' '}
                  {toPersianDigits(formatDeltaSize(deltaProgress.totalBytes))}
                </div>
              </div>
            )}
            {phase === 'applying' && (
              <div className="flex items-center justify-center gap-2 py-3 text-sm font-bold text-emerald-700">
                <CheckCircle2 className="w-5 h-5 animate-pulse" /> در حال اعمال نسخه جدید…
              </div>
            )}
            {phase === 'error' && (
              <div className="space-y-2">
                <button
                  onClick={() => void startDeltaUpdate()}
                  className="w-full rounded-xl bg-emerald-700 text-white py-3 font-bold text-sm flex items-center justify-center gap-2"
                >
                  <Zap className="w-4 h-4" /> تلاش دوباره برای دریافت تغییرات
                </button>
                {update.apk_url && /^https:\/\//i.test(update.apk_url) && nativeApk && (
                  <button
                    onClick={() => void startApkDownload()}
                    className="w-full rounded-xl border border-[#e5dde8] bg-white text-[#341648] py-2.5 font-bold text-xs flex items-center justify-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" /> دانلود فایل کامل APK
                  </button>
                )}
              </div>
            )}
            {!update.force_update && phase !== 'downloading' && phase !== 'applying' && (
              <button
                onClick={onDismiss}
                className="w-full text-xs font-bold text-gray-500 py-1.5 hover:text-gray-800"
              >
                بعداً
              </button>
            )}
          </>
        ) : nativeApk ? (
          <>
            {phase === 'idle' && (
              <button
                onClick={() => void startApkDownload()}
                className="w-full rounded-xl bg-[#62205f] text-white py-3.5 font-bold text-sm flex items-center justify-center gap-2 shadow-sm active:scale-[0.99] transition-transform"
              >
                <Download className="w-4 h-4" /> دانلود نسخه جدید
              </button>
            )}
            {phase === 'downloading' && (
              <div className="space-y-2" aria-live="polite">
                <div className="flex items-center justify-between text-xs font-bold text-[#341648]">
                  <span>در حال دانلود…</span>
                  <span dir="ltr">
                    {apkPercent !== null
                      ? `${toPersianDigits(apkPercent)}٪`
                      : `${formatMb(progress.loaded)} MB`}
                  </span>
                </div>
                <div
                  className="h-3 rounded-full bg-gray-100 overflow-hidden"
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={apkPercent ?? undefined}
                >
                  <div
                    className={`h-full rounded-full bg-[#62205f] transition-[width] duration-200 ${
                      apkPercent === null ? 'animate-pulse w-1/3' : ''
                    }`}
                    style={apkPercent !== null ? { width: `${apkPercent}%` } : undefined}
                  />
                </div>
                {progress.total > 0 && (
                  <div className="text-[11px] text-gray-500 text-left" dir="ltr">
                    {formatMb(progress.loaded)} / {formatMb(progress.total)} MB
                  </div>
                )}
              </div>
            )}
            {phase === 'ready' && (
              <div className="space-y-2">
                <div className="flex items-center justify-center gap-2 text-sm font-bold text-emerald-700">
                  <CheckCircle2 className="w-5 h-5" /> دانلود کامل شد
                </div>
                <button
                  onClick={() => void startInstall()}
                  className="w-full rounded-xl bg-emerald-600 text-white py-3.5 font-bold text-sm flex items-center justify-center gap-2 shadow-sm active:scale-[0.99] transition-transform"
                >
                  نصب و بروزرسانی
                </button>
              </div>
            )}
            {phase === 'error' && (
              <button
                onClick={() => void startApkDownload()}
                className="w-full rounded-xl bg-[#62205f] text-white py-3.5 font-bold text-sm flex items-center justify-center gap-2 shadow-sm active:scale-[0.99] transition-transform"
              >
                <Download className="w-4 h-4" /> تلاش دوباره برای دانلود
              </button>
            )}
            {!update.force_update && phase !== 'downloading' && (
              <button
                onClick={onDismiss}
                className="w-full text-xs font-bold text-gray-500 py-1.5 hover:text-gray-800"
              >
                بعداً
              </button>
            )}
          </>
        ) : (
          <a
            href={update.apk_url}
            target="_blank"
            rel="noreferrer"
            className="w-full rounded-xl bg-[#62205f] text-white py-3.5 font-bold text-sm flex items-center justify-center gap-2 shadow-sm"
          >
            <Download className="w-4 h-4" /> دریافت نسخه جدید
          </a>
        )}
      </div>
    </section>
  );
};

/** قاب تمام‌صفحه‌ی کارت بروزرسانی، فقط برای برنامهٔ Android. */
export const UpdateOverlay: React.FC<{
  update: UpdateInfo;
  localVersion?: string;
  onDismiss: () => void;
  onNotesUpdated?: (notes: string) => void;
}> = ({ update, localVersion, onDismiss, onNotesUpdated }) => {
  const [busy, setBusy] = useState(false);
  useBackClose(!update.force_update && !busy, onDismiss);
  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-3 sm:p-4 overflow-y-auto"
      dir="rtl"
    >
      <UpdateCard
        update={update}
        localVersion={localVersion}
        onDismiss={onDismiss}
        onBusyChange={setBusy}
        onNotesUpdated={onNotesUpdated}
      />
    </div>
  );
};

export const AppUpdatePrompt: React.FC = () => {
  const { currentUser, webAppUrl } = useApp();
  const [update, setUpdate] = useState<UpdateInfo | null>(null);
  const [localVersion, setLocalVersion] = useState(CURRENT_VERSION);
  const [dismissed, setDismissed] = useState('');
  const android = Capacitor.getPlatform() === 'android';

  useEffect(() => {
    if (!currentUser || !android) {
      setUpdate(null);
      return;
    }
    let cancelled = false;
    const check = async () => {
      try {
        const res = await resolveAvailableUpdate(webAppUrl);
        if (cancelled) return;
        setLocalVersion(res.localVersion);
        setUpdate(res.update);
      } catch {
        if (!cancelled) setUpdate(null);
      }
    };
    void check();
    const timer = window.setInterval(() => void check(), 300000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [currentUser, webAppUrl, android]);

  // APK releases must never gate the independently updated web/PWA client.
  if (!android || !update || (dismissed === update.version && !update.force_update)) return null;
  return (
    <UpdateOverlay
      update={update}
      localVersion={localVersion}
      onDismiss={() => setDismissed(update.version)}
      onNotesUpdated={(notes) => setUpdate((prev) => (prev ? { ...prev, notes } : prev))}
    />
  );
};


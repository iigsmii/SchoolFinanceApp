import { Capacitor, registerPlugin } from '@capacitor/core';
import {
  computeDeltaPlan,
  isVersionNewer,
  validateDeltaManifest,
  type DeltaManifest,
  type DeltaPlan,
} from '../utils/deltaUpdate';

interface WebDeltaUpdaterPlugin {
  getState(): Promise<{
    activeVersion: string;
    apkVersion: string;
    manifestJson: string;
  }>;
  applyDelta(options: {
    version: string;
    baseUrl: string;
    manifestJson: string;
  }): Promise<{
    applied: boolean;
    downloadedFiles: number;
    downloadedBytes: number;
    reusedFiles: number;
  }>;
  markHealthy(): Promise<void>;
  resetToBundled(): Promise<void>;
  addListener(
    eventName: 'deltaProgress',
    listener: (data: {
      currentFile: string;
      doneFiles: number;
      totalFiles: number;
      downloadedBytes: number;
      totalBytes: number;
    }) => void
  ): Promise<{ remove: () => Promise<void> }>;
}

const WebDeltaUpdater = registerPlugin<WebDeltaUpdaterPlugin>('WebDeltaUpdater');

export interface DeltaApplyProgress {
  doneFiles: number;
  totalFiles: number;
  downloadedBytes: number;
  totalBytes: number;
  currentFile?: string;
}

export interface CheckedDeltaUpdate {
  remoteManifest: DeltaManifest;
  localManifest: DeltaManifest | null;
  plan: DeltaPlan;
  baseUrl: string;
  needsFullApk: boolean;
}

export const isNativeDeltaAvailable = (): boolean =>
  Capacitor.getPlatform() === 'android' && Capacitor.isPluginAvailable('WebDeltaUpdater');

/** Marks the currently running OTA web bundle healthy so automatic crash rollback clears. */
export async function markDeltaBundleHealthy(): Promise<void> {
  if (!isNativeDeltaAvailable()) return;
  try {
    await WebDeltaUpdater.markHealthy();
  } catch {
    /* ignore */
  }
}

/** Reads the device's currently active version and local manifest (falls back to bundled /delta-manifest.json). */
export async function readLocalDeltaState(): Promise<{
  activeVersion: string;
  apkVersion: string;
  manifest: DeltaManifest | null;
}> {
  if (isNativeDeltaAvailable()) {
    try {
      const state = await WebDeltaUpdater.getState();
      let parsed: DeltaManifest | null = null;
      if (state.manifestJson) {
        try {
          parsed = validateDeltaManifest(JSON.parse(state.manifestJson));
        } catch {
          parsed = null;
        }
      }
      if (!parsed) {
        parsed = await fetchLocalBundledManifest();
      }
      return {
        activeVersion: state.activeVersion || state.apkVersion || '0.0.0',
        apkVersion: state.apkVersion || '0.0.0',
        manifest: parsed,
      };
    } catch {
      /* fall through */
    }
  }
  const bundled = await fetchLocalBundledManifest();
  return {
    activeVersion: bundled?.version || '0.0.0',
    apkVersion: bundled?.version || '0.0.0',
    manifest: bundled,
  };
}

async function fetchLocalBundledManifest(): Promise<DeltaManifest | null> {
  try {
    const resp = await fetch('/delta-manifest.json', { cache: 'no-store' });
    if (!resp.ok) return null;
    return validateDeltaManifest(await resp.json());
  } catch {
    return null;
  }
}

/**
 * Fetches the remote delta-manifest.json and computes the exact minimal file diff against the device.
 */
export async function checkDeltaUpdate(
  manifestUrl: string,
  baseUrl: string,
  currentAppVersion: string
): Promise<CheckedDeltaUpdate | null> {
  const cleanManifestUrl = String(manifestUrl || '').trim();
  const cleanBaseUrl = String(baseUrl || '').trim().replace(/\/+$/, '');
  if (!/^https:\/\//i.test(cleanManifestUrl) || !/^https:\/\//i.test(cleanBaseUrl)) return null;

  const sep = cleanManifestUrl.includes('?') ? '&' : '?';
  const resp = await fetch(`${cleanManifestUrl}${sep}_t=${Date.now()}`, { cache: 'no-store' });
  if (!resp.ok) return null;

  const remoteManifest = validateDeltaManifest(await resp.json().catch(() => null));
  if (!remoteManifest) return null;

  const localState = await readLocalDeltaState();
  const effectiveLocalVersion =
    isVersionNewer(localState.activeVersion, currentAppVersion)
      ? localState.activeVersion
      : currentAppVersion;

  if (!isVersionNewer(remoteManifest.version, effectiveLocalVersion)) {
    return null;
  }

  const needsFullApk = Boolean(
    remoteManifest.native_min_version &&
      isVersionNewer(remoteManifest.native_min_version, localState.apkVersion || currentAppVersion)
  );

  const plan = computeDeltaPlan(remoteManifest, localState.manifest);
  return {
    remoteManifest,
    localManifest: localState.manifest,
    plan,
    baseUrl: cleanBaseUrl,
    needsFullApk,
  };
}

/**
 * Downloads ONLY changed files via native WebDeltaUpdater plugin, verifies SHA-256 of every file,
 * swaps atomically, and reloads Capacitor straight into the updated bundle.
 */
export async function downloadAndApplyDelta(
  update: CheckedDeltaUpdate,
  onProgress?: (p: DeltaApplyProgress) => void
): Promise<void> {
  if (!isNativeDeltaAvailable()) {
    throw new Error('آپدیت سریع (فقط تغییرات) روی این نسخه اندروید فعال نیست؛ از دریافت APK استفاده کنید.');
  }
  const listener = onProgress
    ? await WebDeltaUpdater.addListener('deltaProgress', (ev) => {
        onProgress({
          doneFiles: Number(ev.doneFiles) || 0,
          totalFiles: Number(ev.totalFiles) || update.plan.changedFiles.length,
          downloadedBytes: Number(ev.downloadedBytes) || 0,
          totalBytes: Number(ev.totalBytes) || update.plan.downloadBytes,
          currentFile: ev.currentFile,
        });
      })
    : null;
  try {
    await WebDeltaUpdater.applyDelta({
      version: update.remoteManifest.version,
      baseUrl: update.baseUrl,
      manifestJson: JSON.stringify(update.remoteManifest),
    });
  } finally {
    if (listener) await listener.remove();
  }
}

import { Capacitor, registerPlugin } from '@capacitor/core';
import type { User } from '../types';
import { hasOfflineCredential, sanitizeUserForOffline } from './offlineAuth';

const BIOMETRIC_ENABLED_KEY = 'school_finance_biometric_enabled';
const BIOMETRIC_PROFILES_KEY = 'school_finance_biometric_profiles_v1';

interface NativeBiometricPlugin {
  isAvailable(): Promise<{ available: boolean; reason?: string }>;
  authenticate(options: {
    title?: string;
    subtitle?: string;
    description?: string;
    negativeButtonText?: string;
  }): Promise<{ authenticated: boolean }>;
}

const NativeBiometric = registerPlugin<NativeBiometricPlugin>('NativeBiometric');

export type BiometricMode = 'native' | 'webauthn' | 'none';

export interface BiometricSupport {
  supported: boolean;
  mode: BiometricMode;
  label: string;
}

export interface BiometricProfile {
  v: 1;
  username: string;
  mode: 'native' | 'webauthn';
  credentialId?: string;
  user: User;
  enrolledAt: number;
}

function getStorage(override?: Storage): Storage | null {
  if (override) return override;
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(b64u: string): Uint8Array {
  const padded = b64u.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64u.length + 3) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function randomChallenge(len = 32): Uint8Array {
  const buf = new Uint8Array(len);
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(buf);
  } else {
    for (let i = 0; i < len; i++) buf[i] = Math.floor(Math.random() * 256);
  }
  return buf;
}

function encodeUtf8(text: string): Uint8Array {
  if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(text);
  const escaped = unescape(encodeURIComponent(text));
  const out = new Uint8Array(escaped.length);
  for (let i = 0; i < escaped.length; i++) out[i] = escaped.charCodeAt(i);
  return out;
}

/** Biometric login preference (defaults to enabled = true until toggled off in Settings). */
export function isBiometricEnabled(storageOverride?: Storage): boolean {
  const storage = getStorage(storageOverride);
  if (!storage) return true;
  const val = storage.getItem(BIOMETRIC_ENABLED_KEY);
  return val === null ? true : val === '1';
}

export function setBiometricEnabledPref(enabled: boolean, storageOverride?: Storage): void {
  const storage = getStorage(storageOverride);
  if (!storage) return;
  try {
    storage.setItem(BIOMETRIC_ENABLED_KEY, enabled ? '1' : '0');
  } catch {
    /* ignore */
  }
}

function readProfiles(storage: Storage | null): Record<string, BiometricProfile> {
  if (!storage) return {};
  try {
    const raw = storage.getItem(BIOMETRIC_PROFILES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeProfiles(storage: Storage | null, map: Record<string, BiometricProfile>): void {
  if (!storage) return;
  try {
    storage.setItem(BIOMETRIC_PROFILES_KEY, JSON.stringify(map));
  } catch {
    /* ignore */
  }
}

export function listBiometricProfiles(storageOverride?: Storage): BiometricProfile[] {
  const storage = getStorage(storageOverride);
  const map = readProfiles(storage);
  return Object.values(map)
    .filter((p) => p && p.v === 1 && p.username && p.user && p.user.active !== false && hasOfflineCredential(p.username, storageOverride))
    .sort((a, b) => (b.enrolledAt || 0) - (a.enrolledAt || 0));
}

export function hasBiometricEnrollment(username: string, storageOverride?: Storage): boolean {
  const key = String(username || '').trim();
  if (!key) return false;
  const storage = getStorage(storageOverride);
  const profile = readProfiles(storage)[key];
  return !!(profile && profile.v === 1 && profile.user && hasOfflineCredential(key, storageOverride));
}

export function removeBiometricEnrollment(username?: string, storageOverride?: Storage): void {
  const storage = getStorage(storageOverride);
  if (!username) {
    try {
      storage?.removeItem(BIOMETRIC_PROFILES_KEY);
    } catch {
      /* ignore */
    }
    return;
  }
  const key = String(username).trim();
  const map = readProfiles(storage);
  if (map[key]) {
    delete map[key];
    writeProfiles(storage, map);
  }
}

export async function detectBiometricSupport(): Promise<BiometricSupport> {
  try {
    if (Capacitor.getPlatform() === 'android' && Capacitor.isPluginAvailable('NativeBiometric')) {
      const res = await NativeBiometric.isAvailable();
      if (res?.available) {
        return { supported: true, mode: 'native', label: 'حسگر اثر انگشت گوشی (اندروید)' };
      }
    }
  } catch {
    /* fall through to WebAuthn */
  }

  try {
    if (
      typeof window !== 'undefined' &&
      window.isSecureContext &&
      typeof PublicKeyCredential !== 'undefined' &&
      typeof PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable === 'function'
    ) {
      const available = await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
      if (available) {
        return { supported: true, mode: 'webauthn', label: 'اثر انگشت / تشخیص چهره دستگاه (WebAuthn)' };
      }
    }
  } catch {
    /* unsupported */
  }

  return { supported: false, mode: 'none', label: '' };
}

function mapBiometricError(err: any): string {
  const name = String(err?.name || '');
  const msg = String(err?.message || '').toLowerCase();
  if (name === 'NotAllowedError' || msg.includes('cancel') || msg.includes('لغو')) {
    return 'تأیید اثر انگشت لغو شد یا در این پنجره مجاز نبود.';
  }
  if (name === 'SecurityError' || msg.includes('publickey-credentials')) {
    return 'دسترسی به سنسور اثر انگشت در این محیط محدود شده است؛ از نسخه نصب‌شده یا مرورگر مستقیم استفاده کنید.';
  }
  if (name === 'InvalidStateError') {
    return 'اثر انگشت این حساب قبلاً ثبت شده است.';
  }
  return err?.message ? String(err.message) : 'تأیید اثر انگشت انجام نشد.';
}

/** Silently binds a native Android profile upon password login when biometric login is enabled. */
export async function syncBiometricProfileOnPasswordLogin(
  user: User,
  storageOverride?: Storage
): Promise<void> {
  if (!isBiometricEnabled(storageOverride)) return;
  const key = String(user.username || '').trim();
  if (!key || !hasOfflineCredential(key, storageOverride)) return;
  const storage = getStorage(storageOverride);
  const profiles = readProfiles(storage);

  if (profiles[key]) {
    profiles[key] = { ...profiles[key], user: sanitizeUserForOffline(user) };
    writeProfiles(storage, profiles);
    return;
  }

  const support = await detectBiometricSupport();
  if (support.mode === 'native') {
    profiles[key] = {
      v: 1,
      username: key,
      mode: 'native',
      user: sanitizeUserForOffline(user),
      enrolledAt: Date.now(),
    };
    writeProfiles(storage, profiles);
  }
}

export async function enrollBiometricUser(
  user: User,
  storageOverride?: Storage
): Promise<{ ok: true; mode: 'native' | 'webauthn' } | { ok: false; error: string }> {
  const key = String(user.username || '').trim();
  if (!key) return { ok: false, error: 'نام کاربری معتبر نیست.' };
  if (!hasOfflineCredential(key, storageOverride)) {
    return { ok: false, error: 'ابتدا باید یک‌بار با رمز عبور وارد این دستگاه شوید.' };
  }

  const support = await detectBiometricSupport();
  if (!support.supported || support.mode === 'none') {
    return { ok: false, error: 'سنسور اثر انگشت یا قفل زیست‌سنجی روی این دستگاه/مرورگر در دسترس نیست.' };
  }

  const storage = getStorage(storageOverride);
  const profiles = readProfiles(storage);

  if (support.mode === 'native') {
    try {
      const auth = await NativeBiometric.authenticate({
        title: 'فعال‌سازی ورود با اثر انگشت',
        subtitle: `حساب ${user.name}`,
        description: 'اثر انگشت خود را برای فعال‌سازی ورود سریع لمس کنید',
        negativeButtonText: 'انصراف',
      });
      if (!auth?.authenticated) {
        return { ok: false, error: 'تأیید اثر انگشت تکمیل نشد.' };
      }
      profiles[key] = {
        v: 1,
        username: key,
        mode: 'native',
        user: sanitizeUserForOffline(user),
        enrolledAt: Date.now(),
      };
      writeProfiles(storage, profiles);
      return { ok: true, mode: 'native' };
    } catch (err) {
      return { ok: false, error: mapBiometricError(err) };
    }
  }

  // WebAuthn registration
  try {
    const challenge = randomChallenge(32);
    const cred = (await navigator.credentials.create({
      publicKey: {
        challenge: challenge as BufferSource,
        rp: { name: 'سامانه حسابداری مدرسة القرآن' },
        user: {
          id: encodeUtf8(key) as BufferSource,
          name: key,
          displayName: user.name || key,
        },
        pubKeyCredParams: [
          { alg: -7, type: 'public-key' },
          { alg: -257, type: 'public-key' },
        ],
        authenticatorSelection: {
          authenticatorAttachment: 'platform',
          userVerification: 'required',
          residentKey: 'preferred',
        },
        timeout: 60000,
      },
    })) as PublicKeyCredential | null;

    if (!cred?.rawId) {
      return { ok: false, error: 'ثبت اثر انگشت توسط دستگاه تکمیل نشد.' };
    }

    const credentialId = bytesToBase64Url(new Uint8Array(cred.rawId));
    profiles[key] = {
      v: 1,
      username: key,
      mode: 'webauthn',
      credentialId,
      user: sanitizeUserForOffline(user),
      enrolledAt: Date.now(),
    };
    writeProfiles(storage, profiles);
    return { ok: true, mode: 'webauthn' };
  } catch (err) {
    return { ok: false, error: mapBiometricError(err) };
  }
}

export async function verifyBiometricLogin(
  username: string,
  storageOverride?: Storage
): Promise<{ ok: true; user: User } | { ok: false; error: string }> {
  if (!isBiometricEnabled(storageOverride)) {
    return { ok: false, error: 'ورود با اثر انگشت در تنظیمات برنامه غیرفعال شده است.' };
  }

  const key = String(username || '').trim();
  if (!key) {
    return { ok: false, error: 'نام کاربری را انتخاب یا وارد کنید.' };
  }
  if (!hasOfflineCredential(key, storageOverride)) {
    return { ok: false, error: 'اطلاعات ورود این حساب هنوز روی دستگاه ذخیره نشده است؛ ابتدا یک‌بار با رمز عبور وارد شوید.' };
  }

  const storage = getStorage(storageOverride);
  const profile = readProfiles(storage)[key];
  if (!profile || !profile.user || profile.user.active === false) {
    return { ok: false, error: 'اثر انگشت برای این حساب روی دستگاه ثبت نشده است.' };
  }

  const support = await detectBiometricSupport();
  if (!support.supported || support.mode === 'none') {
    return { ok: false, error: 'احراز هویت اثر انگشت روی این دستگاه در دسترس نیست.' };
  }

  if (profile.mode === 'native' && support.mode === 'native') {
    try {
      const res = await NativeBiometric.authenticate({
        title: 'ورود به سامانه حسابداری',
        subtitle: profile.user.name || key,
        description: 'برای ورود به سامانه، حسگر اثر انگشت را لمس کنید',
        negativeButtonText: 'استفاده از رمز عبور',
      });
      if (!res?.authenticated) {
        return { ok: false, error: 'اثر انگشت تأیید نشد.' };
      }
      return { ok: true, user: sanitizeUserForOffline(profile.user) };
    } catch (err) {
      return { ok: false, error: mapBiometricError(err) };
    }
  }

  if (profile.mode === 'webauthn' && profile.credentialId && support.mode === 'webauthn') {
    try {
      const challenge = randomChallenge(32);
      const assertion = (await navigator.credentials.get({
        publicKey: {
          challenge: challenge as BufferSource,
          allowCredentials: [
            {
              id: base64UrlToBytes(profile.credentialId) as BufferSource,
              type: 'public-key',
              transports: ['internal'],
            },
          ],
          userVerification: 'required',
          timeout: 60000,
        },
      })) as PublicKeyCredential | null;

      if (!assertion?.rawId) {
        return { ok: false, error: 'تأیید اثر انگشت انجام نشد.' };
      }
      const gotId = bytesToBase64Url(new Uint8Array(assertion.rawId));
      if (gotId !== profile.credentialId) {
        return { ok: false, error: 'شناسه اثر انگشت با حساب انتخاب‌شده هم‌خوانی ندارد.' };
      }
      return { ok: true, user: sanitizeUserForOffline(profile.user) };
    } catch (err) {
      return { ok: false, error: mapBiometricError(err) };
    }
  }

  return {
    ok: false,
    error: 'اثر انگشت ثبت‌شده با این مرورگر/دستگاه سازگار نیست؛ لطفاً با رمز عبور وارد شوید و دوباره در تنظیمات ثبت کنید.',
  };
}

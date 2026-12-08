import { User } from '../types';

const OFFLINE_AUTH_KEY = 'school_finance_offline_auth_v1';
const OFFLINE_ATTEMPTS_KEY = 'school_finance_offline_attempts_v1';
const PBKDF2_ITERATIONS = 100000;
const FALLBACK_ITERATIONS = 10000;
const MAX_OFFLINE_ATTEMPTS = 8;
const ATTEMPT_WINDOW_MS = 15 * 60 * 1000;

export interface OfflineAuthEntry {
  v: 1;
  algo: 'pbkdf2-sha256' | 'iter-sha256';
  iterations: number;
  salt: string;
  hash: string;
  updatedAt: number;
  user: User;
}

export type OfflineVerifyResult =
  | { ok: true; user: User }
  | { ok: false; reason: 'missing' | 'credentials' | 'locked'; error: string };

function getStorage(override?: Storage): Storage | null {
  if (override) return override;
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

function bytesToHex(bytes: Uint8Array): string {
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.length % 2 === 0 ? hex : `0${hex}`;
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16) || 0;
  }
  return out;
}

function generateSaltHex(len = 16): string {
  const buf = new Uint8Array(len);
  const cryptoObj = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;
  if (cryptoObj?.getRandomValues) {
    cryptoObj.getRandomValues(buf);
  } else {
    for (let i = 0; i < len; i++) {
      buf[i] = Math.floor(Math.random() * 256);
    }
  }
  return bytesToHex(buf);
}

/** Standard FIPS 180-4 SHA-256 in pure JS as fallback when WebCrypto SubtleCrypto is unavailable. */
function sha256Bytes(input: Uint8Array): Uint8Array {
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);

  const bitLen = input.length * 8;
  const paddedLen = Math.ceil((input.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(input);
  padded[input.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  const H = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const W = new Uint32Array(64);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      W[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = ((W[i - 15] >>> 7) | (W[i - 15] << 25)) ^ ((W[i - 15] >>> 18) | (W[i - 15] << 14)) ^ (W[i - 15] >>> 3);
      const s1 = ((W[i - 2] >>> 17) | (W[i - 2] << 15)) ^ ((W[i - 2] >>> 19) | (W[i - 2] << 13)) ^ (W[i - 2] >>> 10);
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
    }

    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[i] + W[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g; g = f; f = e;
      e = (d + temp1) >>> 0;
      d = c; c = b; b = a;
      a = (temp1 + temp2) >>> 0;
    }
    H[0] = (H[0] + a) >>> 0;
    H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0;
    H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0;
    H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0;
    H[7] = (H[7] + h) >>> 0;
  }

  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  for (let i = 0; i < 8; i++) outView.setUint32(i * 4, H[i], false);
  return out;
}

function encodeUtf8(text: string): Uint8Array {
  if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(text);
  const escaped = unescape(encodeURIComponent(text));
  const bytes = new Uint8Array(escaped.length);
  for (let i = 0; i < escaped.length; i++) bytes[i] = escaped.charCodeAt(i);
  return bytes;
}

async function deriveVerifier(
  password: string,
  saltHex: string,
  algo?: 'pbkdf2-sha256' | 'iter-sha256',
  iterations?: number
): Promise<{ algo: 'pbkdf2-sha256' | 'iter-sha256'; iterations: number; hash: string }> {
  const subtle = typeof globalThis !== 'undefined' ? globalThis.crypto?.subtle : undefined;
  const wantAlgo = algo || (subtle ? 'pbkdf2-sha256' : 'iter-sha256');

  if (wantAlgo === 'pbkdf2-sha256' && subtle) {
    const iters = iterations || PBKDF2_ITERATIONS;
    const salt = hexToBytes(saltHex);
    const keyMaterial = await subtle.importKey(
      'raw',
      encodeUtf8(password) as BufferSource,
      'PBKDF2',
      false,
      ['deriveBits']
    );
    const derived = await subtle.deriveBits(
      { name: 'PBKDF2', salt: salt as BufferSource, iterations: iters, hash: 'SHA-256' },
      keyMaterial,
      256
    );
    return { algo: 'pbkdf2-sha256', iterations: iters, hash: bytesToHex(new Uint8Array(derived)) };
  }

  const iters = iterations || FALLBACK_ITERATIONS;
  const saltBytes = hexToBytes(saltHex);
  const pwBytes = encodeUtf8(password);
  const initial = new Uint8Array(saltBytes.length + pwBytes.length + 1);
  initial.set(saltBytes, 0);
  initial[saltBytes.length] = 0x3a;
  initial.set(pwBytes, saltBytes.length + 1);
  let digest = sha256Bytes(initial);
  const roundBuf = new Uint8Array(digest.length + saltBytes.length);
  roundBuf.set(saltBytes, digest.length);
  for (let i = 1; i < iters; i++) {
    roundBuf.set(digest, 0);
    digest = sha256Bytes(roundBuf);
  }
  return { algo: 'iter-sha256', iterations: iters, hash: bytesToHex(digest) };
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export function sanitizeUserForOffline(user: User): User {
  return {
    id: user.id,
    name: user.name,
    username: String(user.username || '').trim(),
    role: user.role === 'admin' ? 'senior' : user.role,
    school_id: user.school_id,
    school_ids: Array.isArray(user.school_ids) ? [...user.school_ids] : undefined,
    school_name: user.school_name,
    active: user.active !== false,
    gender: user.gender,
  };
}

function readMap(storage: Storage | null): Record<string, OfflineAuthEntry> {
  if (!storage) return {};
  try {
    const raw = storage.getItem(OFFLINE_AUTH_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeMap(storage: Storage | null, map: Record<string, OfflineAuthEntry>): void {
  if (!storage) return;
  try {
    storage.setItem(OFFLINE_AUTH_KEY, JSON.stringify(map));
  } catch {
    // Ignore quota errors cleanly.
  }
}

function readAttempts(storage: Storage | null): Record<string, { count: number; windowStart: number }> {
  if (!storage) return {};
  try {
    const raw = storage.getItem(OFFLINE_ATTEMPTS_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeAttempts(storage: Storage | null, attempts: Record<string, { count: number; windowStart: number }>): void {
  if (!storage) return;
  try {
    storage.setItem(OFFLINE_ATTEMPTS_KEY, JSON.stringify(attempts));
  } catch {
    // Ignore storage errors cleanly.
  }
}

export function resetOfflineLoginAttempts(username: string, storageOverride?: Storage): void {
  const key = String(username || '').trim();
  if (!key) return;
  const storage = getStorage(storageOverride);
  const attempts = readAttempts(storage);
  if (attempts[key]) {
    delete attempts[key];
    writeAttempts(storage, attempts);
  }
}

export function hasOfflineCredential(username: string, storageOverride?: Storage): boolean {
  const key = String(username || '').trim();
  if (!key) return false;
  const map = readMap(getStorage(storageOverride));
  const entry = map[key];
  return !!(entry && entry.v === 1 && entry.salt && entry.hash && entry.user);
}

/**
 * Stores a salted cryptographic password verifier alongside the sanitized user profile so
 * subsequent logins succeed offline even without plaintext password persistence.
 */
export async function saveOfflineCredential(user: User, password: string, storageOverride?: Storage): Promise<void> {
  const key = String(user.username || '').trim();
  if (!key || !password) return;
  const storage = getStorage(storageOverride);
  if (!storage) return;

  const salt = generateSaltHex(16);
  const derived = await deriveVerifier(password, salt);
  const map = readMap(storage);
  map[key] = {
    v: 1,
    algo: derived.algo,
    iterations: derived.iterations,
    salt,
    hash: derived.hash,
    updatedAt: Date.now(),
    user: sanitizeUserForOffline(user),
  };
  writeMap(storage, map);
  resetOfflineLoginAttempts(key, storage);
}

export function removeOfflineCredential(username: string, storageOverride?: Storage): void {
  const key = String(username || '').trim();
  if (!key) return;
  const storage = getStorage(storageOverride);
  const map = readMap(storage);
  if (map[key]) {
    delete map[key];
    writeMap(storage, map);
  }
}

export async function verifyOfflineCredential(
  username: string,
  password: string,
  storageOverride?: Storage
): Promise<OfflineVerifyResult> {
  const key = String(username || '').trim();
  if (!key || !password) {
    return { ok: false, reason: 'credentials', error: 'نام کاربری و رمز عبور الزامی است.' };
  }
  const storage = getStorage(storageOverride);
  const now = Date.now();
  const attempts = readAttempts(storage);
  const rec = attempts[key];
  if (rec && now - rec.windowStart < ATTEMPT_WINDOW_MS && rec.count >= MAX_OFFLINE_ATTEMPTS) {
    return {
      ok: false,
      reason: 'locked',
      error: 'تلاش‌های ورود بیش از حد مجاز است؛ ۱۵ دقیقه بعد دوباره تلاش کنید.',
    };
  }

  const map = readMap(storage);
  const entry = map[key];
  if (!entry || entry.v !== 1 || !entry.salt || !entry.hash || !entry.user) {
    return {
      ok: false,
      reason: 'missing',
      error: 'این حساب هنوز با اینترنت روی این دستگاه وارد نشده است؛ برای اولین ورود اتصال اینترنت لازم است.',
    };
  }

  if (entry.user.active === false) {
    return {
      ok: false,
      reason: 'credentials',
      error: 'حساب کاربری غیرفعال است.',
    };
  }

  const computed = await deriveVerifier(password, entry.salt, entry.algo, entry.iterations);
  if (!constantTimeEqual(computed.hash, entry.hash)) {
    const withinWindow = rec && now - rec.windowStart < ATTEMPT_WINDOW_MS;
    attempts[key] = {
      count: withinWindow ? rec.count + 1 : 1,
      windowStart: withinWindow ? rec.windowStart : now,
    };
    writeAttempts(storage, attempts);
    return {
      ok: false,
      reason: 'credentials',
      error: 'نام کاربری یا رمز عبور اشتباه است.',
    };
  }

  resetOfflineLoginAttempts(key, storage || undefined);
  return { ok: true, user: sanitizeUserForOffline(entry.user) };
}

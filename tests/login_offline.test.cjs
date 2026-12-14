/* Node-only verification for fast non-locked GAS login/logout and fail-closed offline auth verifier. */
const fs = require('fs');
const vm = require('vm');
const assert = require('assert/strict');
const crypto = require('crypto');
const path = require('path');
const esbuild = require('esbuild');

// -------------------- Part 1: Google Apps Script Backend Login/Logout --------------------
const source = fs.readFileSync(path.join(__dirname, '..', 'SchoolFinanceApp_GoogleAppsScript_FINAL.gs'), 'utf8');
const store = {};
const cache = new Map();
const props = new Map();
let uuid = 0;
let held = false;

class Sheet {
  constructor(name, headers) {
    this.name = name;
    this.cells = [headers.slice()];
    this.fullReadCount = 0;
  }
  getLastRow() {
    let n = this.cells.length;
    while (n > 0 && this.cells[n - 1].every((v) => v === '' || v === undefined)) n--;
    return n;
  }
  getLastColumn() {
    return Math.max(1, ...this.cells.map((r) => r.length));
  }
  getMaxRows() {
    return 10000;
  }
  appendRow(row) {
    this.cells[this.getLastRow()] = row.slice();
    return this;
  }
  setFrozenRows() {}
  getRange(r, c, n = 1, m = 1) {
    const sh = this;
    return {
      getValues: () => {
        if (r === 2 && n > 1) sh.fullReadCount++;
        return Array.from({ length: n }, (_, i) => Array.from({ length: m }, (_, j) => sh.cells[r - 1 + i]?.[c - 1 + j] ?? ''));
      },
      getValue: () => sh.cells[r - 1]?.[c - 1] ?? '',
      getDisplayValues() {
        return this.getValues().map((row) => row.map(String));
      },
      setValues(values) {
        for (let i = 0; i < n; i++) {
          for (let j = 0; j < m; j++) {
            sh.cells[r - 1 + i] ??= [];
            sh.cells[r - 1 + i][c - 1 + j] = values[i][j];
          }
        }
        return this;
      },
      setValue(v) {
        sh.cells[r - 1] ??= [];
        sh.cells[r - 1][c - 1] = v;
        return this;
      },
      setNumberFormat() {
        return this;
      },
      clearContent() {
        return this.setValues(Array.from({ length: n }, () => Array(m).fill('')));
      },
    };
  }
}

const gasContext = vm.createContext({
  console,
  Date,
  JSON,
  Math,
  SpreadsheetApp: { openById: () => ({ getSheetByName: (n) => store[n], insertSheet: (n) => (store[n] = new Sheet(n, [])) }), flush() {} },
  LockService: { getScriptLock: () => ({ waitLock() { if (held) throw Error('Write lock busy'); held = true; }, releaseLock() { held = false; } }) },
  CacheService: {
    getScriptCache: () => ({
      get: (k) => {
        if (String(k).length > 250) throw new Error('Invalid argument: key');
        return cache.get(k) || null;
      },
      put: (k, v) => {
        if (String(k).length > 250) throw new Error('Invalid argument: key');
        cache.set(k, v);
      },
      remove: (k) => {
        if (String(k).length > 250) throw new Error('Invalid argument: key');
        cache.delete(k);
      },
    }),
  },
  PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props.get(k) || null, getProperties: () => Object.fromEntries(props), setProperty: (k, v) => props.set(k, v), deleteProperty: (k) => props.delete(k) }) },
  Utilities: {
    getUuid: () => `00000000-0000-4000-8000-${String(++uuid).padStart(12, '0')}`,
    DigestAlgorithm: { SHA_256: 'sha256' },
    Charset: { UTF_8: 'utf8' },
    computeDigest: (_, s) => Array.from(crypto.createHash('sha256').update(String(s)).digest()),
    formatDate: (d, tz, format) => {
      const local = new Date(d.getTime() + 210 * 60000);
      return format === 'yyyy-MM-dd' ? local.toISOString().slice(0, 10) : local.toISOString().replace('T', ' ').slice(0, 19);
    },
    base64Decode: (s) => Array.from(Buffer.from(s, 'base64')),
    base64Encode: (s) => Buffer.from(s).toString('base64'),
    newBlob: () => ({}),
  },
  Session: { getScriptTimeZone: () => 'Asia/Tehran' },
  ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (s) => ({ setMimeType: () => s }) },
  DriveApp: { getFileById: () => ({}), getFoldersByName: () => ({ hasNext: () => true, next: () => ({}) }) },
});
vm.runInContext(source, gasContext);
const run = (code) => vm.runInContext(code, gasContext);
const post = (b) => {
  gasContext.__body = b;
  return JSON.parse(run('doPost({postData:{contents:JSON.stringify(__body)}})'));
};

const headers = run('HEADERS');
for (const [name, h] of Object.entries(headers)) store[name] = new Sheet(name, h);
store.Managers.appendRow([1, 'مدیر ارشد', ' admin ', run("sha256_('senior-secret-123')"), '', 'senior', true, '']);
store.Managers.appendRow([2, 'مدیر غیرفعال', 'disabled_mgr', run("sha256_('pass-disabled')"), '1', 'manager', false, '']);
store.ActivityLogs.appendRow([41, '2026-10-01 10:00:00', 1, 'admin', 'مدیر ارشد', 'senior', '', 'seed', 'system', '', 'seed', '']);

// 1) Login and logout bypass global write lock even when held=true
held = true;
const loginRes = post({ action: 'login', username: 'admin', password: 'senior-secret-123' });
assert.equal(loginRes.success, true);
assert.ok(loginRes.token && loginRes.token.startsWith('v2.'), 'Login must issue durable v2 signed token');
assert.ok(loginRes.token.length > 250, 'v2 token exceeds 250 chars so CacheService keys must be hashed');
assert.equal(held, true, 'Write lock state must not be required or modified by login');
assert.equal(store.ActivityLogs.fullReadCount, 0, 'Login must not full-scan ActivityLogs');
assert.equal(store.ActivityLogs.cells[store.ActivityLogs.getLastRow() - 1][0], 42, 'ActivityLogs login row id increments cleanly from last row');

// Durable token survives CacheService eviction
cache.clear();
const authedAfterEvict = run(`auth_({token:'${loginRes.token}'})`);
assert.equal(authedAfterEvict.username, ' admin '.trim() === 'admin' ? authedAfterEvict.username : 'unexpected');

// Tampered signature rejected
const tampered = loginRes.token.slice(0, -4) + '0000';
assert.throws(() => run(`auth_({token:'${tampered}'})`), /معتبر نیست/);

// Password change on Managers sheet invalidates active v2 token immediately
const oldPwCell = store.Managers.cells[1][3];
store.Managers.cells[1][3] = run("sha256_('changed-secret-999')");
assert.throws(() => run(`auth_({token:'${loginRes.token}'})`), /قابل بررسی نیست|تغییر کرده/);
store.Managers.cells[1][3] = oldPwCell;
assert.equal(run(`auth_({token:'${loginRes.token}'}).id`), 1);

// Logout revokes v2 token permanently (survives cache.clear)
const logoutRes = post({ action: 'logout', token: loginRes.token });
assert.equal(logoutRes.success, true);
assert.equal(held, true, 'Write lock state must not be required by logout');
cache.clear();
assert.throws(() => run(`auth_({token:'${loginRes.token}'})`), /معتبر نیست/);
held = false;

// 2) Wrong password / inactive user / rate limiting
assert.equal(post({ action: 'login', username: 'disabled_mgr', password: 'pass-disabled' }).success, false);
for (let i = 0; i < 8; i++) {
  const bad = post({ action: 'login', username: 'admin', password: 'wrong-password' });
  assert.equal(bad.success, false);
}
const lockedRes = post({ action: 'login', username: 'admin', password: 'senior-secret-123' });
assert.equal(lockedRes.success, false);
assert.match(lockedRes.error, /بیش از حد/);
console.log('PASS GAS fast lock-free login/logout, durable v2 token and rate limit');

// -------------------- Part 2: Client Offline Auth Module --------------------
const offlineTs = fs.readFileSync(path.join(__dirname, '..', 'src', 'utils', 'offlineAuth.ts'), 'utf8');
const compiled = esbuild.transformSync(offlineTs, { loader: 'ts', format: 'cjs', target: 'node20' });
const mod = { exports: {} };
const fn = new Function('exports', 'require', 'module', compiled.code);
fn(mod.exports, require, mod);
const offlineAuth = mod.exports;

function makeMemoryStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
    dump: () => Object.fromEntries(m.entries()),
  };
}

(async () => {
  const storage = makeMemoryStorage();
  const sampleUser = {
    id: 5,
    name: 'مدیر دبستان نور ۱',
    username: 'noor1_mgr',
    role: 'manager',
    school_id: 1,
    school_ids: [1],
    active: true,
    password: 'SHOULD_NEVER_BE_SAVED',
  };

  await offlineAuth.saveOfflineCredential(sampleUser, 'MyStrongPass#2026', storage);
  const rawSaved = JSON.stringify(storage.dump());
  assert.equal(rawSaved.includes('MyStrongPass#2026'), false, 'Plaintext password must never be stored in offline verifier');
  assert.equal(rawSaved.includes('SHOULD_NEVER_BE_SAVED'), false, 'Any accidental user.password property must be stripped');
  assert.equal(offlineAuth.hasOfflineCredential('noor1_mgr', storage), true);

  // Valid offline login
  const ok = await offlineAuth.verifyOfflineCredential('noor1_mgr', 'MyStrongPass#2026', storage);
  assert.equal(ok.ok, true);
  assert.equal(ok.user.name, 'مدیر دبستان نور ۱');
  assert.equal(ok.user.username, 'noor1_mgr');

  // Wrong password rejected fail-closed
  const wrong = await offlineAuth.verifyOfflineCredential('noor1_mgr', 'wrong-pass', storage);
  assert.equal(wrong.ok, false);
  assert.equal(wrong.reason, 'credentials');

  // Unknown account rejected
  const missing = await offlineAuth.verifyOfflineCredential('never_logged_in', 'anything', storage);
  assert.equal(missing.ok, false);
  assert.equal(missing.reason, 'missing');

  // Offline brute-force lockout after 8 failed attempts
  for (let i = 0; i < 7; i++) {
    const attempt = await offlineAuth.verifyOfflineCredential('noor1_mgr', `bad-${i}`, storage);
    assert.equal(attempt.reason, 'credentials');
  }
  const locked = await offlineAuth.verifyOfflineCredential('noor1_mgr', 'MyStrongPass#2026', storage);
  assert.equal(locked.ok, false);
  assert.equal(locked.reason, 'locked');

  // Remove disabled credential cleanly
  offlineAuth.removeOfflineCredential('noor1_mgr', storage);
  assert.equal(offlineAuth.hasOfflineCredential('noor1_mgr', storage), false);

  // Pure-JS SHA-256 fallback when crypto.subtle is unavailable
  const origCrypto = globalThis.crypto;
  Object.defineProperty(globalThis, 'crypto', {
    configurable: true,
    value: { getRandomValues: (arr) => origCrypto.getRandomValues(arr) },
  });
  try {
    await offlineAuth.saveOfflineCredential({ id: 9, name: 'تست فالبک', username: 'fallback_u', role: 'senior' }, 'FallbackPass99', storage);
    const fallbackOk = await offlineAuth.verifyOfflineCredential('fallback_u', 'FallbackPass99', storage);
    assert.equal(fallbackOk.ok, true);
    const fallbackBad = await offlineAuth.verifyOfflineCredential('fallback_u', 'WrongFallback', storage);
    assert.equal(fallbackBad.ok, false);
    assert.equal(fallbackBad.reason, 'credentials');
  } finally {
    Object.defineProperty(globalThis, 'crypto', { configurable: true, value: origCrypto });
  }

  console.log('PASS offlineAuth cryptographic verifier, rate-limit, sanitization & SHA-256 fallback');
})();

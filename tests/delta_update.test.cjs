/* Delta OTA updater planner, security validation, short release notes, and manifest generator tests. */
const assert = require('assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const outDir = path.join(os.tmpdir(), 'tsc_delta_update_' + process.pid);
fs.rmSync(outDir, { recursive: true, force: true });
execFileSync(
  path.join(process.cwd(), 'node_modules/.bin/tsc'),
  [
    'src/utils/deltaUpdate.ts',
    '--outDir',
    outDir,
    '--module',
    'commonjs',
    '--moduleResolution',
    'node',
    '--target',
    'ES2020',
    '--esModuleInterop',
    '--skipLibCheck',
  ],
  { cwd: process.cwd(), stdio: 'pipe' }
);

const {
  MAX_SHORT_NOTES_LENGTH,
  MAX_SHORT_NOTES_LINES,
  isVersionNewer,
  isSafeRelativeAssetPath,
  validateDeltaManifest,
  computeDeltaPlan,
  formatShortUpdateNotes,
  formatDeltaSize,
} = require(path.join(outDir, 'deltaUpdate.js'));

const sha = (content) => crypto.createHash('sha256').update(content).digest('hex');

try {
  // 1) SemVer comparison
  assert.equal(isVersionNewer('2.18.0', '2.17.9'), true);
  assert.equal(isVersionNewer('2.17.10', '2.17.9'), true);
  assert.equal(isVersionNewer('2.17.0', '2.17.0'), false);
  assert.equal(isVersionNewer('2.16.9', '2.17.0'), false);
  assert.equal(isVersionNewer('3.0.0', '2.99.99'), true);

  // 2) Strict relative path validation (blocks traversal, absolute, Windows slashes, colons, nulls)
  assert.equal(isSafeRelativeAssetPath('index.html'), true);
  assert.equal(isSafeRelativeAssetPath('assets/index-Ab12_34.js'), true);
  assert.equal(isSafeRelativeAssetPath('ocr/fas.traineddata'), true);
  assert.equal(isSafeRelativeAssetPath('../secret.txt'), false);
  assert.equal(isSafeRelativeAssetPath('assets/../../etc/passwd'), false);
  assert.equal(isSafeRelativeAssetPath('/etc/passwd'), false);
  assert.equal(isSafeRelativeAssetPath('assets\\evil.js'), false);
  assert.equal(isSafeRelativeAssetPath('C:evil.js'), false);
  assert.equal(isSafeRelativeAssetPath('assets//index.js'), false);
  assert.equal(isSafeRelativeAssetPath('assets/file\0.js'), false);
  assert.equal(isSafeRelativeAssetPath(''), false);

  // 3) Manifest validation
  const hIndex1 = sha('<html>v1</html>');
  const hIndex2 = sha('<html>v2</html>');
  const hOcr = sha('ocr-model-bytes');
  const hApp1 = sha('app-v1');
  const hApp2 = sha('app-v2');

  const localManifest = validateDeltaManifest({
    schema: 1,
    version: '2.17.0',
    native_min_version: '2.17.0',
    files: {
      'index.html': { sha256: hIndex1, size: 15 },
      'assets/app.js': { sha256: hApp1, size: 120_000 },
      'ocr/fas.traineddata': { sha256: hOcr, size: 8_000_000 },
    },
  });
  assert.ok(localManifest);
  assert.equal(localManifest.file_count, 3);

  // Reject unsafe path or missing index.html or bad sha
  assert.equal(
    validateDeltaManifest({
      schema: 1,
      version: '2.18.0',
      files: {
        'index.html': { sha256: hIndex2, size: 15 },
        '../bad.js': { sha256: hApp2, size: 10 },
      },
    }),
    null
  );
  assert.equal(
    validateDeltaManifest({
      schema: 1,
      version: '2.18.0',
      files: { 'assets/app.js': { sha256: hApp2, size: 10 } },
    }),
    null
  );
  assert.equal(
    validateDeltaManifest({
      schema: 1,
      version: '2.18.0',
      files: { 'index.html': { sha256: 'not-a-hash', size: 10 } },
    }),
    null
  );

  // 4) Delta plan reuses unchanged OCR model and downloads only changed files
  const remoteManifest = validateDeltaManifest({
    schema: 1,
    version: '2.18.0',
    native_min_version: '2.17.0',
    files: {
      'index.html': { sha256: hIndex2, size: 1000 },
      'assets/app.js': { sha256: hApp2, size: 150_000 },
      'ocr/fas.traineddata': { sha256: hOcr, size: 8_000_000 },
    },
  });
  assert.ok(remoteManifest);
  const plan = computeDeltaPlan(remoteManifest, localManifest);
  assert.equal(plan.changedFiles.length, 2);
  assert.equal(plan.reusedFiles.length, 1);
  assert.equal(plan.reusedFiles[0].path, 'ocr/fas.traineddata');
  assert.equal(plan.downloadBytes, 151_000);
  assert.ok(plan.savingsPercent >= 98, `Expected >=98% savings, got ${plan.savingsPercent}%`);

  // 5) Concise update notes sanitizer
  const messy = `
## نسخه جدید ۲.۱۸
- افزایش سرعت اسکن رسید https://example.com/log
* رفع خطای صفحه پیامک

• بهبود تطبیق بانک
- خط چهارم کوتاه
- خط پنجم نباید بیاید
`;
  const short = formatShortUpdateNotes(messy);
  const lines = short.split('\n');
  assert.ok(lines.length <= MAX_SHORT_NOTES_LINES);
  assert.ok(!short.includes('https://'));
  assert.ok(!short.includes('##'));
  assert.ok(!short.includes('خط پنجم'));
  assert.ok(lines[0].startsWith('نسخه جدید'));
  assert.ok(lines[1].startsWith('• '));

  const huge = 'توضیح طولانی '.repeat(60);
  const capped = formatShortUpdateNotes(huge);
  assert.ok(capped.length <= MAX_SHORT_NOTES_LENGTH);
  assert.ok(capped.endsWith('…'));

  // 6) Byte size formatting
  assert.equal(formatDeltaSize(0), '0 KB');
  assert.equal(formatDeltaSize(400), '1 KB');
  assert.equal(formatDeltaSize(153_600), '150 KB');
  assert.equal(formatDeltaSize(2 * 1024 * 1024), '2.0 MB');

  // 7) Verify scripts/generate-delta-manifest.mjs produces valid manifest in an isolated temp workspace
  const fakeRoot = path.join(os.tmpdir(), 'delta_gen_' + process.pid);
  fs.rmSync(fakeRoot, { recursive: true, force: true });
  fs.mkdirSync(path.join(fakeRoot, 'dist', 'assets'), { recursive: true });
  fs.mkdirSync(path.join(fakeRoot, 'dist', 'ocr'), { recursive: true });
  fs.writeFileSync(path.join(fakeRoot, 'package.json'), JSON.stringify({ version: '2.20.0' }));
  fs.writeFileSync(path.join(fakeRoot, 'dist', 'index.html'), '<html>ok</html>');
  fs.writeFileSync(path.join(fakeRoot, 'dist', 'assets', 'app.js'), 'console.log(1);');
  fs.writeFileSync(path.join(fakeRoot, 'dist', 'assets', 'app.js.map'), 'should-be-ignored');
  fs.writeFileSync(path.join(fakeRoot, 'dist', 'sw.js'), 'should-be-ignored');
  fs.writeFileSync(path.join(fakeRoot, 'dist', 'workbox-abc123.js'), 'should-be-ignored');
  fs.writeFileSync(path.join(fakeRoot, 'dist', 'ocr', 'fas.traineddata'), 'traineddata');

  execFileSync('node', [path.join(process.cwd(), 'scripts/generate-delta-manifest.mjs')], {
    cwd: fakeRoot,
    env: { ...process.env, APP_VERSION: '2.20.1' },
    stdio: 'pipe',
  });
  const generatedRaw = JSON.parse(
    fs.readFileSync(path.join(fakeRoot, 'dist', 'delta-manifest.json'), 'utf8')
  );
  const generated = validateDeltaManifest(generatedRaw);
  assert.ok(generated, 'Generated manifest must pass strict schema validation');
  assert.equal(generated.version, '2.20.1');
  assert.ok(generated.files['index.html']);
  assert.ok(generated.files['assets/app.js']);
  assert.ok(generated.files['ocr/fas.traineddata']);
  assert.equal(generated.files['assets/app.js.map'], undefined);
  assert.equal(generated.files['sw.js'], undefined);
  assert.equal(generated.files['workbox-abc123.js'], undefined);
  fs.rmSync(fakeRoot, { recursive: true, force: true });

  console.log('delta_update: ok');
} finally {
  fs.rmSync(outDir, { recursive: true, force: true });
}

#!/usr/bin/env node
/**
 * Generates dist/delta-manifest.json with SHA-256 hashes and byte sizes for every
 * built web file so Android clients download ONLY changed files instead of the full APK.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const DIST_DIR = path.join(ROOT, 'dist');
const PKG_PATH = path.join(ROOT, 'package.json');

if (!fs.existsSync(DIST_DIR)) {
  console.error('dist/ directory not found; run npm run build first.');
  process.exit(1);
}

const pkg = JSON.parse(fs.readFileSync(PKG_PATH, 'utf8'));
const version = String(process.env.APP_VERSION || pkg.version || '0.0.0').trim();
const nativeMinVersion = String(process.env.NATIVE_MIN_VERSION || pkg.nativeMinVersion || '2.17.0').trim();

const IGNORED_FILES = new Set(['delta-manifest.json', 'sw.js', 'sw.js.map']);
const files = {};
let totalBytes = 0;

function walk(dir, relPrefix = '') {
  const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    const abs = path.join(dir, entry.name);
    const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      walk(abs, rel);
      continue;
    }
    if (!entry.isFile()) continue;
    if (rel.endsWith('.map') || IGNORED_FILES.has(rel)) continue;
    // Skip workbox generated precache helper scripts (Capacitor serves files directly from disk).
    if (/^workbox-[a-f0-9]+\.js$/i.test(entry.name)) continue;

    const buf = fs.readFileSync(abs);
    const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
    files[rel] = { sha256, size: buf.length };
    totalBytes += buf.length;
  }
}

walk(DIST_DIR);

const manifest = {
  schema: 1,
  version,
  native_min_version: nativeMinVersion,
  generated_at: new Date().toISOString(),
  file_count: Object.keys(files).length,
  total_bytes: totalBytes,
  files,
};

const outPath = path.join(DIST_DIR, 'delta-manifest.json');
fs.writeFileSync(outPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
console.log(
  `Generated delta-manifest.json: v${version}, ${manifest.file_count} files, ${(totalBytes / 1048576).toFixed(2)} MB total.`
);

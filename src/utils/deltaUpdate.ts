export interface DeltaFileEntry {
  sha256: string;
  size: number;
}

export interface DeltaManifest {
  schema: 1;
  version: string;
  native_min_version?: string;
  generated_at?: string;
  file_count: number;
  total_bytes: number;
  files: Record<string, DeltaFileEntry>;
}

export interface DeltaPlan {
  changedFiles: Array<{ path: string; sha256: string; size: number }>;
  reusedFiles: Array<{ path: string; sha256: string; size: number }>;
  downloadBytes: number;
  totalBytes: number;
  savingsPercent: number;
}

export const DEFAULT_DELTA_MANIFEST_URL =
  'https://raw.githubusercontent.com/iigsmii/SchoolFinanceApp/ota-web/delta-manifest.json';
export const DEFAULT_DELTA_BASE_URL =
  'https://raw.githubusercontent.com/iigsmii/SchoolFinanceApp/ota-web';

export const MAX_SHORT_NOTES_LENGTH = 280;
export const MAX_SHORT_NOTES_LINES = 4;

/**
 * Compares two numeric SemVer strings (e.g. "2.18.0" > "2.17.9").
 */
export function isVersionNewer(remote: string, local: string): boolean {
  const a = String(remote || '').split('.').map((n) => Number(n) || 0);
  const b = String(local || '').split('.').map((n) => Number(n) || 0);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if ((a[i] || 0) > (b[i] || 0)) return true;
    if ((a[i] || 0) < (b[i] || 0)) return false;
  }
  return false;
}

/**
 * Strict relative asset path validator preventing directory traversal and unsafe characters.
 */
export function isSafeRelativeAssetPath(relPath: string): boolean {
  if (typeof relPath !== 'string') return false;
  const trimmed = relPath.trim();
  if (!trimmed || trimmed.length > 256) return false;
  if (trimmed.startsWith('/') || trimmed.startsWith('\\') || trimmed.includes('\\')) return false;
  if (trimmed.includes('\0') || trimmed.includes('..') || trimmed.includes(':')) return false;
  if (/\/\//.test(trimmed)) return false;
  return /^[A-Za-z0-9._\-/]+$/.test(trimmed);
}

/**
 * Validates and normalizes a fetched delta-manifest.json payload.
 */
export function validateDeltaManifest(raw: unknown): DeltaManifest | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (obj.schema !== 1) return null;
  const version = String(obj.version || '').trim();
  if (!/^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(version)) return null;
  if (!obj.files || typeof obj.files !== 'object') return null;

  const files: Record<string, DeltaFileEntry> = {};
  let totalBytes = 0;
  for (const [relPath, entry] of Object.entries(obj.files as Record<string, unknown>)) {
    if (!isSafeRelativeAssetPath(relPath)) return null;
    if (!entry || typeof entry !== 'object') return null;
    const e = entry as Record<string, unknown>;
    const sha256 = String(e.sha256 || '').trim().toLowerCase();
    const size = Number(e.size);
    if (!/^[a-f0-9]{64}$/.test(sha256)) return null;
    if (!Number.isFinite(size) || size < 0 || size > 100 * 1024 * 1024) return null;
    files[relPath] = { sha256, size };
    totalBytes += size;
  }

  if (!files['index.html']) return null;

  const nativeMin = obj.native_min_version ? String(obj.native_min_version).trim() : undefined;
  return {
    schema: 1,
    version,
    native_min_version:
      nativeMin && /^\d+\.\d+\.\d+/.test(nativeMin) ? nativeMin : undefined,
    generated_at: obj.generated_at ? String(obj.generated_at) : undefined,
    file_count: Object.keys(files).length,
    total_bytes: totalBytes,
    files,
  };
}

/**
 * Computes which files truly changed and must be downloaded vs reused locally.
 */
export function computeDeltaPlan(
  remote: DeltaManifest,
  local: DeltaManifest | null
): DeltaPlan {
  const localFiles = local?.files || {};
  const changedFiles: DeltaPlan['changedFiles'] = [];
  const reusedFiles: DeltaPlan['reusedFiles'] = [];
  let downloadBytes = 0;
  let totalBytes = 0;

  for (const [path, info] of Object.entries(remote.files)) {
    totalBytes += info.size;
    const existing = localFiles[path];
    if (existing && existing.sha256 === info.sha256) {
      reusedFiles.push({ path, sha256: info.sha256, size: info.size });
    } else {
      changedFiles.push({ path, sha256: info.sha256, size: info.size });
      downloadBytes += info.size;
    }
  }

  const savingsPercent =
    totalBytes > 0 ? Math.max(0, Math.round(((totalBytes - downloadBytes) / totalBytes) * 100)) : 0;

  return {
    changedFiles,
    reusedFiles,
    downloadBytes,
    totalBytes,
    savingsPercent,
  };
}

/**
 * Formats update release notes into an ultra-concise, scannable Persian summary:
 * strips markdown headers/links/extra blank lines, caps to 4 short lines and 280 characters.
 */
export function formatShortUpdateNotes(
  raw: string,
  maxLines = MAX_SHORT_NOTES_LINES,
  maxLength = MAX_SHORT_NOTES_LENGTH
): string {
  const cleanedLines = String(raw || '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) =>
      line
        .replace(/^#+\s*/, '')
        .replace(/^[-*•]\s*/, '• ')
        .replace(/https?:\/\/\S+/gi, '')
        .replace(/\s+/g, ' ')
        .trim()
    )
    .filter((line) => line.length > 0 && line !== '•');

  const picked: string[] = [];
  let total = 0;
  for (const line of cleanedLines) {
    if (picked.length >= maxLines) break;
    const nextLen = total + (picked.length ? 1 : 0) + line.length;
    if (nextLen > maxLength) {
      const remaining = maxLength - total - (picked.length ? 1 : 0);
      if (remaining >= 12) {
        picked.push(line.slice(0, remaining - 1).trimEnd() + '…');
      }
      break;
    }
    picked.push(line);
    total = nextLen;
  }
  return picked.join('\n');
}

/**
 * Builds a clean human-readable byte size string for update cards.
 */
export function formatDeltaSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / 1048576).toFixed(1)} MB`;
}

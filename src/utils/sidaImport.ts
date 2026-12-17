import { School, Student } from '../types';

export const NOOR2_SIDA_ASSET_PATH = '/assets/aistudio/___________________7e5b27e8';
export const NOOR2_SIDA_SYNC_VERSION = 'noor2_sida_v1_117';

export type ImportedStudentDraft = Omit<Student, 'id' | 'parsian_code'>;

const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';

export function normalizeSidaDigits(value: unknown): string {
  return String(value ?? '')
    .replace(/[۰-۹]/g, (d) => String(PERSIAN_DIGITS.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String(ARABIC_DIGITS.indexOf(d)));
}

export function normalizeSidaPersian(value: unknown): string {
  return normalizeSidaDigits(value)
    .normalize('NFC')
    .replace(/[\u200f\u202a-\u202e\ufeff]/g, '')
    .replace(/[يى]/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/[ۀة]/g, 'ه')
    .replace(/\u0640/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeSidaHeaderKey(value: unknown): string {
  return normalizeSidaPersian(value)
    .toLowerCase()
    .replace(/[\u200c\s_\-:.,/\\()]/g, '');
}

/**
 * RFC-4180 CSV parser supporting quoted multiline addresses and escaped quotes.
 */
export function parseCsvMatrix(text: string): string[][] {
  const cleanText = String(text || '').replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = '';
  let inQuotes = false;

  for (let i = 0; i < cleanText.length; i++) {
    const ch = cleanText[i];
    const next = cleanText[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cur);
      cur = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(cur);
      rows.push(row);
      row = [];
      cur = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(cur);
      rows.push(row);
      row = [];
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.length > 0 || row.length > 0) {
    row.push(cur);
    rows.push(row);
  }
  return rows;
}

const VALID_GRADES = ['پیش یک', 'پیش دو', 'اول', 'دوم', 'سوم', 'چهارم', 'پنجم', 'ششم'];

export function extractGradeFromSida(className: string, sectionGrade: string): string {
  const combined = `${normalizeSidaPersian(sectionGrade)} ${normalizeSidaPersian(className)}`.trim();
  for (const g of VALID_GRADES) {
    if (combined.includes(g)) return g;
  }
  if (combined.includes('مهد')) return 'پیش یک';
  return normalizeSidaPersian(sectionGrade) || 'اول';
}

const TWO_WORD_FIRST_NAMES = new Set([
  'علی احسان',
  'حسین علی',
  'محمد حسین',
  'محمد علی',
  'امیر حسین',
  'امیر علی',
  'امیر عباس',
  'امیر محمد',
]);

/**
 * Converts SIDA "نام‌خانوادگی نام" format (e.g. "آقالر علی") into standard Persian "نام نام‌خانوادگی" ("علی آقالر")
 * while keeping multi-word family names and known two-word given names intact.
 */
export function formatSidaStudentName(rawName: string): string {
  const clean = normalizeSidaPersian(rawName);
  if (!clean) return '';
  const tokens = clean.split(' ').filter(Boolean);
  if (tokens.length < 2) return clean;
  if (tokens.length >= 3) {
    const lastTwo = `${tokens[tokens.length - 2]} ${tokens[tokens.length - 1]}`;
    if (TWO_WORD_FIRST_NAMES.has(lastTwo) && tokens.length === 3) {
      return `${lastTwo} ${tokens[0]}`;
    }
  }
  const firstName = tokens[tokens.length - 1];
  const lastName = tokens.slice(0, -1).join(' ');
  return `${firstName} ${lastName}`.trim();
}

export function normalizeSidaMobile(raw: unknown): string {
  const digits = normalizeSidaDigits(raw).replace(/\D/g, '');
  if (!digits) return '';
  if (/^989\d{9}$/.test(digits)) return '0' + digits.slice(2);
  if (/^9\d{9}$/.test(digits)) return '0' + digits;
  if (/^09\d{9}$/.test(digits)) return digits;
  return '';
}

export function normalizeSidaHomePhone(raw: unknown): string {
  const digits = normalizeSidaDigits(raw).replace(/\D/g, '');
  if (!digits) return '';
  if (/^9\d{9}$/.test(digits)) return '0' + digits;
  if (/^31\d{8}$/.test(digits)) return '0' + digits;
  return digits;
}

export function formatSidaBirthDate(raw: unknown): string {
  const clean = normalizeSidaDigits(raw).replace(/\s+/g, '/').replace(/\/+/g, '/').trim();
  const m = clean.match(/(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
  if (!m) return clean;
  return `${m[1]}/${m[2].padStart(2, '0')}/${m[3].padStart(2, '0')}`;
}

export function detectSidaFormat(matrix: unknown[][]): boolean {
  for (let i = 0; i < Math.min(matrix.length, 180); i++) {
    const row = Array.isArray(matrix[i]) ? matrix[i] : [];
    const lineText = normalizeSidaPersian(row.join(' '));
    if (
      lineText.includes('سامانه یکپارچه دانش آموزی') ||
      lineText.includes('سیدا') ||
      (lineText.includes('نام و نام خانوادگی') && lineText.includes('کدملی') && lineText.includes('سریال شناسنامه'))
    ) {
      return true;
    }
  }
  return false;
}

interface ColumnMap {
  row: number;
  name: number;
  fatherName: number;
  nationalId: number;
  serialNum: number;
  serialCode: number;
  serialLetter: number;
  birthDate: number;
  birthPlace: number;
  gender: number;
  className: number;
  address: number;
  postalCode: number;
  mobile: number;
  altPhone: number;
  notes: number;
}

function buildColumnMap(headerRow: unknown[], subHeaderRow?: unknown[]): ColumnMap | null {
  const normMain = headerRow.map(normalizeSidaHeaderKey);
  const normSub = (subHeaderRow || []).map(normalizeSidaHeaderKey);
  const findCol = (aliases: string[], source: string[] = normMain): number => {
    for (const a of aliases) {
      const idx = source.indexOf(a);
      if (idx >= 0) return idx;
    }
    return -1;
  };

  const name = findCol(['نامونامخانوادگی', 'نامکامل']);
  const nationalId = findCol(['کدملی', 'شمارهملی']);
  if (name < 0 || nationalId < 0) return null;

  const serialHeader = findCol(['سریالشناسنامه']);
  const serialNumSub = findCol(['شماره'], normSub);
  const serialCodeSub = findCol(['عدد'], normSub);
  const serialLetterSub = findCol(['حرف'], normSub);

  const phoneHeader = findCol(['تلفن']);
  const mobileSub = findCol(['همراه', 'تلفنهمراه', 'شمارههمراه'], normSub);
  const altSub = findCol(['ثابت', 'تلفنثابت'], normSub);

  return {
    row: findCol(['ردیف']),
    name,
    fatherName: findCol(['نامپدر']),
    nationalId,
    serialNum: serialNumSub >= 0 ? serialNumSub : serialHeader,
    serialCode: serialCodeSub >= 0 ? serialCodeSub : (serialHeader >= 0 ? serialHeader + 2 : -1),
    serialLetter: serialLetterSub >= 0 ? serialLetterSub : (serialHeader >= 0 ? serialHeader + 3 : -1),
    birthDate: findCol(['تاریختولد']),
    birthPlace: findCol(['محلصدور']),
    gender: findCol(['جنسیت']),
    className: findCol(['کلاس', 'نامکلاس']),
    address: findCol(['آدرس', 'نشانی']),
    postalCode: findCol(['کدپستی']),
    mobile: mobileSub >= 0 ? mobileSub : phoneHeader,
    altPhone: altSub >= 0 ? altSub : (phoneHeader >= 0 ? phoneHeader + 1 : -1),
    notes: (() => {
      const subNotes = findCol(['توضیحات'], normSub);
      if (subNotes >= 0) return subNotes;
      const mainNotes = findCol(['توضیحات']);
      return mainNotes >= 0 ? mainNotes : findCol(['فوتانتقالیترکتحصیل']);
    })(),
  };
}

export interface SidaParseResult {
  students: ImportedStudentDraft[];
  detectedSchoolId?: number;
  detectedSchoolName?: string;
  gradeCounts: Record<string, number>;
}

export function parseSidaStudents(
  matrix: unknown[][],
  options: { defaultSchoolId?: number; schools?: School[] } = {}
): SidaParseResult {
  const schools = options.schools || [];
  let detectedSchoolId = options.defaultSchoolId;
  let detectedSchoolName = '';
  let currentSectionGrade = '';
  let currentCols: ColumnMap | null = null;
  let inSpecialStatusSection = false;

  const byNid = new Map<string, ImportedStudentDraft>();
  const specialNotesByNid = new Map<string, string>();
  const gradeCounts: Record<string, number> = {};

  for (let i = 0; i < matrix.length; i++) {
    const row = Array.isArray(matrix[i]) ? matrix[i] : [];
    if (!row.length) continue;

    const firstCell = normalizeSidaPersian(row[0]);
    const rowJoined = normalizeSidaPersian(row.join(' '));

    if (rowJoined.includes('گزارش وضعیت دانش آموزان') || rowJoined.includes('گزارش وضعیت دانش‌آموزان')) {
      inSpecialStatusSection = true;
      continue;
    }
    if (rowJoined.includes('لیست کارکنان آموزشگاه') || rowJoined.includes('انسداد دفتر آمار')) {
      inSpecialStatusSection = false;
      currentCols = null;
      continue;
    }

    if (!detectedSchoolName) {
      const mSchool = rowJoined.match(/نام مدرسه\s*:\s*([^\s|]+)/);
      if (mSchool) {
        detectedSchoolName = normalizeSidaPersian(mSchool[1]);
        const targetNorm = normalizeSidaHeaderKey(detectedSchoolName);
        const match = schools.find((sc) => {
          const scNorm = normalizeSidaHeaderKey(sc.name);
          const scCode = normalizeSidaHeaderKey(sc.code);
          return (targetNorm && (scNorm.includes(targetNorm) || scCode === targetNorm));
        });
        if (match) detectedSchoolId = match.id;
        else if (targetNorm.includes('نور2') || targetNorm.includes('نور۲')) detectedSchoolId = 2;
      }
    }

    if (firstCell.startsWith('پایه:')) {
      currentSectionGrade = normalizeSidaPersian(firstCell.slice('پایه:'.length));
      continue;
    }

    // Parse special status rows (e.g. "تلفیقی - با آسیب شنوایی خفیف")
    if (inSpecialStatusSection) {
      const nidCandidate = normalizeSidaDigits(row[1] ?? '').replace(/\D/g, '');
      const statusFlag = normalizeSidaPersian(row[5] ?? '');
      const conditionText = normalizeSidaPersian(row[6] ?? '');
      if (/^\d{10}$/.test(nidCandidate) && (statusFlag === '✓' || conditionText)) {
        const noteText = conditionText ? `تلفیقی - ${conditionText}` : 'دانش‌آموز تلفیقی';
        specialNotesByNid.set(nidCandidate, noteText);
      }
      continue;
    }

    // Detect repeating table headers across pages
    const nextRow = i + 1 < matrix.length && Array.isArray(matrix[i + 1]) ? matrix[i + 1] : undefined;
    const maybeCols = buildColumnMap(row, nextRow);
    if (maybeCols) {
      currentCols = maybeCols;
      continue;
    }

    if (!currentCols) continue;

    // Student rows always start with a numeric row index and a valid 8-10 digit national ID
    const rowIdxCell = currentCols.row >= 0 ? normalizeSidaDigits(row[currentCols.row]).trim() : '';
    if (!/^\d+$/.test(rowIdxCell)) continue;

    const rawNid = normalizeSidaDigits(row[currentCols.nationalId] ?? '').replace(/\D/g, '');
    if (!rawNid || rawNid.length > 10 || rawNid.length < 8) continue;
    const nid = rawNid.padStart(10, '0');

    const rawName = String(row[currentCols.name] ?? '');
    const formattedName = formatSidaStudentName(rawName);
    if (!formattedName) continue;

    const className = currentCols.className >= 0 ? normalizeSidaPersian(row[currentCols.className]) : '';
    const grade = extractGradeFromSida(className, currentSectionGrade);
    const fatherName = currentCols.fatherName >= 0 ? normalizeSidaPersian(row[currentCols.fatherName]) : '';
    const mobile = currentCols.mobile >= 0 ? normalizeSidaMobile(row[currentCols.mobile]) : '';
    const rawAlt = currentCols.altPhone >= 0 ? row[currentCols.altPhone] : '';
    const altAsMobile = normalizeSidaMobile(rawAlt);
    const altAsHome = normalizeSidaHomePhone(rawAlt);

    const fatherPhone = mobile || altAsMobile || '';
    const motherPhone = altAsMobile && altAsMobile !== fatherPhone ? altAsMobile : '';
    const homePhone = altAsMobile ? '' : altAsHome;

    const sNum = currentCols.serialNum >= 0 ? normalizeSidaDigits(row[currentCols.serialNum]).trim() : '';
    const sCode = currentCols.serialCode >= 0 ? normalizeSidaDigits(row[currentCols.serialCode]).trim() : '';
    const sLetter = currentCols.serialLetter >= 0 ? normalizeSidaPersian(row[currentCols.serialLetter]) : '';
    const serialParts = [sNum, [sCode, sLetter].filter(Boolean).join(' ')].filter(Boolean);
    const shenasnameSerial = serialParts.join(' / ');

    const birthDate = currentCols.birthDate >= 0 ? formatSidaBirthDate(row[currentCols.birthDate]) : '';
    const birthPlace = currentCols.birthPlace >= 0 ? normalizeSidaPersian(row[currentCols.birthPlace]) : '';
    const gender = currentCols.gender >= 0 ? normalizeSidaPersian(row[currentCols.gender]) : '';
    const address = currentCols.address >= 0 ? normalizeSidaPersian(row[currentCols.address]) : '';
    const postalCodeRaw = currentCols.postalCode >= 0 ? normalizeSidaDigits(row[currentCols.postalCode]).replace(/\D/g, '') : '';
    const postalCode = postalCodeRaw.length > 0 && postalCodeRaw.length <= 10 ? postalCodeRaw.padStart(10, '0') : postalCodeRaw;
    const inlineNotes = currentCols.notes >= 0 ? normalizeSidaPersian(row[currentCols.notes]) : '';

    const schoolId = detectedSchoolId || 2;
    const matchedSchool = schools.find((s) => s.id === schoolId);

    const draft: ImportedStudentDraft = {
      name: formattedName,
      grade,
      class_name: className,
      father_name: fatherName,
      phone: fatherPhone,
      father_phone: fatherPhone,
      mother_phone: motherPhone,
      home_phone: homePhone,
      national_id: nid,
      shenasname_serial: shenasnameSerial,
      birth_date: birthDate,
      birth_place: birthPlace,
      gender,
      address,
      postal_code: postalCode,
      notes: inlineNotes,
      school_id: schoolId,
      school_name: matchedSchool?.name || (schoolId === 2 ? 'دبستان غیر دولتی نور ۲' : undefined),
      active: true,
      needs_fix: !/^\d{10}$/.test(nid) || !grade,
    };

    if (!byNid.has(nid)) {
      byNid.set(nid, draft);
      gradeCounts[grade] = (gradeCounts[grade] || 0) + 1;
    }
  }

  for (const [nid, specialNote] of specialNotesByNid.entries()) {
    const existing = byNid.get(nid);
    if (existing) {
      existing.notes = existing.notes ? `${existing.notes} | ${specialNote}` : specialNote;
    }
  }

  return {
    students: Array.from(byNid.values()),
    detectedSchoolId,
    detectedSchoolName,
    gradeCounts,
  };
}

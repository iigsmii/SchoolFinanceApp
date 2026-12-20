import { School, SmsLog, Student, User } from '../types';
import { normalizeSmsPhone } from '../services/nativeSms';
import {
  fromGregorian,
  jalaliToIso,
  todayJalali,
  toGregorian,
} from './jalali';
import {
  countSmsPages,
  formatBirthdayCountdownLabel,
  parseStaffBirthMonthDay,
} from './staffBirthdays';
import { userAssignedSchoolIds } from './staffHelpers';

export { countSmsPages, formatBirthdayCountdownLabel };

export interface StudentBirthdayItem {
  student: Student;
  daysUntil: number;
  jalaliYear: number;
  jalaliMonth: number;
  jalaliDay: number;
  jalaliDateLabel: string;
  motherPhone: string;
  fatherPhone: string;
  hasValidPhone: boolean;
}

export type StudentBirthdayTargetMode = 'mother' | 'father' | 'both';

export interface StudentBirthdayTemplate {
  id: string;
  title: string;
  defaultText: string;
}

export const STUDENT_BIRTHDAY_TEMPLATES: StudentBirthdayTemplate[] = [
  {
    id: 'student_bday_warm',
    title: 'تبریک تولد صمیمی دانش‌آموز',
    defaultText:
      'ولی گرامی، زادروز فرزند عزیزتان {نام} (پایه {پایه}) را صمیمانه تبریک عرض می‌کنیم. برای این عزیز سلامتی، شادی و موفقیت در {مدرسه} آرزومندیم.',
  },
  {
    id: 'student_bday_short',
    title: 'تبریک تولد کوتاه (۱ صفحه‌ای)',
    defaultText:
      'تولد {نام_کوچک} عزیز مبارک باد! با آرزوی سلامتی و موفقیت، {مدرسه}',
  },
  {
    id: 'student_bday_formal',
    title: 'تبریک تولد رسمی مجموعه',
    defaultText:
      'خانواده محترم {نام}، سالروز تولد فرزند گران‌قدرتان را از طرف مدیریت و مربیان {مدرسه} تبریک می‌گوییم. سایه مهرتان مستدام.',
  },
];

function getBaseIsoDate(referenceIso?: string): string {
  if (referenceIso && /^\d{4}-\d{2}-\d{2}$/.test(referenceIso)) return referenceIso;
  try {
    return jalaliToIso(todayJalali());
  } catch {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  }
}

export function canUserAccessStudent(
  currentUser: User | null | undefined,
  student: Student,
  schools: School[]
): boolean {
  if (!currentUser) return false;
  if (currentUser.role === 'senior' || currentUser.role === 'admin') return true;
  const assigned = userAssignedSchoolIds(currentUser, schools);
  if (assigned.length === 0) return true;
  return assigned.includes(Number(student.school_id));
}

export function getStudentSmsTargets(
  student: Student,
  mode: StudentBirthdayTargetMode
): Array<{ phone: string; recipient: 'mother' | 'father' }> {
  const mother = normalizeSmsPhone(student.mother_phone);
  const father = normalizeSmsPhone(student.father_phone || student.phone);
  const validMother = /^09\d{9}$/.test(mother);
  const validFather = /^09\d{9}$/.test(father);

  if (mode === 'mother') {
    if (validMother) return [{ phone: mother, recipient: 'mother' }];
    if (validFather) return [{ phone: father, recipient: 'father' }];
    return [];
  }
  if (mode === 'father') {
    if (validFather) return [{ phone: father, recipient: 'father' }];
    if (validMother) return [{ phone: mother, recipient: 'mother' }];
    return [];
  }
  const out: Array<{ phone: string; recipient: 'mother' | 'father' }> = [];
  if (validMother) out.push({ phone: mother, recipient: 'mother' });
  if (validFather && father !== mother) out.push({ phone: father, recipient: 'father' });
  return out;
}

function buildStudentBirthdayItem(
  student: Student,
  daysUntil: number,
  jy: number,
  jm: number,
  jd: number,
  jalaliDateLabel: string
): StudentBirthdayItem {
  const mother = normalizeSmsPhone(student.mother_phone);
  const father = normalizeSmsPhone(student.father_phone || student.phone);
  return {
    student,
    daysUntil,
    jalaliYear: jy,
    jalaliMonth: jm,
    jalaliDay: jd,
    jalaliDateLabel,
    motherPhone: /^09\d{9}$/.test(mother) ? mother : '',
    fatherPhone: /^09\d{9}$/.test(father) ? father : '',
    hasValidPhone: /^09\d{9}$/.test(mother) || /^09\d{9}$/.test(father),
  };
}

export function getUpcomingStudentBirthdays(
  students: Student[],
  currentUser: User | null | undefined,
  schools: School[],
  daysAhead = 7,
  referenceIso?: string
): StudentBirthdayItem[] {
  try {
    const baseIso = getBaseIsoDate(referenceIso);
    const [gy, gm, gd] = baseIso.split('-').map(Number);
    const baseDate = new Date(Date.UTC(gy, gm - 1, gd, 12, 0, 0));
    if (Number.isNaN(baseDate.getTime())) return [];

    const lookup = new Map<string, { offset: number; jy: number; jm: number; jd: number }>();
    for (let offset = 0; offset <= daysAhead; offset++) {
      const targetDate = new Date(baseDate.getTime() + offset * 86400000);
      const [jy, jm, jd] = fromGregorian(
        targetDate.getUTCFullYear(),
        targetDate.getUTCMonth() + 1,
        targetDate.getUTCDate()
      );
      const mmdd = `${String(jm).padStart(2, '0')}${String(jd).padStart(2, '0')}`;
      if (!lookup.has(mmdd)) lookup.set(mmdd, { offset, jy, jm, jd });
    }

    return students
      .filter((st) => st.active !== false && canUserAccessStudent(currentUser, st, schools))
      .map((st): StudentBirthdayItem | null => {
        const parsed = parseStaffBirthMonthDay(st.birth_date);
        if (!parsed) return null;
        const hit = lookup.get(parsed.mmdd);
        if (!hit) return null;
        return buildStudentBirthdayItem(st, hit.offset, hit.jy, hit.jm, hit.jd, parsed.jalaliLabel);
      })
      .filter((item): item is StudentBirthdayItem => item !== null)
      .sort((a, b) => a.daysUntil - b.daysUntil || a.student.name.localeCompare(b.student.name, 'fa'));
  } catch {
    return [];
  }
}

export function getCurrentJalaliMonthStudentBirthdays(
  students: Student[],
  currentUser: User | null | undefined,
  schools: School[],
  referenceIso?: string
): StudentBirthdayItem[] {
  try {
    const baseIso = getBaseIsoDate(referenceIso);
    const [gy, gm, gd] = baseIso.split('-').map(Number);
    const [todayJy, todayJm, todayJd] = fromGregorian(gy, gm, gd);
    const baseUtc = Date.UTC(gy, gm - 1, gd, 12, 0, 0);

    return students
      .filter((st) => st.active !== false && canUserAccessStudent(currentUser, st, schools))
      .map((st): StudentBirthdayItem | null => {
        const parsed = parseStaffBirthMonthDay(st.birth_date);
        if (!parsed || parsed.month !== todayJm || parsed.day < todayJd) return null;
        let daysUntil = parsed.day - todayJd;
        try {
          const [bGy, bGm, bGd] = toGregorian(todayJy, parsed.month, parsed.day);
          const bUtc = Date.UTC(bGy, bGm - 1, bGd, 12, 0, 0);
          daysUntil = Math.max(0, Math.round((bUtc - baseUtc) / 86400000));
        } catch {
          // keep simple fallback
        }
        return buildStudentBirthdayItem(st, daysUntil, todayJy, parsed.month, parsed.day, parsed.jalaliLabel);
      })
      .filter((item): item is StudentBirthdayItem => item !== null)
      .sort((a, b) => a.daysUntil - b.daysUntil || a.student.name.localeCompare(b.student.name, 'fa'));
  } catch {
    return [];
  }
}

export function renderStudentBirthdayTemplate(
  template: string,
  student: Student,
  schools: School[]
): string {
  const fullName = String(student.name || '').trim() || 'دانش‌آموز عزیز';
  const firstName = fullName.split(/\s+/)[0] || fullName;
  const schoolName =
    student.school_name ||
    schools.find((s) => Number(s.id) === Number(student.school_id))?.name ||
    'مدرسة القرآن الکریم شهرضا';
  const grade = String(student.grade || '').trim() || '—';

  return String(template || '')
    .replace(/\{نام\}/g, fullName)
    .replace(/\{نام_کوچک\}/g, firstName)
    .replace(/\{مدرسه\}/g, schoolName)
    .replace(/\{پایه\}/g, grade);
}

export function wasStudentBirthdayGreetedRecently(
  student: Student,
  smsLogs: SmsLog[],
  days = 20,
  nowMs = Date.now()
): boolean {
  const cutoff = nowMs - days * 86400000;
  const mother = normalizeSmsPhone(student.mother_phone);
  const father = normalizeSmsPhone(student.father_phone || student.phone);
  return smsLogs.some((log) => {
    if (log.status === 'failed') return false;
    if (log.kind === 'staff') return false;
    const msg = String(log.message || '');
    if (!msg.includes('تولد') && !msg.includes('زادروز')) return false;
    const sentAtMs = Date.parse(log.sent_at || '');
    if (Number.isFinite(sentAtMs) && sentAtMs < cutoff) return false;
    if (log.student_id && Number(log.student_id) === Number(student.id)) return true;
    const p = normalizeSmsPhone(log.phone);
    if (p && ((mother && p === mother) || (father && p === father))) return true;
    return false;
  });
}

const CUSTOM_STUDENT_TPL_PREFIX = 'school_finance_student_bday_tpl_';

export function getSavedStudentBirthdayTemplate(id: string, fallback: string): string {
  try {
    const saved = localStorage.getItem(CUSTOM_STUDENT_TPL_PREFIX + id);
    return saved && saved.trim() ? saved : fallback;
  } catch {
    return fallback;
  }
}

export function saveStudentBirthdayTemplate(id: string, text: string): void {
  try {
    if (!text.trim()) localStorage.removeItem(CUSTOM_STUDENT_TPL_PREFIX + id);
    else localStorage.setItem(CUSTOM_STUDENT_TPL_PREFIX + id, text);
  } catch {
    // ignore storage errors
  }
}

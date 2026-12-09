import { School, SmsLog, StaffMember, User } from '../types';
import { normalizeSmsPhone } from '../services/nativeSms';
import {
  fromGregorian,
  JALALI_MONTH_NAMES,
  jalaliFromGregorian,
  jalaliToIso,
  latinDigits,
  todayJalali,
  toGregorian,
  toPersianDigits,
} from './jalali';
import { canUserAccessStaff, getStaffSchoolIds, getStaffSchoolNames } from './staffHelpers';

export interface ParsedJalaliBirthMonthDay {
  month: number;
  day: number;
  mmdd: string;
  jalaliLabel: string;
}

export interface StaffBirthdayItem {
  staff: StaffMember;
  daysUntil: number;
  jalaliYear: number;
  jalaliMonth: number;
  jalaliDay: number;
  jalaliDateLabel: string;
  normalizedPhone: string;
  hasValidPhone: boolean;
}

export type StaffSmsTemplateCategory = 'تولد' | 'اعیاد' | 'تقدیر' | 'اداری';

export interface StaffSmsTemplate {
  id: string;
  category: StaffSmsTemplateCategory;
  title: string;
  defaultText: string;
}

export const STAFF_SMS_TEMPLATES: StaffSmsTemplate[] = [
  {
    id: 'birthday_warm',
    category: 'تولد',
    title: 'تبریک تولد رسمی و صمیمی',
    defaultText:
      'همکار گرامی {نام} ({سمت})، زادروزتان را صمیمانه تبریک عرض می‌کنیم. با آرزوی سلامتی، برکت و توفیق روزافزون در {مدرسه}.',
  },
  {
    id: 'birthday_short',
    category: 'تولد',
    title: 'تبریک تولد کوتاه',
    defaultText:
      'همکار ارجمند سرکار/جناب {نام}، سالروز تولدتان مبارک باد. برایتان سالی سرشار از شادی و تندرستی آرزومندیم. {مدرسه}',
  },
  {
    id: 'eid_nowruz',
    category: 'اعیاد',
    title: 'تبریک عید نوروز و سال نو',
    defaultText:
      'همکار گرامی {نام}، فرا رسیدن بهار و سال نو را به شما و خانواده محترمتان تبریک می‌گوییم. سالی پر از آرامش، سلامتی و توفیق برای شما آرزومندیم. {مدرسه}',
  },
  {
    id: 'eid_mubarak',
    category: 'اعیاد',
    title: 'تبریک اعیاد مبارک (فطر / قربان / غدیر)',
    defaultText:
      'همکار گرامی {نام}، عید سعید را صمیمانه به شما تبریک می‌گوییم. طاعات و عباداتتان مقبول درگاه حق. {مدرسه}',
  },
  {
    id: 'eid_veladat',
    category: 'اعیاد',
    title: 'تبریک اعیاد شعبانیه و میلاد نور',
    defaultText:
      'همکار ارجمند {نام}، فرارسیدن این عید فرخنده و ایام پربرکت را خدمت شما تبریک عرض می‌کنیم. با احترام، مدیریت {مدرسه}',
  },
  {
    id: 'teacher_day',
    category: 'تقدیر',
    title: 'تبریک روز معلم و مربی',
    defaultText:
      'همکار بزرگوار {نام} ({سمت})، روز معلم را به شما که با عشق و صبوری برای تربیت آینده‌سازان {مدرسه} می‌کوشید، صمیمانه تبریک می‌گوییم.',
  },
  {
    id: 'appreciation',
    category: 'تقدیر',
    title: 'قدردانی و خسته‌نباشید',
    defaultText:
      'همکار گرامی {نام}، از زحمات دلسوزانه و همراهی ارزشمند شما در {مدرسه} صمیمانه سپاسگزاریم. خداقوت و پاینده باشید.',
  },
  {
    id: 'work_anniversary',
    category: 'تقدیر',
    title: 'تبریک سالگرد همکاری',
    defaultText:
      'همکار گرامی {نام}، حضور پربرکت شما در {مدرسه} ({سابقه}) مایه افتخار ماست. آرزوی تداوم همکاری و موفقیت روزافزون برایتان داریم.',
  },
  {
    id: 'admin_meeting',
    category: 'اداری',
    title: 'دعوت به جلسه همکاران',
    defaultText:
      'همکار گرامی {نام}، با سلام؛ بدین‌وسیله از شما جهت حضور در جلسه هماهنگی همکاران {مدرسه} دعوت می‌شود. با تشکر، مدیریت {مدرسه}',
  },
  {
    id: 'admin_worklog',
    category: 'اداری',
    title: 'یادآوری کارکرد / مدارک پرسنلی',
    defaultText:
      'همکار گرامی {نام}، لطفاً جهت تکمیل گزارش ماهانه کارکرد یا مدارک پرونده پرسنلی خود با دفتر {مدرسه} هماهنگ فرمایید. با سپاس',
  },
  {
    id: 'custom_message',
    category: 'اداری',
    title: 'پیام دلخواه به همکاران',
    defaultText: 'همکار گرامی {نام}، با سلام و احترام؛ ',
  },
];

const CUSTOM_TEMPLATE_STORAGE_PREFIX = 'school_finance_staff_sms_tpl_';
const BIRTHDAY_DISMISS_STORAGE_PREFIX = 'school_finance_bday_banner_dismissed_';
const BIRTHDAY_NOTIF_STORAGE_PREFIX = 'school_finance_bday_notif_';

export function isValidStaffSmsPhone(rawPhone?: string): boolean {
  const normalized = normalizeSmsPhone(rawPhone);
  return /^09\d{9}$/.test(normalized);
}

export function parseStaffBirthMonthDay(birthDate?: string): ParsedJalaliBirthMonthDay | null {
  const raw = latinDigits(String(birthDate || '')).trim();
  if (!raw) return null;

  const formatOut = (jm: number, jd: number): ParsedJalaliBirthMonthDay | null => {
    if (!Number.isInteger(jm) || !Number.isInteger(jd)) return null;
    if (jm < 1 || jm > 12 || jd < 1 || jd > 31) return null;
    if (jm > 6 && jd > 30) return null;
    const mm = String(jm).padStart(2, '0');
    const dd = String(jd).padStart(2, '0');
    return {
      month: jm,
      day: jd,
      mmdd: `${mm}${dd}`,
      jalaliLabel: `${toPersianDigits(jd)} ${JALALI_MONTH_NAMES[jm - 1] || ''}`.trim(),
    };
  };

  // Match YYYY/M/D or YYYY-M-D (supports Jalali and Gregorian)
  const sepMatch = raw.match(/^(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})(?:[T\s].*)?$/);
  if (sepMatch) {
    const y = Number(sepMatch[1]);
    const m = Number(sepMatch[2]);
    const d = Number(sepMatch[3]);
    if (y >= 1900 && y <= 2100) {
      try {
        const [, jm, jd] = fromGregorian(y, m, d);
        return formatOut(jm, jd);
      } catch {
        return null;
      }
    }
    if (y >= 1250 && y <= 1500) {
      return formatOut(m, d);
    }
    return null;
  }

  // Match 8-digit compact YYYYMMDD
  const digitsOnly = raw.replace(/\D/g, '');
  if (digitsOnly.length === 8) {
    const y = Number(digitsOnly.slice(0, 4));
    const m = Number(digitsOnly.slice(4, 6));
    const d = Number(digitsOnly.slice(6, 8));
    if (y >= 1900 && y <= 2100) {
      try {
        const [, jm, jd] = fromGregorian(y, m, d);
        return formatOut(jm, jd);
      } catch {
        return null;
      }
    }
    if (y >= 1250 && y <= 1500) {
      return formatOut(m, d);
    }
  }

  return null;
}

function getBaseIsoDate(referenceIso?: string): string {
  if (referenceIso && /^\d{4}-\d{2}-\d{2}$/.test(referenceIso)) return referenceIso;
  try {
    return jalaliToIso(todayJalali());
  } catch {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  }
}

export function getUpcomingStaffBirthdays(
  staffMembers: StaffMember[],
  currentUser: User | null | undefined,
  schools: School[],
  daysAhead = 7,
  referenceIso?: string
): StaffBirthdayItem[] {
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
      if (!lookup.has(mmdd)) {
        lookup.set(mmdd, { offset, jy, jm, jd });
      }
    }

    return staffMembers
      .filter((person) => person.active !== false && canUserAccessStaff(currentUser, person, schools))
      .map((person): StaffBirthdayItem | null => {
        const parsed = parseStaffBirthMonthDay(person.birth_date);
        if (!parsed) return null;
        const hit = lookup.get(parsed.mmdd);
        if (!hit) return null;
        const normalizedPhone = normalizeSmsPhone(person.phone);
        return {
          staff: person,
          daysUntil: hit.offset,
          jalaliYear: hit.jy,
          jalaliMonth: hit.jm,
          jalaliDay: hit.jd,
          jalaliDateLabel: parsed.jalaliLabel,
          normalizedPhone,
          hasValidPhone: /^09\d{9}$/.test(normalizedPhone),
        };
      })
      .filter((item): item is StaffBirthdayItem => item !== null)
      .sort(
        (a, b) =>
          a.daysUntil - b.daysUntil || a.staff.name.localeCompare(b.staff.name, 'fa')
      );
  } catch {
    return [];
  }
}

export function getCurrentJalaliMonthBirthdays(
  staffMembers: StaffMember[],
  currentUser: User | null | undefined,
  schools: School[],
  referenceIso?: string
): StaffBirthdayItem[] {
  try {
    const baseIso = getBaseIsoDate(referenceIso);
    const [gy, gm, gd] = baseIso.split('-').map(Number);
    const [todayJy, todayJm, todayJd] = fromGregorian(gy, gm, gd);
    const baseUtc = Date.UTC(gy, gm - 1, gd, 12, 0, 0);

    return staffMembers
      .filter((person) => person.active !== false && canUserAccessStaff(currentUser, person, schools))
      .map((person): StaffBirthdayItem | null => {
        const parsed = parseStaffBirthMonthDay(person.birth_date);
        if (!parsed || parsed.month !== todayJm || parsed.day < todayJd) return null;
        let daysUntil = parsed.day - todayJd;
        try {
          const [bGy, bGm, bGd] = toGregorian(todayJy, parsed.month, parsed.day);
          const bUtc = Date.UTC(bGy, bGm - 1, bGd, 12, 0, 0);
          daysUntil = Math.max(0, Math.round((bUtc - baseUtc) / 86400000));
        } catch {
          // keep simple diff fallback
        }
        const normalizedPhone = normalizeSmsPhone(person.phone);
        return {
          staff: person,
          daysUntil,
          jalaliYear: todayJy,
          jalaliMonth: parsed.month,
          jalaliDay: parsed.day,
          jalaliDateLabel: parsed.jalaliLabel,
          normalizedPhone,
          hasValidPhone: /^09\d{9}$/.test(normalizedPhone),
        };
      })
      .filter((item): item is StaffBirthdayItem => item !== null)
      .sort(
        (a, b) =>
          a.daysUntil - b.daysUntil || a.staff.name.localeCompare(b.staff.name, 'fa')
      );
  } catch {
    return [];
  }
}

export function getStaffWorkTenure(
  staff: StaffMember,
  referenceJalaliYear?: number
): { hireYear?: number; years?: number; label: string } {
  const currentJy =
    referenceJalaliYear ||
    Number(latinDigits(todayJalali()).split('/')[0]) ||
    1405;
  const rawHire = Number(latinDigits(String(staff.hire_year || '')).replace(/\D/g, ''));
  if (rawHire >= 1350 && rawHire <= currentJy) {
    const years = Math.max(0, currentJy - rawHire);
    return {
      hireYear: rawHire,
      years,
      label: years > 0 ? `${toPersianDigits(years)} سال سابقه` : 'شروع همکاری امسال',
    };
  }
  const expText = latinDigits(String(staff.experience_years || '')).replace(/[^\d]/g, '');
  if (expText) {
    const years = Number(expText);
    if (Number.isFinite(years) && years > 0) {
      return { years, label: `${toPersianDigits(years)} سال سابقه` };
    }
  }
  return { label: 'همکار مجموعه' };
}

export function renderStaffSmsTemplate(
  template: string,
  staff: StaffMember,
  schools: School[],
  preferredSchoolId?: number
): string {
  const fullName = String(staff.name || '').trim() || 'همکار گرامی';
  const firstName = fullName.split(/\s+/)[0] || fullName;
  const roleTitle = String(staff.role_title || '').trim() || 'همکار گرامی';

  let schoolName = '';
  if (preferredSchoolId && preferredSchoolId > 0) {
    const staffIds = getStaffSchoolIds(staff);
    if (staff.is_all_schools || staffIds.includes(preferredSchoolId)) {
      schoolName =
        schools.find((s) => Number(s.id) === Number(preferredSchoolId))?.name || '';
    }
  }
  if (!schoolName) {
    if (staff.is_all_schools) {
      schoolName = 'مجموعه مدارس القرآن الکریم شهرضا';
    } else {
      const names = getStaffSchoolNames(staff, schools);
      schoolName = names.join('، ') || 'مدرسة القرآن الکریم شهرضا';
    }
  }

  const tenure = getStaffWorkTenure(staff);

  return String(template || '')
    .replace(/\{نام\}/g, fullName)
    .replace(/\{نام_کوچک\}/g, firstName)
    .replace(/\{سمت\}/g, roleTitle)
    .replace(/\{مدرسه\}/g, schoolName)
    .replace(/\{سابقه\}/g, tenure.label);
}

export function countSmsPages(text: string): { length: number; pages: number; isUnicode: boolean } {
  const content = String(text || '');
  const length = content.length;
  // Detect non-GSM7 (Persian/Arabic/emoji) characters
  const isUnicode = /[^\u0000-\u007F]/.test(content);
  if (length === 0) return { length: 0, pages: 0, isUnicode };
  const singleLimit = isUnicode ? 70 : 160;
  const multiLimit = isUnicode ? 67 : 153;
  const pages = length <= singleLimit ? 1 : Math.ceil(length / multiLimit);
  return { length, pages, isUnicode };
}

export function wasStaffGreetedRecently(
  staff: StaffMember,
  smsLogs: SmsLog[],
  days = 10,
  nowMs = Date.now()
): boolean {
  const phone = normalizeSmsPhone(staff.phone);
  const cutoff = nowMs - days * 86400000;
  return smsLogs.some((log) => {
    if (log.kind !== 'staff') return false;
    if (log.status === 'failed') return false;
    const sentAtMs = Date.parse(log.sent_at || '');
    if (Number.isFinite(sentAtMs) && sentAtMs < cutoff) return false;
    if (log.student_id && Number(log.student_id) === Number(staff.id)) return true;
    if (phone && normalizeSmsPhone(log.phone) === phone) return true;
    return false;
  });
}

export function getSavedStaffSmsTemplate(templateId: string, fallback: string): string {
  try {
    const saved = localStorage.getItem(CUSTOM_TEMPLATE_STORAGE_PREFIX + templateId);
    return saved && saved.trim() ? saved : fallback;
  } catch {
    return fallback;
  }
}

export function saveStaffSmsTemplate(templateId: string, text: string): void {
  try {
    if (!text.trim()) {
      localStorage.removeItem(CUSTOM_TEMPLATE_STORAGE_PREFIX + templateId);
    } else {
      localStorage.setItem(CUSTOM_TEMPLATE_STORAGE_PREFIX + templateId, text);
    }
  } catch {
    // ignore storage errors
  }
}

export function resetStaffSmsTemplate(templateId: string): void {
  try {
    localStorage.removeItem(CUSTOM_TEMPLATE_STORAGE_PREFIX + templateId);
  } catch {
    // ignore storage errors
  }
}

export function formatBirthdayCountdownLabel(daysUntil: number): string {
  if (daysUntil === 0) return 'امروز';
  if (daysUntil === 1) return 'فردا';
  return `${toPersianDigits(daysUntil)} روز دیگر`;
}

export function isBirthdayBannerDismissedToday(userId: number | string, todayIso?: string): boolean {
  try {
    const iso = getBaseIsoDate(todayIso);
    const val = localStorage.getItem(BIRTHDAY_DISMISS_STORAGE_PREFIX + userId);
    return val === iso;
  } catch {
    return false;
  }
}

export function dismissBirthdayBannerToday(userId: number | string, todayIso?: string): void {
  try {
    const iso = getBaseIsoDate(todayIso);
    localStorage.setItem(BIRTHDAY_DISMISS_STORAGE_PREFIX + userId, iso);
  } catch {
    // ignore
  }
}

export function notifyUpcomingBirthdaysOncePerDay(
  items: StaffBirthdayItem[],
  userId: number | string,
  todayIso?: string
): void {
  if (!items.length || typeof window === 'undefined') return;
  const iso = getBaseIsoDate(todayIso);
  const storageKey = `${BIRTHDAY_NOTIF_STORAGE_PREFIX}${userId}_${iso}`;
  try {
    const seenIds = new Set<number>(JSON.parse(localStorage.getItem(storageKey) || '[]'));
    const fresh = items.filter((it) => !seenIds.has(it.staff.id));
    if (!fresh.length) return;

    fresh.forEach((it) => seenIds.add(it.staff.id));
    localStorage.setItem(storageKey, JSON.stringify(Array.from(seenIds)));

    // Also try Web Notification if permission was granted by user
    if ('Notification' in window && Notification.permission === 'granted') {
      const todayOnes = fresh.filter((it) => it.daysUntil === 0);
      const upcomingOnes = fresh.filter((it) => it.daysUntil > 0);
      const lines: string[] = [];
      if (todayOnes.length) {
        lines.push(`امروز: ${todayOnes.map((i) => i.staff.name).join('، ')}`);
      }
      if (upcomingOnes.length) {
        lines.push(
          upcomingOnes
            .map((i) => `${i.staff.name} (${formatBirthdayCountdownLabel(i.daysUntil)})`)
            .join('، ')
        );
      }
      new Notification('یادآوری تولد همکاران', {
        body: lines.join('\n'),
        icon: '/app-logo.jpg',
        tag: `staff_birthdays_${iso}`,
      });
    }
  } catch {
    // ignore Web Notification failures
  }
}

export function safeJalaliBirthDisplay(birthDate?: string): string {
  const parsed = parseStaffBirthMonthDay(birthDate);
  if (parsed) return parsed.jalaliLabel;
  if (!birthDate) return '';
  return jalaliFromGregorian(birthDate);
}

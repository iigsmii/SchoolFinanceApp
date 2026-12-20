import { Capacitor, registerPlugin } from '@capacitor/core';
import { jalaliFromGregorian } from '../utils/jalali';

export interface NativeSmsPlugin {
  /** Opens the phone's own messaging app with all recipients (one group message) and the text filled in. */
  compose(options: { phones: string[]; message: string }): Promise<{ opened: boolean; recipients?: number }>;
}

export const NativeSms = registerPlugin<NativeSmsPlugin>('NativeSms');

export function formatSmsSentAt(value?: string): string {
  const raw = String(value || '').trim();
  if (!raw) return '—';
  if (!/^\d{4}-\d{2}-\d{2}/.test(raw)) return raw;
  const dt = new Date(raw);
  if (Number.isNaN(dt.getTime())) return raw;
  const jalali = jalaliFromGregorian(raw);
  const time = dt.toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' });
  return `${jalali} ${time}`;
}

export const toLatinDigits = (value?: string): string =>
  String(value ?? '')
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));

/** Normalizes Iranian phone numbers (+98 / 0098 / 98 / missing leading 0) to 09xxxxxxxxx when possible. */
export const normalizeSmsPhone = (value?: string): string => {
  let digits = toLatinDigits(value).replace(/\D/g, '');
  if (digits.startsWith('0098')) digits = '0' + digits.slice(4);
  else if (digits.startsWith('98') && digits.length >= 12) digits = '0' + digits.slice(2);
  else if (digits.length === 10 && digits.startsWith('9')) digits = '0' + digits;
  return digits;
};

export const isValidMobilePhone = (phone?: string): boolean => /^09\d{9}$/.test(normalizeSmsPhone(phone));

export const isNativeSmsAvailable = (): boolean => {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
};

export interface SmsComposeGroup<T = unknown> {
  phones: string[];
  message: string;
  /** The caller's own items (students, staff...) that make up this group, in order. */
  items: T[];
}

/**
 * Splits recipients into messages that can go out as one group each: everyone who receives exactly the same text is in
 * the same group (a phone number appears once per group). Personalised texts therefore become one group of one.
 */
export function groupSmsByMessage<T>(entries: Array<{ phone: string; message: string; item: T }>): SmsComposeGroup<T>[] {
  const byText = new Map<string, SmsComposeGroup<T>>();
  entries.forEach(({ phone, message, item }) => {
    const normalized = normalizeSmsPhone(phone);
    const text = String(message ?? '').trim();
    if (!/^09\d{9}$/.test(normalized) || !text) return;
    const group = byText.get(text) || { phones: [], message: text, items: [] };
    if (!group.phones.includes(normalized)) group.phones.push(normalized);
    group.items.push(item);
    byText.set(text, group);
  });
  return Array.from(byText.values());
}

/** Builds the sms: link used when the app runs in a browser (no native bridge). */
export const buildSmsHref = (phones: string[], message: string, ios = false): string =>
  `sms:${phones.join(ios ? ',' : ';')}${ios ? '&' : '?'}body=${encodeURIComponent(message)}`;

/**
 * Opens the phone's messaging app with the numbers and text ready; the person presses send there. Several numbers
 * arrive as one group. Nothing is sent by this app, so the real outcome is not known here.
 */
export async function composeSms(phones: string[], message: string): Promise<void> {
  const list = Array.from(new Set(phones.map(normalizeSmsPhone).filter((p) => /^09\d{9}$/.test(p))));
  if (list.length === 0) throw new Error('شماره موبایل معتبری برای ارسال وجود ندارد.');
  const text = String(message ?? '').trim();
  if (!text) throw new Error('متن پیام خالی است.');
  if (isNativeSmsAvailable()) {
    const result = await NativeSms.compose({ phones: list, message: text });
    if (!result?.opened) throw new Error('برنامه پیامک باز نشد.');
    return;
  }
  const ios = typeof navigator !== 'undefined' && /iPad|iPhone|iPod/.test(navigator.userAgent);
  const href = buildSmsHref(list, text, ios);
  try {
    const link = document.createElement('a');
    link.href = href;
    link.rel = 'noopener noreferrer';
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    window.setTimeout(() => {
      try {
        link.remove();
      } catch {}
    }, 300);
  } catch {
    throw new Error('برنامه پیامک روی این دستگاه در دسترس نیست؛ می‌توانید شماره و متن را کپی کنید.');
  }
}

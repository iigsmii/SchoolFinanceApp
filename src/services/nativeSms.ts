import { Capacitor, registerPlugin } from '@capacitor/core';
import { jalaliFromGregorian } from '../utils/jalali';

export interface NativeSmsPlugin {
  send(options: { phone: string; message: string }): Promise<{ accepted: boolean; message?: string }>;
  requestPermission(): Promise<{ granted: boolean }>;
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

export async function requestNativeSmsPermission(): Promise<{ granted: boolean; webOnly?: boolean }> {
  if (!isNativeSmsAvailable()) return { granted: false, webOnly: true };
  const res = await NativeSms.requestPermission();
  return { granted: Boolean(res?.granted) };
}

export async function sendNativeSimSms(phone: string, message: string): Promise<{ accepted: boolean; message?: string }> {
  const normalized = normalizeSmsPhone(phone);
  if (!/^0\d{10}$/.test(normalized)) {
    throw new Error('شماره موبایل نامعتبر است.');
  }
  const result = await NativeSms.send({ phone: normalized, message: message.trim() });
  if (!result?.accepted) {
    throw new Error(result?.message || 'ارسال توسط اندروید پذیرفته نشد.');
  }
  return result;
}

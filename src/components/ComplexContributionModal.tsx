import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, HeartHandshake, Info, Landmark, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useBackClose } from '../hooks/useBackClose';
import { JalaliDatePicker } from './JalaliDatePicker';
import { QuickAmountPad } from './QuickAmountPad';
import { ReceiptImageUploader } from './ReceiptImageUploader';
import SchoolSelect from './SchoolSelect';
import { handleAmountInputChange } from '../utils/persianInput';
import { formatRial, jalaliFromGregorian, jalaliToIso, latinDigits, todayJalali } from '../utils/jalali';
import { userAssignedSchoolIds } from '../utils/staffHelpers';
import type { Transaction } from '../types';

export interface BankContributionSource {
  id: number;
  amount: number;
  date: string;
  description?: string;
  tracking_code?: string;
  reference_number?: string;
  pos_reference_code?: string;
  direction?: string;
  school_id?: number | string;
  school_ids?: Array<number | string>;
  bank_account?: string;
}

interface ComplexContributionModalProps {
  isOpen: boolean;
  onClose: () => void;
  bankRow?: BankContributionSource | null;
  onSaved?: (tx: Transaction, meta: { bankId?: number }) => void;
  onSuccess?: (message: string) => void;
}

const ALL_METHODS = ['کارت به کارت', 'حواله بانکی', 'کارت خوان', 'پول نقد'];

const amountInTomanWords = (rawAmount: string): string => {
  const amount = Number(latinDigits(rawAmount).replace(/[^0-9]/g, ''));
  if (!Number.isFinite(amount) || amount <= 0) return '';
  const toman = Math.floor(amount / 10);
  if (toman <= 0) return 'کمتر از یک تومان';
  const ones = ['', 'یک', 'دو', 'سه', 'چهار', 'پنج', 'شش', 'هفت', 'هشت', 'نه'];
  const teens = ['ده', 'یازده', 'دوازده', 'سیزده', 'چهارده', 'پانزده', 'شانزده', 'هفده', 'هجده', 'نوزده'];
  const tens = ['', '', 'بیست', 'سی', 'چهل', 'پنجاه', 'شصت', 'هفتاد', 'هشتاد', 'نود'];
  const hundreds = ['', 'یکصد', 'دویست', 'سیصد', 'چهارصد', 'پانصد', 'ششصد', 'هفتصد', 'هشتصد', 'نهصد'];
  const scales = ['', 'هزار', 'میلیون', 'میلیارد', 'تریلیون'];
  const underThousand = (n: number): string => {
    const parts: string[] = [];
    if (n >= 100) parts.push(hundreds[Math.floor(n / 100)]);
    n %= 100;
    if (n >= 10 && n < 20) parts.push(teens[n - 10]);
    else {
      if (n >= 20) parts.push(tens[Math.floor(n / 10)]);
      if (n % 10) parts.push(ones[n % 10]);
    }
    return parts.join(' و ');
  };
  const parts: string[] = [];
  let n = toman;
  let group = 0;
  while (n > 0 && group < scales.length) {
    const chunk = n % 1000;
    if (chunk) parts.unshift(underThousand(chunk) + (scales[group] ? ' ' + scales[group] : ''));
    n = Math.floor(n / 1000);
    group++;
  }
  return parts.join(' و ') + ' تومان';
};

export const ComplexContributionModal: React.FC<ComplexContributionModalProps> = ({
  isOpen,
  onClose,
  bankRow = null,
  onSaved,
  onSuccess,
}) => {
  const { currentUser, schools, addComplexContribution, accentColor } = useApp();
  const isSenior = currentUser?.role === 'senior' || currentUser?.role === 'admin';
  const allowedSchoolIds = useMemo(() => userAssignedSchoolIds(currentUser, schools), [currentUser, schools]);
  const activeSchools = useMemo(() => {
    const base = schools.filter((s) => s.active !== false);
    if (isSenior) return base;
    const mine = base.filter((s) => allowedSchoolIds.includes(Number(s.id)));
    return mine.length > 0 ? mine : base;
  }, [schools, isSenior, allowedSchoolIds]);

  useBackClose(isOpen, onClose);

  const [schoolId, setSchoolId] = useState<number>(0);
  const [donorName, setDonorName] = useState('');
  const [amountInput, setAmountInput] = useState('');
  const [jalaliDate, setJalaliDate] = useState(todayJalali());
  const [paymentMethod, setPaymentMethod] = useState('کارت به کارت');
  const [trackingCode, setTrackingCode] = useState('');
  const [description, setDescription] = useState('');
  const [attachmentUrl, setAttachmentUrl] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setError('');
    setAttachmentUrl('');
    setDonorName('');

    if (bankRow) {
      const rowSchools = Array.isArray(bankRow.school_ids) && bankRow.school_ids.length
        ? bankRow.school_ids.map(Number).filter((id) => id > 0)
        : Number(bankRow.school_id || 0) > 0
        ? [Number(bankRow.school_id)]
        : [];
      const accessible = isSenior ? rowSchools : rowSchools.filter((id) => allowedSchoolIds.includes(id));
      const initialSchool =
        accessible.length === 1
          ? accessible[0]
          : isSenior
          ? 0
          : allowedSchoolIds[0] || activeSchools[0]?.id || 1;
      setSchoolId(initialSchool);
      setAmountInput(Number(bankRow.amount || 0).toLocaleString('en-US'));
      setJalaliDate(bankRow.date ? jalaliFromGregorian(String(bankRow.date).slice(0, 10)) : todayJalali());
      setPaymentMethod(bankRow.direction === 'pos_sale' ? 'کارت خوان' : 'کارت به کارت');
      setTrackingCode(
        latinDigits(String(bankRow.tracking_code || bankRow.reference_number || bankRow.pos_reference_code || '')).trim()
      );
      setDescription(String(bankRow.description || '').trim() || 'کمک به مجموعه');
    } else {
      setSchoolId(isSenior ? 0 : (allowedSchoolIds[0] || activeSchools[0]?.id || 1));
      setAmountInput('');
      setJalaliDate(todayJalali());
      setPaymentMethod('کارت به کارت');
      setTrackingCode('');
      setDescription('کمک به مجموعه');
    }
  }, [isOpen, bankRow, isSenior, allowedSchoolIds, activeSchools]);

  if (!isOpen) return null;

  const methods = bankRow ? ALL_METHODS.filter((m) => m !== 'پول نقد') : ALL_METHODS;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError('');

    const amt = bankRow
      ? Number(bankRow.amount || 0)
      : Number(latinDigits(amountInput).replace(/[,٬]/g, '').trim());
    if (!Number.isFinite(amt) || amt <= 0) {
      setError('مبلغ کمک را به درستی به ریال وارد کنید.');
      return;
    }

    const effectiveSchoolId = isSenior
      ? Number(schoolId)
      : Number(schoolId || allowedSchoolIds[0] || activeSchools[0]?.id || 0);
    if (!isSenior && !effectiveSchoolId) {
      setError('لطفاً مدرسه مربوطه را انتخاب کنید.');
      return;
    }

    const cleanTracking = latinDigits(trackingCode).trim();
    if (paymentMethod !== 'پول نقد' && !cleanTracking && !bankRow) {
      setError('شماره پیگیری یا مرجع تراکنش را وارد کنید.');
      return;
    }

    if (!attachmentUrl || !attachmentUrl.trim()) {
      setError('ارسال تصویر فیش یا رسید پرداخت الزامی است.');
      return;
    }

    try {
      setSubmitting(true);
      const isoDate = jalaliToIso(jalaliDate);
      const tx = addComplexContribution({
        amount: amt,
        date: isoDate,
        school_id: effectiveSchoolId,
        donor_name: donorName.trim() || undefined,
        payment_method: paymentMethod,
        tracking_code: cleanTracking || (bankRow ? String(bankRow.tracking_code || bankRow.reference_number || 'بانکی').trim() : ''),
        description: description.trim() || 'کمک به مجموعه',
        attachment_url: attachmentUrl,
        bank_transaction_id: bankRow ? Number(bankRow.id) : undefined,
        linked_account_name: bankRow?.bank_account || undefined,
      });
      onSaved?.(tx, { bankId: bankRow ? Number(bankRow.id) : undefined });
      onSuccess?.('کمک به مجموعه با موفقیت ثبت شد.');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      dir="rtl"
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-lg bg-white rounded-t-3xl sm:rounded-3xl border border-[#e5dde8] shadow-2xl max-h-[92vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 bg-white/95 backdrop-blur-xs border-b border-[#e5dde8] px-5 py-4 flex items-center justify-between gap-3 z-10">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-2xl bg-teal-50 border border-teal-200 text-teal-700 flex items-center justify-center shrink-0">
              <HeartHandshake className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-black text-[#341648]">ثبت کمک به مجموعه</h3>
              <p className="text-[11px] text-gray-500">ثبت هدایا و کمک‌های خیرین به مدرسه یا کل مجموعه</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-600"
            aria-label="بستن"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {bankRow && (
            <div className="rounded-2xl border border-teal-200 bg-teal-50/70 p-3 space-y-1.5 text-xs">
              <div className="flex items-center justify-between gap-2 text-teal-900 font-bold">
                <span className="inline-flex items-center gap-1.5">
                  <Landmark className="w-4 h-4 text-teal-700" />
                  متصل به ردیف بانکی شماره {bankRow.id}
                </span>
                <span className="font-mono font-black tabular-nums">{formatRial(bankRow.amount)} ریال</span>
              </div>
              {bankRow.description && (
                <p className="text-[11px] text-teal-800 leading-5 break-words">{bankRow.description}</p>
              )}
            </div>
          )}

          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold flex items-center gap-2">
              <Info className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-[#341648] mb-1.5">
              واحد / مدرسه بهره‌بردار {isSenior ? '(یا کل مجموعه)' : ''}
            </label>
            <SchoolSelect
              schools={activeSchools}
              value={schoolId}
              onChange={(v) => setSchoolId(Number(v))}
              includeAll={isSenior}
              allValue={0}
              allLabel="کل مجموعه (ستاد / مشترک)"
              disabled={!isSenior && activeSchools.length <= 1}
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-[#341648] mb-1.5">
              نام خیر / اهداکننده (اختیاری)
            </label>
            <input
              type="text"
              value={donorName}
              onChange={(e) => setDonorName(e.target.value)}
              placeholder="مثال: خیرین محترم، اولیا، واقف..."
              className="w-full px-4 py-2.5 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-sm text-[#302735] focus:outline-hidden focus:border-teal-600"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-[#341648] mb-1.5">
              مبلغ کمک (به ریال) <span className="text-rose-500">*</span>
            </label>
            <input
              type="tel"
              inputMode="numeric"
              autoComplete="off"
              value={amountInput}
              disabled={!!bankRow}
              onChange={(e) => handleAmountInputChange(e, setAmountInput)}
              placeholder="مثال: ۵۰,۰۰۰,۰۰۰"
              className="w-full px-4 py-3 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-sm text-[#302735] font-mono text-left focus:outline-hidden focus:border-teal-600 disabled:bg-gray-100 disabled:text-gray-700"
              dir="ltr"
            />
            {!bankRow && (
              <QuickAmountPad
                value={amountInput}
                onChange={setAmountInput}
                accentColor={accentColor}
              />
            )}
            {amountInput && (
              <div className="mt-2 rounded-lg border border-emerald-100 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">
                معادل به حروف (تومان): {amountInTomanWords(amountInput)}
              </div>
            )}
          </div>

          <JalaliDatePicker
            label="تاریخ واریز کمک"
            value={jalaliDate}
            onChange={setJalaliDate}
            required
          />

          <div>
            <label className="block text-xs font-bold text-[#341648] mb-1.5">روش دریافت</label>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {methods.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setPaymentMethod(m)}
                  className={`py-2 px-3 rounded-xl border text-xs font-bold transition-all ${
                    paymentMethod === m
                      ? 'text-white border-transparent shadow-xs'
                      : 'bg-[#fcfaff] text-gray-700 border-[#e5dde8] hover:bg-gray-50'
                  }`}
                  style={paymentMethod === m ? { backgroundColor: accentColor } : undefined}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>

          {paymentMethod !== 'پول نقد' && (
            <div>
              <label className="block text-xs font-bold text-[#341648] mb-1.5">
                شماره پیگیری واریز {!bankRow && <span className="text-rose-500">*</span>}
              </label>
              <input
                type="text"
                value={trackingCode}
                onChange={(e) => setTrackingCode(e.target.value)}
                placeholder="مثال: 98452104"
                className="w-full px-4 py-2.5 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-sm font-mono text-left focus:outline-hidden focus:border-teal-600"
                dir="ltr"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-[#341648] mb-1.5">توضیحات / نیت کمک</label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="مثال: کمک به تجهیزات مدرسه، کمک مردمی..."
              className="w-full px-4 py-2.5 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-sm text-[#302735] focus:outline-hidden focus:border-teal-600"
            />
          </div>

          <ReceiptImageUploader
            value={attachmentUrl}
            onChange={setAttachmentUrl}
            required={true}
            label="تصویر فیش بانکی / رسید کمک"
            helperText="ارسال تصویر رسید الزامی است؛ تصویر با کیفیت مناسب و حجم کم ذخیره می‌شود."
          />

          <div className="flex items-center gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="py-3 px-4 rounded-xl text-gray-700 bg-gray-100 hover:bg-gray-200 text-xs font-bold"
            >
              انصراف
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="flex-1 py-3 px-4 rounded-xl text-white font-black text-xs sm:text-sm shadow-md active:scale-95 transition-all flex items-center justify-center gap-2 disabled:opacity-50"
              style={{ backgroundColor: accentColor }}
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{bankRow ? 'ثبت کمک و تطبیق با بانک' : 'ثبت قطعی کمک به مجموعه'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

import React from 'react';
import { Landmark, Unlink, X, AlertCircle, CheckCircle2 } from 'lucide-react';
import type { BankTransaction, Transaction } from '../types';
import { formatRial, jalaliFromGregorian } from '../utils/jalali';
import { useBackClose } from '../hooks/useBackClose';

interface Props {
  transaction: Transaction;
  bankRow?: BankTransaction;
  linkedBankId?: number;
  schoolName?: string;
  canUnlink?: boolean;
  onUnlink?: (bankId: number) => void;
  onClose: () => void;
}

const displayBankTime = (value?: string): string => {
  const raw = String(value || '').trim();
  const match = raw.match(/(\d{1,2}:\d{2}(?::\d{2})?)/);
  return match ? match[1] : raw;
};

const directionLabel = (dir?: BankTransaction['direction']): string => {
  if (dir === 'deposit') return 'واریز به حساب';
  if (dir === 'withdrawal') return 'برداشت از حساب';
  if (dir === 'pos_sale') return 'تراکنش کارت‌خوان (POS)';
  return 'نامشخص';
};

const DetailRow: React.FC<{ label: string; value?: string | number | null; mono?: boolean }> = ({
  label,
  value,
  mono,
}) => {
  if (value === undefined || value === null || String(value).trim() === '') return null;
  return (
    <div className="flex items-start justify-between gap-3 border-b border-gray-100 py-2 text-xs last:border-b-0">
      <span className="shrink-0 text-gray-500">{label}</span>
      <span className={`break-all text-left font-bold text-[#341648] ${mono ? 'font-mono text-[11px]' : ''}`} dir={mono ? 'ltr' : undefined}>
        {value}
      </span>
    </div>
  );
};

export const MatchedBankModal: React.FC<Props> = ({
  transaction,
  bankRow,
  linkedBankId,
  schoolName,
  canUnlink = false,
  onUnlink,
  onClose,
}) => {
  useBackClose(true, onClose);

  const effectiveBankId = Number(bankRow?.id || linkedBankId || transaction.bank_transaction_id || 0);
  const txAmount = Math.abs(Number(transaction.amount || 0));
  const bankAmount = bankRow ? Math.abs(Number(bankRow.amount || 0)) : 0;
  const amountDiff = bankRow ? bankAmount - txAmount : 0;
  const sameAmount = bankRow ? amountDiff === 0 : true;

  const handleUnlink = () => {
    if (!onUnlink || effectiveBankId <= 0) return;
    const ok = window.confirm(
      'تطبیق بانکی این سند لغو شود؟ پس از لغو، این سند و ردیف بانکی دوباره به‌صورت خودکار تطبیق داده نمی‌شوند و تنها به‌صورت دستی قابل اتصال خواهند بود.',
    );
    if (!ok) return;
    onUnlink(effectiveBankId);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center"
      dir="rtl"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-lg flex-col rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-gray-100 p-4">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-sm font-black text-teal-800">
              <Landmark className="h-4 w-4 text-teal-700" />
              تراکنش بانکی تطبیق‌یافته
            </div>
            <div className="mt-1 text-xs text-gray-600">
              سند دفتر #{transaction.id} · {formatRial(transaction.amount)} ریال · {jalaliFromGregorian(transaction.date)}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-2 text-gray-500 hover:bg-gray-100"
            aria-label="بستن"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-3 overflow-y-auto p-4">
          <div className="rounded-2xl border border-[#ede5ef] bg-[#fcfaff] p-3">
            <div className="mb-1 text-[11px] font-bold text-[#62205f]">خلاصه سند ثبت‌شده در برنامه</div>
            <div className="text-xs font-bold text-[#341648]">
              {transaction.student_name || transaction.expense_category_name || transaction.description || transaction.kind}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-gray-600">
              <span>مبلغ: <b>{formatRial(transaction.amount)} ریال</b></span>
              <span>تاریخ: <b>{jalaliFromGregorian(transaction.date)}</b></span>
              {transaction.tracking_code && (
                <span>پیگیری: <b className="font-mono">{transaction.tracking_code}</b></span>
              )}
            </div>
          </div>

          {bankRow ? (
            <div className="rounded-2xl border border-teal-200 bg-teal-50/40 p-3">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-2.5 py-1 text-xs font-black text-white">
                  {formatRial(bankRow.amount)} ریال
                </span>
                {sameAmount ? (
                  <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-800">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    مبلغ دقیقاً برابر است
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-lg bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-900">
                    <AlertCircle className="h-3.5 w-3.5" />
                    اختلاف مبلغ: {formatRial(Math.abs(amountDiff))} ریال
                  </span>
                )}
              </div>

              <div className="rounded-xl bg-white px-3 py-1 border border-teal-100">
                <DetailRow label="شناسه ردیف بانک" value={`#${bankRow.id}`} mono />
                <DetailRow label="نوع تراکنش" value={directionLabel(bankRow.direction)} />
                <DetailRow label="تاریخ تراکنش" value={bankRow.date ? jalaliFromGregorian(bankRow.date) : undefined} />
                <DetailRow label="ساعت" value={displayBankTime(bankRow.transaction_time)} mono />
                <DetailRow label="تاریخ تسویه" value={bankRow.settlement_date ? jalaliFromGregorian(bankRow.settlement_date) : undefined} />
                <DetailRow label="حساب بانکی" value={bankRow.bank_account} mono />
                <DetailRow label="مدرسه" value={bankRow.school_name || schoolName} />
                <DetailRow label="کد پیگیری" value={bankRow.tracking_code} mono />
                <DetailRow label="شماره مرجع" value={bankRow.reference_number} mono />
                <DetailRow label="کد فیش کارت‌خوان" value={bankRow.pos_reference_code} mono />
                <DetailRow label="شماره پایانه" value={bankRow.terminal_number} mono />
                <DetailRow label="کارت مبدأ" value={bankRow.source_card_number || bankRow.card_number} mono />
                <DetailRow label="کارت مقصد" value={bankRow.destination_card_number} mono />
                <DetailRow
                  label="کارمزد بانکی"
                  value={bankRow.fee_amount ? `${formatRial(bankRow.fee_amount)} ریال` : undefined}
                />
                <DetailRow
                  label="مانده پس از تراکنش"
                  value={typeof bankRow.balance === 'number' && bankRow.balance > 0 ? `${formatRial(bankRow.balance)} ریال` : undefined}
                />
                <DetailRow label="شرح بانکی" value={bankRow.description} />
              </div>
            </div>
          ) : (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs leading-6 text-amber-900">
              <div className="flex items-center gap-1.5 font-bold">
                <AlertCircle className="h-4 w-4 shrink-0 text-amber-700" />
                جزئیات ردیف بانکی روی این دستگاه بارگذاری نشده است.
              </div>
              {effectiveBankId > 0 && (
                <div className="mt-1 text-[11px] text-amber-800">
                  شناسه ردیف بانکی متصل: <b className="font-mono">#{effectiveBankId}</b>
                </div>
              )}
              <div className="mt-1 text-[11px] text-amber-800/90">
                فهرست کامل گردش بانک فقط در دسترس مدیر ارشد است یا هنوز همگام‌سازی نشده است.
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-gray-100 p-4">
          {canUnlink && onUnlink && effectiveBankId > 0 ? (
            <button
              type="button"
              onClick={handleUnlink}
              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-900 hover:bg-amber-100 active:scale-95"
            >
              <Unlink className="h-3.5 w-3.5" />
              لغو تطبیق
            </button>
          ) : (
            <span />
          )}
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-[#62205f] px-4 py-2 text-xs font-black text-white hover:bg-[#782874] active:scale-95"
          >
            بستن
          </button>
        </div>
      </div>
    </div>
  );
};

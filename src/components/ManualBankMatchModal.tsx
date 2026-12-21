import React, { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Link2, X } from 'lucide-react';
import type { BankTransaction, Transaction } from '../types';
import { formatRial, jalaliFromGregorian } from '../utils/jalali';
import { isoDayOf, manualMatchCandidates, shiftIsoDay } from '../utils/manualBankMatch';
import { useBackClose } from '../hooks/useBackClose';

interface Props {
  transaction: Transaction;
  bankRows: BankTransaction[];
  schoolName: (id: number) => string;
  onPick: (row: BankTransaction) => void;
  onClose: () => void;
}

/** Lists the bank rows of the payment's day (and neighbouring days) so a senior manager can link one by hand. */
export const ManualBankMatchModal: React.FC<Props> = ({ transaction, bankRows, schoolName, onPick, onClose }) => {
  useBackClose(true, onClose);
  const [day, setDay] = useState(isoDayOf(transaction.date));
  const [onlySameAmount, setOnlySameAmount] = useState(false);

  const all = useMemo(() => manualMatchCandidates(bankRows, transaction, day), [bankRows, transaction, day]);
  const shown = onlySameAmount ? all.filter((c) => c.sameAmount) : all;

  // Bank APIs / older imports may serialize an Excel time cell as
  // "1899-12-30T08:29:29...". Show only its clock portion; the actual
  // transaction date is rendered separately from row.date in the Jalali calendar.
  const displayBankTime = (value?: string) => {
    const raw = String(value || '').trim();
    // Older imported rows may store transaction_time as a full Excel datetime,
    // e.g. 1899-12-30 08:29:29. The transaction date is rendered separately from row.date.
    const match = raw.match(/(\d{1,2}:\d{2}(?::\d{2})?)/);
    return match ? match[1] : raw;
  };

  const choose = (row: BankTransaction, sameAmount: boolean) => {
    if (!sameAmount) {
      const ok = window.confirm(
        `مبلغ ردیف بانک (${formatRial(row.amount)} ریال) با مبلغ این پرداخت (${formatRial(transaction.amount)} ریال) فرق دارد. با این حال وصل شود؟`,
      );
      if (!ok) return;
    }
    onPick(row);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center" dir="rtl" onClick={onClose}>
      <div
        className="flex max-h-[92vh] w-full max-w-2xl flex-col rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-gray-100 p-4">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-sm font-black text-[#341648]">
              <Link2 className="h-4 w-4" />
              تطبیق دستی با ردیف بانک
            </div>
            <div className="mt-1 text-xs text-gray-600">
              پرداخت: {formatRial(transaction.amount)} ریال · {jalaliFromGregorian(transaction.date)}
              {transaction.tracking_code ? ` · پیگیری: ${transaction.tracking_code}` : ''}
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded-xl p-2 text-gray-500 hover:bg-gray-100" aria-label="بستن">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 px-4 py-3">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setDay((d) => shiftIsoDay(d, -1) || d)}
              className="inline-flex items-center gap-1 rounded-xl border border-gray-200 px-2.5 py-1.5 text-xs font-bold text-gray-700 hover:bg-gray-50"
            >
              <ChevronRight className="h-3.5 w-3.5" />
              روز قبل
            </button>
            <span className="min-w-[6.5rem] text-center text-sm font-black text-[#341648]">{jalaliFromGregorian(day)}</span>
            <button
              type="button"
              onClick={() => setDay((d) => shiftIsoDay(d, 1) || d)}
              className="inline-flex items-center gap-1 rounded-xl border border-gray-200 px-2.5 py-1.5 text-xs font-bold text-gray-700 hover:bg-gray-50"
            >
              روز بعد
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
          </div>
          <label className="flex items-center gap-1.5 text-xs font-bold text-gray-700">
            <input type="checkbox" checked={onlySameAmount} onChange={(e) => setOnlySameAmount(e.target.checked)} />
            فقط هم‌مبلغ
          </label>
        </div>

        <div className="space-y-2 overflow-y-auto p-4">
          {shown.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-gray-300 p-6 text-center text-xs leading-6 text-gray-600">
              در این روز ردیف بانکی تطبیق‌نخورده‌ای{onlySameAmount ? ' با همین مبلغ' : ''} نیست. با «روز قبل» و «روز بعد» روزهای کناری را ببینید.
            </div>
          ) : (
            shown.map(({ row, sameAmount, codeMatches }) => {
              const codes = [row.tracking_code && `پیگیری: ${row.tracking_code}`, row.reference_number && `مرجع: ${row.reference_number}`, row.pos_reference_code && `فیش: ${row.pos_reference_code}`].filter(Boolean);
              return (
                <div
                  key={row.id}
                  className={`rounded-2xl border p-3 ${sameAmount ? 'border-emerald-300 bg-emerald-50/50' : 'border-gray-200 bg-white'}`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span className={`rounded-lg px-2 py-0.5 font-black ${sameAmount ? 'bg-emerald-600 text-white' : 'bg-gray-100 text-gray-700'}`}>
                          {formatRial(row.amount)} ریال
                        </span>
                        {sameAmount && <span className="rounded-lg bg-emerald-100 px-2 py-0.5 font-bold text-emerald-800">هم‌مبلغ</span>}
                        {codeMatches && <span className="rounded-lg bg-teal-100 px-2 py-0.5 font-bold text-teal-800">کد یکی است</span>}
                        {row.date && <span className="text-gray-500">📅 {jalaliFromGregorian(row.date)}</span>}
                        {row.transaction_time && <span className="text-gray-500">⏰ {displayBankTime(row.transaction_time)}</span>}
                        {row.terminal_number && <span className="text-gray-500">پایانه {row.terminal_number}</span>}
                        {Number(row.school_id) > 0 && <span className="text-gray-500">{schoolName(Number(row.school_id)) || `مدرسه ${row.school_id}`}</span>}
                      </div>
                      <div className="text-xs font-semibold leading-5 text-gray-800">{row.description || 'تراکنش بانکی'}</div>
                      {codes.length > 0 && <div className="break-all font-mono text-[11px] text-gray-500">{codes.join(' · ')}</div>}
                    </div>
                    <button
                      type="button"
                      onClick={() => choose(row, sameAmount)}
                      className="shrink-0 rounded-xl bg-[#62205f] px-3 py-2 text-xs font-black text-white hover:bg-[#782874] active:scale-95"
                    >
                      وصل کن
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};

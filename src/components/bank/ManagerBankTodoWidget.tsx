import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeftRight, Landmark, RefreshCw } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { postToAppsScript } from '../../services/googleSheets';
import { formatRial, jalaliFromGregorian } from '../../utils/jalali';
import { setNavHint } from '../../utils/alerts';

interface TodoRow { id: number; date: string; amount: number; description?: string; direction?: string; bank_account?: string; terminal?: string; source_card?: string; }

export const ManagerBankTodoWidget: React.FC = () => {
  const { currentUser, setCurrentScreen } = useApp();
  const isSenior = currentUser?.role === 'senior' || currentUser?.role === 'admin';
  const [rows, setRows] = useState<TodoRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const result = await postToAppsScript({ action: 'bank_todo' });
      if (!result?.success || !Array.isArray(result.data)) throw new Error(result?.error || 'دریافت فهرست تراکنش‌ها ناموفق بود.');
      setRows(result.data);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  if (!currentUser) return null;
  const total = rows.reduce((sum, row) => sum + Number(row.amount || 0), 0);
  const openBank = (rowId?: number) => {
    if (rowId) setNavHint('bank', `row:${rowId}`);
    setCurrentScreen('bank');
  };
  return (
    <section className="rounded-3xl bg-white border border-purple-100 shadow-sm p-4 sm:p-5 space-y-3" dir="rtl">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-10 h-10 rounded-2xl bg-purple-50 border border-purple-100 text-purple-700 flex items-center justify-center shrink-0"><Landmark className="w-5 h-5" /></div>
          <div className="min-w-0"><h3 className="text-sm font-black text-[#341648]">{isSenior ? 'تراکنش‌های بانکی در انتظار اقدام مدیران' : 'تراکنش‌های در انتظار اقدام من'}</h3><p className="text-[11px] text-gray-500 mt-0.5">{isSenior ? 'فهرست ردیف‌های بانکی ثبت‌نشده برای پیگیری و ارجاع به مدیران' : 'فقط تراکنش‌های مدرسه یا کارت تن‌خواه متصل به حساب شما'}</p></div>
        </div>
        <button type="button" onClick={() => void load()} disabled={loading} className="p-2 rounded-xl bg-gray-50 border border-gray-200 text-gray-600 disabled:opacity-50" aria-label="تازه‌سازی"><RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} /></button>
      </div>
      {error ? <div className="rounded-xl bg-rose-50 border border-rose-100 p-3 text-xs text-rose-700">{error}</div>
      : loading ? <div className="py-4 text-center text-xs text-gray-500">در حال دریافت تراکنش‌های مربوط به شما…</div>
      : rows.length === 0 ? <div className="rounded-2xl bg-emerald-50 border border-emerald-100 p-3 text-xs font-bold text-emerald-800">تراکنش ثبت‌نشده‌ای برای مدرسه یا کارت‌های شما وجود ندارد.</div>
      : <>
        <div className="flex items-center justify-between text-xs"><span className="font-black text-gray-800">{rows.length.toLocaleString('fa-IR')} تراکنش در انتظار ثبت</span><span className="font-black text-purple-800">{formatRial(total)} ریال</span></div>
        <div className="divide-y divide-gray-100 border-y border-gray-100">
          {rows.slice(0, 5).map((row) => <div key={row.id} className="py-2.5 flex items-center justify-between gap-3">
            <div className="min-w-0"><div className="text-xs font-black text-gray-900">{formatRial(Number(row.amount || 0))} ریال<span className={`mr-2 text-[10px] ${row.direction === 'withdrawal' ? 'text-rose-600' : 'text-emerald-700'}`}>{row.direction === 'withdrawal' ? 'برداشت' : row.direction === 'pos_sale' ? 'پوز' : 'واریز'}</span></div>
              <div className="text-[10px] text-gray-500 truncate">{jalaliFromGregorian(row.date)}{row.terminal ? ` · پایانه ${row.terminal}` : ''}{row.source_card ? ` · کارت …${String(row.source_card).slice(-4)}` : ''}</div>
              {row.description && <div className="text-[10px] text-gray-400 truncate">{row.description}</div>}
            </div><button type="button" onClick={() => openBank(Number(row.id))} className="shrink-0 inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-purple-700 text-white text-[11px] font-black active:scale-95"><ArrowLeftRight className="w-3.5 h-3.5" /> ثبت</button>
          </div>)}
        </div>
        {rows.length > 5 && <p className="text-[10px] text-gray-500 text-center">{(rows.length - 5).toLocaleString('fa-IR')} مورد دیگر در صفحه تطبیق بانکی</p>}
        <button type="button" onClick={() => openBank()} className="w-full py-2.5 rounded-xl border border-purple-200 bg-purple-50 text-purple-800 text-xs font-black">مشاهده و ثبت همه تراکنش‌ها</button>
      </>}
    </section>
  );
};

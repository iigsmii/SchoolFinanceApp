import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, ArrowLeftRight, ChevronDown, ChevronUp, Landmark, RefreshCw, Search, SlidersHorizontal } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { Header } from '../Header';
import SchoolSelect from '../SchoolSelect';
import { postToAppsScript } from '../../services/googleSheets';
import { formatRial, jalaliFromGregorian } from '../../utils/jalali';
import { setNavHint } from '../../utils/alerts';
import { userAssignedSchoolIds } from '../../utils/staffHelpers';
import type { BankTransaction } from '../../types';
import { idbGet, idbSet } from '../../services/idb';

interface TodoRow {
  id: number;
  date: string;
  amount: number;
  description?: string;
  direction?: string;
  bank_account?: string;
  terminal?: string;
  source_card?: string;
  school_id?: string | number;
  school_ids?: Array<string | number>;
  kind?: 'school' | 'petty' | 'shared' | 'unassigned';
  manager_ids?: string[];
  card?: string;
  tracking_code?: string;
  reference_number?: string;
  pos_reference_code?: string;
  transaction_time?: string;
  balance?: number;
  settlement_date?: string;
  account_suffix?: string;
  destination_card?: string;
  assigned_student_id?: number;
  assigned_student_name?: string;
  assigned_purpose?: string;
}
const directionLabel = (v?: string) => v === 'withdrawal' ? 'برداشت' : v === 'pos_sale' ? 'فروش پایانه' : v === 'deposit' ? 'واریز' : 'نامشخص';
const kindLabel = (v?: string) => v === 'petty' ? 'کارت تن‌خواه' : v === 'shared' ? 'پایانه مشترک' : v === 'school' ? 'مدرسه' : 'بدون مسئول مشخص';

export const BankTodoScreen: React.FC = () => {
  const { currentUser, schools, users, bankTransactions, setCurrentScreen } = useApp();
  const isSenior = currentUser?.role === 'senior' || currentUser?.role === 'admin';
  const [rows, setRows] = useState<TodoRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const allowedSchoolIds = useMemo(() => userAssignedSchoolIds(currentUser, schools), [currentUser, schools]);
  const [selectedSchool, setSelectedSchool] = useState<number>(isSenior ? 0 : Number(currentUser?.school_id || allowedSchoolIds[0] || 0));
  const [selectedManager, setSelectedManager] = useState('all');
  const [kind, setKind] = useState('all');
  const [direction, setDirection] = useState('all');
  const [account, setAccount] = useState('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState<number[]>([]);
  const cacheKey = `bank_todo_rows_${String(currentUser?.id || 'unknown')}`;
  const load = useCallback(async (force = false) => {
    setLoading(true);
    setError('');

    // IndexedDB is only an optional cache. Some Android WebViews leave an open/get
    // request pending indefinitely; never let cache I/O block the live server request.
    const withTimeout = <T,>(promise: Promise<T>, ms: number, fallback: T) =>
      Promise.race<T>([
        promise,
        new Promise<T>((resolve) => window.setTimeout(() => resolve(fallback), ms)),
      ]);

    if (!force) {
      try {
        const cached = await withTimeout(
          idbGet<{ rows: TodoRow[]; savedAt: number }>(cacheKey),
          1500,
          undefined,
        );
        if (cached && Array.isArray(cached.rows)) setRows(cached.rows);
      } catch (e) { console.warn('Could not read bank todo cache', e); }
    }

    try {
      const allRows: TodoRow[] = [];
      const pageSize = 500;
      let offset = 0;
      let total = Number.POSITIVE_INFINITY;
      while (offset < total) {
        const result = await withTimeout(
          postToAppsScript({ action: 'bank_todo', limit: pageSize, offset }) as Promise<{ success?: boolean; data?: TodoRow[]; error?: string; total?: number; has_more?: boolean; offset?: number }>,
          35000,
          { success: false, error: 'پاسخی از سرویس بانک دریافت نشد؛ اتصال یا پاسخ Google Apps Script بیش از ۳۵ ثانیه طول کشید.' },
        );
        if (!result?.success || !Array.isArray(result.data)) throw new Error(result?.error || 'دریافت فهرست تراکنش‌ها ناموفق بود.');
        if (result.offset !== undefined && Number(result.offset) !== offset) {
          throw new Error('پاسخ صفحه‌بندی تراکنش‌های بانکی نامعتبر است؛ لطفاً دوباره به‌روزرسانی کنید.');
        }
        if (offset === 0 && Number(result.total ?? 0) > result.data.length && result.has_more === undefined && result.offset === undefined) {
          throw new Error('برای دریافت همه ردیف‌ها، نسخه جدید سرویس Google Apps Script باید منتشر شود؛ فعلاً اطلاعات قبلی گوشی حفظ شده است.');
        }
        allRows.push(...result.data);
        total = Number(result.total ?? allRows.length);
        if (result.has_more === false || result.data.length === 0) break;
        offset += result.data.length;
        if (result.has_more === undefined && offset >= total) break;
      }
      setRows(allRows);
      // Persist best-effort only; a stalled IndexedDB write must not keep the screen loading.
      const saved = await withTimeout(
        idbSet(cacheKey, { rows: allRows, savedAt: Date.now() }),
        1500,
        false,
      );
      if (!saved) console.warn('Bank todo list could not be persisted to IndexedDB.');
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setLoading(false); }
  }, [cacheKey]);
  useEffect(() => { void load(false); }, [load]);

  const schoolName = (id: number) => schools.find(s => Number(s.id) === id)?.name || `مدرسه ${id}`;
  const managers = useMemo(() => users.filter(u => u.role === 'manager'), [users]);
  const bankById = useMemo(() => new Map(bankTransactions.map(b => [Number(b.id), b])), [bankTransactions]);
  const enriched = useMemo(() => rows.map(row => {
    const bank = bankById.get(Number(row.id));
    return { ...row, ...(bank || {}) } as TodoRow & Partial<BankTransaction>;
  }), [rows, bankById]);
  const schoolCounts = useMemo(() => {
    const counts = new Map<number, number>();
    enriched.forEach(r => {
      const ids = Array.isArray(r.school_ids) && r.school_ids.length ? r.school_ids.map(Number) : [Number(r.school_id || 0)];
      ids.filter(Boolean).forEach(id => counts.set(id, (counts.get(id) || 0) + 1));
    });
    return Array.from(counts.entries()).sort((a,b) => b[1]-a[1]);
  }, [enriched]);
  const accounts = useMemo(() => Array.from(new Set(enriched.map(r => String(r.bank_account || '')).filter(Boolean))).sort(), [enriched]);
  const filtered = useMemo(() => enriched.filter(r => {
    const ids = Array.isArray(r.school_ids) && r.school_ids.length ? r.school_ids.map(Number) : [Number(r.school_id || 0)];
    const responsiblePettyCard = r.kind === 'petty' && (r.manager_ids || []).includes(String(currentUser?.id || ''));
    // A manager-owned petty-cash withdrawal can legitimately have no school tag.
    if (!isSenior && !ids.some(id => allowedSchoolIds.includes(id)) && !responsiblePettyCard) return false;
    if (selectedSchool > 0 && !ids.includes(selectedSchool) && !(responsiblePettyCard && ids.length === 0)) return false;
    if (selectedManager !== 'all' && !(r.manager_ids || []).includes(selectedManager)) return false;
    if (kind !== 'all' && (r.kind || 'unassigned') !== kind) return false;
    if (direction !== 'all' && r.direction !== direction) return false;
    if (account !== 'all' && String(r.bank_account || '') !== account) return false;
    const date = String(r.date || '').slice(0,10);
    if (fromDate && date < fromDate) return false;
    if (toDate && date > toDate) return false;
    if (query.trim()) {
      const haystack = [r.id,r.description,r.amount,r.bank_account,r.terminal,r.source_card,r.tracking_code,r.reference_number,r.pos_reference_code,r.school_id]
        .filter(Boolean).join(' ').toLocaleLowerCase('fa');
      if (!haystack.includes(query.trim().toLocaleLowerCase('fa'))) return false;
    }
    return true;
  }).sort((a,b) => String(b.date || '').localeCompare(String(a.date || '')) || Number(b.id)-Number(a.id)), [enriched,selectedSchool,selectedManager,kind,direction,account,fromDate,toDate,query,isSenior,allowedSchoolIds]);
  const totalAmount = filtered.reduce((sum,r) => sum + Number(r.amount || 0), 0);
  const managerNames = (ids?: string[]) => (ids || []).map(id => managers.find(m => String(m.id) === String(id))?.name).filter(Boolean).join('، ') || 'مسئول مشخص نشده';
  const openInBank = (id: number) => { setNavHint('bank', `row:${id}`); setCurrentScreen('bank'); };
  const toggle = (id: number) => setExpanded(current => current.includes(id) ? current.filter(x => x !== id) : [...current,id]);

  return <div dir="rtl" className="min-h-screen">
    <Header title="تراکنش‌های بانکی در انتظار اقدام" />
    <main className="max-w-5xl mx-auto p-3 sm:p-4 space-y-4">
      <section className="rounded-3xl bg-white border border-[#e5dde8] p-4 sm:p-5 space-y-3 shadow-sm">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2"><span className="w-10 h-10 rounded-2xl bg-amber-50 text-amber-700 flex items-center justify-center"><Landmark className="w-5 h-5"/></span><div><h2 className="font-black text-[#341648]">پیگیری ردیف‌های بانکی ثبت‌نشده</h2><p className="text-[11px] text-gray-500 mt-1">هر ردیف تا زمان ثبت یا تطبیق در این فهرست باقی می‌ماند.</p></div></div>
          <button onClick={() => void load(true)} disabled={loading} className="p-2.5 rounded-xl border border-gray-200 text-gray-600 disabled:opacity-50" title="به‌روزرسانی"><RefreshCw className={`w-4 h-4 ${loading?'animate-spin':''}`}/></button>
        </div>
        {isSenior ? <div className="space-y-2"><label className="text-xs font-bold text-gray-600">انتخاب مدرسه یا مرکز</label><SchoolSelect schools={schools} value={selectedSchool} onChange={v=>setSelectedSchool(Number(v))} includeAll allValue={0} allLabel="همه مدارس و مراکز"/></div> : allowedSchoolIds.length > 1 ? <div className="space-y-2"><label className="text-xs font-bold text-gray-600">مدرسه مجاز</label><SchoolSelect schools={schools.filter(s=>allowedSchoolIds.includes(Number(s.id)))} value={selectedSchool} onChange={v=>setSelectedSchool(Number(v))}/></div> :
          <div className="rounded-xl bg-purple-50 border border-purple-100 px-3 py-2 text-xs font-bold text-purple-800">{currentUser?.school_name || 'مدرسه شما'}</div>}
        {isSenior && selectedSchool === 0 && <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">{schoolCounts.map(([id,count])=><button key={id} onClick={()=>setSelectedSchool(id)} className="rounded-xl border border-gray-200 bg-gray-50 p-3 text-right hover:border-purple-300"><span className="block text-[11px] text-gray-500">{schoolName(id)}</span><strong className="text-lg text-[#341648]">{count.toLocaleString('fa-IR')}</strong><span className="mr-1 text-[10px] text-gray-500">تراکنش در انتظار</span></button>)}</div>}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <div className="rounded-xl bg-purple-50 p-3"><div className="text-[10px] text-purple-700">تعداد موارد مطابق فیلتر</div><div className="text-xl font-black text-purple-900">{filtered.length.toLocaleString('fa-IR')}</div></div>
          <div className="rounded-xl bg-amber-50 p-3"><div className="text-[10px] text-amber-700">جمع مبلغ</div><div className="text-sm font-black text-amber-900 mt-1">{formatRial(totalAmount)} ریال</div></div>
          <div className="rounded-xl bg-slate-50 p-3"><div className="text-[10px] text-slate-600">کل موارد دریافتی</div><div className="text-xl font-black text-slate-900">{rows.length.toLocaleString('fa-IR')}</div></div>
          <div className="rounded-xl bg-emerald-50 p-3"><div className="text-[10px] text-emerald-700">نوع ردیف‌ها</div><div className="text-sm font-black text-emerald-900 mt-1">بانکی / پوز / تن‌خواه</div></div>
        </div>
      </section>
      <section className="rounded-3xl bg-white border border-[#e5dde8] p-4 space-y-3">
        <div className="flex items-center gap-2 font-black text-sm text-[#341648]"><SlidersHorizontal className="w-4 h-4"/> فیلتر و جست‌وجو</div>
        <div className="relative"><Search className="absolute right-3 top-3 w-4 h-4 text-gray-400"/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="جست‌وجو در شرح، مبلغ، شماره کارت، پایانه، شناسه و..." className="w-full rounded-xl border border-gray-200 pr-9 pl-3 py-2.5 text-xs outline-none focus:border-purple-400"/></div>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          <select value={selectedManager} onChange={e=>setSelectedManager(e.target.value)} className="rounded-xl border border-gray-200 p-2.5 text-xs bg-white"><option value="all">همه مدیران مسئول</option>{managers.map(m=><option key={m.id} value={String(m.id)}>{m.name}</option>)}</select>
          <select value={kind} onChange={e=>setKind(e.target.value)} className="rounded-xl border border-gray-200 p-2.5 text-xs bg-white"><option value="all">همه دسته‌ها</option><option value="school">مدرسه</option><option value="petty">کارت تن‌خواه</option><option value="shared">پایانه مشترک</option><option value="unassigned">بدون مسئول</option></select>
          <select value={direction} onChange={e=>setDirection(e.target.value)} className="rounded-xl border border-gray-200 p-2.5 text-xs bg-white"><option value="all">همه جهت‌ها</option><option value="deposit">واریز</option><option value="withdrawal">برداشت</option><option value="pos_sale">فروش پایانه</option><option value="unknown">نامشخص</option></select>
          <select value={account} onChange={e=>setAccount(e.target.value)} className="rounded-xl border border-gray-200 p-2.5 text-xs bg-white"><option value="all">همه حساب‌های بانکی</option>{accounts.map(a=><option key={a} value={a}>{a}</option>)}</select>
          <label className="text-[10px] text-gray-500">از تاریخ<input type="date" value={fromDate} onChange={e=>setFromDate(e.target.value)} className="block w-full mt-1 rounded-xl border border-gray-200 p-2 text-xs"/></label>
          <label className="text-[10px] text-gray-500">تا تاریخ<input type="date" value={toDate} onChange={e=>setToDate(e.target.value)} className="block w-full mt-1 rounded-xl border border-gray-200 p-2 text-xs"/></label>
        </div>
        <button onClick={()=>{setSelectedManager('all');setKind('all');setDirection('all');setAccount('all');setFromDate('');setToDate('');setQuery('');if(isSenior)setSelectedSchool(0);}} className="text-xs font-bold text-purple-700">پاک کردن فیلترها</button>
      </section>
      {error && <div className="rounded-2xl bg-rose-50 border border-rose-200 p-3 text-xs text-rose-800 flex gap-2"><AlertCircle className="w-4 h-4 shrink-0"/>{error}</div>}
      {loading ? <div className="rounded-2xl bg-white p-8 text-center text-xs text-gray-500">در حال دریافت فهرست تراکنش‌ها...</div> :
       filtered.length === 0 ? <div className="rounded-2xl bg-white border border-gray-100 p-8 text-center text-sm font-bold text-emerald-800">موردی با این فیلترها پیدا نشد.</div> :
       <section className="space-y-2">{filtered.map(row=>{
         const bank=bankById.get(Number(row.id));
         const isOpen=expanded.includes(Number(row.id));
         const ids=Array.isArray(row.school_ids)&&row.school_ids.length?row.school_ids.map(Number):[Number(row.school_id||0)];
         const rowSchool=ids.filter(Boolean).map(schoolName).join('، ') || 'مدرسه نامشخص';
         return <article key={row.id} className="rounded-2xl bg-white border border-[#e5dde8] shadow-sm overflow-hidden">
           <button onClick={()=>toggle(Number(row.id))} className="w-full text-right p-3 sm:p-4 flex items-start justify-between gap-3">
             <div className="min-w-0 flex-1 space-y-1"><div className="flex flex-wrap items-center gap-2"><strong className="text-sm text-[#341648]">{formatRial(Number(row.amount||0))} ریال</strong><span className={`text-[10px] rounded-full px-2 py-1 font-bold ${row.direction==='withdrawal'?'bg-rose-50 text-rose-700':'bg-emerald-50 text-emerald-700'}`}>{directionLabel(row.direction)}</span><span className="text-[10px] rounded-full bg-slate-100 text-slate-700 px-2 py-1">{kindLabel(row.kind)}</span></div><div className="text-[11px] text-gray-600">{jalaliFromGregorian(row.date)} · {rowSchool}</div><div className="text-[11px] text-gray-500 truncate">{row.description || 'بدون شرح'}{row.bank_account? ` · ${row.bank_account}`:''}</div></div>
             <span className="shrink-0 flex items-center gap-1 text-[10px] text-purple-700 font-bold">{isOpen?'بستن':'جزئیات'} {isOpen?<ChevronUp className="w-4 h-4"/>:<ChevronDown className="w-4 h-4"/>}</span>
           </button>
           {isOpen && <div className="border-t border-gray-100 p-3 sm:p-4 space-y-3">
             <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">{[
               ['شناسه ردیف بانکی',row.id],['تاریخ میلادی',row.date],['مبلغ',formatRial(Number(row.amount||0))+' ریال'],['جهت',directionLabel(row.direction)],['حساب بانکی',row.bank_account],['شماره پایانه',row.terminal || bank?.terminal_number],['کارت مبدأ',row.source_card || bank?.source_card_number],['کارت مقصد',bank?.destination_card_number || row.destination_card],['شماره پیگیری',bank?.tracking_code || row.tracking_code],['شماره مرجع',bank?.reference_number || row.reference_number],['کد مرجع پوز',bank?.pos_reference_code || row.pos_reference_code],['ساعت تراکنش',bank?.transaction_time || row.transaction_time],['موجودی پس از تراکنش',bank?.balance==null?'':formatRial(Number(bank.balance))+' ریال'],['تاریخ تسویه',bank?.settlement_date || row.settlement_date],['شناسه حساب',bank?.account_suffix || row.account_suffix],['نوع انتساب',kindLabel(row.kind)],['مدیران مسئول',managerNames(row.manager_ids)],['کارت تن‌خواه',row.card || '—'],['دانش‌آموز مرتبط',row.assigned_student_name || bank?.assigned_student_name || 'هنوز تعیین نشده؛ نیازمند انتساب'],['هدف/شرح انتساب',row.assigned_purpose || bank?.assigned_purpose || 'هنوز ثبت نشده']
             ].filter(([,v])=>v!==undefined&&v!==null&&v!=='').map(([label,value])=><div key={String(label)} className="rounded-xl bg-gray-50 p-2"><div className="text-[10px] text-gray-500">{label}</div><div className="mt-1 text-[11px] font-bold text-gray-800 break-words">{String(value)}</div></div>)}</div>
             <div className="rounded-xl bg-slate-50 p-3"><div className="text-[10px] text-gray-500 mb-1">شرح کامل ردیف</div><p className="text-xs leading-6 text-gray-800 break-words">{row.description || 'شرحی ثبت نشده است.'}</p></div>
             <button onClick={()=>openInBank(Number(row.id))} className="w-full rounded-xl bg-purple-700 text-white py-3 text-xs font-black flex items-center justify-center gap-2"><ArrowLeftRight className="w-4 h-4"/> رفتن به تطبیق بانک و ثبت این تراکنش</button>
           </div>}
         </article>;
       })}</section>}
    </main>
  </div>;
};

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../../context/AppContext';
import type { OutboxEntry } from '../../services/outbox';
import { ArrowDown, ArrowUp, GripVertical, RefreshCw, RotateCcw, CloudUpload, CheckCircle2, ChevronRight } from 'lucide-react';

const ACTION_TITLES: Record<string, string> = {
  student_add: 'ثبت دانش‌آموز', student_update: 'ویرایش دانش‌آموز', student_delete: 'حذف دانش‌آموز',
  tuition_add: 'ثبت شهریه', tuition_payment: 'ثبت پرداخت شهریه', tuition_discount: 'ثبت تخفیف شهریه',
  expense_add: 'ثبت هزینه', expense_update: 'ویرایش هزینه', expense_delete: 'حذف هزینه',
  finance_transaction: 'ثبت تراکنش مالی', cheque_add: 'ثبت چک', cheque_update: 'ویرایش چک',
  petty_income_add: 'ثبت درآمد تن‌خواه', payroll_add: 'ثبت پرداخت حقوق', bank_match: 'تطبیق بانکی',
  bank_annotation: 'یادداشت بانکی', worklog_add: 'ثبت کارکرد', manager_add: 'ثبت مدیر',
  manager_update: 'ویرایش مدیر', school_add: 'ثبت واحد آموزشی', message_add: 'ثبت پیام',
};

const moveKey = (keys: string[], from: string, to: string) => {
  const next = keys.slice();
  const fromIndex = next.indexOf(from);
  const toIndex = next.indexOf(to);
  if (fromIndex < 0 || toIndex < 0 || fromIndex === toIndex) return next;
  const [item] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, item);
  return next;
};

export const OutboxScreen: React.FC = () => {
  const {
    currentUser, schools, setCurrentScreen, outboxEntries, reorderMyOutbox, retryFailedSyncOne,
    syncWithGoogleSheets, syncStatus,
  } = useApp();
  const username = String(currentUser?.username || '').trim().toLowerCase();
  const mine = useMemo(
    () => outboxEntries.filter((entry) => String(entry.owner_username || '').trim().toLowerCase() === username),
    [outboxEntries, username]
  );
  const signature = mine.map((entry) => entry.key).join('|');
  const [orderedKeys, setOrderedKeys] = useState<string[]>([]);
  const [draggingKey, setDraggingKey] = useState<string | null>(null);
  const dragKeyRef = useRef<string | null>(null);
  const orderRef = useRef<string[]>([]);
  const [savingOrder, setSavingOrder] = useState(false);

  useEffect(() => {
    const current = mine.map((entry) => entry.key);
    setOrderedKeys(current);
    orderRef.current = current;
  }, [signature]);

  const entriesByKey = useMemo(() => new Map(mine.map((entry) => [entry.key, entry])), [mine]);
  const orderedEntries = orderedKeys.map((key) => entriesByKey.get(key)).filter(Boolean) as typeof mine;
  const failedKeys = new Set(mine.filter((entry) => entry.failed).map((entry) => entry.key));
  const pendingCount = mine.filter((entry) => !entry.failed).length;
  const failedCount = failedKeys.size;

  const commitOrder = async () => {
    setDraggingKey(null);
    dragKeyRef.current = null;
    const keys = orderRef.current.slice();
    if (keys.length < 2) return;
    setSavingOrder(true);
    try {
      const ok = await reorderMyOutbox(keys);
      if (!ok) {
        setOrderedKeys(mine.map((entry) => entry.key));
        orderRef.current = mine.map((entry) => entry.key);
        window.alert('در حال حاضر ارسال در جریان است یا صف تغییر کرده؛ پس از پایان ارسال دوباره تلاش کنید.');
      }
    } finally {
      setSavingOrder(false);
    }
  };

  const beginDrag = (key: string, event: React.PointerEvent<HTMLButtonElement>) => {
    if (savingOrder || syncStatus === 'syncing') return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    dragKeyRef.current = key;
    setDraggingKey(key);
    const keys = mine.map((entry) => entry.key);
    orderRef.current = keys;
    setOrderedKeys(keys);
  };

  const moveDrag = (event: React.PointerEvent<HTMLButtonElement>) => {
    const from = dragKeyRef.current;
    if (!from) return;
    const target = document.elementFromPoint(event.clientX, event.clientY)?.closest('[data-outbox-key]') as HTMLElement | null;
    const to = target?.dataset.outboxKey;
    if (!to || to === from) return;
    const next = moveKey(orderRef.current, from, to);
    orderRef.current = next;
    setOrderedKeys(next);
  };

  const endDrag = () => {
    if (!dragKeyRef.current) return;
    void commitOrder();
  };

  const moveByButton = async (key: string, offset: number) => {
    if (savingOrder || syncStatus === 'syncing') return;
    const current = orderRef.current.length ? orderRef.current.slice() : mine.map((entry) => entry.key);
    const index = current.indexOf(key);
    const targetIndex = index + offset;
    if (index < 0 || targetIndex < 0 || targetIndex >= current.length) return;
    const next = current.slice();
    [next[index], next[targetIndex]] = [next[targetIndex], next[index]];
    orderRef.current = next;
    setOrderedKeys(next);
    setSavingOrder(true);
    try {
      const ok = await reorderMyOutbox(next);
      if (!ok) {
        setOrderedKeys(mine.map((entry) => entry.key));
        orderRef.current = mine.map((entry) => entry.key);
        window.alert('ترتیب صف ذخیره نشد؛ احتمالاً ارسال شروع شده است.');
      }
    } finally {
      setSavingOrder(false);
    }
  };

  const describe = (entry: OutboxEntry) => {
    const payload = entry.payload || {};
    const amount = Number(payload.amount ?? payload.amount_rial ?? payload.net_paid_amount ?? 0);
    const rawSchool = payload.school_name || payload.school || payload.school_id || entry.entity?.extra?.school_name;
    const school = rawSchool ? (schools.find((item) => String(item.id) === String(rawSchool))?.name || rawSchool) : '';
    const title = payload.description || payload.comment || payload.name || payload.title || '';
    return { amount, school: school ? String(school) : '', title: String(title || '') };
  };

  return (
    <div className="max-w-3xl mx-auto px-3 sm:px-4 py-4 space-y-4" dir="rtl">
      <header className="flex items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2"><button type="button" onClick={() => setCurrentScreen('dashboard')} className="rounded-lg border border-gray-200 p-2 text-gray-600" aria-label="بازگشت"><ChevronRight className="w-4 h-4" /></button><h1 className="text-lg font-black text-[#341648]">صف ارسال اطلاعات</h1></div>
          <p className="text-xs text-gray-500 mt-1">فقط تغییرات ثبت‌شده با حساب کاربری شما در این گوشی نمایش داده می‌شود.</p>
        </div>
        <button type="button" onClick={() => void syncWithGoogleSheets()} disabled={syncStatus === 'syncing'} className="shrink-0 flex items-center gap-1.5 rounded-xl bg-[#62205f] text-white px-3 py-2 text-xs font-bold disabled:opacity-50">
          <CloudUpload className="w-4 h-4" /> ارسال صف
        </button>
      </header>

      <section className="grid grid-cols-2 gap-2">
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3">
          <div className="text-[11px] text-amber-800">در انتظار ارسال</div>
          <div className="text-xl font-black text-amber-950 mt-1">{pendingCount.toLocaleString('fa-IR')}</div>
        </div>
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-3">
          <div className="text-[11px] text-rose-800">ناموفق / نیازمند بررسی</div>
          <div className="text-xl font-black text-rose-950 mt-1">{failedCount.toLocaleString('fa-IR')}</div>
        </div>
      </section>

      <div className="rounded-xl border border-blue-200 bg-blue-50 p-3 text-[11px] leading-6 text-blue-900">
        برای تغییر اولویت، دستگیره کنار هر مورد را نگه دارید و آن را بالا یا پایین بکشید. ترتیب فقط روی همین گوشی ذخیره می‌شود؛ شناسه و اطلاعات تراکنش تغییر نمی‌کند. ارسالِ درحال اجرا قابل جابه‌جایی نیست.
      </div>

      {orderedEntries.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-gray-300 bg-white p-8 text-center">
          <CheckCircle2 className="w-8 h-8 mx-auto text-emerald-500 mb-2" />
          <div className="font-bold text-sm text-gray-700">صف ارسال شما خالی است</div>
          <p className="text-xs text-gray-500 mt-1">همه تغییرات این حساب ارسال شده‌اند.</p>
        </div>
      ) : (
        <div className="space-y-2">
          {orderedEntries.map((entry, index) => {
            const info = describe(entry);
            const failed = Boolean(entry.failed);
            return (
              <article
                key={entry.key}
                data-outbox-key={entry.key}
                className={`rounded-2xl border bg-white p-3 flex items-start gap-2 shadow-sm ${draggingKey === entry.key ? 'border-purple-500 ring-2 ring-purple-100 opacity-80' : failed ? 'border-rose-200' : 'border-gray-200'}`}
              >
                <button
                  type="button"
                  aria-label="جابجایی در صف"
                  title="برای جابه‌جایی نگه دارید و بکشید"
                  onPointerDown={(event) => beginDrag(entry.key, event)}
                  onPointerMove={moveDrag}
                  onPointerUp={endDrag}
                  onPointerCancel={endDrag}
                  className="touch-none shrink-0 mt-1 p-2 rounded-lg bg-gray-100 text-gray-600 cursor-grab active:cursor-grabbing"
                >
                  <GripVertical className="w-5 h-5" />
                </button>
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <div className="font-black text-sm text-gray-900">{index + 1}. {ACTION_TITLES[entry.action] || entry.action}</div>
                    <span className={`shrink-0 text-[10px] font-bold rounded-full px-2 py-1 ${failed ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-800'}`}>
                      {failed ? 'ناموفق' : 'در انتظار'}
                    </span>
                  </div>
                  {info.title && <p className="text-xs text-gray-600 mt-1 break-words">{info.title}</p>}
                  <div className="flex flex-wrap gap-x-3 gap-y-1 mt-2 text-[10px] text-gray-500">
                    {info.school && <span>مدرسه: {info.school}</span>}
                    {info.amount > 0 && <span>مبلغ: {info.amount.toLocaleString('fa-IR')} ریال</span>}
                    <span>{new Date(entry.created_at).toLocaleString('fa-IR')}</span>
                  </div>
                  {failed && entry.error && <p className="text-[10px] text-rose-700 mt-2 break-words">{entry.error}</p>}
                  <div className="flex items-center gap-2 mt-2">
                    {failed && <button type="button" onClick={() => retryFailedSyncOne(entry.key)} className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2.5 py-1.5 text-[10px] font-bold text-rose-700"><RotateCcw className="w-3 h-3" /> تلاش مجدد</button>}
                    <button type="button" disabled={index === 0 || savingOrder || syncStatus === 'syncing'} onClick={() => void moveByButton(entry.key, -1)} className="rounded-lg border border-gray-200 p-1.5 text-gray-600 disabled:opacity-30" aria-label="انتقال به بالا"><ArrowUp className="w-3.5 h-3.5" /></button>
                    <button type="button" disabled={index === orderedEntries.length - 1 || savingOrder || syncStatus === 'syncing'} onClick={() => void moveByButton(entry.key, 1)} className="rounded-lg border border-gray-200 p-1.5 text-gray-600 disabled:opacity-30" aria-label="انتقال به پایین"><ArrowDown className="w-3.5 h-3.5" /></button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
      {(savingOrder || syncStatus === 'syncing') && (
        <div className="text-center text-xs text-gray-500 flex items-center justify-center gap-2"><RefreshCw className="w-3.5 h-3.5 animate-spin" /> {savingOrder ? 'در حال ذخیره ترتیب صف...' : 'ارسال صف در حال انجام است...'}</div>
      )}
    </div>
  );
};

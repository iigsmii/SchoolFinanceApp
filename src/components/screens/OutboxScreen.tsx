import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useApp, useSyncProgress } from '../../context/AppContext';
import { OUTBOX_BATCH_SIZE, type OutboxEntry } from '../../services/outbox';
import { ArrowDown, ArrowRight, ArrowUp, GripVertical, RefreshCw, RotateCcw, CloudUpload, CheckCircle2, Trash2 } from 'lucide-react';

const ACTION_TITLES: Record<string, string> = {
  student_add: 'ثبت دانش‌آموز', student_update: 'ویرایش دانش‌آموز', student_delete: 'حذف دانش‌آموز',
  tuition_add: 'ثبت شهریه', tuition_update: 'ویرایش شهریه', tuition_delete: 'حذف شهریه',
  tuition_bulk_debt: 'ثبت گروهی بدهی شهریه', tuition_payment: 'ثبت پرداخت شهریه', tuition_discount: 'ثبت تخفیف شهریه',
  expense_add: 'ثبت هزینه', expense_update: 'ویرایش هزینه', expense_delete: 'حذف هزینه',
  claim_settle: 'تسویه طلب مدیر',
  finance_transaction: 'ثبت تراکنش مالی', transaction_update: 'ویرایش تراکنش', transaction_delete: 'حذف تراکنش',
  transaction_review: 'بررسی تراکنش', transaction_delete_request: 'درخواست حذف تراکنش', transaction_delete_review: 'بررسی درخواست حذف',
  cheque_add: 'ثبت چک', cheque_update: 'ویرایش چک', cheque_delete: 'حذف چک',
  cheque_review: 'بررسی چک', cheque_collection: 'وصول چک', cheque_return: 'عودت چک',
  petty_income_add: 'ثبت درآمد تن‌خواه',
  bank_match: 'تطبیق بانکی', bank_unmatch: 'لغو تطبیق بانکی', bank_annotation: 'یادداشت بانکی',
  bank_reconcile: 'تطبیق خودکار بانک', bank_upload: 'بارگذاری صورتحساب بانک',
  bank_untag: 'حذف برچسب بانکی', bank_rules_save: 'ذخیره قوانین بانک', bank_notify: 'اعلان بانکی',
  bank_account_add: 'تعریف حساب بانکی', bank_account_update: 'ویرایش حساب بانکی', bank_account_delete: 'حذف حساب بانکی',
  staff_add: 'ثبت پرسنل', staff_update: 'ویرایش پرسنل', staff_delete: 'حذف پرسنل',
  staff_worklog_add: 'ثبت کارکرد پرسنل', staff_worklog_delete: 'حذف کارکرد پرسنل', worklog_add: 'ثبت کارکرد',
  payroll_add: 'ثبت پرداخت حقوق', payroll_delete: 'حذف پرداخت حقوق',
  manager_add: 'ثبت مدیر', manager_update: 'ویرایش مدیر', manager_delete: 'حذف مدیر',
  school_add: 'ثبت واحد آموزشی', school_update: 'ویرایش واحد آموزشی', school_delete: 'حذف واحد آموزشی',
  category_add: 'ثبت دسته هزینه', category_update: 'ویرایش دسته هزینه', category_delete: 'حذف دسته هزینه',
  message_add: 'ثبت پیام', message_delete: 'حذف پیام',
  sms_log_add: 'ثبت گزارش پیامک', sms_logs_clear: 'پاک‌سازی گزارش پیامک',
};

export const OutboxScreen: React.FC = () => {
  const {
    currentUser, schools, goBack, outboxEntries, reorderMyOutbox,
    removeMyOutboxEntry, retryFailedSyncOne, syncWithGoogleSheets, syncStatus, syncError,
  } = useApp();
  const { syncProgress, syncStageText } = useSyncProgress();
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
  const listRef = useRef<HTMLDivElement>(null);
  const [savingOrder, setSavingOrder] = useState(false);
  const [visibleLimit, setVisibleLimit] = useState(OUTBOX_BATCH_SIZE);

  useEffect(() => {
    const current = mine.map((entry) => entry.key);
    setOrderedKeys(current);
    orderRef.current = current;
  }, [signature]);

  const entriesByKey = useMemo(() => new Map(mine.map((entry) => [entry.key, entry])), [mine]);
  const orderedEntries = orderedKeys.map((key) => entriesByKey.get(key)).filter(Boolean) as OutboxEntry[];
  const pendingCount = mine.filter((entry) => !entry.failed).length;
  const failedCount = mine.filter((entry) => entry.failed).length;

  const commitOrder = async () => {
    const keys = orderRef.current.slice();
    dragKeyRef.current = null;
    setDraggingKey(null);
    if (keys.length < 2) return;
    setSavingOrder(true);
    try {
      const ok = await reorderMyOutbox(keys);
      if (!ok) {
        const current = mine.map((entry) => entry.key);
        setOrderedKeys(current);
        orderRef.current = current;
        window.alert('ترتیب ذخیره نشد؛ ممکن است ارسال شروع شده یا صف تغییر کرده باشد. پس از پایان ارسال دوباره تلاش کنید.');
      }
    } finally {
      setSavingOrder(false);
    }
  };

  const applyDragPosition = (targetKey: string, clientY: number, targetElement?: HTMLElement | null) => {
    const draggedKey = dragKeyRef.current;
    if (!draggedKey || draggedKey === targetKey) return;
    const target = targetElement || document.querySelector<HTMLElement>(`[data-outbox-key="${targetKey}"]`);
    if (!target) return;
    const rect = target.getBoundingClientRect();
    const insertAfter = clientY > rect.top + rect.height / 2;
    const next = orderRef.current.filter((key) => key !== draggedKey);
    const targetIndex = next.indexOf(targetKey);
    if (targetIndex < 0) return;
    next.splice(targetIndex + (insertAfter ? 1 : 0), 0, draggedKey);
    if (next.every((key, index) => key === orderRef.current[index])) return;
    orderRef.current = next;
    setOrderedKeys(next);
  };

  const beginPointerDrag = (key: string, event: React.PointerEvent<HTMLButtonElement>) => {
    if (savingOrder || syncStatus === 'syncing') return;
    event.preventDefault();
    dragKeyRef.current = key;
    setDraggingKey(key);
    const current = mine.map((entry) => entry.key);
    orderRef.current = current;
    setOrderedKeys(current);
    try { listRef.current?.setPointerCapture(event.pointerId); } catch { /* pointer capture is optional */ }
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!dragKeyRef.current) return;
    const hit = document.elementFromPoint(event.clientX, event.clientY)?.closest('[data-outbox-key]') as HTMLElement | null;
    const targetKey = hit?.dataset.outboxKey;
    if (targetKey) applyDragPosition(targetKey, event.clientY, hit);
  };

  const handlePointerUp = () => {
    if (dragKeyRef.current) void commitOrder();
  };

  const handleNativeDragStart = (key: string, event: React.DragEvent<HTMLElement>) => {
    if (savingOrder || syncStatus === 'syncing') { event.preventDefault(); return; }
    dragKeyRef.current = key;
    setDraggingKey(key);
    orderRef.current = orderedKeys.length ? orderedKeys.slice() : mine.map((entry) => entry.key);
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', key);
  };

  const handleNativeDragOver = (targetKey: string, event: React.DragEvent<HTMLElement>) => {
    if (!dragKeyRef.current) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    applyDragPosition(targetKey, event.clientY, event.currentTarget);
  };

  const handleNativeDrop = (event: React.DragEvent<HTMLElement>) => {
    if (!dragKeyRef.current) return;
    event.preventDefault();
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
        const reset = mine.map((entry) => entry.key);
        setOrderedKeys(reset);
        orderRef.current = reset;
        window.alert('ترتیب صف ذخیره نشد؛ احتمالاً ارسال شروع شده است.');
      }
    } finally {
      setSavingOrder(false);
    }
  };

  const removeEntry = async (entry: OutboxEntry) => {
    if (savingOrder || syncStatus === 'syncing') return;
    const title = ACTION_TITLES[entry.action] || entry.action;
    const confirmed = window.confirm(
      entry.needs_review
        ? `آیا «${title}» را در Google Sheet بررسی کرده‌اید و از پاک شدن آن از صف اطمینان دارید؟`
        : `«${title}» از صف ارسال حذف شود؟\n\nاین عملیات دیگر به سرور ارسال نمی‌شود. اگر مورد مربوط به حذف یا ویرایش یک رکورد باشد، وضعیت محلی ممکن است تا همگام‌سازی بعدی با سرور متفاوت بماند.`
    );
    if (!confirmed) return;
    const ok = await removeMyOutboxEntry(entry.key, Boolean(entry.needs_review));
    if (!ok) window.alert('حذف مورد از صف انجام نشد؛ لطفاً دوباره تلاش کنید.');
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
          <div className="flex items-center gap-2"><button type="button" onClick={goBack} className="rounded-lg border border-gray-200 p-2 min-w-[40px] min-h-[40px] flex items-center justify-center text-gray-600 hover:bg-white" aria-label="بازگشت به صفحه قبل"><ArrowRight className="w-4 h-4" /></button><h1 className="text-lg font-black text-[#341648]">صف ارسال اطلاعات</h1></div>
          <p className="text-xs text-gray-500 mt-1">فقط تغییرات ثبت‌شده با حساب کاربری شما در این گوشی نمایش داده می‌شود.</p>
        </div>
        <button type="button" onClick={() => void syncWithGoogleSheets()} disabled={syncStatus === 'syncing'} className="shrink-0 flex items-center gap-1.5 rounded-xl bg-[#62205f] text-white px-3 py-2 text-xs font-bold disabled:opacity-50">
          <CloudUpload className="w-4 h-4" /> ارسال صف
        </button>
      </header>

      <section className="grid grid-cols-2 gap-2">
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3">
          <div className="text-[11px] text-amber-800">در انتظار ارسال</div>
          <div className="flex items-baseline gap-2 mt-1">
            <span className="text-xl font-black text-amber-950">{pendingCount.toLocaleString('fa-IR')}</span>
            {pendingCount > 0 && (
              <span className="text-[11px] text-amber-800 font-bold">
                ({Math.ceil(pendingCount / OUTBOX_BATCH_SIZE).toLocaleString('fa-IR')} بسته {OUTBOX_BATCH_SIZE.toLocaleString('fa-IR')} تایی)
              </span>
            )}
          </div>
        </div>
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-3">
          <div className="text-[11px] text-rose-800">ناموفق / نیازمند بررسی</div>
          <div className="text-xl font-black text-rose-950 mt-1">{failedCount.toLocaleString('fa-IR')}</div>
        </div>
      </section>

      {syncStatus === 'syncing' && (
        <div className="rounded-xl border border-purple-200 bg-purple-50 p-3 space-y-2">
          <div className="flex items-center justify-between gap-2 text-xs font-bold text-[#341648]">
            <span className="flex items-center gap-2">
              <RefreshCw className="w-3.5 h-3.5 animate-spin text-[#62205f]" />
              {syncStageText || 'ارسال صف در حال انجام است...'}
            </span>
            <span>{Math.max(0, Math.min(100, syncProgress)).toLocaleString('fa-IR')}٪</span>
          </div>
          <div className="h-2 w-full rounded-full bg-purple-200 overflow-hidden">
            <div
              className="h-full bg-[#62205f] transition-all duration-300"
              style={{ width: `${Math.max(5, Math.min(100, syncProgress))}%` }}
            />
          </div>
        </div>
      )}

      {syncStatus === 'error' && syncError && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-bold text-rose-800 leading-6">
          {syncError}
        </div>
      )}

      <div className="rounded-xl border border-blue-200 bg-blue-50 p-3 text-[11px] leading-6 text-blue-900">
        برای جابه‌جایی، دستگیره را نگه دارید و کارت را بالا یا پایین بکشید. در صورت کارنکردن کشیدن، از فلش‌های بالا و پایین استفاده کنید. ترتیب فقط روی همین گوشی ذخیره می‌شود.
      </div>

      {orderedEntries.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-gray-300 bg-white p-8 text-center">
          <CheckCircle2 className="w-8 h-8 mx-auto text-emerald-500 mb-2" />
          <div className="font-bold text-sm text-gray-700">صف ارسال شما خالی است</div>
          <p className="text-xs text-gray-500 mt-1">همه تغییرات این حساب ارسال شده‌اند.</p>
        </div>
      ) : (
        <div
          ref={listRef}
          className="space-y-2"
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onDrop={handleNativeDrop}
        >
          {orderedEntries.slice(0, visibleLimit).map((entry, index) => {
            const info = describe(entry);
            const failed = Boolean(entry.failed);
            return (
              <article
                key={entry.key}
                data-outbox-key={entry.key}
                draggable={!savingOrder && syncStatus !== 'syncing'}
                onDragStart={(event) => handleNativeDragStart(entry.key, event)}
                onDragOver={(event) => handleNativeDragOver(entry.key, event)}
                onDragEnd={handlePointerUp}
                className={`rounded-2xl border bg-white p-3 flex items-start gap-2 shadow-sm transition-colors ${draggingKey === entry.key ? 'border-purple-500 ring-2 ring-purple-100 opacity-80' : failed ? 'border-rose-200' : 'border-gray-200'}`}
              >
                <button
                  type="button"
                  aria-label="جابجایی در صف"
                  title="برای جابه‌جایی نگه دارید و بکشید"
                  onPointerDown={(event) => beginPointerDrag(entry.key, event)}
                  onDragStart={(event) => handleNativeDragStart(entry.key, event)}
                  className="touch-none shrink-0 mt-1 p-2 rounded-lg bg-gray-100 text-gray-600 cursor-grab active:cursor-grabbing"
                >
                  <GripVertical className="w-5 h-5" />
                </button>
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <div className="font-black text-sm text-gray-900">{index + 1}. {ACTION_TITLES[entry.action] || entry.action}</div>
                    <span className={`shrink-0 text-[10px] font-bold rounded-full px-2 py-1 ${failed ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-800'}`}>
                      {entry.needs_review ? 'نیازمند بررسی' : failed ? 'ناموفق' : 'در انتظار'}
                    </span>
                  </div>
                  {info.title && <p className="text-xs text-gray-600 mt-1 break-words">{info.title}</p>}
                  <div className="flex flex-wrap gap-x-3 gap-y-1 mt-2 text-[10px] text-gray-500">
                    {info.school && <span>مدرسه: {info.school}</span>}
                    {info.amount > 0 && <span>مبلغ: {info.amount.toLocaleString('fa-IR')} ریال</span>}
                    <span>{new Date(entry.created_at).toLocaleString('fa-IR')}</span>
                  </div>
                  {failed && entry.error && <p className="text-[10px] text-rose-700 mt-2 break-words">{entry.error}</p>}
                  {entry.needs_review && <p className="text-[10px] text-amber-800 mt-1">احتمال ثبت در سرور وجود دارد؛ ابتدا در Google Sheet بررسی کنید.</p>}
                  <div className="flex items-center gap-2 mt-2">
                    {failed && !entry.needs_review && <button type="button" onClick={() => retryFailedSyncOne(entry.key)} className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2.5 py-1.5 text-[10px] font-bold text-rose-700"><RotateCcw className="w-3 h-3" /> تلاش مجدد</button>}
                    <button type="button" disabled={index === 0 || savingOrder || syncStatus === 'syncing'} onClick={() => void moveByButton(entry.key, -1)} className="rounded-lg border border-gray-200 p-1.5 text-gray-600 disabled:opacity-30" aria-label="انتقال به بالا"><ArrowUp className="w-3.5 h-3.5" /></button>
                    <button type="button" disabled={index === orderedEntries.length - 1 || savingOrder || syncStatus === 'syncing'} onClick={() => void moveByButton(entry.key, 1)} className="rounded-lg border border-gray-200 p-1.5 text-gray-600 disabled:opacity-30" aria-label="انتقال به پایین"><ArrowDown className="w-3.5 h-3.5" /></button>
                    <button type="button" disabled={savingOrder || syncStatus === 'syncing'} onClick={() => void removeEntry(entry)} className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2 py-1.5 text-[10px] font-bold text-rose-700 disabled:opacity-40" aria-label="حذف از صف"><Trash2 className="w-3.5 h-3.5" /> {entry.needs_review ? 'بررسی شد؛ پاک شود' : 'حذف از صف'}</button>
                  </div>
                </div>
              </article>
            );
          })}
          {orderedEntries.length > visibleLimit && (
            <button
              type="button"
              onClick={() => setVisibleLimit((n) => n + OUTBOX_BATCH_SIZE)}
              className="w-full rounded-xl border border-purple-200 bg-purple-50 py-2.5 text-xs font-bold text-[#62205f]"
            >
              نمایش {OUTBOX_BATCH_SIZE.toLocaleString('fa-IR')} مورد بعدی ({(orderedEntries.length - visibleLimit).toLocaleString('fa-IR')} مورد دیگر)
            </button>
          )}
        </div>
      )}
      {savingOrder && (
        <div className="text-center text-xs text-gray-500 flex items-center justify-center gap-2"><RefreshCw className="w-3.5 h-3.5 animate-spin" /> در حال ذخیره ترتیب صف...</div>
      )}
    </div>
  );
};

import React, { useState } from 'react';
import { CheckCircle2, MessageSquareShare, SkipForward, Users, X } from 'lucide-react';
import { composeSms, type SmsComposeGroup } from '../services/nativeSms';
import { useBackClose } from '../hooks/useBackClose';

interface Props<T> {
  title: string;
  groups: SmsComposeGroup<T>[];
  /** Short label of one recipient, shown in the list. */
  nameOf: (item: T) => string;
  /** Called after the messaging app was opened for a group (used to write the history). */
  onOpened: (group: SmsComposeGroup<T>) => void;
  /** Called when a group could not be opened. */
  onFailed?: (group: SmsComposeGroup<T>, error: string) => void;
  onClose: () => void;
}

/**
 * Walks through message groups one by one. Each tap opens the phone's own messaging app with the numbers (one group
 * message) and the text filled in; the person presses send there and comes back for the next group.
 */
export function SmsComposeQueueModal<T>({ title, groups, nameOf, onOpened, onFailed, onClose }: Props<T>) {
  useBackClose(true, onClose);
  const [index, setIndex] = useState(0);
  const [error, setError] = useState('');
  const [opened, setOpened] = useState(0);
  const done = index >= groups.length;
  const group = groups[index];

  const open = async () => {
    if (!group) return;
    setError('');
    try {
      await composeSms(group.phones, group.message);
      onOpened(group);
      setOpened((n) => n + 1);
      setIndex((i) => i + 1);
    } catch (err) {
      const text = err instanceof Error ? err.message : 'باز کردن برنامه پیامک انجام نشد.';
      setError(text);
      onFailed?.(group, text);
    }
  };

  return (
    <div className="fixed inset-0 z-[70] bg-black/50 backdrop-blur-xs flex items-center justify-center p-4" dir="rtl">
      <div className="bg-white rounded-3xl max-w-md w-full p-5 space-y-4 shadow-xl border border-[#e5dde8] max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between gap-3">
          <h4 className="text-base font-bold text-[#341648] flex items-center gap-2">
            <MessageSquareShare className="w-5 h-5" /> {title}
          </h4>
          <button type="button" onClick={onClose} className="p-1.5 rounded-xl hover:bg-gray-100 text-gray-500" aria-label="بستن">
            <X className="w-5 h-5" />
          </button>
        </div>

        {done ? (
          <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-4 text-sm text-emerald-900 flex items-start gap-2">
            <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" />
            <span>
              {opened.toLocaleString('fa-IR')} پیام در برنامه پیامک آماده شد. ارسال نهایی با دکمه‌ی ارسال همان برنامه انجام می‌شود؛
              اگر یکی را نفرستادید، همان‌جا لغوش کنید.
            </span>
          </div>
        ) : (
          <>
            <div className="flex items-center justify-between text-xs font-bold text-purple-900">
              <span>پیام {(index + 1).toLocaleString('fa-IR')} از {groups.length.toLocaleString('fa-IR')}</span>
              <span className="flex items-center gap-1">
                <Users className="w-4 h-4" /> {group.phones.length.toLocaleString('fa-IR')} گیرنده
              </span>
            </div>
            <div className="h-1.5 rounded-full bg-purple-100 overflow-hidden">
              <div className="h-full bg-purple-700 transition-all" style={{ width: `${(index / groups.length) * 100}%` }} />
            </div>
            <div className="rounded-2xl border border-gray-200 bg-gray-50 p-3 text-xs text-gray-700 leading-6 max-h-28 overflow-y-auto">
              {group.items.slice(0, 12).map((it, i) => (
                <span key={i} className="inline-block ml-2">{nameOf(it)}{i < Math.min(group.items.length, 12) - 1 ? '،' : ''}</span>
              ))}
              {group.items.length > 12 && <span className="text-gray-500"> و {(group.items.length - 12).toLocaleString('fa-IR')} نفر دیگر</span>}
            </div>
            <div className="rounded-2xl border border-[#e5dde8] bg-white p-3 text-xs text-gray-800 leading-7 whitespace-pre-wrap max-h-40 overflow-y-auto">
              {group.message}
            </div>
            {group.phones.length > 1 && (
              <p className="text-[11px] leading-6 text-amber-900 bg-amber-50 border border-amber-200 rounded-xl p-2.5">
                همه‌ی این شماره‌ها در یک گروه باز می‌شوند. اگر نمی‌خواهید گیرنده‌ها همدیگر را ببینند، در برنامه پیامک گزینه‌ی
                «ارسال جداگانه / پیام انبوه (Mass text)» را روشن کنید.
              </p>
            )}
            {error && <p className="text-[11px] font-bold text-rose-700">{error}</p>}
          </>
        )}

        <div className="flex items-center justify-end gap-2 pt-1">
          {done ? (
            <button type="button" onClick={onClose} className="px-5 py-2.5 rounded-xl bg-purple-700 text-white text-xs font-bold">
              بستن
            </button>
          ) : (
            <>
              {groups.length > 1 && (
                <button
                  type="button"
                  onClick={() => setIndex((i) => i + 1)}
                  className="px-3 py-2.5 rounded-xl border border-gray-300 text-xs font-bold text-gray-600 flex items-center gap-1"
                >
                  <SkipForward className="w-4 h-4" /> رد کردن
                </button>
              )}
              <button
                type="button"
                onClick={open}
                className="px-5 py-2.5 rounded-xl bg-purple-700 hover:bg-purple-800 text-white text-xs font-bold flex items-center gap-1.5 shadow-md active:scale-95"
              >
                <MessageSquareShare className="w-4 h-4" /> باز کردن در برنامه پیامک
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

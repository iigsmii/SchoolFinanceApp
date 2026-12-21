import React, { useState, useEffect } from 'react';
import { todayJalali } from '../utils/jalali';
import { Clock } from 'lucide-react';

export const DashboardClock: React.FC<{ variant?: 'dark' | 'light' }> = React.memo(({ variant = 'dark' }) => {
  const [clock, setClock] = useState<{ timeStr: string; dateStr: string; dayKey: string }>(() => {
    const now = new Date();
    const dayKey = `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}`;
    return {
      timeStr: `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`,
      dateStr: todayJalali(),
      dayKey,
    };
  });

  useEffect(() => {
    const updateTime = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const now = new Date();
      const hours = String(now.getHours()).padStart(2, '0');
      const minutes = String(now.getMinutes()).padStart(2, '0');
      const seconds = String(now.getSeconds()).padStart(2, '0');
      const nextKey = `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}`;
      setClock((prev) => ({
        timeStr: `${hours}:${minutes}:${seconds}`,
        dateStr: prev.dayKey === nextKey ? prev.dateStr : todayJalali(),
        dayKey: nextKey,
      }));
    };

    const interval = setInterval(updateTime, 1000);
    const onVis = () => { if (document.visibilityState === 'visible') updateTime(); };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);

  if (variant === 'light') {
    return (
      <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#5c436b] shrink-0 whitespace-nowrap">
        <Clock className="w-3.5 h-3.5 text-[#7a5d8a] shrink-0" />
        <span>{clock.dateStr}</span>
        <span className="text-gray-300">·</span>
        <span className="font-mono tabular-nums text-[#341648] font-semibold" dir="ltr">
          {clock.timeStr}
        </span>
      </span>
    );
  }

  return (
    <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#ffd353] bg-black/40 px-2 py-0.5 rounded-lg border border-white/10 shrink-0">
      <Clock className="w-3 h-3 text-[#ffd353]" />
      <span>{clock.dateStr}</span>
      <span className="opacity-40">|</span>
      <span className="font-mono tabular-nums">{clock.timeStr}</span>
    </div>
  );
});

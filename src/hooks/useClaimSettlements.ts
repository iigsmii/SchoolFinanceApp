import { useCallback, useState } from 'react';
import { useApp } from '../context/AppContext';

/** سابقه‌ی تسویه‌ی طلب مدیران از حافظه‌ی محلی دستگاه (IndexedDB)؛ بروزرسانی از سرور فقط هنگام همگام‌سازی یا درخواست دستی. */
export function useClaimSettlements(_enabled: boolean = true) {
  const { claimSettlements, refreshClaimSettlements } = useApp();
  const [error, setError] = useState('');

  const reload = useCallback(async (force: boolean = true) => {
    try {
      const ok = await refreshClaimSettlements({ force });
      setError(ok ? '' : 'بروزرسانی سابقه تسویه‌ها از سرور ممکن نشد؛ نسخه ذخیره‌شده نمایش داده می‌شود.');
    } catch {
      setError('بروزرسانی سابقه تسویه‌ها از سرور ممکن نشد؛ نسخه ذخیره‌شده نمایش داده می‌شود.');
    }
  }, [refreshClaimSettlements]);

  return { settlements: claimSettlements, error, reload };
}

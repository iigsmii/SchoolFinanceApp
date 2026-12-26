import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { useBackClose } from '../hooks/useBackClose';

/**
 * Full-screen page for a warning that blocked a save, so the user never has to scroll up inside the form to find it.
 * The form stays mounted underneath: nothing typed is lost.
 */
export const FormAlertDialog: React.FC<{ message: string; onClose: () => void }> = ({ message, onClose }) => {
  useBackClose(Boolean(message), onClose);
  if (!message) return null;
  return (
    <div role="alertdialog" aria-modal="true" aria-label="اخطار ثبت" dir="rtl" className="fixed inset-0 z-[90] bg-white flex flex-col">
      <div className="flex-1 min-h-0 overflow-y-auto">
        <div className="min-h-full flex flex-col items-center justify-center gap-4 p-6 text-center">
          <div className="w-20 h-20 rounded-full bg-rose-100 flex items-center justify-center">
            <AlertTriangle className="w-10 h-10 text-rose-600" />
          </div>
          <h2 className="text-lg font-black text-rose-700">ثبت انجام نشد</h2>
          <p className="max-w-md text-base font-bold leading-8 text-[#341648] whitespace-pre-line">{message}</p>
        </div>
      </div>
      <div className="p-4 border-t border-gray-100">
        <button type="button" onClick={onClose} className="w-full min-h-[52px] rounded-2xl bg-[#62205f] text-white text-sm font-black">
          بازگشت و اصلاح
        </button>
      </div>
    </div>
  );
};

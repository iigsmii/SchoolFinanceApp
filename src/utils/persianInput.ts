/**
 * Persian Number & Input Utility Functions
 *
 * Provides safe conversions for parsing Persian/Arabic digits to English digits
 * without DOM hijacking, ensuring Android/iOS mobile virtual keyboards,
 * backspace, and cursor navigation work 100% normally.
 */

export const toLatinDigits = (str: string = ''): string => {
  if (!str) return '';
  return String(str).replace(/[۰-۹٠-٩]/g, (char) => {
    const code = char.charCodeAt(0);
    // 0x06F0 to 0x06F9: Persian digits ۰-۹
    // 0x0660 to 0x0669: Arabic digits ٠-٩
    return String(code >= 0x06f0 && code <= 0x06f9 ? code - 0x06f0 : code - 0x0660);
  });
};

/**
 * Normalizes general Persian text: converts Arabic Yeh/Kaf to Persian, cleans tatweel,
 * retains proper Persian half-spaces.
 */
export const normalizePersianCleanText = (str: string = ''): string => {
  if (!str) return '';
  return String(str)
    .replace(/[يىئ]/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/[ةۀ]/g, 'ه')
    .replace(/ـ+/g, '') // strip tatweel
    .replace(/[ \t]+/g, ' ')
    .trim();
};

/**
 * Safe amount input change handler that preserves cursor position even when commas are added/removed.
 * Prevents mobile keyboards from jumping to the end, dropping characters, or truncating text.
 */
export const handleAmountInputChange = (
  e: React.ChangeEvent<HTMLInputElement>,
  onChange: (formattedVal: string) => void
) => {
  const input = e.target;
  const raw = input.value;
  const latin = toLatinDigits(raw);
  const digitsOnly = latin.replace(/\D/g, '');

  if (!digitsOnly) {
    onChange('');
    return;
  }

  const oldCursor = input.selectionStart || 0;
  const digitsBeforeCursor = latin.slice(0, oldCursor).replace(/\D/g, '').length;

  const formatted = Number(digitsOnly).toLocaleString('en-US');
  onChange(formatted);

  // Restore cursor based on digit position rather than absolute char index
  if (typeof requestAnimationFrame !== 'undefined') {
    requestAnimationFrame(() => {
      let count = 0;
      let newPos = formatted.length;
      for (let i = 0; i < formatted.length; i++) {
        if (/\d/.test(formatted[i])) {
          count++;
          if (count === digitsBeforeCursor) {
            newPos = i + 1;
            break;
          }
        }
      }
      try {
        input.setSelectionRange(newPos, newPos);
      } catch {
        // ignore in environments that do not support selection
      }
    });
  }
};

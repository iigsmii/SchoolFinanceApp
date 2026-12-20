import React, { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import appLogo from '../assets/images/quran_school_finance_logo_1792312844966.jpg';
import { Student, Transaction } from '../types';
import { jalaliFromGregorian, todayJalali, formatRial } from '../utils/jalali';
import { calculateStudentTuitionBalance } from '../utils/debt';
import { Printer, X, PenTool, MessageSquare, LoaderCircle, AlertCircle } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { SignatureUploader } from './SignatureUploader';
import { composeSms } from '../services/nativeSms';

interface InvoicePrintModalProps {
  student: Student;
  transactions: Transaction[];
  balance: number;
  onClose: () => void;
}

const SHIA_NARRATIONS = [
  {
    narrator: 'امیرالمؤمنین علیه‌السلام',
    text: '«عَلَى الإِنصافِ تَرسَخُ المَوَدَّةُ»',
    meaning: 'انصاف، دوستی را استوار می‌کند.',
    source: 'غرر الحکم و درر الکلم، حدیث ۶۱۹۰',
  },
  {
    narrator: 'امیرالمؤمنین علیه‌السلام',
    text: '«زَكاةُ القُدرَةِ الإِنصافُ»',
    meaning: 'زکات و شکرانه قدرت، رعایت انصاف است.',
    source: 'غرر الحکم و درر الکلم، حدیث ۵۴۴۸',
  },
  {
    narrator: 'امیرالمؤمنین علیه‌السلام',
    text: '«الأَمانَةُ تُؤَدّي إِلَى الصِّدقِ»',
    meaning: 'امانت‌داری به راستگویی می‌انجامد.',
    source: 'غرر الحکم و درر الکلم؛ میزان الحکمة، باب امانت',
  },
  {
    narrator: 'امیرالمؤمنین علیه‌السلام',
    text: '«إِذا قَوِيَتِ الأَمانَةُ كَثُرَ الصِّدقُ»',
    meaning: 'هرگاه امانت‌داری نیرومند شود، راستگویی فراوان می‌شود.',
    source: 'غرر الحکم و درر الکلم؛ میزان الحکمة، باب امانت',
  },
  {
    narrator: 'امیرالمؤمنین علیه‌السلام',
    text: '«الأَمانَةُ وَالوَفاءُ صِدقُ الأَفعالِ»',
    meaning: 'امانت‌داری و وفای به عهد، راستی در کردار است.',
    source: 'غرر الحکم و درر الکلم؛ میزان الحکمة، باب امانت',
  },
  {
    narrator: 'امام جعفر صادق (علیه‌السلام)',
    text: '«إِنَّ اللَّهَ لَمْ يَبْعَثْ نَبِيّاً إِلَّا بِصِدْقِ الْحَدِيثِ وَأَدَاءِ الْأَمَانَةِ»',
    meaning: 'خداوند هیچ پیامبری را نفرستاد مگر با راستگویی و ادای امانت.',
    source: 'الکافی، جلد ۲، صفحه ۱۰۴؛ و جلد ۵، صفحه ۱۳۳',
  },
  {
    narrator: 'پیامبر اکرم (صلی‌الله‌علیه‌وآله)',
    text: '«لا إيمانَ لِمَن لا أَمانَةَ لَهُ»',
    meaning: 'کسی که امانت‌دار نیست، ایمان کامل ندارد.',
    source: 'الأمالی شیخ صدوق؛ نقل‌شده در میزان الحکمة، باب امانت',
  },
  {
    narrator: 'امیرالمؤمنین علیه‌السلام',
    text: '«مَن عُرِفَ بِالكَذِبِ لَمْ يُقْبَلْ صِدْقُهُ»',
    meaning: 'کسی که به دروغگویی شناخته شود، سخن راستش نیز پذیرفته نمی‌شود.',
    source: 'غرر الحکم و درر الکلم، حدیث ۸۰۱۰',
  },
  {
    narrator: 'امیرالمؤمنین علیه‌السلام',
    text: '«لَيسَ مِنَ العَدلِ القَضاءُ عَلَى الثِّقَةِ بِالظَّنِّ»',
    meaning: 'داوری درباره فرد امین بر پایه گمان، از عدالت نیست.',
    source: 'غرر الحکم و درر الکلم، حدیث ۷۵۰۰',
  },
  {
    narrator: 'امیرالمؤمنین علیه‌السلام',
    text: '«أَدُّوا الأَمانَةَ وَلَوْ إِلَى قَتَلَةِ أَوْلادِ الأَنْبِياءِ»',
    meaning: 'امانت را ادا کنید، حتی اگر صاحب آن با شما دشمن باشد.',
    source: 'بحار الأنوار، جلد ۷۵، صفحه ۱۱۵؛ نقل از منابع روایی شیعه',
  },
  {
    narrator: 'امام جعفر صادق (علیه‌السلام)',
    text: '«أَنْصِفِ النَّاسَ مِنْ نَفْسِكَ»',
    meaning: 'با مردم منصفانه رفتار کن و انصاف را از خودت آغاز کن.',
    source: 'الکافی، جلد ۲، صفحه ۴۷۴، باب الإنصاف والعدل',
  },
  {
    narrator: 'امام جعفر صادق (علیه‌السلام)',
    text: '«وَمُؤَاسَاتُكَ الْأَخَ فِي الْمَالِ»',
    meaning: 'از نشانه‌های نیکی، یاری و همراهی برادر دینی در امور مالی است.',
    source: 'الکافی، جلد ۲، صفحه ۴۷۴، باب الإنصاف والعدل',
  },
];

export const InvoicePrintModal: React.FC<InvoicePrintModalProps> = ({
  student,
  transactions,
  balance,
  onClose,
}) => {
  const { managerSignature, setManagerSignature, accentColor, getStudentBalance, smsConfig } = useApp();
  const [showSignatureModal, setShowSignatureModal] = useState(false);
  const [isPdfLoading, setIsPdfLoading] = useState(false);
  const [pdfError, setPdfError] = useState('');
  const [smsNotice, setSmsNotice] = useState('');
  const [paperSize, setPaperSize] = useState<'a4' | 'a5'>('a4');
  const [showSmsOptions, setShowSmsOptions] = useState(false);
  const [smsRecipient, setSmsRecipient] = useState<'mother' | 'father'>('mother');
  const [smsMethod, setSmsMethod] = useState<'phone' | 'system'>('phone');
  const [hadithRandomSeed] = useState(() => Math.random());
  const [securityCode] = useState(() => `SF-${student.id}-${Date.now().toString(36).toUpperCase()}`);

  useEffect(() => {
    const handleAppBack = () => {
      if (showSignatureModal) setShowSignatureModal(false);
      else onClose();
    };
    window.addEventListener('app:back', handleAppBack);
    return () => window.removeEventListener('app:back', handleAppBack);
  }, [showSignatureModal, onClose]);

  const loadPdfScript = (src: string, test: () => boolean) => new Promise<void>((resolve, reject) => {
    if (test()) { resolve(); return; }
    let script = document.querySelector(`script[data-pdf-lib="${src}"]`) as HTMLScriptElement | null;
    if (script && script.dataset.failed === 'true') { script.remove(); script = null; }
    if (script?.dataset.loaded === 'true' && !test()) { script.remove(); script = null; }
    const target = script || document.createElement('script');
    let settled = false;
    const timeoutId = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      target.dataset.failed = 'true';
      reject(new Error('بارگذاری ابزار ساخت PDF بیش از ۱۵ ثانیه طول کشید. اتصال اینترنت یا دسترسی برنامه به کتابخانه PDF را بررسی کنید.'));
    }, 15000);
    const finish = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeoutId);
      if (test()) {
        target.dataset.loaded = 'true';
        resolve();
      } else {
        target.dataset.failed = 'true';
        reject(new Error('کتابخانه PDF بارگذاری شد اما قابل استفاده نیست.'));
      }
    };
    target.addEventListener('load', finish, { once: true });
    target.addEventListener('error', () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeoutId);
      target.dataset.failed = 'true';
      reject(new Error('بارگذاری کتابخانه PDF ناموفق بود؛ اتصال اینترنت را بررسی و دوباره تلاش کنید.'));
    }, { once: true });
    if (!script) {
      target.src = src;
      target.async = true;
      target.dataset.pdfLib = src;
      document.head.appendChild(target);
    }
  });

  const handleDownloadPdf = async () => {
    setPdfError('');
    setIsPdfLoading(true);
    try {
      await loadPdfScript('https://cdn.jsdelivr.net/npm/html2canvas-pro@1.5.11/dist/html2canvas-pro.min.js', () => typeof (window as any).html2canvas === 'function');
      await loadPdfScript('https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js', () => Boolean((window as any).jspdf?.jsPDF));
      const target = document.getElementById('printable-invoice');
      if (!target) throw new Error('محتوای فاکتور پیدا نشد.');
      const captureWidth = paperSize === 'a4' ? 794 : 620;
      const canvas = await (window as any).html2canvas(target, {
        scale: 2,
        useCORS: true,
        backgroundColor: '#ffffff',
        logging: false,
        windowWidth: Math.max(captureWidth, 820),
        onclone: (clonedDocument: Document) => {
          const clonedInvoice = clonedDocument.getElementById('printable-invoice');
          if (clonedInvoice) {
            clonedInvoice.classList.add('is-exporting-pdf');
            clonedInvoice.style.overflow = 'visible';
            clonedInvoice.style.height = 'auto';
            clonedInvoice.style.maxHeight = 'none';
            clonedInvoice.style.width = `${captureWidth}px`;
            clonedInvoice.style.maxWidth = `${captureWidth}px`;
            clonedInvoice.style.padding = '24px';
          }
        },
      });
      const JsPDF = (window as any).jspdf.jsPDF;
      const pdf = new JsPDF({ orientation: 'portrait', unit: 'mm', format: paperSize, compress: true });
      const pageWidth = paperSize === 'a4' ? 210 : 148;
      const pageHeight = paperSize === 'a4' ? 297 : 210;
      const margin = 8;
      const printableWidth = pageWidth - margin * 2;
      const printableHeight = pageHeight - margin * 2;
      const pxPerMm = canvas.width / printableWidth;
      const pageHeightPx = Math.floor(printableHeight * pxPerMm);
      let offsetY = 0;
      let page = 0;
      while (offsetY < canvas.height) {
        const sliceHeight = Math.min(pageHeightPx, canvas.height - offsetY);
        const pageCanvas = document.createElement('canvas');
        pageCanvas.width = canvas.width;
        pageCanvas.height = sliceHeight;
        const ctx = pageCanvas.getContext('2d');
        if (!ctx) throw new Error('ساخت تصویر فاکتور در مرورگر ناموفق بود.');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, pageCanvas.width, pageCanvas.height);
        ctx.drawImage(canvas, 0, offsetY, canvas.width, sliceHeight, 0, 0, canvas.width, sliceHeight);
        if (page > 0) pdf.addPage();
        const image = pageCanvas.toDataURL('image/jpeg', 0.94);
        pdf.addImage(image, 'JPEG', margin, margin, printableWidth, sliceHeight / pxPerMm, undefined, 'FAST');
        offsetY += sliceHeight;
        page += 1;
      }
      const safeName = (student.name || 'دانش‌آموز').replace(/[\\/:*?"<>|]/g, '-').trim();
      const fileName = `رسید-شهریه-${safeName}-${student.id}.pdf`;

      if (Capacitor.isNativePlatform()) {
        const dataUri = pdf.output('datauristring');
        const base64Data = dataUri.substring(dataUri.indexOf(',') + 1);
        const filePath = `invoices/${fileName}`;
        await Filesystem.writeFile({
          path: filePath,
          data: base64Data,
          directory: Directory.Cache,
          recursive: true,
        });
        const savedFile = await Filesystem.getUri({
          path: filePath,
          directory: Directory.Cache,
        });
        await Share.share({
          title: 'فاکتور شهریه دانش‌آموز',
          text: `فاکتور شهریه ${student.name}`,
          url: savedFile.uri,
          dialogTitle: 'ذخیره یا ارسال فایل PDF',
        });
      } else {
        pdf.save(fileName);
      }
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'ساخت فایل PDF ناموفق بود.';
      if (Capacitor.isNativePlatform()) {
        setPdfError(`${reason} فایل ذخیره نشد؛ لطفاً دوباره تلاش کنید. اگر ادامه داشت، اتصال اینترنت را بررسی کنید.`);
      } else {
        setPdfError(`${reason} پنجره چاپ باز می‌شود؛ در مقصد چاپ، «ذخیره به‌صورت PDF» را انتخاب کنید.`);
        window.setTimeout(() => window.print(), 250);
      }
    } finally {
      setIsPdfLoading(false);
    }
  };

  const handlePaymentSms = () => {
    setSmsNotice('');
    const remaining = getStudentBalance(student.id).debt;
    const preferredPhone = smsRecipient === 'mother'
      ? (student.mother_phone || '')
      : (student.father_phone || student.phone || '');
    const phone = preferredPhone.trim();
    if (!phone) {
      setSmsNotice(
        smsRecipient === 'mother'
          ? 'شماره تلفن مادر ثبت نشده است.'
          : 'شماره تلفن پدر ثبت نشده است.'
      );
      return;
    }
    const latestPayment = transactions
      .filter((t) => Number(t.student_id) === Number(student.id) && t.kind === 'شهریه' && t.review_status !== 'rejected' && (t.credit || t.amount || 0) > 0)
      .sort((a, b) => (new Date(b.date).getTime() || 0) - (new Date(a.date).getTime() || 0))[0];
    if (!latestPayment) {
      setSmsNotice('برای این دانش‌آموز پرداخت شهریه تأییدشده‌ای ثبت نشده است؛ ابتدا پرداخت را ثبت کنید.');
      return;
    }
    const paidAmount = latestPayment.credit || latestPayment.amount || 0;
    const paymentDate = latestPayment.jalali_date || jalaliFromGregorian(latestPayment.date);
    const message = `ولی گرامی دانش‌آموز ${student.name}، پرداخت شهریه به مبلغ ${formatRial(paidAmount)} ریال در تاریخ ${paymentDate} ثبت شد. مانده شهریه: ${formatRial(remaining)} ریال. با احترام، مدرسة القرآن الکریم شهرضا`;
    if (smsMethod === 'phone') {
      void composeSms([phone], message)
        .then(() => {
          setShowSmsOptions(false);
          setSmsNotice('');
        })
        .catch((err) => {
          setSmsNotice(err instanceof Error ? err.message : 'باز کردن برنامه پیامک انجام نشد.');
        });
      return;
    }
    if (!smsConfig.enabled || !smsConfig.apiUrl || !smsConfig.apiKey) {
      setSmsNotice('برای ارسال از سامانه، ابتدا پنل پیامک را در بخش «سامانه پیامک» تنظیم و فعال کنید.');
      return;
    }
    setSmsNotice('ارسال مستقیم از پنل پیامک هنوز از این صفحه فعال نیست؛ لطفاً گزینه «از پیامک گوشی» یا صفحه «سامانه پیامک» را انتخاب کنید.');
  };

  const studentTxs = transactions
    .filter((t) => Number(t.student_id) === Number(student.id) && t.review_status !== 'rejected')
    .sort((a, b) => (new Date(a.date).getTime() || 0) - (new Date(b.date).getTime() || 0));

  const tuitionLedger = calculateStudentTuitionBalance(student.id, transactions);
  const totalDebit = tuitionLedger.totalDebit;
  const totalCredit = tuitionLedger.totalCredit;
  const effectiveBalance = Number.isFinite(balance) ? balance : tuitionLedger.balance;
  const narration = SHIA_NARRATIONS[Math.floor(hadithRandomSeed * SHIA_NARRATIONS.length)];

  const getRowInfo = (t: Transaction) => {
    const isDebt = t.kind === 'شهریه_بدهی' || (t.debit || 0) > 0;
    const isDiscount = t.kind === 'تخفیف_شهریه' || String(t.payment_method || '').includes('تخفیف');
    const isPending = t.review_status === 'pending' || t.review_status === 'delete_pending';
    const debitVal = isDebt ? Number(t.debit ?? t.amount ?? 0) : 0;
    const creditVal = !isDebt ? Number(t.credit ?? t.amount ?? 0) : 0;
    const typeLabel = isDebt ? 'بدهی' : isDiscount ? 'تخفیف' : 'پرداخت';
    const typeClass = isDebt ? 'text-rose-700' : isDiscount ? 'text-amber-700' : 'text-teal-700';
    const title = isDebt
      ? (t.description || t.comment || 'ثبت بدهی شهریه')
      : isDiscount
      ? (t.discount_reason || t.description || t.comment || 'تخفیف شهریه مصوب')
      : 'پرداخت بابت شهریه مصوب';
    const subDetail = !isDebt && !isDiscount && (t.description || t.comment)
      ? (t.description || t.comment)
      : '';
    return { isDebt, isDiscount, isPending, debitVal, creditVal, typeLabel, typeClass, title, subDetail };
  };

  return (
    <div className="invoice-print-root fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-0 sm:p-4 overflow-hidden">
      <div className="bg-[#f4f6f9] sm:rounded-3xl max-w-4xl w-full h-[100dvh] sm:h-auto sm:max-h-[94dvh] flex flex-col shadow-2xl sm:border border-slate-200 overflow-hidden min-w-0">
        {/* Modal Controls Bar (Hidden during print) */}
        <div className="no-print shrink-0 px-4 sm:px-6 py-3 border-b border-slate-200 bg-white w-full min-w-0 space-y-2.5 sm:space-y-0 sm:flex sm:items-center sm:justify-between sm:gap-4">
          <div className="flex items-center justify-between gap-2 min-w-0">
            <h2 className="text-sm sm:text-base font-bold text-[#162a47] truncate">فاکتور و صورتحساب رسمی</h2>
            <button
              type="button"
              onClick={onClose}
              className="sm:hidden min-w-[40px] min-h-[40px] flex items-center justify-center text-slate-500 rounded-xl hover:bg-slate-100 active:scale-95 transition-all"
              aria-label="بستن پیش‌نمایش"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 min-w-0 sm:justify-end">
            <div className="flex items-center gap-0.5 rounded-xl border border-slate-200 bg-slate-100 p-0.5 shrink-0" aria-label="اندازه برگه PDF">
              <button
                type="button"
                onClick={() => setPaperSize('a4')}
                className={`min-h-[36px] rounded-lg px-2.5 text-xs font-bold transition-colors ${paperSize === 'a4' ? 'bg-white text-[#162a47] shadow-xs' : 'text-slate-600 hover:text-slate-900'}`}
              >
                A4
              </button>
              <button
                type="button"
                onClick={() => setPaperSize('a5')}
                className={`min-h-[36px] rounded-lg px-2.5 text-xs font-bold transition-colors ${paperSize === 'a5' ? 'bg-white text-[#162a47] shadow-xs' : 'text-slate-600 hover:text-slate-900'}`}
              >
                A5
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowSignatureModal((v) => !v)}
              className="min-h-[40px] flex items-center justify-center gap-1.5 px-3 bg-slate-50 hover:bg-slate-100 text-[#162a47] border border-slate-200 rounded-xl font-semibold text-xs whitespace-nowrap transition-colors"
            >
              <PenTool className="w-3.5 h-3.5 shrink-0" />
              <span>{managerSignature ? 'ویرایش امضا' : 'افزودن امضا'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setSmsNotice('');
                setShowSmsOptions((v) => !v);
              }}
              className="min-h-[40px] flex items-center justify-center gap-1.5 px-3 bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-200 rounded-xl font-semibold text-xs whitespace-nowrap transition-colors"
              title="آماده‌سازی پیام تشکر و مانده شهریه در برنامه پیامک گوشی"
            >
              <MessageSquare className="w-3.5 h-3.5 shrink-0" />
              <span>پیامک تشکر</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={isPdfLoading}
              className="min-h-[40px] flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-4 text-white rounded-xl font-bold text-xs whitespace-nowrap hover:opacity-90 active:scale-95 transition-all shadow-xs disabled:opacity-60"
              style={{ backgroundColor: accentColor }}
            >
              {isPdfLoading ? <LoaderCircle className="w-4 h-4 animate-spin shrink-0" /> : <Printer className="w-4 h-4 shrink-0" />}
              <span>{isPdfLoading ? 'در حال ساخت...' : 'چاپ / PDF'}</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="hidden sm:flex min-w-[40px] min-h-[40px] items-center justify-center text-slate-400 hover:text-slate-700 rounded-xl hover:bg-slate-100 transition-colors shrink-0"
              aria-label="بستن پیش‌نمایش"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Scrollable body — strictly vertical scrolling only */}
        <div className="flex-1 overflow-y-auto overflow-x-hidden min-w-0 p-3 sm:p-6 space-y-3">
          {showSmsOptions && (
            <div className="no-print rounded-2xl border border-teal-200 bg-white p-4 space-y-3 shadow-xs">
              <div className="text-sm font-bold text-[#162a47]">تنظیم ارسال پیامک به ولی دانش‌آموز</div>
              {smsNotice && (
                <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span className="break-words min-w-0">{smsNotice}</span>
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="flex flex-col gap-1.5 text-xs font-semibold text-slate-700 min-w-0">
                  گیرنده پیام
                  <select
                    value={smsRecipient}
                    onChange={(e) => { setSmsRecipient(e.target.value as 'mother' | 'father'); setSmsNotice(''); }}
                    className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900"
                  >
                    <option value="mother">مادر {student.mother_phone ? `(${student.mother_phone})` : '(ثبت نشده)'}</option>
                    <option value="father">پدر {student.father_phone || student.phone ? `(${student.father_phone || student.phone})` : '(ثبت نشده)'}</option>
                  </select>
                </label>
                <label className="flex flex-col gap-1.5 text-xs font-semibold text-slate-700 min-w-0">
                  روش ارسال
                  <select
                    value={smsMethod}
                    onChange={(e) => { setSmsMethod(e.target.value as 'phone' | 'system'); setSmsNotice(''); }}
                    className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900"
                  >
                    <option value="phone">از پیامک گوشی</option>
                    <option value="system">از سامانه پیامک مدرسه</option>
                  </select>
                </label>
              </div>
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={handlePaymentSms}
                  className="min-h-[42px] flex-1 sm:flex-initial rounded-xl px-5 text-sm font-bold text-white"
                  style={{ backgroundColor: accentColor }}
                >
                  ادامه و ارسال
                </button>
                <button
                  type="button"
                  onClick={() => { setShowSmsOptions(false); setSmsNotice(''); }}
                  className="min-h-[42px] rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700"
                >
                  انصراف
                </button>
              </div>
            </div>
          )}

          {pdfError && (
            <div className="no-print rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800 leading-6 break-words">
              {pdfError} اگر اینترنت در دسترس نیست، از گزینه «چاپ» استفاده کنید.
            </div>
          )}

          {showSignatureModal && (
            <div className="no-print rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
              <SignatureUploader
                currentSignature={managerSignature}
                onSave={(sig) => {
                  setManagerSignature(sig);
                  setShowSignatureModal(false);
                }}
                title="بارگذاری و تنظیم امضای رسمی فاکتور"
                accentColor={accentColor}
              />
            </div>
          )}

          <style>{`
            @media print {
              @page { size: ${paperSize} portrait; margin: 5mm; }
              .no-print { display: none !important; }
              .invoice-print-root { position: static !important; inset: auto !important; display: block !important; background: white !important; padding: 0 !important; overflow: visible !important; }
              #printable-invoice { overflow: visible !important; max-height: none !important; width: 100% !important; max-width: none !important; padding: 4mm !important; border: 0 !important; border-radius: 0 !important; box-shadow: none !important; }
              #printable-invoice .invoice-mobile-only { display: none !important; }
              #printable-invoice .invoice-desktop-only { display: block !important; }
              #printable-invoice .invoice-header-layout { flex-direction: row !important; align-items: center !important; justify-content: space-between !important; text-align: right !important; padding: 12px 16px !important; }
              #printable-invoice .invoice-header-meta { border-top: 0 !important; padding-top: 0 !important; text-align: right !important; width: auto !important; flex-direction: column !important; gap: 2px !important; }
              #printable-invoice .invoice-school-block { text-align: center !important; }
              #printable-invoice .invoice-meta-grid { grid-template-columns: repeat(2, minmax(0, 1fr)) !important; }
              #printable-invoice .invoice-summary-grid { grid-template-columns: repeat(3, minmax(0, 1fr)) !important; }
              #printable-invoice .invoice-footer-layout { flex-direction: row !important; align-items: flex-end !important; justify-content: space-between !important; text-align: right !important; }
              #printable-invoice table th, #printable-invoice table td { padding: 6px 8px !important; }
            }
            #printable-invoice.is-exporting-pdf .invoice-mobile-only { display: none !important; }
            #printable-invoice.is-exporting-pdf .invoice-desktop-only { display: block !important; }
            #printable-invoice.is-exporting-pdf .invoice-header-layout { flex-direction: row !important; align-items: center !important; justify-content: space-between !important; text-align: right !important; }
            #printable-invoice.is-exporting-pdf .invoice-header-meta { border-top: 0 !important; padding-top: 0 !important; text-align: right !important; width: auto !important; flex-direction: column !important; gap: 2px !important; }
            #printable-invoice.is-exporting-pdf .invoice-school-block { text-align: center !important; }
            #printable-invoice.is-exporting-pdf .invoice-meta-grid { grid-template-columns: repeat(2, minmax(0, 1fr)) !important; }
            #printable-invoice.is-exporting-pdf .invoice-summary-grid { grid-template-columns: repeat(3, minmax(0, 1fr)) !important; }
            #printable-invoice.is-exporting-pdf .invoice-footer-layout { flex-direction: row !important; align-items: flex-end !important; justify-content: space-between !important; text-align: right !important; }
          `}</style>

          {/* Printable Official Invoice Sheet */}
          <article
            id="printable-invoice"
            className="w-full min-w-0 max-w-full bg-white text-[#1e293b] font-['Vazirmatn',sans-serif] rounded-2xl border border-slate-200/90 shadow-xs p-4 sm:p-8 space-y-5 overflow-x-hidden"
          >
            {/* Header Banner */}
            <header className="invoice-header-layout rounded-2xl bg-[#162a47] text-white p-4 sm:p-5 border-b-[3px] border-[#c9a24b] flex flex-col sm:flex-row items-center sm:justify-between gap-3 sm:gap-4 min-w-0">
              <img
                src={appLogo}
                alt="لوگوی سیستم مالی مدرسة القرآن"
                referrerPolicy="no-referrer"
                className="w-16 h-16 sm:w-[72px] sm:h-[72px] rounded-xl object-cover border border-white/20 shrink-0"
              />
              <div className="invoice-school-block flex-1 min-w-0 text-center">
                <h1 className="text-base sm:text-xl font-bold leading-snug break-words" style={{ textWrap: 'balance' }}>
                  {student.school_name || 'مدرسة القرآن الکریم شهرضا'}
                </h1>
                <p className="text-xs sm:text-sm text-slate-200 mt-1">
                  فاکتور و صورتحساب رسمی شهریه دانش‌آموز
                </p>
              </div>
              <div className="invoice-header-meta w-full sm:w-auto border-t sm:border-t-0 border-white/15 pt-2.5 sm:pt-0 flex sm:flex-col items-center sm:items-end justify-between gap-1 text-[11px] sm:text-xs text-slate-200 shrink-0 tabular-nums">
                <span>تاریخ صدور: <strong className="text-white font-semibold">{todayJalali()}</strong></span>
                <span>شماره سند: <strong className="text-white font-semibold">{student.id}</strong></span>
              </div>
            </header>

            {/* Quick Financial Summary */}
            <section className="invoice-summary-grid grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-3 min-w-0">
              <div className="rounded-xl bg-slate-50 border border-slate-200/80 px-3.5 py-3 flex sm:flex-col items-center sm:items-start justify-between gap-1 min-w-0">
                <span className="text-[11px] font-medium text-slate-500">جمع بدهکاری</span>
                <span className="text-sm sm:text-base font-bold text-[#162a47] tabular-nums break-all">
                  {formatRial(totalDebit)} <span className="text-[11px] font-normal text-slate-500">ریال</span>
                </span>
              </div>
              <div className="rounded-xl bg-slate-50 border border-slate-200/80 px-3.5 py-3 flex sm:flex-col items-center sm:items-start justify-between gap-1 min-w-0">
                <span className="text-[11px] font-medium text-slate-500">جمع پرداخت و تخفیف</span>
                <span className="text-sm sm:text-base font-bold text-teal-700 tabular-nums break-all">
                  {formatRial(totalCredit)} <span className="text-[11px] font-normal text-slate-500">ریال</span>
                </span>
              </div>
              <div
                className={`rounded-xl border px-3.5 py-3 flex sm:flex-col items-center sm:items-start justify-between gap-1 min-w-0 ${
                  effectiveBalance > 0
                    ? 'bg-rose-50/70 border-rose-200'
                    : 'bg-teal-50/70 border-teal-200'
                }`}
              >
                <span className="text-[11px] font-medium text-slate-600">
                  {effectiveBalance > 0 ? 'مانده بدهی' : effectiveBalance < 0 ? 'مانده بستانکاری' : 'وضعیت حساب'}
                </span>
                <span
                  className={`text-sm sm:text-base font-bold tabular-nums break-all ${
                    effectiveBalance > 0 ? 'text-rose-700' : 'text-teal-700'
                  }`}
                >
                  {effectiveBalance === 0
                    ? 'تسویه‌شده'
                    : `${formatRial(Math.abs(effectiveBalance))} ریال`}
                </span>
              </div>
            </section>

            {/* Student Details */}
            <section className="space-y-3 min-w-0">
              <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-2">
                <h2 className="text-sm font-bold text-[#162a47]">مشخصات دانش‌آموز</h2>
                <span className="text-[11px] text-slate-500">پایه {student.grade || '—'}</span>
              </div>
              <div className="invoice-meta-grid grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-2 text-xs sm:text-sm min-w-0">
                <div className="flex items-baseline justify-between gap-3 py-1 border-b border-slate-100 min-w-0">
                  <span className="text-slate-500 shrink-0">نام و نام خانوادگی</span>
                  <span className="font-bold text-[#162a47] text-left break-words min-w-0">{student.name}</span>
                </div>
                <div className="flex items-baseline justify-between gap-3 py-1 border-b border-slate-100 min-w-0">
                  <span className="text-slate-500 shrink-0">مرکز آموزشی</span>
                  <span className="font-semibold text-slate-800 text-left break-words min-w-0">{student.school_name || 'مدرسة القرآن'}</span>
                </div>
                <div className="flex items-baseline justify-between gap-3 py-1 border-b border-slate-100 min-w-0">
                  <span className="text-slate-500 shrink-0">کد ملی</span>
                  <span className="font-semibold text-slate-800 tabular-nums text-left break-all" dir="ltr">{student.national_id || '—'}</span>
                </div>
                <div className="flex items-baseline justify-between gap-3 py-1 border-b border-slate-100 min-w-0">
                  <span className="text-slate-500 shrink-0">کد پارسیان</span>
                  <span className="font-semibold text-slate-800 tabular-nums text-left break-all" dir="ltr">{student.parsian_code || '—'}</span>
                </div>
                <div className="flex items-baseline justify-between gap-3 py-1 border-b border-slate-100 min-w-0">
                  <span className="text-slate-500 shrink-0">شماره تماس پدر</span>
                  <span className="text-slate-800 tabular-nums text-left break-all" dir="ltr">{student.father_phone || student.phone || '—'}</span>
                </div>
                <div className="flex items-baseline justify-between gap-3 py-1 border-b border-slate-100 min-w-0">
                  <span className="text-slate-500 shrink-0">شماره تماس مادر</span>
                  <span className="text-slate-800 tabular-nums text-left break-all" dir="ltr">{student.mother_phone || '—'}</span>
                </div>
              </div>
            </section>

            {/* Transactions Section */}
            <section className="space-y-3 min-w-0">
              <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-2">
                <h2 className="text-sm font-bold text-[#162a47]">ریز گردش حساب شهریه</h2>
                <span className="text-[11px] text-slate-500 tabular-nums">
                  {studentTxs.length.toLocaleString('fa-IR')} ردیف
                </span>
              </div>

              {studentTxs.length === 0 ? (
                <div className="rounded-xl bg-slate-50 border border-slate-200/80 py-8 px-4 text-center text-xs text-slate-500">
                  هیچ تراکنش معتبری برای این دانش‌آموز ثبت نشده است.
                </div>
              ) : (
                <>
                  {/* Mobile View: Vertical Card List (zero horizontal scroll) */}
                  <div className="invoice-mobile-only sm:hidden divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden bg-white">
                    {studentTxs.map((t, idx) => {
                      const info = getRowInfo(t);
                      return (
                        <div key={t.id} className={`p-3.5 space-y-1.5 min-w-0 ${idx % 2 === 1 ? 'bg-slate-50/70' : 'bg-white'}`}>
                          <div className="flex items-center justify-between gap-2 min-w-0">
                            <div className="flex items-center gap-1.5 text-[11px] text-slate-500 min-w-0 flex-wrap">
                              <span className="tabular-nums text-slate-400">{(idx + 1).toLocaleString('fa-IR')}</span>
                              <span aria-hidden="true">·</span>
                              <span className="tabular-nums font-medium text-slate-600">{jalaliFromGregorian(t.date)}</span>
                              <span aria-hidden="true">·</span>
                              <span className={`font-bold ${info.typeClass}`}>{info.typeLabel}</span>
                              {info.isPending && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="text-amber-700 font-medium">در انتظار تأیید</span>
                                </>
                              )}
                            </div>
                          </div>
                          <div className="text-xs font-semibold text-[#162a47] break-words leading-5">
                            {info.title}
                          </div>
                          {info.subDetail && (
                            <div className="text-[11px] text-slate-500 break-words leading-5">
                              {info.subDetail}
                            </div>
                          )}
                          {(t.tracking_code || t.payment_method) && !info.isDebt && (
                            <div className="text-[11px] text-slate-500 break-words">
                              {t.payment_method ? `روش: ${t.payment_method}` : ''}
                              {t.payment_method && t.tracking_code ? ' · ' : ''}
                              {t.tracking_code ? `پیگیری: ${t.tracking_code}` : ''}
                            </div>
                          )}
                          <div className="pt-1 flex items-center justify-between text-xs border-t border-slate-100">
                            <span className="text-slate-500">{info.isDebt ? 'مبلغ بدهکار' : 'مبلغ بستانکار'}</span>
                            <span className={`font-bold tabular-nums ${info.isDebt ? 'text-[#162a47]' : 'text-teal-700'}`}>
                              {formatRial(info.isDebt ? info.debitVal : info.creditVal)} ریال
                            </span>
                          </div>
                        </div>
                      );
                    })}
                    <div className="bg-slate-100/90 px-3.5 py-3 space-y-1.5 text-xs font-bold border-t border-slate-300">
                      <div className="flex items-center justify-between">
                        <span className="text-slate-600">جمع بدهکار</span>
                        <span className="text-[#162a47] tabular-nums">{formatRial(totalDebit)} ریال</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-slate-600">جمع بستانکار</span>
                        <span className="text-teal-700 tabular-nums">{formatRial(totalCredit)} ریال</span>
                      </div>
                    </div>
                  </div>

                  {/* Desktop & Print/PDF Table */}
                  <div className="invoice-desktop-only hidden sm:block border border-slate-200 rounded-xl overflow-hidden">
                    <table className="w-full table-fixed text-right text-xs">
                      <thead className="bg-[#162a47] text-white">
                        <tr>
                          <th className="py-2.5 px-2 text-center w-10">ردیف</th>
                          <th className="py-2.5 px-2 w-24">تاریخ</th>
                          <th className="py-2.5 px-3">شرح تراکنش</th>
                          <th className="py-2.5 px-2 text-center w-16">نوع</th>
                          <th className="py-2.5 px-2.5 text-left w-28">بدهکار (ریال)</th>
                          <th className="py-2.5 px-2.5 text-left w-28">بستانکار (ریال)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {studentTxs.map((t, idx) => {
                          const info = getRowInfo(t);
                          return (
                            <tr key={t.id} className={idx % 2 === 0 ? 'bg-white' : 'bg-slate-50/70'}>
                              <td className="py-2.5 px-2 text-center text-slate-500 tabular-nums">{idx + 1}</td>
                              <td className="py-2.5 px-2 tabular-nums font-medium text-slate-700 whitespace-nowrap">
                                {jalaliFromGregorian(t.date)}
                              </td>
                              <td className="py-2.5 px-3 break-words min-w-0">
                                <div className="font-semibold text-[#162a47] leading-5">
                                  {info.title}
                                  {info.isPending && (
                                    <span className="mr-1.5 text-[10px] font-medium text-amber-700">
                                      (در انتظار تأیید)
                                    </span>
                                  )}
                                </div>
                                {info.subDetail && (
                                  <div className="mt-0.5 text-[11px] text-slate-500 leading-5">
                                    جزئیات: {info.subDetail}
                                  </div>
                                )}
                                {(t.tracking_code || t.payment_method) && !info.isDebt && (
                                  <div className="text-[11px] text-slate-500 mt-0.5">
                                    {t.payment_method ? `روش: ${t.payment_method}` : ''}
                                    {t.payment_method && t.tracking_code ? ' · ' : ''}
                                    {t.tracking_code ? `پیگیری: ${t.tracking_code}` : ''}
                                  </div>
                                )}
                              </td>
                              <td className={`py-2.5 px-2 text-center font-bold text-[11px] whitespace-nowrap ${info.typeClass}`}>
                                {info.typeLabel}
                              </td>
                              <td className="py-2.5 px-2.5 text-left tabular-nums font-bold text-[#162a47] whitespace-nowrap">
                                {info.isDebt ? formatRial(info.debitVal) : '—'}
                              </td>
                              <td className="py-2.5 px-2.5 text-left tabular-nums font-bold text-teal-700 whitespace-nowrap">
                                {!info.isDebt ? formatRial(info.creditVal) : '—'}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                      <tfoot className="bg-slate-100 font-bold border-t-2 border-[#162a47]">
                        <tr>
                          <td colSpan={4} className="py-2.5 px-3 text-right text-[#162a47]">جمع کل گردش تأییدشده:</td>
                          <td className="py-2.5 px-2.5 text-left tabular-nums text-[#162a47] whitespace-nowrap">{formatRial(totalDebit)}</td>
                          <td className="py-2.5 px-2.5 text-left tabular-nums text-teal-700 whitespace-nowrap">{formatRial(totalCredit)}</td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </>
              )}
            </section>

            {/* Closing Balance Band */}
            <section
              className={`rounded-2xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 min-w-0 ${
                effectiveBalance > 0
                  ? 'bg-rose-50/70 border-rose-200'
                  : 'bg-teal-50/70 border-teal-200'
              }`}
            >
              <div className="min-w-0">
                <div className="text-sm font-bold text-[#162a47]">مانده نهایی حساب شهریه</div>
                <div className="text-[11px] text-slate-600 mt-0.5">
                  بر اساس اسناد معتبر و تأییدشده تا تاریخ صدور این فاکتور
                </div>
              </div>
              <div
                className={`text-lg sm:text-xl font-bold tabular-nums break-words ${
                  effectiveBalance > 0 ? 'text-rose-700' : 'text-teal-700'
                }`}
              >
                {effectiveBalance > 0
                  ? `${formatRial(effectiveBalance)} ریال بدهکار`
                  : effectiveBalance < 0
                  ? `${formatRial(Math.abs(effectiveBalance))} ریال بستانکار`
                  : '۰ ریال — تسویه‌شده'}
              </div>
            </section>

            {/* Appreciation & Narration */}
            <section className="grid grid-cols-1 gap-3 min-w-0">
              <div className="rounded-xl bg-slate-50 border border-slate-200/80 px-4 py-3 text-center text-xs leading-6 text-slate-700">
                <div className="font-bold text-[#162a47] mb-0.5">با سپاس از اعتماد و همراهی شما</div>
                از همراهی شما خانواده گرامی در تأمین هزینه‌های آموزشی و تربیتی فرزندانمان صمیمانه سپاسگزاریم. برای دانش‌آموز عزیزتان، توفیق و پیشرفت روزافزون آرزومندیم.
              </div>

              <div className="rounded-xl border border-[#e3d2a4] bg-[#fbf8ee] px-4 py-3 text-center min-w-0">
                <div className="text-[11px] font-semibold text-[#7a5b1e]">{narration.narrator}</div>
                <div className="mt-1 text-sm font-bold leading-7 text-[#4f3a12] break-words">{narration.text}</div>
                <div className="mt-1 text-[11px] leading-5 text-[#6b4f18]">{narration.meaning}</div>
                <div className="mt-1 text-[10px] text-[#8a6b2e]">منبع: {narration.source}</div>
              </div>
            </section>

            {/* Footer Seal & Signature */}
            <footer className="invoice-footer-layout pt-4 border-t border-slate-200 flex flex-col sm:flex-row sm:items-end justify-between gap-5 text-[11px] text-slate-500 min-w-0">
              <div className="space-y-1 min-w-0">
                <div>این صورتحساب به‌صورت سیستمی توسط سامانه مالی مدرسة القرآن صادر شده است.</div>
                <div className="tabular-nums text-slate-400 break-all" dir="ltr">
                  کد پیگیری سند: {securityCode}
                </div>
              </div>
              <div className="text-center sm:min-w-[200px] shrink-0">
                <div className="font-bold text-[#162a47] text-xs sm:text-sm mb-2">مهر و امضای امور مالی مدرسه</div>
                {managerSignature ? (
                  <div className="h-16 flex items-center justify-center">
                    <img
                      src={managerSignature}
                      alt="امضای رسمی"
                      className="max-h-16 max-w-[180px] object-contain"
                    />
                  </div>
                ) : (
                  <div className="h-12 flex items-end justify-center text-slate-300 tracking-widest">
                    ................................
                  </div>
                )}
              </div>
            </footer>
          </article>
        </div>
      </div>
    </div>
  );
};

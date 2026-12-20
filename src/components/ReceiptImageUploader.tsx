import React, { useRef, useState } from 'react';
import { useBackClose } from '../hooks/useBackClose';
import { Camera, Image as ImageIcon, Trash2, Eye, Sparkles, AlertCircle, CheckCircle2, Loader2, X, ScanLine } from 'lucide-react';
import { compressReceiptImage, CompressionResult } from '../utils/imageCompressor';
import { imageToWorkingCanvas, loadImageFromFile } from '../utils/documentScanner';
import { DocumentScannerModal, type DocumentScanConfirmPayload } from './DocumentScannerModal';
import { AttachmentImg } from './AttachmentImg';
import {
  isOnlineReceiptAiAvailable,
  prewarmOfflineReceiptOcr,
  resetOfflineReceiptOcr,
  scanReceiptImageOnline,
  scanReceiptImageWithMeta,
  type OfflineOcrProgress,
} from '../services/receiptScanAi';
import { toPersianDigits } from '../utils/jalali';
import type { ReceiptScan } from '../utils/receiptScan';

interface ReceiptImageUploaderProps {
  label?: string;
  value?: string;
  onChange: (dataUrl: string) => void;
  required?: boolean;
  error?: string;
  helperText?: string;
  emptyTitle?: string;
  /** When given, the photo is read offline after upload; the parent puts the result into its form and returns what it did. */
  onScanResult?: (scan: ReceiptScan) => { filled: string[]; warnings: string[] } | void;
  /** Opens CamScanner-style auto-straighten, shadow-removal, and ultra-compression editor after selecting a photo (default: true). */
  documentMode?: boolean;
}

export const ReceiptImageUploader: React.FC<ReceiptImageUploaderProps> = ({
  label = 'تصویر فاکتور / رسید پرداخت',
  value,
  onChange,
  required = true,
  error,
  helperText = 'حالت اسکنر خودکار: صاف‌سازی، حذف سایه، کاهش حداکثری حجم و خواندن آفلاین اطلاعات.',
  emptyTitle = 'عکس فاکتور یا رسید را الصاق کنید',
  onScanResult,
  documentMode = true,
}) => {
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);

  const [isCompressing, setIsCompressing] = useState(false);
  const [stats, setStats] = useState<CompressionResult | null>(null);
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  useBackClose(isPreviewOpen, () => setIsPreviewOpen(false));
  const [localError, setLocalError] = useState<string | null>(null);
  const [scanState, setScanState] = useState<{
    status: 'idle' | 'scanning' | 'done' | 'error';
    filled: string[];
    warnings: string[];
    message?: string;
    source?: 'local' | 'gemini';
    lowConfidence?: boolean;
    rawText?: string;
    notice?: string;
    progress?: OfflineOcrProgress;
  }>({ status: 'idle', filled: [], warnings: [] });
  const scanSeq = useRef(0);
  const lastOcrSourceRef = useRef<{ source: HTMLCanvasElement | string; alreadyEnhanced: boolean } | null>(null);
  const onScanRef = useRef(onScanResult);
  onScanRef.current = onScanResult;

  const canRetryOnline = isOnlineReceiptAiAvailable();

  const triggerPrewarm = () => {
    if (onScanRef.current) prewarmOfflineReceiptOcr();
  };

  const runScan = (
    source: HTMLCanvasElement | string,
    mode: 'offline' | 'online' = 'offline',
    alreadyEnhanced = false
  ) => {
    if (!onScanRef.current) return;
    if (mode === 'offline') {
      lastOcrSourceRef.current = { source, alreadyEnhanced };
    }
    const seq = ++scanSeq.current;
    setScanState({
      status: 'scanning',
      filled: [],
      warnings: [],
      source: mode === 'online' ? 'gemini' : 'local',
      progress: mode === 'offline' ? { stage: 'loading', label: 'در حال آماده‌سازی...', progress: 5 } : undefined,
    });
    const job =
      mode === 'online'
        ? scanReceiptImageOnline(typeof source === 'string' ? source : value || '')
        : scanReceiptImageWithMeta(source, {
            alreadyEnhanced,
            onProgress: (p) => {
              if (seq !== scanSeq.current) return;
              setScanState((prev) => (prev.status === 'scanning' ? { ...prev, progress: p } : prev));
            },
          });
    job
      .then(({ scan, source: resolvedSource, rawText, notice }) => {
        if (seq !== scanSeq.current) return;
        const r = onScanRef.current?.(scan);
        setScanState({
          status: 'done',
          filled: r?.filled || [],
          warnings: r?.warnings || [],
          source: resolvedSource,
          rawText,
          notice,
          lowConfidence: resolvedSource === 'local' && scan.confidence !== 'high',
        });
      })
      .catch((err: unknown) => {
        if (seq !== scanSeq.current) return;
        setScanState({
          status: 'error',
          filled: [],
          warnings: [],
          message: err instanceof Error ? err.message : 'خواندن خودکار رسید ناموفق بود.',
        });
      });
  };

  const handleCancelScan = () => {
    scanSeq.current++;
    resetOfflineReceiptOcr();
    setScanState({
      status: 'error',
      filled: [],
      warnings: [],
      message: 'خواندن رسید متوقف شد.',
    });
  };

  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [scannerCanvas, setScannerCanvas] = useState<HTMLCanvasElement | null>(null);
  const [scannerOriginalBytes, setScannerOriginalBytes] = useState(0);
  const lastRawCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const lastRawBytesRef = useRef(0);

  const handleFileProcess = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    const file = files[0];
    setLocalError(null);

    if (documentMode) {
      setIsCompressing(true);
      try {
        const img = await loadImageFromFile(file);
        const working = imageToWorkingCanvas(img, 1440);
        lastRawCanvasRef.current = working;
        lastRawBytesRef.current = file.size;
        setScannerCanvas(working);
        setScannerOriginalBytes(file.size);
        setIsScannerOpen(true);
      } catch (err: any) {
        setLocalError(err?.message || 'خطا در بارگذاری تصویر');
      } finally {
        setIsCompressing(false);
        if (cameraInputRef.current) cameraInputRef.current.value = '';
        if (galleryInputRef.current) galleryInputRef.current.value = '';
      }
      return;
    }

    setIsCompressing(true);
    try {
      const res = await compressReceiptImage(file, 1280, 0.8);
      setStats(res);
      onChange(res.dataUrl);
      runScan(res.dataUrl);
    } catch (err: any) {
      setLocalError(err?.message || 'خطا در بارگذاری تصویر');
    } finally {
      setIsCompressing(false);
      // reset inputs so same file can be selected again if needed
      if (cameraInputRef.current) cameraInputRef.current.value = '';
      if (galleryInputRef.current) galleryInputRef.current.value = '';
    }
  };

  const handleScannerConfirm = (payload: DocumentScanConfirmPayload) => {
    setIsScannerOpen(false);
    setStats(payload.compressed);
    onChange(payload.compressed.dataUrl);
    // Only skip grayscale/contrast OCR preprocessing when the canvas is already crisp black-and-white ('bw').
    const alreadyEnhanced = payload.filter === 'bw';
    runScan(payload.ocrCanvas || payload.compressed.dataUrl, 'offline', alreadyEnhanced);
  };

  const handleReopenScanner = () => {
    if (!lastRawCanvasRef.current) return;
    triggerPrewarm();
    setScannerCanvas(lastRawCanvasRef.current);
    setScannerOriginalBytes(lastRawBytesRef.current);
    setIsScannerOpen(true);
  };

  const handleRemove = () => {
    scanSeq.current++;
    setScanState({ status: 'idle', filled: [], warnings: [] });
    lastRawCanvasRef.current = null;
    lastRawBytesRef.current = 0;
    lastOcrSourceRef.current = null;
    onChange('');
    setStats(null);
    setLocalError(null);
  };

  return (
    <div className="space-y-2">
      {/* Hidden file inputs */}
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleFileProcess}
        className="hidden"
      />
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/*"
        onChange={handleFileProcess}
        className="hidden"
      />

      {/* Label and mandatory badge */}
      <div className="flex items-center justify-between">
        <label className="block text-xs font-bold text-[#341648]">
          {label} {required && <span className="text-rose-500 font-bold">* (الزامی)</span>}
        </label>
        {value && (
          <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md flex items-center gap-1">
            <CheckCircle2 className="w-3 h-3 text-emerald-600" />
            عکس الصاق شد
          </span>
        )}
      </div>

      {/* Upload card */}
      <div
        className={`p-3.5 rounded-2xl border transition-all ${
          !value && required
            ? 'bg-rose-50/40 border-rose-300'
            : value
            ? 'bg-emerald-50/30 border-emerald-200'
            : 'bg-[#fcfaff] border-[#e5dde8]'
        }`}
      >
        {isCompressing ? (
          <div className="py-6 flex flex-col items-center justify-center gap-2 text-purple-800">
            <Loader2 className="w-7 h-7 animate-spin text-purple-700" />
            <span className="text-xs font-bold">در حال پردازش و بهینه‌سازی حجم عکس...</span>
            <span className="text-[10px] text-gray-500">کاهش هوشمند حجم تصویر بدون افت کیفیت خوانایی</span>
          </div>
        ) : value ? (
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
            <div className="flex items-center gap-3 w-full sm:w-auto">
              {/* Thumbnail with preview click */}
              <div
                onClick={() => setIsPreviewOpen(true)}
                className="w-16 h-16 rounded-xl overflow-hidden border-2 border-emerald-500 shadow-xs cursor-pointer relative group shrink-0 bg-black/5"
                title="مشاهده بزرگنمایی تصویر"
              >
                <AttachmentImg
                  src={value}
                  alt={label}
                  className="w-full h-full object-cover group-hover:scale-110 transition-transform"
                />
                <div className="absolute inset-0 bg-black/30 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                  <Eye className="w-4 h-4 text-white" />
                </div>
              </div>

              <div className="space-y-1">
                <div className="text-xs font-bold text-gray-800 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                  <span>تصویر با کیفیت فشرده شد</span>
                </div>
                {stats ? (
                  <div className="text-[11px] text-gray-600">
                    حجم اولیه: <span className="font-mono font-bold text-gray-700">{stats.originalSizeKB} KB</span> ➔{' '}
                    حجم بهینه: <span className="font-mono font-bold text-emerald-700">{stats.compressedSizeKB} KB</span>
                    {stats.savingsPercent > 0 && (
                      <span className="mr-1 text-emerald-600 font-bold">({stats.savingsPercent}% صرفه‌جویی)</span>
                    )}
                  </div>
                ) : (
                  <div className="text-[11px] text-gray-500">کیفیت عالی و خوانا جهت بایگانی و پرینت</div>
                )}
              </div>
            </div>

            {/* Action buttons */}
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto justify-end">
              {documentMode && lastRawCanvasRef.current && (
                <button
                  type="button"
                  onClick={handleReopenScanner}
                  className="px-3 py-1.5 rounded-xl border border-purple-200 bg-purple-50 hover:bg-purple-100 text-xs font-bold text-purple-900 flex items-center gap-1 shadow-2xs"
                >
                  <ScanLine className="w-3.5 h-3.5 text-purple-700" />
                  <span>اصلاح سند</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setIsPreviewOpen(true)}
                className="px-3 py-1.5 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 text-xs font-bold text-gray-700 flex items-center gap-1 shadow-2xs"
              >
                <Eye className="w-3.5 h-3.5 text-purple-700" />
                <span>مشاهده</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  triggerPrewarm();
                  galleryInputRef.current?.click();
                }}
                className="px-3 py-1.5 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 text-xs font-bold text-gray-700 flex items-center gap-1 shadow-2xs"
              >
                <span>تغییر</span>
              </button>
              <button
                type="button"
                onClick={handleRemove}
                className="p-1.5 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold transition-all"
                title="حذف تصویر"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
              <div className="text-center sm:text-right">
                <p className="text-xs font-bold text-[#341648]">{emptyTitle}</p>
                <p className="text-[11px] text-gray-500 mt-0.5">{helperText}</p>
              </div>

              {/* Two buttons: Camera & Gallery */}
              <div className="flex items-center gap-2 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => {
                    triggerPrewarm();
                    cameraInputRef.current?.click();
                  }}
                  className="flex-1 sm:flex-none px-3.5 py-2.5 rounded-xl bg-purple-700 hover:bg-purple-800 active:scale-95 text-white text-xs font-bold flex items-center justify-center gap-2 shadow-xs transition-all"
                >
                  <Camera className="w-4 h-4" />
                  <span>عکس با دوربین</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    triggerPrewarm();
                    galleryInputRef.current?.click();
                  }}
                  className="flex-1 sm:flex-none px-3.5 py-2.5 rounded-xl bg-white hover:bg-gray-50 active:scale-95 text-gray-800 border border-gray-300 text-xs font-bold flex items-center justify-center gap-2 shadow-2xs transition-all"
                >
                  <ImageIcon className="w-4 h-4 text-purple-700" />
                  <span>انتخاب از گالری</span>
                </button>
              </div>
            </div>

            {required && (
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-rose-700 bg-rose-50 px-2.5 py-1.5 rounded-xl border border-rose-200">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>توجه: بدون ارسال عکس رسید/فاکتور، ثبت این تراکنش امکان‌پذیر نیست.</span>
              </div>
            )}
          </div>
        )}
      </div>

      {scanState.status === 'scanning' && (
        <div className="text-[11px] font-bold text-purple-900 bg-purple-50 border border-purple-200 rounded-xl px-3 py-2 space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0 text-purple-700" />
              <span className="truncate">
                {scanState.source === 'gemini'
                  ? 'در حال خواندن آنلاین رسید...'
                  : `${scanState.progress?.label || 'در حال خواندن آفلاین رسید...'}${
                      typeof scanState.progress?.progress === 'number'
                        ? ` (${toPersianDigits(scanState.progress.progress)}٪)`
                        : ''
                    }`}
              </span>
            </div>
            <button
              type="button"
              onClick={handleCancelScan}
              className="px-2 py-0.5 rounded-lg bg-white border border-purple-200 text-purple-800 hover:bg-purple-100 text-[10px] font-bold shrink-0"
            >
              توقف
            </button>
          </div>
          {scanState.source !== 'gemini' && (
            <div className="h-1.5 w-full rounded-full bg-purple-200/70 overflow-hidden">
              <div
                className="h-full rounded-full bg-purple-700 transition-all duration-200"
                style={{ width: `${Math.max(6, scanState.progress?.progress ?? 6)}%` }}
              />
            </div>
          )}
        </div>
      )}
      {scanState.status === 'done' && scanState.filled.length > 0 && (
        <div className="text-[11px] font-bold text-emerald-800 flex flex-wrap items-center justify-between gap-2 bg-emerald-50 border border-emerald-200 rounded-xl px-2.5 py-1.5">
          <div className="flex items-start gap-1.5">
            <Sparkles className="w-3.5 h-3.5 mt-0.5 shrink-0" />
            <span>
              از روی رسید {scanState.source === 'local' ? '(آفلاین)' : '(هوش مصنوعی)'} پر شد: {scanState.filled.join(' · ')}. لطفاً یک بار بررسی کنید.
              {scanState.notice ? <span className="block mt-1 font-normal text-[10px] text-amber-800">{scanState.notice}</span> : null}
            </span>
          </div>
          {canRetryOnline && scanState.lowConfidence && value && (
            <button
              type="button"
              onClick={() => runScan(value, 'online')}
              className="px-2 py-1 rounded-lg bg-white border border-emerald-300 text-emerald-900 hover:bg-emerald-100 text-[10px] font-bold whitespace-nowrap"
            >
              بررسی مجدد آنلاین
            </button>
          )}
        </div>
      )}
      {scanState.status === 'done' && scanState.filled.length === 0 && scanState.warnings.length === 0 && (
        <div className="text-[11px] font-bold text-gray-700 bg-gray-50 border border-gray-200 rounded-xl px-2.5 py-2 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>
              {scanState.source === 'local' && !scanState.lowConfidence
                ? 'رسید بررسی شد؛ مورد تازه‌ای برای پر کردن پیدا نشد.'
                : 'رسید خوانده نشد (کیفیت تصویر یا نوع چاپ رسید قابل خواندن نیست). اطلاعات را دستی وارد کنید.'}
              {scanState.notice ? <span className="block mt-1 font-normal text-[10px] text-amber-800">{scanState.notice}</span> : null}
            </span>
            <div className="flex items-center gap-1.5">
              {lastOcrSourceRef.current && (
                <button
                  type="button"
                  onClick={() => {
                    const last = lastOcrSourceRef.current;
                    if (last) runScan(last.source, 'offline', last.alreadyEnhanced);
                  }}
                  className="px-2 py-1 rounded-lg bg-white border border-gray-300 text-gray-800 hover:bg-gray-100 text-[10px] font-bold whitespace-nowrap"
                >
                  خواندن مجدد
                </button>
              )}
              {canRetryOnline && scanState.source === 'local' && value && (
                <button
                  type="button"
                  onClick={() => runScan(value, 'online')}
                  className="px-2 py-1 rounded-lg bg-white border border-gray-300 text-purple-800 hover:bg-purple-50 text-[10px] font-bold whitespace-nowrap"
                >
                  تلاش آنلاین
                </button>
              )}
            </div>
          </div>
          {scanState.rawText && (
            <details className="text-[10px] font-normal text-gray-500">
              <summary className="cursor-pointer font-bold text-gray-600">مشاهده متن خوانده‌شده</summary>
              <pre
                dir="auto"
                className="mt-1 max-h-24 overflow-y-auto whitespace-pre-wrap break-words rounded-lg bg-white border border-gray-200 p-2 font-mono text-[10px] text-gray-700"
              >
                {scanState.rawText}
              </pre>
            </details>
          )}
        </div>
      )}
      {scanState.status === 'done' && scanState.warnings.map((w) => (
        <p key={w} className="text-[11px] font-bold text-amber-900 flex items-start gap-1.5 bg-amber-50 border border-amber-200 rounded-xl px-2.5 py-1.5">
          <AlertCircle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
          <span>{w}</span>
        </p>
      ))}
      {scanState.status === 'done' && scanState.filled.length === 0 && scanState.warnings.length > 0 && scanState.rawText && (
        <details className="text-[10px] font-normal text-gray-500 bg-gray-50 border border-gray-200 rounded-xl px-2.5 py-1.5">
          <summary className="cursor-pointer font-bold text-gray-600">مشاهده متن خوانده‌شده از تصویر</summary>
          <pre
            dir="auto"
            className="mt-1 max-h-24 overflow-y-auto whitespace-pre-wrap break-words rounded-lg bg-white border border-gray-200 p-2 font-mono text-[10px] text-gray-700"
          >
            {scanState.rawText}
          </pre>
        </details>
      )}
      {scanState.status === 'error' && (
        <div className="text-[11px] font-bold text-gray-700 flex flex-wrap items-center justify-between gap-2 bg-gray-50 border border-gray-200 rounded-xl px-2.5 py-1.5">
          <span>
            خواندن خودکار انجام نشد: {scanState.message || 'خطا در خواندن رسید.'}
            {!String(scanState.message || '').includes('دستی وارد کنید') ? ' اطلاعات را دستی وارد کنید.' : ''}
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            {lastOcrSourceRef.current && (
              <button
                type="button"
                onClick={() => {
                  const last = lastOcrSourceRef.current;
                  if (last) {
                    resetOfflineReceiptOcr();
                    runScan(last.source, 'offline', last.alreadyEnhanced);
                  }
                }}
                className="px-2 py-1 rounded-lg bg-white border border-gray-300 text-purple-800 hover:bg-purple-50 text-[10px] font-bold whitespace-nowrap"
              >
                تلاش مجدد
              </button>
            )}
            {canRetryOnline && value && (
              <button
                type="button"
                onClick={() => runScan(value, 'online')}
                className="px-2 py-1 rounded-lg bg-white border border-purple-300 text-purple-900 hover:bg-purple-50 text-[10px] font-bold whitespace-nowrap"
              >
                تلاش آنلاین
              </button>
            )}
          </div>
        </div>
      )}

      {(error || localError) && (
        <p className="text-[11px] font-bold text-rose-600 flex items-center gap-1">
          <AlertCircle className="w-3.5 h-3.5" />
          <span>{error || localError}</span>
        </p>
      )}

      {/* Full-resolution Image Preview Modal */}
      {isPreviewOpen && value && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-2xl w-full max-h-[90vh] overflow-hidden flex flex-col shadow-2xl">
            <div className="p-4 border-b border-gray-100 flex items-center justify-between">
              <h4 className="text-sm font-bold text-[#341648]">پیش‌نمایش تصویر رسید / فاکتور</h4>
              <button
                type="button"
                onClick={() => setIsPreviewOpen(false)}
                className="p-1 rounded-xl hover:bg-gray-100 text-gray-500"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 overflow-y-auto max-h-[75vh] flex items-center justify-center bg-gray-900/5">
              <AttachmentImg
                src={value}
                alt={label}
                className="max-w-full max-h-[70vh] object-contain rounded-xl shadow-lg border border-gray-200"
              />
            </div>
            <div className="p-3 border-t border-gray-100 flex items-center justify-between bg-gray-50 text-xs">
              <span className="text-gray-500">کیفیت متن، تاریخ و مبالغ برای بایگانی بررسی شد</span>
              <button
                type="button"
                onClick={() => setIsPreviewOpen(false)}
                className="px-4 py-2 rounded-xl bg-purple-700 text-white font-bold"
              >
                تأیید و بازگشت
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CamScanner-style Document Editor */}
      <DocumentScannerModal
        isOpen={isScannerOpen}
        sourceCanvas={scannerCanvas}
        originalSizeBytes={scannerOriginalBytes}
        willReadOcr={Boolean(onScanResult)}
        onCancel={() => setIsScannerOpen(false)}
        onConfirm={handleScannerConfirm}
      />
    </div>
  );
};

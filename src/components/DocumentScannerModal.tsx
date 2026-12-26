import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  Crop,
  Loader2,
  Maximize2,
  RotateCw,
  ScanLine,
  Sparkles,
  X,
} from 'lucide-react';
import { useBackClose } from '../hooks/useBackClose';
import type { CompressionResult } from '../utils/imageCompressor';
import {
  applyDocumentFilter,
  clamp01,
  compressDocumentCanvas,
  detectDocumentCorners,
  fullFrameQuad,
  isBlurryPhoto,
  isNearlyFullFrame,
  rotateCanvas90CW,
  warpDocumentPerspective,
  type DocQuad,
  type DocumentFilter,
} from '../utils/documentScanner';
import { prewarmOfflineReceiptOcr } from '../services/offlineReceiptOcr';
import { toPersianDigits } from '../utils/jalali';

export interface DocumentScanConfirmPayload {
  compressed: CompressionResult;
  /** Flattened enhanced document canvas handed directly to offline OCR (zero base64 roundtrip). */
  ocrCanvas: HTMLCanvasElement | null;
  filter: DocumentFilter;
}

interface DocumentScannerModalProps {
  isOpen: boolean;
  sourceCanvas: HTMLCanvasElement | null;
  originalSizeBytes: number;
  willReadOcr: boolean;
  onCancel: () => void;
  onConfirm: (payload: DocumentScanConfirmPayload) => void;
}

const FILTERS: Array<{ id: DocumentFilter; label: string; hint: string }> = [
  { id: 'original', label: 'اصل', hint: 'دقیق‌ترین' },
  { id: 'magic', label: 'اسناد شفاف', hint: 'حذف سایه' },
  { id: 'gray', label: 'خاکستری', hint: 'بایگانی' },
  { id: 'bw', label: 'سیاه‌وسفید', hint: 'کمترین حجم' },
];

export const DocumentScannerModal: React.FC<DocumentScannerModalProps> = ({
  isOpen,
  sourceCanvas,
  originalSizeBytes,
  willReadOcr,
  onCancel,
  onConfirm,
}) => {
  useBackClose(isOpen, onCancel);

  const [mode, setMode] = useState<'preview' | 'crop'>('preview');
  const [filter, setFilter] = useState<DocumentFilter>('original');
  const [isProcessing, setIsProcessing] = useState(false);

  const [workingCanvas, setWorkingCanvas] = useState<HTMLCanvasElement | null>(null);
  const [workingPreviewUrl, setWorkingPreviewUrl] = useState<string>('');
  const [quad, setQuad] = useState<DocQuad>(fullFrameQuad());
  const [autoDetected, setAutoDetected] = useState(false);
  const [isBlurry, setIsBlurry] = useState(false);

  const [previewResult, setPreviewResult] = useState<CompressionResult | null>(null);
  const enhancedCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const warpedCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Interactive crop drag refs
  const cropImgRef = useRef<HTMLImageElement | null>(null);
  const draggingIdxRef = useRef<number | null>(null);
  const [draggingIdx, setDraggingIdx] = useState<number | null>(null);

  // Initialize when a new image opens
  useEffect(() => {
    if (!isOpen || !sourceCanvas) return;
    if (willReadOcr) prewarmOfflineReceiptOcr();
    setMode('preview');
    setFilter('original');
    setWorkingCanvas(sourceCanvas);
    setWorkingPreviewUrl(sourceCanvas.toDataURL('image/jpeg', 0.72));

    const detected = detectDocumentCorners(sourceCanvas);
    setQuad(detected.quad);
    setAutoDetected(detected.confidence >= 0.45 && !isNearlyFullFrame(detected.quad));
  }, [isOpen, sourceCanvas, willReadOcr]);

  const rebuildEnhanced = useCallback(
    (warped: HTMLCanvasElement, activeFilter: DocumentFilter) => {
      setIsProcessing(true);
      requestAnimationFrame(() => {
        try {
          const enhanced = applyDocumentFilter(warped, activeFilter);
          enhancedCanvasRef.current = enhanced;
          const compressed = compressDocumentCanvas(enhanced, activeFilter, originalSizeBytes);
          setPreviewResult(compressed);
        } finally {
          setIsProcessing(false);
        }
      });
    },
    [originalSizeBytes]
  );

  // Rebuild perspective warp + enhancement whenever workingCanvas or applied crop triggers
  const applyWarpAndEnhance = useCallback(
    (src: HTMLCanvasElement, targetQuad: DocQuad, activeFilter: DocumentFilter) => {
      setIsProcessing(true);
      requestAnimationFrame(() => {
        try {
          const warped = warpDocumentPerspective(src, targetQuad, 2000);
          warpedCanvasRef.current = warped;
          setIsBlurry(isBlurryPhoto(warped));
          const enhanced = applyDocumentFilter(warped, activeFilter);
          enhancedCanvasRef.current = enhanced;
          const compressed = compressDocumentCanvas(enhanced, activeFilter, originalSizeBytes);
          setPreviewResult(compressed);
        } finally {
          setIsProcessing(false);
        }
      });
    },
    [originalSizeBytes]
  );

  // Auto-warp once on open (or after rotation / source change)
  const initialRunKeyRef = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    if (!isOpen || !workingCanvas) return;
    if (initialRunKeyRef.current === workingCanvas) return;
    initialRunKeyRef.current = workingCanvas;
    applyWarpAndEnhance(workingCanvas, quad, filter);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, workingCanvas]);

  // Reset run ref when closed
  useEffect(() => {
    if (!isOpen) {
      initialRunKeyRef.current = null;
      warpedCanvasRef.current = null;
      enhancedCanvasRef.current = null;
      setPreviewResult(null);
      setIsBlurry(false);
    }
  }, [isOpen]);

  const handleFilterChange = (nextFilter: DocumentFilter) => {
    setFilter(nextFilter);
    if (warpedCanvasRef.current) {
      rebuildEnhanced(warpedCanvasRef.current, nextFilter);
    } else if (workingCanvas) {
      applyWarpAndEnhance(workingCanvas, quad, nextFilter);
    }
  };

  const handleRotate = () => {
    if (!workingCanvas) return;
    const rotated = rotateCanvas90CW(workingCanvas);
    // Rotate quad 90deg CW in normalized coordinates: (x, y) -> (1 - y, x)
    const rotatedQuad: DocQuad = [
      { x: clamp01(1 - quad[3].y), y: clamp01(quad[3].x) },
      { x: clamp01(1 - quad[0].y), y: clamp01(quad[0].x) },
      { x: clamp01(1 - quad[1].y), y: clamp01(quad[1].x) },
      { x: clamp01(1 - quad[2].y), y: clamp01(quad[2].x) },
    ];
    initialRunKeyRef.current = rotated;
    setWorkingCanvas(rotated);
    setWorkingPreviewUrl(rotated.toDataURL('image/jpeg', 0.72));
    setQuad(rotatedQuad);
    if (mode === 'preview') {
      applyWarpAndEnhance(rotated, rotatedQuad, filter);
    }
  };

  const handleAutoDetectCrop = () => {
    if (!workingCanvas) return;
    const detected = detectDocumentCorners(workingCanvas);
    setQuad(detected.quad);
    setAutoDetected(detected.confidence >= 0.45 && !isNearlyFullFrame(detected.quad));
  };

  const handleFullFrame = () => {
    setQuad(fullFrameQuad());
    setAutoDetected(false);
  };

  const handleApplyCrop = () => {
    if (!workingCanvas) return;
    setMode('preview');
    applyWarpAndEnhance(workingCanvas, quad, filter);
  };

  const handleConfirm = () => {
    if (!previewResult || isProcessing) return;
    onConfirm({
      compressed: previewResult,
      ocrCanvas: enhancedCanvasRef.current,
      filter,
    });
  };

  const updateCornerFromPointer = (clientX: number, clientY: number, idx: number) => {
    const img = cropImgRef.current;
    if (!img) return;
    const rect = img.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const nx = clamp01((clientX - rect.left) / rect.width);
    const ny = clamp01((clientY - rect.top) / rect.height);
    setQuad((prev) => {
      const next = [...prev] as DocQuad;
      next[idx] = { x: nx, y: ny };
      return next;
    });
  };

  if (!isOpen || !workingCanvas) return null;

  const polygonPoints = quad.map((p) => `${p.x * 100},${p.y * 100}`).join(' ');
  const maskPath = `M0,0 H100 V100 H0 Z M${quad[0].x * 100},${quad[0].y * 100} L${quad[1].x * 100},${quad[1].y * 100} L${quad[2].x * 100},${quad[2].y * 100} L${quad[3].x * 100},${quad[3].y * 100} Z`;

  return (
    <div
      className="fixed inset-0 z-[70] bg-[#141118] text-white flex flex-col select-none overflow-hidden"
      dir="rtl"
    >
      {/* Top Bar */}
      <header className="px-4 py-3 flex items-center justify-between gap-2 bg-[#1c1722] border-b border-white/10 shrink-0">
        <div className="min-w-0 flex items-center gap-2">
          <ScanLine className="w-5 h-5 text-purple-300 shrink-0" />
          <div className="min-w-0">
            <h3 className="text-sm font-black truncate">
              {mode === 'crop' ? 'تنظیم گوشه‌های سند' : 'اصلاح خودکار سند (حالت اسکنر)'}
            </h3>
            {mode === 'preview' && autoDetected && (
              <p className="text-[11px] text-emerald-300 truncate">
                لبهٔ رسید تشخیص داده و صاف شد
              </p>
            )}
            {mode === 'preview' && !autoDetected && (
              <p className="text-[11px] text-amber-200 truncate">کل عکس نگه داشته شد؛ برای برش «تنظیم گوشه‌ها» را بزنید</p>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={onCancel}
          className="min-h-[40px] min-w-[40px] rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center shrink-0"
          aria-label="انصراف"
        >
          <X className="w-5 h-5" />
        </button>
      </header>

      {/* Canvas Stage */}
      <div className="flex-1 min-h-0 flex items-center justify-center p-4 overflow-hidden relative">
        {mode === 'preview' ? (
          <div className="relative w-full h-full flex items-center justify-center">
            {previewResult ? (
              <img
                src={previewResult.dataUrl}
                alt="پیش‌نمایش سند اصلاح‌شده"
                className="max-w-full max-h-full object-contain rounded-lg shadow-2xl bg-white"
              />
            ) : (
              <div className="flex flex-col items-center gap-2 text-purple-200 text-xs">
                <Loader2 className="w-7 h-7 animate-spin" />
                <span>در حال آماده‌سازی تصویر...</span>
              </div>
            )}
            {isProcessing && previewResult && (
              <div className="absolute inset-0 bg-black/35 flex items-center justify-center rounded-lg">
                <div className="bg-[#1c1722]/90 border border-white/15 px-4 py-2.5 rounded-2xl flex items-center gap-2 text-xs font-bold">
                  <Loader2 className="w-4 h-4 animate-spin text-purple-300" />
                  <span>در حال اعمال اصلاح...</span>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="relative inline-flex items-center justify-center max-w-full max-h-full">
            <img
              ref={cropImgRef}
              src={workingPreviewUrl}
              alt="انتخاب گوشه‌های سند"
              className="block max-w-full max-h-[60vh] object-contain pointer-events-none select-none rounded-md"
              draggable={false}
            />
            {/* SVG Overlay Mask + Quad Outline */}
            <svg
              className="absolute inset-0 w-full h-full pointer-events-none"
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
            >
              <path d={maskPath} fill="rgba(0,0,0,0.55)" fillRule="evenodd" />
              <polygon
                points={polygonPoints}
                fill="none"
                stroke="#c084fc"
                strokeWidth="0.9"
              />
            </svg>

            {/* 4 Touch-friendly Draggable Handles */}
            {quad.map((pt, idx) => (
              <button
                key={idx}
                type="button"
                aria-label={`گوشه ${idx + 1}`}
                onPointerDown={(e) => {
                  e.preventDefault();
                  draggingIdxRef.current = idx;
                  setDraggingIdx(idx);
                  e.currentTarget.setPointerCapture(e.pointerId);
                }}
                onPointerMove={(e) => {
                  if (draggingIdxRef.current !== idx) return;
                  e.preventDefault();
                  updateCornerFromPointer(e.clientX, e.clientY, idx);
                }}
                onPointerUp={(e) => {
                  if (draggingIdxRef.current === idx) {
                    draggingIdxRef.current = null;
                    setDraggingIdx(null);
                    try {
                      e.currentTarget.releasePointerCapture(e.pointerId);
                    } catch {
                      /* ignore */
                    }
                  }
                }}
                onPointerCancel={() => {
                  draggingIdxRef.current = null;
                  setDraggingIdx(null);
                }}
                className="absolute -translate-x-1/2 -translate-y-1/2 w-11 h-11 flex items-center justify-center touch-none cursor-grab active:cursor-grabbing"
                style={{ left: `${pt.x * 100}%`, top: `${pt.y * 100}%` }}
              >
                <span
                  className={`w-6 h-6 rounded-full border-[3px] border-white shadow-lg transition-transform ${
                    draggingIdx === idx ? 'bg-purple-400 scale-125' : 'bg-[#7e22ce]'
                  }`}
                />
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Bottom Control Dock */}
      <div className="bg-white text-[#341648] rounded-t-3xl px-4 pt-3.5 pb-4 space-y-3 shrink-0 shadow-2xl">
        {mode === 'preview' ? (
          <>
            {/* Filter Row */}
            <div className="grid grid-cols-4 gap-1.5">
              {FILTERS.map((f) => {
                const active = filter === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => handleFilterChange(f.id)}
                    className={`py-2 px-1 rounded-xl border text-center transition-all ${
                      active
                        ? 'bg-[#62205f] text-white border-[#62205f] shadow-xs'
                        : 'bg-[#f8f5f9] text-[#341648] border-[#e5dde8] hover:border-purple-300'
                    }`}
                  >
                    <div className="text-[11px] font-black leading-tight whitespace-nowrap">
                      {f.label}
                    </div>
                    <div
                      className={`text-[9px] mt-0.5 leading-tight ${
                        active ? 'text-purple-100' : 'text-gray-500'
                      }`}
                    >
                      {f.hint}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Tools + Live Size */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setMode('crop')}
                  className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#f5f2f7] hover:bg-purple-100 text-[#341648] font-bold flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Crop className="w-3.5 h-3.5 text-purple-700" />
                  <span>تنظیم گوشه‌ها</span>
                </button>
                <button
                  type="button"
                  onClick={handleRotate}
                  className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#f5f2f7] hover:bg-purple-100 text-[#341648] font-bold flex items-center gap-1.5 whitespace-nowrap"
                >
                  <RotateCw className="w-3.5 h-3.5 text-purple-700" />
                  <span>چرخش</span>
                </button>
              </div>

              {previewResult && (
                <div className="text-[11px] font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-1.5 rounded-xl tabular-nums whitespace-nowrap">
                  {toPersianDigits(previewResult.compressedSizeKB)} KB
                  {previewResult.savingsPercent > 0 && (
                    <span className="mr-1 text-emerald-700">
                      ({toPersianDigits(previewResult.savingsPercent)}٪ کاهش)
                    </span>
                  )}
                </div>
              )}
            </div>

            {isBlurry && (
              <div role="alert" className="rounded-2xl border border-amber-300 bg-amber-50 p-3 space-y-2">
                <p className="text-xs font-black text-amber-900 leading-6">
                  عکس تار است (احتمالاً دست لرزیده). گوشی را ثابت نگه دارید و دوباره عکس بگیرید.
                </p>
                <button type="button" onClick={onCancel} className="w-full min-h-[44px] rounded-xl bg-amber-600 text-white text-xs font-black">
                  عکس دوباره
                </button>
              </div>
            )}

            {/* Confirm CTA */}
            <button
              type="button"
              onClick={handleConfirm}
              disabled={!previewResult || isProcessing}
              className="w-full min-h-[48px] px-4 py-2.5 rounded-2xl bg-[#62205f] hover:bg-[#521a50] active:scale-[0.99] text-white text-xs sm:text-sm font-black flex items-center justify-center gap-2 shadow-md disabled:opacity-50"
            >
              {willReadOcr ? (
                <>
                  <Sparkles className="w-4 h-4" />
                  <span>تأیید، ذخیره و خواندن اطلاعات</span>
                </>
              ) : (
                <>
                  <Check className="w-4 h-4" />
                  <span>{isBlurry ? 'عکس خواناست، الصاق شود' : 'تأیید و الصاق سند'}</span>
                </>
              )}
            </button>
          </>
        ) : (
          <>
            <p className="text-[11px] text-gray-600 text-center font-semibold">
              چهار گوشهٔ بنفش را روی لبه‌های رسید یا فاکتور بکشید تا کاملاً صاف شود.
            </p>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={handleAutoDetectCrop}
                className="min-h-[44px] px-2 rounded-xl bg-[#f5f2f7] hover:bg-purple-100 text-[#341648] text-xs font-bold flex items-center justify-center gap-1 whitespace-nowrap"
              >
                <ScanLine className="w-3.5 h-3.5 text-purple-700" />
                <span>خودکار</span>
              </button>
              <button
                type="button"
                onClick={handleFullFrame}
                className="min-h-[44px] px-2 rounded-xl bg-[#f5f2f7] hover:bg-purple-100 text-[#341648] text-xs font-bold flex items-center justify-center gap-1 whitespace-nowrap"
              >
                <Maximize2 className="w-3.5 h-3.5 text-purple-700" />
                <span>کل عکس</span>
              </button>
              <button
                type="button"
                onClick={handleRotate}
                className="min-h-[44px] px-2 rounded-xl bg-[#f5f2f7] hover:bg-purple-100 text-[#341648] text-xs font-bold flex items-center justify-center gap-1 whitespace-nowrap"
              >
                <RotateCw className="w-3.5 h-3.5 text-purple-700" />
                <span>چرخش</span>
              </button>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setMode('preview')}
                className="flex-1 min-h-[46px] rounded-2xl border border-gray-200 bg-white text-xs font-bold text-gray-700"
              >
                انصراف
              </button>
              <button
                type="button"
                onClick={handleApplyCrop}
                className="flex-[2] min-h-[46px] rounded-2xl bg-[#62205f] text-white text-xs font-black flex items-center justify-center gap-1.5 shadow-md"
              >
                <Check className="w-4 h-4" />
                <span>اعمال برش و صاف‌سازی</span>
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

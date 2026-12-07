import React, { useEffect, useRef, useState } from 'react';
import { X, ZoomIn, ZoomOut, RotateCcw } from 'lucide-react';
import { AttachmentImg } from './AttachmentImg';

type AttachmentViewerProps = {
  attachment: { url: string; title: string } | null;
  onClose: () => void;
};

type Point = { x: number; y: number };

const distanceBetween = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

export const AttachmentViewer: React.FC<AttachmentViewerProps> = ({ attachment, onClose }) => {
  const pointers = useRef(new Map<number, Point>());
  const pinchStart = useRef<{ distance: number; scale: number } | null>(null);
  const panStart = useRef<{ x: number; y: number; offsetX: number; offsetY: number } | null>(null);
  const [transform, setTransform] = useState({ scale: 1, x: 0, y: 0 });

  const reset = () => {
    pointers.current.clear();
    pinchStart.current = null;
    panStart.current = null;
    setTransform({ scale: 1, x: 0, y: 0 });
  };

  useEffect(() => {
    reset();
  }, [attachment?.url]);

  if (!attachment) return null;

  const zoomBy = (amount: number) => {
    setTransform((current) => {
      const scale = Math.min(5, Math.max(1, current.scale + amount));
      return scale === 1 ? { scale: 1, x: 0, y: 0 } : { ...current, scale };
    });
  };

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const points = Array.from(pointers.current.values());
    if (points.length === 2) {
      pinchStart.current = { distance: distanceBetween(points[0], points[1]), scale: transform.scale };
      panStart.current = null;
    } else if (transform.scale > 1) {
      panStart.current = { x: event.clientX, y: event.clientY, offsetX: transform.x, offsetY: transform.y };
    }
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!pointers.current.has(event.pointerId)) return;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const points = Array.from(pointers.current.values());
    if (points.length >= 2 && pinchStart.current) {
      const scale = Math.min(5, Math.max(1, pinchStart.current.scale * distanceBetween(points[0], points[1]) / Math.max(1, pinchStart.current.distance)));
      setTransform((current) => ({ scale, x: scale === 1 ? 0 : current.x, y: scale === 1 ? 0 : current.y }));
    } else if (points.length === 1 && panStart.current && transform.scale > 1) {
      setTransform((current) => ({
        ...current,
        x: panStart.current!.offsetX + event.clientX - panStart.current!.x,
        y: panStart.current!.offsetY + event.clientY - panStart.current!.y,
      }));
    }
  };

  const handlePointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    pointers.current.delete(event.pointerId);
    const remaining = Array.from(pointers.current.values());
    pinchStart.current = null;
    panStart.current = remaining.length === 1 && transform.scale > 1
      ? { x: remaining[0].x, y: remaining[0].y, offsetX: transform.x, offsetY: transform.y }
      : null;
  };

  return (
    <div
      className="fixed inset-0 z-[100] bg-black/90 backdrop-blur-sm flex items-center justify-center p-2 sm:p-5"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl w-full max-w-5xl h-[92vh] flex flex-col overflow-hidden shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="shrink-0 p-3 sm:p-4 border-b border-gray-100 flex items-center justify-between gap-3">
          <h3 className="font-bold text-sm text-[#341648] truncate">{attachment.title}</h3>
          <div className="flex items-center gap-1">
            <button type="button" onClick={() => zoomBy(-0.5)} disabled={transform.scale <= 1} className="p-2 rounded-xl hover:bg-gray-100 disabled:opacity-30" aria-label="کوچک‌نمایی">
              <ZoomOut className="w-5 h-5" />
            </button>
            <span className="min-w-12 text-center text-xs font-mono text-gray-500">{Math.round(transform.scale * 100)}٪</span>
            <button type="button" onClick={() => zoomBy(0.5)} disabled={transform.scale >= 5} className="p-2 rounded-xl hover:bg-gray-100 disabled:opacity-30" aria-label="بزرگ‌نمایی">
              <ZoomIn className="w-5 h-5" />
            </button>
            <button type="button" onClick={reset} className="p-2 rounded-xl hover:bg-gray-100" aria-label="بازنشانی بزرگ‌نمایی">
              <RotateCcw className="w-4 h-4" />
            </button>
            <button type="button" onClick={onClose} className="p-2 rounded-xl hover:bg-gray-100 text-gray-600" aria-label="بستن تصویر">
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>
        <div
          className="flex-1 min-h-0 overflow-hidden flex items-center justify-center bg-gray-950/5 select-none"
          style={{ touchAction: 'none', cursor: transform.scale > 1 ? 'grab' : 'zoom-in' }}
          onDoubleClick={() => setTransform((current) => current.scale > 1 ? { scale: 1, x: 0, y: 0 } : { scale: 2, x: 0, y: 0 })}
          onWheel={(event) => { event.preventDefault(); zoomBy(event.deltaY < 0 ? 0.25 : -0.25); }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
        >
          <AttachmentImg
            src={attachment.url}
            alt={attachment.title}
            draggable={false}
            className="max-w-full max-h-full object-contain"
            style={{
              transform: `translate(${transform.x}px, ${transform.y}px) scale(${transform.scale})`,
              transformOrigin: 'center',
              transition: pointers.current.size ? 'none' : 'transform 100ms ease-out',
              willChange: 'transform',
              pointerEvents: 'none',
            }}
          />
        </div>
        <div className="shrink-0 px-3 py-2 border-t border-gray-100 text-center text-[11px] text-gray-500">
          برای بزرگ‌نمایی از دو انگشت، دوبار لمس یا دکمه‌های بالا استفاده کنید؛ تصویر بزرگ‌شده را می‌توانید بکشید.
        </div>
      </div>
    </div>
  );
};

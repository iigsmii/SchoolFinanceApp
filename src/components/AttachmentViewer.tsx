import React, { useCallback, useEffect, useRef, useState } from 'react';
import { X, ZoomIn, ZoomOut, RotateCcw } from 'lucide-react';
import { AttachmentImg } from './AttachmentImg';

type AttachmentViewerProps = {
  attachment: { url: string; title: string } | null;
  onClose: () => void;
};

type Point = { x: number; y: number };
type Transform = { scale: number; x: number; y: number };

const MIN_SCALE = 1;
const MAX_SCALE = 4;
const IDENTITY: Transform = { scale: 1, x: 0, y: 0 };

const distanceBetween = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const clampScale = (value: number) => Math.min(MAX_SCALE, Math.max(MIN_SCALE, value));

/**
 * Keeps the zoomed image from being dragged far outside the viewport. Without a limit the offsets
 * grow without bound, which on low-end Android WebViews can leave the compositor with a huge
 * off-screen layer (white screen / frozen app).
 */
const clampOffset = (value: number, size: number, scale: number) => {
  const limit = (size * (scale - 1)) / 2;
  return Math.min(limit, Math.max(-limit, value));
};

/** If anything inside the viewer throws while rendering, close it instead of blanking the whole app. */
class ViewerErrorBoundary extends React.Component<{ onClose: () => void; children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.error('AttachmentViewer crashed', error);
    this.props.onClose();
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

const AttachmentViewerInner: React.FC<AttachmentViewerProps> = ({ attachment, onClose }) => {
  const pointers = useRef(new Map<number, Point>());
  const pinchStart = useRef<{ distance: number; scale: number } | null>(null);
  const panStart = useRef<{ x: number; y: number; offsetX: number; offsetY: number } | null>(null);
  const transformRef = useRef<Transform>(IDENTITY);
  const frame = useRef<number | null>(null);
  const stage = useRef<HTMLDivElement | null>(null);
  const [transform, setTransformState] = useState<Transform>(IDENTITY);
  const [gesturing, setGesturing] = useState(false);

  /** Updates the transform at most once per animation frame, so a pinch cannot flood React with renders. */
  const applyTransform = useCallback((next: Transform) => {
    transformRef.current = next;
    if (frame.current !== null) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = null;
      setTransformState(transformRef.current);
    });
  }, []);

  const reset = useCallback(() => {
    pointers.current.clear();
    pinchStart.current = null;
    panStart.current = null;
    setGesturing(false);
    applyTransform(IDENTITY);
  }, [applyTransform]);

  useEffect(() => {
    reset();
  }, [attachment?.url, reset]);

  useEffect(() => () => {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
  }, []);

  const zoomBy = useCallback((amount: number) => {
    const current = transformRef.current;
    const scale = clampScale(current.scale + amount);
    applyTransform(scale === MIN_SCALE ? IDENTITY : { ...current, scale });
  }, [applyTransform]);

  // React attaches wheel listeners as passive, so preventDefault() inside onWheel is ignored.
  useEffect(() => {
    const element = stage.current;
    if (!element) return undefined;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      zoomBy(event.deltaY < 0 ? 0.25 : -0.25);
    };
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => element.removeEventListener('wheel', onWheel);
  }, [zoomBy]);

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      /* the pointer may already be gone; gestures still work without capture */
    }
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    setGesturing(true);
    const current = transformRef.current;
    const points = Array.from(pointers.current.values());
    if (points.length === 2) {
      pinchStart.current = { distance: distanceBetween(points[0], points[1]), scale: current.scale };
      panStart.current = null;
    } else if (points.length === 1 && current.scale > MIN_SCALE) {
      panStart.current = { x: event.clientX, y: event.clientY, offsetX: current.x, offsetY: current.y };
    }
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!pointers.current.has(event.pointerId)) return;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const points = Array.from(pointers.current.values());
    const current = transformRef.current;
    const rect = stage.current?.getBoundingClientRect();
    const width = rect?.width || window.innerWidth;
    const height = rect?.height || window.innerHeight;

    if (points.length >= 2 && pinchStart.current) {
      const scale = clampScale(
        (pinchStart.current.scale * distanceBetween(points[0], points[1])) / Math.max(1, pinchStart.current.distance),
      );
      applyTransform(
        scale === MIN_SCALE
          ? IDENTITY
          : { scale, x: clampOffset(current.x, width, scale), y: clampOffset(current.y, height, scale) },
      );
    } else if (points.length === 1 && panStart.current && current.scale > MIN_SCALE) {
      const start = panStart.current;
      applyTransform({
        scale: current.scale,
        x: clampOffset(start.offsetX + event.clientX - start.x, width, current.scale),
        y: clampOffset(start.offsetY + event.clientY - start.y, height, current.scale),
      });
    }
  };

  const handlePointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    pointers.current.delete(event.pointerId);
    const remaining = Array.from(pointers.current.values());
    const current = transformRef.current;
    pinchStart.current = null;
    panStart.current = remaining.length === 1 && current.scale > MIN_SCALE
      ? { x: remaining[0].x, y: remaining[0].y, offsetX: current.x, offsetY: current.y }
      : null;
    if (remaining.length === 0) setGesturing(false);
  };

  if (!attachment) return null;

  return (
    <div
      className="fixed inset-0 z-[100] bg-black/95 flex items-center justify-center p-2 sm:p-5"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl w-full max-w-5xl h-[92vh] flex flex-col overflow-hidden shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="shrink-0 p-3 sm:p-4 border-b border-gray-100 flex items-center justify-between gap-3">
          <h3 className="font-bold text-sm text-[#341648] truncate">{attachment.title}</h3>
          <div className="flex items-center gap-1">
            <button type="button" onClick={() => zoomBy(-0.5)} disabled={transform.scale <= MIN_SCALE} className="p-2 rounded-xl hover:bg-gray-100 disabled:opacity-30" aria-label="کوچک‌نمایی">
              <ZoomOut className="w-5 h-5" />
            </button>
            <span className="min-w-12 text-center text-xs font-mono text-gray-500">{Math.round(transform.scale * 100)}٪</span>
            <button type="button" onClick={() => zoomBy(0.5)} disabled={transform.scale >= MAX_SCALE} className="p-2 rounded-xl hover:bg-gray-100 disabled:opacity-30" aria-label="بزرگ‌نمایی">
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
          ref={stage}
          className="flex-1 min-h-0 overflow-hidden flex items-center justify-center bg-gray-100 select-none"
          style={{ touchAction: 'none', cursor: transform.scale > MIN_SCALE ? 'grab' : 'zoom-in' }}
          onDoubleClick={() => applyTransform(transformRef.current.scale > MIN_SCALE ? IDENTITY : { scale: 2, x: 0, y: 0 })}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onLostPointerCapture={handlePointerUp}
        >
          <AttachmentImg
            src={attachment.url}
            alt={attachment.title}
            draggable={false}
            decoding="async"
            className="max-w-full max-h-full object-contain"
            style={{
              transform: `translate3d(${transform.x}px, ${transform.y}px, 0) scale(${transform.scale})`,
              transformOrigin: 'center',
              transition: gesturing ? 'none' : 'transform 100ms ease-out',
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

export const AttachmentViewer: React.FC<AttachmentViewerProps> = (props) => (
  <ViewerErrorBoundary onClose={props.onClose}>
    <AttachmentViewerInner {...props} />
  </ViewerErrorBoundary>
);

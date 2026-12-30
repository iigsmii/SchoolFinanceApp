import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Header } from '../Header';
import { useApp } from '../../context/AppContext';
import { getThemePalette } from '../../utils/themeColors';
import { toPersianDigits } from '../../utils/jalali';
import {
  TUTORIAL_CHAPTERS,
  TOTAL_TUTORIAL_DURATION_SEC,
  formatTutorialClock,
  getChapterStartSec,
  resolveChapterAtTime,
} from '../tutorial/tutorialData';
import { TutorialFilmStage } from '../tutorial/TutorialFilmStage';
import { exportTutorialVideoWebm, type TutorialVoiceId } from '../tutorial/exportTutorialVideo';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Download,
  Lightbulb,
  Loader2,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';

const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5];

function getAuthToken(): string {
  try {
    return (typeof localStorage !== 'undefined' && localStorage.getItem('school_finance_auth_token')) || '';
  } catch {
    return '';
  }
}

export const TutorialFilmScreen: React.FC = () => {
  const { accentColor, setCurrentScreen } = useApp();
  const theme = getThemePalette(accentColor);

  const stageWrapperRef = useRef<HTMLDivElement | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const cachedBlobsRef = useRef<Map<string, Blob>>(new Map());
  const cachedUrlsRef = useRef<Map<string, string>>(new Map());
  const inFlightRef = useRef<Map<string, Promise<string | null>>>(new Map());
  const exportAbortRef = useRef<AbortController | null>(null);
  const activeVoiceChapterKeyRef = useRef<string>('');
  const audioPlayingRef = useRef(false);

  const prefersReducedMotion = useMemo(
    () =>
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    []
  );

  const [globalSec, setGlobalSec] = useState(0);
  const [isPlaying, setIsPlaying] = useState(!prefersReducedMotion);
  const [speed, setSpeed] = useState(1);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [voiceId, setVoiceId] = useState<TutorialVoiceId>('Charon');
  const [voiceLoading, setVoiceLoading] = useState(false);
  const [voiceStatus, setVoiceStatus] = useState<'studio' | 'fallback' | 'off'>('studio');
  const [isFullscreen, setIsFullscreen] = useState(false);

  const [exporting, setExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState(0);
  const [exportLabel, setExportLabel] = useState('');
  const [exportError, setExportError] = useState('');

  const { chapterIndex, chapter, localSec } = useMemo(
    () => resolveChapterAtTime(globalSec),
    [globalSec]
  );
  const chapterStartSec = useMemo(() => getChapterStartSec(chapterIndex), [chapterIndex]);
  const chapterEndSec = chapterStartSec + chapter.durationSec;
  const hasFinished = globalSec >= TOTAL_TUTORIAL_DURATION_SEC - 0.05;

  const fetchChapterAudioUrl = useCallback(
    async (targetChapter: (typeof TUTORIAL_CHAPTERS)[number], selectedVoice: TutorialVoiceId): Promise<string | null> => {
      const key = `${selectedVoice}:${targetChapter.id}`;
      const existingUrl = cachedUrlsRef.current.get(key);
      if (existingUrl) return existingUrl;

      const existingPromise = inFlightRef.current.get(key);
      if (existingPromise) return existingPromise;

      const token = getAuthToken();
      if (!token) return null;

      const promise = (async () => {
        try {
          const res = await fetch('/api/ai/tutorial-tts', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              chapterId: targetChapter.id,
              text: targetChapter.narrationText,
              voice: selectedVoice,
            }),
          });
          if (!res.ok) return null;
          const blob = await res.blob();
          if (blob.size < 200) return null;
          cachedBlobsRef.current.set(key, blob);
          const url = URL.createObjectURL(blob);
          cachedUrlsRef.current.set(key, url);
          return url;
        } catch {
          return null;
        } finally {
          inFlightRef.current.delete(key);
        }
      })();

      inFlightRef.current.set(key, promise);
      return promise;
    },
    []
  );

  // Stop speech synthesis helper
  const stopBrowserSpeech = useCallback(() => {
    try {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    } catch {
      // ignore
    }
  }, []);

  // Load & play studio Persian voice-over for active chapter, plus silent next-chapter prefetch
  useEffect(() => {
    const audio = audioElRef.current;
    if (!voiceEnabled) {
      setVoiceStatus('off');
      setVoiceLoading(false);
      stopBrowserSpeech();
      if (audio) {
        audio.pause();
      }
      audioPlayingRef.current = false;
      return;
    }

    if (!isPlaying) {
      stopBrowserSpeech();
      if (audio) audio.pause();
      audioPlayingRef.current = false;
      return;
    }

    const key = `${voiceId}:${chapter.id}`;
    if (activeVoiceChapterKeyRef.current === key && audio && audio.src && !audio.ended) {
      audio.playbackRate = speed;
      void audio.play().then(() => {
        audioPlayingRef.current = true;
      }).catch(() => {});
      return;
    }

    let cancelled = false;
    activeVoiceChapterKeyRef.current = key;
    stopBrowserSpeech();

    // Silent prefetch of next chapter so transition is instant
    const nextChapter = TUTORIAL_CHAPTERS[chapterIndex + 1];
    if (nextChapter) {
      void fetchChapterAudioUrl(nextChapter, voiceId);
    }

    const alreadyCached = cachedUrlsRef.current.has(key);
    if (!alreadyCached) setVoiceLoading(true);

    void fetchChapterAudioUrl(chapter, voiceId).then((url) => {
      if (cancelled) return;
      setVoiceLoading(false);
      if (url && audio) {
        setVoiceStatus('studio');
        audio.src = url;
        audio.currentTime = 0;
        audio.playbackRate = speed;
        audio.play().then(() => {
          audioPlayingRef.current = true;
        }).catch(() => {
          audioPlayingRef.current = false;
        });
      } else {
        // Fallback to browser Persian speech synthesis only if server TTS unavailable
        audioPlayingRef.current = false;
        setVoiceStatus('fallback');
        try {
          if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
            window.speechSynthesis.cancel();
            const utter = new SpeechSynthesisUtterance(chapter.narrationText);
            utter.lang = 'fa-IR';
            utter.rate = Math.min(1.4, Math.max(0.85, speed));
            const faVoice = window.speechSynthesis.getVoices().find((v) => v.lang.toLowerCase().startsWith('fa'));
            if (faVoice) utter.voice = faVoice;
            window.speechSynthesis.speak(utter);
          }
        } catch {
          // ignore
        }
      }
    });

    return () => {
      cancelled = true;
    };
  }, [chapter, chapterIndex, fetchChapterAudioUrl, isPlaying, speed, stopBrowserSpeech, voiceEnabled, voiceId]);

  // Keep playbackRate synced when speed changes mid-chapter
  useEffect(() => {
    if (audioElRef.current) {
      audioElRef.current.playbackRate = speed;
    }
  }, [speed]);

  // Frame-exact playback loop (gently holds chapter end if studio voice is still speaking)
  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;
    let prevTs = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.1, Math.max(0, (now - prevTs) / 1000));
      prevTs = now;
      setGlobalSec((curr) => {
        const audio = audioElRef.current;
        const audioStillSpeaking =
          voiceEnabled &&
          audioPlayingRef.current &&
          audio != null &&
          !audio.paused &&
          !audio.ended &&
          audio.currentTime < (audio.duration || 0) - 0.12;

        const next = curr + dt * speed;
        // Gently hold just before chapter boundary while narrator finishes sentence
        if (audioStillSpeaking && next >= chapterEndSec - 0.08 && chapterIndex < TUTORIAL_CHAPTERS.length - 1) {
          return Math.min(curr, chapterEndSec - 0.08);
        }
        if (next >= TOTAL_TUTORIAL_DURATION_SEC) {
          if (audioStillSpeaking) {
            return TOTAL_TUTORIAL_DURATION_SEC - 0.08;
          }
          setIsPlaying(false);
          return TOTAL_TUTORIAL_DURATION_SEC;
        }
        return next;
      });
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, speed, voiceEnabled, chapterEndSec, chapterIndex]);

  // Cleanup cached ObjectURLs & audio on unmount
  useEffect(() => {
    return () => {
      stopBrowserSpeech();
      exportAbortRef.current?.abort();
      cachedUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
      cachedUrlsRef.current.clear();
    };
  }, [stopBrowserSpeech]);

  // Fullscreen listener
  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const togglePlay = useCallback(() => {
    if (hasFinished) {
      activeVoiceChapterKeyRef.current = '';
      setGlobalSec(0);
      setIsPlaying(true);
    } else {
      setIsPlaying((p) => !p);
    }
  }, [hasFinished]);

  const jumpToChapter = useCallback((idx: number) => {
    const clamped = Math.max(0, Math.min(TUTORIAL_CHAPTERS.length - 1, idx));
    activeVoiceChapterKeyRef.current = '';
    if (audioElRef.current) {
      audioElRef.current.pause();
      audioElRef.current.currentTime = 0;
    }
    audioPlayingRef.current = false;
    setGlobalSec(getChapterStartSec(clamped));
    setIsPlaying(true);
  }, []);

  const toggleVoice = () => {
    if (voiceEnabled) {
      setVoiceEnabled(false);
      stopBrowserSpeech();
      if (audioElRef.current) audioElRef.current.pause();
      audioPlayingRef.current = false;
    } else {
      activeVoiceChapterKeyRef.current = '';
      setVoiceEnabled(true);
    }
  };

  const switchVoiceId = (nextVoice: TutorialVoiceId) => {
    if (nextVoice === voiceId) return;
    activeVoiceChapterKeyRef.current = '';
    if (audioElRef.current) {
      audioElRef.current.pause();
      audioElRef.current.currentTime = 0;
    }
    audioPlayingRef.current = false;
    setVoiceId(nextVoice);
  };

  const toggleFullscreen = async () => {
    const el = stageWrapperRef.current;
    if (!el) return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (el.requestFullscreen) {
        await el.requestFullscreen();
      }
    } catch {
      // Ignore fullscreen denial on WebView/iOS
    }
  };

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (e.code === 'Space') {
        e.preventDefault();
        togglePlay();
      } else if (e.code === 'ArrowRight') {
        setGlobalSec((s) => Math.max(0, s - 5));
      } else if (e.code === 'ArrowLeft') {
        setGlobalSec((s) => Math.min(TOTAL_TUTORIAL_DURATION_SEC, s + 5));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [togglePlay]);

  const handleExportVideo = async () => {
    if (exporting) return;
    setExportError('');
    setExporting(true);
    setExportProgress(0);
    setExportLabel(voiceEnabled ? 'آماده‌سازی صداگذاری و ویدیو...' : 'آماده‌سازی رندر ویدیو...');
    const wasPlaying = isPlaying;
    setIsPlaying(false);
    stopBrowserSpeech();
    if (audioElRef.current) audioElRef.current.pause();

    const controller = new AbortController();
    exportAbortRef.current = controller;

    try {
      const blob = await exportTutorialVideoWebm({
        includeVoice: voiceEnabled,
        voice: voiceId,
        authToken: getAuthToken(),
        cachedAudioBlobs: cachedBlobsRef.current,
        onProgress: (frac, label) => {
          setExportProgress(frac);
          setExportLabel(label);
        },
        signal: controller.signal,
      });

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'amoozesh-kamel-modiran-madrese.webm';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'ساخت فایل ویدیویی ناموفق بود.');
    } finally {
      setExporting(false);
      setExportProgress(0);
      setExportLabel('');
      exportAbortRef.current = null;
      if (wasPlaying) setIsPlaying(true);
    }
  };

  const overallPercent = (globalSec / TOTAL_TUTORIAL_DURATION_SEC) * 100;

  return (
    <div className="min-h-screen pb-14" style={{ backgroundColor: theme.pageBg }} dir="rtl">
      <Header title="فیلم آموزشی مدیران" />

      {/* Hidden studio audio narrator element */}
      <audio
        ref={audioElRef}
        preload="auto"
        onPlay={() => {
          audioPlayingRef.current = true;
        }}
        onPause={() => {
          audioPlayingRef.current = false;
        }}
        onEnded={() => {
          audioPlayingRef.current = false;
        }}
      />

      <main className="max-w-6xl mx-auto px-3 sm:px-5 py-4 sm:py-6 space-y-5">
        {/* Top Intro Line */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <div className="text-xs font-medium text-slate-500">
              مطابق با نسخه موبایل (APK) · {toPersianDigits(TUTORIAL_CHAPTERS.length - 1)} گام کامل با صدای فارسی · {formatTutorialClock(TOTAL_TUTORIAL_DURATION_SEC)}
            </div>
            <h1 className="text-xl sm:text-2xl font-black mt-1" style={{ color: theme.heading }}>
              مسیر کامل کار مالی مدرسه
            </h1>
          </div>

          <button
            type="button"
            disabled={exporting}
            onClick={() => void handleExportVideo()}
            className="px-4 py-2.5 min-h-[42px] rounded-xl text-white text-xs font-bold flex items-center justify-center gap-2 shadow-xs hover:brightness-110 active:scale-[0.98] transition-all disabled:opacity-60 whitespace-nowrap shrink-0"
            style={{ backgroundColor: accentColor }}
          >
            {exporting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>در حال ساخت ویدیو ({toPersianDigits(Math.round(exportProgress * 100))}٪)</span>
              </>
            ) : (
              <>
                <Download className="w-4 h-4" />
                <span>{voiceEnabled ? 'دانلود ویدیوی صدادار (WebM)' : 'دانلود ویدیو (WebM)'}</span>
              </>
            )}
          </button>
        </div>

        {/* Export Progress Bar */}
        {exporting && (
          <div className="bg-white rounded-2xl border border-[#e5dde8] p-4 space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-bold text-[#341648]">{exportLabel}</span>
              <button
                type="button"
                onClick={() => exportAbortRef.current?.abort()}
                className="text-rose-700 font-bold flex items-center gap-1 hover:underline"
              >
                <X className="w-3.5 h-3.5" />
                لغو
              </button>
            </div>
            <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-150"
                style={{ width: `${exportProgress * 100}%`, backgroundColor: accentColor }}
              />
            </div>
            <p className="text-[11px] text-slate-500">
              {voiceEnabled
                ? 'صداگذاری فارسی هر فصل همراه با تصویر HD گوشی در یک فایل WebM ترکیب می‌شود.'
                : 'ویدیو با کیفیت HD (۱۲۸۰×۷۲۰) به‌صورت آفلاین روی دستگاه شما ساخته و ذخیره می‌شود.'}
            </p>
          </div>
        )}

        {exportError && (
          <div className="bg-rose-50 border border-rose-200 text-rose-800 rounded-xl px-4 py-3 text-xs font-bold">
            {exportError}
          </div>
        )}

        {/* Two-Zone Sandbox Layout (Stage + Chapter Deck) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Main Cinema Stage */}
          <div className="lg:col-span-8 space-y-3">
            <div
              ref={stageWrapperRef}
              className={`relative rounded-2xl overflow-hidden shadow-xl bg-[#110c19] ${
                isFullscreen ? 'w-screen h-screen rounded-none flex flex-col justify-center' : ''
              }`}
            >
              <button
                type="button"
                onClick={togglePlay}
                className="block w-full text-right focus:outline-hidden"
                aria-label={isPlaying ? 'توقف فیلم' : 'پخش فیلم'}
              >
                <TutorialFilmStage
                  chapterIndex={chapterIndex}
                  chapter={chapter}
                  localSec={localSec}
                  isFullscreen={isFullscreen}
                />
              </button>

              {/* Center Play/Replay Overlay when Paused */}
              {!isPlaying && (
                <button
                  type="button"
                  onClick={togglePlay}
                  className="absolute inset-0 z-20 flex items-center justify-center bg-black/25 transition-colors hover:bg-black/35"
                  aria-label={hasFinished ? 'پخش مجدد' : 'پخش'}
                >
                  <span className="w-16 h-16 rounded-full bg-white/95 text-[#341648] shadow-2xl flex items-center justify-center active:scale-95 transition-transform">
                    {hasFinished ? (
                      <RotateCcw className="w-7 h-7" />
                    ) : (
                      <Play className="w-7 h-7 fill-current -ml-0.5" />
                    )}
                  </span>
                </button>
              )}

              {/* Fullscreen Toggle Button */}
              <button
                type="button"
                onClick={() => void toggleFullscreen()}
                className="absolute top-3 left-3 z-30 p-2 rounded-lg bg-black/45 hover:bg-black/70 text-white transition-colors"
                title={isFullscreen ? 'خروج از تمام‌صفحه' : 'نمایش تمام‌صفحه'}
                aria-label={isFullscreen ? 'خروج از تمام‌صفحه' : 'نمایش تمام‌صفحه'}
              >
                {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
              </button>
            </div>

            {/* Film Transport & Scrubber Deck */}
            <div
              className="bg-white rounded-2xl border p-3.5 sm:p-4 space-y-3"
              style={{ borderColor: theme.borderSubtle }}
            >
              {/* Scrubber Bar */}
              <div className="space-y-1.5">
                <input
                  type="range"
                  min={0}
                  max={TOTAL_TUTORIAL_DURATION_SEC}
                  step={0.1}
                  value={globalSec}
                  onChange={(e) => {
                    const nextSec = Number(e.target.value);
                    const nextInfo = resolveChapterAtTime(nextSec);
                    if (nextInfo.chapterIndex !== chapterIndex) {
                      activeVoiceChapterKeyRef.current = '';
                    }
                    setGlobalSec(nextSec);
                  }}
                  className="w-full h-2 accent-[#62205f] cursor-pointer"
                  aria-label="نوار زمان فیلم آموزشی"
                />
                <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 tabular-nums">
                  <span>{formatTutorialClock(globalSec)}</span>
                  <span className="truncate px-2 font-bold text-[#341648]">
                    {chapter.indexLabel} · {chapter.shortTitle}
                  </span>
                  <span>{formatTutorialClock(TOTAL_TUTORIAL_DURATION_SEC)}</span>
                </div>
                <div className="grid gap-1 pt-0.5" style={{ gridTemplateColumns: `repeat(${TUTORIAL_CHAPTERS.length}, minmax(0, 1fr))` }}>
                  {TUTORIAL_CHAPTERS.map((ch, i) => {
                    const start = getChapterStartSec(i);
                    const chFill =
                      globalSec <= start
                        ? 0
                        : globalSec >= start + ch.durationSec
                        ? 100
                        : ((globalSec - start) / ch.durationSec) * 100;
                    return (
                      <button
                        key={ch.id}
                        type="button"
                        onClick={() => jumpToChapter(i)}
                        className="h-1.5 rounded-full bg-slate-200 overflow-hidden cursor-pointer"
                        title={ch.title}
                        aria-label={`پرش به ${ch.title}`}
                      >
                        <div
                          className="h-full rounded-full"
                          style={{ width: `${chFill}%`, backgroundColor: ch.accentHex }}
                        />
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Transport Controls */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={chapterIndex <= 0}
                    onClick={() => jumpToChapter(chapterIndex - 1)}
                    className="p-2.5 min-w-[40px] min-h-[40px] rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 disabled:opacity-40 flex items-center justify-center"
                    title="گام قبلی"
                    aria-label="گام قبلی"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={togglePlay}
                    className="px-4 py-2.5 min-h-[40px] rounded-xl text-white text-xs font-bold flex items-center gap-1.5 whitespace-nowrap"
                    style={{ backgroundColor: accentColor }}
                  >
                    {hasFinished ? (
                      <>
                        <RotateCcw className="w-4 h-4" />
                        <span>پخش مجدد</span>
                      </>
                    ) : isPlaying ? (
                      <>
                        <Pause className="w-4 h-4" />
                        <span>توقف</span>
                      </>
                    ) : (
                      <>
                        <Play className="w-4 h-4 fill-current" />
                        <span>پخش</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    disabled={chapterIndex >= TUTORIAL_CHAPTERS.length - 1}
                    onClick={() => jumpToChapter(chapterIndex + 1)}
                    className="p-2.5 min-w-[40px] min-h-[40px] rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 disabled:opacity-40 flex items-center justify-center"
                    title="گام بعدی"
                    aria-label="گام بعدی"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {/* Speed segmented control */}
                  <div className="flex items-center bg-slate-100 rounded-xl p-0.5 text-[11px] font-bold">
                    {SPEED_OPTIONS.map((sp) => (
                      <button
                        key={sp}
                        type="button"
                        onClick={() => setSpeed(sp)}
                        className={`px-2 py-1.5 rounded-lg tabular-nums transition-colors ${
                          speed === sp ? 'bg-white text-[#341648] shadow-2xs' : 'text-slate-500 hover:text-slate-800'
                        }`}
                      >
                        {toPersianDigits(sp)}×
                      </button>
                    ))}
                  </div>

                  {/* Voice narrator toggle */}
                  <button
                    type="button"
                    onClick={toggleVoice}
                    className={`px-2.5 py-2 min-h-[38px] rounded-xl border text-[11px] font-bold flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                      voiceEnabled
                        ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                        : 'bg-white border-slate-200 text-slate-500 hover:bg-slate-50'
                    }`}
                    title={voiceEnabled ? 'قطع گویندگی فارسی' : 'فعال کردن گویندگی فارسی'}
                  >
                    {voiceLoading ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : voiceEnabled ? (
                      <Volume2 className="w-3.5 h-3.5" />
                    ) : (
                      <VolumeX className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {!voiceEnabled
                        ? 'بی‌صدا'
                        : voiceStatus === 'fallback'
                        ? 'صدای دستگاه'
                        : 'گوینده فارسی'}
                    </span>
                  </button>

                  {/* Male / Female Persian narrator selector */}
                  {voiceEnabled && (
                    <div className="flex items-center bg-slate-100 rounded-xl p-0.5 text-[10.5px] font-bold">
                      <button
                        type="button"
                        onClick={() => switchVoiceId('Charon')}
                        className={`px-2 py-1.5 rounded-lg transition-colors ${
                          voiceId === 'Charon' ? 'bg-white text-[#341648] shadow-2xs' : 'text-slate-500'
                        }`}
                      >
                        آقا
                      </button>
                      <button
                        type="button"
                        onClick={() => switchVoiceId('Kore')}
                        className={`px-2 py-1.5 rounded-lg transition-colors ${
                          voiceId === 'Kore' ? 'bg-white text-[#341648] shadow-2xs' : 'text-slate-500'
                        }`}
                      >
                        خانم
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Active Chapter Tip & Direct App Jump */}
            <div
              className="bg-white rounded-2xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              style={{ borderColor: theme.borderSubtle }}
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <Lightbulb className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div className="text-xs leading-6 text-slate-700">
                  <strong className="text-[#341648]">نکته کلیدی: </strong>
                  {chapter.tip}
                </div>
              </div>

              {chapter.targetScreen && chapter.targetLabel && (
                <button
                  type="button"
                  onClick={() => setCurrentScreen(chapter.targetScreen!)}
                  className="px-3.5 py-2 min-h-[40px] rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 hover:bg-slate-50 transition-colors"
                  style={{ borderColor: theme.softBorder, color: theme.heading }}
                >
                  <span>{chapter.targetLabel}</span>
                  <ArrowLeft className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Chapter Playlist Deck */}
          <aside
            className="lg:col-span-4 bg-white rounded-2xl border p-3.5 sm:p-4 space-y-2.5"
            style={{ borderColor: theme.borderSubtle }}
          >
            <div className="flex items-center justify-between pb-1 border-b border-slate-100">
              <h2 className="text-sm font-black" style={{ color: theme.heading }}>
                فهرست فصل‌های آموزشی
              </h2>
              <span className="text-[11px] text-slate-400 tabular-nums">
                {toPersianDigits(Math.round(overallPercent))}٪ دیده‌شده
              </span>
            </div>

            <div className="space-y-1 max-h-[540px] overflow-y-auto pl-0.5">
              {TUTORIAL_CHAPTERS.map((ch, idx) => {
                const isActive = idx === chapterIndex;
                return (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => jumpToChapter(idx)}
                    className={`w-full text-right p-2.5 rounded-xl border transition-colors flex items-start justify-between gap-2 ${
                      isActive
                        ? 'bg-[#fcf7fc] border-[#d7c6df]'
                        : 'bg-white border-transparent hover:bg-slate-50'
                    }`}
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-1.5 text-[10.5px] text-slate-500">
                        <span className="font-bold" style={{ color: isActive ? ch.accentHex : undefined }}>
                          {ch.indexLabel}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">{formatTutorialClock(ch.durationSec)}</span>
                      </div>
                      <div className={`text-xs font-bold leading-5 ${isActive ? 'text-[#341648]' : 'text-slate-700'}`}>
                        {ch.title}
                      </div>
                    </div>
                    {isActive && (
                      <Play
                        className="w-3.5 h-3.5 mt-2 shrink-0 fill-current"
                        style={{ color: ch.accentHex }}
                        aria-hidden="true"
                      />
                    )}
                  </button>
                );
              })}
            </div>
          </aside>
        </div>
      </main>
    </div>
  );
};

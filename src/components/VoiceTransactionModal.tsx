import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Capacitor, registerPlugin } from '@capacitor/core';
import {
  AlertCircle,
  CheckCircle2,
  CreditCard,
  Landmark,
  Loader2,
  Mic,
  RefreshCw,
  Search,
  Sparkles,
  Square,
  User as UserIcon,
  Wallet,
  Wand2,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { duplicateReferenceMessage, findDuplicateReference } from '../utils/duplicateReference';
import { planReceiptFill, type ReceiptScan } from '../utils/receiptScan';

import { useBackClose } from '../hooks/useBackClose';
import { postToAppsScript } from '../services/googleSheets';
import { analyzeVoiceTransaction, blobToBase64 } from '../services/voiceTransactionAi';
import { matchesStudentSearch } from '../utils/studentSearch';
import { handleAmountInputChange, normalizePersianCleanText } from '../utils/persianInput';
import { playClickSound, playSuccessSound } from '../utils/soundEffects';
import { formatRial, jalaliToIso, latinDigits, todayJalali, toPersianDigits } from '../utils/jalali';
import {
  parsePersianTransactionLocally,
  type ParsedVoiceTransaction,
  type VoiceExpensePaymentSource,
  type VoiceTransactionContext,
  type VoiceTransactionKind,
  type VoiceTuitionPaymentMethod,
} from '../utils/voiceTransactionParser';
import { JalaliDatePicker } from './JalaliDatePicker';
import { ReceiptImageUploader } from './ReceiptImageUploader';
import SchoolSelect from './SchoolSelect';

interface VoiceTransactionModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultKind?: VoiceTransactionKind;
  defaultSchoolId?: number;
}

interface NativeVoicePlugin {
  requestPermission(): Promise<{ granted: boolean }>;
  listenPersian(): Promise<{ cancelled?: boolean; text?: string }>;
}

// Register the custom Android bridge on the JavaScript side as well as in MainActivity.
const NativeVoice = registerPlugin<NativeVoicePlugin>('NativeVoice');

const EXAMPLE_SENTENCES = [
  'امروز دویست و پنجاه هزار تومان بابت خرید ماژیک و کاغذ از کارت تن‌خواه هزینه شد',
  'دیروز ۳ میلیون تومان شهریه علی یزدانی با کارت خوان کد پیگیری ۴۸۲۹۱۰',
  'پانصد هزار تومان کرایه اسنپ برای مدرسه نور ۱ از جیب خودم پرداخت کردم',
];

const TUITION_METHODS: VoiceTuitionPaymentMethod[] = ['کارت خوان', 'کارت به کارت', 'پول نقد', 'چک'];

const amountInTomanWords = (rawAmount: string): string => {
  const amount = Number(latinDigits(rawAmount).replace(/[^0-9]/g, ''));
  if (!Number.isFinite(amount) || amount <= 0) return '';
  const toman = Math.floor(amount / 10);
  if (toman <= 0) return 'کمتر از یک تومان';
  const ones = ['', 'یک', 'دو', 'سه', 'چهار', 'پنج', 'شش', 'هفت', 'هشت', 'نه'];
  const teens = ['ده', 'یازده', 'دوازده', 'سیزده', 'چهارده', 'پانزده', 'شانزده', 'هفده', 'هجده', 'نوزده'];
  const tens = ['', '', 'بیست', 'سی', 'چهل', 'پنجاه', 'شصت', 'هفتاد', 'هشتاد', 'نود'];
  const hundreds = ['', 'یکصد', 'دویست', 'سیصد', 'چهارصد', 'پانصد', 'ششصد', 'هفتصد', 'هشتصد', 'نهصد'];
  const scales = ['', 'هزار', 'میلیون', 'میلیارد', 'تریلیون'];
  const underThousand = (n: number): string => {
    const parts: string[] = [];
    if (n >= 100) parts.push(hundreds[Math.floor(n / 100)]);
    n %= 100;
    if (n >= 10 && n < 20) parts.push(teens[n - 10]);
    else {
      if (n >= 20) parts.push(tens[Math.floor(n / 10)]);
      if (n % 10) parts.push(ones[n % 10]);
    }
    return parts.join(' و ');
  };
  const parts: string[] = [];
  let n = toman;
  let group = 0;
  while (n > 0 && group < scales.length) {
    const chunk = n % 1000;
    if (chunk) parts.unshift(underThousand(chunk) + (scales[group] ? ' ' + scales[group] : ''));
    n = Math.floor(n / 1000);
    group++;
  }
  return parts.join(' و ') + ' تومان';
};

export const VoiceTransactionModal: React.FC<VoiceTransactionModalProps> = ({
  isOpen,
  onClose,
  defaultKind = 'expense',
  defaultSchoolId,
}) => {
  const {
    currentUser,
    users,
    schools,
    categories,
    students,
    accentColor,
    addExpense,
    addTuitionPayment,
    transactions,
  } = useApp();

  useBackClose(isOpen, onClose);

  const isSenior = currentUser?.role === 'senior' || currentUser?.role === 'admin';

  const userSchoolIds = useMemo(() => {
    if (!currentUser || isSenior) return schools.map((s) => Number(s.id));
    const ids = [
      ...(Array.isArray(currentUser.school_ids) ? currentUser.school_ids : []),
      ...(currentUser.school_id ? [currentUser.school_id] : []),
    ]
      .map(Number)
      .filter((id) => Number.isFinite(id) && id > 0);
    return ids.length ? Array.from(new Set(ids)) : [schools[0]?.id || 1];
  }, [currentUser, isSenior, schools]);

  const accessibleSchools = useMemo(
    () => (isSenior ? schools.filter((s) => s.active !== false) : schools.filter((s) => userSchoolIds.includes(Number(s.id)))),
    [schools, isSenior, userSchoolIds]
  );

  const scopedStudents = useMemo(
    () =>
      students.filter(
        (s) => s.active !== false && (isSenior || userSchoolIds.includes(Number(s.school_id)))
      ),
    [students, isSenior, userSchoolIds]
  );

  const activeCategories = useMemo(() => categories.filter((c) => c.active !== false), [categories]);

  const resolvedDefaultSchoolId =
    defaultSchoolId ||
    (!isSenior ? currentUser?.school_id || accessibleSchools[0]?.id : accessibleSchools[0]?.id) ||
    1;

  // Recording & AI analysis state
  const [spokenText, setSpokenText] = useState('');
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analyzeError, setAnalyzeError] = useState('');
  const [analysisSource, setAnalysisSource] = useState<'gemini' | 'local' | null>(null);
  const [analysisNote, setAnalysisNote] = useState('');
  const [hasAnalyzedResult, setHasAnalyzedResult] = useState(false);

  // Editable form state populated by AI / parser
  const [formKind, setFormKind] = useState<VoiceTransactionKind>(defaultKind);
  const [formSchoolId, setFormSchoolId] = useState<number>(resolvedDefaultSchoolId);
  const [formCategoryId, setFormCategoryId] = useState<string>('');
  const [formStudentId, setFormStudentId] = useState<number | undefined>(undefined);
  const [studentPickerQuery, setStudentPickerQuery] = useState('');
  const [formAmount, setFormAmount] = useState('');
  const [formJalaliDate, setFormJalaliDate] = useState(defaultKind === 'tuition' ? '' : todayJalali());
  const [formPaymentSource, setFormPaymentSource] = useState<VoiceExpensePaymentSource>('petty_cash');
  const [formPaymentMethod, setFormPaymentMethod] = useState<VoiceTuitionPaymentMethod>('کارت خوان');
  const [formSayadId, setFormSayadId] = useState('');
  const [formChequeDueDate, setFormChequeDueDate] = useState(todayJalali());
  const [formChequeBank, setFormChequeBank] = useState('بانک ملی ایران');
  const [formTrackingCode, setFormTrackingCode] = useState('');
  const [formDescription, setFormDescription] = useState('');
  const [formAttachment, setFormAttachment] = useState('');
  const [submitError, setSubmitError] = useState('');
  const [successToast, setSuccessToast] = useState('');
  const [dateWasExplicit, setDateWasExplicit] = useState(false);

  // Petty cash cards resolution (reuses app rules/server endpoint cleanly)
  const [pettyCards, setPettyCards] = useState<any[]>(() => {
    try {
      const saved = localStorage.getItem('school_finance_petty_cards');
      const parsed = saved ? JSON.parse(saved) : [];
      return Array.isArray(parsed) ? parsed.filter((c: any) => c && c.active !== false) : [];
    } catch {
      return [];
    }
  });
  const [selectedPettyCard, setSelectedPettyCard] = useState('');

  useEffect(() => {
    if (!isOpen || !currentUser?.id) return;
    let cancelled = false;
    (async () => {
      try {
        const res: any = await postToAppsScript({ action: 'my_petty_cash_cards' });
        if (!cancelled && res?.success && Array.isArray(res.cards)) {
          setPettyCards(res.cards.filter((c: any) => c && c.active !== false));
        }
      } catch {
        /* fallback to cached/profile card */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isOpen, currentUser?.id]);

  const resolvedPettyCards = useMemo(() => {
    const clean = (v: unknown) => latinDigits(String(v ?? '')).replace(/\D/g, '');
    const out: string[] = [];
    const seen = new Set<string>();
    const add = (raw: unknown) => {
      const d = clean(raw);
      if (d.length === 16 && !seen.has(d)) {
        seen.add(d);
        out.push(d);
      }
    };
    const sid = Number(formSchoolId);
    pettyCards.forEach((c) => {
      const cardSid = Number(c.schoolId ?? c.school_id ?? 0);
      if (!isSenior || cardSid === sid || cardSid === 0) add(c.card ?? c.card_number);
    });
    if (!isSenior && currentUser) {
      add(currentUser.petty_cash_card);
      const uMatch = users.find((u) => String(u.id) === String(currentUser.id));
      if (uMatch) add(uMatch.petty_cash_card);
    } else {
      users
        .filter((u) => Number(u.school_id) === sid || (u.school_ids || []).map(Number).includes(sid))
        .forEach((u) => add(u.petty_cash_card));
    }
    const sc = schools.find((s) => Number(s.id) === sid);
    if (out.length === 0 && sc?.petty_cash_card) add(sc.petty_cash_card);
    return out;
  }, [pettyCards, formSchoolId, isSenior, currentUser, users, schools]);

  const activePettyCard =
    selectedPettyCard && resolvedPettyCards.includes(selectedPettyCard)
      ? selectedPettyCard
      : resolvedPettyCards[0] || '';

  // MediaRecorder + SpeechRecognition refs
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recognitionRef = useRef<any>(null);
  const timerRef = useRef<number | null>(null);
  const isRecordingRef = useRef<boolean>(false);
  const baseTranscriptRef = useRef<string>('');
  const transcriptAtStopRef = useRef<string>('');
  const stopAndAnalyzeRef = useRef<boolean>(false);
  const restartTimerRef = useRef<number | null>(null);

  const stopTracksOnly = () => {
    isRecordingRef.current = false;
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (restartTimerRef.current) {
      window.clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onend = null;
        recognitionRef.current.stop();
      } catch {
        /* ignore */
      }
      recognitionRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
  };

  useEffect(() => {
    if (!isOpen) {
      stopAndAnalyzeRef.current = false;
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          /* ignore */
        }
      }
      stopTracksOnly();
      setIsRecording(false);
    }
    return () => {
      stopTracksOnly();
    };
  }, [isOpen]);

  useEffect(() => {
    if (isOpen) {
      setFormKind(defaultKind);
      setFormSchoolId(resolvedDefaultSchoolId);
      setFormJalaliDate(defaultKind === 'tuition' ? '' : todayJalali());
      setDateWasExplicit(false);
      setAnalyzeError('');
      setSubmitError('');
      setSuccessToast('');
    }
  }, [isOpen, defaultKind, resolvedDefaultSchoolId]);

  const buildContext = (): VoiceTransactionContext => ({
    todayJalali: todayJalali(),
    defaultSchoolId: formSchoolId || resolvedDefaultSchoolId,
    preferredKind: formKind,
    schools: accessibleSchools.map((s) => ({ id: s.id, name: s.name, code: s.code })),
    categories: activeCategories.map((c) => ({ id: String(c.id), name: c.name })),
    students: scopedStudents.map((s) => ({
      id: s.id,
      name: s.name,
      grade: s.grade,
      school_id: s.school_id,
    })),
  });

  const applyParsedToForm = (parsed: ParsedVoiceTransaction) => {
    setFormKind(parsed.kind);
    const matchedStudent = parsed.student_id
      ? scopedStudents.find((s) => Number(s.id) === Number(parsed.student_id))
      : undefined;
    if (matchedStudent && accessibleSchools.some((s) => Number(s.id) === Number(matchedStudent.school_id))) {
      setFormSchoolId(Number(matchedStudent.school_id));
    } else if (parsed.school_id && accessibleSchools.some((s) => Number(s.id) === Number(parsed.school_id))) {
      setFormSchoolId(Number(parsed.school_id));
    }
    if (parsed.category_id) {
      setFormCategoryId(parsed.category_id);
    }
    if (parsed.student_id) {
      setFormStudentId(parsed.student_id);
      setStudentPickerQuery('');
    } else if (parsed.kind === 'tuition') {
      setFormStudentId(undefined);
      if (parsed.student_name) setStudentPickerQuery(parsed.student_name);
    }
    setFormAmount(parsed.amount_rial > 0 ? parsed.amount_rial.toLocaleString('en-US') : '');
    const hasExplicitDate = parsed.date_explicit === true && Boolean(parsed.jalali_date);
    setDateWasExplicit(hasExplicitDate);
    if (parsed.kind === 'tuition') {
      setFormJalaliDate(hasExplicitDate ? parsed.jalali_date : '');
    } else {
      setFormJalaliDate(parsed.jalali_date || todayJalali());
    }
    setFormPaymentSource(parsed.payment_source || 'petty_cash');
    setFormPaymentMethod(parsed.payment_method || 'کارت خوان');
    setFormTrackingCode(parsed.tracking_code || '');
    setFormDescription(parsed.description || '');
    if (parsed.transcript && !spokenText.trim()) {
      setSpokenText(parsed.transcript);
    } else if (parsed.transcript && parsed.transcript !== spokenText.trim()) {
      setSpokenText(parsed.transcript);
    }
    setAnalysisNote(parsed.confidence_note || '');
    setHasAnalyzedResult(true);
  };

  const runAnalysis = async (opts: { text?: string; audioBlob?: Blob | null }) => {
    const textInput = (opts.text ?? spokenText).trim();
    const audioBlob = opts.audioBlob || null;

    if (!textInput && !audioBlob) {
      setAnalyzeError('ابتدا دکمه میکروفون را بزنید و صحبت کنید یا متن تراکنش را بنویسید.');
      return;
    }

    setIsAnalyzing(true);
    setAnalyzeError('');
    setSuccessToast('');

    try {
      const audioBase64 = audioBlob ? await blobToBase64(audioBlob) : undefined;
      const result = await analyzeVoiceTransaction({
        text: textInput || undefined,
        audioBase64,
        audioMimeType: audioBlob?.type || undefined,
        context: buildContext(),
      });
      setAnalysisSource(result.source);
      applyParsedToForm(result.parsed);
      if (result.notice) {
        setAnalysisNote((prev) => (prev ? `${prev} — ${result.notice}` : result.notice!));
      }
      playClickSound();
    } catch (err: any) {
      const message = err?.message || 'خطا در تحلیل تراکنش';
      setAnalyzeError(message);
    } finally {
      setIsAnalyzing(false);
    }
  };

  const runLocalOfflineFallback = () => {
    if (!spokenText.trim()) {
      setAnalyzeError('برای تحلیل آفلاین، متن یا گفتار فارسی در کادر بالا وارد کنید.');
      return;
    }
    setAnalyzeError('');
    const parsed = parsePersianTransactionLocally(spokenText, buildContext());
    setAnalysisSource('local');
    applyParsedToForm(parsed);
    playClickSound();
  };

  const startVoiceRecording = async (mode: 'replace' | 'append' = 'replace') => {
    if (isRecording || isAnalyzing) return;
    setAnalyzeError('');
    setSuccessToast('');
    playClickSound();

    const priorText = mode === 'append' ? spokenText.trim() : '';
    baseTranscriptRef.current = priorText;
    transcriptAtStopRef.current = priorText;
    if (mode === 'replace') {
      setSpokenText('');
    }

    const combineTranscript = (base: string, chunk: string): string => {
      const b = base.trim();
      const c = normalizePersianCleanText(chunk).trim();
      if (!b) return c;
      if (!c) return b;
      return `${b} ${c}`.replace(/\s+/g, ' ').trim();
    };

    // Capacitor reports the runtime platform reliably; localhost alone must not be
    // mistaken for an Android APK when the web app is being developed in a browser.
    const isNativeCapacitor = Capacitor.isNativePlatform();

    // 1. In Android APK, acquire runtime RECORD_AUDIO permission cleanly via Capacitor plugin
    // BEFORE WebView ever creates a WebChromeClient PermissionRequest.
    if (isNativeCapacitor) {
      try {
        const permRes = await NativeVoice.requestPermission();
        if (!permRes?.granted) {
          setAnalyzeError('دسترسی به میکروفون داده نشد؛ از تنظیمات گوشی مجوز میکروفون برنامه را فعال کنید.');
          return;
        }
      } catch (permErr: any) {
        setAnalyzeError(permErr?.message || 'بررسی مجوز میکروفون ناموفق بود.');
        return;
      }
    }

    // 2. Inside Android APK without a remote Gemini AI backend, Android's native RecognizerIntent
    // converts Persian speech directly to text without needing a Web Speech API or server upload.
    const hasRemoteAiServer = Boolean(String(import.meta.env.VITE_AI_API_URL || '').trim());
    if (isNativeCapacitor && (!hasRemoteAiServer || (typeof navigator !== 'undefined' && navigator.onLine === false))) {
      try {
        setIsRecording(true);
        isRecordingRef.current = true;
        const nativeRes = await NativeVoice.listenPersian();
        setIsRecording(false);
        isRecordingRef.current = false;
        if (nativeRes?.cancelled) return;
        const clean = normalizePersianCleanText(String(nativeRes?.text || ''));
        if (clean) {
          const merged = combineTranscript(priorText, clean);
          setSpokenText(merged);
          await runAnalysis({ text: merged });
        } else {
          setAnalyzeError('صدایی تشخیص داده نشد؛ لطفاً دوباره صحبت کنید یا جمله را تایپ نمایید.');
        }
        return;
      } catch (nativeErr: any) {
        setIsRecording(false);
        isRecordingRef.current = false;
        // If native speech recognition service isn't installed on this phone, fall through to browser capture / guidance.
        const nativeCode = String(nativeErr?.code || '');
        const nativeMessage = String(nativeErr?.message || '');
        const pluginUnavailable = nativeCode === 'UNIMPLEMENTED' || /not implemented/i.test(nativeMessage);
        if (!pluginUnavailable && nativeCode !== 'SPEECH_UNAVAILABLE' && !nativeMessage.includes('سرویس تشخیص گفتار')) {
          setAnalyzeError(nativeErr?.message || 'تشخیص گفتار اندروید انجام نشد؛ می‌توانید جمله را تایپ کنید.');
          return;
        }
      }
    }

    const SpeechRecClass =
      typeof window !== 'undefined'
        ? window.SpeechRecognition || window.webkitSpeechRecognition
        : null;

    const attachSpeechRecognition = () => {
      if (!SpeechRecClass) return false;
      try {
        const rec = new SpeechRecClass();
        rec.lang = 'fa-IR';
        rec.continuous = true;
        rec.interimResults = true;
        rec.maxAlternatives = 1;
        let sessionFinal = '';

        rec.onresult = (event: any) => {
          let finalized = '';
          let interim = '';
          for (let i = 0; i < event.results.length; i++) {
            const piece = event.results[i][0]?.transcript || '';
            if (event.results[i].isFinal) {
              finalized += piece + ' ';
            } else {
              interim += piece + ' ';
            }
          }
          sessionFinal = finalized.trim();
          const merged = combineTranscript(baseTranscriptRef.current, `${finalized} ${interim}`);
          if (merged) {
            transcriptAtStopRef.current = merged;
            setSpokenText(merged);
          }
        };

        rec.onerror = (ev: any) => {
          // Commit any recognized partial speech before browser stops session
          if (sessionFinal) {
            baseTranscriptRef.current = combineTranscript(baseTranscriptRef.current, sessionFinal);
            sessionFinal = '';
          }
          const code = String(ev?.error || '');
          if (code === 'not-allowed' || code === 'service-not-allowed') {
            isRecordingRef.current = false;
          }
        };

        // Keep recognition alive across pauses while user has not tapped Stop
        rec.onend = () => {
          if (sessionFinal) {
            baseTranscriptRef.current = combineTranscript(baseTranscriptRef.current, sessionFinal);
            transcriptAtStopRef.current = baseTranscriptRef.current;
            setSpokenText(baseTranscriptRef.current);
            sessionFinal = '';
          }
          if (isRecordingRef.current) {
            restartTimerRef.current = window.setTimeout(() => {
              if (isRecordingRef.current) {
                attachSpeechRecognition();
              }
            }, 120);
          }
        };

        rec.start();
        recognitionRef.current = rec;
        return true;
      } catch {
        return false;
      }
    };

    // 3. Acquire MediaRecorder stream FIRST (never concurrently with SpeechRecognition to avoid double permission prompts)
    if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined') {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        mediaStreamRef.current = stream;
        audioChunksRef.current = [];
        stopAndAnalyzeRef.current = true;

        const preferredMimes = [
          'audio/webm;codecs=opus',
          'audio/webm',
          'audio/mp4',
          'audio/ogg;codecs=opus',
        ];
        const chosenMime = preferredMimes.find((m) => MediaRecorder.isTypeSupported(m));
        const recorder = chosenMime
          ? new MediaRecorder(stream, { mimeType: chosenMime })
          : new MediaRecorder(stream);

        recorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) {
            audioChunksRef.current.push(ev.data);
          }
        };

        recorder.onstop = () => {
          const shouldAnalyze = stopAndAnalyzeRef.current;
          const mimeType = recorder.mimeType || 'audio/webm';
          const blob = audioChunksRef.current.length > 0
            ? new Blob(audioChunksRef.current, { type: mimeType })
            : null;
          const latestTranscript = transcriptAtStopRef.current || baseTranscriptRef.current;
          stopTracksOnly();
          setIsRecording(false);
          if (shouldAnalyze) {
            void runAnalysis({
              text: latestTranscript,
              // If user appended new audio onto prior text, text has the combined sentence; audio carries full context
              audioBlob: priorText ? null : blob,
            });
          }
        };

        recorder.start(250);
        mediaRecorderRef.current = recorder;
        isRecordingRef.current = true;
        setIsRecording(true);
        setRecordingSeconds(0);
        timerRef.current = window.setInterval(() => {
          setRecordingSeconds((s) => s + 1);
        }, 1000);

        // Sequentially attach live Web Speech captions now that audio permission is already settled
        attachSpeechRecognition();
        return;
      } catch (micErr: any) {
        isRecordingRef.current = true;
        const srStarted = attachSpeechRecognition();
        if (!srStarted) {
          isRecordingRef.current = false;
          setAnalyzeError(
            micErr?.name === 'NotAllowedError'
              ? 'دسترسی به میکروفون داده نشد؛ از تنظیمات مرورگر/گوشی مجوز میکروفون را فعال کنید یا متن تراکنش را تایپ نمایید.'
              : 'میکروفون در دسترس نیست؛ می‌توانید جمله خود را در کادر زیر تایپ کنید.'
          );
          stopTracksOnly();
          return;
        }
      }
    } else {
      isRecordingRef.current = true;
      attachSpeechRecognition();
    }

    // SpeechRecognition-only fallback if MediaRecorder is unavailable
    if (recognitionRef.current) {
      setIsRecording(true);
      setRecordingSeconds(0);
      timerRef.current = window.setInterval(() => {
        setRecordingSeconds((s) => s + 1);
      }, 1000);
    } else {
      isRecordingRef.current = false;
      setAnalyzeError('ضبط صوت در این دستگاه پشتیبانی نمی‌شود؛ می‌توانید جمله تراکنش را در کادر زیر بنویسید.');
    }
  };

  const stopVoiceRecording = () => {
    if (!isRecording) return;
    playClickSound();
    stopAndAnalyzeRef.current = true;
    isRecordingRef.current = false;

    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
      return;
    }

    stopTracksOnly();
    setIsRecording(false);
    void runAnalysis({ text: transcriptAtStopRef.current || spokenText });
  };

  const toggleCurrencyScale = (factor: 10 | 0.1) => {
    const raw = Number(latinDigits(formAmount).replace(/\D/g, '')) || 0;
    if (raw <= 0) return;
    const nextVal = Math.max(1, Math.round(raw * factor));
    setFormAmount(nextVal.toLocaleString('en-US'));
    playClickSound();
  };

  const selectedStudent = useMemo(
    () => scopedStudents.find((s) => Number(s.id) === Number(formStudentId)),
    [scopedStudents, formStudentId]
  );

  const matchingStudents = useMemo(() => {
    const base = formSchoolId
      ? scopedStudents.filter((s) => Number(s.school_id) === Number(formSchoolId))
      : scopedStudents;
    const pool = base.length > 0 ? base : scopedStudents;
    if (!studentPickerQuery.trim()) return pool.slice(0, 25);
    return pool.filter((s) => matchesStudentSearch(s, studentPickerQuery)).slice(0, 30);
  }, [scopedStudents, formSchoolId, studentPickerQuery]);

  const resetForNextVoice = () => {
    setSpokenText('');
    setHasAnalyzedResult(false);
    setAnalysisSource(null);
    setAnalysisNote('');
    setAnalyzeError('');
    setFormAmount('');
    setFormCategoryId('');
    setFormJalaliDate(formKind === 'tuition' ? '' : todayJalali());
    setDateWasExplicit(false);
    setFormTrackingCode('');
    setFormDescription('');
    setFormAttachment('');
    setFormStudentId(undefined);
    setStudentPickerQuery('');
    setFormSayadId('');
    setSubmitError('');
  };

  const cleanTrackingDigits = latinDigits(formTrackingCode).replace(/\D/g, '');
  const cleanSayadDigits = latinDigits(formSayadId).replace(/\D/g, '');
  const isTrackingRequired =
    formKind === 'expense' ||
    (formKind === 'tuition' && formPaymentMethod !== 'پول نقد' && !(formPaymentMethod === 'چک' && cleanSayadDigits.length === 16));

  const handleSaveTransaction = (andContinue: boolean) => {
    setSubmitError('');
    setSuccessToast('');

    const amt = Number(latinDigits(formAmount).replace(/[,٬]/g, '').trim());
    if (!Number.isFinite(amt) || amt <= 0) {
      setSubmitError('مبلغ معتبر به ریال وارد کنید.');
      return;
    }

    if (!formJalaliDate.trim()) {
      setSubmitError('انتخاب یا بیان تاریخ دقیق تراکنش الزامی است.');
      return;
    }

    let isoDate: string;
    try {
      isoDate = jalaliToIso(formJalaliDate);
    } catch (err: any) {
      setSubmitError(err?.message || 'تاریخ شمسی معتبر نیست.');
      return;
    }

    if (!formAttachment) {
      setSubmitError('آپلود تصویر فاکتور / رسید پرداخت برای ثبت نهایی الزامی است.');
      return;
    }

    if (formKind === 'expense') {
      if (!formCategoryId) {
        setSubmitError('لطفاً سرفصل هزینه را انتخاب کنید.');
        return;
      }
      if (!cleanTrackingDigits) {
        setSubmitError('شماره پیگیری فاکتور یا واریز الزامی است.');
        return;
      }
      if (formPaymentSource === 'petty_cash' && !activePettyCard) {
        setSubmitError(
          'کارت تن‌خواهی برای این مرکز ثبت نشده است؛ روش پرداخت را به «حساب شخصی مدیر» یا «حساب بانکی مدرسه» تغییر دهید.'
        );
        return;
      }

      const expenseDup = findDuplicateReference(transactions, { kind: 'هزینه', amount: amt, date: isoDate, tracking_code: cleanTrackingDigits });
      if (expenseDup) {
        setSubmitError(duplicateReferenceMessage(expenseDup));
        return;
      }
      addExpense({
        category_id: formCategoryId,
        amount: amt,
        date: isoDate,
        tracking_code: cleanTrackingDigits,
        payment_source: formPaymentSource,
        petty_cash_card: formPaymentSource === 'petty_cash' ? activePettyCard : undefined,
        comment: formDescription.trim() || 'هزینه ثبت‌شده با دستیار صوتی',
        school_id: formSchoolId,
        attachment_url: formAttachment,
      });

      playSuccessSound();
      if (andContinue) {
        resetForNextVoice();
        setSuccessToast(`هزینه ${formatRial(amt)} ریال ثبت شد. آماده ثبت مورد بعدی هستید.`);
      } else {
        onClose();
      }
      return;
    }

    // Tuition payment
    if (!selectedStudent) {
      setSubmitError('لطفاً دانش‌آموز مربوط به شهریه را از فهرست انتخاب کنید.');
      return;
    }

    const tuitionDup = findDuplicateReference(transactions, {
      kind: 'شهریه',
      amount: amt,
      date: isoDate,
      tracking_code: formPaymentMethod === 'چک' ? cleanSayadDigits || cleanTrackingDigits : cleanTrackingDigits,
    });
    if (tuitionDup) {
      setSubmitError(duplicateReferenceMessage(tuitionDup));
      return;
    }

    if (formPaymentMethod === 'چک') {
      if (cleanSayadDigits && cleanSayadDigits.length !== 16) {
        setSubmitError('شناسه صیادی چک در صورت ورود باید ۱۶ رقم باشد.');
        return;
      }
      if (!cleanSayadDigits && !cleanTrackingDigits) {
        setSubmitError('وارد کردن شناسه صیادی ۱۶ رقمی یا شماره پیگیری چک الزامی است.');
        return;
      }
      let dueIso = isoDate;
      try {
        dueIso = jalaliToIso(formChequeDueDate);
      } catch (err: any) {
        setSubmitError(err?.message || 'تاریخ سررسید چک معتبر نیست.');
        return;
      }
      addTuitionPayment({
        student_id: selectedStudent.id,
        amount: amt,
        date: isoDate,
        description: formDescription.trim() || `پرداخت شهریه ${selectedStudent.name} با چک`,
        payment_method: 'چک',
        tracking_code: cleanSayadDigits || cleanTrackingDigits,
        school_id: selectedStudent.school_id || formSchoolId,
        attachment_url: formAttachment,
        cheque_data: {
          sayad_id: cleanSayadDigits || undefined,
          due_date: dueIso,
          in_favor_school: isSenior,
          bank_name: formChequeBank.trim() || 'بانک ملی ایران',
          cheque_type: cleanSayadDigits ? 'sayad' : 'non_sayad',
        },
      });
    } else {
      if (formPaymentMethod !== 'پول نقد' && !cleanTrackingDigits) {
        setSubmitError('وارد کردن شماره پیگیری برای ثبت شهریه الزامی است.');
        return;
      }
      addTuitionPayment({
        student_id: selectedStudent.id,
        amount: amt,
        date: isoDate,
        description: formDescription.trim() || `پرداخت شهریه ${selectedStudent.name}`,
        payment_method: formPaymentMethod,
        tracking_code: cleanTrackingDigits,
        school_id: selectedStudent.school_id || formSchoolId,
        attachment_url: formAttachment,
      });
    }

    playSuccessSound();
    if (andContinue) {
      resetForNextVoice();
      setSuccessToast(`شهریه ${selectedStudent.name} به مبلغ ${formatRial(amt)} ریال ثبت شد.`);
    } else {
      onClose();
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-xs p-0 sm:p-4"
      onClick={onClose}
      dir="rtl"
    >
      <div
        className="bg-[#f8f5f9] sm:rounded-3xl rounded-t-3xl w-full max-w-2xl max-h-[94vh] flex flex-col shadow-2xl border border-[#e5dde8] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div
          className="px-5 py-4 text-white flex items-center justify-between shrink-0"
          style={{ background: `linear-gradient(135deg, ${accentColor} 0%, #341648 100%)` }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-white/15 border border-white/25 flex items-center justify-center shrink-0">
              <Mic className="w-5 h-5 text-amber-200" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-black">
                ثبت صوتی هوشمند تراکنش
              </h2>
              <p className="text-[11px] text-purple-100/90 truncate mt-0.5">
                اول عکس فیش را ارسال کنید یا صوتی بگویید ← فیلدها خودکار پر می‌شود
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition-colors"
            aria-label="بستن"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="p-4 sm:p-5 overflow-y-auto space-y-4">
          {successToast && (
            <div className="p-3 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-bold flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{successToast}</span>
            </div>
          )}

          {/* FIRST Option: Receipt Photo Upload & AI Analysis */}
          <section className="bg-white rounded-3xl border border-[#e5dde8] p-4 shadow-2xs space-y-2">
            <ReceiptImageUploader
              label={formKind === 'tuition' ? 'تصویر فیش واریزی / رسید شهریه' : 'تصویر فاکتور / رسید پرداخت'}
              value={formAttachment}
              onChange={setFormAttachment}
              required={true}
              helperText="ابتدا عکس رسید را ارسال کنید تا مبلغ، تاریخ، کد پیگیری و روش پرداخت به‌صورت خودکار پر شوند."
              recheckScan={(scan) =>
                planReceiptFill(
                  { amount: formAmount, date: formJalaliDate, tracking: formTrackingCode, method: formKind === 'tuition' ? formPaymentMethod : undefined },
                  scan,
                  todayJalali(),
                  { canSetMethod: formKind === 'tuition' },
                ).warnings
              }
              onScanResult={formKind === 'tuition' && formPaymentMethod === 'چک' ? undefined : (scan) => {
                const isTuition = formKind === 'tuition';
                const plan = planReceiptFill(
                  { amount: formAmount, date: formJalaliDate, tracking: formTrackingCode, method: isTuition ? formPaymentMethod : undefined },
                  scan,
                  todayJalali(),
                  { canSetMethod: isTuition },
                );
                if (plan.fill.amount) setFormAmount(plan.fill.amount);
                if (plan.fill.date) {
                  setFormJalaliDate(plan.fill.date);
                  setDateWasExplicit(true);
                }
                if (plan.fill.tracking) setFormTrackingCode(plan.fill.tracking);
                if (plan.fill.method === 'کارت خوان' || plan.fill.method === 'کارت به کارت') setFormPaymentMethod(plan.fill.method);
                if (plan.filled.length > 0) setHasAnalyzedResult(true);
                return { filled: plan.filled, warnings: plan.warnings };
              }}
            />
          </section>

          {/* Voice Capture & Transcript Card */}
          <section className="bg-white rounded-3xl border border-[#e5dde8] p-4 shadow-2xs space-y-3">
            <div className="flex flex-col sm:flex-row items-stretch sm:items-start gap-3.5">
              {/* Primary & Append Mic Controls */}
              <div className="flex flex-col gap-2 w-full sm:w-auto sm:min-w-[182px]">
                <button
                  type="button"
                  onClick={isRecording ? stopVoiceRecording : () => void startVoiceRecording('replace')}
                  disabled={isAnalyzing}
                  className={`relative w-full px-4 py-3.5 rounded-2xl font-black text-xs sm:text-sm flex items-center justify-center gap-2 shadow-md transition-all active:scale-95 disabled:opacity-60 ${
                    isRecording
                      ? 'bg-rose-600 hover:bg-rose-700 text-white ring-4 ring-rose-300/50 animate-pulse'
                      : 'text-white hover:brightness-110'
                  }`}
                  style={!isRecording ? { backgroundColor: accentColor } : undefined}
                >
                  {isAnalyzing ? (
                    <>
                      <Loader2 className="w-5 h-5 animate-spin" />
                      <span>در حال تحلیل هوشمند...</span>
                    </>
                  ) : isRecording ? (
                    <>
                      <Square className="w-4 h-4 fill-white" />
                      <span>توقف و تحلیل ({toPersianDigits(recordingSeconds)} ثانیه)</span>
                    </>
                  ) : (
                    <>
                      <Mic className="w-5 h-5 text-amber-200" />
                      <span>{spokenText.trim() ? 'گفتار از نو' : 'شروع گفتار صوتی'}</span>
                    </>
                  )}
                </button>

                {!isRecording && spokenText.trim().length > 0 && (
                  <button
                    type="button"
                    onClick={() => void startVoiceRecording('append')}
                    disabled={isAnalyzing}
                    className="w-full px-3 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 font-bold text-xs flex items-center justify-center gap-1.5 transition-colors disabled:opacity-60"
                  >
                    <Mic className="w-3.5 h-3.5 text-amber-700" />
                    <span>ادامه گفتار (افزودن کد/تاریخ)</span>
                  </button>
                )}
              </div>

              <div className="flex-1 w-full space-y-1.5">
                <div className="flex items-center justify-between text-[11px] font-bold text-[#341648]">
                  <span>متن گفتار (اگر جمله طولانی بود، ادامه گفتار بزنید)</span>
                  <button
                    type="button"
                    onClick={() => void runAnalysis({ text: spokenText })}
                    disabled={isAnalyzing || isRecording || !spokenText.trim()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-purple-50 hover:bg-purple-100 text-[#62205f] border border-purple-200 disabled:opacity-50"
                  >
                    <Wand2 className="w-3.5 h-3.5" />
                    <span>تحلیل متن</span>
                  </button>
                </div>
                <textarea
                  rows={3}
                  value={spokenText}
                  onChange={(e) => setSpokenText(e.target.value)}
                  placeholder="مثلاً: امروز دویست هزار تومان بابت خرید ماژیک از کارت تن‌خواه، کد پیگیری ۴۸۲۹۱۰۱۲۳۴۵۶"
                  className="w-full rounded-2xl border border-[#e5dde8] bg-[#fcfaff] px-3.5 py-2.5 text-xs sm:text-sm text-[#341648] focus:border-[#62205f] focus:outline-hidden resize-none leading-6"
                />
              </div>
            </div>

            {/* Quick Voice Example Chips */}
            <div className="space-y-1.5">
              <div className="text-[10px] font-bold text-gray-500">نمونه جملات قابل گفتن (برای آزمایش کلیک کنید):</div>
              <div className="flex flex-wrap gap-1.5">
                {EXAMPLE_SENTENCES.map((sample, idx) => (
                  <button
                    key={idx}
                    type="button"
                    disabled={isAnalyzing || isRecording}
                    onClick={() => {
                      setSpokenText(sample);
                      void runAnalysis({ text: sample });
                    }}
                    className="text-[10px] sm:text-[11px] px-2.5 py-1.5 rounded-xl bg-[#fcfaff] hover:bg-purple-50 text-[#341648] border border-[#e5dde8] hover:border-purple-300 transition-colors text-right"
                  >
                    «{sample}»
                  </button>
                ))}
              </div>
            </div>

            {analyzeError && (
              <div className="rounded-2xl bg-rose-50 border border-rose-200 p-3 text-xs text-rose-800 space-y-2">
                <div className="flex items-start gap-2 font-bold">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <span>{analyzeError}</span>
                </div>
                {spokenText.trim() && (
                  <button
                    type="button"
                    onClick={runLocalOfflineFallback}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white hover:bg-rose-100 border border-rose-300 text-rose-900 font-bold text-[11px]"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>ادامه با پردازشگر فارسی درون‌دستگاه (آفلاین)</span>
                  </button>
                )}
              </div>
            )}
          </section>

          {/* Editable Pre-populated Review Form */}
          <section className="bg-white rounded-3xl border border-[#e5dde8] p-4 shadow-2xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#f2eaf3]">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#62205f]" />
                <h3 className="text-xs sm:text-sm font-black text-[#341648]">
                  پیش‌نمایش و ویرایش فیلدهای تراکنش
                </h3>
              </div>
              {hasAnalyzedResult && analysisSource && (
                <span
                  className={`text-[10px] font-bold px-2.5 py-1 rounded-full ${
                    analysisSource === 'gemini'
                      ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                      : 'bg-amber-50 text-amber-800 border border-amber-200'
                  }`}
                >
                  {analysisSource === 'gemini' ? 'تحلیل با هوش مصنوعی' : 'تحلیل فارسی آفلاین'}
                </span>
              )}
            </div>

            {analysisNote && (
              <div className="text-[11px] font-semibold text-purple-900 bg-purple-50 border border-purple-200 rounded-2xl px-3 py-2">
                {analysisNote}
              </div>
            )}

            {/* Transaction Kind Switch */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setFormKind('expense');
                  if (!formJalaliDate.trim()) setFormJalaliDate(todayJalali());
                }}
                className={`py-2.5 px-3 rounded-2xl border text-xs font-black flex items-center justify-center gap-1.5 transition-all ${
                  formKind === 'expense'
                    ? 'bg-[#62205f] text-white border-[#62205f] shadow-xs'
                    : 'bg-[#fcfaff] text-[#341648] border-[#e5dde8] hover:border-purple-300'
                }`}
              >
                <Wallet className="w-4 h-4" />
                <span>ثبت هزینه مدرسه</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setFormKind('tuition');
                  if (!dateWasExplicit) setFormJalaliDate('');
                }}
                className={`py-2.5 px-3 rounded-2xl border text-xs font-black flex items-center justify-center gap-1.5 transition-all ${
                  formKind === 'tuition'
                    ? 'bg-emerald-700 text-white border-emerald-700 shadow-xs'
                    : 'bg-[#fcfaff] text-[#341648] border-[#e5dde8] hover:border-emerald-300'
                }`}
              >
                <CreditCard className="w-4 h-4" />
                <span>دریافت شهریه دانش‌آموز</span>
              </button>
            </div>

            {/* School + Category or Student */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-[#341648] mb-1">مدرسه / مرکز</label>
                {accessibleSchools.length > 1 ? (
                  <SchoolSelect
                    schools={accessibleSchools}
                    value={formSchoolId}
                    onChange={(val) => setFormSchoolId(Number(val))}
                    className="w-full rounded-xl border border-[#e5dde8] bg-[#fcfaff] px-3 py-2.5 text-xs font-bold text-[#341648]"
                  />
                ) : (
                  <div className="rounded-xl border border-[#e5dde8] bg-gray-50 px-3 py-2.5 text-xs font-bold text-[#341648]">
                    {accessibleSchools[0]?.name || currentUser?.school_name || 'مدرسه'}
                  </div>
                )}
              </div>

              {formKind === 'expense' ? (
                <div>
                  <label className="block text-xs font-bold text-[#341648] mb-1">سرفصل هزینه</label>
                  <select
                    value={formCategoryId}
                    onChange={(e) => setFormCategoryId(e.target.value)}
                    className="w-full rounded-xl border border-[#e5dde8] bg-[#fcfaff] px-3 py-2.5 text-xs font-bold text-[#341648]"
                  >
                    <option value="">— انتخاب سرفصل هزینه —</option>
                    {activeCategories.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.name}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-bold text-[#341648] mb-1">
                    دانش‌آموز <span className="text-rose-500">*</span>
                  </label>
                  {selectedStudent ? (
                    <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-300 bg-emerald-50/70 px-3 py-2 text-xs">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <UserIcon className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                        <span className="font-bold text-emerald-950 truncate">{selectedStudent.name}</span>
                        <span className="text-[10px] text-emerald-700 shrink-0">({selectedStudent.grade})</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setFormStudentId(undefined)}
                        className="text-[10px] font-bold text-rose-700 hover:underline shrink-0"
                      >
                        تغییر
                      </button>
                    </div>
                  ) : (
                    <div className="relative">
                      <div className="flex items-center gap-1.5 rounded-xl border border-[#e5dde8] bg-[#fcfaff] px-2.5 py-2">
                        <Search className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                        <input
                          type="text"
                          value={studentPickerQuery}
                          onChange={(e) => setStudentPickerQuery(e.target.value)}
                          placeholder="جستجوی نام یا کد ملی دانش‌آموز..."
                          className="w-full bg-transparent text-xs text-[#341648] outline-hidden"
                        />
                      </div>
                      {matchingStudents.length > 0 && (
                        <div className="mt-1.5 max-h-36 overflow-y-auto rounded-xl border border-[#e5dde8] divide-y divide-gray-100 bg-white">
                          {matchingStudents.map((st) => (
                            <button
                              key={st.id}
                              type="button"
                              onClick={() => {
                                setFormStudentId(st.id);
                                setFormSchoolId(st.school_id);
                                setStudentPickerQuery('');
                              }}
                              className="w-full text-right px-3 py-2 text-xs hover:bg-purple-50 flex items-center justify-between gap-2"
                            >
                              <span className="font-bold text-[#341648]">{st.name}</span>
                              <span className="text-[10px] text-gray-500">پایه {st.grade}</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Amount + Date */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-[#341648] mb-1">
                  مبلغ به ریال <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  dir="ltr"
                  value={formAmount}
                  onChange={(e) => handleAmountInputChange(e, setFormAmount)}
                  placeholder="مثلا 2,500,000"
                  className="w-full rounded-xl border border-[#e5dde8] bg-[#fcfaff] px-3.5 py-2.5 text-sm font-mono font-black text-[#341648]"
                />
                {formAmount && (
                  <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1.5">
                    <span className="text-[11px] font-bold text-emerald-700">
                      معادل {amountInTomanWords(formAmount)}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => toggleCurrencyScale(10)}
                        className="px-2 py-0.5 rounded-lg bg-purple-50 hover:bg-purple-100 text-[#62205f] border border-purple-200 text-[10px] font-bold"
                        title="ضرب در ۱۰ (تبدیل تومان به ریال)"
                      >
                        ×۱۰ (تومان←ریال)
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleCurrencyScale(0.1)}
                        className="px-2 py-0.5 rounded-lg bg-gray-100 hover:bg-gray-200 text-gray-700 border border-gray-200 text-[10px] font-bold"
                        title="تقسیم بر ۱۰ (اگر مبلغ به ریال گفته شده)"
                      >
                        ÷۱۰ (ریال خام)
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <div>
                <JalaliDatePicker
                  label={formKind === 'tuition' ? 'تاریخ واریز شهریه' : 'تاریخ سند'}
                  value={formJalaliDate}
                  onChange={(val) => {
                    setFormJalaliDate(val);
                    setDateWasExplicit(Boolean(val.trim()));
                  }}
                  required={true}
                />
                {!formJalaliDate.trim() && (
                  <p className="mt-1 text-[10px] font-bold text-rose-700">
                    تاریخ در گفتار مشخص نشد؛ تاریخ دقیق را انتخاب کنید.
                  </p>
                )}
              </div>
            </div>

            {/* Payment Source (Expense) OR Payment Method (Tuition) */}
            {formKind === 'expense' ? (
              <div className="space-y-2">
                <label className="block text-xs font-bold text-[#341648]">محل پرداخت هزینه</label>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { id: 'petty_cash' as const, label: 'کارت تن‌خواه', icon: CreditCard },
                    { id: 'own' as const, label: 'حساب شخصی مدیر', icon: Wallet },
                    { id: 'bank' as const, label: 'حساب بانکی مدرسه', icon: Landmark },
                  ].map((src) => {
                    const Icon = src.icon;
                    const active = formPaymentSource === src.id;
                    return (
                      <button
                        key={src.id}
                        type="button"
                        onClick={() => setFormPaymentSource(src.id)}
                        className={`p-2.5 rounded-xl border text-[11px] font-bold flex flex-col items-center justify-center gap-1 transition-all ${
                          active
                            ? 'bg-purple-50 border-[#62205f] text-[#62205f]'
                            : 'bg-[#fcfaff] border-[#e5dde8] text-gray-700 hover:border-purple-200'
                        }`}
                      >
                        <Icon className="w-4 h-4" />
                        <span>{src.label}</span>
                      </button>
                    );
                  })}
                </div>
                {formPaymentSource === 'petty_cash' && (
                  <div className="text-[11px] rounded-xl px-3 py-2 bg-[#fcfaff] border border-[#e5dde8] flex flex-wrap items-center justify-between gap-2">
                    {resolvedPettyCards.length > 0 ? (
                      <>
                        <span className="font-bold text-gray-700">کارت تن‌خواه متصل:</span>
                        {resolvedPettyCards.length > 1 ? (
                          <select
                            value={activePettyCard}
                            onChange={(e) => setSelectedPettyCard(e.target.value)}
                            className="font-mono text-xs font-bold border border-gray-200 rounded-lg px-2 py-1 bg-white"
                            dir="ltr"
                          >
                            {resolvedPettyCards.map((c) => (
                              <option key={c} value={c}>
                                {c.replace(/(.{4})(?=.)/g, '$1-')}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className="font-mono font-bold text-[#341648]" dir="ltr">
                            {activePettyCard.replace(/(.{4})(?=.)/g, '$1-')}
                          </span>
                        )}
                      </>
                    ) : (
                      <span className="text-rose-700 font-bold">
                        کارت تن‌خواهی برای این مرکز یافت نشد؛ برای پرداخت با هزینه شخصی «حساب شخصی مدیر» را انتخاب کنید.
                      </span>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-2.5">
                <label className="block text-xs font-bold text-[#341648]">روش دریافت شهریه</label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {TUITION_METHODS.map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setFormPaymentMethod(m)}
                      className={`py-2 px-2.5 rounded-xl border text-xs font-bold transition-all ${
                        formPaymentMethod === m
                          ? 'bg-emerald-50 border-emerald-600 text-emerald-900'
                          : 'bg-[#fcfaff] border-[#e5dde8] text-gray-700'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>

                {formPaymentMethod === 'چک' && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 p-3 rounded-2xl bg-amber-50/70 border border-amber-200">
                    <div>
                      <label className="block text-[11px] font-bold text-[#341648] mb-1">شناسه صیادی (اختیاری)</label>
                      <input
                        type="text"
                        inputMode="numeric"
                        dir="ltr"
                        maxLength={16}
                        value={formSayadId}
                        onChange={(e) => setFormSayadId(latinDigits(e.target.value).replace(/\D/g, ''))}
                        placeholder="۱۶ رقم صیادی"
                        className="w-full rounded-xl border border-amber-200 bg-white px-2.5 py-2 text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-[#341648] mb-1">بانک صادرکننده</label>
                      <input
                        type="text"
                        value={formChequeBank}
                        onChange={(e) => setFormChequeBank(e.target.value)}
                        className="w-full rounded-xl border border-amber-200 bg-white px-2.5 py-2 text-xs"
                      />
                    </div>
                    <div>
                      <JalaliDatePicker
                        label="تاریخ سررسید چک"
                        value={formChequeDueDate}
                        onChange={setFormChequeDueDate}
                      />
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Tracking Code & Description */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="flex items-center justify-between text-xs font-bold text-[#341648] mb-1">
                  <span>
                    شماره پیگیری {isTrackingRequired ? <span className="text-rose-500">*</span> : '(اختیاری)'}
                  </span>
                  {cleanTrackingDigits.length > 0 && (
                    <span className="text-[10px] font-semibold text-gray-500 tabular-nums">
                      {toPersianDigits(cleanTrackingDigits.length)} رقم
                    </span>
                  )}
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  dir="ltr"
                  maxLength={28}
                  value={formTrackingCode}
                  onChange={(e) => setFormTrackingCode(latinDigits(e.target.value).replace(/\D/g, ''))}
                  placeholder="مثلا 482910123456"
                  className={`w-full rounded-xl border bg-[#fcfaff] px-3 py-2.5 text-xs font-mono ${
                    isTrackingRequired && !cleanTrackingDigits
                      ? 'border-rose-300 bg-rose-50/40'
                      : 'border-[#e5dde8]'
                  }`}
                />
                {isTrackingRequired && !cleanTrackingDigits && (
                  <p className="mt-1 text-[10px] font-bold text-rose-700">
                    شماره پیگیری الزامی است.
                  </p>
                )}
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-[#341648] mb-1">شرح سند</label>
                <input
                  type="text"
                  value={formDescription}
                  onChange={(e) => setFormDescription(e.target.value)}
                  placeholder="توضیحات مختصر سند"
                  className="w-full rounded-xl border border-[#e5dde8] bg-[#fcfaff] px-3 py-2.5 text-xs font-medium text-[#341648]"
                />
              </div>
            </div>

            {submitError && (
              <div className="p-3 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>{submitError}</span>
              </div>
            )}
          </section>
        </div>

        {/* Sticky Footer Save Buttons */}
        <div className="px-5 py-3.5 bg-white border-t border-[#e5dde8] flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => handleSaveTransaction(false)}
            className="flex-1 py-3 px-4 rounded-2xl text-white font-black text-xs sm:text-sm shadow-md active:scale-95 transition-all flex items-center justify-center gap-2"
            style={{ backgroundColor: accentColor }}
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>تأیید و ثبت نهایی تراکنش</span>
          </button>

          <button
            type="button"
            onClick={() => handleSaveTransaction(true)}
            className="py-3 px-4 rounded-2xl bg-purple-50 hover:bg-purple-100 text-[#62205f] border border-purple-200 font-bold text-xs active:scale-95 transition-all flex items-center justify-center gap-1.5"
          >
            <Mic className="w-4 h-4" />
            <span>ثبت و مورد بعدی</span>
          </button>
        </div>
      </div>
    </div>
  );
};

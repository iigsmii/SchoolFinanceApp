import {
  TUTORIAL_CHAPTERS,
  TOTAL_TUTORIAL_DURATION_SEC,
  clamp01,
  easeOutCubic,
  getActiveCueText,
  progressBetween,
  sliceTypedText,
  type TutorialChapter,
} from './tutorialData';
import appLogo from '../../assets/images/quran_school_finance_logo_1792312844966.jpg';

export type TutorialVoiceId = 'Charon' | 'Kore';

export interface ExportTutorialOptions {
  includeVoice?: boolean;
  voice?: TutorialVoiceId;
  authToken?: string;
  cachedAudioBlobs?: Map<string, Blob>;
  onProgress: (fraction: number, label: string) => void;
  signal?: AbortSignal;
}

const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const toFa = (n: number | string) =>
  String(n).replace(/\d/g, (d) => PERSIAN_DIGITS[Number(d)]);

function pickSupportedVideoMime(hasAudio: boolean): string | null {
  if (typeof MediaRecorder === 'undefined') return null;
  const candidates = hasAudio
    ? [
        'video/webm;codecs=vp9,opus',
        'video/webm;codecs=vp8,opus',
        'video/webm',
      ]
    : ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return null;
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawRtlText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  align: CanvasTextAlign = 'right',
  maxWidth?: number
) {
  ctx.save();
  (ctx as CanvasRenderingContext2D & { direction?: string }).direction = 'rtl';
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  if (maxWidth) ctx.fillText(text, x, y, maxWidth);
  else ctx.fillText(text, x, y);
  ctx.restore();
}

function drawLtrText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  align: CanvasTextAlign = 'left',
  maxWidth?: number
) {
  ctx.save();
  (ctx as CanvasRenderingContext2D & { direction?: string }).direction = 'ltr';
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  if (maxWidth) ctx.fillText(text, x, y, maxWidth);
  else ctx.fillText(text, x, y);
  ctx.restore();
}

function drawWrappedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  centerY: number,
  maxWidth: number,
  lineHeight: number,
  align: CanvasTextAlign = 'center'
) {
  const words = text.split(' ');
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && current) {
      lines.push(current);
      current = word;
    } else {
      current = test;
    }
  }
  if (current) lines.push(current);
  const startY = centerY - ((lines.length - 1) * lineHeight) / 2;
  lines.forEach((line, idx) => {
    drawRtlText(ctx, line, x, startY + idx * lineHeight, align, maxWidth);
  });
}

function drawShamseh(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  angleRad: number,
  alpha: number
) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angleRad);
  ctx.strokeStyle = `rgba(212, 166, 74, ${alpha})`;
  ctx.lineWidth = 2;
  ctx.strokeRect(-size / 2, -size / 2, size, size);
  ctx.rotate(Math.PI / 4);
  ctx.strokeRect(-size / 2, -size / 2, size, size);
  ctx.beginPath();
  ctx.arc(0, 0, size * 0.28, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

function drawApkField(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  label: string,
  value: string,
  active: boolean,
  ltr = false
) {
  ctx.fillStyle = '#64748b';
  ctx.font = '700 11px Vazirmatn, sans-serif';
  drawRtlText(ctx, label, x + w, y - 9, 'right');

  roundRect(ctx, x, y, w, h, 9);
  ctx.fillStyle = active ? '#fcf7fc' : '#ffffff';
  ctx.fill();
  ctx.strokeStyle = active ? '#62205f' : '#dfd7e4';
  ctx.lineWidth = active ? 2 : 1.2;
  ctx.stroke();

  ctx.fillStyle = '#1e293b';
  ctx.font = ltr ? '700 12.5px monospace' : '700 12.5px Vazirmatn, sans-serif';
  if (ltr) {
    drawLtrText(ctx, value || '—', x + 10, y + h / 2, 'left', w - 20);
  } else {
    drawRtlText(ctx, value || '—', x + w - 10, y + h / 2, 'right', w - 20);
  }
}

function drawApkHeader(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  sw: number,
  title: string,
  subtitle: string,
  color: string,
  logoImg: HTMLImageElement | null
) {
  ctx.fillStyle = color;
  ctx.fillRect(sx, sy, sw, 52);

  ctx.fillStyle = '#ffffff';
  ctx.font = '800 13.5px Vazirmatn, sans-serif';
  drawRtlText(ctx, title, sx + sw - 14, sy + 20, 'right', sw - 70);

  ctx.fillStyle = 'rgba(255,255,255,0.82)';
  ctx.font = '500 10.5px Vazirmatn, sans-serif';
  drawRtlText(ctx, subtitle, sx + sw - 14, sy + 37, 'right', sw - 70);

  if (logoImg && logoImg.complete && logoImg.naturalWidth > 0) {
    ctx.save();
    roundRect(ctx, sx + 12, sy + 11, 30, 30, 8);
    ctx.clip();
    ctx.drawImage(logoImg, sx + 12, sy + 11, 30, 30);
    ctx.restore();
  }
}

function drawApkButton(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  label: string,
  color: string
) {
  roundRect(ctx, x, y, w, h, 10);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 13px Vazirmatn, sans-serif';
  drawRtlText(ctx, label, x + w / 2, y + h / 2, 'center', w - 16);
}

function renderPhoneScreen(
  ctx: CanvasRenderingContext2D,
  chapter: TutorialChapter,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  t: number,
  logoImg: HTMLImageElement | null
) {
  // Base APK background
  ctx.fillStyle = '#f8f5f9';
  ctx.fillRect(sx, sy, sw, sh);

  const p = sx + 14;
  const cw = sw - 28;

  if (chapter.id === 'intro') {
    drawShamseh(ctx, sx + 30, sy + 35, 110, t * 0.2, 0.25);
    if (logoImg && logoImg.complete && logoImg.naturalWidth > 0) {
      ctx.save();
      roundRect(ctx, sx + sw - 62, sy + 20, 46, 46, 12);
      ctx.clip();
      ctx.drawImage(logoImg, sx + sw - 62, sy + 20, 46, 46);
      ctx.restore();
    }
    ctx.fillStyle = '#341648';
    ctx.font = '800 13px Vazirmatn, sans-serif';
    drawRtlText(ctx, 'مدرسة القرآن الکریم شهرضا', sx + sw - 72, sy + 35, 'right');
    ctx.fillStyle = '#64748b';
    ctx.font = '500 10.5px Vazirmatn, sans-serif';
    drawRtlText(ctx, 'نسخه موبایل APK · آموزش ۱۱ گام', sx + sw - 72, sy + 53, 'right');

    const items = [
      'ورود امن و داشبورد',
      'دانش‌آموزان و اکسل',
      'بدهی تکی و گروهی',
      'هزینه و اسکن رسید',
      'پرداخت و چک صیادی',
      'حسابگو صوتی هوشمند',
      'اقدام بانکی و تطبیق',
      'پیامک، گزارش و ابر',
    ];
    const activeIdx = Math.floor((t / Math.max(1, chapter.durationSec - 0.5)) * items.length) % items.length;
    items.forEach((lbl, i) => {
      const ry = sy + 88 + i * 44;
      roundRect(ctx, p, ry, cw, 36, 9);
      ctx.fillStyle = i === activeIdx ? '#62205f' : i < activeIdx ? '#ecfdf5' : '#ffffff';
      ctx.fill();
      ctx.strokeStyle = i === activeIdx ? '#62205f' : i < activeIdx ? '#a7f3d0' : '#e5dde8';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.fillStyle = i === activeIdx ? '#ffffff' : i < activeIdx ? '#065f46' : '#475569';
      ctx.font = '700 12px Vazirmatn, sans-serif';
      drawRtlText(ctx, `${toFa(i + 1)}. ${lbl}`, p + cw - 12, ry + 18, 'right');
    });
  } else if (chapter.id === 'login') {
    drawShamseh(ctx, sx + sw / 2, sy + 100, 145, t * 0.25, 0.35);
    if (logoImg && logoImg.complete && logoImg.naturalWidth > 0) {
      ctx.save();
      roundRect(ctx, sx + sw / 2 - 32, sy + 64, 64, 64, 16);
      ctx.clip();
      ctx.drawImage(logoImg, sx + sw / 2 - 32, sy + 64, 64, 64);
      ctx.restore();
    }
    ctx.fillStyle = '#341648';
    ctx.font = '700 18px Amiri, Vazirmatn, serif';
    drawRtlText(ctx, 'مدرسة القرآن الکریم شهرضا', sx + sw / 2, sy + 150, 'center');

    roundRect(ctx, p, sy + 178, cw, 232, 16);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.strokeStyle = '#e5dde8';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    drawApkField(ctx, p + 14, sy + 214, cw - 28, 36, 'نام کاربری', sliceTypedText('modir_noor', progressBetween(t, 1.5, 4.2)), t < 4.5, true);
    drawApkField(ctx, p + 14, sy + 280, cw - 28, 36, 'رمز عبور', sliceTypedText('••••••••', progressBetween(t, 4.5, 6.5)), t >= 4.5 && t < 7.0, true);
    const ok = t >= 9.6;
    drawApkButton(ctx, p + 14, sy + 332, cw - 28, 38, ok ? '✓ ورود موفق' : 'ورود به سامانه', ok ? '#059669' : '#62205f');
    roundRect(ctx, p + 14, sy + 378, cw - 28, 24, 7);
    ctx.fillStyle = '#f8fafc';
    ctx.fill();
    ctx.fillStyle = '#62205f';
    ctx.font = '700 11px Vazirmatn, sans-serif';
    drawRtlText(ctx, 'ورود با اثر انگشت', sx + sw / 2, sy + 390, 'center');
  } else if (chapter.id === 'dashboard') {
    const grad = ctx.createLinearGradient(sx, sy, sx, sy + 150);
    grad.addColorStop(0, '#4f1d56');
    grad.addColorStop(1, '#62205f');
    ctx.fillStyle = grad;
    ctx.fillRect(sx, sy, sw, 148);

    ctx.fillStyle = '#ffffff';
    ctx.font = '800 13.5px Vazirmatn, sans-serif';
    drawRtlText(ctx, 'دبستان دخترانه نور', sx + sw - 16, sy + 26, 'right');

    roundRect(ctx, p, sy + 48, cw, 86, 12);
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.fill();
    ctx.fillStyle = '#fde68a';
    ctx.font = '700 11px Vazirmatn, sans-serif';
    drawRtlText(ctx, 'تراز کل مجموعه مدارس', p + cw - 12, sy + 68, 'right');
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 15px Vazirmatn, sans-serif';
    drawRtlText(ctx, '۴۸۲٬۵۰۰٬۰۰۰ ریال', p + 12, sy + 68, 'left');
    ctx.font = '600 10.5px Vazirmatn, sans-serif';
    drawRtlText(ctx, 'وصولی: ۶۴۰ م   مطالبات: ۲۱۵ م', p + cw - 12, sy + 100, 'right');
    drawRtlText(ctx, 'هزینه‌ها: ۱۵۷ م   کمک: ۱۲ م', p + cw - 12, sy + 120, 'right');

    const qa = ['دریافت شهریه', 'ثبت هزینه', 'کمک مجموعه', 'اقدام بانکی'];
    const hi = t >= 5.2 && t < 10.6 ? Math.floor(progressBetween(t, 5.2, 10.4) * 3.99) : -1;
    qa.forEach((lbl, i) => {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const bx = p + (1 - col) * (cw / 2 + 4);
      const by = sy + 162 + row * 56;
      const bw = cw / 2 - 4;
      roundRect(ctx, bx, by, bw, 46, 11);
      ctx.fillStyle = hi === i ? '#62205f' : '#ffffff';
      ctx.fill();
      ctx.strokeStyle = '#e5dde8';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.fillStyle = hi === i ? '#ffffff' : '#341648';
      ctx.font = '800 11.5px Vazirmatn, sans-serif';
      drawRtlText(ctx, lbl, bx + bw / 2, by + 23, 'center');
    });

    roundRect(ctx, p, sy + 286, cw, 50, 12);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.strokeStyle = '#d8b4fe';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = '#6b21a8';
    ctx.font = '800 11.5px Vazirmatn, sans-serif';
    drawRtlText(ctx, 'ثبت صوتی هوشمند شهریه و هزینه', p + cw - 12, sy + 311, 'right');

    const tabs = ['امور مالی', 'بانک و تن‌خواه', 'افراد و پیامک', 'مدیریت'];
    const tHi = t >= 10.6 ? Math.floor(progressBetween(t, 10.6, 16.5) * 3.99) : -1;
    tabs.forEach((lbl, i) => {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const bx = p + (1 - col) * (cw / 2 + 4);
      const by = sy + 356 + row * 44;
      const bw = cw / 2 - 4;
      roundRect(ctx, bx, by, bw, 36, 9);
      ctx.fillStyle = tHi === i ? '#62205f' : '#ffffff';
      ctx.fill();
      ctx.strokeStyle = '#e5dde8';
      ctx.stroke();
      ctx.fillStyle = tHi === i ? '#ffffff' : '#475569';
      ctx.font = '700 11px Vazirmatn, sans-serif';
      drawRtlText(ctx, lbl, bx + bw / 2, by + 18, 'center');
    });
  } else if (chapter.id === 'students_manual') {
    drawApkHeader(ctx, sx, sy, sw, 'مدیریت دانش‌آموزان', 'افراد و پیامک · دبستان نور', '#62205f', logoImg);
    drawApkButton(ctx, p, sy + 64, cw, 34, '+ افزودن دانش‌آموز جدید', '#62205f');
    drawApkField(ctx, p, sy + 128, cw, 34, 'نام و نام خانوادگی', sliceTypedText('زهرا محمدی', progressBetween(t, 3.8, 6.4)), true);
    drawApkField(ctx, p, sy + 190, cw, 34, 'کد ملی (۱۰ رقمی)', sliceTypedText('1190482715', progressBetween(t, 6.4, 8.8)), false, true);
    drawApkField(ctx, p, sy + 252, cw, 34, 'پایه تحصیلی', 'پایه اول', false);
    drawApkField(ctx, p, sy + 314, cw, 34, 'موبایل پدر', sliceTypedText('09131234567', progressBetween(t, 9.0, 12.0)), false, true);
    const saved = t >= 13.4;
    drawApkButton(ctx, p, sy + 368, cw, 40, saved ? '✓ پرونده ذخیره شد' : 'ذخیره پرونده دانش‌آموز', saved ? '#059669' : '#62205f');
  } else if (chapter.id === 'students_excel') {
    drawApkHeader(ctx, sx, sy, sw, 'ورود / آپدیت با اکسل و سیدا', '.xlsx · .xls · .csv', '#059669', logoImg);
    const scanP = progressBetween(t, 5.5, 12.0);
    const doneCount = Math.round(easeOutCubic(progressBetween(t, 11.5, 16.5)) * 24);
    roundRect(ctx, p, sy + 66, cw, 54, 12);
    ctx.fillStyle = '#ecfdf5';
    ctx.fill();
    ctx.strokeStyle = '#10b981';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = '#065f46';
    ctx.font = '800 11.5px Vazirmatn, sans-serif';
    drawRtlText(ctx, 'students_1405.xlsx شناسایی شد', p + cw - 12, sy + 86, 'right');
    drawRtlText(ctx, `${toFa(doneCount)} / ۲۴ پرونده`, p + cw - 12, sy + 106, 'right');

    const rows = [
      ['مریم کریمی', '09134561122'],
      ['سارا رضایی', '09137894455'],
      ['ریحانه قاسمی', '09132223344'],
      ['نرگس عباسی', '09136667788'],
    ];
    rows.forEach((r, i) => {
      const ry = sy + 136 + i * 54;
      const ok = scanP >= (i + 0.5) / rows.length;
      roundRect(ctx, p, ry, cw, 44, 10);
      ctx.fillStyle = ok ? '#ecfdf5' : '#ffffff';
      ctx.fill();
      ctx.strokeStyle = ok ? '#6ee7b7' : '#e2e8f0';
      ctx.stroke();
      ctx.fillStyle = '#1e293b';
      ctx.font = '700 12px Vazirmatn, sans-serif';
      drawRtlText(ctx, r[0], p + cw - 12, ry + 16, 'right');
      ctx.fillStyle = ok ? '#059669' : '#b45309';
      ctx.font = '700 11px monospace';
      drawLtrText(ctx, ok ? `✓ ${r[1]}` : r[1].slice(1), p + cw - 12, ry + 32, 'right');
    });

    roundRect(ctx, p, sy + 372, cw, 16, 8);
    ctx.fillStyle = '#e2e8f0';
    ctx.fill();
    roundRect(ctx, p, sy + 372, cw * Math.max(0.06, easeOutCubic(progressBetween(t, 11.5, 16.5))), 16, 8);
    ctx.fillStyle = '#059669';
    ctx.fill();
  } else if (chapter.id === 'tuition_debt_single') {
    drawApkHeader(ctx, sx, sy, sw, 'دریافت شهریه', 'ثبت بدهی جدید (فردی)', '#4f46e5', logoImg);
    roundRect(ctx, p, sy + 64, cw, 56, 12);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.strokeStyle = '#c7d2fe';
    ctx.stroke();
    ctx.fillStyle = '#341648';
    ctx.font = '800 13px Vazirmatn, sans-serif';
    drawRtlText(ctx, 'زهرا محمدی · پایه اول', p + cw - 12, sy + 82, 'right');
    ctx.fillStyle = t >= 12.6 ? '#be123c' : '#64748b';
    ctx.font = '700 11.5px Vazirmatn, sans-serif';
    drawRtlText(ctx, t >= 12.6 ? 'مانده: ۱۸۰٬۰۰۰٬۰۰۰ ریال' : 'مانده: ۰ ریال', p + cw - 12, sy + 104, 'right');

    drawApkField(ctx, p, sy + 150, cw, 38, 'مبلغ مصوب (ریال)', sliceTypedText('180,000,000', progressBetween(t, 3.0, 6.2)), true, true);
    roundRect(ctx, p, sy + 202, cw, 36, 9);
    ctx.fillStyle = '#ecfdf5';
    ctx.fill();
    ctx.fillStyle = '#065f46';
    ctx.font = '700 11px Vazirmatn, sans-serif';
    drawRtlText(ctx, 'معادل: هجده میلیون تومان', sx + sw / 2, sy + 220, 'center');
    drawApkField(ctx, p, sy + 266, cw, 38, 'عنوان بدهی', sliceTypedText('شهریه مصوب سالانه ۱۴۰۵', progressBetween(t, 6.2, 9.4)), false);
    const saved = t >= 12.6;
    drawApkButton(ctx, p, sy + 332, cw, 42, saved ? '✓ بدهی مصوب ثبت شد' : 'ثبت قطعی بدهی', saved ? '#059669' : '#4f46e5');
  } else if (chapter.id === 'tuition_debt_bulk') {
    drawApkHeader(ctx, sx, sy, sw, 'ثبت گروهی بدهی شهریه', 'پایه اول · ۲۴ دانش‌آموز', '#4338ca', logoImg);
    drawApkField(ctx, p, sy + 80, cw, 34, 'پایه و مبلغ هر نفر', 'پایه اول · ۱۸۰٬۰۰۰٬۰۰۰ ریال', false);
    const names = ['زهرا محمدی', 'فاطمه حسینی', 'مریم کریمی', 'ریحانه قاسمی'];
    const done = t >= 13.6;
    names.forEach((nm, i) => {
      const ry = sy + 132 + i * 50;
      roundRect(ctx, p, ry, cw, 40, 10);
      ctx.fillStyle = done ? '#ecfdf5' : '#eef2ff';
      ctx.fill();
      ctx.strokeStyle = done ? '#10b981' : '#818cf8';
      ctx.stroke();
      ctx.fillStyle = done ? '#065f46' : '#312e81';
      ctx.font = '700 12.5px Vazirmatn, sans-serif';
      drawRtlText(ctx, `✓  ${nm}`, p + cw - 12, ry + 20, 'right');
    });
    drawApkButton(ctx, p, sy + 354, cw, 42, done ? '✓ برای ۲۴ دانش‌آموز ثبت شد' : 'ثبت بدهی برای ۲۴ نفر', done ? '#059669' : '#4338ca');
  } else if (chapter.id === 'expenses') {
    drawApkHeader(ctx, sx, sy, sw, 'ثبت هزینه جدید', 'کسر از تن‌خواه یا حساب', '#be123c', logoImg);
    const srcs = ['کارت تن‌خواه', 'از حساب خودم', 'حساب بانکی'];
    srcs.forEach((s, i) => {
      const bw = (cw - 8) / 3;
      const bx = p + (2 - i) * (bw + 4);
      roundRect(ctx, bx, sy + 68, bw, 36, 9);
      ctx.fillStyle = i === 0 && t >= 3.2 ? '#be123c' : '#ffffff';
      ctx.fill();
      ctx.strokeStyle = '#e2e8f0';
      ctx.stroke();
      ctx.fillStyle = i === 0 && t >= 3.2 ? '#ffffff' : '#475569';
      ctx.font = '700 9.5px Vazirmatn, sans-serif';
      drawRtlText(ctx, s, bx + bw / 2, sy + 86, 'center', bw - 4);
    });
    roundRect(ctx, p, sy + 120, cw, 64, 12);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.strokeStyle = '#fda4af';
    ctx.stroke();
    ctx.fillStyle = '#9f1239';
    ctx.font = '800 11.5px Vazirmatn, sans-serif';
    drawRtlText(ctx, 'اسکن رسید · مبلغ: ۴٬۲۵۰٬۰۰۰ · پیگیری: ۸۹۴۱۲۰', sx + sw / 2, sy + 152, 'center', cw - 12);
    drawApkField(ctx, p, sy + 218, cw, 36, 'سرفصل هزینه', t >= 5.5 ? 'لوازم‌التحریر و اداری' : 'انتخاب سرفصل', false);
    drawApkField(ctx, p, sy + 286, cw, 36, 'مبلغ (ریال)', t >= 11.8 ? '4,250,000' : '', true, true);
    const saved = t >= 14.5;
    drawApkButton(ctx, p, sy + 350, cw, 42, saved ? '✓ هزینه ثبت شد' : 'ثبت قطعی هزینه', saved ? '#059669' : '#be123c');
  } else if (chapter.id === 'tuition_payment') {
    drawApkHeader(ctx, sx, sy, sw, 'ثبت پرداخت / فیش', 'زهرا محمدی · پایه اول', '#0284c7', logoImg);
    const methods = ['کارت خوان', 'کارت به کارت', 'پول نقد', 'چک صیادی'];
    const active = t >= 8.4 && t < 14.2 ? 3 : 0;
    methods.forEach((m, i) => {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const bw = cw / 2 - 4;
      const bx = p + (1 - col) * (bw + 8);
      const by = sy + 68 + row * 42;
      roundRect(ctx, bx, by, bw, 34, 9);
      ctx.fillStyle = i === active ? '#0284c7' : '#ffffff';
      ctx.fill();
      ctx.strokeStyle = '#cbd5e1';
      ctx.stroke();
      ctx.fillStyle = i === active ? '#ffffff' : '#475569';
      ctx.font = '700 11px Vazirmatn, sans-serif';
      drawRtlText(ctx, m, bx + bw / 2, by + 17, 'center');
    });
    drawApkField(ctx, p, sy + 186, cw, 38, 'مبلغ پرداختی (ریال)', '90,000,000', true, true);
    drawApkField(ctx, p, sy + 258, cw, 38, active === 3 ? 'شناسه صیاد (۱۶ رقم)' : 'کد پیگیری / ارجاع', active === 3 ? '4120987654321098' : '77451209', false, true);
    const saved = t >= 15.2;
    drawApkButton(ctx, p, sy + 332, cw, 42, saved ? '✓ پرداخت ثبت و کسر شد' : 'ثبت قطعی پرداخت', saved ? '#059669' : '#0284c7');
  } else if (chapter.id === 'voice_tx') {
    drawApkHeader(ctx, sx, sy, sw, 'ثبت صوتی هوشمند', 'حسابگو صوتی فارسی', '#7e22ce', logoImg);
    roundRect(ctx, p, sy + 68, cw, 128, 16);
    ctx.fillStyle = '#581c87';
    ctx.fill();
    ctx.fillStyle = '#fde68a';
    ctx.font = '800 12.5px Vazirmatn, sans-serif';
    drawRtlText(ctx, 'در حال شنیدن و تحلیل صدا', sx + sw / 2, sy + 106, 'center');
    ctx.fillStyle = '#ffffff';
    ctx.font = '600 11.5px Vazirmatn, sans-serif';
    drawWrappedText(ctx, '«پانصد هزار تومان خرید لوازم‌التحریر از تن‌خواه»', sx + sw / 2, sy + 152, cw - 20, 20, 'center');

    drawApkField(ctx, p, sy + 230, cw, 36, 'نوع سند', 'هزینه مدرسه (کارت تن‌خواه)', false);
    drawApkField(ctx, p, sy + 296, cw, 36, 'مبلغ تبدیل‌شده به ریال', '5,000,000', true, true);
    drawApkButton(ctx, p, sy + 356, cw, 40, t >= 13.4 ? '✓ ثبت شد' : 'تأیید و ثبت سند', t >= 13.4 ? '#059669' : '#7e22ce');
  } else if (chapter.id === 'bank_action') {
    drawApkHeader(ctx, sx, sy, sw, 'اقدام بانکی', 'تطبیق خودکار صورتحساب', '#b45309', logoImg);
    const m1 = t >= 8.2;
    const m2 = t >= 13.8;
    const drawBankCard = (ry: number, title: string, amt: string, btn: string, ok: boolean, color: string, desc: string) => {
      roundRect(ctx, p, ry, cw, 118, 13);
      ctx.fillStyle = ok ? '#ecfdf5' : '#ffffff';
      ctx.fill();
      ctx.strokeStyle = ok ? '#10b981' : '#fcd34d';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.fillStyle = '#1e293b';
      ctx.font = '800 12.5px Vazirmatn, sans-serif';
      drawRtlText(ctx, title, p + cw - 14, ry + 26, 'right');
      ctx.font = '800 13px monospace';
      drawRtlText(ctx, `${amt} ریال`, p + cw - 14, ry + 54, 'right');
      drawApkButton(ctx, p + 12, ry + 72, cw - 24, 34, ok ? `✓ تطبیق یافته · ${desc}` : btn, ok ? '#059669' : color);
    };
    drawBankCard(sy + 70, 'واریز کارتخوان', '90,000,000', 'ثبت دریافت شهریه', m1, '#047857', 'زهرا محمدی');
    drawBankCard(sy + 204, 'برداشت کارت تن‌خواه', '4,250,000', 'ثبت هزینه تن‌خواه', m2, '#be123c', 'لوازم‌التحریر');
    roundRect(ctx, p, sy + 344, cw, 48, 12);
    ctx.fillStyle = m1 && m2 ? '#1f1330' : '#ffffff';
    ctx.fill();
    ctx.fillStyle = m1 && m2 ? '#fde68a' : '#64748b';
    ctx.font = '800 11.5px Vazirmatn, sans-serif';
    drawRtlText(ctx, m1 && m2 ? '✓ حساب مدرسه کاملاً تراز است' : 'روی هر ردیف بزنید', sx + sw / 2, sy + 368, 'center');
  } else {
    drawApkHeader(ctx, sx, sy, sw, 'پیامک، گزارش و ابر', 'کنترل نهایی مدیر مدرسه', '#0f766e', logoImg);
    const cards = [
      { title: 'پیامک شهریه', desc: 'ارسال یادآوری بدهی به اولیا', color: '#0f766e', active: t < 5.2 },
      { title: 'آمار و بدهکاران · سود و زیان', desc: 'گزارش شفاف وصولی و هزینه‌ها', color: '#4338ca', active: t >= 5.2 && t < 10.4 },
      { title: 'صف ارسال ابری', desc: 'همه اسناد بدون خطا همگام شدند', color: '#059669', active: t >= 10.4 },
    ];
    cards.forEach((c, i) => {
      const ry = sy + 72 + i * 102;
      roundRect(ctx, p, ry, cw, 86, 13);
      ctx.fillStyle = c.active ? '#f0fdfa' : '#ffffff';
      ctx.fill();
      ctx.strokeStyle = c.active ? c.color : '#e2e8f0';
      ctx.lineWidth = c.active ? 2 : 1.2;
      ctx.stroke();
      ctx.fillStyle = c.color;
      ctx.font = '800 13px Vazirmatn, sans-serif';
      drawRtlText(ctx, c.title, p + cw - 14, ry + 28, 'right');
      ctx.fillStyle = '#475569';
      ctx.font = '600 11px Vazirmatn, sans-serif';
      drawRtlText(ctx, c.desc, p + cw - 14, ry + 56, 'right', cw - 28);
    });
  }
}

function renderTutorialFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  chapterIndex: number,
  chapter: TutorialChapter,
  localSec: number,
  chapterDurationSec: number,
  logoImg: HTMLImageElement | null
) {
  const cue = getActiveCueText(chapter, localSec);
  const progress = chapterDurationSec > 0 ? clamp01(localSec / chapterDurationSec) : 0;

  // Cinematic dark background (ALWAYS 100% opaque from frame 0!)
  const bg = ctx.createLinearGradient(0, 0, width, height);
  bg.addColorStop(0, '#1c1229');
  bg.addColorStop(1, '#0f0a17');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  const glow = ctx.createRadialGradient(width * 0.8, height * 0.2, 20, width * 0.8, height * 0.2, 560);
  glow.addColorStop(0, `${chapter.accentHex}44`);
  glow.addColorStop(1, 'transparent');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);

  // Right column: Title & live bullets (RTL)
  ctx.fillStyle = '#fbbf24';
  ctx.font = '700 19px Vazirmatn, sans-serif';
  drawRtlText(ctx, `${chapter.indexLabel} از ${toFa(TUTORIAL_CHAPTERS.length - 1)} · ${chapter.apkScreenLabel}`, width - 78, 92, 'right');

  ctx.fillStyle = '#ffffff';
  ctx.font = '900 40px Vazirmatn, sans-serif';
  drawWrappedText(ctx, chapter.title, width - 78, 168, 620, 54, 'right');

  ctx.fillStyle = 'rgba(226, 232, 240, 0.88)';
  ctx.font = '500 20px Vazirmatn, sans-serif';
  drawWrappedText(ctx, chapter.subtitle, width - 78, 252, 620, 32, 'right');

  const activeBullet = Math.min(2, Math.floor(progress * 3));
  chapter.bullets.forEach((b, i) => {
    const by = 328 + i * 74;
    roundRect(ctx, width - 698, by - 28, 620, 58, 14);
    ctx.fillStyle = i === activeBullet ? 'rgba(255,255,255,0.14)' : i < activeBullet ? 'rgba(16,185,129,0.14)' : 'rgba(255,255,255,0.06)';
    ctx.fill();
    ctx.strokeStyle = i === activeBullet ? 'rgba(251,191,36,0.75)' : i < activeBullet ? 'rgba(52,211,153,0.45)' : 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.fillStyle = i === activeBullet ? '#fbbf24' : i < activeBullet ? '#10b981' : 'rgba(255,255,255,0.22)';
    ctx.beginPath();
    ctx.arc(width - 108, by + 1, 15, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = i === activeBullet ? '#1b1228' : '#ffffff';
    ctx.font = '900 15px Vazirmatn, sans-serif';
    drawRtlText(ctx, i < activeBullet ? '✓' : toFa(i + 1), width - 108, by + 2, 'center');

    ctx.fillStyle = '#ffffff';
    ctx.font = i === activeBullet ? '700 18px Vazirmatn, sans-serif' : '500 17px Vazirmatn, sans-serif';
    drawRtlText(ctx, b, width - 138, by + 1, 'right', 530);
  });

  ctx.fillStyle = 'rgba(253, 230, 138, 0.85)';
  ctx.font = '600 16px Vazirmatn, sans-serif';
  drawRtlText(ctx, 'نمای واقعی اپلیکیشن موبایل (APK)', width - 78, 560, 'right');

  // Left column: Real Android APK Phone Frame
  const px = 116;
  const py = 54;
  const pw = 326;
  const ph = 524;

  roundRect(ctx, px - 10, py - 10, pw + 20, ph + 20, 38);
  ctx.fillStyle = '#150e1e';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.25)';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.save();
  roundRect(ctx, px, py, pw, ph, 28);
  ctx.clip();

  // Android status bar
  ctx.fillStyle = '#1f1330';
  ctx.fillRect(px, py, pw, 28);
  ctx.fillStyle = '#ffffff';
  ctx.font = '700 11px monospace';
  drawLtrText(ctx, '09:45', px + 18, py + 14, 'left');
  drawLtrText(ctx, '86%', px + pw - 18, py + 14, 'right');

  // APK screen content
  renderPhoneScreen(ctx, chapter, px, py + 28, pw, ph - 46, localSec, logoImg);

  // Android bottom pill
  ctx.fillStyle = '#f8f5f9';
  ctx.fillRect(px, py + ph - 18, pw, 18);
  roundRect(ctx, px + pw / 2 - 42, py + ph - 11, 84, 5, 3);
  ctx.fillStyle = '#cbd5e1';
  ctx.fill();
  ctx.restore();

  // Chapter index badge top-left
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.font = '600 16px Vazirmatn, sans-serif';
  drawLtrText(ctx, `${toFa(chapterIndex + 1)} / ${toFa(TUTORIAL_CHAPTERS.length)}`, 46, 40, 'left');

  // Bottom subtitle scrim
  const scrim = ctx.createLinearGradient(0, height - 118, 0, height);
  scrim.addColorStop(0, 'transparent');
  scrim.addColorStop(0.45, 'rgba(0,0,0,0.75)');
  scrim.addColorStop(1, 'rgba(0,0,0,0.94)');
  ctx.fillStyle = scrim;
  ctx.fillRect(0, height - 118, width, 118);

  ctx.fillStyle = '#ffffff';
  ctx.font = '700 24px Vazirmatn, sans-serif';
  drawWrappedText(ctx, cue, width / 2, height - 56, width - 120, 34, 'center');

  // Bottom progress line
  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  ctx.fillRect(0, height - 8, width, 8);
  ctx.fillStyle = chapter.accentHex;
  ctx.fillRect(0, height - 8, width * progress, 8);
}

async function fetchChapterTtsBlob(
  chapter: TutorialChapter,
  voice: TutorialVoiceId,
  authToken?: string,
  cachedAudioBlobs?: Map<string, Blob>,
  signal?: AbortSignal
): Promise<Blob | null> {
  const cacheKey = `${voice}:${chapter.id}`;
  const hit = cachedAudioBlobs?.get(cacheKey);
  if (hit) return hit;
  if (!authToken) return null;

  try {
    const res = await fetch('/api/ai/tutorial-tts', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({
        chapterId: chapter.id,
        text: chapter.narrationText,
        voice,
      }),
      signal,
    });
    if (!res.ok) return null;
    const blob = await res.blob();
    if (blob.size < 200) return null;
    cachedAudioBlobs?.set(cacheKey, blob);
    return blob;
  } catch {
    return null;
  }
}

function loadLogoImage(): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = appLogo;
  });
}

/**
 * Exports a real downloadable 1280×720 .webm motion-graphics tutorial video
 * matching the Android APK UI, with optional Persian voice-over audio mixed in!
 */
export async function exportTutorialVideoWebm(options: ExportTutorialOptions): Promise<Blob> {
  const {
    includeVoice = true,
    voice = 'Charon',
    authToken,
    cachedAudioBlobs,
    onProgress,
    signal,
  } = options;

  if (typeof document !== 'undefined' && document.fonts?.ready) {
    await document.fonts.ready;
  }

  const logoImg = await loadLogoImage();

  // Prepare audio buffers if voice export requested
  let audioCtx: AudioContext | null = null;
  let audioDest: MediaStreamAudioDestinationNode | null = null;
  const decodedBuffers: Array<AudioBuffer | null> = TUTORIAL_CHAPTERS.map(() => null);
  let hasAnyAudio = false;

  if (includeVoice && authToken && typeof AudioContext !== 'undefined') {
    audioCtx = new AudioContext();
    audioDest = audioCtx.createMediaStreamDestination();
    for (let i = 0; i < TUTORIAL_CHAPTERS.length; i++) {
      if (signal?.aborted) throw new Error('خروجی ویدیو لغو شد.');
      const ch = TUTORIAL_CHAPTERS[i];
      onProgress((i / TUTORIAL_CHAPTERS.length) * 0.28, `آماده‌سازی صداگذاری: ${ch.shortTitle}`);
      const blob = await fetchChapterTtsBlob(ch, voice, authToken, cachedAudioBlobs, signal);
      if (blob) {
        try {
          const arr = await blob.arrayBuffer();
          decodedBuffers[i] = await audioCtx.decodeAudioData(arr);
          hasAnyAudio = true;
        } catch {
          decodedBuffers[i] = null;
        }
      }
    }
  }

  const mimeType = pickSupportedVideoMime(hasAnyAudio);
  if (!mimeType) {
    await audioCtx?.close().catch(() => {});
    throw new Error('مرورگر شما از ضبط ویدیو (WebM) پشتیبانی نمی‌کند. از Chrome یا Edge به‌روز استفاده کنید.');
  }

  const width = 1280;
  const height = 720;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    await audioCtx?.close().catch(() => {});
    throw new Error('امکان ایجاد بوم ویدیو فراهم نشد.');
  }

  const videoStream = canvas.captureStream(24);
  const combinedStream = hasAnyAudio && audioDest
    ? new MediaStream([...videoStream.getVideoTracks(), ...audioDest.stream.getAudioTracks()])
    : videoStream;

  const recorder = new MediaRecorder(combinedStream, {
    mimeType,
    videoBitsPerSecond: 2_200_000,
    ...(hasAnyAudio ? { audioBitsPerSecond: 96_000 } : {}),
  });

  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  };

  // Real-time timeline when audio is included so voice stays perfectly synced
  const chapterDurations = TUTORIAL_CHAPTERS.map((ch, i) => {
    const buf = decodedBuffers[i];
    if (hasAnyAudio && buf) return Math.max(ch.durationSec * 0.85, buf.duration + 0.5);
    return hasAnyAudio ? ch.durationSec : ch.durationSec / 2.6;
  });
  const totalExportSec = chapterDurations.reduce((a, b) => a + b, 0);
  const baseProgress = hasAnyAudio ? 0.28 : 0;

  return new Promise<Blob>((resolve, reject) => {
    let rafId = 0;
    let settled = false;
    let lastStartedChapter = -1;

    const cleanup = () => {
      cancelAnimationFrame(rafId);
      videoStream.getTracks().forEach((tr) => tr.stop());
      combinedStream.getTracks().forEach((tr) => tr.stop());
      void audioCtx?.close().catch(() => {});
    };

    const onAbort = () => {
      if (settled) return;
      settled = true;
      try {
        if (recorder.state !== 'inactive') recorder.stop();
      } catch {
        // ignore
      }
      cleanup();
      reject(new Error('خروجی ویدیو لغو شد.'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });

    recorder.onerror = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error('خطا در تولید فایل ویدیویی.'));
    };

    recorder.onstop = () => {
      signal?.removeEventListener('abort', onAbort);
      cleanup();
      if (settled) return;
      settled = true;
      resolve(new Blob(chunks, { type: mimeType }));
    };

    if (audioCtx && audioCtx.state === 'suspended') {
      void audioCtx.resume().catch(() => {});
    }

    recorder.start(250);
    const startTs = performance.now();

    const tick = (now: number) => {
      if (settled) return;
      const elapsedSec = (now - startTs) / 1000;
      const clampedSec = Math.min(elapsedSec, totalExportSec);

      let acc = 0;
      let chIdx = TUTORIAL_CHAPTERS.length - 1;
      let localExportSec = 0;
      for (let i = 0; i < TUTORIAL_CHAPTERS.length; i++) {
        if (clampedSec < acc + chapterDurations[i] || i === TUTORIAL_CHAPTERS.length - 1) {
          chIdx = i;
          localExportSec = Math.max(0, clampedSec - acc);
          break;
        }
        acc += chapterDurations[i];
      }

      if (chIdx !== lastStartedChapter) {
        lastStartedChapter = chIdx;
        const buf = decodedBuffers[chIdx];
        if (audioCtx && audioDest && buf) {
          try {
            const src = audioCtx.createBufferSource();
            src.buffer = buf;
            src.connect(audioDest);
            src.start();
          } catch {
            // ignore playback error
          }
        }
      }

      const ch = TUTORIAL_CHAPTERS[chIdx];
      const animLocalSec = (localExportSec / Math.max(0.1, chapterDurations[chIdx])) * ch.durationSec;
      renderTutorialFrame(ctx, width, height, chIdx, ch, animLocalSec, ch.durationSec, logoImg);

      const overallFrac = baseProgress + (clampedSec / Math.max(0.1, totalExportSec)) * (1 - baseProgress);
      onProgress(clamp01(overallFrac), `در حال ضبط ویدیو: ${ch.shortTitle}`);

      if (elapsedSec >= totalExportSec) {
        try {
          if (recorder.state !== 'inactive') recorder.stop();
        } catch {
          // ignore
        }
        return;
      }
      rafId = requestAnimationFrame(tick);
    };

    renderTutorialFrame(ctx, width, height, 0, TUTORIAL_CHAPTERS[0], 0, TUTORIAL_CHAPTERS[0].durationSec, logoImg);
    rafId = requestAnimationFrame(tick);
  });
}

export const TUTORIAL_TOTAL_EXPORT_SEC_SILENT = Math.round(TOTAL_TUTORIAL_DURATION_SEC / 2.6);

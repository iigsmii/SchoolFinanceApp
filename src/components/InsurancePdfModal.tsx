import React, { useMemo, useRef, useState } from 'react';
import { useApp } from '../context/AppContext';
import { useBackClose } from '../hooks/useBackClose';
import { JalaliDatePicker } from './JalaliDatePicker';
import {
  formatRial,
  jalaliToIso,
  latinDigits,
  todayJalali,
  toPersianDigits,
} from '../utils/jalali';
import { getStaffSchoolIds } from '../utils/staffHelpers';
import {
  allocateLumpSumProportionally,
  applyInsuranceRateBasis,
  computeInsuranceSchoolTotals,
  parseInsurancePdfLocally,
  parseInsurancePdfWithServer,
  type ParsedInsurancePdfResult,
} from '../utils/insurancePdfParser';
import {
  loadLocalInsuranceBatches,
  persistInsuranceBatches,
} from '../services/treasuryStore';
import type { InsurancePdfBatch, InsurancePdfRow, InsuranceSchoolSplit } from '../types';
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  FileUp,
  Loader2,
  Plus,
  ScanText,
  ShieldCheck,
  Split,
  Trash2,
  X,
} from 'lucide-react';

interface InsurancePdfModalProps {
  open: boolean;
  onClose: () => void;
  defaultMonth: string;
  monthOptions: string[];
  onSaved?: (summaryText: string) => void;
}

function parseMoney(val: string): number {
  return Number(latinDigits(val).replace(/\D/g, '')) || 0;
}

function fmtInput(num: number): string {
  return num > 0 ? Math.round(num).toLocaleString('en-US') : '';
}

function tomanHint(rial: number): string {
  if (!rial || rial <= 0) return '';
  return `${Math.round(rial / 10).toLocaleString('fa-IR')} تومان`;
}

const MATCH_BADGE: Record<
  NonNullable<InsurancePdfRow['match_confidence']>,
  { label: string; cls: string }
> = {
  national_id: { label: 'کد ملی', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  insurance_code: { label: 'شماره بیمه', cls: 'bg-teal-50 text-teal-700 border-teal-200' },
  name: { label: 'نام', cls: 'bg-blue-50 text-blue-700 border-blue-200' },
  manual: { label: 'دستی', cls: 'bg-purple-50 text-purple-700 border-purple-200' },
  none: { label: 'تطبیق‌نشده', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
};

export const InsurancePdfModal: React.FC<InsurancePdfModalProps> = ({
  open,
  onClose,
  defaultMonth,
  monthOptions,
  onSaved,
}) => {
  const {
    schools,
    staffMembers,
    currentUser,
    accentColor,
    addPayrollPayment,
    addExpense,
  } = useApp();

  useBackClose(open, onClose);

  const activeSchools = useMemo(() => schools.filter((s) => s.active !== false), [schools]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [parsing, setParsing] = useState(false);
  const [parsingLabel, setParsingLabel] = useState('');
  const [parseResult, setParseResult] = useState<ParsedInsurancePdfResult | null>(null);
  const [rows, setRows] = useState<InsurancePdfRow[]>([]);
  const [monthName, setMonthName] = useState(defaultMonth);
  const [paymentDate, setPaymentDate] = useState(todayJalali());
  const [trackingCode, setTrackingCode] = useState('');
  const [source, setSource] = useState<'bank' | 'own'>('bank');
  const [actualPaidInput, setActualPaidInput] = useState('');
  const [rateBasis, setRateBasis] = useState<'full_30' | 'employer_23'>('full_30');
  const [expenseMode, setExpenseMode] = useState<'per_school' | 'per_staff'>('per_school');
  const [expandedSplitRowId, setExpandedSplitRowId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [warning, setWarning] = useState('');
  const [saving, setSaving] = useState(false);

  const applyParsedResult = (res: ParsedInsurancePdfResult) => {
    setParseResult(res);
    setRows(res.rows);
    if (res.periodText) setMonthName(res.periodText);
    if (res.trackingCode) setTrackingCode(res.trackingCode);
    if (res.receiptDateJalali) setPaymentDate(latinDigits(res.receiptDateJalali));
    const baseTotal =
      rateBasis === 'employer_23'
        ? res.rows.reduce((s, r) => s + r.employer_share_rial + r.unemployment_rial, 0)
        : res.pdfTotalRial || res.rows.reduce((s, r) => s + r.total_rial, 0);
    setActualPaidInput(fmtInput(baseTotal));
    setWarning(res.warning || '');
  };

  const handleFileChange = async (file: File | null) => {
    if (!file) return;
    setSelectedFile(file);
    setError('');
    setWarning('');
    setParsing(true);
    setParsingLabel('در حال خواندن و استخراج جدول بیمه از فایل PDF...');
    try {
      const res = await parseInsurancePdfLocally(file, staffMembers, activeSchools[0]?.id);
      if (rateBasis === 'employer_23') {
        res.rows = applyInsuranceRateBasis(res.rows, 'employer_23');
      }
      applyParsedResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خواندن فایل PDF ناموفق بود.');
    } finally {
      setParsing(false);
      setParsingLabel('');
    }
  };

  const handleEnhancedServerParse = async () => {
    if (!selectedFile) return;
    setError('');
    setWarning('');
    setParsing(true);
    setParsingLabel('در حال تحلیل دقیق و تصویری تمام صفحات لیست بیمه...');
    try {
      const res = await parseInsurancePdfWithServer(selectedFile, staffMembers, activeSchools[0]?.id);
      if (rateBasis === 'employer_23') {
        res.rows = applyInsuranceRateBasis(res.rows, 'employer_23');
      }
      applyParsedResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تحلیل دقیق PDF ناموفق بود.');
    } finally {
      setParsing(false);
      setParsingLabel('');
    }
  };

  const handleSwitchBasis = (nextBasis: 'full_30' | 'employer_23') => {
    setRateBasis(nextBasis);
    const updated = applyInsuranceRateBasis(rows, nextBasis);
    // Keep any existing split proportions synchronized
    const resynced = updated.map((r) => {
      if (!r.splits || !r.splits.length) return r;
      const oldTotal = r.splits.reduce((s, sp) => s + sp.amount, 0) || 1;
      let used = 0;
      const newSplits = r.splits.map((sp, i) => {
        if (i === r.splits!.length - 1) return { ...sp, amount: Math.max(0, r.total_rial - used) };
        const amt = Math.round((sp.amount / oldTotal) * r.total_rial);
        used += amt;
        return { ...sp, amount: amt };
      });
      return { ...r, splits: newSplits };
    });
    setRows(resynced);
    const sum = resynced.filter((r) => r.included).reduce((s, r) => s + r.total_rial, 0);
    setActualPaidInput(fmtInput(sum));
  };

  const updateRow = (rowId: string, patch: Partial<InsurancePdfRow>) => {
    setRows((prev) => prev.map((r) => (r.row_id === rowId ? { ...r, ...patch } : r)));
  };

  const handleStaffSelect = (rowId: string, staffId: number) => {
    const st = staffMembers.find((s) => s.id === staffId);
    if (!st) {
      updateRow(rowId, { staff_id: undefined, staff_name: undefined, match_confidence: 'none' });
      return;
    }
    const staffSchools = getStaffSchoolIds(st);
    updateRow(rowId, {
      staff_id: st.id,
      staff_name: st.name,
      match_confidence: 'manual',
      school_id: st.school_id || staffSchools[0] || activeSchools[0]?.id,
      splits: undefined,
    });
  };

  const handleAddManualRow = () => {
    const newRow: InsurancePdfRow = {
      row_id: `ins-manual-${Date.now()}`,
      full_name: 'کارمند جدید',
      employee_share_rial: 0,
      employer_share_rial: 0,
      unemployment_rial: 0,
      total_rial: 0,
      school_id: activeSchools[0]?.id,
      match_confidence: 'none',
      included: true,
    };
    setRows((prev) => [...prev, newRow]);
  };

  const openSplitEditor = (row: InsurancePdfRow) => {
    if (expandedSplitRowId === row.row_id) {
      setExpandedSplitRowId(null);
      return;
    }
    if (!row.splits || row.splits.length === 0) {
      const st = staffMembers.find((s) => s.id === row.staff_id);
      const candidates = st ? getStaffSchoolIds(st).filter((id) => activeSchools.some((s) => s.id === id)) : [];
      const chosen = candidates.length >= 2 ? candidates : activeSchools.slice(0, 2).map((s) => s.id);
      if (chosen.length >= 2) {
        const each = Math.floor(row.total_rial / chosen.length);
        let rem = row.total_rial - each * chosen.length;
        const splits: InsuranceSchoolSplit[] = chosen.map((sid) => {
          const amt = each + (rem > 0 ? 1 : 0);
          if (rem > 0) rem -= 1;
          return {
            school_id: sid,
            school_name: activeSchools.find((s) => s.id === sid)?.name || '',
            amount: amt,
          };
        });
        updateRow(row.row_id, { splits });
      }
    }
    setExpandedSplitRowId(row.row_id);
  };

  const includedRows = useMemo(() => rows.filter((r) => r.included), [rows]);
  const rowsSum = useMemo(() => includedRows.reduce((s, r) => s + Math.max(0, r.total_rial), 0), [includedRows]);
  const actualPaid = parseMoney(actualPaidInput);
  const diffAmount = actualPaid > 0 ? actualPaid - rowsSum : 0;
  const schoolTotals = useMemo(
    () => computeInsuranceSchoolTotals(rows, activeSchools),
    [rows, activeSchools]
  );
  const unassignedCount = useMemo(
    () => includedRows.filter((r) => !r.school_id && (!r.splits || r.splits.length === 0)).length,
    [includedRows]
  );

  const handleAdjustProportionally = () => {
    if (actualPaid <= 0) return;
    setRows((prev) => allocateLumpSumProportionally(prev, actualPaid));
  };

  const handleSave = async () => {
    setError('');
    if (!includedRows.length) {
      setError('هیچ ردیف فعالی برای ثبت انتخاب نشده است.');
      return;
    }
    if (unassignedCount > 0) {
      setError(`لطفاً مدرسه محل تخصیص ${toPersianDigits(unassignedCount)} ردیف را مشخص کنید.`);
      return;
    }
    if (!trackingCode.trim()) {
      setError('کد پیگیری لیست یا فیش پرداخت بیمه را وارد کنید.');
      return;
    }
    for (const r of includedRows) {
      if (r.total_rial <= 0) {
        setError(`مبلغ بیمه برای «${r.staff_name || r.full_name}» باید بیشتر از صفر باشد.`);
        return;
      }
      if (r.splits && r.splits.length > 0) {
        const spSum = r.splits.reduce((s, sp) => s + Number(sp.amount || 0), 0);
        if (Math.abs(spSum - r.total_rial) > 10) {
          setError(`جمع تقسیم مدارس برای «${r.staff_name || r.full_name}» با مبلغ بیمه او برابر نیست.`);
          return;
        }
      }
    }

    setSaving(true);
    try {
      const isoDate = jalaliToIso(paymentDate);
      const cleanTrack = trackingCode.trim();
      const basisLabel = rateBasis === 'employer_23' ? 'سهم کارفرما و بیکاری ۲۳٪' : 'کل حق بیمه ۳۰٪';
      let savedCount = 0;

      // 1) Record per-employee PayrollPayment entries
      for (const r of includedRows) {
        const targets: Array<{ school_id: number; amount: number }> =
          r.splits && r.splits.length > 0
            ? r.splits.filter((sp) => sp.school_id > 0 && sp.amount > 0)
            : r.school_id
            ? [{ school_id: r.school_id, amount: r.total_rial }]
            : [];

        if (!r.staff_id) {
          // Unmatched row still counted in school expense totals if per_school mode
          continue;
        }

        for (const t of targets) {
          const ratio = r.total_rial > 0 ? t.amount / r.total_rial : 1;
          const scName = activeSchools.find((s) => s.id === t.school_id)?.name || '';
          addPayrollPayment(
            {
              staff_id: r.staff_id,
              staff_name: r.staff_name || r.full_name,
              school_id: t.school_id,
              school_name: scName,
              month_name: monthName,
              payment_type: 'insurance',
              gross_amount: Math.round((r.wage_rial || t.amount) * ratio),
              insurance_deduction: Math.round(r.employee_share_rial * ratio),
              net_paid_amount: Math.round(t.amount),
              payment_date: isoDate,
              tracking_code: cleanTrack,
              source,
              notes: `بیمه تأمین اجتماعی ${monthName} (${basisLabel}) — ${r.days_worked ? `${toPersianDigits(r.days_worked)} روز کارکرد` : ''}`.trim(),
            },
            { skipExpense: expenseMode === 'per_school' }
          );
          savedCount += 1;
        }
      }

      // 2) Record one clean consolidated insurance expense per school when expenseMode === 'per_school'
      if (expenseMode === 'per_school') {
        for (const st of schoolTotals) {
          addExpense({
            category_id: '4',
            category_name: 'بیمه کارکنان',
            amount: st.amount,
            date: isoDate,
            tracking_code: `${cleanTrack}-S${st.school_id}`,
            payment_source: source,
            school_id: st.school_id,
            comment: `پرداخت حق بیمه تأمین اجتماعی ${monthName} (${basisLabel}) — سرشکن ${toPersianDigits(st.count)} نفر از پرسنل ${st.school_name} (پیگیری لیست: ${cleanTrack})`,
          });
        }
      }

      // 3) Persist batch summary for future reference
      const batch: InsurancePdfBatch = {
        id: `ins-batch-${Date.now()}`,
        month_name: monthName,
        payment_date: isoDate,
        tracking_code: cleanTrack,
        source,
        file_name: selectedFile?.name,
        pdf_total_rial: parseResult?.pdfTotalRial || rowsSum,
        actual_paid_rial: actualPaid || rowsSum,
        expense_mode: expenseMode,
        rows: includedRows,
        school_totals: schoolTotals,
        created_by_name: currentUser?.name,
        created_at: new Date().toISOString(),
      };
      const existing = loadLocalInsuranceBatches();
      await persistInsuranceBatches([batch, ...existing]);

      onSaved?.(
        `بیمه ${monthName} برای ${toPersianDigits(schoolTotals.length)} مدرسه (${toPersianDigits(savedCount)} رکورد پرسنلی) به مبلغ کل ${formatRial(rowsSum)} ریال با موفقیت ثبت و سرشکن شد.`
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ثبت اطلاعات بیمه ناموفق بود.');
    } finally {
      setSaving(false);
    }
  };

  const monthChoices = Array.from(new Set([monthName, ...monthOptions].filter(Boolean)));
  const unmatchedCount = includedRows.filter((r) => !r.staff_id).length;

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/55 flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-t-3xl sm:rounded-3xl w-full max-w-5xl max-h-[94dvh] flex flex-col overflow-hidden shadow-2xl border border-[#e5dde8]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className="px-5 py-4 text-white flex items-center justify-between gap-3 shrink-0"
          style={{ backgroundColor: accentColor }}
        >
          <div>
            <h3 className="text-base font-black flex items-center gap-2">
              <ShieldCheck className="w-5 h-5" />
              <span>آپلود PDF بیمه تأمین اجتماعی و سرشکن بین مدارس</span>
            </h3>
            <p className="text-[11px] opacity-85 mt-0.5">
              پشتیبانی مستقیم از رسید اینترنتی تأمین اجتماعی (تفکیک دقیق سهم ۷٪ کارمند، ۲۰٪ کارفرما و ۳٪ بیکاری)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-white/15 hover:bg-white/25 shrink-0"
            aria-label="بستن"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 text-xs">
          {/* File Upload Zone */}
          <div className="rounded-2xl border-2 border-dashed border-[#d7c6df] bg-[#fcfaff] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-11 h-11 rounded-2xl bg-indigo-50 text-indigo-700 border border-indigo-200 flex items-center justify-center shrink-0">
                <FileUp className="w-5 h-5" />
              </div>
              <div>
                <div className="font-black text-[#341648] text-sm">
                  {selectedFile ? selectedFile.name : 'فایل PDF رسید لیست بیمه تأمین اجتماعی را انتخاب کنید'}
                </div>
                <p className="text-[11px] text-gray-500 mt-0.5 leading-5">
                  تمام صفحات (رسید صفحه اول + جدول اسامی کارکنان) خوانده شده و کد ملی، شماره بیمه، روز کارکرد و مبالغ دقیقاً استخراج می‌شوند.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <input
                ref={fileInputRef}
                type="file"
                accept="application/pdf,.pdf"
                className="hidden"
                onChange={(e) => void handleFileChange(e.target.files?.[0] || null)}
              />
              <button
                type="button"
                disabled={parsing}
                onClick={() => fileInputRef.current?.click()}
                className="px-4 py-2.5 rounded-xl bg-indigo-700 hover:bg-indigo-800 text-white font-bold flex items-center gap-1.5 disabled:opacity-60"
              >
                <FileUp className="w-4 h-4" />
                <span>{selectedFile ? 'تعویض فایل PDF' : 'انتخاب فایل PDF'}</span>
              </button>
              {selectedFile && (
                <button
                  type="button"
                  disabled={parsing}
                  onClick={() => void handleEnhancedServerParse()}
                  className="px-3.5 py-2.5 rounded-xl border border-indigo-200 bg-white hover:bg-indigo-50 text-indigo-900 font-bold flex items-center gap-1.5 disabled:opacity-60"
                >
                  <ScanText className="w-4 h-4" />
                  <span>تحلیل دقیق‌تر PDF</span>
                </button>
              )}
            </div>
          </div>

          {parsing && (
            <div className="p-3.5 rounded-2xl bg-indigo-50 border border-indigo-200 text-indigo-900 font-bold flex items-center gap-2.5">
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              <span>{parsingLabel || 'در حال پردازش فایل...'}</span>
            </div>
          )}

          {error && (
            <div className="p-3 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 font-bold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {warning && (
            <div className="p-3 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 font-semibold flex items-start gap-2 leading-5">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
              <span>{warning}</span>
            </div>
          )}

          {/* Extracted Page 1 Summary Banner */}
          {parseResult && (parseResult.expectedCount || parseResult.summaryTotal30Pct) && (
            <div className="p-3.5 rounded-2xl bg-emerald-50/70 border border-emerald-200 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[11px] text-emerald-950">
              {parseResult.expectedCount && (
                <span>
                  تعداد نفرات رسید: <strong className="tabular-nums">{toPersianDigits(parseResult.expectedCount)} نفر</strong>{' '}
                  (خوانده‌شده: <strong>{toPersianDigits(rows.length)}</strong>)
                </span>
              )}
              {parseResult.summaryEmployee7Pct ? (
                <span>سهم کارمند (۷٪): <strong className="tabular-nums">{formatRial(parseResult.summaryEmployee7Pct)} ریال</strong></span>
              ) : null}
              {parseResult.summaryEmployer20Pct ? (
                <span>سهم کارفرما (۲۰٪): <strong className="tabular-nums">{formatRial(parseResult.summaryEmployer20Pct)} ریال</strong></span>
              ) : null}
              {parseResult.summaryUnemployment3Pct ? (
                <span>بیکاری (۳٪): <strong className="tabular-nums">{formatRial(parseResult.summaryUnemployment3Pct)} ریال</strong></span>
              ) : null}
              {parseResult.summaryTotal30Pct ? (
                <span className="font-black">
                  جمع کل ۳۰٪: <span className="tabular-nums">{formatRial(parseResult.summaryTotal30Pct)} ریال</span>
                  {rateBasis === 'full_30' && rows.length > 0 && (
                    <span
                      className={`mr-1.5 font-bold ${
                        Math.abs(rowsSum - parseResult.summaryTotal30Pct) <= 500
                          ? 'text-emerald-700'
                          : 'text-rose-700'
                      }`}
                    >
                      {Math.abs(rowsSum - parseResult.summaryTotal30Pct) <= 500
                        ? '(تطبیق دقیق)'
                        : `(جمع ردیف‌ها: ${formatRial(rowsSum)})`}
                    </span>
                  )}
                </span>
              ) : null}
            </div>
          )}

          {/* Payment Metadata Controls */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block font-bold text-[#341648] mb-1">دوره بیمه</label>
              <select
                value={monthName}
                onChange={(e) => setMonthName(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-[#e5dde8] bg-[#fcfafd] font-bold"
              >
                {monthChoices.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-bold text-[#341648] mb-1">تاریخ پرداخت / لیست</label>
              <JalaliDatePicker value={paymentDate} onChange={setPaymentDate} />
            </div>
            <div>
              <label className="block font-bold text-[#341648] mb-1">کد پیگیری لیست / فیش</label>
              <input
                type="text"
                dir="ltr"
                value={trackingCode}
                onChange={(e) => setTrackingCode(e.target.value)}
                placeholder="مثال: 672676243"
                className="w-full px-3 py-2.5 rounded-xl border border-[#e5dde8] bg-[#fcfafd] font-mono font-bold"
              />
            </div>
            <div>
              <label className="block font-bold text-[#341648] mb-1">مبلغ کل پرداخت‌شده یکجا (ریال)</label>
              <input
                type="text"
                dir="ltr"
                inputMode="numeric"
                value={actualPaidInput}
                onChange={(e) => setActualPaidInput(fmtInput(parseMoney(e.target.value)))}
                placeholder="مثال: 2,192,792,528"
                className="w-full px-3 py-2.5 rounded-xl border border-[#e5dde8] bg-[#fcfafd] font-mono font-bold"
              />
              {actualPaid > 0 && (
                <div className="text-[10px] text-purple-800 mt-0.5 font-semibold">{tomanHint(actualPaid)}</div>
              )}
            </div>
          </div>

          {/* Calculation Basis & Expense Mode Toggles */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            <div className="p-3 rounded-2xl bg-[#fcfaff] border border-[#e5dde8] space-y-2">
              <div className="font-bold text-[#341648]">مبنای محاسبه سرشکن بیمه</div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => handleSwitchBasis('full_30')}
                  className={`py-2 px-2.5 rounded-xl border font-bold text-[11px] transition-all ${
                    rateBasis === 'full_30'
                      ? 'bg-[#62205f] text-white border-[#62205f]'
                      : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
                  }`}
                >
                  کل فیش پرداختی (۳۰٪)
                </button>
                <button
                  type="button"
                  onClick={() => handleSwitchBasis('employer_23')}
                  className={`py-2 px-2.5 rounded-xl border font-bold text-[11px] transition-all ${
                    rateBasis === 'employer_23'
                      ? 'bg-[#62205f] text-white border-[#62205f]'
                      : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
                  }`}
                >
                  فقط سهم کارفرما و بیکاری (۲۳٪)
                </button>
              </div>
            </div>

            <div className="p-3 rounded-2xl bg-[#fcfaff] border border-[#e5dde8] space-y-2">
              <div className="font-bold text-[#341648]">نحوه ثبت سند هزینه در دفاتر مدارس</div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => setExpenseMode('per_school')}
                  className={`py-2 px-2.5 rounded-xl border font-bold text-[11px] transition-all ${
                    expenseMode === 'per_school'
                      ? 'bg-emerald-700 text-white border-emerald-700'
                      : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
                  }`}
                >
                  یک سند تجمیعی برای هر مدرسه
                </button>
                <button
                  type="button"
                  onClick={() => setExpenseMode('per_staff')}
                  className={`py-2 px-2.5 rounded-xl border font-bold text-[11px] transition-all ${
                    expenseMode === 'per_staff'
                      ? 'bg-emerald-700 text-white border-emerald-700'
                      : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
                  }`}
                >
                  سند جداگانه برای هر کارمند
                </button>
              </div>
            </div>
          </div>

          {/* Difference Reconciliation Bar */}
          {rows.length > 0 && Math.abs(diffAmount) > 10 && (
            <div className="p-3 rounded-2xl bg-amber-50 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="text-amber-900 font-semibold">
                اختلاف بین جمع ردیف‌ها (<strong className="tabular-nums">{formatRial(rowsSum)}</strong>) و مبلغ کل فیش (<strong className="tabular-nums">{formatRial(actualPaid)}</strong>):{' '}
                <strong className="tabular-nums">{formatRial(Math.abs(diffAmount))} ریال</strong>
              </div>
              <button
                type="button"
                onClick={handleAdjustProportionally}
                className="px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-[11px] shrink-0"
              >
                سرشکن متناسب اختلاف روی ردیف‌ها
              </button>
            </div>
          )}

          {/* Live Per-School Totals Summary */}
          {schoolTotals.length > 0 && (
            <div className="rounded-2xl border border-[#e5dde8] bg-white p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="font-black text-[#341648] flex items-center gap-1.5">
                  <Building2 className="w-4 h-4 text-[#62205f]" />
                  <span>خلاصه سرشکن بیمه به تفکیک مدارس ({toPersianDigits(includedRows.length)} نفر)</span>
                </h4>
                <span className="font-black text-emerald-800 tabular-nums">
                  جمع کل: {formatRial(rowsSum)} ریال
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {schoolTotals.map((st) => (
                  <div
                    key={st.school_id}
                    className="rounded-xl border border-gray-100 bg-[#fcfaff] p-2.5 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-[#341648] truncate">{st.school_name}</div>
                      <div className="text-[10.5px] text-gray-500 tabular-nums">{toPersianDigits(st.count)} نفر پرسنل</div>
                    </div>
                    <div className="text-left shrink-0 tabular-nums">
                      <div className="font-black text-indigo-900">{formatRial(st.amount)}</div>
                      <div className="text-[10px] text-gray-400">{tomanHint(st.amount)}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Employee Rows Header */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex items-center gap-2 font-bold text-[#341648]">
              <span>فهرست کارکنان لیست بیمه ({toPersianDigits(rows.length)} ردیف)</span>
              {unmatchedCount > 0 && (
                <span className="px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200 text-[10.5px]">
                  {toPersianDigits(unmatchedCount)} تطبیق‌نشده
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={handleAddManualRow}
              className="px-3 py-1.5 rounded-xl border border-[#d7c6df] bg-white hover:bg-[#f6eff8] text-[#341648] font-bold flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>افزودن دستی ردیف</span>
            </button>
          </div>

          {/* Employee Rows List */}
          {rows.length === 0 ? (
            <div className="rounded-2xl border border-gray-200 bg-gray-50 p-8 text-center text-gray-500">
              پس از انتخاب فایل PDF بیمه، اسامی و مبالغ دقیق کارکنان جهت بررسی و تخصیص به مدارس در اینجا نمایش داده می‌شوند.
            </div>
          ) : (
            <div className="space-y-2">
              {rows.map((r, rowIndex) => {
                const badge = MATCH_BADGE[r.match_confidence || 'none'];
                const isMultiSplit = Boolean(r.splits && r.splits.length > 0);
                const splitSum = isMultiSplit ? r.splits!.reduce((s, sp) => s + Number(sp.amount || 0), 0) : r.total_rial;
                return (
                  <div
                    key={r.row_id}
                    className={`rounded-2xl border p-3 transition-colors space-y-2 ${
                      r.included ? 'bg-white border-[#e5dde8]' : 'bg-gray-50 border-gray-200 opacity-65'
                    }`}
                  >
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5 items-center">
                      {/* Identity */}
                      <div className="lg:col-span-4 flex items-start gap-2 min-w-0">
                        <input
                          type="checkbox"
                          checked={r.included}
                          onChange={(e) => updateRow(r.row_id, { included: e.target.checked })}
                          className="mt-1 rounded accent-[#62205f]"
                        />
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="px-1.5 py-0.5 rounded bg-gray-100 text-gray-600 text-[10px] font-bold tabular-nums shrink-0">
                              {toPersianDigits(r.row_number || rowIndex + 1)}
                            </span>
                            <span className="font-bold text-[#341648] truncate">{r.full_name}</span>
                            <span className={`px-1.5 py-0.5 rounded border text-[9.5px] font-bold ${badge.cls}`}>
                              {badge.label}
                            </span>
                          </div>
                          <div className="flex flex-wrap gap-x-2 text-[10.5px] text-gray-500 font-mono">
                            {r.national_id && <span>ملی: {r.national_id}</span>}
                            {r.insurance_code && <span>بیمه: {r.insurance_code}</span>}
                            {r.days_worked ? <span className="font-sans">{toPersianDigits(r.days_worked)} روز</span> : null}
                          </div>
                          <div className="text-[10px] text-gray-400 tabular-nums">
                            ۷٪: {formatRial(r.employee_share_rial)} · ۲۰٪: {formatRial(r.employer_share_rial)} · ۳٪: {formatRial(r.unemployment_rial)}
                          </div>
                        </div>
                      </div>

                      {/* Staff Match Selector */}
                      <div className="lg:col-span-3">
                        <label className="block lg:hidden text-[10px] font-bold text-gray-500 mb-0.5">اتصال به پرسنل</label>
                        <select
                          value={r.staff_id || 0}
                          onChange={(e) => handleStaffSelect(r.row_id, Number(e.target.value))}
                          className="w-full px-2.5 py-2 rounded-xl border border-gray-200 bg-[#fcfafd] text-[11px] font-semibold"
                        >
                          <option value={0}>— بدون اتصال به پرونده —</option>
                          {staffMembers.map((st) => (
                            <option key={st.id} value={st.id}>
                              {st.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      {/* School Assignment + Multi-school split */}
                      <div className="lg:col-span-3 flex items-center gap-1.5">
                        {isMultiSplit ? (
                          <button
                            type="button"
                            onClick={() => openSplitEditor(r)}
                            className="flex-1 px-2.5 py-2 rounded-xl border border-purple-300 bg-purple-50 text-purple-900 font-bold text-[11px] text-right truncate"
                          >
                            تقسیم بین {toPersianDigits(r.splits!.length)} مدرسه
                          </button>
                        ) : (
                          <select
                            value={r.school_id || 0}
                            onChange={(e) => updateRow(r.row_id, { school_id: Number(e.target.value) || undefined })}
                            className="flex-1 min-w-0 px-2.5 py-2 rounded-xl border border-gray-200 bg-[#fcfafd] text-[11px] font-semibold"
                          >
                            <option value={0}>انتخاب مدرسه...</option>
                            {activeSchools.map((sc) => (
                              <option key={sc.id} value={sc.id}>
                                {sc.name}
                              </option>
                            ))}
                          </select>
                        )}
                        <button
                          type="button"
                          onClick={() => openSplitEditor(r)}
                          title="تقسیم بین چند مدرسه"
                          className="p-2 rounded-xl border border-gray-200 bg-white hover:bg-purple-50 text-purple-800 shrink-0"
                        >
                          <Split className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {/* Amount + Delete */}
                      <div className="lg:col-span-2 flex items-center gap-1.5">
                        <input
                          type="text"
                          dir="ltr"
                          inputMode="numeric"
                          value={fmtInput(r.total_rial)}
                          onChange={(e) =>
                            updateRow(r.row_id, { total_rial: parseMoney(e.target.value) })
                          }
                          className="w-full px-2.5 py-2 rounded-xl border border-gray-200 bg-[#fcfafd] font-mono font-bold text-[11px] text-left"
                        />
                        <button
                          type="button"
                          onClick={() => setRows((prev) => prev.filter((x) => x.row_id !== r.row_id))}
                          className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 shrink-0"
                          title="حذف ردیف"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {/* Expandable Multi-school Split Editor */}
                    {expandedSplitRowId === r.row_id && r.splits && (
                      <div className="mt-2 p-3 rounded-xl bg-purple-50/70 border border-purple-200 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                          <span className="font-bold text-purple-950">تقسیم مبلغ بیمه بین چند مدرسه</span>
                          <div className="flex items-center gap-2">
                            <span
                              className={`font-bold tabular-nums ${
                                Math.abs(splitSum - r.total_rial) <= 10 ? 'text-emerald-700' : 'text-rose-700'
                              }`}
                            >
                              جمع: {formatRial(splitSum)} از {formatRial(r.total_rial)}
                            </span>
                            <button
                              type="button"
                              onClick={() => updateRow(r.row_id, { splits: undefined })}
                              className="text-rose-700 underline font-bold"
                            >
                              تک‌مدرسه
                            </button>
                          </div>
                        </div>
                        <div className="space-y-1.5">
                          {r.splits.map((sp, idx) => (
                            <div key={idx} className="flex items-center gap-2">
                              <select
                                value={sp.school_id}
                                onChange={(e) => {
                                  const next = [...r.splits!];
                                  const sid = Number(e.target.value);
                                  next[idx] = {
                                    ...next[idx],
                                    school_id: sid,
                                    school_name: activeSchools.find((s) => s.id === sid)?.name || '',
                                  };
                                  updateRow(r.row_id, { splits: next });
                                }}
                                className="flex-1 px-2 py-1.5 rounded-lg border border-purple-200 bg-white text-[11px]"
                              >
                                {activeSchools.map((sc) => (
                                  <option key={sc.id} value={sc.id}>
                                    {sc.name}
                                  </option>
                                ))}
                              </select>
                              <input
                                type="text"
                                dir="ltr"
                                inputMode="numeric"
                                value={fmtInput(sp.amount)}
                                onChange={(e) => {
                                  const next = [...r.splits!];
                                  next[idx] = { ...next[idx], amount: parseMoney(e.target.value) };
                                  updateRow(r.row_id, { splits: next });
                                }}
                                className="w-32 px-2 py-1.5 rounded-lg border border-purple-200 bg-white font-mono text-[11px]"
                              />
                              {r.splits!.length > 2 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const next = r.splits!.filter((_, i) => i !== idx);
                                    updateRow(r.row_id, { splits: next });
                                  }}
                                  className="p-1 text-rose-600"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            const nextSchool =
                              activeSchools.find((sc) => !r.splits!.some((s) => s.school_id === sc.id)) ||
                              activeSchools[0];
                            if (!nextSchool) return;
                            updateRow(r.row_id, {
                              splits: [
                                ...r.splits!,
                                { school_id: nextSchool.id, school_name: nextSchool.name, amount: 0 },
                              ],
                            });
                          }}
                          className="text-[11px] font-bold text-purple-800 hover:underline flex items-center gap-1"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>افزودن مدرسه دیگر</span>
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Sticky Footer */}
        <div className="px-5 py-3.5 bg-[#fcfaff] border-t border-[#e5dde8] flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 text-xs">
            <label className="inline-flex items-center gap-1.5 font-semibold text-gray-700 cursor-pointer">
              <span>محل پرداخت:</span>
              <select
                value={source}
                onChange={(e) => setSource(e.target.value as 'bank' | 'own')}
                className="px-2 py-1 rounded-lg border border-gray-200 bg-white font-bold"
              >
                <option value="bank">حساب بانکی مجموعه</option>
                <option value="own">حساب شخصی مدیر</option>
              </select>
            </label>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold text-xs"
            >
              انصراف
            </button>
            <button
              type="button"
              disabled={saving || includedRows.length === 0}
              onClick={() => void handleSave()}
              className="px-5 py-2.5 rounded-xl text-white font-bold text-xs flex items-center gap-1.5 shadow-xs hover:brightness-110 disabled:opacity-50"
              style={{ backgroundColor: accentColor }}
            >
              {saving ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>در حال ثبت...</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4" />
                  <span>ثبت نهایی سرشکن ({formatRial(rowsSum)} ریال)</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

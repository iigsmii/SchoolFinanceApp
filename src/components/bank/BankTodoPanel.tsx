import React, { useState } from 'react';
import { AlertTriangle, BellRing, ChevronDown, ChevronUp, Eraser } from 'lucide-react';
import type { BankTransaction, School } from '../../types';
import { isShaparakAggregateRow, type AccountReport, type ResponsibleGroup } from '../../utils/bankReconcile';
import { formatRial, jalaliFromGregorian } from '../../utils/jalali';

export interface ShaparakSummary {
  /** Aggregates fully explained by imported card-reader rows. */
  settledCount: number;
  settledTotal: number;
  /** Aggregates whose card-reader rows were not imported (they cannot exist without them). */
  missing: BankTransaction[];
  /** Card-reader rows whose settlement day already passed but that no aggregate deposit explains. */
  unmatchedDetails?: { day: string; terminal: string; gross: number; count: number }[];
}

interface Props {
  report: AccountReport;
  shaparak?: ShaparakSummary;
  schools: School[];
  busy: boolean;
  isSenior: boolean;
  accentColor?: string;
  onResolve: (row: BankTransaction) => void;
  onNotify: () => void;
  onRegisterTerminal: (terminal: string, schoolIds: number[]) => void;
  onCleanTags: () => void;
}

const PAGE = 15;

const kindStyle: Record<ResponsibleGroup['kind'], { text: string; label: string }> = {
  petty: { text: 'text-sky-700', label: 'کارت تن‌خواه' },
  school: { text: 'text-teal-700', label: 'مدرسه' },
  shared: { text: 'text-indigo-700', label: 'پایانه مشترک' },
  unassigned: { text: 'text-amber-700', label: 'نامشخص' },
};

const GroupCard: React.FC<{
  group: ResponsibleGroup;
  onResolve: (row: BankTransaction) => void;
  defaultOpen: boolean;
  accentColor: string;
}> = ({ group, onResolve, defaultOpen, accentColor }) => {
  const [open, setOpen] = useState(defaultOpen);
  const [shown, setShown] = useState(PAGE);
  const style = kindStyle[group.kind];
  const rows = [...group.rows].sort((a, b) => b.date.localeCompare(a.date));

  return (
    <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="w-full flex items-center justify-between gap-3 px-4 py-3.5 text-right hover:bg-slate-50/70 transition-colors"
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold">
            <span className={style.text}>{style.label}</span>
            <span aria-hidden="true" className="text-slate-300">·</span>
            <span className="text-slate-500 tabular-nums">{group.rows.length.toLocaleString('fa-IR')} ردیف</span>
          </div>
          <div className="font-bold text-slate-900 text-sm break-words leading-snug mt-0.5">{group.title}</div>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <span className="text-xs font-bold text-slate-800 tabular-nums whitespace-nowrap">
            {formatRial(group.total)} <span className="font-normal text-slate-500">ریال</span>
          </span>
          {open ? <ChevronUp className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-slate-400" />}
        </div>
      </button>

      {open && (
        <div className="border-t border-slate-100 divide-y divide-slate-100">
          {rows.slice(0, shown).map((row) => {
            const isOut = row.direction === 'withdrawal';
            return (
              <div key={row.id} className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-slate-50/50">
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                    <span className={`font-bold tabular-nums ${isOut ? 'text-rose-700' : 'text-teal-700'}`}>
                      {isOut ? '-' : '+'}
                      {formatRial(Number(row.amount))} ریال
                    </span>
                    <span className="text-[11px] text-slate-500">
                      {isOut ? 'برداشت' : row.direction === 'pos_sale' ? 'پوز' : 'واریز'}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500 tabular-nums break-words">
                    {jalaliFromGregorian(row.date)}
                    {row.terminal_number ? ` · پایانه ${row.terminal_number}` : ''}
                    {row.tracking_code && row.tracking_code !== 'بانکی' ? ` · پیگیری ${row.tracking_code}` : ''}
                    {row.reference_number ? ` · ارجاع ${row.reference_number}` : ''}
                    {row.pos_reference_code ? ` · حواله ${row.pos_reference_code}` : ''}
                  </div>
                  {row.description && <div className="text-[11px] text-slate-400 truncate">{row.description}</div>}
                </div>
                {isShaparakAggregateRow(row) ? (
                  <span className="shrink-0 text-[11px] font-medium text-amber-800 whitespace-nowrap">
                    ریز پوز وارد نشده
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => onResolve(row)}
                    className="shrink-0 min-h-[36px] px-3.5 rounded-xl text-white text-xs font-bold hover:opacity-90 active:scale-95 transition-all"
                    style={{ backgroundColor: accentColor }}
                  >
                    ثبت
                  </button>
                )}
              </div>
            );
          })}
          {rows.length > shown && (
            <button
              type="button"
              onClick={() => setShown(shown + PAGE)}
              className="w-full py-3 text-xs font-semibold text-slate-600 hover:bg-slate-50 transition-colors"
            >
              نمایش {Math.min(PAGE, rows.length - shown).toLocaleString('fa-IR')} ردیف بیشتر
            </button>
          )}
        </div>
      )}
    </div>
  );
};

const UnknownTerminalRow: React.FC<{
  terminal: string;
  count: number;
  total: number;
  schools: School[];
  onRegister: (terminal: string, schoolIds: number[]) => void;
  disabled: boolean;
}> = ({ terminal, count, total, schools, onRegister, disabled }) => {
  const [picked, setPicked] = useState<number[]>([]);
  const toggle = (id: number) => setPicked((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  return (
    <div className="bg-white rounded-xl border border-amber-200/80 p-3 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-sm font-bold text-slate-900 font-mono tabular-nums" dir="ltr">{terminal}</div>
          <div className="text-[11px] text-slate-500 tabular-nums">
            {count.toLocaleString('fa-IR')} ردیف · {formatRial(total)} ریال
          </div>
        </div>
        <button
          type="button"
          disabled={!picked.length || disabled}
          onClick={() => onRegister(terminal, picked)}
          className="min-h-[36px] px-3.5 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-40 text-white text-xs font-bold shrink-0"
        >
          ثبت پایانه
        </button>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {schools.filter((s) => s.active !== false).map((s) => (
          <button
            key={s.id}
            type="button"
            onClick={() => toggle(s.id)}
            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border transition-colors ${
              picked.includes(s.id)
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
            }`}
          >
            {s.name}
          </button>
        ))}
      </div>
    </div>
  );
};

export const BankTodoPanel: React.FC<Props> = ({
  report,
  shaparak,
  schools,
  busy,
  isSenior,
  accentColor = '#62205f',
  onResolve,
  onNotify,
  onRegisterTerminal,
  onCleanTags,
}) => {
  const schoolName = (id: number) => schools.find((s) => s.id === id)?.name || `مدرسه ${id}`;
  const notifiable = report.groups.filter((g) => g.kind !== 'unassigned').reduce((n, g) => n + g.rows.length, 0);
  const petty = report.groups.filter((g) => g.kind === 'petty');
  const pettyTotal = petty.reduce((n, g) => n + g.rows.length, 0);
  const [showShaparakDetails, setShowShaparakDetails] = useState(false);

  return (
    <section className="space-y-4">
      {/* Compact Summary Bar */}
      <div className="bg-white rounded-2xl border border-slate-200 px-4 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-bold text-slate-900 text-sm sm:text-base">
            {report.unregisteredCount
              ? `${report.unregisteredCount.toLocaleString('fa-IR')} تراکنش ثبت‌نشده در این حساب`
              : 'همه تراکنش‌های این حساب تطبیق شده‌اند'}
          </h2>
          {report.unregisteredCount > 0 ? (
            <div className="text-xs text-slate-500 mt-1 tabular-nums flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
              <span>مجموع {formatRial(report.unregisteredTotal)} ریال</span>
              <span aria-hidden="true">·</span>
              <span>{pettyTotal.toLocaleString('fa-IR')} تن‌خواه</span>
              <span aria-hidden="true">·</span>
              <span>{notifiable.toLocaleString('fa-IR')} دارای مدیر مشخص</span>
            </div>
          ) : (
            <p className="text-xs text-slate-500 mt-0.5">مورد بازی برای ثبت در دفاتر وجود ندارد.</p>
          )}
        </div>
        {isSenior && report.unregisteredCount > 0 && (
          <button
            type="button"
            disabled={busy}
            onClick={onNotify}
            className="min-h-[40px] shrink-0 inline-flex items-center justify-center gap-2 px-4 rounded-xl disabled:opacity-50 text-white text-xs font-bold hover:opacity-90 active:scale-95 transition-all"
            style={{ backgroundColor: accentColor }}
          >
            <BellRing className="w-4 h-4 shrink-0" />
            <span>{busy ? 'در حال ارسال…' : 'اطلاع به مدیران'}</span>
          </button>
        )}
      </div>

      {/* Collapsible Shaparak Summary */}
      {shaparak && (shaparak.missing.length > 0 || shaparak.settledCount > 0) && (
        <div className={`rounded-2xl border px-4 py-3 text-xs ${shaparak.missing.length ? 'bg-amber-50/70 border-amber-200 text-amber-950' : 'bg-teal-50/70 border-teal-200 text-teal-950'}`}>
          <button
            type="button"
            onClick={() => setShowShaparakDetails((v) => !v)}
            className="w-full flex items-center justify-between gap-2 text-right font-semibold"
          >
            <span className="tabular-nums">
              واریزهای شاپرک تجمیعی
              {shaparak.settledCount > 0 ? ` · ${shaparak.settledCount.toLocaleString('fa-IR')} تسویه‌شده` : ''}
              {shaparak.missing.length > 0 ? ` · ${shaparak.missing.length.toLocaleString('fa-IR')} بدون ریز پوز` : ''}
            </span>
            {showShaparakDetails ? <ChevronUp className="w-4 h-4 shrink-0 opacity-70" /> : <ChevronDown className="w-4 h-4 shrink-0 opacity-70" />}
          </button>
          {showShaparakDetails && (
            <div className="mt-2.5 pt-2.5 border-t border-current/10 space-y-2 leading-6">
              {shaparak.settledCount > 0 && (
                <p>
                  {shaparak.settledCount.toLocaleString('fa-IR')} واریز تجمیعی ({formatRial(shaparak.settledTotal)} ریال) با ریز تراکنش‌های کارتخوان وصل شد و دوباره در جمع‌ها نمی‌آید.
                </p>
              )}
              {shaparak.missing.length > 0 && (
                <>
                  <p>
                    {shaparak.missing.length.toLocaleString('fa-IR')} واریز تجمیعی ({formatRial(shaparak.missing.reduce((n, r) => n + Number(r.amount || 0), 0))} ریال) هنوز ریز تراکنش پوز ندارد. گزارش پوز روزهای قبل را وارد کنید:
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {Object.entries(
                      shaparak.missing.reduce<Record<string, { total: number; count: number }>>((acc, r) => {
                        const day = acc[r.date] || { total: 0, count: 0 };
                        day.total += Number(r.amount || 0);
                        day.count += 1;
                        acc[r.date] = day;
                        return acc;
                      }, {}),
                    ).sort(([a], [b]) => a.localeCompare(b)).map(([d, v]) => (
                      <span key={d} className="px-2 py-1 rounded-lg bg-white border border-amber-200 text-[11px] font-medium tabular-nums">
                        {jalaliFromGregorian(d)} · {formatRial(v.total)}
                        {v.count > 1 ? ` (${v.count.toLocaleString('fa-IR')})` : ''}
                      </span>
                    ))}
                  </div>
                  {shaparak.unmatchedDetails && shaparak.unmatchedDetails.length > 0 && (
                    <p className="text-[11px] opacity-85">
                      {shaparak.unmatchedDetails.reduce((n, g) => n + g.count, 0).toLocaleString('fa-IR')} تراکنش کارتخوان ({formatRial(shaparak.unmatchedDetails.reduce((n, g) => n + g.gross, 0))} ریال) نیز هنوز به واریز تجمیعی وصل نشده‌اند.
                    </p>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      )}

      {/* Unknown Terminals */}
      {report.unknownTerminals.length > 0 && (
        <div className="bg-amber-50/70 border border-amber-200 rounded-2xl p-4 space-y-3">
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <h3 className="font-bold text-amber-950 text-xs sm:text-sm">پایانه‌های ثبت‌نشده ({report.unknownTerminals.length.toLocaleString('fa-IR')})</h3>
              <p className="text-[11px] text-amber-900 mt-0.5">
                مدرسه‌ی هر پایانه را مشخص کنید تا ردیف‌ها به مدیر مربوط برسد.
              </p>
            </div>
          </div>
          {isSenior ? (
            <div className="space-y-2">
              {report.unknownTerminals.map((t) => (
                <UnknownTerminalRow key={t.terminal} {...t} schools={schools} onRegister={onRegisterTerminal} disabled={busy} />
              ))}
            </div>
          ) : (
            <p className="text-xs text-amber-900">ثبت پایانه فقط توسط مدیر ارشد انجام می‌شود.</p>
          )}
        </div>
      )}

      {/* Foreign POS Rows */}
      {report.foreignRows.length > 0 && (
        <div className="bg-slate-50 border border-slate-200 rounded-2xl px-4 py-3 text-xs text-slate-700">
          <span className="font-bold text-slate-900">
            {report.foreignRows.length.toLocaleString('fa-IR')} ردیف پوز متعلق به حساب دیگری است
          </span>
          <span className="mr-1.5 text-slate-500">
            (پایانه‌ها: {Array.from(new Set(report.foreignRows.map((r) => r.terminal_number))).join('، ')})
          </span>
        </div>
      )}

      {/* Shared Terminals */}
      {report.sharedTerminals.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-2">
          <h3 className="font-bold text-slate-900 text-xs">پایانه‌های مشترک بین چند مدرسه</h3>
          <div className="divide-y divide-slate-100">
            {report.sharedTerminals.map((t) => (
              <div key={t.terminal} className="py-1.5 text-xs flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono font-bold text-slate-800" dir="ltr">{t.terminal}</span>
                <span className="text-slate-600 tabular-nums">
                  {t.schoolIds.map(schoolName).join(' / ')} · {t.count.toLocaleString('fa-IR')} ردیف
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Responsible Groups */}
      {report.groups.length > 0 && (
        <div className="space-y-2.5">
          <div className="text-xs font-semibold text-slate-500 px-1">
            به تفکیک مسئول · کارت‌های تن‌خواه در اولویت
          </div>
          {report.groups.map((g, i) => (
            <GroupCard key={g.key} group={g} onResolve={onResolve} defaultOpen={i === 0} accentColor={accentColor} />
          ))}
        </div>
      )}

      {isSenior && (
        <div className="flex justify-end pt-1">
          <button
            type="button"
            disabled={busy}
            onClick={onCleanTags}
            className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-500 hover:text-rose-700 disabled:opacity-50 transition-colors"
          >
            <Eraser className="w-3.5 h-3.5" />
            <span>پاک‌سازی برچسب‌های اشتباه قدیمی</span>
          </button>
        </div>
      )}
    </section>
  );
};

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  GraduationCap,
  HeartHandshake,
  Landmark,
  Receipt,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Users,
  X,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { useApp } from '../../context/AppContext';
import { Header } from '../Header';
import SchoolSelect from '../SchoolSelect';
import { JalaliDatePicker } from '../JalaliDatePicker';
import { ComplexContributionModal } from '../ComplexContributionModal';
import { postToAppsScript } from '../../services/googleSheets';
import { formatRial, jalaliFromGregorian, jalaliToIso, latinDigits, todayGregorian } from '../../utils/jalali';
import { setNavHint } from '../../utils/alerts';
import { userAssignedSchoolIds } from '../../utils/staffHelpers';
import type { User } from '../../types';
import { idbGet, idbSet } from '../../services/idb';
import { type PettyCardRule, type PosAccountRule, type PosTerminalRule } from '../../utils/bankReconcile';
import { groupShaparakSettlements } from '../../utils/shaparakSettlement';
import {
  buildManagerFilterOptions,
  DEFAULT_KNOWN_PETTY_CARDS,
  filterActionableTodoRows,
  mergeTodoWithBank,
  normalizePersonName,
  resolveRowManagerNames,
  rowMatchesManagerOption,
  synthesizeLocalTodoRows,
  type TodoRow,
} from '../../utils/bankTodoHelpers';

const PAGE_STEP = 50;

const directionLabel = (v?: string) =>
  v === 'withdrawal'
    ? 'برداشت'
    : v === 'pos_sale'
    ? 'فروش پایانه'
    : v === 'deposit'
    ? 'واریز'
    : 'نامشخص';

const kindLabel = (v?: string) =>
  v === 'petty'
    ? 'کارت تن‌خواه'
    : v === 'shared'
    ? 'پایانه مشترک'
    : v === 'school'
    ? 'مدرسه'
    : 'بدون مسئول مشخص';

function readStoredJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

function shiftIsoDays(isoDate: string, deltaDays: number): string {
  const m = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return '';
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + deltaDays));
  return d.toISOString().slice(0, 10);
}

export const BankTodoScreen: React.FC = () => {
  const {
    currentUser,
    schools,
    users,
    transactions,
    bankTransactions,
    bankAccounts,
    refreshBankData,
    setCurrentScreen,
    accentColor,
  } = useApp();
  const isSenior = currentUser?.role === 'senior' || currentUser?.role === 'admin';
  const allowedSchoolIds = useMemo(() => userAssignedSchoolIds(currentUser, schools), [currentUser, schools]);

  const [rows, setRows] = useState<TodoRow[]>([]);
  const [dataSource, setDataSource] = useState<'none' | 'cache' | 'live'>('none');
  const [extraManagers, setExtraManagers] = useState<User[]>([]);
  const [pettyCards, setPettyCards] = useState<PettyCardRule[]>(() => {
    const stored = readStoredJson<PettyCardRule[]>('school_finance_petty_cards', []);
    return Array.isArray(stored) && stored.length > 0 ? stored : DEFAULT_KNOWN_PETTY_CARDS;
  });
  const [posTerminals, setPosTerminals] = useState<PosTerminalRule[]>(() =>
    readStoredJson<PosTerminalRule[]>('school_finance_pos_terminals', [])
  );
  const [posAccounts, setPosAccounts] = useState<PosAccountRule[]>(() =>
    readStoredJson<PosAccountRule[]>('school_finance_pos_accounts', [])
  );
  const [excludedSuffixes, setExcludedSuffixes] = useState<string[]>(() =>
    readStoredJson<string[]>('school_finance_excluded_account_suffixes', ['009'])
  );

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [warning, setWarning] = useState('');
  const [actionNotice, setActionNotice] = useState<{ text: string; type: 'success' | 'info' } | null>(null);
  const [selectedSchool, setSelectedSchool] = useState<number>(
    isSenior ? 0 : Number(currentUser?.school_id || allowedSchoolIds[0] || 0)
  );
  const [selectedManager, setSelectedManager] = useState('all');
  const [kind, setKind] = useState('all');
  const [direction, setDirection] = useState('all');
  const [account, setAccount] = useState('all');
  const [fromJalali, setFromJalali] = useState('');
  const [toJalali, setToJalali] = useState('');
  const [hideShaparak, setHideShaparak] = useState(false);
  const [sortBy, setSortBy] = useState<'date_desc' | 'date_asc' | 'amount_desc' | 'amount_asc'>('date_desc');
  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState<number[]>([]);
  const [visibleCount, setVisibleCount] = useState(PAGE_STEP);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copiedSummary, setCopiedSummary] = useState(false);

  const [contributionRow, setContributionRow] = useState<TodoRow | null>(null);

  const cacheKey = `bank_todo_rows_${String(currentUser?.id || 'unknown')}`;

  // `refreshBankData` is a new function on every provider render. Keeping it (and the row count) out of
  // `load`'s dependencies stops the whole to-do list from being re-fetched after every state change.
  const refreshBankDataRef = useRef(refreshBankData);
  refreshBankDataRef.current = refreshBankData;
  const bankRowCountRef = useRef(bankTransactions.length);
  bankRowCountRef.current = bankTransactions.length;

  const load = useCallback(
    async (force = false) => {
      setLoading(true);
      setError('');
      setWarning('');

      const withTimeout = <T,>(promise: Promise<T>, ms: number, fallback: T) =>
        Promise.race<T>([
          promise,
          new Promise<T>((resolve) => window.setTimeout(() => resolve(fallback), ms)),
        ]);

      if (!force) {
        try {
          const cached = await withTimeout(
            idbGet<{ rows: TodoRow[]; savedAt: number }>(cacheKey),
            1500,
            undefined
          );
          if (cached && Array.isArray(cached.rows) && cached.rows.length > 0) {
            setRows(cached.rows);
            setDataSource((prev) => (prev === 'live' ? 'live' : 'cache'));
          }
        } catch (e) {
          console.warn('Could not read bank todo cache', e);
        }
      }

      // Fetch rules + managers in parallel so complete managers/card-owners are always loaded.
      // Note: Do NOT trigger full `refreshBankData()` before `bank_todo` finishes, so GAS does not hit execution contention.
      const rulesPromise = isSenior
        ? postToAppsScript({ action: 'bank_rules_get' })
            .then((res) => {
              if (!res?.success || !res.rules) return;
              const rules = res.rules;
              if (Array.isArray(rules.pettyCashCards) && rules.pettyCashCards.length > 0) {
                const normalizedCards: PettyCardRule[] = rules.pettyCashCards.map((c: any) => ({
                  card: String(c.card || ''),
                  managerName: String(c.managerName || c.manager_name || ''),
                  managerId: c.managerId ?? c.manager_id,
                  accountSuffix: String(c.accountSuffix || ''),
                  bankAccountId: Number(c.bankAccountId || 0),
                  schoolId: Number(c.schoolId || 0),
                  active: c.active !== false,
                }));
                setPettyCards(normalizedCards);
                try {
                  localStorage.setItem('school_finance_petty_cards', JSON.stringify(normalizedCards));
                } catch {
                  /* ignore */
                }
              }
              if (Array.isArray(rules.posTerminals)) {
                const terms: PosTerminalRule[] = rules.posTerminals.map((t: any) => ({
                  terminal: String(t.terminal || ''),
                  schoolId: Number(t.schoolId || 0),
                  schoolName: t.schoolName,
                }));
                setPosTerminals(terms);
                try {
                  localStorage.setItem('school_finance_pos_terminals', JSON.stringify(terms));
                } catch {
                  /* ignore */
                }
              }
              if (Array.isArray(rules.posAccounts)) {
                const accs: PosAccountRule[] = rules.posAccounts
                  .map((x: any) => ({ schoolId: Number(x.schoolId || 0), bankAccountId: Number(x.bankAccountId || 0) }))
                  .filter((x: PosAccountRule) => x.schoolId > 0 && x.bankAccountId > 0);
                setPosAccounts(accs);
                try {
                  localStorage.setItem('school_finance_pos_accounts', JSON.stringify(accs));
                } catch {
                  /* ignore */
                }
              }
              if (Array.isArray(rules.excludedAccountSuffixes) && rules.excludedAccountSuffixes.length > 0) {
                setExcludedSuffixes(rules.excludedAccountSuffixes.map(String));
              }
            })
            .catch(() => {})
        : postToAppsScript({ action: 'my_petty_cash_cards' })
            .then((res) => {
              if (!res?.success) return;

              if (Array.isArray(res.cards)) {
                const mine: PettyCardRule[] = res.cards.map((c: any) => ({
                  card: String(c.card || ''),
                  managerName: String(c.managerName || currentUser?.name || ''),
                  managerId: c.managerId ?? currentUser?.id,
                  accountSuffix: String(c.accountSuffix || ''),
                  bankAccountId: Number(c.bankAccountId || 0),
                  schoolId: Number(c.schoolId || 0),
                  active: c.active !== false,
                }));
                setPettyCards((prev) => {
                  const merged = [...mine];
                  for (const p of prev) {
                    if (!merged.some((m) => m.card === p.card)) merged.push(p);
                  }
                  try { localStorage.setItem('school_finance_petty_cards', JSON.stringify(merged)); } catch {}
                  return merged;
                });
              }

              // Managers also need the POS registry locally; without it offline fallback
              // can classify petty cards but cannot recognize POS terminals or shared terminals.
              if (Array.isArray(res.posTerminals)) {
                const terms: PosTerminalRule[] = res.posTerminals.map((t: any) => ({
                  terminal: String(t.terminal || t.terminal_number || ''),
                  schoolId: Number(t.schoolId || t.school_id || 0),
                  schoolName: t.schoolName || t.school_name || '',
                }));
                setPosTerminals(terms);
                try { localStorage.setItem('school_finance_pos_terminals', JSON.stringify(terms)); } catch {}
              }
              if (Array.isArray(res.posAccounts)) {
                const accs: PosAccountRule[] = res.posAccounts
                  .map((x: any) => ({ schoolId: Number(x.schoolId || x.school_id || 0), bankAccountId: Number(x.bankAccountId || x.bank_account_id || 0) }))
                  .filter((x: PosAccountRule) => x.schoolId > 0 && x.bankAccountId > 0);
                setPosAccounts(accs);
                try { localStorage.setItem('school_finance_pos_accounts', JSON.stringify(accs)); } catch {}
              }
              if (Array.isArray(res.excludedAccountSuffixes) && res.excludedAccountSuffixes.length > 0) {
                const suffixes = res.excludedAccountSuffixes.map(String);
                setExcludedSuffixes(suffixes);
                try { localStorage.setItem('school_finance_excluded_account_suffixes', JSON.stringify(suffixes)); } catch {}
              }
            })
            .catch(() => {});

      const managersPromise = isSenior
        ? postToAppsScript({ action: 'managers' })
            .then((res) => {
              if (!res?.success || !Array.isArray(res.data)) return;
              const mapped: User[] = res.data.map((m: any, idx: number) => {
                const parsedIds = String(m.school_id || '')
                  .split(/[;,،；]/)
                  .map((v) => Number(v.trim()))
                  .filter((v) => Number.isFinite(v) && v > 0);
                return {
                  id: Number(m.id) || idx + 1,
                  name: String(m.name || 'مدیر'),
                  username: String(m.username || `user_${idx + 1}`),
                  role:
                    String(m.role || '').toLowerCase() === 'senior' ||
                    String(m.role || '').toLowerCase() === 'admin'
                      ? 'senior'
                      : 'manager',
                  school_id: parsedIds[0] || undefined,
                  school_ids: parsedIds,
                  active: m.active !== false && String(m.active) !== 'false',
                  petty_cash_card: String(m.petty_cash_card || ''),
                };
              });
              setExtraManagers(mapped);
            })
            .catch(() => {})
        : Promise.resolve();

      const allRows: TodoRow[] = [];
      let partialNotice = '';

      try {
        const pageSize = 2000;
        let offset = 0;
        let total = Number.POSITIVE_INFINITY;

        while (offset < total) {
          const result = (await withTimeout(
            postToAppsScript({ action: 'bank_todo', limit: pageSize, offset }) as Promise<{
              success?: boolean;
              data?: TodoRow[];
              error?: string;
              total?: number;
              has_more?: boolean;
              offset?: number;
            }>,
            65000,
            {
              success: false,
              error: 'پاسخی از سرویس بانک دریافت نشد؛ اطلاعات ذخیره‌شده دستگاه نمایش داده می‌شود.',
            }
          )) as any;

          if (!result?.success || !Array.isArray(result.data)) {
            if (allRows.length > 0) {
              partialNotice = 'ادامه دریافت صفحه‌بندی کامل نشد؛ ردیف‌های دریافت‌شده تا این لحظه نمایش داده می‌شوند.';
              break;
            }
            throw new Error(result?.error || 'دریافت فهرست زنده تراکنش‌ها ناموفق بود.');
          }
          if (result.offset !== undefined && Number(result.offset) !== offset) {
            if (allRows.length > 0) {
              partialNotice = 'بخشی از صفحه‌بندی سرور کامل نبود؛ ردیف‌های دریافتی نمایش داده می‌شوند.';
              break;
            }
            throw new Error('پاسخ صفحه‌بندی تراکنش‌های بانکی نامعتبر است.');
          }

          allRows.push(...result.data);
          if (
            offset === 0 &&
            Number(result.total ?? 0) > result.data.length &&
            result.has_more === undefined &&
            result.offset === undefined
          ) {
            partialNotice =
              'نسخه فعلی سرویس Google Apps Script محدود به یک صفحه است؛ بخش اول ردیف‌ها دریافت شد.';
            break;
          }

          total = Number(result.total ?? allRows.length);
          if (result.has_more === false || result.data.length === 0) break;
          offset += result.data.length;
          if (result.has_more === undefined && offset >= total) break;
        }

        await Promise.allSettled([rulesPromise, managersPromise]);
        setRows(allRows);
        setDataSource('live');
        if (partialNotice) setWarning(partialNotice);

        if (!partialNotice) {
          try {
            await idbSet(cacheKey, { rows: allRows, savedAt: Date.now() });
          } catch (cacheError) {
            console.warn('Could not persist complete bank todo cache', cacheError);
            setWarning((prev) => [prev, 'ذخیره نسخه آفلاین کامل روی گوشی انجام نشد.'].filter(Boolean).join(' '));
          }
        } else {
          setWarning((prev) => [prev, 'به‌دلیل ناقص بودن دریافت، نسخه کامل قبلی حافظه گوشی حفظ شد.'].filter(Boolean).join(' '));
        }
      } catch (e) {
        await Promise.allSettled([rulesPromise, managersPromise]);
        if (allRows.length > 0) {
          setRows(allRows);
          setDataSource('live');
          setWarning(e instanceof Error ? e.message : String(e));
        } else {
          setError(e instanceof Error ? e.message : String(e));
        }
      } finally {
        setLoading(false);
        // After primary bank_todo finishes, lazily populate bankTransactions if empty or explicitly forced
        if (force || bankRowCountRef.current === 0) {
          void refreshBankDataRef.current({ force }).catch(() => false);
        }
      }
    },
    [cacheKey, isSenior, currentUser?.id, currentUser?.name]
  );

  useEffect(() => {
    void load(false);
  }, [load]);

  const allKnownUsers = useMemo(() => {
    const map = new Map<string, User>();
    const add = (u: User) => {
      if (!u) return;
      const k = String(u.id);
      if (!map.has(k)) {
        map.set(k, u);
      } else {
        const prev = map.get(k)!;
        map.set(k, {
          ...prev,
          ...u,
          school_ids: u.school_ids?.length ? u.school_ids : prev.school_ids,
          petty_cash_card: u.petty_cash_card || prev.petty_cash_card,
        });
      }
    };
    users.forEach(add);
    extraManagers.forEach(add);
    if (currentUser) add(currentUser);
    return Array.from(map.values());
  }, [users, extraManagers, currentUser]);

  const bankById = useMemo(
    () => new Map(bankTransactions.map((b) => [Number(b.id), b])),
    [bankTransactions]
  );

  const shaparakSettledBankIds = useMemo(() => {
    const settled = new Set<number>();
    if (bankTransactions.length === 0) return settled;
    const res = groupShaparakSettlements(bankTransactions);
    for (const b of bankTransactions) {
      if (res.roleOf(b) === 'aggregate_settled') {
        settled.add(Number(b.id));
      }
    }
    return settled;
  }, [bankTransactions]);

  const localFallbackRows = useMemo(
    () =>
      synthesizeLocalTodoRows({
        bankTransactions,
        bankAccounts,
        schools,
        users: allKnownUsers,
        pettyCards,
        posTerminals,
        posAccounts,
        excludedAccountSuffixes: excludedSuffixes,
        currentUser,
        allowedSchoolIds,
      }),
    [
      bankTransactions,
      bankAccounts,
      schools,
      allKnownUsers,
      pettyCards,
      posTerminals,
      posAccounts,
      excludedSuffixes,
      currentUser,
      allowedSchoolIds,
    ]
  );

  const usingLocalFallback = useMemo(() => {
    if (dataSource === 'live') return false;
    return rows.length === 0 && localFallbackRows.length > 0;
  }, [dataSource, rows.length, localFallbackRows.length]);

  const effectiveRawRows = useMemo(() => {
    if (rows.length > 0) return rows;
    if (dataSource !== 'live') return localFallbackRows;
    return rows;
  }, [rows, dataSource, localFallbackRows]);

  const enriched = useMemo(() => {
    const actionable = filterActionableTodoRows({
      rows: effectiveRawRows,
      bankTransactions,
      transactions,
      settledBankIds: shaparakSettledBankIds,
    });
    return actionable.map((row) => {
      const bank = bankById.get(Number(row.id));
      return mergeTodoWithBank(row, bank);
    });
  }, [effectiveRawRows, bankTransactions, transactions, shaparakSettledBankIds, bankById]);

  const managerOptions = useMemo(
    () =>
      buildManagerFilterOptions({
        users: allKnownUsers,
        pettyCards,
        rows: enriched,
        schools,
      }),
    [allKnownUsers, pettyCards, enriched, schools]
  );

  const fromIso = useMemo(() => {
    if (!fromJalali) return '';
    try {
      return jalaliToIso(fromJalali);
    } catch {
      return '';
    }
  }, [fromJalali]);

  const toIso = useMemo(() => {
    if (!toJalali) return '';
    try {
      return jalaliToIso(toJalali);
    } catch {
      return '';
    }
  }, [toJalali]);

  const schoolName = useCallback(
    (id: number) => schools.find((s) => Number(s.id) === id)?.name || `مدرسه ${id}`,
    [schools]
  );

  const scopedRows = useMemo(
    () =>
      enriched.filter((r) => {
        const ids =
          Array.isArray(r.school_ids) && r.school_ids.length
            ? r.school_ids.map(Number)
            : [Number(r.school_id || 0)];
        const currentUserKey = String(currentUser?.id || '');
        const responsiblePettyCard =
          r.kind === 'petty' &&
          (Boolean(currentUserKey && (r.manager_ids || []).includes(currentUserKey)) ||
            Boolean(currentUserKey && rowMatchesManagerOption(r, currentUserKey, managerOptions, pettyCards)));
        if (!isSenior && !ids.some((id) => allowedSchoolIds.includes(id)) && !responsiblePettyCard) {
          return false;
        }
        if (selectedSchool > 0 && !ids.includes(selectedSchool) && !(responsiblePettyCard && ids.every((x) => !x))) {
          return false;
        }
        return true;
      }),
    [enriched, currentUser?.id, managerOptions, pettyCards, isSenior, allowedSchoolIds, selectedSchool]
  );

  const schoolCounts = useMemo(() => {
    const counts = new Map<number, { count: number; total: number }>();
    enriched.forEach((r) => {
      const ids =
        Array.isArray(r.school_ids) && r.school_ids.length
          ? r.school_ids.map(Number)
          : [Number(r.school_id || 0)];
      ids.filter(Boolean).forEach((id) => {
        const cur = counts.get(id) || { count: 0, total: 0 };
        cur.count += 1;
        cur.total += Number(r.amount || 0);
        counts.set(id, cur);
      });
    });
    return Array.from(counts.entries()).sort((a, b) => b[1].count - a[1].count);
  }, [enriched]);

  const managerSummary = useMemo(() => {
    const summary: Array<{ key: string; name: string; count: number; total: number }> = [];
    for (const opt of managerOptions) {
      let count = 0;
      let total = 0;
      for (const r of scopedRows) {
        if (rowMatchesManagerOption(r, opt.key, managerOptions, pettyCards)) {
          count += 1;
          total += Number(r.amount || 0);
        }
      }
      if (count > 0) summary.push({ key: opt.key, name: opt.name, count, total });
    }
    let unassignedCount = 0;
    let unassignedTotal = 0;
    for (const r of scopedRows) {
      if (resolveRowManagerNames(r, managerOptions, pettyCards).length === 0) {
        unassignedCount += 1;
        unassignedTotal += Number(r.amount || 0);
      }
    }
    summary.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'fa'));
    if (unassignedCount > 0) {
      summary.push({
        key: 'unassigned',
        name: 'بدون مسئول مشخص',
        count: unassignedCount,
        total: unassignedTotal,
      });
    }
    return summary;
  }, [managerOptions, scopedRows, pettyCards]);

  const accounts = useMemo(
    () => Array.from(new Set(enriched.map((r) => String(r.bank_account || '')).filter(Boolean))).sort(),
    [enriched]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLocaleLowerCase('fa');
    const qNorm = normalizePersonName(q);
    return scopedRows
      .filter((r) => {
        if (!rowMatchesManagerOption(r, selectedManager, managerOptions, pettyCards)) return false;
        if (kind !== 'all' && (r.kind || 'unassigned') !== kind) return false;
        if (direction !== 'all' && r.direction !== direction) return false;
        if (account !== 'all' && String(r.bank_account || '') !== account) return false;
        if (hideShaparak && r.is_shaparak_aggregate) return false;
        const date = String(r.date || '').slice(0, 10);
        if (fromIso && date < fromIso) return false;
        if (toIso && date > toIso) return false;
        if (q) {
          const rowManagers = resolveRowManagerNames(r, managerOptions, pettyCards).join(' ');
          const haystack = [
            r.id,
            r.description,
            r.amount,
            r.bank_account,
            r.terminal,
            r.source_card,
            r.card,
            r.tracking_code,
            r.reference_number,
            r.pos_reference_code,
            r.school_id,
            rowManagers,
            jalaliFromGregorian(r.date),
          ]
            .filter(Boolean)
            .join(' ')
            .toLocaleLowerCase('fa');
          if (!haystack.includes(q) && (!qNorm || !normalizePersonName(haystack).includes(qNorm))) {
            return false;
          }
        }
        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'date_asc') {
          return String(a.date || '').localeCompare(String(b.date || '')) || Number(a.id) - Number(b.id);
        }
        if (sortBy === 'amount_desc') {
          return Number(b.amount || 0) - Number(a.amount || 0) || String(b.date || '').localeCompare(String(a.date || ''));
        }
        if (sortBy === 'amount_asc') {
          return Number(a.amount || 0) - Number(b.amount || 0) || String(b.date || '').localeCompare(String(a.date || ''));
        }
        return String(b.date || '').localeCompare(String(a.date || '')) || Number(b.id) - Number(a.id);
      });
  }, [
    scopedRows,
    selectedManager,
    managerOptions,
    pettyCards,
    kind,
    direction,
    account,
    hideShaparak,
    fromIso,
    toIso,
    query,
    sortBy,
  ]);

  useEffect(() => {
    setVisibleCount(PAGE_STEP);
  }, [selectedSchool, selectedManager, kind, direction, account, fromIso, toIso, query, hideShaparak, sortBy]);

  const totalAmount = useMemo(
    () => filtered.reduce((sum, r) => sum + Number(r.amount || 0), 0),
    [filtered]
  );

  const stats = useMemo(() => {
    let petty = 0;
    let posOrSchool = 0;
    let shaparak = 0;
    for (const r of filtered) {
      if (r.kind === 'petty') petty++;
      else if (r.kind === 'school' || r.kind === 'shared') posOrSchool++;
      if (r.is_shaparak_aggregate) shaparak++;
    }
    return { petty, posOrSchool, shaparak };
  }, [filtered]);

  const accessibleSchoolsForRow = (row: TodoRow): number[] => {
    const rowSchoolIds = Array.isArray(row.school_ids) && row.school_ids.length
      ? row.school_ids.map(Number).filter((x) => x > 0)
      : Number(row.school_id || 0) > 0
      ? [Number(row.school_id)]
      : [];
    const accessible = isSenior
      ? rowSchoolIds
      : rowSchoolIds.filter((id) => allowedSchoolIds.includes(id));
    if (accessible.length > 0) return accessible;
    if (!isSenior && allowedSchoolIds.length > 0) return allowedSchoolIds;
    if (selectedSchool > 0) return [selectedSchool];
    return [];
  };

  const openFullTuitionScreen = (row: TodoRow) => {
    const bank = bankById.get(Number(row.id));
    const schoolList = accessibleSchoolsForRow(row);
    const payload = {
      bank_transaction_id: Number(row.id),
      amount: Number(row.amount || 0),
      date: row.date || todayGregorian(),
      description: String(row.description || bank?.description || '').trim(),
      tracking_code: String(
        bank?.tracking_code ||
        row.tracking_code ||
        bank?.reference_number ||
        row.reference_number ||
        bank?.pos_reference_code ||
        row.pos_reference_code ||
        ''
      ).trim(),
      pos_terminal_number: String(row.terminal || bank?.terminal_number || '').trim(),
      payment_method: row.direction === 'pos_sale' ? 'کارت خوان' : 'کارت به کارت',
      school_id: schoolList.length === 1 ? schoolList[0] : undefined,
      school_ids: schoolList,
      return_to: 'bank_todo',
    };
    setNavHint('tuition', `bank-tuition:${JSON.stringify(payload)}`);
    setCurrentScreen('tuition');
  };

  const openFullExpenseScreen = (row: TodoRow) => {
    const bank = bankById.get(Number(row.id));
    const schoolList = accessibleSchoolsForRow(row);
    const payload = {
      bank_transaction_id: Number(row.id),
      amount: Number(row.amount || 0),
      date: row.date || todayGregorian(),
      description: String(row.description || bank?.description || '').trim(),
      tracking_code: String(
        bank?.tracking_code ||
        row.tracking_code ||
        bank?.reference_number ||
        row.reference_number ||
        bank?.pos_reference_code ||
        row.pos_reference_code ||
        ''
      ).trim(),
      payment_source: row.kind === 'petty' ? 'petty_cash' : 'bank',
      petty_cash_card: String(row.card || row.source_card || bank?.source_card_number || bank?.card_number || '').trim(),
      school_id: schoolList.length === 1 ? schoolList[0] : (schools[0]?.id || 1),
      school_ids: schoolList,
      bank_account: String(row.bank_account || bank?.bank_account || '').trim(),
      return_to: 'bank_todo',
    };
    setNavHint('expenses', `bank-expense:${JSON.stringify(payload)}`);
    setCurrentScreen('expenses');
  };

  const toggle = (id: number) =>
    setExpanded((current) => (current.includes(id) ? current.filter((x) => x !== id) : [...current, id]));

  const handleCopyValue = (key: string, val: string) => {
    if (!val || typeof navigator === 'undefined' || !navigator.clipboard) return;
    void navigator.clipboard.writeText(val).then(() => {
      setCopiedId(key);
      window.setTimeout(() => setCopiedId((prev) => (prev === key ? null : prev)), 1800);
    });
  };

  const handleCopySummary = () => {
    if (typeof navigator === 'undefined' || !navigator.clipboard) return;
    const targetName =
      selectedManager === 'all'
        ? 'همه مدیران'
        : selectedManager === 'unassigned'
        ? 'بدون مسئول مشخص'
        : managerOptions.find((m) => m.key === selectedManager)?.name || 'مدیر انتخابی';
    const header = `گزارش تراکنش‌های بانکی در انتظار اقدام (${targetName})\nتعداد: ${filtered.length.toLocaleString('fa-IR')} مورد | جمع: ${formatRial(totalAmount)} ریال`;
    const lines = filtered.slice(0, 15).map((r, idx) => {
      const mNames = resolveRowManagerNames(r, managerOptions, pettyCards).join('، ') || 'نامشخص';
      return `${(idx + 1).toLocaleString('fa-IR')}. ${jalaliFromGregorian(r.date)} | ${formatRial(r.amount)} ریال (${directionLabel(r.direction)}) | ${mNames}${r.description ? ` — ${r.description}` : ''}`;
    });
    const tail = filtered.length > 15 ? `\n… و ${(filtered.length - 15).toLocaleString('fa-IR')} مورد دیگر` : '';
    void navigator.clipboard.writeText(`${header}\n\n${lines.join('\n')}${tail}`).then(() => {
      setCopiedSummary(true);
      window.setTimeout(() => setCopiedSummary(false), 2200);
    });
  };

  const handleExportExcel = () => {
    const exportRows = filtered.map((r) => {
      const ids =
        Array.isArray(r.school_ids) && r.school_ids.length
          ? r.school_ids.map(Number)
          : [Number(r.school_id || 0)];
      return {
        شناسه: r.id,
        'تاریخ شمسی': jalaliFromGregorian(r.date),
        'تاریخ میلادی': r.date,
        'مبلغ (ریال)': Number(r.amount || 0),
        جهت: directionLabel(r.direction),
        دسته: kindLabel(r.kind),
        مدرسه: ids.filter(Boolean).map(schoolName).join('، ') || 'نامشخص',
        'مدیران مسئول': resolveRowManagerNames(r, managerOptions, pettyCards).join('، ') || 'نامشخص',
        'حساب بانکی': r.bank_account || '',
        'شماره پایانه': r.terminal || '',
        'کارت تن‌خواه / مبدأ': r.card || r.source_card || '',
        'کد پیگیری': r.tracking_code || '',
        'شماره مرجع': r.reference_number || '',
        شرح: r.description || '',
      };
    });
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(exportRows);
    XLSX.utils.book_append_sheet(wb, ws, 'در انتظار اقدام');
    XLSX.writeFile(wb, `bank-todo-${todayGregorian()}.xlsx`);
  };

  const setQuickRangeDays = (days: number) => {
    const today = todayGregorian();
    const startIso = shiftIsoDays(today, -days);
    setFromJalali(startIso ? jalaliFromGregorian(startIso) : '');
    setToJalali(jalaliFromGregorian(today));
  };

  const resetFilters = () => {
    setSelectedManager('all');
    setKind('all');
    setDirection('all');
    setAccount('all');
    setFromJalali('');
    setToJalali('');
    setHideShaparak(false);
    setQuery('');
    if (isSenior) setSelectedSchool(0);
  };

  const shownRows = filtered.slice(0, visibleCount);
  const managerCountByKey = useMemo(
    () => new Map(managerSummary.map((item) => [item.key, item.count])),
    [managerSummary]
  );

  return (
    <div dir="rtl" className="min-h-screen bg-[#f8f5f9] pb-16">
      <Header title="تراکنش‌های بانکی در انتظار اقدام" />
      <main className="max-w-5xl mx-auto p-3 sm:p-4 space-y-4">
        {actionNotice && (
          <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-900 flex items-center justify-between gap-2 shadow-2xs">
            <div className="flex items-center gap-2 font-bold">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{actionNotice.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setActionNotice(null)}
              className="p-1 rounded-lg hover:bg-emerald-100 text-emerald-800"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Top Header & KPI Overview */}
        <section className="rounded-3xl bg-white border border-[#e5dde8] p-4 sm:p-5 space-y-4 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-10 h-10 rounded-2xl bg-amber-50 border border-amber-200/70 text-amber-700 flex items-center justify-center shrink-0">
                <Landmark className="w-5 h-5" />
              </span>
              <div className="min-w-0">
                <h2 className="font-black text-[#341648] text-sm sm:text-base">
                  پیگیری و ثبت ردیف‌های بانکی ثبت‌نشده
                </h2>
                <p className="text-[11px] text-gray-500 mt-0.5">
                  {loading
                    ? 'در حال دریافت فهرست زنده از گوگل شیت...'
                    : dataSource === 'live'
                    ? 'فهرست زنده بارگذاری شده است؛ شهریه یا هزینه را همین‌جا ثبت کنید.'
                    : usingLocalFallback
                    ? 'نمایش داده‌های ذخیره‌شده دستگاه؛ می‌توانید تراکنش‌ها را همین‌جا ثبت کنید.'
                    : 'هر ردیف تا زمان ثبت شهریه یا هزینه در این فهرست باقی می‌ماند.'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCopySummary}
                disabled={filtered.length === 0}
                className="px-3 py-2 rounded-xl border border-gray-200 bg-gray-50 hover:bg-gray-100 text-xs font-bold text-gray-700 flex items-center gap-1.5 disabled:opacity-40 transition-colors"
              >
                {copiedSummary ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedSummary ? 'کپی شد' : 'کپی گزارش'}</span>
              </button>
              <button
                type="button"
                onClick={handleExportExcel}
                disabled={filtered.length === 0}
                className="px-3 py-2 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-xs font-bold text-emerald-800 flex items-center gap-1.5 disabled:opacity-40 transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                <span>اکسل</span>
              </button>
              <button
                type="button"
                onClick={() => void load(true)}
                disabled={loading}
                className="p-2.5 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 text-gray-700 disabled:opacity-50"
                title="به‌روزرسانی زنده از سرور"
              >
                <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>

          {isSenior ? (
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-gray-600">انتخاب مدرسه یا مرکز</label>
              <SchoolSelect
                schools={schools}
                value={selectedSchool}
                onChange={(v) => setSelectedSchool(Number(v))}
                includeAll
                allValue={0}
                allLabel="همه مدارس و مراکز"
              />
            </div>
          ) : allowedSchoolIds.length > 1 ? (
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-gray-600">مدرسه مجاز</label>
              <SchoolSelect
                schools={schools.filter((s) => allowedSchoolIds.includes(Number(s.id)))}
                value={selectedSchool}
                onChange={(v) => setSelectedSchool(Number(v))}
                includeAll
                allValue={0}
                allLabel="همه مدارس مجاز شما"
              />
            </div>
          ) : (
            <div className="rounded-xl bg-purple-50 border border-purple-100 px-3 py-2 text-xs font-bold text-purple-800">
              {currentUser?.school_name || 'فقط ردیف‌های مدرسه و کارت‌های تن‌خواه شما'}
            </div>
          )}

          {isSenior && selectedSchool === 0 && schoolCounts.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {schoolCounts.map(([id, info]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setSelectedSchool(id)}
                  className="rounded-xl border border-gray-200 bg-gray-50/80 hover:bg-purple-50/50 hover:border-purple-300 p-3 text-right transition-colors"
                >
                  <span className="block text-[11px] font-bold text-gray-600 truncate">{schoolName(id)}</span>
                  <div className="mt-1 flex items-baseline justify-between gap-2">
                    <strong className="text-base font-black text-[#341648] tabular-nums">
                      {info.count.toLocaleString('fa-IR')} مورد
                    </strong>
                    <span className="text-[10px] font-semibold text-gray-500 tabular-nums">
                      {formatRial(info.total)} ریال
                    </span>
                  </div>
                </button>
              ))}
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div className="rounded-2xl bg-purple-50/80 border border-purple-100 p-3">
              <div className="text-[10px] font-bold text-purple-700">تعداد مطابق فیلتر</div>
              <div className="text-xl font-black text-purple-900 tabular-nums mt-0.5">
                {filtered.length.toLocaleString('fa-IR')}
              </div>
            </div>
            <div className="rounded-2xl bg-amber-50/80 border border-amber-100 p-3">
              <div className="text-[10px] font-bold text-amber-800">جمع مبلغ فیلترشده</div>
              <div className="text-sm font-black text-amber-950 tabular-nums mt-1">
                {formatRial(totalAmount)} ریال
              </div>
            </div>
            <div className="rounded-2xl bg-slate-50 border border-slate-200/80 p-3">
              <div className="text-[10px] font-bold text-slate-600">برداشت کارت تن‌خواه</div>
              <div className="text-xl font-black text-slate-900 tabular-nums mt-0.5">
                {stats.petty.toLocaleString('fa-IR')}
              </div>
            </div>
            <div className="rounded-2xl bg-emerald-50/80 border border-emerald-100 p-3">
              <div className="text-[10px] font-bold text-emerald-700">مربوط به مدارس / پوز</div>
              <div className="text-xl font-black text-emerald-900 tabular-nums mt-0.5">
                {stats.posOrSchool.toLocaleString('fa-IR')}
              </div>
            </div>
          </div>
        </section>

        {/* Breakdown by Responsible Manager / Card Holder */}
        {managerSummary.length > 0 && (
          <section className="rounded-3xl bg-white border border-[#e5dde8] p-4 space-y-2.5 shadow-xs">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-black text-[#341648]">
                <Users className="w-4 h-4 text-[#62205f]" style={{ color: accentColor }} />
                <span>تفکیک بر اساس مدیران و صاحبان کارت تن‌خواه</span>
              </div>
              {selectedManager !== 'all' && (
                <button
                  type="button"
                  onClick={() => setSelectedManager('all')}
                  className="text-[11px] font-bold text-purple-700 hover:underline"
                >
                  نمایش همه مدیران
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {managerSummary.map((item) => {
                const active = selectedManager === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setSelectedManager(active ? 'all' : item.key)}
                    className={`rounded-xl border px-3 py-1.5 text-right transition-all ${
                      active
                        ? 'border-[#62205f] bg-[#62205f] text-white shadow-xs'
                        : 'border-gray-200 bg-gray-50 hover:border-purple-300 text-gray-800'
                    }`}
                    style={active ? { backgroundColor: accentColor, borderColor: accentColor } : undefined}
                  >
                    <span className="text-xs font-bold">{item.name}</span>
                    <span
                      className={`mr-1.5 text-[10px] font-black tabular-nums ${
                        active ? 'text-white/90' : 'text-purple-700'
                      }`}
                    >
                      ({item.count.toLocaleString('fa-IR')})
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* Filters & Search */}
        <section className="rounded-3xl bg-white border border-[#e5dde8] p-4 space-y-3 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-black text-sm text-[#341648]">
              <SlidersHorizontal className="w-4 h-4" /> فیلتر و جست‌وجو
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setQuickRangeDays(7)}
                className="px-2.5 py-1 rounded-lg bg-gray-100 hover:bg-purple-50 text-[11px] font-bold text-gray-700"
              >
                ۷ روز اخیر
              </button>
              <button
                type="button"
                onClick={() => setQuickRangeDays(30)}
                className="px-2.5 py-1 rounded-lg bg-gray-100 hover:bg-purple-50 text-[11px] font-bold text-gray-700"
              >
                ۳۰ روز اخیر
              </button>
              <button
                type="button"
                onClick={resetFilters}
                className="px-2.5 py-1 rounded-lg bg-purple-50 text-[11px] font-bold text-purple-800"
              >
                پاک کردن فیلترها
              </button>
            </div>
          </div>

          <div className="relative">
            <Search className="absolute right-3 top-3 w-4 h-4 text-gray-400" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="جست‌وجو در شرح، نام مدیر، مبلغ، شماره کارت، پایانه، پیگیری..."
              className="w-full rounded-xl border border-gray-200 pr-9 pl-3 py-2.5 text-xs outline-none focus:border-purple-400"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <select
              value={selectedManager}
              onChange={(e) => setSelectedManager(e.target.value)}
              className="rounded-xl border border-gray-200 p-2.5 text-xs bg-white font-semibold"
            >
              <option value="all">
                همه مدیران و صاحبان کارت ({managerOptions.length.toLocaleString('fa-IR')} نفر)
              </option>
              {managerOptions.map((m) => {
                const cnt = managerCountByKey.get(m.key) || 0;
                const roleTag = m.schoolNames ? ` (${m.schoolNames})` : '';
                return (
                  <option key={m.key} value={m.key}>
                    {m.name}
                    {roleTag}
                    {cnt > 0 ? ` — ${cnt.toLocaleString('fa-IR')} مورد` : ''}
                  </option>
                );
              })}
              <option value="unassigned">ردیف‌های بدون مسئول مشخص</option>
            </select>

            <select
              value={kind}
              onChange={(e) => setKind(e.target.value)}
              className="rounded-xl border border-gray-200 p-2.5 text-xs bg-white font-semibold"
            >
              <option value="all">همه دسته‌ها</option>
              <option value="petty">کارت تن‌خواه</option>
              <option value="school">مدرسه</option>
              <option value="shared">پایانه مشترک</option>
              <option value="unassigned">بدون مسئول</option>
            </select>

            <select
              value={direction}
              onChange={(e) => setDirection(e.target.value)}
              className="rounded-xl border border-gray-200 p-2.5 text-xs bg-white font-semibold"
            >
              <option value="all">همه جهت‌ها</option>
              <option value="deposit">واریز</option>
              <option value="withdrawal">برداشت</option>
              <option value="pos_sale">فروش پایانه</option>
              <option value="unknown">نامشخص</option>
            </select>

            <select
              value={account}
              onChange={(e) => setAccount(e.target.value)}
              className="rounded-xl border border-gray-200 p-2.5 text-xs bg-white font-semibold"
            >
              <option value="all">همه حساب‌های بانکی</option>
              {accounts.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>

            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as any)}
              className="rounded-xl border border-gray-200 p-2.5 text-xs bg-white font-semibold"
            >
              <option value="date_desc">مرتب‌سازی: جدیدترین تاریخ</option>
              <option value="date_asc">مرتب‌سازی: قدیمی‌ترین تاریخ</option>
              <option value="amount_desc">مرتب‌سازی: بیشترین مبلغ</option>
              <option value="amount_asc">مرتب‌سازی: کمترین مبلغ</option>
            </select>

            <label className="flex items-center gap-2 rounded-xl border border-gray-200 px-3 py-2 text-xs font-semibold text-gray-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={hideShaparak}
                onChange={(e) => setHideShaparak(e.target.checked)}
                className="accent-purple-700"
              />
              <span>مخفی کردن تجمیعی شاپرک ({stats.shaparak.toLocaleString('fa-IR')})</span>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] font-bold text-gray-600">
                <span>از تاریخ شمسی</span>
                {fromJalali && (
                  <button type="button" onClick={() => setFromJalali('')} className="text-rose-600 flex items-center gap-0.5">
                    <X className="w-3 h-3" /> حذف
                  </button>
                )}
              </div>
              <JalaliDatePicker value={fromJalali} onChange={setFromJalali} />
            </div>
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] font-bold text-gray-600">
                <span>تا تاریخ شمسی</span>
                {toJalali && (
                  <button type="button" onClick={() => setToJalali('')} className="text-rose-600 flex items-center gap-0.5">
                    <X className="w-3 h-3" /> حذف
                  </button>
                )}
              </div>
              <JalaliDatePicker value={toJalali} onChange={setToJalali} />
            </div>
          </div>
        </section>

        {warning && (
          <div className="rounded-2xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
            <span>{warning}</span>
          </div>
        )}

        {error && (
          <div
            className={`rounded-2xl border p-3 text-xs flex items-start justify-between gap-2 ${
              effectiveRawRows.length > 0
                ? 'bg-amber-50 border-amber-200 text-amber-900'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}
          >
            <div className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <div className="font-bold">
                  {effectiveRawRows.length > 0
                    ? 'دریافت زنده از سرور تکمیل نشد؛ آخرین اطلاعات ذخیره‌شده دستگاه نمایش داده می‌شود و امکان ثبت تراکنش فعال است.'
                    : error}
                </div>
                {usingLocalFallback && (
                  <div className="text-[11px] opacity-85 mt-0.5">
                    تعداد ردیف‌های آماده روی دستگاه: {localFallbackRows.length.toLocaleString('fa-IR')} مورد
                  </div>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => void load(true)}
              className="shrink-0 px-2.5 py-1 rounded-lg bg-white border border-amber-300/70 text-[11px] font-bold text-gray-800 hover:bg-gray-50"
            >
              تلاش مجدد
            </button>
          </div>
        )}

        {/* List: never block cached/local fallback rows behind full-screen spinner */}
        {loading && effectiveRawRows.length === 0 ? (
          <div className="rounded-2xl bg-white border border-[#e5dde8] p-8 text-center text-xs text-gray-500 flex items-center justify-center gap-2">
            <RefreshCw className="w-4 h-4 animate-spin text-purple-700" />
            <span>در حال دریافت فهرست تراکنش‌ها...</span>
          </div>
        ) : filtered.length === 0 ? (
          <div className="rounded-2xl bg-white border border-gray-100 p-8 text-center space-y-2">
            <div className="text-sm font-black text-emerald-800">
              {effectiveRawRows.length === 0 || enriched.length === 0
                ? 'تراکنش ثبت‌نشده‌ای در انتظار اقدام وجود ندارد.'
                : 'موردی با این فیلترها پیدا نشد.'}
            </div>
            {enriched.length > 0 && (
              <button
                type="button"
                onClick={resetFilters}
                className="px-4 py-2 rounded-xl bg-purple-50 text-purple-800 text-xs font-bold"
              >
                نمایش همه ردیف‌ها ({enriched.length.toLocaleString('fa-IR')})
              </button>
            )}
          </div>
        ) : (
          <section className="space-y-2.5">
            {shownRows.map((row) => {
              const bank = bankById.get(Number(row.id));
              const isOpen = expanded.includes(Number(row.id));
              const ids =
                Array.isArray(row.school_ids) && row.school_ids.length
                  ? row.school_ids.map(Number)
                  : [Number(row.school_id || 0)];
              const rowSchool = ids.filter(Boolean).map(schoolName).join('، ') || 'مدرسه نامشخص';
              const resolvedManagers = resolveRowManagerNames(row, managerOptions, pettyCards);
              const managerText = resolvedManagers.join('، ') || 'مسئول مشخص نشده';
              const trackOrCard = row.tracking_code || row.pos_reference_code || row.reference_number || '';
              const isIncoming = row.direction === 'deposit' || row.direction === 'pos_sale';

              return (
                <article
                  key={row.id}
                  className="rounded-2xl bg-white border border-[#e5dde8] shadow-2xs overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() => toggle(Number(row.id))}
                    className="w-full text-right p-3.5 sm:p-4 flex items-start justify-between gap-3 hover:bg-gray-50/60 transition-colors"
                  >
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <strong className="text-sm font-black text-[#341648] tabular-nums">
                          {formatRial(Number(row.amount || 0))} ریال
                        </strong>
                        <span
                          className={`text-[10px] rounded-lg px-2 py-0.5 font-bold ${
                            row.direction === 'withdrawal'
                              ? 'bg-rose-50 text-rose-700 border border-rose-200/70'
                              : row.direction === 'pos_sale'
                              ? 'bg-indigo-50 text-indigo-700 border border-indigo-200/70'
                              : 'bg-emerald-50 text-emerald-700 border border-emerald-200/70'
                          }`}
                        >
                          {directionLabel(row.direction)}
                        </span>
                        <span className="text-[10px] rounded-lg bg-slate-100 text-slate-700 px-2 py-0.5 font-semibold">
                          {kindLabel(row.kind)}
                        </span>
                        {row.is_shaparak_aggregate && (
                          <span className="text-[10px] rounded-lg bg-amber-50 text-amber-800 border border-amber-200 px-2 py-0.5 font-bold">
                            تجمیعی شاپرک (نیازمند ریز پوز)
                          </span>
                        )}
                      </div>

                      <div className="text-[11px] text-gray-600 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="font-bold text-gray-800">{jalaliFromGregorian(row.date)}</span>
                        <span>·</span>
                        <span>{rowSchool}</span>
                        <span>·</span>
                        <span className={resolvedManagers.length ? 'font-bold text-purple-800' : 'text-amber-700'}>
                          مسئول: {managerText}
                        </span>
                      </div>

                      <div className="text-[11px] text-gray-500 truncate">
                        {row.description || 'بدون شرح'}
                        {row.bank_account ? ` · حساب ${row.bank_account}` : ''}
                        {row.card ? ` · کارت …${String(row.card).slice(-4)}` : ''}
                        {row.terminal ? ` · پایانه ${row.terminal}` : ''}
                      </div>
                    </div>

                    <span className="shrink-0 flex items-center gap-1 text-[11px] text-purple-700 font-bold pt-0.5">
                      {isOpen ? 'بستن' : 'جزئیات و ثبت'}
                      {isOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                    </span>
                  </button>

                  {/* Action buttons directly opening full Tuition / Expense pages or Complex Contribution modal */}
                  <div className="px-3.5 pb-3 pt-0.5 flex flex-wrap items-center gap-2 border-t border-gray-50 bg-[#fcfbfd]/60">
                    {!row.is_shaparak_aggregate ? (
                      <>
                        {(row.direction !== 'withdrawal') && (
                          <>
                            <button
                              type="button"
                              onClick={() => openFullTuitionScreen(row)}
                              className="flex-1 min-w-[140px] py-2 px-3 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 transition-colors text-white shadow-2xs"
                              style={{ backgroundColor: accentColor }}
                            >
                              <GraduationCap className="w-4 h-4" />
                              <span>ثبت دریافت شهریه</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setContributionRow(row)}
                              className="flex-1 min-w-[130px] py-2 px-3 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 transition-colors border border-teal-300 bg-teal-50 text-teal-900 hover:bg-teal-100"
                            >
                              <HeartHandshake className="w-4 h-4 text-teal-700" />
                              <span>کمک به مجموعه</span>
                            </button>
                          </>
                        )}
                        {(row.direction !== 'deposit' && row.direction !== 'pos_sale') && (
                          <button
                            type="button"
                            onClick={() => openFullExpenseScreen(row)}
                            className={`flex-1 min-w-[140px] py-2 px-3 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 transition-colors ${
                              row.direction === 'withdrawal'
                                ? 'text-white shadow-2xs'
                                : 'border border-gray-200 bg-white text-gray-700 hover:bg-gray-50'
                            }`}
                            style={row.direction === 'withdrawal' ? { backgroundColor: accentColor } : undefined}
                          >
                            <Receipt className="w-4 h-4" />
                            <span>{row.kind === 'petty' ? 'ثبت هزینه تن‌خواه' : 'ثبت هزینه'}</span>
                          </button>
                        )}
                      </>
                    ) : (
                      <div className="flex-1 text-[11px] text-amber-800 font-semibold py-1">
                        این ردیف جمع واریز شاپرک است؛ پس از ثبت ریز تراکنش‌های پوز خودکار تسویه می‌شود.
                      </div>
                    )}
                  </div>

                  {isOpen && (
                    <div className="border-t border-gray-100 p-3.5 sm:p-4 space-y-3 bg-[#fcfbfd]">
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                        {[
                          ['شناسه ردیف بانکی', row.id],
                          ['تاریخ شمسی / میلادی', `${jalaliFromGregorian(row.date)} (${row.date})`],
                          ['مبلغ', `${formatRial(Number(row.amount || 0))} ریال`],
                          ['جهت', directionLabel(row.direction)],
                          ['حساب بانکی', row.bank_account],
                          ['شماره پایانه', row.terminal || bank?.terminal_number],
                          ['کارت مبدأ', row.source_card || bank?.source_card_number],
                          ['کارت مقصد', bank?.destination_card_number || row.destination_card],
                          ['شماره پیگیری', bank?.tracking_code || row.tracking_code],
                          ['شماره مرجع', bank?.reference_number || row.reference_number],
                          ['کد مرجع پوز', bank?.pos_reference_code || row.pos_reference_code],
                          ['ساعت تراکنش', bank?.transaction_time || row.transaction_time],
                          [
                            'موجودی پس از تراکنش',
                            row.balance != null ? `${formatRial(Number(row.balance))} ریال` : undefined,
                          ],
                          ['تاریخ تسویه', bank?.settlement_date || row.settlement_date],
                          ['شناسه حساب', bank?.account_suffix || row.account_suffix],
                          ['نوع انتساب', kindLabel(row.kind)],
                          ['مدیر / مسئول', managerText],
                          ['کارت تن‌خواه', row.card || '—'],
                          ['وضعیت ثبت شهریه/سند', 'هنوز تراکنشی ثبت نشده است'],
                          ...(row.assigned_purpose
                            ? [['یادداشت قبلی (ثبت‌نشده)', row.assigned_purpose]]
                            : []),
                        ]
                          .filter(([, v]) => v !== undefined && v !== null && v !== '')
                          .map(([label, value]) => (
                            <div key={String(label)} className="rounded-xl bg-white border border-gray-100 p-2.5">
                              <div className="text-[10px] text-gray-500">{label}</div>
                              <div className="mt-1 text-[11px] font-bold text-gray-800 break-words tabular-nums">
                                {String(value)}
                              </div>
                            </div>
                          ))}
                      </div>

                      <div className="rounded-xl bg-white border border-gray-100 p-3">
                        <div className="text-[10px] text-gray-500 mb-1">شرح کامل ردیف</div>
                        <p className="text-xs leading-6 text-gray-800 break-words">
                          {row.description || 'شرحی ثبت نشده است.'}
                        </p>
                      </div>

                      {trackOrCard && (
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => handleCopyValue(`trk_${row.id}`, String(trackOrCard))}
                            className="px-3.5 py-2 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 text-xs font-bold text-gray-700 flex items-center gap-1.5"
                          >
                            {copiedId === `trk_${row.id}` ? (
                              <Check className="w-4 h-4 text-emerald-600" />
                            ) : (
                              <Copy className="w-4 h-4" />
                            )}
                            <span>{copiedId === `trk_${row.id}` ? 'کپی شد' : 'کپی کد پیگیری'}</span>
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </article>
              );
            })}

            {filtered.length > visibleCount && (
              <button
                type="button"
                onClick={() => setVisibleCount((c) => c + PAGE_STEP)}
                className="w-full py-3 rounded-2xl bg-white border border-[#e5dde8] text-xs font-black text-purple-800 hover:bg-purple-50 transition-colors"
              >
                نمایش {Math.min(PAGE_STEP, filtered.length - visibleCount).toLocaleString('fa-IR')} مورد دیگر (
                {(filtered.length - visibleCount).toLocaleString('fa-IR')} مورد باقی‌مانده)
              </button>
            )}
          </section>
        )}
      </main>

      <ComplexContributionModal
        isOpen={!!contributionRow}
        bankRow={contributionRow}
        onClose={() => setContributionRow(null)}
        onSaved={(tx, { bankId }) => {
          if (bankId) {
            setRows((prev) => {
              const next = prev.filter((item) => Number(item.id) !== Number(bankId));
              void idbSet(cacheKey, { rows: next, savedAt: Date.now() }).catch(() => {});
              return next;
            });
          }
          setActionNotice({
            type: 'success',
            text: `کمک به مجموعه به مبلغ ${formatRial(tx.amount)} ریال با موفقیت ثبت و با ردیف بانکی تطبیق داده شد.`,
          });
        }}
      />
    </div>
  );
};

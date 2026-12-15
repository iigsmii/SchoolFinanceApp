import type { BankTransaction } from '../types';
import { isShaparakAggregateRow, normalizeTerminal, toLatinDigits } from './bankReconcile';

export { isShaparakAggregateRow };

/**
 * Shaparak aggregate settlements ("شاپرک - تجمیعی").
 *
 * The bank pays the card-reader (POS) money of one or more days as ONE deposit per settlement. Each
 * payment is already in the books as its own card-reader row (the PSP report, direction `pos_sale`),
 * and the bank charges the PSP fee separately, so the aggregate equals the GROSS sum of those rows.
 *
 * An aggregate is therefore NOT a new income and must never be registered as a tuition payment: it is
 * only proof that the detail rows were paid. This module finds, for every aggregate, the detail rows
 * it consists of. It is pure (no React, no storage) and persists nothing.
 *
 *  - detail rows are grouped by terminal and settlement day (BankDetails.settlement_date, else date + 1);
 *  - an aggregate is matched with a set of those groups whose gross total equals it exactly. Several
 *    groups can make up one aggregate (several terminals, or several days after a holiday);
 *  - settlement can be delayed by holidays, so groups up to MAX_SETTLEMENT_LAG_DAYS before the deposit
 *    date are considered, but never groups that settle AFTER the deposit;
 *  - an aggregate that matches nothing means its detail rows were never imported (it is impossible for
 *    the bank to pay an aggregate without details), so it is reported as `aggregate_missing`.
 */

export const MAX_SETTLEMENT_LAG_DAYS = 14;
const MAX_GROUPS_PER_AGGREGATE = 8;
/** Hard cap on search steps per aggregate so a pathological statement can never freeze the app. */
const MAX_SEARCH_STEPS = 60000;

export type ShaparakRole = 'aggregate_settled' | 'aggregate_missing' | 'detail_covered';

export interface ShaparakAggregateMatch {
  aggregateId: number;
  detailIds: number[];
  terminals: string[];
  /** Sum of the covered rows' amounts (always equals the aggregate). */
  grossTotal: number;
  /** Sum of the PSP fees of the covered rows (the bank posts them as separate fee rows). */
  feeTotal: number;
  firstSettlementDay: string;
  lastSettlementDay: string;
}

/** Card-reader rows of one terminal and settlement day that no aggregate deposit accounts for (yet). */
export interface ShaparakUnmatchedDetails {
  day: string;
  terminal: string;
  gross: number;
  count: number;
}

export interface ShaparakSettlementResult {
  matches: Map<number, ShaparakAggregateMatch>;
  /** Detail groups left over after matching, oldest first. */
  unmatchedDetails: ShaparakUnmatchedDetails[];
  settledAggregateIds: Set<number>;
  missingAggregateIds: Set<number>;
  coveredDetailIds: Set<number>;
  roleOf: (row: Pick<BankTransaction, 'id'>) => ShaparakRole | undefined;
}

type Row = Pick<
  BankTransaction,
  'id' | 'date' | 'amount' | 'description' | 'direction' | 'terminal_number' | 'settlement_date' | 'fee_amount'
>;

const dayNumber = (value: unknown): number | null => {
  const m = toLatinDigits(value).trim().match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (!m) return null;
  const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isFinite(t) ? Math.round(t / 86400000) : null;
};

const dayText = (n: number): string => new Date(n * 86400000).toISOString().slice(0, 10);

const amountOf = (row: Pick<BankTransaction, 'amount'>): number => {
  const n = Math.round(Number(row.amount || 0));
  return Number.isFinite(n) ? n : 0;
};

interface Group {
  key: string;
  terminal: string;
  day: number;
  rows: Row[];
  gross: number;
  fee: number;
}

export function groupShaparakSettlements(rows: readonly Row[]): ShaparakSettlementResult {
  const matches = new Map<number, ShaparakAggregateMatch>();
  const settledAggregateIds = new Set<number>();
  const missingAggregateIds = new Set<number>();
  const coveredDetailIds = new Set<number>();

  const aggregates = rows
    .filter((r) => isShaparakAggregateRow(r) && amountOf(r) > 0 && dayNumber(r.date) !== null)
    .sort((a, b) => (dayNumber(a.date)! - dayNumber(b.date)!) || (Number(a.id) - Number(b.id)));

  // Detail rows (the PSP report), grouped by terminal + settlement day.
  const groups = new Map<string, Group>();
  rows.forEach((r) => {
    if (r.direction !== 'pos_sale' || amountOf(r) <= 0) return;
    const day = dayNumber(r.settlement_date) ?? (dayNumber(r.date) !== null ? dayNumber(r.date)! + 1 : null);
    if (day === null) return;
    const terminal = normalizeTerminal(r.terminal_number);
    const key = `${terminal}|${day}`;
    const group = groups.get(key) || { key, terminal, day, rows: [], gross: 0, fee: 0 };
    group.rows.push(r);
    group.gross += amountOf(r);
    group.fee += Math.round(Number(r.fee_amount || 0)) || 0;
    groups.set(key, group);
  });
  const free = new Set(groups.keys());

  aggregates.forEach((agg) => {
    const aggDay = dayNumber(agg.date)!;
    const target = amountOf(agg);
    // Closest settlement day first, so the search prefers the least delayed (and fewest) groups.
    const candidates = Array.from(free)
      .map((key) => groups.get(key)!)
      .filter((g) => g.day <= aggDay && aggDay - g.day <= MAX_SETTLEMENT_LAG_DAYS && g.gross <= target)
      .sort((a, b) => (b.day - a.day) || (b.gross - a.gross) || a.key.localeCompare(b.key));

    let best: Group[] | null = null;
    let bestLag = Infinity;
    let steps = 0;
    const suffixSum: number[] = new Array(candidates.length + 1).fill(0);
    for (let i = candidates.length - 1; i >= 0; i--) suffixSum[i] = suffixSum[i + 1] + candidates[i].gross;

    for (let size = 1; size <= Math.min(MAX_GROUPS_PER_AGGREGATE, candidates.length) && !best; size++) {
      const picked: Group[] = [];
      const walk = (start: number, remaining: number, left: number) => {
        if (steps++ > MAX_SEARCH_STEPS) return;
        if (left === 0) {
          if (remaining === 0) {
            const lag = picked.reduce((s, g) => s + (aggDay - g.day), 0);
            if (lag < bestLag) { bestLag = lag; best = picked.slice(); }
          }
          return;
        }
        for (let i = start; i <= candidates.length - left; i++) {
          const g = candidates[i];
          if (g.gross > remaining) continue;
          if (suffixSum[i] < remaining) break; // even taking everything left cannot reach the target
          picked.push(g);
          walk(i + 1, remaining - g.gross, left - 1);
          picked.pop();
        }
      };
      walk(0, target, size);
    }

    const chosen = best as Group[] | null;
    if (!chosen) {
      missingAggregateIds.add(agg.id);
      return;
    }
    const detailIds: number[] = [];
    let fee = 0;
    chosen.forEach((g) => {
      free.delete(g.key);
      g.rows.forEach((r) => { detailIds.push(r.id); coveredDetailIds.add(r.id); });
      fee += g.fee;
    });
    const days = chosen.map((g) => g.day);
    settledAggregateIds.add(agg.id);
    matches.set(agg.id, {
      aggregateId: agg.id,
      detailIds,
      terminals: Array.from(new Set(chosen.map((g) => g.terminal).filter(Boolean))),
      grossTotal: target,
      feeTotal: fee,
      firstSettlementDay: dayText(Math.min(...days)),
      lastSettlementDay: dayText(Math.max(...days)),
    });
  });

  const unmatchedDetails: ShaparakUnmatchedDetails[] = Array.from(free)
    .map((key) => groups.get(key)!)
    .sort((a, b) => (a.day - b.day) || a.terminal.localeCompare(b.terminal))
    .map((g) => ({ day: dayText(g.day), terminal: g.terminal, gross: g.gross, count: g.rows.length }));

  return {
    matches,
    unmatchedDetails,
    settledAggregateIds,
    missingAggregateIds,
    coveredDetailIds,
    roleOf: (row) => {
      if (settledAggregateIds.has(row.id)) return 'aggregate_settled';
      if (missingAggregateIds.has(row.id)) return 'aggregate_missing';
      if (coveredDetailIds.has(row.id)) return 'detail_covered';
      return undefined;
    },
  };
}

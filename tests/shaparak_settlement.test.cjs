/* Unit tests for utils/shaparakSettlement.ts: "شاپرک - تجمیعی" deposits are matched with the card-reader (POS) detail rows
 * they consist of, so the same money is never counted twice. Pure functions only; no network, no Google, no storage.
 * The first case replays the real statement of 2026-11-05 (rows copied from the production sheet). */
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { execFileSync } = require('child_process');

const outDir = '/tmp/tsc_shaparak_test_' + process.pid;
fs.rmSync(outDir, { recursive: true, force: true });
execFileSync(
  path.join(process.cwd(), 'node_modules/.bin/tsc'),
  [
    'src/utils/shaparakSettlement.ts',
    '--outDir', outDir,
    '--module', 'commonjs',
    '--moduleResolution', 'node',
    '--target', 'ES2020',
    '--esModuleInterop',
    '--skipLibCheck',
  ],
  { cwd: process.cwd(), stdio: 'pipe' },
);
const { groupShaparakSettlements, isShaparakAggregateRow } = require(path.join(outDir, 'utils/shaparakSettlement.js'));

const AGG = 'شاپرك - تجميعى · (SHAPARAK)'; // Arabic kaf / yeh, exactly as the bank prints it
const agg = (id, date, amount) => ({ id, date, amount, description: AGG, direction: 'deposit' });
const pos = (id, date, amount, terminal, settlement, fee) => ({
  id, date, amount, terminal_number: terminal, settlement_date: settlement, fee_amount: fee,
  description: `واریز پایانه پوز ${terminal}`, direction: 'pos_sale',
});

try {
  // --- recognising aggregate rows ---------------------------------------------------------------
  assert.equal(isShaparakAggregateRow({ description: AGG, direction: 'deposit' }), true);
  assert.equal(isShaparakAggregateRow({ description: 'شاپرک - تجمیعی', direction: 'deposit' }), true);
  assert.equal(isShaparakAggregateRow({ description: 'کارمزد وارده پايا-شاپرك · (SHAPARAK)', direction: 'withdrawal' }), false);
  assert.equal(isShaparakAggregateRow({ description: 'کارمزد وارده پايا-شاپرك · (SHAPARAK)', direction: 'deposit' }), false);
  assert.equal(isShaparakAggregateRow({ description: 'واریز پایانه پوز 91370739', direction: 'pos_sale' }), false);
  assert.equal(isShaparakAggregateRow({ description: 'انتقالبهکارت · بانک مهر ایران · (INTERNET)', direction: 'deposit' }), false);

  // --- real day: statement of 2026-11-05 vs POS rows of 2026-11-04 ------------------------------
  {
    const rows = [
      agg(8185, '2026-11-05', 50000000),
      agg(8186, '2026-11-05', 110000000),
      { id: 8187, date: '2026-11-05', amount: 22000, description: 'کارمزد وارده پايا-شاپرك · (SHAPARAK)', direction: 'withdrawal' },
      agg(8188, '2026-11-05', 20000000),
      agg(8189, '2026-11-05', 1850000),
      { id: 8190, date: '2026-11-05', amount: 4000, description: 'کارمزد وارده پايا-شاپرك · (SHAPARAK)', direction: 'withdrawal' },
      pos(8235, '2026-11-04', 20000000, '91370739', '2026-11-05', 4000),
      pos(8236, '2026-11-04', 1350000, '99213505', '2026-11-05', 2000),
      pos(8237, '2026-11-04', 500000, '99213505', '2026-11-05', 2000),
      pos(8238, '2026-11-04', 50000000, '91370748', '2026-11-05', 10000),
      pos(8239, '2026-11-04', 40000000, '91370739', '2026-11-05', 8000),
      pos(8240, '2026-11-04', 50000000, '91370739', '2026-11-05', 10000),
    ];
    const r = groupShaparakSettlements(rows);
    assert.deepEqual([...r.settledAggregateIds].sort(), [8185, 8186, 8189]);
    assert.deepEqual([...r.missingAggregateIds], [8188], 'the 20M aggregate has no detail rows imported');
    assert.deepEqual([...r.coveredDetailIds].sort(), [8235, 8236, 8237, 8238, 8239, 8240]);
    const m110 = r.matches.get(8186);
    assert.deepEqual(m110.detailIds.sort(), [8235, 8239, 8240]);
    assert.equal(m110.grossTotal, 110000000);
    assert.equal(m110.feeTotal, 22000, 'PSP fees equal the separate bank fee row');
    assert.equal(r.matches.get(8189).feeTotal, 4000);
    assert.equal(r.roleOf({ id: 8186 }), 'aggregate_settled');
    assert.equal(r.roleOf({ id: 8188 }), 'aggregate_missing');
    assert.equal(r.roleOf({ id: 8235 }), 'detail_covered');
    assert.equal(r.roleOf({ id: 8187 }), undefined, 'fee rows are not touched');
    // The covered detail rows and the settled aggregates describe the same money: 161,850,000 either way.
    const detailTotal = rows.filter((x) => r.coveredDetailIds.has(x.id)).reduce((s, x) => s + x.amount, 0);
    const aggTotal = rows.filter((x) => r.settledAggregateIds.has(x.id)).reduce((s, x) => s + x.amount, 0);
    assert.equal(detailTotal, 161850000);
    assert.deepEqual(r.unmatchedDetails, [], 'every imported card-reader row is explained by an aggregate');
    assert.equal(aggTotal, detailTotal);
  }

  // --- holiday: one deposit pays two settlement days of the same terminal -----------------------
  {
    const rows = [
      agg(1, '2026-11-09', 50000000),
      pos(10, '2026-11-04', 30000000, '111', '2026-11-05', 6000),
      pos(11, '2026-11-05', 20000000, '111', '2026-11-06', 4000),
    ];
    const r = groupShaparakSettlements(rows);
    assert.deepEqual([...r.settledAggregateIds], [1]);
    const m = r.matches.get(1);
    assert.deepEqual(m.detailIds.sort(), [10, 11]);
    assert.equal(m.firstSettlementDay, '2026-11-05');
    assert.equal(m.lastSettlementDay, '2026-11-06');
  }

  // --- holiday: one deposit pays two terminals ---------------------------------------------------
  {
    const rows = [
      agg(1, '2026-11-09', 70000000),
      pos(10, '2026-11-08', 50000000, '111', '2026-11-09', 0),
      pos(11, '2026-11-08', 20000000, '222', '2026-11-09', 0),
    ];
    const r = groupShaparakSettlements(rows);
    assert.deepEqual([...r.settledAggregateIds], [1]);
    assert.deepEqual(r.matches.get(1).terminals.sort(), ['111', '222']);
  }

  // --- the deposit can never be paid BEFORE the detail rows settle -------------------------------
  {
    const rows = [agg(1, '2026-11-05', 50000000), pos(10, '2026-11-09', 50000000, '111', '2026-11-10', 0)];
    const r = groupShaparakSettlements(rows);
    assert.deepEqual([...r.missingAggregateIds], [1]);
    assert.equal(r.coveredDetailIds.size, 0);
  }

  // --- details without settlement_date settle the next day --------------------------------------
  {
    const rows = [agg(1, '2026-11-05', 40000000), pos(10, '2026-11-04', 40000000, '111', undefined, 0)];
    const r = groupShaparakSettlements(rows);
    assert.deepEqual([...r.settledAggregateIds], [1]);
  }

  // --- two identical aggregates / groups: each detail is used once ------------------------------
  {
    const rows = [
      agg(1, '2026-11-05', 50000000), agg(2, '2026-11-05', 50000000),
      pos(10, '2026-11-04', 50000000, '111', '2026-11-05', 0),
      pos(11, '2026-11-04', 50000000, '222', '2026-11-05', 0),
    ];
    const r = groupShaparakSettlements(rows);
    assert.equal(r.settledAggregateIds.size, 2);
    assert.deepEqual([...r.coveredDetailIds].sort(), [10, 11]);
    const used = [...r.matches.values()].flatMap((m) => m.detailIds).sort();
    assert.deepEqual(used, [10, 11]);
  }

  // --- a third identical aggregate with no detail left is reported as missing -------------------
  {
    const rows = [
      agg(1, '2026-11-05', 50000000), agg(2, '2026-11-05', 50000000), agg(3, '2026-11-05', 50000000),
      pos(10, '2026-11-04', 50000000, '111', '2026-11-05', 0),
      pos(11, '2026-11-04', 50000000, '222', '2026-11-05', 0),
    ];
    const r = groupShaparakSettlements(rows);
    assert.equal(r.settledAggregateIds.size, 2);
    assert.deepEqual([...r.missingAggregateIds], [3]);
  }

  // --- unreachable targets over many groups must finish quickly (no freeze) ---------------------
  {
    const rows = [];
    for (let i = 0; i < 70; i++) rows.push(pos(100 + i, '2026-11-04', 1000003 + i * 7919, String(1000 + (i % 9)), `2026-11-0${1 + (i % 5)}`, 0));
    for (let i = 0; i < 200; i++) rows.push(agg(5000 + i, '2026-11-06', 9999999937 + i));
    const t = Date.now();
    const r = groupShaparakSettlements(rows);
    assert.ok(Date.now() - t < 5000, `search took ${Date.now() - t}ms`);
    assert.equal(r.settledAggregateIds.size, 0);
    assert.equal(r.missingAggregateIds.size, 200);
  }

  // --- card-reader rows that no aggregate explains are reported (the opposite gap) --------------
  {
    const rows = [
      agg(1, '2026-11-01', 60000000),
      pos(10, '2026-10-31', 60000000, '111', '2026-11-01', 0),
      pos(11, '2026-10-31', 80000000, '222', '2026-11-01', 0),
      pos(12, '2026-10-31', 20000000, '222', '2026-11-01', 0),
    ];
    const r = groupShaparakSettlements(rows);
    assert.deepEqual([...r.settledAggregateIds], [1]);
    assert.deepEqual(r.unmatchedDetails, [{ day: '2026-11-01', terminal: '222', gross: 100000000, count: 2 }]);
  }

  // --- empty / junk input is safe ----------------------------------------------------------------
  {
    const r = groupShaparakSettlements([{ id: 1, date: 'bad', amount: 0, description: AGG, direction: 'deposit' }]);
    assert.equal(r.settledAggregateIds.size + r.missingAggregateIds.size, 0);
    assert.equal(groupShaparakSettlements([]).matches.size, 0);
  }

  console.log('shaparak_settlement tests passed');
} finally {
  fs.rmSync(outDir, { recursive: true, force: true });
}

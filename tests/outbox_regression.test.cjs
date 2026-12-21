const fs = require('fs');
const vm = require('vm');
const path = require('path');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const root = path.resolve(__dirname, '..');
const ts = require(path.join(root, 'node_modules/typescript'));
const clone = (v) => v === undefined ? undefined : JSON.parse(JSON.stringify(v));
function makeBox({ disk = [], idbWrite = async (_key, value) => { disk.splice(0, disk.length, ...clone(value)); return true; }, post = async () => ({ success: true, id: 12 }), localStorage = true } = {}) {
  const storage = new Map();
  const globals = { crypto: crypto.webcrypto, localStorage: localStorage ? { getItem: k => k === 'school_finance_auth_token' ? 'mock-token' : (storage.get(k) || null), setItem: (k, v) => storage.set(k, v) } : undefined };
  const overrides = {
    './idb': { idbAvailable: async () => true, idbGet: async () => clone(disk), idbSet: idbWrite },
    './googleSheets': { postToAppsScript: post },
  };
  const loaded = new Map();
  function load(file) {
    file = path.resolve(file); if (loaded.has(file)) return loaded.get(file).exports;
    const mod = { exports: {} }; loaded.set(file, mod);
    const src = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
    const ctx = { module: mod, exports: mod.exports, console, Date, Math, setTimeout, clearTimeout, crypto: globals.crypto, localStorage: globals.localStorage,
      require: name => name in overrides ? overrides[name] : name.startsWith('.') ? load(path.resolve(path.dirname(file), name + (path.extname(name) ? '' : '.ts'))) : require(name) };
    vm.runInNewContext(src, ctx, { filename: file }); return mod.exports;
  }
  return { box: load(path.join(root, 'src/services/outbox.ts')), disk, storage };
}
const token = { getItem: () => 'mock-token' };
async function run() {
  {
    const { box } = makeBox();
    await Promise.all([box.enqueue({ action: 'tuition_add', payload: { amount: 100 } }), box.enqueue({ action: 'tuition_add', payload: { amount: 200 } })]);
    assert.deepEqual(box.outboxSnapshot().map(e => e.payload.amount), [100, 200]);
    console.log('PASS concurrent cold enqueue preserves both entries');
  }
  {
    const { box } = makeBox({ idbWrite: async () => false, localStorage: false });
    await assert.rejects(box.enqueue({ action: 'tuition_add', payload: { amount: 1 } }), /ذخیره‌سازی پایدار/);
    assert.equal(box.outboxSnapshot().length, 0);
    console.log('PASS failed IDB and unavailable fallback reject enqueue');
  }
  {
    const { box, disk } = makeBox({ post: async () => ({ success: false, needs_review: true, error: 'uncertain' }) });
    await box.enqueue({ action: 'tuition_add', payload: { amount: 100 }, owner_username: 'mock' });
    const firstId = box.outboxSnapshot()[0].payload.request_id;
    await box.drainOutbox(() => {}, 'mock');
    await box.retryFailedEntries(); await box.retryEntry(box.outboxSnapshot()[0].key);
    assert.equal(box.outboxSnapshot()[0].payload.request_id, firstId);
    assert.equal(box.outboxSnapshot()[0].needs_review, true);
    console.log('PASS needs_review remains blocked with stable request ID');
  }
  {
    let resolvePost, started; const startedP = new Promise(r => started = r); const response = new Promise(r => resolvePost = r); const posts = [];
    const { box } = makeBox({ post: async p => { posts.push(clone(p)); started(); return response; } });
    await box.enqueue({ action: 'tuition_add', payload: { amount: 100 }, entity: { type: 'tuition', id: 900000001 }, owner_username: 'mock' });
    const drain = box.drainOutbox((entry, result) => { if (entry.action === 'tuition_add') return box.rewriteOutbox(e => { if (e.entity?.type === 'tx:edit') { e.entity.id = result.id; e.payload.id = result.id; } }); }, 'mock'); await startedP;
    await box.rewriteOutbox(e => { e.payload.amount = 200; });
assert.equal(box.outboxSnapshot()[0].payload.amount, 100);
    resolvePost({ success: true, id: 12 }); await drain;
    assert.equal(posts[0].amount, 100);
    assert.equal(posts.length, 2); assert.equal(posts[1].action, 'tuition_update'); assert.equal(posts[1].amount, 200); assert.equal(posts[1].id, 12);
    console.log('PASS in-flight add immutable and edit retained as dependent update');
  }
  {
    let finish, signal; const posts = []; const started = new Promise(r => signal = r), response = new Promise(r => finish = r); const { box } = makeBox({ post: async p => { posts.push(clone(p)); signal(); return response; } });
    const first = await box.enqueue({ action: 'tuition_add', payload: { amount: 100 }, owner_username: 'mock' });
    await box.enqueue({ action: 'bank_upload', payload: { rows: [] }, owner_username: 'mock' });
    const drain = box.drainOutbox(() => {}, 'mock'); await started; await box.dismissEntry(first.key); finish({ success: true, id: 12 }); await drain;
    assert.equal(posts.length, 2); assert.equal(posts[1].action, 'bank_upload'); assert.equal(box.outboxSnapshot().length, 0);
    console.log('PASS dismissing in-flight entry cannot delete its neighbor');
  }
  {
    let finish, signal;
    const posts = [];
    const started = new Promise(r => signal = r), response = new Promise(r => finish = r);
    const { box } = makeBox({ post: async p => { posts.push(clone(p)); signal(); return response; } });
    const first = await box.enqueue({ action: 'student_add', payload: { name: 'Test' }, entity: { type: 'student', id: -90001 }, owner_username: 'mock' });
    const drain = box.drainOutbox(() => {}, 'mock');
    await started;
    await box.dismissEntry(first.key);
    finish({ success: true, id: 12 });
    await drain;
    assert.equal(posts.length, 2);
    assert.equal(posts[1].action, 'student_delete');
    assert.equal(posts[1].id, 12);
    assert.equal(box.outboxSnapshot().length, 0);
    console.log('PASS deleting an in-flight optimistic add queues a dependent delete with the real ID');
  }
  {
    let disk = []; let calls = 0;
    const { box } = makeBox({ disk, post: async () => ({ success: true, id: 12 }) });
    await box.enqueue({ action: 'tuition_add', payload: { amount: 100 }, owner_username: 'mock' });
    await box.drainOutbox(() => { calls++; throw Error('simulate crash before local remap'); }, 'mock');
    assert.equal(box.outboxSnapshot().length, 1); assert.ok(box.outboxSnapshot()[0].acknowledged_result);
    console.log('PASS success callback failure leaves durable acknowledgment journal');
  }
  {
    const staleDisk = [
      { key: 'stuck-upd', action: 'expense_update', payload: { id: 5, amount: 900, request_id: 'old-rid-1' }, owner_username: 'mock', created_at: 1, attempts: 3, failed: true, needs_review: true, error: 'نتیجه ثبت قبلی نیاز به بررسی مدیر ارشد دارد' },
      { key: 'stuck-rev', action: 'transaction_review', payload: { source_type: 'expense', source_id: 5, status: 'approved', request_id: 'old-rid-2' }, owner_username: 'mock', created_at: 2, attempts: 3, failed: true, needs_review: true, error: 'نتیجه ثبت قبلی نیاز به بررسی مدیر ارشد دارد' },
      { key: 'stuck-add', action: 'tuition_add', payload: { amount: 500, request_id: 'keep-rid-3' }, owner_username: 'mock', created_at: 3, attempts: 3, failed: true, needs_review: true, error: 'uncertain' },
    ];
    const posts = [];
    const { box } = makeBox({ disk: staleDisk, post: async (p) => { posts.push(clone(p)); return { success: true }; } });
    const loaded = await box.loadOutbox();
    assert.equal(loaded[0].needs_review, false);
    assert.equal(loaded[0].failed, false);
    assert.notEqual(loaded[0].payload.request_id, 'old-rid-1');
    assert.equal(loaded[1].failed, false);
    assert.notEqual(loaded[1].payload.request_id, 'old-rid-2');
    assert.equal(loaded[2].needs_review, true);
    assert.equal(loaded[2].payload.request_id, 'keep-rid-3');
    await box.clearReviewedEntry('stuck-add');
    assert.equal(box.outboxSnapshot().some(e => e.key === 'stuck-add'), false);
    console.log('PASS loadOutbox auto-heals stuck idempotent update/review entries while protecting creates');
  }
  {
    // 250 mixed actions must drain in exactly 3 unified outbox_batch requests (100, 100, 50) in strict order.
    const calls = [];
    const { box } = makeBox({
      post: async (p) => {
        calls.push({ action: p.action, count: p.items?.length || 1, actions: p.items?.map(i => i.action) || [p.action] });
        if (p.action === 'outbox_batch') {
          return { success: true, results: p.items.map((_, idx) => ({ success: true, id: idx + 1 })) };
        }
        return { success: true, id: 999 };
      },
    });
    const mix = ['tuition_add', 'expense_add', 'student_add', 'cheque_add', 'bank_match', 'bank_annotation', 'staff_add', 'payroll_add', 'school_update', 'category_add', 'message_add', 'sms_log_add'];
    for (let i = 0; i < 250; i++) {
      await box.enqueue({ action: mix[i % mix.length], payload: { amount: i + 1 }, owner_username: 'mock' });
    }
    const progress = [];
    const res = await box.drainOutbox(() => {}, 'mock', (p) => progress.push(p));
    assert.equal(res.sent, 250);
    assert.equal(calls.length, 3);
    assert.deepEqual(calls.map(c => c.action), ['outbox_batch', 'outbox_batch', 'outbox_batch']);
    assert.deepEqual(calls.map(c => c.count), [100, 100, 50]);
    assert.equal(box.OUTBOX_BATCH_SIZE, 100);
    assert.equal(progress[progress.length - 1].sent, 250);
    console.log('PASS 250 mixed actions drain in 3 unified 100-item outbox_batch requests');
  }
  {
    // Legacy server rejecting student_add + bank_match inside outbox_batch must NOT disable batching for tuition_add,
    // and bank_match/bank_annotation must fall back cleanly to bank_batch.
    const calls = [];
    const { box } = makeBox({
      post: async (p) => {
        calls.push({ action: p.action, count: p.items?.length || 1 });
        if (p.action === 'outbox_batch') {
          return {
            success: true,
            results: p.items.map((it) =>
              (it.action === 'student_add' || it.action === 'bank_match')
                ? { success: false, action: it.action, error: 'این نوع عملیات در ارسال دسته‌ای پشتیبانی نمی‌شود.' }
                : { success: true, id: 1 }
            ),
          };
        }
        if (p.action === 'bank_batch') {
          return { success: true, results: p.items.map(() => ({ success: true })) };
        }
        return { success: true, id: 1 };
      },
    });
    await box.enqueue({ action: 'student_add', payload: { name: 'S1' }, owner_username: 'mock' });
    await box.enqueue({ action: 'bank_match', payload: { id: 10 }, owner_username: 'mock' });
    await box.enqueue({ action: 'bank_match', payload: { id: 11 }, owner_username: 'mock' });
    await box.enqueue({ action: 'tuition_add', payload: { amount: 100 }, owner_username: 'mock' });
    await box.enqueue({ action: 'tuition_add', payload: { amount: 200 }, owner_username: 'mock' });
    await box.enqueue({ action: 'tuition_add', payload: { amount: 300 }, owner_username: 'mock' });
    const res = await box.drainOutbox(() => {}, 'mock');
    assert.equal(res.sent, 6);
    assert.equal(res.failed, 0);
    assert.ok(calls.some(c => c.action === 'outbox_batch' && c.count === 6), 'initial mixed batch tried all 6 items together');
    assert.ok(calls.some(c => c.action === 'bank_batch' && c.count === 2), 'bank_match fell back to bank_batch');
    assert.ok(calls.some(c => c.action === 'student_add' && c.count === 1), 'student_add fell back alone');
    // Second drain after unsupported actions are learned: student_add skips outbox_batch, bank_match goes straight to bank_batch, tuition_add batches directly.
    calls.length = 0;
    await box.enqueue({ action: 'student_add', payload: { name: 'S2' }, owner_username: 'mock' });
    await box.enqueue({ action: 'bank_match', payload: { id: 12 }, owner_username: 'mock' });
    await box.enqueue({ action: 'bank_match', payload: { id: 13 }, owner_username: 'mock' });
    await box.enqueue({ action: 'tuition_add', payload: { amount: 400 }, owner_username: 'mock' });
    await box.enqueue({ action: 'tuition_add', payload: { amount: 500 }, owner_username: 'mock' });
    const res2 = await box.drainOutbox(() => {}, 'mock');
    assert.equal(res2.sent, 5);
    assert.deepEqual(calls, [
      { action: 'student_add', count: 1 },
      { action: 'bank_batch', count: 2 },
      { action: 'outbox_batch', count: 2 },
    ]);
    console.log('PASS per-action fallback preserves 100-item batching and routes legacy bank_match to bank_batch');
  }
  {
    // Oversized base64 attachment is sent alone without blocking the surrounding batch.
    const calls = [];
    const { box } = makeBox({
      post: async (p) => {
        calls.push({ action: p.action, count: p.items?.length || 1 });
        if (p.action === 'outbox_batch') return { success: true, results: p.items.map(() => ({ success: true, id: 1 })) };
        return { success: true, id: 2 };
      },
    });
    await box.enqueue({ action: 'tuition_add', payload: { amount: 1, base64: 'A'.repeat(200_000) }, owner_username: 'mock' });
    await box.enqueue({ action: 'tuition_add', payload: { amount: 2 }, owner_username: 'mock' });
    await box.enqueue({ action: 'expense_add', payload: { amount: 3 }, owner_username: 'mock' });
    const res = await box.drainOutbox(() => {}, 'mock');
    assert.equal(res.sent, 3);
    assert.deepEqual(calls, [{ action: 'tuition_add', count: 1 }, { action: 'outbox_batch', count: 2 }]);
    console.log('PASS oversized base64 entry sends alone without blocking next unified batch');
  }
}
run().catch(e => { console.error(e); process.exitCode = 1; });

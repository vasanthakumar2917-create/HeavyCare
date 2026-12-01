/* HeavyCare test suite – run with:  node tests/run-tests.js */
'use strict';
const assert = require('assert');

// --- minimal LocalStorage shim so js/db.js runs under Node ---
const store = new Map();
globalThis.localStorage = {
  getItem: k => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: k => store.delete(k)
};

const CALC = require('../js/calc.js');
const DB = require('../js/db.js');

let passed = 0;
const failures = [];
function test(name, fn) {
  try { fn(); passed++; console.log('  ✔ ' + name); }
  catch (e) { failures.push(name); console.log('  ✘ ' + name + '\n      ' + e.message); }
}

console.log('\nCalculations');

test('invoice: labour + parts, GST 18% on taxable value', () => {
  const job = { labourHours: 2, labourRate: 850, parts: [{ qty: 1, unitPrice: 480 }, { qty: 12, unitPrice: 520 }] };
  const inv = CALC.computeInvoice(job, { gstRate: 18 }, 0);
  assert.strictEqual(inv.labour, 1700);
  assert.strictEqual(inv.parts, 480 + 12 * 520);          // 6720
  assert.strictEqual(inv.subtotal, 8420);
  assert.strictEqual(inv.gst, 1515.6);                    // 8420 × 18%
  assert.strictEqual(inv.total, 9935.6);
});

test('invoice: discount reduces taxable value before GST', () => {
  const job = { labourHours: 1, labourRate: 1000, parts: [] };
  const inv = CALC.computeInvoice(job, { gstRate: 18 }, 100);
  assert.strictEqual(inv.taxable, 900);
  assert.strictEqual(inv.gst, 162);
  assert.strictEqual(inv.total, 1062);
});

test('invoice: rejects discount larger than subtotal and negative discount', () => {
  const job = { labourHours: 1, labourRate: 500, parts: [] };
  assert.throws(() => CALC.computeInvoice(job, { gstRate: 18 }, 600), /cannot exceed/);
  assert.throws(() => CALC.computeInvoice(job, { gstRate: 18 }, -5), /negative/);
});

test('stock check: reports only lines where need exceeds stock, aggregated per part', () => {
  const parts = [{ id: 'P1', code: 'A', stockQty: 5 }, { id: 'P2', code: 'B', stockQty: 1 }];
  const lines = [{ partId: 'P1', qty: 3 }, { partId: 'P1', qty: 3 }, { partId: 'P2', qty: 1 }];
  const sh = CALC.stockCheck(lines, parts);
  assert.strictEqual(sh.length, 1);
  assert.deepStrictEqual(sh[0], { partId: 'P1', code: 'A', needed: 6, available: 5 });
});

test('MRP: shortage when open jobs need more than stock; completed jobs are ignored', () => {
  const parts = [{ id: 'P1', code: 'BP', name: 'Pads', stockQty: 6, reorderLevel: 8, leadTimeDays: 5 }];
  const jobs = [
    { status: 'Waiting Parts', parts: [{ partId: 'P1', qty: 4 }] },
    { status: 'In Progress', parts: [{ partId: 'P1', qty: 5 }] },
    { status: 'Completed', parts: [{ partId: 'P1', qty: 100 }] }
  ];
  const [r] = CALC.computeMRP(parts, jobs);
  assert.strictEqual(r.requirement, 9);
  assert.strictEqual(r.projected, -3);
  assert.strictEqual(r.shortage, 3);
  assert.strictEqual(r.orderQty, 11);       // reorder 8 − projected (−3)
  assert.strictEqual(r.status, 'Shortage');
});

test('MRP: below reorder level without shortage -> Reorder; well stocked -> OK', () => {
  const parts = [
    { id: 'A', code: 'A', stockQty: 10, reorderLevel: 6 },
    { id: 'B', code: 'B', stockQty: 50, reorderLevel: 6 }
  ];
  const jobs = [{ status: 'Created', parts: [{ partId: 'A', qty: 7 }] }];
  const [a, b] = CALC.computeMRP(parts, jobs);
  assert.strictEqual(a.shortage, 0);
  assert.strictEqual(a.status, 'Reorder');
  assert.strictEqual(a.orderQty, 3);       // 6 − (10 − 7)
  assert.strictEqual(b.status, 'OK');
  assert.strictEqual(b.orderQty, 0);
});

test('PM: kilometre overdue when odometer passes next service km', () => {
  const s = { intervalKm: 15000, lastServiceKm: 170000, lastServiceDate: '2026-09-01' };
  const r = CALC.pmStatus(s, 185000, '2026-12-01');
  assert.strictEqual(r.nextKm, 185000);
  assert.strictEqual(r.kmRemaining, 0);
  assert.strictEqual(r.status, 'Overdue');
});

test('PM: due soon within 500 km; OK when far from both limits', () => {
  const s = { intervalKm: 20000, lastServiceKm: 225000 };
  assert.strictEqual(CALC.pmStatus(s, 244700, '2026-12-01').status, 'Due Soon');
  assert.strictEqual(CALC.pmStatus(s, 230000, '2026-12-01').status, 'OK');
});

test('PM: calendar interval overdue when days remaining is negative', () => {
  const s = { intervalDays: 90, lastServiceDate: '2026-06-01' };
  const r = CALC.pmStatus(s, 0, '2026-12-01');   // due 2026-08-30
  assert.ok(r.daysRemaining < 0);
  assert.strictEqual(r.status, 'Overdue');
});

test('PM: calendar due date is computed in UTC without timezone drift', () => {
  const s = { intervalDays: 30, lastServiceDate: '2026-01-31' };
  assert.strictEqual(CALC.pmStatus(s, 0, '2026-01-01').nextDate, '2026-03-02');
});

console.log('\nData layer (LocalStorage)');

test('seed data loads with unique, prefixed IDs across collections', () => {
  const ids = DB.list('vehicles').map(v => v.id);
  assert.strictEqual(new Set(ids).size, ids.length);
  assert.ok(ids.every(id => /^VEH-\d{4}$/.test(id)));
  assert.ok(DB.list('jobs').length >= 3);
});

test('insert generates the next sequential ID and persists to LocalStorage', () => {
  const before = DB.list('customers').length;
  const rec = DB.insert('customers', { name: 'Test Co', phone: '9999999999' });
  assert.strictEqual(rec.id, 'CUS-' + String(before + 1).padStart(4, '0'));
  const saved = JSON.parse(localStorage.getItem('heavycare.v1'));
  assert.ok(saved.customers.some(c => c.id === rec.id));
});

test('IDs are never reused after deletion', () => {
  const a = DB.insert('mechanics', { name: 'Temp', skill: 'General', phone: '9000000001', status: 'Available' });
  DB.remove('mechanics', a.id);
  const b = DB.insert('mechanics', { name: 'Temp2', skill: 'General', phone: '9000000002', status: 'Available' });
  assert.notStrictEqual(a.id, b.id);
});

test('update merges fields and keeps the record ID', () => {
  const v = DB.list('vehicles')[0];
  const u = DB.update('vehicles', v.id, { odometer: v.odometer + 500 });
  assert.strictEqual(u.id, v.id);
  assert.strictEqual(u.odometer, v.odometer + 500);
  assert.strictEqual(u.regNo, v.regNo);
});

test('backup export and import round-trip; rejects non-HeavyCare files', () => {
  const json = DB.exportAll();
  DB.importAll(json);
  assert.strictEqual(DB.list('vehicles').length, JSON.parse(json).vehicles.length);
  assert.throws(() => DB.importAll('{"hello":1}'), /not a HeavyCare backup/);
  assert.throws(() => DB.importAll('not json'), /not valid JSON/);
});

test('reset restores demo data and admin login', () => {
  DB.insert('parts', { code: 'X', name: 'x', stockQty: 1, reorderLevel: 0 });
  DB.resetAll();
  assert.ok(!DB.list('parts').some(p => p.code === 'X'));
  assert.ok(DB.users().some(u => u.username === 'admin' && u.password === 'admin123'));
});

console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) { console.log('Failed: ' + failures.join(', ')); process.exit(1); }

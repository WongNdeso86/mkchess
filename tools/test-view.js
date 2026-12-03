'use strict';
const assert = require('assert');
const BV = require('../board-view.js');

// Putih di bawah
assert.strictEqual(BV.displayToIndex(0,  'w'), 56, 'w kiri-atas = a8');
assert.strictEqual(BV.displayToIndex(7,  'w'), 63, 'w kanan-atas = h8');
assert.strictEqual(BV.displayToIndex(56, 'w'), 0,  'w kiri-bawah = a1');
assert.strictEqual(BV.displayToIndex(63, 'w'), 7,  'w kanan-bawah = h1');
// Hitam di bawah
assert.strictEqual(BV.displayToIndex(0,  'b'), 7,  'b kiri-atas = h1');
assert.strictEqual(BV.displayToIndex(7,  'b'), 0,  'b kanan-atas = a1');
assert.strictEqual(BV.displayToIndex(56, 'b'), 63, 'b kiri-bawah = h8');
assert.strictEqual(BV.displayToIndex(63, 'b'), 56, 'b kanan-bawah = a8');
// Harus pemetaan 1-ke-1 (64 indeks berbeda)
for (const o of ['w', 'b']) {
  const s = new Set();
  for (let d = 0; d < 64; d++) s.add(BV.displayToIndex(d, o));
  assert.strictEqual(s.size, 64, 'pemetaan ' + o + ' harus 64 unik');
}
// Token kelas: tidak boleh kosong / berisi spasi
const cases = [
  {light:true}, {light:false, selected:true}, {light:true, hint:true},
  {light:false, hint:true, capture:true}, {light:true, lastmove:true},
  {light:false, selected:true, hint:true, capture:true, lastmove:true}
];
for (const c of cases) {
  const t = BV.squareClassTokens(c);
  for (const x of t) assert.ok(x.length > 0 && !/\s/.test(x), 'token buruk: "' + x + '"');
}
const cap = BV.squareClassTokens({light:true, hint:true, capture:true});
assert.ok(cap.includes('hint') && cap.includes('capture'));
const nocap = BV.squareClassTokens({light:true, hint:true});
assert.ok(nocap.includes('hint') && !nocap.includes('capture'));

console.log('TEST VIEW: SEMUA LULUS');

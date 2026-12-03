'use strict';
/* board-view.js — fungsi murni untuk tampilan papan. Dites di tools/test-view.js */
(function (root) {
  // disp = urutan kotak di layar (0 = kiri-atas ... 63 = kanan-bawah)
  // return = indeks papan (0 = a1, 7 = h1, 56 = a8, 63 = h8)
  function displayToIndex(disp, orientation) {
    const row = Math.floor(disp / 8);   // 0 = baris paling atas di layar
    const col = disp % 8;               // 0 = kolom paling kiri di layar
    if (orientation === 'w') return (7 - row) * 8 + col;   // putih di bawah
    return row * 8 + (7 - col);                            // hitam di bawah
  }

  // Mengembalikan array nama kelas CSS. TIDAK BOLEH ada token berisi spasi.
  function squareClassTokens(o) {
    const t = ['sq', o.light ? 'light' : 'dark'];
    if (o.selected) t.push('selected');
    if (o.hint) { t.push('hint'); if (o.capture) t.push('capture'); }
    if (o.lastmove) t.push('lastmove');
    return t;
  }

  const api = { displayToIndex, squareClassTokens };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.BoardView = api;
})(typeof window !== 'undefined' ? window : globalThis);

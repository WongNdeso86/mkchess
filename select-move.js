/*
 * select-move.js — fungsi murni pilih-langkah (bisa dipakai browser & node).
 *
 * selectMove({candidates, evals, bestCp, options})
 * - candidates: [{uci, count, scoreSum, wins}]
 * - evals: {uci: cp} hasil Stockfish untuk kandidat (cp dari sudut pandang pihak yang jalan)
 * - bestCp: eval langkah terbaik menurut Stockfish
 * - options: {minSupport:3, maxLossCp:60, variation:true, topK:3}
 *
 * Aturan:
 * 1. buang kandidat count < minSupport
 * 2. buang kandidat evals[uci] tidak ada, atau bestCp - evals[uci] > maxLossCp
 * 3. kalau kosong -> {source:'engine'}
 * 4. bobot = count + 3*scoreSum + 2*wins
 * 5. variation false -> bobot tertinggi; true -> topK lalu acak berbobot
 * 6. {source:'data', uci, weight}
 */
'use strict';
(function () {
  function num(x, d) { return typeof x === 'number' && isFinite(x) ? x : (d || 0); }

  function selectMove(args) {
    args = args || {};
    const candidates = args.candidates || [];
    const evals = args.evals || {};
    const bestCp = args.bestCp;
    const options = args.options || {};
    const minSupport = num(options.minSupport, 3);
    const maxLossCp = num(options.maxLossCp, 60);
    const variation = options.variation !== false; // default true
    const topK = Math.max(1, Math.floor(num(options.topK, 3)) || 3);

    const haveBest = typeof bestCp === 'number' && isFinite(bestCp);

    // 1. minSupport
    let pool = candidates.filter(c => c && c.uci && num(c.count, 0) >= minSupport);
    // 2. evals ada + tidak blunder
    pool = pool.filter(c => {
      const ev = evals[c.uci];
      if (typeof ev !== 'number' || !isFinite(ev)) return false;
      if (!haveBest) return false; // tanpa bestCp tidak bisa verifikasi
      return (bestCp - ev) <= maxLossCp;
    });
    // 3. kosong -> engine
    if (pool.length === 0) return { source: 'engine' };

    // 4. bobot
    const weighted = pool.map(c => ({
      uci: c.uci,
      weight: num(c.count, 0) + 3 * num(c.scoreSum, 0) + 2 * num(c.wins, 0)
    })).sort((a, b) => b.weight - a.weight);

    // 5. variasi
    if (!variation) return { source: 'data', uci: weighted[0].uci, weight: weighted[0].weight };
    const k = Math.min(topK, weighted.length);
    const top = weighted.slice(0, k);
    const total = top.reduce((s, x) => s + x.weight, 0) || 1;
    let r = Math.random() * total;
    let chosen = top[top.length - 1];
    for (let i = 0; i < top.length; i++) { r -= top[i].weight; if (r <= 0) { chosen = top[i]; break; } }
    return { source: 'data', uci: chosen.uci, weight: chosen.weight };
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { selectMove };
  if (typeof window !== 'undefined') window.SelectMove = { selectMove };
})();

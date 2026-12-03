/* app.js — Magnus-clone web app (offline, tanpa dependency). */
'use strict';
(function () {
  const C = window.Chess;
  let DATA = { positions: {}, meta: {} };
  let POSITIONS = {};

  // ---- Magnus Kuat ----
  const RESULT_WEIGHT = 3;        // bobot hasil Magnus lebih kuat dari sekadar frekuensi
  const WON_BONUS = 2;            // bonus tambahan untuk langkah dari game yang Magnus menangkan
  const PICK_BEST_RETRIEVAL = true; // pilih langkah Magnus tertinggi (insting menang) vs random berbobot
  const ENGINE_DEPTH = 8;         // fallback engine kuat: iterative deepening max depth
  const ENGINE_TIME_MS = 900;     // time cap per langkah (ms)

  // Buah SOLID penuh (full black / full white, tanpa transparan). Pakai glyph solid untuk keduanya; warna ditentukan CSS.
  const PIECES = { P: '♟', N: '♞', B: '♝', R: '♜', Q: '♛', K: '♚', p: '♟', n: '♞', b: '♝', r: '♜', q: '♛', k: '♚' };
  const FILES = 'abcdefgh';

  // ---- state ----
  let game = C.newGame();
  let states = [C.cloneState(game)];
  let keys = [C.canonicalKey(game)];
  let movesSan = [];
  let movesUci = []; // riwayat UCI dari posisi awal (untuk Stockfish repetisi)
  let movers = []; // 'w'/'b' pemilik langkah
  let userColor = 'w';
  let aiColor = 'b';
  let orientation = 'w';
  let selected = null;
  let legalForSelected = [];
  let gameOver = false;
  let resultText = '';
  let lastAiSource = '';
  let pendingPromo = null;
  let dragFrom = null;

  // ---- elemen ----
  const el = (id) => document.getElementById(id);
  const boardEl = el('board');

  // ---- AI Magnus-clone (hybrid Stockfish + data Magnus) ----
  const MOVETIME_MS = 500;
  const ENGINE_MOVETIME_MS = 1000;
  let sfAvailable = false;
  let aiThinking = false;
  let thinkId = 0;
  let variationOn = true;

  function num(x, d) { return typeof x === 'number' && isFinite(x) ? x : (d || 0); }

  // kandidat {uci,count,scoreSum,wins} dari data Magnus, hanya yang legal
  function candidatesFor(state, key) {
    const raw = POSITIONS[key] || [];
    const legalUcis = new Set(C.legalMoves(state).map(m => C.moveToUCI(m)));
    const groups = {};
    for (const e of raw) {
      let uci, count, scoreSum, wins;
      if (Array.isArray(e)) { uci = e[0]; count = num(e[1], 1); scoreSum = num(e[2], 0); wins = num(e[3], 0); }
      else { uci = e.uci; count = e.count != null ? num(e.count, 1) : 1; scoreSum = num(e.scoreSum != null ? e.scoreSum : (typeof e.score === 'number' ? e.score : 0), 0); wins = num(e.wins != null ? e.wins : (e.won ? 1 : 0), 0); }
      if (!uci || !legalUcis.has(uci)) continue;
      if (!groups[uci]) groups[uci] = { uci, count: 0, scoreSum: 0, wins: 0 };
      groups[uci].count += count; groups[uci].scoreSum += scoreSum; groups[uci].wins += wins;
    }
    return { candidates: Object.values(groups), rawCount: raw.length };
  }

  function strongFallback(state) {
    return C.strongEngineMove ? C.strongEngineMove(state, { maxDepth: ENGINE_DEPTH, timeMs: ENGINE_TIME_MS }) : C.engineMove(state, 4);
  }

  function scoreWeight(g) { return num(g.count, 0) + 3 * num(g.scoreSum, 0) + 2 * num(g.wins, 0); }

  async function chooseAiMove(state) {
    const key = C.canonicalKey(state);
    const historyUci = movesUci.slice(); // riwayat dari posisi awal
    const { candidates, rawCount } = candidatesFor(state, key);

    // Jalur lama kalau Stockfish gagal dimuat
    if (!sfAvailable || !window.SF) {
      if (candidates.length) {
        const chosen = candidates.reduce((a, b) => (scoreWeight(b) > scoreWeight(a) ? b : a));
        const move = C.moveFromUCI(state, chosen.uci);
        if (move) return { move, source: 'data', chosen, totalMatches: rawCount, key, weight: scoreWeight(chosen), evalOk: false };
      }
      return { move: strongFallback(state), source: 'engine', totalMatches: rawCount, key, sfFallback: true };
    }

    // 1) analisis terbaik Stockfish
    let res1;
    try { res1 = await window.SF.analyze({ movesUci: historyUci, multipv: 1, movetime: MOVETIME_MS }); }
    catch (_) { res1 = { bestmove: null, lines: [] }; }
    const bestCp = res1.lines && res1.lines[0] && typeof res1.lines[0].cp === 'number' ? res1.lines[0].cp : null;
    let bestmove = res1.bestmove;

    // 2) kalau ada kandidat: analisis kandidat terbatas
    let evals = {};
    if (candidates.length) {
      const searchmoves = candidates.map(c => c.uci);
      try {
        const res2 = await window.SF.analyze({ movesUci: historyUci, searchmoves, multipv: candidates.length, movetime: MOVETIME_MS });
        for (const ln of (res2.lines || [])) { if (ln.uci && typeof ln.cp === 'number') evals[ln.uci] = ln.cp; }
      } catch (_) { evals = {}; }
    }

    // 3) SelectMove pure
    const decision = window.SelectMove.selectMove({
      candidates, evals, bestCp,
      options: { minSupport: 3, maxLossCp: 60, variation: variationOn, topK: 3 }
    });

    if (decision.source === 'data') {
      const chosen = candidates.find(c => c.uci === decision.uci) || { uci: decision.uci, count: 0, scoreSum: 0, wins: 0 };
      const move = C.moveFromUCI(state, chosen.uci);
      if (move) return { move, source: 'data', chosen, totalMatches: rawCount, key, weight: decision.weight, evalOk: true, cp: evals[chosen.uci], bestCp };
    }

    // 4) source engine: pakai bestmove Stockfish (movetime naik 1000)
    let move = bestmove ? C.moveFromUCI(state, bestmove) : null;
    if (!move) {
      try {
        const res3 = await window.SF.analyze({ movesUci: historyUci, multipv: 1, movetime: ENGINE_MOVETIME_MS });
        if (res3.bestmove) move = C.moveFromUCI(state, res3.bestmove);
      } catch (_) {}
    }
    if (!move) move = strongFallback(state); // jaga-jaga
    return { move, source: 'engine', totalMatches: rawCount, key, bestCp };
  }

  // ---- history ----
  function pushMove(move, mover) {
    const san = C.moveToSAN(game, move);
    const next = C.applyMove(game, move);
    movesSan.push(san); movesUci.push(C.moveToUCI(move)); movers.push(mover); states.push(next); keys.push(C.canonicalKey(next));
    game = next; lastSquares = { from: move.from, to: move.to };
  }
  function popOne() {
    if (states.length <= 1) return;
    states.pop(); keys.pop(); movesSan.pop(); movesUci.pop(); movers.pop(); game = states[states.length - 1];
    lastSquares = null;
  }

  // ---- game over ----
  function evaluateGameOver() {
    gameOver = false; resultText = '';
    if (C.isCheckmate(game)) {
      gameOver = true;
      resultText = (game.turn === userColor) ? 'Skakmat — Magnus menang.' : 'Skakmat — KAMU MENANG! 🎉';
    } else if (C.isStalemate(game)) { gameOver = true; resultText = 'Seri — stalemate.'; }
    else if (C.isInsufficientMaterial(game)) { gameOver = true; resultText = 'Seri — materi tidak cukup.'; }
    else if (C.isFiftyMoveRule(game)) { gameOver = true; resultText = 'Seri — aturan 50 langkah.'; }
    else if (C.isThreefoldRepetition(keys)) { gameOver = true; resultText = 'Seri — threefold repetition.'; }
  }

  // ---- langkah ----
  function applyUserMove(move) {
    if (aiThinking) return;
    pushMove(move, userColor);
    selected = null; legalForSelected = [];
    evaluateGameOver();
    render();
    if (!gameOver && game.turn === aiColor) aiMove();
  }

  async function aiMove() {
    if (gameOver || game.turn !== aiColor || aiThinking) return;
    const id = ++thinkId;
    aiThinking = true; render(); // status "Magnus berpikir…", matikan input
    try {
      const choice = await chooseAiMove(game);
      if (id !== thinkId) return; // stale: undo/reset saat berpikir
      if (!choice.move) { return; }
      if (gameOver || game.turn !== aiColor) return;
      const m = choice.move;
      if (choice.source === 'data') {
        const c = choice.chosen;
        lastAiSource = '📚 Magnus (data, ' + (c.count || 0) + ' game, eval OK) — langkah ' + C.moveToSAN(game, m) +
          '; skor Magnus Σ' + round(c.scoreSum || 0, 1) + ', menang ' + (c.wins || 0) + '×, bobot ' + round(choice.weight || 0, 1) +
          '; posisi cocok: ' + choice.totalMatches + (typeof choice.cp === 'number' ? '; eval ' + choice.cp + ' cp' : '');
      } else {
        lastAiSource = '🤖 Stockfish' + (sfAvailable ? '' : ' (cadangan engine lama)') + ' — posisi di luar data Magnus; posisi cocok: ' + choice.totalMatches + '.';
      }
      pushMove(m, aiColor);
      evaluateGameOver();
    } finally {
      if (id === thinkId) { aiThinking = false; render(); }
    }
  }

  function round(x, n) { const p = Math.pow(10, n); return Math.round(x * p) / p; }

  // ---- klik & drag ----
  function onSquareClick(idx) {
    if (aiThinking || gameOver || game.turn !== userColor) return;
    if (selected === null) {
      const pc = game.board[idx];
      if (pc && C.colorOf(pc) === userColor) {
        selected = idx; legalForSelected = C.legalMoves(game).filter(m => m.from === idx); render();
      }
      return;
    }
    const matches = legalForSelected.filter(m => m.to === idx);
    if (matches.length) { maybePromote(selected, idx, matches); return; }
    // re-select
    const pc = game.board[idx];
    if (pc && C.colorOf(pc) === userColor) { selected = idx; legalForSelected = C.legalMoves(game).filter(m => m.from === idx); render(); }
    else { selected = null; legalForSelected = []; render(); }
  }

  function tryMove(from, to) {
    if (aiThinking || gameOver || game.turn !== userColor) return;
    const matches = C.legalMoves(game).filter(m => m.from === from && m.to === to);
    if (!matches.length) return;
    maybePromote(from, to, matches);
  }

  function maybePromote(from, to, matches) {
    if (matches.some(m => m.promotion)) { pendingPromo = { from, to, matches }; showPromo(matches); }
    else { applyUserMove(matches[0]); }
  }

  function showPromo(matches) {
    const color = userColor;
    const promoEl = el('promo');
    promoEl.style.display = 'flex';
    promoEl.querySelectorAll('button').forEach(btn => {
      const p = btn.getAttribute('data-promo');
      const key = (color === 'w' ? 'w' : 'b') + p.toUpperCase();
      btn.innerHTML = (window.PIECE_SVG && window.PIECE_SVG[key]) || '';
      btn.style.opacity = '1'; btn.style.textShadow = 'none';
    });
  }

  function choosePromo(p) {
    el('promo').style.display = 'none';
    if (!pendingPromo) return;
    const m = pendingPromo.matches.find(x => (x.promotion || '').toLowerCase() === p);
    pendingPromo = null;
    if (m) applyUserMove(m);
  }

  // ---- render ----
  function render() {
    try {
      renderBoard(); renderInfo();
    } catch (err) {
      console.error(err);
      selected = null; legalForSelected = []; // reset pilihan biar tidak error berulang
      try { renderBoard(); renderInfo(); } catch (err2) { console.error(err2); } // coba ulang maksimal 1 kali
    }
  }

  function renderBoard() {
    const frag = document.createDocumentFragment(); // bangun semua kotak, pasang sekali
    const lastMove = movesSan.length ? lastMoveSquares() : null;
    for (let disp = 0; disp < 64; disp++) {
      const idx = BoardView.displayToIndex(disp, orientation);
      let sq = document.createElement('div');
      try {
        const file = idx % 8, rank = Math.floor(idx / 8);
        const pc = game.board[idx];
        sq.className = BoardView.squareClassTokens({
          light: (file + rank) % 2 === 1,
          selected: selected === idx,
          hint: legalForSelected.some(m => m.to === idx),
          capture: !!pc,
          lastmove: !!(lastMove && (lastMove.from === idx || lastMove.to === idx))
        }).join(' ');
        sq.dataset.idx = idx;
        // koordinat
        if (orientation === 'w' ? file === 0 : file === 7) { const r = document.createElement('span'); r.className = 'coord rank'; r.textContent = String(rank + 1); sq.appendChild(r); }
        if (orientation === 'w' ? rank === 0 : rank === 7) { const f = document.createElement('span'); f.className = 'coord file'; f.textContent = FILES[file]; sq.appendChild(f); }

        if (pc) {
          const span = document.createElement('span');
          const white = C.isWhite(pc);
          const svgKey = (white ? 'w' : 'b') + pc.toUpperCase();
          span.className = 'piece ' + (white ? 'white' : 'black');
          span.style.opacity = '1'; span.style.pointerEvents = 'none';
          span.innerHTML = (window.PIECE_SVG && window.PIECE_SVG[svgKey]) || '';
          sq.appendChild(span);
        }

        // klik
        sq.addEventListener('click', () => onSquareClick(idx));
        // drag
        if (pc && C.colorOf(pc) === userColor && !gameOver && !aiThinking && game.turn === userColor) sq.setAttribute('draggable', 'true');
        sq.addEventListener('dragstart', (e) => {
          if (aiThinking || gameOver || game.turn !== userColor) { e.preventDefault(); return; }
          const p = game.board[idx]; if (!p || C.colorOf(p) !== userColor) { e.preventDefault(); return; }
          dragFrom = idx; try { e.dataTransfer.setData('text/plain', String(idx)); } catch (_) {}
        });
        sq.addEventListener('dragover', (e) => e.preventDefault());
        sq.addEventListener('drop', (e) => { e.preventDefault(); const from = dragFrom; dragFrom = null; if (from != null) tryMove(from, idx); });

        frag.appendChild(sq);
      } catch (err) {
        console.error('gagal gambar kotak', idx, err);
        // tetap tambahkan kotak kosong supaya papan selalu 64 kotak
        if (!sq.className) sq.className = 'sq';
        if (!sq.dataset.idx) sq.dataset.idx = idx;
        frag.appendChild(sq);
      }
    }
    boardEl.replaceChildren(frag); // jangan innerHTML='' + append satu-satu
  }

  // simpan snapshot langkah terakhir untuk highlight
  let lastSquares = null;
  function lastMoveSquares() { return lastSquares; }

  function renderInfo() {
    // status
    let status;
    if (gameOver) status = '🏁 ' + resultText;
    else if (aiThinking) { status = 'Giliran Magnus — Magnus berpikir…'; }
    else {
      const turnName = game.turn === userColor ? 'Giliran kamu' : 'Giliran Magnus';
      const check = C.isInCheck(game, game.turn) ? ' — SKAK!' : '';
      status = turnName + check + ' (kamu: ' + (userColor === 'w' ? 'Putih' : 'Hitam') + ', Magnus: ' + (aiColor === 'w' ? 'Putih' : 'Hitam') + ')';
    }
    el('status').textContent = status;
    el('source').textContent = lastAiSource;

    // daftar langkah
    let list = '';
    for (let i = 0; i < movesSan.length; i += 2) {
      list += (i / 2 + 1) + '. ' + movesSan[i] + ' ' + (movesSan[i + 1] || '') + '\n';
    }
    el('moves').textContent = list.trim() || '(belum ada langkah)';
    el('fen').value = C.toFEN(game);
    el('pgn').value = buildPGN();

    el('undo').disabled = movesSan.length === 0;
    el('resign').disabled = gameOver;
    el('exportPgn').disabled = movesSan.length === 0;
  }

  function buildPGN() {
    const result = pgnResult();
    const date = new Date().toISOString().slice(0, 10).replace(/-/g, '.');
    const headers = [
      '[Event "Magnus Clone"]', '[Site "offline"]', '[Date "' + date + '"]', '[Round "-"]',
      '[White "' + (userColor === 'w' ? 'Kamu' : 'Magnus-clone') + '"]',
      '[Black "' + (userColor === 'b' ? 'Kamu' : 'Magnus-clone') + '"]',
      '[Result "' + result + '"]'
    ];
    let body = '';
    for (let i = 0; i < movesSan.length; i++) { if (i % 2 === 0) body += (i / 2 + 1) + '. '; body += movesSan[i] + ' '; }
    body += result;
    return headers.join('\n') + '\n\n' + body.trim() + '\n';
  }

  function pgnResult() {
    if (!gameOver) return '*';
    if (/MENANG/.test(resultText)) return userColor === 'w' ? '1-0' : '0-1';
    if (/Magnus menang|menyerah/.test(resultText)) return userColor === 'w' ? '0-1' : '1-0';
    if (/Seri/.test(resultText)) return '1/2-1/2';
    return '*';
  }

  // ---- reset / warna ----
  function reset(color) {
    thinkId++; if (window.SF) window.SF.stop(); aiThinking = false; // batalkan hasil lama
    if (color) { userColor = color; aiColor = color === 'w' ? 'b' : 'w'; orientation = color; }
    game = C.newGame(); states = [C.cloneState(game)]; keys = [C.canonicalKey(game)];
    movesSan = []; movesUci = []; movers = []; selected = null; legalForSelected = []; gameOver = false; resultText = '';
    lastAiSource = ''; lastSquares = null; pendingPromo = null;
    render();
    if (!gameOver && game.turn === aiColor) aiMove();
  }

  // ---- events ----
  el('chooseWhite').addEventListener('click', () => { el('start').style.display = 'none'; reset('w'); });
  el('chooseBlack').addEventListener('click', () => { el('start').style.display = 'none'; reset('b'); });
  el('chooseRandom').addEventListener('click', () => { el('start').style.display = 'none'; reset(Math.random() < 0.5 ? 'w' : 'b'); });
  el('newGame').addEventListener('click', () => { el('start').style.display = 'flex'; });
  el('undo').addEventListener('click', () => { thinkId++; if (window.SF) window.SF.stop(); aiThinking = false; popOne(); gameOver = false; resultText = ''; selected = null; legalForSelected = []; render(); });
  el('reset').addEventListener('click', () => reset(userColor));
  el('resign').addEventListener('click', () => { if (gameOver) return; thinkId++; if (window.SF) window.SF.stop(); aiThinking = false; gameOver = true; resultText = 'Kamu menyerah. Magnus menang.'; render(); });
  el('flip').addEventListener('click', () => { orientation = orientation === 'w' ? 'b' : 'w'; render(); });
  el('exportPgn').addEventListener('click', () => {
    const blob = new Blob([buildPGN()], { type: 'text/plain' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'magnus-clone.pgn';
    document.body.appendChild(a); a.click(); a.remove();
  });
  el('promo').querySelectorAll('button').forEach(btn => btn.addEventListener('click', () => choosePromo(btn.getAttribute('data-promo'))));
  el('variation').addEventListener('change', () => { variationOn = el('variation').checked; });

  // ---- init meta + Stockfish ----
  async function init() {
    // Langkah 7: memuat data/magnus.json via fetch (server lokal wajib; bukan file://)
    el('meta').textContent = 'Memuat data Magnus…';
    try {
      const resp = await fetch('data/magnus.json');
      if (!resp.ok) throw new Error('HTTP ' + resp.status);
      DATA = await resp.json();
      POSITIONS = DATA.positions || {};
    } catch (e) {
      DATA = { positions: {}, meta: {} }; POSITIONS = {};
      el('meta').textContent = 'Gagal memuat data/magnus.json';
      try { console.error('Gagal memuat data Magnus:', e && e.message ? e.message : e); } catch (_) {}
    }
    const m = DATA.meta || {};
    el('meta').textContent = 'data: ' + (m.totalGames || 0) + ' game, ' + (m.totalMagnusMoves || 0) + ' langkah Magnus, ' + (m.uniquePositions || 0) + ' posisi unik';
    el('note').textContent = 'Catatan kejujuran: "Magnus Kuat" = langkah historis Magnus yang diverifikasi Stockfish + Stockfish saat di luar data; bukan Magnus asli; tidak ada jaminan tak terkalahkan. Statistik historis Magnus 2001–2022 (bukan kekuatan AI): skor rata-rata ' + (m.magnusScorePct != null ? m.magnusScorePct + '%' : '—') + ' di dataset ini, bukan peluangmu kalah & tidak bisa dinaikkan. Data: ' + (m.source || 'Carlsen CSV/PGN') + '.';
    render();
    // Stockfish lokal (WASM single-thread). Kalau gagal, pakai engine cadangan.
    if (window.SF) {
      sfAvailable = await window.SF.init();
      if (!sfAvailable) el('sfWarning').textContent = 'Stockfish gagal dimuat, memakai engine cadangan';
    } else {
      sfAvailable = false; el('sfWarning').textContent = 'Stockfish gagal dimuat, memakai engine cadangan';
    }
    render();
  }

  init();
})();

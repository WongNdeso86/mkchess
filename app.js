/* app.js — Magnus-clone web app (offline, tanpa dependency). */
'use strict';
(function () {
  const C = window.Chess;
  const DATA = window.MAGNUS_DATA || { positions: {}, meta: {}, games: [] };
  const POSITIONS = DATA.positions || {};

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

  // ---- AI Magnus-clone ----
  function chooseAiMove(state) {
    const key = C.canonicalKey(state);
    const legal = C.legalMoves(state);
    const raw = POSITIONS[key] || [];
    const legalUcis = new Set(legal.map(m => C.moveToUCI(m)));

    // kelompokkan per langkah (uci)
    const groups = {};
    for (const e of raw) {
      if (!groups[e.uci]) groups[e.uci] = { uci: e.uci, san: e.san, count: 0, scoreSum: 0, wins: 0 };
      const g = groups[e.uci]; g.count++; g.scoreSum += (typeof e.score === 'number' ? e.score : 0); if (e.won) g.wins++;
    }
    const candidates = Object.values(groups).filter(g => legalUcis.has(g.uci));

    if (candidates.length) {
      // Magnus Kuat: probabilitas ∝ frekuensi + hasil, dengan bobot hasil naik + bonus menang.
      // Pilih langkah tertinggi (insting menang kuat) sambil tetap kandidatnya langkah MAGNUS.
      const weightOf = (g) => g.count + RESULT_WEIGHT * g.scoreSum + WON_BONUS * g.wins;
      let chosen;
      if (PICK_BEST_RETRIEVAL) {
        chosen = candidates.reduce((a, b) => (weightOf(b) > weightOf(a) ? b : a));
      } else {
        const weights = candidates.map(weightOf);
        const total = weights.reduce((a, b) => a + b, 0) || 1;
        let r = Math.random() * total; chosen = candidates[candidates.length - 1];
        for (let i = 0; i < candidates.length; i++) { r -= weights[i]; if (r <= 0) { chosen = candidates[i]; break; } }
      }
      const move = C.moveFromUCI(state, chosen.uci);
      if (move) return { move, source: 'data', chosen, totalMatches: raw.length, key, weight: weightOf(chosen) };
    }
    // di luar data Magnus → ENGINE KUAT
    const move = (C.strongEngineMove ? C.strongEngineMove(state, { maxDepth: ENGINE_DEPTH, timeMs: ENGINE_TIME_MS }) : C.engineMove(state, 4));
    return { move, source: 'engine', totalMatches: raw.length, key };
  }

  // ---- history ----
  function pushMove(move, mover) {
    const san = C.moveToSAN(game, move);
    const next = C.applyMove(game, move);
    movesSan.push(san); movers.push(mover); states.push(next); keys.push(C.canonicalKey(next));
    game = next; lastSquares = { from: move.from, to: move.to };
  }
  function popOne() {
    if (states.length <= 1) return;
    states.pop(); keys.pop(); movesSan.pop(); movers.pop(); game = states[states.length - 1];
    lastSquares = null;
  }

  // ---- game over ----
  function evaluateGameOver() {
    const lm = C.legalMoves(game);
    gameOver = false; resultText = '';
    if (lm.length === 0) {
      gameOver = true;
      if (C.isInCheck(game, game.turn)) resultText = (game.turn === userColor) ? 'Skakmat — Magnus menang.' : 'Skakmat — KAMU MENANG! 🎉';
      else resultText = 'Seri — stalemate.';
    } else if (C.isInsufficientMaterial(game)) { gameOver = true; resultText = 'Seri — materi tidak cukup.'; }
    else if (game.halfmove >= 100) { gameOver = true; resultText = 'Seri — aturan 50 langkah.'; }
    else if (C.isThreefoldRepetition(keys)) { gameOver = true; resultText = 'Seri — threefold repetition.'; }
  }

  // ---- langkah ----
  function applyUserMove(move) {
    pushMove(move, userColor);
    selected = null; legalForSelected = [];
    evaluateGameOver();
    render();
    if (!gameOver && game.turn === aiColor) aiMove();
  }

  function aiMove() {
    if (gameOver || game.turn !== aiColor) return;
    const choice = chooseAiMove(game);
    if (!choice.move) { render(); return; }
    const m = choice.move;
    if (choice.source === 'data') {
      const c = choice.chosen;
      lastAiSource = '📚 Magnus Kuat (data): langkah ' + c.san + ' — pernah dia main ' + c.count + '× di posisi ini' +
        ' (skor Magnus Σ' + round(c.scoreSum, 1) + ', menang ' + c.wins + '×, bobot ' + round(choice.weight || 0, 1) + '); total posisi cocok: ' + choice.totalMatches +
        '; pilih langkah Magnus tertinggi, bias menang.';
    } else {
      lastAiSource = '🤖 Di luar data Magnus → ENGINE KUAT (alpha-beta + iterative deepening + quiescence + transposition table + move ordering + eval, depth ' + ENGINE_DEPTH + '/' + ENGINE_TIME_MS + 'ms). Posisi cocok di data: ' + choice.totalMatches + '.';
    }
    pushMove(m, aiColor);
    evaluateGameOver();
    render();
  }

  function round(x, n) { const p = Math.pow(10, n); return Math.round(x * p) / p; }

  // ---- klik & drag ----
  function onSquareClick(idx) {
    if (gameOver || game.turn !== userColor) return;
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
    if (gameOver || game.turn !== userColor) return;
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
      btn.textContent = color === 'w' ? PIECES[p.toUpperCase()] : PIECES[p];
      btn.style.opacity = '1';
      btn.style.color = color === 'w' ? '#fff' : '#000';
      btn.style.webkitTextStroke = color === 'w' ? '1px #000' : '1px #fff';
      btn.style.textShadow = 'none';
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
    renderBoard(); renderInfo();
  }

  function renderBoard() {
    boardEl.innerHTML = '';
    const lastMove = movesSan.length ? lastMoveSquares() : null;
    for (let disp = 0; disp < 64; disp++) {
      const idx = orientation === 'w' ? disp : (63 - disp);
      const sq = document.createElement('div');
      const file = idx % 8, rank = Math.floor(idx / 8);
      const light = (file + rank) % 2 === 1;
      sq.className = 'sq ' + (light ? 'light' : 'dark');
      sq.dataset.idx = idx;
      // koordinat
      if (orientation === 'w' ? file === 0 : file === 7) { const r = document.createElement('span'); r.className = 'coord rank'; r.textContent = String(rank + 1); sq.appendChild(r); }
      if (orientation === 'w' ? rank === 0 : rank === 7) { const f = document.createElement('span'); f.className = 'coord file'; f.textContent = FILES[file]; sq.appendChild(f); }

      const pc = game.board[idx];
      if (pc) { const span = document.createElement('span'); span.className = 'piece ' + (C.isWhite(pc) ? 'white' : 'black'); span.textContent = PIECES[pc]; sq.appendChild(span); }

      if (selected === idx) sq.classList.add('selected');
      if (legalForSelected.some(m => m.to === idx)) sq.classList.add('hint' + (pc ? ' capture' : ''));
      if (lastMove && (lastMove.from === idx || lastMove.to === idx)) sq.classList.add('lastmove');

      // klik
      sq.addEventListener('click', () => onSquareClick(idx));
      // drag
      if (pc && C.colorOf(pc) === userColor && !gameOver && game.turn === userColor) sq.setAttribute('draggable', 'true');
      sq.addEventListener('dragstart', (e) => {
        if (gameOver || game.turn !== userColor) { e.preventDefault(); return; }
        const p = game.board[idx]; if (!p || C.colorOf(p) !== userColor) { e.preventDefault(); return; }
        dragFrom = idx; try { e.dataTransfer.setData('text/plain', String(idx)); } catch (_) {}
      });
      sq.addEventListener('dragover', (e) => e.preventDefault());
      sq.addEventListener('drop', (e) => { e.preventDefault(); const from = dragFrom; dragFrom = null; if (from != null) tryMove(from, idx); });

      boardEl.appendChild(sq);
    }
  }

  // simpan snapshot langkah terakhir untuk highlight
  let lastSquares = null;
  function lastMoveSquares() { return lastSquares; }

  function renderInfo() {
    // status
    let status;
    if (gameOver) status = '🏁 ' + resultText;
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
    if (color) { userColor = color; aiColor = color === 'w' ? 'b' : 'w'; orientation = color; }
    game = C.newGame(); states = [C.cloneState(game)]; keys = [C.canonicalKey(game)];
    movesSan = []; movers = []; selected = null; legalForSelected = []; gameOver = false; resultText = '';
    lastAiSource = ''; lastSquares = null; pendingPromo = null;
    render();
    if (!gameOver && game.turn === aiColor) aiMove();
  }

  // ---- events ----
  el('chooseWhite').addEventListener('click', () => { el('start').style.display = 'none'; reset('w'); });
  el('chooseBlack').addEventListener('click', () => { el('start').style.display = 'none'; reset('b'); });
  el('chooseRandom').addEventListener('click', () => { el('start').style.display = 'none'; reset(Math.random() < 0.5 ? 'w' : 'b'); });
  el('newGame').addEventListener('click', () => { el('start').style.display = 'flex'; });
  el('undo').addEventListener('click', () => { popOne(); gameOver = false; resultText = ''; selected = null; legalForSelected = []; render(); });
  el('reset').addEventListener('click', () => reset(userColor));
  el('resign').addEventListener('click', () => { if (gameOver) return; gameOver = true; resultText = 'Kamu menyerah. Magnus menang.'; render(); });
  el('flip').addEventListener('click', () => { orientation = orientation === 'w' ? 'b' : 'w'; render(); });
  el('exportPgn').addEventListener('click', () => {
    const blob = new Blob([buildPGN()], { type: 'text/plain' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'magnus-clone.pgn';
    document.body.appendChild(a); a.click(); a.remove();
  });
  el('promo').querySelectorAll('button').forEach(btn => btn.addEventListener('click', () => choosePromo(btn.getAttribute('data-promo'))));

  // ---- init meta ----
  const m = DATA.meta || {};
  el('meta').textContent = 'data: ' + (m.totalGames || 0) + ' game, ' + (m.totalMagnusMoves || 0) + ' langkah Magnus, ' + (m.uniquePositions || 0) + ' posisi unik' + (m.magnusScorePct != null ? ', skor ' + m.magnusScorePct + '%' : '');
  el('note').textContent = 'Catatan kejujuran: "Magnus Kuat" = retrieval persis langkah Magnus (bias menang) + engine kuat buatan sendiri, bukan Magnus Carlsen sungguhan; tidak menjamin tak terkalahkan & tidak menjamin kekuatan penuh Magnus. Skor historis 64,8% = statistik dataset, bukan kekuatan AI. Data: ' + (m.source || 'Carlsen CSV/PGN') + '.';

  render();
})();

/*
 * chess.js — engine catur standar tanpa dependency.
 * Papan: array 64, indeks 0 = a1, 7 = h1, 56 = a8, 63 = h8.
 * Buah: 'P','N','B','R','Q','K' (putih) / huruf kecil (hitam), '' kosong.
 */
'use strict';

const FILES = 'abcdefgh';
const WHITE = 'w';
const BLACK = 'b';
const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

const KNIGHT_DELTAS = [17, 15, 10, 6, -6, -10, -15, -17];
const KING_DELTAS = [9, 8, 7, 1, -1, -7, -8, -9];
const BISHOP_DIRS = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
const ROOK_DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const QUEEN_DIRS = BISHOP_DIRS.concat(ROOK_DIRS);

const PIECE_VALUE = { P: 100, N: 320, B: 330, R: 500, Q: 900, K: 20000 };

// ---------- koordinat ----------
function squareToIndex(sq) {
  const f = sq.charCodeAt(0) - 97;
  const r = parseInt(sq[1], 10) - 1;
  return r * 8 + f;
}
function indexToSquare(i) {
  return FILES[i % 8] + String(1 + Math.floor(i / 8));
}
function fileOf(i) { return i % 8; }
function rankOf(i) { return Math.floor(i / 8); }
function isWhite(pc) { return pc !== '' && pc === pc.toUpperCase(); }
function colorOf(pc) { return isWhite(pc) ? WHITE : BLACK; }

// ---------- FEN ----------
function emptyBoard() { return new Array(64).fill(''); }

function boardFEN(board) {
  let out = '';
  for (let rank = 7; rank >= 0; rank--) {
    let empty = 0;
    for (let file = 0; file < 8; file++) {
      const pc = board[rank * 8 + file];
      if (pc === '') { empty++; }
      else { if (empty) { out += empty; empty = 0; } out += pc; }
    }
    if (empty) out += empty;
    if (rank > 0) out += '/';
  }
  return out;
}

function castlingFEN(c) {
  let s = '';
  if (c.K) s += 'K';
  if (c.Q) s += 'Q';
  if (c.k) s += 'k';
  if (c.q) s += 'q';
  return s === '' ? '-' : s;
}

function toFEN(state) {
  const ep = state.ep >= 0 ? indexToSquare(state.ep) : '-';
  return [
    boardFEN(state.board),
    state.turn,
    castlingFEN(state.castling),
    ep,
    state.halfmove,
    state.fullmove
  ].join(' ');
}

// Kunci posisi untuk pencocokan (tanpa halfmove/fullmove).
function canonicalKey(state) {
  const ep = state.ep >= 0 ? indexToSquare(state.ep) : '-';
  return [boardFEN(state.board), state.turn, castlingFEN(state.castling), ep].join(' ');
}

function parseFEN(fen) {
  const parts = fen.trim().split(/\s+/);
  const board = emptyBoard();
  const rows = parts[0].split('/');
  for (let r = 0; r < 8; r++) {
    const rank = 7 - r; // baris FEN rank8 dulu
    let file = 0;
    for (const ch of rows[r]) {
      if (ch >= '1' && ch <= '8') { file += parseInt(ch, 10); }
      else { board[rank * 8 + file] = ch; file++; }
    }
  }
  const castling = { K: false, Q: false, k: false, q: false };
  const cstr = parts[2] || '-';
  if (cstr.includes('K')) castling.K = true;
  if (cstr.includes('Q')) castling.Q = true;
  if (cstr.includes('k')) castling.k = true;
  if (cstr.includes('q')) castling.q = true;
  return {
    board,
    turn: (parts[1] || 'w') === 'b' ? BLACK : WHITE,
    castling,
    ep: (parts[3] && parts[3] !== '-') ? squareToIndex(parts[3]) : -1,
    halfmove: parseInt(parts[4] || '0', 10) || 0,
    fullmove: parseInt(parts[5] || '1', 10) || 1
  };
}

function newGame() { return parseFEN(START_FEN); }
function cloneState(s) {
  return { board: s.board.slice(), turn: s.turn, castling: { ...s.castling }, ep: s.ep, halfmove: s.halfmove, fullmove: s.fullmove };
}

// ---------- serangan ----------
function isSquareAttacked(board, sq, byColor) {
  const f = fileOf(sq), r = rankOf(sq);
  // pion
  if (byColor === WHITE) {
    // pion putih di (sq-7) menyerang sq+... kita cek pion di sq-9/sq-7?
    // pion putih di square p menyerang p+7 (kiri) dan p+9 (kanan). sq diserang jika ada 'P' di sq-7 atau sq-9.
    if (f > 0 && r > 0 && board[sq - 9] === 'P') return true;
    if (f < 7 && r > 0 && board[sq - 7] === 'P') return true;
  } else {
    // pion hitam menyerang turun; sq diserang jika ada 'p' di sq+7 atau sq+9.
    if (f < 7 && r < 7 && board[sq + 9] === 'p') return true;
    if (f > 0 && r < 7 && board[sq + 7] === 'p') return true;
  }
  // kuda
  const knight = byColor === WHITE ? 'N' : 'n';
  for (const d of KNIGHT_DELTAS) {
    const t = sq + d;
    if (t < 0 || t >= 64) continue;
    if (Math.abs(fileOf(t) - f) > 2) continue;
    if (board[t] === knight) return true;
  }
  // raja
  const king = byColor === WHITE ? 'K' : 'k';
  for (const d of KING_DELTAS) {
    const t = sq + d;
    if (t < 0 || t >= 64) continue;
    if (Math.abs(fileOf(t) - f) > 1) continue;
    if (board[t] === king) return true;
  }
  // peluncur + ratu (diagonal)
  const bishop = byColor === WHITE ? 'B' : 'b';
  const rook = byColor === WHITE ? 'R' : 'r';
  const queen = byColor === WHITE ? 'Q' : 'q';
  for (const [df, dr] of BISHOP_DIRS) {
    let nf = f + df, nr = r + dr;
    while (nf >= 0 && nf < 8 && nr >= 0 && nr < 8) {
      const t = nr * 8 + nf; const pc = board[t];
      if (pc !== '') { if (pc === bishop || pc === queen) return true; break; }
      nf += df; nr += dr;
    }
  }
  // benteng + ratu (orthogonal)
  for (const [df, dr] of ROOK_DIRS) {
    let nf = f + df, nr = r + dr;
    while (nf >= 0 && nf < 8 && nr >= 0 && nr < 8) {
      const t = nr * 8 + nf; const pc = board[t];
      if (pc !== '') { if (pc === rook || pc === queen) return true; break; }
      nf += df; nr += dr;
    }
  }
  return false;
}

function isInCheck(state, color) {
  const king = color === WHITE ? 'K' : 'k';
  const ksq = state.board.indexOf(king);
  if (ksq < 0) return false;
  return isSquareAttacked(state.board, ksq, color === WHITE ? BLACK : WHITE);
}

// ---------- gerakan ----------
function makeMove(from, to, piece, captured, flag, promotion) {
  return { from, to, piece, captured: captured || '', flag: flag || 'n', promotion: promotion || null };
}

function genPawnMoves(state, s, color, moves) {
  const board = state.board;
  const f = fileOf(s), r = rankOf(s);
  const dir = color === WHITE ? 8 : -8;
  const startRank = color === WHITE ? 1 : 6;
  const promoRank = color === WHITE ? 7 : 0;
  const pawn = color === WHITE ? 'P' : 'p';

  function addPawn(target, captured, flag) {
    const tr = rankOf(target);
    if (tr === promoRank) {
      for (const promo of ['q', 'r', 'b', 'n']) moves.push(makeMove(s, target, pawn, captured, flag === 'e' ? 'e' : (captured ? 'c' : 'n'), promo));
    } else {
      moves.push(makeMove(s, target, pawn, captured, flag || (captured ? 'c' : 'n'), null));
    }
  }

  const one = s + dir;
  if (one >= 0 && one < 64 && board[one] === '') {
    addPawn(one, '', 'n');
    if (r === startRank) {
      const two = s + dir * 2;
      if (board[two] === '') moves.push(makeMove(s, two, pawn, '', 'n', null)); // double; ep ditangani di apply
    }
  }
  // tangkapan
  const caps = color === WHITE ? [s + 7, s + 9] : [s - 7, s - 9];
  for (const t of caps) {
    if (t < 0 || t >= 64) continue;
    if (Math.abs(fileOf(t) - f) !== 1) continue;
    if (board[t] !== '' && colorOf(board[t]) !== color) { addPawn(t, board[t], 'c'); }
    else if (t === state.ep) { addPawn(t, color === WHITE ? 'p' : 'P', 'e'); }
  }
}

function addSlide(state, s, color, dirs, pieceName, moves) {
  const board = state.board; const f = fileOf(s), r = rankOf(s);
  for (const [df, dr] of dirs) {
    let nf = f + df, nr = r + dr;
    while (nf >= 0 && nf < 8 && nr >= 0 && nr < 8) {
      const t = nr * 8 + nf; const pc = board[t];
      if (pc === '') { moves.push(makeMove(s, t, pieceName, '', 'n', null)); }
      else { if (colorOf(pc) !== color) moves.push(makeMove(s, t, pieceName, pc, 'c', null)); break; }
      nf += df; nr += dr;
    }
  }
}

function genPseudo(state) {
  const moves = []; const board = state.board; const color = state.turn;
  const enemy = color === WHITE ? BLACK : WHITE;
  for (let s = 0; s < 64; s++) {
    const pc = board[s]; if (pc === '') continue;
    if (colorOf(pc) !== color) continue;
    const P = pc.toUpperCase();
    if (P === 'P') { genPawnMoves(state, s, color, moves); continue; }
    if (P === 'N') {
      const f = fileOf(s), r = rankOf(s);
      for (const d of KNIGHT_DELTAS) {
        const t = s + d; if (t < 0 || t >= 64) continue;
        if (Math.abs(fileOf(t) - f) > 2) continue;
        if (Math.abs(rankOf(t) - r) > 2) continue;
        const tp = board[t];
        if (tp === '') moves.push(makeMove(s, t, pc, '', 'n', null));
        else if (colorOf(tp) === enemy) moves.push(makeMove(s, t, pc, tp, 'c', null));
      }
      continue;
    }
    if (P === 'B') { addSlide(state, s, color, BISHOP_DIRS, pc, moves); continue; }
    if (P === 'R') { addSlide(state, s, color, ROOK_DIRS, pc, moves); continue; }
    if (P === 'Q') { addSlide(state, s, color, QUEEN_DIRS, pc, moves); continue; }
    if (P === 'K') {
      const f = fileOf(s), r = rankOf(s);
      for (const d of KING_DELTAS) {
        const t = s + d; if (t < 0 || t >= 64) continue;
        if (Math.abs(fileOf(t) - f) > 1) continue;
        if (Math.abs(rankOf(t) - r) > 1) continue;
        const tp = board[t];
        if (tp === '') moves.push(makeMove(s, t, pc, '', 'n', null));
        else if (colorOf(tp) === enemy) moves.push(makeMove(s, t, pc, tp, 'c', null));
      }
      // rokade
      const c = state.castling;
      if (color === WHITE && s === 4) {
        if (c.K && board[5] === '' && board[6] === '' && board[7] === 'R' &&
            !isInCheck(state, WHITE) && !isSquareAttacked(board, 5, BLACK) && !isSquareAttacked(board, 6, BLACK)) {
          moves.push(makeMove(4, 6, 'K', '', 'k', null));
        }
        if (c.Q && board[3] === '' && board[2] === '' && board[1] === '' && board[0] === 'R' &&
            !isInCheck(state, WHITE) && !isSquareAttacked(board, 3, BLACK) && !isSquareAttacked(board, 2, BLACK)) {
          moves.push(makeMove(4, 2, 'K', '', 'q', null));
        }
      } else if (color === BLACK && s === 60) {
        if (c.k && board[61] === '' && board[62] === '' && board[63] === 'r' &&
            !isInCheck(state, BLACK) && !isSquareAttacked(board, 61, WHITE) && !isSquareAttacked(board, 62, WHITE)) {
          moves.push(makeMove(60, 62, 'k', '', 'k', null));
        }
        if (c.q && board[59] === '' && board[58] === '' && board[57] === '' && board[56] === 'r' &&
            !isInCheck(state, BLACK) && !isSquareAttacked(board, 59, WHITE) && !isSquareAttacked(board, 58, WHITE)) {
          moves.push(makeMove(60, 58, 'k', '', 'q', null));
        }
      }
    }
  }
  return moves;
}

function applyMove(state, move) {
  const board = state.board.slice();
  const color = state.turn;
  const moving = board[move.from];
  board[move.from] = '';

  // tangkapan en passant
  if (move.flag === 'e') {
    const capSq = color === WHITE ? move.to - 8 : move.to + 8;
    board[capSq] = '';
  }

  // tempatkan buah (promosi?)
  let placed = moving;
  if (move.promotion) placed = color === WHITE ? move.promotion.toUpperCase() : move.promotion.toLowerCase();
  board[move.to] = placed;

  // rokade: pindahkan benteng
  if (move.flag === 'k') {
    if (color === WHITE) { board[5] = 'R'; board[7] = ''; }
    else { board[61] = 'r'; board[63] = ''; }
  } else if (move.flag === 'q') {
    if (color === WHITE) { board[3] = 'R'; board[0] = ''; }
    else { board[59] = 'r'; board[56] = ''; }
  }

  // hak rokade
  const castling = { ...state.castling };
  if (moving === 'K') { castling.K = false; castling.Q = false; }
  if (moving === 'k') { castling.k = false; castling.q = false; }
  if (move.from === 0 || move.to === 0) castling.Q = false;
  if (move.from === 7 || move.to === 7) castling.K = false;
  if (move.from === 56 || move.to === 56) castling.q = false;
  if (move.from === 63 || move.to === 63) castling.k = false;

  // en passant target
  let ep = -1;
  if (moving.toUpperCase() === 'P' && Math.abs(move.to - move.from) === 16) {
    ep = (move.to + move.from) / 2;
  }

  const halfmove = (moving.toUpperCase() === 'P' || move.captured !== '' || move.flag === 'e') ? 0 : state.halfmove + 1;
  const fullmove = state.fullmove + (color === BLACK ? 1 : 0);

  return { board, turn: color === WHITE ? BLACK : WHITE, castling, ep, halfmove, fullmove };
}

function legalMoves(state) {
  const pseudo = genPseudo(state);
  const out = [];
  for (const m of pseudo) {
    const ns = applyMove(state, m);
    if (!isInCheck(ns, state.turn)) out.push(m);
  }
  return out;
}

function isCheckmate(state) { return isInCheck(state, state.turn) && legalMoves(state).length === 0; }
function isStalemate(state) { return !isInCheck(state, state.turn) && legalMoves(state).length === 0; }

function isInsufficientMaterial(state) {
  const pieces = state.board.filter(p => p !== '' && p.toUpperCase() !== 'K');
  if (pieces.length === 0) return true; // K vs K
  if (pieces.length === 1) { const P = pieces[0].toUpperCase(); return P === 'N' || P === 'B'; } // K+minor vs K
  // K+B vs K+B dengan bishop sewarna?
  if (pieces.length === 2 && pieces.every(p => p.toUpperCase() === 'B')) {
    // cari warna kotak bishop
    const sqs = [];
    for (let i = 0; i < 64; i++) if (state.board[i].toUpperCase() === 'B') sqs.push(i);
    if (sqs.length === 2) {
      const color1 = (fileOf(sqs[0]) + rankOf(sqs[0])) % 2;
      const color2 = (fileOf(sqs[1]) + rankOf(sqs[1])) % 2;
      if (color1 === color2 && isWhite(state.board[sqs[0]]) !== isWhite(state.board[sqs[1]])) return true;
    }
  }
  return false;
}

function isFiftyMoveRule(state) { return state.halfmove >= 100; }

function isThreefoldRepetition(keys) {
  const counts = {};
  for (const k of keys) { counts[k] = (counts[k] || 0) + 1; if (counts[k] >= 3) return true; }
  return false;
}

// ---------- notasi ----------
function moveToUCI(move) {
  const promo = move.promotion ? move.promotion.toLowerCase() : '';
  return indexToSquare(move.from) + indexToSquare(move.to) + promo;
}

function moveFromUCI(state, uci) {
  const from = squareToIndex(uci.slice(0, 2));
  const to = squareToIndex(uci.slice(2, 4));
  const promo = uci.length > 4 ? uci[4].toLowerCase() : null;
  const moves = legalMoves(state);
  return moves.find(m => m.from === from && m.to === to &&
    (!promo || (m.promotion || '').toLowerCase() === promo)) || null;
}

function checkSuffix(san, state, move) {
  const ns = applyMove(state, move);
  const opp = state.turn === WHITE ? BLACK : WHITE;
  if (isInCheck(ns, opp)) return san + (legalMoves(ns).length === 0 ? '#' : '+');
  return san;
}

function moveToSAN(state, move) {
  const piece = move.piece.toUpperCase();
  const target = indexToSquare(move.to);
  if (move.flag === 'k') return checkSuffix('O-O', state, move);
  if (move.flag === 'q') return checkSuffix('O-O-O', state, move);
  const isPawn = piece === 'P';
  let s = '';
  if (isPawn) {
    if (move.captured || move.flag === 'e') s += FILES[fileOf(move.from)] + 'x';
    s += target;
    if (move.promotion) s += '=' + move.promotion.toUpperCase();
  } else {
    s += piece;
    const legal = legalMoves(state);
    const others = legal.filter(m => m.piece === move.piece && m.to === move.to && m.from !== move.from);
    if (others.length) {
      const sameFile = others.some(m => fileOf(m.from) === fileOf(move.from));
      const sameRank = others.some(m => rankOf(m.from) === rankOf(move.from));
      if (!sameFile) s += FILES[fileOf(move.from)];
      else if (!sameRank) s += String(1 + rankOf(move.from));
      else s += indexToSquare(move.from);
    }
    if (move.captured) s += 'x';
    s += target;
  }
  return checkSuffix(s, state, move);
}

// ---------- evaluasi & engine fallback ----------
function evaluate(state) {
  let score = 0;
  for (let i = 0; i < 64; i++) {
    const pc = state.board[i]; if (pc === '') continue;
    const v = PIECE_VALUE[pc.toUpperCase()] || 0;
    // sedikit bonus pusat untuk non-pion
    let bonus = 0;
    if (pc.toUpperCase() !== 'P' && pc.toUpperCase() !== 'K') {
      const f = fileOf(i), r = rankOf(i);
      const centrality = 3.5 - (Math.abs(f - 3.5) + Math.abs(r - 3.5)) / 2;
      bonus = centrality * 4;
    }
    if (isWhite(pc)) score += v + bonus; else score -= v + bonus;
  }
  return state.turn === WHITE ? score : -score; // dari sudut pandang side-to-move
}

function orderMoves(moves) {
  return moves.slice().sort((a, b) => {
    const av = (a.captured ? (PIECE_VALUE[a.captured.toUpperCase()] || 0) : 0) - (PIECE_VALUE[a.piece.toUpperCase()] || 0);
    const bv = (b.captured ? (PIECE_VALUE[b.captured.toUpperCase()] || 0) : 0) - (PIECE_VALUE[b.piece.toUpperCase()] || 0);
    return bv - av;
  });
}

function minimax(state, depth, alpha, beta) {
  const moves = legalMoves(state);
  if (moves.length === 0) {
    if (isInCheck(state, state.turn)) return -100000 - depth; // checkmate
    return 0; // stalemate
  }
  if (depth === 0) return evaluate(state);
  let best = -Infinity;
  for (const m of orderMoves(moves)) {
    const ns = applyMove(state, m);
    const score = -minimax(ns, depth - 1, -beta, -alpha);
    if (score > best) best = score;
    if (score > alpha) alpha = score;
    if (alpha >= beta) break;
  }
  return best;
}

function engineMove(state, depth) {
  depth = depth || 4;
  const moves = orderMoves(legalMoves(state));
  if (moves.length === 0) return null;
  let bestScore = -Infinity; let bestMoves = [];
  let alpha = -Infinity; const beta = Infinity;
  for (const m of moves) {
    const ns = applyMove(state, m);
    const score = -minimax(ns, depth - 1, -beta, -alpha);
    if (score > bestScore + 1e-9) { bestScore = score; bestMoves = [m]; }
    else if (Math.abs(score - bestScore) < 1e-9) bestMoves.push(m);
    if (score > alpha) alpha = score;
  }
  return bestMoves[Math.floor(Math.random() * bestMoves.length)];
}

// ---------- engine kuat ----------
const MATE = 100000;
const INF = 1e9;
const STOP = { stop: true };
const TT_EXACT = 0, TT_LOWER = 1, TT_UPPER = 2;

function sameMove(a, b) {
  return a && b && a.from === b.from && a.to === b.to && (a.promotion || '') === (b.promotion || '') && a.flag === b.flag;
}
function isCaptureMove(m) { return m.captured !== '' || m.flag === 'e'; }
function hasNonPawnMaterial(state, color) {
  for (let i = 0; i < 64; i++) {
    const pc = state.board[i]; if (pc === '') continue;
    if (colorOf(pc) !== color) continue;
    const P = pc.toUpperCase(); if (P !== 'P' && P !== 'K') return true;
  }
  return false;
}
function makeNullMove(state) {
  return { board: state.board.slice(), turn: state.turn === WHITE ? BLACK : WHITE, castling: { ...state.castling }, ep: -1, halfmove: state.halfmove + 1, fullmove: state.fullmove };
}

// Evaluasi lebih kuat dari sudut pandang side-to-move.
function evaluateStrong(state) {
  const board = state.board; let score = 0;
  const pawnFilesW = [0, 0, 0, 0, 0, 0, 0, 0]; const pawnFilesB = [0, 0, 0, 0, 0, 0, 0, 0];
  // material + center + bishop pair + rook open-ish + pawn structure
  for (let i = 0; i < 64; i++) {
    const pc = board[i]; if (pc === '') continue;
    const P = pc.toUpperCase(); const white = isWhite(pc); const side = white ? 1 : -1;
    const v = PIECE_VALUE[P] || 0; score += side * v;
    const f = fileOf(i), r = rankOf(i);
    // pusat
    const center = 3.5 - (Math.abs(f - 3.5) + Math.abs(r - 3.5)) / 2;
    if (P !== 'P' && P !== 'K') score += side * center * 4;
    // pion: maju sedikit + struktur
    if (P === 'P') {
      if (white) pawnFilesW[f]++; else pawnFilesB[f]++;
      const advance = white ? r : (7 - r);
      score += side * advance * 3; // pion maju
      // hindari pion terisolasi di file tepi? skip
    }
    // kuda peluncur pusat
  }
  // doubled pawns (hukuman)
  for (let f = 0; f < 8; f++) {
    if (pawnFilesW[f] > 1) score -= (pawnFilesW[f] - 1) * 12;
    if (pawnFilesB[f] > 1) score += (pawnFilesB[f] - 1) * 12;
    // isolated pawns (hukuman ringan)
    const wIso = pawnFilesW[f] > 0 && (f === 0 ? pawnFilesW[1] === 0 : f === 7 ? pawnFilesW[6] === 0 : (pawnFilesW[f - 1] === 0 && pawnFilesW[f + 1] === 0));
    const bIso = pawnFilesB[f] > 0 && (f === 0 ? pawnFilesB[1] === 0 : f === 7 ? pawnFilesB[6] === 0 : (pawnFilesB[f - 1] === 0 && pawnFilesB[f + 1] === 0));
    if (wIso) score -= 8; if (bIso) score += 8;
  }
  // bishop pair
  let wb = 0, bb = 0; for (let i = 0; i < 64; i++) { if (board[i] === 'B') wb++; else if (board[i] === 'b') bb++; }
  if (wb >= 2) score += 25; if (bb >= 2) score -= 25;
  // king safety ringan: pion di sekitar raja
  const wk = board.indexOf('K'), bk = board.indexOf('k');
  if (wk >= 0) { const f = fileOf(wk), r = rankOf(wk); let shield = 0; for (const d of KING_DELTAS) { const t = wk + d; if (t >= 0 && t < 64 && Math.abs(fileOf(t) - f) <= 1 && Math.abs(rankOf(t) - r) <= 1 && board[t] === 'P') shield++; } score += shield * 4; }
  if (bk >= 0) { const f = fileOf(bk), r = rankOf(bk); let shield = 0; for (const d of KING_DELTAS) { const t = bk + d; if (t >= 0 && t < 64 && Math.abs(fileOf(t) - f) <= 1 && Math.abs(rankOf(t) - r) <= 1 && board[t] === 'p') shield++; } score -= shield * 4; }

  return state.turn === WHITE ? score : -score;
}

// move ordering
function moveOrderScore(m, state, ttMove, killersForPly, historyScore, ply) {
  if (sameMove(m, ttMove)) return 1000000;
  let s = 0;
  if (isCaptureMove(m)) s += 100000 + (PIECE_VALUE[(m.captured || '').toUpperCase()] || 0) * 10 - (PIECE_VALUE[m.piece.toUpperCase()] || 0);
  if (m.promotion) s += 90000 + (PIECE_VALUE[m.promotion.toUpperCase()] || 0);
  if (m.flag === 'k' || m.flag === 'q') s += 5000;
  if (killersForPly) { if (sameMove(m, killersForPly[0])) s += 8000; else if (sameMove(m, killersForPly[1])) s += 7000; }
  s += historyScore[m.piece + '->' + m.to] || 0;
  return s;
}

function strongEngineMove(state, options) {
  options = options || {};
  const maxDepth = options.maxDepth || 8;
  const timeMs = options.timeMs == null ? 900 : options.timeMs;
  const start = Date.now();
  const tt = new Map();
  const killers = [];
  const historyScore = Object.create(null);
  let nodes = 0;
  let ttMoveRoot = null;

  function timeUp() { return timeMs > 0 && (Date.now() - start) >= timeMs; }
  function checkStop() { if ((nodes & 1023) === 0 && timeUp()) throw STOP; }

  function qsearch(st, alpha, beta, ply) {
    nodes++; checkStop();
    // jangan melebihi
    const standPat = evaluateStrong(st);
    if (standPat >= beta) return beta;
    if (standPat > alpha) alpha = standPat;
    if (ply > 32) return alpha;
    const inCheck = isInCheck(st, st.turn);
    let moves;
    if (inCheck) moves = legalMoves(st); // saat skak, semua langkah
    else moves = legalMoves(st).filter(m => isCaptureMove(m) || m.promotion);
    moves = moves.sort((a, b) => moveOrderScore(b, st, null, null, historyScore, ply) - moveOrderScore(a, st, null, null, historyScore, ply));
    for (const m of moves) {
      const ns = applyMove(st, m);
      const score = -qsearch(ns, -beta, -alpha, ply + 1);
      if (score >= beta) return beta;
      if (score > alpha) alpha = score;
    }
    return alpha;
  }

  function search(st, depth, alpha, beta, ply, allowNull) {
    nodes++; checkStop();
    const key = canonicalKey(st);
    const alphaOrig = alpha;
    // transposition table
    const tte = tt.get(key);
    let ttMove = null;
    if (tte) {
      ttMove = tte.move || null;
      if (tte.depth >= depth) {
        if (tte.flag === TT_EXACT) return tte.score;
        if (tte.flag === TT_LOWER && tte.score > alpha) alpha = tte.score;
        else if (tte.flag === TT_UPPER && tte.score < beta) beta = tte.score;
        if (alpha >= beta) return tte.score;
      }
    }
    const moves = legalMoves(st);
    if (moves.length === 0) { return isInCheck(st, st.turn) ? (-MATE + ply) : 0; }
    if (depth <= 0) return qsearch(st, alpha, beta, ply);

    const inCheck = isInCheck(st, st.turn);
    // null move pruning
    if (allowNull && !inCheck && depth >= 3 && hasNonPawnMaterial(st, st.turn)) {
      const R = 2 + (depth > 5 ? 1 : 0);
      const ns = makeNullMove(st);
      const score = -search(ns, depth - 1 - R, -beta, -beta + 1, ply + 1, false);
      if (score >= beta) return beta;
    }

    // order moves
    const killersForPly = killers[ply] || null;
    moves.sort((a, b) => moveOrderScore(b, st, ttMove, killersForPly, historyScore, ply) - moveOrderScore(a, st, ttMove, killersForPly, historyScore, ply));

    let bestScore = -INF; let bestMove = null;
    for (const m of moves) {
      const ns = applyMove(st, m);
      // sederhana: full window (tanpa PVS agresif) + rekursi
      const score = -search(ns, depth - 1, -beta, -alpha, ply + 1, true);
      if (score > bestScore) { bestScore = score; bestMove = m; }
      if (score > alpha) alpha = score;
      if (alpha >= beta) {
        // killer + history
        if (!isCaptureMove(m)) {
          killers[ply] = killers[ply] || [null, null];
          killers[ply][1] = killers[ply][0]; killers[ply][0] = m;
          historyScore[m.piece + '->' + m.to] = (historyScore[m.piece + '->' + m.to] || 0) + depth * depth;
        }
        break;
      }
    }
    // simpan TT
    let flag = TT_EXACT;
    if (bestScore <= alphaOrig) flag = TT_UPPER; else if (bestScore >= beta) flag = TT_LOWER;
    tt.set(key, { depth, score: bestScore, flag, move: bestMove });
    return bestScore;
  }

  // iterative deepening
  const rootMoves = orderMoves(legalMoves(state));
  if (rootMoves.length === 0) return null;
  let best = rootMoves[0];
  for (let d = 1; d <= maxDepth; d++) {
    try {
      // root search manual agar bisa ambil bestMove
      const key = canonicalKey(state); const tte = tt.get(key); const ttMove = tte ? tte.move : null;
      rootMoves.sort((a, b) => moveOrderScore(b, state, ttMove || best, null, historyScore, 0) - moveOrderScore(a, state, ttMove || best, null, historyScore, 0));
      let alpha = -INF; let rootBest = null; let rootBestScore = -INF;
      for (const m of rootMoves) {
        const ns = applyMove(state, m);
        const score = -search(ns, d - 1, -INF, -alpha, 1, true);
        if (score > rootBestScore) { rootBestScore = score; rootBest = m; }
        if (score > alpha) alpha = score;
      }
      if (rootBest) best = rootBest;
      ttMoveRoot = best;
    } catch (e) {
      if (e === STOP) break;
      throw e;
    }
    if (timeUp()) break;
  }
  return best;
}

// ---------- ekspor ----------
const Chess = {
  WHITE, BLACK, START_FEN, FILES,
  squareToIndex, indexToSquare, isWhite, colorOf,
  newGame, parseFEN, toFEN, boardFEN, canonicalKey, cloneState,
  isSquareAttacked, isInCheck, legalMoves, genPseudo, applyMove,
  isCheckmate, isStalemate, isInsufficientMaterial, isFiftyMoveRule, isThreefoldRepetition,
  moveToUCI, moveFromUCI, moveToSAN,
  evaluate, evaluateStrong, engineMove, strongEngineMove
};

if (typeof module !== 'undefined' && module.exports) module.exports = Chess;
if (typeof window !== 'undefined') window.Chess = Chess;

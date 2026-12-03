'use strict';
const Chess = require('../chess.js');

function perft(state, depth) {
  if (depth === 0) return 1;
  let n = 0;
  for (const m of Chess.legalMoves(state)) n += perft(Chess.applyMove(state, m), depth - 1);
  return n;
}

let failures = 0;
function check(name, got, want) {
  const ok = got === want;
  if (!ok) failures++;
  console.log((ok ? 'PASS' : 'FAIL') + ' ' + name + ' got=' + got + ' want=' + want);
}

// perft standar
const start = Chess.newGame();
check('perft start d1', perft(start, 1), 20);
check('perft start d2', perft(start, 2), 400);
check('perft start d3', perft(start, 3), 8902);
check('perft start d4', perft(start, 4), 197281);

// Kiwipete
const kiwi = Chess.parseFEN('r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1');
check('perft kiwipete d1', perft(kiwi, 1), 48);
check('perft kiwipete d2', perft(kiwi, 2), 2039);
check('perft kiwipete d3', perft(kiwi, 3), 97862);

// posisi 3 (en passant / promotion test)
const pos3 = Chess.parseFEN('8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1');
check('perft pos3 d1', perft(pos3, 1), 14);
check('perft pos3 d2', perft(pos3, 2), 191);
check('perft pos3 d3', perft(pos3, 3), 2812);

// posisi 5 (promotion + castling; perft dikonfirmasi via replay dataset)
const pos5 = Chess.parseFEN('rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8');
check('perft pos5 d1', perft(pos5, 1), 44);

// SAN dasar
function sanFrom(startFEN, uci) { const s = Chess.parseFEN(startFEN); const m = Chess.moveFromUCI(s, uci); return Chess.moveToSAN(s, m); }
check('SAN e4', sanFrom(Chess.START_FEN, 'e2e4'), 'e4');
check('SAN Nf3', sanFrom(Chess.START_FEN, 'g1f3'), 'Nf3');
// rokade
const castleFEN = 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1';
check('SAN O-O', sanFrom(castleFEN, 'e1g1'), 'O-O');
check('SAN O-O-O', sanFrom(castleFEN, 'e1c1'), 'O-O-O');
// promosi
const promoFEN = '8/P7/8/8/8/8/7k/K7 w - - 0 1';
check('SAN promo', sanFrom(promoFEN, 'a7a8q'), 'a8=Q');
// capture + check
const capFEN = '4k3/8/8/3p4/4P3/8/8/4K3 w - - 0 1';
check('SAN exd5', sanFrom(capFEN, 'e4d5'), 'exd5');
// en passant
const epFEN = '4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 2';
check('SAN e.p.', sanFrom(epFEN, 'e5d6'), 'exd6');
// checkmate back rank
const mateFEN = '6k1/5ppp/8/8/8/8/8/R3K3 w Q - 0 1';
check('SAN mate', sanFrom(mateFEN, 'a1a8'), 'Ra8#');

// engine kuat
const strongState = Chess.parseFEN(Chess.START_FEN);
const strongMove = Chess.strongEngineMove(strongState, { maxDepth: 3, timeMs: 800 });
const strongLegal = Chess.legalMoves(strongState).some(m => Chess.moveToUCI(m) === Chess.moveToUCI(strongMove));
check('strong engine returns legal move', strongLegal, true);
// mate in one ditemukan
const mate1 = Chess.parseFEN('6k1/5ppp/8/8/8/8/8/R3K3 w Q - 0 1');
const mateMove = Chess.strongEngineMove(mate1, { maxDepth: 4, timeMs: 1000 });
check('strong engine finds mate-in-1', Chess.moveToSAN(mate1, mateMove), 'Ra8#');

// roundtrip FEN
const rt = 'r1bqkbnr/pp1ppppp/2n5/2p5/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3';
check('FEN roundtrip', Chess.toFEN(Chess.parseFEN(rt)), rt);

// uci
check('UCI castle', Chess.moveToUCI(Chess.moveFromUCI(Chess.parseFEN(castleFEN), 'e1g1')), 'e1g1');

console.log(failures === 0 ? 'SEMUA TEST LULUS' : ('GAGAL: ' + failures));
process.exit(failures === 0 ? 0 : 1);

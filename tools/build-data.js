/*
 * build-data.js — proses Carlsen_game_info.csv + Carlsen_moves.csv menjadi
 * data/magnus.json + data/magnus.js (position map Magnus-clone).
 *
 * Tanpa dependency. Jalankan:  node tools/build-data.js
 *
 * Carlsen_moves.csv punya ~177 MB; kita stream baris-per-baris.
 * Catatan data: FEN di CSV hanya papan; kita bangun FEN penuh sendiri dengan
 * replay + engine, lalu silang-cek papan hasil replay dengan kolom `fen`.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const readline = require('readline');
const Chess = require('../chess.js');

const ROOT = path.resolve(__dirname, '..');
const CSV_DIR = path.resolve(ROOT, '..', 'extracted', 'csv', 'csv');
const GAME_INFO = process.env.GAME_INFO_CSV || path.join(CSV_DIR, 'Carlsen_game_info.csv');
const MOVES = process.env.MOVES_CSV || path.join(CSV_DIR, 'Carlsen_moves.csv');
const OUT_DIR = path.join(ROOT, 'data');
const MIN_SUPPORT = 3; // Langkah 7: buang langkah dengan count < 3

// ---------- CSV ----------
function parseCSVLine(line) {
  const out = []; let cur = ''; let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQ) {
      if (ch === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else inQ = false; }
      else cur += ch;
    } else {
      if (ch === '"') inQ = true;
      else if (ch === ',') { out.push(cur); cur = ''; }
      else cur += ch;
    }
  }
  out.push(cur);
  return out;
}

function headerIndex(header, name) { return header.indexOf(name); }

// ---------- main ----------
async function main() {
  if (!fs.existsSync(GAME_INFO)) { console.error('Tidak ketemu game info CSV: ' + GAME_INFO); process.exit(1); }
  if (!fs.existsSync(MOVES)) { console.error('Tidak ketemu moves CSV: ' + MOVES); process.exit(1); }
  fs.mkdirSync(OUT_DIR, { recursive: true });

  // 1) game info
  const infoText = fs.readFileSync(GAME_INFO, 'utf8');
  const infoLines = infoText.split(/\r?\n/).filter(l => l.length > 0);
  const infoHeader = parseCSVLine(infoLines[0]);
  const I = {
    game_id: headerIndex(infoHeader, 'game_id'),
    event: headerIndex(infoHeader, 'event'),
    site: headerIndex(infoHeader, 'site'),
    date_played: headerIndex(infoHeader, 'date_played'),
    round: headerIndex(infoHeader, 'round'),
    white: headerIndex(infoHeader, 'white'),
    black: headerIndex(infoHeader, 'black'),
    result: headerIndex(infoHeader, 'result'),
    white_elo: headerIndex(infoHeader, 'white_elo'),
    black_elo: headerIndex(infoHeader, 'black_elo'),
    eco: headerIndex(infoHeader, 'eco')
  };
  const games = new Map();
  for (let i = 1; i < infoLines.length; i++) {
    const f = parseCSVLine(infoLines[i]);
    const white = (f[I.white] || '').replace(/"/g, '');
    const black = (f[I.black] || '').replace(/"/g, '');
    const magnusColor = white.startsWith('Carlsen') ? 'w' : (black.startsWith('Carlsen') ? 'b' : null);
    if (!magnusColor) continue; // pastikan game Magnus
    const result = f[I.result] || '';
    let score = 0.5;
    if (result === '1-0') score = magnusColor === 'w' ? 1 : 0;
    else if (result === '0-1') score = magnusColor === 'b' ? 1 : 0;
    else if (result === '1/2-1/2') score = 0.5;
    games.set(f[I.game_id], {
      gameId: f[I.game_id],
      event: f[I.event] || '',
      site: f[I.site] || '',
      date: f[I.date_played] || '',
      round: f[I.round] || '',
      white, black, result,
      whiteElo: parseInt(f[I.white_elo] || '', 10) || null,
      blackElo: parseInt(f[I.black_elo] || '', 10) || null,
      eco: f[I.eco] || '',
      magnusColor, score
    });
  }
  console.error('Game Magnus terbaca: ' + games.size);

  // 2) moves streaming -> kelompokkan per game
  const moveStream = fs.createReadStream(MOVES, { encoding: 'utf8' });
  const rl = readline.createInterface({ input: moveStream, crlfDelay: Infinity });
  let mHeader = null; let M = null;
  const byGame = new Map();
  let moveRows = 0;
  for await (const line of rl) {
    if (line.length === 0) continue;
    if (!mHeader) {
      mHeader = parseCSVLine(line);
      M = {
        game_id: headerIndex(mHeader, 'game_id'),
        move_no: headerIndex(mHeader, 'move_no'),
        notation: headerIndex(mHeader, 'notation'),
        move: headerIndex(mHeader, 'move'),
        color: headerIndex(mHeader, 'color'),
        fen: headerIndex(mHeader, 'fen')
      };
      continue;
    }
    const f = parseCSVLine(line);
    const gid = f[M.game_id];
    if (!games.has(gid)) continue;
    const rec = {
      n: parseInt(f[M.move_no] || '0', 10) || 0,
      notation: f[M.notation] || '',
      uci: (f[M.move] || '').toLowerCase(),
      color: (f[M.color] || '').toLowerCase().startsWith('w') ? 'w' : 'b',
      fen: f[M.fen] || ''
    };
    if (!byGame.has(gid)) byGame.set(gid, []);
    byGame.get(gid).push(rec);
    moveRows++;
  }
  console.error('Baris langkah (game Magnus): ' + moveRows + ', game dengan langkah: ' + byGame.size);

  // 3) replay + bangun position map
  const positions = Object.create(null);
  let magnusMoves = 0;
  let mismatchBoard = 0;
  let mismatchUci = 0;
  let mismatchSan = 0;
  let mismatchTurn = 0;

  for (const [gid, info] of games) {
    const moves = (byGame.get(gid) || []).slice().sort((a, b) => a.n - b.n);
    let state = Chess.newGame();
    const plyPrefix = info.magnusColor === 'w' ? 'w' : 'b';
    for (let i = 0; i < moves.length; i++) {
      const rec = moves[i];
      const uci = rec.uci;
      if (!uci) { mismatchUci++; continue; }
      const legal = Chess.moveFromUCI(state, uci);
      if (!legal) { mismatchUci++; /* tetap lanjut, tidak bisa replay akurat */ continue; }

      const magnusToMove = state.turn === info.magnusColor;
      const key = Chess.canonicalKey(state);

      const ourSan = Chess.moveToSAN(state, legal);
      if (rec.notation && ourSan !== rec.notation) mismatchSan++;

      if (magnusToMove) {
        const uciNorm = Chess.moveToUCI(legal);
        if (!positions[key]) positions[key] = [];
        positions[key].push({
          uci: uciNorm,
          score: info.score,                 // skor Magnus di game ini (1/0.5/0)
          won: info.score === 1             // Magnus menang di game ini
        });
        magnusMoves++;
      }

      // apply
      state = Chess.applyMove(state, legal);

      // silang-cek papan vs kolom fen dataset (papan saja)
      if (rec.fen && Chess.boardFEN(state.board) !== rec.fen) mismatchBoard++;
      // silang-cek giliran
      const expectTurn = rec.color === 'w' ? 'b' : 'w';
      if (state.turn !== expectTurn) mismatchTurn++;
    }
  }

  // 4) agregasi per (key, uci) -> FORMAT PADAT [uci,count,scoreSum,wins]; buang count < MIN_SUPPORT; buang posisi kosong
  const compact = Object.create(null);
  let totalEntries = 0;
  for (const key of Object.keys(positions)) {
    const agg = {};
    for (const e of positions[key]) {
      if (!agg[e.uci]) agg[e.uci] = { uci: e.uci, count: 0, scoreSum: 0, wins: 0 };
      agg[e.uci].count++; agg[e.uci].scoreSum += e.score; if (e.won) agg[e.uci].wins++;
    }
    const arr = Object.values(agg)
      .filter(x => x.count >= MIN_SUPPORT)
      .map(x => [x.uci, x.count, Math.round(x.scoreSum * 100) / 100, x.wins])
      .sort((a, b) => b[1] - a[1]);
    if (arr.length) { compact[key] = arr; totalEntries += arr.length; }
  }

  const out = {
    meta: {
      source: 'Magnus Carlsen games (Carlsen_moves.csv + Carlsen_game_info.csv)',
      generatedAt: new Date().toISOString(),
      totalGames: games.size,
      totalMagnusMoves: magnusMoves,
      uniquePositions: Object.keys(compact).length,
      totalEntries,
      minSupport: MIN_SUPPORT,
      format: 'positions[key] = array of [uci, count, scoreSum, wins]',
      magnusScorePct: null,
      mismatchBoard, mismatchUci, mismatchSan, mismatchTurn,
      note: 'Hanya langkah MAGNUS. Kunci posisi = FEN papan + giliran + rokade + en-passant (tanpa counter). count>=MIN_SUPPORT. pemilihan = count + 3*scoreSum + 2*wins. Fallback = Stockfish.'
    },
    positions: compact
  };

  // skor rata-rata Magnus (statistik historis, BUKAN kekuatan AI)
  let scoreSum = 0; let scoreN = 0;
  for (const g of games.values()) { scoreSum += g.score; scoreN++; }
  out.meta.magnusScorePct = scoreN ? Math.round(1000 * scoreSum / scoreN) / 10 : null;

  const jsonPath = path.join(OUT_DIR, 'magnus.json');
  fs.writeFileSync(jsonPath, JSON.stringify(out));

  console.error('---');
  console.error('totalGames=' + out.meta.totalGames);
  console.error('totalMagnusMoves=' + magnusMoves);
  console.error('uniquePositions=' + out.meta.uniquePositions);
  console.error('totalEntries=' + totalEntries);
  console.error('minSupport=' + MIN_SUPPORT);
  console.error('magnusScorePct=' + out.meta.magnusScorePct);
  console.error('mismatchBoard=' + mismatchBoard + ' mismatchUci=' + mismatchUci + ' mismatchSan=' + mismatchSan + ' mismatchTurn=' + mismatchTurn);
  console.error('wrote ' + jsonPath);
}

main().catch(e => { console.error(e); process.exit(1); });

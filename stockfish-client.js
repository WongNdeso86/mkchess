/*
 * stockfish-client.js — bungkus Web Worker Stockfish WASM (single-thread) jadi API promise.
 * Offline, tanpa dependency runtime. Butuh server http (BUKAN file://).
 *
 *   await SF.init()  -> true/false
 *   await SF.analyze({movesUci, searchmoves, multipv, movetime}) -> {bestmove, lines:[{uci, cp, multipv}]}
 *   SF.stop()
 *
 * Catatan:
 * - Posisi SELALU dikirim dari startpos + daftar langkah UCI (riwayat game), supaya Stockfish tahu repetisi.
 * - Skor UCI dari sudut pandang pihak yang jalan. `score mate Y` -> sign(Y)*(100000 - abs(Y)).
 * - Stockfish (GPLv3). Lihat engine/LICENSE.
 */
'use strict';
(function () {
  const DEFAULT_WORKER = 'engine/stockfish-19-lite-single.js';
  const INIT_TIMEOUT_MS = 10000;

  let worker = null;
  let ready = false;
  let workerUrl = DEFAULT_WORKER;
  const listeners = new Set();
  let analyzeChain = Promise.resolve();

  function urlFor(path) {
    try { return new URL(path, location.href).href; } catch (_) { return path; }
  }

  function onMessage(ev) {
    const data = typeof ev.data === 'string' ? ev.data : (ev.data && ev.data.toString ? ev.data.toString() : '');
    for (const fn of [...listeners]) { try { fn(data); } catch (_) {} }
  }

  function waitFor(token, timeoutMs, onLine) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { listeners.delete(handler); reject(new Error('timeout menunggu ' + token)); }, timeoutMs);
      function handler(line) {
        if (onLine) onLine(line);
        if (line.indexOf(token) !== -1) { clearTimeout(timer); listeners.delete(handler); resolve(); }
      }
      listeners.add(handler);
    });
  }

  async function init(opts) {
    opts = opts || {};
    workerUrl = opts.workerUrl || DEFAULT_WORKER;
    // rapikan kalau sudah init
    if (worker && ready) return true;
    if (worker) { try { worker.terminate(); } catch (_) {} worker = null; ready = false; }
    try {
      if (typeof Worker === 'undefined') return false;
      if (typeof WebAssembly === 'undefined') return false;
      worker = new Worker(urlFor(workerUrl));
      worker.onmessage = onMessage;
      worker.onerror = () => { ready = false; };
      // UCI handshake
      await Promise.all([
        waitFor('uciok', INIT_TIMEOUT_MS).catch(() => { throw new Error('uciok timeout'); }),
        (function () { worker.postMessage('uci'); return Promise.resolve(); })()
      ]);
      await Promise.all([
        waitFor('readyok', INIT_TIMEOUT_MS).catch(() => { throw new Error('readyok timeout'); }),
        (function () { worker.postMessage('isready'); return Promise.resolve(); })()
      ]);
      // MultiPV default 1
      worker.postMessage('setoption name MultiPV value 1');
      ready = true;
      return true;
    } catch (e) {
      ready = false;
      if (worker) { try { worker.terminate(); } catch (_) {} worker = null; }
      // kegagalan dilaporkan sebagai false, aplikasi pakai engine cadangan
      try { console.warn('SF.init gagal:', e && e.message ? e.message : e); } catch (_) {}
      return false;
    }
  }

  function parseScore(line) {
    // score cp X | score mate Y  (dari sudut pandang pihak yang jalan)
    let m = /score cp (-?\d+)/.exec(line);
    if (m) return parseInt(m[1], 10);
    m = /score mate (-?\d+)/.exec(line);
    if (m) {
      const y = parseInt(m[1], 10);
      const sign = y > 0 ? 1 : (y < 0 ? -1 : 0);
      return sign * (100000 - Math.abs(y));
    }
    return null;
  }

  function parseInfo(line, into) {
    if (line.indexOf('info ') !== 0) return;
    if (line.indexOf(' pv ') === -1) return;
    const cp = parseScore(line);
    if (cp === null) return;
    let multipv = 1;
    const mp = /multipv (\d+)/.exec(line);
    if (mp) multipv = parseInt(mp[1], 10);
    const pvPart = line.slice(line.indexOf(' pv ') + 4).trim();
    const uci = pvPart.split(/\s+/)[0] || null;
    into.set(multipv, { uci, cp, multipv });
  }

  function _analyze(opts) {
    opts = opts || {};
    if (!worker || !ready) return Promise.resolve({ bestmove: null, lines: [] });
    const movesUci = (opts.movesUci || []).filter(Boolean);
    const searchmoves = (opts.searchmoves || []).filter(Boolean);
    const multipv = Math.max(1, parseInt(opts.multipv || 1, 10) || 1);
    const movetime = Math.max(1, parseInt(opts.movetime || 500, 10) || 500);

    return new Promise((resolve) => {
      const lines = new Map();
      let bestmove = null;
      let settled = false;
      const timer = setTimeout(() => { worker.postMessage('stop'); finish(); }, movetime + 4000);

      function handler(line) {
        parseInfo(line, lines);
        if (line.indexOf('bestmove ') === 0) {
          const m = /bestmove (\S+)/.exec(line);
          bestmove = m ? m[1] : null;
          finish();
        }
      }
      function finish() {
        if (settled) return; settled = true;
        clearTimeout(timer); listeners.delete(handler);
        resolve({ bestmove, lines: [...lines.values()].sort((a, b) => a.multipv - b.multipv) });
      }

      listeners.add(handler);
      // bersihkan search sebelumnya
      worker.postMessage('stop');
      worker.postMessage('position startpos' + (movesUci.length ? ' moves ' + movesUci.join(' ') : ''));
      worker.postMessage('setoption name MultiPV value ' + multipv);
      let go = 'go movetime ' + movetime;
      if (searchmoves.length) go += ' searchmoves ' + searchmoves.join(' ');
      worker.postMessage(go);
    });
  }

  function analyze(opts) {
    // serialisasi: tidak ada dua pencarian bersamaan
    const run = () => _analyze(opts);
    const p = analyzeChain.then(run, run);
    analyzeChain = p.catch(() => {});
    return p;
  }

  function stop() { if (worker) { try { worker.postMessage('stop'); } catch (_) {} } }

  const SF = { init, analyze, stop, isReady() { return ready; } };
  if (typeof window !== 'undefined') window.SF = SF;
  if (typeof module !== 'undefined' && module.exports) module.exports = SF;
})();

# Magnus Kuat ♟️

Chess board game **offline**, tanpa dependency, main lawan **Magnus Kuat** yang memakai data partai asli **Magnus Carlsen** (4.314 game, 2001–2022).

## Dibuat dari pilihan kamu

- **Mode lawan:** Magnus Kuat (retrieval persis langkah Magnus + engine kuat)
- **Warna:** pilih Putih / Hitam / Acak tiap game
- **Sumber langkah:** **hanya langkah Magnus** (bukan langkah lawan-lawannya)
- **Subset data:** semua 4.314 game (2001–2022)
- **Pemilihan langkah:** pilih langkah Magnus **tertinggi** (insting menang), dengan **bobot hasil naik + bonus menang**; `weight = count + 3·scoreSum + 2·wins`
- **Fallback:** engine kuat buatan sendiri (**alpha-beta + iterative deepening + quiescence + transposition table + move ordering/killer/history + eval lebih baik**, depth 8 / time-capped 900ms)
- **Pembukaan:** repertoar pembukaan Magnus dari data (retrieval dari posisi awal)
- **Kesulitan:** Magnus Kuat (retrieval + bias menang + engine kuat) — **catatan kejujuran di bawah**
- **Output:** **web app lokal satu folder, HTML+JS + data JSON terproses, offline**
- **Fitur papan:** langkah legal + hint, drag&drop + klik-klik, undo, reset, menyerah, daftar langkah PGN + ekspor, flip board, FEN
- **Buah:** **solid penuh full black / full white, tidak transparan** (opacity 1, tanpa shadow transparan)
- **Waktu:** tanpa jam
- **Bahasa UI:** Indonesia
- **Batasan:** tidak ada (tetap offline, tanpa dependency eksternal)

## Catatan kejujuran

Ini **"Magnus Kuat"**, **bukan Magnus Carlsen sungguhan**. Lawan memilih langkah dari **database partai historis Magnus**; kalau posisi tidak pernah dia hadapi, fallback ke **engine kuat**. **Tidak menjamin tak terkalahkan**, **tidak menjamin kekuatan penuh Magnus**, dan **tidak menjamin "persis Magnus" sungguhan** (retrieval-only + engine sederhana ≠ engine superkuat seperti Stockfish).

**Skor historis 64,8%** = rata-rata skor Magnus di **4.314 game** dataset ini; **bukan** kekuatan AI, **bukan** peluangmu kalah, dan **tidak bisa dinaikkan** untuk membuat lawan lebih kuat. Kekuatan AI berasal dari retrieval + engine kuat + bias menang + filter data.

## Struktur

```
magnus-clone/
  index.html
  app.js                # logika game + UI + AI Magnus Kuat
  chess.js              # engine catur standar + engine kuat (tanpa dependency)
  data/magnus.json
  data/magnus.js
  tools/build-data.js
  tools/test-chess.js
  tools/serve.js
  README.md
```

## Menjalankan

Data sudah diproses. Bangun ulang dari CSV sumber (`../extracted/csv/csv/`):

```sh
node tools/build-data.js
```

### Opsi A: buka file langsung
Klik dua kali `index.html` (data dimuat via `<script src="data/magnus.js">`).

### Opsi B: server lokal offline
```sh
node tools/serve.js 8000
# buka http://localhost:8000/
```

## Verifikasi

```sh
node tools/test-chess.js
node tools/build-data.js
```

`test-chess.js` mencakup perft, SAN, rokade, en-passant, promosi, FEN roundtrip, UCI, **engine kuat returns legal move**, **mate-in-1**. `build-data.js` mencetak total + mismatch replay (`mismatchBoard/Uci/San/Turn`). Browser lokal dicek: no console error, `.piece.white`/`.piece.black` 16+16, `opacity=1`.

## Kredit & Lisensi

- **Engine kuat cadangan / fallback:** **Stockfish** (WASM single-thread, `stockfish-19-lite-single`) dari paket `stockfish`, **GPLv3**. Salinan lisensi: `engine/LICENSE`. Lisensi proyek ini mengikuti **GNU GPLv3**; lihat `LICENSE`. 
- Stockfish dipakai **lokal/offline** (file `.js` + `.wasm` di `engine/`, Web Worker, tanpa CDN). Tidak butuh header COOP/COEP karena **single-thread**.
- **Buah catur:** set **cburnett** (Colin M.L. Burnett) dari `lichess-org/lila`, di-inline SVG di `pieces.js`, **GPLv2+** (kompatibel GPLv3). Lihat `PIECES-CREDIT.md`. Buah putih vs hitam SVG solid, tidak transparan.

## Sumber data
`archive.zip` diekstrak ke `../extracted/`:
- `extracted/csv/csv/Carlsen_game_info.csv`
- `extracted/csv/csv/Carlsen_moves.csv`
- `extracted/csv/csv/eco_codes.csv`
- `extracted/pgn/pgn/Carlsen.pgn`

Catatan data: kolom `time_control`, `ply_count`, `variant` kosong; sebagian tanggal `??`; FEN di CSV hanya papan → FEN penuh dibangun ulang dengan replay + engine lalu disilang-cek dengan kolom `fen`.

## Cara main

1. Pilih **Putih** atau **Hitam**.
2. Gerakkan buah: **klik-klik** atau **drag & drop**. Kotak legal disorot. Promosi → pilih buah.
3. Magnus Kuat merespons dari **data partai aslinya** kalau posisi cocok; kalau tidak, **engine kuat**. Sumber langkah ditampilkan.
4. **Undo**, **Reset**, **Menyerah**, **Balik papan**, **Ekspor PGN**. FEN + daftar langkah tersedia.

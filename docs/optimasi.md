# Optimasi (revisi 80)

Status: **Gelombang 1 dirilis (8392722). Gelombang 2 (O4 sampai O6) selesai di worktree, belum di-commit. Menunggu keputusan Rifky untuk usulan di bagian 8 dan 10.**

Revisi 80 dikerjakan dalam dua gelombang. Gelombang 1 (O1 backend, O2 frontend, O3 Whiteboard) hanya soal performa, dan tampilannya tidak berubah. Gelombang 2 (O4 fitur Whiteboard, O5 poles UI, O6 gerbang akhir) baru dimulai setelah gelombang 1 dirilis dan Rifky bilang lanjut. Produksi berada di migrasi 45. Kalau ada migrasi baru, nomornya mulai 000046.

## 1. Data uji (seed O0)

Pengukuran memakai data sintetis yang dibesarkan, hanya di DB dev. Semua datanya diberi tanda jelas:

| Data | Jumlah | Tanda |
|---|---|---|
| Divisi | 4 ("Seed O0 Utama", "Dua", "Tiga", "Empat"). Bersama Marketing dan Creative jadi 6. | nama diawali `Seed O0 ` |
| Akun | 50 (Utama 26, divisi lain masing-masing 8). Tiap divisi punya satu Manajer dan satu SPV. | username `seed.o0.uNN` |
| Task | 2.000 (Utama 1.400). Status: 514 Requested, 686 On Progress, 300 Ready, 500 Completed. PIC 1 sampai 2 orang, sub task 0 sampai 4. | judul diawali `[Seed O0]` |
| Aktivitas | Hari kerja 30 hari terakhir, 70 persen jam terisi, hanya untuk Staf dan SPV. | isi diawali `Seed O0` |
| Timeline | 150 jadwal di Utama (launching dan produksi). | judul diawali `[Seed O0]` |
| Whiteboard | Papan `[Seed O0] Papan 500` di papan divisi Utama: 500 kartu (60 persen catatan, sisanya bentuk) dan 300 garis (lurus, lengkung, siku). | judul papan |

Semua data dibuat lewat API Admin dan API Manajer Utama, jadi aturan server tetap berlaku. Sesi Manajer Utama tersimpan di `scripts/e2e/.auth/seed-o0-manajer.json` (gitignore). Yang disimpan hanya cookie, bukan password, dan password sementaranya sudah diganti saat seed.

### Mengisi

Dari `scripts/e2e`, dengan backend dev di 8080 dan sesi `.auth` admin yang sah:

```bash
E2E_BASE=http://localhost:8080 node seed-o0.mjs isi
```

Skrip menolak berjalan kalau akun `seed.o0.*` sudah ada. Seed dua kali menghasilkan bentuk data yang sama karena pengacaknya memakai benih tetap.

### Menghapus

Hapus lewat API sengaja tidak disediakan. Alasannya tiga: hapus akun, divisi, dan task di aplikasi hanya soft delete (barisnya tetap ada dengan tanda "(dihapus)"), Admin tidak boleh menghapus task, dan task Completed tidak bisa dihapus siapa pun. Hapus permanen memakai satu berkas SQL dalam satu transaksi. Ini hapus massal, jadi Rifky yang menjalankannya:

```bash
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f scripts/seed-o0-hapus.sql
rm -f scripts/e2e/.auth/seed-o0-manajer.json
```

Isi `scripts/seed-o0-hapus.sql`:
- Pagar di awal: transaksi berhenti kalau pola nama menangkap lebih dari 4 divisi atau 50 akun, atau kalau ada akun bukan seed di divisi seed.
- Yang dihapus: task di divisi seed beserta PIC, sub task, label, tautan, lampiran, permintaan, pinjaman PIC, dan notifikasinya; aktivitas, to-do, sesi, dan jadwal Timeline; papan divisi seed beserta papan anak, kartu, dan garisnya (lewat ON DELETE CASCADE); baris audit milik akun seed dan baris audit tentang task, akun, dan divisi seed; terakhir akun dan divisinya.
- Kalau ada rujukan yang terlewat, FK menggagalkan transaksi dan tidak ada yang terhapus.
- Nomor task `T-nnnn` yang sudah terpakai tidak dikembalikan. Task baru melanjutkan dari nomor terakhir.

Seed dihapus setelah O6 selesai. Angka O6 harus dibandingkan dengan O0 pada data yang sama.

## 2. Cara mengukur

`scripts/e2e/uji-perf-o0.mjs` menjalankan build produksi (`vite build`) di belakang server tiruan nginx. Server itu mengikuti `frontend/nginx.conf`: gzip level 5 untuk teks 1 KB ke atas, `/assets` immutable, HTML no-cache, dan /api serta WebSocket diteruskan ke backend 8080. Pengukuran memakai Edge headless lewat Chrome DevTools Protocol:

| Profil | Layar | CPU | Jaringan |
|---|---|---|---|
| desktop | 1280 x 800 | 2x lebih lambat | RTT 40 ms, 10 Mbps |
| ponsel | 360 x 740 | 4x lebih lambat | RTT 150 ms, 1,6 Mbps turun, 750 kbps naik |

Yang diukur per halaman dicatat sebagai median dari 3 putaran, tiap putaran dengan cache kosong:
- siap: dari navigasi sampai isi utama tampil (kartu task, kartu Whiteboard, judul detail);
- muat ulang: sama, dengan cache aset terisi;
- FCP, LCP, dan total blocking time (jumlah bagian long task di atas 50 ms);
- jumlah request, byte JS, CSS, dan API (terkirim dan asli);
- API p50 dan p95 dari 20 panggilan berurutan tanpa perlambatan;
- Whiteboard: p95 durasi frame saat menyeret satu kartu 3 detik dan menggeser kanvas 3 detik;
- memori: heap JS, jumlah node DOM, dan listener setelah 5 menit berpindah halaman lewat router dalam satu tab (setelah GC).

Gerbang notifikasi dimatikan dengan `/api/push/key` dijawab `enabled: false`, seperti di uji-r74. Browser otomasi tidak punya layanan push, sedangkan akun tim sudah mendaftarkan perangkatnya sehingga tidak melihat gerbang itu.

```bash
cd frontend && VITE_DASHBOARD_URL=https://dash.novoidminds.xyz \
  VITE_ALLOWED_RETURN_HOSTS=dash.novoidminds.xyz,studio.novoidminds.xyz \
  npx vite build --outDir <DIST> --emptyOutDir
cd ../scripts/e2e && E2E_DIST=<DIST> PERF_OUT=<hasil.json> node uji-perf-o0.mjs
```

Batasnya: semua berjalan di satu laptop (backend, Postgres, browser), jadi angkanya relatif terhadap O0 di mesin yang sama, bukan angka produksi. Waktu API tidak termasuk jaringan Cloudflare.

Hasil mentah tersimpan di `docs/perf/o0.json` (halaman dan API) dan `docs/perf/o0-memori.json` (sesi 5 menit). Pengukuran berikutnya disimpan di folder yang sama dengan nama tahapnya.

## 3. Garis dasar O0 (2026-12-22)

Manajer Utama melihat 1.338 kartu di papan (1.400 task divisi, Completed dipotong 10 kartu). Admin melihat semua divisi. Median 3 putaran; selisih antarputaran di bawah 5 persen kecuali disebut.

### Desktop 1280 (CPU 2x, 40 ms, 10 Mbps)

| Halaman | Siap (ms) | Muat ulang (ms) | LCP (ms) | TBT (ms) | Request | JS gzip (KB) | CSS gzip (KB) | API (jumlah, gzip KB, asli KB) |
|---|---|---|---|---|---|---|---|---|
| Task | 3.376 | 4.184 | 1.916 | 1.491 | 42 | 172,2 | 16 | 11, 40, 939 |
| Task (Admin) | 2.742 | 5.161 | 2.308 | 657 | 43 | 172,2 | 16 | 12, 52, 1.211 |
| Detail task | 690 | 528 | 784 | 20 | 38 | 174,3 | 16 | 7, 9, 73 |
| Aktivitas | 627 | 846 | 604 | 55 | 36 | 183,4 | 16 | 5, 9, 227 |
| Timeline | 576 | 445 | 548 | 10 | 35 | 172,2 | 16 | 6, 5, 40 |
| Arsip | 685 | 567 | 684 | 18 | 39 | 178,2 | 16 | 8, 11, 108 |
| Whiteboard (500 kartu) | 1.360 | 1.263 | 704 | 362 | 35 | 291,0 | 16 | 4, 40, 389 |
| Pengguna | 560 | 475 | 740 | 47 | 37 | 185,3 | 16 | 5, 7, 75 |
| Pengguna (Admin) | 553 | 458 | 732 | 49 | 37 | 185,3 | 16 | 5, 7, 75 |
| Profil | 569 | 411 | 556 | 0 | 37 | 178,7 | 16 | 6, 2, 1 |

### Ponsel 360 (CPU 4x, 150 ms, 1,6 Mbps)

| Halaman | Siap (ms) | Muat ulang (ms) | LCP (ms) | TBT (ms) | Request | JS gzip (KB) | API (jumlah, gzip KB, asli KB) |
|---|---|---|---|---|---|---|---|
| Task | 4.772 | 4.293 | 2.516 | 1.387 | 42 | 172,2 | 11, 40, 939 |
| Task (Admin) | 5.611 | 5.184 | 2.536 | 1.745 | 43 | 172,2 | 12, 52, 1.211 |
| Detail task | 2.547 | 2.184 | 2.540 | 166 | 38 | 174,3 | 7, 9, 73 |
| Aktivitas | 2.425 | 2.231 | 2.112 | 142 | 36 | 183,4 | 5, 9, 227 |
| Timeline | 1.944 | 1.609 | 1.920 | 125 | 35 | 172,2 | 6, 5, 40 |
| Arsip | 2.445 | 2.297 | 2.360 | 195 | 39 | 178,2 | 8, 11, 108 |
| Whiteboard (500 kartu) | 5.114 | 4.673 | 2.732 | 1.449 | 35 | 291,0 | 4, 40, 389 |
| Pengguna | 2.052 | 1.701 | 2.556 | 361 | 37 | 185,3 | 5, 7, 75 |
| Pengguna (Admin) | 2.061 | 1.778 | 2.544 | 351 | 37 | 185,3 | 5, 7, 75 |
| Profil | 2.023 | 1.637 | 1.996 | 136 | 37 | 178,7 | 6, 2, 1 |

### Whiteboard papan 500 kartu dan 300 garis

| Profil | Seret kartu, frame p95 (ms) | Geser kanvas, frame p95 (ms) | Kartu di DOM |
|---|---|---|---|
| desktop | 39,9 | 39,9 | 500 |
| ponsel | 119,4 | 106,2 (satu putaran 146,1) | 500 |

Batas lancar 60 fps adalah 16,7 ms per frame.

### API (tanpa perlambatan, 20 panggilan, ms)

| Endpoint | p50 | p95 | Asli (KB) |
|---|---|---|---|
| `GET /api/board` (Admin, semua divisi) | 72,0 | 96,9 | 1.095 |
| `GET /api/board?division=` (Manajer Utama) | 63,5 | 82,7 | 845 |
| `GET /api/me/task-counts` (Admin) | 48,8 | 65,1 | 0,1 |
| `GET /api/whiteboard/boards/:id` (500 kartu) | 27,2 | 35,9 | 388 |
| `GET /api/me/task-counts` (Manajer) | 9,8 | 15,0 | 0,1 |
| `GET /api/archive?division=` | 8,7 | 9,2 | 17 |
| `GET /api/activities?week=&division=` | 4,6 | 8,7 | 205 |
| `GET /api/tasks/:id` | 4,5 | 5,4 | 2,4 |
| 22 endpoint lain | di bawah 3 | di bawah 8 | di bawah 53 |

### Memori setelah 5 menit (195 pindah halaman lewat router, 8 halaman, satu tab, sesudah GC)

| Profil | Heap JS (MB) | Node DOM di papan Task | Listener |
|---|---|---|---|
| desktop | 42,6 ke 50,0 | 74.187 ke 74.200 | 9.226 ke 9.252 |
| ponsel | 42,6 ke 49,9 | 71.876 ke 71.889 | 9.226 ke 9.252 |

### Bundle (build produksi)

38 berkas JS dan CSS. Total JS 1.569 KB asli atau 487 KB gzip; CSS 75 KB asli atau 15 KB gzip. Chunk terbesar: WbNoteEditor 566 KB (164 gzip, hanya saat mengedit catatan Whiteboard), WhiteboardPage 379 KB (116 gzip), index 197 KB (61 gzip), runtime Vue 67 KB (26 gzip), TaskFormPanel 62 KB (18 gzip), BoardPage 47 KB (14 gzip).

### Rincian main thread (satu putaran tanpa perlambatan, trace DevTools)

| Halaman | Total task (ms) | Layout (ms) | PrePaint (ms) | Elemen DOM |
|---|---|---|---|---|
| Task 1280 | 741 | 310 | 80 | 37.115 |
| Task 360 | 449 | 94 | 19 | 37.115 |
| Whiteboard 1280 | 331 | 22 | 5 | 5.403 |

## 4. Temuan, berurut dampak

1. **Papan Task merender semua kartu sekaligus.** Manajer Utama mendapat 1.338 kartu, 37 ribu elemen, 74 ribu node. Akibatnya TBT 1,5 detik di desktop dan 1,4 detik di ponsel, siap 3,4 dan 4,8 detik, dan Admin 5,6 detik di ponsel. Di desktop, layout dan prepaint memakan 390 dari 741 ms main thread; sisanya render Vue. Di ponsel hanya satu kolom yang tampil, tetapi tiga kolom lain tetap dirender dan disembunyikan dengan `hidden`. Muat ulang di desktop malah lebih lambat daripada muat pertama (4,2 lawan 3,4 detik), penyebabnya belum diketahui. Ini halaman yang paling sering dibuka tim.
2. **Seret dan geser Whiteboard di atas 16,7 ms per frame.** Seret p95 40 ms di desktop dan 119 ms di ponsel; geser 40 dan 106 ms. Penyebab dari kode: template induk membaca `view.zoom` di setiap kartu dan `dragOffset` di binding setiap kartu, jadi tiap gerakan pointer merender ulang template berisi 500 kartu dan 300 garis. Semua 500 kartu ada di DOM walaupun hanya sebagian yang terlihat. Muat papan di ponsel 5,1 detik dengan TBT 1,4 detik.
3. **Waktu tunggu berantai di ponsel.** Halaman ringan (Timeline, Profil) siap sekitar 2 detik dengan TBT di bawah 150 ms, jadi waktunya habis di jaringan: HTML, lalu tiga chunk awal, lalu `/api/auth/me`, lalu chunk halaman, lalu API halaman. Dengan RTT 150 ms, setiap anak tangga menambah waktu. Perlu dilihat di O2 mana yang bisa dimulai bersamaan.
4. **Chunk papan Task ikut diunduh di setiap halaman.** Router sengaja mengunduh BoardPage saat browser diam (revisi 65), dan BoardPage menarik TaskFormPanel, TaskForm, dan ProfileForm: sekitar 45 KB gzip atau 150 KB asli. Karena dimulai saat diam, ini tidak memperlambat layar pertama, tetapi di ponsel bersaing dengan API halaman yang masih berjalan.
5. **Heap naik 7,4 MB (17 persen) dalam 5 menit.** Node DOM dan listener kembali ke angka awal di papan Task, jadi tidak ada komponen yang tertinggal. Kenaikan heap perlu dilihat lagi setelah O2. Bisa jadi itu cache data papan, bukan kebocoran.
6. **`/api/board` 845 KB sampai 1,1 MB asli.** Lewat gzip 40 sampai 52 KB, jadi transfernya kecil, tetapi parse JSON dan reaktivitas Vue memproses 1.338 objek. Bagian terbesar: `assignees` 206 KB (ada username, avatar_id, dan other_division per orang), `division` 57 KB (objek divisi berulang di setiap task). Waktu server p50 63 sampai 72 ms, kecil dibanding 3 sampai 5 detik di browser.
7. **`/api/me/task-counts` menghitung papan lengkap**, termasuk memuat PIC dan label, hanya untuk empat angka. Admin p50 49 ms karena seed membuat semua task atas nama Admin. Di data nyata dampaknya kecil, tetapi biayanya terbuang.
8. **Kompresi API di produksi belum terbukti.** nginx memakai gzip dengan `gzip_proxied` bawaan (off), sehingga respons API tidak dikompres kalau request membawa header `Via`. Cloudflare biasanya mengompres sendiri ke pengunjung. Ini tidak bisa dicek tanpa menyentuh produksi, jadi masuk daftar untuk Rifky.
9. Halaman lain (Detail task, Aktivitas, Timeline, Arsip, Pengguna, Profil) sudah di bawah 1 detik di desktop dengan TBT di bawah 60 ms. Di ponsel 2 sampai 2,5 detik, terutama karena jaringan (temuan 3).

## 5. Rencana

Urutannya mengikuti dampak di atas, bukan urutan nama tahap. Semuanya tanpa perubahan tampilan.

**O1 Backend (dampak kecil, sesuai temuan 6 sampai 8).**
- `/me/task-counts` menghitung tanpa memuat PIC dan label.
- EXPLAIN ANALYZE `ListBoardTasks` dan query whiteboard di data seed. Indeks hanya ditambah kalau rencana query membuktikan perlu. Butuh Rifky menjalankan `psql` (berkas query hanya baca).
- Respons board tidak dirampingkan dengan mengubah bentuk JSON. Frontend dan uji bergantung pada bentuknya, sedangkan gzip sudah membuatnya kecil. Yang dipertimbangkan hanya field yang terbukti tidak dipakai frontend.
- WS: periksa penggabungan event beruntun dan penerima siaran (akses per divisi revisi 68, 73, 78) dengan test.
- Tanpa ETag atau cache server: waktu API sudah kecil dibanding biaya di browser, jadi risikonya tidak sebanding.

**O2 Frontend (temuan 1, 3, 4).**
- Papan Task di layar sempit hanya merender kolom yang aktif (`v-if` mengikuti lebar kontainer). Tampilannya sama karena kolom lain memang tersembunyi.
- Kartu task memakai `content-visibility: auto` dengan ukuran perkiraan, supaya layout dan paint kartu di luar layar dilewati. DOM tetap utuh, jadi Ctrl+F, Tab, dan pembaca layar tidak berubah.
- Render kartu bertahap per kolom: kartu yang terlihat dulu, sisanya menyusul dalam potongan saat browser diam, sampai semua kartu ada di DOM. Hasil akhirnya sama dengan sekarang.
- Selidiki kenapa muat ulang papan Task lebih lambat daripada muat pertama.
- Prefetch BoardPage ditunda sampai API halaman selesai, dan dilewati bila halaman yang dibuka memang papan Task atau `navigator.connection.saveData` aktif.
- Tinjau anak tangga request di ponsel (temuan 3): mulai `/api/auth/me` dan chunk halaman bersamaan bila aman.
- Service worker tetap tidak menyimpan HTML dan API. Aset ber-hash sudah immutable di nginx, jadi SW tidak perlu ikut menyimpannya.

**O3 Whiteboard (temuan 2).**
- Transform dunia (geser dan zoom) ditulis langsung ke elemen lewat requestAnimationFrame, di luar render Vue. Kartu menerima zoom sebagai nilai terpisah yang hanya berubah saat zoom berubah.
- Offset seret hanya dibaca oleh kartu dan garis yang sedang diseret.
- Hanya kartu dan garis di dalam layar plus margin yang dirender. Kartu yang sedang dipilih, diedit, atau dikunci orang lain tetap dirender.
- Penyimpanan posisi beruntun digabung per frame.
- Target: seret dan geser p95 di bawah 16,7 ms di desktop dan di bawah 33 ms di ponsel (CPU 4x), muat papan 500 kartu di ponsel di bawah 3 detik.

**Gerbang gelombang 1.** Ukur ulang dengan skrip dan data yang sama, lalu bandingkan dengan tabel di bagian 3. Ditambah semua uji yang tersentuh, pra-deploy, check.sh, dan uji-lebar 4 lebar. Setelah itu berhenti untuk rilis.

**O4 sampai O6.** Ditulis rinci setelah gelombang 1 dirilis. Daftar fitur Whiteboard (O4) dibandingkan dengan Milanote dan Miro saat itu.

## 6. Gelombang 1: O0 lawan sekarang (2026-12-22, sesi yang sama)

Build O0 (commit 6dfa3dc) dan build akhir gelombang 1 diukur berurutan di sesi yang sama dengan skrip, data, dan perlambatan yang sama (bagian 2). Angka O0 di sini sedikit berbeda dari bagian 3 karena alat ukurnya diperbaiki (penghitung kartu, riwayat 2026-12-22). Median 3 putaran. "Semua kartu" adalah waktu sampai jumlah kartu di DOM berhenti berubah. Hasil mentah: `docs/perf/gelombang1-o0.json` dan `docs/perf/gelombang1-akhir.json`.

### Desktop 1280 (CPU 2x, 40 ms, 10 Mbps)

| Halaman | Siap (ms) | Muat ulang (ms) | LCP (ms) | TBT (ms) | Long task terpanjang (ms) | Semua kartu (ms) |
|---|---|---|---|---|---|---|
| Task | 2.468 ke 1.415 | 5.358 ke 1.419 | 2.116 ke 964 | 611 ke 26 | 618 ke 73 | 2.488 ke 1.818 (1.338 kartu) |
| Task (Admin) | 2.846 ke 1.435 | 3.974 ke 1.466 | 2.476 ke 1.024 | 696 ke 28 | 703 ke 74 | 2.927 ke 2.166 (1.743 kartu) |
| Detail task | 692 ke 693 | 534 ke 532 | 768 ke 780 | 29 ke 20 | 73 ke 66 | |
| Aktivitas | 645 ke 627 | 891 ke 852 | 624 ke 608 | 66 ke 49 | 106 ke 96 | |
| Timeline | 575 ke 578 | 448 ke 429 | 564 ke 552 | 17 ke 9 | 67 ke 59 | |
| Arsip | 718 ke 695 | 577 ke 567 | 704 ke 684 | 30 ke 18 | 73 ke 65 | |
| Whiteboard | 1.475 ke 1.343 | 1.305 ke 1.329 | 716 ke 704 | 487 ke 151 | 320 ke 131 | 1.912 ke 1.531 (500 kartu) |
| Pengguna | 674 ke 570 | 557 ke 477 | 868 ke 768 | 176 ke 73 | 148 ke 104 | |
| Pengguna (Admin) | 591 ke 563 | 500 ke 476 | 852 ke 756 | 123 ke 58 | 147 ke 100 | |
| Profil | 677 ke 569 | 464 ke 412 | 656 ke 560 | 76 ke 0 | 107 ke 0 | |

### Ponsel 360 (CPU 4x, 150 ms, 1,6 Mbps)

| Halaman | Siap (ms) | Muat ulang (ms) | LCP (ms) | TBT (ms) | Long task terpanjang (ms) | Semua kartu (ms) |
|---|---|---|---|---|---|---|
| Task | 6.407 ke 3.186 | 6.177 ke 2.755 | 2.688 ke 2.508 | 2.645 ke 298 | 2.398 ke 166 | 7.059 (1.338 kartu) ke 4.025 (362 kartu kolom aktif) |
| Task (Admin) | 7.926 ke 3.368 | 7.817 ke 2.967 | 2.752 ke 2.500 | 3.224 ke 373 | 2.848 ke 167 | 8.145 (1.743) ke 4.838 (694 kolom aktif) |
| Detail task | 2.604 ke 2.561 | 2.296 ke 2.208 | 2.804 ke 2.588 | 334 ke 175 | 241 ke 159 | |
| Aktivitas | 2.504 ke 2.446 | 2.214 ke 2.195 | 2.220 ke 2.120 | 258 ke 147 | 169 ke 119 | |
| Timeline | 1.988 ke 1.947 | 1.696 ke 1.643 | 1.956 ke 1.924 | 147 ke 131 | 161 ke 147 | |
| Arsip | 2.572 ke 2.433 | 2.528 ke 2.300 | 2.532 ke 2.360 | 294 ke 168 | 240 ke 150 | |
| Whiteboard | 5.855 ke 4.139 | 5.511 ke 3.704 | 2.916 ke 2.700 | 2.208 ke 552 | 1.083 ke 293 | 6.017 ke 5.434 (500 kartu) |
| Pengguna | 2.210 ke 2.050 | 1.755 ke 1.719 | 2.892 ke 2.516 | 656 ke 321 | 467 ke 230 | |
| Pengguna (Admin) | 2.235 ke 2.030 | 1.766 ke 1.733 | 2.896 ke 2.508 | 654 ke 323 | 461 ke 232 | |
| Profil | 2.186 ke 2.016 | 1.768 ke 1.657 | 2.152 ke 1.996 | 262 ke 117 | 231 ke 110 | |

Jumlah request sama di semua halaman (35 sampai 43). JS gzip per halaman turun 0,4 sampai 0,5 KB (Task 172,2 ke 171,8), Whiteboard naik 0,2 KB (291,0 ke 291,2). CSS tetap 16 KB.

### Whiteboard papan 500 kartu dan 300 garis, frame p95 (ms)

| Profil | Seret kartu | Geser kanvas |
|---|---|---|
| desktop | 53,1 ke 13,4 | 53,0 ke 13,4 |
| ponsel (sentuh) | 291,7 ke 26,6 | 238,7 ke 26,4 |

Target O3 tercapai di putaran ini: desktop di bawah 16,7 ms, ponsel di bawah 33 ms. Putaran-putaran sebelumnya di sesi yang sama mencatat seret ponsel 39,8 sampai 53 ms (3 sampai 4 frame); trace menunjukkan sisa biayanya di HitTest jalur sentuh browser (riwayat O3). Muat papan di ponsel 4,1 detik, belum memenuhi target 3 detik: 2,7 detik di antaranya sudah habis sebelum LCP, terutama jaringan untuk JS halaman 291 KB gzip. Memangkas bundle Whiteboard masuk O4 atau O5 bila disetujui.

### Memori setelah 5 menit (sekitar 195 pindah halaman, sesudah GC)

| Profil | Heap JS (MB) | Node DOM | Listener |
|---|---|---|---|
| desktop | 42,6 ke 50,0 lawan 37,0 ke 44,0 | 74.187 ke 74.200 lawan 71.119 ke 71.132 | 9.226 ke 9.252 lawan 9.226 ke 9.252 |
| ponsel | 42,6 ke 50,0 lawan 13,5 ke 20,4 | 71.876 ke 71.889 lawan 20.652 ke 20.679 | 9.226 ke 9.252 lawan 2.652 ke 2.678 |

Kenaikan heap sekitar 7 MB tetap ada di kedua build, dan node DOM serta listener kembali hampir ke awal, jadi tidak ada komponen yang tertinggal. Heap ponsel jauh lebih kecil karena papan Task hanya merender kolom aktif.

### API

Waktu API di sesi ini tidak dipakai sebagai pembanding: backend 8080 masih proses lama (mulai sebelum perubahan `Counts`), dan kedua build mengukur backend yang sama (`/api/board` Admin p50 169 dan 164 ms, lebih lambat dari O0 72 ms karena laptop sedang menjalankan pra-deploy dan browser bersamaan). Bukti `Counts` ada di `TestBoardSkalaO0`: median Board 27,2 ms lawan Counts 5,5 ms untuk 1.400 task.

## 7. Gelombang 1: yang perlu diketahui tim dan Rifky

### Perubahan yang terlihat

Tampilan, alur, dan data tidak berubah. Yang bisa terasa:
- Papan Task: kartu muncul bertahap setelah papan tampil (terukur 0,4 detik di laptop untuk 1.338 kartu, 0,8 detik di ponsel) (kartu teratas tiap kolom dulu). Ctrl+F di browser baru menemukan semua kartu setelah itu.
- Papan Task: kartu lain tidak lagi meluncur halus saat satu kartu pindah posisi. Kartu yang baru masuk kolom tetap mendapat animasi masuk.
- Papan Task di layar sempit (di bawah 42rem): kolom yang tidak aktif tidak dirender sama sekali (sebelumnya disembunyikan). Pindah tab kolom merender kolom itu saat dibuka.
- Whiteboard: setelah papan dibuka, kartu muncul bertahap dari atas ke bawah, sekitar 0,2 detik di laptop dan 1,3 detik di ponsel untuk papan 500 kartu.
- Whiteboard: bingkai peta kecil bisa sedikit keluar tepi selama kanvas digeser, lalu menyesuaikan 150 ms setelah berhenti.

### Untuk Rifky

- Restart backend 8080 sebelum uji yang membaca `/me/task-counts` (uji-r45, `scripts/uji-sprint10.sh`): proses 8080 sekarang mulai sebelum perubahan `Counts`. Bentuk respons sama; `TestBoardSkalaO0` sudah membuktikan angkanya sama dengan papan.
- Mode uji13 yang perlu dijalankan dengan variabel DEV_*: `wbdasar`, `wb2`, `wb3`, `wb4`, `wb5` (Whiteboard), `todo`, `revision`, `centang`, `completed`, `beranda` (papan Task).
- Kompresi API di produksi (temuan 8): cek sekali `curl -sI -H "Accept-Encoding: gzip" https://novoidminds.xyz/api/health` dari luar. Bila tidak ada `content-encoding`, tambahkan `gzip_proxied any;` di `frontend/nginx.conf` pada rilis berikutnya.
- Seed O0 tetap di DB dev sampai O6 selesai. Cara menghapusnya ada di bagian 1.

## 8. O4 fitur Whiteboard

### Yang sudah ada sebelum revisi 80

Dibandingkan Milanote dan Miro, Whiteboard NVM sudah punya: catatan, judul, checklist, tabel, gambar, berkas, tautan dengan pratinjau, kolom, papan bersarang, gambar bebas, bentuk dan diagram (mind map, UML, ERD), kartu orang, garis penghubung, komentar, template, Tempat sampah, ekspor PNG dan PDF, kursor dan pilihan orang lain secara realtime, kunci edit, kelompok, kunci posisi, sejajar dan sebar (Alt+Shift+A sampai Y), samakan ukuran, rapikan, peta kecil, zoom ke pilihan (Shift+2), salin dan tempel antar papan (format clipboard `nvm-whiteboard:`), Tampilan Daftar, dan pencarian isi lintas papan dengan lompat ke kartu. Karena itu sebagian besar daftar di permintaan revisi 80 tinggal diperiksa, bukan dibuat.

### Belum ada, berurut manfaat untuk tim marketing lalu risiko

| No | Fitur | Ada di | Manfaat | Risiko | Keputusan |
|---|---|---|---|---|---|
| 1 | Daftar pintasan (tekan ?) | Miro | Pintasan revisi 50 sudah banyak tetapi tidak terlihat di mana pun selain menu klik kanan | Rendah, hanya tampilan | Dikerjakan |
| 2 | Cari di papan ini (Ctrl+F) | Miro, Milanote | Papan kampanye besar; Ctrl+F browser tidak melihat kartu di luar layar (culling) | Rendah, hanya baca data yang sudah dimuat | Dikerjakan |
| 3 | Riwayat papan yang bisa dipakai: per hari, saring per orang, Tampilkan kartu, Pulihkan hapusan | Miro (activity), Milanote (trash) | Riwayat sebelumnya hanya daftar kalimat 200 baris; memulihkan harus lewat Tempat sampah | Rendah, endpoint sama dengan Tempat sampah | Dikerjakan |
| 4 | Kembalikan papan utuh ke titik waktu (snapshot versi) | Miro | Tinggi saat papan rusak massal | Tinggi: butuh tabel snapshot dan pemulihan yang menimpa banyak kartu | Usulan, tunggu persetujuan |
| 5 | Sebut orang (@nama) di komentar dengan notifikasi | Miro, Milanote | Tinggi untuk review materi | Sedang: menambah jenis notifikasi dan push, mengubah perilaku notifikasi yang dipakai tim | Usulan, tunggu persetujuan |
| 6 | Deadline dan PIC per butir checklist | Milanote | Sedang; tumpang tindih dengan Task | Sedang: data baru di isi kartu, dua sumber deadline | Usulan, tunggu persetujuan |
| 7 | Mode presentasi per bingkai (frame) | Miro | Sedang untuk presentasi ke Direksi | Sedang: butuh jenis kartu bingkai baru | Usulan, tunggu persetujuan |
| 8 | Ajak semua orang ke tampilanku (follow) | Miro | Sedang untuk rapat | Rendah sampai sedang: hanya pesan WS, tanpa migrasi | Kandidat berikutnya tanpa migrasi |
| 9 | Voting titik dan timer | Miro | Sedang untuk brainstorming | Sedang: data suara per orang | Usulan, tunggu persetujuan |
| 10 | Video YouTube dan Instagram tersemat | Milanote | Sedang | Tinggi: iframe pihak ketiga membuka CSP revisi 64 | Tidak disarankan |
| 11 | Tautan baca publik tanpa login | Miro, Milanote | Rendah untuk sistem internal | Tinggi: melewati akses per divisi revisi 68, 73, 78 | Tidak disarankan |

### Yang dikerjakan

- **Daftar pintasan.** Tombol `?` di kanvas, atau tombol keyboard di kanan bawah (desktop). Isinya dibangun dari tabel `SHORTCUTS` yang sama dengan penangan keyboard dan menu klik kanan, jadi teksnya tidak bisa berbeda dari tombol yang berlaku. `TEXT` bertipe `Record<ShortcutId, string>`, jadi pintasan baru tanpa teks gagal di `vue-tsc`, dan `tests/wbFind.test.ts` memastikan setiap pintasan muncul tepat sekali. Ponsel tidak menampilkan tombolnya (tanpa keyboard fisik).
- **Cari di papan ini.** Ctrl+F saat fokus di kanvas, tombol kaca pembesar di kanan bawah (desktop), atau menu Opsi papan (ponsel). Mencari judul, isi catatan, butir checklist, teks bentuk, dan sel tabel, tanpa beda huruf besar kecil, dalam urutan baca. Enter dan Shift+Enter berpindah hasil, kartu dipilih dan dibawa ke tengah layar; di bawah zoom 40 persen (isi tidak terbaca) dibawa ke 100 persen. Escape menutup dan memindah fokus ke kartu yang ditemukan. Teks per kartu disimpan di WeakMap per objek kartu, jadi tidak pernah basi dan tidak dihitung ulang tiap ketikan.
- **Riwayat papan.** Dikelompokkan per hari kantor (Asia/Jakarta, "Hari ini", "Kemarin"), saringan per orang bila lebih dari satu orang mengubah papan, tombol Tampilkan kartu untuk baris yang kartunya masih ada, dan Pulihkan untuk baris hapus. Riwayat yang sedang terbuka dimuat ulang 1,5 detik setelah pesan WS perubahan dari orang lain (beberapa pesan beruntun digabung).

### Hak akses, realtime, Urungkan, ekspor, ponsel, keyboard

| Fitur | Hak akses | Realtime | Urungkan | Ekspor | Ponsel | Keyboard |
|---|---|---|---|---|---|---|
| Daftar pintasan | Tidak membaca atau mengubah data | Tidak perlu | Tidak perlu | Tidak perlu | Tidak tampil (tanpa keyboard) | `?`, Escape menutup |
| Cari di papan ini | Hanya kartu papan yang sudah dimuat (sudah disaring server per divisi) | Hasil dihitung dari kartu terkini, jadi kartu baru orang lain langsung ikut | Tidak mengubah data | Tidak perlu | Menu Opsi papan, bar di bawah bar pilihan | Ctrl+F, Enter, Shift+Enter, Escape |
| Riwayat: Pulihkan | Server `Restore`: batch harus terlihat di Tempat sampah aktor dan `mayWrite` papan tujuan; tombol hanya untuk yang bisa menulis | Riwayat terbuka dimuat ulang dari pesan WS | Kartu yang kembali dicatat sebagai satu langkah tambah, Ctrl+Z membuangnya lagi | Tidak perlu | Dialog panel penuh | Tombol biasa, Tab dan Enter |

Uji: `scripts/e2e/uji-r80.mjs` (1280 dan 360 px), 54 pemeriksaan.

## 9. O5 poles UI/UX

Dial dari Sprint 11 tetap: ENERGY 1, RHYTHM 2, MOTION 2 (revisi 80: animasi hanya transform dan opacity, 120 sampai 200 ms, tidak memblokir input, mati saat `prefers-reduced-motion`). Tanpa warna baru.

Audit yang dijalankan: state memuat semua halaman (`LoadingSkeleton` sudah dipakai di Task, Detail, Aktivitas, Arsip, Pengguna, Audit, Pengaturan, Akses; yang masih teks polos: Timeline dan Whiteboard), semua transisi dan animasi di `style.css` dan komponen, dan pesan galat (galat jaringan sudah spesifik dari `api/client.ts`; teks "tidak terduga" hanya untuk galat kode, jadi dibiarkan). Kosong dan galat per halaman sudah ada sejak Sprint 11 dan tidak diubah.

### Design Read per halaman yang diubah

- Whiteboard: kanvas kerja tim marketing untuk merancang kampanye, bahasa visual NVM (kertas, tinta, garis tipis), ENERGY 1, RHYTHM 2, MOTION 2. Bar cari menempel di kanan atas seperti bar pilihan (permukaan surface, garis line, bayangan menu), tanpa warna baru. Daftar pintasan memakai panel kanan yang sama dengan Riwayat. Skeleton memuat berupa kartu di atas kanvas, bentuk yang sama dengan isi yang datang.
- Timeline: kalender bulan untuk jadwal divisi, ENERGY 1, RHYTHM 1, MOTION 1. Skeleton 7 kolom kalender di layar lebar, baris di ponsel (agenda).
- Task dan Detail task: papan kerja harian, ENERGY 1, RHYTHM 2, MOTION 2. Bilah progres sub task bergerak dengan scaleX; tepi kartu dan kolom berubah langsung saat hover.
- To do (Beranda): centang muncul memudar 150 ms, bukan digambar.

### Perubahan yang terlihat (untuk diberitahukan ke tim)

- Whiteboard: tombol kaca pembesar dan tombol keyboard baru di kanan bawah (desktop). Ctrl+F di kanvas membuka "Cari di papan ini", tombol ? membuka daftar pintasan. Di ponsel, "Cari di papan ini" ada di menu Opsi papan.
- Whiteboard, Riwayat papan: dikelompokkan per hari, bisa disaring per orang, ada tombol Tampilkan kartu dan Pulihkan.
- Whiteboard dan Timeline: saat memuat tampil kerangka berbentuk isi, bukan tulisan "Memuat...".
- Panel samping dan lembar dari bawah muncul sedikit lebih cepat (200 ms).
- Hover tombol, tepi kartu Task, dan kolom berubah warna langsung, tanpa transisi.
- Centang To do muncul memudar.

## 10. Muat Whiteboard ponsel (gelombang 2)

Ponsel 360 (CPU 4x, 150 ms, 1,6 Mbps), papan seed 500 kartu dan 300 garis, median 3 putaran, dua pasang A/B bergantian di sesi yang sama (A: build sebelum perubahan, B: sesudah).

| Putaran | Siap (ms) | Muat ulang (ms) | TBT (ms) | JS gzip (KB) | Semua kartu (ms) |
|---|---|---|---|---|---|
| A1 | 4.592 | 4.655 | 1.123 | 295 | 6.821 |
| B1 | 3.749 | 3.520 | 998 | 222 | 5.931 |
| A2 | 4.448 | 4.363 | 804 | 295 | |
| B2 | 3.610 | 3.500 | 814 | 222 | 5.726 |

Waterfall B (`PERF_PROBE=req`): JSON papan 1.547 sampai 2.186 ms (sebelumnya 2.592 sampai 3.803), chunk Whiteboard 1.514 sampai 2.602 ms. LCP naik (2,8 ke 3,4 detik) karena kartu kini tampil lebih awal dan menjadi elemen terbesar, bukan tulisan "Memuat papan..."; ukuran yang dipakai tetap "siap" (kartu pertama di DOM).

Target 3 detik belum tercapai (3,6 detik). Sisanya dan pilihannya, semuanya butuh keputusan Rifky karena menyentuh aset atau HTML:
1. Font DIN dikirim sebagai TTF (Regular dan Medium 88 KB, dipreload di awal, berebut bandwidth dengan `index.js`). WOFF2 biasanya sekitar 30 sampai 40 persen lebih kecil; perlu cek lisensi konversi dan file baru di server (font tidak masuk git).
2. Chunk Whiteboard baru diminta setelah `index.js` selesai (1,5 detik). Modulepreload khusus rute `/whiteboard/` perlu skrip di `index.html`, sedangkan CSP revisi 64 melarang skrip inline; bisa lewat `tema.js` yang dibuat saat build. Risiko sedang.
3. Kompilasi dan render pertama sekitar 1 detik di CPU 4x setelah chunk tiba; memecah WhiteboardPage (7.800 baris) adalah pekerjaan besar.

## 11. Gelombang 2: gerbang O6 (2026-12-22)

Build O0 (6dfa3dc) dan build akhir gelombang 2 diukur berurutan di sesi yang sama, dengan backend uji 8082, data Seed O0, dan font yang sama di kedua build (lihat Riwayat soal font). Median 3 putaran. Hasil mentah: `docs/perf/gelombang2-o0.json` dan `docs/perf/gelombang2-akhir.json`.

| Profil | Halaman | Siap (ms) | Muat ulang (ms) | LCP (ms) | TBT (ms) | Semua kartu (ms) |
|---|---|---|---|---|---|---|
| desktop | Task | 2.458 ke 1.448 | 6.434 ke 1.608 | 2.160 ke 1.060 | 607 ke 58 | 2.482 ke 1.910 (1.338 kartu) |
| desktop | Task (Admin) | 2.963 ke 1.445 | 7.611 ke 1.593 | 2.552 ke 1.060 | 699 ke 54 | 3.022 ke 2.197 (1.752 kartu) |
| desktop | Whiteboard | 1.478 ke 1.005 | 2.130 ke 1.144 | 740 ke 972 | 421 ke 227 | 1.869 ke 1.511 (500 kartu) |
| ponsel | Task | 8.769 ke 3.673 | 8.241 ke 3.258 | 2.580 ke 2.600 | 4.191 ke 661 | 9.001 (1.338) ke 5.625 (362 kolom aktif) |
| ponsel | Task (Admin) | 11.323 ke 3.791 | 10.671 ke 3.435 | 2.572 ke 2.588 | 5.489 ke 704 | 11.553 (1.752) ke 8.745 (695 kolom aktif) |
| ponsel | Whiteboard | 7.120 ke 4.190 | 7.015 ke 4.238 | 2.764 ke 3.860 | 3.491 ke 1.722 | 7.203 ke 7.184 (500 kartu) |

Halaman lain (Detail task, Aktivitas, Timeline, Arsip, Pengguna, Profil) di kedua profil berselisih di bawah 3 persen dari O0, di dalam goyangan antarputaran. Desktop Aktivitas siap 889 ke 659 ms, tapi muat ulangnya 894 ke 941 ms, jadi tidak diklaim sebagai perbaikan. JS gzip: Whiteboard 290,9 ke 221,9 KB, halaman lain turun 0,1 KB.

Frame p95 Whiteboard (seret / geser, ms): desktop 93,0 / 92,9 ke 26,6 / 13,4. Ponsel 397,9 / 13,4 ke 66,4 / 39,9.

Temuan yang belum selesai:
1. LCP Whiteboard ponsel naik 2.764 ke 3.860 ms, padahal siap turun 7.120 ke 4.190 ms. Kemungkinan besar karena teks "Memuat papan..." (dulu dihitung sebagai LCP) diganti skeleton tanpa teks, sehingga LCP sekarang jatuh ke kartu sungguhan. Ini belum dibuktikan dengan trace.
2. Geser ponsel dibandingkan gelombang 1 (A/B bergantian, 2 kali): 39,9 ke 52,9 ms, selisih satu frame. Seret sama (66,4). Tidak ada kode gelombang 2 yang berjalan saat view berubah, dan geser desktop tetap 13,4 ms, jadi penyebabnya belum ketemu. Kandidatnya: jadwal mount bertahap yang sekarang mulai lebih awal karena papan diminta lebih awal. O0 ponsel mencatat geser 13,4 ms di sesi ini, tapi 238,7 ms di sesi gelombang 1, jadi angka geser ponsel O0 tidak stabil dan tidak dipakai sebagai pembanding.
3. Muat Whiteboard ponsel 4,2 detik di pengukuran penuh (3,6 sampai 3,7 detik di A/B bagian 10, yang diukur dengan papan dan putaran berbeda). Target 3 detik belum tercapai. Preload dua font TTF memakan sekitar 350 ms di semua halaman ponsel (Riwayat), dan ini bahan terkuat untuk usulan WOFF2.

## Riwayat

- 2026-12-22: seed O0 diisi di DB dev. Percobaan pertama: 603 pindah status gagal karena sub task belum dicentang, 489 aktivitas gagal karena Manajer tidak punya Aktivitas, dan 72 jadwal gagal karena kategori salah. Skrip sudah diperbaiki, dan datanya dilengkapi sekali lewat API sampai sesuai tabel di bagian 1. Mode hapus API diganti `scripts/seed-o0-hapus.sql`.
- 2026-12-22: `uji-perf-o0.mjs` dibuat. Satu kali ukur ternyata goyah (seret Whiteboard p95 53 sampai 119 ms antar putaran), jadi tiap angka sekarang median dari 3 putaran.
- 2026-12-22: O0 selesai. Garis dasar dan temuan ada di bagian 3 dan 4, hasil mentah di `docs/perf/o0.json` dan `docs/perf/o0-memori.json`. Ukur memori pertama tidak sah (akhir sesi memuat ulang tab); skripnya diperbaiki dan sekarang menolak hasil bila tab dimuat ulang atau router tidak berpindah. Berikutnya O1.
- 2026-12-22: O1 selesai. `/me/task-counts` memakai `task.Service.Counts` (aturan kolom sama dengan Board, tanpa PIC dan label): di `TestBoardSkalaO0` (1.400 task, 1.060 kartu) median Board 27,2 ms lawan Counts 5,5 ms. EXPLAIN ANALYZE semua query papan ada di test yang sama: `ListBoardTasks` eksekusi 2,0 ms, scan berurutan memang tepat karena papan membaca hampir seluruh tabel, jadi tidak ada indeks baru. WS task sudah menyaring penerima per divisi (revisi 68) dan klien sudah menggabung event beruntun (debounce 300 ms), jadi tidak diubah. gzip nginx sudah ada. Tanpa ETag atau cache server. pra-deploy: 384 lulus, 0 gagal, 0 dilewati.
- 2026-12-22: O2 papan Task. TransitionGroup diganti `<ul>` biasa dengan animasi CSS `.card-arrive` per kartu: TransitionGroup membaca posisi semua kartu di setiap render, sehingga render bertahap jadi kuadratik. `board` memakai `shallowRef`. Kartu memakai `content-visibility: auto`. Ukuran langkah render bertahap membesar selama di bawah anggaran 40 ms, karena profil CPU menunjukkan biaya tetap per langkah, bukan per kartu. Alat ukur juga diperbaiki: penghitung kartu memakai locator Playwright yang memakan main thread dan menahan idle callback; sekarang memakai `querySelectorAll` setiap 250 ms. Karena itu O0 diukur ulang di sesi yang sama untuk pembanding (bagian 6).
- 2026-12-22: O2 sisa rencana diuji A/B lalu tidak dipakai. Menunda atau membatalkan prefetch BoardPage di halaman ringan ponsel: selisih 1 sampai 3 persen, masih di dalam goyangan antarputaran. Mengunduh chunk halaman bersamaan dengan `/api/auth/me`: tidak ada beda, karena ponsel dibatasi bandwidth (172 KB gzip JS), bukan jumlah anak tangga. Bundle awal 93 KB gzip, sebagian besar kerangka aplikasi. Muat ulang papan Task yang lebih lambat dari muat pertama (temuan 1) tidak muncul lagi setelah TransitionGroup diganti (desktop 1.312 lawan 1.082 ms, sebelumnya 8.333 lawan 3.175 ms di sesi yang sama); penyebab pastinya tidak diselidiki lebih jauh.
- 2026-12-22: O3 Whiteboard. Transform dunia dan grid ditulis langsung ke elemen (`watchEffect` flush post), bukan lewat binding template, jadi geser tidak me-render ulang 500 kartu. Template hanya membaca `zoom`. Grid titik jadi lapisan sendiri yang digeser dengan transform (sebelumnya `background-position`, yang di-paint ulang tiap frame). `will-change: transform` dipasang selama dunia bergerak dan dilepas 200 ms setelah diam, supaya teks tidak buram setelah zoom. Offset seret dibaca kartu lewat `provide`/`inject` (`DRAG_OFFSET`), bukan prop dari halaman. Garis, bingkai grup, pegangan diagram, dan panduan dibungkus `WbIsland` supaya tidak ikut render ulang halaman. Peta kecil dan kursor orang lain dipisah jadi komponen yang membaca view sendiri; batas peta kecil menyesuaikan 150 ms setelah view diam (A/B: 26,6 lawan 13,4 ms frame geser). Handler fokus kartu tidak lagi inline (`onCardFocus`): listener inline untuk event yang bukan emit dihitung sebagai attrs berubah sehingga setiap render memaksa semua kartu ikut update (54.000 lawan 75 update per seret). Kartu di-mount bertahap setelah papan dimuat (40 dulu, lalu langkah yang membesar saat browser diam, langkah minimal 20 karena biaya per langkah hampir tetap ~30 ms di ponsel 4x). Culling sudah ada sejak revisi sebelumnya; kuncinya sekarang dibulatkan seperempat layar.
- 2026-12-22: O3 dicoba lalu dibuang: tanpa grid (tidak ada beda), tanpa clip peta kecil (tidak ada beda), `pointer-events: none` pada kartu selama seret (HitTest ponsel tetap 1,4 sampai 1,9 detik per 3 detik seret; asalnya jalur sentuh browser, bukan kode kita), dan v-memo di papan Task (tidak ada beda).
- 2026-12-22: penyimpanan beruntun sudah digabung sebelum O3, jadi tidak diubah: ketikan catatan disimpan 1,5 detik setelah berhenti, geser dengan panah 400 ms setelah berhenti, seret satu kali saat dilepas, dan siaran posisi langsung ke pengguna lain dibatasi satu per 40 ms.
- 2026-12-22: gerbang gelombang 1: check.sh lolos (eslint 0 warning), pra-deploy 384 lulus 0 gagal 0 dilewati, uji-kunci 48/0, uji-r76 59/0 (sekali gagal saat dijalankan paralel dengan uji-kunci karena keduanya memakai Tempat sampah akun Staf; lolos saat sendiri), uji-kursor 200/0, uji-perf-bentuk 4/0, uji-lebar 360, 768, 1024, 1280: 326/0. uji13 butuh variabel password DEV_*, jadi dijalankan Rifky (daftar mode di bagian 7).
- 2026-12-22: gelombang 1 dirilis (8392722), gzip API produksi sudah aktif. Rifky mematikan 8080 dan 5173 lalu pergi sekitar 3 jam. Backend uji dijalankan sendiri di 8082 (godotenv membaca `backend/.env`, isinya tidak dibaca), Vite uji di 5175 dengan `VITE_API_TARGET=http://127.0.0.1:8082`.
- 2026-12-22: O4 selesai (bagian 8): daftar pintasan, Cari di papan ini, Riwayat per hari dengan saringan, Tampilkan kartu, dan Pulihkan. `npm run check` lolos, unit 133/0, `uji-r80.mjs` 54/0. Usulan fitur yang butuh data baru (nomor 4 sampai 7 dan 9 di tabel bagian 8) menunggu persetujuan Rifky; tidak ada migrasi di gelombang 2 sejauh ini.
- 2026-12-22: muat Whiteboard ponsel (bagian 10). Probe `PERF_PROBE=req` (baru di `uji-perf-o0.mjs`) menunjukkan JSON papan baru diminta 2,6 detik setelah buka (setelah chunk Whiteboard selesai), dan prefetch kode papan Task (sekitar 70 KB) berebut bandwidth dengannya. Perubahan: router meminta papan bersamaan dengan chunk (`api/wbEarly.ts`, dipakai sekali dalam 10 detik, permintaan dan cek akses sama), dan prefetch papan Task tidak dijalankan di halaman kanvas. Siap 4,5 ke 3,6 detik, belum di bawah 3 detik; usulan sisa di bagian 10.
- 2026-12-22: O5 sebagian: motion disesuaikan dengan MOTION 2 (panel dan lembar 220 ke 200 ms; bilah progres sub task memakai scaleX, bukan width; transisi warna tombol, warna tepi kartu Task dan kolom, dan bayangan kartu Whiteboard yang diangkat dihapus; centang To do memudar, bukan digambar dengan stroke-dashoffset). Skeleton baru: kalender Timeline dan kartu Whiteboard, menggantikan teks "Memuat...".
- 2026-12-22: uji setelah O4, O5 sebagian, dan muat papan lebih awal (backend uji 8082, Vite 5175): uji-r80 54/0, uji-r68-p5 45/0 (papan terkunci dan pengalihan Hub lewat jalur muat baru), uji-kunci 48/0, uji-r76 59/0, uji-kursor 200/0. Berikutnya: semua uji-r* dan uji-lebar 4 lebar, lalu gerbang O6 dari worktree bersih.
- 2026-12-22: sapuan semua uji-r* berjalan. uji-r47 gagal di 360 px karena papan Task gelombang 1 hanya merender kolom aktif di layar sempit (perubahan yang sudah tercatat di bagian 7), bukan karena realtime: kartu memang hilang dari Requested. `waitColumn` di uji itu sekarang membuka tab kolom tujuan bila kartunya tidak dirender; lolos 51/0. check.sh dan unit test (133/0) dari worktree bersih lolos.
- 2026-12-22: uji-r54b (2), uji-r54c (1), dan uji-r57d4 (1) gagal karena perbandingan `===` angka pecahan (mis. geser 50 lawan 50,00000000000003 hasil pengurangan di uji). Diulang terhadap kode sebelum revisi 80 (6dfa3dc, worktree terpisah, Vite 5176): kegagalan sama persis, jadi bukan regresi. Tidak diubah di revisi 80; usulan untuk Sprint 13: bandingkan dengan toleransi 1e-6.
- 2026-12-22: tertunda karena butuh Rifky (tidak ditunggu, bagian lain jalan terus): (1) keputusan usulan O4 nomor 4 sampai 7 dan 9 di bagian 8; (2) keputusan tiga usulan muat ponsel di bagian 10 (WOFF2 butuh cek lisensi font, modulepreload lewat `tema.js` menyentuh CSP); (3) uji13 butuh password `DEV_*`, mode: wbdasar, wb2, wb3, wb4, wb5, todo, revision, centang, completed, beranda, dan timeline. Tidak ada migrasi dan tidak ada perubahan backend di gelombang 2, jadi DB dev tidak perlu disentuh. Kalau sesi putus: sisa O6 adalah membaca hasil sapuan (`sapu.log`), pra-deploy, check.sh dari worktree bersih, lalu laporan.
- 2026-12-22: sapuan O6 selesai (backend uji 8082, Vite 5175). Semua uji-r* lolos kecuali yang di bawah. uji-antrean 4/0. uji-lebar 360, 768, 1024, 1280: 326/0. pra-deploy: 384 lulus, 0 gagal, 0 dilewati (DB test versi 45). check.sh dan unit 133/0 dari worktree bersih (HEAD 8392722 ditambah berkas gelombang 2), eslint 0 warning.
  - uji-r65-m5 gagal karena locator "Tambah divisi" juga cocok dengan tombol "Tambah divisi direksi" (revisi 78). Locator diberi `exact: true`; lolos 215/0.
  - uji-r68-p2 dan uji-r68-p4 kena batas login 429 karena berjalan tepat setelah uji yang banyak login. Diulang sendiri: 39/0 dan 40/0.
  - uji-r74 butuh build sendiri (`E2E_DIST`). Sel Aktivitas di 320 px gagal juga di build 6dfa3dc: sel setinggi 204 px, dan setelah `scrollIntoViewIfNeeded` titik tengahnya tertutup navigasi bawah yang fixed. Uji sekarang menggulir chip ke tengah; lolos 121/0.
  - uji-r51 gagal di baris 134 (Shift+klik kartu orang kedua tertutup lingkaran pegangan diagram kartu pertama setelah Ctrl+Minus). Gagal sama persis di 6dfa3dc, jadi bukan regresi revisi 80; tidak diubah, catatan untuk Sprint 13.
  - uji-r78 gagal satu pemeriksaan migrasi karena data: divisi yang dibuat setelah migrasi 000045 (empat divisi Seed O0 dan satu sisa "UJI R68 P4" dari run yang kena 429) memang tidak ada di daftar lihat Creative Marketing. Bukan kode. Sisa divisi uji itu tidak dihapus (DELETE butuh izin); divisi Seed O0 hilang lewat `scripts/seed-o0-hapus.sql`.
  - uji-restart butuh password `DEV_*` dan port 8081/5174 (sama dengan nvm-doomsday), jadi dijalankan Rifky bersama uji13.
- 2026-12-22: jebakan ukur: build dari worktree git (O0 6dfa3dc, gelombang 1 8392722) tidak punya `public/fonts` karena font tidak masuk git, jadi DIN-Regular dan DIN-Medium dijawab 404 (3,2 KB lawan 44 KB). Akibatnya halaman ringan ponsel O0 tampak 330 sampai 450 ms lebih cepat dari gelombang 2 (A/B bergantian: Profil 1.749 lawan 2.075 ms, Timeline 1.684 lawan 2.035 ms). Bisect gelombang 1 lawan gelombang 2 menunjukkan selisih yang sama, lalu waterfall `PERF_PROBE=req` membuka penyebabnya. Angka ini sekaligus ukuran biaya preload dua TTF di ponsel (sekitar 350 ms), bahan usulan WOFF2 di bagian 10. Ukur ulang dengan font yang sama di semua build: salin `dist-gelombang/fonts` ke build worktree sebelum mengukur.
- 2026-12-22: O6 selesai (bagian 11). Perf O0 lawan gelombang 2 diukur ulang dengan font yang sama. Backend uji 8082, Vite 5175, dan worktree wt-o6, wt-79, wt-g1 sudah dihentikan atau dihapus. Gelombang 2 belum di-commit; perintah commit ada di laporan sesi. Sisa untuk Rifky: keputusan usulan bagian 8 dan 10, uji13 dan uji-restart dengan `DEV_*`, dan divisi sisa "UJI R68 P4 162098" di DB dev (hapus lewat Pengaturan kalau mau).
- 2026-12-23: uji13 gelombang 2 dari Rifky (5173, 8080): todo, revision, centang, completed, timeline, wb1, wb2, wb3, wb5 lolos. Tiga masalah:
  - wb4 wbcari 403: dibuktikan dengan perekam respons. `/whiteboard/root` membuat prefetch router meminta `GET /api/whiteboard/boards/root` untuk Staf, yang tidak boleh membuka Hub (`can_see_hub` false). `load()` sejak revisi 68 sengaja tidak meminta Hub untuk mereka, tapi prefetch melewati aturan itu. Prefetch sekarang berjalan di akhir guard (sesudah login, ganti password, dan hak rute lolos; chunk lazy baru dimuat setelah guard) dan melewati `root` bila `can_see_hub` false. Bukti: Staf dan Admin, buka `root` dan buka UUID, masing-masing tepat satu GET papan, tanpa 4xx. uji-r80 54/0, uji-r68-p5 45/0, uji-r76 59/0, uji-kunci 48/0.
  - centang dan wb1 "akun sementara belum terhapus (400)": akun layanan ditolak dihapus ("Akun layanan tidak bisa dihapus."), dan mematikan penandanya wajib menyertakan peran dan divisi. `hapusSementara` sekarang mematikan layanan (`role: staff`, divisi asal), menonaktifkan, lalu menghapus, dan mencatat status tiap langkah bila gagal. 26 akun `uji.u13cocom.*` dan `uji.u13wbcocom.*` yang menumpuk dihapus lewat API dengan urutan yang sama: 26 terhapus, sisa 0.
  - beranda TimeoutError: log batch hanya berisi nama galat tanpa stack, dan run tunggal 09:23 lolos 13/0. Belum bisa dibuktikan (butuh password `DEV_*`). Perlu diulang dengan log penuh.
  - Efek perbaikan router ke muat Whiteboard ponsel belum diukur: `uji-perf-o0.mjs` menolak jalan ("Sesi Manajer seed tidak sah", data Seed O0 sudah tidak ada di DB dev). Yang berubah hanya titik mulai permintaan papan, dari sebelum `/auth/me` ke sesudahnya (satu putaran jaringan, hanya di muat pertama). Permintaan papan tetap berangkat bersamaan dengan chunk halaman, sumber penghematan utama di bagian 10. Ukur ulang setelah seed diisi lagi.

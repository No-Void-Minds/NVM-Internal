# Optimasi (revisi 80)

Status: **Gelombang 1 (O0 sampai O3) selesai, menunggu rilis. Gelombang 2 (O4 sampai O6) mulai setelah Rifky bilang lanjut.**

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

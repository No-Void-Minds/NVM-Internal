# Mobile: audit dan rancangan (revisi 65)

Status: **M0 disetujui dan pertanyaan bagian 10 dijawab Rifky 2026-12-10. M1 (kerangka) selesai 2026-12-10, menunggu commit (Riwayat keputusan di akhir dokumen).** M2 (Task) berikutnya.

Tujuan revisi 65: aplikasi nyaman dipakai dari HP oleh seluruh perusahaan. Mobile diperlakukan sebagai layout sendiri, bukan desktop yang dikecilkan. Ukurannya bukan "lolos uji 360 px" (itu sudah lolos sejak Sprint 9 dan 11), tetapi enak dipakai satu tangan, rapi, dan tidak rusuh. Desktop tidak boleh rusak: setiap tahap tetap diuji di 1024 dan 1280 px.

## 1. Cara audit

- **Perangkat (emulasi):** 320x568 (batas bawah), 360x800, 390x844, 412x915. Edge (Chromium) lewat Playwright dengan `isMobile`, `hasTouch`, user agent Chrome Android, DPR 2, locale `id-ID`, zona Asia/Jakarta.
- **Server:** build produksi (`vite build` lalu `vite preview`) di 5175 dan backend uji di 8082 tanpa VAPID, data dev (commit c0119c0). Ajakan push disembunyikan seperti sesudah "Nanti", supaya tangkapan menunjukkan halaman itu sendiri.
- **Skenario:** 30 halaman dan keadaan (login, beranda, menu Lainnya, papan Staf dan Manajer, panel detail, halaman detail, Ubah task, Tambah sub task, Buat task di panel dan halaman, Arsip dan filternya, Aktivitas Staf, Aktivitas minggu Manajer dan dialog sel, Timeline, hari di Timeline, Timeline Manajer, Hub Whiteboard, papan, kartu catatan dalam mode ubah, komentar, lonceng Staf dan Manajer, Profil, Pengguna dan formnya, Pengaturan, Audit log), di 4 ukuran: 120 tangkapan viewport dan 120 tangkapan halaman penuh.
- **Tangkapan layar:** di luar repo, `C:\Users\Muhammad Rifky\Documents\NVM\audit-mobile-r65\shots\<ukuran>\` (viewport) dan `...\shots\<ukuran>\penuh\` (halaman penuh). Skrip `audit.mjs`, `perf.mjs`, dan hasil mentah `hasil.json` serta `perf.json` di folder yang sama. Di tangkapan halaman penuh, bar bawah tampak di tengah halaman: itu efek cara Playwright menempel tangkapan, bukan bug.
- **Metrik otomatis per skenario:** gulir mendatar halaman, wadah yang menggulir mendatar, kontrol di luar layar, tap target di bawah 44 px, isian dengan font di bawah 16 px, teks di bawah 13 px, teks terpotong elipsis, jumlah kontrol di 30 persen atas layar, dan panjang halaman dalam satuan layar.
- **Keyboard (simulasi):** Chrome Android sejak versi 108 dan Safari iOS memakai `resizes-visual`: keyboard menutup bagian bawah tanpa mengecilkan layout, jadi elemen `fixed` dan `sticky` di bawah tidak ikut naik. Keyboard dianggap 42 persen tinggi layar (Gboard di 360x800 sekitar 330 px). Isian pertama form difokuskan, lalu dicek apakah isian dan tombol simpan ada di area yang masih terlihat.
- **Performa:** 360x800, CPU diperlambat 4x lewat CDP, konteks baru setiap lari (cache kosong), median 3 lari. Jaringan **tidak** diperlambat (localhost), jadi angkanya biaya parse, eksekusi, dan render di HP kelas bawah, bukan waktu unduh.
- **Batas emulasi:** tidak ada WebKit (Safari iOS), keyboard sungguhan, pinch dua jari, getaran, atau Layar Utama. Bagian itu masuk daftar uji perangkat nyata di bagian 9.

## 2. Temuan lintas halaman

| Hal | Hasil terukur | Arti |
|---|---|---|
| Gulir mendatar halaman | 0 dari 120 tangkapan | Dasar responsif sudah benar sejak Sprint 9 dan 11. |
| Tap target di bawah 44 px | 0, kecuali 1 tautan sebaris di papan Staf | Aturan `min-h-11` sudah dipegang. |
| Isian di bawah 16 px | Hampir semua isian: 15 px (token body), isian sub task 14 px | Safari iOS memperbesar halaman saat isian di bawah 16 px difokuskan, lalu tidak mengecil lagi. Ini masalah iPhone paling terasa. |
| Tombol simpan tertutup keyboard | 5 dari 6 form: Ubah task, Tambah sub task, Buat task (panel dan halaman), form Pengguna. Komentar Whiteboard aman (sebagian tertutup di 320 px) | Footer menempel di bawah panel, dan dengan `resizes-visual` footer itu tertutup keyboard. Pengguna harus menutup keyboard dulu untuk menekan Simpan. |
| Panjang halaman (360 px) | Papan Staf 8,2 layar, papan Manajer 8,6, Pengguna 12, Audit log 10,1 | Isi utama terkubur di bawah kontrol dan kartu pendukung. |
| Umpan balik tekan | 221 kelas `hover:`, 91 kelas `active:` (66 di antaranya `active:translate-y-px`) | Banyak aksi tanpa umpan balik sentuh, dan geser 1 px nyaris tidak terlihat di HP. |
| Interaksi hanya lewat hover | Tidak ada menu atau panel yang hanya terbuka lewat hover. `group-hover:` hanya mengubah warna (2 tempat di Whiteboard). Ada 106 atribut `title` | `title` tidak pernah muncul di layar sentuh. M1 mengecek tiap `title` yang menjadi satu-satunya keterangan (tombol ikon tanpa teks). |
| `inputmode`, `autocomplete`, `enterkeyhint` | `inputmode="url"` sudah di isian tautan, `decimal` dan `numeric` di Whiteboard. Login dan ganti password memakai `autocomplete` yang benar. `enterkeyhint` hanya 2 tempat | Kolom cari, judul, dan isian satu baris lain belum memberi tombol Enter yang sesuai (Cari, Lanjut, Kirim). |
| Kursor penunjuk | Tidak ada aturan dasar `cursor: pointer` di `style.css` | Bukan masalah HP, tetapi dicatat (antislop R-39) dan dipasang di M1 karena menyentuh lapisan dasar yang sama. |
| Navigasi | Bar bawah 4 item: Timeline, Task, Arsip, Lainnya. Aktivitas dan Whiteboard ada di menu Lainnya | Aktivitas diisi Staf setiap hari, tetapi butuh dua ketukan. Arsip jarang dibuka, tetapi mendapat satu tempat di bar. |

Yang sudah baik dan dipertahankan:
- Bar bawah dengan area aman.
- Tab status di papan, dengan Requested, On Progress, Ready, dan Completed beserta jumlahnya.
- Panel detail dan Buat task layar penuh dengan aksi menempel di bawah.
- Timeline berbentuk agenda di bawah 768 px.
- Arsip, Pengguna, dan Audit log berbentuk kartu.
- Lonceng layar penuh.
- Filter dilipat ke tombol "Filter (n)".
- Login memakai `autocomplete` yang benar.

## 3. Audit per halaman

Ukuran 360x800 kecuali disebut lain. "Atas" berarti 30 persen atas layar, zona yang paling jauh dari jempol saat HP dipegang satu tangan.

| Halaman | Sulit dijangkau jempol | Terlalu padat atau panjang | Terpotong | Keyboard | Gulir mendatar dan dialog | Isian di bawah 16 px |
|---|---|---|---|---|---|---|
| Login | Tombol Masuk di tengah, terjangkau | Tidak | Tidak | Satu layar, aman | Tidak | Tidak |
| Beranda (Timeline) | Bulan sebelumnya dan berikutnya di atas | Kontrol bulan, divisi, dan tiga kategori sebelum agenda; form Important Notes selalu terbuka | Tidak | Form Important Notes di bawah halaman | Tidak | 3 |
| Menu Lainnya | Terjangkau (muncul dari bar bawah) | Tidak | Tidak | Tidak | Tidak | Tidak |
| Papan Staf | Buat task dan To Do di atas; task pertama di layar ke-4 | Kartu Aktivitas hari ini (8 slot, 16 isian) ada di atas task; task pertama baru muncul sekitar 3.170 px dari atas (layar ke-4); total 8,2 layar | Nama di bar Profil saya terpotong menjadi "S.." | Isian slot terakhir dekat bar bawah | Tidak | 17 |
| Papan Manajer | Buat task, cari, dan Filter di atas | Kartu pertama mulai sekitar 460 px dari atas; di 320x568 tidak ada kartu sama sekali di layar pertama | Di 320 px chevron Profil saya keluar dari kotaknya dan "On Progress" menyentuh tepi tab | Kolom cari di atas, aman | Tidak | 1 |
| Panel detail | Tutup dan buka di tab baru di atas kanan | Detail, sub task, lampiran, deliverable, label, riwayat dalam satu gulir (2,6 layar di halaman penuh) | Tidak | Isian tautan Deliverable di tengah | Tidak | 1 |
| Ubah task, Buat task | Tutup di atas kanan | Satu kolom, wajar | Tidak | Footer Simpan tertutup keyboard | Tidak | 5 sampai 6 |
| Tambah sub task | Tombol pembuka di tengah | Form terbuka di tengah detail | Tidak | Tombol simpan sekitar 1.340 px dari atas, jauh di bawah keyboard | Tidak | 6 (14 px) |
| Arsip | Filter di atas | Wajar (1 layar data dev) | Tidak | Kolom cari di atas | Tidak | 1, panel filter 7 |
| Aktivitas | Semua kontrol di atas | Tujuh kontrol bertumpuk; tabel mulai sekitar 600 px dari atas (75 persen layar pertama untuk kontrol) | Tidak | Tidak | Tabel kolom per orang menggulir mendatar di 320 dan 360 px (lebar 354 di wadah 326); dialog sel di tengah layar | 2 |
| Timeline Manajer | Seperti beranda | Seperti beranda | Tidak | Seperti beranda | Popover hari di tengah | 3 |
| Whiteboard Hub dan papan | Kembali, cari, riwayat, daftar di atas; Tambah dan zoom di bawah | Kepala papan dua baris; kanvas 578 px (72 persen tinggi layar); panel zoom besar | Judul papan terpotong (wajar, ada nama lengkap) | Komentar aman | Bar format menggulir mendatar (8 alat di luar layar); teks kartu di zoom 53 persen sekitar 8 px | 1 |
| Lonceng | Tandai semua dibaca di atas | Wajar | Tidak | Dialog tolak permintaan punya isian | Tidak | 0 |
| Profil | Wajar | 3,1 layar | Tidak | Ganti password di bawah | Tidak | 5 |
| Pengguna | Tambah pengguna di atas | 12 layar untuk 59 akun (kartu sekitar 137 px per akun) | Tidak | Form: footer Simpan tertutup | Tidak | 1, form 4 |
| Pengaturan | Wajar | 2,6 layar | Tidak | Tidak diuji (form label di dialog) | Tidak | 0 |
| Audit log | Filter di atas | 10,1 layar per halaman, kartu 139 sampai 186 px per entri | Tidak | Tidak | Tidak | 0 |

Performa (CPU 4x, 360x800, median 3 lari, cache kosong, jaringan localhost):

| Halaman | FCP | LCP | Network idle | Total blocking time | JS diunduh (belum gzip) |
|---|---|---|---|---|---|
| Login | 324 ms | 324 ms | 823 ms | 56 ms | 505 kB |
| Timeline (beranda) | 436 | 436 | 942 | 123 | 505 |
| Papan Staf | 432 | 588 | 968 | 189 | 505 |
| Papan Manajer | 424 | 596 | 1.118 | 161 | 505 |
| Arsip | 348 | 348 | 874 | 102 | 505 |
| Aktivitas minggu Manajer | 364 | 364 | 884 | 100 | 505 |
| Whiteboard Hub | 548 | 548 | 1.044 | 274 | 876 |
| Profil | 388 | 388 | 943 | 86 | 505 |
| Pengguna | 352 | 352 | 878 | 167 | 505 |
| Audit log | 340 | 340 | 1.002 | 112 | 505 |

Waktu unduh di jaringan seluler tidak diukur. Ukuran bundle ada di bagian 7.

## 4. Pola mobile per halaman

Setiap pola punya alasan satu kalimat. Semua pola berlaku di bawah 768 px. Mulai 768 px tampilan sekarang dipertahankan, kecuali perbaikan dasar di bagian 6 yang juga berlaku di desktop.

### Kerangka

- **Bar bawah lima item: Timeline, Task, Aktivitas, Whiteboard, Lainnya.** Aktivitas diisi setiap hari dan Whiteboard dibuka dari rapat, sedangkan Arsip jarang dibuka, jadi Arsip pindah ke Lainnya. Lima item adalah batas yang masih terbaca dengan label di 320 px (ui-ux-pro-max `bottom-nav-limit`, paling banyak 5 dengan label).
- **Top bar tetap 56 px dengan logo dan lonceng saja.** Lonceng adalah satu-satunya aksi global yang muncul tanpa diminta, jadi tetap terlihat di semua halaman.
- **Aksi utama halaman pindah ke bawah, di atas bar bawah.** Buat task, Tambah pengguna, dan Buat kartu menjadi satu tombol lebar menempel di atas bar bawah, karena aksi itu paling sering dan sekarang ada di zona atas yang paling jauh dari jempol. Tanpa tombol bulat melayang: tombol lebar dengan teks lebih jelas dan cocok dengan radius 4 px di DESIGN.md.
- **Kepala halaman ringkas.** Judul 20 px dan deskripsi disembunyikan di bawah 768 px, karena di ponsel deskripsi satu sampai dua baris mendorong isi ke layar kedua tanpa memberi informasi baru bagi pengguna yang sudah biasa.
- **Form sebagai lembar layar penuh dari bawah, dengan aksi menempel di bawah yang naik di atas keyboard** (bagian 6, keyboard). Pola layar penuh sudah dipakai panel sekarang; yang kurang hanya tombol yang tertutup keyboard.
- **Kembali yang bisa diduga.** Setiap lembar dan halaman detail masuk riwayat browser, jadi tombol Kembali Android dan geser kembali di iPhone menutup lembar, bukan keluar aplikasi (ui-ux-pro-max `back-behavior`, `gesture-nav-support`).

### Task

- **Papan Staf: kartu Aktivitas hari ini dilipat menjadi satu baris ringkas di atas tab status** ("3 dari 8 jam terisi", tombol "Isi jam 11.00"). Task adalah isi utama halaman ini, sedangkan mengisi jam cukup satu slot sekali buka lewat lembar.
- **Bar Profil saya dan To Do pindah dari papan ke Profil dan menu Lainnya di ponsel.** Di 360 px barisnya setinggi 62 px, sekitar 80 px dengan jaraknya, di atas setiap kunjungan papan, padahal dibuka sesekali.
- **Tab status tetap berupa tombol, menempel di atas saat menggulir.** Pengguna yang menggulir 8 layar tetap bisa pindah status tanpa kembali ke atas. Geser mendatar di isi papan tidak dipakai, karena bertabrakan dengan geser kembali di iPhone dan Android (ui-ux-pro-max `gesture-conflicts`).
- **Kartu task lebih pendek dengan satu aksi cepat.** Satu tombol "Pindahkan ke ..." yang sudah ada tetap di kartu, sedangkan aksi lain masuk menu "...". Satu kartu sekarang sekitar 220 px, jadi hanya dua kartu terlihat per layar.
- **Detail task layar penuh dengan judul menempel dan aksi status menempel di bawah.** Detail sudah layar penuh; yang ditambah hanya judul tetap terlihat saat bagian bawah (riwayat, lampiran) dibaca.
- **Sub task: form tambah dan ubah menjadi lembar sendiri**, bukan form yang terbuka di tengah detail. Sekarang tombol simpannya sekitar 1.340 px dari atas dan tertutup keyboard.
- **Arsip dan filter tetap.** Sudah berbentuk kartu dengan Filter terlipat; cukup perbaikan dasar di bagian 6.

### Aktivitas

- **Daftar per hari, bukan tabel kolom per orang.** Tabel bergulir mendatar di 320 dan 360 px, sedangkan di HP satu orang dibaca per hari dari atas ke bawah. Bentuknya: satu bagian per tanggal, satu baris per orang (jam terisi dan bar kemajuan), ketuk untuk membuka jam-jamnya.
- **Tujuh kontrol menjadi satu baris:** pemilih Minggu atau Hari, tombol tanggal (membuka pemilih tanggal native), dan tombol "Filter (n)" untuk divisi dan orang. Sekarang 75 persen layar pertama berisi kontrol.
- **Ekspor Excel pindah ke menu "..." di kepala halaman.** Membuka file Excel di HP jarang terjadi, jadi tombol itu tidak perlu menjadi aksi utama di ponsel.

### Timeline dan Important Notes

- **Agenda tetap seperti sekarang.** Pola ini sudah benar untuk 360 px (`TimelineAgenda`); hanya kontrolnya yang diringkas seperti Aktivitas.
- **Form Important Notes dilipat di balik tombol "Tambah catatan"**, yang membuka lembar. Daftar catatan dibaca lebih sering daripada ditulis, dan form yang selalu terbuka memanjangkan halaman.
- **Buat kartu menjadi aksi utama di bawah**, sesuai pola kerangka.

### Whiteboard

- **Ponsel untuk melihat dan edit ringan.** Edit ringan berarti ubah teks catatan dan bentuk, komentar, tambah catatan, dan pindah kartu. Menggambar diagram, garis, lane, dan pustaka bentuk tetap tersedia, tetapi tidak dioptimalkan untuk layar kecil. Diagram ratusan bentuk tidak realistis diedit dengan jempol, sedangkan membaca dan berkomentar dari rapat sering terjadi.
- **Kepala papan satu baris:** Kembali, judul, dan menu "..." untuk cari, riwayat, dan daftar. Kanvas naik dari 72 persen menjadi sekitar 80 persen tinggi layar.
- **Pinch untuk zoom dan geser dua jari** (perlu dicek di perangkat nyata), ditambah tombol "Paskan ke layar" dan zoom +/- dalam satu tombol kecil. Pinch adalah gerakan standar di HP, dan tombol tetap ada sebagai padanannya.
- **Kartu terbuka sebagai lembar baca.** Mengetuk dua kali kartu catatan di zoom kecil membuka isi dalam teks 16 px, karena teks kartu di zoom 53 persen hanya sekitar 8 px.
- **Bar format menjadi baris alat yang bisa digulir, dengan alat yang paling sering dipakai lebih dulu** (tebal, daftar, tautan). Sekarang 8 alat berada di luar layar tanpa tanda.

### Lonceng dan permintaan

- **Tetap layar penuh seperti sekarang**, ditambah "Tandai semua dibaca" yang pindah ke bawah. Pola ini sudah benar; yang sulit dijangkau hanya aksi di pojok atas.

### Pengguna, Pengaturan, Audit log, Profil

- **Pengguna: baris ringkas satu sampai dua baris per akun** (nama, peran, status), ketuk untuk membuka lembar detail berisi aksi. Kartu sekarang sekitar 137 px dan menghabiskan 12 layar untuk 59 akun. Kelompok divisi bisa dilipat.
- **Audit log: dikelompokkan per hari dengan baris ringkas** (jam, pelaku, aksi). Entri dibaca untuk mencari kejadian, jadi kepadatan lebih berguna daripada kartu besar.
- **Pengaturan dan Profil: satu kolom dengan bagian yang bisa dilipat.** Isinya sudah satu kolom; yang diperbaiki isian 16 px dan tombol simpan per bagian.

### Login

- **Tidak berubah selain isian 16 px dan `enterkeyhint`.** Halaman ini sudah satu layar dan memakai `autocomplete` yang benar.

## 5. PWA

Tujuan: aplikasi bisa dipasang ke Layar Utama, tampil tanpa bar browser, dan Web Push jalan di iPhone. Safari iOS hanya mengizinkan Web Push untuk situs yang sudah dipasang ke Layar Utama (iOS 16.4 ke atas); `docs/notifikasi.md` bagian 9 (Dukungan browser) sudah mencatat ini sebagai belum didukung.

Yang ditambah:
- **`public/manifest.webmanifest`:**
  - `name` "NVM Internal", `short_name` "NVM";
  - `start_url` "/" (diarahkan ke Timeline oleh router), `scope` "/", `display` "standalone";
  - `background_color` dan `theme_color` dari token canvas dan surface mode terang;
  - `icons` 192 dan 512 px, plus versi `maskable`.

  Ikon butuh keputusan Rifky (bagian 10). `apple-touch-icon.png` 180 px sudah ada.
- **`<meta name="theme-color">` dua buah dengan `media` untuk terang dan gelap.** `tema.js` memperbarui nilainya bila pengguna memilih mode yang berbeda dari sistem, karena pilihan manual mengalahkan `prefers-color-scheme`.
- **Area aman:** `viewport-fit=cover` sudah ada, dan bar bawah sudah memakai `env(safe-area-inset-bottom)`. Yang ditambah:
  - `padding-top: env(safe-area-inset-top)` di top bar untuk mode standalone;
  - inset kiri dan kanan untuk HP berponi dalam posisi mendatar;
  - inset bawah untuk lembar dan tombol aksi yang menempel.
- **`apple-mobile-web-app-capable` dan `apple-mobile-web-app-title`** untuk iOS, karena Safari masih membaca keduanya untuk tampilan dari Layar Utama.

Push di iPhone:
- Ajakan push (`PushPrompt.vue`) di Safari iOS yang belum dipasang tidak menawarkan "Aktifkan", karena `PushManager` tidak tersedia di sana. Sebagai gantinya, ajakan berisi langkah "Bagikan, lalu Tambah ke Layar Utama", lalu buka dari ikon itu.
- Di mode standalone alurnya sama dengan sekarang: izin hanya diminta dari klik tombol.
- Deteksinya memakai `matchMedia('(display-mode: standalone)')` atau `navigator.standalone`.

Service worker (`public/sw.js`):
- **Sekarang:** hanya `push`, `notificationclick`, dan `pushsubscriptionchange`, dan baru didaftarkan saat push diaktifkan (`pushDevice.ts`).
- **Usulan:** didaftarkan sekali di setiap muat halaman, supaya aplikasi yang dipasang punya service worker sejak awal dan `notificationclick` membuka jendela aplikasi, bukan tab browser.
- **Tanpa cache offline untuk data.** Task dan Aktivitas harus selalu segar dari server, dan menyimpan respons API di perangkat bersama menambah risiko data tertinggal setelah keluar.
- **Halaman cadangan statis** "Tidak ada koneksi" yang ikut di-cache saat `install` dibuka hanya bila jaringan gagal, karena layar putih di mode standalone tidak punya bar browser untuk muat ulang. Perlu dicek di M1: apakah Chrome Android versi sekarang masih butuh handler `fetch` supaya bisa dipasang. Bila tidak, halaman cadangan tetap dipasang demi layar putih tadi.
- **`notificationclick` tidak berubah.** Klik notifikasi membuka path di origin sendiri, dan di iOS yang sudah dipasang notifikasi membuka aplikasi.

CSP dan nginx:
- `manifest-src` tidak ditulis sehingga jatuh ke `default-src 'self'`. Manifest dan ikon dari origin sendiri, jadi lolos tanpa perubahan. `manifest-src 'self'` tetap ditulis eksplisit supaya niatnya terbaca di `nginx-security-headers.conf`.
- `worker-src` jatuh ke `script-src 'self'`, jadi tidak berubah.
- `location = /manifest.webmanifest` di `nginx.conf`: `Content-Type: application/manifest+json`, `Cache-Control: no-cache`, dan include header keamanan, seperti `/sw.js`.
- Halaman cadangan offline tanpa script atau style inline, supaya CSP tetap utuh.
- `uji-r64-csp.mjs` diperluas untuk manifest, ikon, dan pendaftaran service worker di setiap muat.

## 6. Detail sentuh

- **Tap target 44 px:** sudah dipegang. Yang ditambah:
  - jarak minimal 8 px antar target yang bersebelahan (ui-ux-pro-max `touch-spacing`);
  - tautan sebaris di papan Staf diberi area sentuh sendiri.
- **Umpan balik `:active` untuk semua aksi:**
  - satu aturan dasar di `style.css` untuk tombol, tautan berperan tombol, dan baris yang bisa diketuk: latar berubah ke token `canvas` (atau `accent-hover` untuk tombol utama) dalam 100 ms;
  - `-webkit-tap-highlight-color: transparent` supaya kotak biru bawaan Android tidak menumpuk.

  Penggantian `active:translate-y-px` dengan perubahan latar dikerjakan bertahap per halaman, karena tekan tidak boleh menggeser elemen (ui-ux-pro-max `Stable Interaction States`).
- **Isian 16 px di bawah 768 px:** semua `input`, `select`, `textarea`, dan editor teks memakai 16 px di ponsel, termasuk isian sub task yang 14 px. Desktop tetap 15 px sesuai skala DESIGN.md. Zoom halaman tidak dimatikan (`maximum-scale` tidak dipakai, antislop R-39).
- **`inputmode`, `type`, `autocomplete`, `enterkeyhint`:**
  - kolom cari memakai `type="search"` dan `enterkeyhint="search"`;
  - isian tautan tetap `inputmode="url"` dengan `autocapitalize="off"`;
  - judul dan nama memakai `enterkeyhint="next"` di form;
  - komentar dan catatan Important Notes memakai `enterkeyhint="send"` bila Enter mengirim;
  - Profil: `autocomplete="name"` dan `organization-title` sudah ada; ganti password sudah benar.

  Daftar per isian dibuat di M1 dari `hasil.json` (inventaris isian per skenario).
- **Keyboard tidak menutupi isian dan tombol:**
  - `<meta name="viewport" ... interactive-widget=resizes-content>` membuat Chrome Android mengecilkan layout saat keyboard muncul, jadi footer menempel ikut naik;
  - Safari iOS tidak membaca atribut itu, jadi lembar form membaca `visualViewport` (event `resize`) dan mengangkat footer setinggi bagian yang tertutup;
  - isian yang difokuskan digulir ke tengah area terlihat.

  Diuji dengan simulasi di emulasi dan wajib di perangkat nyata.
- **Gerakan hanya bila ada tombolnya:**
  - Geser untuk menutup lembar boleh, dengan tombol Tutup tetap ada.
  - Tarik untuk muat ulang tidak ditambah: data papan, lonceng, dan Whiteboard sudah realtime lewat WebSocket, dan tarik bawaan browser tetap ada di tab biasa. Di mode standalone `overscroll-behavior-y: contain` dipasang pada lembar, supaya menggulir lembar tidak ikut menggulir halaman di belakangnya.
  - Geser kartu untuk pindah status tidak dipakai (tabrakan gerakan, lihat bagian 4).
- **Dialog:** dialog tengah layar yang berisi form (sel Aktivitas mode ubah, tolak permintaan) menjadi lembar dari bawah di ponsel. Dialog konfirmasi pendek tetap di tengah. Lembar menutup dengan Escape, tombol Tutup, Kembali, dan geser ke bawah. Kalau ada isian yang belum disimpan, lembar menanyakan dulu sebelum tertutup (ui-ux-pro-max `sheet-dismiss-confirm`).

## 7. Performa di HP

Ukuran bundle sekarang (build produksi 2026-12-10, gzip dari keluaran Vite):

| Berkas | Mentah | Gzip | Dimuat |
|---|---|---|---|
| `index-*.js` | 516 kB | 152 kB | Setiap halaman |
| `WhiteboardPage-*.js` | 380 kB | 116 kB | Halaman Whiteboard (sudah dipisah) |
| `WbNoteEditor-*.js` | 579 kB | 169 kB | Saat kartu catatan diedit (sudah dipisah) |
| `index-*.css` | 69 kB | 14 kB | Setiap halaman |

- **Isi chunk utama** (dari sourcemap, ukuran sumber sebelum minify): runtime Vue, vue-router, dan Pinia sekitar 40 persen. Sisanya semua halaman non-Whiteboard, karena router mengimpor semuanya sekaligus. Terbesar `TaskDetailBody` 67 kB, `BoardPage` 31, `ActivityPage` 29, `UsersPage` 24, `TodoCard` 24, `ArchivePage` 23, `TaskForm` 22.
- **Code splitting per halaman:** semua rute kecuali Login dan Timeline (halaman awal) memakai `() => import(...)`, seperti Whiteboard sekarang.
  - Target: peringatan chunk 500 kB Vite hilang tanpa menaikkan `chunkSizeWarningLimit`.
  - Chunk awal untuk Login dan Timeline turun. Angkanya diukur di M1, tidak ditebak.
  - Halaman yang paling sering dibuka berikutnya (Task) di-prefetch saat browser diam.
  - `WbNoteEditor` (TipTap dan ProseMirror) sudah terpisah. Ukurannya 579 kB karena editornya lengkap, dan pemangkasannya bukan bagian revisi ini.
- **Font:**
  - DIN disajikan sebagai TTF (44 sampai 52 kB per ketebalan). WOFF2 biasanya sekitar 30 sampai 40 persen lebih kecil, tetapi mengubah format berkas berlisensi butuh izin lisensi (bagian 10).
  - JetBrains Mono dari `@fontsource` memakai `unicode-range`, jadi hanya subset yang dipakai yang diunduh.
- **Gambar:**
  - Logo `brand/nvm-logo.png` berukuran 4084x1512 (61 kB), dipakai sebagai mask setinggi 20 px. Salinan dengan gambar yang sama di 2x ukuran tampil cukup, sekitar seperseratus piksel. Ini bukan menggambar ulang logo, tetapi tetap ditanyakan (bagian 10).
  - Foto profil sudah diproses server (`ProcessAvatar`).
  - Pratinjau berkas Aktivitas dimuat saat dialog dibuka.
- **Ukuran ulang:** perf A/B seperti O6 dijalankan di M1 dan M6. Login, Timeline, papan, dan Whiteboard diukur di CPU 4x, dan ditambah satu lari dengan jaringan diperlambat (profil "Fast 4G" DevTools) supaya waktu unduh ikut terlihat. Tidak ada angka Web Vitals lapangan yang dilaporkan sebelum diukur.

## 8. Dial

DESIGN.md: ENERGY 2, RHYTHM 2, MOTION 2. Usulan untuk mobile: **ENERGY 2, RHYTHM 2, MOTION 2, tidak berubah.** Mobile memakai identitas yang sama (monokrom, satu aksen krem, label hangtag ID task); yang berubah susunannya, bukan karakternya.

- **ENERGY 2:** aplikasi kerja yang dibuka berjam-jam di HP. Satu titik fokus per layar adalah aksi utama yang menempel di bawah; aksen krem tetap hanya untuk pilihan aktif dan tombol utama.
- **RHYTHM 2:** daftar (task, akun, audit, agenda) berirama seragam supaya mudah dipindai, dengan jeda yang disengaja di kepala per tanggal dan per divisi. Ini sama dengan RHYTHM 2 desktop: konsisten dengan beberapa jeda.
- **MOTION 2:** tiga gerak saja, semuanya punya tujuan orientasi:
  - lembar naik dari bawah dalam 220 ms, supaya terlihat asalnya;
  - umpan balik tekan dalam 100 ms;
  - tab status menggeser garis pilihan dalam 150 ms.

  Tanpa animasi geser halaman dan tanpa loop. Semua mati di `prefers-reduced-motion`, memakai aturan yang sudah ada di `style.css`.

## 9. Rencana tahap

Setiap tahap:
- ditutup `./scripts/check.sh` tanpa warning;
- E2E baru `scripts/e2e/uji-r65-m<n>.mjs` di emulasi 320, 360, 390, dan 412 dengan sentuh aktif;
- `uji-lebar.mjs` di 1024 dan 1280 supaya desktop tidak rusak;
- Delivery Gate.

Uji revisi lama yang menyentuh halaman yang sama ikut dijalankan.

| Tahap | Isi | Uji per tahap di emulasi |
|---|---|---|
| M1 Kerangka | Bar bawah lima item, aksi utama menempel di bawah, kepala halaman ringkas, aturan dasar sentuh (`:active`, tap highlight, `cursor`), isian 16 px di ponsel, `enterkeyhint` dan `type="search"`, lembar dasar dengan footer yang naik di atas keyboard (`interactive-widget` dan `visualViewport`), PWA (manifest, ikon, theme-color, area aman, pendaftaran service worker, halaman cadangan offline), code splitting per halaman, CSP dan nginx untuk manifest | Navigasi ke semua tujuan di 4 ukuran; isian semua 16 px atau lebih; simulasi keyboard pada lembar contoh (tombol terlihat); manifest valid dan ikon termuat; `uji-r64-csp` diperluas; ukuran chunk dan perf A/B |
| M2 Task | Papan (kartu Aktivitas dilipat, tab menempel, kartu lebih pendek, bar Profil dan To Do pindah), detail dengan judul dan aksi menempel, Buat dan Ubah task sebagai lembar, sub task sebagai lembar, Arsip | Alur buat, ubah, pindah status, centang sub task, tambah sub task di 4 ukuran; simulasi keyboard di setiap form; uji13 createtask, centang, status, subtaskform, subtaskresult, todo, completed, navbar; uji-r58, r62 |
| M3 Aktivitas dan Timeline | Aktivitas sebagai daftar per hari, kontrol satu baris, lembar sel; Timeline dengan kontrol ringkas, lembar Important Notes dan kartu | Isi jam, rantai jam, lampiran, lihat minggu sebagai Manajer, buat kartu dan catatan di 4 ukuran; uji13 activity, activityfiles, chain, aktivitasmundur, timeline, beranda |
| M4 Whiteboard | Kepala satu baris, zoom ringkas, pinch dan geser dua jari, lembar baca kartu, bar format bergulir dengan urutan baru, komentar sebagai lembar | Buka Hub, buka papan, zoom tombol, buka kartu, ubah teks, komentar di 4 ukuran; uji13 wb1 sampai wb5, uji-kursor, uji-kunci, uji-lebar |
| M5 Pengguna, Pengaturan, Audit log, Profil, lonceng | Baris ringkas dengan lembar detail, kelompok bisa dilipat, Audit log per hari, Profil dan Pengaturan dengan bagian bisa dilipat, aksi lonceng di bawah | Alur tambah dan ubah akun, filter Audit log, ganti password, tolak permintaan di 4 ukuran; uji-r63-o5, uji-r64-n1 dan n2 |
| M6 Gerbang akhir | Semua uji di atas dari worktree bersih, perf A/B terhadap produksi, tangkapan ulang 30 skenario sebagai pembanding audit ini, daftar uji perangkat nyata | Seperti gerbang O6 |

Yang perlu diuji Rifky sendiri di HP (dicentang di M6):

**HP Android (Chrome):**
- pasang ke Layar Utama, buka dari ikon, bar status sesuai mode;
- keyboard tidak menutupi tombol Simpan di Buat task, sub task, komentar, dan form Pengguna;
- tombol Kembali menutup lembar, bukan keluar aplikasi;
- pinch dan geser dua jari di Whiteboard;
- tekan terasa (umpan balik) di tombol dan kartu;
- notifikasi push masuk saat aplikasi tertutup dan ketukannya membuka task yang benar;
- mode gelap.

**iPhone (Safari):**
- sebelum dipasang: isian tidak memicu zoom saat difokuskan, keyboard tidak menutupi tombol Simpan, geser kembali dari tepi kiri tidak bertabrakan dengan papan atau Whiteboard;
- sesudah Tambah ke Layar Utama: tampil tanpa bar Safari, area poni dan garis home tidak menutupi top bar dan bar bawah, ajakan push muncul dan Aktifkan meminta izin, push masuk ke Pusat Notifikasi, ketukan notifikasi membuka task yang benar;
- mode gelap, dan teks 200 persen (Ukuran Teks di Pengaturan) tidak terpotong.

**Keduanya:**
- jaringan seluler sungguhan (buka papan pertama kali, catat kira-kira berapa detik);
- satu tangan: Buat task, pindah status, isi satu jam Aktivitas, dan baca satu kartu Whiteboard tanpa tangan kedua.

### Daftar uji perangkat M6 (sesudah rilis, Rifky)

Di `https://novoidminds.xyz`, satu HP Android dengan Chrome dan satu iPhone dengan Safari iOS 16.4 ke atas. Catat model HP dan versi OS di Riwayat.

**Pasang dan ikon**
- [ ] Android: menu Chrome, "Instal aplikasi" atau "Tambahkan ke layar utama". iPhone: Bagikan, "Tambah ke Layar Utama".
- [ ] Ikon "m" utuh, tidak terpotong, di latar polos; nama di bawah ikon "NVM".
- [ ] Buka dari ikon: tanpa bar browser; bar status mengikuti mode terang atau gelap.

**Bar bawah dan area aman**
- [ ] Top bar tidak tertutup poni atau Dynamic Island; bar bawah tidak tertutup garis home.
- [ ] Item terakhir daftar (papan, Pengguna, Audit log) bisa digulir sampai terlihat di atas bar bawah dan tombol aksi utama.
- [ ] HP diputar mendatar: isi tidak tertutup poni di kiri atau kanan.

**Keyboard di lembar bawah**
- [ ] Tombol Simpan tetap terlihat di atas keyboard di: Buat task, Tambah sub task, sel Aktivitas (Manajer), Tambah catatan Timeline, form Pengguna, Tambah divisi, Tolak permintaan.
- [ ] iPhone: memfokuskan isian tidak memperbesar halaman.
- [ ] Android: tombol Kembali menutup lembar, bukan keluar dari aplikasi.

**Mode offline**
- [ ] Mode pesawat, lalu buka aplikasi dari ikon: halaman "Tidak ada koneksi" tampil dengan gayanya, bukan layar putih.
- [ ] Matikan mode pesawat, ketuk "Coba lagi": aplikasi terbuka dan sesi masih ada.

**Push dari aplikasi terpasang**
- [ ] Profil, "Aktifkan notifikasi di perangkat ini" (iPhone: hanya dari aplikasi yang dibuka lewat ikon), izinkan.
- [ ] Tutup aplikasi. Dari akun lain, jadikan akun ini PIC sebuah task: notifikasi masuk.
- [ ] Ketuk notifikasi: aplikasi terpasang terbuka di detail task itu, dan item di lonceng sudah terbaca.
- [ ] "Matikan" di Profil: notifikasi berikutnya tidak masuk.

**Whiteboard**
- [ ] Cubit untuk zoom dan geser dua jari di papan, halaman tidak ikut tergulir atau membesar.
- [ ] Ketuk dua kali catatan saat zoom di bawah 100 persen: lembar baca terbuka; "Ubah catatan" membuka editor.
- [ ] iPhone: geser dari tepi kiri untuk kembali tidak bertabrakan dengan kanvas.

## 10. Pertanyaan terbuka

Semua sudah dijawab 2026-12-10; jawabannya di Riwayat keputusan. Pertanyaan dibiarkan apa adanya sebagai catatan.

1. **Bar bawah:** setuju Timeline, Task, Aktivitas, Whiteboard, Lainnya (Arsip pindah ke Lainnya)? Pilihan lain: Arsip tetap dan Whiteboard di Lainnya. Sementara dipakai usulan di bagian 4.
2. **Ikon aplikasi (antislop R-23, aset tidak dibuat tanpa persetujuan):** ikon Layar Utama memakai logo NVM putih yang sudah ada, di atas latar tinta (`#1a1c20`), dengan ruang aman maskable? Atau Rifky menyediakan berkas 512 px sendiri? Sementara: tidak ada ikon baru dibuat sebelum dijawab.
3. **Nama di Layar Utama:** "NVM" (pendek, muat di bawah ikon) atau "NVM Internal"?
4. **Lisensi FF DIN untuk WOFF2:** bolehkah berkas DIN dikonversi ke WOFF2? Ini ikut pertanyaan lisensi web revisi 59 yang belum dijawab. Sementara TTF tetap.
5. **Logo diperkecil:** boleh membuat salinan `nvm-logo.png` dengan gambar sama di ukuran tampil 2x (tanpa menggambar ulang) untuk mengurangi 61 kB di setiap muat halaman?
6. **Whiteboard di ponsel:** setuju batas "lihat dan edit ringan"? Alat gambar lengkap tetap bisa dibuka, tetapi tidak diperbaiki untuk layar kecil di revisi ini.
7. **Kartu Aktivitas di papan Staf:** setuju dilipat menjadi satu baris di ponsel, dengan pengisian per jam lewat lembar? Ini mengubah kebiasaan Staf yang sekarang mengisi langsung di papan.
8. **HP uji:** model Android dan iPhone apa yang dipakai tim, dan versi iOS berapa? Push di iPhone butuh iOS 16.4 ke atas.

## Riwayat keputusan

- 2026-12-10, M0 (diputuskan Rifky): rancangan M0 disetujui dan di-commit. Jawaban bagian 10:
  1. Bar bawah Timeline, Task, Aktivitas, Whiteboard, Lainnya. Arsip pindah ke Lainnya.
  2. Ikon aplikasi memakai logo NVM yang sudah ada di repo, dipotong ke tengah di atas latar polos, dengan ukuran logo di dalam area aman maskable (lingkaran 80 persen). Diganti bila nanti ada aset resmi persegi.
  3. Nama di Layar Utama: `name` "NVM Internal", `short_name` "NVM".
  4. DIN tidak dikonversi ke WOFF2 (risiko lisensi, hemat kecil). Tetap TTF; baris WOFF2 di bagian 7 tidak dikerjakan.
  5. Logo boleh dikecilkan: salinan gambar yang sama di ukuran tampil 2x, tanpa menggambar ulang.
  6. Whiteboard di ponsel: lihat dan edit ringan, seperti usulan bagian 4.
  7. Kartu Aktivitas di papan Staf dilipat jadi satu baris di ponsel dan terbuka dengan satu ketukan.
  8. Model HP tim menyusul. Sementara uji perangkat nyata di Android (Chrome) dan iPhone iOS 16.4 ke atas.
- 2026-12-10: revisi 66 (hapus data nonaktif, `docs/hapus.md`) dikerjakan sebelum M1 karena menyentuh halaman Pengguna dan Pengaturan yang dirombak di M5.
- 2026-12-10, M1 selesai. Keputusan saat pengerjaan:
  - Ikon PWA (192, 512, maskable 192 dan 512) memakai potongan huruf "m" yang sama dengan `apple-touch-icon.png` (permintaan Rifky), hitam di latar `#f3f2ee`, supaya ikon iPhone dan Android seragam dan tetap terbaca di ukuran kecil. Ikon "any" selebar 80 persen sisi. Ikon maskable diukur: piksel gelap terjauh 0,351 dan 0,354 sisi dari tengah, di dalam lingkaran aman 0,4.
  - `nvm-logo-2x.png` (173x64) adalah gambar logo yang sama diperkecil, dipakai `BrandLogo` sebagai mask. `nvm-logo.png` 4084x1512 tidak lagi diunduh di setiap muat.
  - Bar bawah memakai grid kolom sama lebar dengan `minmax(min-content, 1fr)`: di 320 px label "Whiteboard" butuh 70 px dari jatah 64 px, jadi kolomnya melebar sedikit alih-alih memotong label atau mengecilkan teks di bawah 13 px.
  - Urutan lapisan di ponsel: elemen lengket halaman z-10, aksi utama 12, bar bawah 15 (menu Lainnya di dalamnya menutupi aksi utama), menu baris `RowMenu` 20 (item terbawahnya di atas bar bawah, ditemukan oleh `uji-r66` saat bar sempat z-30), panel lonceng dan To-do 40 ke atas.
  - Aksi utama (`.aksi-utama`) dipakai di Task (Buat task), Pengguna (Tambah pengguna), dan Timeline (Buat kartu). Halaman lain belum punya aksi utama tunggal; diisi di tahapnya (M2 sampai M5).
  - `enterkeyhint="search"` di ketujuh kolom `type="search"`. `enterkeyhint="next"` untuk judul dan nama tidak dipasang: Enter di form itu mengirim form, jadi "next" akan berbohong. `send` tidak dipakai karena belum ada textarea yang mengirim dengan Enter.
  - Isian 16 px di ponsel berlaku untuk semua `input`, `select`, dan `textarea` kecuali di dalam kanvas Whiteboard (`.wb-world`), karena teks di kanvas ikut skala zoom; kanvas dibahas di M4.
  - Keyboard: `interactive-widget=resizes-content` di viewport (Chrome Android mengecilkan layout), dan untuk Safari iOS `--kb` dihitung dari `visualViewport`. Selama keyboard terbuka bar bawah dan aksi utama disembunyikan (`data-keyboard`), dialog dan panel memendek setinggi `--kb`, dan isian yang difokus digulir ke tengah.
  - Service worker didaftarkan di setiap muat. Handler `fetch` hanya untuk navigasi (jaringan dulu, `offline.html` bila gagal) dan `offline.css`; respons API tidak pernah di-cache. Pertanyaan bagian 5 soal syarat pasang Chrome Android tidak lagi menentukan: handler tetap ada demi layar putih di mode standalone.
  - Safari iOS 16.4+ yang belum dipasang (tanpa `PushManager`, bukan standalone) mendapat ajakan berisi langkah Tambah ke Layar Utama, hanya bila server punya VAPID. Di bawah 16.4 ajakan tidak muncul.
  - Chunk halaman awal diunduh bersamaan dengan cek sesi (`main.ts`), karena router baru memuat komponen lazy sesudah guard. Tanpa ini papan task yang dibuka langsung di Fast 4G 300 ms lebih lambat dari sebelum code splitting.
  - Hasil ukur, build produksi:
    - JS awal 520,9 kB mentah (151,8 kB gzip) menjadi 213,7 kB (74,1 kB gzip): `index` 145,2 kB dan runtime Vue 68,6 kB. CSS 69,5 menjadi 71,8 kB.
    - Peringatan chunk 500 kB Vite masih muncul, hanya karena `WbNoteEditor` (579 kB, sudah terpisah dan hanya dimuat saat kartu catatan diedit). Target bagian 7 untuk peringatan itu belum tercapai; batas peringatan tidak dinaikkan.
    - CPU 4x, 360 px, localhost, median 3 lari: FCP dan TBT berubah dalam rentang derau (selisih di bawah 60 ms ke dua arah); JS yang diunduh per halaman turun 55 sampai 70 persen (Login 509 ke 143 kB, papan Manajer 509 ke 152 kB, Whiteboard 880 ke 537 kB).
    - Kanvas Whiteboard, build produksi 5cbb3c5 lawan M1, selang-seling dua lari: wbperforma p95 geser 13,4 lawan 13,4 ms dan seret 13,4 lawan 13,4 ms; uji-perf-bentuk p95 geser dan seret 13,4 ms di keduanya. Lewat Vite dev saat mesin sepi juga 13,4 ms; angka 39,8 ms di satu run uji13 tidak muncul lagi. Aturan dasar sentuh M1 tidak mengenai kartu: kartu tanpa `role`, kursor tetap `grab`, transisi 0 di kartu dan tombol dalam `.wb-world`.
    - Fast 4G (150 ms RTT, 9 Mbps) plus CPU 4x, tanpa kompresi (vite preview, HTTP/1.1): FCP Login 1048 ke 956 ms, Timeline 1180 ke 1064 ms, LCP papan Manajer 1420 ke 1440 ms, LCP Whiteboard 1664 ke 1448 ms. Produksi memakai gzip dan HTTP/2 lewat Cloudflare, jadi antrean 6 koneksi di uji ini tidak terjadi di sana.
- 2026-12-10, M2 selesai. Keputusan saat pengerjaan:
  - Bar Profil saya dan tombol To Do tidak tampil di papan di bawah 768 px. To Do dibuka dari menu Lainnya sebagai lembar (`TodoPanel` mode `menu`), dan fokus kembali ke tombol Lainnya saat lembar ditutup. Bar Profil disembunyikan, bukan dipindah, karena jumlah per status sudah ada di tab status ("Menunggu jawaban Manajer").
  - Tab status menempel di atas (z-10, latar `canvas`) saat papan digulir. Kartu task 12 px padding di ponsel; tinggi kartu uji di 320 sampai 412 px paling tinggi 210 px (sebelumnya sekitar 220 px dengan jarak lebih besar).
  - Kartu Aktivitas hari ini di papan Staf terlipat di ponsel dengan kunci simpan sendiri (`nvm-aktivitas-lipat-ponsel`), supaya pilihan lipat di desktop tidak ikut berubah.
  - Judul detail task menempel di atas area gulir (panel dan halaman). Form tambah sub task menjadi lembar layar penuh (`BaseDialog` panel) dengan tombol Simpan menempel di bawah; di desktop tetap terbuka di tempat.
  - `active:translate-y-px` hanya mulai 768 px di halaman Task, Arsip, dan komponennya, sesuai bagian 6 (tekan tidak menggeser elemen); di ponsel umpan balik tekan memakai aturan latar M1.
  - Tidak diubah: bar aksi menempel di halaman detail lebar 768 sampai 1279 px berada di bawah bar bawah (`md:bottom-0`, ada sejak M1). Mengubahnya berarti mengubah perilaku di 1024 px; dicatat untuk M6.
  - Hasil uji (Vite dev 5175, backend uji 8082), jumlah pemeriksaan sebelum (build M1) dan sesudah: uji-r65-m2 baru 148/0; uji13 createtask 45 ke 45, centang 16 ke 16, status 22 ke 22, subtaskform 18 ke 18, subtaskresult 10 ke 10, todo 65 ke 65 (uji membuka To Do dari Lainnya di bawah 768 px), completed 14 ke 14, navbar 312 ke 312, activity 179 ke 179; uji-r58 22 ke 22; uji-r62 15 ke 15; uji-lebar 190 ke 190; uji-r65-m1 422 ke 422. Semua gagal 0. uji13 beranda butuh login sungguhan, dijalankan Rifky.
- 2026-12-10, M3 selesai. Keputusan saat pengerjaan:
  - Aktivitas di bawah 768 px: satu bagian per tanggal (kepala tanggal menempel di atas saat digulir), satu baris per orang dengan "n dari 8 jam terisi" dan bar kemajuan token progres. Ketuk membuka jam-jamnya; jam tersambung tampil satu baris dengan rentang penuh (mis. 16.00-18.00). Bila hanya satu orang tampil (mis. divisi dengan satu Staf), barisnya langsung terbuka.
  - Kontrol jadi tiga baris ringkas: Minggu atau Hari dan Filter (n); sebelumnya, isian tanggal bawaan perangkat, sesudahnya; label rentang dan "Minggu ini" atau "Hari ini". "Satu baris" di bagian 4 tidak muat di 320 px tanpa memotong isian tanggal, jadi dipilih tiga baris pendek. Hari pertama sekarang mulai di bawah 420 px dari atas di keempat ukuran (sebelumnya sekitar 600 px).
  - Jumlah di tombol Filter menghitung pilihan yang menyimpang dari bawaan: divisi lain dan setiap orang yang dipilih (Aktivitas), divisi lain dan setiap kategori yang disembunyikan (Timeline).
  - Lembar dari bawah (`BaseDialog` prop `sheet`, kelas `.dialog-lembar`) dipakai untuk dialog sel Aktivitas, Ekspor Excel, Filter Aktivitas dan Timeline, dan Tambah catatan. Hanya di bawah 768 px; di desktop tetap dialog tengah. Naik dari bawah 220 ms, mati di `prefers-reduced-motion`. Baris tombolnya menempel di bawah lembar: uji pertama menemukan tombol Simpan sel dan Simpan catatan tertutup keyboard di 320 dan 360 px.
  - Di desktop pembungkus filter memakai `display: contents`, jadi susunan desktop tidak berubah. Tangkapan 1280 px Timeline identik per byte dengan build M1; Aktivitas sama secara visual.
  - Chip tautan di sel (z-10, sengaja di atas tombol sel) bisa menutup titik tengah sel yang sempit di ponsel. Tidak diubah: ketukan di luar chip tetap membuka lembar sel, dan chip tetap bisa diketuk sendiri.
  - Hasil uji, sebelum (build M1) dan sesudah: uji-r65-m3 baru 200/0; uji13 activity 179 ke 173 (enam pemeriksaan kepala tabel lengket dan panel Orang di 360 px diganti pemeriksaan tanpa tabel dan lembar Filter; isi daftar ponsel diuji di uji-r65-m3), activityfiles 22 ke 22, chain 32 ke 32, aktivitasmundur 32 ke 32, timeline 62 ke 62, navbar 312 ke 312; uji-r63-o2 48 ke 48; uji-r63-o3 58 ke 58; uji-lebar 190 ke 190; uji-r65-m1 422 ke 422; uji-r65-m2 148 ke 148. Semua gagal 0. uji13 beranda dijalankan Rifky.
- 2026-12-10, M4 selesai. Keputusan saat pengerjaan:
  - Kepala papan di bawah 768 px satu baris: Kembali, judul, status simpan, kehadiran (paling banyak 2 avatar), dan menu "Opsi papan" berisi Cari papan dan kartu, Riwayat papan, dan Tampilkan daftar atau kanvas. Kotak cari terbuka di bawah kepala selebar layar dan tertutup dengan Escape. Di 768 px ke atas tombol Riwayat dan Daftar tetap seperti sebelumnya.
  - Zoom di ponsel satu baris: persentase membuka menu ke atas (Perbesar, Perkecil, Kembali ke 100%), Pas ke layar tetap tombol sendiri karena paling sering dipakai, tombol grid disembunyikan. `RowMenu` mendapat prop `up` dan slot isi pemicu.
  - Cubit untuk zoom dan geser dua jari sudah ada sejak W1; diuji ulang lewat sentuhan CDP, tidak diubah.
  - Ketuk dua kali catatan saat zoom di bawah 100 persen membuka lembar baca (teks 16 px) dengan "Ubah catatan" yang memperbesar ke 100 persen, memusatkan kartu, lalu membuka editor. Di 100 persen ke atas ketuk dua kali tetap langsung membuka editor.
  - Bar format di ponsel menaruh Tebal, Daftar berbutir, dan Tautan di depan, dengan tepi kanan memudar selama masih ada alat di luar layar.
  - Komentar tetap panel layar penuh. Ctrl+Enter mengirim, jadi `enterkeyhint="send"` tidak dipasang.
  - Hasil uji, sebelum (build M1) dan sesudah: uji-r65-m4 baru 160/0; uji13 wb1 108 ke 108 (wbdasar membuka Riwayat lewat menu Opsi, wbponsel lanjut lewat lembar baca), wb2 380 ke 380, wb3 188 ke 188 (wbzoom kembali ke 100 persen lewat menu), wb4 85 (1 gagal, p95 frame build produksi saat mesin sibuk) ke 83/0 (dua pemeriksaan frame hanya dinilai pada build produksi, run ini lewat Vite dev), wb5 52 ke 52; uji-kursor 200 ke 200; uji-kunci 48 ke 48; uji-lebar 190 ke 190; uji-r65-m1 422 ke 422. Semua gagal 0. Uji frame build produksi diulang di M6.
- 2026-12-10, M5 selesai. Keputusan saat pengerjaan:
  - Pengguna di bawah 1024 px (batas yang sama dengan kartu lama): satu baris per akun berisi avatar, nama, lalu peran, status, dan username di baris kedua (username terpotong lebih dulu; tetap terlihat karena kolom cari juga mencocokkan username). Tinggi baris 60 sampai 61 px di 320 px (kartu lama sekitar 137 px). Ketuk baris membuka lembar detail berisi username, peran dan divisi, status, login terakhir, dan aksi; menu aksi tetap ada di setiap baris supaya aksi satu ketukan. Kepala kelompok divisi menjadi tombol lipat (`aria-expanded`); yang dilipat tidak disimpan.
  - Audit log di bawah 1024 px dikelompokkan per hari zona kantor (kepala menempel), satu baris berisi jam, pelaku dan IP, lalu aksi. Di 320 px sebagian besar baris 57 sampai 79 px; aksi yang kalimatnya panjang sampai 137 px (kartu lama 139 sampai 186 px).
  - Profil di ponsel: hanya Ganti password yang dilipat. Notifikasi perangkat dan Pengaturan notifikasi tetap terbuka karena menampilkan status, dan Pengaturan tidak dilipat karena dua daftarnya pendek dengan tombol Tambah masing-masing ("Menunggu jawaban Manajer"). Isian sudah 16 px sejak M1, dan setiap bagian sudah punya tombol simpan sendiri.
  - Lonceng di ponsel: "Tandai semua dibaca" pindah ke bawah panel selebar layar dengan area aman; di 768 px ke atas tetap di kepala panel.
  - Dialog berisi form di halaman ini (Tolak permintaan, Tambah dan ganti nama divisi, label, hapus dengan ketik ulang, atur ulang password, nonaktifkan, matikan akun layanan) menjadi lembar dari bawah; tombolnya di footer lembar, jadi tetap di atas keyboard.
  - Tangkapan 1024 dan 1280 px Pengguna, Audit log, Pengaturan, dan Profil identik per byte dengan build M1.
  - Hasil uji, sebelum (build M1) dan sesudah: uji-r65-m5 baru 215/0; uji-r63-o5 66 ke 66; uji-r64-n1 74 ke 74; uji-r64-n2 67 ke 67; uji-r66 96 ke 96; uji-r60 51 ke 51; uji-lebar 190 ke 190; uji13 navbar 312 ke 312, akses 18 ke 18; uji-r65-m1 422 ke 422; uji-r65-m2 148 ke 148. Semua gagal 0.
- 2026-12-10, M6 gerbang akhir dari worktree bersih di a431f83 (backend uji 8082, Vite 5175, Edge headless):
  - pra-deploy 341 PASS (O6 336), `check.sh` lolos tanpa warning.
  - E2E 5.300 pemeriksaan, semua gagal 0 sesudah perbaikan di bawah: uji13 1.790 (beranda 13 dijalankan Rifky dengan login sungguhan), uji revisi r45 sampai r66 2.936 (termasuk uji-r65-m1 sampai m5 dan uji-r64 lengkap dengan VAPID uji sekali pakai dan layanan push tiruan), uji-kursor 200, uji-kunci 48, uji-lebar 326 di 360, 768, 1024, 1280. uji-restart dijalankan Rifky (butuh login sungguhan; port bisa diganti lewat `E2E_RESTART_API` dan `E2E_RESTART_PORT`).
  - Ditemukan dan diperbaiki: bar aksi halaman penuh `/task/:id` tertutup bar bawah di 768 sampai 1279 px sejak M1 (bar bawah `z-15` di atas bar aksi `z-10` yang menempel di `bottom-0` mulai `md`). Sekarang naik di atas bar bawah sampai `xl`. Pemeriksaan baru di `uji-r65-m2.mjs` (1024 dan 1280).
  - Uji yang disesuaikan dengan susunan ponsel M2: uji-r46, uji-r47, uji-r48 membuka To Do lewat Lainnya di bawah 768 px. Dua pemeriksaan yang berpacu dengan pemuatan diganti menunggu: uji13 wbdasar (Tempat sampah) dan uji-r47 (penanda dialog setelah Muat ulang).
  - Perf A/B build produksi di 1280 px, median 7 lari, dua ronde bergantian, data dev skema 37 untuk keduanya: papan task 740 ke 740 ms; Aktivitas satu divisi 705 ke 719 sampai 730 ms; Aktivitas semua divisi (1.680 sel) 781 sampai 797 ke 832 sampai 845 ms. Selisih Aktivitas 2 sampai 8 persen datang dari chunk halaman terpisah (code splitting M1, 26 kB), yang di ponsel menghemat 300 kB JS awal.
  - Frame Whiteboard, empat ronde bergantian: wbperforma geser p95 A 26,6 ms di keempatnya, B 26,6 atau 39,6 ms; seret dan uji-perf-bentuk sama di A dan B (13,4 atau 26,5 ms). Batas 20 ms tidak tercapai oleh kedua build di laptop ini; jalur geser kanvas desktop tidak berubah sejak c0119c0.
  - Tidak dikerjakan di M6: tangkapan ulang 30 skenario audit M0 (tidak diminta di gerbang ini).
